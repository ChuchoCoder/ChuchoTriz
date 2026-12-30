import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import ToolbarIcon from "../ToolbarIcon";
import { installToolStyles } from "../toolStyles";
import { shortDate, signed } from "./BasesPlot";
import { indexVolume, metricAt, spotPosition, visibleSides, volumePeriod, withToday, type Bar, type Metric, type Period, type Side, type VolumeRow } from "./basisVolumeModel";
import { marketDay } from "../ratios/dailyRatioHistory";
import type { Contract, Snapshot } from "./market";
import type { useBasisHistory } from "./useBasisHistory";
import styles from "./BasisVolume.css?inline";
installToolStyles(styles);

const format = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3, useGrouping: "always" });
const decimal = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const number = (value?: number) => value === undefined ? "—" : format.format(value);
const clock = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", hourCycle: "h23", hour: "2-digit", minute: "2-digit" });
const dateLabel = (session: Period["sessions"][number]) => session.live ? "Hoy" : shortDate(session.day);
const percent = (value?: number) => value === undefined ? "—" : decimal.format(value) + "%";
const share = (value?: number, total?: number) => percent(value && total ? 100 * value / total : undefined);
const range = (bar?: Bar) => bar && bar.low !== undefined && bar.low === bar.high ? "s/r" : percent(bar?.range);
const describe = (bar?: Bar) => !bar ? "Sin datos" :
  (bar.live ? "Último " : "Cierre ") + number(bar.close) + " · Mín. " + number(bar.low) + " · Máx. " + number(bar.high) +
  " · Rango " + range(bar) + " · Vol. " + number(bar.volume);
const labels = { call: "Calls", put: "Puts", both: "Ambos" };
const views = [["profile", "Perfil", "volume"], ["map", "Mapa", "heatmap"], ["mirror", "Espejo", "mirror"]] as const;
type Mode = typeof views[number][0];
type SelectDetail = (strike: number, day?: number) => void;
const sizes = [1, 5, 10, 20, 24, 60];

type Props = {
  setMounted: (mounted: boolean) => void;
  includeToday: boolean; setIncludeToday: (value: boolean) => void; snapshot?: Snapshot;
  toolbar?: HTMLElement | null; selectors: ReactNode;
  underlyingId: string; symbol: string; expiration: string; contracts: readonly Contract[]; ambiguous: boolean;
  history: ReturnType<typeof useBasisHistory>; issue?: string; refresh: () => void;
};

export default function BasisVolume(props: Props) {
  const { setMounted } = props;
  useEffect(() => {
    setMounted(true);
    return () => setMounted(false);
  }, [setMounted]);
  const [mode, setMode] = useState<Mode>("profile");
  const [side, setSide] = useState<Side>("both");
  const [metric, setMetric] = useState<Metric>("volume");
  const [size, setSize] = useState(20);
  const [numbers, setNumbers] = useState(false);
  const chooseSide = (value: Side) => {
    if (value === "both") setMetric("volume");
    setSide(value);
  };
  const chooseMetric = useCallback((value: Metric) => {
    if (value !== "volume" && side === "both") setSide("call");
    setMetric(value);
  }, [side]);
  const nav = <div className="ct-bases-segment" role="group" aria-label="Vistas de volumen">
      {views.map(([key, label, icon]) => <button key={key} type="button" aria-pressed={key === mode}
        onClick={() => setMode(key)}><ToolbarIcon name={icon} size={14} />{label}</button>)}
  </div>;
  return <section className="ct-bases ct-volume" aria-label="Volumen por base">
    {props.toolbar ? createPortal(nav, props.toolbar) : nav}
    <ChainVolume key={JSON.stringify([props.underlyingId, props.expiration])}
      {...props} {...{ mode, setMode, side, chooseSide, metric, chooseMetric, size, setSize, numbers, setNumbers }} />
  </section>;
}

