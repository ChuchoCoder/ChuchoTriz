import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { MarketReader } from "./optionsSimulator/market";
import { observePageStructure } from "./pageStructure";
import type { IntradayMark, IntradayReport } from "./intradayTradePnl";
import { openPnl, ppcPosition, type Position } from "./ppcPosition";

const numbers = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 8 });
const amounts = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const color = (n?: number) => n && n > 0 ? "ct-profit" : n && n < 0 ? "ct-loss" : "";
const light = () => !!document.querySelector('html[data-theme="dma_day"], body[data-theme="dma_day"]');
type Status = { ready: boolean; canPrepare?: boolean; warning?: string };
type Check = { marks: IntradayMark[]; connected: boolean; changed: boolean };
type View = { position?: Position; mark?: IntradayMark; message?: string; warning?: string; error?: boolean };
const waiting = { message: "Consultando Matriz…" };

function PositionSummary({ position: p, mark, message, error, warning }: View) {
  const pnl = p && openPnl(p, mark);
  const result = (n: number) => <b className={color(n)}>{amounts.format(n)} {p?.currency}</b>;
  return <>
    {message && <span role={error ? "alert" : "status"}>{message}</span>}
    {p && <>
      {p.qty ? <>
        <strong className={color(p.qty)}>{p.qty > 0 ? "↑ Long" : "↓ Short"} · {numbers.format(Math.abs(p.qty))} VN</strong>
        <span className="ct-ppc-price" title={numbers.format(p.ppc)}>PPC <b>{p.ppcLabel}</b></span>
        <span>Último <b>{pnl === undefined ? "—" : numbers.format(mark!.last)}</b></span>
        <span>P&amp;L abierto {pnl === undefined ? "Sin cotización" : result(pnl)}
          {pnl !== undefined && p.basis > 0 && <b className={color(pnl)}> ({amounts.format(100 * pnl / p.basis)} %)</b>}</span>
      </> : <span>Sin posición abierta</span>}
      <span>P&amp;L cerrado {result(p.realized)}</span>
    </>}
    {warning && <small role="status">{warning}</small>}
  </>;
}

