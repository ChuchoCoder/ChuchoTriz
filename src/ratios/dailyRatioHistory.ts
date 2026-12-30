import { calculateRatio, currentPriceFactor, referenceCQuote, referencePrice, type RatioFormat, type RatioPair, type RatioQuote } from "./model";
import { isoDay, officialDollarAt, spotId, type OfficialDollar, type ReferenceSource } from "./officialDollar";

export const dayMilliseconds = 86400000;
export const movingCloseCount = 20;
export const maxHistoryDays = 366;
const marketDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" });

export interface DailyRange { from: number; to: number }
export interface DailyClose { day: number; value: number }
export type DailyHistory = Record<string, { points: DailyClose[]; issue?: string }>;
export interface DailyHistoryRequest extends DailyRange {
  contextId: string; ids: string[]; refresh: boolean; older?: true; exact?: true;
}
export type ReadDailyHistory = (request: DailyHistoryRequest, signal: AbortSignal) => Promise<DailyHistory>;
export interface HistoryPair { a: string; b: string; c?: string; priceFactor?: number; format?: RatioFormat; reverse?: boolean }
export type BandMode = "static" | "moving";
export interface MonitorBandPreferences { mode: BandMode; months: 1 | 3 }
export interface DailyPoint { day: number; value?: number; priceA?: number; priceB?: number; priceC?: number; source?: ReferenceSource }
export interface Deviation { mean: number; sigma: number }
export interface CloseBand extends Deviation { range: DailyRange; closes: DailyPoint[]; observed?: DailyPoint[] }

export function marketDay(now: number) {
  return Date.parse(marketDate.format(now));
}

export function monthRange(to: number, months: number): DailyRange {
  const end = new Date(to), day = end.getUTCDate();
  end.setUTCDate(1);
  end.setUTCMonth(end.getUTCMonth() - months);
  const monthEnd = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() + 1, 0));
  end.setUTCDate(Math.min(day, monthEnd.getUTCDate()));
  return { from: end.getTime(), to };
}

export function closedHistoryRange({ from, to }: DailyRange, today: number): DailyRange {
  const lastClose = Math.min(to, today - dayMilliseconds);
  return { from: Math.min(from, lastClose), to: lastClose };
}

export function displayValue(ratio: number | undefined, format?: RatioFormat) {
  if (ratio === undefined) return;
  const value = format === "percent" ? (ratio - 1) * 100 : ratio;
  return Number.isFinite(value) ? value : undefined;
}

export function currentDailyPoint(pair: RatioPair, today: number, quotes: Record<string, RatioQuote>, reverse = false): DailyPoint | undefined {
  const a = quotes[pair.a.id], b = quotes[pair.b.id], c = referenceCQuote(quotes, pair);
  const inputs = pair.c ? [a, b, c] : [a, b];
  if (!inputs.every(quote => quote?.tradedAt !== undefined && marketDay(quote.tradedAt) === today)) return;
  if (pair.c?.id === spotId && (referencePrice(a?.last, 1) === undefined || referencePrice(b?.last, 1) === undefined)) return;
  const value = displayValue(calculateRatio(reverse ? b : a, reverse ? a : b, c).ratio, pair.format);
  if (value !== undefined) return { day: today, value, priceA: a?.last, priceB: b?.last, priceC: pair.c && quotes[pair.c.id]?.last,
    ...(pair.c?.id === spotId ? { source: "live" } : {}) };
}

export function datedSpotReference(quote?: RatioQuote, priceFactor?: number): DailyClose | undefined {
  if (!quote?.referenceDate || quote.issue) return;
  const day = Date.parse(quote.referenceDate);
  const value = referencePrice(quote.reference, currentPriceFactor({ priceFactor }, quote));
  if (value !== undefined && Number.isFinite(day) && isoDay(day) === quote.referenceDate) return { day, value };
}

