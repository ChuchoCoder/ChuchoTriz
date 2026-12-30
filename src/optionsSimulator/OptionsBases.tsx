import { memo, useCallback, useLayoutEffect, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import ToolbarIcon from "../ToolbarIcon";
import { createPortal } from "react-dom";
import DeferredTool from "../DeferredTool";
import { installToolStyles } from "../toolStyles";
import { formatOptionNumber as feeText } from "./format";
import { useBrokerFees } from "../brokerFees";
import { equityOptionRight, rightsPercent } from "../intradayMarketFees";
import { marketDay } from "../ratios/dailyRatioHistory";
import { useOptionMarket, type Catalog, type Contract, type Quote } from "./market";
import { useBasisHistory } from "./useBasisHistory";
import { clearStrikes, forChain, nextExpiration, proportions, radarSizes, useBasisPreferences, type BasisPreferences } from "./basisPreferences";
import { nearestIndex, changeFromClose, closedPercentile, closeMaps, comparableContract, comparablePair, confirmedLevel, dailyPair, indicativeMid, localPremium, optionKindLabel, pairAtBook, pairKey,
  pairsOf, positive, radarAxis, radarLegs, tradeOnMarketDay, uniqueBases, visibleBases, type BasePair, type BasisTrade, type Bias, type DailyMetric, type OptionKind, type RadarDraft } from "./optionBases";
import BasesPlot, { isoDate, maturityLabel, percent, shortDate, show, signed, useBasesHeight } from "./BasesPlot";
import styles from "./OptionsBases.css?inline";
installToolStyles(styles);

const loadVolume = () => import("./BasisVolume");
const views = [["radar", "Radar"], ["history", "Histórico"], ["curve", "Curva de primas"], ["volume", "Volumen"]] as const;
const radarSources = { auto: "Automático", book: "Libro", last: "Último operado", close: "Cierre" };
type RadarSource = BasisPreferences["radarSource"];
const missingPrice = { auto: "Sin datos", book: "Sin puntas", last: "Sin oper. hoy", close: "Sin cierre común" };
const metrics = { fill: "% del ancho", price: "Vertical · ARS", relative: "Relación de primas", ratio: "+1:−n · ARS", inverse: "−1:+n · ARS" };
const emptyQuotes: Readonly<Record<string, Quote>> = {};
const cashFlow = (value?: number) => !value ? undefined : value < 0 ? "debit" : "credit";
const cashText = (value?: number) => value === undefined ? "Sin puntas confirmadas"
  : (value < 0 ? "−" : value > 0 ? "+" : "") + "$ " + show(Math.abs(value));
const inPair = (pair: BasePair, strike: number) => pair[0] === strike || pair[1] === strike;
const radarKey = ([low, high]: BasePair, bias: Bias) => bias === "up" ? low + "/" + high : high + "/" + low;

// Both axes include one header. Mark the transposed cell without rendering the matrix on mouse movement.
function markInverse(cell: HTMLTableCellElement, attribute: string, on: boolean) {
  const row = cell.closest("tr");
  if (row) cell.closest("table")?.rows[cell.cellIndex]?.cells[row.rowIndex]?.toggleAttribute(attribute, on);
}
const tradeClock = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
type SelectedWheel = number | "today";

function bookMetric(metric: DailyMetric, vertical: ReturnType<typeof pairAtBook>,
  quotes: Readonly<Record<string, Quote>>, ratio: number, inverse: number) {
  if (metric === "fill" || metric === "price") {
    return { label: vertical.name + " · Libro bruto", value: metric === "fill" ? vertical.grossFill : vertical.grossPrice };
  }
  if (!vertical.buy || !vertical.sell || !vertical.compatible) return;
  const low = vertical.buy.strike < vertical.sell.strike ? vertical.buy : vertical.sell;
  const high = low === vertical.buy ? vertical.sell : vertical.buy;
  if (metric === "relative") {
    const a = indicativeMid(low, quotes[low.id]), b = indicativeMid(high, quotes[high.id]);
    return { label: "Medias BID/ASK", value: a && b ? a / b : undefined };
  }
  const direct = metric === "ratio";
  const a = confirmedLevel(low, quotes[low.id], direct ? "ask" : "bid")?.price;
  const b = confirmedLevel(high, quotes[high.id], direct ? "bid" : "ask")?.price;
  return { label: "Libro bruto", value: a && b ? (direct ? ratio * b - a : a - inverse * b) : undefined };
}

function TradeTime({ trade }: { trade?: BasisTrade }) {
  return trade ? <time dateTime={new Date(trade.at).toISOString()}>{tradeClock.format(trade.at)}</time> : <>—</>;
}

function TradeCell({ trade }: { trade?: BasisTrade }) {
  return <td>{show(trade?.price)}{trade && <span className="ct-bases-trade-time"><TradeTime trade={trade} /></span>}</td>;
}

function radarValue(mode: RadarSource, book: ReturnType<typeof pairAtBook>,
  trades: ReadonlyMap<number, BasisTrade | undefined>, close: ReturnType<typeof dailyPair>) {
  if ((mode === "auto" || mode === "book") && book.cash !== undefined) {
    // Cash and fill include charges, but Δ and rank compare gross prices to gross closes.
    return { source: "book", cash: book.cash, price: book.grossPrice, fill: book.fill } as const;
  }
  if ((mode === "auto" || mode === "last") && book.buy && book.sell) {
    const buy = trades.get(book.buy.strike), sell = trades.get(book.sell.strike);
    if (buy && sell) {
      const cash = sell.price - buy.price;
      const price = book.longVertical ? -cash : cash;
      return { source: "last", cash, price, fill: 100 * price / book.width } as const;
    }
  }
  if ((mode === "auto" || mode === "close") && close) {
    return { source: "close", cash: book.longVertical ? -close.price : close.price, price: close.price, fill: close.fill } as const;
  }
}
type RadarValue = ReturnType<typeof radarValue>;

type BuildProps = { hasDraft: boolean; onBuild(draft: RadarDraft): string | undefined };

export default function OptionsBases({ active, initial, toolbar, hasDraft, onBuild }: BuildProps & {
  active: boolean; initial?: { underlyingId?: string; expiration?: string }; toolbar?: HTMLElement | null;
}) {
  const { saved, ready, save, issue: storageIssue } = useBasisPreferences();
  const [volumeToolbar, setVolumeToolbar] = useState<HTMLDivElement | null>(null);
  const [volumeMounted, setVolumeMounted] = useState(false);
  const [includeToday, setIncludeToday] = useState(true);
  const { view, kind, bias, fees, source, radarSource, metric, period, ratio, inverse } = saved;
  const useBook = radarSource === "auto" || radarSource === "book";
  const size = saved.size === "all" ? Infinity : saved.size;
  const wantedUnderlying = saved.underlyingId ?? initial?.underlyingId;
  const wantedExpiry = saved.underlyingId ? saved.expiration : initial?.expiration;
  const [reference, setReference] = useState<{ id: string; price?: number }>();
  const [pickedDay, setPickedDay] = useState<SelectedWheel>();
  const [catalog, setCatalog] = useState<Catalog>();
  const [catalogRefresh, setCatalogRefresh] = useState(0);
  const retriedCatalog = useRef(0);
  const todayDay = marketDay(Date.now());
  const today = isoDate(todayDay).replaceAll("-", "");
  const optionContracts = useMemo(() => (catalog?.contracts ?? []).filter(contract =>
    comparableContract(contract) && contract.expiration >= today), [catalog, today]);
  const underlyings = useMemo(() => {
    const ids = new Set(optionContracts.map(contract => contract.underlyingId));
    return (catalog?.underlyings ?? []).filter(item => item.basisHistoryEligible && ids.has(item.id));
  }, [optionContracts, catalog]);
  const underlying = underlyings.find(item => item.id === wantedUnderlying) ??
    underlyings.find(item => item.symbol === "GGAL") ?? underlyings[0];
  const underlyingId = underlying?.id ?? "";
  const chain = useMemo(() => optionContracts.filter(item => item.underlyingId === underlyingId), [optionContracts, underlyingId]);
  const expirations = useMemo(() => [...new Set(chain.map(item => item.expiration))].sort(), [chain]);
  const expiration = useMemo(() => {
    if (wantedUnderlying === underlyingId && wantedExpiry && expirations.includes(wantedExpiry)) return wantedExpiry;
    return nextExpiration(chain, kind) || expirations[0] || "";
  }, [wantedUnderlying, underlyingId, wantedExpiry, expirations, chain, kind]);
  const listed = useMemo(() => chain.filter(item => item.expiration === expiration), [chain, expiration]);
  const allBases = useMemo(() => uniqueBases(listed, kind), [listed, kind]);
  const prefs = useMemo(() => forChain(saved, underlyingId, expiration, allBases), [saved, underlyingId, expiration, allBases]);
  const { anchor, custom, filter, selection, comparison, featured, curveDay } = prefs;
  const update = (patch: Partial<BasisPreferences>) => save({ ...prefs, ...patch });
  const otherKind = kind === "call" ? "put" : "call";
  const otherBases = useMemo(() => uniqueBases(listed, otherKind), [listed, otherKind]);
  const spotPrice = reference?.id === underlyingId ? reference.price : undefined;
  const atm = positive(spotPrice) ? allBases[nearestIndex(allBases, spotPrice)]?.strike : undefined;
  const center = anchor ?? atm;
  const bases = useMemo(() => {
    if (view !== "radar") return allBases;
    if (custom) return allBases.filter(item => custom.includes(item.strike));
    return visibleBases(allBases, center, size);
  }, [view, allBases, custom, center, size]);
  const contractMap = useMemo(() => new Map(bases.map(item => [item.strike, item])), [bases]);
  const otherMap = useMemo(() => new Map(otherBases.map(item => [item.strike, item])), [otherBases]);
  const filteredStrike = filter !== undefined && contractMap.has(filter) ? filter : undefined;
  const pairs = useMemo(() => view === "curve" || view === "volume" ? [] : pairsOf(bases), [bases, view]);
  const allowedPairs = useMemo(() => view === "radar" && filteredStrike !== undefined
    ? pairs.filter(item => inPair(item, filteredStrike)) : pairs, [view, filteredStrike, pairs]);
  const middle = Math.max(0, nearestIndex(bases, center) - 1);
  const defaultPair = pairs.find(item => item[0] === bases[middle]?.strike && item[1] === bases[middle + 1]?.strike) ?? pairs[0];
  const requestedPair = allowedPairs.find(item => pairKey(item) === selection) ??
    (defaultPair && allowedPairs.includes(defaultPair) ? defaultPair : allowedPairs[0]);
  const initialPair = view === "history" ? requestedPair : defaultPair;
  const watched = useMemo(() => {
    const compared = comparison ?? (initialPair ? [pairKey(initialPair), ...pairs.filter(item =>
      item[0] === initialPair[1]).slice(0, 1).map(pairKey)] : []);
    const available = compared.flatMap(key => pairs.filter(item => pairKey(item) === key));
    if (compared.length && !available.length && initialPair) return [initialPair];
    return available;
  }, [comparison, initialPair, pairs]);
  const pair = view === "history" && watched.length && !watched.includes(requestedPair) ? watched[0] : requestedPair;
  const selectedSeries = pair ? watched.indexOf(pair) : -1;
  const preferredStrike = featured ?? (selection ? Number(selection.split("/")[1]) : undefined);
  const focus = preferredStrike !== undefined && contractMap.has(preferredStrike) ? preferredStrike : atm ?? bases[Math.floor(bases.length / 2)]?.strike;
  const pendingSpot = view === "radar" && anchor === undefined && !custom && allBases.length > size && reference?.id !== underlyingId;
  const required = useMemo(() => {
    if (pendingSpot) return [];
    if (view === "volume") return [...allBases, ...otherBases];
    if (view !== "history") return bases;
    const strikes = new Set(watched.flat());
    if (pair) pair.forEach(strike => strikes.add(strike));
    return bases.filter(item => strikes.has(item.strike));
  }, [allBases, bases, otherBases, pair, pendingSpot, view, watched]);
  const ids = useMemo(() => required.map(item => item.id), [required]);
  const contractTerms = useMemo(() => JSON.stringify(required.map(item => [item.strike, item.factor, item.nominalsPerContract])), [required]);
  const quoteIds = useMemo(() => {
    if (pendingSpot) return [underlyingId];
    if (view !== "radar") return ids;
    return [...ids, ...required.flatMap(item => {
      const other = otherMap.get(item.strike);
      return other ? [other.id] : [];
    })];
  }, [required, ids, otherMap, view, pendingSpot, underlyingId]);
  const bookMode = view === "radar" || view === "curve" && source === "book";
  const todayCurve = view === "curve" && source === "close" && curveDay === "today";
  const liveWheel = view === "history" || todayCurve || (view === "radar" && (radarSource === "auto" || radarSource === "last"));
  const liveMode = bookMode || liveWheel;
  const liveVolume = view === "volume" && includeToday;
  const readActive = active && ready && (view !== "volume" || volumeMounted);
  const reading = useOptionMarket(readActive, liveMode || liveVolume ? underlyingId : "", liveMode || liveVolume ? quoteIds : [], false,
    liveVolume ? "volume" : liveMode ? "top" : "catalog", catalogRefresh);
  useEffect(() => {
    if (reading.catalog) setCatalog(reading.catalog);
  }, [reading.catalog]);
  const history = useBasisHistory(underlyingId, expiration, ids, readActive ? catalog?.contextRevision : undefined, contractTerms, view === "volume");
  useEffect(() => {
    if (!active || !catalog || catalog !== reading.catalog ||
      catalogRefresh !== reading.catalogRefresh || catalogRefresh <= retriedCatalog.current) return;
    retriedCatalog.current = catalogRefresh;
    history.retry();
  }, [active, catalog, catalogRefresh, history.retry, reading.catalog, reading.catalogRefresh]);
  const quotes = reading.issue ? emptyQuotes : reading.data?.instruments ?? emptyQuotes;
  const capturedAt = reading.data?.capturedAt ?? 0;
  const todayTrades = useMemo(() => new Map(liveWheel ? required.map(base =>
    [base.strike, tradeOnMarketDay(quotes[base.id], todayDay, capturedAt, base)]) : []),
  [required, liveWheel, quotes, todayDay, capturedAt]);
  const spotQuote = quotes[underlyingId];
  const todaySpot = liveWheel ? tradeOnMarketDay(spotQuote, todayDay, capturedAt) : undefined;
  const closes = useMemo(() => closeMaps(view === "volume" ? undefined : history.data, bases), [history.data, bases, view]);
  const sessions = useMemo(() => [...new Set([...closes.values()].flatMap(series => [...series.keys()]))].sort((a,b) => a-b), [closes]);
  const displayedSessions = useMemo(() => sessions.slice(period === "24" ? -24 : 0), [period, sessions]);
  const spotCloses = closes.get(underlyingId);
  const lastDay = sessions.at(-1);
  const date = typeof curveDay === "number" && sessions.includes(curveDay) ? curveDay : lastDay;
  const historyDate = pickedDay === "today" || pickedDay !== undefined && sessions.includes(pickedDay) ? pickedDay : lastDay;
  const lastSpotDay = sessions.findLast(day => spotCloses?.has(day));
  const spotClose = lastSpotDay !== undefined ? spotCloses?.get(lastSpotDay) : undefined;
  const radarLast = radarSource !== "close" && positive(spotQuote?.last) ? spotQuote.last : undefined;
  const radarPrice = radarLast ?? (positive(spotClose) ? spotClose : undefined);
  const axis = view === "radar" ? radarAxis(bases, kind, radarPrice) : [];
  function axisLabel(index: number, direction: "row" | "col") {
    const { zone, divider } = axis[index];
    if (!zone) return null;
    if (zone !== "ITM" || !(divider || axis[index + 1]?.divider)) return <span>{zone}</span>;
    const arrow = direction === "row" ? (divider ? "↓" : "↑") : (divider ? "→" : "←");
    return <span className="ct-radar-itm"><i>{arrow}</i> ITM</span>;
  }
  const spotLabel = radarLast !== undefined ? "Último" : lastSpotDay !== undefined ? "Cierre " + shortDate(lastSpotDay) : "Sin precio";
  const spot = view === "radar" ? radarPrice : reading.data?.instruments[underlyingId]?.last ?? spotClose;
  useEffect(() => {
    if (!underlyingId || !liveMode || (!reading.data && !reading.issue)) return;
    if (reference?.id === underlyingId && (!positive(spot) || spot === reference.price)) return;
    setReference(previous => {
      const price = positive(spot) ? spot : previous?.id === underlyingId ? previous.price : undefined;
      return previous?.id === underlyingId && previous.price === price ? previous : { id: underlyingId, price };
    });
  }, [underlyingId, liveMode, reading.data, reading.issue, spot, reference]);
  const pairOptions = useMemo(() => view === "history"
    ? pairs.map(item => <option key={pairKey(item)} value={pairKey(item)}>{pairKey(item)}</option>) : [], [pairs, view]);
  const extraOptions = useMemo(() => pairOptions.filter(option => !watched.some(item => pairKey(item) === option.key)),
    [pairOptions, watched]);
  const broker = useBrokerFees();
  // Preserve legacy nonzero ARS/u settings without reinterpreting them as a percentage.
  const manualFees = saved.fixedFees || Number(fees) > 0;
  const safeFees = useMemo(() => manualFees ? Math.max(0, Number(fees) || 0) :
    { commission: broker.rates.options }, [manualFees, fees, broker.rates.options]);
  const getClose = useCallback((strike: number, day?: number) =>
    day === undefined ? undefined : closes.get(contractMap.get(strike)?.id ?? "")?.get(day), [closes, contractMap]);
  const closeOf = useCallback((item: BasePair, day: number) =>
    dailyPair(kind, item, getClose(item[0], day), getClose(item[1], day), ratio, inverse), [getClose, inverse, kind, ratio]);
  const todayOf = (item: BasePair) =>
    dailyPair(kind, item, todayTrades.get(item[0])?.price, todayTrades.get(item[1])?.price, ratio, inverse);
  const todayPair = pair && todayOf(pair);
  const referenceDay = spotQuote?.referenceDay, referencePrice = spotQuote?.referencePrice;
  const todayChange = todaySpot && positive(referencePrice) && referenceDay !== undefined && referenceDay < todayDay &&
    (lastSpotDay === undefined || referenceDay >= lastSpotDay) ? (todaySpot.price / referencePrice - 1) * 100 : undefined;
  const pairHistory = useMemo(() => {
    const records = new Map<string, { fills: number[]; day?: number; close?: ReturnType<typeof dailyPair> }>();
    if (view !== "radar") return records;
    for (const item of pairs) {
      const fills: number[] = [];
      let day: number | undefined, latest: ReturnType<typeof dailyPair>;
      for (const session of sessions) {
        const close = closeOf(item, session);
        if (close) { fills.push(close.fill); day = session; latest = close; }
      }
      records.set(pairKey(item), { fills, day, close: latest });
    }
    return records;
  }, [view, sessions, pairs, closeOf]);
  const { radarRows, flagged } = useMemo(() => {
    const radarRows = new Map<string, { item: BasePair; direction: Bias; result: ReturnType<typeof pairAtBook>; value: RadarValue }>();
    if (view === "radar") for (const item of allowedPairs) {
      const record = pairHistory.get(pairKey(item));
      for (const direction of ["up", "down"] as const) {
        const result = pairAtBook(kind, direction, item, contractMap, useBook ? quotes : emptyQuotes, safeFees, record?.fills ?? []);
        const value = radarValue(radarSource, result, todayTrades, record?.close);
        radarRows.set(radarKey(item, direction), { item, direction, result, value });
      }
    }
    // Compare the cheap tail for purchases with the expensive tail for sales.
    const tail = (result: ReturnType<typeof pairAtBook>) => result.longVertical ? result.rank ?? 100 : 100 - (result.rank ?? 0);
    const flagged = [...radarRows.values()].filter(({ result }) => (result.edge ?? 0) > 0 || result.preferred)
      .sort(({ result: a }, { result: b }) => Math.max(0, b.edge ?? 0) / b.width - Math.max(0, a.edge ?? 0) / a.width ||
        tail(a) - tail(b)).slice(0, 3);
    return { radarRows, flagged };
  }, [view, allowedPairs, kind, contractMap, quotes, safeFees, pairHistory, radarSource, useBook, todayTrades]);
  const activeKey = pair && radarKey(pair, bias);
  const selectedBook = pair && (radarRows.get(radarKey(pair, bias))?.result ?? (view === "history" ?
    pairAtBook(kind, bias, pair, contractMap, quotes, safeFees, []) : undefined));
  const currentMetric = view === "history" && selectedBook ? bookMetric(metric, selectedBook, quotes, ratio, inverse) : undefined;
  const latestCommon = (item: BasePair) => pairHistory.get(pairKey(item))?.day;
  const togglePair = (item: BasePair) => {
    const key = pairKey(item), keys = watched.map(pairKey);
    const next = keys.includes(key) ? keys.filter(value => value !== key) : [...keys, key].slice(0, 3);
    update({ comparison: next, selection: next.length && (!pair || !next.includes(pairKey(pair))) ? next[0] : selection });
  };
  const showHistory = (item: BasePair) => {
    const key = pairKey(item);
    // The radar window may not contain the other pairs still plotted in History.
    const keys = !comparison ? [] : view === "radar" ? comparison : watched.map(pairKey);
    update({ view: "history", selection: key, filter: undefined,
      comparison: keys.includes(key) ? keys : [...keys.slice(0, 2), key] });
  };
  function changeChain(id: string, date?: string) {
    setPickedDay(undefined);
    update({ ...clearStrikes, underlyingId: id, expiration: date, curveDay: "today",
      comparisonDay: prefs.comparisonDay === "off" ? "off" : undefined });
  }
  const shiftWindow = (value?: number) => update({ anchor: value, custom: undefined, filter: undefined, selection: undefined });
  const pickBase = (value: number) => update({ featured: value });
  const selectPair = (item: BasePair, direction: Bias) => update({ selection: pairKey(item), bias: direction });
  const missingSeries = Object.entries(history.data ?? {}).filter(([, item]) => item.issue);
  const catalogIssue = reading.issue && (!catalog || !liveMode || reading.catalogRefresh !== catalogRefresh);
  const canRetry = catalogIssue || history.issue || !!missingSeries.length || (!!history.data && !sessions.length);
  const status = catalogIssue ? reading.issue : !catalog ? "Leyendo el catálogo de Matriz…"
    : history.issue ?? (history.loading || pendingSpot ? "Leyendo cierres de Matriz…"
      : missingSeries.length ? "Algunas series quedaron incompletas."
      : !sessions.length ? "Matriz no devolvió cierres operados para este período."
      : liveMode && reading.issue ? reading.issue : "");
  const tableScroll = useRef<HTMLDivElement>(null);
  useBasesHeight(tableScroll, active && view === "history" && bases.length > 0);

  const setHistoryDay = useCallback((day: SelectedWheel) => {
    setPickedDay(day);
    requestAnimationFrame(() => {
      const host = tableScroll.current;
      const row = host?.querySelector("tr[data-day='" + day + "']");
      if (!host || !row || host.clientHeight >= host.scrollHeight) return;
      const frame = host.getBoundingClientRect(), cell = row.getBoundingClientRect();
      const headerHeight = host.querySelector("thead")?.getBoundingClientRect().height ?? 0;
      if (cell.top < frame.top + headerHeight) host.scrollTop += cell.top - frame.top - headerHeight;
      if (cell.bottom > frame.bottom) host.scrollTop += cell.bottom - frame.bottom;
    });
  }, []);
  const closedRows = useMemo(() => {
    if (view !== "history") return null;
    const first = sessions.length - displayedSessions.length;
    return displayedSessions.map((day, index) => {
      const low = pair && getClose(pair[0], day), high = pair && getClose(pair[1], day);
      const point = pair && closeOf(pair, day);
      const spotAt = spotCloses?.get(day);
      const previous = spotCloses?.get(sessions[first + index - 1]);
      const change = positive(spotAt) && positive(previous) ? (spotAt / previous - 1) * 100 : undefined;
      return <tr key={day} data-day={day} data-focus={day === historyDate}>
        <th scope="row"><button type="button" aria-pressed={day === historyDate} onClick={() => setHistoryDay(day)}>{shortDate(day)}</button></th>
        {[show(spotAt), percent(change), show(low), show(high), show(point?.relative), show(point?.price), percent(point?.fill),
          signed(point?.ratio), signed(point?.inverse)].map((value,i) => <td key={i}>{value}</td>)}
      </tr>;
    }).reverse();
  }, [closeOf, displayedSessions, getClose, historyDate, pair, sessions, setHistoryDay, spotCloses, view]);
  const closedCounts = useMemo(() => view === "history" ? watched.map(item =>
    displayedSessions.filter(day => closeOf(item, day)).length) : [], [closeOf, displayedSessions, view, watched]);

  if (!ready) return <div className="ct-bases-status" role="status">Leyendo preferencias…</div>;
  const navigation = <div className="ct-bases-segment" role="group" aria-label="Vistas entre bases">{views.map(([key, label]) =>
        <button key={key} type="button" aria-pressed={view === key} onClick={() => {
          if (key === "history" && pair && !watched.includes(pair)) showHistory(pair);
          else update({ view: key });
        }}><ToolbarIcon name={key} size={15} />{label}</button>)}</div>;
  const selectors = <>
      <label>{view !== "volume" && "Subyacente "}<select aria-label="Subyacente de bases" value={underlyingId} onChange={event => {
        changeChain(event.target.value);
      }}>{underlyings.map(item => <option key={item.id} value={item.id}>{item.symbol}</option>)}</select></label>
      <label>Vence <select aria-label="Vencimiento de bases" value={expiration} onChange={event => changeChain(underlyingId, event.target.value)}>
        {expirations.map(item => <option key={item} value={item}>{maturityLabel(item)}</option>)}</select></label>
  </>;
  if (view === "volume") {
    const nav = <div className="ct-bases ct-volume-nav">{navigation}<div ref={setVolumeToolbar} /></div>;
    return <>
      {toolbar ? createPortal(nav, toolbar) : nav}
      <DeferredTool active={active} keepMounted load={loadVolume} toolProps={{
        toolbar: volumeToolbar, setMounted: setVolumeMounted, selectors, underlyingId, symbol: underlying?.symbol ?? "", expiration,
        contracts: required, ambiguous: listed.length !== required.length, history,
        includeToday, setIncludeToday, snapshot: liveVolume && !reading.issue ? reading.data : undefined,
        issue: catalogIssue ? reading.issue : !catalog ? "Leyendo el catálogo de Matriz…" : storageIssue,
        refresh: () => setCatalogRefresh(previous => previous + 1),
      }} />
    </>;
  }
  return <section className="ct-bases" aria-label="Histórico entre bases">
    <div className="ct-bases-toolbar">
      {navigation}
      {selectors}
      <div className="ct-bases-segment" role="group" aria-label="Tipo de opción">{(["call", "put"] as const).map(value =>
        <button key={value} type="button" aria-pressed={kind === value} onClick={() => {
          if (kind !== value) update({ kind: value, filter: undefined, comparison: undefined, custom: undefined, anchor: undefined });
        }}>{optionKindLabel(value)}s</button>)}</div>
      {view === "radar" && allBases.length > 1 && <RadarRange all={allBases} bases={bases} anchor={anchor}
        atm={atm} size={size} custom={custom} shift={shiftWindow}
        onSize={value => update({ size: value === Infinity ? "all" : value, custom: undefined, filter: undefined, selection: undefined })}
        onCustom={values => update({ custom: values, filter: undefined, selection: undefined })} />}
      {view === "radar" && <label className="ct-bases-right">Fuente <select aria-label="Fuente del Radar" value={radarSource}
        onChange={event => update({ radarSource: event.target.value as RadarSource })}>
        {Object.entries(radarSources).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>}
      {view === "radar" && <div className="ct-bases-segment">
        {manualFees && <label>Manual ARS/u <input disabled={!useBook} aria-label="Gastos del vertical" type="number" min="0" step="0.01"
          value={fees} onChange={event => update({ fees: event.target.value })} /></label>}
        <button type="button" disabled={!useBook} aria-label={manualFees ? "Usar gastos automáticos" : "Personalizar gastos del vertical"}
          title={manualFees ? "Volver a las tarifas de General" : "Derechos con IVA sobre cada prima. Comisión en General. Clic para usar un importe fijo por unidad."}
          onClick={() => update({ fees: "0", fixedFees: manualFees ? undefined : true })}>
          {manualFees ? "Usar General" : "DDMM c/IVA " + feeText(rightsPercent(equityOptionRight), 4) + "% · ALyC " + feeText(broker.rates.options, 6) + "%"}
        </button>
      </div>}
      {view === "history" && <label className="ct-bases-right">Métrica <select aria-label="Métrica histórica" value={metric}
        onChange={event => update({ metric: event.target.value as DailyMetric })}>{Object.entries(metrics).map(([value, label]) =>
          <option key={value} value={value}>{label}</option>)}</select></label>}
      {(catalog || canRetry) && <button type="button" disabled={history.loading} className="ct-bases-refresh"
        title={canRetry ? "Reintentar cierres" : "Actualizar cierres"} aria-label={canRetry ? "Reintentar cierres" : "Actualizar cierres"}
        onClick={() => setCatalogRefresh(previous => previous + 1)}>
        <ToolbarIcon name="refresh" size={13} />{canRetry && "Reintentar cierres"}</button>}
      <button type="button" className="ct-bases-refresh" aria-label="Restablecer Entre bases"
        title="Restablecer la configuración de Entre bases" onClick={() => {
          setPickedDay(undefined); save();
        }}><ToolbarIcon name="undo" size={13} /></button>
    </div>
    {broker.error && !manualFees && <div role="alert">{broker.error}</div>}
    {storageIssue && <div className="ct-bases-status" role="status">{storageIssue}</div>}
    {!!status && <div className="ct-bases-status" role="status">{status}</div>}
    {catalog && !underlyings.length && <p className="ct-bases-note">Matriz no ofrece subyacentes en pesos a 24 h con bases comparables.</p>}
    {!!underlyings.length && !bases.length && <p className="ct-bases-note">El vencimiento no tiene bases comparables en pesos a 24 h para este tipo.</p>}
    {!!bases.length && view === "radar" && <div className="ct-bases-layout">
      <section className="ct-bases-card">
        <header><div><h3 className="ct-bases-directions">Radar {optionKindLabel(kind)}s
          <span>↗ Bull {optionKindLabel(kind)}</span><span>↙ Bear {optionKindLabel(kind)}</span></h3>
          <small>Comprás la fila · Vendés la columna · Diagonal {useBook ? "BID / ASK" : radarSource === "last" ? "último de hoy" : "último cierre"} · ARS/u</small></div>
          {positive(spotQuote?.last) && <span className="ct-bases-pill" data-reference={radarLast !== undefined} title="Último precio del subyacente">
            {underlying?.symbol} $ {show(spotQuote.last)}</span>}
          {lastSpotDay !== undefined && <span className="ct-bases-pill" data-reference={radarLast === undefined}>
            Cierre {underlying?.symbol} {shortDate(lastSpotDay)} · {show(spotClose)}</span>}
          {filteredStrike !== undefined && <button type="button" onClick={() => update({ filter: undefined })}>Quitar filtro {show(filteredStrike)}</button>}
        </header>
        {!!flagged.length && <div className="ct-bases-comparison" aria-label="Pares para revisar">{flagged.map(({ item, direction, result }) =>
          <button type="button" key={radarKey(item, direction)} data-signal={(result.edge ?? 0) > 0 ? "edge" : "relative"}
            onClick={() => selectPair(item, direction)}>{result.name} {pairKey(item)} · <b data-flow={cashFlow(result.cash)}>{cashText(result.cash)}</b> · {(result.edge ?? 0) > 0 ? "Fuera de límite" : "P" + result.rank}</button>)}</div>}
        {bases.length < 2 ? <p className="ct-bases-note">Se necesitan dos bases comparables para el radar.</p> :
          <div className="ct-bases-scroll ct-bases-radar-scroll" tabIndex={0} aria-label="Desplazar radar de pares">
          <table className="ct-bases-matrix" aria-label="Radar de pares" style={{ "--bases-columns": bases.length } as CSSProperties}>
            <colgroup><col className="ct-bases-matrix-axis" /><col span={bases.length} /></colgroup>
            <thead><tr><th scope="col" className="ct-radar-corner" data-reference={radarLast !== undefined ? "last" : radarPrice !== undefined ? "close" : undefined}
              title={`${spotLabel} · ${underlying?.symbol} ${show(radarPrice)} · Comprás la fila y vendés la columna`}>
              {radarPrice === undefined ? "Compra / Venta" : <b>{radarLast === undefined ? "Cierre " : "$ "}{show(radarPrice)}</b>}
            </th>{bases.map((item, i) => <th key={item.id} scope="col" data-zone={axis[i].zone} data-divider={axis[i].divider || undefined}>
              {show(item.strike)}{axisLabel(i, "col")}
            </th>)}</tr></thead>
            <tbody onClick={event => {
              if (!(event.target instanceof Element)) return;
              const button = event.target.closest("button");
              const cell = button && radarRows.get(button.value);
              if (cell?.result.compatible) selectPair(cell.item, cell.direction);
            }}>{bases.map((buy, i) => <tr key={buy.id} data-divider={axis[i].divider || undefined}>
              <th scope="row" data-zone={axis[i].zone}>{show(buy.strike)}{axisLabel(i, "row")}</th>
              {bases.map((sell, j) => {
              if (j === i) {
                if (!useBook) {
                  const trade = todayTrades.get(buy.strike);
                  const day = radarSource === "close" ? sessions.findLast(value => getClose(buy.strike, value) !== undefined) : undefined;
                  const price = trade?.price ?? getClose(buy.strike, day);
                  return <td key={sell.id} className="ct-bases-diagonal" title={buy.symbol} data-divider={axis[j].divider || undefined} data-zone={axis[i].zone}>
                    <b>{show(buy.strike)}</b><small>{show(price)} {trade ? <TradeTime trade={trade} /> : day !== undefined && shortDate(day)}</small>
                  </td>;
                }
                const bid = confirmedLevel(buy, quotes[buy.id], "bid"), ask = confirmedLevel(buy, quotes[buy.id], "ask");
                return <td key={sell.id} className="ct-bases-diagonal" title={buy.symbol + " · BID / ASK"} data-divider={axis[j].divider || undefined} data-zone={axis[i].zone}>
                  <b>{show(buy.strike)}</b><small>{show(bid?.price)} / {show(ask?.price)}</small>
                </td>;
              }
              const key = buy.strike + "/" + sell.strike;
              const cell = radarRows.get(key), result = cell?.result;
              const record = cell && result?.compatible ? pairHistory.get(pairKey(cell.item)) : undefined;
              return <RadarCell key={sell.id} buy={buy.strike} sell={sell.strike} selected={activeKey === key} divider={axis[j].divider}
                name={result?.name} source={cell?.value?.source} cash={cell?.value?.cash} price={cell?.value?.price}
                fill={cell?.value?.fill} rank={result?.rank} missing={missingPrice[radarSource]}
                disabled={result?.compatible ? undefined : comparablePair(i < j ? buy : sell, i < j ? sell : buy)
                  ? "Fuera del filtro" : "Factor o lote distinto"}
                signal={(result?.edge ?? 0) > 0 ? "edge" : result?.preferred ? "relative" : undefined}
                day={record?.day} close={record?.close} lastDay={lastDay} />;
            })}</tr>)}</tbody>
          </table></div>}
        <footer><span><b data-flow="debit">− Débito</b> · <b data-flow="credit">+ Crédito</b>
          {radarSource !== "close" && " · Δ bruto vs. cierre común"}
          {useBook && " · Libro neto de gastos · Ámbar: compra hasta P20 o venta desde P80 · Rojo: fuera de rango"}
          {radarSource !== "book" && " · Últ. y cierre son referencias brutas"}</span></footer>
      </section>
      {pair && selectedBook && underlying && <BookDetails key={JSON.stringify([underlyingId, expiration, kind, activeKey, radarSource, active])}
        hasDraft={hasDraft} onBuild={onBuild} underlying={underlying.symbol} spot={spot} chain={listed}
        item={pair} result={selectedBook} other={otherMap.has(pair[0]) && otherMap.has(pair[1])
        ? pairAtBook(otherKind, bias, pair, otherMap, useBook ? quotes : emptyQuotes, safeFees, []) : undefined} contracts={contractMap} quotes={quotes}
        mode={radarSource} value={activeKey ? radarRows.get(activeKey)?.value : undefined} trades={todayTrades}
        close={getClose} day={latestCommon(pair)} fees={selectedBook.fees}
        onCurve={strike => update({ featured: strike, view: "curve" })}
        onHistory={() => showHistory(pair)} onOther={() => {
          const target = visibleBases(otherBases, center, size);
          update({ kind: otherKind, selection: pairKey(pair), comparison: undefined,
            custom: pair.every(strike => target.some(item => item.strike === strike)) ? custom : [...pair] });
        }}
        common={pairHistory.get(pairKey(pair))?.fills.length ?? 0} />}
    </div>}
    {!!bases.length && view === "history" && <div className="ct-bases-layout ct-bases-history-layout">
      <section className="ct-bases-card">
        <header><div><h3>Comparación por rueda</h3><small>Cierres · punto de hoy por últimas operaciones</small></div>
          <label>Período <select aria-label="Período de bases" value={period} onChange={event => update({ period: event.target.value === "all" ? "all" : "24" })}>
            <option value="24">24 ruedas</option><option value="all">Todas</option>
          </select></label>
          <select aria-label="Agregar par comparado" value="" disabled={!pairs.length || watched.length >= 3} onChange={event => {
            const item = pairs.find(value => pairKey(value) === event.target.value); if (item) togglePair(item);
          }}><option value="">Agregar par…</option>{extraOptions}</select>
        </header>
        <div className="ct-bases-comparison">{watched.map((item, index) =>
          <button type="button" data-series={index} aria-current={index === selectedSeries ? "true" : undefined}
            key={pairKey(item)} onClick={() => togglePair(item)}
            aria-label={"Quitar " + pairKey(item)}>{pairKey(item)} · {closedCounts[index]} ×</button>)}</div>
        <HistoryPlot active={active} metric={metric} sessions={displayedSessions} date={historyDate} watched={watched} selectedSeries={selectedSeries}
          current={currentMetric}
          closeOf={closeOf} todayOf={todayOf} trades={todayTrades} onDay={setHistoryDay} />
      </section>
      <section className="ct-bases-card">
        <header><h3>Precios por rueda</h3>
          <label>Par <select aria-label="Par de la tabla" value={pair ? pairKey(pair) : ""} disabled={!pair} onChange={event => {
            const next = pairs.find(item => pairKey(item) === event.target.value);
            if (next) showHistory(next);
          }}>
            {pairOptions}</select></label>
          <label>n +1:−n <select aria-label="Proporción directa" value={ratio} onChange={event => update({ ratio: Number(event.target.value) })}>
            {proportions.map(value => <option key={value} value={value}>{show(value)}</option>)}</select></label>
          <label>n −1:+n <select aria-label="Proporción inversa" value={inverse} onChange={event => update({ inverse: Number(event.target.value) })}>
            {proportions.map(value => <option key={value} value={value}>{show(value)}</option>)}</select></label>
        </header>
        <div className="ct-bases-scroll ct-bases-history-table" tabIndex={0} ref={tableScroll} aria-label="Desplazar cierres diarios">
          <table aria-label="Cierres de opciones">
            <thead><tr>{["Rueda", underlying?.symbol ?? "Suby.", "Var.", ...(pair?.map(value => show(value)) ?? ["Base baja","Base alta"]),
              "Relación", "Vertical", "% ancho", "Ratio", "Inv."].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
            <tbody>
                <tr className="ct-bases-live-row" data-day="today" data-focus={historyDate === "today"}>
                  <th scope="row"><button type="button" aria-pressed={historyDate === "today"} onClick={() => setHistoryDay("today")}>
                    Hoy · en curso</button></th>
                  <TradeCell trade={todaySpot} /><td>{percent(todayChange)}</td>
                  <TradeCell trade={pair && todayTrades.get(pair[0])} /><TradeCell trade={pair && todayTrades.get(pair[1])} />
                  {[show(todayPair?.relative), show(todayPair?.price), percent(todayPair?.fill),
                    signed(todayPair?.ratio), signed(todayPair?.inverse)].map((value, i) => <td key={i}>{value}</td>)}
                </tr>
                {closedRows}
            </tbody>
          </table>
        </div>
        <footer>Hoy muestra la hora argentina de cada pata. Var. usa la referencia fechada de Matriz.</footer>
      </section>
    </div>}
    {!!bases.length && view === "curve" && focus !== undefined && <CurveView key={underlyingId + expiration + kind} {...{
      active, kind, bases, focus, source, sessions, date: todayCurve ? "today" : date,
      spot: todayCurve ? todaySpot?.price : source === "close" && date !== undefined ? spotCloses?.get(date) : spot,
      getClose, quotes, pickBase, trades: todayTrades, changes: prefs.changes, comparisonDay: prefs.comparisonDay,
      setPickedDay: (wheel: SelectedWheel | "book") => update(wheel === "book" ? { source: "book" } : { source: "close", curveDay: wheel }),
      setComparisonDay: (value: number | "off") => update({ comparisonDay: value }),
      setChanges: (value: boolean) => update({ changes: value }),
      onPairs: () => update({ view: "radar", anchor: focus, custom: undefined, filter: focus, selection: undefined }),
    }} />}
    <details className="ct-bases-guide"><summary>Fuentes y criterios</summary>
      <p>Matriz en pesos a 24 h, bases vigentes. Hasta 60 días calendario de cierres con volumen operado.
        Los percentiles requieren ocho cierres comunes. Radar usa todos y el gráfico usa el período elegido. * indica un cierre anterior a la última rueda.
        Hoy compara operaciones que pueden tener horarios distintos. Con libro confirmado, el Radar muestra el flujo y el porcentaje del ancho netos. Δ, percentiles e Histórico comparan valores brutos con cierres brutos.</p>
      <p>Las puntas provienen del primer nivel confirmado del libro. Los resultados suponen un vertical 1:1, gastos de apertura sobre ambas primas o un cargo fijo manual por unidad
        y liquidación al vencimiento. El límite y el tamaño son indicativos según la lectura, sujetos a vigencia, ejecución por separado y asignación.</p>
      <p>Automático usa las puntas de compra y venta de cada vertical. Si falta alguna, usa las dos últimas operaciones de hoy y, en su defecto,
        el último cierre común. Solo el libro genera señales. Las demás fuentes muestran referencias sin gastos.</p>
    </details>
  </section>;
}

// The close is shared by both directions and stable between ticks. Keep the
// changing book values scalar so selecting another pair only redraws two buttons.
const RadarCell = memo(function RadarCell({ buy, sell, selected, divider, name, source, cash, price, fill, rank, missing, disabled, signal, day, close, lastDay }: {
  source?: Exclude<RadarSource, "auto">; missing: string;
  buy: number; sell: number; selected: boolean; divider: boolean; name?: string; cash?: number; price?: number; fill?: number; rank?: number;
  disabled?: string; signal?: "edge" | "relative"; day?: number; close?: ReturnType<typeof dailyPair>; lastDay?: number;
}) {
  const key = buy + "/" + sell;
  const delta = price !== undefined && close ? price - close.price : undefined;
  const legs = "Comprás " + show(buy) + " · Vendés " + show(sell);
  const label = source === "last" ? "Últ." : source === "close" ? "Cierre" : "Libro";
  const title = (name ? name + " · " : "") + legs + (source === "close" ? "" : " · " + (source ? radarSources[source] : disabled ?? missing)) +
    (close && day !== undefined ? " · Cierre " + shortDate(day) + " · " +
      (source === "close" ? cashText(cash) : "$ " + show(close.price)) : "");
  return <td data-side={buy < sell ? "up" : "down"} data-divider={divider || undefined}
    onPointerEnter={e => markInverse(e.currentTarget, "data-mirror", true)}
    onPointerLeave={e => markInverse(e.currentTarget, "data-mirror", false)}
    onFocus={e => markInverse(e.currentTarget, "data-keyboard", e.target.matches(":focus-visible"))}
    onBlur={e => markInverse(e.currentTarget, "data-keyboard", false)}>
    <button type="button" value={key} aria-label={"Par " + key} aria-pressed={selected} title={title}
      aria-description={source ? radarSources[source] + " · " + cashText(cash) + (source === "close" && day !== undefined ? " · " + shortDate(day) : "") : disabled ?? missing}
      disabled={!!disabled} data-signal={signal} data-source={source}>
      <span>{source && <span className="ct-bases-source">{label} </span>}
        <b data-flow={source === "book" ? cashFlow(cash) : undefined}>{cash !== undefined ? cashText(cash) : "—"}</b></span>
      <small>{source ? <>{percent(fill)}{rank !== undefined && " · P" + rank}
        {source === "close" && day !== undefined ? " · " + shortDate(day) :
          <span className="ct-bases-delta"> Δ {signed(delta)}{delta !== undefined && day !== lastDay && "*"}</span>}</>
        : disabled ?? missing}</small>
    </button>
  </td>;
});

function RadarRange({ all, bases, anchor, atm, size, custom, shift, onSize, onCustom }: {
  all: readonly Contract[]; bases: readonly Contract[]; anchor?: number; atm?: number; size: number; custom?: number[];
  shift(value?: number): void; onSize(value: number): void; onCustom(values: number[]): void;
}) {
  const [draft, setDraft] = useState<number[]>([]);
  const picker = useRef<HTMLDetailsElement>(null);
  const start = all.indexOf(bases[0]);
  const center = start + Math.floor(bases.length / 2);
  const movable = !custom && bases.length < all.length;
  return <>
    <label>Bases <select aria-label="Cantidad de bases" value={custom ? "custom" : size}
      onChange={event => onSize(Number(event.target.value))}>
      {radarSizes.map(value => <option key={value} value={value}>{value}</option>)}
      <option value={Infinity}>Todas ({all.length})</option>
      {custom && <option value="custom">Selección ({bases.length})</option>}
    </select></label>
    {movable && <div className="ct-bases-segment">
      <button type="button" aria-label="Desplazar a bases menores" disabled={start <= 0} onClick={() => shift(all[center - 1].strike)}>‹</button>
      <select aria-label="Centrar bases" value={anchor ?? ""} onChange={event => shift(event.target.value ? Number(event.target.value) : undefined)}>
        <option value="">ATM {atm ? show(atm) : "—"}</option>
        {all.map(item => <option key={item.id} value={item.strike}>{show(item.strike)}</option>)}
      </select>
      <button type="button" aria-label="Desplazar a bases mayores" disabled={start + bases.length >= all.length}
        onClick={() => shift(all[center + 1].strike)}>›</button>
    </div>}
    <details className="ct-bases-picker" ref={picker} onToggle={event => {
      if (event.currentTarget.open) setDraft(bases.map(item => item.strike));
    }} onKeyDown={event => { if (event.key === "Escape") event.currentTarget.open = false; }}>
      <summary>Elegir bases</summary>
      <div>
        <section>{all.map(({ id, strike }) => <button key={id} type="button" aria-pressed={draft.includes(strike)}
          onClick={() => setDraft(values => values.includes(strike) ? values.filter(v => v !== strike) : [...values, strike])}>
          {show(strike)}</button>)}</section>
        <footer>
          <button type="button" onClick={() => setDraft([])}>Limpiar</button>
          <button type="button" onClick={() => { if (picker.current) picker.current.open = false; }}>Cancelar</button>
          <button type="button" disabled={draft.length < 2} onClick={() => {
            onCustom(draft); if (picker.current) picker.current.open = false;
          }}>Aplicar ({draft.length})</button>
        </footer>
      </div>
    </details>
  </>;
}

function BookDetails({ item, result, mode, value, trades, other, contracts, quotes, close, day, fees, onCurve, onHistory, onOther, common,
  hasDraft, onBuild, underlying, spot, chain }: BuildProps & {
  underlying: string; spot?: number; chain: readonly Contract[];
  mode: RadarSource; value: RadarValue; trades: ReadonlyMap<number, BasisTrade | undefined>;
  item: BasePair; result: ReturnType<typeof pairAtBook>; other?: ReturnType<typeof pairAtBook>;
  contracts: ReadonlyMap<number, Contract>; quotes: Parameters<typeof pairAtBook>[4];
  close(strike: number, day?: number): number | undefined; day?: number; fees: number;
  onCurve(strike: number): void; onHistory(): void; onOther(): void; common: number;
}) {
  const book = value?.source === "book";
  const last = value?.source === "last" || mode === "last";
  const closing = value?.source === "close" || mode === "close";
  const [confirm, setConfirm] = useState(false);
  const [buildIssue, setBuildIssue] = useState<string>();
  const differentScale = result.compatible && result.buy?.factor !== result.buy?.nominalsPerContract;
  function openBuild(action: RadarDraft["mode"]) {
    const { buy, sell } = result;
    if (!buy || !sell || !positive(buy.factor)) return;
    if (hasDraft && !confirm) {
      setBuildIssue(undefined);
      setConfirm(true);
      return;
    }
    const price = (contract: Contract, side: "ask" | "bid") => !value ? undefined
      : book ? result[side]?.price : last ? trades.get(contract.strike)?.price : close(contract.strike, day);
    const legs = radarLegs(result, price(buy, "ask"), price(sell, "bid"));
    if (!legs) return;
    const reference = !legs[0].premium ? "Sin referencia común. Completá ambas primas."
      : book ? "Libro · compra al ASK y venta al BID" : last ? "Últimas operaciones de hoy"
      : day !== undefined ? "Cierre común " + shortDate(day) : "Cierre común";
    const issue = onBuild({ underlyingId: buy.underlyingId, underlying, expiration: buy.expiration, factor: buy.factor,
      spot: positive(spot) ? spot : undefined, legs, reference, mode: action, chain });
    setBuildIssue(issue);
    if (!issue) setConfirm(false);
  }
  const leg = (contract: Contract | undefined, side: "ask" | "bid") => {
    if (!contract) return;
    const trade = trades.get(contract.strike);
    if (last) return <><b>{show(trade?.price)}</b> · <TradeTime trade={trade} /></>;
    if (closing) return <b>{show(close(contract.strike, day))}</b>;
    return <>{side.toUpperCase()} <b>{show(result[side]?.price)}</b></>;
  };
  return <aside className="ct-bases-card ct-bases-detail">
    <header><div><h3>{result.name} {pairKey(item)}</h3>
      <small>{result.longVertical ? "Comprar" : "Vender"} el vertical · {show(result.width)} de ancho</small></div>
      <button type="button" className="ct-bases-build" disabled={!result.compatible || differentScale || confirm} onClick={() => openBuild("replace")}
        title="Simular un contrato por pata con los precios del Radar"><ToolbarIcon name="build" size={14} />Ir a Armado</button></header>
    {differentScale && <p className="ct-bases-note" role="status">Armado no puede simular este par porque la prima y el ejercicio usan multiplicadores distintos.</p>}
    {confirm && !differentScale && <div className="ct-bases-ticket" role="group" aria-label="Agregar o reemplazar patas simuladas">
      <p>¿Qué querés hacer con las dos patas del par?</p>
      <div className="ct-bases-build-actions">
        <button type="button" className="ct-bases-build" onClick={() => openBuild("append")}>Sumar al armado</button>
        <button type="button" onClick={() => openBuild("replace")}>Reemplazar</button>
        <button type="button" onClick={() => { setConfirm(false); setBuildIssue(undefined); }}>Cancelar</button>
      </div>
    </div>}
    {buildIssue && <p className="ct-bases-note" role="alert">{buildIssue}</p>}
    <div className="ct-bases-ticket">
      <strong data-flow={book ? cashFlow(value.cash) : undefined} data-signal={(result.edge ?? 0) > 0 ? "edge" : undefined}>
        {value ? cashText(value.cash) : missingPrice[mode]}</strong>
      {book && <small> · {show(result.size,0)} disponibles en el libro</small>}
      {value?.source === "last" && <small> · Último operado hoy</small>}
      {closing && day !== undefined && <small> · Cierre {shortDate(day)}</small>}
      <div><span>Compra {result.buy?.symbol} · {leg(result.buy, "ask")}</span>
        <span>Venta {result.sell?.symbol} · {leg(result.sell, "bid")}</span></div>
      {value && !book && <small>Referencia bruta{last ? " · Las patas pueden tener horarios distintos" : ""}</small>}
    </div>
    {book && <dl className="ct-bases-metrics" aria-label="Resultados al vencimiento">
      <div><dt>Peor al vencer</dt><dd>{signed(result.worst)}</dd></div>
      <div><dt>Mejor al vencer</dt><dd>{signed(result.best)}</dd></div>
      <div><dt>Equilibrio</dt><dd>{show(result.equilibrium)}</dd></div>
    </dl>}
    <div className="ct-bases-scroll"><table aria-label="Detalle de puntas">
      <thead><tr><th scope="col">Base</th><th scope="col">BID{book && " · cant."}</th>
        <th scope="col">ASK{book && " · cant."}</th><th scope="col">Cierre {day !== undefined && shortDate(day)}</th></tr></thead>
      <tbody>{item.map(strike => {
        const contract = contracts.get(strike);
        const quote = quotes[contract?.id ?? ""];
        const level = (side: "bid" | "ask") => {
          const entry = confirmedLevel(contract, quote, side);
          return entry ? show(entry.price) + (book ? " · " + show(entry.size,0) : "") : "—";
        };
        return <tr key={strike}><th scope="row">{show(strike)}</th><td>{level("bid")}</td><td>{level("ask")}</td><td>{show(close(strike, day))}</td></tr>;
      })}</tbody>
    </table></div>
    <p className="ct-bases-note" title={result.charges && "DDMM $" + feeText(result.charges.rights, 4) + " · IVA $" + feeText(result.charges.vat ?? 0, 4) + " · ALyC $" + feeText(result.charges.commission, 4)}>
      {result.gross !== undefined && <>Bruto {signed(result.gross)} · Gastos {show(fees)} ARS/u · </>}{common} cierres comunes{result.rank !== undefined && " · P" + result.rank}</p>
    {(result.edge ?? 0) > 0 && <p className="ct-bases-note" data-signal="edge">Fuera del rango teórico por {show(result.edge)} ARS/u a puntas observadas.</p>}
    {other?.compatible && <div className="ct-bases-alternative"><span>Mismo sesgo · <b>{other.name}</b>
      {(mode === "auto" || mode === "book") && <> · Libro <b data-flow={cashFlow(other.cash)}>{cashText(other.cash)}</b></>}
      {other.worst !== undefined && " · peor " + signed(other.worst) + ", mejor " + signed(other.best)}</span>
      <button type="button" onClick={onOther}>Ver {other.name}</button></div>}
    <footer><button type="button" onClick={() => onCurve(result.sell?.strike ?? item[1])}><ToolbarIcon name="curve" size={14} />Curva</button>
      <button type="button" onClick={onHistory}><ToolbarIcon name="history" size={14} />Ver histórico del par</button></footer>
  </aside>;
}

function HistoryPlot({ active, metric, sessions, date, watched, selectedSeries, current, closeOf, todayOf, trades, onDay }: {
  current?: { label: string; value?: number };
  selectedSeries: number;
  active: boolean; metric: DailyMetric; sessions: number[]; date?: SelectedWheel; watched: BasePair[];
  closeOf(pair: BasePair, day: number): ReturnType<typeof dailyPair>; todayOf(pair: BasePair): ReturnType<typeof dailyPair>;
  trades: ReadonlyMap<number, BasisTrade | undefined>; onDay(day: SelectedWheel): void;
}) {
  const todayIndex = sessions.length;
  const plottedDaysKey = useMemo(() => sessions.join(","), [sessions]);
  const closedSeries = useMemo(() => watched.map(item =>
    sessions.map((day, i) => ({ x: i, y: closeOf(item, day)?.[metric], label: pairKey(item) }))),
  [closeOf, metric, sessions, watched]);
  const series = watched.map((item, index) => {
    const label = pairKey(item);
    const hours = item.map(strike => {
      const trade = trades.get(strike);
      return trade ? tradeClock.format(trade.at) : "—";
    });
    return [...closedSeries[index],
      { x: todayIndex, y: todayOf(item)?.[metric], live: true, label: label + " · " + hours.join(" / ") }];
  });
  const focus = date === "today" ? todayIndex : date !== undefined ? sessions.indexOf(date) : -1;
  const selected = watched[selectedSeries];
  const closed = closedSeries[selectedSeries]?.filter(point => point.y !== undefined) ?? [];
  const values = closed.flatMap(point => point.y === undefined ? [] : [point.y]);
  const previous = closed.at(-1);
  const live = selected && todayOf(selected)?.[metric];
  const value = selected && (current?.value ?? live);
  const label = current?.value !== undefined ? current.label : live !== undefined ? "Últimas de hoy" : "Sin precio actual";
  const level = value === undefined ? undefined : { value, label };
  const rank = closedPercentile(value, values);
  const mean = values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : undefined;
  const format = (v?: number) => metric === "fill" ? percent(v) : show(v);
  return <>
    {selected && <div role="group" aria-label="Resumen del par" className="ct-bases-summary">
      <span className="ct-bases-now">{label} <b>{format(value)}</b></span>
      <span>Cierre {previous && shortDate(sessions[previous.x])} <b>{format(previous?.y)}</b></span>
      <span>Media <b>{format(mean)}</b></span>
      <span>Mín. <b>{format(values.length ? Math.min(...values) : undefined)}</b></span>
      <span>Máx. <b>{format(values.length ? Math.max(...values) : undefined)}</b></span>
      <b>{rank === undefined ? "P—" : "P" + rank}</b>
    </div>}
    <BasesPlot key={plottedDaysKey} active={active} label="Evolución de los pares por rueda" series={series} config={{
    level,
    selectedSeries, focus: focus >= 0 ? focus : undefined,
    formatX: index => index === todayIndex ? "Hoy" : sessions[index] === undefined ? "" : shortDate(sessions[index]),
    formatY: format, onSelect: index => onDay(index === todayIndex ? "today" : sessions[index]),
  }} /></>;
}

function CurveView({ active, kind, bases, focus, source, sessions, date, spot, getClose, quotes, trades, pickBase, setPickedDay, onPairs,
  changes, setChanges, comparisonDay, setComparisonDay }: {
  changes: boolean; setChanges(value: boolean): void; comparisonDay?: number | "off"; setComparisonDay(value: number | "off"): void;
  active: boolean; kind: OptionKind; bases: readonly Contract[]; focus: number; source: "book" | "close"; sessions: number[]; date?: SelectedWheel;
  spot?: number; getClose(strike: number, day?: number): number | undefined; quotes: Parameters<typeof pairAtBook>[4];
  trades: ReadonlyMap<number, BasisTrade | undefined>; pickBase(strike: number): void; setPickedDay(day: SelectedWheel | "book"): void; onPairs(): void;
}) {
  const index = bases.findIndex(item => item.strike === focus), current = bases[index];
  const tableRef = useRef<HTMLDivElement>(null);
  useBasesHeight(tableRef, active);
  useLayoutEffect(() => {
    const table = tableRef.current;
    const row = table?.querySelector<HTMLElement>('tr[data-focus="true"]');
    if (!active || !table || !row) return;
    const rect = table.getBoundingClientRect(), selected = row.getBoundingClientRect();
    if (selected.top < rect.top + 24 || selected.bottom > rect.bottom)
      table.scrollTop += selected.top - rect.top - (rect.height - selected.height) / 2;
  }, [active, focus, index]);
  const today = source === "close" && date === "today";
  const earlier = sessions.filter(day => (source === "book" || typeof date !== "number" || day < date)
    && bases.some(item => getClose(item.strike, day) !== undefined));
  const baseline = comparisonDay === "off" ? undefined
    : comparisonDay !== undefined && earlier.includes(comparisonDay) ? comparisonDay : earlier.at(-1);
  const relative = changes && baseline !== undefined;
  const sourceLabel = source === "book" ? "Medio BID/ASK" : today ? "Últimas de hoy" : typeof date === "number" ? shortDate(date) : "Cierre";
  const valueOf = (item: Contract) => source === "book" ? indicativeMid(item, quotes[item.id])
    : date === "today" ? trades.get(item.strike)?.price : getClose(item.strike, date);
  const rows = bases.map((item, i) => {
    const point = localPremium(bases, i, valueOf);
    const close = getClose(item.strike, baseline);
    return { item, ...point, close, change: changeFromClose(point.value, close) };
  });
  const currentPoint = rows[index];
  const relation = positive(spot) ? focus === spot ? "ATM" : (kind === "call" ? focus < spot : focus > spot) ? "ITM" : "OTM" : undefined;
  const distance = positive(spot) ? (focus/spot - 1)*100 : undefined;
  const confirmed = (item: Contract | undefined, side: "ask" | "bid") => confirmedLevel(item, item && quotes[item.id], side)?.price;
  const askLeft = confirmed(currentPoint.left, "ask"), askRight = confirmed(currentPoint.right, "ask"), bid = confirmed(current, "bid");
  const atBook = currentPoint.weight !== undefined && askLeft !== undefined && askRight !== undefined && bid !== undefined
    ? bid - ((1 - currentPoint.weight) * askLeft + currentPoint.weight * askRight) : undefined;
  const reference = currentPoint.reference !== undefined && currentPoint.left && currentPoint.right
    ? [currentPoint.left, currentPoint.right].map(item => ({ x: item.strike, y: valueOf(item) })) : [];
  const points = rows.map(({ item, value, change, close }) => {
    const trade = today ? trades.get(item.strike) : undefined;
    const level = (side: "bid" | "ask") => {
      if (source !== "book") return;
      const price = confirmed(item, side);
      return relative ? changeFromClose(price, close) : price;
    };
    return { x: item.strike, y: relative ? change : value, label: item.symbol + (trade ? " · " + tradeClock.format(trade.at) : ""),
      bid: level("bid"), ask: level("ask") };
  });
  const series = [points];
  if (!relative && baseline !== undefined) {
    const label = "Cierre " + shortDate(baseline);
    series.push(rows.map(({ item, close }) => ({ x: item.strike, y: close, label, bid: undefined, ask: undefined })));
  }
  return <div className="ct-bases-layout ct-bases-curve">
    <section className="ct-bases-card">
      <header><div><h3>Curva de primas · {optionKindLabel(kind)}s</h3>
        <small className="ct-bases-key"><b data-series="0">{sourceLabel}{relative && baseline !== undefined && " Δ vs. " + shortDate(baseline)}</b>
          {!relative && baseline !== undefined && <b data-series="1">Cierre {shortDate(baseline)}</b>}
          {!relative && !!reference.length && <span>┄ Vecinas</span>}</small></div>
        <label>Rueda <select aria-label="Rueda de la curva" value={source === "book" ? "book" : date ?? ""}
          onChange={event => setPickedDay(event.target.value === "book" ? "book" : event.target.value === "today" ? "today" : Number(event.target.value))}>
          {date === undefined && <option value="" disabled>Elegí una rueda</option>}
          <option value="today">Hoy · últimas operaciones</option>
          <option value="book">Libro · medio BID/ASK</option>{sessions.slice().reverse().map(day =>
            <option key={day} value={day}>{shortDate(day)}</option>)}</select></label>
        <label>Comparar con <select aria-label="Cierre de referencia" value={baseline ?? "off"}
          onChange={event => setComparisonDay(event.target.value === "off" ? "off" : Number(event.target.value))}>
          <option value="off">Sin comparar</option>{earlier.slice().reverse().map(day =>
            <option key={day} value={day}>{shortDate(day)}</option>)}</select></label>
        <div className="ct-bases-segment" role="group" aria-label="Escala de la curva">
          <button type="button" aria-pressed={!relative} onClick={() => setChanges(false)}>Primas</button>
          <button type="button" aria-pressed={relative} disabled={baseline === undefined} onClick={() => setChanges(true)}>Var. %</button>
        </div>
      </header>
      <div className="ct-bases-focus-strip">
        <div className="ct-bases-segment" role="group" aria-label="Base activa">
          <button type="button" aria-label="Base anterior" disabled={index <= 0} onClick={() => pickBase(bases[index - 1].strike)}>‹</button>
          <select aria-label="Elegir base activa" value={focus} onChange={event => pickBase(Number(event.target.value))}>
            {bases.map(item => <option key={item.id} value={item.strike}>{show(item.strike)}</option>)}
          </select>
          <button type="button" aria-label="Base siguiente" disabled={index === bases.length - 1} onClick={() => pickBase(bases[index + 1].strike)}>›</button>
        </div>
        <div className="ct-bases-active-base"><strong>{current.symbol} · {show(focus)}</strong>
          {relation !== undefined && <span>{relation} · {percent(Math.abs(distance ?? 0))} {distance === 0 ? "del subyacente" :
            (distance ?? 0) > 0 ? "sobre el subyacente" : "bajo el subyacente"}</span>}</div>
      </div>
      <BasesPlot active={active} label="Primas por strike con base activa" series={series} config={{ focus, spot,
        reference: relative ? undefined : reference, minZero: !relative,
        level: relative && points.some(p => p.y !== undefined) ? { value: 0, label: "Sin variación" } : undefined,
        formatX: value => show(value, 0), formatY: relative ? percent : value => show(value), onSelect: pickBase }} />
    </section>
    <aside className="ct-bases-card ct-bases-detail">
      <header><div><h3>Base {show(focus)}</h3><small>{current.symbol}</small></div>
        <button type="button" onClick={onPairs}>Ver pares con {show(focus)}</button></header>
      <dl className="ct-bases-metrics">
        <div><dt>Prima</dt><dd>{show(currentPoint.value)}</dd></div><div><dt>Ref. vecinas</dt><dd>{show(currentPoint.reference)}</dd></div>
        <div><dt>Desvío</dt><dd>{signed(currentPoint.deviation)}</dd></div>
      </dl>
      {source === "book" && <p className="ct-bases-note">BID de la base frente a ASK de vecinas: {signed(atBook)} ARS/u.</p>}
      <div ref={tableRef} className="ct-bases-scroll ct-bases-curve-table"><table aria-label="Desvíos por base"><thead><tr>
        <th scope="col">Base</th><th scope="col">Prima</th>{today && <th scope="col">Hora</th>}
        {baseline !== undefined && <><th scope="col">{shortDate(baseline)}</th><th scope="col">Var. %</th></>}
        <th scope="col">Ref.</th><th scope="col">Desvío</th>
      </tr></thead><tbody>{rows.map(({ item, value, close, change, reference: near, deviation }) =>
        <tr key={item.id} data-focus={item.strike === focus}><th scope="row"><button type="button" aria-pressed={item.strike === focus}
          onClick={() => pickBase(item.strike)}>{show(item.strike)}</button></th><td>{show(value)}</td>
          {today && <td><TradeTime trade={trades.get(item.strike)} /></td>}
          {baseline !== undefined && <><td>{show(close)}</td><td className="ct-bases-change">{change === undefined ? "—" : signed(change) + "%"}</td></>}
          <td>{show(near)}</td><td>{signed(deviation)}</td></tr>)}</tbody></table></div>
      <footer>La distancia entre strikes y la curvatura influyen en el desvío.</footer>
    </aside>
  </div>;
}
