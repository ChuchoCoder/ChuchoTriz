import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MarketReader } from "../optionsSimulator/market";
import ToolbarIcon from "../ToolbarIcon";
import { calculateRatio, missingPriceFactor, pairKey, pairLabel, ratioLabel, referencePrice, type RatioFormat, type RatioPair } from "./model";

export type IntradayPair = Pick<RatioPair, "a" | "b" | "c" | "format">;
type View = "ratio" | "comparison" | "spread" | "dollar-spread";
interface Point { at: number; value: number; provisional?: true }
type History = Record<string, { points: Point[]; issue?: string }>;
type Live = Record<string, Map<number, Point>>;
interface LiveResponse { revision: number; start: number; connected: boolean; available?: string[]; points: Record<string, Point>; issue?: string }
interface HistoryResponse { revision: number; series: History }
interface HistoryGap { from: number; to: number }
const MINUTE = 60000;
const INTERVAL = 5 * MINUTE;
const GAP_READ_SPACING = 10000;
const MAX_GAP_RETRY_DELAY = 15 * MINUTE;
const DAY = 86400000, ARGENTINA_MIDNIGHT = 3 * 3600000;
const WIDGET_SESSION_LABELS = ["5D", "4D", "3D", "2D", "Hoy"];
const minute = (at: number) => Math.floor(at / MINUTE) * MINUTE;
const bucket = (at: number) => Math.floor(at / INTERVAL) * INTERVAL;
const sessionDay = (at: number) => Math.floor((at - ARGENTINA_MIDNIGHT) / DAY) * DAY + ARGENTINA_MIDNIGHT;
const time = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const date = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", day: "2-digit", month: "2-digit" });
const timestampLabel = (at: number, withDate: boolean) => withDate ? `${date.format(at)} · ${time.format(at)}` : time.format(at);

// All visible charts share one connection to the page-world reader.
let reader: MarketReader | undefined, subscribers = 0;
function acquireReader() {
  const client = reader ??= new MarketReader("ratios-reader.js");
  subscribers++;
  return { client, release() { if (--subscribers === 0) { client.dispose(); reader = undefined; } } };
}

type QuoteUpdate = { result: LiveResponse } | { error: unknown };
type QuoteListener = (update: QuoteUpdate) => void;
type SubscribeToQuoteGroup = (listener: QuoteListener) => () => void;
const quoteGroups = new WeakMap<MarketReader, Map<string, SubscribeToQuoteGroup>>();

function createQuoteGroup(client: MarketReader, ids: string[], onIdle: () => void): SubscribeToQuoteGroup {
  const listeners = new Set<QuoteListener>();
  const controller = new AbortController();
  const { signal } = controller;
  const active = () => !signal.aborted && !document.hidden;
  let timer: ReturnType<typeof setTimeout>;
  async function poll() {
    if (!active()) return;
    let recipients: QuoteListener[] | undefined;
    const canDispatch = () => {
      if (!active()) return false;
      // All charts waiting for reader startup can share its very first response.
      recipients = [...listeners];
      return true;
    };
    const update = await client.call<LiveResponse>("ratioIntradayQuotes", { ids }, { signal, canDispatch })
      .then(result => ({ result }), error => ({ error }));
    if (!active()) return;
    for (const listener of recipients ?? listeners) if (listeners.has(listener)) listener(update);
    timer = setTimeout(() => void poll(), 2000);
  }
  return listener => {
    // Give each registration its own identity when a chart leaves and rejoins.
    const receive: QuoteListener = update => listener(update);
    listeners.add(receive);
    if (listeners.size === 1) void poll();
    return () => {
      if (!listeners.delete(receive) || listeners.size) return;
      clearTimeout(timer);
      controller.abort();
      onIdle();
    };
  };
}

function subscribeQuotes(client: MarketReader, ids: readonly string[], listener: QuoteListener) {
  const sortedIds = [...ids].sort(), key = JSON.stringify(sortedIds);
  let groups = quoteGroups.get(client);
  if (!groups) {
    groups = new Map();
    quoteGroups.set(client, groups);
  }
  let subscribe = groups.get(key);
  if (!subscribe) {
    const currentGroups = groups;
    subscribe = createQuoteGroup(client, sortedIds, () => currentGroups.delete(key));
    groups.set(key, subscribe);
  }
  return subscribe(listener);
}

