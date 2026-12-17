import { useEffect, useMemo, useRef, useState } from "react";
import { MarketReader } from "../optionsSimulator/market";
import { alertPairKey, MonitorAlertSignals, type AlertPair, type RatioAlert } from "./monitorAlertSignals";

const defaults = { enabled: false, popups: true };
type Preferences = typeof defaults;
const preferences = (value: unknown): Preferences => {
  const stored = value as Partial<Preferences> | null;
  return { enabled: stored?.enabled === true, popups: stored?.popups !== false };
};

export function useMonitorAlertPreferences(scope?: string) {
  const key = scope && `RatioMonitorAlertsV1:${scope}`;
  const [stored, setStored] = useState<{ key: string; value?: Preferences; error?: string }>();
  const [saving, setSaving] = useState<string>();
  const current = useRef({ key, saving }); current.current = { key, saving };
  useEffect(() => {
    if (!key) return;
    let closed = false, changed = false;
    const publish = (value: unknown) => { if (!closed) setStored({ key, value: preferences(value) }); };
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && key in changes) { changed = true; publish(changes[key].newValue); }
    };
    chrome.storage.onChanged.addListener(listener);
    void chrome.storage.local.get(key).then(values => { if (!changed) publish(values[key]); }).catch(() => {
      if (!closed && !changed) setStored({ key, error: "No se pudo leer la configuración de alertas." });
    });
    return () => { closed = true; chrome.storage.onChanged.removeListener(listener); };
  }, [key]);

  const state = stored?.key === key ? stored : undefined;
  async function change(name: keyof Preferences, value: boolean) {
    if (!key || !state?.value || current.current.saving === key) return;
    const before = state.value;
    current.current.saving = key;
    setSaving(key);
    setStored({ key, value: { ...before, [name]: value } });
    const save = async () => {
      const updated = { ...preferences((await chrome.storage.local.get(key))[key]), [name]: value };
      if (current.current.key !== key) return;
      await chrome.storage.local.set({ [key]: updated });
      if (current.current.key === key) setStored({ key, value: updated });
    };
    try { if (navigator.locks) await navigator.locks.request(key, save); else await save(); }
    catch {
      let restored = before;
      try { restored = preferences((await chrome.storage.local.get(key))[key]); } catch { /* Keep the last confirmed settings. */ }
      if (current.current.key === key) setStored({ key, value: restored, error: "No se pudo guardar la configuración de alertas." });
    } finally {
      if (current.current.saving === key) current.current.saving = undefined;
      setSaving(previous => previous === key ? undefined : previous);
    }
  }
  return { ...(state?.value ?? defaults), disabled: !state?.value || saving === key, error: state?.error, change };
}

interface WatchState {
  contextId: string;
  key: string;
  markers: Map<string, RatioAlert>;
  calibrated: number;
  pending: readonly RatioAlert[];
  issue?: string;
}
const empty = new Map<string, RatioAlert>();
const noNotices: readonly RatioAlert[] = [];
const noticeLifetime = 90_000;
const markerLifetime = 5 * 60_000;
type AlertEvent = { contextId?: string; kind?: string; at?: number; quotes?: Parameters<MonitorAlertSignals["update"]>[1] };

