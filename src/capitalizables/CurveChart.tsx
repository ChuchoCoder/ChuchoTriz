import { useId } from "react";
import { logFit, type Point } from "./model";

const format = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
const position = (value: number) => `${value}%`;

export default function CurveChart({ current, historical, selected, onSelect }: {
  current: Point[]; historical: Point[]; selected: string; onSelect: (ticker: string) => void;
}) {
  const id = useId();
  const data = [
    { name: "Actual", style: "actual", points: current, fit: logFit(current) },
    { name: "Histórica", style: "historical", points: historical, fit: logFit(historical) },
  ];
  const all = data.flatMap(series => [...series.points, ...series.fit]);
  if (!all.length) return <p className="ct-curve-empty">La curva aparecerá cuando haya TEM calculadas.</p>;
  const maxDays = Math.max(...all.map(point => point.days));
  const step = Math.max(1, Math.ceil(maxDays / 5));
  const lastTick = step * 5;
  const minimum = Math.min(...all.map(point => point.tem));
  const maximum = Math.max(...all.map(point => point.tem));
  const padding = Math.max((maximum - minimum) * 0.12, 0.05);
  const minTEM = minimum - padding, maxTEM = maximum + padding;
  const x = (days: number) => days / lastTick * 100;
  const y = (tem: number) => 100 - (tem - minTEM) / (maxTEM - minTEM) * 100;
  const yieldTicks = Array.from({ length: 5 }, (_, tick) => minTEM + tick * (maxTEM - minTEM) / 4);
  const dayTicks = Array.from({ length: 6 }, (_, tick) => tick * step);

  return <figure className="ct-curve-figure">
    <div className="ct-curve-chart">
      <div className="ct-curve-y-axis" aria-hidden="true">
        {yieldTicks.map(tem => <span key={tem} style={{ top: position(y(tem)) }}>{format.format(tem)} %</span>)}
      </div>
      <div className="ct-curve-plot">
        <svg role="group" aria-labelledby={id}>
          <title id={id}>TEM bruta por días corridos al vencimiento</title>
          <g className="ct-curve-axes" aria-hidden="true">
            {yieldTicks.map(tem => <line key={tem} x1="0" x2="100%" y1={position(y(tem))} y2={position(y(tem))} />)}
            {dayTicks.map(days => <line key={days} x1={position(x(days))} x2={position(x(days))} y1="0" y2="100%" />)}
          </g>
          <svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            {data.map(({ style, fit }) => fit.length > 0 &&
              <polyline key={style} className={`ct-curve-fit ct-curve-${style}`}
                points={fit.map(point => `${x(point.days)},${y(point.tem)}`).join(" ")} vectorEffect="non-scaling-stroke" />)}
          </svg>
          {data.map(({ name, style, points }) => <g key={style} className={`ct-curve-${style}`}>
            {points.map(({ ticker, days, tem }) => {
              const label = `${ticker} · ${name} · ${days} días · TEM ${format.format(tem)} %`;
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
      </div>
      <div className="ct-curve-x-axis" aria-hidden="true">
        {dayTicks.map(days => <span key={days} style={{ left: position(x(days)) }}>{days}</span>)}
      </div>
      <div className="ct-curve-x-title">Días corridos desde liquidación T+1</div>
    </div>
    <figcaption>
      <span className="ct-curve-key ct-curve-actual">● Actual</span>
      <span className="ct-curve-key ct-curve-historical">◆ Histórica</span>
      <span>Líneas · ajuste logarítmico</span>
    </figcaption>
  </figure>;
}
