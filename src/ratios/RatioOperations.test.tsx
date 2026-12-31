// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import RatioOperations from "./RatioOperations";
import type { ReadDailyHistory } from "./dailyRatioHistory";
import { emptyBook, type RatioOperation, type TradingBook, type TradingInstrument } from "./trading";
import { tradingStorageKey } from "./tradingStorage";

const { scope, market } = vi.hoisted(() => {
  const scope = "a".repeat(64);
  return { scope, market: {
    context: { storageScope: scope, connected: false }, quotes: {}, referenceFactors: {},
    search: async () => [], verify: async () => {},
  } };
});
vi.mock("./tradingMarket", () => ({ useRatioMarket: () => market }));

const instrument = (symbol: string): TradingInstrument => ({ id: symbol, symbol, market: "bm", currency: "ARS",
  settlement: "2", cfi: "ESXXXX", amountFactor: 1, quantityStep: 1, quantityUnit: "unidades" });
const a = instrument("BMA"), b = instrument("GGAL");
const spot: TradingInstrument = { ...instrument("DLR/SPOT"), id: "rx_DDF_DLR_SPOT", market: "rx", cfi: "MRIXXX",
  settlement: "Referencia", priceFactor: 1, monitorOnly: true };

it.each([
  ["light", false], ["dark", false], ["light", true], ["dark", true],
] as const)("keeps opening and editing actions in their own places in %s (reference C: %s)", async (theme, withReference) => {
  const c = withReference ? spot : undefined;
  const operation: RatioOperation = { id: "saved", openedAt: "2026-01-12T14:00:00.000Z", direction: 1, commission: 0.2, fx: 1,
    targetRatio: null, reference: c && { instrument: c, entry: 1500 }, legs: [
      { instrument: a, side: 1, quantity: 100, entry: 100, factor: 1, step: 1, ddmm: 0, exits: [] },
      { instrument: b, side: -1, quantity: 200, entry: 50, factor: 1, step: 1, ddmm: 0, exits: [] },
    ] };
  const key = tradingStorageKey(scope);
  const stored: Record<string, TradingBook> = { [key]: { ...emptyBook(), schema: withReference ? 4 : 2, revision: "test", watchDefaults: 1,
    watch: [{ id: "pair", a, b, c }], operations: [operation] } };
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("chrome", { storage: {
    local: { get: async (key: string) => ({ [key]: stored[key] }), set: async (values: Record<string, TradingBook>) => Object.assign(stored, values) },
    onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
  } });
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request: (_key: string, run: () => unknown) => run() } });
  const host = document.createElement("div");
  host.className = "ct-free-settings-panel";
  host.dataset.colorScheme = theme;
  document.body.append(host);
  const root = createRoot(host);
  const click = (selector: string) => act(async () => host.querySelector<HTMLButtonElement>(selector)!.click());
  const commission = () => host.querySelector<HTMLInputElement>('[aria-label="Comisión %"]')!;
  const changeCommission = (value: string) => act(async () => {
    const input = commission();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });

  try {
    await act(async () => root.render(<RatioOperations active />));
    await click(".ro-monitor-operation");
    const actions = ".ro-entry-costs > .ro-entry-footer";
    expect([...host.querySelectorAll(`${actions} > button`)].map(button => button.textContent)).toEqual(["Abrir operación", "Volver al monitor"]);
    await click(`${actions} > button[type=button]`);
    await click(".ro-steps > button:last-child");
    await click('[aria-label="Editar"]');

    const footer = host.querySelector(actions);
    expect([...footer!.querySelectorAll("button")].map(button => button.textContent)).toEqual(["Guardar cambios", "Cancelar edición"]);
    expect(footer!.previousElementSibling?.textContent).toContain(withReference ? "Fecha/hora de apertura" : "Ratio ≥ objetivo");
    await changeCommission("0.75");
    await click(`${actions} > button[type=button]`);
    expect(stored[key].operations[0].commission).toBe(0.2);
    await click('[aria-label="Editar"]');
    expect(commission().value).toBe("0.2");
    await changeCommission("0.5");
    await click(`${actions} > button[type=submit]`);
    expect(stored[key].operations[0]).toMatchObject({ id: "saved", commission: 0.5 });
  } finally {
    await act(async () => root.unmount());
    host.remove();
    Reflect.deleteProperty(navigator, "locks");
    vi.unstubAllGlobals();
  }
});

