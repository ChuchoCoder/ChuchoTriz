// @vitest-environment jsdom
// @vitest-environment-options {"url":"http://127.0.0.1/"}
import { act, useState } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import BondCurve from "./BondCurve";
import type { BondSpecies } from "./bonds";
import { readCurveViewPreferences, type CurveViewProps } from "./curveViewPreferences";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("../optionsSimulator/market", () => ({
  MarketReader: class { call = call; dispose() {} },
}));

function TestCurve() {
  const [settings, setSettings] = useState(() => readCurveViewPreferences({}));
  const update: CurveViewProps["update"] = (key, value) => setSettings(current => ({
    ...current, [key]: typeof value === "function" ? value(current[key]) : value,
  }));
  const setHidden: CurveViewProps["setHidden"] = (key, id, hidden) => setSettings(current => ({
    ...current, [key]: hidden ? [...new Set([...current[key], id])] : current[key].filter(item => item !== id),
  }));
  return <BondCurve settings={settings} update={update} setHidden={setHidden} />;
}

it.each(["light", "dark"])("coordina curva, detalle y cotización en el tema %s", async theme => {
  vi.useFakeTimers();
  let today = new Date("2026-12-01T17:00:00Z");
  vi.setSystemTime(today);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("chrome", { runtime: { getURL: () => "" } });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const container = document.createElement("div");
  container.dataset.colorScheme = theme;
  document.body.append(container);
  const root = createRoot(container);
  const quoted = new Set(["AL30","AL30D","AL30C","GD30","GD30D","GD30C","YMCJO","YMCJD","YMCJC","BA37D","BA7DD","BA7DC"]);
  let al30Reference = 50;
  let al30Usd = 60;
  let al30UsdId = "AL30D-24h";
  const emptyQuotes = { connected: true, quotes: {} };
  call.mockClear().mockResolvedValueOnce(emptyQuotes).mockResolvedValueOnce(emptyQuotes).mockResolvedValueOnce(emptyQuotes)
    .mockImplementation(async (_method, { species }: { species: BondSpecies[] }) => ({
    connected: true, quotes: Object.fromEntries(species.filter(({ ticker }) => quoted.has(ticker)).map(({ ticker, currency }) =>
      [`${ticker}/${currency}`, currency === "EXT" && ticker === "BA7DC" ? { issue: "Especie 24 h fuera del catálogo" }
        : { value: currency === "ARS" ? 90000 : ticker === "AL30D" ? al30Usd : 60,
          reference: ticker === "AL30D" ? al30Reference : ticker === "GD30D" ? 75 : undefined,
          factor: .01, at: Date.now(), instrumentId: ticker === "AL30D" ? al30UsdId : `${ticker}-24h` }])),
  }));
  const get = <T extends Element>(selector: string) => container.querySelector<T>(selector)!;
  const changeCurrency = async (currency: string) => {
    const select = get<HTMLSelectElement>('select[aria-label="Cotización"]');
    await act(async () => { select.value = currency; select.dispatchEvent(new Event("change", { bubbles: true })); });
  };
  try {
    await act(async () => root.render(<TestCurve />));
    expect([...container.querySelectorAll(".ct-bond-main > section")].map(el => el.getAttribute("aria-label")))
      .toEqual(["Curva de rendimientos", "Detalle del bono"]);
    expect(container.querySelectorAll(".ct-bond-comparison tbody tr")).toHaveLength(60);
    expect(get('[role="status"]').textContent).toContain("Buscando cotizaciones a 24 h en Matriz");
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(get('[role="status"]')).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(get('[role="status"]')).toBeNull();
    expect(get(".ct-bond-detail").textContent).toContain("Sin operaciones en la rueda");
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(container.querySelectorAll(".ct-curve-point")).toHaveLength(4);
    expect(container.querySelectorAll(".ct-curve-fit")).toHaveLength(0);
    const initialReads = call.mock.calls.length;
    const changeSort = get<HTMLButtonElement>(".ct-bond-comparison thead th:nth-child(4) button");
    const firstInstrument = () => get(".ct-bond-comparison tbody tr:first-child th").textContent;
    expect(firstInstrument()).toBe("AL30D");
    await act(async () => changeSort.click());
    expect(firstInstrument()).toBe("GD30D");
    await act(async () => changeSort.click());
    expect(firstInstrument()).toBe("AL30D");
    expect(call).toHaveBeenCalledTimes(initialReads);
    al30Reference = 80;
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(firstInstrument()).toBe("GD30D");
    expect(get(".ct-bond-detail h3").textContent).toContain("AL30D");
    const visibility = get<HTMLInputElement>('input[aria-label="Mostrar AL30D en el gráfico"]');
    const readsBeforeVisibility = call.mock.calls.length;
    await act(async () => visibility.click());
    expect(container.querySelectorAll(".ct-curve-point")).toHaveLength(3);
    expect(get(".ct-bond-detail h3").textContent).toContain("AL30D");
    expect(call).toHaveBeenCalledTimes(readsBeforeVisibility);
    await act(async () => visibility.click());
    expect(container.querySelectorAll(".ct-curve-point")).toHaveLength(4);
    const types = [...container.querySelectorAll<HTMLButtonElement>('[aria-label="Tipo de bono"] button')];
    await act(async () => types.forEach(button => button.click()));
    const withoutTypes = call.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(6000));
    expect(call).toHaveBeenCalledTimes(withoutTypes);
    expect(container.querySelectorAll(".ct-bond-comparison tbody tr")).toHaveLength(0);
    await act(async () => types.forEach(button => button.click()));
    const gd30 = get<SVGGElement>('[aria-label^="GD30D · Actual"]');
    await act(async () => gd30.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    expect(get(".ct-bond-comparison tr[data-selected=true] button").textContent).toBe("GD30D");
    const flows = get(".ct-bond-flows table").textContent;
    await changeCurrency("ARS");
    expect(get(".ct-bond-detail h3").textContent).toContain("GD30 ");
    expect(get(".ct-bond-flows table").textContent).toBe(flows);
    expect(get('[aria-label="MEP de referencia"]').textContent).toContain("MEP AL30/AL30D · 1.500,00 ARS/USD");
    expect(get(".ct-bond-detail").textContent).toContain("Precio convertido 60,00 USD MEP");
    const reading = () => [...container.querySelectorAll(".ct-bond-detail dd")].map(element => element.textContent);
    const row = () => get(".ct-bond-comparison tr[data-selected=true]").textContent;
    const advancePoll = () => act(async () => vi.advanceTimersByTimeAsync(5000));
    const originalReading = reading();
    const originalRow = row();
    const originalTrade = Date.now();
    const expectRetained = () => {
      expect(reading()).toEqual(originalReading);
      expect(row()).toBe(originalRow);
      expect(container.querySelectorAll(".ct-curve-point")).toHaveLength(4);
      expect(container.textContent).not.toContain("La curva aparecerá");
      expect(get('[aria-label="MEP de referencia"]').textContent).toContain("1.500,00 ARS/USD");
    };
    call.mockResolvedValueOnce({
      connected: true, quotes: {
        "AL30D/USD": { value: 59, factor: .01, at: originalTrade - 1000 },
        "GD30/ARS": { value: 95000, at: originalTrade },
      },
    });
    await advancePoll();
    expectRetained();
    call.mockResolvedValueOnce(emptyQuotes);
    await advancePoll();
    expectRetained();
    call.mockRejectedValueOnce(new Error("No se pudo leer el mercado."));
    await advancePoll();
    expectRetained();
    expect(get('[role="status"]').textContent).toContain("No se pudo leer el mercado.");
    al30Usd = 62;
    await advancePoll();
    expect(get('[aria-label="MEP de referencia"]').textContent).toContain("1.451,61 ARS/USD");
    expect(reading()[1]).not.toBe(originalReading[1]);
    expect(container.querySelectorAll(".ct-curve-point")).toHaveLength(4);
    al30UsdId = "AL30D-relisted-24h";
    call.mockResolvedValueOnce({ connected: true, quotes: { "AL30D/USD": { instrumentId: al30UsdId, factor: .01 } } });
    await advancePoll();
    expect(get('[aria-label="MEP de referencia"]').textContent).toContain("Esperando precios de ambas patas");
    expect(reading().slice(0, 2)).toEqual(["90.000,00 ARS", "—"]);
    al30Usd = 63;
    await advancePoll();
    expect(get('[aria-label="MEP de referencia"]').textContent).toContain("1.428,57 ARS/USD");
    expect(container.querySelectorAll(".ct-curve-point")).toHaveLength(4);
    call.mockResolvedValueOnce({ connected: true, quotes: {
      "GD30/ARS": { issue: "Especie 24 h ambigua", catalogConflict: true },
    } });
    await advancePoll();
    expect(reading()).toEqual(["—", "—", "—"]);
    expect(get(".ct-bond-detail").textContent).toContain("Especie 24 h ambigua");
    expect(container.querySelectorAll(".ct-curve-point")).toHaveLength(3);
    await advancePoll();
    expect(container.querySelectorAll(".ct-curve-point")).toHaveLength(4);
    await changeCurrency("EXT");
    const subsoberano = [...container.querySelectorAll<HTMLButtonElement>("tbody button")].find(button => button.textContent === "BA7DC")!;
    await act(async () => subsoberano.click());
    expect(get(".ct-bond-detail").textContent).toContain("Especie 24 h fuera del catálogo");
    expect(get(".ct-bond-flows tbody tr").textContent).toContain("3,28");
    const readCount = call.mock.calls.length;
    hidden.mockReturnValue(true);
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    await act(async () => vi.advanceTimersByTimeAsync(6000));
    expect(call).toHaveBeenCalledTimes(readCount);
    expect(container.querySelectorAll(".ct-curve-point")).toHaveLength(3);
    today = new Date("2027-01-04T17:00:00Z");
    vi.setSystemTime(today);
    call.mockResolvedValueOnce(emptyQuotes).mockResolvedValueOnce({
      connected: true, quotes: { "BA7DD/USD": { value: 62, factor: .01, at: originalTrade } },
    });
    hidden.mockReturnValue(false);
    await act(async () => document.dispatchEvent(new Event("visibilitychange")));
    await changeCurrency("USD");
    expect(container.querySelectorAll(".ct-curve-point")).toHaveLength(0);
    expect(reading()[0]).toBe("—");
    const settlement = get<HTMLInputElement>('input[type="date"]');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(settlement, "2027-01-05");
      settlement.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(container.querySelectorAll(".ct-curve-point")).toHaveLength(0);
    await advancePoll();
    expect(container.querySelectorAll(".ct-curve-point")).toHaveLength(4);
    expect(container.textContent).toContain("05/01/2027 (ingresada)");
  } finally {
    await act(async () => root.unmount());
    container.remove();
    hidden.mockRestore();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
