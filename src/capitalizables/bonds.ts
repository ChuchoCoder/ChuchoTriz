import { dayMilliseconds, marketDay, previousSession, settlementDate } from "./calendar";
import { positive } from "./model";
import listedBonds from "./bondMarketCatalog.json";

export const bondCurrencies = { USD: "USD MEP", ARS: "ARS", EXT: "USD cable" } as const;
export type BondCurrency = keyof typeof bondCurrencies;
export type BondSpecies = { ticker: string; currency: BondCurrency; legacyCable?: true };
export type BondQuote = {
  instrumentId?: string; catalogConflict?: boolean;
  value?: number; reference?: number; at?: number; factor?: number; issue?: string;
};
export type MepPair = { ars: string; usd: string };
export const defaultMepPair: MepPair = { ars: "AL30", usd: "AL30D" };
export const bondCategoryLabels = { soberano: "Soberano Hard Dollar", on: "ON", subsoberano: "Subsoberano" } as const;
export const bondLawLabels = { argentina: "Ley argentina", "nueva-york": "Ley Nueva York" } as const;
export type BondLaw = keyof typeof bondLawLabels;
export type BondCategory = keyof typeof bondCategoryLabels;
export const bondGroups = ["argentina", "nueva-york", "subsoberano", "on"] as const;
export type BondGroup = typeof bondGroups[number];
export type BondSeries = BondGroup | "sin-ley";
export const bondSeriesLabels = {
  argentina: { label: "HD Ley Arg.", compact: "Arg.", mark: "●" },
  "nueva-york": { label: "HD Ley NY", compact: "NY", mark: "▲" },
  subsoberano: { label: "Subsoberanos", compact: "Subs.", mark: "◆" },
  on: { label: "ONs", compact: "ONs", mark: "■" },
  "sin-ley": { label: "HD sin ley indicada", compact: "Sin ley", mark: "○" },
} as const;
export type CashFlow = { date: string; interest: number; principal: number };
export type Bond = {
  id: string; issuer: string; category: BondCategory; law?: BondLaw | null;
  species: Partial<Record<BondCurrency, string>>; flows: CashFlow[]; source?: string;
};
export function getBondSeries({ category, law }: Bond): BondSeries {
  return category === "soberano" ? law ?? "sin-ley" : category;
}
export function bondTypeLabel({ category, law }: Bond) {
  const label = bondCategoryLabels[category];
  return category === "soberano" ? `${label} · ${law ? bondLawLabels[law] : "Ley sin indicar"}` : label;
}
export const bondMarkets: BondCurrency[] = ["USD", "ARS", "EXT"];
export const maximumBonds = 80;
export const quoteKey = (ticker: string, currency: BondCurrency) => `${ticker}/${currency}`;

// Scheduled flows from 2026, expressed in USD per 100 original face value.
// For each full six-month 30/360 period, interest accrues on the opening balance.
function semiannualFlows(year: number, dates: readonly [string, string], openingPrincipal: number,
  principal: readonly number[], rate: (date: string) => number): CashFlow[] {
  let balance = openingPrincipal;
  return principal.map((amount, index) => {
    const date = `${year + Math.floor(index / 2)}-${dates[index % 2]}`;
    const interest = balance * rate(date) / 2;
    balance -= amount;
    return { date, interest, principal: amount };
  });
}

// July 2024: 4% of VNO. January and July 2025: 8% each. Opening on 1/1/2026: 80%.
const usd2030 = semiannualFlows(2026, ["01-09", "07-09"], 80, Array<number>(10).fill(8),
  date => date <= "2027-07-09" ? 0.0075 : 0.0175);
const ypf2033 = semiannualFlows(2026, ["03-30", "09-30"], 100,
  Array.from({ length: 16 }, (_, i) => i >= 9 && i % 2 === 1 ? 25 : 0), () => 0.07);
const buenosAires2037 = semiannualFlows(2026, ["03-01", "09-01"], 91.84,
  [2.9, 3.28, 3.47, 3.79, 3.08, 3.59, 3.77, 3.94, 4.20, 4.40, 4.67, 4.83].flatMap(amount => [amount, amount]),
  () => 0.06625);

export const initialBonds: readonly Bond[] = [
  {
    id: "AL30", issuer: "Argentina 2030 · Ley argentina", category: "soberano", law: "argentina",
    species: { ARS: "AL30", USD: "AL30D", EXT: "AL30C" }, flows: usd2030,
    source: "https://www.argentina.gob.ar/normativa/341172_res381-1_pdf/archivo#page=15",
  },
  {
    id: "GD30", issuer: "Argentina 2030 · Ley Nueva York", category: "soberano", law: "nueva-york",
    species: { ARS: "GD30", USD: "GD30D", EXT: "GD30C" }, flows: usd2030,
    source: "https://www.sec.gov/Archives/edgar/data/914021/000119312520221606/d68512d424b5.htm",
  },
  {
    id: "YMCJ", issuer: "YPF · Clase XVIII 2033", category: "on",
    species: { ARS: "YMCJO", USD: "YMCJD", EXT: "YMCJC" }, flows: ypf2033,
    source: "https://inversores.ypf.com/documents/emisiones/internacionales/Canje-Deuda-Aviso-de-Resultados-2021Feb11.pdf#page=4",
  },
  {
    id: "BA37", issuer: "Buenos Aires · Bono A USD 2037", category: "subsoberano",
    species: { ARS: "BA37D", USD: "BA7DD", EXT: "BA7DC" }, flows: buenosAires2037,
    source: "https://www.ec.gba.gov.ar/areas/finanzas/deuda/reestructuracion/Prospectus%20-%202021.pdf#page=128",
  },
];

