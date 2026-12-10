// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://127.0.0.1/"}
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Capitalizables from "./Capitalizables";
import type { Price } from "./model";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../optionsSimulator/market", () => ({
  MarketReader: class { call = call; dispose() {} },
}));

const catalog = [{ ticker: "T15E7", id: "T15E7-24h", priceFactor: .01 }];
type Snapshot = { contextId: string; catalog: typeof catalog; quotes: Record<string, Price> };
const snapshot = (quote: Price): Snapshot => ({ contextId: "test", catalog, quotes: { T15E7: quote } });

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-01T17:00:00Z"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("chrome", { storage: { local: { get: async () => ({}) },
    onChanged: { addListener() {}, removeListener() {} } } });
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  call.mockReset();
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  { theme: "light", initial: "current", following: "empty" },
  { theme: "dark", initial: "current", following: "empty" },
  { theme: "light", initial: "stale", following: "empty" },
  { theme: "dark", initial: "stale", following: "empty" },
  { theme: "light", initial: "partial", following: "complete" },
  { theme: "dark", initial: "partial", following: "complete" },
  { theme: "light", initial: "empty-catalog", following: "unrelated" },
  { theme: "dark", initial: "empty-catalog", following: "unrelated" },
  { theme: "light", initial: "empty-catalog", following: "current" },
  { theme: "dark", initial: "empty-catalog", following: "current" },
  { theme: "light", initial: "issue", following: "empty" },
  { theme: "dark", initial: "issue", following: "empty" },
])("distingue la carga de la falta de precios en $theme ($initial → $following)", async ({ theme, initial, following }) => {
  const container = document.createElement("div");
  container.dataset.colorScheme = theme;
  document.body.append(container);
  const root = createRoot(container);
  let resolveFirst: (value: ReturnType<typeof snapshot>) => void = () => {};
  const first = new Promise<ReturnType<typeof snapshot>>(resolve => { resolveFirst = resolve; });
  let firstSelectedRead = true;
  let requestedTickers: string[] = [];
  let nextSnapshot = snapshot({});
  call.mockImplementation((method: string, params: { tickers?: string[] }) => {
    if (method === "curveHistory") return Promise.resolve({});
    // Preferences are loaded asynchronously and the catalog can be read before there is a selection.
    if (!params.tickers?.length) return Promise.resolve({ contextId: "test", catalog, quotes: {} });
    if (firstSelectedRead) {
      firstSelectedRead = false;
      requestedTickers = params.tickers;
      return first;
    }
    return Promise.resolve(nextSnapshot);
  });
  const status = () => container.querySelector('.ct-letters-chart [role="status"]')?.textContent;
  const advance = () => act(async () => vi.advanceTimersByTimeAsync(5000));
  try {
    await act(async () => root.render(<Capitalizables />));
    expect(status()).toBe("Buscando precios actuales en Matriz…");
    expect(container.querySelector(".ct-letters-chart .ct-curve-empty")).toBeNull();
    const trade = { value: 100, at: Date.parse("2026-12-01T15:01:05Z") };
    const staleTrade = { ...trade, at: Date.parse("2026-11-30T15:01:05Z") };
    const complete: Snapshot = {
      contextId: "test",
      catalog: requestedTickers.map(ticker => ({ ticker, id: ticker + "-24h", priceFactor: .01 })),
      quotes: Object.fromEntries(requestedTickers.map(ticker => [ticker, trade])),
    };
    const firstSnapshots: Record<string, Snapshot> = {
      current: complete,
      partial: snapshot(trade),
      stale: snapshot(staleTrade),
      "empty-catalog": { contextId: "test", catalog: [], quotes: {} },
      issue: snapshot({ issue: "Mercado desconectado" }),
    };
    await act(async () => resolveFirst(firstSnapshots[initial]));
    const waiting = initial === "stale" || initial === "empty-catalog" || initial === "partial";
    expect(status() !== undefined).toBe(waiting);

    const points = () => container.querySelectorAll(".ct-curve-actual .ct-curve-point");
    if (initial === "partial") {
      expect(points()).toHaveLength(1);
      expect(container.querySelector(".ct-curve-coverage")?.textContent).toContain("Actual 1/8");
    }

    if (following === "unrelated") {
      nextSnapshot = { contextId: "test", catalog: [{ ticker: "S15E7", id: "S15E7-24h", priceFactor: .01 }], quotes: {} };
    }
    if (following === "current") nextSnapshot = snapshot(trade);
    if (following === "complete") nextSnapshot = complete;
    await advance();
    expect(status() !== undefined).toBe(waiting && following !== "complete");
    if (following === "current") expect(points()).toHaveLength(1);
    if (following === "complete") {
      expect(points()).toHaveLength(8);
      expect(container.querySelector(".ct-curve-coverage")?.textContent).toContain("Actual 8/8");
    }
    nextSnapshot = snapshot({});
    await advance();
    expect(status()).toBeUndefined();
    expect(container.querySelector(".ct-letters-chart .ct-curve-empty")?.textContent).toContain("cuando haya TEM calculadas");
    nextSnapshot = snapshot(trade);
    await advance();
    expect(status()).toBeUndefined();
    expect(container.querySelectorAll(".ct-curve-actual .ct-curve-point")).toHaveLength(1);
    expect(container.querySelectorAll(".ct-curve-table tbody tr")).toHaveLength(8);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
