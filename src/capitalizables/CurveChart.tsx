import { useEffect, useId, useRef, useState } from "react";
import { dayAxis, logFit, type Point } from "./model";

const format = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
const position = (value: number) => `${value}%`;

const labelHeight = 15;
type Box = { left: number; top: number; width: number; height: number };

function overlaps(a: Box, b: Box) {
  return a.left < b.left + b.width && a.left + a.width > b.left &&
    a.top < b.top + b.height && a.top + a.height > b.top;
}

function tickerLabels(current: Point[], historical: Point[], selected: string, width: number, height: number,
  x: (days: number) => number, y: (tem: number) => number) {
  if (!width || !height) return [];
  const anchor = (point: Point) => ({ ticker: point.ticker, x: x(point.days) * width / 100, y: y(point.tem) * height / 100 });
  const markers = [...historical, ...current].map(anchor);
  // With both series available, the current point supplies the only label for the ticker.
  const byTicker = new Map(markers.map(point => [point.ticker, point]));
  const ordered = [...byTicker.values()].sort((a, b) => Number(b.ticker === selected) - Number(a.ticker === selected) || a.x - b.x);
  const occupied: Box[] = markers.map(point => ({ left: point.x - 6, top: point.y - 6, width: 12, height: 12 }));
  return ordered.flatMap(point => {
    const labelWidth = Math.min(width, point.ticker.length * 8 + 4);
    const left = Math.max(0, Math.min(width - labelWidth, point.x - labelWidth / 2));
    const box = [-23, 8, -40, 25, -57, 42].map(offset => ({ left, top: point.y + offset, width: labelWidth, height: labelHeight }))
      .find(candidate => candidate.top >= 0 && candidate.top + candidate.height <= height &&
        occupied.every(other => !overlaps(candidate, other)));
    if (!box) return [];
    occupied.push(box);
    return [{ ticker: point.ticker, box }];
  });
}

export default function CurveChart({ current, historical, comparisonName, selected, onSelect }: {
  current: Point[]; historical: Point[]; comparisonName?: string; selected: string; onSelect: (ticker: string) => void;
}) {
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
  const data = [
    { name: "Actual", style: "actual", points: current, fit: logFit(current) },
    ...(comparisonName ? [{ name: comparisonName, style: "historical", points: historical, fit: logFit(historical) }] : []),
  ];
  const all = data.flatMap(series => [...series.points, ...series.fit]);
  if (!all.length) return <p className="ct-curve-empty">La curva aparecerá cuando haya TEM calculadas.</p>;
  const axis = dayAxis([...current, ...historical].map(point => point.days));
  const minimum = Math.min(...all.map(point => point.tem));
  const maximum = Math.max(...all.map(point => point.tem));
  const padding = Math.max((maximum - minimum) * 0.12, 0.05);
  const minTEM = minimum - padding, maxTEM = maximum + padding;
  const x = (days: number) => (days - axis.start) / (axis.end - axis.start) * 100;
  const y = (tem: number) => 100 - (tem - minTEM) / (maxTEM - minTEM) * 100;
  const yieldTicks = Array.from({ length: 5 }, (_, tick) => minTEM + tick * (maxTEM - minTEM) / 4);
  const labels = tickerLabels(current, historical, selected, size.width, size.height, x, y);

  return <figure className="ct-curve-figure">
    <div className="ct-curve-chart">
      <div className="ct-curve-y-axis" aria-hidden="true">
        {yieldTicks.map(tem => <span key={tem} style={{ top: position(y(tem)) }}>{format.format(tem)} %</span>)}
      </div>
      <div className="ct-curve-plot" ref={plot}>
        <svg role="group" aria-labelledby={id}>
          <title id={id}>TEM bruta por días corridos al vencimiento</title>
          <g className="ct-curve-axes" aria-hidden="true">
            <rect width="100%" height="100%" />
            {yieldTicks.map(tem => <line key={tem} x1="0" x2="100%" y1={position(y(tem))} y2={position(y(tem))} />)}
            {axis.ticks.map(days => <line key={days} x1={position(x(days))} x2={position(x(days))} y1="0" y2="100%" />)}
          </g>
          <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {data.map(({ style, fit }) => fit.length > 0 &&
              <polyline key={style} className={`ct-curve-fit ct-curve-${style}`}
                points={fit.map(point => `${x(point.days)},${y(point.tem)}`).join(" ")} vectorEffect="non-scaling-stroke" />)}
          </svg>
          {data.map(({ name, style, points }) => <g key={style} className={`ct-curve-${style}`}>
            {points.map(({ ticker, days, tem }) => {
              const label = `${ticker} · ${name} · ${format.format(days)} días · TEM ${format.format(tem)} %`;
              return <g className="ct-curve-point" key={ticker} role="button" aria-label={label}
                aria-pressed={selected === ticker} tabIndex={0}
                onClick={() => onSelect(ticker)} onKeyDown={event => {
                  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(ticker); }
                }}>
                <title>{label}</title>
                <svg x={position(x(days))} y={position(y(tem))} width="1" height="1" aria-hidden="true">
                  <circle className="ct-curve-hit" r={10} />
                  {style === "actual" ? <circle className="ct-curve-mark" r={4.5} /> : <path className="ct-curve-mark" d="M0 -5 5 0 0 5 -5 0Z" />}
                </svg>
              </g>;
            })}
          </g>)}
        </svg>
        <div className="ct-curve-ticker-labels" aria-hidden="true">
          {labels.map(({ ticker, box }) => <span key={ticker} data-selected={ticker === selected}
            style={{ left: box.left, top: box.top, width: box.width }}>{ticker}</span>)}
        </div>
      </div>
      <div className="ct-curve-x-axis" aria-hidden="true">
        {axis.ticks.map(days => <span key={days} style={{ left: position(x(days)) }}>{days}</span>)}
      </div>
      <div className="ct-curve-x-title">Días corridos desde liquidación T+1</div>
    </div>
    <figcaption>
      <span className="ct-curve-key ct-curve-actual">● Actual</span>
      {comparisonName && <span className="ct-curve-key ct-curve-historical">◆ {comparisonName}</span>}
      <span>Líneas · ajuste logarítmico</span>
    </figcaption>
  </figure>;
}
