import { useEffect, useMemo, useRef, useState } from "react";
import { MarketReader } from "../optionsSimulator/market";
import { bonds, bondCategoryLabels, bondCurrencies, evaluateBond, type BondCurrency, type BondQuote } from "./bonds";
import { calendarEnd, calendarStart, dayMilliseconds, marketDay, previousSession, settlementDate, tradingDay, validDate } from "./calendar";
import { formatDate } from "./Configuration";
import { YieldChart } from "./CurveChart";
import { positive } from "./model";

const markets: BondCurrency[] = ["USD", "ARS", "EXT"];
const numbers = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const amount = (value?: number, suffix = "") => value === undefined ? "—" : numbers.format(value) + suffix;
const clock = new Intl.DateTimeFormat("es-AR", { timeStyle: "medium", timeZone: "America/Argentina/Buenos_Aires" });
const supportedHost = /^(?:.+\.)?xoms\.com\.ar$|^remarkets\.matriz\.com\.ar$|^127\.0\.0\.1$/;
type Snapshot = { currency: BondCurrency; quotes: Record<string, BondQuote>; at: number; issue?: string };

function useBondMarket(currency: BondCurrency) {
  const [result, setResult] = useState<Snapshot>();
  const [visible, setVisible] = useState(() => !document.hidden);
  const reader = useRef<MarketReader>(null);
  const supported = supportedHost.test(location.hostname) && typeof globalThis.chrome?.runtime?.getURL === "function";
  useEffect(() => {
    const update = () => {
      if (document.hidden) setResult(undefined);
      setVisible(!document.hidden);
    };
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    if (!supported || !visible) return;
    const client = new MarketReader("ratio-operations-reader.js");
    reader.current = client;
    return () => { reader.current = null; client.dispose(); };
  }, [supported, visible]);
  useEffect(() => {
    const client = reader.current;
    if (!client || !visible) return;
    setResult(undefined);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const species = bonds.map(bond => ({ ticker: bond.species[currency], currency }));
    const read = async () => {
      try {
        const { quotes, connected } = await client.call<{ connected: boolean; quotes: Record<string, BondQuote> }>(
          "bondCurveMarket", { species }, { signal: controller.signal, canDispatch: () => !document.hidden });
        if (!controller.signal.aborted) setResult({ currency, quotes, at: Date.now(), issue: connected ? undefined : "Mercado desconectado." });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ currency, quotes: {}, at: Date.now(),
          issue: error instanceof Error ? error.message : "No se pudo leer el mercado." });
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void read(), 5000);
      }
    };
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [currency, supported, visible]);
  const snapshot = result?.currency === currency && visible ? result : undefined;
  return { snapshot, supported };
}

