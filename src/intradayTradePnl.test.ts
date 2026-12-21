import { describe, expect, it } from "vitest";
import { classifyIntradayTrades, effectiveOpeningQuantity, pnlPercent, readOpeningQuantity, summarizeIntraday,
  valueIntradayTrades, type IntradayGroup } from "./intradayTradePnl";

const group = (fills: [number, number, number][], instrument: Partial<IntradayGroup["instrument"]> = {}): IntradayGroup => ({
  instrument: { id: "equity", label: "BMA", currency: "ARS", factor: 1, last: 1014, ...instrument },
  fills: fills.map(([timestamp, quantity, price], id) => ({ id, timestamp, quantity, price })),
});
const intradayTrades = (report: IntradayGroup, quantity: number | undefined, fee: number) =>
  valueIntradayTrades(classifyIntradayTrades(report, quantity), fee);

describe("P/L de aperturas de hoy", () => {
  it.each([
    ["ESXXXX", 151.2, 31.752], ["EMXXXX", 151.2, 31.752], ["DBXXXX", 45.36, 0],
    ["DYXTXR", 45.36, 0],
  ])("charges each negotiated BYMA option premium using the underlying class %s", (underlyingCfi, rights, vat) => {
    const report = group([[1, 3, 120], [2, -3, 132]], { market: "bm", cfi: "OPASPS", underlyingCfi, factor: 100 });
    const [trade] = intradayTrades(report, 0, 0).trades;
    expect(trade.basis).toBe(36_000);
    expect(trade.grossRealized).toBe(3_600);
    expect(trade.charges?.realized.rights).toBeCloseTo(rights);
    expect(trade.charges?.realized.vat).toBeCloseTo(vat);
    expect(trade.realized).toBeCloseTo(3_600 - rights - vat);
  });

  it("keeps unclassified options and A3 options in gross", () => {
    for (const instrument of [{ market: "bm" }, { market: "rx", underlyingCfi: "ESXXXX" }]) {
      const report = group([[1, 1, 120], [2, -1, 132]], { ...instrument, cfi: "OCASPS", factor: 100 });
      expect(intradayTrades(report, 0, 0).trades[0]).toMatchObject({ realized: 1_200, rightsIssue: "rule" });
    }
  });

  it.each([
    ["ESXXXX", 2.2, .462, 1.05, .2205],
    ["EMXXXX", 2.2, .462, 1.05, .2205],
    ["DBXXXX", .44, 0, .21, 0],
    ["DBXXFR", .44, 0, .21, 0],
    ["DYXTXR", .044, 0, .021, 0],
  ])("charges both sides of partial close and estimates pending costs at the mark (%s)", (cfi, realizedRights, realizedVat, pendingRights, pendingVat) => {
    const report = group([[1, 30, 100], [2, -20, 120]], { market: "bm", cfi, last: 110 });
    const [trade] = intradayTrades(report, 0, .001).trades;
    expect(trade.basis).toBe(3000);
    expect(trade.grossRealized).toBe(400);
    expect(trade.grossPending).toBe(100);
    expect(trade.charges!.realized.rights).toBeCloseTo(realizedRights);
    expect(trade.charges!.realized.vat).toBeCloseTo(realizedVat);
    expect(trade.charges!.realized.commission).toBeCloseTo(4.4);
    expect(trade.charges!.pending!.rights).toBeCloseTo(pendingRights);
    expect(trade.charges!.pending!.vat).toBeCloseTo(pendingVat);
    expect(trade.charges!.pending!.commission).toBeCloseTo(2.1);
    expect(trade.realized).toBeCloseTo(400 - realizedRights - realizedVat - 4.4);
    expect(trade.pending).toBeCloseTo(100 - pendingRights - pendingVat - 2.1);
  });

  it("calculates the fixed A3 DLR rates with A 3500 and keeps totals consistently gross when it is missing", () => {
    const report = group([[1, -3, 1500], [2, 1, 1495]], { label: "DLR/DIC26", market: "rx", cfi: "FXXXSX", factor: undefined, last: 1490 });
    const classification = classifyIntradayTrades(report, 0);
    const [trade] = valueIntradayTrades(classification, 0, 1600).trades;
    expect(trade).toMatchObject({ basis: 4_500_000, realized: 4360, pending: 18720,
      charges: { realized: { rights: 640 }, pending: { rights: 1280 } } });
    const unavailable = valueIntradayTrades(classification, 0).trades[0];
    expect(unavailable).toMatchObject({ realized: 5000, pending: 20000, rightsIssue: "a3500" });
    expect(summarizeIntraday([trade, unavailable])[0]).toMatchObject({ realized: 10000, pending: 40000, gross: true });
  });

  it.each([["SOJ.ROS/MAY27", 100, 31], ["TRI.ROS/MAY27", 100, 31], ["MAI.MIN/MAY27", 10, 1.488],
    ["SOY.CME/MAY27", 5, .744]])("differentiates A3 contract %s", (label, factor, rights) => {
    const report = group([[1, 1, 300], [2, -1, 320]], { label, market: "rx", cfi: "FXXXSX", currency: "USD", factor });
    const [trade] = valueIntradayTrades(classifyIntradayTrades(report, 0), 0, 1600).trades;
    expect(trade.basis).toBeCloseTo(300 * factor);
    expect(trade.charges!.realized.rights).toBeCloseTo(rights);
    expect(trade.charges!.realized.rightsArs).toBeCloseTo(rights * 1600);
    expect(trade.realized).toBeCloseTo(20 * factor - rights);
    expect(intradayTrades(report, 0, 0).trades[0]).toMatchObject({ realized: 20 * factor, rightsIssue: "a3500" });
  });

  it("leaves A3 spreads and unidentified contracts in gross, even with a native amount factor", () => {
    const report = group([[1, 1, 300], [2, -1, 320]], { label: "SOJ.ROS/MAY27/JUL27", market: "rx", cfi: "FXXXSX", currency: "USD", factor: 100 });
    expect(intradayTrades(report, 0, 0).trades[0]).toMatchObject({ realized: 2000, rightsIssue: "rule" });
  });

  it.each(["SOJ.ROS.P", "MAI.ROS.P", "TRI.ROS.P"])("values the 30-tonne ARS contract %s at the published rate", product => {
    const report = group([[1, 1, 300], [2, -1, 320]], { label: `${product}/MAY27`, market: "rx", cfi: "FXXXSX", factor: 1 });
    const [trade] = intradayTrades(report, 0, 0).trades;
    expect(trade).toMatchObject({ basis: 9000, grossRealized: 600 });
    expect(trade.charges!.realized.rights).toBeCloseTo(9.3);
    expect(trade.realized).toBeCloseTo(590.7);
  });

  it("values BYMA futures in gross when the native contract units are available", () => {
    const report = group([[1, 1, 120], [2, -1, 130]], { label: "FUT", market: "bm", cfi: "FXXXSX", factor: 50 });
    expect(intradayTrades(report, 0, 0).trades[0]).toMatchObject({ basis: 6000, realized: 500, rightsIssue: "rule" });
  });

  it("uses the A3 Yuan contract size and differentiates bond and letter futures with a verified underlying", () => {
    const yuan = group([[1, 1, 210], [2, -1, 215]], { label: "CNH/DIC26", market: "rx", cfi: "FXXXSX", factor: undefined });
    expect(valueIntradayTrades(classifyIntradayTrades(yuan, 0), 0, 1600).trades[0])
      .toMatchObject({ basis: 1_050_000, realized: 24_360 });
    const line = { market: "rx", cfi: "FXXXSX", factor: 10 };
    const al30 = group([[1, 1, 900], [2, -1, 1000]], { ...line, label: "AL30/DIC26", underlyingCfi: "DBXXXX" });
    const letter = group([[1, 1, 900], [2, -1, 1000]], { ...line, label: "X31L6/DIC26", underlyingCfi: "DYXTXR" });
    expect(intradayTrades(al30, 0, 0).trades[0].charges!.realized.rights).toBeCloseTo(4.56);
    expect(intradayTrades(letter, 0, 0).trades[0].charges!.realized.rights).toBeCloseTo(.19);
  });
  it("needs initial quantity and uses only execution price for the short opened through zero", () => {
    const bma = group([[1, -80, 1000]]);
    expect(intradayTrades(bma, undefined, 0).issue).toMatch(/saldo inicial/);
    const result = intradayTrades(bma, 50, 0);
    expect(result.priorClosed).toBe(50);
    expect(result.trades).toMatchObject([{ opened: 30, remaining: 30, basis: 30000, realized: 0, pending: -420 }]);
    expect(intradayTrades(bma, 80, 0).trades).toEqual([]);
    expect(intradayTrades(bma, 50, 0.001).trades[0]).toMatchObject({ pending: -420, rightsIssue: "rule" });
  });

  it("reserves CI for an outstanding 24 h short after pairing today's fills", () => {
    const report = group([[1, -1, 100], [2, 10, 100], [3, -11, 100]]);
    const result = classifyIntradayTrades(report, -10, 10);
    expect(result.priorClosed).toBe(0);
    expect(result.trades.map(trade => [trade.entry.timestamp, trade.opened, trade.remaining]))
      .toEqual([[1, 1, 0], [2, 9, 0], [3, 2, 2]]);
  });

  it("reserves part of a positive 24 h balance for a deficit at CI", () => {
    const result = classifyIntradayTrades(group([[1, -80, 100]]), 100, -40);
    expect(result.priorClosed).toBe(60);
    expect(result.trades[0].opened).toBe(20);
  });

  it("matches buys and sales in FIFO order before touching the previous long position", () => {
    const bma = group([[4, -30, 120], [3, 30, 105], [1, 10, 100], [2, 30, 110]], { last: 111 });
    const result = intradayTrades(bma, 10, 0);
    expect(result.priorClosed).toBe(0);
    expect(result.trades).toMatchObject([
      { opened: 10, remaining: 0, basis: 1000, realized: 200, pending: 0 },
      { opened: 30, remaining: 10, basis: 3300, realized: 200, pending: 10 },
      { opened: 30, remaining: 30, basis: 3150, realized: 0, pending: 180 },
    ]);
    expect(pnlPercent(3300, 200, 10)).toBeCloseTo(6.36364);
  });

  it.each([[500, 0], [0, 500]])("realizes the same-day round trip with prior 24 h (%s) or CI (%s) holdings", (initial, ci) => {
    const report = group([[1, -50, 102], [2, -30, 101], [3, -20, 99], [4, 100, 100]],
      { label: "RUEDA", market: "bm", cfi: "ESXXXX", settlement: "2", last: undefined });
    const result = valueIntradayTrades(classifyIntradayTrades(report, initial, ci), 0);
    expect(result.priorClosed).toBe(0);
    expect(result.trades.map(trade => trade.remaining)).toEqual([0, 0, 0]);
    expect(result.trades.reduce((amount, trade) => amount + trade.grossRealized, 0)).toBe(110);
    const [summary] = summarizeIntraday(result.trades);
    expect(summary).toMatchObject({ pending: 0, unpricedOpenings: 0 });
    expect(summary.realized).toBeCloseTo(97.83);
  });

  it("values a fully matched line even when Matriz did not provide the opening position", () => {
    const result = intradayTrades(group([[1, -10, 102], [2, 10, 100]]), undefined, 0);
    expect(result.issue).toBeUndefined();
    expect(result.trades).toMatchObject([{ opened: 10, remaining: 0, realized: 20, pending: 0 }]);
    const unmatched = intradayTrades(group([[1, -11, 102], [2, 10, 100]]), undefined, 0);
    expect(unmatched.issue).toMatch(/saldo inicial/);
    expect(unmatched.trades).toEqual([]);
  });

  it("uses the remaining buys to cover a previous short after valuing the day's round trip", () => {
    const result = intradayTrades(group([[1, 80, 1000], [2, -30, 1050]]), -20, 0);
    expect(result.priorClosed).toBe(20);
    expect(result.trades).toMatchObject([{ opened: 60, remaining: 30, basis: 60000, realized: 1500, pending: 420 }]);
  });

  it("excludes short capacity from own holdings and values a partial buyback", () => {
    const report = group([[1, -80, 1000], [2, 30, 950]], { settlement: "2", last: 985 });
    const adjusted = effectiveOpeningQuantity(100, { kind: "shortCapacity", quantity: 80 });
    expect(adjusted).toBe(20);
    const covered = intradayTrades(report, adjusted, 0);
    expect(covered.priorClosed).toBe(20);
    expect(covered.trades).toMatchObject([{ opened: 60, remaining: 30, basis: 60000, realized: 1500, pending: 450 }]);
    expect(pnlPercent(60000, 1500, 450)).toBeCloseTo(3.25);
  });

  it("opens a 24 h short without requiring a same-day buyback or assuming short capacity", () => {
    const report = group([[1, -80, 1000]], { settlement: "2" });
    expect(intradayTrades(report, effectiveOpeningQuantity(100), 0).trades).toEqual([]);
    const initial = effectiveOpeningQuantity(100, { kind: "shortCapacity", quantity: 100 });
    expect(intradayTrades(report, initial, 0).trades)
      .toMatchObject([{ opened: 80, remaining: 80, realized: 0, pending: -1120 }]);
    expect(effectiveOpeningQuantity(0.3, { kind: "shortCapacity", quantity: 0.1 })).toBe(0.2);
    expect(effectiveOpeningQuantity(100, { kind: "shortCapacity", quantity: 101 })).toBeUndefined();
    expect(effectiveOpeningQuantity(undefined, { kind: "shortCapacity", quantity: 100 })).toBeUndefined();
  });

  it("keeps a pending subtotal and counts unpriced openings separately by currency", () => {
    const withoutQuote = intradayTrades(group([[1, 30, 100], [2, -10, 120]], { last: undefined }), 0, 0);
    const secondWithoutQuote = intradayTrades(group([[1, 1, 100]], { last: undefined }), 0, 0);
    const valuedArs = intradayTrades(group([[1, 1, 100]], { last: 110 }), 0, 0);
    const usd = intradayTrades(group([[1, -1000, 65]], { currency: "USD", factor: .01, last: 66 }), 0, 0);
    const ext = intradayTrades(group([[1, 1, 100], [2, -1, 105], [3, 1, 100]], { currency: "EXT", last: undefined }), 0, 0);
    expect(summarizeIntraday([
      ...withoutQuote.trades, ...secondWithoutQuote.trades, ...valuedArs.trades, ...usd.trades, ...ext.trades,
    ])).toEqual([
      { currency: "ARS", basis: 3200, realized: 200, pending: undefined, valuedPending: 10, unpricedOpenings: 2, gross: true },
      { currency: "USD", basis: 650, realized: 0, pending: -10, valuedPending: -10, unpricedOpenings: 0, gross: true },
      { currency: "EXT", basis: 200, realized: 5, pending: undefined, unpricedOpenings: 1, gross: true },
    ]);
    expect(pnlPercent(3000, 200, undefined)).toBeUndefined();
  });

  it("does exact fractional matching and blocks ambiguous or corrected executions", () => {
    const exact = intradayTrades(group([[1, .1, 101], [2, .2, 101], [3, -.3, 110]]), 0, 0);
    expect(exact.trades.map(trade => trade.remaining)).toEqual([0, 0]);
    expect(intradayTrades(group([[1, 1, 100], [1, -1, 110]]), 0, 0).issue).toMatch(/simultáneas/);
    expect(intradayTrades({ ...group([[1, 1, 100]]), issue: "Corregida" }, 0, 0).trades).toEqual([]);
    expect(readOpeningQuantity("")).toBeUndefined();
    expect(readOpeningQuantity("0")).toBe(0);
    expect(readOpeningQuantity("-12,345")).toBe(-12.345);
  });

  it("orders simultaneous fills when Matriz verified the cumulative sequence", () => {
    const report = group([[1, 3, 110], [1, 2, 100], [2, -2, 120]], { last: 120 });
    report.fills[0].fifoSequence = 1;
    report.fills[1].fifoSequence = 0;
    expect(intradayTrades(report, 0, 0).trades).toMatchObject([
      { basis: 200, remaining: 0, realized: 40 },
      { basis: 330, remaining: 3, pending: 30 },
    ]);
  });
});
