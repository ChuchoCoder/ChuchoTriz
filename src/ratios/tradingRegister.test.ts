import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptyBook, type TradingBook } from "./trading";
import { observeTradingRegister } from "./tradingRegister";
import { tradingStorageKey } from "./tradingStorage";

const accountA = "a".repeat(64), accountB = "b".repeat(64);
const keyA = tradingStorageKey(accountA), keyB = tradingStorageKey(accountB);
const book = (revision: string): TradingBook => ({ ...emptyBook(), revision });
type Listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => void;
const listeners = new Set<Listener>();
const get = vi.fn<(key: string) => Promise<Record<string, unknown>>>();
const stop: (() => void)[] = [];
const emit = (key: string, newValue: unknown, area = "local") =>
  listeners.forEach(listener => listener({ [key]: { newValue } }, area));

function delayRead() {
  let resolve!: (value: Record<string, unknown>) => void;
  let reject!: (reason: Error) => void;
  get.mockImplementationOnce(() => new Promise((done, fail) => { resolve = done; reject = fail; }));
  return {
    async resolve(key: string, value: TradingBook) { resolve({ [key]: value }); await Promise.resolve(); },
    async reject() { reject(Error("Lectura anterior fallida")); await Promise.resolve(); },
  };
}

beforeEach(() => {
  get.mockReset().mockResolvedValue({});
  vi.stubGlobal("chrome", { storage: {
    local: { get },
    onChanged: { addListener: (listener: Listener) => listeners.add(listener), removeListener: (listener: Listener) => listeners.delete(listener) },
  } });
});

afterEach(() => {
  stop.splice(0).forEach(dispose => dispose());
  vi.unstubAllGlobals();
});

it("keeps the storage notification when the initial read resolves with an earlier revision", async () => {
  const pending = delayRead(), publish = vi.fn();
  stop.push(observeTradingRegister(accountA, publish));
  emit(keyA, book("new"));
  await pending.resolve(keyA, book("old"));
  expect(publish.mock.calls).toEqual([[{ book: book("new") }]]);
  expect(get).toHaveBeenCalledTimes(1);
});

it("ignores a superseded initial failure and still reports invalid and removed storage values", async () => {
  const pending = delayRead(), publish = vi.fn();
  stop.push(observeTradingRegister(accountA, publish));
  emit(keyA, book("confirmed"));
  await pending.reject();
  expect(publish).toHaveBeenCalledTimes(1);
  emit(keyA, { schema: 999 });
  expect(publish).toHaveBeenLastCalledWith({ book: book("confirmed"), error: expect.stringContaining("formato inválido") });
  emit(keyA, undefined);
  expect(publish).toHaveBeenLastCalledWith({ book: emptyBook() });
});

it("leaves a retired account silent and loads its current revision when observed again", async () => {
  const pending = delayRead(), retired = vi.fn(), other = vi.fn(), returned = vi.fn();
  const retire = observeTradingRegister(accountA, retired);
  retire();
  get.mockResolvedValueOnce({ [keyB]: book("other-account") });
  stop.push(observeTradingRegister(accountB, other));
  emit(keyA, book("ignored"));
  emit(keyB, book("ignored-sync"), "sync");
  await pending.resolve(keyA, book("old"));
  expect(retired).not.toHaveBeenCalled();
  expect(other.mock.calls).toEqual([[{ book: book("other-account") }]]);
  get.mockResolvedValueOnce({ [keyA]: book("latest") });
  stop.push(observeTradingRegister(accountA, returned));
  await Promise.resolve();
  await Promise.resolve();
  expect(returned.mock.calls).toEqual([[{ book: book("latest") }]]);
});
