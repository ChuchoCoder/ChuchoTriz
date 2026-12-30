import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from "react";
import ToolbarIcon from "../ToolbarIcon";

export const monitorColumns = [ ["a", "Último A"], ["b", "Último B"], ["c", "Referencia C"], ["ratio", "Ratio / brecha"], ["daily", "Var. diaria"], ["updated", "Últ. valor"] ] as const;
export const operationColumns = [ ["quantity", "Cant. abiertas A/B"], ["ratio", "Ratio / brecha"], ["realized", "Realizado"], ["pending", "Pendiente"], ["net", "Neto total"], ["updated", "Últ. valor"] ] as const;
type Columns = readonly (readonly [string, string])[];
export const storedGridColumns = (value: unknown, columns: Columns) => Array.isArray(value)
  ? columns.map(([id]) => id).filter(id => value.includes(id)) : columns.map(([id]) => id);

/** UI preferences have their own keys; they never rewrite the trading ledger. */
export function useGridColumns(scope: string | undefined, kind: string, columns: Columns) {
  const key = scope ? `RatioGridColumnsV1:${scope}:${kind}` : undefined;
  const [state, setState] = useState<{ key?: string; visible: string[]; busy?: boolean; error?: string }>();
  const currentKey = useRef(key), writing = useRef(new Map<string, symbol>()); currentKey.current = key;
  useEffect(() => {
    if (!key) return;
    let closed = false, changed = false;
    const publish = (value: unknown) => { if (!closed) setState({ key, visible: storedGridColumns(value, columns) }); };
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && key in changes) { changed = true; if (!writing.current.has(key)) publish(changes[key].newValue); }
    };
    chrome.storage.onChanged.addListener(listener);
    void chrome.storage.local.get(key).then(values => { if (!changed) publish(values[key]); })
      .catch(() => { if (!closed && !changed) setState({ key, visible: storedGridColumns(undefined, columns), error: "No se pudieron leer las columnas." }); });
    return () => { closed = true; chrome.storage.onChanged.removeListener(listener); };
  }, [key, columns]);
  async function change(column?: string, checked?: boolean) {
    if (!key || state?.key !== key || writing.current.has(key)) return;
    const request = Symbol(); writing.current.set(key, request);
    const include = column ? checked ?? !state.visible.includes(column) : false;
    const apply = (visible: string[]) => column ? include ? storedGridColumns([...visible, column], columns) : visible.filter(id => id !== column) : storedGridColumns(undefined, columns);
    const before = state.visible;
    setState({ key, visible: apply(before), busy: true });
    let result: typeof state | undefined = undefined;
    const save = async () => {
      const values = await chrome.storage.local.get(key);
      const previous = storedGridColumns(values[key], columns);
      const visible = apply(previous);
      if (currentKey.current !== key) return;
      await chrome.storage.local.set({ [key]: visible });
      result = { key, visible };
    };
    try { if (navigator.locks) await navigator.locks.request(key, save); else await save(); }
    catch {
      let visible = before;
      try { visible = storedGridColumns((await chrome.storage.local.get(key))[key], columns); } catch { /* Keep the last confirmed layout. */ }
      result = { key, visible, error: "No se pudieron guardar las columnas. Volvé a intentar." };
    }
    finally {
      if (writing.current.get(key) === request) {
        writing.current.delete(key);
        if (result && currentKey.current === key) setState(result);
      }
    }
  }
  const loaded = !!key && state?.key === key;
  return { has: (column: string) => (loaded ? state.visible : columns.map(([id]) => id)).includes(column), change, disabled: !loaded || !!state?.busy || !!key && writing.current.has(key), error: loaded ? state.error : undefined };
}

