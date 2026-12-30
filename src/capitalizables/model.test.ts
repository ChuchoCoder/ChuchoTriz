import { describe, expect, it } from "vitest";
import { comparisonDates, comparisonWindow, currentSession, curveSession, marketDay, previousSession, settlementDate, tradingDay, validDate } from "./calendar";
import { currentTrade, dayAxis, evaluate, evaluateAverage, logFit, readPreference, type Instrument, type Preference } from "./model";

const instrument: Instrument = { ticker: "T15E7", id: "24h", maturity: "2027-01-15", priceFactor: .01 };
const preference: Preference = { ticker: "T15E7", rescue: 103, rescueBasis: 100 };

describe("TEM bruta", () => {
  it("uses calendar days and returns percentage points", () => {
    const result = evaluate(preference, instrument, { value: 100 }, "2026-12-16");
    expect(result.days).toBe(30);
    expect(result.price).toBe(100);
    expect(result.tem).toBeCloseTo(3, 10);
    expect(evaluate(preference, instrument, { value: 110 }, "2026-12-16").tem).toBeCloseTo(-6.363636);
  });

  it("uses the confirmed maturity and applies each wheel's settlement independently", () => {
    const override = { ...preference, maturity: "2027-01-27" };
    const actual = evaluate(override, instrument, { value: 100 }, settlementDate("2026-12-01"));
    const previous = evaluate(override, instrument, { value: 101 }, settlementDate("2026-11-30"));
    expect([actual.maturity, actual.days, previous.days]).toEqual(["2027-01-27", 56, 57]);
    expect((actual.tem! - previous.tem!) * 100).toBeCloseTo(55.8743, 2);
    expect(evaluate(preference, instrument, { value: 100 }, "2027-01-15").issues).toContain("Vence en o antes de liquidar");
  });

  it("normalizes both amounts with independent units and rejects an unknown price factor", () => {
    for (const [raw, factor] of [[100, .01], [1, 1], [1000, .001]]) {
      expect(evaluate({ ...preference, rescue: 1030, rescueBasis: 1000 },
        { ...instrument, priceFactor: factor }, { value: raw }, "2026-12-16").tem).toBeCloseTo(3);
    }
    const missing = evaluate(preference, { ...instrument, priceFactor: undefined }, { value: 100 }, "2026-12-16");
    expect(missing.tem).toBeUndefined();
    expect(missing.issues).toContain("Unidad del precio sin confirmar");
  });

  it("keeps missing inputs independent and rejects corrupt settings", () => {
    const result = evaluate({ ticker: "X", rescueBasis: 100 }, undefined, undefined, undefined);
    expect(result.issues).toEqual(["Falta vencimiento", "Falta rescate válido en ARS",
      "Liquidación T+1 sin confirmar", "Sin especie T+1 en el catálogo"]);
    expect(evaluate(preference, instrument, { value: 0, issue: "Sin operaciones" }, "2026-12-16").issues).toContain("Sin operaciones");
    expect(readPreference({ ...preference, rescueBasis: 10 }, "T15E7")).toBeUndefined();
    expect(readPreference({ ...preference, maturity: "2027-02-29" }, "T15E7")?.maturity).toBeUndefined();
  });
});

describe("Promedio de 14 días", () => {
  it("uses the last fourteen calendar dates and the settlement of each trading session", () => {
    const window = comparisonWindow("2026-11-17", "2026-11-30")!;
    expect(window.from).toBe("2026-11-17");
    expect(window.sessions).toHaveLength(9);
    expect(window.sessions.find(session => session.day === Date.parse("2026-11-20"))?.settlement).toBe("2026-11-24");
    expect(window.sessions.some(session => session.day === Date.parse("2026-11-23"))).toBe(false);
    expect(comparisonWindow("2026-11-29", "2026-11-29")).toBeUndefined();
    expect(comparisonDates("2026-12-01", "average").comparison).toBe("2026-11-17");
    expect(comparisonDates("2026-12-01", "average", "2026-11-10").period?.days).toBe(21);
    expect(comparisonDates("2026-12-01", "average", "2026-12-01").period).toBeUndefined();
    expect(comparisonWindow("2025-12-31", "2026-01-13")).toBeUndefined();
    expect(comparisonWindow("2026-12-01", "2026-12-09")?.sessions.find(session => session.day === Date.parse("2026-12-07"))?.settlement)
      .toBe("2026-12-09");
  });

  it("can include the last traded close in an average during a weekend or a holiday", () => {
    const dates = comparisonDates("2026-11-29", "average");
    expect(dates.comparison).toBe("2026-11-14");
    expect(dates.period?.end).toBe("2026-11-27");
    expect(comparisonDates("2026-11-29", "session").comparison).toBe("2026-11-26");
    expect(comparisonDates("2026-11-23", "average", "2026-11-07").period?.end).toBe("2026-11-20");
    expect(comparisonDates("2026-11-23", "average", "2026-11-23").period).toBeUndefined();
  });

  it("averages per-session TEM and excludes closures, omitted prices and invalid maturities", () => {
    const sessions = comparisonWindow("2026-11-17", "2026-11-30")!.sessions;
    const points = [["2026-11-20", 100], ["2026-11-23", 50], ["2026-11-24", 105], ["2026-11-28", 60]]
      .map(([date, value]) => ({ day: Date.parse(String(date)), value: Number(value) }));
    const result = evaluateAverage(preference, instrument, { points }, sessions);
    expect(result.samples).toBe(2);
    expect(result.days).toBe(51.5);
    expect(result.price).toBe(102.5);
    const expected = ((103 / 100) ** (30 / 52) - 1 + (103 / 105) ** (30 / 51) - 1) / 2 * 100;
    expect(result.tem).toBeCloseTo(expected, 12);
    const expired = evaluateAverage({ ...preference, maturity: "2026-11-25" }, instrument, { points }, sessions);
    expect(expired.samples).toBe(1);
    expect(expired.days).toBe(1);
    expect(evaluateAverage(preference, instrument, { points: [] }, sessions).tem).toBeUndefined();
    expect(evaluateAverage(preference, instrument, { points: [...points, { day: Date.parse("2026-11-26"), value: 0 }] }, sessions).samples).toBe(2);
  });
});

