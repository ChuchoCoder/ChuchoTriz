import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';

const source = readFileSync(new URL('../public/ratio-operations-reader.js', import.meta.url), 'utf8');

test('option closes are bounded to the listed expiry and exclude the current wheel and nontraded bars', async () => {
  const day = Date.parse('2026-12-24'), duration = 86_400_000;
  const f = fixture('4.24.9', class extends Date { static now() { return day + 12 * 3_600_000; } });
  const ss = f.ms.securityStore;
  const base = id => ({ id, currency: 'ARS', marketId: 'bm', settlementType: '2', underlying: 'GGAL',
    cfiCode: 'OCASPS', refData: { maturityDateStr: '20270219' } });
  ss.underlyingsForMatrix = [{ id: 'GGAL', marketId: 'bm', currency: 'ARS', cfiCode: 'ESXXXX', settlementType: '2' }];
  ss.options = [base('a'), base('b')];
  const reads = [];
  f.ms.seriesStore = { getDailySeries: async (id, from, to) => {
    reads.push([id, from, to]);
    return { nextTime: day - 365 * duration, series: [
      { date: day, close: 900, volume: 20 },
      { date: day - duration, close: 100, volume: 10, low: 91, high: 111 },
      { date: day - duration, close: 999, volume: 10000 },
      { date: day - 2 * duration, close: 200, volume: 0 },
      ...(id === 'a' ? [{ date: day - 3 * duration, close: 202 }] : []),
      ...(id === 'b' ? [{ date: day - 4 * duration, volume: 47, close: 0 }] : []),
      { date: day - 365 * duration, close: 300, volume: 20 },
    ] };
  } };
  const { contextId } = (await f.request('ratioHistoryContext')).result;
  const params = { contextId, underlyingId: 'GGAL', expiration: '20270219', ids: ['a', 'b'] };
  const { result } = await f.request('optionDailyHistory', params);
  assert.deepEqual(structuredClone(result.a.points), [{ day: day - duration, value: 100 }]);
  const detailed = await f.request('optionDailyHistory', { ...params, bars: true });
  assert.equal(result.a.missingVolume, undefined);
  assert.equal(detailed.result.a.missingVolume, true);
  assert.equal(detailed.result.b.missingVolume, true);
  assert.equal(detailed.result.GGAL.missingVolume, undefined);
  assert.deepEqual(structuredClone(result.b.points), [{ day: day - duration, value: 100 }]);
  for (const id of ['a','b','GGAL']) {
    assert.deepEqual(structuredClone(detailed.result[id].points),
      [{ day: day - duration, value: 100, volume: 10, low: 91, high: 111 }]);
  }
  assert.deepEqual(reads.map(read => read[0]), ['GGAL', 'a', 'b']);
  assert.ok(reads.every(([, from, to]) => from === (day - 60 * duration) / 1000 && to === day / 1000 - 1));
  ss.options[1].refData.maturityDateStr = '20270416';
  assert.match((await f.request('optionDailyHistory', params)).error, /Cambió el catálogo/);
  assert.equal(reads.length, 3);
});

test('keeps two large expiries warm without sharing a stale store or ignoring refresh', async () => {
  const day = Date.parse('2026-12-24');
  const f = fixture('4.24.9', class extends Date { static now() { return day + 12 * 3_600_000; } });
  const ss = f.ms.securityStore;
  ss.underlyingsForMatrix = [{ id: 'U', currency: 'ARS', marketId: 'bm', settlementType: '2', cfiCode: 'ESXXXX' }];
  const chains = ['20270219', '20270416'].map((maturityDateStr, index) =>
    Array.from({ length: index ? 50 : 74 }, (_, i) => ({ id: maturityDateStr + '-' + i, currency: 'ARS',
      marketId: 'bm', settlementType: '2', underlying: 'U', cfiCode: 'OCASPS', refData: { maturityDateStr } })));
  ss.options = chains.flat();
  let reads = 0;
  f.ms.seriesStore = { getDailySeries: async () => {
    reads++;
    return { series: [{ date: day - 86_400_000, close: 100, volume: 10 }] };
  } };
  const { contextId } = (await f.request('ratioHistoryContext')).result;
  async function load(chain, refresh = false) {
    for (let start = 0; start < chain.length; start += 6) {
      const ids = chain.slice(start, start + 6).map(item => item.id);
      const response = await f.request('optionDailyHistory', { contextId, underlyingId: 'U', refresh,
        expiration: chain[0].refData.maturityDateStr, ids, omitUnderlying: start > 0, bars: true });
      assert.equal(response.error, undefined);
    }
  }
  await load(chains[0]);
  await load(chains[1]);
  await load(chains[0]);
  assert.equal(reads, 126);
  await load(chains[0].slice(0, 1), true);
  assert.equal(reads, 128);
  f.ms.seriesStore = { ...f.ms.seriesStore };
  await load(chains[0].slice(0, 1));
  assert.equal(reads, 130);
});

test('rejects option history outside the exact Cocos HTTPS origin before reading the native store', async () => {
  for (const origin of ['https://matriz.maxcapital.matrizoms.com.ar', 'https://remarkets.matriz.com.ar',
    'http://matriz.cocos.xoms.com.ar', 'https://matriz.cocos.xoms.com.ar:8443',
    'https://matriz.cocos.xoms.com.ar.example.org', 'http://127.0.0.1:3000']) {
    const f = fixture('4.24.9', Date, origin);
    const { contextId } = await f.context();
    Object.defineProperty(f.ms, 'securityStore', { get() { throw Error('Restricted request touched the native store'); } });
    const response = await f.request('optionDailyHistory', { contextId, underlyingId: 'GGAL', expiration: '20270219', ids: ['a'] });
    assert.match(response.error, /solo para usuarios de Cocos Pro/);
  }
});

