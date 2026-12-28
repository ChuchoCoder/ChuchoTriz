import { useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";

// Reuse the three number formats across all cells and chart points on each tick.
const formats = [0, 1, 2].map(maximumFractionDigits => new Intl.NumberFormat("es-AR", { maximumFractionDigits }));
export const show = (value?: number, digits: 0 | 1 | 2 = 2) =>
  value !== undefined && Number.isFinite(value) ? formats[digits].format(value) : "—";
export const signed = (value?: number) => value === undefined || !Number.isFinite(value) ? "—" : (value > 0 ? "+" : "") + show(value);
export const percent = (value?: number) => value === undefined ? "—" : show(value, 1) + "%";
export const isoDate = (day: number) => new Date(day).toISOString().slice(0, 10);
export const shortDate = (day: number) => isoDate(day).slice(5).split("-").reverse().join("/");
export const maturityLabel = (value: string) => value.slice(6) + "/" + value.slice(4, 6) + "/" + value.slice(0, 4);

export interface PlotPoint {
  x: number; y?: number; bid?: number; ask?: number; label?: string; live?: boolean;
}

type PlotConfig = {
  selectedSeries?: number;
  level?: { value: number; label: string };
  focus?: number; reference?: PlotPoint[]; spot?: number; minZero?: boolean;
  formatX(value: number): string; formatY(value: number): string; onSelect(value: number): void;
};

export function useBasesHeight(ref: RefObject<HTMLDivElement | null>, enabled = true) {
  useLayoutEffect(() => {
    if (!enabled) return;
    const element = ref.current;
    const viewport = element?.closest<HTMLElement>(".ct-tools-embedded .ct-sim");
    if (!element || !viewport) return;
    const target = element;
    const frame = viewport;
    function fit() {
      if (!target.clientWidth || !frame.clientHeight) return;
      const offset = target.getBoundingClientRect().top - frame.getBoundingClientRect().top + frame.scrollTop;
      const height = Math.max(180, Math.floor(frame.clientHeight - offset - 12)) + "px";
      if (target.style.getPropertyValue("--bases-available-height") !== height)
        target.style.setProperty("--bases-available-height", height);
    }
    fit();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fit);
    observer.observe(frame);
    observer.observe(target);
    return () => observer.disconnect();
  }, [enabled, ref]);
}

function pathFor(points: readonly PlotPoint[], x: (value: number) => number, y: (value: number) => number) {
  let pen = false;
  return points.map(point => {
    if (point.live || point.y === undefined) { pen = false; return ""; }
    const command = pen ? "L" : "M"; pen = true;
    return command + x(point.x) + " " + y(point.y);
  }).join(" ");
}

