import { calculateMarketCharges, equityOptionRight, totalMarketCharges } from "../intradayMarketFees";
import { marketDay, type DailyHistory } from "../ratios/dailyRatioHistory";
import type { Contract, Quote } from "./market";
import { formatOptionInput } from "./format";
import { newLeg, type Leg } from "./model";

export type OptionKind = Contract["kind"];
export type Bias = "up" | "down";
export type BasePair = readonly [number, number];
export type DailyMetric = "fill" | "price" | "relative" | "ratio" | "inverse";
export type BasisTrade = { price: number; at: number };

export const DEFAULT_RADAR_SIZE = 10;
export const pairKey = ([low, high]: BasePair) => `${low}/${high}`;
export const optionKindLabel = (kind: OptionKind) => kind === "call" ? "Call" : "Put";
export const positive = (value?: number): value is number => value !== undefined && Number.isFinite(value) && value > 0;

function premiumScale(contract?: Contract) {
  const factor = contract?.factor, nominals = contract?.nominalsPerContract;
  if (!positive(factor) || !positive(nominals)) return;
  const scale = factor / nominals;
  if (positive(scale)) return scale;
}

export function premiumPerNominal(contract: Contract | undefined, price: number) {
  const scale = premiumScale(contract);
  const premium = scale === undefined ? undefined : price * scale;
  return positive(premium) ? premium : undefined;
}

export function tradeOnMarketDay(quote: Quote | undefined, day: number, readAt: number, contract?: Contract): BasisTrade | undefined {
  const last = quote?.last, at = quote?.lastTradeAt;
  if (!positive(last) || !positive(at) || at > readAt || marketDay(at) !== day) return;
  const price = contract ? premiumPerNominal(contract, last) : last;
  if (price !== undefined) return { price, at };
}

export function comparableContract(contract: Contract) {
  return contract.currency === "ARS" && contract.strikeCurrency === "ARS" && contract.settlement === "2" &&
    premiumScale(contract) !== undefined;
}

export function uniqueBases(contracts: readonly Contract[], kind: OptionKind) {
  const byStrike = new Map<number, Contract | undefined>();
  for (const contract of contracts) {
    if (contract.kind !== kind) continue;
    byStrike.set(contract.strike, byStrike.has(contract.strike) ? undefined : contract);
  }
  return [...byStrike.values()].filter((item): item is Contract => !!item).sort((a, b) => a.strike - b.strike);
}

export function nearestIndex(bases: readonly Pick<Contract, "strike">[], anchor?: number) {
  return anchor === undefined ? Math.floor(bases.length / 2) : bases.reduce((best, contract, i) =>
    Math.abs(contract.strike - anchor) < Math.abs(bases[best].strike - anchor) ? i : best, 0);
}

// Compare visible strikes independently of the manual center or nearest strike.
export function radarAxis(bases: readonly Pick<Contract, "strike">[], kind: OptionKind, price?: number) {
  const zones = bases.map(({ strike }) => !positive(price) ? undefined : strike === price ? "ATM"
    : (strike < price) === (kind === "call") ? "ITM" : "OTM");
  return zones.map((zone, i) => ({ zone, divider: i > 0 && zone !== zones[i - 1] }));
}

export function visibleBases(bases: readonly Contract[], anchor?: number, count = DEFAULT_RADAR_SIZE) {
  if (count >= bases.length) return bases;
  const index = nearestIndex(bases, anchor);
  const start = Math.max(0, Math.min(index - Math.floor(count / 2), bases.length - count));
  return bases.slice(start, start + count);
}

export function pairsOf(bases: readonly Contract[]): BasePair[] {
  return bases.flatMap((low, i) => bases.slice(i + 1).filter(high => comparablePair(low, high))
    .map(high => [low.strike, high.strike] as const));
}

export function comparablePair(low?: Contract, high?: Contract) {
  return !!(low && high && comparableContract(low) && comparableContract(high) &&
    low.underlyingId === high.underlyingId && low.expiration === high.expiration && low.kind === high.kind &&
    low.factor === high.factor && low.nominalsPerContract === high.nominalsPerContract && positive(high.strike - low.strike));
}

export function verticalDirection(kind: OptionKind, bias: Bias, [low, high]: BasePair) {
  const longVertical = (kind === "call") === (bias === "up");
  return { longVertical, buy: bias === "up" ? low : high, sell: bias === "up" ? high : low,
    name: `${bias === "up" ? "Bull" : "Bear"} ${optionKindLabel(kind)}` };
}

type Level = NonNullable<Quote["bid"]>;
export function indicativeMid(contract: Contract, quote?: Quote) {
  const bid = confirmedLevel(contract, quote, "bid"), ask = confirmedLevel(contract, quote, "ask");
  return bid && ask ? (bid.price + ask.price) / 2 : undefined;
}

export function confirmedLevel(contract: Contract | undefined, quote: Quote | undefined, side: "bid" | "ask"): Level | undefined {
  const level = side === "bid" ? quote?.bestBid : quote?.bestAsk;
  const contra = side === "bid" ? quote?.bestAsk : quote?.bestBid;
  if (!level || level.depthUnverified || !positive(level.price) || !positive(level.size) ||
      positive(contra?.price) && (side === "ask" ? level.price < contra.price : level.price > contra.price)) return;
  const price = premiumPerNominal(contract, level.price);
  if (price !== undefined) return { price, size: level.size };
}