function ChainVolume({ underlyingId, symbol, contracts, ambiguous, history, issue, refresh, selectors, includeToday, setIncludeToday, snapshot,
  mode, setMode, side, chooseSide, metric, chooseMetric, size, setSize, numbers, setNumbers }: Props & {
    mode: Mode; setMode: (mode: Mode) => void; side: Side; chooseSide: (side: Side) => void;
    metric: Metric; chooseMetric: (metric: Metric) => void; size: number; setSize: (size: number) => void;
    numbers: boolean; setNumbers: (show: boolean) => void;
  }) {
  const [until, setUntil] = useState<number>();
  const [strike, setStrike] = useState<number>();
  const [pickedDay, setPickedDay] = useState<number>();
  const [single, setSingle] = useState(false);
  const [folded, setFolded] = useState(false);
  const [dual, setDual] = useState(true);
  const [sort, setSort] = useState<Sort>("strike");
  const today = snapshot && marketDay(snapshot.capturedAt);
  const closed = useMemo(() => indexVolume(contracts, underlyingId, history.data, today), [contracts, underlyingId, history.data, today]);
  const index = useMemo(() => withToday(closed, snapshot), [closed, snapshot]);
  const period = useMemo(() => volumePeriod(index, side, size, until), [index, side, size, until]);
  const { rows, sessions, kinds } = period;
  const last = sessions[0];
  const selected = sessions.find(s => s.day === pickedDay);
  const day = selected ?? last;
  const byDay = mode === "profile" && single && !!selected;
  const summary = useMemo(() => byDay ? volumePeriod(index, side, 1, day.day) : period, [byDay, index, side, day, period]);
  const { totals, total } = summary;
  const reference = summary.sessions[0];
  const focus = rows.find(row => row.strike === (strike ?? reference?.atm)) ?? rows[Math.floor(rows.length / 2)];
  const showDay = useCallback((day: number) => {
    setPickedDay(day);
    setSingle(true);
    setFolded(false);
  }, []);
  const select = useCallback<SelectDetail>((strike, day) => {
    setStrike(strike);
    if (day !== undefined) showDay(day);
    else {
      setSingle(false);
      setPickedDay(undefined);
    }
    setMode("profile");
  }, [setMode, showDay]);
  const message = issue || history.issue || (history.loading ? `Leyendo volumen de Matriz… ${history.loaded}/${contracts.length} series`
    : !contracts.length ? "Sin bases comparables para este vencimiento."
    : index.missingVolume ? "Volumen parcial. Se excluyeron datos sin precio o volumen válido."
    : index.incomplete ? "Volumen parcial. Falló la lectura de una o más series."
    : ambiguous ? "Volumen parcial. Se excluyeron bases con más de un contrato del mismo tipo."
    : !last && until !== undefined ? "Sin ruedas hasta esa fecha. Elegí otra fecha de cierre."
    : !last ? "Sin ruedas operadas en los últimos 60 días." : "");
  return <>
    <div className="bv-controls">
      {selectors}
      {reference && <b className="bv-spot" title={(reference.live ? "Último de " : "Cierre de ") + symbol + " al " + shortDate(reference.day)}>{number(reference.underlying?.close)}</b>}
      <div className="ct-bases-segment" role="group" aria-label="Tipo de opción">
        {(["both","call","put"] as const).map(kind => <button type="button" key={kind}
          aria-pressed={side === kind} onClick={() => chooseSide(kind)}>
          <span className="bv-side-swatch" data-side={kind} aria-hidden="true" />{labels[kind]}
        </button>)}
      </div>
      <label>Ruedas<select aria-label="Ruedas" value={size} onChange={event => setSize(Number(event.target.value))}>
        {sizes.map(n => <option key={n} value={n}>{n === 60 ? "Todas" : n}</option>)}
      </select></label>
      <button type="button" aria-pressed={includeToday} title="Sumar la rueda parcial de hoy. Se actualiza cada minuto mientras Volumen está visible."
        onClick={() => { setUntil(undefined); setIncludeToday(!includeToday); }}>Incluir hoy</button>
      {includeToday && <small className="bv-live" title="Hora de lectura de Matriz · Argentina">
        {snapshot ? (last?.live ? "Hoy parcial · " : "Hoy sin datos · ") + clock.format(snapshot.capturedAt) : issue ? "Hoy no disponible" : "Leyendo hoy…"}
      </small>}
      <label>Hasta<select aria-label="Hasta" value={last?.day ?? ""} disabled={!index.sessions.length} onChange={event => {
        const value = Number(event.target.value);
        const live = index.sessions.some(s => s.live && s.day === value);
        setIncludeToday(live);
        setUntil(live ? undefined : value);
      }}>
        {!last && <option value="" disabled>{until === undefined ? "—" : shortDate(until)}</option>}
        {index.sessions.map(s => <option value={s.day} key={s.day}>{s.live ? "Hoy" : shortDate(s.day) + "/" + new Date(s.day).getUTCFullYear() % 100}</option>)}
      </select></label>
      {reference && <div className="bv-summary" title={"Volumen informado por Matriz, sin multiplicar por el tamaño de contrato. — sin datos."}>
        <span>Vol. {reference.live || ambiguous || index.incomplete || index.missingVolume ? "parcial" : "total"} <b>{number(total)}</b></span>
        {kinds.map(kind => <span className={kind} key={kind}>{labels[kind]} <b>{number(totals[kind])}</b>
          {side === "both" && <small> {share(totals[kind], total)}</small>}</span>)}
        <span className="bv-extra">{!byDay && shortDate(sessions[sessions.length-1].day) + " – "}{dateLabel(reference)} · {rows.length} bases</span>
      </div>}
      <button type="button" disabled={history.loading} aria-label="Actualizar volumen" title="Actualizar catálogo y volumen"
        onClick={refresh}><ToolbarIcon name="refresh" size={14} /></button>
    </div>
    {message && <div className="ct-bases-status" role="status">{message}</div>}
    {last && focus && <div className="bv-content">
      <Pane active={mode === "profile"}>
        {!folded && <Profile period={summary} strike={focus.strike} select={setStrike} />}
        <DailyTable {...{ period, summary, focus, symbol, folded, setFolded, showDay, byDay, setSingle }}
          select={setStrike} day={day} highlight={byDay || !!selected} />
      </Pane>
      <Pane active={mode === "map"}>
        <VolumeMap {...{ period, side, metric, chooseMetric, numbers, setNumbers, symbol, select }} closedRows={closed.rows} strike={focus.strike} />
      </Pane>
      <Pane active={mode === "mirror"}>
        <Mirror {...{ period, select, sort, setSort, dual, setDual }} strike={focus.strike} />
      </Pane>
    </div>}
  </>;
}

