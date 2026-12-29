import { currentPriceFactor, pairKey, ratioLabel, referencePrice, tickerKey, validPriceFactor, type RatioInstrument, type RatioQuote, type RatioReference } from "./model";
import { equityOptionRight, marketRight, rightsPercent } from "../intradayMarketFees";
import { formatOptionInput } from "../optionsSimulator/format";
import { calendarEnd, calendarStart, dayMilliseconds, marketDay, possibleSettlementDay, validDate } from "../capitalizables/calendar";
import { sameCurrency, validRatioQuantity as quantity } from "./quantity";

export { counterpart, sameCurrency } from "./quantity";

export interface TradingInstrument extends RatioInstrument {
  cfi: string;
  amountFactor?: number;
  contractMultiplier?: number;
  quantityStep?: number;
  quantityUnit: "nominales" | "contratos" | "unidades";
}
export interface TradingDepthLevel { price: number; size: number }
export interface TradingQuote extends RatioQuote {
  bid?: TradingDepthLevel; ask?: TradingDepthLevel;
  depth?: { bid?: TradingDepthLevel; ask?: TradingDepthLevel }[];
  amountFactor?: number;
}
export interface TradingPair extends RatioReference { id: string; a: TradingInstrument; b: TradingInstrument; c?: TradingInstrument; groupId?: string }
export interface WatchGroup { id: string; name: string }
export interface RatioExit { quantity: number; price: number; at: string; closeId?: string; referencePrice?: number }
export type TradingLegIndex = 0 | 1 | 2;
export const tradingLegNames = ["A", "B", "C"] as const;
export interface SecuritiesLoan {
  startDate: string;
  annualRate: number;
  basePrice?: number;
  automatic?: true;
}
export interface TradingLeg {
  instrument: TradingInstrument; side: 1 | -1; quantity: number; entry: number;
  factor: number; step: number; ddmm: number; commission?: number; exits: RatioExit[];
  securitiesLoan?: SecuritiesLoan;
  securitiesLoanDisabled?: true;
}
type TradingLegs = [TradingLeg, TradingLeg] | [TradingLeg, TradingLeg, TradingLeg];
export interface OperationReference {
  instrument: TradingInstrument;
  entry: number;
  invertPair?: true; // DLR configured with the peso leg in B. Keep older records in their stored orientation.
  goal?: { value: number; comparison: "above" | "below" };
}
export interface RatioOperation {
  id: string; openedAt: string; direction: 1 | -1; commission: number;
  fx: number; // Retained for compatibility with historical records; sizing no longer converts currencies.
  targetRatio: number | null; legs: TradingLegs; reference?: OperationReference;
}
export interface TradingBook { schema: 1 | 2 | 3 | 4 | 5 | 6; revision: string; watchDefaults?: 1; watch: TradingPair[]; watchGroups?: WatchGroup[]; operations: RatioOperation[] }

export function resolveReferenceFactor<T extends TradingInstrument | undefined>(instrument: T, factors: Record<string, number>, quote?: TradingQuote): T {
  if (!instrument) return instrument;
  const factor = currentPriceFactor(instrument, quote) ?? (Object.hasOwn(factors, instrument.id) ? factors[instrument.id] : undefined);
  return factor === instrument.priceFactor ? instrument : { ...instrument, priceFactor: factor };
}

export function resolveOperationFactor(operation: RatioOperation, factors: Record<string, number>): RatioOperation {
  const reference = operation.reference;
  if (!reference) return operation;
  const instrument = resolveReferenceFactor(reference.instrument, factors);
  return instrument === reference.instrument ? operation : { ...operation, reference: { ...reference, instrument } };
}

const hasSecuritiesLoan = (o: RatioOperation) => Array.isArray(o?.legs) && o.legs.some(leg => leg?.securitiesLoan !== undefined);
export function tradingBookSchema(watch: readonly TradingPair[], operations: readonly RatioOperation[] = []): TradingBook["schema"] {
  if (operations.some(hasSecuritiesLoan)) return 6;
  if (operations.some(o => o.reference?.invertPair)) return 5;
  if (operations.some(o => o.reference)) return 4;
  return watch.some(p => p.c) ? 2 : 1;
}
export function invertWatchPair(book: TradingBook, id: string): TradingBook {
  const pair = book.watch.find(p => p.id === id);
  if (!pair) throw Error("El par ya no está en el monitor.");
  if (pair.c) throw Error("Para cambiar el sentido de una comparación, quitá la fila y agregá la fórmula deseada.");
  if (book.watch.some(p => p.id !== id && !p.c && p.a.id === pair.b.id && p.b.id === pair.a.id)) throw Error("El par inverso ya está en el monitor.");
  return { ...book, watch: book.watch.map(p => p.id === id ? { ...p, a: p.b, b: p.a } : p) };
}
export const emptyBook = (): TradingBook => ({ schema: 1, revision: "", watch: [], operations: [] });
export const MAX_OPERATIONS = 500, MAX_WATCH = 100;
export const MAX_WATCH_GROUP_NAME = 24;
const reservedGroupNames = ["todos", "sin grupo"];
const watchGroupNameKey = (name: string) => name.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es-AR").replace(/\s+/g, " ");
const validWatchGroupName = (name: unknown): name is string =>
  text(name) && name.length <= MAX_WATCH_GROUP_NAME && name === name.trim();
const validWatchGroupId = (id: unknown): id is string =>
  typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);

