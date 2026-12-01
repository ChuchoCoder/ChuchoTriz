import { useEffect, useState } from "react";
import { readPreference, type Preference } from "./model";

const prefix = "Capitalizables:";
export const maximumInstruments = 80;

export function useCapitalizablesPreferences() {
  const [items, setItems] = useState<Preference[]>();
  const [issue, setIssue] = useState("");
  useEffect(() => {
    let version = 0;
    let disposed = false;
    const read = async () => {
      const thisRead = ++version;
      try {
        const values = await chrome.storage.local.get(null);
        if (disposed || version !== thisRead) return;
        const found = Object.entries(values).flatMap(([key, value]) => {
          if (!key.startsWith(prefix)) return [];
          return readPreference(value, key.slice(prefix.length)) ?? [];
        });
        setItems(found.sort((left, right) => left.ticker.localeCompare(right.ticker)));
        setIssue("");
      } catch {
        if (!disposed && version === thisRead) setIssue("No se pudo leer la configuración de capitalizables.");
      }
    };
    const change = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && Object.keys(changes).some(key => key.startsWith(prefix))) void read();
    };
    chrome.storage.onChanged.addListener(change);
    void read();
    return () => { disposed = true; chrome.storage.onChanged.removeListener(change); };
  }, []);

  return { items, issue };
}

export async function saveCapitalizable(preference: Preference) {
  await chrome.storage.local.set({ [prefix + preference.ticker]: preference });
}

export async function removeCapitalizable(ticker: string) {
  await chrome.storage.local.remove(prefix + ticker);
}
