// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openPnl, ppcPosition } from "./ppcPosition";
import PpcChart from "./PpcChart";

const call = vi.fn(), dispose = vi.fn(), created = vi.fn();
vi.mock("./optionsSimulator/market", () => ({ MarketReader: class {
  constructor(resource: string, options?: unknown) { created(resource, options); }
  call = call;
  dispose = dispose;
} }));
const now = Date.parse("2026-12-18T19:00:00Z");
const id = "bm_MERV_AL30_24hs";
const report = (orders: number[][], factor = 1) => ({
  contextId: "test", capturedAt: now, day: "2026-12-18", unmatched: 0,
  groups: [{ instrument: { id, label: "AL30", currency: "ARS" as const, factor },
    fills: orders.map(([quantity, price], i) => ({ quantity, price, timestamp: now - 60000 + i, id: i })) }],
});
const mark = { id, last: 13, lastAt: now };
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(now); });
afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetAllMocks();
  document.body.replaceChildren(); window.history.replaceState({}, "", "/");
});

it("uses moving average rather than FIFO, including the bond factor and signed open value", () => {
  const p = ppcPosition(report([[100,10],[100,12],[-100,13]], .01), id)!;
  expect(p).toMatchObject({ qty: 100, ppc: 11, realized: 2 });
  expect(openPnl(p, mark)).toBe(2);
  expect(openPnl(p, { ...mark, lastAt: now - 70000 })).toBeUndefined();
  expect(openPnl(p, { ...mark, id: "other" })).toBeUndefined();
  expect(openPnl(p)).toBeUndefined();
  const short = ppcPosition(report([[-100,10],[-100,12],[100,13]]), id)!;
  expect(short).toMatchObject({ qty: -100, ppc: 11, realized: -200 });
  expect(openPnl(short, mark)).toBe(-200);
});
it.each([
  [82345.81234567, "82.346"], [1234567.45, "1.234.567"], [10000.5, "10.001"],
  [1234.567, "1.234,6"], [123.4567, "123,46"], [12.345678, "12,346"],
  [1.234567, "1,2346"], [0.001234567, "0,0012346"], [10.5, "10,5"],
] as const)("shortens only the PPC label for %s", (price, label) => {
  const p = ppcPosition(report([[100, price]]), id)!;
  expect(p.ppcLabel).toBe(label);
  expect(p.ppc).toBe(price);
  expect(openPnl(p, mark)).toBe((mark.last - price) * 100);
});

it("keeps fractional entry prices when realizing a partial close", () => {
  const p = ppcPosition(report([[100, 82345], [300, 82346], [-100, 82458]], .01), id)!;
  expect(p).toMatchObject({ ppc: 82345.75, ppcLabel: "82.346", realized: 112.25 });
  expect(openPnl(p, { ...mark, last: 82458 })).toBe(336.75);
});

it("closes only the crossed units, resets the average and accumulates on reopening", () => {
  const fills = [[.1,10],[.2,10],[-.5,12]];
  expect(ppcPosition(report(fills), id)).toMatchObject({ qty: -.2, ppc: 12, realized: .6 });
  fills.push([.2,10]);
  expect(ppcPosition(report(fills), id)).toMatchObject({ qty: 0, ppc: 0, realized: 1 });
  expect(ppcPosition(report([...fills,[50,8]]), id)).toMatchObject({ qty: 50, ppc: 8, realized: 1 });
});
it("rejects ambiguous fills, stale days, missing factors and other settlements", () => {
  const data = report([[100,10],[-100,11]]);
  expect(ppcPosition(data, "bm_MERV_AL30_CI")).toBeUndefined();
  expect(() => ppcPosition({ ...data, unmatched: 1 }, id)).toThrow();
  expect(() => ppcPosition({ ...data, day: "2026-12-17" }, id)).toThrow();
  expect(() => ppcPosition(report([[1,12]], 0), id)).toThrow();
  data.groups[0].fills[1].timestamp = data.groups[0].fills[0].timestamp;
  expect(() => ppcPosition(data, id)).toThrow(/simultáneas/);
});

it.each(["dma_day", "dma_night"])("waits for the exact chart and respects manual close in %s", async theme => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.documentElement.dataset.theme = theme;
  const path = "/security/" + id;
  window.history.replaceState({}, "", path);
  const sendMessage = vi.fn().mockResolvedValue(true);
  vi.stubGlobal("chrome", { runtime: { sendMessage } });
  const panel = document.createElement("div");
  panel.className = "SecurityPanel-TradingView";
  const chart = document.createElement("div");
  chart.id = "tv_chart_container"; panel.append(chart); document.body.append(panel);
  const root = createRoot(document.createElement("div"));
  let ready = false, signedIn = false;
  call.mockImplementation(async method => {
    if (method === "ppcChart") return { ready };
    if (method === "intradayExecutions") return signedIn ? report([[100, 10]]) : { initializing: true };
    return { marks: [mark], connected: true, changed: false };
  });
  await act(async () => root.render(<PpcChart path={path} />));
  expect(sendMessage).toHaveBeenCalledWith({ type: "pnl:consume-chart", path });
  expect(panel.querySelector("button")?.getAttribute("aria-pressed")).toBe("true");
  expect(call.mock.calls.map(([method]) => method)).toEqual(["ppcChart"]);
  ready = true;
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(panel.textContent).toContain("Esperando la cuenta");
  signedIn = true;
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(panel.textContent).toContain("↑ Long · 100 VN");
  expect(call).toHaveBeenCalledWith("intradayExecutions", { chartId: id, startup: true });
  signedIn = false;
  await act(async () => panel.querySelector<HTMLButtonElement>(".ct-ppc-refresh")!.click());
  await act(async () => { await vi.advanceTimersByTimeAsync(31000); });
  expect(panel.querySelector("[role=alert]")?.textContent).toContain("Matriz aún no está lista");
  const timedOut = call.mock.calls.length;
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  expect(call).toHaveBeenCalledTimes(timedOut);
  await act(async () => panel.querySelector("button")!.click());
  const count = call.mock.calls.length;
  document.dispatchEvent(new Event("visibilitychange"));
  await act(async () => { await vi.advanceTimersByTimeAsync(65000); });
  expect(call).toHaveBeenCalledTimes(count);
  expect(sendMessage).toHaveBeenCalledOnce();
  expect(panel.querySelector("button")?.getAttribute("aria-pressed")).toBe("false");
  await act(async () => root.unmount());
});

