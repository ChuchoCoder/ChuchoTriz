import { latestSyncSnapshot, readSyncSnapshot, writeSyncSnapshot } from "../chromeSyncSnapshot";
import { emptyBook, tradingBookSchema, validateBook, type TradingBook, type TradingInstrument, type TradingPair } from "./trading";

function name(scope: string) {
  if (!/^[0-9a-f]{64}$/.test(scope)) throw Error("No se pudo vincular la cuenta de Matriz.");
  return "monitor-" + scope;
}

export async function monitorCopyScope(scopes: string[], create: boolean) {
  const names = scopes.map(name);
  const existing = await latestSyncSnapshot(names);
  if (existing !== undefined) return scopes[names.indexOf(existing)];
  if (create && scopes[0]) return scopes[0];
  throw Error("Todavía no hay una copia del Monitor para esta cuenta y sitio.");
}

export async function backupMonitor(scope: string, watch: TradingPair[]) {
  // The remote snapshot contains only the watchlist, never the trading book.
  await writeSyncSnapshot(name(scope), cleanWatch(watch));
}

export async function readMonitor(scope: string): Promise<TradingPair[]> {
  return cleanWatch(await readSyncSnapshot(name(scope)));
}

function cleanWatch(watch: unknown): TradingPair[] {
  if (!Array.isArray(watch)) throw Error("La copia del Monitor tiene un formato inválido.");
  const book = validateBook({ ...emptyBook(), schema: 2, watch });
  return book.watch.map(({ id, a, b, c }) => ({ id, a: instrument(a), b: instrument(b), ...(c && { c: instrument(c) }) }));
}

function instrument({ id, symbol, market, currency, settlement, cfi, quantityUnit, monitorOnly, priceFactor,
  amountFactor, contractMultiplier, quantityStep }: TradingInstrument): TradingInstrument {
  return { id, symbol, market, currency, settlement, cfi, quantityUnit, monitorOnly, priceFactor,
    amountFactor, contractMultiplier, quantityStep };
}

export function replaceMonitor(book: TradingBook, watch: TradingPair[]): TradingBook {
  return { ...book, schema: tradingBookSchema(watch, book.operations), watch, watchDefaults: 1 };
}
