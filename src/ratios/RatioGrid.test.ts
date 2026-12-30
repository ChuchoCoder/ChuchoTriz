// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { useScanner } from "./OpportunityPanel";
import { monitorColumns, nextGridSort, reorderGridRows, sortGridRows, storedGridColumns, storedMonitorSort, useGridColumns, useMonitorSort } from "./RatioGrid";

it("validates optional columns while retaining an intentionally empty selection", () => {
  expect(storedGridColumns(undefined, monitorColumns)).toEqual(monitorColumns.map(([id]) => id));
  expect(storedGridColumns([], monitorColumns)).toEqual([]);
  expect(storedGridColumns(["updated", "a", "a", "unknown", null], monitorColumns)).toEqual(["a", "updated"]);
});

it("cycles a column ascending, descending and back to manual order", () => {
  const ascending = nextGridSort(undefined, "ratio"), descending = nextGridSort(ascending, "ratio");
  expect(ascending).toEqual({ column: "ratio", direction: "asc" });
  expect(descending).toEqual({ column: "ratio", direction: "desc" });
  expect(nextGridSort(descending, "ratio")).toBeUndefined();
  expect(nextGridSort(descending, "pair")).toEqual({ column: "pair", direction: "asc" });
});
it("offers absolute order after descending only for daily variation", () => {
  const ascending = nextGridSort(undefined, "daily");
  const descending = nextGridSort(ascending, "daily");
  const absolute = nextGridSort(descending, "daily");
  expect(absolute).toEqual({ column: "daily", direction: "absolute" });
  expect(nextGridSort(absolute, "daily")).toBeUndefined();
  expect(nextGridSort(absolute, "ratio")).toEqual({ column: "ratio", direction: "asc" });
});
it("toggles absolute deviation and manual order without changing existing preferences", () => {
  const deviation = { column: "deviation", direction: "absolute" } as const;
  const daily = { column: "daily", direction: "absolute" } as const;
  expect(storedMonitorSort(daily)).toEqual(daily);
  expect(storedMonitorSort(deviation)).toEqual(deviation);
  expect(nextGridSort(daily, "deviation")).toEqual(deviation);
  expect(nextGridSort(deviation, "deviation")).toBeUndefined();
  expect(nextGridSort(undefined, "deviation")).toEqual(deviation);
  const values = [undefined, -0.51, 2.301, 0, -2.303, 0.51];
  expect(sortGridRows(values, deviation, v => v)).toEqual([-2.303, 2.301, -0.51, 0.51, 0, undefined]);
});
it("defaults only absent or invalid Monitor preferences and preserves explicit manual order", () => {
  for (const value of [undefined, {}, { column: "other", direction: "asc" }, { column: "ratio", direction: "absolute" }]) {
    expect(storedMonitorSort(value)).toEqual({ column: "deviation", direction: "absolute" });
  }
  expect(storedMonitorSort(null)).toBeUndefined();
  expect(storedMonitorSort({ column: "updated", direction: "desc" })).toEqual({ column: "updated", direction: "desc" });
});
it("sorts native numeric values including losses and zero, keeping missing values last in both directions", () => {
  const values = [undefined, 10, -2, 0, NaN, Infinity];
  expect(sortGridRows(values, { column: "net", direction: "asc" }, v => v)).toEqual([-2, 0, 10, undefined, NaN, Infinity]);
  expect(sortGridRows(values, { column: "net", direction: "desc" }, v => v)).toEqual([10, 0, -2, undefined, NaN, Infinity]);
  expect(values).toEqual([undefined, 10, -2, 0, NaN, Infinity]);
});
it("sorts absolute movements largest first, preserves signs and ties, and leaves missing values last", () => {
  const values = [undefined, 6, -9, 4, -4, 0, NaN, Infinity];
  expect(sortGridRows(values, { column: "daily", direction: "absolute" }, v => v)).toEqual([-9, 6, 4, -4, 0, undefined, NaN, Infinity]);
});
it("keeps manual order for ties and compares tickers naturally", () => {
  const rows = [{ id: "first", value: 5 }, { id: "second", value: 5 }];
  expect(sortGridRows(rows, { column: "value", direction: "desc" }, r => r.value).map(r => r.id)).toEqual(["first", "second"]);
  expect(sortGridRows(["AL10", "AL2", "BMA"], { column: "pair", direction: "asc" }, v => v)).toEqual(["AL2", "AL10", "BMA"]);
});
it("reorders a sorted visible projection without moving hidden records or changing record identities and fields", () => {
  const a = { id: "a", entry: 100 }, hidden = { id: "closed", entry: 123 }, b = { id: "b", entry: 50 }, c = { id: "c", entry: 75 };
  const rows = [a, hidden, b, c], result = reorderGridRows(rows, ["c", "b", "a"], "a", "c");
  expect(result).toEqual([a, hidden, c, b]);
  expect(result[1]).toBe(hidden); expect(result[2]).toBe(c); expect(result[3]).toBe(b);
  expect(rows).toEqual([a, hidden, b, c]);
  expect(reorderGridRows(rows, ["a", "b", "c"], "a", "c")).toEqual([b, hidden, c, a]);
});
it("rejects stale identities and duplicate visible records", () => {
  const rows = [{ id: "a" }, { id: "b" }];
  for (const ids of [["a", "missing"], ["a", "a"], ["b"]]) expect(() => reorderGridRows(rows, ids, "a", "b")).toThrow(/grilla cambió/);
});

