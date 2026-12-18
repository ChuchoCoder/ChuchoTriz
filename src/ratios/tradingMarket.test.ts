// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MarketReader } from "../optionsSimulator/market";
import { useRatioMarket } from "./tradingMarket";
vi.mock("../optionsSimulator/positionStorage", () => ({ positionStorageSalt: async () => "a".repeat(64) }));
let root: Root, node: HTMLDivElement, state: ReturnType<typeof useRatioMarket>, scope: string, fail: boolean, contextFail: boolean, hidden: boolean;
function Probe({ references }: { references?: string[] }) {
  state = useRatioMarket(true, ["BMA"], "a".repeat(64), references);
  return null;
}
beforeEach(() => {
  vi.useFakeTimers(); vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("location", { hostname: "matriz.cocos.xoms.com.ar", origin: "https://matriz.cocos.xoms.com.ar" });
  vi.stubGlobal("chrome", { runtime: { getURL: (s: string) => "/" + s } });
  scope = "a".repeat(64); fail = contextFail = false;
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  vi.spyOn(MarketReader.prototype, "call").mockImplementation(async method => {
    if (method === "ratioContext") { if (contextFail) throw Error("no context"); return { contextId: scope, storageScope: scope, connected: true }; }
    if (fail) throw Error("transient quotes"); return { contextId: scope, instruments: { BMA: { last: 100 } } };
  });
  node = document.createElement("div"); document.body.append(node); root = createRoot(node);
});
afterEach(async () => { await act(async () => root.unmount()); node.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });
const tick = async () => { await act(async () => vi.advanceTimersByTimeAsync(1300)); };
const setHidden = (next: boolean) => act(async () => {
  hidden = next;
  document.dispatchEvent(new Event("visibilitychange"));
});
it.each([
  ["matriz.maxcapital.matrizoms.com.ar", true],
  ["otra.maxcapital.matrizoms.com.ar", false],
  ["matriz.maxcapital.matrizoms.com.ar.example.com", false],
])("reads Ratios quotes only on supported hosts (%s)", async (hostname, supported) => {
  vi.stubGlobal("location", { hostname, origin: `https://${hostname}` });
  const call = vi.mocked(MarketReader.prototype.call);
  await act(async () => root.render(createElement(Probe)));
  await tick();
  if (supported) {
    expect(call).toHaveBeenCalledWith("ratioQuotes", expect.anything(), expect.anything());
    expect(state.quotes.BMA.last).toBe(100);
  } else {
    expect(call).not.toHaveBeenCalled();
    expect(state.quotes).toEqual({});
  }
});

it("starts only when visible and refreshes immediately on return with the same verified context", async () => {
  hidden = true;
  const call = vi.mocked(MarketReader.prototype.call);
  await act(async () => root.render(createElement(Probe)));
  await tick();
  expect(call).not.toHaveBeenCalled();
  await setHidden(false);
  await tick();
  expect(state.quotes.BMA.last).toBe(100);
  const context = state.context;

  await setHidden(true);
  call.mockClear();
  await act(async () => vi.advanceTimersByTimeAsync(6000));
  expect(call).not.toHaveBeenCalled();
  expect(state.context).toBe(context);
  call.mockImplementation(async method => method === "ratioContext" ? context : { contextId: scope, instruments: { BMA: { last: 110 } } });
  await setHidden(false);
  expect(state.quotes.BMA.last).toBe(110);
  expect(call.mock.calls.map(([method]) => method)).toEqual(["ratioContext", "ratioQuotes", "ratioContext"]);
  await setHidden(false);
  expect(call).toHaveBeenCalledTimes(3);
});

it("retires an in-flight quote round when hidden and ignores its reply after a newer round", async () => {
  const call = vi.mocked(MarketReader.prototype.call);
  await act(async () => root.render(createElement(Probe)));
  await tick();
  let finishOld!: (result: unknown) => void, oldSignal: AbortSignal | undefined;
  call.mockImplementationOnce(async () => state.context);
  call.mockImplementationOnce(async (_method, _params, options) => {
    oldSignal = options?.signal;
    return new Promise(resolve => { finishOld = resolve; });
  });
  await tick();
  expect(oldSignal?.aborted).toBe(false);
  await setHidden(true);
  expect(oldSignal?.aborted).toBe(true);
  const contextReads = () => call.mock.calls.filter(([method]) => method === "ratioContext").length;
  const beforeResume = contextReads();
  call.mockImplementation(async method => method === "ratioContext" ? state.context : { contextId: scope, instruments: { BMA: { last: 120 } } });
  await setHidden(false);
  expect(state.quotes.BMA.last).toBe(120);
  await act(async () => finishOld({ contextId: scope, instruments: { BMA: { last: 90 } } }));
  expect(state.quotes.BMA.last).toBe(120);
  expect(contextReads()).toBe(beforeResume + 2);
  await tick();
  expect(contextReads()).toBe(beforeResume + 4);
});

it("refreshes only the alert context on hidden reconnects and clears quotes from the previous context", async () => {
  const call = vi.mocked(MarketReader.prototype.call);
  await act(async () => root.render(createElement(Probe)));
  await tick();
  const previous = state.context!;
  await setHidden(true);
  call.mockClear();
  let connected = false;
  call.mockImplementation(async () => ({ ...previous, contextId: connected ? "reconnect" : "offline", connected }));
  const { signal } = new AbortController();
  await act(async () => state.refreshAlertContext(previous.contextId, signal));
  expect(state.context).toMatchObject({ contextId: "offline", connected: false });
  connected = true;
  await act(async () => state.refreshAlertContext("offline", signal));
  expect(state.context?.contextId).toBe("reconnect");
  expect(state.quotes).toEqual({});
  expect(call.mock.calls.map(([method]) => method)).toEqual(["ratioContext", "ratioContext"]);
});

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
  let reads = 0;
  vi.mocked(MarketReader.prototype.call).mockImplementation(async method => {
    if (method === "ratioContext") return { contextId: scope, storageScope: scope, connected: true };
    if (method === "ratioReferenceFactors") return ++reads === 1 ? {} : { D29E7: .01 };
    return { contextId: scope, instruments: {} };
  });
  await act(async () => root.render(createElement(Probe, { references: ["D29E7"] })));
  expect(reads).toBe(1);
  await setHidden(true);
  await act(async () => vi.advanceTimersByTimeAsync(35_000));
  expect(reads).toBe(1);
  await setHidden(false);
  expect(reads).toBe(2);
  expect(state.referenceFactors).toEqual({ D29E7: .01 });
});
