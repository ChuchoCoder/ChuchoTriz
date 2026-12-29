import { ga4Sender, maxBodyBytes, parseUsageBatch, validExtensionOrigin } from './usage-ga4-core.mjs';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/usage' || url.search) return new Response(null, { status: 404 });
    const origin = request.headers.get('Origin');
    if (!validExtensionOrigin(origin) || origin !== env.CHUCHOTRIZ_EXTENSION_ORIGIN) return new Response(null, { status: 403 });

    const headers = { 'Access-Control-Allow-Origin': origin, Vary: 'Origin', 'Cache-Control': 'no-store' };
    const respond = status => new Response(null, { status, headers });
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'text/plain') return respond(415);

    const address = request.headers.get('CF-Connecting-IP');
    const { GA4_MEASUREMENT_ID: measurementId, GA4_API_SECRET: apiSecret } = env;
    if (!address || !env.USAGE_RATE_LIMITER || !apiSecret) return respond(503);
    try {
      const { success } = await env.USAGE_RATE_LIMITER.limit({ key: address });
      if (!success) return respond(429);
    } catch { return respond(503); }

    const reader = request.body?.getReader();
    if (!reader) return respond(400);
    const buffer = new Uint8Array(maxBodyBytes);
    let length = 0;
    let batch;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        if (length + value.byteLength > maxBodyBytes) {
          await reader.cancel();
          return respond(413);
        }
        buffer.set(value, length);
        length += value.byteLength;
      }
      batch = parseUsageBatch(new TextDecoder().decode(buffer.subarray(0, length)));
    } catch { return respond(400); }
    if (!batch) return respond(400);

    try {
      const forward = ga4Sender({ measurementId, apiSecret });
      return respond(await forward(batch) ? 204 : 502);
    } catch { return respond(502); }
  },
};
