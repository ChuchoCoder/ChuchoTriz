// Offline browser integration fixture. Never packaged with the extension.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkFree, filesIn } from '../scripts/check-free.mjs';
import { fixtureTheme } from './qa/themes.mjs';
const dist = process.env.CHUCHOTRIZ_QA_DIST ?? fileURLToPath(new URL('../dist/', import.meta.url));
checkFree({ built: true, distDirectory: dist });
const theme = fixtureTheme();
const files = filesIn(dist);
const main = files.find(p => /^assets\/src-main\.tsx-[\w-]+\.js$/.test(p));
const a3500Worker = files.find(p => /^assets\/bcraA3500Worker\.ts-[\w-]+\.js$/.test(p));
const styles = JSON.parse(readFileSync(join(dist, 'manifest.json'), 'utf8')).content_scripts[0].css.map(p => `<link rel="stylesheet" href="/${p}">`).join('');
function install() {
  const storageKey = 'ct-ratios-fixture-settings';
  const listeners = new Set(), readStorage = () => JSON.parse(localStorage.getItem(storageKey) || '{}');
  const failWidgetStorage = (operation, keys) => {
    if (sessionStorage.getItem('ct-ratios-fail-widget-storage') !== operation ||
      ![keys].flat().some(key => typeof key === 'string' && key.startsWith('RatioWidgetSettingsV1:'))) return;
    sessionStorage.removeItem('ct-ratios-fail-widget-storage');
    throw Error('Simulated widget storage failure');
  };
  const publishStorage = (before, after) => {
    const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
    const changes = Object.fromEntries([...keys].filter(key => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
      .map(key => [key, { oldValue: before[key], newValue: after[key] }]));
    if (Object.keys(changes).length) listeners.forEach(fn => fn(changes, 'local'));
  };
  window.addEventListener('storage', event => {
    if (event.storageArea === localStorage && event.key === storageKey) {
      publishStorage(JSON.parse(event.oldValue || '{}'), JSON.parse(event.newValue || '{}'));
    }
  });
  window.chrome = { runtime: { getURL: path => '/' + path }, storage: { local: {
    get: async keys => {
      failWidgetStorage('read', keys);
      const data = readStorage();
      if (typeof keys === 'string') return { [keys]: data[keys] };
      return Array.isArray(keys) ? Object.fromEntries(keys.map(key => [key, data[key]])) : data;
    },
    getKeys: async () => Object.keys(readStorage()),
    set: async value => {
      failWidgetStorage('write', Object.keys(value));
      const before = readStorage(), after = { ...before, ...value };
      localStorage.setItem(storageKey, JSON.stringify(after));
      publishStorage(before, after);
    },
    remove: async keys => {
      const before = readStorage(), after = { ...before };
      for (const key of [keys].flat()) delete after[key];
      localStorage.setItem(storageKey, JSON.stringify(after));
      publishStorage(before, after);
    },
  }, onChanged: { addListener: fn => listeners.add(fn), removeListener: fn => listeners.delete(fn) } } };
  const clone = x => JSON.parse(JSON.stringify(x));
  let counter = 0;
  const securities = [
    ['BMA', 12000, 10000, 'ARS', '2'], ['BBAR', 6000, 5800, 'ARS', '2'], ['GGAL', 11000, 10000, 'ARS', '2'], ['ALUA', 776, 780, 'ARS', '2'], ['TXAR', 724, 732, 'ARS', '2'],
    ['AL30', 70000, 69000, 'ARS', '2'], ['AL30D', 50, 50, 'USD', '2'], ['AL30C', 51, 50, 'EXT', '2'], ['AL30', 71000, 69000, 'ARS', '1'],
    ['GD30', 72000, 71000, 'ARS', '2'], ['PESOS - 7D', 40, 39, 'ARS', ''], ['PESOS - 1D', 35, 34, 'ARS', '']
  ].map(([symbolStr, lst, refp, currency, settlementType]) => ({ id: symbolStr + '-' + settlementType, symbol: settlementType === '1' ? symbolStr + ' CI' : symbolStr, symbolStr: settlementType === '1' ? symbolStr + ' CI' : symbolStr, marketId: 'bm', currency, settlementType, refData: { factor: 1 }, md: { lst, refp, seq: 1, lstdStr: new Date().toISOString() } }));
  for (const rate of securities.filter(s => s.symbolStr.startsWith('PESOS - '))) {
    rate.id = 'bm_MERV_PESOS_' + rate.symbolStr.slice('PESOS - '.length);
    rate.cfiCode = 'RPXXXX';
  }
  securities.push({ id: 'rx_DDF_DLR_SPOT', symbol: 'DLR/SPOT', symbolStr: 'DLR/SPOT', marketId: 'rx', currency: 'ARS', settlementType: null, cfiCode: 'MRIXXX', refData: { factor: 1 }, md: { lst: 1572.5, refp: 1565, seq: 1, lstdStr: new Date().toISOString(), refdStr: '2026-11-19' } });
  for (const [month, lst] of [['NOV26', 1600], ['DIC26', 1650]]) securities.push({ id: 'rx_DDF_DLR_' + month,
    symbol: 'DLR/' + month, symbolStr: 'DLR/' + month, marketId: 'rx', currency: 'ARS', settlementType: null, cfiCode: 'FXXXSX',
    refData: { factor: 1, totalAmountFactor: 1, contractMultiplier: 1000, roundLot: 1 }, md: { lst, refp: 1590, seq: 1, lstdStr: new Date().toISOString() } });
  securities.push({
    id: 'D30N6-2', symbol: 'D30N6', symbolStr: 'D30N6', marketId: 'bm', currency: 'ARS', settlementType: '2', refData: { factor: .01 },
    md: { lst: 125000, refp: 120000, seq: 1, lstdStr: new Date().toISOString() },
  });
  let ds;
  function nativeWidget(data, dashboard) {
    return { ...data, dashboard, key: data.component + '-' + (++counter),
      cols() { return this.w / 5; }, rows() { return this.h / 25; },
      calculateWidth(w) { return w * 5; }, calculateHeight(h) { return h * 25; } };
  }
  const clean = d => ({ id: d.id, name: d.name, layout: d.layout.map(({ component, x, y, w, h, settings, selectionCriteria }) => clone({ component, x, y, w, h, settings, selectionCriteria })) });
  const render = () => {
    const grid = document.querySelector('.GridLayout'), d = ds.currentDashboard;
    const wanted = new Set(d.layout.map(w => w.key));
    for (const slot of grid.children) if (!wanted.has(slot.dataset.key)) slot.remove();
    for (const w of d.layout) {
      let slot = [...grid.children].find(e => e.dataset.key === w.key);
      if (!slot) { slot = document.createElement('div'); slot.dataset.key = w.key; slot.className = 'DashboardGridItem DashboardGridItem-' + w.key; grid.append(slot); }
      Object.assign(slot.style, { position: 'absolute', left: w.x * 5 + 'px', top: w.y * 25 + 'px', width: w.w + 'px', height: w.h + 'px' });
      if (w.component === 'NativeControl' && !slot.firstChild) { const label = document.createElement('div'); label.textContent = 'Widget nativo de control'; label.style.border = '1px solid gray'; slot.append(label); }
    }
  };
  function hydrate(data) {
    let layout;
    const d = { id: data.id, name: data.name, width: 1600, cols: 320, rowHeight: 25, widgetsDicts: new Map(),
      get layout() { return layout; }, set layout(value) { layout = value; if (ds?.currentDashboard === this) render(); },
      onSave() { localStorage.setItem('ct-ratios-fixture-' + this.id, JSON.stringify(clean(this))); },
      addWidget(w) { this.widgetsDicts.set(w.key, w); this.layout = [...this.layout, w]; this.onSave(); },
      updateLayout(next) { for (const n of next) { const w = this.widgetsDicts.get(n.i); w.x = n.x; w.y = n.y; w.w = Math.ceil(n.w * 5); w.h = Math.ceil(n.h * 25); } render(); this.onSave(); }
    };
    layout = data.layout.map(w => nativeWidget(w, d)); layout.forEach(w => d.widgetsDicts.set(w.key, w)); return d;
  }
  const initial = id => ({ id, name: id, layout: [{ component: 'NativeControl', x: 0, y: 0, w: 400, h: 80, settings: { control: true }, selectionCriteria: { securities: [] } }] });
  const d = hydrate(JSON.parse(localStorage.getItem('ct-ratios-fixture-main') || 'null') || initial('main'));
  const alternate = hydrate(JSON.parse(localStorage.getItem('ct-ratios-fixture-alternate') || 'null') || initial('alternate'));
  ds = { currentDashboard: d, dashboards: [d, alternate], widgetsLimit: 20,
    createDashboard: hydrate,
    async getDashboard(id) { return hydrate(JSON.parse(localStorage.getItem('ct-ratios-fixture-' + id))); }
  };
  const marketDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit' });
  const sessionStart = Date.parse(marketDay.format(Date.now()) + 'T00:00:00-03:00');
  const historyEnd = Math.max(sessionStart, Math.floor(Date.now() / 60000) * 60000 - 60000);
  const refId = 'D30N6-2';
  let lagged = sessionStorage.getItem('ct-reference-history-lag') === '1';
  const moveReferenceTick = () => { securities.find(s => s.id === refId).md.lstdStr = new Date(historyEnd - 45 * 60000).toISOString(); };
  if (lagged) moveReferenceTick();
  const seriesCounts = {}, failedSeries = new Set();
  const dailySeriesCalls = [], failedDailySeries = new Set(), sparseDailySeries = new Set();
  const dayMs = 86400000;
  async function getDailySeries(id, from, to) {
    dailySeriesCalls.push({ id, from, to });
    if (failedDailySeries.has(id)) throw { response: { status: 401 } };
    const instrument = securities.find(s => s.id === id);
    const series = [];
    for (let day = from * 1000; day <= to * 1000; day += dayMs) {
      const date = new Date(day), i = day / dayMs;
      if (!date.getUTCDay() || date.getUTCDay() === 6 || id === 'AL30D-2' && i % 9 === 0 || sparseDailySeries.has(id) && i % 6 !== 0) continue;
      const phase = instrument.symbolStr.charCodeAt(instrument.symbolStr.length - 1);
      const close = instrument.md.refp * (1 + 0.018 * Math.sin(i * 0.14 + phase) + 0.006 * Math.cos(i * 0.7 + phase));
      series.push({ date, close });
    }
    return { series };
  }
  const socket = Object.assign(new EventTarget(), { readyState: 1 });
  let bookSequence = 1;
  window.mainStore = { dashboardStore: ds, securityStore: { securities, getSecurity: async id => securities.find(s => s.id === id) },
    profileStore: { activeAccount: 'SYNTHETIC' }, webSocketConnectionStatus: true, dmaWebSocket: { socket, addSubscription() {} },
    seriesStore: { getDailySeries, getIntradayTodaySeries(id) { return this.getIntradaySeries(id, sessionStart / 1000, Date.now() / 1000); },
      async getIntradaySeries(id, from, to) {
      seriesCounts[id] = (seriesCounts[id] || 0) + 1;
      if (failedSeries.has(id)) throw { response: { status: 401 } };
      const price = securities.find(s => s.id === id)?.md.lst;
      const bars = (end, start, sessionOffset = 0) => [4, 3, 2, 1, 0].map(offset => ({
        date: new Date(Math.max(start, end - offset * 300000)),
        close: price * (1 - offset * (id === 'AL30-2' ? 0.014 : 0.003) - (id === 'AL30-2' ? sessionOffset * 0.01 : 0)),
      }));
      const earlier = lagged ? [10, 4, 3, ...(id === refId ? [2] : []), 1].flatMap(daysAgo => {
        const start = sessionStart - daysAgo * dayMs;
        return bars(start + 16 * 3600000, start, daysAgo - 1);
      }) : [];
      const series = [
        ...earlier,
        ...(lagged && id === refId ? [] : bars(historyEnd, sessionStart)),
      ].filter(bar => +bar.date >= from * 1000 && +bar.date <= to * 1000);
      return { series };
    } } };
  window.ratiosFixture = {
    sessionStart,
    price(id, value) { const s = securities.find(s => s.id === id); s.md.lst = value; s.md.seq++; },
    bookTicks(levels) {
      const frames = levels.map(([id, bid, ask, size]) => ['M', id, ++bookSequence, size, bid, ask, size].join('|'));
      socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frames) }));
    },
    connected(value) { window.mainStore.webSocketConnectionStatus = value; },
    seriesCounts,
    dailySeriesCalls,
    failDailySeries(id, value) { if (value) failedDailySeries.add(id); else failedDailySeries.delete(id); },
    makeDailySeriesSparse(id) { sparseDailySeries.add(id); },
    failSeries(id, value) { if (value) failedSeries.add(id); else failedSeries.delete(id); },
    useEarlierReference() {
      lagged = true; sessionStorage.setItem('ct-reference-history-lag', '1'); moveReferenceTick();
      window.mainStore.seriesStore = { ...window.mainStore.seriesStore };
    },
    switchDashboard() { ds.currentDashboard = ds.currentDashboard === d ? alternate : d; render(); }
  };
  render();
}
// The A 3500 Playwright case imports the packaged worker. Only the Chrome APIs and the remote endpoint are simulated.
function installA3500() {
  const state = { calls: [], syncs: 0, permission: false, options: 0, fail: false, hold: null, listener: null };
  const extensionId = 'a3500-fixture';
  chrome.permissions = { contains: async () => state.permission };
  Object.assign(chrome.runtime, {
    id: extensionId,
    openOptionsPage: async () => { state.options++; },
    onMessage: { addListener: callback => { state.listener = callback; } },
    sendMessage: message => new Promise(resolve => {
      if (message.type === 'a3500:sync') state.syncs++;
      state.listener(message, { id: extensionId }, resolve);
    }),
  });
  window.fetch = async (url, options) => {
    const destination = new URL(url);
    if (destination.origin !== 'https://api.bcra.gob.ar' ||
      destination.pathname !== '/estadisticas/v4.0/monetarias/5' || options.credentials !== 'omit') {
      throw Error('Unexpected A 3500 fixture request');
    }
    const from = destination.searchParams.get('desde'), to = destination.searchParams.get('hasta');
    state.calls.push({ from, to });
    if (state.hold) await state.hold;
    if (state.fail) return new Response('', { status: 503 });
    const rows = [];
    for (let day = Date.parse(from); day <= Date.parse(to); day += 86400000) {
      const date = new Date(day);
      if (date.getUTCDay() > 0 && date.getUTCDay() < 6 && date.getUTCDate() !== 1) {
        rows.push({ fecha: date.toISOString().slice(0, 10), valor: 1512.34 });
      }
    }
    return new Response(JSON.stringify({ status: 200, metadata: { resultset: { count: rows.length } },
      results: [{ idVariable: 5, detalle: rows }] }));
  };
  window.a3500Fixture = state;
}

