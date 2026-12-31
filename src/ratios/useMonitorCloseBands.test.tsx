// @vitest-environment jsdom
import { act, useEffect, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dayMilliseconds, monitorBandRange, type MonitorBandPreferences, type ReadDailyHistory } from "./dailyRatioHistory";
import { useMonitorCloseBands } from "./useMonitorCloseBands";

const today = Date.UTC(2026, 0, 30);
const pairs = [{ id: "pair", a: "a", b: "b" }];
const points = Array.from({ length: 20 }, (_, i) => ({ day: today - (21 - i) * dayMilliseconds, value: i + 1 }));
const history = { a: { points }, b: { points: points.map(({ day }) => ({ day, value: 1 })) } };
let container: HTMLDivElement, root: Root;

const defaultPreferences: MonitorBandPreferences = { mode: "moving", months: 1 };
function Probe({ read, active, preferences }: { read: ReadDailyHistory; active: boolean; preferences: MonitorBandPreferences }) {
  const bands = useMonitorCloseBands(active ? "account" : undefined, today, monitorBandRange(today, preferences), pairs, read);
  return <output>{bands.get("pair")?.band?.mean.toFixed(2)}</output>;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(today + 15 * 3600_000);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const render = (read: ReadDailyHistory, active = true, preferences = defaultPreferences) =>
  act(async () => root.render(<Probe read={read} active={active} preferences={preferences} />));
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

it("retries only missing close series after the reader's error cache expires", async () => {
  const read = vi.fn<ReadDailyHistory>().mockResolvedValueOnce({ a: { points: [], issue: "Error" }, b: history.b })
    .mockResolvedValueOnce({ a: history.a });
  await render(read);
  expect(container.textContent).toBe("");
  await advance(30_999);
  expect(read).toHaveBeenCalledTimes(1);
  await advance(1);
  expect(read).toHaveBeenCalledTimes(2);
  expect(read.mock.calls[1][0].ids).toEqual(["a"]);
  expect(container.textContent).toBe("10.50");
  await advance(310_000);
  expect(read).toHaveBeenCalledTimes(2);
});

it("cancels the retry when the Monitor deactivates", async () => {
  const read = vi.fn<ReadDailyHistory>().mockResolvedValue({ a: { points: [], issue: "Error" }, b: history.b });
  await render(read);
  const signal = read.mock.calls[0][1];
  await render(read, false);
  await advance(31_000);
  expect(signal.aborted).toBe(true);
  expect(read).toHaveBeenCalledTimes(1);
});

it("reuses recent series across short interruptions and looks for new closes on later reactivation", async () => {
  const day = today - dayMilliseconds;
  const revised = {
    a: { points: [...history.a.points, { day, value: 41 }] },
    b: { points: [...history.b.points, { day, value: 1 }] },
  };
  const read = vi.fn<ReadDailyHistory>().mockResolvedValueOnce(history).mockResolvedValueOnce(revised);
  await render(read);
  expect(container.textContent).toBe("10.50");
  await render(read, false);
  await advance(1_000);
  await render(read);
  expect(read).toHaveBeenCalledTimes(1);
  await render(read, false);
  await advance(300_000);
  await render(read);
  expect(read).toHaveBeenCalledTimes(2);
  expect(container.textContent).toBe("11.95");
});

it("reintenta la comprobación del cierre si se oculta la pestaña durante la lectura", async () => {
  const premarketReadAt = Date.now();
  const watch = [...pairs, { id: "other", a: "c", b: "d" }];
  const day = today - dayMilliseconds;
  const revised = {
    a: { points: [...history.a.points, { day, value: 41 }] },
    b: { points: [...history.b.points, { day, value: 1 }] },
  };
  const read = vi.fn<ReadDailyHistory>()
    .mockResolvedValueOnce(history)
    .mockImplementationOnce((_, signal) => new Promise(resolve => {
      signal.addEventListener("abort", () => resolve({}), { once: true });
    }))
    .mockResolvedValueOnce(revised)
    .mockResolvedValueOnce({ c: history.a, d: history.b });
  function Monitor({ live }: { live: boolean }) {
    const samples = useMonitorCloseBands("account", today, monitorBandRange(today, defaultPreferences), live ? watch : pairs,
      read, undefined, undefined, "pair", live ? premarketReadAt : undefined);
    return <output>{samples.get("pair")?.hasPreviousClose ? "Cierre disponible" : "Cierre pendiente"}</output>;
  }
  await act(async () => root.render(<Monitor live={false} />));
  expect(container.textContent).toBe("Cierre pendiente");
  await advance(1_000);
  await act(async () => root.render(<Monitor live />));
  const firstRecheck = read.mock.calls[1][1];
  const hidden = vi.spyOn(document, "hidden", "get");
  await act(async () => {
    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event("visibilitychange"));
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(firstRecheck.aborted).toBe(true);
  expect(read.mock.calls.filter(([request]) => request.refresh).map(([request]) => request.ids)).toEqual([["a", "b"], ["a", "b"]]);
  expect(container.textContent).toBe("Cierre disponible");
});

it("comprueba el cierre cuando la muestra incompleta llega después de la primera cotización", async () => {
  const read = vi.fn<ReadDailyHistory>().mockResolvedValue(history);
  let deliver!: (series: Awaited<ReturnType<ReadDailyHistory>>) => void;
  read.mockImplementationOnce(() => new Promise(resolve => { deliver = resolve; }));
  function Monitor({ live }: { live: boolean }) {
    const [checkedAt, setCheckedAt] = useState<number>();
    const samples = useMonitorCloseBands("account", today, monitorBandRange(today, defaultPreferences), pairs, read,
      undefined, undefined, "pair", checkedAt);
    const sample = samples.get("pair");
    useEffect(() => {
      if (live && sample && checkedAt === undefined) setCheckedAt(sample.oldestReadAt);
    }, [live, sample, checkedAt]);
    return null;
  }
  await act(async () => root.render(<Monitor live={false} />));
  await act(async () => root.render(<Monitor live />));
  expect(read).toHaveBeenCalledTimes(1);
  await act(async () => deliver(history));
  expect(read.mock.calls.map(([request]) => request.refresh)).toEqual([false, true]);
});

it("vuelve a consultar la pata con error aunque conserve datos anteriores en caché", async () => {
  const read = vi.fn<ReadDailyHistory>().mockResolvedValueOnce(history)
    .mockResolvedValueOnce({ a: { points: [], issue: "Error" }, b: history.b }).mockResolvedValueOnce({ a: history.a });
  const premarketReadAt = Date.now();
  function Monitor({ live }: { live: boolean }) {
    useMonitorCloseBands("account", today, monitorBandRange(today, defaultPreferences), pairs, read,
      undefined, undefined, "pair", live ? premarketReadAt : undefined);
    return null;
  }
  await act(async () => root.render(<Monitor live={false} />));
  await advance(1_000);
  await act(async () => root.render(<Monitor live />));
  expect(read).toHaveBeenCalledTimes(2);
  await advance(31_000);
  expect(read.mock.calls.filter(([request]) => request.refresh).map(([request]) => request.ids)).toEqual([["a", "b"], ["a"]]);
});

it("no publica una muestra vencida mientras espera los cierres corregidos", async () => {
  const read = vi.fn<ReadDailyHistory>().mockResolvedValueOnce(history);
  await render(read);
  await render(read, false);
  await advance(300_000);
  let complete!: (value: typeof history) => void;
  read.mockImplementationOnce(() => new Promise<typeof history>(resolve => { complete = resolve; }));
  await render(read);
  expect(container.textContent).toBe("");
  await act(async () => complete({ ...history, a: { points: points.map(p => ({ ...p, value: p.value + 2 })) } }));
  expect(container.textContent).toBe("12.50");
});

it("adelanta el par seleccionado y libera su histórico ante un error sin esperar los otros lotes", async () => {
  const watch = Array.from({ length: 100 }, (_, i) => ({ id: String(i), a: "a" + i, b: "b" + i }));
  let release!: () => void;
  const read = vi.fn<ReadDailyHistory>()
    .mockImplementationOnce(() => new Promise(resolve => { release = () => resolve({}); }))
    .mockRejectedValueOnce(new Error("Sin cierres"))
    .mockImplementation(() => new Promise(() => {}));
  function Monitor({ selected }: { selected?: string }) {
    const bands = useMonitorCloseBands("account", today, monitorBandRange(today, defaultPreferences), watch, read, undefined, undefined, selected);
    return <output>{bands.has("99") ? "resuelto" : "pendiente"}</output>;
  }
  await act(async () => root.render(<Monitor />));
  await act(async () => root.render(<Monitor selected="99" />));
  expect(read).toHaveBeenCalledTimes(1);
  await act(async () => release());
  expect(read.mock.calls[1][0].ids).toEqual(expect.arrayContaining(["a99", "b99"]));
  expect(read).toHaveBeenCalledTimes(3);
  expect(container.textContent).toBe("resuelto");
});

it("solo amplía la lectura si el período excede los datos en caché y reutiliza el rango al volver", async () => {
  const read = vi.fn<ReadDailyHistory>().mockResolvedValue(history);
  await render(read);
  expect(read).toHaveBeenCalledTimes(1);
  await render(read, true, { mode: "static", months: 1 });
  expect(container.textContent).toBe("");
  expect(read).toHaveBeenCalledTimes(1);
  await render(read, true, { mode: "static", months: 3 });
  expect(read).toHaveBeenCalledTimes(2);
  expect(read.mock.calls[1][0].from).toBe(Date.UTC(2025, 9, 1) + 90 * dayMilliseconds);
  expect(read.mock.calls[1][0].to).toBe(today - dayMilliseconds);
  await render(read);
  expect(read).toHaveBeenCalledTimes(2);
  expect(container.textContent).toBe("10.50");
});
