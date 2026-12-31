import { useEffect, useState } from "react";
import { MarketReader } from "../optionsSimulator/market";
import { dayMilliseconds, marketDay, tradingDay } from "./calendar";
import { positive } from "./model";

export type CurveFamily = "futures" | "inflation";
type Phase = "before" | "open" | "after" | "closed";
export type SessionPrice = { value?: number; at?: number; close?: number; factor?: number };
type Snapshot = { capturedAt: number; prices: Record<string, SessionPrice>; spotReference?: number };

// BYMA calendario 2027 and A3 / BYMA year-end notices. Check special sessions
// independently of regular hours. Dates beyond published coverage use closes.
const holidays2027 = new Set([
  "01-01", "02-08", "02-09", "03-24", "03-26", "04-02", "05-25",
  "06-17", "07-09", "08-16", "10-11", "12-08", "12-31",
]);
const clock = new Intl.DateTimeFormat("es-AR", {
  timeZone: "America/Argentina/Buenos_Aires", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
});
export const curveTradeTime = (at: number) => clock.format(at);

export function curveSession(family: CurveFamily, now: number) {
  const date = marketDay(now), day = Date.parse(date);
  const midnight = Date.parse(date + "T00:00:00-03:00");
  const weekend = new Date(day).getUTCDay() % 6 === 0;
  const trading = date.startsWith("2027-") ? !weekend && !holidays2027.has(date.slice(5)) : tradingDay(date);
  if (!trading || (family === "futures" && date.endsWith("-12-24"))) {
    return { day, phase: "closed" as Phase, next: midnight + dayMilliseconds, opens: midnight };
  }
  const opens = midnight + (family === "futures" ? 10 : 10.5) * 3_600_000;
  const closes = midnight + (family === "futures" || date.endsWith("-12-24") ? 15 : 17) * 3_600_000;
  if (now < opens) return { day, phase: "before" as Phase, next: opens, opens };
  if (now < closes) return { day, phase: "open" as Phase, next: closes, opens };
  return { day, phase: "after" as Phase, next: midnight + dayMilliseconds, opens };
}

export function sessionPrice(price: SessionPrice | undefined, current: ReturnType<typeof curveSession>, capturedAt: number, factor?: number) {
  if (!price || (factor !== undefined && factor !== price.factor)) return;
  if ((current.phase === "open" || current.phase === "after") && positive(price.close)) return { value: price.close, at: undefined };
  if (current.phase === "open" && positive(price.value) && positive(price.at) &&
    marketDay(price.at) === marketDay(current.opens) && price.at >= current.opens && price.at <= capturedAt) {
    return { value: price.value, at: price.at };
  }
}

const noPrices: Record<string, SessionPrice> = {};
function isSnapshot(value: unknown, now: number): value is Snapshot {
  if (typeof value !== "object" || value === null || !("capturedAt" in value) || !("prices" in value) ||
    !positive(value.capturedAt) || value.capturedAt > now ||
    typeof value.prices !== "object" || value.prices === null || Array.isArray(value.prices) ||
    ("spotReference" in value && value.spotReference !== undefined && !positive(value.spotReference))) return false;
  const entries = Object.values(value.prices) as unknown[];
  return entries.length <= 160 && entries.every(item => {
    if (typeof item !== "object" || item === null) return false;
    const price = item as Partial<SessionPrice>;
    const last = positive(price.value) && positive(price.at);
    const close = positive(price.close);
    return (last || close) && (last || price.value === undefined && price.at === undefined) &&
      (price.close === undefined || close) &&
      (price.factor === undefined || positive(price.factor));
  });
}

export function sameSessionPrices(previous: Snapshot | undefined, next: Snapshot) {
  if (!previous || previous.spotReference !== next.spotReference ||
    Object.keys(previous.prices).length !== Object.keys(next.prices).length) return false;
  return Object.entries(next.prices).every(([id, price]) => {
    const old = previous.prices[id];
    return !!old && old.value === price.value && old.at === price.at && old.close === price.close && old.factor === price.factor;
  });
}

export function useCurveSession(family: CurveFamily, active: boolean, refresh: number, contextId?: string, ids?: string[]) {
  const selection = JSON.stringify(ids ?? []);
  const [state, setState] = useState<{ key: string; day: number; phase: Phase; snapshot?: Snapshot }>();
  const key = JSON.stringify([family, refresh, contextId, selection]);

  useEffect(() => {
    if (!active) return;
    let reader: MarketReader | undefined;
    let task: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>;
    let closingReads = 0;
    const stop = () => {
      clearTimeout(timer);
      task?.abort();
      reader?.dispose();
      reader = undefined;
    };
    async function read() {
      if (document.hidden) return;
      const now = Date.now(), current = curveSession(family, now);
      const controller = task = new AbortController(), { signal } = controller;
      const publish = (snapshot?: Snapshot) => setState(previous => {
        if (previous?.key === key && previous.day === current.day && previous.phase === current.phase &&
          (snapshot ? sameSessionPrices(previous.snapshot, snapshot) : !previous.snapshot)) return previous;
        return { key, day: current.day, phase: current.phase, snapshot };
      });
      const canDispatch = () => !signal.aborted && !document.hidden;
      const canRead = family === "futures" || !!contextId && selection !== "[]";
      let delay = current.next - now;
      try {
        if (canRead && (current.phase === "open" || current.phase === "after")) {
          reader ??= new MarketReader("ratio-operations-reader.js");
          const result = await reader.call<unknown>("curveSessionPrices",
            { family, contextId, ids: JSON.parse(selection) }, { signal, canDispatch });
          const readAt = Date.now(), observed = curveSession(family, readAt);
          if (canDispatch() && observed.day === current.day && observed.phase === current.phase && isSnapshot(result, readAt)) {
            const captured = curveSession(family, result.capturedAt);
            publish(captured.day === current.day && captured.phase === current.phase ? result : undefined);
          } else if (canDispatch()) publish();
        } else publish();
      } catch {
        if (canDispatch()) publish();
      } finally {
        if (current.phase === "open") {
          closingReads = 0;
          if (canRead) delay = Math.min(delay, 5000);
        }
        if (canRead && current.phase === "after") {
          // Let native subscriptions warm up and then pick up delayed closing values.
          const retry = [2000, 60_000, 240_000][closingReads++];
          if (retry !== undefined) delay = Math.min(delay, retry);
        }
        if (canDispatch()) timer = setTimeout(() => void read(), Math.max(0, delay - (Date.now() - now)));
      }
    }
    const visible = () => {
      stop();
      closingReads = 0;
      if (!document.hidden) void read();
      else setState(undefined);
    };
    document.addEventListener("visibilitychange", visible);
    void read();
    return () => { stop(); document.removeEventListener("visibilitychange", visible); };
  }, [active, contextId, family, key, selection]);

  const current = curveSession(family, Date.now());
  const data = active && state?.key === key && state.day === current.day && state.phase === current.phase ? state.snapshot : undefined;
  return { current, prices: data?.prices ?? noPrices, capturedAt: data?.capturedAt ?? 0, spotReference: data?.spotReference };
}
