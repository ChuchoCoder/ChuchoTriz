import { Fragment, memo, useCallback, useEffect, useId, useMemo, useRef, useState, type DragEvent } from "react";
import { InstrumentPicker } from "./RatiosDashboard";
import RatioOrderBook from "./RatioOrderBook";
import RatioCloseHistory from "./RatioCloseHistory";
import { RatioChartLink } from "./RatioChart";
import { RatioHistory, type RatioHistoryCloseWindow } from "./RatioHistory";
import { IntradayChartButton, IntradayDialog } from "./IntradayChart";
import ToolbarIcon from "../ToolbarIcon";
import { saveTradingBook, tradingStorageKey } from "./tradingStorage";
import { GridActionIcon, GridColumnPicker, GridRowHandle, GridSortHeader, monitorColumns, operationColumns, useGridColumns, useMonitorSort, nextGridSort, reorderGridRows, sortGridRows, type GridSort, type GridValue } from "./RatioGrid";
import { calculateRatio, currencyLabel, defaultRatioFormat, missingPriceFactor, numberLabel, pairKey, pairLabel, ratioLabel, ratioTimeLabel, ratioUpdatedAt, referenceCFormula, referenceCQuote, tradeLabel } from "./model";
import { formatOptionInput } from "../optionsSimulator/format";
import { preloadOrderTicket } from "../Matriz";
import { validRatioQuantity } from "./quantity";
import { OptionQuoteValue } from "../optionsSimulator/OptionQuoteValue";
import { numeric } from "../optionsSimulator/model";
import { useRatioMarket } from "./tradingMarket";
import { useMonitorAlerts, useMonitorAlertPreferences } from "./useMonitorAlerts";
import { alertPairKey, type AlertPair, type RatioAlert } from "./monitorAlertSignals";
import { closedHistoryRange, dailyRatioPoints, datedSpotReference, formatRatioDeviation, marketDay, monitorBandRange, monthRange, ratioDeviation, staticCloseBand, type MonitorBandPreferences } from "./dailyRatioHistory";
import { useMonitorBandPreferences } from "./useMonitorBandPreferences";
import { useMonitorCloseBands, type MonitorCloseSample } from "./useMonitorCloseBands";
import { spotId, useOfficialDollar } from "./officialDollar";
import { observeTradingRegister, registerQuantityClose, updateReviewedClose, updateReviewedSecuritiesLoan, updateTradingRegister, type TradingRegisterSession, type TradingRegisterSnapshot } from "./tradingRegister";
import { applyDefaultWatch, bestBookPrice, closeOperation, needsCloseReference, partialCloseQuantities, validateIndependentClose, closedQuantity, correctOperation, counterpart, createWatchGroup, currentRatio, dailyPriceChange, defaultMarketRights, emptyBook, goalInput, invertWatchPair, isMonitorOnly, isRateInstrument, resolveDefaultWatch, resolveOperationFactor, resolveReferenceFactor,
  canEstimateSecuritiesLoan, canTradeReference, closeMetrics, currentSpread, DEFAULT_SECURITIES_LOAN_RATE, defaultSecuritiesLoan, dollarFuturePesoLeg, earliestSecuritiesLoanDate, effectiveSecuritiesLoan, formatGoalInput, goalComparison, goalReached, instrumentKind, isClosed, MAX_OPERATIONS, MAX_WATCH, operationPnl, pairRatioLabel, parseGoal, quoteUnitChanged, remaining, removeWatchGroup, sameCurrency,
  MAX_WATCH_GROUP_NAME, parseSpreadGoal, recordedCloses, reviseRecordedClose, securitiesLoanDays, spreadAt, spreadGoalInput, spreadGoalReached, suggestedReferenceQuantity, tradingLegNames, validateOperation, type CloseCorrection, type OperationReference, type SecuritiesLoan, type TradingLegIndex, type RatioOperation, type TradingBook, type TradingInstrument, type TradingLeg, type TradingPair, type TradingQuote } from "./trading";
import { ScanCells, ScanControls, ScanDetail, useScanner } from "./OpportunityPanel";
import { scanRows, monitoredFx, type Signal } from "./opportunities";
import { brokerPercent, useBrokerFees } from "../brokerFees";
import styles from "./RatioOperations.css?inline";
import { installToolStyles } from "../toolStyles";

installToolStyles(styles);

type View = "monitor" | "opening" | "operations";
const views = [
  ["monitor", "Monitor", "analysis"],
  ["opening", "Abrir operación de ratio", "new"],
  ["operations", "Operaciones abiertas", "operations"],
] as const;

type GridKind = "watch" | "operations";
interface HistorySelection {
  pairId: string;
  opening: number;
  reuseMonitorCloses: boolean;
  sample?: { closes?: HistoryCloseSample; scope: string; pair: TradingPair; useSignalPreferences: boolean; provisionalReadAt?: number };
  trigger?: HTMLButtonElement;
}

type HistoryCloseSample = Omit<MonitorCloseSample, "band"> & MonitorBandPreferences & { band?: RatioHistoryCloseWindow };

function historyCloseSample(closes: MonitorCloseSample | undefined, preferences: MonitorBandPreferences): HistoryCloseSample | undefined {
  if (!closes) return;
  return { ...closes, ...preferences, band: closes.band && { ...closes.band, ...preferences } };
}

function restoreMonitorFocus(element: HTMLElement | null) {
  if (!element) return;
  return () => {
    const doc = element.ownerDocument;
    if (!element.contains(doc.activeElement)) return;
    const history = element.closest("tr")?.querySelector<HTMLButtonElement>(".ro-history-button");
    const monitor = element.closest(".ro-monitor");
    queueMicrotask(() => {
      if (element.isConnected || doc.activeElement !== doc.body) return;
      const target = history?.isConnected ? history : monitor?.querySelector<HTMLButtonElement>(".ro-deviation-filter button[aria-pressed=true]");
      target?.focus();
    });
  };
}

const deviationGuides = <>
  <path d="M7 14H115" stroke="currentColor" strokeWidth="1.5" opacity=".45" />
  <path d="M25 2v24M97 2v24" stroke="var(--ct-sigma-two)" strokeDasharray="var(--ct-sigma-two-dash)" strokeDashoffset="1" strokeWidth="1.8" />
  <path d="M43 1v26M79 1v26" stroke="var(--ct-sigma-one)" strokeDasharray="var(--ct-sigma-one-dash)" strokeWidth="1.8" />
  <path d="M61 2v24" stroke="currentColor" strokeDasharray="4 4" strokeDashoffset="2" strokeWidth="1.3" opacity=".55" />
</>;
const DeviationScale = memo(function DeviationScale({ z }: { z: number }) {
  // Each sigma spans 18 px. Only the marker is limited to the visible range.
  const x = 61 + 18 * Math.max(-3, Math.min(3, z));
  const value = Math.abs(z).toFixed(2).replace(".", ",");
  return <>
    <svg aria-hidden="true" width="122" height="28" viewBox="0 0 122 28">
      {deviationGuides}
      <circle cx={x} cy="14" r="4" fill="var(--ratio-bg)" stroke="currentColor" strokeWidth="1.8" />
    </svg>
    <b>{value === "0,00" ? "" : z < 0 ? "−" : "+"}{value}σ</b>
  </>;
});

const deviationFilters = [[0, "Todos", "Todos los desvíos"], [1, "±1σ", "Fuera de ±1σ"], [2, "±2σ", "Fuera de ±2σ"]] as const;
const indicatorModes = [["static", "Estáticas"], ["moving", "Móviles"]] as const;
const indicatorPeriods = [[1, "1 mes"], [3, "3 meses"]] as const;
type DeviationThreshold = typeof deviationFilters[number][0];
interface GridDrag { kind: GridKind; scope: string; revision: string; ids: string[]; from: string }
type WatchEdit = { kind: "pair"; pairId?: string } | { kind: "group" } | { kind: "move"; ids: ReadonlySet<string> }
  | { kind: "remove-group"; id: string; name: string };
