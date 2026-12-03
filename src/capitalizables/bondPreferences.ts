import { useEffect, useState } from "react";
import { bondCategoryLabels, bondMarkets, bonds, defaultMepPair, initialBonds, maximumBonds, type Bond, type CashFlow, type MepPair } from "./bonds";
import { validDate } from "./calendar";
import { isTicker, normalizeTicker } from "./model";

const instrumentPrefix = "BondCurve:instrument:";
const mepKey = "BondCurve:mep";
const defaults = new Map(bonds.map(bond => [bond.id, bond]));
const initialIds = new Set(initialBonds.map(bond => bond.id));
const catalogOrder = new Map(bonds.map((bond, index) => [bond.id, index]));
type Preferences = { items: Bond[]; excluded: Bond[]; mep: MepPair };
export type CashFlowRow = [date: string, interest: string, principal: string];

function nonnegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function validFlows(flows: unknown): flows is CashFlow[] {
  return Array.isArray(flows) &&
    flows.every((flow, index) => validDate(flow?.date) && nonnegative(flow.interest) && nonnegative(flow.principal) &&
      Number.isFinite(flow.interest + flow.principal) && flow.interest + flow.principal > 0 &&
      (index === 0 || flows[index - 1].date < flow.date)) &&
    flows.reduce((total, flow) => total + flow.principal, 0) <= 100 + 1e-8;
}

const decimal = (value: string) => /^(?:\d+(?:[.,]\d+)?|[.,]\d+)(?:[eE][+-]?\d+)?$/.test(value.trim())
  ? Number(value.trim().replace(",", ".")) : NaN;

export function readCashFlowRows(rows: CashFlowRow[]): CashFlow[] {
  const flows = rows.map(([date, interest, principal], index) => {
    const flow = { date, interest: decimal(interest), principal: decimal(principal) };
    if (!validFlows([flow])) throw Error(`Revisá el pago ${index + 1}. Completá la fecha, el interés y el capital.`);
    return flow;
  }).sort((a, b) => a.date.localeCompare(b.date));
  if (!validFlows(flows)) throw Error("Revisá las fechas repetidas y el capital total. La amortización puede sumar hasta 100 por VNO 100.");
  return flows;
}

export function readCashFlows(text: string): CashFlow[] {
  const rows = text.trim().split(/\r?\n/).filter(line => line.trim()).map((line, index): CashFlowRow => {
    const [date, interest, principal, ...rest] = line.split(/[;\t]/).map(part => part.trim());
    if (principal === undefined || rest.length) throw Error(`Revisá la fila ${index + 1}. Usá fecha AAAA-MM-DD, interés y capital.`);
    return [date, interest, principal];
  });
  return readCashFlowRows(rows);
}

function optionalSource(value: unknown): boolean {
  if (value === undefined || value === "") return true;
  if (typeof value !== "string" || value.length > 1000) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch { return false; }
}

function readBond(value: unknown, id: string): Bond | undefined {
  if (!value || typeof value !== "object" || !isTicker(id)) return;
  const item = value as Partial<Bond>;
  if (item.id !== id || typeof item.issuer !== "string" || !item.issuer.trim() || item.issuer.length > 100 ||
    !Object.hasOwn(bondCategoryLabels, item.category ?? "") || !item.species || typeof item.species !== "object" ||
    !validFlows(item.flows) || !optionalSource(item.source)) return;
  const species = Object.fromEntries(bondMarkets.flatMap(market => {
    const ticker = item.species?.[market];
    return typeof ticker === "string" && isTicker(ticker) ? [[market, ticker] as const] : [];
  }));
  if (!Object.keys(species).length || bondMarkets.some(market => item.species?.[market] && !species[market])) return;
  const preset = defaults.get(id);
  const law = item.law === "argentina" || item.law === "nueva-york" || item.law === null ? item.law
    : preset && overlapsSpecies({ species }, preset) ? preset.law : undefined;
  return { id, issuer: item.issuer, category: item.category!, ...(item.category === "soberano" && law !== undefined ? { law } : {}),
    species, flows: item.flows, source: item.source || undefined };
}

