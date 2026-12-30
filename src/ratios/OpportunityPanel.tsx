import { memo, useCallback, useEffect, useState } from "react";
import { capitals, defaults, supportsScanner, type Settings, type Opportunity } from "./opportunities";
import { pairRatioLabel, type TradingPair } from "./trading";
import { pairLabel } from "./model";
import type { GridSort } from "./RatioGrid";
import type { MonitorBandPreferences } from "./dailyRatioHistory";

const whole = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 0 });
const percent = new Intl.NumberFormat("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n: number) => percent.format(n) + "%";
const dollars = (n: number) => (n > 0 ? "+" : "") + whole.format(n);
const moneySort: GridSort = { column: "usd", direction: "desc" };
type Change = (patch: Partial<Settings>) => void;

function readCaps(raw: unknown) {
  return Object.fromEntries(Object.entries(raw ?? {}).filter((entry): entry is [string, number] =>
    typeof entry[1] === "number" && capitals.includes(entry[1])));
}

export function useScanner(scope?: string) {
  const allowed = supportsScanner(location.origin);
  const key = allowed && scope ? "RatioCapitalV1:" + scope : undefined;
  const [state, setState] = useState<{ key: string; options: Settings; sort?: GridSort; error?: string }>();
  useEffect(() => {
    if (!key) return;
    let active = true, changed = false;
    const publish = (raw: unknown) => {
      const caps = readCaps(raw);
      setState(prev => prev?.key === key ? { ...prev, options: { ...prev.options, caps } } :
        { key, options: { ...defaults, caps }, sort: moneySort });
    };
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
      if (area === "local" && key in changes) {
        changed = true;
        publish(changes[key].newValue);
      }
    };
    chrome.storage.onChanged.addListener(listener);
    void chrome.storage.local.get(key).then(values => {
      if (active && !changed) publish(values[key]);
    }).catch(() => {
      if (active && !changed) setState({ key, options: defaults, sort: moneySort, error: "No se pudo leer el capital por par." });
    });
    return () => { active = false; chrome.storage.onChanged.removeListener(listener); };
  }, [key]);
  const current = state?.key === key ? state : undefined;
  const options = current?.options ?? defaults;
  const change: Change = useCallback(patch => {
    if (!key) return;
    const update = patch.caps;
    setState(prev => prev?.key === key ? { ...prev, options: { ...prev.options, ...patch,
      caps: update ? { ...prev.options.caps, ...update } : prev.options.caps } } : prev);
    if (!update) return;
    const save = async () => {
      const saved = await chrome.storage.local.get(key);
      await chrome.storage.local.set({ [key]: { ...readCaps(saved[key]), ...update } });
    };
    void (navigator.locks ? navigator.locks.request(key, save) : save()).catch(() =>
      setState(prev => prev?.key === key ? { ...prev, error: "Capital sin guardar. Se usa solo en esta sesión." } : prev));
  }, [key]);
  const order = (sort?: GridSort) => setState(prev => prev && prev.key === key ? { ...prev, sort } : prev);
  return { allowed, ready: !!current, options, change, order, sort: current?.sort, error: current?.error };
}