const newWatchGroup = "+";
interface CloseDraft { key: string; snapshot: string; leg: TradingLegIndex; value: string }
interface LoanDraft {
  operation: RatioOperation;
  leg: TradingLegIndex;
  trigger: HTMLButtonElement;
  startDate: string;
  annualRate: string;
  basePrice: string;
}
interface ClosePrice { value: string; fromMarket?: boolean }
interface ClosePriceDraft { key: string; snapshot: string; prices: (ClosePrice | undefined)[]; reference?: ClosePrice; at?: string; independentQuantities?: string[] }
type BookSide = "bid" | "ask";
type Source = "last" | BookSide | "manual" | "saved" | `pending-${BookSide}`;
type EntryQuantityMode = "a" | "b" | "fixed";
interface Draft {
  a?: TradingInstrument; b?: TradingInstrument; pa: string; pb: string; qa: string; qb: string; quantityMode: EntryQuantityMode; fa: string; fb: string; sa: string; sb: string;
  ddmma: string; ddmmb: string; commission: string; customCommission?: boolean; preservedB?: number; target?: string; at: string; direction: 1 | -1; sourceA: Source; sourceB: Source;
  reference?: ReferenceDraft;
  explicitDate?: boolean;
}
interface EntryTicket {
  leg: "a" | "b";
  instrumentId: string;
  side: 1 | -1;
  price: number;
  size: number;
  step: number;
  request: AbortController;
  loaded?: Awaited<ReturnType<typeof preloadOrderTicket>>;
}
interface ReferenceDraft {
  instrument: TradingInstrument; price: string; copiedPrice?: boolean; goal: string;
  positionSide?: TradingLeg["side"]; quantity?: string; factor?: string; step?: string; ddmm: string;
}
function referenceDraft(instrument: TradingInstrument, saved?: OperationReference, leg?: TradingLeg): ReferenceDraft {
  const ddmm = leg?.ddmm ?? defaultMarketRights(instrument);
  return {
    instrument, price: saved ? formatOptionInput(saved.entry, 21) : "", goal: spreadGoalInput(saved?.goal),
    positionSide: leg?.side, quantity: leg && String(leg.quantity),
    factor: leg && formatOptionInput(leg.factor, 21), step: leg && String(leg.step),
    ddmm: ddmm === undefined ? "" : formatOptionInput(ddmm, 21),
  };
}
const dateInput = (iso = new Date().toISOString()) => new Date(iso).toLocaleString("sv-SE", { timeZone: "America/Argentina/Buenos_Aires" }).slice(0, 16).replace(" ", "T");
const openedAtLabel = (iso: string) => new Date(iso).toLocaleString("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hourCycle: "h23" });
const emptyDraft = (): Draft => ({ pa: "", pb: "", qa: "100", qb: "", quantityMode: "a", fa: "", fb: "", sa: "1", sb: "1", ddmma: "", ddmmb: "", commission: "0", at: dateInput(), direction: 1, sourceA: "last", sourceB: "last" });
const input = (n?: number) => n === undefined ? "" : formatOptionInput(n);
const comparisonSymbol = (comparison: ReturnType<typeof goalComparison>) => comparison === "above" ? "≥" : "≤";
const sideLabel = (side: TradingLeg["side"]) => side === 1 ? "Long" : "Short";
const sideClass = (side: TradingLeg["side"]) => side === 1 ? "buy" : "sell";
const positionChip = (leg: TradingLeg) => <span className={`ro-chip ${sideClass(leg.side)}`}><strong>{leg.instrument.symbol}</strong><span>{sideLabel(leg.side)}</span></span>;

function OperationLegs({ operation }: { operation: RatioOperation }) {
  const [a, b, c] = operation.legs;
  const reference = operation.reference;
  return <span className="ro-position-summary">
    <span className="ro-pair-chips" aria-label={`Par ${a.instrument.symbol}/${b.instrument.symbol}`}>{positionChip(a)}{positionChip(b)}</span>
    {reference && <span className="ro-reference-position" title="Referencia C">
      <span>vs</span>
      {c ? positionChip(c) : <span>{reference.instrument.symbol}</span>}
    </span>}
  </span>;
}
function withMarketEntry(previous: Draft, change: Partial<Draft>, copiedC = false): Draft {
  const next = { ...previous, ...change };
  if (!next.reference || previous.explicitDate || !(change.pa || change.pb || copiedC)) return next;
  const at = dateInput();
  if (at === previous.at) return next;
  // Keep the manually entered prices and require a new copy for the other live quotes.
  if (!("pa" in change) && previous.pa && previous.sourceA !== "manual" && previous.sourceA !== "saved") {
    next.pa = ""; next.sourceA = "manual";
  }
  if (!("pb" in change) && previous.pb && previous.sourceB !== "manual" && previous.sourceB !== "saved") {
    next.pb = ""; next.sourceB = "manual";
  }
  if (!copiedC && next.reference.copiedPrice) next.reference = { ...next.reference, price: "", copiedPrice: false };
  return { ...next, at };
}
const entrySourceLabels = { last: "mercado", bid: "Compra", ask: "Venta", manual: "manual", saved: "registrado" } as const;
function resolveEntryPrice(price: string, source: Source, quote?: TradingQuote): { price: string; source: Source } {
  if (source === "last" && !price) return { price: input(quote?.last), source };
  if (quote && (source === "pending-bid" || source === "pending-ask")) {
    const side = source === "pending-bid" ? "bid" : "ask";
    return { price: input(bestBookPrice(quote, side)), source: side };
  }
  return { price, source };
}
const signed = (n?: number) => n === undefined ? "" : n > 0 ? "ro-up" : n < 0 ? "ro-down" : "";
const shownRatio = (raw: number | undefined, percent: boolean) => raw === undefined ? undefined : percent ? (raw - 1) * 100 : raw;
const money = (n: number | undefined, c: string) => `${currencyLabel(c)} ${n === undefined || !Number.isFinite(n) ? "—" : n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const positiveInput = (value: string) => {
  const number = Number(value);
  return number > 0 && Number.isFinite(number);
};
const operationPair = (o: RatioOperation) => {
  const [a, b] = o.reference?.invertPair ? [o.legs[1], o.legs[0]] : o.legs;
  return { a: a.instrument, b: b.instrument, c: o.reference?.instrument };
};
const OperationIntradayButton = memo(function OperationIntradayButton({ a, b }: { a: TradingInstrument; b: TradingInstrument }) {
  return <IntradayChartButton pair={{ a, b, format: defaultRatioFormat(a, b) }} />;
});
const monitorChartPair = (pair: TradingPair) => dollarFuturePesoLeg(pair.a, pair.b, pair.c) === 1
  ? { ...pair, a: pair.b, b: pair.a }
  : pair;
const canReadBand = ({ c }: TradingPair) => !c || c.id === spotId || c.priceFactor !== undefined;
function monitorAlertPair(pair: TradingPair): AlertPair {
  const { a, b, c } = monitorChartPair(pair);
  return { id: pair.id, a: a.id, b: b.id, c: c?.id, factor: c?.priceFactor };
}
const noAlertPairs: readonly AlertPair[] = [];
const alertTime = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const alertPrice = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 6 });
const alertQuantity = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 4 });
const alertPercent = new Intl.NumberFormat("es-AR", { style: "percent", maximumFractionDigits: 3, signDisplay: "exceptZero" });
const alertEvidence = {
  midpoint: "Salto confirmado por el punto medio",
  "one-sided": "Salto amplio sin punto medio comparable",
};
function monitorAlertDetail(alert: RatioAlert, pair: TradingPair) {
  const { a, b, c } = monitorChartPair(pair), buy = alert.direction === "buy";
  const level = (instrument: TradingInstrument, quote: RatioAlert["a"], side: string) =>
    `${side} ${instrument.symbol} ${alertPrice.format(quote.price)} (${alertQuantity.format(quote.size)} ${instrument.quantityUnit})`;
  const driver = (alert.driver === "A" ? a : alert.driver === "B" ? b : c)?.symbol;
  const variation = alertPercent.format(Math.expm1(alert.move / 10000));
  const evidence = alert.evidence === "size" ? `Mejora de punta con tamaño excepcional en ${alert.sizeLeg === "a" ? a.symbol : b.symbol}` : alertEvidence[alert.evidence];
  return `${alertTime.format(alert.at)} · Puntas ${variation} · ${evidence} · ${level(a, alert.a, buy ? "Venta" : "Compra")} · ${level(b, alert.b, buy ? "Compra" : "Venta")}` +
    `${alert.reference === undefined ? "" : ` · C ajustada ${alertPrice.format(alert.reference)}`} · Mayor cambio en ${driver}${alert.large && alert.evidence !== "size" ? " · Tamaño destacado" : ""}`;
}
function lastPairedCloseMetrics(o: RatioOperation) {
  const closes = recordedCloses(o), latest = closes.find(close => close.entries.some(e => e.leg === 0) && close.entries.some(e => e.leg === 1));
  if (!latest) return undefined;
  // Multiple fills recorded in the same minute keep their insertion order within A.
  const last = closes.findLast(close => close.at === latest.at && close.entries.some(e => e.leg === 0) && close.entries.some(e => e.leg === 1)) ?? latest;
  return { at: last.at, ...closeMetrics(o, last) };
}
const operationQuoteTime = (o: RatioOperation, quotes: Record<string, TradingQuote>) => {
  if (isClosed(o)) return;
  const pair = operationPair(o);
  return ratioUpdatedAt(quotes[pair.a.id], quotes[pair.b.id], referenceCQuote(quotes, pair));
};
const operationStatus = (o: RatioOperation) => isClosed(o) ? "Cerrada" : o.legs.some(l => l.exits.length) ? "Parcial" : "Abierta";
const dailyLabel = (n: number) => n.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" }) + "%";

export default function RatioOperations({ active }: { active: boolean }) {
  const [session, setSession] = useState<TradingRegisterSnapshot & { scope: string }>();
  const observation = useRef<ReturnType<typeof observeTradingRegister> | undefined>(undefined);
  const broker = useBrokerFees();
  const [view, setView] = useState<View>("monitor"), [draft, setDraft] = useState<Draft>(emptyDraft);
  const [monthlyGoal, setMonthlyGoal] = useState<{ key: string; mean?: number; incomplete?: boolean }>();
  const goalInputRef = useRef<HTMLInputElement>(null);
  const restoreGoalFocus = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    return () => {
      if (document.activeElement === button) goalInputRef.current?.focus();
    };
  }, []);
  const entryTicket = useRef<EntryTicket | undefined>(undefined);
  const [ticketNotice, setTicketNotice] = useState("");
  const [watchEdit, setWatchEdit] = useState<WatchEdit & { scope: string; revision: string; trigger: HTMLButtonElement }>();
  const watchDialog = useRef<HTMLDialogElement>(null);
  const watchDialogIssue = useRef<HTMLParagraphElement>(null);
  const watchGroupSelect = useRef<HTMLSelectElement>(null);
  const watchTabs = useRef<HTMLDivElement>(null);
  const watchTable = useRef<HTMLDivElement>(null);
  const watchFocus = useRef<HTMLButtonElement | "filter" | undefined>(undefined);
  const watchDialogTitle = useId();
  const [watchFilter, setWatchFilter] = useState<string>();
  const [watchSelection, setWatchSelection] = useState<ReadonlySet<string>>(new Set());
  const [deviationFilter, setDeviationFilter] = useState<{ scope: string; threshold: DeviationThreshold }>();
  const [watchGroup, setWatchGroup] = useState("");
  const [watchGroupName, setWatchGroupName] = useState("");
  const [watchNotice, setWatchNotice] = useState<{ message: string; destination?: string }>();
  const [watchA, setWatchA] = useState<TradingInstrument>(), [watchB, setWatchB] = useState<TradingInstrument>(), [watchC, setWatchC] = useState<TradingInstrument>();
  const [compare, setCompare] = useState(false);
  const [focusReference, setFocusReference] = useState(false);
  const [selected, setSelected] = useState<string>(), [all, setAll] = useState(false), [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState(""), [notice, setNotice] = useState("");
  const [edit, setEdit] = useState<{ id: string; snapshot: string }>();
  const [deleted, setDeleted] = useState<{ scope: string; op: RatioOperation; index: number }>();
  const [removeRequest, setRemoveRequest] = useState<{ scope: string; operation: RatioOperation }>();
  const [removalFocus, setRemovalFocus] = useState<{ scope: string; target: "undo" | "issue" }>();
  const removeDialog = useRef<HTMLDialogElement>(null);
  const undoRemovalButton = useRef<HTMLButtonElement>(null);
  const issueMessage = useRef<HTMLParagraphElement>(null);
  const removeDialogTitle = useId();
  const [closePriceDraft, setClosePriceDraft] = useState<ClosePriceDraft>();
  const [closeDraft, setCloseDraft] = useState<CloseDraft>();
  const [loanDraft, setLoanDraft] = useState<LoanDraft>();
  const loanFocus = useRef<HTMLButtonElement>(null);
  const [pickerSession, setPickerSession] = useState(0);
  const [loadingDefaults, setLoadingDefaults] = useState(false), defaultsAttempt = useRef<string | undefined>(undefined), defaultsGeneration = useRef(0);
  const [operationsSort, setOperationsSort] = useState<GridSort>();
  const [historySelection, setHistorySelection] = useState<HistorySelection>();
  const [alertChart, setAlertChart] = useState<{ contextId: string; alert: RatioAlert; trigger: HTMLButtonElement }>();
  const alertSwitch = useRef<HTMLInputElement>(null);
  const alertControlRef = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    return () => {
      if (document.activeElement === button) alertSwitch.current?.focus();
    };
  }, []);
  const historyButton = useRef<HTMLButtonElement>(null);
  const historyPanelId = useId();
  const gridSortVersion = useRef({ watch: 0, operations: 0 });
  const [pnlCurrency, setPnlCurrency] = useState("ARS");
  const [gridDrag, setGridDrag] = useState<GridDrag>(), gridDragRef = useRef<GridDrag | undefined>(undefined);
  const [dropTarget, setDropTarget] = useState<string>();
  const pending = useRef(false), current = useRef({ session, active }); current.current = { session, active };
  const book = session?.book ?? emptyBook();
  const ids = [...book.watch.flatMap(p => [p.a.id, p.b.id, ...(p.c ? [p.c.id] : [])]), ...book.operations.filter(o => !isClosed(o)).flatMap(o => [...o.legs.map(l => l.instrument.id), ...(o.reference && !o.legs[2] ? [o.reference.instrument.id] : [])]),
    ...(draft.a ? [draft.a.id] : []), ...(draft.b ? [draft.b.id] : []), ...(draft.reference ? [draft.reference.instrument.id] : [])];
  const legacyReferenceIds = useMemo(() =>
    [...book.watch.map(pair => pair.c), ...book.operations.map(operation => operation.reference?.instrument)]
      .flatMap(instrument => instrument && instrument.priceFactor === undefined ? [instrument.id] : []),
    [book.watch, book.operations]);
  const market = useRatioMarket(active, ids, session?.scope, legacyReferenceIds), scope = market.context?.storageScope;
  const ticketContext = market.context?.contextId;
  useEffect(() => {
    setTicketNotice("");
    return () => {
      entryTicket.current?.request.abort();
      entryTicket.current?.loaded?.discard();
      entryTicket.current = undefined;
    };
  }, [active, view, scope, ticketContext]);
  const factors = market.referenceFactors, quotes = market.quotes;
  const watch = useMemo(() => book.watch.map(pair => {
    const c = resolveReferenceFactor(pair.c, factors, pair.c && quotes[pair.c.id]);
    return c === pair.c ? pair : { ...pair, c };
  }), [book.watch, factors, quotes]);
  const resolvedOperations = useMemo(() => new Map(book.operations.map(operation => [operation.id, resolveOperationFactor(operation, factors)])), [book.operations, factors]);
  const closedMetrics = useMemo(() => new Map([...resolvedOperations.values()].filter(isClosed).map(o => [o.id, lastPairedCloseMetrics(o)])), [resolvedOperations]);
  const marketRef = useRef(market); marketRef.current = market;
  const ready = active && !!scope && session?.scope === scope && !session.error;
  const available = ready && !busy && !loadingDefaults;
  const watchEditor = ready && view === "monitor" && watchEdit?.scope === scope ? watchEdit : undefined;
  const watchGroupNames = useMemo(() => new Map(book.watchGroups?.map(group => [group.id, group.name])), [book.watchGroups]);
  const watchGroupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const pair of book.watch) {
      const key = pair.groupId ?? "";
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [book.watch]);
  const monitorFilter = ready && (watchFilter === "" || watchFilter && watchGroupNames.has(watchFilter)) ? watchFilter : undefined;
  const visibleWatch = useMemo(() => monitorFilter === undefined ? watch :
    watch.filter(pair => (pair.groupId ?? "") === monitorFilter), [watch, monitorFilter]);
  const watchGroupLabel = (id: string) => watchGroupNames.get(id) ?? "Sin grupo";
  const operationToRemove = ready && removeRequest?.scope === scope ? removeRequest?.operation : undefined;
  const historyPair = ready && view === "monitor" && visibleWatch.find(pair => pair.id === historySelection?.pairId);
  const marketContextId = market.context?.contextId;
  const alertPreferences = useMonitorAlertPreferences(ready ? scope : undefined);
  const alertContext = ready && view === "monitor" && alertPreferences.enabled ? marketContextId : undefined;
  const alertPairs = useMemo(() => alertContext ? watch.map(monitorAlertPair) : noAlertPairs, [alertContext, watch]);
  const monitorAlerts = useMonitorAlerts(alertContext, alertPairs, alertPreferences.popups, market.refreshAlertContext);
  const alertNotice = monitorAlerts.notice;
  const noticePair = alertNotice && watch.find(pair => pair.id === alertNotice.pairId);
  const chartFromAlert = alertContext && alertChart?.contextId === alertContext
    ? watch.find(pair => pair.id === alertChart.alert.pairId && alertPairKey(monitorAlertPair(pair)) === alertChart.alert.pairKey) : undefined;
  useEffect(() => {
    if (!chartFromAlert && alertChart) setAlertChart(undefined);
  }, [chartFromAlert, alertChart]);
  function openAlertChart(alert: RatioAlert, trigger: HTMLButtonElement) {
    if (alertContext) setAlertChart({ contextId: alertContext, alert, trigger });
  }
  const priceSearch = useCallback(async (query: string) => (await market.search(query)).filter(i => !isMonitorOnly(i)), [market.search]);
  const op = ready ? book.operations.find(o => o.id === selected) : undefined;
  const loanLeg = op && loanDraft?.operation.id === op.id && !isClosed(op) ? op.legs[loanDraft.leg] : undefined;
  const loanInput = loanDraft && loanLeg && canEstimateSecuritiesLoan(loanLeg) &&
    loanLeg.instrument.id === loanDraft.operation.legs[loanDraft.leg]?.instrument.id ? loanDraft : undefined;
  const edited = ready && edit ? book.operations.find(o => o.id === edit.id) : undefined;
  const partiallyClosed = !!edited?.legs.some(l => l.exits.length);
  const closeKey = op ? JSON.stringify([scope, op.id]) : "";
  const closeSnapshot = useMemo(() => op ? JSON.stringify(op) : "", [op]);
  const closeInput = closePriceDraft?.key === closeKey ? closePriceDraft : undefined;
  const quantityDraft = closeDraft?.key === closeKey ? closeDraft : undefined;
  const staleCloseDraft = [closeInput, quantityDraft].some(draft => draft && draft.snapshot !== closeSnapshot);
  const closeReferenceQuote = op?.reference && quotes[op.reference.instrument.id];
  const closeQuotes = op?.legs.map(leg => {
    const quote = quotes[leg.instrument.id];
    const issue = !market.context?.connected ? "Mercado desconectado." : quote?.issue ||
      (quoteUnitChanged(quote, leg.factor) ? "Cambió la unidad de cotización." : undefined);
    return { quote: issue ? undefined : quote, issue };
  });
  const closePrices = closeQuotes?.map(({ quote }, i) => closeInput?.prices[i]?.value ?? (closeInput?.at ? "" : input(quote?.last))) ?? [];
  const monitorPreferences = useGridColumns(ready ? scope : undefined, "monitor", monitorColumns);
  const monitorOrdering = useMonitorSort(ready ? scope : undefined);
  const indicator = useMonitorBandPreferences(ready ? scope : undefined);
  const threshold = deviationFilter?.scope === scope ? deviationFilter?.threshold ?? 0 : 0;
  const operationPreferences = useGridColumns(ready ? scope : undefined, "operations", operationColumns);
  const showMonitor = monitorPreferences.has, showOperation = operationPreferences.has;
  const scanner = useScanner(ready ? scope : undefined);
  const scan = scanner.options;
  const indicatorEnabled = scan.enabled || showMonitor("ratio") || threshold > 0;
  const monitorRatios = indicatorEnabled && indicator.ready && ready && view === "monitor" && market.context?.connected;
  const marketToday = monitorRatios || historyPair ? marketDay(Date.now()) : 0;
  const sample = historySelection?.sample;
  const selectedSample = historyPair && sample && sample.scope === scope &&
    pairKey(historyPair) === pairKey(sample.pair) ? sample : undefined;
  // Keep the Monitor sample stable within the session that produced it.
  // The open chart can adopt the next sample without resetting its controls.
  const historySample = selectedSample?.closes?.day === marketToday ? selectedSample : undefined;
  const historyCloses = historySample?.closes;
  const frozenPair = historyCloses?.band ? historySample?.pair : undefined;
  const historyChartPair = frozenPair ?? historyPair;
  const historyQuotes = market.context?.connected && (!frozenPair ||
    (historyPair && historyPair.c?.priceFactor === frozenPair.c?.priceFactor)) ? quotes : undefined;
  // Avoid pairing a frozen chart from an older indicator setting with a new trade target.
  useEffect(() => {
    const snapshot = historyCloses?.band;
    if (scan.enabled && snapshot && (snapshot.months !== indicator.value.months || snapshot.mode !== indicator.value.mode)) {
      setHistorySelection(undefined);
    }
  }, [scan.enabled, historyCloses, indicator.value]);
  const today = monitorRatios ? marketToday : 0;
  const showCloseBands = monitorRatios && Object.values(quotes).some(quote => quote.tradedAt !== undefined && marketDay(quote.tradedAt) === today);
  const pendingPair = monitorRatios && selectedSample && !historySample && historyPair ? historyPair : undefined;
  const provisionalReadAt = historySample?.provisionalReadAt;
  const refreshPair = showCloseBands && historyPair && provisionalReadAt !== undefined &&
    historyCloses?.mode === indicator.value.mode && historyCloses.months === indicator.value.months ? historyPair : undefined;
  const nextPair = pendingPair ?? refreshPair;
  const bandPairs = showCloseBands ? watch : pendingPair ? [pendingPair] : [];
  const bandRange = useMemo(() => monitorBandRange(today, indicator.value), [today, indicator.value]);
  const official = useOfficialDollar(!!(historyChartPair && historyChartPair.c?.id === spotId ||
    showCloseBands && watch.some(pair => pair.c?.id === spotId)));
  const monitorCloses = useMonitorCloseBands(bandPairs.length ? marketContextId : undefined, today, bandRange,
    bandPairs.flatMap(p => !canReadBand(p) ? [] : [{
      id: p.id, a: p.a.id, b: p.b.id, c: p.c?.id, priceFactor: p.c?.priceFactor, reverse: monitorChartPair(p) !== p,
    }]), market.readHistory, official, bandPairs.length ? datedSpotReference(quotes[spotId]) : undefined,
    nextPair?.id, refreshPair ? provisionalReadAt : undefined);
  // A row can open before its closes arrive or before both legs have traded today.
  const nextCloses = nextPair && monitorCloses.get(nextPair.id);
  const waitingForBand = !!pendingPair && canReadBand(pendingPair) &&
    (!!nextCloses || !monitorCloses.has(pendingPair.id));
  useEffect(() => {
    if (!nextPair || !nextCloses || !scope) return;
    // Reuse newer Monitor samples until the previous close is available.
    if (refreshPair && !nextCloses.hasPreviousClose && nextCloses.oldestReadAt <= (historyCloses?.oldestReadAt ?? 0)) return;
    const rolloverReadAt = pendingPair && selectedSample?.closes ? nextCloses.oldestReadAt : undefined;
    setHistorySelection(current => current && current.sample === selectedSample
      ? { ...current, sample: { scope, pair: nextPair, closes: historyCloseSample(nextCloses, indicator.value),
        useSignalPreferences: !!(selectedSample?.useSignalPreferences || nextCloses.band),
        provisionalReadAt: nextCloses.hasPreviousClose ? undefined : provisionalReadAt ?? rolloverReadAt } } : current);
  }, [nextPair, nextCloses, scope, selectedSample, indicator.value, pendingPair, provisionalReadAt, refreshPair, historyCloses]);
  function openMonitorHistory(pair: TradingPair, trigger?: HTMLButtonElement) {
    const closes = historyCloseSample(monitorCloses.get(pair.id), indicator.value);
    const sample = scope && indicatorEnabled ? { scope, pair, closes, useSignalPreferences: !!closes?.band } : undefined;
    setHistorySelection(current => ({ pairId: pair.id, opening: (current?.opening ?? 0) + 1,
      trigger, sample, reuseMonitorCloses: indicator.value.mode === "static" }));
  }
  const hasReference = book.watch.some(p => p.c);
  const selectedMonitorSort = scan.enabled ? scanner.sort : monitorOrdering.sort;
  const monitorSort = selectedMonitorSort && (selectedMonitorSort.column === "pair" || selectedMonitorSort.column === "usd" || selectedMonitorSort.column === "net" ||
    showMonitor(selectedMonitorSort.column === "deviation" ? "ratio" : selectedMonitorSort.column) && (selectedMonitorSort.column !== "c" || hasReference)) ? selectedMonitorSort : undefined;
  useEffect(() => {
    const dialog = watchDialog.current;
    if (!watchEditor || !dialog || dialog.open) return;
    dialog.showModal();
    if (watchEditor.kind === "move" || (watchEditor.kind === "pair" && watchEditor.pairId)) watchGroupSelect.current?.focus();
  }, [watchEditor]);
  useEffect(() => {
    if (watchEditor && issue && !busy) watchDialogIssue.current?.focus();
  }, [watchEditor, issue, busy]);
  useEffect(() => {
    const target = watchFocus.current;
    if (!target || watchEditor || !available || view !== "monitor") return;
    watchFocus.current = undefined;
    if (target !== "filter" && target.isConnected) target.focus();
    else watchTabs.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')?.focus();
  }, [watchEditor, available, view, monitorFilter, watchNotice]);
  useEffect(() => {
    const dialog = removeDialog.current;
    if (operationToRemove && dialog && !dialog.open) dialog.showModal();
  }, [operationToRemove]);
  useEffect(() => {
    if (!removalFocus) return;
    if (ready && view === "operations" && removalFocus.scope === scope) {
      const control = removalFocus.target === "undo" ? undoRemovalButton.current : issueMessage.current;
      control?.focus();
    }
    setRemovalFocus(undefined);
  }, [ready, removalFocus, scope, view]);
  useEffect(() => {
    gridSortVersion.current.watch++;
    if (gridDragRef.current?.kind === "watch") clearGridDrag();
  }, [monitorSort?.column, monitorSort?.direction, selectedMonitorSort?.column, selectedMonitorSort?.direction]);
  useEffect(() => {
    if (operationsSort && !["pair", "status"].includes(operationsSort.column) && !showOperation(operationsSort.column)) changeGridSort("operations");
  });

  useEffect(() => {
    gridSortVersion.current.watch++; gridSortVersion.current.operations++;
    setOperationsSort(undefined); setPnlCurrency("ARS"); clearGridDrag();
    setSession(undefined); setSelected(undefined); setEdit(undefined); setDeleted(undefined); setRemoveRequest(undefined); setRemovalFocus(undefined); setDraft(emptyDraft());
    watchFocus.current = undefined;
    setWatchEdit(undefined); setWatchFilter(undefined); setWatchSelection(new Set()); setWatchNotice(undefined);
    setWatchA(undefined); setWatchB(undefined); setWatchC(undefined); setCompare(false); setFocusReference(false);
    defaultsGeneration.current++; defaultsAttempt.current = undefined; setLoadingDefaults(false);
    setView("monitor"); setHistorySelection(undefined); setIssue(""); setNotice(""); setPickerSession(n => n + 1);
    if (!active || !scope) return;
    const observer = observeTradingRegister(scope, snapshot => setSession({ scope, ...snapshot }));
    observation.current = observer;
    return () => {
      observation.current = undefined;
      observer.stop();
    };
  }, [scope, active]);

  useEffect(() => {
    if (ready && scope && book.watchDefaults !== 1 && defaultsAttempt.current !== scope) {
      defaultsAttempt.current = scope; void loadDefaults(false);
    }
  }, [ready, scope, book.watchDefaults]);

  useEffect(() => { clearCloseDraft(); }, [closeKey]);
  useEffect(() => { setLoanDraft(undefined); }, [scope, selected, view]);
  useEffect(() => {
    if (op && loanDraft?.operation.id === op.id && !loanInput) setLoanDraft(undefined);
  }, [op, loanDraft, loanInput]);
  useEffect(() => {
    if (loanDraft || busy || !loanFocus.current) return;
    loanFocus.current.focus();
    loanFocus.current = null;
  }, [loanDraft, busy]);
  useEffect(() => {
    setDraft(previous => {
      const a = resolveEntryPrice(previous.pa, previous.sourceA, quotes[previous.a?.id || ""]);
      const b = resolveEntryPrice(previous.pb, previous.sourceB, quotes[previous.b?.id || ""]);
      const changeA = a.price !== previous.pa || a.source !== previous.sourceA;
      const changeB = b.price !== previous.pb || b.source !== previous.sourceB;
      return changeA || changeB ? withMarketEntry(previous, {
        ...(changeA ? { pa: a.price, sourceA: a.source } : {}),
        ...(changeB ? { pb: b.price, sourceB: b.source } : {}),
      }) : previous;
    });
  }, [quotes]);

  async function runBookWrite(write: (register: TradingRegisterSession) => Promise<TradingBook>): Promise<boolean> {
    const source = current.current.session, context = marketRef.current.context;
    const owner = observation.current;
    if (!owner || !current.current.active || pending.current || !source || source.error || !context || source.scope !== context.storageScope) { setIssue("Esperá a que se cargue el registro de la cuenta activa."); return false; }
    const isCurrent = () => observation.current === owner && current.current.active && marketRef.current.context?.storageScope === source.scope;
    pending.current = true; setBusy(true); setIssue("");
    try {
      const saved = await write({ scope: source.scope, book: source.book, referenceFactors: factors,
        verifyAccount: () => marketRef.current.verify(context) });
      if (!isCurrent()) return false;
      owner.confirmWrite(source.book, saved);
      return true;
    } catch (error) {
      if (isCurrent()) setIssue(error instanceof Error ? error.message : "No se pudo guardar el registro.");
      return false;
    } finally { pending.current = false; setBusy(false); }
  }
  function commit(change: (book: TradingBook) => TradingBook): Promise<boolean> {
    return runBookWrite(register => updateTradingRegister(register, change));
  }
  function changeWatchFilter(groupId?: string, focus = false) {
    if (focus) watchFocus.current = "filter";
    if (watchTable.current) watchTable.current.scrollTop = 0;
    setWatchFilter(groupId); setWatchSelection(new Set()); setWatchNotice(undefined);
    clearGridDrag(); setHistorySelection(undefined);
  }

  function openWatchEditor(edit: WatchEdit, trigger: HTMLButtonElement) {
    if (!scope || !available) return;
    const pair = edit.kind === "pair" ? book.watch.find(pair => pair.id === edit.pairId) : undefined;
    setWatchA(pair?.a); setWatchB(pair?.b); setWatchC(pair?.c); setCompare(!!pair?.c); setFocusReference(false);
    setWatchGroup(pair ? pair.groupId ?? "" : edit.kind === "pair" ? monitorFilter ?? "" : "");
    setWatchGroupName(""); setIssue(""); setWatchNotice(undefined);
    setWatchEdit({ ...edit, scope, revision: book.revision, trigger });
  }

  function dismissWatchDialog(focusGroup = false) {
    if (!watchDialog.current?.open) return;
    watchFocus.current = focusGroup ? "filter" : watchEditor?.trigger;
    watchDialog.current.close();
    setWatchEdit(undefined);
    setIssue("");
  }

  async function saveWatchEditor() {
    if (!available || !watchEditor) return;
    const edit = watchEditor;
    const staleMessage = "El registro cambió. Cerrá el formulario y volvé a abrirlo.";
    if (book.revision !== edit.revision) {
      setIssue(staleMessage);
      return;
    }
    if (edit.kind === "remove-group") {
      const destination = watchGroupCounts.get(edit.id) ? "" : undefined;
      const saved = await runBookWrite(({ scope, book: base, verifyAccount }) => {
        if (base.revision !== edit.revision) throw Error(staleMessage);
        return saveTradingBook(tradingStorageKey(scope), base, removeWatchGroup(base, edit.id), verifyAccount);
      });
      if (saved) {
        changeWatchFilter(destination);
        setWatchNotice({ message: "Grupo eliminado." });
        dismissWatchDialog(true);
      }
      return;
    }
    const pair = edit.kind === "pair" && watchA && watchB && (!compare || watchC) ?
      { id: edit.pairId ?? crypto.randomUUID(), a: watchA, b: watchB, ...(compare && watchC ? { c: watchC } : {}) } : undefined;
    if (edit.kind === "pair" && !pair) return;
    const moved = edit.kind === "move" ? new Set(book.watch.filter(p => edit.ids.has(p.id) && (p.groupId ?? "") !== watchGroup).map(p => p.id)) : undefined;
    if (moved?.size === 0) {
      setWatchNotice({ message: "La selección ya está en el grupo elegido." });
      dismissWatchDialog();
      return;
    }
    let destination = "";
    const saved = await commit(base => {
      if (base.revision !== edit.revision) throw Error(staleMessage);
      const groups = base.watchGroups ?? [];
      const group = edit.kind === "group" || watchGroup === newWatchGroup ? createWatchGroup(groups, watchGroupName) : undefined;
      destination = group?.id ?? watchGroup;
      const next = group ? { ...base, watchGroups: [...groups, group] } : base;
      if (edit.kind === "group") return next;
      if (moved) return { ...next, watch: base.watch.map(p => {
        if (!moved.has(p.id)) return p;
        const { groupId: _, ...rest } = p;
        return destination ? { ...rest, groupId: destination } : rest;
      }) };
      if (edit.kind !== "pair" || !pair) return next;
      if (pair.a.id === pair.b.id) throw Error("Elegí instrumentos diferentes.");
      if (!edit.pairId && base.watch.length >= MAX_WATCH) throw Error(`Podés observar hasta ${MAX_WATCH} pares.`);
      const previous = base.watch.find(p => p.id === edit.pairId);
      if ((!previous || pairKey(pair) !== pairKey(previous)) && base.watch.some(p => p.id !== pair.id && pairKey(p) === pairKey(pair))) {
        throw Error("El par ya está en el monitor.");
      }
      const changed: TradingPair = destination ? { ...pair, groupId: destination } : pair;
      return { ...next, watch: edit.pairId ? base.watch.map(p => p.id === edit.pairId ? changed : p) : [...base.watch, changed] };
    });
    if (!saved) return;
    if (edit.kind === "group") changeWatchFilter(destination);
    setWatchSelection(new Set());
    const message = edit.kind === "group" ? "Grupo creado." : moved ?
      (moved.size === 1 ? "Ratio movido." : `${moved.size} ratios movidos.`) : edit.kind === "pair" && edit.pairId ? "Ratio actualizado." : "Ratio agregado.";
    setWatchNotice({ message, destination: edit.kind === "group" ? undefined : destination });
    dismissWatchDialog(edit.kind === "group");
  }
  async function loadDefaults(restore: boolean) {
    const context = marketRef.current.context, generation = defaultsGeneration.current;
    if (!context || loadingDefaults) return;
    setLoadingDefaults(true);
    if (restore) setWatchNotice(undefined);
    try {
      const defaults = await resolveDefaultWatch(marketRef.current.search);
      await marketRef.current.verify(context);
      if (generation !== defaultsGeneration.current || !current.current.active || current.current.session?.scope !== context.storageScope) return;
      if (!defaults.watch.length) throw Error("Los pares predeterminados no están disponibles en este catálogo. Volvé a intentar cuando se complete la carga.");
      let restored = 0;
      const ok = await commit(base => {
        const next = applyDefaultWatch(base, defaults.watch, restore);
        restored = next.watch.length - base.watch.length;
        return next;
      });
      if (!ok || generation !== defaultsGeneration.current) return;
      if (defaults.missing.length) setNotice(`Pares no disponibles o ambiguos en este catálogo: ${defaults.missing.join(", ")}. Podés reintentar con Agregar pares predeterminados.`);
      if (restore) {
        const message = restored === 0 ? "Los pares predeterminados disponibles ya están en el Monitor." :
          restored === 1 ? "Se agregó un par predeterminado." : `Se agregaron ${restored} pares predeterminados.`;
        setWatchNotice({ message, destination: restored ? "" : undefined });
      }
    } catch (error) {
      if (generation === defaultsGeneration.current) setIssue(error instanceof Error ? error.message : "No se pudieron cargar los pares predeterminados.");
    } finally { if (generation === defaultsGeneration.current) setLoadingDefaults(false); }
  }

  function clearGridDrag() { gridDragRef.current = undefined; setGridDrag(undefined); setDropTarget(undefined); }
  function changeGridSort(kind: GridKind, column?: string) {
    gridSortVersion.current[kind]++; clearGridDrag();
    if (kind === "watch" && scan.enabled) {
      scanner.order(!column ? undefined : column === "usd" || column === "net"
        ? { column, direction: monitorSort?.column === column && monitorSort.direction === "desc" ? "asc" : "desc" }
        : nextGridSort(monitorSort, column));
    } else if (kind === "watch") void monitorOrdering.change(column ? nextGridSort(monitorSort, column) : undefined);
    else setOperationsSort(previous => column ? nextGridSort(previous, column) : undefined);
  }
  const projectGrid = useCallback(function projectGrid<T extends { id: string }>(
    rows: T[], kind: GridKind, sort: GridSort | undefined, value: (row: T, column: string) => GridValue,
  ): T[] {
    if (gridDrag?.kind === kind && gridDrag.scope === scope && gridDrag.revision === book.revision) {
      const rank = new Map(gridDrag.ids.map((id, index) => [id, index]));
      return sortGridRows(rows, { column: "drag", direction: "asc" }, row => rank.get(row.id));
    }
    return sortGridRows(rows, sort, value);
  }, [gridDrag, scope, book.revision]);
  async function moveGrid(drag: GridDrag, target: string) {
    if (!available || scope !== drag.scope || drag.from === target) return;
    const sortVersion = gridSortVersion.current[drag.kind];
    const ok = await commit(base => {
      if (base.revision !== drag.revision) throw Error("La grilla cambió durante el movimiento. Volvé a intentarlo.");
      return drag.kind === "watch" ? { ...base, watch: reorderGridRows(base.watch, drag.ids, drag.from, target) }
        : { ...base, operations: reorderGridRows(base.operations, drag.ids, drag.from, target) };
    });
    if (ok && sortVersion === gridSortVersion.current[drag.kind]) {
      if (drag.kind === "watch") {
        if (scan.enabled) scanner.order(); else if (monitorSort) void monitorOrdering.change();
      } else setOperationsSort(undefined);
    }
  }
  function rowHandle(kind: GridKind, id: string, label: string, ids: string[]) {
    return <GridRowHandle label={label} disabled={!ready || loadingDefaults} busy={busy} onEnd={clearGridDrag}
      onStart={event => {
        if (!available || !scope) { event.preventDefault(); return; }
        event.stopPropagation(); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", id);
        const drag = { kind, scope, revision: book.revision, ids, from: id };
        gridDragRef.current = drag; setGridDrag(drag);
      }} onMove={direction => {
        const target = ids[ids.indexOf(id) + direction];
        if (scope && target) void moveGrid({ kind, scope, revision: book.revision, ids, from: id }, target);
      }} />;
  }
  function rowDrop(kind: GridKind, id: string) {
    const accepts = () => {
      const drag = gridDragRef.current;
      return available && drag?.kind === kind && drag.scope === scope && drag.ids.includes(id) &&
        (kind !== "watch" || monitorRowIds.includes(drag.from));
    };
    return {
      onDragOver: (event: DragEvent<HTMLTableRowElement>) => { if (accepts()) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; setDropTarget(`${kind}:${id}`); } },
      onDrop: (event: DragEvent<HTMLTableRowElement>) => {
        if (!accepts()) return;
        event.preventDefault(); event.stopPropagation(); const drag = gridDragRef.current!; clearGridDrag(); void moveGrid(drag, id);
      },
    };
  }
  function selectInstrument(key: "a" | "b", instrument?: TradingInstrument) {
    if (draft[key]?.id === instrument?.id) return;
    discardEntryTicket(key);
    setDraft(previous => {
      const first = key === "a";
      const change: Partial<Draft> = { [key]: instrument, preservedB: undefined };
      if (previous.quantityMode === "fixed" && previous[key]) change[first ? "qa" : "qb"] = "";
      if (!instrument) return { ...previous, ...change };
      return withMarketEntry(previous, { ...change, [first ? "pa" : "pb"]: previous.explicitDate ? "" : input(quotes[instrument.id]?.last),
        [first ? "fa" : "fb"]: input(instrument.amountFactor), [first ? "sa" : "sb"]: input(instrument.quantityStep),
        [first ? "ddmma" : "ddmmb"]: input(defaultMarketRights(instrument)), [first ? "sourceA" : "sourceB"]: previous.explicitDate ? "manual" : "last", target: edit ? "" : undefined,
        reference: previous.reference ? { ...previous.reference, goal: "" } : undefined });
    });
  }
  function entryPrices(direction: Draft["direction"], a?: TradingInstrument, b?: TradingInstrument, waitForQuotes = false) {
    const sideA = direction === 1 ? "ask" : "bid", sideB = direction === 1 ? "bid" : "ask";
    const quoteA = quotes[a?.id || ""], quoteB = quotes[b?.id || ""];
    return { direction, pa: input(bestBookPrice(quoteA, sideA)), pb: input(bestBookPrice(quoteB, sideB)),
      sourceA: waitForQuotes && !quoteA ? `pending-${sideA}` : sideA,
      sourceB: waitForQuotes && !quoteB ? `pending-${sideB}` : sideB,
    } satisfies Pick<Draft, "direction" | "pa" | "pb" | "sourceA" | "sourceB">;
  }
  function begin({ a, b, c }: TradingPair, signal?: Signal) {
    if (isMonitorOnly(a) || isMonitorOnly(b)) { setIssue("Las cauciones y referencias sólo se monitorean."); return; }
    const initial = emptyDraft(), step = a.quantityStep ?? 1;
    const prices = entryPrices(initial.direction, a, b, market.context?.connected);
    setEdit(undefined); setDraft({ ...initial, ...prices, a, b, reference: c ? referenceDraft(c) : undefined, qa: String(Math.ceil(100 / step) * step),
      ...(signal ? { direction: signal.direction, quantityMode: "fixed" as const,
        pa: input(signal.A.price), pb: input(signal.B.price), qa: String(signal.A.qty), qb: String(signal.B.qty),
        sourceA: "manual" as const, sourceB: "manual" as const, target: formatGoalInput(signal.goal, a, b) } : {}),
      fa: input(a.amountFactor), fb: input(b.amountFactor), sa: input(a.quantityStep), sb: input(b.quantityStep), ddmma: input(defaultMarketRights(a)), ddmmb: input(defaultMarketRights(b)) });
    setPickerSession(n => n + 1); setView("opening"); setIssue(""); setNotice("");
  }
  function beginEdit(o: RatioOperation) {
    setEdit({ id: o.id, snapshot: JSON.stringify(o) }); setSelected(o.id);
    const [a, b] = o.legs;
    setDraft({ a: a.instrument, b: b.instrument, pa: String(a.entry), pb: String(b.entry), qa: String(a.quantity), qb: "", quantityMode: "a",
      fa: input(o.legs[0].factor), fb: input(o.legs[1].factor), sa: input(o.legs[0].step), sb: input(o.legs[1].step), ddmma: input(o.legs[0].ddmm), ddmmb: input(o.legs[1].ddmm),
      commission: input(o.commission), preservedB: b.quantity,
      target: goalInput(o), at: dateInput(o.openedAt), direction: o.direction, sourceA: "saved", sourceB: "saved",
      reference: o.reference && referenceDraft(o.reference.instrument, o.reference, o.legs[2]),
      explicitDate: !!o.reference || dateInput(o.openedAt) !== dateInput() });
    setPickerSession(n => n + 1); setView("opening"); setIssue(""); setNotice("");
  }
  const { a: entryInstrumentA, b: entryInstrumentB, quantityMode } = draft;
  const pa = numeric(draft.pa), pb = numeric(draft.pb), fa = numeric(draft.fa), fb = numeric(draft.fb), sa = numeric(draft.sa), sb = numeric(draft.sb);
  const mixed = draft.a && draft.b && !sameCurrency(draft.a, draft.b);
  const fromB = quantityMode === "b";
  const baseQuantity = numeric(fromB ? draft.qb : draft.qa), baseLot = fromB ? sb : sa;
  let calculatedQuantity = NaN;
  if (quantityMode !== "fixed" && draft.preservedB === undefined && entryInstrumentA && entryInstrumentB &&
      validRatioQuantity(baseQuantity) && validRatioQuantity(baseLot) && baseQuantity % baseLot === 0) {
    calculatedQuantity = fromB
      ? counterpart(baseQuantity, pb, pa, fb, fa, sa, entryInstrumentB, entryInstrumentA)
      : counterpart(baseQuantity, pa, pb, fa, fb, sb, entryInstrumentA, entryInstrumentB);
  }
  const qa = fromB ? calculatedQuantity : baseQuantity;
  const qb = quantityMode === "a" ? draft.preservedB ?? calculatedQuantity : fromB ? baseQuantity : numeric(draft.qb);
  const quantityAInput = quantityMode === "b" ? (Number.isFinite(qa) ? String(qa) : "") : draft.qa;
  const quantityBInput = quantityMode === "a" ? (Number.isFinite(qb) ? String(qb) : "") : draft.qb;
  const draftReference = draft.reference;
  const ref = draftReference && { ...draftReference, instrument: resolveReferenceFactor(
    draftReference.instrument, factors, edited ? undefined : quotes[draftReference.instrument.id],
  ) };
  const tradableReference = ref && canTradeReference(ref.instrument);
  const nominalReference = ref?.instrument.quantityUnit === "nominales";
  const referenceInstrument = ref?.instrument;
  const referenceId = referenceInstrument?.id, referenceSymbol = referenceInstrument?.symbol;
  const referenceNeedsUnits = tradableReference && referenceInstrument &&
    (!referenceInstrument.amountFactor || !referenceInstrument.quantityStep ||
      referenceInstrument.quantityUnit === "contratos" && !referenceInstrument.contractMultiplier);
  const searchReference = market.search;
  useEffect(() => {
    // Recover missing units for saved references from the current catalogue.
    if (!ready || view !== "opening" || !marketContextId || !referenceNeedsUnits || !referenceId || !referenceSymbol) return;
    let closed = false;
    void searchReference(referenceSymbol).then(matches => {
      const instrument = matches.find(match => match.id === referenceId);
      if (!instrument || closed) return;
      setDraft(previous => {
        const reference = previous.reference;
        if (reference?.instrument.id !== referenceId) return previous;
        return { ...previous, reference: { ...reference, instrument: {
          ...reference.instrument,
          amountFactor: instrument.amountFactor ?? reference.instrument.amountFactor,
          quantityStep: instrument.quantityStep ?? reference.instrument.quantityStep,
          contractMultiplier: instrument.contractMultiplier ?? reference.instrument.contractMultiplier,
        } } };
      });
    }).catch(() => { /* The missing fields remain editable. */ });
    return () => { closed = true; };
  }, [ready, view, scope, marketContextId, referenceNeedsUnits, referenceId, referenceSymbol, searchReference]);
  const referenceFactor = ref?.factor ?? (referenceInstrument?.amountFactor === undefined ? "" : formatOptionInput(referenceInstrument.amountFactor, 21));
  const referenceStep = ref?.step ?? input(referenceInstrument?.quantityStep);
  const factorFromCatalog = !!referenceInstrument?.amountFactor && Number(referenceFactor) === referenceInstrument.amountFactor;
  const lotFromCatalog = !!referenceInstrument?.quantityStep && Number(referenceStep) === referenceInstrument.quantityStep;
  const sideC = ref?.positionSide;
  const legCommission = (instrument?: TradingInstrument) => {
    if (draft.customCommission) return numeric(draft.commission);
    if (edited) return edited.legs.find(leg => leg.instrument.id === instrument?.id)?.commission ?? edited.commission;
    return brokerPercent(broker.rates, instrument?.cfi);
  };
  const baseCommission = legCommission(draft.a);
  const commissions = [draft.a, draft.b, ...(sideC ? [ref?.instrument] : [])].map(legCommission);
  const mixedFees = !draft.customCommission && commissions.some(value => value !== baseCommission);
  const suggestedC = sideC !== undefined ? suggestedReferenceQuantity(
    { instrument: draft.a, quantity: qa, entry: pa, factor: fa },
    { instrument: draft.b, quantity: qb, entry: pb, factor: fb }, referenceInstrument, Number(referenceStep),
  ) : undefined;
  const referenceQuantity = ref?.quantity ?? input(suggestedC?.quantity || undefined);
  const sideB = draft.direction === 1 ? -1 : 1;
  const instrumentA = draft.a?.id, instrumentB = draft.b?.id, sideA = draft.direction;
  useEffect(() => {
    const ticket = entryTicket.current;
    if (!ticket) return;
    const first = ticket.leg === "a";
    if (ticket.instrumentId === (first ? instrumentA : instrumentB) && ticket.side === (first ? sideA : sideB) &&
        ticket.price === (first ? pa : pb) && ticket.size === (first ? qa : qb) && ticket.step === (first ? sa : sb)) return;
    entryTicket.current = undefined;
    ticket.request.abort();
    ticket.loaded?.discard();
    setTicketNotice("");
  }, [instrumentA, instrumentB, sideA, sideB, pa, pb, qa, qb, sa, sb]);
  const sameEditedPair = !!edited && edited.legs[0].instrument.id === draft.a?.id && edited.legs[1].instrument.id === draft.b?.id;
  const pesoLeg = dollarFuturePesoLeg(draft.a, draft.b, ref?.instrument);
  const invertSpread = (sameEditedPair ? edited?.reference?.invertPair : pesoLeg === 1) || undefined;
  const directionComparison = goalComparison(invertSpread ? sideB : draft.direction);
  const previousSpreadGoal = edited?.reference?.goal;
  const unchangedSpreadGoal = previousSpreadGoal && sameEditedPair && edited?.direction === draft.direction &&
    ref?.goal.trim() && Number(ref.goal) === Number(spreadGoalInput(previousSpreadGoal))
    ? previousSpreadGoal : undefined;
  const spreadComparison = unchangedSpreadGoal?.comparison ?? directionComparison;
  const openReferenceQuote = ref && quotes[ref.instrument.id];
  const marketA = invertSpread ? draft.b : draft.a, marketB = invertSpread ? draft.a : draft.b;
  const marketRatio = marketA && marketB
    ? calculateRatio(quotes[marketA.id], quotes[marketB.id], ref && referenceCQuote(quotes, { c: ref.instrument }))
    : undefined;
  const marketLabel = ref ? "Brecha de mercado" : "Ratio de mercado A/B";
  const entryLabel = ref ? "Brecha de entrada" : "Ratio de entrada A/B";
  const marketPriceRatio = marketRatio?.ratio;
  const entryPriceRatio = pa > 0 && pb > 0 ? pa / pb : undefined;
  const goalA = draft.a?.id, goalB = draft.b?.id;
  const automaticGoal = ready && view === "opening" && !edit && !ref && draft.target === undefined &&
    !!goalA && !!goalB && goalA !== goalB;
  const goalDay = automaticGoal ? marketDay(Date.now()) : undefined;
  const goalKey = automaticGoal && marketContextId ? JSON.stringify([marketContextId, pickerSession, goalDay, goalA, goalB]) : undefined;
  const goalResult = goalKey && monthlyGoal?.key === goalKey ? monthlyGoal : undefined;
  const goalPending = !!goalKey && !goalResult;
  const readHistory = market.readHistory;
  useEffect(() => {
    if (!goalKey || !marketContextId || goalDay === undefined || !goalA || !goalB || goalResult) return;
    const { from, to } = closedHistoryRange(monthRange(goalDay, 1), goalDay);
    let request: AbortController | undefined;
    const syncVisibility = () => {
      if (document.hidden) {
        request?.abort();
        request = undefined;
        return;
      }
      if (request) return;
      request = new AbortController();
      const { signal } = request;
      const publish = (data?: { mean?: number; incomplete?: boolean }) => {
        if (!signal.aborted && !document.hidden) setMonthlyGoal({ key: goalKey, ...data });
      };
      void readHistory({ contextId: marketContextId, ids: [goalA, goalB], from, to, refresh: false }, signal).then(history => {
        if (signal.aborted || document.hidden) return;
        const a = history[goalA], b = history[goalB];
        if (!a || !b || a.issue || b.issue) { publish({ incomplete: true }); return; }
        const closes = dailyRatioPoints({ a: goalA, b: goalB }, history).filter(point => point.day >= from && point.day <= to);
        const mean = staticCloseBand(closes)?.mean;
        publish(mean !== undefined && mean > 0 ? { mean } : undefined);
      }, () => publish());
    };
    document.addEventListener("visibilitychange", syncVisibility);
    syncVisibility();
    return () => {
      document.removeEventListener("visibilitychange", syncVisibility);
      request?.abort();
    };
  }, [goalKey, goalDay, goalA, goalB, goalResult, marketContextId, readHistory]);
  const suggestedGoal = goalResult?.mean;
  const entryGoal = draft.target ?? (suggestedGoal !== undefined && draft.a && draft.b ? formatGoalInput(suggestedGoal, draft.a, draft.b) : "");
  function changeReference(change: Partial<ReferenceDraft>) {
    setDraft(previous => {
      if (!previous.reference) return previous;
      const reference = { ...previous.reference, ...change };
      return change.copiedPrice ? withMarketEntry(previous, { reference }, true) : { ...previous, reference };
    });
  }
  const missingEntrySides = view === "opening" ? [
    { price: draft.pa, source: draft.sourceA, symbol: draft.a?.symbol || "A" },
    { price: draft.pb, source: draft.sourceB, symbol: draft.b?.symbol || "B" },
  ].flatMap(({ price, source, symbol }) => !price && (source === "bid" || source === "ask") ? [`${source === "ask" ? "Ask" : "Bid"} de ${symbol}`] : []) : [];
  const entryIssue = missingEntrySides.length
    ? `Sin mejor punta publicada: ${missingEntrySides.join(" y ")}. Ingresá el precio manualmente o pulsá Actualizar puntas cuando esté disponible.`
    : "";
  const currentIssue = issue || session?.error || entryIssue || market.issue;

  function selectDirection(direction: 1 | -1) {
    if (!available || partiallyClosed) return;
    discardEntryTicket();
    setDraft(previous => previous.explicitDate ? { ...previous, direction }
      : withMarketEntry(previous, entryPrices(direction, previous.a, previous.b)));
    setIssue("");
  }

  function reverseDirection() {
    selectDirection(draft.direction === 1 ? -1 : 1);
  }

  function changeEntryQuantityMode(mode: EntryQuantityMode) {
    if (mode === quantityMode) return;
    discardEntryTicket();
    setDraft(previous => ({ ...previous, quantityMode: mode, preservedB: undefined,
      qa: mode === "b" ? previous.qa : quantityAInput,
      qb: mode === "a" ? previous.qb : quantityBInput,
    }));
    setIssue("");
  }

  function discardEntryTicket(leg?: EntryTicket["leg"]) {
    const ticket = entryTicket.current;
    if (leg && ticket?.leg !== leg) return;
    entryTicket.current = undefined;
    ticket?.request.abort();
    ticket?.loaded?.discard();
    setTicketNotice("");
  }

  async function chooseEntryLevel(leg: EntryTicket["leg"], side: BookSide, price: number, size: number) {
    const instrument = draft[leg];
    if (!available || draft.explicitDate || !instrument) return;
    const first = leg === "a", priceKey = first ? "pa" : "pb", sourceKey = first ? "sourceA" : "sourceB";
    if (edit) {
      setDraft(p => withMarketEntry(p, { [priceKey]: String(price), [sourceKey]: side }));
      return;
    }
    const step = instrument.quantityStep ?? (first ? sa : sb);
    if (!validRatioQuantity(size) || !validRatioQuantity(step) || size % step !== 0) {
      setIssue(`El volumen publicado de ${instrument.symbol} debe respetar el lote de ${numberLabel(step)}.`);
      return;
    }
    discardEntryTicket();
    setIssue("");
    const fixesBoth = quantityMode !== leg;
    setDraft(p => withMarketEntry(p, {
      [priceKey]: String(price), [sourceKey]: side, quantityMode: fixesBoth ? "fixed" : leg, preservedB: undefined,
      qa: first ? String(size) : quantityAInput,
      qb: first ? quantityBInput : String(size),
    }));
    const context = market.context;
    if (!context?.connected) {
      setTicketNotice("Pata cargada. El mini formulario necesita conexión con Matriz.");
      return;
    }
    const position = first ? draft.direction : sideB;
    const ticket: EntryTicket = { leg, instrumentId: instrument.id, side: position, price, size, step, request: new AbortController() };
    const action = position === 1 ? "Comprar" : "Vender";
    entryTicket.current = ticket;
    setTicketNotice(`Cargando ${instrument.symbol} en el mini formulario…`);
    try {
      ticket.loaded = await preloadOrderTicket(instrument.symbol, price, size, ticket.request.signal, {
        securityId: instrument.id,
        verifyContext: verifySignal => market.verify(context, verifySignal),
        onNativeEdit: () => {
          if (entryTicket.current !== ticket) return;
          entryTicket.current = undefined;
          setTicketNotice("");
        },
      });
      if (ticket.request.signal.aborted) {
        ticket.loaded?.discard();
        return;
      }
      setTicketNotice(`${instrument.symbol} · ${numberLabel(size)} a ${numberLabel(price)}. Revisá el mini formulario y elegí ${action}.`);
    } catch (error) {
      if (ticket.request.signal.aborted || entryTicket.current !== ticket) return;
      entryTicket.current = undefined;
      setTicketNotice(`Pata cargada. ${error instanceof Error ? error.message : "Revisá el mini formulario."}`);
    }
  }

  function changeEntryDate(at: string) {
    discardEntryTicket();
    setDraft(previous => {
      const keepA = previous.sourceA === "manual" || previous.sourceA === "saved";
      const keepB = previous.sourceB === "manual" || previous.sourceB === "saved";
      return {
        ...previous, at, explicitDate: true,
        pa: keepA ? previous.pa : "", sourceA: keepA ? previous.sourceA : "manual",
        pb: keepB ? previous.pb : "", sourceB: keepB ? previous.sourceB : "manual",
        reference: previous.reference?.copiedPrice ? { ...previous.reference, price: "", copiedPrice: false } : previous.reference,
      };
    });
  }

  async function saveEntry() {
    if (goalPending) return;
    const a = draft.a, b = draft.b;
    if (!a || !b) { setIssue("Seleccioná ambos instrumentos, con coincidencia exacta o desde el catálogo."); return; }
    try {
      const targetRatio = ref ? null : automaticGoal ? suggestedGoal ?? null
        : edited && entryGoal === goalInput(edited) ? edited.targetRatio : parseGoal(entryGoal, a, b);
      const openedAt = edited && draft.at === dateInput(edited.openedAt) ? edited.openedAt : new Date(draft.at + ":00-03:00").toISOString();
      const makeLeg = (instrument: TradingInstrument, i: number): TradingLeg => ({ instrument, side: i === 0 ? draft.direction : sideB,
        quantity: i === 0 ? qa : qb, entry: i === 0 ? pa : pb, factor: i === 0 ? fa : fb, step: i === 0 ? sa : sb, ddmm: numeric(i === 0 ? draft.ddmma : draft.ddmmb), exits: [] });
      let next: RatioOperation = { id: edit?.id ?? crypto.randomUUID(), openedAt, direction: draft.direction, commission: baseCommission, fx: edited?.fx ?? 1,
        targetRatio, legs: [makeLeg(a, 0), makeLeg(b, 1)] };
      if (ref) {
        if (!positiveInput(ref.price)) throw Error("Ingresá el precio de C al momento de la apertura.");
        const savedGoal = unchangedSpreadGoal ?? parseSpreadGoal(ref.goal, spreadComparison);
        next.reference = { instrument: ref.instrument, entry: Number(ref.price), invertPair: invertSpread, goal: savedGoal };
        if (sideC !== undefined) {
          if (ref.ddmm.trim() === "") throw Error("Ingresá los DDMM de la pata C, o 0 si no corresponden.");
          next.legs = [next.legs[0], next.legs[1], {
            instrument: ref.instrument, side: sideC, quantity: Number(referenceQuantity), entry: next.reference.entry,
            factor: Number(referenceFactor), step: Number(referenceStep), ddmm: Number(ref.ddmm), exits: [],
          }];
        }
      }
      if (!draft.customCommission && (!broker.ready || broker.error) && !edited) throw Error(broker.error || "Esperando las comisiones de General.");
      for (const leg of next.legs) {
        const commission = legCommission(leg.instrument);
        if (commission !== baseCommission) leg.commission = commission;
      }
      validateOperation(next);
      const wasEdit = !!edit;
      const ok = await commit(base => {
        const old = edit ? base.operations.find(o => o.id === edit.id) : undefined;
        if (edit && (!old || JSON.stringify(old) !== edit.snapshot)) throw Error("La operación cambió. Volvé a pulsar Editar para cargar su estado actual.");
        if (old) next = correctOperation(old, next);
        if (!old && base.operations.length >= MAX_OPERATIONS) throw Error(`El registro admite ${MAX_OPERATIONS} operaciones. Eliminá un registro antes de agregar otro.`);
        const operations = old ? base.operations.map(o => o.id === old.id ? next : o) : [...base.operations, next];
        return { ...base, operations };
      });
      if (ok) {
        clearCloseDraft();
        setSelected(next.id); setEdit(undefined); setAll(isClosed(next)); setView("operations");
        if (!ref && draft.target !== undefined) setDraft(previous => ({ ...previous, target: undefined }));
        setNotice(wasEdit ? "Cambios guardados en la operación." : "Apertura registrada localmente. No se enviaron órdenes.");
      }
    } catch (error) { setIssue(error instanceof Error ? error.message : "Revisá los datos de la apertura."); }
  }
  async function remove(o: RatioOperation) {
    const index = book.operations.findIndex(p => p.id === o.id), snapshot = JSON.stringify(o);
    const ok = await commit(base => {
      if (JSON.stringify(base.operations.find(p => p.id === o.id)) !== snapshot) throw Error("La operación cambió. Revisala antes de eliminarla.");
      return { ...base, operations: base.operations.filter(p => p.id !== o.id) };
    });
    if (ok && scope) { setDeleted({ scope, op: o, index }); if (selected === o.id) setSelected(undefined); if (edit?.id === o.id) { setEdit(undefined); setDraft(emptyDraft()); } setNotice("Registro eliminado. Podés deshacer la eliminación."); }
    return ok;
  }
  function requestRemoval(operation: RatioOperation) {
    if (!available || !scope) return;
    if (isClosed(operation)) void remove(operation);
    else setRemoveRequest({ scope, operation });
  }
  function dismissRemoval() {
    removeDialog.current?.close();
    setRemoveRequest(undefined);
  }
  async function confirmRemoval(operation: RatioOperation) {
    if (!available || !scope) return;
    dismissRemoval();
    const removed = await remove(operation);
    if (current.current.active && marketRef.current.context?.storageScope === scope) {
      setRemovalFocus({ scope, target: removed ? "undo" : "issue" });
    }
  }
  async function undo() {
    const d = deleted;
    if (!d || d.scope !== scope) return;
    const ok = await commit(base => {
      if (base.operations.some(o => o.id === d.op.id) || base.operations.length >= MAX_OPERATIONS) throw Error("No se puede restaurar ese registro en el estado actual.");
      const operations = [...base.operations]; operations.splice(Math.min(d.index, operations.length), 0, d.op); return { ...base, operations };
    });
    if (ok) { setSelected(d.op.id); setDeleted(undefined); setNotice("Registro restaurado."); }
  }
  const allOpenAmounts = op?.legs.map(remaining) ?? [];
  const independentQuantities = closeInput?.independentQuantities;
  const closeAvailable = available && !staleCloseDraft;
  let closeQuantities = op && !staleCloseDraft && !independentQuantities && !quantityDraft ? allOpenAmounts : undefined;
  let closeIssue: string | undefined;
  if (op && !staleCloseDraft && independentQuantities?.some(value => value?.trim())) {
    try {
      const amounts = op.legs.map((_, index) => Number(independentQuantities[index] || 0));
      validateIndependentClose(op, amounts);
      closeQuantities = amounts;
    } catch (error) { closeIssue = error instanceof Error ? error.message : "Revisá las cantidades de cierre."; }
  } else if (op && !staleCloseDraft && !independentQuantities && quantityDraft?.value.trim()) {
    try {
      closeQuantities = partialCloseQuantities(op, quantityDraft.leg, numeric(quantityDraft.value));
    } catch (error) { closeIssue = error instanceof Error ? error.message : "Revisá las cantidades de cierre."; }
  }
  function clearCloseDraft() {
    setCloseDraft(undefined);
    setClosePriceDraft(undefined);
  }
  function changeCloseInput(change: Partial<Omit<ClosePriceDraft, "key" | "snapshot">>) {
    setClosePriceDraft(previous => ({
      ...(previous?.key === closeKey ? previous : { key: closeKey, snapshot: closeSnapshot, prices: [] }), ...change,
    }));
  }
  function setClosePrice(leg: number, value: string, fromMarket = false) {
    const prices = [...(closeInput?.prices ?? [])];
    prices[leg] = { value, fromMarket };
    changeCloseInput({ prices });
  }
  function changeCloseDate(at: string) {
    changeCloseInput({
      at, prices: (closeInput?.prices ?? []).map(price => price?.fromMarket ? undefined : price),
      reference: closeInput?.reference?.fromMarket ? undefined : closeInput?.reference,
    });
  }
  const amountsToClose = closeQuantities ?? allOpenAmounts;
  const referenceOnlyAtClose = !!op && needsCloseReference(op, amountsToClose);
  const closeReferenceLast = closeReferenceQuote?.last;
  const liveCloseReferencePrice = referenceOnlyAtClose && market.context?.connected && !closeReferenceQuote?.issue &&
    closeReferenceLast !== undefined && closeReferenceLast > 0 && Number.isFinite(closeReferenceLast)
    ? formatOptionInput(closeReferenceLast, 21) : "";
  const closeReferencePrice = closeInput?.reference?.value ?? (closeInput?.at ? "" : liveCloseReferencePrice);
  const closeHasPrices = amountsToClose.every((amount, i) => amount === 0 || positiveInput(closePrices[i])) &&
    (!referenceOnlyAtClose || positiveInput(closeReferencePrice));
  const currentCloseDate = view === "operations" && op && !isClosed(op) ? dateInput() : undefined;
  async function registerClose(fraction?: number) {
    if (!op || staleCloseDraft) return;
    if (fraction === undefined && (!closeQuantities || closeIssue)) {
      setIssue(closeIssue || "Ingresá una cantidad válida para el cierre.");
      return;
    }
    const closeFraction = fraction ?? (!independentQuantities && !quantityDraft ? 1 : undefined);
    const ok = await runBookWrite(register => {
      const prices = closePrices.map(Number);
      const at = closeInput?.at ? new Date(closeInput.at + ":00-03:00").toISOString() : new Date().toISOString();
      const referencePrice = referenceOnlyAtClose ? Number(closeReferencePrice) : undefined;
      if (closeFraction !== undefined) {
        return updateReviewedClose(register, { id: op.id, snapshot: closeSnapshot },
          latest => closeOperation(latest, closeFraction, prices, at, referencePrice));
      }
      const close = { id: op.id, prices, at, referencePrice };
      if (independentQuantities && closeQuantities) {
        return registerQuantityClose(register, { ...close, snapshot: closeSnapshot, quantities: closeQuantities });
      }
      if (quantityDraft) return registerQuantityClose(register, { ...close, snapshot: quantityDraft.snapshot,
        leg: quantityDraft.leg, quantity: numeric(quantityDraft.value) });
      throw Error("Ingresá una cantidad válida para el cierre.");
    });
    if (ok) { clearCloseDraft(); setAll(true); setNotice("Cierre registrado localmente con los precios ingresados."); }
  }
  async function changeRecordedClose(key: string, snapshot: string, corrections: CloseCorrection[] | null, referencePrice?: number) {
    if (!op) return false;
    let closed = false;
    const ok = await commit(base => {
      const latest = base.operations.find(o => o.id === op.id);
      if (!latest || JSON.stringify(latest) !== snapshot) throw Error("La operación cambió. Volvé a seleccionar el cierre para revisar los datos.");
      const next = reviseRecordedClose(latest, key, corrections, referencePrice);
      closed = isClosed(next);
      return { ...base, operations: base.operations.map(o => o.id === next.id ? next : o) };
    });
    if (ok) {
      clearCloseDraft();
      if (closed) setAll(true);
      setNotice(corrections ? "Cierre actualizado." : "Cierre eliminado del registro local.");
    }
    return ok;
  }
  function editSecuritiesLoan(operation: RatioOperation, leg: TradingLeg, index: TradingLegIndex, trigger: HTMLButtonElement) {
    const loan = leg.securitiesLoan ?? defaultSecuritiesLoan(operation);
    setLoanDraft({
      operation, leg: index, trigger, annualRate: String(loan?.annualRate ?? DEFAULT_SECURITIES_LOAN_RATE),
      basePrice: loan?.basePrice === undefined ? "" : String(loan.basePrice), startDate: loan?.startDate ?? "",
    });
    setIssue(""); setNotice("");
  }

  function dismissLoanEdit(draft: LoanDraft) {
    loanFocus.current = draft.trigger;
    setLoanDraft(undefined);
  }

  async function saveSecuritiesLoan(draft: LoanDraft, remove = false) {
    const { operation, leg: index } = draft;
    const loan: SecuritiesLoan = { startDate: draft.startDate, annualRate: draft.annualRate === "" ? NaN : Number(draft.annualRate) };
    if (draft.basePrice !== "") loan.basePrice = Number(draft.basePrice);
    const reviewed = { id: operation.id, snapshot: JSON.stringify(operation) };
    const saved = await runBookWrite(register => updateReviewedSecuritiesLoan(register, reviewed, index, remove ? undefined : loan));
    if (saved) {
      dismissLoanEdit(draft);
      setNotice(remove ? "Estimación del préstamo eliminada." : "Estimación del préstamo guardada.");
    }
  }

  const pnlCache = new Map<RatioOperation, ReturnType<typeof operationPnl>>();
  const pnlNow = Date.now();
  function pnlFor(o: RatioOperation) {
    const cached = pnlCache.get(o);
    if (cached) return cached;
    const result = operationPnl(o, quotes, pnlNow);
    pnlCache.set(o, result);
    return result;
  }
  const pnlLines = (o: RatioOperation, field: "realized" | "pending" | "net" | "gross" | "commission" | "ddmm" | "loanInterest") => pnlFor(o)
    .filter(p => field !== "loanInterest" || p.loanInterest !== undefined)
    .map(p => {
      const cost = field === "commission" || field === "ddmm";
      const value = p[field];
      const amount = field === "loanInterest" && value ? -value : value;
      const estimated = p.loanInterest !== undefined && (field === "realized" || field === "pending" || field === "net");
      return <span key={p.currency} className={cost ? "" : signed(amount)} title={(field === "loanInterest" ? undefined : p.issue) ?? (estimated ? "Incluye interés estimado del préstamo de valores" : undefined)}>{money(amount, p.currency)}</span>;
    });
  function operationValue(o: RatioOperation, closed = isClosed(o)) {
    if (closed) {
      const closing = closedMetrics.get(o.id);
      return o.reference ? closing?.spread : closing?.ratio;
    }
    return o.reference ? currentSpread(resolvedOperations.get(o.id) ?? o, quotes) : currentRatio(o, quotes);
  }
  function operationSummary(o: RatioOperation, compact = false) {
    const closed = isClosed(o), value = operationValue(o, closed);
    const [a, b] = o.legs, reference = (resolvedOperations.get(o.id) ?? o).reference;
    const Tag = compact ? "small" : "p";
    const closing = closed ? closedMetrics.get(o.id) : undefined;
    const when = tradeLabel(closing ? Date.parse(closing.at) : undefined);
    if (reference) {
      const start = spreadAt(a.entry, b.entry, reference.entry, reference.instrument.priceFactor, reference.invertPair);
      const goal = reference.goal;
      const reached = !closed && spreadGoalReached(goal, value);
      const status = closed ? "" : value === undefined ? " · sin cotización" : reached ? " · alcanzado" : " · pendiente";
      return <>
        <span title={reference.instrument.priceFactor === undefined ? missingPriceFactor : closed ? `Brecha de entrada y último cierre con ambas patas · ${when}` : "Brecha de entrada y actual"}>{!compact && "Brecha · "}{ratioLabel(start, "percent")} → {ratioLabel(value, "percent")}</span>
        <Tag className={reached ? "ro-up" : ""}>{goal ? `Objetivo de brecha ${comparisonSymbol(goal.comparison)} ${ratioLabel(goal.value, "percent")}${status}` : "Sin objetivo de brecha"}</Tag>
      </>;
    }
    const reached = !closed && goalReached(o, value);
    const status = closed ? "" : reached ? " · alcanzado" : " · pendiente";
    return <>
      <span title={closed ? `A/B de entrada y último cierre con ambas patas · ${when}` : "A/B de entrada y actual"}>{pairRatioLabel(a.entry / b.entry, a.instrument, b.instrument)} → {pairRatioLabel(value, a.instrument, b.instrument)}</span>
      <Tag className={reached ? "ro-up" : ""} title={compact && o.targetRatio !== null ? "Objetivo de ratio" : undefined}>{o.targetRatio === null ? "Sin objetivo de ratio" : `${compact ? "" : "Objetivo "}${comparisonSymbol(goalComparison(o.direction))} ${pairRatioLabel(o.targetRatio, a.instrument, b.instrument)}${status}`}</Tag>
    </>;
  }
  const selectedPnl = op ? pnlFor(op) : [];
  const bothPairedLegsOpen = op && remaining(op.legs[0]) > 0 && remaining(op.legs[1]) > 0;
  const monitorValues = useMemo(() => {
    if (view !== "monitor" || !monitorOrdering.ready) return [];
    const tradedDays = new Map<number, number>();
    const tradedToday = (tradedAt?: number) => {
      if (tradedAt === undefined) return false;
      const day = tradedDays.get(tradedAt) ?? marketDay(tradedAt);
      tradedDays.set(tradedAt, day);
      return day === today;
    };
    return visibleWatch.map(pair => {
      const chartPair = monitorChartPair(pair);
      const reverse = chartPair !== pair;
      const a = quotes[pair.a.id], b = quotes[pair.b.id], c = referenceCQuote(quotes, pair);
      const [ratioA, ratioB] = reverse ? [b, a] : [a, b];
      const result = calculateRatio(ratioA, ratioB, c);
      const band = monitorCloses.get(pair.id)?.band;
      const deviation = band && tradedToday(a?.tradedAt) && tradedToday(b?.tradedAt) && (!pair.c || tradedToday(c?.tradedAt))
        ? ratioDeviation(result.ratio, band) : undefined;
      return { id: pair.id, pair, chartPair, reverse, a, b, c, band, deviation, result, updatedAt: ratioUpdatedAt(ratioA, ratioB, c) };
    });
  }, [view, monitorOrdering.ready, visibleWatch, quotes, monitorCloses, today]);
  const filteredMonitorValues = useMemo(() => threshold ? monitorValues.filter(row => (row.deviation?.level ?? 0) >= threshold) : monitorValues,
    [monitorValues, threshold]);

  const autoFx = scan.enabled && !scan.fx ? monitoredFx(watch, quotes, today) : undefined;
  const scanInputs = useMemo(() => scan.enabled ? { scan, fx: scan.fx ? Number(scan.fx) : autoFx,
    fees: broker.ready && !broker.error ? broker.rates : undefined } : undefined,
    [scan, autoFx, broker.ready, broker.error, broker.rates]);
  const previousScan = useRef<{ params: typeof scanInputs; rows: ReturnType<typeof scanRows> } | undefined>(undefined);
  const snapshot = useMemo(() => {
    if (!scanInputs) return;
    const previous = previousScan.current;
    return { params: scanInputs, rows: scanRows(filteredMonitorValues, scanInputs.scan, scanInputs.fx, scanInputs.fees,
      previous?.params === scanInputs ? previous.rows : undefined) };
  }, [filteredMonitorValues, scanInputs]);
  useEffect(() => { previousScan.current = snapshot; }, [snapshot]);
  const opportunities = snapshot?.rows.results;
  const candidates = useMemo(() => opportunities && scan.only ? filteredMonitorValues.filter(row => opportunities.get(row.id)?.pass) :
    filteredMonitorValues, [opportunities, scan.only, filteredMonitorValues]);
  useEffect(() => {
    const drag = gridDragRef.current;
    if (drag?.kind === "watch" && !candidates.some(row => row.id === drag.from)) clearGridDrag();
  }, [candidates]);
  const selectedResult = opportunities && historyPair && candidates.some(r => r.id === historyPair.id) && opportunities.get(historyPair.id);
  const monitorRows = useMemo(() => projectGrid(candidates, "watch", monitorSort, ({ pair, a, b, c, result, updatedAt, deviation }, column) => {
    if (column === "usd" || column === "net") return opportunities?.get(pair.id)?.trade?.[column];
    if (column === "deviation") return deviation?.z;
    if (column === "pair") return pairLabel(pair);
    if (column === "updated") return updatedAt;
    if (column === "a") return a?.issue ? undefined : a?.last;
    if (column === "b") return b?.issue ? undefined : b?.last;
    if (column === "c") return c?.issue ? undefined : c?.last;
    return column === "daily" ? result.change : shownRatio(result.ratio, !!pair.c || sameCurrency(pair.a, pair.b));
  }), [candidates, opportunities, monitorSort, projectGrid]);
  const pnlCurrencies = [...new Set(book.operations.flatMap(o => o.legs.map(l => l.instrument.currency)))].sort();
  const sortCurrency = pnlCurrencies.includes(pnlCurrency) ? pnlCurrency : pnlCurrencies[0] || "ARS";
  const operationsRows = projectGrid(book.operations.filter(o => all || !isClosed(o)), "operations", operationsSort, (operation, column) => {
    if (column === "pair") return operation.reference ? pairLabel(operationPair(operation)) : operation.legs.map(l => l.instrument.symbol).join("/");
    if (column === "status") return operationStatus(operation);
    if (column === "quantity") return remaining(operation.legs[0]);
    const [a, b] = operation.legs;
    if (column === "updated") return operationQuoteTime(resolvedOperations.get(operation.id) ?? operation, quotes);
    if (column === "ratio") {
      return shownRatio(operationValue(operation), !!operation.reference || sameCurrency(a.instrument, b.instrument));
    }
    if (column === "realized" || column === "pending" || column === "net") return pnlFor(operation).find(p => p.currency === sortCurrency)?.[column];
    return undefined;
  });
  const monitorRowIds = monitorRows.map(row => row.id), operationsRowIds = operationsRows.map(row => row.id);
  const visibleWatchSelection = new Set(monitorRowIds.filter(id => watchSelection.has(id)));
  const allVisibleSelected = monitorRows.length > 0 && visibleWatchSelection.size === monitorRows.length;
  const removingWatchGroup = watchEditor?.kind === "remove-group";
  const watchDialogLabel = removingWatchGroup ? "Eliminar grupo" : watchEditor?.kind === "group" ? "Nuevo grupo" :
    watchEditor?.kind === "move" ? "Mover a grupo" : watchEditor?.pairId ? "Editar ratio" : "Nuevo ratio";
  const watchSubmitLabel = removingWatchGroup ? "Eliminar grupo" : watchEditor?.kind === "group" ? "Crear grupo" :
    watchEditor?.kind === "move" ? "Mover ratios" : watchEditor?.pairId ? "Guardar cambios" : "Agregar ratio";
  const enteringWatchGroup = watchEditor?.kind === "group" || watchGroup === newWatchGroup;
  const operationsHeader = (label: string, column: string) => <GridSortHeader label={label} column={column} sort={operationsSort} disabled={!ready}
    description={column === "quantity" ? "Ordenar por la cantidad abierta de A" : ["realized", "pending", "net"].includes(column) ? `Ordenar importes en ${currencyLabel(sortCurrency)}; sin valor al final` : undefined}
    onSort={key => changeGridSort("operations", key)} />;

  function leg(key: "a" | "b") {
    const first = key === "a", instrument = draft[key], quote = instrument ? quotes[instrument.id] : undefined;
    const side = first ? draft.direction : -draft.direction, priceKey = first ? "pa" : "pb", factorKey = first ? "fa" : "fb", stepKey = first ? "sa" : "sb", sourceKey = first ? "sourceA" : "sourceB";
    const selectedPrice = numeric(draft[priceKey]), source = draft[sourceKey];
    const last = quote?.issue ? undefined : quote?.last, priceChange = dailyPriceChange(quote);
    const legLabel = `Pata ${key.toUpperCase()}`;
    const position = side === 1 ? "Long" : "Short", action = side === 1 ? "Compra" : "Venta";
    const opposite = side === 1 ? "Short" : "Long";
    const ticker = instrument?.symbol || legLabel;
    const quantityReadOnly = quantityMode !== "fixed" && quantityMode !== key;
    const quantityStatus = quantityMode === "fixed" ? "Cantidad fijada" : !quantityReadOnly ? "Cantidad base"
      : draft.preservedB !== undefined ? "Cantidad registrada" : `Calculada desde ${quantityMode.toUpperCase()}`;
    const identity = <div className="ro-leg-header-identity">
      <div><strong className="ro-leg-title">{instrument?.symbol || `Instrumento ${key.toUpperCase()}`}</strong><small className="ro-leg-label">{legLabel}</small></div>
      <button type="button" className="ro-leg-side" disabled={!available || partiallyClosed} onClick={reverseDirection}
        title={`Invertir lados · ${ticker} pasa a ${opposite}`}
        aria-label={`${ticker} ${position} ${action}. Invertir lados y pasar ${ticker} a ${opposite}`}>
        <span><strong>{position}</strong><small>{action}</small></span><span aria-hidden="true">⇄</span>
      </button>
    </div>;
    const marketSummary = <div className="ro-leg-header-market">
      <div className="ro-leg-header-quote"><button type="button" className="ro-header-last" disabled={!available || draft.explicitDate || last === undefined} title={draft.explicitDate ? "Ingresá el precio histórico" : "Usar este precio de mercado"} aria-label={`Usar último de ${key.toUpperCase()}`} onClick={() => { if (last !== undefined) { discardEntryTicket(key); setDraft(p => withMarketEntry(p, { [priceKey]: input(last), [sourceKey]: "last" })); } }}><OptionQuoteValue key={instrument?.id || key} value={last} formatValue={numberLabel} /></button>
        <span className={signed(priceChange)} aria-label={`Variación diaria de ${key.toUpperCase()}`} title={priceChange === undefined ? quote?.issue || "Sin referencia diaria del instrumento" : "(Precio actual / referencia diaria − 1) × 100"}>{priceChange === undefined ? "—" : dailyLabel(priceChange)}</span>
      </div>
    </div>;
    return <section className="ro-leg" data-leg={key} aria-label={legLabel} key={key}>
      <header data-position={side === 1 ? "long" : "short"}>
        {first ? <>{marketSummary}{identity}</> : <>{identity}{marketSummary}</>}
      </header>
      <div className="ro-entry-fields"><div className="ro-leg-instrument"><InstrumentPicker key={`${pickerSession}-${key}`} label={`Instrumento ${key.toUpperCase()}`} value={instrument} onChange={i => selectInstrument(key, i as TradingInstrument | undefined)} search={priceSearch} disabled={!available || partiallyClosed} /></div>
        <label><span title={`Precio de entrada ${key.toUpperCase()}`}>Precio de entrada {key.toUpperCase()}</span><input aria-label={`Precio de entrada ${key.toUpperCase()}`} type="number" min="0" step="any" value={draft[priceKey]} disabled={!available}
          onChange={e => { discardEntryTicket(key); const value = e.target.value; setDraft(p => ({ ...p, [priceKey]: value, [sourceKey]: "manual" })); }} required />
          <small className="ro-price-source">{source === "pending-bid" || source === "pending-ask" ? "Esperando mejor punta…" : `Precio elegido: ${entrySourceLabels[source]}`}</small>
        </label>
        <div className="ro-entry-quantity">
          <label><span title={`${edit ? "Cantidad total" : "Cantidad"} ${key.toUpperCase()} · ${instrument?.quantityUnit || "unidades"}`}>{edit ? "Cantidad total" : "Cantidad"} {key.toUpperCase()} · {instrument?.quantityUnit || "unidades"}</span>
            <input aria-label={`Cantidad ${key.toUpperCase()}`} type="number" min={(first ? sa : sb) || 1} step={(first ? sa : sb) || 1}
              value={first ? quantityAInput : quantityBInput} readOnly={quantityReadOnly} required={!quantityReadOnly} disabled={!available}
              aria-describedby={`ro-entry-quantity-${key}-status`}
              onChange={e => {
                discardEntryTicket(key);
                const quantity = e.target.value;
                setDraft(p => first ? { ...p, qa: quantity, preservedB: undefined } : { ...p, qb: quantity });
              }} />
            <small id={`ro-entry-quantity-${key}-status`} className="ro-price-source">{quantityStatus}</small>
          </label>
        </div>
      </div>
      <RatioOrderBook leg={first ? "A" : "B"} quote={quote} selectedPrice={selectedPrice} selectedSide={source === "bid" || source === "ask" ? source : undefined} disabled={!available || !!draft.explicitDate}
        includeVolume={!edit} onChoose={(bookSide, level) => void chooseEntryLevel(key, bookSide, level.price, level.size)} />
      <div className="ro-leg-footer"><small>{instrument ? `${instrumentKind(instrument.cfi)} · ${currencyLabel(instrument.currency)} · ${instrument.amountFactor === .01 ? "precio por 100 nominales" : `monto = cantidad × precio × ${numberLabel(numeric(draft[factorKey]))}`}` : "Seleccioná el instrumento"}<br />Última operación: {tradeLabel(quote?.tradedAt)}</small></div>
      {instrument && (!instrument.amountFactor || !instrument.quantityStep) && <div className="ro-manual-units">
        {!instrument.amountFactor && <label>Factor monetario por unidad<input type="number" min="0" step="any" value={draft[factorKey]} disabled={!available || partiallyClosed} required onChange={e => setDraft(p => ({ ...p, [factorKey]: e.target.value }))} /></label>}
        {!instrument.quantityStep && <label>Lote mínimo<input type="number" min="1" step="1" value={draft[stepKey]} disabled={!available || partiallyClosed} required
          onChange={e => { discardEntryTicket(key); const step = e.target.value; setDraft(p => ({ ...p, [stepKey]: step })); }} /></label>}
      </div>}
      {ref && <div className="ro-leg-sizing">
        {sizing(key)}
        {!first && <small>{quantityHint}</small>}
      </div>}
    </section>;
  }

  function sizing(key: "a" | "b") {
    const first = key === "a", instrument = draft[key], ddmmKey = first ? "ddmma" : "ddmmb";
    const defaultDdmm = instrument ? defaultMarketRights(instrument) : undefined;
    return <div className="ro-sizing-leg" aria-label={`Gastos y monto de ${key.toUpperCase()}`}>
      <label>DDMM {key.toUpperCase()} %<input aria-label={`DDMM ${key.toUpperCase()} %`} type="number" min="0" max="100" step="0.0001" value={draft[ddmmKey]} disabled={!available} onChange={e => setDraft(p => ({ ...p, [ddmmKey]: e.target.value }))} required />
        <small>{instrument && defaultDdmm !== undefined ? `BYMA ${input(defaultDdmm)}%${["Acción", "CEDEAR", "Opción"].includes(instrumentKind(instrument.cfi)) ? " · IVA incluido" : ""}` : "Sin tarifa automática. Completá la tasa"}</small></label>
      <span>Monto {key.toUpperCase()}<strong>{money(first ? qa * pa * fa : qb * pb * fb, instrument?.currency || "")}</strong></span>
    </div>;
  }

  const sourceLeg = quantityMode === "b" ? "B" : "A", calculatedLeg = sourceLeg === "A" ? "B" : "A";
  const quantityHint = quantityMode === "fixed" ? "Las dos cantidades quedan fijadas." : draft.preservedB !== undefined
    ? "Se conserva la cantidad B registrada. Cambiar A sincroniza ambos nominales."
    : mixed ? `${calculatedLeg} copia los nominales de ${sourceLeg}. Ambas cantidades deben respetar su lote.`
      : `${calculatedLeg} se ajusta al lote más cercano para igualar montos.`;
  const entrySizing = view === "opening" && !ref && <div className="ro-sizing">{sizing("a")}{sizing("b")}<small>{quantityHint} DDMM y factores quedan guardados en cada pata.</small></div>;
  const entryActions = <div className="ro-entry-footer">
    <button className="ro-primary" type="submit" disabled={!available || goalPending}>{busy ? "Guardando…" : edit ? "Guardar cambios" : "Abrir operación"}</button>
    {goalPending && <button ref={restoreGoalFocus} type="button" disabled={!available}
      onClick={() => setDraft(p => ({ ...p, target: "" }))}>Omitir objetivo</button>}
    <button type="button" disabled={busy} onClick={() => { const wasEdit = !!edit; setEdit(undefined); setDraft(emptyDraft()); setView(wasEdit ? "operations" : "monitor"); setIssue(""); setPickerSession(n => n + 1); }}>{edit ? "Cancelar edición" : "Volver al monitor"}</button>
    <small>Registro local de las patas ingresadas. Verificá las ejecuciones y tenencias en tu cuenta.</small>
  </div>;

  return <section className="ct-ratio-ops" aria-label="Operaciones de ratios">
    <nav className="ro-steps" aria-label="Pasos de ratios">
      {views.map(([key, label, icon], i) => (
        <button key={key} type="button" aria-pressed={view === key} disabled={busy} onClick={() => { setView(key); setIssue(""); if (key === "operations" && !selected) setSelected(book.operations.find(o => all || !isClosed(o))?.id); }}>
          <ToolbarIcon name={icon} />
          <span>{i + 1} · {label}{key === "operations" ? ` (${ready ? book.operations.filter(o => !isClosed(o)).length : 0})` : ""}</span>
        </button>
      ))}
    </nav>
    {currentIssue && !(watchEditor && issue) && <p ref={issueMessage} className="ro-issue" role="alert" tabIndex={-1}>{currentIssue}</p>}
    {!ready && !market.issue && !session?.error && <p role="status">Cargando el registro de la cuenta activa…</p>}
    {notice && <div className="ro-notice" role="status">{notice}{deleted?.scope === scope && <button ref={undoRemovalButton} type="button" disabled={!available} onClick={() => void undo()}>Deshacer eliminación</button>}</div>}
    {view === "monitor" && <div className="ro-monitor">
      <div className="ro-grid-tools ro-monitor-toolbar">
        <div className="ro-pair-actions" role="group" aria-label="Agregar pares al Monitor">
          <button type="button" className="ro-primary" aria-haspopup="dialog" disabled={!available}
            onClick={event => openWatchEditor({ kind: "pair" }, event.currentTarget)}>
            <ToolbarIcon name="plus" size={14} />Agregar ratio
          </button>
          <button type="button" className="ro-defaults" disabled={!available} onClick={() => void loadDefaults(true)}>
            <ToolbarIcon name="listPlus" size={14} />{loadingDefaults ? "Cargando pares…" : "Agregar pares predeterminados"}
          </button>
        </div>
        <div className="ro-alert-controls" role="group" aria-label="Alertas dinámicas">
          <label><input ref={alertSwitch} type="checkbox" role="switch" checked={alertPreferences.enabled} disabled={alertPreferences.disabled}
            onChange={event => void alertPreferences.change("enabled", event.target.checked)} />Detectar saltos intradiarios</label>
          <label><input type="checkbox" checked={alertPreferences.popups} disabled={alertPreferences.disabled || !alertPreferences.enabled}
            onChange={event => void alertPreferences.change("popups", event.target.checked)} />Mostrar aviso emergente</label>
        </div>
        {scanner.allowed && <button type="button" className="ro-scan-toggle" aria-label="Oportunidades" aria-pressed={scan.enabled}
          disabled={!scanner.ready} onClick={() => {
            clearGridDrag(); setHistorySelection(undefined); scanner.change({ enabled: !scan.enabled });
          }}>Oportunidades</button>}
        <button type="button" className="ro-manual-order" disabled={!monitorOrdering.ready || !monitorSort} onClick={() => changeGridSort("watch")}>Orden manual</button>
      </div>
      {monitorOrdering.error && <p className="ro-issue" role="alert">{monitorOrdering.error}</p>}
      {(alertPreferences.enabled || alertPreferences.error) && <div className="ro-alert-status">
        {alertPreferences.enabled && <small role="status">{monitorAlerts.issue || (!market.context?.connected ? "Esperando conexión de mercado."
          : !watch.length ? "Agregá pares al Monitor." : `Calibrados ${monitorAlerts.calibrated}/${watch.length}`)}</small>}
        {alertPreferences.error && <small role="alert">{alertPreferences.error}</small>}
      </div>}
      {alertNotice && noticePair && <aside className="ro-alert-toast" aria-label="Aviso de salto intradiario">
        <div role="status"><strong><ToolbarIcon name="alert" />{pairLabel(noticePair)}</strong><small>{monitorAlertDetail(alertNotice, noticePair)}</small>
          {monitorAlerts.noticeCount > 1 && <small>{monitorAlerts.noticeCount} avisos pendientes</small>}</div>
        <button ref={alertControlRef} type="button" aria-haspopup="dialog" onClick={event => openAlertChart(alertNotice, event.currentTarget)}>Ver intradiario</button>
        <button ref={alertControlRef} type="button" aria-label="Cerrar aviso de salto intradiario" onClick={() => monitorAlerts.dismiss(alertNotice.pairId)}><ToolbarIcon name="close" /></button>
      </aside>}
      {chartFromAlert && alertChart && <IntradayDialog pair={{ ...monitorChartPair(chartFromAlert), format: defaultRatioFormat(chartFromAlert.a, chartFromAlert.b) }}
        alertDetail={monitorAlertDetail(alertChart.alert, chartFromAlert)}
        initialView={chartFromAlert.c ? "spread" : "comparison"} close={() => {
          const { trigger } = alertChart;
          setAlertChart(undefined);
          requestAnimationFrame(() => (trigger.isConnected ? trigger : alertSwitch.current)?.focus());
        }} />}
      {ready && <div className="ro-watch-group-row">
        <div className="ro-watch-tabs" role="group" aria-label="Filtrar ratios por grupo" ref={watchTabs}>
          <button type="button" aria-pressed={monitorFilter === undefined} onClick={() => changeWatchFilter()}>
            Todos <small>{book.watch.length}</small>
          </button>
          <div className="ro-watch-group-scroll">
            {book.watchGroups?.map(group => <button key={group.id} type="button" aria-pressed={monitorFilter === group.id}
              onClick={() => changeWatchFilter(group.id)}>{group.name} <small>{watchGroupCounts.get(group.id) ?? 0}</small></button>)}
            <button type="button" aria-pressed={monitorFilter === ""} onClick={() => changeWatchFilter("")}>
              Sin grupo <small>{watchGroupCounts.get("") ?? 0}</small>
            </button>
          </div>
        </div>
        {opportunities && <ScanControls value={scan} change={scanner.change} autoFx={autoFx} pending={!indicator.ready || indicator.busy}
          count={[...opportunities.values()].filter(o => o.pass).length} signal={indicator.value}
          period={n => { setHistorySelection(undefined); void indicator.change("months", n); }}/>}
        <div className="ro-watch-group-actions" role="group" aria-label="Administrar grupos del Monitor">
          <button type="button" aria-haspopup="dialog" disabled={!available}
            onClick={event => openWatchEditor({ kind: "group" }, event.currentTarget)}>
            <ToolbarIcon name="folderPlus" size={14} />Nuevo grupo
          </button>
          {monitorFilter && <button type="button" className="ro-remove-group ro-danger" aria-haspopup="dialog" disabled={!available}
            onClick={event => openWatchEditor({ kind: "remove-group", id: monitorFilter, name: watchGroupLabel(monitorFilter) }, event.currentTarget)}>
            <ToolbarIcon name="clear" size={14} />Eliminar grupo
          </button>}
        </div>
        {threshold > 0 && <small>{monitorRows.length} de {visibleWatch.length} ratios</small>}
      </div>}
      {visibleWatchSelection.size > 0 && <div className="ro-watch-bulk">
        <span role="status">{visibleWatchSelection.size} {visibleWatchSelection.size === 1 ? "ratio seleccionado" : "ratios seleccionados"}</span>
        <button type="button" aria-haspopup="dialog" disabled={!available}
          onClick={event => openWatchEditor({ kind: "move", ids: visibleWatchSelection }, event.currentTarget)}>Mover a grupo</button>
      </div>}
      {ready && watchNotice && <div className="ro-watch-bulk">
        <span role="status">{watchNotice.message}</span>
        {watchNotice.destination !== undefined && monitorFilter !== undefined && monitorFilter !== watchNotice.destination && <button type="button"
          onClick={() => changeWatchFilter(watchNotice.destination, true)}>Ver {watchGroupLabel(watchNotice.destination)}</button>}
      </div>}
      {scan.enabled && scanner.error && <p role="alert">{scanner.error}</p>}
      <div className={historyPair ? "ro-monitor-content--history" : undefined}>
      <div>
      <div ref={watchTable} className="ro-table-wrap ro-grid-wrap ro-monitor-wrap"><table className="ro-monitor-table" data-scanning={scan.enabled || undefined}><thead><tr>
        <GridSortHeader label="Par A/B" column="pair" sort={monitorSort} disabled={!monitorOrdering.ready} onSort={key => changeGridSort("watch", key)}
          leading={<><GridColumnPicker label="Monitor" columns={monitorColumns} preferences={monitorPreferences} iconOnly>
            <div className="ro-band-settings">
              <strong>Bandas del indicador</strong>
              <div className="ro-band-field" role="group" aria-label="Tipo de banda del indicador">
                <span>Tipo de banda</span><div className="ro-band-choices">{indicatorModes.map(([mode, caption]) =>
                  <button key={mode} type="button" aria-pressed={indicator.value.mode === mode} aria-disabled={!indicator.ready || indicator.busy}
                    onClick={() => void indicator.change("mode", mode)}>{caption}</button>)}</div>
              </div>
              <div className="ro-band-field" role="group" aria-label="Período del indicador">
                <span>Período</span><div className="ro-band-choices">{indicatorPeriods.map(([months, caption]) =>
                  <button key={months} type="button" aria-pressed={indicator.value.months === months} aria-disabled={!indicator.ready || indicator.busy}
                    onClick={() => void indicator.change("months", months)}>{caption}</button>)}</div>
              </div>
              {indicator.error && <small role="alert">{indicator.error}</small>}
            </div>
            <strong>Columnas visibles</strong>
          </GridColumnPicker>
            <input type="checkbox" className="ro-watch-check" aria-label="Seleccionar filas visibles" disabled={!available || !monitorRows.length}
              checked={allVisibleSelected} ref={element => { if (element) element.indeterminate = !allVisibleSelected && visibleWatchSelection.size > 0; }}
              onChange={event => setWatchSelection(new Set(event.target.checked ? monitorRowIds : []))} /></>} />
        {monitorColumns.map(([column, label]) => showMonitor(column) && (column !== "c" || hasReference) && <Fragment key={column}>
          <GridSortHeader label={label} column={column} sort={monitorSort} disabled={!monitorOrdering.ready} onSort={key => changeGridSort("watch", key)} />
          {column === "ratio" && <GridSortHeader label="Desvío" column="deviation" sort={monitorSort} disabled={!monitorOrdering.ready} onSort={key => changeGridSort("watch", key)} />}
        </Fragment>)}
        {scan.enabled ? <><th scope="col">Operación</th><th scope="col">USD / pata</th><th scope="col">Entrada</th><th scope="col">Objetivo</th>
          <th scope="col"><div className="ro-net-order">{["usd", "net"].map(key => <button key={key} type="button"
            aria-pressed={monitorSort?.column === key} onClick={() => changeGridSort("watch", key)}>
            {key === "usd" ? "Neto USD" : "%"} {monitorSort?.column === key ? monitorSort.direction === "desc" ? "↓" : "↑" : "↕"}</button>)}</div></th>
          <th scope="col">Estado</th></> : <th scope="col">Grupo</th>}
        <th scope="col" aria-label="Acciones del par"><div className="ro-deviation-filter" role="group" aria-label="Filtrar ratios por desvío">
          <ToolbarIcon name="filter" size={13} />
          {deviationFilters.map(([limit, caption, name]) => <button key={limit} type="button" aria-label={name} title={name}
            aria-pressed={threshold === limit} disabled={!ready} onClick={() => {
              if (scope && threshold !== limit) { clearGridDrag(); setDeviationFilter({ scope, threshold: limit }); }
            }}>{caption}</button>)}
        </div></th></tr></thead><tbody>{ready && monitorRows.map(({ pair: p, chartPair, reverse, a, b, c, result, updatedAt, band, deviation }) => {
        const label = pairLabel(p);
        const rate = isRateInstrument(p.a) || isRateInstrument(p.b);
        const monitorOnly = isMonitorOnly(p.a) || isMonitorOnly(p.b);
        const formula = reverse ? "B/A" : "A/B";
        const reference = referenceCFormula(p.c);
        const deviationLabel = deviation && band && `${formatRatioDeviation(deviation.z)} · ${band.closes.length} cierres coincidentes · ${indicator.value.mode === "static" ? "Estáticas" : "Móviles"} · ${indicator.value.months === 1 ? "1 mes" : "3 meses"}`;
        const selectedHistory = historyPair === p;
        const candidate = opportunities?.get(p.id);
        const alert = monitorAlerts.markers.get(p.id);
        return <tr key={p.id} ref={restoreMonitorFocus} data-row-id={p.id} {...rowDrop("watch", p.id)} onClick={event => {
          if (!(event.target as Element).closest("button,input,select,a")) openMonitorHistory(p);
        }} className={dropTarget === `watch:${p.id}` ? "ro-drop-target" : gridDrag?.from === p.id ? "ro-dragging" : selectedHistory ? "ro-selected" : undefined}><td><div className="ro-pair-cell">
          <input type="checkbox" className="ro-watch-check" aria-label={`Seleccionar ${label}`} disabled={!available}
            checked={visibleWatchSelection.has(p.id)} onChange={event => {
              const next = new Set(visibleWatchSelection);
              if (event.target.checked) next.add(p.id); else next.delete(p.id);
              setWatchSelection(next);
            }} />
          {rowHandle("watch", p.id, `par ${label}`, monitorRowIds)}<div><strong title={`${p.a.symbol}/${p.b.symbol}`}>{label}</strong><small>{currencyLabel(p.a.currency)} / {currencyLabel(p.b.currency)}{p.c ? ` · brecha (${formula} ÷ ${reference} − 1) × 100` : rate ? " · tasas TNA" : ""}</small></div>
          {alert && <button ref={alertControlRef} type="button" className="ro-alert-marker" aria-haspopup="dialog" aria-label={`Ver alerta de ${label}`}
            title={monitorAlertDetail(alert, p)} onClick={event => openAlertChart(alert, event.currentTarget)}><ToolbarIcon name="alert" /></button>}</div></td>
          {showMonitor("a") && <td title={`Última operación A: ${tradeLabel(a?.tradedAt)}`}><OptionQuoteValue key={p.a.id} value={a?.issue ? undefined : a?.last} formatValue={n => numberLabel(n) + (isRateInstrument(p.a) ? "% TNA" : "")} /></td>}
          {showMonitor("b") && <td title={`Última operación B: ${tradeLabel(b?.tradedAt)}`}><OptionQuoteValue key={p.b.id} value={b?.issue ? undefined : b?.last} formatValue={n => numberLabel(n) + (isRateInstrument(p.b) ? "% TNA" : "")} /></td>}
          {showMonitor("c") && hasReference && <td title={p.c ? `${p.c.symbol} · ${reference} · ${tradeLabel(c?.tradedAt)}` : undefined}>{p.c ? <OptionQuoteValue key={p.c.id} value={c?.issue ? undefined : c?.last} formatValue={numberLabel} /> : "—"}</td>}
          {showMonitor("ratio") && <td className="ro-ratio" title={result.issue || (p.c ? `((${formula}) ÷ ${reference} − 1) × 100. Diferencia absoluta |${formula} − ${reference}| entre paréntesis.` : undefined)}>
            <span className="ro-monitor-ratio-value">
              <OptionQuoteValue key={pairKey(p)} value={result.ratio} formatValue={n => p.c ? ratioLabel(n, "percent", result.absoluteDifference).replace(/^\+/, "") : pairRatioLabel(n, p.a, p.b)} />
            </span>
          </td>}
          {showMonitor("ratio") && <td className="ro-deviation">
            {deviation && band && scope ? <button type="button" className="ro-deviation-chip" data-level={deviation.level} ref={restoreMonitorFocus}
                title={deviationLabel} aria-label={`Ver histórico de ${label} · ${deviationLabel}`}
                aria-controls={selectedHistory && historySample ? historyPanelId : undefined}
                onClick={event => openMonitorHistory(p, event.currentTarget)}>
              <DeviationScale z={deviation.z} />
            </button> : "—"}
          </td>}
          {showMonitor("daily") && <td className={`ro-daily ${signed(result.change)}`} title={result.referenceIssue || result.issue || "(Ratio actual / ratio de referencia diaria − 1) × 100"}>{result.change === undefined ? "—" : dailyLabel(result.change)}</td>}
          {showMonitor("updated") && <td className="ro-updated" title={`Hora de mercado del último precio de A/B${p.c ? "/C" : ""}: ${tradeLabel(updatedAt)}`}>{ratioTimeLabel(updatedAt)}</td>}
          {candidate ? <ScanCells p={p} result={candidate} settings={scan} change={scanner.change}/> :
            <td className="ro-watch-group-name">{watchGroupLabel(p.groupId ?? "")}</td>}
          <td><div className="ro-actions">
            <RatioChartLink pair={chartPair} />
            <IntradayChartButton pair={{ ...chartPair, format: defaultRatioFormat(chartPair.a, chartPair.b) }} />
            <button type="button" className="ro-history-button" ref={selectedHistory ? historyButton : undefined} aria-pressed={selectedHistory}
              aria-controls={selectedHistory ? historyPanelId : undefined}
              aria-label={`Histórico diario de ${label}`} onClick={() => selectedHistory ? setHistorySelection(undefined) : openMonitorHistory(p)}>Histórico</button>
            <button type="button" className="ro-monitor-operation" disabled={!available || monitorOnly || !!candidate && !candidate.trade} title={monitorOnly ? "A y B deben admitir el registro de una posición." : undefined} onClick={() => begin(p, candidate?.trade)}>{monitorOnly ? "Sólo monitor" : "Abrir operación"}</button>
            <button type="button" aria-label={`Editar ${label}`} title="Editar ratio" aria-haspopup="dialog" disabled={!available}
              onClick={event => openWatchEditor({ kind: "pair", pairId: p.id }, event.currentTarget)}><GridActionIcon action="edit" /></button>
            <button type="button" disabled={!available || !!p.c} aria-label={`Invertir ${label}`} title={p.c ? "Comparación (A/B)/C; agregá otra fórmula para cambiar el sentido" : "Invertir A/B"} onClick={() => void commit(base => invertWatchPair(base, p.id))}><ToolbarIcon name="exchange" size={14} /></button>
            <button type="button" disabled={!available} aria-label={`Quitar par ${label}`} onClick={() => void commit(base => ({ ...base, watch: base.watch.filter(x => x.id !== p.id) }))}><ToolbarIcon name="close" /></button>
          </div></td></tr>;
      })}</tbody></table></div>
      {ready && monitorOrdering.ready && !monitorRows.length && <p className="ro-empty">{scan.enabled && scan.only ? "Ningún par cumple con estos filtros." : threshold > 0 ?
        `No hay ratios fuera de ±${threshold}σ con los datos disponibles.` : monitorFilter === undefined ?
        "Agregá un par al Monitor. Cuando decidas entrar, pulsá Abrir operación." : "Todavía no hay ratios en este grupo."}</p>}
      {scan.enabled && <small className="ro-scan-note">Estimación por pata · B y dólar constantes · Comisiones y DDMM de ida y vuelta. Sumá préstamo y deslizamiento en Extra %. Disponibilidad de préstamo sin verificar. {autoFx ? "MEP AL30 " + numberLabel(autoFx) : scan.fx ? "Dólar manual" : "Ingresá ARS/USD para pares en pesos."}</small>}
      </div>
      {historyChartPair && marketContextId && <div className="ro-scan-history">
      {historyPair && selectedResult && <ScanDetail p={historyPair} settings={scan} change={scanner.change} result={selectedResult}
        signal={indicator.value} available={available} begin={() => begin(historyPair, selectedResult.trade)}/>}
      <RatioHistory id={historyPanelId} opening={historySelection?.opening}
        pair={{ ...historyChartPair, format: historyChartPair.c ? "percent" : defaultRatioFormat(historyChartPair.a, historyChartPair.b) }}
        reverse={monitorChartPair(historyChartPair) !== historyChartPair}
        label={pairLabel(historyChartPair)} contextId={marketContextId} quotes={historyQuotes}
        read={market.readHistory} official={official} closeWindow={historyCloses?.band} waitingForBand={waitingForBand}
        closeRevision={historyCloses && `${historyCloses.oldestReadAt}:${historyCloses.hasPreviousClose}`}
        sessionDay={marketToday} monitorPreferences={selectedSample?.useSignalPreferences ? historyCloses ?? indicator.value : undefined}
        reuseMonitorCloses={historySelection?.reuseMonitorCloses}
        onLeaveCloseWindow={() => setHistorySelection(selection => selection?.sample ? { ...selection, sample: undefined } : selection)} onClose={() => {
          const trigger = historySelection?.trigger;
          (trigger?.isConnected ? trigger : historyButton.current ?? watchTable.current?.querySelector<HTMLButtonElement>(".ro-deviation-filter button[aria-pressed=true]"))?.focus();
          setHistorySelection(undefined);
        }} /></div>}
      </div>
    </div>}
    {view === "opening" && <form aria-label={edit ? "Editar operación de ratio" : "Abrir operación de ratio"} onSubmit={e => { e.preventDefault(); void saveEntry(); }}>
      {edit && <p className="ro-notice">Las cantidades son totales de apertura. Los cierres registrados se conservan; corregir precios o gastos recalcula el resultado.</p>}
      <div className={ref ? "ro-entry-grid ro-entry-grid-with-reference" : "ro-entry-grid"}><div className="ro-direction">
        <div className="ro-opening-ratio" title={marketRatio?.issue || (ref ? "Calculada con los últimos precios de A, B y C." : "Calculado con los últimos precios de A y B.")}>
          <small>{marketLabel}</small><output aria-label={marketLabel} aria-live="off">{ref ? ratioLabel(marketPriceRatio, "percent") : draft.a && draft.b ? pairRatioLabel(marketPriceRatio, draft.a, draft.b) : "—"}</output>
        </div>
        <div className="ro-opening-ratio">
          <small>{entryLabel}{ref && invertSpread && " · B/A vs C"}</small><output aria-label={entryLabel}>{ref ? ratioLabel(spreadAt(pa, pb, Number(ref.price), ref.instrument.priceFactor, invertSpread), "percent") : draft.a && draft.b ? pairRatioLabel(entryPriceRatio, draft.a, draft.b) : "—"}</output>
        </div>
        <div className="ro-opening-controls">
          {!edit && <div className="ro-quantity-mode">
            <small id="ro-quantity-mode-label">Calcular desde</small>
            <div className="ro-quantity-options" role="group" aria-labelledby="ro-quantity-mode-label">
              {(["a", "b"] as const).map(key => {
                const label = key.toUpperCase(), symbol = draft[key]?.symbol;
                return <button key={key} type="button" aria-label={symbol ? `${label} · ${symbol}` : label} aria-pressed={quantityMode === key}
                  disabled={!available} onClick={() => changeEntryQuantityMode(key)}>{label}</button>;
              })}
              <button type="button" className="ro-quantity-fixed" aria-pressed={quantityMode === "fixed"}
                disabled={!available} onClick={() => changeEntryQuantityMode("fixed")}>Fijar ambas</button>
            </div>
          </div>}
          <div className="ro-direction-actions">
            <button type="button" disabled={!available || partiallyClosed} onClick={reverseDirection}><span aria-hidden="true">⇄ </span>Invertir lados</button>
            {!draft.explicitDate && <button type="button" disabled={!available || partiallyClosed} onClick={() => selectDirection(draft.direction)}>Actualizar puntas</button>}
          </div>
        </div>
        {ticketNotice && <small className="ro-entry-ticket-status" role="status">{ticketNotice}</small>}
      </div>
        {leg("a")}{leg("b")}
        {tradableReference && <div className="ro-reference-direction" role="group" aria-label="Posición de la pata C">
          {([[1, "Long C", "long"], [undefined, "Sin pata C", "neutral"], [-1, "Short C", "short"]] as const).map(([side, label, position]) =>
            <button key={label} type="button" data-position={position} aria-pressed={sideC === side} disabled={!available || partiallyClosed}
              onClick={() => changeReference({ positionSide: side })}>{label}</button>)}
        </div>}
        {ref && <section className="ro-entry-reference" aria-labelledby="ro-reference-title">
          <h2 id="ro-reference-title">Referencia C · {ref.instrument.symbol}</h2>
          <div className="ro-close-fields">
            <label>{sideC !== undefined && nominalReference ? "Precio ejecutado C" : "Precio C al abrir"}<input type="number" step="any" min={Number.MIN_VALUE} required value={ref.price} disabled={!available}
              onChange={e => changeReference({ price: e.target.value, copiedPrice: false })} /></label>
            <button type="button" disabled={!available || draft.explicitDate || !market.context?.connected || !!openReferenceQuote?.issue || !openReferenceQuote?.last}
              onClick={() => changeReference({ price: formatOptionInput(openReferenceQuote!.last!, 21), copiedPrice: true })}>Usar último C · {numberLabel(openReferenceQuote?.last)}</button>
            {sideC !== undefined && <label>{nominalReference ? "Nominales C" : "Contratos C"}<input type="number" step={Number(referenceStep) || 1} min={Number(referenceStep) || 1} value={referenceQuantity} required disabled={!available}
              onChange={e => changeReference({ quantity: e.target.value })} /></label>}
          </div>
          {draft.explicitDate && <small>Ingresá los precios de la fecha elegida.</small>}
          {ref.instrument.priceFactor === undefined ? <small role="status">{missingPriceFactor}</small>
            : ref.instrument.priceFactor !== 1 && <small>Ingresá C tal como cotiza. Para la brecha se usa {referenceCFormula(ref.instrument)}.</small>}
          <label>Objetivo de brecha para el desarme (%)<input type="number" step="any" value={ref.goal} disabled={!available} aria-describedby="ro-spread-goal-condition"
            onChange={e => changeReference({ goal: e.target.value })} /></label>
          <small id="ro-spread-goal-condition">{spreadComparison !== directionComparison ? "Condición guardada" : "Según el sentido A/B"} · Brecha {comparisonSymbol(spreadComparison)} objetivo</small>
          {sideC !== undefined && <div className="ro-close-leg">
            <div className="ro-close-fields">
              <label>DDMM C (%)<input type="number" step="any" min="0" max="100" value={ref.ddmm} required disabled={!available}
                onChange={e => changeReference({ ddmm: e.target.value })} /></label>
              {!factorFromCatalog && <label>Factor monetario C<input type="number" step="any" min={Number.MIN_VALUE} value={referenceFactor} required disabled={!available || partiallyClosed}
                onChange={e => changeReference({ factor: e.target.value })} /></label>}
              {!lotFromCatalog && <label>Lote mínimo C<input type="number" step="1" min="1" value={referenceStep} required disabled={!available || partiallyClosed}
                onChange={e => changeReference({ step: e.target.value })} /></label>}
            </div>
            {suggestedC && <small>Sobre USD {numberLabel(suggestedC.usd)} de A/B · {suggestedC.quantity
              ? `Sugerido: ${numberLabel(suggestedC.quantity)}` : "Por debajo del lote mínimo de C"}
              {" · Remanente estimado USD "}{numberLabel(suggestedC.remainder)}</small>}
            {suggestedC?.quantity && ref.quantity !== undefined ? <button type="button" disabled={!available}
              onClick={() => changeReference({ quantity: undefined })}>Usar cantidad sugerida</button> : null}
            {(factorFromCatalog || lotFromCatalog) && <small>
              {[factorFromCatalog && `Factor monetario ${referenceFactor.replace(".", ",")}`,
                lotFromCatalog && `Lote mínimo ${referenceStep}`,
                referenceInstrument?.contractMultiplier && `Multiplicador ${numberLabel(referenceInstrument.contractMultiplier)}`].filter(Boolean).join(" · ")}
            </small>}
          </div>}
        </section>}
        {entrySizing}
        <aside className="ro-entry-costs" aria-labelledby={ref ? "ro-entry-data-title" : undefined}>
          {ref && <h2 id="ro-entry-data-title">Datos de la operación</h2>}
          <label>Comisión % · compra y venta<input aria-label="Comisión %" type="number" min="0" max="100" step="any" value={draft.customCommission ? draft.commission : mixedFees ? "" : input(baseCommission)}
            placeholder={mixedFees ? "Por pata" : undefined} disabled={!available} required={!mixedFees}
            onChange={e => setDraft(p => ({ ...p, customCommission: true, commission: e.target.value }))} /></label>
          <small>{draft.customCommission ? <button type="button" onClick={() => setDraft(p => ({ ...p, customCommission: false }))}>
            {edit ? "Usar guardadas" : "Usar General"}</button> :
            (edit ? "Guardada" : "General") + " · " + commissions.map((rate, i) => "ABC"[i] + " " + input(rate) + "%").join(" · ")} · Al editar se aplica a todas las patas.</small>
          <label>Fecha/hora de apertura · Argentina<input type="datetime-local" value={draft.at} max={dateInput()} disabled={!available} required onChange={e => changeEntryDate(e.target.value)} /></label>
          {!ref && <>
            <label>Ratio objetivo {draft.a && draft.b && sameCurrency(draft.a, draft.b) ? "(%)" : "(número)"} · opcional<input ref={goalInputRef} aria-label="Ratio objetivo" aria-describedby="ro-ratio-goal-condition" type="number" step="any" value={entryGoal} disabled={!available} onChange={e => setDraft(p => ({ ...p, target: e.target.value }))} /></label>
            <small id="ro-ratio-goal-condition"><span aria-live="polite">{goalPending ? "Buscando promedio del último mes… "
              : suggestedGoal !== undefined ? "Automático · Promedio del último mes. "
                : goalResult?.incomplete ? "Histórico del último mes incompleto. "
                : goalResult ? "Promedio del último mes no disponible. " : ""}</span>
              {draft.a && draft.b && sameCurrency(draft.a, draft.b) ? "(A/B − 1) × 100. Ej.: 1,065 → 6,50%." : "Cociente A/B sin conversiones."} Según el sentido A/B · Ratio {comparisonSymbol(directionComparison)} objetivo</small>
          </>}
          {mixed && <small>El P&L se mantiene separado por moneda.</small>}
          {entryActions}
        </aside>
      </div>
    </form>}
    {view === "operations" && <div className={`ro-operations-grid${op ? "" : " no-detail"}`}>
      <div><div className="ro-grid-tools"><GridColumnPicker label="Operaciones abiertas" columns={operationColumns} preferences={operationPreferences} /><small>Arrastrá ⠿ para mover · con foco, usá ↑/↓</small><button type="button" className="ro-manual-order" disabled={!operationsSort} onClick={() => changeGridSort("operations")}>Orden manual</button>
        {pnlCurrencies.length > 1 && <label className="ro-sort-currency">P&amp;L en <select aria-label="Moneda para ordenar P&L" value={sortCurrency} onChange={event => { gridSortVersion.current.operations++; setPnlCurrency(event.target.value); }}>{pnlCurrencies.map(currency => <option key={currency} value={currency}>{currencyLabel(currency)}</option>)}</select></label>}
        <div className="ro-filters"><button type="button" aria-pressed={!all} onClick={() => { setAll(false); if (op && isClosed(op)) setSelected(undefined); }}>Abiertas</button><button type="button" aria-pressed={all} onClick={() => setAll(true)}>Todas</button></div></div>
        <div className="ro-table-wrap ro-grid-wrap"><table className="ro-operations-table"><thead><tr>{operationsHeader("Par / sentido", "pair")}{operationsHeader("Estado", "status")}{operationColumns.map(([column, label]) => showOperation(column) && <GridSortHeader key={column} label={label} column={column} sort={operationsSort} disabled={!ready} description={column === "quantity" ? "Ordenar por la cantidad abierta de A" : ["realized", "pending", "net"].includes(column) ? `Ordenar importes en ${currencyLabel(sortCurrency)}; sin valor al final` : undefined} onSort={key => changeGridSort("operations", key)} />)}<th scope="col">Acciones</th></tr></thead><tbody>{ready && operationsRows.map(o => {
          const operation = resolvedOperations.get(o.id) ?? o;
          const updatedAt = showOperation("updated") ? operationQuoteTime(operation, quotes) : undefined;
          const pair = operationPair(operation);
          const closed = isClosed(o);
          const chartReference = pair.c && !closed ? resolveReferenceFactor(pair.c, factors, quotes[pair.c.id]) : pair.c;
          return <tr key={o.id} data-row-id={o.id} {...rowDrop("operations", o.id)} onClick={event => { if (!(event.target as Element).closest("button,input,select,a")) setSelected(o.id); }} className={[selected === o.id ? "ro-selected" : "", dropTarget === `operations:${o.id}` ? "ro-drop-target" : gridDrag?.from === o.id ? "ro-dragging" : ""].filter(Boolean).join(" ")}>
          <td><div className="ro-pair-cell">{rowHandle("operations", o.id, `operación ${o.legs[0].instrument.symbol}/${o.legs[1].instrument.symbol}`, operationsRowIds)}<OperationLegs operation={o} /></div></td><td className="ro-state">{operationStatus(o)}</td>{showOperation("quantity") && <td>{o.legs.map(l => numberLabel(remaining(l))).join(" / ")}</td>}
          {showOperation("ratio") && <td>{operationSummary(o, true)}</td>}
          {(["realized", "pending", "net"] as const).map(field => showOperation(field) && <td key={field}>{pnlLines(o, field)}</td>)}{showOperation("updated") && <td className="ro-updated" title={`Hora de mercado del ratio: ${tradeLabel(updatedAt)}`}>{ratioTimeLabel(updatedAt)}</td>}
          <td><div className="ro-actions">
            <RatioChartLink pair={pair} />
            {!closed && <OperationIntradayButton a={pair.a} b={pair.b} />}
            {chartReference && <IntradayChartButton pair={{ ...pair, c: chartReference }} />}
            <button type="button" className="ro-action-icon" aria-label="Detalle" title="Ver detalle" onClick={() => { setSelected(o.id); setIssue(""); }}><GridActionIcon action="detail" /></button>
            {!closed && <button type="button" className="ro-action-icon" aria-label="Editar" title="Editar operación" disabled={!available} onClick={() => beginEdit(o)}><GridActionIcon action="edit" /></button>}
            <button type="button" className="ro-action-icon ro-danger" aria-label="Eliminar" title="Eliminar operación" aria-haspopup={closed ? undefined : "dialog"} disabled={!available} onClick={() => requestRemoval(o)}><GridActionIcon action="delete" /></button>
          </div></td>
        </tr>; })}</tbody></table></div>
        {ready && !book.operations.some(o => all || !isClosed(o)) && <p className="ro-empty">Sin operaciones en esta vista. Elegí un par en el Monitor y registrá su apertura.</p>}
      </div>
      {op && <aside className="ro-detail">
        <header className="ro-detail-heading">
          <h2 className={op.reference ? "ro-detail-position" : undefined}>{op.reference ? <OperationLegs operation={op} /> : `${op.legs[0].instrument.symbol}/${op.legs[1].instrument.symbol}`}</h2>
          <small>{openedAtLabel(op.openedAt)}</small>
          <div className="ro-detail-ratio" aria-label={op.reference ? "Brecha de la operación" : "Ratio de la operación"}>{operationSummary(op)}</div>
          {op.reference && <small>C de entrada · {numberLabel(op.reference.entry)}</small>}
        </header>
        <div className="ro-detail-summary">
          <div className="ro-pnl-lines">
            {([ ["gross", "Resultado bruto"], ["commission", "Comisión · apertura + cierre"], ["ddmm", "DDMM · apertura + cierre"], ["net", "Neto al desarme"], ["realized", "Realizado neto"], ["pending", "Remanente neto"] ] as const).map(([field, label]) => <div key={field}><span>{label}</span><strong>{pnlLines(op, field)}</strong></div>)}
            {selectedPnl.some(p => p.loanInterest !== undefined) && <div><span>Interés estimado del préstamo</span><strong>{pnlLines(op, "loanInterest")}</strong></div>}
          </div>
          <table><thead><tr><th>Pata</th><th>Entrada</th><th>Abierta / total</th></tr></thead><tbody>{op.legs.map((leg, index) => {
            const loan = effectiveSecuritiesLoan(op, leg);
            const loanAction = loan ? "Editar préstamo" : "Estimar préstamo";
            const loanDays = loan && securitiesLoanDays(leg, loan, pnlNow);
            return <tr key={leg.instrument.id}>
              <td>{sideLabel(leg.side)} {leg.instrument.symbol}<small>DDMM {input(leg.ddmm)}% · ALyC {input(leg.commission ?? op.commission)}%</small>
                {loan && <small>Préstamo · {numberLabel(loan.annualRate)}% TNA · {loanDays} {loanDays === 1 ? "día" : "días"}</small>}
                {!isClosed(op) && canEstimateSecuritiesLoan(leg) && <button type="button" className="ro-loan-edit"
                  aria-label={`${loanAction} · ${leg.instrument.symbol}`} aria-expanded={loanInput?.leg === index}
                  disabled={!available} onClick={event => editSecuritiesLoan(op, leg, index as TradingLegIndex, event.currentTarget)}>{loanAction}</button>}
              </td><td>{numberLabel(leg.entry)}</td><td>{numberLabel(remaining(leg))} / {numberLabel(leg.quantity)}</td>
            </tr>;
          })}</tbody></table>
        </div>
        {selectedPnl.some(p => p.issue) && <p className="ro-issue">{selectedPnl.find(p => p.issue)?.issue}</p>}
        {op && loanInput && loanLeg && <form className="ro-close-form ro-loan-form" aria-label={`Estimar préstamo de ${loanLeg.instrument.symbol}`}
          onSubmit={event => { event.preventDefault(); void saveSecuritiesLoan(loanInput); }}>
          <h3>Préstamo de valores · {loanLeg.instrument.symbol}</h3>
          <div className="ro-loan-fields">
            <label>Inicio del préstamo · Argentina<input type="date" required disabled={!available} value={loanInput.startDate}
              min={loanInput.startDate === loanLeg.securitiesLoan?.startDate ? loanInput.startDate :
                earliestSecuritiesLoanDate(loanInput.operation.openedAt, loanLeg.instrument.settlement)}
              onChange={e => setLoanDraft({ ...loanInput, startDate: e.target.value })} /></label>
            <label>TNA promedio (%)<input type="number" min="0" max={Number.MAX_SAFE_INTEGER} step="any" required disabled={!available} value={loanInput.annualRate}
              onChange={e => setLoanDraft({ ...loanInput, annualRate: e.target.value })} /></label>
            <label>Precio base · {currencyLabel(loanLeg.instrument.currency)}<input type="number" min={Number.MIN_VALUE} step="any" disabled={!available}
              placeholder={String(loanLeg.entry)} value={loanInput.basePrice}
              onChange={e => setLoanDraft({ ...loanInput, basePrice: e.target.value })} /></label>
          </div>
          <small>{!loanLeg.securitiesLoan && !defaultSecuritiesLoan(op) && "Confirmá la fecha de inicio para aplicar el préstamo fuera del calendario incluido. "}
            Precio base vacío usa el precio de entrada. Interés por días corridos sobre 365, sin gastos del boleto.</small>
          <div className="ro-close-actions">
            <button type="submit" className="ro-primary" disabled={!available}>Guardar estimación</button>
            <button type="button" disabled={!available} onClick={() => { dismissLoanEdit(loanInput); setIssue(""); }}>Cancelar</button>
            {effectiveSecuritiesLoan(op, loanLeg) && <button type="button" disabled={!available} onClick={() => void saveSecuritiesLoan(loanInput, true)}>Quitar estimación</button>}
          </div>
        </form>}
        {closeQuotes && currentCloseDate && <section className="ro-close-form" aria-labelledby="ro-close-title"><h3 id="ro-close-title">Registrar cierre</h3>
          {op.legs[2] && <label className="ro-compare"><input type="checkbox" checked={!!independentQuantities} disabled={!closeAvailable} onChange={e => {
            changeCloseInput({ independentQuantities: e.target.checked ? [] : undefined });
            setCloseDraft(undefined);
          }} />Ingresar cantidades por pata</label>}
          <div className="ro-close-legs">{op.legs.map((leg, i) => {
            const name = tradingLegNames[i];
            const open = remaining(leg);
            const { quote, issue: quoteIssue } = closeQuotes[i];
            const bookSide = leg.side === 1 ? "Compra" : "Venta";
            const bookHint = leg.side === 1 ? "Punta compradora para vender el Long" : "Punta vendedora para recomprar el Short";
            const marketPrices = [["Compra", bestBookPrice(quote, "bid")], ["Último", quote?.last], ["Venta", bestBookPrice(quote, "ask")]] as const;
            return <div key={leg.instrument.id} className="ro-close-leg">
              <div className="ro-close-fields">
                <label><span title={leg.instrument.symbol}>Precio cierre {name} · {leg.instrument.symbol}</span>
                  <input aria-label={`Precio cierre ${name}`} type="number" min="0" step="any" value={closePrices[i]} disabled={!closeAvailable || !open} onChange={e => setClosePrice(i, e.target.value)} />
                </label>
                <label className="ro-close-quantity"><span title={leg.instrument.quantityUnit}>Cantidad · {leg.instrument.quantityUnit}</span>
                  <input aria-label={`Cantidad cierre ${name}`} aria-describedby="ro-close-help" type="number" min={independentQuantities ? 0 : leg.step} max={open} step={leg.step}
                    value={independentQuantities ? independentQuantities[i] ?? "" : quantityDraft?.leg === i ? quantityDraft.value : input(closeQuantities?.[i])}
                    className={quantityDraft && !independentQuantities && closeQuantities && quantityDraft.leg !== i ? "ro-calculated" : undefined} disabled={!closeAvailable || open === 0}
                    onChange={e => {
                      setIssue("");
                      if (independentQuantities) {
                        const quantities = [...independentQuantities];
                        quantities[i] = e.target.value;
                        changeCloseInput({ independentQuantities: quantities });
                      } else setCloseDraft({ key: closeKey, snapshot: closeSnapshot, leg: i as TradingLegIndex, value: e.target.value });
                    }} />
                </label>
              </div>
              <div className="ro-close-quotes" role="group" aria-label={`Cotizaciones de ${leg.instrument.symbol} para el cierre`}>
                {marketPrices.map(([label, price]) => <button key={label} type="button"
                  className={label === bookSide && price !== undefined ? "ro-close-book-side" : undefined}
                  title={price === undefined ? quoteIssue || "Sin precio publicado" : label === bookSide ? bookHint : label === "Último" ? tradeLabel(quote?.tradedAt) : undefined}
                  aria-label={`Usar ${label} para el cierre ${name}: ${numberLabel(price)}`}
                  disabled={!closeAvailable || !open || !!closeInput?.at || price === undefined}
                  onClick={() => setClosePrice(i, input(price), true)}>
                  <span>{label}</span><OptionQuoteValue value={price} formatValue={numberLabel} />
                </button>)}
              </div>
              <small className="ro-close-balance">Abiertos: {numberLabel(open)}{closeQuantities && <> · Luego: {numberLabel(open - closeQuantities[i])}</>}</small>
            </div>;
          })}</div>
          <div className="ro-close-fields">
            <label>Fecha/hora del cierre · Argentina<input type="datetime-local" min={dateInput(op.openedAt)} max={currentCloseDate} value={closeInput?.at ?? currentCloseDate}
              disabled={!closeAvailable} onChange={e => changeCloseDate(e.target.value)} /></label>
            {referenceOnlyAtClose && <label>Precio C al cerrar<input type="number" step="any" min={Number.MIN_VALUE} value={closeReferencePrice}
              disabled={!closeAvailable} onChange={e => changeCloseInput({ reference: { value: e.target.value } })} /></label>}
          </div>
          {referenceOnlyAtClose && <button type="button" disabled={!closeAvailable || !!closeInput?.at || !liveCloseReferencePrice}
            onClick={() => changeCloseInput({ reference: { value: liveCloseReferencePrice, fromMarket: true } })}>Usar último C · {numberLabel(closeReferenceLast)}</button>}
          <small id="ro-close-help">{independentQuantities ? "Registrá A y B juntas mientras ambas tengan saldo. C se puede cerrar por separado." :
            "Ingresá la cantidad de una pata. Las demás conservan la proporción abierta, al lote más cercano."}</small>
          {(staleCloseDraft || closeIssue) && <p className="ro-close-issue" role="alert">
            {staleCloseDraft ? "La operación cambió. Actualizá los datos y revisá el cierre." : closeIssue}
          </p>}
          {staleCloseDraft && <button type="button" disabled={!available} onClick={clearCloseDraft}>Actualizar datos del cierre</button>}
          <div className="ro-close-actions">
            <button type="button" className="ro-primary ro-register-close" disabled={!closeAvailable || !closeQuantities || !closeHasPrices} onClick={() => void registerClose()}>Registrar cierre</button>
            {!independentQuantities && <div className="ro-actions">{[.25, .5, 1].map(f => <button key={f} type="button" disabled={!closeAvailable || !closeHasPrices || f < 1 && !bothPairedLegsOpen}
              title={f < 1 && !bothPairedLegsOpen ? "Ingresá una cantidad para cerrar una sola pata." : undefined}
              onClick={() => void registerClose(f)}>{f === 1 ? "Cerrar todo" : `Cerrar ${f * 100}%`}</button>)}</div>}
          </div>
          <small>{closeInput?.at ? "Ingresá los precios ejecutados en la fecha elegida." :
            "Revisá los precios y las cantidades ejecutadas antes de registrar."}</small>
        </section>}

        <RatioCloseHistory key={`${scope}:${op.id}`} operation={op} resolvedOperation={resolvedOperations.get(op.id) ?? op} available={available} onChange={changeRecordedClose} />
      </aside>}
    </div>}
    {watchEditor && <dialog ref={watchDialog} className="ro-add-dialog" aria-labelledby={watchDialogTitle} data-ct-inline-editor
      aria-describedby={removingWatchGroup ? `${watchDialogTitle}-description` : undefined}
      onCancel={event => { event.preventDefault(); if (!busy) dismissWatchDialog(); }}>
      <h2 id={watchDialogTitle}>{watchDialogLabel}</h2>
      <form onSubmit={event => { event.preventDefault(); void saveWatchEditor(); }}>
        {watchEditor.kind === "pair" && <>
        <div className="ro-add-instruments">
          <InstrumentPicker label="Instrumento A" value={watchA} onChange={i => setWatchA(i as TradingInstrument | undefined)} search={market.search} disabled={!available} acceptSuggestionOnTab escapeClosesParent />
          <InstrumentPicker label="Instrumento B" value={watchB} onChange={i => setWatchB(i as TradingInstrument | undefined)} search={market.search} disabled={!available} acceptSuggestionOnTab escapeClosesParent />
        </div>
        <label className="ro-compare"><input type="checkbox" checked={compare} disabled={!available} onChange={event => {
          setCompare(event.target.checked); setFocusReference(event.target.checked); setWatchC(undefined);
        }} />Agregar referencia C</label>
        {compare && <InstrumentPicker label="Referencia C · ej. DLR/SPOT" value={watchC} onChange={i => setWatchC(i as TradingInstrument | undefined)}
          search={market.search} disabled={!available} autoFocus={focusReference} onAutoFocus={() => setFocusReference(false)} escapeClosesParent />}
        </>}
        {watchEditor.kind === "move" && <p>Elegí el destino para {watchEditor.ids.size} {watchEditor.ids.size === 1 ? "ratio" : "ratios"}.</p>}
        {watchEditor.kind === "remove-group" && <p id={`${watchDialogTitle}-description`}>
          Se eliminará el grupo «{watchEditor.name}». Sus pares pasarán a Sin grupo.
        </p>}
        {(watchEditor.kind === "pair" || watchEditor.kind === "move") && <label>Grupo
          <select className="ro-watch-group-select" ref={watchGroupSelect} value={watchGroup} disabled={!available}
            onChange={event => { setWatchGroup(event.target.value); setIssue(""); }}>
            <option value="">Sin grupo</option>
            {book.watchGroups?.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
            <option value={newWatchGroup}>+ Crear grupo…</option>
          </select>
        </label>}
        {enteringWatchGroup && <label>Nombre del grupo
          <input autoFocus value={watchGroupName} maxLength={MAX_WATCH_GROUP_NAME} disabled={!available}
            onChange={event => { setWatchGroupName(event.target.value); setIssue(""); }} />
        </label>}
        {issue && <p ref={watchDialogIssue} className="ro-issue" role="alert" tabIndex={-1}>{issue}</p>}
        <div className="ro-actions">
          <button type="button" autoFocus={removingWatchGroup} disabled={busy} onClick={() => dismissWatchDialog()}>Cancelar</button>
          <button type="submit" className={removingWatchGroup ? "ro-danger" : "ro-primary"} disabled={!available || enteringWatchGroup && !watchGroupName.trim() ||
            watchEditor.kind === "pair" && (!watchA || !watchB || (compare && !watchC))}>
            {busy ? "Guardando…" : watchSubmitLabel}
          </button>
        </div>
      </form>
    </dialog>}
    {operationToRemove && <dialog ref={removeDialog} className="ro-remove-dialog" role="alertdialog" data-ct-inline-editor
      aria-labelledby={removeDialogTitle} aria-describedby={`${removeDialogTitle}-description`}
      onCancel={event => { event.preventDefault(); dismissRemoval(); }}>
      <h2 id={removeDialogTitle}>¿Eliminar la operación abierta?</h2>
      <p id={`${removeDialogTitle}-description`}>
        Se eliminará el registro local de {pairLabel(operationPair(operationToRemove))} del <time dateTime={operationToRemove.openedAt}>{openedAtLabel(operationToRemove.openedAt)}</time>. Podés deshacer la eliminación.
      </p>
      <div className="ro-actions">
        <button type="button" onClick={dismissRemoval}>Cancelar</button>
        <button type="button" className="ro-danger" disabled={!available} onClick={() => void confirmRemoval(operationToRemove)}>Eliminar operación</button>
      </div>
    </dialog>}
  </section>;
}
