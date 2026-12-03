import { useEffect, useRef, useState, type FormEvent } from "react";
import ToolbarIcon from "../ToolbarIcon";
import { bonds, defaultMepPair, type Bond, type MepPair } from "./bonds";
import { saveMepPair } from "./bondPreferences";

const label = (pair: MepPair) => `${pair.ars}/${pair.usd}`;

export default function BondMepConfiguration({ mep, items, onBack, unavailable }: {
  mep: MepPair; items: Bond[]; onBack: () => void; unavailable: boolean;
}) {
  const [pair, setPair] = useState(mep);
  const [saving, setSaving] = useState(false);
  const [issue, setIssue] = useState("");
  const busy = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const choices = new Map([[label(defaultMepPair), defaultMepPair]]);
  for (const { species: { ARS: ars, USD: usd } } of [...bonds, ...items]) {
    if (ars && usd) choices.set(label({ ars, usd }), { ars, usd });
  }
  const current = label(pair);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy.current || unavailable) return;
    busy.current = true;
    setSaving(true);
    setIssue("");
    try {
      await saveMepPair(pair);
      onBack();
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "No se pudo guardar la referencia MEP.");
      busy.current = false;
      setSaving(false);
    }
  }

  return <section className="ct-curve-config ct-bond-config" aria-label="Configurar referencia MEP">
    <div className="ct-curve-heading">
      <div className="ct-bond-page-title">
        <button type="button" className="ct-tool-icon-button" onClick={onBack} disabled={saving}><ToolbarIcon name="back" />Volver</button>
        <h2 ref={heading} tabIndex={-1}>Referencia MEP</h2>
        <p className="ct-curve-muted">BYMA · 24 h · Últimos operados de la misma rueda</p>
      </div>
    </div>
    <form className="ct-curve-form ct-bond-mep-form" onSubmit={submit} aria-label="Par de referencia MEP">
      <label>Pares sugeridos
        <select aria-label="Pares sugeridos" disabled={saving || unavailable} value={choices.has(current) ? current : ""}
          onChange={event => setPair(choices.get(event.currentTarget.value) ?? { ars: "", usd: "" })}>
          {[...choices.keys()].map(choice => <option key={choice} value={choice}>
            {choice}{choice === label(defaultMepPair) ? " (predeterminado)" : ""}
          </option>)}
          <option value="">Otro par</option>
        </select>
      </label>
      <div className="ct-bond-form-columns">
        <label>Pata en pesos
          <input required maxLength={16} disabled={saving || unavailable} value={pair.ars}
            onChange={event => setPair({ ...pair, ars: event.currentTarget.value })} />
        </label>
        <label>Pata en USD MEP
          <input required maxLength={16} disabled={saving || unavailable} value={pair.usd}
            onChange={event => setPair({ ...pair, usd: event.currentTarget.value })} />
        </label>
      </div>
      <small>Elegí las dos especies del mismo título.</small>
      {(issue || unavailable) && <p role="alert">{issue || "Guardado local de bonos no disponible."}</p>}
      <div className="ct-curve-actions ct-bond-form-actions">
        <button type="button" className="ct-tool-icon-button" onClick={onBack} disabled={saving}><ToolbarIcon name="close" />Cancelar</button>
        <button type="submit" className="ct-tool-icon-button ct-bond-primary" disabled={saving || unavailable}>
          <ToolbarIcon name="check" />Guardar referencia
        </button>
      </div>
    </form>
  </section>;
}
