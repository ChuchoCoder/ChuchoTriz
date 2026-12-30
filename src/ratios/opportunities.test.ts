import { expect, it } from "vitest";
import { zeroFees } from "../brokerFees";
import { defaults, evaluate, supportsScanner, type Candidate } from "./opportunities";
import { pairKey } from "./model";

const instrument = (id: string) => ({ id, symbol: id, cfi: "ESXXXX", currency: "ARS", settlement: "2", market: "bm",
  amountFactor: 1, quantityStep: 1, quantityUnit: "nominales" as const });
const row: Candidate = {
  pair: { id: "pair", a: instrument("BMA"), b: instrument("GGAL") },
  a: { last: 90, tradedAt: 40000, depth: [{ ask: { price: 90, size: 500 } }, { ask: { price: 91, size: 2000 } }] },
  b: { last: 100, tradedAt: 41000, bid: { price: 100, size: 2000 } },
  band: { mean: 1, sigma: .05, closes: [], range: { from: 1, to: 2 } }, deviation: { z: -2 }
};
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
