import { isUsageEvent, maxUsageBatch } from '../src/UsageEvents.ts';

export const maxBodyBytes = 2048;
export const validExtensionOrigin = origin => /^chrome-extension:\/\/[a-p]{32}$/.test(origin);

export function parseUsageBatch(text) {
  const body = JSON.parse(text);
  if (!body || typeof body !== 'object' || Object.keys(body).length !== 2 ||
      typeof body.version !== 'string' || !/^\d{1,5}(\.\d{1,5}){1,3}$/.test(body.version) ||
      !Array.isArray(body.events) || !body.events.length || body.events.length > maxUsageBatch ||
      !body.events.every(isUsageEvent)) return undefined;
  return body;
}

export function ga4Sender({ measurementId, apiSecret, send = fetch }) {
  if (!/^G-[A-Z0-9]+$/.test(measurementId) || !apiSecret) throw Error('Configure GA4_MEASUREMENT_ID and GA4_API_SECRET.');
  const endpoint = new URL('https://www.google-analytics.com/mp/collect');
  endpoint.searchParams.set('measurement_id', measurementId);
  endpoint.searchParams.set('api_secret', apiSecret);
  return async ({ version, events }) => {
    const upstream = await send(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      redirect: 'error', signal: AbortSignal.timeout(3500),
      body: JSON.stringify({
        client_id: crypto.randomUUID(),
        consent: { ad_user_data: 'DENIED', ad_personalization: 'DENIED' },
        events: events.map(name => ({ name, params: { extension_version: version } })),
      }),
    });
    return upstream.ok;
  };
}
