import { describe, expect, it } from "vitest";
import { bonds, initialBonds, bondValue, defaultMepPair, evaluateBond, evaluateMep } from "./bonds";
import { settlementDate } from "./calendar";

const [al30, gd30, ypf, buenosAires] = initialBonds;
const today = "2026-12-01";
const settled = "2026-12-02";
const at = Date.parse(`${today}T15:12:00Z`);
const quote = { value: 60, factor: .01, at };

it("incluye los segmentos completos del corte y especies inequívocas", () => {
  expect(["soberano", "subsoberano", "on"].map(category => bonds.filter(bond => bond.category === category).length))
    .toEqual([17, 22, 21]);
  for (const venue of ["ARS", "USD", "EXT"] as const) {
    const species = bonds.flatMap(bond => bond.species[venue] ? [bond.species[venue]] : []);
    expect(new Set(species).size).toBe(species.length);
  }
  expect(bonds.every(bond => bond.source && bond.flows.length && bond.flows.some(flow => flow.principal > 0) &&
    bond.flows.every((flow, index) => index === 0 || flow.date > bond.flows[index - 1].date) &&
    bond.flows.reduce((total, flow) => total + flow.principal, 0) <= 100 + 1e-8)).toBe(true);
});

it("cubre los calendarios irregulares y amortizaciones verificadas", () => {
  const flows = (id: string) => bonds.find(bond => bond.id === id)!.flows;
  expect(flows("AO29").find(flow => flow.date === "2029-03-28")?.interest).toBeCloseTo(.5, 8);
  expect(flows("AO28").find(flow => flow.date === "2028-03-31")?.interest).toBeCloseTo(32 * 6 / 360, 8);
  expect(flows("AO27").at(-1)).toMatchObject({ date: "2027-10-29", principal: 100 });
  expect(flows("GD35").find(flow => flow.principal > 0)).toMatchObject({ date: "2031-01-09", principal: 10, interest: 2.5 });
  expect(flows("CO24D")).toEqual([{ date: "2027-06-01", principal: 25, interest: .87375 }]);
  expect(flows("PAY0").at(-1)).toEqual({ date: "2038-12-31", principal: 5, interest: .065625 });
  expect(flows("PAY0")).toEqual(flows("PAY5"));
  expect(flows("IRCPO").filter(flow => flow.principal).map(flow => [flow.date, flow.principal]))
    .toEqual([["2033-03-31", 33], ["2034-03-31", 33], ["2035-03-31", 34]]);
});

it("calcula el MEP con precios normalizados de la misma rueda", () => {
  const quotes = { "AL30/ARS": { value: 900, factor: 1, at }, "AL30D/USD": quote };
  expect(evaluateMep(defaultMepPair, quotes, today, at)).toEqual({ rate: 1500, arsAt: at, usdAt: at });
  for (const leg of [{ ...quote, at: at - 86400000 }, { ...quote, factor: undefined }, { ...quote, at: at + 1 }]) {
    expect(evaluateMep(defaultMepPair, { ...quotes, "AL30D/USD": leg }, today, at)).toBeUndefined();
  }
});

