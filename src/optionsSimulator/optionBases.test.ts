import { expect, it } from "vitest";
import type { Contract, Quote } from "./market";
import { changeFromClose, closedPercentile, closeMaps, dailyPair, indicativeMid, pairAtBook, pairsOf, radarAxis, radarLegs, tradeOnMarketDay, visibleBases } from "./optionBases";

const pair = [100, 110] as const;
it("separates visible ITM and OTM strikes without using the nearest strike as the cutoff", () => {
  const bases = [90, 100, 130].map(strike => ({ strike }));
  const labels = (kind: "call" | "put", price?: number) =>
    radarAxis(bases, kind, price).map(({ zone, divider }) => (divider ? "|" : "") + (zone ?? "—"));
  expect(labels("call", 100.01)).toEqual(["ITM", "ITM", "|OTM"]);
  expect(labels("put", 100.01)).toEqual(["OTM", "OTM", "|ITM"]);
  expect(labels("call", 100)).toEqual(["ITM", "|ATM", "|OTM"]);
  expect(labels("put", 100)).toEqual(["OTM", "|ATM", "|ITM"]);
  expect(labels("call", 140)).toEqual(["ITM", "ITM", "ITM"]);
  expect(labels("put", 80)).toEqual(["ITM", "ITM", "ITM"]);
  for (const missing of [undefined, NaN, 0]) expect(labels("put", missing)).toEqual(["—", "—", "—"]);
});
const level = (price: number) => ({ price, size: 10 });
const lower = { id: "low", symbol: "LOW", underlyingId: "GGAL", strike: 100, expiration: "20270219",
  currency: "ARS", strikeCurrency: "ARS", settlement: "2", factor: 100, nominalsPerContract: 100 } as const;
const quotes = { low: { bestBid: level(7), bestAsk: level(8) }, high: { bestBid: level(3), bestAsk: level(4) } };
const calls = new Map<number, Contract>([[100, { ...lower, kind: "call" }],
  [110, { ...lower, kind: "call", id: "high", strike: 110 }]]);
const puts = new Map<number, Contract>([[100, { ...lower, kind: "put" }],
  [110, { ...lower, kind: "put", id: "high", strike: 110 }]]);

it("centers the ten-strike radar on the closest strike and fits the requested window at either edge", () => {
  const chain = Array.from({ length: 37 }, (_, i) => ({ ...calls.get(100)!, strike: 100 + i * 10 }));
  expect(visibleBases(chain, 271).map(item => item.strike)).toEqual([220, 230, 240, 250, 260, 270, 280, 290, 300, 310]);
  expect(visibleBases(chain, 99, 8)[0].strike).toBe(100);
  expect(visibleBases(chain, 500, 12).at(-1)?.strike).toBe(460);
  expect(visibleBases(chain, 140, Infinity)).toHaveLength(37);
  expect(pairsOf(chain)).toHaveLength(666);
});

it("copies the chosen direction and raw premiums to Armado, independently of fees and available size", () => {
  for (const kind of ["call", "put"] as const) for (const direction of ["up", "down"] as const) {
    const chain = new Map([...calls].map(([key, contract]) => [key, { ...contract, kind, factor: 50, nominalsPerContract: 50 }]));
    const book = pairAtBook(kind, direction, pair, chain, quotes, 0.15, []);
    const legs = radarLegs(book, book.ask?.price, book.bid?.price)!;
    expect(legs.map(l => [l.side, l.securityId, l.kind, l.contracts, l.premium])).toEqual(direction === "up"
      ? [["buy", "low", kind, "1", "8"], ["sell", "high", kind, "1", "3"]]
      : [["buy", "high", kind, "1", "4"], ["sell", "low", kind, "1", "7"]]);
    expect(radarLegs(book, 3, undefined)?.map(l => l.premium)).toEqual(["", ""]);
  }
  expect(radarLegs(pairAtBook("call", "up", pair, puts, quotes, 0, []))).toBeUndefined();
  const scaled = new Map([...calls].map(([key, contract]) => [key, { ...contract, factor: 50 }]));
  expect(radarLegs(pairAtBook("call", "up", pair, scaled, quotes, 0, []), 4, 1.5)).toBeUndefined();
});

