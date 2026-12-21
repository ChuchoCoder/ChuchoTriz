import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ratioSyncSeeds, readSyncSnapshot, writeSyncSnapshot } from "./chromeSyncSnapshot";
import { backupPreferences, restorePreferences } from "./preferencesSync";
import { applyPreferenceWrite, requestPreferenceWrite, type PreferenceWrite } from "./preferencesStorage";
import { backupMonitor, backupOpenOperations, mergeOpenOperations, readMonitor, readOpenOperations, replaceMonitor } from "./ratios/monitorSync";
import { defaultBook, parse } from "./PresetBook";
import { closeOperation, emptyBook, MAX_OPERATIONS, type RatioOperation, type TradingBook, type TradingInstrument } from "./ratios/trading";

function storage(initial: Record<string, unknown> = {}) {
  const values = { ...initial };
  return {
    values,
    getKeys: vi.fn(async () => Object.keys(values)),
    getBytesInUse: vi.fn(async () => Object.entries(values).reduce((total, [key, value]) =>
      total + new TextEncoder().encode(key + JSON.stringify(value)).length, 0)),
    get: vi.fn(async (key: string | string[] | null) => key === null ? { ...values } :
      Object.fromEntries([key].flat().filter(name => Object.hasOwn(values, name)).map(name => [name, values[name]]))),
    set: vi.fn(async (update: Record<string, unknown>) => { Object.assign(values, update); }),
    remove: vi.fn(async (keys: string[]) => { for (const key of keys) delete values[key]; }),
  };
}

let local: ReturnType<typeof storage>, sync: ReturnType<typeof storage>;
beforeEach(() => {
  local = storage(); sync = storage();
  vi.stubGlobal("chrome", { storage: { local, sync } });
});
afterEach(() => vi.unstubAllGlobals());

it("serializes preset writes and restores from different extension views", async () => {
  const book = (cantidad: number) => ({ AL30: [{ cantidad, mostrar: 0 }] });
  local.values.InstrumentPresets = book(1);
  await writeSyncSnapshot("preferences", { InstrumentPresets: book(3) });
  let receivedRestore!: () => void;
  const restoreDispatched = new Promise<void>(resolve => { receivedRestore = resolve; });
  const sendMessage = vi.fn((message: PreferenceWrite) => {
    if (message.type === "preferences:restore") receivedRestore();
    return applyPreferenceWrite(message);
  });
  vi.stubGlobal("chrome", { runtime: { id: "extension", sendMessage }, storage: { local, sync } });
  let release!: () => void, started!: () => void;
  const blocked = new Promise<void>(resolve => { release = resolve; });
  const writing = new Promise<void>(resolve => { started = resolve; });
  local.set.mockImplementationOnce(async update => {
    started();
    await blocked;
    Object.assign(local.values, update);
  });
  const saving = requestPreferenceWrite({ type: "preferences:save-book", expected: book(1), book: book(2) });
  await writing;
  const restoring = restorePreferences();
  try {
    await restoreDispatched;
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(local.set).toHaveBeenCalledTimes(1);
  } finally { release(); }
  await expect(saving).resolves.toEqual({ saved: true, book: book(2) });
  await restoring;
  expect(local.values.InstrumentPresets).toEqual(book(3));
  await expect(requestPreferenceWrite({ type: "preferences:save-book", expected: book(2), book: book(4) })).resolves.toEqual({ saved: false });
  expect(local.values.InstrumentPresets).toEqual(book(3));
  expect(sendMessage).toHaveBeenCalledTimes(3);
});

it("rejects writes to unrelated storage keys through the preference worker", async () => {
  await expect(applyPreferenceWrite({ type: "preferences:restore", snapshot: { "RatioOperationsV1:other": true } }))
    .rejects.toThrow("campo inválido");
  expect(local.set).not.toHaveBeenCalled();
});

