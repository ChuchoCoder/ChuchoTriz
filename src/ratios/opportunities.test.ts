import { expect, it } from "vitest";
import { zeroFees } from "../brokerFees";
import { defaults, evaluate, monitoredFx, scanRows, supportsScanner, type Candidate } from "./opportunities";
import { marketDay } from "./dailyRatioHistory";
import { pairKey } from "./model";

const instrument = (id: string) => ({ id, symbol: id, cfi: "ESXXXX", currency: "ARS", settlement: "2", market: "bm",
  amountFactor: 1, quantityStep: 1, quantityUnit: "nominales" as const });
const row: Candidate = {
  pair: { id: "pair", a: instrument("BMA"), b: instrument("GGAL") },
  a: { last: 90, tradedAt: 40000, depth: [{ ask: { price: 90, size: 500 } }, { ask: { price: 91, size: 2000 } }] },
  b: { last: 100, tradedAt: 41000, bid: { price: 100, size: 2000 } },
  band: { mean: 1, sigma: .05, closes: [], range: { from: 1, to: 2 } }, deviation: { z: -2 }
};
it("normalizes the MEP reference and rejects missing conversion factors", () => {
  const watch = [{ id: "mep", a: instrument("AL30"), b: { ...instrument("AL30D"), currency: "USD" } }];
  const AL30 = { last: 900, priceFactor: 1, tradedAt: 40000 };
  const AL30D = { last: 60, tradedAt: 41000 };
  expect(monitoredFx(watch, { AL30, AL30D }, marketDay(40000))).toBeUndefined();
  expect(monitoredFx(watch, { AL30, AL30D: { ...AL30D, priceFactor: .01 } }, marketDay(40000))).toBe(1500);
});
it("does not assume cable and local USD are interchangeable", () => {
  const usd = (id: string) => ({ ...instrument(id), currency: "USD" });
  const pair = { ...row.pair, a: usd("AL30D"), b: usd("AL30C") };
  expect(evaluate({ ...row, pair }, defaults, undefined, zeroFees).trade).toBeUndefined();
  expect(evaluate({ ...row, pair: { ...pair, b: usd("GD30D") } }, defaults, undefined, zeroFees).trade).toBeDefined();
});
it("reuses unchanged estimates but invalidates a change to the second level", () => {
  const cached = scanRows([row], defaults, 1, zeroFees);
  const a = structuredClone(row.a)!;
  const read = () => scanRows([{ ...row, a }], defaults, 1, zeroFees, cached).results.get(row.pair.id);
  expect(read()).toBe(cached.results.get(row.pair.id));
  a.depth![1].ask!.size = 1;
  expect(read()?.status).toBe("Falta volumen");
});

it("allows only the Cocos Pro Matriz origin", () => {
  expect(supportsScanner("https://matriz.cocos.xoms.com.ar")).toBe(true);
  for (const url of ["https://matriz.cocos.xoms.com.ar.test", "http://matriz.cocos.xoms.com.ar", "https://matriz.other.xoms.com.ar"])
    expect(supportsScanner(url)).toBe(false);
});
it("sweeps the opposite books, rounds nominal quantities and discounts both sides", () => {
  const r = evaluate(row, defaults, 1, zeroFees);
  expect(r.pass).toBe(true);
  expect(r.trade?.A.qty).toBe(1104);
  expect(r.trade?.A.price).toBeCloseTo((45000 + 604 * 91) / 1104);
  expect(r.trade?.B.qty).toBe(1000);
  expect(r.trade?.direction).toBe(1);
  expect(r.trade!.net).toBeLessThan(r.trade!.gross);
  const adjusted = evaluate(row, { ...defaults, extra: "1", min: 50000 }, 1, zeroFees);
  expect(adjusted.trade!.net).toBeCloseTo(r.trade!.net - 1);
  expect(adjusted.pass).toBe(false);
});
it("sells A above the mean and targets the same band's nearest sigma", () => {
  const r = evaluate({ ...row, a: { ...row.b, bid: { price: 110, size: 1600 } },
    b: { ...row.b, ask: { price: 100, size: 1600 } }, deviation: { z: 2 } }, { ...defaults, band: true }, 1, zeroFees);
  expect(r.trade?.direction).toBe(-1);
  expect(r.trade?.goal).toBe(1.05);
  expect(r.trade?.gross).toBeCloseTo(100 * (1 - 1.05 / 1.1));
});
it("withholds the estimate on partial fills, stale legs, missing FX, C references and unavailable costs", () => {
  expect(evaluate(row, { ...defaults, caps: { [pairKey(row.pair)]: 500000 } }, 1, zeroFees).trade).toBeUndefined();
  expect(evaluate({ ...row, b: { ...row.b, tradedAt: 1 } }, defaults, 1, zeroFees).trade).toBeUndefined();
  expect(evaluate({ ...row, pair: { ...row.pair, c: instrument("C") } }, defaults, 1, zeroFees).trade).toBeUndefined();
  expect(evaluate(row, defaults, undefined, zeroFees).trade).toBeUndefined();
  expect(evaluate(row, defaults, 1).trade).toBeUndefined();
});