it.each([
  ["light", true], ["dark", true], ["light", false], ["dark", false],
] as const)("usa las mismas bandas desde la fila, Histórico y el indicador en %s (conexión inicial: %s)", async (theme, connected) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const tradedAt = Date.parse("2026-12-29T15:00:00Z");
  vi.spyOn(Date, "now").mockReturnValue(tradedAt);
  const days = ["2026-09-01", "2026-10-02", "2026-11-02", "2026-11-30", "2026-12-28"].map(day => Date.parse(day));
  const series = (values: number[]) => ({ points: days.map((day, index) => ({ day, value: values[index] })) });
  const data = { BMA: series([165, 169, 165, 169, 160]), GGAL: series(days.map(() => 100)) };
  const readHistory = vi.fn<ReadDailyHistory>(async ({ from, to, exact }) => Object.fromEntries(
    Object.entries(data).map(([id, { points }]) => [id, { points: points.filter(p => (!exact || p.day >= from) && p.day <= to) }])));
  const originalMarket = { ...market };
  Object.assign(market, { context: { storageScope: scope, connected, contextId: "market" }, readHistory,
    quotes: { BMA: { last: 161 }, GGAL: { last: 100 } } });
  const stored: Record<string, unknown> = {
    [tradingStorageKey(scope)]: { ...emptyBook(), schema: 2, revision: "test", watchDefaults: 1, watch: [{ id: "pair", a, b }] },
    [`RatioMonitorBandsV1:${scope}`]: { mode: "static", months: 3 },
  };
  vi.stubGlobal("chrome", { storage: {
    local: { get: async (key: string) => ({ [key]: stored[key] }) },
    onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
  } });
  const host = document.createElement("div");
  host.className = "ct-free-settings-panel";
  host.dataset.colorScheme = theme;
  document.body.append(host);
  const root = createRoot(host);
  const click = (selector: string) => act(async () => host.querySelector<HTMLElement>(selector)!.click());
  const levels = () => [...host.querySelectorAll("[data-band-label]")].map(node => node.textContent);
  try {
    const render = () => act(async () => root.render(<RatioOperations active />));
    await render();
    await click(".ro-ratio");
    if (connected) {
      expect(readHistory.mock.calls.map(([request]) => request.exact)).toEqual([undefined, true]);
    }
    if (!connected) {
      await click('[aria-label="Rango histórico"] button:last-of-type');
      const from = host.querySelector<HTMLInputElement>('input[name="from"]')!;
      from.focus();
      from.value = "2026-10-07";
      Object.assign(market.context, { connected: true, contextId: "reconnected" });
      await render();
      expect(document.activeElement === from).toBe(true);
      expect(from.value).toBe("2026-10-07");
      await click('[aria-label="Rango histórico"] button:last-of-type');
    }
    const row = levels();
    // Four September–November closes at 65% and 69%. December is visible only.
    expect(row).toEqual(["+2σ 71%", "+1σ 69%", "Media 67%", "−1σ 65%", "−2σ 63%"]);
    expect(host.querySelector(".ro-deviation-chip")).toBeNull();
    expect(host.querySelector(".ct-ratio-history-in-progress")).toBeNull();
    market.quotes = { BMA: { last: 161, tradedAt }, GGAL: { last: 100, tradedAt } };
    await render();
    expect(host.querySelector(".ct-ratio-history-in-progress")).toBeTruthy();
    expect(host.querySelector(".ro-deviation-chip")?.textContent).toBe("−3,00σ");
    expect(host.querySelector(".ro-deviation-chip")?.getAttribute("title")).toContain("-3,00σ · 4 cierres");
    expect(levels()).toEqual(row);
    await click(".ro-deviation-chip");
    expect(levels()).toEqual(row);
    await click(".ct-ratio-history-close");
    await click(".ro-history-button");
    expect(levels()).toEqual(row);
    const reads = readHistory.mock.calls.length;
    market.quotes = { BMA: { last: 167, tradedAt }, GGAL: { last: 100, tradedAt } };
    await render();
    expect(host.querySelector(".ro-deviation-chip")?.textContent).toBe("0,00σ");
    expect(host.querySelector(".ro-deviation-chip circle")?.getAttribute("cx")).toBe("61");
    expect(levels()).toEqual(row);
    expect(readHistory).toHaveBeenCalledTimes(reads);
    // Reopening the same pair after Matriz corrects both the sample and the latest close.
    data.BMA = series([166, 170, 166, 170, 163]);
    vi.spyOn(Date, "now").mockReturnValue(tradedAt + 310_000);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    await click(".ro-ratio");
    expect(levels()[2]).toBe("Media 68%");
    await act(async () => {
      host.querySelector(".ct-ratio-history-plot svg")!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true }));
    });
    expect(host.querySelector(".ct-ratio-history-point")?.textContent).toContain("63%");
    expect(readHistory.mock.calls.at(-1)?.[0].exact).toBe(true);
    const beforeSwitch = readHistory.mock.calls.length;
    await click('[aria-label="Tipo de bandas"] button:last-of-type');
    const prior = readHistory.mock.calls.slice(beforeSwitch);
    expect(prior.length).toBeGreaterThan(0);
    expect(prior.every(([request]) => request.older || request.to < Date.parse("2026-09-29"))).toBe(true);
    await click(".ct-ratio-history-close");
    market.context.connected = false;
    await render();
    await click(".ro-ratio");
    await click('[aria-label="Rango histórico"] button:first-of-type');
    market.context.connected = true;
    await render();
    expect(host.querySelector('[aria-label="Rango histórico"] button[aria-pressed=true]')?.textContent).toBe("1 mes");
    expect(host.querySelector(".ct-ratio-history")?.textContent).not.toContain("Muestra de la señal");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    Object.assign(market, originalMarket);
    Reflect.deleteProperty(market, "readHistory");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

