import { calculateMarketCharges, intradayAmountFactor, marketRight, totalMarketCharges, usesA3500, type MarketCharges } from "./intradayMarketFees";

export interface IntradayFill {
  id: number;
  timestamp: number;
  quantity: number;
  price: number;
  fifoSequence?: number;
}

export interface IntradayInstrument {
  id: string;
  label: string;
  ticker?: string;
  market?: string;
  cfi?: string;
  underlyingCfi?: string;
  settlement?: string;
  currency?: "ARS" | "USD" | "EXT";
  factor?: number;
  last?: number;
  lastAt?: number;
  lastSource?: "execution";
}

export interface IntradayGroup {
  instrument: IntradayInstrument;
  fills: IntradayFill[];
  issue?: string;
  opening?: IntradayPosition & { otherPositions?: (IntradayPosition & { settlement: string })[] };
}

export interface IntradayPosition {
  quantity: number;
  current: number;
  bought: number;
  sold: number;
  reportedAt: number;
}

export interface IntradayMark {
  id: string;
  last: number;
  lastAt: number;
  lastSource?: "execution";
}

export interface IntradayReport {
  contextId: string;
  day: string;
  capturedAt: number;
  groups: IntradayGroup[];
  unmatched: number;
  openingIssue?: string;
}

export type OpeningBalanceAdjustment = { kind: "own" | "shortCapacity"; quantity: number };

interface ClassifiedTrade {
  entry: IntradayFill;
  instrument: IntradayInstrument;
  opened: number;
  remaining: number;
  exits: (IntradayFill & { closed: number })[];
  basis: number;
}

export interface IntradayTrade extends ClassifiedTrade {
  realized: number;
  pending?: number;
  grossRealized: number;
  grossPending?: number;
  charges?: { realized: MarketCharges; pending?: MarketCharges };
  rightsIssue?: "rule" | "a3500";
  mark?: number;
}

interface TradeClassification {
  trades: ClassifiedTrade[];
  priorClosed: number;
  issue?: string;
}

const positive = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value > 0;
const validPosition = (position: IntradayPosition, capturedAt: number) => position &&
  [position.quantity, position.current, position.bought, position.sold].every(n => Number.isFinite(n) && Math.abs(n) <= 1e12) &&
  position.bought >= 0 && position.sold >= 0 && positive(position.reportedAt) && position.reportedAt <= capturedAt + 2000;

export function readIntradayReport(value: IntradayReport): IntradayReport {
  if (!value || typeof value.contextId !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value.day) ||
    !positive(value.capturedAt) || !Number.isSafeInteger(value.unmatched) || value.unmatched < 0 ||
    (value.openingIssue !== undefined && typeof value.openingIssue !== "string") ||
    !Array.isArray(value.groups) || value.groups.length > 200) throw Error("El reporte intradiario de Matriz no es válido.");
  const instruments = new Set<string>();
  const ids = new Set<number>();
  for (const group of value.groups) {
    const instrument = group?.instrument;
    if (!instrument || typeof instrument.id !== "string" || !instrument.id || instruments.has(instrument.id) ||
      typeof instrument.label !== "string" || !instrument.label ||
      (instrument.ticker !== undefined && (typeof instrument.ticker !== "string" || !instrument.ticker)) ||
      [instrument.cfi, instrument.underlyingCfi].some(cfi => cfi !== undefined && (typeof cfi !== "string" || !/^[A-Z]{6}$/.test(cfi))) ||
      !Array.isArray(group.fills) ||
      (group.issue !== undefined && typeof group.issue !== "string")) throw Error("El reporte contiene un instrumento inválido.");
    instruments.add(instrument.id);
    const opening = group.opening;
    if (opening !== undefined && (!validPosition(opening, value.capturedAt) ||
      opening.otherPositions !== undefined && (!Array.isArray(opening.otherPositions) || opening.otherPositions.length > 2 ||
        new Set(opening.otherPositions.map(row => row?.settlement)).size !== opening.otherPositions.length ||
        opening.otherPositions.some(row => !validPosition(row, value.capturedAt) || row.reportedAt !== opening.reportedAt ||
          !["1", "2", "3"].includes(row.settlement) || row.settlement === instrument.settlement)))) {
      throw Error("El reporte contiene un saldo reconstruido inválido.");
    }
    let bought = 0, sold = 0, lastFill = 0;
    for (const fill of group.fills) {
      if (!fill || !Number.isSafeInteger(fill.id) || ids.has(fill.id) || ids.size === 50000 ||
        !positive(fill.timestamp) || fill.timestamp > value.capturedAt || !positive(Math.abs(fill.quantity)) ||
        typeof fill.quantity !== "number" || !positive(fill.price) ||
        (fill.fifoSequence !== undefined && (!Number.isSafeInteger(fill.fifoSequence) || fill.fifoSequence < 0))) {
        throw Error("El reporte contiene una ejecución inválida.");
      }
      ids.add(fill.id);
      if (opening) {
        if (fill.quantity > 0) bought += fill.quantity;
        else sold -= fill.quantity;
        lastFill = Math.max(lastFill, fill.timestamp);
      }
    }
    const close = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-9, 8 * Number.EPSILON * Math.max(Math.abs(a), Math.abs(b)));
    if (opening && (!lastFill || opening.reportedAt < lastFill || !close(opening.bought, bought) ||
      !close(opening.sold, sold) || !close(opening.quantity, opening.current - bought + sold))) {
      throw Error("El saldo reconstruido no coincide con las ejecuciones.");
    }
  }
  return value;
}