// Exercises the production content bootstrap and chart reader without a broker.
function installChart() {
  const id = decodeURIComponent(location.pathname.slice('/security/'.length));
  const instrument = window.mainStore.securityStore.securities.find(s => s.id === id);
  let sequence = 0, resolution = 'D', chartType = 2;
  const studies = new Map([
    ['default-ratio', { name: 'Ratio', inputs: { source: 'close', symbol2: 'OTHER' } }],
    ['default-compare', { name: 'Compare', inputs: { symbol: 'OTHER' } }],
    ['default-volume', { name: 'Volume', inputs: {} }],
  ]);
  let drawings = 1;
  const scale = () => { let mode = 2; return { getMode: () => mode, setMode(value) { mode = value; }, setAutoScale() {} }; };
  const mainScale = scale();
  const chart = {
    symbol: () => instrument.symbol, resolution: () => resolution, chartType: () => chartType,
    async setResolution(value) { resolution = value; }, setChartType(value) { chartType = value; },
    getSeries: () => ({ priceScale: () => mainScale, changePriceScale() {} }),
    getAllStudies: () => [...studies].map(([id, s]) => ({ id, name: s.name })),
    getStudyById(id) { const s = studies.get(id); return {
      getInputValues: () => Object.entries(s.inputs).map(([id, value]) => ({ id, value })),
      priceScale: () => s.scale, changePriceScale(value) { s.scalePosition = value; },
      setVisible(value) { s.visible = value; }, applyOverrides(value) { s.overrides = value; },
      paneIndex: () => s.pane,
      unmergeDown() {
        const nextPane = s.pane + 1;
        for (const other of studies.values()) if (other.pane >= nextPane) other.pane++;
        s.pane = nextPane;
        s.scalePosition = undefined;
      },
    }; },
    async createStudy(name, overlay, lock, inputs, overrides, options) {
      const id = String(++sequence), pane = overlay ? 0 : 1;
      studies.set(id, { name, inputs, scalePosition: options?.priceScale, overrides, scale: scale(), pane }); return id;
    },
    removeEntity(id) { studies.delete(id); },
    removeAllStudies() { studies.clear(); }, removeAllShapes() { drawings = 0; },
  };
  const container = document.getElementById('tv_chart_container');
  const panel = document.createElement('div');
  panel.className = 'SecurityPanel-TradingView';
  container.before(panel);
  panel.append(container);
  container.__reactFiberFixture = { stateNode: { props: { security: instrument }, widget: { activeChart: () => chart, getStudiesList: () => ['Ratio', 'Overlay'] } } };
  window.ratioChartFixture = { chart, snapshot: () => ({ symbol: chart.symbol(), resolution, chartType, mainMode: mainScale.getMode(), drawings,
    studies: [...studies.values()].map(s => ({ name: s.name, inputs: s.inputs, scalePosition: s.scalePosition, overrides: s.overrides, pane: s.pane, scaleMode: s.scale?.getMode() })) }) };
}
const server = createServer((request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  const path = url.pathname.slice(1), a3500 = url.searchParams.get('a3500') === '1';
  const bootstrap = a3500 && a3500Worker
    ? `<script>(${installA3500.toString()})();</script><script type="module">import '/${a3500Worker}'; await import('/${main}');</script>`
    : `<script type="module" src="/${main}"></script>`;
  if (path === 'fixture' || path.startsWith('security/')) {
    response.setHeader('Content-Security-Policy', "default-src 'self'; connect-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:");
    response.setHeader('Content-Type', 'text/html; charset=utf-8');
    response.end(`<!doctype html><html lang="es" data-theme="${theme.attribute}"><meta charset="utf-8"><title>Ratios · DATOS SIMULADOS</title>${styles}${theme.style}<style>.DirectAccessBar{width:40px}.WidgetsComponentsPopoverList{width:280px}.WidgetsComponentsPopoverList .WidgetComponentCard{display:flex}</style><body style="font:14px Arial"><h1>Ratios · DATOS SIMULADOS · Sin conexión a broker</h1><p>Versión: 4.24.4</p><nav class="DirectAccessBar"></nav><div id="tv_chart_container"></div><div class="DashboardGridItem"><div class="SecurityCardWidget"><header class="NewWidgetHeader"><a href="/security/AL30-2">AL30</a><div class="SingleWidgetHeaderButtons"></div></header></div></div><div class="CustomDashboard"><div class="WidgetsComponentsPopoverList"></div><div class="GridLayout" style="position:relative;height:1200px"></div></div><script>(${install.toString()})();${path.startsWith('security/') ? `(${installChart.toString()})();` : ''}</script>${bootstrap}</body></html>`); return;
  }
  if (!files.includes(path)) { response.writeHead(404); response.end(); return; }
  response.setHeader('Content-Type', path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'application/octet-stream');
  response.end(readFileSync(join(dist, path)));
});
server.listen(0, '127.0.0.1', () => console.log('Ratios fixture: http://127.0.0.1:' + server.address().port + '/fixture'));