export function dailyRatioPoints(pair: HistoryPair, history: DailyHistory, imported?: OfficialDollar, spotQuote?: DailyClose): DailyPoint[] {
  const closes = (id: string) => new Map((history[id]?.points ?? []).map(point => [point.day, point.value]));
  const a = closes(pair.a), b = closes(pair.b), c = pair.c ? closes(pair.c) : undefined;
  const spot = pair.c === spotId;
  const observed = new Set([...a.keys(), ...b.keys(), ...(spot ? [] : c?.keys() ?? [])]);
  if (spot && observed.size > 1) {
    const first = Math.min(...observed), last = Math.max(...observed);
    for (let day = first + dayMilliseconds; day < last; day += dayMilliseconds) {
      if (!observed.has(day) && officialDollarAt(day, imported) !== undefined) observed.add(day);
    }
  }
  const days = [...observed].sort((left, right) => left - right);
  const hasSpotPrices = (day: number) => referencePrice(a.get(day), 1) !== undefined && referencePrice(b.get(day), 1) !== undefined;
  const latestPaired = spot ? days.findLast(hasSpotPrices) : undefined;
  return days.map(day => {
    const priceA = a.get(day), priceB = b.get(day);
    if (spot && !hasSpotPrices(day)) return { day, value: undefined, priceA, priceB };
    const official = spot ? officialDollarAt(day, imported) : undefined;
    const provisional = day === latestPaired ? (spotQuote?.day === day ? spotQuote.value : c?.get(day)) : undefined;
    const priceC = spot ? official ?? provisional : c?.get(day);
    const ratio = calculateRatio({ last: pair.reverse ? priceB : priceA }, { last: pair.reverse ? priceA : priceB },
      c ? { last: spot ? priceC : referencePrice(priceC, pair.priceFactor) } : undefined).ratio;
    const value = displayValue(ratio, pair.format);
    if (value === undefined) return spot ? { day, value, priceA, priceB } : { day, value };
    return { day, value, priceA, priceB, priceC, ...(spot ? { source: official === undefined ? "spot" : "bcra" } : {}) };
  });
}

export function spotSignalCloses(pair: HistoryPair, history: DailyHistory, sample: DailyPoint[], from: number, official?: OfficialDollar) {
  const withSample = (id: string, field: "priceA" | "priceB") => {
    const series = history[id];
    const previous = (series?.points ?? []).filter(point => point.day < from);
    const closes = [...previous];
    for (const point of sample) {
      const value = point[field];
      if (value !== undefined) closes.push({ day: point.day, value });
    }
    return { ...series, points: closes };
  };
  const observed = dailyRatioPoints(pair, { ...history, [pair.a]: withSample(pair.a, "priceA"), [pair.b]: withSample(pair.b, "priceB") }, official);
  const visible = new Map(sample.map(point => [point.day, point]));
  for (const point of observed) {
    if (point.day >= from && (point.source === "bcra" || !visible.has(point.day) && point.value === undefined)) visible.set(point.day, point);
  }
  return {
    previous: observed.filter(point => point.day < from && point.source !== "spot"),
    visible: [...visible.values()].sort((a, b) => a.day - b.day),
  };
}

export function mergeDailyHistory(earlier: DailyHistory, later: DailyHistory): DailyHistory {
  return Object.fromEntries([...new Set([...Object.keys(earlier), ...Object.keys(later)])].map(id => {
    const issue = later[id]?.issue ?? earlier[id]?.issue;
    return [id, { points: [...(earlier[id]?.points ?? []), ...(later[id]?.points ?? [])], ...(issue ? { issue } : {}) }];
  }));
}

export async function readMovingLookback(
  readRecent: () => Promise<DailyHistory>, readEarlier: () => Promise<DailyHistory>,
  hasEnough: (history: DailyHistory) => boolean, isActive: () => boolean,
) {
  const recent = await readRecent().catch(() => undefined);
  if (!isActive() || recent && hasEnough(recent)) return { history: recent };
  const earlier = await readEarlier().catch(() => undefined);
  return {
    history: earlier && recent ? mergeDailyHistory(earlier, recent) : earlier ?? recent,
    error: earlier && recent ? undefined : "No se pudieron buscar todos los cierres previos para las bandas móviles.",
  };
}

