import { marketDay } from "./dailyRatioHistory";
import { referencePrice } from "./model";
import type { TradingDepthLevel } from "./trading";

const sampleInterval = 10_000;
const calibrationWindow = 20 * 60_000;
const minimumSamples = 12;
const bookMaxAge = 90_000;
const referenceMaxAge = 5 * 60_000;
const minimumJump = 8; // Baseline floor in basis points.
const minimumBlockMove = 20;
const minimumPriceMove = 30;
const minimumOneSidedMove = 60;
const priceConfirmationTime = 3_000;
const maxConfirmationGap = 15_000;
const priceAlertCooldown = 2 * 60_000;
const basisPoints = (value: number) => Math.log(value) * 10_000;
const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;

export interface AlertPair { id: string; a: string; b: string; c?: string; factor?: number }
export const alertPairKey = ({ id, a, b, c, factor }: AlertPair) => JSON.stringify([id, a, b, c, factor]);
interface AlertQuote { id: string; seq?: number; bid?: TradingDepthLevel; ask?: TradingDepthLevel; last?: number; tradedAt?: number; referenceSeed?: true; bookOnly?: true }
interface TimedQuote extends AlertQuote { at: number }
type Direction = "buy" | "sell";
type Leg = "a" | "b";
type PriceEvidence = "midpoint" | "one-sided";
type AlertEvidence = { evidence: PriceEvidence; sizeLeg?: never }
  | { evidence: "size"; sizeLeg: Leg };
interface Observation {
  at: number;
  value: number;
  a: TradingDepthLevel;
  b: TradingDepthLevel;
  reference?: number;
  midpoint?: number;
}
interface Band { center: number; threshold: number }
interface Calibration {
  samples: Observation[];
  band?: Band;
  typicalSizes?: Partial<Record<Leg, number>>;
  episodeAt?: number;
  priceCandidate?: { evidence: PriceEvidence; since: number; lastSeen: number };
  lastPriceAlertAt?: number;
}
type PairCalibration = Record<Direction, Calibration>;
const directions = ["buy", "sell"] as const;
const emptyCalibration = (): PairCalibration => ({ buy: { samples: [] }, sell: { samples: [] } });
export type RatioAlert = {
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
} & AlertEvidence;

function median(values: number[]) {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : (values[middle - 1] + values[middle]) / 2;
}

function band(samples: Observation[]): Band {
  const center = median(samples.map(sample => sample.value));
  const mad = median(samples.map(sample => Math.abs(sample.value - center)));
  return { center, threshold: Math.max(minimumJump, 4 * 1.4826 * mad) };
}

function validLevel(value?: TradingDepthLevel): value is TradingDepthLevel {
  return positive(value?.price) && positive(value.size);
}

function freshBook(quote: TimedQuote | undefined, now: number): quote is TimedQuote {
  return !!quote && now - quote.at <= bookMaxAge &&
    !(validLevel(quote.bid) && validLevel(quote.ask) && quote.bid.price > quote.ask.price);
}

function executableRatio(a: TradingDepthLevel | undefined, b: TradingDepthLevel | undefined, logReference: number) {
  if (validLevel(a) && validLevel(b)) return basisPoints(a.price) - basisPoints(b.price) - logReference;
}

const favorableMove = (side: Direction, value: number, reference: number) => side === "buy" ? reference - value : value - reference;

function typicalSize(state: Calibration, leg: Leg) {
  const sizes = state.typicalSizes ??= {};
  return sizes[leg] ??= median(state.samples.map(item => item[leg].size));
}

function exceptionalSize(sample: Observation, prior: Observation, state: Calibration, improvement: Record<Leg, number>) {
  const legs: Leg[] = improvement.a >= improvement.b ? ["a", "b"] : ["b", "a"];
  return legs.find(leg => improvement[leg] >= minimumJump && sample[leg].size >= 4 * prior[leg].size &&
    sample[leg].size >= 4 * typicalSize(state, leg));
}

