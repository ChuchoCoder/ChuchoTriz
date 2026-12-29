import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { usageConsentKey, usageMessage } from "./UsageEvents";
import { startUsageWorker } from "./usageWorker";

describe("usage worker consent", () => {
  type Message = Parameters<Parameters<typeof chrome.runtime.onMessage.addListener>[0]>;
  type Changes = Parameters<Parameters<typeof chrome.storage.onChanged.addListener>[0]>;
  let onMessage: ((...args: Message) => unknown) | undefined;
  let onChanged: ((...args: Changes) => void) | undefined;
  let consent: unknown;
  const get = vi.fn(async () => ({ [usageConsentKey]: consent }));
  const send = vi.fn<typeof fetch>(async () => new Response(null, { status: 204 }));

  const emit = (event: unknown, sender: chrome.runtime.MessageSender = { id: "test", frameId: 0 }) => {
    onMessage?.({ type: usageMessage, event }, sender, () => undefined);
  };
  const change = (next: boolean) => {
    consent = next;
    onChanged?.({ [usageConsentKey]: { newValue: next } }, "local");
  };

  beforeEach(() => {
    vi.useFakeTimers();
    get.mockClear(); send.mockClear();
    consent = undefined; onMessage = undefined; onChanged = undefined;
    vi.stubGlobal("fetch", send);
    vi.stubGlobal("chrome", {
      runtime: { id: "test", getManifest: () => ({ version: "0.0.51" }),
        onMessage: { addListener: (listener: typeof onMessage) => { onMessage = listener; } } },
      storage: { local: { get }, onChanged: { addListener: (listener: typeof onChanged) => { onChanged = listener; } } },
    });
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("does no startup work and keeps pending and rejected events off the network", async () => {
    startUsageWorker(undefined);
    expect(onMessage).toBeUndefined();
    startUsageWorker("https://analytics.example.test/usage");
    expect(get).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    emit("ratios_open");
    await vi.runAllTimersAsync();
    change(false);
    emit("pnl_open");
    await vi.runAllTimersAsync();
    expect(send).not.toHaveBeenCalled();
  });

  it("batches allowed activity after acceptance and rejects arbitrary payloads and foreign senders", async () => {
    startUsageWorker("https://analytics.example.test/usage");
    change(true);
    emit({ event: "ratios_open", account: "fixture" });
    emit("pnl_open", { id: "other" });
    emit("simulator_open", { id: "test", frameId: 2 });
    emit("ratios_open"); emit("pnl_report_1_to_3s");
    await vi.runAllTimersAsync();
    expect(send).toHaveBeenCalledTimes(1);
    const [, options] = send.mock.calls[0];
    expect(options).toMatchObject({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
    expect(JSON.parse(String(options?.body))).toEqual({ version: "0.0.51", events: ["ratios_open", "pnl_report_1_to_3s"] });
    expect(vi.getTimerCount()).toBe(0);
  });

  it("discards pending data on revocation, including when consent changes during the worker read", async () => {
    startUsageWorker("https://analytics.example.test/usage");
    change(true);
    emit("ratios_open");
    change(false); change(true);
    await vi.runAllTimersAsync();
    expect(send).not.toHaveBeenCalled();
    emit("pnl_open");
    await Promise.resolve();
    change(false);
    await vi.runAllTimersAsync();
    expect(send).not.toHaveBeenCalled();
  });
});
