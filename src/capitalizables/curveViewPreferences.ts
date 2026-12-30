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

function automaticCerFixing(value: unknown) {
  const saved = value as Partial<Record<"session" | "settlement" | "fixing", unknown>> | null | undefined;
  return { session: date(saved?.session), settlement: date(saved?.settlement), fixing: date(saved?.fixing) };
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
  automaticCerFixing,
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
  manualFixing: string;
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
const automaticFixingKey = storageKey("automaticCerFixing");
const fields = Object.keys(readers) as Key[];
// Keep write order when Curva y tabla is closed and reopened in the same tab.
let manualWrites = Promise.resolve();

function manualFixingKey(settlement: Settings["manualSettlement"]) {
  return settlement.revision && settlement.settlement ? `${fixingPrefix}${settlement.revision}` : undefined;
}

function sameSettlement(left: Settings["manualSettlement"], right: Settings["manualSettlement"] | undefined) {
  return right?.revision === left.revision && right.session === left.session && right.settlement === left.settlement;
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
  const fixingKey = manualFixingKey(saved.manualSettlement);
  return { ...saved, cerHiddenGroups: readHidden(values, "cerHiddenGroups"), usdHiddenGroups: readHidden(values, "usdHiddenGroups"),
    usdHiddenBonds: readHidden(values, "usdHiddenBonds"), manualFixing: fixingKey ? date(values[fixingKey]) : "" };
}

async function discardFixings(keys: string[]) {
  if (!keys.length) return;
  try { await chrome.storage.local.remove(keys); } catch { /* Obsolete dates are ignored on read. */ }
}

async function readDateBaseline(keys: string | string[]) {
  try { return await chrome.storage.local.get(keys); } catch { return undefined; }
}

export function useCurveViewPreferences() {
  const latest = useRef<Settings>(undefined);
  const settlementEdit = useRef<Settings["manualSettlement"]>(undefined);
  const fixingEdit = useRef<{ key: string }>(undefined);
  const savedSettlement = useRef<Settings["manualSettlement"]>(undefined);
  const savedFixing = useRef<{ key: string | undefined; value: string }>(undefined);
  const settlementRead = useRef(0);
  const fixingRead = useRef(0);
  const [settings, setSettings] = useState<Settings>();
  const [issue, setIssue] = useState("");
  useEffect(() => {
    let current = true;
    const pending: Record<string, unknown> = {};
    function apply(values: Record<string, unknown>) {
      latest.current = readCurveViewPreferences({ ...values, ...pending });
      setSettings(latest.current);
      savedSettlement.current = latest.current.manualSettlement;
      savedFixing.current = { key: manualFixingKey(latest.current.manualSettlement), value: latest.current.manualFixing };
      const activeKey = manualFixingKey(manualSettlement(values[settlementKey]));
      // A fixing is saved only after its unique settlement revision has been committed.
      // A previously committed revision can never become active again.
      void discardFixings(Object.keys(values).filter(key => key.startsWith(fixingPrefix) && key !== activeKey));
    }
    function onChanged(changes: Record<string, chrome.storage.StorageChange>, area: string) {
      if (area !== "local") return;
      const previous = latest.current;
      if (!previous) {
        for (const [key, change] of Object.entries(changes)) {
          if (key === settlementKey || key === automaticFixingKey || key.startsWith(fixingPrefix)) pending[key] = change.newValue;
        }
        return;
      }
      const fixingKey = manualFixingKey(previous.manualSettlement);
      const automaticChange = changes[automaticFixingKey];
      if (automaticChange) {
        latest.current = { ...previous, automaticCerFixing: automaticCerFixing(automaticChange.newValue) };
        setSettings(latest.current);
      }
      if (changes[settlementKey]) void refreshSettlement();
      if (fixingKey && changes[fixingKey]) void refreshFixing(fixingKey);
    }
    async function refreshSettlement() {
      const read = ++settlementRead.current;
      try {
        await manualWrites;
        if (!current || read !== settlementRead.current || settlementEdit.current) return;
        const values = await chrome.storage.local.get(settlementKey);
        const previous = latest.current;
        if (!current || read !== settlementRead.current || settlementEdit.current || !previous) return;
        const settlement = manualSettlement(values[settlementKey]);
        // Do not replace an unsaved local edit with an unchanged value from storage.
        if (sameSettlement(settlement, savedSettlement.current)) return;
        savedSettlement.current = settlement;
        if (sameSettlement(settlement, previous.manualSettlement)) return;
        fixingEdit.current = undefined;
        const key = manualFixingKey(settlement);
        savedFixing.current = { key, value: "" };
        latest.current = { ...previous, manualSettlement: settlement, manualFixing: "" };
        setSettings(latest.current);
        if (key) void refreshFixing(key);
      } catch {
        if (current && read === settlementRead.current) setIssue("No se pudo recuperar la liquidación guardada.");
      }
    }
    async function refreshFixing(key: string) {
      const read = ++fixingRead.current;
      try {
        await manualWrites;
        if (!current || read !== fixingRead.current || fixingEdit.current?.key === key) return;
        // A delayed notification may describe a value that has already been replaced.
        const values = await chrome.storage.local.get(key);
        const previous = latest.current;
        if (!current || read !== fixingRead.current || fixingEdit.current?.key === key || !previous || manualFixingKey(previous.manualSettlement) !== key) return;
        const value = date(values[key]);
        if (savedFixing.current?.key === key && savedFixing.current.value === value) return;
        savedFixing.current = { key, value };
        if (value === previous.manualFixing) return;
        latest.current = { ...previous, manualFixing: value };
        setSettings(latest.current);
      } catch {
        if (current && read === fixingRead.current) setIssue("No se pudo recuperar la fecha CER guardada.");
      }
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
      return true;
    } catch {
      setIssue("No se pudo guardar un ajuste de las curvas.");
      return false;
    }
  }

  const update: CurveViewProps["update"] = (key, change) => {
    const previous = latest.current;
    if (!previous) return;
    const value = typeof change === "function" ? change(previous[key]) : change;
    if (value === previous[key]) return;
    if (key === "manualSettlement") {
      const edit = manualSettlement(value);
      const oldFixingKey = previous.manualFixing ? manualFixingKey(previous.manualSettlement) : undefined;
      const lastSaved = savedSettlement.current;
      const baselineRead = readDateBaseline(settlementKey);
      settlementEdit.current = edit;
      fixingEdit.current = undefined;
      settlementRead.current++;
      fixingRead.current++;
      latest.current = { ...previous, manualSettlement: edit, manualFixing: "" };
      setSettings(latest.current);
      manualWrites = manualWrites.then(async () => {
        if (settlementEdit.current !== edit) return;
        try {
          if (!(await save(settlementKey, edit))) {
            const baseline = await baselineRead;
            if (settlementEdit.current === edit && savedSettlement.current === lastSaved && baseline) {
              savedSettlement.current = manualSettlement(baseline[settlementKey]);
            }
            return;
          }
          savedSettlement.current = edit;
          savedFixing.current = { key: manualFixingKey(edit), value: "" };
          if (oldFixingKey) void discardFixings([oldFixingKey]);
        } finally {
          if (settlementEdit.current === edit) settlementEdit.current = undefined;
        }
      });
      return;
    }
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
    if (revision === undefined) {
      update("automaticCerFixing", { session, settlement, fixing: value });
      return;
    }
    const previous = latest.current;
    if (!previous) return;
    const active = previous.manualSettlement;
    const key = manualFixingKey(active);
    if (!key || active.session !== session || active.settlement !== settlement || active.revision !== revision || value === previous.manualFixing) return;
    const edit = { key };
    const lastSaved = savedFixing.current;
    const baselineRead = readDateBaseline([settlementKey, key]);
    fixingEdit.current = edit;
    fixingRead.current++;
    latest.current = { ...previous, manualFixing: value };
    setSettings(latest.current);
    manualWrites = manualWrites.then(async () => {
      if (fixingEdit.current !== edit) return;
      try {
        const storage = chrome.storage.local;
        const currentRevision = async () => manualSettlement((await storage.get(settlementKey))[settlementKey]).revision;
        if ((await currentRevision()) !== revision || fixingEdit.current !== edit) return;
        if (value) await storage.set({ [key]: value });
        else await storage.remove(key);
        savedFixing.current = { key, value };
        if ((await currentRevision()) !== revision) void discardFixings([key]);
      } catch {
        const baseline = await baselineRead;
        if (fixingEdit.current === edit && savedFixing.current === lastSaved && baseline &&
            manualSettlement(baseline[settlementKey]).revision === revision) {
          savedFixing.current = { key, value: date(baseline[key]) };
        }
        setIssue("No se pudo guardar un ajuste de las curvas.");
      } finally {
        if (fixingEdit.current === edit) fixingEdit.current = undefined;
      }
    });
  };

  return { settings, update, setHidden, setManualFixing, issue };
}
