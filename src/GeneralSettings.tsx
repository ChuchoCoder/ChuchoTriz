import { categories, feeGroups, feeKey, parseBrokerFees, useBrokerFees } from "./brokerFees";
import { useId, useState, type ReactNode } from "react";
import { positionProjectionKey, quickQuantitiesKey, sidebarShortcutsKey, useBooleanPreference } from "./GeneralPreferences";

type Preference = ReturnType<typeof useBooleanPreference>;

function PreferenceCheckbox({ label, description, preference }: {
  label: string; description?: string; preference: Preference;
}) {
  const id = useId();
  return <div className="ct-general-preference">
    <label>
      <input type="checkbox" checked={preference.enabled === true} disabled={preference.enabled === null}
        aria-disabled={preference.saving || undefined} aria-describedby={description ? id : undefined}
        onChange={event => {
          if (!preference.saving) void preference.save(event.currentTarget.checked);
        }} />
      {label}
    </label>
    {description && <p id={id}>{description}</p>}
    {preference.error && <p role="alert">{preference.error}</p>}
  </div>;
}

function SidebarPreference() {
  const sidebar = useBooleanPreference(sidebarShortcutsKey, false);
  return <PreferenceCheckbox preference={sidebar} label="Mostrar herramientas en la barra izquierda" />;
}

function BrokerSettings() {
  const { rates, ready, error } = useBrokerFees();
  const [draft, setDraft] = useState<Partial<Record<keyof typeof rates, string>>>({});
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const parsed = parseBrokerFees({ ...rates, ...draft });
  async function save() {
    if (!parsed || saving || !ready) return;
    setSaving(true);
    try {
      await chrome.storage.local.set({ [feeKey()]: parsed });
      setDraft({});
      setMessage("Comisiones guardadas.");
    } catch {
      setMessage("No se pudo guardar. Volvé a intentar.");
    } finally { setSaving(false); }
  }
  return <section className="ct-general-fees" aria-label="Comisiones por broker">
    <strong>Comisión ALyC por lado · {location.hostname}</strong>
    <div>{feeGroups.map(group => <label key={group}>{categories[group]}
      <input inputMode="decimal" maxLength={12} disabled={!ready || saving}
        value={draft[group] ?? String(rates[group]).replace(".", ",")}
        onChange={event => { setDraft({ ...draft, [group]: event.target.value }); setMessage(""); }} />%
    </label>)}
    <button type="button" disabled={!ready || saving || !parsed || !Object.keys(draft).length}
      onClick={() => void save()}>Guardar comisiones</button></div>
    <small>Ingresá la comisión con impuestos incluidos. Los derechos de mercado y su IVA se calculan aparte. Se guarda en este perfil para este broker.</small>
    {!parsed ? <span role="alert">Ingresá porcentajes desde 0 y menores que 100.</span> :
      (error || message) && <span role="status">{message || error}</span>}
  </section>;
}

export default function GeneralSettings({ sidebar, children }: { sidebar?: Preference; children: ReactNode }) {
  const quickQuantities = useBooleanPreference(quickQuantitiesKey, true);
  const projection = useBooleanPreference(positionProjectionKey, true);
  return <div className="ct-general-settings">
    {sidebar ? <PreferenceCheckbox preference={sidebar} label="Mostrar herramientas en la barra izquierda" /> : <SidebarPreference />}
    <PreferenceCheckbox preference={quickQuantities} label="Habilitar cantidades rápidas"
      description="Controla los botones y Autocompletar en todos los instrumentos del ticket." />
    <PreferenceCheckbox preference={projection} label="Mostrar proyección de tenencia"
      description="Muestra los saldos estimados de compra y venta en el ticket, junto a la tenencia actual." />
    <BrokerSettings />
    {children}
  </div>;
}