export function useMonitorAlerts(contextId: string | undefined, pairs: readonly AlertPair[], popups: boolean,
  refreshContext: (contextId: string, signal: AbortSignal) => Promise<boolean>) {
  const selection = useMemo(() => JSON.stringify([...pairs].sort((a, b) => a.id.localeCompare(b.id))), [pairs]);
  const key = contextId && `${contextId}:${selection}`;
  const showNotice = useRef(popups); showNotice.current = popups;
  const session = useRef<{ contextId: string; signals: MonitorAlertSignals } | undefined>(undefined);
  const [state, setState] = useState<WatchState>();
  useEffect(() => {
    if (!contextId || !key || selection === "[]") { session.current = undefined; setState(undefined); return; }
    const configured: AlertPair[] = JSON.parse(selection);
    const ids = [...new Set(configured.flatMap(pair => pair.c ? [pair.a, pair.b, pair.c] : [pair.a, pair.b]))];
    const references = [...new Set(configured.flatMap(pair => pair.c ? [pair.c] : []))];
    const pairKeys = new Set(configured.map(alertPairKey));
    let signals = session.current?.contextId === contextId ? session.current.signals : new MonitorAlertSignals([]);
    signals.configure(configured);
    session.current = { contextId, signals };
    const initial = { contextId, key, calibrated: signals.calibrated, markers: empty, pending: noNotices };
    setState(previous => previous?.contextId === contextId ? {
      ...initial, markers: new Map([...previous.markers].filter(([, alert]) => pairKeys.has(alert.pairKey))),
      pending: previous.pending.filter(alert => pairKeys.has(alert.pairKey)),
    } : initial);
    const controller = new AbortController(), { signal } = controller;
    let reader: MarketReader | undefined, timer: ReturnType<typeof setTimeout>;
    const connect = () => {
      if (signal.aborted) return;
      let calibratedCount = signals.calibrated;
      const client = new MarketReader("ratio-operations-reader.js");
      reader = client;
      const retry = (issue: string) => {
        if (signal.aborted || reader !== client) return;
        reader = undefined;
        client.dispose();
        signals = new MonitorAlertSignals(configured);
        session.current = { contextId, signals };
        setState({ contextId, key, calibrated: 0, markers: empty, pending: noNotices, issue });
        timer = setTimeout(() => {
          void refreshContext(contextId, signal).then(changed => { if (!changed) connect(); }, connect);
        }, 5000);
      };
      client.onRatioAlertEvent = (payload: unknown) => {
        const event = payload as AlertEvent | null;
        if (signal.aborted || reader !== client || event?.contextId !== contextId) return;
        if (event.kind === "ratioAlertEnded") { retry("Esperando una conexión de mercado para las alertas."); return; }
        if (typeof event.at !== "number" || !event.quotes || Math.abs(Date.now() - event.at) > 5000) return;
        const update = signals.update(event.at, event.quotes);
        if (update.calibrated === undefined) return;
        const calibrated = update.calibrated;
        if (!update.changedDay && !update.alerts.length && calibrated === calibratedCount) return;
        calibratedCount = calibrated;
        setState(previous => {
          if (previous?.key !== key) return previous;
          const markers = update.changedDay || update.alerts.length ? new Map(update.changedDay ? undefined : previous.markers) : previous.markers;
          for (const alert of update.alerts) markers.set(alert.pairId, alert);
          let pending = showNotice.current && !update.changedDay ? previous.pending : noNotices;
          if (showNotice.current && update.alerts.length) {
            const byPair = new Map(pending.map(alert => [alert.pairId, alert]));
            for (const alert of update.alerts) byPair.set(alert.pairId, alert);
            pending = [...byPair.values()];
          }
          return { contextId, key, markers, calibrated, pending };
        });
      };
      void client.call("ratioWatchAlerts", { contextId, ids, references }).then(() => {
        if (!signal.aborted && reader === client) setState(previous => previous?.key === key && previous.issue ? { ...previous, issue: undefined } : previous);
      }).catch(error => retry(error instanceof Error ? error.message : "Puntas de Matriz no disponibles."));
    };
    connect();
    return () => { controller.abort(); clearTimeout(timer); reader?.dispose(); };
  }, [contextId, key, selection, refreshContext]);

  const dismiss = (pairId: string) => setState(previous => previous?.pending.length
    ? { ...previous, pending: previous.pending.filter(alert => alert.pairId !== pairId) } : previous);
  useEffect(() => {
    if (!popups) setState(previous => previous?.pending.length ? { ...previous, pending: noNotices } : previous);
  }, [popups]);
  const display = state?.key === key ? state : undefined;
  const markers = display?.markers ?? empty;
  const notices = popups ? display?.pending ?? noNotices : noNotices;
  useEffect(() => {
    if (!key || (!markers.size && !notices.length)) return;
    let nextExpiry = Infinity;
    for (const alert of markers.values()) nextExpiry = Math.min(nextExpiry, alert.at + markerLifetime);
    for (const alert of notices) nextExpiry = Math.min(nextExpiry, alert.at + noticeLifetime);
    let timer: ReturnType<typeof setTimeout>;
    function expire() {
      clearTimeout(timer);
      const now = Date.now();
      if (now < nextExpiry) {
        timer = setTimeout(expire, nextExpiry - now);
        return;
      }
      setState(previous => {
        if (!previous || previous.key !== key) return previous;
        return {
          ...previous,
          markers: new Map([...previous.markers].filter(([, alert]) => alert.at + markerLifetime > now)),
          pending: previous.pending.filter(alert => alert.at + noticeLifetime > now),
        };
      });
    }
    expire();
    document.addEventListener("visibilitychange", expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", expire);
    };
  }, [key, markers, notices]);
  return { markers, notice: notices[0], noticeCount: notices.length, calibrated: display?.calibrated ?? 0, issue: display?.issue, dismiss };
}
