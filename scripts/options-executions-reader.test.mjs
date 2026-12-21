import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const source = readFileSync(new URL('../public/options-executions-reader.js', import.meta.url), 'utf8');
const origin = 'https://fixture.test';
const account = 'PRIVATE_ACCOUNT';
const call = { id: 'option-call', fixSymbol: 'GFGC1234', symbolStr: 'GFGC1234', cfiCode: 'OCASPS',
  currency: 'ARS', settlementType: '2', underlying: 'equity', refData: { strikePrice: 1234.5, maturityDateStr: '20261218' } };
const put = { ...call, id: 'option-put', fixSymbol: 'GFGV1234', symbolStr: 'GFGV1234', cfiCode: 'OPASPS' };
const event = { id: 1, orderId: 'PRIVATE_ORDER', account, eventSubtype: 'execution_report', execType: 'F', ordStatus: '1',
  side: '1', securityId: call.id, lastQty: '2', lastPx: '10.25', cumQty: 50,
  transactTime: '2026-11-06T13:00:00.000Z', username: 'PRIVATE_USER' };

function fixture(portfolio) {
  const replies = [], calls = [];
  let listener, uid = 0, id = 0;
  let now = Date.now();
  const rows = [
    event,
    { ...event, id: 2, ordStatus: '2', lastQty: 3, lastPx: 11, cumQty: 53 },
    { ...event, id: 3, securityId: put.id, side: '2', lastQty: 4, lastPx: 8 },
    { ...event, id: 4, ordStatus: '4' },
    { ...event, id: 5, eventSubtype: 'new_order' },
    { ...event, id: 6, account: 'OTHER_ACCOUNT' },
    { ...event, id: 7, securityId: 'equity' },
    { ...event, id: 8, lastQty: 'invalid' },
    { ...event, id: 9, securityId: 'unknown' },
    { ...event, id: 10, execType: 'G' },
    { ...event, id: 11, execType: 'H' },
    { ...event },
  ];
  const equity = { id: 'equity', symbolStr: 'GGAL', cfiCode: 'ESXXXX' };
  const mainStore = {
    profileStore: { activeAccount: account },
    orderEventStore: { getOrderEventsForAccountReport: async value => { calls.push(value); return rows; } },
    securityStore: { options: [call], underlyingsForMatrix: [equity],
      getSecurity: async id => {
        if (id === 'unknown') throw Error('PRIVATE_RESOLVER_ERROR');
        return [equity, put].find(security => security.id === id);
      } },
  };
  if (portfolio) mainStore.portfolioStore = portfolio;
  for (const field of ['orderStore', 'balanceStore', ...(portfolio ? [] : ['portfolioStore'])])
    Object.defineProperty(mainStore, field, { get() { throw Error('Unrelated account capability'); } });
  const window = { mainStore, addEventListener: (_, fn) => { listener = fn; }, postMessage: message => replies.push(message) };
  const document = { currentScript: { dataset: { channel: 'test' } }, body: { innerText: 'Versión: 4.24.4' } };
  runInNewContext(source, { window, document, location: { origin }, crypto: { randomUUID: () => `context-${++uid}` },
    Date: class extends Date { static now() { return now; } }, setTimeout, clearTimeout, performance });

  function message(data) { return listener({ origin, source: window, data: { channel: 'test', ...data } }); }
  async function request(method = 'executions', params) {
    const requestId = ++id;
    await message({ kind: 'request', id: requestId, method, params });
    return replies.find(reply => reply.id === requestId);
  }
  return { mainStore, document, calls, replies, message, request, rows, advance: milliseconds => { now += milliseconds; } };
}

test('projects distinct execution events for the active account without cumulative quantities or private fields', async () => {
  const f = fixture();
  assert.equal(f.calls.length, 0);
  const { result } = await f.request('executions', { account: 'OTHER_ACCOUNT' });
  assert.deepEqual(f.calls, [account]);
  assert.equal(result.rows.length, 3);
  assert.equal(result.unmatched, 2);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  assert.deepEqual(JSON.parse(JSON.stringify(result.rows.map(row => [row.kind, row.quantity, row.price]))), [
    ['call', 2, 10.25], ['call', 3, 11], ['put', -4, 8],
  ]);
  assert.deepEqual(JSON.parse(JSON.stringify(result.rows[0])), { securityId: call.id, symbol: 'GFGC1234', underlying: 'GGAL',
    expiration: '2026-12-18', kind: 'call', strike: 1234.5, currency: 'ARS', strikeCurrency: '',
    settlement: '2', timestamp: Date.parse(event.transactTime), quantity: 2, price: 10.25 });
});

test('reads only the supported report and rejects incomplete pagination and unauthorized calls', async () => {
  const f = fixture();
  assert.match((await f.request('otherMethod')).error, /Método no permitido/);
  assert.equal(f.calls.length, 0);
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => ({ orderEvents: f.rows, nextTime: 'more' });
  assert.match((await f.request()).error, /reporte incompleto/);
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => { throw { response: { status: 401 } }; };
  assert.match((await f.request()).error, /Volvé a iniciar sesión/);
});

