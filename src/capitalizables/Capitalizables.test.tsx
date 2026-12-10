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
  { theme: "light", initial: "current" },
  { theme: "dark", initial: "current" },
  { theme: "light", initial: "stale" },
  { theme: "dark", initial: "stale" },
  { theme: "light", initial: "empty-catalog" },
  { theme: "dark", initial: "empty-catalog" },
])("distingue la carga de la falta de precios en tema $theme (primera lectura: $initial)", async ({ theme, initial }) => {
  const container = document.createElement("div");
  container.dataset.colorScheme = theme;
  document.body.append(container);
  const root = createRoot(container);
  let resolveFirst: (value: ReturnType<typeof snapshot>) => void = () => {};
  const first = new Promise<ReturnType<typeof snapshot>>(resolve => { resolveFirst = resolve; });
  let firstSelectedRead = true;
  let quote: Price = {};
  call.mockImplementation((method: string, params: { tickers?: string[] }) => {
    if (method === "curveHistory") return Promise.resolve({});
    // Preferences are loaded asynchronously and the catalog can be read before there is a selection.
    if (!params.tickers?.length) return Promise.resolve({ contextId: "test", catalog, quotes: {} });
    if (firstSelectedRead) { firstSelectedRead = false; return first; }
    return Promise.resolve(snapshot(quote));
  });
  const status = () => container.querySelector('.ct-letters-chart [role="status"]')?.textContent;
  const advance = () => act(async () => vi.advanceTimersByTimeAsync(5000));
  try {
    await act(async () => root.render(<Capitalizables />));
    expect(status()).toBe("Buscando precios actuales en Matriz…");
    expect(container.querySelector(".ct-letters-chart .ct-curve-empty")).toBeNull();
    const trade = { value: 100, at: Date.parse("2026-12-01T15:01:05Z") };
    const staleTrade = { ...trade, at: Date.parse("2026-11-30T15:01:05Z") };
    const initialPrice = initial === "current";
    const firstSnapshot = initial === "empty-catalog" ? { contextId: "test", catalog: [], quotes: {} } :
      snapshot(initialPrice ? trade : staleTrade);
    await act(async () => resolveFirst(firstSnapshot));
    expect(status() !== undefined).toBe(!initialPrice);
    await advance();
    expect(status() !== undefined).toBe(!initialPrice);
    await advance();
    expect(status()).toBeUndefined();
    expect(container.querySelector(".ct-letters-chart .ct-curve-empty")?.textContent).toContain("cuando haya TEM calculadas");
    quote = trade;
    await advance();
    expect(status()).toBeUndefined();
    expect(container.querySelectorAll(".ct-curve-actual .ct-curve-point")).toHaveLength(1);
    expect(container.querySelectorAll(".ct-curve-table tbody tr")).toHaveLength(8);
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