export function createWatchGroup(groups: readonly WatchGroup[], rawName: string): WatchGroup {
  const name = rawName.trim(), key = watchGroupNameKey(name);
  if (!validWatchGroupName(name)) throw Error(`Ingresá un nombre de hasta ${MAX_WATCH_GROUP_NAME} caracteres.`);
  if (reservedGroupNames.includes(key) || groups.some(group => watchGroupNameKey(group.name) === key)) throw Error("Ya existe un grupo con ese nombre.");
  if (groups.length >= MAX_WATCH) throw Error(`Podés crear hasta ${MAX_WATCH} grupos.`);
  return { id: crypto.randomUUID(), name };
}

export function removeWatchGroup(book: TradingBook, id: string): TradingBook {
  const groups = book.watchGroups ?? [];
  if (!groups.some(group => group.id === id)) throw Error("El grupo ya no está en el Monitor.");
  const watch = book.watch.map(pair => {
    if (pair.groupId !== id) return pair;
    const { groupId: _, ...ungrouped } = pair;
    return ungrouped;
  });
  return { ...book, watch, watchGroups: groups.filter(group => group.id !== id) };
}

function validateWatchGroups(groups: unknown, watch: readonly TradingPair[]) {
  if (groups === undefined && watch.every(pair => pair.groupId === undefined)) return;
  if (!Array.isArray(groups) || groups.length > MAX_WATCH) throw Error("Los grupos del Monitor no son válidos.");
  const ids = new Set<string>(), names = new Set(reservedGroupNames);
  for (const group of groups as WatchGroup[]) {
    if (!validWatchGroupId(group?.id) || !validWatchGroupName(group.name)) throw Error("Los grupos del Monitor no son válidos.");
    const key = watchGroupNameKey(group.name);
    if (ids.has(group.id) || names.has(key)) throw Error("Los grupos del Monitor no son válidos.");
    ids.add(group.id);
    names.add(key);
  }
  if (watch.some(pair => pair.groupId !== undefined && !ids.has(pair.groupId))) throw Error("Hay ratios asociados a un grupo inexistente.");
}
export const DEFAULT_WATCH_PAIRS = [ ["AL30", "AL30D"], ["AL30", "AL30C"], ["AL30D", "AL30C"], ["GD30", "AL30"],
  ["BMA", "GGAL"], ["ALUA", "TXAR"], ["TGSU2", "TGNO4"], ["PESOS - 7D", "PESOS - 1D"],
  ["AL30", "AL30D", "DLR/SPOT"], ["AL30", "AL30C", "DLR/SPOT"] ] as const;
export const isRateInstrument = (i: Pick<TradingInstrument, "cfi">) => i.cfi === "RPXXXX";
export const isMonitorOnly = (i: TradingInstrument) => isRateInstrument(i) || i.monitorOnly === true || i.id === "rx_DDF_DLR_SPOT";
const isTradableReferenceFuture = (i: TradingInstrument) => i.market === "rx" && i.settlement === "Futuro" &&
  i.quantityUnit === "contratos" && (i.cfi === "FXXXSX" || i.cfi === "FXXXXX") && i.id !== "rx_DDF_DLR_SPOT";
const isTradableReferenceLetter = (i: TradingInstrument) => !isMonitorOnly(i) && i.market === "bm" && i.currency === "ARS" &&
  i.cfi === "DYXTXR" && i.quantityUnit === "nominales" && /^[12]$/.test(i.settlement) &&
  /^D(?:29|15)E7(?: CI)?$/.test(tickerKey(i.symbol));
