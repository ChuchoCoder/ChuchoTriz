import type { Contract, Snapshot } from "./market";
import { nearestIndex, positive, premiumPerNominal, tradeOnMarketDay, type OptionKind } from "./optionBases";
import { marketDay } from "../ratios/dailyRatioHistory";
import type { BasisBar, BasisHistory } from "./useBasisHistory";

export type Side = OptionKind | "both";
export type Metric = "volume" | "close" | "range";
export const sides = ["call", "put"] as const;
export const visibleSides = (side: Side) => side === "both" ? sides : [side];
export interface Bar {
  close: number; low?: number; high?: number; range?: number; volume?: number; live?: boolean;
}
type Series = { contract: Contract; symbol: string; bars: Map<number, Bar> };
type Strike = { strike: number } & Partial<Record<OptionKind, Series>>;

function bar(point: BasisBar, contract?: Contract): Bar | undefined {
  const price = (value?: number) => positive(value) ? contract ? premiumPerNominal(contract, value) : value : undefined;
  const close = price(point.value), low = price(point.low), high = price(point.high);
  if (close === undefined) return;
  const range = low !== undefined && high !== undefined && high > low && close >= low && close <= high
    ? 100 * (close - low) / (high - low) : undefined;
  return { close, low, high, range, volume: positive(point.volume) ? point.volume : undefined };
}

// Use the union of traded days. A missing underlying candle must not erase option volume.
export function indexVolume(contracts: readonly Contract[], underlyingId: string, history?: BasisHistory, before = Infinity) {
  const dates = new Set<number>(), byStrike = new Map<number, Strike>();
  let incomplete = false, missingVolume = false;
  function read(id: string, contract?: Contract) {
    const series = history?.[id];
    const bars = new Map<number, Bar>();
    if (!series || series.issue) incomplete = true;
    if (series?.missingVolume) missingVolume = true;
    for (const point of series?.points ?? []) {
      if (point.day >= before) continue;
      const value = bar(point, contract);
      if (!value || value.volume === undefined) {
        missingVolume = true;
        continue;
      }
      dates.add(point.day);
      bars.set(point.day, value);
    }
    return bars;
  }
  const spot = read(underlyingId);
  for (const contract of contracts) {
    const row: Strike = byStrike.get(contract.strike) ?? { strike: contract.strike };
    row[contract.kind] = { contract, symbol: contract.symbol, bars: read(contract.id, contract) };
    byStrike.set(contract.strike, row);
  }
  const rows = [...byStrike.values()].sort((a,b) => a.strike - b.strike);
  const days = [...dates].sort((a,b) => b - a);
  const sessions = days.map((day,i) => {
    const underlying = spot.get(day), previous = spot.get(days[i+1])?.close;
    return { day, live: false, underlying, change: underlying && previous ? (underlying.close / previous - 1) * 100 : undefined,
      atm: underlying ? rows[nearestIndex(rows, underlying.close)]?.strike : undefined };
  });
  return { underlyingId, sessions, rows, incomplete, missingVolume };
}

// Reuse closed sessions and their candles. Each snapshot replaces the current
// wheel, never a prior snapshot's cumulative volume.
type VolumeIndex = ReturnType<typeof indexVolume>;
export function withToday(closed: VolumeIndex, snapshot?: Snapshot): VolumeIndex {
  if (!snapshot || snapshot.underlyingId !== closed.underlyingId) return closed;
  const { capturedAt, instruments } = snapshot;
  const day = marketDay(capturedAt);
  let traded = false, missingVolume = closed.missingVolume;
  function latest(id: string, contract?: Contract) {
    const quote = instruments[id];
    const trade = tradeOnMarketDay(quote, day, capturedAt);
    if (!trade || (contract && !positive(quote.nominalVolume))) {
      if (contract && (trade || (positive(quote?.nominalVolume) && (!positive(quote.lastTradeAt) ||
          quote.lastTradeAt > capturedAt || marketDay(quote.lastTradeAt) === day)))) missingVolume = true;
      return;
    }
    const value = bar({ day, value: trade.price, low: quote.low, high: quote.high, volume: quote.nominalVolume }, contract);
    return value && { ...value, live: true };
  }
  const rows = closed.rows.map(row => {
    const next = { ...row };
    for (const kind of sides) {
      const series = row[kind];
      if (!series) continue;
      const current = latest(series.contract.id, series.contract);
      if (!current) continue;
      traded = true;
      next[kind] = { ...series, bars: new Map(series.bars).set(day, current) };
    }
    return next;
  });
  if (!traded) return missingVolume === closed.missingVolume ? closed : { ...closed, missingVolume };
  const underlying = latest(closed.underlyingId), previous = closed.sessions[0]?.underlying?.close;
  const session = { day, live: true, underlying,
    change: underlying && previous ? (underlying.close / previous - 1) * 100 : undefined,
    atm: underlying ? rows[nearestIndex(rows, underlying.close)]?.strike : undefined };
  return { ...closed, missingVolume, rows, sessions: [session, ...closed.sessions] };
}

export function sumVolume(a?: number, b?: number) {
  return a === undefined ? b : a + (b ?? 0);
}

export function volumePeriod(index: ReturnType<typeof indexVolume>, side: Side, size: number, until?: number) {
  const offset = until === undefined ? 0 : index.sessions.findIndex(s => s.day <= until);
  const sessions = offset < 0 ? [] : index.sessions.slice(offset, offset + size);
  const totals: Record<OptionKind, number | undefined> = { call: undefined, put: undefined };
  let max = 0;
  const kinds = visibleSides(side);
  const rows = index.rows.map(row => {
    const amounts: Record<OptionKind, number | undefined> = { call: undefined, put: undefined };
    const counts = { call: 0, put: 0 };
    let wheels = 0;
    for (const { day } of sessions) {
      let traded = false;
      for (const kind of kinds) {
        const volume = row[kind]?.bars.get(day)?.volume;
        if (volume === undefined) continue;
        counts[kind]++;
        traded = true;
        amounts[kind] = sumVolume(amounts[kind], volume);
      }
      if (traded) wheels++;
    }
    for (const kind of kinds) {
      totals[kind] = sumVolume(totals[kind], amounts[kind]);
      max = Math.max(max, amounts[kind] ?? 0);
    }
    return { ...row, amounts, counts, wheels, total: sumVolume(amounts.call, amounts.put) };
  });
  return { rows, kinds, sessions, totals, total: sumVolume(totals.call, totals.put), max };
}

export type Period = ReturnType<typeof volumePeriod>;
export type VolumeRow = Period["rows"][number];
export function metricAt(row: Strike, day: number, side: Side, metric: Metric) {
  if (side !== "both") return row[side]?.bars.get(day)?.[metric];
  return metric === "volume" ? sumVolume(row.call?.bars.get(day)?.volume, row.put?.bars.get(day)?.volume) : undefined;
}

export function spotPosition(rows: readonly Strike[], spot?: number) {
  if (!rows.length || spot === undefined || spot < rows[0].strike || spot > rows[rows.length - 1].strike) return;
  const i = rows.findIndex(row => row.strike >= spot);
  const between = i ? (rows[i].strike - spot) / (rows[i].strike - rows[i-1].strike) : 0;
  return 100 * (i + .5 - between) / rows.length;
}
