import { useEffect, useRef, useState } from "react";
import { isMatrizHost } from "../matrizHost";
import { MarketReader } from "../optionsSimulator/market";
import { currentBondTrade, evaluateMep, pricePerHundred, quoteKey, type BondQuote, type BondSpecies, type MepPair } from "./bonds";
import { currentSession, marketDay } from "./calendar";
import { positive, type Instrument } from "./model";

type UsdMarket = {
  session: string;
  quotes: Record<string, BondQuote>;
  mep?: { pair: MepPair; value: NonNullable<ReturnType<typeof evaluateMep>> };
};

type Snapshot = { key: string; quotes: Record<string, BondQuote>; at: number; attempt: number; issue?: string; referenceIssue?: string;
  contextId?: string; cerCatalog?: Instrument[]; usdMarket?: UsdMarket };

function retainUsdMarket(previous: UsdMarket | undefined, snapshot: Snapshot, reference: MepPair | undefined, referencePending: boolean): UsdMarket {
  const today = marketDay(snapshot.at);
  const session = currentSession(today) ?? today;
  const retained = previous?.session === session ? previous : undefined;
  const quotes = { ...retained?.quotes };
  let mep = retained?.mep;
  // Matriz can replace the book with a partial update before the next complete trade.
  for (const [key, quote] of Object.entries(snapshot.quotes)) {
    const cached = quotes[key];
    if (quote.catalogConflict || (cached && ((quote.instrumentId && cached.instrumentId !== quote.instrumentId) ||
      (positive(quote.factor) && cached.factor !== quote.factor)))) {
      delete quotes[key];
      if (mep && (key === quoteKey(mep.pair.ars, "ARS") || key === quoteKey(mep.pair.usd, "USD"))) mep = undefined;
    }
    const last = quotes[key];
    const dailyReference = quote.reference ?? last?.reference;
    if (last && quote.at === last.at && quote.value === last.value && quote.factor === last.factor &&
      dailyReference === last.reference) continue;
    const trade = currentBondTrade(quote, session, snapshot.at);
    if (trade && trade.at >= (last?.at ?? 0) && pricePerHundred(trade) !== undefined) {
      quotes[key] = { ...trade, reference: dailyReference };
    }
  }
  if (reference) {
    if (mep?.pair.ars !== reference.ars || mep?.pair.usd !== reference.usd ||
      (snapshot.referenceIssue && !referencePending)) mep = undefined;
    if (!snapshot.issue && !snapshot.referenceIssue) {
      const value = evaluateMep(reference, quotes, session, snapshot.at);
      if (value) mep = { pair: reference, value };
    }
  }
  return { session, quotes, mep };
}

export function useBondMarket(species: BondSpecies[], reference: MepPair | undefined, active: boolean, includeCerCatalog = false) {
  const [result, setResult] = useState<Snapshot>();
  const [visible, setVisible] = useState(() => !document.hidden);
  const reader = useRef<MarketReader>(null);
  const supported = isMatrizHost(location.hostname) && typeof globalThis.chrome?.runtime?.getURL === "function";
  const key = JSON.stringify([species, reference]);
  useEffect(() => {
    const update = () => {
      if (document.hidden && includeCerCatalog) setResult(undefined);
      setVisible(!document.hidden);
    };
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, [includeCerCatalog]);
  useEffect(() => {
    if (!supported || !visible || !active) return;
    const client = new MarketReader("ratio-operations-reader.js");
    reader.current = client;
    return () => { reader.current = null; client.dispose(); };
  }, [supported, visible, active]);
  useEffect(() => {
    const client = reader.current;
    if (!client || !visible || !active || !species.length) return;
    if (includeCerCatalog) setResult(undefined);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let attempt = 0;
    const publish = (snapshot: Snapshot, referencePending = false) => {
      if (controller.signal.aborted) return;
      setResult(previous => includeCerCatalog ? snapshot : {
        ...snapshot, usdMarket: retainUsdMarket(previous?.usdMarket, snapshot, reference, referencePending),
      });
    };
    const read = async () => {
      attempt++;
      try {
        const { quotes, connected, referenceIssue, referencePending, contextId, cerCatalog } = await client.call<{
          connected: boolean; quotes: Record<string, BondQuote>; referenceIssue?: string; referencePending?: boolean;
          contextId?: string; cerCatalog?: Instrument[];
        }>(
          "bondCurveMarket", { species, reference, ...(includeCerCatalog ? { includeCerCatalog } : {}) },
          { signal: controller.signal, canDispatch: () => !document.hidden });
        publish({ key, quotes, referenceIssue, contextId, cerCatalog, at: Date.now(), attempt,
          issue: connected ? undefined : "Mercado desconectado." }, referencePending);
      } catch (error) {
        publish({ key, quotes: {}, at: Date.now(), attempt,
          issue: error instanceof Error ? error.message : "No se pudo leer el mercado." });
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void read(), 5000);
      }
    };
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [key, species, reference, supported, visible, active, includeCerCatalog]);
  const snapshot = result?.key === key && visible && active ? result : undefined;
  return { snapshot, usdMarket: result?.usdMarket, supported, visible, reader };
}
