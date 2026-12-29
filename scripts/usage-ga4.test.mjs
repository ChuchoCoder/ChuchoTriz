import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { createUsageRelay } from '../server/usage-ga4.mjs';
import worker from '../server/usage-cloudflare.mjs';

test('relays only allowed event names and version, with no persistent identifier', async () => {
  const extensionOrigin = 'chrome-extension://' + 'b'.repeat(32);
  const requests = [];
  const relay = createUsageRelay({ extensionOrigin, measurementId: 'G-TEST', apiSecret: 'test-secret',
    send: async (_url, options) => { requests.push(JSON.parse(options.body)); return new Response(null, { status: 204 }); } });
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  try {
    const url = `http://127.0.0.1:${relay.address().port}/usage`;
    const event = { version: '0.0.51', events: ['ratios_open'] };
    const post = (body, origin = extensionOrigin) => fetch(url, {
      method: 'POST', headers: { Origin: origin, 'Content-Type': 'text/plain' }, body: JSON.stringify(body),
    });
    assert.equal((await post(event, 'https://matriz.example')).status, 403);
    assert.equal((await post({ ...event, account: 'mock' })).status, 400);
    assert.equal((await post({ ...event, events: ['invalid'] })).status, 400);
    assert.equal((await post({ ...event, events: Array(26).fill('ratios_open') })).status, 400);
    assert.equal((await post('a'.repeat(2048))).status, 413);
    assert.equal(requests.length, 0);
    const response = await post(event);
    assert.equal(response.status, 204);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), extensionOrigin);
    assert.equal((await post(event)).status, 204);
    assert.notEqual(requests[0].client_id, requests[1].client_id);
    assert.deepEqual(requests[0].events, [{ name: 'ratios_open', params: { extension_version: '0.0.51' } }]);
    assert.deepEqual(requests[0].consent, { ad_user_data: 'DENIED', ad_personalization: 'DENIED' });
  } finally { await new Promise(resolve => relay.close(resolve)); }
});

test('the hosted relay checks origin, rate limit and size before sending a valid batch', async t => {
  const origin = 'chrome-extension://bagjpmlfnfkbcnaboapeogoohncfbnpd';
  const requests = [];
  const rateChecks = [];
  let withinLimit = true;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests.push({ url: String(url), body: JSON.parse(options.body) });
    return new Response(null, { status: 204 });
  });
  const env = {
    CHUCHOTRIZ_EXTENSION_ORIGIN: origin, GA4_MEASUREMENT_ID: 'G-TEST', GA4_API_SECRET: 'test-only',
    USAGE_RATE_LIMITER: { async limit({ key }) { rateChecks.push(key); return { success: withinLimit }; } },
  };
  const batch = { version: '0.0.51', events: ['simulator_open', 'pnl_report_error'] };
  const post = (body = batch, headers = {}, config = env) => worker.fetch(new Request('https://relay.example/usage', {
    method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
    headers: { Origin: origin, 'Content-Type': 'text/plain;charset=UTF-8', 'CF-Connecting-IP': '192.0.2.1', ...headers },
  }), config);
  assert.equal((await post(batch, { Origin: 'https://example.test' })).status, 403);
  assert.equal((await post(batch, {}, { ...env, GA4_API_SECRET: '' })).status, 503);
  assert.equal(rateChecks.length, 0);
  withinLimit = false;
  assert.equal((await post()).status, 429);
  withinLimit = true;
  assert.equal((await post('x'.repeat(2049))).status, 413);
  assert.equal((await post({ ...batch, currency: 'ARS' })).status, 400);
  assert.equal(requests.length, 0);
  const accepted = await post();
  assert.equal(accepted.status, 204);
  assert.equal(accepted.headers.get('Access-Control-Allow-Origin'), origin);
  assert.ok(rateChecks.every(key => key === '192.0.2.1'));
  assert.equal(new URL(requests[0].url).origin, 'https://www.google-analytics.com');
  assert.deepEqual(requests[0].body.events, batch.events.map(name => ({ name, params: { extension_version: batch.version } })));
  assert.doesNotMatch(JSON.stringify(requests[0].body), /192\.0\.2\.1/);
});
