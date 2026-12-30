import { describe, expect, it, vi } from "vitest";
import { plotGeometry } from "./RatioHistory";
import { currentDailyPoint, dailyRatioPoints, dayMilliseconds, formatRatioDeviation, historicalBands, marketDay, mergeDailyHistory, monitorBandRange, monitorCloseBand, monthRange, movingMonitorBands, ratioDeviation, readMovingLookback, spotSignalCloses, type DailyPoint } from "./dailyRatioHistory";
import type { RatioInstrument, RatioPair } from "./model";
import { parseOfficialDollar, readDollarRate, readOfficialDollarDay, spotId } from "./officialDollar";

const date = (day: number) => Date.UTC(2026, 0, day);
const range = { from: date(2), to: date(6) };
const row = (day: number, value: number) => ({ day: date(day), value });

describe("histórico diario de Ratios", () => {
  it("respeta las ruedas argentinas y los meses calendario", () => {
    expect(marketDay(Date.parse("2026-06-01T01:30:00Z"))).toBe(Date.parse("2026-05-31"));
    expect(marketDay(Date.parse("2026-06-01T03:00:00Z"))).toBe(Date.parse("2026-06-01"));
    expect(monthRange(Date.parse("2026-05-31"), 3)).toEqual({ from: Date.parse("2026-02-28"), to: Date.parse("2026-05-31") });
    expect(monthRange(Date.parse("2024-05-31"), 3).from).toBe(Date.parse("2024-02-29"));
  });

  it("usa las cotizaciones de la rueda argentina con el factor de C y descarta cotizaciones anteriores o inválidas", () => {
    const instrument = (id: string): RatioInstrument => ({ id, symbol: id, market: "bm", currency: "ARS", settlement: "2" });
    const pair: RatioPair = { id: "pair", a: instrument("a"), b: instrument("b"), c: { ...instrument("c"), priceFactor: .01 }, format: "percent" };
    const tradedAt = Date.parse("2026-01-06T16:00:00Z");
    const quotes = { a: { last: 120, tradedAt }, b: { last: 30, tradedAt }, c: { last: 200, tradedAt } };
    expect(currentDailyPoint(pair, date(6), quotes)).toEqual({ ...row(6, 100), priceA: 120, priceB: 30, priceC: 200 });
    expect(currentDailyPoint(pair, date(6), quotes, true)).toEqual({ ...row(6, -87.5), priceA: 120, priceB: 30, priceC: 200 });
    expect(currentDailyPoint(pair, date(6), { ...quotes, c: { ...quotes.c, tradedAt: Date.parse("2026-01-06T02:59:59Z") } })).toBeUndefined();
    expect(currentDailyPoint(pair, date(6), { ...quotes, c: { ...quotes.c, issue: "Mercado desconectado" } })).toBeUndefined();
    expect(currentDailyPoint(pair, date(7), quotes)).toBeUndefined();
  });

  it("alinea A/B/C por rueda, mantiene faltantes y aplica el factor de precio y formato de la fila", () => {
    const history = {
      a: { points: [row(3, 115), row(2, 120), row(5, 150), row(6, 180)] },
      b: { points: [row(6, 0), row(2, 30), row(5, 50), row(4, 50)] },
      c: { points: [row(2, 200), row(3, 150), row(6, 200)] },
    };
    const series = dailyRatioPoints({ a: "a", b: "b", c: "c", priceFactor: .01, format: "percent" }, history);
    const prices = { priceA: 120, priceB: 30, priceC: 200 };
    expect(series).toEqual([{ ...row(2, 100), ...prices }, ...[3, 4, 5, 6].map(day => ({ day: date(day), value: undefined }))]);
    expect(dailyRatioPoints({ a: "a", b: "b", c: "c", priceFactor: .01, reverse: true }, history)[0]).toEqual({ ...row(2, 0.125), ...prices });
  });

  it("prioriza A 3500, admite spot fechado sólo en la última rueda y no completa patas faltantes", () => {
    const days = [1, 2, 3, 4, 5].map(day => Date.UTC(2027, 1, day));
    const series = (values: (number | null)[]) => ({ points: values.flatMap((value, i) => value === null ? [] : [{ day: days[i], value }]) });
    const pair = { a: "a", b: "b", c: spotId, format: "percent" as const };
    const history = { a: series([1500, 1500, 1500, 1500, 1500]), b: series([1, 1, null, 1, 1]),
      [spotId]: series([800, 800, null, null, 1000]) };
    const imported = { "2027-02-01": 1000, "2027-02-03": 1000, "2027-02-04": 1250 };
    const points = dailyRatioPoints(pair, history, imported);
    expect(points.map(p => p.source)).toEqual(["bcra", undefined, undefined, "bcra", "spot"]);
    expect(points.map(p => p.value)).toEqual([50, undefined, undefined, 19.999999999999996, 50]);
    const withOfficial = dailyRatioPoints(pair, history, { ...imported, "2027-02-05": 1250 });
    expect(withOfficial.at(-1)).toMatchObject({ source: "bcra", priceC: 1250 });
    const next = Date.UTC(2027, 1, 6);
    const following = { a: { points: [{ day: next, value: 1500 }] }, b: { points: [{ day: next, value: 1 }] } };
    const combined = dailyRatioPoints(pair, mergeDailyHistory(history, following), { ...imported, "2027-02-06": 1250 });
    expect(combined.find(point => point.day === days[4])?.value).toBeUndefined();
    expect(combined.at(-1)).toMatchObject({ day: next, source: "bcra", priceC: 1250 });
    const chart = historicalBands(points, { from: days[0], to: days[4] }, "static");
    expect(chart[0].band?.mean).toBeCloseTo(40);
    expect(plotGeometry(chart, 320, 128, true).actual.match(/M/g)).toHaveLength(2);
  });

  it("admite únicamente JSON de A 3500 con fechas válidas, valores positivos y fechas únicas", () => {
    const payload = (idVariable: number, detalle: unknown[]) => JSON.stringify({ status: 200, results: [{ idVariable, detalle }] });
    const row = { fecha: "2026-12-03", valor: 1618 };
    expect(parseOfficialDollar(payload(5, [row]))).toEqual({ "2026-12-03": 1618 });
    for (const invalid of [payload(4, [row]), payload(5, [row, row]), payload(5, [{ ...row, fecha: "2026-02-30" }]),
      payload(5, [{ ...row, valor: 0 }])]) expect(() => parseOfficialDollar(invalid)).toThrow(/A 3500/);
  });

  it("conserva los cierres de la búsqueda disponible cuando falla parte del rango móvil", async () => {
    const recent = { a: { points: [row(3, 103)], issue: "Cierres parciales" } };
    const earlier = { a: { points: [row(1, 101), row(2, 102)] } };
    const available = await readMovingLookback(async () => recent, async () => earlier, () => false, () => true);
    expect(available.history?.a).toEqual({ points: [...earlier.a.points, ...recent.a.points], issue: recent.a.issue });
    const unavailable = async () => { throw new Error("Sin respuesta"); };
    await expect(readMovingLookback(async () => recent, unavailable, () => false, () => true))
      .resolves.toMatchObject({ history: recent, error: expect.any(String) });
    await expect(readMovingLookback(unavailable, async () => earlier, () => false, () => true))
      .resolves.toMatchObject({ history: earlier, error: expect.any(String) });
  });

  it("lee sólo el A 3500 exacto de la rueda y valida el formato del ingreso manual", async () => {
    const date = "2026-12-03";
    const ratio = `Ratios:OfficialDollar:${date}`, curve = `DollarFutures:BCRA:${date}`;
    const cache = "Ratios:A3500:Cache";
    const bundled = { "Ratios:OfficialDollar:2026-12-02": 1617 };
    const automatic = { rates: { [date]: 1618.7, "2026-12-04": -1 } };
    const get = vi.fn(async () => ({ [ratio]: 1618.8, [curve]: 1618.9, [cache]: automatic, ...bundled }));
    vi.stubGlobal("chrome", { storage: { local: { get } } });
    try {
      expect(await readOfficialDollarDay(date)).toBe(1618.8);
      expect(get).toHaveBeenLastCalledWith([ratio, curve, cache]);
      get.mockResolvedValueOnce({ [ratio]: -1, [curve]: 1618.9, [cache]: automatic, ...bundled });
      expect(await readOfficialDollarDay(date)).toBe(1618.9);
      get.mockResolvedValueOnce({ [ratio]: -1, [curve]: -1, [cache]: automatic, ...bundled });
      expect(await readOfficialDollarDay(date)).toBe(1618.7);
      expect(await readOfficialDollarDay("2026-12-02")).toBe(1617);
      expect(await readOfficialDollarDay("2026-12-04")).toBeUndefined();
      expect(await readOfficialDollarDay("2026-02-30")).toBeUndefined();
      expect(readDollarRate("1.600")).toBeUndefined();
      expect(readDollarRate("1.600,25")).toBe(1600.25);
      expect(readDollarRate("1600,25")).toBe(1600.25);
    } finally { vi.unstubAllGlobals(); }
  });

  it("conserva el hueco si faltan ambos cierres y usa spot en la última rueda con A y B", () => {
    const first = Date.UTC(2027, 1, 1), gap = first + dayMilliseconds, paired = gap + dayMilliseconds;
    const invalid = paired + dayMilliseconds, last = invalid + dayMilliseconds;
    const points = dailyRatioPoints({ a: "a", b: "b", c: spotId, format: "percent" }, {
      a: { points: [{ day: first, value: 1500 }, { day: paired, value: 1500 }, { day: invalid, value: 0 }, { day: last, value: 1500 }] },
      b: { points: [{ day: first, value: 1 }, { day: paired, value: 1 }, { day: invalid, value: 1 }] },
    }, { "2027-02-01": 1000, "2027-02-02": 1000, "2027-02-04": 1000 }, { day: paired, value: 1000 });
    expect(points.map(p => [p.day, p.source, p.value])).toEqual([
      [first, "bcra", 50], [gap, undefined, undefined], [paired, "spot", 50], [invalid, undefined, undefined], [last, undefined, undefined],
    ]);
    expect(plotGeometry(historicalBands(points, { from: first, to: last }, "static"), 320, 128, true).actual.match(/M/g)).toHaveLength(2);
  });

  it("conserva los precios corregidos y los huecos de la muestra spot al incorporar el A 3500", () => {
    const [first, gap, last, missing] = [1, 2, 3, 4].map(day => Date.UTC(2040, 1, day));
    const pair = { a: "a", b: "b", c: spotId, format: "percent" as const };
    const stale = { a: { points: [first, last, missing].map(day => ({ day, value: 1000 })) },
      b: { points: [first, last, missing].map(day => ({ day, value: 1 })) } };
    const sample = [{ day: first, priceA: 1500, priceB: 1 }, { day: last, priceA: 1300, priceB: 1 },
      { day: missing, priceA: 1200 }];
    const official = Object.fromEntries([first, gap, last, missing].map(day => [new Date(day).toISOString().slice(0, 10), 1000]));
    const result = spotSignalCloses(pair, stale, sample, first, official).visible;
    expect(result.map(point => point.day)).toEqual([first, gap, last, missing]);
    expect(result[0]).toMatchObject({ priceA: 1500, value: 50, source: "bcra" });
    expect(result[1].value).toBeUndefined();
    expect(result[3].value).toBeUndefined();
  });

  it("calcula la media y el desvío poblacional sólo con cierres del rango visible", () => {
    const points = [row(1, 100), row(2, 1), row(3, 3), { day: date(4) }, row(6, 5), row(7, 200)];
    const result = historicalBands(points, range, "static");
    expect(result.map(point => point.band?.mean)).toEqual([3, 3, 3, 3]);
    expect(result[2]).toMatchObject({ day: date(4), band: { mean: 3, sigma: Math.sqrt(8 / 3) } });
    expect(result[2].value).toBeUndefined();
    expect(historicalBands(points, { from: date(2), to: date(2) }, "static")[0].band).toBeUndefined();
  });

  it("omite las fechas sin ningún cierre publicado", () => {
    const bars = [row(2, 15), row(6, 30)];
    expect(dailyRatioPoints({ a: "a", b: "b" }, { a: { points: bars }, b: { points: bars } })).toEqual([
      { ...row(2, 1), priceA: 15, priceB: 15 },
      { ...row(6, 1), priceA: 30, priceB: 30 },
    ]);
  });

  it("dibuja a la misma distancia el viernes, el lunes y la siguiente rueda", () => {
    const points = [row(2, 1), row(5, 3), row(6, 2)].map(point => ({ ...point, band: undefined }));
    const plot = plotGeometry(points, 320, 128, false);
    expect(plot.x(1) - plot.x(0)).toBe(plot.x(2) - plot.x(1));
    expect(plot.actual).toBe(`M${plot.x(0)},${plot.y(1)}L${plot.x(1)},${plot.y(3)}L${plot.x(2)},${plot.y(2)}`);
    expect(plot.ticks.map(index => points[index].day)).toEqual([date(2), date(5), date(6)]);
  });

  it.each([
    { mean: 1645.21, sigma: 11.31, percent: false, labels: ["+2σ 1.668", "+1σ 1.657", "Media 1.645", "−1σ 1.634", "−2σ 1.623"] },
    { mean: 42.62, sigma: 0.29, percent: false, labels: ["+2σ 43,2", "+1σ 42,9", "Media 42,6", "−1σ 42,3", "−2σ 42"] },
    { mean: 2.13, sigma: 0.017, percent: true, labels: ["+2σ 2,16%", "+1σ 2,15%", "Media 2,13%", "−1σ 2,11%", "−2σ 2,1%"] },
    { mean: -10, sigma: 0.13, percent: true, labels: ["+2σ -9,74%", "+1σ -9,87%", "Media -10%", "−1σ -10,1%", "−2σ -10,3%"] },
    { mean: -100, sigma: 0.21, percent: false, labels: ["+2σ -99,6", "+1σ -99,8", "Media -100", "−1σ -100", "−2σ -100"] },
  ])("ajusta la precisión de las etiquetas con media $mean", ({ mean, sigma, percent, labels }) => {
    const point = { ...row(2, mean), band: { mean, sigma } };
    const plot = plotGeometry([point], 320, 128, percent);
    expect(plot.bandLabels.map(band => band.label)).toEqual(labels);
  });

  it("mantiene las posiciones de las bandas cuando sus etiquetas redondean al mismo valor", () => {
    const point = { ...row(2, 1.0000001), band: { mean: 1.0000001, sigma: 0.00000001 } };
    const plot = plotGeometry([point], 320, 128, false);
    expect(plot.bandLabels.map(band => band.label)).toEqual(["+2σ 1", "+1σ 1", "Media 1", "−1σ 1", "−2σ 1"]);
    expect(new Set(plot.bandLabels.map(band => band.labelY)).size).toBe(5);
    expect(new Set(plot.bands.map(band => band.path)).size).toBe(4);
  });

  it("usa los 20 cierres válidos previos en modo móvil, incluidos los anteriores al rango", () => {
    const days: DailyPoint[] = Array.from({ length: 23 }, (_, i) => ({ day: date(i + 1), value: i === 5 ? undefined : i }));
    const result = historicalBands(days, { from: date(21), to: date(23) }, "moving");
    expect(result[0].band).toBeUndefined();
    expect(result[1].band?.mean).toBeCloseTo(10.25);
    expect(result[2].band?.mean).toBeCloseTo(11.30);
    expect(result[2].day - result[1].day).toBe(dayMilliseconds);
  });

  it("usa meses completos para las estáticas y desplaza la ventana móvil sin incluir hoy", () => {
    const today = Date.UTC(2024, 2, 31);
    expect(monitorBandRange(today, { mode: "static", months: 1 })).toEqual({ from: Date.UTC(2024, 1, 1), to: Date.UTC(2024, 1, 29) });
    expect(monitorBandRange(today, { mode: "static", months: 3 })).toEqual({ from: Date.UTC(2023, 11, 1), to: Date.UTC(2024, 1, 29) });
    expect(monitorBandRange(today, { mode: "moving", months: 1 })).toEqual({ from: Date.UTC(2024, 1, 29), to: Date.UTC(2024, 2, 30) });
    expect(monitorBandRange(today, { mode: "moving", months: 3 })).toEqual({ from: Date.UTC(2023, 11, 31), to: Date.UTC(2024, 2, 30) });
  });

  it("usa todos los cierres coincidentes del rango e ignora los huecos y valores fuera de él", () => {
    const points = [row(1, 99), row(2, 10), { day: date(3) }, row(4, 14), row(5, 99), row(6, 99)];
    const range = { from: date(2), to: date(4) };
    expect(monitorCloseBand(points, range, date(6), true)).toEqual({
      mean: 12, sigma: 2, range: { from: range.from, to: date(6) }, closes: [points[1], points[3]], observed: points.slice(1, 4),
    });
    expect(monitorCloseBand(points.slice(0, 3), range, date(6))).toBeUndefined();
    expect(monitorCloseBand(points.map(point => ({ ...point, value: 0.1 })), range, date(6))).toBeUndefined();
  });

  it("desplaza el mes de la señal por rueda y excluye el cierre de la rueda evaluada", () => {
    const previous = [
      { day: Date.UTC(2024, 0, 28), value: 99 },
      { day: Date.UTC(2024, 0, 29), value: 10 },
      { day: Date.UTC(2024, 1, 28), value: 14 },
    ];
    const points = [
      { day: Date.UTC(2024, 1, 29), value: 18 },
      { day: Date.UTC(2024, 2, 1), value: 22 },
      { day: Date.UTC(2024, 2, 30) },
      { day: Date.UTC(2024, 2, 31), value: 26 },
    ];
    expect(movingMonitorBands(previous, points, 1).map(point => point.band)).toEqual([
      { mean: 12, sigma: 2 }, { mean: 16, sigma: 2 }, { mean: 20, sigma: 2 }, { mean: 20, sigma: 2 },
    ]);
  });

  it("clasifica los dos umbrales estrictos en ambas direcciones y omite el desvío indefinido", () => {
    const band = { mean: 100, sigma: 4 };
    expect(ratioDeviation(105, band)).toEqual({ z: 1.25, level: 1 });
    expect(ratioDeviation(92, band)).toEqual({ z: -2, level: 1 });
    expect(ratioDeviation(109, band)).toEqual({ z: 2.25, level: 2 });
    expect(ratioDeviation(91, band)).toEqual({ z: -2.25, level: 2 });
    expect(ratioDeviation(100, band)).toEqual({ z: 0, level: 0 });
    expect(ratioDeviation(101, band)).toEqual({ z: 0.25, level: 0 });
    expect(ratioDeviation(104, band)).toEqual({ z: 1, level: 0 });
    expect(ratioDeviation(96, band)).toEqual({ z: -1, level: 0 });
    expect(ratioDeviation(undefined, band)).toBeUndefined();
    expect(ratioDeviation(109, { ...band, sigma: 0 })).toBeUndefined();
    expect(ratioDeviation(1.01, { mean: 1, sigma: Number.EPSILON })).toBeUndefined();
    expect(ratioDeviation(1.01, { mean: 1, sigma: 1e-8 })?.level).toBe(2);
  });

  it("conserva el desvío real para la escala y el orden aun con muy poca dispersión", () => {
    const band = { mean: 1, sigma: 6 * Number.EPSILON };
    for (const sign of [1, -1]) {
      const inside = ratioDeviation(1 + sign * 4 * Number.EPSILON, band)!;
      expect(inside).toEqual({ z: sign * 2 / 3, level: 0 });
      expect(Math.abs(inside.z)).toBeLessThan(0.9);
      expect(ratioDeviation(1 + sign * 13 * Number.EPSILON, band)).toEqual({ z: sign * 13 / 6, level: 1 });
    }
  });

  it("no convierte el redondeo binario en cruces de los límites decimales", () => {
    const band = monitorCloseBand([row(2, 1.1), row(3, 1.3)], range, date(7))!;
    expect(ratioDeviation(1.1, band)?.level).toBe(0);
    expect(ratioDeviation(1.3, band)?.level).toBe(0);
    expect(ratioDeviation(1, band)?.level).toBe(1);
    expect(ratioDeviation(1.4, band)?.level).toBe(1);
    expect(ratioDeviation(1.099999999, band)?.level).toBe(1);
    expect(ratioDeviation(1.400000001, band)?.level).toBe(2);
  });

  it("respeta los límites estrictos con 60 cierres aunque cambie el orden de acumulación", () => {
    for (const direction of [1, -1]) {
      const sample = Array.from({ length: 60 }, (_, i) => row(i + 1, 15 + direction * (i < 12 ? 4 : -4)));
      for (const points of [sample, sample.slice().reverse()]) {
        const band = monitorCloseBand(points, { from: date(1), to: date(60) }, date(61))!;
        expect(band.mean).toBeCloseTo(15 - direction * 2.4, 12);
        expect(band.sigma).toBeCloseTo(3.2, 12);
        expect(ratioDeviation(15 + direction * 4, band)?.level).toBe(1);
        expect(ratioDeviation(15 + direction * 4.000000001, band)?.level).toBe(2);
      }
    }
  });

  it("muestra si el ratio cruzó el umbral aunque la diferencia sea menor a un millonésimo", () => {
    expect(formatRatioDeviation(2.0000001)).toBe("+2,0000001σ");
    expect(formatRatioDeviation(-1.0000001)).toBe("-1,0000001σ");
    expect(formatRatioDeviation(-1.9999999)).toBe("-1,9999999σ");
    expect(formatRatioDeviation(2)).toBe("+2,00σ");
    expect(formatRatioDeviation(2.1234567)).toBe("+2,123457σ");
  });

  it("traza un segmento donde un único punto visible llega a tener bandas móviles", () => {
    const points: DailyPoint[] = Array.from({ length: 21 }, (_, i) => row(i + 1, i + 2));
    const visible = { from: date(20), to: date(21) };
    const bands = historicalBands(points, visible, "moving");
    expect(bands[0].band).toBeUndefined();
    expect(bands[1].band?.sigma).toBeGreaterThan(0);
    const plot = plotGeometry(bands.flatMap(point => point.value === undefined ? [] : [{ ...point, value: point.value }]), 300, 128, false);
    expect(plot.bands.every(line => line.path.startsWith("M") && line.path.endsWith(`H${plot.right}`))).toBe(true);
    expect(plot.bands[0].path.startsWith(`M${plot.right - 16},`)).toBe(true);
  });
});