test('intraday report projects each asset for the Argentina day, deduplicates, and keeps stale marks unavailable', async () => {
  const f = fixture();
  const tomorrowUTC = '2026-12-08T02:50:00.000Z';
  f.advance(Date.parse(tomorrowUTC) - Date.now());
  const equity = { id: 'equity', symbolStr: 'GGAL', marketId: 'bm', currency: 'ARS', settlementType: '1', cfiCode: 'ESXXXX',
    refData: { totalAmountFactor: .01, contractMultiplier: 1 },
    md: { lst: 120, lstdStr: '2026-12-08T02:20:00.000Z', bid: 119, bsz: 100 } };
  const option = { ...call, refData: { totalAmountFactor: 1, contractMultiplier: 1, roundLot: 100 },
    md: { lst: 14, lstdStr: '2026-12-07T02:59:59.000Z' } };
  f.mainStore.webSocketConnectionStatus = true;
  f.mainStore.securityStore.findSecurityFromId = id => [equity, option].find(row => row.id === id);
  const today = { ...event, transactTime: '2026-12-08T02:15:00.000Z' };
  const stock = { ...today, id: 'PRIVATE_STOCK_ID', securityId: 'equity', side: '2', lastQty: 45 };
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [
    event, { ...today, account: 'OTHER_ACCOUNT' }, stock, { ...stock }, today,
    { ...stock, id: 8, securityId: undefined }, { ...today, id: 9, execType: 'G' }, { ...stock, id: 11, account: '' },
  ];
  const { result } = await f.request('intradayExecutions');
  assert.equal(result.day, '2026-12-07');
  assert.equal(result.groups.length, 2);
  assert.equal(result.unmatched, 2);
  const [first, second] = result.groups;
  assert.equal(first.fills.length, 1);
  assert.equal(first.fills[0].quantity, -45);
  assert.equal(first.instrument.factor, .01);
  assert.equal(first.instrument.last, 120);
  assert.equal(first.instrument.bid, undefined);
  assert.equal(second.instrument.last, undefined);
  assert.equal(second.instrument.factor, 100);
  assert.match(second.issue, /ejecución corregida/);
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  f.advance(11 * 60000);
  assert.match((await f.request('verifyExecutionContext', { contextId: result.contextId, day: result.day })).error, /fecha de rueda/);
});

test('intraday keeps distinct trades with replaced order status and collapses repeated Matriz records', async () => {
  const f = fixture();
  const now = Date.parse('2026-12-07T20:00:00Z');
  f.advance(now - Date.now());
  f.mainStore.securityStore.findSecurityFromId = () => call;
  const partial = { ...event, id: 1, transactTime: '2026-12-07T15:00:00Z', lastQty: 2, cumQty: 2 };
  const replacement = { ...partial, id: 2, ordStatus: '5' };
  const distinct = { ...replacement, id: 3, lastQty: 3, cumQty: 5 };
  const otherOrder = { ...replacement, id: 4, orderId: 'OTHER_ORDER' };
  const replaceAcknowledgment = { ...replacement, id: 5, execType: '5' };
  for (const rows of [
    [partial, replacement, { ...replacement }, distinct, otherOrder, replaceAcknowledgment],
    [replaceAcknowledgment, otherOrder, distinct, replacement, partial],
  ]) {
    f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => rows;
    const { result } = await f.request('intradayExecutions');
    assert.equal(result.groups[0].issue, undefined);
    assert.deepEqual(Array.from(result.groups[0].fills, fill => fill.quantity).sort(), [2, 2, 3]);
    assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  }
});

test('intraday identifies incompatible replacement copies and the exact invalid execution fields', async () => {
  const f = fixture();
  const now = Date.parse('2026-12-07T20:00:00Z');
  f.advance(now - Date.now());
  f.mainStore.securityStore.findSecurityFromId = () => call;
  const fill = { ...event, id: 1, transactTime: '2026-12-07T15:00:00Z' };
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [
    fill,
    { ...fill, id: 2, ordStatus: '5', lastPx: 12 },
    { ...fill, id: 3, ordStatus: '4' },
    { ...fill, id: 4, transactTime: undefined, lastQty: 0 },
    { ...fill, id: 5, side: '0', lastPx: 0 },
    { ...fill, id: undefined },
  ];
  const { result } = await f.request('intradayExecutions');
  const { issue } = result.groups[0];
  assert.match(issue, /mismo acumulado.*precio/);
  assert.match(issue, /estado de orden 4/i);
  assert.match(issue, /falta la fecha de ejecución/i);
  assert.match(issue, /cantidad ejecutada inválida/i);
  assert.match(issue, /precio de ejecución inválido/i);
  assert.match(issue, /lado de ejecución inválido/i);
  assert.match(issue, /identificador de ejecución inválido o ausente/i);
});