test('ratio reads depend on capabilities, not a release number or a visible version footer', async () => {
  const f = fixture(), initial = await f.context();
  for (const footer of ['Versión: 4.24.5', 'Versión: 99.0-beta', '']) {
    f.document.body.innerText = footer;
    const current = await f.context();
    assert.ok(current, footer || 'no footer');
    assert.equal(current.contextId, initial.contextId);
    assert.equal((await f.quotes(['BMA'])).result.instruments.BMA.last, 100);
  }
  f.ms.securityStore.getSecurity = undefined;
  assert.match((await f.request('ratioContext', { storageSalt: 'a'.repeat(64) })).error, /Esperando el catálogo/);
});
test('uses native market subscriptions and observes only selected frames without writing to the socket', async () => {
  const f = fixture(), socket = Object.assign(new EventTarget(), { readyState: 1, send() { throw Error('Unexpected socket write'); } });
  f.ms.dmaWebSocket.socket = socket;
  const { contextId } = await f.context();
  assert.equal((await f.request('ratioWatchAlerts', { contextId, ids: ['BMA'] })).result, true);
  const tick = (id, seq, bid = 99, ask = 101, size = 400) => `M|${id}|${seq}|500|${bid}|${ask}|${size}|100|2026-01-01T13:00:00Z`;
  const frame = data => socket.dispatchEvent(new MessageEvent('message', { data }));
  const quotes = () => f.replies.filter(reply => reply.kind === 'ratioAlertQuotes');
  frame('O|private-data');
  frame(tick('SPY', 11));
  frame('["M-malformed');
  frame('M|BMA|200');
  assert.equal(quotes().length, 0);
  frame(JSON.stringify([tick('BMA', 11), tick('BMA', 12, 97, 98, 2500), tick('SPY', 12)]));
  assert.deepEqual(quotes().map(e => e.quotes.map(q => [q.id, q.seq, q.bid.price, q.ask])), [
    [['BMA', 11, 99, { price: 101, size: 400 }]], [['BMA', 12, 97, { price: 98, size: 2500 }]],
  ]);
  frame(tick('BMA', 11));
  assert.equal(quotes().length, 2);
  frame('M|BMA|13|500|97||0');
  assert.equal(quotes().at(-1).quotes[0].ask, undefined);
  assert.equal(quotes().at(-1).quotes[0].bookOnly, true);
  f.ms.profileStore.activeAccount = 'opaque-test-B';
  frame(tick('BMA', 14));
  assert.equal(quotes().length, 3);
  assert.equal(f.replies.at(-1).kind, 'ratioAlertEnded');
  assert.deepEqual(structuredClone(f.subscriptions), [['md', ['md.BMA']], ['book', ['book.BMA']]]);
  const next = await f.context();
  const reconnect = Object.assign(new EventTarget(), { readyState: 1 });
  f.ms.dmaWebSocket.socket = reconnect;
  const resumed = await f.context();
  assert.notEqual(resumed.contextId, next.contextId);
  assert.equal((await f.request('ratioWatchAlerts', { contextId: resumed.contextId, ids: ['BMA'] })).result, true);
  assert.deepEqual(structuredClone(f.subscriptions.slice(2)), [['md', ['md.BMA']], ['book', ['book.BMA']]]);
  assert.equal((await f.quotes(['BMA'])).result.instruments.BMA.last, 100);
  assert.equal(f.subscriptions.length, 4);
  reconnect.dispatchEvent(new MessageEvent('message', { data: tick('BMA', 1) }));
  assert.equal(quotes().length, 4);
  await f.message({ kind: 'detach' });
  reconnect.dispatchEvent(new MessageEvent('message', { data: tick('BMA', 2) }));
  assert.equal(quotes().length, 4);
});
test('finds the dollar header spot by aliases with null settlement and subscribes only to its native price', async () => {
  const f = fixture(), c = await f.context();
  f.securities.push({ id: 'rx_DDF_DLR_SPOT', symbolStr: 'DLR/SPOT', marketId: 'rx', currency: 'ARS', settlementType: null, cfiCode: 'MRIXXX', md: { lst: 1572.5, refp: 1565, refdStr: '2026-11-19', seq: 1 } },
    { id: 'rx_DDF_BCRA_A3500', symbolStr: 'Dólar USA', isProduct: true, marketId: 'rx', md: {} });
  for (const query of ['Dólar oficial', 'Dolar USA', 'DLR/SPOT']) {
    const r = await f.request('ratioSearch', { contextId: c.contextId, query });
    assert.equal(r.result.length, 1); assert.equal(r.result[0].id, 'rx_DDF_DLR_SPOT'); assert.equal(r.result[0].monitorOnly, true);
    assert.equal(r.result[0].amountFactor, undefined);
  }
  const q = (await f.quotes(['rx_DDF_DLR_SPOT'])).result.instruments.rx_DDF_DLR_SPOT;
  assert.equal(q.last, 1572.5); assert.equal(q.reference, 1565); assert.equal(q.referenceDate, '2026-11-19');
  assert.deepEqual(f.subscriptions, [['md', ['md.rx_DDF_DLR_SPOT']]]);
  f.securities.at(-2).md.lst = 1573;
  assert.equal((await f.quotes(['rx_DDF_DLR_SPOT'])).result.instruments.rx_DDF_DLR_SPOT.last, 1573);
});
test('uses batches of at most 100 native topics when restoring a large alert watch', async () => {
  const f = fixture(), ids = Array.from({ length: 101 }, (_, i) => `SYN${i}`);
  f.securities.push(...ids.map(id => ({ ...f.securities[0], id })));
  f.ms.dmaWebSocket.socket = Object.assign(new EventTarget(), { readyState: 1 });
  const { contextId } = await f.context();
  assert.equal((await f.request('ratioWatchAlerts', { contextId, ids })).result, true);
  assert.deepEqual(f.subscriptions.map(([topic, names]) => [topic, names.length]),
    [['md', 100], ['book', 100], ['md', 1], ['book', 1]]);
});
test('projects A3 future contract units without scaling the native quote', async () => {
  const f = fixture(), c = await f.context();
  const future = { id: 'rx_DDF_DLR_NOV26', symbolStr: 'DLR/NOV26', marketId: 'rx', currency: 'ARS', cfiCode: 'FXXXSX', settlementType: null,
    refData: { totalAmountFactor: 1, contractMultiplier: 1000, roundLot: 1 }, md: { lst: 1600, refp: 1590, seq: 1 } };
  f.securities.push(future, { ...future, id: 'rx_DDF_DLR_DIC26', symbolStr: 'DLR/DIC26', cfiCode: 'FXXXXX', settlementType: undefined,
    refData: { PriceConvertionFactor: .01, ContractMultiplier: 1000, minLotSize: 2 }, md: {} },
    { ...future, id: 'product', isProduct: true }, { ...future, id: 'portfolio', isPortfolio: true },
    { ...future, id: 'option', cfiCode: 'OCEFXS' }, { ...future, id: 'bad-currency', currency: '' });
  const result = (await f.request('ratioSearch', { contextId: c.contextId, query: 'DLR/' })).result;
  assert.deepEqual(result.map(s => s.id).sort(), ['rx_DDF_DLR_DIC26', 'rx_DDF_DLR_NOV26']);
  for (const item of result) {
    assert.equal(item.settlement, 'Futuro'); assert.equal(item.monitorOnly, true);
  }
  const november = result.find(item => item.id === future.id), december = result.find(item => item.id === 'rx_DDF_DLR_DIC26');
  assert.deepEqual([november.amountFactor, november.contractMultiplier, november.quantityStep], [1000, 1000, 1]);
  assert.deepEqual([december.amountFactor, december.contractMultiplier, december.quantityStep], [10, 1000, 2]);
  const quotes = (await f.quotes(result.map(s => s.id))).result.instruments;
  assert.equal(quotes[future.id].last, 1600); assert.equal(quotes[future.id].reference, 1590);
  assert.equal(quotes[future.id].amountFactor, undefined, 'catalogue monetary units do not invalidate a historical factor');
  assert.equal(quotes.rx_DDF_DLR_DIC26.last, undefined);
  assert.deepEqual(f.subscriptions, [['md', result.map(s => 'md.' + s.id)]]);
  future.md = { lst: 1610, refp: 1590, seq: 2 };
  assert.equal((await f.quotes([future.id])).result.instruments[future.id].last, 1610);
});

function fixture(version = '4.24.4', clock = Date, origin = 'https://matriz.cocos.xoms.com.ar') {
  let receive, id = 0;
  const replies = [], subscriptions = [];
  const s = (id, cfiCode, currency = 'ARS', factor = 1) => ({ id, symbolStr: id, currency, cfiCode, marketId: 'bm', settlementType: '2',
    refData: { totalAmountFactor: factor, contractMultiplier: 1, roundLot: 1 }, md: { lst: 100, seq: 10, bid: 99, bsz: 500, ask: 101, asz: 400 } });
  const securities = [s('BMA', 'ESXXXX'), s('SPY', 'EMXXXX'), s('AL30', 'DBXXXX', 'ARS', .01), s('AL30D', 'DBXXXX', 'USD', .01), s('LETRA', 'DYXTXR'), s('UNKNOWN', '???'), s('CAUCION', 'RPXXXX')];
  const ms = { profileStore: { activeAccount: 'opaque-test-A' }, webSocketConnectionStatus: true,
    securityStore: { securities, getSecurity: async id => securities.find(s => s.id === id) }, dmaWebSocket: { addSubscription: (...args) => subscriptions.push(args) } };
  for (const name of ['orderStore', 'positionStore', 'balanceStore', 'executionStore']) Object.defineProperty(ms, name, { get() { throw Error('Forbidden capability'); } });
  const window = { mainStore: ms, addEventListener: (_, fn) => { receive = fn; }, postMessage: data => replies.push(structuredClone(data)) };
  const document = { currentScript: { dataset: { channel: 'test' } }, body: { innerText: `Versión: ${version}` } };
  const timers = new Map();
  runInNewContext(source, { window, document, location: { origin }, crypto: webcrypto, TextEncoder, Date: clock,
    setTimeout: (fn, ms) => { timers.set(fn, ms); return fn; }, clearTimeout: fn => timers.delete(fn) });
  const message = data => receive({ source: window, data: { channel: 'test', ...data } });
  const request = async (method, params = {}) => { const key = 'r' + (++id); await message({ id: key, kind: 'request', method, params }); return replies.find(r => r.id === key); };
  const context = async () => (await request('ratioContext', { storageSalt: 'a'.repeat(64) })).result;
  const quotes = async ids => request('ratioQuotes', { contextId: (await context()).contextId, ids });
  return { ms, document, securities, subscriptions, request, context, quotes, message, replies,
    expire: (delay = Infinity) => [...timers].forEach(([fn, ms]) => { if (ms <= delay) fn(); }) };
}
test('reads saved C factors by exact catalog ID without subscribing to prices', async () => {
  const f = fixture(), { contextId } = await f.context();
  const note = f.securities.find(s => s.id === 'LETRA');
  const d29 = { ...note, id: 'D29E7-2', symbolStr: 'D29E7', refData: { ...note.refData, factor: .01 } };
  const d15 = { ...d29, id: 'D15E7-1', symbolStr: 'D15E7 (CI)', settlementType: '1', refData: { ...note.refData, PriceConvertionFactor: .01 } };
  f.securities.push(d29, d15, { ...d29, id: 'invalid', refData: { factor: 0 } });
  const request = ids => f.request('ratioReferenceFactors', { contextId, ids });
  assert.deepEqual((await request([d29.id, d15.id, 'invalid', 'missing', 'LETRA'])).result, { [d29.id]: .01, [d15.id]: .01 });
  assert.match((await request([d29.id, d29.id])).error, /Selección de referencias/);
  assert.deepEqual(f.subscriptions, []);
  const search = (await f.request('ratioSearch', { contextId, query: 'D29E7' })).result[0];
  assert.equal(search.priceFactor, .01);
  assert.equal(search.amountFactor, 1);
  const quote = (await f.quotes([d29.id])).result.instruments[d29.id];
  assert.equal(quote.priceFactor, .01);
  assert.equal(quote.amountFactor, 1);
  assert.equal(quote.last, 100);

  const future = { ...note, id: 'DLR', symbolStr: 'DLR/DIC26', cfiCode: 'FXXXXX', marketId: 'rx', settlementType: null,
    refData: { factor: 1, priceConvertionFactor: .01, contractMultiplier: 1000, roundLot: 1 } };
  f.securities.push(future);
  const contract = (await f.request('ratioSearch', { contextId, query: 'DLR/' })).result[0];
  assert.equal(contract.priceFactor, 1);
  assert.equal(contract.amountFactor, 10);
});
test('reads negotiated DLR closes and joins daily or explicitly dated DLR/SPOT references', async () => {
  class FixedDate extends Date { static now() { return Date.parse('2026-12-03T20:00:00Z'); } }
  const f = fixture('4.24.5', FixedDate);
  const dollar = { marketId: 'rx', currency: 'ARS', cfiCode: 'FXXXSX', refData: { maturityDateStr: '20261230' } };
  f.securities.push({ ...dollar, id: 'rx_DDF_DLR_DIC26', symbolStr: 'DLR/DIC26' },
    { ...dollar, id: 'rx_DDF_DLR_SPOT', refData: { factor: .01 },
      md: { refp: 161500, refdStr: '2026-12-02', lst: 161800, lstdStr: '2026-12-03T17:00:00Z' } },
    { ...dollar, id: 'rx_DDF_YUAN_DIC26' },
    { ...dollar, id: 'rx_DDF_DLR_ENE27', symbolStr: 'DLR/ENE27', refData: { maturityDateStr: 20270129 } },
    { ...dollar, id: 'rx_DDF_DLR_FEB27', symbolStr: 'DLR/FEB27', refData: { maturityDateStr: '20270331' } },
    { ...dollar, id: 'rx_DDF_DLR_NOV26', refData: { maturityDateStr: '20261130' } });
  const calls = [];
  f.ms.seriesStore = { getDailySeries: async (id, from, to) => {
    calls.push([id, from, to]);
    if (id === 'rx_DDF_DLR_SPOT') return { series: [
      { date: '2026-11-28', close: -1 }, { date: '2026-12-01', close: 161600, volume: 0 }, { date: '2026-12-03', close: 161800 },
    ] };
    return { series: [{ date: '2026-12-01', close: 1642.5, volume: 5 }, { date: '2026-12-02', close: 1640, volume: 0 },
      { date: '2026-12-03', close: 1639, volume: 1 }] };
  } };
  const from = Date.parse('2026-11-27'), to = Date.parse('2026-12-02');
  const { result } = await f.request('dollarFuturesHistory', { from, to });
  assert.deepEqual(result, {
    contracts: [{ ticker: 'DLR/DIC26', maturity: '2026-12-30', points: [{ day: Date.parse('2026-12-01'), value: 1642.5 }], issue: undefined }],
    spot: [{ day: Date.parse('2026-12-01'), value: 1616 }, { day: Date.parse('2026-12-02'), value: 1615 }],
  });
  assert.deepEqual(calls, ['rx_DDF_DLR_SPOT', 'rx_DDF_DLR_DIC26'].map(id => [id, from / 1000, to / 1000 + 86399]));
  await f.request('dollarFuturesHistory', { from, to });
  assert.equal(calls.length, 2);
  assert.match((await f.request('dollarFuturesHistory', { from, to: Date.parse('2026-12-03') })).error, /Período/);
});

