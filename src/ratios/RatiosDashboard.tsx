import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { MarketReader } from "../optionsSimulator/market";
import { containsChangedElements, observePageStructure } from "../pageStructure";
import { getMatchingStorage } from "../storageSelection";
import ToolbarIcon from "../ToolbarIcon";
import { IntradayChart, IntradayChartButton } from "./IntradayChart";
import { RatioChartLink } from "./RatioChart";
import { calculateRatio, defaultRatioColumns, defaultRatioFormat, emptyState, exactTickerMatches, instrumentDetail, numberLabel, pairKey, pairLabel, ratioLabel, referenceCFormula, referenceCQuote, tickerKey, tradeLabel, validPriceFactor, type DollarWidgetState, type RatioColumns, type RatioFormat, type RatioInstrument, type RatioPair, type RatioQuantityWidgetState, type RatioReference, type RatiosState, type RatioWidgetState } from "./model";
import { counterpart, maxRatioQuantity, sameCurrency, validRatioQuantity } from "./quantity";

type AddWidget = "ratiosAdd" | "dollarAdd" | "quantityAdd";
type Mutation = AddWidget | "ratiosEdit" | "ratiosRemove" | "ratiosResize" | "ratiosColumns" | "dollarEdit" | "quantityEdit";
type Command = (method: Mutation, params?: Record<string, unknown>) => Promise<void>;
type Search = (query: string) => Promise<RatioInstrument[]>;
const dashboardSelector = ".CustomDashboard";
const menuSelector = ".WidgetsComponentsPopoverList";
const drawerSelector = "#ToolPanel .ToolContent";
const drawerHeaderSelector = ".ToolContentHeaderText";
const widgetSelector = "[data-ct-ratios-slot]";
const savedWidgetSelector = '[class*="DashboardGridItem-ChuchoTrizRatiosWidget"], [class*="DashboardGridItem-ChuchoTrizIntradayDollarWidget"], [class*="DashboardGridItem-ChuchoTrizRatioQuantityWidget"]';
const nativeStructure = [dashboardSelector, ".GridLayout", ".DashboardGridItem", menuSelector, "#ToolPanel", ".ToolContent", drawerHeaderSelector].join(", ");
const discoveryDelays = [250, 750, 2000];
const savedWidgetRetryInterval = 250;
const savedWidgetRetryWindow = 8000;

const chartSettings = ["range", "spreadOnly"] as const;
const calculatorSettings = ["from", "quantity", "sourceA", "sourceB"] as const;

function widgetSettingsKey(dashboard: string, widget: string, kind: "chart" | "calculator") {
  return "RatioWidgetSettingsV1:" + JSON.stringify([location.origin, dashboard, widget, kind]);
}

function useWidgetSettings<Field extends string>(key: string | undefined, fields: readonly Field[]) {
  const initialState = () => ({
    key, values: {} as Partial<Record<Field, unknown>>, readFailed: false, failedWrites: new Set<Field>(), writes: new Map<Field, symbol>(),
  });
  const [state, setState] = useState(initialState);
  if (state.key !== key) setState(initialState());
  const { writes } = state;
  useEffect(() => {
    let mounted = true;
    const storage = globalThis.chrome?.storage?.local;
    if (!key || !storage) return;
    const keys = fields.map(field => `${key}:${field}`);
    void storage.get(keys).then(saved => {
      if (!mounted) return;
      const restored = Object.fromEntries(fields.flatMap((field, index) =>
        writes.has(field) ? [] : [[field, saved[keys[index]]]]));
      setState(previous => previous.writes === writes ? { ...previous, values: { ...previous.values, ...restored } } : previous);
    }).catch(() => {
      if (mounted) setState(previous => previous.writes === writes ? { ...previous, readFailed: true } : previous);
    });
    return () => { mounted = false; };
  }, [key, fields, writes]);

  function save(changes: Partial<Record<Field, string | number | boolean>>) {
    if (!key) return;
    const changedFields = fields.filter(field => Object.hasOwn(changes, field));
    const write = Symbol();
    for (const field of changedFields) writes.set(field, write);
    setState(previous => previous.writes === writes
      ? { ...previous, values: { ...previous.values, ...changes }, readFailed: false } : previous);

    function settle(failed: boolean) {
      setState(previous => {
        if (previous.writes !== writes) return previous;
        // A newer write only supersedes the fields it actually persists.
        const affected = changedFields.filter(field => writes.get(field) === write && previous.failedWrites.has(field) !== failed);
        if (!affected.length) return previous;
        const failedWrites = new Set(previous.failedWrites);
        for (const field of affected) {
          if (failed) failedWrites.add(field);
          else failedWrites.delete(field);
        }
        return { ...previous, failedWrites };
      });
    }

    const entries = Object.fromEntries(changedFields.map(field => [`${key}:${field}`, changes[field]]));
    void globalThis.chrome?.storage?.local?.set(entries).then(() => settle(false), () => settle(true));
  }

  const issue = state.failedWrites.size ? "No se pudo guardar la configuración local."
    : state.readFailed ? "No se pudo recuperar la configuración local." : "";
  return { values: state.values, save, issue };
}

async function clearWidgetSettings(key: string) {
  const storage = globalThis.chrome?.storage?.local;
  if (!storage) return;
  const entries = await getMatchingStorage(storage, name => name.startsWith(key + ":"));
  const keys = Object.keys(entries);
  if (keys.length) await storage.remove(keys);
}

function DailyHistoryButton({ pair, snapshot }: { pair: RatioPair; snapshot: RatiosState }) {
  const [open, setOpen] = useState(false);
  const [history, setHistory] = useState<typeof import("./RatioHistory") | null>();
  const statusId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const label = `Ver histórico diario de ${pairLabel(pair)}`;
  const loading = open && history === undefined;
  useEffect(() => {
    if (!open || history !== undefined) return;
    let cancelled = false;
    void import("./RatioHistory").then(
      module => { if (!cancelled) setHistory(module); },
      () => { if (!cancelled) setHistory(null); },
    );
    return () => { cancelled = true; };
  }, [open, history]);
  return <>
    <button type="button" ref={trigger} className="ct-ratio-daily-button" aria-haspopup="dialog" aria-label={label} title={label}
      aria-busy={loading} aria-disabled={history === null} aria-describedby={loading || history === null ? statusId : undefined}
      onMouseDown={event => event.stopPropagation()} onClick={event => { event.stopPropagation(); if (history !== null) setOpen(true); }}>1D</button>
    {loading && <span className="ct-ratios-sr" id={statusId} role="status">Cargando histórico diario…</span>}
    {history === null && <span className="ct-ratio-daily-error" id={statusId} role="alert">No se pudo cargar el histórico. Recargá Matriz.</span>}
    {open && history && <history.RatioHistoryDialog pair={pair} quotes={snapshot.connected ? snapshot.quotes : undefined}
      close={() => { setOpen(false); requestAnimationFrame(() => trigger.current?.focus()); }} />}
  </>;
}

type WidgetSize = { width: number; height: number };
type ResizeSpace = { right: number; neighbors: { left: number; top: number; right: number; bottom: number }[] };

function resizeSpace(root: HTMLElement, box: DOMRect): ResizeSpace | undefined {
  const slot = root.closest(".DashboardGridItem");
  const grid = slot?.closest(".GridLayout");
  if (!grid) return;
  const neighbors = [...grid.querySelectorAll(".DashboardGridItem")].filter(item => item !== slot)
    .map(item => {
      const rect = item.getBoundingClientRect();
      return { left: rect.left - box.left, top: rect.top - box.top, right: rect.right - box.left, bottom: rect.bottom - box.top };
    }).filter(rect => rect.left < rect.right && rect.top < rect.bottom);
  return { right: grid.getBoundingClientRect().right - box.left, neighbors };
}

function clampWidgetSize({ width, height }: WidgetSize, current: WidgetSize, space?: ResizeSpace): WidgetSize {
  width = Math.round(Math.max(360, Math.min(2200, width)));
  height = Math.round(Math.max(180, Math.min(1400, height)));
  if (space) {
    width = Math.min(width, Math.max(current.width, Math.floor(space.right)));
    // Preserve the upper left corner. First stop at neighbors on the right of
    // the occupied rows, then stop at neighbors below the resulting width.
    for (const neighbor of space.neighbors) {
      if (neighbor.right > current.width && neighbor.top < Math.min(current.height, height) && neighbor.bottom > 0) {
        width = Math.min(width, Math.max(current.width, Math.floor(neighbor.left)));
      }
    }
    for (const neighbor of space.neighbors) {
      if (neighbor.bottom > current.height && neighbor.left < width && neighbor.right > 0) {
        height = Math.min(height, Math.max(current.height, Math.floor(neighbor.top)));
      }
    }
  }
  return { width, height };
}

