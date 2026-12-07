import { useEffect, useRef, useState } from "react";

export const sidebarShortcutsKey = "ChuchoTrizSidebarShortcuts";
export const quickQuantitiesKey = "QuickQuantitiesEnabled";
export const positionProjectionKey = "TicketPositionProjectionEnabled";

export function useBooleanPreference(key: string, defaultEnabled: boolean) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(0);

  useEffect(() => {
    let disposed = false;
    const initialRevision = revision.current;
    const read = (value: unknown) => typeof value === "boolean" ? value : defaultEnabled;
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local" || !(key in changes)) return;
      revision.current++;
      setEnabled(read(changes[key].newValue));
      setError("");
    };
    chrome.storage.onChanged.addListener(changed);
    void chrome.storage.local.get(key).then(values => {
      if (!disposed && revision.current === initialRevision) setEnabled(read(values[key]));
    }, () => {
      if (disposed || revision.current !== initialRevision) return;
      setEnabled(defaultEnabled);
      setError("No se pudo leer la preferencia. Volvé a intentar.");
    });
    return () => { disposed = true; chrome.storage.onChanged.removeListener(changed); };
  }, [key, defaultEnabled]);

  async function save(next: boolean) {
    const beforeSave = revision.current;
    setSaving(true);
    setError("");
    try {
      await chrome.storage.local.set({ [key]: next });
      if (revision.current === beforeSave) setEnabled(next);
    } catch {
      setError("No se pudo guardar la preferencia. Volvé a intentar.");
    } finally {
      setSaving(false);
    }
  }

  return { enabled, saving, error, save };
}
