// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { IntradayChart, IntradayChartButton, intradayPoints } from "./IntradayChart";
import type { RatioInstrument } from "./model";

const call = vi.fn(), dispose = vi.fn();
vi.mock("../optionsSimulator/market", () => ({ MarketReader: class { call = call; dispose = dispose; } }));

const a: RatioInstrument = { id: "a", symbol: "AL30", market: "bm", settlement: "2", currency: "ARS" };
const b: RatioInstrument = { ...a, id: "b", symbol: "AL30D", currency: "USD" };
const c: RatioInstrument = { ...a, id: "c", symbol: "D30N6" };
const first = Date.parse("2026-11-25T14:00:00Z");
const next = first + 300000, third = next + 300000;
const pair = { a, b, c: { ...c, priceFactor: .01 } };
const history = {
  a: { points: [{ at: first, value: 78000 }, { at: first + 30000, value: 80000 }, { at: next, value: 82000 }, { at: third, value: 80000 }] },
  b: { points: [{ at: first + 10000, value: 50 }, { at: next, value: 50 }] },
  c: { points: [{ at: first, value: 150000 }, { at: next, value: 0 }, { at: third, value: 150000 }] },
};

afterEach(() => { vi.unstubAllGlobals(); call.mockReset(); dispose.mockClear(); });

it("uses the last sample in each five-minute interval, scales C, and preserves gaps", () => {
  const rows = intradayPoints(pair, history, {
    a: new Map([[first, { at: first + 15000, value: 70000 }]]),
    b: new Map([[next, { at: next + 1000, value: 40 }]]),
  });
  expect(rows[0]).toMatchObject({ at: first, ratio: 1600, reference: 1500 });
  expect(rows[0].spread).toBeCloseTo(6.666667);
  expect(rows[1]).toEqual({ at: next, ratio: 1640, reference: undefined, spread: undefined });
  expect(rows[2]).toEqual({ at: third, ratio: undefined, reference: 1500, spread: undefined });
  expect(intradayPoints({ a, b, c: { ...c, priceFactor: 1 } }, history)[0].reference).toBe(150000);
  expect(intradayPoints({ a, b, c }, history)[0]).toMatchObject({ reference: undefined, spread: undefined });
  expect(intradayPoints({ a: b, b: a }, history)[0].ratio).toBeCloseTo(0.000625);
  const provisional = { ...history, b: { points: history.b.points.map(point => ({ ...point, provisional: true as const })) } };
  expect(intradayPoints(pair, provisional, { b: new Map([[next, { at: next + 1000, value: 40 }]]) })[1].ratio).toBe(2050);
  const differentMinute = { ...history, b: { points: [{ at: first + 240000, value: 40 }] } };
  expect(intradayPoints(pair, differentMinute)[0].spread).toBeCloseTo(33.333333);
});