it.each(["dma_day", "dma_night"])("claims setup once even when interrupted during a study or history load in %s", async theme => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("chrome", { runtime: { sendMessage: async () => true } });
  document.documentElement.dataset.theme = theme;
  const path = "/security/" + id;
  window.history.replaceState({}, "", path);
  const panel = document.createElement("div");
  panel.className = "SecurityPanel-TradingView";
  panel.appendChild(document.createElement("div")).id = "tv_chart_container";
  document.body.append(panel);
  const root = createRoot(document.createElement("div"));
  let release!: () => void, attempts = 0;
  const pending = new Promise<void>(resolve => { release = resolve; });
  call.mockImplementation(async (method, params) => {
    if (method === "ppcChart") {
      if (params.prepare) {
        if (++attempts === 1) return { ready: false }; // Binding lost before any mutation.
        await pending;
      }
      return { ready: true, canPrepare: !params.update && attempts < 2 };
    }
    if (method === "intradayExecutions") return report([[100, 10]]);
    return { marks: [mark], connected: true, changed: false };
  });
  await act(async () => root.render(<PpcChart path={path}/>));
  expect(attempts).toBe(1);
  await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
  expect(attempts).toBe(2);
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  await act(async () => { release(); });
  expect(created.mock.calls.filter(([name]) => name === "ppc-chart-reader.js")).toEqual([
    ["ppc-chart-reader.js", { initialPnlChart: id }], ["ppc-chart-reader.js", undefined],
  ]);
  expect(attempts).toBe(2);
  expect(panel.textContent).toContain("↑ Long · 100 VN");
  expect(call.mock.calls.filter(([method]) => method === "intradayExecutions")).toHaveLength(1);
  await act(async () => root.unmount());
});

it.each(["dma_day","dma_night"])("opens only on demand, updates prices, detects fills and retires on account change in %s", async theme => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  document.documentElement.dataset.theme = theme;
  const path = "/security/" + id;
  window.history.replaceState({}, "", path);
  const panel = document.createElement("div");
  panel.className = "SecurityPanel-TradingView";
  const chart = document.createElement("div");
  chart.id = "tv_chart_container"; panel.append(chart); document.body.append(panel);
  const root = createRoot(document.createElement("div"));
  let orders = [[100,10],[100,12],[-100,13]], changed = false, account = true, last = 13, connected = true;
  let delayed: Promise<void> | undefined;
  call.mockImplementation(async method => {
    if (method === "intradayExecutions") { await delayed; changed = false; return report(orders); }
    if (method === "ppcChart") return { ready: true };
    if (!account) throw Error("Cambió la cuenta");
    return { marks: [{ ...mark, last }], connected, changed };
  });
  const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
  await act(async () => root.render(<PpcChart path={path}/>));
  expect(call).not.toHaveBeenCalled();
  await act(async () => panel.querySelector("button")!.click());
  expect(panel.textContent).toContain("↑ Long · 100 VN");
  expect(panel.textContent).toContain("P&L cerrado +200,00 ARS");
  last = 9;
  await advance(2000);
  expect(panel.textContent).toContain("P&L abierto -200,00 ARS");
  expect(call.mock.calls.filter(([method]) => method === "intradayExecutions")).toHaveLength(1);
  let resolveRead!: () => void;
  delayed = new Promise<void>(resolve => { resolveRead = resolve; });
  orders = [[-100,12]]; changed = true; last = 15;
  await advance(2000);
  expect(panel.textContent).not.toContain("Long");
  expect(dispose).toHaveBeenCalledTimes(1);
  await advance(3000);
  expect(panel.textContent).toContain("Consultando");
  await act(async () => { resolveRead(); });
  expect(panel.textContent).toContain("↓ Short");
  expect(panel.querySelector(".ct-loss")?.textContent).toContain("Short");
  connected = false;
  await advance(6000);
  expect(panel.textContent).toContain("Esperando reconexión");
  expect(panel.textContent).not.toContain("Short");
  expect(call.mock.calls.filter(([method]) => method === "intradayExecutions")).toHaveLength(2);
  connected = true;
  orders = [[100,11],[-100,12]];
  await advance(2100);
  expect(panel.textContent).toContain("Sin posición abierta");
  expect(panel.textContent).toContain("P&L cerrado +100,00 ARS");
  delayed = new Promise<void>(resolve => { resolveRead = resolve; });
  await advance(62000);
  expect(panel.textContent).toContain("Consultando");
  expect(panel.textContent).not.toContain("ARS");
  await act(async () => { resolveRead(); });
  expect(panel.textContent).toContain("P&L cerrado +100,00 ARS");
  account = false;
  await advance(2000);
  expect(panel.textContent).toContain("Cambió la cuenta");
  expect(panel.textContent).not.toContain("Short");
  expect(dispose).toHaveBeenCalledTimes(5);
  await act(async () => root.unmount());
  expect(panel.querySelector(".ct-ppc")).toBeNull();
});
