import { intradayAmountFactor } from "./intradayMarketFees";
import { orderedIntradayFills, readIntradayReport, type IntradayReport, type IntradayMark } from "./intradayTradePnl";

const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
const smallPrice = new Intl.NumberFormat("es-AR", { maximumSignificantDigits: 5 });
const wholePrice = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
export function ppcPosition(input: IntradayReport, id: string) {
  const report = readIntradayReport(input);
  if (!report.contextId || report.day !== date.format(Date.now()) || report.unmatched) throw Error("Revisá la rueda y las ejecuciones sin identificar.");
  const group = report.groups.find(g => g.instrument.id === id);
  if (group?.issue) throw Error(group.issue);
  if (!group?.fills.length) return;
  const { instrument } = group;
  const factor = intradayAmountFactor(instrument);
  if (!factor || factor < 0 || !Number.isFinite(factor) || !["ARS", "USD", "EXT"].includes(instrument.currency ?? "")) {
    throw Error("Sin moneda o factor de precio confiable.");
  }
  const { ordered, scale } = orderedIntradayFills(group.fills);
  let units = 0, ppc = 0, realized = 0;
  for (const fill of ordered) {
    if (date.format(fill.timestamp) !== report.day) throw Error("Ejecución fuera de la rueda.");
    const delta = Math.round(fill.quantity * scale), next = units + delta;
    if (!Number.isSafeInteger(next) || !delta) throw Error("Cantidad fuera de rango.");
    if (!units || Math.sign(units) === Math.sign(delta)) {
      ppc += (fill.price - ppc) * (delta / next);
    } else {
      const closed = Math.min(Math.abs(delta), Math.abs(units));
      realized += (fill.price - ppc) * Math.sign(units) * (closed / scale) * factor;
      if (!next) ppc = 0;
      else if (Math.sign(next) !== Math.sign(units)) ppc = fill.price;
    }
    units = next;
  }
  const qty = units / scale, basis = Math.abs(qty) * ppc * factor;
  if (![realized, basis, ppc].every(Number.isFinite)) throw Error("Importe fuera de rango.");
  // Share a single display label. Keep every integer digit and the unrounded price for P&L and placement.
  const ppcLabel = (ppc >= 10000 ? wholePrice : smallPrice).format(ppc);
  return { id, qty, ppc, ppcLabel, realized, factor, basis, currency: instrument.currency === "EXT" ? "USD C" : instrument.currency,
    lastFill: ordered[ordered.length - 1].timestamp,
    fills: ordered.map(f => ({ time: Math.floor(f.timestamp / 1000), buy: f.quantity > 0 })) };
}

export type Position = NonNullable<ReturnType<typeof ppcPosition>>;
export function openPnl(position: Position, mark?: IntradayMark) {
  if (!position.qty || !mark || mark.id !== position.id || !Number.isFinite(mark.lastAt) ||
    mark.lastAt < position.lastFill || mark.lastAt > Date.now() || !(mark.last > 0)) return;
  const amount = (mark.last - position.ppc) * position.qty * position.factor;
  if (Number.isFinite(amount)) return amount;
}
