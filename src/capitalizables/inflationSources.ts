import { unzipSync, strFromU8 } from "fflate";
import { isoDay, validDay, type OfficialDollar } from "../bcraA3500";

export type InflationSources = {
  permission: boolean; cer?: OfficialDollar; ipc?: string; rem?: string; remCalendar?: string; remLatest?: string; bank?: string;
  schedules?: { url: string; html?: string }[];
};
export type RemEdition = { published: string; medians: Record<string, number> };
export type IpcPublication = { month: string; day: string; hour: number };
const months = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const monthNumber = (name: string) => months.findIndex(month => month === name.toLowerCase() || month.slice(0, 3) === name.toLowerCase());
const html = (text: string) => new DOMParser().parseFromString(text, "text/html");

export function monthOffset(month: string, offset: number) {
  const [year, value] = month.split("-").map(Number);
  return isoDay(Date.UTC(year, value - 1 + offset, 1)).slice(0, 7);
}

function namedDate(day: string, month: string, year: string) {
  const index = monthNumber(month);
  return index < 0 ? undefined : isoDay(Date.UTC(Number(year), index, Number(day)));
}

export function ipcPublications(schedules: NonNullable<InflationSources["schedules"]>, payload?: string) {
  let series: { idVariable?: unknown; detalle?: unknown } | undefined;
  try { series = payload ? JSON.parse(payload)?.results?.[0] : undefined; }
  catch { return []; }
  if (series?.idVariable !== 27 || !Array.isArray(series.detalle)) return [];
  const observed = new Set(series.detalle.filter(row => validDay(row?.fecha) && Number.isFinite(row?.valor))
    .map(row => row.fecha.slice(0, 7)));
  const releases = new Map<string, IpcPublication>();
  for (const source of schedules) {
    const calendar = /\/mes\/([a-z]+)-(\d{4})\/0$/i.exec(source.url);
    if (!source.html || !calendar) continue;
    for (const link of html(source.html).querySelectorAll('a[href^="/uploads/informesdeprensa/ipc_"]')) {
      const reference = /precios al consumidor.*cobertura nacional\.\s+([a-z]+) de (\d{4})/i.exec(link.textContent ?? "");
      const time = /(\d{1,2}):(\d{2})\s*hs/i.exec(link.textContent ?? "");
      const day = link.closest(".col-xl-9")?.previousElementSibling?.querySelector(".nro-dia")?.textContent?.trim();
      if (!reference || !time || !day || !/^\d{1,2}$/.test(day)) continue;
      const date = namedDate(day, calendar[1], calendar[2]);
      const month = namedDate("1", reference[1], reference[2])?.slice(0, 7);
      if (month && date && observed.has(month)) releases.set(month, { month, day: date, hour: Number(time[1]) + Number(time[2]) / 60 });
    }
  }
  const firstReleaseMonth = [...releases.keys()].sort().at(0);
  if (!firstReleaseMonth || [...observed].some(month => month >= firstReleaseMonth && !releases.has(month))) return [];
  return [...releases.values()].sort((a, b) => a.day.localeCompare(b.day));
}

function remDates(calendar: string, latest: string) {
  const dates = new Map<string, string>();
  for (const row of html(calendar).querySelectorAll("tr")) {
    const fields = row.querySelectorAll("td");
    if (!fields[0]?.textContent?.includes("Relevamiento de Expectativas de Mercado")) continue;
    const match = /(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})/i.exec(fields[1]?.textContent ?? "");
    const date = match && namedDate(match[1], match[2], match[3]);
    if (date) dates.set(monthOffset(date.slice(0, 7), -1), date);
  }
  const page = html(latest).body.textContent ?? "";
  const period = /RESUMEN EJECUTIVO\s*\|\s*([a-z]+)\s+DE\s+(\d{4})/i.exec(page);
  const release = /publicado el d[ií]a\s+(\d{1,2}) de ([a-z]+) de (\d{4})/i.exec(page);
  const edition = period && namedDate("1", period[1], period[2])?.slice(0, 7);
  const published = release && namedDate(release[1], release[2], release[3]);
  if (edition && published) dates.set(edition, published);
  return { dates, edition, published };
}

