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
    await open.click();
    await activate.waitFor();
    assert((await records()).length === 0, 'A 3500 is not fetched without the optional permission.');
    await activate.click();
    await page.waitForFunction(() => window.a3500Fixture.options === 1);
    checks.push('The opt-in action opens the extension options through the production worker.');

    await page.evaluate(async () => {
      const fixture = window.a3500Fixture;
      fixture.permission = true;
      fixture.hold = new Promise(resolve => { fixture.release = resolve; });
      await chrome.storage.local.set({ 'Ratios:A3500:Enabled': Date.now() });
    });
    await loading.waitFor();
    await page.waitForFunction(() => window.a3500Fixture.calls.length === 1);
    await page.evaluate(() => { window.a3500Fixture.release(); window.a3500Fixture.hold = null; });
    await loading.waitFor({ state: 'hidden' });
    await summary.waitFor();
    const count = Number.parseInt(await summary.innerText(), 10);
    assert(count > 20 && (await records())[0].to < '2040-02-13', 'Opt-in fills dated closes and never requests the in-progress BCRA session.');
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
    const syncs = await page.evaluate(() => window.a3500Fixture.syncs);
    await page.evaluate(() => chrome.storage.local.set({ 'Ratios:A3500:Enabled': Date.now() + 1 }));
    await page.waitForFunction(before => window.a3500Fixture.syncs > before, syncs);
    await loading.waitFor({ state: 'hidden' });
    assert((await records()).length === 3, 'A later sync honors the negative cache after a successful manual retry.');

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
    assert(errors.length === 0, 'No unhandled browser errors.');
    return { checks };
  } finally {
    await clock?.dispose?.();
    page.off('pageerror', onError);
  }
}
