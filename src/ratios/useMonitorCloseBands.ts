import { useEffect, useMemo, useRef, useState } from "react";
import { dailyRatioPoints, dayMilliseconds, latestCloseBand, type DailyHistory, type Deviation, type HistoryPair, type ReadDailyHistory } from "./dailyRatioHistory";

interface MonitorPair extends HistoryPair { id: string }
interface Snapshot { key: string; recent: DailyHistory; older: DailyHistory }
interface MonitorBands { key: string; selection: MonitorPair[]; bands: Map<string, Deviation> }

const noBands = new Map<string, Deviation>();
const pairIds = ({ a, b, c }: HistoryPair) => c === undefined ? [a, b] : [a, b, c];
const hasSeries = (history: DailyHistory, id: string) => Object.hasOwn(history, id);

function closeBand(pair: HistoryPair, recent: DailyHistory, today: number, older?: DailyHistory) {
  const ids = pairIds(pair);
  if (!ids.every(id => hasSeries(recent, id) && (!older || hasSeries(older, id)))) return;
  const history = older ? Object.fromEntries(ids.map(id => [id, { points: [...older[id].points, ...recent[id].points] }])) : recent;
  return latestCloseBand(dailyRatioPoints(pair, history), today);
}

export function useMonitorCloseBands(contextId: string | undefined, today: number, pairs: MonitorPair[], read: ReadDailyHistory) {
  // Live quotes recreate the watch rows. Only changes to the historical formula change this selection.
  const pairKey = JSON.stringify(pairs);
  const selection = useMemo<MonitorPair[]>(() => JSON.parse(pairKey), [pairKey]);
  const key = contextId && `${contextId}:${today}`;
  const cache = useRef<Snapshot>(undefined);
  const [result, setResult] = useState<MonitorBands>();

  useEffect(() => {
    if (!key || !contextId || !selection.length) return;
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
    function pause() { controller?.abort(); controller = undefined; }

    const start = () => {
      if (document.hidden || controller) return;
      const run = new AbortController();
      controller = run;
      const { signal } = run;
      const lastClose = today - dayMilliseconds;
      let data = cache.current?.key === key ? cache.current : { key, recent: {}, older: {} };
      // Keep only series still used by the Monitor, with one copy per instrument and range.
      data = {
        key,
        recent: Object.fromEntries(ids.filter(id => hasSeries(data.recent, id)).map(id => [id, data.recent[id]])),
        older: Object.fromEntries(ids.filter(id => hasSeries(data.older, id)).map(id => [id, data.older[id]])),
      };
      const bands = new Map<string, Deviation>();
      const updateBand = (pair: MonitorPair) => {
        const band = closeBand(pair, data.recent, today) ?? closeBand(pair, data.recent, today, data.older);
        if (band) bands.set(pair.id, band);
        else bands.delete(pair.id);
      };
      const publish = () => {
        cache.current = data;
        setResult({ key, selection, bands: new Map(bands) });
      };
      const load = async (wanted: string[], range: "recent" | "older") => {
        // Empty series can become available after reactivation. Let the reader apply its short cache.
        const missing = wanted.filter(id => !hasSeries(data[range], id) || !data[range][id].points.length);
        // The historical reader accepts at most three legs. Finish each batch before starting the next.
        for (let index = 0; index < missing.length && !signal.aborted; index += 3) {
          const batch = missing.slice(index, index + 3);
          try {
            const history = await read({ contextId, ids: batch, from: lastClose, to: lastClose, refresh: false,
              older: range === "older" ? true : undefined }, signal);
            if (signal.aborted) return;
            const fetched = batch.filter(id => hasSeries(history, id) && !history[id].issue);
            if (fetched.length) {
              data = { ...data, [range]: { ...data[range], ...Object.fromEntries(fetched.map(id => [id, history[id]])) } };
              new Set(fetched.flatMap(id => byInstrument.get(id) ?? [])).forEach(updateBand);
              publish();
            }
          } catch { /* A failed batch can retry when the Monitor becomes visible again. */ }
        }
      };
      const readSelection = async () => {
        selection.forEach(updateBand);
        publish();
        await load(ids, "recent");
        if (signal.aborted) return;
        const sparse = selection.filter(pair => !bands.has(pair.id) && pairIds(pair).every(id => hasSeries(data.recent, id)));
        await load([...new Set(sparse.flatMap(pairIds))], "older");
      };
      void readSelection().finally(() => { if (controller === run) controller = undefined; });
    };
    const syncVisibility = () => { if (document.hidden) pause(); else start(); };
    document.addEventListener("visibilitychange", syncVisibility);
    start();
    return () => { document.removeEventListener("visibilitychange", syncVisibility); pause(); };
  }, [contextId, key, today, selection, read]);

  return result?.key === key && result?.selection === selection ? result.bands : noBands;
}
