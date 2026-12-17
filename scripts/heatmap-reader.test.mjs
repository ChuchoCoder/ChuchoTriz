import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const source = readFileSync(new URL('../public/heatmap-reader.js', import.meta.url), 'utf8');
const origin = 'https://fixture.xoms.com.ar';
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(Date.now());
function setup(securities, path = '/byma/bonos', clock = {}) {
  let listener, reply;
  const window = { mainStore: { webSocketConnectionStatus: true, securityStore: { securities }, dmaWebSocket: { socket: {} } },
    addEventListener: (_, fn) => { listener = fn; }, postMessage: m => { reply = m; } };
  const location = { origin, pathname: path };
  runInNewContext(source, { window, document: { currentScript: { dataset: { channel: 'map' } } }, location, setTimeout, ...clock });
  return { store: window.mainStore, location, async read(venue = 'ARS', extra = {}) {
    await listener({ source: window, origin, data: { channel: 'map', kind: 'request', method: 'heatmap', id: 'read', params: { path: location.pathname, venue, ...extra } } });
    assert.equal(reply.error, undefined); return reply.result;
  } };
}
function bond(term = '24hs') {
  return { id: 'bm_MERV_AL30_' + term, symbolStr: term === 'CI' ? 'AL30 (CI)' : 'AL30', cfiCode: 'DBXXXX', marketId: 'bm',
    marketSegmentId: 'bm_MERV', currency: 'ARS', settlementType: term === 'CI' ? '1' : '2',
    md: { voe: 4000, von: 1e9, seq: 10, lstdStr: new Date(Date.now() - 1).toISOString() }, varChgLastPriceProp: 'lst', change: 1.8 };
}
test('accepts corrections with a new sequence, rejects delayed ticks and resets the watermark on reconnect', async () => {
  const s = bond(), f = setup([s]), amount = async () => (await f.read()).rows[0].legs[0].amount;
  assert.equal(await amount(), 4000); assert.equal((await f.read('ARS', { hasRows: true })).rows, undefined);
  s.md.seq = 9; s.md.voe = 3; assert.equal(await amount(), undefined);
  s.md.seq = 11; assert.equal(await amount(), 3);
  f.store.dmaWebSocket.socket = {}; s.md.seq = 1; assert.equal(await amount(), 3);
});
test('requires dated market data, rejects a previous trade even if a current closing price exists', async () => {
  const s = bond(), f = setup([s]), leg = async () => (await f.read()).rows[0].legs[0];
  s.securityState = { closingDateTimeStr: today, closingPrice: 312.5 };
  s.md.lstdStr = '2020-01-02T17:00:00Z'; assert.equal((await leg()).amount, undefined);
  s.md.lstdStr = ''; s.varChgLastPriceProp = 'cls'; assert.equal((await leg()).amount, 4000);
  s.securityState.closingDateTimeStr = '2020-01-02'; assert.equal((await leg()).amount, undefined);
  delete s.md.voe; assert.equal((await leg()).amount, undefined);
});
test('keeps the sequence watermark when switching between ARS and MEP', async () => {
  const ars = bond();
  const mep = { ...bond(), id: 'bm_MERV_AL30D_24hs', symbolStr: 'AL30D', currency: 'USD' };
  ars.securityMepId = mep.id;
  const f = setup([ars, mep]);
  assert.equal((await f.read()).rows[0].legs[0].amount, 4000);
  assert.equal((await f.read('MEP')).rows[0].name, 'AL30D');
  ars.md.seq--; ars.md.voe = 9000;
  const { rows } = await f.read('ARS', { hasRows: true });
  assert.equal(rows[0].name, 'AL30');
  assert.equal(rows[0].legs[0].amount, undefined);
});
test('keeps the watermark across categories and a catalogue replacement on the same connection', async () => {
  const ars = bond();
  const f = setup([ars]);
  assert.equal((await f.read()).rows[0].legs[0].amount, 4000);
  f.location.pathname = '/byma/lider';
  assert.equal((await f.read()).rows.length, 0);
  f.store.securityStore.securities = [{ ...ars, md: { ...ars.md, seq: 9, voe: 9000 } }];
  f.location.pathname = '/byma/bonos';
  assert.equal((await f.read()).rows[0].legs[0].amount, undefined);
});
test('ordinary polls pick up replaced entries in the same catalogue array', async () => {
  const initial = bond();
  const added = { ...bond(), id: 'bm_MERV_GD30_24hs', symbolStr: 'GD30' };
  const catalog = [initial, { ...added, cfiCode: 'ESXXXX' }];
  const f = setup(catalog);
  assert.equal((await f.read()).rows[0].legs[0].amount, 4000);
  catalog[0] = { ...initial, md: { ...initial.md, seq: 11, voe: 99 } };
  catalog[1] = added;
  const { rows } = await f.read('ARS', { hasRows: true });
  assert.equal(rows[0].legs[0].amount, 99);
  assert.equal(rows[1].name, 'GD30');
  catalog[0] = initial;
  assert.equal((await f.read('ARS', { hasRows: true })).rows[0].legs[0].amount, undefined);
});
test('ordinary polls reclassify series when native currency or venue links change', async () => {
  const ars = bond();
  const usd = { ...bond(), id: 'bm_MERV_AL30D_24hs', symbolStr: 'AL30D', currency: 'USD' };
  const f = setup([ars, usd]);
  assert.equal((await f.read('UNKNOWN')).venue, 'UNKNOWN');
  ars.securityMepId = usd.id;
  assert.equal((await f.read('MEP')).rows[0].legs[0].amount, 4000);
  usd.currency = 'EXT';
  delete ars.securityMepId;
  const snapshot = await f.read('MEP', { hasRows: true });
  assert.equal(snapshot.venues.join(), 'ARS,EXT');
  assert.equal(snapshot.rows[0].name, 'AL30');
});
test('accepts a current trade that arrives during a yield and retries a future timestamp when it becomes valid', async () => {
  let now = Date.parse('2026-12-08T15:00:00Z');
  class Clock extends Date { static now() { return now; } }
  const series = Array.from({ length: 251 }, (_, i) => ({ ...bond(), id: 'bm_MERV_T' + i + '_24hs', symbolStr: 'T' + i,
    md: { seq: 10, voe: 40, lstdStr: new Date(now).toISOString() } }));
  const last = series.at(-1);
  const f = setup(series, '/byma/bonos', {
    Date: Clock,
    setTimeout: resolve => {
      if (last.md.seq === 10) {
        now += 10;
        last.md = { seq: 11, voe: 99, lstdStr: new Date(now).toISOString() };
      }
      return setImmediate(resolve);
    },
  });
  const snapshot = await f.read();
  assert.equal(snapshot.rows.at(-1).legs[0].amount, 99);
  assert.equal(snapshot.at, now);
  last.md = { seq: 12, voe: 100, lstdStr: new Date(now + 10).toISOString() };
  assert.equal((await f.read()).rows.at(-1).legs[0].amount, undefined);
  now += 10;
  assert.equal((await f.read('ARS', { hasRows: true })).rows.at(-1).legs[0].amount, 100);
});
test('a previous-wheel quote cannot raise the watermark on the same socket', async () => {
  let now = Date.parse('2026-12-08T15:00:00Z');
  class Clock extends Date { static now() { return now; } }
  const ars = bond();
  ars.md = { seq: 999, voe: 4000, lstdStr: new Date(now).toISOString() };
  const f = setup([ars], '/byma/bonos', { Date: Clock });
  const amount = async () => (await f.read()).rows[0].legs[0].amount;
  assert.equal(await amount(), 4000);
  const old = ars.md;
  now += 24 * 3600 * 1000;
  assert.equal(await amount(), undefined);
  const tick = { seq: 1, voe: 150, lstdStr: new Date(now).toISOString() };
  ars.md = tick; assert.equal(await amount(), 150);
  ars.md = old; assert.equal(await amount(), undefined);
  ars.md = { ...tick, seq: 2, voe: 200 }; assert.equal(await amount(), 200);
});
test('rechecks same-sequence mutations and native alias identity on an unchanged catalogue', async () => {
  const [ci, normal] = [bond('CI'), bond()];
  const f = setup([ci, normal]);
  assert.equal((await f.read()).rows[0].legs[0].amount, 4000);
  ci.md.voe = 5250;
  assert.equal((await f.read('ARS', { hasRows: true })).rows[0].legs[0].amount, 5250);
  assert.equal((await f.read('ARS', { hasRows: true })).rows, undefined);
  ci.md = normal.md;
  assert.equal((await f.read('ARS', { hasRows: true })).rows[0].ambiguous, true);
});
test('excludes a shared MD object across settlement records and unresolved USD places', async () => {
  const ci = bond('CI'), normal = bond(); ci.md = normal.md;
  const usd = { ...bond(), id: 'bm_MERV_AL30D_24hs', symbolStr: 'AL30D', currency: 'USD' };
  const f = setup([ci, normal, usd]); assert.equal((await f.read()).rows[0].ambiguous, true);
  assert.equal((await f.read('UNKNOWN')).rows[0].legs[0].amount, undefined);
});
test('uses reverse native peso links and leaves contradictory plaza links unresolved', async () => {
  const ars = bond();
  const mep = { ...bond(), id: 'bm_MERV_AL30D_24hs', symbolStr: 'AL30D', currency: 'USD', securityMepId: ars.id };
  const cable = { ...bond(), id: 'bm_MERV_AL30C_24hs', symbolStr: 'AL30C', currency: 'USD', securityCableId: ars.id };
  const conflicting = { ...bond(), id: 'bm_MERV_A_24hs', symbolStr: 'A', currency: 'USD',
    securityMepId: ars.id, securityCableId: ars.id };
  const f = setup([ars, mep, cable, conflicting]);
  assert.equal((await f.read('MEP')).rows[0].name, 'AL30D');
  assert.equal((await f.read('EXT')).rows[0].name, 'AL30C');
  const { rows } = await f.read('UNKNOWN');
  assert.equal(rows[0].name, 'A');
  assert.equal(rows[0].legs[0].amount, undefined);
});
test('rejects a contradictory settlement suffix and a zero amount with reported trades', async () => {
  const wrong = bond('CI'); wrong.settlementType = '2';
  const contradictory = setup([wrong, bond()]); assert.equal((await contradictory.read()).rows[0].ambiguous, true);
  const s = bond(), f = setup([s]); s.md.voe = 0; assert.equal((await f.read()).rows[0].legs[0].amount, undefined);
  s.md.von = 0; assert.equal((await f.read()).rows[0].legs[0].amount, 0);
});
test('keeps a standalone contract without a canonical pair suffix', async () => {
  const option = { ...bond(), cfiCode: 'OCASPS', id: 'option-1', symbolStr: 'CALL' };
  const solo = setup([option], '/byma/opciones');
  const row = (await solo.read()).rows[0]; assert.equal(row.ambiguous, false); assert.equal(row.legs[0].amount, 4000);
  const alias = { ...option, id: 'option-alias', md: { ...option.md } };
  assert.equal((await setup([option, alias], '/byma/opciones').read()).rows[0].ambiguous, true);
});
test('separates futures contracts and excludes nominal-only amounts and index references', async () => {
  const future = { ...bond(), id: 'rx_DDF_DLR_DIC26', symbolStr: 'DLR/DIC26', cfiCode: 'FXXXSX', marketId: 'rx', marketSegmentId: 'rx_DDF', settlementType: null };
  delete future.md.voe;
  const f = setup([future, { ...future, id: 'spot', cfiCode: 'MRIXXX' }], '/a3_fyo/futuros_financieros');
  const { rows } = await f.read(); assert.equal(rows.length, 1); assert.equal(rows[0].legs[0].term, 'Contrato'); assert.equal(rows[0].legs[0].amount, undefined);
});

