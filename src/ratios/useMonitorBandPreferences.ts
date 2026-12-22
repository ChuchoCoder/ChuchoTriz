import { useEffect, useRef, useState } from "react";
import type { MonitorBandPreferences } from "./dailyRatioHistory";

const defaults: MonitorBandPreferences = { mode: "moving", months: 1 };
const normalize = (value: unknown): MonitorBandPreferences => {
  const stored = value as Partial<MonitorBandPreferences> | undefined;
  return { mode: stored?.mode === "static" ? "static" : defaults.mode, months: stored?.months === 3 ? 3 : defaults.months };
};

export function useMonitorBandPreferences(scope?: string) {
  const key = scope && `RatioMonitorBandsV1:${scope}`;
  const [stored, setStored] = useState<{ key: string; value: MonitorBandPreferences; error?: string }>();
  const [saving, setSaving] = useState<string>();
  const currentKey = useRef(key), writes = useRef(new Set<string>());
  currentKey.current = key;
  useEffect(() => {
    if (!key) return;
    let closed = false, changed = false;
    const publish = (value: unknown, error?: string) => {
      if (!closed) setStored({ key, value: normalize(value), error });
    };
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && key in changes) { changed = true; publish(changes[key].newValue); }
    };
    chrome.storage.onChanged.addListener(listener);
    void chrome.storage.local.get(key).then(values => { if (!changed) publish(values[key]); })
      .catch(() => { if (!changed) publish(undefined, "No se pudo leer la configuración de bandas."); });
    return () => { closed = true; chrome.storage.onChanged.removeListener(listener); };
  }, [key]);

  const state = stored?.key === key ? stored : undefined;
  async function change<K extends keyof MonitorBandPreferences>(field: K, value: MonitorBandPreferences[K]) {
    if (!key || !state || state.value[field] === value || writes.current.has(key)) return;
    writes.current.add(key);
    setSaving(key);
    const save = async () => {
      const previous = normalize((await chrome.storage.local.get(key))[key]);
      if (currentKey.current !== key) return;
      await chrome.storage.local.set({ [key]: { ...previous, [field]: value } });
    };
    try { if (navigator.locks) await navigator.locks.request(key, save); else await save(); }
    catch {
      if (currentKey.current === key) setStored(previous => previous?.key === key
        ? { ...previous, error: "No se pudo guardar la configuración de bandas." } : previous);
    } finally {
      writes.current.delete(key);
      setSaving(previous => previous === key ? undefined : previous);
    }
  }
  return { value: state?.value ?? defaults, ready: !!state, busy: saving === key, error: state?.error, change };
}
