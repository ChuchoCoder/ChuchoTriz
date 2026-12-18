import { getMatchingStorage } from "./storageSelection";

const snapshotPrefix = "ChuchoTrizSyncV1:";
const maxParts = 128;
const maxReplaced = 64;
const hexDigest = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();
type Index = { generation: string; count: number; digest: string; replaces?: string[] };
type Published = { prefix: string; index: Index };
const generationPattern = /^[0-9a-f-]{36}$/;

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

function splitSnapshot(raw: string) {
  const parts: string[] = [];
  for (let from = 0; from < raw.length;) {
    let end = Math.min(from + 6000, raw.length);
    while (itemBytes("", raw.slice(from, end)) > 7600) end = from + Math.floor((end - from) * .75);
    const last = raw.charCodeAt(end - 1);
    if (end < raw.length && last >= 0xd800 && last <= 0xdbff) end--;
    parts.push(raw.slice(from, end));
    from = end;
  }
  return parts;
}

function snapshotIndex(value: unknown): Index {
  const index = value as Partial<Index> | null;
  if (typeof index?.generation !== "string" || !generationPattern.test(index.generation) ||
      typeof index.count !== "number" || !Number.isInteger(index.count) || index.count < 1 || index.count > maxParts ||
      typeof index.digest !== "string" || !hexDigest.test(index.digest) ||
      (index.replaces !== undefined && (!Array.isArray(index.replaces) ||
        index.replaces.some(generation => typeof generation !== "string" || !generationPattern.test(generation))))) {
    throw Error("La copia de Chrome Sync tiene un formato inválido.");
  }
  return index as Index;
}

function partsFor(values: Record<string, unknown>, prefix: string, index: Index) {
  return Array.from({ length: index.count }, (_, i) => values[prefix + index.generation + ":" + i]);
}

function indexesFor(values: Record<string, unknown>, prefix: string): Index[] {
  const indexPrefix = prefix + "index:";
  return Object.entries(values).flatMap(([key, value]) => {
    if (!key.startsWith(indexPrefix) || value === "") return [];
    const index = snapshotIndex(value);
    if (key !== indexPrefix + index.generation) throw Error("La copia de Chrome Sync tiene un formato inválido.");
    return [index];
  });
}

function publishedIn(values: Record<string, unknown>, prefixes: string[]): Published[] {
  return prefixes.flatMap(prefix => indexesFor(values, prefix).map(index => ({ prefix, index })));
}

function currentPublications(published: Published[]) {
  const replaced = new Set(published.flatMap(({ index }) => index.replaces ?? []));
  const current = published.filter(({ index }) => !replaced.has(index.generation));
  if (new Set(current.map(({ index }) => index.digest)).size > 1) {
    throw Error("Hay copias de distintos equipos. En el equipo con la configuración que querés conservar, volvé a Guardar en Chrome.");
  }
  if (published.length && !current.length) throw Error("La copia de Chrome Sync tiene un formato inválido.");
  return current;
}

async function storageForWrite(sync: chrome.storage.StorageArea, matches: (key: string) => boolean):
  Promise<{ values: Record<string, unknown>; bytes: number; keyCount: number }> {
  if (typeof sync.getKeys !== "function" || typeof sync.getBytesInUse !== "function") {
    const values = await sync.get(null);
    return { values, keyCount: Object.keys(values).length,
      bytes: Object.entries(values).reduce((total, [key, value]) => total + itemBytes(key, value), 0) };
  }
  const keys = await sync.getKeys();
  const selected = keys.filter(matches);
  const [values, bytes] = await Promise.all([selected.length ? sync.get(selected) : {}, sync.getBytesInUse(null)]);
  return { values, bytes, keyCount: keys.length };
}

