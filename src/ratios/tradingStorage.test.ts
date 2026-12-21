import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createWatchGroup, emptyBook, invertWatchPair, removeWatchGroup, type RatioOperation, type TradingInstrument } from "./trading";
import { updateReviewedSecuritiesLoan } from "./tradingRegister";
import { readTradingBook, saveTradingBook, tradingStorageKey } from "./tradingStorage";
let stored: Record<string, unknown>, writes: number;
beforeEach(() => {
  stored = {}; writes = 0;
  let queue = Promise.resolve();
  vi.stubGlobal("navigator", { locks: { request: (_key: string, fn: () => Promise<unknown>) => { const next = queue.then(fn); queue = next.then(() => undefined, () => undefined); return next; } } });
  vi.stubGlobal("chrome", { storage: { local: { get: async (key: string) => structuredClone({ [key]: stored[key] }), set: async (v: Record<string, unknown>) => { writes++; Object.assign(stored, structuredClone(v)); } } } });
});
afterEach(() => vi.unstubAllGlobals());
const key = tradingStorageKey("a".repeat(64));
it("versions composite books so old clients reject them and reads existing two-price books", async () => {
  const i = (id: string): TradingInstrument => ({ id, symbol: id, market: "bm", currency: "ARS", settlement: "2", cfi: "DBXXXX", quantityUnit: "nominales" });
  const base = emptyBook(), pair = { id: "spread", a: i("AL30"), b: i("AL30D"), c: i("official") };
  const saved = await saveTradingBook(key, base, { ...base, watch: [pair] }, async () => {});
  expect(saved.schema).toBe(2); expect((await readTradingBook(key)).watch[0].c).toEqual(pair.c);
  const legacy = { ...base, watch: [{ id: pair.id, a: pair.a, b: pair.b }] };
  await expect(saveTradingBook(key, legacy, legacy, async () => {})).rejects.toThrow(/Otra pestaña/);
  const cleared = await saveTradingBook(key, saved, { ...saved, watch: [] }, async () => {});
  expect(cleared.schema).toBe(1);
});
it("reads legacy rows that only differed by their scaling and saves without a manual divisor", async () => {
  const instrument = (id: string): TradingInstrument => ({ id, symbol: id, market: "bm", currency: "ARS", settlement: "2", cfi: "DBXXXX", quantityUnit: "nominales" });
  const base = emptyBook(), raw = { id: "raw", a: instrument("AL30"), b: instrument("AL30D"), c: instrument("D30N6") };
  const scaled = { ...raw, id: "scaled", cDivisor: 100 as const };
  stored[key] = { ...base, schema: 3, watch: [raw, scaled] };
  const legacy = await readTradingBook(key);
  expect(legacy.watch).toEqual([raw, { ...raw, id: scaled.id }]);
  expect(writes).toBe(0);
  const saved = await saveTradingBook(key, legacy, { ...legacy, watch: [{ ...raw, c: { ...raw.c, priceFactor: .01 } }] }, async () => {});
  expect(saved.schema).toBe(2);
  expect((await readTradingBook(key)).watch[0].c?.priceFactor).toBe(.01);
});
it("saves Monitor groups and pair assignments together without changing the legacy schema", async () => {
  const instrument = (id: string): TradingInstrument => ({ id, symbol: id, market: "bm", currency: "ARS", settlement: "2",
    cfi: "DBXXXX", quantityUnit: "nominales" });
  const pair = { id: "legacy", a: instrument("BMA"), b: instrument("GGAL") };
  stored[key] = { ...emptyBook(), watch: [pair], watchGroups: [] };
  const legacy = await readTradingBook(key);
  expect(legacy.watch).toEqual([pair]);
  expect(legacy.watchGroups).toEqual([]);
  const group = createWatchGroup([], " Dólar ");
  expect(() => createWatchGroup([group], "dolar")).toThrow(/Ya existe/);
  expect(() => createWatchGroup([], "Sin grupo")).toThrow(/Ya existe/);
  const grouped = { ...legacy, watchGroups: [group], watch: [{ ...pair, groupId: group.id }] };
  await expect(saveTradingBook(key, legacy, { ...grouped, watchGroups: [] }, async () => {})).rejects.toThrow(/grupo inexistente/);
  expect(writes).toBe(0);
  const saved = await saveTradingBook(key, legacy, grouped, async () => {});
  expect(saved.schema).toBe(1);
  expect((await readTradingBook(key)).watchGroups).toEqual([group]);
  expect(invertWatchPair(saved, pair.id).watch[0].groupId).toBe(group.id);
});
it("initializes groups only for books without a saved group list", async () => {
  const initial = await readTradingBook(key);
  const groups = initial.watchGroups ?? [];
  expect(groups.map(group => group.name)).toEqual(["Acciones", "Bonos", "Dólar", "CEDEARs"]);
  expect(initial.watch).toEqual([]);

  const legacyValue = { ...emptyBook(), revision: "legacy", watchDefaults: 1 };
  stored[key] = legacyValue;
  const legacy = await readTradingBook(key);
  expect(legacy.watchGroups).toEqual(groups);
  expect(writes).toBe(0);

  const custom = [createWatchGroup([], "Mi grupo")];
  stored[key] = { ...legacy, watchGroups: custom };
  expect((await readTradingBook(key)).watchGroups).toEqual(custom);

  stored[key] = legacyValue;
  const withoutGroups = groups.reduce((book, group) => removeWatchGroup(book, group.id), legacy);
  const saved = await saveTradingBook(key, legacy, withoutGroups, async () => {});
  expect(saved.watchGroups).toEqual([]);
  expect((await readTradingBook(key)).watchGroups).toEqual([]);
});

