import { expect, it } from "vitest";
import { closeDates, dollarReferenceSeries, futureRate, futureRow, futureValuation, lastContractClose, parseDollarReferences, parseOfficialDollar, sessionDates, type DollarFuture } from "./dollarFutures";
import { curveSession, sameSessionPrices, sessionPrice } from "./curveSession";

it("detecta un cambio de instrumento entre dos capturas de solo cierres", () => {
  const capturedAt = Date.parse("2026-12-30T20:01:00Z");
  const before = { capturedAt, prices: { TZX27: { close: 430 } } };
  const after = { capturedAt, prices: { TZXA7: { close: 133 } } };
  expect(sameSessionPrices(before, after)).toBe(false);
  expect(sameSessionPrices(before, { ...before, capturedAt: capturedAt + 100 })).toBe(true);
});

it("aplica horarios argentinos por mercado y vuelve al cierre aunque el último de hoy siga disponible", () => {
  const stamp = (value: string) => Date.parse(value + "-03:00");
  const first = stamp("2026-12-30T10:15");
  expect(curveSession("futures", first).phase).toBe("open");
  expect(curveSession("inflation", first).phase).toBe("before");
  expect(curveSession("futures", stamp("2026-12-24T14:00")).phase).toBe("closed");
  expect(curveSession("inflation", stamp("2026-12-24T15:00")).phase).toBe("after");
  expect(curveSession("futures", stamp("2026-12-31T12:00")).phase).toBe("closed");
  expect(curveSession("inflation", stamp("2027-01-04T12:00")).phase).toBe("open");
  expect(curveSession("inflation", stamp("2027-02-08T12:00")).phase).toBe("closed");
  const trade = { value: 1630, at: first, factor: 1 };
  expect(sessionPrice(trade, curveSession("futures", first), first)).toMatchObject({ value: 1630, at: first });
  expect(sessionPrice(trade, curveSession("futures", first), first, .01)).toBeUndefined();
  const end = stamp("2026-12-30T15:00");
  expect(sessionPrice(trade, curveSession("futures", end), end)).toBeUndefined();
  expect(sessionPrice({ ...trade, close: 1632 }, curveSession("futures", end), end)).toEqual({ value: 1632, at: undefined });
  expect(sessionPrice({ close: 1632 }, curveSession("futures", end), end)).toEqual({ value: 1632, at: undefined });
});

it("respalda cada futuro con su cierre y referencia compatibles", () => {
  const yesterday = Date.parse("2026-12-28"), today = Date.parse("2026-12-29");
  const contract: DollarFuture = { ticker: "DLR/ENE27", maturity: "2027-01-29", points: [{ day: yesterday, value: 1650 }] };
  const spot = new Map(dollarReferenceSeries("auto", [{ day: yesterday, value: 1620 }], new Set([yesterday]), {}, {}));
  const last = { value: 1670, at: Date.parse("2026-12-29T16:00:00Z") };
  expect(futureValuation(contract, yesterday, today, spot, [], last)).toMatchObject({
    day: yesterday, price: 1650, days: 32, rate: futureRate(1650, 1620, 32),
  });
  const reference = { value: 1630, source: "matriz" as const };
  spot.set(today, reference);
  expect(futureValuation(contract, today, today, spot, [], last)).toMatchObject({
    day: today, price: 1670, days: 31, rate: futureRate(1670, 1630, 31), at: last.at,
  });
});

