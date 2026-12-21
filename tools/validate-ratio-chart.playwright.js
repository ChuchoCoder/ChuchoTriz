// Production bundle and bridge on the owned loopback fixture; no broker or orders.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url()) || !await page.evaluate(() => !!window.ratiosFixture)) throw Error('Select the offline ratios fixture.');
  await page.evaluate(() => { localStorage.removeItem('ct-ratios-fixture-main'); localStorage.removeItem('ct-ratios-fixture-settings'); });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Panel de ratios - ChuchoTriz', exact: true }).click();
  await page.locator('.ct-ratios tbody tr').first().waitFor();
  const checks = [], assert = (ok, message) => { if (!ok) throw Error(message); checks.push(message); };
  const theme = await page.locator('html').getAttribute('data-theme');
  const config = () => page.evaluate(() => JSON.stringify(window.mainStore.dashboardStore.currentDashboard.layout.map(w => w.settings)));
  const before = await config();
  async function checkPpc(popup) {
    const bar = popup.locator('.ct-ppc');
    await bar.waitFor({ timeout: 5000 });
    assert(!await popup.locator('script[src*="options-executions-reader"]').count(), 'No execution reader before the chart control opens');
    await popup.evaluate(() => {
      const { chart } = window.ratioChartFixture;
      const security = window.mainStore.securityStore.securities.find(s => s.id === 'AL30-2');
      const now = Date.now(), time = Math.floor(now / 300000) * 300;
      const stamp = new Date(now).toISOString();
      Object.assign(security, { cfiCode: 'DBXXXX', refData: { totalAmountFactor: .01, contractMultiplier: 1 },
        md: { lst: 82458, lstdStr: stamp } });
      const shapes = new Map();
      window.ppcTest = { shapes, sign: 1, reports: 0 };
      window.mainStore.orderEventStore = { getOrderEventsForAccountReport: async account => {
        window.ppcTest.reports++;
        if (!window.ppcTest.sign) return [];
        return [{ account, id: 1, eventSubtype: 'execution_report', execType: 'F', ordStatus: '2',
          side: window.ppcTest.sign === 1 ? '1' : '2', securityId: security.id, lastPx: 82345.81234567, lastQty: 100, transactTime: stamp }];
      } };
      Object.assign(chart, {
        getVisibleRange: () => ({ from: time - 300, to: time }),
        exportData: async () => ({ data: [[time, 82345, 82500, 82300, 82458]] }),
        createShape(point, options) {
          const id = crypto.randomUUID();
          shapes.set(id, { point, options });
          return id;
        },
        getShapeById: id => ({ getPoints: () => [shapes.get(id).point] }),
        removeEntity: id => shapes.delete(id),
      });
    });
    const toggle = bar.locator('button').first();
    await toggle.press('Enter');
    assert(await toggle.evaluate(b => b.matches(':focus-visible') && b.getAttribute('aria-pressed') === 'true' &&
      getComputedStyle(b).borderTopColor !== 'rgba(0, 0, 0, 0)'), 'Keyboard focus and selected state are visible');
    for (const side of ['Long', 'Short']) {
      if (side === 'Short') {
        await popup.evaluate(() => { window.ppcTest.sign = -1; });
        await bar.locator('.ct-ppc-refresh').click();
      }
      await popup.waitForFunction(side => document.querySelector('.ct-ppc')?.textContent.includes(side) &&
        window.ppcTest.shapes.size === 2, side, { timeout: 7000 });
      const text = await bar.innerText();
      const shapes = await popup.evaluate(() => [...window.ppcTest.shapes.values()]);
      const long = side === 'Long';
      assert(text.includes(long ? '↑ Long' : '↓ Short') && text.includes(long ? '+112,19 ARS' : '-112,19 ARS') &&
        text.includes('P&L cerrado'), 'Signed ' + side + ' with bond factor and realized P&L');
      const price = bar.locator('.ct-ppc-price');
      assert(await price.innerText() === 'PPC 82.346' && await price.getAttribute('title') === '82.345,81234567' &&
        shapes[0].options.text === 'PPC 82.346' && shapes[0].options.overrides.showPrice === false,
        'Rounded PPC matches the line and preserves the detailed tooltip ' + side);
      assert(shapes[0].point.price === 82345.81234567 && shapes[1].point.channel === (long ? 'low' : 'high') &&
        shapes.every(s => s.options.disableSave && s.options.disableUndo && s.options.lock), 'Temporary PPC and wick anchors ' + side);
      const layout = await bar.evaluate(node => {
        const luminance = rgb => rgb.match(/\d+/g).slice(0, 3).map(Number).reduce((total, v, i) => {
          const s = v / 255;
          return total + [.2126, .7152, .0722][i] * (s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4);
        }, .05);
        const bg = luminance(getComputedStyle(node).backgroundColor);
        const contrast = Math.min(...[...node.querySelectorAll('button, strong, b, span')].map(el => {
          const fg = luminance(getComputedStyle(el).color);
          return Math.max(bg, fg) / Math.min(bg, fg);
        }));
        return { contrast, fits: node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight };
      });
      assert(layout.contrast >= 4.5 && layout.fits, side + ' controls and text fit with contrast ' + layout.contrast.toFixed(2));
    }
    await popup.evaluate(() => { window.ppcTest.sign = 0; });
    await bar.locator('.ct-ppc-refresh').press('Enter');
    await bar.getByText(/Sin ejecuciones de hoy/).waitFor({ timeout: 5000 });
    assert(await popup.evaluate(() => !window.ppcTest.shapes.size), 'Empty chart has no stale drawings');
    await popup.evaluate(() => { window.mainStore.profileStore.activeAccount = ''; });
    await bar.locator('.ct-ppc-refresh').press('Enter');
    await bar.getByRole('alert').waitFor({ timeout: 5000 });
    assert((await bar.innerText()).includes('Iniciá sesión'), 'Session error replaces financial data');
    await toggle.click();
    await popup.waitForFunction(() => window.ppcTest.shapes.size === 0);
    assert(await popup.evaluate(() => window.ratioChartFixture.snapshot().studies.length === 2), 'Closing PPC keeps the ratio studies');
  }
  const open = async (link, comparison, hasC = false) => {
    const original = page.url();
    const href = await link.getAttribute('href');
    const target = new URL(href, original);
    assert(target.origin === new URL(original).origin && target.pathname.startsWith('/security/'), 'Chart link stays on the loopback security fixture');
    const [popup] = await Promise.all([page.waitForEvent('popup'), link.click()]);
    try {
      await popup.waitForFunction(() => document.querySelector('.ct-ratio-chart-status')?.textContent.includes('velas de 5 min'), null, { timeout: 12000 });
      assert(await popup.locator('html').getAttribute('data-theme') === theme, 'Native chart fixture preserves the origin theme');
      const state = await popup.evaluate(() => ({ snapshot: window.ratioChartFixture.snapshot(), opener: !!window.opener, notice: document.querySelector('.ct-ratio-chart-status').textContent }));
      const s = state.snapshot, overlay = s.studies.find(s => s.name === 'Overlay'), ratio = s.studies.find(s => s.name === 'Ratio');
      assert(popup.url() === href && page.url() === original && !state.opener, 'Chart opens in a separate tab without navigating the source or exposing its opener');
      assert(s.resolution === '5' && s.chartType === 1 && s.mainMode === 0, 'Native chart initializes numeric five-minute candles');
      assert(overlay.inputs.symbol === comparison && overlay.scalePosition === (hasC ? 'new-right' : 'new-left') && overlay.scaleMode === 0, 'Comparison has the expected symbol and numeric scale: ' + comparison);
      assert(overlay.pane === (hasC ? 1 : 0) && ratio.pane === (hasC ? 2 : 1), 'C has a separate pane between A and A/B; B is overlaid on A for plain pairs');
      assert(ratio.inputs.source === 'close' && ratio.scaleMode === 0, 'Native Ratio uses closes and a numeric scale');
      assert(s.studies.length === 2 && s.drawings === 0, 'The new chart discards inherited instruments, indicators and drawings');
      assert(ratio.overrides['plot.color'] === '#FFFFFF' && ratio.overrides['plot.plottype'] === 0, 'Ratio is an explicit white line instead of the saved style');
      if (hasC) assert(state.notice.includes('panel propio') && state.notice.includes('ratio de cierres A/B abajo'), 'The status describes the three panes');
      if (!hasC && comparison === 'AL30D') await checkPpc(popup);
      await popup.evaluate(() => history.pushState({}, '', '/principal/favoritos'));
      await popup.locator('.ct-ratio-chart-status').waitFor({ state: 'detached', timeout: 3000 });
      assert(true, 'Native SPA navigation retires the previous ratio notice');
    } finally { await popup.close(); }
  };
  const rows = page.locator('.ct-ratios tbody tr');
  assert(await rows.count() === await page.locator('.ct-ratios .ct-ratio-chart-link').count(), 'Every dashboard row has a chart icon');
  const plain = rows.filter({ has: page.getByText('MEP AL30', { exact: true }) });
  await open(plain.locator('.ct-ratio-chart-link'), 'AL30D');
  const composite = rows.filter({ hasText: ' vs DLR/SPOT' }).first();
  await open(composite.locator('.ct-ratio-chart-link'), 'DLR/SPOT', true);
  assert(await config() === before, 'Opening charts preserves saved dashboard settings');
  await page.evaluate(() => { const nav = document.querySelector('.DirectAccessBar'); Object.assign(nav.style, { position: 'fixed', left: '0', top: '0', width: '40px', height: '40px' }); });
  await page.getByRole('link', { name: 'Configuración (ChuchoTriz)', exact: true }).click();
  await page.getByRole('button', { name: 'Ratios', exact: true }).click();
  await page.locator('.ro-monitor-table tbody tr').first().waitFor();
  const monitorRows = page.locator('.ro-monitor-table tbody tr');
  assert(await monitorRows.count() === await page.locator('.ro-monitor-table .ct-ratio-chart-link').count(), 'Every Monitor row has a chart icon');
  const monitorC = monitorRows.filter({ hasText: 'MEP AL30 vs DLR/SPOT' }).first();
  await open(monitorC.locator('.ct-ratio-chart-link'), 'DLR/SPOT', true);
  await page.evaluate(async () => {
    const all = await chrome.storage.local.get(null), entry = Object.entries(all).find(([k]) => k.startsWith('RatioOperationsV1:'));
    if (!entry) throw Error('Missing synthetic trading book');
    const [key, book] = entry;
    const pair = book.watch.find(p => p.a.symbol === 'BMA' && p.b.symbol === 'GGAL');
    const spread = book.watch.find(p => p.a.symbol === 'AL30' && p.b.symbol === 'AL30D' && p.c?.symbol === 'DLR/SPOT');
    const leg = (instrument, side) => ({ instrument: { ...instrument, cfi: 'ESXXXX', amountFactor: 1, quantityStep: 1, quantityUnit: 'nominales' }, side, quantity: 100, entry: 100, factor: 1, step: 1, ddmm: 0, exits: [] });
    const operation = (id, { a, b }) => ({ id, openedAt: new Date().toISOString(), direction: 1, commission: 0, fx: 1, targetRatio: null, legs: [leg(a, 1), leg(b, -1)] });
    const withExit = (op, quantity) => ({ ...op, legs: op.legs.map(leg => ({
      ...leg, exits: [{ quantity, price: leg.entry, at: op.openedAt }],
    })) });
    await chrome.storage.local.set({ [key]: { ...book, schema: 4, revision: crypto.randomUUID(), operations: [
      operation('simple', pair),
      withExit({ ...operation('spread', spread), reference: { instrument: spread.c, entry: 1400 } }, 50),
      withExit(operation('closed', pair), 100),
    ] } });
  });
  await page.getByRole('button', { name: /3 · Operaciones abiertas/ }).click();
  const operation = page.locator('.ro-operations-table tr[data-row-id="simple"]'); await operation.waitFor();
  assert(await operation.locator('.ct-ratio-chart-link').count() === 1, 'Operations rows also expose the same chart action');
  await open(operation.locator('.ct-ratio-chart-link'), 'GGAL');
  const verifyIntraday = async (row, pairLabel) => {
    const trigger = row.getByRole('button', { name: 'Ver intradiario de ' + pairLabel, exact: true });
    assert(await trigger.textContent() === '5m', 'Operation with remaining quantity shows the 5m shortcut for ' + pairLabel);
    await trigger.press('Enter');
    const dialog = page.getByRole('dialog', { name: pairLabel, exact: true });
    await dialog.getByRole('img', { name: 'Gráfico intradiario de ' + pairLabel, exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Cerrar gráfico intradiario' }).press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    const focused = trigger.and(page.locator(':focus-visible'));
    const appearance = await focused.evaluate(button => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const paint = color => {
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
      };
      const paintBackground = element => {
        const layers = [];
        for (let node = element; node; node = node.parentElement) layers.unshift(getComputedStyle(node).backgroundColor);
        paint('#fff');
        layers.forEach(paint);
      };
      const luminance = ([r, g, b]) => [r, g, b].map(channel => channel / 255)
        .reduce((sum, channel, i) => sum + [.2126, .7152, .0722][i] *
          (channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4), 0);
      const readLuminance = () => luminance(context.getImageData(0, 0, 1, 1).data);
      const contrast = (color, surface) => {
        paintBackground(surface);
        const background = readLuminance();
        paint(color);
        const foreground = readLuminance();
        return (Math.max(background, foreground) + .05) / (Math.min(background, foreground) + .05);
      };
      const edges = button.getBoundingClientRect();
      const fits = [...button.children].every(child => {
        const bounds = child.getBoundingClientRect();
        return bounds.left >= edges.left && bounds.right <= edges.right;
      });
      const style = getComputedStyle(button);
      return {
        fits,
        text: contrast(style.color, button),
        icon: contrast(getComputedStyle(button.querySelector('path')).stroke, button),
        focus: style.outlineStyle === 'solid' ? contrast(style.outlineColor, button.parentElement) : 0,
      };
    });
    assert(appearance.fits && appearance.text >= 4.5 && appearance.icon >= 3,
      'The 5m label and icon fit and have sufficient contrast for ' + pairLabel);
    assert(appearance.focus >= 3,
      `Closing the intraday chart restores visible keyboard focus for ${pairLabel} (${appearance.focus.toFixed(2)}:1)`);
  };
  await verifyIntraday(operation, 'BMA/GGAL');
  const spreadOperation = page.locator('.ro-operations-table tr[data-row-id="spread"]');
  assert(await spreadOperation.locator('.ro-state').textContent() === 'Parcial', 'The reference operation is partially closed');
  await verifyIntraday(spreadOperation, 'MEP AL30');
  const referenceTrigger = spreadOperation.getByRole('button', { name: 'Comparar MEP AL30 con DLR/SPOT' });
  await referenceTrigger.click();
  const referenceDialog = page.getByRole('dialog', { name: 'MEP AL30 vs DLR/SPOT', exact: true });
  await referenceDialog.getByRole('button', { name: 'Brecha %', exact: true }).waitFor();
  assert(await referenceDialog.getByRole('button', { name: 'Comparación', exact: true }).isVisible(),
    'The operation keeps the separate comparison and spread views for C');
  await referenceDialog.getByRole('button', { name: 'Cerrar gráfico intradiario' }).click();
  await page.getByRole('button', { name: 'Todas', exact: true }).click();
  const closedOperation = page.locator('.ro-operations-table tr[data-row-id="closed"]');
  assert(await closedOperation.locator('.ro-state').textContent() === 'Cerrada' &&
    await closedOperation.getByRole('button', { name: 'Ver intradiario de BMA/GGAL', exact: true }).count() === 0,
    'Fully closed operations have no 5m shortcut under Todas');
  return { passed: checks.length, checks, simulated: true, brokerConnection: false };
}
