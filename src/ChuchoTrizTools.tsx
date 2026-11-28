import { Component, useEffect, useId, useState, type ComponentType, type ReactNode } from "react";
import InstrumentPresetsOptions, { type PresetEditorRequest } from "./InstrumentPresetsOptions";
import ToolbarIcon from "./ToolbarIcon";
import "./ChuchoTrizTools.css";
import "./ratios/RatiosDashboard.css";
import "./ratios/IntradayChart.css";
import "./ratios/RatioChart.css";

const loadOptionsOperations = () => import("./OptionsOperations");
const loadOptionsSimulator = () => import("./optionsSimulator/OptionsSimulator");
const loadRatioOperations = () => import("./ratios/RatioOperations");

const loadError = <p className="ct-tool-status" role="alert">No se pudo cargar esta herramienta. Recargá la página para volver a intentarlo.</p>;

class ToolBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    return this.state.failed ? loadError : this.props.children;
  }
}

type ToolModule<Props> = { default: ComponentType<Props> };

function DeferredTool<Props extends object>({ active, keepMounted = false, load, toolProps }: {
  active: boolean; keepMounted?: boolean; load: () => Promise<ToolModule<Props>>; toolProps: Props;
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
  if (!module) return <p className="ct-tool-status" role="status">Cargando herramienta…</p>;
  const Tool = module.default;
  return <ToolBoundary><Tool {...toolProps} /></ToolBoundary>;
}

const presetsTab = { id: "presets", label: "Cantidades rápidas", icon: "presets" } as const;

export const toolTabs = [
  { id: "ratios", label: "Ratios", icon: "quotes" },
  { id: "simulator", label: "Simulador de opciones", icon: "simulator" },
  { id: "executions", label: "Operaciones de opciones", icon: "operations" },
  presetsTab,
] as const;

export type ChuchoTrizTool = typeof toolTabs[number]["id"];

export default function ChuchoTrizTools({ tab, onTabChange, embedded = false, active = true, headerAction,
  splitNavigation = false, presetSettings, presetRequest }: {
  tab: ChuchoTrizTool; onTabChange: (tab: ChuchoTrizTool) => void;
  embedded?: boolean; active?: boolean; headerAction?: ReactNode; splitNavigation?: boolean;
  presetSettings?: ReactNode; presetRequest?: PresetEditorRequest;
}) {
  const id = useId();
  const title = !splitNavigation ? "ChuchoTriz" : tab === "presets" ? "ChuchoTriz · Configuración" : toolTabs.find(tool => tool.id === tab)?.label;
  const visibleTabs = splitNavigation ? (tab === "presets" ? [presetsTab] : []) : toolTabs;
  const navigation = visibleTabs.length > 0 && <nav className="ct-tools-tabs"
    aria-label={splitNavigation ? "Pestañas de configuración" : "Herramientas de ChuchoTriz"}>
    {visibleTabs.map(tool => <button key={tool.id} type="button" className="ct-tool-icon-button"
      aria-pressed={tab === tool.id} aria-controls={`${id}-${tool.id}`} onClick={() => onTabChange(tool.id)}>
      <ToolbarIcon name={tool.icon} />{tool.label}
    </button>)}
  </nav>;
  return <div className={`ct-tools${embedded ? " ct-tools-embedded" : ""}`}>
    {embedded ? <header className="ct-free-settings-header"><h1>{title}</h1>{navigation}{headerAction}</header> : navigation}
    <div id={`${id}-ratios`} className="ct-tools-content" hidden={tab !== "ratios"}>
      <DeferredTool active={active && tab === "ratios"} keepMounted load={loadRatioOperations}
        toolProps={{ active: active && tab === "ratios" }} />
    </div>
    <div id={`${id}-simulator`} className="ct-tools-content" hidden={tab !== "simulator"}>
      <DeferredTool active={active && tab === "simulator"} keepMounted load={loadOptionsSimulator}
        toolProps={{ active: active && tab === "simulator", marketReference: embedded }} />
    </div>
    <div id={`${id}-executions`} className="ct-tools-content" hidden={tab !== "executions"}>
      <DeferredTool active={active && tab === "executions"} load={loadOptionsOperations} toolProps={{ embedded }} />
    </div>
    <div id={`${id}-presets`} className="ct-tools-content" hidden={tab !== "presets"}>
      {presetSettings}
      <InstrumentPresetsOptions embedded={embedded} active={active && tab === "presets"} presetRequest={presetRequest} />
    </div>
  </div>;
}