test('projects only dated trades and closing prices for the authorized curve species', async () => {
  const when = '2026-12-29T17:00:00Z';
  let now = Date.parse(when);
  class FixedDate extends Date { static now() { return now; } }
  const f = fixture('4.24.7', FixedDate);
  const add = (id, symbolStr, md, extra = {}) => f.securities.push({
    id, symbolStr, marketId: 'bm', currency: 'ARS', cfiCode: 'DBXXXX', settlementType: '2',
    refData: { factor: .01 }, md, ...extra,
  });
  add('fixed', 'T30A7', { lst: 144, lstdStr: when });
  add('cer', 'TZXA7', { lst: 133, lstdStr: '2026-12-28T17:00:00Z' }, {
    securityState: { closingPrice: 133, closingDateTimeStr: '2026-12-29' },
  });
  add('ci', 'T30A7', { lst: 99, lstdStr: when }, { settlementType: '1' });
  add('rx_DDF_DLR_DIC26', 'DLR/DIC26', { lst: 1628, lstdStr: when }, {
    cfiCode: 'FXXXSX', marketId: 'rx', refData: { maturityDateStr: '20261230' },
    securityState: { settlementPrice: 1627, settlementDateTimeStr: '2026-12-29' },
  });
  add('rx_DDF_DLR_SPOT', 'DLR/SPOT', { lst: 162900, lstdStr: when }, { marketId: 'rx' });
  const { contextId } = (await f.request('inflationCatalog')).result;
  const inflation = { family: 'inflation', contextId, ids: ['fixed', 'cer', 'ci'] };
  const at = Date.parse(when);
  assert.deepEqual((await f.request('curveSessionPrices', inflation)).result.prices, { fixed: { value: 144, at, factor: .01 } });
  assert.deepEqual((await f.request('curveSessionPrices', { family: 'futures' })).result.prices, {
    rx_DDF_DLR_DIC26: { value: 1628, at, factor: undefined, close: 1627 },
    rx_DDF_DLR_SPOT: { value: 1629, at, factor: .01 },
  });
  await f.request('curveSessionPrices', inflation);
  assert.deepEqual(structuredClone(f.subscriptions.map(([, ids]) => ids)), [['md.fixed', 'md.cer'], ['md.rx_DDF_DLR_DIC26', 'md.rx_DDF_DLR_SPOT']]);
  const spot = f.securities.find(s => s.id === 'rx_DDF_DLR_SPOT');
  spot.md = { seq: 90, refp: 161200, refdStr: '2026-12-29' };
  const dated = (await f.request('curveSessionPrices', { family: 'futures' })).result;
  assert.equal(dated.spotReference, 1612);
  assert.equal(dated.prices[spot.id], undefined);
  spot.md = { seq: 80, refp: 161100, refdStr: '2026-12-29' };
  assert.equal((await f.request('curveSessionPrices', { family: 'futures' })).result.spotReference, undefined);
  spot.md.refdStr = '2026-12-28';
  spot.md.seq = 91;
  assert.equal((await f.request('curveSessionPrices', { family: 'futures' })).result.spotReference, undefined);
  const cer = f.securities.find(s => s.id === 'cer');
  cer.md = { von: 12 };
  assert.deepEqual((await f.request('curveSessionPrices', inflation)).result.prices.cer, { close: 133, factor: .01 });
  cer.md = { von: 0, vol: 0, lstdStr: '2026-12-29T11:00:00Z' };
  assert.equal((await f.request('curveSessionPrices', inflation)).result.prices.cer, undefined);
  cer.md = { lst: 0, lstdStr: when };
  assert.deepEqual((await f.request('curveSessionPrices', inflation)).result.prices.cer, { close: 133, factor: .01 });
  const fixed = f.securities.find(s => s.id === 'fixed');
  fixed.md = { seq: 99, lst: 144, lstdStr: when };
  assert.equal((await f.request('curveMarket', { tickers: ['T30A7'] })).result.quotes.T30A7.value, 144);
  fixed.md = { seq: 90, lst: 140, lstdStr: when };
  assert.equal((await f.request('curveSessionPrices', inflation)).result.prices.fixed, undefined);
  fixed.md = { seq: 200, lst: 144, lstdStr: when };
  await f.request('curveSessionPrices', inflation);
  now += 86400000;
  fixed.md = { seq: 99, bsz: 20, bid: 144, lst: 144, lstdStr: when };
  assert.equal((await f.quotes([fixed.id])).result.instruments.fixed.bid.price, 144);
  fixed.md = { seq: 90, bsz: 10, bid: 143, lst: 144, lstdStr: when };
  assert.match((await f.quotes([fixed.id])).result.instruments.fixed.issue, /secuencia/);
  fixed.md = { seq: 3, lst: 145, lstdStr: '2026-12-30T17:00:00Z' };
  assert.deepEqual((await f.request('curveSessionPrices', inflation)).result.prices.fixed, { value: 145, at: now, factor: .01 });
  fixed.md = { seq: 4, lst: 145 };
  assert.deepEqual((await f.request('curveSessionPrices', inflation)).result.prices.fixed, { value: 145, at: now, factor: .01 });
  fixed.md = { seq: 5, lst: 146 };
  assert.equal((await f.request('curveSessionPrices', inflation)).result.prices.fixed, undefined);
  fixed.md = { seq: 6, lst: 146, lstdStr: 'invalid', lstd: new FixedDate(now) };
  assert.deepEqual((await f.request('curveSessionPrices', inflation)).result.prices.fixed, { value: 146, at: now, factor: .01 });
  f.ms.dmaWebSocket.socket = {};
  const nextContext = (await f.request('inflationCatalog')).result.contextId;
  fixed.md = { seq: 7, lst: 146 };
  assert.equal((await f.request('curveSessionPrices', { ...inflation, contextId: nextContext })).result.prices.fixed, undefined);
  f.ms.webSocketConnectionStatus = false;
  assert.match((await f.request('curveSessionPrices', inflation)).error, /Cotizaciones/);
  assert.ok((await f.request('inflationCatalog')).result.contextId);
});

