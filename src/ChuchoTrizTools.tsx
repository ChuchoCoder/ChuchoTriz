import { Component, useEffect, useId, useState, type ComponentType, type ReactNode } from "react";
import type { PresetEditorRequest } from "./InstrumentPresetsOptions";
import GeneralSettings from "./GeneralSettings";
import type { useBooleanPreference } from "./GeneralPreferences";
import ToolbarIcon from "./ToolbarIcon";
import "./ChuchoTrizTools.css";
import "./ratios/RatiosDashboard.css";
import "./ratios/IntradayChart.css";
import "./ratios/RatioChart.css";

const loadOptionsOperations = () => import("./OptionsOperations");
const loadIntradayPnl = () => import("./IntradayPnl");
const loadOptionsSimulator = () => import("./optionsSimulator/OptionsSimulator");
const loadHeatmap = () => import("./heatmap/Heatmap");
const loadCapitalizables = () => import("./capitalizables/Capitalizables");
const loadRatioOperations = () => import("./ratios/RatioOperations");
const loadPreferenceSync = () => import("./SyncSnapshotControls").then(module => ({ default: module.PreferenceSyncControls }));
const loadInstrumentPresets = () => import("./InstrumentPresetsOptions");

const loadError = <p className="ct-tool-status" role="alert">No se pudo cargar esta herramienta. Recargá la página para volver a intentarlo.</p>;

class ToolBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    return this.state.failed ? loadError : this.props.children;
  }
}

type ToolModule<Props> = { default: ComponentType<Props> };

function DeferredTool<Props extends object>({ active, keepMounted = false, loading, load, toolProps }: {
  active: boolean; keepMounted?: boolean; loading?: ReactNode; load: () => Promise<ToolModule<Props>>; toolProps: Props;
}) {
  const [module, setModule] = useState<ToolModule<Props> | null>();
  useEffect(() => {
    if (!active || module !== undefined) return;
    // Commit the tool as soon as its module resolves, without React's Suspense fallback delay.
    let cancelled = false;
    void load().then(
      next => { if (!cancelled) setModule(next); },
      () => { if (!cancelled) setModule(null); },
    );
    return () => { cancelled = true; };
  }, [active, load, module]);

  if (!active && (!keepMounted || !module)) return null;
  if (module === null) return loadError;
  if (!module) return loading === undefined ? <p className="ct-tool-status" role="status">Cargando herramienta…</p> : loading;
  const Tool = module.default;
  return <ToolBoundary><Tool {...toolProps} /></ToolBoundary>;
}

const presetsTab = { id: "presets", label: "Cantidades rápidas", icon: "presets" } as const;
const generalTab = { id: "general", label: "General", icon: "settings" } as const;

export const toolTabs = [
  { id: "ratios", label: "Ratios", icon: "quotes" },
  { id: "capitalizables", label: "Curva y tabla", icon: "curve" },
  { id: "simulator", label: "Simulador de opciones", icon: "simulator" },
  { id: "executions", label: "Operaciones de opciones", icon: "copy" },
  { id: "pnl", label: "P/L de hoy", icon: "pnl" },
  { id: "heatmap", label: "Mapa de la rueda", icon: "heatmap" },
  presetsTab,
  generalTab,
] as const;

export type ChuchoTrizTool = typeof toolTabs[number]["id"];

export function sameTabClick(event: Pick<MouseEvent, "button" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey" | "defaultPrevented">) {
  return !event.defaultPrevented && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey;
}

