import type { DailyHistory } from "../ratios/dailyRatioHistory";
import { dayMilliseconds, marketDay, validDate, type HistoricalSession } from "./calendar";

export const rescueBases = [1, 100, 1000] as const;
export type RescueBasis = typeof rescueBases[number];

export interface Instrument {
  ticker: string;
  id: string;
  maturity?: string;
  priceFactor?: number;
}
export interface Preference {
  ticker: string;
  maturity?: string;
  rescue?: number;
  rescueBasis: RescueBasis;
}
export interface Price {
  value?: number;
  at?: number;
  issue?: string;
}

export const positive = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value > 0;

export function normalizeTicker(text: string) { return text.trim().toUpperCase(); }
export function isTicker(text: string) { return /^[A-Z][A-Z0-9]{1,15}$/.test(text); }
export function usualCapitalizableTicker(ticker: string) {
  return /^[ST](?:0[1-9]|[12][0-9]|3[01])[EFMARJLOSGNDVY][0-9]$/.test(ticker);
}

export function readPreference(raw: unknown, ticker: string): Preference | undefined {
  if (!raw || typeof raw !== "object") return;
  const value = raw as Partial<Preference>;
  if (!isTicker(ticker) || value.ticker !== ticker || !rescueBases.includes(value.rescueBasis as RescueBasis)) return;
  return { ticker, maturity: validDate(value.maturity) ? value.maturity : undefined,
    rescue: positive(value.rescue) ? value.rescue : undefined, rescueBasis: value.rescueBasis! };
}

export function currentTrade(quote: Price | undefined, session: string, now: number): Price | undefined {
  if (!quote || quote.issue) return quote;
  if (quote.at !== undefined && Number.isFinite(quote.at) && quote.at > 0 && quote.at <= now && marketDay(quote.at) === session) return quote;
}

export function evaluate(preference: Preference, instrument: Instrument | undefined, quote: Price | undefined, settlement: string | undefined) {
  const maturity = preference.maturity ?? instrument?.maturity;
  const days = maturity && settlement ? (Date.parse(maturity) - Date.parse(settlement)) / dayMilliseconds : undefined;
  // Matriz's PriceConvertionFactor converts the raw price to pesos per nominal.
  const rawPrice = positive(quote?.value) ? quote.value : undefined;
  const normalized = rawPrice !== undefined && positive(instrument?.priceFactor) ? rawPrice * instrument.priceFactor * 100 : undefined;
  const price = positive(normalized) ? normalized : undefined;
  const rescue = positive(preference.rescue) && rescueBases.includes(preference.rescueBasis)
    ? (preference.rescue / preference.rescueBasis) * 100 : undefined;
  const issues: string[] = [];
  if (!maturity) issues.push("Falta vencimiento");
  if (!positive(rescue)) issues.push("Falta rescate válido en ARS");
  if (!settlement) issues.push("Liquidación T+1 sin confirmar");
  if (days !== undefined && days <= 0) issues.push("Vence en o antes de liquidar");
  if (!instrument) issues.push("Sin especie T+1 en el catálogo");
  else if (!positive(instrument.priceFactor) || (rawPrice !== undefined && price === undefined)) issues.push("Unidad del precio sin confirmar");
  if (instrument && rawPrice === undefined) issues.push(quote?.issue ?? "Sin precio");
  const value = issues.length === 0 && positive(days) && positive(rescue) && positive(price)
    ? Math.expm1((Math.log(rescue) - Math.log(price)) * (30 / days)) * 100 : undefined;
  if (value !== undefined && !Number.isFinite(value)) issues.push("TEM fuera de rango");
  return { maturity, days, price, rawPrice, at: quote?.at, issues, tem: Number.isFinite(value) ? value : undefined };
}

export type Evaluation = ReturnType<typeof evaluate>;
export type AverageEvaluation = Evaluation & { samples: number };

export function evaluateAverage(preference: Preference, instrument: Instrument | undefined,
  history: DailyHistory[string] | undefined, sessions: HistoricalSession[]): AverageEvaluation {
  const closes = new Map(history?.points.map(point => [point.day, point.value]));
  const values = sessions.flatMap(({ day, settlement }) => {
    const close = closes.get(day);
    if (close === undefined) return [];
    const { days, price, tem } = evaluate(preference, instrument, { value: close }, settlement);
    return tem !== undefined && days !== undefined && price !== undefined ? [{ days, price, tem }] : [];
  });
  if (!values.length) {
    const settlement = sessions.filter(session => session.settlement).at(-1)?.settlement;
    const value = evaluate(preference, instrument, { issue: history?.issue ?? "Sin cierres con TEM válida en el período" }, settlement);
    return { ...value, days: undefined, samples: 0 };
  }
  const average = (key: "days" | "price" | "tem") => values.reduce((sum, value) => sum + value[key] / values.length, 0);
  return { maturity: preference.maturity ?? instrument?.maturity, samples: values.length, days: average("days"),
    price: average("price"), tem: average("tem"), rawPrice: undefined, at: undefined,
    issues: history?.issue ? [history.issue] : [] };
}
export interface Point { ticker: string; days: number; tem: number }

export function dayAxis(days: number[]) {
  const earliest = Math.min(...days), latest = Math.max(...days);
  const margin = Math.max(2, Math.ceil((latest - earliest) * 0.06));
  const start = Math.max(0, Math.floor(earliest - margin)), end = Math.ceil(latest + margin);
  const targetStep = (end - start) / 5;
  const magnitude = 10 ** Math.floor(Math.log10(targetStep));
  const multiple = [1, 2, 5, 10].find(value => value * magnitude >= targetStep) ?? 10;
  const step = Math.max(1, multiple * magnitude);
  const first = Math.ceil(start / step) * step;
  const ticks = Array.from({ length: Math.floor((end - first) / step) + 1 }, (_, index) => first + index * step);
  return { start, end, ticks };
}

export function logFit(points: Point[]) {
  if (new Set(points.map(point => point.days)).size < 2) return [];
  const minimum = Math.min(...points.map(point => point.days));
  const maximum = Math.max(...points.map(point => point.days));
  const logDays = points.map(point => Math.log(point.days));
  const meanX = logDays.reduce((sum, value) => sum + value / points.length, 0);
  const meanY = points.reduce((sum, point) => sum + point.tem / points.length, 0);
  const slope = points.reduce((sum, point, index) => sum + (logDays[index] - meanX) * (point.tem - meanY), 0)
    / logDays.reduce((sum, value) => sum + (value - meanX) ** 2, 0);
  const fit = Array.from({ length: 33 }, (_, index) => {
    const days = minimum + (maximum - minimum) * index / 32;
    return { days, tem: meanY + slope * (Math.log(days) - meanX) };
  });
  return fit.every(point => Number.isFinite(point.tem)) ? fit : [];
}
