import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { addDays, chartPriceRange, curve, dateDay, daysToExpiry, expirySummary, initialSimulation, Leg, MAX_LEGS,
  newLeg, numeric, openRollContracts, parseSignedQuantity, parseSimulation, resultAt, entryFees, rollFees, simulationLegs, Simulation,
  standardDeviationLevels, Strategy, underlyingExposure, validOptionTicketValues } from "./model";
import { useBrokerFees } from "../brokerFees";
import { equityOptionRight, optionRight, optionPercent, rightsPercent } from "../intradayMarketFees";
import simulatorStyles from "./OptionsSimulator.css?inline";
import metricsStyles from "./OptionsMetrics.css?inline";
import chainStyles from "./MarketChain.css?inline";
import { installToolStyles } from "../toolStyles";
import DeferredTool from "../DeferredTool";
import MarketChain, { SignedQuantityInput, type LoadRadar } from "./MarketChain";
import ToolbarIcon from "../ToolbarIcon";
import { preloadOptionTicket } from "../Matriz";
import { cocosMatrizOrigin } from "../matrizHost";
import { formatExpiryDays, formatOptionAmount, formatOptionExpiry, formatOptionInput, formatOptionNumber, formatOptionVolatility } from "./format";
import { adjustStrategyQuantity, adjustStrategyWidth, setStrategyPrice, shiftStrategyStrikes, strategyPriceReferences, type StrikeMarket } from "./strategyAdjustments";
import { PositionAccountingConflict, savePositionAccounting, saveUnderlyingCost, signedPositionQuantity, validHistoricalPremium } from "./positionStorage";
import { optionTicketRestriction, useCaucionMarket, type Contract } from "./market";
import { caucionReferenceLabel } from "./caucionRate";

installToolStyles([simulatorStyles, metricsStyles, chainStyles].join("\n"));

// A native double click delivers two click events: 1 + 9 makes ten in total.
const quantityClickSteps = (detail: number) => detail > 0 && detail % 2 === 0 ? 9 : 1;
const PRICE_SLIDER_STEPS = 200;
const simulatorViews = [
  { id: "build", label: "Armado", icon: "build" },
  { id: "analysis", label: "Análisis", icon: "analysis" },
  { id: "bases", label: "Entre bases", icon: "curve" },
  { id: "operations", label: "Operaciones", icon: "copy" },
] as const;
type SimulatorView = typeof simulatorViews[number]["id"];
const loadOptionsBases = () => import("./OptionsBases");
const loadOptionsOperations = () => import("../OptionsOperations");

function Field({ label, value, onChange, type = "number", slider, ...attributes }: {
  label: string; value: string; onChange(value: string): void; type?: "number" | "date"; min?: string; max?: string; title?: string; slider?: ReactNode;
}) {
  const id = useId();
  const field = <input id={id} aria-label={label} type={type} value={value}
    step={type === "number" ? "any" : undefined} onChange={event => onChange(event.target.value)} {...attributes} />;
  return <div className="ct-sim-field"><label htmlFor={id}>{label}</label>
    {slider ? <div className="ct-sim-field-with-slider">{slider}{field}</div> : field}
  </div>;
}

function ScenarioSlider({ label, min, max, value, format, onChange }: {
  label: string; min: number; max: number; value: number; format(value: number): string; onChange(value: number): void;
}) {
  const position = Math.min(max, Math.max(min, Math.round(Number.isFinite(value) ? value : 0)));
  return <input type="range" aria-label={label} aria-valuetext={format(position)} min={min} max={max} step={1}
    value={position} disabled={max === min} onChange={event => onChange(event.target.valueAsNumber)} />;
}

function EditableLegValue({ label, value, onChange, className = "", formatValue = formatOptionNumber, valueDescription, inputMode = "decimal" }: {
  label: string; value: string; onChange(value: string): void; className?: string;
  formatValue?(value: number): string;
  valueDescription?: string;
  inputMode?: "decimal" | "text";
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const control = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const original = useRef(value);
  const returnFocus = useRef(false);
  useEffect(() => {
    if (editing) {
      control.current?.focus();
      control.current?.select();
    } else if (returnFocus.current) {
      returnFocus.current = false; button.current?.focus();
    }
  }, [editing]);
  const display = value.trim() === "" ? "—" : Number.isFinite(numeric(value)) ? formatValue(numeric(value)) : value;
  const finish = (focus: boolean) => { returnFocus.current = focus; setEditing(false); };
  const keyDown = (event: React.KeyboardEvent) => {
    if (event.key !== "Enter" && event.key !== "Escape") return;
    event.preventDefault(); event.stopPropagation();
    if (event.key === "Escape") onChange(original.current);
    finish(true);
  };
  return <span className={`ct-sim-editable ${className}`} onKeyDown={editing ? keyDown : undefined}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) finish(false); }}>
    {editing ? <input ref={control} data-ct-inline-editor aria-label={label} value={draft} inputMode={inputMode}
      onChange={event => { setDraft(event.target.value); onChange(event.target.value); }} />
      : <button ref={button} type="button" className="ct-sim-cell-value" aria-label={`Editar ${label}`} aria-description={`Valor actual: ${valueDescription ?? display}`}
        title={`${label}: ${valueDescription ?? display} · Clic para editar`} onClick={() => { original.current = value; setDraft(value); setEditing(true); }}>{display}</button>}

  </span>;
}

function StrategyPriceControl({ input, market, entry, maxProfit, maxLoss, onChange }: {
  input: Simulation; market?: StrikeMarket; entry?: number; maxProfit?: number; maxLoss?: number; onChange(position: number): void;
}) {
  const pricingInput = useMemo(() => input.position ? { ...input, costs: input.adjustmentCosts ?? "0" } : input, [input]);
  const references = useMemo(() => strategyPriceReferences(pricingInput, market), [pricingInput, market]);
  const total = references.ok ? references.currentTotal : entry;
  const span = references.ok ? references.natural.total - references.opposite.total : 0;
  const position = references.ok && total !== undefined && span > 0 ? (references.natural.total - total) / span : 0;
  const fmt = (amount: number) => formatOptionAmount(amount, input.currency);
  const text = (amount: number | undefined) => amount === undefined ? "—" : `${amount < 0 ? "Crédito" : amount > 0 ? "Débito" : "Neutra"} ${fmt(Math.abs(amount))} ${input.currency}`;
  const compactText = (amount: number | undefined) => amount === undefined ? "—" : `${fmt(Math.abs(amount))} ${amount < 0 ? "cr" : amount > 0 ? "db" : "neutro"}`;
  const marker = Math.max(0, Math.min(100, position * 100));
  const tone = total === undefined || total === 0 ? "var(--sim-muted)" : total < 0 ? "var(--sim-profit)" : "var(--sim-loss)";
  const costs = numeric(pricingInput.costs);
  const factor = numeric(input.multiplier);
  const naturalGross = references.ok ? references.natural.total - costs - entryFees(input.legs, factor, input.entryFeePercent, references.natural.premiums) : 0;
  const oppositeGross = references.ok ? references.opposite.total - costs - entryFees(input.legs, factor, input.entryFeePercent, references.opposite.premiums) : 0;
  const credit = naturalGross < 0 && oppositeGross < 0;
  const debit = naturalGross > 0 && oppositeGross > 0;
  return <section className="ct-sim-strategy-price" aria-label="Precio total de entrada de la estrategia">
    <header><strong aria-label={input.position ? "Crédito o débito de los ajustes" : "Crédito o débito de la estrategia"} title="Precio total de entrada">{text(total)}</strong>
      {!input.position && ([ ["profit", "Ganancia", maxProfit], ["loss", "Pérdida", maxLoss] ] as const).map(([kind, label, amount]) =>
        <div key={kind} className={`ct-sim-max-${kind}`} aria-label={`${label} máxima del armado al vencimiento`}><span>{label} máx.</span>
          <strong title={amount === Infinity ? `${label} ilimitada` : `${label} máxima al vencimiento`}>
            {amount === undefined ? "—" : amount === Infinity ? "∞" : `${fmt(amount)} ${input.currency}`}</strong></div>)}</header>
    <div className="ct-sim-price-bar" style={{ "--ct-entry-color": tone } as React.CSSProperties}>
      <div className="ct-sim-price-rail" aria-hidden="true"><i style={{ left: `${Math.min(50, marker)}%`, width: `${total === undefined || !references.ok ? 0 : Math.abs(marker - 50)}%` }} />
        <b /><b /><b /></div>
      <input type="range" aria-label="Precio de entrada de la estrategia" min="0" max="100" step="1" disabled={!references.ok || span <= 0}
        value={marker} aria-valuetext={text(total)} onChange={event => onChange(Number(event.target.value) / 100)} />
      {([ ["natural", "Natural", 0], ["mid", "Mid", .5], ["opposite", "Opuesto", 1] ] as const).map(([key, label, value]) => {
        const amount = references.ok ? references[key].total : undefined;
        const caption = key === "mid" ? "MID" : key === "natural" ? credit ? "BID (NAT)" : debit ? "ASK (NAT)" : "NATURAL"
          : credit ? "ASK (OPP)" : debit ? "BID (OPP)" : "OPUESTO";
        return <button key={key} type="button" aria-label={`Tomar precio ${label} de la estrategia`} aria-description={text(amount)} disabled={!references.ok}
          aria-pressed={references.ok && total !== undefined && Math.abs(position - value) < 1e-8}
          title={`${label}: ${text(amount)}`} onClick={() => onChange(value)}><span>{caption}</span><strong>{compactText(amount)}</strong></button>;
      })}
    </div>
    {!references.ok && <p className="ct-sim-hint" role="status">{references.reason}</p>}
    {references.ok && total !== undefined && (position < -1e-8 || position > 1 + 1e-8) && <p className="ct-sim-hint">La entrada fijada está fuera de las referencias actuales.</p>}
    {costs > 0 && <p className="ct-sim-hint">Incluye gastos de entrada: {fmt(costs)} {input.currency}.</p>}
  </section>;
}