export default function ChuchoTrizTools({ tab, onTabChange, embedded = false, active = true, headerAction,
  marketPath, onMarketPanel, splitNavigation = false, sidebarPreference, presetRequest, tabHref }: {
  tab: ChuchoTrizTool; onTabChange: (tab: ChuchoTrizTool) => void;
  embedded?: boolean; active?: boolean; headerAction?: ReactNode; splitNavigation?: boolean;
  sidebarPreference?: ReturnType<typeof useBooleanPreference>; presetRequest?: PresetEditorRequest;
  marketPath?: string; onMarketPanel?: (path: string) => boolean | undefined;
  tabHref?: (tool: ChuchoTrizTool) => string;
}) {
  const id = useId();
  const inSettings = tab === "general" || tab === "presets";
  const title = !splitNavigation ? "ChuchoTriz" : inSettings ? "ChuchoTriz · Configuración" : toolTabs.find(tool => tool.id === tab)?.label;
  const visibleTabs = splitNavigation ? (inSettings ? [presetsTab, generalTab] : []) : toolTabs;
  const navigation = visibleTabs.length > 0 && <nav className="ct-tools-tabs"
    aria-label={splitNavigation ? "Pestañas de configuración" : "Herramientas de ChuchoTriz"}>
    {visibleTabs.map(tool => {
      const control = { className: "ct-tool-icon-button", "aria-pressed": tab === tool.id, "aria-controls": `${id}-${tool.id}` };
      const label = <><ToolbarIcon name={tool.icon} />{tool.label}</>;
      return tabHref ? <a key={tool.id} {...control} href={tabHref(tool.id)} role="button"
        onClick={event => {
          if (!sameTabClick(event)) return;
          event.preventDefault();
          onTabChange(tool.id);
        }}
        onKeyDown={event => {
          if (event.key !== " " || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
          event.preventDefault();
          if (!event.repeat) onTabChange(tool.id);
        }}>{label}</a> : <button key={tool.id} {...control} type="button" onClick={() => onTabChange(tool.id)}>
        {label}
      </button>;
    })}
  </nav>;
  return <div className={`ct-tools${embedded ? " ct-tools-embedded" : ""}`}>
    {embedded ? <header className="ct-free-settings-header"><h1>{title}</h1>{navigation}{headerAction}</header> : navigation}
    <div id={`${id}-ratios`} className="ct-tools-content" hidden={tab !== "ratios"}>
      {!embedded && tab === "ratios" && <h1 className="ct-options-ratios-heading">Ratios</h1>}
      <DeferredTool active={active && tab === "ratios"} keepMounted load={loadRatioOperations}
        toolProps={{ active: active && tab === "ratios" }} />
    </div>
    <div id={`${id}-heatmap`} className="ct-tools-content" hidden={tab !== "heatmap"}>
      <DeferredTool active={active && tab === "heatmap"} load={loadHeatmap} toolProps={{ path: marketPath, onPanel: onMarketPanel }} />
    </div>
    <div id={`${id}-capitalizables`} className="ct-tools-content" hidden={tab !== "capitalizables"}>
      <DeferredTool active={active && tab === "capitalizables"} load={loadCapitalizables} toolProps={{}} />
    </div>
    <div id={`${id}-simulator`} className="ct-tools-content" hidden={tab !== "simulator"}>
      <DeferredTool active={active && tab === "simulator"} keepMounted load={loadOptionsSimulator}
        toolProps={{ active: active && tab === "simulator", marketReference: embedded }} />
    </div>
    <div id={`${id}-executions`} className="ct-tools-content" hidden={tab !== "executions"}>
      <DeferredTool active={active && tab === "executions"} load={loadOptionsOperations} toolProps={{ embedded }} />
    </div>
    <div id={`${id}-pnl`} className="ct-tools-content" hidden={tab !== "pnl"}>
      <DeferredTool active={active && tab === "pnl"} load={loadIntradayPnl} toolProps={{ embedded }} />
    </div>
    <div id={`${id}-presets`} className="ct-tools-content" hidden={tab !== "presets"}>
      <DeferredTool active={active && tab === "presets"} loading={null} load={loadPreferenceSync} toolProps={{}} />
      <DeferredTool active={active && tab === "presets"} keepMounted load={loadInstrumentPresets}
        toolProps={{ embedded, active: active && tab === "presets", presetRequest }} />
    </div>
    <div id={`${id}-general`} className="ct-tools-content" hidden={tab !== "general"}>
      {active && tab === "general" && <GeneralSettings sidebar={sidebarPreference} />}
    </div>
  </div>;
}
