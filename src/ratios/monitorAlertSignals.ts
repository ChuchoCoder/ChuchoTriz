import { referencePrice } from "./model";
import type { TradingDepthLevel } from "./trading";

const sampleInterval = 10_000;
const calibrationWindow = 20 * 60_000;
const minimumSamples = 12;
const bookMaxAge = 90_000;
const referenceMaxAge = 5 * 60_000;
const minimumJump = 8; // Baseline floor in basis points.
const marketDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
const basisPoints = (value: number) => Math.log(value) * 10_000;
const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

export interface AlertPair { id: string; a: string; b: string; c?: string; factor?: number }
export const alertPairKey = ({ id, a, b, c, factor }: AlertPair) => JSON.stringify([id, a, b, c, factor]);
interface AlertQuote { id: string; seq?: number; bid?: TradingDepthLevel; ask?: TradingDepthLevel; last?: number; tradedAt?: number; referenceSeed?: true }
interface TimedQuote extends AlertQuote { at: number }
type Direction = "buy" | "sell";
interface Snapshot {
  at: number;
  buy: number;
  sell: number;
  a: TimedQuote & { bid: TradingDepthLevel; ask: TradingDepthLevel };
  b: TimedQuote & { bid: TradingDepthLevel; ask: TradingDepthLevel };
  reference?: number;
}
interface Band { center: number; threshold: number }
interface Calibration {
  samples: Snapshot[];
  bands?: Record<Direction, Band>;
  episode?: RatioAlert;
}
export interface RatioAlert {
  pairId: string;
  pairKey: string;
  at: number;
  direction: Direction;
  move: number;
  a: TradingDepthLevel;
  b: TradingDepthLevel;
  reference?: number;
  driver: "A" | "B" | "C";
  large: boolean;
}

