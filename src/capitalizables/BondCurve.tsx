import { useEffect, useMemo, useRef, useState } from "react";
import { useBondMarket } from "./bondMarket";
import ToolbarIcon from "../ToolbarIcon";
import { bondCurrencies, bondGroups, bondMarkets, bondSeriesLabels, bonds, defaultMepPair, evaluateBond, getBondSeries, quoteKey,
  type Bond, type BondGroup, type BondCurrency, type BondSpecies } from "./bonds";
import BondConfiguration from "./BondConfiguration";
import BondMepConfiguration from "./BondMepConfiguration";
import { useBondPreferences } from "./bondPreferences";
import { currentSession, dayMilliseconds, marketDay, settlementDate, validDate } from "./calendar";
import { formatDate } from "./Configuration";
import CurveCardHeading from "./CurveCardHeading";
import { YieldChart } from "./CurveChart";
import { bondColumns, type CurveViewProps } from "./curveViewPreferences";
import { positive } from "./model";

const noBonds: Bond[] = [];
const knownCable = new Set(bonds.map(bond => bond.species.EXT));
const numbers = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const changes = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const bondOrder = new Intl.Collator("es-AR", { numeric: true, sensitivity: "base" });
const amount = (value?: number, suffix = "") => value === undefined ? "—" : numbers.format(value) + suffix;
const clock = new Intl.DateTimeFormat("es-AR", { timeStyle: "medium", timeZone: "America/Argentina/Buenos_Aires" });
const groupIcons = { argentina: "bank", "nueva-york": "globe", subsoberano: "pin", on: "building" } as const;

