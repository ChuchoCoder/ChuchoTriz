import { useEffect, useId, useMemo, useRef, useState } from "react";
import { bondGroups, bondSeriesLabels } from "./bonds";
import { dayMilliseconds } from "./calendar";
import { dayAxis, logFit, type Point } from "./model";

const format = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
const rateFormat = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const month = new Intl.DateTimeFormat("es-AR", { month: "short", year: "2-digit", timeZone: "UTC" });
const position = (value: number) => `${value}%`;

const tickerLineHeight = 15;
const rateLineHeight = 13;
type Box = { left: number; top: number; width: number; height: number };
type ChartPoint = { ticker: string; label?: string; source?: string; x: number; y: number; bondSeries?: string };
type ChartGroup = { id: string; label: string; mark: string; fit?: boolean };
type ChartProps = { comparisonName?: string; selected: string; onSelect: (ticker: string) => void };

function overlaps(a: Box, b: Box) {
  return a.left < b.left + b.width && a.left + a.width > b.left &&
    a.top < b.top + b.height && a.top + a.height > b.top;
}

function tickerLabels(current: ChartPoint[], historical: ChartPoint[], selected: string, width: number, height: number,
  x: (value: number) => number, y: (value: number) => number, showRate: boolean) {
  if (!width || !height) return [];
  const anchor = (point: ChartPoint) => ({
    ticker: point.ticker, label: point.label ?? point.ticker, rate: point.y, x: x(point.x) * width / 100, y: y(point.y) * height / 100,
  });
  const markers = [...historical, ...current].map(anchor);
  // With both series available, the current point supplies the only label for the ticker.
  const byTicker = new Map(markers.map(point => [point.ticker, point]));
  const ordered = [...byTicker.values()].sort((a, b) => Number(b.ticker === selected) - Number(a.ticker === selected) || a.x - b.x);
  const occupied: Box[] = markers.map(point => ({ left: point.x - 6, top: point.y - 6, width: 12, height: 12 }));
  const labelHeight = tickerLineHeight + (showRate ? rateLineHeight : 0);
  const offsets = Array.from({ length: 3 }, (_, row) => 8 + row * (labelHeight + 2))
    .flatMap(distance => [-distance - labelHeight, distance]);
  return ordered.flatMap(point => {
    const rate = showRate ? rateFormat.format(point.rate) + " %" : undefined;
    const labelWidth = Math.min(width, Math.max(point.label.length * 8 + 4, (rate?.length ?? 0) * 7));
    const left = Math.max(0, Math.min(width - labelWidth, point.x - labelWidth / 2));
    const box = offsets.map(offset => ({ left, top: point.y + offset, width: labelWidth, height: labelHeight }))
      .find(candidate => candidate.top >= 0 && candidate.top + candidate.height <= height &&
        occupied.every(other => !overlaps(candidate, other)));
    if (!box) return [];
    occupied.push(box);
    return [{ ticker: point.ticker, label: point.label, rate, box }];
  });
}

const noPoints: ChartPoint[] = [];
const dollarGroups = ([...bondGroups, "sin-ley"] as const).map(id => ({
  id, ...bondSeriesLabels[id], fit: id !== "sin-ley",
}));
function plotSeries(name: string, style: "actual" | "historical", points: ChartPoint[], group?: ChartGroup, connect?: boolean) {
  const values = points.map(point => ({ ticker: point.ticker, days: point.x, tem: point.y }));
  const fit = connect ? values.sort((a, b) => a.days - b.days) : group?.fit === false ? [] : logFit(values);
  return { name, style, points, fit, group, key: group ? `${group.id}/${style}` : style };
}
export default function CurveChart({ current, historical, ...props }: ChartProps & { current: Point[]; historical: Point[] }) {
  const points = (values: Point[]) => values.map(({ ticker, days, tem }) => ({ ticker, x: days, y: tem }));
  return <YieldChart {...props} current={points(current)} historical={points(historical)} />;
}