type Mode = "auto" | "manual" | "off";
function Bar({ id, path, host, mode, setMode, viewClaimed }: {
  id: string; path: string; host: HTMLElement; mode: Mode; setMode: (mode: Mode) => void;
  viewClaimed: RefObject<boolean>;
}) {
  const enabled = mode !== "off";
  const [revision, setRevision] = useState(0);
  const [view, setView] = useState<View>(waiting);
  useEffect(() => {
    if (!enabled) return;
    let stop: (() => void) | undefined;
    const start = () => {
      stop?.();
      setView(waiting);
      if (document.hidden || location.pathname !== path || !host.isConnected) return;
      let executions: MarketReader | undefined;
      let chart: MarketReader | undefined;
      let done = false, timer: ReturnType<typeof setTimeout>, report: IntradayReport | undefined;
      let position: Position | undefined, refreshed = 0, theme: boolean | undefined, latest: IntradayMark | undefined;
      let nextRead = 0, reconnecting = false;
      const startupDeadline = Date.now() + 30000;
      const valid = () => !done && !document.hidden && host.isConnected && location.pathname === path;
      const invalidate = (message: string) => {
        chart?.dispose();
        chart = undefined;
        position = undefined;
        latest = undefined;
        theme = undefined;
        setView({ message });
      };
      stop = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        chart?.dispose();
        executions?.dispose();
      };
      const schedule = (delay = 2000) => { timer = setTimeout(() => void tick(), delay); };
      const tick = async () => {
        if (!valid()) return;
        try {
          // On initial navigation Matriz may still be restoring a different symbol.
          const startup = mode === "auto" && !report;
          if (startup) {
            if (Date.now() >= startupDeadline) throw Error("Matriz aún no está lista. Actualizá las ejecuciones para volver a intentar.");
            chart ??= new MarketReader("ppc-chart-reader.js", viewClaimed.current ? undefined : { initialPnlChart: id });
            let binding = await chart.call<Status>("ppcChart", { id });
            if (!valid()) return;
            if (binding.canPrepare && !viewClaimed.current) {
              // Claim before the first mutation. A refresh or visibility change can dispose
              // this reader while TradingView is still creating volume or fitting the chart.
              viewClaimed.current = true;
              binding = await chart.call<Status>("ppcChart", { id, prepare: true });
              if (!valid()) return;
            }
            if (!binding.ready) {
              setView({ message: "Esperando el gráfico del instrumento…" });
              schedule(1000);
              return;
            }
          }
          executions ??= new MarketReader("options-executions-reader.js");
          const refresh = !report || (!reconnecting && Date.now() >= nextRead);
          if (!report || refresh) {
            // A slow backup read must not extend the lifetime of a previously verified position.
            if (chart) timer = setTimeout(() => { if (valid()) invalidate(waiting.message); }, 1500);
            const next = await executions.call<IntradayReport | { initializing: true }>("intradayExecutions", { chartId: id, startup });
            clearTimeout(timer);
            if (!valid()) return;
            if ("initializing" in next) {
              setView({ message: "Esperando la cuenta de Matriz…" });
              schedule(1000);
              return;
            }
            if (report && (report.contextId !== next.contextId || report.day !== next.day)) {
              throw Error("Cambió la cuenta o la rueda. Volvé a cargar las ejecuciones.");
            }
            report = next;
            position = ppcPosition(report, id);
            latest = undefined;
            refreshed = Date.now();
            nextRead = refreshed + 60000;
          }
          const { contextId, day } = report;
          const check = await executions.call<Check>("verifyExecutionContext", {
            chartId: id, contextId, day, markIds: position?.qty ? [id] : [],
          });
          if (!valid()) return;
          if (!check.connected) {
            if (!reconnecting) invalidate("Matriz sin conexión. Esperando reconexión…");
            reconnecting = true;
            schedule();
            return;
          }
          if (check.changed || reconnecting) {
            // Do not mark the old quantity with a new price after a possible close or reversal.
            invalidate(waiting.message);
            reconnecting = false;
            nextRead = refreshed + 5000;
            schedule(Math.max(0, nextRead - Date.now()));
            return;
          }
          const current = check.marks.find(m => m.id === id);
          if (!current || !latest || current.lastAt >= latest.lastAt) latest = current;
          const dayTheme = light();
          const update = refresh || theme !== dayTheme ? {
            ppc: position?.ppc ?? 0, ppcLabel: position?.ppcLabel, fills: position?.fills ?? [],
            light: dayTheme, leftLabel: mode === "auto",
          } : undefined;
          theme = dayTheme;
          chart ??= new MarketReader("ppc-chart-reader.js");
          const status = await chart.call<Status>("ppcChart", { id, update });
          if (!valid()) return;
          const next = !status.ready ? { message: "Esperando el gráfico del instrumento…" } :
            !position ? { message: "Sin ejecuciones de hoy para este instrumento" } :
            { position, mark: latest, warning: status.warning };
          setView(old => old.position === next.position && old.message === next.message &&
            old.warning === next.warning && old.mark?.last === next.mark?.last ? old : next);
          schedule();
        } catch (error) {
          if (!valid()) return;
          stop?.();
          setView({ error: true, message: error instanceof Error ? error.message : "No se pudo consultar Matriz." });
        }
      };
      void tick();
    };
    start();
    document.addEventListener("visibilitychange", start);
    return () => { document.removeEventListener("visibilitychange", start); stop?.(); };
  }, [enabled, mode, revision, id, path, host, viewClaimed]);

  return <div className="ct-ppc" role="region" aria-label="Posición intradiaria">
    <button type="button" aria-pressed={enabled} onClick={() => { setView(waiting); setMode(enabled ? "off" : "manual"); }}
      title="Mostrar u ocultar las ejecuciones de hoy. PPC móvil desde cero, resultados brutos sin costos.">
      {enabled ? "▾" : "▸"} P&amp;L del día</button>
    {enabled && <>
      <PositionSummary {...view} />
      <button type="button" className="ct-ppc-refresh" title="Actualizar ejecuciones desde Matriz" aria-label="Actualizar ejecuciones desde Matriz"
        onClick={() => setRevision(r => r + 1)}>↻</button>
    </>}
  </div>;
}

function panel() {
  return document.getElementById("tv_chart_container")?.closest<HTMLElement>(".SecurityPanel-TradingView") ?? null;
}

export default function PpcChart({ path }: { path: string }) {
  const [host, setHost] = useState(panel);
  const [mode, setMode] = useState<Mode>();
  const request = useRef<Promise<boolean> | null>(null);
  const viewClaimed = useRef(false);
  useEffect(() => {
    if (!globalThis.chrome?.runtime?.sendMessage) return;
    let current = true;
    request.current ??= chrome.runtime.sendMessage({ type: "pnl:consume-chart", path }).catch(() => false);
    void request.current.then(approved => {
      if (current && approved === true && location.pathname === path) setMode(previous => previous ?? "auto");
    });
    return () => { current = false; };
  }, [path]);
  useEffect(() => {
    const update = () => { if (!host?.isConnected || !host.querySelector("#tv_chart_container")) setHost(panel()); };
    update();
    return observePageStructure(update);
  }, [host]);
  let id;
  try { id = decodeURIComponent(path.split("/")[2]); } catch { return null; }
  if (!host || !id || id.length > 160 || /[\u0000-\u001f\u007f]/.test(id)) return null;
  return createPortal(<Bar id={id} host={host} path={path} mode={mode ?? "off"} setMode={setMode} viewClaimed={viewClaimed} />, host);
}