const decimalPlaces = (value: number) => {
  const [mantissa, exponent = "0"] = String(value).split("e");
  return Math.max(0, (mantissa.split(".")[1]?.length ?? 0) - Number(exponent));
};

export function readOpeningQuantity(text: string): number | undefined {
  const normalized = text.trim().replace(",", ".");
  if (!/^[+-]?\d+(?:\.\d{1,8})?$/.test(normalized)) return;
  const quantity = Number(normalized);
  if (Math.abs(quantity) <= 1e12) return quantity;
}

export function effectiveOpeningQuantity(native: number | undefined, adjustment?: OpeningBalanceAdjustment) {
  if (!adjustment) return native;
  if (adjustment.kind === "own") return adjustment.quantity;
  if (native === undefined || !(adjustment.quantity > 0 && adjustment.quantity <= native)) return;
  return Number((native - adjustment.quantity).toFixed(8));
}

export function orderedIntradayFills(fills: IntradayFill[], initial = 0, availableCi = 0) {
  const ordered = [...fills].sort((a, b) => a.timestamp - b.timestamp ||
    (a.fifoSequence !== undefined && b.fifoSequence !== undefined ? a.fifoSequence - b.fifoSequence : a.id - b.id));
  let places = Math.max(decimalPlaces(initial), decimalPlaces(availableCi));
  for (const [index, fill] of ordered.entries()) {
    const before = ordered[index - 1];
    const verifiedOrder = before?.fifoSequence !== undefined && fill.fifoSequence !== undefined && before.fifoSequence + 1 === fill.fifoSequence;
    if (before?.timestamp === fill.timestamp && !verifiedOrder &&
      (Math.sign(before.quantity) !== Math.sign(fill.quantity) || before.price !== fill.price)) {
      throw Error("Hay ejecuciones simultáneas sin un orden FIFO verificable.");
    }
    places = Math.max(places, decimalPlaces(fill.quantity));
  }
  const scale = 10 ** places;
  if (places > 8 || !Number.isSafeInteger(Math.round((Math.abs(initial) + Math.abs(availableCi)) * scale)) ||
    ordered.some(fill => !Number.isSafeInteger(Math.round(Math.abs(fill.quantity) * scale)))) {
    throw Error("La precisión de las cantidades excede la admitida en esta vista.");
  }

  return { ordered, scale };
}

export function classifyIntradayTrades(group: IntradayGroup, initial: number | undefined, availableCi = 0): TradeClassification {
  const empty = (issue?: string) => ({ trades: [], priorClosed: 0, issue });
  const { instrument, fills } = group;
  if (group.issue) return empty(group.issue);
  if (!fills.length) return empty();
  const factor = intradayAmountFactor(instrument);
  if (!positive(factor) || !["ARS", "USD", "EXT"].includes(instrument.currency ?? "")) {
    return empty("Matriz no informó una unidad monetaria compatible para este instrumento.");
  }

  let prepared;
  try { prepared = orderedIntradayFills(fills, initial, availableCi); }
  catch (error) { return empty((error as Error).message); }
  const { ordered, scale } = prepared;

  // First match today's executions from flat. All queue quantities are integer lots of 1/scale.
  const lots: Omit<ClassifiedTrade, "basis">[] = [];
  let head = 0;
  for (const fill of ordered) {
    const side = Math.sign(fill.quantity);
    let quantity = Math.round(Math.abs(fill.quantity) * scale);
    while (quantity && head < lots.length && Math.sign(lots[head].entry.quantity) !== side) {
      const lot = lots[head];
      const closed = Math.min(lot.remaining, quantity);
      quantity -= closed;
      lot.remaining -= closed;
      lot.exits.push({ ...fill, closed: closed / scale });
      if (!lot.remaining) head++;
    }
    if (quantity) lots.push({ entry: fill, instrument, opened: quantity, remaining: quantity, exits: [] });
  }

  // Only unmatched quantities can close the previous position. CI and 24 h deficits reserve the other line's holdings.
  if (head < lots.length && initial === undefined) return empty("Confirmá el saldo inicial para clasificar las ejecuciones.");
  const prior = Math.round((initial ?? 0) * scale), ci = Math.round(availableCi * scale);
  const sellable24h = Math.max(0, prior + Math.min(0, ci));
  const sellableCi = Math.max(0, ci + Math.min(0, prior));
  const remainingSide = Math.sign(lots[head]?.entry.quantity ?? 0);
  let availableToClose = remainingSide > 0 ? Math.max(0, -prior) : sellable24h + sellableCi;
  let priorClosed = 0;
  const trades: ClassifiedTrade[] = [];
  for (const lot of lots) {
    const closed = Math.min(lot.remaining, availableToClose);
    availableToClose -= closed;
    priorClosed += closed;
    const opened = (lot.opened - closed) / scale;
    if (!opened) continue;
    const basis = opened * lot.entry.price * factor;
    if (!positive(basis)) return empty("La valuación supera el rango admitido.");
    trades.push({ entry: lot.entry, instrument, opened, remaining: (lot.remaining - closed) / scale, exits: lot.exits, basis });
  }
  return { trades, priorClosed: priorClosed / scale };
}