function WidgetResizeHandle({ root, width, height, label, busy, fitDashboard = false, onResize }: WidgetSize & {
  root: RefObject<HTMLElement | null>; label: string; busy: boolean; fitDashboard?: boolean; onResize(size: WidgetSize): Promise<boolean>;
}) {
  const drag = useRef<(WidgetSize & { pointer: number; x: number; y: number; space?: ResizeSpace }) | null>(null);
  const clearPreview = () => {
    if (root.current) { root.current.style.width = ""; root.current.style.height = ""; }
  };
  const cancel = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (drag.current?.pointer !== event.pointerId) return;
    drag.current = null;
    clearPreview();
  };
  const dragSize = (event: React.PointerEvent<HTMLButtonElement>) => {
    const start = drag.current;
    if (start?.pointer !== event.pointerId) return;
    return clampWidgetSize({ width: start.width + event.clientX - start.x, height: start.height + event.clientY - start.y }, start, start.space);
  };
  return <button type="button" className="ct-ratios-resize NoDraggable" aria-label={label}
    title="Arrastrá para cambiar el tamaño. También podés usar las flechas." aria-disabled={busy}
    onMouseDown={event => event.stopPropagation()}
    onPointerDown={event => {
      if (event.button !== 0 || busy || drag.current || !root.current) return;
      event.preventDefault();
      event.stopPropagation();
      const box = root.current.getBoundingClientRect();
      drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, width: box.width, height: box.height,
        space: fitDashboard ? resizeSpace(root.current, box) : undefined };
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => {
      const size = dragSize(event);
      if (!size || !root.current) return;
      root.current.style.width = size.width + "px";
      root.current.style.height = size.height + "px";
    }}
    onPointerUp={event => {
      const size = dragSize(event);
      if (!size) return;
      drag.current = null;
      if (busy || size.width === width && size.height === height) clearPreview();
      else void onResize(size).finally(clearPreview);
    }}
    onPointerCancel={cancel} onLostPointerCapture={cancel}
    onKeyDown={event => {
      const step: Record<string, [number, number]> = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, -20], ArrowDown: [0, 20] };
      if (!Object.hasOwn(step, event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      const element = root.current;
      if (busy || drag.current || !element) return;
      const [dx, dy] = step[event.key];
      const space = fitDashboard ? resizeSpace(element, element.getBoundingClientRect()) : undefined;
      const size = clampWidgetSize({ width: width + dx, height: height + dy }, { width, height }, space);
      if (size.width !== width || size.height !== height) void onResize(size);
    }}><span className="ct-tool-icon" aria-hidden="true">◢</span></button>;
}

export function InstrumentPicker({ label, value, onChange, search, disabled, autoFocus = false, onAutoFocus, acceptSuggestionOnTab = false, escapeClosesParent = false, shortLabel, selectFromList = false, suffix, describe = instrumentDetail }: {
  label: string; value?: RatioInstrument; onChange(value?: RatioInstrument): void; search: Search; disabled: boolean; autoFocus?: boolean;
  onAutoFocus?(): void;
  acceptSuggestionOnTab?: boolean;
  escapeClosesParent?: boolean;
  shortLabel?: string;
  selectFromList?: boolean;
  suffix?: string;
  describe?(instrument: RatioInstrument): string;
}) {
  const id = useId(), [query, setQuery] = useState(value?.symbol || ""), [options, setOptions] = useState<RatioInstrument[]>([]);
  const [open, setOpen] = useState(false), [active, setActive] = useState(0), [issue, setIssue] = useState("");
  const [resolving, setResolving] = useState(false);
  const [completedQuery, setCompletedQuery] = useState<string>();
  const generation = useRef(0), latestQuery = useRef(query);
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLUListElement>(null);
  const focused = useRef(false), tabbingForward = useRef(false);
  useEffect(() => {
    if (autoFocus && !disabled && !focused.current) {
      input.current?.focus();
      focused.current = true;
      onAutoFocus?.();
    }
  }, [autoFocus, disabled, onAutoFocus]);
  latestQuery.current = query;
  useEffect(() => () => { generation.current++; }, []);
  useEffect(() => { if (value) setQuery(value.symbol); }, [value?.id, value?.symbol]);
  useEffect(() => {
    if (!open || !query.trim()) { setOptions([]); return; }
    let closed = false;
    const timer = setTimeout(() => {
      setIssue("");
      void search(query).then(items => {
        if (closed) return;
        setOptions(items); setActive(0);
        if (selectFromList) setCompletedQuery(query);
      }).catch(error => {
        if (closed) return;
        const message = error instanceof Error ? error.message.trim() : "";
        setOptions([]); setIssue(message || "No se pudo buscar el instrumento.");
        if (selectFromList) setCompletedQuery(query);
      });
    }, 180);
    return () => { closed = true; clearTimeout(timer); };
  }, [query, open, search, selectFromList]);
  const closeList = () => {
    setOpen(false);
    if (selectFromList) { setQuery(value?.symbol ?? ""); setOptions([]); setIssue(""); setCompletedQuery(undefined); }
  };
  const choose = (item: RatioInstrument) => {
    if (disabled) return;
    generation.current++; setResolving(false); onChange(item);
    if (!selectFromList) setQuery(item.symbol);
    closeList(); setOptions([]); setIssue("");
  };
  const resolveOnBlur = async () => {
    const acceptSuggestion = tabbingForward.current && open;
    tabbingForward.current = false;
    closeList();
    if (selectFromList) return;
    const highlighted = acceptSuggestion ? options[active] : undefined;
    if (highlighted) { choose(highlighted); return; }
    const text = latestQuery.current.trim();
    if (!text || (value && tickerKey(value.symbol) === tickerKey(text))) return;
    const request = ++generation.current;
    setResolving(true); setIssue("");
    try {
      const results = await search(text);
      if (request !== generation.current) return;
      const matches = exactTickerMatches(text, results);
      const match = matches.length === 1 ? matches[0] : acceptSuggestion && matches.length === 0 ? results[0] : undefined;
      if (match) choose(match);
      else setIssue(matches.length > 1 ? "Más de un instrumento coincide; elegí uno de la lista." : "No se encontró ese ticker exacto.");
    } catch (error) { if (request === generation.current) setIssue(error instanceof Error ? error.message : "No se pudo buscar el instrumento."); }
    finally { if (request === generation.current) setResolving(false); }
  };
  const expanded = open && !!query.trim();
  const noMatches = issue || "Sin coincidencias en el catálogo de Matriz";
  const searchDone = completedQuery === query;
  const searchFeedback = expanded && searchDone && !options.length ? noMatches : "";
  return <div className="ct-ratio-picker">
    <label htmlFor={id}>{shortLabel ?? label}</label>
    <input ref={input} id={id} role="combobox" aria-expanded={expanded} aria-controls={`${id}-options`} aria-autocomplete="list"
      aria-label={shortLabel ? label : undefined} aria-disabled={selectFromList && disabled ? true : undefined}
      aria-activedescendant={expanded && options[active] ? `${id}-option-${active}` : undefined}
      value={query} disabled={disabled && !selectFromList} readOnly={disabled && selectFromList} autoComplete="off" maxLength={60}
      placeholder={shortLabel ? "Buscar" : "Buscar instrumento"} title={selectFromList && value ? describe(value) : undefined}
      data-has-suffix={!open && suffix ? true : undefined}
      onChange={event => {
        generation.current++; setResolving(false); latestQuery.current = event.target.value; setOptions([]); setActive(0); setIssue("");
        setQuery(event.target.value);
        if (selectFromList) setCompletedQuery(undefined);
        else onChange(undefined);
        setOpen(true);
      }}
      onFocus={event => {
        if (disabled) return;
        if (selectFromList) event.currentTarget.select();
        generation.current++; setResolving(false); setOpen(!value || tickerKey(value.symbol) !== tickerKey(query));
      }} onBlur={() => void resolveOnBlur()}
      onKeyDown={event => {
        if (disabled || (selectFromList && event.nativeEvent.isComposing)) return;
        tabbingForward.current = acceptSuggestionOnTab && event.key === "Tab" && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey && !event.nativeEvent.isComposing;
        if (event.key === "Escape" && (!escapeClosesParent || (open && query.trim()))) {
          event.preventDefault(); event.stopPropagation(); closeList();
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault();
          setOpen(true);
          const next = Math.max(0, Math.min(options.length - 1, active + (event.key === "ArrowDown" ? 1 : -1)));
          setActive(next);
          const menu = list.current, option = menu?.children[next];
          if (selectFromList && menu && option instanceof HTMLElement) {
            const viewportTop = menu.getBoundingClientRect().top + menu.clientTop;
            const viewportBottom = viewportTop + menu.clientHeight;
            const bounds = option.getBoundingClientRect();
            if (bounds.top < viewportTop) menu.scrollTop -= Math.ceil(viewportTop - bounds.top);
            else if (bounds.bottom > viewportBottom) menu.scrollTop += Math.ceil(bounds.bottom - viewportBottom);
          }
        }
        if (event.key === "Enter" && open && options[active]) { event.preventDefault(); choose(options[active]); }
      }} />
    {!open && suffix && <span className="ct-ratio-picker-suffix" aria-hidden="true">{suffix}</span>}
    {selectFromList ? <span className="ct-ratios-sr" role="status">{searchFeedback}</span>
      : <small title={value?.id} role="status">{value ? describe(value) : resolving ? "Buscando ticker…" : issue || "Ingresá el ticker o elegí un instrumento"}</small>}
    {expanded && <ul ref={list} id={`${id}-options`} role="listbox" aria-label={`Resultados de ${label}`}
      aria-busy={selectFromList && !searchDone ? true : undefined}>
      {options.map((item, index) => <li key={item.id} id={`${id}-option-${index}`} role="option" aria-selected={active === index}
        onMouseDown={event => event.preventDefault()} onMouseEnter={selectFromList ? undefined : () => setActive(index)} onClick={() => choose(item)}>
        <strong>{item.symbol}</strong><span>{describe(item)}</span>
      </li>)}
      {!options.length && <li role="presentation">{selectFromList && !searchDone ? "Buscando instrumentos…" : noMatches}</li>}
    </ul>}
  </div>;
}

