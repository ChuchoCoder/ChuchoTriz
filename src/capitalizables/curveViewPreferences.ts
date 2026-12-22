import { useEffect, useRef, useState } from "react";
import { bondMarkets } from "./bonds";
import { validDate } from "./calendar";

export const bondColumns = [
  ["show", "Gráfico"], ["ticker", "Especie"], ["price", "Precio por VNO 100"], ["change", "Var. diaria %"],
  ["tir", "TIR USD"], ["duration", "Duración"], ["nextPayment", "Próximo pago"], ["maturity", "Vencimiento"], ["status", "Estado"],
] as const;

function choice<T extends string>(options: readonly T[], fallback: T) {
  return (value: unknown) => options.find(option => option === value) ?? fallback;
}

const enabled = (value: unknown) => value !== false;
const date = (value: unknown) => validDate(value) ? value : "";
const selection = (fallback = "") => (value: unknown) => typeof value === "string" ? value : fallback;
const hidden = (value: unknown): string[] => Array.isArray(value) ? value.filter(item => typeof item === "string") : [];
const comparisonMode = choice(["average", "session"], "average");

function bondSort(value: unknown) {
  if (!value || typeof value !== "object" || !("column" in value) || !("direction" in value)) return null;
  const column = bondColumns.find(([key]) => key === value.column)?.[0];
  const { direction } = value;
  if (!column || (direction !== "asc" && direction !== "desc")) return null;
  return { column, direction } as const;
}

const readers = {
  section: choice(["capitalizables", "bonds", "cer", "futures"], "capitalizables"),
  lettersComparing: enabled,
  lettersMode: comparisonMode,
  lettersAverageStart: date,
  lettersHistoricalDay: date,
  lettersSelected: selection(),
  cerComparing: enabled,
  cerMode: comparisonMode,
  cerAverageStart: date,
  cerHistoricalDay: date,
  cerSelected: selection(),
  cerHiddenGroups: hidden,
  usdCurrency: choice(bondMarkets, "USD"),
  usdHiddenGroups: hidden,
  usdHiddenBonds: hidden,
  usdSelected: selection("AL30"),
  usdSort: bondSort,
};
type Key = keyof typeof readers;
type Settings = { [K in Key]: ReturnType<typeof readers[K]> };
export type CurveViewProps = {
  settings: Settings;
  update: <K extends Key>(key: K, value: Settings[K] | ((current: Settings[K]) => Settings[K])) => void;
};

const storageKey = (key: Key) => `curveView:${key}`;
const fields = Object.keys(readers) as Key[];
const storageKeys = fields.map(storageKey);

export function readCurveViewPreferences(values: Record<string, unknown>): Settings {
  return Object.fromEntries(fields.map(key => [key, readers[key](values[storageKey(key)])])) as Settings;
}

export function useCurveViewPreferences() {
  const latest = useRef<Settings>(undefined);
  const [settings, setSettings] = useState<Settings>();
  const [issue, setIssue] = useState("");
  useEffect(() => {
    let current = true;
    function apply(values: Record<string, unknown>) {
      latest.current = readCurveViewPreferences(values);
      setSettings(latest.current);
    }
    async function load() {
      try {
        const values = await chrome.storage.local.get(storageKeys);
        if (current) apply(values);
      } catch {
        if (current) {
          apply({});
          setIssue("No se pudieron recuperar los ajustes de las curvas.");
        }
      }
    }
    void load();
    return () => { current = false; };
  }, []);

  const update: CurveViewProps["update"] = async (key, change) => {
    const previous = latest.current;
    if (!previous) return;
    const value = typeof change === "function" ? change(previous[key]) : change;
    if (value === previous[key]) return;
    latest.current = { ...previous, [key]: value };
    setSettings(latest.current);
    try {
      await chrome.storage.local.set({ [storageKey(key)]: value });
    } catch {
      setIssue("No se pudo guardar un ajuste de las curvas.");
    }
  };

  return { settings, update, issue };
}
