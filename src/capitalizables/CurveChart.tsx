import { useId } from "react";
import { logFit, type Point } from "./model";

const width = 760, height = 300;
const left = 78, right = width - 28, top = 24, bottom = height - 50;
const format = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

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
  const x = (days: number) => left + days / lastTick * (right - left);
  const y = (tem: number) => bottom - (tem - minTEM) / (maxTEM - minTEM) * (bottom - top);

  return <figure className="ct-curve-figure">
    <svg viewBox={`0 0 ${width} ${height}`} role="group" aria-labelledby={id}>
      <title id={id}>TEM bruta por días corridos al vencimiento</title>
      <g className="ct-curve-axes" aria-hidden="true">
        {Array.from({ length: 5 }, (_, tick) => {
          const tem = minTEM + tick * (maxTEM - minTEM) / 4, ordinate = y(tem);
          return <g key={tick}><line x1={left} x2={right} y1={ordinate} y2={ordinate} />
            <text x={left - 9} y={ordinate + 4} textAnchor="end">{format.format(tem)} %</text></g>;
        })}
        {Array.from({ length: 6 }, (_, tick) => {
          const days = tick * step, abscissa = x(days);
          return <g key={tick}><line x1={abscissa} x2={abscissa} y1={top} y2={bottom} />
            <text x={abscissa} y={bottom + 19} textAnchor="middle">{days}</text></g>;
        })}
        <text x={(left + right) / 2} y={height - 7} textAnchor="middle">Días corridos desde liquidación T+1</text>
      </g>
      {data.map(({ name, style, points, fit }) => <g key={style} className={`ct-curve-${style}`}>
        {fit.length > 0 && <polyline className="ct-curve-fit" points={fit.map(point => `${x(point.days)},${y(point.tem)}`).join(" ")} aria-hidden="true" />}
        {points.map(({ ticker, days, tem }) => {
          const label = `${ticker} · ${name} · ${days} días · TEM ${format.format(tem)} %`;
          return <g className="ct-curve-point" key={ticker} transform={`translate(${x(days)} ${y(tem)})`}
            role="button" aria-label={label} aria-pressed={selected === ticker} tabIndex={0}
            onClick={() => onSelect(ticker)} onKeyDown={event => {
              if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onSelect(ticker); }
            }}>
            <title>{label}</title>
            <circle className="ct-curve-hit" r={13} />
            {style === "actual" ? <circle className="ct-curve-mark" r={5} /> : <path className="ct-curve-mark" d="M0 -6 6 0 0 6 -6 0Z" />}
          </g>;
        })}
      </g>)}
    </svg>
    <figcaption>
      <span className="ct-curve-key ct-curve-actual">● Actual</span>
      <span className="ct-curve-key ct-curve-historical">◆ Histórica</span>
      <span>Líneas · ajuste logarítmico</span>
    </figcaption>
  </figure>;
}
