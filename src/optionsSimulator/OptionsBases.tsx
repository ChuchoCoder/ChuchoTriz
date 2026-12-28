import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import ToolbarIcon from "../ToolbarIcon";
import { installToolStyles } from "../toolStyles";
import { marketDay } from "../ratios/dailyRatioHistory";
import { useOptionMarket, type Catalog, type Contract, type Quote } from "./market";
import { useBasisHistory } from "./useBasisHistory";
import { closeMaps, comparableContract, comparablePair, confirmedLevel, dailyPair, indicativeMid, localPremium, optionKindLabel, pairAtBook, pairKey,
  pairsOf, positive, tradeOnMarketDay, uniqueBases, visibleBases, type BasePair, type BasisTrade, type Bias, type DailyMetric, type OptionKind } from "./optionBases";
import BasesPlot, { isoDate, maturityLabel, percent, shortDate, show, signed, useBasesHeight } from "./BasesPlot";
import styles from "./OptionsBases.css?inline";
installToolStyles(styles);

const views = [["radar", "Radar"], ["history", "Histórico"], ["curve", "Curva de primas"]] as const;
type View = typeof views[number][0];
const metrics = { fill: "% del ancho", price: "Vertical · ARS", ratio: "+1:−n · ARS", inverse: "−1:+n · ARS" };
const proportions = [1, 1.5, 2, 2.5, 3, 4];
const emptyQuotes: Readonly<Record<string, Quote>> = {};
const cashText = (value?: number) => value === undefined ? "Sin puntas confirmadas"
  : value === 0 ? "Flujo cero" : (value > 0 ? "Cobrás " : "Pagás ") + "$ " + show(Math.abs(value));
const inPair = (pair: BasePair, strike: number) => pair[0] === strike || pair[1] === strike;
const tradeClock = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
type SelectedWheel = number | "today";

function TradeTime({ trade }: { trade?: BasisTrade }) {
  return trade ? <time dateTime={new Date(trade.at).toISOString()}>{tradeClock.format(trade.at)}</time> : <>—</>;
}

function TradeCell({ trade }: { trade?: BasisTrade }) {
  return <td>{show(trade?.price)}{trade && <span className="ct-bases-trade-time"><TradeTime trade={trade} /></span>}</td>;
}

