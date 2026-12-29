import type { RecordUsage } from "./UsageEvents";
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import ToolbarIcon, { MatrizRefreshButton } from "./ToolbarIcon";
import { MarketReader } from "./optionsSimulator/market";
import { marketRight, usesA3500, type MarketCharges } from "./intradayMarketFees";
import { officialDollarApi, readDollarRate, readOfficialDollarDay } from "./ratios/officialDollar";
import { classifyIntradayTrades, effectiveOpeningQuantity, pnlPercent, readIntradayReport, readOpeningQuantity, summarizeIntraday,
  valueIntradayTrades, type IntradayGroup, type IntradayInstrument, type IntradayMark, type IntradayPosition, type IntradayReport, type IntradayTrade,
  type OpeningBalanceAdjustment } from "./intradayTradePnl";
import styles from "./IntradayPnl.css?inline";
import argentinaFlag from "./assets/flag-argentina.png?inline";
import usaFlag from "./assets/flag-united-states.png?inline";

const timeZone = "America/Argentina/Buenos_Aires";
const time = new Intl.DateTimeFormat("es-AR", { timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const numbers = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 8 });
const signedNumbers = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 8, signDisplay: "exceptZero" });
const editQuantity = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 8, useGrouping: false });
const amounts = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const currencyFlags = { ARS: argentinaFlag, USD: usaFlag, EXT: usaFlag };
const currencyLabel = (value?: string) => value === "EXT" ? "USD C" : value ?? "—";
const dayLabel = (day: string) => day.split("-").reverse().join("/");
const marketLabel = (market?: string) => market === "bm" ? "BYMA" : market === "rx" ? "A3" : market;
const settlementLabel = (value?: string) => value === "1" ? "CI" : value === "2" ? "24 h" : value === "3" ? "48 h" : value;
const instrumentLine = (instrument: IntradayInstrument) =>
  [marketLabel(instrument.market), settlementLabel(instrument.settlement)].filter(Boolean).join(" · ");
const gridName = (instrument: IntradayInstrument) => [instrument.label, instrumentLine(instrument)].filter(Boolean).join(" · ");
const nameOf = (instrument: IntradayInstrument) => [gridName(instrument), instrument.currency && currencyLabel(instrument.currency)]
  .filter(Boolean).join(" · ");
const positionKey = (instrument: IntradayInstrument, settlement = instrument.settlement) =>
  JSON.stringify([instrument.market, instrument.ticker ?? instrument.label, instrument.cfi, instrument.currency, settlement]);
const sideOf = (quantity: number) => quantity > 0 ? "Compra" : "Venta";
const contextIssue = "Cambió la cuenta, la rueda o la conexión. Volvé a cargar las ejecuciones.";
const pageSize = 100;
const pnlTabs = [
  ["operations", "Operaciones de hoy"],
  ["balances", "Saldos iniciales"],
] as const;

function Metric({ value, unit }: { value?: number; unit: string }) {
  if (value === undefined || !Number.isFinite(value)) return <span className="ct-pnl-warning" title="Valuación no disponible">N/D</span>;
  return <span className={value > 0 ? "ct-pnl-positive" : value < 0 ? "ct-pnl-negative" : undefined}>
    {amounts.format(value)}{unit && (unit === "%" ? unit : ` ${unit}`)}
  </span>;
}

function PositionCells({ position }: { position?: IntradayPosition }) {
  return <>
    <td>{position ? numbers.format(position.quantity) : "—"}</td>
    <td>{position ? signedNumbers.format(position.bought - position.sold) : "—"}</td>
    <td>{position ? numbers.format(position.current) : "—"}</td>
    <td>{position ? numbers.format(position.bought) : "—"}</td>
    <td>{position ? numbers.format(position.sold) : "—"}</td>
    <td>{position ? time.format(position.reportedAt) : "—"}</td>
  </>;
}

