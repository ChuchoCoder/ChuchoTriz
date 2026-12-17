import { expect, it } from "vitest";
import { closeDates, dollarReferenceSeries, futureRate, futureRow, parseDollarReferences, parseOfficialDollar, sessionDates, type DollarFuture } from "./dollarFutures";

it("reproduce la TNA ACT/365 del ejemplo usando el spot y los días informados", () => {
  expect(futureRate(1639, 1618, 27)).toBeCloseTo(17.55, 2);
  expect(futureRate(1673, 1618, 57)).toBeCloseTo(21.77, 2);
  expect(futureRate(1550, 1618, 27)).toBeLessThan(0);
  expect(futureRate(1639, undefined, 27)).toBeUndefined();
  expect(futureRate(1639, 1618, 0)).toBeUndefined();
});

it("usa únicamente la fuente elegida y permite ajustar fechas individuales", () => {
  const input = parseDollarReferences("02/12/2026\t1.617,5855\n2026-12-03;1618.50");
  const day = Date.parse("2026-12-01");
  const market = [{ day, value: 1615 }, { day: Date.parse("2026-12-02"), value: 1616 }];
  const rates = dollarReferenceSeries("matriz", market, day, {}, input);
  expect(rates.get(day)).toEqual({ value: 1615, source: "matriz" });
  expect(rates.has(Date.parse("2026-11-30"))).toBe(false);
  expect(dollarReferenceSeries("bcra", market, day, {}, input).get(day)).toEqual({ value: 1619.2463, source: "bcra" });
  expect(rates.get(Date.parse("2026-12-02"))).toEqual({ value: 1617.5855, source: "manual" });
  expect(rates.get(Date.parse("2026-12-03"))).toEqual({ value: 1618.5, source: "manual" });
  expect(() => parseDollarReferences("2026-02-30;1600")).toThrow(/fila 1/);
  expect(() => parseDollarReferences("2026-12-02;1.619")).toThrow(/separador de miles/);
  expect(() => parseDollarReferences("2026-12-02;1600\n2026-12-02;1601")).toThrow(/fila 2/);
});

it("usa el spot para el último cierre sin A 3500 y lo reemplaza cuando se importa esa rueda", () => {
  const latest = Date.parse("2026-12-03");
  const market = [{ day: latest, value: 1615 }, { day: latest - 86400000, value: 1613 }, { day: Date.parse("2026-11-29"), value: 1612 }];
  const rates = dollarReferenceSeries("auto", market, latest, {}, {});
  expect(rates.get(latest)).toEqual({ value: 1615, source: "matriz" });
  expect(rates.get(latest - 86400000)).toEqual({ value: 1617.5855, source: "bcra" });
  expect(rates.has(Date.parse("2026-11-29"))).toBe(false);
  const official = parseOfficialDollar('{"status":200,"results":[{"idVariable":5,"detalle":[{"fecha":"2026-12-03","valor":1618}]}]}');
  expect(dollarReferenceSeries("auto", market, latest, official, {}).get(latest)).toEqual({ value: 1618, source: "bcra" });
  expect(dollarReferenceSeries("auto", market, latest, official, { "2026-12-03": 1621 }).get(latest)).toEqual({ value: 1621, source: "manual" });
  expect(() => parseOfficialDollar('{"status":200,"results":[{"idVariable":1,"detalle":[{"fecha":"2026-12-03","valor":1618}]}]}')).toThrow(/A 3500/);
});

it("calcula cada rueda con su propio spot y sus días al vencimiento", () => {
  const current = Date.parse("2026-12-02"), previous = Date.parse("2026-12-01"), missing = Date.parse("2026-11-30");
  const contract: DollarFuture = { ticker: "DLR/DIC26", maturity: "2026-12-30", points: [
    { day: current, value: 1640 }, { day: previous, value: 1642.5 }, { day: missing, value: 1643 },
  ] };
  const spot = dollarReferenceSeries("auto", [{ day: current, value: 1615 }], current, {}, { "2026-12-02": 1617.5855 });
  const row = futureRow(contract, current, spot, [previous, missing]);
  expect(row).toMatchObject({ days: 28, price: 1640, samples: 2, mixedSources: true, rate: futureRate(1640, 1617.5855, 28) });
  const bcra = dollarReferenceSeries("bcra", [], current, {}, {});
  expect(futureRow(contract, current, bcra, [previous])).toMatchObject({ mixedSources: false, prior: futureRate(1642.5, 1619.2463, 29) });
  const lastPriceOnly = { ...contract, points: [...contract.points, { day: Date.parse("2026-12-03"), value: 1639 }] };
  expect(sessionDates(closeDates([lastPriceOnly]), spot)).toEqual({ latest: current, latestClose: Date.parse("2026-12-03"), available: [missing, previous, current] });
});