function useIntraday(ids: readonly string[], active: boolean, inWidget: boolean) {
  const [history, setHistory] = useState<History>({}), [live, setLive] = useState<Live>({});
  const [session, setSession] = useState<{ start: number; revision: number }>(), [connected, setConnected] = useState<boolean>();
  const [loading, setLoading] = useState(true), [historyIssue, setHistoryIssue] = useState(""), [liveIssue, setLiveIssue] = useState("");
  const historyGaps = useRef<{ revision: number; ranges: HistoryGap[] } | undefined>(undefined);
  const retryHistory = useRef<() => void>(() => {});
  const watching = useRef(active), syncPolling = useRef(() => {});
  useEffect(() => { watching.current = active; syncPolling.current(); }, [active]);
  useEffect(() => {
    let connection: ReturnType<typeof acquireReader> | undefined;
    let disposed = false, revision: number | undefined, previousConnection: boolean | undefined;
    let previousAvailability: string | undefined;
    let stopQuotes: (() => void) | undefined, historyRequest = 0;
    let readingHistory = false;
    const gapRetries = new Map<number, { retryAt: number; delay: number }>();
    let nextGapReadAt = 0;
    let retryQuotes: ReturnType<typeof setTimeout>;
    const canPoll = () => !disposed && watching.current && !document.hidden;
    const loadHistory = (refresh = false, gap?: HistoryGap) => {
      if (!connection) return;
      const request = ++historyRequest;
      readingHistory = true;
      if (!gap) { setLoading(true); setHistoryIssue(""); }
      const params = gap ? { ids: ids.slice(0, 2), gap }
        : inWidget ? { ids, refresh, widget: true } : { ids, refresh };
      return connection.client.call<HistoryResponse>("ratioIntradayHistory", params).then(result => {
        if (disposed || request !== historyRequest || result.revision !== revision) return;
        setHistory(previous => {
          const next = { ...previous };
          for (const [id, incoming] of Object.entries(result.series)) {
            // Keep the initial history and its status during background recovery.
            if (gap && !incoming.points.length) continue;
            next[id] = { issue: gap ? previous[id]?.issue : incoming.issue,
              points: mergeMinutes(previous[id]?.points ?? [], incoming.points) };
          }
          return next;
        });
      }).catch(error => {
        if (!gap && !disposed && request === historyRequest) setHistoryIssue(error.message);
      }).finally(() => {
        if (disposed || request !== historyRequest) return;
        readingHistory = false;
        if (!gap) setLoading(false);
      });
    };
    const fillGap = (gaps: HistoryGap[]) => {
      const now = Date.now();
      if (now < nextGapReadAt) return;
      const closedThrough = bucket(now);
      const gap = gaps.find(({ from }) => from < closedThrough && now >= (gapRetries.get(from)?.retryAt ?? 0));
      if (!gap) return;
      const delay = gapRetries.get(gap.from)?.delay ?? MINUTE;
      gapRetries.set(gap.from, { retryAt: now + delay, delay: Math.min(delay * 2, MAX_GAP_RETRY_DELAY) });
      nextGapReadAt = now + GAP_READ_SPACING;
      void loadHistory(false, { from: gap.from, to: Math.min(gap.to, closedThrough) });
    };
    const receiveQuotes: QuoteListener = update => {
      if (!canPoll()) return;
      try {
        if ("error" in update) throw update.error;
        const { result } = update;
        const switched = result.revision !== revision;
        const availability = result.available?.join("\u0000");
        if (switched) {
          revision = result.revision;
          gapRetries.clear();
          nextGapReadAt = 0;
          setSession({ start: result.start, revision }); setHistory({});
        }
        setConnected(result.connected); setLiveIssue(result.issue ?? "");
        setLive(previous => {
          const current = switched ? {} : previous;
          let next = current;
          for (const [id, point] of Object.entries(result.points)) {
            const samples = current[id], at = minute(point.at), last = samples?.get(at);
            if (last && (last.at > point.at || last.at === point.at && last.value === point.value)) continue;
            if (next === current) next = { ...current };
            next[id] = new Map(samples).set(at, point);
          }
          return next;
        });
        const reconnected = previousConnection === false && result.connected;
        if (switched || reconnected || availability !== previousAvailability) {
          void loadHistory(!switched && reconnected);
        } else if (result.connected && !readingHistory) {
          const gaps = historyGaps.current;
          if (gaps && gaps.revision === revision) fillGap(gaps.ranges);
        }
        previousConnection = result.connected;
        previousAvailability = availability;
      } catch (error) {
        setConnected(undefined); setLiveIssue(error instanceof Error ? error.message : "Datos en vivo no disponibles."); setLoading(false);
      }
    };
    const visibilityChanged = () => {
      clearTimeout(retryQuotes);
      if (!canPoll()) {
        stopQuotes?.();
        stopQuotes = undefined;
      } else if (!stopQuotes) {
        try {
          connection ??= acquireReader();
          stopQuotes = subscribeQuotes(connection.client, ids, receiveQuotes);
        } catch (error) {
          receiveQuotes({ error });
          retryQuotes = setTimeout(visibilityChanged, 2000);
        }
      }
    };
    retryHistory.current = () => { if (revision !== undefined) void loadHistory(true); };
    syncPolling.current = visibilityChanged;
    document.addEventListener("visibilitychange", visibilityChanged);
    visibilityChanged();
    return () => {
      disposed = true; clearTimeout(retryQuotes); stopQuotes?.(); retryHistory.current = () => {};
      document.removeEventListener("visibilitychange", visibilityChanged);
      syncPolling.current = () => {};
      connection?.release();
    };
  }, [ids, inWidget]);
  return { history, live, session, connected, loading, historyIssue, liveIssue, historyGaps, retry: () => retryHistory.current() };
}

