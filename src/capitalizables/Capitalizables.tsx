import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import ToolbarIcon from "../ToolbarIcon";
import { installToolStyles } from "../toolStyles";
import { cocosMatrizOrigin } from "../matrizHost";
import BondCurve from "./BondCurve";
import { possibleSettlementDay, settlementDate, type HistoricalSession } from "./calendar";
import Configuration, { formatDate } from "./Configuration";
import CurveCardHeading from "./CurveCardHeading";
import CurveChart from "./CurveChart";
import CurveComparison from "./CurveComparison";
import { enterManualSettlement, useCurveViewPreferences, type CurveViewProps } from "./curveViewPreferences";
import DollarFuturesCurve from "./DollarFuturesCurve";
import { useCapitalizableMarket } from "./market";
import { currentTrade, evaluate, evaluateAverage, type Evaluation, type Point, type Preference } from "./model";
import { useCapitalizablesPreferences } from "./preferences";
import styles from "./Capitalizables.css?inline";

installToolStyles(styles);
const CerCurve = lazy(() => import("./CerCurve"));
const InflationCurve = lazy(() => import("./InflationCurve"));
const noPreferences: Preference[] = [];
const noSessions: HistoricalSession[] = [];
const numbers = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const basisPoints = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2, signDisplay: "exceptZero" });
const time = new Intl.DateTimeFormat("es-AR", { timeStyle: "medium", timeZone: "America/Argentina/Buenos_Aires" });

function percentage(value?: number) { return value === undefined ? "—" : `${numbers.format(value)} %`; }

function readings(value: Evaluation, priceName: string, average = false) {
  return <dl>
    <div><dt>{priceName}</dt><dd>{value.price === undefined ? value.rawPrice === undefined ? "—" : `${numbers.format(value.rawPrice)} (unidad sin confirmar)`
      : `${numbers.format(value.price)} ARS por VN 100`}</dd></div>
    <div><dt>{average ? "Días medios al vencimiento" : "Días corridos"}</dt><dd>{value.days === undefined ? "—" : average ? numbers.format(value.days) : value.days}</dd></div>
    {!average && <div><dt>Hora en Buenos Aires</dt><dd>{value.at === undefined ? "—" : time.format(value.at)}</dd></div>}
  </dl>;
}

export default function Capitalizables() {
  const { settings, update, setHidden, setManualFixing, issue } = useCurveViewPreferences();
  if (!settings) return <p role="status">Cargando ajustes de las curvas…</p>;
  const { section } = settings;
  return <div className="ct-curve" data-family={section}>
    <nav className="ct-curve-families" aria-label="Familia de instrumentos">
      <button type="button" className="ct-tool-icon-button" aria-pressed={section === "capitalizables"} onClick={() => update("section", "capitalizables")}>
        <ToolbarIcon name="curve" />Letras y capitalizables
      </button>
      <button type="button" className="ct-tool-icon-button" aria-pressed={section === "cer"} onClick={() => update("section", "cer")}>
        <ToolbarIcon name="curve" />Bonos CER
      </button>
      <button type="button" className="ct-tool-icon-button" aria-pressed={section === "inflation"} onClick={() => update("section", "inflation")}>
        <ToolbarIcon name="curve" />Inflación implícita
      </button>
      <button type="button" className="ct-tool-icon-button" aria-pressed={section === "bonds"} onClick={() => update("section", "bonds")}>
        <ToolbarIcon name="banknote" />Bonos USD
      </button>
      <button type="button" className="ct-tool-icon-button" aria-pressed={section === "futures"} onClick={() => update("section", "futures")}>
        <ToolbarIcon name="exchange" />Futuros de dólar
      </button>
    </nav>
    {issue && <p role="alert">{issue}</p>}
    <div className="ct-curve-letters" hidden={section !== "capitalizables"}>
      <CapitalizableCurve active={section === "capitalizables"} settings={settings} update={update} />
    </div>
    {section === "bonds" && <BondCurve settings={settings} update={update} setHidden={setHidden} />}
    {section === "cer" && <Suspense fallback={<p role="status">Cargando Bonos CER…</p>}><CerCurve settings={settings}
      update={update} setHidden={setHidden} setManualFixing={setManualFixing} /></Suspense>}
    {section === "inflation" && (location.origin === cocosMatrizOrigin
      ? <Suspense fallback={<p role="status">Cargando inflación implícita…</p>}><InflationCurve /></Suspense>
      : <section className="ct-curve-card ct-inflation-notice" aria-label="Inflación implícita">
        <ToolbarIcon name="alert" />
        <div>
          <h2>Disponible para usuarios de Cocos Pro</h2>
          <p>Abrí Matriz desde Cocos Pro para consultar la inflación implícita.</p>
        </div>
      </section>)}
    {section === "futures" && <DollarFuturesCurve />}
  </div>;
}

