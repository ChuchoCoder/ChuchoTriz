import { useId, type ReactNode } from "react";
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

export default function GeneralSettings({ sidebar, children }: { sidebar?: Preference; children: ReactNode }) {
  const quickQuantities = useBooleanPreference(quickQuantitiesKey, true);
  const projection = useBooleanPreference(positionProjectionKey, true);
  return <div className="ct-general-settings">
    {sidebar ? <PreferenceCheckbox preference={sidebar} label="Mostrar herramientas en la barra izquierda" /> : <SidebarPreference />}
    <PreferenceCheckbox preference={quickQuantities} label="Habilitar cantidades rápidas"
      description="Controla los botones y Autocompletar en todos los instrumentos del ticket." />
    <PreferenceCheckbox preference={projection} label="Mostrar proyección de tenencia"
      description="Muestra los saldos estimados de compra y venta en el ticket, junto a la tenencia actual." />
    {children}
  </div>;
}
