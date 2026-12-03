import { memo, useEffect, useId, useMemo, useRef, useState, type FormEvent } from "react";
import { installToolStyles } from "../toolStyles";
import { missingPriceFactor, numberLabel, type RatioPair, type RatioQuote } from "./model";
import {
  currentDailyPoint, dailyRatioPoints, dayMilliseconds, displayValue, historicalBands, marketDay, maxHistoryDays, monthRange, movingCloseCount,
  type BandMode, type CloseBand, type DailyHistory, type DailyRange, type ReadDailyHistory,
} from "./dailyRatioHistory";
import styles from "./RatioHistory.css?inline";

installToolStyles(styles);

const shortDate = new Intl.DateTimeFormat("es-AR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("es-AR", { dateStyle: "medium", timeZone: "UTC" });
const amount = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 6 });
const fieldDate = (day: number) => new Date(day).toISOString().slice(0, 10);
const display = (value: number, percent: boolean) => amount.format(value) + (percent ? "%" : "");
const rangePresets = [["1", "1 mes"], ["3", "3 meses"], ["6", "6 meses"], ["12", "12 meses"]] as const;
type PlotPoints = ReturnType<typeof historicalBands>;
type MatchedPoint = PlotPoints[number] & { value: number; inProgress?: true };
type HistoryReply = { key: string; history?: DailyHistory; error?: string };
const limits = [-2, -1, 1, 2] as const;

