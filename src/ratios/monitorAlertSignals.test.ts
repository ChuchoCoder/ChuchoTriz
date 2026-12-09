import { describe, expect, it } from "vitest";
import { MonitorAlertSignals } from "./monitorAlertSignals";

const start = Date.parse("2026-12-02T14:00:00-03:00");
const pair = { id: "ab", a: "A", b: "B" };
const book = (id: string, price: number, size = 100) => ({ id, bid: { price: price - .01, size }, ask: { price, size } });
const ref = (id: string, last: number, tradedAt: number) => ({ id, last, tradedAt });
const normal = [book("A", 100), book("B", 50)];
const levels = (id: string, bid: number, ask: number, size = 100) => ({ id, bid: { price: bid, size }, ask: { price: ask, size } });

function learn(signals: MonitorAlertSignals) {
  for (let i = 0; i < 12; i++) expect(signals.update(start + i * 10_000, normal).alerts).toEqual([]);
}

describe("dynamic Monitor alerts", () => {
  it("filters an ordinary MEP move of about 0.11% even if the midpoint moves too", () => {
    const signals = new MonitorAlertSignals([pair]);
    const a = levels("A", 84_370, 84_380, 3290), b = levels("B", 50.90, 50.9059, 1220);
    for (let i = 0; i < 12; i++) signals.update(start + i * 10_000, [a, b]);
    const quote = levels("B", 50.8441, 50.85, 1220);
    expect(signals.calibrated).toBe(1);
    expect(signals.update(start + 111_000, [quote]).alerts).toEqual([]);
    expect(signals.update(start + 115_000, [quote]).alerts).toEqual([]);
  });

  it("waits for an ordinary price move to persist and drops an intervening reversal", () => {
    const signals = new MonitorAlertSignals([pair]);
    learn(signals);
    const jump = book("A", 99.5);
    expect(signals.update(start + 111_000, [jump]).alerts).toEqual([]);
    expect(signals.update(start + 112_000, normal).alerts).toEqual([]);
    expect(signals.update(start + 114_000, [jump]).alerts).toEqual([]);
    expect(signals.update(start + 116_000, [jump]).alerts).toEqual([]);
    expect(signals.update(start + 117_000, [jump]).alerts).toMatchObject([{ evidence: "midpoint" }]);
  });

  it("requires fresh confirmation after a quote gap or a crossed book", () => {
    const signals = new MonitorAlertSignals([pair]);
    learn(signals);
    const jump = book("A", 99.5);
    expect(signals.update(start + 111_000, [jump]).alerts).toEqual([]);
    expect(signals.update(start + 129_000, [jump]).alerts).toEqual([]);
    expect(signals.update(start + 130_000, [{ ...jump, bid: normal[0].bid }]).alerts).toEqual([]);
    expect(signals.update(start + 133_000, [jump]).alerts).toEqual([]);
    expect(signals.update(start + 136_000, [jump]).alerts).toMatchObject([{ evidence: "midpoint" }]);
  });

  it("limits repeat price alerts in the same direction and keeps an exceptional block immediate", () => {
    const signals = new MonitorAlertSignals([pair]);
    learn(signals);
    const jump = book("A", 99.5);
    expect(signals.update(start + 111_000, [jump]).alerts).toEqual([]);
    expect(signals.update(start + 114_000, [jump]).alerts).toHaveLength(1);
    expect(signals.update(start + 115_000, normal).alerts).toEqual([]);
    expect(signals.update(start + 120_000, [jump]).alerts).toEqual([]);
    expect(signals.update(start + 124_000, [jump]).alerts).toEqual([]);
    expect(signals.update(start + 125_000, [book("A", 99.5, 1000)]).alerts).toMatchObject([{ evidence: "size" }]);
  });

  it("updates typical sizes as older quotes leave the calibration window", () => {
    const signals = new MonitorAlertSignals([pair]);
    for (let i = 0; i < 120; i++) {
      signals.update(start + i * 10_000, [book("A", 100, i < 109 ? 1000 : 100), normal[1]]);
    }
    const move = book("A", 99.75, 500);
    expect(signals.update(start + 1_191_000, [move]).alerts).toEqual([]);
    for (let i = 120; i <= 240; i++) signals.update(start + i * 10_000, normal);
    expect(signals.update(start + 2_401_000, [move]).alerts).toMatchObject([{ evidence: "size" }]);
  });

  it.each([
    ["BMA/GGAL", levels("A", 8745, 8750), levels("B", 4592.5, 4610), levels("B", 4600, 4602.5)],
    ["PESOS 7D/1D", levels("A", 24, 24.1), levels("B", 21.9, 22.7), levels("B", 22.1, 22.5)],
  ])("ignores a tighter book at ordinary size when the midpoint of %s stays unchanged", (_label, a, b, tighter) => {
    const signals = new MonitorAlertSignals([pair]);
    for (let i = 0; i < 12; i++) signals.update(start + i * 10_000, [a, b]);
    expect(signals.calibrated).toBe(1);
    expect(signals.update(start + 111_000, [tighter]).alerts).toEqual([]);
  });

  it("keeps a transitory size outlier even when only one side of the book improves", () => {
    const signals = new MonitorAlertSignals([pair]);
    const a = levels("A", 99.5, 100), b = normal[1];
    for (let i = 0; i < 12; i++) signals.update(start + i * 10_000, [a, b]);
    const ordinary = { ...a, ask: { price: 99.75, size: 220 } };
    expect(signals.update(start + 111_000, [ordinary]).alerts).toEqual([]);
    const block = { ...a, ask: { price: 99.75, size: 1000 } };
    expect(signals.update(start + 112_000, [block]).alerts).toMatchObject([{ direction: "buy", evidence: "size", large: true, a: block.ask }]);
    expect(signals.update(start + 113_000, [a, b]).alerts).toEqual([]);
  });

  it("keeps an exceptional size on the other leg when both executable prices improve", () => {
    const signals = new MonitorAlertSignals([pair]);
    const a = levels("A", 99, 100), b = levels("B", 50, 50.5);
    for (let i = 0; i < 12; i++) signals.update(start + i * 10_000, [a, b]);
    const ordinary = { ...a, ask: { price: 99.70, size: 100 } };
    const block = { ...b, bid: { price: 50.13, size: 1000 } };
    expect(signals.update(start + 111_000, [ordinary]).alerts).toEqual([]);
    expect(signals.update(start + 112_000, [block]).alerts).toMatchObject([
      { direction: "buy", driver: "A", evidence: "size", sizeLeg: "b", large: true, b: block.bid },
    ]);
  });

  it("marks a brief executable move and a relative size outlier only once, then rearms", () => {
    const signals = new MonitorAlertSignals([pair]);
    learn(signals);
    const jump = book("A", 99.5, 1000);
    const first = signals.update(start + 111_000, [jump]);
    expect(first.calibrated).toBe(1);
    expect(first.alerts).toMatchObject([{ pairId: "ab", direction: "buy", driver: "A", large: true, a: jump.ask, b: normal[1].bid }]);
    expect(first.alerts[0].move).toBeLessThan(-40);
    expect(signals.update(start + 112_000, [jump]).alerts).toEqual([]);
    expect(signals.update(start + 113_000, normal).alerts).toEqual([]);
    expect(signals.update(start + 114_000, [jump]).alerts).toHaveLength(1);
  });

  it("adapts the threshold to each pair and does not alert on a gradual drift", () => {
    const signals = new MonitorAlertSignals([pair, { id: "cd", a: "C", b: "D" }]);
    for (let i = 0; i < 12; i++) {
      signals.update(start + i * 10_000, [...normal, book("C", i % 2 ? 101 : 99), book("D", 50)]);
    }
    const moved = [book("A", 99.5), book("C", 99.5)];
    expect(signals.update(start + 111_000, moved).alerts).toEqual([]);
    const update = signals.update(start + 114_000, moved);
    expect(update.calibrated).toBe(2);
    expect(update.alerts).toMatchObject([{ pairId: "ab", evidence: "midpoint" }]);
    const drift = new MonitorAlertSignals([pair]);
    learn(drift);
    for (let i = 1; i < 40; i++) {
      expect(drift.update(start + (11 + i) * 10_000, [book("A", 100 - i * .004), normal[1]]).alerts).toEqual([]);
    }
  });

  it("preserves unchanged calibrations and detects a direct reversal as a new opposite episode", () => {
    const signals = new MonitorAlertSignals([pair]);
    learn(signals);
    signals.configure([{ ...pair }, { id: "cb", a: "C", b: "B" }]);
    expect(signals.calibrated).toBe(1);
    expect(signals.update(start + 111_000, [book("A", 99)]).alerts).toEqual([]);
    expect(signals.update(start + 114_000, [book("A", 99)]).alerts).toMatchObject([{ direction: "buy" }]);
    expect(signals.update(start + 115_000, [book("A", 101)]).alerts).toEqual([]);
    expect(signals.update(start + 118_000, [book("A", 101)]).alerts).toMatchObject([{ direction: "sell" }]);
    signals.configure([{ ...pair, a: "B", b: "A" }]);
    expect(signals.calibrated).toBe(0);
  });

  it("calibrates an executable direction even when the opposite levels are absent", () => {
    const signals = new MonitorAlertSignals([pair]);
    const a = { id: "A", ask: normal[0].ask }, b = { id: "B", bid: normal[1].bid };
    for (let i = 0; i < 12; i++) signals.update(start + i * 10_000, [a, b]);
    const crossed = book("A", 99);
    expect(signals.update(start + 111_000, [{ ...crossed, bid: normal[0].bid }]).alerts).toEqual([]);
    expect(signals.update(start + 112_000, [{ id: "A", ask: { price: 99.85, size: 100 } }]).alerts).toEqual([]);
    expect(signals.update(start + 113_000, [{ id: "A", ask: crossed.ask }]).alerts).toEqual([]);
    expect(signals.update(start + 116_000, [{ id: "A", ask: crossed.ask }]).alerts)
      .toMatchObject([{ direction: "buy", evidence: "one-sided", a: crossed.ask, b: b.bid }]);
  });

  it("does not let a gradual move on one side hide a jump on the other", () => {
    const signals = new MonitorAlertSignals([pair]);
    const levels = (bid: number, ask: number) => ({ id: "A", bid: { price: bid, size: 100 }, ask: { price: ask, size: 100 } });
    for (let i = 0; i < 75; i++) {
      const ask = 103 - Math.max(0, i - 59) * .012;
      expect(signals.update(start + i * 10_000, [levels(97, ask), normal[1]]).alerts).toEqual([]);
    }
    const rebound = levels(97.3, 102.82);
    rebound.bid.size = 1000;
    expect(signals.update(start + 741_000, [rebound]).alerts).toMatchObject([{ direction: "sell", evidence: "size" }]);
  });

  it("checks the age and quantity of both books and resets at a new market day", () => {
    const signals = new MonitorAlertSignals([pair]);
    learn(signals);
    expect(signals.update(start + 111_000, [book("A", 99, 0)]).alerts).toEqual([]);
    expect(signals.update(start + 201_000, [book("A", 99)]).alerts).toEqual([]);
    const nextDay = signals.update(start + 86_400_000, normal);
    expect(nextDay).toMatchObject({ changedDay: true, calibrated: 0, alerts: [] });
    expect(signals.update(start + 202_000, normal).alerts).toEqual([]);
  });

  it("uses the converted live C reference and can attribute a sell-side jump to C", () => {
    const signals = new MonitorAlertSignals([{ ...pair, c: "REF", factor: .01 }]);
    for (let i = 0; i < 12; i++) {
      const at = start + i * 10_000;
      signals.update(at, [...normal, ref("REF", 200, at)]);
    }
    expect(signals.update(start + 111_000, [ref("REF", 199, start - 60 * 60_000)]).alerts).toEqual([]);
    expect(signals.update(start + 112_000, [ref("REF", 199, start + 112_000)]).alerts).toEqual([]);
    const resumed = signals.update(start + 115_000, [ref("REF", 199, start + 112_000)]);
    expect(resumed.alerts).toMatchObject([{ direction: "sell", reference: 1.99, driver: "C", large: false }]);
  });

  it("retains the valid last trade of C across book-only updates and respects its expiry", () => {
    const make = () => new MonitorAlertSignals([{ ...pair, c: "REF", factor: .01 }]);
    const current = make(), expired = make();
    for (let i = 0; i < 12; i++) {
      const at = start + i * 10_000;
      current.update(at, [...normal, ref("REF", 200, start)]);
      expired.update(at, [...normal, ref("REF", 200, start - 190_000)]);
    }
    const referenceBook = { ...book("REF", 100), bookOnly: true } as const;
    current.update(start + 111_000, [referenceBook]);
    expired.update(start + 111_000, [referenceBook]);
    const affected = [book("A", 99)];
    expect(current.update(start + 112_000, affected).alerts).toEqual([]);
    expect(current.update(start + 115_000, affected).alerts).toMatchObject([{ reference: 2, direction: "buy" }]);
    expect(expired.update(start + 115_000, affected).alerts).toEqual([]);
  });
});
