import { describe, expect, it } from "vitest";
import { indexVolume, metricAt, spotPosition, volumePeriod, withToday } from "./basisVolumeModel";
import type { Contract } from "./market";
import type { BasisHistory } from "./useBasisHistory";

const base: Contract = { id: "C", symbol: "C", underlyingId: "U", strike: 100, expiration: "20270219",
  currency: "ARS", strikeCurrency: "ARS", settlement: "2", factor: 100, nominalsPerContract: 100, kind: "call" };
const chain: Contract[] = [base, { ...base, id: "P", kind: "put", factor: 50 }, { ...base, strike: 120, id: "C2" }];
const history: BasisHistory = {
  U: { points: [{ day: 3, value: 108, volume: 9000 }, { day: 1, value: 103, volume: 10000 }] },
  C: { points: [{ day: 2, value: 527.996, low: 452, high: 625, volume: 23443 }, { day: 1, value: 20, low: 20, high: 20, volume: 8 }] },
  P: { points: [{ day: 2, value: 30, low: 20, high: 40, volume: 40 }, { day: 3, value: 50, volume: 10 }] },
  C2: { points: [] },
};
describe("volume by strike", () => {
  it("counts today's cumulative volume once, only for dated trades, even when no underlying volume is available", () => {
    const day = Date.parse("2026-12-29"), capturedAt = day + 16 * 3600000;
    const current = { lastTradeAt: capturedAt, last: 16, high: 20, low: 10, nominalVolume: 35 };
    const live = { capturedAt, underlyingId: "U", contextRevision: 1, catalogRevision: 1, instruments: {
      U: { lastTradeAt: capturedAt, last: 109 }, P: current, C: { ...current, lastTradeAt: capturedAt - 86400000 },
      C2: { ...current, lastTradeAt: capturedAt + 1 },
    } };
    const closed = indexVolume(chain, "U", { ...history, P: { points: [...history.P.points, { day, value: 45, volume: 999 }] } }, day);
    const index = withToday(closed, live);
    expect(withToday(closed, { ...live, underlyingId: "other" })).toBe(closed);
    expect(index.sessions[1]).toBe(closed.sessions[0]);
    expect(closed.rows[0].put?.bars.has(day)).toBe(false);
    const one = volumePeriod(index, "both", 1);
    expect(one.sessions[0]).toMatchObject({ day, live: true, atm: 100, underlying: { close: 109 } });
    expect(one.rows[0].put?.bars.get(day)).toMatchObject({ close: 8, high: 10, low: 5, volume: 35, range: 60 });
    expect(one.totals).toEqual({ call: undefined, put: 35 });
    expect(volumePeriod(index, "both", 2).total).toBe(45);
    expect(volumePeriod(index, "both", 1, day - 86400000).total).toBe(10);
    current.nominalVolume = 42;
    expect(volumePeriod(withToday(closed, live), "both", 1).total).toBe(42);
    expect(volumePeriod(index, "both", 1).total).toBe(35);
    current.nominalVolume = 0;
    expect(withToday(closed, live).sessions[0].live).toBe(false);
  });
  it("keeps a missing cutoff bounded after a refresh and reports partial cached data", () => {
    const index = indexVolume(chain, "U", { ...history, C: { points: [], missingVolume: true },
      P: { points: [history.P.points[1]] } });
    expect(index.missingVolume).toBe(true);
    expect(volumePeriod(index, "both", 20, 2).sessions.map(s => s.day)).toEqual([1]);
    expect(volumePeriod(index, "both", 20, 0).sessions).toEqual([]);
    expect(volumePeriod(index, "both", 20, 0).total).toBeUndefined();
  });
  it("keeps an option-only wheel, never counts the underlying and counts simultaneous trades once per wheel", () => {
    const index = indexVolume(chain, "U", history);
    const p = volumePeriod(index, "both", 2);
    expect(p.sessions.map(s => s.day)).toEqual([3, 2]);
    expect(p.sessions[0].change).toBeUndefined();
    expect(p.sessions[1].atm).toBeUndefined();
    expect(p.totals).toEqual({ call: 23443, put: 50 });
    expect(p.total).toBe(23493);
    expect(p.rows[0].wheels).toBe(2);
    expect(p.rows[1].total).toBeUndefined();
    expect(metricAt(p.rows[0], 2, "both", "volume")).toBe(23483);
    expect(metricAt(p.rows[1], 2, "both", "volume")).toBeUndefined();
    expect(spotPosition(p.rows, 108)).toBe(45);
    expect(spotPosition(p.rows, 99)).toBeUndefined();
  });
  it("scales premiums but not volume and never divides by a zero daily range", () => {
    const index = indexVolume(chain, "U", history);
    const p = volumePeriod(index, "put", 1, 2);
    expect(p.total).toBe(40);
    expect(metricAt(p.rows[0], 2, "put", "close")).toBe(15);
    expect(metricAt(p.rows[0], 2, "put", "range")).toBe(50);
    expect(metricAt(p.rows[0], 2, "call", "range")).toBeCloseTo(43.93, 1);
    expect(metricAt(p.rows[0], 1, "call", "range")).toBeUndefined();
    expect(volumePeriod(index, "call", 2, 2).total).toBe(23451);
  });
  it("flags missing volume and failed reads without inventing zero volume or a closing range", () => {
    const index = indexVolume(chain, "U", { ...history,
      P: { issue: "timeout", points: [] }, C: { points: [{ day: 2, value: 23 }] } });
    expect(index.incomplete).toBe(true);
    expect(index.missingVolume).toBe(true);
    expect(volumePeriod(index, "both", 20).total).toBeUndefined();
    expect(index.sessions[0].underlying?.range).toBeUndefined();
  });
});