export default function OptionsBases({ active, initial }: { active: boolean; initial?: { underlyingId?: string; expiration?: string } }) {
  const [view, setView] = useState<View>("radar");
  const [kind, setKind] = useState<OptionKind>("call");
  const [bias, setBias] = useState<Bias>("up");
  const [wantedUnderlying, setUnderlying] = useState(initial?.underlyingId ?? "");
  const [wantedExpiry, setExpiry] = useState(initial?.expiration ?? "");
  const [anchor, setAnchor] = useState<number>();
  const [filter, setFilter] = useState<number>();
  const [selection, setSelection] = useState<string>();
  const [comparison, setComparison] = useState<string[]>();
  const [fees, setFees] = useState("0");
  const [source, setSource] = useState<"book" | "close">("close");
  const [pickedDay, setPickedDay] = useState<SelectedWheel>();
  const [featured, setFeatured] = useState<number>();
  const [metric, setMetric] = useState<DailyMetric>("fill");
  const [period, setPeriod] = useState("24");
  const [ratio, setRatio] = useState(1.5), [inverse, setInverse] = useState(1.5);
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
  const expirations = useMemo(() => [...new Set(optionContracts.filter(item => item.underlyingId === underlyingId)
    .map(item => item.expiration))].sort(), [optionContracts, underlyingId]);
  const expiration = expirations.includes(wantedExpiry) ? wantedExpiry : expirations[0] ?? "";
  const listed = useMemo(() => optionContracts.filter(item => item.underlyingId === underlyingId && item.expiration === expiration),
    [optionContracts, underlyingId, expiration]);
  const allBases = useMemo(() => uniqueBases(listed, kind), [listed, kind]);
  const otherKind = kind === "call" ? "put" : "call";
  const otherBases = useMemo(() => uniqueBases(listed, otherKind), [listed, otherKind]);
  const bases = useMemo(() => visibleBases(allBases, anchor), [allBases, anchor]);
  const contractMap = useMemo(() => new Map(bases.map(item => [item.strike, item])), [bases]);
  const otherMap = useMemo(() => new Map(visibleBases(otherBases, anchor).map(item => [item.strike, item])), [otherBases, anchor]);
  const ids = useMemo(() => bases.map(item => item.id), [bases]);
  const contractTerms = useMemo(() => JSON.stringify(bases.map(item => [item.strike, item.factor, item.nominalsPerContract])), [bases]);
  const quoteIds = useMemo(() => view !== "radar" ? ids : [...ids, ...bases.flatMap(item => {
    const other = otherMap.get(item.strike);
    return other ? [other.id] : [];
  })], [bases, ids, otherMap, view]);
  const bookMode = view === "radar" || view === "curve" && source === "book";
  const todayCurve = view === "curve" && source === "close" && pickedDay === "today";
  const liveWheel = view === "history" || todayCurve;
  const liveMode = bookMode || liveWheel;
  const reading = useOptionMarket(active, liveMode ? underlyingId : "", liveMode ? quoteIds : [], false,
    liveMode ? "top" : "catalog", catalogRefresh);
  useEffect(() => {
    if (reading.catalog) setCatalog(reading.catalog);
  }, [reading.catalog]);
  const history = useBasisHistory(underlyingId, expiration, ids, active ? catalog?.contextRevision : undefined, contractTerms);
  useEffect(() => {
    if (!active || !catalog || catalog !== reading.catalog ||
      catalogRefresh !== reading.catalogRefresh || catalogRefresh <= retriedCatalog.current) return;
    retriedCatalog.current = catalogRefresh;
    history.retry();
  }, [active, catalog, catalogRefresh, history.retry, reading.catalog, reading.catalogRefresh]);
  const quotes = reading.issue ? emptyQuotes : reading.data?.instruments ?? emptyQuotes;
  const capturedAt = reading.data?.capturedAt ?? 0;
  const todayTrades = useMemo(() => new Map(liveWheel ? bases.map(base =>
    [base.strike, tradeOnMarketDay(quotes[base.id], todayDay, capturedAt, base)]) : []),
  [bases, liveWheel, quotes, todayDay, capturedAt]);
  const spotQuote = quotes[underlyingId];
  const todaySpot = liveWheel ? tradeOnMarketDay(spotQuote, todayDay, capturedAt) : undefined;
  const closes = useMemo(() => closeMaps(history.data, bases), [history.data, bases]);
  const sessions = useMemo(() => [...new Set([...closes.values()].flatMap(series => [...series.keys()]))].sort((a,b) => a-b), [closes]);
  const displayedSessions = useMemo(() => sessions.slice(period === "24" ? -24 : 0), [period, sessions]);
  const spotCloses = closes.get(underlyingId);
  const lastDay = sessions.at(-1);
  const date = typeof pickedDay === "number" && sessions.includes(pickedDay) ? pickedDay : lastDay;
  const historyDate = pickedDay === "today" ? "today" : date;
  const lastSpotDay = sessions.findLast(day => spotCloses?.has(day));
  const spotClose = lastSpotDay !== undefined ? spotCloses?.get(lastSpotDay) : undefined;
  const spot = reading.data?.instruments[underlyingId]?.last ?? spotClose;
  const filteredStrike = filter !== undefined && contractMap.has(filter) ? filter : undefined;
  const pairs = useMemo(() => pairsOf(bases), [bases]);
  const allowedPairs = view === "radar" && filteredStrike !== undefined ? pairs.filter(item => inPair(item, filteredStrike)) : pairs;
  const middle = Math.max(0, Math.floor(bases.length / 2) - 1);
  const defaultPair = pairs.find(item => item[0] === bases[middle]?.strike && item[1] === bases[middle + 1]?.strike) ?? pairs[0];
  const pair = allowedPairs.find(item => pairKey(item) === selection) ??
    (defaultPair && allowedPairs.includes(defaultPair) ? defaultPair : allowedPairs[0]);
  const watched = useMemo(() => {
    const compared = comparison ?? (defaultPair ? [pairKey(defaultPair), ...pairs.filter(item =>
      item[0] === defaultPair[1]).slice(0, 1).map(pairKey)] : []);
    return compared.flatMap(key => pairs.filter(item => pairKey(item) === key));
  }, [comparison, defaultPair, pairs]);
  const focus = featured !== undefined && contractMap.has(featured) ? featured : pair?.[1] ?? bases[0]?.strike;
  const parsedFees = Number(fees);
  const safeFees = Number.isFinite(parsedFees) ? Math.max(0, parsedFees) : 0;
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
  const book = (item: BasePair) => pairAtBook(kind, bias, item, contractMap, quotes, safeFees,
    sessions.flatMap(day => { const close = closeOf(item, day); return close ? [close.fill] : []; }));
  const radar = view === "radar" ? allowedPairs.map(item => [item, book(item)] as const) : [];
  const radarRows = new Map(radar.map(([item, result]) => [pairKey(item), result]));
  const flagged = radar.filter(([, result]) => (result.edge ?? 0) > 0 || result.preferred)
    .sort(([, a], [, b]) => Math.max(0, b.edge ?? 0) / b.width - Math.max(0, a.edge ?? 0) / a.width ||
      (a.longVertical ? (a.rank ?? 100) - (b.rank ?? 100) : (b.rank ?? 0) - (a.rank ?? 0))).slice(0, 3);
  const togglePair = (item: BasePair) => {
    const key = pairKey(item), keys = watched.map(pairKey);
    setComparison(keys.includes(key) ? keys.filter(value => value !== key) : [...keys, key].slice(0, 3));
  };
  const showHistory = (item: BasePair) => {
    const key = pairKey(item);
    if (!watched.some(value => pairKey(value) === key)) setComparison([...watched.slice(0, 2).map(pairKey), key]);
    setSelection(key); setFilter(undefined); setView("history");
  };
  function resetWindow() {
    setAnchor(undefined); setFilter(undefined); setSelection(undefined); setComparison(undefined);
    setFeatured(undefined); setPickedDay(undefined);
  }
  const shiftWindow = (value: number) => { resetWindow(); setAnchor(value); };
  const pickBase = (value: number) => setFeatured(value);
  const selectPair = (value: string) => setSelection(value);
  const missingSeries = Object.entries(history.data ?? {}).filter(([, item]) => item.issue);
  const catalogIssue = reading.issue && (!catalog || !liveMode || reading.catalogRefresh !== catalogRefresh);
  const canRetry = catalogIssue || history.issue || !!missingSeries.length;
  const status = catalogIssue ? reading.issue : !catalog ? "Leyendo el catálogo de Matriz…"
    : history.issue ?? (history.loading ? "Leyendo cierres de Matriz…"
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

  return <section className="ct-bases" aria-label="Histórico entre bases">
    <div className="ct-bases-toolbar">
      <div className="ct-bases-segment" role="group" aria-label="Vistas entre bases">{views.map(([key, label]) =>
        <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>
          <ToolbarIcon name={key} size={15} />{label}
        </button>)}</div>
      <label>Subyacente <select aria-label="Subyacente de bases" value={underlyingId} onChange={event => {
        setUnderlying(event.target.value); setExpiry(""); resetWindow();
      }}>{underlyings.map(item => <option key={item.id} value={item.id}>{item.symbol}</option>)}</select></label>
      <label>Vence <select aria-label="Vencimiento de bases" value={expiration} onChange={event => { setExpiry(event.target.value); resetWindow(); }}>
        {expirations.map(item => <option key={item} value={item}>{maturityLabel(item)}</option>)}</select></label>
      <div className="ct-bases-segment" role="group" aria-label="Tipo de opción">{(["call", "put"] as const).map(value =>
        <button key={value} type="button" aria-pressed={kind === value} onClick={() => {
          if (kind !== value) { setKind(value); setFilter(undefined); setComparison(undefined); }
        }}>{optionKindLabel(value)}s</button>)}</div>
      {allBases.length > bases.length && <label>Centrar en <select aria-label="Centrar bases" value={anchor ?? ""}
        onChange={event => shiftWindow(Number(event.target.value))}><option value="" disabled>Base…</option>
        {allBases.map(item => <option key={item.id} value={item.strike}>{show(item.strike)}</option>)}</select></label>}
      {view === "radar" && <>
        <div className="ct-bases-segment" role="group" aria-label="Sesgo">{(["up", "down"] as const).map(value =>
          <button key={value} type="button" aria-pressed={bias === value} onClick={() => setBias(value)}>{value === "up" ? "↑ Alcista" : "↓ Bajista"}</button>)}</div>
        <label className="ct-bases-right">Gastos ARS/u <input aria-label="Gastos del vertical" type="number" min="0" step="0.01"
          value={fees} onChange={event => setFees(event.target.value)} /></label>
      </>}
      {view === "curve" && <label className="ct-bases-right">Fuente <select aria-label="Fuente de la curva" value={source}
        onChange={event => setSource(event.target.value === "book" ? "book" : "close")}>
        <option value="close">Cierres de Matriz</option><option value="book">Libro de Matriz</option>
      </select></label>}
      {view === "history" && <label className="ct-bases-right">Métrica <select aria-label="Métrica histórica" value={metric}
        onChange={event => setMetric(event.target.value as DailyMetric)}>{Object.entries(metrics).map(([value, label]) =>
          <option key={value} value={value}>{label}</option>)}</select></label>}
      {(!bookMode && catalog || canRetry) && <button type="button" disabled={history.loading}
        onClick={() => setCatalogRefresh(previous => previous + 1)}>
        <ToolbarIcon name="refresh" size={13} />{canRetry ? "Reintentar cierres" : "Actualizar cierres"}</button>}
    </div>
    {!!status && <div className="ct-bases-status" role="status">{status}</div>}
    {catalog && !underlyings.length && <p className="ct-bases-note">Matriz no ofrece subyacentes en pesos a 24 h con bases comparables.</p>}
    {!!underlyings.length && !bases.length && <p className="ct-bases-note">El vencimiento no tiene bases comparables en pesos a 24 h para este tipo.</p>}
    {!!bases.length && view === "radar" && <div className="ct-bases-layout">
      <section className="ct-bases-card">
        <header><div><h3>Radar {optionKindLabel(kind)} · {bias === "up" ? "Alcista" : "Bajista"}</h3>
          <small>Importes por unidad. En ausencia de puntas se muestra el último cierre común.</small></div>
          {lastSpotDay !== undefined && <span className="ct-bases-pill">Cierre {shortDate(lastSpotDay)} · {show(spotClose)}</span>}
          {filteredStrike !== undefined && <button type="button" onClick={() => setFilter(undefined)}>Quitar filtro {show(filteredStrike)}</button>}
        </header>
        {!!flagged.length && <div className="ct-bases-comparison" aria-label="Pares para revisar">{flagged.map(([item, result]) =>
          <button type="button" key={pairKey(item)} data-signal={(result.edge ?? 0) > 0 ? "edge" : "relative"}
            onClick={() => selectPair(pairKey(item))}>{pairKey(item)} · {cashText(result.cash)} · {(result.edge ?? 0) > 0 ? "Fuera de límite" : "P" + result.rank}</button>)}</div>}
        {bases.length < 2 ? <p className="ct-bases-note">Se necesitan dos bases comparables para el radar.</p> :
          <div className="ct-bases-scroll ct-bases-radar-scroll" tabIndex={0} aria-label="Desplazar radar de pares">
          <table className="ct-bases-matrix" aria-label="Radar de pares" style={{ "--bases-columns": bases.length } as CSSProperties}>
            <colgroup><col className="ct-bases-matrix-axis" /><col span={bases.length} /></colgroup>
            <thead><tr><th scope="col">Baja ↓ / Alta →</th>{bases.map(item => <th key={item.id} scope="col">{show(item.strike)}</th>)}</tr></thead>
            <tbody>{bases.map((low, i) => <tr key={low.id}><th scope="row">{show(low.strike)}</th>{bases.map((high, j) => {
              if (j <= i) return <td key={high.id} aria-hidden="true">{j === i ? "·" : ""}</td>;
              const item = [low.strike, high.strike] as const, key = pairKey(item), result = radarRows.get(key);
              const day = result?.compatible ? sessions.findLast(value => !!closeOf(item, value)) : undefined;
              const close = day !== undefined ? closeOf(item, day) : undefined;
              const active = pair !== undefined && pairKey(pair) === key;
              return <td key={high.id}><button type="button" aria-label={"Par " + key} aria-pressed={active}
                disabled={!result?.compatible}
                data-signal={(result?.edge ?? 0) > 0 ? "edge" : result?.preferred ? "relative" : undefined}
                onClick={() => selectPair(key)}>
                <b>{result?.cash !== undefined ? cashText(result.cash) : close ? "Cierre " + show(close.price) : "—"}</b>
                <small>{result?.cash !== undefined ? percent(result.fill) + (result.rank === undefined ? "" : " · P" + result.rank)
                  : close && day !== undefined ? percent(close.fill) + " · " + shortDate(day) :
                    result?.compatible ? "Sin cierre común" : comparablePair(low, high) ? "Fuera del filtro" : "Factor o lote distinto"}</small>
              </button></td>;
            })}</tr>)}</tbody>
          </table></div>}
        <footer><span>Ámbar: compra hasta P20 o venta desde P80. Rojo: puntas fuera del rango teórico después de gastos.</span></footer>
      </section>
      {pair && <BookDetails item={pair} result={book(pair)} other={otherMap.has(pair[0]) && otherMap.has(pair[1])
        ? pairAtBook(otherKind, bias, pair, otherMap, quotes, safeFees, []) : undefined} contracts={contractMap} quotes={quotes}
        close={getClose} day={lastDay} fees={safeFees}
        onCurve={strike => { setFeatured(strike); setView("curve"); }}
        onHistory={() => showHistory(pair)} onOther={() => {
          setKind(otherKind); setSelection(pairKey(pair)); setComparison(undefined);
        }}
        common={sessions.filter(day => !!closeOf(pair, day)).length} />}
    </div>}
    {!!bases.length && view === "history" && <div className="ct-bases-layout ct-bases-history-layout">
      <section className="ct-bases-card">
        <header><div><h3>Comparación por rueda</h3><small>{kind === "call" ? "Bull Call" : "Bear Put"} de referencia · cierre de Matriz</small></div>
          <label>Período <select aria-label="Período de bases" value={period} onChange={event => setPeriod(event.target.value)}>
            <option value="24">24 ruedas</option><option value="all">Todas</option>
          </select></label>
          <select aria-label="Agregar par comparado" value="" disabled={!pairs.length || watched.length >= 3} onChange={event => {
            const item = pairs.find(value => pairKey(value) === event.target.value); if (item) togglePair(item);
          }}><option value="">Agregar par…</option>{pairs.filter(item => !watched.some(value => pairKey(item) === pairKey(value)))
            .map(item => <option key={pairKey(item)} value={pairKey(item)}>{pairKey(item)}</option>)}</select>
        </header>
        <div className="ct-bases-comparison">{watched.map((item, index) =>
          <button type="button" data-series={index} aria-current={item === pair} key={pairKey(item)} onClick={() => togglePair(item)}
            aria-label={"Quitar " + pairKey(item)}>{pairKey(item)} · {closedCounts[index]} ×</button>)}</div>
        <HistoryPlot active={active} metric={metric} sessions={displayedSessions} date={historyDate} watched={watched}
          selectedSeries={watched.indexOf(pair)} closeOf={closeOf} todayOf={todayOf} trades={todayTrades} onDay={setHistoryDay} />
      </section>
      <section className="ct-bases-card">
        <header><h3>Precios por rueda</h3>
          <label>Par <select aria-label="Par de la tabla" value={pair ? pairKey(pair) : ""} disabled={!pair} onChange={event => selectPair(event.target.value)}>
            {pairs.map(item => <option key={pairKey(item)} value={pairKey(item)}>{pairKey(item)}</option>)}</select></label>
          <label>n +1:−n <select aria-label="Proporción directa" value={ratio} onChange={event => setRatio(Number(event.target.value))}>
            {proportions.map(value => <option key={value} value={value}>{show(value)}</option>)}</select></label>
          <label>n −1:+n <select aria-label="Proporción inversa" value={inverse} onChange={event => setInverse(Number(event.target.value))}>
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
    {!!bases.length && view === "curve" && focus !== undefined && <CurveView {...{
      active, kind, bases, focus, source, sessions, date: todayCurve ? "today" : date,
      spot: todayCurve ? todaySpot?.price : source === "close" && date !== undefined ? spotCloses?.get(date) : spot,
      getClose, quotes, pickBase, setPickedDay, trades: todayTrades,
      onPairs: () => { setFilter(focus); setView("radar"); },
    }} />}
    <details className="ct-bases-guide"><summary>Fuentes y criterios</summary>
      <p>Matriz en pesos a 24 h, bases vigentes. Hasta 60 días calendario de cierres con volumen operado.
        Los percentiles se calculan con cierres comunes de ruedas cerradas. Hoy compara operaciones que pueden tener horarios distintos.</p>
      <p>Las puntas provienen del primer nivel confirmado del libro. Los resultados suponen un vertical 1:1, gastos de apertura ingresados por unidad
        y liquidación al vencimiento. El límite y el tamaño son indicativos según la lectura, sujetos a vigencia, ejecución por separado y asignación.</p>
    </details>
  </section>;
}

function BookDetails({ item, result, other, contracts, quotes, close, day, fees, onCurve, onHistory, onOther, common }: {
  item: BasePair; result: ReturnType<typeof pairAtBook>; other?: ReturnType<typeof pairAtBook>;
  contracts: ReadonlyMap<number, Contract>; quotes: Parameters<typeof pairAtBook>[4];
  close(strike: number, day?: number): number | undefined; day?: number; fees: number;
  onCurve(strike: number): void; onHistory(): void; onOther(): void; common: number;
}) {
  return <aside className="ct-bases-card ct-bases-detail">
    <header><div><h3>{result.name} {pairKey(item)}</h3>
      <small>{result.longVertical ? "Comprar" : "Vender"} el vertical · {show(result.width)} de ancho</small></div></header>
    <div className="ct-bases-ticket">
      <strong data-signal={(result.edge ?? 0) > 0 ? "edge" : undefined}>{cashText(result.cash)}</strong>
      {result.size !== undefined && <small> · {show(result.size,0)} disponibles en el libro</small>}
      <div><span>Compra {result.buy?.symbol} · ASK <b>{show(result.ask?.price)}</b></span>
        <span>Venta {result.sell?.symbol} · BID <b>{show(result.bid?.price)}</b></span></div>
    </div>
    <dl className="ct-bases-metrics" aria-label="Resultados al vencimiento">
      <div><dt>Peor al vencer</dt><dd>{signed(result.worst)}</dd></div>
      <div><dt>Mejor al vencer</dt><dd>{signed(result.best)}</dd></div>
      <div><dt>Equilibrio</dt><dd>{show(result.equilibrium)}</dd></div>
    </dl>
    <div className="ct-bases-scroll"><table aria-label="Detalle de puntas">
      <thead><tr><th scope="col">Base</th><th scope="col">BID · cant.</th><th scope="col">ASK · cant.</th><th scope="col">Cierre</th></tr></thead>
      <tbody>{item.map(strike => {
        const contract = contracts.get(strike);
        const quote = quotes[contract?.id ?? ""];
        const level = (side: "bid" | "ask") => {
          const entry = confirmedLevel(contract, quote, side);
          return entry ? show(entry.price) + " · " + show(entry.size,0) : "—";
        };
        return <tr key={strike}><th scope="row">{show(strike)}</th><td>{level("bid")}</td><td>{level("ask")}</td><td>{show(close(strike, day))}</td></tr>;
      })}</tbody>
    </table></div>
    <p className="ct-bases-note">Gastos: {show(fees)} ARS/u · {common} cierres comunes{result.rank !== undefined && " · P" + result.rank}</p>
    {(result.edge ?? 0) > 0 && <p className="ct-bases-note" data-signal="edge">Fuera del rango teórico por {show(result.edge)} ARS/u a puntas observadas.</p>}
    {other?.compatible && <div className="ct-bases-alternative"><span>Mismo sesgo · <b>{other.name}</b> · {cashText(other.cash)}
      {other.worst !== undefined && " · peor " + signed(other.worst) + ", mejor " + signed(other.best)}</span>
      <button type="button" onClick={onOther}>Ver {other.name}</button></div>}
    <footer><button type="button" onClick={() => onCurve(result.sell?.strike ?? item[1])}><ToolbarIcon name="curve" size={14} />Curva</button>
      <button type="button" onClick={onHistory}><ToolbarIcon name="history" size={14} />Ver histórico del par</button></footer>
  </aside>;
}

function HistoryPlot({ active, metric, sessions, date, watched, selectedSeries, closeOf, todayOf, trades, onDay }: {
  active: boolean; metric: DailyMetric; sessions: number[]; date?: SelectedWheel; watched: BasePair[]; selectedSeries: number;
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
  return <BasesPlot key={plottedDaysKey} active={active} label="Evolución de los pares por rueda" series={series} config={{
    focus: focus >= 0 ? focus : undefined, selectedSeries,
    formatX: index => index === todayIndex ? "Hoy" : sessions[index] === undefined ? "" : shortDate(sessions[index]),
    formatY: metric === "fill" ? percent : value => show(value), onSelect: index => onDay(index === todayIndex ? "today" : sessions[index]),
  }} />;
}

function CurveView({ active, kind, bases, focus, source, sessions, date, spot, getClose, quotes, trades, pickBase, setPickedDay, onPairs }: {
  active: boolean; kind: OptionKind; bases: readonly Contract[]; focus: number; source: "book" | "close"; sessions: number[]; date?: SelectedWheel;
  spot?: number; getClose(strike: number, day?: number): number | undefined; quotes: Parameters<typeof pairAtBook>[4];
  trades: ReadonlyMap<number, BasisTrade | undefined>; pickBase(strike: number): void; setPickedDay(day: SelectedWheel): void; onPairs(): void;
}) {
  const index = bases.findIndex(item => item.strike === focus), current = bases[index];
  const today = source === "close" && date === "today";
  const valueOf = (item: Contract) => source === "book" ? indicativeMid(item, quotes[item.id])
    : date === "today" ? trades.get(item.strike)?.price : getClose(item.strike, date);
  const currentPoint = localPremium(bases, focus, valueOf);
  const rows = bases.map(item => ({ item, ...localPremium(bases, item.strike, valueOf) }));
  const relation = positive(spot) ? focus === spot ? "ATM" : (kind === "call" ? focus < spot : focus > spot) ? "ITM" : "OTM" : undefined;
  const distance = positive(spot) ? (focus/spot - 1)*100 : undefined;
  const confirmed = (item: Contract | undefined, side: "ask" | "bid") => confirmedLevel(item, item && quotes[item.id], side)?.price;
  const askLeft = confirmed(currentPoint.left, "ask"), askRight = confirmed(currentPoint.right, "ask"), bid = confirmed(current, "bid");
  const atBook = currentPoint.weight !== undefined && askLeft !== undefined && askRight !== undefined && bid !== undefined
    ? bid - ((1 - currentPoint.weight) * askLeft + currentPoint.weight * askRight) : undefined;
  const reference = currentPoint.reference !== undefined && currentPoint.left && currentPoint.right
    ? [currentPoint.left, currentPoint.right].map(item => ({ x: item.strike, y: valueOf(item) })) : [];
  const points = bases.map(item => {
    const trade = today ? trades.get(item.strike) : undefined;
    return { x: item.strike, y: valueOf(item), label: item.symbol + (trade ? " · " + tradeClock.format(trade.at) : ""),
      bid: source === "book" ? confirmed(item, "bid") : undefined, ask: source === "book" ? confirmed(item, "ask") : undefined };
  });
  return <div className="ct-bases-layout">
    <section className="ct-bases-card">
      <header><div><h3>Curva de primas · {optionKindLabel(kind)}s</h3><small>La línea discontinua une las bases vecinas de la muestra.</small></div>
        {source === "close" && <label>Rueda <select aria-label="Rueda de la curva" value={date ?? ""}
          onChange={event => setPickedDay(event.target.value === "today" ? "today" : Number(event.target.value))}>
          {date === undefined && <option value="" disabled>Elegí una rueda</option>}
          <option value="today">Hoy · últimas operaciones</option>{sessions.slice().reverse().map(day =>
            <option key={day} value={day}>{shortDate(day)}</option>)}</select></label>}
      </header>
      <div className="ct-bases-focus-strip">
        <div className="ct-bases-segment" role="group" aria-label="Base activa">
          {bases.map(item => <button type="button" key={item.id} aria-pressed={item.strike === focus}
            onClick={() => pickBase(item.strike)}>{show(item.strike)}</button>)}
        </div>
        <div className="ct-bases-active-base"><strong>{current.symbol} · {show(focus)}</strong>
          {relation !== undefined && <span>{relation} · {percent(Math.abs(distance ?? 0))} {distance === 0 ? "del subyacente" :
            (distance ?? 0) > 0 ? "sobre el subyacente" : "bajo el subyacente"}</span>}</div>
      </div>
      <BasesPlot active={active} label="Primas por strike con base activa" series={[points]} config={{ focus, spot, reference, minZero: true,
        formatX: value => show(value, 0), formatY: value => show(value), onSelect: pickBase }} />
    </section>
    <aside className="ct-bases-card ct-bases-detail">
      <header><div><h3>Base {show(focus)}</h3><small>{current.symbol}</small></div>
        <button type="button" onClick={onPairs}>Ver pares con {show(focus)}</button></header>
      <dl className="ct-bases-metrics">
        <div><dt>Prima</dt><dd>{show(currentPoint.value)}</dd></div><div><dt>Ref. vecinas</dt><dd>{show(currentPoint.reference)}</dd></div>
        <div><dt>Desvío</dt><dd>{signed(currentPoint.deviation)}</dd></div>
      </dl>
      {source === "book" && <p className="ct-bases-note">BID de la base frente a ASK de vecinas: {signed(atBook)} ARS/u.</p>}
      <div className="ct-bases-scroll"><table aria-label="Desvíos por base"><thead><tr>
        <th scope="col">Base</th><th scope="col">Prima</th>{today && <th scope="col">Hora</th>}<th scope="col">Ref.</th><th scope="col">Desvío</th>
      </tr></thead><tbody>{rows.map(({ item, value, reference: near, deviation }) =>
        <tr key={item.id} data-focus={item.strike === focus}><th scope="row"><button type="button" aria-pressed={item.strike === focus}
          onClick={() => pickBase(item.strike)}>{show(item.strike)}</button></th><td>{show(value)}</td>
          {today && <td><TradeTime trade={trades.get(item.strike)} /></td>}<td>{show(near)}</td><td>{signed(deviation)}</td></tr>)}</tbody></table></div>
      <footer>La distancia entre strikes y la curvatura influyen en el desvío.</footer>
    </aside>
  </div>;
}
