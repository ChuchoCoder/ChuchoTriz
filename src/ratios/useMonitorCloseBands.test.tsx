// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { dayMilliseconds, type ReadDailyHistory } from "./dailyRatioHistory";
import { useMonitorCloseBands } from "./useMonitorCloseBands";

const today = Date.UTC(2026, 0, 30);
const pairs = [{ id: "pair", a: "a", b: "b" }];
const points = Array.from({ length: 20 }, (_, i) => ({ day: today - (21 - i) * dayMilliseconds, value: i + 1 }));
const history = { a: { points }, b: { points: points.map(({ day }) => ({ day, value: 1 })) } };
let container: HTMLDivElement, root: Root;

function Probe({ read, active }: { read: ReadDailyHistory; active: boolean }) {
  const bands = useMonitorCloseBands(active ? "account" : undefined, today, pairs, read);
  return <output>{bands.get("pair")?.mean.toFixed(2)}</output>;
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

const render = (read: ReadDailyHistory, active = true) => act(async () => root.render(<Probe read={read} active={active} />));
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
  expect(container.textContent).toBe("12.50");
});