// Only mount a visited view. Keep its DOM for fast returns, but don't update
// hidden tables when the strike, metric or period changes in another view.
const Pane = memo(function Pane({ active, children }: { active: boolean; children: ReactNode }) {
  const [visited, setVisited] = useState(active);
  if (!active && !visited) return null;
  if (!visited) setVisited(true);
  return <div className="bv-pane" hidden={!active}>{children}</div>;
}, (previous, next) => !previous.active && !next.active);

function scale(max: number) {
  const unit = 10 ** Math.floor(Math.log10(max || 1));
  return [1,1.2,1.6,2,2.4,3,4,5,6,8,10].map(n => n * unit).find(n => n >= max) ?? max;
}
const baseTip = (row: VolumeRow, period: Period) => ["Base " + number(row.strike) + " · Total " + number(row.total),
  ...period.kinds.map(kind => (row[kind]?.symbol ?? labels[kind]) + " · " + number(row.amounts[kind]) +
    " · " + row.counts[kind] + "/" + period.sessions.length + " ruedas")].join("\n");

const Profile = memo(function Profile({ period, strike, select }: { period: Period; strike: number; select: SelectDetail }) {
  const { rows, kinds, sessions, max } = period;
  const limit = scale(max);
  const peaks = kinds.map(kind => rows.reduce((a,b) => (b.amounts[kind] ?? 0) > (a.amounts[kind] ?? 0) ? b : a));
  const left = spotPosition(rows, sessions[0].underlying?.close);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current, selected = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (box && selected && box.scrollWidth > box.clientWidth)
      box.scrollLeft = selected.offsetLeft - (box.clientWidth - selected.clientWidth) / 2;
  }, [strike, rows.length]);
  if (!max) return <div className="ct-bases-status">Sin volumen informado para esta selección.</div>;
  return <div className="bv-profile" ref={ref}>
    <div className="bv-plot" style={{ minWidth: rows.length * 15 }}>
      {[0,1,2,3,4].map(i => <div key={i} className="bv-tick" style={{ bottom: i * 25 + "%" }}><span>{number(limit*i/4)}</span></div>)}
      {left !== undefined && <div className="bv-spot-line" style={{ left: left + "%" }} />}
      {rows.map(row => <button type="button" className="bv-strike" key={row.strike} aria-pressed={row.strike === strike}
        title={baseTip(row, period)} aria-label={"Base " + number(row.strike) + " · " + number(row.total)}
        onClick={() => select(row.strike)}>
        {kinds.map((kind,i) => {
          const volume = row.amounts[kind];
          if (!volume) return null;
          const peak = peaks[i] === row && (!i || Math.abs(rows.indexOf(peaks[0])-rows.indexOf(row)) > 2 ||
            Math.abs(volume - (peaks[0].amounts[kinds[0]] ?? 0)) > limit * .22);
          return <i key={kind} className={kind} style={{ height: 100 * volume / limit + "%" }}>{peak && <b>{number(volume)}</b>}</i>;
        })}
        <em>{number(row.strike)}</em>
      </button>)}
    </div>
  </div>;
});