export type VerticalFees = number | { commission: number };
export function pairAtBook(kind: OptionKind, bias: Bias, pair: BasePair, contracts: ReadonlyMap<number, Contract>,
  quotes: Readonly<Record<string, Quote>>, tariff: VerticalFees, history: readonly number[]) {
  const side = verticalDirection(kind, bias, pair);
  const width = pair[1] - pair[0];
  const buy = contracts.get(side.buy), sell = contracts.get(side.sell);
  const compatible = buy?.kind === kind && comparablePair(contracts.get(pair[0]), contracts.get(pair[1]));
  const ask = confirmedLevel(buy, buy && quotes[buy.id], "ask"), bid = confirmedLevel(sell, sell && quotes[sell.id], "bid");
  const gross = compatible && ask && bid ? bid.price - ask.price : undefined;
  const charges = typeof tariff === "object" && compatible && ask && bid
    ? calculateMarketCharges(equityOptionRight, 1, ask.price + bid.price, tariff.commission / 100) : undefined;
  const fees = typeof tariff === "number" ? tariff : charges ? totalMarketCharges(charges) : 0;
  const grossPrice = gross === undefined ? undefined : side.longVertical ? -gross : gross;
  const grossFill = grossPrice === undefined ? undefined : 100 * grossPrice / width;
  let cash = gross === undefined ? undefined : gross - fees;
  if (cash !== undefined && ask && bid) {
    const boundary = side.longVertical ? -width : width;
    // Net cash and strike width are differences, so rounding depends on the input magnitudes.
    const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(pair[0]), Math.abs(pair[1]), bid.price, ask.price, fees);
    if (Math.abs(cash) <= tolerance) cash = 0;
    else if (Math.abs(cash - boundary) <= tolerance) cash = boundary;
  }
  const size = cash !== undefined && ask && bid ? Math.min(ask.size, bid.size) : undefined;
  const price = cash === undefined ? undefined : side.longVertical ? -cash : cash;
  const fill = price === undefined ? undefined : 100 * price / width;
  const rank = closedPercentile(grossFill, history);
  const preferred = rank !== undefined && (side.longVertical ? rank <= 20 : rank >= 80);
  const edge = cash === undefined ? undefined : side.longVertical ? cash : cash - width;
  const worst = cash === undefined ? undefined : side.longVertical ? cash : cash - width;
  const best = cash === undefined ? undefined : side.longVertical ? width + cash : cash;
  const equilibrium = price !== undefined && price >= 0 && price <= width
    ? kind === "call" ? pair[0] + price : pair[1] - price : undefined;
  return { ...side, width, buy, sell, compatible, ask, bid, gross, grossPrice, grossFill, fees, charges, cash, size, price, fill, rank, preferred, edge, worst, best, equilibrium };
}

export type RadarDraft = {
  underlyingId: string; underlying: string; expiration: string; factor: number; spot?: number;
  legs: [Leg, Leg]; reference: string;
  mode: "append" | "replace"; chain: readonly Contract[];
};

// Radar shows premiums per nominal. Armado stores the original quoted premium
// and applies the contract factor and entry fees itself.
export function radarLegs(pair: ReturnType<typeof pairAtBook>, quotes: Readonly<Record<string, Quote>>,
  buyPrice?: number, sellPrice?: number): [Leg, Leg] | undefined {
  const { buy, sell } = pair;
  if (!pair.compatible || !buy || !sell) return;
  const scale = premiumScale(buy);
  if (scale === undefined) return;
  const priced = positive(buyPrice) && positive(sellPrice);
  const leg = (contract: Contract, side: Leg["side"], price?: number): Leg => {
    const vi = quotes[contract.id]?.impliedVolatility;
    return { ...newLeg(side === "buy" ? 1 : 2), securityId: contract.id, symbol: contract.symbol,
      kind: contract.kind, side, strike: String(contract.strike), contracts: "1",
      premium: priced && price !== undefined ? formatOptionInput(price / scale) : "",
      volatility: positive(vi) ? String(vi) : "" };
  };
  return [leg(buy, "buy", buyPrice), leg(sell, "sell", sellPrice)];
}

export function closedPercentile(current: number | undefined, history: readonly number[]) {
  if (current === undefined || history.length < 8) return;
  return Math.round(100 * history.filter(value => value <= current).length / history.length);
}

export function changeFromClose(value?: number, close?: number) {
  if (value !== undefined && positive(close)) return (value / close - 1) * 100;
}

export function closeMaps(history: DailyHistory | undefined, contracts: readonly Contract[]) {
  const byId = new Map(contracts.map(contract => [contract.id, contract]));
  return new Map(Object.entries(history ?? {}).map(([id, item]) => {
    const contract = byId.get(id);
    const closes = new Map<number, number>();
    for (const { day, value } of item.points) {
      const price = contract ? premiumPerNominal(contract, value) : value;
      if (price !== undefined) closes.set(day, price);
    }
    return [id, closes];
  }));
}

export function dailyPair(kind: OptionKind, pair: BasePair, low?: number, high?: number, n = 1.5, inverseN = 1.5) {
  if (!positive(low) || !positive(high)) return;
  const price = kind === "call" ? low - high : high - low;
  return { price, fill: 100 * price / (pair[1] - pair[0]), relative: low / high,
    ratio: n * high - low, inverse: low - inverseN * high };
}

export function localPremium(bases: readonly Contract[], i: number, read: (contract: Contract) => number | undefined) {
  const base = bases[i], left = bases[i - 1], right = bases[i + 1];
  const value = base && read(base);
  const a = left && read(left), b = right && read(right);
  if (!base || !left || !right || a === undefined || b === undefined ||
      left.factor !== base.factor || right.factor !== base.factor ||
      left.nominalsPerContract !== base.nominalsPerContract || right.nominalsPerContract !== base.nominalsPerContract)
    return { value };
  const weight = (base.strike - left.strike) / (right.strike - left.strike);
  const reference = (1 - weight) * a + weight * b;
  return { value, reference, deviation: value === undefined ? undefined : value - reference, left, right, weight };
}