test('intraday excludes cauciones by native class in both currencies before projection', async () => {
  const f = fixture();
  const now = Date.parse('2026-12-07T20:00:00Z');
  f.advance(now - Date.now());
  const pesos = { id: 'repo-ars', symbolStr: 'PESOS - 7D', marketId: 'bm', currency: 'ARS', cfiCode: 'RPXXXX' };
  const usd = { ...pesos, id: 'repo-usd', symbolStr: 'DOLAR - 1D', currency: 'USD' };
  const future = { ...usd, id: 'dollar-future', symbolStr: 'DLR/DIC26', marketId: 'rx', currency: 'ARS', cfiCode: 'FXXXSX' };
  f.mainStore.securityStore.findSecurityFromId = id => [pesos, future].find(item => item.id === id);
  f.mainStore.securityStore.getSecurity = async id => id === usd.id ? usd : undefined;
  const fill = { ...event, transactTime: '2026-12-07T15:00:00Z' };
  const repos = [
    { ...fill, securityId: pesos.id },
    { ...fill, id: 2, securityId: pesos.id, execType: 'G' },
    { ...fill, securityId: usd.id },
    { ...fill, id: 3, securityId: usd.id, lastPx: 0 },
  ];
  const futuresFill = { ...fill, securityId: future.id };
  for (const rows of [[...repos, futuresFill], [futuresFill, ...repos]]) {
    f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => rows;
    const { result } = await f.request('intradayExecutions');
    assert.equal(result.unmatched, 0);
    assert.equal(result.groups.length, 1);
    assert.equal(result.groups[0].instrument.id, future.id);
    assert.equal(result.groups[0].fills.length, 1);
    assert.equal(result.groups[0].issue, undefined);
  }
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => repos;
  const onlyRepos = (await f.request('intradayExecutions')).result;
  assert.equal(onlyRepos.groups.length, 0);
  assert.equal(onlyRepos.unmatched, 0);
});

test('intraday isolates a future execution from other lines in the same report', async () => {
  const f = fixture();
  const now = Date.parse('2026-12-07T20:00:00Z');
  f.advance(now - Date.now());
  f.mainStore.securityStore.findSecurityFromId = id => [call, put].find(item => item.id === id);
  const fill = { ...event, transactTime: new Date(now - 1000).toISOString() };
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [
    fill, { ...fill, id: 2, securityId: put.id, transactTime: new Date(now + 1000).toISOString() },
  ];
  const { result } = await f.request('intradayExecutions', { readAt: now });
  assert.equal(result.unmatched, 0);
  assert.equal(result.groups[0].fills.length, 1);
  assert.equal(result.groups[0].issue, undefined);
  assert.equal(result.groups[1].fills.length, 0);
  assert.match(result.groups[1].issue, /fecha de ejecución posterior a la lectura/i);
});

test('intraday flags replacement copies when the order or cumulative quantity cannot establish identity', async () => {
  const f = fixture();
  const now = Date.parse('2026-12-07T20:00:00Z');
  f.advance(now - Date.now());
  f.mainStore.securityStore.findSecurityFromId = () => call;
  const fill = { ...event, transactTime: new Date(now - 1000).toISOString() };
  for (const [field, why] of [['orderId', /identificador de orden/i], ['cumQty', /cantidad acumulada válida/i]]) {
    for (const missingStatus of ['1', '5']) {
      const partial = { ...fill, [field]: missingStatus === '1' ? undefined : fill[field] };
      const replacement = { ...fill, id: 2, ordStatus: '5', [field]: missingStatus === '5' ? undefined : fill[field] };
      f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [replacement, partial];
      const { result } = await f.request('intradayExecutions');
      assert.match(result.groups[0].issue, why);
    }
  }
  const otherOrder = { ...fill, id: 2, orderId: 'OTHER_ORDER', ordStatus: '5', cumQty: undefined };
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [otherOrder, fill];
  const distinct = (await f.request('intradayExecutions')).result.groups[0];
  assert.equal(distinct.issue, undefined);
  assert.equal(distinct.fills.length, 2);
});

test('intraday projects the native BYMA option underlying class and premium factor without extra lookups', async () => {
  const f = fixture();
  const now = '2026-12-07T14:50:00Z';
  f.advance(Date.parse(now) - Date.now());
  const equity = { id: 'equity', marketId: 'bm', cfiCode: 'ESXXXX', symbolStr: 'GGAL' };
  const note = { id: 'note', marketId: 'bm', cfiCode: 'DBXXXX', symbolStr: 'GD30' };
  const refData = { totalAmountFactor: 1, contractMultiplier: 1, roundLot: 100 };
  const verifiedCall = { ...call, marketId: 'bm', refData };
  const verifiedPut = { ...put, marketId: 'bm', underlying: note.id, refData };
  const other = { ...verifiedCall, id: 'unknown-underlying', underlying: 'different-id' };
  const ambiguous = { ...verifiedCall, id: 'ambiguous-underlying', underlying: 'duplicate' };
  const securities = f.mainStore.securityStore;
  securities.findSecurityFromId = id => [verifiedCall, verifiedPut, other, ambiguous, note, { id: equity.id }].find(item => item.id === id);
  securities.underlyingsForMatrix = [equity, note, { ...equity, id: 'duplicate' }, { ...note, id: 'duplicate' }];
  let lookups = 0;
  securities.getSecurity = async () => { lookups++; };
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [verifiedCall, verifiedPut, other, ambiguous].map((option, index) => ({
    ...event, id: index + 1, securityId: option.id, transactTime: '2026-12-07T14:00:00Z',
  }));
  const { result } = await f.request('intradayExecutions');
  assert.deepEqual(Array.from(result.groups, group => [group.instrument.underlyingCfi, group.instrument.factor]),
    [['ESXXXX', 100], ['DBXXXX', 100], [undefined, 100], [undefined, 100]]);
  assert.equal(lookups, 0);
});