function RangeCell({ bar, kind }: { bar?: Bar; kind?: "call" | "put" }) {
  return <td data-side={kind} title={describe(bar) + "\nPosición del cierre entre mínimo y máximo. s/r indica precio único."}>
    {bar?.range !== undefined && <span className="bv-rail"><i style={{ left: bar.range + "%" }} /></span>}{range(bar)}
  </td>;
}

const DailyTable = memo(function DailyTable({ period, summary, focus, symbol, select, folded, setFolded, day, showDay, byDay, setSingle, highlight }: {
  period: Period; summary: Period; focus: VolumeRow; symbol: string; select: SelectDetail; folded: boolean; setFolded: (folded: boolean) => void;
  day: Period["sessions"][number]; showDay: (day: number) => void; byDay: boolean; setSingle: (single: boolean) => void; highlight: boolean;
}) {
  const { rows, sessions, kinds } = period;
  const activeDay = byDay ? day.day : undefined;
  const i = rows.indexOf(focus);
  const amount = summary.rows[i];
  const peak = kinds.map(kind => Math.max(1, ...sessions.map(s => focus[kind]?.bars.get(s.day)?.volume ?? 0)));
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const target = box.querySelector<HTMLElement>("tr[data-focus=true]");
    box.scrollTop = target ? target.offsetTop - box.clientHeight / 2 : 0;
  }, [focus.strike, day.day, highlight]);
  return <div className="bv-card bv-daily">
    <div className="bv-head">
      <button type="button" onClick={() => setFolded(!folded)} title="Mostrar u ocultar el gráfico">
        <ToolbarIcon name="volume" size={14} />{folded ? "Ver perfil" : "Ocultar"}</button>
      <div className="ct-bases-segment" role="group" aria-label="Período del perfil">
        <button type="button" aria-pressed={!byDay} onClick={() => setSingle(false)}>Acumulado</button>
        <button type="button" aria-pressed={byDay} onClick={() => showDay(day.day)}
          title="Elegí otra fecha en la tabla">Rueda · {dateLabel(day)}</button>
      </div>
      <div className="ct-bases-segment">
        <button type="button" aria-label="Base anterior" disabled={!i} onClick={() => select(rows[i-1].strike)}>‹</button>
        <label>Base<select aria-label="Base" value={focus.strike} onChange={event => select(Number(event.target.value))}>
          {rows.map(row => <option key={row.strike} value={row.strike}>{number(row.strike)}</option>)}
        </select></label>
        <button type="button" aria-label="Base siguiente" disabled={i === rows.length-1} onClick={() => select(rows[i+1].strike)}>›</button>
      </div>
      {kinds.map(kind => <span className={kind} key={kind}>{focus[kind]?.symbol ?? labels[kind]} <b>{number(amount.amounts[kind])}</b>
        {!byDay && <small> · {focus.counts[kind]}/{sessions.length} ruedas</small>}</span>)}
      <span className="bv-right">Total <b>{number(amount.total)}</b> <small>{share(amount.total, summary.total)} {byDay ? "de la rueda" : "del período"}</small></span>
    </div>
    <div ref={ref} className="bv-scroll">
      <table aria-label="Volumen por rueda" style={{ "--bv-count": sessions.length+1 } as CSSProperties}>
        <thead><tr><th>Fecha</th><th>{symbol}</th><th>Var. %</th><th>Rango %</th>
          {kinds.map(kind => <SideHeader kind={kind} key={kind} live={sessions[0]?.live} />)}
        </tr></thead>
        <tbody>{sessions.map(s => <tr key={s.day} data-focus={highlight && s.day === day.day} data-live={s.live}
          onClick={() => s.day === activeDay ? setSingle(false) : showDay(s.day)}>
          <th><button type="button" className="bv-date" title={s.day === activeDay ? "Volver a Acumulado" : "Ver la distribución de esta rueda"}
            aria-pressed={s.day === activeDay}>{dateLabel(s)}</button></th><td>{number(s.underlying?.close)}</td>
          <td className={s.change === undefined ? "" : s.change < 0 ? "bv-down" : "bv-up"}>{signed(s.change)}{s.change !== undefined && "%"}</td>
          <RangeCell bar={s.underlying} />
          {kinds.map((kind,j) => {
            const bar = focus[kind]?.bars.get(s.day);
            return <SideCells key={kind} bar={bar} kind={kind} peak={peak[j]} />;
          })}
        </tr>)}</tbody>
      </table>
    </div>
  </div>;
});