export function GridColumnPicker({ label, columns, preferences, iconOnly = false, children }: {
  label: string; columns: Columns; preferences: ReturnType<typeof useGridColumns>; iconOnly?: boolean; children?: ReactNode;
}) {
  const id = useId();
  const name = children ? `Configurar ${label}` : `Columnas de ${label}`;
  const nativePopover = typeof HTMLElement.prototype.showPopover === "function";
  const focusedControl = useRef<HTMLInputElement | HTMLButtonElement>(null);
  useEffect(() => {
    if (preferences.disabled || !focusedControl.current) return;
    const control = focusedControl.current;
    focusedControl.current = null;
    const menuOpen = nativePopover ? control.closest(":popover-open") : control.closest(".ro-column-fallback[open]");
    if (menuOpen && control.ownerDocument.activeElement === control.ownerDocument.body) control.focus();
  }, [nativePopover, preferences.disabled]);
  function change(control: HTMLInputElement | HTMLButtonElement, column?: string, checked?: boolean) {
    if (iconOnly && control === control.ownerDocument.activeElement) focusedControl.current = control;
    void preferences.change(column, checked);
  }
  const options = <>
    {children}
    {columns.map(([id, name]) => <label key={id}><input type="checkbox" checked={preferences.has(id)} disabled={preferences.disabled}
      onChange={event => change(event.currentTarget, id, event.currentTarget.checked)} />{name}</label>)}
    <button type="button" disabled={preferences.disabled} onClick={event => change(event.currentTarget)}>Restablecer columnas</button>
    {preferences.error && <small role="alert">{preferences.error}</small>}
  </>;
  if (iconOnly && nativePopover) return <>
    <button type="button" className="ro-column-gear" aria-label={name} title={children ? "Configurar el Monitor" : "Mostrar u ocultar columnas"}
      aria-haspopup="dialog" aria-controls={id} popoverTarget={id}><ToolbarIcon name="settings" size={15} /></button>
    <div id={id} popover="auto" className="ro-column-options ro-column-popover" role="dialog" aria-label={name}
      onToggle={event => { if (event.newState === "closed") focusedControl.current = null; }}>{options}</div>
  </>;
  if (iconOnly) return <details className="ro-column-fallback" data-ct-inline-editor onKeyDown={event => {
    const details = event.currentTarget;
    if (event.key !== "Escape" || !details.open) return;
    event.preventDefault();
    event.stopPropagation();
    focusedControl.current = null;
    details.open = false;
    details.querySelector("summary")?.focus();
  }}>
    <summary className="ro-column-gear" aria-label={name} title={children ? "Configurar el Monitor" : "Mostrar u ocultar columnas"}><ToolbarIcon name="settings" size={15} /></summary>
    <div className="ro-column-options ro-column-menu" aria-label={name}>{options}</div>
  </details>;
  return <details className="ro-columns">
    <summary>Columnas<span className="ct-ratios-sr"> de {label}</span></summary>
    <div className="ro-column-options" aria-label={name}>{options}</div>
  </details>;
}

export interface GridSort { column: string; direction: "asc" | "desc" | "absolute" }
const defaultMonitorSort: GridSort = { column: "deviation", direction: "absolute" };

export function storedMonitorSort(value: unknown): GridSort | undefined {
  if (value === null) return undefined;
  const sort = value as Partial<GridSort> | undefined;
  if (sort?.column === "deviation" && sort.direction === "absolute") return defaultMonitorSort;
  if (!sort?.column || (sort.column !== "pair" && !monitorColumns.some(([column]) => column === sort.column))) {
    return defaultMonitorSort;
  }
  if (sort.direction === "asc" || sort.direction === "desc" || (sort.direction === "absolute" && sort.column === "daily")) {
    return { column: sort.column, direction: sort.direction };
  }
  return defaultMonitorSort;
}

const monitorSortWrites = new Map<string, Promise<void>>();

export function useMonitorSort(scope?: string) {
  const key = scope && `RatioMonitorSortV1:${scope}`;
  const [stored, setStored] = useState<{ key: string; sort?: GridSort; confirmed?: GridSort; error?: string }>();
  const currentKey = useRef(key), pending = useRef(new Map<string, Promise<void>>());
  currentKey.current = key;
  useEffect(() => {
    if (!key) return;
    let closed = false, changed = false;
    const publish = (value: unknown, error?: string) => {
      if (closed || pending.current.has(key)) return;
      const sort = storedMonitorSort(value);
      setStored({ key, sort, confirmed: sort, error });
    };
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && key in changes && !pending.current.has(key)) {
        changed = true;
        publish(changes[key].newValue);
      }
    };
    chrome.storage.onChanged.addListener(listener);
    const read = async () => {
      await monitorSortWrites.get(key)?.catch(() => {});
      const values = await chrome.storage.local.get(key);
      if (!changed) publish(values[key]);
    };
    void read().catch(() => { if (!changed) publish(undefined, "No se pudo recuperar el orden del Monitor."); });
    return () => { closed = true; chrome.storage.onChanged.removeListener(listener); };
  }, [key]);

  const state = stored?.key === key ? stored : undefined;
  async function change(sort?: GridSort) {
    if (!key || !state) return;
    // Keep quick successive selections ordered, even when the panel is closed during a save.
    const previous = monitorSortWrites.get(key) ?? Promise.resolve();
    const write = previous.catch(() => {}).then(() => chrome.storage.local.set({ [key]: sort ?? null }));
    monitorSortWrites.set(key, write);
    pending.current.set(key, write);
    setStored(previous => previous?.key === key ? { ...previous, sort, error: undefined } : previous);
    let error: string | undefined;
    try {
      await write;
      if (currentKey.current === key) {
        setStored(previous => previous?.key === key ? { ...previous, confirmed: sort } : previous);
      }
    }
    catch { error = "No se pudo guardar el orden del Monitor. Volvé a intentar."; }
    if (monitorSortWrites.get(key) === write) monitorSortWrites.delete(key);
    if (pending.current.get(key) !== write) return;
    const values = await chrome.storage.local.get(key).catch(() => undefined);
    if (pending.current.get(key) !== write) return;
    pending.current.delete(key);
    if (currentKey.current === key) {
      setStored(previous => {
        const confirmed = values ? storedMonitorSort(values[key]) :
          !error ? sort : previous?.key === key ? previous.confirmed : state.confirmed;
        return { key, sort: confirmed, confirmed, error };
      });
    }
  }
  const sort = state ? state.sort : defaultMonitorSort;
  return { sort, ready: !!state, error: state?.error, change };
}

