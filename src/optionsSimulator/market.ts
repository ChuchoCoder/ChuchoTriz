import { useEffect, useEffectEvent, useRef, useState } from "react";
import { isMatrizHost } from "../matrizHost";
import { caucionTradeExpiresAt, isRecentCaucionTrade, selectCaucionReference, type CaucionReference, type CaucionTrade } from "./caucionRate";

export interface Contract {
  id: string; symbol: string; underlyingId: string; kind: "call" | "put"; strike: number;
  expiration: string; currency: "ARS" | "USD"; strikeCurrency?: string; settlement: string; factor?: number; nominalsPerContract?: number;
}
export interface Catalog {
  contextRevision: number; catalogRevision: number; version: string; excluded: number;
  underlyings: { id: string; symbol: string; currency: string; cfi?: string; basisHistoryEligible?: true }[]; contracts: Contract[];
}
export function optionTicketRestriction(contract: Contract, contracts: readonly Contract[]): string | undefined {
  // Matriz lists these option symbols without a settlement suffix.
  if (contract.currency !== "ARS" || contract.settlement !== "2") return "Carga disponible para opciones en pesos a 24 h";
  if (contracts.some(item => item.symbol === contract.symbol && item.id !== contract.id)) {
    return "Más de un contrato comparte este símbolo";
  }
}
type QuoteLevel = { price: number; size: number; depthUnverified?: true };
export type ChainGreek = "gamma" | "theta" | "vega";
export interface Quote {
  bid?: QuoteLevel; ask?: QuoteLevel;
  bestBid?: QuoteLevel; bestAsk?: QuoteLevel;
  last?: number; referencePrice?: number; referenceDay?: number; seq?: number; impliedVolatility?: number; delta?: number;
  nativeGreeks?: Partial<Record<ChainGreek, number>>;
  nominalVolume?: number; low?: number; high?: number; changePercent?: number; lastTradeAt?: number;
}
export function lastTradedPremium(quote: Quote | undefined) {
  const last = quote?.last;
  return last !== undefined && Number.isFinite(last) && last > 0 ? last : undefined;
}
export interface Snapshot {
  warming?: boolean;
  contextRevision: number; catalogRevision: number; underlyingId: string; capturedAt: number; instruments: Record<string, Quote>;
}
export class MarketReader {
  private channel: string;
  private pending = new Map<string, { resolve(value: unknown): void; reject(error: Error): void; timer: ReturnType<typeof setTimeout> }>();
  private script = document.createElement("script");
  private ready: Promise<void>;
  private releaseReady?: () => void;
  private disposed = false;
  onRatioAlertEvent?: (event: unknown) => void;
  private receive = (event: MessageEvent) => {
    const msg = event.data;
    if (event.source !== window || msg?.channel !== this.channel) return;
    if (msg.kind === "ratioAlertQuotes" || msg.kind === "ratioAlertEnded") {
      if (event.origin === location.origin) this.onRatioAlertEvent?.(msg);
      return;
    }
    if (msg.kind !== "response") return;
    const task = this.pending.get(msg.id);
    if (!task) return;
    clearTimeout(task.timer); this.pending.delete(msg.id);
    if (typeof msg.error === "string") task.reject(Error(msg.error)); else task.resolve(msg.result);
  };
  constructor(private resource: "ppc-chart-reader.js" | "heatmap-reader.js" | "options-market-reader.js" | "options-position-reader.js" | "options-executions-reader.js" | "ratios-reader.js" | "ratio-operations-reader.js" | "ratio-chart-reader.js" = "options-market-reader.js",
    options?: { initialPnlChart: string }) {
    this.channel = `chuchotriz-${resource}-${crypto.randomUUID()}`;
    this.script.dataset.channel = this.channel;
    if (resource === "ppc-chart-reader.js" && options) this.script.dataset.initialPnlChart = options.initialPnlChart;
    this.script.src = chrome.runtime.getURL(resource);
    window.addEventListener("message", this.receive);
    this.ready = new Promise((resolve, reject) => {
      this.releaseReady = resolve;
      this.script.onload = () => {
        if (this.disposed) window.postMessage({ channel: this.channel, kind: "detach" }, location.origin);
        resolve();
      };
      this.script.onerror = () => reject(Error("No se pudo cargar el lector de Matriz. Recargá Matriz."));
    });
    document.documentElement.append(this.script);
  }
  async call<T>(method: "heatmap" | "catalog" | "snapshot" | "caucion" | "positions" | "verifyPositionContext" | "executions" | "intradayExecutions" | "ratiosState" | "ratiosSearch" | "ratiosAdd" | "ratiosEdit" | "ratiosRemove" | "ratiosResize" | "ratiosColumns" | "dollarAdd" | "dollarEdit" | "quantityAdd" | "quantityEdit" | "bookIntraday" | "ratioIntradayHistory" | "ratioIntradayQuotes" | "ratioDailyHistory" | "optionDailyHistory" | "ratioHistoryContext" | "curveMarket" | "inflationCatalog" | "curveSessionPrices" | "bondCurveMarket" | "dollarFuturesHistory" | "curveHistory" | "cerCurveHistory" | "ratioContext" | "ratioSearch" | "ratioQuotes" | "ratioReferenceFactors" | "ratioWatchAlerts" | "ppcChart" | "ratioChart" | "verifyExecutionContext", params = {}, options?: { signal: AbortSignal; canDispatch?: () => boolean }): Promise<T> {
    const { signal, canDispatch } = options ?? {};
    await this.ready;
    if (this.disposed || signal?.aborted || canDispatch?.() === false) throw Error("Lectura cerrada.");
    return new Promise((resolve, reject) => {
      const id = crypto.randomUUID();
      const retire = (error: Error) => {
        clearTimeout(timer); this.pending.delete(id); finished();
        window.postMessage({ channel: this.channel, kind: "retire", id }, location.origin);
        reject(error);
      };
      const abort = () => retire(Error("Lectura cerrada."));
      const finished = () => signal?.removeEventListener("abort", abort);
      const timer = setTimeout(() => retire(Error("La lectura de Matriz no respondió a tiempo.")),
        this.resource === "options-market-reader.js" ? 5000 : this.resource === "ratio-chart-reader.js" ? 30000 :
        method === "ratioIntradayHistory" || method === "ratioDailyHistory" || method === "optionDailyHistory" || method === "curveHistory" || method === "cerCurveHistory" || method === "dollarFuturesHistory" || method === "bookIntraday" ? 22000 : 15000);
      this.pending.set(id, { resolve: value => { finished(); resolve(value as T); }, reject: error => { finished(); reject(error); }, timer });
      signal?.addEventListener("abort", abort, { once: true });
      const requestParams = method === "intradayExecutions" || method === "verifyExecutionContext" && "day" in params ?
        { ...params, readAt: Date.now() } : params;
      window.postMessage({ channel: this.channel, kind: "request", id, method, params: requestParams }, location.origin);
    });
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.releaseReady?.();
    window.postMessage({ channel: this.channel, kind: "detach" }, location.origin);
    window.removeEventListener("message", this.receive); this.script.remove();
    this.pending.forEach(task => { clearTimeout(task.timer); task.reject(Error("Lectura cerrada.")); }); this.pending.clear();
  }
}