function CapitalizableCurve({ active: marketActive, settings, update }: Pick<CurveViewProps, "settings" | "update"> & { active: boolean }) {
  const { items, issue: storageIssue } = useCapitalizablesPreferences();
  const preferences = items ?? noPreferences;
  const { lettersAverageStart, lettersHistoricalDay, lettersMode: mode, lettersComparing: comparing, lettersSelected: selected } = settings;
  const { manualSettlement } = settings;
  const average = mode === "average";
  const [configuring, setConfiguring] = useState(false);
  const [focusAfterNavigation, setFocusAfterNavigation] = useState(false);
  const configureButton = useRef<HTMLButtonElement>(null);
  const day = (average ? lettersAverageStart : lettersHistoricalDay) || undefined;
  const view = useCapitalizableMarket(preferences, day, mode, comparing, marketActive);
  const calendarSettlement = settlementDate(view.session);
  const entered = manualSettlement.session === view.session ? manualSettlement.settlement : "";
  const currentSettlement = calendarSettlement ?? (entered > view.session && possibleSettlementDay(entered) ? entered : undefined);
  const historicalSessions = view.period?.sessions ?? noSessions;
  const comparisonSettlement = historicalSessions[0]?.settlement;
  const days = view.period?.days;
  const averageName = days === undefined ? "Promedio" : `Promedio ${days} ${days === 1 ? "día" : "días"}`;
  const comparisonName = average ? averageName : "Histórica";
  const historicalByTicker = useMemo(() => new Map(comparing ? preferences.map(preference => {
    const instrument = view.catalog.get(preference.ticker);
    const entry = view.history?.[preference.ticker];
    const result = average ? evaluateAverage(preference, instrument, entry, historicalSessions)
      : { ...evaluate(preference, instrument, { value: entry?.points[0]?.value, issue: entry?.issue }, comparisonSettlement), samples: undefined };
    return [preference.ticker, result] as const;
  }) : []), [average, comparing, comparisonSettlement, historicalSessions, preferences, view.catalog, view.history]);

  useEffect(() => {
    if (focusAfterNavigation) {
      configureButton.current?.focus();
      setFocusAfterNavigation(false);
    }
  }, [focusAfterNavigation]);

  const rows = preferences.map(preference => {
    const { ticker } = preference, instrument = view.catalog.get(ticker);
    const trade = view.quotes?.[ticker];
    const actual = evaluate(preference, instrument, currentTrade(trade, view.session, view.now), currentSettlement);
    return { ticker, actual, historical: historicalByTicker.get(ticker) };
  }).sort((a, b) => (a.actual.maturity ?? "9999").localeCompare(b.actual.maturity ?? "9999") || a.ticker.localeCompare(b.ticker));
  const points = (column: "actual" | "historical"): Point[] => rows.flatMap(row => {
    const value = row[column];
    return value?.tem === undefined || value.days === undefined ? [] : [{ ticker: row.ticker, tem: value.tem, days: value.days }];
  });
  const actual = points("actual"), historical = points("historical");
  const loadingPrices = view.loadingQuotes;
  const active = rows.find(row => row.ticker === selected) ?? rows[0];
  const invalidDate = comparing && view.comparison && !view.period;
  const paired = rows.filter(row => row.actual.tem !== undefined && row.historical?.tem !== undefined).length;

  function selectPoint(ticker: string) {
    update("lettersSelected", ticker);
    document.querySelector(`.ct-curve-table [data-ticker="${ticker}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }

  return <>
    {storageIssue && <p role="alert">{storageIssue}</p>}
    {configuring ? <Configuration catalog={view.catalog} items={preferences}
      onBack={() => { setConfiguring(false); setFocusAfterNavigation(true); }} /> : <>
      <div className="ct-curve-controls ct-curve-toolbar">
        <p>Rueda <strong>{formatDate(view.session)}</strong> · Liquida <strong>{formatDate(currentSettlement)}</strong></p>
        {marketActive && !calendarSettlement && <label>Liquidación 24 h según Matriz
          <input type="date" value={entered}
            onChange={event => update("manualSettlement", enterManualSettlement(view.session, event.currentTarget.value))} />
        </label>}
        <CurveComparison comparing={comparing} mode={mode} day={view.comparison} limit={view.comparisonLimit}
          until={view.period?.end} sessions={historicalSessions.length} settlement={comparisonSettlement}
          onCompare={value => update("lettersComparing", value)} onMode={value => update("lettersMode", value)}
          onDay={value => update(average ? "lettersAverageStart" : "lettersHistoricalDay", value ?? "")}
          onRefresh={view.canRefreshHistory ? view.refreshHistory : undefined} loading={view.loadingHistory} />
        <div className="ct-curve-actions">
          <button ref={configureButton} type="button" className="ct-tool-icon-button" disabled={!items} onClick={() => setConfiguring(true)}>
            <ToolbarIcon name="settings" />Configurar instrumentos
          </button>
        </div>
      </div>
      {view.loading && !rows.length && <p role="status">Esperando el catálogo de Matriz…</p>}
      {view.issue && <p role="status">{view.issue}</p>}
      {!currentSettlement && <p role="status">El calendario BYMA disponible no confirma la liquidación de esta rueda. Ingresá la fecha informada por Matriz para calcular la TEM.</p>}
      {invalidDate && <p role="status">{average ? "Elegí un período anterior cubierto por el calendario BYMA." : "Elegí una rueda anterior con liquidación T+1 confirmada en el calendario BYMA."}</p>}
      {comparing && average && !view.comparison && <p role="status">Sin ruedas con liquidación confirmada en los últimos 14 días. Elegí un período cubierto por el calendario BYMA.</p>}
      {view.loadingHistory && <p role="status">{average ? "Consultando cierres para el promedio…" : "Consultando cierres de la rueda histórica…"}</p>}
      {view.historicalIssue && <p role="status">{view.historicalIssue}</p>}
      {items && !rows.length && <p className="ct-curve-empty">Incluí instrumentos para calcular su TEM.</p>}
      {!!rows.length && <>
        <p className="ct-curve-coverage">Cobertura TEM · Actual {actual.length}/{rows.length}{comparing && <> · {average ? "Promedio" : "Histórica"} {historical.length}/{rows.length} · Comparables {paired}/{rows.length}</>}</p>
        <div className="ct-curve-grid">
          <section className="ct-curve-card ct-letters-chart" aria-label="Curva de rendimientos">
            {marketActive && <CurveCardHeading title="TEM bruta (%)">
              Letras y bonos capitalizables en pesos · Liquidación T+1 · Último operado
            </CurveCardHeading>}
            {loadingPrices && <p className="ct-curve-loading" role="status">
              <span aria-hidden="true" />Buscando precios actuales en Matriz…
            </p>}
            {(!loadingPrices || actual.length > 0 || historical.length > 0) && <CurveChart current={actual} historical={historical}
              comparisonName={comparing ? comparisonName : undefined} selected={active.ticker} onSelect={selectPoint} />}
          </section>
          <section className="ct-curve-card" aria-label="Tabla de rendimientos">
            <h3>Comparación por especie</h3>
            <div className="ct-curve-table">
              <table>
                <thead><tr><th scope="col">Ticker</th><th scope="col">TEM bruta (%)</th>{comparing && <><th scope="col">{average ? "TEM media" : "TEM histórica"}</th><th scope="col">Δ pb</th></>}</tr></thead>
                <tbody>{rows.map(row => {
                  const delta = row.actual.tem !== undefined && row.historical?.tem !== undefined
                    ? (row.actual.tem - row.historical.tem) * 100 : undefined;
                  return <tr key={row.ticker} data-ticker={row.ticker} data-selected={row.ticker === active.ticker} onClick={() => update("lettersSelected", row.ticker)}>
                    <th scope="row"><button type="button" aria-pressed={row.ticker === active.ticker}>{row.ticker}</button></th>
                    <td title={row.actual.issues.join(" · ") || undefined}>{percentage(row.actual.tem)}</td>
                    {row.historical && <>
                      <td title={row.historical.issues.join(" · ") || undefined}>
                        {percentage(row.historical.tem)}
                        {average && view.period && !view.loadingHistory && <small className="ct-curve-samples">{row.historical.samples}/{historicalSessions.length} ruedas</small>}
                      </td>
                      <td>{delta === undefined || !Number.isFinite(delta) ? "—" : basisPoints.format(delta)}</td>
                    </>}
                  </tr>;
                })}</tbody>
              </table>
            </div>
          </section>
        </div>
        <section className="ct-curve-card ct-curve-detail" aria-label="Detalle de la especie">
          <h3>{active.ticker} <small>Vencimiento {formatDate(active.actual.maturity)}</small></h3>
          <div>
            <section aria-label="Detalle actual">
              <h4>Actual</h4>{readings(active.actual, "Último operado")}
              {active.actual.issues.length > 0 && <p>{active.actual.issues.join(" · ")}</p>}
            </section>
            {active.historical && <section aria-label={average ? "Detalle del promedio" : "Detalle histórico"}>
              <h4>{comparisonName}</h4>{readings(active.historical, average ? "Cierre medio de Matriz" : "Cierre diario Matriz", average)}
              {average && view.period && !view.loadingHistory && <p>{active.historical.samples} de {historicalSessions.length} ruedas con TEM válida.</p>}
              {active.historical.issues.length > 0 && <p>{active.historical.issues.join(" · ")}</p>}
            </section>}
          </div>
        </section>
      </>}
    </>}
  </>;
}