test('classifies the six GFORCE listings as ETF without reclassifying index members or other MERV identities', async () => {
  const fund = (ticker, term) => ({
    ...bond(term), id: 'bm_MERV_' + ticker + '_' + term, symbolStr: ticker + (term === 'CI' ? ' (CI)' : ''),
    currency: ticker === 'MERV' ? 'ARS' : 'USD', cfiCode: 'ESXXXX', indexes: [], description: 'ETF GFORCE MSCI MERVAL FCIA ETF CL.UNICA $',
  });
  const funds = ['MERV', 'MERVD', 'MERVC'].flatMap(ticker => ['24hs', 'CI'].map(term => fund(ticker, term)));
  const stock = { ...bond(), cfiCode: 'ESXXXX', id: 'bm_MERV_MERVX_24hs', symbolStr: 'MERVX', indexes: ['I.MERVAL'] };
  const general = { ...stock, id: 'bm_MERV_OTRA_24hs', symbolStr: 'OTRA', indexes: [] };
  const index = { ...stock, id: 'bm_MERV_MMSCI', symbolStr: 'MMSCI', isIndex: true };
  const repo = { ...bond(), id: 'bm_MERV_PESOS_7D', symbolStr: 'PESOS - 7D', cfiCode: 'RPXXXX', settlementType: null };
  const future = { ...bond(), id: 'rx_DDF_MERV_DIC26', symbolStr: 'MERV/DIC26', marketId: 'rx', marketSegmentId: 'rx_DDF', cfiCode: 'FXXXSX', settlementType: null };
  const rows = async (path, venue) => Array.from((await setup([...funds, stock, general, index, repo, future], path).read(venue)).rows);
  const names = a => a.map(s => s.name).sort();
  assert.deepEqual(names(await rows('/byma/lider')), ['MERVX']);
  assert.deepEqual(names(await rows('/byma/general')), ['OTRA']);
  const [ars] = await rows('/byma/etf', 'ARS');
  assert.equal(ars.name, 'MERV');
  assert.equal(ars.legs.length, 2);
  assert.equal(ars.legs.reduce((sum, leg) => sum + leg.amount, 0), 8000);
  const usd = await rows('/byma/etf', 'UNKNOWN');
  assert.deepEqual(names(usd), ['MERVC', 'MERVD']);
  assert.ok(usd.every(s => s.legs.every(l => l.amount === undefined)));
  assert.deepEqual(names(await rows('/byma/cauciones')), ['PESOS - 7D']);
  assert.deepEqual(names(await rows('/a3_fyo/futuros_financieros')), ['MERV/DIC26']);
});
