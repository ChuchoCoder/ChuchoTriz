import { useEffect, useRef, useState } from "react";

export function PreferenceSyncControls() {
  return <SyncSnapshotControls label="Copia de preferencias en Chrome"
    save={async () => (await import("./preferencesSync")).backupPreferences()}
    restore={async () => (await import("./preferencesSync")).restorePreferences()} />;
}

export function SyncSnapshotControls({ label, save, restore, disabled = false }: {
  label: string;
  save: () => Promise<void>;
  restore: () => Promise<void>;
  disabled?: boolean;
}) {
  const [confirm, setConfirm] = useState<"save" | "restore">();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: true }>();
  const running = useRef(false);
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const confirmation = useRef<HTMLButtonElement>(null);

  useEffect(() => { if (confirm) confirmation.current?.focus(); }, [confirm]);

  async function apply() {
    if (disabled || running.current || !confirm) return;
    running.current = true;
    setBusy(true); setNotice(undefined);
    try {
      await (confirm === "save" ? save() : restore());
      setNotice({ text: confirm === "save" ? "Copia guardada en Chrome. Puede tardar en llegar a otros equipos." : "Copia recuperada en este equipo." });
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "Chrome Sync no pudo completar la acción.", error: true });
    } finally {
      if (details.current?.contains(document.activeElement) || document.activeElement === document.body) summary.current?.focus();
      setConfirm(undefined);
      running.current = false;
      setBusy(false);
    }
  }

  return <details ref={details} className="ct-sync-snapshot">
    <summary ref={summary}>{label}</summary>
    <p>En el otro equipo, usá la misma cuenta de Google, Chrome Sync y una instalación con el mismo ID de ChuchoTriz.</p>
    {confirm ? <>
      <p>{confirm === "save" ? "La configuración de este equipo reemplazará la copia de Chrome." : "La copia de Chrome reemplazará esta configuración local."}</p>
      <button ref={confirmation} type="button" disabled={disabled || busy} onClick={event => {
        if (event.isTrusted) void apply();
      }}>Confirmar {confirm === "save" ? "guardado" : "recuperación"}</button>
      <button type="button" disabled={busy} onClick={() => { summary.current?.focus(); setConfirm(undefined); }}>Cancelar</button>
    </> : <>
      <button type="button" disabled={disabled} onClick={event => { if (event.isTrusted) { setNotice(undefined); setConfirm("save"); } }}>Guardar en Chrome</button>
      <button type="button" disabled={disabled} onClick={event => { if (event.isTrusted) { setNotice(undefined); setConfirm("restore"); } }}>Recuperar de Chrome</button>
    </>}
    {notice && <p role={notice.error ? "alert" : "status"}>{notice.text}</p>}
  </details>;
}
