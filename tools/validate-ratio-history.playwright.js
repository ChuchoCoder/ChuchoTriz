// Production Monitor and reader with the offline native-series fixture.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url())) throw Error('Use the offline Ratios fixture.');
  const checks = [];
  const assert = (condition, detail) => { if (!condition) throw Error(detail); checks.push(detail); };
  const today = await page.evaluate(() => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Argentina/Buenos_Aires', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(Date.now()));
  const day = 86400, lastClose = Date.parse(today) / 1000 - day;
  const recentFrom = lastClose - 90 * day, recentTo = lastClose + day - 1;
  const calls = async () => page.evaluate(() => window.ratiosFixture.dailySeriesCalls);
  const isMonitorRead = call => call.from === recentFrom && call.to === recentTo;
  const requests = async () => (await calls()).filter(call => !isMonitorRead(call));
  const widget = page.getByRole('region', { name: 'Ratios de instrumentos' });
  const monitor = page.getByRole('region', { name: 'Operaciones de ratios' });
  const panel = monitor.locator('.ct-ratio-history');
  const loading = panel.getByText('Cargando cierres diarios…', { exact: true });
  const rowButton = name => monitor.getByRole('button', { name: 'Histórico diario de ' + name, exact: true });
  const row = name => monitor.locator('.ro-monitor-table tbody tr').filter({
    has: page.getByRole('button', { name: 'Histórico diario de ' + name, exact: true }),
  });
  const graph = name => panel.getByRole('img', { name: 'Gráfico diario de ' + name, exact: true });
  const tooltip = panel.getByRole('tooltip');
  const tooltipRows = () => tooltip.locator('dl:first-of-type > *').allTextContents();
  const bandLabels = chart => chart.locator('text[data-band-label]');
  async function selectLatestClose(plot, point) {
    for (let i = 0; i < 8; i++) {
      await plot.press('ArrowLeft');
      if (!(await point.innerText()).match(/Sin cierre|En curso/)) return;
    }
    throw Error('No recent close in the historical series');
  }
  async function holdDailySeries(prefix = '') {
    await page.evaluate(prefix => {
      const store = window.mainStore.seriesStore, original = store.getDailySeries;
      let release;
      const hold = new Promise(resolve => { release = resolve; });
      store.getDailySeries = async function (id, from, to) {
        const answer = await original.call(this, id, from, to);
        if (id.startsWith(prefix)) await hold;
        return answer;
      };
      window.ratiosFixture.releaseDaily = () => { store.getDailySeries = original; release(); };
    }, prefix);
  }
  async function hoverPoint(chart, atEnd) {
    await chart.scrollIntoViewIfNeeded();
    const marker = atEnd ? chart.locator('circle').first() : chart.locator('.ct-ratio-history-line');
    const { x, y } = await marker.evaluate(node => {
      const point = node instanceof SVGCircleElement ? new DOMPoint(node.cx.baseVal.value, node.cy.baseVal.value) : node.getPointAtLength(0);
      const screen = point.matrixTransform(node.getScreenCTM());
      return { x: screen.x, y: screen.y };
    });
    await page.mouse.move(x, y);
  }
  await page.getByRole('button', { name: 'Panel de ratios - ChuchoTriz', exact: true }).click();
  await widget.getByText('MEP AL30', { exact: true }).click();
  assert(!await page.locator('.ct-ratio-history').count() && !(await calls()).length, 'The dashboard widget stays idle with daily history closed');
  await page.evaluate(async today => {
    const step = 86400000, end = Date.parse(today);
    const date = day => new Date(day).toISOString().slice(0, 10);
    const rates = Object.fromEntries(Array.from({ length: 280 }, (_, i) => ['Ratios:OfficialDollar:' + date(end - (i + 1) * step), 1500 + i / 20]));
    await chrome.storage.local.set(rates);
  }, today);
  const widgetDaily = widget.getByRole('button', { name: 'Ver histórico diario de MEP AL30 vs DLR/SPOT', exact: true });
  const historyModule = '**/assets/RatioHistory-*.js';
  await page.route(historyModule, route => route.abort());
  await widgetDaily.press('Enter');
  await widget.getByRole('alert').filter({ hasText: 'No se pudo cargar el histórico.' }).waitFor();
  assert(await widgetDaily.getAttribute('aria-disabled') === 'true' && await widget.getByText('MEP AL30', { exact: true }).isVisible(),
    'The daily module failure reports recovery in the widget and preserves its table');
  await page.unroute(historyModule);
  await page.reload();
  await widgetDaily.press('Enter');
  const widgetDialog = page.getByRole('dialog', { name: 'Histórico diario de MEP AL30 vs DLR/SPOT' });
  const widgetPlot = widgetDialog.getByRole('img', { name: 'Gráfico diario de MEP AL30 vs DLR/SPOT' });
  await widgetDialog.getByRole('button', { name: '6 meses', exact: true }).click();
  await widgetDialog.locator('.ct-ratio-history-summary').waitFor();
  assert(Number.parseInt(await widgetDialog.locator('.ct-ratio-history-summary').innerText(), 10) > 50 &&
    (await widgetPlot.locator('.ct-ratio-history-line').getAttribute('d')).split('M').length > 2 &&
    await widgetPlot.locator('path[data-sigma]').count() === 4,
  'The widget joins dated A 3500, displays six months of closes and draws gaps and all four bands');
  const lightWidget = await page.evaluate(() => document.documentElement.dataset.theme === 'dma_day');
  assert(await widgetDialog.getByRole('button', { name: '6 meses', exact: true }).evaluate(button => getComputedStyle(button).backgroundColor) ===
    (lightWidget ? 'rgb(217, 238, 230)' : 'rgb(29, 57, 49)'), 'The widget uses the current theme for the active range');
  const widgetBands = await widgetPlot.locator('path[data-sigma]').evaluateAll(lines => lines.map(line => getComputedStyle(line).stroke));
  const [one, two] = lightWidget ? ['rgb(36, 99, 70)', 'rgb(120, 91, 7)'] : ['rgb(131, 217, 168)', 'rgb(240, 206, 112)'];
  assert(JSON.stringify(widgetBands) === JSON.stringify([two, one, one, two]), 'The widget uses the themed band colors');
  await selectLatestClose(widgetPlot, widgetDialog.locator('.ct-ratio-history-point'));
  assert((await widgetDialog.locator('.ct-ratio-history-point').innerText()).includes('A 3500 · BCRA'),
    'The widget exposes A 3500 as the historical source');
  await page.keyboard.press('Escape');
  await widgetDialog.waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Ver histórico diario de MEP AL30 vs DLR/SPOT');
  assert(!(await calls()).some(call => call.id === 'rx_DDF_DLR_SPOT'), 'The widget reuses the daily reader and skips the empty Matriz spot series');
  await widget.getByRole('button', { name: 'Ver histórico diario de CCL AL30 vs DLR/SPOT', exact: true }).click();
  const cableDialog = page.getByRole('dialog', { name: 'Histórico diario de CCL AL30 vs DLR/SPOT' });
  const cableGraph = cableDialog.getByRole('img', { name: 'Gráfico diario de CCL AL30 vs DLR/SPOT' });
  await cableDialog.locator('.ct-ratio-history-summary').waitFor();
  await selectLatestClose(cableGraph, cableDialog.locator('.ct-ratio-history-point'));
  const importedDay = await cableDialog.locator('.ct-ratio-history-point time').getAttribute('datetime');
  await cableDialog.getByText('Actualizar A 3500', { exact: true }).click();
  await cableDialog.getByLabel('JSON de A 3500', { exact: true }).fill(JSON.stringify({
    status: 200, results: [{ idVariable: 5, detalle: [{ fecha: importedDay, valor: 1650 }] }],
  }));
  await cableDialog.getByRole('button', { name: 'Importar', exact: true }).click();
  await cableDialog.getByText('1 referencia guardada.', { exact: true }).waitFor();
  await selectLatestClose(cableGraph, cableDialog.locator('.ct-ratio-history-point'));
  assert(await cableDialog.getByRole('tooltip').getByText('1.650,00', { exact: true }).isVisible(),
    'The CCL widget applies the imported official value to the same dated close');
  await cableDialog.getByRole('button', { name: 'Cerrar histórico de Ratios', exact: true }).click();
  await page.evaluate(() => {
    // Start the Monitor scenario with its own series cache.
    window.mainStore.seriesStore = { ...window.mainStore.seriesStore };
    window.ratiosFixture.dailySeriesCalls.length = 0;
  });
  await page.evaluate(({ from, to }) => {
    const store = window.mainStore.seriesStore, read = store.getDailySeries;
    window.monitorCloses = {};
    window.ratiosFixture.makeDailySeriesSparse('GD30-2');
    store.getDailySeries = async function (id, start, end) {
      const response = await read.call(this, id, start, end);
      if (start === from && end === to) window.monitorCloses[id] = response.series;
      return response;
    };
  }, { from: recentFrom, to: recentTo });
  await page.evaluate(() => chrome.storage.local.set({ ChuchoTrizSidebarShortcuts: true }));
  await page.locator('.DirectAccessBar').getByRole('link', { name: 'Ratios', exact: true }).click();
  await page.waitForURL(url => url.searchParams.get('chuchotriz') === 'ratios');
  await rowButton('MEP AL30').waitFor();
  await row('MEP AL30').getByRole('button', { name: 'Mover par MEP AL30', exact: true }).click();
  assert(!await panel.count() && !(await requests()).length, 'Using the row handle does not select or fetch chart history');
  await page.waitForFunction(() => window.monitorCloses['AL30-2'] && window.monitorCloses['AL30D-2'] && window.monitorCloses['GD30-2']);
  assert((await calls()).every(isMonitorRead), 'A sparse pair stays within the configured window without fetching an older series');
  const { mean, sigma, firstDay, closeCount } = await page.evaluate(today => {
    const start = new Date(today), day = start.getUTCDate();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - 1);
    const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0));
    start.setUTCDate(Math.min(day, last.getUTCDate()));
    const a = window.monitorCloses['AL30-2'], b = window.monitorCloses['AL30D-2'];
    const byDay = new Map(b.map(point => [+point.date, point.close]));
    const closes = a.filter(point => +point.date >= +start && byDay.has(+point.date));
    const values = closes.map(point => point.close / byDay.get(+point.date));
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return { mean, sigma: Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length),
      firstDay: start.toISOString().slice(0, 10), closeCount: closes.length };
  }, today);
  const closeSummary = closeCount + ' cierres coincidentes';
  const indicatorSummary = closeSummary + ' · Móviles · 1 mes';
  const monitorChip = row('MEP AL30').locator('.ro-deviation-chip');
  const ratioValue = row('MEP AL30').locator('.ro-ratio .ct-opt-quote-value');
  assert(await ratioValue.evaluate(value => {
    const light = value.closest('.ct-free-settings-panel').dataset.colorScheme === 'light';
    return getComputedStyle(value).color === (light ? 'rgb(24, 43, 58)' : 'rgb(255, 255, 255)');
  }), 'The ratio uses neutral text in the current theme');
  const beforeTicks = (await calls()).length;
  function chipAppearance(chip, measureFocus) {
    const style = getComputedStyle(chip);
    const context = document.createElement('canvas').getContext('2d');
    const luminance = cssColor => {
      context.clearRect(0, 0, 1, 1); context.fillStyle = cssColor; context.fillRect(0, 0, 1, 1);
      const [r, g, b] = Array.from(context.getImageData(0, 0, 1, 1).data, value => value / 255)
        .map(value => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
      return .2126 * r + .7152 * g + .0722 * b;
    };
    const light = luminance(measureFocus ? style.outlineColor : style.color);
    const dark = luminance(measureFocus ? getComputedStyle(chip.closest('tr')).backgroundColor : style.backgroundColor);
    const box = chip.getBoundingClientRect(), cell = chip.closest('td').getBoundingClientRect();
    return { color: style.color, contrast: (Math.max(light, dark) + .05) / (Math.min(light, dark) + .05),
      fits: box.left >= cell.left && box.right <= cell.right, focused: chip.matches(':focus-visible') && style.outlineStyle !== 'none' };
  }
  const colors = [];
  for (const [z, label] of [[1.25, '↑1σ'], [-2.25, '↓2σ']]) {
    await page.evaluate(value => window.ratiosFixture.price('AL30-2', value), (mean + z * sigma) * 50);
    const title = (z > 0 ? '+' : '-') + Math.abs(z).toLocaleString('es-AR') + 'σ · ' + indicatorSummary;
    const updatedChip = row('MEP AL30').getByRole('button', { name: 'Ver histórico de MEP AL30 · ' + title, exact: true });
    await updatedChip.hover();
    assert(await updatedChip.getAttribute('title') === title && (await updatedChip.innerText()).includes(label),
      'The Monitor shows ' + label + ' with its signed deviation in the tooltip');
    colors.push(await monitorChip.evaluate(chipAppearance, false));
  }
  assert(colors[0].color !== colors[1].color && colors.every(color => color.contrast >= 4.5 && color.fits),
    'Green and yellow chips fit the ratio cell and exceed 4.5:1 in the current theme');
  await row('MEP AL30').getByRole('button', { name: 'Mover par MEP AL30', exact: true }).focus();
  await page.keyboard.press('Tab');
  const focus = await monitorChip.evaluate(chipAppearance, true);
  assert(focus.focused && focus.contrast >= 3, 'The chip has a visible keyboard focus outline with at least 3:1 contrast');
  await monitorChip.click();
  const chipChart = graph('MEP AL30');
  await chipChart.waitFor();
  const chipDates = panel.getByRole('button', { name: 'Fechas', exact: true });
  const chipMonth = panel.getByRole('button', { name: '1 mes', exact: true });
  const chipMode = panel.getByRole('button', { name: 'Móviles', exact: true });
  const summary = panel.locator('.ct-ratio-history-summary').first();
  assert(await chipMonth.getAttribute('aria-pressed') === 'true' && await chipDates.getAttribute('aria-pressed') === 'false' &&
    await chipMode.getAttribute('aria-pressed') === 'true' && (await summary.innerText()).startsWith(closeSummary + ' · Media ') &&
    await chipChart.locator('.ct-ratio-history-in-progress').count() === 1,
   'Clicking the chip selects Móviles and 1 month and plots the already loaded closes with the live point');
  await loading.waitFor({ state: 'hidden' });
  assert((await calls()).length === beforeTicks, 'The one-month moving signal reuses the Monitor cache without native reads');
  const number = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 0 });
  const expectedBands = [2, 1, 0, -1, -2].map(limit =>
    (limit === 0 ? 'Media ' : (limit > 0 ? '+' : '−') + Math.abs(limit) + 'σ ') + number.format(mean + limit * sigma));
  assert(JSON.stringify(await bandLabels(chipChart).allTextContents()) === JSON.stringify(expectedBands),
    'The moving bands end at the mean and four thresholds used for the signal today');
  await chipChart.press('ArrowLeft');
  assert(await tooltip.locator('dl[aria-label="Bandas móviles"]').count() === 1,
    'Keyboard inspection shows the moving thresholds of the selected close');
  const afterChip = (await calls()).length;
  await chipDates.click();
  assert(await panel.getByLabel('Desde').inputValue() === firstDay && await panel.getByLabel('Hasta').inputValue() === today,
    'The chip opens the configured calendar window and includes today');
  await panel.getByRole('button', { name: 'Cerrar histórico de Ratios' }).click();
  assert(await monitorChip.evaluate(chip => chip === document.activeElement), 'Closing the chip chart restores focus to the chip');
  await page.evaluate(value => window.ratiosFixture.price('AL30-2', value), mean * 50);
  await monitorChip.waitFor({ state: 'detached' });
  const focusAfterTick = await rowButton('MEP AL30').evaluate(button => {
    const active = button.ownerDocument.activeElement;
    return { restored: active === button, label: active?.getAttribute('aria-label') || active?.tagName };
  });
  assert(focusAfterTick.restored,
    'When a focused chip disappears, focus moves to Histórico for the same pair (actual: ' + focusAfterTick.label + ')');
  const recentIds = (await calls()).filter(call => call.from === recentFrom).map(call => call.id);
  assert((await calls()).length === afterChip && recentIds.length === new Set(recentIds).size,
    'Live ticks clear the chip within one deviation without additional history reads, and rows share their instruments');
  await page.evaluate(() => window.ratiosFixture.price('AL30-2', 70000));
  await monitorChip.waitFor();
  await rowButton('MEP AL30').press('Enter');
  await chipChart.waitFor();
  await loading.waitFor({ state: 'hidden' });
  assert(await chipMonth.getAttribute('aria-pressed') === 'true' && await chipMode.getAttribute('aria-pressed') === 'true' &&
    JSON.stringify(await bandLabels(chipChart).allTextContents()) === JSON.stringify(expectedBands),
  'Histórico opens the same calendar month and all five moving levels as the chip');
  await panel.getByRole('button', { name: 'Cerrar histórico de Ratios' }).click();
  // Exercise standalone history, including arbitrary ranges, with the indicator disabled.
  const showIndicator = async visible => {
    const gear = monitor.getByRole('button', { name: 'Configurar Monitor', exact: true });
    await gear.click();
    const settings = monitor.getByRole('dialog', { name: 'Configurar Monitor', exact: true });
    await settings.getByRole('checkbox', { name: 'Ratio / brecha', exact: true }).setChecked(visible);
    await page.keyboard.press('Escape');
    await settings.waitFor({ state: 'hidden' });
    await ratioValue.waitFor({ state: visible ? 'visible' : 'detached' });
  };
  await showIndicator(false);
  await holdDailySeries();
  await rowButton('MEP AL30').press('Enter');
  const mep = graph('MEP AL30');
  await mep.waitFor();
  const point = panel.locator('.ct-ratio-history-point time');
  await mep.locator('.ct-ratio-history-in-progress').waitFor({ state: 'attached' });
  await panel.getByText(/1\.400 · En curso/).waitFor();
  assert(await loading.isVisible() && await point.getAttribute('datetime') === today &&
    (await panel.locator('.ct-ratio-history-point').innerText()).includes('1.400 · En curso'),
  'Today’s Monitor ratio appears as in progress while the daily series response is held');
  assert(await mep.locator('.ct-ratio-history-in-progress').evaluate(dot => {
    const style = getComputedStyle(dot);
    return style.stroke === style.color && style.fill !== style.stroke;
  }), 'The in-progress marker has a visible outline in the current theme');
  await hoverPoint(mep, true);
  assert(await tooltip.locator('time').getAttribute('datetime') === today &&
    (await tooltip.innerText()).includes('En curso') &&
    JSON.stringify(await tooltipRows()) === JSON.stringify(['Ratio', '1.400', 'A · AL30', '70.000,00', 'B · AL30D', '50,00']),
  'Hovering over today shows its date, ratio and both live leg prices');
  await page.evaluate(() => window.ratiosFixture.releaseDaily());
  await loading.waitFor({ state: 'hidden' });
  assert(await tooltip.locator('time').getAttribute('datetime') === today, 'Loading past points preserves the date selected in the tooltip');
  await hoverPoint(mep, false);
  assert(await tooltip.locator('time').getAttribute('datetime') < today &&
    !(await tooltip.innerText()).includes('En curso') && await tooltip.evaluate(node => {
      const box = node.getBoundingClientRect(), plot = node.parentElement.getBoundingClientRect();
      const css = getComputedStyle(node);
      return box.left >= plot.left && box.right <= plot.right && css.color !== css.backgroundColor &&
        css.backgroundColor !== 'rgba(0, 0, 0, 0)';
    }), 'Hovering over an earlier point updates the tooltip and keeps it visible in the current theme');
  await panel.locator('header strong').hover();
  assert(!await tooltip.count(), 'The tooltip closes when the pointer leaves the chart');
  assert(await panel.locator('header strong').evaluate(node => document.activeElement === node) &&
    await rowButton('MEP AL30').getAttribute('aria-controls') === await panel.getAttribute('id'),
  'Keyboard activation moves directly to the associated history panel');
  const quoteTime = row('MEP AL30').locator('.ro-updated');
  const lastValue = await quoteTime.innerText(), beforePartialQuote = (await calls()).length;
  const al30Time = await page.evaluate(() => {
    const { md } = window.mainStore.securityStore.securities.find(s => s.id === 'AL30-2');
    const time = md.lstdStr;
    delete md.lstdStr;
    md.seq++;
    window.ratiosFixture.price('AL30D-2', 35);
    return time;
  });
  await panel.getByText(/2\.000 · En curso/).waitFor();
  assert(lastValue !== '—' && await quoteTime.innerText() === lastValue &&
    await mep.locator('.ct-ratio-history-in-progress').count() === 1 && (await calls()).length === beforePartialQuote,
  'A book update that repeats a last price without its time preserves Últ. valor and today’s chart point');
  await page.evaluate(time => {
    const { md } = window.mainStore.securityStore.securities.find(s => s.id === 'AL30-2');
    md.lstdStr = time;
    md.seq++;
    window.ratiosFixture.price('AL30D-2', 50);
  }, al30Time);
  await panel.getByText(/1\.400 · En curso/).waitFor();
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
  const latestDay = await point.getAttribute('datetime');
  const latestBands = await bandLabels(mep).allTextContents();
  await hoverPoint(mep, true);
  const inspectedBands = () => tooltip.locator('.ct-ratio-history-tooltip-bands > div').evaluateAll(rows =>
    rows.map(row => row.querySelector('dt').textContent + ' ' + row.querySelector('dd').textContent));
  assert(latestBands.length === 5 && latestBands[2].startsWith('Media ') && JSON.stringify(await inspectedBands()) === JSON.stringify(latestBands),
    'The moving axis labels match the tooltip for the most recent plotted day');
  // Consecutive sessions can share the same rounded labels.
  let previousBands = latestBands;
  for (let i = 0; i < 8 && JSON.stringify(previousBands) === JSON.stringify(latestBands); i++) {
    await mep.press('ArrowLeft');
    previousBands = await inspectedBands();
  }
  assert(await point.getAttribute('datetime') < latestDay && previousBands.length === 5 &&
    JSON.stringify(previousBands) !== JSON.stringify(latestBands) &&
    JSON.stringify(await bandLabels(mep).allTextContents()) === JSON.stringify(latestBands),
  'The keyboard cursor shows the moving thresholds of an earlier day while the axis keeps the latest values');
  await row('CCL AL30').locator('.ro-daily').click();
  await graph('CCL AL30').waitFor();
  await loading.waitFor({ state: 'hidden' });
  assert(await rowButton('CCL AL30').getAttribute('aria-pressed') === 'true' &&
    await rowButton('MEP AL30').getAttribute('aria-pressed') === 'false', 'Clicking a quote cell switches the chart and selected row');
  assert(await pressed(rangeButton('3 meses')) && await pressed(bandButton('Móviles')), 'Changing the row keeps the chosen period and band mode');
  assert(JSON.stringify((await requests()).map(call => call.id)) === JSON.stringify(['AL30-2','AL30D-2','AL30C-2']), 'The shared AL30 request is reused across rows');
  await rangeButton('6 meses').click();
  await loading.waitFor({ state: 'hidden' });
  const longer = await requests();
  assert(longer.length === 5 && longer[3].from < longer[0].from &&
    longer.every(call => call.to < Date.parse(today) / 1000), 'Changing the preset reads a larger period of closed sessions');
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
  await loading.waitFor({ state: 'hidden' });
  assert(await pressed(dates) && !await pressed(rangeButton('6 meses')) &&
    await dates.getAttribute('aria-expanded') === 'false' && end === today && (await requests()).length === 7,
  'Custom dates can end today and become active only when applied');
  await page.evaluate(() => window.ratiosFixture.failDailySeries('AL30-2', true));
  await rowButton('MEP AL30 vs DLR/SPOT').click();
  await loading.waitFor({ state: 'hidden' });
  // Use a range that has not already cached AL30 for another row.
  await rangeButton('1 mes').click();
  await panel.getByText(/AL30: .*HTTP 401/).waitFor();
  await page.evaluate(() => window.ratiosFixture.failDailySeries('AL30-2', false));
  await panel.getByRole('button', { name: 'Reintentar histórico' }).click();
  await loading.waitFor({ state: 'hidden' });
  assert(!await panel.getByText(/HTTP 401/).count() &&
    (await panel.locator('.ct-ratio-history-point').innerText()).includes('%'), 'Retry recovers the missing leg and applies the selected row’s percent format');
  await dates.click();
  await since.fill(start); await until.fill(end);
  await panel.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await loading.waitFor({ state: 'hidden' });
  await selectLatestClose(graph('MEP AL30 vs DLR/SPOT'), panel.locator('.ct-ratio-history-point'));
  await panel.getByText('A 3500 · BCRA', { exact: true }).waitFor();
  await bandButton('Estáticas').click();
  const beforeIdle = (await requests()).length;
  const fixedSummary = await panel.locator('.ct-ratio-history-summary').innerText();
  await page.evaluate(() => window.ratiosFixture.price('AL30-2', 71000));
  await row('MEP AL30 vs DLR/SPOT').getByText('71.000,00', { exact: true }).waitFor();
  await dates.focus();
  assert((await panel.locator('.ct-ratio-history-point').innerText()).includes('-9,697933% · En curso') &&
    (await requests()).length === beforeIdle &&
    await panel.locator('.ct-ratio-history-summary').innerText() === fixedSummary,
  'A live quote updates today’s ratio without refetching or changing close statistics');
  await rowButton('CCL AL30 vs DLR/SPOT').click();
  await graph('CCL AL30 vs DLR/SPOT').waitFor();
  await loading.waitFor({ state: 'hidden' });
  assert(Number.parseInt(await panel.locator('.ct-ratio-history-summary').innerText(), 10) > 5 &&
    await graph('CCL AL30 vs DLR/SPOT').locator('path[data-sigma]').count() === 4,
  'The Monitor draws CCL closes and bands with the same official series');
  await page.evaluate(() => window.ratiosFixture.makeDailySeriesSparse('ALUA-2'));
  await bandButton('Estáticas').click();
  await rowButton('ALUA/TXAR').click();
  await graph('ALUA/TXAR').waitFor();
  await loading.waitFor({ state: 'hidden' });
  const beforeOlder = (await requests()).length;
  await bandButton('Móviles').click();
  await panel.getByText('Bandas de los 20 cierres coincidentes previos.', { exact: true }).waitFor();
  const older = (await requests()).slice(beforeOlder);
  assert(older.length === 2 && older.every(call => call.to < Date.parse(start) / 1000 - 90 * 86400),
    'Sparse moving bands look farther back and use 20 prior coincident closes');
  await graph('ALUA/TXAR').press('ArrowLeft');
  let singleDay = await point.getAttribute('datetime');
  if (Date.parse(singleDay) === lastClose * 1000) {
    // Leave the Monitor's preloaded last-close window available for the pause/resume check.
    await graph('ALUA/TXAR').press('ArrowLeft');
    singleDay = await point.getAttribute('datetime');
  }
  await dates.click();
  await since.fill(singleDay); await until.fill(singleDay);
  await panel.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await graph('ALUA/TXAR').locator('path[data-sigma="2"]').waitFor({ state: 'attached' });
  const dayBands = await graph('ALUA/TXAR').locator('path[data-sigma]').evaluateAll(lines => lines.map(line => line.getTotalLength()));
  assert(dayBands.length === 4 && dayBands.every(length => length > 0), 'Moving bands remain visible in a one-close range');
  await page.evaluate(() => window.ratiosFixture.makeDailySeriesSparse('bm_MERV_PESOS_7D'));
  await holdDailySeries('bm_MERV_PESOS_');
  const beforeHidden = (await requests()).length;
  await rowButton('PESOS - 7D/PESOS - 1D').click();
  await page.waitForFunction(({ count, from, to, olderFrom, olderTo }) => window.ratiosFixture.dailySeriesCalls
    .filter(call => !(call.from === from && call.to === to || call.from === olderFrom && call.to === olderTo)).length >= count + 2,
  { count: beforeHidden, from: recentFrom, to: recentTo, olderFrom: lastClose - 365 * day, olderTo: recentFrom - 1 });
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
  await monitor.getByRole('button', { name: 'Agregar ratio', exact: true }).click();
  const pairDialog = monitor.getByRole('dialog', { name: 'Nuevo ratio', exact: true });
  async function selectInstrument(label, symbol, id) {
    const picker = pairDialog.getByRole('combobox', { name: label, exact: true });
    await picker.fill(symbol);
    await picker.locator('..').getByRole('option').filter({ has: page.getByText(symbol, { exact: true }) }).click();
    await picker.locator('..').locator(`small[title="${id}"]`).waitFor();
  }
  await selectInstrument('Instrumento A', 'AL30D', 'AL30D-2');
  await selectInstrument('Instrumento B', 'AL30', 'AL30-2');
  await pairDialog.getByLabel('Agregar referencia C').check();
  await selectInstrument('Referencia C · ej. DLR/SPOT', 'DLR/DIC26', 'rx_DDF_DLR_DIC26');
  await pairDialog.getByRole('button', { name: 'Agregar ratio', exact: true }).click();
  const future = 'AL30D/AL30 vs DLR/DIC26';
  await rowButton(future).click();
  await graph(future).waitFor();
  await graph(future).locator('.ct-ratio-history-in-progress').waitFor({ state: 'attached' });
  await loading.waitFor({ state: 'hidden' });
  await graph(future).press('ArrowLeft');
  const displayedDay = await point.getAttribute('datetime');
  const { expected, quotes } = await page.evaluate(async day => {
    const store = window.mainStore.seriesStore;
    const start = Date.parse(day) / 1000;
    const [pesos, dollars, reference] = await Promise.all(['AL30-2', 'AL30D-2', 'rx_DDF_DLR_DIC26'].map(async id =>
      (await store.getDailySeries(id, start, start + 86399)).series[0].close));
    const factor = window.mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_DIC26').refData.factor;
    const amount = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
    return { expected: ((pesos / dollars) / (reference * factor) - 1) * 100,
      quotes: [dollars, pesos, reference].map(value => amount.format(value)) };
  }, displayedDay);
  const text = (await panel.locator('.ct-ratio-history-point').innerText()).split(' · ').at(-1);
  const shown = Number(text.replaceAll('.', '').replace(',', '.').replace('%', ''));
  assert(Math.abs(shown - expected) <= .000001, 'The chart follows the Monitor B/A formula with the published reference factor of 1');
  assert(await tooltip.locator('time').getAttribute('datetime') === displayedDay &&
    JSON.stringify(await tooltipRows()) === JSON.stringify(['Ratio', text, 'A · AL30D', quotes[0], 'B · AL30', quotes[1], 'C · DLR/DIC26', quotes[2]]),
  'The keyboard tooltip shows all three historical quotes in the Monitor leg order');
  await dates.focus();
  assert(!await tooltip.count(), 'The keyboard tooltip closes when the chart loses focus');
  await dates.click();
  await since.fill(displayedDay); await until.fill(displayedDay);
  await panel.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await graph(future).waitFor();
  assert(await point.getAttribute('datetime') === displayedDay && !await graph(future).locator('.ct-ratio-history-in-progress').count(),
    'A past-only range omits the in-progress point');
  await dates.click();
  await since.fill(today); await until.fill(today);
  const beforeTodayOnly = (await requests()).length;
  await panel.getByRole('button', { name: 'Aplicar', exact: true }).click();
  await graph(future).waitFor();
  assert(await point.getAttribute('datetime') === today &&
    (await panel.locator('.ct-ratio-history-point').innerText()).includes('-13,939394% · En curso') &&
    (await requests()).length === beforeTodayOnly && !await loading.count() &&
    !await panel.getByRole('button', { name: 'Reintentar histórico' }).count() &&
    !await panel.getByText('Sin cierres coincidentes en el rango.').count(),
  'A today-only static range shows the live B/A ratio without fetching or reporting missing closes');
  assert(!await bandLabels(graph(future)).count(), 'The axis omits thresholds when there are no bands');
  await page.setViewportSize({ width: 420, height: 1000 });
  await hoverPoint(graph(future), true);
  assert(await tooltip.locator('time').getAttribute('datetime') === today && JSON.stringify(await tooltipRows()) ===
    JSON.stringify(['Ratio', '-13,939394%', 'A · AL30D', '50,00', 'B · AL30', '71.000,00', 'C · DLR/DIC26', '1.650,00']),
  'Hovering over the live point shows the three current quotes with their original leg labels');
  assert(await tooltip.evaluate(node => {
    const box = node.getBoundingClientRect(), plot = node.parentElement.getBoundingClientRect();
    return box.left >= plot.left && box.right <= plot.right && box.top >= plot.top &&
      box.bottom <= plot.bottom && node.scrollWidth <= node.clientWidth;
  }), 'The three-leg tooltip fits a narrow plot');
  await bandButton('Móviles').click();
  await graph(future).locator('path[data-sigma="2"]').waitFor({ state: 'attached' });
  assert(await point.getAttribute('datetime') === today &&
    /^Media -?[\d.]+(?:,\d{1,2})?% · σ [\d.]+(?:,\d{1,2})? p\.p\.$/.test(await summary.innerText()),
  'A today-only moving range derives its bands from previous closes and summarizes them with up to two decimals');
  assert(await bandLabels(graph(future)).evaluateAll(labels => {
    if (labels.length !== 5) return false;
    const svg = labels[0].ownerSVGElement, bounds = svg.getBoundingClientRect();
    const ticks = [...svg.querySelectorAll('text[dominant-baseline]')];
    return labels.every(label => {
      const rect = label.getBoundingClientRect();
      const line = svg.querySelector(label.dataset.bandLabel === '0' ? 'path.ct-ratio-history-mean'
        : 'path[data-sigma="' + label.dataset.bandLabel + '"]');
      return /^(?:Media|[+−][12]σ) -?[\d.]+(?:,\d{1,2})?%$/.test(label.textContent) &&
        getComputedStyle(label).fill === getComputedStyle(line).stroke &&
        rect.right <= bounds.right && rect.top >= bounds.top && rect.bottom <= bounds.bottom &&
        ticks.every(other => {
          const otherRect = other.getBoundingClientRect();
          return other === label || rect.bottom <= otherRect.top || rect.top >= otherRect.bottom;
        });
    });
  }), 'The mean and percentage thresholds use up to two decimals, fit a narrow chart and match their line colors');
  await hoverPoint(graph(future), true);
  assert(await tooltip.evaluate(node => {
    const box = node.getBoundingClientRect(), plot = node.parentElement.getBoundingClientRect();
    const grid = node.parentElement.querySelector('.ct-ratio-history-grid');
    const plotRight = grid.getPointAtLength(grid.getTotalLength()).matrixTransform(grid.getScreenCTM()).x;
    return box.left >= plot.left && box.right <= plotRight + 0.5 && box.bottom <= plot.bottom &&
      node.scrollWidth <= node.clientWidth && node.querySelectorAll('.ct-ratio-history-tooltip-bands dd').length === 5;
  }), 'The moving tooltip fits a narrow chart and leaves the entire right axis visible');
  assert(JSON.stringify(await inspectedBands()) === JSON.stringify(await bandLabels(graph(future)).allTextContents()),
    'The moving tooltip shows the same rounded percentages as the axis for the latest point');
  await showIndicator(true);
  await page.evaluate(value => window.ratiosFixture.price('AL30-2', value), (mean + 2.5 * sigma) * 50);
  await row('MEP AL30').getByRole('button', { name: 'Ver histórico de MEP AL30 · +2,50σ · ' + indicatorSummary, exact: true }).waitFor();
  const fixedDeviation = await monitorChip.getAttribute('title');
  await rangeButton('1 mes').click();
  await bandButton('Estáticas').click();
  await loading.waitFor({ state: 'hidden' });
  await monitorChip.scrollIntoViewIfNeeded();
  assert(fixedDeviation === '+2,50σ · ' + indicatorSummary && await monitorChip.getAttribute('title') === fixedDeviation &&
    await monitorChip.evaluate(chip => {
      const { left, right, width } = chip.getBoundingClientRect();
      return width > 0 && left >= 0 && right <= window.innerWidth;
    }), 'The chip stays in view on a narrow Monitor and keeps its fixed window when the chart changes');
  await monitorChip.press('Enter');
  await chipChart.waitFor();
  assert(await chipMonth.getAttribute('aria-pressed') === 'true' &&
    await panel.locator('header strong').evaluate(title => title === document.activeElement),
  'The focused chip opens its own range from the keyboard even when another history is already open');
  await chipDates.click();
  await panel.getByLabel('Desde').waitFor();
  await row('MEP AL30').getByText('MEP AL30', { exact: true }).click();
  await panel.getByLabel('Desde').waitFor({ state: 'detached' });
  await loading.waitFor({ state: 'hidden' });
  const reopenedBands = await bandLabels(chipChart).allTextContents();
  assert(await pressed(chipMonth) && await pressed(chipMode) &&
    JSON.stringify(reopenedBands) === JSON.stringify(expectedBands),
    'Clicking the row keeps the moving signal instead of restoring the previous static chart: ' + JSON.stringify(reopenedBands));
  await monitorChip.press('Enter');
  await chipChart.waitFor();
  await page.evaluate(() => window.ratiosFixture.connected(false));
  await chipChart.locator('.ct-ratio-history-in-progress').waitFor({ state: 'detached' });
  assert(await chipMonth.getAttribute('aria-pressed') === 'true' && (await summary.innerText()).startsWith(closeSummary),
    'Losing the live connection preserves the selected close range and removes the provisional quote');
  await page.evaluate(() => window.ratiosFixture.connected(true));
  await chipChart.locator('.ct-ratio-history-in-progress').waitFor({ state: 'attached' });
  assert(await chipMonth.getAttribute('aria-pressed') === 'true' && (await summary.innerText()).startsWith(closeSummary),
    'Reconnecting in the same account resumes the provisional quote in the same range');
  await page.evaluate(() => window.ratiosFixture.price('AL30-2', 95000));
  const spotLabel = 'MEP AL30 vs DLR/SPOT';
  await row(spotLabel).locator('.ro-deviation-chip').click();
  const spotGraph = graph(spotLabel);
  await loading.waitFor({ state: 'hidden' });
  const spotSignalLevels = await bandLabels(spotGraph).allTextContents();
  await selectLatestClose(spotGraph, panel.locator('.ct-ratio-history-point'));
  const chipDay = await panel.locator('.ct-ratio-history-point time').getAttribute('datetime');
  await panel.getByText('Actualizar A 3500', { exact: true }).click();
  await panel.getByLabel('JSON de A 3500', { exact: true }).fill(JSON.stringify({
    status: 200, results: [{ idVariable: 5, detalle: [{ fecha: chipDay, valor: 1651 }] }],
  }));
  await panel.getByRole('button', { name: 'Importar', exact: true }).click();
  await panel.getByText('1 referencia guardada.', { exact: true }).waitFor();
  await loading.waitFor({ state: 'hidden' });
  await selectLatestClose(spotGraph, panel.locator('.ct-ratio-history-point'));
  assert(await pressed(chipMonth) && !await pressed(dates) && await pressed(bandButton('Móviles')) &&
    spotSignalLevels.length === 5 && JSON.stringify(await bandLabels(spotGraph).allTextContents()) === JSON.stringify(spotSignalLevels) &&
    await tooltip.getByText('1.651,00', { exact: true }).isVisible(),
    'Importing A 3500 updates the historical close and preserves the moving signal and today’s levels');
  await page.evaluate(today => {
    const store = window.mainStore.seriesStore;
    window.mainStore.seriesStore = { ...store, async getDailySeries(id, from, to) {
      if (id !== 'BMA-2' && id !== 'GGAL-2') return store.getDailySeries(id, from, to);
      const series = [2, 1].map(daysAgo => ({
        date: new Date(Date.parse(today) - daysAgo * 86400000),
        close: id === 'BMA-2' && daysAgo === 1 ? 50.001 : 50,
      }));
      return { series: series.filter(({ date }) => date.getTime() / 1000 >= from && date.getTime() / 1000 <= to) };
    } };
  }, today);
  await rowButton('BMA/GGAL').click();
  await bandButton('Estáticas').click();
  const smallDeviation = summary.filter({ hasText: /σ <0,01 p\.p\.$/ });
  await smallDeviation.waitFor();
  assert(await graph('BMA/GGAL').locator('path[data-sigma]').count() === 4,
    'The summary identifies a positive deviation that rounds to zero while all four bands remain plotted');
  return { count: checks.length, checks };
};
