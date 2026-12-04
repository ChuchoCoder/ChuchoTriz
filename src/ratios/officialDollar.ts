import { useEffect, useState } from "react";
import packaged from "./officialDollar.json";

export const spotId = "rx_DDF_DLR_SPOT";
export const officialDollarSource = "https://www.bcra.gob.ar/tipo-cambio-referencia-comunicacion-a-3500-tcnpm/";
export const officialDollarApi = "https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/5";
export const referenceSourceLabels = { bcra: "A 3500 · BCRA", spot: "DLR/SPOT · Matriz (provisorio)", live: "DLR/SPOT · Matriz" };
export type ReferenceSource = keyof typeof referenceSourceLabels;
export type OfficialDollar = Readonly<Record<string, number>>;
const storageKey = "Ratios:OfficialDollar";
const empty: OfficialDollar = {};
let bundled: OfficialDollar | undefined;

export const isoDay = (day: number) => new Date(day).toISOString().slice(0, 10);

export function officialDollarAt(day: number, imported = empty) {
  const date = isoDay(day);
  const rates = bundled ??= Object.fromEntries(packaged.map(([date, rate]) => [String(date), Number(rate)]));
  return imported[date] ?? rates[date];
}

function validRate(date: string, value: unknown): value is number {
  const day = Date.parse(date);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(day) && isoDay(day) === date &&
    typeof value === "number" && Number.isFinite(value) && value > 0;
}

function storedRates(value: unknown): OfficialDollar {
  if (!value || typeof value !== "object" || Array.isArray(value)) return empty;
  return Object.fromEntries(Object.entries(value).filter(([date, rate]) => validRate(date, rate)));
}

export function parseOfficialDollar(text: string): OfficialDollar {
  if (text.length > 512_000) throw Error("El JSON de A 3500 supera el tamaño permitido.");
  try {
    const response = JSON.parse(text);
    const series = Array.isArray(response.results) && response.results.length === 1 ? response.results[0] : undefined;
    const rows = series?.detalle;
    if (response.status === 200 && series?.idVariable === 5 && Array.isArray(rows) && rows.length > 0 && rows.length <= 366 &&
      rows.every(row => typeof row?.fecha === "string" && validRate(row.fecha, row.valor)) &&
      new Set(rows.map(row => row.fecha)).size === rows.length) {
      return Object.fromEntries(rows.map(row => [row.fecha, row.valor]));
    }
  } catch { /* Invalid JSON and invalid series use the same message. */ }
  throw Error("Pegá el JSON de la serie A 3500 del BCRA con hasta 366 fechas.");
}

let pendingImport = Promise.resolve();
export function saveOfficialDollar(text: string) {
  const rates = parseOfficialDollar(text);
  const saving = pendingImport.then(async () => {
    const previous = (await chrome.storage.local.get(storageKey))[storageKey];
    await chrome.storage.local.set({ [storageKey]: { ...storedRates(previous), ...rates } });
    return Object.keys(rates).length;
  });
  pendingImport = saving.then(() => {}, () => {});
  return saving;
}

export function useOfficialDollar(enabled: boolean) {
  const [rates, setRates] = useState<OfficialDollar>(empty);
  useEffect(() => {
    if (!enabled || !globalThis.chrome?.storage?.local) return;
    let active = true, changed = false;
    const update: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== "local" || !Object.hasOwn(changes, storageKey)) return;
      changed = true;
      setRates(storedRates(changes[storageKey].newValue));
    };
    chrome.storage.onChanged.addListener(update);
    void chrome.storage.local.get(storageKey).then(values => {
      if (active && !changed) setRates(storedRates(values[storageKey]));
    }).catch(() => { /* The packaged observations remain available. */ });
    return () => { active = false; chrome.storage.onChanged.removeListener(update); };
  }, [enabled]);
  return rates;
}