test('intraday preserves native BYMA futures units and identifies groups with just a correction', async () => {
  const f = fixture();
  f.advance(Date.parse('2026-12-07T14:50:00Z') - Date.now());
  const future = { id: 'future', marketId: 'bm', symbolStr: 'FUT', currency: 'ARS', cfiCode: 'FXXXSX',
    refData: { totalAmountFactor: .5, contractMultiplier: 100 } };
  const corrected = { ...future, id: 'corrected', symbolStr: 'CORR' };
  f.mainStore.securityStore.findSecurityFromId = id => [future, corrected].find(item => item.id === id);
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [
    { ...event, securityId: future.id, transactTime: '2026-12-07T14:00:00Z' },
    { ...event, id: 2, execType: 'G', securityId: corrected.id, transactTime: '2026-12-07T14:01:00Z' },
  ];
  const { result } = await f.request('intradayExecutions');
  assert.equal(result.groups[0].instrument.factor, 50);
  assert.equal(result.groups[0].fills.length, 1);
  assert.equal(result.groups[1].instrument.label, 'CORR');
  assert.equal(result.groups[1].fills.length, 0);
  assert.match(result.groups[1].issue, /ejecución corregida/);
  assert.equal(result.unmatched, 0);
});

test('intraday reconciles CI and 24 h independently and blocks unassignable lines of the same security', async () => {
  const now = '2026-12-07T14:50:00.000Z';
  class NativeReport {}
  const positions = [
    { tradingSymbol: 'MERV - XMEV - BMA - CI', totalInitialSize: 50, totalCurrentSize: 52, totalFilledSize: 2, buyFilledSize: 2, sellFilledSize: 0 },
    { tradingSymbol: 'MERV - XMEV - BMA - 24hs', totalInitialSize: 0, totalCurrentSize: -2, totalFilledSize: -2, buyFilledSize: 0, sellFilledSize: 2 },
  ];
  const read = {
    async getDetailedPositionReport() {
      return Object.assign(this.detailedPositionReport, {
        lastCalculation: new Date(now),
        types: [{ type: 'STOCK', securitiesDetailed: [{
          instrumentInitialSize: 50, instrumentCurrentSize: 50, instrumentFilledSize: 0, detailedPositions: positions,
        }] }],
      });
    },
  };
  const f = fixture(Object.assign(Object.create(read), { detailedPositionReport: new NativeReport() }));
  f.advance(Date.parse(now) - Date.now());
  const base = { id: 'bma-ci', symbolStr: 'BMA CI', fixSymbol: 'MERV - XMEV - BMA - CI',
    marketId: 'bm', settlementType: '1', cfiCode: 'ESXXXX', currency: 'ARS',
    refData: { totalAmountFactor: 1, contractMultiplier: 1, isin: 'AR0000000001' },
    md: { lst: 900, lstdStr: '2026-12-07T14:00:00.000Z' } };
  const regular = { ...base, id: 'bma-24', symbolStr: 'BMA', fixSymbol: 'MERV - XMEV - BMA - 24hs', settlementType: '2',
    refData: { totalAmountFactor: 1, contractMultiplier: 1 } };
  const other = { ...base, id: 'other', fixSymbol: 'MERV - XMEV - XYZ - CI', refData: null,
    md: { lst: 900, lstdStr: '2026-12-07T14:45:00' } };
  f.mainStore.securityStore.findSecurityFromId = id => [base, regular, other].find(row => row.id === id);
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [
    { ...event, id: 1, securityId: base.id, transactTime: '2026-12-07T14:30:00Z' },
    { ...event, id: 2, securityId: regular.id, transactTime: '2026-12-07T14:40:00Z', side: '2' },
    { ...event, id: 3, securityId: other.id, transactTime: '2026-12-07T14:40:00Z' },
  ];
  const { result } = await f.request('intradayExecutions');
  assert.deepEqual(Array.from(result.groups.slice(0, 2), group => group.instrument.ticker), ['BMA', 'BMA']);
  assert.equal(result.groups[0].opening.quantity, 50);
  assert.equal(result.groups[0].opening.current, 52);
  assert.equal(result.groups[1].opening.quantity, 0);
  assert.equal(result.groups[1].opening.current, -2);
  assert.equal(result.groups[2].issue, undefined);
  assert.equal(result.groups[2].instrument.factor, undefined);
  assert(result.groups.every(group => group.instrument.last === undefined && group.families === undefined));

  [positions[0].tradingSymbol, positions[1].tradingSymbol] = [regular.fixSymbol, base.fixSymbol];
  const { result: mismatch } = await f.request('intradayExecutions');
  assert.equal(mismatch.groups[0].opening, undefined, 'An aggregate match cannot mask misallocated trades in CI');
  assert.equal(mismatch.groups[1].opening, undefined, 'An aggregate match cannot mask misallocated trades in 24 h');

  regular.fixSymbol = base.fixSymbol;
  const { result: duplicate } = await f.request('intradayExecutions');
  assert.match(duplicate.groups[0].issue, /no se pueden separar/);
  assert.match(duplicate.groups[1].issue, /no se pueden separar/);

  regular.fixSymbol = 'MERV - XMEV - BMAD - 24hs';
  regular.currency = 'USD';
  regular.refData.isin = base.refData.isin;
  const { result: currencies } = await f.request('intradayExecutions');
  assert.match(currencies.groups[0].issue, /no se pueden separar/);
  assert.match(currencies.groups[1].issue, /no se pueden separar/);
});

