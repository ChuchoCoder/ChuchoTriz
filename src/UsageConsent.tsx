import { useEffect, useId, useRef, useState } from "react";
import { usageConsentKey } from "./UsageEvents";
import { usageEndpoint } from "./usageEndpoint";

const label = "Compartir estadísticas de uso";
const disclosure = "Para mejorar ChuchoTriz, enviamos estadísticas de uso, errores y tiempos de carga a Google Analytics a través de un servidor de ChuchoTriz. Las estadísticas no incluyen datos de tu cuenta ni operaciones.";

export function useUsageConsent() {
  const [decision, setDecision] = useState<boolean | null>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const revision = useRef(0);
  const writing = useRef(false);

  useEffect(() => {
    if (!usageEndpoint) return;
    let disposed = false;
    const beforeRead = revision.current;
    const decode = (value: unknown) => typeof value === "boolean" ? value : null;
    const changed = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area !== "local" || !(usageConsentKey in changes)) return;
      revision.current++;
      setDecision(decode(changes[usageConsentKey].newValue));
      setError("");
    };
    chrome.storage.onChanged.addListener(changed);
    void chrome.storage.local.get(usageConsentKey).then(values => {
      if (!disposed && beforeRead === revision.current) setDecision(decode(values[usageConsentKey]));
    }, () => {
      if (!disposed && beforeRead === revision.current) {
        setDecision(undefined);
        setError("No se pudo leer la preferencia. Volvé a abrir ChuchoTriz.");
      }
    });
    return () => { disposed = true; chrome.storage.onChanged.removeListener(changed); };
  }, []);

  async function save(next: boolean) {
    if (writing.current || decision === undefined) return false;
    writing.current = true;
    setSaving(true);
    setError("");
    const beforeWrite = revision.current;
    try {
      await chrome.storage.local.set({ [usageConsentKey]: next });
      if (beforeWrite === revision.current) setDecision(next);
      return true;
    } catch {
      setError("No se pudo guardar la preferencia. Volvé a intentar.");
      return false;
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  return { decision, saving, error, save };
}

export type UsageConsentState = ReturnType<typeof useUsageConsent>;

export function UsageConsentNotice({ consent, onDismiss }: { consent: UsageConsentState; onDismiss: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(true);
  const id = useId();
  useEffect(() => {
    const element = dialog.current;
    if (!element?.isConnected) return;
    element.showModal();
    return () => { element.close(); };
  }, []);

  return <dialog ref={dialog} className="ct-usage-notice" data-ct-inline-editor aria-labelledby={`${id}-title`}
    aria-describedby={`${id}-description`} onCancel={event => {
      event.preventDefault();
      if (!consent.saving) onDismiss();
    }}>
    <form onSubmit={event => {
      event.preventDefault();
      void consent.save(draft).then(saved => { if (saved) onDismiss(); });
    }}>
      <h2 id={`${id}-title`}>Ayudanos a mejorar ChuchoTriz</h2>
      <p id={`${id}-description`}>{disclosure}</p>
      <label><input type="checkbox" role="switch" autoFocus checked={draft} disabled={consent.saving}
        onChange={event => setDraft(event.currentTarget.checked)} />{label}</label>
      <p>Si la opción está marcada, al pulsar Aceptar autorizás el envío. Podés cambiar tu elección en Configuración → General.</p>
      {consent.error && <p role="alert">{consent.error}</p>}
      <button type="submit" disabled={consent.saving}>Aceptar</button>
    </form>
  </dialog>;
}

export function UsageConsentPreference({ consent, onEnable }: { consent: UsageConsentState; onEnable: () => void }) {
  const id = useId();
  return <div className="ct-general-preference">
    <label><input type="checkbox" role="switch" checked={consent.decision === true}
      disabled={consent.decision === undefined || consent.saving} aria-describedby={id}
      onChange={event => {
        if (event.currentTarget.checked) onEnable();
        else void consent.save(false);
      }} />{label}</label>
    <p id={id}>{disclosure}</p>
    {consent.error && <p role="alert">{consent.error}</p>}
  </div>;
}
