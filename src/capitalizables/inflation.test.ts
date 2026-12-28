// @vitest-environment jsdom
import { strToU8, zipSync } from "fflate";
import { expect, it } from "vitest";
import { inflationPairs, inflationRows } from "./inflation";
import { ipcPublications, remEditions } from "./inflationSources";

const sheet = (content: string) => `<worksheet><sheetData>${content}</sheetData></worksheet>`;
const cell = (name: string, value: string, shared = false) => `<c r="${name}"${shared ? ' t="s"' : ""}><v>${value}</v></c>`;

it("usa la edición efectivamente publicada y la mediana mensual nacional del REM", () => {
  const workbook = zipSync({
    "xl/workbook.xml": strToU8('<workbook xmlns:r="urn:test"><sheets><sheet name="Base de Datos Completa" r:id="rId2"/></sheets></workbook>'),
    "xl/_rels/workbook.xml.rels": strToU8('<Relationships><Relationship Id="rId2" Target="worksheets/sheet2.xml"/></Relationships>'),
    "xl/sharedStrings.xml": strToU8('<sst><si><t>Precios minoristas (IPC nivel general; INDEC)</t></si><si><t>var. % mensual</t></si></sst>'),
    "xl/worksheets/sheet2.xml": strToU8(sheet(`<row>${cell("A1", "46356")}${cell("B1", "0", true)}${cell("C1", "1", true)}${cell("D1", "46357")}${cell("E1", "1.9428864589963319")}</row>`)),
  });
  const editions = remEditions(Buffer.from(workbook).toString("base64"), "<table></table>",
    "<p>RESUMEN EJECUTIVO | NOVIEMBRE DE 2026</p><p>publicado el día 4 de diciembre de 2026</p>", "2026-12-01");
  expect(editions).toEqual([{ published: "2026-12-04", medians: { "2026-12": 1.9428864589963319 / 100 } }]);
  const calendar = "<table><tr><td>Relevamiento de Expectativas de Mercado</td><td>4 Dic. 2026</td></tr></table>";
  const newEdition = remEditions(Buffer.from(workbook).toString("base64"), calendar,
    "<p>RESUMEN EJECUTIVO | DICIEMBRE DE 2026</p><p>publicado el día 8 de enero de 2027</p>", "2026-12-01");
  expect(newEdition.at(-1)).toEqual({ published: "2027-01-08", medians: {} });
});

it("exige informe publicado y dato observado, y distingue fecha de referencia y divulgación", () => {
  const schedule = [{ url: "https://www.indec.gob.ar/Calendario/FiltrosCalendario/mes/Diciembre-2026/0",
    html: '<div><div class="nro-dia">15</div></div><div class="col-xl-9"><a href="/uploads/informesdeprensa/ipc_12.pdf">Índice de precios al consumidor (IPC). Cobertura nacional. Noviembre de 2026 16:00hs</a></div>' }];
  expect(ipcPublications(schedule)).toEqual([]);
  expect(ipcPublications(schedule, "<html>Servicio temporalmente caído")).toEqual([]);
  expect(ipcPublications(schedule, JSON.stringify({ results: [{ idVariable: 27, detalle: {} }] }))).toEqual([]);
  expect(ipcPublications(schedule, JSON.stringify({ results: [{ idVariable: 27, detalle: [null, { fecha: "2026-11-30", valor: 0 }] }] })))
    .toEqual([{ month: "2026-11", day: "2026-12-15", hour: 16 }]);
  const newerIpc = JSON.stringify({ results: [{ idVariable: 27, detalle: [
    { fecha: "2026-11-30", valor: 1.5 },
    { fecha: "2026-12-31", valor: 2 },
  ] }] });
  expect(ipcPublications(schedule, newerIpc)).toEqual([]);
  const january = {
    url: "https://www.indec.gob.ar/Calendario/FiltrosCalendario/mes/Febrero-2027/0",
    html: schedule[0].html.replace("Noviembre de 2026", "Enero de 2027"),
  };
  const ipcWithGap = JSON.stringify({ results: [{ idVariable: 27, detalle: [
    { fecha: "2026-11-30", valor: 1.5 },
    { fecha: "2026-12-31", valor: 2 },
    { fecha: "2027-01-31", valor: 1.8 },
  ] }] });
  expect(ipcPublications([...schedule, january], ipcWithGap)).toEqual([]);
});

it("quita el CER ya publicado, mantiene las ruedas sin precio y compara el mismo tramo REM", () => {
  const pairs = inflationPairs([{ ticker: "T30J7", maturity: "2027-06-30", rescue: 156.04, rescueBasis: 100 }],
    [{ ticker: "T30J7", id: "fixed", maturity: "2027-06-30", priceFactor: .01 }],
    [{ ticker: "TZX27", id: "cer", maturity: "2027-06-30", priceFactor: .01 }]);
  expect(pairs).toHaveLength(1);
  const days = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-23", "2027-06-29"];
  const fixed = { T30J7: { points: days.map(day => ({ day: Date.parse(day), value: 136.45 })) } };
  const cer = { TZX27: { points: days.filter(day => !day.endsWith("16")).map(day => ({ day: Date.parse(day), value: 430.45 })) } };
  const rows = inflationRows(pairs, fixed, cer, { "2026-12-15": 889.84858234182, "2027-01-15": 903.19631107695 },
    [{ month: "2026-10", day: "2026-11-12", hour: 16 }, { month: "2026-11", day: "2026-12-15", hour: 16 }],
    [{ published: "2026-12-04", medians: { "2026-11": .018, "2026-12": .019, "2027-01": .018, "2027-02": .017, "2027-03": .018, "2027-04": .017 } }], new Set());
  expect(rows.map(item => item.rows[0].known)).toEqual(["2026-12-15", "2027-01-15", "2027-01-15", "2027-01-15", undefined]);
  expect(rows[2].rows[0].status).toBe("Sin cierre comparable");
  expect(rows[2].rows[0].monthly).toBeUndefined();
  expect(rows[3].rows[0]).toMatchObject({ paidFixing: "2027-06-15", settlement: "2026-12-28", period: "2026-12 a 2027-04" });
  expect(rows[3].rows[0].residual).toBeCloseTo(.0921309154);
  expect(rows[3].rows[0].remResidual).toBeCloseTo(1.019 * 1.018 * 1.017 * 1.018 * 1.017 - 1);
  expect(rows[4].rows[0]).toMatchObject({ settlement: "2027-06-30", status: "Liquidación sin derecho al pago" });
  expect(rows[4].rows[0].residual).toBeUndefined();
  expect(rows[4].rows[0].remResidual).toBeUndefined();
});
