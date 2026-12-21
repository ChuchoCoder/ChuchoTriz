// Local, simulated data only. Serves the verified production package for UI review.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFree, filesIn } from '../scripts/check-free.mjs';
import { installHeatmapFixture } from './heatmap-fixture.mjs';
import { fixtureTheme } from './qa/themes.mjs';

const dist = process.env.CHUCHOTRIZ_QA_DIST ?? fileURLToPath(new URL('../dist/', import.meta.url));
checkFree({ built: true, distDirectory: dist });
const theme = fixtureTheme();
const files = filesIn(dist);
const number = (field, id, label, value) => `<div class="ant-form-item ${field}"><label for="${id}">${label}</label><div class="ant-input-number-input-wrap"><input id="${id}" value="${value}"></div></div>`;
function renderFixture(regression, heatmap = false) {
  const main = files.find(path => /^assets\/src-main\.tsx-[\w-]+\.js$/.test(path));
  const styles = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8')).content_scripts[0].css
    .map(path => `<link rel="stylesheet" href="/${path}">`).join('');
  return `<!doctype html><html lang="es" data-theme="${theme.attribute}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ChuchoTriz · SIMULACIÓN</title>
${styles}${theme.style}<style>@media(max-width:600px){#ToolPanel{display:none}#MiniOrderForm{right:0!important}}</style><body style="font:16px sans-serif">
<header class="HeaderDMA" style="position:fixed;left:0;top:0;right:0;height:40px">ChuchoTriz · DATOS SIMULADOS · Sin conexión a broker</header>
<nav class="DirectAccessBar" style="position:fixed;left:0;top:40px;bottom:0;width:40px"><a class="Item" href="#favoritos">F</a></nav>
<aside id="ToolPanel" style="position:fixed;right:0;top:40px;bottom:0;width:180px">Herramientas simuladas</aside>
<main style="margin:50px 190px 150px 50px"><h1>Mini Order Form · DATOS SIMULADOS</h1><p>Esta página no se conecta a ningún broker.</p><p>Versión: 4.24.4</p></main>
<div id="MiniOrderForm" class="ExpandedForm" style="position:fixed;bottom:0;left:40px;right:180px;height:130px">
<form style="display:flex;flex-wrap:wrap;gap:6px 12px">
<div><label for="rc_select_2">Instrumento</label><br><input id="rc_select_2" value="AL30 (CI)" aria-controls="demo-ticket-list" aria-expanded="false"></div>
${number('MiniOrderFormQuantity-price-input', 'precio', 'Precio', '70000')}
${number('MiniOrderFormQuantity-amount-input', 'cantidad', 'Cantidad', '')}
${number('amount-show__div', 'mostrar', 'Cantidad a mostrar', '')}</form>
<div class="MiniOrderForm_buttonsBlock"><button class="ButtonLimpiar">Limpiar</button></div></div>
<div class="ant-select-dropdown ant-select-dropdown-hidden" hidden><div id="demo-ticket-list"></div></div>
<script src="/market-fixture.js${regression ? '?scenario=regression' : ''}"></script>${heatmap ? '<script src="/heatmap-fixture.js"></script>' : ''}<script type="module" src="/${main}"></script></body></html>`;
}

