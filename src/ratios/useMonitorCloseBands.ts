import { useEffect, useMemo, useRef, useState } from "react";
import { dailyRatioPoints, dayMilliseconds, monitorCloseBand, type CloseBand, type DailyClose, type DailyHistory, type DailyRange, type HistoryPair, type ReadDailyHistory } from "./dailyRatioHistory";
import { spotId, type OfficialDollar } from "./officialDollar";

interface MonitorPair extends HistoryPair { id: string }
interface Snapshot { key: string; from: number; history: DailyHistory; readAt: Map<string, number> }
export interface MonitorCloseSample { day: number; band?: CloseBand; oldestReadAt: number; hasPreviousClose: boolean }
// Missing key = still reading. An explicit undefined lets the chart fall back
// to independent history if the first read cannot produce a band.
type PairBands = Map<string, MonitorCloseSample | undefined>;
interface MonitorBands { key: string; from: number; to: number; selection: MonitorPair[]; bands: PairBands }

const noBands: PairBands = new Map();
const recentCacheMs = 5 * 60_000;
const retryDelayMs = 31_000; // The reader caches empty results and failures for 30 seconds.
const recentLookback = 90 * dayMilliseconds; // Prefix returned by ratioDailyHistory for a recent request.
const pairIds = ({ a, b, c }: HistoryPair) => c === undefined ? [a, b] : [a, b, c];
const hasSeries = (history: DailyHistory, id: string) => Object.hasOwn(history, id);