function mergeMinutes(history: Point[], live: Iterable<Point>) {
  const minutes = new Map<number, Point>();
  for (const points of [history, live]) for (const point of points) {
    const key = minute(point.at), previous = minutes.get(key);
    if (!previous || previous.at <= point.at) minutes.set(key, point);
  }
  return [...minutes.values()];
}

function intradaySeries(pair: IntradayPair, history: History, live: Live = {}) {
  const instruments = [pair.a, pair.b, ...(pair.c ? [pair.c] : [])];
  const prices = instruments.map(({ id }) => {
    const native = new Map(mergeMinutes([], history[id]?.points ?? []).map(point => [minute(point.at), point]));
    // The timestamp of a historical close can be the start of its minute.
    // Once Matriz has returned that completed bar, an earlier live poll cannot replace it.
    const eligibleLive = [...(live[id]?.values() ?? [])].filter(point => {
      const historical = native.get(minute(point.at));
      return !historical || historical.provisional;
    });
    const closes = new Map<number, Point>();
    for (const point of mergeMinutes([...native.values()], eligibleLive)) {
      const key = bucket(point.at), previous = closes.get(key);
      if (!previous || previous.at < point.at) closes.set(key, point);
    }
    return new Map([...closes].map(([at, point]) => [at, point.value]));
  });
  const [a, b, c] = prices;
  const times = [...new Set(prices.flatMap(values => [...values.keys()]))].sort((x, y) => x - y);
  const ratioSessions = new Map<number, { first: number; last: number }>();
  let ratioInputs: { first: number; last: number } | undefined;
  let nextSession = 0;
  const points = times.map(at => {
    const left = { last: a.get(at) }, right = { last: b.get(at) }, raw = c?.get(at);
    if (left.last !== undefined || right.last !== undefined) {
      if (!ratioInputs || at >= nextSession) {
        ratioInputs = { first: at, last: at };
        const day = sessionDay(at);
        ratioSessions.set(day, ratioInputs);
        nextSession = day + DAY;
      } else {
        ratioInputs.last = at;
      }
    }
    const reference = referencePrice(raw, pair.c?.priceFactor);
    const ratio = calculateRatio(left, right).ratio;
    const relative = reference === undefined ? undefined : calculateRatio(left, right, { last: reference }).ratio;
    const spread = relative === undefined ? undefined : (relative - 1) * 100;
    return { at, ratio, reference, spread: Number.isFinite(spread) ? spread : undefined };
  });
  return { points, ratioInputs, ratioSessions };
}