export function plotGeometry(points: MatchedPoint[], width: number, height: number, percent: boolean) {
  const values = points.flatMap(({ value, band }) => [
    value,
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
  const right = Math.max(left + 24, width - Math.max(...labels.map(({ label }) => label.length)) * 6 - 8);
  const last = points.length - 1;
  const x = (index: number) => left + (right - left) * (last === 0 ? 0.5 : index / last);
  const y = (value: number) => bottom - (bottom - top) * (value - min) / (max - min);
  const path = (valueFor: (point: PlotPoints[number]) => number | undefined) => {
    let continues = false;
    return points.map((point, index) => {
      const value = valueFor(point);
      if (value === undefined) { continues = false; return ""; }
      const op = continues ? "L" : "M";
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
    top, bottom, left, right, x, y, ticks, labels,
    actual: path(point => point.value),
    mean: referencePath(point => point.band?.mean),
    bands: limits.map(sigma => ({ sigma, path: referencePath(point => point.band && point.band.mean + sigma * point.band.sigma) })),
  };
}

const HistoryPlot = memo(function HistoryPlot({ points, percent, label, symbolA, symbolB, symbolC }: {
  points: MatchedPoint[]; percent: boolean; label: string; symbolA: string; symbolB: string; symbolC?: string;
}) {
  const tooltipId = useId();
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
  const { x, y, top, bottom, left, right } = geometry;
  const last = points.length - 1;
  const clampIndex = (index: number) => Math.min(last, Math.max(0, index));
  const cursorIndex = cursorDay === undefined ? -1 : points.findIndex(point => point.day === cursorDay);
  const inspecting = cursorIndex >= 0;
  const index = inspecting ? cursorIndex : last, shown = points[index], latest = points[last];
  return <>
    <div className="ct-ratio-history-plot" ref={container}>
      <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Gráfico diario de ${label}`} tabIndex={0}
        aria-describedby={inspecting ? tooltipId : undefined}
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
        {geometry.labels.map(({ value, label: tick }, index) => <g key={index}>
          <path className="ct-ratio-history-grid" d={`M${left},${y(value)}H${right}`} />
          <text x={right + 4} y={y(value)} dominantBaseline="middle">{tick}</text>
        </g>)}
        {geometry.ticks.map(tick => <text key={tick} x={x(tick)} y={bottom + 16}
          textAnchor={last === 0 ? "middle" : tick === 0 ? "start" : tick === last ? "end" : "middle"}>{shortDate.format(points[tick].day)}</text>)}
        {geometry.bands.filter(line => line.path).map(({ sigma, path }) => <path key={sigma} data-sigma={sigma}
          className={`ct-ratio-history-sigma-${Math.abs(sigma)}`} d={path} />)}
        {geometry.mean && <path className="ct-ratio-history-mean" d={geometry.mean} />}
        <path className="ct-ratio-history-line" d={geometry.actual} />
        <circle cx={x(last)} cy={y(latest.value)} r={latest.inProgress ? 4 : 2.5}
          className={latest.inProgress ? "ct-ratio-history-in-progress" : undefined} />
        {inspecting && <>
          <path className="ct-ratio-history-cursor" d={`M${x(index)},${top}V${bottom}`} />
          {index !== last && <circle cx={x(index)} cy={y(shown.value)} r={3.5} />}
        </>}
      </svg>
      {inspecting && <div id={tooltipId} role="tooltip" className="ct-ratio-history-tooltip"
        style={x(index) > width / 2 ? { right: width - x(index) + 8 } : { left: x(index) + 8 }}>
        <strong><time dateTime={fieldDate(shown.day)}>{fullDate.format(shown.day)}</time>{shown.inProgress && " · En curso"}</strong>
        <dl>
          <dt>Ratio</dt><dd>{display(shown.value, percent)}</dd>
          <dt>A · {symbolA}</dt><dd>{numberLabel(shown.priceA)}</dd>
          <dt>B · {symbolB}</dt><dd>{numberLabel(shown.priceB)}</dd>
          {symbolC && <><dt>C · {symbolC}</dt><dd>{numberLabel(shown.priceC)}</dd></>}
        </dl>
      </div>}
    </div>
    <p className="ct-ratio-history-point">
      <time dateTime={fieldDate(shown.day)}>{fullDate.format(shown.day)}</time>
      {" · "}{display(shown.value, percent)}
      {shown.inProgress && " · En curso"}
    </p>
  </>;
});

export function RatioHistory({ id, pair, reverse, label, contextId, quotes, read, closeWindow, onLeaveCloseWindow, onClose }: {
  id: string; pair: RatioPair; reverse: boolean; label: string; contextId: string; quotes?: Record<string, RatioQuote>;
  read: ReadDailyHistory; closeWindow?: CloseBand; onLeaveCloseWindow(): void; onClose(): void;
}) {
  const titleId = useId(), dateFormId = useId();
  const datesButton = useRef<HTMLButtonElement>(null);
  const [preset, setPreset] = useState("3");
  const [custom, setCustom] = useState<DailyRange>();
  const [editing, setEditing] = useState(false);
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
  const end = marketDay(Date.now());
  const range = useMemo(() => closeWindow?.range ?? (preset === "custom" && custom ? custom : monthRange(end, Number(preset))),
    [closeWindow, preset, custom, end]);
  const mode = closeWindow ? "static" : bandMode;
  const { from, to } = range;
  const closeTo = Math.min(to, end - dayMilliseconds), closeFrom = Math.min(from, closeTo);
  const hasClosedDays = from <= closeTo;
  const needsHistory = !closeWindow && (hasClosedDays || mode === "moving");
  const includesToday = to === end;
  const { value: todayValue, priceA, priceB, priceC } =
    (includesToday && quotes ? currentDailyPoint(pair, end, quotes, reverse) : undefined) ?? {};
  const hasToday = todayValue !== undefined;
  const pairId = pair.id, a = pair.a.id, b = pair.b.id, c = pair.c?.id;
  useEffect(() => { title.current?.focus(); }, [pairId]);
  useEffect(() => {
    setEditing(false);
    setDateIssue("");
    if (closeWindow) title.current?.focus();
  }, [closeWindow]);
  const priceFactor = pair.c?.priceFactor, format = pair.format, percent = format === "percent";
  const ids = useMemo(() => [...new Set(c ? [a, b, c] : [a, b])], [a, b, c]);
  const key = JSON.stringify([contextId, pairId, ids, closeFrom, closeTo]);
  const attempt = retry?.key === key ? retry.attempt : 0;
  const requestKey = key + ":" + attempt;
  const history = needsHistory && response?.key === requestKey ? response.history : undefined;
  const error = needsHistory && response?.key === requestKey ? response.error : undefined;
  useEffect(() => {
    if (!needsHistory || !visible || document.hidden || response?.key === requestKey) return;
    const controller = new AbortController(), { signal } = controller;
    const refresh = attempt > usedRetry.current;
    if (refresh) usedRetry.current = attempt;
    void read({ contextId, ids, from: closeFrom, to: closeTo, refresh }, signal).then(
      history => { if (!signal.aborted && !document.hidden) setResponse({ key: requestKey, history }); },
      error => { if (!signal.aborted && !document.hidden) setResponse({ key: requestKey, error: error instanceof Error ? error.message : "No se pudo cargar el histórico diario." }); },
    );
    return () => controller.abort();
  }, [needsHistory, visible, contextId, ids, closeFrom, closeTo, response?.key, requestKey, attempt, read]);
  const aligned = useMemo(() => closeWindow
    ? closeWindow.closes.map(point => ({ ...point, value: displayValue(point.value, format) }))
    : history ? dailyRatioPoints({ a, b, c, priceFactor, format, reverse }, history) : [],
  [closeWindow, history, a, b, c, priceFactor, format, reverse]);
  const needsOlder = useMemo(() => mode === "moving" && !!history &&
    (hasToday || aligned.some(point => point.day >= from && point.value !== undefined)) &&
    aligned.filter(point => point.day < from && point.value !== undefined).length < movingCloseCount,
  [mode, history, hasToday, aligned, from]);
  const older = olderResponse?.key === requestKey ? olderResponse : undefined;
  useEffect(() => {
    if (!visible || document.hidden || !needsOlder || older) return;
    const controller = new AbortController(), { signal } = controller;
    const refresh = attempt > usedOlderRetry.current;
    if (refresh) usedOlderRetry.current = attempt;
    void read({ contextId, ids, from: closeFrom, to: closeTo, refresh, older: true }, signal).then(
      history => { if (!signal.aborted && !document.hidden) setOlderResponse({ key: requestKey, history }); },
      () => { if (!signal.aborted && !document.hidden) setOlderResponse({ key: requestKey, error: "No se pudieron buscar cierres previos para las bandas móviles." }); },
    );
    return () => controller.abort();
  }, [visible, needsOlder, older, contextId, ids, closeFrom, closeTo, requestKey, attempt, read]);
  const { matched, observed, todayBand } = useMemo(() => {
    if (closeWindow) {
      const mean = displayValue(closeWindow.mean, format);
      const sigma = percent ? closeWindow.sigma * 100 : closeWindow.sigma;
      const band = mean !== undefined && Number.isFinite(sigma) ? { mean, sigma } : undefined;
      const points = aligned.map(point => ({ ...point, band }));
      return { matched: points.filter((point): point is MatchedPoint => point.value !== undefined),
        observed: points.length, todayBand: includesToday ? band : undefined };
    }
    const prefix = mode === "moving" && older?.history ? dailyRatioPoints({ a, b, c, priceFactor, format, reverse }, older.history) : [];
    const series = [...prefix, ...aligned];
    // An empty point gets today's bands without contributing a price to them.
    if (includesToday) series.push({ day: end });
    const points = historicalBands(series, range, mode);
    const todayBand = includesToday ? points.pop()?.band : undefined;
    return { matched: points.filter((point): point is MatchedPoint => point.value !== undefined), observed: points.length, todayBand };
  }, [closeWindow, aligned, range, mode, older?.history, a, b, c, priceFactor, format, percent, reverse, includesToday, end]);
  const points = useMemo<MatchedPoint[]>(() => todayValue !== undefined
    ? [...matched, { day: end, value: todayValue, priceA, priceB, priceC, band: todayBand, inProgress: true }]
    : matched, [matched, end, todayValue, priceA, priceB, priceC, todayBand]);
  const lastBand = points.at(-1)?.band;
  const hasBands = points.some(point => point.band);
  const count = matched.length;
  const noCloses = hasClosedDays && !!history && !count;

  const issues = [pair.a, pair.b, ...(pair.c ? [pair.c] : [])].flatMap(({ id, symbol }) =>
    history?.[id]?.issue ? [`${symbol}: ${history[id].issue}`] : []);
  if (c && priceFactor === undefined) issues.push(missingPriceFactor);
  const olderIssue = needsOlder && (older?.error || Object.values(older?.history ?? {}).some(series => series.issue) &&
    "Matriz no devolvió todos los cierres previos para las bandas móviles.");
  const status = error || (issues.length ? [...new Set(issues)].join(" · ") : olderIssue || "");
  function closeDates() {
    setEditing(false);
    setDateIssue("");
    datesButton.current?.focus();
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
    if (closeWindow) { setBandMode("static"); onLeaveCloseWindow(); }
    closeDates();
  }
  return <section id={id} className="ct-ratio-history" aria-labelledby={titleId}>
    <header>
      <div><span>Histórico diario</span><strong id={titleId} ref={title} tabIndex={-1}>{label}</strong></div>
      <button type="button" className="ct-ratio-history-close" aria-label="Cerrar histórico de Ratios" onClick={onClose}>×</button>
    </header>
    <div className="ct-ratio-history-controls">
      <div className="ct-ratio-history-toggles" role="group" aria-label="Rango histórico">
        <span>Rango</span>
        {rangePresets.map(([value, caption]) => <button key={value} type="button" aria-pressed={!closeWindow && preset === value} onClick={() => {
          setPreset(value); setEditing(false); setDateIssue("");
          if (closeWindow) { setBandMode("static"); onLeaveCloseWindow(); }
        }}>{caption}</button>)}
        <button ref={datesButton} type="button" aria-pressed={!!closeWindow || preset === "custom"} aria-expanded={editing}
          aria-controls={editing ? dateFormId : undefined}
          onClick={() => { setEditing(open => !open); setDateIssue(""); }}>Fechas</button>
      </div>
      <div className="ct-ratio-history-toggles" role="group" aria-label="Tipo de bandas">
        <span>Bandas</span>
        <button type="button" aria-pressed={mode === "static"} onClick={() => { if (!closeWindow) setBandMode("static"); }}>Estáticas</button>
        <button type="button" aria-pressed={mode === "moving"} onClick={() => {
          setBandMode("moving");
          if (closeWindow) {
            setCustom(range); setPreset("custom"); onLeaveCloseWindow();
          }
        }}>Móviles</button>
      </div>
    </div>
    {editing && <form id={dateFormId} className="ct-ratio-history-controls" onSubmit={applyDates}>
      <label>Desde <input type="date" name="from" required min="1971-01-01" max={fieldDate(end)} defaultValue={fieldDate(from)} /></label>
      <label>Hasta <input type="date" name="to" required min="1971-01-01" max={fieldDate(end)} defaultValue={fieldDate(to)} /></label>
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
    {!!points.length && <>
      <div className="ct-ratio-history-legend" aria-label="Leyenda del histórico">
        <span><i className="ct-ratio-history-line" />Ratio</span>
        {hasBands && <><span><i className="ct-ratio-history-mean" />Media</span>
          <span><i className="ct-ratio-history-sigma-1" />±1σ</span><span><i className="ct-ratio-history-sigma-2" />±2σ</span></>}
      </div>
      <HistoryPlot key={JSON.stringify([requestKey, from, to])} points={points} percent={percent} label={label}
        symbolA={pair.a.symbol} symbolB={pair.b.symbol} symbolC={pair.c?.symbol} />
      {((history || closeWindow) && hasClosedDays || lastBand) && <p className="ct-ratio-history-summary">
        {hasClosedDays && `${count} ${count === 1 ? "cierre coincidente" : "cierres coincidentes"}`}
        {count < observed && ` de ${observed}`}
        {lastBand && `${hasClosedDays ? " · " : ""}Media ${display(lastBand.mean, percent)} · σ ${amount.format(lastBand.sigma)}${percent ? " p.p." : ""}`}
      </p>}
      {mode === "moving" && <p className="ct-ratio-history-summary">
        {needsOlder && !older ? "Buscando cierres previos…" : hasBands ? `Bandas de los ${movingCloseCount} cierres coincidentes previos.`
          : `Se necesitan ${movingCloseCount} cierres previos para las bandas móviles.`}
      </p>}
    </>}
  </section>;
}