const excelMonth = (value: number) => isoDay(Date.UTC(1899, 11, 30) + Math.floor(value) * 86_400_000).slice(0, 7);

export function remEditions(binary: string, calendar: string, latest: string, from: string) {
  const { dates, edition, published } = remDates(calendar, latest);
  if (!edition) return [];
  const workbookFiles = new Set(["xl/workbook.xml", "xl/_rels/workbook.xml.rels", "xl/sharedStrings.xml"]);
  const archive = Uint8Array.from(atob(binary), char => char.charCodeAt(0));
  const parts = unzipSync(archive, {
    filter: entry => entry.originalSize <= 4_000_000 && workbookFiles.has(entry.name),
  });
  const xml = (path: string) => new DOMParser().parseFromString(strFromU8(parts[path] ?? new Uint8Array()), "application/xml");
  const workbook = xml("xl/workbook.xml");
  const dataSheet = [...workbook.getElementsByTagName("sheet")].find(sheet => sheet.getAttribute("name") === "Base de Datos Completa");
  const relation = dataSheet?.getAttribute("r:id");
  const target = [...xml("xl/_rels/workbook.xml.rels").getElementsByTagName("Relationship")]
    .find(item => item.getAttribute("Id") === relation)?.getAttribute("Target");
  if (!target || !/^\/?(?:xl\/)?worksheets\/sheet\d+\.xml$/.test(target)) return [];
  const path = target.replace(/^\/?(?:xl\/)?/, "xl/");
  parts[path] = unzipSync(archive, { filter: entry => entry.name === path && entry.originalSize <= 16_000_000 })[path];
  const strings = [...xml("xl/sharedStrings.xml").getElementsByTagName("si")].map(row =>
    [...row.getElementsByTagName("t")].map(node => node.textContent).join(""));
  const grouped = new Map<string, RemEdition>();
  if (published) grouped.set(edition, { published, medians: {} });
  for (const row of xml(path).getElementsByTagName("row")) {
    const cells: Record<string, string> = {};
    for (const cell of [...row.children].slice(0, 5)) {
      const label = cell.getAttribute("r")?.replace(/\d+$/, "");
      if (!label) continue;
      const raw = cell.getElementsByTagName("v")[0]?.textContent ?? "";
      cells[label] = cell.getAttribute("t") === "s" ? strings[Number(raw)] ?? "" : raw;
    }
    if (!/^Precios minoristas \(IPC nivel general(?:-Nacional)?; INDEC\)$/.test(cells.B ?? "") || cells.C !== "var. % mensual") continue;
    const issueDate = Number(cells.A), targetDate = Number(cells.D), median = Number(cells.E);
    if (![issueDate, targetDate, median].every(Number.isFinite) || issueDate <= 0 || targetDate <= 0 || !cells.E || median <= -100) continue;
    const issue = excelMonth(issueDate);
    const published = dates.get(issue);
    if (!published || issue > edition || issue < monthOffset(from.slice(0, 7), -2)) continue;
    const report = grouped.get(issue) ?? { published, medians: {} };
    report.medians[excelMonth(targetDate)] = median / 100;
    grouped.set(issue, report);
  }
  return [...grouped.values()].sort((a, b) => a.published.localeCompare(b.published));
}

export function bankClosures(text?: string) {
  const days = new Set<string>();
  if (!text) return days;
  for (const row of html(text).querySelectorAll("tr")) {
    const match = /^(\d{1,2})\s+([a-z]+)\.?\s+(\d{4})$/i.exec(row.querySelector("td")?.textContent?.trim() ?? "");
    const day = match && namedDate(match[1], match[2], match[3]);
    if (day) days.add(day);
  }
  return days;
}
