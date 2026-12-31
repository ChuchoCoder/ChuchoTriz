import { dayMilliseconds, validDate } from "./calendar";
import { positive } from "./model";
import officialDollar from "./officialDollar.json";
import { readDollarRate } from "../ratios/officialDollar";

type Close = { day: number; value: number };

export type DollarFuture = {
  ticker: string;
  maturity: string;
  points: Close[];
  issue?: string;
};

export type DollarFuturesHistory = { contracts: DollarFuture[]; spot: Close[] };
export type DollarReferenceSource = "matriz" | "bcra" | "manual";
export type DollarReferenceMode = Exclude<DollarReferenceSource, "manual"> | "auto";
type DollarReference = { value: number; source: DollarReferenceSource };
type ReferenceSeries = ReadonlyMap<number, DollarReference>;

export const futuresLookback = 90;
export const officialDollarSource = "https://www.bcra.gob.ar/tipo-cambio-referencia-comunicacion-a-3500-tcnpm/";
export const dollarReferencePrefix = "DollarFutures:A3500:";
export const officialDollarPrefix = "DollarFutures:BCRA:";
export const referenceLabels: Record<DollarReferenceSource, string> = {
  bcra: "A 3500 · BCRA", matriz: "DLR/SPOT · Matriz", manual: "Referencia manual",
};

export const isoDay = (day: number) => new Date(day).toISOString().slice(0, 10);

export function readDollarReferences(values: Record<string, unknown>, prefix: string): Record<string, number> {
  return Object.fromEntries(Object.entries(values).flatMap(([key, rate]) => {
    if (!key.startsWith(prefix)) return [];
    const date = key.slice(prefix.length);
    return validDate(date) && positive(rate) ? [[date, rate]] : [];
  }));
}

export function dollarReferenceSeries(mode: DollarReferenceMode, spot: Close[], provisionalDays: ReadonlySet<number>,
  imported: Record<string, number>, manual: Record<string, number>): ReferenceSeries {
  const rates = new Map<number, DollarReference>();
  if (mode !== "bcra") {
    for (const { day, value } of spot) {
      if ((mode === "matriz" || provisionalDays.has(day)) && Number.isSafeInteger(day) && day % dayMilliseconds === 0 && positive(value)) {
        rates.set(day, { value, source: "matriz" });
      }
    }
  }
  if (mode !== "matriz") {
    for (const [date, value] of [...officialDollar, ...Object.entries(imported)]) {
      if (typeof date === "string" && validDate(date) && positive(value)) rates.set(Date.parse(date), { value, source: "bcra" });
    }
  }
  for (const [date, value] of Object.entries(manual)) {
    if (validDate(date) && positive(value)) rates.set(Date.parse(date), { value, source: "manual" });
  }
  return rates;
}

export function parseOfficialDollar(text: string): Record<string, number> {
  try {
    const response = JSON.parse(text);
    if (response.status === 200 && Array.isArray(response.results) && response.results.length === 1) {
      const [{ idVariable, detalle }] = response.results;
      const rows = Array.isArray(detalle) ? detalle : [];
      if (idVariable === 5 && rows.length > 0 && rows.length <= 366 &&
        rows.every(row => typeof row?.fecha === "string" && validDate(row.fecha) && positive(row.valor)) &&
        new Set(rows.map(row => row.fecha)).size === rows.length) {
        return Object.fromEntries(rows.map(row => [row.fecha, row.valor]));
      }
    }
  } catch { /* A malformed response uses the same message as a response for another series. */ }
  throw Error("Pegá la respuesta JSON de la serie A 3500 del BCRA.");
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
    const value = readDollarRate(raw);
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

export function closeDates(contracts: DollarFuture[]) {
  return [...new Set(contracts.flatMap(contract => contract.points.filter(point => positive(point.value) &&
    point.day < Date.parse(contract.maturity)).map(point => point.day)))].sort((a, b) => a - b);
}

export function lastContractClose(contract: DollarFuture) {
  const maturity = Date.parse(contract.maturity);
  return contract.points.reduce<number | undefined>((day, point) =>
    point.day < maturity && positive(point.value) && (day === undefined || point.day > day) ? point.day : day, undefined);
}

export function sessionDates(dates: number[], spot: ReferenceSeries) {
  const paired = dates.filter(day => spot.has(day));
  return { latest: paired.at(-1) ?? dates.at(-1), latestClose: dates.at(-1), available: paired };
}

export function futureRow(contract: DollarFuture, day: number, spot: ReferenceSeries, comparisons: number[],
  observation?: { value: number; at?: number }) {
  const maturity = Date.parse(contract.maturity);
  const days = (maturity - day) / dayMilliseconds;
  const closes = new Map(contract.points.map(point => [point.day, point.value]));
  const price = observation?.value ?? closes.get(day);
  const reference = spot.get(day);
  const rate = futureRate(price, reference?.value, days);
  const observations = comparisons.filter(date => date < day).flatMap(date => {
    const historical = spot.get(date);
    const value = futureRate(closes.get(date), historical?.value, (maturity - date) / dayMilliseconds);
    return value === undefined || !historical ? [] : [{ value, source: historical.source }];
  });
  const prior = observations.length ? observations.reduce((total, item) => total + item.value, 0) / observations.length : undefined;
  const mixedSources = rate !== undefined && observations.some(item => item.source !== reference?.source);
  return { ticker: contract.ticker, expiry: contract.maturity, x: maturity / dayMilliseconds, day, days, price, rate, prior,
    at: observation?.at, reference,
    samples: observations.length, mixedSources, change: rate === undefined || prior === undefined ? undefined : (rate - prior) * 100,
    issue: contract.issue };
}

export function futureValuation(contract: DollarFuture, latest: number, today: number, references: ReferenceSeries,
  comparisons: number[], observation?: { value: number; at?: number }) {
  const newest = observation && today < Date.parse(contract.maturity)
    ? futureRow(contract, today, references, comparisons, observation) : undefined;
  if (newest?.rate !== undefined) return newest;
  const matched = contract.points.reduce<number | undefined>((day, point) =>
    point.day <= latest && references.has(point.day) && (day === undefined || point.day > day) ? point.day : day, undefined);
  if (matched !== undefined) return futureRow(contract, matched, references, comparisons);
  const lastClose = lastContractClose(contract);
  if (lastClose !== undefined) return futureRow(contract, lastClose, references, comparisons);
  return newest ?? futureRow(contract, latest, references, comparisons);
}
