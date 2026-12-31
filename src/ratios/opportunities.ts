import { brokerPercent, type BrokerFees } from "../brokerFees";
import { cocosMatrizOrigin } from "../matrizHost";
import { currentPriceFactor, pairKey, pairLabel, tickerKey, validPriceFactor } from "./model";
import { marketDay, type CloseBand } from "./dailyRatioHistory";
import { defaultMarketRights, isMonitorOnly, quoteUnitChanged, type TradingPair, type TradingQuote } from "./trading";

export const supportsScanner = (origin: string) => origin === cocosMatrizOrigin;
export const capitals = [25000, 50000, 75000, 100000, 150000, 250000, 500000, 750000, 1000000];
export const defaults = { enabled: false, band: false, only: false, min: 1000, floor: .5,
  fx: "", extra: "0", caps: {} as Record<string, number> };
export type Settings = typeof defaults;
export interface Candidate {
  pair: TradingPair; a?: TradingQuote; b?: TradingQuote; band?: CloseBand; deviation?: { z: number };
}

// Use only an already monitored, same-session MEP. Never start a subscription for the scanner.
export function monitoredFx(watch: TradingPair[], quotes: Record<string, TradingQuote>, today: number) {
  for (const p of watch) {
    if (p.c || pairLabel(p) !== "MEP AL30") continue;
    const a = quotes[p.a.id], b = quotes[p.b.id];
    if (a?.issue || b?.issue || !a?.last || !b?.last || !a.tradedAt || !b.tradedAt ||
        marketDay(a.tradedAt) !== today || marketDay(b.tradedAt) !== today || Math.abs(a.tradedAt - b.tradedAt) > 30000) continue;
    const fa = currentPriceFactor(p.a, a), fb = currentPriceFactor(p.b, b);
    if (validPriceFactor(fa) && validPriceFactor(fb)) return a.last * fa / (b.last * fb);
  }
}

// Consume a contiguous ladder in price order, rounding down to whole lots.
function fill(q: TradingQuote, side: "ask" | "bid", budget: number, factor: number, step: number) {
  let amount = 0, qty = 0, previous = 0;
  for (const level of q.depth?.length ? q.depth : [q]) {
    const point = level[side];
    if (!point || !(point.price > 0 && point.size > 0)) break;
    if (previous && (side === "ask" ? point.price < previous : point.price > previous)) return;
    previous = point.price;
    const unit = point.price * factor;
    const wanted = Math.floor((budget - amount) / unit / step) * step;
    const take = Math.min(wanted, Math.floor(point.size / step) * step);
    amount += take * unit;
    qty += take;
    if (take === wanted || budget - amount < step * unit) {
      if (qty > 0 && Number.isFinite(amount)) return { qty, amount, price: amount / (qty * factor) };
      return;
    }
  }
}

