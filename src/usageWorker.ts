import { isUsageEvent, maxUsageBatch, usageConsentKey, usageMessage, type UsageEvent } from "./UsageEvents";
import { usageEndpoint } from "./usageEndpoint";

export function startUsageWorker(endpoint: string | undefined) {
  if (!endpoint) return;
  const destination = endpoint;
  let batch: UsageEvent[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight: AbortController | undefined;
  let consentRevision = 0;

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !(usageConsentKey in changes)) return;
    consentRevision++;
    batch = [];
    clearTimeout(timer);
    timer = undefined;
    inFlight?.abort();
  });

  async function flush() {
    timer = undefined;
    if (inFlight) return;
    const events = batch;
    batch = [];
    if (!events.length) return;

    const revision = consentRevision;
    const request = new AbortController();
    inFlight = request;
    const timeout = setTimeout(() => request.abort(), 5000);
    try {
      const consent = await chrome.storage.local.get(usageConsentKey);
      if (consent[usageConsentKey] !== true || revision !== consentRevision) return;
      await fetch(destination, {
        method: "POST", headers: { "Content-Type": "text/plain;charset=UTF-8" },
        credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
        body: JSON.stringify({ version: chrome.runtime.getManifest().version, events }), signal: request.signal,
      });
    } catch { /* Usage statistics never block ChuchoTriz or retry failed requests. */ }
    finally {
      clearTimeout(timeout);
      inFlight = undefined;
      if (batch.length && timer === undefined) timer = setTimeout(() => { void flush(); }, 2500);
    }
  }

  chrome.runtime.onMessage.addListener((message: unknown, sender, reply) => {
    if (sender.id !== chrome.runtime.id || (sender.frameId !== undefined && sender.frameId !== 0) ||
      !message || typeof message !== "object" || !("type" in message) || message.type !== usageMessage ||
      !("event" in message) || !isUsageEvent(message.event)) return;
    const event = message.event;
    const revision = consentRevision;
    void chrome.storage.local.get(usageConsentKey).then(consent => {
      if (consent[usageConsentKey] === true && revision === consentRevision && batch.length < maxUsageBatch) {
        batch.push(event);
        timer ??= setTimeout(() => { void flush(); }, 2500);
      }
    }).then(() => reply(), () => reply());
    return true;
  });
}

startUsageWorker(usageEndpoint);