function PositionCosts({ input, onCosts, onRealized, onNominals, onUnderlyingCost, onReset, onEdit, saveStatus, compact }: {
  input: Simulation; onCosts(value: string): void; onRealized(value: string): void; onReset(): void;
  onNominals(value: string): void; onUnderlyingCost(value: string): void;
  onEdit?(): void; saveStatus: { message: string; error?: boolean }; compact: boolean;
}) {
  const nominalsId = useId();
  if (!input.position) return null;
  const { reportedAt, capturedAt, underlying, nominalOverride, underlyingUnavailable } = input.position;
  const exposure = underlyingExposure(input.position);
  const reportDateAhead = reportedAt !== undefined && capturedAt !== undefined && reportedAt > capturedAt + 300000;
  const reset = <button type="button" className="ct-tool-icon-button" onClick={onReset} title="Descarta el borrador y habilita otro subyacente o vencimiento.">
    <ToolbarIcon name="new" />Nueva simulación
  </button>;
  const status = <small role="status" aria-label="Guardado de datos históricos">{input.position.storage ? saveStatus.message : "Edición manual en este borrador."}</small>;
  const report = <>
    {reportedAt !== undefined && <small>Reporte de Matriz · {new Date(reportedAt).toLocaleString("es-AR")}</small>}
    {reportDateAhead && <small>Consulta local · {new Date(capturedAt).toLocaleString("es-AR")}. La fecha informada por Matriz es posterior a la consulta.</small>}
  </>;
  return <section className={compact ? "ct-sim-position ct-sim-position-inline" : "ct-sim-card ct-sim-position"} aria-label="Posición actual y costos históricos">
    {!compact && <div className="ct-sim-section-heading"><h3>Posición actual</h3>
      {onEdit && <button type="button" onClick={onEdit}>Editar posición en la cadena</button>}
      {reset}</div>}
    <div className="ct-sim-position-costs">
      {underlying && exposure && <>
        <div className="ct-sim-field ct-sim-position-nominals"><label htmlFor={nominalsId}>Nominales de {input.underlying}{nominalOverride && " · Borrador"}</label>
          <SignedQuantityInput id={nominalsId} label="Nominales del subyacente" value={String(exposure.quantity)} onCommit={onNominals}
            title={`Cantidad entera con signo. Recargar tenencia recupera los nominales de Matriz${reportedAt !== undefined ? ` (${formatOptionNumber(underlying.quantity)})` : ""}.`} /></div>
        {!!exposure.quantity && <Field label="Costo promedio por nominal" value={exposure.averageCost} onChange={onUnderlyingCost} min="0" max="1000000000"
          title={nominalOverride ? `Costo por unidad en ${input.currency} para esta cantidad del borrador.` : `Costo histórico por unidad en ${input.currency}.`} />}
      </>}
      <Field label="Gastos de la posición" value={input.costs} onChange={onCosts} title="Cargos adicionales que todavía no están incluidos en las primas." />
      <Field label="Resultado realizado neto" value={input.realized ?? ""} onChange={onRealized} title="Ganancia o pérdida de cierres anteriores, neta de sus propios gastos." />
    </div>
    {underlyingUnavailable && <small role="status">Nominales de {input.underlying} sin verificar. Revisá el reporte de Matriz y recargá la tenencia.</small>}
    {!!underlying?.quantity && underlying.costStorageUnavailable && <small role="status">El costo del subyacente queda solo en este borrador.</small>}
    {compact ? <>{reset}<details className="ct-sim-position-info"><summary title="Reporte de Matriz y estado de guardado">Info</summary>
      <div>{report}{!saveStatus.error && status}</div>
    </details>{saveStatus.error && status}</> : <>
      <p className="ct-sim-hint">Gastos adicionales al costo. Realizado neto de sus gastos, positivo o negativo.</p>
      {report}{status}
    </>}
  </section>;
}

function ScenarioButtons({ label, value, options, onChange, numericValues = false }: {
  label: string; value: string; options: { label: string; value: string; disabled?: boolean }[];
  onChange(value: string): void; numericValues?: boolean;
}) {
  const labelId = useId();
  const selected = options.findIndex(option => numericValues ? Math.abs(numeric(value) - numeric(option.value)) < 1e-8 : value === option.value);
  return <div className="ct-sim-scenario-buttons" role="group" aria-labelledby={labelId}><span id={labelId}>{label}</span><div>
    {options.map((option, index) => <button key={option.label} type="button" aria-label={`${label} ${option.label}`}
      aria-pressed={selected === index} disabled={option.disabled} onClick={() => onChange(option.value)}>
      {option.label}
    </button>)}
  </div></div>;
}

const MIN_CHART_ZOOM = -6;
const SCENARIO_CHANGES = Array.from({ length: 25 }, (_, index) => index * 2 - 24);
const scenarioArsPrice = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function scenarioPriceAt(spot: number, factor: number) {
  return factor === 1 ? spot : Number((spot * factor).toPrecision(15));
}

function hasTheoreticalResult(strategy: Strategy) {
  return strategy.years === 0 || strategy.legs.every(leg => leg.openContracts === 0 ||
    (Number.isFinite(strategy.rate) && Number.isFinite(leg.volatility)));
}

type DeviationReference = ReturnType<typeof standardDeviationLevels>;

function ScenarioResults({ strategy, currency, scenarioDate, deviations }: {
  strategy: Strategy; currency: string; scenarioDate: string; deviations: DeviationReference;
}) {
  const heading = useId();
  const hasTheory = hasTheoreticalResult(strategy);
  const move = deviations?.move ?? 0;
  const resultCell = (value: number) => {
    if (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER) return <td>—</td>;
    return <td className={value > 0 ? "ct-sim-profit" : value < 0 ? "ct-sim-loss" : undefined}>{formatOptionAmount(value, currency)}</td>;
  };
  return <section className="ct-sim-scenario-results" aria-labelledby={heading}>
    <h4 id={heading}>Resultados por precio</h4>
    <div className="ct-sim-scenario-scroll" role="region" aria-labelledby={heading} tabIndex={0}>
      <table>
        <caption className="ct-sim-sr">Variación respecto del precio de referencia. Teórico al {scenarioDate}.
          {move > 0 && " Verde hasta ±1σ, amarillo entre ±1σ y ±2σ, rojo fuera de ±2σ."}
        </caption>
        <thead><tr><th scope="col">Var. %</th><th scope="col">Precio ({currency})</th>
          <th scope="col">Al vencimiento</th><th scope="col">Teórico</th></tr></thead>
        <tbody>{SCENARIO_CHANGES.map(change => {
          const price = scenarioPriceAt(strategy.spot, 1 + change / 100);
          if (price > 1e9) return null;
          const distance = strategy.spot * (Math.abs(change) / 100);
          const band = change === 0 ? "spot" : distance <= move ? "sigma-one"
            : distance <= 2 * move ? "sigma-two" : move > 0 ? "outside-sigma" : undefined;
          const label = band === "spot" ? "Precio de referencia" : band === "sigma-one" ? "Dentro de ±1σ"
            : band === "sigma-two" ? "Entre ±1σ y ±2σ" : band === "outside-sigma" ? "Fuera de ±2σ" : undefined;
          return <tr key={change} data-band={band}>
            <th scope="row" title={label}>{change > 0 ? "+" : ""}{change}%</th>
            <td>{currency === "ARS" ? scenarioArsPrice.format(price) : formatOptionAmount(price)}</td>
            {resultCell(resultAt(strategy, price, "expiry"))}
            {resultCell(hasTheory ? resultAt(strategy, price, "theoretical") : NaN)}
          </tr>;
        })}</tbody>
      </table>
    </div>
  </section>;
}

