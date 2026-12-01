// Production bundle against the loopback Ratios fixture only.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url())) throw Error('The offline ratios fixture is required');
  const checks = [];
  const assert = (ok, detail) => { if (!ok) throw Error(detail); checks.push(detail); };
  await page.setViewportSize({ width: 1440, height: 1600 });
  const recordQuotes = () => {
    window.intradayQuoteRequests = [];
    window.addEventListener('message', event => {
      if (event.source === window && event.origin === location.origin && event.data?.kind === 'request' &&
          event.data.method === 'ratioIntradayQuotes') {
        window.intradayQuoteRequests.push({ ids: [...event.data.params.ids].sort(), at: performance.now() });
      }
    });
  };
  await page.evaluate(recordQuotes);
  const add = page.getByRole('button', { name: 'Grafico intradiario de ratio - ChuchoTriz', exact: true });
  const widgets = page.locator('.ct-intraday-widget');
  const legend = widgets.locator('.ct-intraday-legend strong');
  const chartCount = 4;
  for (let index = 0; index < chartCount; index++) {
    await add.click();
    await widgets.nth(index).locator('svg[role="img"]').waitFor();
  }
  const countReads = () => page.evaluate(() => window.intradayQuoteRequests.length);
  const readsDuring = async ms => {
    const start = await countReads();
    await page.waitForTimeout(ms);
    return await countReads() - start;
  };
  const total = await readsDuring(5400);
  assert(total >= 2 && total <= 4, 'Four identical charts share one poll every two seconds (' + total + ' reads)');

  const beforeToggling = await countReads();
  await page.waitForFunction(count => window.intradayQuoteRequests.length > count, beforeToggling);
  const lastWidget = widgets.last();
  const setLastVisible = visible => lastWidget.evaluate((widget, shown) => {
    widget.closest('[data-ct-ratios-slot]').style.display = shown ? '' : 'none';
  }, visible);
  for (let n = 0; n < 3; n++) {
    await setLastVisible(false);
    await page.waitForTimeout(160);
    await setLastVisible(true);
    await page.waitForTimeout(160);
  }
  await page.waitForFunction(count => window.intradayQuoteRequests.length >= count + 2, beforeToggling);
  const gaps = await page.evaluate(count => window.intradayQuoteRequests.slice(count + 1).map(({ at }, index) =>
    at - window.intradayQuoteRequests[count + index].at), beforeToggling);
  assert(gaps.every(gap => gap >= 1800), 'Revealing one chart does not restart a group that is already polling');

  await page.evaluate(() => { document.querySelector('.GridLayout').style.display = 'none'; });
  await page.waitForTimeout(400);
  assert(await readsDuring(4500) === 0, 'Hiding every chart stops the shared quote poll');
  await page.evaluate(() => {
    const send = window.postMessage;
    let heldId, release;
    window.quoteReply = { held: false, retired: false, delivered: false, restore() { window.postMessage = send; release?.(); } };
    window.addEventListener('message', event => {
      if (heldId && event.source === window && event.data?.id === heldId && event.data.kind === 'response') {
        window.quoteReply.delivered = true;
      }
    });
    window.postMessage = function (message, ...args) {
      if (!heldId && message?.kind === 'request' && message.method === 'ratioIntradayQuotes') heldId = message.id;
      if (heldId && message?.id === heldId && message.kind === 'response') {
        release = () => send.call(window, message, ...args);
        window.quoteReply.held = true;
        return;
      }
      if (heldId && message?.id === heldId && message.kind === 'retire') window.quoteReply.retired = true;
      return send.call(window, message, ...args);
    };
    document.querySelector('.GridLayout').style.display = '';
  });
  try {
    await page.waitForFunction(() => window.quoteReply.held);
    await page.evaluate(() => { document.querySelector('.GridLayout').style.display = 'none'; });
    await page.waitForFunction(() => window.quoteReply.retired);
    await page.evaluate(() => {
      window.ratiosFixture.price('AL30-2', 71000);
      document.querySelector('.GridLayout').style.display = '';
    });
    await page.waitForFunction(() => {
      const values = [...document.querySelectorAll('.ct-intraday-widget .ct-intraday-legend strong')];
      return values.length === 4 && values.every(value => value.textContent === '1.420,00');
    });
    checks.push('Revealed charts refresh without waiting for a retired quote response');
  } finally {
    await page.evaluate(() => window.quoteReply.restore());
  }
  await page.waitForFunction(() => window.quoteReply.delivered);
  const shown = await legend.allTextContents();
  assert(shown.length === 4 && shown.every(value => value === '1.420,00'), 'All four charts keep the fresh price when the retired response returns');

  await lastWidget.getByRole('button', { name: 'Configurar instrumentos A y B', exact: true }).click();
  const editor = lastWidget.getByRole('form', { name: 'Instrumentos del dólar intradiario', exact: true });
  const input = editor.getByRole('combobox', { name: 'Instrumento B', exact: true });
  await input.fill('AL30C');
  await input.press('Tab');
  await input.locator('..').locator('small[title="AL30C-2"]').waitFor();
  await editor.getByRole('button', { name: 'Guardar', exact: true }).click();
  await lastWidget.getByRole('img', { name: 'Gráfico intradiario de CCL AL30' }).waitFor();
  await page.evaluate(() => window.intradayQuoteRequests.splice(0));
  await page.waitForFunction(() => ['AL30D-2', 'AL30C-2'].every(id =>
    window.intradayQuoteRequests.some(({ ids }) => ids.length === 2 && ids.includes('AL30-2') && ids.includes(id))));
  assert((await legend.allTextContents()).filter(value => value === '1.420,00').length === 3,
    'Changing one chart keeps the other quotes intact and starts a separate group');

  await page.addInitScript(recordQuotes);
  await page.addInitScript(() => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
    let readerLoads = 0;
    Object.defineProperty(HTMLScriptElement.prototype, 'src', {
      ...descriptor,
      set(value) {
        // Give the chart reader a separate URL so it cannot reuse the dashboard script response.
        const delay = value.endsWith('/ratios-reader.js') && ++readerLoads === 2;
        descriptor.set.call(this, delay ? value + '?chart=delayed' : value);
      },
    });
  });
  let release;
  const beforeChartReader = new Promise(resolve => { release = resolve; });
  const readerUrl = /\/ratios-reader\.js\?chart=delayed$/;
  const delayChartReader = async route => {
    await beforeChartReader;
    await route.continue();
  };
  await page.route(readerUrl, delayChartReader);
  try {
    const chartRequested = page.waitForRequest(readerUrl);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await chartRequested;
    await page.evaluate(() => { document.querySelector('.GridLayout').style.display = 'none'; });
    await page.waitForTimeout(400);
    const chartLoaded = page.waitForResponse(readerUrl);
    release();
    await chartLoaded;
    await page.waitForTimeout(2500);
    assert(await countReads() === 0, 'A reader that finishes loading after all charts hide sends no quotes');
  } finally {
    release();
    await page.unroute(readerUrl, delayChartReader);
  }
  await page.evaluate(() => {
    const send = window.postMessage;
    const groups = new Set();
    window.restoreQuoteDispatch = () => { window.postMessage = send; };
    // Only let the first quote through for each group. Every initially visible
    // chart should have joined before that quote was dispatched.
    window.postMessage = function (message, ...args) {
      if (message?.kind === 'request' && message.method === 'ratioIntradayQuotes') {
        const key = JSON.stringify(message.params.ids);
        if (groups.has(key)) return;
        groups.add(key);
      }
      return send.call(window, message, ...args);
    };
    document.querySelector('.GridLayout').style.display = '';
  });
  try {
    await page.waitForFunction(() => document.querySelectorAll('.ct-intraday-widget svg[role="img"]').length === 4);
    checks.push('The delayed reader updates all charts in each group from their first dispatched quote');
  } finally {
    await page.evaluate(() => window.restoreQuoteDispatch());
  }

  // The Playwright clock applies to the shared context, including Matriz tabs.
  const origin = new URL(page.url()).origin;
  try {
    await page.evaluate(() => localStorage.removeItem('ct-ratios-fixture-main'));
    await page.reload();
    await page.evaluate(fixtureOrigin => {
      if (location.origin !== fixtureOrigin || location.pathname !== '/fixture') throw Error('The offline ratios fixture is required');
      const NativeDate = window.Date;
      let time = NativeDate.parse('2026-12-01T18:11:00Z');
      const ms = window.mainStore;
      const ids = ['AL30-2', 'AL30D-2'];
      const missing = Date.parse('2026-12-01T18:10:00Z');
      const right = missing + 300000;
      const point = (at, close) => ({ date: new Date(at), close });
      const quotes = (id, at, lst) => {
        const md = ms.securityStore.securities.find(security => security.id === id).md;
        Object.assign(md, { lstdStr: new Date(at).toISOString(), lst, seq: md.seq + 1 });
      };
      let release;
      const historicalReply = new Promise(resolve => { release = resolve; });
      window.mepGapFixture = {
        reads: [],
        advanceQuotes() {
          time = NativeDate.parse('2026-12-01T18:16:00Z');
          quotes(ids[0], right, 83000);
          quotes(ids[1], right, 50);
        },
        restoreClock() { window.Date = NativeDate; },
        release,
      };
      quotes(ids[0], missing, 82200);
      quotes(ids[1], missing - 300000, 50);
      ms.seriesStore.getIntradaySeries = async (id, from, to) => {
        window.mepGapFixture.reads.push({ id, from, to });
        const a = id === ids[0];
        if (from === missing / 1000) {
          await historicalReply;
          return { series: [point(missing + 60000, a ? 82500 : 50)] };
        }
        return { series: [point(missing - 600000, a ? 80000 : 50), point(missing - 300000, a ? 82000 : 50)] };
      };
      window.Date = new Proxy(NativeDate, {
        construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [time], newTarget),
        apply: target => new target(time).toString(),
        get: (target, key, receiver) => key === 'now' ? () => time : Reflect.get(target, key, receiver),
      });
    }, origin);
    await page.waitForFunction(() => document.querySelectorAll('.ct-intraday-widget').length === 0);
    await add.click();
    const mepPath = widgets.locator('svg .ct-intraday-line-ratio path');
    await mepPath.waitFor();
    const pathCounts = () => mepPath.evaluate(path => (path.getAttribute('d').match(/M/g) ?? []).length);
    assert(await pathCounts() === 1, 'The open interval does not break the initial plot');
    const beforeClose = await countReads();
    await page.waitForFunction(count => window.intradayQuoteRequests.length > count, beforeClose);
    assert(await page.evaluate(() => window.mepGapFixture.reads.length === 2),
      'The widget waits for the incomplete interval to close');
    const firstPlot = await mepPath.elementHandle();
    try {
      await page.evaluate(() => window.mepGapFixture.advanceQuotes());
      await page.waitForFunction(() => document.querySelector('.ct-intraday-widget svg .ct-intraday-line-ratio path')
        ?.getAttribute('d').match(/M/g).length === 2);
      await page.waitForFunction(() => window.mepGapFixture.reads.length === 4);
      const ranges = await page.evaluate(() => window.mepGapFixture.reads.slice(2));
      assert(ranges.every(({ from, to }) => from === Date.parse('2026-12-01T18:10:00Z') / 1000 && to - from === 299),
        'The cut triggers one five-minute historical range per leg');
    } finally {
      await page.evaluate(() => window.mepGapFixture.release());
    }
    await page.waitForFunction(path => (path.getAttribute('d').match(/M/g) ?? []).length === 1, firstPlot);
    assert(await firstPlot.evaluate(path => path.isConnected && path.getAttribute('d').match(/L/g).length === 3),
      'The same plot reconnects its line when the missing closes arrive');
    assert((await legend.textContent()) === '1.660,00', 'Recovery keeps the latest live MEP price');
  } finally {
    await page.evaluate(() => window.mepGapFixture?.restoreClock()).catch(() => {});
  }
  return { checks };
}
