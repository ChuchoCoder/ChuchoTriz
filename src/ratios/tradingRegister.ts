import { closeOperationByQuantity, closeOperationIndependently, resolveOperationFactor, resolveReferenceFactor,
  type TradingBook, type TradingLegIndex } from "./trading";
import { saveTradingBook, tradingStorageKey } from "./tradingStorage";

export interface TradingRegisterSession {
  scope: string;
  book: TradingBook;
  referenceFactors: Record<string, number>;
  verifyAccount(): Promise<void>;
}

type QuantityClose = {
  id: string;
  snapshot: string;
  prices: number[];
  at: string;
  referencePrice?: number;
} & ({ leg: TradingLegIndex; quantity: number } | { quantities: number[] });

export async function updateTradingRegister(session: TradingRegisterSession, change: (book: TradingBook) => TradingBook): Promise<TradingBook> {
  const next = change(session.book);
  const factors = session.referenceFactors;
  return saveTradingBook(tradingStorageKey(session.scope), session.book, {
    ...next,
    watch: next.watch.map(pair => pair.c ? { ...pair, c: resolveReferenceFactor(pair.c, factors) } : pair),
    operations: next.operations.map(operation => resolveOperationFactor(operation, factors)),
  }, session.verifyAccount);
}

export function registerQuantityClose(session: TradingRegisterSession, close: QuantityClose): Promise<TradingBook> {
  return updateTradingRegister(session, book => {
    const operation = book.operations.find(candidate => candidate.id === close.id);
    if (!operation || JSON.stringify(operation) !== close.snapshot) {
      throw Error("La operación cambió; revisá sus cantidades antes de registrar el cierre.");
    }
    const { prices, at, referencePrice } = close;
    const updated = "quantities" in close
      ? closeOperationIndependently(operation, close.quantities, prices, at, referencePrice)
      : closeOperationByQuantity(operation, close.leg, close.quantity, prices, at, referencePrice);
    return { ...book, operations: book.operations.map(candidate => candidate.id === close.id ? updated : candidate) };
  });
}