it("recovers the selected preferences across local profiles and leaves other data out", async () => {
  const wanted = {
    InstrumentPresets: { AL: [{ cantidad: 400, mostrar: "R5" }], AL30: [{ cantidad: 200, mostrar: 0, sumar: true }] },
    "AutocompleteInstrument:AL30": false,
    TicketPositionVisible: false, ChuchoTrizSidebarShortcuts: true,
    OptionsOperationsLocale: "en-US", OptionsOperationsDateLocale: "auto",
  };
  Object.assign(local.values, wanted, {
    "OptionsPositionAccountingV1:private": "POSITION", "RatioOperationsV1:private": "SOURCE", Autocomplete: true,
    QuickQuantitiesEnabled: true, TicketPositionProjectionEnabled: true,
  });
  await backupPreferences();
  expect(await readSyncSnapshot("preferences")).toEqual(wanted);

  const destination = storage({ "RatioOperationsV1:private": "DESTINATION", "AutocompleteInstrument:GGAL": true,
    OptionsOperationsNumberLocale: "es-AR", QuickQuantitiesEnabled: false, TicketPositionProjectionEnabled: false });
  vi.stubGlobal("chrome", { storage: { local: destination, sync } });
  await restorePreferences();
  expect(destination.values).toEqual({ ...wanted, "RatioOperationsV1:private": "DESTINATION",
    "AutocompleteInstrument:GGAL": null, OptionsOperationsNumberLocale: null,
    QuickQuantitiesEnabled: false, TicketPositionProjectionEnabled: false });
  expect(destination.set).toHaveBeenCalledTimes(1);
  expect(local.get.mock.calls.flat(2)).not.toContain("RatioOperationsV1:private");
  expect(destination.get.mock.calls.flat(2)).not.toContain("RatioOperationsV1:private");
  expect(local.get.mock.calls.flat(2)).not.toContain(null);
  expect(JSON.stringify(sync.values)).not.toContain("POSITION");
});

it("accepts reordered preset fields while requiring the matching priority of tickers", async () => {
  const book = { AL30D: [{ cantidad: 25, mostrar: 0 }], AL30C: [{ cantidad: 20, mostrar: 5 }] };
  await writeSyncSnapshot("preferences", { InstrumentPresets: book });
  const reverseFields = (ticker: keyof typeof book) => book[ticker].map(({ mostrar, cantidad }) => ({ mostrar, cantidad }));
  local.set.mockImplementationOnce(async () => {
    local.values.InstrumentPresets = { AL30D: reverseFields("AL30D"), AL30C: reverseFields("AL30C") };
  });
  await expect(restorePreferences()).resolves.toBeUndefined();
  local.set.mockImplementationOnce(async () => {
    local.values.InstrumentPresets = { AL30C: reverseFields("AL30C"), AL30D: reverseFields("AL30D") };
  });
  await expect(restorePreferences()).rejects.toThrow("Se aplicó la copia");
  expect(Object.keys(local.values.InstrumentPresets as object)).toEqual(["AL30C", "AL30D"]);
});

it("accepts reordered tickers when the partial matching priority is unchanged", async () => {
  const a = [{ cantidad: 25, mostrar: 0 }], g = [{ cantidad: 20, mostrar: 5 }];
  await writeSyncSnapshot("preferences", { InstrumentPresets: { GD30: g, AL30: a } });
  local.set.mockImplementationOnce(async update => {
    Object.assign(local.values, update, { InstrumentPresets: { AL30: a, GD30: g } });
  });
  await expect(restorePreferences()).resolves.toBeUndefined();
});

it("reconciles an unseen Autocomplete key written from another origin before reporting success", async () => {
  await writeSyncSnapshot("preferences", { "AutocompleteInstrument:AL30": false });
  local.set.mockImplementationOnce(async update => {
    Object.assign(local.values, update, { "AutocompleteInstrument:GGAL": true });
  });
  await restorePreferences();
  expect(local.values["AutocompleteInstrument:AL30"]).toBe(false);
  expect(local.values["AutocompleteInstrument:GGAL"]).toBeNull();
  expect(local.set).toHaveBeenCalledTimes(2);
});