describe("scoped grid preferences", () => {
  let root: Root, container: HTMLDivElement, preferences: ReturnType<typeof useGridColumns>;
  let sorting: ReturnType<typeof useMonitorSort>;
  type StorageListener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => void;
  let values: Record<string, unknown>, listeners: Set<StorageListener>;
  const key = (scope: string) => `RatioGridColumnsV1:${scope}:monitor`;
  const get = vi.fn(), set = vi.fn();
  function Probe({ scope }: { scope: string }) {
    preferences = useGridColumns(scope, "monitor", monitorColumns);
    sorting = useMonitorSort(scope);
    return null;
  }
  async function render(scope: string) { await act(async () => root.render(createElement(Probe, { scope }))); }
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    values = {}; listeners = new Set();
    get.mockReset().mockImplementation(async (k: string) => ({ [k]: values[k] }));
    set.mockReset().mockImplementation(async (next: Record<string, unknown>) => {
      Object.assign(values, next);
      for (const listener of listeners) listener(Object.fromEntries(Object.entries(next).map(([k, newValue]) => [k, { newValue }])), "local");
    });
    vi.stubGlobal("chrome", { storage: { local: { get, set }, onChanged: { addListener: (fn: StorageListener) => listeners.add(fn), removeListener: (fn: StorageListener) => listeners.delete(fn) } } });
    container = document.createElement("div"); root = createRoot(container);
  });
  afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it("merges a capital edit with another tab and preserves settings across delayed row moves", async () => {
    vi.stubGlobal("location", { origin: "https://matriz.cocos.xoms.com.ar" });
    let scanner!: ReturnType<typeof useScanner>;
    function ScannerProbe() {
      scanner = useScanner("a");
      return null;
    }
    await act(async () => root.render(createElement(ScannerProbe)));
    expect(scanner.ready).toBe(true);
    const finishMove = scanner.order;
    values["RatioCapitalV1:a"] = { otherPair: 500000 };
    await act(async () => scanner.change({ caps: { selectedPair: 50000 }, fx: "1500", enabled: true }));
    expect(values["RatioCapitalV1:a"]).toEqual({ otherPair: 500000, selectedPair: 50000 });
    await act(async () => finishMove());
    expect(scanner.sort).toBeUndefined();
    expect(scanner.options).toMatchObject({ enabled: true, fx: "1500", caps: { otherPair: 500000, selectedPair: 50000 } });
  });
  it("persists rapid sort changes in order, including manual, for the active account only", async () => {
    await render("a");
    expect(sorting.sort).toEqual({ column: "deviation", direction: "absolute" });
    expect(set).not.toHaveBeenCalled();
    await act(async () => {
      await Promise.all([sorting.change({ column: "pair", direction: "asc" }), sorting.change()]);
    });
    expect(set.mock.calls).toEqual([
      [{ "RatioMonitorSortV1:a": { column: "pair", direction: "asc" } }],
      [{ "RatioMonitorSortV1:a": null }],
    ]);
    await render("b");
    expect(sorting.sort).toEqual({ column: "deviation", direction: "absolute" });
    await render("a");
    expect(sorting.sort).toBeUndefined();
  });
  it("restores the confirmed sort and reports a failed write", async () => {
    await render("a");
    set.mockRejectedValueOnce(Error("disk"));
    await act(async () => sorting.change());
    expect(sorting.sort).toEqual({ column: "deviation", direction: "absolute" });
    expect(sorting.error).toMatch(/guardar/);
  });
  it("restores the last confirmed sort after consecutive failed writes and a failed read", async () => {
    await render("a");
    let rejectFirst!: (error: Error) => void;
    set.mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectFirst = reject; }))
      .mockRejectedValueOnce(Error("disk"));
    let first!: Promise<void>, second!: Promise<void>;
    await act(async () => { first = sorting.change({ column: "pair", direction: "asc" }); });
    await act(async () => { second = sorting.change({ column: "pair", direction: "desc" }); });
    expect(sorting.sort).toEqual({ column: "pair", direction: "desc" });
    get.mockRejectedValueOnce(Error("disk"));
    await act(async () => { rejectFirst(Error("disk")); await Promise.all([first, second]); });
    expect(sorting.sort).toEqual({ column: "deviation", direction: "absolute" });
    expect(sorting.error).toMatch(/guardar/);
  });
  it("restores the active account when returning before an earlier sort save is confirmed", async () => {
    await render("a");
    let finishRead!: () => void;
    get.mockImplementationOnce((key: string) => new Promise(resolve => {
      finishRead = () => resolve({ [key]: values[key] });
    }));
    let saving!: Promise<void>;
    await act(async () => { saving = sorting.change({ column: "updated", direction: "desc" }); });
    await render("b");
    expect(sorting.sort).toEqual({ column: "deviation", direction: "absolute" });
    await render("a");
    await act(async () => { finishRead(); await saving; });
    expect(sorting.ready).toBe(true);
    expect(sorting.sort).toEqual({ column: "updated", direction: "desc" });
  });
  it("responds immediately and restores confirmed columns when persistence fails", async () => {
    await render("a");
    let rejectSave!: (error: Error) => void;
    set.mockImplementation(() => new Promise((_, reject) => { rejectSave = reject; }));
    let saving!: Promise<void>;
    await act(async () => { saving = preferences.change("a", false); });
    expect(preferences.has("a")).toBe(false); expect(preferences.disabled).toBe(true);
    await act(async () => { rejectSave(Error("disk")); await saving; });
    expect(preferences.has("a")).toBe(true); expect(preferences.disabled).toBe(false); expect(preferences.error).toMatch(/guardar/);
  });
  it("applies the requested visibility idempotently while retaining changes from other tabs", async () => {
    await render("a");
    // Another tab already hid A and B after this picker was rendered.
    values[key("a")] = ["ratio", "daily", "updated"];
    await act(async () => preferences.change("a", false));
    expect(values[key("a")]).toEqual(["ratio", "daily", "updated"]);
    expect(preferences.has("a")).toBe(false); expect(preferences.has("b")).toBe(false);
    expect(Object.keys(values)).toEqual([key("a")]);
  });
  it("accepts the new account event while an old account write and new initial read are pending", async () => {
    let unlock!: () => Promise<void>;
    vi.stubGlobal("navigator", { locks: { request: (_name: string, save: () => Promise<void>) => new Promise<void>((resolve, reject) => { unlock = async () => { try { await save(); resolve(); } catch (e) { reject(e); } }; }) } });
    await render("a");
    let saving!: Promise<void>;
    await act(async () => { saving = preferences.change("a", false); });
    let resolveRead!: (value: Record<string, unknown>) => void;
    get.mockImplementation((k: string) => k === key("b") ? new Promise(resolve => { resolveRead = resolve; }) : Promise.resolve({ [k]: values[k] }));
    await render("b");
    await act(async () => { values[key("b")] = ["updated"]; for (const listener of listeners) listener({ [key("b")]: { newValue: ["updated"] } }, "local"); });
    expect(preferences.disabled).toBe(false); expect(preferences.has("updated")).toBe(true); expect(preferences.has("a")).toBe(false);
    await act(async () => { resolveRead({ [key("b")]: undefined }); await unlock(); await saving; });
    expect(preferences.disabled).toBe(false); expect(preferences.has("a")).toBe(false); expect(set).not.toHaveBeenCalled();
  });
  it("keeps pending account writes independent across an A to B to A round trip", async () => {
    const releases = new Map<string, () => Promise<void>>();
    const request = vi.fn((name: string, save: () => Promise<void>) => new Promise<void>((resolve, reject) => {
      releases.set(name, async () => { try { await save(); resolve(); } catch (error) { reject(error); } });
    }));
    vi.stubGlobal("navigator", { locks: { request } });
    await render("a"); let saveA!: Promise<void>, saveB!: Promise<void>;
    await act(async () => { saveA = preferences.change("a", false); });
    await render("b"); await act(async () => { saveB = preferences.change("b", false); });
    await render("a"); expect(preferences.disabled).toBe(true);
    await act(async () => preferences.change("daily", false));
    expect(request).toHaveBeenCalledTimes(2);
    await act(async () => { await releases.get(key("b"))!(); await saveB; });
    expect(preferences.disabled).toBe(true);
    await act(async () => { await releases.get(key("a"))!(); await saveA; });
    expect(preferences.disabled).toBe(false); expect(preferences.has("a")).toBe(false); expect(preferences.has("daily")).toBe(true);
  });
});
