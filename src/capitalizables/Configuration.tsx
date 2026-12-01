import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { validDate } from "./calendar";
import { isTicker, normalizeTicker, positive, rescueBases, usualCapitalizableTicker,
  type Instrument, type Preference, type RescueBasis } from "./model";
import { maximumInstruments, removeCapitalizable, saveCapitalizable } from "./preferences";

function InstrumentForm({ existing, catalog, items, onSaved }: {
  existing?: Preference; catalog: Map<string, Instrument>; items: Preference[]; onSaved: (ticker: string) => void;
}) {
  const datalist = useId();
  const [tickerText, setTicker] = useState(existing?.ticker ?? "");
  const [maturityOverride, setMaturity] = useState<string>();
  const [rescue, setRescue] = useState(existing?.rescue?.toString() ?? "");
  const [basis, setBasis] = useState<RescueBasis>(existing?.rescueBasis ?? 100);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const ticker = normalizeTicker(tickerText);
  const instrument = catalog.get(ticker);
  const maturity = maturityOverride ?? existing?.maturity ?? instrument?.maturity ?? "";
  const manual = !existing && !instrument && usualCapitalizableTicker(ticker);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const amount = rescue.trim() === "" ? undefined : Number(rescue.trim().replace(",", "."));
    if (!isTicker(ticker) || (!existing && !instrument && !manual)) {
      setError("Elegí un ticker de Matriz o ingresá el código de una LECAP o BONCAP.");
      return;
    }
    if (!existing && items.some(item => item.ticker === ticker)) {
      setError("El ticker ya está incluido. Seleccionalo para editarlo.");
      return;
    }
    if (!existing && items.length >= maximumInstruments) {
      setError(`Podés incluir hasta ${maximumInstruments} instrumentos.`);
      return;
    }
    if (maturity && !validDate(maturity)) {
      setError("Ingresá una fecha de vencimiento válida.");
      return;
    }
    if (amount !== undefined && (!/^(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(rescue.trim()) || !positive(amount))) {
      setError("Ingresá un valor de rescate mayor que cero.");
      return;
    }
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await saveCapitalizable({ ticker, maturity: maturity || undefined, rescue: amount, rescueBasis: basis });
      onSaved(ticker);
    } catch {
      setError("No se pudo guardar el instrumento.");
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!existing || saving) return;
    setSaving(true);
    setError("");
    try {
      await removeCapitalizable(existing.ticker);
      onSaved("");
    } catch {
      setError("No se pudo quitar el instrumento.");
    } finally {
      setSaving(false);
    }
  }

  return <form className="ct-curve-form" onSubmit={submit}>
    <label>Ticker
      <input list={existing ? undefined : datalist} autoComplete="off" maxLength={16} required readOnly={!!existing} value={tickerText}
        onChange={event => { setTicker(event.target.value); setMaturity(undefined); }} />
    </label>
    <datalist id={datalist}>
      {[...catalog.keys()].filter(item => !items.some(saved => saved.ticker === item)).sort().map(item => <option key={item} value={item} />)}
    </datalist>
    {manual && <p className="ct-curve-muted">Ticker ingresado manualmente. Verificá que sea capitalizable en pesos. El precio aparecerá cuando Matriz lo liste en T+1.</p>}
    <label>Vencimiento
      <input type="date" value={maturity} onChange={event => setMaturity(event.target.value)} />
    </label>
    {instrument?.maturity && <small>Vencimiento de Matriz {formatDate(instrument.maturity)}</small>}
    <div className="ct-curve-amount">
      <label>Valor de rescate
        <input type="text" inputMode="decimal" value={rescue} onChange={event => setRescue(event.target.value)} />
      </label>
      <label>Unidad del rescate
        <select value={basis} onChange={event => setBasis(Number(event.target.value) as RescueBasis)}>
          {rescueBases.map(value => <option key={value} value={value}>ARS por VN {value}</option>)}
        </select>
      </label>
    </div>
    <small>La TEM usa precio y rescate en ARS por VN 100. El precio se convierte con el factor de Matriz.</small>
    <div className="ct-curve-actions">
      <button type="submit" disabled={saving}>{existing ? "Guardar cambios" : "Incluir instrumento"}</button>
      {existing && <button type="button" disabled={saving} onClick={() => void remove()}>Quitar {existing.ticker}</button>}
    </div>
    {error && <p role="alert">{error}</p>}
  </form>;
}

export function formatDate(date?: string) {
  return date ? date.split("-").reverse().join("/") : "—";
}

export default function Configuration({ catalog, items, onBack }: {
  catalog: Map<string, Instrument>; items: Preference[]; onBack: () => void;
}) {
  const [selected, setSelected] = useState("");
  const [notice, setNotice] = useState("");
  const existing = items.find(item => item.ticker === selected);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);

  return <section className="ct-curve-config" aria-label="Configurar instrumentos">
    <div className="ct-curve-heading">
      <h2 ref={heading} tabIndex={-1}>Configurar instrumentos</h2>
      <button type="button" onClick={onBack}>Volver a Curva y tabla</button>
    </div>
    <div className="ct-curve-config-layout">
      <div className="ct-curve-instrument-list" aria-label="Instrumentos incluidos">
        <button type="button" aria-pressed={!selected} onClick={() => { setSelected(""); setNotice(""); }}>Nuevo instrumento</button>
        {items.map(item => <button key={item.ticker} type="button" aria-pressed={selected === item.ticker}
          onClick={() => { setSelected(item.ticker); setNotice(""); }}>{item.ticker}</button>)}
      </div>
      <InstrumentForm key={existing?.ticker ?? "new"} existing={existing} catalog={catalog} items={items} onSaved={ticker => {
        setSelected(ticker);
        setNotice(ticker ? `${ticker} guardado` : "Instrumento quitado");
      }} />
    </div>
    {notice && <p role="status">{notice}</p>}
  </section>;
}
