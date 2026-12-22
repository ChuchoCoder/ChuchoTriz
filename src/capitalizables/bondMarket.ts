import { useEffect, useRef, useState } from "react";
import { isMatrizHost } from "../matrizHost";
import { MarketReader } from "../optionsSimulator/market";
import type { BondQuote, BondSpecies, MepPair } from "./bonds";
import type { Instrument } from "./model";

type Snapshot = { key: string; quotes: Record<string, BondQuote>; at: number; attempt: number; issue?: string; referenceIssue?: string;
  contextId?: string; cerCatalog?: Instrument[] };

export function useBondMarket(species: BondSpecies[], reference: MepPair | undefined, active: boolean, includeCerCatalog = false) {
  const [result, setResult] = useState<Snapshot>();
  const [visible, setVisible] = useState(() => !document.hidden);
  const reader = useRef<MarketReader>(null);
  const supported = isMatrizHost(location.hostname) && typeof globalThis.chrome?.runtime?.getURL === "function";
  const key = JSON.stringify([species, reference]);
  useEffect(() => {
    const update = () => {
      if (document.hidden) setResult(undefined);
      setVisible(!document.hidden);
    };
    document.addEventListener("visibilitychange", update);
    return () => document.removeEventListener("visibilitychange", update);
  }, []);
  useEffect(() => {
    if (!supported || !visible || !active) return;
    const client = new MarketReader("ratio-operations-reader.js");
    reader.current = client;
    return () => { reader.current = null; client.dispose(); };
  }, [supported, visible, active]);
  useEffect(() => {
    const client = reader.current;
    if (!client || !visible || !active || !species.length) return;
    setResult(undefined);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let attempt = 0;
    const read = async () => {
      attempt++;
      try {
        const { quotes, connected, referenceIssue, contextId, cerCatalog } = await client.call<{ connected: boolean; quotes: Record<string, BondQuote>;
          referenceIssue?: string; contextId?: string; cerCatalog?: Instrument[] }>(
          "bondCurveMarket", { species, reference, ...(includeCerCatalog ? { includeCerCatalog } : {}) },
          { signal: controller.signal, canDispatch: () => !document.hidden });
        if (!controller.signal.aborted) setResult({ key, quotes, referenceIssue, contextId, cerCatalog, at: Date.now(), attempt,
          issue: connected ? undefined : "Mercado desconectado." });
      } catch (error) {
        if (!controller.signal.aborted) setResult({ key, quotes: {}, at: Date.now(), attempt,
          issue: error instanceof Error ? error.message : "No se pudo leer el mercado." });
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(() => void read(), 5000);
      }
    };
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [key, species, reference, supported, visible, active, includeCerCatalog]);
  const snapshot = result?.key === key && visible && active ? result : undefined;
  return { snapshot, supported, visible, reader };
}