export function YieldChart({ current, historical = noPoints, currentName = "Actual", comparisonName, selected, onSelect,
  bonds = false, futures = false, cer = false, groups = bonds ? dollarGroups : undefined }:
  ChartProps & { current: ChartPoint[]; historical?: ChartPoint[]; currentName?: string; bonds?: boolean; futures?: boolean; cer?: boolean;
    groups?: readonly ChartGroup[] }) {
  const id = useId();
  const plot = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const hasPoints = current.length + historical.length > 0;
  useEffect(() => {
    const element = plot.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize(previous => previous.width === width && previous.height === height ? previous : { width, height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [hasPoints]);
  const data = useMemo(() => groups ? groups.flatMap(group => {
    const members = current.filter(point => point.bondSeries === group.id);
    const past = comparisonName ? historical.filter(point => point.bondSeries === group.id) : noPoints;
    return [
      ...(members.length ? [plotSeries(currentName, "actual", members, group)] : []),
      ...(comparisonName && past.length ? [plotSeries(comparisonName, "historical", past, group)] : []),
    ];
  }) : [
    plotSeries(currentName, "actual", current, undefined, futures),
    ...(comparisonName ? [plotSeries(comparisonName, "historical", historical, undefined, futures)] : []),
  ], [groups, comparisonName, current, currentName, futures, historical]);
  const metric = cer ? "TIR real anual" : futures ? "TNA" : bonds ? "TIR USD" : "TEM";
  if (!hasPoints) return <p className="ct-curve-empty">La curva aparecerá cuando haya {cer ? "rendimientos calculados" : `${metric} calculadas`}.</p>;
  const xs = [...current, ...historical].map(point => point.x);
  const durationAxis = bonds || cer;
  const durationEnd = durationAxis ? Math.max(1, Math.ceil(Math.max(...xs) * 1.12)) : 0;
  const distinct = futures ? [...new Set(xs)].sort((a, b) => a - b) : [];
  const stride = Math.max(1, Math.ceil(distinct.length / (size.width < 480 ? 4 : 8)));
  const axis = futures ? { start: distinct[0] - 10, end: distinct.at(-1)! + 10, ticks: distinct.filter((_, index) => index % stride === 0) }
    : durationAxis ? { start: 0, end: durationEnd, ticks: Array.from({ length: 5 }, (_, i) => durationEnd * i / 4) } : dayAxis(xs);
  const allRates = data.flatMap(series => [...series.points.map(point => point.y), ...series.fit.map(point => point.tem)]);
  const minimum = Math.min(...allRates);
  const maximum = Math.max(...allRates);
  const padding = Math.max((maximum - minimum) * 0.12, 0.05);
  const minTEM = minimum - padding, maxTEM = maximum + padding;
  const x = (days: number) => (days - axis.start) / (axis.end - axis.start) * 100;
  const y = (tem: number) => 100 - (tem - minTEM) / (maxTEM - minTEM) * 100;
  const yieldTicks = Array.from({ length: 5 }, (_, tick) => minTEM + tick * (maxTEM - minTEM) / 4);
  const labels = tickerLabels(current, historical, selected, size.width, size.height, x, y, futures);

  return <figure className="ct-curve-figure">
    <div className="ct-curve-chart">
      <div className="ct-curve-y-axis" aria-hidden="true">
        {yieldTicks.map(tem => <span key={tem} style={{ top: position(y(tem)) }}>{format.format(tem)} %</span>)}
      </div>
      <div className="ct-curve-plot" ref={plot}>
        <svg role="group" aria-labelledby={id}>
          <title id={id}>{cer ? "TIR real anual por duración modificada en años" : futures ? "TNA implícita de futuros de dólar por vencimiento"
            : bonds ? "TIR anual en USD por duración en años" : "TEM bruta por días corridos al vencimiento"}</title>
          <g className="ct-curve-axes" aria-hidden="true">
            <rect width="100%" height="100%" />
            {yieldTicks.map(tem => <line key={tem} x1="0" x2="100%" y1={position(y(tem))} y2={position(y(tem))} />)}
            {axis.ticks.map(days => <line key={days} x1={position(x(days))} x2={position(x(days))} y1="0" y2="100%" />)}
          </g>
          <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {data.map(({ key, style, group, fit }) => fit.length > 0 &&
              <polyline key={key} data-bond-series={group?.id} className={`ct-curve-fit ct-curve-${style}`}
                points={fit.map(point => `${x(point.days)},${y(point.tem)}`).join(" ")} vectorEffect="non-scaling-stroke" />)}
          </svg>
          {data.map(({ key, name, style, points, group }) => <g key={key} className={`ct-curve-${style}`}>
            {points.map(({ ticker, label: displayed = ticker, source, x: horizontal, y: rate }) => {
              const tenor = futures ? "" : `${format.format(horizontal)} ${durationAxis ? "años" : "días"} · `;
              const label = `${displayed} · ${source ?? name} · ${tenor}${metric} ${format.format(rate)} %${group ? ` · ${group.label}` : ""}`;
              return <g className="ct-curve-point" key={ticker} role="button" aria-label={label} data-bond-series={group?.id}
                aria-pressed={selected === ticker} tabIndex={0}
                onClick={() => onSelect(ticker)} onKeyDown={event => {
                  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(ticker); }
                }}>
                <title>{label}</title>
                <svg x={position(x(horizontal))} y={position(y(rate))} width="1" height="1" aria-hidden="true">
                  <circle className="ct-curve-hit" r={10} />
                  {style === "historical" ? <path className="ct-curve-mark" d="M0 -5 5 0 0 5 -5 0Z" />
                    : group?.mark === "■" ? <rect className="ct-curve-mark" x={-4.5} y={-4.5} width={9} height={9} />
                    : group?.mark === "◆" ? <path className="ct-curve-mark" d="M0 -5 5 0 0 5 -5 0Z" />
                    : group?.mark === "▲" ? <path className="ct-curve-mark" d="M0 -6 5 4 -5 4Z" />
                    : <circle className="ct-curve-mark" r={4.5} />}
                </svg>
              </g>;
            })}
          </g>)}
        </svg>
        <div className="ct-curve-ticker-labels" aria-hidden="true">
          {labels.map(({ ticker, label, rate, box }) => <span key={ticker} data-selected={ticker === selected}
            style={{ left: box.left, top: box.top, width: box.width }}>
            {label}{rate !== undefined && <small className="ct-curve-ticker-rate">{rate}</small>}
          </span>)}
        </div>
      </div>
      <div className="ct-curve-x-axis" aria-hidden="true">
        {axis.ticks.map(days => <span key={days} style={{ left: position(x(days)) }}>
          {futures ? month.format(days * dayMilliseconds) : durationAxis ? format.format(days) : days}
        </span>)}
      </div>
      <div className="ct-curve-x-title">{cer ? "Duración modificada (años)" : futures ? "Vencimiento del contrato"
        : bonds ? "Duración en años (Macaulay)" : "Días corridos desde liquidación T+1"}</div>
    </div>
    <figcaption>
      {groups ? groups.filter(group => data.some(series => series.group === group)).map(group =>
        <span key={group.id} className="ct-curve-key ct-curve-actual" data-bond-series={group.id}>{group.mark} {group.label}</span>)
        : <span className="ct-curve-key ct-curve-actual">● {currentName}</span>}
      {comparisonName && <span className={groups ? "ct-curve-muted" : "ct-curve-key ct-curve-historical"}>
        {cer && groups ? "◇" : "◆"} {comparisonName}{groups && " · línea discontinua"}
      </span>}
      {!groups && !futures && <span>Líneas · ajuste logarítmico</span>}
      {groups && data.some(series => series.fit.length > 0) && <span>Líneas · ajuste logarítmico por grupo</span>}
    </figcaption>
  </figure>;
}
