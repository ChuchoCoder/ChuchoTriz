// Runs the packaged Ratios UI and worker together with the offline Chrome/BCRA fixture.
async page => {
  const url = new URL(page.url());
  if (url.hostname !== '127.0.0.1' || url.pathname !== '/fixture') throw Error('Use the offline Ratios fixture.');
  const checks = [], errors = [];
  const onError = error => errors.push(error.message);
  page.on('pageerror', onError);
  const assert = (condition, description) => { if (!condition) throw Error(description); checks.push(description); };
  const clock = await page.addInitScript(() => {
    const NativeDate = Date, fixed = NativeDate.parse('2040-02-13T18:00:00Z');
    window.Date = class extends NativeDate {
      constructor(...args) { super(...(args.length ? args : [fixed])); }
      static now() { return fixed; }
    };
  });
  try {
    url.searchParams.set('a3500', '1');
    await page.goto(url.href);
    const widget = page.getByRole('region', { name: 'Ratios de instrumentos' });
    const open = widget.getByRole('button', { name: 'Ver histórico diario de MEP AL30 vs DLR/SPOT', exact: true });
    const dialog = page.getByRole('dialog', { name: 'Histórico diario de MEP AL30 vs DLR/SPOT' });
    const graph = dialog.getByRole('img', { name: 'Gráfico diario de MEP AL30 vs DLR/SPOT' });
    const records = () => page.evaluate(() => window.a3500Fixture.calls);
    const loading = dialog.getByText('Buscando A 3500 en el BCRA…', { exact: true });
    const activate = dialog.getByRole('button', { name: 'Activar actualización automática de A 3500' });
    const summary = dialog.locator('.ct-ratio-history-summary').first();
    const close = () => dialog.getByRole('button', { name: 'Cerrar histórico de Ratios' }).click();

    await page.getByRole('button', { name: 'Panel de ratios - ChuchoTriz', exact: true }).click();
    await open.waitFor();
    assert((await records()).length === 0, 'No BCRA requests at startup or with the Ratios widget idle.');
    await page.evaluate(() => {
      const fixture = window.a3500Fixture;
      fixture.hold = new Promise(resolve => { fixture.release = resolve; });
    });
    await open.click();
    await loading.waitFor();
    await page.waitForFunction(() => window.a3500Fixture.calls.length === 1);
    await page.evaluate(() => { window.a3500Fixture.release(); window.a3500Fixture.hold = null; });
    await loading.waitFor({ state: 'hidden' });
    await summary.waitFor();
    const count = Number.parseInt(await summary.innerText(), 10);
    assert(count > 20 && (await records())[0].to < '2040-02-13' && await activate.count() === 0,
      'A 3500 fills dated closes without an activation step and never requests the in-progress BCRA session.');
    assert((await graph.locator('.ct-ratio-history-line').getAttribute('d')).split('M').length > 2 &&
      await graph.locator('path[data-sigma]').count() === 4, 'Official quotes fill the series without bridging Matriz gaps or removing the bands.');
    await graph.press('ArrowLeft');
    for (let i = 0; i < 5 && !(await dialog.getByRole('tooltip').getByText('1.512,34', { exact: true }).isVisible()); i++) {
      await graph.press('ArrowLeft');
    }
    assert(await dialog.getByRole('tooltip').getByText('1.512,34', { exact: true }).isVisible(),
      'The tooltip displays the BCRA reference returned by the API.');

    await close();
    await open.click();
    await summary.waitFor();
    await loading.waitFor({ state: 'hidden' });
    assert((await records()).length === 1 && Number.parseInt(await summary.innerText(), 10) === count,
      'Reopening the history reuses the positive and negative cache.');
    await page.evaluate(() => { window.a3500Fixture.fail = true; });
    await dialog.getByRole('button', { name: '6 meses', exact: true }).click();
    const degraded = dialog.getByText('No se pudo actualizar el A 3500. Se muestran los datos disponibles.', { exact: true });
    await degraded.waitFor();
    assert(Number.parseInt(await summary.innerText(), 10) >= count && (await records()).length === 2,
      'An unavailable BCRA keeps chart data from the cache when extending the range.');
    await page.evaluate(() => { window.a3500Fixture.fail = false; });
    await dialog.getByRole('button', { name: 'Reintentar A 3500', exact: true }).click();
    await degraded.waitFor({ state: 'hidden' });
    await loading.waitFor({ state: 'hidden' });
    assert(Number.parseInt(await summary.innerText(), 10) > count && (await records()).length === 3,
      'Retry downloads the missing earlier range and updates the chart without reloading.');

    const earliest = (await records())[2].from;
    const previousWeek = new Date(Date.parse(earliest) - 7 * 86400000).toISOString().slice(0, 10);
    await dialog.getByRole('button', { name: 'Móviles', exact: true }).click();
    await page.waitForFunction(({ earliest, previousWeek }) => window.a3500Fixture.calls.slice(3).some(({ from, to }) =>
      from <= previousWeek && to >= previousWeek && to < earliest), { earliest, previousWeek });
    await loading.waitFor({ state: 'hidden' });
    await dialog.getByText('Bandas de los 20 cierres coincidentes previos.', { exact: true }).waitFor();
    checks.push('Moving bands download the closes immediately preceding the visible period.');
    assert(await graph.locator('path[data-sigma]').count() === 4, 'Moving bands use the downloaded dated values.');
    await close();

    await page.evaluate(async () => {
      const known = ['2040-01-10', '2040-01-11', '2040-01-13', '2040-02-09', '2040-02-10'];
      await chrome.storage.local.set({ 'Ratios:A3500:Cache': {
        rates: Object.fromEntries(known.map(day => [day, 1000])), checked: { '2040-01-12': Date.now() },
      } });
      const spot = window.mainStore.securityStore.securities.find(security => security.id === 'rx_DDF_DLR_SPOT');
      Object.assign(spot.md, { refp: 100, refdStr: '2040-01-12' });
      const store = window.mainStore.seriesStore;
      const pesos = { '2040-01-10': 50000, '2040-01-11': 51000, '2040-01-12': 50000,
        '2040-01-13': 50000, '2040-02-08': 80000, '2040-02-09': 51500, '2040-02-10': 50500 };
      window.correctSpotClose = () => { pesos['2040-02-09'] = 56500; pesos['2040-01-10'] = 52000; };
      window.removeSpotClose = () => { delete pesos['2040-02-10']; };
      window.mainStore.seriesStore = { ...store, async getDailySeries(id, from, to) {
        if (id !== 'AL30-2' && id !== 'AL30D-2') return store.getDailySeries(id, from, to);
        const series = Object.entries(pesos).map(([day, price]) => ({ date: new Date(day), close: id === 'AL30-2' ? price : 50 }));
        return { series: series.filter(({ date }) => +date / 1000 >= from && +date / 1000 <= to) };
      } };
      window.ratiosFixture.price('AL30-2', 95000);
      window.ratiosFixture.price('AL30D-2', 50);
      const fixture = window.a3500Fixture;
      fixture.hold = new Promise(resolve => { fixture.release = resolve; });
      fixture.calls.length = 0;
    });
    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)', exact: true }).click();
    await page.getByRole('button', { name: 'Ratios', exact: true }).click();
    const monitor = page.getByRole('region', { name: 'Operaciones de ratios' });
    const spotChip = monitor.getByRole('button', { name: /^Ver histórico de MEP AL30 vs DLR\/SPOT ·/ });
    await spotChip.click();
    const signal = monitor.locator('.ct-ratio-history');
    const signalGraph = signal.getByRole('img', { name: 'Gráfico diario de MEP AL30 vs DLR/SPOT', exact: true });
    const signalSummary = signal.locator('.ct-ratio-history-summary').first();
    const labels = () => signalGraph.locator('text[data-band-label]').allTextContents();
    await signal.getByText('Buscando A 3500 en el BCRA…', { exact: true }).waitFor();
    await page.waitForFunction(() => window.a3500Fixture.calls.some(({ from, to }) => from === '2040-02-08' && to === from));
    await signal.getByText('Cargando cierres diarios…', { exact: true }).waitFor({ state: 'hidden' });
    assert((await signalSummary.innerText()).startsWith('3 cierres coincidentes de 4'),
      'Opening the moving spot signal requests the missing A 3500 inside the visible window.');
    const signalLevels = await labels();
    await signalGraph.press('ArrowLeft');
    for (let move = 0; move < 3; move++) await signalGraph.press('ArrowLeft');
    const signalTip = signal.getByRole('tooltip');
    assert(await signalTip.locator('time').getAttribute('datetime') === '2040-01-13' &&
      await signalTip.locator('.ct-ratio-history-tooltip-bands').getByText('1%', { exact: true }).count() > 0,
    'The first moving mean excludes the old provisional spot quote.');
    await page.evaluate(() => { window.a3500Fixture.release(); window.a3500Fixture.hold = null; });
    await signalSummary.filter({ hasText: /^4 cierres coincidentes ·/ }).waitFor();
    assert(signalLevels.length === 5 && JSON.stringify(await labels()) === JSON.stringify(signalLevels),
      'Recovering a historical spot close updates the graph and preserves the five levels captured for today.');
    await signalGraph.press('ArrowRight');
    assert(await signalTip.locator('time').getAttribute('datetime') === '2040-02-08' &&
      await signalTip.getByText('1.512,34', { exact: true }).isVisible(),
    'The recovered wheel uses the official BCRA rate.');

    const reportedLine = signalGraph.locator('.ct-ratio-history-line');
    const segments = (await reportedLine.getAttribute('d')).split('M').length;
    await signal.getByText('Actualizar A 3500', { exact: true }).click();
    await signal.getByLabel('JSON de A 3500', { exact: true }).fill(JSON.stringify({
      status: 200, results: [{ idVariable: 5, detalle: [{ fecha: '2040-02-07', valor: 1510 }] }],
    }));
    await signal.getByRole('button', { name: 'Importar', exact: true }).click();
    await signalSummary.filter({ hasText: /^4 cierres coincidentes de 5/ }).waitFor();
    assert((await reportedLine.getAttribute('d')).split('M').length === segments + 1,
      'A newly established A 3500 date without leg closes remains a visible break in the chart.');

    async function reopenAfterRefresh(update) {
      const priorTitle = await spotChip.getAttribute('title');
      await page.evaluate(update => {
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        window[update]();
        const resumed = Date.now() + 6 * 60000;
        Date.now = () => resumed;
        delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      }, update);
      await page.waitForFunction(title => [...document.querySelectorAll('.ro-deviation-chip')].some(chip =>
        chip.getAttribute('aria-label')?.startsWith('Ver histórico de MEP AL30 vs DLR/SPOT ·') && chip.title !== title), priorTitle);
      await spotChip.click();
    }
    await reopenAfterRefresh('correctSpotClose');
    await signal.getByText('Cargando cierres diarios…', { exact: true }).waitFor({ state: 'hidden' });
    await signalGraph.press('ArrowLeft');
    await signalGraph.press('ArrowLeft');
    assert(await signalTip.locator('time').getAttribute('datetime') === '2040-02-09' &&
      await signalTip.getByText('56.500,00', { exact: true }).isVisible(),
    'Reopening the same chip displays the corrected leg close captured by the Monitor.');
    for (let move = 0; move < 3; move++) await signalGraph.press('ArrowLeft');
    assert(await signalTip.locator('time').getAttribute('datetime') === '2040-01-13' &&
      await signalTip.locator('.ct-ratio-history-tooltip-bands').getByText('3%', { exact: true }).count() > 0,
    'Reopening the signal uses corrected closes from before its displayed range.');
    await reopenAfterRefresh('removeSpotClose');
    await signalGraph.press('ArrowLeft');
    assert(await signalTip.locator('time').getAttribute('datetime') === '2040-02-09',
      'A close removed from both legs stays out of the reopened signal.');
    assert(errors.length === 0, 'No unhandled browser errors.');
    return { checks };
  } finally {
    await clock?.dispose?.();
    page.off('pageerror', onError);
  }
}