it("opens the intraday view for A/B and the comparison and spread views for A/B with C", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const prototype = HTMLDialogElement.prototype;
  const showModal = Object.getOwnPropertyDescriptor(prototype, "showModal");
  const close = Object.getOwnPropertyDescriptor(prototype, "close");
  if (!showModal) Object.defineProperty(prototype, "showModal", { configurable: true, value(this: HTMLDialogElement) { this.open = true; } });
  if (!close) Object.defineProperty(prototype, "close", { configurable: true, value(this: HTMLDialogElement) { this.open = false; } });
  call.mockImplementation((method: string) => Promise.resolve(method === "ratioIntradayQuotes"
    ? { revision: 1, start: Date.parse("2026-11-25T03:00:00Z"), connected: true, points: {} }
    : { revision: 1, series: history }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<><IntradayChartButton pair={{ a, b }} /><IntradayChartButton pair={pair} /></>));
    expect(call).not.toHaveBeenCalled();
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Ver intradiario de MEP AL30"]')!.click());
    const simpleDialog = document.querySelector("dialog[open]")!;
    expect(call).toHaveBeenCalledWith("ratioIntradayHistory", { ids: ["a", "b"], refresh: false });
    expect(simpleDialog.querySelector(".ct-intraday-views")).toBeNull();
    expect(simpleDialog.querySelector(".ct-intraday-line-ratio strong")?.textContent).toBe("1.640,00");
    await act(async () => simpleDialog.querySelector("button")!.click());
    expect(document.querySelector("dialog")).toBeNull();
    expect(dispose).toHaveBeenCalledOnce();
    call.mockClear();
    dispose.mockClear();

    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Comparar MEP AL30 con D30N6"]')!.click());
    const dialog = document.querySelector("dialog[open]")!;
    expect(call).toHaveBeenCalledWith("ratioIntradayHistory", { ids: ["a", "b", "c"], refresh: false });
    expect(dialog.querySelector(".ct-intraday-legend")?.textContent).toContain("D30N6");
    expect(dialog.querySelector(".ct-intraday-legend .ct-intraday-line-reference strong")?.textContent).toBe("1.500,00");
    await act(async () => [...dialog.querySelectorAll("button")].find(button => button.textContent === "Brecha %")!.click());
    expect(dialog.querySelector(".ct-intraday-legend strong")?.textContent).toMatch(/6,67\s*%/);
    expect(dialog.querySelector(".ct-intraday-zero")).toBeNull();
    expect(call.mock.calls.filter(([method]) => method === "ratioIntradayHistory")).toHaveLength(1);
    await act(async () => dialog.dispatchEvent(new Event("cancel", { cancelable: true, bubbles: true })));
    expect(document.querySelector("dialog")).toBeNull();
    expect(dispose).toHaveBeenCalledOnce();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    if (!showModal) Reflect.deleteProperty(prototype, "showModal");
    if (!close) Reflect.deleteProperty(prototype, "close");
  }
});

it.each([[4, 6], [-6, -4], [-2, 2]])("uses the visible spread bounds (%s to %s) with a margin", async (low, high) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const start = Date.parse("2026-11-25T03:00:00Z");
  call.mockImplementation((method: string) => Promise.resolve(method === "ratioIntradayQuotes"
    ? { revision: 1, start, connected: true, points: {} }
    : { revision: 1, series: { ...history, c: { points: [
      { at: first, value: 160000 / (1 + low / 100) },
      { at: next, value: 164000 / (1 + high / 100) },
    ] } } }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<IntradayChart pair={pair} view="spread" />));
    const ticks = [...host.querySelectorAll(".ct-intraday-axis-left")].map(node => Number(node.textContent?.replace(",", ".").replace("%", "").trim()));
    const margin = (high - low) * 0.08;
    expect(ticks[0]).toBeCloseTo(low - margin);
    expect(ticks.at(-1)).toBeCloseTo(high + margin);
    expect(!!host.querySelector(".ct-intraday-zero")).toBe(low < 0 && high > 0);
    expect(host.querySelector(".ct-intraday-axis-right")).toBeNull();
    expect(host.querySelector("svg .ct-intraday-line-ratio")).toBeNull();
  } finally {
    await act(async () => root.unmount()); host.remove();
  }
});