function confirmPrice(state: Calibration, at: number, evidence: PriceEvidence | undefined) {
  if (!evidence || (state.lastPriceAlertAt !== undefined && at - state.lastPriceAlertAt < priceAlertCooldown)) {
    state.priceCandidate = undefined;
    return false;
  }
  const candidate = state.priceCandidate;
  if (candidate?.evidence !== evidence || at - candidate.lastSeen > maxConfirmationGap) {
    state.priceCandidate = { evidence, since: at, lastSeen: at };
    return false;
  }
  candidate.lastSeen = at;
  return at - candidate.since >= priceConfirmationTime;
}

function signal(pair: AlertPair, sample: Observation, prior: Observation, state: Calibration, side: Direction, threshold: number): RatioAlert | undefined {
  const { a, b } = sample;
  const changeA = basisPoints(a.price / prior.a.price);
  const changeB = basisPoints(prior.b.price / b.price);
  const changeC = sample.reference && prior.reference ? Math.abs(basisPoints(sample.reference / prior.reference)) : 0;
  const driver = changeC > Math.max(Math.abs(changeA), Math.abs(changeB)) ? "C" : Math.abs(changeA) >= Math.abs(changeB) ? "A" : "B";
  const driverLeg = driver === "C" ? undefined : driver === "A" ? "a" : "b";
  const improvement = favorableMove(side, sample.value, prior.value);
  const sizeLeg = improvement >= minimumBlockMove ? exceptionalSize(sample, prior, state, {
    a: favorableMove(side, changeA, 0), b: favorableMove(side, changeB, 0),
  }) : undefined;
  let confirmation: AlertEvidence;
  if (sizeLeg) {
    confirmation = { evidence: "size", sizeLeg };
  } else {
    let evidence: PriceEvidence | undefined;
    // Ordinary moves must exceed the pair's noise band and survive another quote.
    if (sample.midpoint !== undefined && prior.midpoint !== undefined) {
      if (improvement >= Math.max(minimumPriceMove, threshold) &&
        favorableMove(side, sample.midpoint, prior.midpoint) >= .6 * improvement) evidence = "midpoint";
    } else if (improvement >= Math.max(minimumOneSidedMove, 1.5 * threshold)) {
      evidence = "one-sided";
    }
    if (!confirmPrice(state, sample.at, evidence) || !evidence) return;
    state.lastPriceAlertAt = sample.at;
    confirmation = { evidence };
  }
  state.priceCandidate = undefined;

  const large = confirmation.evidence === "size" || (driverLeg !== undefined &&
    sample[driverLeg].size >= 2 * typicalSize(state, driverLeg));
  return { pairId: pair.id, pairKey: alertPairKey(pair), at: sample.at, direction: side, move: sample.value - prior.value,
    a, b, reference: sample.reference, driver, large, ...confirmation };
}

function observe(pair: AlertPair, side: Direction, state: Calibration, sample: Observation) {
  const { samples } = state;
  const oldest = samples.findIndex(item => sample.at - item.at <= calibrationWindow);
  if (oldest !== 0) {
    samples.splice(0, oldest < 0 ? samples.length : oldest);
    state.typicalSizes = undefined;
    state.band = samples.length >= minimumSamples ? band(samples) : undefined;
  }
  const prior = samples.findLast(item => sample.at - item.at >= 30_000 && sample.at - item.at <= bookMaxAge);
  const bounds = state.band;
  const strength = bounds ? favorableMove(side, sample.value, bounds.center) / bounds.threshold : 0;
  if (strength < 0.5) state.episodeAt = undefined;
  if (bounds && prior && state.episodeAt === undefined && strength >= 1 &&
    favorableMove(side, sample.value, prior.value) >= bounds.threshold * 0.65) {
    const alert = signal(pair, sample, prior, state, side, bounds.threshold);
    if (alert) {
      state.episodeAt = sample.at;
      return { strength, alert };
    }
  } else state.priceCandidate = undefined;
  const previous = samples.at(-1);
  const newInterval = !previous || Math.floor(sample.at / sampleInterval) > Math.floor(previous.at / sampleInterval);
  // Let a lasting repricing enter the baseline after the initial episode.
  if (newInterval && (state.episodeAt === undefined || sample.at - state.episodeAt >= bookMaxAge)) {
    samples.push(sample);
    state.typicalSizes = undefined;
    if (samples.length >= minimumSamples) state.band = band(samples);
  }
}

