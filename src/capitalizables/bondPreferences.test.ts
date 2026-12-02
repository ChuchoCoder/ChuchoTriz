import { afterEach, expect, it, vi } from "vitest";
import { bonds, defaultMepPair, maximumBonds } from "./bonds";
import { readBondPreferences, readCashFlows, saveCustomBond, saveMepPair, toggleBond } from "./bondPreferences";

afterEach(() => vi.unstubAllGlobals());

function mockStorage(stored: Record<string, unknown> = {}) {
  vi.stubGlobal("chrome", { storage: { local: {
    get: async () => ({ ...stored }),
    set: async (values: Record<string, unknown>) => { Object.assign(stored, values); },
    remove: async (key: string) => { delete stored[key]; },
  } } });
  return stored;
}

it("preselecciona los cuatro bonos y el par oficial configurado por defecto", () => {
  expect(readBondPreferences({})).toEqual({ items: bonds, mep: defaultMepPair });
  expect(readBondPreferences({ "BondCurve:mep": { ars: "AL30", usd: "AL30" } }).mep).toEqual(defaultMepPair);
});

it("conserva inclusiones, exclusiones y configuración del par al volver a leer el almacenamiento", async () => {
  const stored = mockStorage();
  await toggleBond("AL30", false);
  await saveMepPair({ ars: " gd30 ", usd: "gd30d" });
  const option = { issuer: "ON de prueba", category: "on" as const, species: { USD: "DEMO30D" }, flows: [] };
  await saveCustomBond(option);
  expect(readBondPreferences(stored).items.map(bond => bond.id)).toEqual(["GD30", "YMCJ", "BA37", "DEMO30D"]);
  expect(readBondPreferences(stored).mep).toEqual({ ars: "GD30", usd: "GD30D" });
  const flows = readCashFlows("2028-06-30;3,50;0\n2028-12-31\t3.50\t100");
  await saveCustomBond({ ...option, flows }, "DEMO30D");
  expect(readBondPreferences(stored).items.at(-1)?.flows).toEqual(flows);
  await expect(saveCustomBond({ ...option, species: { USD: "GD30D" } })).rejects.toThrow(/asignada/);
  await toggleBond("DEMO30D", false);
  await toggleBond("AL30", true);
  expect(readBondPreferences(stored).items).toEqual(bonds);
});

it("impide reincorporar un bono inicial si desplazaría uno ya guardado", async () => {
  const stored = mockStorage({ "BondCurve:instrument:AL30": null });
  for (let i = 0; i <= maximumBonds - bonds.length; i++) {
    const id = `DEMO${i}`;
    stored[`BondCurve:instrument:${id}`] = { id, issuer: id, category: "on", species: { USD: id }, flows: [] };
  }
  const before = readBondPreferences(stored).items;
  expect(before).toHaveLength(maximumBonds);
  await expect(toggleBond("AL30", true)).rejects.toThrow(/máximo/);
  expect(readBondPreferences(stored).items).toEqual(before);
});

it("rechaza fechas inválidas, duplicadas y capital superior al original", () => {
  expect(readCashFlows("")).toEqual([]);
  expect(() => readCashFlows("2028-02-31;5;0")).toThrow(/fila 1/);
  expect(() => readCashFlows("2028-06-30;3;50\n2028-06-30;4;50")).toThrow(/repetidas/);
  expect(() => readCashFlows("2028-06-30;3;60\n2028-12-30;4;41")).toThrow(/capital total/);
});
