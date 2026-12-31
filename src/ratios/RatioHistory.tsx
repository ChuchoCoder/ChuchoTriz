import type { A3500Request, A3500Status } from "../bcraA3500";
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import ToolbarIcon from "../ToolbarIcon";
import { createPortal } from "react-dom";
import { MarketReader } from "../optionsSimulator/market";
import { installToolStyles } from "../toolStyles";
import { missingPriceFactor, numberLabel, pairLabel, type RatioPair, type RatioQuote } from "./model";
import {
  closedHistoryRange, currentDailyPoint, dailyRatioPoints, datedSpotReference, dayMilliseconds, displayValue, historicalBands, marketDay, maxHistoryDays, mergeDailyHistory, monitorBandRange, monthRange, movingCloseCount, movingMonitorBands, readMovingLookback, spotSignalCloses,
  type BandMode, type CloseBand, type DailyHistory, type DailyPoint, type DailyRange, type Deviation, type MonitorBandPreferences, type ReadDailyHistory,
} from "./dailyRatioHistory";
import { isoDay, officialDollarApi, officialDollarSource, officialDollarAt, referenceSourceLabels, saveOfficialDollar, spotId, useOfficialDollar, type OfficialDollar } from "./officialDollar";
import { readRatioHistory } from "./tradingMarket";
import styles from "./RatioHistory.css?inline";

installToolStyles(styles);

const shortDate = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const sampleDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeZone: "UTC" });
const amount = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 6 });
const bandAmounts = [0, 1, 2].map(maximumFractionDigits =>
  new Intl.NumberFormat("es-AR", { maximumFractionDigits, signDisplay: "negative" }));
const fieldDate = isoDay;
const display = (value: number, percent: boolean) => amount.format(value) + (percent ? "%" : "");
function missingA3500Dates(history: DailyHistory | undefined, a: string, b: string, from: number, to: number) {
  if (!history) return [];
  const observed = [...(history[a]?.points ?? []), ...(history[b]?.points ?? [])];
  return [...new Set(observed.flatMap(({ day }) => day >= from && day <= to && officialDollarAt(day) === undefined
    ? [isoDay(day)] : []))].sort();
}

function useA3500Sync(current: string[], previous: string[], visible: boolean) {
  const key = current.length || previous.length ? JSON.stringify([current, previous]) : "";
  const [response, setResponse] = useState<{ key: string; status: A3500Status }>();
  const [retry, setRetry] = useState<{ key: string; attempt: number }>();
  const usedRetry = useRef<typeof retry>(undefined);
  const attempt = retry?.key === key ? retry.attempt : 0;
  const requestKey = JSON.stringify([key, attempt]);
  useEffect(() => {
    if (!visible || !key || !chrome.runtime?.sendMessage) return;
    let alive = true;
    const force = retry?.key === key && retry !== usedRetry.current;
    if (force) usedRetry.current = retry;
    const groups = (JSON.parse(key) as string[][]).filter(dates => dates.length);
    void Promise.all(groups.map(dates => chrome.runtime.sendMessage<A3500Request, A3500Status>({
      type: "a3500:sync", dates, retry: force,
    }))).then(statuses => {
      const status = statuses.every(status => status === "ready") ? "ready" : "unavailable";
      if (alive) setResponse({ key: requestKey, status });
    }, () => { if (alive) setResponse({ key: requestKey, status: "unavailable" }); });
    return () => { alive = false; };
  }, [visible, key, requestKey, retry]);
  const retrySync = () => setRetry({ key, attempt: attempt + 1 });
  return { status: key && typeof globalThis.chrome?.runtime?.sendMessage === "function" ? response?.key === requestKey ? response.status : "loading" : undefined,
    retrySync };
}

const rangePresets = [["1", "1 mes"], ["3", "3 meses"], ["6", "6 meses"], ["12", "12 meses"]] as const;
type PlotPoints = ReturnType<typeof historicalBands>;
type ChartPoint = PlotPoints[number] & { inProgress?: true; breakBefore?: boolean };
type HistoryReply = { key: string; history?: DailyHistory; error?: string; signalSample?: DailyPoint[] | string };
const limits = [-2, -1, 1, 2] as const;
const descendingLevels = [2, 1, 0, -1, -2] as const;
const recentLookback = 90 * dayMilliseconds;
type SigmaLimit = typeof limits[number];
const sigmaLabel = (limit: SigmaLimit) => `${limit > 0 ? "+" : "−"}${Math.abs(limit)}σ`;
const bandValue = (band: Deviation, limit: SigmaLimit) => band.mean + limit * band.sigma;

function formatBandAmount(value: number) {
  const magnitude = Math.abs(value);
  const digits = magnitude >= 100 ? 0 : magnitude >= 10 ? 1 : 2;
  return bandAmounts[digits].format(value);
}

function formatBandSigma(sigma: number) {
  const formatted = formatBandAmount(sigma);
  return sigma > 0 && formatted === "0" ? "<0,01" : formatted;
}

