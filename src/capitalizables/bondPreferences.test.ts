import { afterEach, expect, it, vi } from "vitest";
import { bonds, defaultMepPair, maximumBonds } from "./bonds";
import { readBondPreferences, readCashFlows, removeBond, restoreBond, saveBond, saveMepPair } from "./bondPreferences";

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
  expect(readBondPreferences({})).toEqual({ items: bonds, excluded: [], mep: defaultMepPair });
  expect(readBondPreferences({ "BondCurve:mep": { ars: "AL30", usd: "AL30" } }).mep).toEqual(defaultMepPair);
});

it("conserva inclusiones, exclusiones y configuración del par al volver a leer el almacenamiento", async () => {
  const stored = mockStorage();
  const al30 = await removeBond("AL30");
  await saveMepPair({ ars: " gd30 ", usd: "gd30d" });
  const option = { issuer: "ON de prueba", category: "on" as const, species: { USD: "DEMO30D" }, flows: [] };
  await saveBond(option);
  expect(readBondPreferences(stored).items.map(bond => bond.id)).toEqual(["GD30", "YMCJ", "BA37", "DEMO30D"]);
  expect(readBondPreferences(stored).mep).toEqual({ ars: "GD30", usd: "GD30D" });
  const flows = readCashFlows("2028-06-30;3,50;0\n2028-12-31\t3.50\t100");
  await saveBond({ ...option, flows }, readBondPreferences(stored).items.at(-1));
  expect(readBondPreferences(stored).items.at(-1)?.flows).toEqual(flows);
  await expect(saveBond({ ...option, species: { USD: "GD30D" } })).rejects.toThrow(/asignada/);
  const deletedCustom = await removeBond("DEMO30D");
  await restoreBond(deletedCustom);
  expect(readBondPreferences(stored).items.at(-1)?.flows).toEqual(flows);
  await removeBond("DEMO30D");
  await restoreBond(al30);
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
  const al30 = readBondPreferences(stored).excluded[0];
  expect(al30).toEqual(bonds[0]);
  await expect(restoreBond(al30)).rejects.toThrow(/hasta 80/);
  expect(readBondPreferences(stored).items).toEqual(before);
});

it("rechaza fechas inválidas, duplicadas y capital superior al original", () => {
  expect(readCashFlows("")).toEqual([]);
  expect(() => readCashFlows("2028-02-31;5;0")).toThrow(/pago 1/);
  expect(() => readCashFlows("2028-06-30;3;50\n2028-06-30;4;50")).toThrow(/repetidas/);
  expect(() => readCashFlows("2028-06-30;3;60\n2028-12-30;4;41")).toThrow(/capital total/);
});

it("conserva la edición de un bono inicial al quitarlo y reincorporarlo sin alterar el MEP", async () => {
  const stored = mockStorage();
  const ypf = bonds.find(bond => bond.id === "YMCJ")!;
  const updated = { ...ypf, issuer: "YPF USD 2033", flows: readCashFlows("2033-09-30;3,5;100") };
  await saveBond(updated, ypf);
  expect(readBondPreferences(stored).items.find(bond => bond.id === ypf.id)).toEqual(updated);
  await expect(saveBond({ ...ypf, issuer: "Edición anterior" }, ypf)).rejects.toThrow(/cambió en otra pestaña/);
  const removed = await removeBond(ypf.id);
  expect(readBondPreferences(stored).excluded).toEqual([updated]);
  await expect(saveBond(updated, ypf)).rejects.toThrow(/dejó de estar incluido/);
  await restoreBond(removed);
  const { items, excluded, mep } = readBondPreferences(stored);
  expect(items.find(bond => bond.id === ypf.id)).toEqual(updated);
  expect(excluded).toEqual([]);
  expect(mep).toEqual(defaultMepPair);
});