function ColumnOptions({ visible, busy, onChange }: { visible: RatioColumns; busy: boolean; onChange(visible: RatioColumns): void }) {
  const id = useId(), button = useRef<HTMLButtonElement>(null), panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false), [position, setPosition] = useState({ top: 0, left: 0 });
  const focusedColumn = useRef<keyof RatioColumns | null>(null);
  const reposition = useCallback(() => {
    const anchor = button.current?.getBoundingClientRect();
    if (!anchor) return;
    const box = panel.current?.getBoundingClientRect(), width = box?.width || 220, height = box?.height || 150;
    setPosition({ top: Math.max(8, Math.min(anchor.bottom + 5, window.innerHeight - height - 8)), left: Math.max(8, Math.min(anchor.right - width, window.innerWidth - width - 8)) });
  }, []);
  useEffect(() => {
    if (!open) return;
    reposition();
    window.addEventListener("resize", reposition); document.addEventListener("scroll", reposition, true);
    return () => { window.removeEventListener("resize", reposition); document.removeEventListener("scroll", reposition, true); };
  }, [open, visible, reposition]);
  useEffect(() => {
    if (!busy && focusedColumn.current && panel.current?.matches(":popover-open")) panel.current.querySelector<HTMLInputElement>(`input[data-column="${focusedColumn.current}"]`)?.focus();
  }, [busy]);
  return <>
    <button ref={button} type="button" className="ct-ratios-columns-button" aria-label="Opciones de columnas" title="Mostrar u ocultar columnas" aria-haspopup="dialog" aria-controls={id} aria-expanded={open} popoverTarget={id} disabled={busy} onClick={reposition}><ToolbarIcon name="settings" /></button>
    <div ref={panel} id={id} popover="auto" role="dialog" aria-label="Columnas del widget de Ratios" className="ct-ratios-column-menu" style={position}
      onToggle={event => { setOpen(event.newState === "open"); if (event.newState === "open") { focusedColumn.current = null; panel.current?.querySelector<HTMLInputElement>("input")?.focus(); } }}>
      <strong>Mostrar columnas</strong>
      {([["lastA", "Último A"], ["lastB", "Último B"], ["referenceC", "Referencia C"]] as const).map(([key, label]) => <label key={key}><input type="checkbox" data-column={key} checked={visible[key]} disabled={busy} onChange={event => { focusedColumn.current = key; onChange({ ...visible, [key]: event.target.checked }); }} />{label}</label>)}
      {busy && <small role="status">Guardando…</small>}
    </div>
  </>;
}