function OpeningQuantity({ group, adjustment, confirm, issue, priorClosed, availableCi, adjustmentBase }: {
  group: IntradayGroup;
  adjustment?: OpeningBalanceAdjustment;
  confirm: (adjustment?: OpeningBalanceAdjustment) => void;
  issue?: string;
  priorClosed: number;
  availableCi: number;
  adjustmentBase?: number;
}) {
  const opening = group.opening;
  const initial = adjustmentBase;
  const adjusted = adjustment?.quantity ?? initial;
  const effective = effectiveOpeningQuantity(initial, adjustment);
  const [kind, setKind] = useState(adjustment?.kind ?? "own");
  const [draft, setDraft] = useState(adjusted === undefined ? "" : editQuantity.format(adjusted));
  const [error, setError] = useState(false);
  const label = nameOf(group.instrument);
  const canAdjustShort = Boolean(opening && (initial ?? 0) > 0 && opening.sold > 0) || adjustment?.kind === "shortCapacity";
  const adjustingShort = kind === "shortCapacity";
  const shortIssue = adjustment?.kind === "shortCapacity" && effective === undefined;
  const field = adjustingShort ? "Nominales habilitados para short" : "Saldo inicial";
  return <tr className="ct-pnl-opening">
    <th scope="row"><strong>{gridName(group.instrument)}</strong><small>{group.fills.length} ejecuciones
      {adjustment?.kind === "own" && <> · Saldo manual {numbers.format(adjustment.quantity)}</>}
      {adjustment?.kind === "shortCapacity" && <> · {numbers.format(adjustment.quantity)} habilitados para short
        {effective !== undefined && <> · Saldo propio inicial {numbers.format(effective)}</>}</>}
      {!adjustment && opening && <> · Conciliado con Matriz</>}
      {!adjustment && availableCi > 0 && <> · {numbers.format(availableCi)} iniciales de CI para ventas a 24 h</>}
      {!adjustment && availableCi < 0 && <> · {numbers.format(-availableCi)} reservados para cubrir CI</>}
      {priorClosed > 0 && <> · {numbers.format(priorClosed)} cierran saldo anterior</>}
    </small></th>
    <td>{currencyLabel(group.instrument.currency)}</td>
    <PositionCells position={opening} />
    <td className="ct-pnl-balance-adjustment">
      {!group.issue && <form onSubmit={event => {
        event.preventDefault();
        const quantity = readOpeningQuantity(draft);
        const next = quantity === undefined ? undefined : { kind, quantity };
        const invalid = !next || effectiveOpeningQuantity(initial, next) === undefined;
        setError(invalid);
        if (next && !invalid) confirm(next);
      }}>
        {canAdjustShort ? <select aria-label={`Tipo de ajuste de ${label}`} value={kind} onChange={event => {
          const nextKind = event.target.value as OpeningBalanceAdjustment["kind"];
          const amount = nextKind === adjustment?.kind ? adjustment.quantity : initial;
          setKind(nextKind); setDraft(amount === undefined ? "" : editQuantity.format(amount)); setError(false);
        }}>
          <option value="own">Saldo propio inicial</option>
          <option value="shortCapacity">Nominales habilitados para short</option>
        </select> : <span>Saldo propio inicial</span>}
        <input aria-label={`${field} de ${label}`} inputMode="decimal" value={draft} maxLength={24}
          aria-invalid={error || undefined} onChange={event => { setDraft(event.target.value); setError(false); }} />
        <button type="submit" aria-label={`${adjustingShort ? "Aplicar ajuste short a" : "Confirmar saldo de"} ${label}`}>
          {adjustingShort ? "Aplicar ajuste" : "Confirmar"}
        </button>
        {adjustment && <button type="button" aria-label={`${opening ? "Usar saldo de Matriz para" : "Quitar saldo de"} ${label}`}
          onClick={() => { setKind("own"); setDraft(initial === undefined ? "" : editQuantity.format(initial)); setError(false); confirm(); }}>
          {opening ? "Usar Matriz" : "Quitar"}</button>}
      </form>}
      {error && <p role="alert" className="ct-pnl-warning">{adjustingShort
        ? "Ingresá una cantidad positiva que no supere el Inicial conciliado con Matriz."
        : "Ingresá una cantidad válida. Para confirmar que no había saldo, ingresá 0."}</p>}
      {shortIssue ? <p className="ct-pnl-warning">El ajuste short requiere un Inicial conciliado que cubra los nominales indicados.</p>
        : issue && <p className="ct-pnl-warning">{issue}</p>}
    </td>
  </tr>;
}

function TradeDetail({ trade, close }: { trade: IntradayTrade; close: () => void }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const [limit, setLimit] = useState(pageSize);
  useEffect(() => { heading.current?.focus(); }, [trade.entry.id]);
  const pesified = marketRight(trade.instrument)?.pesified === true;
  return <section className="ct-pnl-block" aria-label="Detalle del trade">
    <div className="ct-pnl-toolbar">
      <h3 ref={heading} tabIndex={-1}>{gridName(trade.instrument)}</h3>
      <button type="button" onClick={close}>Cerrar detalle</button>
    </div>
    {trade.charges ? <div className="ct-pnl-table" role="region" aria-label="Desglose de gastos" tabIndex={0}>
      <table><thead><tr><th>Gastos ({currencyLabel(trade.instrument.currency)})</th><th>{pesified ? "DDMM (equiv. USD)" : "DDMM"}</th>
        {pesified && <th>DDMM pesificados (ARS)</th>}<th>IVA</th><th>Comisión ALyC</th></tr></thead>
        <tbody>
          <ChargeRow label="Realizados" charges={trade.charges.realized} pesified={pesified} />
          {trade.remaining > 0 && <ChargeRow label="Pendientes (estimados)" charges={trade.charges.pending} pesified={pesified} />}
        </tbody>
      </table>
    </div> : <p className="ct-pnl-note">{trade.rightsIssue === "a3500" ? "Falta el A 3500 de la rueda." : "DDMM sin tarifa identificada."} P/L bruto.</p>}
    <div className="ct-pnl-table" role="region" aria-label="Movimientos del trade" tabIndex={0}>
      <table><thead><tr><th>Hora</th><th>Movimiento</th><th>Cantidad</th><th>Precio</th></tr></thead><tbody>
        <tr><td>{time.format(trade.entry.timestamp)}</td><td>Apertura</td><td>{numbers.format(trade.opened)}</td><td>{numbers.format(trade.entry.price)}</td></tr>
        {trade.exits.slice(0, limit).map(exit => <tr key={exit.id}><td>{time.format(exit.timestamp)}</td><td>Cierre</td>
          <td>{numbers.format(exit.closed)}</td><td>{numbers.format(exit.price)}</td></tr>)}
        {trade.remaining > 0 && <tr><td>{trade.mark && trade.instrument.lastAt ? time.format(trade.instrument.lastAt) : "—"}</td>
          <td>{trade.instrument.lastSource === "execution" ? "Precio corroborado por ejecución" : "Último operado"}</td>
          <td>{numbers.format(trade.remaining)}</td><td>{trade.mark === undefined ? "N/D" : numbers.format(trade.mark)}</td></tr>}
      </tbody></table>
    </div>
    {limit < trade.exits.length && <button type="button" onClick={() => setLimit(count => count + pageSize)}>
      Mostrar más cierres ({trade.exits.length - limit})
    </button>}
  </section>;
}