export function useMonitorCloseBands(contextId: string | undefined, today: number, { from, to }: DailyRange, pairs: MonitorPair[], read: ReadDailyHistory,
  official?: OfficialDollar, spotQuote?: DailyClose, selectedId?: string, provisionalReadAt?: number) {
  // Live quotes recreate the watch rows. Only changes to the historical formula change this selection.
  const pairKey = JSON.stringify(pairs);
  const selection = useMemo<MonitorPair[]>(() => JSON.parse(pairKey), [pairKey]);
  // A click can reprioritize the next batch without restarting a read in progress.
  const priority = useRef({ id: selectedId, provisionalReadAt });
  priority.current = { id: selectedId, provisionalReadAt };
  const attemptedCloseCheck = useRef<string>(undefined);
  const checkClose = useRef<() => void>(undefined);
  const key = contextId && `${contextId}:${today}`;
  const cache = useRef<Snapshot>(undefined);
  const [result, setResult] = useState<MonitorBands>();
  const spotDay = spotQuote?.day, spotValue = spotQuote?.value;

  useEffect(() => {
    if (!key || !contextId || !selection.length) return;
    const reference = spotDay !== undefined && spotValue !== undefined ? { day: spotDay, value: spotValue } : undefined;
    const byInstrument = new Map<string, MonitorPair[]>();
    for (const pair of selection) {
      for (const id of new Set(pairIds(pair))) {
        const matches = byInstrument.get(id);
        if (matches) matches.push(pair);
        else byInstrument.set(id, [pair]);
      }
    }
    const ids = [...byInstrument.keys()];
    let controller: AbortController | undefined;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let closeCheckQueued = false;
    function pause() {
      controller?.abort();
      controller = undefined;
      clearTimeout(retryTimer);
    }

    const start = () => {
      if (document.hidden || controller) return;
      closeCheckQueued = false;
      const run = new AbortController();
      controller = run;
      const { signal } = run;
      const lastClose = today - dayMilliseconds;
      const readFrom = Math.min(lastClose, from + recentLookback);
      const previous = cache.current?.key === key && cache.current.from <= readFrom ? cache.current : undefined;
      const history = previous?.history ?? {};
      // A chart can freeze the first band we publish. Never build it from
      // expired legs while their replacement is still in flight.
      const now = Date.now();
      const fresh = ids.filter(id => hasSeries(history, id) && now - (previous?.readAt.get(id) ?? 0) < recentCacheMs);
      // Keep one copy per instrument. A wider cached range also serves narrower settings.
      const data: Snapshot = {
        key, from: previous?.from ?? readFrom,
        history: Object.fromEntries(fresh.map(id => [id, history[id]])),
        readAt: new Map(ids.map(id => [id, previous?.readAt.get(id) ?? 0])),
      };
      const bands: PairBands = new Map();
      const failedCloseCheck = new Set<string>();
      const updateBand = (pair: MonitorPair) => {
        const ids = pairIds(pair);
        if (!ids.every(id => hasSeries(data.history, id))) return;
        const points = dailyRatioPoints(pair, data.history, official, reference);
        const band = monitorCloseBand(points, { from, to }, today, pair.c === spotId);
        bands.set(pair.id, { day: today, band, oldestReadAt: Math.min(...ids.map(id => data.readAt.get(id) ?? 0)),
          hasPreviousClose: points.some(point => point.day === lastClose && point.value !== undefined) });
      };
      const publish = () => {
        cache.current = data;
        setResult({ key, from, to, selection, bands: new Map(bands) });
      };
      const readSelection = async (retry: boolean) => {
        // Recheck recent closes after a long pause, since Matriz may have since finalized a close.
        const now = Date.now();
        const missing = new Set(ids.filter(id => !hasSeries(data.history, id) || id !== spotId && !data.history[id].points.length ||
          now - (data.readAt.get(id) ?? 0) >= recentCacheMs));
        // The first live tick can arrive while the incomplete premarket read is still cached.
        // Recheck only those legs, once, using the MarketReader's existing refresh option.
        const check = priority.current;
        const provisionalPair = !retry && check.provisionalReadAt !== undefined && selection.find(pair => pair.id === check.id);
        const checkIds = retry ? [...failedCloseCheck] : provisionalPair ? [...new Set(pairIds(provisionalPair))] : [];
        const checkKey = provisionalPair && JSON.stringify([key, provisionalPair.id, check.provisionalReadAt]);
        let recheck = retry ? checkIds.length > 0 : !!checkKey && attemptedCloseCheck.current !== checkKey && checkIds.some(id => !missing.has(id)) &&
          Math.min(...checkIds.map(id => data.readAt.get(id) ?? 0)) === check.provisionalReadAt;
        if (recheck) checkIds.forEach(id => missing.add(id));
        let needsRetry = false;
        // The historical reader accepts at most three legs. Finish each batch before starting the next.
        while (missing.size && !signal.aborted) {
          const refresh = recheck;
          recheck = false;
          const selected = selection.find(pair => pair.id === priority.current.id);
          const batch: string[] = [];
          if (refresh) {
            for (const id of checkIds) if (missing.delete(id)) batch.push(id);
          } else {
            if (selected) for (const id of pairIds(selected)) if (missing.delete(id)) batch.push(id);
            for (const id of missing) {
              if (batch.length === 3) break;
              batch.push(id);
              missing.delete(id);
            }
          }
          let response: DailyHistory;
          try {
            response = await read({ contextId, ids: batch, from: data.from, to: lastClose, refresh }, signal);
          } catch { response = {}; }
          if (signal.aborted) return;
          if (refresh && checkKey) attemptedCloseCheck.current = checkKey;
          for (const id of batch) {
            if (!hasSeries(response, id) || response[id].issue) {
              if (refresh) failedCloseCheck.add(id);
              needsRetry = true;
              for (const pair of byInstrument.get(id) ?? []) bands.set(pair.id, undefined);
              continue;
            }
            data.history[id] = response[id];
            data.readAt.set(id, Date.now());
            if (id !== spotId && !response[id].points.length) needsRetry = true;
          }
          new Set(batch.flatMap(id => byInstrument.get(id) ?? [])).forEach(updateBand);
          publish();
        }
        if (signal.aborted) return;
        if (!retry && needsRetry) retryTimer = setTimeout(() => void readSelection(true), retryDelayMs);
        else if (controller === run) {
          controller = undefined;
          if (closeCheckQueued) start();
        }
      };
      selection.forEach(updateBand);
      publish();
      void readSelection(false);
    };
    checkClose.current = () => { closeCheckQueued = true; start(); };
    const syncVisibility = () => { if (document.hidden) pause(); else start(); };
    document.addEventListener("visibilitychange", syncVisibility);
    start();
    return () => { checkClose.current = undefined; document.removeEventListener("visibilitychange", syncVisibility); pause(); };
  }, [contextId, key, today, from, to, selection, read, official, spotDay, spotValue]);

  useEffect(() => {
    if (provisionalReadAt !== undefined) checkClose.current?.();
  }, [provisionalReadAt, selectedId]);

  return result?.key === key && result?.from === from && result?.to === to && result?.selection === selection ? result.bands : noBands;
}