export default function BondCurve() {
  const [currency, setCurrency] = useState<BondCurrency>("USD");
  const [selected, setSelected] = useState(bonds[0].id);
  const [expanded, setExpanded] = useState(false);
  const [reference, setReference] = useState({ session: "", value: "" });
  const [manual, setManual] = useState({ session: "", value: "" });
  const { snapshot, supported } = useBondMarket(currency);
  const now = snapshot?.at ?? Date.now();
  const today = marketDay(now);
  const covered = today >= calendarStart && today <= calendarEnd;
  const session = covered && !tradingDay(today) ? previousSession(today) ?? today : today;
  const calendarSettlement = settlementDate(session);
  const enteredDate = manual.session === session ? manual.value : "";
  const weekday = new Date(enteredDate).getUTCDay();
  const nextDay = new Date(Date.parse(session) + dayMilliseconds).toISOString().slice(0, 10);
  const settlement = calendarSettlement ?? (validDate(enteredDate) && enteredDate > session && weekday > 0 && weekday < 6 ? enteredDate : undefined);
  const mepInput = reference.session === session ? reference.value : "";
  const mep = /^\d+(?:[.,]\d+)?$/.test(mepInput.trim()) ? Number(mepInput.trim().replace(",", ".")) : undefined;
  const rows = useMemo(() => bonds.map(bond => ({
    bond, ...evaluateBond(bond, currency, snapshot?.quotes[`${bond.species[currency]}/${currency}`], session, now, settlement, mep),
  })), [currency, snapshot, session, now, settlement, mep]);
  const active = rows.find(row => row.bond.id === selected) ?? rows[0];
  const points = rows.flatMap(row => row.duration === undefined || row.tir === undefined ? []
    : [{ ticker: row.bond.id, label: row.ticker, x: row.duration, y: row.tir, category: row.bond.category }]);
  const issue = !supported ? "Abrí Curva y tabla dentro de Matriz para ver cotizaciones."
    : !snapshot ? "Esperando cotizaciones de Matriz…" : snapshot.issue;
  const tirLabel = currency === "ARS" ? "TIR USD estimada" : "TIR USD";
  function select(id: string) {
    if (id === selected) return;
    setSelected(id);
    setExpanded(false);
  }

  return <div className="ct-bond-curve">
    <div className="ct-curve-heading">
      <div><h2>Curva y detalle</h2><p className="ct-curve-muted">Bonos en USD · BYMA 24 h · Último operado</p></div>
    </div>
    <div className="ct-curve-controls">
      <label>Cotización
        <select aria-label="Cotización" value={currency} onChange={event => setCurrency(event.currentTarget.value as BondCurrency)}>
          {markets.map(market => <option value={market} key={market}>{bondCurrencies[market]}</option>)}
        </select>
      </label>
      {currency === "ARS" && <label>MEP de referencia de la rueda (ARS/USD)
        <input type="text" inputMode="decimal" size={9} value={mepInput}
          onChange={event => setReference({ session, value: event.currentTarget.value })} />
      </label>}
      {!calendarSettlement && <label>Liquidación 24 h según Matriz
        <input type="date" min={nextDay} value={enteredDate} onChange={event => setManual({ session, value: event.currentTarget.value })} />
      </label>}
      <p className="ct-curve-muted">Rueda {formatDate(session)} · Liquida {formatDate(settlement)}{settlement && !calendarSettlement ? " (ingresada)" : ""}</p>
    </div>
    {currency === "ARS" && mepInput && !positive(mep) && <p role="alert">Ingresá un MEP mayor que cero, sin separador de miles.</p>}
    {issue && <p role="status">{issue}</p>}
    {!settlement && <p role="status">El calendario BYMA disponible no confirma la liquidación de esta rueda. Ingresá la fecha informada por Matriz para calcular la TIR.</p>}
    <div className="ct-curve-grid">
      <section className="ct-curve-card" aria-label="Curva de rendimientos">
        <h3>{tirLabel}</h3>
        <YieldChart current={points} selected={active.bond.id} onSelect={select} bonds />
      </section>
      <section className="ct-curve-card ct-bond-detail" aria-label="Detalle del bono">
        <h3>{active.ticker} <small>{active.bond.issuer}</small></h3>
        <div className="ct-bond-readings">
          <dl>
            <div><dt>Precio por VNO 100</dt><dd>{amount(active.price, ` ${bondCurrencies[currency]}`)}</dd></div>
            <div><dt>{tirLabel}</dt><dd>{amount(active.tir, " %")}</dd></div>
            <div><dt>Duración</dt><dd>{amount(active.duration, " años")}</dd></div>
          </dl>
          {currency === "ARS" && active.priceInUsd !== undefined && <p>Precio convertido {amount(active.priceInUsd, " USD MEP")}</p>}
          {active.at !== undefined && <p>Último operado {clock.format(active.at)} (Buenos Aires)</p>}
          {!issue && active.issue && <p>{active.issue}</p>}
        </div>
        <div className="ct-bond-flows">
          <h4>Flujo contractual · USD por VNO 100</h4>
          <a href={active.bond.source} target="_blank" rel="noreferrer">Condiciones oficiales</a>
          {active.flows.length ? <>
            <div className="ct-curve-table">
              <table aria-label="Calendario de pagos">
                <thead><tr><th scope="col">Fecha contractual</th><th scope="col">Interés</th><th scope="col">Capital</th><th scope="col">Total</th></tr></thead>
                <tbody>{(expanded ? active.flows : active.flows.slice(0, 3)).map(flow =>
                  <tr key={flow.date}><th scope="row">{formatDate(flow.date)}</th><td>{amount(flow.interest)}</td>
                    <td>{amount(flow.principal)}</td><td>{amount(flow.interest + flow.principal)}</td></tr>)}</tbody>
              </table>
            </div>
            {active.flows.length > 3 && <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? "Mostrar próximos 3" : `Ver los ${active.flows.length} pagos`}
            </button>}
          </> : <p>Sin pagos futuros.</p>}
        </div>
      </section>
    </div>
    <section className="ct-curve-card ct-bond-comparison" aria-label="Tabla comparativa de bonos">
      <h3>Instrumentos</h3>
      <div className="ct-curve-table">
        <table>
          <thead><tr><th scope="col">Especie</th><th scope="col">Tipo</th><th scope="col">Pago</th><th scope="col">Precio por VNO 100</th>
            <th scope="col">{tirLabel}</th><th scope="col">Duración</th><th scope="col">Próximo pago</th>
            <th scope="col">Vencimiento</th><th scope="col">Estado</th></tr></thead>
          <tbody>{rows.map(row => <tr key={row.bond.id} data-selected={row.bond.id === active.bond.id} onClick={() => select(row.bond.id)}>
            <th scope="row"><button type="button" aria-pressed={row.bond.id === active.bond.id}>{row.ticker}</button></th>
            <td>{bondCategoryLabels[row.bond.category]}</td><td>USD</td><td>{amount(row.price, ` ${bondCurrencies[currency]}`)}</td>
            <td>{amount(row.tir, " %")}</td><td>{amount(row.duration, " a")}</td>
            <td>{formatDate(row.flows[0]?.date)}</td><td>{formatDate(row.maturity)}</td><td>{issue ?? row.issue ?? "—"}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
    <p className="ct-bond-method ct-curve-muted">TIR efectiva anual bruta al vencimiento, ACT/365, con fechas contractuales y sin costos ni canje entre plazas.</p>
  </div>;
}
