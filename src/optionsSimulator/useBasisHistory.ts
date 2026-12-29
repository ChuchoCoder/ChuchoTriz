import { useCallback, useEffect, useRef, useState } from "react";
import { marketDay, type DailyClose } from "../ratios/dailyRatioHistory";
import { MarketReader } from "./market";

export type BasisBar = DailyClose & { volume?: number; low?: number; high?: number };
export type BasisHistory = Record<string, { points: BasisBar[]; issue?: string; missingVolume?: boolean }>;

export function useBasisHistory(underlyingId: string, expiration: string, ids: readonly string[], revision?: number, contractTerms?: string, bars = false) {
  const selection = JSON.stringify(ids);
  const day = marketDay(Date.now());
  const [, setResumedDay] = useState(day);
  const key = JSON.stringify([underlyingId, expiration, selection, revision, contractTerms, day, bars]);
  const [requestedRetry, setRequestedRetry] = useState<{ key: string; id: number }>();
  const attempt = requestedRetry?.key === key ? requestedRetry.id : 0;
  const completedRetry = useRef(0);
  const [progress, setProgress] = useState<{ key: string; attempt: number; count: number }>();
  const [reply, setReply] = useState<{ key: string; attempt: number; data?: BasisHistory; issue?: string }>();
  const enabled = !!underlyingId && !!expiration && ids.length > 0 && revision !== undefined;

  useEffect(() => {
    if (!enabled) return;
    const client = new MarketReader("ratio-operations-reader.js");
    let pending: AbortController | undefined;
    let completed = false;
    async function read() {
      if (document.hidden || pending || completed) return;
      if (bars) setProgress(undefined);
      const controller = pending = new AbortController();
      const canDispatch = () => !controller.signal.aborted && !document.hidden;
      const options = { signal: controller.signal, canDispatch };
      const refresh = attempt > completedRetry.current;
      try {
        const context = await client.call<{ contextId: string }>("ratioHistoryContext", {}, options);
        const requested: string[] = JSON.parse(selection);
        const data: BasisHistory = {};
        let lastProgress = performance.now();
        // Read the shared underlying once, even on a forced refresh of the whole chain.
        for (let offset = 0; offset < requested.length; offset += 6) {
          if (!canDispatch()) return;
          const batch = requested.slice(offset, offset + 6);
          const result = await client.call<BasisHistory>("optionDailyHistory",
            { contextId: context.contextId, underlyingId, expiration, ids: batch, refresh, bars, omitUnderlying: offset > 0 }, options);
          Object.assign(data, result);
          const count = offset + batch.length;
          if (bars && count < requested.length && canDispatch() && performance.now() - lastProgress >= 350) {
            setProgress({ key, attempt, count });
            lastProgress = performance.now();
          }
        }
        if (canDispatch()) {
          if (refresh) completedRetry.current = attempt;
          completed = true;
          setReply({ key, attempt, data });
        }
      } catch (error) {
        if (canDispatch()) {
          if (refresh) completedRetry.current = attempt;
          completed = true;
          setReply({ key, attempt, issue: error instanceof Error ? error.message : "No se pudieron leer los cierres." });
        }
      } finally {
        if (pending === controller) pending = undefined;
      }
    }
    function visibilityChanged() {
      if (document.hidden) {
        pending?.abort();
        pending = undefined;
        return;
      }
      const nextDay = marketDay(Date.now());
      if (nextDay !== day) setResumedDay(nextDay);
      else void read();
    }
    document.addEventListener("visibilitychange", visibilityChanged);
    void read();
    return () => {
      document.removeEventListener("visibilitychange", visibilityChanged);
      pending?.abort();
      client.dispose();
    };
  }, [attempt, bars, day, enabled, expiration, key, selection, underlyingId]);

  const current = enabled && reply?.key === key && reply.attempt === attempt ? reply : undefined;
  const retry = useCallback(() => setRequestedRetry(previous => ({ key, id: (previous?.id ?? 0) + 1 })), [key]);
  const loaded = !current && progress?.key === key && progress.attempt === attempt ? progress.count : 0;
  return { data: current?.data, issue: current?.issue, loading: enabled && !current, loaded, retry };
}
