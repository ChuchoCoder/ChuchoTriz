import { bondValue, currentBondTrade, nearBondPayment, pricePerHundred, type BondQuote, type CashFlow } from "./bonds";
import { dayMilliseconds, projectCerPaymentDate, validDate } from "./calendar";
import { legacyCerBonds } from "./legacyCerBonds";
import { positive } from "./model";

type CerFlow = CashFlow & { scheduledDate?: string; accrualStart?: string };
export const cerGroups = [
  { id: "zero", label: "BONCER cero cupón", compact: "Cero cupón", mark: "●", icon: "banknote" },
  { id: "coupon", label: "BONCER con cupón", compact: "Con cupón", mark: "■", icon: "bank" },
  { id: "lecer", label: "LECER", compact: "LECER", mark: "▲", icon: "operations" },
  { id: "exchange", label: "Canje CER", compact: "Canje CER", mark: "◆", icon: "exchange" },
] as const;
export type CerGroup = typeof cerGroups[number]["id"];
export type CerBond = {
  ticker: string;
  group: CerGroup;
  maturity: string;
  baseDate: string;
  baseCer: number;
  source: string;
  flows: CerFlow[];
};

const terms2024 = "https://www.argentina.gob.ar/normativa/nacional/resolución-8-2024-396340/texto";
const termsJune2026 = "https://www.argentina.gob.ar/normativa/nacional/norma-427225/texto";
const termsMarch2026 = "https://www.argentina.gob.ar/normativa/nacional/norma-424419/texto";
function zero(ticker: string, maturity: string, baseDate: string, baseCer: number, source: string, group: "zero" | "lecer" = "zero"): CerBond {
  return { ticker, group, maturity, baseDate, baseCer, source,
    flows: [{ date: projectCerPaymentDate(maturity), scheduledDate: maturity, interest: 0, principal: 100 }] };
}

// Official base fixings from BCRA series 30. Reopenings keep the original base.
export const cerBonds: readonly CerBond[] = [
  zero("X29E7", "2027-01-29", "2026-07-31", 815.43451086916, "https://www.argentina.gob.ar/normativa/nacional/norma-428864/texto", "lecer"),
  zero("TZXM7", "2027-03-31", "2024-05-06", 361.31760345721, "https://www.argentina.gob.ar/node/439747"),
  zero("TZXA7", "2027-04-30", "2025-11-12", 651.89806244294, "https://www.argentina.gob.ar/normativa/nacional/resolución-60-2025-420652/texto"),
  zero("TZXY7", "2027-05-31", "2025-11-28", 659.67889566652, "https://www.argentina.gob.ar/normativa/nacional/resolución-63-2025-421383/texto"),
  zero("TZX27", "2027-06-30", "2024-01-18", 200.38801458912, terms2024),
  zero("TZXS7", "2027-09-30", "2026-03-13", 723.05998062192, termsMarch2026),
  zero("TZXO7", "2027-10-29", "2026-06-16", 791.48970450621, termsJune2026),
  zero("TZXD7", "2027-12-15", "2024-03-01", 271.04755550913, "https://www.argentina.gob.ar/normativa/nacional/resolución-16-2024-397316/texto"),
  zero("TZXM8", "2028-03-31", "2026-03-16", 725.20640921375, termsMarch2026),
  zero("TZX28", "2028-06-30", "2024-01-18", 200.38801458912, terms2024),
  zero("TZXS8", "2028-09-29", "2026-03-13", 723.05998062192, termsMarch2026),
  {
    ticker: "TX28", group: "coupon", maturity: "2028-11-09", baseDate: "2020-08-21", baseCer: 22.54395108959,
    source: "https://www.argentina.gob.ar/sites/default/files/infoleg/dec676-4-341150.pdf#page=5",
    flows: [
      "2024-05-09", "2024-11-09", "2025-05-09", "2025-11-09", "2026-05-09",
      "2026-11-09", "2027-05-09", "2027-11-09", "2028-05-09", "2028-11-09",
    ].map((scheduledDate, index, dates) => ({
      date: projectCerPaymentDate(scheduledDate), scheduledDate, accrualStart: dates[index - 1] ?? "2023-11-09",
      principal: 10, interest: (100 - index * 10) * 0.0225 / 2,
    })),
  },
  zero("TZXD8", "2028-12-15", "2026-06-16", 791.48970450621, termsJune2026),
  zero("TZXM9", "2029-03-28", "2026-03-16", 725.20640921375, termsMarch2026),
  {
    ticker: "TX31", group: "coupon", maturity: "2031-11-30", baseDate: "2022-05-13", baseCer: 46.9130015738,
    source: "https://www.argentina.gob.ar/normativa/nacional/resolución-40-2022-373271/texto",
    flows: Array.from({ length: 6 }, (_, i) => 2026 + i).flatMap(year => [`${year}-05-30`, `${year}-11-30`])
      .map((scheduledDate, index, dates) => ({
        date: projectCerPaymentDate(scheduledDate), scheduledDate, accrualStart: dates[index - 1] ?? "2025-11-30",
        principal: index >= 2 ? 10 : 0, interest: (100 - Math.max(0, index - 2) * 10) * 0.025 / 2,
      })),
  },
  ...legacyCerBonds,
];

