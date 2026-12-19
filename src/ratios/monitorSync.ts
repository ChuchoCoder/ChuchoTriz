import { MarketReader } from "../optionsSimulator/market";
import { positionStorageSalt } from "../optionsSimulator/positionStorage";
import { readRatioContext } from "./tradingMarket";
import { readTradingBook, saveTradingBook, tradingStorageKey } from "./tradingStorage";
import { emptyBook, tradingBookSchema, validateBook, type TradingBook, type TradingInstrument, type TradingPair,
  type WatchGroup } from "./trading";

type MonitorSnapshot = { watch: TradingPair[]; watchGroups?: WatchGroup[] };
// Public domain separator. Chrome Sync seeds stay in the extension context.
const monitorIdentitySalt = "ee3cf199d41596cf2147f4d2b4e3cdec6d221d34c93f55293800a27d4ab0713c";

export async function prepareMonitorSync(direction: "save" | "restore", signal: AbortSignal) {
  signal.throwIfAborted();
  const client = new MarketReader("ratio-operations-reader.js");
  signal.addEventListener("abort", () => client.dispose(), { once: true });
  const options = { signal, canDispatch: () => !document.hidden };
  const storageSalt = await positionStorageSalt();
  const expected = await readRatioContext(client, storageSalt, options);
  const key = tradingStorageKey(expected.storageScope);
  const base = await readTradingBook(key);
  if (direction === "save" && !base.revision) {
    throw Error("Abrí el Monitor de la cuenta activa antes de guardar su primera copia.");
  }
  const verify = async () => {
    const current = await readRatioContext(client, storageSalt, options);
    if (current.storageScope !== expected.storageScope || current.contextId !== expected.contextId) {
      throw Error("Cambió la cuenta o conexión de Matriz. Volvé a iniciar la copia.");
    }
    signal.throwIfAborted();
  };
  return async () => {
    await verify();
    const identity = await readRatioContext(client, monitorIdentitySalt, options);
    if (identity.contextId !== expected.contextId) throw Error("Cambió la cuenta de Matriz. Volvé a iniciar la copia.");
    const { monitorSyncSeeds } = await import("../chromeSyncSnapshot");
    await verify();
    const seeds = await monitorSyncSeeds(direction === "save");
    const scopes = await Promise.all(seeds.map(async salt => {
      const bytes = new TextEncoder().encode(JSON.stringify(["monitor-sync", location.origin, identity.storageScope, salt]));
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    }));
    if (direction === "save") {
      const book = await readTradingBook(key);
      await verify();
      await backupMonitor(scopes, book);
    } else {
      const snapshot = await readMonitor(scopes);
      await saveTradingBook(key, base, replaceMonitor(base, snapshot), verify);
    }
  };
}

function name(scope: string) {
  if (!/^[0-9a-f]{64}$/.test(scope)) throw Error("No se pudo vincular la cuenta de Matriz.");
  return "monitor-" + scope;
}

function names(scopes: string[]) {
  if (scopes.length) return scopes.map(name);
  throw Error("Todavía no hay una copia del Monitor para esta cuenta y sitio.");
}

export async function backupMonitor(scopes: string[], book: MonitorSnapshot) {
  const [primary, ...aliases] = names(scopes);
  const { writeSyncSnapshot } = await import("../chromeSyncSnapshot");
  // The remote snapshot contains only the watchlist, never the trading book.
  await writeSyncSnapshot(primary, cleanMonitor({ watch: book.watch, watchGroups: book.watchGroups ?? [] }), aliases);
}

export async function readMonitor(scopes: string[]): Promise<MonitorSnapshot> {
  const [primary, ...aliases] = names(scopes);
  const { readSyncSnapshot } = await import("../chromeSyncSnapshot");
  return cleanMonitor(await readSyncSnapshot(primary, aliases));
}

function cleanMonitor(value: unknown): MonitorSnapshot {
  const legacy = Array.isArray(value);
  if (!legacy && (value === null || typeof value !== "object" ||
      !("watch" in value) || !("watchGroups" in value) || !Array.isArray(value.watchGroups))) {
    throw Error("La copia del Monitor tiene un formato inválido.");
  }
  const payload: MonitorSnapshot = legacy ? { watch: value } : value as MonitorSnapshot;
  const book = validateBook({ ...emptyBook(), schema: 2, watch: payload.watch, watchGroups: payload.watchGroups });
  const watch = book.watch.map(({ id, a, b, c, groupId }) => ({
    id, a: instrument(a), b: instrument(b), ...(c && { c: instrument(c) }), ...(groupId && { groupId }),
  }));
  return { watch, ...(book.watchGroups && { watchGroups: book.watchGroups.map(({ id, name }) => ({ id, name })) }) };
}

function instrument({ id, symbol, market, currency, settlement, cfi, quantityUnit, monitorOnly, priceFactor,
  amountFactor, contractMultiplier, quantityStep }: TradingInstrument): TradingInstrument {
  return { id, symbol, market, currency, settlement, cfi, quantityUnit, monitorOnly, priceFactor,
    amountFactor, contractMultiplier, quantityStep };
}

export function replaceMonitor(book: TradingBook, snapshot: MonitorSnapshot): TradingBook {
  let watch = snapshot.watch;
  if (snapshot.watchGroups === undefined && book.watchGroups?.length) {
    // Older copies contain no memberships. Keep assignments for rows already present locally.
    const groupsByPair = new Map(book.watch.map(({ id, groupId }) => [id, groupId]));
    watch = watch.map(pair => {
      const groupId = groupsByPair.get(pair.id);
      return groupId ? { ...pair, groupId } : pair;
    });
  }
  return { ...book, schema: tradingBookSchema(watch, book.operations), watch, watchDefaults: 1,
    watchGroups: snapshot.watchGroups ?? book.watchGroups };
}