test('shares a single spot subscription between the futures history and session prices in either order', async () => {
  const now = Date.parse('2026-12-29T17:00:00Z'), day = Date.parse('2026-12-29'), from = day - 86400000;
  class FixedDate extends Date { static now() { return now; } }
  for (const first of ["history", "prices"]) {
    const f = fixture('4.24.7', FixedDate);
    f.securities.push(
      { id: 'rx_DDF_DLR_DIC26', symbolStr: 'DLR/DIC26', marketId: 'rx', currency: 'ARS',
        cfiCode: 'FXXXSX', refData: { maturityDateStr: '20261230' } },
      { id: 'rx_DDF_DLR_SPOT', marketId: 'rx', currency: 'ARS', md: { refp: 1620, refdStr: '2026-12-28' } },
    );
    f.ms.seriesStore = { getDailySeries: async () => ({ series: [] }) };
    const requests = {
      history: () => f.request('dollarFuturesHistory', { from, to: from }),
      prices: () => f.request('curveSessionPrices', { family: 'futures' }),
    };
    const firstResult = await requests[first]();
    const secondResult = await requests[first === "history" ? "prices" : "history"]();
    assert.ok(firstResult.result && secondResult.result);
    assert.equal(f.subscriptions.flatMap(([, topics]) => topics).filter(topic => topic === 'md.rx_DDF_DLR_SPOT').length, 1);
  }
});

test('preserves available futures closes when another contract misses the shared deadline', async () => {
  class FixedDate extends Date { static now() { return Date.parse('2026-12-03T20:00:00Z'); } }
  const f = fixture('4.24.5', FixedDate);
  const dollar = { marketId: 'rx', currency: 'ARS', cfiCode: 'FXXXSX' };
  f.securities.push({ ...dollar, id: 'rx_DDF_DLR_DIC26', symbolStr: 'DLR/DIC26', refData: { maturityDateStr: '20261230' } },
    { ...dollar, id: 'rx_DDF_DLR_ENE27', symbolStr: 'DLR/ENE27', refData: { maturityDateStr: '20270129' } });
  f.ms.seriesStore = { getDailySeries: id => id.endsWith('DIC26')
    ? Promise.resolve({ series: [{ date: '2026-12-01', close: 1642.5, volume: 5 }] }) : new Promise(() => {}) };
  const pending = f.request('dollarFuturesHistory', { from: Date.parse('2026-11-27'), to: Date.parse('2026-12-02') });
  await new Promise(resolve => setImmediate(resolve));
  f.expire();
  const { result } = await pending;
  assert.equal(result.contracts[0].points[0].value, 1642.5);
  assert.match(result.contracts[1].issue, /no completó/);
});

test('keeps closes after a spot subscription error and accepts a delayed dated spot within its own deadline', async () => {
  class FixedDate extends Date { static now() { return Date.parse('2026-12-03T20:00:00Z'); } }
  const f = fixture('4.24.5', FixedDate);
  const spot = { id: 'rx_DDF_DLR_SPOT', marketId: 'rx', currency: 'ARS', md: {} };
  f.securities.push(spot, { id: 'rx_DDF_DLR_DIC26', symbolStr: 'DLR/DIC26', marketId: 'rx', currency: 'ARS', cfiCode: 'FXXXSX',
    refData: { maturityDateStr: '20261230' } });
  f.ms.seriesStore = { getDailySeries: id => id === spot.id ? new Promise(() => {}) :
    Promise.resolve({ series: [{ date: '2026-12-02', close: 1640, volume: 5 }] }) };
  f.ms.dmaWebSocket.addSubscription = () => { throw Error('Spot unavailable'); };
  const query = () => f.request('dollarFuturesHistory', { from: Date.parse('2026-11-27'), to: Date.parse('2026-12-02') });
  const first = query();
  await new Promise(resolve => setImmediate(resolve));
  f.expire(1800);
  const { result } = await first;
  assert.equal(result.contracts[0].points[0].value, 1640);
  assert.deepEqual(result.spot, []);
  f.ms.dmaWebSocket.addSubscription = () => {};
  const second = query();
  await new Promise(resolve => setImmediate(resolve));
  f.expire(500);
  spot.md = { refdStr: '2026-12-02', refp: 1615 };
  f.expire(1800);
  assert.deepEqual((await second).result.spot, [{ day: Date.parse('2026-12-02'), value: 1615 }]);
});

test('projects native CFI, verified monetary units and depth without private reports', async () => {
  const f = fixture(), c = await f.context();
  const result = (await f.request('ratioSearch', { contextId: c.contextId, query: 'AL30' })).result;
  assert.equal(result.length, 2); assert.equal(result[0].amountFactor, .01); assert.equal(result[1].currency, 'USD');
  const unknown = (await f.request('ratioSearch', { contextId: c.contextId, query: 'UNKNOWN' })).result[0]; assert.equal(unknown.amountFactor, undefined);
  assert.deepEqual((await f.request('ratioSearch', { contextId: c.contextId, query: 'CAUCION' })).result, []);
  const quotes = (await f.quotes(['BMA', 'AL30'])).result.instruments;
  assert.deepEqual(quotes.BMA.bid, { price: 99, size: 500 }); assert.equal(quotes.AL30.amountFactor, .01);
  assert.deepEqual(f.subscriptions.map(([topic]) => topic), ['md', 'book']);
  await f.quotes(['BMA']); assert.equal(f.subscriptions.length, 2);
  assert.doesNotMatch(JSON.stringify({ c, result, quotes }), /opaque-test/);
});
test('projects only requested catalog instruments after in-place changes', async () => {
  const f = fixture();
  const original = f.securities[0];
  const selected = ['BMA', 'missing'];
  const read = async () => (await f.quotes(selected)).result.instruments;
  const first = await read();
  assert.deepEqual(Object.keys(first), selected);
  assert.equal(first.BMA.last, 100);
  assert.match(first.missing.issue, /no disponible en el catálogo/);

  // A duplicate keeps the last catalog entry's eligibility, as in the full index.
  f.securities.push({ ...original, isProduct: true });
  assert.match((await read()).BMA.issue, /no disponible en el catálogo/);
  f.securities.pop();
  f.securities[0] = { ...original, md: { ...original.md, lst: 112, seq: 11 } };
  assert.equal((await read()).BMA.last, 112);

  f.securities.shift();
  assert.match((await read()).BMA.issue, /no disponible en el catálogo/);
  assert.deepEqual(f.subscriptions, [['md', ['md.BMA']], ['book', ['book.BMA']]]);
});
test('isolates scopes and retires contexts on account, socket or connectivity changes', async () => {
  const f = fixture(), a = await f.context(); f.ms.profileStore.activeAccount = 'opaque-test-B'; const b = await f.context();
  assert.notEqual(a.storageScope, b.storageScope); assert.notEqual(a.contextId, b.contextId);
  assert.match((await f.request('ratioQuotes', { contextId: a.contextId, ids: ['BMA'] })).error, /cuenta/);
  f.ms.webSocketConnectionStatus = false;
  assert.match((await f.quotes(['BMA'])).result.instruments.BMA.issue, /desconectado/); assert.equal(f.subscriptions.length, 0);
  f.ms.webSocketConnectionStatus = true; await f.quotes(['BMA']); assert.equal(f.subscriptions.length, 2);
});
test('rejects unknown methods and oversized requests', async () => {
  const f = fixture(); assert.match((await f.request('sendOrder')).error, /no permitido/);
  assert.match((await f.quotes(Array.from({ length: 101 }, (_, i) => String(i)))).error, /100/);
});
test('keeps native top separate from incomplete extra book levels and rejects regressing sequence', async () => {
  const f = fixture(); f.securities[0].book = { bidBook1: 98, bszBook1: 0, askBook1: 102, aszBook1: 20 };
  let q = (await f.quotes(['BMA'])).result.instruments.BMA;
  assert.deepEqual(q.bid, { price: 99, size: 500 }); assert.deepEqual(q.ask, { price: 101, size: 400 });
  assert.equal(q.depth[1].bid, undefined); assert.deepEqual(q.depth[1].ask, { price: 102, size: 20 });
  f.securities[0].md.seq = 9; q = (await f.quotes(['BMA'])).result.instruments.BMA; assert.match(q.issue, /secuencia/);
});
test('ratio quotes keep the market timestamp across small clock differences on the same Buenos Aires day', async () => {
  let now = Date.parse('2026-12-30T14:18:38.304Z');
  const Clock = class extends Date { static now() { return now; } };
  const f = fixture('4.24.9', Clock), { md } = f.securities[2];
  const update = async (offset, native = false) => {
    const time = new Clock(now + offset);
    Object.assign(md, { seq: md.seq + 1, lst: md.lst + 1,
      lstdStr: native ? 'invalid' : time.toISOString(), lstd: native ? time : undefined });
    return (await f.quotes(['AL30'])).result.instruments.AL30;
  };
  assert.equal((await update(-1000)).tradedAt, now - 1000);
  assert.equal((await update(696)).tradedAt, now + 696);
  assert.equal((await update(2000, true)).tradedAt, now + 2000);
  assert.equal((await update(2001)).tradedAt, undefined);
  now = Date.parse('2026-12-31T02:59:59.500Z');
  assert.equal((await update(500)).tradedAt, undefined, 'Never accept a trade in the next local session');
});

