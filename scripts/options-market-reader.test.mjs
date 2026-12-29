import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const source = readFileSync(new URL('../public/options-market-reader.js', import.meta.url), 'utf8');

function fixture() {
  const listeners = [], replies = [], subscriptions = [], calls = [];
  const underlying = { id: 'GGAL', symbolStr: 'GGAL', currency: 'ARS', cfiCode: 'ESXXXX', md: { lst: 100, seq: 10 } };
  const contracts = ['OCASPS', 'OPASPS'].map((cfiCode, i) => ({ id: `option-${i}`, symbolStr: `OPT${i}`, currency: 'ARS', marketId: 'bm',
    cfiCode, underlying: 'GGAL', settlementType: '2', refData: { strikePrice: 100, maturityDateStr: '20261120', totalAmountFactor: 1, contractMultiplier: 1, roundLot: 100 },
    book: { bidBook1: 5, bszBook1: 10, askBook1: 6, aszBook1: 20 },
    md: { lst: 5.5, von: 1000, seq: 10, lstdStr: '2026-11-03T17:00:00Z' }, impliedVolatility: 40 + i, greeks: { ggd: i ? -.5 : .5 }, change: 0,
  }));
  const securities = new Map([underlying, ...contracts].map(s => [s.id, s]));
  const store = { securityStore: { options: contracts, underlyingsForMatrix: [underlying], findSecurityFromId: id => securities.get(id),
    getSecurity: async id => { calls.push(id); return securities.get(id); } },
    dmaWebSocket: { addSubscription: (topic, ids) => subscriptions.push({ topic, ids }) }, profileStore: { activeAccount: 'PRIVATE_ACCOUNT' }, webSocketConnectionStatus: true };
  for (const key of ['orderStore', 'positionStore', 'balanceStore', 'orderEntryStore']) Object.defineProperty(store, key, { get() { throw Error(`Forbidden access: ${key}`); } });
  const window = { mainStore: store, addEventListener: (_event, fn) => listeners.push(fn), postMessage: msg => replies.push(msg) };
  const document = { currentScript: { dataset: { channel: 'test' } }, body: { innerText: 'Versión: 4.24.4' } };
  runInNewContext(source, { window, document, location: { origin: 'https://matriz.cocos.xoms.com.ar' }, console });
  let nextId = 0;
  async function call(method, params = {}, other = {}) {
    const id = ++nextId;
    await listeners[0]({ source: window, data: { channel: 'test', kind: 'request', id, method, params, ...other } });
    return replies.find(reply => reply.id === id);
  }
  return { call, window, document, store, calls, subscriptions, contracts, underlying, replies, listeners, securities };
}
test('projects catalog, native metrics, monetary factor and mirrored book with no private account data', async () => {
  const f = fixture(), catalog = (await f.call('catalog')).result;
  Object.assign(f.contracts[0].md, { bid: 5.5, bsz: 3, ask: 5.75, asz: 7 });
  assert.equal(catalog.contracts.length, 2); assert.equal(catalog.contracts[0].factor, 100);
  assert.equal(catalog.contracts[0].strikeCurrency, 'ARS');
  const snapshot = (await f.call('snapshot', { underlyingId: 'GGAL', ids: ['GGAL', 'option-0', 'option-1'] })).result;
  assert.equal(snapshot.instruments['option-0'].bid.price, 5); assert.equal(snapshot.instruments['option-0'].ask.size, 20);
  assert.deepEqual({ ...snapshot.instruments['option-0'].bestBid }, { price: 5.5, size: 3 });
  assert.deepEqual({ ...snapshot.instruments['option-0'].bestAsk }, { price: 5.75, size: 7 });
  assert.equal(snapshot.instruments['option-0'].impliedVolatility, 40); assert.equal(snapshot.instruments['option-1'].delta, -.5);
  assert.equal(snapshot.instruments['option-0'].lastTradeAt, Date.parse('2026-11-03T17:00:00Z'));
  assert.equal(JSON.stringify({ catalog, snapshot }).includes('PRIVATE_ACCOUNT'), false);
  assert.deepEqual(f.subscriptions.map(s => s.topic), ['md', 'book']);
});
test('marks the same 24-hour BYMA underlyings accepted by the option history reader', async () => {
  const f = fixture();
  Object.assign(f.underlying, { marketId: 'bm', settlementType: '2' });
  assert.equal((await f.call('catalog')).result.underlyings[0].basisHistoryEligible, true);
  delete f.underlying.settlementType;
  assert.equal((await f.call('catalog')).result.underlyings[0].basisHistoryEligible, undefined);
});
test('lets historical views read the local catalog while the live socket is unavailable', async () => {
  const f = fixture();
  f.store.webSocketConnectionStatus = false;
  assert.match((await f.call('catalog')).error, /desconectado/);
  delete f.store.dmaWebSocket;
  assert.equal((await f.call('catalog', { allowOffline: true })).result.contracts.length, 2);
  assert.ok((await f.call('snapshot', { underlyingId: 'GGAL', ids: ['option-0'], bestOnly: true })).error);
  assert.equal(f.subscriptions.length, 0);
});
test('volume reads native intraday fields without accessing depth or resubscribing', async () => {
  const f = fixture();
  const option = f.contracts[0];
  Object.assign(option.md, { low: 4, hgh: 6, voe: 9999 });
  Object.defineProperty(option, 'book', { get() { throw Error('Unexpected depth read'); } });
  const params = { underlyingId: 'GGAL', ids: ['GGAL', option.id], bestOnly: true, dailyStats: true };
  assert.equal((await f.call('snapshot', params)).result.warming, true);
  const result = (await f.call('snapshot', params)).result;
  assert.equal(result.warming, undefined);
  const q = result.instruments[option.id];
  assert.deepEqual([q.nominalVolume, q.low, q.high], [1000, 4, 6]);
  assert.equal((await f.call('snapshot', { ...params, dailyStats: false })).result.instruments[option.id].nominalVolume, undefined);
  assert.deepEqual(f.subscriptions.map(s => s.topic), ['md']);
});
test('native top uses only market topics and preserves the full Armado depth budget', async () => {
  const f = fixture();
  const makeOptions = (prefix, count) => Array.from({ length: count }, (_, index) => {
    const id = prefix + index;
    const security = { ...f.contracts[0], id, md: { ...f.contracts[0].md, ask: 5.75, asz: 7 } };
    f.contracts.push(security);
    f.securities.set(id, security);
    return id;
  });
  const top = makeOptions('top-', 255), depth = makeOptions('depth-', 255);
  for (const prop of ['book', 'greeks', 'impliedVolatility']) {
    Object.defineProperty(f.securities.get(top[0]), prop, { get() { throw Error('Unexpected native read: ' + prop); } });
  }
  async function read(ids, bestOnly) {
    return f.call('snapshot', { underlyingId: 'GGAL', ids: ['GGAL', ...ids], bestOnly });
  }
  for (let i = 0; i < top.length; i += 12) assert.ok((await read(top.slice(i, i + 12), true)).result);
  const best = (await read([top[0]], true)).result.instruments[top[0]];
  assert.deepEqual({ ...best.bestAsk }, { price: 5.75, size: 7 });
  assert.equal(best.lastTradeAt, Date.parse('2026-11-03T17:00:00Z'));
  assert.equal(best.ask, undefined);
  Object.assign(f.underlying.md, { refp: 95, refdStr: '2026-11-02' });
  const ref = (await read([top[0]], true)).result.instruments.GGAL;
  assert.equal(ref.referencePrice, 95);
  assert.equal(ref.referenceDay, Date.UTC(2026, 10, 2));
  f.underlying.md.refdStr = '2026-11-31';
  assert.equal((await read([top[0]], true)).result.instruments.GGAL.referenceDay, undefined);
  assert.ok(f.subscriptions.every(subscription => subscription.topic === 'md'));
  for (let i = 0; i < depth.length; i += 150) assert.ok((await read(depth.slice(i, i + 150), false)).result);
  const topics = name => f.subscriptions.filter(entry => entry.topic === name).flatMap(entry => entry.ids);
  assert.equal(topics('book').length, 256);
  assert.equal(topics('md').filter(id => id === 'md.GGAL').length, 1);
  assert.equal(topics('book').some(id => id.startsWith('book.top-')), false);
  assert.match((await read([top[0]], false)).error, /Límite de suscripciones/);
});
test('native top remains hidden after reconnect until a fresh md sequence arrives', async () => {
  const f = fixture(), security = f.contracts[0];
  Object.assign(security.md, { ask: 5.75, asz: 7, seq: 100 });
  const read = async () => (await f.call('snapshot', {
    underlyingId: 'GGAL', ids: [security.id], bestOnly: true,
  })).result.instruments[security.id];
  assert.equal((await read()).bestAsk.price, 5.75);
  f.store.dmaWebSocket.socket = {};
  security.md.ask = 6.75;
  assert.equal((await read()).bestAsk, undefined);
  security.md.seq = 1;
  assert.equal((await read()).bestAsk.price, 6.75);
});
test('keeps an unconfirmed instrument hidden across reconnects that read different strikes', async () => {
  const f = fixture(), [a, b] = f.contracts;
  Object.assign(a.md, { ask: 5.75, asz: 7, seq: 100 });
  Object.assign(b.md, { ask: 8, asz: 4, seq: 100 });
  const read = async (security, bestOnly) => (await f.call('snapshot', {
    underlyingId: 'GGAL', ids: [security.id], bestOnly,
  })).result.instruments[security.id];
  assert.equal((await read(a, false)).ask.price, 6);
  assert.equal((await read(a, true)).bestAsk.price, 5.75);
  f.store.dmaWebSocket.socket = {};
  await read(b, false);
  f.store.dmaWebSocket.socket = {};
  assert.equal((await read(a, false)).ask, undefined);
  assert.equal((await read(a, true)).bestAsk, undefined);
  a.md.seq = 1;
  assert.equal((await read(a, true)).bestAsk.price, 5.75);
  assert.equal((await read(a, false)).ask.price, 6);
});
test('preserves displayed fallback quotes without confirming depth from an incomplete book', async () => {
  const f = fixture();
  f.contracts[0].book.aszBook1 = 0;
  Object.assign(f.contracts[0].md, { ask: 6, asz: 20 });
  const snapshot = (await f.call('snapshot', { underlyingId: 'GGAL', ids: ['option-0'] })).result;
  assert.equal(snapshot.instruments['option-0'].ask.size, 20);
  assert.equal(snapshot.instruments['option-0'].ask.depthUnverified, true);
  assert.deepEqual({ ...snapshot.instruments['option-0'].bestAsk }, { price: 6, size: 20 });
  assert.equal(snapshot.instruments['option-0'].bid.depthUnverified, undefined);
});
test('projects only opted-in finite raw Gamma, Theta and Vega for options', async () => {
  const f = fixture();
  Object.assign(f.contracts[0].greeks, { ggg: 0, ggt: -.125, ggv: .002345, ggr: 99 });
  Object.assign(f.contracts[1].greeks, { ggg: '0,001', ggt: NaN, ggv: Infinity });
  f.underlying.greeks = { ggg: 1 };
  const params = { underlyingId: 'GGAL', ids: ['GGAL', 'option-0', 'option-1'] };
  const snapshot = async (options = {}) => (await f.call('snapshot', { ...params, ...options })).result.instruments;
  assert.equal((await snapshot())['option-0'].nativeGreeks, undefined);
  const enabled = await snapshot({ includeNativeGreeks: true });
  assert.equal(enabled.GGAL.nativeGreeks, undefined);
  assert.deepEqual({ ...enabled['option-0'].nativeGreeks }, { gamma: 0, theta: -.125, vega: .002345 });
  assert.equal(enabled['option-1'].nativeGreeks, undefined);
  f.contracts[0].greeks.ggt = -.25;
  assert.equal((await snapshot({ includeNativeGreeks: true }))['option-0'].nativeGreeks.theta, -.25);
  assert.deepEqual(f.subscriptions.map(s => s.topic), ['md', 'book']);
});
test('isolates unavailable native getters from other greeks and quotes', async () => {
  const f = fixture();
  const unavailable = () => { throw Error('Native value unavailable'); };
  f.contracts[0].greeks = { ggd: .5, ggg: .002, get ggt() { return unavailable(); }, ggv: .33 };
  f.contracts[1].greeks = { get ggd() { return unavailable(); }, ggg: .001, ggt: -.25, ggv: .2 };
  Object.defineProperty(f.contracts[1], 'impliedVolatility', { get: unavailable });
  const { result } = await f.call('snapshot', { underlyingId: 'GGAL', ids: ['option-0', 'option-1'], includeNativeGreeks: true });
  const [call, put] = ['option-0', 'option-1'].map(id => result.instruments[id]);
  assert.equal(call.delta, .5);
  assert.deepEqual({ ...call.nativeGreeks }, { gamma: .002, theta: undefined, vega: .33 });
  assert.equal(put.delta, undefined);
  assert.equal(put.impliedVolatility, undefined);
  assert.equal(put.bid.price, 5);
  assert.deepEqual({ ...put.nativeGreeks }, { gamma: .001, theta: -.25, vega: .2 });
});
test('never exposes execution or arbitrary store methods', async () => {
  const f = fixture();
  for (const method of ['orders', 'sendOrder', 'cancelOrder', 'replaceOrder', 'hello', 'constructor', '__proto__', 'getSecurity'])
    assert.match((await f.call(method)).error, /Método no permitido/);
  assert.equal(f.calls.length, 0); assert.equal(f.subscriptions.length, 0);
});
test('reads only catalog-verified ARS cauciones, using last traded TNA and timestamp', async () => {
  const f = fixture(), now = Date.now(), stamp = new Date(now - 60_000).toISOString();
  function caucion(days, patch = {}) {
    const id = `bm_MERV_PESOS_${days}D`;
    f.securities.set(id, { id, marketId: 'bm', cfiCode: 'RPXXXX', currency: 'ARS', symbolStr: `PESOS - ${days}D`,
      md: { lst: 30, bid: 29, lstdStr: stamp }, ...patch });
  }
  caucion(7); caucion(6, { currency: 'USD' }); caucion(5, { md: { bid: 30, lstdStr: stamp } });
  caucion(4, { md: { lst: 30, lstdStr: '2026-02-30T17:00:00Z' } }); caucion(2);
  const first = (await f.call('caucion', { ids: ['GGAL', 'option-0'] })).result;
  assert.deepEqual(JSON.parse(JSON.stringify(first)), { supported: true, trades: [{ currency: 'ARS', days: 7, tna: 30, tradedAt: Date.parse(stamp) }] });
  assert.deepEqual(JSON.parse(JSON.stringify(f.subscriptions)), [{ topic: 'md', ids: ['md.bm_MERV_PESOS_7D', 'md.bm_MERV_PESOS_5D', 'md.bm_MERV_PESOS_4D'] }]);
  assert.equal((await f.call('caucion')).result.trades.length, 1);
  assert.equal(f.subscriptions.length, 1);
  assert.equal(f.calls.length, 0);
  caucion(7, { md: { lst: 30, lstdStr: new Date(now - 120_000).toISOString() } });
  assert.equal((await f.call('caucion')).result.trades.length, 0);
});
test('reports caución capabilities independently of release, catalogue and connection availability', async () => {
  const f = fixture();
  f.store.securityStore.findSecurityFromId = () => { throw Error('PRIVATE_NATIVE_MESSAGE'); };
  async function expectSupport(supported) {
    const reply = await f.call('caucion');
    assert.deepEqual(JSON.parse(JSON.stringify(reply.result)), { supported, trades: [] });
    assert.doesNotMatch(JSON.stringify(reply), /PRIVATE_NATIVE_MESSAGE/);
  }
  await expectSupport(true);
  f.store.webSocketConnectionStatus = false;
  await expectSupport(true);
  for (const version of ['4.24.1', '4.24.5', '99.0-beta', '']) {
    f.document.body.innerText = `Versión: ${version}`;
    await expectSupport(true);
  }
  f.store.securityStore.findSecurityFromId = undefined;
  await expectSupport(false);
});
test('rejects unknown instruments and does not infer a missing factor or foreign strike currency', async () => {
  const f = fixture(); f.contracts[0].refData.roundLot = undefined; f.contracts[1].refData.strikeCurrency = 'USD';
  const catalog = (await f.call('catalog')).result;
  assert.equal(catalog.contracts[0].factor, undefined); assert.equal(catalog.contracts[1].strikeCurrency, 'USD');
  assert.match((await f.call('snapshot', { underlyingId: 'GGAL', ids: ['other'] })).error, /Selección/);
  assert.equal(f.calls.length, 0);
});
test('deduplicates market subscriptions across polls', async () => {
  const f = fixture();
  await f.call('snapshot', { underlyingId: 'GGAL', ids: ['option-0'] });
  await f.call('snapshot', { underlyingId: 'GGAL', ids: ['option-0'] });
  assert.equal(f.subscriptions.length, 2); assert.equal(f.calls.length, 2);
});
test('looks up a small snapshot in a large catalog with linear work', async () => {
  const f = fixture(), size = 1000;
  let idReads = 0;
  for (let index = 0; index < size; index++) {
    f.contracts.push({ ...f.contracts[0], get id() { idReads++; return `demo-${index}`; } });
  }
  const response = await f.call('snapshot', { underlyingId: 'GGAL', ids: ['option-0', 'option-1'] });
  assert.ok(response.result);
  assert.deepEqual(f.calls, ['option-0', 'option-1']);
  assert.ok(idReads < size * 8, `Instrument IDs read ${idReads} times for ${size} catalog entries`);
});
test('reads the displayed version only for catalog responses, even when it changes during a snapshot', async () => {
  const f = fixture();
  let version = '4.24.4', versionReads = 0;
  Object.defineProperty(f.document.body, 'innerText', { get() { versionReads++; return `Versión: ${version}`; } });
  const original = f.store.securityStore.getSecurity;
  f.store.securityStore.getSecurity = async id => {
    if (id === 'option-0') version = '99.0';
    return original(id);
  };
  assert.equal((await f.call('catalog')).result.version, '4.24.4');
  const params = { underlyingId: 'GGAL', ids: ['option-0', 'option-1'] };
  assert.ok((await f.call('snapshot', params)).result);
  assert.equal((await f.call('caucion')).result.supported, true);
  assert.deepEqual(f.calls, ['option-0', 'option-1']);
  assert.equal(versionReads, 1);
  assert.equal((await f.call('catalog')).result.version, '99.0');
  assert.equal(versionReads, 2);
});
test('serializes native reads until the matching client retires the pending snapshot', async () => {
  const f = fixture(); let release;
  const original = f.store.securityStore.getSecurity;
  f.store.securityStore.getSecurity = id => new Promise(resolve => { release = () => resolve(original(id)); });
  const first = f.call('snapshot', { underlyingId: 'GGAL', ids: ['option-0'] });
  assert.match((await f.call('snapshot', { underlyingId: 'GGAL', ids: ['option-1'] })).error, /pendiente/);
  const retire = id => f.listeners[0]({ source: f.window, data: { channel: 'test', kind: 'retire', id } });
  await retire(2);
  assert.match((await f.call('snapshot', { underlyingId: 'GGAL', ids: ['option-1'] })).error, /pendiente/);
  await retire(1);
  f.store.securityStore.getSecurity = original;
  const next = await f.call('snapshot', { underlyingId: 'GGAL', ids: ['option-1'] });
  assert.equal(next.result.instruments['option-1'].last, 5.5);
  assert.match((await first).error, /retirada/);
  release();
  await Promise.resolve();
  assert.equal(f.replies.filter(reply => reply.id === 1).length, 1);
});
test('detects a replaced socket on the same connection wrapper before the next snapshot', async () => {
  const f = fixture();
  const params = { underlyingId: 'GGAL', ids: ['option-0'] };
  const prior = (await f.call('snapshot', params)).result;
  f.store.dmaWebSocket.socket = {};
  f.contracts[0].md.seq = 1;
  const next = (await f.call('snapshot', params)).result;
  assert.notEqual(next.contextRevision, prior.contextRevision);
  assert.equal(next.instruments['option-0'].seq, 1);
  assert.deepEqual(f.subscriptions.map(entry => entry.topic), ['md', 'book', 'md', 'book']);
});
test('does not seed a new connection with retained quotes before live data arrives', async () => {
  const f = fixture();
  const params = { underlyingId: 'GGAL', ids: ['option-0', 'option-1'] };
  Object.assign(f.contracts[0].md, { seq: 1000, ask: 5.75, asz: 7 });
  const read = async () => (await f.call('snapshot', params)).result;
  const prior = await read();
  f.store.webSocketConnectionStatus = false;
  assert.match((await f.call('catalog')).error, /desconectado/);
  f.store.dmaWebSocket.socket = {};
  f.store.webSocketConnectionStatus = true;

  const retained = await read();
  assert.notEqual(retained.contextRevision, prior.contextRevision);
  assert.equal(retained.instruments['option-0'].ask, undefined);
  assert.equal(retained.instruments['option-0'].bestAsk, undefined);
  assert.equal(retained.instruments['option-0'].seq, undefined);

  // A native top update without a new sequence must not expose retained depth.
  f.contracts[0].md.ask = 6.75;
  const topFirst = await read();
  assert.equal(topFirst.instruments['option-0'].ask, undefined);
  assert.equal(topFirst.instruments['option-0'].bestAsk, undefined);

  // Book updates can arrive before the market-data sequence changes.
  f.contracts[0].book.askBook1 = 7;
  const bookFirst = await read();
  assert.equal(bookFirst.instruments['option-0'].ask.price, 7);
  assert.equal(bookFirst.instruments['option-0'].bestAsk, undefined);
  assert.equal(bookFirst.instruments['option-0'].seq, undefined);

  f.contracts[0].book.askBook1 = 8;
  Object.assign(f.contracts[0].md, { seq: 1, ask: 7.75, asz: 11 });
  const live = await read();
  assert.equal(live.instruments['option-0'].ask.price, 8);
  assert.deepEqual({ ...live.instruments['option-0'].bestAsk }, { price: 7.75, size: 11 });
  assert.equal(live.instruments['option-0'].seq, 1);
  assert.ok(live.instruments['option-1'], 'the chain includes instruments still awaiting fresh quotes');
  assert.equal(live.instruments['option-1'].ask, undefined);
});
test('keeps a retained quote out of consecutive replacement connections', async () => {
  const f = fixture();
  const params = { underlyingId: 'GGAL', ids: ['option-0'] };
  await f.call('snapshot', params);
  for (let i = 0; i < 2; i++) {
    f.store.dmaWebSocket.socket = {};
    assert.equal((await f.call('snapshot', params)).result.instruments['option-0'].seq, undefined);
  }
  f.contracts[0].md.seq = 1;
  assert.equal((await f.call('snapshot', params)).result.instruments['option-0'].seq, 1);
});
test('hides depth from the last socket after a second reconnect without a market-data update', async () => {
  const f = fixture(), option = f.contracts[0];
  Object.assign(option.md, { ask: 5.75, asz: 7, seq: 100 });
  const read = async () => (await f.call('snapshot', {
    underlyingId: 'GGAL', ids: [option.id],
  })).result.instruments[option.id];
  assert.equal((await read()).ask.price, 6);

  f.store.dmaWebSocket.socket = {};
  option.book.askBook1 = 7;
  assert.equal((await read()).ask.price, 7, 'depth changed on the intermediate socket');
  f.store.dmaWebSocket.socket = {};
  assert.equal((await read()).ask, undefined, 'unchanged intermediate depth stays hidden after replacement');

  option.book.askBook1 = 8;
  option.md.seq = 1;
  assert.equal((await read()).ask.price, 8);
});
test('accepts the first reset sequence after a socket reports depth without an md sequence', async () => {
  const f = fixture(), option = f.contracts[0];
  Object.assign(option.md, { ask: 5.75, asz: 7, seq: 100 });
  const read = async bestOnly => (await f.call('snapshot', {
    underlyingId: 'GGAL', ids: [option.id], bestOnly,
  })).result.instruments[option.id];
  assert.equal((await read(false)).seq, 100);

  f.store.dmaWebSocket.socket = {};
  delete option.md.seq;
  option.book.askBook1 = 7;
  assert.equal((await read(false)).ask.price, 7);
  assert.equal((await read(true)).bestAsk, undefined);

  f.store.dmaWebSocket.socket = {};
  Object.assign(option.md, { ask: 7.75, seq: 1 });
  assert.equal((await read(true)).bestAsk.price, 7.75);
  assert.equal((await read(false)).seq, 1);
});
test('keeps a newer cached sequence provisional if the native store advanced while hidden', async () => {
  const f = fixture();
  const params = { underlyingId: 'GGAL', ids: ['option-0'] };
  const read = async () => (await f.call('snapshot', params)).result.instruments['option-0'];
  assert.equal((await read()).seq, 10);
  f.contracts[0].md.seq = 1000;
  f.store.dmaWebSocket.socket = {};
  assert.equal((await read()).seq, undefined);
  assert.equal((await read()).seq, undefined);
  f.contracts[0].md.seq = 1;
  assert.equal((await read()).seq, 1);
});
test('skips queued requests and stops an outstanding batch when the page is hidden', async () => {
  const f = fixture();
  const params = { underlyingId: 'GGAL', ids: ['option-0', 'option-1'] };
  f.document.hidden = true;
  assert.match((await f.call('catalog')).error, /pausada/);
  assert.match((await f.call('snapshot', params)).error, /pausada/);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.subscriptions, []);

  f.document.hidden = false;
  const original = f.store.securityStore.getSecurity;
  f.store.securityStore.getSecurity = async id => {
    const security = await original(id);
    f.document.hidden = true;
    return security;
  };
  assert.match((await f.call('snapshot', params)).error, /pausada/);
  assert.deepEqual(f.calls, ['option-0']);
});
test('discards a response if account context changes during native getSecurity', async () => {
  const f = fixture(), original = f.store.securityStore.getSecurity;
  f.store.securityStore.getSecurity = async id => { f.store.profileStore.activeAccount = 'OTHER'; return original(id); };
  assert.match((await f.call('snapshot', { underlyingId: 'GGAL', ids: ['option-0'] })).error, /contexto/);
});
test('accepts any release or absent version label while retaining market capability and connection checks', async () => {
  const f = fixture(); const original = (await f.call('catalog')).result;
  for (const footer of ['Versión: 4.24.5', 'Versión: 99.0-beta', '']) {
    f.document.body.innerText = footer;
    const result = (await f.call('catalog')).result;
    assert.equal(result?.contracts.length, original.contracts.length, footer || 'no footer');
    assert.equal(result.contextRevision, original.contextRevision);
  }
  f.store.webSocketConnectionStatus = false;
  assert.match((await f.call('catalog')).error, /desconectado/);
  f.store.securityStore.getSecurity = undefined;
  assert.match((await f.call('catalog')).error, /catálogo/);
});
test('never substitutes read time for missing or invalid trade time', async () => {
  const f = fixture(); f.contracts[0].md.lstdStr = '2026-02-30T17:00:00Z';
  const snapshot = (await f.call('snapshot', { underlyingId: 'GGAL', ids: ['option-0'] })).result;
  assert.equal(snapshot.instruments['option-0'].lastTradeAt, undefined);
});
test('ignores messages from other sources and detached channels', async () => {
  const f = fixture();
  await f.listeners[0]({ source: {}, data: { channel: 'test', kind: 'request', id: 10, method: 'catalog' } });
  assert.equal(f.replies.length, 0);
  await f.listeners[0]({ source: f.window, data: { channel: 'test', kind: 'detach' } });
  assert.equal(await f.call('catalog'), undefined);
});