describe("flujos contractuales USD por VNO 100", () => {
  it("liquida el residual del AL30 y GD30 y aplica el nuevo cupón a partir del período que inicia en julio de 2027", () => {
    expect(al30.flows).toEqual(gd30.flows);
    const { flows } = evaluateBond(al30, "USD", quote, today, at, settled);
    expect(flows.map(flow => flow.principal)).toEqual(Array(8).fill(8));
    expect(flows[0]).toEqual({ date: "2027-01-09", principal: 8, interest: .24 });
    expect(flows[1].interest).toBeCloseTo(.21, 12);
    expect(flows[2].interest).toBeCloseTo(.42, 12);
    expect(flows.at(-1)?.interest).toBeCloseTo(.07, 12);
  });

  it("amortiza la Clase XVIII de YPF en cuatro septiembres y calcula la renta sobre el saldo de apertura", () => {
    expect(ypf.flows.filter(flow => flow.principal).map(flow => [flow.date, flow.principal]))
      .toEqual([2030, 2031, 2032, 2033].map(year => [`${year}-09-30`, 25]));
    expect(ypf.flows[0].interest).toBeCloseTo(3.5);
    expect(ypf.flows.at(-1)?.interest).toBeCloseTo(.875);
  });

  it("reproduce las amortizaciones variables y el cupón de Buenos Aires", () => {
    expect(buenosAires.flows.length).toBe(24);
    expect(buenosAires.flows.map(flow => flow.principal)).toEqual(
      [2.90, 3.28, 3.47, 3.79, 3.08, 3.59, 3.77, 3.94, 4.20, 4.40, 4.67, 4.83].flatMap(amount => [amount, amount]),
    );
    expect(buenosAires.flows.reduce((sum, flow) => sum + flow.principal, 0)).toBeCloseTo(91.84, 12);
    expect(buenosAires.flows[2].interest).toBeCloseTo(2.850075, 9);
    expect(buenosAires.flows.at(-1)?.interest).toBeCloseTo(4.83 * .06625 / 2, 12);
  });
});

describe("valuación por especie", () => {
  it("descuenta cada flujo con TIR efectiva anual y conserva las tasas negativas", () => {
    expect(bondValue([{ date: "2027-12-02", principal: 100, interest: 0 }], settled, 110)?.tir).toBeCloseTo(-9.09090909, 7);
    const val = evaluateBond(al30, "USD", quote, today, at, settled);
    expect(val.tir).toBeCloseTo(5.331985999, 7);
    expect(val.duration).toBeCloseTo(1.777581768, 7);
  });

  it("solo convierte el precio ARS con MEP indicado y mantiene el flujo USD", () => {
    const ars = { value: 90_000, factor: .01, at };
    const unconverted = evaluateBond(al30, "ARS", ars, today, at, settled);
    const converted = evaluateBond(al30, "ARS", ars, today, at, settled, 1_500);
    const direct = evaluateBond(al30, "USD", quote, today, at, settled);
    expect(unconverted).toMatchObject({ ticker: "AL30", price: 90_000, tir: undefined });
    expect(converted).toMatchObject({ price: 90_000, priceInUsd: 60, tir: direct.tir, flows: direct.flows });
    expect(evaluateBond(al30, "EXT", quote, today, at, settled).ticker).toBe("AL30C");
  });

  it("retiene el flujo ante falta de precio, escala, sesión válida o liquidación", () => {
    for (const val of [
      evaluateBond(al30, "USD", undefined, today, at, settled),
      evaluateBond(al30, "USD", { ...quote, factor: undefined }, today, at, settled),
      evaluateBond(al30, "USD", { ...quote, at: at - 86400000 }, today, at, settled),
      evaluateBond(al30, "USD", quote, today, at, undefined),
    ]) {
      expect(val.flows).toHaveLength(8);
      expect(val.tir).toBeUndefined();
      expect(val.issue).toBeTruthy();
    }
  });

  it("detiene la TIR al corte de cupón y valúa el residual después", () => {
    const day = "2026-07-08", trade = Date.parse(`${day}T16:00:00Z`);
    expect(settlementDate(day)).toBe("2026-07-13");
    const ambiguous = evaluateBond(al30, "USD", { ...quote, at: trade }, day, trade, day);
    expect(ambiguous.issue).toMatch(/corte/);
    const after = evaluateBond(al30, "USD", { ...quote, at: trade }, day, trade, "2026-07-14");
    expect(after.flows[0].date).toBe("2026-07-09");
    expect(after.tir).toBeDefined();
    expect(after.tir).toBeCloseTo(bondValue(after.flows.slice(1), "2026-07-14", 60)!.tir, 10);
  });
});