export function intradayPoints(pair: IntradayPair, history: History, live: Live = {}) {
  return intradaySeries(pair, history, live).points;
}

type ChartValue = Exclude<keyof ReturnType<typeof intradayPoints>[number], "at">;
type Line = { key: ChartValue; label: string };

function ratioGaps(rows: ReturnType<typeof intradayPoints>, { first, last }: { first: number; last: number }): HistoryGap[] {
  let next = last + INTERVAL;
  const gaps: HistoryGap[] = [];
  for (let index = rows.length - 1; index >= 0; index--) {
    const row = rows[index];
    if (row.at < first) break;
    if (row.ratio === undefined) continue;
    if (next - row.at > INTERVAL) gaps.push({ from: row.at + INTERVAL, to: next });
    next = row.at;
  }
  if (next > first) gaps.push({ from: first, to: next });
  return gaps;
}
const percentage = new Intl.NumberFormat("es-AR", { style: "percent", minimumFractionDigits: 2, maximumFractionDigits: 2 });
function display(value: number | undefined, key: ChartValue, ratioFormat?: RatioFormat) {
  return key === "spread" && value !== undefined ? percentage.format(value / 100) : ratioLabel(value, key === "ratio" ? ratioFormat : undefined);
}

function chartScale(values: number[], top: number, bottom: number) {
  const low = Math.min(...values), high = Math.max(...values);
  const span = high - low, magnitude = Math.max(Math.abs(low), Math.abs(high));
  const padding = span > Number.EPSILON * Math.max(1, magnitude) * 8
    ? span * 0.08 : Math.max(magnitude * 0.001, 0.0001);
  const min = low - padding, max = high + padding;
  return { min, max, y: (value: number) => bottom - (bottom - top) * (value - min) / (max - min) };
}

// The SVG axis text uses 10px type. Allow six pixels per character plus the label gap.
const axisWidth = (labels: string[]) => labels.length ? Math.max(...labels.map(label => label.length)) * 6 + 10 : 6;

function adjacent(before?: number, after?: number) {
  return before !== undefined && after !== undefined && after - before === INTERVAL && sessionDay(before) === sessionDay(after);
}

function nearestPosition(positions: number[], target: number) {
  let first = 0, last = positions.length - 1;
  while (first < last) {
    const middle = Math.floor((first + last) / 2);
    if (positions[middle] < target) first = middle + 1;
    else last = middle;
  }
  return first > 0 && target - positions[first - 1] <= positions[first] - target ? first - 1 : first;
}

function Plot({ rows, lines, dual, label, ratioFormat, multiSession }: {
  rows: ReturnType<typeof intradayPoints>; lines: Line[]; dual: boolean; label: string; ratioFormat?: RatioFormat; multiSession: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 448, height: 195 });
  const [index, setIndex] = useState<number>();
  useEffect(() => {
    if (!container.current || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0 && entry.contentRect.height > 0) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, []);
  const width = size.width, height = size.height;
  const { layers, samples, positions, timeAtX, x, top, bottom } = useMemo(() => plotLayout(rows, lines, dual, ratioFormat, multiSession, size),
    [dual, lines, multiSession, ratioFormat, rows, size]);
  const active = index === undefined ? undefined : samples[Math.min(index, samples.length - 1)];
  return <div className="ct-intraday-plot" ref={container}>
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} tabIndex={0}
      onBlur={() => setIndex(undefined)} onPointerLeave={() => setIndex(undefined)}
      onPointerMove={event => {
        const offset = event.clientX - event.currentTarget.getBoundingClientRect().left;
        setIndex(nearestPosition(positions, timeAtX(offset)));
      }}
      onKeyDown={event => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const step = event.key === "ArrowLeft" ? -1 : 1;
        setIndex(previous => Math.max(0, Math.min(samples.length - 1, (previous ?? samples.length - 1) + step)));
      }}>
      {layers}
      {active && <path className="ct-intraday-cursor" d={`M${x(active.at)},${top}V${bottom}`} />}
    </svg>
    {active && <div className="ct-intraday-tooltip" role="status">
      <strong>{timestampLabel(active.at, multiSession)}</strong>{lines.map(line => <span key={line.key}>{line.label} {display(active[line.key], line.key, ratioFormat)}</span>)}
    </div>}
  </div>;
}