function RatiosWidget({ widget, snapshot, command, search, busy }: {
  widget: RatioWidgetState; snapshot: RatiosState; command: Command; search: Search; busy: boolean;
}) {
  const cfg = widget.config;
  const columns = widget.columns?.visible ?? defaultRatioColumns;
  const showReference = columns.referenceC && cfg.pairs.some(p => p.c);
  const [editing, setEditing] = useState<string | null>(cfg.pairs.length ? null : "new");
  const [a, setA] = useState<RatioInstrument>(), [b, setB] = useState<RatioInstrument>(), [c, setC] = useState<RatioInstrument>();
  const [compare, setCompare] = useState(false);
  const [focusReference, setFocusReference] = useState(false);
  const [formatOverride, setFormatOverride] = useState<RatioFormat>(), [editorSession, setEditorSession] = useState(0);
  const format = formatOverride ?? (compare ? "percent" : defaultRatioFormat(a, b));
  const referenceFormula = referenceCFormula(c);
  const [issue, setIssue] = useState("");
  const root = useRef<HTMLElement>(null);
  const revision = useRef(cfg.revision);
  useEffect(() => { if (!editing) revision.current = cfg.revision; }, [cfg.revision, editing]);
  const begin = (pair?: RatioPair) => {
    setA(pair?.a); setB(pair?.b); setC(pair?.c); setCompare(!!pair?.c); setFocusReference(false);
    setFormatOverride(pair ? pair.format || "number" : undefined); setEditorSession(n => n + 1);
    setEditing(pair?.id || "new"); revision.current = cfg.revision; setIssue("");
  };
  const run = async (method: Mutation, params: Record<string, unknown>) => {
    setIssue("");
    try { await command(method, { widgetId: cfg.id, revision: cfg.revision, ...params }); return true; }
    catch (error) { setIssue(error instanceof Error ? error.message : "No se pudo guardar el cambio."); return false; }
  };
  const savePairs = (pairs: RatioPair[], expectedRevision = cfg.revision) => run("ratiosEdit", {
    schema: 3, revision: expectedRevision, pairs: pairs.map(p => ({
      id: p.id, a: p.a.id, b: p.b.id, ...(p.c ? { c: p.c.id } : {}), format: p.format || "number",
    })),
  });
  return <section className="ct-ratios ct-ratios-widget" ref={root} aria-label="Ratios de instrumentos">
    <header className="ct-ratios-title"><strong>Ratios</strong><span className="ct-ratios-header-actions NoDraggable">
      <button type="button" aria-label="Agregar ratio" title="Agregar ratio" disabled={busy || cfg.pairs.length >= 50} onClick={() => begin()}><ToolbarIcon name="plus" /></button>
      <button type="button" aria-label="Cerrar widget de ratios" title="Quitar este widget del dashboard" disabled={busy} onClick={() => void run("ratiosRemove", {})}><ToolbarIcon name="close" /></button>
    </span></header>
    <div className="ct-ratios-content NoDraggable">
      {editing && <form className="ct-ratios-editor" onSubmit={event => {
        event.preventDefault();
        if (!a || !b || compare && !c) { setIssue("Seleccioná los instrumentos y la referencia de la lista."); return; }
        if (a.id === b.id) { setIssue("Elegí instrumentos diferentes para A y B."); return; }
        const pair: RatioPair = { id: editing === "new" ? crypto.randomUUID() : editing, a, b, ...(compare && c ? { c } : {}), format };
        const pairs = editing === "new" ? [...cfg.pairs, pair] : cfg.pairs.map(p => p.id === editing ? pair : p);
        void savePairs(pairs, revision.current).then(saved => { if (saved) setEditing(null); });
      }}>
        <div className="ct-ratios-pickers">
          <InstrumentPicker key={`${editorSession}-a`} label="A · Numerador" value={a} onChange={setA} search={search} disabled={busy} autoFocus />
          <span className="ct-ratios-division" aria-hidden="true">÷</span>
          <InstrumentPicker key={`${editorSession}-b`} label="B · Denominador" value={b} onChange={setB} search={search} disabled={busy} />
        </div>
        {compare && <InstrumentPicker key={`${editorSession}-c`} label="Referencia C · ej. Dólar oficial" value={c} onChange={setC} search={search} disabled={busy}
          autoFocus={focusReference} onAutoFocus={() => setFocusReference(false)} />}
        <label className="ct-ratios-compare"><input type="checkbox" checked={compare} disabled={busy} onChange={e => {
          setCompare(e.target.checked); setFocusReference(e.target.checked); setC(undefined); setFormatOverride(undefined);
        }} />Comparar A/B con una referencia</label>
        <div className="ct-ratios-editor-actions"><label className="ct-ratios-format">Mostrar <select aria-label="Formato del ratio" value={format} disabled={busy} onChange={event => setFormatOverride(event.target.value as RatioFormat)}><option value="number">Número</option><option value="percent">Porcentaje (%)</option></select></label>
          <span>{compare ? format === "percent" ? `((A ÷ B) ÷ ${referenceFormula} − 1) × 100` : `(A ÷ B) ÷ ${referenceFormula}` : format === "percent" ? "(Último A ÷ último B − 1) × 100" : "Último A ÷ último B · sin conversiones"}</span>
          <button type="button" disabled={busy} onClick={() => { setEditing(null); setIssue(""); }}>Cancelar</button>
          <button type="submit" disabled={busy || !a || !b || compare && !c}>{busy ? "Guardando…" : editing === "new" ? "Agregar" : "Guardar"}</button>
        </div>
      </form>}
      {(issue || snapshot.issue || widget.issue) && <p className="ct-ratios-issue" role="status">{issue || snapshot.issue || widget.issue}</p>}
      <div className="ct-ratios-table-wrap"><table>
        <thead><tr><th>Par A/B</th>{columns.lastA && <th>Último A</th>}{columns.lastB && <th>Último B</th>}{showReference && <th>Referencia C</th>}<th>Ratio</th><th title="Comparación con el ratio de las referencias diarias de Matriz">Var. diaria</th><th><span className="ct-ratios-sr">Acciones</span><ColumnOptions visible={columns} busy={busy} onChange={visible => { void run("ratiosColumns", { columnsRevision: widget.columns?.revision ?? 0, columns: visible }); }} /></th></tr></thead>
        <tbody>{cfg.pairs.map(pair => {
          const label = pairLabel(pair);
          const qa = snapshot.quotes[pair.a.id], qb = snapshot.quotes[pair.b.id], qc = referenceCQuote(snapshot.quotes, pair);
          const result = calculateRatio(qa, qb, qc), reference = referenceCFormula(pair.c);
          const { change } = result;
          const changeClass = change === undefined ? undefined : change > 0 ? "ct-ratios-up" : change < 0 ? "ct-ratios-down" : "ct-ratios-flat";
          const age = Math.max(qa?.tradedAt === undefined ? 0 : Date.now() - qa.tradedAt, qb?.tradedAt === undefined ? 0 : Date.now() - qb.tradedAt, qc?.tradedAt === undefined ? 0 : Date.now() - qc.tradedAt);
          const clock = `A: ${tradeLabel(qa?.tradedAt)} · B: ${tradeLabel(qb?.tradedAt)}${pair.c ? ` · C: ${tradeLabel(qc?.tradedAt)}` : ""}`;
          return <tr key={pair.id}>
            <td className="ct-ratios-pair" title={`A: ${pair.a.symbol} · ${instrumentDetail(pair.a)} · B: ${pair.b.symbol} · ${instrumentDetail(pair.b)}\n${clock}`}><strong>{label}</strong>
              {age > 15 * 60 * 1000 && <span className="ct-ratios-old ct-tool-icon" role="img" aria-label="Última operación antigua" title={clock}>◷</span>}
            </td>
            {columns.lastA && <td className={qa?.last === undefined ? undefined : "ct-ratios-quote"} title={`Última operación A: ${tradeLabel(qa?.tradedAt)}`}>{numberLabel(qa?.last)}</td>}
            {columns.lastB && <td className={qb?.last === undefined ? undefined : "ct-ratios-quote"} title={`Última operación B: ${tradeLabel(qb?.tradedAt)}`}>{numberLabel(qb?.last)}</td>}
            {showReference && <td className={qc?.last === undefined ? undefined : "ct-ratios-quote"} title={pair.c ? `${pair.c.symbol} · ${reference} · ${tradeLabel(qc?.tradedAt)}` : undefined}>{numberLabel(qc?.last)}</td>}
            <td className="ct-ratios-value" title={result.issue || (pair.c ? `(A/B) ÷ ${reference}. Porcentaje = ((A/B) ÷ ${reference} − 1) × 100. Diferencia absoluta |A/B − ${reference}| entre paréntesis.` : undefined) || (pair.format === "percent" ? "(Último A ÷ último B − 1) × 100" : "Último A ÷ último B")} aria-label={result.issue}>{ratioLabel(result.ratio, pair.format, result.absoluteDifference)}</td>
            <td className={changeClass} title={result.referenceIssue || "(Ratio actual / ratio de referencia diaria − 1) × 100"} aria-label={result.referenceIssue}>
              {change === undefined ? "—" : change.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" }) + "%"}
            </td>
            <td className="ct-ratios-actions">
              <RatioChartLink pair={pair} />
              <IntradayChartButton pair={pair} />
              <DailyHistoryButton key={snapshot.context} pair={pair} snapshot={snapshot} />
              <button type="button" aria-label={`Editar ${label}`} title="Editar par" disabled={busy} onClick={() => begin(pair)}><ToolbarIcon name="edit" size={15} /></button>
              <button type="button" aria-label={`Invertir ${label}`} title={pair.c ? "Comparación (A/B)/C; editá la fórmula para cambiar el sentido" : "Invertir A/B"} disabled={busy || !!pair.c} onClick={() => void savePairs(cfg.pairs.map(p => p.id === pair.id ? { ...p, a: p.b, b: p.a } : p))}><ToolbarIcon name="exchange" size={15} /></button>
              <button type="button" aria-label={`Eliminar ${label}`} title="Eliminar ratio" disabled={busy} onClick={() => void savePairs(cfg.pairs.filter(p => p.id !== pair.id))}><ToolbarIcon name="close" /></button>
            </td>
          </tr>;
        })}</tbody>
      </table>
      {!cfg.pairs.length && !editing && <button type="button" className="ct-ratios-empty" onClick={() => begin()}>Agregá tu primer ratio</button>}
      </div>
    </div>
    <WidgetResizeHandle root={root} width={widget.width} height={widget.height} label="Redimensionar Ratios" busy={busy}
      onResize={size => run("ratiosResize", size)} />
  </section>;
}

function instrumentTerm(instrument?: RatioInstrument) {
  return instrument?.settlement === "1" ? "CI" : instrument?.settlement === "2" ? "24 h" : "";
}

function intradayInstrumentDetail(instrument: RatioInstrument) {
  const term = instrumentTerm(instrument);
  return instrumentDetail(instrument) + (term ? ` · ${term}` : "");
}

function DollarWidget({ widget, command, search, busy, visible, settingsKey }: {
  widget: DollarWidgetState; command: Command; search: Search; busy: boolean; visible: boolean; settingsKey: string;
}) {
  const { config, pair } = widget;
  const root = useRef<HTMLElement>(null);
  const [issue, setIssue] = useState("");
  const [legs, setLegs] = useState<Partial<Pick<RatioPair, "a" | "b">> & { revision: number }>();
  const [reference, setReference] = useState<RatioReference & { revision: number }>();
  const settings = useWidgetSettings(settingsKey, chartSettings);
  const spreadOnly = settings.values.spreadOnly === true;
  const savedRange = settings.values.range;
  const range = typeof savedRange === "number" && Number.isInteger(savedRange) && savedRange >= 1 && savedRange <= 5 ? savedRange : 1;
  const run = async (method: "dollarEdit" | "ratiosRemove" | "ratiosResize", params: Record<string, unknown> = {}) => {
    setIssue("");
    try {
      await command(method, { widgetId: config.id, revision: config.revision, ...params });
      if (method === "ratiosRemove") void clearWidgetSettings(settingsKey).catch(() => {});
      return true;
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "No se pudo guardar el widget.");
      return false;
    }
  };
  const label = pair ? pairLabel({ a: pair.a, b: pair.b }) : undefined;
  const referenceLabel = config.c && `C · ${config.c.symbol}`;
  const sameInstrument = !!legs?.a && legs.a.id === legs.b?.id;
  return <section className="ct-ratios ct-intraday-widget" ref={root} aria-label={label ? `Dólar intradiario · ${label}` : "Dólar intradiario"}>
    <header className="ct-ratios-title"><strong title={label}>{label ?? "Dólar intradiario"}</strong><div className="ct-ratios-header-actions NoDraggable">
      <button type="button" aria-label="Cerrar widget de dólar intradiario" disabled={busy} onMouseDown={event => event.stopPropagation()}
        onClick={() => void run("ratiosRemove")}><ToolbarIcon name="close" /></button>
    </div></header>
    <div className="ct-intraday-controls NoDraggable" onMouseDown={event => event.stopPropagation()}>
      <button type="button" className="ct-intraday-config" aria-expanded={!!legs} aria-label="Configurar instrumentos A y B" disabled={busy}
        title={pair && `A: ${pair.a.symbol} · ${intradayInstrumentDetail(pair.a)} | B: ${pair.b.symbol} · ${intradayInstrumentDetail(pair.b)}`}
        onClick={() => {
          setReference(undefined);
          setLegs(value => value ? undefined : { a: pair?.a, b: pair?.b, revision: config.revision });
        }}>
        {pair ? `${pair.a.symbol} / ${pair.b.symbol}` : "Seleccionar A y B"}
      </button>
      <button type="button" className="ct-intraday-config" aria-expanded={!!reference} aria-label="Configurar Referencia C" disabled={busy}
        title={referenceLabel}
        onClick={() => {
          setLegs(undefined);
          setReference(value => value ? undefined : { c: config.c, revision: config.revision });
        }}>
        {referenceLabel ?? "+ Referencia C"}
      </button>
      {config.c && <button type="button" className="ct-intraday-mode" aria-pressed={spreadOnly}
        onClick={() => settings.save({ spreadOnly: !spreadOnly })}>Sólo brecha</button>}
    </div>
    {legs && <form className="ct-intraday-editor ct-ratios-editor NoDraggable" aria-label="Instrumentos del dólar intradiario"
      onMouseDown={event => event.stopPropagation()} onSubmit={event => {
        event.preventDefault();
        if (legs.a && legs.b && !sameInstrument) void run("dollarEdit", {
          a: legs.a.id, b: legs.b.id, c: config.c?.id, revision: legs.revision,
        })
          .then(saved => { if (saved) setLegs(undefined); });
      }}>
      <div className="ct-ratios-pickers">
        <InstrumentPicker label="Instrumento A" value={legs.a} onChange={a => setLegs(previous => previous && { ...previous, a })} search={search} disabled={busy} describe={intradayInstrumentDetail} autoFocus />
        <span className="ct-ratios-division" aria-hidden="true">÷</span>
        <InstrumentPicker label="Instrumento B" value={legs.b} onChange={b => setLegs(previous => previous && { ...previous, b })} search={search} disabled={busy} describe={intradayInstrumentDetail} />
      </div>
      <div className="ct-ratios-editor-actions">
        {sameInstrument && <span role="status">Elegí dos instrumentos diferentes.</span>}
        <button type="button" disabled={busy} onClick={() => setLegs(undefined)}>Cancelar</button>
        <button type="submit" disabled={busy || !legs.a || !legs.b || sameInstrument}>Guardar</button>
      </div>
    </form>}
    {reference && <form className="ct-intraday-editor ct-ratios-editor NoDraggable" aria-label="Referencia del dólar intradiario"
      onMouseDown={event => event.stopPropagation()} onSubmit={event => {
        event.preventDefault();
        if (reference.c) void run("dollarEdit", { c: reference.c.id, revision: reference.revision })
          .then(saved => { if (saved) setReference(undefined); });
      }}>
      <InstrumentPicker label="Referencia C" value={reference.c} search={search} disabled={busy} autoFocus
        onChange={c => setReference(previous => previous && { ...previous, c })} />
      <div className="ct-ratios-editor-actions">
        {config.c && <button type="button" disabled={busy} onClick={() => void run("dollarEdit", { revision: reference.revision })
          .then(saved => { if (saved) setReference(undefined); })}>Quitar C</button>}
        <button type="button" disabled={busy} onClick={() => setReference(undefined)}>Cancelar</button>
        <button type="submit" disabled={busy || !reference.c}>Guardar</button>
      </div>
    </form>}
    {(issue || settings.issue) && <p className="ct-intraday-settings-error" role="alert">{issue || settings.issue}</p>}
    {pair ? <IntradayChart key={pairKey(pair)} pair={pair} view={pair.c ? (spreadOnly ? "spread" : "dollar-spread") : "ratio"}
      inWidget active={visible} range={range} onRangeChange={value => settings.save({ range: value })} />
      : <p className="ct-intraday-empty" role="status">{widget.issue}</p>}
    <WidgetResizeHandle root={root} width={widget.width} height={widget.height} label="Redimensionar Dólar intradiario" busy={busy} fitDashboard
      onResize={size => run("ratiosResize", size)} />
  </section>;
}