it("keeps Hoy empty without quotes and shows available history in 2D", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const today = Date.parse("2026-11-26T03:00:00Z");
  const earlier = Object.fromEntries(Object.entries(history).map(([id, { points }]) => [id, {
    points: [...points.map(point => ({ ...point, at: point.at - 86400000 })), ...points],
  }]));
  call.mockImplementation((method: string) => Promise.resolve(method === "ratioIntradayQuotes"
    ? { revision: 1, start: today, connected: true, points: {} }
    : { revision: 1, series: earlier }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<IntradayChart pair={pair} view="dollar-spread" inWidget />));
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Rango de ruedas del gráfico"] button')];
    const previous = buttons[3], current = buttons[4];
    expect(current.textContent).toBe("Hoy");
    expect(current.getAttribute("aria-pressed")).toBe("true");
    expect(previous.title).toContain("25/11");
    expect(host.querySelector("svg[role=img]")).toBeNull();
    expect(host.textContent).toContain("Sin cotizaciones coincidentes para esta rueda.");
    await act(async () => previous.click());
    expect(previous.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector(".ct-intraday-axis-left")?.textContent).toContain("%");
    expect(host.querySelector(".ct-intraday-axis-right")?.textContent).not.toContain("%");
    expect(host.querySelector(".ct-intraday-legend .ct-intraday-line-spread strong")?.textContent).toMatch(/6,67\s*%/);
    await act(async () => current.click());
    expect(current.getAttribute("aria-pressed")).toBe("true");
    expect(host.querySelector(".ct-intraday-legend .ct-intraday-line-ratio strong")?.textContent).toBe("—");
    expect(host.querySelector(".ct-intraday-legend .ct-intraday-line-spread strong")?.textContent).toBe("—");
    expect(host.querySelector(".ct-intraday-axis-left")).toBeNull();
  } finally {
    await act(async () => root.unmount()); host.remove();
  }
});

it("keeps reference quotes outside A/B hours in selected comparison sessions", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const start = Date.parse("2026-11-25T03:00:00Z");
  const day = 86400000;
  const points = (times: number[], value: number) => ({ points: times.map(at => ({ at, value })) });
  call.mockImplementation((method: string) => Promise.resolve(method === "ratioIntradayQuotes"
    ? { revision: 1, start, connected: true, points: {} }
    : { revision: 1, series: {
      a: points([first - day, first], 80000),
      b: points([first - day, first], 50),
      c: { points: [
        { at: first - day - 300000, value: 140000 }, { at: first, value: 150000 }, { at: next, value: 170000 },
      ] },
    } }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<IntradayChart pair={pair} view="comparison" />));
    const latestReference = () => host.querySelector(".ct-intraday-legend .ct-intraday-line-reference strong")?.textContent;
    expect(latestReference()).toBe("1.700,00");
    const twoDays = [...host.querySelectorAll("button")].find(button => button.textContent === "2D")!;
    await act(async () => twoDays.click());
    expect(twoDays.getAttribute("aria-pressed")).toBe("true");
    expect(latestReference()).toBe("1.700,00");
    expect(host.querySelector("svg .ct-intraday-line-reference path")?.getAttribute("d")?.match(/[ML]/g)).toHaveLength(3);
  } finally {
    await act(async () => root.unmount()); host.remove();
  }
});

it.each([true, false])("shows cumulative intraday ranges through the latest session (quotes today: %s)", async hasToday => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const sessions = ["24", "25", "26", "27", "30"].map(day => Date.parse(`2026-11-${day}T14:00:00Z`));
  const today = Date.parse(hasToday ? "2026-11-30T03:00:00Z" : "2026-12-01T03:00:00Z");
  const points = (value: number, latestValue: number) => sessions.flatMap((at, index) => index < 4 ? [
    { at, value }, { at: at + 300000, value },
  ] : hasToday ? [] : [{ at, value: latestValue }]);
  call.mockImplementation((method: string) => Promise.resolve(method === "ratioIntradayQuotes"
    ? { revision: 1, start: today, connected: true, points: hasToday ? {
      a: { at: sessions[4], value: 85000 }, b: { at: sessions[4], value: 50 },
    } : {} }
    : { revision: 1, series: { a: { points: points(80000, 85000) }, b: { points: points(50, 50) } } }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<IntradayChart pair={{ a, b }} inWidget />));
    const path = () => host.querySelector("svg .ct-intraday-line-ratio path")?.getAttribute("d");
    const latest = () => host.querySelector(".ct-intraday-line-ratio strong")?.textContent;
    expect(path()?.match(/M/g) ?? []).toHaveLength(hasToday ? 1 : 0);
    const buttons = [...host.querySelectorAll<HTMLButtonElement>(".ct-intraday-days button")];
    for (const [index, button] of buttons.entries()) {
      await act(async () => button.click());
      expect(button.getAttribute("aria-pressed")).toBe("true");
      expect(path()?.match(/M/g) ?? []).toHaveLength(!hasToday && index === 4 ? 0 : 5 - index);
      expect(path()?.match(/L/g) ?? []).toHaveLength(4 - index);
      expect(latest()).toBe(!hasToday && index === 4 ? "—" : "1.700,00");
    }
    expect(call.mock.calls.filter(([method]) => method === "ratioIntradayHistory")).toHaveLength(1);
  } finally {
    await act(async () => root.unmount()); host.remove();
  }
});