test('intraday honors catalog relations when both USD venues are labeled USD', async () => {
  const f = fixture();
  const now = '2026-12-07T14:50:00.000Z';
  f.advance(Date.parse(now) - Date.now());
  const cable = { id: 'cable', symbolStr: 'AL30C', currency: 'USD', marketId: 'bm', settlementType: '2',
    fixSymbol: 'MERV - XMEV - AL30C - 24hs', cfiCode: 'DBXXXX' };
  const dollars = { ...cable, id: 'local', symbolStr: 'GD30D', fixSymbol: 'MERV - XMEV - GD30D - 24hs' };
  f.mainStore.securityStore.securities = [
    { marketId: 'bm', cfiCode: 'DBXXXX', currency: 'ARS', fixSymbol: 'MERV - XMEV - AL30 - 24hs', securityCableId: cable.id },
    { marketId: 'bm', cfiCode: 'DBXXXX', currency: 'ARS', fixSymbol: 'MERV - XMEV - GD30 - 24hs', securityMepId: dollars.id },
  ];
  f.mainStore.securityStore.findSecurityFromId = id => [cable, dollars].find(row => row.id === id);
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [
    { ...event, id: 1, securityId: cable.id, transactTime: '2026-12-07T14:30:00Z' },
    { ...event, id: 2, securityId: dollars.id, transactTime: '2026-12-07T14:40:00Z' },
  ];
  const { result } = await f.request('intradayExecutions');
  assert.deepEqual(Array.from(result.groups, group => group.instrument.currency), ['EXT', 'USD']);
  f.mainStore.securityStore.securities = [];
  const unmatchedVenue = await f.request('intradayExecutions');
  assert.equal(unmatchedVenue.result.groups[0].instrument.currency, undefined);
});