export default function BasesPlot({ active, label, series, children, config }: {
  active: boolean; label: string; series: readonly PlotPoint[][]; children?: ReactNode; config: PlotConfig;
}) {
  const host = useRef<HTMLDivElement>(null);
  useBasesHeight(host, active);
  const [size, setSize] = useState({ width: 540, height: 320 });
  const [hover, setHover] = useState<number>();
  useLayoutEffect(() => {
    if (!active) return;
    const element = host.current;
    if (!element) return;
    function measure() {
      if (!element) return;
      const width = element.clientWidth, height = element.clientHeight;
      if (width > 0 && height > 0) setSize(previous =>
        previous.width === width && previous.height === height ? previous : { width, height });
    }
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [active]);
  const points = series.flat();
  const xs = [...new Set(points.map(point => point.x))].sort((a,b) => a-b);
  const ys = [...points, ...(config.reference ?? [])].flatMap(point =>
    [point.y, point.bid, point.ask].filter((value): value is number => value !== undefined && Number.isFinite(value)));
  if (config.level) ys.push(config.level.value);
  const left = 48, top = 16, right = Math.max(left + 20, size.width - 25), bottom = Math.max(top + 25, size.height - 26);
  const minX = Math.min(xs[0] ?? 0, config.spot ?? Infinity), maxX = Math.max(xs.at(-1) ?? 0, config.spot ?? -Infinity);
  const low = config.minZero || !ys.length ? 0 : Math.min(...ys);
  const high = ys.length ? Math.max(...ys) : 0;
  const step = Math.pow(10, Math.floor(Math.log10(Math.max(high - low, 1)))) / 2;
  const padding = config.minZero ? 0 : Math.max((high - low) * .05, .01);
  const minY = Math.floor((low - padding) / step) * step;
  const maxY = Math.max(minY + step, Math.ceil((high + padding) / step) * step);
  const x = (value: number) => left + (value - minX) / Math.max(maxX - minX, 1) * (right - left);
  const y = (value: number) => bottom - (value - minY) / (maxY - minY) * (bottom - top);
  const maxLabels = Math.max(2, Math.floor((right - left) / 59));
  const tickEvery = Math.max(1, Math.ceil((xs.length - 1) / Math.max(1, maxLabels - 1)));
  const ticks = xs.filter((value,i) => (i % tickEvery === 0 || i === xs.length - 1) &&
    (config.focus === undefined || value === config.focus || Math.abs(x(config.focus) - x(value)) > 35));
  if (config.focus !== undefined && xs.includes(config.focus) && !ticks.includes(config.focus)) ticks.push(config.focus);
  const plottedHover = hover !== undefined && xs.includes(hover) ? hover : undefined;
  const nearest = (event: React.PointerEvent<SVGSVGElement> | React.MouseEvent<SVGSVGElement>) => {
    const pixel = event.clientX - event.currentTarget.getBoundingClientRect().left;
    return xs.reduce<number | undefined>((best, value) => best === undefined || Math.abs(x(value) - pixel) < Math.abs(x(best) - pixel) ? value : best, undefined);
  };
  return <div className="ct-bases-plot" ref={host}>
    {children}
    {ys.length > 0 ? <svg width={size.width} height={size.height} viewBox={"0 0 " + size.width + " " + size.height}
      role="img" aria-label={label} onPointerMove={event => setHover(nearest(event))} onPointerLeave={() => setHover(undefined)}
      onClick={event => { const value = nearest(event); if (value !== undefined) config.onSelect(value); }}>
      {Array.from({ length: 5 }, (_, index) => minY + (maxY - minY) * index / 4).map(value => <g key={value}>
        <line className="ct-bases-gridline" x1={left} x2={right} y1={y(value)} y2={y(value)} />
        <text x={left - 6} y={y(value)} textAnchor="end" dominantBaseline="middle">{config.formatY(value)}</text>
      </g>)}
      {config.spot !== undefined && <g><line className="ct-bases-spot-line" x1={x(config.spot)} x2={x(config.spot)} y1={top} y2={bottom} />
        <text x={Math.min(right - 85, x(config.spot) + 5)} y={top + 12}>Suby. {show(config.spot, 0)}</text></g>}
      {config.focus !== undefined && xs.includes(config.focus) && <g className="ct-bases-focus">
        <rect x={x(config.focus) - 8} y={top} width={16} height={bottom - top} />
        <line x1={x(config.focus)} x2={x(config.focus)} y1={top} y2={bottom} />
      </g>}
      {plottedHover !== undefined && plottedHover !== config.focus && <line className="ct-bases-spot-line" x1={x(plottedHover)} x2={x(plottedHover)} y1={top} y2={bottom} />}
      {ticks.map(value => <text key={value} className={value === config.focus ? "ct-bases-focus-label" : undefined}
        x={x(value)} y={bottom + 17} textAnchor="middle">{config.formatX(value)}</text>)}
      {!!config.reference?.length && <path className="ct-bases-reference" d={pathFor(config.reference, x, y)} />}
      {config.level && <line className="ct-bases-level" x1={left} x2={right} y1={y(config.level.value)} y2={y(config.level.value)}>
        <title>{config.level.label} · {config.formatY(config.level.value)}</title>
      </line>}
      {series.map((line, index) => <g key={index} data-series={index} data-selected={config.selectedSeries === index || undefined}>
        <path className="ct-bases-series-line" d={pathFor(line, x, y)} />
        {line.map(point => <g key={point.x}>
          {point.ask !== undefined && point.bid !== undefined && <line className="ct-bases-whisker"
            x1={x(point.x)} x2={x(point.x)} y1={y(point.ask)} y2={y(point.bid)} />}
          {point.y !== undefined && <circle className={point.live ? "ct-bases-live-dot"
            : point.x === config.focus ? "ct-bases-selected-dot" : "ct-bases-dot"}
            cx={x(point.x)} cy={y(point.y)} r={point.x === config.focus ? 5.5 : point.live ? 4 : 2.8} />}
        </g>)}
      </g>)}
    </svg> : <p className="ct-bases-no-plot">Sin datos para graficar.</p>}
    {plottedHover !== undefined && ys.length > 0 && <div className="ct-bases-plot-tip">
      <b>{config.formatX(plottedHover)}</b>{series.map((line,index) => {
        const point = line.find(item => item.x === plottedHover);
        return <span key={index}>{point?.label ? point.label + " · " : ""}{point?.y === undefined ? "Sin dato" : config.formatY(point.y)}</span>;
      })}
    </div>}
  </div>;
}
