import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { MarketReader } from "./optionsSimulator/market";
import { marketRight, usesA3500, type MarketCharges } from "./intradayMarketFees";
import { officialDollarApi, readDollarRate, readOfficialDollarDay } from "./ratios/officialDollar";
import { classifyIntradayTrades, effectiveOpeningQuantity, pnlPercent, readIntradayReport, readOpeningQuantity, summarizeIntraday,
  valueIntradayTrades, type IntradayGroup, type IntradayInstrument, type IntradayReport, type IntradayTrade, type Mark,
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
const settlementLabel = (value?: string) => value === "1" ? "CI" : value === "2" ? "24 h" : value;
const instrumentLine = (instrument: IntradayInstrument) =>
  [marketLabel(instrument.market), settlementLabel(instrument.settlement)].filter(Boolean).join(" · ");
const gridName = (instrument: IntradayInstrument) => [instrument.label, instrumentLine(instrument)].filter(Boolean).join(" · ");
const nameOf = (instrument: IntradayInstrument) => [gridName(instrument), instrument.currency && currencyLabel(instrument.currency)]
  .filter(Boolean).join(" · ");
const sideOf = (quantity: number) => quantity > 0 ? "Compra" : "Venta";
const contextIssue = "Cambió la cuenta, la rueda o la conexión. Volvé a cargar las ejecuciones.";
const pageSize = 100;

function demoReport(): IntradayReport {
  const opened = Date.parse("2026-12-07T11:00:00-03:00");
  const fill = (id: number, quantity: number, price: number) => ({ id, timestamp: opened + id * 60000, quantity, price });
  return { day: "2026-12-07", capturedAt: opened + 3600000, contextId: "demo", unmatched: 0, groups: [
    { instrument: { id: "ggal", label: "GGAL", market: "bm", cfi: "ESXXXX", currency: "ARS", factor: 1, last: 6180, lastAt: opened + 3300000, bid: 6170, ask: 6190 },
      fills: [fill(1, 100, 6000), fill(6, -40, 6120)] },
    { instrument: { id: "bma", label: "BMA", market: "bm", cfi: "ESXXXX", currency: "ARS", factor: 1, last: 1014, lastAt: opened + 3360000, bid: 1009, ask: 1018 },
      opening: { quantity: 50, current: -30, bought: 0, sold: 80, reportedAt: opened + 3600000 },
      fills: [fill(3, -80, 1000)] },
    { instrument: { id: "call", label: "GGAL Call 6.000 · Dic", market: "bm", cfi: "OCASPS", underlyingCfi: "ESXXXX", currency: "ARS", factor: 100 },
      fills: [fill(2, 3, 120), fill(7, -3, 132)] },
    { instrument: { id: "al30d", label: "AL30D", market: "bm", cfi: "DBXXXX", currency: "USD", factor: 0.01, last: 65.4, lastAt: opened + 3420000, bid: 65.35, ask: 65.45 },
      fills: [fill(5, -1000, 65)] },
  ] };
}

function Metric({ value, unit }: { value?: number; unit: string }) {
  if (value === undefined || !Number.isFinite(value)) return <span className="ct-pnl-warning" title="Valuación no disponible">N/D</span>;
  return <span className={value > 0 ? "ct-pnl-positive" : value < 0 ? "ct-pnl-negative" : undefined}>
    {amounts.format(value)}{unit && (unit === "%" ? unit : ` ${unit}`)}
  </span>;
}

function OpeningQuantity({ group, adjustment, confirm, issue, priorClosed }: {
  group: IntradayGroup;
  adjustment?: OpeningBalanceAdjustment;
  confirm: (adjustment?: OpeningBalanceAdjustment) => void;
  issue?: string;
  priorClosed: number;
}) {
  const opening = group.opening;
  const initial = opening?.quantity;
  const adjusted = adjustment?.quantity ?? initial;
  const effective = effectiveOpeningQuantity(initial, adjustment);
  const [kind, setKind] = useState(adjustment?.kind ?? "own");
  const [draft, setDraft] = useState(adjusted === undefined ? "" : editQuantity.format(adjusted));
  const [error, setError] = useState(false);
  const label = nameOf(group.instrument);
  const canAdjustShort = Boolean(opening && opening.quantity > 0 && opening.sold > 0) || adjustment?.kind === "shortCapacity";
  const adjustingShort = kind === "shortCapacity";
  const shortIssue = adjustment?.kind === "shortCapacity" && effective === undefined;
  const field = adjustingShort ? "Nominales habilitados para short" : "Saldo inicial";
  return <tr className="ct-pnl-opening">
    <th scope="row"><strong>{gridName(group.instrument)}</strong><small>{group.fills.length} ejecuciones
      {adjustment?.kind === "own" && <> · Saldo manual {numbers.format(adjustment.quantity)}</>}
      {adjustment?.kind === "shortCapacity" && <> · {numbers.format(adjustment.quantity)} habilitados para short
        {effective !== undefined && <> · Saldo propio inicial {numbers.format(effective)}</>}</>}
      {!adjustment && opening && <> · Conciliado con Matriz</>}
      {priorClosed > 0 && <> · {numbers.format(priorClosed)} cierran saldo anterior</>}
    </small></th>
    <td>{currencyLabel(group.instrument.currency)}</td>
    <td>{opening ? numbers.format(opening.quantity) : "—"}</td>
    <td>{opening ? signedNumbers.format(opening.bought - opening.sold) : "—"}</td>
    <td>{opening ? numbers.format(opening.current) : "—"}</td>
    <td>{opening ? numbers.format(opening.bought) : "—"}</td>
    <td>{opening ? numbers.format(opening.sold) : "—"}</td>
    <td>{opening ? time.format(opening.reportedAt) : "—"}</td>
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

function TradeDetail({ trade, mark, close }: { trade: IntradayTrade; mark: Mark; close: () => void }) {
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
        {trade.remaining > 0 && <tr><td>{mark === "last" && trade.mark && trade.instrument.lastAt ? time.format(trade.instrument.lastAt) : "—"}</td>
          <td>{mark === "last" ? trade.instrument.lastSource === "execution" ? "Precio corroborado por ejecución" : "Último operado" :
            trade.entry.quantity > 0 ? "Bid indicativo" : "Ask indicativo"}</td>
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
  mark: Mark;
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
  validFee, mark }: TradeControls & { instrument: IntradayInstrument; trades: IntradayTrade[] }) {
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
          <TradeDetail trade={trade} mark={mark} close={() => { toggleDetail(undefined); detailTrigger.current?.focus(); }} />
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
  const label = single ? [ticker, instrumentLine(single.group.instrument)].filter(Boolean).join(" · ") : ticker;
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
        <button className="ct-pnl-expand" type="button" aria-expanded={expanded}
          aria-controls={expanded ? panelId : undefined}>
          {label}
        </button>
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

export default function IntradayPnl({ embedded }: { embedded: boolean }) {
  const reader = useRef<MarketReader | null>(null);
  const revision = useRef(0);
  const scope = useRef<Pick<IntradayReport, "contextId" | "day"> | null>(null);
  const detailTrigger = useRef<HTMLButtonElement>(null);
  const [report, setReport] = useState<IntradayReport>();
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const [mark, setMark] = useState<Mark>("last");
  const [feeText, setFeeText] = useState("");
  const [rateText, setRateText] = useState("");
  const [officialRate, setOfficialRate] = useState<{ day: string; rate: number }>();
  const [balances, setBalances] = useState(new Map<string, OpeningBalanceAdjustment>());
  const [selected, setSelected] = useState(new Set<number>());
  const [detail, setDetail] = useState<number>();
  const [operationsOpen, setOperationsOpen] = useState(true);
  const [balancesOpen, setBalancesOpen] = useState(false);
  const operationsId = useId();
  const isDemo = report?.contextId === "demo";

  const clearSelection = () => { setSelected(new Set()); setDetail(undefined); };

  const refresh = useCallback(async () => {
    const currentRevision = ++revision.current;
    setReport(undefined); setIssue(""); setBusy(true); setMark("last"); clearSelection();
    try {
      const client = reader.current ??= new MarketReader("options-executions-reader.js");
      const next = readIntradayReport(await client.call<IntradayReport>("intradayExecutions"));
      if (currentRevision !== revision.current) return;
      if (scope.current?.contextId !== next.contextId || scope.current?.day !== next.day) {
        setBalances(new Map()); setFeeText(""); setRateText("");
      }
      scope.current = { contextId: next.contextId, day: next.day };
      setReport(next);
    } catch (error) {
      if (currentRevision !== revision.current) return;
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

  useEffect(() => {
    const client = reader.current;
    if (!report || !client || isDemo) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let checking = false;
    const verify = async () => {
      if (checking || document.hidden || controller.signal.aborted) return;
      clearTimeout(timer);
      checking = true;
      const valid = await client.call("verifyExecutionContext", { contextId: report.contextId, day: report.day },
        { signal: controller.signal }).catch(() => false);
      checking = false;
      if (controller.signal.aborted) return;
      if (valid !== true) {
        scope.current = null;
        setReport(undefined); setBalances(new Map()); setFeeText(""); setRateText(""); clearSelection(); setIssue(contextIssue);
      } else if (!document.hidden) timer = setTimeout(() => void verify(), 2000);
    };
    timer = setTimeout(() => void verify(), 2000);
    document.addEventListener("visibilitychange", verify);
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", verify);
    };
  }, [report, isDemo]);

  const a3500Day = report && !isDemo && !report.unmatched && report.groups.some(({ instrument, fills }) =>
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
  const classified = useMemo(() => (report?.groups ?? []).map(group => ({ group, classification: report?.unmatched ?
    { trades: [], priorClosed: 0 } : classifyIntradayTrades(group, effectiveOpeningQuantity(group.opening?.quantity, balances.get(group.instrument.id))),
  })), [report, balances]);
  const results = useMemo(() => classified.map(({ group, classification }) => ({
    group, ...valueIntradayTrades(classification, mark, validFee ? fee / 100 : 0, a3500),
  })), [classified, mark, fee, validFee, a3500]);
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

  function demo() {
    scope.current = null;
    setIssue(""); setMark("last"); setFeeText(""); setRateText(""); clearSelection();
    setBalances(new Map(["ggal", "call", "al30d"].map(id => [id, { kind: "own", quantity: 0 }])));
    setReport(demoReport());
  }

  function confirmBalance(id: string, adjustment?: OpeningBalanceAdjustment) {
    setBalances(previous => {
      const next = new Map(previous);
      if (adjustment) next.set(id, adjustment);
      else next.delete(id);
      return next;
    });
    clearSelection();
  }

  return <section className="ct-pnl" aria-label="P/L de aperturas de hoy">
    <style>{styles}</style>
    <header className="ct-pnl-overview">
      {report && <section className="ct-pnl-totals" aria-label="Resultado por moneda">
        {currencies.map(currency => {
          const total = totals.find(item => item.currency === currency);
          const needsReconciliation = incompleteCurrencies.has(currency) || incompleteCurrencies.has(undefined);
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
              <div><dt>Pendiente</dt><dd>{value(total?.pending, "")}</dd></div>
            </dl>
            {total?.gross && <small className="ct-pnl-gross">Bruto · DDMM incompletos</small>}
            {total && needsReconciliation && <small>Subtotal · Por conciliar</small>}
          </article>;
        })}
        {!currencies.length && <small>Sin resultados por moneda.</small>}
      </section>}
      {report && <p className="ct-pnl-context">
        {isDemo ? "Datos ficticios" : "Cuenta activa de Matriz"} · {dayLabel(report.day)} · Lectura {time.format(report.capturedAt)} (Argentina)
      </p>}
      <div className="ct-pnl-actions">
        {embedded && <button type="button" className="ct-pnl-refresh" disabled={busy} onClick={() => void refresh()}>
          <span className="ct-pnl-refresh-icon" aria-hidden="true" />Actualizar
        </button>}
        <button type="button" disabled={busy} onClick={demo}>Probar con datos ficticios</button>
      </div>
    </header>
    {busy && <p role="status">Leyendo el reporte de la cuenta activa…</p>}
    {issue && <p role="alert" className="ct-pnl-warning">{issue}</p>}
    {!embedded && !report && <p>Abrí ChuchoTriz dentro de Matriz para leer las ejecuciones de la cuenta activa.</p>}
    {report && <>
      {report.unmatched > 0 && <p role="alert" className="ct-pnl-warning">
        Matriz devolvió {report.unmatched} ejecución(es) sin identificar. Volvé a cargar para calcular el P/L de la cuenta.
      </p>}
      {report.groups.length === 0 && report.unmatched === 0 && <p role="status">Matriz no devolvió ejecuciones de esta rueda.</p>}
      {operations.length > 0 && <section className="ct-pnl-disclosure" data-pnl-section="operations">
        <header className="ct-pnl-operations-header">
          <div className="ct-pnl-actions">
            <button type="button" className="ct-pnl-expand" aria-expanded={operationsOpen} aria-controls={operationsId}
              onClick={() => setOperationsOpen(!operationsOpen)}>Operaciones de hoy</button>
            <small>{numbers.format(operations.length)} tickers · {numbers.format(trades.length)} aperturas · {numbers.format(executionCount)} ejecuciones</small>
          </div>
          <div className="ct-pnl-actions">
            {selectedCount > 0 && <>
              <small>{selectedCount} seleccionados</small>
              <button type="button" onClick={() => setSelected(new Set())}>Quitar selección</button>
            </>}
            {isDemo && <label>Valuación <select value={mark} onChange={event => setMark(event.target.value as Mark)}>
              <option value="last">Último de la rueda</option><option value="book">Puntas indicativas</option>
            </select></label>}
            <small>DDMM estimados · PPT</small>
            {a3500Day && (publishedRate !== undefined ? <small>A 3500 BCRA {numbers.format(publishedRate)}</small> :
              <label>A 3500 (ARS/USD) <input inputMode="decimal" value={rateText} placeholder="Sin dato" maxLength={16}
                aria-invalid={(rateText.trim() !== "" && a3500 === undefined) || undefined} onChange={event => setRateText(event.target.value)} /></label>)}
            <label>Comisión ALyC % por lado <input inputMode="decimal" value={feeText} placeholder="Opcional" maxLength={12}
              aria-invalid={!validFee || undefined} onChange={event => setFeeText(event.target.value)} /></label>
          </div>
        </header>
        <div id={operationsId} hidden={!operationsOpen}>
          <div className="ct-pnl-section-body ct-pnl-operations-body">
            {(incomplete.length > 0 || report.unmatched > 0) && trades.length > 0 && <small>Subtotal de aperturas confirmadas</small>}
            {mark === "book" && <p className="ct-pnl-note">Bid para long y Ask para short. Comparación con puntas ficticias.</p>}
            {!validFee && <p role="alert" className="ct-pnl-warning">Ingresá una comisión entre 0 y 100% para mostrar el P/L.</p>}
            {a3500Day && a3500 === undefined && <p className="ct-pnl-note">Para calcular los derechos en pesos, cargá
              el <a href={`${officialDollarApi}?desde=${a3500Day}&hasta=${a3500Day}`} target="_blank" rel="noreferrer">A 3500 del BCRA de la rueda</a>.</p>}
            {a3500Day && rateText.trim() && a3500 === undefined && <p role="alert" className="ct-pnl-warning">Ingresá el A 3500 sin separador de miles, por ejemplo 1600,25.</p>}
            <div className="ct-pnl-table ct-pnl-trades-table" tabIndex={0} role="region" aria-label="Operaciones de hoy">
              <table><thead><tr><th>Ticker</th><th>Moneda</th><th>Aperturas / Estado</th><th>Ejecuciones</th><th>Saldo / Inicial</th>
                <th>Realizado</th><th>Pendiente</th><th>P/L %</th></tr></thead>
                {operations.map(([ticker, lines]) => <TickerOperations key={ticker} ticker={ticker} lines={lines} blocked={report.unmatched > 0}
                  controls={{ selected, toggleTrade, activeTrade: detail, toggleDetail: setDetail, detailTrigger, validFee, mark }} />)}
              </table>
            </div>
          </div>
        </div>
      </section>}
      {results.length > 0 && report.unmatched === 0 && <details className="ct-pnl-disclosure" data-pnl-section="balances"
        open={balancesOpen} onToggle={event => setBalancesOpen(event.currentTarget.open)}>
        <summary>Saldos iniciales para el P/L <small>{[
          reconstructed > 0 && `${reconstructed} reconstruidos`, shortAdjusted > 0 && `Ajustes short ${shortAdjusted}`,
          incomplete.length > 0 && `${incomplete.length} por revisar`,
        ].filter(Boolean).join(" · ")}</small></summary>
        <div className="ct-pnl-section-body">
          <p>Tomamos el Inicial de Posición en Matriz para cada plazo. Verificamos Inicial + Rueda = Total
            y cotejamos compras y ventas con las ejecuciones del mismo plazo.</p>
          <p className="ct-pnl-note">Si la ALyC cargó nominales para habilitar ventas, elegí «Nominales habilitados para short».
            El P/L usa como saldo propio la diferencia.</p>
          {report.openingIssue && <p className="ct-pnl-warning">{report.openingIssue}</p>}
          <div className="ct-pnl-table ct-pnl-balances" role="region" tabIndex={0} aria-label="Saldos iniciales por instrumento y plazo">
            <table><thead><tr><th>Instrumento</th><th>Moneda</th><th>Inicial</th><th>Rueda</th><th>Total</th>
              <th>Compras</th><th>Ventas</th><th>Hora de posición</th><th>Ajuste</th></tr></thead>
              <tbody key={`${report.contextId}-${report.day}`}>{results.map(result => <OpeningQuantity key={result.group.instrument.id}
                group={result.group} adjustment={balances.get(result.group.instrument.id)}
                confirm={adjustment => confirmBalance(result.group.instrument.id, adjustment)} issue={result.issue} priorClosed={result.priorClosed} />)}</tbody>
            </table>
          </div>
        </div>
      </details>}
      <details className="ct-pnl-method ct-pnl-note">
        <summary>Cómo se calcula el P/L</summary>
        <p>P/L % = (realizado + pendiente) ÷ base bruta de entrada. El FIFO se calcula por línea de negociación.
          Los DDMM usan las tarifas base de BYMA y A3 sin bonificaciones y suponen rueda precio-tiempo (PPT).
          La comisión ingresada debe incluir los impuestos que te cobra la ALyC.</p>
        <p>En opciones BYMA, los derechos se calculan sobre la prima negociada. El ejercicio tiene su propio arancel.</p>
        <p>Los gastos de salida de posiciones pendientes se estiman al precio de valuación. A3 usa los importes publicados en su tarifario, antes de impuestos.
          Cuando faltan DDMM, el trade y el total correspondiente se muestran en bruto. Revisá en Matriz los cierres entre plazos o monedas.</p>
      </details>
    </>}
  </section>;
}
