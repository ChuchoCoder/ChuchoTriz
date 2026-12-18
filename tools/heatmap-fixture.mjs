// Synthetic catalogue for the packaged extension on loopback.
export function installHeatmapFixture() {
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
  const security = (name, amount, change, term = '24hs', cfi = 'ESXXXX', currency = 'ARS') => ({
    id: 'bm_MERV_' + name + '_' + term, symbolStr: name + (term === 'CI' ? ' (CI)' : ''), currency,
    cfiCode: cfi, marketSegmentId: 'bm_MERV', marketId: 'bm', indexes: ['I.MERVAL'], settlementType: term === 'CI' ? '1' : '2',
    md: { seq: 1, voe: amount, lstdStr: '', lst: null }, securityState: { closingDateTimeStr: day, closingPrice: 100 },
    varChgLastPriceProp: 'cls', change,
  });
  const a = security('GGAL', 4000000, 2.5), b = security('GGAL', 2000000, -1, 'CI');
  const partial = security('BMA', 400000, 3, 'CI'), old = security('BMA', 999000000, 99);
  old.securityState.closingDateTimeStr = '2020-01-02';
  const peso = security('AL30', 910000, -2, '24hs', 'DBXXXX'), mep = security('AL30D', 2450, 1, '24hs', 'DBXXXX', 'USD');
  const cable = security('AL30C', 450, -1, '24hs', 'DBXXXX', 'USD');
  peso.securityMepId = mep.id; peso.securityCableId = cable.id;
  const duplicate = security('AMB', 200000, 1);
  const large = Array.from({ length: 2500 }, (_, i) => security('ON' + i, (2500 - i) * 13500, i % 9 - 4, '24hs', 'DBXXFR'));
  window.mainStore.securityStore.securities = [a, b, a, partial, old, security('YPFD', 3200000, -1.65),
    security('PAMP', 1900000, 1.57), security('TXAR', 1300000, 0), security('ALUA', 1000000, -.85),
    security('CEPU', 720000, 1.15), security('LOMA', 520000, undefined), security('TRAN', 0, undefined),
    security('SUPV', undefined, undefined), duplicate, { ...duplicate }, peso, mep, cable, ...large];
  const spot = (ticker, amount, change, cfi, indexes = []) =>
    ({ ...security(ticker, amount, change, '24hs', cfi), indexes });
  const future = (symbol, marketSegmentId, cfiCode, currency) => ({
    ...security(symbol, undefined, undefined), id: marketSegmentId + '_' + symbol, marketId: 'rx', marketSegmentId,
    currency, cfiCode, settlementType: null, md: { seq: 1, vol: 5200 },
  });
  window.mainStore.securityStore.securities.push(
    spot('MORI', 180000, 1.2, 'ESXXXX'), spot('FERR', 120000, -.5, 'ESXXXX'),
    spot('GD30', undefined, 0, 'DBXXXX'),
    { ...spot('MERV', 5000000, -2.37, 'ESXXXX'), description: 'ETF GFORCE MSCI MERVAL FCIA ETF CL.UNICA $' },
    { ...spot('MMSCI', undefined, 1, 'MRIXXX'), isIndex: true },
    spot('SPY', 4100000, .7, 'EMXXXX', ['I.ETF']), spot('QQQ', 2800000, -1.2, 'EMXXXX', ['I.ETF']),
    spot('AAPL', 3400000, 2.79, 'EMXXXX'), spot('NVDA', 14400000, 2.19, 'EMXXXX'),
    spot('MU', 29000000, -5.09, 'EMXXXX'), spot('SNDK', 13300000, -4.86, 'EMXXXX'),
    spot('ORCL', 9500000, .32, 'EMXXXX'), spot('GOOGL', 8600000, 1.37, 'EMXXXX'),
    spot('VIST', 6250000, -1.47, 'EMXXXX'), spot('ANT', 5800000, 9.02, 'EMXXXX'),
    spot('MSFT', 4700000, 2.97, 'EMXXXX'), spot('TSLA', 4400000, 4.62, 'EMXXXX'),
    spot('SKHY', 2450000, -2.96, 'EMXXXX'), spot('EEM', 2050000, undefined, 'EMXXXX'),
    spot('S15E7', 4650000, .15, 'DYXTXR'), spot('X15E7', 1700000, -.1, 'DYXTXR'),
    spot('GFGC8000DI', 260000, 3.8, 'OCASPS'), spot('GFGV8000DI', 110000, -2.4, 'OPASPS'),
    { ...spot('PESOS - 7D', 3000000, 20, 'RPXXXX'), settlementType: null, id: 'bm_MERV_PESOS_7D' },
    future('DLR/DIC26', 'rx_DDF', 'FXXXSX', 'ARS'), future('DLR/DIC26 1570 C', 'rx_DDF', 'OCEFXS', 'ARS'),
    future('CRN.CME/FEB27', 'rx_DDA', 'FXXXSX', 'USD'), future('CRN.CME/FEB27 205 C', 'rx_DDA', 'OCAFXS', 'USD'));
  for (const path of ['/byma/lider', '/byma/general', '/byma/bonos', '/byma/ons', '/byma/opciones', '/byma/letras',
    '/byma/etf', '/byma/cedears', '/byma/cauciones', '/a3_fyo/futuros_financieros', '/a3_fyo/opciones_financieras',
    '/a3_fyo/futuros_agropecuarios', '/a3_fyo/opciones_agropecuarias', '/fci']) {
    const link = document.createElement('a');
    link.href = path; link.hidden = true;
    link.onclick = event => { event.preventDefault(); history.pushState(history.state, '', path); };
    document.querySelector('.HeaderDMA').append(link);
  }
}
