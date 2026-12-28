import type { ReactNode } from "react";
import ToolbarIcon from "../ToolbarIcon";

export default function CurveCardHeading({ title, children }: { title: string; children: ReactNode }) {
  return <div className="ct-curve-card-heading">
    <h3>{title}</h3>
    <details className="ct-curve-method">
      <summary aria-label="Metodología y fuente" title="Metodología y fuente">
        <ToolbarIcon name="info" />
      </summary>
      <p>{children}</p>
    </details>
  </div>;
}
