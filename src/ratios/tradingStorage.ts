import { emptyBook, tradingBookSchema, validateBook, type TradingBook, type WatchGroup } from "./trading";

// Stable IDs let separate tabs agree before the account saves its first group configuration.
const defaultWatchGroups: readonly WatchGroup[] = [
  { id: "8c8823a0-2191-466c-84ab-b52ab030308c", name: "Acciones" },
  { id: "eee1c831-6ac9-4ccf-aa3f-895a7b100d74", name: "Bonos" },
  { id: "d4099e9d-8da5-4557-b44e-8b4557aba502", name: "Dólar" },
  { id: "2cc681bd-ee17-4f78-8020-a6f1c722930b", name: "CEDEARs" },
];

export function decodeLocalTradingBook(value: unknown): TradingBook {
  const book = value === undefined ? emptyBook() : validateBook(value);
  // An explicit list, even empty, records the groups the user chose to keep.
  return book.watchGroups === undefined ? { ...book, watchGroups: defaultWatchGroups.map(group => ({ ...group })) } : book;
}

export const tradingStorageKey = (scope: string) => {
  if (!/^[a-f0-9]{64}$/.test(scope)) throw Error("No se pudo identificar el registro local de la cuenta.");
  return "RatioOperationsV1:" + scope;
};
export async function readTradingBook(key: string): Promise<TradingBook> {
  const value = (await chrome.storage.local.get(key))[key];
  return decodeLocalTradingBook(value);
}
export async function verifyTradingBookRevision(key: string, revision: string): Promise<void> {
  const current = await readTradingBook(key);
  if (current.revision !== revision) throw Error("Otra pestaña actualizó este registro. Revisá los datos actualizados antes de repetir el cambio.");
}
export async function saveTradingBook(key: string, base: TradingBook, next: TradingBook, verify: () => Promise<void>): Promise<TradingBook> {
  if (!navigator.locks) throw Error("El navegador no permite coordinar el guardado del registro. Recargá Matriz.");
  return navigator.locks.request(key, async () => {
    await verify();
    await verifyTradingBookRevision(key, base.revision);
    const updated = decodeLocalTradingBook({ ...next, schema: tradingBookSchema(next.watch, next.operations), revision: crypto.randomUUID() });
    await verify();
    await chrome.storage.local.set({ [key]: updated });
    const saved = await readTradingBook(key);
    if (saved.revision !== updated.revision) throw Error("No se pudo confirmar el guardado. Recargá el registro antes de repetir el cambio.");
    return saved;
  });
}
