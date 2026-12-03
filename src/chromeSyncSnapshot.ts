const snapshotPrefix = "ChuchoTrizSyncV1:";
const maxParts = 128;
const hexDigest = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();
type Index = { generation: string; count: number; digest: string; savedAt: number };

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

function snapshotIndex(value: unknown): Index {
  const index = value as Partial<Index> | null;
  if (typeof index?.generation !== "string" || !/^[0-9a-f-]{36}$/.test(index.generation) ||
      typeof index.count !== "number" || !Number.isInteger(index.count) || index.count < 1 || index.count > maxParts ||
      typeof index.digest !== "string" || !hexDigest.test(index.digest) ||
      typeof index.savedAt !== "number" || !Number.isFinite(index.savedAt)) {
    throw Error("La copia de Chrome Sync tiene un formato inválido.");
  }
  return index as Index;
}

function partsFor(values: Record<string, unknown>, prefix: string, index: Index) {
  return Array.from({ length: index.count }, (_, i) => values[prefix + index.generation + ":" + i]);
}

export async function writeSyncSnapshot(name: string, value: unknown) {
  const sync = area(), prefix = namespace(name);
  const write = async () => {
    const raw = JSON.stringify(value);
    // 1,200 code points fit within the per-item quota even with JSON escaping.
    const parts = raw.match(/[\s\S]{1,1200}/gu) ?? [];
    if (!parts.length || parts.length > maxParts) throw Error("La configuración supera el espacio de Chrome Sync.");
    const current = await sync.get(null), indexKey = prefix + "index";
    const digest = await checksum(raw);
    // Only retire a generation that was actually published. Chrome can deliver
    // parts of another device's new generation before delivering its index.
    const previous = current[indexKey] === undefined ? undefined : snapshotIndex(current[indexKey]);
    if (previous?.digest === digest && partsFor(current, prefix, previous).join("") === raw) return;
    const generation = crypto.randomUUID();
    const update: Record<string, unknown> = {
      [indexKey]: { generation, count: parts.length, digest, savedAt: Math.max(Date.now(), (previous?.savedAt ?? 0) + 1) },
    };
    parts.forEach((part, index) => { update[prefix + generation + ":" + index] = part; });
    const obsolete = Object.keys(current).filter(key => key !== indexKey &&
      (previous !== undefined && key.startsWith(prefix + previous.generation + ":") ||
        key.startsWith(prefix) && current[key] === ""));
    for (const key of obsolete) update[key] = "";
    const projected = Object.entries({ ...current, ...update });
    if (projected.length > 512 || projected.reduce((total, [key, entry]) => total + itemBytes(key, entry), 0) > 102400) {
      throw Error("Chrome Sync está lleno. La copia local sigue disponible.");
    }
    await sync.set(update);
    // These keys cannot be reused by any future publication.
    if (obsolete.length) await sync.remove(obsolete).catch(() => {});
  };
  if (navigator.locks) await navigator.locks.request(snapshotPrefix + "write", write);
  else await write();
}

export async function readSyncSnapshot(name: string): Promise<unknown> {
  const prefix = namespace(name);
  const values = await area().get(null);
  if (values[prefix + "index"] === undefined) throw Error("Todavía no hay una copia para recuperar.");
  const index = snapshotIndex(values[prefix + "index"]);
  const parts = partsFor(values, prefix, index);
  if (parts.some(part => typeof part !== "string") || await checksum(parts.join("")) !== index.digest) {
    throw Error("Chrome Sync todavía no entregó una copia completa. Volvé a intentar.");
  }
  return JSON.parse(parts.join(""));
}

export async function latestSyncSnapshot(names: string[]): Promise<string | undefined> {
  const keys = names.map(name => namespace(name) + "index");
  const values = await area().get(keys);
  let best: { name: string; savedAt: number } | undefined;
  for (const [i, key] of keys.entries()) {
    if (values[key] === undefined) continue;
    const savedAt = snapshotIndex(values[key]).savedAt;
    if (!best || best.savedAt < savedAt) best = { name: names[i], savedAt };
  }
  return best?.name;
}

const ratioSeedPrefix = snapshotPrefix + "ratioSeed:";

export async function monitorSyncSeeds(create: boolean): Promise<string[]> {
  const sync = area();
  const load = async () => {
    const values = await sync.get(null);
    const seeds = Object.keys(values).sort().filter(key => key.startsWith(ratioSeedPrefix) && values[key] === true)
      .map(key => key.slice(ratioSeedPrefix.length)).filter(seed => hexDigest.test(seed));
    if (seeds.length) return seeds;
    if (!create) throw Error("Todavía no hay una copia del Monitor para recuperar.");
    const salt = Array.from(crypto.getRandomValues(new Uint8Array(32)), byte => byte.toString(16).padStart(2, "0")).join("");
    // Different devices may initialize separately before their data arrives.
    // Publish an immutable seed entry so both account namespaces can be found.
    await sync.set({ [ratioSeedPrefix + salt]: true });
    return [salt];
  };
  return navigator.locks ? navigator.locks.request(ratioSeedPrefix, load) : load();
}
