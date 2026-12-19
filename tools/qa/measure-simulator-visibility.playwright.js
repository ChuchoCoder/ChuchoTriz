// Offline preview-free fixture, in the shared Playwright profile.
async (shared, { before, after, optionCount, reverse = false, theme = 'dark', recovery = false }) => {
  const rate = 4, sampleMs = 6200;
  if (![23, 92].includes(optionCount)) throw Error('Use 23 or 92 options.');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

  async function measure(url, candidate) {
    const fixture = new URL(url);
    if (fixture.protocol !== 'http:' || fixture.hostname !== '127.0.0.1' || fixture.pathname !== '/fixture' ||
        fixture.search !== '?scenario=regression') throw Error('Use the offline regression fixture.');
    const page = await shared.context().newPage();
    let other, session, override = false;
    const errors = [];
    try {
      session = await page.context().newCDPSession(page);
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort());
      await session.send('Network.enable');
      await session.send('Network.setBlockedURLs', { urls: ['ws://*', 'wss://*'] });
      await session.send('Emulation.setFocusEmulationEnabled', { enabled: false });
      await session.send('Emulation.setCPUThrottlingRate', { rate });
      await session.send('Performance.enable');
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.emulateMedia({ colorScheme: theme });
      other = await shared.context().newPage();
      async function visibility(hidden) {
        await (hidden ? other : page).bringToFront();
        override = await page.evaluate(wanted => {
          const hadOverride = Object.hasOwn(document, 'hidden');
          if (hadOverride) {
            delete document.hidden;
            delete document.visibilityState;
          }
          const force = document.hidden !== wanted;
          if (force) {
            Object.defineProperty(document, 'hidden', { configurable: true, value: wanted });
            Object.defineProperty(document, 'visibilityState', { configurable: true, value: wanted ? 'hidden' : 'visible' });
          }
          if (force || hadOverride) document.dispatchEvent(new Event('visibilitychange'));
          return force;
        }, hidden) || override;
      }
      await page.goto(fixture.href, { waitUntil: 'domcontentloaded' });
      await visibility(false);
      await page.evaluate(({ count, theme }) => {
        if (getComputedStyle(document.documentElement).colorScheme !== theme) throw Error('Unexpected fixture theme');
        const market = window.mainStore, store = market.securityStore;
        const template = store.options.find(option => option.cfiCode === 'OCASPS');
        const options = Array.from({ length: count }, (_, i) => ({
          ...template, id: 'BENCH-' + String(i).padStart(3, '0'), symbolStr: 'BENCH CALL ' + i,
          refData: { ...template.refData, strikePrice: 90 + i },
          md: { ...template.md, bid: 9, ask: 10, lst: 10, seq: 10 },
        }));
        const byId = new Map([...store.underlyingsForMatrix, ...options].map(security => [security.id, security]));
        const state = window.simulatorVisibilityBench = {
          counts: { catalog: 0, snapshot: 0, caucion: 0 }, ids: new Set(), topics: new Set(), hold: false,
          setPrice(price, seq) {
            Object.assign(options[0].md, { lst: price, bid: price - 1, ask: price, seq: seq ?? options[0].md.seq + 1 });
          },
        };
        store.options = options;
        store.getSecurity = async id => {
          const security = byId.get(id);
          if (state.hold && id === options[0].id) {
            state.hold = false;
            const previous = { ...security, md: { ...security.md } };
            await new Promise(resolve => { state.release = resolve; });
            return previous;
          }
          return security;
        };
        market.dmaWebSocket.socket = {};
        market.dmaWebSocket.addSubscription = (_topic, ids) => ids.forEach(id => state.topics.add(id));
        window.addEventListener('message', event => {
          const { data } = event;
          if (event.source !== window || event.origin !== location.origin || data?.kind !== 'request' ||
              !data.channel?.startsWith('chuchotriz-options-market-reader.js-') || !Object.hasOwn(state.counts, data.method)) return;
          state.counts[data.method]++;
          if (data.method === 'snapshot') {
            for (const id of data.params.ids) if (id.startsWith('BENCH-')) state.ids.add(id);
          }
        });
        window.addEventListener('message', event => {
          const { data } = event;
          if (event.source === window && event.origin === location.origin && data?.kind === 'response' &&
              data.channel?.startsWith('chuchotriz-options-market-reader.js-') && data.result?.instruments) {
            state.reconnectReads?.push(data.result.instruments['BENCH-000']?.ask?.price);
          }
        });
      }, { count: optionCount, theme });
      const menu = page.getByRole('link', { name: 'Configuración (ChuchoTriz)', exact: true });
      const simulator = page.getByRole('button', { name: 'Simulador de opciones', exact: true });
      const open = async () => { await menu.click(); await simulator.click(); };
      await open();
      const selector = 'button[aria-label="Comprar BENCH CALL 0 en simulación"]';
      const quote = price => page.waitForFunction(({ selector, price }) => {
        const button = document.querySelector(selector);
        const formatted = '$ ' + price.toLocaleString('es-AR');
        return button && !button.disabled && button.querySelector('.ct-opt-quote-value')?.textContent.trim() === formatted;
      }, { selector, price }, { polling: 30, timeout: 14000 }).catch(async error => {
        const state = await page.evaluate(selector => ({
          hidden: document.hidden,
          displayed: document.querySelector(selector)?.textContent,
          issue: document.querySelector('.ct-sim-chain-notice')?.textContent,
          counts: window.simulatorVisibilityBench?.counts,
        }), selector);
        throw Error('Expected ask ' + price + '. ' + JSON.stringify(state) + ' ' + error.message);
      });
      await quote(10);
      await page.waitForFunction(count => window.simulatorVisibilityBench.ids.size === count,
        optionCount, { polling: 50, timeout: 12000 });

      const sample = async () => {
        const counts = await page.evaluate(() => ({ ...window.simulatorVisibilityBench.counts, hidden: document.hidden }));
        const { metrics } = await session.send('Performance.getMetrics');
        return { counts, metrics: Object.fromEntries(metrics.map(({ name, value }) => [name, value])) };
      };
      const delta = (start, end) => {
        const counts = Object.fromEntries(['catalog', 'snapshot', 'caucion'].map(key => [key, end.counts[key] - start.counts[key]]));
        const ms = name => Number(((end.metrics[name] - start.metrics[name]) * 1000).toFixed(2));
        return { counts, scriptMs: ms('ScriptDuration'), mainMs: ms('TaskDuration') };
      };
      await visibility(true);
      // Allow a previously dispatched request to finish before counting background polling.
      await wait(500);
      const start = await sample();
      await wait(sampleMs);
      const end = await sample();
      const background = delta(start, end);
      if (!start.counts.hidden || !end.counts.hidden || (candidate && Object.values(background.counts).some(Boolean))) {
        throw Error('Unexpected background sample: ' + JSON.stringify(background.counts));
      }
      await page.evaluate(() => window.simulatorVisibilityBench.setPrice(17));
      const wake = Date.now();
      await visibility(false);
      await quote(17);
      const resumedMs = Date.now() - wake;
      const checks = ['The displayed ask updates to 17 after returning to the tab'];
      let foreground;
      if (!recovery) {
        const activeStart = await sample();
        await wait(sampleMs);
        const activeEnd = await sample();
        foreground = delta(activeStart, activeEnd);
        if (activeStart.counts.hidden || activeEnd.counts.hidden || !foreground.counts.snapshot) {
          throw Error('Expected recurring visible reads.');
        }
      }

      if (candidate && recovery) {
        await page.evaluate(() => { window.simulatorVisibilityBench.hold = true; });
        await page.waitForFunction(() => typeof window.simulatorVisibilityBench.release === 'function', null, { polling: 40, timeout: 10000 });
        await visibility(true);
        await page.evaluate(() => window.simulatorVisibilityBench.setPrice(23, 1000));
        await visibility(false);
        // The old call remains blocked until the new chain is visible.
        await quote(23);
        await page.evaluate(() => window.simulatorVisibilityBench.release());
        await wait(250);
        await quote(23);
        checks.push('A stalled native quote and its late response cannot block the fresh chain');

        await visibility(true);
        await page.evaluate(() => { window.mainStore.webSocketConnectionStatus = false; });
        await visibility(false);
        await page.locator('.ct-sim-chain-notice').filter({ hasText: /Market data desconectado/ }).waitFor({ timeout: 10000 });
        const replaceSocket = () => page.evaluate(() => {
          const market = window.mainStore, state = window.simulatorVisibilityBench;
          state.topics.clear();
          state.reconnectReads = [];
          market.dmaWebSocket.socket = {};
          market.webSocketConnectionStatus = true;
        });
        const checkReconnection = async (price, seq) => {
          // The store initially exposes the previous socket's book and high sequence.
          await page.waitForFunction(batches => window.simulatorVisibilityBench.reconnectReads.length >= batches,
            Math.ceil(optionCount / 23), { polling: 30, timeout: 14000 });
          if (await page.evaluate(() => window.simulatorVisibilityBench.reconnectReads.some(Number.isFinite))) {
            throw Error('The reader advertised the previous socket’s retained quote.');
          }
          await page.evaluate(({ price, seq }) => window.simulatorVisibilityBench.setPrice(price, seq), { price, seq });
          await quote(price);
          if (!await page.evaluate(() => window.simulatorVisibilityBench.topics.has('book.BENCH-000'))) {
            throw Error('The chain did not register the book again on reconnection.');
          }
        };
        await replaceSocket();
        await checkReconnection(29, 1);
        checks.push('After reading the retained book, the chain still accepts the first fresh quote with a lower sequence');
        await visibility(true);
        await replaceSocket();
        await visibility(false);
        await checkReconnection(31, 0);
        checks.push('Returning after a reconnect while hidden also waits for the fresh book');

        await page.getByRole('button', { name: 'Volver a Matriz', exact: true }).click();
        await page.evaluate(() => window.simulatorVisibilityBench.setPrice(35));
        await open();
        await quote(35);
        checks.push('Reopening the tool in Matriz also refreshes the displayed ask');
      }
      if (errors.length) throw Error(errors.join(' / '));
      return { ...background, foreground, resumedMs, override, checks };
    } finally {
      await session?.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {});
      await session?.detach().catch(() => {});
      await other?.close();
      await page.close();
    }
  }
  const samples = {};
  const order = recovery ? ['after'] : reverse ? ['after', 'before'] : ['before', 'after'];
  for (const key of order) samples[key] = await measure(key === 'before' ? before : after, key === 'after');
  return { rate, optionCount, hiddenMs: sampleMs, ...samples };
}
