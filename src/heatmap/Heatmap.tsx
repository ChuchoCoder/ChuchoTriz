import { useEffect, useId, useMemo, useRef, useState } from "react";
import { MarketReader } from "../optionsSimulator/market";
import { installToolStyles } from "../toolStyles";
import { marketPanel, panels } from "./panels";
import { heatScale, heat, missingHeat, summarize, tiles, type Entry, type Snapshot } from "./model";
import styles from "./Heatmap.css?inline";

installToolStyles(styles);
const numbers = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });
const percent = new Intl.NumberFormat("es-AR", { signDisplay: "exceptZero", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const short = new Intl.NumberFormat("es-AR", { notation: "compact", maximumFractionDigits: 1 });
const time = new Intl.DateTimeFormat("es-AR", { timeZone: "America/Argentina/Buenos_Aires", timeStyle: "medium" });
const pct = (value?: number) => value === undefined ? "Sin dato" : percent.format(value) + " %";
const venueLabel = (key: string) => ({ MEP: "USD MEP", EXT: "USD cable", UNKNOWN: "Plaza sin confirmar" })[key] ?? key;
const noRows: Entry[] = [];

function useSnapshot(path: string | undefined, venue: string, refresh: number) {
  const [visible, setVisible] = useState(!document.hidden);
  const request = useMemo(() => ({ path, venue, refresh }), [path, venue, refresh]);
  const [result, setResult] = useState<{ request: typeof request; value?: Snapshot; error?: string; collecting?: boolean; partial?: boolean }>();
  const [plazas, setPlazas] = useState<{ path: string; venues: string[]; venue?: string }>();
  const client = useRef<MarketReader | null>(null);
  const lastRefresh = useRef(0);
  useEffect(() => {
    const change = () => { if (document.hidden) setResult(undefined); setVisible(!document.hidden); };
    document.addEventListener("visibilitychange", change);
    return () => document.removeEventListener("visibilitychange", change);
  }, []);
  useEffect(() => () => {
    client.current?.dispose();
    client.current = null;
  }, []);
  useEffect(() => {
    const { path: activePath, venue, refresh } = request;
    if (!visible || !activePath) return;
    const path = activePath;
    const reader = client.current ??= new MarketReader("heatmap-reader.js");
    const manualRefresh = lastRefresh.current !== refresh;
    lastRefresh.current = refresh;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>, attempts = 0;
    let lastRows: Snapshot["rows"] | undefined;
    async function read() {
      let delay = 10000;
      try {
        const response = await reader.call<Omit<Snapshot, "rows"> & { rows?: Snapshot["rows"] }>("heatmap", { path, venue, hasRows: !!lastRows, refresh: manualRefresh && attempts === 0 },
          { signal: controller.signal, canDispatch: () => !document.hidden });
        if (controller.signal.aborted) return;
        lastRows = response.rows ?? lastRows ?? [];
        const value = { ...response, rows: lastRows };
        setPlazas(old => old && old.path === path && old.venue === value.venue &&
          old.venues.length === value.venues.length && old.venues.every((v, i) => v === value.venues[i])
          ? old : { path, venues: value.venues, venue: value.venue });
        const comparable = value.venue !== "UNKNOWN";
        const hasAmounts = value.rows.some(row => row.legs.some(leg => leg.amount !== undefined));
        const waiting = comparable && !hasAmounts && attempts < 2;
        // Native panels can deliver one species first and fill the rest in batches.
        const partial = comparable && value.rows.some(row => row.legs.some(leg => leg.amount === undefined));
        const collecting = partial && attempts < 4;
        if (waiting || collecting) delay = 900;
        if (!waiting) setResult({ request, value, collecting, partial });
      } catch (e) {
        if (controller.signal.aborted) return;
        lastRows = undefined; // A timed-out response may already have advanced the page-side snapshot.
        if (attempts < 2) delay = 900;
        else setResult({ request, error: e instanceof Error ? e.message : "No se pudo leer el mercado." });
      } finally {
        attempts++;
        if (!controller.signal.aborted) timer = setTimeout(() => void read(), delay);
      }
    }
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [visible, request]);
  return {
    result: visible && result?.request === request ? result : undefined,
    plazas: plazas?.path === path ? plazas : undefined,
  };
}

function MapCanvas({ entries, selected, onPick }: { entries: Entry[]; selected?: string; onPick: (key: string) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const observer = new ResizeObserver(([e]) => {
      const w = Math.round(e.contentRect.width), h = Math.round(e.contentRect.height);
      setSize(old => old.w === w && old.h === h ? old : { w, h });
    });
    observer.observe(canvas); return () => observer.disconnect();
  }, []);
  const cells = useMemo(() => tiles(entries, size.w, size.h), [entries, size]);
  const chosen = cells.find(cell => cell.entry.key === selected);
  useEffect(() => {
    const canvas = ref.current, ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !size.w || !size.h) return;
    const scale = Math.min(devicePixelRatio || 1, 2);
    const width = Math.round(size.w * scale), height = Math.round(size.h * scale);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    for (const cell of cells) {
      const { x, y, w, h, entry } = cell;
      const band = heat(entry.change);
      ctx.fillStyle = band.color; ctx.fillRect(x, y, w, h);
      if (entry.change === undefined && w >= 4 && h >= 4) {
        ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip(); ctx.beginPath();
        for (let k = -h; k < w; k += 9) { ctx.moveTo(x + k, y + h); ctx.lineTo(x + k + h, y); }
        ctx.strokeStyle = "#ffffff30"; ctx.stroke(); ctx.restore();
      }
      if (w >= 5 && h >= 5) { ctx.strokeStyle = "#15202b"; ctx.lineWidth = 1; ctx.strokeRect(x + .5, y + .5, w - 1, h - 1); }
      const font = Math.min(38, Math.floor(h / 3), Math.floor((w - 8) / (entry.name.length * .73)));
      if (font >= 10) {
        const showChange = h >= 42 && w >= 64;
        ctx.fillStyle = band.ink; ctx.font = "bold " + font + "px system-ui";
        ctx.fillText(entry.name, x + w / 2, y + h / 2 - (showChange ? 8 : 0), w - 6);
        if (showChange) { ctx.font = Math.min(18, font) + "px system-ui"; ctx.fillText(pct(entry.change), x + w / 2, y + h / 2 + font / 2 + 5, w - 6); }
      }
    }
  }, [cells, size]);
  function hit(event: React.MouseEvent<HTMLCanvasElement>) {
    const box = event.currentTarget.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top;
    return cells.find(c => x >= c.x && x < c.x + c.w && y >= c.y && y < c.y + c.h)?.entry;
  }
  return <div className="ct-heat-canvas">
    <canvas ref={ref} role="img" aria-label="Mapa de montos por especie. Usá el selector de especie para recorrerlo por teclado."
    onClick={e => { const entry = hit(e); if (entry) onPick(entry.key); }}
    onMouseMove={e => {
      const entry = hit(e);
      const title = entry ? entry.name + " · " + pct(entry.change) + (entry.limitedFeed ? " · Último dato recibido" : "") : "";
      if (title !== e.currentTarget.title) e.currentTarget.title = title;
    }} />
    {chosen && chosen.w > 3 && chosen.h > 3 && <div className="ct-heat-selected" aria-hidden="true"
      style={{ left: chosen.x + .5, top: chosen.y + .5, width: chosen.w - 1, height: chosen.h - 1 }} />}
  </div>;
}

export default function Heatmap({ path, onPanel }: { path?: string; onPanel?: (path: string) => boolean | undefined }) {
  const [venue, setVenue] = useState("ARS"), [refresh, setRefresh] = useState(0);
  const detail = useRef<HTMLElement>(null);
  const detailId = useId();
  const [detailOpen, setDetailOpen] = useState(false);
  const [selected, setSelected] = useState(""), [search, setSearch] = useState("");
  const [unavailable, setUnavailable] = useState("");
  const panel = marketPanel(unavailable || path || "");
  const { result, plazas } = useSnapshot(onPanel && panel && !unavailable ? panel[1] : undefined, venue, refresh);
  const value = result?.value;
  const rows = value?.rows;
  const entries = useMemo(() => rows ? rows.map(summarize).sort((a, b) =>
    (b.amount ?? -1) - (a.amount ?? -1) || a.name.localeCompare(b.name)) : noRows, [rows]);
  const weighted = useMemo(() => entries.filter(e => (e.amount ?? 0) > 0), [entries]);
  const outside = useMemo(() => entries.filter(e => !(e.amount && e.amount > 0)), [entries]);
  const total = useMemo(() => weighted.reduce((sum, e) => sum + e.amount!, 0), [weighted]);
  const totalTitle = weighted.some(e => e.limitedFeed) ? "Incluye el último dato de la rueda recibido para MERV" : "Monto efectivo conocido";
  const current = entries.find(e => e.key === selected) ?? entries[0];
  const matches = useMemo(() => entries.filter(e => e.name.toUpperCase().includes(search.trim().toUpperCase())).slice(0, 100), [entries, search]);
  const unit = value?.venue === "MEP" || value?.venue === "EXT" ? "USD" : value?.venue;
  const money = (n?: number) => n === undefined ? "Sin dato" : unit + " " + numbers.format(n);
  const loading = panel && !unavailable && !result;
  const refreshDisabled = !panel || !!loading || !!unavailable;
  const venues = plazas?.venues ?? [];
  const selectedVenue = venue && venues.includes(venue) ? venue : plazas?.venue ?? "";
  function pick(key: string) { setSelected(key); setSearch(""); }
  function inspect(key: string) {
    pick(key);
    setDetailOpen(true);
    detail.current?.scrollTo({ top: 0 });
  }
  function selectTile(key: string) {
    if (detailOpen && current?.key === key) setDetailOpen(false);
    else inspect(key);
  }
  if (!onPanel) return <p className="ct-tool-status">Abrí el mapa desde ChuchoTriz en Matriz para consultar la rueda.</p>;
  return <section className="ct-heat" aria-label="Mapa de la rueda">
    <div className="ct-heat-controls"><label>Instrumento<select aria-label="Tipo de instrumento" value={panel ? panel[1] : ""} onChange={e => {
      setSelected(""); setSearch(""); setUnavailable(onPanel(e.target.value) === false ? e.target.value : "");
    }}>{!panel && <option value="">Elegí un panel</option>}{["BYMA", "A3", "FCI"].map(m => <optgroup key={m} label={m}>{panels.filter(p => p[0] === m).map(p =>
      <option value={p[1]} key={p[1]}>{p[2]}</option>)}</optgroup>)}</select></label>
      <label>Moneda / plaza<select aria-label="Moneda / plaza" disabled={!venues.length} value={selectedVenue} onChange={e => {
        setSelected(""); setSearch(""); setVenue(e.target.value);
      }}>{!venues.length && <option value="">—</option>}{venues.map(v => <option key={v} value={v}>{venueLabel(v)}</option>)}</select></label>
      {value && <>
        <strong className="ct-heat-total" title={totalTitle}>{weighted.length ? unit + " " + short.format(total) : entries.some(e => e.amount === 0) ? money(0) : "Sin monto confirmado"}</strong>
        <span className="ct-heat-count">{weighted.length} de {entries.length} especies con área</span>
        <span className="ct-heat-clock">Rueda {value.day.split("-").reverse().join("/")} · Lectura {time.format(value.at)}</span>
        {result.partial && <span className="ct-heat-collecting" role="status">
          {result.collecting ? <><progress aria-hidden="true" /> Cargando cotizaciones…</> : "Datos parciales"}
        </span>}
      </>}
      <button type="button" aria-disabled={refreshDisabled} onClick={() => { if (!refreshDisabled) setRefresh(n => n + 1); }}>Actualizar</button>
    </div>
    {unavailable ? <p role="status">Matriz no ofrece acceso a este panel en la sesión actual.</p> : loading ? <div role="status" className="ct-heat-loading"><progress aria-label="Calculando mapa" /> Cargando cotizaciones y calculando el mapa…</div> :
      result?.error ? <p role="alert">{result.error}</p> : !panel ? <p>Elegí el panel de Matriz que querés consultar.</p> : value && <>
      <div className="ct-heat-grid" data-detail-open={detailOpen}>
        {weighted.length ? <MapCanvas entries={weighted} selected={detailOpen ? current?.key : undefined} onPick={selectTile} /> : <div className="ct-heat-empty" role="status">
          {value.venue === "UNKNOWN" ? "Matriz no confirmó la moneda o la plaza. Los montos quedan fuera del total." :
          !entries.length ? "El catálogo de Matriz no ofrece especies para este panel." :
          !value.feedSeen ? "Esperando datos del panel de Matriz. El mapa vuelve a consultar automáticamente." :
          "Sin monto efectivo positivo confirmado para esta rueda y moneda."}</div>}
      <aside ref={detail} id={detailId} hidden={!detailOpen} aria-label="Detalle de la especie" tabIndex={0}>{detailOpen && <>
        <h3>Detalle de la especie</h3>{current ? <>
        <h4>{current.name}</h4><p>{current.status} · {money(current.amount)}</p>
        <p>Variación {pct(current.change)}{current.colorTerm && " · " + current.colorTerm}</p>
        {current.limitedFeed && <p>{current.amount === undefined
          ? "Matriz aún no entregó un monto confirmado de esta rueda para MERV en el panel ETF."
          : "El panel ETF de Matriz puede dejar de actualizar esta especie. Se muestra el último dato recibido de la rueda."}</p>}
        {total > 0 && current.amount !== undefined && <p>{numbers.format(current.amount / total * 100)} % del monto conocido</p>}
        <label>Buscar especie<input type="search" placeholder="Ticker" value={search} onChange={e => setSearch(e.target.value)} /></label>
        <label>Especie<select aria-label="Especie" value={current.key} onChange={e => pick(e.target.value)}>
          {!matches.includes(current) && <option value={current.key}>{current.name}</option>}{matches.map(e => <option key={e.key} value={e.key}>{e.name}</option>)}</select></label>
        {search && !matches.length && <span role="status">Sin coincidencias</span>}
        {entries.length > 100 && <small>Se muestran hasta 100 coincidencias.</small>}
        {current.legs.length > 0 && <table><caption>Monto por plazo</caption><thead><tr><th>Plazo</th><th>Monto</th><th>Var.</th></tr></thead><tbody>
          {current.legs.map((l, i) => <tr key={i}><th>{l.term}</th><td>{money(l.amount)}</td><td>{pct(l.change)}</td></tr>)}</tbody></table>}
      </> : <p>Sin especies disponibles.</p>}
      {outside.length > 0 && <details className="ct-heat-outside"><summary>Fuera del mapa ({outside.length})</summary>
        <div>{outside.slice(0, 20).map(e => <button type="button" key={e.key} aria-pressed={current?.key === e.key}
          onClick={() => inspect(e.key)}>{e.name} · {e.status}</button>)}</div>
        {outside.length > 20 && <small>Primeras 20 especies. Podés buscar las demás por ticker.</small>}</details>}
      <p className="ct-heat-note">El área representa el monto efectivo y el color, la variación diaria del precio. Se suman CI y 24 h de la misma especie, plaza y rueda. El color usa 24 h con monto y variación disponibles, luego CI. Una serie individual usa su propia variación. Los montos parciales incluyen sólo los plazos confirmados.</p>
      {panel[1] === "/byma/cauciones" && <p>La cotización de cauciones es una TNA. El mapa muestra su monto con trama.</p>}
      {panel[0] === "A3" && <p>Los contratos operados no equivalen al volumen efectivo. Se requiere el monto informado por Matriz.</p>}
      </>}</aside></div>
      <div className="ct-heat-legend" role="group" aria-label="Escala de variación diaria">
        <div className="ct-heat-scale">{heatScale.map(band =>
          <span key={band.value}>{numbers.format(band.value)} %<i style={{ backgroundColor: band.color }} /></span>)}</div>
        <span className="ct-heat-missing"><i style={{ backgroundColor: missingHeat.color }} />Sin dato</span>
        <button className="ct-heat-detail-toggle" type="button" aria-controls={detailId} aria-expanded={detailOpen}
          onClick={() => setDetailOpen(open => !open)}>{detailOpen ? "Plegar detalle" : "Mostrar detalle"}</button>
      </div>
    </>}
  </section>;
}