export function ScanControls({ value, change, count, autoFx, signal, period, pending }: {
  value: Settings; change: Change; count: number; pending: boolean; autoFx?: number; signal: MonitorBandPreferences; period: (n: 1 | 3) => void;
}) {
  return <div className="ro-scan-controls">
    <label>{signal.mode === "static" ? "Estáticas" : "Móviles"}<select aria-label="Período de señal" disabled={pending} value={signal.months} onChange={e => period(e.target.value === "1" ? 1 : 3)}>
      <option value="1">1 mes</option><option value="3">3 meses</option></select></label>
    <label>Objetivo<select value={value.band ? "band" : "mean"} onChange={e => change({ band: e.target.value === "band" })}>
      <option value="mean">Media</option><option value="band">Banda ±1σ</option></select></label>
    <label>Neto mín.<select value={value.floor} onChange={e => change({ floor: +e.target.value })}>
      {[0, .5, 1, 2].map(n => <option key={n} value={n}>{pct(n)}</option>)}</select></label>
    <label>USD mín.<select value={value.min} onChange={e => change({ min: +e.target.value })}>
      {[0, 500, 1000, 2500, 5000].map(n => <option key={n} value={n}>{whole.format(n)}</option>)}</select></label>
    <label>ARS/USD<input type="number" step="any" min="0" placeholder={autoFx ? percent.format(autoFx) : "Ingresar"} title="Vacío usa el MEP AL30 del Monitor si está disponible" value={value.fx} onChange={e => change({ fx: e.target.value })}/></label>
    <label>Extra %<input type="number" step="any" min="0" max="100" title="Costo adicional total estimado sobre una pata, incluyendo préstamo y salida" value={value.extra} onChange={e => change({ extra: e.target.value })}/></label>
    <label><input type="checkbox" checked={value.only} onChange={e => change({ only: e.target.checked })}/>Solo cumplen ({count})</label>
  </div>;
}

function Sides({ p, direction }: { p: TradingPair; direction: number }) {
  return <><b className="ro-up">C {(direction > 0 ? p.a : p.b).symbol}</b><br/><b className="ro-down">V {(direction > 0 ? p.b : p.a).symbol}</b></>;
}
const capitalOptions = capitals.map(n => <option key={n} value={n}>{whole.format(n)}</option>);
function Capital({ p, result, change }: Props) {
  return <select aria-label={"USD por pata de " + pairLabel(p)} value={result.capital}
    onChange={e => change({ caps: { [result.key]: +e.target.value } })}>
    {capitalOptions}</select>;
}
type Props = { p: TradingPair; result: Opportunity; settings: Settings; change: Change };
export const ScanCells = memo(function ScanCells(props: Props) {
  const { p, result: { trade: t, pass, status }, settings } = props;
  return <>
    <td className="ro-sides">{t ? <Sides p={p} direction={t.direction}/> : "—"}</td>
    <td><Capital {...props}/></td>
    <td>{t ? pairRatioLabel(t.entry, p.a, p.b) : "—"}</td>
    <td>{t ? <>{pairRatioLabel(t.goal, p.a, p.b)}<small>{settings.band ? (t.direction > 0 ? "−1σ" : "+1σ") : "Media"}</small></> : "—"}</td>
    <td className="ro-scan-net">{t ? <><b className={pass ? "ro-up" : t.usd < 0 ? "ro-down" : ""}>{dollars(t.usd)}</b><small>{pct(t.net)}</small></> : "—"}</td>
    <td className={pass ? "ro-up" : t ? "" : "ro-blocked"}>{pass ? "✓ " : ""}{status}</td>
  </>;
});

export function ScanDetail(props: Props & { signal: MonitorBandPreferences; begin: () => void; available: boolean }) {
  const { p, result: { trade: t, status }, signal, settings } = props;
  return <section className="ro-scan-detail" aria-label="Detalle de oportunidad">
    <div><strong>{pairLabel(p)} · {status}</strong><label>USD por pata <Capital {...props}/></label></div>
    {t && <><div><span><Sides p={p} direction={t.direction}/></span>
      <span>Entrada<b>{pairRatioLabel(t.entry, p.a, p.b)}</b></span>
      <span>Objetivo<b>{pairRatioLabel(t.goal, p.a, p.b)}</b></span>
      <span>Bruto<b>{pct(t.gross)}</b></span><span>Costos<b>{pct(t.cost)}</b></span>
      <span>Neto<b>{pct(t.net)}</b></span><span>USD<b>{dollars(t.usd)}</b></span></div>
      <div><span>{settings.band ? "Banda ±1σ" : "Media"} · {signal.mode === "static" ? "Estáticas" : "Móviles"} · {signal.months === 1 ? "1 mes" : "3 meses"} · Desfase {Math.ceil(t.lag)} s</span>
      <button type="button" disabled={!props.available} onClick={props.begin}>Abrir operación</button></div></>}
  </section>;
}