it("rejects incomplete, corrupted and oversized copies before changing the destination", async () => {
  await writeSyncSnapshot("preferences", {
    InstrumentPresets: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`T${i}`, [{ cantidad: 27, mostrar: 0 }]])),
  });
  expect(Object.keys(sync.values).length).toBeGreaterThan(2);
  const part = Object.keys(sync.values).find(key => key.endsWith(":0"))!;
  sync.values[part] = String(sync.values[part]) + "changed";
  await expect(restorePreferences()).rejects.toThrow("copia completa");
  expect(local.set).not.toHaveBeenCalled();
  expect(local.remove).not.toHaveBeenCalled();
  sync.set.mockClear();
  await expect(writeSyncSnapshot("too-big", "á".repeat(60000))).rejects.toThrow("supera el espacio");
  expect(sync.set).not.toHaveBeenCalled();
});

it("preserves a preset book made by the existing parser including long custom symbols", async () => {
  const ticker = "A".repeat(101);
  const { book, errors } = parse(`${ticker} 200/R5 +100`);
  expect(errors).toEqual([]);
  const wanted = { ...defaultBook, ...book, "+LEGACY": [{ cantidad: 200, mostrar: 0 }], EMPTY: [] };
  local.values.InstrumentPresets = wanted;
  await backupPreferences();
  expect(await readSyncSnapshot("preferences")).toEqual({ InstrumentPresets: wanted });
});

it("requires an explicit new publication to resolve distinct copies, independently of clock skew", async () => {
  const now = vi.spyOn(Date, "now");
  try {
    now.mockReturnValue(100);
    await writeSyncSnapshot("preferences", { content: "A".repeat(7000) + "B".repeat(7000) });
    const first = sync, second = storage(first.values);
    now.mockReturnValue(110);
    await writeSyncSnapshot("preferences", { content: "C".repeat(7000) + "B".repeat(7000) });
    vi.stubGlobal("chrome", { storage: { local, sync: second } });
    const secondPayload = { content: "A".repeat(7000) + "D".repeat(7000) + "🐶" };
    now.mockReturnValue(90);
    await writeSyncSnapshot("preferences", secondPayload);
    const delivered = storage({ ...first.values, ...second.values });
    vi.stubGlobal("chrome", { storage: { local, sync: delivered } });
    await expect(readSyncSnapshot("preferences")).rejects.toThrow("Hay copias de distintos equipos");
    expect(Object.keys(delivered.values).filter(key => key.includes(":index:"))).toHaveLength(2);
    await writeSyncSnapshot("preferences", secondPayload);
    expect(Object.keys(delivered.values).filter(key => key.includes(":index:"))).toHaveLength(1);
    expect(await readSyncSnapshot("preferences")).toEqual(secondPayload);
    vi.stubGlobal("chrome", { storage: { local, sync: storage({ ...first.values, ...delivered.values }) } });
    expect(await readSyncSnapshot("preferences")).toEqual(secondPayload);
  } finally {
    now.mockRestore();
  }
});

it("retains both initial Monitor seeds when two replicas publish independently", async () => {
  const [firstSeed] = await ratioSyncSeeds(true);
  const first = sync, second = storage();
  vi.stubGlobal("chrome", { storage: { local, sync: second } });
  const [secondSeed] = await ratioSyncSeeds(true);
  expect(secondSeed).not.toBe(firstSeed);
  await backupMonitor([secondSeed], { watch: [] });
  const delivered = storage({ ...first.values, ...second.values });
  vi.stubGlobal("chrome", { storage: { local, sync: delivered } });
  const seeds = await ratioSyncSeeds(false);
  expect(seeds).toEqual([firstSeed, secondSeed].sort());
  expect(await readMonitor(seeds)).toEqual({ watch: [], watchGroups: [] });
});

it("retires all parts declared by a previous index even when some have not arrived", async () => {
  await writeSyncSnapshot("preferences", { content: "A".repeat(14000) });
  const latePart = Object.keys(sync.values).find(key => key.endsWith(":2"))!;
  delete sync.values[latePart];
  sync.set.mockClear();
  await writeSyncSnapshot("preferences", { content: "B" });
  expect(sync.set.mock.calls[0][0][latePart]).toBe("");
  expect(sync.remove).toHaveBeenCalledWith(expect.arrayContaining([latePart]));
  expect(await readSyncSnapshot("preferences")).toEqual({ content: "B" });
});

