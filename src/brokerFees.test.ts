import { expect, it } from "vitest";
import { brokerPercent, parseBrokerFees, zeroFees } from "./brokerFees";
import { optionPercent, bondOptionRight } from "./intradayMarketFees";
import { entryFees, initialSimulation, parseSimulation } from "./optionsSimulator/model";

it("accepts local percentages and rejects blank, incomplete or invalid profiles", () => {
  const profile = parseBrokerFees({ ...zeroFees, equity: "0,1", options: "0.35", futures: "0,2" })!;
  expect(brokerPercent(profile, "ESXXXX")).toBe(.1);
  expect(brokerPercent(profile, "OPASPS")).toBe(.35);
  expect(brokerPercent(profile, "FXXXSX")).toBe(.2);
  expect(optionPercent(profile.options)).toBe(.592);
  expect(optionPercent(0, bondOptionRight)).toBe(.06);
  for (const options of ["", -1, "1e2", 100, NaN, undefined]) expect(parseBrokerFees({ ...zeroFees, options })).toBeUndefined();
});

it("prices adjustments only, keeps historical charges and respects a zero or custom roll fee", () => {
  const base = initialSimulation();
  const leg = { ...base.legs[0], side: "buy" as const, kind: "call" as const, id: 1, contracts: "2", strike: "100", premium: "10", volatility: "40" };
  const legs = [leg, { ...leg, id: 2, rollFeePercent: 0 }, { ...leg, id: 3, rollFeePercent: 1 }];
  expect(entryFees(legs, 100, .242)).toBeCloseTo(24.84);
  expect(entryFees(legs, 100, .242, [20, 10, 10])).toBeCloseTo(29.68);
  const parsed = parseSimulation({ ...base, legs, costs: "7", adjustmentCosts: "3", multiplier: "100", entryFeePercent: .242,
    position: { legs: [{ ...leg, id: -1 }] } });
  expect(parsed.ok && parsed.strategy.costs).toBeCloseTo(34.84);
});
