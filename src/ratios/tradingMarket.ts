import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MarketReader } from "../optionsSimulator/market";
import { positionStorageSalt } from "../optionsSimulator/positionStorage";
import type { DailyHistory, DailyHistoryRequest, ReadDailyHistory } from "./dailyRatioHistory";
import { validPriceFactor } from "./model";
import type { TradingInstrument, TradingQuote } from "./trading";

export interface RatioContext { contextId: string; storageScope: string; connected: boolean }
const supportedHost = () => /^(?:.+\.)?xoms\.com\.ar$|^remarkets\.matriz\.com\.ar$|^127\.0\.0\.1$/.test(location.hostname);
const noFactors: Record<string, number> = {};
const noReferenceIds: string[] = [];
// Public domain separator for the native reader. Chrome Sync seeds are used
// only in the content-script context and never cross the page bridge.
const monitorIdentitySalt = "ee3cf199d41596cf2147f4d2b4e3cdec6d221d34c93f55293800a27d4ab0713c";
type ReadOptions = { signal: AbortSignal; canDispatch: () => boolean };
async function readRatioContext(client: MarketReader, storageSalt: string, options: ReadOptions) {
  const context = await client.call<RatioContext>("ratioContext", { storageSalt }, options);
  if (!/^[a-f0-9]{64}$/.test(context.storageScope) || typeof context.contextId !== "string") throw Error("Contexto de cuenta no disponible.");
  return context;
}
export function readRatioHistory(client: MarketReader, request: DailyHistoryRequest, signal: AbortSignal, isCurrent?: () => boolean) {
  return client.call<DailyHistory>("ratioDailyHistory", request, {
    signal, canDispatch: () => !document.hidden && (isCurrent?.() ?? true),
  });
}
export function useRatioMarket(active: boolean, ids: string[], loadedScope: string | undefined, legacyReferenceIds = noReferenceIds) {
  const [market, setMarket] = useState<{ context?: RatioContext; quotes: Record<string, TradingQuote>; issue?: string }>({ quotes: {} });
  const reader = useRef<MarketReader | null>(null), current = useRef(market), wanted = useRef(ids), bookScope = useRef(loadedScope);
  const [legacyFactors, setLegacyFactors] = useState<{ contextId: string; factors: Record<string, number> }>();
  const cachedFactors = useRef(legacyFactors);
  current.current = market; wanted.current = [...new Set(ids)].sort(); bookScope.current = loadedScope;
  useEffect(() => {
    if (!active) { setMarket({ quotes: {} }); return; }
    if (!supportedHost()) { setMarket({ quotes: {}, issue: "Abrí Ratios desde ChuchoTriz dentro de Matriz para leer cotizaciones y guardar el registro de la cuenta activa." }); return; }
    const client = new MarketReader("ratio-operations-reader.js"); reader.current = client;
    let timer: ReturnType<typeof setTimeout>, polling: AbortController | undefined;
    let visible = !document.hidden;
    const pause = () => {
      clearTimeout(timer);
      polling?.abort();
      polling = undefined;
    };
    const tick = async () => {
      if (document.hidden) return;
      const controller = polling = new AbortController();
      const isCurrent = () => !controller.signal.aborted && !document.hidden;
      const options = { signal: controller.signal, canDispatch: isCurrent };
      let confirmed: RatioContext | undefined;
      try {
        const storageSalt = await positionStorageSalt();
        if (!isCurrent()) return;
        const context = await readRatioContext(client, storageSalt, options);
        if (!isCurrent()) return;
        confirmed = context;
        const source = current.current.context;
        setMarket(previous => ({ context, quotes: previous.context?.contextId === context.contextId ? previous.quotes : {}, issue: context.connected ? undefined : "Mercado desconectado; los precios elegidos y el registro se conservan." }));
        // The account's requested IDs arrive only after its own local book loads.
        if (source?.storageScope !== context.storageScope || bookScope.current !== context.storageScope) return;
        const selection = [...wanted.current], quotes: Record<string, TradingQuote> = {};
        for (let n = 0; n < selection.length; n += 100) {
          const response = await client.call<{ contextId: string; instruments: Record<string, TradingQuote> }>(
            "ratioQuotes", { contextId: context.contextId, ids: selection.slice(n, n + 100) }, options);
          if (!isCurrent()) return;
          if (response.contextId !== context.contextId) throw Error("Cambió el contexto durante la lectura de ratios.");
          Object.assign(quotes, response.instruments);
        }
        const verify = await readRatioContext(client, storageSalt, options);
        if (isCurrent() && verify.contextId === context.contextId && JSON.stringify(selection) === JSON.stringify(wanted.current)) setMarket({ context, quotes, issue: context.connected ? undefined : "Mercado desconectado." });
      } catch (error) {
        if (!isCurrent()) return;
        let context: RatioContext | undefined;
        if (confirmed) {
          try {
            const storageSalt = await positionStorageSalt();
            if (isCurrent()) context = await readRatioContext(client, storageSalt, options);
          } catch { /* An unverified account must clear the previous scope. */ }
        }
        if (isCurrent()) setMarket({ context, quotes: {}, issue: error instanceof Error ? error.message : "No se pudo leer Ratios." });
      } finally {
        if (isCurrent()) {
          polling = undefined;
          timer = setTimeout(() => void tick(), 1200);
        }
      }
    };
    const visibilityChanged = () => {
      if (visible === !document.hidden) return;
      visible = !document.hidden;
      if (visible) void tick(); else pause();
    };
    document.addEventListener("visibilitychange", visibilityChanged);
    void tick();
    return () => {
      document.removeEventListener("visibilitychange", visibilityChanged);
      pause();
      reader.current = null;
      client.dispose();
    };
  }, [active]);
  const contextId = market.context?.contextId;
  const referenceKey = useMemo(() => JSON.stringify([...new Set(legacyReferenceIds)].sort()), [legacyReferenceIds]);
  useEffect(() => {
    const client = reader.current;
    if (!active || !client || !contextId || !loadedScope || current.current.context?.storageScope !== loadedScope || referenceKey === "[]") return;
    const ids: string[] = JSON.parse(referenceKey);
    let factors = cachedFactors.current?.contextId === contextId ? cachedFactors.current.factors : noFactors;
    let pending = ids.filter(id => !Object.hasOwn(factors, id));
    if (!pending.length) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>, delay = 2000, reading = false;
    const read = async () => {
      if (document.hidden || reading || !pending.length) return;
      reading = true;
      try {
        const result = await client.call<Record<string, number>>("ratioReferenceFactors", { contextId, ids: pending }, {
          signal: controller.signal, canDispatch: () => !document.hidden,
        });
        if (controller.signal.aborted) return;
        const found = pending.filter(id => Object.hasOwn(result, id) && validPriceFactor(result[id]));
        if (!found.length) return;
        factors = { ...factors, ...Object.fromEntries(found.map(id => [id, result[id]])) };
        pending = pending.filter(id => !Object.hasOwn(factors, id));
        cachedFactors.current = { contextId, factors };
        setLegacyFactors(cachedFactors.current);
      } catch { /* Keep resolved factors if the catalog or bridge is temporarily unavailable. */ }
      finally {
        reading = false;
        if (!controller.signal.aborted && pending.length && !document.hidden) {
          timer = setTimeout(() => void read(), delay);
          delay = Math.min(delay * 2, 30000);
        }
      }
    };
    const visibilityChanged = () => {
      clearTimeout(timer);
      if (!document.hidden) {
        delay = 2000;
        void read();
      }
    };
    document.addEventListener("visibilitychange", visibilityChanged);
    void read();
    return () => {
      controller.abort();
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibilityChanged);
    };
  }, [active, contextId, loadedScope, referenceKey]);
  const verify = useCallback(async (expected: RatioContext, signal?: AbortSignal) => {
    const client = reader.current;
    if (!client) throw Error("Lectura de ratios cerrada.");
    const next = await client.call<RatioContext>("ratioContext", { storageSalt: await positionStorageSalt() }, signal && { signal });
    if (current.current.context?.storageScope !== expected.storageScope || next.storageScope !== expected.storageScope || next.contextId !== expected.contextId) throw Error("Cambió la cuenta o conexión. Volvé a intentar el cambio.");
  }, []);
  const monitorSyncScopes = useCallback(async (expected: RatioContext, syncSalts: string[]) => {
    const client = reader.current;
    if (!client || current.current.context?.storageScope !== expected.storageScope) throw Error("Lectura de ratios cerrada.");
    const identity = await client.call<RatioContext>("ratioContext", { storageSalt: monitorIdentitySalt });
    if (reader.current !== client || identity.contextId !== expected.contextId || !/^[a-f0-9]{64}$/.test(identity.storageScope)) {
      throw Error("Cambió la cuenta de Matriz. Volvé a intentar.");
    }
    return Promise.all(syncSalts.map(async salt => {
      const bytes = new TextEncoder().encode(JSON.stringify(["monitor-sync", location.origin, identity.storageScope, salt]));
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
    }));
  }, []);
  const search = useCallback(async (query: string) => {
    const context = current.current.context;
    if (!reader.current || !context) return [];
    return reader.current.call<TradingInstrument[]>("ratioSearch", { contextId: context.contextId, query });
  }, []);
  const readHistory = useCallback<ReadDailyHistory>((request, signal) => {
    const client = reader.current;
    if (!client) return Promise.reject(Error("Lectura de ratios cerrada."));
    return readRatioHistory(client, request, signal, () => current.current.context?.contextId === request.contextId);
  }, []);
  const refreshAlertContext = useCallback(async (expectedContextId: string, signal: AbortSignal) => {
    const client = reader.current;
    const canDispatch = () => !signal.aborted && document.hidden && reader.current === client &&
      current.current.context?.contextId === expectedContextId;
    if (!client || !canDispatch()) return false;
    const storageSalt = await positionStorageSalt();
    if (!canDispatch()) return false;
    const context = await readRatioContext(client, storageSalt, { signal, canDispatch });
    if (!canDispatch() || context.contextId === expectedContextId) return false;
    setMarket(previous => previous.context?.contextId === expectedContextId ? { context, quotes: {} } : previous);
    return true;
  }, []);
  return { ...market, search, verify, monitorSyncScopes, readHistory, refreshAlertContext,
    referenceFactors: legacyFactors?.contextId === contextId ? legacyFactors?.factors ?? noFactors : noFactors };
}
