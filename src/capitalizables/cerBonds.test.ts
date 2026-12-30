import { describe, expect, it } from "vitest";
import { comparisonDates } from "./calendar";
import { cerBonds, cerFixing, days30360, evaluateCerBond, valueCerBond } from "./cerBonds";
import { summarizeCerHistory } from "./cerHistory";

const session = "2026-11-27";
const now = Date.parse("2026-11-27T20:02:00Z");
const at = Date.parse("2026-11-27T20:01:00Z");
const cer = 869.63668201314;
const settlement = "2026-11-30";
const bond = (ticker: string) => cerBonds.find(item => item.ticker === ticker)!;

describe("Bonos CER", () => {
  it("cuenta hábiles bancarios antes de consultar el índice diario", () => {
    expect(cerFixing("2026-01-05")).toBe("2025-12-18");
    expect(cerFixing(settlement)).toBe("2026-11-13");
    expect(cerFixing("2026-12-21")).toBe("2026-12-03");
    expect(cerFixing("2026-12-22")).toBe("2026-12-04");
    expect(cerFixing("2027-01-04")).toBe("2026-12-17");
    expect(cerFixing("2027-02-01")).toBeUndefined();
  });

  it("mantiene la última comparación confirmada al salir del calendario, con liquidación actual independiente", () => {
    const options = { requireSettlement: true };
    const average = comparisonDates("2027-01-04", "average", undefined, options);
    expect(average.session).toBeUndefined();
    expect(average.period).toMatchObject({ from: "2026-12-17", end: "2026-12-30", days: 14 });
    expect(average.period?.sessions.at(-1)?.settlement).toBe("2027-01-04");
    const historical = comparisonDates("2027-01-04", "session", undefined, options);
    expect(historical.comparison).toBe("2026-12-30");
    expect(historical.period?.sessions[0]?.settlement).toBe("2027-01-04");
  });

  it("suspende la valuación cerca del corte contractual o del pago corrido", () => {
    const d = bond("DICP");
    const index = 882.77654256423;
    for (const date of ["2026-12-30", "2026-12-31", "2027-01-04", "2027-01-05"]) {
      expect(valueCerBond(d, 49775, date, index)).toMatchObject({
        tir: undefined, technical: undefined, issue: "Liquidación próxima al corte de un pago",
      });
    }
    expect(valueCerBond(d, 49775, "2026-12-22", index).tir).toBeCloseTo(12.55, 2);
    expect(valueCerBond(d, 46000, "2027-01-08", index).tir).toBeDefined();
  });

  it("reproduce dos tasas de corte oficiales con base 30/360 y precio por VNO 100", () => {
    expect(days30360(settlement, "2027-05-31")).toBe(180);
    expect(days30360(settlement, "2028-06-30")).toBe(570);
    const tzxy7 = evaluateCerBond(bond("TZXY7"), { value: 128.7, factor: .01, at }, session, now, settlement, cer);
    const tzx28 = evaluateCerBond(bond("TZX28"), { value: 360.6, factor: .01, at }, session, now, settlement, cer);
    expect(tzxy7.tir).toBeCloseTo(4.92317, 4);
    expect(tzx28.tir).toBeCloseTo(12.41046, 4);
    expect(tzxy7.duration).toBeCloseTo(.47654, 4);
  });

  it("usa capital residual, intereses corridos y fecha efectiva del siguiente pago de TX28", () => {
    const tx28 = evaluateCerBond(bond("TX28"), { value: 1430, factor: .01, at }, session, now, settlement, cer);
    expect(tx28.factor).toBe(38.5751);
    expect(tx28.flows.map(flow => flow.interest + flow.principal)).toEqual([10.45, 10.3375, 10.225, 10.1125]);
    expect(tx28.flows[0].date).toBe("2027-05-10");
    expect(tx28.technical).toBeCloseTo((40 + .45 * 21 / 180) * 38.5751);
    expect(tx28.tir).toBeCloseTo(9.262155, 5);
  });

  it("reproduce el cierre de referencia de TX31 y los cinco bonos de canje", () => {
    const when = "2026-12-21";
    const tradeAt = Date.parse("2026-12-21T19:00:00Z");
    const indexed = 882.77654256423;
    const cases = [
      ["TX31", 1454, 13.80], ["DICP", 49775, 12.55], ["DIP0", 49500, 12.77],
      ["PARP", 32200, 12.90], ["PAP0", 32015, 13.00484], ["CUAP", 40200, 11.26],
    ] as const;
    for (const [ticker, price, expected] of cases) {
      const result = evaluateCerBond(bond(ticker), { value: price, factor: .01, at: tradeAt }, when, tradeAt, "2026-12-22", indexed);
      expect(result.tir).toBeCloseTo(expected, 2);
    }
    expect(bond("TX31").flows[2]).toMatchObject({ date: "2027-05-31", scheduledDate: "2027-05-30", principal: 10, interest: 1.25 });
    expect(bond("DICP").flows.reduce((sum, flow) => sum + flow.principal, 0)).toBeCloseTo(126.993670, 6);
    expect(bond("PAP0").flows.at(-1)).toMatchObject({ principal: 5, interest: 0.031 });
    for (const ticker of ["PARP", "PAP0"]) {
      expect(bond(ticker).flows.find(flow => flow.scheduledDate === "2029-03-31")).toMatchObject({ date: "2029-04-03" });
    }
    expect(bond("X29E7").group).toBe("lecer");
    expect(bond("TZXY7").group).toBe("zero");
  });

  it("conserva TIR negativa y omite puntos sin CER, unidad o con operaciones de otra rueda", () => {
    const quote = { value: 140, factor: .01, at };
    expect(evaluateCerBond(bond("TZXY7"), quote, session, now, settlement, cer).tir).toBeLessThan(0);
    expect(evaluateCerBond(bond("TZXY7"), quote, session, now, settlement, undefined).issue).toBe("CER pendiente");
    expect(evaluateCerBond(bond("TZXY7"), { value: 140, at }, session, now, settlement, cer).tir).toBeUndefined();
    expect(evaluateCerBond(bond("TZXY7"), quote, "2026-11-26", now, settlement, cer).price).toBeUndefined();
  });

  it("promedia TIR y duración ya calculadas en cada liquidación y omite días sin CER o cierre", () => {
    const days = ["2026-12-07", "2026-12-17", "2026-12-18"].map(day => Date.parse(day));
    const sessions = [
      { day: days[0], settlement: "2026-12-09", fixing: "2026-11-20" },
      { day: days[1], settlement: "2026-12-18", fixing: "2026-12-02" },
      { day: days[2], settlement: "2026-12-21", fixing: "2026-12-03" },
    ];
    const entry = { factor: .01, points: [{ day: days[0], value: 425.70 }, { day: days[2], value: 426.95 }] };
    const rates = { "2026-11-20": 873.85699375966, "2026-12-03": 882.13642360883 };
    const first = (100 * 4.3608 / 425.70) ** (360 / 201) - 1;
    const last = (100 * 4.4021 / 426.95) ** (360 / 189) - 1;
    const result = summarizeCerHistory(bond("TZX27"), entry, sessions, rates);
    expect(result.samples).toBe(2);
    expect(result.tir).toBeCloseTo((first + last) * 50, 6);
    expect(result.duration).toBeCloseTo((201 / 360 / (1 + first) + 189 / 360 / (1 + last)) / 2);
    expect(summarizeCerHistory(bond("TZX27"), entry, sessions, { "2026-12-03": rates["2026-12-03"] })).toMatchObject({
      samples: 1, price: 426.95, issue: "CER pendiente",
    });
  });
});
