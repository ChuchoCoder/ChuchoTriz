// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import IntradayPnl from "./IntradayPnl";
import type { IntradayReport } from "./intradayTradePnl";

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock("./optionsSimulator/market", () => ({
  MarketReader: class { call = call; dispose() {} },
}));

it.each(["light", "dark"])("shows % P/L in %s mode without using yesterday's cost", async theme => {
  (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const timestamp = Date.parse("2026-12-07T15:00:00Z");
  const report: IntradayReport = {
    contextId: "test", day: "2026-12-07", capturedAt: timestamp, unmatched: 0,
    groups: [{
      instrument: { id: "bma", market: "bm", cfi: "ESXXXX", settlement: "2", label: "BMA", ticker: "BMA", currency: "ARS", factor: 1, last: 1014, lastAt: timestamp },
      fills: [{ id: 1, quantity: -80, price: 1000, timestamp: timestamp - 1000 }, { id: 2, quantity: -20, price: 1100, timestamp }],
      opening: { quantity: 50, current: -50, bought: 0, sold: 100, reportedAt: timestamp },
    }],
  };
  call.mockReset();
  call.mockImplementation((method: string) => Promise.resolve(method === "intradayExecutions" ? structuredClone(report) : true));
  const container = document.createElement("div");
  container.className = "ct-free-settings-panel";
  container.dataset.colorScheme = theme;
  document.body.append(container);
  const root = createRoot(container);
  const button = (label: string) => Array.from(container.querySelectorAll("button")).find(item => item.textContent === label)!;
  try {
    await act(async () => root.render(<IntradayPnl embedded />));
    expect(call.mock.calls.filter(([method]) => method === "intradayExecutions")).toHaveLength(1);
    const panel = container.querySelector(".ct-pnl")!;
    expect(panel.closest(".ct-free-settings-panel")?.getAttribute("data-color-scheme")).toBe(theme);
    const operations = panel.querySelector('[data-pnl-section="operations"]')!;
    const operationsTab = button("Operaciones de hoy");
    const balancesTab = button("Saldos iniciales");
    const cards = panel.querySelector('[aria-label="Resultado por moneda"]')!;
    expect(operationsTab.getAttribute("aria-selected")).toBe("true");
    expect(cards.closest("details")).toBeNull();
    expect(panel.textContent).not.toMatch(/Base inicial|Base de entrada/);
    expect([...panel.querySelectorAll(".ct-pnl-overview button")].map(item => item.textContent)).toEqual(["Actualizar"]);
    const group = operations.querySelector(".ct-pnl-instrument")!;
    const groupToggle = group.querySelector("button")!;
    expect(groupToggle.textContent).toBe("BMA · 24 h");
    const chart = group.querySelector("a")!;
    expect(chart.getAttribute("href")).toBe("/security/bma?interval=5");
    expect(chart.target).toBe("_blank");
    expect(chart.rel).toBe("noopener noreferrer");
    chart.addEventListener("click", event => event.preventDefault());
    await act(async () => chart.click());
    expect(groupToggle.getAttribute("aria-expanded")).toBe("false");
    expect(group.querySelectorAll("tr")).toHaveLength(1);
    expect(group.textContent).toContain("50 / 50");
    expect(group.querySelector("td:last-child")?.textContent).toBe("+2,38%");
    await act(async () => groupToggle.click());
    const openings = [...group.querySelectorAll(".ct-pnl-trade-opening")];
    expect(openings).toHaveLength(2);
    expect(openings[0].querySelector("td:last-child")?.textContent).toBe("-1,52%");
    expect(openings[1].querySelector("td:last-child")?.textContent).toBe("+7,70%");
    await act(async () => openings[0].querySelector("input")!.click());
    expect(panel.querySelector('[aria-label="Resultado por moneda"]')?.textContent).toContain("-1,52%");
    expect(group.querySelector("td:last-child")?.textContent).toBe("+2,38%");
    await act(async () => button("Quitar selección").click());
    await act(async () => balancesTab.click());
    expect(balancesTab.getAttribute("aria-selected")).toBe("true");
    expect(operations.hasAttribute("hidden")).toBe(true);
    expect(cards.closest("[hidden]")).toBeNull();
    await act(async () => operationsTab.click());
    await act(async () => button("Ejecuciones").click());
    expect(operationsTab.getAttribute("aria-selected")).toBe("true");
    const executions = panel.querySelector('[aria-label="Ejecuciones de BMA · BYMA · 24 h · ARS"]')!;
    expect(executions.querySelectorAll(":scope > tbody > tr")).toHaveLength(2);
    await act(async () => button("Trades").click());
    const balances = panel.querySelector<HTMLElement>('[data-pnl-section="balances"]')!;
    expect(balances.hidden).toBe(true);
    expect(panel.querySelector('[aria-label="Resultado por moneda"]')?.textContent).toContain("+2,38%");
    expect(panel.textContent).toContain("30 / 30");
    await act(async () => balancesTab.click());
    const input = container.querySelector<HTMLInputElement>('[aria-label="Saldo inicial de BMA · BYMA · 24 h · ARS"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "60");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => button("Confirmar").click());
    expect(panel.textContent).toContain("Saldo manual 60");
    expect(panel.textContent).toContain("20 / 20");
    await act(async () => button("Usar Matriz").click());
    expect(panel.textContent).toContain("50 cierran saldo anterior");
    expect(panel.textContent).toContain("30 / 30");
    expect(panel.querySelector('[aria-label="Resultado por moneda"]')?.textContent).toContain("+2,38%");
    await act(async () => operationsTab.click());
    report.unmatched = 1;
    await act(async () => button("Actualizar").click());
    expect(panel.textContent).toContain("sin identificar");
    expect(panel.querySelector('[aria-label="Resultado por moneda"]')?.textContent).toContain("N/D");
    expect(panel.querySelector(".ct-pnl-instrument-total")?.textContent).toContain("Por conciliar");
    await act(async () => button("BMA · 24 h").click());
    await act(async () => button("Ejecuciones").click());
    expect(panel.querySelector('[aria-label="Ejecuciones de BMA · BYMA · 24 h · ARS"] tbody tr')).toBeTruthy();
    report.unmatched = 0;
    report.groups.push({
      instrument: { id: "bma-ci", market: "bm", cfi: "ESXXXX", settlement: "1", label: "BMA CI", ticker: "BMA", currency: "USD", factor: 1, last: 12, lastAt: timestamp },
      fills: [{ id: 3, quantity: 10, price: 10, timestamp }],
      opening: { quantity: 0, current: 10, bought: 10, sold: 0, reportedAt: timestamp },
    }, {
      instrument: { id: "cerr", label: "CERR", currency: "ARS", factor: 1 },
      fills: [{ id: 4, quantity: -10, price: 20, timestamp }],
      opening: { quantity: 15, current: 5, bought: 0, sold: 10, reportedAt: timestamp },
    }, {
      instrument: { id: "pend", label: "PEND", currency: "ARS", factor: 1 },
      fills: [{ id: 5, quantity: -1, price: 30, timestamp }],
    });
    await act(async () => button("Actualizar").click());
    expect(panel.querySelectorAll(".ct-pnl-instrument-total")).toHaveLength(3);
    expect(panel.querySelector(".ct-pnl-instrument-total")?.textContent).toContain("Por plazo y moneda");
    expect([...button("BMA").closest("tr")!.querySelectorAll("a")].map(a => [a.textContent, a.getAttribute("href")]))
      .toEqual([["24 h · ARS", "/security/bma?interval=5"], ["CI · USD", "/security/bma-ci?interval=5"]]);
    const closingToggle = button("CERR");
    expect(closingToggle.closest("tr")?.textContent).toContain("Sólo cierres");
    expect(button("PEND").closest("tr")?.textContent).toContain("Por conciliar");
    await act(async () => button("BMA").click());
    expect(panel.querySelector('[aria-label="BMA · BYMA · 24 h · ARS"]')?.textContent).toContain("+2,38%");
    expect(panel.querySelector('[aria-label="BMA CI · BYMA · CI · USD"]')?.textContent).toContain("+19,87%");
    await act(async () => button("Ejecuciones").click());
    expect(panel.querySelectorAll('[aria-label="Ejecuciones de BMA · BYMA · 24 h · ARS"] tbody tr')).toHaveLength(2);
    expect(panel.querySelectorAll('[aria-label="Ejecuciones de BMA CI · BYMA · CI · USD"] tbody tr')).toHaveLength(1);
    await act(async () => closingToggle.click());
    const closingTicker = closingToggle.closest("tbody")!;
    const closingExecutions = [...closingTicker.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      .find(tab => tab.textContent === "Ejecuciones")!;
    await act(async () => closingExecutions.click());
    expect(closingTicker.querySelectorAll('[aria-label="Ejecuciones de CERR · ARS"] tbody tr')).toHaveLength(1);
    expect(call.mock.calls.filter(([method]) => method === "intradayExecutions")).toHaveLength(3);

    const correction = "Hay una ejecución corregida. Revisá el reporte en Matriz.";
    const correctedGroup = { instrument: { id: "corr", label: "CORR", currency: "ARS" as const }, fills: [], issue: correction };
    const arsCard = () => panel.querySelector('[data-currency="ARS"]')?.textContent;
    report.groups = [...report.groups.slice(0, 1), correctedGroup];
    await act(async () => button("Actualizar").click());
    expect(arsCard()).toContain("Subtotal · Por conciliar");
    expect(button("CORR").closest("tr")?.textContent).toContain("Por conciliar");
    await act(async () => button("CORR").click());
    expect(button("CORR").closest("tbody")?.textContent).toContain(correction);
    await act(async () => button("Ejecuciones").click());
    expect(button("CORR").closest("tbody")?.textContent).toContain(correction);

    report.groups = [correctedGroup];
    await act(async () => button("Actualizar").click());
    expect(arsCard()).toContain("N/D");
    expect(button("CORR")).toBeTruthy();
    report.groups = [
      { ...correctedGroup, instrument: { id: "mal\ud800", label: "INVALID" } },
      { ...correctedGroup, instrument: { id: "rx/FUT?A#B", label: "FUT" } },
    ];
    await act(async () => button("Actualizar").click());
    expect(button("INVALID").closest("tr")!.querySelector("a")).toBeNull();
    expect(button("FUT").closest("tr")!.querySelector("a")?.getAttribute("href"))
      .toBe("/security/rx%2FFUT%3FA%23B?interval=5");
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});