function SideHeader({ kind, live }: { kind: "call" | "put"; live: boolean }) {
  return <><th className={kind}>{kind === "call" ? "Call" : "Put"} · {live ? "Últ. / Cierre" : "Cierre"}</th><th>Volumen</th><th>Rango %</th></>;
}

function SideCells({ bar, kind, peak }: { bar?: Bar; kind: "call" | "put"; peak: number }) {
  return <><td className="bv-price" title={describe(bar)}>{number(bar?.close)}</td>
    <td className="bv-volume">{bar?.volume && <i className={kind} style={{ width: 95 * bar.volume / peak + "%" }} />}{number(bar?.volume)}</td>
    <RangeCell bar={bar} kind={kind} /></>;
}

const metrics = { volume: "Volumen", close: "Cierre", range: "Rango %" };

function VolumeLegend({ max, scale }: { max: number; scale: number }) {
  const marks: { value: number; position: number }[] = [];
  for (let value = 10 ** Math.floor(Math.log10(max)); value >= 1 && marks.length < 2; value /= 10) {
    const position = Math.log1p(value) / scale;
    if (position < .17) break;
    if (position > .84 || (marks.length && marks[0].position - position < .20)) continue;
    marks.unshift({ value, position });
  }
  return <span className="bv-volume-legend" role="img"
    aria-label={`Escala logarítmica de volumen nominal de 0 a ${number(max)}`}>
    <span aria-hidden="true">0</span>
    <span className="bv-legend-track" aria-hidden="true">
      <i className="bv-gradient" />
      {marks.map(({ value, position }) => <span className="bv-legend-mark" key={value} data-value={value}
        style={{ left: position * 100 + "%" }}>{number(value)}</span>)}
    </span>
    {max > 0 && <span aria-hidden="true">{number(max)}</span>}
  </span>;
}

