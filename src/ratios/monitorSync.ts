import { MarketReader } from "../optionsSimulator/market";
import { positionStorageSalt, readPositionStorageSalt } from "../optionsSimulator/positionStorage";
import { readRatioContext } from "./tradingMarket";
import { decodeLocalTradingBook, saveTradingBook, tradingStorageKey, verifyTradingBookRevision } from "./tradingStorage";
import { emptyBook, isClosed, MAX_OPERATIONS, tradingBookSchema, validateBook, type RatioOperation,
  type TradingBook, type TradingInstrument, type TradingLeg, type TradingPair, type WatchGroup } from "./trading";

type MonitorSnapshot = { watch: TradingPair[]; watchGroups?: WatchGroup[] };
type CopyKind = "monitor" | "ratio-operations";
// Public domain separator. Chrome Sync seeds stay in the extension context.
const ratioIdentitySalt = "ee3cf199d41596cf2147f4d2b4e3cdec6d221d34c93f55293800a27d4ab0713c";

export async function prepareRatioSync(kind: CopyKind, direction: "save" | "restore", signal: AbortSignal) {
  signal.throwIfAborted();
  const client = new MarketReader("ratio-operations-reader.js");
  signal.addEventListener("abort", () => client.dispose(), { once: true });
  const options = { signal, canDispatch: () => !document.hidden };
  const expected = await readRatioContext(client, ratioIdentitySalt, options);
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
  const register = kind === "monitor" ? "el Monitor" : "el registro de Ratios";
  if (direction === "save" && stored === undefined) {
    throw Error(`Abrí ${register} de la cuenta activa antes de guardar su primera copia.`);
  }
  const base = decodeLocalTradingBook(stored);

  return async () => {
    checkContext((await readRatioContext(client, ratioIdentitySalt, options)).contextId);
    const { ratioSyncSeeds } = await import("../chromeSyncSnapshot");
    signal.throwIfAborted();
    const seeds = await ratioSyncSeeds(direction === "save");
    const scopes = await Promise.all(seeds.map(async salt => {
      const bytes = new TextEncoder().encode(JSON.stringify([`${kind}-sync`, location.origin, expected.storageScope, salt]));
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    }));
    let next: TradingBook | undefined;
    if (direction === "restore") {
      next = kind === "monitor" ? replaceMonitor(base, await readMonitor(scopes))
        : mergeOpenOperations(base, await readOpenOperations(scopes));
    }
    checkContext((await readRatioContext(client, ratioIdentitySalt, options)).contextId);
    if (next === base) {
      if (await readPositionStorageSalt() !== initialSalt) {
        throw Error("Cambió el registro local de Matriz. Volvé a iniciar la copia.");
      }
      if (initialKey) await verifyTradingBookRevision(initialKey, base.revision);
      return "La copia no agregó operaciones al registro local.";
    }
    const salt = initialSalt ?? await positionStorageSalt();
    const key = initialKey ?? await localKey(salt);
    const verify = async () => {
      if (await readPositionStorageSalt() !== salt || await localKey(salt) !== key) {
        throw Error("Cambió el registro local de Matriz. Volvé a iniciar la copia.");
      }
    };
    if (next) {
      await saveTradingBook(key, base, next, verify);
      if (kind === "monitor") return;
      const added = next.operations.length - base.operations.length;
      return added === 1 ? "Se recuperó 1 operación abierta." : `Se recuperaron ${added} operaciones abiertas.`;
    }
    const value = (await chrome.storage.local.get(key))[key];
    if (value === undefined) {
      const source = kind === "monitor" ? "del Monitor" : "de Ratios";
      throw Error(`El registro local ${source} ya no está disponible. Volvé a iniciar la copia.`);
    }
    const book = decodeLocalTradingBook(value);
    await verify();
    if (kind === "monitor") await backupMonitor(scopes, book);
    else await backupOpenOperations(scopes, book);
  };
}

function names(kind: CopyKind, scopes: string[]) {
  if (!scopes.length || scopes.some(scope => !/^[0-9a-f]{64}$/.test(scope))) {
    throw Error("No se pudo vincular la cuenta de Matriz.");
  }
  return scopes.map(scope => kind + "-" + scope);
}

export async function backupMonitor(scopes: string[], book: MonitorSnapshot) {
  const [primary, ...aliases] = names("monitor", scopes);
  const { writeSyncSnapshot } = await import("../chromeSyncSnapshot");
  // The remote snapshot contains only the watchlist, never the trading book.
  await writeSyncSnapshot(primary, cleanMonitor({ watch: book.watch, watchGroups: book.watchGroups ?? [] }), aliases);
}

export async function readMonitor(scopes: string[]): Promise<MonitorSnapshot> {
  const [primary, ...aliases] = names("monitor", scopes);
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

export async function backupOpenOperations(scopes: string[], book: TradingBook) {
  const [primary, ...aliases] = names("ratio-operations", scopes);
  const { writeSyncSnapshot } = await import("../chromeSyncSnapshot");
  await writeSyncSnapshot(primary, cleanOpenOperations(book.operations.filter(operation => !isClosed(operation))), aliases);
}

export async function readOpenOperations(scopes: string[]): Promise<RatioOperation[]> {
  const [primary, ...aliases] = names("ratio-operations", scopes);
  const { readSyncSnapshot } = await import("../chromeSyncSnapshot");
  return cleanOpenOperations(await readSyncSnapshot(primary, aliases));
}

function cleanOpenOperations(value: unknown): RatioOperation[] {
  const { operations } = validateBook({ ...emptyBook(), schema: 6, operations: value });
  if (operations.some(isClosed)) throw Error("La copia de operaciones abiertas tiene un formato inválido.");
  return operations.map(({ id, openedAt, direction, commission, fx, targetRatio, legs, reference }) => ({
    id, openedAt, direction, commission, fx, targetRatio,
    legs: legs.map(copyLeg) as RatioOperation["legs"],
    ...(reference && { reference: {
      instrument: instrument(reference.instrument), entry: reference.entry, invertPair: reference.invertPair,
      ...(reference.goal && { goal: { value: reference.goal.value, comparison: reference.goal.comparison } }),
    } }),
  }));
}

function copyLeg({ instrument: asset, side, quantity, entry, factor, step, ddmm, commission, exits, securitiesLoan,
  securitiesLoanDisabled }: TradingLeg): TradingLeg {
  return {
    instrument: instrument(asset), side, quantity, entry, factor, step, ddmm, ...(commission !== undefined && { commission }),
    exits: exits.map(({ quantity, price, at, closeId, referencePrice }) => ({ quantity, price, at, closeId, referencePrice })),
    securitiesLoanDisabled, ...(securitiesLoan && { securitiesLoan: {
      startDate: securitiesLoan.startDate, annualRate: securitiesLoan.annualRate, basePrice: securitiesLoan.basePrice,
      automatic: securitiesLoan.automatic,
    } }),
  };
}

export function mergeOpenOperations(book: TradingBook, snapshot: RatioOperation[]): TradingBook {
  const localIds = new Set(book.operations.map(operation => operation.id));
  // Keep local edits and closes, including records closed since the backup.
  const missing = snapshot.filter(operation => !localIds.has(operation.id));
  if (!missing.length) return book;
  if (book.operations.length + missing.length > MAX_OPERATIONS) {
    throw Error(`La recuperación superaría el límite de ${MAX_OPERATIONS} operaciones de ratios.`);
  }
  const operations = [...book.operations, ...missing];
  return { ...book, schema: tradingBookSchema(book.watch, operations), operations };
}
