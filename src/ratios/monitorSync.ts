import { MarketReader } from "../optionsSimulator/market";
import { positionStorageSalt, readPositionStorageSalt } from "../optionsSimulator/positionStorage";
import { readRatioContext } from "./tradingMarket";
import { decodeLocalTradingBook, saveTradingBook, tradingStorageKey } from "./tradingStorage";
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
  const expected = await readRatioContext(client, monitorIdentitySalt, options);
  const checkContext = (contextId: string) => {
    if (contextId !== expected.contextId) throw Error("Cambió la cuenta o conexión de Matriz. Volvé a iniciar la copia.");
    signal.throwIfAborted();
  };
  const localKey = async (salt: string) => {
    const context = await readRatioContext(client, salt, options);
    checkContext(context.contextId);
    return tradingStorageKey(context.storageScope);
  };
  const initialSalt = await readPositionStorageSalt();
  const initialKey = initialSalt && await localKey(initialSalt);
  const stored = initialKey ? (await chrome.storage.local.get(initialKey))[initialKey] : undefined;
  if (direction === "save" && stored === undefined) {
    throw Error("Abrí el Monitor de la cuenta activa antes de guardar su primera copia.");
  }
  const base = decodeLocalTradingBook(stored);

  return async () => {
    checkContext((await readRatioContext(client, monitorIdentitySalt, options)).contextId);
    const { monitorSyncSeeds } = await import("../chromeSyncSnapshot");
    signal.throwIfAborted();
    const seeds = await monitorSyncSeeds(direction === "save");
    const scopes = await Promise.all(seeds.map(async salt => {
      const bytes = new TextEncoder().encode(JSON.stringify(["monitor-sync", location.origin, expected.storageScope, salt]));
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    }));
    const snapshot = direction === "restore" ? await readMonitor(scopes) : undefined;
    checkContext((await readRatioContext(client, monitorIdentitySalt, options)).contextId);
    const salt = initialSalt ?? await positionStorageSalt();
    const key = initialKey ?? await localKey(salt);
    const verify = async () => {
      if (await readPositionStorageSalt() !== salt || await localKey(salt) !== key) {
        throw Error("Cambió el registro local de Matriz. Volvé a iniciar la copia.");
      }
    };
    if (snapshot) {
      await saveTradingBook(key, base, replaceMonitor(base, snapshot), verify);
      return;
    }
    const value = (await chrome.storage.local.get(key))[key];
    if (value === undefined) throw Error("El registro local del Monitor ya no está disponible. Volvé a iniciar la copia.");
    const book = decodeLocalTradingBook(value);
    await verify();
    await backupMonitor(scopes, book);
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