it.each([true, false])("keeps the latest two wheels even across midnight (paired prior wheel: %s)", async priorPaired => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const today = Date.parse("2026-11-27T03:00:00Z");
  const prior = today - 300000, older = prior - 86400000;
  const points = (times: number[], value: number) => ({ points: times.map(at => ({ at, value })) });
  call.mockImplementation((method: string) => Promise.resolve(method === "ratioIntradayQuotes"
    ? { revision: 1, start: today, connected: true, points: {} }
    : { revision: 1, series: {
      a: points([older, prior, today], 80000), b: points(priorPaired ? [older, prior, today] : [older, today], 50),
    } }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<IntradayChart pair={{ a, b }} inWidget />));
    const control = host.querySelectorAll<HTMLButtonElement>(".ct-intraday-days button")[3];
    await act(async () => control.click());
    expect(control.title).toBe("26/11–27/11");
    expect([...host.querySelectorAll(".ct-intraday-axis-time")].map(node => node.textContent)).toEqual(["26/11", "27/11"]);
    const series = host.querySelector("svg .ct-intraday-line-ratio")!;
    expect(series.querySelector("path")?.getAttribute("d")?.match(/M/g)).toHaveLength(priorPaired ? 2 : 1);
    expect(series.querySelectorAll("circle")).toHaveLength(priorPaired ? 2 : 1);
  } finally {
    await act(async () => root.unmount()); host.remove();
  }
});

it("keeps today selectable when there are no quotes for any session", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const start = Date.parse("2026-11-26T03:00:00Z");
  call.mockImplementation((method: string) => Promise.resolve(method === "ratioIntradayQuotes"
    ? { revision: 1, start, connected: true, points: {} }
    : { revision: 1, series: { a: { points: [] }, b: { points: [] } } }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<IntradayChart pair={{ a, b }} inWidget />));
    const buttons = [...host.querySelectorAll<HTMLButtonElement>('[aria-label="Rango de ruedas del gráfico"] button')];
    expect(buttons.map(button => button.textContent)).toEqual(["5D", "4D", "3D", "2D", "Hoy"]);
    expect(buttons.filter(button => !button.disabled)).toEqual([buttons[4]]);
    expect(buttons[4].getAttribute("aria-pressed")).toBe("true");
    expect(host.textContent).toContain("Sin cotizaciones coincidentes para esta rueda.");
  } finally {
    await act(async () => root.unmount()); host.remove();
  }
});

it("reloads history as late instruments enter the same market catalogue", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  let catalogReady = false;
  const start = Date.parse("2026-11-25T03:00:00Z");
  call.mockImplementation((method: string) => Promise.resolve(method === "ratioIntradayQuotes"
    ? { revision: 1, start, connected: true, available: catalogReady ? ["a", "b"] : ["a"], points: {} }
    : { revision: 1, series: { a: history.a, b: catalogReady ? history.b : { points: [], issue: "Instrumento no disponible en el catálogo" } } }));
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<IntradayChart pair={{ a, b }} inWidget />));
    expect(host.textContent).toContain("Instrumento no disponible en el catálogo");
    catalogReady = true;
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(host.querySelector('[aria-label="Gráfico intradiario de MEP AL30"]')).not.toBeNull();
    expect(host.textContent).not.toContain("Instrumento no disponible en el catálogo");
    expect(call.mock.calls.filter(([method]) => method === "ratioIntradayHistory")).toHaveLength(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
  }
});

