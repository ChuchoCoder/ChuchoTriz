import { expect, it } from "vitest";
import { calculateRatio, defaultRatioFormat, exactTickerMatches, instrumentDetail, numberLabel, pairLabel, ratioLabel, ratioUpdatedAt, ratioTimeLabel, referenceCQuote } from "./model";
it("shows a signed C percentage with an unsigned absolute difference, preserving number format and plain pairs", () => {
  expect(ratioLabel(1.065, "percent", 104.45)).toBe("+6,50% (104,45)");
  expect(ratioLabel(.935, "percent", 104.45)).toBe("-6,50% (104,45)");
  expect(ratioLabel(1, "percent", 0)).toBe("0,00% (0,00)");
  expect(ratioLabel(1.065, "number", 104.45)).toBe("1,065 (104,45)");
  expect(ratioLabel(1.065, "percent")).toBe("6,50%");
  expect(ratioLabel(undefined, "percent", 104.45)).toBe("—");
  expect(ratioLabel(1.065, "percent", Infinity)).toBe("—");
});
it("computes |A/B − C| from current quotes independently of daily references and clears it for invalid C", () => {
  const a = { last: 80000 }, b = { last: 50 }, c = { last: 1572.5 };
  const positive = calculateRatio(a, b, c);
  expect(positive.absoluteDifference).toBe(27.5);
  expect(ratioLabel(positive.ratio, "percent", positive.absoluteDifference)).toBe("+1,75% (27,50)");
  expect(calculateRatio({ last: 70000 }, b, c).absoluteDifference).toBe(172.5);
  expect(calculateRatio(a, b, { last: 1600 }).absoluteDifference).toBe(0);
  expect(calculateRatio(a, b).absoluteDifference).toBeUndefined();
  for (const missing of [{}, { last: 0 }, { last: Infinity }, { issue: "Desconectado" }]) expect(calculateRatio(a, b, missing).absoluteDifference).toBeUndefined();
  expect(calculateRatio({ last: -Number.MAX_VALUE }, { last: 1 }, { last: Number.MAX_VALUE }).ratio).toBeUndefined();
});
it("compares MEP against the official dollar and uses all three dated references", () => {
  const a = { last: 80000, reference: 78000, referenceDate: "2026-11-19" };
  const b = { last: 50, reference: 50, referenceDate: "2026-11-19" };
  const c = { last: 1572.5, reference: 1565, referenceDate: "2026-11-19" };
  const result = calculateRatio(a, b, c);
  expect(result.ratio).toBeCloseTo(1600 / 1572.5);
  expect(ratioLabel(result.ratio, "percent")).toBe("1,75%");
  expect(result.change).toBeCloseTo(((1600 / 1572.5) / (1560 / 1565) - 1) * 100);
  expect(calculateRatio(a, b, { ...c, referenceDate: "2026-11-18" })).toMatchObject({ ratio: result.ratio, referenceIssue: "Referencias de fechas distintas" });
  expect(calculateRatio(a, b, { last: c.last }).referenceIssue).toContain("referencia");
  for (const missing of [{}, { last: 0 }, { last: -1 }, { last: Infinity }, { issue: "Mercado desconectado" }]) {
    expect(calculateRatio(a, b, missing).ratio).toBeUndefined();
  }
});
it("resolves the official-dollar aliases to the native spot identity", () => {
  const spot = { id: "rx_DDF_DLR_SPOT", symbol: "DLR/SPOT", market: "rx", currency: "ARS", settlement: "Referencia", monitorOnly: true };
  for (const alias of ["Dólar oficial", "dolar usa", "DLR/SPOT", "Dólar"]) expect(exactTickerMatches(alias, [spot])).toEqual([spot]);
  expect(instrumentDetail(spot)).toContain("Dólar oficial");
});
it("uses the price per nominal for C without changing the shared quote or daily variation", () => {
  const c = { id: "bond", symbol: "D29E7", market: "bm", settlement: "2", currency: "ARS", priceFactor: .01 };
  const a = { last: 80000, reference: 78000 }, b = { last: 50, reference: 50 };
  const quote = { last: 157250, reference: 156500, tradedAt: 123, referenceDate: "2026-11-23" };
  const quotes = { [c.id]: quote };
  const normalized = referenceCQuote(quotes, { c });
  expect(normalized).toEqual({ ...quote, last: 1572.5, reference: 1565 });
  const result = calculateRatio(a, b, normalized);
  expect(ratioLabel(result.ratio, "percent", result.absoluteDifference)).toBe("+1,75% (27,50)");
  expect(result.change).toBeCloseTo(calculateRatio(a, b, quote).change!);
  expect(referenceCQuote(quotes, { c: { ...c, priceFactor: 1 } })).toBe(quote);
  expect(referenceCQuote(quotes, { c: { ...c, priceFactor: .02 } })?.last).toBe(3145);
  expect(referenceCQuote({ [c.id]: { ...quote, priceFactor: .02 } }, { c }))
    .toMatchObject({ last: 3145, reference: 3130 });
  for (const priceFactor of [undefined, 0, NaN, Infinity, -1]) {
    expect(calculateRatio(a, b, referenceCQuote(quotes, { c: { ...c, priceFactor } })).ratio).toBeUndefined();
  }
  expect(quote.last).toBe(157250);
  expect(calculateRatio(a, b, referenceCQuote({}, { c })).ratio).toBeUndefined();
});
it("defaults to percent only for matching known currencies and keeps USD and cable distinct", () => {
  const a = { id: "a", symbol: "A", market: "bm", settlement: "2", currency: "ARS" };
  const b = { ...a, id: "b", symbol: "B" };
  expect(defaultRatioFormat(a, b)).toBe("percent");
  expect(defaultRatioFormat({ ...a, currency: "USD" }, { ...b, currency: "USD" })).toBe("percent");
  expect(defaultRatioFormat(a, { ...b, currency: "USD" })).toBe("number");
  expect(defaultRatioFormat({ ...a, currency: "USD" }, { ...b, currency: "EXT" })).toBe("number");
  expect(defaultRatioFormat({ ...a, currency: "" }, { ...b, currency: "" })).toBe("number");
  expect(defaultRatioFormat(a)).toBe("number");
});
it("compares ratios to their daily reference rather than subtracting changes", () => {
  const result = calculateRatio({ last: 120, reference: 100 }, { last: 110, reference: 100 });
  expect(result.ratio).toBeCloseTo(120 / 110); expect(result.change).toBeCloseTo(9.090909);
});
it("uses published prices directly across currencies and quotation units", () => {
  expect(calculateRatio({ last: 70000 }, { last: 50 }).ratio).toBe(1400);
  expect(calculateRatio({ last: 776 }, { last: 724 }).ratio).toBeCloseTo(1.071823);
});
it("does not substitute missing last prices or references", () => {
  expect(calculateRatio({ reference: 100 }, { last: 100 }).ratio).toBeUndefined();
  expect(calculateRatio({ last: 100 }, { last: 50 }).referenceIssue).toContain("referencia");
  expect(calculateRatio({ last: 100 }, { last: 0 }).ratio).toBeUndefined();
  expect(calculateRatio({ last: Infinity }, { last: 1 }).ratio).toBeUndefined();
  expect(calculateRatio({ last: 100, reference: 0 }, { last: 50, reference: 2 }).change).toBeUndefined();
});
it("does not compare daily reference prices from different dates", () => {
  expect(calculateRatio({ last: 100, reference: 90, referenceDate: "2026-11-16" }, { last: 50, reference: 40, referenceDate: "2026-11-13" })).toMatchObject({ ratio: 2, referenceIssue: "Referencias de fechas distintas" });
});
it("handles signed and zero numerator prices without dividing by zero", () => {
  expect(calculateRatio({ last: 0, reference: 10 }, { last: 5, reference: 5 })).toMatchObject({ ratio: 0, change: -100 });
  expect(calculateRatio({ last: -10 }, { last: 5 }).ratio).toBe(-2);
});
it("distinguishes cable currency without repeating settlement and does not round tiny ratios to zero", () => {
  expect(instrumentDetail({ id: "a", symbol: "AL30C", currency: "EXT", market: "bm", settlement: "2" })).toBe("BYMA · USD C");
  expect(numberLabel(1e-9)).not.toBe("0,00");
});
it("formats a ratio's percentage as its distance from one", () => {
  expect(ratioLabel(1.065, "percent")).toBe("6,50%");
  expect(ratioLabel(.95, "percent")).toBe("-5,00%");
  expect(ratioLabel(1, "percent")).toBe("0,00%");
  expect(ratioLabel(undefined, "percent")).toBe("—");
});
it("uses two decimals for ratios at least 100 and keeps precision for smaller ratios", () => {
  expect(ratioLabel(1584.986387)).toBe("1.584,99");
  expect(ratioLabel(-1584.986387)).toBe("-1.584,99");
  expect(ratioLabel(100)).toBe("100,00");
  expect(ratioLabel(1.916579)).toBe("1,916579");
  expect(ratioLabel(1e-9)).not.toBe("0,00");
});
it("matches exact tickers without treating a prefix or CI as the default species", () => {
  const base = { market: "bm", currency: "ARS", settlement: "2" };
  const a = { ...base, id: "a", symbol: "AL30" }, ci = { ...base, id: "ci", symbol: "AL30 (CI)", settlement: "1" };
  expect(exactTickerMatches(" al30 ", [a, ci])).toEqual([a]);
  expect(exactTickerMatches("AL30 CI", [a, ci])).toEqual([ci]);
  expect(exactTickerMatches("AL3", [a, ci])).toEqual([]);
});
it("names MEP, CCL and canje pairs of the same instrument and settlement, including CI and a reference", () => {
  const al30 = { id: "al30", symbol: "AL30", market: "bm", currency: "ARS", settlement: "2" };
  const al30d = { ...al30, id: "al30d", symbol: "AL30D", currency: "USD" };
  const al30c = { ...al30, id: "al30c", symbol: "AL30C", currency: "EXT" };
  const gd30 = { ...al30, id: "gd30", symbol: "GD30" };
  const ci = { ...al30, id: "al30-ci", symbol: "AL30 (CI)", settlement: "1" };
  const ciUsd = { ...al30d, id: "al30d-ci", symbol: "AL30D (CI)", settlement: "1" };

  expect(pairLabel({ a: al30, b: al30d })).toBe("MEP AL30");
  expect(pairLabel({ a: al30, b: al30c })).toBe("CCL AL30");
  expect(pairLabel({ a: al30d, b: al30c })).toBe("CANJE AL30");
  expect(pairLabel({ a: ciUsd, b: { ...al30c, id: "al30c-ci", symbol: "AL30C CI", settlement: "1" } })).toBe("CANJE AL30 CI");
  expect(pairLabel({ a: { ...al30d, id: "gd30d", symbol: "GD30D" }, b: { ...al30c, id: "gd30c", symbol: "GD30C" } })).toBe("CANJE GD30");
  expect(pairLabel({ a: ci, b: ciUsd })).toBe("MEP AL30 CI");
  expect(pairLabel({ a: ci, b: { ...ciUsd, symbol: "AL30D" } })).toBe("MEP AL30 CI");
  expect(pairLabel({ a: gd30, b: { ...al30c, id: "gd30c", symbol: "GD30C" } })).toBe("CCL GD30");
  const spot = { ...al30, id: "spot", symbol: "DLR/SPOT" };
  expect(pairLabel({ a: al30, b: al30d, c: spot })).toBe("MEP AL30 vs DLR/SPOT");
  expect(pairLabel({ a: gd30, b: al30, c: spot })).toBe("GD30/AL30 vs DLR/SPOT");
  expect(pairLabel({ a: al30, b: al30d, c: { ...spot, id: "future", symbol: "DLR/DIC26" } })).toBe("MEP AL30 vs DLR/DIC26");

  expect(pairLabel({ a: ci, b: al30d })).toBe("AL30 (CI)/AL30D");
  expect(pairLabel({ a: gd30, b: al30d })).toBe("GD30/AL30D");
  expect(pairLabel({ a: al30d, b: al30 })).toBe("AL30D/AL30");
  expect(pairLabel({ a: al30c, b: al30d })).toBe("AL30C/AL30D");
  expect(pairLabel({ a: ciUsd, b: al30c })).toBe("AL30D (CI)/AL30C");
  expect(pairLabel({ a: al30d, b: { ...al30c, id: "gd30c", symbol: "GD30C" } })).toBe("AL30D/GD30C");
  expect(pairLabel({ a: al30d, b: { ...al30c, currency: "ARS" } })).toBe("AL30D/AL30C");
  expect(pairLabel({ a: al30, b: { ...al30d, currency: "ARS" } })).toBe("AL30/AL30D");
  expect(pairLabel({ a: al30, b: { ...al30d, market: "rx" } })).toBe("AL30/AL30D");
});
it("names BYMA cable pairs when Matriz reports both AL30D and AL30C as USD", () => {
  const al30 = { id: "bm_MERV_AL30_24hs", symbol: "AL30", market: "bm", currency: "ARS", settlement: "2" };
  const al30d = { ...al30, id: "bm_MERV_AL30D_24hs", symbol: "AL30D", currency: "USD" };
  const al30c = { ...al30d, id: "bm_MERV_AL30C_24hs", symbol: "AL30C" };
  const al30dCash = { ...al30d, id: "bm_MERV_AL30D_CI", symbol: "AL30D (CI)", settlement: "1" };
  const al30cCash = { ...al30c, id: "bm_MERV_AL30C_CI", symbol: "AL30C (CI)", settlement: "1" };
  const spot = { id: "rx_DDF_DLR_SPOT", symbol: "DLR/SPOT", market: "rx", currency: "ARS", settlement: "Referencia" };

  expect(pairLabel({ a: al30, b: al30d })).toBe("MEP AL30");
  expect(pairLabel({ a: al30, b: al30c })).toBe("CCL AL30");
  expect(pairLabel({ a: al30d, b: al30c })).toBe("CANJE AL30");
  expect(pairLabel({ a: al30, b: al30c, c: spot })).toBe("CCL AL30 vs DLR/SPOT");
  expect(pairLabel({ a: al30dCash, b: al30cCash })).toBe("CANJE AL30 CI");
  expect(pairLabel({ a: al30dCash, b: al30c })).toBe("AL30D (CI)/AL30C");
  expect(pairLabel({ a: { ...al30d, market: "other" }, b: { ...al30c, market: "other" } })).toBe("AL30D/AL30C");
});
it("dates a valid ratio from the latest market trade including C, without inventing missing times", () => {
  const at = Date.parse("2026-11-20T17:42:05Z");
  const a = { last: 80000, tradedAt: at - 1000 }, b = { last: 50, tradedAt: at }, c = { last: 1500, tradedAt: at + 1000 };
  expect(ratioUpdatedAt(a, b)).toBe(at);
  expect(ratioUpdatedAt(a, b, c)).toBe(at + 1000);
  expect(ratioTimeLabel(at)).toBe("14:42:05");
  expect(ratioTimeLabel(undefined)).toBe("—");
  for (const broken of [{ last: 50 }, { last: 0, tradedAt: at }, { last: 50, tradedAt: NaN }, { last: 50, tradedAt: 1e20 }, { last: 50, tradedAt: at, issue: "Sin datos" }]) expect(ratioUpdatedAt(a, broken)).toBeUndefined();
  expect(ratioUpdatedAt(a, b, {})).toBeUndefined();
});
