import { useEffect, useState } from "react";
import { marketDay, type DailyHistory } from "../ratios/dailyRatioHistory";
import { MarketReader } from "./market";

export function useBasisHistory(underlyingId: string, expiration: string, ids: readonly string[], revision?: number) {
  const selection = JSON.stringify(ids);
  const key = JSON.stringify([underlyingId, expiration, selection, revision, marketDay(Date.now())]);
  const [attempt, setAttempt] = useState(0);
  const [reply, setReply] = useState<{ key: string; attempt: number; data?: DailyHistory; issue?: string }>();
  const enabled = !!underlyingId && !!expiration && ids.length > 0 && revision !== undefined;

  useEffect(() => {
    if (!enabled) return;
    const client = new MarketReader("ratio-operations-reader.js");
    let pending: AbortController | undefined;
    let completed = false;
    async function read() {
      if (document.hidden || pending || completed) return;
      const controller = pending = new AbortController();
      const canDispatch = () => !controller.signal.aborted && !document.hidden;
      const options = { signal: controller.signal, canDispatch };
      try {
        const context = await client.call<{ contextId: string }>("ratioHistoryContext", {}, options);
        const data = await client.call<DailyHistory>("optionDailyHistory",
          { contextId: context.contextId, underlyingId, expiration, ids: JSON.parse(selection), refresh: attempt > 0 }, options);
        if (canDispatch()) {
          completed = true;
          setReply({ key, attempt, data });
        }
      } catch (error) {
        if (canDispatch()) {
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
      } else void read();
    }
    document.addEventListener("visibilitychange", visibilityChanged);
    void read();
    return () => {
      document.removeEventListener("visibilitychange", visibilityChanged);
      pending?.abort();
      client.dispose();
    };
  }, [attempt, enabled, expiration, key, selection, underlyingId]);

  const current = enabled && reply?.key === key && reply.attempt === attempt ? reply : undefined;
  return { data: current?.data, issue: current?.issue, loading: enabled && !current,
    retry: () => setAttempt(value => value + 1) };
}