it.each(["light", "dark"])("abre en tres meses en %s si el Monitor no tiene una banda", async theme => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-12-28T15:00:00Z"));
  const day = Date.UTC(2026, 10, 12);
  const readHistory: ReadDailyHistory = async ({ ids, from }) => Object.fromEntries(ids.map(id => [id, {
    points: from > day ? [] : [{ day, value: id === a.id ? 161 : 100 }],
  }]));
  const originalMarket = { ...market };
  Object.assign(market, { context: { storageScope: scope, connected: true, contextId: "market" }, readHistory });
  const stored: Record<string, unknown> = {
    [tradingStorageKey(scope)]: { ...emptyBook(), schema: 2, revision: "test", watchDefaults: 1, watch: [{ id: "pair", a, b }] },
    [`RatioMonitorBandsV1:${scope}`]: { mode: "static", months: 1 },
  };
  vi.stubGlobal("chrome", { storage: {
    local: { get: async (key: string) => ({ [key]: stored[key] }) },
    onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
  } });
  const host = document.createElement("div");
  host.className = "ct-free-settings-panel";
  host.dataset.colorScheme = theme;
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<RatioOperations active />));
    await act(async () => host.querySelector<HTMLButtonElement>(".ro-history-button")!.click());
    expect(host.querySelector('[aria-label="Rango histórico"] button[aria-pressed=true]')?.textContent).toBe("3 meses");
    expect(host.querySelector(".ct-ratio-history-point")?.textContent).toContain("12 nov 2026 · 61%");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    Object.assign(market, originalMarket);
    Reflect.deleteProperty(market, "readHistory");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});

const rolloverCases = (["light", "dark"] as const).flatMap(theme =>
  (["static", "moving"] as const).flatMap(mode =>
    (["a tiempo", "al operar", "con caché vigente", "tras la primera relectura", "al retomar con rueda iniciada", "sin desvío"] as const)
      .map(timing => [theme, mode, timing] as const)));