it("usa DLR/SPOT provisorio para el último cierre de cada contrato", () => {
  const first = Date.parse("2026-12-28"), second = Date.parse("2026-12-29");
  const earlier = { ticker: "DLR/ENE27", maturity: "2027-01-29", points: [{ day: first, value: 1650 }] };
  const later = { ticker: "DLR/FEB27", maturity: "2027-02-26", points: [{ day: second, value: 1680 }] };
  const provisionalDays = new Set([lastContractClose(earlier)!, lastContractClose(later)!]);
  const spot = dollarReferenceSeries("auto", [{ day: first, value: 1620 }, { day: second, value: 1625 }], provisionalDays, {}, {});
  const laterRef = futureValuation(later, second, second, spot, []);
  const earlierRef = futureValuation(earlier, second, second, spot, []);
  expect(laterRef).toMatchObject({ day: second, reference: { source: "matriz", value: 1625 } });
  expect(earlierRef).toMatchObject({ day: first, reference: { source: "matriz", value: 1620 } });
});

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
  const rates = dollarReferenceSeries("matriz", market, new Set([day]), {}, input);
  expect(rates.get(day)).toEqual({ value: 1615, source: "matriz" });
  expect(rates.has(Date.parse("2026-11-30"))).toBe(false);
  expect(dollarReferenceSeries("bcra", market, new Set([day]), {}, input).get(day)).toEqual({ value: 1619.2463, source: "bcra" });
  expect(rates.get(Date.parse("2026-12-02"))).toEqual({ value: 1617.5855, source: "manual" });
  expect(rates.get(Date.parse("2026-12-03"))).toEqual({ value: 1618.5, source: "manual" });
  expect(() => parseDollarReferences("2026-02-30;1600")).toThrow(/fila 1/);
  expect(() => parseDollarReferences("2026-12-02;1.619")).toThrow(/separador de miles/);
  expect(() => parseDollarReferences("2026-12-02;1600\n2026-12-02;1601")).toThrow(/fila 2/);
});

it("usa el spot para el último cierre sin A 3500 y lo reemplaza cuando se importa esa rueda", () => {
  const latest = Date.parse("2026-12-03");
  const market = [{ day: latest, value: 1615 }, { day: latest - 86400000, value: 1613 }, { day: Date.parse("2026-11-29"), value: 1612 }];
  const rates = dollarReferenceSeries("auto", market, new Set([latest]), {}, {});
  expect(rates.get(latest)).toEqual({ value: 1615, source: "matriz" });
  expect(rates.get(latest - 86400000)).toEqual({ value: 1617.5855, source: "bcra" });
  expect(rates.has(Date.parse("2026-11-29"))).toBe(false);
  const official = parseOfficialDollar('{"status":200,"results":[{"idVariable":5,"detalle":[{"fecha":"2026-12-03","valor":1618}]}]}');
  expect(dollarReferenceSeries("auto", market, new Set([latest]), official, {}).get(latest)).toEqual({ value: 1618, source: "bcra" });
  expect(dollarReferenceSeries("auto", market, new Set([latest]), official, { "2026-12-03": 1621 }).get(latest)).toEqual({ value: 1621, source: "manual" });
  expect(() => parseOfficialDollar('{"status":200,"results":[{"idVariable":1,"detalle":[{"fecha":"2026-12-03","valor":1618}]}]}')).toThrow(/A 3500/);
});

it("calcula cada rueda con su propio spot y sus días al vencimiento", () => {
  const current = Date.parse("2026-12-02"), previous = Date.parse("2026-12-01"), missing = Date.parse("2026-11-30");
  const contract: DollarFuture = { ticker: "DLR/DIC26", maturity: "2026-12-30", points: [
    { day: current, value: 1640 }, { day: previous, value: 1642.5 }, { day: missing, value: 1643 },
  ] };
  const spot = dollarReferenceSeries("auto", [{ day: current, value: 1615 }], new Set([current]), {}, { "2026-12-02": 1617.5855 });
  const row = futureRow(contract, current, spot, [previous, missing]);
  expect(row).toMatchObject({ days: 28, price: 1640, samples: 2, mixedSources: true, rate: futureRate(1640, 1617.5855, 28) });
  const bcra = dollarReferenceSeries("bcra", [], new Set([current]), {}, {});
  expect(futureRow(contract, current, bcra, [previous])).toMatchObject({ mixedSources: false, prior: futureRate(1642.5, 1619.2463, 29) });
  const lastPriceOnly = { ...contract, points: [...contract.points, { day: Date.parse("2026-12-03"), value: 1639 }] };
  expect(sessionDates(closeDates([lastPriceOnly]), spot)).toEqual({ latest: current, latestClose: Date.parse("2026-12-03"), available: [missing, previous, current] });
});
