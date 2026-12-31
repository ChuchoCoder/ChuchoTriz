import type { OfficialDollar } from "../bcraA3500";
import { isoDay } from "../bcraA3500";
import type { DailyHistory } from "../ratios/dailyRatioHistory";
import { calendarEnd, dayMilliseconds, projectCerPaymentDate, settlementDate } from "./calendar";
import { cerFixing, type CerBond, cerBonds } from "./cerBonds";
import { monthOffset, type IpcPublication, type RemEdition } from "./inflationSources";
import { positive, type Instrument, type Preference } from "./model";

export type InflationPair = { fixed: Instrument; cer: Instrument; bond: CerBond; maturity: string; rescue: number };
export type InflationRow = {
  pair: InflationPair; day: string; settlement?: string; paidFixing?: string; published?: IpcPublication; known?: string;
  fixedPrice?: number; cerPrice?: number; residual?: number; monthly?: number; remResidual?: number; remMonthly?: number;
  remDay?: string; period?: string; status: string;
  tradeTimes?: readonly [number, number];
};
export type InflationMetric = "monthly" | "residual";

export function inflationPairs(preferences: Preference[], fixed: Instrument[], cer: Instrument[]) {
  const nominal = new Map(fixed.map(item => [item.ticker, item]));
  const indexed = new Map(cer.map(item => [item.ticker, item]));
  return preferences.flatMap(preference => {
    const security = nominal.get(preference.ticker);
    const maturity = preference.maturity ?? security?.maturity;
    if (!security || !positive(security.priceFactor) || !maturity || !positive(preference.rescue) ||
      security.maturity && security.maturity !== maturity) return [];
    return cerBonds.flatMap(bond => {
      const item = indexed.get(bond.ticker);
      if (!item || !positive(item.priceFactor) || bond.maturity !== maturity || item.maturity && item.maturity !== maturity ||
        bond.flows.length !== 1 || bond.flows[0].interest !== 0) return [];
      return [{ fixed: security, cer: item, bond, maturity, rescue: preference.rescue! / preference.rescueBasis * 100 }];
    });
  }).sort((a, b) => a.maturity.localeCompare(b.maturity) || a.fixed.ticker.localeCompare(b.fixed.ticker));
}

function workday(day: string, closures: ReadonlySet<string>) {
  return new Date(day).getUTCDay() % 6 !== 0 && projectCerPaymentDate(day) === day && !closures.has(day) &&
    // Güemes moves to Monday in 2027 under article 6 of Ley 27.399.
    day !== "2027-06-21";
}

function estimatedFixing(date: string, closures: ReadonlySet<string>) {
  const verified = cerFixing(date);
  if (verified) return verified;
  let last = Date.parse(date), remaining = 10;
  while (remaining) {
    last -= dayMilliseconds;
    if (workday(isoDay(last), closures)) remaining--;
  }
  return isoDay(last);
}

function settlement(day: string, closures: ReadonlySet<string>) {
  if (day < calendarEnd) {
    const verified = settlementDate(day);
    if (verified || day < isoDay(Date.parse(calendarEnd) - 7 * dayMilliseconds)) return verified;
  }
  let next = Date.parse(day) + dayMilliseconds;
  while (!workday(isoDay(next), closures)) next += dayMilliseconds;
  return isoDay(next);
}

function monthlyWeights(start: string, end: string) {
  const result: { month: string; weight: number }[] = [];
  const finish = Date.parse(end);
  let from = Date.parse(start);
  while (from < finish) {
    const month = isoDay(from).slice(0, 7);
    const to = Date.parse(monthOffset(month, 1) + "-15");
    result.push({ month: monthOffset(month, -1), weight: (Math.min(finish, to) - from) / (to - from) });
    from = to;
  }
  return result;
}

export function inflationRows(pairs: InflationPair[], fixed: DailyHistory, cer: DailyHistory, rates: OfficialDollar,
  publications: IpcPublication[], rem: RemEdition[], closures: ReadonlySet<string>, observationHour?: number) {
  const quotes = (history: DailyHistory) => new Map(Object.entries(history).map(([ticker, entry]) =>
    [ticker, new Map(entry.points.map(point => [isoDay(point.day), point.value]))]));
  const fixedCloses = quotes(fixed), cerCloses = quotes(cer);
  const days = [...new Set([...fixedCloses.values(), ...cerCloses.values()].flatMap(series => [...series.keys()]))].sort();
  const row = (pair: InflationPair, day: string): InflationRow => {
    const liquidation = settlement(day, closures);
    const fixedPrice = (fixedCloses.get(pair.fixed.ticker)?.get(day) ?? 0) * pair.fixed.priceFactor! * 100;
    const cerPrice = (cerCloses.get(pair.cer.ticker)?.get(day) ?? 0) * pair.cer.priceFactor! * 100;
    const base = { pair, day, settlement: liquidation, fixedPrice: fixedPrice || undefined, cerPrice: cerPrice || undefined };
    if (!liquidation) return { ...base, status: "Liquidación sin confirmar" };
    if (liquidation >= pair.maturity || liquidation >= pair.bond.flows[0].date) {
      return { ...base, status: "Liquidación sin derecho al pago" };
    }
    const paidFixing = estimatedFixing(pair.bond.flows[0].date, closures);
    const cutoff = observationHour ?? (day.endsWith("-12-24") ? 15 : 17);
    const published = publications.findLast(item => item.day < day || item.day === day && item.hour < cutoff);
    if (!published) return { ...base, paidFixing, status: "Publicación de IPC sin confirmar" };
    const known = monthOffset(published.month, 2) + "-15";
    const data = { ...base, paidFixing, published, known };
    if (paidFixing <= known) return { ...data, status: "CER ya fijado" };
    const knownRate = rates[known];
    const weights = monthlyWeights(known, paidFixing);
    const months = weights.reduce((sum, item) => sum + item.weight, 0);
    const first = weights[0].month, last = weights.at(-1)!;
    const period = `${first}${last.month === first ? "" : " a " + last.month}${last.weight < 1 ? " (mes final parcial)" : ""}`;
    // Historical publications without a verified time enter at the next close.
    const report = rem.findLast(item => item.published < day);
    const logRem = report && weights.every(item => Number.isFinite(report.medians[item.month]))
      ? weights.reduce((sum, item) => sum + item.weight * Math.log1p(report.medians[item.month]), 0) : undefined;
    const comparison = { ...data, period, remDay: logRem === undefined ? undefined : report?.published,
      remResidual: logRem === undefined ? undefined : Math.expm1(logRem), remMonthly: logRem === undefined ? undefined : Math.expm1(logRem / months) };
    if (!fixedPrice || !cerPrice) return { ...comparison, status: "Sin cierre comparable" };
    if (!positive(knownRate)) return { ...comparison, status: "Falta el valor oficial de CER" };
    const factor = cerPrice * (pair.rescue / fixedPrice) / (pair.bond.flows[0].principal * knownRate / pair.bond.baseCer);
    if (!positive(factor)) return { ...comparison, status: "Factor de equilibrio inválido" };
    return { ...comparison, residual: factor - 1, monthly: Math.expm1(Math.log(factor) / months), status: "Comparable" };
  };
  return days.map(day => ({ day, rows: pairs.filter(pair => day < pair.maturity).map(pair => row(pair, day)) }));
}
