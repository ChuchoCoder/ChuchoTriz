import { useId, type ReactNode } from "react";
import ToolbarIcon from "../ToolbarIcon";

export default function CurveCardHeading({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  const label = "Metodología y fuente";
  const nativePopover = typeof HTMLElement.prototype.showPopover === "function";
  return <div className="ct-curve-card-heading">
    <h3>{title}</h3>
    {nativePopover ? <>
      <button className="ct-curve-method-trigger" type="button" aria-label={label} title={label}
        aria-controls={id} popoverTarget={id}><ToolbarIcon name="info" /></button>
      <p id={id} className="ct-curve-method ct-curve-method-popover" popover="auto">{children}</p>
    </> : <details className="ct-curve-method-fallback" data-ct-inline-editor onKeyDown={event => {
      const details = event.currentTarget;
      if (event.key !== "Escape" || !details.open) return;
      event.preventDefault();
      event.stopPropagation();
      details.open = false;
      details.querySelector("summary")?.focus();
    }}>
      <summary className="ct-curve-method-trigger" aria-label={label} title={label}><ToolbarIcon name="info" /></summary>
      <p className="ct-curve-method">{children}</p>
    </details>}
  </div>;
}