it("compares with the selected close and leaves missing data and short samples unranked", () => {
  expect(changeFromClose(90, 100)).toBeCloseTo(-10);
  expect(changeFromClose(100, 80)).toBeCloseTo(25);
  expect(changeFromClose(undefined, 90)).toBeUndefined();
  expect(changeFromClose(10, 0)).toBeUndefined();
  expect(closedPercentile(4, [1, 2, 3, 4, 5, 6, 7])).toBeUndefined();
  expect(closedPercentile(4, [1, 2, 3, 4, 5, 6, 7, 8])).toBe(50);
  expect(pairAtBook("call", "down", pair, calls, quotes, 1, []).price).toBe(2);
  expect(pairAtBook("call", "up", pair, calls, quotes, 1, []).price).toBe(6);
});

it("charges both premiums and keeps percentile comparisons gross across different broker rates", () => {
  const history = [1, 2, 3, 10, 30, 40, 50, 50.01];
  const buy = pairAtBook("call", "up", pair, calls, quotes, { commission: .1 }, history);
  const sell = pairAtBook("call", "down", pair, calls, quotes, { commission: .1 }, history);
  expect(buy.cash).toBeCloseTo(-5 - 11 * .00342, 9);
  expect(buy.charges?.commission).toBeCloseTo(.011);
  expect(buy.rank).toBe(88);
  expect(sell.cash).toBeCloseTo(3 - 11 * .00342, 9);
  expect(sell.rank).toBe(63);
  expect(sell.best).toBe(sell.cash);
  expect(pairAtBook("put", "up", pair, puts, {}, { commission: .1 }, history).cash).toBeUndefined();
});

it("prices the mirror from the opposite quotes with its own size, costs and missing sides", () => {
  const book = {
    low: { bestBid: { price: 520, size: 8 }, bestAsk: { price: 527, size: 5 } },
    high: { bestBid: { price: 410.05, size: 1 }, bestAsk: { price: 412.30, size: 3 } },
  };
  const strikes = [5400, 5600] as const;
  const chain = new Map<number, Contract>(strikes.map((strike, i) => [strike, { ...calls.get(pair[i])!, strike }]));
  const bull = pairAtBook("call", "up", strikes, chain, book, 0, []);
  const bear = pairAtBook("call", "down", strikes, chain, book, 0, []);
  expect(bull.cash).toBeCloseTo(-116.95);
  expect(bear.cash).toBeCloseTo(107.70);
  expect([bull.size, bear.size]).toEqual([1, 3]);
  const incomplete = { ...book, high: { bestAsk: book.high.bestAsk } };
  expect(pairAtBook("call", "up", strikes, chain, incomplete, 1, []).cash).toBeUndefined();
  expect(pairAtBook("call", "down", strikes, chain, incomplete, 1, []).cash).toBeCloseTo(106.70);
});

it("uses only dated trades from the current Buenos Aires wheel, in the strike's unit", () => {
  const day = Date.UTC(2027, 1, 16);
  const readAt = Date.UTC(2027, 1, 16, 17);
  const at = Date.UTC(2027, 1, 16, 3);
  const trade = { last: 14, lastTradeAt: at };
  expect(tradeOnMarketDay(trade, day, readAt, { ...calls.get(100)!, factor: 50 })).toEqual({ price: 7, at });
  expect(tradeOnMarketDay(trade, day, readAt)).toEqual({ price: 14, at });
  expect(tradeOnMarketDay({ ...trade, lastTradeAt: at - 1 }, day, readAt)).toBeUndefined();
  expect(tradeOnMarketDay({ ...trade, lastTradeAt: readAt + 1 }, day, readAt)).toBeUndefined();
  expect(tradeOnMarketDay({ last: 14 }, day, readAt)).toBeUndefined();
  expect(tradeOnMarketDay({ ...trade, last: 0 }, day, readAt)).toBeUndefined();
});

