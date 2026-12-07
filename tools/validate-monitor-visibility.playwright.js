// Packaged Monitor in two tabs on the offline Ratios fixture.
async foreground => {
  const url = new URL(foreground.url());
  if (url.hostname !== '127.0.0.1' || url.pathname !== '/fixture' || url.search) throw Error('Use the offline Ratios fixture.');
  const context = foreground.context(), browser = await context.browser().newBrowserCDPSession();
  const foregroundSession = await context.newCDPSession(foreground);
  const { targetInfo: foregroundTarget } = await foregroundSession.send('Target.getTargetInfo');
  const { windowId: foregroundWindow } = await browser.send('Browser.getWindowForTarget', { targetId: foregroundTarget.targetId });
  await foregroundSession.detach();
  const opened = context.waitForEvent('page', { timeout: 12000 });
  const target = await browser.send('Target.createTarget', { url: 'about:blank', newWindow: true });
  const page = await opened, session = await context.newCDPSession(page);
  const { targetInfo } = await session.send('Target.getTargetInfo');
  const { windowId } = await browser.send('Browser.getWindowForTarget', { targetId: target.targetId });
  await session.send('Emulation.setFocusEmulationEnabled', { enabled: false });
  const show = async () => {
    await browser.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
    await browser.send('Target.activateTarget', { targetId: target.targetId });
  };
  const hide = async () => {
    // The debugger can report two selected tabs as visible. Minimize only the
    // dedicated test window to exercise the real browser visibility event.
    await browser.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } });
    await foreground.bringToFront();
    await page.waitForFunction(() => document.hidden, null, { polling: 100 });
  };
  try {
    if (targetInfo.targetId !== target.targetId || windowId === foregroundWindow) throw Error('Expected a dedicated Monitor test window');
    const scheme = await foreground.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ colorScheme: scheme });
    await page.route('**/*', route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.routeWebSocket('**/*', socket => socket.close());
    const checks = [], assert = (value, detail) => { if (!value) throw Error(detail); checks.push(detail); };
    await page.addInitScript(() => {
      window.monitorVisibility = { context: 0, quotes: 0, watches: 0, ended: 0 };
      const watchRequests = new Set();
      window.addEventListener('message', ({ source, origin, data }) => {
        if (source !== window || origin !== location.origin || !data?.channel?.startsWith('chuchotriz-ratio-operations-reader.js-')) return;
        const state = window.monitorVisibility;
        if (data.kind === 'request') {
          if (data.method === 'ratioContext') state.context++;
          if (data.method === 'ratioQuotes') state.quotes++;
          if (data.method === 'ratioWatchAlerts') watchRequests.add(data.id);
        }
        if (data.kind === 'response' && watchRequests.delete(data.id) && data.result === true) state.watches++;
        if (data.kind === 'ratioAlertEnded') state.ended++;
      });
    });
    await show();
    await page.goto(url.href, { waitUntil: 'domcontentloaded' });
    await show();
    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)', exact: true }).click();
    await page.getByRole('button', { name: 'Ratios', exact: true }).click();
    const table = page.locator('.ro-monitor-table');
    const row = table.getByRole('row').filter({ has: page.getByText('BMA/GGAL', { exact: true }) });
    const price = row.locator('td[title^="Última operación A:"]');
    const detection = page.getByRole('switch', { name: 'Detectar saltos intradiarios', exact: true });
    const notice = page.getByRole('complementary', { name: 'Aviso de salto intradiario', exact: true });
    const marker = row.getByRole('button', { name: 'Ver alerta de BMA/GGAL', exact: true });
    const readCounts = () => page.evaluate(() => ({ ...window.monitorVisibility }));
    await page.waitForFunction(() => window.monitorVisibility.quotes >= 2, null, { polling: 100, timeout: 12000 }).catch(async error => {
      const state = await page.evaluate(() => ({ hidden: document.hidden, counts: window.monitorVisibility, issue: document.querySelector('.ro-issue')?.textContent }));
      throw Error(`Monitor startup ${JSON.stringify(state)}: ${error.message}`);
    });
    await price.waitFor();
    await detection.press('Space');
    await page.waitForFunction(() => window.monitorVisibility.watches === 1, null, { polling: 100 });

    const start = await page.evaluate(() => {
      const NativeDate = Date;
      let now = NativeDate.now();
      window.ratiosFixture.setAlertTime = value => { now = value; };
      window.Date = new Proxy(NativeDate, {
        apply: date => new date(now).toString(),
        construct: (date, args, target) => Reflect.construct(date, args.length ? args : [now], target),
        get: (date, key, receiver) => key === 'now' ? () => now : Reflect.get(date, key, receiver),
      });
      return now;
    });
    const normal = [['BMA-2', 11950, 12000, 100], ['GGAL-2', 10998, 11000, 100]];
    for (let i = 0; i < 12; i++) {
      await page.evaluate(({ at, levels }) => {
        window.ratiosFixture.setAlertTime(at);
        window.ratiosFixture.bookTicks(levels);
      },
        { at: start + 10000 * i, levels: normal });
    }
    await page.getByText(/^Calibrados [1-9]/).waitFor();
    await hide();
    const before = await readCounts();
    await page.evaluate(at => {
      window.ratiosFixture.price('BMA-2', 14501);
      window.ratiosFixture.setAlertTime(at);
      window.ratiosFixture.bookTicks([['BMA-2', 11880, 11900, 3000]]);
    }, start + 112000);
    await notice.getByText('BMA/GGAL', { exact: true }).waitFor();
    assert(await marker.count() === 1, 'A native socket jump produces a notice and a marker while the Monitor tab is hidden');
    await new Promise(resolve => setTimeout(resolve, 2800));
    const hidden = await readCounts();
    assert(await page.evaluate(() => document.hidden) && hidden.context === before.context && hidden.quotes === before.quotes,
      'The hidden Monitor sends no periodic context or quote requests during multiple refresh intervals');
    assert(hidden.watches === before.watches && hidden.ended === before.ended, 'Hiding keeps the calibrated alert subscription open');

    await show();
    await row.getByText('14.501,00', { exact: true }).waitFor();
    const resumed = await readCounts();
    assert(resumed.context > hidden.context && resumed.quotes > hidden.quotes && resumed.watches === hidden.watches,
      'Returning refreshes the displayed quote and keeps the same alert subscription');

    await hide();
    const beforeReconnect = await readCounts();
    await page.evaluate(() => {
      window.mainStore.webSocketConnectionStatus = false;
      window.mainStore.dmaWebSocket.socket.dispatchEvent(new Event('close'));
    });
    // Briefly reopen while disconnected, then reconnect with the Monitor hidden again.
    await show();
    await page.locator('.ro-issue').filter({ hasText: /^Mercado desconectado(?:;|\.)/ }).waitFor();
    await hide();
    const disconnected = await readCounts();
    await page.evaluate(() => {
      const topics = window.monitorReplacementTopics = new Set();
      window.mainStore.dmaWebSocket = {
        socket: Object.assign(new EventTarget(), { readyState: 1 }),
        addSubscription(_topic, ids) { ids.forEach(id => topics.add(id)); },
      };
      window.mainStore.webSocketConnectionStatus = true;
    });
    await page.waitForFunction(watches => window.monitorVisibility.watches > watches, beforeReconnect.watches,
      { polling: 100, timeout: 15000 });
    const reconnected = await readCounts();
    assert(await page.evaluate(() => document.hidden) && reconnected.ended === beforeReconnect.ended + 1 &&
      reconnected.context > disconnected.context && reconnected.quotes === disconnected.quotes,
      'A replacement socket recovers alerts in the background without restarting table polling');
    await notice.waitFor({ state: 'hidden' });
    const replacementFrame = (seconds, levels) => page.evaluate(({ at, levels, sequence }) => new Promise((resolve, reject) => {
      const socket = window.mainStore.dmaWebSocket.socket;
      window.ratiosFixture.setAlertTime(at);
      const frames = levels.map(([id, bid, ask, size], index) => {
        if (!window.monitorReplacementTopics.has('book.' + id) || !window.monitorReplacementTopics.has('md.' + id)) {
          throw Error('Missing native book or market subscription for ' + id);
        }
        return ['M', id, sequence + index, size, bid, ask, size].join('|');
      });
      const listen = ({ data }) => {
        if (data?.kind !== 'ratioAlertQuotes' || !data.quotes.some(quote => quote.seq === sequence)) return;
        window.removeEventListener('message', listen);
        clearTimeout(timeout);
        resolve();
      };
      const timeout = setTimeout(() => { window.removeEventListener('message', listen); reject(Error('Missing alert quote from replacement socket')); }, 4000);
      window.addEventListener('message', listen);
      socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(frames) }));
    }), { at: start + 120000 + 1000 * seconds, levels, sequence: seconds * 10 + 1 });
    for (let i = 0; i < 12; i++) await replacementFrame(i * 10, normal);
    await replacementFrame(112, [['BMA-2', 11880, 11900, 3000]]);
    await notice.getByText('BMA/GGAL', { exact: true }).waitFor();
    assert(await page.evaluate(() => document.hidden) && (await readCounts()).quotes === disconnected.quotes && await marker.count() === 1,
      'The new native subscription detects a jump while the same tab stays hidden');
    await show();
    await row.getByText('14.501,00', { exact: true }).waitFor();
    return { checks };
  } finally {
    await session.detach().catch(() => {});
    await page.close();
    await browser.detach();
  }
}
