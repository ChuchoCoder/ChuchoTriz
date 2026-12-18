// Runs against the packaged Monitor in the offline Ratios fixture.
async (shared, { before, after, pairs, reverse = false }) => {
  const rate = 4;
  const catalogSize = 10000;
  const rounds = 4;
  if (![12, 75].includes(pairs)) throw Error('Use 12 or 75 pairs.');

  async function measure(url) {
    const fixture = new URL(url);
    if (fixture.protocol !== 'http:' || fixture.hostname !== '127.0.0.1' || fixture.pathname !== '/fixture' || fixture.search) {
      throw Error('Use the offline Ratios fixture.');
    }
    const page = await shared.context().newPage();
    let session;
    try {
      session = await page.context().newCDPSession(page);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => new URL(route.request().url()).origin === fixture.origin ? route.continue() : route.abort());
      await session.send('Network.enable');
      await session.send('Network.setBlockedURLs', { urls: ['ws://*', 'wss://*'] });
      await session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await session.send('Emulation.setCPUThrottlingRate', { rate });
      await session.send('Performance.enable');
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.goto(fixture.href, { waitUntil: 'domcontentloaded' });
      await page.bringToFront();
      await page.evaluate(async ({ size, pairs }) => {
        const salt = 'a'.repeat(64), account = window.mainStore.profileStore.activeAccount;
        const bytes = new TextEncoder().encode(JSON.stringify([salt, location.origin, account]));
        const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        const scope = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('');
        const securities = Array.from({ length: size }, (_, i) => ({
          id: 'SYN-' + i, symbolStr: 'T' + i, marketId: 'bm', currency: 'ARS', settlementType: '2', cfiCode: 'ESXXXX',
          md: { lst: 100 + i, refp: 95 + i, seq: 1, bid: 99 + i, ask: 101 + i, bsz: 50, asz: 50 },
        }));
        const byId = new Map(securities.map(security => [security.id, security]));
        const topics = new Set();
        window.mainStore.securityStore.securities = securities;
        window.mainStore.securityStore.getSecurity = async id => byId.get(id);
        window.mainStore.dmaWebSocket.addSubscription = (_topic, ids) => ids.forEach(id => topics.add(id));
        const instrument = offset => {
          const native = securities[Math.floor(offset * size / (pairs * 2))];
          return { id: native.id, symbol: native.symbolStr, market: 'bm', currency: 'ARS', settlement: '2', cfi: 'ESXXXX', quantityUnit: 'nominales' };
        };
        const watch = Array.from({ length: pairs }, (_, i) => ({ id: 'pair-' + i, a: instrument(i * 2), b: instrument(i * 2 + 1) }));
        await chrome.storage.local.set({
          ['OptionsPositionSaltV1:' + location.origin]: salt,
          ['RatioOperationsV1:' + scope]: { schema: 2, revision: crypto.randomUUID(), watchDefaults: 1, watch, operations: [] },
        });
        const state = window.monitorQuoteBench = { samples: [], pending: new Map(), topics, measuring: false, serial: 0 };
        window.addEventListener('message', event => {
          const { data } = event;
          if (event.source !== window || event.origin !== location.origin || !data?.channel?.startsWith('chuchotriz-ratio-operations-reader.js-')) return;
          if (data.kind === 'request' && data.method === 'ratioQuotes') {
            if (state.measuring) {
              const security = byId.get(data.params.ids[0]);
              security.md.lst = 150 + ++state.serial;
              security.md.seq++;
            }
            state.pending.set(data.id, { at: performance.now(), ids: data.params.ids });
          } else if (data.kind === 'response' && state.pending.has(data.id)) {
            const request = state.pending.get(data.id);
            state.pending.delete(data.id);
            state.samples.push({ ids: request.ids, ms: performance.now() - request.at, quotes: data.result?.instruments, error: data.error });
          }
        });
      }, { size: catalogSize, pairs });
      await page.getByRole('link', { name: 'Configuración (ChuchoTriz)', exact: true }).click();
      await page.getByRole('button', { name: 'Ratios', exact: true }).click();
      const requestsPerRound = Math.ceil(pairs * 2 / 100);
      const expected = requestsPerRound * rounds;
      await page.waitForFunction(({ pairs, requestsPerRound }) => !document.hidden &&
        document.querySelectorAll('.ro-monitor-table tr[data-row-id]').length === pairs &&
        window.monitorQuoteBench.samples.length >= requestsPerRound,
      { pairs, requestsPerRound }, { polling: 30, timeout: 15000 });

      const metrics = async () => {
        const { metrics } = await session.send('Performance.getMetrics');
        return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
      };
      const start = await metrics();
      await page.evaluate(() => {
        window.monitorQuoteBench.samples.length = 0;
        window.monitorQuoteBench.measuring = true;
      });
      await page.waitForFunction(expected => window.monitorQuoteBench.samples.length >= expected,
        expected, { polling: 20, timeout: 16000 });
      const end = await metrics();
      const data = await page.evaluate(expected => {
        const { samples, topics } = window.monitorQuoteBench;
        return { samples: samples.slice(0, expected), topics: [...topics].sort(), visible: !document.hidden };
      }, expected);
      if (errors.length || !data.visible || data.samples.some(sample => sample.error || !sample.quotes || sample.ids.length !== Object.keys(sample.quotes).length)) {
        throw Error('The Monitor benchmark did not finish with current quotes. ' + JSON.stringify(errors));
      }
      const perRound = data.samples.filter((_, i) => i % requestsPerRound === 0).map((_, i) =>
        data.samples.slice(i * requestsPerRound, (i + 1) * requestsPerRound).reduce((sum, sample) => sum + sample.ms, 0));
      const ms = name => Number(((end[name] - start[name]) * 1000).toFixed(2));
      return { scriptMs: ms('ScriptDuration'), mainThreadMs: ms('TaskDuration'), seconds: end.Timestamp - start.Timestamp,
        perRound, payload: data.samples.map(({ ids, quotes }) => ({ ids, quotes })), topics: data.topics };
    } finally {
      await session?.send('Emulation.setCPUThrottlingRate', { rate: 1 }).catch(() => {});
      await session?.detach().catch(() => {});
      await page.close();
    }
  }

  const results = {};
  for (const key of reverse ? ['after', 'before'] : ['before', 'after']) {
    results[key] = await measure(key === 'before' ? before : after);
  }
  if (JSON.stringify(results.before.payload) !== JSON.stringify(results.after.payload) ||
      JSON.stringify(results.before.topics) !== JSON.stringify(results.after.topics) || results.before.topics.length !== 4 * pairs) {
    throw Error('The builds produced different quotes or subscriptions.');
  }
  const summary = ({ payload, topics, ...result }) => ({ ...result, requests: payload.length, subscriptions: topics.length });
  return { rate, catalogSize, pairs, rounds, matched: true, before: summary(results.before), after: summary(results.after) };
}
