import {
  cerApi, cerCache, dayMs, decodeBcraRates, maxBcraDays, officialDollarApi, officialDollarCache, officialDollarImport,
  validDay, validRate, type A3500Cache, type A3500Status, type CerHistoryReading, type CerReading, type OfficialDollar,
} from "./bcraA3500";
import { applyPreferenceWrite } from "./preferencesStorage";
import { cocosMatrizOrigin, inflationPermissionPage } from "./matrizHost";
import "./usageWorker";

const marketDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" });
const maxResponse = 512_000;
const oldRetry = 30 * dayMs;
const recentRetry = 3 * 60 * 60 * 1000;
const syncQueues: Record<"dollar" | "cer", Promise<unknown>> = { dollar: Promise.resolve(), cer: Promise.resolve() };
const dollarSeries = { url: officialDollarApi, id: 5, cache: officialDollarCache, label: "A 3500", importPrefix: officialDollarImport };
const cerSeries = { url: cerApi, id: 30, cache: cerCache, label: "CER" };
type BcraSeries = typeof cerSeries & { importPrefix?: string };
const bcraSite = "https://www.bcra.gob.ar";
const indecSite = "https://www.indec.gob.ar";
const inflationPermissions = { origins: [`${bcraSite}/*`, `${indecSite}/*`] };
const months = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const macroRequests = new Map<string, Promise<string>>();