function ChargeRow({ label, charges, pesified }: { label: string; charges?: MarketCharges; pesified: boolean }) {
  return <tr><th scope="row">{label}</th>
    <td>{charges ? amounts.format(charges.rights) : "N/D"}</td>
    {pesified && <td>{charges?.rightsArs === undefined ? "N/D" : amounts.format(charges.rightsArs)}</td>}
    <td>{charges?.vat === undefined ? "—" : amounts.format(charges.vat)}</td>
    <td>{charges ? amounts.format(charges.commission) : "N/D"}</td>
  </tr>;
}

type OperationLine = { group: IntradayGroup; trades: IntradayTrade[]; issue?: string };

type TradeControls = {
  selected: ReadonlySet<number>;
  toggleTrade: (id: number, checked: boolean) => void;
  activeTrade?: number;
  toggleDetail: (id?: number) => void;
  detailTrigger: RefObject<HTMLButtonElement | null>;
  validFee: boolean;
};

function OperationMetrics({ trades, unavailable, validFee, children }: {
  trades: IntradayTrade[];
  unavailable: boolean;
  validFee: boolean;
  children: (amounts: { balance: ReactNode; realized: ReactNode; pending: ReactNode; percent: ReactNode }) => ReactNode;
}) {
  const [total] = useMemo(() => summarizeIntraday(trades), [trades]);
  if (!total) {
    const missing = unavailable ? "N/D" : "—";
    return children({ balance: "—", realized: missing, pending: missing, percent: missing });
  }
  const opened = trades.reduce((sum, trade) => sum + trade.opened, 0);
  const remaining = trades.reduce((sum, trade) => sum + trade.remaining, 0);
  const currency = currencyLabel(total.currency);
  return children({
    balance: `${numbers.format(remaining)} / ${numbers.format(opened)}`,
    realized: <Metric value={validFee ? total.realized : undefined} unit={currency} />,
    pending: <Metric value={validFee ? total.pending : undefined} unit={currency} />,
    percent: <><Metric value={validFee ? pnlPercent(total.basis, total.realized, total.pending) : undefined} unit="%" />
      {total.gross && <small className="ct-pnl-gross">Bruto · DDMM N/D</small>}</>,
  });
}

function OpeningTable({ instrument, trades, selected, toggleTrade, activeTrade, toggleDetail, detailTrigger,
  validFee }: TradeControls & { instrument: IntradayInstrument; trades: IntradayTrade[] }) {
  const [limit, setLimit] = useState(pageSize);
  const label = nameOf(instrument);
  const currency = currencyLabel(instrument.currency);

  return <table className="ct-pnl-openings" aria-label={`Trades de ${label}`}>
    <thead><tr><th>Incluir</th><th>Apertura</th><th>Estado</th><th>Saldo / Inicial</th><th>Realizado</th><th>Pendiente</th><th>P/L %</th></tr></thead>
    <tbody>{trades.slice(0, limit).map(trade => {
      const { id, timestamp, quantity, price } = trade.entry;
      const hour = time.format(timestamp);
      const side = quantity > 0 ? "long" : "short";
      return <Fragment key={id}>
        <tr className="ct-pnl-trade-opening">
          <td><input type="checkbox" checked={selected.has(id)} aria-label={`Incluir ${label} ${hour}`}
            onChange={event => toggleTrade(id, event.target.checked)} /></td>
          <td>
            <button type="button" className="ct-pnl-entry-time" aria-expanded={activeTrade === id}
              aria-label={`Movimientos de la apertura de ${label} a las ${hour}`}
              onClick={event => {
                detailTrigger.current = event.currentTarget;
                toggleDetail(activeTrade === id ? undefined : id);
              }}>{hour}</button>
            <span className="ct-pnl-side" data-side={side}>{side === "long" ? "Long" : "Short"}</span>
            <small>Precio {numbers.format(price)}</small>
          </td>
          <td>{trade.remaining === 0 ? "Cerrado" : trade.remaining < trade.opened ? "Parcial" : "Abierto"}</td>
          <td>{numbers.format(trade.remaining)} / {numbers.format(trade.opened)}</td>
          <td><Metric value={validFee ? trade.realized : undefined} unit={currency} /></td>
          <td><Metric value={validFee ? trade.pending : undefined} unit={currency} /></td>
          <td><Metric value={validFee ? pnlPercent(trade.basis, trade.realized, trade.pending) : undefined} unit="%" />
            {trade.rightsIssue && <small className="ct-pnl-gross">Bruto</small>}</td>
        </tr>
        {activeTrade === id && <tr><td colSpan={7}>
          <TradeDetail trade={trade} close={() => { toggleDetail(undefined); detailTrigger.current?.focus(); }} />
        </td></tr>}
      </Fragment>;
    })}
    {limit < trades.length && <tr><td colSpan={7}>
      <button type="button" onClick={() => setLimit(count => count + pageSize)}>
        Mostrar más aperturas de {instrument.label} ({trades.length - limit})
      </button>
    </td></tr>}
    </tbody>
  </table>;
}

function ExecutionTable({ group }: { group: IntradayGroup }) {
  const [limit, setLimit] = useState(25);
  const executions = useMemo(() => [...group.fills].sort((a, b) => b.timestamp - a.timestamp || b.id - a.id), [group.fills]);

  if (executions.length === 0) return group.issue ? <p className="ct-pnl-note">{group.issue}</p> : null;
  return <div className="ct-pnl-executions">
      {group.issue && <p className="ct-pnl-warning">{group.issue}</p>}
      <table aria-label={`Ejecuciones de ${nameOf(group.instrument)}`}>
        <thead><tr><th>Hora</th><th>Lado</th><th>Cantidad</th><th>Precio</th></tr></thead><tbody>
        {executions.slice(0, limit).map(fill => <tr key={fill.id}>
          <td>{time.format(fill.timestamp)}</td><td>{sideOf(fill.quantity)}</td>
          <td>{numbers.format(Math.abs(fill.quantity))}</td><td>{numbers.format(fill.price)}</td>
        </tr>)}
      </tbody></table>
    {limit < executions.length && <button type="button" onClick={() => setLimit(count => count + 25)}>
      Mostrar más ({executions.length - limit})
    </button>}
  </div>;
}