function plotLayout(rows: ReturnType<typeof intradayPoints>, lines: Line[], dual: boolean, ratioFormat: RatioFormat | undefined,
  multiSession: boolean, { width, height }: { width: number; height: number }) {
  const spreadOnly = lines.length === 1 && lines[0].key === "spread";
  const hasSpread = dual || spreadOnly;
  const top = 9, bottom = Math.max(top + 8, height - 22);
  const onRight = dual ? lines.filter(line => line.key !== "spread") : lines;
  const mainScale = chartScale(rows.flatMap(row => onRight.flatMap(line => row[line.key] ?? [])), top, bottom);
  const spreadScale = dual ? chartScale(rows.flatMap(row => row.spread ?? []), top, bottom) : mainScale;
  const percentRatio = ratioFormat === "percent";
  const percentSpan = percentRatio ? (mainScale.max - mainScale.min) * 100 : spreadScale.max - spreadScale.min;
  const tickIntervals = height < 64 ? 2 : 3;
  const precision = Math.min(6, Math.max(2, Math.ceil(-Math.log10(percentSpan / tickIntervals))));
  const percentAxis = precision === 2 ? percentage : new Intl.NumberFormat("es-AR", { style: "percent", minimumFractionDigits: precision, maximumFractionDigits: precision });
  const ticks = Array.from({ length: tickIntervals + 1 }, (_, tick) => {
    const value = mainScale.min + (mainScale.max - mainScale.min) * tick / tickIntervals;
    const spread = spreadScale.min + (spreadScale.max - spreadScale.min) * tick / tickIntervals;
    return { y: mainScale.y(value), main: percentRatio ? percentAxis.format(value - 1) : ratioLabel(value), percent: percentAxis.format(spread / 100) };
  });
  const left = axisWidth(hasSpread ? ticks.map(tick => tick.percent) : []);
  const right = Math.max(left + 12, width - axisWidth(spreadOnly ? [] : ticks.map(tick => tick.main)));
  const from = rows[0].at, last = rows[rows.length - 1].at;
  const offsets = new Map<number, number>(), starts = [from];
  if (multiSession) {
    let day = sessionDay(from), offset = 0;
    for (let i = 1; i < rows.length; i++) {
      const { at } = rows[i];
      if (at < day + DAY) continue;
      day = sessionDay(at);
      offset += at - rows[i - 1].at - INTERVAL;
      offsets.set(day, offset);
      starts.push(at);
    }
  }
  const plotTime = (at: number) => multiSession ? at - (offsets.get(sessionDay(at)) ?? 0) : at;
  const to = Math.max(plotTime(last), from + INTERVAL);
  const x = (at: number) => left + (right - left) * (plotTime(at) - from) / (to - from);
  const timeAtX = (offset: number) => from + (offset - left) / (right - left) * (to - from);
  const samples = rows.filter(row => lines.some(line => row[line.key] !== undefined));
  const positions = samples.map(row => plotTime(row.at));
  const timeTicks = rows.length === 1 ? [from] : [from, bucket((from + to) / 2), to];
  const axisTicks = multiSession ? starts : [...new Set(timeTicks)];
  const labelEnd = right - date.format(starts[starts.length - 1]).length * 6;
  let previousLabelEnd = left;
  const layers = <>
      {ticks.map(({ y, main, percent }, index) => <g key={index}><path className="ct-intraday-grid" d={`M${left},${y}H${right}`} />
        {!spreadOnly && <text className="ct-intraday-axis-right" x={right + 4} y={y} dominantBaseline="middle">{main}</text>}
        {hasSpread && <text className="ct-intraday-axis-left" x={left - 4} y={y} textAnchor="end" dominantBaseline="middle">{percent}</text>}
      </g>)}
      {axisTicks.map((at, i) => {
        const gridX = x(at), first = i === 0, final = !first && i === axisTicks.length - 1;
        const labelX = multiSession && final ? right : gridX;
        const text = multiSession ? date.format(at) : time.format(at);
        const halfWidth = text.length * 3;
        const labelStart = labelX - halfWidth, labelEndX = labelX + halfWidth;
        const showLabel = !multiSession || first || final || labelStart >= previousLabelEnd + 4 && labelEndX <= labelEnd - 4;
        if (showLabel) previousLabelEnd = first ? labelX + 2 * halfWidth : labelEndX;
        return <g key={at}><path className="ct-intraday-grid" d={`M${gridX},${top}V${bottom}`} />
          {showLabel && <text className="ct-intraday-axis-time" x={labelX} y={bottom + 17} textAnchor={first ? "start" : final ? "end" : "middle"}>{text}</text>}</g>;
      })}
      {hasSpread && spreadScale.min <= 0 && spreadScale.max >= 0 && <path className="ct-intraday-zero" d={`M${left},${spreadScale.y(0)}H${right}`} />}
      {lines.map(line => {
        const points = rows.filter(row => row[line.key] !== undefined);
        const { y } = line.key === "spread" ? spreadScale : mainScale;
        const path = points.map((point, i) => {
          const op = adjacent(points[i - 1]?.at, point.at) ? "L" : "M";
          return `${op}${x(point.at)},${y(point[line.key]!)}`;
        }).join("");
        return <g key={line.key} className={`ct-intraday-line-${line.key}`}>
          <path className="ct-intraday-line" d={path} />
          {points.map((point, i) => {
            const isolated = !adjacent(points[i - 1]?.at, point.at) && !adjacent(point.at, points[i + 1]?.at);
            return isolated || i === points.length - 1 ? <circle key={point.at} cx={x(point.at)} cy={y(point[line.key]!)} r={i === points.length - 1 ? 3.5 : 2} /> : null;
          })}
        </g>;
      })}
  </>;
  return { layers, samples, positions, timeAtX, x, top, bottom };
}

