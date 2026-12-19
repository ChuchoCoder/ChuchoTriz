import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { emptyBook, type TradingBook } from "./trading";
import { observeTradingRegister } from "./tradingRegister";
import { tradingStorageKey } from "./tradingStorage";

const accountA = "a".repeat(64), accountB = "b".repeat(64);
const keyA = tradingStorageKey(accountA), keyB = tradingStorageKey(accountB);
const book = (revision: string): TradingBook => ({ ...emptyBook(), revision, watchGroups: [] });
const initialGroups = ["Acciones", "Bonos", "Dólar", "CEDEARs"].map(name => expect.objectContaining({ name }));
type Listener = (changes: Record<string, chrome.storage.StorageChange>, area: string) => void;
const listeners = new Set<Listener>();
const get = vi.fn<(key: string) => Promise<Record<string, unknown>>>();
const observers: ReturnType<typeof observeTradingRegister>[] = [];
const stored = new Map<string, unknown>();
const emit = (key: string, oldValue: unknown, newValue: unknown, area = "local") =>
  listeners.forEach(listener => listener({ [key]: { oldValue, newValue } }, area));
const flushReads = async () => { await Promise.resolve(); await Promise.resolve(); };

function delayRead() {
  let resolve!: (value: Record<string, unknown>) => void;
  let reject!: (reason: Error) => void;
  get.mockImplementationOnce(() => new Promise((done, fail) => { resolve = done; reject = fail; }));
  return {
    async resolve(key: string, value: TradingBook) { resolve({ [key]: value }); await flushReads(); },
    async reject() { reject(Error("Lectura anterior fallida")); await flushReads(); },
  };
}

beforeEach(() => {
  stored.clear();
  get.mockReset().mockImplementation(async key => ({ [key]: stored.get(key) }));
  vi.stubGlobal("chrome", { storage: {
    local: { get },
    onChanged: { addListener: (listener: Listener) => listeners.add(listener), removeListener: (listener: Listener) => listeners.delete(listener) },
  } });
});

afterEach(() => {
  observers.splice(0).forEach(observer => observer.stop());
  vi.unstubAllGlobals();
});

it("keeps the storage notification when the initial read resolves with an earlier revision", async () => {
  const pending = delayRead(), publish = vi.fn();
  observers.push(observeTradingRegister(accountA, publish));
  stored.set(keyA, book("new"));
  emit(keyA, book("old"), book("new"));
  await pending.resolve(keyA, book("old"));
  expect(publish.mock.calls).toEqual([[{ book: book("new") }]]);
  expect(get).toHaveBeenCalledTimes(2);
});

it("ignores a superseded initial failure and still reports invalid and removed storage values", async () => {
  const pending = delayRead(), publish = vi.fn();
  observers.push(observeTradingRegister(accountA, publish));
  stored.set(keyA, book("confirmed"));
  emit(keyA, book("older"), book("confirmed"));
  await pending.reject();
  expect(publish).toHaveBeenCalledTimes(1);
  const invalid = { schema: 999 };
  stored.set(keyA, invalid);
  emit(keyA, book("confirmed"), invalid);
  expect(publish).toHaveBeenLastCalledWith({ book: book("confirmed"), error: expect.stringContaining("formato inválido") });
  stored.delete(keyA);
  emit(keyA, invalid, undefined);
  await flushReads();
  expect(publish).toHaveBeenLastCalledWith({ book: { ...emptyBook(), watchGroups: initialGroups } });
});

it("leaves a retired account silent and loads its current revision when observed again", async () => {
  const pending = delayRead(), retired = vi.fn(), other = vi.fn(), returned = vi.fn();
  const observer = observeTradingRegister(accountA, retired);
  observer.stop();
  stored.set(keyB, book("other-account"));
  observers.push(observeTradingRegister(accountB, other));
  emit(keyA, undefined, book("ignored"));
  emit(keyB, undefined, book("ignored-sync"), "sync");
  await pending.resolve(keyA, book("old"));
  expect(retired).not.toHaveBeenCalled();
  expect(other.mock.calls).toEqual([[{ book: book("other-account") }]]);
  stored.set(keyA, book("latest"));
  observers.push(observeTradingRegister(accountA, returned));
  await flushReads();
  expect(returned.mock.calls).toEqual([[{ book: book("latest") }]]);
});

it("does not publish a queued notification older than the displayed revision", async () => {
  const publish = vi.fn();
  stored.set(keyA, book("current"));
  observers.push(observeTradingRegister(accountA, publish));
  await flushReads();
  emit(keyA, book("first"), book("second"));
  await flushReads();
  expect(publish.mock.calls).toEqual([[{ book: book("current") }]]);
  expect(get).toHaveBeenCalledTimes(2);
});

it("reconciles a linked notification that arrives while a more recent revision is being read", async () => {
  const publish = vi.fn();
  stored.set(keyA, book("first"));
  observers.push(observeTradingRegister(accountA, publish));
  await flushReads();
  const pending = delayRead();
  stored.set(keyA, book("third"));
  emit(keyA, book("second"), book("third"));
  emit(keyA, book("first"), book("second"));
  await pending.resolve(keyA, book("third"));
  expect(publish.mock.calls).toEqual([[{ book: book("first") }], [{ book: book("third") }]]);
});

it("distinguishes a stored legacy book with an empty revision from a missing book", async () => {
  const publish = vi.fn(), legacy = { ...emptyBook(), watchDefaults: 1 };
  observers.push(observeTradingRegister(accountA, publish));
  await flushReads();
  emit(keyA, legacy, book("deleted"));
  await flushReads();
  expect(publish.mock.calls.every(([value]) => value.book.revision === "")).toBe(true);
  stored.set(keyA, legacy);
  emit(keyA, undefined, legacy);
  await flushReads();
  expect(publish).toHaveBeenLastCalledWith({ book: { ...legacy, watchGroups: initialGroups } });
});

it("decodes initial groups from a linked legacy notification and respects an explicit empty list", async () => {
  const publish = vi.fn(), first = book("first");
  stored.set(keyA, first);
  observers.push(observeTradingRegister(accountA, publish));
  await flushReads();

  const legacy = { ...emptyBook(), revision: "legacy" };
  stored.set(keyA, legacy);
  emit(keyA, first, legacy);
  expect(publish).toHaveBeenLastCalledWith({ book: { ...legacy, watchGroups: initialGroups } });

  const cleared = book("cleared");
  stored.set(keyA, cleared);
  emit(keyA, legacy, cleared);
  expect(publish).toHaveBeenLastCalledWith({ book: cleared });
  expect(get).toHaveBeenCalledTimes(1);
});

it("acknowledges a saved revision before its notification and never displaces a subsequent change", async () => {
  const publish = vi.fn();
  stored.set(keyA, book("first"));
  const observer = observeTradingRegister(accountA, publish);
  observers.push(observer);
  await flushReads();
  const initial = publish.mock.lastCall![0].book;
  const saved = book("second");
  observer.confirmWrite(initial, saved);
  emit(keyA, initial, saved);
  emit(keyA, saved, book("third"));
  observer.confirmWrite(initial, saved);
  expect(publish.mock.calls).toEqual([[{ book: initial }], [{ book: saved }], [{ book: book("third") }]]);
  expect(get).toHaveBeenCalledTimes(1);
});