test('keeps the last trade time on a book update that repeats the same price without a timestamp', async () => {
  const f = fixture(), security = f.securities[0], expected = Date.parse('2026-01-01T13:00:00Z');
  const read = async () => (await f.quotes(['BMA'])).result.instruments.BMA;
  security.md.lstdStr = new Date(expected).toISOString();
  assert.equal((await read()).tradedAt, expected);

  security.md = { ...security.md, seq: 11, lstdStr: undefined, bid: 98 };
  const partial = await read();
  assert.equal(partial.last, 100);
  assert.deepEqual(partial.bid, { price: 98, size: 500 });
  assert.equal(partial.tradedAt, expected);

  Object.assign(security.md, { seq: 12, lstdStr: 'invalid', lstd: new Date(expected + 1000) });
  assert.equal((await read()).tradedAt, expected + 1000, 'A valid native date takes precedence over the remembered time');
  delete security.md.lstd;
  Object.assign(security.md, { seq: 13, lst: 101 });
  assert.equal((await read()).tradedAt, undefined, 'A new price cannot inherit the old time');
  Object.assign(security.md, { seq: 14, lst: 100 });
  assert.equal((await read()).tradedAt, undefined, 'Returning to a previous price cannot recover its time');

  Object.assign(security.md, { seq: 15, lstdStr: new Date(expected + 2000).toISOString() });
  assert.equal((await read()).tradedAt, expected + 2000);
  delete security.md.lstdStr;
  f.securities.shift();
  assert.match((await read()).issue, /catálogo/);
  f.securities.unshift(security);
  assert.equal((await read()).tradedAt, undefined, 'An instrument returning to the catalog needs its own time');

  Object.assign(security.md, { seq: 16, lstdStr: new Date(expected + 3000).toISOString() });
  assert.equal((await read()).tradedAt, expected + 3000);
  delete security.md.lstdStr;
  f.ms.dmaWebSocket.socket = {};
  assert.equal((await read()).tradedAt, undefined, 'A new market connection starts with no remembered time');
});
test('projects native best md plus Book1..4 as five levels with actual quantities', async () => {
  const f = fixture(), book = {};
  for (let i = 1; i <= 5; i++) Object.assign(book, { ['bidBook' + i]: 99 - i, ['bszBook' + i]: 100 * i, ['askBook' + i]: 101 + i, ['aszBook' + i]: 200 * i });
  f.securities[0].book = book;
  const q = (await f.quotes(['BMA'])).result.instruments.BMA;
  assert.equal(q.depth.length, 5); assert.deepEqual(q.depth[0], { bid: { price: 99, size: 500 }, ask: { price: 101, size: 400 } });
  assert.deepEqual(q.depth[4], { bid: { price: 95, size: 400 }, ask: { price: 105, size: 800 } });
  f.securities[0].md.bsz = 0;
  const incomplete = (await f.quotes(['BMA'])).result.instruments.BMA;
  assert.equal(incomplete.bid, undefined); assert.equal(incomplete.depth[0].bid, undefined); assert.equal(incomplete.depth[1].bid.price, 98);
});
test('projects daily reference prices and dates without substituting last or read time', async () => {
  const f = fixture(); Object.assign(f.securities[0].md, { refp: 98, refdStr: '2026-11-16' });
  let q = (await f.quotes(['BMA'])).result.instruments.BMA;
  assert.equal(q.reference, 98); assert.equal(q.referenceDate, '2026-11-16');
  Object.assign(f.securities[0].md, { refp: 0, refdStr: 'invalid' });
  q = (await f.quotes(['BMA'])).result.instruments.BMA; assert.equal(q.reference, undefined); assert.equal(q.referenceDate, undefined); assert.equal(q.last, 100);
  Object.assign(f.securities[0].md, { refp: 97, refdStr: undefined, refd: '2026-11-15T03:00:00.000Z' });
  q = (await f.quotes(['BMA'])).result.instruments.BMA; assert.equal(q.reference, 97); assert.equal(q.referenceDate, '2026-11-15');
});
test('projects catalog-verified ARS caucion TNA without fabricating monetary factors or settlement', async () => {
  const f = fixture();
  for (const days of [1, 7]) f.securities.push({ id: `bm_MERV_PESOS_${days}D`, symbolStr: `PESOS - ${days}D`, marketId: 'bm', currency: 'ARS', cfiCode: 'RPXXXX', settlementType: null,
    refData: { contractMultiplier: 1, roundLot: 1 }, md: { lst: days === 1 ? 18.8 : 20.5, seq: 10 } });
  f.securities.push({ ...f.securities.at(-1), id: 'bm_MERV_PESOS_8D', symbolStr: 'PESOS - 9D' });
  const c = await f.context(), search = (await f.request('ratioSearch', { contextId: c.contextId, query: 'PESOS' })).result;
  assert.equal(search.length, 2); assert.equal(search[0].settlement, 'TNA'); assert.equal(search[0].amountFactor, undefined); assert.equal(search[0].quantityStep, undefined);
  const quotes = (await f.quotes(search.map(s => s.id))).result.instruments; assert.equal(quotes.bm_MERV_PESOS_7D.last, 20.5); assert.equal(quotes.bm_MERV_PESOS_1D.last, 18.8);
});
test('cancels async quote projections when account changes and serializes reads', async () => {
  const f = fixture(), c = await f.context(); let release;
  f.ms.securityStore.getSecurity = () => new Promise(resolve => { release = resolve; });
  const pending = f.request('ratioQuotes', { contextId: c.contextId, ids: ['BMA'] });
  assert.match((await f.request('ratioQuotes', { contextId: c.contextId, ids: ['AL30'] })).error, /pendiente/);
  f.ms.profileStore.activeAccount = 'changed'; release(f.securities[0]); assert.match((await pending).error, /cuenta/);
});
test('bounds a stalled lookup and recovers after retirement without publishing its late result', async () => {
  const f = fixture(), c = await f.context(); let release;
  f.ms.securityStore.getSecurity = () => new Promise(resolve => { release = resolve; });
  const pending = f.request('ratioQuotes', { contextId: c.contextId, ids: ['BMA'] });
  f.expire(); assert.match((await pending).error, /demoró/);
  f.ms.securityStore.getSecurity = async () => f.securities[0];
  assert.equal((await f.quotes(['BMA'])).result.instruments.BMA.last, 100);
  release({ ...f.securities[0], md: { lst: 999 } });
  assert.equal((await f.quotes(['BMA'])).result.instruments.BMA.last, 100);
});

test('retires a hidden quote read so a visible round can finish before the old native promise', async () => {
  const f = fixture(), { contextId } = await f.context(), params = { contextId, ids: ['BMA'] };
  let release;
  f.ms.securityStore.getSecurity = () => new Promise(resolve => { release = resolve; });
  const pending = f.message({ kind: 'request', method: 'ratioQuotes', id: 'hidden', params });
  await f.message({ kind: 'retire', id: 'hidden' });
  f.ms.securityStore.getSecurity = async () => f.securities[0];
  const visible = await f.request('ratioQuotes', params);
  assert.equal(visible.result.instruments.BMA.last, 100);
  await pending;
  release({ ...f.securities[0], md: { lst: 999 } });
  assert.equal(f.replies.find(reply => reply.id === 'hidden'), undefined);
});

test('accepts the verified 4.24.5 catalog contract without inventing pre-open prices or weakening account checks', async () => {
  const f = fixture('4.24.5'), c = await f.context();
  assert.match(c.storageScope, /^[a-f0-9]{64}$/);
  const search = (await f.request('ratioSearch', { contextId: c.contextId, query: 'AL30' })).result;
  assert.deepEqual(search.map(s => [s.currency, s.amountFactor, s.quantityStep]), [['ARS', .01, 1], ['USD', .01, 1]]);
  f.securities[0].md = {};
  const empty = (await f.quotes(['BMA'])).result.instruments.BMA;
  assert.equal(empty.last, undefined); assert.equal(empty.bid, undefined); assert.equal(empty.ask, undefined); assert.equal(empty.tradedAt, undefined);
  Object.assign(f.securities[0].md, { lst: 110, seq: 11, bid: 109, bsz: 10, ask: 111, asz: 20 });
  const quoted = (await f.quotes(['BMA'])).result.instruments.BMA;
  assert.equal(quoted.last, 110); assert.deepEqual(quoted.bid, { price: 109, size: 10 });
  f.ms.profileStore.activeAccount = 'opaque-test-B';
  assert.match((await f.request('ratioQuotes', { contextId: c.contextId, ids: ['BMA'] })).error, /cuenta|conexión/);
});

