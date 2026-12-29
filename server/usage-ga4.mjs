import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { ga4Sender, maxBodyBytes, parseUsageBatch, validExtensionOrigin } from './usage-ga4-core.mjs';

export function createUsageRelay({ extensionOrigin, measurementId, apiSecret, send = fetch }) {
  if (!validExtensionOrigin(extensionOrigin)) throw Error('Configure CHUCHOTRIZ_EXTENSION_ORIGIN.');
  const forward = ga4Sender({ measurementId, apiSecret, send });

  return createServer({ requestTimeout: 10000 }, async (request, response) => {
    if (request.method !== 'POST' || request.url !== '/usage') {
      response.writeHead(404).end(); return;
    }
    if (request.headers.origin !== extensionOrigin) {
      response.writeHead(403).end(); return;
    }
    response.setHeader('Access-Control-Allow-Origin', extensionOrigin);
    response.setHeader('Vary', 'Origin');
    response.setHeader('Cache-Control', 'no-store');
    if (request.headers['content-type']?.split(';')[0] !== 'text/plain') {
      response.writeHead(415).end(); return;
    }

    let body;
    try {
      const chunks = [];
      let length = 0;
      for await (const chunk of request.iterator({ destroyOnReturn: false })) {
        length += chunk.length;
        if (length > maxBodyBytes) { response.writeHead(413, { Connection: 'close' }).end(); return; }
        chunks.push(chunk);
      }
      body = parseUsageBatch(Buffer.concat(chunks).toString('utf8'));
    } catch { response.writeHead(400).end(); return; }

    if (!body) { response.writeHead(400).end(); return; }

    try {
      response.writeHead(await forward(body) ? 204 : 502).end();
    } catch { response.writeHead(502).end(); }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const relay = createUsageRelay({
    extensionOrigin: process.env.CHUCHOTRIZ_EXTENSION_ORIGIN,
    measurementId: process.env.GA4_MEASUREMENT_ID,
    apiSecret: process.env.GA4_API_SECRET,
  });
  relay.listen(Number(process.env.PORT ?? 8080), '0.0.0.0');
}
