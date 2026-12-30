import { useEffect, useMemo, useRef, useState } from "react";
import { isMatrizHost } from "../matrizHost";
import { MarketReader } from "../optionsSimulator/market";
import type { DailyHistory } from "../ratios/dailyRatioHistory";
import { comparisonDates, currentSession, marketDay, type ComparisonMode } from "./calendar";
import { currentTrade, positive, type Instrument, type Preference, type Price } from "./model";

type Prices = Record<string, Price>;
type MarketSnapshot = { contextId: string; catalog: Instrument[]; quotes: Prices };
type Market = MarketSnapshot & { at: number; selectionKey: string; awaitingQuotes: boolean };
type History = { key: string; series: DailyHistory; issue?: string };

function sameCatalog(previous: Instrument[], next: Instrument[]) {
  return previous.length === next.length && previous.every((item, index) => {
    const candidate = next[index];
    return item.ticker === candidate.ticker && item.id === candidate.id && item.maturity === candidate.maturity &&
      item.priceFactor === candidate.priceFactor;
  });
}

export function useCapitalizableMarket(preferences: Preference[], requestedDay: string | undefined, mode: ComparisonMode, comparing: boolean, active: boolean) {
  const [documentVisible, setVisible] = useState(() => !document.hidden);
  const visible = active && documentVisible;
  const [market, setMarket] = useState<Market>();
  const [issue, setIssue] = useState("");
  const [history, setHistory] = useState<History>();
  const [refreshRequest, setRefreshRequest] = useState<{ key: string; version: number }>();
  const appliedRefresh = useRef(0);
  const reader = useRef<MarketReader | null>(null);
  const selectionKey = JSON.stringify(preferences.map(item => item.ticker));
  const supported = isMatrizHost(location.hostname);

  useEffect(() => {
    const update = () => {
      if (document.hidden) setMarket(undefined);
      setVisible(!document.hidden);
    };
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    if (!visible) { setMarket(undefined); return; }
    if (!supported) return;
    const client = new MarketReader("ratio-operations-reader.js");
    reader.current = client;
    return () => { reader.current = null; client.dispose(); };
  }, [supported, visible]);

  useEffect(() => {
    const client = reader.current;
    if (!visible || !client) return;
    const tickers: string[] = JSON.parse(selectionKey);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let awaitingQuotes = tickers.length > 0;
    let initialReadsRemaining = 3;
    async function read() {
      try {
        const snapshot = await client!.call<MarketSnapshot>("curveMarket", { tickers }, {
          signal: controller.signal, canDispatch: () => !document.hidden,
        });
        if (controller.signal.aborted) return;
        const at = Date.now();
        if (awaitingQuotes) {
          // Matriz can publish the catalog and selected quotes across separate reads.
          // Keep showing progress while prices arrive, through at most two ordinary follow-up reads.
          const today = marketDay(at);
          const session = currentSession(today) ?? today;
          const quotes = Object.values(snapshot.quotes);
          awaitingQuotes = --initialReadsRemaining > 0 && (quotes.length === 0 || quotes.some(quote => !quote.issue)) &&
            !tickers.every(ticker => {
              const quote = snapshot.quotes[ticker];
              return !quote?.issue && positive(currentTrade(quote, session, at)?.value);
            });
        }
        const loading = awaitingQuotes;
        setMarket(previous => ({ ...snapshot, at, selectionKey, awaitingQuotes: loading,
          catalog: previous?.contextId === snapshot.contextId && sameCatalog(previous.catalog, snapshot.catalog) ? previous.catalog : snapshot.catalog,
        }));
        setIssue("");
      } catch (error) {
        if (controller.signal.aborted) return;
        awaitingQuotes = false;
        setMarket(undefined);
        setIssue(error instanceof Error ? error.message : "No se pudo leer el mercado.");
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void read(), 5000);
      }
    }
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [selectionKey, visible]);

  const now = market?.at ?? Date.now();
  const today = marketDay(now);
  const dates = useMemo(() => comparisonDates(today, mode, requestedDay, { requireSettlement: true, limitDefaultAverage: true }),
    [today, mode, requestedDay]);
  const period = comparing ? dates.period : undefined;
  const from = period?.from, to = period?.end;
  const contextId = visible ? market?.contextId : undefined;
  const catalog = useMemo(() => new Map(market?.catalog.map(item => [item.ticker, item])), [market?.catalog]);
  const historySelection = JSON.stringify(preferences.flatMap(({ ticker }) => {
    const instrument = catalog.get(ticker);
    return instrument ? [instrument] : [];
  }));
  const requestKey = JSON.stringify([contextId, from, to, historySelection]);
  const refresh = refreshRequest?.key === requestKey ? refreshRequest.version : 0;
  const historyKey = JSON.stringify([requestKey, refresh]);

  useEffect(() => {
    const client = reader.current;
    if (!visible || !client || !contextId || !from || !to || historySelection === "[]") return;
    const items: Instrument[] = JSON.parse(historySelection);
    const controller = new AbortController();
    const bounds = { from: Date.parse(from), to: Date.parse(to) };
    const forceRefresh = refresh > appliedRefresh.current;
    void (async () => {
      try {
        const series: DailyHistory = {};
        for (let start = 0; start < items.length; start += 4) {
          const instruments = items.slice(start, start + 4);
          const batch = await client.call<DailyHistory>("curveHistory", { instruments, ...bounds, contextId, refresh: forceRefresh }, {
            signal: controller.signal, canDispatch: () => !document.hidden,
          });
          if (controller.signal.aborted) return;
          Object.assign(series, batch);
        }
        setHistory({ key: historyKey, series });
      } catch (error) {
        if (!controller.signal.aborted) setHistory({ key: historyKey, series: {},
          issue: error instanceof Error ? error.message : "No se pudo cargar la comparación histórica." });
      } finally {
        if (forceRefresh && !controller.signal.aborted) appliedRefresh.current = refresh;
      }
    })();
    return () => controller.abort();
  }, [contextId, from, historyKey, historySelection, refresh, to, visible]);

  const sameHistory = history?.key === historyKey;
  const loading = visible && supported && !market && !issue;
  const loadingQuotes = visible && supported && preferences.length > 0 && !issue &&
    (market?.selectionKey !== selectionKey || market.awaitingQuotes);
  return {
    now, ...dates, session: dates.session ?? today, period, catalog, quotes: market?.quotes,
    history: sameHistory ? history.series : undefined,
    historicalIssue: sameHistory ? history.issue : undefined,
    refreshHistory: () => setRefreshRequest(previous => ({ key: requestKey, version: (previous?.version ?? 0) + 1 })),
    canRefreshHistory: !!contextId && !!from && historySelection !== "[]",
    loadingHistory: visible && !!contextId && !!from && historySelection !== "[]" && !sameHistory,
    issue: supported ? issue : "Abrí Curva y tabla desde ChuchoTriz dentro de Matriz para ver los precios.",
    loading, loadingQuotes,
  };
}
