import { dayMilliseconds, marketDay, previousSession, settlementDate } from "./calendar";
import { positive } from "./model";

export const bondCurrencies = { USD: "USD MEP", ARS: "ARS", EXT: "USD cable" } as const;
export type BondCurrency = keyof typeof bondCurrencies;
export type BondSpecies = { ticker: string; currency: BondCurrency };
export type BondQuote = { value?: number; at?: number; factor?: number; issue?: string };
export const bondCategoryLabels = { soberano: "Soberano Hard Dollar", on: "ON", subsoberano: "Subsoberano" } as const;
export type BondCategory = keyof typeof bondCategoryLabels;
type CashFlow = { date: string; interest: number; principal: number };
type Bond = {
  id: string; issuer: string; category: BondCategory;
  species: Record<BondCurrency, string>; flows: CashFlow[]; source: string;
};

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

export const bonds: readonly Bond[] = [
  {
    id: "AL30", issuer: "Argentina 2030 · Ley argentina", category: "soberano",
    species: { ARS: "AL30", USD: "AL30D", EXT: "AL30C" }, flows: usd2030,
    source: "https://www.argentina.gob.ar/normativa/341172_res381-1_pdf/archivo#page=15",
  },
  {
    id: "GD30", issuer: "Argentina 2030 · Ley Nueva York", category: "soberano",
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

export function bondValue(flows: CashFlow[], settlement: string, price: number) {
  if (!flows.length || !positive(price)) return;
  const dated = flows.map(flow => ({
    years: (Date.parse(flow.date) - Date.parse(settlement)) / dayMilliseconds / 365,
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

export function evaluateBond(bond: Bond, currency: BondCurrency, quote: BondQuote | undefined, today: string,
  now: number, settlement: string | undefined, mep?: number) {
  const ticker = bond.species[currency];
  const maturity = bond.flows.at(-1)?.date;
  const displayDate = marketDay(now);
  const flows = bond.flows.filter(flow => flow.date >= displayDate);
  const hasCurrentTrade = !quote?.issue && positive(quote?.value) && positive(quote?.at) && quote.at <= now && marketDay(quote.at) === today;
  const raw = hasCurrentTrade ? quote?.value : undefined;
  const normalizedPrice = raw !== undefined && positive(quote?.factor) ? raw * quote.factor * 100 : undefined;
  const price = positive(normalizedPrice) ? normalizedPrice : undefined;
  const converted = currency === "ARS" ? (price !== undefined && positive(mep) ? price / mep : undefined) : price;
  const priceInUsd = positive(converted) ? converted : undefined;
  // A local custodian cutoff can differ from the contractual record date.
  // Suspend the yield when T+1 is adjacent to a payment and its entitlement is ambiguous.
  const nearPayment = settlement && bond.flows.some(flow => {
    const due = Date.parse(flow.date), settles = Date.parse(settlement);
    if (Math.abs(due - settles) > 7 * dayMilliseconds) return false;
    const priorSession = previousSession(flow.date);
    if (!priorSession) return Math.abs(due - settles) <= 3 * dayMilliseconds;
    const nextSettlement = settlementDate(priorSession);
    if (settlement > flow.date) return nextSettlement !== undefined && settlement <= nextSettlement;
    return due - settles <= dayMilliseconds || settlement >= priorSession;
  });
  const eligible = settlement ? bond.flows.filter(flow => flow.date > settlement) : [];
  const metrics = settlement && !nearPayment && positive(priceInUsd) ? bondValue(eligible, settlement, priceInUsd) : undefined;
  const issue = quote?.issue ?? (raw === undefined ? "Sin operaciones en la rueda"
    : !positive(price) ? "Unidad de precio sin confirmar"
    : !settlement ? "Liquidación 24 h sin confirmar"
    : nearPayment ? "Liquidación próxima al corte de un pago"
    : !eligible.length ? "Sin pagos posteriores a liquidación"
    : currency === "ARS" && !positive(mep) ? "Ingresá un MEP de referencia para esta rueda"
    : !metrics ? "TIR no disponible" : undefined);
  return { ticker, maturity, flows, price, priceInUsd, at: hasCurrentTrade ? quote?.at : undefined,
    issue, tir: metrics?.tir, duration: metrics?.duration };
}