async function officialResponse(url: URL) {
  const response = await fetch(url, {
    mode: "cors", credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw Error("No se pudo consultar la fuente oficial.");
  return response;
}

function requestedDates(input: unknown, today: string) {
  if (!Array.isArray(input) || !input.length || input.length > maxBcraDays || !input.every(date => validDay(date) && date < today)) return;
  const sorted = [...new Set<string>(input)].sort();
  if (Date.parse(sorted[sorted.length - 1]) - Date.parse(sorted[0]) >= maxBcraDays * dayMs) return;
  return sorted;
}

async function downloadRates(from: string, to: string, series: BcraSeries) {
  const url = new URL(series.url);
  url.search = new URLSearchParams({ desde: from, hasta: to, limit: String(maxBcraDays) }).toString();
  const response = await officialResponse(url);
  const text = await response.text();
  if (text.length > maxResponse) throw Error(`Respuesta de ${series.label} demasiado grande.`);
  const rates = decodeBcraRates(JSON.parse(text), maxBcraDays, series.id, series.label);
  if (Object.keys(rates).some(date => date < from || date > to)) throw Error(`Respuesta fuera del rango de ${series.label}.`);
  return rates;
}

function macroFile(slot: string, url: string, maxAge: number, binary = false): Promise<string> {
  const running = macroRequests.get(url);
  if (running) return running;
  const key = "InflationSources:" + slot;
  const request = (async () => {
    const values = await chrome.storage.session.get(key);
    const cached = values[key] as { url: string; at: number; value: string } | undefined;
    if (cached?.url === url && Date.now() - cached.at < maxAge) return cached.value;
    const response = await officialResponse(new URL(url));
    const maxSize = binary ? 4_000_000 : 1_200_000;
    if (Number(response.headers.get("content-length")) > maxSize) throw Error("Fuente oficial demasiado grande.");
    const reader = response.body?.getReader();
    if (!reader) throw Error("Fuente oficial sin contenido.");
    const chunks: Uint8Array[] = [];
    let length = 0;
    try {
      for (;;) {
        const chunk = await reader.read();
        if (chunk.done) break;
        length += chunk.value.length;
        if (length > maxSize) {
          await reader.cancel();
          throw Error("Fuente oficial demasiado grande.");
        }
        chunks.push(chunk.value);
      }
    } finally {
      reader.releaseLock();
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    if (binary && (bytes[0] !== 80 || bytes[1] !== 75)) throw Error("Formato oficial inválido.");
    let value: string;
    if (binary) {
      const parts: string[] = [];
      for (let i = 0; i < bytes.length; i += 8192) parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
      value = btoa(parts.join(""));
    } else value = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    // A slow or failed cache write must not discard a valid response.
    await chrome.storage.session.set({ [key]: { url, at: Date.now(), value } }).catch(() => undefined);
    return value;
  })().finally(() => macroRequests.delete(url));
  macroRequests.set(url, request);
  return request;
}

async function inflationSources(from: string, today: string) {
  const permitted = await chrome.permissions.contains(inflationPermissions);
  if (!permitted) return { permission: false };
  const start = new Date(Date.parse(from) - 62 * dayMs).toISOString().slice(0, 10);
  const through = new Date(Date.parse(today) + 34 * dayMs).toISOString().slice(0, 10);
  const limit = 200;
  const series = (id: number, end: string) => `${new URL(`estadisticas/v4.0/monetarias/${id}`, "https://api.bcra.gob.ar/")}?desde=${start}&hasta=${end}&limit=${limit}`;
  const hour = 60 * 60 * 1000;
  const calendarDates = new Set<string>();
  for (let day = Date.parse(start); day <= Date.parse(today); day += dayMs) {
    const date = new Date(day);
    calendarDates.add(`${indecSite}/Calendario/FiltrosCalendario/mes/${months[date.getUTCMonth()]}-${date.getUTCFullYear()}/0`);
  }
  const safe = (slot: string, url: string, ttl: number, binary = false) => macroFile(slot, url, ttl, binary).catch(() => undefined);
  const [cer, ipc, rem, remCalendar, remLatest, bank, schedules] = await Promise.all([
    safe("cer", series(30, through), hour / 2), safe("ipc", series(27, today), hour / 2),
    safe("rem", `${bcraSite}/archivos/Pdfs/PublicacionesEstadisticas/informes/relevamiento-expectativas-mercado-historico.xlsx`, 6 * hour, true),
    safe("rem-calendar", `${bcraSite}/calendario-de-informes/`, 6 * hour),
    safe("rem-latest", `${bcraSite}/relevamiento-expectativas-mercado-rem/`, 6 * hour),
    safe("banks", `${bcraSite}/consulta-feriados-bancarios/`, 24 * hour),
    Promise.all([...calendarDates].map(async (url, index) => ({ url, html: await safe(`ipc-calendar-${index}`, url, hour) }))),
  ]);
  let officialCer;
  try { if (cer) officialCer = decodeBcraRates(JSON.parse(cer), limit, 30, "CER"); }
  catch { /* The remaining official sources can still be displayed. */ }
  return { permission: true, cer: officialCer, ipc, rem, remCalendar, remLatest, bank, schedules };
}

async function sync(dates: string[], today: string, retry: boolean, series: BcraSeries):
  Promise<{ rates: OfficialDollar; issue?: "unavailable" }> {
  const { cache, importPrefix } = series;
  const imports = importPrefix ? dates.map(date => importPrefix + date) : [];
  const values = await chrome.storage.local.get([cache, ...imports]);
  const { rates = {}, checked = {} } = (values[cache] as A3500Cache | undefined) ?? {};
  const now = Date.now();
  const uncovered = dates.filter(date => {
    if (validRate(date, rates[date]) || (importPrefix && validRate(date, values[importPrefix + date]))) return false;
    const expiration = Date.parse(today) - Date.parse(date) <= 7 * dayMs ? recentRetry : oldRetry;
    const seen = checked[date];
    return retry || typeof seen !== "number" || !Number.isFinite(seen) || seen > now || now - seen >= expiration;
  });
  if (!uncovered.length) return { rates };

  const from = uncovered[0], to = uncovered[uncovered.length - 1];
  let downloaded;
  try { downloaded = await downloadRates(from, to, series); }
  catch { return { rates, issue: "unavailable" }; }
  // Existing positives remain usable even if a later response omits them.
  const nextRates = { ...rates, ...downloaded };
  const nextChecked = Object.fromEntries(Object.entries(checked)
    .filter(([date, time]) => validDay(date) && typeof time === "number" && time <= now && now - time < oldRetry && !nextRates[date])) as Record<string, number>;
  for (const date of uncovered) if (!nextRates[date]) nextChecked[date] = now;
  await chrome.storage.local.set({ [cache]: { rates: nextRates, checked: nextChecked } });
  return { rates: nextRates };
}

// Only a tab created by the P/L action may start its own chart reader.
// No account data, persistent preference or reusable URL flag.
const pendingCharts = new Map<number, { target: string; expires: number }>();
async function chartRequest(message: object & { type: unknown }, sender: chrome.runtime.MessageSender) {
  if (sender.frameId !== 0 || sender.tab?.id === undefined || !sender.url) return false;
  const source = new URL(sender.url);
  if (source.protocol !== "https:" || sender.origin !== source.origin) return false;
  const now = Date.now();
  for (const [tab, request] of pendingCharts) if (request.expires <= now) pendingCharts.delete(tab);
  if (message.type === "pnl:consume-chart") {
    const request = pendingCharts.get(sender.tab.id);
    pendingCharts.delete(sender.tab.id);
    return "path" in message && message.path === source.pathname && request?.target === source.origin + source.pathname;
  }
  if (!("id" in message) || typeof message.id !== "string" || !message.id || message.id.length > 160 ||
    message.id === "." || message.id === ".." || /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(message.id)) return false;
  const target = source.origin + "/security/" + encodeURIComponent(message.id);
  const tab = await chrome.tabs.create({ windowId: sender.tab.windowId, url: target + "?interval=5",
    active: !("background" in message && message.background === true) });
  if (tab.id !== undefined) pendingCharts.set(tab.id, { target, expires: Date.now() + 30000 });
  return true;
}

chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !message || typeof message !== "object" || !("type" in message)) return;
  if (message.type === "inflation:sources" || message.type === "inflation:permission" || message.type === "inflation:enable") {
    if (sender.origin !== cocosMatrizOrigin || sender.frameId !== 0 || !sender.url?.startsWith(cocosMatrizOrigin + "/")) return;
    if (message.type === "inflation:permission") {
      void chrome.permissions.contains(inflationPermissions).then(reply, () => reply(undefined));
      return true;
    }
    if (message.type === "inflation:enable") {
      if (sender.tab?.id === undefined) { reply(false); return; }
      void chrome.tabs.create({
        url: chrome.runtime.getURL(inflationPermissionPage),
        windowId: sender.tab.windowId,
        openerTabId: sender.tab.id,
      }).then(() => reply(true), () => reply(false));
      return true;
    }
    const today = marketDate.format(Date.now());
    if (!("from" in message) || !validDay(message.from) || message.from >= today || Date.parse(today) - Date.parse(message.from) > 62 * dayMs) return;
    void inflationSources(message.from, today).then(reply, () => reply(undefined));
    return true;
  }
  if (message.type === "pnl:open-chart" || message.type === "pnl:consume-chart") {
    void chartRequest(message, sender).then(reply, () => reply(false));
    return true;
  }
  if (message.type === "preferences:restore" || message.type === "preferences:save-book") {
    void applyPreferenceWrite(message).then(reply, error => {
      reply({ error: error instanceof Error ? error.message : "No se pudo guardar la configuración." });
    });
    return true;
  }
  if (message.type !== "a3500:sync" && message.type !== "cer:sync" && message.type !== "cer:history") return;
  const today = marketDate.format(Date.now());
  const retry = "retry" in message && message.retry === true;
  const kind = message.type;
  const queue = kind === "a3500:sync" ? "dollar" : "cer";
  const dates = requestedDates(kind === "cer:sync" ? ["date" in message && message.date] : "dates" in message && message.dates, today);
  if (!dates) { reply("unavailable"); return; }
  const next = syncQueues[queue].then(async (): Promise<A3500Status | CerReading | CerHistoryReading> => {
    const { rates, issue } = await sync(dates, today, retry, kind === "a3500:sync" ? dollarSeries : cerSeries);
    if (kind === "a3500:sync") return issue ?? "ready";
    if (kind === "cer:sync") {
      const rate = rates[dates[0]];
      return validRate(dates[0], rate) ? rate : issue ?? "missing";
    }
    const requested = dates.filter(date => validRate(date, rates[date]));
    return { rates: Object.fromEntries(requested.map(date => [date, rates[date]])),
      issue: requested.length === dates.length ? undefined : issue ?? "missing" };
  });
  syncQueues[queue] = next.catch(() => undefined);
  void next.then(reply, () => reply("unavailable"));
  return true;
});
