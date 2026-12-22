import ToolbarIcon from "../ToolbarIcon";
import { calendarStart, type ComparisonMode } from "./calendar";
import { formatDate } from "./Configuration";

export default function CurveComparison({ comparing, mode, day, limit, until, sessions, settlement, onCompare, onMode, onDay, onRefresh, loading }:
  { comparing: boolean; mode: ComparisonMode; day?: string; limit?: string; until?: string; sessions: number; settlement?: string;
    onCompare: (value: boolean) => void; onMode: (mode: ComparisonMode) => void; onDay: (day: string | undefined) => void;
    onRefresh?: () => void; loading?: boolean }) {
  const average = mode === "average";
  const label = average ? "Desde" : "Rueda histórica";
  return <>
    <div>
      <label className="ct-curve-compare">
        <input type="checkbox" checked={comparing} onChange={event => onCompare(event.target.checked)} />Comparar
      </label>
      <select aria-label="Comparar con" disabled={!comparing} value={mode}
        onChange={event => onMode(event.target.value === "average" ? "average" : "session")}>
        <option value="average">Promedio</option>
        <option value="session">Rueda histórica</option>
      </select>
    </div>
    {comparing && <label>{label}
      <input type="date" aria-label={label} min={calendarStart} max={limit} value={day ?? ""}
        onChange={event => onDay(event.target.value || undefined)} />
      {average
        ? until && <span>Hasta {formatDate(until)} · {sessions} ruedas</span>
        : <span>Liquida {formatDate(settlement)} · Cierre diario Matriz</span>}
    </label>}
    {onRefresh && <button type="button" className="ct-tool-icon-button" disabled={loading} onClick={onRefresh}>
      <ToolbarIcon name="refresh" />{average ? "Actualizar promedio" : "Actualizar cierre"}
    </button>}
  </>;
}