it("reclaims late fragments of a replaced snapshot on an identical save", async () => {
  await writeSyncSnapshot("preferences", { content: "A".repeat(89000) });
  const late = Object.fromEntries(Object.entries(sync.values).filter(([key]) => !key.includes(":index:")));
  for (const key of Object.keys(late)) delete sync.values[key];
  const current = { content: "B" };
  await writeSyncSnapshot("preferences", current);
  const unknown = "ChuchoTrizSyncV1:preferences:" + crypto.randomUUID() + ":0";
  Object.assign(sync.values, late, { [unknown]: "pending" });
  sync.set.mockClear();
  await writeSyncSnapshot("preferences", current);
  expect(sync.set).not.toHaveBeenCalled();
  expect(Object.keys(late).every(key => !Object.hasOwn(sync.values, key))).toBe(true);
  expect(sync.values[unknown]).toBe("pending");
  await writeSyncSnapshot("preferences", { content: "C".repeat(14000) });
  expect(await readSyncSnapshot("preferences")).toEqual({ content: "C".repeat(14000) });
});

it("resolves competing Monitor backups for one account across initialized seeds", async () => {
  const first = "a".repeat(64), second = "b".repeat(64);
  const instrument: TradingInstrument =
    { id: "AL30", symbol: "AL30", market: "bm", currency: "ARS", settlement: "2", cfi: "ESXXXX", quantityUnit: "nominales" };
  const watch = [{ id: "selected", a: instrument, b: { ...instrument, id: "GD30" } }];
  await backupMonitor([first], { watch: [] });
  await backupMonitor([second], { watch });
  await expect(readMonitor([first, second])).rejects.toThrow("Hay copias de distintos equipos");
  await backupMonitor([first, second], { watch });
  expect((await readMonitor([second, first])).watch[0].id).toBe("selected");
});

it("recovers an identical complete copy when another generation of it arrives incomplete", async () => {
  const wanted = { "AutocompleteInstrument:AL30": true };
  await writeSyncSnapshot("preferences", wanted);
  const missing = Object.keys(sync.values).find(key => key.endsWith(":0"))!;
  delete sync.values[missing];
  const complete = storage();
  vi.stubGlobal("chrome", { storage: { local, sync: complete } });
  await writeSyncSnapshot("preferences", wanted);
  const delivered = storage({ ...sync.values, ...complete.values });
  vi.stubGlobal("chrome", { storage: { local, sync: delivered } });
  await expect(readSyncSnapshot("preferences")).resolves.toEqual(wanted);
});

it("applies only the ordered watchlist of the requested opaque account", async () => {
  const instrument = (ticker: string): TradingInstrument =>
    ({ id: ticker, symbol: ticker, market: "bm", currency: "ARS", settlement: "2", cfi: "ESXXXX", quantityUnit: "nominales" });
  const a = instrument("AL30"), b = instrument("GD30"), c = { ...instrument("REF"), priceFactor: 100 };
  const scope = "a".repeat(64);
  const group = { id: crypto.randomUUID(), name: "Bonos" };
  const watch = [{ id: "second", a, b, c, groupId: group.id }, { id: "first", a: b, b: a }];
  await backupMonitor([scope], { watch, watchGroups: [group] });
  await expect(readMonitor(["b".repeat(64)])).rejects.toThrow("Todavía no hay una copia");
  const operations: TradingBook["operations"] = [{
    id: "manual", openedAt: "2026-01-01T13:00:00.000Z", direction: 1, commission: 0, fx: 1,
    targetRatio: null, legs: [
      { instrument: a, side: 1, quantity: 10, entry: 100, factor: 1, step: 1, ddmm: 0, exits: [] },
      { instrument: b, side: -1, quantity: 10, entry: 100, factor: 1, step: 1, ddmm: 0, exits: [] },
    ],
  }];
  const next = replaceMonitor({ ...emptyBook(), watchGroups: [{ id: crypto.randomUUID(), name: "Anterior" }],
    operations }, await readMonitor([scope]));
  expect(next.watch).toEqual(watch);
  expect(next.watchGroups).toEqual([group]);
  expect(next.operations).toBe(operations);
  expect(next.watchDefaults).toBe(1);
  expect(JSON.stringify(sync.values)).not.toContain("manual");

  await writeSyncSnapshot("monitor-" + scope, watch.map(({ groupId: _, ...pair }) => pair));
  const legacy = replaceMonitor(next, await readMonitor([scope]));
  expect(legacy.watchGroups).toBe(next.watchGroups);
  expect(legacy.watch).toEqual(watch);
  expect(legacy.operations).toBe(operations);
});

