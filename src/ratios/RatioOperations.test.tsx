// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import RatioOperations from "./RatioOperations";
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
    const opening = withReference ? ".ro-entry-costs > .ro-entry-footer" : ".ro-entry-grid + .ro-entry-footer";
    expect([...host.querySelectorAll(`${opening} > button`)].map(button => button.textContent)).toEqual(["Abrir operación", "Volver al monitor"]);
    await click(`${opening} > button[type=button]`);
    await click(".ro-steps > button:last-child");
    await click('[aria-label="Editar"]');

    const edit = ".ro-entry-costs > .ro-entry-footer";
    const footer = host.querySelector(edit);
    expect([...footer!.querySelectorAll("button")].map(button => button.textContent)).toEqual(["Guardar cambios", "Cancelar edición"]);
    expect(footer!.previousElementSibling?.textContent).toContain(withReference ? "Fecha/hora de apertura" : "Ratio ≥ objetivo");
    await changeCommission("0.75");
    await click(`${edit} > button[type=button]`);
    expect(stored[key].operations[0].commission).toBe(0.2);
    await click('[aria-label="Editar"]');
    expect(commission().value).toBe("0.2");
    await changeCommission("0.5");
    await click(`${edit} > button[type=submit]`);
    expect(stored[key].operations[0]).toMatchObject({ id: "saved", commission: 0.5 });
  } finally {
    await act(async () => root.unmount());
    host.remove();
    Reflect.deleteProperty(navigator, "locks");
    vi.unstubAllGlobals();
  }
});
