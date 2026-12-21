import { useEffect, useRef, useState } from "react";
import { isMatrizHost } from "./matrizHost";
import ToolbarIcon from "./ToolbarIcon";

type CopyDirection = "save" | "restore";
type ApplyCopy = () => Promise<void | string>;

export default function ChromeSyncControls() {
  const inMatriz = isMatrizHost(location.hostname);
  return <section className="ct-general-sync" aria-label="Copias en Chrome">
    <h2>Copias en Chrome</h2>
    <p>Para usar una copia en otro equipo, usá la misma cuenta de Google con Chrome Sync y el mismo ID de ChuchoTriz.</p>
    <SyncSnapshotControls label="Copia de preferencias en Chrome" item="las preferencias"
      prepare={direction => async () => {
        const { backupPreferences, restorePreferences } = await import("./preferencesSync");
        await (direction === "save" ? backupPreferences() : restorePreferences());
      }} />
    <SyncSnapshotControls label="Copia de pares del Monitor en Chrome" item="la lista del Monitor"
      description={inMatriz ? "Incluye los pares, el orden y los grupos de la cuenta activa en este sitio de Matriz."
        : "Abrí General dentro de Matriz para acceder a la copia del Monitor de la cuenta activa."}
      disabled={!inMatriz}
      prepare={async (direction, signal) => (await import("./ratios/monitorSync")).prepareRatioSync("monitor", direction, signal)} />
    <SyncSnapshotControls label="Copia de operaciones abiertas de Ratios en Chrome" item="las operaciones abiertas"
      description={inMatriz ? "Incluye las operaciones abiertas y sus cierres parciales de la cuenta activa en este sitio de Matriz."
        : "Abrí General dentro de Matriz para acceder a la copia de operaciones de la cuenta activa."}
      restorePrompt="Vas a agregar las operaciones de la copia que falten en este equipo. Se conserva la versión local de las que ya están registradas."
      disabled={!inMatriz}
      prepare={async (direction, signal) => (await import("./ratios/monitorSync")).prepareRatioSync("ratio-operations", direction, signal)} />
  </section>;
}

function SyncSnapshotControls({ label, item, description, restorePrompt, prepare, disabled = false }: {
  label: string; item: string; description?: string;
  restorePrompt?: string;
  prepare: (direction: CopyDirection, signal: AbortSignal) => ApplyCopy | Promise<ApplyCopy>;
  disabled?: boolean;
}) {
  const [confirm, setConfirm] = useState<{ direction: CopyDirection; apply: ApplyCopy }>();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; error?: true }>();
  const running = useRef(false);
  const operation = useRef<AbortController | null>(null);
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const confirmation = useRef<HTMLButtonElement>(null);

  useEffect(() => { if (confirm) confirmation.current?.focus(); }, [confirm]);
  useEffect(() => () => operation.current?.abort(), []);

  async function start(direction: CopyDirection) {
    if (disabled || running.current) return;
    running.current = true;
    setBusy(true); setNotice(undefined);
    const controller = new AbortController();
    operation.current = controller;
    try {
      const apply = await prepare(direction, controller.signal);
      if (!controller.signal.aborted) setConfirm({ direction, apply });
    } catch (error) {
      if (!controller.signal.aborted) {
        setNotice({ text: error instanceof Error ? error.message : "No se pudo preparar la copia de Chrome.", error: true });
        summary.current?.focus();
      }
      controller.abort();
      operation.current = null;
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function apply() {
    if (disabled || running.current || !confirm) return;
    running.current = true;
    setBusy(true); setNotice(undefined);
    try {
      const message = await confirm.apply();
      setNotice({ text: message ?? (confirm.direction === "save" ? "Copia guardada en Chrome. Puede tardar en llegar a otros equipos." : "Copia recuperada en este equipo.") });
    } catch (error) {
      setNotice({ text: error instanceof Error ? error.message : "Chrome Sync no pudo completar la acción.", error: true });
    } finally {
      if (details.current?.contains(document.activeElement) || document.activeElement === document.body) summary.current?.focus();
      operation.current?.abort();
      operation.current = null;
      setConfirm(undefined);
      running.current = false;
      setBusy(false);
    }
  }

  return <details ref={details} className="ct-sync-snapshot" onToggle={event => {
    if (!event.currentTarget.open && !(confirm && busy)) {
      operation.current?.abort();
      operation.current = null;
      setConfirm(undefined);
    }
  }}>
    <summary ref={summary}>{label}</summary>
    {description && <p>{description}</p>}
    {confirm && <p>{confirm.direction === "save" ? `Vas a reemplazar la copia de Chrome con ${item} de este equipo.`
      : restorePrompt ?? `Vas a reemplazar ${item} de este equipo con la copia de Chrome.`}</p>}
    <div className="ct-sync-actions">
      {confirm ? <>
        <button ref={confirmation} type="button" disabled={disabled || busy} onClick={event => {
          if (event.isTrusted) void apply();
        }}><ToolbarIcon name="check" size={14} />Confirmar {confirm.direction === "save" ? "guardado" : "recuperación"}</button>
        <button type="button" disabled={busy} onClick={() => {
          operation.current?.abort(); operation.current = null;
          summary.current?.focus(); setConfirm(undefined);
        }}>Cancelar</button>
      </> : <>
        <button type="button" disabled={disabled || busy} onClick={event => { if (event.isTrusted) void start("save"); }}>
          <ToolbarIcon name="cloudUpload" size={14} />Guardar en Chrome
        </button>
        <button type="button" disabled={disabled || busy} onClick={event => { if (event.isTrusted) void start("restore"); }}>
          <ToolbarIcon name="cloudDownload" size={14} />Recuperar de Chrome
        </button>
      </>}
    </div>
    {busy && !confirm && <p role="status">Preparando la copia…</p>}
    {notice && <p role={notice.error ? "alert" : "status"}>{notice.text}</p>}
  </details>;
}
