// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { useBasisHistory } from "./useBasisHistory";

const call = vi.hoisted(() => vi.fn());
vi.mock("./market", () => ({
  MarketReader: class {
    call = call;
    dispose() {}
  },
}));

it("refreshes only the requested selection and consumes a completed retry", async () => {
  let failed = false;
  call.mockImplementation((method, params) => {
    if (method === "ratioHistoryContext") return Promise.resolve({ contextId: "fixture" });
    if (params.ids[0] === "a" && !failed) {
      failed = true;
      return Promise.reject(Error("temporary failure"));
    }
    return Promise.resolve({});
  });
  const host = document.createElement("div");
  const root = createRoot(host);
  document.body.append(host);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let current: ReturnType<typeof useBasisHistory> | undefined;
  function Panel({ ids, active }: { ids: string[]; active: boolean }) {
    current = useBasisHistory("GGAL", "20270219", ids, active ? 1 : undefined);
    return null;
  }
  const render = (ids: string[], active = true) => act(async () => root.render(<Panel ids={ids} active={active} />));
  try {
    await render(["a"]);
    expect(current?.issue).toBe("temporary failure");
    await act(async () => current?.retry());
    expect(current?.data).toEqual({});
    await render(["b"]);
    await render(["a"]);
    await render(["a"], false);
    await render(["a"]);
    expect(call.mock.calls.filter(([method]) => method === "optionDailyHistory").map(([, params]) => [params.ids, params.refresh]))
      .toEqual([[["a"], false], [["a"], true], [["b"], false], [["a"], false], [["a"], false]]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});

it("loads a wide chain sequentially in groups of six with one shared context", async () => {
  call.mockReset().mockImplementation(async (method, params) => method === "ratioHistoryContext"
    ? { contextId: "fixture" } : Object.fromEntries(params.ids.map((id: string) => [id, { points: [] }])));
  const root = createRoot(document.createElement("div"));
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let current: ReturnType<typeof useBasisHistory> | undefined;
  const ids = Array.from({ length: 37 }, (_, i) => "option-" + i);
  function Panel() {
    current = useBasisHistory("GGAL", "20270219", ids, 1);
    return null;
  }
  try {
    await act(async () => root.render(<Panel />));
    expect(call.mock.calls.slice(1).map(([, params]) => params.ids.length)).toEqual([6, 6, 6, 6, 6, 6, 1]);
    expect(Object.keys(current?.data ?? {})).toEqual(ids);
    call.mockClear();
    await act(async () => current?.retry());
    expect(call.mock.calls.slice(1).map(([, params]) => [params.refresh, params.omitUnderlying]))
      .toEqual([[true, false], ...Array(6).fill([true, true])]);
  } finally {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  }
});

it("reads new closes on the next market day without re-reading on same-day resume", async () => {
  call.mockReset().mockResolvedValue({ contextId: "fixture" });
  const host = document.createElement("div");
  const root = createRoot(host);
  document.body.append(host);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const time = vi.spyOn(Date, "now").mockReturnValue(Date.parse("2027-02-15T16:00:00Z"));
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  function Panel() {
    useBasisHistory("GGAL", "20270219", ["a"], 1);
    return null;
  }
  async function changeVisibility(value: boolean) {
    hidden.mockReturnValue(value);
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
  }
  const historyCalls = () => call.mock.calls.filter(([method]) => method === "optionDailyHistory");
  try {
    await act(async () => root.render(<Panel />));
    expect(historyCalls()).toHaveLength(1);
    await changeVisibility(true);
    await changeVisibility(false);
    expect(historyCalls()).toHaveLength(1);
    await changeVisibility(true);
    time.mockReturnValue(Date.parse("2027-02-16T16:00:00Z"));
    await changeVisibility(false);
    expect(historyCalls()).toHaveLength(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    time.mockRestore();
    hidden.mockRestore();
    vi.unstubAllGlobals();
  }
});