type MapRows = ReturnType<typeof indexVolume>["rows"];
// Stable closed sessions skip rendering on a live tick unless the shared
// color scale changes. The current row always gets the new snapshot.
const VolumeMapRow = memo(function VolumeMapRow({ session, rows, side, metric, numbers, scale, select }: {
  session: Period["sessions"][number]; rows: MapRows; side: Side; metric: Metric;
  numbers: boolean; scale: number; select: SelectDetail;
}) {
  const { day, underlying, change, atm, live } = session;
  return <tr data-live={live}>
    <th>{live ? "Hoy" : shortDate(day)}</th><td title={describe(underlying)}>{number(underlying?.close)}</td>
    <td className={change === undefined ? "" : change < 0 ? "bv-down" : "bv-up"}>{signed(change)}{change !== undefined && "%"}</td>
    <td title={describe(underlying)}>{range(underlying)}</td>
    {rows.map(row => {
      const value = metricAt(row, day, side, metric);
      const strength = value === undefined ? 0 : (metric === "volume" ? Math.log1p(value) : value) / scale;
      const label = metric === "range" && side !== "both" ? range(row[side]?.bars.get(day)) : number(value);
      return <td key={row.strike}><button type="button" aria-label={shortDate(day) + " · " + number(row.strike) + " · " + label}
        data-atm={row.strike === atm} data-strong={strength > .57} onClick={() => select(row.strike, day)}
        onMouseEnter={e => { e.currentTarget.title = [shortDate(day) + " · Base " + number(row.strike),
          ...visibleSides(side).map(kind => (row[kind]?.symbol ?? labels[kind]) + " · " + describe(row[kind]?.bars.get(day)))].join("\n"); }}
        style={value === undefined ? undefined : { "--heat": (metric === "volume" ? 100 * strength : 8 + 92 * strength) + "%" } as CSSProperties}>
        {numbers ? label : value === undefined ? label === "s/r" ? label : "·" : null}
      </button></td>;
    })}
  </tr>;
});

const VolumeMap = memo(function VolumeMap({ period, closedRows, side, metric, chooseMetric, numbers, setNumbers, symbol, strike, select }: {
  period: Period; closedRows: MapRows; side: Side; metric: Metric; chooseMetric: (metric: Metric) => void;
  numbers: boolean; setNumbers: (value: boolean) => void; symbol: string; strike: number; select: SelectDetail;
}) {
  const { rows, sessions } = period;
  const scaleSide = metric === "volume" ? "both" : side;
  const max = useMemo(() => {
    if (metric === "range") return 100;
    let peak = 0;
    for (const { day } of sessions) for (const row of rows)
      peak = Math.max(peak, metricAt(row, day, scaleSide, metric) ?? 0);
    return peak;
  }, [rows, sessions, scaleSide, metric]);
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    const active = el?.querySelector<HTMLElement>("thead [aria-pressed=true]");
    if (el && active && el.scrollWidth > el.clientWidth) {
      const frozen = el.querySelector("th[colspan]")?.clientWidth ?? 0;
      el.scrollLeft = active.offsetLeft - (el.clientWidth + frozen - active.clientWidth)/2;
    }
  }, [numbers, strike, rows.length]);
  const log = metric === "volume";
  const scale = (log ? Math.log1p(max) : max) || 1;
  return <div className="bv-card" data-map={side} data-metric={metric}>
    <div className="bv-head"><strong>Por rueda</strong>
      <div className="ct-bases-segment">{(Object.keys(metrics) as Metric[]).map(key =>
        <button type="button" key={key} aria-pressed={metric === key} onClick={() => chooseMetric(key)}>
          {key === "close" && sessions[0]?.live ? "Últ. / Cierre" : metrics[key]}
        </button>)}</div>
      <button type="button" aria-pressed={numbers} onClick={() => setNumbers(!numbers)} aria-label="Valores">123 · Valores</button>
      <small>{side === "both" ? "Calls + Puts" : labels[side]}</small>
      <span className="bv-right bv-spot" title="Base más cercana al precio del subyacente en cada rueda">□ ATM</span>
      <small>Escala {log ? "logarítmica" : "lineal"}</small>
      {log ? <VolumeLegend max={max} scale={scale} />
        : <span>0 <i className="bv-gradient" /> {number(max)}{metric === "range" && "%"}</span>}
    </div>
    <div className="bv-scroll" ref={box}>
      <table className="bv-map" data-values={numbers} aria-label="Mapa de volumen por base"
        style={{ "--bv-count": sessions.length, minWidth: 224 + rows.length * (numbers ? 66 : 15) } as CSSProperties}>
        <colgroup><col /><col /><col /><col /><col span={rows.length} /></colgroup>
        <thead><tr><th>Fecha</th><th>{symbol}</th><th>Var. %</th><th>Rango %</th>
          {rows.map(row => <th key={row.strike}><button type="button" title={baseTip(row,period)} aria-pressed={row.strike === strike}
            onClick={() => select(row.strike)}>{number(row.strike)}</button></th>)}</tr>
          <tr><th colSpan={4}>Volumen total por base</th>{rows.map(row => <th key={row.strike}>
            <button type="button" title={baseTip(row,period)} onClick={() => select(row.strike)}>{number(row.total)}</button></th>)}</tr>
        </thead>
        <tbody>{sessions.map(session => <VolumeMapRow key={session.day} session={session}
          rows={session.live ? rows : closedRows} {...{ side, metric, numbers, scale, select }} />)}</tbody>
      </table>
    </div>
  </div>;
});