export function IntradayChart({ pair, view = "ratio", inWidget = false, active = true }: { pair: IntradayPair; view?: View; inWidget?: boolean; active?: boolean }) {
  const [a, b, c] = [pair.a.id, pair.b.id, pair.c?.id];
  const ids = useMemo(() => [...new Set(c ? [a, b, c] : [a, b])], [a, b, c]);
  const market = useIntraday(ids, active, inWidget);
  const [chosenDay, setChosenDay] = useState<number>();
  const [chosenRange, setChosenRange] = useState(1);
  const past = useMemo(() => inWidget ? [] : intradayPoints(pair, market.history), [a, b, c, pair.c?.priceFactor, market.history, inWidget]);
  const { points, ratioInputs, ratioSessions } = useMemo(() => intradaySeries(pair, market.history, market.live),
    [a, b, c, pair.c?.priceFactor, market.history, market.live]);
  const ratio = pairLabel({ a: pair.a, b: pair.b });
  const ratioFormat = view === "ratio" ? pair.format : undefined;
  const reference = pair.c?.symbol ?? "Referencia C";
  const lines: Line[] = view === "spread" ? [{ key: "spread", label: `Brecha vs ${reference}` }]
    : [{ key: "ratio", label: ratio }, ...(view === "comparison" ? [{ key: "reference" as const, label: reference }]
      : view === "dollar-spread" ? [{ key: "spread" as const, label: `Brecha vs ${reference}` }] : [])];
  const available = points.filter(point => point.ratio !== undefined || point.reference !== undefined);
  const today = market.session?.start ?? sessionDay(Date.now());
  const dates = inWidget ? [...ratioSessions.keys()].filter(day => day <= today).reverse()
    : [...new Set([today, ...available.map(point => sessionDay(point.at))])].sort((x, y) => y - x);
  const rangeStart = (range: number): number | undefined => range === 1 ? today : dates[range - 1];
  const activeStart = rangeStart(chosenRange);
  const activeRange = activeStart === undefined ? 1 : chosenRange;
  const multiSession = inWidget && activeRange > 1;
  const aligned = (row: ReturnType<typeof intradayPoints>[number]) => (pair.c ? row.spread : row.ratio) !== undefined;
  const current = available.filter(point => sessionDay(point.at) === today && aligned(point));
  // Charts opened from a Ratios row still look for a session with comparable history.
  const latest = current.length > 1 ? current.at(-1) : past.findLast(aligned) ?? available.findLast(aligned) ?? available.at(-1);
  const defaultDay = inWidget || !latest ? today : sessionDay(latest.at);
  const activeDay = inWidget ? activeStart ?? today
    : chosenDay !== undefined && dates.includes(chosenDay) ? chosenDay : defaultDay;
  const endDay = multiSession ? dates[0] : activeDay;
  const period = multiSession ? "este rango" : "esta rueda";
  const { historyGaps, session } = market;
  useEffect(() => {
    const ranges = inWidget && endDay === today && ratioInputs && ratioInputs.first >= today
      ? ratioGaps(points, ratioInputs) : [];
    historyGaps.current = session && ranges.length ? { revision: session.revision, ranges } : undefined;
    return () => { historyGaps.current = undefined; };
  }, [endDay, historyGaps, inWidget, points, ratioInputs, session, today]);
  const periodRows = multiSession ? points.filter(({ at }) => {
    if (at < activeDay || at >= endDay + DAY) return false;
    const bounds = ratioSessions.get(sessionDay(at));
    return bounds && at >= bounds.first && at <= bounds.last;
  })
    : available.filter(point => sessionDay(point.at) === activeDay);
  const rows = periodRows.filter(point => lines.some(line => point[line.key] !== undefined));
  const instruments = [pair.a, pair.b, ...(pair.c ? [pair.c] : [])];
  const historyIssues = instruments.flatMap(i => market.history[i.id]?.issue ? [`${i.symbol} · ${market.history[i.id].issue}`] : []);
  if (c && pair.c?.priceFactor === undefined) historyIssues.push(missingPriceFactor);
  const hasComparison = rows.some(row => row.spread !== undefined);
  const dual = view === "dollar-spread" && hasComparison;
  const plotLines = view === "dollar-spread" && !dual ? lines.filter(line => line.key !== "spread") : lines;
  const description = view === "spread" ? `Brecha intradiaria de ${ratio} contra ${reference}` : `Gráfico intradiario de ${lines.map(line => line.label).join(" y ")}`;
  const legend = lines.map(line => {
    const last = rows.findLast(row => row[line.key] !== undefined);
    return <span key={line.key} className={`ct-intraday-line-${line.key}`} title={last ? `${line.label} · ${timestampLabel(last.at, multiSession)}` : line.label}>
      <i aria-hidden="true" /><span className="ct-intraday-series-label">{line.label}</span> <strong>{display(last?.[line.key], line.key, ratioFormat)}</strong>
    </span>;
  });
  return <div className="ct-intraday-body NoDraggable" aria-busy={market.loading}>
    <div className="ct-intraday-legend">
      {inWidget ? <div className="ct-intraday-series">{legend}</div> : legend}
      {inWidget ? <div className="ct-intraday-days" role="group" aria-label="Rango de ruedas del gráfico">
        <span className="ct-intraday-range"><time dateTime={new Date(activeDay).toISOString().slice(0, 10)}>{date.format(activeDay)}</time>
          {endDay !== activeDay && <>–<time dateTime={new Date(endDay).toISOString().slice(0, 10)}>{date.format(endDay)}</time></>}</span>
        {WIDGET_SESSION_LABELS.map((label, index) => {
          const range = WIDGET_SESSION_LABELS.length - index;
          const start = rangeStart(range);
          const detail = start === undefined ? "Sin histórico disponible"
            : range === 1 ? date.format(start) : `${date.format(start)}–${date.format(dates[0])}`;
          return <button key={label} type="button" disabled={start === undefined} aria-pressed={range === activeRange}
            title={detail} onClick={() => setChosenRange(range)}>{label}</button>;
        })}
      </div> : dates.length > 1 ? <label className="ct-intraday-session"><span>Rueda</span>
        <select aria-label="Rueda del gráfico" value={activeDay} onChange={event => setChosenDay(Number(event.target.value))}>
          {dates.map(day => <option key={day} value={day}>{date.format(day)}{day === today ? " · hoy" : ""}</option>)}
        </select>
      </label> : <time>{date.format(activeDay)}</time>}
    </div>
    {rows.length > 0 ? <Plot key={`${view}-${activeDay}-${activeRange}`} rows={multiSession ? periodRows : rows} lines={plotLines} dual={dual} label={description} ratioFormat={ratioFormat} multiSession={multiSession} />
      : <p className="ct-intraday-empty" role="status">{market.loading ? "Cargando histórico…"
        : inWidget && view === "spread" && periodRows.some(row => row.ratio !== undefined)
          ? `Sin cotizaciones coincidentes con ${reference} para calcular la brecha en ${period}.`
          : `Sin cotizaciones coincidentes para ${period}.`}</p>}
    {(view === "comparison" || view === "dollar-spread") && rows.length > 0 && !hasComparison && <small>El ratio y la referencia aún no coinciden en un intervalo de 5 min en {period}.</small>}
    {!market.loading && (market.historyIssue || historyIssues.length > 0) && <p className="ct-intraday-status" role="status">
      <span title={historyIssues.join(" · ")}>{market.historyIssue || historyIssues.join(" · ")}</span>
      <button type="button" onClick={market.retry}>Reintentar histórico</button>
    </p>}
    {(market.liveIssue || market.connected === false) && <p className="ct-intraday-status" role="status">{market.liveIssue || "Mercado desconectado."}</p>}
  </div>;
}

