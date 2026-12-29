import { useEffect, useRef, useState } from "react";
import type { Contract } from "./market";
import { comparablePair, DEFAULT_RADAR_SIZE, positive, uniqueBases, type Bias, type DailyMetric, type OptionKind } from "./optionBases";

export const proportions = [1, 1.5, 2, 2.5, 3, 4];
export const radarSizes = [6, 8, 10, 12];
type Chain = { underlyingId?: string; expiration?: string };
export type BasisPreferences = Chain & {
  view: "radar" | "history" | "curve" | "volume"; kind: OptionKind; bias: Bias;
  radarSource: "auto" | "book" | "last" | "close";
  size: number | "all"; anchor?: number; custom?: number[]; fees: string; fixedFees?: true;
  selection?: string; comparison?: string[]; featured?: number; filter?: number;
  metric: DailyMetric; period: "24" | "all"; ratio: number; inverse: number;
  source: "book" | "close"; curveDay: "today" | number; comparisonDay?: number | "off"; changes: boolean;
};

export const defaults: BasisPreferences = {
  view: "radar", radarSource: "auto", kind: "call", bias: "up", size: DEFAULT_RADAR_SIZE, fees: "0",
  metric: "fill", period: "24", ratio: 1.5, inverse: 1.5,
  source: "close", curveDay: "today", changes: false,
};

export const clearStrikes = { anchor: undefined, custom: undefined, selection: undefined,
  comparison: undefined, featured: undefined, filter: undefined };

function day(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value % 86400000 === 0;
}

export function parsePreferences(raw: unknown): BasisPreferences {
  if (!raw || typeof raw !== "object") return defaults;
  const s = raw as Partial<BasisPreferences>;
  const ratio = (n?: number) => n !== undefined && proportions.includes(n) ? n : defaults.ratio;
  const metric = s.metric;
  return {
    view: s.view === "history" || s.view === "curve" || s.view === "volume" ? s.view : "radar",
    radarSource: s.radarSource === "book" || s.radarSource === "last" || s.radarSource === "close" ? s.radarSource : "auto",
    kind: s.kind === "put" ? "put" : "call", bias: s.bias === "down" ? "down" : "up",
    size: s.size === "all" || typeof s.size === "number" && radarSizes.includes(s.size) ? s.size : defaults.size,
    ...(s.fixedFees === true && { fixedFees: true }),
    fees: typeof s.fees === "string" && Number.isFinite(Number(s.fees)) && Number(s.fees) >= 0 ? String(Number(s.fees)) : "0",
    metric: metric === "relative" || metric === "price" || metric === "ratio" || metric === "inverse" ? metric : "fill",
    period: s.period === "all" ? "all" : "24", ratio: ratio(s.ratio), inverse: ratio(s.inverse),
    source: s.source === "book" ? "book" : "close", changes: s.changes === true,
    curveDay: day(s.curveDay) ? s.curveDay : "today",
    comparisonDay: day(s.comparisonDay) || s.comparisonDay === "off" ? s.comparisonDay : undefined,
    underlyingId: typeof s.underlyingId === "string" && s.underlyingId ? s.underlyingId : undefined,
    expiration: typeof s.expiration === "string" && /^\d{8}$/.test(s.expiration) ? s.expiration : undefined,
    custom: Array.isArray(s.custom) ? [...new Set(s.custom.filter(positive))] : undefined,
    anchor: positive(s.anchor) ? s.anchor : undefined, featured: positive(s.featured) ? s.featured : undefined,
    filter: positive(s.filter) ? s.filter : undefined,
    selection: typeof s.selection === "string" ? s.selection : undefined,
    comparison: Array.isArray(s.comparison) ? [...new Set(s.comparison.filter(key => typeof key === "string"))].slice(0, 3) : undefined,
  };
}

// Automatic rollover prefers a tradable pair. Keep single strikes available to the curve.
export function nextExpiration(chain: readonly Contract[], kind: OptionKind) {
  const groups = new Map<string, Contract[]>();
  for (const contract of chain) {
    if (contract.kind !== kind) continue;
    const group = groups.get(contract.expiration);
    if (group) group.push(contract);
    else groups.set(contract.expiration, [contract]);
  }
  const dates = [...groups.keys()].sort();
  return dates.find(date => {
    const bases = uniqueBases(groups.get(date)!, kind);
    return bases.some(low => bases.some(high => comparablePair(low, high)));
  }) ?? dates[0] ?? "";
}

// Resolve strikes against the current catalog. Option symbols can be reused across expirations.
export function forChain(saved: BasisPreferences, underlyingId: string, expiration: string, bases: readonly Contract[]): BasisPreferences {
  if (!underlyingId || !expiration) return saved;
  const current = { ...saved, underlyingId, expiration };
  if (saved.underlyingId !== underlyingId || saved.expiration !== expiration) {
    return { ...current, ...clearStrikes, curveDay: "today", comparisonDay: saved.comparisonDay === "off" ? "off" : undefined };
  }
  const contracts = new Map(bases.map(item => [item.strike, item]));
  const strike = (n?: number) => n !== undefined && contracts.has(n) ? n : undefined;
  const valid = (key: string) => {
    const [a, b] = key.split("/").map(Number);
    return a < b && key === a + "/" + b && comparablePair(contracts.get(a), contracts.get(b));
  };
  const comparison = saved.comparison?.every(valid) ? saved.comparison : saved.comparison?.filter(valid);
  const custom = saved.custom?.every(n => contracts.has(n)) ? saved.custom : saved.custom?.filter(n => contracts.has(n));
  return { ...current, anchor: custom && custom.length < 2 ? undefined : strike(saved.anchor),
    featured: strike(saved.featured), filter: strike(saved.filter),
    custom: custom && custom.length >= 2 ? custom : undefined,
    selection: saved.selection && valid(saved.selection) ? saved.selection : undefined,
    comparison: saved.comparison?.length && !comparison?.length ? undefined : comparison };
}

export function useBasisPreferences() {
  const key = "OptionsBasesV1:" + location.origin;
  const [saved, setSaved] = useState<BasisPreferences>();
  const [issue, setIssue] = useState("");
  const pending = useRef(Promise.resolve());
  useEffect(() => {
    let mounted = true;
    async function read() {
      try {
        const data = await chrome.storage.local.get(key);
        if (mounted) setSaved(parsePreferences(data[key]));
      } catch {
        if (mounted) {
          setSaved(defaults);
          setIssue("No se pudo leer la configuración local de Entre bases.");
        }
      }
    }
    void read();
    return () => { mounted = false; };
  }, [key]);

  // Only explicit edits write preferences. Market ticks, temporary catalog gaps and
  // background tabs must never overwrite the last saved selection.
  function save(next?: BasisPreferences) {
    setSaved(next ?? defaults);
    pending.current = pending.current.then(async () => {
      try {
        if (next) await chrome.storage.local.set({ [key]: next });
        else await chrome.storage.local.remove(key);
        setIssue("");
      } catch {
        setIssue("No se pudo guardar la configuración local de Entre bases. Los cambios quedan en esta pestaña.");
      }
    });
  }
  return { saved: saved ?? defaults, ready: !!saved, save, issue };
}