function readMep(value: unknown): MepPair | undefined {
  if (!value || typeof value !== "object") return;
  const candidate = value as Partial<MepPair>;
  if (typeof candidate.ars === "string" && typeof candidate.usd === "string" &&
    isTicker(candidate.ars) && isTicker(candidate.usd) && candidate.ars !== candidate.usd) {
    return { ars: candidate.ars, usd: candidate.usd };
  }
}

export function readBondPreferences(values: Record<string, unknown>): Preferences {
  const items: Bond[] = [], excluded: Bond[] = [];
  const reserved = [...initialBonds];
  const loaded = new Set<string>();
  function addPreset(preset: Bond, value: unknown) {
    loaded.add(preset.id);
    const record = value as { excluded?: unknown; bond?: unknown } | undefined | null;
    const removed = value === null || record?.excluded === true;
    const saved = readBond(removed ? record?.bond : value, preset.id);
    const item = saved && (removed || !reserved.some(other => other.id !== preset.id && overlapsSpecies(saved, other))) ? saved : preset;
    const omitted = removed || items.length >= maximumBonds || reserved.some(other => other.id !== preset.id && overlapsSpecies(item, other));
    if (!omitted || initialIds.has(item.id)) reserved.push(item);
    (omitted ? excluded : items).push(item);
  }
  for (const preset of initialBonds) {
    addPreset(preset, values[instrumentPrefix + preset.id]);
  }
  for (const [key, value] of Object.entries(values).sort(([a], [b]) => a.localeCompare(b))) {
    if (!key.startsWith(instrumentPrefix)) continue;
    const id = key.slice(instrumentPrefix.length);
    if (loaded.has(id)) continue;
    const preset = defaults.get(id);
    if (preset) {
      addPreset(preset, value);
      continue;
    }
    if (items.length >= maximumBonds) continue;
    const item = readBond(value, id);
    if (!item || reserved.some(other => overlapsSpecies(item, other))) continue;
    reserved.push(item);
    items.push(item);
  }
  // Existing saved instruments take precedence over the catalog additions in an upgrade.
  for (const preset of bonds) if (!loaded.has(preset.id)) addPreset(preset, undefined);
  const order = (id: string) => catalogOrder.get(id) ?? bonds.length;
  items.sort((a, b) => order(a.id) - order(b.id));
  return { items, excluded, mep: readMep(values[mepKey]) ?? defaultMepPair };
}

function overlapsSpecies(a: Pick<Bond, "species">, b: Pick<Bond, "species">) {
  return bondMarkets.some(market => a.species[market] && a.species[market] === b.species[market]);
}

function updateInstruments<T>(work: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request("ChuchoTriz:BondCurve:instruments", work) : work();
}

function checkCapacity(items: Bond[]) {
  if (items.length >= maximumBonds) throw Error(`Podés incluir hasta ${maximumBonds} instrumentos. Quitá uno para continuar.`);
}

function checkSpecies(item: Bond, { items, excluded }: Preferences) {
  if ([...initialBonds, ...items, ...excluded.filter(other => initialIds.has(other.id))]
    .some(other => other.id !== item.id && overlapsSpecies(item, other))) {
    throw Error("Una de las especies ya está asignada a otro título.");
  }
}

function sameBond(a: Bond, b: Bond) {
  return a.issuer === b.issuer && a.category === b.category && a.law === b.law && a.source === b.source &&
    bondMarkets.every(market => a.species[market] === b.species[market]) && a.flows.length === b.flows.length &&
    a.flows.every((flow, index) => flow.date === b.flows[index].date && flow.interest === b.flows[index].interest &&
      flow.principal === b.flows[index].principal);
}

