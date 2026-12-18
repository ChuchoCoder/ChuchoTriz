import type { PresetBook } from "./PresetBook";
import { samePresetPriority } from "./presetPriority";
import { getMatchingStorage } from "./storageSelection";

const plainKeys = ["InstrumentPresets", "TicketPositionVisible", "ChuchoTrizSidebarShortcuts",
  "OptionsOperationsLocale", "OptionsOperationsNumberLocale", "OptionsOperationsDateLocale"];
const autocomplete = /^AutocompleteInstrument:.+$/s;
export const copiedPreference = (key: string) => plainKeys.includes(key) || autocomplete.test(key);
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const positiveInteger = (value: unknown) => typeof value === "number" && Number.isSafeInteger(value) && value > 0;

function validBook(value: unknown): value is PresetBook {
  if (!object(value)) return false;
  return Object.entries(value).every(([ticker, entries]) =>
    /^[^\d/\s]\S*$/.test(ticker) &&
    Array.isArray(entries) && entries.every(item => {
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

function normalizeBook(book: PresetBook): PresetBook {
  // The lookup uses the insertion order of tickers with an equally close match.
  return Object.fromEntries(Object.entries(book).map(([ticker, presets]) => [ticker,
    presets.map(({ cantidad, mostrar, sumar }) => sumar ? { cantidad, mostrar, sumar } : { cantidad, mostrar }),
  ]));
}

export function validatePreferences(value: unknown): Record<string, unknown> {
  if (!object(value)) throw Error("La copia de preferencias tiene un formato inválido.");
  const entries: [string, unknown][] = [];
  for (const key of Object.keys(value).sort()) {
    const entry = value[key];
    if (key === "InstrumentPresets") {
      if (!validBook(entry)) throw Error("Revisá las cantidades rápidas. Hay un preset con una cantidad, un divisor o un formato inválido.");
      entries.push([key, normalizeBook(entry)]);
      continue;
    } else if (key.startsWith("OptionsOperations") && copiedPreference(key)) {
      if (entry !== "auto" && entry !== "es-AR" && entry !== "en-US") throw Error("Revisá los formatos de fecha y números.");
    } else if (!copiedPreference(key) || typeof entry !== "boolean") {
      throw Error("La copia de preferencias tiene un interruptor o un campo inválido.");
    }
    entries.push([key, entry]);
  }
  return Object.fromEntries(entries);
}

export type PreferenceWrite =
  | { type: "preferences:restore"; snapshot: unknown }
  | { type: "preferences:save-book"; expected: unknown; book: PresetBook };

type PreferenceWriteResult = { saved: boolean; book?: PresetBook };
let writes: Promise<unknown> = Promise.resolve();

function sameEntries(a: PresetBook, b: PresetBook) {
  const entries = Object.entries(normalizeBook(a)), normalized = normalizeBook(b);
  return entries.length === Object.keys(b).length && entries.every(([key, entry]) =>
    Object.hasOwn(normalized, key) && JSON.stringify(entry) === JSON.stringify(normalized[key]));
}

function sameBook(a: unknown, b: unknown) {
  if (!validBook(a) || !validBook(b)) return JSON.stringify(a) === JSON.stringify(b);
  return sameEntries(a, b) && samePresetPriority(a, b);
}

async function restore(snapshot: unknown) {
  const restored = validatePreferences(snapshot);
  let local = await getMatchingStorage(chrome.storage.local, copiedPreference);
  for (let attempt = 0; attempt < 2; attempt++) {
    const managed = new Set([...plainKeys, ...Object.keys(local).filter(key => autocomplete.test(key))]);
    // A ticker preference can still be edited directly from another tab.
    const update = { ...Object.fromEntries([...managed].map(key => [key, null])), ...restored };
    await chrome.storage.local.set(update);
    local = await getMatchingStorage(chrome.storage.local, copiedPreference);
    const storedBook = local.InstrumentPresets, requestedBook = restored.InstrumentPresets;
    if (Object.hasOwn(restored, "InstrumentPresets")) {
      if (!validBook(storedBook) || !validBook(requestedBook) || !sameEntries(storedBook, requestedBook)) break;
      if (!samePresetPriority(storedBook, requestedBook)) {
        throw Error("Se aplicó la copia, pero cambió el orden de los tickers que comparten prefijo. Revisá las cantidades rápidas.");
      }
    }
    const matches = Object.entries(restored).every(([key, entry]) =>
      key === "InstrumentPresets" || local[key] === entry);
    if (!matches) break;
    if (!Object.keys(local).some(key => local[key] !== null && !Object.hasOwn(restored, key))) return;
  }
  throw Error("Otra edición cambió las preferencias mientras se recuperaba la copia. Revisá la configuración y volvé a intentar.");
}

export function applyPreferenceWrite(message: unknown): Promise<PreferenceWriteResult> {
  const next = writes.then(async (): Promise<PreferenceWriteResult> => {
    if (object(message) && message.type === "preferences:restore") {
      await restore(message.snapshot);
      return { saved: true };
    }
    if (!object(message) || message.type !== "preferences:save-book" || !validBook(message.book) || !("expected" in message)) {
      throw Error("La escritura de preferencias tiene un formato inválido.");
    }
    const { InstrumentPresets } = await chrome.storage.local.get("InstrumentPresets");
    if (!sameBook(InstrumentPresets ?? null, message.expected)) return { saved: false };
    await chrome.storage.local.set({ InstrumentPresets: message.book });
    const saved = (await chrome.storage.local.get("InstrumentPresets")).InstrumentPresets;
    return validBook(saved) && sameEntries(saved, message.book) ? { saved: true, book: saved } : { saved: false };
  });
  writes = next.catch(() => undefined);
  return next;
}

export async function requestPreferenceWrite(message: PreferenceWrite): Promise<PreferenceWriteResult> {
  // The extension worker serializes writes across Matriz origins and the Options page.
  // The loopback fixture uses the same writer with its local storage emulator.
  if (!chrome.runtime?.id) {
    return navigator.locks ? navigator.locks.request("ChuchoTriz:preferences-write", () => applyPreferenceWrite(message)) :
      applyPreferenceWrite(message);
  }
  const reply = await chrome.runtime.sendMessage(message);
  if (typeof reply?.saved === "boolean") return reply;
  throw Error(typeof reply?.error === "string" ? reply.error : "No se pudo completar la escritura de preferencias.");
}