function bandLevels(band: Deviation, percent: boolean) {
  return descendingLevels.map(sigma => {
    const value = sigma === 0 ? band.mean : bandValue(band, sigma);
    const name = sigma === 0 ? "Media" : sigmaLabel(sigma);
    const formattedValue = formatBandAmount(value) + (percent ? "%" : "");
    return { sigma, name, value, formattedValue, label: `${name} ${formattedValue}` };
  });
}

export function plotGeometry(points: ChartPoint[], width: number, height: number, percent: boolean) {
  const values = points.flatMap(({ value, band }) => [
    ...(value === undefined ? [] : [value]),
    ...(band ? [band.mean - 2 * band.sigma, band.mean + 2 * band.sigma] : []),
  ]);
  const low = Math.min(...values), high = Math.max(...values);
  const padding = Math.max((high - low) * 0.06, Math.max(Math.abs(low), Math.abs(high), 1) * Number.EPSILON * 8);
  const min = low - (low === high ? Math.max(0.0001, Math.abs(low) * 0.002) : padding);
  const max = high + (low === high ? Math.max(0.0001, Math.abs(high) * 0.002) : padding);
  const axisValue = new Intl.NumberFormat("es-AR", { maximumFractionDigits: Math.min(8, Math.max(0, Math.ceil(-Math.log10((max - min) / 3)) + 1)) });
  const labels = [0, 1, 2, 3].map(i => {
    const value = min + (max - min) * i / 3;
    return { value, label: axisValue.format(value) + (percent ? "%" : "") };
  });
  const top = 8, bottom = height - 21, left = 6;
  const lastBand = points.at(-1)?.band;
  const endBands = lastBand ? bandLevels(lastBand, percent) : [];
  const labelWidth = Math.max(...[...labels, ...endBands].map(({ label }) => label.length)) * 6;
  const labelOffset = lastBand ? 12 : 4;
  const right = Math.max(left + 24, width - labelWidth - labelOffset - 4);
  const last = points.length - 1;
  const x = (index: number) => left + (right - left) * (last === 0 ? 0.5 : index / last);
  const y = (value: number) => bottom - (bottom - top) * (value - min) / (max - min);
  const labelGap = 13;
  let nextLabelY = top;
  const bandLabels = endBands.map((band, index) => {
    const limitY = bottom - (endBands.length - 1 - index) * labelGap;
    const labelY = Math.max(nextLabelY, Math.min(y(band.value), limitY));
    nextLabelY = labelY + labelGap;
    return { ...band, labelY };
  });
  const path = (valueFor: (point: PlotPoints[number]) => number | undefined, breaksAt?: (point: ChartPoint) => boolean | undefined) => {
    let continues = false;
    return points.map((point, index) => {
      const value = valueFor(point);
      if (value === undefined) { continues = false; return ""; }
      const op = continues && !breaksAt?.(point) ? "L" : "M";
      continues = true;
      return `${op}${x(index)},${y(value)}`;
    }).join("");
  };
  const withBand = points.flatMap((point, index) => point.band ? [index] : []);
  const referencePath = (valueFor: (point: PlotPoints[number]) => number | undefined) => {
    if (withBand.length !== 1) return path(valueFor);
    const index = withBand[0], value = valueFor(points[index]);
    if (value === undefined) return "";
    const center = x(index);
    // A single plotted close gets the full plot width. In a longer series,
    // a short reference marks the only close with enough history for bands.
    const start = last === 0 ? left : Math.max(left, center - 16);
    const end = last === 0 ? right : Math.min(right, center + 16);
    return `M${start},${y(value)}H${end}`;
  };
  const ticks = last === 0 ? [0] : right - left > 155 && last > 1 ? [0, Math.round(last / 2), last] : [0, last];
  return {
    top, bottom, left, right, x, y, ticks, labelOffset, bandLabels,
    labels: labels.map(tick => ({
      ...tick, visible: bandLabels.every(({ labelY }) => Math.abs(labelY - y(tick.value)) >= labelGap),
    })),
    actual: path(point => point.value, point => point.breakBefore),
    mean: referencePath(point => point.band?.mean),
    bands: limits.map(sigma => ({ sigma, path: referencePath(point => point.band && bandValue(point.band, sigma)) })),
  };
}

