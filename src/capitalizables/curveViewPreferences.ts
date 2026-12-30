import { useEffect, useRef, useState } from "react";
import { getMatchingStorage } from "../storageSelection";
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
const comparisonMode = choice(["average", "session"], "average");

function manualSettlement(value: unknown) {
  const saved = value as Partial<Record<"session" | "settlement" | "revision", unknown>> | null | undefined;
  return { session: date(saved?.session), settlement: date(saved?.settlement), revision: typeof saved?.revision === "string" ? saved.revision : "" };
}

export function enterManualSettlement(session: string, settlement: string) {
  return { session, settlement, revision: crypto.randomUUID() };
}

function bondSort(value: unknown) {
  if (!value || typeof value !== "object" || !("column" in value) || !("direction" in value)) return null;
  const column = bondColumns.find(([key]) => key === value.column)?.[0];
  const { direction } = value;
  if (!column || (direction !== "asc" && direction !== "desc")) return null;
  return { column, direction } as const;
}

const readers = {
  section: choice(["capitalizables", "bonds", "cer", "inflation", "futures"], "capitalizables"),
  manualSettlement,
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
  usdCurrency: choice(bondMarkets, "USD"),
  usdSelected: selection("AL30"),
  usdSort: bondSort,
};
type Key = keyof typeof readers;
type VisibilityKey = "cerHiddenGroups" | "usdHiddenGroups" | "usdHiddenBonds";
type Settings = { [K in Key]: ReturnType<typeof readers[K]> } & Record<VisibilityKey, string[]> & {
  manualFixings: Record<string, string>;
};
export type CurveViewProps = {
  settings: Settings;
  update: <K extends Key>(key: K, value: Settings[K] | ((current: Settings[K]) => Settings[K])) => void;
  setHidden: (key: VisibilityKey, id: string, hidden: boolean) => void;
};

const prefix = "curveView:";
const fixingPrefix = `${prefix}cerFixing:`;
const storageKey = (key: Key | VisibilityKey) => prefix + key;
const settlementKey = storageKey("manualSettlement");
const fields = Object.keys(readers) as Key[];

export function manualFixingKey(session: string, settlement: string, revision: string) {
  return `${fixingPrefix}${session}:${settlement}:${revision}`;
}

export type SetManualFixing = (session: string, settlement: string, revision: string | undefined, value: string) => void;

function readHidden(values: Record<string, unknown>, key: VisibilityKey) {
  const previous = values[storageKey(key)];
  const hidden = new Set<string>(Array.isArray(previous) ? previous.filter(id => typeof id === "string") : []);
  const itemPrefix = storageKey(key) + ":";
  for (const [name, value] of Object.entries(values)) {
    if (!name.startsWith(itemPrefix)) continue;
    const id = name.slice(itemPrefix.length);
    if (value === true) hidden.add(id);
    else if (value === false) hidden.delete(id);
  }
  return [...hidden];
}

export function readCurveViewPreferences(values: Record<string, unknown>): Settings {
  const saved = Object.fromEntries(fields.map(key => [key, readers[key](values[storageKey(key)])])) as Pick<Settings, Key>;
  const manualFixings = Object.fromEntries(Object.entries(values).flatMap(([key, value]) =>
    key.startsWith(fixingPrefix) && validDate(value) ? [[key, value]] : []));
  return { ...saved, cerHiddenGroups: readHidden(values, "cerHiddenGroups"), usdHiddenGroups: readHidden(values, "usdHiddenGroups"),
    usdHiddenBonds: readHidden(values, "usdHiddenBonds"), manualFixings };
}

export function useCurveViewPreferences() {
  const latest = useRef<Settings>(undefined);
  const [settings, setSettings] = useState<Settings>();
  const [issue, setIssue] = useState("");
  useEffect(() => {
    let current = true;
    const pending: Record<string, unknown> = {};
    function apply(values: Record<string, unknown>) {
      latest.current = readCurveViewPreferences({ ...values, ...pending });
      setSettings(latest.current);
    }
    function onChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
      if (area !== "local") return;
      const shared = Object.keys(changes).filter(key => key === settlementKey || key.startsWith(fixingPrefix));
      if (!shared.length) return;
      const previous = latest.current;
      if (!previous) {
        for (const key of shared) pending[key] = changes[key].newValue;
        return;
      }
      const manualFixings = { ...previous.manualFixings };
      for (const key of shared) {
        if (key.startsWith(fixingPrefix)) manualFixings[key] = date(changes[key].newValue);
      }
      latest.current = { ...previous, manualFixings,
        manualSettlement: changes[settlementKey] ? manualSettlement(changes[settlementKey].newValue) : previous.manualSettlement };
      setSettings(latest.current);
    }
    async function load() {
      try {
        const values = await getMatchingStorage(chrome.storage.local, key => key.startsWith(prefix));
        if (current) apply(values);
      } catch {
        if (current) {
          apply({});
          setIssue("No se pudieron recuperar los ajustes de las curvas.");
        }
      }
    }
    chrome.storage.onChanged.addListener(onChanged);
    void load();
    return () => { current = false; chrome.storage.onChanged.removeListener(onChanged); };
  }, []);

  async function save(key: string, value: unknown) {
    try {
      await chrome.storage.local.set({ [key]: value });
    } catch {
      setIssue("No se pudo guardar un ajuste de las curvas.");
    }
  }

  const update: CurveViewProps["update"] = (key, change) => {
    const previous = latest.current;
    if (!previous) return;
    const value = typeof change === "function" ? change(previous[key]) : change;
    if (value === previous[key]) return;
    latest.current = { ...previous, [key]: value };
    setSettings(latest.current);
    void save(storageKey(key), value);
  };

  const setHidden: CurveViewProps["setHidden"] = (key, id, hidden) => {
    const previous = latest.current;
    if (!previous || previous[key].includes(id) === hidden) return;
    const list = hidden ? [...previous[key], id] : previous[key].filter(item => item !== id);
    latest.current = { ...previous, [key]: list };
    setSettings(latest.current);
    // Each choice has its own key so independent edits from open Matriz tabs survive.
    void save(`${storageKey(key)}:${id}`, hidden);
  };

  const setManualFixing: SetManualFixing = (session, settlement, revision, value) => {
    const previous = latest.current;
    if (!previous) return;
    const active = previous.manualSettlement;
    if (revision !== undefined && (active.session !== session || active.settlement !== settlement || active.revision !== revision)) return;
    const key = manualFixingKey(session, settlement, revision ?? "");
    if (value === (previous.manualFixings[key] ?? "")) return;
    // A tab editing an earlier settlement can only write that revision's fixing.
    latest.current = { ...previous, manualFixings: { ...previous.manualFixings, [key]: value } };
    setSettings(latest.current);
    void save(key, value);
  };

  return { settings, update, setHidden, setManualFixing, issue };
}
