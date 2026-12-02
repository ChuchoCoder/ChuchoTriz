import { useEffect, useState } from "react";
import { bondCategoryLabels, bondMarkets, bonds, defaultMepPair, maximumBonds, type Bond, type CashFlow, type MepPair } from "./bonds";
import { validDate } from "./calendar";
import { isTicker, normalizeTicker } from "./model";

const instrumentPrefix = "BondCurve:instrument:";
const mepKey = "BondCurve:mep";
const defaults = new Map(bonds.map(bond => [bond.id, bond]));
type Preferences = { items: Bond[]; mep: MepPair };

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

const decimal = (value: string) => /^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(value) ? Number(value.replace(",", ".")) : NaN;

export function readCashFlows(text: string): CashFlow[] {
  const rows = text.trim().split(/\r?\n/).filter(line => line.trim());
  const flows = rows.map((line, index) => {
    const [date, interest, principal, ...rest] = line.split(/[;\t]/).map(part => part.trim());
    const flow = { date, interest: decimal(interest ?? ""), principal: decimal(principal ?? "") };
    if (rest.length || !validFlows([flow])) throw Error(`Revisá la fila ${index + 1}. Usá fecha AAAA-MM-DD, interés y capital.`);
    return flow;
  }).sort((a, b) => a.date.localeCompare(b.date));
  if (!validFlows(flows)) throw Error("Revisá las fechas repetidas y el capital total. La amortización puede sumar hasta 100 por VNO 100.");
  return flows;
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
  return { id, issuer: item.issuer, category: item.category!, species, flows: item.flows, source: item.source || undefined };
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
  const items = bonds.filter(bond => values[instrumentPrefix + bond.id] !== null);
  const reserved = [...bonds];
  for (const [key, value] of Object.entries(values).sort(([a], [b]) => a.localeCompare(b))) {
    if (!key.startsWith(instrumentPrefix) || items.length >= maximumBonds) continue;
    const id = key.slice(instrumentPrefix.length);
    if (defaults.has(id)) continue;
    const item = readBond(value, id);
    if (!item || reserved.some(other => overlapsSpecies(item, other))) continue;
    reserved.push(item);
    items.push(item);
  }
  return { items, mep: readMep(values[mepKey]) ?? defaultMepPair };
}

function overlapsSpecies(a: Bond, b: Bond) {
  return bondMarkets.some(market => a.species[market] && a.species[market] === b.species[market]);
}

function updateInstruments<T>(work: () => Promise<T>) {
  return navigator.locks ? navigator.locks.request("ChuchoTriz:BondCurve:instruments", work) : work();
}

export async function saveCustomBond(draft: Omit<Bond, "id">, existing?: string) {
  const species = Object.fromEntries(bondMarkets.map(market => [market, normalizeTicker(draft.species[market] ?? "")]));
  const key = existing ?? (species.ARS || species.USD || species.EXT || "");
  const parsed = readBond({ ...draft, id: key, issuer: draft.issuer.trim(), species }, key);
  if (!parsed) throw Error("Revisá el nombre, las especies y el enlace HTTPS de las condiciones.");
  if (defaults.has(key)) throw Error("El título ya está en el catálogo inicial. Usá la opción Incluir.");
  return updateInstruments(async () => {
    const { items } = readBondPreferences(await chrome.storage.local.get(null));
    const current = items.find(item => item.id === key);
    if (existing ? !current : current) throw Error(existing ? "El título dejó de estar incluido." : "Ese ticker ya está incluido.");
    if (!existing && items.length >= maximumBonds) throw Error(`Podés incluir hasta ${maximumBonds} instrumentos.`);
    if ([...bonds, ...items].some(other => other.id !== key && overlapsSpecies(parsed, other))) throw Error("Una de las especies ya está asignada a otro título.");
    await chrome.storage.local.set({ [instrumentPrefix + parsed.id]: parsed });
    return parsed.id;
  });
}

export async function toggleBond(id: string, include: boolean) {
  if (!isTicker(id)) return;
  const key = instrumentPrefix + id;
  await updateInstruments(async () => {
    if (!include && defaults.has(id)) await chrome.storage.local.set({ [key]: null });
    else if (!include) await chrome.storage.local.remove(key);
    else if (defaults.has(id)) {
      const { items } = readBondPreferences(await chrome.storage.local.get(null));
      if (items.some(bond => bond.id === id)) return;
      if (items.length >= maximumBonds) throw Error(`Quitá un instrumento para volver a incluir este título. El máximo es ${maximumBonds}.`);
      await chrome.storage.local.remove(key);
    }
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