export async function writeSyncSnapshot(name: string, value: unknown, aliases: string[] = []) {
  const sync = area(), prefix = namespace(name), prefixes = [prefix, ...aliases.map(namespace)];
  const write = async () => {
    const raw = JSON.stringify(value);
    if (encoder.encode(raw).length > 102400) throw Error("La configuración supera el espacio de Chrome Sync.");
    const parts = splitSnapshot(raw);
    if (!parts.length || parts.length > maxParts) throw Error("La configuración supera el espacio de Chrome Sync.");
    const [stored, digest] = await Promise.all([storageForWrite(sync, key => prefixes.some(p => key.startsWith(p))), checksum(raw)]);
    // Only retire a generation that was actually published. Chrome can deliver
    // parts of another device's new generation before delivering its index.
    const published = publishedIn(stored.values, prefixes), previous = published[0];
    const replaced = new Set(published.flatMap(({ index }) => index.replaces ?? []));
    const stale = Object.keys(stored.values).filter(key => {
      const location = prefixes.find(current => key.startsWith(current));
      if (!location) return false;
      if (stored.values[key] === "") return true;
      const [generation, part, extra] = key.slice(location.length).split(":");
      return extra === undefined && /^\d+$/.test(part) && replaced.has(generation);
    });
    if (published.length === 1 && previous.index.digest === digest &&
        partsFor(stored.values, previous.prefix, previous.index).join("") === raw) {
      if (stale.length) await sync.remove(stale).catch(() => {});
      return;
    }
    const generation = crypto.randomUUID();
    const update: Record<string, unknown> = {
      [prefix + "index:" + generation]: { generation, count: parts.length, digest,
        replaces: [...new Set([...published.flatMap(({ index }) => index.replaces ?? []),
          ...published.map(({ index }) => index.generation)])].slice(-maxReplaced) },
    };
    parts.forEach((part, index) => { update[prefix + generation + ":" + index] = part; });
    const retired = new Set(published.flatMap(({ prefix: location, index: { generation, count } }) => [
      location + "index:" + generation, ...Array.from({ length: count }, (_, i) => location + generation + ":" + i),
    ]));
    const obsolete = [...new Set([...retired, ...stale])];
    for (const key of obsolete) update[key] = "";
    let { bytes, keyCount } = stored;
    for (const [key, value] of Object.entries(update)) {
      const size = itemBytes(key, value);
      if (size > 8192) throw Error("La configuración supera el espacio de Chrome Sync.");
      const existed = Object.hasOwn(stored.values, key);
      if (!existed) keyCount++;
      bytes += size - (existed ? itemBytes(key, stored.values[key]) : 0);
    }
    if (keyCount > 512 || bytes > 102400) {
      throw Error("Chrome Sync está lleno. La copia local sigue disponible.");
    }
    await sync.set(update);
    // These keys cannot be reused by any future publication.
    if (obsolete.length) await sync.remove(obsolete).catch(() => {});
  };
  if (navigator.locks) await navigator.locks.request(snapshotPrefix + "write", write);
  else await write();
}

export async function readSyncSnapshot(name: string, aliases: string[] = []): Promise<unknown> {
  const prefixes = [name, ...aliases].map(namespace);
  const values = await getMatchingStorage(area(), key => prefixes.some(prefix => key.startsWith(prefix)));
  const publications = currentPublications(publishedIn(values, prefixes));
  if (!publications.length) throw Error("Todavía no hay una copia para recuperar.");
  for (const { prefix, index } of publications) {
    const parts = partsFor(values, prefix, index);
    if (parts.some(part => typeof part !== "string")) continue;
    const raw = parts.join("");
    if (await checksum(raw) === index.digest) return JSON.parse(raw);
  }
  throw Error("Chrome Sync todavía no entregó una copia completa. Volvé a intentar.");
}

const ratioSeedPrefix = snapshotPrefix + "ratioSeed:";

export async function monitorSyncSeeds(create: boolean): Promise<string[]> {
  const sync = area();
  const load = async () => {
    const values = await getMatchingStorage(sync, key => key.startsWith(ratioSeedPrefix));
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