// This harness runs only on loopback; it is never included in the extension ZIP.
function installMarketFixture(regression) {
  const listeners = new Set();
  const storageKey = regression ? 'ct-demo-regression' : 'ct-demo-ggal';
  const readStorage = () => JSON.parse(localStorage.getItem(storageKey) || '{}');
  const remoteKey = storageKey + '-sync';
  const readRemote = () => JSON.parse(localStorage.getItem(remoteKey) || '{}');
  const select = (data, keys) => keys == null ? data :
    Object.fromEntries([keys].flat().filter(key => Object.hasOwn(data, key)).map(key => [key, data[key]]));
  window.addEventListener('storage', event => {
    if (event.storageArea !== localStorage || event.key !== storageKey) return;
    const before = JSON.parse(event.oldValue || '{}'), after = JSON.parse(event.newValue || '{}');
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    const changes = Object.fromEntries([...keys].filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
      .map(key => [key, { oldValue: before[key], newValue: after[key] }]));
    if (Object.keys(changes).length) listeners.forEach(listener => listener(changes, 'local'));
  });
  window.chrome = { runtime: { getURL: path => '/' + path }, storage: {
    local: {
      get: async key => select(readStorage(), key),
      getKeys: async () => Object.keys(readStorage()),
      set: async value => {
        const before = readStorage();
        localStorage.setItem(storageKey, JSON.stringify({ ...before, ...value }));
        listeners.forEach(listener => listener(Object.fromEntries(Object.entries(value)
          .map(([key, newValue]) => [key, { oldValue: before[key], newValue }])), 'local'));
      },
      remove: async keys => {
        const data = readStorage();
        const changes = Object.fromEntries([keys].flat().filter(key => Object.hasOwn(data, key)).map(key => [key, { oldValue: data[key] }]));
        for (const key of Object.keys(changes)) delete data[key];
        localStorage.setItem(storageKey, JSON.stringify(data));
        if (Object.keys(changes).length) listeners.forEach(listener => listener(changes, 'local'));
      },
    },
    sync: {
      get: async key => select(readRemote(), key),
      getKeys: async () => Object.keys(readRemote()),
      getBytesInUse: async keys => Object.entries(select(readRemote(), keys)).reduce((total, [key, value]) =>
        total + new TextEncoder().encode(key + JSON.stringify(value)).length, 0),
      set: async value => { localStorage.setItem(remoteKey, JSON.stringify({ ...readRemote(), ...value })); },
      remove: async keys => {
        const data = readRemote();
        for (const key of [keys].flat()) delete data[key];
        localStorage.setItem(remoteKey, JSON.stringify(data));
      },
    },
    onChanged: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) },
  } };
  const expiry = new Date(); expiry.setDate(expiry.getDate() + 30);
  const maturityDateStr = `${expiry.getFullYear()}${String(expiry.getMonth() + 1).padStart(2, '0')}${String(expiry.getDate()).padStart(2, '0')}`;
  const spot = regression ? 100 : 5000;
  const step = regression ? 10 : 200;
  const levels = regression ? 3 : 12;
  const strikes = Array.from({ length: 2 * levels + 1 }, (_, index) => spot + (index - levels) * step);
  const spotSpread = regression ? .1 : 1;
  const underlying = { id: 'DEMO-GGAL', symbolStr: 'GGAL', currency: 'ARS', marketId: 'bm', cfiCode: 'ESXXXX', change: 1.25,
    md: { lst: spot, seq: 10, bid: spot - spotSpread, bsz: 100, ask: spot + spotSpread, asz: 100 } };
  const options = strikes.flatMap(strike => ['call', 'put'].map(kind => {
    const distance = Math.abs(strike - spot) / step;
    const intrinsic = Math.max(0, kind === 'call' ? spot - strike : strike - spot);
    const timeValue = regression ? 2 + Math.max(0, 6 - distance * 2) : Math.max(2, 200 * Math.exp(-distance / 2.75));
    const price = Math.round((intrinsic + timeValue) * 100) / 100;
    const spread = regression ? .1 : Math.max(.5, Math.round(price / 100) / 2);
    return { id: `${kind}-${strike}`, fixSymbol: `DEMO FIX ${kind} ${strike}`, symbolStr: `DEMO ${kind.toUpperCase()} ${strike}`, marketId: 'bm', underlying: underlying.id, currency: 'ARS', settlementType: '2', cfiCode: kind === 'call' ? 'OCASPS' : 'OPASPS',
      refData: { strikePrice: strike, maturityDateStr, totalAmountFactor: 1, contractMultiplier: 1, roundLot: 100 },
      impliedVolatility: 35 + distance * (regression ? 5 : 1.5), greeks: { ggd: kind === 'call' ? .5 : -.5 }, change: (strike - spot) / step,
      md: { lst: price, bid: price - spread, bsz: 200, ask: price + spread, asz: 150, seq: 10, von: strike * 10, lstdStr: new Date(Date.now() - (strike === strikes[0] ? 45 : 2) * 60000).toISOString() },
    };
  }));
  const instrument = document.getElementById('rc_select_2');
  const list = document.getElementById('demo-ticket-list');
  const dropdown = list.parentElement;
  const ticketFixture = { delays: {}, started: [], resolved: [], reportedId: null, rejectQuantity: false, quantityDelay: 0, pendingQuantities: 0, quantityCommits: [] };
  window.ctTicketFixture = ticketFixture;
  function closeTicketList() {
    instrument.setAttribute('aria-expanded', 'false');
    dropdown.hidden = true;
    dropdown.classList.add('ant-select-dropdown-hidden');
  }
  instrument.addEventListener('input', () => {
    const symbol = instrument.value;
    const matches = [...options, ...(window.mainStore?.securityStore.securities ?? [])].filter(item => item.symbolStr === symbol);
    list.replaceChildren();
    instrument.setAttribute('aria-expanded', String(matches.length > 0));
    dropdown.hidden = matches.length === 0;
    dropdown.classList.toggle('ant-select-dropdown-hidden', dropdown.hidden);
    for (const security of matches) {
      const option = document.createElement('div');
      option.className = 'ant-select-item-option';
      option.title = symbol;
      option.textContent = symbol;
      option.addEventListener('click', () => {
        const reportedId = ticketFixture.reportedId ?? security.id;
        ticketFixture.started.push(security.id);
        closeTicketList();
        setTimeout(() => {
          instrument.value = symbol;
          draft.security = { ...security, id: reportedId, refData: { sizePrecision: 2, ...security.refData } };
          const price = document.getElementById('precio');
          clearTicketFields();
          price.focus();
          ticketFixture.resolved.push(security.id);
        }, ticketFixture.delays[security.id] ?? 25);
      });
      list.append(option);
    }
  });
  function clearTicketFields() {
    for (const id of draft.security.id ? ['precio', 'cantidad', 'mostrar'] : ['cantidad', 'mostrar']) {
      const input = document.getElementById(id);
      if (!input) continue;
      input.value = '';
      input.removeAttribute('aria-valuenow');
    }
    draft.quantity = undefined;
    draft.displayQty = undefined;
  }
  document.addEventListener('click', event => {
    if (event.target instanceof Element &&
        event.target.closest('#MiniOrderForm > .MiniOrderForm_buttonsBlock > .ButtonLimpiar')) clearTicketFields();
  });
  for (const id of ['precio', 'cantidad']) {
    const input = document.getElementById(id);
    input.addEventListener('input', () => {
      if (id === 'cantidad' && ticketFixture.rejectQuantity) input.value = '';
      if (id === 'cantidad' && input.value && ticketFixture.quantityDelay) {
        const value = input.value;
        ticketFixture.pendingQuantities++;
        setTimeout(() => {
          ticketFixture.pendingQuantities--;
          ticketFixture.quantityCommits.push(draft.security.id);
          input.value = value;
          input.setAttribute('aria-valuenow', value.replace(',', '.'));
          draft.quantity = Number(value.replace(',', '.'));
        }, ticketFixture.quantityDelay);
        return;
      }
      if (id === 'cantidad') draft.quantity = input.value ? Number(input.value.replace(',', '.')) : undefined;
      if (input.value) input.setAttribute('aria-valuenow', input.value.replace(',', '.'));
      else input.removeAttribute('aria-valuenow');
    });
  }
  class FixturePositionReport {}
  const draft = {
    isQuantity: true,
    security: { refData: { sizePrecision: 2 } },
    quantity: undefined,
    displayQty: undefined,
    setQuantity(value) {
      this.quantity = Math.floor(value * 100) / 100;
      document.querySelector('#MiniOrderForm #cantidad').value = String(this.quantity).replace('.', ',');
    },
    setDisplayQuantity(value) {
      this.displayQty = value;
      const shown = document.querySelector('#MiniOrderForm #mostrar');
      if (shown) shown.value = value == null ? '' : String(value);
    },
  };
  for (const type of ['change', 'input']) {
    document.addEventListener(type, event => {
      if (event.target instanceof HTMLInputElement && event.target.matches('#MiniOrderForm #mostrar')) {
        draft.setDisplayQuantity(event.target.value === '' ? null : Number(event.target.value));
      }
    });
  }
  window.ctAddPresetExpansion = () => {
    const form = document.getElementById('MiniOrderForm');
    const shown = form.querySelector('.amount-show__div');
    const fields = shown.parentElement;
    const toggle = document.createElement('span');
    toggle.className = 'ExpandButton';
    toggle.setAttribute('role', 'button');
    toggle.setAttribute('aria-label', 'Expandir o contraer mini formulario');
    toggle.textContent = '⌃';
    toggle.addEventListener('click', () => {
      if (form.classList.toggle('ExpandedForm')) {
        fields.append(shown);
        draft.setDisplayQuantity(draft.displayQty);
      } else shown.remove();
    });
    form.prepend(toggle);
  };
  const positionReport = Object.assign(new FixturePositionReport(), { lastCalculation: new Date(), types: [{ type: 'STOCK_OPTION_CALL', securitiesDetailed: [
    { detailedPositions: [{ tradingSymbol: `DEMO FIX call ${spot}`, totalCurrentSize: 2, totalCollateralSize: 0 }] },
    { detailedPositions: [{ tradingSymbol: `DEMO FIX call ${spot + step}`, totalCurrentSize: -1, totalCollateralSize: 0 }] },
  ] }, { type: 'STOCK', securitiesDetailed: [{ symbolReference: underlying.symbolStr, security: underlying, instrumentCurrentSize: 100,
    detailedPositions: [{ security: underlying, totalCurrentSize: 100 }] }] }] });
  const executionPriceScale = regression ? 1 : 20;
  const execution = { account: 'DEMO-NO-BROKER', eventSubtype: 'execution_report', execType: 'F', ordStatus: '2',
    side: '1', securityId: `call-${spot}`, transactTime: new Date().toISOString(), lastQty: 2, lastPx: 10 * executionPriceScale };
  const executions = [
    { ...execution, id: 1 },
    { ...execution, id: 2, lastQty: 6, lastPx: 16 * executionPriceScale },
    { ...execution, id: 3, side: '2', lastQty: 3, lastPx: 12 * executionPriceScale },
    { ...execution, id: 4, securityId: `put-${spot}`, side: '2', lastQty: 1, lastPx: 9 * executionPriceScale },
  ];
  const cauciones = [7, 6, 5, 4, 3].map(days => ({
    id: `bm_MERV_PESOS_${days}D`, marketId: 'bm', cfiCode: 'RPXXXX', currency: 'ARS', symbolStr: `PESOS - ${days}D`,
    md: { lst: regression ? 1e-10 : 30 - (7 - days) / 2, lstdStr: new Date(Date.now() - 2 * 60000).toISOString() },
  }));
  const securities = new Map([underlying, ...options, ...cauciones].map(s => [s.id, s]));
  const readNativePosition = {
    async getDetailedPositionReport() {
      return Object.assign(this.detailedPositionReport, { types: positionReport.types, lastCalculation: new Date() });
    },
  };
  window.mainStore = { uiStore: { newOrderMiniPanel: draft }, orderEventStore: { getOrderEventsForAccountReport: async () => executions },
    securityStore: { options, underlyingsForMatrix: [underlying], findSecurityFromId: id => securities.get(id), getSecurity: async id => securities.get(id) },
    portfolioStore: Object.assign(Object.create(readNativePosition), { detailedPositionReport: positionReport }),
    dmaWebSocket: { addSubscription() {} }, profileStore: { activeAccount: 'DEMO-NO-BROKER' }, webSocketConnectionStatus: true };

  if (location.pathname === '/security/bma-ci') {
    const security = { id: 'bma-ci', symbol: 'BMA (CI)', symbolStr: 'BMA (CI)', currency: 'ARS',
      marketId: 'bm', settlementType: '1', cfiCode: 'ESXXXX', fixSymbol: 'MERV - XMEV - BMA - CI',
      refData: { totalAmountFactor: 1, contractMultiplier: 1 } };
    securities.set(security.id, security);
    const transactTime = new Date(Date.now() - 1000).toISOString();
    window.pnlReads = 0;
    window.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => {
      window.pnlReads++;
      return [{ id: 1, account: 'DEMO-NO-BROKER', eventSubtype: 'execution_report', execType: 'F',
        ordStatus: '2', securityId: security.id, side: '2', lastQty: 5, lastPx: 1000, transactTime }];
    };
    const panel = document.createElement('div'), host = document.createElement('div');
    panel.className = 'SecurityPanel-TradingView';
    panel.style.marginInline = '50px 190px'; // Match the space between the two simulated sidebars.
    host.id = 'tv_chart_container';
    host.__reactFiberFixture = { stateNode: { props: { security }, widget: { activeChart: () => chart } } };
    const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(Date.now());
    const open = Date.parse(day + 'T10:30:00-03:00') / 1000;
    const view = window.pnlChart = {
      studies: ['Ratio', 'Compare', 'VWAP', 'Volume'], interval: '60', type: 9, cleans: 0, fits: 0,
      open: open - 3 * 86400, last: open + 2700,
    };
    const chart = {
      symbol: () => security.symbol, resolution: () => view.interval,
      setResolution: value => { view.interval = value; },
      removeAllStudies() { view.cleans++; view.studies = []; },
      getAllStudies: () => view.studies,
      setChartType: type => { view.type = type; },
      getSeries: () => ({ priceScale: () => ({
        setMode: mode => { view.mode = mode; }, setAutoScale: auto => { view.auto = auto; },
      }) }),
      createStudy(name, overlay) { view.studies.push(name); view.overlay = overlay; },
      exportData: () => ({ data: [[view.open - 86400], [view.open], [view.open + 300], [view.last]] }),
      setVisibleRange(range) { view.fits++; view.range = range; },
      getVisibleRange: () => view.range,
    };
    panel.append(host);
    document.body.append(panel);
    // Relay the simulated tab to the packaged worker running in the source fixture.
    chrome.runtime.sendMessage = message => new Promise(resolve => {
      const channel = new BroadcastChannel('pnl-chart-fixture');
      channel.onmessage = event => { channel.close(); resolve(event.data); };
      channel.postMessage(message);
    });
  }

  let ticketReport;
  window.ctUseTicketPositionFixture = (term = 'CI') => {
    const store = window.mainStore;
    const quantity = document.getElementById('cantidad');
    if (!ticketReport) {
      const series = ['CI', '24hs'].map(settlement => ({
        id: 'demo-AL30-' + settlement, fixSymbol: 'MERV - XMEV - AL30 - ' + settlement,
        symbolStr: settlement === 'CI' ? 'AL30 (CI)' : 'AL30', settlementType: settlement === 'CI' ? '1' : '2',
        marketId: 'bm', currency: 'ARS', cfiCode: 'DBXXXX',
      }));
      ticketReport = { reads: 0, series };
      const detail = [12500, -2500].map((totalCurrentSize, settlType) => ({ tradingSymbol: series[1].fixSymbol, settlType, totalCurrentSize, totalInitialCollateralSize: 0 }));
      positionReport.types.push({ type: 'BOND', securitiesDetailed: [{
        symbolReference: 'AL30', instrumentCurrentSize: 10000, instrumentCollateralSize: 0, detailedPositions: detail,
      }] });
      store.securityStore.securities = series;
      store.profileStore.accounts = [store.profileStore.activeAccount];
      const original = readNativePosition.getDetailedPositionReport;
      readNativePosition.getDetailedPositionReport = async function () { ticketReport.reads++; return original.call(this); };
      const form = document.querySelector('#MiniOrderForm form');
      form.insertAdjacentHTML('afterbegin', '<div class="account-form-item"><span class="ant-select-selection-item" title="DEMO-NO-BROKER">Demo</span></div>');
      instrument.parentElement.classList.add('SearchSecurity');
      instrument.setAttribute('role', 'combobox');
      const wrap = quantity.parentElement;
      wrap.insertAdjacentHTML('beforebegin', '<div class="ant-form-item-control-input-content" style="width:140px"><div class="ant-input-number" style="width:100%"></div></div>');
      wrap.previousElementSibling.firstElementChild.append(wrap);
      quantity.classList.add('ant-input-number-input');
      Object.assign(quantity.style, { width: '100%', height: '28px', boxSizing: 'border-box' });
      quantity.closest('.MiniOrderFormQuantity-amount-input').insertAdjacentHTML('afterend', '<span class="DblArrowButton" style="align-self:end">↔</span>');
    }
    const security = ticketReport.series[term === 'CI' ? 0 : 1];
    quantity.__reactProps$fixture = { security };
    instrument.value = security.symbolStr;
    instrument.dispatchEvent(new Event('input', { bubbles: true }));
    closeTicketList();
    return ticketReport.reads;
  };
}

