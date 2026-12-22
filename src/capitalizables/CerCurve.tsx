import { useEffect, useMemo, useState } from "react";
import { cerApi, officialDollarEnabled, type A3500Request, type A3500Status, type CerReading, type CerRequest } from "../bcraA3500";
import ToolbarIcon from "../ToolbarIcon";
import { useBondMarket } from "./bondMarket";
import { quoteKey, type BondSpecies } from "./bonds";
import { comparisonDates, marketDay, possibleSettlementDay, settlementDate, validDate, type ComparisonMode } from "./calendar";
import { cerBonds, cerFixing, cerGroups, evaluateCerBond, type CerGroup } from "./cerBonds";
import { summarizeCerHistory, useCerHistory } from "./cerHistory";
import { formatDate } from "./Configuration";
import { YieldChart } from "./CurveChart";
import CurveComparison from "./CurveComparison";
import { positive } from "./model";

const species: BondSpecies[] = cerBonds.map(({ ticker }) => ({ ticker, currency: "ARS" }));
const money = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const index = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 4, maximumFractionDigits: 4 });
const basisPoints = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2, signDisplay: "exceptZero" });
const clock = new Intl.DateTimeFormat("es-AR", { timeStyle: "medium", timeZone: "America/Argentina/Buenos_Aires" });
const amount = (value?: number, suffix = "") => value === undefined ? "—" : money.format(value) + suffix;

function useCer(date: string | undefined, active: boolean) {
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<{ date: string; version: number; reading: CerReading }>();
  useEffect(() => {
    if (!active || !chrome.storage?.onChanged) return;
    const listener: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area === "local" && officialDollarEnabled in changes) setVersion(value => value + 1);
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, [active]);
  useEffect(() => {
    if (!active || !date) return;
    let current = true;
    void chrome.runtime.sendMessage<CerRequest, CerReading>({ type: "cer:sync", date, retry: version > 0 }).then(
      reading => { if (current) setResult({ date, version, reading: reading ?? "unavailable" }); },
      () => { if (current) setResult({ date, version, reading: "unavailable" }); },
    );
    return () => { current = false; };
  }, [active, date, version]);
  return {
    reading: active && result?.date === date && result?.version === version ? result.reading : undefined,
    refresh: () => setVersion(value => value + 1),
    version,
  };
}

function indexLink(date: string) {
  return `${cerApi}?desde=${date}&hasta=${date}`;
}