test('intraday reconciles native holdings and both fill directions without exposing private position fields', async () => {
  const nativeDay = Date.parse('2026-12-07T19:00:00Z');
  const fillTime = '2026-12-07T18:50:00Z';
  const clean = { totalInitialSize: 50, totalCurrentSize: 50, totalFilledSize: 0, buyFilledSize: 0, sellFilledSize: 0,
    tradingSymbol: 'MERV - XMEV - BMA - 24hs', settlType: 0, sellInitialCollateralPrice: 'PRIVATE_PPC' };
  const traded = { totalInitialSize: 0, totalCurrentSize: -80, totalFilledSize: -80, buyFilledSize: 0, sellFilledSize: -80,
    tradingSymbol: 'MERV - XMEV - BMA - 24hs' };
  const nativeLine = { instrumentInitialSize: 50, instrumentCurrentSize: -30, instrumentFilledSize: -80, detailedPositions: [clean, traded] };
  const report = { lastCalculation: new Date(nativeDay), types: [{ type: 'STOCK', securitiesDetailed: [nativeLine] }] };
  let positionCalls = 0;
  class NativeReport {}
  const visible = new NativeReport();
  const read = {
    async getDetailedPositionReport(usedAccount) {
      assert.equal(usedAccount, account);
      assert.notEqual(this.detailedPositionReport, visible);
      positionCalls++;
      return Object.assign(this.detailedPositionReport, report);
    },
  };
  const portfolio = Object.assign(Object.create(read), { detailedPositionReport: visible });
  const f = fixture(portfolio);
  const stock = { id: 'bma', symbolStr: 'BMA', marketId: 'bm', cfiCode: 'ESXXXX', currency: 'ARS', settlementType: '2',
    fixSymbol: 'MERV - XMEV - BMA - 24hs', refData: { totalAmountFactor: 1, contractMultiplier: 1 } };
  f.mainStore.securityStore.findSecurityFromId = () => stock;
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [
    { ...event, securityId: stock.id, transactTime: fillTime, side: '2', lastQty: 80 },
  ];
  // The application page clock can differ from the extension's wall clock.
  f.advance(Date.parse('2026-01-08T13:00:00Z') - Date.now());
  const { result } = await f.request('intradayExecutions', { readAt: nativeDay });
  assert.equal(result.day, '2026-12-07');
  assert.equal(positionCalls, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(result.groups[0].opening)), {
    quantity: 0, current: -80, bought: 0, sold: 80, reportedAt: nativeDay,
    otherPositions: [{ settlement: '1', quantity: 50, current: 50, bought: 0, sold: 0, reportedAt: nativeDay }],
  });
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  assert.equal(portfolio.detailedPositionReport, visible);
  assert.equal(visible.types, undefined);
  assert.equal((await f.request('verifyExecutionContext', { day: result.day, contextId: result.contextId, readAt: nativeDay })).result, true);

  clean.settlType = 99;
  assert.equal((await f.request('intradayExecutions', { readAt: nativeDay })).result.groups[0].opening, undefined,
    'A nonzero balance at an unknown settlement cannot be silently discarded');
  clean.settlType = 0;

  traded.buyFilledSize = 10;
  traded.sellFilledSize = -90;
  const mismatch = await f.request('intradayExecutions', { readAt: nativeDay });
  assert.equal(mismatch.result.groups[0].opening, undefined, 'A net match alone cannot reconcile different gross fills');
  assert.equal(mismatch.result.groups[0].fills.length, 1);

  traded.buyFilledSize = 0;
  traded.sellFilledSize = -80;
  report.lastCalculation = new Date(Date.parse(fillTime) - 1);
  const stale = await f.request('intradayExecutions', { readAt: nativeDay });
  assert.equal(stale.result.groups[0].opening, undefined);
  report.lastCalculation = new Date(nativeDay);
  clean.tradingSymbol = 'MERV - XMEV - OTHER - CI';
  assert.equal((await f.request('intradayExecutions', { readAt: nativeDay })).result.groups[0].opening, undefined);
  clean.tradingSymbol = 'MERV - XMEV - BMA - CI';
  report.types[0].securitiesDetailed = [];
  assert.equal((await f.request('intradayExecutions', { readAt: nativeDay })).result.groups[0].opening, undefined);

  // Same economic title with holdings in a separate currency must not silently qualify the ARS opening.
  const dollar = { ...stock, id: 'bma-d', fixSymbol: 'MERV - XMEV - BMAD - 24hs', currency: 'USD' };
  stock.securityMepId = dollar.id;
  f.mainStore.securityStore.securities = [dollar];
  report.types[0].securitiesDetailed = [nativeLine, { instrumentCurrentSize: 1, instrumentInitialSize: 1, instrumentFilledSize: 0,
    detailedPositions: [{ ...clean, tradingSymbol: dollar.fixSymbol, totalInitialSize: 1, totalCurrentSize: 1 }],
  }];
  assert.equal((await f.request('intradayExecutions', { readAt: nativeDay })).result.groups[0].opening, undefined);

  // An account change during an isolated read cannot publish the old account's holdings or mutate the visible report.
  report.types[0].securitiesDetailed = [nativeLine];
  let release, started;
  const reading = new Promise(resolve => { started = resolve; });
  read.getDetailedPositionReport = async function () {
    const done = new Promise(resolve => { release = resolve; });
    started();
    await done;
    return Object.assign(this.detailedPositionReport, report);
  };
  const pending = f.request('intradayExecutions', { readAt: nativeDay });
  await reading;
  f.mainStore.profileStore.activeAccount = 'OTHER_ACCOUNT';
  release();
  assert.match((await pending).error, /Cambió la cuenta/);
  assert.equal(portfolio.detailedPositionReport, visible);
  assert.equal(visible.types, undefined);
});

