import { afterEach, expect, it, vi } from "vitest";
import { bonds, defaultMepPair, initialBonds, maximumBonds } from "./bonds";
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

it("recupera la ley del catálogo para un soberano guardado antes de incorporar ese campo", async () => {
  const gd30 = bonds.find(bond => bond.id === "GD30")!;
  const { law, ...legacy } = gd30;
  const stored = mockStorage({ "BondCurve:instrument:GD30": { ...legacy, issuer: "Mi GD30" } });
  const saved = readBondPreferences(stored).items.find(bond => bond.id === gd30.id)!;
  expect(saved).toMatchObject({ law, issuer: "Mi GD30" });
  await saveBond({ ...saved, law: null }, saved);
  expect(readBondPreferences(stored).items.find(bond => bond.id === gd30.id)?.law).toBeNull();
  const replaced = readBondPreferences({
    "BondCurve:instrument:GD30": { ...legacy, species: { USD: "NUEVOD" } },
  }).items.find(bond => bond.id === gd30.id)!;
  expect(replaced).toMatchObject({ species: { USD: "NUEVOD" } });
  expect(replaced.law).toBeUndefined();
});

it("conserva inclusiones, exclusiones y configuración del par al volver a leer el almacenamiento", async () => {
  const stored = mockStorage();
  const al30 = await removeBond(bonds[0]);
  await saveMepPair({ ars: " gd30 ", usd: "gd30d" });
  const option = { issuer: "ON de prueba", category: "on" as const, species: { USD: "DEMO30D" }, flows: [] };
  await saveBond(option);
  expect(readBondPreferences(stored).items.map(bond => bond.id))
    .toEqual([...bonds.filter(bond => bond.id !== "AL30").map(bond => bond.id), "DEMO30D"]);
  expect(readBondPreferences(stored).mep).toEqual({ ars: "GD30", usd: "GD30D" });
  const flows = readCashFlows("2028-06-30;3,50;0\n2028-12-31\t3.50\t100");
  await saveBond({ ...option, flows }, readBondPreferences(stored).items.at(-1));
  expect(readBondPreferences(stored).items.at(-1)?.flows).toEqual(flows);
  await expect(saveBond({ ...option, species: { USD: "GD30D" } })).rejects.toThrow(/asignada/);
  const deletedCustom = await removeBond(readBondPreferences(stored).items.at(-1)!);
  await restoreBond(deletedCustom);
  expect(readBondPreferences(stored).items.at(-1)?.flows).toEqual(flows);
  await removeBond(deletedCustom);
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
  await expect(removeBond(ypf)).rejects.toThrow(/cambió en otra pestaña/);
  expect(readBondPreferences(stored).items.find(bond => bond.id === ypf.id)).toEqual(updated);
  const removed = await removeBond(updated);
  expect(readBondPreferences(stored).excluded).toEqual([updated]);
  await expect(saveBond(updated, ypf)).rejects.toThrow(/dejó de estar incluido/);
  await restoreBond(removed);
  const { items, excluded, mep } = readBondPreferences(stored);
  expect(items.find(bond => bond.id === ypf.id)).toEqual(updated);
  expect(excluded).toEqual([]);
  expect(mep).toEqual(defaultMepPair);
});

it("prioriza las configuraciones existentes al incorporar el catálogo ampliado", async () => {
  const stored = mockStorage({
    "BondCurve:instrument:AL30": null,
    "BondCurve:instrument:VISTA": { id: "VISTA", issuer: "Mi ON de Vista", category: "on", species: { USD: "VSCXD" }, flows: [] },
  });
  const prefs = readBondPreferences(stored);
  expect(prefs.items.find(bond => bond.id === "VISTA")?.issuer).toBe("Mi ON de Vista");
  expect(prefs.items.some(bond => bond.id === "VSCXO")).toBe(false);
  expect(prefs.excluded.map(bond => bond.id)).toEqual(["AL30", "VSCXO"]);
  const vista = await removeBond(prefs.items.find(bond => bond.id === "VISTA")!);
  expect(readBondPreferences(stored).items.some(bond => bond.species.USD === "VSCXD")).toBe(false);
  await restoreBond(vista);
  expect(readBondPreferences(stored).items.find(bond => bond.species.USD === "VSCXD")).toEqual(vista);
});

it("deshace un borrado con el catálogo inicial lleno sin activar un instrumento dormido", async () => {
  const stored = mockStorage(Object.fromEntries(Array.from({ length: maximumBonds - initialBonds.length }, (_, index) => {
    const id = `DEMO${index}`;
    return [`BondCurve:instrument:${id}`, { id, issuer: id, category: "on", species: { USD: id }, flows: [] }];
  })));
  const before = readBondPreferences(stored).items;
  expect(before).toHaveLength(maximumBonds);
  const removed = await removeBond(before.find(bond => bond.id === "DEMO0")!);
  expect(readBondPreferences(stored).items).toHaveLength(maximumBonds - 1);
  await restoreBond(removed);
  expect(readBondPreferences(stored).items).toEqual(before);
});

it("conserva la edición de un bono excluido si una especie quedó asignada a otro", async () => {
  const stored = mockStorage();
  const al29 = bonds.find(bond => bond.id === "AL29")!;
  await saveBond({ ...al29, species: { USD: "ALT29D" } }, al29);
  await removeBond(readBondPreferences(stored).items.find(bond => bond.id === "AL29")!);
  await saveBond({ issuer: "Otro título", category: "on", species: { ARS: "AARD", USD: "ALT29D" }, flows: [] });
  const excluded = readBondPreferences(stored).excluded.find(bond => bond.id === "AL29")!;
  expect(excluded.species.USD).toBe("ALT29D");
  await expect(restoreBond(excluded)).rejects.toThrow(/asignada/);
});