// Kahan summation keeps long runs of equal closes from moving a strict threshold.
function compensatedAverage(values: number[], term: (value: number) => number) {
  let sum = 0, correction = 0;
  for (const value of values) {
    const adjusted = term(value) / values.length - correction;
    const next = sum + adjusted;
    correction = (next - sum) - adjusted;
    sum = next;
  }
  return sum;
}

function deviation(values: number[]): Deviation | undefined {
  if (values.length < 2) return;
  if (values.every(value => value === values[0])) return { mean: values[0], sigma: 0 };
  const mean = compensatedAverage(values, value => value);
  const sigma = Math.sqrt(compensatedAverage(values, value => (value - mean) ** 2));
  if (Number.isFinite(mean) && Number.isFinite(sigma) && Number.isFinite(mean + 2 * sigma) && Number.isFinite(mean - 2 * sigma)) return { mean, sigma };
}

export function monitorBandRange(today: number, { mode, months }: MonitorBandPreferences): DailyRange {
  const end = new Date(today);
  if (mode === "static") end.setUTCDate(1);
  const boundary = end.getTime();
  return { from: monthRange(boundary, months).from, to: boundary - dayMilliseconds };
}

export function monitorCloseBand(points: DailyPoint[], { from, to }: DailyRange, today: number, preserveGaps = false): CloseBand | undefined {
  const observed = points.filter(point => point.day >= from && point.day <= to);
  const closes = observed.filter(point => point.value !== undefined);
  const band = staticCloseBand(closes);
  if (band && band.sigma > 0) return { ...band, range: { from, to: today }, closes, ...(preserveGaps ? { observed } : {}) };
}

export function ratioDeviation(value: number | undefined, band: Deviation) {
  // Proportional series can differ by a few rounding units after division.
  if (value === undefined || !(band.sigma > 4 * Number.EPSILON * Math.abs(band.mean))) return;
  const delta = value - band.mean;
  const distance = Math.abs(delta);
  // Compare before division. A few rounding units in the original prices can
  // otherwise look like a crossing, especially when sigma is small.
  const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(value), Math.abs(band.mean), band.sigma);
  const atOne = Math.abs(distance - band.sigma) <= tolerance;
  const atTwo = Math.abs(distance - 2 * band.sigma) <= tolerance;
  const z = atOne ? Math.sign(delta) : atTwo ? Math.sign(delta) * 2 : delta / band.sigma;
  if (!Number.isFinite(z)) return;
  return { z, level: Math.abs(z) > 2 ? 2 : Math.abs(z) > 1 ? 1 : 0 };
}

const deviationFormat = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 6, signDisplay: "always" });
const preciseDeviationFormat = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 20, signDisplay: "always" });
export function formatRatioDeviation(z: number) {
  const magnitude = Math.abs(z);
  const nearThreshold = [1, 2].some(limit => Math.abs(magnitude - limit) < 0.000001);
  return `${(nearThreshold ? preciseDeviationFormat : deviationFormat).format(z)}σ`;
}

export function historicalBands(points: DailyPoint[], { from, to }: DailyRange, mode: BandMode) {
  if (mode === "static") {
    const visible = points.filter(point => from <= point.day && point.day <= to);
    const band = staticCloseBand(visible);
    return visible.map(point => ({ ...point, band }));
  }
  const recent: number[] = [];
  return points.flatMap(point => {
    if (point.day > to) return [];
    const visible = point.day >= from;
    const band = visible && recent.length === movingCloseCount ? deviation(recent) : undefined;
    if (point.value !== undefined) {
      if (recent.length === movingCloseCount) recent.shift();
      recent.push(point.value);
    }
    return visible ? [{ ...point, band }] : [];
  });
}

export function staticCloseBand(points: DailyPoint[]) {
  return deviation(points.flatMap(point => point.value ?? []));
}

export function movingMonitorBands(previous: DailyPoint[], points: DailyPoint[], months: MonitorBandPreferences["months"]) {
  const series = [...previous, ...points];
  return points.map(point => {
    const { from, to } = monitorBandRange(point.day, { mode: "moving", months });
    return { ...point, band: staticCloseBand(series.filter(close => close.day >= from && close.day <= to)) };
  });
}
