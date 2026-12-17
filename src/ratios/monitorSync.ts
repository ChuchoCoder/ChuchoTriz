import { readSyncSnapshot, writeSyncSnapshot } from "../chromeSyncSnapshot";
import { emptyBook, tradingBookSchema, validateBook, type TradingBook, type TradingInstrument, type TradingPair,
  type WatchGroup } from "./trading";

type MonitorSnapshot = { watch: TradingPair[]; watchGroups?: WatchGroup[] };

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
  // The remote snapshot contains only the watchlist, never the trading book.
  await writeSyncSnapshot(primary, cleanMonitor({ watch: book.watch, watchGroups: book.watchGroups ?? [] }), aliases);
}

export async function readMonitor(scopes: string[]): Promise<MonitorSnapshot> {
  const [primary, ...aliases] = names(scopes);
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