export default function CerCurve() {
  const [selected, setSelected] = useState(cerBonds[0].ticker);
  const [groups, setGroups] = useState<CerGroup[]>(() => cerGroups.map(group => group.id));
  const visibleBonds = useMemo(() => cerBonds.filter(bond => groups.includes(bond.group)), [groups]);
  const [manual, setManual] = useState({ session: "", settlement: "", fixing: "" });
  const [optionsIssue, setOptionsIssue] = useState(false);
  const [comparing, setComparing] = useState(true);
  const [mode, setMode] = useState<ComparisonMode>("average");
  const [averageStart, setAverageStart] = useState<string>();
  const [historicalDay, setHistoricalDay] = useState<string>();
  const { snapshot, supported, visible, reader } = useBondMarket(species, undefined, visibleBonds.length > 0, true);
  const now = snapshot?.at ?? Date.now();
  const today = marketDay(now);
  const average = mode === "average";
  const comparison = useMemo(() => comparisonDates(today, mode, average ? averageStart : historicalDay, { requireSettlement: true }),
    [today, mode, average, averageStart, historicalDay]);
  const period = comparing ? comparison.period : undefined;
  const session = comparison.session ?? today;
  const estimated = settlementDate(session);
  const entered = manual.session === session ? manual.settlement : "";
  const settlement = estimated ?? (entered > session && possibleSettlementDay(entered) ? entered : undefined);
  const automaticFixing = settlement && cerFixing(settlement);
  const enteredFixing = manual.session === session ? manual.fixing : "";
  const fixing = automaticFixing ?? (settlement && validDate(enteredFixing) && enteredFixing < session ? enteredFixing : undefined);
  const { reading, refresh, version } = useCer(fixing, supported && visible && visibleBonds.length > 0);
  const history = useCerHistory(reader, snapshot?.contextId, snapshot?.cerCatalog, period, version);
  const historyLoading = history.loadingCloses || history.loadingIndices;
  const historicalSession = average ? undefined : history.sessions[0];
  const historyFixing = historicalSession?.fixing;
  const historyCer = historyFixing ? history.rates[historyFixing] : undefined;
  const historical = useMemo(() => new Map(period && history.series ? visibleBonds.map(bond =>
    [bond.ticker, summarizeCerHistory(bond, history.series?.[bond.ticker], history.sessions, history.rates)]) : []),
    [period, history.series, history.sessions, history.rates, visibleBonds]);
  const historicalPoints = useMemo(() => visibleBonds.flatMap(({ ticker, group }) => {
    const row = historical.get(ticker);
    return row?.tir === undefined || row.duration === undefined ? [] : [{ ticker, x: row.duration, y: row.tir, bondSeries: group }];
  }), [historical, visibleBonds]);
  const comparisonName = average ? (period ? `Promedio ${period.days} días` : "Promedio") : "Histórica";
  const cer = positive(reading) ? reading : undefined;
  const rows = useMemo(() => visibleBonds.map(bond => evaluateCerBond(bond,
    snapshot?.quotes[quoteKey(bond.ticker, "ARS")], session, now, settlement, cer)), [snapshot, session, now, settlement, cer, visibleBonds]);
  const detail = rows.find(row => row.bond.ticker === selected) ?? rows[0];
  const comparisonDetail = detail && historical.get(detail.bond.ticker);
  const points = rows.flatMap(row => row.tir === undefined || row.duration === undefined ? []
    : [{ ticker: row.bond.ticker, x: row.duration, y: row.tir, bondSeries: row.bond.group }]);
  const loadingMarket = supported && !!rows.length && (!snapshot || (!snapshot.issue && snapshot.attempt < 3 &&
    rows.some(row => !row.at && !snapshot.quotes[quoteKey(row.bond.ticker, "ARS")]?.issue)));
  const marketIssue = supported ? snapshot?.issue : "Abrí Curva y tabla dentro de Matriz para ver cotizaciones.";
  const comparable = points.filter(point => historical.get(point.ticker)?.tir !== undefined).length;

  function openOptions() {
    setOptionsIssue(false);
    void chrome.runtime.sendMessage<A3500Request, A3500Status>({ type: "a3500:options" }).then(
      status => setOptionsIssue(status !== "ready"), () => setOptionsIssue(true),
    );
  }

  return <div className="ct-bond-curve">
    <div className="ct-curve-heading">
      <div><h2>Bonos CER</h2><p className="ct-curve-muted">TIR real anual · 30/360 · BYMA 24 h · Último operado</p></div>
      {(reading === "permission" || history.indexIssue === "permission") && <button type="button" className="ct-tool-icon-button" onClick={openOptions}>
        <ToolbarIcon name="settings" />Configurar acceso al BCRA
      </button>}
      {(reading === "missing" || reading === "unavailable") && <button type="button" className="ct-tool-icon-button" onClick={refresh}>
        <ToolbarIcon name="refresh" />Reintentar CER
      </button>}
    </div>
    <div className="ct-bond-controls ct-cer-groups">
      <div role="group" aria-label="Familias CER" className="ct-bond-types">
        {cerGroups.map(group => <button key={group.id} type="button" className="ct-tool-icon-button"
          title={group.label} aria-label={group.label} aria-pressed={groups.includes(group.id)}
          onClick={() => setGroups(current => current.includes(group.id) ? current.filter(id => id !== group.id) : [...current, group.id])}>
          <ToolbarIcon name={group.icon} />
          <span className="ct-bond-type-label">{group.label}</span><span className="ct-bond-type-compact">{group.compact}</span>
        </button>)}
      </div>
    </div>
    <div className="ct-curve-controls ct-bond-controls">
      <p>Rueda <strong>{formatDate(session)}</strong> · Liquida <strong>{formatDate(settlement)}</strong></p>
      {!estimated && supported && <label>Liquidación 24 h según Matriz
        <input type="date" value={entered} onChange={event => setManual({ session, settlement: event.currentTarget.value, fixing: "" })} />
      </label>}
      {settlement && !automaticFixing && supported && <label>Fecha CER (10 hábiles previos)
        <input type="date" value={enteredFixing} onChange={event => setManual({ session, settlement, fixing: event.currentTarget.value })} />
      </label>}
      {fixing && <p><a href={indexLink(fixing)} target="_blank" rel="noreferrer">CER BCRA {formatDate(fixing)}</a>
        {cer === undefined ? " · —" : ` · ${index.format(cer)}`}</p>}
      <CurveComparison comparing={comparing} mode={mode} day={comparison.comparison} limit={comparison.comparisonLimit}
        until={period?.end} sessions={history.sessions.length} settlement={historicalSession?.settlement}
        onCompare={setComparing} onMode={setMode} onDay={average ? setAverageStart : setHistoricalDay}
        onRefresh={history.refresh} loading={historyLoading} />
    </div>
    <p className="ct-curve-coverage"><span aria-label="Cobertura TIR real">{points.length}/{rows.length} con TIR</span>
      {comparing && <> · {average ? "Promedio" : "Histórica"} {historicalPoints.length}/{rows.length} · Comparables {comparable}/{rows.length}</>}
    </p>
    {marketIssue && <p role="status">{marketIssue}</p>}
    {loadingMarket && <p className="ct-curve-loading" role="status"><span aria-hidden="true" />Buscando cotizaciones a 24 h en Matriz…</p>}
    {supported && rows.length > 0 && fixing && reading === undefined && <p role="status">Consultando CER del BCRA…</p>}
    {reading === "permission" && <p role="status">Autorizá el acceso al BCRA para calcular los rendimientos.</p>}
    {reading === "missing" && <p role="status">El BCRA no devolvió el CER de la fecha requerida.</p>}
    {reading === "unavailable" && <p role="status">No se pudo consultar el CER del BCRA.</p>}
    {comparing && !period && <p role="status">Elegí un período con liquidaciones confirmadas por el calendario bursátil.</p>}
    {history.loadingCloses && <p role="status">Cargando cierres a 24 h de Matriz…</p>}
    {history.loadingIndices && <p role="status">Consultando CER para la comparación…</p>}
    {history.issue && <p role="status">{history.issue}</p>}
    {history.indexIssue && <p role="status">{history.indexIssue === "permission" ? "Autorizá el acceso al BCRA para completar la comparación."
      : history.indexIssue === "missing" ? "Faltan datos CER para algunas ruedas del período."
      : "No se pudo completar la consulta histórica al BCRA."}</p>}
    {optionsIssue && <p role="alert">No se pudo abrir la configuración de ChuchoTriz.</p>}
    {!detail ? <p className="ct-curve-empty">Seleccioná al menos una familia para ver sus instrumentos.</p> : <div className="ct-bond-grid">
      <div className="ct-bond-main">
        <section className="ct-curve-card ct-bond-chart" aria-label="Curva CER">
          <h3>Curva de rendimientos</h3>
          <YieldChart current={points} historical={historicalPoints} comparisonName={comparing ? comparisonName : undefined}
            selected={detail.bond.ticker} onSelect={setSelected} groups={cerGroups} cer />
        </section>
        <section className="ct-curve-card ct-bond-detail" aria-label="Detalle del bono CER">
          <h3>{detail.bond.ticker} <small>Vence {formatDate(detail.bond.maturity)}</small></h3>
          <div className="ct-bond-readings">
            <dl>
              <div><dt>Valor técnico por VNO 100</dt><dd>{amount(detail.technical, " ARS")}</dd></div>
              <div><dt>CER base</dt><dd><a href={indexLink(detail.bond.baseDate)} target="_blank" rel="noreferrer">
                {index.format(detail.bond.baseCer)} · {formatDate(detail.bond.baseDate)}</a></dd></div>
              <div><dt>Factor CER</dt><dd>{detail.factor === undefined ? "—" : index.format(detail.factor)}</dd></div>
              <div><dt>Último operado</dt><dd>{detail.at === undefined ? "—" : clock.format(detail.at)}</dd></div>
            </dl>
            {period && comparing && <p aria-label={average ? "Detalle del promedio" : "Detalle histórico"}>
              {comparisonName} · {average ? "Cierre medio" : "Cierre"} {amount(comparisonDetail?.price, " ARS")} · TIR {amount(comparisonDetail?.tir, " %")}
              {average && !historyLoading && ` · ${comparisonDetail?.samples ?? 0}/${history.sessions.length} ruedas`}
              {!average && historyFixing && <> · <a href={indexLink(historyFixing)} target="_blank" rel="noreferrer">CER BCRA {formatDate(historyFixing)}</a>
                {historyCer === undefined ? " · —" : ` · ${index.format(historyCer)}`}</>}
            </p>}
          </div>
          <div className="ct-bond-flows">
            <h4>Flujos pendientes a CER de liquidación · ARS por VNO 100</h4>
            <a href={detail.bond.source} target="_blank" rel="noreferrer">Condiciones de emisión</a>
            {detail.flows.length > 0 && <div className="ct-curve-table">
              <table aria-label="Flujos del bono CER"><thead><tr>
                <th scope="col">Pago</th><th scope="col">Interés</th><th scope="col">Capital</th><th scope="col">Total</th>
              </tr></thead><tbody>{detail.flows.map(flow => <tr key={flow.date}>
                <th scope="row">{formatDate(flow.date)}</th>
                <td>{amount(detail.factor === undefined ? undefined : flow.interest * detail.factor)}</td>
                <td>{amount(detail.factor === undefined ? undefined : flow.principal * detail.factor)}</td>
                <td>{amount(detail.factor === undefined ? undefined : (flow.interest + flow.principal) * detail.factor)}</td>
              </tr>)}</tbody></table>
            </div>}
          </div>
        </section>
      </div>
      <section className="ct-curve-card ct-bond-comparison" aria-label="Tabla de bonos CER">
        <h3>Instrumentos</h3>
        <div className="ct-curve-table"><table>
          <thead><tr>{["Especie", "Precio ARS / VNO 100", "TIR real", ...(comparing ? [average ? "TIR media" : "TIR histórica", "Δ pb"] : []),
            "Duración mod.", "Paridad", "Próximo pago", "Vencimiento", "Estado"].map(label =>
            <th scope="col" key={label}>{label}</th>)}</tr></thead>
          {cerGroups.filter(group => groups.includes(group.id)).map(group => <tbody key={group.id}>
            <tr className="ct-cer-family-row"><th scope="rowgroup" colSpan={comparing ? 10 : 8}>{group.label}</th></tr>
            {rows.filter(row => row.bond.group === group.id).map(row => {
            const past = historical.get(row.bond.ticker);
            const delta = row.tir !== undefined && past?.tir !== undefined ? (row.tir - past.tir) * 100 : undefined;
            return <tr key={row.bond.ticker} data-ticker={row.bond.ticker} data-selected={row === detail}>
            <th scope="row"><button type="button" aria-pressed={row === detail} onClick={() => setSelected(row.bond.ticker)}>{row.bond.ticker}</button></th>
            <td>{amount(row.price)}</td><td>{amount(row.tir, " %")}</td>
            {comparing && <><td title={past?.issue}>{amount(past?.tir, " %")}
              {average && period && !historyLoading && <small className="ct-curve-samples">{past?.samples ?? 0}/{history.sessions.length} ruedas</small>}</td>
              <td>{delta === undefined ? "—" : basisPoints.format(delta)}</td></>}
            <td>{amount(row.duration, " a")}</td><td>{amount(row.parity, " %")}</td>
            <td>{formatDate(row.flows[0]?.date)}</td><td>{formatDate(row.bond.maturity)}</td>
            <td>{marketIssue ?? (loadingMarket && !row.at && !snapshot?.quotes[quoteKey(row.bond.ticker, "ARS")]?.issue ? "—" : row.issue ?? "—")}</td>
          </tr>; })}</tbody>)}
        </table></div>
      </section>
    </div>}
  </div>;
}
