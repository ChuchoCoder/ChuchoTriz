import {
  bcraOrigin, dayMs, decodeOfficialDollar, maxBcraDays, officialDollarApi, officialDollarCache, officialDollarImport,
  validDay, validRate, type A3500Cache, type A3500Status,
} from "./bcraA3500";
import { applyPreferenceWrite } from "./preferencesStorage";

const marketDate = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit" });
const maxResponse = 512_000;
const oldRetry = 30 * dayMs;
const recentRetry = 3 * 60 * 60 * 1000;
let syncQueue: Promise<unknown> = Promise.resolve();

function requestedDates(input: unknown, today: string) {
  if (!Array.isArray(input) || !input.length || input.length > maxBcraDays || !input.every(date => validDay(date) && date < today)) return;
  const sorted = [...new Set<string>(input)].sort();
  if (Date.parse(sorted[sorted.length - 1]) - Date.parse(sorted[0]) >= maxBcraDays * dayMs) return;
  return sorted;
}

async function downloadRates(from: string, to: string) {
  const url = new URL(officialDollarApi);
  url.search = new URLSearchParams({ desde: from, hasta: to, limit: String(maxBcraDays) }).toString();
  const response = await fetch(url, {
    credentials: "omit", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw Error("No se pudo consultar el BCRA.");
  const text = await response.text();
  if (text.length > maxResponse) throw Error("Respuesta de A 3500 demasiado grande.");
  const rates = decodeOfficialDollar(JSON.parse(text), maxBcraDays);
  if (Object.keys(rates).some(date => date < from || date > to)) throw Error("Respuesta fuera del rango de A 3500.");
  return rates;
}

async function sync(dates: string[], today: string, retry: boolean): Promise<A3500Status> {
  const values = await chrome.storage.local.get([officialDollarCache, ...dates.map(date => officialDollarImport + date)]);
  const { rates = {}, checked = {} } = (values[officialDollarCache] as A3500Cache | undefined) ?? {};
  const now = Date.now();
  const uncovered = dates.filter(date => {
    if (validRate(date, rates[date]) || validRate(date, values[officialDollarImport + date])) return false;
    const expiration = Date.parse(today) - Date.parse(date) <= 7 * dayMs ? recentRetry : oldRetry;
    const seen = checked[date];
    return retry || typeof seen !== "number" || !Number.isFinite(seen) || seen > now || now - seen >= expiration;
  });
  if (!uncovered.length) return "ready";
  if (!await chrome.permissions.contains({ origins: [bcraOrigin] })) return "permission";

  const from = uncovered[0], to = uncovered[uncovered.length - 1];
  const downloaded = await downloadRates(from, to);
  // Existing positives remain usable even if a later response omits them.
  const nextRates = { ...rates, ...downloaded };
  const nextChecked = Object.fromEntries(Object.entries(checked)
    .filter(([date, time]) => validDay(date) && typeof time === "number" && time <= now && now - time < oldRetry && !nextRates[date])) as Record<string, number>;
  for (const date of uncovered) if (!nextRates[date]) nextChecked[date] = now;
  await chrome.storage.local.set({ [officialDollarCache]: { rates: nextRates, checked: nextChecked } });
  return "ready";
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
  if (message.type === "a3500:options") {
    void chrome.runtime.openOptionsPage().then(() => reply("ready"), () => reply("unavailable"));
    return true;
  }
  if (message.type !== "a3500:sync" || !("dates" in message)) return;
  const today = marketDate.format(Date.now());
  const dates = requestedDates(message.dates, today);
  if (!dates) { reply("unavailable"); return; }
  const retry = "retry" in message && message.retry === true;
  const next = syncQueue.then(() => sync(dates, today, retry));
  syncQueue = next.catch(() => undefined);
  void next.then(reply, () => reply("unavailable"));
  return true;
});
