// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const script = readFileSync("public/ticket-position.js", "utf8");
const security = (ticker: string, term = "24hs", currency = "ARS", description = ticker) => ({
  id: `bm_MERV_${ticker}_${term}`, symbolStr: term === "CI" ? `${ticker} (CI)` : ticker,
  fixSymbol: `MERV - XMEV - ${ticker} - ${term}`, marketId: "bm", settlementType: term === "CI" ? "1" : "2",
  currency, description, cfiCode: "DBXXXX", refData: { sizePrecision: 0, minTradeVol: 1, maxTradeVol: 500000000, roundLot: 1 },
  securityMepId: undefined as string | undefined, securityCableId: undefined as string | undefined,
});
const al30 = security("AL30"), al30Ci = security("AL30", "CI"), al30d = security("AL30D", "24hs", "USD");
const al30c = security("AL30C", "CI", "USD");
al30.securityMepId = al30d.id;
al30Ci.securityCableId = al30c.id;

const holding = (instrument: ReturnType<typeof security>, settlType: number, totalCurrentSize: number, totalCollateralSize: number | null = 0) => ({
  symbolReference: instrument.symbolStr.replace(" (CI)", ""),
  instrumentCurrentSize: totalCurrentSize,
  detailedPositions: [{ tradingSymbol: instrument.fixSymbol, settlType, totalCurrentSize, totalCollateralSize }],
});
class NativeReport {
  lastCalculation = new Date();
  types: { securitiesDetailed: ReturnType<typeof holding>[] }[] = [];
}
const withRows = (...rows: ReturnType<typeof holding>[]) => Object.assign(new NativeReport(), { types: [{ securitiesDetailed: rows }] });
const reportRequest = vi.fn<(account: string, collateral: boolean) => Promise<NativeReport>>();
class NativePortfolio {
  detailedPositionReport = withRows();
  async getDetailedPositionReport(account: string, collateral: boolean) {
    Object.assign(this.detailedPositionReport, await reportRequest(account, collateral));
    return this.detailedPositionReport;
  }
}
const portfolio = new NativePortfolio();
const catalog = { securities: [al30, al30Ci, al30d, al30c] };
const profile = { accounts: ["TEST-1", "TEST-2"] };
type NativeInput = HTMLInputElement & { __reactProps$fixture: { security: ReturnType<typeof security> } };

const read = () => portfolio.detailedPositionReport;
const wait = async () => { await vi.advanceTimersByTimeAsync(550); };
const panel = () => document.querySelector<HTMLElement>(".ct-ticket-position")!;
const button = () => panel().querySelector<HTMLButtonElement>(".ct-ticket-position-fill")!;
const close = () => panel().querySelector<HTMLButtonElement>(".ct-ticket-position-close")!;
const show = () => document.querySelector<HTMLButtonElement>(".ct-ticket-position-show")!;
const row = (index: number) => [...panel().querySelectorAll<HTMLTableRowElement>("tbody tr")[index].cells].map(cell => cell.textContent);
const qty = () => document.querySelector<NativeInput>(".ant-input-number-input-wrap input")!;
const search = () => document.querySelector<HTMLInputElement>(".SearchSecurity input")!;
function setQuantity(value: string) {
  qty().value = value;
  qty().dispatchEvent(new Event("input", { bubbles: true }));
}
function select(instrument: ReturnType<typeof security>) {
  qty().__reactProps$fixture = { security: instrument };
  search().value = instrument.symbolStr;
  search().dispatchEvent(new Event("input", { bubbles: true }));
}
function fixture() {
  document.body.innerHTML = `<div id="MiniOrderForm"><form>
    <div class="account-form-item"><span class="ant-select-selection-item" title="TEST-1"></span></div>
    <div class="SearchSecurity"><input role="combobox"></div>
    <div class="MiniOrderFormQuantity-amount-input"><div class="ant-form-item-control-input-content">
      <div class="ant-input-number"><div class="ant-input-number-input-wrap"><input></div></div>
    </div></div>
  </form></div>`;
  qty().addEventListener("input", () => qty().setAttribute("aria-valuenow", qty().value.replace(",", ".")));
  select(al30);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("MutationObserver", class extends MutationObserver {
    constructor(callback: MutationCallback) { super(callback); observers.push(this); }
  });
  vi.stubGlobal("mainStore", { profileStore: profile, portfolioStore: portfolio, securityStore: catalog });
  const listen = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation((type, listener, options) => {
    if (type === "visibilitychange") visibilityListeners.push(listener);
    listen(type, listener, options);
  });
  portfolio.detailedPositionReport = withRows(holding(al30, 0, 80), holding(al30d, 1, -25), holding(al30c, 0, 5));
  reportRequest.mockReset().mockImplementation(async () => read());
  catalog.securities = [al30, al30Ci, al30d, al30c];
  fixture();
});

