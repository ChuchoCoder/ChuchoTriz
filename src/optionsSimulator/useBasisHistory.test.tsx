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
