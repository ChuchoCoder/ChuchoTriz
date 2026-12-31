import { useEffect, useMemo, useRef, useState } from "react";
import { isoDay } from "../bcraA3500";
import { MarketReader } from "../optionsSimulator/market";
import type { DailyHistory } from "../ratios/dailyRatioHistory";
import { inflationPermissionGranted, inflationPermissionPage } from "../matrizHost";
import ToolbarIcon from "../ToolbarIcon";
import { dayMilliseconds, marketDay } from "./calendar";
import { curveTradeTime, sessionPrice, useCurveSession } from "./curveSession";
import { inflationPairs, inflationRows, type InflationMetric, type InflationRow } from "./inflation";
import type { Instrument } from "./model";
import { useCapitalizablesPreferences } from "./preferences";
import { bankClosures, ipcPublications, remEditions, type InflationSources, type RemEdition } from "./inflationSources";

type Catalog = { contextId: string; fixed: Instrument[]; cer: Instrument[] };
type Session = ReturnType<typeof inflationRows>[number];
const dateText = (day: string) => day.split("-").reverse().join("/");
const number = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 });
const percent = new Intl.NumberFormat("es-AR", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const signed = new Intl.NumberFormat("es-AR", { signDisplay: "exceptZero", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const monthFormat = new Intl.DateTimeFormat("es-AR", { month: "long", timeZone: "UTC" });
const print = (value?: number) => value === undefined ? "—" : percent.format(value);
const priceText = (value?: number) => value === undefined ? "—" : number.format(value);
const pairName = (row: InflationRow) => `${row.pair.fixed.ticker} / ${row.pair.cer.ticker}`;
const reference = (row: InflationRow, metric: InflationMetric) => metric === "monthly" ? row.remMonthly : row.remResidual;
const gap = (value?: number, rem?: number) => value === undefined || rem === undefined ? "—" : `${signed.format((value - rem) * 100)} pp`;
const colors = ["--curve-inflation-1", "--curve-inflation-2", "--curve-inflation-3", "--curve-inflation-4", "--curve-inflation-5"];

type Inputs = Parameters<typeof inflationRows>;
type Calculation = readonly [Inputs[3], Inputs[4], Inputs[5], Inputs[6]];
type Snapshot = {
  sessions?: Session[]; pairs?: Parameters<typeof inflationRows>[0]; calculation?: Calculation;
  contextId?: string; macroAt?: number; permission?: boolean; issue?: string; macroIssue?: string;
};
const priceSource = (row: InflationRow) => row.tradeTimes
  ? `Últimos · ${row.tradeTimes.map(curveTradeTime).join(" / ")} ART`
  : `${row.fixedPrice === undefined && row.cerPrice === undefined ? "Sin precios" : "Cierre"} · ${dateText(row.day)}`;
type Point = { row: InflationRow; x: number; value: number; rem?: boolean; color: string };
type Box = { left: number; top: number; right: number; bottom: number };
const labelHeight = 14;
const labelDistances = Array.from({ length: 6 }, (_, index) => 8 + index * (labelHeight + 2));
const remOffsets = labelDistances.flatMap(distance => [-distance - labelHeight, distance]);
const impliedOffsets = labelDistances.flatMap(distance => [distance, -distance - labelHeight]);
const pointKey = (point: Point) => `${pairName(point.row)}:${point.row.day}:${!!point.rem}`;

function inflationLabels(points: Point[], size: { width: number; height: number }, y: (value: number) => number,
  selected: string, day: string, trend: boolean) {
  if (!size.width || !size.height) return [];
  const markers = points.map(point => ({ point, x: point.x * size.width, y: y(point.value) * size.height }));
  const occupied: Box[] = markers.map(({ x, y }) => ({ left: x - 8, top: y - 8, right: x + 8, bottom: y + 8 }));
  const isSelected = ({ point }: (typeof markers)[number]) => pairName(point.row) === selected && point.row.day === day;
  const ordered = trend ? markers.filter(isSelected) :
    markers.sort((a, b) => Number(isSelected(b)) - Number(isSelected(a)) || a.x - b.x);
  return ordered.flatMap(marker => {
    const { point } = marker;
    const text = point.rem ? `REM ${print(point.value)}` : print(point.value);
    const width = Math.min(size.width, text.length * 7 + 4);
    const left = Math.max(0, Math.min(size.width - width, marker.x - width / 2));
    const right = left + width;
    const offsets = point.rem ? remOffsets : impliedOffsets;
    const box = offsets.map(offset => ({ left, right, top: marker.y + offset, bottom: marker.y + offset + labelHeight }))
      .find(candidate => candidate.top >= 0 && candidate.bottom <= size.height &&
        occupied.every(other => candidate.right <= other.left || candidate.left >= other.right ||
          candidate.bottom <= other.top || candidate.top >= other.bottom));
    if (!box) return [];
    occupied.push(box);
    return [{ point, text, left, top: box.top, width }];
  });
}

function InflationPlot({ sessions, session, metric, trend, selected, selectedDay, select, selectPair, showRem, toggleRem }: {
  sessions: Session[]; session: Session; metric: InflationMetric; trend: boolean; selected: string;
  selectedDay: string; select: (row: InflationRow) => void; selectPair: (pair: string) => void;
  showRem: boolean; toggleRem: () => void;
}) {
  const plot = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const pairNames = [...new Set(sessions.flatMap(item => item.rows.map(pairName)))];
  const series = trend ? sessions : [session];
  const maturities = session.rows.map(row => Date.parse(row.pair.maturity));
  const earliest = Math.min(...maturities) - 10 * dayMilliseconds;
  const latest = Math.max(...maturities) + 10 * dayMilliseconds;
  const xDay = (index: number) => (index + .5) / series.length;
  const xMaturity = (row: InflationRow) => (Date.parse(row.pair.maturity) - earliest) / (latest - earliest);
  const availablePoints: Point[] = series.flatMap((item, index) => item.rows.flatMap(row => {
    const x = trend ? xDay(index) : xMaturity(row);
    const value = row[metric], rem = reference(row, metric);
    const color = colors[pairNames.indexOf(pairName(row)) % colors.length];
    return [...(value === undefined ? [] : [{ row, x, value, color }]),
      ...(rem === undefined || trend && pairName(row) !== selected ? [] : [{ row, x, value: rem, rem: true, color: "--curve-prior" }])];
  }));
  const points = showRem ? availablePoints : availablePoints.filter(point => !point.rem);
  const values = availablePoints.map(item => item.value);
  const step = metric === "monthly" ? .005 : .025;
  const low = values.length ? Math.floor(Math.min(...values) / step) * step : 0;
  const high = values.length ? (Math.floor(Math.max(...values) / step) + 1) * step : step;
  const y = (value: number) => (high - value) / (high - low);
  const hasPoints = points.length > 0;
  useEffect(() => {
    const node = plot.current;
    if (!node) return;
    const observer = new ResizeObserver(([{ contentRect: { width, height } }]) => {
      setSize(previous => previous.width === width && previous.height === height ? previous : { width, height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasPoints]);

  useEffect(() => {
    const node = canvas.current;
    const { width, height } = size;
    if (!node || !trend || !width || !height) return;
    const draw = () => {
      const scale = window.devicePixelRatio || 1;
      node.width = Math.round(width * scale); node.height = Math.round(height * scale);
      const ctx = node.getContext("2d");
      if (!ctx) return;
      ctx.scale(scale, scale);
      const css = getComputedStyle(node);
      for (const group of [...pairNames.map(name => points.filter(point => !point.rem && pairName(point.row) === name)), points.filter(point => point.rem)]) {
        if (group.length < 2) continue;
        ctx.beginPath();
        const line = group[0];
        ctx.strokeStyle = css.getPropertyValue(line.color).trim() || (line.rem ? "#bd8a14" : "#4776ae");
        ctx.lineWidth = line.rem || pairName(line.row) === selected ? 2 : 1;
        ctx.setLineDash(line.rem ? [5, 4] : []);
        group.forEach((point, index) => {
          const previous = group[index - 1];
          const x = point.x * width, top = y(point.value) * height;
          if (previous && point.x - previous.x <= 1.01 / series.length && previous.row.known === point.row.known &&
            (!point.rem || previous.row.remDay === point.row.remDay)) ctx.lineTo(x, top);
          else ctx.moveTo(x, top);
        });
        ctx.stroke();
      }
    };
    draw();
    // Matriz can switch theme without changing the dimensions of the plot.
    const theme = node.closest("[data-color-scheme]");
    const themeObserver = new MutationObserver(draw);
    if (theme) themeObserver.observe(theme, { attributes: true, attributeFilter: ["data-color-scheme"] });
    return () => themeObserver.disconnect();
  });
  const labels = inflationLabels(points, size, y, selected, selectedDay, trend);
  const regimes = trend ? series.flatMap((item, index) => {
    const first = item.rows.find(row => row.published)?.published;
    if (index === 0 || !first || series[index - 1].rows.some(row => row.published?.day === first.day)) return [];
    return [{ index, first }];
  }) : [];
  const ruleCount = Math.min(6, Math.max(2, Math.round((high - low) / step) + 1));
  const partitions = [0, ...regimes.map(({ index }) => xDay(index)), 1];
  return <div className="ct-inflation-chart" role="group" aria-label={trend ? "Inflación implícita por rueda" : "Inflación implícita por vencimiento"}>
    {regimes.map(({ first }) => <p className="ct-curve-muted" key={first.day}>{dateText(first.day)} · IPC de {monthFormat.format(new Date(first.month + "-01"))} publicado</p>)}
    {regimes.length > 0 && <div className="ct-inflation-regimes" style={{ gridTemplateColumns: partitions.slice(1).map((end, index) => `${(end - partitions[index]) * 100}%`).join(" ") }}>
      <span>Antes de publicarse el IPC de {monthFormat.format(new Date(regimes[0].first.month + "-01"))}</span>
      {regimes.map(({ first }) => <span key={first.day}>Después de publicarse el IPC de {monthFormat.format(new Date(first.month + "-01"))}</span>)}
    </div>}
    {hasPoints ? <>
      <div className="ct-inflation-plot" ref={plot}>
        {Array.from({ length: ruleCount }, (_, index) => <div className="ct-inflation-rule" key={index} style={{ top: `${100 * index / (ruleCount - 1)}%` }}>
          <span>{print(high - (high - low) * index / (ruleCount - 1))}</span>
        </div>)}
        {regimes.map(({ index, first }) => <div className="ct-inflation-mark" aria-hidden key={first.day} style={{ left: `${xDay(index) * 100}%` }} />)}
        {trend && <canvas ref={canvas} aria-hidden="true" />}
        {points.map(point => {
          const { row, x, value, rem, color } = point;
          const active = !rem && pairName(row) === selected && row.day === selectedDay;
          const label = `${pairName(row)} · ${priceSource(row)} · ${rem ? "REM" : "Implícita"} ${print(value)}`;
          return <button type="button" className={`ct-inflation-dot${rem ? " ct-inflation-rem" : ""}`} aria-pressed={active} aria-label={label} title={label}
            style={{ left: `${100 * x}%`, top: `${100 * y(value)}%`, color: `var(${color}, ${rem ? "#bd8a14" : "var(--curve-current)"})` }}
            key={pointKey(point)} onClick={() => trend ? select(row) : selectPair(pairName(row))} />;
        })}
        {labels.map(({ point, text, left, top, width }) => <span key={pointKey(point)} aria-hidden="true" className="ct-inflation-plot-label"
          style={{ left, top, width, color: `var(${point.color})` }}>{text}</span>)}
      </div>
      <div className="ct-inflation-axis" aria-hidden="true">
        {(trend ? series.filter((_, index) => index === series.length - 1 || index % Math.ceil(series.length / 7) === 0) : []).map(item =>
          <span key={item.day} style={{ left: `${100 * xDay(series.indexOf(item))}%` }}>{dateText(item.day).slice(0, 5)}</span>)}
        {!trend && session.rows.map(row => <span key={pairName(row)} style={{ left: `${100 * xMaturity(row)}%` }}>{dateText(row.pair.maturity).slice(0, 5)}</span>)}
      </div>
    </> : <p role="status" className="ct-curve-empty">Sin inflación implícita comparable en el período.</p>}
    <div className="ct-inflation-legend">
      {session.rows.map(row => <button key={pairName(row)} type="button" aria-pressed={pairName(row) === selected} onClick={() => selectPair(pairName(row))}>
        <span aria-hidden="true" className="ct-inflation-key" style={{ color: `var(${colors[pairNames.indexOf(pairName(row)) % colors.length]}, var(--curve-current))` }} />
        {pairName(row)}
      </button>)}
      <button type="button" className="ct-inflation-rem-toggle" aria-pressed={showRem}
        title={showRem ? "Ocultar REM del gráfico" : "Mostrar REM en el gráfico"} onClick={toggleRem}>
        <span aria-hidden="true" className="ct-inflation-key ct-inflation-key-rem" />
        {trend ? "REM del par seleccionado" : "REM del mismo período"}
      </button>
    </div>
  </div>;
}

function InflationPermissionNotice() {
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState(false);
  const open = async () => {
    setOpening(true);
    setFailed(false);
    try {
      setFailed(await chrome.runtime.sendMessage({ type: "inflation:enable" }) !== true);
    } catch {
      setFailed(true);
    } finally {
      setOpening(false);
    }
  };
  return <div className="ct-curve-card ct-inflation-notice">
    <ToolbarIcon name="alert" />
    <div>
      <h2>Falta autorizar las fuentes oficiales</h2>
      <p>Para cargar el CER, el IPC y el REM, habilitá una sola vez el acceso al BCRA y al INDEC.</p>
      <p>En la pestaña nueva, pulsá <strong>Mostrar aviso de Chrome</strong>. En el aviso, elegí <strong>Permitir</strong>.</p>
      {failed && <p role="alert">No se pudo abrir la pestaña de autorización. Volvé a intentarlo.</p>}
    </div>
    <button type="button" disabled={opening} onClick={() => { void open(); }}>
      {opening ? "Abriendo autorización…" : "Abrir autorización"}
    </button>
  </div>;
}

export default function InflationCurve() {
  const { items, issue: preferencesIssue } = useCapitalizablesPreferences();
  const [snapshot, setSnapshot] = useState<Snapshot>({});
  const [reload, setReload] = useState(0);
  const [pickedSession, setPickedSession] = useState<{ day: string; phase: ReturnType<typeof useCurveSession>["current"]["phase"] }>();
  const day = pickedSession?.day ?? "";
  const [pair, setPair] = useState("");
  const [count, setCount] = useState(11);
  const [trend, setTrend] = useState(true);
  const [showRem, setShowRem] = useState(true);
  const [metric, setMetric] = useState<InflationMetric>("monthly");
  const ids = useMemo(() => [...new Set(snapshot.pairs?.flatMap(({ fixed, cer }) => [fixed.id, cer.id]))], [snapshot.pairs]);
  const { current, prices, capturedAt } = useCurveSession("inflation", !!snapshot.contextId, reload, snapshot.contextId, ids);
  const setDay = (value: string) => setPickedSession(value ? { day: value, phase: current.phase } : undefined);
  const remCache = useRef<{ contents?: string; schedule?: string; latest?: string; from: string; parsed: RemEdition[] }>(undefined);
  useEffect(() => {
    if (!items) return;
    let task: AbortController | undefined;
    let next: ReturnType<typeof setTimeout> | undefined;
    let reader: MarketReader | undefined;
    let scope: string | undefined;
    let refreshedAt = 0;
    let historyDay = 0;
    const cancel = () => { clearTimeout(next); task?.abort(); reader?.dispose(); reader = undefined; };
    async function load() {
      if (document.hidden) return;
      const controller = task = new AbortController();
      const options = { signal: controller.signal, canDispatch: () => !document.hidden };
      const client = reader ??= new MarketReader("ratio-operations-reader.js");
      try {
        const today = Date.parse(marketDay(Date.now()));
        if (scope && historyDay === today && refreshedAt && Date.now() - refreshedAt < 5 * 60_000) {
          const current = await client.call<{ contextId: string }>("ratioHistoryContext", {}, options);
          if (scope === current.contextId) return;
        }
        const catalog = await client.call<Catalog>("inflationCatalog", {}, options);
        if (scope !== catalog.contextId) setSnapshot({});
        const permitted = await chrome.runtime.sendMessage<{ type: "inflation:permission" }, boolean>({ type: "inflation:permission" });
        if (controller.signal.aborted) return;
        if (permitted === false) {
          setSnapshot({ permission: false });
          cancel();
          return;
        }
        if (permitted !== true) throw Error("No se pudo verificar el permiso de Chrome.");
        const pairs = inflationPairs(items!, catalog.fixed, catalog.cer);
        if (!pairs.length) {
          if (!controller.signal.aborted) setSnapshot({ sessions: [], issue: "Sin pares CER y tasa fija con el mismo vencimiento y rescate confirmado." });
          return;
        }
        const from = Math.max(Date.UTC(2026, 0, 1), today - 62 * dayMilliseconds);
        const bounds = { from, to: today - dayMilliseconds, contextId: catalog.contextId };
        const fixed = [...new Map(pairs.map(item => [item.fixed.ticker, item.fixed])).values()];
        const cer = [...new Set(pairs.map(item => item.cer.ticker))];
        const sourceRequest = chrome.runtime.sendMessage<{ type: "inflation:sources"; from: string }, InflationSources>({ type: "inflation:sources", from: isoDay(from) })
          .catch(() => undefined).then(sources => {
            if (sources?.permission === false && !controller.signal.aborted) {
              setSnapshot({ permission: false });
              cancel();
            }
            return sources;
          });
        const reads = async <T,>(selection: T[], query: (batch: T[]) => Promise<DailyHistory>) => {
          const output: DailyHistory = {};
          for (let start = 0; start < selection.length; start += 4) Object.assign(output, await query(selection.slice(start, start + 4)));
          return output;
        };
        const [plain, indexed, sources] = await Promise.all([
          reads(fixed, instruments => client.call<DailyHistory>("curveHistory", { ...bounds, instruments }, options)),
          reads(cer, tickers => client.call<DailyHistory>("cerCurveHistory", { ...bounds, tickers, allowOffline: true }, options)),
          sourceRequest,
        ]);
        if (controller.signal.aborted) return;
        if (!sources) throw Error("No se pudieron consultar las fuentes oficiales.");
        const publications = ipcPublications(sources.schedules ?? [], sources.ipc);
        const previous = remCache.current, dateFrom = isoDay(from);
        let projected = previous?.contents === sources.rem && previous?.schedule === sources.remCalendar && previous?.latest === sources.remLatest &&
          previous?.from === dateFrom ? previous.parsed : [];
        let macroIssue = !publications.length || !sources.cer ? "La fuente oficial todavía no permite confirmar IPC o CER para estas ruedas." : undefined;
        if (!projected.length && sources.rem && sources.remCalendar && sources.remLatest) {
          try {
            projected = remEditions(sources.rem, sources.remCalendar, sources.remLatest, dateFrom);
            remCache.current = { contents: sources.rem, schedule: sources.remCalendar, latest: sources.remLatest, from: dateFrom, parsed: projected };
          } catch { macroIssue ??= "No se pudo leer la edición del REM."; }
        }
        if (!projected.length) macroIssue ??= "REM mensual sin cobertura confirmada para estas ruedas.";
        const confirmed = await client.call<Catalog>("inflationCatalog", {}, options);
        if (confirmed.contextId !== catalog.contextId) throw Error("Cambió la cuenta o la conexión de Matriz. Volvé a actualizar.");
        if (!controller.signal.aborted) {
          scope = catalog.contextId;
          refreshedAt = Date.now();
          historyDay = today;
          const calculation = [sources.cer ?? {}, publications, projected, bankClosures(sources.bank)] as const;
          setSnapshot({ sessions: inflationRows(pairs, plain, indexed, ...calculation), pairs,
            calculation, contextId: scope, macroAt: refreshedAt, macroIssue });
        }
      } catch (error) {
        refreshedAt = 0;
        if (!controller.signal.aborted) setSnapshot(previous => ({ sessions: previous.sessions, macroIssue: previous.macroIssue,
          issue: error instanceof Error ? error.message : "No se pudo actualizar inflación implícita." }));
      } finally {
        if (!controller.signal.aborted) next = setTimeout(() => void load(), 60_000);
      }
    }
    const visible = () => {
      cancel();
      refreshedAt = 0;
      if (!document.hidden) void load();
    };
    const permissionGranted = (message: unknown, sender: chrome.runtime.MessageSender) => {
      if (sender.id === chrome.runtime.id && sender.url === chrome.runtime.getURL(inflationPermissionPage) &&
        message && typeof message === "object" && "type" in message && message.type === inflationPermissionGranted) {
        setReload(value => value + 1);
      }
    };
    void load();
    document.addEventListener("visibilitychange", visible);
    chrome.runtime.onMessage.addListener(permissionGranted);
    return () => {
      cancel();
      document.removeEventListener("visibilitychange", visible);
      chrome.runtime.onMessage.removeListener(permissionGranted);
    };
  }, [items, reload]);

  const currentDay = isoDay(current.day);
  const currentRows = useMemo(() => {
    const calculation = snapshot.calculation;
    if (!snapshot.pairs || !calculation || !capturedAt) return [];
    return snapshot.pairs.flatMap(pair => {
      const fixed = sessionPrice(prices[pair.fixed.id], current, capturedAt, pair.fixed.priceFactor);
      const cer = sessionPrice(prices[pair.cer.id], current, capturedAt, pair.cer.priceFactor);
      if (!fixed || !cer || (fixed.at === undefined) !== (cer.at === undefined)) return [];
      const point = (value: number) => ({ points: [{ day: current.day, value }] });
      const observedAt = Math.max(capturedAt, snapshot.macroAt ?? 0);
      const hour = fixed.at === undefined ? undefined : (observedAt - Date.parse(currentDay + "T00:00:00-03:00")) / 3_600_000;
      const row = inflationRows([pair], { [pair.fixed.ticker]: point(fixed.value) },
        { [pair.cer.ticker]: point(cer.value) }, ...calculation, hour)[0]?.rows[0];
      const tradeTimes = fixed.at !== undefined && cer.at !== undefined ? [fixed.at, cer.at] as const : undefined;
      return row ? [{ ...row, tradeTimes }] : [];
    });
  }, [capturedAt, current.day, current.opens, current.phase, currentDay, prices, snapshot.pairs, snapshot.calculation, snapshot.macroAt]);
  const sessions = useMemo(() => {
    const history = snapshot.sessions ?? [];
    return (currentRows.length ? [...history, { day: currentDay, rows: currentRows }] : history).slice(-count);
  }, [snapshot.sessions, currentRows, currentDay, count]);
  useEffect(() => {
    // Today's selected row can briefly disappear while the feed resumes.
    const pausedToday = day === currentDay && pickedSession?.phase === current.phase;
    if (day && !pausedToday && snapshot.sessions && !sessions.some(item => item.day === day)) setPickedSession(undefined);
  }, [current.phase, currentDay, day, pickedSession?.phase, sessions, snapshot.sessions]);
  const lastSession = sessions.at(-1);
  const session = useMemo(() => {
    const selected = day && sessions.find(item => item.day === day);
    if (selected) return selected;
    if (!lastSession || !snapshot.pairs) return lastSession;
    const latest = new Map<string, InflationRow>();
    const available = new Map<string, InflationRow>();
    for (const entry of [...(snapshot.sessions ?? []), ...(currentRows.length ? [{ rows: currentRows }] : [])]) {
      for (const row of entry.rows) {
        const name = pairName(row);
        available.set(name, row);
        if (row.fixedPrice !== undefined && row.cerPrice !== undefined) latest.set(name, row);
      }
    }
    const rows = snapshot.pairs.flatMap(item => {
      if (item.maturity <= lastSession.day) return [];
      const name = `${item.fixed.ticker} / ${item.cer.ticker}`;
      const row = latest.get(name) ?? available.get(name);
      return [row ?? { pair: item, day: lastSession.day, status: "Sin precios comparables" }];
    });
    return { ...lastSession, rows };
  }, [currentRows, day, lastSession, sessions, snapshot.pairs, snapshot.sessions]);
  const chosen = session?.rows.find(row => pairName(row) === pair) ?? session?.rows[0];
  const select = (row: InflationRow) => { setDay(row.day); setPair(pairName(row)); };
  const currentRem = chosen && reference(chosen, metric);
  if (snapshot.permission === false) return <section className="ct-inflation" aria-label="Inflación implícita">
    <InflationPermissionNotice />
  </section>;
  return <section className="ct-inflation" aria-label="Inflación implícita">
    <div className="ct-inflation-controls">
      <div role="group" aria-label="Vista del gráfico">
        <button type="button" aria-pressed={!trend} onClick={() => setTrend(false)}>Por vencimiento</button>
        <button type="button" aria-pressed={trend} onClick={() => setTrend(true)}>Evolución por rueda</button>
      </div>
      <label>Últimas <select value={count} onChange={event => setCount(Number(event.currentTarget.value))}>
        {[5, 11, 20, 30].map(value => <option key={value}>{value}</option>)}
      </select> ruedas{snapshot.sessions && sessions.length < count && <small> ({sessions.length} disponibles)</small>}</label>
      {session && <label>Rueda <select value={day === session.day ? day : ""} onChange={event => setDay(event.currentTarget.value)}>
        <option value="">Última disponible</option>
        {[...sessions].reverse().map(item => <option key={item.day} value={item.day}>
          {dateText(item.day)}{item.rows.some(row => row.tradeTimes) ? " · Últimos" : ""}
        </option>)}
      </select></label>}
      <div className="ct-inflation-metric" role="group" aria-label="Indicador del gráfico">
        <button type="button" aria-pressed={metric === "monthly"} onClick={() => setMetric("monthly")}>Mensual equivalente</button>
        <button type="button" aria-pressed={metric === "residual"} onClick={() => setMetric("residual")}>CER acumulado</button>
      </div>
      <button type="button" onClick={() => setReload(value => value + 1)}>Actualizar</button>
    </div>
    {(snapshot.issue || preferencesIssue) && <p role="alert">{snapshot.issue || preferencesIssue}</p>}
    {snapshot.macroIssue && <p role="status">{snapshot.macroIssue}</p>}
    {!snapshot.sessions && !snapshot.issue && <p role="status">Verificando la sesión de Cocos Pro y consultando cierres…</p>}
    {snapshot.sessions && !session && !snapshot.issue && <p role="status">Matriz no devolvió cierres negociados para los pares del período.</p>}
    {session && chosen && <>
      <div className="ct-inflation-grid">
        <section className="ct-curve-card"><InflationPlot sessions={sessions} session={session} metric={metric} trend={trend}
          selected={pairName(chosen)} selectedDay={chosen.day} select={select} selectPair={setPair}
          showRem={showRem} toggleRem={() => setShowRem(visible => !visible)} /></section>
        <section className="ct-curve-card ct-inflation-detail" aria-label="Detalle del par">
          <h3>{pairName(chosen)} <small>{dateText(chosen.day)}</small></h3>
          <div className="ct-inflation-values"><span>Implícita<strong>{print(chosen[metric])}</strong></span>
            <span>REM<strong>{print(currentRem)}</strong></span><span>Implícita − REM<strong>{gap(chosen[metric], currentRem)}</strong></span></div>
          <p className="ct-curve-muted">{chosen.status === "Comparable" ? `IPC ${chosen.period}` : chosen.status}</p>
          <p className="ct-curve-muted">{priceSource(chosen)} · Fijo / CER {priceText(chosen.fixedPrice)} / {priceText(chosen.cerPrice)}</p>
          <details><summary>Datos de cálculo</summary><dl>
            {chosen.settlement && <div><dt>Liquidación</dt><dd>{dateText(chosen.settlement)}</dd></div>}
            {chosen.known && <div><dt>CER publicado hasta</dt><dd>{dateText(chosen.known)}</dd></div>}
            {chosen.paidFixing && <div><dt>Fixing de pago (estimado)</dt><dd>{dateText(chosen.paidFixing)}</dd></div>}
            {chosen.remDay && <div><dt>Publicación del REM</dt><dd>{dateText(chosen.remDay)}</dd></div>}
          </dl></details>
        </section>
      </div>
      <details className="ct-curve-card ct-inflation-table"><summary>Precios y cálculo por par · {session.rows.filter(row => row.monthly !== undefined).length} de {session.rows.length} comparables</summary>
        <div><table><thead><tr><th>Par</th><th>Vencimiento</th><th>Fijo / CER</th><th>Implícita</th><th>REM</th><th>Brecha</th><th>Estado</th></tr></thead>
          <tbody>{session.rows.map(row => <tr key={pairName(row)}><td><button type="button" onClick={() => setPair(pairName(row))}>{pairName(row)}</button></td><td>{dateText(row.pair.maturity)}</td>
            <td>{priceText(row.fixedPrice)} / {priceText(row.cerPrice)}<small className="ct-curve-samples">{priceSource(row)}</small></td><td>{print(row[metric])}</td><td>{print(reference(row, metric))}</td>
            <td>{gap(row[metric], reference(row, metric))}</td><td>{row.status}</td></tr>)}</tbody></table></div>
      </details>
      <p className="ct-curve-muted">BYMA · Pesos a 24 h · Vencimientos iguales · Sin costos · Fixings futuros estimados</p>
    </>}
  </section>;
}
