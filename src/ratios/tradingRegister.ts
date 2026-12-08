import { closeOperationByQuantity, closeOperationIndependently, emptyBook, resolveOperationFactor, resolveReferenceFactor, validateBook,
  type RatioOperation, type TradingBook, type TradingLegIndex } from "./trading";
import { readTradingBook, saveTradingBook, tradingStorageKey } from "./tradingStorage";

export interface TradingRegisterSnapshot {
  book: TradingBook;
  error?: string;
}

export function observeTradingRegister(scope: string, publish: (snapshot: TradingRegisterSnapshot) => void) {
  const key = tradingStorageKey(scope);
  let active = true, reading = false, generation = 0;
  let snapshot: TradingRegisterSnapshot | undefined;
  const accept = (next: TradingRegisterSnapshot) => {
    snapshot = next;
    publish(next);
  };

  function refresh() {
    const request = ++generation;
    reading = true;
    const apply = (next: TradingRegisterSnapshot) => {
      if (!active || request !== generation) return;
      reading = false;
      if (next.error || snapshot?.error || !next.book.revision || snapshot?.book.revision !== next.book.revision) accept(next);
    };
    void readTradingBook(key).then(book => apply({ book }), error => {
      apply({ book: snapshot?.book ?? emptyBook(), error: error instanceof Error ? error.message : "No se pudo leer el registro." });
    });
  }

  const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    const change = changes[key];
    if (!active || area !== "local" || !change) return;
    if (reading || !snapshot?.book.revision || snapshot.error) {
      refresh();
      return;
    }

    let next: TradingRegisterSnapshot;
    try {
      next = { book: change.newValue === undefined ? emptyBook() : validateBook(change.newValue) };
    } catch {
      next = { book: snapshot.book, error: "El registro cambió a un formato inválido; no se reemplazó el guardado." };
    }
    if (!next.error && next.book.revision === snapshot.book.revision) return;
    // Revisions have no ordering. An unlinked notification must be reconciled against storage.
    const previous = change.oldValue;
    const linked = previous && typeof previous === "object" && "revision" in previous && previous.revision === snapshot.book.revision;
    const legacy = change.newValue !== undefined && !next.error && !next.book.revision;
    if (!linked || legacy) {
      refresh();
      return;
    }
    accept(next);
  };

  chrome.storage.onChanged.addListener(changed);
  refresh();
  return {
    confirmWrite(previous: TradingBook, saved: TradingBook) {
      if (active && !reading && snapshot?.book === previous && !snapshot.error) accept({ book: saved });
    },
    stop() {
      active = false;
      chrome.storage.onChanged.removeListener(changed);
    },
  };
}

export interface TradingRegisterSession {
  scope: string;
  book: TradingBook;
  referenceFactors: Record<string, number>;
  verifyAccount(): Promise<void>;
}

type ReviewedOperation = {
  id: string;
  snapshot: string;
};

type QuantityClose = ReviewedOperation & {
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

export function updateReviewedClose(session: TradingRegisterSession, reviewed: ReviewedOperation,
  close: (operation: RatioOperation) => RatioOperation): Promise<TradingBook> {
  return updateTradingRegister(session, book => {
    const operation = book.operations.find(candidate => candidate.id === reviewed.id);
    if (!operation || JSON.stringify(operation) !== reviewed.snapshot) {
      throw Error("La operación cambió; revisá sus cantidades antes de registrar el cierre.");
    }
    const updated = close(operation);
    return { ...book, operations: book.operations.map(candidate => candidate.id === operation.id ? updated : candidate) };
  });
}

export function registerQuantityClose(session: TradingRegisterSession, close: QuantityClose): Promise<TradingBook> {
  const { prices, at, referencePrice } = close;
  return updateReviewedClose(session, close, operation => "quantities" in close
    ? closeOperationIndependently(operation, close.quantities, prices, at, referencePrice)
    : closeOperationByQuantity(operation, close.leg, close.quantity, prices, at, referencePrice));
}
