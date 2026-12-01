// Production Monitor and reader with the offline native-series fixture.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url())) throw Error('Use the offline Ratios fixture.');
  const checks = [];
  const assert = (condition, detail) => { if (!condition) throw Error(detail); checks.push(detail); };
  const requests = () => page.evaluate(() => window.ratiosFixture.dailySeriesCalls);
  const widget = page.getByRole('region', { name: 'Ratios de instrumentos' });
  const monitor = page.getByRole('region', { name: 'Operaciones de ratios' });
  const panel = monitor.locator('.ct-ratio-history');
  const rowButton = name => monitor.getByRole('button', { name: 'Histórico diario de ' + name, exact: true });
  const row = name => monitor.locator('.ro-monitor-table tbody tr').filter({
    has: page.getByRole('button', { name: 'Histórico diario de ' + name, exact: true }),
  });
  const graph = name => panel.getByRole('img', { name: 'Gráfico diario de ' + name, exact: true });
  await page.getByRole('button', { name: 'Panel de ratios - ChuchoTriz', exact: true }).click();
  await widget.getByText('MEP AL30', { exact: true }).click();
  assert(!await widget.getByRole('button', { name: /histórico diario/i }).count() &&
    !await widget.locator('.ct-ratio-history').count() && !(await requests()).length, 'The dashboard widget has no daily history interaction');
  await page.evaluate(() => chrome.storage.local.set({ ChuchoTrizSidebarShortcuts: true }));
  await page.locator('.DirectAccessBar').getByRole('link', { name: 'Ratios', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('chuchotriz') === 'ratios');
  await rowButton('MEP AL30').waitFor();
  await row('MEP AL30').getByRole('button', { name: 'Mover par MEP AL30', exact: true }).click();
  assert(!await panel.count() && !(await requests()).length, 'Using the row handle does not select or fetch history');
  await rowButton('MEP AL30').press('Enter');
  const mep = graph('MEP AL30');
  await mep.waitFor();
  assert(await panel.locator('header strong').evaluate(node => document.activeElement === node) &&
    await rowButton('MEP AL30').getAttribute('aria-controls') === await panel.getAttribute('id'),
  'Keyboard activation moves directly to the associated history panel');
  const table = monitor.locator('.ro-monitor-wrap');
  const tableRect = await table.boundingBox(), panelRect = await panel.boundingBox();
  assert(panelRect.x >= tableRect.x + tableRect.width - 1 && Math.abs(panelRect.y - tableRect.y) < 1, 'The wide Monitor displays history to the right of the table');
  const range = panel.getByRole('group', { name: 'Rango histórico' }), bands = panel.getByRole('group', { name: 'Tipo de bandas' });
  const rangeButton = name => range.getByRole('button', { name, exact: true });
  const bandButton = name => bands.getByRole('button', { name, exact: true });
  const pressed = async button => await button.getAttribute('aria-pressed') === 'true';
  const dates = rangeButton('Fechas');
  assert(!await panel.getByRole('combobox').count() &&
    await range.getByRole('button').count() === 5 && await bands.getByRole('button').count() === 2 &&
    await pressed(rangeButton('3 meses')) && await pressed(bandButton('Estáticas')),
  'Range and bands expose all options as toggle buttons with the correct defaults');
  assert(await rowButton('MEP AL30').getAttribute('aria-pressed') === 'true', 'Keyboard selection highlights the row');
  assert(JSON.stringify((await requests()).map(call => call.id)) === JSON.stringify(['AL30-2','AL30D-2']), 'Only the exact selected legs are queried');
  const line = await mep.locator('.ct-ratio-history-line').getAttribute('d');
  const positions = [...line.matchAll(/[ML]([^,]+),/g)].map(([, x]) => Number(x));
  const step = positions[1] - positions[0];
  assert(positions.length > 10 && line.split('M').length === 2 &&
    positions.slice(1).every((x, index) => Math.abs(x - positions[index] - step) < .001),
  'The ratio line connects all closes with equal spacing and no weekend or missing-date cuts');
  const style = await mep.locator('path[data-sigma]').evaluateAll(lines => lines.map(line => {
    const css = getComputedStyle(line);
    return { sigma: Number(line.dataset.sigma), stroke: css.stroke, dash: css.strokeDasharray, fill: css.fill };
  }));
  const light = await page.evaluate(() => document.documentElement.dataset.theme === 'dma_day');
  const activeColors = await panel.locator('.ct-ratio-history-toggles button[aria-pressed=true]').evaluateAll(buttons =>
    buttons.map(button => getComputedStyle(button).backgroundColor));
  assert(activeColors.length === 2 && activeColors.every(color => color === (light ? 'rgb(217, 238, 230)' : 'rgb(29, 57, 49)')),
    'Exactly one option in each group uses the theme’s active color');
  assert(style.length === 4 && style.every(({ sigma, stroke, dash, fill }) =>
    fill === 'none' && (Math.abs(sigma) === 1
      ? stroke === (light ? 'rgb(36, 99, 70)' : 'rgb(131, 217, 168)') && dash === '6px, 4px'
      : stroke === (light ? 'rgb(120, 91, 7)' : 'rgb(240, 206, 112)') && dash === '2px, 4px')),
  'All four bands use the themed Options colors and line styles without area fills');
  const firstBand = mep.locator('path[data-sigma="1"]'), fixedPath = await firstBand.getAttribute('d');
  await bandButton('Móviles').press('Space');
  assert(await firstBand.getAttribute('d') !== fixedPath && (await panel.innerText()).includes('20 cierres coincidentes previos'), 'Changing the mode redraws bands using the previous 20 closes');
  assert((await requests()).length === 2 && await pressed(rangeButton('3 meses')) &&
    await pressed(bandButton('Móviles')) && !await pressed(bandButton('Estáticas')),
  'Keyboard band selection does not fetch again or change the period');
  const point = panel.locator('.ct-ratio-history-point time'), latestDay = await point.getAttribute('datetime');
  await mep.press('ArrowLeft');
  assert(await point.getAttribute('datetime') < latestDay, 'Keyboard cursor inspects prior closes');
  await row('CCL AL30').locator('.ro-ratio').click();
  await graph('CCL AL30').waitFor();
  assert(await rowButton('CCL AL30').getAttribute('aria-pressed') === 'true' &&
    await rowButton('MEP AL30').getAttribute('aria-pressed') === 'false', 'Clicking a quote cell switches the chart and selected row');
  assert(await pressed(rangeButton('3 meses')) && await pressed(bandButton('Móviles')), 'Changing the row keeps the chosen period and band mode');
  assert(JSON.stringify((await requests()).map(call => call.id)) === JSON.stringify(['AL30-2','AL30D-2','AL30C-2']), 'The shared AL30 request is reused across rows');
  await rangeButton('6 meses').click();
  await graph('CCL AL30').waitFor();
  const longer = await requests();
  assert(longer.length === 5 && longer[3].from < longer[0].from, 'Changing the preset queries the larger period');
  await dates.press('Enter');
  const cancelDates = panel.getByRole('button', { name: 'Cancelar', exact: true });
  assert(await dates.getAttribute('aria-expanded') === 'true' && await pressed(rangeButton('6 meses')) &&
    !await pressed(dates) && (await requests()).length === 5, 'Editing dates leaves the applied range active and performs no read');
  await cancelDates.press('Enter');
  assert(!await cancelDates.count() && await dates.evaluate(node => node === document.activeElement) &&
    (await requests()).length === 5, 'Cancelling dates restores focus and keeps the applied range');
  await dates.click();
  const until = panel.getByLabel('Hasta'), since = panel.getByLabel('Desde');
  const end = await until.getAttribute('max');
  const start = new Date(Date.parse(end) - 20 * 86400000).toISOString().slice(0, 10);
  await since.fill(start); await until.fill(end);
  await panel.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await graph('CCL AL30').waitFor();
  assert(await pressed(dates) && !await pressed(rangeButton('6 meses')) &&
    await dates.getAttribute('aria-expanded') === 'false' && (await requests()).length === 7, 'Custom dates become active only when applied');
  await page.evaluate(() => window.ratiosFixture.failDailySeries('rx_DDF_DLR_SPOT', true));
  await rowButton('MEP AL30 vs DLR/SPOT').click();
  await panel.getByText('Sin cierres coincidentes en el rango.', { exact: true }).waitFor();
  assert((await requests()).at(-1).id === 'rx_DDF_DLR_SPOT' && await panel.getByText(/HTTP 401/).isVisible(),
    'Reference C is requested by exact ID and a failed leg reports that history is unavailable');
  await page.evaluate(() => window.ratiosFixture.failDailySeries('rx_DDF_DLR_SPOT', false));
  await panel.getByRole('button', { name: 'Reintentar histórico' }).click();
  await graph('MEP AL30 vs DLR/SPOT').waitFor();
  assert((await panel.locator('.ct-ratio-history-point').innerText()).includes('%'), 'Retry recovers C and applies the selected row’s percent format');
  const beforeIdle = (await requests()).length;
  await page.evaluate(() => window.ratiosFixture.price('AL30-2', 71000));
  await page.waitForFunction(() => document.querySelector('.ro-monitor-table tbody tr td:nth-child(2)')?.textContent.includes('71.000'), null, { timeout: 5000 });
  assert((await requests()).length === beforeIdle, 'A live quote update does not refetch daily history');
  await page.evaluate(() => window.ratiosFixture.makeDailySeriesSparse('ALUA-2'));
  await bandButton('Estáticas').click();
  await rowButton('ALUA/TXAR').click();
  await graph('ALUA/TXAR').waitFor();
  const beforeOlder = (await requests()).length;
  await bandButton('Móviles').click();
  await panel.getByText('Bandas de los 20 cierres coincidentes previos.', { exact: true }).waitFor();
  const older = (await requests()).slice(beforeOlder);
  assert(older.length === 2 && older.every(call => call.to < Date.parse(start) / 1000 - 90 * 86400),
    'Sparse moving bands look farther back and use 20 prior coincident closes');
  const singleDay = await point.getAttribute('datetime');
  await dates.click();
  await since.fill(singleDay); await until.fill(singleDay);
  await panel.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await graph('ALUA/TXAR').locator('path[data-sigma="2"]').waitFor({ state: 'attached' });
  const dayBands = await graph('ALUA/TXAR').locator('path[data-sigma]').evaluateAll(lines => lines.map(line => line.getTotalLength()));
  assert(dayBands.length === 4 && dayBands.every(length => length > 0), 'Moving bands remain visible in a one-close range');
  await page.evaluate(() => {
    const store = window.mainStore.seriesStore, original = store.getDailySeries;
    window.ratiosFixture.makeDailySeriesSparse('bm_MERV_PESOS_7D');
    const hold = new Promise(resolve => { window.ratiosFixture.releaseDaily = resolve; });
    store.getDailySeries = async function (id, from, to) {
      const answer = await original.call(this, id, from, to);
      if (id.startsWith('bm_MERV_PESOS_')) await hold;
      return answer;
    };
  });
  const beforeHidden = (await requests()).length;
  await rowButton('PESOS - 7D/PESOS - 1D').click();
  await page.waitForFunction(count => window.ratiosFixture.dailySeriesCalls.length >= count + 2, beforeHidden);
  const movingBaseline = (await requests()).length;
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    window.ratiosFixture.releaseDaily();
  });
  await page.waitForTimeout(350);
  assert((await requests()).length === movingBaseline, 'A delayed response cannot start the moving lookback while the tab is hidden');
  await page.evaluate(() => { delete document.hidden; document.dispatchEvent(new Event('visibilitychange')); });
  await panel.getByText('Bandas de los 20 cierres coincidentes previos.', { exact: true }).waitFor();
  assert((await requests()).length > movingBaseline, 'An unfinished lookback resumes when the tab is shown');
  await page.setViewportSize({ width: 420, height: 1000 });
  await page.waitForFunction(() => document.querySelector('.ct-ratio-history')?.getBoundingClientRect().width < 420);
  assert(await panel.evaluate(node => {
    const { left, right } = node.getBoundingClientRect();
    return [...node.querySelectorAll('.ct-ratio-history-toggles button')].every(button => {
      const rect = button.getBoundingClientRect();
      return rect.left >= left && rect.right <= right && rect.height >= 24;
    });
  }), 'Both groups fit within a narrow history panel');
  await page.setViewportSize({ width: 900, height: 1000 });
  const narrowTable = await table.boundingBox(), narrowPanel = await panel.boundingBox();
  assert(narrowPanel.y >= narrowTable.y + narrowTable.height - 1, 'Narrow monitors put the chart below the table');
  await panel.getByRole('button', { name: 'Cerrar histórico de Ratios' }).click();
  assert(!await panel.count() && await rowButton('PESOS - 7D/PESOS - 1D').evaluate(node => document.activeElement === node),
    'Closing history restores table width and focus to the selected row');
  await row('MEP AL30').getByText('MEP AL30', { exact: true }).click();
  await graph('MEP AL30').waitFor();
  assert(await rowButton('MEP AL30').getAttribute('aria-pressed') === 'true', 'Clicking a row opens the chart from the closed state');
  await monitor.getByRole('button', { name: /^3 · Operaciones abiertas/ }).click();
  assert(!await panel.count(), 'The daily chart exists only in the Monitor step');
  await monitor.getByRole('button', { name: '1 · Monitor', exact: true }).click();
  async function selectInstrument(label, symbol, id) {
    const picker = monitor.getByRole('combobox', { name: label, exact: true });
    await picker.fill(symbol);
    await picker.locator('..').getByRole('option').filter({ has: page.getByText(symbol, { exact: true }) }).click();
    await picker.locator('..').locator(`small[title="${id}"]`).waitFor();
  }
  await selectInstrument('Instrumento A', 'AL30D', 'AL30D-2');
  await selectInstrument('Instrumento B', 'AL30', 'AL30-2');
  await monitor.getByLabel('Agregar referencia C').check();
  await selectInstrument('Referencia C · ej. DLR/SPOT', 'DLR/DIC26', 'rx_DDF_DLR_DIC26');
  await monitor.getByRole('button', { name: 'Agregar par', exact: true }).click();
  const future = 'AL30D/AL30 vs DLR/DIC26';
  await rowButton(future).click();
  await graph(future).waitFor();
  const displayedDay = await point.getAttribute('datetime');
  const expected = await page.evaluate(async day => {
    const store = window.mainStore.seriesStore;
    const start = Date.parse(day) / 1000;
    const [pesos, dollars, reference] = await Promise.all(['AL30-2', 'AL30D-2', 'rx_DDF_DLR_DIC26'].map(async id =>
      (await store.getDailySeries(id, start, start + 86399)).series[0].close));
    const factor = window.mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_DIC26').refData.factor;
    return ((pesos / dollars) / (reference * factor) - 1) * 100;
  }, displayedDay);
  const text = (await panel.locator('.ct-ratio-history-point').innerText()).split(' · ').at(-1);
  const shown = Number(text.replaceAll('.', '').replace(',', '.').replace('%', ''));
  assert(Math.abs(shown - expected) <= .000001, 'The chart follows the Monitor B/A formula with the published reference factor of 1');
  return { count: checks.length, checks };
};
