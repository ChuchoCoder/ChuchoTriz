import { useEffect, useMemo, useRef, useState } from "react";
import { dailyRatioPoints, dayMilliseconds, latestCloseBand, type CloseBand, type DailyClose, type DailyHistory, type HistoryPair, type ReadDailyHistory } from "./dailyRatioHistory";
import { spotId, type OfficialDollar } from "./officialDollar";

interface MonitorPair extends HistoryPair { id: string }
interface Snapshot { key: string; recent: DailyHistory; older: DailyHistory; recentReadAt: Map<string, number> }
interface MonitorBands { key: string; selection: MonitorPair[]; bands: Map<string, CloseBand> }

const noBands = new Map<string, CloseBand>();
const recentCacheMs = 5 * 60_000;
const retryDelayMs = 31_000; // The reader caches empty results and failures for 30 seconds.
const pairIds = ({ a, b, c }: HistoryPair) => c === undefined ? [a, b] : [a, b, c];
const hasSeries = (history: DailyHistory, id: string) => Object.hasOwn(history, id);

function closeBand(pair: HistoryPair, recent: DailyHistory, today: number, official?: OfficialDollar, spotQuote?: DailyClose, older?: DailyHistory) {
  const ids = pairIds(pair);
  if (!ids.every(id => hasSeries(recent, id) && (!older || hasSeries(older, id)))) return;
  const history = older ? Object.fromEntries(ids.map(id => [id, { points: [...older[id].points, ...recent[id].points] }])) : recent;
  return latestCloseBand(dailyRatioPoints(pair, history, official, spotQuote), today, pair.c === spotId);
}

export function useMonitorCloseBands(contextId: string | undefined, today: number, pairs: MonitorPair[], read: ReadDailyHistory,
  official?: OfficialDollar, spotQuote?: DailyClose) {
  // Live quotes recreate the watch rows. Only changes to the historical formula change this selection.
  const pairKey = JSON.stringify(pairs);
  const selection = useMemo<MonitorPair[]>(() => JSON.parse(pairKey), [pairKey]);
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
    function pause() {
      controller?.abort();
      controller = undefined;
      clearTimeout(retryTimer);
    }

    const start = () => {
      if (document.hidden || controller) return;
      const run = new AbortController();
      controller = run;
      const { signal } = run;
      const lastClose = today - dayMilliseconds;
      const previous = cache.current?.key === key ? cache.current : undefined;
      const keepWatched = (history: DailyHistory) => Object.fromEntries(ids.filter(id => hasSeries(history, id)).map(id => [id, history[id]]));
      // Keep only series still used by the Monitor, with one copy per instrument and range.
      const data: Snapshot = {
        key,
        recent: keepWatched(previous?.recent ?? {}),
        older: keepWatched(previous?.older ?? {}),
        recentReadAt: new Map(ids.map(id => [id, previous?.recentReadAt.get(id) ?? 0])),
      };
      const bands = new Map<string, CloseBand>();
      const updateBand = (pair: MonitorPair) => {
        const band = closeBand(pair, data.recent, today, official, reference) ?? closeBand(pair, data.recent, today, official, reference, data.older);
        if (band) bands.set(pair.id, band);
        else bands.delete(pair.id);
      };
      const publish = () => {
        cache.current = data;
        setResult({ key, selection, bands: new Map(bands) });
      };
      const load = async (wanted: string[], range: "recent" | "older") => {
        // Recheck recent closes after a long pause, since Matriz may have since finalized a close.
        const now = Date.now();
        const missing = wanted.filter(id => !hasSeries(data[range], id) || id !== spotId && !data[range][id].points.length ||
          (range === "recent" && now - (data.recentReadAt.get(id) ?? 0) >= recentCacheMs));
        let needsRetry = false;
        // The historical reader accepts at most three legs. Finish each batch before starting the next.
        for (let index = 0; index < missing.length && !signal.aborted; index += 3) {
          const batch = missing.slice(index, index + 3);
          try {
            const history = await read({ contextId, ids: batch, from: lastClose, to: lastClose, refresh: false,
              older: range === "older" ? true : undefined }, signal);
            if (signal.aborted) return false;
            const fetched = batch.filter(id => hasSeries(history, id) && !history[id].issue);
            needsRetry ||= fetched.length < batch.length || fetched.some(id => id !== spotId && !history[id].points.length);
            if (fetched.length) {
              data[range] = { ...data[range], ...Object.fromEntries(fetched.map(id => [id, history[id]])) };
              if (range === "recent") fetched.forEach(id => data.recentReadAt.set(id, Date.now()));
              new Set(fetched.flatMap(id => byInstrument.get(id) ?? [])).forEach(updateBand);
              publish();
            }
          } catch { needsRetry = true; }
        }
        return needsRetry;
      };
      const readSelection = async (retry: boolean) => {
        const retryRecent = await load(ids, "recent");
        if (signal.aborted) return;
        const sparse = selection.filter(pair => !bands.has(pair.id) && pairIds(pair).every(id => hasSeries(data.recent, id)));
        const retryOlder = await load([...new Set(sparse.flatMap(pairIds))], "older");
        if (signal.aborted) return;
        if (!retry && (retryRecent || retryOlder)) retryTimer = setTimeout(() => void readSelection(true), retryDelayMs);
        else if (controller === run) controller = undefined;
      };
      selection.forEach(updateBand);
      publish();
      void readSelection(false);
    };
    const syncVisibility = () => { if (document.hidden) pause(); else start(); };
    document.addEventListener("visibilitychange", syncVisibility);
    start();
    return () => { document.removeEventListener("visibilitychange", syncVisibility); pause(); };
  }, [contextId, key, today, selection, read, official, spotDay, spotValue]);

  return result?.key === key && result?.selection === selection ? result.bands : noBands;
}