export default function BondCurve({ settings, update, setHidden }: CurveViewProps) {
  const { data, issue: storageIssue } = useBondPreferences();
  const items = data?.items ?? noBonds;
  const pair = data?.mep ?? defaultMepPair;
  const [configuring, setConfiguring] = useState(false);
  const [configuringMep, setConfiguringMep] = useState(false);
  const [returning, setReturning] = useState<"config" | "mep" | null>(null);
  const configureButton = useRef<HTMLButtonElement>(null);
  const mepButton = useRef<HTMLButtonElement>(null);
  const toolbar = useRef<HTMLDivElement>(null);
  const storageAlert = useRef<HTMLParagraphElement>(null);
  const { usdCurrency: currency, usdHiddenGroups, usdHiddenBonds, usdSort: sort, usdSelected: selected } = settings;
  const hiddenBonds = useMemo(() => new Set(usdHiddenBonds), [usdHiddenBonds]);
  const [expanded, setExpanded] = useState(false);
  const [reference, setReference] = useState({ session: "", pair: "", value: "" });
  const [manual, setManual] = useState({ session: "", value: "" });
  const visibleItems = useMemo(() => items.filter(bond => {
    const series = getBondSeries(bond);
    return series === "sin-ley" ? !usdHiddenGroups.includes("argentina") && !usdHiddenGroups.includes("nueva-york") : !usdHiddenGroups.includes(series);
  }), [usdHiddenGroups, items]);
  const mepPair = currency === "ARS" && visibleItems.length ? pair : undefined;
  const species = useMemo(() => {
    const wanted = new Map<string, BondSpecies>();
    for (const item of visibleItems) {
      const ticker = item.species[currency];
      if (ticker) wanted.set(quoteKey(ticker, currency), { ticker, currency,
        ...(currency === "EXT" && knownCable.has(ticker) ? { legacyCable: true } : {}) });
    }
    if (mepPair) {
      wanted.set(quoteKey(mepPair.ars, "ARS"), { ticker: mepPair.ars, currency: "ARS" });
      wanted.set(quoteKey(mepPair.usd, "USD"), { ticker: mepPair.usd, currency: "USD" });
    }
    return [...wanted.values()];
  }, [currency, visibleItems, mepPair]);
  const { snapshot, usdMarket, supported } = useBondMarket(species, mepPair, !configuring && !configuringMep && !!data && !!species.length);
  useEffect(() => {
    if (returning) {
      const trigger = (returning === "mep" ? mepButton : configureButton).current;
      if (trigger && !trigger.disabled) trigger.focus();
      else {
        toolbar.current?.focus();
        storageAlert.current?.scrollIntoView({ block: "nearest" });
      }
      setReturning(null);
    }
  }, [returning]);
  const today = marketDay(Date.now());
  const session = currentSession(today) ?? today;
  const calendarSettlement = settlementDate(session);
  const enteredDate = manual.session === session ? manual.value : "";
  const weekday = new Date(enteredDate).getUTCDay();
  const nextDay = new Date(Date.parse(session) + dayMilliseconds).toISOString().slice(0, 10);
  const settlement = calendarSettlement ?? (validDate(enteredDate) && enteredDate > session && weekday > 0 && weekday < 6 ? enteredDate : undefined);
  const pairName = `${pair.ars}/${pair.usd}`;
  const mepInput = reference.session === session && reference.pair === pairName ? reference.value : "";
  const retained = usdMarket?.session === session ? usdMarket : undefined;
  const automatic = mepPair && retained?.mep?.pair.ars === mepPair.ars && retained.mep.pair.usd === mepPair.usd
    ? retained.mep.value : undefined;
  const manualMep = /^\d+(?:[.,]\d+)?$/.test(mepInput.trim()) ? Number(mepInput.trim().replace(",", ".")) : undefined;
  const mep = mepInput.trim() ? manualMep : automatic?.rate;
  const rows = useMemo(() => {
    const now = Date.now();
    return visibleItems.map(bond => {
      const ticker = bond.species[currency];
      const key = ticker && quoteKey(ticker, currency);
      const quote = key ? retained?.quotes[key] ?? snapshot?.quotes[key] : undefined;
      return { bond, ...evaluateBond(bond, currency, quote, session, now, settlement, mep) };
    });
  }, [visibleItems, currency, retained, snapshot, session, today, settlement, mep]);
  const active = rows.find(row => row.bond.id === selected) ?? rows[0];
  const hasVisibleBonds = rows.some(row => !hiddenBonds.has(row.bond.id));
  const points = useMemo(() => rows.flatMap(row => hiddenBonds.has(row.bond.id) || row.duration === undefined || row.tir === undefined ? []
    : [{ ticker: row.bond.id, label: row.ticker, x: row.duration, y: row.tir, bondSeries: getBondSeries(row.bond) }]), [rows, hiddenBonds]);
  const issue = !species.length ? undefined : !supported ? "Abrí Curva y tabla dentro de Matriz para ver cotizaciones." : snapshot?.issue;
  // A subscription can return an empty book before Matriz delivers its first market update.
  const loadingQuotes = supported && species.length > 0 && (!snapshot || !snapshot.issue && snapshot.attempt < 3) &&
    !rows.some(row => row.at !== undefined);
  const tableRows = useMemo(() => {
    if (!sort) return rows;
    const value = (row: (typeof rows)[number]) => {
      switch (sort.column) {
        case "show": return Number(!hiddenBonds.has(row.bond.id));
        case "nextPayment": return row.flows[0]?.date;
        case "status": return (row.price === undefined ? issue : undefined) ?? (loadingQuotes ? undefined : row.issue);
        default: return row[sort.column];
      }
    };
    return [...rows].sort((a, b) => {
      const left = value(a), right = value(b);
      if (left === right) return 0;
      if (left === undefined) return 1;
      if (right === undefined) return -1;
      const difference = typeof left === "number" && typeof right === "number" ? left - right : bondOrder.compare(String(left), String(right));
      return sort.direction === "asc" ? difference : -difference;
    });
  }, [rows, sort, hiddenBonds, issue, loadingQuotes]);
  const tirLabel = currency === "ARS" ? "TIR USD estimada" : "TIR USD";
  function select(id: string) {
    if (id === selected) return;
    update("usdSelected", id);
    setExpanded(false);
  }

  function toggleGroup(group: BondGroup) {
    setHidden("usdHiddenGroups", group, !usdHiddenGroups.includes(group));
    setExpanded(false);
  }

  if ((configuring || configuringMep) && data) return <>
    {configuring && <BondConfiguration items={items} excluded={data.excluded} pairLabel={pairName}
      hidden={configuringMep} unavailable={!!storageIssue} onMep={() => setConfiguringMep(true)}
      onBack={() => { setConfiguring(false); setReturning("config"); }} />}
    {configuringMep && <BondMepConfiguration mep={pair} items={items} unavailable={!!storageIssue}
      onBack={() => { setConfiguringMep(false); if (!configuring) setReturning("mep"); }} />}
  </>;

  return <div className="ct-bond-curve">
    <div ref={toolbar} tabIndex={-1} role="group" aria-label="Controles de Bonos USD"
      className="ct-curve-controls ct-bond-controls ct-curve-toolbar">
      {data && !!items.length && <>
        <div role="group" aria-label="Tipo de bono" className="ct-bond-types">
          {bondGroups.map(group => {
            const { label, compact } = bondSeriesLabels[group];
            return <button key={group} type="button" className="ct-tool-icon-button" aria-label={label} title={label}
              aria-pressed={!usdHiddenGroups.includes(group)} onClick={() => toggleGroup(group)}>
              <ToolbarIcon name={groupIcons[group]} />
              <span className="ct-bond-type-label">{label}</span><span className="ct-bond-type-compact">{compact}</span>
            </button>;
          })}
        </div>
        <label><span className="ct-bond-currency-label">Cotización</span>
          <select aria-label="Cotización" value={currency} onChange={event => update("usdCurrency", event.currentTarget.value as BondCurrency)}>
            {bondMarkets.map(market => <option value={market} key={market}>{bondCurrencies[market]}</option>)}
          </select>
        </label>
        {active && currency === "ARS" && <>
          <label>MEP manual de la rueda (ARS/USD)
            <input type="text" inputMode="decimal" size={9} value={mepInput} placeholder={automatic ? numbers.format(automatic.rate) : undefined}
              onChange={event => setReference({ session, pair: pairName, value: event.currentTarget.value })} />
          </label>
          <p className="ct-curve-muted" aria-label="MEP de referencia">
            {mepInput.trim() ? (positive(manualMep) ? `MEP manual · ${amount(manualMep, " ARS/USD")}` : "MEP manual pendiente")
              : automatic ? `MEP ${pairName} · ${amount(automatic.rate, " ARS/USD")} · ${clock.format(automatic.arsAt)} / ${clock.format(automatic.usdAt)}`
              : `MEP ${pairName} · ${snapshot?.referenceIssue ?? "Esperando precios de ambas patas de la rueda"}`}
          </p>
        </>}
        {active && !calendarSettlement && <label>Liquidación 24 h según Matriz
          <input type="date" min={nextDay} value={enteredDate} onChange={event => setManual({ session, value: event.currentTarget.value })} />
        </label>}
        {active && <p>Rueda <strong>{formatDate(session)}</strong> · Liquida <strong>{formatDate(settlement)}</strong>{settlement && !calendarSettlement ? " (ingresada)" : ""}</p>}
      </>}
      <div className="ct-curve-actions">
        <button ref={mepButton} type="button" className="ct-tool-icon-button" disabled={!data || !!storageIssue} onClick={() => setConfiguringMep(true)}>
          <ToolbarIcon name="exchange" />Referencia MEP <span className="ct-curve-muted">{pairName}</span>
        </button>
        <button ref={configureButton} type="button" className="ct-tool-icon-button" disabled={!data || !!storageIssue} onClick={() => setConfiguring(true)}>
          <ToolbarIcon name="settings" />Configurar instrumentos
        </button>
      </div>
    </div>
    {storageIssue && <p ref={storageAlert} role="alert">{storageIssue}</p>}
    {(!data || loadingQuotes) && <p className="ct-curve-loading" role="status">
      <span aria-hidden="true" />{data ? "Buscando cotizaciones a 24 h en Matriz…" : "Cargando configuración de bonos…"}
    </p>}
    {data && !active && <p className="ct-curve-empty">{!items.length ? "Incluí instrumentos desde Configurar instrumentos."
      : bondGroups.every(group => usdHiddenGroups.includes(group)) ? "Seleccioná al menos un tipo de bono." : "No hay bonos de los tipos seleccionados."}</p>}
    {active && <>
    {currency === "ARS" && mepInput && !positive(mep) && <p role="alert">Ingresá un MEP mayor que cero, sin separador de miles.</p>}
    {issue && <p role="status">{issue}</p>}
    {!settlement && <p role="status">El calendario BYMA disponible no confirma la liquidación de esta rueda. Ingresá la fecha informada por Matriz para calcular la TIR.</p>}
    <div className="ct-bond-grid">
      <div className="ct-bond-main">
        <section className="ct-curve-card ct-bond-chart" aria-label="Curva de rendimientos">
          <CurveCardHeading title={currency === "ARS" ? "TIR anual en USD estimada (%)" : "TIR anual en USD (%)"}>
            BYMA 24 h · Último operado. TIR efectiva anual bruta al vencimiento, ACT/365, con fechas contractuales y sin costos ni canje entre plazas.
          </CurveCardHeading>
          {hasVisibleBonds ? <YieldChart current={points} selected={active.bond.id} onSelect={select} bonds />
            : <p className="ct-curve-empty">Marcá un bono en la lista para mostrarlo en el gráfico.</p>}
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
            {!issue && !loadingQuotes && active.issue && <p>{active.issue}</p>}
          </div>
          <div className="ct-bond-flows">
            <h4>Flujo contractual · USD por VNO 100</h4>
            {active.bond.source && <a href={active.bond.source} target="_blank" rel="noreferrer">Fuente de los flujos</a>}
            {active.flows.length ? <>
              <div className="ct-curve-table">
                <table aria-label="Calendario de pagos">
                  <thead><tr><th scope="col">Fecha contractual</th><th scope="col">Interés</th><th scope="col">Capital</th><th scope="col">Total</th></tr></thead>
                  <tbody>{(expanded ? active.flows : active.flows.slice(0, 3)).map(flow =>
                    <tr key={flow.date}><th scope="row">{formatDate(flow.date)}</th><td>{amount(flow.interest)}</td>
                      <td>{amount(flow.principal)}</td><td>{amount(flow.interest + flow.principal)}</td></tr>)}</tbody>
                </table>
              </div>
              {active.flows.length > 3 && <button type="button" className="ct-tool-icon-button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                <ToolbarIcon name={expanded ? "chevronUp" : "chevronDown"} />
                {expanded ? "Mostrar próximos 3" : `Ver los ${active.flows.length} pagos`}
              </button>}
            </> : <p>{active.bond.flows.length ? "Sin pagos futuros." : "Cargá los flujos en Configurar instrumentos."}</p>}
          </div>
        </section>
      </div>
      <section className="ct-curve-card ct-bond-comparison" aria-label="Tabla comparativa de bonos">
        <h3>Instrumentos</h3>
        <div className="ct-curve-table">
          <table>
            <thead><tr>{bondColumns.map(([column, label]) => {
              const direction = sort?.column === column ? sort.direction : undefined;
              return <th scope="col" key={column} className={column === "show" ? "ct-bond-visibility" : undefined}
                aria-sort={direction && (direction === "asc" ? "ascending" : "descending")}>
                <button type="button" className="ct-bond-sort" onClick={() => update("usdSort", previous => ({
                  column, direction: previous?.column === column && previous.direction === "asc" ? "desc" : "asc",
                }))}>
                  {column === "tir" ? `${tirLabel} (%)` : label}<span className="ct-tool-icon ct-curve-sort-indicator" aria-hidden="true">{direction === "asc" ? "↑" : direction === "desc" ? "↓" : "↕"}</span>
                </button>
              </th>;
            })}</tr></thead>
            <tbody>{tableRows.map(row => {
              const change = row.change === undefined ? undefined : changes.format(row.change);
              return <tr key={row.bond.id} data-selected={row.bond.id === active.bond.id} onClick={() => select(row.bond.id)}>
                <td className="ct-bond-visibility" onClick={event => event.stopPropagation()}>
                  <input type="checkbox" aria-label={`Mostrar ${row.ticker} en el gráfico`} checked={!hiddenBonds.has(row.bond.id)}
                    onChange={event => setHidden("usdHiddenBonds", row.bond.id, !event.currentTarget.checked)} />
                </td>
                <th scope="row"><button type="button" aria-pressed={row.bond.id === active.bond.id}>{row.ticker}</button></th>
                <td>{amount(row.price, ` ${bondCurrencies[currency]}`)}</td>
                <td title="Variación frente a la referencia diaria de la especie en Matriz"
                  data-change={change?.startsWith("+") ? "positive" : change?.startsWith("-") ? "negative" : undefined}>
                  {change === undefined ? "—" : `${change} %`}
                </td>
                <td>{amount(row.tir, " %")}</td><td>{amount(row.duration, " a")}</td>
                <td>{formatDate(row.flows[0]?.date)}</td><td>{formatDate(row.maturity)}</td>
                <td>{(row.price === undefined ? issue : undefined) ?? (loadingQuotes ? "—" : row.issue ?? "—")}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
      </section>
    </div>
    </>}
  </div>;
}