export class MonitorAlertSignals {
  private state = new Map<AlertPair, PairCalibration>();
  private byInstrument = new Map<string, AlertPair[]>();
  private quotes = new Map<string, TimedQuote>();
  private day?: number;
  private at = 0;

  constructor(pairs: AlertPair[]) {
    this.configure(pairs);
  }

  configure(pairs: AlertPair[]) {
    const prior = new Map([...this.state].map(([pair, calibration]) => [alertPairKey(pair), calibration]));
    this.state.clear();
    this.byInstrument.clear();
    for (const pair of pairs) {
      this.state.set(pair, prior.get(alertPairKey(pair)) ?? emptyCalibration());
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
    let calibrated = 0;
    for (const pair of this.state.values()) {
      if (directions.some(side => pair[side].band && (pair[side].samples.at(-minimumSamples)?.at ?? 0) >= cutoff)) calibrated++;
    }
    return calibrated;
  }

  update(at: number, updates: AlertQuote[]) {
    const alerts: RatioAlert[] = [];
    if (!Number.isSafeInteger(at) || at < this.at || at <= 0 || !Array.isArray(updates) || updates.length > 300) return { alerts };
    const day = marketDay(at), changedDay = this.day !== day;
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
      const latest = quote.bookOnly && previous ? { last: previous.last, tradedAt: previous.tradedAt } : {};
      this.quotes.set(quote.id, { ...quote, ...latest, at });
      related.forEach(pair => affected.add(pair));
    }
    for (const pair of affected) {
      const existing = this.state.get(pair);
      const a = this.quotes.get(pair.a), b = this.quotes.get(pair.b);
      if (!freshBook(a, at) || !freshBook(b, at)) {
        if (existing) for (const side of directions) existing[side].priceCandidate = undefined;
        continue;
      }
      const c = pair.c ? this.quotes.get(pair.c) : undefined;
      const reference = referencePrice(c?.last, pair.factor);
      if (pair.c && (!reference || !positive(c?.tradedAt) || c.tradedAt > at || marketDay(c.tradedAt) !== day ||
        pair.c !== "rx_DDF_DLR_SPOT" && at - c.tradedAt > referenceMaxAge)) {
        if (existing) for (const side of directions) existing[side].priceCandidate = undefined;
        continue;
      }
      const state = existing ?? emptyCalibration();
      this.state.set(pair, state);
      const logReference = reference ? basisPoints(reference) : 0;
      const buy = executableRatio(a.ask, b.bid, logReference), sell = executableRatio(a.bid, b.ask, logReference);
      const midpoint = buy === undefined || sell === undefined ? undefined : (buy + sell) / 2;
      let strongest: ReturnType<typeof observe> = undefined;
      for (const side of directions) {
        const levelA = side === "buy" ? a.ask : a.bid, levelB = side === "buy" ? b.bid : b.ask;
        const value = side === "buy" ? buy : sell;
        if (value === undefined || !levelA || !levelB) {
          state[side].priceCandidate = undefined;
          continue;
        }
        const signal = observe(pair, side, state[side], { at, value, a: levelA, b: levelB, reference, midpoint });
        if (signal && (!strongest || signal.strength > strongest.strength)) strongest = signal;
      }
      if (strongest) alerts.push(strongest.alert);
    }
    return { alerts, changedDay, calibrated: this.calibrated };
  }
}
