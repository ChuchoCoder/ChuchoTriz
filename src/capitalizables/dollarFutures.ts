import { dayMilliseconds, validDate } from "./calendar";
import { positive } from "./model";
import officialDollar from "./officialDollar.json";

type Close = { day: number; value: number };

export type DollarFuture = {
  ticker: string;
  maturity: string;
  points: Close[];
  issue?: string;
};

export type DollarFuturesHistory = { contracts: DollarFuture[]; spot: Close[] };
export type DollarReferenceSource = "matriz" | "bcra";

export const futuresLookback = 90;
export const officialDollarSource = "https://www.bcra.gob.ar/tipo-cambio-referencia-comunicacion-a-3500-tcnpm/";
export const dollarReferencePrefix = "DollarFutures:A3500:";

export const isoDay = (day: number) => new Date(day).toISOString().slice(0, 10);

export function readDollarReferences(values: Record<string, unknown>): Record<string, number> {
  return Object.fromEntries(Object.entries(values).flatMap(([key, rate]) => {
    if (!key.startsWith(dollarReferencePrefix)) return [];
    const date = key.slice(dollarReferencePrefix.length);
    return validDate(date) && positive(rate) ? [[date, rate]] : [];
  }));
}

export function dollarReferenceSeries(source: DollarReferenceSource, spot: Close[], manual: Record<string, number>) {
  const rates = new Map<number, number>();
  if (source === "matriz") {
    for (const { day, value } of spot) if (Number.isSafeInteger(day) && day % dayMilliseconds === 0 && positive(value)) rates.set(day, value);
  } else {
    for (const [date, rate] of officialDollar) {
      if (typeof date === "string" && validDate(date) && positive(rate)) rates.set(Date.parse(date), rate);
    }
  }
  for (const [date, rate] of Object.entries(manual)) {
    if (validDate(date) && positive(rate)) rates.set(Date.parse(date), rate);
  }
  return rates;
}

export function parseDollarReferences(text: string) {
  const lines = text.trim().split(/\r?\n/).filter(line => line.trim());
  if (!text.trim() || lines.length > 366) throw Error("Pegá entre 1 y 366 referencias.");
  const values = new Map<string, number>();
  for (const [index, line] of lines.entries()) {
    const [enteredDate, raw = "", ...extra] = line.split(/[;\t]/).map(field => field.trim());
    const local = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(enteredDate);
    const date = local ? `${local[3]}-${local[2].padStart(2, "0")}-${local[1].padStart(2, "0")}` : enteredDate;
    if (/^\d{1,3}\.\d{3}$/.test(raw)) throw Error(`Revisá el valor de la fila ${index + 1}. Para los enteros, omití el separador de miles.`);
    const normalized = /^\d{1,3}(?:\.\d{3})+,\d+$/.test(raw) ? raw.replaceAll(".", "") : raw;
    const value = /^\d+(?:[.,]\d+)?$/.test(normalized) ? Number(normalized.replace(",", ".")) : undefined;
    if (extra.length || !validDate(date) || !positive(value) || values.has(date)) {
      throw Error(`Revisá la fila ${index + 1}. Usá una fecha válida y un valor de referencia positivo por fila.`);
    }
    values.set(date, value);
  }
  return Object.fromEntries(values);
}

export function futureRate(price: number | undefined, spot: number | undefined, days: number) {
  if (!positive(price) || !positive(spot) || !positive(days)) return;
  const result = (price / spot - 1) * 36_500 / days;
  return Number.isFinite(result) ? result : undefined;
}

export function sessionDates(contracts: DollarFuture[], spot: ReadonlyMap<number, number>) {
  const dates = [...new Set(contracts.flatMap(contract => contract.points.filter(point => positive(point.value) &&
    point.day < Date.parse(contract.maturity)).map(point => point.day)))].sort((a, b) => a - b);
  const paired = dates.filter(day => spot.has(day));
  return { latest: paired.at(-1) ?? dates.at(-1), latestClose: dates.at(-1), available: paired };
}

export function futureRow(contract: DollarFuture, day: number, spot: ReadonlyMap<number, number>, comparisons: number[]) {
  const maturity = Date.parse(contract.maturity);
  const days = (maturity - day) / dayMilliseconds;
  const closes = new Map(contract.points.map(point => [point.day, point.value]));
  const price = closes.get(day);
  const rate = futureRate(price, spot.get(day), days);
  const observations = comparisons.flatMap(date => {
    const value = futureRate(closes.get(date), spot.get(date), (maturity - date) / dayMilliseconds);
    return value === undefined ? [] : [value];
  });
  const prior = observations.length ? observations.reduce((total, value) => total + value, 0) / observations.length : undefined;
  return { ticker: contract.ticker, expiry: contract.maturity, x: maturity / dayMilliseconds, days, price, rate, prior,
    samples: observations.length, change: rate === undefined || prior === undefined ? undefined : (rate - prior) * 100, issue: contract.issue };
}
