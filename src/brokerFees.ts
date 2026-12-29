import { useEffect, useState } from "react";

export const categories = {
  equity: "Acciones y CEDEARs", options: "Opciones", debt: "Renta fija", futures: "Futuros",
};
export type BrokerFees = Record<keyof typeof categories, number>;
export const zeroFees: BrokerFees = { equity: 0, options: 0, debt: 0, futures: 0 };
export const feeGroups = Object.keys(categories) as (keyof BrokerFees)[];
export const feeKey = () => "BrokerFeesV1:" + location.origin;

export function feeCategory(cfi?: string): keyof BrokerFees | undefined {
  if (/^O[CP]/.test(cfi ?? "")) return "options";
  if (/^E[SM]/.test(cfi ?? "")) return "equity";
  if (/^D/.test(cfi ?? "")) return "debt";
  if (/^F/.test(cfi ?? "")) return "futures";
}

export function brokerPercent(fees: BrokerFees, cfi?: string) {
  const group = feeCategory(cfi);
  return group ? fees[group] : 0;
}

export function parseBrokerFees(value: unknown): BrokerFees | undefined {
  if (!value || typeof value !== "object") return;
  const rates = { ...zeroFees };
  for (const group of feeGroups) {
    const raw = (value as Record<string, unknown>)[group];
    const n = typeof raw === "string" && /^\d+(?:[.,]\d+)?$/.test(raw.trim()) ? Number(raw.replace(",", ".")) : raw;
    if (typeof n !== "number" || !Number.isFinite(n) || n < 0 || n >= 100) return;
    rates[group] = n;
  }
  return rates;
}

/** Re-read untouched categories before saving. A failed read must never erase existing rates. */
export async function saveBrokerFees(draft: Partial<Record<keyof BrokerFees, string>>) {
  const key = feeKey();
  const stored = (await chrome.storage.local.get(key))[key];
  const current = stored === undefined ? zeroFees : parseBrokerFees(stored);
  const next = current && parseBrokerFees({ ...current, ...draft });
  if (!next) throw new Error("Comisiones guardadas inválidas");
  await chrome.storage.local.set({ [key]: next });
}

export function useBrokerFees() {
  const [state, set] = useState({ rates: zeroFees, ready: false, error: "" });
  useEffect(() => {
    let disposed = false, changed = false;
    const key = feeKey();
    const read = (value: unknown) => {
      const rates = value === undefined ? zeroFees : parseBrokerFees(value);
      set({ rates: rates ?? zeroFees, ready: true, error: rates ? "" : "No se pudo leer la comisión. Se estima con ALyC 0%." });
    };
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local" || !(key in changes)) return;
      changed = true;
      read(changes[key].newValue);
    };
    const storage = globalThis.chrome?.storage;
    storage?.onChanged?.addListener(listener);
    void (async () => {
      try {
        const stored = await storage?.local?.get(key);
        if (!disposed && !changed) read(stored?.[key]);
      } catch {
        if (!disposed && !changed) read(null);
      }
    })();
    return () => { disposed = true; storage?.onChanged?.removeListener(listener); };
  }, []);
  return state;
}