test('reads closed daily bars by exact catalog ID without a dashboard, follows nextTime and reuses history', async () => {
  const day = 86400000, to = Date.UTC(2026, 10, 26), from = to - 10 * day;
  const f = fixture('4.24.4', class extends Date { static now() { return to + day + 9 * 3600000; } });
  const requested = [];
  f.ms.seriesStore = { async getDailySeries(id, start, end) {
    requested.push({ id, start, end });
    if (end < to / 1000) return { series: [{ date: new Date(to - 4 * day).toISOString(), close: 100 }] };
    return { nextTime: id === 'AL30' ? (to - 4 * day) / 1000 : new Date(to - 4 * day).toISOString(), series: [
      { date: new Date(to + day).toISOString(), close: 987 },
      { date: new Date(to + 3600000 * 12).toISOString(), close: 121 },
      { date: new Date(to - 2 * day).toISOString(), close: 119 },
      { date: new Date(to - 3 * day).toISOString(), close: null },
    ] };
  } };
  const params = { contextId: (await f.context()).contextId, ids: ['AL30', 'AL30D'], from, to };
  const answer = await f.request('ratioDailyHistory', params);
  assert.equal(answer.error, undefined);
  assert.deepEqual(Object.keys(answer.result), ['AL30', 'AL30D']);
  assert.deepEqual(answer.result.AL30.points, [{ day: to - 4 * day, value: 100 }, { day: to - 2 * day, value: 119 }, { day: to, value: 121 }]);
  assert.equal(requested.length, 4);
  assert.equal(requested[0].start, (from - 90 * day) / 1000);
  assert.equal(requested[0].end, (to + day) / 1000 - 1);
  assert.equal(requested[2].end, (to - 3 * day) / 1000 - 1);
  await f.request('ratioDailyHistory', { ...params, ids: ['AL30', 'BMA'] });
  assert.deepEqual(requested.slice(4).map(call => call.id), ['BMA', 'BMA']);
  assert.deepEqual((await f.request('ratioDailyHistory', { ...params, ids: ['AL30'] })).result, { AL30: answer.result.AL30 });
  assert.equal(requested.length, 6, 'The Monitor may request just the remaining instrument');
  for (const invalid of [{ to: to + day }, { from: to - 367 * day }, { from: from + 1 },
    { ids: [] }, { ids: ['AL30', 'AL30'] }, { ids: ['AL30', 'AL30D', 'BMA', 'SPY'] }]) {
    assert.ok((await f.request('ratioDailyHistory', { ...params, ...invalid })).error);
  }
  const unknown = (await f.request('ratioDailyHistory', { ...params, ids: ['AL30', 'missing'] })).result;
  assert.equal(unknown.missing.issue, 'Instrumento no disponible en el catálogo');
  assert.equal(requested.length, 6);
  await f.request('ratioDailyHistory', { ...params, older: true });
  assert.deepEqual(requested.slice(6), ['AL30', 'AL30D'].map(id => ({
    id, start: (from - 365 * day) / 1000, end: (from - 90 * day) / 1000 - 1,
  })));
  const exact = await f.request('ratioDailyHistory', { ...params, exact: true });
  assert.deepEqual(exact.result, answer.result);
  assert.equal(requested.length, 8, 'An exact read uses the covered dates of the Monitor cache');
});

test('an exact daily range combines cached closes with only the uncovered dates', async () => {
  const day = 86400000, last = Date.UTC(2026, 10, 26), first = last - 11 * day;
  let now = last + day + 9 * 3600000;
  const f = fixture('4.24.4', class extends Date { static now() { return now; } });
  const ranges = [];
  let price = 100;
  f.ms.seriesStore = { async getDailySeries(_id, from, to) {
    ranges.push([from * 1000, to * 1000 + 1000 - day]);
    if (price === undefined) return { series: [] };
    return { series: Array.from({ length: Math.ceil((to - from) * 1000 / day) }, (_, index) => ({
      date: new Date(from * 1000 + index * day).toISOString(), close: price + index,
    })) };
  } };
  const params = { contextId: (await f.context()).contextId, ids: ['AL30'], exact: true };
  const seed = await f.request('ratioDailyHistory', { ...params, from: first + 3 * day, to: last - 3 * day });
  assert.equal(seed.result.AL30.points.length, 6);
  const complete = await f.request('ratioDailyHistory', { ...params, from: first, to: last });
  assert.deepEqual(complete.result.AL30.points.map(point => point.day), Array.from({ length: 12 }, (_, index) => first + index * day));
  assert.deepEqual(ranges.slice(1), [[first, first + 2 * day], [last - 2 * day, last]]);
  await f.request('ratioDailyHistory', { ...params, from: first, to: last });
  assert.equal(ranges.length, 3, 'The cache covers the exact range with multiple consecutive intervals');
  price = 200;
  const refreshed = await f.request('ratioDailyHistory', { ...params, from: first + 2 * day, to: last - 2 * day, refresh: true });
  const reopened = await f.request('ratioDailyHistory', { ...params, from: first, to: last });
  assert.deepEqual(reopened.result.AL30.points.slice(2, -2), refreshed.result.AL30.points);
  assert.deepEqual(reopened.result.AL30.points.slice(0, 2), complete.result.AL30.points.slice(0, 2));
  assert.deepEqual(reopened.result.AL30.points.slice(-2), complete.result.AL30.points.slice(-2));
  assert.equal(ranges.length, 4, 'Reopening the range retains newer closes and reads nothing again');
  price = undefined;
  const cleared = { ...params, from: first + 5 * day, to: first + 6 * day };
  assert.deepEqual((await f.request('ratioDailyHistory', { ...cleared, refresh: true })).result.AL30.points, []);
  assert.deepEqual((await f.request('ratioDailyHistory', cleared)).result.AL30.points, []);
  assert.equal(ranges.length, 5, 'New empty coverage suppresses older closes without another request');
  now += 31000;
  assert.deepEqual((await f.request('ratioDailyHistory', cleared)).result.AL30.points, []);
  assert.equal(ranges.length, 6, 'An expired empty interval is reread without restoring obsolete closes');
});