it("persists revisions and isolates local books by opaque account scope", async () => {
  const b = await readTradingBook(key), saved = await saveTradingBook(key, b, b, async () => {});
  expect(saved.revision).not.toBe(""); expect(await readTradingBook(key)).toEqual(saved);
  expect(await readTradingBook(tradingStorageKey("b".repeat(64)))).toMatchObject(emptyBook());
  expect(() => tradingStorageKey("raw-account")).toThrow();
});
it("serializes competing writers and rejects stale revisions without overwriting", async () => {
  const base = emptyBook();
  const result = await Promise.allSettled([saveTradingBook(key, base, base, async () => {}), saveTradingBook(key, base, base, async () => {})]);
  expect(result.filter(r => r.status === "fulfilled")).toHaveLength(1); expect(writes).toBe(1);
});
it("checks context again immediately before a write and preserves corrupt or failed storage", async () => {
  let checks = 0;
  await expect(saveTradingBook(key, emptyBook(), emptyBook(), async () => { if (++checks === 2) throw Error("account changed"); })).rejects.toThrow("account changed"); expect(writes).toBe(0);
  stored[key] = { schema: 99 };
  await expect(saveTradingBook(key, emptyBook(), emptyBook(), async () => {})).rejects.toThrow(); expect(writes).toBe(0);
  stored = {}; vi.stubGlobal("navigator", {});
  await expect(saveTradingBook(key, emptyBook(), emptyBook(), async () => {})).rejects.toThrow(/coordinar/); expect(writes).toBe(0);
});

it("updates the loan through the reviewed register without changing the recorded partial close", async () => {
  const scope = "a".repeat(64), verifyAccount = vi.fn(async () => {});
  const instrument = (id: string): TradingInstrument => ({ id, symbol: id, market: "bm", currency: "ARS", settlement: "2", cfi: "DBXXXX", quantityUnit: "nominales" });
  const exit = { quantity: 50, price: 10, at: "2026-01-06T13:00:00.000Z", closeId: "first" };
  const operation: RatioOperation = { id: "ratio", direction: 1, fx: 1, commission: 0, targetRatio: null, openedAt: "2026-01-02T13:00:00.000Z", legs: [
    { instrument: instrument("A"), side: 1, quantity: 100, entry: 10, factor: 1, step: 1, ddmm: 0, exits: [exit] },
    { instrument: instrument("B"), side: -1, quantity: 100, entry: 10, factor: 1, step: 1, ddmm: 0, exits: [exit] },
  ] };
  const initial = emptyBook();
  const book = await saveTradingBook(key, initial, { ...initial, operations: [operation] }, verifyAccount);
  const register = { scope, book, verifyAccount, referenceFactors: {} };
  const reviewed = { id: operation.id, snapshot: JSON.stringify(operation) };
  const loan = { startDate: "2026-01-05", annualRate: 2 };
  for (const startDate of ["2026-01-03", "2026-01-10"]) {
    await expect(updateReviewedSecuritiesLoan(register, reviewed, 1, { ...loan, startDate })).rejects.toThrow(/liquidación/);
  }
  expect(writes).toBe(1);
  const updated = await updateReviewedSecuritiesLoan(register, reviewed, 1, loan);
  expect(updated.schema).toBe(6);
  expect(updated.operations[0].legs[1]).toEqual({ ...operation.legs[1], securitiesLoan: loan });
  await expect(updateReviewedSecuritiesLoan({ ...register, book: updated }, reviewed, 1)).rejects.toThrow(/operación cambió/i);
  const cleared = await updateReviewedSecuritiesLoan({ ...register, book: updated }, { ...reviewed, snapshot: JSON.stringify(updated.operations[0]) }, 1);
  expect(cleared.schema).toBe(1);
  expect(cleared.operations[0].legs[1]).toEqual({ ...operation.legs[1], securitiesLoanDisabled: true });
  expect((await readTradingBook(key)).operations).toEqual(cleared.operations);

  const confirmed = { ...loan, startDate: "2026-01-03" };
  const restored: RatioOperation = { ...operation, legs: [operation.legs[0], { ...operation.legs[1], securitiesLoan: confirmed }] };
  const restoredBook = await saveTradingBook(key, cleared, { ...cleared, operations: [restored] }, verifyAccount);
  const repriced = await updateReviewedSecuritiesLoan({ ...register, book: restoredBook },
    { ...reviewed, snapshot: JSON.stringify(restored) }, 1, { ...confirmed, annualRate: 4 });
  expect(repriced.operations[0].legs[1].securitiesLoan).toEqual({ ...confirmed, annualRate: 4 });
});
