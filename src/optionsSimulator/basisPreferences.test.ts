import { expect, it } from "vitest";
import { defaults, forChain, nextExpiration, parsePreferences } from "./basisPreferences";
import type { Contract } from "./market";

const underlyingId = "GGAL", expiration = "20270219";
const bases: Contract[] = [100, 110, 120, 130].map(strike => ({
  id: String(strike), symbol: "TEST", strike, underlyingId, expiration, kind: "put", currency: "ARS",
  strikeCurrency: "ARS", settlement: "2", factor: 100, nominalsPerContract: strike === 130 ? 50 : 100,
}));
const saved = parsePreferences({ ...defaults, underlyingId, expiration, kind: "put", bias: "down", size: "all",
  view: "curve", anchor: 110, custom: [100, 110], selection: "100/110", comparison: ["100/110", "110/120"],
  featured: 110, filter: 100, fees: "3.25", metric: "ratio", ratio: 3, inverse: 4, period: "all",
  source: "book", radarSource: "last", changes: true, comparisonDay: Date.UTC(2026, 11, 22), curveDay: Date.UTC(2026, 11, 23) });

it("defaults old or unrecognized radar sources to automatic independently of the curve", () => {
  expect(parsePreferences({ source: "book" }).radarSource).toBe("auto");
  expect(parsePreferences({ radarSource: "stale" }).radarSource).toBe("auto");
  expect(saved.radarSource).toBe("last");
});

it("round trips all display settings without a market snapshot", () => {
  const restored = parsePreferences(JSON.parse(JSON.stringify({ ...saved, quotes: {}, lastPrice: 5 })));
  expect(forChain(restored, underlyingId, expiration, bases)).toEqual(saved);
  expect(restored).toMatchObject({ size: "all", kind: "put", ratio: 3, inverse: 4, comparisonDay: Date.UTC(2026, 11, 22) });
  expect(restored).not.toHaveProperty("quotes");
  expect(restored).not.toHaveProperty("lastPrice");
});

it.each([{ expiration: "20261218" }, { underlyingId: "OTHER" }])("clears strikes even when a new chain reuses them %o", old => {
  const fresh = forChain({ ...saved, ...old }, underlyingId, expiration, bases);
  expect(fresh).toMatchObject({ underlyingId, expiration, kind: "put", fees: "3.25", view: "curve",
    source: "book", changes: true, curveDay: "today", size: "all" });
  for (const key of ["anchor", "custom", "comparison", "selection", "featured", "filter", "comparisonDay"] as const)
    expect(fresh[key]).toBeUndefined();
});

it("skips incomplete expirations when rolling a vertical to the next available pair", () => {
  const first = "20270115", second = "20270205";
  const chain = [
    { ...bases[0], expiration: first },
    { ...bases[1], expiration: first, kind: "call" as const },
    { ...bases[0], expiration: second },
    { ...bases[3], expiration: second },
    ...bases,
  ];
  expect(nextExpiration(chain, "put")).toBe(expiration);
  expect(nextExpiration(chain, "call")).toBe(first);
  expect(nextExpiration([], "put")).toBe("");
});

it("keeps remaining compatible strikes, rejects mismatched lots and falls back to ATM for a single strike", () => {
  const current = forChain({ ...saved, anchor: 90, custom: [90, 100, 110], comparison: ["100/130", "90/110", "100/120"] },
    underlyingId, expiration, bases);
  expect(current.anchor).toBeUndefined();
  expect(current.comparison).toEqual(["100/120"]);
  expect(current.custom).toEqual([100, 110]);
  const reduced = forChain(saved, underlyingId, expiration, bases.slice(1));
  expect(reduced.custom).toBeUndefined();
  expect(reduced.anchor).toBeUndefined();
  expect(reduced.comparison).toEqual(["110/120"]);
});

it("rejects invalid persisted values without losing independent choices", () => {
  expect(parsePreferences({ size: 999, custom: {}, metric: "oops", ratio: -1, kind: "put", fees: "-15",
    anchor: -10, curveDay: "bad", changes: 1, comparison: 42 })).toEqual({ ...defaults, kind: "put" });
  expect(parsePreferences(null)).toEqual(defaults);
});