// BCRA C 99321 and series 31 for December 2025. C 101352, C 102390 and A 8487 for 2026.
const bankCalendarStart = "2025-12-01";
const bankClosures = new Set([
  "2025-12-08", "2025-12-25",
  "2026-01-01", "2026-02-16", "2026-02-17", "2026-03-23", "2026-03-24", "2026-04-02", "2026-04-03",
  "2026-05-01", "2026-05-25", "2026-06-15", "2026-07-09", "2026-07-10", "2026-08-17", "2026-10-12",
  "2026-11-06", "2026-11-09", "2026-11-10", "2026-11-23", "2026-12-07", "2026-12-08", "2026-12-25",
  "2027-01-01",
]);

export function cerFixing(settlement: string) {
  if (!validDate(settlement) || settlement < "2026-01-01" || settlement > "2027-01-04") return;
  let date = settlement, counted = 0;
  while (counted < 10) {
    const day = new Date(Date.parse(date) - dayMilliseconds);
    date = day.toISOString().slice(0, 10);
    if (date < bankCalendarStart) return;
    if (day.getUTCDay() % 6 !== 0 && !bankClosures.has(date)) counted++;
  }
  return date;
}

export function days30360(from: string, to: string) {
  const [y1, m1, d1] = from.split("-").map(Number);
  const [y2, m2, d2] = to.split("-").map(Number);
  return (y2 - y1) * 360 + (m2 - m1) * 30 + Math.min(d2, 30) - Math.min(d1, 30);
}

const roundCer = (value: number) => Math.round(value * 10_000) / 10_000;

export function evaluateCerBond(bond: CerBond, quote: BondQuote | undefined, session: string, now: number,
  settlement: string | undefined, cer: number | undefined) {
  const trade = currentBondTrade(quote, session, now);
  const price = pricePerHundred(trade);
  const result = valueCerBond(bond, price, settlement, cer);
  const issue = quote?.issue ?? (!trade ? "Sin operaciones en la rueda"
    : price === undefined ? "Unidad de precio sin confirmar" : result.issue);
  return { bond, price, at: trade?.at, ...result, issue };
}

export function valueCerBond(bond: CerBond, price: number | undefined, settlement: string | undefined, cer: number | undefined) {
  const factor = positive(cer) ? roundCer(roundCer(cer) / roundCer(bond.baseCer)) : undefined;
  const flows = settlement ? bond.flows.filter(flow => flow.date > settlement) : [];
  const nearPayment = settlement && bond.flows.some(flow =>
    nearBondPayment(settlement, flow.date) || (flow.scheduledDate && flow.scheduledDate !== flow.date &&
      (nearBondPayment(settlement, flow.scheduledDate) || flow.scheduledDate <= settlement && settlement <= flow.date)));
  const metrics = settlement && factor && price && !nearPayment
    ? bondValue(flows, settlement, price / factor, (from, to) => days30360(from, to) / 360) : undefined;
  const residual = flows.reduce((total, flow) => total + flow.principal, 0);
  const next = flows[0];
  const accrued = settlement && next?.accrualStart && next.scheduledDate
    ? next.interest * Math.max(0, days30360(next.accrualStart, settlement)) / days30360(next.accrualStart, next.scheduledDate) : 0;
  const technical = factor && residual && !nearPayment ? (residual + accrued) * factor : undefined;
  const issue = !settlement ? "Liquidación sin confirmar"
    : nearPayment ? "Liquidación próxima al corte de un pago"
    : !flows.length ? "Sin pagos posteriores a la liquidación"
    : !factor ? "CER pendiente"
    : !metrics ? "TIR no disponible" : undefined;
  return { factor, flows, issue, technical,
    parity: price && technical ? price / technical * 100 : undefined,
    tir: metrics?.tir, duration: metrics && metrics.duration / (1 + metrics.tir / 100) };
}
