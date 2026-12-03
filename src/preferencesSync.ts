import { readSyncSnapshot, writeSyncSnapshot } from "./chromeSyncSnapshot";
import type { PresetBook } from "./PresetBook";

const plainKeys = ["InstrumentPresets", "TicketPositionVisible", "ChuchoTrizSidebarShortcuts",
  "OptionsOperationsLocale", "OptionsOperationsNumberLocale", "OptionsOperationsDateLocale"];
const autocomplete = /^AutocompleteInstrument:.+$/s;
const applies = (key: string) => plainKeys.includes(key) || autocomplete.test(key);
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const positiveInteger = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function validBook(value: unknown): value is PresetBook {
  if (!object(value)) return false;
  return Object.entries(value).every(([ticker, entries]) =>
    /^[^+\d/\s]\S*$/.test(ticker) &&
    Array.isArray(entries) && entries.length > 0 && entries.every(item => {
      if (!object(item) || !positiveInteger(item.cantidad) ||
          Object.keys(item).some(key => key !== "cantidad" && key !== "mostrar" && key !== "sumar")) return false;
      if (item.sumar === true) return item.mostrar === 0;
      if (item.sumar !== undefined) return false;
      return (typeof item.mostrar === "number" && Number.isSafeInteger(item.mostrar) && item.mostrar >= 0 &&
          item.mostrar <= Number(item.cantidad)) ||
        (typeof item.mostrar === "string" && /^R\d+$/.test(item.mostrar) &&
          positiveInteger(Number(item.mostrar.slice(1))) && Number(item.mostrar.slice(1)) >= 2);
    }));
}

function validate(value: unknown): Record<string, unknown> {
  if (!object(value) || !Object.entries(value).every(([key, entry]) => {
    if (!applies(key)) return false;
    if (key === "InstrumentPresets") return validBook(entry);
    if (key.startsWith("OptionsOperations")) return entry === "auto" || entry === "es-AR" || entry === "en-US";
    return typeof entry === "boolean";
  })) throw Error("La copia de preferencias tiene un formato inválido.");
  return value;
}

export async function backupPreferences() {
  const values = await chrome.storage.local.get(null);
  const selected = Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== null && applies(key)));
  await writeSyncSnapshot("preferences", validate(selected));
}

export async function restorePreferences() {
  const restore = async () => {
    const restored = validate(await readSyncSnapshot("preferences"));
    let local = await chrome.storage.local.get(null);
    for (let attempt = 0; attempt < 2; attempt++) {
      const managed = new Set([...plainKeys, ...Object.keys(local).filter(key => autocomplete.test(key))]);
      // All fixed values and removals are part of the same write. Autocomplete
      // keys can also be added from the standalone extension origin, so verify
      // the effective snapshot and reconcile an unseen key before reporting success.
      const update = { ...Object.fromEntries([...managed].map(key => [key, null])), ...restored };
      await chrome.storage.local.set(update);
      local = await chrome.storage.local.get(null);
      const matches = Object.entries(restored).every(([key, entry]) => JSON.stringify(local[key]) === JSON.stringify(entry));
      if (!matches) break;
      if (!Object.keys(local).some(key => applies(key) && local[key] !== null && !Object.hasOwn(restored, key))) return;
    }
    throw Error("Otra edición cambió las preferencias mientras se recuperaba la copia. Revisá la configuración y volvé a intentar.");
  };
  if (navigator.locks) await navigator.locks.request("ChuchoTriz:restore-preferences", restore);
  else await restore();
}
