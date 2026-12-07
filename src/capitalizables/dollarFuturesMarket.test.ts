import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { openDollarFuturesHistoryReader } from "./dollarFuturesMarket";

const { construct, call, dispose } = vi.hoisted(() => ({ construct: vi.fn(), call: vi.fn(), dispose: vi.fn() }));
vi.mock("../optionsSimulator/market", () => ({
  MarketReader: class {
    constructor(resource: string) { construct(resource); }
    call = call;
    dispose = dispose;
  },
}));

const from = Date.parse("2026-11-26"), to = Date.parse("2026-11-30");
const request = { from, to, refresh: true };
const maturity = "2026-12-30", ticker = "DLR/DIC26";

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("document", { hidden: false });
});
afterEach(() => vi.unstubAllGlobals());

it("forwards the range, refresh and cancellation to the futures reader only", async () => {
  const result = { contracts: [{ ticker, maturity, points: [{ day: from, value: 1600 }] }], spot: [] };
  call.mockResolvedValue(result);
  const reader = openDollarFuturesHistoryReader();
  const controller = new AbortController();
  await expect(reader.read(request, controller.signal)).resolves.toEqual(result);
  expect(construct).toHaveBeenCalledExactlyOnceWith("ratio-operations-reader.js");
  expect(call).toHaveBeenCalledExactlyOnceWith("dollarFuturesHistory", request,
    { signal: controller.signal, canDispatch: expect.any(Function) });
  const { canDispatch } = call.mock.calls[0][2];
  expect(canDispatch()).toBe(true);
  vi.stubGlobal("document", { hidden: true });
  expect(canDispatch()).toBe(false);
  reader.dispose();
  expect(dispose).toHaveBeenCalledTimes(1);
});

it.each([{ from: to, to: from }, { from: from + 1, to }, { from, to: Infinity }, { from: Date.parse("2026-08-01"), to }])(
  "rejects an invalid range before sending the request", async range => {
    const reader = openDollarFuturesHistoryReader();
    try {
      await expect(reader.read({ ...range, refresh: false }, new AbortController().signal)).rejects.toThrow("Período de futuros inválido.");
      expect(call).not.toHaveBeenCalled();
    } finally { reader.dispose(); }
  },
);

it.each([
  { contracts: null, spot: [] },
  { contracts: [], spot: [{ day: from - 86400000, value: 1600 }] },
  { contracts: [{ ticker, maturity, points: [{ day: to, value: NaN }] }], spot: [] },
  { contracts: [{ ticker, maturity: "2026-12-32", points: [] }], spot: [] },
  { contracts: [{ ticker: "DLR/NOV26", maturity: "2026-11-30", points: [] }], spot: [] },
  { contracts: [{ ticker: "DLR/XYZ26", maturity, points: [] }], spot: [] },
  { contracts: [{ ticker: "DLR/DIC27", maturity, points: [] }], spot: [] },
  { contracts: [{ ticker, maturity: "2027-01-30", points: [] }], spot: [] },
  { contracts: [{ ticker, maturity, points: [] }, { ticker, maturity, points: [] }], spot: [] },
  { contracts: [], spot: [{ day: to, value: 1600 }, { day: to, value: 1601 }] },
  { contracts: [{ ticker, maturity, points: [{ day: to, value: 1600 }, { day: to, value: 1601 }] }], spot: [] },
  { contracts: Array.from({ length: 25 }, (_, index) => ({
    ticker: `DLR/ENE${27 + index}`, maturity: `${2027 + index}-01-29`, points: [],
  })), spot: [] },
])("rejects malformed historical responses", async data => {
  call.mockResolvedValue(data);
  const reader = openDollarFuturesHistoryReader();
  try {
    await expect(reader.read(request, new AbortController().signal)).rejects.toThrow("Matriz devolvió un histórico de futuros inválido.");
  } finally { reader.dispose(); }
});

it("preserves a contract issue and unavailable spot within a valid response", async () => {
  const result = { contracts: [{ ticker, maturity, points: [], issue: "Matriz no completó los cierres del contrato." }], spot: [] };
  call.mockResolvedValue(result);
  const reader = openDollarFuturesHistoryReader();
  try {
    await expect(reader.read(request, new AbortController().signal)).resolves.toEqual(result);
  } finally { reader.dispose(); }
});

it("accepts a dated spot snapshot appended after newer historical closes", async () => {
  const result = { contracts: [], spot: [{ day: to, value: 1605 }, { day: from, value: 1600 }] };
  call.mockResolvedValue(result);
  const reader = openDollarFuturesHistoryReader();
  try {
    await expect(reader.read(request, new AbortController().signal)).resolves.toEqual(result);
  } finally { reader.dispose(); }
});