type Sort = "volume" | "strike" | "days";
const Mirror = memo(function Mirror({ period, strike, select, sort, setSort, dual, setDual }: {
  period: Period; strike: number; select: SelectDetail; sort: Sort; setSort: (value: Sort) => void;
  dual: boolean; setDual: (dual: boolean) => void;
}) {
  const { sessions, rows, kinds, max, totals } = period;
  const sorted = useMemo(() => sort === "strike" ? rows : [...rows].sort((a,b) =>
    (sort === "days" ? b.wheels - a.wheels : 0) || (b.total ?? 0) - (a.total ?? 0)), [sort, rows]);
  const mid = Math.ceil(rows.length/2);
  const groups = dual && rows.length > 1 ? [sorted.slice(0,mid), sorted.slice(mid)] : [sorted];
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;
    const focus = sort === "strike" && container.querySelector<HTMLElement>("tr[data-focus=true]");
    container.scrollTop = focus ? focus.offsetTop - container.clientHeight/2 : 0;
  }, [sort, dual, strike]);
  function cells(row: VolumeRow, kind: "call" | "put") {
    if (!kinds.includes(kind)) return null;
    const value = row.amounts[kind];
    const parts = [
      <td key="count">{row.counts[kind]}/{sessions.length}</td>,
      <td className="bv-part" key="share">{share(value, totals[kind])}</td>,
      <td className={kind} key="bar"><div className="bv-meter"><span>{number(value)}</span>
        {value && <i style={{ "--bar": 100 * value / max + "%" } as CSSProperties} />}</div></td>,
    ];
    return kind === "put" ? parts.reverse() : parts;
  }
  return <div className="bv-card">
    <div className="bv-head"><strong>Participación por base</strong>
      <span className="bv-spot" title="Base más cercana al último precio del período">◆ ATM</span>
      <small>Ruedas con datos / ruedas seleccionadas</small>
      <div className="ct-bases-segment bv-right">{[true,false].map(split =>
        <button key={String(split)} type="button" aria-pressed={dual === split} onClick={() => setDual(split)}>
          {split ? "Dos tablas" : "Una tabla"}</button>)}</div>
      <label>Ordenar por<select aria-label="Ordenar por" value={sort} onChange={e => setSort(e.target.value as Sort)}>
        <option value="strike">Base ↑</option><option value="volume">Volumen ↓</option><option value="days">Ruedas con datos ↓</option>
      </select></label>
    </div>
    <div className="bv-scroll bv-mirror" ref={ref} data-dual={groups.length > 1}
      style={{ "--bv-count": groups[0].length+1 } as CSSProperties}>
      {groups.map((group,i) => <table aria-label={"Participación por base " + (i+1)} key={i}>
        <thead><tr>
          {kinds.includes("call") && <><th>Ruedas</th><th className="bv-part">% Calls</th><th className="call">Calls</th></>}
          <th className="bv-middle">Base</th>
          {kinds.includes("put") && <><th className="put">Puts</th><th className="bv-part">% Puts</th><th>Ruedas</th></>}
          <th>Total</th><th className="bv-share">% total</th>
        </tr></thead>
        <tbody>{group.map(row => <tr key={row.strike} title={baseTip(row,period)} data-focus={row.strike === strike}
          onClick={() => select(row.strike)}>
          {cells(row,"call")}
          <th className="bv-middle"><button type="button" className={row.strike === sessions[0].atm ? "bv-spot" : undefined}>
            {row.strike === sessions[0].atm && "◆ "}{number(row.strike)}</button></th>
          {cells(row,"put")}
          <td><b>{number(row.total)}</b></td><td className="bv-share">{share(row.total,period.total)}</td>
        </tr>)}</tbody>
      </table>)}
    </div>
  </div>;
});