function median(values: number[]) {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

function band(samples: Snapshot[], side: Direction): Band {
  const center = median(samples.map(sample => sample[side]));
  const mad = median(samples.map(sample => Math.abs(sample[side] - center)));
  return { center, threshold: Math.max(minimumJump, 4 * 1.4826 * mad) };
}

function validLevel(value?: TradingDepthLevel): value is TradingDepthLevel {
  return positive(value?.price) && positive(value.size);
}

function freshBook(quote: TimedQuote | undefined, now: number): quote is Snapshot["a"] {
  return !!quote && now - quote.at <= bookMaxAge && validLevel(quote.bid) && validLevel(quote.ask) && quote.bid.price <= quote.ask.price;
}

const books = (sample: Snapshot, side: Direction) => side === "buy"
  ? [sample.a.ask, sample.b.bid] as const : [sample.a.bid, sample.b.ask] as const;

function signal(pair: AlertPair, sample: Snapshot, prior: Snapshot, history: Snapshot[], side: Direction): RatioAlert {
  const [a, b] = books(sample, side), [previousA, previousB] = books(prior, side);
  const changeA = Math.abs(basisPoints(a.price / previousA.price));
  const changeB = Math.abs(basisPoints(b.price / previousB.price));
  const changeC = sample.reference && prior.reference ? Math.abs(basisPoints(sample.reference / prior.reference)) : 0;
  const driver = changeC > Math.max(changeA, changeB) ? "C" : changeA >= changeB ? "A" : "B";
  const driverIndex = driver === "A" ? 0 : 1;
  const size = driver === "A" ? a.size : b.size;
  const large = driver !== "C" && size >= 2 * median(history.map(item => books(item, side)[driverIndex].size));
  return { pairId: pair.id, pairKey: alertPairKey(pair), at: sample.at, direction: side, move: sample[side] - prior[side], a, b, reference: sample.reference, driver, large };
}

const favorableMove = (side: Direction, value: number, reference: number) => side === "buy" ? reference - value : value - reference;

function observe(pair: AlertPair, state: Calibration, sample: Snapshot): RatioAlert | undefined {
  const { samples } = state;
  const oldest = samples.findIndex(item => sample.at - item.at <= calibrationWindow);
  if (oldest !== 0) {
    samples.splice(0, oldest < 0 ? samples.length : oldest);
    state.bands = samples.length >= minimumSamples ? { buy: band(samples, "buy"), sell: band(samples, "sell") } : undefined;
  }
  const prior = samples.findLast(item => sample.at - item.at >= 30_000 && sample.at - item.at <= bookMaxAge);
  const { bands, episode } = state;
  if (episode && (!bands || favorableMove(episode.direction, sample[episode.direction], bands[episode.direction].center) < bands[episode.direction].threshold / 2)) {
    state.episode = undefined;
  }
  if (bands && prior && !state.episode) {
    const buy = (bands.buy.center - sample.buy) / bands.buy.threshold;
    const sell = (sample.sell - bands.sell.center) / bands.sell.threshold;
    const side = buy >= sell ? "buy" : "sell";
    const move = favorableMove(side, sample[side], prior[side]);
    if (Math.max(buy, sell) >= 1 && move >= bands[side].threshold * 0.65) {
      state.episode = signal(pair, sample, prior, samples, side);
      return state.episode;
    }
  }
  const previous = samples.at(-1);
  const newInterval = !previous || Math.floor(sample.at / sampleInterval) > Math.floor(previous.at / sampleInterval);
  // Let a lasting repricing enter the baseline after the initial episode.
  if (newInterval && (!state.episode || sample.at - state.episode.at >= bookMaxAge)) {
    samples.push(sample);
    if (samples.length >= minimumSamples) state.bands = { buy: band(samples, "buy"), sell: band(samples, "sell") };
  }
}

export class MonitorAlertSignals {
  private state = new Map<AlertPair, Calibration>();
  private byInstrument = new Map<string, AlertPair[]>();
  private quotes = new Map<string, TimedQuote>();
  private day?: string;
  private at = 0;

  constructor(pairs: AlertPair[]) {
    this.configure(pairs);
  }

  configure(pairs: AlertPair[]) {
    const prior = new Map([...this.state].map(([pair, calibration]) => [alertPairKey(pair), calibration]));
    this.state.clear();
    this.byInstrument.clear();
    for (const pair of pairs) {
      this.state.set(pair, prior.get(alertPairKey(pair)) ?? { samples: [] });
      for (const id of new Set([pair.a, pair.b, pair.c])) {
        if (!id) continue;
        const related = this.byInstrument.get(id) ?? [];
        related.push(pair);
        this.byInstrument.set(id, related);
      }
    }
    for (const id of this.quotes.keys()) if (!this.byInstrument.has(id)) this.quotes.delete(id);
  }

  get calibrated() {
    const cutoff = this.at - calibrationWindow;
    return [...this.state.values()].filter(pair => pair.bands && (pair.samples.at(-minimumSamples)?.at ?? 0) >= cutoff).length;
  }

  update(at: number, updates: AlertQuote[]) {
    const alerts: RatioAlert[] = [];
    if (!Number.isSafeInteger(at) || at < this.at || at <= 0 || !Array.isArray(updates) || updates.length > 300) return { alerts };
    const day = marketDate.format(at), changedDay = this.day !== day;
    if (changedDay) { this.state.clear(); this.quotes.clear(); this.day = day; }
    this.at = at;
    const affected = new Set<AlertPair>();
    for (const quote of updates) {
      const related = this.byInstrument.get(quote?.id);
      if (!related) continue;
      const previous = this.quotes.get(quote.id);
      if (quote.seq !== undefined && previous?.seq !== undefined && quote.seq <= previous.seq) continue;
      if (quote.referenceSeed && previous) {
        if ((quote.tradedAt ?? 0) <= (previous.tradedAt ?? 0)) continue;
        this.quotes.set(quote.id, { ...previous, last: quote.last, tradedAt: quote.tradedAt });
        continue;
      }
      this.quotes.set(quote.id, { ...quote, at });
      related.forEach(pair => affected.add(pair));
    }
    for (const pair of affected) {
      const a = this.quotes.get(pair.a), b = this.quotes.get(pair.b);
      if (!freshBook(a, at) || !freshBook(b, at)) continue;
      const c = pair.c ? this.quotes.get(pair.c) : undefined;
      const reference = referencePrice(c?.last, pair.factor);
      if (pair.c && (!reference || !positive(c?.tradedAt) || c.tradedAt > at || marketDate.format(c.tradedAt) !== day ||
        pair.c !== "rx_DDF_DLR_SPOT" && at - c.tradedAt > referenceMaxAge)) continue;
      const buy = basisPoints(a.ask.price) - basisPoints(b.bid.price) - basisPoints(reference ?? 1);
      const sell = basisPoints(a.bid.price) - basisPoints(b.ask.price) - basisPoints(reference ?? 1);
      const state = this.state.get(pair) ?? { samples: [] };
      this.state.set(pair, state);
      const alert = observe(pair, state, { at, buy, sell, a, b, reference });
      if (alert) alerts.push(alert);
    }
    return { alerts, changedDay, calibrated: this.calibrated };
  }
}