export type GridValue = string | number | undefined;
const collator = new Intl.Collator("es", { numeric: true, sensitivity: "base" });
const usable = (value: GridValue) => typeof value === "number" && !Number.isFinite(value) ? undefined : value;
const sortArrows = { asc: "↑", desc: "↓", absolute: "|%|" };
const ariaSort = { asc: "ascending", desc: "descending", absolute: "other" } as const;

export function nextGridSort(previous: GridSort | undefined, column: string): GridSort | undefined {
  if (column === "deviation") return previous?.column === column ? undefined : defaultMonitorSort;
  if (previous?.column !== column) return { column, direction: "asc" };
  if (previous.direction === "asc") return { column, direction: "desc" };
  if (previous.direction === "desc" && column === "daily") return { column, direction: "absolute" };
}
export function sortGridRows<T>(rows: readonly T[], sort: GridSort | undefined, value: (row: T, column: string) => GridValue): T[] {
  if (!sort) return [...rows];
  const absolute = sort.direction === "absolute";
  const order = sort.direction === "asc" ? 1 : -1;
  return rows.map((row, index) => {
    const raw = usable(value(row, sort.column));
    return { row, index, value: absolute && typeof raw === "number" ? Math.abs(raw) : raw };
  }).sort((a, b) => {
    if (a.value === undefined || b.value === undefined) return a.value === b.value ? a.index - b.index : a.value === undefined ? 1 : -1;
    const comparison = typeof a.value === "number" && typeof b.value === "number" ? a.value - b.value : collator.compare(String(a.value), String(b.value));
    return comparison ? comparison * order : a.index - b.index;
  }).map(item => item.row);
}

/** Reorder only the visible slots, leaving filtered-out records and all record data intact. */
export function reorderGridRows<T extends { id: string }>(rows: readonly T[], displayedIds: readonly string[], from: string, to: string): T[] {
  const byId = new Map(rows.map(row => [row.id, row])), ids = [...displayedIds];
  if (byId.size !== rows.length || new Set(ids).size !== ids.length || ids.some(id => !byId.has(id)) || !ids.includes(from) || !ids.includes(to)) throw Error("La grilla cambió. Volvé a intentar el movimiento.");
  const source = ids.indexOf(from), target = ids.indexOf(to);
  ids.splice(target, 0, ids.splice(source, 1)[0]);
  const visible = new Set(ids); let index = 0;
  return rows.map(row => visible.has(row.id) ? byId.get(ids[index++])! : row);
}

export function GridSortHeader({ label, column, sort, onSort, disabled, description, leading }: {
  label: string; column: string; sort?: GridSort; onSort(column: string): void; disabled: boolean; description?: string; leading?: ReactNode;
}) {
  const direction = sort?.column === column ? sort.direction : undefined;
  const absoluteDescription = direction === "absolute" ? "Orden actual por valor absoluto, de mayor a menor" : undefined;
  const cycle = column === "deviation" ? "Desvío absoluto de mayor a menor → orden manual" : column === "daily" ? "Ascendente → descendente → valor absoluto → orden manual" : "Ascendente → descendente → orden manual";
  return <th scope="col" aria-sort={direction ? ariaSort[direction] : "none"}>
    {leading}
    <button type="button" className="ro-sort-button" disabled={disabled} onClick={() => onSort(column)} aria-label={`Ordenar por ${label}`}
      aria-description={absoluteDescription} title={absoluteDescription ? `${absoluteDescription} · Siguiente: orden manual` : description || cycle}>
      {column === "deviation" && <span className="ro-deviation-axis" aria-hidden="true"><span>−2σ</span><span>Media</span><span>+2σ</span></span>}
      <span className="ro-sort-label">{label}</span><span aria-hidden="true" className={`ct-tool-icon ro-sort-arrow${direction ? "" : " ro-sort-idle"}`}>{direction === "absolute" && column === "deviation" ? "|σ|" : direction ? sortArrows[direction] : "↕"}</span>
    </button>
  </th>;
}

const gridActionIcons = { detail: "detail", edit: "edit", delete: "clear" } as const;

export function GridActionIcon({ action }: { action: keyof typeof gridActionIcons }) {
  return <ToolbarIcon name={gridActionIcons[action]} size={15} />;
}

export function GridRowHandle({ label, disabled, busy, onStart, onEnd, onMove }: {
  label: string; disabled: boolean; busy: boolean; onStart(event: DragEvent<HTMLButtonElement>): void; onEnd(): void; onMove(direction: -1 | 1): void;
}) {
  return <button type="button" className="ro-row-handle NoDraggable" aria-label={`Mover ${label}`} title="Arrastrá para mover; con foco, usá ↑ o ↓" draggable={!disabled && !busy} disabled={disabled} aria-disabled={disabled || busy}
    onDragStart={onStart} onDragEnd={onEnd} onKeyDown={event => { if (event.key === "ArrowUp" || event.key === "ArrowDown") { event.preventDefault(); if (!disabled && !busy) onMove(event.key === "ArrowUp" ? -1 : 1); } }}><span className="ct-tool-icon" aria-hidden="true">⠿</span></button>;
}