type VisibleRead = { signal: AbortSignal; canDispatch: () => boolean };

function pollWhileVisible(delay: number | (() => number) | undefined, read: (options: VisibleRead) => Promise<void>, onHide: () => void) {
  let timer: ReturnType<typeof setTimeout>, running: AbortController | undefined;
  const pause = () => {
    clearTimeout(timer);
    running?.abort();
    running = undefined;
  };
  const tick = async () => {
    if (document.hidden || running) return;
    const controller = running = new AbortController();
    const canDispatch = () => !controller.signal.aborted && !document.hidden;
    try {
      await read({ signal: controller.signal, canDispatch });
    } finally {
      if (running === controller) {
        running = undefined;
        if (!document.hidden && delay !== undefined) timer = setTimeout(() => void tick(), typeof delay === "function" ? delay() : delay);
      }
    }
  };
  let visible = !document.hidden;
  const visibilityChanged = () => {
    if (visible === !document.hidden) return;
    visible = !document.hidden;
    if (visible) void tick();
    else {
      pause();
      onHide();
    }
  };
  document.addEventListener("visibilitychange", visibilityChanged);
  void tick();
  return () => {
    document.removeEventListener("visibilitychange", visibilityChanged);
    pause();
  };
}

export function useCaucionMarket(active: boolean) {
  const [reference, setReference] = useState<CaucionReference>();
  const [supported, setSupported] = useState<boolean>();
  useEffect(() => {
    setReference(undefined);
    if (!active || !isMatrizHost(location.hostname)) return;
    const reader = new MarketReader();
    let expiryTimer: ReturnType<typeof setTimeout>;
    let trades: CaucionTrade[] = [];
    const refreshReference = () => {
      clearTimeout(expiryTimer);
      const now = Date.now();
      const next = selectCaucionReference(trades, now);
      setReference(previous => previous?.days === next?.days && previous?.tradedAt === next?.tradedAt && previous?.tna === next?.tna ? previous : next);
      if (next) expiryTimer = setTimeout(refreshReference, caucionTradeExpiresAt(next.tradedAt) - now);
    };
    const stop = pollWhileVisible(5000, async options => {
      try {
        const response = await reader.call<{ supported: boolean; trades: CaucionTrade[] }>("caucion", {}, options);
        if (!options.canDispatch()) return;
        const eligibleVersion = response?.supported === true;
        setSupported(eligibleVersion);
        trades = eligibleVersion && Array.isArray(response.trades) && response.trades.length <= 5 ? response.trades : [];
      } catch {
        if (options.canDispatch()) trades = [];
      } finally {
        if (options.canDispatch()) refreshReference();
      }
    }, () => {
      trades = [];
      clearTimeout(expiryTimer);
      setReference(undefined);
    });
    return () => {
      stop();
      clearTimeout(expiryTimer);
      reader.dispose();
    };
  }, [active]);
  return { supported, reference: active && reference && isRecentCaucionTrade(reference.tradedAt, Date.now()) ? reference : undefined };
}

