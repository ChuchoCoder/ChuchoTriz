import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import ToolbarIcon from "../ToolbarIcon";
import { bondCategoryLabels, bondCurrencies, bondLawLabels, bondMarkets, bondTypeLabel, type Bond, type BondCategory, type BondLaw, type CashFlow } from "./bonds";
import { readCashFlowRows, readCashFlows, removeBond, restoreBond, saveBond, type CashFlowRow } from "./bondPreferences";

const ticker = (bond: Bond) => bond.species.USD ?? bond.species.ARS ?? bond.species.EXT ?? bond.id;
const searchable = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const paymentFields = ["Fecha", "Interés", "Capital"] as const;

function BondForm({ existing, saving, onSave, onCancel }: {
  existing?: Bond; saving: boolean; onSave: (draft: () => Omit<Bond, "id">) => void; onCancel: () => void;
}) {
  const [issuer, setIssuer] = useState(existing?.issuer ?? "");
  const [category, setCategory] = useState<BondCategory>(existing?.category ?? "soberano");
  const [law, setLaw] = useState<BondLaw | "">(existing?.law ?? "");
  const [species, setSpecies] = useState(existing?.species ?? {});
  const [source, setSource] = useState(existing?.source ?? "");
  const nextRow = useRef(existing?.flows.length ?? 0);
  const [payments, setPayments] = useState(() => (existing?.flows ?? []).map((flow, id) => ({ id, values: toRow(flow) })));
  const [paste, setPaste] = useState("");
  const [pasteIssue, setPasteIssue] = useState("");
  const [focusPayment, setFocusPayment] = useState<number>();
  const dateField = useRef<HTMLInputElement>(null);
  const addPayment = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (focusPayment !== undefined) dateField.current?.focus(); }, [focusPayment]);

  function toRow(flow: CashFlow): CashFlowRow {
    return [flow.date, String(flow.interest), String(flow.principal)];
  }
  function append(rows: CashFlowRow[]) {
    const additions = rows.map(values => ({ id: nextRow.current++, values }));
    setPayments(current => [...current, ...additions]);
    setFocusPayment(additions[0]?.id);
  }
  function importPayments() {
    try {
      append(readCashFlows(paste).map(toRow));
      setPaste("");
      setPasteIssue("");
    } catch (error) {
      setPasteIssue(error instanceof Error ? error.message : "Revisá los pagos pegados.");
    }
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    onSave(() => {
      const rows = payments.map(payment => payment.values);
      if (paste.trim()) rows.push(...readCashFlows(paste).map(toRow));
      return { issuer, category, ...(category === "soberano" ? { law: law || null } : {}),
        species, source: source.trim() || undefined, flows: readCashFlowRows(rows) };
    });
  }

  return <form className="ct-bond-edit" onSubmit={submit} aria-label="Datos del bono">
    <fieldset disabled={saving} className="ct-bond-editor-fields">
      <section className="ct-curve-form">
        <h3>Datos del título</h3>
        <div className="ct-bond-form-columns">
          <label>Nombre del título<input required maxLength={100} value={issuer} onChange={event => setIssuer(event.currentTarget.value)} /></label>
          <label>Tipo
            <select aria-label="Tipo" value={category} onChange={event => setCategory(event.currentTarget.value as BondCategory)}>
              {Object.entries(bondCategoryLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>
          {category === "soberano" && <label>Ley aplicable
            <select aria-label="Ley aplicable" value={law} onChange={event => setLaw(event.currentTarget.value as BondLaw | "")}>
              <option value="">Sin indicar</option>
              {Object.entries(bondLawLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </label>}
        </div>
        <label>Enlace a la fuente de los flujos (opcional)
          <input type="url" maxLength={1000} value={source} onChange={event => setSource(event.currentTarget.value)} />
        </label>
      </section>
      <section className="ct-curve-form">
        <h3>Especies BYMA a 24 h</h3>
        <div className="ct-bond-config-species">
          {bondMarkets.map(market => <label key={market}>Especie en {bondCurrencies[market]}
            <input maxLength={16} autoComplete="off" value={species[market] ?? ""}
              onChange={event => setSpecies({ ...species, [market]: event.currentTarget.value })} />
          </label>)}
        </div>
        <small>Cargá al menos una especie.</small>
      </section>
      <details className="ct-bond-payments" open>
        <summary>Flujos de fondos · USD por VNO 100</summary>
        {payments.length ? <div className="ct-bond-payment-list">
          {payments.map(({ id, values }, index) => <div key={id} className="ct-bond-payment-row">
            {paymentFields.map((field, column) => <label key={field}>{field}
              <input type={column === 0 ? "date" : "text"}
                inputMode={column === 0 ? undefined : "decimal"} aria-label={`${field} del pago ${index + 1}`}
                ref={column === 0 && id === focusPayment ? dateField : undefined}
                value={values[column]} onChange={event => {
                  const next = [...values] as CashFlowRow;
                  next[column] = event.currentTarget.value;
                  setPayments(current => current.map(payment => payment.id === id ? { id, values: next } : payment));
                }} />
            </label>)}
            <button type="button" className="ct-tool-icon-button" aria-label={`Quitar pago ${index + 1}`} onClick={() => {
              setPayments(current => current.filter(payment => payment.id !== id));
              addPayment.current?.focus();
            }}><ToolbarIcon name="clear" />Quitar</button>
          </div>)}
        </div> : <p className="ct-curve-muted">Todavía no hay pagos cargados.</p>}
        <button type="button" className="ct-tool-icon-button" ref={addPayment} onClick={() => append([["", "0", "0"]])}>
          <ToolbarIcon name="plus" />Agregar pago
        </button>
        <details className="ct-bond-paste">
          <summary>Pegar pagos</summary>
          <label>Fecha AAAA-MM-DD, interés y capital separados por punto y coma o tabulación
            <textarea rows={3} placeholder="2028-06-30;3,50;0" value={paste} onChange={event => setPaste(event.currentTarget.value)} />
          </label>
          {pasteIssue && <p role="alert">{pasteIssue}</p>}
          <button type="button" className="ct-tool-icon-button" disabled={!paste.trim()} onClick={importPayments}>
            <ToolbarIcon name="clipboard" />Agregar pagos pegados
          </button>
        </details>
      </details>
      <div className="ct-curve-actions ct-bond-form-actions">
        <button type="button" className="ct-tool-icon-button" onClick={onCancel}><ToolbarIcon name="close" />Cancelar</button>
        <button type="submit" className="ct-tool-icon-button ct-bond-primary">
          <ToolbarIcon name="check" />{existing ? "Guardar cambios" : "Agregar a la curva"}
        </button>
      </div>
    </fieldset>
  </form>;
}

export default function BondConfiguration({ items, excluded, pairLabel, onBack, onMep, hidden, unavailable }: {
  items: Bond[]; excluded: Bond[]; pairLabel: string; onBack: () => void; onMep: () => void; hidden: boolean; unavailable: boolean;
}) {
  const [editing, setEditing] = useState<Bond | null>();
  const [pending, setPending] = useState<Bond>();
  const [removed, setRemoved] = useState<Bond>();
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [issue, setIssue] = useState("");
  const [query, setQuery] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const cancelRemoval = useRef<HTMLButtonElement>(null);
  const restoreRemoval = useRef<HTMLButtonElement>(null);
  const removeTrigger = useRef<HTMLButtonElement>(null);
  const busy = useRef(false);
  const titleId = useId();
  const isEditor = editing !== undefined;
  const terms = searchable(query).trim().split(/\s+/).filter(Boolean);
  const matches = (bond: Bond) => {
    const text = searchable([bond.id, ...Object.values(bond.species), bond.issuer, bondTypeLabel(bond)].join(" "));
    return terms.every(term => text.includes(term));
  };
  const listed = terms.length ? items.filter(matches) : items;
  const excludedMatches = terms.length ? excluded.filter(matches) : excluded;
  useEffect(() => { if (!hidden) heading.current?.focus(); }, [hidden, isEditor]);
  useEffect(() => { if (pending) cancelRemoval.current?.focus(); }, [pending]);
  useEffect(() => { if (removed) restoreRemoval.current?.focus(); }, [removed]);

  function openEditor(bond: Bond | null) {
    setPending(undefined);
    setRemoved(undefined);
    setNotice("");
    setIssue("");
    setEditing(bond);
  }

  function closeEditor() {
    setEditing(undefined);
    setIssue("");
  }

  async function commit(action: () => Promise<void>, message: string) {
    if (busy.current || unavailable) return;
    busy.current = true;
    setSaving(true);
    setIssue("");
    setNotice("");
    try {
      await action();
      setNotice(message);
    } catch (error) {
      setIssue(error instanceof Error ? error.message : "No se pudo guardar la configuración.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  function restore(bond: Bond) {
    void commit(async () => {
      await restoreBond(bond);
      setRemoved(undefined);
      heading.current?.focus();
    }, `${ticker(bond)} reincorporado a la curva.`);
  }

  return <section className="ct-curve-config ct-bond-config" aria-labelledby={titleId} hidden={hidden}>
    <div className="ct-curve-heading">
      <div className="ct-bond-page-title">
        <button type="button" className="ct-tool-icon-button" disabled={saving} onClick={isEditor ? closeEditor : onBack}>
          <ToolbarIcon name="back" />{isEditor ? "Volver a instrumentos" : "Volver a Curva y detalle"}
        </button>
        <h2 ref={heading} tabIndex={-1} id={titleId}>{isEditor ? editing ? `Editar ${ticker(editing)}` : "Agregar bono" : "Configurar instrumentos"}</h2>
      </div>
      <div className="ct-curve-actions">
        <button type="button" className="ct-tool-icon-button" disabled={saving || unavailable} onClick={onMep}>
          <ToolbarIcon name="exchange" />Referencia MEP <span className="ct-curve-muted">{pairLabel}</span>
        </button>
        {!isEditor && <button type="button" className="ct-tool-icon-button ct-bond-primary" disabled={saving || unavailable} onClick={() => openEditor(null)}>
          <ToolbarIcon name="new" />Agregar bono
        </button>}
      </div>
    </div>
    {unavailable && <p role="alert">Guardado local de bonos no disponible.</p>}
    {issue && <p role="alert">{issue}</p>}
    {(notice || removed) && <div className="ct-bond-status">{notice && <p role="status">{notice}</p>}
      {removed && <button type="button" className="ct-tool-icon-button" ref={restoreRemoval} disabled={saving || unavailable} onClick={() => restore(removed)}>
        <ToolbarIcon name="undo" />Deshacer
      </button>}
    </div>}
    {isEditor ? <BondForm existing={editing ?? undefined} saving={saving || unavailable} onCancel={closeEditor} onSave={draft => {
      void commit(async () => {
        await saveBond(draft(), editing ?? undefined);
        closeEditor();
      }, editing ? "Cambios guardados." : "Bono agregado a la curva.");
    }} /> : <>
      {!!(items.length || excluded.length) && <label className="ct-bond-search">Buscar instrumentos
        <input type="search" value={query} onChange={event => setQuery(event.currentTarget.value)} placeholder="Especie o emisor" />
      </label>}
      {pending && <section className="ct-bond-confirm" aria-label="Confirmar eliminación">
        <h3>¿Eliminar {ticker(pending)} de Bonos USD?</h3>
        <p className="ct-curve-muted">Se quita de la curva y de la tabla.</p>
        {`${pending.species.ARS}/${pending.species.USD}` === pairLabel && <p className="ct-curve-muted">{pairLabel} sigue como referencia MEP.</p>}
        <div className="ct-curve-actions">
          <button type="button" className="ct-tool-icon-button" ref={cancelRemoval} disabled={saving} onClick={() => {
            setPending(undefined);
            if (removeTrigger.current?.isConnected) removeTrigger.current.focus();
            else heading.current?.focus();
          }}><ToolbarIcon name="close" />Cancelar</button>
          <button type="button" className="ct-tool-icon-button ct-bond-delete" disabled={saving || unavailable} onClick={() => void commit(async () => {
            setRemoved(await removeBond(pending.id));
            setPending(undefined);
          }, `${ticker(pending)} eliminado de la curva.`)}><ToolbarIcon name="clear" />Eliminar bono</button>
        </div>
      </section>}
      {!!listed.length && <div className="ct-bond-catalog">
        <table aria-label="Bonos configurados">
          <thead><tr><th scope="col">Instrumento</th><th scope="col" className="ct-bond-catalog-type">Tipo</th><th scope="col">Acciones</th></tr></thead>
          <tbody>{listed.map(bond => <tr key={bond.id}>
            <th scope="row">{ticker(bond)}<small>{bond.issuer}</small><small className="ct-bond-catalog-compact">{bondTypeLabel(bond)}</small></th>
            <td className="ct-bond-catalog-type">{bondTypeLabel(bond)}</td>
            <td><div className="ct-curve-actions">
              <button type="button" className="ct-tool-icon-button" aria-label={`Editar ${ticker(bond)}`} disabled={saving || unavailable} onClick={() => openEditor(bond)}>
                <ToolbarIcon name="edit" />Editar
              </button>
              <button type="button" className="ct-tool-icon-button ct-bond-delete" aria-label={`Eliminar ${ticker(bond)}`} disabled={saving || unavailable} onClick={event => {
                removeTrigger.current = event.currentTarget;
                setNotice(""); setIssue(""); setRemoved(undefined); setPending(bond);
              }}><ToolbarIcon name="clear" />Eliminar</button>
            </div></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {!terms.length && !items.length && <p className="ct-curve-empty">Agregá un bono para verlo en la curva.</p>}
      {!!terms.length && !listed.length && !excludedMatches.length && <p className="ct-curve-empty" role="status">No se encontraron bonos.</p>}
      {!!excludedMatches.length && <details className="ct-bond-excluded" open={terms.length ? true : undefined}>
        <summary>Bonos del catálogo fuera de la curva · {excludedMatches.length}</summary>
        <ul>{excludedMatches.map(bond => <li key={bond.id}>{ticker(bond)}
          <button type="button" className="ct-tool-icon-button" aria-label={`Reincorporar ${ticker(bond)}`} disabled={saving || unavailable} onClick={() => restore(bond)}>
            <ToolbarIcon name="undo" />Reincorporar
          </button>
        </li>)}</ul>
      </details>}
    </>}
  </section>;
}