function ResultsChart({ strategy, currency, scenarioDate, selectedPrice, onPriceChange, zoom, fullRange, outOfRange, onZoom, deviations, compact = false }: {
  strategy: Strategy; currency: string; scenarioDate: string; selectedPrice: number; onPriceChange(price: number): void;
  zoom: number; fullRange: boolean; outOfRange: boolean; onZoom(value: number): void;
  deviations: DeviationReference; compact?: boolean;
}) {
  const gradientId = useId().replace(/:/g, "");
  const points = useMemo(() => curve(strategy), [strategy]);
  const svg = useRef<SVGSVGElement>(null);
  const [{ width, measuredHeight }, setDimensions] = useState({ width: 900, measuredHeight: 240 });
  const clamp = (value: number) => Math.max(strategy.rangeMin, Math.min(strategy.rangeMax, value));
  const price = selectedPrice;
  const fmt = (amount: number) => formatOptionAmount(amount, currency);
  const cursorVisible = price >= strategy.rangeMin && price <= strategy.rangeMax;
  const height = compact ? 190 : measuredHeight, left = width < 500 ? 64 : 92, right = width < 500 ? 12 : 24, top = 20, bottom = compact ? 26 : 38;
  const hasTheory = hasTheoreticalResult(strategy);
  const toolbar = <div className="ct-sim-chart-toolbar"><div className="ct-sim-legend"><span><i className="ct-sim-expiry-key" /> {compact ? "Vencimiento" : "Al vencimiento"}</span>
    {hasTheory && <span title={`Teórico · ${scenarioDate}`}><i className="ct-sim-theory-key" /> {compact ? "Teórico" : `Teórico · ${scenarioDate}`}</span>}
    {!compact && deviations && deviations.move > 0 && <><span><i className="ct-sim-sigma-one-key" /> ±1σ</span><span><i className="ct-sim-sigma-two-key" /> ±2σ</span></>}</div>
    <div className="ct-sim-chart-zoom" role="group" aria-label="Zoom del eje de precios">
      <button type="button" aria-label="Ampliar rango de precios" title={fullRange ? "Límite del rango alcanzado" : "Ampliar rango de precios"} disabled={fullRange} onClick={() => onZoom(zoom + 1)}><ToolbarIcon name="minus" size={14} /></button>
      <button type="button" aria-label="Acercar rango de precios" title="Acercar rango de precios" disabled={zoom <= MIN_CHART_ZOOM} onClick={() => onZoom(zoom - 1)}><ToolbarIcon name="plus" size={14} /></button>
      <button type="button" title="Volver al rango inicial de precios" disabled={zoom === 0} onClick={() => onZoom(0)}>Ajustar</button>
    </div>
  </div>;
  const values = points.flatMap(point => hasTheory ? [point.expiry, point.theoretical] : [point.expiry]);
  const expiryResult = resultAt(strategy, price, "expiry"), theoreticalResult = resultAt(strategy, price, "theoretical");
  const drawable = [...values, expiryResult, ...(hasTheory ? [theoreticalResult] : [])]
    .every(value => Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER);
  useEffect(() => {
    const chart = svg.current;
    if (!chart) return;
    const resize = ({ width, height }: { width: number; height: number }) => {
      if (width <= 0) return;
      const next = { width: Math.max(260, Math.round(width)), measuredHeight: compact ? 240 : Math.max(240, Math.round(height)) };
      setDimensions(previous => previous.width === next.width && previous.measuredHeight === next.measuredHeight ? previous : next);
    };
    resize(chart.getBoundingClientRect());
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(entries => resize(entries[0].contentRect));
    observer.observe(chart); return () => observer.disconnect();
  }, [compact, drawable]);
  if (!drawable)
    return <>{toolbar}<p role="alert">El resultado supera la precisión admitida. Reducí el rango, las cantidades, el plazo o las tasas.</p></>;
  const minValue = Math.min(0, ...values), maxValue = Math.max(0, ...values);
  const padding = Math.max(1, (maxValue - minValue) * .1);
  const low = minValue - padding, high = maxValue + padding;
  const x = (value: number) => left + (value - strategy.rangeMin) / (strategy.rangeMax - strategy.rangeMin) * (width - left - right);
  const y = (value: number) => top + (high - value) / (high - low) * (height - top - bottom);
  const tickStep = (strategy.rangeMax - strategy.rangeMin) / 4;
  const tickDecimals = Math.max(2, Math.ceil(-Math.log10(tickStep)));
  const zeroOffset = (y(0) - top) / (height - top - bottom);
  const pnlGradientId = `${gradientId}-pnl`;
  const path = (mode: "expiry" | "theoretical") => points.map((point, index) => `${index ? "L" : "M"}${x(point.price)},${y(point[mode])}`).join(" ");
  const area = `${path("expiry")} L${x(strategy.rangeMax)},${y(0)} L${x(strategy.rangeMin)},${y(0)} Z`;
  const pointerPrice = (event: { currentTarget: SVGSVGElement; clientX: number }) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return clamp(strategy.rangeMin + ((event.clientX - rect.left) / rect.width * width - left) / (width - left - right) * (strategy.rangeMax - strategy.rangeMin));
  };
  return <>
    {toolbar}
    {!hasTheory && <p role="status" className="ct-sim-hint">{!Number.isFinite(strategy.rate)
      ? "Teórico no disponible: caución sin dato reciente. Podés usar una tasa manual en Supuestos de valuación."
      : compact ? "Teórico no disponible: falta VI." : "Teórico no disponible: completá la VI de cada pata en Análisis → VI por pata. El resultado al vencimiento no necesita VI."}</p>}
    <svg ref={svg} className="ct-sim-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Resultado de la estrategia según el precio del subyacente"
      onClick={event => onPriceChange(pointerPrice(event))}>
      <title>Resultado total en {currency}. Hacé clic o tocá el gráfico para fijar el precio.</title>
      <desc>Verde indica ganancia y rojo pérdida respecto del eje cero. La curva continua es al vencimiento y la punteada es teórica. Hacé clic o tocá el gráfico para fijar un precio; también podés editar Precio del escenario en Análisis.</desc>
      <defs>
        <linearGradient id={pnlGradientId} gradientUnits="userSpaceOnUse" x1="0" y1={top} x2="0" y2={height - bottom}>
          <stop offset="0" stopColor="var(--sim-profit)" /><stop offset={zeroOffset} stopColor="var(--sim-profit)" />
          <stop offset={zeroOffset} stopColor="var(--sim-loss)" /><stop offset="1" stopColor="var(--sim-loss)" />
        </linearGradient>
        <linearGradient id={gradientId} gradientUnits="userSpaceOnUse" x1="0" y1={top} x2="0" y2={height - bottom}>
          <stop offset="0" stopColor="var(--sim-profit)" stopOpacity=".2" /><stop offset={zeroOffset} stopColor="var(--sim-profit)" stopOpacity=".03" />
          <stop offset={zeroOffset} stopColor="var(--sim-loss)" stopOpacity=".03" /><stop offset="1" stopColor="var(--sim-loss)" stopOpacity=".2" />
        </linearGradient>
      </defs>
      {Array.from({ length: 5 }, (_, index) => {
        const value = low + (high - low) * index / 4;
        return <g key={index}><line x1={left} x2={width - right} y1={y(value)} y2={y(value)} className="ct-sim-grid" />
          {Math.abs(y(value) - y(0)) > 12 && <text x={left - 10} y={y(value) + 4} textAnchor="end">{fmt(value)}</text>}</g>;
      })}
      <path d={area} fill={`url(#${gradientId})`} />
      <line x1={left} x2={width - right} y1={y(0)} y2={y(0)} className="ct-sim-zero" />
      <text className="ct-sim-zero-label" x={left - 10} y={y(0) + 4} textAnchor="end">0</text>
      {deviations && deviations.move > 0 && deviations.levels.filter(level => level.price >= strategy.rangeMin && level.price <= strategy.rangeMax).map(level =>
        <g key={level.sigma} className={`ct-sim-sigma ct-sim-sigma-${Math.abs(level.sigma)}`} aria-label={`${level.sigma > 0 ? "+" : ""}${level.sigma}σ: ${fmt(level.price)} ${currency}`}>
          <title>{level.sigma > 0 ? "+" : ""}{level.sigma}σ: {fmt(level.price)} {currency}</title>
          <line x1={x(level.price)} x2={x(level.price)} y1={top} y2={height - bottom} />
          <text x={Math.max(left + 13, Math.min(width - right - 13, x(level.price)))} y={top + (Math.abs(level.sigma) === 1 ? 11 : 24)} textAnchor="middle">{level.sigma > 0 ? "+" : ""}{level.sigma}σ</text>
        </g>)}
      {strategy.spot >= strategy.rangeMin && strategy.spot <= strategy.rangeMax && <line x1={x(strategy.spot)} x2={x(strategy.spot)} y1={top} y2={height - bottom} className="ct-sim-spot" />}
      {Array.from({ length: 5 }, (_, index) => {
        const value = strategy.rangeMin + tickStep * index;
        return <text key={index} className="ct-sim-price-tick" x={x(value)} y={height - (compact ? 7 : 20)}
          textAnchor={index === 4 ? "end" : "middle"}>{currency === "ARS" && tickStep >= 1 ? fmt(value) : formatOptionNumber(value, tickDecimals)}</text>;
      })}
      <path d={path("expiry")} className="ct-sim-expiry-line" stroke={`url(#${pnlGradientId})`} />
      {hasTheory && <path d={path("theoretical")} className="ct-sim-theory-line" stroke={`url(#${pnlGradientId})`} />}
      {cursorVisible && <><line x1={x(price)} x2={x(price)} y1={top} y2={height - bottom} className="ct-sim-cursor" />
      <circle cx={x(price)} cy={y(expiryResult)} r="4" className="ct-sim-expiry-dot" fill={expiryResult >= 0 ? "var(--sim-profit)" : "var(--sim-loss)"} />
      {hasTheory && <circle cx={x(price)} cy={y(theoreticalResult)} r="4" className="ct-sim-theory-dot" fill={theoreticalResult >= 0 ? "var(--sim-profit)" : "var(--sim-loss)"} />}</>}
      <text x={left} y="14">{compact ? currency : `Resultado · ${currency}`}</text>
      {!compact && <text x={(width + left - right) / 2} y={height - 3} textAnchor="middle">Precio del subyacente · {currency}</text>}
    </svg>
    {!compact && <div className="ct-sim-deviations" aria-label="Referencias de desvío estándar">
      {!deviations ? <span>Desvíos no disponibles: completá la VI de las patas más cercanas al subyacente.</span> : <>
        <span title={`VI promedio por tipo y strike entre las patas más cercanas: ${deviations.strikes.map(fmt).join(" / ")}. Incluye el cambio de VI del escenario. Aproximación: precio de referencia × VI × raíz(días/365).`}>
          Desvíos aprox. · VI ref. {formatOptionVolatility(deviations.volatility * 100)} % · {Math.round(strategy.years * 365)} días restantes</span>
        {([1, 2] as const).map(sigma => <span key={sigma} className={`ct-sim-sigma-${sigma}`}>±{sigma}σ: {fmt(strategy.spot - sigma * deviations.move)} / {fmt(strategy.spot + sigma * deviations.move)} {currency}</span>)}
        {deviations.move === 0 && <span>Los niveles coinciden con el precio de referencia.</span>}
        {deviations.levels.some(level => level.price < strategy.rangeMin || level.price > strategy.rangeMax) && <span>Hay niveles σ fuera del rango visible.</span>}
      </>}
    </div>}
    <div className="ct-sim-inspect">
      <div className="ct-sim-selected-price"><span>{compact ? "Precio" : "Precio fijado"}</span><strong aria-label="Precio fijado">{fmt(price)} {currency}</strong></div>
      <div><span>Al vencimiento</span><output className={expiryResult >= 0 ? "ct-sim-profit" : "ct-sim-loss"}>{fmt(expiryResult)} {currency}</output></div>
      <div title={`Teórico · ${scenarioDate}`}><span>{compact ? "Teórico" : `Teórico · ${scenarioDate}`}</span><output className={theoreticalResult >= 0 ? "ct-sim-profit" : "ct-sim-loss"}>{hasTheory ? `${fmt(theoreticalResult)} ${currency}` : Number.isFinite(strategy.rate) ? "Sin VI" : "Sin tasa"}</output></div>
    </div>
    {!cursorVisible && <p className="ct-sim-hint">El precio evaluado está fuera del rango visible. Ampliá el rango para ubicarlo en el gráfico.</p>}
    {outOfRange && <p className="ct-sim-hint">Hay strikes o equilibrios fuera del rango visible. Usá − para ampliar.</p>}
  </>;
}