export function useOptionMarket(active: boolean, underlyingId: string, ids: string[], includeNativeGreeks = false,
  mode: "depth" | "top" | "catalog" | "volume" = "depth", catalogRefresh = 0) {
  const [state, setState] = useState<{ catalog?: Catalog; data?: Snapshot; issue?: string; selectionKey?: string;
    catalogRefresh?: number }>({});
  const sequence = useRef<{ context?: number; highest: Map<string, number> }>({ highest: new Map() });
  const requestNativeGreeks = useEffectEvent(() => includeNativeGreeks);
  const selectionKey = JSON.stringify([...new Set(ids)].sort());
  useEffect(() => {
    const clearQuotes = () => setState(previous => previous.data || previous.issue ? {
      catalog: previous.catalog, catalogRefresh: previous.catalogRefresh,
    } : previous);
    clearQuotes();
    if (!active) return;
    if (!isMatrizHost(location.hostname)) {
      setState({ issue: "Abrí el simulador desde el icono de ChuchoTriz dentro de Matriz para ver la cadena de mercado." }); return;
    }
    const reader = new MarketReader();
    const bestOnly = mode === "top" || mode === "volume";
    // The first native ticks can arrive after subscription. Retry once, also
    // when a trade stamp is just ahead of the machine clock.
    let warming = false;
    const interval = mode === "volume" ? () => warming ? 1500 : 60_000 : mode === "catalog" ? undefined : 1500;
    const stop = pollWhileVisible(interval, async options => {
      const retrying = warming;
      warming = false;
      try {
        const catalog = await reader.call<Catalog>("catalog", mode === "depth" ? {} : { allowOffline: true }, options);
        if (!options.canDispatch()) return;
        if (!catalog || !Array.isArray(catalog.contracts) || !Array.isArray(catalog.underlyings) || !Number.isSafeInteger(catalog.contextRevision)) throw Error("Catálogo inválido.");
        if (sequence.current.context !== catalog.contextRevision) sequence.current = { context: catalog.contextRevision, highest: new Map() };
        const highest = sequence.current.highest;
        setState(previous => {
          const same = previous.catalog?.contextRevision === catalog.contextRevision &&
            previous.catalog?.catalogRevision === catalog.catalogRevision && previous.catalog.version === catalog.version &&
            previous.catalog.excluded === catalog.excluded;
          if (bestOnly && same && previous.selectionKey === selectionKey &&
              previous.catalogRefresh === catalogRefresh && !previous.issue) return previous;
          return { catalog: same ? previous.catalog : catalog, catalogRefresh, selectionKey, data: same ? previous.data : undefined };
        });
        if (mode !== "catalog" && underlyingId && ids.length && catalog.underlyings.some(item => item.id === underlyingId)) {
          const optionIds = (JSON.parse(selectionKey) as string[]).filter(id => id !== underlyingId);
          const includeNativeGreeks = requestNativeGreeks();
          let data: Snapshot | undefined;
          // Same small sequential read groups as Premium; publish only a complete chain.
          const batchSize = bestOnly ? 12 : 23;
          for (let offset = 0; offset < Math.max(1, optionIds.length); offset += batchSize) {
            const batch = [underlyingId, ...optionIds.slice(offset, offset + batchSize)];
            const next = await reader.call<Snapshot>("snapshot", {
              underlyingId, ids: batch, includeNativeGreeks, ...(bestOnly && { bestOnly: true }), ...(mode === "volume" && { dailyStats: true }),
            }, options);
            if (!options.canDispatch()) return;
            if (next.contextRevision !== catalog.contextRevision || next.catalogRevision !== catalog.catalogRevision || next.underlyingId !== underlyingId ||
              !Number.isFinite(next.capturedAt) || batch.some(id => !next.instruments?.[id])) throw Error("Cambió la selección o el contexto de mercado.");
            if (mode === "volume" && !retrying && next.warming) warming = true;
            for (const id of batch) {
              const at = next.instruments[id].lastTradeAt;
              if (mode === "volume" && !retrying && at !== undefined && at > next.capturedAt && at <= next.capturedAt + 1500) warming = true;
              const seq = next.instruments[id].seq, key = `${catalog.contextRevision}|${id}`;
              if (seq !== undefined && (!Number.isFinite(seq) || seq < (highest.get(key) ?? -Infinity))) throw Error("Secuencia de mercado anterior: referencias no disponibles.");
              if (seq !== undefined) highest.set(key, seq);
            }
            data = { ...next, instruments: { ...data?.instruments, ...Object.fromEntries(batch.map(id => [id, next.instruments[id]])) } };
          }
          if (!warming) setState(previous => ({ ...previous, data }));
        }
      } catch (error) {
        warming = false;
        if (options.canDispatch()) setState(previous => ({ catalog: previous.catalog, catalogRefresh: previous.catalogRefresh,
          issue: error instanceof Error ? error.message : "Lectura de mercado no disponible." }));
      }
    }, clearQuotes);
    return () => {
      stop();
      reader.dispose();
    };
  }, [active, underlyingId, selectionKey, mode, catalogRefresh]);
  return { ...state, data: active && state.selectionKey === selectionKey ? state.data : undefined };
}