describe("Rueda BYMA", () => {
  it("calculates T+1 across weekends, closures and days with trading only", () => {
    expect(previousSession("2026-11-30")).toBe("2026-11-27");
    expect(settlementDate("2026-11-27")).toBe("2026-11-30");
    expect(previousSession("2026-12-09")).toBe("2026-12-07");
    expect(settlementDate("2026-12-04")).toBe("2026-12-09");
    expect(settlementDate("2026-12-07")).toBe("2026-12-09");
    expect(settlementDate("2026-11-06")).toBe("2026-11-11");
    expect(settlementDate("2026-12-24")).toBe("2026-12-28");
    expect(tradingDay("2026-11-09")).toBe(false);
    expect(settlementDate("2026-12-30")).toBe("2027-01-04");
    expect(settlementDate("2026-12-31")).toBeUndefined();
    expect(settlementDate("2027-01-01")).toBeUndefined();
    expect(settlementDate("2027-01-04")).toBeUndefined();
    expect(validDate("2026-11-31")).toBe(false);
  });

  it.each(["2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"])("keeps the last BYMA session on %s", day => {
    expect(currentSession(day)).toBe("2026-12-30");
  });

  it("keeps the previous weekday on an uncovered weekend", () => {
    expect(curveSession("2027-01-09")).toBe("2027-01-08");
    expect(curveSession("2027-01-10")).toBe("2027-01-08");
    expect(curveSession("2027-01-11")).toBe("2027-01-11");
  });

  it("limits the recent average to covered dates unless a start is chosen", () => {
    const options = { requireSettlement: true, limitDefaultAverage: true };
    expect(comparisonDates("2027-01-04", "average", undefined, options).period).toMatchObject({ from: "2026-12-21", end: "2026-12-30" });
    expect(comparisonDates("2027-01-13", "average", undefined, options).period).toMatchObject({ from: "2026-12-30", end: "2026-12-30" });
    expect(comparisonDates("2027-01-14", "average", undefined, options).period).toBeUndefined();
    expect(comparisonDates("2027-01-20", "average", "2026-12-17", options).period?.from).toBe("2026-12-17");
  });

  it("requires the last trade to belong to the Buenos Aires session", () => {
    const at = Date.parse("2026-12-01T02:30:00Z");
    expect(marketDay(at)).toBe("2026-11-30");
    expect(currentTrade({ value: 100, at }, "2026-12-01", at + 1)).toBeUndefined();
    expect(currentTrade({ value: 100, at }, "2026-11-30", at + 1)?.value).toBe(100);
    expect(currentTrade({ value: 100, at }, "2026-11-30", at - 1)).toBeUndefined();
    expect(currentTrade({ value: 100 }, "2026-11-30", at)).toBeUndefined();
  });
});

it("zooms the day axis to both series with room for the first and last point", () => {
  const axis = dayAxis([44, 58, 226, 227]);
  expect(axis).toEqual({ start: 33, end: 238, ticks: [50, 100, 150, 200] });
  expect(dayAxis([44, 44])).toEqual({ start: 42, end: 46, ticks: [42, 43, 44, 45, 46] });
  expect(dayAxis([1]).start).toBe(0);
});

it("fits one log regression per available series within its observed range", () => {
  const points = [30, 45, 120].map((days, n) => ({ ticker: String(n), days, tem: 2 + .3 * Math.log(days) }));
  const fit = logFit(points);
  expect(fit.at(0)?.days).toBe(30);
  expect(fit.at(-1)?.days).toBe(120);
  expect(fit[14].tem).toBeCloseTo(2 + .3 * Math.log(fit[14].days), 12);
  expect(logFit([points[0], { ...points[0], tem: 1 }])).toEqual([]);
});