it("uses the correct sides, signed entry flow and expiry bounds for the four vertical directions", () => {
  const callBuy = pairAtBook("call", "up", pair, calls, quotes, 1, []);
  expect(callBuy).toMatchObject({ cash: -6, worst: -6, best: 4, equilibrium: 106, size: 10, name: "Bull Call" });
  const callSell = pairAtBook("call", "down", pair, calls, quotes, 1, []);
  expect(callSell).toMatchObject({ cash: 2, worst: -8, best: 2, equilibrium: 102, name: "Bear Call" });
  const putQuotes = { low: quotes.high, high: quotes.low };
  expect(pairAtBook("put", "down", pair, puts, putQuotes, 1, [])).toMatchObject({
    cash: -6, worst: -6, best: 4, equilibrium: 104, name: "Bear Put",
  });
  expect(pairAtBook("put", "up", pair, puts, putQuotes, 1, [])).toMatchObject({
    cash: 2, worst: -8, best: 2, equilibrium: 108, name: "Bull Put",
  });
});

it("never prices a cross from fallback quotes, a crossed book or incompatible option factors", () => {
  const fallback: Record<string, Quote> = { ...quotes, low: { ask: { price: 2, size: 10 } } };
  expect(pairAtBook("call", "up", pair, calls, fallback, 0, []).cash).toBeUndefined();
  const crossed = { ...quotes, low: { bestBid: level(7), bestAsk: level(2) } };
  expect(pairAtBook("call", "up", pair, calls, crossed, 0, []).edge).toBeUndefined();
  const mismatched = new Map(calls);
  mismatched.set(110, { ...mismatched.get(110)!, factor: 10 });
  expect(pairAtBook("call", "up", pair, mismatched, quotes, 0, []).compatible).toBe(false);
  expect(pairsOf([...mismatched.values()])).toEqual([]);
  expect(pairsOf([...calls.values()])).toEqual([pair]);
  expect(dailyPair("put", pair, 3, 7)).toMatchObject({ price: 4, fill: 40 });
  expect(dailyPair("call", pair, undefined, 3)).toBeUndefined();
});

it("preserves a zero downside and finite break-even at the exact credit limit", () => {
  const atLimit = { low: { bestBid: level(10.05) }, high: { bestAsk: level(0.01) } };
  expect(pairAtBook("call", "down", pair, calls, atLimit, 0.04, [])).toMatchObject({
    cash: 10, worst: 0, edge: 0, equilibrium: 110,
  });
  expect(pairAtBook("call", "down", pair, calls, atLimit, 0.03, []).edge).toBeCloseTo(0.01);
});

it("compares book and historical premiums to the strike width in ARS per nominal", () => {
  const contracts = new Map([...calls].map(([strike, contract]) => [strike, { ...contract, factor: 50 }]));
  const book = { low: { bestBid: level(14), bestAsk: level(16) }, high: { bestBid: level(1), bestAsk: level(2) } };
  expect(pairAtBook("call", "down", pair, contracts, book, 0, [])).toMatchObject({
    bid: { price: 7, size: 10 }, ask: { price: 1, size: 10 }, cash: 6, edge: -4, worst: -4, equilibrium: 106,
  });
  expect(pairAtBook("call", "down", pair, contracts, book, 1, []).cash).toBe(5);
  expect(indicativeMid(contracts.get(100)!, book.low)).toBe(7.5);

  const day = Date.UTC(2027, 1, 15);
  const closes = closeMaps({
    low: { points: [{ day, value: 14 }] },
    high: { points: [{ day, value: 2 }] },
    GGAL: { points: [{ day, value: 104 }] },
  }, [...contracts.values()]);
  expect(closes.get("GGAL")?.get(day)).toBe(104);
  expect(dailyPair("call", pair, closes.get("low")?.get(day), closes.get("high")?.get(day))).toMatchObject({
    price: 6, fill: 60, relative: 7, ratio: -5.5,
  });
});