export async function saveBond(draft: Omit<Bond, "id">, existing?: Bond) {
  const species = Object.fromEntries(bondMarkets.map(market => [market, normalizeTicker(draft.species[market] ?? "")]));
  const key = existing?.id ?? (species.ARS || species.USD || species.EXT || "");
  const parsed = readBond({ ...draft, id: key, issuer: draft.issuer.trim(), species }, key);
  if (!parsed) throw Error("Revisá el nombre, las especies y el enlace HTTPS de las condiciones.");
  if (!existing && defaults.has(key)) throw Error("El título ya pertenece al catálogo inicial. Editalo o reincorporalo desde la tabla.");
  return updateInstruments(async () => {
    const data = readBondPreferences(await chrome.storage.local.get(null));
    const current = data.items.find(item => item.id === key);
    if (existing && !current) throw Error("El título dejó de estar incluido.");
    if (!existing && current) throw Error("Ese ticker ya está incluido.");
    if (existing && current && !sameBond(existing, current)) throw Error("El bono cambió en otra pestaña. Volvé al listado y abrilo de nuevo.");
    if (!existing) checkCapacity(data.items);
    checkSpecies(parsed, data);
    await chrome.storage.local.set({ [instrumentPrefix + parsed.id]: parsed });
    return parsed.id;
  });
}

export async function removeBond(expected: Bond) {
  return updateInstruments(async () => {
    const { id } = expected;
    const values = await chrome.storage.local.get(null);
    const { items, excluded } = readBondPreferences(values);
    const bond = items.find(item => item.id === id);
    if (!bond) throw Error("El título dejó de estar incluido.");
    if (!sameBond(expected, bond)) throw Error("El bono cambió en otra pestaña. Cancelá la eliminación y volvé a confirmarla.");
    const key = instrumentPrefix + id;
    // Keep dormant presets out when a removal frees their symbol or a catalog slot.
    const updates: Record<string, unknown> = Object.fromEntries(excluded
      .map(item => instrumentPrefix + item.id).filter(itemKey => !Object.hasOwn(values, itemKey)).map(itemKey => [itemKey, null]));
    if (defaults.has(id) || Object.keys(updates).length) {
      updates[key] = defaults.has(id) ? { excluded: true, bond } : null;
      await chrome.storage.local.set(updates);
    } else await chrome.storage.local.remove(key);
    return bond;
  });
}

export async function restoreBond(bond: Bond) {
  await updateInstruments(async () => {
    const data = readBondPreferences(await chrome.storage.local.get(null));
    if (data.items.some(item => item.id === bond.id)) throw Error("El título ya está en la curva.");
    const item = defaults.has(bond.id) ? data.excluded.find(item => item.id === bond.id) : bond;
    if (!item) throw Error("El título ya no está disponible para reincorporar.");
    checkCapacity(data.items);
    checkSpecies(item, data);
    await chrome.storage.local.set({ [instrumentPrefix + item.id]: item });
  });
}

export async function saveMepPair(pair: MepPair) {
  const value = readMep({ ars: normalizeTicker(pair.ars), usd: normalizeTicker(pair.usd) });
  if (!value) throw Error("Ingresá dos especies distintas, una en pesos y otra en USD MEP.");
  await chrome.storage.local.set({ [mepKey]: value });
}

export function useBondPreferences() {
  const [data, setData] = useState<Preferences>();
  const [issue, setIssue] = useState("");
  useEffect(() => {
    let version = 0, disposed = false;
    const storage = globalThis.chrome?.storage;
    if (!storage?.local || !storage.onChanged) {
      setData(readBondPreferences({}));
      setIssue("Guardado local de bonos no disponible.");
      return;
    }
    async function read() {
      const current = ++version;
      try {
        const values = await storage.local.get(null);
        if (!disposed && current === version) { setData(readBondPreferences(values)); setIssue(""); }
      } catch {
        if (!disposed && current === version) {
          setData(previous => previous ?? readBondPreferences({}));
          setIssue("No se pudo leer la configuración de bonos.");
        }
      }
    }
    const change = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && Object.keys(changes).some(key => key === mepKey || key.startsWith(instrumentPrefix))) void read();
    };
    storage.onChanged.addListener(change);
    void read();
    return () => { disposed = true; storage.onChanged.removeListener(change); };
  }, []);
  return { data, issue };
}