test('intraday subscribes only to the requested execution line and adds a late last trade without reloading the account', async () => {
  const f = fixture();
  const readAt = Date.parse('2026-11-06T13:01:00Z');
  const regular = { ...call, id: 'bma-24', marketId: 'bm', cfiCode: 'ESXXXX' };
  const ci = { ...regular, id: 'bma-ci', settlementType: '1', md: { lst: 999, lstdStr: event.transactTime } };
  f.rows.splice(0, f.rows.length, { ...event, securityId: regular.id });
  f.mainStore.securityStore.findSecurityFromId = id => [ci, regular].find(security => security.id === id);
  const subscriptions = [];
  f.mainStore.dmaWebSocket = { socket: {}, addSubscription: (...args) => subscriptions.push(args) };
  f.mainStore.webSocketConnectionStatus = true;
  const { result } = await f.request('intradayExecutions', { readAt });
  assert.equal(result.groups[0].instrument.last, undefined);
  const params = { readAt, day: result.day, contextId: result.contextId, markIds: [regular.id] };
  assert.equal((await f.request('verifyExecutionContext', params)).result.length, 0);
  regular.md = { lst: 120, lstdStr: event.transactTime };
  assert.deepEqual(JSON.parse(JSON.stringify((await f.request('verifyExecutionContext', params)).result)),
    [{ id: regular.id, last: 120, lastAt: Date.parse(event.transactTime) }]);
  assert.deepEqual(JSON.parse(JSON.stringify(subscriptions)), [['md', ['md.bma-24']]]);
  f.mainStore.dmaWebSocket.socket = {};
  await f.request('verifyExecutionContext', params);
  assert.equal(subscriptions.length, 2, 'Reconnect with the same wrapper subscribes again');
  f.mainStore.webSocketConnectionStatus = false;
  await f.request('verifyExecutionContext', params);
  assert.equal(subscriptions.length, 2, 'Disconnected feed does not subscribe');
  f.mainStore.webSocketConnectionStatus = true;
  await f.request('verifyExecutionContext', params);
  assert.equal(subscriptions.length, 3, 'A new connected generation subscribes again');
  assert.equal(f.calls.length, 1);
  assert.match((await f.request('verifyExecutionContext', { ...params, markIds: [ci.id] })).error, /cotizaciones/);
});

test('intraday recovers same-order FIFO from cumulative fill quantities and corroborates a matching last price', async () => {
  const f = fixture();
  const now = Date.parse('2026-12-07T20:00:00Z');
  const at = Date.parse('2026-12-07T19:50:00Z');
  f.advance(now - Date.now());
  const equity = { id: 'equity', symbolStr: 'GGAL', marketId: 'bm', currency: 'ARS', cfiCode: 'ESXXXX',
    refData: { totalAmountFactor: 1, contractMultiplier: 1 }, md: { lst: 100, lstdStr: new Date(at - 35).toISOString() } };
  f.mainStore.securityStore.findSecurityFromId = () => equity;
  const first = { ...event, id: 21, securityId: equity.id, lastQty: 2, cumQty: 2, lastPx: 100, transactTime: new Date(at).toISOString() };
  const next = { ...first, id: 22, lastQty: 3, cumQty: 5, lastPx: 105 };
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [next, first];
  const { result } = await f.request('intradayExecutions', { readAt: now });
  const group = result.groups[0];
  assert.deepEqual(Array.from(group.fills, fill => fill.fifoSequence), [1, 0]);
  assert.equal(group.instrument.last, undefined, 'Different fill prices cannot corroborate an earlier mark');
  assert.equal(JSON.stringify(result).includes('PRIVATE'), false);
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [{ ...next, orderId: 'OTHER_ORDER' }, first];
  assert((await f.request('intradayExecutions', { readAt: now })).result.groups[0].fills.every(fill => fill.fifoSequence === undefined));
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => [first];
  const confirmed = (await f.request('intradayExecutions', { readAt: now })).result.groups[0].instrument;
  assert.equal(confirmed.last, 100);
  assert.equal(confirmed.lastAt, at);
  assert.equal(confirmed.lastSource, 'execution');
  equity.md.lstdStr = new Date(at - 2 * 3600000).toISOString();
  assert.equal((await f.request('intradayExecutions', { readAt: now })).result.groups[0].instrument.last, undefined);
});

test('accepts any release or absent version label for executions but rejects missing report functions', async () => {
  const f = fixture(); const first = (await f.request()).result;
  for (const footer of ['Versión: 4.24.5', 'Versión: 99.0-beta', '']) {
    f.document.body.innerText = footer;
    const result = (await f.request()).result;
    assert.equal(result?.rows.length, first.rows.length, footer || 'no footer');
    assert.equal(result.contextId, first.contextId);
  }
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = undefined;
  assert.match((await f.request()).error, /todavía no está disponible/);
});

test('rejects reads and clipboard verification after the active account changes', async () => {
  const f = fixture();
  const { result } = await f.request();
  assert.equal((await f.request('verifyExecutionContext', { contextId: result.contextId })).result, true);
  let release;
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = () => new Promise(resolve => { release = resolve; });
  const pending = f.request();
  f.mainStore.profileStore.activeAccount = 'OTHER_ACCOUNT';
  release(f.rows);
  assert.match((await pending).error, /Cambió la cuenta/);
  assert.match((await f.request('verifyExecutionContext', { contextId: result.contextId })).error, /Cambió la cuenta/);
});

test('drops an in-flight report when the panel closes', async () => {
  const f = fixture();
  let release;
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = () => new Promise(resolve => { release = resolve; });
  const pending = f.request();
  await f.message({ kind: 'detach' });
  release(f.rows);
  assert.equal(await pending, undefined);
});

test('rejects a late native report before looking up any instruments', async () => {
  const f = fixture();
  let release;
  f.mainStore.orderEventStore.getOrderEventsForAccountReport = () => new Promise(resolve => { release = resolve; });
  f.mainStore.securityStore.getSecurity = () => assert.fail('The expired request must not look up instruments');
  const pending = f.request();
  f.advance(15001);
  release(f.rows);
  assert.match((await pending).error, /tiempo de espera/);
});

