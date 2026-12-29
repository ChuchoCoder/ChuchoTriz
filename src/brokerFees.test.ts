import { expect, it, vi } from "vitest";
import { brokerPercent, parseBrokerFees, saveBrokerFees, zeroFees } from "./brokerFees";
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

it("protects the other broker rates on read errors and saves only the edited category", async () => {
  const origin = "https://broker.example.com";
  const key = "BrokerFeesV1:" + origin;
  const saved = { ...zeroFees, debt: .3, equity: .45 };
  const get = vi.fn().mockRejectedValueOnce(new Error("read failed")).mockResolvedValue({ [key]: saved });
  const set = vi.fn();
  vi.stubGlobal("location", { origin });
  vi.stubGlobal("chrome", { storage: { local: { get, set } } });
  try {
    await expect(saveBrokerFees({ options: "0,15" })).rejects.toThrow("read failed");
    expect(set).not.toHaveBeenCalled();
    await saveBrokerFees({ options: "0,15" });
    expect(get).toHaveBeenCalledWith(key);
    expect(set).toHaveBeenCalledWith({ [key]: { ...saved, options: .15 } });
  } finally { vi.unstubAllGlobals(); }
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