export function canTradeReference(i: TradingInstrument) {
  return isTradableReferenceFuture(i) || isTradableReferenceLetter(i);
}
function pesoLegInDollarPair(a?: TradingInstrument, b?: TradingInstrument): 0 | 1 | undefined {
  if (a?.currency === "ARS" && (b?.currency === "USD" || b?.currency === "EXT")) return 0;
  if (b?.currency === "ARS" && (a?.currency === "USD" || a?.currency === "EXT")) return 1;
}
export function dollarFuturePesoLeg(a?: TradingInstrument, b?: TradingInstrument, c?: TradingInstrument): 0 | 1 | undefined {
  if (!c || !isTradableReferenceFuture(c) || c.currency !== "ARS" || !/^DLR\//i.test(c.symbol)) return;
  return pesoLegInDollarPair(a, b);
}
type SizingLeg = Pick<TradingLeg, "quantity" | "entry" | "factor"> & { instrument?: TradingInstrument };
export function suggestedReferenceQuantity(a: SizingLeg, b: SizingLeg, c?: TradingInstrument, lot?: number) {
  if (!c || !quantity(lot)) return;
  const pesoLeg = pesoLegInDollarPair(a.instrument, b.instrument);
  if (pesoLeg === undefined) return;
  // The two supported letters are denominated in USD with USD 1 face value per nominal.
  const usdPerUnit = isTradableReferenceLetter(c) ? 1 : dollarFuturePesoLeg(a.instrument, b.instrument, c) === undefined ? undefined : c.contractMultiplier;
  const usdLeg = pesoLeg === 0 ? b : a;
  if (!positive(usdPerUnit) || !quantity(usdLeg.quantity) || !positive(usdLeg.entry) || !positive(usdLeg.factor)) return;
  const usd = usdLeg.quantity * usdLeg.entry * usdLeg.factor;
  const lots = usd / (usdPerUnit * lot);
  const units = Math.floor(lots + Number.EPSILON * lots) * lot;
  if (!finite(usd) || units !== 0 && !quantity(units)) return;
  return { usd, quantity: units, remainder: Math.max(0, usd - units * usdPerUnit) };
}
export async function resolveDefaultWatch(search: (query: string) => Promise<TradingInstrument[]>) {
  const symbols = [...new Set(DEFAULT_WATCH_PAIRS.flat())], instruments = new Map<string, TradingInstrument>();
  await Promise.all(symbols.map(async symbol => {
    const matches = new Map((await search(symbol)).filter(i => validInstrument(i) && (symbol === "DLR/SPOT"
      ? i.id === "rx_DDF_DLR_SPOT" && i.market === "rx" && i.currency === "ARS" && i.monitorOnly === true
      : i.market === "bm" && tickerKey(i.symbol) === tickerKey(symbol))).map(i => [i.id, i]));
    if (matches.size === 1) instruments.set(symbol, [...matches.values()][0]);
  }));
  const watch: TradingPair[] = [], missing: string[] = [];
  for (const [a, b, c] of DEFAULT_WATCH_PAIRS) {
    if (!instruments.has(a) || !instruments.has(b) || c && !instruments.has(c)) { missing.push(c ? `(${a}/${b}) / ${c}` : `${a}/${b}`); continue; }
    watch.push({ id: crypto.randomUUID(), a: instruments.get(a)!, b: instruments.get(b)!, ...(c ? { c: instruments.get(c)! } : {}) });
  }
  return { watch, missing };
}
/** Seed once per saved book. Explicit restoration adds missing pairs without reordering user rows. */
export function applyDefaultWatch(book: TradingBook, pairs: TradingPair[], restore = false): TradingBook {
  if (book.watchDefaults === 1 && !restore) return book;
  const watch = [...book.watch];
  for (const p of pairs) if (!watch.some(existing => pairKey(existing) === pairKey(p))) watch.push(p);
  if (watch.length > MAX_WATCH) throw Error("El monitor no tiene espacio para los pares predeterminados. Quitá un par y volvé a intentarlo.");
  return { ...book, schema: tradingBookSchema(watch, book.operations), watch, watchDefaults: 1 };
}
const positive = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const rate = (n: unknown): n is number => finite(n) && n >= 0 && n <= 100;
const text = (n: unknown): n is string => typeof n === "string" && n.length > 0 && n.length <= 240 && !/[\u0000-\u001f\u007f]/.test(n);
const date = (n: unknown): n is string => typeof n === "string" && Number.isFinite(Date.parse(n)) && new Date(n).toISOString() === n;
export type InstrumentKind = "Acción" | "CEDEAR" | "Bono" | "ON" | "Letra" | "Opción" | "Futuro" | "Desconocido";
export function instrumentKind(cfi: string): InstrumentKind {
  return ({ ESXXXX: "Acción", EMXXXX: "CEDEAR", DBXXXX: "Bono", DBXXFR: "ON", DYXTXR: "Letra", FXXXSX: "Futuro",
    OCASPS: "Opción", OPASPS: "Opción", OCAFXS: "Opción", OPAFXS: "Opción" } as Record<string, InstrumentKind>)[cfi] || "Desconocido";
}
export function canEstimateSecuritiesLoan({ side, instrument }: Pick<TradingLeg, "side" | "instrument">) {
  return side === -1 && instrument.market === "bm" && /^[12]$/.test(instrument.settlement) &&
    /^[ED]/.test(instrument.cfi);
}
function nextPossibleSettlementDay(day: string) {
  let next = Date.parse(day) + dayMilliseconds;
  let candidate = new Date(next).toISOString().slice(0, 10);
  while (validDate(candidate) && !possibleSettlementDay(candidate)) {
    next += dayMilliseconds;
    candidate = new Date(next).toISOString().slice(0, 10);
  }
  return candidate;
}

export function earliestSecuritiesLoanDate(openedAt: string, settlement: string) {
  const day = marketDay(Date.parse(openedAt));
  return settlement === "2" && validDate(day) ? nextPossibleSettlementDay(day) : day;
}

export const DEFAULT_SECURITIES_LOAN_RATE = 2;
const defaultSecuritiesLoans = new WeakMap<RatioOperation, SecuritiesLoan | null>();
export function defaultSecuritiesLoan(operation: RatioOperation): SecuritiesLoan | undefined {
  const cached = defaultSecuritiesLoans.get(operation);
  if (cached !== undefined) return cached ?? undefined;
  const openingDay = marketDay(Date.parse(operation.openedAt));
  const startDate = openingDay >= calendarStart && openingDay <= calendarEnd ? nextPossibleSettlementDay(openingDay) : undefined;
  const loan = startDate && startDate <= calendarEnd ? { startDate, annualRate: DEFAULT_SECURITIES_LOAN_RATE } : undefined;
  defaultSecuritiesLoans.set(operation, loan ?? null);
  return loan;
}

export function effectiveSecuritiesLoan(operation: RatioOperation, leg: TradingLeg) {
  if (leg.securitiesLoan) return leg.securitiesLoan;
  if (!leg.securitiesLoanDisabled && canEstimateSecuritiesLoan(leg) && !isClosed(operation)) {
    return defaultSecuritiesLoan(operation);
  }
}
/** Las operaciones guardan el arancel efectivo de apertura por pata. */
export function defaultMarketRights(i: Pick<TradingInstrument, "cfi" | "market">): number | undefined {
  if (i.market !== "bm") return;
  const right = /^O[CP]ASPS$/.test(i.cfi) ? equityOptionRight :
    marketRight({ id: "", label: "", market: i.market, cfi: i.cfi });
  if (right?.basis === "amount") return rightsPercent(right);
}
export const pairRatioLabel = (raw: number | undefined, a: RatioInstrument, b: RatioInstrument) => ratioLabel(raw, sameCurrency(a, b) ? "percent" : "number");
export const formatGoalInput = (raw: number, a: RatioInstrument, b: RatioInstrument): string =>
  String(sameCurrency(a, b) ? Number(((raw - 1) * 100).toFixed(10)) : raw);
export const goalInput = (o: RatioOperation): string =>
  o.reference || o.targetRatio === null ? "" : formatGoalInput(o.targetRatio, o.legs[0].instrument, o.legs[1].instrument);
export function parseGoal(value: string, a: RatioInstrument, b: RatioInstrument): number | null {
  if (value.trim() === "") return null;
  const n = Number(value.replace(",", ".")), raw = sameCurrency(a, b) ? 1 + n / 100 : n;
  if (!positive(raw)) throw Error("El objetivo debe ser un ratio positivo; en porcentaje debe superar −100%.");
  return raw;
}
export function parseSpreadGoal(value: string, comparison: "above" | "below"): OperationReference["goal"] {
  if (value.trim() === "") return undefined;
  const raw = 1 + Number(value.replace(",", ".")) / 100;
  if (!positive(raw)) throw Error("El objetivo de brecha debe superar −100%.");
  return { value: raw, comparison };
}
export const spreadGoalInput = (goal: OperationReference["goal"]) => goal ? String(Number(((goal.value - 1) * 100).toFixed(10))) : "";
export const goalComparison = (direction: RatioOperation["direction"]): "above" | "below" => direction === 1 ? "above" : "below";
function targetReached(raw: number | undefined, target: number, comparison: ReturnType<typeof goalComparison>) {
  if (!positive(raw)) return false;
  const delta = raw - target;
  return (comparison === "above" ? delta >= 0 : delta <= 0) ||
    Math.abs(delta) <= 2 * Number.EPSILON * Math.max(raw, target);
}
export const spreadGoalReached = (goal: OperationReference["goal"], spread?: number) =>
  !!goal && targetReached(spread, goal.value, goal.comparison);
export const goalReached = (o: RatioOperation, raw: number | undefined) =>
  !o.reference && o.targetRatio !== null && targetReached(raw, o.targetRatio, goalComparison(o.direction));
export const closedQuantity = (l: TradingLeg) => l.exits.reduce((n, e) => n + e.quantity, 0);
export const remaining = (l: TradingLeg) => l.quantity - closedQuantity(l);
export const isClosed = (o: RatioOperation) => o.legs.every(l => remaining(l) === 0);
export function validateOperation(o: RatioOperation): void {
  if (!text(o?.id) || !date(o.openedAt) || Date.parse(o.openedAt) > Date.now() || ![1, -1].includes(o.direction) || !rate(o.commission) || !positive(o.fx) ||
    o.targetRatio !== null && !positive(o.targetRatio) || !Array.isArray(o.legs) || ![2, 3].includes(o.legs.length) ||
    new Set(o.legs.map(l => l?.instrument?.id)).size !== o.legs.length) throw Error("Operación de ratio inválida.");
  const reference = o.reference, legC = o.legs[2];
  if (reference !== undefined && (!validInstrument(reference?.instrument) || !positive(reference.entry) ||
    reference.invertPair !== undefined && reference.invertPair !== true ||
    reference.goal !== undefined && (!positive(reference.goal?.value) || !["above", "below"].includes(reference.goal.comparison)))) {
    throw Error("Revisá el precio y el objetivo de la referencia C.");
  }
  if (o.legs.length === 3 && (!validInstrument(legC?.instrument) || !canTradeReference(legC.instrument) ||
    legC.instrument.id !== reference?.instrument.id || legC.entry !== reference.entry ||
    legC.instrument.currency !== reference.instrument.currency)) throw Error("Revisá el instrumento de la pata C.");
  const closeTimes = new Map<string, string>();
  const closeReferences = new Set<string>();
  const tradedReferenceCloses = new Set<string>();
  o.legs.forEach((l, index) => {
    if (validInstrument(l?.instrument) && index < 2 && isMonitorOnly(l.instrument)) throw Error("Las tasas TNA y referencias sólo se monitorean en A y B.");
    if (!validInstrument(l?.instrument) || (index === 2 ? ![1, -1].includes(l.side) : l.side !== (index === 0 ? o.direction : -o.direction)) || !quantity(l.quantity) || !quantity(l.step) || l.quantity % l.step !== 0 ||
      !positive(l.entry) || !positive(l.factor) || !rate(l.ddmm) || (l.commission !== undefined && !rate(l.commission)) || l.quantity * l.entry * l.factor > 1e15 || !Array.isArray(l.exits) || l.exits.length > 1000) throw Error("Revisá precios, factores, lotes, cantidades y DDMM de las patas registradas.");
    if (l.securitiesLoanDisabled !== undefined &&
      (l.securitiesLoanDisabled !== true || l.securitiesLoan !== undefined || !canEstimateSecuritiesLoan(l))) {
      throw Error("Revisá la configuración del préstamo.");
    }
    if (l.securitiesLoan !== undefined) {
      const loan = l.securitiesLoan;
      const openingDay = marketDay(Date.parse(o.openedAt));
      // Stored effective dates stay readable when the bundled calendar is updated.
      if (!canEstimateSecuritiesLoan(l) || !validDate(loan?.startDate) || loan.startDate < openingDay ||
        (l.instrument.settlement === "2" && loan.startDate === openingDay)) {
        throw Error("Ingresá la fecha de inicio del préstamo. Para 24 h, debe ser posterior al día de apertura.");
      }
      if (loan.automatic !== undefined && loan.automatic !== true ||
        !finite(loan.annualRate) || loan.annualRate < 0 || loan.annualRate > Number.MAX_SAFE_INTEGER ||
        (loan.basePrice !== undefined && !positive(loan.basePrice)) ||
        l.quantity * (loan.basePrice ?? l.entry) * l.factor > 1e15) {
        throw Error("Revisá la TNA y el precio base del préstamo.");
      }
    }
    let at = Date.parse(o.openedAt);
    const closeIds = new Set<string>();
    for (const e of l.exits) {
      if (!quantity(e?.quantity) || e.quantity % l.step !== 0 || !positive(e.price) || e.quantity * e.price * l.factor > 1e15 || !date(e.at) || Date.parse(e.at) < at || Date.parse(e.at) > Date.now()) throw Error("Los cierres registrados son inválidos.");
      if (e.closeId !== undefined) {
        if (!text(e.closeId) || closeIds.has(e.closeId) || (closeTimes.get(e.closeId) ?? e.at) !== e.at) throw Error("Los cierres registrados son inválidos.");
        closeIds.add(e.closeId);
        closeTimes.set(e.closeId, e.at);
        if (index === 2) tradedReferenceCloses.add(e.closeId);
      }
      if (e.referencePrice !== undefined) {
        if (!reference || index === 2 || !e.closeId || closeReferences.has(e.closeId) || !positive(e.referencePrice)) {
          throw Error("El precio de referencia C del cierre es inválido.");
        }
        closeReferences.add(e.closeId);
      }
      at = Date.parse(e.at);
    }
    if (closedQuantity(l) > l.quantity) throw Error("La cantidad total no puede ser menor que la cantidad ya cerrada.");
  });
  if ([...closeReferences].some(id => tradedReferenceCloses.has(id))) throw Error("El cierre tiene dos precios para C.");
}
export function correctOperation(previous: RatioOperation, next: RatioOperation): RatioOperation {
  if (isClosed(previous) || next.id !== previous.id) throw Error("Sólo se puede editar una operación abierta.");
  if (previous.legs.some(l => l.exits.length) && (previous.legs.length !== next.legs.length ||
    previous.legs.some((l, i) => {
      const leg = next.legs[i];
      return l.instrument.id !== leg?.instrument.id || l.side !== leg.side || l.factor !== leg.factor || l.step !== leg.step;
    }) || previous.reference?.instrument.id !== next.reference?.instrument.id ||
      previous.reference?.instrument.priceFactor !== undefined && previous.reference.instrument.priceFactor !== next.reference?.instrument.priceFactor)) {
    throw Error("Con cierres registrados se conservan instrumentos, sentido y unidades de cotización.");
  }
  const legs = next.legs.map((leg, i) => {
    const corrected = { ...leg, exits: structuredClone(previous.legs[i]?.exits ?? []) };
    if (canEstimateSecuritiesLoan(leg)) {
      const old = previous.legs.find(old => old.instrument.id === leg.instrument.id);
      if (old?.securitiesLoan) corrected.securitiesLoan = old.securitiesLoan;
      if (old?.securitiesLoanDisabled) corrected.securitiesLoanDisabled = true;
    }
    return corrected;
  }) as TradingLegs;
  const result = reconcileSecuritiesLoansAtClose(previous, { ...next, legs });
  validateOperation(result);
  preservePairedCloses(previous, result);
  return result;
}
export function closeOperation(o: RatioOperation, fraction: number, prices: number[], at: string, referencePrice?: number): RatioOperation {
  if (isClosed(o) || ![.25, .5, 1].includes(fraction)) throw Error("Revisá la proporción del cierre.");
  const quantities = o.legs.map((l, index) => {
    const balance = remaining(l);
    const q = fraction === 1 ? balance : Math.floor(balance * fraction / l.step) * l.step;
    if (q <= 0 && fraction !== 1 && (index !== 2 || balance > 0)) throw Error("El cierre parcial debe alcanzar al menos un lote de cada pata abierta.");
    return q;
  });
  return recordClose(o, quantities, prices, at, referencePrice);
}
/** Preserve the open quantities' proportion, independently of currency or current prices. */
export function partialCloseQuantities(o: RatioOperation, leg: TradingLegIndex, amount: number): number[] {
  validateOperation(o);
  const source = o.legs[leg];
  if (!source || isClosed(o)) throw Error("La operación ya está cerrada o la pata no es válida.");
  const rest = remaining(source);
  if (!quantity(amount) || amount % source.step !== 0) throw Error(`Ingresá una cantidad positiva, múltiplo de ${source.step}, en la pata ${tradingLegNames[leg]}.`);
  if (amount > rest) throw Error("La cantidad a cerrar supera el remanente de esa pata.");
  return o.legs.map((other, i) => {
    if (i === leg) return amount;
    const otherRest = remaining(other);
    const calculated = amount === rest ? otherRest : Math.round((amount / rest) * (otherRest / other.step)) * other.step;
    if (otherRest > 0 && calculated === 0) throw Error("El cierre debe alcanzar al menos un lote de cada pata abierta.");
    return calculated;
  });
}
export function closeOperationByQuantity(o: RatioOperation, leg: TradingLegIndex, amount: number, prices: number[], at: string, referencePrice?: number): RatioOperation {
  return recordClose(o, partialCloseQuantities(o, leg, amount), prices, at, referencePrice);
}
export function validateIndependentClose(o: RatioOperation, quantities: number[]): void {
  if (!o.legs[2] || quantities.length !== o.legs.length || !quantities.some(q => q > 0)) throw Error("Ingresá la cantidad de al menos una pata.");
  const [a, b] = o.legs;
  if (remaining(a) && remaining(b) && Boolean(quantities[0]) !== Boolean(quantities[1])) {
    throw Error("Registrá A y B en el mismo cierre mientras ambas patas tengan saldo.");
  }
  o.legs.forEach((leg, i) => {
    const q = quantities[i];
    if (q !== 0 && (!quantity(q) || q % leg.step !== 0 || q > remaining(leg))) {
      throw Error(`Revisá la cantidad de la pata ${tradingLegNames[i]}. Debe respetar el lote de ${leg.step} y su remanente.`);
    }
  });
}
export function closeOperationIndependently(o: RatioOperation, quantities: number[], prices: number[], at: string, referencePrice?: number) {
  validateIndependentClose(o, quantities);
  return recordClose(o, quantities, prices, at, referencePrice);
}
export const needsCloseReference = (o: RatioOperation, amounts: number[]) => !!o.reference && amounts[0] > 0 && amounts[1] > 0 && !amounts[2];
function recordClose(o: RatioOperation, quantities: number[], prices: number[], at: string, referencePrice?: number): RatioOperation {
  if (prices.length !== o.legs.length || quantities.some((q, i) => q > 0 && !positive(prices[i]))) throw Error("Revisá los precios de cierre.");
  const referenceLeg = needsCloseReference(o, quantities) ? quantities.findIndex(q => q > 0) : -1;
  if (referenceLeg !== -1 && !positive(referencePrice)) throw Error("Ingresá el precio de referencia C al cierre.");
  const closeId = crypto.randomUUID();
  const legs = o.legs.map((l, i) => {
    const q = quantities[i];
    if (q === 0) return l;
    const exit = { quantity: q, price: prices[i], at, closeId, ...(i === referenceLeg ? { referencePrice } : {}) };
    return { ...l, exits: [...l.exits, exit].sort((a, b) => a.at.localeCompare(b.at)) };
  }) as TradingLegs;
  const result = reconcileSecuritiesLoansAtClose(o, { ...o, legs });
  validateOperation(result);
  preservePairedCloses(o, result);
  return result;
}

interface RecordedCloseLeg extends RatioExit { index: number; leg: TradingLegIndex }
export interface RecordedClose {
  key: string;
  at: string;
  entries: RecordedCloseLeg[];
}

export function recordedCloses(o: RatioOperation): RecordedClose[] {
  const grouped = new Map<string, RecordedClose>();
  o.legs.forEach((position, index) => {
    const leg = index as TradingLegIndex;
    position.exits.forEach((exit, index) => {
      const key = exit.closeId ? `id:${exit.closeId}` : `time:${exit.at}`;
      const group = grouped.get(key) ?? { key, at: exit.at, entries: [] };
      group.entries.push({ ...exit, index, leg });
      grouped.set(key, group);
    });
  });
  return [...grouped.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).flatMap(group => {
    const { at, entries } = group;
    if (new Set(entries.map(entry => entry.leg)).size === entries.length) return [group];
    // A legacy timestamp shared by several exits cannot identify their pairings.
    return entries.map(entry => ({ key: `legacy:${at}:${entry.leg}:${entry.index}`, at, entries: [entry] }));
  });
}

function unpairedClosesWithThirdLeg(o: RatioOperation) {
  const invalid: string[] = [];
  if (!o.legs[2]) return invalid;
  let openA = o.legs[0].quantity, openB = o.legs[1].quantity;
  const closes = recordedCloses(o).sort((a, b) => a.at.localeCompare(b.at));
  for (const close of closes) {
    const quantityA = close.entries.find(entry => entry.leg === 0)?.quantity ?? 0;
    const quantityB = close.entries.find(entry => entry.leg === 1)?.quantity ?? 0;
    if (openA > 0 && openB > 0 && !!quantityA !== !!quantityB) invalid.push(close.key);
    openA -= quantityA;
    openB -= quantityB;
  }
  return invalid;
}

function preservePairedCloses(previous: RatioOperation, next: RatioOperation) {
  const invalid = unpairedClosesWithThirdLeg(next);
  if (!invalid.length) return;
  const existing = new Set(unpairedClosesWithThirdLeg(previous));
  if (invalid.some(key => !existing.has(key))) {
    throw Error("Registrá A y B juntas si ambas tenían saldo en la fecha del cierre. Revisá los cierres posteriores.");
  }
}

export type CloseCorrection = Pick<RatioExit, "quantity" | "price">;

export function reviseRecordedClose(o: RatioOperation, key: string, corrections: CloseCorrection[] | null, referencePrice?: number): RatioOperation {
  const close = recordedCloses(o).find(item => item.key === key);
  if (!close) throw Error("El cierre ya no está en el historial.");
  if (corrections && corrections.length !== close.entries.length) throw Error("Completá los datos de cada pata del cierre.");
  const legs: RatioOperation["legs"] = [...o.legs];
  close.entries.forEach(({ leg, index }, i) => {
    const position = legs[leg]!;
    const exits = [...position.exits];
    if (corrections) {
      const { quantity: amount, price } = corrections[i];
      if (!quantity(amount) || amount % position.step !== 0 || !positive(price)) {
        throw Error(`Revisá el precio y la cantidad de ${position.instrument.symbol}. La cantidad debe respetar el lote de ${position.step}.`);
      }
      if (amount > remaining(position) + exits[index].quantity) {
        throw Error(`La cantidad de ${position.instrument.symbol} supera el saldo disponible para corregir este cierre.`);
      }
      const previous = exits[index];
      if (previous.referencePrice !== undefined && referencePrice !== undefined && !positive(referencePrice)) throw Error("Ingresá un precio válido para C.");
      exits[index] = { ...previous, quantity: amount, price,
        ...(previous.referencePrice !== undefined && referencePrice !== undefined ? { referencePrice } : {}) };
    } else {
      exits.splice(index, 1);
    }
    legs[leg] = { ...position, exits };
  });
  // After deleting from an ambiguous legacy group, keep the remaining exits
  // distinct even if only one per leg now shares the same timestamp.
  if (!corrections && close.key.startsWith("legacy:")) {
    legs.forEach((position, index) => {
      legs[index] = { ...position, exits: position.exits.map(exit =>
        !exit.closeId && exit.at === close.at ? { ...exit, closeId: crypto.randomUUID() } : exit) };
    });
  }
  const result = reconcileSecuritiesLoansAtClose(o, { ...o, legs });
  validateOperation(result);
  preservePairedCloses(o, result);
  return result;
}

function reconcileSecuritiesLoansAtClose(previous: RatioOperation, next: RatioOperation): RatioOperation {
  const closed = isClosed(next);
  if (closed === isClosed(previous)) return next;
  const defaultLoan = closed ? defaultSecuritiesLoan(next) : undefined;
  const legs = next.legs.map(leg => {
    // Freeze automatic estimates in history and resume the default rule if a close is reversed.
    if (defaultLoan && !leg.securitiesLoan && !leg.securitiesLoanDisabled && canEstimateSecuritiesLoan(leg)) {
      return { ...leg, securitiesLoan: { ...defaultLoan, automatic: true as const } };
    }
    if (!closed && leg.securitiesLoan?.automatic) {
      const { securitiesLoan: _, ...position } = leg;
      return position;
    }
    return leg;
  }) as TradingLegs;
  return { ...next, legs };
}

export interface CurrencyPnl { currency: string; realized: number; pending?: number; net?: number; gross?: number; commission?: number; ddmm?: number; loanInterest?: number; issue?: string }
export function quoteUnitChanged(quote: TradingQuote | undefined, savedFactor: number): boolean {
  // The form saves the factor at its displayed precision.
  const factor = quote?.amountFactor;
  return positive(factor) && factor !== savedFactor && formatOptionInput(factor) !== formatOptionInput(savedFactor);
}
const elapsedLoanDays = (start: number, end: number) => Math.max(0, (end - start) / dayMilliseconds);
export function securitiesLoanDays(leg: TradingLeg, loan: SecuritiesLoan, now: number) {
  const lastExit = leg.exits.at(-1);
  const end = lastExit && remaining(leg) === 0 ? Date.parse(lastExit.at) : now;
  return elapsedLoanDays(Date.parse(loan.startDate), Date.parse(marketDay(end)));
}

const loanExitDays = new WeakMap<readonly RatioExit[], { start: number; quantityDays: number }>();
function closedLoanQuantityDays(exits: readonly RatioExit[], start: number) {
  // Close registration and corrections replace the exit array.
  const cached = loanExitDays.get(exits);
  if (cached?.start === start) return cached.quantityDays;
  const quantityDays = exits.reduce((total, exit) =>
    total + exit.quantity * elapsedLoanDays(start, Date.parse(marketDay(Date.parse(exit.at)))), 0);
  loanExitDays.set(exits, { start, quantityDays });
  return quantityDays;
}

export function operationPnl(o: RatioOperation, quotes: Record<string, TradingQuote>, now = Date.now()): CurrencyPnl[] {
  const currencies = new Map<string, CurrencyPnl>();
  for (const l of o.legs) {
    const currency = l.instrument.currency, p = currencies.get(currency) || { currency, realized: 0, pending: 0, net: 0, gross: 0, commission: 0, ddmm: 0 };
    const fee = (q: number, price: number, r: number) => q * price * l.factor * r / 100;
    const closed = closedQuantity(l), rest = remaining(l), quote = quotes[l.instrument.id];
    const realizedGross = l.exits.reduce((n, e) => n + l.side * e.quantity * (e.price - l.entry) * l.factor, 0);
    const ratePerLeg = l.commission ?? o.commission;
    const realizedCommission = fee(closed, l.entry, ratePerLeg) + l.exits.reduce((n, e) => n + fee(e.quantity, e.price, ratePerLeg), 0);
    const realizedDdmm = fee(closed, l.entry, l.ddmm) + l.exits.reduce((n, e) => n + fee(e.quantity, e.price, l.ddmm), 0);
    let realizedInterest = 0, pendingInterest = 0;
    const loan = effectiveSecuritiesLoan(o, l);
    if (loan) {
      const { startDate, annualRate, basePrice = l.entry } = loan;
      const start = Date.parse(startDate);
      const dailyInterest = basePrice * l.factor * (annualRate / 100 / 365);
      realizedInterest = closedLoanQuantityDays(l.exits, start) * dailyInterest;
      pendingInterest = rest ? rest * elapsedLoanDays(start, Date.parse(marketDay(now))) * dailyInterest : 0;
      p.loanInterest = (p.loanInterest ?? 0) + realizedInterest + pendingInterest;
    }
    p.realized += realizedGross - realizedCommission - realizedDdmm - realizedInterest;
    const issue = rest ? quote?.issue || (!positive(quote?.last) ? "Sin último precio para valuar el remanente." :
      quoteUnitChanged(quote, l.factor) ? "Cambió la unidad de cotización; revisá la operación." : undefined) : undefined;
    if (issue) { p.issue = issue; p.pending = p.net = p.gross = p.commission = p.ddmm = undefined; }
    else if (!p.issue) {
      const current = rest ? quote!.last! : l.entry;
      const gross = realizedGross + l.side * rest * (current - l.entry) * l.factor;
      const commission = realizedCommission + fee(rest, l.entry, ratePerLeg) + fee(rest, current, ratePerLeg);
      const ddmm = realizedDdmm + fee(rest, l.entry, l.ddmm) + fee(rest, current, l.ddmm);
      p.gross! += gross; p.commission! += commission; p.ddmm! += ddmm;
      p.pending! += gross - commission - ddmm - (realizedGross - realizedCommission - realizedDdmm) - pendingInterest;
    }
    currencies.set(currency, p);
  }
  return [...currencies.values()].map(p => ({ ...p, net: p.issue ? undefined : p.realized + p.pending! }));
}
export function currentRatio(o: RatioOperation, quotes: Record<string, TradingQuote>): number | undefined {
  const a = quotes[o.legs[0].instrument.id], b = quotes[o.legs[1].instrument.id];
  return !a?.issue && !b?.issue && positive(a?.last) && positive(b?.last) ? a.last / b.last : undefined;
}
export function spreadAt(priceA?: number, priceB?: number, priceC?: number, priceFactor?: number, invertPair?: true) {
  const reference = referencePrice(priceC, priceFactor);
  if (!positive(priceA) || !positive(priceB) || reference === undefined) return undefined;
  const base = invertPair ? priceB / priceA : priceA / priceB;
  const ratio = base / reference;
  return finite(ratio) && finite(base - reference) ? ratio : undefined;
}
export function currentSpread(o: RatioOperation, quotes: Record<string, TradingQuote>): number | undefined {
  if (!o.reference) return;
  const c = quotes[o.reference.instrument.id];
  const a = quotes[o.legs[0].instrument.id], b = quotes[o.legs[1].instrument.id];
  if (a?.issue || b?.issue || c?.issue) return;
  return spreadAt(a?.last, b?.last, c?.last, currentPriceFactor(o.reference.instrument, c), o.reference.invertPair);
}
export function closeMetrics(o: RatioOperation, close: RecordedClose) {
  const a = close.entries.find(entry => entry.leg === 0)?.price, b = close.entries.find(entry => entry.leg === 1)?.price;
  const priceC = close.entries.find(entry => entry.leg === 2)?.price ?? close.entries.find(entry => entry.referencePrice !== undefined)?.referencePrice;
  const ratio = positive(a) && positive(b) ? a / b : undefined;
  return { priceC, ratio: positive(ratio) ? ratio : undefined, spread: spreadAt(a, b, priceC, o.reference?.instrument.priceFactor, o.reference?.invertPair) };
}
export function dailyPriceChange(quote?: TradingQuote): number | undefined {
  if (quote?.issue || !positive(quote?.last) || !positive(quote?.reference)) return;
  const change = (quote.last / quote.reference - 1) * 100;
  return finite(change) ? change : undefined;
}
export function bestBookPrice(quote: TradingQuote | undefined, side: "bid" | "ask"): number | undefined {
  if (quote?.issue) return;
  const level = quote?.depth ? quote.depth[0]?.[side] : quote?.[side];
  return positive(level?.price) && positive(level?.size) ? level.price : undefined;
}
export function validInstrument(value: unknown): value is TradingInstrument {
  if (!value || typeof value !== "object") return false;
  const i = value as TradingInstrument;
  return text(i.id) && text(i.symbol) && text(i.market) && text(i.currency) && text(i.settlement) && typeof i.cfi === "string" && i.cfi.length <= 12 &&
    (i.monitorOnly === undefined || typeof i.monitorOnly === "boolean") && (i.priceFactor === undefined || validPriceFactor(i.priceFactor)) &&
    (i.amountFactor === undefined || positive(i.amountFactor)) && (i.contractMultiplier === undefined || positive(i.contractMultiplier)) &&
    (i.quantityStep === undefined || quantity(i.quantityStep)) && ["nominales", "contratos", "unidades"].includes(i.quantityUnit);
}
export function validateBook(value: unknown): TradingBook {
  if (!value || typeof value !== "object") throw Error("Registro de ratios inválido; no se reemplazó el guardado.");
  const b = value as TradingBook;
  if (![1, 2, 3, 4, 5, 6].includes(b.schema) || b.watchDefaults !== undefined && b.watchDefaults !== 1 || typeof b.revision !== "string" || b.revision.length > 80 || !Array.isArray(b.watch) || b.watch.length > MAX_WATCH ||
    !Array.isArray(b.operations) || b.operations.length > MAX_OPERATIONS || new Set(b.operations.map(o => o?.id)).size !== b.operations.length ||
    new Set(b.watch.map(p => p?.id)).size !== b.watch.length ||
    b.watch.some(p => !text(p?.id) || !validInstrument(p.a) || !validInstrument(p.b) || p.a.id === p.b.id ||
      p.c !== undefined && (b.schema < 2 || !validInstrument(p.c)))) throw Error("Registro de ratios inválido; no se reemplazó el guardado.");
  const withoutReference = b.watch.filter(p => !p.c);
  if (new Set(withoutReference.map(pairKey)).size !== withoutReference.length) throw Error("Registro de ratios inválido; no se reemplazó el guardado.");
  validateWatchGroups(b.watchGroups, b.watch);
  if (b.schema < 4 && b.operations.some(o => o?.reference !== undefined)) throw Error("El registro de ratios con referencia C necesita el esquema 4.");
  if (b.schema < 5 && b.operations.some(o => o?.reference?.invertPair !== undefined)) throw Error("El registro con brecha B/A necesita el esquema 5.");
  if (b.schema < 6 && b.operations.some(hasSecuritiesLoan)) throw Error("El registro con préstamo de valores necesita el esquema 6.");
  b.operations.forEach(validateOperation);
  // Keep legacy row IDs, prices and goals. Drop manual scaling when reading the book.
  const watch = b.watch.map(p => {
    if (!Object.hasOwn(p, "cDivisor")) return p;
    const { cDivisor: _, ...pair } = p as TradingPair & { cDivisor?: unknown };
    return pair;
  });
  const operations = b.operations.map(o => {
    if (!o.reference || !Object.hasOwn(o.reference, "divisor")) return o;
    const { divisor: _, ...reference } = o.reference as OperationReference & { divisor?: unknown };
    return { ...o, reference };
  });
  return { ...b, watch, operations };
}