test('keeps valid executions when a lookup returns the wrong instrument or a malformed expiration', async () => {
  const f = fixture();
  f.rows.push({ ...event, id: 12, securityId: 'invalid-expiration' }, { ...event, id: 13, securityId: 'invalid-date' });
  const maturities = new Map([['invalid-expiration', 20261218], ['invalid-date', '20260230']]);
  f.mainStore.securityStore.getSecurity = async id => maturities.has(id)
    ? { ...call, id, refData: { ...call.refData, maturityDateStr: maturities.get(id) } }
    : call;
  const { result } = await f.request();
  assert.equal(result.rows.length, 2);
  assert.ok(result.rows.every(row => row.symbol === call.symbolStr));
  assert.equal(result.unmatched, 6);
});

for (const interruption of ['detach', 'retire', 'account change', 'timeout']) {
  test(`stops looking up more instruments after ${interruption}`, async () => {
    const f = fixture(), lookups = [];
    let release, started;
    const lookupStarted = new Promise(resolve => { started = resolve; });
    f.mainStore.securityStore.getSecurity = id => {
      lookups.push(id);
      if (id !== put.id) return Promise.resolve(undefined);
      return new Promise(resolve => { release = resolve; started(); });
    };
    const pending = f.request();
    await lookupStarted;
    if (interruption === 'account change') f.mainStore.profileStore.activeAccount = 'OTHER_ACCOUNT';
    else if (interruption === 'timeout') f.advance(15001);
    else await f.message({ kind: interruption, id: 1 });
    release(put);
    const reply = await pending;
    assert.deepEqual(lookups, [put.id]);
    if (interruption === 'account change') assert.match(reply.error, /Cambió la cuenta/);
    else if (interruption === 'timeout') assert.match(reply.error, /tiempo de espera/);
    else assert.equal(reply, undefined);
  });
}

test('automatic chart startup waits only for missing Matriz services and never masks authorization errors', async () => {
  const f = fixture(), params = { chartId: 'equity', startup: true };
  const events = f.mainStore.orderEventStore;
  f.mainStore.profileStore.activeAccount = '';
  assert.equal((await f.request('intradayExecutions', params)).result.initializing, true);
  assert.match((await f.request('intradayExecutions', { chartId: 'equity' })).error, /Iniciá sesión/);
  f.mainStore.profileStore.activeAccount = account;
  f.mainStore.orderEventStore = undefined;
  assert.equal((await f.request('intradayExecutions', params)).result.initializing, true);
  assert.match((await f.request('intradayExecutions', { startup: true })).error, /todavía no está disponible/);
  assert.equal(f.calls.length, 0);
  f.mainStore.orderEventStore = events;
  events.getOrderEventsForAccountReport = async () => { throw { response: { status: 403 } }; };
  assert.match((await f.request('intradayExecutions', params)).error, /no autorizó/);
  events.getOrderEventsForAccountReport = async () => [];
  assert.equal((await f.request('intradayExecutions', params)).result.groups.length, 0);
  f.mainStore.profileStore.activeAccount = '';
  assert.match((await f.request('intradayExecutions', params)).error, /Iniciá sesión/);
});

test('chart scopes reports to one instrument, skips inventory and detects changes without querying again', async () => {
  const f = fixture();
  const chartId = 'equity', readAt = Date.parse('2026-11-06T13:05:00Z');
  const equity = { id: chartId, symbolStr: 'GGAL', marketId: 'bm', currency: 'ARS', settlementType: '2', cfiCode: 'ESXXXX',
    refData: { totalAmountFactor: 1, contractMultiplier: 1 }, md: { lst: 12, lstdStr: event.transactTime } };
  f.mainStore.securityStore.findSecurityFromId = id => id === chartId ? equity : call;
  f.mainStore.webSocketConnectionStatus = true;
  f.rows.splice(0, f.rows.length, event, { ...event, securityId: chartId, id: 2 });
  f.mainStore.orderEventStore.orderEvents = [];
  const { result } = await f.request('intradayExecutions', { chartId, readAt });
  assert.equal(result.groups.length, 1);
  assert.equal(result.groups[0].instrument.id, chartId);
  assert.equal(result.groups[0].opening, undefined);
  const params = { contextId: result.contextId, day: result.day, readAt, chartId, markIds: [chartId] };
  const first = await f.request('verifyExecutionContext', params);
  assert.equal(first.result.changed, false);
  assert.equal(first.result.marks[0].last, 12);
  f.mainStore.orderEventStore.orderEvents.push({ id: 3 });
  assert.equal((await f.request('verifyExecutionContext', params)).result.changed, true);
  assert.equal(f.calls.length, 1);
  f.mainStore.profileStore.activeAccount = 'OTHER_ACCOUNT';
  assert.match((await f.request('verifyExecutionContext', params)).error, /cuenta/);
});
