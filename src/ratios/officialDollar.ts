import { useEffect, useMemo, useState } from "react";
import packaged from "./officialDollar.json";
import { decodeOfficialDollar, isoDay, officialDollarCache, officialDollarImport as storagePrefix, validRate, type A3500Cache, type OfficialDollar } from "../bcraA3500";
export { isoDay, officialDollarApi, type OfficialDollar } from "../bcraA3500";

export const spotId = "rx_DDF_DLR_SPOT";
export const officialDollarSource = "https://www.bcra.gob.ar/tipo-cambio-referencia-comunicacion-a-3500-tcnpm/";
export const referenceSourceLabels = { bcra: "A 3500 · BCRA", spot: "DLR/SPOT · Matriz (provisorio)", live: "DLR/SPOT · Matriz" };
export type ReferenceSource = keyof typeof referenceSourceLabels;
const empty: OfficialDollar = {};
let bundled: OfficialDollar | undefined;

export function officialDollarAt(day: number, imported = empty) {
  const date = isoDay(day);
  const rates = bundled ??= Object.fromEntries(packaged.map(([date, rate]) => [String(date), Number(rate)]));
  return imported[date] ?? rates[date];
}

export async function readOfficialDollarDay(date: string) {
  const day = Date.parse(date);
  if (!validRate(date, 1)) return;
  const key = storagePrefix + date;
  const curveKey = "DollarFutures:BCRA:" + date;
  const stored = await globalThis.chrome?.storage?.local?.get([key, curveKey, officialDollarCache]).catch(() => undefined);
  const imported = stored?.[key], curve = stored?.[curveKey];
  if (validRate(date, imported)) return imported;
  if (validRate(date, curve)) return curve;
  const cached = (stored?.[officialDollarCache] as A3500Cache | undefined)?.rates?.[date];
  if (validRate(date, cached)) return cached;
  return officialDollarAt(day);
}

export function readDollarRate(text: string) {
  const raw = text.trim();
  if (/^\d{1,3}\.\d{3}$/.test(raw)) return;
  const normalized = /^\d{1,3}(?:\.\d{3})+,\d+$/.test(raw) ? raw.replaceAll(".", "") : raw;
  const rate = /^\d+(?:[.,]\d+)?$/.test(normalized) ? Number(normalized.replace(",", ".")) : undefined;
  if (typeof rate === "number" && Number.isFinite(rate) && rate > 0) return rate;
}

function storageDate(key: string) {
  return key.startsWith(storagePrefix) ? key.slice(storagePrefix.length) : "";
}

export function parseOfficialDollar(text: string): OfficialDollar {
  if (text.length > 512_000) throw Error("El JSON de A 3500 supera el tamaño permitido.");
  try {
    const rates = decodeOfficialDollar(JSON.parse(text), 366);
    if (Object.keys(rates).length) return rates;
  } catch { /* Invalid JSON and invalid series use the same message. */ }
  throw Error("Pegá el JSON de la serie A 3500 del BCRA con hasta 366 fechas.");
}

export async function saveOfficialDollar(text: string) {
  const rows = Object.entries(parseOfficialDollar(text));
  await chrome.storage.local.set(Object.fromEntries(rows.map(([date, value]) => [storagePrefix + date, value])));
  return rows.length;
}

export function useOfficialDollar(enabled: boolean) {
  const [rates, setRates] = useState<OfficialDollar>(empty);
  const [cache, setCache] = useState<OfficialDollar>(empty);
  useEffect(() => {
    if (!enabled || !globalThis.chrome?.storage?.local) return;
    let active = true;
    let cacheUpdated = false;
    const cacheRates = (value: unknown): OfficialDollar => {
      const rates = (value as { rates?: unknown } | null)?.rates;
      return rates && typeof rates === "object"
        ? Object.fromEntries(Object.entries(rates).filter(([date, value]) => validRate(date, value))) : empty;
    };
    let duringRead: Map<string, number | undefined> | undefined = new Map();
    const apply = (previous: OfficialDollar, changes: Map<string, number | undefined>) => {
      const next = { ...previous };
      for (const [date, value] of changes) {
        if (value === undefined) delete next[date];
        else next[date] = value;
      }
      return next;
    };
    const update: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== "local") return;
      if (officialDollarCache in changes) {
        cacheUpdated = true;
        setCache(cacheRates(changes[officialDollarCache].newValue));
      }
      const changed = new Map<string, number | undefined>();
      for (const [key, { newValue }] of Object.entries(changes)) {
        const date = storageDate(key);
        if (date) changed.set(date, validRate(date, newValue) ? newValue : undefined);
      }
      if (!changed.size) return;
      if (duringRead) for (const [date, value] of changed) duringRead.set(date, value);
      setRates(previous => apply(previous, changed));
    };
    chrome.storage.onChanged.addListener(update);
    const storage = chrome.storage.local;
    const read = typeof storage.getKeys === "function"
      ? storage.getKeys().then(keys => storage.get(keys.filter(key => key === officialDollarCache || storageDate(key))))
      : storage.get(null);
    void read.then(values => {
      const stored = Object.fromEntries(Object.entries(values).flatMap(([key, value]) => {
        const date = storageDate(key);
        return validRate(date, value) ? [[date, value]] : [];
      }));
      if (active && duringRead) {
        setRates(apply(stored, duringRead));
        if (!cacheUpdated) setCache(cacheRates(values[officialDollarCache]));
      }
    }).catch(() => { /* The packaged observations remain available. */ }).finally(() => { duringRead = undefined; });
    return () => { active = false; chrome.storage.onChanged.removeListener(update); };
  }, [enabled]);
  return useMemo(() => ({ ...cache, ...rates }), [cache, rates]);
}
