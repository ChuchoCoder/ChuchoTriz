import "./ToolbarIcon.css";

type Tone = "axis" | "blue" | "cyan" | "gold" | "green" | "muted" | "red" | "violet";
type IconPath = readonly [tone: Tone, path: string, width?: number];

const icons = {
  volume: [["cyan", "M2 14V8m8 6V2", 2.4], ["violet", "M6 14V4m8 10V7", 2.4]],
  mirror: [["axis", "M8 1v14"], ["cyan", "M1 4h5M3 8h3M1 12h5", 2], ["violet", "M10 4h3M10 8h5M10 12h3", 2]],
  settings: [["violet", "M6.7 1h2.6l.5 2 1.3.7 2-.6 1.3 2.3-1.5 1.4v1.5l1.5 1.4-1.3 2.3-2-.6-1.3.7-.5 2H6.7l-.5-2-1.3-.7-2 .6-1.3-2.3 1.5-1.4V6.8L1.6 5.4l1.3-2.3 2 .6L6.2 3l.5-2ZM10.5 8a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z"]],
  simulator: [
    ["axis", "M1.1 10h13.8", 1],
    ["red", "M1.1 12.45h2.8l1.05-2.45"],
    ["green", "M4.95 10 8 3l3.05 7"],
    ["red", "M11.05 10l1.05 2.45h2.8"],
  ],
  copy: [
    ["muted", "M10.25 3.1v-.45a1 1 0 0 0-1-1H2.9a1 1 0 0 0-1 1v6.65a1 1 0 0 0 1 1h.55", 1.35],
    ["blue", "M6.55 4.65H13a1.15 1.15 0 0 1 1.15 1.15v7.4A1.15 1.15 0 0 1 13 14.35H6.55A1.15 1.15 0 0 1 5.4 13.2V5.8a1.15 1.15 0 0 1 1.15-1.15Z", 1.45],
    ["blue", "M8 8.15h3.6M8 10.85h2.6", 1.15],
  ],
  cloudUpload: [
    ["blue", "M4.5 10.5H4a2.5 2.5 0 1 1 .4-4.97 3.75 3.75 0 0 1 7.2 0 2.5 2.5 0 1 1 .4 4.97h-.5"],
    ["blue", "M8 14V8m-2 2 2-2 2 2"],
  ],
  cloudDownload: [
    ["blue", "M4.5 10.5H4a2.5 2.5 0 1 1 .4-4.97 3.75 3.75 0 0 1 7.2 0 2.5 2.5 0 1 1 .4 4.97h-.5"],
    ["blue", "M8 8v6m-2-2 2 2 2-2"],
  ],
  operations: [["blue", "M3 2h10v12H3zM5.5 5h5m-5 3h5m-5 3h3"]],
  pnl: [
    ["axis", "M1.5 8h13", 1.25],
    ["green", "M5.5 5.75v-3.25", 2.75],
    ["red", "M10.5 10.25v3.25", 2.75],
  ],
  loadTicket: [["blue", "M7 5V2.5h7v11H7V11m2-5.5h3m-3 5h3M2 8h9m-2-2 2 2-2 2"]],
  narrowWidth: [["cyan", "M3 7h10M3 9h10M8 2v3m-2-2 2 2 2-2M8 14v-3m-2 2 2-2 2 2"]],
  widenWidth: [["cyan", "M3 7h10M3 9h10M8 5V2m-2 2 2-2 2 2M8 11v3m-2-2 2 2 2-2"]],
  presets: [["gold", "M9 1.5 3 9h4l-1 5.5L13 7H9z"]],
  strategy: [["violet", "M8 2 2 5l6 3 6-3-6-3ZM2 8l6 3 6-3M2 11l6 3 6-3"]],
  quotes: [
    ["green", "M4 2v3m0 5v4M2 5h4v5H2z"],
    ["red", "M12 2v5m0 5v2M10 7h4v5h-4z"],
  ],
  position: [["gold", "M2 5h12v8H2zM6 5V3h4v2M2 8l6 2 6-2"]],
  build: [["violet", "M2 2h4v4H2zM10 2h4v4h-4zM2 10h4v4H2zM12 10v4m-2-2h4"]],
  analysis: [["cyan", "M2 2v12h12M5 10l3-4 3 2 3-5"]],
  alert: [["gold", "M8 2 1.7 13h12.6L8 2ZM8 6v2.7m0 2.1h.01"]],
  info: [["blue", "M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0ZM8 7.5v3.7M8 5h.01"]],
  filter: [["cyan", "M2 3h12L9.5 8v4l-3 1V8z"]],
  radar: [
    ["green", "M14 8a6 6 0 1 1-6-6M11 8a3 3 0 1 1-3-3", 1.3],
    ["green", "M8 8l5.5-5.5"],
  ],
  history: [
    ["blue", "M2 3v3.5h3.5M2.3 6.4a5.9 5.9 0 1 1 .4 4.2"],
    ["blue", "M8 4.8V8l2.4 1.6"],
  ],
  curve: [
    ["axis", "M2 2v12h12", 1.25],
    ["cyan", "M4.5 11c1.7-4 4.4-6.3 8.8-7.1"],
  ],
  heatmap: [
    ["green", "M1.8 2h6.3v12H1.8zM10.9 9.4h3.3V14h-3.3z"],
    ["red", "M10.9 2h3.3v4.6h-3.3z"],
  ],
  clear: [["red", "M2.5 4h11M6 4V2h4v2M4 4l.8 10h6.4L12 4M6.5 7v4m3-4v4"]],
  folderPlus: [["blue", "M2 5V3h5l2 2h5v8H2zM6 9h4m-2-2v4"]],
  listPlus: [["gold", "M1.5 3.5h2m2 0h8m-12 4h2m2 0h8m-12 4h2m2 0h2m2.5 0h5m-2.5-2.5v5"]],
  new: [["green", "M9 2H3v12h10V6L9 2zm0 0v4h4M6 10h4m-2-2v4"]],
  refresh: [["cyan", "M13.5 2.5V6H10M2.5 13.5V10H6M2.8 6a5.5 5.5 0 0 1 9-2.3l1.7 2.2M13.2 10a5.5 5.5 0 0 1-9 2.3l-1.7-2.2"]],
  banknote: [["green", "M1.5 4h13v8h-13zM10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM4 8h.1m7.8 0h.1"]],
  exchange: [["blue", "M2 5h12m-3-3 3 3-3 3m3 3H2m3-3-3 3 3 3"]],
  bank: [["violet", "M2 5.5h12L8 2 2 5.5ZM3.5 8v4m4.5-4v4m4.5-4v4M2 14h12"]],
  globe: [["cyan", "M14 8A6 6 0 1 1 2 8a6 6 0 0 1 12 0ZM2 8h12M8 2c3.5 3 3.5 9 0 12-3.5-3-3.5-9 0-12Z"]],
  pin: [["violet", "M12.5 6.5c0 3-4.5 7.5-4.5 7.5S3.5 9.5 3.5 6.5a4.5 4.5 0 1 1 9 0ZM8 6.5h.01"]],
  building: [["blue", "M3 14V2h10v12M2 14h12M6 5h.01m4 0h.01M6 8h.01m4 0h.01M7 14v-3h2v3"]],
  plus: [["green", "M8 3v10M3 8h10"]],
  minus: [["red", "M3 8h10"]],
  edit: [["gold", "M3 10.5l7.8-7.8a1.4 1.4 0 0 1 2 0l.5.5a1.4 1.4 0 0 1 0 2L5.5 13 2 14l1-3.5ZM9.5 4l2.5 2.5"]],
  check: [["green", "M3 8l3.2 3.2L13 4.5"]],
  close: [["red", "M4 4l8 8m0-8-8 8"]],
  back: [["blue", "M14 8H2m5-5L2 8l5 5"]],
  undo: [["blue", "M6 3L2 7l4 4M2 7h8a4 4 0 0 1 4 4v2"]],
  clipboard: [["blue", "M5 3H3v11h10V3h-2M5 2h6v3H5zM6 8h4m-4 3h4"]],
  chevronDown: [["violet", "M3.5 6l4.5 4.5L12.5 6"]],
  chevronUp: [["violet", "M3.5 10l4.5-4.5 4.5 4.5"]],
  chevronLeft: [["violet", "M10 4 6 8l4 4"]],
  chevronRight: [["violet", "M6 4l4 4-4 4"]],
  detail: [["blue", "M1.5 8s2.3-4.7 6.5-4.7 6.5 4.7 6.5 4.7-2.3 4.7-6.5 4.7S1.5 8 1.5 8ZM10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z"]],
} satisfies Record<string, readonly IconPath[]>;

export default function ToolbarIcon({ name, size = 16, className }: {
  name: keyof typeof icons; size?: number; className?: string;
}) {
  const paths: readonly IconPath[] = icons[name];
  return <svg className={className ? `ct-tool-icon ${className}` : "ct-tool-icon"} aria-hidden="true" focusable="false"
    width={size} height={size} viewBox="0 0 16 16" fill="none"
    strokeLinecap="round" strokeLinejoin="round">
    {paths.map(([tone, path, width = 1.5]) =>
      <path key={path} d={path} stroke={`var(--ct-icon-${tone})`} strokeWidth={width} />)}
  </svg>;
}

export function MatrizRefreshButton({ busy, hasReport, label = "Actualizar desde Matriz", onRefresh }: {
  busy: boolean; hasReport: boolean; label?: string; onRefresh(): void;
}) {
  return <button type="button" className="ct-matriz-refresh" disabled={busy} onClick={onRefresh}>
    <ToolbarIcon name="refresh" />{busy && !hasReport ? "Leyendo…" : label}
  </button>;
}
