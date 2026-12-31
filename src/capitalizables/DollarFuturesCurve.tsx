import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { isMatrizHost } from "../matrizHost";
import ToolbarIcon from "../ToolbarIcon";
import { averageDays, dayMilliseconds, type ComparisonMode } from "./calendar";
import { formatDate } from "./Configuration";
import CurveCardHeading from "./CurveCardHeading";
import { YieldChart } from "./CurveChart";
import { curveTradeTime, sessionPrice, useCurveSession } from "./curveSession";
import { closeDates, dollarReferencePrefix, dollarReferenceSeries, futureValuation, futuresLookback, isoDay, lastContractClose, officialDollarPrefix,
  officialDollarSource, parseDollarReferences, parseOfficialDollar, readDollarReferences, referenceLabels, sessionDates,
  type DollarFuturesHistory, type DollarReferenceMode, type DollarReferenceSource } from "./dollarFutures";
import { openDollarFuturesHistoryReader } from "./dollarFuturesMarket";

const numbers = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const differences = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 1, signDisplay: "exceptZero" });
const display = (value?: number, suffix = "") => value === undefined ? "—" : numbers.format(value) + suffix;

export default function DollarFuturesCurve() {
  const supported = isMatrizHost(location.hostname) && typeof globalThis.chrome?.runtime?.getURL === "function";
  const [visible, setVisible] = useState(() => !document.hidden);
  const [refresh, setRefresh] = useState(0);
  const appliedRefresh = useRef(0);
  const [historyData, setHistoryData] = useState<DollarFuturesHistory & { from: number }>();
  const [issue, setIssue] = useState("");
  const [loading, setLoading] = useState(supported);
  const [comparing, setComparing] = useState(true);
  const [mode, setMode] = useState<ComparisonMode>("average");
  const [comparison, setComparison] = useState("");
  const [start, setStart] = useState("");
  const [selected, setSelected] = useState("");
  const [source, setSource] = useState<DollarReferenceMode>("auto");
  const [references, setReferences] = useState<{ manual: Record<string, number>; official: Record<string, number> }>({ manual: {}, official: {} });
  const [editingReferences, setEditingReferences] = useState(false);
  const [importingOfficial, setImportingOfficial] = useState(false);
  const [referenceText, setReferenceText] = useState("");
  const [referenceIssue, setReferenceIssue] = useState("");
  const [savingReferences, setSavingReferences] = useState(false);
  const [removeDate, setRemoveDate] = useState("");
  const saving = useRef(false);
  const hasStorage = supported && !!globalThis.chrome?.storage?.local && !!globalThis.chrome?.storage?.onChanged;
  const market = useCurveSession("futures", supported, refresh);
  const today = isoDay(market.current.day);

  useEffect(() => {
    if (!hasStorage) return;
    let subscribed = true, version = 0;
    const read = () => {
      const current = ++version;
      void chrome.storage.local.get(null).then(items => {
        if (subscribed && current === version) setReferences({
          manual: readDollarReferences(items, dollarReferencePrefix), official: readDollarReferences(items, officialDollarPrefix),
        });
      }).catch(() => { if (subscribed && current === version) setReferenceIssue("No se pudieron leer las referencias guardadas."); });
    };
    const update = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && Object.keys(changes).some(key => key.startsWith(dollarReferencePrefix) || key.startsWith(officialDollarPrefix))) read();
    };
    chrome.storage.onChanged.addListener(update);
    read();
    return () => { subscribed = false; chrome.storage.onChanged.removeListener(update); };
  }, [hasStorage]);

  useEffect(() => {
    const update = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    if (!supported || !visible) return;
    const from = market.current.day - futuresLookback * dayMilliseconds, to = market.current.day - dayMilliseconds;
    const controller = new AbortController();
    const { signal } = controller;
    const reader = openDollarFuturesHistoryReader();
    setLoading(true);
    setIssue("");
    void reader.read({ from, to, refresh: refresh !== appliedRefresh.current }, signal).then(result => {
      if (signal.aborted) return;
      appliedRefresh.current = refresh;
      setHistoryData({ ...result, from });
    }).catch(error => {
      if (!signal.aborted) setIssue(error instanceof Error ? error.message : "No se pudieron consultar los futuros de Matriz.");
    }).finally(() => { if (!signal.aborted) setLoading(false); });
    return () => { controller.abort(); reader.dispose(); };
  }, [market.current.day, refresh, supported, visible]);

  const marketSpot = historyData?.spot;
  const contracts = historyData?.contracts;
  const closes = useMemo(() => contracts && closeDates(contracts), [contracts]);
  const latestClose = closes?.at(-1);
  const provisionalDays = useMemo(() => new Set(contracts?.flatMap(contract => {
    const day = lastContractClose(contract);
    return day === undefined ? [] : [day];
  })), [contracts]);
  const closedSpot = useMemo(() => dollarReferenceSeries(source, marketSpot ?? [], provisionalDays, references.official, references.manual),
    [source, marketSpot, provisionalDays, references]);
  const dates = useMemo(() => closes && sessionDates(closes, closedSpot), [closes, closedSpot]);
  const { current: marketSession, prices, capturedAt } = market;
  const liveSpot = sessionPrice(prices.rx_DDF_DLR_SPOT, marketSession, capturedAt);
  const spotValue = liveSpot?.value ?? (marketSession.phase === "after" ? market.spotReference : undefined);
  const todaySpot = dollarReferenceSeries(source, spotValue === undefined ? [] : [{ day: marketSession.day, value: spotValue }],
    new Set([marketSession.day]), references.official, references.manual).get(marketSession.day);
  const spot = new Map(closedSpot);
  if (todaySpot) spot.set(marketSession.day, todaySpot);
  const observations = new Map(contracts?.flatMap(contract => {
    const observation = sessionPrice(prices["rx_DDF_DLR_" + contract.ticker.slice(4)], marketSession, capturedAt);
    return observation && contract.maturity > today ? [[contract.ticker, observation] as const] : [];
  }));
  const hasToday = observations.size > 0 && (todaySpot !== undefined || dates?.latest === undefined);
  const latest = hasToday ? marketSession.day : dates?.latest;
  const current = latest === undefined ? undefined : spot.get(latest);
  const provisional = source === "auto" && current?.source === "matriz";
  const referenceLabel = (kind: DollarReferenceSource) =>
    referenceLabels[kind] + (source === "auto" && kind === "matriz" ? " (provisoria)" : "");
  const currentLabel = current && referenceLabel(current.source);
  const older = dates && latest !== undefined ? dates.available.filter(day => day < latest) : [];
  const latestPrevious = older.at(-1);
  const previous = older.find(day => isoDay(day) === comparison) ?? latestPrevious;
  const oldestAvailable = historyData ? isoDay(historyData.from) : "";
  const newestAvailable = latestPrevious === undefined ? "" : isoDay(latestPrevious);
  const defaultStart = latest === undefined ? "" : isoDay(Math.max(historyData!.from, latest - averageDays * dayMilliseconds));
  const startDay = start && start >= oldestAvailable && start <= newestAvailable
    ? start : newestAvailable && defaultStart > newestAvailable ? newestAvailable : defaultStart;
  const history = !comparing ? [] : mode === "average" ? older.filter(day => day >= Date.parse(startDay))
    : previous === undefined ? [] : [previous];
  const rows = contracts && latest !== undefined ? contracts
    .filter(contract => contract.maturity > isoDay(latest))
    .map(contract => futureValuation(contract, latest, marketSession.day, spot, history, observations.get(contract.ticker))) : [];
  const historyIssue = contracts?.find(contract => contract.issue)?.issue;
  const active = rows.find(row => row.ticker === selected) ?? rows[0];
  const date = (day?: number) => formatDate(day === undefined ? undefined : isoDay(day));
  const priceSource = (row: typeof rows[number]) => row.at === undefined ? `Cierre · ${date(row.day)}` : `Último · ${curveTradeTime(row.at)} ART`;
  const points = (column: "rate" | "prior") => rows.flatMap(row =>
    row[column] === undefined ? [] : [{ ticker: row.ticker, x: row.x, y: row[column],
      source: column === "rate" && row.reference ? `${priceSource(row)} · ${referenceLabel(row.reference.source)}` : undefined }]);
  const sourceName = rows.some(row => row.day !== latest) ? (rows.some(row => row.at !== undefined) ? "Últimos y cierres por contrato" : "Cierres por contrato") :
    rows.some(row => row.at !== undefined) ? "Último operado" : `Cierres · ${date(latest)}`;
  const valuationSources = [...new Set(rows.flatMap(row => row.reference ? [referenceLabel(row.reference.source)] : []))];
  const comparisonLabel = comparing && history.length > 0
    ? mode === "average" ? `Promedio · ${history.length} ruedas` : date(previous)
    : undefined;
  const historicalLabels = [...new Set(history.flatMap(day => {
    const reference = spot.get(day);
    return reference ? [referenceLabel(reference.source)] : [];
  }))];
  const comparisonName = comparisonLabel && [comparisonLabel, ...historicalLabels].join(" · ");
  const mixedSources = rows.some(row => row.mixedSources);
  const bcraApi = `https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/5?desde=${oldestAvailable || today}&hasta=${today}`;
  const manualDates = Object.keys(references.manual).sort().reverse();
  const selectedManual = manualDates.includes(removeDate) ? removeDate : manualDates[0];

  function toggleReferences() {
    const missingDay = hasToday && !current ? latest : latestClose;
    const reviewDay = provisional ? latest : missingDay !== undefined && !spot.has(missingDay) ? missingDay : undefined;
    if (!editingReferences && !importingOfficial && !referenceText && reviewDay !== undefined) {
      setReferenceText(isoDay(reviewDay) + ";");
    }
    setEditingReferences(value => !value);
  }

  async function saveReferences(event: FormEvent) {
    event.preventDefault();
    if (!hasStorage || saving.current) return;
    saving.current = true;
    setSavingReferences(true);
    setReferenceIssue("");
    try {
      const input = importingOfficial ? parseOfficialDollar(referenceText) : parseDollarReferences(referenceText);
      const prefix = importingOfficial ? officialDollarPrefix : dollarReferencePrefix;
      await chrome.storage.local.set(Object.fromEntries(Object.entries(input).map(([date, value]) => [prefix + date, value])));
      setReferenceText("");
      setEditingReferences(false);
    } catch (error) {
      setReferenceIssue(error instanceof Error ? error.message : "No se pudieron guardar las referencias.");
    } finally {
      saving.current = false;
      setSavingReferences(false);
    }
  }

  async function removeManualReference() {
    if (!hasStorage || saving.current || !selectedManual) return;
    saving.current = true;
    setSavingReferences(true);
    setReferenceIssue("");
    try {
      await chrome.storage.local.remove(dollarReferencePrefix + selectedManual);
    } catch {
      setReferenceIssue("No se pudo quitar la referencia manual.");
    } finally {
      saving.current = false;
      setSavingReferences(false);
    }
  }

  return <div className="ct-futures-curve">
    <div className="ct-curve-controls ct-curve-toolbar">
      {contracts && latest !== undefined && <>
        <div><strong>Rueda {date(latest)}</strong><span>{display(current?.value, " ARS/USD")}
          {currentLabel ? ` · ${currentLabel}` : ""}</span></div>
        <label>Referencia
          <select aria-label="Referencia de dólar" value={source} onChange={event => setSource(event.currentTarget.value as DollarReferenceMode)}>
            <option value="auto">Automática</option>
            <option value="matriz">DLR/SPOT · Matriz</option>
            <option value="bcra">A 3500 · BCRA</option>
          </select>
        </label>
        <div className="ct-futures-comparison">
          <label className="ct-curve-compare">
            <input type="checkbox" checked={comparing} onChange={event => setComparing(event.currentTarget.checked)} />Comparar
          </label>
          <select aria-label="Comparar con" disabled={!comparing} value={mode}
            onChange={event => setMode(event.currentTarget.value as ComparisonMode)}>
            <option value="average">Promedio</option><option value="session">Rueda histórica</option>
          </select>
        </div>
        {comparing && mode === "average" && <label>Desde
          <input type="date" disabled={!older.length} min={oldestAvailable}
            max={newestAvailable || undefined}
            value={startDay} onChange={event => setStart(event.currentTarget.value)} />
        </label>}
        {comparing && mode === "session" && <label>Rueda histórica
          <select aria-label="Rueda histórica" disabled={!older.length} value={previous === undefined ? "" : isoDay(previous)}
            onChange={event => setComparison(event.currentTarget.value)}>
            {!older.length && <option value="">Sin ruedas comparables</option>}
            {[...older].reverse().map(day => <option key={day} value={isoDay(day)}>{date(day)}</option>)}
          </select>
        </label>}
      </>}
      <div className="ct-curve-actions">
        <button type="button" className="ct-tool-icon-button" disabled={!hasStorage || savingReferences}
          aria-expanded={editingReferences} onClick={toggleReferences}>
          <ToolbarIcon name="clipboard" />Cargar referencia
        </button>
        <button type="button" className="ct-tool-icon-button" disabled={!supported || loading} onClick={() => setRefresh(value => value + 1)}>
          <ToolbarIcon name="refresh" />Actualizar cierres
        </button>
      </div>
    </div>
    {referenceIssue && <p role="alert">{referenceIssue}</p>}
    {editingReferences && <form className="ct-curve-form ct-bond-mep-form ct-futures-reference" onSubmit={saveReferences} aria-label="Cargar referencias">
      <label>Tipo de carga
        <select value={importingOfficial ? "bcra" : "manual"} onChange={event => {
          setImportingOfficial(event.currentTarget.value === "bcra"); setReferenceText(""); setReferenceIssue("");
        }} disabled={savingReferences}>
          <option value="manual">Referencia manual</option>
          <option value="bcra">Importar A 3500 del BCRA</option>
        </select>
      </label>
      {importingOfficial && <p>Abrí y copiá la <a href={bcraApi} target="_blank" rel="noreferrer">respuesta JSON del BCRA</a>.</p>}
      <label>{importingOfficial ? "Respuesta JSON del BCRA" : "Fecha y valor en ARS/USD separados por punto y coma o tabulación"}
        <textarea rows={3} maxLength={importingOfficial ? 65_000 : 16_000} value={referenceText}
          placeholder={importingOfficial ? undefined : "DD/MM/AAAA;valor"}
          onChange={event => setReferenceText(event.currentTarget.value)} />
      </label>
      <button type="submit" className="ct-tool-icon-button ct-bond-primary" disabled={!referenceText.trim() || savingReferences}>
        <ToolbarIcon name="check" />Guardar referencias
      </button>
      {manualDates.length > 0 && <>
        <label>Referencia manual guardada
          <select value={selectedManual} onChange={event => setRemoveDate(event.currentTarget.value)} disabled={savingReferences}>
            {manualDates.map(day => <option key={day} value={day}>{formatDate(day)} · {display(references.manual[day], " ARS/USD")}</option>)}
          </select>
        </label>
        <button type="button" className="ct-tool-icon-button" disabled={savingReferences} onClick={() => void removeManualReference()}>
          <ToolbarIcon name="clear" />Quitar referencia manual
        </button>
      </>}
    </form>}
    {!supported && <p role="status">Abrí Curva y tabla dentro de Matriz para consultar los futuros.</p>}
    {loading && <p role="status">Consultando cierres de futuros en Matriz…</p>}
    {issue && <p role="alert">{issue}</p>}
    {contracts && latest === undefined && <p className="ct-curve-empty" role="status">
      {historyIssue ?? "Matriz no devolvió cierres negociados en el período."}
    </p>}
    {contracts && latest !== undefined && <>
      {!hasToday && dates?.latestClose !== latest && <p role="status">Matriz tiene cierres del {date(dates?.latestClose)}. Cargá una referencia de esa rueda para actualizar la curva.</p>}
      {!spot.has(latest) && <p role="status">Cargá una referencia para calcular la TNA de esta rueda.</p>}
      {comparing && !history.length && <p role="status">
        {older.length ? "Sin ruedas comparables en la selección." : "Cargá referencias de ruedas anteriores para compararlas con esta."}
      </p>}
      <section className="ct-curve-card" aria-label="Curva de futuros de dólar">
        <CurveCardHeading title="TNA implícita (%)">
          DLR · A3 Mercados · Último operado en rueda y cierres diarios de Matriz. TNA implícita ACT/365 con la referencia de la misma rueda.
          La carga manual tiene prioridad.
          {source !== "matriz" && <> <a href={officialDollarSource} target="_blank" rel="noreferrer">Serie A 3500 del BCRA</a>.</>}
        </CurveCardHeading>
        <YieldChart futures current={points("rate")} historical={points("prior")} currentName={[sourceName, ...valuationSources].join(" · ")} comparisonName={comparisonName}
          selected={active?.ticker ?? ""} onSelect={setSelected} />
      </section>
      <section className="ct-curve-card ct-futures-table" aria-label="Contratos de futuros">
        <h3>Contratos</h3>
        <div className="ct-curve-table">
          <table>
            <thead><tr><th scope="col">Contrato</th><th scope="col">Vencimiento</th><th scope="col">Días</th>
              <th scope="col">Precio ARS/USD</th><th scope="col">TNA implícita (%)</th>
              {comparing && <><th scope="col">TNA comparada</th><th scope="col">Δ pb</th>
                {mode === "average" && <th scope="col">Ruedas</th>}</>}
              {historyIssue && <th scope="col">Estado</th>}</tr></thead>
            <tbody>{rows.map(row => <tr key={row.ticker} data-selected={row.ticker === active?.ticker}>
              <th scope="row"><button type="button" onClick={() => setSelected(row.ticker)}
                aria-pressed={row.ticker === active?.ticker}>{row.ticker}</button></th>
              <td>{formatDate(row.expiry)}</td><td>{row.days}</td>
              <td title={row.reference && `${referenceLabel(row.reference.source)} · ${display(row.reference.value, " ARS/USD")}`}>
                <span>{display(row.price)}</span>{row.price !== undefined && <small className="ct-curve-samples">{priceSource(row)}</small>}
              </td><td>{display(row.rate, " %")}</td>
              {comparing && <><td>{display(row.prior, " %")}</td><td>{row.change === undefined ? "—" : differences.format(row.change)}
                {row.mixedSources && <sup aria-label="Referencias distintas">*</sup>}</td>
                {mode === "average" && <td>{history.length ? `${row.samples}/${history.length}` : "—"}</td>}</>}
              {historyIssue && <td>{row.issue ?? "—"}</td>}
            </tr>)}</tbody>
          </table>
        </div>
      </section>
      {mixedSources && <p className="ct-curve-muted ct-futures-method">* El Δ también refleja la diferencia entre referencias.</p>}
    </>}
  </div>;
}