const marketBonds = listedBonds.map(({ id, issuer, category, law, species, flows, source }): Bond => ({
  id, issuer, category: category as BondCategory, ...(law ? { law: law as BondLaw } : {}), species, source,
  flows: (flows as [string, number, number][]).map(([date, interest, principal]) => ({ date, interest, principal })),
}));

export const bonds: readonly Bond[] = Object.keys(bondCategoryLabels).flatMap(category =>
  [...initialBonds, ...marketBonds].filter(bond => bond.category === category));

export function bondValue(flows: CashFlow[], settlement: string, price: number,
  yearsBetween = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / dayMilliseconds / 365) {
  if (!flows.length || !positive(price)) return;
  const dated = flows.map(flow => ({
    years: yearsBetween(settlement, flow.date),
    amount: flow.interest + flow.principal,
  }));
  if (dated.some(flow => !positive(flow.years) || !positive(flow.amount))) return;
  const value = (logRate: number) => dated.reduce((total, flow) => total + flow.amount * Math.exp(-logRate * flow.years), 0);
  let lower = -20, upper = 20;
  if (value(lower) < price || value(upper) > price) return;
  for (let i = 0; i < 64; i++) {
    const middle = (lower + upper) / 2;
    if (value(middle) > price) lower = middle;
    else upper = middle;
  }
  const logRate = (lower + upper) / 2;
  return {
    tir: Math.expm1(logRate) * 100,
    duration: dated.reduce((total, flow) => total + flow.years * flow.amount * Math.exp(-logRate * flow.years), 0) / price,
  };
}

export function currentBondTrade(quote: BondQuote | undefined, session: string, now: number) {
  return quote && !quote.issue && positive(quote.value) && positive(quote.at) && quote.at <= now && marketDay(quote.at) === session
    ? { ...quote, value: quote.value, at: quote.at } : undefined;
}

export function pricePerHundred(quote?: BondQuote) {
  const price = positive(quote?.value) && positive(quote?.factor) ? quote.value * quote.factor * 100 : undefined;
  return positive(price) ? price : undefined;
}

export function evaluateMep(pair: MepPair, quotes: Record<string, BondQuote> | undefined, session: string, now: number) {
  const ars = currentBondTrade(quotes?.[quoteKey(pair.ars, "ARS")], session, now);
  const usd = currentBondTrade(quotes?.[quoteKey(pair.usd, "USD")], session, now);
  const numerator = pricePerHundred(ars), denominator = pricePerHundred(usd);
  const rate = numerator !== undefined && denominator !== undefined ? numerator / denominator : undefined;
  return positive(rate) && ars && usd ? { rate, arsAt: ars.at, usdAt: usd.at } : undefined;
}

// The custodian's record-date cutoff can change which cash flows belong to a trade near payment.
export function nearBondPayment(settlement: string, payment: string) {
  const due = Date.parse(payment), settles = Date.parse(settlement);
  if (Math.abs(due - settles) > 7 * dayMilliseconds) return false;
  const priorSession = previousSession(payment);
  if (!priorSession) return Math.abs(due - settles) <= 3 * dayMilliseconds;
  const nextSettlement = settlementDate(priorSession);
  if (settlement > payment) return nextSettlement !== undefined && settlement <= nextSettlement;
  return due - settles <= dayMilliseconds || settlement >= priorSession;
}

export function evaluateBond(bond: Bond, currency: BondCurrency, quote: BondQuote | undefined, today: string,
  now: number, settlement: string | undefined, mep?: number) {
  const species = bond.species[currency];
  const ticker = species ?? bond.id;
  const maturity = bond.flows.at(-1)?.date;
  const displayDate = marketDay(now);
  const flows = bond.flows.filter(flow => flow.date >= displayDate);
  const trade = currentBondTrade(quote, today, now);
  const price = pricePerHundred(trade);
  const change = trade && positive(trade.reference) ? (trade.value / trade.reference - 1) * 100 : undefined;
  const converted = currency === "ARS" ? (price !== undefined && positive(mep) ? price / mep : undefined) : price;
  const priceInUsd = positive(converted) ? converted : undefined;
  const nearPayment = settlement && bond.flows.some(flow => nearBondPayment(settlement, flow.date));
  const eligible = settlement ? bond.flows.filter(flow => flow.date > settlement) : [];
  const metrics = settlement && !nearPayment && positive(priceInUsd) ? bondValue(eligible, settlement, priceInUsd) : undefined;
  const issue = quote?.issue ?? (!species ? `Falta especie en ${bondCurrencies[currency]}`
    : !trade ? "Sin operaciones en la rueda"
    : !positive(price) ? "Unidad de precio sin confirmar"
    : !bond.flows.length ? "Faltan flujos contractuales"
    : !settlement ? "Liquidación 24 h sin confirmar"
    : nearPayment ? "Liquidación próxima al corte de un pago"
    : !eligible.length ? "Sin pagos posteriores a liquidación"
    : currency === "ARS" && !positive(mep) ? "MEP de referencia no disponible"
    : !metrics ? "TIR no disponible" : undefined);
  return { ticker, maturity, flows, price, priceInUsd, at: trade?.at, change: Number.isFinite(change) ? change : undefined,
    issue, tir: metrics?.tir, duration: metrics?.duration };
}
