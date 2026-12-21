import { possibleSettlementDay } from "../capitalizables/calendar";
import { canEstimateSecuritiesLoan, closeOperationByQuantity, closeOperationIndependently, earliestSecuritiesLoanDate, emptyBook,
  isClosed, resolveOperationFactor, resolveReferenceFactor,
  type RatioOperation, type SecuritiesLoan, type TradingBook, type TradingLegIndex } from "./trading";
import { decodeLocalTradingBook, readTradingBook, saveTradingBook, tradingStorageKey } from "./tradingStorage";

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
      next = { book: decodeLocalTradingBook(change.newValue) };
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

function updateReviewedOperation(session: TradingRegisterSession, reviewed: ReviewedOperation,
  update: (operation: RatioOperation) => RatioOperation, staleMessage: string): Promise<TradingBook> {
  return updateTradingRegister(session, book => {
    const operation = book.operations.find(candidate => candidate.id === reviewed.id);
    if (!operation || JSON.stringify(operation) !== reviewed.snapshot) {
      throw Error(staleMessage);
    }
    const updated = update(operation);
    return { ...book, operations: book.operations.map(candidate => candidate.id === operation.id ? updated : candidate) };
  });
}

export function updateReviewedClose(session: TradingRegisterSession, reviewed: ReviewedOperation,
  close: (operation: RatioOperation) => RatioOperation): Promise<TradingBook> {
  return updateReviewedOperation(session, reviewed, close, "La operación cambió; revisá sus cantidades antes de registrar el cierre.");
}

export function updateReviewedSecuritiesLoan(session: TradingRegisterSession, reviewed: ReviewedOperation,
  index: TradingLegIndex, loan?: SecuritiesLoan): Promise<TradingBook> {
  return updateReviewedOperation(session, reviewed, operation => {
    const source = operation.legs[index];
    if (isClosed(operation) || !source || !canEstimateSecuritiesLoan(source)) {
      throw Error("Sólo podés editar el préstamo de una pata short en una operación abierta.");
    }
    if (loan && loan.startDate !== source.securitiesLoan?.startDate && source.instrument.settlement === "2" &&
      (!possibleSettlementDay(loan.startDate) || loan.startDate < earliestSecuritiesLoanDate(operation.openedAt, "2"))) {
      throw Error("Ingresá una fecha efectiva de liquidación para el préstamo de 24 h.");
    }
    const legs: RatioOperation["legs"] = [...operation.legs];
    const leg = { ...source };
    if (loan) {
      leg.securitiesLoan = loan;
      delete leg.securitiesLoanDisabled;
    } else {
      delete leg.securitiesLoan;
      leg.securitiesLoanDisabled = true;
    }
    legs[index] = leg;
    return { ...operation, legs };
  }, "La operación cambió. Volvé a abrir la configuración del préstamo.");
}

export function registerQuantityClose(session: TradingRegisterSession, close: QuantityClose): Promise<TradingBook> {
  const { prices, at, referencePrice } = close;
  return updateReviewedClose(session, close, operation => "quantities" in close
    ? closeOperationIndependently(operation, close.quantities, prices, at, referencePrice)
    : closeOperationByQuantity(operation, close.leg, close.quantity, prices, at, referencePrice));
}
