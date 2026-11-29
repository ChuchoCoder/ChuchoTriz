// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MarketReader } from "../optionsSimulator/market";
import { useRatioMarket } from "./tradingMarket";
vi.mock("../optionsSimulator/positionStorage", () => ({ positionStorageSalt: async () => "a".repeat(64) }));
let root: Root, node: HTMLDivElement, state: ReturnType<typeof useRatioMarket>, scope: string, fail: boolean, contextFail: boolean;
function Probe({ references }: { references?: string[] }) {
  state = useRatioMarket(true, ["BMA"], "a".repeat(64), references);
  return null;
}
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("location", { hostname: "matriz.cocos.xoms.com.ar", origin: "https://matriz.cocos.xoms.com.ar" });
  vi.stubGlobal("chrome", { runtime: { getURL: (s: string) => "/" + s } });
  scope = "a".repeat(64); fail = contextFail = false;
  vi.spyOn(MarketReader.prototype, "call").mockImplementation(async method => {
    if (method === "ratioContext") { if (contextFail) throw Error("no context"); return { contextId: scope, storageScope: scope, connected: true }; }
    if (fail) throw Error("transient quotes"); return { contextId: scope, instruments: { BMA: { last: 100 } } };
  });
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const tick = async () => { await act(async () => vi.advanceTimersByTimeAsync(1300)); };
it("preserves verified account scope on quote-only failure and recovers without resetting the draft owner", async () => {
  await act(async () => root.render(createElement(Probe))); await tick(); expect(state.quotes.BMA.last).toBe(100);
  fail = true; await tick(); expect(state.context?.storageScope).toBe(scope); expect(state.quotes).toEqual({}); expect(state.issue).toBe("transient quotes");
  fail = false; await tick(); expect(state.quotes.BMA.last).toBe(100);
  contextFail = true; await tick(); expect(state.context).toBeUndefined(); expect(state.quotes).toEqual({});
});
it("clears old quotes and withholds old account IDs after a verified account switch", async () => {
  await act(async () => root.render(createElement(Probe))); await tick(); scope = "b".repeat(64); await tick();
  expect(state.context?.storageScope).toBe(scope); expect(state.quotes).toEqual({}); await tick(); expect(state.quotes).toEqual({});
});
it("retries unresolved saved C factors and clears them on an account switch", async () => {
  const calls: string[][] = [];
  vi.mocked(MarketReader.prototype.call).mockImplementation(async (method, params) => {
    if (method === "ratioContext") return { contextId: scope, storageScope: scope, connected: true };
    if (method === "ratioReferenceFactors") {
      const { ids } = params as { ids: string[] };
      calls.push(ids);
      return calls.length === 1 ? { D29E7: .01 } : { D15E7: .01 };
    }
    return { contextId: scope, instruments: {} };
  });
  await act(async () => root.render(createElement(Probe, { references: ["D29E7", "D15E7"] })));
  expect(state.referenceFactors).toEqual({ D29E7: .01 });
  await act(async () => vi.advanceTimersByTimeAsync(2200));
  expect(calls).toEqual([["D15E7", "D29E7"], ["D15E7"]]);
  expect(state.referenceFactors).toEqual({ D29E7: .01, D15E7: .01 });
  scope = "b".repeat(64);
  await tick();
  expect(state.referenceFactors).toEqual({});
});

it("keeps factors already recovered when the selection changes and Matriz returns a partial result", async () => {
  const calls: string[][] = [];
  vi.mocked(MarketReader.prototype.call).mockImplementation(async (method, params) => {
    if (method === "ratioContext") return { contextId: scope, storageScope: scope, connected: true };
    if (method === "ratioReferenceFactors") {
      calls.push((params as { ids: string[] }).ids);
      if (calls.length === 1) return { D29E7: .01 };
      if (calls.length === 2) return { D15E7: .02 };
      return { DLR: 1 };
    }
    return { contextId: scope, instruments: {} };
  });
  await act(async () => root.render(createElement(Probe, { references: ["D29E7"] })));
  await act(async () => root.render(createElement(Probe, { references: ["D29E7", "D15E7"] })));
  expect(calls).toEqual([["D29E7"], ["D15E7"]]);
  expect(state.referenceFactors).toEqual({ D29E7: .01, D15E7: .02 });
  await act(async () => root.render(createElement(Probe, { references: ["D15E7", "DLR"] })));
  await act(async () => root.render(createElement(Probe, { references: ["D15E7", "D29E7", "DLR"] })));
  expect(calls).toEqual([["D29E7"], ["D15E7"], ["DLR"]]);
  expect(state.referenceFactors).toEqual({ D29E7: .01, D15E7: .02, DLR: 1 });
});

it("pauses unresolved factor retries while hidden and refreshes immediately on return", async () => {
  let hidden = false, reads = 0;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.mocked(MarketReader.prototype.call).mockImplementation(async method => {
    if (method === "ratioContext") return { contextId: scope, storageScope: scope, connected: true };
    if (method === "ratioReferenceFactors") return ++reads === 1 ? {} : { D29E7: .01 };
    return { contextId: scope, instruments: {} };
  });
  await act(async () => root.render(createElement(Probe, { references: ["D29E7"] })));
  expect(reads).toBe(1);
  hidden = true;
  document.dispatchEvent(new Event("visibilitychange"));
  await act(async () => vi.advanceTimersByTimeAsync(35_000));
  expect(reads).toBe(1);
  hidden = false;
  await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
  expect(reads).toBe(2);
  expect(state.referenceFactors).toEqual({ D29E7: .01 });
});