export function evaluate(row: Candidate, settings: Settings, fx: number | undefined, fees?: BrokerFees) {
  const { pair: p, a, b, band, deviation } = row;
  const key = pairKey(p);
  const capital = settings.caps[key] ?? (p.a.cfi?.startsWith("D") && p.b.cfi?.startsWith("D") ? 500000 : 100000);
  const fail = (status: string) => ({ key, capital, status, pass: false, trade: undefined });
  if (isMonitorOnly(p.a) || isMonitorOnly(p.b)) return fail("Solo monitor");
  if (p.c || p.a.currency !== p.b.currency || !["USD", "ARS"].includes(p.a.currency)) return fail("Solo A/B misma moneda");
  // BYMA may report cable securities as USD as well. Only size identifiable local-dollar legs.
  if (p.a.currency === "USD" && ![p.a, p.b].every(i => i.market === "bm" && tickerKey(i.symbol).replace(/ CI$/, "").endsWith("D"))) {
    return fail("Revisar moneda USD");
  }
  if (!a?.tradedAt || !b?.tradedAt || !a.last || !b.last || a.issue || b.issue) return fail("Faltan precios");
  const lag = Math.abs(a.tradedAt - b.tradedAt) / 1000;
  if (lag > 30) return fail("Desfase " + Math.ceil(lag) + " s");
  if (!band || !deviation) return fail("Sin señal");
  const direction: 1 | -1 = deviation.z < 0 ? 1 : -1;
  const goal = band.mean - direction * (settings.band ? band.sigma : 0);
  if (!(goal > 0) || !deviation.z || (settings.band && Math.abs(deviation.z) <= 1)) return fail("Sin recorrido");
  const conversion = p.a.currency === "USD" ? 1 : fx;
  if (!conversion || !Number.isFinite(conversion) || conversion <= 0) return fail("Falta USD/ARS");
  const fa = p.a.amountFactor, fb = p.b.amountFactor, sa = p.a.quantityStep, sb = p.b.quantityStep;
  if (!fa || !fb || !sa || !sb || quoteUnitChanged(a, fa) || quoteUnitChanged(b, fb)) return fail("Revisar unidades");
  const ra = defaultMarketRights(p.a), rb = defaultMarketRights(p.b);
  const extra = Number(settings.extra);
  if (!fees || ra === undefined || rb === undefined || !settings.extra || !(extra >= 0 && extra <= 100)) return fail("Revisar costos");
  const budget = capital * conversion;
  const A = fill(a, direction === 1 ? "ask" : "bid", budget, fa, sa);
  const B = fill(b, direction === 1 ? "bid" : "ask", budget, fb, sb);
  if (!A || !B) return fail("Falta volumen");
  const entry = A.price / B.price;
  const gross = direction * (goal / entry - 1) * 100;
  if (!(gross > 0)) return fail("Sin recorrido");
  // Constant B and FX at exit. Rates are percentage points per side.
  const cost = (ra + brokerPercent(fees, p.a.cfi)) * (1 + goal / entry)
    + (rb + brokerPercent(fees, p.b.cfi)) * 2 * B.amount / A.amount + extra;
  const net = gross - cost, usd = net / 100 * A.amount / conversion;
  if (!Number.isFinite(usd)) return fail("Revisar datos");
  const pass = net > 0 && net >= settings.floor && usd >= settings.min;
  const status = pass ? "Cumple" : net <= 0 ? "Sin margen" : net < settings.floor ? "Bajo mínimo %" : "Bajo mín. USD";
  return { key, capital, status, pass, trade: { direction, A, B, entry, goal, gross, cost, net, usd, lag } };
}
export type Opportunity = ReturnType<typeof evaluate>;
export type Signal = NonNullable<Opportunity["trade"]>;

function sameBook(a?: TradingQuote, b?: TradingQuote) {
  if (a === b) return true;
  if (!a || !b || a.last !== b.last || a.tradedAt !== b.tradedAt || a.issue !== b.issue ||
      a.amountFactor !== b.amountFactor || a.depth?.length !== b.depth?.length) return false;
  const count = a.depth?.length ?? 0;
  for (let i = 0; i < Math.max(1, count); i++) {
    const x = count ? a.depth![i] : a, y = count ? b.depth![i] : b;
    if (x.ask?.price !== y.ask?.price || x.ask?.size !== y.ask?.size ||
        x.bid?.price !== y.bid?.price || x.bid?.size !== y.bid?.size) return false;
  }
  return true;
}

// A poll supplies new quote objects even when neither ladder moved.
export function scanRows(rows: Candidate[], options: Settings, fx: number | undefined, fees?: BrokerFees,
  previous?: { inputs: Map<string, Candidate>; results: Map<string, Opportunity> }) {
  const inputs = new Map<string, Candidate>(), results = new Map<string, Opportunity>();
  for (const row of rows) {
    const id = row.pair.id, old = previous?.inputs.get(id);
    inputs.set(id, row);
    const reusable = old && row.pair === old.pair && row.band === old.band && row.deviation?.z === old.deviation?.z &&
      sameBook(row.a, old.a) && sameBook(row.b, old.b);
    results.set(id, reusable ? previous!.results.get(id)! : evaluate(row, options, fx, fees));
  }
  return { inputs, results };
}