test('overlapping exact reads retain the corrected close from the latest native page', async () => {
  const day = 86400000, last = Date.UTC(2026, 10, 26), middle = last - 5 * day, first = middle - 5 * day;
  const f = fixture('4.24.4', class extends Date { static now() { return last + day + 9 * 3600000; } });
  let entered, release;
  const waiting = new Promise(resolve => { entered = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  let price = 100, calls = 0;
  f.ms.seriesStore = { async getDailySeries(_id, _from, to) {
    calls++;
    if (to === (last + day) / 1000 - 1) {
      entered();
      await held;
      return { nextTime: new Date(middle).toISOString(), series: [{ date: new Date(last).toISOString(), close: 300 }] };
    }
    return { series: [{ date: new Date(middle).toISOString(), close: price }] };
  } };
  const request = { contextId: (await f.context()).contextId, ids: ['AL30'], exact: true, from: first, to: last };
  const wide = f.request('ratioDailyHistory', request);
  await waiting;
  const narrow = await f.request('ratioDailyHistory', { ...request, to: middle });
  assert.equal(narrow.result.AL30.points[0].value, 100);
  price = 200;
  release();
  const corrected = await wide;
  assert.equal(corrected.result.AL30.points[0].value, 200);
  const reopened = await f.request('ratioDailyHistory', request);
  assert.deepEqual(reopened.result.AL30.points, corrected.result.AL30.points);
  assert.equal(calls, 3);
});

test('reads the dated spot reference without treating the live price as a close', async () => {
  const day = 86400000, to = Date.UTC(2026, 11, 3);
  const f = fixture('4.24.4', class extends Date { static now() { return to + day + 9 * 3600000; } });
  const id = 'rx_DDF_DLR_SPOT';
  const spot = { id, marketId: 'rx', currency: 'ARS', refData: { factor: 1 },
    md: { refp: 1618, refdStr: '2026-12-03', lst: 1619, lstdStr: '2026-12-04T12:00:00Z' } };
  f.securities.push(spot);
  f.ms.seriesStore = { getDailySeries() { assert.fail('No daily request for the spot quote'); } };
  const context = (await f.request('ratioHistoryContext')).result;
  assert.deepEqual(Object.keys(context), ['contextId']);
  const request = { ...context, ids: [id], from: to, to };
  assert.deepEqual((await f.request('ratioDailyHistory', request)).result[id].points, [{ day: to, value: 1618 }]);
  spot.md.refdStr = '2026-12-04';
  assert.deepEqual((await f.request('ratioDailyHistory', request)).result[id].points, []);
  delete spot.md.refdStr;
  assert.deepEqual((await f.request('ratioDailyHistory', request)).result[id].points, []);
});

test('rejects a daily result across account changes and reloads after reconnecting', async () => {
  const day = 86400000, to = Date.UTC(2026, 10, 26), from = to - 7 * day;
  const f = fixture('4.24.4', class extends Date { static now() { return to + 2 * day; } });
  const calls = [];
  let switched = false, fail = true;
  f.ms.seriesStore = { async getDailySeries(id) {
    calls.push(id);
    if (id === 'AL30' && !switched) {
      switched = true;
      f.ms.profileStore.activeAccount = 'other';
    }
    if (id === 'AL30D' && fail) throw { response: { status: 401 } };
    return { series: [{ date: new Date(to).toISOString(), close: 42 }] };
  } };
  const params = { contextId: (await f.context()).contextId, ids: ['AL30', 'AL30D'], from, to };
  assert.match((await f.request('ratioDailyHistory', params)).error, /Cambió la cuenta/);
  assert.match((await f.request('ratioDailyHistory', params)).error, /Cambió la cuenta/);
  assert.deepEqual(calls, ['AL30'], 'A stale account context cannot resolve market data');
  params.contextId = (await f.context()).contextId;
  assert.equal((await f.request('ratioDailyHistory', params)).result.AL30D.issue, 'Histórico diario no disponible (HTTP 401)');
  assert.deepEqual(calls, ['AL30', 'AL30', 'AL30D'], 'The second leg is suppressed when the context changes');
  fail = false;
  f.ms.dmaWebSocket = { addSubscription() {} };
  params.contextId = (await f.context()).contextId;
  assert.equal((await f.request('ratioDailyHistory', params)).result.AL30D.points[0].value, 42);
  assert.deepEqual(calls, ['AL30', 'AL30', 'AL30D', 'AL30', 'AL30D'], 'A new connection does not reuse a cached authentication error');
});

test('pauses daily pagination while hidden and does not cache the interrupted window', async () => {
  const day = 86400000, to = Date.UTC(2026, 10, 26), from = to - 7 * day;
  const f = fixture('4.24.4', class extends Date { static now() { return to + 2 * day; } });
  let calls = 0, resume;
  const held = new Promise(resolve => { resume = resolve; });
  f.ms.seriesStore = { async getDailySeries(id, start, end) {
    if (++calls <= 2) await held;
    if (end < to / 1000) return { series: [{ date: new Date(to - day).toISOString(), close: 40 }] };
    return { nextTime: (to - day) / 1000, series: [{ date: new Date(to).toISOString(), close: 42 }] };
  } };
  const params = { contextId: (await f.context()).contextId, ids: ['AL30', 'AL30D'], from, to };
  const request = f.request('ratioDailyHistory', params);
  assert.equal(calls, 2);
  f.document.hidden = true;
  resume();
  assert.match((await request).result.AL30.issue, /pausada/);
  assert.equal(calls, 2);
  f.document.hidden = false;
  const recovered = await f.request('ratioDailyHistory', params);
  assert.deepEqual(recovered.result.AL30D.points.map(point => point.value), [40, 42]);
  assert.equal(calls, 6);
});

test('daily pagination continues for a shared active request and stops after the last request retires', async () => {
  const day = 86400000, to = Date.UTC(2026, 10, 26), from = to - 7 * day;
  const f = fixture('4.24.4', class extends Date { static now() { return to + 2 * day; } });
  let calls = 0, resume, held;
  const hold = () => { held = new Promise(resolve => { resume = resolve; }); };
  f.ms.seriesStore = { async getDailySeries(id, start, end) {
    calls++;
    if (end < to / 1000) return { series: [{ date: new Date(to - day).toISOString(), close: 40 }] };
    await held;
    return { nextTime: (to - day) / 1000, series: [{ date: new Date(to).toISOString(), close: 42 }] };
  } };
  const params = { contextId: (await f.context()).contextId, ids: ['AL30', 'AL30D'], from, to };
  const read = id => f.message({ id, kind: 'request', method: 'ratioDailyHistory', params });
  const retire = id => f.message({ id, kind: 'retire' });
  hold();
  const first = read('first'), second = read('second');
  assert.equal(calls, 2);
  await retire('first');
  resume();
  await Promise.all([first, second]);
  assert.equal(calls, 4);
  assert.equal(f.replies.find(reply => reply.id === 'first'), undefined);
  assert.equal(f.replies.find(reply => reply.id === 'second').result.AL30.points.length, 2);
  hold();
  params.refresh = true;
  const closed = read('closed');
  assert.equal(calls, 6);
  await retire('closed');
  resume();
  await closed;
  assert.equal(calls, 6);
  assert.equal(f.replies.find(reply => reply.id === 'closed'), undefined);
  params.refresh = false;
  assert.equal((await f.request('ratioDailyHistory', params)).result.AL30.points.length, 2);
  assert.equal(calls, 10);
});

test('bond curve scopes the subscribed book to one unambiguous matching currency and 24 h', async () => {
  const f = fixture();
  const base = { symbolStr: 'BA37D', marketId: 'bm', cfiCode: 'DBXXXX', currency: 'ARS', settlementType: '2',
    refData: { factor: .01 }, md: { seq: 1, lst: 110000, refp: 100000, lstdStr: '2026-10-01T15:00:00Z' } };
  const cash = { ...base, id: 'BA37D-24h' };
  const cable = { ...base, id: 'BA7DC', symbolStr: 'BA7DC', currency: 'USD', md: { lst: 76, seq: 1 } };
  f.securities.push(cash, cable, { ...cash, id: 'BA37D-CI', settlementType: '1' }, { ...cash, id: 'BA37D-USD', currency: 'USD' },
    { ...cash, id: 'other-exchange', marketId: 'rx' }, { ...cash, id: 'product', isProduct: true });
  f.securities.push({ ...cable, id: 'DEMOC-24h', symbolStr: 'DEMOC' });
  const selections = { species: [{ ticker: 'BA37D', currency: 'ARS' }, { ticker: 'BA7DD', currency: 'USD' },
    { ticker: 'BA7DC', currency: 'EXT', legacyCable: true }, { ticker: 'DEMOC', currency: 'USD' }, { ticker: 'DEMOC', currency: 'EXT' }] };
  const { result } = await f.request('bondCurveMarket', selections);
  assert.equal(result.quotes['BA37D/ARS'].value, 110000);
  assert.equal(result.quotes['BA37D/ARS'].reference, 100000);
  assert.equal(result.quotes['BA37D/ARS'].factor, .01);
  assert.equal(result.quotes['BA7DC/EXT'].value, 76);
  assert.equal(result.quotes['BA7DC/EXT'].reference, undefined);
  assert.match(result.quotes['BA7DD/USD'].issue, /catálogo/);
  assert.match(result.quotes['DEMOC/USD'].issue, /plaza/i);
  assert.match(result.quotes['DEMOC/EXT'].issue, /plaza/i);
  assert.deepEqual(structuredClone(f.subscriptions), [['md', ['md.BA37D-24h', 'md.BA7DC']]]);
  assert.equal((await f.request('bondCurveMarket', selections)).result.quotes['BA37D/ARS'].value, 110000);
  assert.equal(f.subscriptions.length, 1);
  f.securities.push({ ...cash, id: 'BA37D-duplicate' }, { ...cable, id: 'BA7DC-duplicate', currency: 'EXT' });
  const ambiguous = (await f.request('bondCurveMarket', selections)).result.quotes;
  assert.match(ambiguous['BA37D/ARS'].issue, /ambigua/);
  assert.equal(ambiguous['BA37D/ARS'].catalogConflict, true);
  assert.match(ambiguous['BA7DC/EXT'].issue, /ambigua/);
  f.ms.webSocketConnectionStatus = false;
  assert.deepEqual((await f.request('bondCurveMarket', selections)).result, { connected: false, quotes: {} });
  f.document.hidden = true;
  assert.match((await f.request('bondCurveMarket', selections)).error, /pausada/);
});

test('bond curve distinguishes Matriz MEP and cable relations and verifies the reference pair', async () => {
  const f = fixture();
  const base = { marketId: 'bm', cfiCode: 'DBXXXX', currency: 'ARS', settlementType: '2',
    refData: { factor: .01 }, md: { seq: 1, lst: 60, lstdStr: '2026-10-01T15:00:00Z' } };
  f.securities.splice(2, 2);
  const peso = { ...base, id: 'AL30-24h', symbolStr: 'AL30', securityMepId: 'AL30D-24h', securityCableId: 'AL30C-24h' };
  f.securities.push(peso, { ...base, id: 'AL30D-24h', symbolStr: 'AL30D', currency: 'USD' },
    { ...base, id: 'AL30C-24h', symbolStr: 'AL30C', currency: 'USD' });
  const species = [
    { ticker: 'AL30', currency: 'ARS' }, { ticker: 'AL30D', currency: 'USD' }, { ticker: 'AL30C', currency: 'EXT' },
    { ticker: 'AL30D', currency: 'EXT' }, { ticker: 'AL30C', currency: 'USD' },
  ];
  const { result } = await f.request('bondCurveMarket', { species, reference: { ars: 'AL30', usd: 'AL30D' } });
  assert.equal(result.referenceIssue, undefined);
  assert.equal(result.quotes['AL30D/USD'].value, 60);
  assert.equal(result.quotes['AL30D/USD'].instrumentId, 'AL30D-24h');
  assert.equal(result.quotes['AL30C/EXT'].value, 60);
  assert.match(result.quotes['AL30D/EXT'].issue, /catálogo/);
  assert.match(result.quotes['AL30C/USD'].issue, /catálogo/);
  const wrong = await f.request('bondCurveMarket', { species, reference: { ars: 'AL30', usd: 'AL30C' } });
  assert.match(wrong.result.referenceIssue, /especies únicas/);
  assert.equal(wrong.result.referencePending, false);
  assert.equal(wrong.result.quotes['AL30C/USD'].catalogConflict, true);
  const requestMep = () => f.request('bondCurveMarket', { species, reference: { ars: 'AL30', usd: 'AL30D' } });
  const mepIndex = f.securities.findIndex(security => security.symbolStr === 'AL30D');
  const [mep] = f.securities.splice(mepIndex, 1);
  const missing = (await requestMep()).result;
  assert.equal(missing.referencePending, true);
  assert.equal(missing.quotes['AL30D/USD'].catalogConflict, false);
  f.securities.push(mep, { ...mep, id: 'duplicate-AL30D-24h' });
  assert.equal((await requestMep()).result.referencePending, false);
  f.securities.splice(-2, 2, { ...mep, id: 'AL30D-relisted', md: {} });
  peso.securityMepId = 'AL30D-relisted';
  const relisted = (await requestMep()).result;
  assert.equal(relisted.referenceIssue, undefined);
  assert.equal(relisted.quotes['AL30D/USD'].value, undefined);
  assert.equal(relisted.quotes['AL30D/USD'].instrumentId, 'AL30D-relisted');
  f.securities.push({ ...base, id: 'BA37D-24h', symbolStr: 'BA37D', description: 'BONO A USD 2037' },
    { ...base, id: 'BA7DD-24h', symbolStr: 'BA7DD', currency: 'USD', description: 'BONO A USD 2037' });
  const province = await f.request('bondCurveMarket', {
    species: [{ ticker: 'BA37D', currency: 'ARS' }, { ticker: 'BA7DD', currency: 'USD' }],
    reference: { ars: 'BA37D', usd: 'BA7DD' },
  });
  assert.equal(province.result.referenceIssue, undefined);
});

test('capitalizables project only unambiguous ARS debt at T+1 and strictly parse maturity and units', async () => {
  const f = fixture();
  const s = { id: 'S29E7-2', symbolStr: 'S29E7', currency: 'ARS', cfiCode: 'DYXTXR', marketId: 'bm', settlementType: '2',
    refData: { factor: .01, maturityDateStr: '20270129' }, md: { lst: 100, lstdStr: '2026-11-30T19:02:00Z', seq: 1 } };
  f.securities.push(s, { ...s, id: 'S29E7-1', settlementType: '1' }, { ...s, id: 'FX', currency: 'USD' },
    { ...s, id: 'CER', symbolStr: 'X29E7', description: 'LETRA AJUSTADA POR CER' },
    { ...s, id: 'REJECT', symbolStr: 'T30A7', description: 'BONO TAMAR' },
    { ...s, id: 'BAD', symbolStr: 'T15E7', refData: { factor: -1, maturityDateStr: '20270229' } });
  const { result } = await f.request('curveMarket', { tickers: ['S29E7', 'X29E7'] });
  assert.deepEqual(result.catalog, [{ ticker: 'S29E7', id: s.id, priceFactor: .01, maturity: '2027-01-29' },
    { ticker: 'T15E7', id: 'BAD', priceFactor: undefined, maturity: undefined }]);
  assert.equal(result.quotes.S29E7.value, 100);
  assert.equal(result.quotes.S29E7.at, Date.parse(s.md.lstdStr));
  assert.deepEqual(structuredClone(f.subscriptions), [['md', ['md.S29E7-2']]]);
  assert.equal((await f.quotes([s.id])).result.instruments[s.id].tradedAt, Date.parse(s.md.lstdStr));
  s.md.seq++;
  delete s.md.lstdStr;
  assert.equal((await f.request('curveMarket', { tickers: ['S29E7'] })).result.quotes.S29E7.at, undefined,
    'The capitalizables curve only uses the native date from its own snapshot');
  f.securities.push({ ...s, id: 'duplicate' });
  assert.equal((await f.request('curveMarket', { tickers: ['S29E7'] })).result.catalog.some(x => x.ticker === 'S29E7'), false);
});

test('capitalizables read exactly one daily close for the T+1 security and omit empty bars and stale contexts', async () => {
  const day = Date.parse('2026-11-30');
  const clock = class extends Date { static now() { return day + 86400000 + 12 * 3600000; } };
  const f = fixture('4.24.5', clock);
  const securities = ['T15E7', 'S29E7', 'S16F7'].map(ticker => ({ id: ticker + '-2', symbolStr: ticker, currency: 'ARS',
    cfiCode: 'DBXXXX', marketId: 'bm', settlementType: '2', refData: { factor: .01 } }));
  f.securities.push(...securities, { ...securities[0], id: 'CI', settlementType: '1' });
  const calls = [];
  f.ms.seriesStore = { getDailySeries: async (id, from, to) => {
    calls.push([id, from, to]);
    return { series: [{ date: '2026-11-27T00:00:00Z', close: 96, volume: 5 },
      { date: '2026-11-30T00:00:00Z', close: 101, volume: id === 'T15E7-2' ? 5 : 0 }] };
  } };
  const tickers = ['T15E7', 'S29E7', 'S16F7'];
  const { contextId, catalog } = (await f.request('curveMarket', { tickers: [] })).result;
  const instruments = catalog.filter(item => tickers.includes(item.ticker));
  const request = () => f.request('curveHistory', { from: day, to: day, contextId, instruments });
  const { result } = await request();
  assert.deepEqual(result.T15E7, { points: [{ day, value: 101 }] });
  assert.deepEqual(result.S29E7, { points: [] });
  assert.deepEqual(calls, securities.map(s => [s.id, day / 1000, day / 1000 + 86399]));
  assert.deepEqual(f.subscriptions, []);
  await request();
  assert.equal(calls.length, 3, 'reuses the exact historical request');
  const from = Date.parse('2026-11-17');
  const range = await f.request('curveHistory', { from, to: day, contextId, instruments });
  assert.deepEqual(range.result.T15E7.points, [{ day: Date.parse('2026-11-27'), value: 96 }, { day, value: 101 }]);
  assert.deepEqual(range.result.S29E7.points, [{ day: Date.parse('2026-11-27'), value: 96 }]);
  assert.deepEqual(calls.slice(3), securities.map(s => [s.id, from / 1000, day / 1000 + 86399]));
  const longerFrom = Date.parse('2026-11-10');
  const longer = await f.request('curveHistory', { from: longerFrom, to: day, contextId, instruments });
  assert.deepEqual(longer.result.T15E7.points, range.result.T15E7.points);
  assert.deepEqual(calls.slice(6), securities.map(s => [s.id, longerFrom / 1000, day / 1000 + 86399]));
  assert.match((await f.request('curveHistory', { from: day + 86400000, to: day, contextId, instruments })).error, /Período histórico inválido/);
  assert.equal(calls.length, 9, 'rejects an inverted period without hitting the series store');
  securities[0].id = 'relisted';
  assert.match((await request()).error, /Cambió el catálogo/);
  assert.equal(calls.length, 9, 'a relisted ticker cannot fetch under an old identity');
  f.ms.profileStore.activeAccount = 'changed';
  assert.match((await request()).error, /Cambió/);
});

test('CER comparison reads traded closes for validated ARS T+1 securities only', async () => {
  const day = Date.parse('2026-12-18');
  const clock = class extends Date { static now() { return day + 3 * 86400000 + 12 * 3600000; } };
  const f = fixture('4.24.5', clock);
  const ars = { id: 'TZX27-24h', symbolStr: 'TZX27', currency: 'ARS', cfiCode: 'DBXXXX', marketId: 'bm',
    settlementType: '2', refData: { factor: .01 } };
  const market = () => f.request('bondCurveMarket', { species: [{ ticker: 'TZX27', currency: 'ARS' }], includeCerCatalog: true });
  const initial = (await market()).result;
  assert.deepEqual(initial.cerCatalog, []);
  f.securities.push(ars, { ...ars, id: 'CI', settlementType: '1' }, { ...ars, id: 'USD', currency: 'USD' },
    { ...ars, id: 'T15E7-24h', symbolStr: 'T15E7' });
  const calls = [];
  f.ms.seriesStore = { getDailySeries: async (id, from, to) => {
    calls.push([id, from, to]);
    return { series: [{ date: '2026-12-17', close: 425, volume: 0 }, { date: '2026-12-18', close: 426.95, volume: 5 }] };
  } };
  const { contextId, cerCatalog } = (await market()).result;
  assert.equal(contextId, initial.contextId);
  assert.deepEqual(cerCatalog, [{ ticker: 'TZX27', id: ars.id, priceFactor: .01, maturity: undefined }]);
  const range = { contextId, from: day - 86400000, to: day, tickers: ['TZX27'] };
  assert.deepEqual((await f.request('cerCurveHistory', range)).result, { TZX27: { factor: .01, points: [{ day, value: 426.95 }] } });
  assert.deepEqual(calls, [[ars.id, (day - 86400000) / 1000, day / 1000 + 86399]]);
  await f.request('cerCurveHistory', range);
  assert.equal(calls.length, 1);
  assert.match((await f.request('cerCurveHistory', { ...range, tickers: ['T15E7'] })).error, /Selección histórica CER/);
  f.securities.push({ ...ars, id: 'ambiguous' });
  assert.deepEqual((await market()).result.cerCatalog, []);
  assert.deepEqual((await f.request('cerCurveHistory', range)).result, {});
  assert.match((await f.request('cerCurveHistory', { ...range, contextId: 'stale' })).error, /pausó/);
});
