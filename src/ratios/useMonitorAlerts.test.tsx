// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { useMonitorAlerts } from "./useMonitorAlerts";

const market = vi.hoisted(() => ({ publish: undefined as undefined | ((event: unknown) => void) }));
vi.mock("../optionsSimulator/market", () => ({
  MarketReader: class {
    onRatioAlertEvent?: (event: unknown) => void;
    async call() { market.publish = this.onRatioAlertEvent; }
    dispose() { market.publish = undefined; }
  },
}));

const start = Date.parse("2026-12-02T14:00:00-03:00");
const pairs = [{ id: "ab", a: "A", b: "B" }];
const book = (id: string, ask: number, size = 100) => ({ id, bid: { price: ask - .01, size }, ask: { price: ask, size } });
const quotes = [book("A", 100), book("B", 50)];
const refreshContext = async () => false;
let container: HTMLDivElement, root: Root;

function Probe() {
  const { notice, markers } = useMonitorAlerts("scope", pairs, true, refreshContext);
  return <output data-toast={notice?.a.size ?? ""} data-marker={markers.get("ab")?.a.size ?? ""} />;
}

async function publish(seconds: number, update = quotes) {
  await act(async () => {
    vi.setSystemTime(start + seconds * 1000);
    market.publish?.({ kind: "ratioAlertQuotes", contextId: "scope", at: Date.now(), quotes: update });
  });
}

function visibleAlerts() {
  const { toast, marker } = container.querySelector("output")!.dataset;
  return { toast, marker };
}

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.setSystemTime(start);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  await act(async () => root.render(<Probe />));
  for (let i = 0; i < 12; i++) await publish(i * 10);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("expires the notice and the marker at different times without fresh market updates", async () => {
  await publish(111, [book("A", 99.5, 1000)]);
  expect(visibleAlerts()).toEqual({ toast: "1000", marker: "1000" });
  await act(async () => vi.advanceTimersByTimeAsync(89_999));
  expect(visibleAlerts()).toEqual({ toast: "1000", marker: "1000" });
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(visibleAlerts()).toEqual({ toast: "", marker: "1000" });
  await act(async () => vi.advanceTimersByTimeAsync(210_000));
  expect(visibleAlerts()).toEqual({ toast: "", marker: "" });
});

it("expires a replacement using its own timestamp", async () => {
  await publish(111, [book("A", 99.5, 1000)]);
  await publish(112);
  await publish(151, [book("A", 99.4, 2000)]);
  await act(async () => vi.advanceTimersByTimeAsync(50_000));
  expect(visibleAlerts()).toEqual({ toast: "2000", marker: "2000" });
  await act(async () => vi.advanceTimersByTimeAsync(40_000));
  expect(visibleAlerts()).toEqual({ toast: "", marker: "2000" });
});
