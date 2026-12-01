import { useEffect, useState } from "react";
import { readPreference, type Preference } from "./model";

const prefix = "Capitalizables:";
export const maximumInstruments = 80;
const defaults: Preference[] = [
  { ticker: "T15E7", maturity: "2027-01-15", rescue: 161.10, rescueBasis: 100 },
  { ticker: "S29E7", maturity: "2027-01-29", rescue: 111.68, rescueBasis: 100 },
  { ticker: "S16F7", maturity: "2027-02-16", rescue: 105.67, rescueBasis: 100 },
  { ticker: "S26F7", maturity: "2027-02-26", rescue: 108.37, rescueBasis: 100 },
  { ticker: "T30A7", maturity: "2027-04-30", rescue: 157.34, rescueBasis: 100 },
  { ticker: "T31Y7", maturity: "2027-05-31", rescue: 151.56, rescueBasis: 100 },
  { ticker: "T30J7", maturity: "2027-06-30", rescue: 156.04, rescueBasis: 100 },
  { ticker: "S16L7", maturity: "2027-07-16", rescue: 120.44, rescueBasis: 100 },
];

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
        const saved = new Set(found.map(item => item.ticker));
        for (const item of defaults) {
          if (found.length >= maximumInstruments) break;
          if (!saved.has(item.ticker) && values[prefix + item.ticker] !== null) found.push(item);
        }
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
  // Persist the removal so the default does not return on the next open.
  if (defaults.some(item => item.ticker === ticker)) {
    await chrome.storage.local.set({ [prefix + ticker]: null });
  } else {
    await chrome.storage.local.remove(prefix + ticker);
  }
}