export function IntradayDialog({ pair, close, initialView = "comparison", alertDetail }: {
  pair: IntradayPair; close(): void; initialView?: "comparison" | "spread"; alertDetail?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null), heading = useId(), description = useId();
  const [view, setView] = useState(initialView);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => { element?.close(); };
  }, []);
  return createPortal(<dialog ref={dialog} className="ct-intraday-dialog" aria-labelledby={heading} aria-describedby={alertDetail ? description : undefined} onClick={event => event.stopPropagation()}
    onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2 id={heading}>{pairLabel(pair)}</h2><button type="button" aria-label="Cerrar gráfico intradiario" onClick={close}><ToolbarIcon name="close" /></button></header>
    {alertDetail && <p id={description} className="ct-intraday-alert-detail">{alertDetail}<br />El gráfico agrupa precios operados en intervalos de 5 min.</p>}
    {pair.c && <div className="ct-intraday-views" role="group" aria-label="Vista intradiaria">
      <button type="button" aria-pressed={view === "comparison"} onClick={() => setView("comparison")}>Comparación</button>
      <button type="button" aria-pressed={view === "spread"} onClick={() => setView("spread")}>Brecha %</button>
    </div>}
    <IntradayChart key={pairKey(pair)} pair={pair} view={pair.c ? view : "ratio"} />
  </dialog>, document.body);
}

export function IntradayChartButton({ pair }: { pair: IntradayPair }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = pairLabel({ a: pair.a, b: pair.b });
  return <>
    <button type="button" ref={trigger} className="ct-intraday-chart-button" aria-haspopup="dialog"
      aria-label={pair.c ? `Comparar ${label} con ${pair.c.symbol}` : `Ver intradiario de ${label}`}
      title={pair.c ? "Comparación y brecha intradiarias con Referencia C" : "Gráfico intradiario en intervalos de 5 minutos"}
      onMouseDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); setOpen(true); }}>
      <ToolbarIcon name="analysis" /><span aria-hidden="true">{pair.c ? "C" : "5m"}</span>
    </button>
    {open && <IntradayDialog pair={pair} close={() => { setOpen(false); requestAnimationFrame(() => trigger.current?.focus()); }} />}
  </>;
}