const observers: MutationObserver[] = [];
const visibilityListeners: EventListenerOrEventListenerObject[] = [];
afterEach(() => {
  observers.splice(0).forEach(observer => observer.disconnect());
  visibilityListeners.splice(0).forEach(listener => document.removeEventListener("visibilitychange", listener));
  vi.restoreAllMocks();
  document.body.replaceChildren();
  document.documentElement.removeAttribute("data-ct-ticket-position-visible");
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("groups pesos, D and C, using the report's effective settlement even for a 24hs symbol", async () => {
  read().types[0].securitiesDetailed.push(holding(al30, 2, 500));
  new Function(script)();
  await wait();
  expect(row(0)).toEqual(["CI", "85", "—", "—"]);
  expect(row(1)).toEqual(["24 h", "60", "—", "—"]);
  setQuantity("20");
  await wait();
  expect(row(0)).toEqual(["CI", "85", "85", "85"]);
  expect(row(1)).toEqual(["24 h", "60", "80", "40"]);
  select(al30Ci);
  await wait();
  expect(row(0)).toEqual(["CI", "85", "105", "65"]);
  expect(row(1)).toEqual(["24 h", "60", "80", "40"]);
  expect(button().textContent).toBe("Usar 60");
  select(al30d);
  await wait();
  expect(row(0)).toEqual(["CI", "85", "85", "85"]);
  expect(row(1)).toEqual(["24 h", "60", "80", "40"]);
});

it("pauses polling when the panel is closed, the tab is hidden or the form is absent", async () => {
  let hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
  const lookup = vi.spyOn(document, "getElementById");
  const formLookups = () => lookup.mock.calls.filter(([id]) => id === "MiniOrderForm").length;
  const setHidden = (value: boolean) => {
    hidden = value;
    document.dispatchEvent(new Event("visibilitychange"));
  };
  new Function(script)();
  await wait();
  document.documentElement.setAttribute("data-ct-ticket-position-visible", "false");
  await wait();
  lookup.mockClear();
  await vi.advanceTimersByTimeAsync(2500);
  expect(formLookups()).toBe(0);

  document.documentElement.removeAttribute("data-ct-ticket-position-visible");
  await wait();
  expect(panel().hidden).toBe(false);
  setHidden(true);
  lookup.mockClear();
  const reads = reportRequest.mock.calls.length;
  fixture();
  setQuantity("19");
  await vi.advanceTimersByTimeAsync(2500);
  expect(formLookups()).toBe(0);
  expect(reportRequest).toHaveBeenCalledTimes(reads);

  setHidden(false);
  await vi.advanceTimersByTimeAsync(0);
  expect(panel().parentElement?.id).toBe("MiniOrderForm");
  expect(panel().hidden).toBe(false);
  await wait();
  expect(reportRequest).toHaveBeenCalledTimes(reads + 1);
  expect(qty().value).toBe("19");

  document.getElementById("MiniOrderForm")!.remove();
  await wait();
  lookup.mockClear();
  await vi.advanceTimersByTimeAsync(2500);
  expect(formLookups()).toBe(0);
  fixture();
  await wait();
  expect(panel().hidden).toBe(false);
  expect(reportRequest).toHaveBeenCalledTimes(reads + 2);
});

it("follows the form id when Matriz assigns or reassigns it to mounted nodes", async () => {
  const form = document.getElementById("MiniOrderForm")!;
  form.id = "PendingForm";
  const replacement = form.cloneNode(true) as HTMLElement;
  replacement.id = "WaitingForm";
  document.body.append(replacement);
  new Function(script)();
  await wait();
  expect(panel()).toBeNull();

  form.id = "MiniOrderForm";
  await wait();
  expect(panel()?.parentElement).toBe(form);
  expect(row(0)[1]).toBe("85");

  form.id = "PreviousForm";
  replacement.id = "MiniOrderForm";
  await wait();
  expect(panel()?.parentElement).toBe(replacement);
  expect(document.querySelectorAll("#ct-ticket-position")).toHaveLength(1);
  expect(document.querySelectorAll(".ct-ticket-position-show")).toHaveLength(1);
});

it("does not sell a future long in CI and only writes the native quantity field", async () => {
  portfolio.detailedPositionReport = withRows(holding(al30, 0, 80), holding(al30d, 1, 25));
  const submit = vi.fn();
  document.querySelector("form")!.addEventListener("submit", submit);
  select(al30Ci);
  new Function(script)();
  await wait();
  button().focus();
  button().click();
  await wait();
  expect(qty().value).toBe("80");
  expect(row(0)).toEqual(["CI", "80", "160", "0"]);
  expect(row(1)).toEqual(["24 h", "105", "185", "25"]);
  expect(document.activeElement).toBe(qty());
  expect(submit).not.toHaveBeenCalled();
});

it("identifies nonstandard Premium aliases and keeps unrelated D/C tickers separate", async () => {
  const base = security("BA37D", "24hs", "ARS", "BONO X");
  const variant = security("BA7DD", "24hs", "USD", "BONO X");
  const unrelated = security("BA37DD", "24hs", "USD", "BONO Y");
  const similar = security("BA37", "24hs", "ARS", "BONO X");
  catalog.securities = [base, variant, unrelated, similar];
  portfolio.detailedPositionReport = withRows(holding(base, 0, 100), holding(variant, 1, 20), holding(unrelated, 0, 900), holding(similar, 0, 800));
  select(variant);
  new Function(script)();
  await wait();
  expect(row(1)[1]).toBe("120");
});

it("keeps a position visible in guarantee while withholding the fill action", async () => {
  const position = holding(al30, 0, 20, null);
  Object.assign(position.detailedPositions[0], { totalInitialCollateralSize: 5 });
  portfolio.detailedPositionReport = withRows(position);
  new Function(script)();
  await wait();
  expect(row(1)[1]).toBe("20");
  expect(panel().querySelector("[role=status]")?.textContent).toBe("Incluye garantía");
  expect(button().hidden).toBe(true);
});

it("shows balances but cannot load a quantity when collateral is unknown", async () => {
  const position = holding(al30, 0, 20, null);
  Object.assign(position.detailedPositions[0], { totalInitialCollateralSize: 0 });
  portfolio.detailedPositionReport = withRows(position);
  new Function(script)();
  await wait();
  expect(row(1)[1]).toBe("20");
  expect(panel().querySelector("[role=status]")?.textContent).toBe("Garantía sin verificar");
  expect(button().hidden).toBe(true);
});

it("refreshes before loading the full position and preserves a newer manual edit", async () => {
  new Function(script)();
  await wait();
  portfolio.detailedPositionReport = withRows(holding(al30, 0, 30));
  button().click();
  await wait();
  expect(qty().value).toBe("30");

  let resolve!: (report: ReturnType<typeof read>) => void;
  reportRequest.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  button().click();
  expect(button().getAttribute("aria-disabled")).toBe("true");
  setQuantity("12");
  setQuantity("30");
  portfolio.detailedPositionReport = withRows(holding(al30, 0, 50));
  resolve(read());
  await wait();
  expect(qty().value).toBe("30");

  reportRequest.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  button().focus();
  button().click();
  search().focus();
  resolve(read());
  await wait();
  expect(qty().value).toBe("50");
  expect(document.activeElement).toBe(search());
});

it("drops replies for another account and hides during instrument search", async () => {
  let resolve!: (report: ReturnType<typeof read>) => void;
  reportRequest.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  new Function(script)();
  await wait();
  const first = read();
  document.querySelector(".ant-select-selection-item")!.setAttribute("title", "TEST-2");
  portfolio.detailedPositionReport = withRows(holding(al30, 0, 7));
  const nativeReport = read();
  resolve(first);
  await wait();
  expect(reportRequest).toHaveBeenLastCalledWith("TEST-2", true);
  expect(portfolio.detailedPositionReport).toBe(nativeReport);
  expect(read().types[0].securitiesDetailed[0].instrumentCurrentSize).toBe(7);
  expect(row(1)[1]).toBe("7");
  search().value = "AL30C";
  search().dispatchEvent(new Event("input", { bubbles: true }));
  await wait();
  expect(panel().hidden).toBe(true);
  button().click();
  expect(qty().value).toBe("");
});

it("loads CI and 24 h and refreshes with Usar when the wall clock stops advancing", async () => {
  vi.setSystemTime(new Date("2026-12-08T13:00:00-03:00"));
  portfolio.detailedPositionReport = withRows(holding(al30, 0, 80), holding(al30, 1, -20));
  const wallClock = vi.spyOn(Date, "now").mockReturnValue(Date.now());
  const visibility = vi.spyOn(document, "hidden", "get");
  try {
    select(al30Ci);
    new Function(script)();
    await wait();
    expect(row(0)[1]).toBe("80");
    expect(row(1)[1]).toBe("60");
    select(al30);
    await wait();
    expect(panel().querySelector(".ct-ticket-position-label span")?.textContent).toBe("Orden a 24 h");
    expect(button().textContent).toBe("Usar 60");

    await vi.advanceTimersByTimeAsync(20_000);
    expect(reportRequest).toHaveBeenCalledTimes(3);
    button().click();
    await wait();
    expect(reportRequest).toHaveBeenCalledTimes(4);
    expect(qty().value).toBe("60");

    visibility.mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(40_000);
    expect(reportRequest).toHaveBeenCalledTimes(4);
    let completeRefresh!: () => void;
    reportRequest.mockImplementationOnce(() => new Promise(resolve => {
      completeRefresh = () => resolve(read());
    }));
    visibility.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(0);
    expect(panel().querySelector(".ct-ticket-position-projection")).toHaveProperty("hidden", true);
    expect(button().hidden).toBe(true);
    expect(reportRequest).toHaveBeenCalledTimes(5);
    completeRefresh();
    await wait();
    expect(button().hidden).toBe(false);
  } finally {
    visibility.mockRestore();
    wallClock.mockRestore();
  }
});

it("distinguishes an empty or short position from an unavailable report", async () => {
  portfolio.detailedPositionReport = withRows();
  new Function(script)();
  await wait();
  expect(row(1)[1]).toBe("0");
  expect(button().hidden).toBe(true);
  portfolio.detailedPositionReport = withRows(holding(al30d, 1, -15));
  select(al30d);
  await wait();
  expect(row(1)[1]).toBe("-15");
  expect(button().hidden).toBe(true);
  reportRequest.mockRejectedValueOnce(Error("sin conexión"));
  select(al30c);
  await wait();
  expect(panel().textContent).toContain("Posición no disponible");
  expect(button().hidden).toBe(true);
});

it("rejects incomplete detail and an older broker-day report", async () => {
  portfolio.detailedPositionReport = withRows({ ...holding(al30, 0, 30), detailedPositions: [] });
  new Function(script)();
  await wait();
  expect(panel().textContent).toContain("Posición no disponible");
  portfolio.detailedPositionReport = withRows(holding(al30, 0, 30));
  read().lastCalculation = new Date(Date.now() - 86_400_000);
  select(al30Ci);
  await wait();
  expect(panel().textContent).toContain("Posición no disponible");
  expect(button().hidden).toBe(true);
});

it("recovers on a second detached read even if the first has not settled", async () => {
  let resolve!: (report: ReturnType<typeof read>) => void;
  reportRequest.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  new Function(script)();
  await wait();
  expect(panel().textContent).toContain("Consultando posición");
  await vi.advanceTimersByTimeAsync(10_500);
  expect(panel().textContent).toContain("Matriz no respondió");
  const oldReport = read();
  portfolio.detailedPositionReport = withRows(holding(al30, 0, 10));
  select(al30d);
  await wait();
  expect(row(1)[1]).toBe("10");
  resolve(oldReport);
  await wait();
  expect(row(1)[1]).toBe("10");
});

it("offers the full quantity from a same-day calculation older than five minutes", async () => {
  vi.setSystemTime(new Date("2026-11-26T15:00:00-03:00"));
  portfolio.detailedPositionReport = withRows(holding(al30, 0, 80));
  const calculation = new Date(Date.now() - 30 * 60_000);
  read().lastCalculation = calculation;
  new Function(script)();
  await wait();
  expect(row(1)[1]).toBe("80");
  expect(button().hidden).toBe(false);
  expect(button().textContent).toBe("Usar 80");
  expect(panel().querySelector("[role=status]")).toHaveProperty("hidden", true);
  expect(panel().querySelector(".ct-ticket-position-projection")).toHaveProperty("title", expect.stringContaining("Último cálculo de Matriz"));

  portfolio.detailedPositionReport = withRows(holding(al30, 0, 60));
  read().lastCalculation = calculation;
  button().click();
  await wait();
  expect(qty().value).toBe("60");
  expect(reportRequest).toHaveBeenCalledTimes(2);
});

it("rejects future broker calculations beyond the clock tolerance", async () => {
  vi.setSystemTime(new Date("2026-11-26T15:00:00-03:00"));
  portfolio.detailedPositionReport = withRows(holding(al30, 0, 80));
  read().lastCalculation = new Date(Date.now() + 60_000);
  new Function(script)();
  await wait();
  expect(panel().textContent).toContain("Posición no disponible");
});

it("leaves the eye beside the native field, pauses reads and reloads after reopening", async () => {
  const visibility = (value: boolean) => { document.documentElement.dataset.ctTicketPositionVisible = String(value); };
  visibility(false);
  new Function(script)();
  await wait();
  expect(panel().hidden).toBe(true);
  expect(show().hidden).toBe(false);
  expect(show().previousElementSibling).toBe(qty().closest(".ant-input-number"));
  expect(reportRequest).not.toHaveBeenCalled();
  setQuantity("15");
  show().focus();
  visibility(true);
  await wait();
  expect(document.activeElement).toBe(close());
  expect(row(1)).toEqual(["24 h", "60", "75", "45"]);
  expect(show().hidden).toBe(true);

  let resolve!: (report: ReturnType<typeof read>) => void;
  reportRequest.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  button().click();
  visibility(false);
  await wait();
  expect(document.activeElement).toBe(show());
  resolve(read());
  await vi.advanceTimersByTimeAsync(22_000);
  expect(qty().value).toBe("15");
  expect(reportRequest).toHaveBeenCalledTimes(2);

  const oldEye = show();
  oldEye.parentElement!.replaceWith(oldEye.parentElement!.cloneNode(true));
  await wait();
  expect(show()).not.toBe(oldEye);
  expect(document.querySelectorAll(".ct-ticket-position-show")).toHaveLength(1);
});