it("rejects a Monitor snapshot when a row references an absent group", async () => {
  const a: TradingInstrument =
    { id: "AL30", symbol: "AL30", market: "bm", currency: "ARS", settlement: "2", cfi: "ESXXXX", quantityUnit: "nominales" };
  await expect(backupMonitor(["a".repeat(64)], {
    watch: [{ id: "pair", a, b: { ...a, id: "GD30" }, groupId: crypto.randomUUID() }],
    watchGroups: [],
  })).rejects.toThrow("grupo inexistente");
  expect(sync.set).not.toHaveBeenCalled();
});

it("copies open ratios with their partial closes and merges only operations missing locally", async () => {
  const a: TradingInstrument =
    { id: "AL30", symbol: "AL30", market: "bm", currency: "ARS", settlement: "2", cfi: "ESXXXX", quantityUnit: "nominales" };
  const b = { ...a, id: "GD30", symbol: "GD30" };
  const at = "2026-01-02T13:00:00.000Z";
  const open: RatioOperation = {
    id: "open", openedAt: "2026-01-01T13:00:00.000Z", direction: 1, commission: .3, fx: 1,
    targetRatio: 1.05, legs: [
      { instrument: a, side: 1, quantity: 10, entry: 100, factor: 1, step: 1, ddmm: 0, exits: [] },
      { instrument: b, side: -1, quantity: 10, entry: 100, factor: 1, step: 1, ddmm: 0, exits: [],
        securitiesLoan: { startDate: "2026-01-02", annualRate: 25 } },
    ],
  };
  const partial = closeOperation({ ...open, id: "partial" }, .5, [102, 98], at);
  const { securitiesLoan: _loan, ...short } = open.legs[1];
  const disabled: RatioOperation = { ...open, id: "loan-disabled",
    legs: [open.legs[0], { ...short, securitiesLoanDisabled: true }] };
  const closed = closeOperation({ ...open, id: "closed-source" }, 1, [102, 98], at);
  const scope = "a".repeat(64), otherScope = "b".repeat(64);
  const watch = [{ id: "pair", a, b }];
  const unknownField = { ...open, unexpected: "outside-copy" };
  await backupOpenOperations([scope], { ...emptyBook(), watch, operations: [unknownField, partial, disabled, closed] });
  const snapshot = await readOpenOperations([scope]);
  expect(snapshot).toEqual([open, partial, disabled]);
  expect(JSON.stringify(sync.values)).not.toMatch(/outside-copy|closed-source|"pair"/);
  await expect(readOpenOperations([otherScope])).rejects.toThrow("Todavía no hay una copia");
  await expect(readMonitor([scope])).rejects.toThrow("Todavía no hay una copia");

  const localClose = closeOperation(open, 1, [99, 101], at);
  const book = { ...emptyBook(), watch, operations: [{ ...open, id: "local-only" }, localClose] };
  const merged = mergeOpenOperations(book, snapshot);
  expect(merged.operations).toEqual([...book.operations, partial, disabled]);
  expect(merged.watch).toBe(watch);
  expect(merged.schema).toBe(6);
  expect(mergeOpenOperations(merged, snapshot)).toBe(merged);
  expect(() => mergeOpenOperations({ ...book,
    operations: Array.from({ length: MAX_OPERATIONS }, (_, i) => ({ ...open, id: String(i) })),
  }, snapshot)).toThrow("límite");

  await writeSyncSnapshot("ratio-operations-" + scope, [closed]);
  await expect(readOpenOperations([scope])).rejects.toThrow("formato inválido");
  await backupOpenOperations([scope], { ...emptyBook(), operations: [closed] });
  await expect(readOpenOperations([scope])).resolves.toEqual([]);
});