export default function OptionsSimulator({ active = true, marketReference = false, operationsOpen, onOperationsChange }: {
  active?: boolean; marketReference?: boolean; operationsOpen?: boolean; onOperationsChange?: (open: boolean) => void;
}) {
  const canOpenBases = location.origin === cocosMatrizOrigin;
  const [simulationView, setSimulationView] = useState<Exclude<SimulatorView, "operations">>("build");
  const [localOperationsOpen, setLocalOperationsOpen] = useState(false);
  const showOperations = operationsOpen ?? localOperationsOpen;
  const view: SimulatorView = showOperations ? "operations" : simulationView;
  const basesActive = active && canOpenBases && view === "bases";
  const [scenarioPoint, setScenarioPoint] = useState<{ context: string; price: string }>();
  const viewport = useRef<HTMLDivElement>(null);
  const volatilityDetails = useRef<HTMLDetailsElement>(null);
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
  const [basesToolbar, setBasesToolbar] = useState<HTMLDivElement | null>(null);
  const loadRadar = useRef<LoadRadar>(null);
  const [input, setInput] = useState<Simulation>(() => ({
    ...initialSimulation(), underlying: "", spot: "", rangeMin: undefined, rangeMax: undefined, legs: [],
  }));
  const [automaticCaucion, setAutomaticCaucion] = useState(true);
  const [chainContext, setChainContext] = useState<{ underlyingCfi?: string; currency?: Simulation["currency"]; version: string; ticketCatalog?: Contract[];
    underlyingId?: string; expiration?: string }>();
  const [ticketNotice, setTicketNotice] = useState("");
  const [loadingTicket, setLoadingTicket] = useState(false);
  const ticketRequest = useRef<AbortController>(undefined);
  useEffect(() => () => ticketRequest.current?.abort(), [active, view]);
  const [usdRate, setUsdRate] = useState("0");
  const [positionMode, setPositionMode] = useState(false);
  const [includePosition, setIncludePosition] = useState(false);
  useEffect(() => { setTicketNotice(""); }, [active, input.legs, positionMode, view]);
  const broker = useBrokerFees();
  const [manualFees, setManualFees] = useState(false);
  // Templates quote the selected chain even when they would replace a manual draft.
  const chainRight = optionRight(chainContext?.underlyingCfi);
  const chainPercent = manualFees || !chainRight ? 0 : optionPercent(broker.rates.options, chainRight);
  const right = input.underlying === "Manual" ? equityOptionRight : chainRight;
  const feePercent = manualFees || !right ? 0 : optionPercent(broker.rates.options, right);
  const pricedInput = useMemo(() => ({ ...input, entryFeePercent: feePercent }), [input, feePercent]);
  const valuationInput = useMemo(() => {
    const base = pricedInput.currency === "USD" ? { ...pricedInput, rate: usdRate } : pricedInput;
    return base.position && (!includePosition || (!base.position.legs.length && !underlyingExposure(base.position)?.quantity && !base.position.underlyingUnavailable))
      ? { ...base, position: undefined, costs: base.adjustmentCosts ?? "0", realized: undefined } : base;
  }, [pricedInput, includePosition, usdRate]);
  const allLegs = useMemo(() => simulationLegs(valuationInput), [valuationInput]);
  const holding = underlyingExposure(valuationInput.position);
  const hasExposure = !!(allLegs.length || holding?.quantity || valuationInput.position?.underlyingUnavailable);
  const rateCurrency = hasExposure ? input.currency : chainContext?.currency ?? input.currency;
  const { supported: caucionSupported, reference: caucion } = useCaucionMarket(active && !showOperations && view !== "bases" &&
    marketReference && automaticCaucion &&
    (rateCurrency === "ARS" || chainContext?.currency === "ARS"));
  const supportsCaucion = marketReference && caucionSupported !== false;
  const useAutomaticCaucion = supportsCaucion && automaticCaucion;
  const rateOverride = useAutomaticCaucion && input.currency === "ARS" ? caucion?.annualRate ?? NaN : undefined;
  const automaticRate = useAutomaticCaucion && rateCurrency === "ARS";
  const [chartZoom, setChartZoom] = useState<{ context: string; level: number }>();
  const [status, setStatus] = useState("");
  const [saveStatus, setSaveStatus] = useState<{ message: string; error?: boolean }>({ message: "" });
  const accountingLegs = input.position?.legs, accountingStorage = input.position?.storage;
  const underlyingAccounting = input.position?.underlying;
  const { costs, realized } = input;
  useEffect(() => {
    const writes = [];
    if (accountingStorage && accountingLegs && (accountingLegs.length || underlyingAccounting?.quantity))
      writes.push(savePositionAccounting(accountingStorage, accountingLegs, costs, realized));
    if (underlyingAccounting?.storage && underlyingAccounting.costEdited)
      writes.push(saveUnderlyingCost(underlyingAccounting.storage, underlyingAccounting.quantity, underlyingAccounting.averageCost));
    if (!writes.length) {
      setSaveStatus({ message: underlyingAccounting?.averageCost ? "Costo del subyacente guardado en este perfil" : "" });
      return;
    }
    let current = true;
    setSaveStatus({ message: "Guardando…" });
    void Promise.all(writes).then(() => { if (current) setSaveStatus({ message: "Guardado en este perfil" }); },
      error => { if (current) setSaveStatus({ error: true, message: error instanceof PositionAccountingConflict
        ? "Otra pestaña guardó cambios. Tus ediciones siguen en este borrador. Usá Nueva simulación y volvé a cargar para recuperar el guardado."
        : "No se pudo guardar. Revisá los valores y el almacenamiento local antes de cerrar." }); });
    return () => { current = false; };
    // Scenarios and proposed adjustments do not change historical accounting.
  }, [accountingStorage, accountingLegs, underlyingAccounting, costs, realized]);
  const [strikeMarket, setStrikeMarket] = useState<StrikeMarket>();
  const menusId = useId();
  const nextId = useRef(3);
  const parsed = useMemo(() => parseSimulation(valuationInput, rateOverride), [valuationInput, rateOverride]);
  const deviations = useMemo(() => parsed.ok ? standardDeviationLevels(parsed.strategy) : undefined, [parsed]);
  const chainDeviations = useMemo(() => {
    const { position } = input;
    if (!positionMode || !position?.legs.length || (includePosition && deviations)) return deviations;
    // The expected move needs prices and IV, so historical accounting can still be incomplete.
    const reference = parseSimulation({ ...input, rate: input.currency === "USD" ? usdRate : input.rate, costs: "0", adjustmentCosts: "0", realized: undefined,
      position: { ...position, underlying: undefined, nominalOverride: undefined, underlyingUnavailable: false, legs: position.legs.map(leg => ({ ...leg, premium: "0" })) } }, rateOverride);
    return reference.ok ? standardDeviationLevels(reference.strategy) : deviations;
  }, [deviations, includePosition, input, positionMode, rateOverride, usdRate]);
  const summary = useMemo(() => parsed.ok ? expirySummary(parsed.strategy) : undefined, [parsed]);
  const days = dateDay(input.expiry) - dateDay(input.valuationDate);
  const midpointDays = Math.floor(days / 2);
  const baseDatesValid = Number.isFinite(days) && days >= 0 && days <= 3650;
  const scenarioContext = JSON.stringify([input.underlying, input.currency, input.expiry, input.spot]);
  const zoom = chartZoom?.context === scenarioContext ? chartZoom.level : 0;
  const chartView = useMemo(() => {
    if (!parsed.ok || !summary) return;
    const { rangeMin, rangeMax, full } = chartPriceRange(parsed.strategy, summary.equilibria, zoom);
    const outside = (price: number) => price < rangeMin || price > rangeMax;
    const outOfRange = parsed.strategy.legs.some(leg => outside(leg.strike)) ||
      summary.equilibria.some(({ from, to }) => outside(from) || (Number.isFinite(to) && outside(to)));
    return { strategy: { ...parsed.strategy, rangeMin, rangeMax }, full, outOfRange };
  }, [parsed, summary, zoom]);
  const manualStrategy = !input.position && input.legs.length > 0 && input.legs.every(leg => !leg.securityId);
  const scenarioPrice = scenarioPoint?.context === scenarioContext ? scenarioPoint.price : input.spot;
  const selectedPrice = numeric(scenarioPrice), spot = numeric(input.spot);
  const priceTarget = (factor: number) => scenarioPriceAt(spot, factor);
  const scenarioPriceValid = Number.isFinite(selectedPrice) && selectedPrice >= 0 && selectedPrice <= 1e9;
  const setScenarioPrice = (price: string) => setScenarioPoint({ context: scenarioContext, price });
  const priceMin = chartView?.strategy.rangeMin ?? 0;
  const priceSpan = chartView ? chartView.strategy.rangeMax - priceMin : 0;
  const priceSliderSteps = priceSpan > 0 ? PRICE_SLIDER_STEPS : 0;
  const sliderPrice = (position: number) => priceMin + priceSpan * position / PRICE_SLIDER_STEPS;
  const remaining = useMemo(() => openRollContracts(valuationInput), [valuationInput]);
  const legVolatilities = allLegs.filter(leg => remaining.get(leg) !== 0)
    .map(leg => numeric(leg.volatility)).filter(Number.isFinite);
  const minVolatilityShift = Math.ceil(Math.max(-50, ...legVolatilities.map(volatility => -volatility)));
  const maxVolatilityShift = Math.floor(Math.min(50, ...legVolatilities.map(volatility => 500 - volatility)));
  const viableVolatilityRange = minVolatilityShift <= maxVolatilityShift;
  const scenarioDay = dateDay(input.scenarioDate) - dateDay(input.valuationDate);
  function changeView(next: SimulatorView) {
    if (next !== "operations") setSimulationView(next);
    if ((next === "operations") !== showOperations) {
      (onOperationsChange ?? setLocalOperationsOpen)(next === "operations");
    }
    if (viewport.current) {
      viewport.current.scrollTop = 0;
      viewport.current.querySelector<HTMLButtonElement>(`[data-view="${next}"]`)?.focus();
    }
  }
  function editPositionInChain() {
    setPositionMode(true);
    changeView("build");
    requestAnimationFrame(() => viewport.current?.querySelector<HTMLElement>(".ct-opt-chain-scroll")?.focus());
  }
  function editPositionVolatility() {
    changeView("analysis");
    const details = volatilityDetails.current;
    if (!details) return;
    details.open = true;
    requestAnimationFrame(() => details.querySelector("summary")?.focus());
  }
  function update(key: keyof Omit<Simulation, "legs">, value: string) {
    setStatus(""); setInput(current => ({ ...current, [key]: value }));
  }
  function updateLeg(id: number, key: keyof Leg, value: string) {
    setStatus(""); setInput(current => id < 0 && current.position ? { ...current,
      position: { ...current.position, legs: current.position.legs.map(leg => leg.id === id ? { ...leg, [key]: value,
        ...(key === "premium" && validHistoricalPremium(value) ? { premiumQuantity: signedPositionQuantity(leg), premiumReviewPending: false } : {}) } : leg) } }
      : { ...current, legs: current.legs.map(leg => leg.id === id ? { ...leg, [key]: value } : leg) });
  }
  function updateQuantity(id: number, value: string) {
    const signed = value.trim().replace(/^−/, "-");
    const contracts = signed.replace(/^[+-]/, "");
    setStatus("");
    setInput(current => ({ ...current, legs: current.legs.map(leg => leg.id === id ? {
      ...leg, contracts, side: numeric(contracts) > 0 ? signed.startsWith("-") ? "sell" : "buy" : leg.side,
    } : leg) }));
  }
  function stepQuantity(id: number, direction: -1 | 1, steps: number) {
    setStatus("");
    setInput(current => ({ ...current, legs: current.legs.map(leg => {
      if (leg.id !== id) return leg;
      const result = adjustStrategyQuantity([leg], direction, steps);
      return result.ok ? result.legs[0] : leg;
    }) }));
  }
  function strategyAdjustment(draft: Simulation, kind: "strike" | "quantity" | "width", direction: -1 | 1, steps = 1) {
    if (kind === "strike") return shiftStrategyStrikes(draft, direction, strikeMarket);
    if (kind === "width") return adjustStrategyWidth(draft, direction, strikeMarket);
    return adjustStrategyQuantity(draft.legs, direction, steps);
  }
  function adjust(kind: "strike" | "quantity" | "width", direction: -1 | 1, steps = 1) {
    setInput(current => {
      const result = strategyAdjustment(current, kind, direction, steps);
      return result.ok ? { ...current, legs: result.legs } : current;
    });
    setStatus(kind === "width" ? "Ancho de la estrategia ajustado."
      : kind === "quantity" ? "Cantidades ajustadas conservando las proporciones de todas las patas."
      : input.legs.some(leg => leg.securityId) ? "Strikes desplazados a bases contiguas. Primas y VI copiadas de esta lectura."
      : "Strikes manuales desplazados un punto; primas y VI conservadas.");
  }
  function changeEntryPrice(position: number) {
    setStatus("");
    setInput(current => {
      const result = setStrategyPrice({ ...current, entryFeePercent: feePercent, costs: current.position ? current.adjustmentCosts ?? "0" : current.costs }, position, strikeMarket);
      return result.ok ? { ...current, legs: result.legs } : current;
    });
  }
  async function loadTicket(contract: Contract, side: Leg["side"], price: number, quantity: number) {
    if (ticketRequest.current || !validOptionTicketValues(price, quantity)) return;
    const request = new AbortController();
    ticketRequest.current = request;
    setLoadingTicket(true);
    setTicketNotice("");
    try {
      await preloadOptionTicket(contract.symbol, price, quantity, request.signal);
      const action = side === "buy" ? "Comprar" : "Vender";
      setTicketNotice(`${contract.symbol} · ${formatOptionNumber(quantity)} a ${formatOptionNumber(price)}. Revisá el Mini Order Form y elegí ${action}.`);
    } catch (error) {
      if (!request.signal.aborted) {
        const reason = error instanceof Error ? error.message : "La carga quedó incompleta.";
        setTicketNotice(`${reason} Revisá los datos del Mini Order Form.`);
      }
    } finally {
      ticketRequest.current = undefined;
      setLoadingTicket(false);
    }
  }
  function legTicketButton(leg: Leg, index: number) {
    const catalog = chainContext?.ticketCatalog;
    const contract = catalog?.find(item => item.id === leg.securityId && item.symbol === leg.symbol &&
      item.currency === input.currency && item.expiration === input.expiry.replaceAll("-", ""));
    const price = numeric(leg.premium);
    const quantity = numeric(leg.contracts);
    const unavailable = contract && catalog ? optionTicketRestriction(contract, catalog)
      : "La pata debe corresponder a un instrumento de la cadena.";
    const invalidValues = !validOptionTicketValues(price, quantity);
    const label = `Cargar ${leg.side === "buy" ? "compra" : "venta"} de la pata ${index + 1} en el Mini Order Form`;
    return <button type="button" className="ct-sim-load-leg" aria-label={label}
      title={unavailable ?? (invalidValues ? "Ingresá un precio positivo y una cantidad entera válida." : label)}
      disabled={!active || loadingTicket || !!unavailable || invalidValues}
      onClick={() => { if (contract && !invalidValues) void loadTicket(contract, leg.side, price, quantity); }}>
      <ToolbarIcon name="loadTicket" />
    </button>;
  }
  const fmt = (amount: number) => formatOptionAmount(amount, input.currency);
  const money = (value: number) => `${fmt(value)} ${input.currency}`;
  const rollCost = rollFees(input.legs, numeric(input.multiplier));
  const estimated = entryFees(input.legs, numeric(input.multiplier), feePercent);
  const feeSummary = <div className="ct-sim-entry-fees"><span className="ct-sim-hint" title="DDMM con IVA y comisión efectiva sobre cada prima nueva. Los rolados mantienen su propia tarifa y la posición histórica conserva sus gastos.">
    {broker.error || (!right ? "Sin tarifa · cargá gastos manuales" : manualFees ? "Gastos manuales" :
      "DDMM " + formatOptionNumber(rightsPercent(right), 4) + "% · ALyC " + formatOptionNumber(broker.rates.options, 6) + "%")}
    {Number.isFinite(estimated) && estimated > 0 && " · " + money(estimated)}
  </span>
    {right && <label title="Usar solo importes ingresados en Análisis y tarifas propias de los rolados">
      <input aria-label="Gastos manuales" type="checkbox" checked={manualFees} onChange={event => setManualFees(event.target.checked)} /> Manual
    </label>}
  </div>;
  const reviewPremium = (id: number) => setInput(current => current.position ? { ...current, position: { ...current.position,
    legs: current.position.legs.map(leg => leg.id === id && validHistoricalPremium(leg.premium)
      ? { ...leg, premiumQuantity: signedPositionQuantity(leg), premiumReviewPending: false } : leg) } } : current);
  function updateNominals(value: string) {
    const quantity = parseSignedQuantity(value);
    setStatus(quantity === undefined ? "Ingresá una cantidad entera válida de nominales." : "");
    if (quantity === undefined) return;
    setInput(current => {
      const { position } = current;
      const original = position?.underlying, exposure = underlyingExposure(position);
      if (!position || !original || !exposure || quantity === exposure.quantity) return current;
      const averageCost = quantity !== 0 && Math.sign(quantity) === Math.sign(exposure.quantity) ? exposure.averageCost : "";
      return { ...current, position: { ...position,
        nominalOverride: quantity === original.quantity ? undefined : { quantity, averageCost } } };
    });
  }
  function updateUnderlyingCost(averageCost: string) {
    setInput(current => {
      const { position } = current;
      if (!position?.underlying || !underlyingExposure(position)?.quantity) return current;
      const next = position.nominalOverride ? { nominalOverride: { ...position.nominalOverride, averageCost } }
        : { underlying: { ...position.underlying, averageCost, costEdited: true } };
      return { ...current, position: { ...position, ...next } };
    });
  }
  const historicalCosts = <PositionCosts input={input} compact={view === "build"}
    onCosts={value => update("costs", value)} onRealized={value => update("realized", value)}
    onNominals={updateNominals} onUnderlyingCost={updateUnderlyingCost}
    saveStatus={saveStatus} onEdit={view === "analysis" ? editPositionInChain : undefined}
    onReset={() => { setInput({ ...initialSimulation(), underlying: "", spot: "", rangeMin: undefined, rangeMax: undefined, legs: [] });
      setUsdRate("0"); setAutomaticCaucion(true); setPositionMode(false); setIncludePosition(false); setChartZoom(undefined); setStatus(""); }} />;
  const chart = !hasExposure ? <p>{input.position && !includePosition
    ? "La posición está excluida. Agregá un ajuste o incluí la posición para calcular resultados."
    : "Armá una estrategia para ver su resultado al vencimiento y teórico."}</p>
    : !parsed.ok ? <div className="ct-sim-errors">
      <div role="alert"><p>Revisá los datos para calcular:</p><ul>{parsed.errors.map((error, index) => <li key={index}>{error}</li>)}</ul></div>
      {parsed.positionCorrections.has("chain") && <button type="button" onClick={editPositionInChain}>Corregir posición</button>}
      {parsed.positionCorrections.has("volatility") && <button type="button" onClick={editPositionVolatility}>Revisar VI de la posición</button>}
    </div>
    : !scenarioPriceValid ? <p role="alert">Ingresá un precio de escenario válido entre 0 y 1000000000.</p>
    : chartView && <ResultsChart strategy={chartView.strategy} currency={input.currency} scenarioDate={input.scenarioDate} selectedPrice={selectedPrice} deviations={deviations}
      zoom={zoom} fullRange={chartView.full} outOfRange={chartView.outOfRange} onZoom={level => setChartZoom({ context: scenarioContext, level })}
      onPriceChange={price => setScenarioPrice(formatOptionInput(price))} compact={view === "build"} />;
  return <div ref={viewport} className="ct-sim" aria-label="Simulador de opciones">
    <div className="ct-sim-topbar" data-compact={view === "bases" ? "" : undefined}><div ref={setToolbarHost} hidden={view === "bases"}
      className={showOperations ? "ct-sim-operation-controls" : "ct-sim-market-controls"} />
    {view === "bases" && <div className="ct-bases-toolbar-host" ref={setBasesToolbar} />}
    {!showOperations && view !== "bases" && <label className="ct-sim-include-position"><input type="checkbox" checked={includePosition}
      onChange={event => setIncludePosition(event.target.checked)} /> Incluir posición actual en Análisis</label>}
    <div className="ct-sim-view-tabs" role="tablist" aria-label="Vistas del simulador" onKeyDown={event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      const current = simulatorViews.findIndex(item => item.id === view);
      const step = event.key === "ArrowLeft" ? -1 : 1;
      const last = simulatorViews.length - 1;
      const next = event.key === "Home" ? 0 : event.key === "End" ? last : (current + step + simulatorViews.length) % simulatorViews.length;
      changeView(simulatorViews[next].id);
    }}>{simulatorViews.map(({ id: key, label, icon }) => <button key={key} type="button" role="tab" data-view={key}
      className="ct-tool-icon-button" id={`${menusId}-${key}-tab`} aria-controls={`${menusId}-${key}-panel`}
      aria-selected={view === key} tabIndex={view === key ? 0 : -1} onClick={() => changeView(key)}><ToolbarIcon name={icon} />{label}</button>)}</div>
    </div>
    <span role="status" className="ct-sim-sr">{status}</span>
    <div id={`${menusId}-bases-panel`} role="tabpanel" aria-labelledby={`${menusId}-bases-tab`} hidden={view !== "bases"}>
      {!canOpenBases && view === "bases" && <div className="ct-sim-bases-restricted" role="status">
        <ToolbarIcon name="alert" size={19} />
        <div>
          <strong>Disponible para usuarios de Cocos Pro</strong>
          <p>Abrí Matriz desde Cocos Pro para consultar Entre bases.</p>
        </div>
      </div>}
      {canOpenBases && <DeferredTool active={basesActive} keepMounted load={loadOptionsBases}
        toolProps={{ active: basesActive, initial: chainContext, toolbar: basesToolbar, hasDraft: input.legs.length > 0,
          onBuild: draft => {
            if (!basesActive || !loadRadar.current) return "Armado no está disponible.";
            const issue = loadRadar.current(draft);
            if (issue) return issue;
            setStatus("");
            setChainContext(undefined);
            changeView("build");
          } }} />}
    </div>
    <div id={`${menusId}-build-panel`} role="tabpanel" aria-labelledby={`${menusId}-build-tab`} hidden={view !== "build"} className="ct-sim-market-layout"><MarketChain ref={loadRadar} feePercent={chainPercent} active={active && view === "build"} toolbar={toolbarHost} input={input} setInput={setInput} onStrikeMarket={setStrikeMarket} onNewStrategy={() => setChartZoom(undefined)}
      onIncludePosition={() => setIncludePosition(true)}
      automaticCaucion={useAutomaticCaucion} caucion={caucion} usdRate={usdRate} onMarketContext={setChainContext}
      loadingTicket={loadingTicket} onLoadTicket={loadTicket}
      deviationReference={chainDeviations} positionMode={positionMode} setPositionMode={setPositionMode} positionAccounting={view === "build" ? historicalCosts : undefined}
      onPremiumChange={(id, value) => updateLeg(id, "premium", value)} onPremiumReview={reviewPremium} />
    <div className="ct-sim-build-summary"><section key={simulationView} className="ct-sim-card ct-sim-legs-card"><div className="ct-sim-leg-toolbar"><h3>{input.position ? "Ajustes simulados" : "Patas"}</h3>
      <div className="ct-sim-quick-adjustments" aria-label="Ajustar toda la estrategia">{([ ["strike", "Strike"], ["quantity", "Cantidad"] ] as const).map(([kind, label]) =>
        <div key={kind} className="ct-sim-adjustment-group" role="group" aria-label={label}><span>{kind === "quantity" ? "Cant." : label}</span><div>{([-1, 1] as const).map(direction => {
          const result = strategyAdjustment(input, kind, direction);
          const action = `${direction < 0 ? "Bajar" : "Subir"} ${kind === "strike" ? "strikes" : "cantidades"} de toda la estrategia`;
          return <button key={direction} type="button" aria-label={action} disabled={!result.ok} onClick={event => adjust(kind, direction, kind === "quantity" ? quantityClickSteps(event.detail) : 1)}
            title={result.ok ? kind === "strike" ? input.legs.some(leg => leg.securityId) ? "Base contigua por pata; copia prima y VI del destino" : "Paso manual de un punto; conserva prima y VI"
              : "Clic: 1 unidad de proporción · Doble clic: 10 · Conserva las relaciones entre patas" : result.reason}>
            {kind === "quantity" ? <ToolbarIcon size={14} name={direction < 0 ? "minus" : "plus"} />
              : <span className="ct-tool-icon ct-sim-strike-arrow" aria-hidden="true">{direction < 0 ? "↑" : "↓"}</span>}
          </button>;
        })}</div></div>)}
        <div className="ct-sim-adjustment-group" role="group" aria-label="Ancho"><span>Ancho</span><div>{([-1, 1] as const).map(direction => {
          const result = strategyAdjustment(input, "width", direction);
          const label = direction < 0 ? "Reducir el ancho de la estrategia" : "Aumentar el ancho de la estrategia";
          return <button key={direction} type="button" className="ct-tool-icon-button" aria-label={label}
            disabled={!result.ok} title={result.ok ? label : result.reason} onClick={() => adjust("width", direction)}>
            <ToolbarIcon name={direction < 0 ? "narrowWidth" : "widenWidth"} />
          </button>;
        })}</div></div>
      </div>
      <button type="button" className="ct-sim-clear-legs ct-tool-icon-button" aria-label={input.position ? "Limpiar ajustes" : "Limpiar patas"}
        onClick={() => { setInput(current => ({ ...current, legs: [] })); setStatus(""); }}><ToolbarIcon name="clear" />Limpiar</button></div>
      <div className="ct-sim-table-scroll"><table aria-label="Patas simuladas con strike, cantidad y prima por unidad">
        <colgroup><col className="ct-sim-leg-kind" /><col className="ct-sim-leg-quantity" /><col className="ct-sim-leg-date" /><col className="ct-sim-leg-days" /><col /><col className="ct-sim-leg-price" /><col className="ct-sim-leg-actions-col" /></colgroup>
        <thead><tr><th>Tipo</th><th title="Cantidad positiva: compra. Cantidad negativa: venta.">Cant.</th><th>Venc.</th><th>Días</th><th>Strike</th><th title="Prima de entrada por unidad">Precio</th><th><span className="ct-sim-sr">Acciones</span></th></tr></thead>
        <tbody>{input.legs.map((leg, index) => <tr key={leg.id}>
          <td>{leg.securityId
            ? <span className={`ct-sim-kind-chip ct-sim-kind-${leg.kind}`}><abbr title={leg.kind === "call" ? "Call" : "Put"}>{leg.kind === "call" ? "C" : "P"}</abbr></span>
            : <button type="button" role="switch" className="ct-sim-kind-toggle" aria-label={`Put en pata ${index + 1}`}
              aria-checked={leg.kind === "put"} aria-description="Desactivado: Call. Activado: Put."
              title={leg.kind === "call" ? "Call · Clic para cambiar a Put" : "Put · Clic para cambiar a Call"}
              onClick={() => updateLeg(leg.id, "kind", leg.kind === "call" ? "put" : "call")}>
              <span aria-hidden="true">C</span><span aria-hidden="true">P</span>
            </button>}</td>
          <td><div className="ct-sim-quantity-stepper">
            <button type="button" className="ct-sim-quantity-step" aria-label={`Reducir contratos pata ${index + 1}`} disabled={!adjustStrategyQuantity([leg], -1).ok}
              title="Clic: quitar 1 · Doble clic: quitar 10 · Conserva compra/venta" onClick={event => { event.currentTarget.focus(); stepQuantity(leg.id, -1, quantityClickSteps(event.detail)); }}><ToolbarIcon name="minus" size={12} /></button>
            <EditableLegValue label={`Contratos pata ${index + 1}`} value={leg.contracts === "" ? "" : `${leg.side === "sell" ? "-" : ""}${leg.contracts}`}
            formatValue={value => `${value < 0 ? "−" : "+"}${formatOptionNumber(Math.abs(value))}`}
            valueDescription={`${leg.side === "buy" ? "Compra" : "Venta"} · ${leg.contracts} contratos`}
            className={leg.side === "buy" ? "ct-sim-buy" : "ct-sim-sell"} inputMode="text" onChange={value => updateQuantity(leg.id, value)} />
            <button type="button" className="ct-sim-quantity-step" aria-label={`Aumentar contratos pata ${index + 1}`} disabled={!adjustStrategyQuantity([leg], 1).ok}
              title="Clic: agregar 1 · Doble clic: agregar 10 · Conserva compra/venta" onClick={event => { event.currentTarget.focus(); stepQuantity(leg.id, 1, quantityClickSteps(event.detail)); }}><ToolbarIcon name="plus" size={12} /></button>
          </div></td>
          <td className="ct-sim-leg-expiry-date" title={`Vencimiento ${input.expiry}`}>{formatOptionExpiry(input.expiry, "short")}</td>
          <td className="ct-sim-leg-expiry" title={`Días calendario desde hoy · Vencimiento ${input.expiry}`}>{formatExpiryDays(daysToExpiry(input.expiry))}</td>
          <th scope="row">
            {leg.securityId ? <span className="ct-sim-leg-strike" aria-label={`Strike pata ${index + 1}`}>{formatOptionNumber(numeric(leg.strike))}</span>
              : <EditableLegValue label={`Strike pata ${index + 1}`} value={leg.strike} onChange={value => updateLeg(leg.id, "strike", value)} />}
          </th>
          <td><EditableLegValue label={`Precio pata ${index + 1}`} value={leg.premium} onChange={value => updateLeg(leg.id, "premium", value)} /></td>
          <td><div className="ct-sim-leg-actions">
            {legTicketButton(leg, index)}
            <button type="button" className="ct-sim-remove-leg" aria-label={`Quitar pata ${index + 1}`} onClick={() => { setInput(current => ({ ...current, legs: current.legs.filter(item => item.id !== leg.id) })); setStatus(""); }}><ToolbarIcon name="close" /></button>
          </div></td>
        </tr>)}</tbody></table></div>
      {ticketNotice && <p role="status" className="ct-sim-chain-notice">{ticketNotice}</p>}
      {!input.legs.length && <p>Seleccioná precios de la cadena. BID simula venta; ASK simula compra.</p>}
      <div className="ct-sim-legs-footer"><button type="button" disabled={input.legs.length >= MAX_LEGS} onClick={() => {
        const id = nextId.current++;
        if (!input.legs.length) setChartZoom(undefined);
        setInput(current => {
          const spot = numeric(current.spot);
          if (current.legs.length || current.position) {
            return { ...current, legs: [...current.legs, newLeg(Math.max(id, ...current.legs.map(leg => leg.id + 1)), spot > 0 ? spot : 100)] };
          }
          const { spot: manualSpot, currency, multiplier, valuationDate, expiry, scenarioDate } = initialSimulation();
          return { ...current, underlying: "Manual", spot: manualSpot, currency, multiplier, valuationDate, expiry, scenarioDate,
            marketSpotMissing: false, legs: [newLeg(id, numeric(manualSpot))] };
        }); setStatus("");
      }}>+ Pata manual</button>
        {view === "build" && input.legs.length ? feeSummary : <small>+ compra · − venta</small>}</div>
      {!!input.legs.length && <StrategyPriceControl input={pricedInput} market={strikeMarket} entry={input.position ? undefined : summary?.entry} maxProfit={summary?.maxProfit} maxLoss={summary?.maxLoss} onChange={changeEntryPrice} />}
    </section>
    {view === "build" && <section className="ct-sim-card ct-sim-quick-results" aria-label="Resultado rápido del armado">
      <div className="ct-sim-section-heading"><h3>Resultado rápido</h3>
        <button type="button" className="ct-tool-icon-button" title={`Supuestos: ${input.scenarioDate} · Cambio de VI ${formatOptionVolatility(numeric(input.volatilityShift))} pp`}
          onClick={() => changeView("analysis")}><ToolbarIcon name="analysis" />Análisis →</button>
      </div>
      {chart}
    </section>}</div></div>
    <div id={`${menusId}-analysis-panel`} role="tabpanel" aria-labelledby={`${menusId}-analysis-tab`} hidden={view !== "analysis"} className="ct-sim-analysis-panel">
    <div className="ct-sim-analysis"><section className="ct-sim-card ct-sim-scenario"><h3>Escenarios</h3>
      {!hasExposure ? <p className="ct-sim-hint">Agregá patas en Armado para probar escenarios.</p> : <>
      <div className="ct-sim-scenario-group"><ScenarioButtons label="Precio" value={scenarioPrice} numericValues options={[
        { label: "−10%", value: formatOptionInput(priceTarget(.9)), disabled: !Number.isFinite(spot) || spot <= 0 },
        { label: "0%", value: input.spot, disabled: !Number.isFinite(spot) || spot <= 0 },
        { label: "+10%", value: formatOptionInput(priceTarget(1.1)), disabled: !Number.isFinite(spot) || spot <= 0 || priceTarget(1.1) > 1e9 },
      ]} onChange={setScenarioPrice} />
      <Field label="Precio del escenario" min="0" max="1000000000" value={scenarioPrice} onChange={setScenarioPrice}
        slider={<ScenarioSlider label="Deslizar precio del escenario" min={0} max={priceSliderSteps}
          value={priceSpan > 0 ? ((scenarioPriceValid ? selectedPrice : spot) - priceMin) / priceSpan * priceSliderSteps : 0}
          format={position => priceSpan > 0 ? money(sliderPrice(position)) : "Rango no disponible"}
          onChange={position => setScenarioPrice(formatOptionInput(sliderPrice(position)))} />} />
      {input.marketSpotMissing && <Field label="Precio de referencia" value={input.spot} onChange={value => update("spot", value)} />}</div>
      {!!allLegs.length && <div className="ct-sim-scenario-group"><ScenarioButtons label="VI" value={input.volatilityShift} numericValues options={[
        { label: "−5 pp", value: "-5" }, { label: "0 pp", value: "0" }, { label: "+5 pp", value: "5" },
      ].map(option => ({ ...option, disabled: legVolatilities.some(iv => iv + Number(option.value) < 0 || iv + Number(option.value) > 500) }))}
        onChange={value => update("volatilityShift", value)} />
      <Field label="Cambio de VI (pp)" value={input.volatilityShift} onChange={value => update("volatilityShift", value)}
        slider={<ScenarioSlider label="Deslizar cambio de VI" min={viableVolatilityRange ? minVolatilityShift : 0}
          max={viableVolatilityRange ? maxVolatilityShift : 0} value={numeric(input.volatilityShift)}
          format={value => `${value > 0 ? "+" : ""}${value} pp`} onChange={value => update("volatilityShift", String(value))} />} />
      <details ref={volatilityDetails} className="ct-sim-leg-volatilities"><summary>VI por pata</summary>{allLegs.map((leg, index) => <div key={leg.id}>
        <span>{leg.side === "buy" ? "+" : "−"} {leg.kind === "call" ? "C" : "P"} {formatOptionNumber(numeric(leg.strike))}</span>
        <EditableLegValue label={`VI pata ${index + 1}`} value={leg.volatility} formatValue={formatOptionVolatility} onChange={value => updateLeg(leg.id, "volatility", value)} /><span>%</span>
      </div>)}</details>
      </div>}
      <div className="ct-sim-scenario-group"><ScenarioButtons label="Fecha" value={input.scenarioDate} options={!baseDatesValid ? [] : [
        ...(days > 0 ? [{ label: "0 días", value: input.valuationDate }] : []),
        ...(days > 1 ? [{ label: midpointDays === 1 ? "1 día" : `${midpointDays} días`, value: addDays(input.valuationDate, midpointDays) }] : []),
        { label: "Vencimiento", value: input.expiry },
      ]} onChange={value => update("scenarioDate", value)} />
      <Field label="Fecha teórica" type="date" value={input.scenarioDate} min={input.valuationDate} max={input.expiry} onChange={value => update("scenarioDate", value)}
        slider={<ScenarioSlider label="Deslizar fecha teórica" min={0} max={baseDatesValid ? days : 0} value={scenarioDay}
          format={offset => baseDatesValid ? formatOptionExpiry(addDays(input.valuationDate, offset)) : "Fecha no disponible"}
          onChange={offset => update("scenarioDate", addDays(input.valuationDate, offset))} />} />
      </div>
      </>}
      <details className="ct-sim-scenario-advanced"><summary>Supuestos de valuación</summary>
      {supportsCaucion && rateCurrency === "ARS" && <label className="ct-sim-field">Origen de la tasa
        <select aria-label="Origen de la tasa" value={automaticRate ? "automatic" : "manual"}
          onChange={event => setAutomaticCaucion(event.target.value === "automatic")}>
          <option value="automatic">Automática · Caución ARS</option><option value="manual">Manual</option>
        </select>
      </label>}
      {automaticRate ? <p className="ct-sim-hint" aria-label="Tasa automática de valuación">{caucion
        ? `${fmt(caucion.annualRate * 100)} % anual continua · ${caucionReferenceLabel(caucion)}`
        : "Caución sin dato reciente. Podés elegir una tasa manual."}</p>
        : <Field label="Tasa anual continua %" title={`Tasa manual en ${rateCurrency}`}
          value={rateCurrency === "USD" ? usdRate : input.rate} onChange={rateCurrency === "USD" ? setUsdRate : value => update("rate", value)} />}
      {hasExposure && <>{manualStrategy && <>
        <Field label="Precio de referencia" value={input.spot} onChange={value => update("spot", value)} />
        <Field label="Vencimiento" type="date" value={input.expiry} min={input.valuationDate} onChange={expiry => {
          setStatus("");
          setInput(current => ({ ...current, expiry, scenarioDate: dateDay(current.scenarioDate) > dateDay(expiry) ? expiry : current.scenarioDate }));
        }} />
        <Field label="Factor monetario por contrato" value={input.multiplier} onChange={value => update("multiplier", value)} />
      </>}
      {view === "analysis" && feeSummary}
      {input.position ? <Field label="Otros gastos de los ajustes" value={input.adjustmentCosts ?? "0"} onChange={value => update("adjustmentCosts", value)} />
        : <Field label="Otros gastos de entrada" value={input.costs} onChange={value => update("costs", value)} />}
      {input.legs.some(leg => leg.rollFeePercent) && <p className="ct-sim-hint" aria-label="Gastos estimados de rolado">
        Gastos estimados de rolado · {Number.isFinite(rollCost) ? money(rollCost) : "—"}
      </p>}
      <details key={`${view}-${active}`} className="ct-sim-leg-prices"><summary>Precios de entrada por pata</summary>{input.legs.map((leg, index) => <div key={leg.id}>
        <span>{leg.side === "buy" ? "+" : "−"} {leg.kind === "call" ? "C" : "P"} {formatOptionNumber(numeric(leg.strike))}</span>
        <EditableLegValue label={`Prima pata ${index + 1}`} value={leg.premium} onChange={value => updateLeg(leg.id, "premium", value)} />
      </div>)}</details>
      <Field label="Dividendos anuales continuos %" value={input.dividendYield} onChange={value => update("dividendYield", value)} />
      </>}
      </details>
    {view === "analysis" && historicalCosts}
    </section><section className="ct-sim-card ct-sim-results" aria-label="Resultados de la simulación">
      {(!parsed.ok || !summary) ? view === "analysis" && chart : <>
        <div className="ct-sim-metrics">
          <div><span>{summary.entry < 0 ? "Crédito inicial neto" : "Débito inicial total"}</span><strong>{money(Math.abs(summary.entry))}</strong></div>
          <div><span>Ganancia máxima al vencimiento</span><strong className="ct-sim-profit" title={summary.maxProfit === Infinity ? "Ganancia ilimitada" : undefined}>{summary.maxProfit === Infinity ? "∞" : money(summary.maxProfit)}</strong></div>
          <div><span>Pérdida máxima al vencimiento</span><strong className="ct-sim-loss" title={summary.maxLoss === Infinity ? "Pérdida ilimitada" : undefined}>{summary.maxLoss === Infinity ? "∞" : money(summary.maxLoss)}</strong></div>
        </div>
        {!!valuationInput.realized?.trim() && <p className="ct-sim-hint">Los resultados incluyen el realizado neto informado de {money(numeric(valuationInput.realized))}.</p>}
        <p className="ct-sim-equilibria"><span>Equilibrio al vencimiento: </span>{summary.equilibria.length ? summary.equilibria.map(point => point.from === point.to ? fmt(point.from) : `${fmt(point.from)} a ${point.to === Infinity ? "∞" : fmt(point.to)}`).join(" · ") + ` ${input.currency}` : "Sin puntos de equilibrio"}</p>
        {view === "analysis" && <div className="ct-sim-analysis-results">
          <ScenarioResults strategy={parsed.strategy} currency={input.currency} scenarioDate={input.scenarioDate} deviations={deviations} />
          <div className="ct-sim-analysis-chart">{chart}</div>
        </div>}
      </>}
      <div className="ct-sim-section-heading">
        <h3 title={input.expiry}>{input.underlying || "Sin selección"} · {formatOptionExpiry(input.expiry)} · {allLegs.length} patas</h3>
        <button type="button" onClick={() => changeView("build")}>Editar armado</button>
      </div>
      <div className="ct-sim-strategy-summary" aria-label="Patas analizadas">
        {!!holding?.quantity && <span className={holding.quantity > 0 ? "ct-sim-buy" : "ct-sim-sell"}>
          {holding.quantity > 0 ? "+" : ""}{fmt(holding.quantity)} nominales de {input.underlying}</span>}
        {allLegs.map(leg => <span key={leg.id} className={leg.side === "buy" ? "ct-sim-buy" : "ct-sim-sell"}>
        {leg.side === "buy" ? "Compra" : "Venta"} {leg.contracts}× {leg.symbol ?? `${leg.kind === "call" ? "Call" : "Put"} ${leg.strike}`}
      </span>)}</div>
    </section></div>
    <details className="ct-sim-card ct-sim-assumptions"><summary>Cómo se calcula y qué supuestos usa</summary>
      <p>Máximos y equilibrios calculados para todo precio del subyacente desde 0 hasta ∞, independientemente del rango visible.</p>
      <p>Resultado total = suma de (valor de cada opción − prima de entrada) × contratos × unidades por contrato, más (precio del escenario − costo promedio) × nominales del subyacente. Las cantidades llevan signo, se restan los gastos sobre cada prima nueva y los importes adicionales. El modo manual mantiene los gastos propios de cada rolado. Se suma el resultado realizado neto informado.</p>
      <p>Al vencimiento se usa valor intrínseco. El teórico usa Black–Scholes–Merton europeo, días calendario / 365, tasa y dividendos continuos, y VI constante por pata más el cambio de escenario. Es una estimación: no modela ejercicio anticipado, dividendos en efectivo, garantías, financiación de primas ni gastos de salida o ejercicio.</p>
      <p>La cadena muestra cotizaciones y métricas nativas de Matriz; la hora de lectura local no certifica frescura bursátil. El Theta teórico es una estimación BSM por unidad y día calendario. Extrínseco es Mid menos intrínseco. Las tasas manuales y los dividendos empiezan en 0%. La tasa automática en ARS usa caución reciente cuando Matriz dispone de esa referencia. Si falta esa referencia o la VI, el resultado al vencimiento sigue disponible. Cambiar la VI no cambia las primas de entrada.</p>
    </details></div>
    <div id={`${menusId}-operations-panel`} role="tabpanel" aria-labelledby={`${menusId}-operations-tab`}
      hidden={!showOperations} className="ct-sim-operations-panel">
      <DeferredTool active={active && showOperations} load={loadOptionsOperations}
        toolProps={{ embedded: marketReference, toolbarHost }} />
    </div>
  </div>;
}