it.each(rolloverCases)("actualiza la rueda en Histórico abierto en %s con bandas %s (cierre %s)", async (theme, mode, timing) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const visibility = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const beforeMidnight = Date.parse("2026-11-30T23:59:59-03:00");
  const nextTrade = timing === "con caché vigente" ? beforeMidnight + 60_000 : Date.parse("2026-12-01T11:00:00-03:00");
  const clock = vi.spyOn(Date, "now").mockReturnValue(beforeMidnight);
  const days = Array.from({ length: 92 }, (_, offset) => Date.UTC(2026, 8, 1 + offset));
  const closedDay = Date.UTC(2026, 10, 30);
  let closeAvailable = timing === "a tiempo";
  const readHistory = vi.fn<ReadDailyHistory>(async ({ ids, from, to, exact }) => Object.fromEntries(ids.map(id => [id, {
    points: days.flatMap((day, i) => day > to || (exact && day < from) || (day === closedDay && !closeAvailable) ? [] : [{
      day, value: id === a.id ? day === closedDay || (timing === "sin desvío" && day >= Date.UTC(2026, 10, 1)) ? 162 : 150 + i % 13 : 100,
    }]),
  }])));
  const originalMarket = { ...market };
  Object.assign(market, { context: { storageScope: scope, connected: true, contextId: "market" }, readHistory,
    quotes: { [a.id]: { last: 161, tradedAt: beforeMidnight }, [b.id]: { last: 100, tradedAt: beforeMidnight } } });
  const stored: Record<string, unknown> = {
    [tradingStorageKey(scope)]: { ...emptyBook(), schema: 2, revision: "test", watchDefaults: 1, watch: [{ id: "pair", a, b }] },
    [`RatioMonitorBandsV1:${scope}`]: { mode, months: 1 },
  };
  vi.stubGlobal("chrome", { storage: {
    local: { get: async (key: string) => ({ [key]: stored[key] }) },
    onChanged: { addListener: vi.fn(), removeListener: vi.fn() },
  } });
  const host = document.createElement("div");
  host.className = "ct-free-settings-panel";
  host.dataset.colorScheme = theme;
  document.body.append(host);
  const root = createRoot(host);
  const render = () => act(async () => root.render(<RatioOperations active />));
  const history = () => host.querySelector(".ct-ratio-history");
  const point = () => host.querySelector(".ct-ratio-history-point");
  const moveCursor = (key: string) => act(async () => {
    history()!.querySelector("svg[role=img]")!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
  try {
    await render();
    await act(async () => host.querySelector<HTMLButtonElement>(".ro-history-button")!.click());
    const opened = history();
    expect(point()?.textContent).toContain("30 nov 2026 · 61% · En curso");
    const beforeRollover = readHistory.mock.calls.length;

    const resumeAfterOpen = timing === "al retomar con rueda iniciada";
    if (!resumeAfterOpen) {
      // The quotes have not yet advanced. The former live point should now use the closed bar.
      clock.mockReturnValue(beforeMidnight + 1_000);
      await render();
      expect(history()).toBe(opened);
      expect(point()?.textContent).toContain(closeAvailable ? "30 nov 2026 · 62%" : "29 nov 2026");
      expect(point()?.textContent).not.toContain("En curso");
      expect(readHistory.mock.calls.slice(beforeRollover).some(([request]) => request.to === closedDay)).toBe(true);
    }

    closeAvailable = timing !== "tras la primera relectura" && timing !== "sin desvío" && !resumeAfterOpen;
    clock.mockReturnValue(nextTrade);
    market.quotes = { [a.id]: { last: 164, tradedAt: nextTrade }, [b.id]: { last: 100, tradedAt: nextTrade } };
    await render();
    expect(history()).toBe(opened);
    expect(point()?.textContent).toContain("1 dic 2026 · 64% · En curso");
    expect(host.querySelector('[aria-label="Tipo de bandas"] button[aria-pressed=true]')?.textContent)
      .toBe(mode === "static" ? "Estáticas" : "Móviles");
    expect(host.querySelector('[aria-label="Rango histórico"] button[aria-pressed=true]')?.textContent).toBe("1 mes");
    if (timing === "sin desvío") {
      expect(history()?.textContent).toContain("Sin bandas del Monitor para este rango.");
      expect(history()?.querySelector("path.ct-ratio-history-mean")).toBeNull();
    }
    if (timing === "con caché vigente") {
      expect(readHistory.mock.calls.filter(([request]) => request.refresh).map(([request]) => request.ids)).toEqual([[a.id, b.id]]);
    }
    if (!closeAvailable) {
      await moveCursor("ArrowLeft");
      expect(point()?.textContent).toContain("29 nov 2026");
      await moveCursor("ArrowRight");
      closeAvailable = true;
      clock.mockReturnValue(nextTrade + 301_000);
      await act(async () => {
        visibility.mockReturnValue(true);
        document.dispatchEvent(new Event("visibilitychange"));
        visibility.mockReturnValue(false);
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(history()).toBe(opened);
    }
    await moveCursor("ArrowLeft");
    expect(point()?.textContent).toContain("30 nov 2026 · 62%");
    await moveCursor("ArrowRight");
    const totalReads = readHistory.mock.calls.length;
    market.quotes = { ...market.quotes, [a.id]: { last: 165, tradedAt: nextTrade } };
    await render();
    expect(point()?.textContent).toContain("1 dic 2026 · 65% · En curso");
    expect(readHistory).toHaveBeenCalledTimes(totalReads);

    // Explicit dates remain fixed when the next session starts.
    await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Rango histórico"] button:last-of-type')!.click());
    const form = host.querySelector<HTMLFormElement>("form.ct-ratio-history-controls")!;
    form.querySelector<HTMLInputElement>('[name="from"]')!.value = "2026-11-29";
    form.querySelector<HTMLInputElement>('[name="to"]')!.value = "2026-11-30";
    await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    clock.mockReturnValue(Date.parse("2026-12-02T11:00:00-03:00"));
    await render();
    expect(point()?.textContent).toContain("30 nov 2026 · 62%");
    expect(host.querySelector(".ct-ratio-history-in-progress")).toBeNull();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    Object.assign(market, originalMarket);
    Reflect.deleteProperty(market, "readHistory");
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