const quantityPriceSources = { bid: "Bid", last: "Last", ask: "Ask" } as const;
type PriceSource = keyof typeof quantityPriceSources;
const quantityPriceOptions = Object.keys(quantityPriceSources) as PriceSource[];
type SizingLeg = "a" | "b";
const sizingLegs: SizingLeg[] = ["a", "b"];

function storedPriceSource(value: unknown): PriceSource {
  return value === "bid" || value === "ask" ? value : "last";
}

function QuantityWidget({ widget, snapshot, command, search, busy, settingsKey }: {
  widget: RatioQuantityWidgetState; snapshot: RatiosState; command: Command; search: Search; busy: boolean; settingsKey: string;
}) {
  const { config } = widget, { pair } = config;
  // A tab with an older pair must write to its own configuration.
  const calculationKey = pair && `${settingsKey}:${JSON.stringify([config.revision, pair.a.id, pair.b.id])}`;
  const settings = useWidgetSettings(calculationKey, calculatorSettings);
  const root = useRef<HTMLElement>(null);
  const selection = useRef<{ leg: SizingLeg; input: HTMLInputElement; start: number; end: number; all: boolean } | null>(null);
  const [unfinished, setUnfinished] = useState<Partial<Pick<RatioPair, "a" | "b">>>({});
  const [saveIssue, setSaveIssue] = useState("");
  const selected = pair ?? unfinished;
  const from: SizingLeg = settings.values.from === "b" ? "b" : "a";
  const quantity = typeof settings.values.quantity === "string" ? settings.values.quantity.slice(0, 24) : "";
  const sources = { a: storedPriceSource(settings.values.sourceA), b: storedPriceSource(settings.values.sourceB) };
  const quantityId = useId(), to = from === "a" ? "b" : "a";
  const readLeg = (leg: SizingLeg) => {
    const saved = pair?.[leg], source = sources[leg];
    const quote = snapshot.connected && saved ? snapshot.quotes[saved.id] : undefined;
    const instrument = saved && quote?.sizing ? { ...saved, currency: quote.sizing.currency } : saved;
    const pricing = quote?.issue ? undefined : quote;
    const prices = { bid: pricing?.sizing?.bid, last: pricing?.last, ask: pricing?.sizing?.ask };
    const price = prices[source];
    return { instrument, source, quote, prices, price: validPriceFactor(price) ? price : undefined };
  };
  const legs = { a: readLeg("a"), b: readLeg("b") };
  const priceA = legs.a.price, priceB = legs.b.price;
  const ratio = priceA !== undefined && priceB !== undefined ? priceA / priceB : undefined;
  const input = legs[from], output = legs[to];
  const inputInstrument = input.instrument, outputInstrument = output.instrument;
  let result: number | undefined, issue: string | undefined, invalidQuantity = false;
  if (inputInstrument && outputInstrument) {
    const inputUnits = input.quote?.sizing, outputUnits = output.quote?.sizing;
    if (!sameCurrency(inputInstrument, outputInstrument)) issue = "Elegí instrumentos en la misma moneda para igualar los montos.";
    else if (!snapshot.connected) issue = "Mercado desconectado.";
    else if (!input.price || !output.price) {
      const unavailable = !input.price ? input : output;
      const symbol = (!input.price ? inputInstrument : outputInstrument).symbol;
      issue = unavailable.source !== "last" && unavailable.quote?.sizing?.awaitingBook
        ? `Esperando puntas actualizadas de ${symbol}.`
        : `Sin precio ${quantityPriceSources[unavailable.source]} para ${symbol}.`;
    } else if (!inputUnits?.amountFactor || !inputUnits.quantityStep || !outputUnits?.amountFactor || !outputUnits.quantityStep) {
      const unavailable = !inputUnits?.amountFactor || !inputUnits.quantityStep ? inputInstrument : outputInstrument;
      issue = `Matriz no informó el factor o lote de ${unavailable.symbol}.`;
    } else if (quantity.trim()) {
      const amount = /^(?:\d+|\d{1,3}(?:\.\d{3})+)$/.test(quantity.trim()) ? Number(quantity.replaceAll(".", "")) : NaN;
      if (!validRatioQuantity(amount)) {
        invalidQuantity = true;
        issue = `Ingresá una cantidad entera positiva de hasta ${maxRatioQuantity.toLocaleString("es-AR")}.`;
      } else if (amount % inputUnits.quantityStep !== 0) {
        invalidQuantity = true;
        issue = `La cantidad de ${inputInstrument.symbol} debe ser múltiplo de ${inputUnits.quantityStep.toLocaleString("es-AR")}.`;
      } else {
        const estimate = counterpart(amount, input.price, output.price, inputUnits.amountFactor, outputUnits.amountFactor,
          outputUnits.quantityStep, inputInstrument, outputInstrument);
        if (Number.isFinite(estimate)) result = estimate;
        else issue = "La cantidad equivalente es menor a medio lote o queda fuera de rango.";
      }
    }
  }
  const formattedResult = result?.toLocaleString("es-AR") ?? "";
  const ratioValue = numberLabel(ratio);

  function rememberSelection(leg: SizingLeg, input: HTMLInputElement) {
    const { selectionStart, selectionEnd } = input;
    if (selectionStart === null || selectionEnd === null) return;
    selection.current = { leg, input, start: selectionStart, end: selectionEnd, all: selectionStart === 0 && selectionEnd === input.value.length };
  }

  useLayoutEffect(() => {
    const current = selection.current;
    if (!current || current.leg === from || document.activeElement !== current.input) return;
    // Assigning a new estimate moves the caret even when the user hasn't typed yet.
    if (current.all) current.input.select();
    else current.input.setSelectionRange(current.start, current.end);
  }, [from, formattedResult]);

  const run = async (method: "quantityEdit" | "ratiosResize" | "ratiosRemove", params: Record<string, unknown> = {}) => {
    setSaveIssue("");
    try {
      await command(method, { widgetId: config.id, revision: config.revision, ...params });
      if (method === "ratiosRemove") void clearWidgetSettings(settingsKey).catch(() => {});
      if (method === "quantityEdit" && calculationKey) void clearWidgetSettings(calculationKey).catch(() => {});
      return true;
    } catch (error) {
      setSaveIssue(error instanceof Error ? error.message : "No se pudo guardar el widget.");
      return false;
    }
  };
  async function selectInstrument(leg: SizingLeg, instrument?: RatioInstrument) {
    if (!instrument || busy) return;
    setSaveIssue("");
    const next = { ...selected, [leg]: instrument };
    if (next.a?.id === next.b?.id) {
      setSaveIssue("Elegí dos instrumentos diferentes.");
    } else if (next.a && next.b) {
      if (selected[leg]?.id !== instrument.id && await run("quantityEdit", { a: next.a.id, b: next.b.id })) setUnfinished({});
    } else {
      setUnfinished(next);
    }
  }
  return <section className="ct-ratios ct-ratios-widget ct-quantity-widget" ref={root} aria-label="Calculadora de ratios">
    <header className="ct-ratios-title">
      <strong>Calculadora de ratios</strong>
      <div className="ct-quantity-ratio"><span>Ratio A/B</span><strong title={ratioValue}>{ratioValue}</strong></div>
      <div className="ct-ratios-header-actions NoDraggable">
        {pair && <button type="button" aria-label="Intercambiar instrumentos A y B" title="Intercambiar instrumentos A y B" disabled={busy}
          onClick={() => void run("quantityEdit", { a: pair.b.id, b: pair.a.id })}><ToolbarIcon name="exchange" /></button>}
        <button type="button" aria-label="Cerrar calculadora de ratios" title="Quitar del dashboard" disabled={busy}
          onClick={() => void run("ratiosRemove")}><ToolbarIcon name="close" /></button>
      </div>
    </header>
    <div className="ct-ratios-content ct-quantity-body NoDraggable">
      <div className="ct-quantity-calculation">
        <div className="ct-quantity-legs">
          {sizingLegs.map(leg => {
            const name = leg.toUpperCase(), instrument = selected[leg], legQuote = legs[leg];
            const origin = from === leg, value = origin ? quantity : formattedResult;
            const id = `${quantityId}-${leg}`, roleId = `${id}-role`, invalid = origin && invalidQuantity;
            const unit = legQuote.quote?.sizing?.quantityUnit;
            const ticker = instrument?.symbol;
            const label = ticker && (selected.a?.symbol === selected.b?.symbol ? `${ticker} · ${name}` : ticker);
            const amountLabel = label ? `Cantidad de ${label}${unit ? ` (${unit})` : ""}` : `Cantidad ${name}`;
            return <div key={leg} className="ct-quantity-leg">
              <InstrumentPicker label={`Instrumento ${name}`} shortLabel={name} value={instrument} suffix={instrumentTerm(instrument)}
                onChange={value => void selectInstrument(leg, value)} search={search} disabled={busy}
                describe={intradayInstrumentDetail} selectFromList autoFocus={!pair && leg === "a"} />
              <div className="ct-quantity-toggles" role="group" aria-label={`Precio de ${name}${ticker ? ` · ${ticker}` : ""}`}>
                {quantityPriceOptions.map(source => {
                  const price = legQuote.prices[source];
                  return <button key={source} type="button" data-source={source} aria-pressed={sources[leg] === source} disabled={busy || !pair}
                    title={source === "last" ? tradeLabel(legQuote.quote?.tradedAt) : undefined}
                    onClick={() => settings.save({ [leg === "a" ? "sourceA" : "sourceB"]: source })}>
                    <span>{quantityPriceSources[source]}</span><strong>{numberLabel(validPriceFactor(price) ? price : undefined)}</strong>
                  </button>;
                })}
              </div>
              <div className="ct-quantity-amount" data-origin={origin && !!value}>
                <div className="ct-quantity-amount-label">
                  <label htmlFor={id}>{amountLabel}</label>
                  {value && <span id={roleId}>{origin ? "Ingresada" : "Calculada"}</span>}
                </div>
                <input id={id} type="text" inputMode="numeric" autoComplete="off" maxLength={24} placeholder="—" value={value}
                  disabled={!pair} readOnly={busy} aria-invalid={invalid || undefined}
                  aria-describedby={invalid ? `${roleId} ${quantityId}-issue` : value ? roleId : undefined}
                  onFocus={event => {
                    if (origin) return;
                    event.currentTarget.select();
                    rememberSelection(leg, event.currentTarget);
                  }}
                  onSelect={event => { if (!origin) rememberSelection(leg, event.currentTarget); }}
                  onBlur={() => { selection.current = null; }}
                  onInput={event => {
                    selection.current = null;
                    settings.save({ from: leg, quantity: event.currentTarget.value });
                  }} />
              </div>
            </div>;
          })}
        </div>
        {issue && <p id={`${quantityId}-issue`} role="status">{issue}</p>}
        <span className="ct-ratios-sr" role="status">
          {formattedResult && outputInstrument && `Cantidad calculada de ${outputInstrument.symbol}${output.quote?.sizing?.quantityUnit ? ` (${output.quote.sizing.quantityUnit})` : ""}: ${formattedResult}`}
        </span>
        {saveIssue && <p className="ct-quantity-save-error" role="alert">{saveIssue}</p>}
        {settings.issue && <p className="ct-quantity-save-error" role="alert">{settings.issue}</p>}
      </div>
    </div>
    <WidgetResizeHandle root={root} width={widget.width} height={widget.height} label="Redimensionar calculadora de ratios" busy={busy} fitDashboard
      onResize={size => run("ratiosResize", size)} />
  </section>;
}

