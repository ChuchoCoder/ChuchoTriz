import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { CerHistoryReading, CerHistoryRequest } from "../bcraA3500";
import type { MarketReader } from "../optionsSimulator/market";
import type { DailyHistory } from "../ratios/dailyRatioHistory";
import { pricePerHundred } from "./bonds";
import type { HistoricalSession } from "./calendar";
import { cerFixing, valueCerBond, type CerBond } from "./cerBonds";
import type { Instrument } from "./model";

type CerCloseSeries = DailyHistory[string] & { factor?: number };
type CerCloses = Partial<Record<string, CerCloseSeries>>;
type CerSession = HistoricalSession & { fixing?: string };
const noSessions: CerSession[] = [];
const noRates: CerHistoryReading["rates"] = {};

export function summarizeCerHistory(bond: CerBond, entry: CerCloseSeries | undefined,
  sessions: CerSession[], rates: CerHistoryReading["rates"]) {
  if (!entry) return { samples: 0, issue: "Especie 24 h sin cierres disponibles" };
  const closes = new Map(entry.points.map(close => [close.day, close.value]));
  const totals = { samples: 0, price: 0, tir: 0, duration: 0 };
  let reason: string | undefined;
  for (const { day, settlement, fixing } of sessions) {
    const close = closes.get(day);
    if (close === undefined) continue;
    const price = pricePerHundred({ value: close, factor: entry.factor });
    if (price === undefined) { reason = "Unidad del cierre sin confirmar"; continue; }
    const value = valueCerBond(bond, price, settlement, fixing ? rates[fixing] : undefined);
    if (value.tir === undefined || value.duration === undefined) {
      reason = settlement && !fixing ? "Fecha CER fuera de cobertura del calendario bancario" : value.issue;
      continue;
    }
    totals.samples++;
    totals.price += price;
    totals.tir += value.tir;
    totals.duration += value.duration;
  }
  const { samples } = totals;
  if (!samples) return { samples, issue: entry.issue ?? reason ?? "Sin cierres operados para el período" };
  return { samples, price: totals.price / samples, tir: totals.tir / samples, duration: totals.duration / samples,
    issue: entry.issue ?? reason };
}

export function useCerHistory(reader: RefObject<MarketReader | null>, contextId: string | undefined, catalog: Instrument[] | undefined,
  period: { from: string; end: string; sessions: HistoricalSession[] } | undefined, cerVersion: number) {
  const [refresh, setRefresh] = useState<{ key: string; version: number }>();
  const [closes, setCloses] = useState<{ key: string; series?: CerCloses; issue?: string }>();
  const [indices, setIndices] = useState<{ key: string; result: CerHistoryReading }>();
  const applied = useRef(0);
  const from = period?.from, to = period?.end;
  const sessions = useMemo(() => period?.sessions.map(session => ({
    ...session, fixing: session.settlement && cerFixing(session.settlement),
  })) ?? noSessions, [period]);
  const catalogKey = useMemo(() => catalog?.length ? JSON.stringify(catalog) : undefined, [catalog]);
  const requestKey = contextId && from && to && catalogKey ? JSON.stringify([contextId, from, to, catalogKey]) : undefined;
  const refreshVersion = refresh && refresh.key === requestKey ? refresh.version : 0;
  const key = requestKey && JSON.stringify([requestKey, refreshVersion]);

  useEffect(() => {
    const client = reader.current;
    if (!client || !key || !contextId || !from || !to || !catalogKey) return;
    const controller = new AbortController();
    const force = refreshVersion > applied.current;
    const bounds = { contextId, from: Date.parse(from), to: Date.parse(to), refresh: force };
    const tickers = (JSON.parse(catalogKey) as Instrument[]).map(item => item.ticker);
    void (async () => {
      const series: CerCloses = {};
      let issue: string | undefined;
      for (let start = 0; start < tickers.length; start += 4) {
        try {
          const batch = await client.call<CerCloses>("cerCurveHistory", { ...bounds, tickers: tickers.slice(start, start + 4) },
            { signal: controller.signal, canDispatch: () => !document.hidden });
          Object.assign(series, batch);
        } catch (error) {
          issue ??= error instanceof Error ? error.message : "No se pudieron cargar todos los cierres CER.";
        }
        if (controller.signal.aborted) return;
      }
      setCloses({ key, series, issue });
      if (force) applied.current = refreshVersion;
    })();
    return () => controller.abort();
  }, [reader, key, contextId, from, to, catalogKey, refreshVersion]);

  const series = key && closes?.key === key ? closes.series : undefined;
  const datesKey = useMemo(() => {
    if (!series) return "";
    const days = new Set(Object.values(series).flatMap(entry => entry?.points.map(({ day }) => day) ?? []));
    const dates = sessions.flatMap(({ day, fixing }) => fixing && days.has(day) ? [fixing] : []);
    return [...new Set(dates)].join(",");
  }, [series, sessions]);
  const indexKey = key && datesKey ? JSON.stringify([key, datesKey, cerVersion]) : undefined;
  useEffect(() => {
    if (!indexKey) return;
    let active = true;
    void chrome.runtime.sendMessage<CerHistoryRequest, CerHistoryReading | "unavailable">({
      type: "cer:history", dates: datesKey.split(","), retry: refreshVersion > 0 || cerVersion > 0,
    }).then(
      result => {
        if (active) setIndices({ key: indexKey, result: result && typeof result === "object" ? result : { rates: noRates, issue: "unavailable" } });
      },
      () => { if (active) setIndices({ key: indexKey, result: { rates: noRates, issue: "unavailable" } }); },
    );
    return () => { active = false; };
  }, [indexKey, datesKey, refreshVersion, cerVersion]);
  const cer = indexKey && indices?.key === indexKey ? indices.result : undefined;
  return { sessions, series, rates: cer?.rates ?? noRates, indexIssue: cer?.issue,
    issue: key && closes?.key === key ? closes.issue : undefined,
    loadingCloses: !!key && closes?.key !== key,
    loadingIndices: !!indexKey && !cer,
    refresh: requestKey ? () => setRefresh(old => ({ key: requestKey, version: (old?.version ?? 0) + 1 })) : undefined };
}
