import { useEffect, useRef, useState, type FormEvent } from "react";
import { bondCategoryLabels, bondCurrencies, bondMarkets, bonds, type Bond, type BondCategory, type MepPair } from "./bonds";
import { readCashFlows, saveCustomBond, saveMepPair, toggleBond } from "./bondPreferences";

const catalog = new Map(bonds.map(bond => [bond.id, bond]));
const pairLabel = (pair: MepPair) => `${pair.ars}/${pair.usd}`;

function ReferenceEditor({ mep, items, saving, commit }: {
  mep: MepPair; items: Bond[]; saving: boolean; commit: (action: () => Promise<unknown>, message: string) => void;
}) {
  const [pair, setPair] = useState(mep);
  const alternatives = new Map([...bonds, ...items].flatMap(({ species: { ARS: ars, USD: usd } }) => {
    if (!ars || !usd) return [];
    const choice = { ars, usd };
    return [[pairLabel(choice), choice] as const];
  }));
  const current = pairLabel(pair);
  function submit(event: FormEvent) {
    event.preventDefault();
    commit(() => saveMepPair(pair), "Referencia MEP guardada.");
  }
  return <form className="ct-curve-form" onSubmit={submit} aria-label="Configurar referencia MEP">
    <h3>Referencia MEP · 24 h</h3>
    <label>Pares sugeridos
      <select aria-label="Pares sugeridos" value={alternatives.has(current) ? current : ""} onChange={event => {
        const choice = alternatives.get(event.currentTarget.value);
        setPair(choice ?? { ars: "", usd: "" });
      }}>
        {[...alternatives.keys()].map(label => <option key={label} value={label}>{label}</option>)}
        <option value="">Otro par</option>
      </select>
    </label>
    <div className="ct-curve-amount">
      <label>Pata en pesos
        <input required maxLength={16} value={pair.ars} onChange={event => setPair({ ...pair, ars: event.currentTarget.value })} />
      </label>
      <label>Pata en USD MEP
        <input required maxLength={16} value={pair.usd} onChange={event => setPair({ ...pair, usd: event.currentTarget.value })} />
      </label>
    </div>
    <small>Elegí las dos especies del mismo título. Se toman los últimos precios de la misma rueda.</small>
    <div className="ct-curve-actions"><button type="submit" disabled={saving}>Guardar referencia</button></div>
  </form>;
}

function BondForm({ existing, saving, commit }: {
  existing?: Bond; saving: boolean; commit: (action: () => Promise<unknown>, message: string) => void;
}) {
  const [issuer, setIssuer] = useState(existing?.issuer ?? "");
  const [category, setCategory] = useState<BondCategory>(existing?.category ?? "soberano");
  const [species, setSpecies] = useState(existing?.species ?? {});
  const [flows, setFlows] = useState(existing?.flows.map(flow => [flow.date, flow.interest, flow.principal].join(";")).join("\n") ?? "");
  const [source, setSource] = useState(existing?.source ?? "");
  function submit(event: FormEvent) {
    event.preventDefault();
    commit(async () => saveCustomBond({ issuer, category, species, flows: readCashFlows(flows), source: source.trim() || undefined }, existing?.id),
      "Instrumento guardado.");
  }
  return <form className="ct-curve-form" onSubmit={submit} aria-label="Datos del bono">
    <h3>{existing ? "Editar instrumento" : "Nuevo instrumento"}</h3>
    <label>Nombre del título<input required maxLength={100} value={issuer} onChange={event => setIssuer(event.currentTarget.value)} /></label>
    <label>Tipo
      <select aria-label="Tipo" value={category} onChange={event => setCategory(event.currentTarget.value as BondCategory)}>
        {Object.entries(bondCategoryLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    <div className="ct-bond-config-species">
      {bondMarkets.map(market => <label key={market}>Especie en {bondCurrencies[market]}
        <input maxLength={16} autoComplete="off" value={species[market] ?? ""}
          onChange={event => setSpecies({ ...species, [market]: event.currentTarget.value })} />
      </label>)}
    </div>
    <small>Cargá al menos una especie de BYMA a 24 h.</small>
    <label>Flujos contractuales (USD por VNO 100)
      <textarea rows={4} placeholder="2028-06-30;3,50;0" value={flows} onChange={event => setFlows(event.currentTarget.value)} />
    </label>
    <small>Una fila por pago, con fecha AAAA-MM-DD, interés y capital separados por punto y coma o tabulación. Podés completar los flujos después.</small>
    <label>Enlace a las condiciones oficiales (opcional)
      <input type="url" maxLength={1000} value={source} onChange={event => setSource(event.currentTarget.value)} />
    </label>
    <div className="ct-curve-actions">
      <button type="submit" disabled={saving}>{existing ? "Guardar cambios" : "Incluir instrumento"}</button>
      {existing && <button type="button" disabled={saving} onClick={() => commit(() => toggleBond(existing.id, false), "Instrumento quitado.")}>
        Quitar {existing.id}
      </button>}
    </div>
  </form>;
}

export default function BondConfiguration({ items, mep, onBack }: { items: Bond[]; mep: MepPair; onBack: () => void }) {
  const [selected, setSelected] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [issue, setIssue] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const busy = useRef(false);
  useEffect(() => { heading.current?.focus(); }, []);
  const included = new Set(items.map(item => item.id));
  const custom = items.filter(item => !catalog.has(item.id));
  const existing = custom.find(item => item.id === selected);
  async function commit(action: () => Promise<unknown>, message: string) {
    if (busy.current) return;
    busy.current = true;
    setSaving(true);
    setIssue("");
    setNotice("");
    try {
      const result = await action();
      if (typeof result === "string") setSelected(result);
      setNotice(message);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "No se pudo guardar la configuración.");
    } finally { busy.current = false; setSaving(false); }
  }
  return <section className="ct-curve-config ct-bond-config" aria-label="Configurar instrumentos de Bonos USD">
    <div className="ct-curve-heading">
      <h2 ref={heading} tabIndex={-1}>Configurar instrumentos</h2>
      <button type="button" onClick={onBack} disabled={saving}>Volver a Curva y detalle</button>
    </div>
    <div className="ct-curve-config-layout">
      <div className="ct-curve-instrument-list" aria-label="Bonos configurados">
        <h3>Catálogo inicial</h3>
        {bonds.map(bond => <label key={bond.id}>
          <input type="checkbox" checked={included.has(bond.id)} disabled={saving}
            onChange={event => {
              const checked = event.currentTarget.checked;
              void commit(() => toggleBond(bond.id, checked), checked ? "Instrumento incluido." : "Instrumento quitado.");
            }} />
          {bond.species.USD ?? bond.id}
        </label>)}
        <button type="button" aria-pressed={!existing} onClick={() => setSelected("")}>Nuevo instrumento</button>
        {custom.map(item => <button key={item.id} type="button" aria-pressed={item.id === existing?.id}
          onClick={() => setSelected(item.id)}>{item.id}</button>)}
      </div>
      <BondForm key={existing?.id ?? "new"} existing={existing} saving={saving} commit={commit} />
      <ReferenceEditor key={pairLabel(mep)} mep={mep} items={items} saving={saving} commit={commit} />
    </div>
    {notice && <p role="status">{notice}</p>}
    {issue && <p role="alert">{issue}</p>}
  </section>;
}
