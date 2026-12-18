import { afterEach, describe, expect, it, vi } from "vitest";
import { PresetValidationError, serializePresets, toDraft } from "./InstrumentPresetsSettings";
import { requestPreferenceWrite } from "./preferencesStorage";
import { presetsFor } from "./PresetBook";

afterEach(() => { vi.unstubAllGlobals(); });

describe("instrument settings drafts", () => {
  it("persists rules without resolving them and normalizes lowercase divisors", () => {
    const book = { AL30: [{ cantidad: 100000, mostrar: "R5" as const }, { cantidad: 100, mostrar: 0 }] };
    expect(serializePresets(toDraft(book))).toEqual(book);
    expect(serializePresets({ AL30: [{ cantidad: "100000", mostrar: "r005" }] })).toEqual({
      AL30: [{ cantidad: 100000, mostrar: "R5" }],
    });
  });
  it("preserves prefix precedence and saves only the preset book", async () => {
    const book = { GGALD: [{ cantidad: 100, mostrar: 10 }], GGALC: [{ cantidad: 500, mostrar: 50 }] };
    const draft = toDraft(book);
    expect(Object.keys(draft).sort((a, b) => a.localeCompare(b, "es"))).toEqual(["GGALC", "GGALD"]);
    const serialized = serializePresets(draft);
    expect(presetsFor(serialized, "GGAL")).toEqual(presetsFor(book, "GGAL"));
    expect(Object.keys(serialized)).toEqual(["GGALD", "GGALC"]);
    let stored = {};
    const set = vi.fn(async (values: object) => { stored = values; });
    const get = vi.fn(async () => stored);
    vi.stubGlobal("chrome", { storage: { local: { get, set } } });
    await expect(requestPreferenceWrite({ type: "preferences:save-book", expected: null, book: serialized }))
      .resolves.toEqual({ saved: true, book });
    expect(set).toHaveBeenCalledTimes(1);
    expect(set).toHaveBeenCalledWith({ InstrumentPresets: book });
  });

  it("round trips preset order, zero display quantity and large peso values", () => {
    const book = {
      PESOS: [{ cantidad: 100000000, mostrar: 0 }, { cantidad: 100, mostrar: 0 }],
      AL30: [{ cantidad: 200000, mostrar: 20000 }, { cantidad: 50000, mostrar: 5000 }],
    };
    expect(serializePresets(toDraft(book))).toEqual(book);
  });

  it.each([["", "0"], ["0", "0"], ["1.5", "0"], ["100", "-1"], ["100", ""],
    ["100", "2.5"], ["9007199254740992", "0"], ["1e2", "0"], ["100", "101"],
    ["100", "R0"], ["100", "R1"], ["100", "R2.5"], ["100", "R9007199254740992"],
    ["100", "R5 100/10"], ["100", "0\nGD30 100/10"], ["100", " 10"], ["100/10 200", "5"]])(
    "uses PresetBook validation for cantidad=%s mostrar=%s", (cantidad, mostrar) => {
      expect(() => serializePresets({ AL30: [{ cantidad: "100", mostrar: "0" }], GGAL: [{ cantidad, mostrar }] }))
        .toThrowError(PresetValidationError);
      try { serializePresets({ GGAL: [{ cantidad, mostrar }] }); }
      catch (error) { expect((error as PresetValidationError).ticker).toBe("GGAL"); }
    });

  it("rejects an instrument without presets, matching the existing parser", () => {
    expect(() => serializePresets({ AL30: [] })).toThrow("Falta al menos un Preset");
  });

  it("does not mutate loaded defaults while editing", () => {
    const book = { AL30: [{ cantidad: 200000, mostrar: 20000 }] };
    const draft = toDraft(book);
    draft.AL30[0].cantidad = "1";
    draft.AL30.push({ cantidad: "2", mostrar: "0" });
    expect(book).toEqual({ AL30: [{ cantidad: 200000, mostrar: 20000 }] });
  });
});
