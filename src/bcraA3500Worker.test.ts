import { beforeEach, afterEach, describe, it, expect, vi } from "vitest";
import { cerCache, officialDollarCache, officialDollarImport, type A3500Request, type A3500Status, type CerHistoryReading, type CerReading } from "./bcraA3500";

const today = "2026-12-10", early = "2026-12-03", later = "2026-12-09";
const response = (rows: Array<[string, number]>, count = rows.length, id = 5) => new Response(JSON.stringify({
  status: 200, metadata: { resultset: { count } },
  results: [{ idVariable: id, detalle: rows.map(([fecha, valor]) => ({ fecha, valor })) }],
}));
type Reply = A3500Status | CerReading | CerHistoryReading;
type Listener = (request: unknown, sender: { id: string; url?: string; origin?: string; frameId?: number; tab?: { id: number; windowId: number } },
  reply: (status: Reply) => void) => boolean | undefined;
let listener: Listener;
let items: Record<string, unknown>, fetcher: ReturnType<typeof vi.fn>;
const send = (request: A3500Request) => new Promise<Reply>(resolve => listener(request, { id: "extension" }, resolve));
const sync = (dates: string[], retry?: boolean) => send({ type: "a3500:sync", dates, retry });

beforeEach(async () => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(today + "T19:00:00Z"));
  items = {};
  fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  vi.stubGlobal("chrome", {
    runtime: { id: "extension", onMessage: {
      addListener: (callback: Listener) => { listener = callback; },
    } },
    storage: { local: {
      get: vi.fn(async (keys: string[]) => Object.fromEntries(keys.map(key => [key, items[key]]))),
      set: vi.fn(async (changes: Record<string, unknown>) => { Object.assign(items, changes); }),
    } },
  });
  await import("./bcraA3500Worker");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("A 3500 worker", () => {
  it("consulta sin permisos de host un rango fijo y comparte los datos entre solicitudes simultáneas", async () => {
    fetcher.mockImplementation(async () => response([[early, 1618], [later, 1624]]));
    expect(await Promise.all([sync([later, early]), sync([later])])).toEqual(["ready", "ready"]);
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toBe("https://api.bcra.gob.ar/estadisticas/v4.0/monetarias/5?desde=2026-12-03&hasta=2026-12-09&limit=367");
    expect(init).toMatchObject({ mode: "cors", credentials: "omit", redirect: "error", cache: "no-store" });
    expect(items[officialDollarCache]).toEqual({ rates: { [early]: 1618, [later]: 1624 }, checked: {} });
    expect(await sync([early])).toBe("ready");
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it("preserva importaciones manuales y no reconsulta vacíos recientes hasta que caduquen", async () => {
    items[officialDollarImport + early] = 1618;
    fetcher.mockImplementationOnce(async () => response([])).mockImplementationOnce(async () => response([[later, 1624]]));
    expect(await sync([early])).toBe("ready");
    expect(fetcher).not.toHaveBeenCalled();
    expect(await sync([early, later])).toBe("ready");
    expect(await sync([later])).toBe("ready");
    expect(fetcher).toHaveBeenCalledOnce();
    vi.setSystemTime(Date.now() + 4 * 60 * 60 * 1000);
    expect(await sync([later])).toBe("ready");
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(items[officialDollarCache]).toEqual({ rates: { [later]: 1624 }, checked: {} });
    expect(items[officialDollarImport + early]).toBe(1618);
  });

  it("permite forzar el reintento de un vacío y no borra la caché por fallos o respuestas inválidas", async () => {
    fetcher.mockImplementationOnce(async () => response([[early, 1618]])).mockImplementationOnce(async () => response([]))
      .mockImplementationOnce(async () => response([[later, 1624]], 2))
      .mockImplementationOnce(async () => response([[early, 1600]]))
      .mockRejectedValueOnce(new TypeError("offline"))
      .mockImplementationOnce(async () => response([[later, 1624]]));
    expect(await sync([early])).toBe("ready");
    expect(await sync([later])).toBe("ready");
    const cache = items[officialDollarCache];
    expect(await sync([later], true)).toBe("unavailable");
    expect(await sync([later], true)).toBe("unavailable");
    expect(await sync([later], true)).toBe("unavailable");
    expect(items[officialDollarCache]).toEqual(cache);
    expect(await sync([later], true)).toBe("ready");
    expect(items[officialDollarCache]).toEqual({ rates: { [early]: 1618, [later]: 1624 }, checked: {} });
  });

  it("ignora otros emisores y no consulta fechas de hoy, inválidas o rangos excesivos", async () => {
    const reply = vi.fn();
    expect(listener({ type: "a3500:sync", dates: [early] }, { id: "external" }, reply)).toBeUndefined();
    expect(reply).not.toHaveBeenCalled();
    expect(await sync([today])).toBe("unavailable");
    expect(await sync(["2026-02-30"])).toBe("unavailable");
    expect(await sync(["2025-01-01", later])).toBe("unavailable");
    expect(fetcher).not.toHaveBeenCalled();
  });
});

it("restringe las solicitudes de inflación al documento principal del origen exacto de Cocos", async () => {
  const contains = vi.fn(async () => false);
  Object.defineProperty(chrome, "permissions", { value: { contains } });
  const origin = "https://matriz.cocos.xoms.com.ar";
  const message = { type: "inflation:sources", from: early };
  const permission = { type: "inflation:permission" };
  const reply = vi.fn();
  for (const sender of [
    { origin: "https://otro.xoms.com.ar", url: "https://otro.xoms.com.ar/", frameId: 0 },
    { origin: `${origin}.invalid`, url: `${origin}.invalid/`, frameId: 0 },
    { origin, url: `${origin}/`, frameId: 1 },
    { origin, url: "https://otro.xoms.com.ar/", frameId: 0 },
  ]) {
    expect(listener(message, { id: "extension", ...sender }, reply)).toBeUndefined();
    expect(listener(permission, { id: "extension", ...sender }, reply)).toBeUndefined();
  }
  expect(contains).not.toHaveBeenCalled();
  expect(fetcher).not.toHaveBeenCalled();
  await expect(new Promise(resolve => listener(message, { id: "extension", origin, url: `${origin}/`, frameId: 0 }, resolve)))
    .resolves.toEqual({ permission: false });
  await expect(new Promise(resolve => listener(permission, { id: "extension", origin, url: `${origin}/`, frameId: 0 }, resolve)))
    .resolves.toBe(false);
  expect(fetcher).not.toHaveBeenCalled();
});

it("abre la autorización junto a la pestaña de Cocos que la solicitó", async () => {
  const create = vi.fn().mockResolvedValue({});
  Object.defineProperty(chrome, "tabs", { value: { create } });
  Object.defineProperty(chrome.runtime, "getURL", { value: (path: string) => `chrome-extension://extension/${path}` });
  const origin = "https://matriz.cocos.xoms.com.ar";
  const sender = { id: "extension", origin, url: `${origin}/`, frameId: 0 };
  const request = { type: "inflation:enable" };
  await expect(new Promise(resolve => listener(request, sender, resolve))).resolves.toBe(false);
  await expect(new Promise(resolve => listener(request, { ...sender, tab: { id: 10, windowId: 3 } }, resolve))).resolves.toBe(true);
  expect(create).toHaveBeenCalledExactlyOnceWith({
    url: "chrome-extension://extension/index.html?inflation-sources=1",
    windowId: 3,
    openerTabId: 10,
  });
});

it("limita una fuente sin Content-Length, conserva las otras y reutiliza la clave al cambiar el rango", async () => {
  Object.defineProperty(chrome, "permissions", { value: { contains: vi.fn(async () => true) } });
  const cache: Record<string, unknown> = {};
  Object.defineProperty(chrome.storage, "session", { value: {
    get: vi.fn(async (key: string) => ({ [key]: cache[key] })),
    set: vi.fn(async (values: Record<string, unknown>) => { Object.assign(cache, values); }),
  } });
  const cancel = vi.fn();
  fetcher.mockImplementation(async (url: URL) => {
    if (url.pathname.endsWith("/30")) return new Response("CER inválido");
    if (url.pathname.endsWith("/27")) return response([[early, 1.5]], 1, 27);
    if (url.pathname.endsWith("/consulta-feriados-bancarios/")) {
      return new Response(new ReadableStream({
        pull(controller) { controller.enqueue(new Uint8Array(700_000)); },
        cancel,
      }));
    }
    return new Response("fuente disponible");
  });
  const origin = "https://matriz.cocos.xoms.com.ar";
  const request = (from: string) => new Promise(resolve =>
    listener({ type: "inflation:sources", from }, { id: "extension", origin, url: `${origin}/`, frameId: 0 }, resolve));
  await expect(request(early)).resolves.toMatchObject({
    permission: true, cer: undefined, bank: undefined, ipc: expect.stringContaining('"idVariable":27'),
  });
  expect(cancel).toHaveBeenCalledOnce();
  const keys = Object.keys(cache).sort();
  await expect(request("2026-12-02")).resolves.toMatchObject({ permission: true, bank: undefined });
  expect(Object.keys(cache).sort()).toEqual(keys);
  expect(cache["InflationSources:cer"]).toMatchObject({ url: expect.stringContaining("desde=2026-10-01") });
});

describe("CER worker", () => {
  const cer = (date: string, retry = false) => new Promise<Reply>(resolve =>
    listener({ type: "cer:sync", date, retry }, { id: "extension" }, resolve));
  const history = (dates: string[], retry = false) => new Promise<Reply>(resolve =>
    listener({ type: "cer:history", dates, retry }, { id: "extension" }, resolve));

  it("consulta la fecha exacta sin permisos de host, valida la serie y comparte una caché CER", async () => {
    items[officialDollarCache] = { rates: { [early]: 1600 } };
    fetcher.mockImplementationOnce(async () => response([[early, 1600]]))
      .mockImplementationOnce(async () => response([[early, 882.13642360883]], 1, 30));
    expect(await cer(early)).toBe("unavailable");
    expect(await Promise.all([cer(early), cer(early)])).toEqual([882.13642360883, 882.13642360883]);
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(String(fetcher.mock.calls[1][0])).toContain("/monetarias/30?desde=2026-12-03&hasta=2026-12-03");
    expect(items[cerCache]).toEqual({ rates: { [early]: 882.13642360883 }, checked: {} });
    expect(items[officialDollarCache]).toEqual({ rates: { [early]: 1600 } });
  });

  it("informa un CER faltante y permite reintento explícito", async () => {
    fetcher.mockImplementation(async () => response([], 0, 30));
    expect(await cer(later)).toBe("missing");
    expect(await cer(later)).toBe("missing");
    expect(fetcher).toHaveBeenCalledOnce();
    expect(await cer(later, true)).toBe("missing");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("descarga en un rango y conserva los días en caché aunque falle el resto", async () => {
    const other = "2026-12-06";
    fetcher.mockImplementationOnce(async () => response([[early, 882], [other, 884]], 2, 30))
      .mockRejectedValueOnce(Error("offline"));
    expect(await history([later, early, early])).toEqual({ rates: { [early]: 882 }, issue: "missing" });
    expect(String(fetcher.mock.calls[0][0])).toContain("desde=2026-12-03&hasta=2026-12-09");
    expect(await history([other, early])).toEqual({ rates: { [early]: 882, [other]: 884 }, issue: undefined });
    expect(fetcher).toHaveBeenCalledOnce();
    expect(await history([early, later], true)).toEqual({ rates: { [early]: 882 }, issue: "unavailable" });
    expect(await history([today])).toBe("unavailable");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it("lee A 3500 en caché mientras hay una descarga CER pendiente", async () => {
    const pending = Promise.withResolvers<Response>();
    items[officialDollarCache] = { rates: { [early]: 1600 } };
    fetcher.mockReturnValueOnce(pending.promise);
    const reading = cer(early);
    try {
      await vi.waitFor(() => expect(fetcher).toHaveBeenCalledOnce());
      await expect(sync([early])).resolves.toBe("ready");
    } finally {
      pending.resolve(response([[early, 882]], 1, 30));
    }
    await expect(reading).resolves.toBe(882);
  });
});

describe("P/L chart handoff", () => {
  const origin = "https://matriz.example.com";
  const path = "/security/bm_MERV_BBAR_CI";
  function dispatch(message: unknown, tab: number, route: string, site = origin) {
    const sender = { id: "extension", tab: { id: tab, windowId: 4 }, frameId: 0, origin: site, url: site + route };
    return new Promise<unknown>(resolve => listener(message, sender, resolve));
  }
  const consume = (tab: number, route = path, site = origin) =>
    dispatch({ type: "pnl:consume-chart", path: new URL(route, site).pathname }, tab, route, site);
  const open = (id = "bm_MERV_BBAR_CI") => dispatch({ type: "pnl:open-chart", id, background: true }, 1, "/principal");

  it("only activates the matching tab once, independently of URL changes to the interval", async () => {
    const create = vi.fn().mockResolvedValue({ id: 2 });
    Object.assign(chrome, { tabs: { create } });
    expect(await open()).toBe(true);
    expect(create).toHaveBeenCalledWith({ windowId: 4, url: origin + path + "?interval=5", active: false });
    expect(await consume(3)).toBe(false);
    expect(await consume(2, path + "?interval=5")).toBe(true);
    expect(await consume(2)).toBe(false);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects invalid instruments, different settlements, origins and expired requests", async () => {
    const create = vi.fn().mockResolvedValue({ id: 2 });
    Object.assign(chrome, { tabs: { create } });
    for (const id of ["", "..", "\ud800", "bad\n"]) expect(await open(id)).toBe(false);
    expect(create).not.toHaveBeenCalled();
    await open();
    expect(await consume(2, "/security/bm_MERV_BBAR_24hs")).toBe(false);
    expect(await consume(2)).toBe(false);
    await open();
    expect(await consume(2, path, "https://another.example.com")).toBe(false);
    await open();
    vi.setSystemTime(Date.now() + 31000);
    expect(await consume(2)).toBe(false);
  });
});