const mime = { js: 'text/javascript', css: 'text/css', html: 'text/html', json: 'application/json', png: 'image/png', ico: 'image/x-icon' };
const previewPort = Number(process.env.CHUCHOTRIZ_PREVIEW_PORT ?? 0);
if (!Number.isInteger(previewPort) || previewPort < 0 || previewPort > 65535) throw Error('Invalid preview port');
createServer((request, response) => {
  response.setHeader('Cache-Control', 'no-store');
  const url = new URL(request.url, 'http://localhost');
  const path = url.pathname.slice(1) || 'index.html';
  const regression = url.searchParams.get('scenario') === 'regression';
  if (path === 'security/bma-ci') {
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end(renderFixture(true));
    return;
  }
  if (path === 'heatmap-fixture.js') { response.setHeader('Content-Type', 'text/javascript; charset=utf-8'); response.end(`(${installHeatmapFixture.toString()})();`); return; }
  if (/^(?:byma|a3_fyo)\/[a-z_]+$/.test(path) || path === 'fci') {
    response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end(renderFixture(true, true)); return;
  }
  if (path === 'market-fixture.js') { response.setHeader('Content-Type', 'text/javascript; charset=utf-8'); response.end(`(${installMarketFixture.toString()})(${regression});`); return; }
  if (path === 'fixture') { response.setHeader('Content-Type', 'text/html; charset=utf-8'); response.end(renderFixture(regression)); return; }
  if (!files.includes(path)) { response.writeHead(404); response.end(); return; }
  response.setHeader('Content-Type', (mime[path.split('.').pop()] ?? 'text/plain') + '; charset=utf-8');
  response.end(readFileSync(join(dist, path)));
}).listen(previewPort, '127.0.0.1', function () {
  console.log(`Local preview: http://127.0.0.1:${this.address().port}`);
  console.log('Open /fixture for a simulated Matriz chain and local preferences. No broker connection.');
});