const HistoryPlot = memo(function HistoryPlot({ points, percent, mode, label, symbolA, symbolB, symbolC }: {
  points: ChartPoint[]; percent: boolean; mode: BandMode; label: string; symbolA: string; symbolB: string; symbolC?: string;
}) {
  const tooltipId = useId(), bandLabelsId = useId();
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 300, height: 128 });
  const [cursorDay, setCursorDay] = useState<number>();
  useEffect(() => {
    if (!container.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      if (width > 0 && height > 0) setSize(previous => previous.width === width && previous.height === height ? previous : { width, height });
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const { width, height } = size;
  const geometry = useMemo(() => plotGeometry(points, width, height, percent),
    [points, width, height, percent]);
  const { x, y, top, bottom, left, right, labelOffset, bandLabels } = geometry;
  const last = points.length - 1;
  const clampIndex = (index: number) => Math.min(last, Math.max(0, index));
  const cursorIndex = cursorDay === undefined ? -1 : points.findIndex(point => point.day === cursorDay);
  const inspecting = cursorIndex >= 0;
  const latestIndex = points.findLastIndex(point => point.value !== undefined);
  const index = inspecting ? cursorIndex : latestIndex, shown = points[index], latest = points[latestIndex];
  const shownValue = shown.value === undefined ? "Sin cierre coincidente" : display(shown.value, percent);
  const source = shown.source && referenceSourceLabels[shown.source];
  const inspectedBand = inspecting && mode === "moving" ? shown.band : undefined;
  const describedBy = [bandLabels.length && !inspectedBand ? bandLabelsId : undefined, inspecting ? tooltipId : undefined]
    .filter(Boolean).join(" ") || undefined;
  const cursorX = x(index), tooltipGap = 8;
  const maxWidth = Math.min(right - left, width / 2 - tooltipGap);
  // Near the center of a narrow plot the tooltip can cross the cursor to keep the axis clear.
  const tooltipPosition = cursorX - left > right - cursorX
    ? { right: width - Math.max(left + maxWidth, cursorX - tooltipGap), maxWidth }
    : { left: Math.min(right - maxWidth, cursorX + tooltipGap), maxWidth };
  return <>
    <div className="ct-ratio-history-plot" ref={container}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Gráfico diario de ${label}`} tabIndex={0}
        aria-describedby={describedBy}
        onBlur={() => setCursorDay(undefined)} onPointerLeave={() => setCursorDay(undefined)}
        onPointerMove={event => {
          const box = event.currentTarget.getBoundingClientRect();
          const pointer = (event.clientX - box.left) * width / box.width;
          const target = clampIndex(Math.round((pointer - left) * last / (right - left)));
          setCursorDay(points[target].day);
        }}
        onKeyDown={event => {
          if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
          event.preventDefault();
          setCursorDay(points[clampIndex(index + (event.key === "ArrowLeft" ? -1 : 1))].day);
        }}>
        {bandLabels.length > 0 && <desc id={bandLabelsId}>
          {mode === "moving" ? "Bandas del último punto. " : ""}{bandLabels.map(band => band.label).join(" · ")}
        </desc>}
        {geometry.labels.map(({ value, label: tick, visible }, index) => <g key={index}>
          <path className="ct-ratio-history-grid" d={`M${left},${y(value)}H${right}`} />
          {visible && <text x={right + labelOffset} y={y(value)} dominantBaseline="middle">{tick}</text>}
        </g>)}
        {geometry.ticks.map(tick => <text key={tick} x={x(tick)} y={bottom + 16}
          textAnchor={last === 0 ? "middle" : tick === 0 ? "start" : tick === last ? "end" : "middle"}>{shortDate.format(points[tick].day)}</text>)}
        {geometry.bands.filter(line => line.path).map(({ sigma, path }) => <path key={sigma} data-sigma={sigma}
          className={`ct-ratio-history-sigma-${Math.abs(sigma)}`} d={path} />)}
        {geometry.mean && <path className="ct-ratio-history-mean" d={geometry.mean} />}
        <path className="ct-ratio-history-line" d={geometry.actual} />
        {bandLabels.map(({ sigma, value, label: text, labelY }) => <g key={sigma}
          className={sigma === 0 ? undefined : `ct-ratio-history-sigma-${Math.abs(sigma)}`}>
          <path className="ct-ratio-history-band-guide" d={`M${right},${y(value)}L${right + 8},${labelY}`} />
          <text data-band-label={sigma} x={right + labelOffset} y={labelY} dominantBaseline="middle">{text}</text>
        </g>)}
        {latest.value !== undefined && <circle cx={x(latestIndex)} cy={y(latest.value)} r={latest.inProgress ? 4 : 2.5}
          className={latest.inProgress ? "ct-ratio-history-in-progress" : undefined} />}
        {inspecting && <>
          <path className="ct-ratio-history-cursor" d={`M${cursorX},${top}V${bottom}`} />
          {index !== latestIndex && shown.value !== undefined && <circle cx={cursorX} cy={y(shown.value)} r={3.5} />}
        </>}
      </svg>
      {inspecting && <div id={tooltipId} role="tooltip" className="ct-ratio-history-tooltip" style={tooltipPosition}>
        <strong><time dateTime={fieldDate(shown.day)}>{fullDate.format(shown.day)}</time>{shown.inProgress && " · En curso"}</strong>
        {shown.value === undefined ? <div>{shownValue}</div> : <dl>
          <dt>Ratio</dt><dd>{shownValue}</dd>
          <dt>A · {symbolA}</dt><dd>{numberLabel(shown.priceA)}</dd>
          <dt>B · {symbolB}</dt><dd>{numberLabel(shown.priceB)}</dd>
          {symbolC && <><dt>C · {symbolC}</dt><dd>{numberLabel(shown.priceC)}</dd></>}
          {source && <><dt>Fuente C</dt><dd>{source}</dd></>}
        </dl>}
        {inspectedBand && <dl className="ct-ratio-history-tooltip-bands" aria-label="Bandas móviles">
          {bandLevels(inspectedBand, percent).map(({ sigma, name, formattedValue }) => <div key={sigma}
            className={sigma === 0 ? undefined : `ct-ratio-history-sigma-${Math.abs(sigma)}`}>
            <dt>{name}</dt><dd>{formattedValue}</dd>
          </div>)}
        </dl>}
      </div>}
    </div>
    <p className="ct-ratio-history-point">
      <time dateTime={fieldDate(shown.day)}>{fullDate.format(shown.day)}</time>
      {" · "}{shownValue}
      {shown.inProgress && " · En curso"}
      {source && ` · ${source}`}
    </p>
  </>;
});

function ImportOfficialDollar({ from, to, onImported }: DailyRange & { onImported(): void }) {
  const [status, setStatus] = useState("");
  const [saving, setSaving] = useState(false);
  const query = new URLSearchParams({ desde: fieldDate(from), hasta: fieldDate(to), limit: "366" });
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    setStatus(""); setSaving(true);
    try {
      const count = await saveOfficialDollar(String(new FormData(form).get("official") ?? ""));
      form.reset();
      setStatus(`${count} ${count === 1 ? "referencia guardada" : "referencias guardadas"}.`);
      onImported();
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "No se pudieron guardar las referencias.");
    } finally { setSaving(false); }
  }
  return <details className="ct-ratio-history-import">
    <summary>Actualizar A 3500</summary>
    <form onSubmit={event => void submit(event)}>
      <p>Abrí el <a href={`${officialDollarApi}?${query}`} target="_blank" rel="noreferrer">JSON oficial del rango</a> y pegalo acá.
        {" "}<a href={officialDollarSource} target="_blank" rel="noreferrer">Serie A 3500</a></p>
      <label>JSON de A 3500<textarea name="official" rows={3} maxLength={512000} required /></label>
      <button type="submit" disabled={saving}>Importar</button>
      {status && <span role="status">{status}</span>}
    </form>
  </details>;
}

export type RatioHistoryCloseWindow = CloseBand & MonitorBandPreferences;

export function RatioHistory({ id, pair, reverse, label, contextId, quotes, read, official, closeWindow, closeRevision, sessionDay, monitorPreferences,
  opening, waitingForBand, reuseMonitorCloses, onLeaveCloseWindow, onClose }: {
  id: string; pair: RatioPair; reverse: boolean; label: string; contextId: string; quotes?: Record<string, RatioQuote>;
  read: ReadDailyHistory; official?: OfficialDollar; closeWindow?: RatioHistoryCloseWindow; reuseMonitorCloses?: boolean;
  closeRevision?: string; sessionDay?: number; monitorPreferences?: MonitorBandPreferences;
  opening?: number; waitingForBand?: boolean; onLeaveCloseWindow?(): void; onClose(): void;
}) {
  const titleId = useId(), dateFormId = useId();
  const datesButton = useRef<HTMLButtonElement>(null);
  const [preset, setPreset] = useState("3");
  const [custom, setCustom] = useState<DailyRange>();
  const [editing, setEditing] = useState<DailyRange>();
  const [dateIssue, setDateIssue] = useState("");
  const [bandMode, setBandMode] = useState<BandMode>("static");
  const [response, setResponse] = useState<HistoryReply>();
  const [olderResponse, setOlderResponse] = useState<HistoryReply>();
  const [retry, setRetry] = useState<{ key: string; attempt: number }>();
  const usedRetry = useRef(0);
  const usedOlderRetry = useRef(0);
  const title = useRef<HTMLElement>(null);
  const [visible, setVisible] = useState(() => !document.hidden);
  useEffect(() => {
    const syncVisibility = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", syncVisibility);
    return () => document.removeEventListener("visibilitychange", syncVisibility);
  }, []);
  const end = sessionDay ?? marketDay(Date.now());
  const movingSignal = closeWindow?.mode === "moving" ? closeWindow : undefined;
  const staticSignal = closeWindow?.mode === "static" ? closeWindow : undefined;
  const monitorBands = closeWindow ?? monitorPreferences;
  const monitorWithoutBand = !!monitorPreferences && !closeWindow;
  const activePreset = monitorBands ? String(monitorBands.months) : preset;
  const staticEnd = staticSignal?.range.to ?? end;
  const range = useMemo(() => movingSignal?.range ?? (activePreset === "custom" && custom ? custom : monthRange(staticEnd, Number(activePreset))),
    [movingSignal, activePreset, custom, staticEnd]);
  const mode = monitorBands?.mode ?? bandMode;
  const { from, to } = range;
  const { from: closeFrom, to: closeTo } = closedHistoryRange(range, staticEnd);
  const hasClosedDays = from <= closeTo;
  const pairId = pair.id, a = pair.a.id, b = pair.b.id, c = pair.c?.id;
  const spot = c === spotId;
  const exact = movingSignal || staticSignal || reuseMonitorCloses ? true : undefined;
  const needsHistory = hasClosedDays || mode === "moving";
  const readFrom = movingSignal ? monthRange(from, movingSignal.months).from : closeFrom;
  const previousTo = from - dayMilliseconds;
  const readTo = movingSignal ? previousTo : closeTo;
  const includesToday = to === end;
  const { value: todayValue, priceA, priceB, priceC, source } =
    (includesToday && quotes ? currentDailyPoint(pair, end, quotes, reverse) : undefined) ?? {};
  const hasToday = todayValue !== undefined;
  // Only an explicit opening should interrupt date entry, never a late sample.
  useEffect(() => {
    setEditing(undefined);
    setDateIssue("");
    title.current?.focus();
  }, [pairId, opening]);
  const priceFactor = pair.c?.priceFactor, format = pair.format, percent = format === "percent";
  const { day: spotDay, value: spotValue } = (spot ? datedSpotReference(quotes?.[spotId], priceFactor) : undefined) ?? {};
  const ids = useMemo(() => [...new Set(c ? [a, b, c] : [a, b])], [a, b, c]);
  const key = JSON.stringify([contextId, pairId, ids, readFrom, readTo, exact]);
  const attempt = retry?.key === key ? retry.attempt : 0;
  const requestKey = key + ":" + attempt;
  const signalSample = closeWindow?.closes ?? closeRevision;
  // Manual bands can reuse the same visible closes. A new Monitor sample must
  // pick up any corrections even when the requested dates are unchanged.
  const currentResponse = needsHistory && !waitingForBand && response?.key === requestKey &&
    (!signalSample || response.signalSample === signalSample) ? response : undefined;
  const history = currentResponse?.history;
  const error = currentResponse?.error;
  useEffect(() => {
    if (waitingForBand || !needsHistory || !visible || document.hidden || currentResponse) return;
    const controller = new AbortController(), { signal } = controller;
    const refresh = attempt > usedRetry.current;
    if (refresh) usedRetry.current = attempt;
    void read({ contextId, ids, from: readFrom, to: readTo, refresh, exact }, signal).then(
      history => { if (!signal.aborted && !document.hidden) setResponse({ key: requestKey, history, signalSample }); },
      error => { if (!signal.aborted && !document.hidden) setResponse({ key: requestKey, error: error instanceof Error ? error.message : "No se pudo cargar el histórico diario.", signalSample }); },
    );
    return () => controller.abort();
  }, [waitingForBand, needsHistory, visible, contextId, ids, readFrom, readTo, currentResponse, requestKey, attempt, read, exact, signalSample]);
  const historyPair = useMemo(() => ({ a, b, c, priceFactor, format, reverse }), [a, b, c, priceFactor, format, reverse]);
  const spotReference = useMemo(() => spotDay !== undefined && spotValue !== undefined ? { day: spotDay, value: spotValue } : undefined,
    [spotDay, spotValue]);
  const marketCloses = useMemo(() => !movingSignal && history ? dailyRatioPoints(historyPair, history, official, spotReference) : [],
    [movingSignal, history, historyPair, official, spotReference]);
  const incompleteSignal = !!staticSignal && (!marketCloses.some(point => point.value !== undefined && point.day >= from && point.day <= closeTo) ||
    ids.some(id => history?.[id]?.issue));
  const aligned = useMemo(() => {
    if (movingSignal) return (movingSignal.observed ?? movingSignal.closes)
      .map(point => ({ ...point, value: displayValue(point.value, format) }));
    if (!staticSignal || !incompleteSignal) return marketCloses;
    const available = new Map<number, DailyPoint>((staticSignal.observed ?? staticSignal.closes)
      .map(point => [point.day, { ...point, value: displayValue(point.value, format) }]));
    for (const point of marketCloses) {
      if (point.value !== undefined || !available.has(point.day)) available.set(point.day, point);
    }
    return [...available.values()].sort((left, right) => left.day - right.day);
  }, [movingSignal, staticSignal, incompleteSignal, marketCloses, format]);
  const needsOlder = useMemo(() => !monitorBands && mode === "moving" && !!history &&
    (hasToday || aligned.some(point => point.day >= from && point.value !== undefined)) &&
    aligned.filter(point => point.day < from && point.value !== undefined).length < movingCloseCount,
  [monitorBands, mode, history, hasToday, aligned, from]);
  const older = olderResponse?.key === requestKey ? olderResponse : undefined;
  useEffect(() => {
    if (!visible || document.hidden || !needsOlder || older) return;
    const controller = new AbortController(), { signal } = controller;
    const refresh = attempt > usedOlderRetry.current;
    if (refresh) usedOlderRetry.current = attempt;
    const readEarlier = () => read({ contextId, ids, from: closeFrom, to: closeTo, refresh, older: true }, signal);
    const isActive = () => !signal.aborted && !document.hidden;
    const previous = exact && history ? readMovingLookback(
      () => read({ contextId, ids, from: closeFrom - recentLookback, to: closeFrom - dayMilliseconds, refresh, exact }, signal),
      readEarlier,
      recent => dailyRatioPoints(historyPair, mergeDailyHistory(recent, history), official, spotReference)
        .filter(point => point.day < from && point.value !== undefined).length >= movingCloseCount,
      isActive,
    ) : readEarlier().then(history => ({ history }));
    void previous.then(
      reply => { if (isActive()) setOlderResponse({ key: requestKey, ...reply }); },
      () => { if (!signal.aborted && !document.hidden) setOlderResponse({ key: requestKey, error: "No se pudieron buscar cierres previos para las bandas móviles." }); },
    );
    return () => controller.abort();
  }, [visible, needsOlder, older, contextId, ids, closeFrom, closeTo, requestKey, attempt, read, exact, history, historyPair, official, spotReference, from]);
  const currentA3500 = useMemo(() => {
    if (!spot || !hasClosedDays) return [];
    if (movingSignal) return aligned.flatMap(point => point.day <= closeTo && point.priceA !== undefined && point.priceB !== undefined &&
      officialDollarAt(point.day) === undefined ? [isoDay(point.day)] : []);
    return missingA3500Dates(history, a, b, closeFrom, closeTo);
  }, [spot, hasClosedDays, movingSignal, aligned, history, a, b, closeFrom, closeTo]);
  const previousA3500 = useMemo(() => {
    if (!spot || mode !== "moving") return [];
    if (movingSignal) return missingA3500Dates(history, a, b, readFrom, previousTo);
    return [...missingA3500Dates(older?.history, a, b, Number.NEGATIVE_INFINITY, previousTo),
      ...missingA3500Dates(history, a, b, Number.NEGATIVE_INFINITY, previousTo)];
  }, [spot, mode, movingSignal, history, older?.history, a, b, previousTo, readFrom]);
  const a3500 = useA3500Sync(currentA3500, previousA3500, visible);
  const { closed, count, observed, todayBand } = useMemo(() => {
    if (closeWindow) {
      const mean = displayValue(closeWindow.mean, format);
      const sigma = percent ? closeWindow.sigma * 100 : closeWindow.sigma;
      const band = mean !== undefined && Number.isFinite(sigma) ? { mean, sigma } : undefined;
      const todayBand = includesToday ? band : undefined;
      if (!movingSignal) {
        const observed = aligned.filter(point => point.day >= from && point.day <= closeTo);
        const matched = observed.filter(point => point.value !== undefined);
        const closed = (spot ? observed : matched).map(point => ({ ...point, band }));
        return { closed, count: matched.length, observed: observed.length, todayBand };
      }
      if (history) {
        const { previous, visible } = spot ? spotSignalCloses(historyPair, history, aligned, from, official)
          : { previous: dailyRatioPoints(historyPair, history, official), visible: aligned };
        const closed = movingMonitorBands(previous, visible, movingSignal.months);
        return { closed, count: closed.filter(point => point.value !== undefined).length, observed: closed.length, todayBand };
      }
      const closed = aligned.map(point => ({ ...point, band: undefined }));
      return { closed, count: closeWindow.closes.length, observed: closed.length, todayBand };
    }
    if (monitorWithoutBand) {
      const visible = aligned.filter(point => point.day >= from && point.day <= closeTo);
      const matched = visible.filter(point => point.value !== undefined);
      const closed = (spot ? visible : matched).map(point => ({ ...point, band: undefined }));
      return { closed, count: matched.length, observed: visible.length };
    }
    const series = mode === "moving" && older?.history && history
      ? dailyRatioPoints(historyPair, mergeDailyHistory(older.history, history), official, spotReference)
      : [...aligned];
    // An empty point gets today's bands without contributing a price to them.
    if (includesToday) series.push({ day: end });
    const points = historicalBands(series, range, mode);
    const todayBand = includesToday ? points.pop()?.band : undefined;
    const matched = points.filter(point => point.value !== undefined);
    return { closed: spot ? points : matched, count: matched.length, observed: points.length, todayBand };
  }, [closeWindow, movingSignal, history, aligned, range, mode, older?.history, historyPair, format, percent, official, spot, spotReference, includesToday, from, closeTo, end, monitorWithoutBand]);
  const points = useMemo<ChartPoint[]>(() => todayValue !== undefined
    ? [...closed, { day: end, value: todayValue, priceA, priceB, priceC, source, band: todayBand, inProgress: true, breakBefore: incompleteSignal }]
    : closed, [closed, end, todayValue, priceA, priceB, priceC, source, todayBand, incompleteSignal]);
  const lastBand = points.findLast(point => point.value !== undefined)?.band;
  const hasBands = points.some(point => point.band);
  const noCloses = !movingSignal && !incompleteSignal && hasClosedDays && !!history && !count;
  const staticSampleRange = staticSignal ? monitorBandRange(staticSignal.range.to, staticSignal) : undefined;

  const issues = [pair.a, pair.b, ...(pair.c ? [pair.c] : [])].flatMap(({ id, symbol }) =>
    history?.[id]?.issue ? [`${symbol}: ${history[id].issue}`] : []);
  if (c && !spot && priceFactor === undefined) issues.push(missingPriceFactor);
  const olderIssue = needsOlder && (older?.error || Object.values(older?.history ?? {}).some(series => series.issue) &&
    "Matriz no devolvió todos los cierres previos para las bandas móviles.");
  const status = error || (issues.length ? [...new Set(issues)].join(" · ")
    : history && incompleteSignal ? "Matriz no devolvió cierres coincidentes para el rango." : olderIssue || "");
  function closeDates() {
    setEditing(undefined);
    setDateIssue("");
    datesButton.current?.focus();
  }
  function leaveSignal(nextMode: BandMode) {
    setBandMode(nextMode);
    onLeaveCloseWindow?.();
  }
  function changeBandMode(nextMode: BandMode) {
    if (nextMode === mode) return;
    if (monitorBands) {
      setCustom(range); setPreset("custom");
      setEditing(undefined); setDateIssue("");
    }
    leaveSignal(nextMode);
  }
  function applyDates(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const from = Date.parse(String(fields.get("from"))), to = Date.parse(String(fields.get("to")));
    if (!Number.isFinite(from) || !Number.isFinite(to) || from > to || to > end || to - from > maxHistoryDays * dayMilliseconds) {
      setDateIssue("Elegí un rango válido de hasta 12 meses que termine hoy o antes.");
      return;
    }
    setCustom({ from, to }); setPreset("custom");
    leaveSignal(mode);
    closeDates();
  }
  return <section id={id} className="ct-ratio-history" aria-labelledby={titleId}>
    <header>
      <div><span>Histórico diario</span><strong id={titleId} ref={title} tabIndex={-1}>{label}</strong></div>
      <button type="button" className="ct-ratio-history-close" aria-label="Cerrar histórico de Ratios" onClick={onClose}><ToolbarIcon name="close" /></button>
    </header>
    <div className="ct-ratio-history-controls">
      <div className="ct-ratio-history-toggles" role="group" aria-label="Rango histórico">
        <span>Rango</span>
        {rangePresets.map(([value, caption]) => <button key={value} type="button" aria-pressed={activePreset === value} onClick={() => {
          setEditing(undefined); setDateIssue("");
          if (monitorBands && activePreset === value) return;
          setPreset(value);
          leaveSignal(mode);
        }}>{caption}</button>)}
        <button ref={datesButton} type="button" aria-pressed={activePreset === "custom"} aria-expanded={!!editing}
          aria-controls={editing ? dateFormId : undefined}
          onClick={() => { setEditing(open => open ? undefined : range); setDateIssue(""); }}>Fechas</button>
      </div>
      <div className="ct-ratio-history-toggles" role="group" aria-label="Tipo de bandas">
        <span>Bandas</span>
        <button type="button" aria-pressed={mode === "static"} onClick={() => changeBandMode("static")}>Estáticas</button>
        <button type="button" aria-pressed={mode === "moving"} onClick={() => changeBandMode("moving")}>Móviles</button>
      </div>
    </div>
    {editing && <form id={dateFormId} className="ct-ratio-history-controls" onSubmit={applyDates}>
      <label>Desde <input type="date" name="from" required min="1971-01-01" max={fieldDate(end)} defaultValue={fieldDate(editing.from)} /></label>
      <label>Hasta <input type="date" name="to" required min="1971-01-01" max={fieldDate(end)} defaultValue={fieldDate(editing.to)} /></label>
      <button type="submit">Aplicar</button>
      <button type="button" onClick={closeDates}>Cancelar</button>
      {dateIssue && <span role="alert">{dateIssue}</span>}
    </form>}
    {needsHistory && !history && !error && <p className="ct-ratio-history-status" role="status">Cargando cierres diarios…</p>}
    {status && <p className="ct-ratio-history-status" role="status">{status}</p>}
    {noCloses && <p className="ct-ratio-history-status" role="status">Sin cierres coincidentes en el rango.</p>}
    {!hasClosedDays && !hasToday && <p className="ct-ratio-history-status" role="status">Sin cotizaciones de hoy para todas las patas.</p>}
    {(status || noCloses) && <button type="button" className="ct-ratio-history-retry"
      onClick={() => setRetry(previous => ({ key, attempt: (previous?.attempt ?? 0) + 1 }))}>Reintentar histórico</button>}
    {(count > 0 || hasToday) && <>
      <div className="ct-ratio-history-legend" aria-label="Leyenda del histórico">
        <span><i className="ct-ratio-history-line" />Ratio</span>
        {hasBands && <><span><i className="ct-ratio-history-mean" />Media</span>
          <span><i className="ct-ratio-history-sigma-1" />±1σ</span><span><i className="ct-ratio-history-sigma-2" />±2σ</span></>}
      </div>
      <HistoryPlot key={JSON.stringify([requestKey, from, to])} points={points} percent={percent} mode={mode} label={label}
        symbolA={pair.a.symbol} symbolB={pair.b.symbol} symbolC={pair.c?.symbol} />
      {((history || closeWindow) && hasClosedDays || lastBand) && <p className="ct-ratio-history-summary">
        {incompleteSignal && "Histórico parcial · "}
        {hasClosedDays && `${count} ${count === 1 ? "cierre coincidente" : "cierres coincidentes"}`}
        {count < observed && ` de ${observed}`}
        {onLeaveCloseWindow && !closeWindow && mode === "static" && lastBand && " · Bandas del rango visible"}
        {lastBand && !staticSignal && `${hasClosedDays ? " · " : ""}Media ${formatBandAmount(lastBand.mean)}${percent ? "%" : ""} · σ ${formatBandSigma(lastBand.sigma)}${percent ? " p.p." : ""}`}
      </p>}
      {staticSignal && staticSampleRange && <p className="ct-ratio-history-summary">
        Muestra de la señal · <time dateTime={fieldDate(staticSampleRange.from)}>{sampleDate.format(staticSampleRange.from)}</time>
        {" al "}<time dateTime={fieldDate(staticSampleRange.to)}>{sampleDate.format(staticSampleRange.to)}</time>
        {` · ${staticSignal.closes.length} cierres coincidentes`}
        {lastBand && ` · Media ${formatBandAmount(lastBand.mean)}${percent ? "%" : ""} · σ ${formatBandSigma(lastBand.sigma)}${percent ? " p.p." : ""}`}
      </p>}
      {monitorWithoutBand && <p className="ct-ratio-history-summary">Sin bandas del Monitor para este rango.</p>}
      {!monitorWithoutBand && mode === "moving" && <p className="ct-ratio-history-summary">
        {movingSignal ? `Ventana móvil de ${movingSignal.months === 1 ? "1 mes" : "3 meses"} por punto.`
          : needsOlder && !older ? "Buscando cierres previos…" : hasBands ? `Bandas de los ${movingCloseCount} cierres coincidentes previos.`
          : `Se necesitan ${movingCloseCount} cierres previos para las bandas móviles.`}
      </p>}
    </>}
    {a3500.status === "loading" && <p className="ct-ratio-history-status" role="status">Buscando A 3500 en el BCRA…</p>}
    {a3500.status === "unavailable" && <>
      <p className="ct-ratio-history-status" role="status">No se pudo actualizar el A 3500. Se muestran los datos disponibles.</p>
      <button className="ct-ratio-history-retry" type="button" onClick={a3500.retrySync}>Reintentar A 3500</button>
    </>}
    {spot && hasClosedDays && <ImportOfficialDollar from={from} to={closeTo} onImported={() => {
      if (closeWindow && !movingSignal) {
        setCustom(range); setPreset("custom"); leaveSignal(mode);
      }
    }} />}
  </section>;
}

export function RatioHistoryDialog({ pair, quotes, close }: {
  pair: RatioPair; quotes?: Record<string, RatioQuote>; close(): void;
}) {
  const id = useId(), dialog = useRef<HTMLDialogElement>(null), reader = useRef<MarketReader>(null);
  const [contextId, setContextId] = useState<string>(), [issue, setIssue] = useState("");
  const [attempt, setAttempt] = useState(0);
  const official = useOfficialDollar(pair.c?.id === spotId);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  useEffect(() => {
    const client = new MarketReader("ratio-operations-reader.js"), controller = new AbortController();
    const { signal } = controller;
    reader.current = client;
    void client.call<{ contextId: string }>("ratioHistoryContext", {}, { signal }).then(
      result => { if (!signal.aborted) setContextId(result.contextId); },
      error => { if (!signal.aborted) setIssue(error.message); },
    );
    return () => { controller.abort(); client.dispose(); reader.current = null; };
  }, [attempt]);
  const read = useCallback<ReadDailyHistory>((request, signal) => {
    const client = reader.current;
    if (!client) return Promise.reject(Error("Lectura de ratios cerrada."));
    return readRatioHistory(client, request, signal);
  }, []);
  // The widget retains its configured ratio format. The dollar reference uses the percentage view.
  const chartPair = pair.c?.id === spotId ? { ...pair, format: "percent" as const } : pair;
  const label = pairLabel(pair);
  return createPortal(<dialog ref={dialog} className="ct-ratio-history-dialog" aria-label={`Histórico diario de ${label}`}
    onCancel={event => { event.preventDefault(); close(); }} onClick={event => event.stopPropagation()}>
    {contextId ? <RatioHistory id={id} pair={chartPair} reverse={false} label={label} contextId={contextId} quotes={quotes} read={read}
      official={official} onClose={close} /> : <section className="ct-ratio-history">
      <header><strong>{label}</strong><button className="ct-ratio-history-close" type="button" aria-label="Cerrar histórico de Ratios" onClick={close}><ToolbarIcon name="close" /></button></header>
      <p role="status">{issue || "Conectando con Matriz…"}</p>
      {issue && <button type="button" className="ct-ratio-history-retry" onClick={() => { setIssue(""); setAttempt(value => value + 1); }}>Reintentar histórico</button>}
    </section>}
  </dialog>, document.body);
}