export function valueIntradayTrades(classification: TradeClassification, commissionRate: number, a3500?: number, mark?: IntradayMark) {
  const trades: IntradayTrade[] = [];
  const instrument = classification.trades[0]?.instrument;
  if (!instrument) return { ...classification, trades };
  const factor = intradayAmountFactor(instrument)!;
  const rule = marketRight(instrument);
  const rightsIssue = !rule ? "rule" : usesA3500(instrument) && !positive(a3500) ? "a3500" : undefined;
  const price = mark && mark.lastAt >= (instrument.lastAt ?? 0) ? mark.last :
    positive(instrument.last) ? instrument.last : undefined;
  for (const trade of classification.trades) {
    const { remaining } = trade;
    const side = Math.sign(trade.entry.quantity), entry = trade.entry.price;
    const closed = trade.opened - remaining;
    const exitAmount = trade.exits.reduce((sum, exit) => sum + exit.closed * factor * exit.price, 0);
    const closedEntryAmount = closed * factor * entry;
    const grossRealized = side > 0 ? exitAmount - closedEntryAmount : closedEntryAmount - exitAmount;
    const grossPending = remaining === 0 ? 0 : price === undefined ? undefined : remaining * factor * (price - entry) * side;
    const charges = rule && !rightsIssue ? {
      realized: calculateMarketCharges(rule, 2 * closed, closedEntryAmount + exitAmount, commissionRate, a3500),
      pending: grossPending === undefined ? undefined :
        calculateMarketCharges(rule, 2 * remaining, remaining * factor * (entry + (price ?? 0)), commissionRate, a3500),
    } : undefined;
    const realized = grossRealized - (charges ? totalMarketCharges(charges.realized) : 0);
    const pending = grossPending === undefined ? undefined : grossPending - (charges?.pending ? totalMarketCharges(charges.pending) : 0);
    if (!Number.isFinite(realized) || (pending !== undefined && !Number.isFinite(pending))) {
      return { trades: [], priorClosed: classification.priorClosed, issue: "La valuación supera el rango admitido." };
    }
    trades.push({ ...trade, realized, pending, grossRealized, grossPending, charges, rightsIssue, mark: price });
  }
  return { ...classification, trades };
}

export function pnlPercent(basis: number, realized: number, pending?: number) {
  return pending === undefined ? undefined : (realized + pending) / basis * 100;
}

export function summarizeIntraday(trades: IntradayTrade[]) {
  const gross = new Set(trades.filter(trade => trade.rightsIssue).map(trade => trade.instrument.currency));
  const totals = new Map<string, {
    currency: string; basis: number; realized: number; valuedPending?: number; unpricedOpenings: number; gross: boolean;
  }>();
  for (const trade of trades) {
    const currency = trade.instrument.currency!;
    const total = totals.get(currency) ?? { currency, basis: 0, realized: 0, unpricedOpenings: 0, gross: gross.has(currency) };
    const pending = total.gross ? trade.grossPending : trade.pending;
    total.basis += trade.basis;
    total.realized += total.gross ? trade.grossRealized : trade.realized;
    if (pending === undefined) total.unpricedOpenings++;
    else if (trade.remaining > 0) total.valuedPending = (total.valuedPending ?? 0) + pending;
    totals.set(currency, total);
  }
  return [...totals.values()].map(total => ({
    ...total,
    pending: total.unpricedOpenings === 0 ? total.valuedPending ?? 0 : undefined,
  }));
}
