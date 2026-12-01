import { useEffect, useMemo, useRef, useState } from "react";
import { MarketReader } from "../optionsSimulator/market";
import { calendarEnd, marketDay, previousSession, settlementDate, tradingDay } from "./calendar";
import type { Instrument, Preference, Price } from "./model";

type Prices = Record<string, Price>;
type Market = { contextId: string; catalog: Instrument[]; quotes: Prices; at: number };
type History = { key: string; prices: Prices; issue?: string };

export function useCapitalizableMarket(preferences: Preference[], requestedDay: string | undefined) {
  const [visible, setVisible] = useState(() => !document.hidden);
  const [market, setMarket] = useState<Market>();
  const [issue, setIssue] = useState("");
  const [history, setHistory] = useState<History>();
  const [refresh, setRefresh] = useState(0);
  const reader = useRef<MarketReader | null>(null);
  const selectionKey = JSON.stringify(preferences.map(item => item.ticker));
  const supported = /^(?:.+\.)?xoms\.com\.ar$|^remarkets\.matriz\.com\.ar$|^127\.0\.0\.1$/.test(location.hostname);

  useEffect(() => {
    const update = () => {
      if (document.hidden) setMarket(undefined);
      setVisible(!document.hidden);
    };
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);

  useEffect(() => {
    if (!supported || !visible) return;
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
    async function read() {
      try {
        const snapshot = await client!.call<Omit<Market, "at">>("curveMarket", { tickers }, {
          signal: controller.signal, canDispatch: () => !document.hidden,
        });
        if (controller.signal.aborted) return;
        setMarket({ ...snapshot, at: Date.now() });
        setIssue("");
      } catch (error) {
        if (controller.signal.aborted) return;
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
  const session = tradingDay(today) ? today : previousSession(today);
  const cutoff = session ?? today;
  const comparison = requestedDay ?? (session && previousSession(session));
  const comparisonSettlement = comparison && comparison < cutoff ? settlementDate(comparison) : undefined;
  const contextId = market?.contextId;
  const catalog = useMemo(() => new Map(market?.catalog.map(item => [item.ticker, item])), [market?.catalog]);
  const historySelection = JSON.stringify(preferences.flatMap(({ ticker }) => {
    const instrument = catalog.get(ticker);
    return instrument ? [instrument] : [];
  }));
  const historyKey = JSON.stringify([contextId, comparison, historySelection, refresh]);

  useEffect(() => {
    const client = reader.current;
    if (!visible || !client || !contextId || !comparisonSettlement || !comparison || historySelection === "[]") return;
    const items: Instrument[] = JSON.parse(historySelection);
    const controller = new AbortController();
    const day = Date.parse(comparison);
    void (async () => {
      try {
        const prices: Prices = {};
        for (let start = 0; start < items.length; start += 4) {
          const instruments = items.slice(start, start + 4);
          const batch = await client.call<Prices>("curveHistory", { instruments, day, contextId, refresh: refresh > 0 }, {
            signal: controller.signal, canDispatch: () => !document.hidden,
          });
          if (controller.signal.aborted) return;
          Object.assign(prices, batch);
        }
        setHistory({ key: historyKey, prices });
      } catch (error) {
        if (!controller.signal.aborted) setHistory({ key: historyKey, prices: {},
          issue: error instanceof Error ? error.message : "No se pudo cargar la rueda histórica." });
      }
    })();
    return () => controller.abort();
  }, [comparison, comparisonSettlement, contextId, historyKey, historySelection, refresh, visible]);

  const sameHistory = history?.key === historyKey;
  return {
    now, session, comparison, comparisonSettlement, comparisonLimit: cutoff < calendarEnd ? cutoff : calendarEnd, catalog, quotes: market?.quotes,
    history: sameHistory ? history.prices : undefined,
    historicalIssue: sameHistory ? history.issue : undefined,
    refreshHistory: () => setRefresh(value => value + 1),
    canRefreshHistory: !!contextId && !!comparisonSettlement && historySelection !== "[]",
    loadingHistory: visible && !!contextId && !!comparisonSettlement && historySelection !== "[]" && !sameHistory,
    issue: supported ? issue : "Abrí Curva y tabla desde ChuchoTriz dentro de Matriz para ver los precios.",
    loading: supported && !market && !issue,
  };
}
