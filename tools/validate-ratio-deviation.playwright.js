// Production Monitor over the offline native-series fixture.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url())) throw Error('Use the offline Ratios fixture.');
  await page.addInitScript(origin => {
    if (location.origin !== origin) return;
    const NativeDate = Date;
    window.ratioQaNow = NativeDate.parse('2026-12-28T20:43:00Z');
    window.Date = new Proxy(NativeDate, {
      construct(target, args) { return new target(...(args.length ? args : [window.ratioQaNow])); },
      apply() { return new NativeDate(window.ratioQaNow).toString(); },
      get(target, key, receiver) { return key === 'now' ? () => window.ratioQaNow : Reflect.get(target, key, receiver); },
    });
  }, new URL(page.url()).origin);
  // Only this offline page impersonates the allowed origin. No broker requests.
  const origin = new URL(page.url()).origin;
  await page.route(url => url.origin === origin && url.pathname.startsWith('/assets/') && url.pathname.endsWith('.js'), async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()).replaceAll('https://matriz.cocos.xoms.com.ar', origin) });
  });
  await page.reload();
  const checks = [];
  const assert = (condition, detail) => { if (!condition) throw Error(detail); checks.push(detail); };
  const monitor = page.getByRole('region', { name: 'Operaciones de ratios' });
  const filter = monitor.getByRole('group', { name: 'Filtrar ratios por desvío' });
  const rows = monitor.locator('.ro-monitor-table tbody tr');
  const row = pair => rows.filter({ has: page.getByRole('button', { name: 'Histórico diario de ' + pair, exact: true }) });
  const bma = row('BMA/GGAL'), mep = row('MEP AL30');
  const one = filter.getByRole('button', { name: 'Fuera de ±1σ', exact: true });
  const two = filter.getByRole('button', { name: 'Fuera de ±2σ', exact: true });
  const all = filter.getByRole('button', { name: 'Todos los desvíos', exact: true });
  const gear = monitor.getByRole('button', { name: 'Configurar Monitor', exact: true });
  const settings = monitor.getByRole('dialog', { name: 'Configurar Monitor', exact: true });
  const press = (button, name) => button.getByRole('button', { name, exact: true });
  const open = async () => {
    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)', exact: true }).click();
    await page.getByRole('button', { name: 'Ratios', exact: true }).click();
    await bma.waitFor();
  };
  await page.evaluate(() => {
    for (const s of window.mainStore.securityStore.securities.filter(s => ['BMA-2','GGAL-2'].includes(s.id))) {
      s.cfiCode = 'ESXXXX';
      Object.assign(s.refData, { totalAmountFactor: 1, contractMultiplier: 1, roundLot: 1 });
      const price = s.id === 'BMA-2' ? 10300 : 10000;
      Object.assign(s.md, { bid: price - 1, ask: price + 1, bsz: 25000, asz: 25000 });
    }
    const store = window.mainStore.seriesStore, original = store.getDailySeries;
    store.getDailySeries = async function (id, from, to) {
      const response = await original.call(this, id, from, to);
      const priorDay = new Date('2026-12-27');
      const series = [...response.series];
      // Give the today-only range a known close on its request boundary.
      if ((id === 'AL30-2' || id === 'AL30D-2') && +priorDay / 1000 >= from && +priorDay / 1000 <= to) {
        series.push({ date: priorDay, boundary: true });
      }
      return { ...response, series: series.map(point => {
        const up = Math.round(+point.date / 86400000) % 2 === 0;
        const closes = { 'BMA-2': up ? 10200 : 9800, 'GGAL-2': 10000, 'AL30-2': point.boundary ? 51000 : up ? 50500 : 49500, 'AL30D-2': 50 };
        return { ...point, close: closes[id] ?? point.close };
      }) };
    };
    for (const [id, value] of [['BMA-2', 10300], ['GGAL-2', 10000], ['AL30-2', 48500], ['AL30D-2', 50]]) window.ratiosFixture.price(id, value);
  });
  await open();
  const findChip = (target, value) => target.locator('.ro-deviation-chip[data-level="' + value[1] + '"]')
    .filter({ hasText: value.startsWith('↑') ? /^\+/ : /^−/ });
  await findChip(bma, '↑1σ').waitFor();
  await findChip(mep, '↓2σ').waitFor();
  assert(await filter.evaluate(node => node.closest('th') === node.closest('tr').lastElementChild &&
    node.getBoundingClientRect().height <= 26 && node.closest('thead').rows.length === 1),
  'The compact chips replace Acciones in the only header row');
  const scanner = monitor.getByRole('button', { name: 'Oportunidades', exact: true });
  await scanner.click();
  await monitor.getByLabel('ARS/USD', { exact: true }).fill('1500');
  await bma.getByText('✓ Cumple', { exact: true }).waitFor({ timeout: 5000 });
  assert((await bma.locator('.ro-sides').innerText()).includes('V BMA'), 'Positive z sells A at the bid');
  const cap = bma.getByRole('combobox', { name: 'USD por pata de BMA/GGAL' });
  await cap.selectOption('500000');
  assert(await bma.getByText('Falta volumen').isVisible() && await bma.locator('.ro-monitor-operation').isDisabled(),
    'Insufficient depth blocks a partial estimate and its draft');
  await cap.selectOption('100000');
  await monitor.getByLabel('Solo cumplen', { exact: false }).check();
  assert(await bma.isVisible() && !await mep.isVisible(), 'Only supported pairs meeting both minimums remain visible');
  await monitor.getByLabel('Solo cumplen', { exact: false }).uncheck();
  await scanner.click();
  assert(!await bma.locator('.ro-scan-net').count(), 'Scanner closes without changing the original columns');
  const setMarketTime = (price, offset) => page.evaluate(({ price, offset }) => {
    window.ratiosFixture.price('AL30-2', price);
    const { md } = window.mainStore.securityStore.securities.find(s => s.id === 'AL30-2');
    md.lstdStr = new Date(Date.now() + offset).toISOString();
  }, { price, offset });
  await setMarketTime(48400, 1042);
  await mep.locator('.ro-ratio').filter({ hasText: '968' }).waitFor({ timeout: 6000 });
  assert(await mep.locator('.ro-updated').innerText() === '17:43:01' && await mep.locator('.ro-deviation-chip circle').isVisible(),
    'A price tick just ahead of the PC clock keeps both its market time and deviation marker');
  await setMarketTime(48500, 0);
  await mep.locator('.ro-updated').filter({ hasText: '17:43:00' }).waitFor({ timeout: 6000 });
  const deviationHeader = press(monitor, 'Ordenar por Desvío');
  const order = () => rows.evaluateAll(items => items.map(item => {
    const title = item.querySelector('.ro-deviation-chip')?.title;
    return title ? Math.abs(Number(title.split('σ')[0].replaceAll('.', '').replace(',', '.'))) : -1;
  }));
  const sorted = async () => (await order()).every((n, i, values) => Number.isFinite(n) && (!i || values[i-1] >= n));
  assert(await deviationHeader.locator('..').getAttribute('aria-sort') === 'other' && await sorted(),
    'Absolute deviation is the default and unpriced rows stay last');
  await deviationHeader.press('Enter');
  assert(await deviationHeader.locator('..').getAttribute('aria-sort') === 'none', 'Deviation returns to manual order');
  await deviationHeader.press('Enter');
  assert(await sorted() && (await deviationHeader.innerText()).includes('|σ|'), 'Keyboard restores absolute order');
  const rowCount = await rows.count();
  assert(await all.getAttribute('aria-pressed') === 'true', 'Todos is the opening filter');
  await one.press('Space');
  assert(await bma.isVisible() && await mep.isVisible() && await one.getAttribute('aria-pressed') === 'true',
    '±1σ includes positive 1σ and negative 2σ deviations');
  const appearance = await one.evaluate(button => {
    const styles = getComputedStyle(button), context = document.createElement('canvas').getContext('2d');
    const luminance = color => {
      context.clearRect(0, 0, 1, 1); context.fillStyle = color; context.fillRect(0, 0, 1, 1);
      return Array.from(context.getImageData(0, 0, 1, 1).data).slice(0, 3).reduce((sum, value, index) => {
        const s = value / 255;
        return sum + [.2126, .7152, .0722][index] * (s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4);
      }, 0);
    };
    const contrast = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    return { text: contrast(luminance(styles.color), luminance(styles.backgroundColor)),
      focus: contrast(luminance(styles.outlineColor), luminance(getComputedStyle(button.closest('th')).backgroundColor)),
      focused: button.matches(':focus-visible') && styles.outlineStyle !== 'none' };
  });
  assert(appearance.focused && appearance.text >= 4.5 && appearance.focus >= 3, 'The selected chip has readable text and keyboard focus in the fixture theme');

  await bma.getByRole('checkbox', { name: 'Seleccionar BMA/GGAL', exact: true }).check();
  await two.click();
  await bma.waitFor({ state: 'detached' });
  assert(await mep.isVisible() && await monitor.getByRole('button', { name: 'Mover a grupo', exact: true }).count() === 0,
    '±2σ drops the 1σ row and excludes its hidden selection from bulk actions');
  await all.click();
  assert(await rows.count() === rowCount, 'Todos restores the previous rows');
  const group = monitor.getByRole('group', { name: 'Filtrar ratios por grupo' });
  await group.getByRole('button', { name: /^Acciones / }).click();
  await two.click();
  assert(await rows.count() === 0, 'A deviation filter intersects the active group');
  await group.getByRole('button', { name: /^Todos / }).click();
  await one.click();
  await findChip(bma, '↑1σ').focus();
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer());
  await bma.getByRole('button', { name: 'Mover par BMA/GGAL', exact: true }).dispatchEvent('dragstart', { dataTransfer });
  await bma.and(page.locator('.ro-dragging')).waitFor();
  const activeBook = () => page.evaluate(async () => Object.entries(await chrome.storage.local.get(null))
    .find(([key]) => key.startsWith('RatioOperationsV1:'))?.[1].revision);
  const revision = await activeBook();
  await page.evaluate(() => window.ratiosFixture.price('BMA-2', 10000));
  await bma.waitFor({ state: 'detached' });
  await one.and(page.locator(':focus')).waitFor();
  assert(true, 'A live tick removes a row that no longer matches and returns focus to the active filter');
  await mep.dispatchEvent('dragover', { dataTransfer });
  await mep.dispatchEvent('drop', { dataTransfer });
  await dataTransfer.dispose();
  assert(await activeBook() === revision && !await monitor.locator('.ro-drop-target').count(),
    'A row leaving the filter cancels its drag without reordering saved ratios');

  await gear.click();
  await settings.waitFor();
  assert(await press(settings, 'Móviles').getAttribute('aria-pressed') === 'true' &&
    await press(settings, '1 mes').getAttribute('aria-pressed') === 'true', 'The gear starts at Móviles and 1 mes');
  for (const label of ['Estáticas', '3 meses']) {
    const option = press(settings, label);
    await option.press('Space');
    await option.and(page.locator('[aria-pressed=true][aria-disabled=false]')).waitFor();
  }
  const threeMonthChip = mep.locator('.ro-deviation-chip[title$="Estáticas · 3 meses"]');
  await threeMonthChip.waitFor();
  const ratioColumn = settings.getByRole('checkbox', { name: 'Ratio / brecha', exact: true });
  await ratioColumn.uncheck();
  await monitor.getByRole('columnheader', { name: /Ratio \/ brecha/ }).waitFor({ state: 'detached' });
  assert(await mep.isVisible() && await one.getAttribute('aria-pressed') === 'true', 'The active filter works even with its ratio column hidden');
  await ratioColumn.check();
  await page.keyboard.press('Escape');
  await settings.waitFor({ state: 'hidden' });
  const mepHistoryCalls = () => page.evaluate(() => window.ratiosFixture.dailySeriesCalls
    .filter(({ id }) => id === 'AL30-2' || id === 'AL30D-2'));
  const mepHistoryReads = async () => (await mepHistoryCalls()).length;
  const readsBefore = await mepHistoryReads();
  const closeCount = /\d+ cierres coincidentes/.exec(await threeMonthChip.getAttribute('title'))[0];
  await threeMonthChip.click();
  const history = monitor.locator('.ct-ratio-history');
  await history.locator('.ct-ratio-history-plot path.ct-ratio-history-mean').waitFor({ state: 'attached' });
  assert(await threeMonthChip.evaluate(chip => {
    const guides = chip.querySelectorAll('svg path');
    return ['sigma-2', 'sigma-1', 'mean'].every((name, i) => {
      const actual = getComputedStyle(guides[i+1]);
      const chart = getComputedStyle(document.querySelector('.ct-ratio-history-plot path.ct-ratio-history-' + name));
      return actual.stroke === chart.stroke && actual.strokeDasharray === chart.strokeDasharray;
    });
  }), 'The scale matches the history colors and dash patterns');
  const historyMonths = press(history, '3 meses');
  const dates = press(history, 'Fechas');
  const chart = history.getByRole('img', { name: 'Gráfico diario de MEP AL30', exact: true });
  const line = chart.locator('.ct-ratio-history-line');
  const summary = history.locator('.ct-ratio-history-summary').first();
  const sample = history.getByText(/^Muestra de la señal ·/);
  const plottedSeries = async () => {
    await summary.waitFor();
    await history.getByText('Cargando cierres diarios…', { exact: true }).waitFor({ state: 'hidden' });
    const cursor = history.locator('.ct-ratio-history-point');
    const readPoint = () => cursor.evaluate(node => ({ day: node.querySelector('time').dateTime, text: node.textContent }));
    const points = [await readPoint()];
    const count = (await line.getAttribute('d')).match(/[ML]/g).length;
    for (let i = 1; i < count; i++) {
      await chart.press('ArrowLeft');
      points.push(await readPoint());
    }
    return points;
  };
  const bandSnapshot = () => history.evaluate(node => ({
    levels: [...node.querySelectorAll('[data-band-label]')].map(label => label.textContent),
    summary: [...node.querySelectorAll('.ct-ratio-history-summary')].map(line => line.textContent),
    selected: [...node.querySelectorAll('button[aria-pressed=true]')].map(button => button.textContent),
  }));
  const signalSeries = await plottedSeries();
  const staticBands = await bandSnapshot();
  const readsAfterSignal = await mepHistoryReads();
  await mep.getByText('MEP AL30', { exact: true }).click();
  const rowSeries = await plottedSeries();
  assert(staticBands.levels.length === 5 && JSON.stringify(await bandSnapshot()) === JSON.stringify(staticBands),
    'The row and the static chip use identical presets, sample dates, counts, mean, sigma and thresholds');
  assert(JSON.stringify(signalSeries) === JSON.stringify(rowSeries),
    `The indicator and the row plot the same dates and ratios (${signalSeries[1].text} / ${rowSeries[1].text} as latest close)`);
  assert(signalSeries[0].text.includes('En curso') && signalSeries[1].day === '2026-12-27' && signalSeries.at(-1).day === '2026-09-28',
    'The three-month chart includes December closes and retains the separate in-progress point');
  assert(readsBefore === readsAfterSignal && await mepHistoryReads() === readsAfterSignal,
    'The signal and the row reuse Monitor coverage without native reads');
  await press(history, '1 mes').click();
  await history.getByText('Cargando cierres diarios…', { exact: true }).waitFor({ state: 'hidden' });
  await mep.getByText('MEP AL30', { exact: true }).click();
  await sample.waitFor();
  await history.getByText('Cargando cierres diarios…', { exact: true }).waitFor({ state: 'hidden' });
  assert(JSON.stringify(await bandSnapshot()) === JSON.stringify(staticBands),
    'Clicking the row restores the indicator even after a different chart period');
  await threeMonthChip.click();
  const thresholds = () => chart.locator('path.ct-ratio-history-mean, path[data-sigma]').evaluateAll(
    paths => paths.map(path => path.getAttribute('d')),
  );
  // Wait for ResizeObserver to apply the chart's actual size before comparing its paths.
  await page.waitForFunction(() => {
    const svg = document.querySelector('.ct-ratio-history-plot svg');
    if (!svg) return false;
    const { width, height } = svg.getBoundingClientRect();
    const viewBox = svg.viewBox.baseVal;
    return Math.abs(viewBox.width - width) < 1 && Math.abs(viewBox.height - height) < 1;
  });
  const closes = await line.getAttribute('d');
  const signalThresholds = await thresholds();
  assert(await historyMonths.getAttribute('aria-pressed') === 'true' && await dates.getAttribute('aria-pressed') === 'false' &&
    await press(history, 'Estáticas').getAttribute('aria-pressed') === 'true' &&
    (await sample.innerText()).includes(closeCount + ' · Media ') && signalThresholds.length === 5 &&
    JSON.stringify(await sample.locator('time').evaluateAll(times => times.map(time => time.dateTime))) ===
      JSON.stringify(['2026-09-01', '2026-11-30']),
  'The chip selects 3 months and displays all five levels and the dates and size of the original sample');
  await historyMonths.click();
  assert(await line.getAttribute('d') === closes && JSON.stringify(await thresholds()) === JSON.stringify(signalThresholds),
    'Pressing the selected period keeps the same closes and thresholds');
  assert(await mepHistoryReads() === readsAfterSignal, 'Reselecting the static signal and pressing its period do not read more closes');
  await dates.click();
  assert(await history.getByLabel('Desde').inputValue() === '2026-09-28' && await history.getByLabel('Hasta').inputValue() === '2026-12-28',
    'The date controls show the plotted rolling interval');
  await press(history, 'Cerrar histórico de Ratios').click();

  await page.evaluate(() => {
    window.mainStore.seriesStore = { ...window.mainStore.seriesStore };
    window.ratiosFixture.failDailySeries('AL30-2', true);
  });
  await threeMonthChip.click();
  await history.getByText(/AL30: .*HTTP 401/).waitFor();
  await chart.press('ArrowLeft');
  assert((await summary.innerText()).startsWith('Histórico parcial · ') &&
    await history.locator('.ct-ratio-history-point time').getAttribute('datetime') === '2026-11-30' &&
    (await line.getAttribute('d')).match(/M/g).length === 2 &&
    await chart.locator('[data-band-label]').count() === 5,
  'A failed history request keeps the known closes and levels, marks the chart as partial and breaks the line to today');
  await page.evaluate(() => {
    window.ratiosFixture.failDailySeries('AL30-2', false);
    const store = window.mainStore.seriesStore, original = store.getDailySeries;
    window.ratioQaBadHistory = 'empty';
    store.getDailySeries = async function (id, from, to) {
      if (window.ratioQaBadHistory === 'empty' && id === 'AL30-2') return { series: [] };
      const response = await original.call(this, id, from, to);
      if (window.ratioQaBadHistory !== 'disjoint' || (id !== 'AL30-2' && id !== 'AL30D-2')) return response;
      return { ...response, series: response.series.filter(point => point.date.getUTCDate() % 2 === Number(id === 'AL30-2')) };
    };
    window.ratioQaRestoreHistory = () => { store.getDailySeries = original; };
  });
  const retryHistory = press(history, 'Reintentar histórico');
  const incompleteHistory = history.getByText('Matriz no devolvió cierres coincidentes para el rango.', { exact: true });
  await retryHistory.click();
  await incompleteHistory.waitFor();
  await chart.press('ArrowLeft');
  assert((await summary.innerText()).startsWith('Histórico parcial · ') &&
    await history.locator('.ct-ratio-history-point time').getAttribute('datetime') === '2026-11-30' &&
    await retryHistory.isVisible(),
  'An empty market series preserves the known sample and offers retry');
  await page.evaluate(() => { window.ratioQaBadHistory = 'disjoint'; });
  await retryHistory.click();
  await incompleteHistory.waitFor();
  await chart.press('ArrowLeft');
  assert((await summary.innerText()).startsWith('Histórico parcial · ') &&
    await history.locator('.ct-ratio-history-point time').getAttribute('datetime') === '2026-11-30' &&
    await retryHistory.isVisible(),
  'Market series with disjoint dates preserve the known sample and offer retry');
  await page.evaluate(() => window.ratioQaRestoreHistory());
  await retryHistory.click();
  await history.getByText('Cargando cierres diarios…', { exact: true }).waitFor({ state: 'hidden' });
  await chart.press('ArrowLeft');
  assert(!(await summary.innerText()).includes('Histórico parcial') &&
    await history.locator('.ct-ratio-history-point time').getAttribute('datetime') === '2026-12-27',
  'Retry restores the December closes and clears the partial-history status');
  await press(history, 'Cerrar histórico de Ratios').click();

  await mep.getByText('MEP AL30', { exact: true }).click();
  const rowBeforeSettings = await plottedSeries();
  const beforeLookback = await mepHistoryReads();
  await press(history, 'Móviles').click();
  await history.getByText('Bandas de los 20 cierres coincidentes previos.', { exact: true }).waitFor();
  const lookbackCalls = (await mepHistoryCalls()).slice(beforeLookback);
  assert(lookbackCalls.length > 0 && lookbackCalls.every(call => call.to < Date.parse('2026-09-28') / 1000) &&
    JSON.stringify(await plottedSeries()) === JSON.stringify(rowBeforeSettings),
  'Changing the chart bands retains the visible series and reads only prior closes');
  const movingLevels = () => chart.locator('[data-band-label]').allTextContents();
  const todayLevels = await movingLevels();
  await dates.click();
  await history.getByLabel('Desde').fill('2026-12-28');
  await history.getByLabel('Hasta').fill('2026-12-28');
  await press(history, 'Aplicar').click();
  await chart.locator('[data-band-label="0"]').waitFor();
  assert(JSON.stringify(await movingLevels()) === JSON.stringify(todayLevels),
    'A today-only moving chart uses the same distinct previous closes as the wider chart');
  await historyMonths.click();
  await press(history, 'Estáticas').click();
  await history.getByText('Cargando cierres diarios…', { exact: true }).waitFor({ state: 'hidden' });
  const readsBeforeSettings = await mepHistoryReads();
  await gear.click();
  await press(settings, 'Móviles').click();
  await press(settings, 'Móviles').and(page.locator('[aria-pressed=true][aria-disabled=false]')).waitFor();
  await gear.click();
  assert(JSON.stringify(await plottedSeries()) === JSON.stringify(rowBeforeSettings) && await mepHistoryReads() === readsBeforeSettings,
    'Changing the Monitor bands leaves the open row chart and its native reads unchanged');
  await press(history, 'Cerrar histórico de Ratios').click();
  for (const [id, price, target, badge] of [
    ['BMA-2', 10300, bma, '↑1σ'], ['BMA-2', 9700, bma, '↓1σ'],
    ['AL30-2', 51500, mep, '↑2σ'], ['AL30-2', 48500, mep, '↓2σ'],
  ]) {
    await page.evaluate(([id, price]) => window.ratiosFixture.price(id, price), [id, price]);
    await findChip(target, badge).and(page.locator('[title$="Móviles · 3 meses"]')).click();
    assert(await press(history, 'Móviles').getAttribute('aria-pressed') === 'true' &&
      await historyMonths.getAttribute('aria-pressed') === 'true', `${badge} opens with Móviles and 3 meses selected`);
  }
  await history.getByText('Cargando cierres diarios…', { exact: true }).waitFor({ state: 'hidden' });
  const movingThresholds = await thresholds();
  const movingBands = await bandSnapshot();
  await mep.getByText('MEP AL30', { exact: true }).click();
  await history.getByText('Cargando cierres diarios…', { exact: true }).waitFor({ state: 'hidden' });
  assert(JSON.stringify(await bandSnapshot()) === JSON.stringify(movingBands) &&
    JSON.stringify(await thresholds()) === JSON.stringify(movingThresholds),
  'The row preserves the moving chip window and every point of all five bands');
  assert(movingThresholds.length === 5 && movingThresholds.every(path =>
    new Set([...path.matchAll(/[ML][^,]+,([^ML]+)/g)].map(([, y]) => y)).size > 1),
  'The five moving levels vary along the available closes');
  const movingReads = await mepHistoryReads();
  await historyMonths.click();
  await press(history, 'Móviles').click();
  assert(JSON.stringify(await thresholds()) === JSON.stringify(movingThresholds) && await mepHistoryReads() === movingReads,
    'Reselecting the moving signal period and mode keeps its plot and does not read series again');
  await press(history, 'Estáticas').click();
  assert(await press(history, 'Estáticas').getAttribute('aria-pressed') === 'true' &&
    await dates.getAttribute('aria-pressed') === 'true', 'A manual switch to Estáticas keeps the exact dates of the signal');
  await press(history, 'Cerrar histórico de Ratios').click();
  await bma.getByText('BMA/GGAL', { exact: true }).click();
  await gear.click();
  await press(settings, 'Estáticas').click();
  await press(settings, 'Estáticas').and(page.locator('[aria-pressed=true][aria-disabled=false]')).waitFor();
  await gear.click();
  await threeMonthChip.waitFor();
  const readsBeforeSwitch = await mepHistoryReads();
  await mep.getByText('MEP AL30', { exact: true }).click();
  await chart.waitFor();
  await history.getByText('Cargando cierres diarios…', { exact: true }).waitFor({ state: 'hidden' });
  await chart.press('ArrowLeft');
  const switchReads = (await mepHistoryCalls()).slice(readsBeforeSwitch);
  assert(await history.locator('.ct-ratio-history-point time').getAttribute('datetime') === '2026-12-27' && switchReads.length === 0,
    `A different row uses the current Monitor settings and reuses its covered closes (${JSON.stringify(switchReads)} new reads)`);
  await threeMonthChip.click();
  await chart.locator('.ct-ratio-history-in-progress').waitFor();
  await history.getByText('Cargando cierres diarios…', { exact: true }).waitFor({ state: 'hidden' });
  await history.evaluate(node => { window.ratioHistoryBeforeRollover = node; });
  const readsBeforeRollover = await mepHistoryReads();
  const latestPoint = history.locator('.ct-ratio-history-point');
  const pointOn = day => latestPoint.filter({ has: page.locator(`time[datetime="${day}"]`) });
  await page.evaluate(() => { window.ratioQaNow = Date.parse('2026-12-29T03:00:00Z'); });
  await chart.locator('.ct-ratio-history-in-progress').waitFor({ state: 'detached' });
  await pointOn('2026-12-28').waitFor();
  assert(!(await latestPoint.innerText()).includes('En curso') &&
    await history.evaluate(node => node === window.ratioHistoryBeforeRollover) &&
    await historyMonths.getAttribute('aria-pressed') === 'true' &&
    await press(history, 'Estáticas').getAttribute('aria-pressed') === 'true',
  'At midnight in Argentina the open chart keeps the panel and band choices and plots the previous close');
  const rolloverReads = (await mepHistoryCalls()).slice(readsBeforeRollover);
  const lastClosedSecond = Date.parse('2026-12-29') / 1000 - 1;
  assert(rolloverReads.length === 2 && new Set(rolloverReads.map(({ id }) => id)).size === 2 &&
    rolloverReads.every(({ to }) => to === lastClosedSecond),
    `Rollover reads daily closes once per leg, through the previous day (${JSON.stringify(rolloverReads)})`);
  const tickInNewSession = price => page.evaluate(price => {
    window.ratioQaNow = Date.parse('2026-12-29T18:00:00Z');
    for (const [id, value] of [['AL30-2', price], ['AL30D-2', 50]]) {
      const security = window.mainStore.securityStore.securities.find(item => item.id === id);
      security.md.lstdStr = new Date().toISOString();
      window.ratiosFixture.price(id, value);
    }
  }, price);
  await tickInNewSession(48000);
  await pointOn('2026-12-29').filter({ hasText: 'En curso' }).waitFor();
  await findChip(mep, '↓2σ').waitFor();
  const readsBeforePriceChange = await mepHistoryReads();
  await tickInNewSession(47500);
  await pointOn('2026-12-29').filter({ hasText: /950\b/ }).waitFor();
  assert(await mepHistoryReads() === readsBeforePriceChange, 'Price changes reuse the daily series');
  await dates.click();
  assert(await history.getByLabel('Hasta').inputValue() === '2026-12-29', 'The rolling range ends on the new session');
  await page.evaluate(() => {
    delete window.ratioHistoryBeforeRollover;
  });
  await press(history, 'Cerrar histórico de Ratios').click();
  await page.setViewportSize({ width: 420, height: 900 });
  await two.scrollIntoViewIfNeeded();
  assert(await filter.evaluate(node => {
    const box = node.getBoundingClientRect();
    return box.left >= 0 && box.right <= innerWidth + 1;
  }), 'The compact header is reachable by horizontal scrolling at 420px');
  await page.reload();
  await open();
  await gear.click();
  await press(settings, '3 meses').and(page.locator('[aria-pressed=true][aria-disabled=false]')).waitFor();
  assert(await press(settings, 'Estáticas').getAttribute('aria-pressed') === 'true' && await all.getAttribute('aria-pressed') === 'true',
    'Band choices persist on reload while the filter starts at Todos');
  await gear.click();
  await bma.getByText('BMA/GGAL', { exact: true }).click();
  const bmaChart = history.getByRole('img', { name: 'Gráfico diario de BMA/GGAL', exact: true });
  await bmaChart.waitFor();
  await history.getByText('Cargando cierres diarios…', { exact: true }).waitFor({ state: 'hidden' });
  await page.evaluate(() => {
    const store = window.mainStore.seriesStore;
    window.mainStore.seriesStore = { ...store, async getDailySeries(id, from, to) {
      if (id !== 'BMA-2' && id !== 'GGAL-2' || to >= Date.parse('2026-09-28') / 1000) return store.getDailySeries(id, from, to);
      if (to < Date.parse('2026-06-30') / 1000) throw { response: { status: 503 } };
      const response = await store.getDailySeries(id, from, to);
      return { ...response, series: response.series.slice(-15) };
    } };
  });
  await press(history, 'Móviles').click();
  await history.getByText('Matriz no devolvió todos los cierres previos para las bandas móviles.', { exact: true }).waitFor();
  assert(await bmaChart.evaluate(svg => {
    const prices = [...svg.querySelector('path.ct-ratio-history-line').getAttribute('d').matchAll(/[ML]([^,]+),/g)].map(match => match[1]);
    const firstBand = svg.querySelector('path[data-sigma="2"]').getAttribute('d').match(/M([^,]+),/)[1];
    const visibleBeforeBand = prices.indexOf(firstBand);
    return visibleBeforeBand > 0 && visibleBeforeBand < 20;
  }), 'An older-read failure preserves the recent lookback and the moving bands it supports');
  return { checks };
};