function ChartLink({ instrument, caption }: { instrument: IntradayInstrument; caption?: string }) {
  const { id } = instrument;
  // A lone surrogate makes encodeURIComponent throw during rendering of the whole table.
  if (!id || id === "." || id === ".." || id.length > 160 || /[\u0000-\u001f\u007f\ud800-\udfff]/u.test(id)) return null;
  const name = nameOf(instrument);
  const href = `/security/${encodeURIComponent(id)}?interval=5`;
  const openChart = (event: MouseEvent<HTMLAnchorElement>) => {
    event.stopPropagation();
    if (!event.isTrusted || event.defaultPrevented || event.button > 1 || event.altKey || !chrome.runtime?.sendMessage) return;
    event.preventDefault();
    const background = !event.shiftKey && (event.ctrlKey || event.metaKey || event.button === 1);
    void chrome.runtime.sendMessage({ type: "pnl:open-chart", id, background }).catch(() => false).then(opened => {
      if (!opened) window.open(href, "_blank", "noopener,noreferrer");
    });
  };
  return <a className="ct-pnl-chart" href={href}
    target="_blank" rel="noopener noreferrer" onClick={openChart} onAuxClick={openChart}
    aria-label={`Abrir gráfico de ${name} en una pestaña nueva con P&L del día`} title={`Gráfico de ${name} · 5 minutos · P&L del día activo`}>
    <ToolbarIcon name="analysis" />{caption}
  </a>;
}

function TickerOperations({ ticker, lines, blocked, controls }: {
  ticker: string;
  lines: OperationLine[];
  blocked: boolean;
  controls: TradeControls;
}) {
  const panelId = useId();
  const [expanded, setExpanded] = useState(false);
  const [view, setView] = useState<"trades" | "executions">("trades");
  const single = lines.length === 1 ? lines[0] : undefined;
  const openingCount = lines.reduce((count, line) => count + line.trades.length, 0);
  const executionCount = lines.reduce((count, line) => count + line.group.fills.length, 0);
  const pending = blocked || lines.some(line => line.issue);
  const state = pending ? "Por conciliar" : "Sólo cierres";
  const instrument = single?.group.instrument;
  const instruments = lines.map(line => line.group.instrument);
  const varies = (field: "market" | "currency") => instruments.some(item => item[field] !== instruments[0][field]);
  const showMarket = varies("market"), showCurrency = varies("currency");
  const market = instrument?.market;
  const label = [ticker, market === "bm" ? undefined : marketLabel(market), settlementLabel(instrument?.settlement)]
    .filter(Boolean).join(" · ");
  const clearOwnDetail = () => {
    if (controls.activeTrade !== undefined && lines.some(line => line.trades.some(trade => trade.entry.id === controls.activeTrade))) {
      controls.toggleDetail(undefined);
    }
  };
  const switchView = (next: typeof view) => {
    if (next !== view) clearOwnDetail();
    setView(next);
  };

  return <tbody className="ct-pnl-instrument">
    <tr className="ct-pnl-instrument-total" onClick={() => {
      if (expanded) clearOwnDetail();
      setExpanded(!expanded);
    }}>
      <th scope="rowgroup">
        <div className="ct-pnl-ticker">
          <button className="ct-pnl-expand" type="button" aria-expanded={expanded}
            aria-controls={expanded ? panelId : undefined}>
            {label}
          </button>
          {instruments.map(item => <ChartLink key={item.id} instrument={item}
            caption={single ? undefined : [showMarket && marketLabel(item.market), settlementLabel(item.settlement),
              showCurrency && currencyLabel(item.currency)].filter(Boolean).join(" · ") || item.label} />)}
        </div>
      </th>
      <td>{single ? currencyLabel(single.group.instrument.currency) : "—"}</td>
      <td>{openingCount > 0 ? numbers.format(openingCount) : state}
        {openingCount > 0 && pending && <small className="ct-pnl-warning">Por conciliar</small>}</td>
      <td>{numbers.format(executionCount)}</td>
      {single ? <OperationMetrics trades={single.trades} unavailable={pending} validFee={controls.validFee}>
        {values => <><td>{values.balance}</td><td>{values.realized}</td><td>{values.pending}</td><td>{values.percent}</td></>}
      </OperationMetrics> : <td className="ct-pnl-multiple-lines" colSpan={4}>Por plazo y moneda</td>}
    </tr>
    {expanded && <tr><td colSpan={8}>
      <div id={panelId} className="ct-pnl-operation-detail">
        <div className="ct-pnl-view-tabs" role="tablist" aria-label={`Detalle de ${ticker}`} onKeyDown={event => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const next = event.key === "Home" ? "trades" : event.key === "End" ? "executions"
            : view === "trades" ? "executions" : "trades";
          switchView(next);
          document.getElementById(`${panelId}-${next}`)?.focus();
        }}>
          <button type="button" role="tab" id={`${panelId}-trades`} aria-controls={`${panelId}-view`}
            aria-selected={view === "trades"} tabIndex={view === "trades" ? 0 : -1}
            onClick={() => switchView("trades")}>Trades</button>
          <button type="button" role="tab" id={`${panelId}-executions`} aria-controls={`${panelId}-view`}
            aria-selected={view === "executions"} tabIndex={view === "executions" ? 0 : -1}
            onClick={() => switchView("executions")}>Ejecuciones</button>
        </div>
        <div className="ct-pnl-operation-view" id={`${panelId}-view`} role="tabpanel" tabIndex={0}
          aria-labelledby={`${panelId}-${view}`}>
          {lines.map(({ group, trades, issue }) => <section key={group.instrument.id} className="ct-pnl-operation-line"
            aria-label={nameOf(group.instrument)}>
            {!single && <div className="ct-pnl-line-heading">
              <strong>{instrumentLine(group.instrument) || group.instrument.label}</strong>
              <span className="ct-pnl-line-currency">Moneda {currencyLabel(group.instrument.currency)}</span>
              {view === "trades" && <OperationMetrics trades={trades} unavailable={blocked || !!issue} validFee={controls.validFee}>
                {values => trades.length > 0 && <dl>
                  <div><dt>Saldo / Inicial</dt><dd>{values.balance}</dd></div>
                  <div><dt>Realizado</dt><dd>{values.realized}</dd></div>
                  <div><dt>Pendiente</dt><dd>{values.pending}</dd></div>
                  <div><dt>P/L %</dt><dd>{values.percent}</dd></div>
                </dl>}
              </OperationMetrics>}
            </div>}
            {view === "executions" ? <ExecutionTable group={group} />
              : trades.length > 0 ? <OpeningTable instrument={group.instrument} trades={trades} {...controls} />
              : <p className="ct-pnl-note">{blocked || issue ? `Por conciliar${issue ? ` · ${issue}` : ""}`
                : "Sólo cierres de saldo anterior"}</p>}
          </section>)}
        </div>
      </div>
    </td></tr>}
  </tbody>;
}