export default function RatiosDashboard() {
  const [snapshot, setSnapshot] = useState<RatiosState>(emptyState), [busy, setBusy] = useState(false), [menuIssue, setMenuIssue] = useState("");
  const [notice, setNotice] = useState("");
  const current = useRef(snapshot), reader = useRef<MarketReader | null>(null), pending = useRef(false);
  const commandVersion = useRef(0), resume = useRef<(discover?: boolean) => void>(() => {});
  const publish = useCallback((next: RatiosState) => {
    current.current = next;
    setSnapshot(next);
  }, []);
  const [locations, setLocations] = useState({ menus: [] as HTMLElement[], widgets: new Map<string, HTMLElement>(), visible: new Set<string>() });
  useEffect(() => {
    if (typeof globalThis.chrome?.runtime?.getURL !== "function") return;
    const menus = new Map<Element, HTMLElement>(), widgets = new Map<HTMLElement, HTMLElement>();
    const menuVisibility = new Map<Element, boolean>();
    const widgetVisibility = new Map<HTMLElement, boolean | undefined>();
    let savedWidgets = new Set<HTMLElement>();
    let slots = new Map<string, HTMLElement>();
    let drawerHeaders: Element[] = [];
    let closed = false, inScope = false, running = false, queued = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let retry = 0, retryDelay: number | undefined;
    let discovery: "dashboard" | "slots" | undefined;
    let savedWidgetRetryUntil: number | undefined;
    let lastDashboardId: RatiosState["dashboardId"];

    const isVisible = (id: string) => {
      const host = slots.get(id)?.parentElement;
      return host?.isConnected && widgetVisibility.get(host) === true;
    };
    const shouldPoll = () => current.current.widgets.some(({ config }) => config.pairs.length > 0 && isVisible(config.id)) ||
      // A visible legacy dollar widget can resolve its legs after the security list arrives.
      current.current.dollarWidgets?.some(({ config }) => isVisible(config.id)) ||
      current.current.quantityWidgets?.some(({ config }) => !!config.pair && isVisible(config.id));
    const isPendingWidget = (host: HTMLElement) => host.isConnected && !host.dataset.ctRatiosSlot;
    const hasPendingVisibleWidget = () => [...savedWidgets].some(host =>
      widgetVisibility.get(host) === true && isPendingWidget(host));
    const discoveryDelay = () => {
      if (!discovery) return;
      if (hasPendingVisibleWidget()) {
        savedWidgetRetryUntil ??= performance.now() + savedWidgetRetryWindow;
        if (performance.now() + savedWidgetRetryInterval <= savedWidgetRetryUntil) return savedWidgetRetryInterval;
      }
      // A valid dashboard can have a stale native slot. Stop looking once the startup window ends.
      if (discovery === "slots") return;
      if (retryDelay !== undefined) return retryDelay;
      const hasVisibleMenu = [...menus.keys()].some(parent => menuVisibility.get(parent) ?? parent.getClientRects().length > 0);
      if (hasVisibleMenu || [...savedWidgets].some(host => widgetVisibility.get(host) === true)) return 5000;
    };
    const schedule = () => {
      clearTimeout(timer);
      if (closed || pending.current) return;
      if (!inScope) {
        savedWidgetRetryUntil = undefined;
        lastDashboardId = undefined;
        discovery = undefined;
        reader.current?.dispose(); reader.current = null;
        if (current.current !== emptyState) publish(emptyState);
        return;
      }
      if (document.hidden || running) return;
      const delay = queued ? 0 : discoveryDelay() ?? (shouldPoll() ? 1500 : undefined);
      if (delay !== undefined) timer = setTimeout(() => void refresh(), delay);
    };
    const requestRefresh = () => { queued = true; retry = 0; retryDelay = undefined; schedule(); };
    const retryDashboard = () => {
      discovery = "dashboard";
      retryDelay = discoveryDelays.at(retry++);
    };
    const refresh = async () => {
      if (closed || !inScope || document.hidden || running || pending.current) return;
      queued = false;
      retryDelay = undefined;
      discovery = undefined;
      running = true;
      const client = reader.current ??= new MarketReader("ratios-reader.js");
      const version = commandVersion.current;
      const isCurrent = () => !closed && !document.hidden && reader.current === client && commandVersion.current === version;
      try {
        const visibleWidgetIds = [...slots.keys()].filter(isVisible);
        const next = await client.call<RatiosState>("ratiosState", { visibleWidgetIds });
        if (isCurrent()) {
          if (next.dashboardId && next.dashboardId !== lastDashboardId) {
            if (lastDashboardId) savedWidgetRetryUntil = undefined;
            lastDashboardId = next.dashboardId;
          }
          publish(next);
          // The native shell can precede both the store and its saved layout.
          if (!next.dashboardId && document.querySelector(dashboardSelector)) retryDashboard();
          else if (next.dashboardId && [...savedWidgets].some(isPendingWidget)) discovery = "slots";
          else {
            retry = 0;
            savedWidgetRetryUntil = undefined;
          }
        }
      } catch (error) {
        if (isCurrent()) {
          publish({ ...current.current, canAdd: false, quotes: {}, issue: error instanceof Error ? error.message : "Ratios no disponible." });
          if (!shouldPoll() || hasPendingVisibleWidget()) retryDashboard();
        }
      } finally {
        running = false;
        schedule();
      }
    };
    const intersection = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver(entries => {
      let revealed = false;
      for (const { target, isIntersecting, intersectionRatio } of entries) {
        if (menus.has(target)) {
          revealed ||= isIntersecting && menuVisibility.get(target) === false;
          menuVisibility.set(target, isIntersecting);
          continue;
        }
        const host = target as HTMLElement;
        if (!widgetVisibility.has(host)) continue;
        const previous = widgetVisibility.get(host);
        const shown = isIntersecting && intersectionRatio > 0;
        if (shown && previous === false && savedWidgets.has(host) && isPendingWidget(host)) savedWidgetRetryUntil = undefined;
        revealed ||= shown && (previous === false || (previous === undefined && widgets.has(host)));
        widgetVisibility.set(host, shown);
      }
      showLocations();
      if (revealed) requestRefresh(); else schedule();
    }, { threshold: [0, Number.EPSILON] });

    const reconcileMenus = () => {
      const lists = [...document.querySelectorAll(menuSelector)];
      const headers: Element[] = [];
      // Some Matriz deployments expose the same menu in the right toolbar.
      for (const drawer of document.querySelectorAll(drawerSelector)) {
        const header = drawer.querySelector(drawerHeaderSelector);
        if (header) headers.push(header);
        if (header?.textContent?.trim() === "Nuevo widget" && !drawer.querySelector(menuSelector)) lists.push(drawer);
      }
      if (headers.length !== drawerHeaders.length || headers.some((header, index) => header !== drawerHeaders[index])) {
        drawerObserver.disconnect();
        for (const header of headers) drawerObserver.observe(header, { childList: true, characterData: true, subtree: true });
        drawerHeaders = headers;
      }
      for (const [parent, slot] of menus) if (!parent.isConnected || !lists.includes(parent)) {
        intersection?.unobserve(parent); menuVisibility.delete(parent); slot.remove(); menus.delete(parent);
      }
      for (const list of lists) if (!menus.get(list)?.isConnected) {
        const slot = document.createElement("div"); slot.className = "WidgetComponentCard ct-ratios-menu-slot"; list.append(slot); menus.set(list, slot);
        intersection?.observe(list);
      }
    };
    const reconcileWidgets = () => {
      const parents = new Set(document.querySelectorAll<HTMLElement>(widgetSelector));
      savedWidgets = new Set(document.querySelectorAll<HTMLElement>(savedWidgetSelector));
      const observed = new Set([...savedWidgets, ...parents]);
      for (const host of widgetVisibility.keys()) if (!observed.has(host)) {
        intersection?.unobserve(host); widgetVisibility.delete(host);
      }
      for (const host of observed) if (!widgetVisibility.has(host)) {
        widgetVisibility.set(host, intersection ? undefined : true);
        intersection?.observe(host);
      }
      for (const [parent, slot] of widgets) if (!parents.has(parent)) {
        slot.remove(); widgets.delete(parent);
      }
      let attachedVisible = false;
      for (const parent of parents) if (!widgets.get(parent)?.isConnected) {
        const slot = document.createElement("div"); slot.className = "ct-ratios-root"; parent.append(slot); widgets.set(parent, slot);
        attachedVisible ||= widgetVisibility.get(parent) === true;
      }
      slots = new Map([...widgets].map(([parent, slot]) => [parent.dataset.ctRatiosSlot!, slot]));
      return attachedVisible;
    };
    const showLocations = () => {
      const visibleIds = new Set([...widgets].flatMap(([host]) => widgetVisibility.get(host) ? [host.dataset.ctRatiosSlot!] : []));
      const next = { menus: [...menus.values()], widgets: slots, visible: visibleIds };
      setLocations(previous => previous.menus.length === next.menus.length && previous.menus.every((slot, index) => slot === next.menus[index]) &&
        previous.widgets.size === next.widgets.size && [...previous.widgets].every(([id, slot]) => next.widgets.get(id) === slot) &&
        previous.visible.size === visibleIds.size && [...previous.visible].every(id => visibleIds.has(id)) ? previous : next);
    };
    const discover = () => {
      reconcileMenus(); reconcileWidgets(); showLocations();
      inScope = menus.size > 0 || !!document.querySelector(dashboardSelector);
      if (inScope) requestRefresh(); else schedule();
    };
    const drawerObserver = new MutationObserver(discover);
    const displaced = (entries: Iterable<[Element, HTMLElement]>) => {
      for (const [parent, slot] of entries) if (slot.parentElement !== parent) return true;
      return false;
    };
    const stop = observePageStructure(({ elements, ratioSlotChanged }) => {
      if (containsChangedElements(elements, nativeStructure)) discover();
      else if (ratioSlotChanged || containsChangedElements(elements, widgetSelector) || displaced(menus) || displaced(widgets)) {
        reconcileMenus();
        const attachedVisible = reconcileWidgets();
        showLocations();
        if (attachedVisible) requestRefresh(); else schedule();
      }
    });
    const visibilityChanged = () => {
      if (document.hidden) schedule(); else discover();
    };
    const navigation = (window as Window & { navigation?: EventTarget }).navigation;
    let path = location.pathname;
    const navigated = () => {
      if (path === location.pathname) return;
      path = location.pathname;
      savedWidgetRetryUntil = undefined;
      discover();
    };
    resume.current = discover => { if (discover) requestRefresh(); else schedule(); };
    document.addEventListener("visibilitychange", visibilityChanged);
    navigation?.addEventListener("currententrychange", navigated);
    window.addEventListener("popstate", navigated);
    discover();
    return () => {
      closed = true; clearTimeout(timer); intersection?.disconnect(); drawerObserver.disconnect(); stop();
      document.removeEventListener("visibilitychange", visibilityChanged);
      navigation?.removeEventListener("currententrychange", navigated);
      window.removeEventListener("popstate", navigated);
      resume.current = () => {};
      reader.current?.dispose(); reader.current = null;
      for (const slot of [...menus.values(), ...widgets.values()]) slot.remove();
    };
  }, [publish]);
  const command: Command = useCallback(async (method, params = {}) => {
    if (pending.current || !reader.current) throw Error("Hay un cambio guardándose. Esperá a que termine.");
    pending.current = true; commandVersion.current++; setBusy(true);
    const source = current.current;
    try {
      const next = await reader.current.call<RatiosState>(method, {
        context: source.context, dashboardId: source.dashboardId, visibleWidgetIds: [...locations.visible], ...params,
      });
      publish(next);
    } catch (error) {
      // A stale context or a failed save verification can leave native state ahead of this snapshot.
      resume.current(true);
      // A removed panel has already unmounted, so its inline error cannot be seen.
      if (method === "ratiosRemove") setNotice(error instanceof Error ? error.message : "No se pudo confirmar la eliminación del widget. Recargá Matriz para comprobarlo.");
      throw error;
    } finally { pending.current = false; setBusy(false); resume.current(); }
  }, [publish, locations.visible]);
  const search: Search = useCallback(async query => {
    const source = current.current;
    try {
      return reader.current ? await reader.current.call<RatioInstrument[]>("ratiosSearch", { context: source.context, dashboardId: source.dashboardId, query }) : [];
    } catch (error) {
      resume.current(true);
      throw error;
    }
  }, []);
  function addWidget(method: AddWidget, slot: HTMLElement) {
    setMenuIssue("");
    void command(method).then(() => {
      // Native popovers can overlap the new panel. Close the add menu once the saved panel is ready.
      const trigger = slot.closest<HTMLButtonElement>(".CustomDashboardButton") || document.querySelector<HTMLButtonElement>(".CustomDashboardButton");
      if (trigger?.textContent?.trim().startsWith("Cerrar")) trigger.click();
      const drawer = slot.closest("#ToolPanel .ToolContent");
      if (drawer?.querySelector(".ToolContentHeaderText")?.textContent?.trim() === "Nuevo widget") drawer.querySelector<HTMLElement>(".ToolContentHeader .fa-arrow-right[role=button]")?.click();
    }).catch(error => setMenuIssue(error.message));
  }
  return <>
    {notice && <div className="ct-ratios-notice" role="alert"><span>{notice}</span><button type="button" aria-label="Cerrar aviso de Ratios" onClick={() => setNotice("")}><ToolbarIcon name="close" /></button></div>}
    {locations.menus.map((slot, index) => createPortal(<>
      <button type="button" className="ant-btn ant-btn-default WidgetComponentCardContent ct-ratios-add" disabled={busy || !snapshot.canAdd}
        title={snapshot.issue || "Tabla de ratios de instrumentos"} onClick={() => addWidget("ratiosAdd", slot)}>{busy ? "Guardando…" : "Panel de ratios - ChuchoTriz"}</button>
      <button type="button" className="ant-btn ant-btn-default WidgetComponentCardContent ct-ratios-add" disabled={busy || !snapshot.canAdd}
        title={snapshot.issue || "Gráfico intradiario de un par de instrumentos"} onClick={() => addWidget("dollarAdd", slot)}>Grafico intradiario de ratio - ChuchoTriz</button>
      <button type="button" className="ant-btn ant-btn-default WidgetComponentCardContent ct-ratios-add" disabled={busy || !snapshot.canAdd}
        title={snapshot.issue || "Calcular la cantidad equivalente de un ratio"} onClick={() => addWidget("quantityAdd", slot)}>Calculadora de ratios - ChuchoTriz</button>
      {menuIssue && <p className="ct-ratios-menu-error" role="status">{menuIssue}</p>}
    </>, slot, `menu-${index}`))}
    {snapshot.widgets.map(widget => {
      const slot = locations.widgets.get(widget.config.id);
      return slot ? createPortal(<RatiosWidget widget={widget} snapshot={snapshot} command={command} search={search} busy={busy} />, slot, widget.config.id) : null;
    })}
    {snapshot.dollarWidgets?.map(widget => {
      const slot = locations.widgets.get(widget.config.id);
      if (!slot || snapshot.dashboardId === undefined) return null;
      const key = widgetSettingsKey(snapshot.dashboardId, widget.config.id, "chart");
      return createPortal(<DollarWidget widget={widget} command={command} search={search} busy={busy}
        visible={locations.visible.has(widget.config.id)} settingsKey={key} />, slot, key);
    })}
    {snapshot.quantityWidgets?.map(widget => {
      const slot = locations.widgets.get(widget.config.id);
      if (!slot || snapshot.dashboardId === undefined) return null;
      const key = widgetSettingsKey(snapshot.dashboardId, widget.config.id, "calculator");
      return createPortal(<QuantityWidget widget={widget} snapshot={snapshot} command={command} search={search} busy={busy} settingsKey={key} />, slot, key);
    })}
  </>;
}