it("fills a closed MEP gap from history in the same widget and leaves a real gap visible", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.setSystemTime(third + 30000);
  const start = Date.parse("2026-11-25T03:00:00Z");
  const fourth = third + 300000, fifth = fourth + 300000;
  const sixth = fifth + 300000;
  const series = {
    a: { points: [{ at: first, value: 80000 }, { at: next, value: 82000 }] },
    b: { points: [{ at: first, value: 50 }, { at: next, value: 50 }] },
  };
  let quotes = { a: { at: third + 1000, value: 83000 }, b: series.b.points[1] };
  let attempts = 0;
  call.mockImplementation(async (method: string, params: { gap?: { from: number; to: number } }) => {
    if (method === "ratioIntradayQuotes") return { revision: 1, start, connected: true, points: quotes };
    if (!params.gap) return { revision: 1, series };
    if (params.gap.from === fifth) return { revision: 1, series: { a: { points: [] }, b: { points: [] } } };
    const points = (value: number) => ({ points: [{ at: third + 60000, value }] });
    const leg = ++attempts <= 2 ? { points: [], issue: "Histórico no disponible (HTTP 503)" } : points(50);
    return { revision: 1, series: { a: points(83200), b: leg } };
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const path = () => host.querySelector("svg .ct-intraday-line-ratio path")?.getAttribute("d");
  const requests = () => call.mock.calls.filter(([method]) => method === "ratioIntradayHistory");
  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  try {
    await act(async () => root.render(<IntradayChart pair={{ a, b }} inWidget />));
    expect(path()?.match(/M/g)).toHaveLength(1);
    expect(requests()).toHaveLength(1);

    vi.setSystemTime(fourth + 30000);
    quotes = { a: { at: fourth + 1000, value: 82500 }, b: { at: fourth + 1000, value: 50 } };
    await advance(2000);
    const chart = host.querySelector("svg");
    expect(path()?.match(/M/g)).toHaveLength(2);
    await advance(2000);
    expect(requests()).toHaveLength(2);
    expect(requests()[1][1]).toMatchObject({ ids: ["a", "b"], gap: { from: third, to: fourth } });
    expect(path()?.match(/M/g)).toHaveLength(2);
    await advance(30000);
    expect(requests()).toHaveLength(2);

    await advance(32000);
    expect(requests()).toHaveLength(3);
    await advance(60000);
    expect(requests()).toHaveLength(3);
    await advance(62000);
    expect(requests()).toHaveLength(4);
    expect(host.querySelector("svg")).toBe(chart);
    expect(path()?.match(/M/g)).toHaveLength(1);
    expect(path()?.match(/L/g)).toHaveLength(3);
    expect(host.querySelector(".ct-intraday-line-ratio strong")?.textContent).toBe("1.650,00");

    vi.setSystemTime(fifth + 30000);
    quotes = { ...quotes, a: { at: fifth + 1000, value: 82900 } };
    await advance(4000);
    expect(requests()).toHaveLength(4);

    vi.setSystemTime(sixth + 30000);
    quotes = { a: { at: sixth + 1000, value: 83000 }, b: { at: sixth + 1000, value: 50 } };
    await advance(2000);
    await advance(4000);
    await advance(300000);
    expect(requests()).toHaveLength(7);
    expect(requests()[5][1]).toMatchObject({ gap: { from: fifth, to: sixth } });
    expect(path()?.match(/M/g)).toHaveLength(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
  }
});

it("recovers a closed MEP interval without a newer paired quote or a remount", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.setSystemTime(third + 1000);
  const start = Date.parse("2026-11-25T03:00:00Z");
  const fourth = third + 300000;
  const initial = {
    a: { points: [{ at: first, value: 80000 }, { at: next, value: 82000 }] },
    b: { points: [{ at: first, value: 50 }, { at: next, value: 50 }] },
  };
  const quotes = { a: { at: third + 1000, value: 82500 }, b: initial.b.points[1] };
  let attempts = 0;
  call.mockImplementation(async (method: string, params: { gap?: { from: number; to: number } }) => {
    if (method === "ratioIntradayQuotes") return { revision: 1, start, connected: true, points: quotes };
    if (!params.gap) return { revision: 1, series: initial };
    return { revision: 1, series: {
      a: { points: [{ at: third + 60000, value: 82700 }] },
      b: { points: ++attempts <= 2 ? [] : [{ at: third + 60000, value: 50 }] },
    } };
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  const latest = () => host.querySelector(".ct-intraday-line-ratio strong")?.textContent;
  try {
    await act(async () => root.render(<IntradayChart pair={{ a, b }} inWidget />));
    const svg = host.querySelector("svg");
    expect(latest()).toBe("1.640,00");
    await advance(4000);
    expect(attempts).toBe(0);

    vi.setSystemTime(fourth + 1000);
    await advance(2000);
    expect(attempts).toBe(1);
    expect(call).toHaveBeenCalledWith("ratioIntradayHistory", { ids: ["a", "b"], gap: { from: third, to: fourth } });
    await advance(60000);
    expect(attempts).toBe(2);
    expect(latest()).toBe("1.640,00");
    await advance(120000);
    expect(attempts).toBe(3);
    expect(host.querySelector("svg")).toBe(svg);
    expect(latest()).toBe("1.654,00");
    expect(svg?.querySelector(".ct-intraday-line-ratio path")?.getAttribute("d")?.match(/L/g)).toHaveLength(2);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
  }
});

it("requests separated gaps individually and spaces the reads", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  const fourth = third + 300000, fifth = fourth + 300000;
  vi.setSystemTime(fifth + 30000);
  const start = Date.parse("2026-11-25T03:00:00Z");
  const leg = (value: number) => ({ points: [first, third, fifth].map(at => ({ at, value })) });
  const empty = { points: [] };
  call.mockImplementation(async (method: string, params: { gap?: { from: number; to: number } }) => {
    if (method === "ratioIntradayQuotes") return { revision: 1, start, connected: true, points: {} };
    return { revision: 1, series: params.gap ? { a: empty, b: empty } : { a: leg(82000), b: leg(50) } };
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const requests = () => call.mock.calls.flatMap(([method, params]) => method === "ratioIntradayHistory" && params.gap ? [params.gap] : []);
  const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
  try {
    await act(async () => root.render(<IntradayChart pair={{ a, b }} inWidget />));
    await advance(2000);
    expect(requests()).toEqual([{ from: fourth, to: fifth }]);
    await advance(8000);
    expect(requests()).toHaveLength(1);
    await advance(2000);
    expect(requests()).toEqual([{ from: fourth, to: fifth }, { from: next, to: third }]);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
  }
});

it("recovers the first observed MEP interval without querying before the first market input", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.useFakeTimers();
  vi.setSystemTime(next + 1000);
  const start = Date.parse("2026-11-25T03:00:00Z");
  const cOnly = { points: [{ at: first - 600000, value: 150000 }] };
  call.mockImplementation(async (method: string, params: { gap?: { from: number; to: number } }) => {
    if (method === "ratioIntradayQuotes") return { revision: 1, start, connected: true,
      points: { a: { at: first, value: 80000 } } };
    const points = (value: number) => ({ points: [{ at: first + 60000, value }] });
    return { revision: 1, series: params.gap ? { a: points(82000), b: points(50) } : { a: { points: [] }, b: { points: [] }, c: cOnly } };
  });
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<IntradayChart pair={pair} inWidget />));
    expect(host.querySelector("svg")).toBeNull();
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(call).toHaveBeenCalledWith("ratioIntradayHistory", { ids: ["a", "b"], gap: { from: first, to: next } });
    expect(host.querySelector(".ct-intraday-line-ratio strong")?.textContent).toBe("1.640,00");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.useRealTimers();
  }
});