export default function IntradayPnl({ embedded, trackUsage }: { embedded: boolean; trackUsage?: RecordUsage }) {
  const reader = useRef<MarketReader | null>(null);
  const revision = useRef(0);
  const scope = useRef<Pick<IntradayReport, "contextId" | "day"> | null>(null);
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const [report, setReport] = useState<IntradayReport>();
  const [marks, setMarks] = useState(() => new Map<string, IntradayMark>());
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [feeText, setFeeText] = useState("");
  const [rateText, setRateText] = useState("");
  const [officialRate, setOfficialRate] = useState<{ day: string; rate: number }>();
  const [balances, setBalances] = useState(new Map<string, OpeningBalanceAdjustment>());
  const [selected, setSelected] = useState(new Set<number>());
  const [detail, setDetail] = useState<number>();
  const [section, setSection] = useState<(typeof pnlTabs)[number][0]>("operations");
  const sectionsId = useId();
  const usage = useRef(trackUsage);
  useEffect(() => { usage.current = trackUsage; }, [trackUsage]);

  const clearSelection = () => { setSelected(new Set()); setDetail(undefined); };

  const refresh = useCallback(async () => {
    const currentRevision = ++revision.current;
    const started = usage.current ? performance.now() : undefined;
    setReport(undefined); setMarks(new Map()); setIssue(""); setBusy(true); clearSelection();
    try {
      const client = reader.current ??= new MarketReader("options-executions-reader.js");
      const next = readIntradayReport(await client.call<IntradayReport>("intradayExecutions"));
      if (currentRevision !== revision.current) return;
      if (scope.current?.contextId !== next.contextId || scope.current?.day !== next.day) {
        setBalances(new Map()); setFeeText(""); setRateText("");
      }
      scope.current = { contextId: next.contextId, day: next.day };
      setReport(next);
      if (started !== undefined && usage.current) {
        const elapsed = performance.now() - started;
        usage.current(elapsed < 1000 ? "pnl_report_under_1s" : elapsed < 3000 ? "pnl_report_1_to_3s" : "pnl_report_over_3s");
      }
    } catch (error) {
      if (currentRevision !== revision.current) return;
      if (started !== undefined) usage.current?.("pnl_report_error");
      setIssue(error instanceof Error ? error.message : "No se pudo leer el reporte intradiario.");
      scope.current = null;
      reader.current?.dispose();
      reader.current = null;
      setBalances(new Map()); setFeeText(""); setRateText("");
    } finally { if (currentRevision === revision.current) setBusy(false); }
  }, []);

  useEffect(() => {
    if (!embedded) return;
    void refresh();
    return () => {
      revision.current++;
      reader.current?.dispose();
      reader.current = null;
    };
  }, [embedded, refresh]);

  const a3500Day = report && !report.unmatched && report.groups.some(({ instrument, fills }) =>
    fills.length > 0 && usesA3500(instrument)) ? report.day : undefined;
  useEffect(() => {
    if (!a3500Day) return;
    let active = true;
    void readOfficialDollarDay(a3500Day).then(rate => {
      if (active) setOfficialRate(rate === undefined ? undefined : { day: a3500Day, rate });
    });
    return () => { active = false; };
  }, [a3500Day, report]);
  const publishedRate = officialRate?.day === a3500Day ? officialRate?.rate : undefined;
  const a3500 = publishedRate ?? readDollarRate(rateText);
  const fee = feeText.trim() ? readOpeningQuantity(feeText) : 0;
  const validFee = fee !== undefined && fee >= 0 && fee <= 100;
  const byPosition = useMemo(() => new Map(report?.groups.map(group => [positionKey(group.instrument), group])), [report]);
  const classified = useMemo(() => (report?.groups ?? []).map(group => {
    const { instrument, opening } = group;
    const adjustment = balances.get(instrument.id);
    const ci = opening?.otherPositions?.find(position => position.settlement === "1");
    const ciGroup = ci && byPosition.get(positionKey(instrument, "1"));
    const ciInitial = ci && (!ciGroup || ciGroup.opening && !ciGroup.issue)
      ? effectiveOpeningQuantity(ci.quantity, ciGroup && balances.get(ciGroup.instrument.id)) : undefined;
    // Reserve prior CI for unmatched CI sales. Excess CI buys can cover a deficit in CI.
    const ciNetSales = ci ? ci.sold - ci.bought : 0;
    const availableCi = instrument.settlement === "2" && opening && ciInitial !== undefined
      ? Number((Math.max(0, ciInitial - Math.max(0, ciNetSales)) + Math.min(0, ciInitial - ciNetSales)).toFixed(8)) : 0;
    const adjustmentBase = opening && opening.quantity >= 0
      ? Number(Math.max(0, opening.quantity + availableCi).toFixed(8)) : opening?.quantity;
    const initial = adjustment ? effectiveOpeningQuantity(adjustmentBase, adjustment) : opening?.quantity;
    return { group, availableCi, adjustmentBase, classification: report?.unmatched ? { trades: [], priorClosed: 0 } :
      classifyIntradayTrades(group, initial, adjustment ? 0 : availableCi) };
  }), [report, byPosition, balances]);
  const markIds = useMemo(() => classified.flatMap(({ group, classification }) =>
    classification.trades.some(trade => trade.remaining > 0) ? [group.instrument.id] : []), [classified]);

  useEffect(() => {
    const client = reader.current;
    if (!report || !client) return;
    const controller = new AbortController();
    const wanted = new Set(markIds);
    let timer: ReturnType<typeof setTimeout>;
    let checking = false;
    const verify = async () => {
      if (checking || document.hidden || controller.signal.aborted) return;
      clearTimeout(timer);
      checking = true;
      const response = await client.call<true | IntradayMark[]>("verifyExecutionContext", {
        contextId: report.contextId, day: report.day, ...(markIds.length ? { markIds } : {}),
      }, { signal: controller.signal }).catch(() => false);
      checking = false;
      if (controller.signal.aborted) return;
      if (response !== true && !Array.isArray(response)) {
        scope.current = null;
        setReport(undefined); setMarks(new Map()); setBalances(new Map()); setFeeText(""); setRateText(""); clearSelection(); setIssue(contextIssue);
        return;
      }
      if (Array.isArray(response) && response.length) setMarks(previous => {
        let next = previous;
        for (const mark of response) {
          if (!mark || !wanted.has(mark.id) || !Number.isFinite(mark.last) || mark.last <= 0 || !Number.isFinite(mark.lastAt)) continue;
          const existing = next.get(mark.id);
          if (existing && (mark.lastAt < existing.lastAt || mark.lastAt === existing.lastAt && mark.last === existing.last)) continue;
          if (next === previous) next = new Map(previous);
          next.set(mark.id, mark);
        }
        return next;
      });
      if (!document.hidden) timer = setTimeout(() => void verify(), 2000);
    };
    if (markIds.length) void verify();
    else timer = setTimeout(() => void verify(), 2000);
    document.addEventListener("visibilitychange", verify);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", verify);
    };
  }, [report, markIds]);

  const results = useMemo(() => classified.map(({ group, classification, availableCi, adjustmentBase }) => ({
    group, availableCi, adjustmentBase, ...valueIntradayTrades(classification, validFee ? fee / 100 : 0, a3500, marks.get(group.instrument.id)),
  })), [classified, fee, validFee, a3500, marks]);
  const positionOnlyRows = useMemo(() => {
    const rows = new Map<string, { instrument: IntradayInstrument; position: IntradayPosition }>();
    for (const { instrument, opening } of report?.groups ?? []) {
      for (const position of opening?.otherPositions ?? []) {
        const key = positionKey(instrument, position.settlement);
        if (!byPosition.has(key)) rows.set(key, { position, instrument: { ...instrument, label: instrument.ticker ?? instrument.label,
          settlement: position.settlement } });
      }
    }
    return rows;
  }, [report, byPosition]);
  const operations = useMemo(() => {
    const byTicker = new Map<string, OperationLine[]>();
    for (const line of results) {
      if (!line.group.fills.length && !line.group.issue) continue;
      const instrument = line.group.instrument;
      const ticker = instrument.ticker ?? instrument.label;
      const lines = byTicker.get(ticker) ?? [];
      lines.push(line);
      byTicker.set(ticker, lines);
    }
    return [...byTicker].sort(([a], [b]) => a.localeCompare(b, "es-AR"));
  }, [results]);
  const trades = useMemo(() => results.flatMap(result => result.trades), [results]);
  const totals = useMemo(() => summarizeIntraday(selected.size ? trades.filter(trade => selected.has(trade.entry.id)) : trades), [trades, selected]);
  const currencies = useMemo(() => [...new Set(results.flatMap(({ group }) => group.instrument.currency ? [group.instrument.currency] : []))]
    .sort(), [results]);
  const incomplete = results.filter(result => result.issue);
  const incompleteCurrencies = new Set(incomplete.map(({ group }) => group.instrument.currency));
  const reconstructed = results.filter(({ group, issue }) => !issue && group.opening && !balances.has(group.instrument.id)).length;
  const shortAdjusted = results.filter(({ group, issue }) => !issue && balances.get(group.instrument.id)?.kind === "shortCapacity").length;
  const selectedCount = trades.filter(trade => selected.has(trade.entry.id)).length;
  const executionCount = useMemo(() => (report?.groups ?? []).reduce((total, group) => total + group.fills.length, 0), [report]);
  const toggleTrade = (id: number, checked: boolean) => {
    setSelected(previous => {
      const next = new Set(previous);
      if (checked) next.add(id); else next.delete(id);
      return next;
    });
  };

  function confirmBalance(id: string, adjustment?: OpeningBalanceAdjustment) {
    setBalances(previous => {
      const next = new Map(previous);
      if (adjustment) next.set(id, adjustment);
      else next.delete(id);
      return next;
    });
    clearSelection();
  }

  const showBalances = results.length > 0 && report?.unmatched === 0;

  return <section className="ct-pnl" aria-label="P/L de aperturas de hoy">
    <style>{styles}</style>
    <header className="ct-pnl-overview">
      {embedded && <MatrizRefreshButton label="Actualizar" busy={busy} hasReport={!!report} onRefresh={() => void refresh()} />}
      {report && <section className="ct-pnl-totals" aria-label="Resultado por moneda">
        {currencies.map(currency => {
          const total = totals.find(item => item.currency === currency);
          const needsReconciliation = incompleteCurrencies.has(currency) || incompleteCurrencies.has(undefined);
          const unpricedOpenings = total?.unpricedOpenings ?? 0;
          const pendingIsSubtotal = unpricedOpenings > 0 && total?.valuedPending !== undefined;
          const missing = report.unmatched || needsReconciliation ? "N/D" : "—";
          const value = (value: number | undefined, unit: string) => total ? <Metric value={validFee ? value : undefined} unit={unit} /> : missing;
          return <article key={currency} data-currency={currency}>
            <h4>
              <img src={currencyFlags[currency]} alt="" width={22} height={14} />
              <span className="ct-pnl-currency-code">{currencyLabel(currency)}</span>
              <span className="ct-pnl-currency-percent">
                {value(total ? pnlPercent(total.basis, total.realized, total.pending) : undefined, "%")}
              </span>
            </h4>
            <dl>
              <div><dt>Realizado</dt><dd>{value(total?.realized, "")}</dd></div>
              <div><dt>{pendingIsSubtotal ? "Pendiente (subtotal)" : "Pendiente"}</dt>
                <dd>{value(pendingIsSubtotal ? total?.valuedPending : total?.pending, "")}</dd></div>
            </dl>
            {unpricedOpenings > 0 && <small className="ct-pnl-unpriced">
              {numbers.format(unpricedOpenings)} {unpricedOpenings === 1 ? "apertura sin precio" : "aperturas sin precio"}
            </small>}
            {total?.gross && <small className="ct-pnl-gross">Bruto · DDMM incompletos</small>}
            {total && needsReconciliation && <small>Subtotal · Por conciliar</small>}
          </article>;
        })}
        {!currencies.length && <small>Sin resultados por moneda.</small>}
      </section>}
      {report && <p className="ct-pnl-context">
        Cuenta activa de Matriz · {dayLabel(report.day)} · Lectura {time.format(report.capturedAt)} (Argentina)
      </p>}
    </header>
    {busy && <p role="status">Leyendo el reporte de la cuenta activa…</p>}
    {issue && <p role="alert" className="ct-pnl-warning">{issue}</p>}
    {!embedded && !report && <p>Abrí ChuchoTriz dentro de Matriz para leer las ejecuciones de la cuenta activa.</p>}
    {report && <>
      {report.unmatched > 0 && <p role="alert" className="ct-pnl-warning">
        Matriz devolvió {report.unmatched} ejecución(es) sin identificar. Volvé a cargar para calcular el P/L de la cuenta.
      </p>}
      <div className="ct-pnl-workspace">
        <header className="ct-pnl-workspace-header">
          <div className="ct-pnl-actions">
            <div className="ct-pnl-view-tabs ct-pnl-primary-tabs" role="tablist" aria-label="P/L de hoy" onKeyDown={event => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
              event.preventDefault();
              const next = event.key === "Home" ? "operations" : event.key === "End" ? "balances"
                : section === "operations" ? "balances" : "operations";
              setSection(next);
              document.getElementById(`${sectionsId}-${next}-tab`)?.focus();
            }}>
              {pnlTabs.map(([id, label]) => <button key={id} type="button" role="tab" id={`${sectionsId}-${id}-tab`}
                aria-controls={`${sectionsId}-${id}`} aria-selected={section === id} tabIndex={section === id ? 0 : -1}
                onClick={() => setSection(id)}>{label}</button>)}
            </div>
            {section === "operations" && operations.length > 0 &&
              <small>{numbers.format(operations.length)} tickers · {numbers.format(trades.length)} aperturas · {numbers.format(executionCount)} ejecuciones</small>}
            {section === "balances" && showBalances && <small>{[
              reconstructed > 0 && `${reconstructed} reconstruidos`, shortAdjusted > 0 && `Ajustes short ${shortAdjusted}`,
              incomplete.length > 0 && `${incomplete.length} por revisar`,
            ].filter(Boolean).join(" · ")}</small>}
          </div>
          <div className="ct-pnl-actions" hidden={section !== "operations" || operations.length === 0}>
            {selectedCount > 0 && <>
              <small>{selectedCount} seleccionados</small>
              <button type="button" onClick={() => setSelected(new Set())}>Quitar selección</button>
            </>}
            <small>DDMM estimados · PPT</small>
            {a3500Day && (publishedRate !== undefined ? <small>A 3500 BCRA {numbers.format(publishedRate)}</small> :
              <label>A 3500 (ARS/USD) <input inputMode="decimal" value={rateText} placeholder="Sin dato" maxLength={16}
                aria-invalid={(rateText.trim() !== "" && a3500 === undefined) || undefined} onChange={event => setRateText(event.target.value)} /></label>)}
            <label>Comisión ALyC % por lado <input inputMode="decimal" value={feeText} placeholder="Opcional" maxLength={12}
              aria-invalid={!validFee || undefined} onChange={event => setFeeText(event.target.value)} /></label>
          </div>
        </header>
        <div className="ct-pnl-workspace-panel" data-pnl-section="operations" role="tabpanel"
          id={`${sectionsId}-operations`} aria-labelledby={`${sectionsId}-operations-tab`}
          hidden={section !== "operations"} tabIndex={operations.length === 0 ? 0 : undefined}>
          {operations.length > 0 ? <>
            {(incomplete.length > 0 || report.unmatched > 0) && trades.length > 0 && <small>Subtotal de aperturas confirmadas</small>}
            {!validFee && <p role="alert" className="ct-pnl-warning">Ingresá una comisión entre 0 y 100% para mostrar el P/L.</p>}
            {a3500Day && a3500 === undefined && <p className="ct-pnl-note">Para calcular los derechos en pesos, cargá
              el <a href={`${officialDollarApi}?desde=${a3500Day}&hasta=${a3500Day}`} target="_blank" rel="noreferrer">A 3500 del BCRA de la rueda</a>.</p>}
            {a3500Day && rateText.trim() && a3500 === undefined && <p role="alert" className="ct-pnl-warning">Ingresá el A 3500 sin separador de miles, por ejemplo 1600,25.</p>}
            <div className="ct-pnl-table ct-pnl-trades-table" tabIndex={0} role="region" aria-label="Operaciones de hoy">
              <table><thead><tr><th>Ticker</th><th>Moneda</th><th>Aperturas / Estado</th><th>Ejecuciones</th><th>Saldo / Inicial</th>
                <th>Realizado</th><th>Pendiente</th><th>P/L %</th></tr></thead>
                {operations.map(([ticker, lines]) => <TickerOperations key={ticker} ticker={ticker} lines={lines} blocked={report.unmatched > 0}
                  controls={{ selected, toggleTrade, activeTrade: detail, toggleDetail: setDetail, detailTrigger, validFee }} />)}
              </table>
            </div>
          </> : <p role="status">{report.unmatched > 0
            ? "No hay ejecuciones identificadas en el reporte."
            : "No hay ejecuciones para P/L en esta rueda."}</p>}
        </div>
        <div className="ct-pnl-workspace-panel" data-pnl-section="balances" role="tabpanel"
          id={`${sectionsId}-balances`} aria-labelledby={`${sectionsId}-balances-tab`}
          hidden={section !== "balances"} tabIndex={!showBalances ? 0 : undefined}>
          {showBalances ? <>
            <p>Mostramos la tenencia de las especies operadas por plazo. Las ventas a 24 h sin contraparte en la rueda pueden
              cerrar tenencia inicial de CI, después de cubrir el excedente de ventas de CI.</p>
            <p className="ct-pnl-note">Si la ALyC cargó nominales para habilitar ventas, elegí «Nominales habilitados para short».
              El P/L usa como saldo propio la diferencia.</p>
            {report.openingIssue && <p className="ct-pnl-warning">{report.openingIssue}</p>}
            <div className="ct-pnl-table ct-pnl-balances" role="region" tabIndex={0} aria-label="Saldos iniciales por instrumento y plazo">
              <table><thead><tr><th>Instrumento</th><th>Moneda</th><th>Inicial</th><th>Rueda</th><th>Total</th>
                <th>Compras</th><th>Ventas</th><th>Hora de posición</th><th>Ajuste</th></tr></thead>
                <tbody key={`${report.contextId}-${report.day}`}>{results.map(result => <OpeningQuantity
                  key={`${result.group.instrument.id}:${result.adjustmentBase}`}
                  group={result.group} adjustment={balances.get(result.group.instrument.id)} availableCi={result.availableCi} adjustmentBase={result.adjustmentBase}
                  confirm={adjustment => confirmBalance(result.group.instrument.id, adjustment)} issue={result.issue} priorClosed={result.priorClosed} />)}
                {[...positionOnlyRows].map(([key, { position, instrument }]) => <tr className="ct-pnl-opening" key={key}>
                  <th scope="row"><strong>{gridName(instrument)}</strong><small>Posición de Matriz</small></th>
                  <td>{currencyLabel(instrument.currency)}</td><PositionCells position={position} /><td>—</td>
                </tr>)}</tbody>
              </table>
            </div>
          </> : <p role="status">{report.unmatched > 0
            ? "Actualizá el reporte para conciliar los saldos iniciales."
            : "No hay saldos iniciales para las operaciones de esta rueda."}</p>}
        </div>
      </div>
      <details className="ct-pnl-method ct-pnl-note">
        <summary>Cómo se calcula el P/L</summary>
        <p>Primero se emparejan por FIFO las compras y ventas de la rueda en cada línea de negociación.
          El saldo inicial se aplica a los nominales que quedan sin emparejar.
          La etiqueta Long indica que el trade empieza con una compra y Short que empieza con una venta.</p>
        <p>P/L % = (realizado + pendiente) ÷ base bruta de entrada.
          Los DDMM usan las tarifas base de BYMA y A3 sin bonificaciones y suponen rueda precio-tiempo (PPT).
          La comisión ingresada debe incluir los impuestos que te cobra la ALyC.</p>
        <p>En opciones BYMA, los derechos se calculan sobre la prima negociada. El ejercicio tiene su propio arancel.</p>
        <p>Los gastos de salida de posiciones pendientes se estiman al precio de valuación. A3 usa los importes publicados en su tarifario, antes de impuestos.
          Cuando faltan DDMM, el trade y el total correspondiente se muestran en bruto. Revisá en Matriz los cierres entre plazos o monedas.</p>
      </details>
    </>}
  </section>;
}
