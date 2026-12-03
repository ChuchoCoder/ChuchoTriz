const snapshotPrefix = "ChuchoTrizSyncV1:";
const maxParts = 128;
const hexDigest = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();

async function checksum(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
}

function area() {
  if (!chrome.storage.sync) throw Error("Chrome Sync no está disponible en esta instalación.");
  return chrome.storage.sync;
}

function namespace(name: string) {
  return snapshotPrefix + name + ":";
}

function itemBytes(key: string, value: unknown) {
  return encoder.encode(key + JSON.stringify(value)).length;
}

export async function writeSyncSnapshot(name: string, value: unknown) {
  const sync = area(), prefix = namespace(name);
  const write = async () => {
    const raw = JSON.stringify(value);
    // 1,200 UTF-16 units fit within the per-item quota even with JSON escaping.
    const parts = raw.match(/[\s\S]{1,1200}/g) ?? [];
    if (!parts.length || parts.length > maxParts) throw Error("La configuración supera el espacio de Chrome Sync.");
    const current = await sync.get(null);
    const update: Record<string, unknown> = {
      [prefix + "index"]: { count: parts.length, digest: await checksum(raw) },
    };
    parts.forEach((part, index) => { update[prefix + index] = part; });
    // Retire old payload in the same write as the replacement index. Retaining
    // the empty slots avoids a separate removal racing with a newer snapshot.
    for (const key of Object.keys(current)) {
      if (key.startsWith(prefix) && !Object.hasOwn(update, key)) update[key] = "";
    }
    const projected = Object.entries({ ...current, ...update });
    if (projected.length > 512 || projected.reduce((total, [key, entry]) => total + itemBytes(key, entry), 0) > 102400) {
      throw Error("Chrome Sync está lleno. La copia local sigue disponible.");
    }
    await sync.set(update);
  };
  if (navigator.locks) await navigator.locks.request(snapshotPrefix + "write", write);
  else await write();
}

export async function readSyncSnapshot(name: string): Promise<unknown> {
  const prefix = namespace(name);
  const values = await area().get(null);
  const index = values[prefix + "index"] as { count?: number; digest?: string } | undefined;
  if (index === undefined) throw Error("Todavía no hay una copia para recuperar.");
  const { count, digest } = index ?? {};
  if (typeof count !== "number" || !Number.isInteger(count) || count < 1 || count > maxParts ||
      typeof digest !== "string" || !hexDigest.test(digest)) throw Error("La copia de Chrome Sync tiene un formato inválido.");
  const parts = Array.from({ length: count }, (_, i) => values[prefix + i]);
  if (parts.some(part => typeof part !== "string") || await checksum(parts.join("")) !== digest) {
    throw Error("Chrome Sync todavía no entregó una copia completa. Volvé a intentar.");
  }
  return JSON.parse(parts.join(""));
}

const ratioSeedKey = snapshotPrefix + "ratioSeed";

export async function monitorSyncSeed(create: boolean): Promise<string> {
  const sync = area();
  const load = async () => {
    const stored = (await sync.get(ratioSeedKey))[ratioSeedKey];
    if (typeof stored === "string" && hexDigest.test(stored)) return stored;
    if (stored !== undefined) throw Error("La vinculación del Monitor en Chrome Sync es inválida.");
    if (!create) throw Error("Todavía no hay una copia del Monitor para recuperar.");
    const salt = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
    await sync.set({ [ratioSeedKey]: salt });
    return salt;
  };
  return navigator.locks ? navigator.locks.request(ratioSeedKey, load) : load();
}
