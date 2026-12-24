import { Component, useEffect, useState, type ComponentType, type ReactNode } from "react";

const loadError = <p className="ct-tool-status" role="alert">No se pudo cargar esta herramienta. Recargá la página para volver a intentarlo.</p>;

class ToolBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() { return { failed: true }; }

  render() {
    return this.state.failed ? loadError : this.props.children;
  }
}

type ToolModule<Props> = { default: ComponentType<Props> };

export default function DeferredTool<Props extends object>({ active, keepMounted = false, loading, load, toolProps }: {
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
