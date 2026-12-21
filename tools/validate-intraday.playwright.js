// Production bundle and readers, synthetic Matriz stores on loopback only.
async (page, screenshots) => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url()) || !await page.evaluate(() => !!window.ratiosFixture)) throw Error('The offline ratios fixture is required.');
  const origin = new URL(page.url()).origin;
  const errors = [], blocked = [], checks = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const requestOrigin = new URL(route.request().url()).origin;
    if (requestOrigin === origin) return route.continue();
    blocked.push(requestOrigin); return route.abort();
  });
  await page.routeWebSocket('**/*', socket => { blocked.push(new URL(socket.url()).origin); socket.close(); });
  await page.evaluate(() => {
    for (const key of ['ct-ratios-fixture-main', 'ct-ratios-fixture-alternate', 'ct-ratios-fixture-settings']) localStorage.removeItem(key);
    sessionStorage.removeItem('ct-reference-history-lag');
  });
  await page.reload();
  await page.evaluate(() => {
    window.dollarQuoteReads = 0;
    window.addEventListener('message', event => {
      if (event.origin === location.origin && event.data?.kind === 'request' && event.data?.method === 'ratioIntradayQuotes') window.dollarQuoteReads++;
    });
  });
  const assert = (value, label) => { if (!value) throw Error(label); checks.push(label); };
  const button = name => page.getByRole('button', { name, exact: true });
  const ranges = chart => chart.getByRole('group', { name: 'Rango de ruedas del gráfico' });
  const days = ['5D', '4D', '3D', '2D', 'Hoy'];
  const idle = () => page.waitForFunction(() => document.querySelector('.ct-ratios-add')?.disabled === false);
  const screenshot = (name, locator) => screenshots && locator.screenshot({ path: screenshots + '/' + name + '.png' });
  const valueIs = async (locator, value, label) => {
    await locator.filter({ hasText: value }).waitFor();
    assert((await locator.textContent()).trim() === value, label);
  };
  const changeSavedWidget = update => page.evaluate(update => {
    const dashboard = window.mainStore.dashboardStore.currentDashboard;
    const widget = dashboard.layout.find(item => item.component === 'ChuchoTrizIntradayDollarWidget');
    const config = widget.settings.chuchotrizIntradayDollar;
    widget.settings = { ...widget.settings, chuchotrizIntradayDollar: { ...config, ...update, revision: config.revision + 1 } };
    dashboard.onSave();
  }, update);

  const dollarButton = button('Grafico intradiario de ratio - ChuchoTriz');
  await dollarButton.waitFor();
  const [ratiosBounds, dollarBounds] = await Promise.all([button('Panel de ratios - ChuchoTriz').boundingBox(), dollarButton.boundingBox()]);
  assert(dollarBounds.y >= ratiosBounds.y + ratiosBounds.height && dollarBounds.width === ratiosBounds.width, 'Both choices get a full row in the native flex menu');
  await dollarButton.click();
  const widget = page.locator('.ct-intraday-widget');
  const configurePair = widget.getByRole('button', { name: 'Configurar instrumentos A y B', exact: true });
  const editPair = async (a, b) => {
    await idle(); await configurePair.click();
    const editor = widget.getByRole('form', { name: 'Instrumentos del dólar intradiario', exact: true });
    for (const [leg, selection] of [['A', a], ['B', b]]) {
      if (!selection) continue;
      const [ticker, id] = selection;
      const input = editor.getByRole('combobox', { name: 'Instrumento ' + leg, exact: true });
      await input.fill(ticker); await input.press('Tab');
      await input.locator('..').locator('small[title="' + id + '"]').waitFor();
    }
    await editor.getByRole('button', { name: 'Guardar', exact: true }).click();
    await editor.waitFor({ state: 'hidden' }); await idle();
  };
  const legendValue = widget.locator('.ct-intraday-legend strong');
  await widget.getByRole('img', { name: 'Gráfico intradiario de MEP AL30' }).waitFor();
  await valueIs(legendValue, '1.400,00', 'MEP AL30 24 h uses AL30 / AL30D');
  await page.addStyleTag({ content: 'body { min-height: 2600px; }' });
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForTimeout(150);
  const suspended = await page.evaluate(() => window.dollarQuoteReads);
  await page.waitForTimeout(2400);
  assert(suspended > 0 && suspended === await page.evaluate(() => window.dollarQuoteReads), 'Scrolling out of view pauses Dólar Intradiario quotes');
  await page.evaluate(() => { window.ratiosFixture.price('AL30-2', 71000); window.scrollTo(0, 0); });
  await valueIs(legendValue, '1.420,00', 'Dólar Intradiario refreshes on returning to the viewport');
  await page.evaluate(() => window.ratiosFixture.price('AL30-2', 70000));
  await valueIs(legendValue, '1.400,00', 'The visible dollar widget keeps updating');
  await page.addInitScript(() => {
    if (!sessionStorage.getItem('ct-delay-dollar-legs')) return;
    sessionStorage.removeItem('ct-delay-dollar-legs');
    Object.defineProperty(window, 'mainStore', { configurable: true, set(store) {
      delete window.mainStore;
      window.mainStore = store;
      const catalogue = store.securityStore.securities;
      store.securityStore.securities = [];
      window.restoreDollarLegs = () => { store.securityStore.securities = catalogue; };
    } });
  });
  await page.evaluate(() => sessionStorage.setItem('ct-delay-dollar-legs', '1'));
  await page.reload();
  await widget.getByText('Elegí los instrumentos A y B para mostrar el intradiario.').waitFor();
  await page.evaluate(() => window.restoreDollarLegs());
  await valueIs(legendValue, '1.400,00', 'Saved legacy dollar legs resolve when the catalogue fills without a DOM mutation');
  await screenshot('widget', widget);
  await editPair(undefined, ['AL30C', 'AL30C-2']);
  await widget.getByRole('img', { name: 'Gráfico intradiario de CCL AL30' }).waitFor();
  await valueIs(legendValue, '1.372,55', 'CCL AL30 24 h uses AL30 / AL30C');
  await page.evaluate(() => window.ratiosFixture.price('AL30-2', 72420));
  await valueIs(legendValue, '1.420,00', 'Live price updates the ratio');
  await editPair(['BMA', 'BMA-2'], ['GGAL', 'GGAL-2']);
  await widget.getByRole('img', { name: 'Gráfico intradiario de BMA/GGAL' }).waitFor();
  await valueIs(legendValue, '1,090909', 'Both instruments can be chosen independently from the catalogue');
  await page.reload();
  await widget.getByRole('img', { name: 'Gráfico intradiario de BMA/GGAL' }).waitFor();
  assert((await configurePair.textContent()).trim() === 'BMA / GGAL', 'The custom pair persists across reloads');
  await idle(); await configurePair.click();
  const stalePair = widget.getByRole('form', { name: 'Instrumentos del dólar intradiario', exact: true });
  await changeSavedWidget({ b: { id: 'ALUA-2', symbol: 'ALUA', market: 'bm', currency: 'ARS', settlement: '2' } });
  await configurePair.filter({ hasText: 'BMA / ALUA' }).waitFor();
  assert(await stalePair.getByRole('combobox', { name: 'Instrumento B', exact: true }).inputValue() === 'GGAL',
    'A previously opened edit still has its original draft');
  await stalePair.getByRole('button', { name: 'Guardar', exact: true }).click();
  await widget.getByRole('alert').filter({ hasText: /El widget cambió mientras lo editabas/ }).waitFor();
  assert((await configurePair.textContent()).includes('BMA / ALUA'), 'A stale pair edit leaves a newer dashboard change intact');
  await stalePair.getByRole('button', { name: 'Cancelar', exact: true }).click();

  await idle(); await button('Panel de ratios - ChuchoTriz').click(); await idle();
  const simpleRatioButton = button('Ver intradiario de BMA/GGAL');
  const simpleRatioRow = page.locator('.ct-ratios-widget tr').filter({ has: simpleRatioButton });
  const savedRatio = '9,09%';
  await valueIs(simpleRatioRow.locator('.ct-ratios-value'), savedRatio, 'The default BMA/GGAL row uses percentage format');
  const referenceRatioRow = page.locator('.ct-ratios-widget tr').filter({ has: button('Comparar MEP AL30 con DLR/SPOT') });
  const actionPositions = row => row.locator('.ct-ratios-actions').evaluate(cell =>
    [...cell.querySelectorAll(':scope > a, :scope > button, .ct-intraday-chart-button > svg')]
      .map(action => action.getBoundingClientRect().left));
  const [simpleActions, referenceActions] = await Promise.all([actionPositions(simpleRatioRow), actionPositions(referenceRatioRow)]);
  // Six controls, including daily history, plus the icon inside the intraday control.
  assert(simpleActions.length === 7 && referenceActions.length === 7 &&
    simpleActions.every((left, index) => Math.abs(left - referenceActions[index]) < 0.5),
    'Widget actions and chart icons share columns across A/B and Referencia C rows' +
    ` (${simpleActions.join(', ')} / ${referenceActions.join(', ')})`);

  await simpleRatioButton.press('Enter');
  const simpleRatioDialog = page.getByRole('dialog', { name: 'BMA/GGAL', exact: true });
  const simpleRatioPlot = simpleRatioDialog.getByRole('img', { name: 'Gráfico intradiario de BMA/GGAL' });
  await simpleRatioPlot.waitFor();
  const simpleRanges = ranges(simpleRatioDialog);
  await simpleRatioDialog.locator('.ct-intraday-body[aria-busy="false"]').waitFor();
  assert(JSON.stringify(await simpleRanges.getByRole('button').allTextContents()) === JSON.stringify(days) &&
    await simpleRanges.locator('button:disabled').count() === 4 &&
    await simpleRanges.getByRole('button', { name: 'Hoy', exact: true, pressed: true }).isEnabled(),
  'The A/B popup starts on Hoy and disables ranges without enough sessions');
  await valueIs(simpleRatioDialog.locator('.ct-intraday-line-ratio strong'), savedRatio, 'The A/B modal opens its own series in the saved row format');
  assert(await simpleRatioDialog.locator('svg g .ct-intraday-line').count() === 1 &&
    !await simpleRatioDialog.getByRole('group', { name: 'Vista intradiaria' }).count(), 'The A/B modal shows the ratio series alone');
  const axisLabels = await simpleRatioPlot.locator('.ct-intraday-axis-right').allTextContents();
  assert(axisLabels.length > 0 && axisLabels.every(label => label.endsWith('%')), 'The A/B chart axis uses the saved percentage units');
  await simpleRatioPlot.press('ArrowRight');
  await simpleRatioDialog.locator('.ct-intraday-tooltip').getByText(`BMA/GGAL ${savedRatio}`, { exact: true }).waitFor();
  const visibleFocus = locator => locator.evaluate(element => {
    const style = getComputedStyle(element);
    return element.matches(':focus-visible') && style.outlineStyle === 'solid' &&
      parseFloat(style.outlineWidth) >= 1 && style.outlineColor === style.color;
  });
  assert(await visibleFocus(simpleRatioPlot), 'The chart uses the theme foreground for visible keyboard focus');
  await screenshot('simple-ratio', simpleRatioDialog);
  await simpleRatioPlot.click();
  await simpleRatioDialog.getByRole('button', { name: 'Cerrar gráfico intradiario' }).press('Enter');
  await simpleRatioDialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Ver intradiario de BMA/GGAL');
  assert(await visibleFocus(simpleRatioButton), 'The A/B shortcut restores visible keyboard focus with the theme foreground');
  assert(!await page.locator('.ct-ratio-history').count(), 'The modal returns focus without selecting daily history in the widget');

  const sparseDate = await page.evaluate(() => {
    const { securityStore, seriesStore } = window.mainStore;
    // This pair has not opened an intraday chart, so neither leg has cached bars.
    const legs = securityStore.securities.filter(({ id }) => ['bm_MERV_PESOS_7D', 'bm_MERV_PESOS_1D'].includes(id));
    const at = new Date(window.ratiosFixture.sessionStart - 12 * 3600000);
    const original = seriesStore.getIntradaySeries;
    const timestamps = legs.map(leg => leg.md.lstdStr);
    for (const leg of legs) leg.md.lstdStr = at.toISOString();
    seriesStore.getIntradaySeries = function(id, ...args) {
      const leg = legs.find(leg => leg.id === id);
      return leg ? Promise.resolve({ series: [{ date: at, close: leg.md.lst }] }) : original.call(this, id, ...args);
    };
    window.restoreSparseRatio = () => {
      seriesStore.getIntradaySeries = original;
      legs.forEach((leg, index) => { leg.md.lstdStr = timestamps[index]; });
    };
    return new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit' }).format(at);
  });
  await button('Ver intradiario de PESOS - 7D/PESOS - 1D').click();
  const sparseDialog = page.getByRole('dialog', { name: 'PESOS - 7D/PESOS - 1D', exact: true });
  const sparseRanges = ranges(sparseDialog);
  await sparseDialog.getByText('Sin cotizaciones coincidentes para esta rueda.', { exact: true }).waitFor();
  const sparseTwoDays = sparseRanges.getByRole('button', { name: '2D', exact: true });
  assert(await sparseTwoDays.isEnabled() && await sparseRanges.locator('button:disabled').count() === 3,
    'An empty Hoy still lets the popup open its only historical session');
  await sparseTwoDays.click();
  await sparseDialog.getByRole('img').waitFor();
  assert(await sparseRanges.locator('.ct-intraday-range').textContent() === sparseDate,
    'The only historical session is plotted and labeled with one date');
  await sparseDialog.getByRole('button', { name: 'Cerrar gráfico intradiario' }).click();
  await page.evaluate(() => window.restoreSparseRatio());

  await button('Editar MEP AL30 vs DLR/SPOT').click();
  const editor = page.locator('.ct-ratios-editor');
  const reference = editor.getByRole('combobox', { name: 'Referencia C · ej. Dólar oficial' });
  await reference.fill('D30N6'); await reference.press('Tab');
  await editor.locator('small[title="D30N6-2"]').waitFor();
  assert(await editor.getByRole('checkbox', { name: /dividir/i }).count() === 0, 'Ratios uses the instrument factor without a divisor control');
  await editor.getByRole('button', { name: 'Guardar', exact: true }).click(); await idle();
  await page.evaluate(() => window.ratiosFixture.failSeries('D30N6-2', true));
  await button('Comparar MEP AL30 con D30N6').click();
  const dialog = page.getByRole('dialog', { name: 'MEP AL30 vs D30N6' });
  await dialog.getByRole('img', { name: 'Gráfico intradiario de MEP AL30 y D30N6' }).waitFor();
  await valueIs(dialog.locator('.ct-intraday-line-reference strong'), '1.250,00', 'Comparison applies the published C factor');
  assert(await dialog.locator('svg g .ct-intraday-line').count() === 2, 'Comparison draws two distinct series');
  const historyError = dialog.getByText('D30N6 · Histórico no disponible (HTTP 401)');
  await historyError.waitFor();
  await page.evaluate(() => window.ratiosFixture.failSeries('D30N6-2', false));
  await dialog.getByRole('button', { name: 'Reintentar histórico' }).click();
  await historyError.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.ratiosFixture.seriesCounts['D30N6-2'] === 2);
  checks.push('Live quotes remain visible during a series 401 and historical retry recovers');
  await screenshot('comparison', dialog);
  await dialog.getByRole('button', { name: 'Brecha %' }).click();
  await dialog.locator('.ct-intraday-axis-left').first().waitFor();
  assert(/12,00\s*%/.test(await dialog.locator('.ct-intraday-legend strong').textContent()), 'Spread is (1400 / 1250 - 1) × 100');
  assert(!await dialog.locator('.ct-intraday-zero').count(), 'A positive-only spread is not forced to include zero');
  await screenshot('spread', dialog);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === 'Comparar MEP AL30 con D30N6');
  checks.push('Escape closes the dialog and returns focus to the row');

  await page.evaluate(() => window.ratiosFixture.useEarlierReference());
  await editPair(['AL30', 'AL30-2'], ['AL30D', 'AL30D-2']);
  await widget.getByRole('button', { name: 'Configurar Referencia C' }).click();
  const widgetEditor = widget.getByRole('form', { name: 'Referencia del dólar intradiario' });
  const widgetReference = widgetEditor.getByRole('combobox', { name: 'Referencia C', exact: true });
  await widgetReference.fill('D30N6'); await widgetReference.press('Tab');
  await widgetEditor.locator('small[title="D30N6-2"]').waitFor();
  assert(await widgetEditor.getByRole('checkbox', { name: /dividir/i }).count() === 0, 'Dollar widget uses the instrument factor without a divisor control');
  await widgetEditor.getByRole('button', { name: 'Guardar', exact: true }).click(); await idle();
  const daySelector = ranges(widget);
  await daySelector.waitFor();
  const dayButton = name => daySelector.getByRole('button', { name, exact: true });
  const selectedDay = () => daySelector.getByRole('button', { pressed: true }).textContent();
  assert(JSON.stringify(await daySelector.getByRole('button').allTextContents()) === JSON.stringify(days),
    'Five range buttons appear in order from 5D to Hoy');
  const spreadValue = widget.locator('.ct-intraday-legend .ct-intraday-line-spread strong');
  await daySelector.locator('button:not(:disabled)').nth(4).waitFor();
  assert(await selectedDay() === 'Hoy', 'The widget opens on today even when only earlier sessions have a spread');
  await valueIs(spreadValue, '—', 'The default view does not borrow the previous session spread');
  const spreadOnly = widget.getByRole('button', { name: 'Sólo brecha', exact: true });
  await spreadOnly.click();
  await widget.getByText('Sin cotizaciones coincidentes con D30N6 para calcular la brecha en esta rueda.', { exact: true }).waitFor();
  checks.push('Sólo brecha distinguishes missing reference quotes when a session has A/B data');
  await screenshot('widget-without-reference-quotes', widget);
  await spreadOnly.click();
  const historyReads = () => page.evaluate(() => JSON.stringify(window.ratiosFixture.seriesCounts));
  const beforeSelection = await historyReads(), dates = [];
  const latestRatio = await widget.locator('.ct-intraday-legend .ct-intraday-line-ratio strong').textContent();
  const ratioLine = widget.locator('svg .ct-intraday-line-ratio path');
  const expectedDates = await page.evaluate(() => {
    const date = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit' });
    const today = date.format(Date.now());
    return [10, 4, 3, 1].map(daysAgo => `${date.format(Date.now() - daysAgo * 86400000)}–${today}`);
  });
  for (const [index, day] of days.slice(0, -1).entries()) {
    const control = dayButton(day);
    await control.press('Space');
    if (await selectedDay() !== day) throw Error(`The keyboard did not select ${day}`);
    const date = await control.getAttribute('title');
    const dateLabel = daySelector.locator('.ct-intraday-range');
    assert(await dateLabel.isVisible() && await dateLabel.textContent() === date, `${day} shows its start and end dates`);
    assert((await ratioLine.getAttribute('d')).match(/M/g)?.length === 5 - index, `${day} draws all its sessions as separate segments`);
    assert(await widget.locator('.ct-intraday-legend .ct-intraday-line-ratio strong').textContent() === latestRatio,
      `${day} includes the latest ratio from today`);
    dates.push(date);
    if (day === '5D') {
      const closedGap = await ratioLine.evaluate(line => {
        const points = [...line.getAttribute('d').matchAll(/([ML])([\d.]+),/g)];
        const step = Number(points[1][2]) - Number(points[0][2]);
        return points.every(([_, op, x], index) => index === 0 || op !== 'M' || Math.abs(Number(x) - Number(points[index - 1][2]) - step) < .01);
      });
      assert(closedGap, 'The axis skips the time between trading sessions');
      const x = await ratioLine.evaluate(line => Number(line.getAttribute('d').match(/^M([\d.]+),/)[1]));
      const plot = widget.getByRole('img');
      await plot.hover({ position: { x: x + 1, y: 15 } });
      assert((await widget.locator('.ct-intraday-tooltip strong').textContent()).startsWith(date.split('–')[0] + ' · '),
        'The pointer identifies the first session on the compressed timeline');
      await screenshot('widget-five-sessions', widget);
    }
  }
  assert(JSON.stringify(dates) === JSON.stringify(expectedDates),
    'Cumulative ranges skip reference-only sessions and can reach past one calendar week');
  assert(await dayButton('2D').evaluate(element => element.matches(':focus-visible') && getComputedStyle(element).outlineStyle === 'solid'),
    'Session buttons show keyboard focus');
  assert(await dayButton('2D').evaluate(element => getComputedStyle(element).textDecorationLine.includes('underline')) &&
    await dayButton('Hoy').evaluate(element => !getComputedStyle(element).textDecorationLine.includes('underline')),
    'The active session is underlined independently of its background color');
  assert(await historyReads() === beforeSelection, 'Changing the session reuses the loaded history');
  const rangePlot = widget.getByRole('img');
  await rangePlot.press('ArrowLeft');
  assert(/^\d{1,2}\/\d{1,2} · \d{2}:\d{2}$/.test(await widget.locator('.ct-intraday-tooltip strong').textContent()),
    'Keyboard inspection identifies the date and intraday time');
  await dayButton('2D').focus();
  assert((await widget.locator('.ct-intraday-axis-left').first().textContent()).includes('%'), 'The widget uses a separate percentage axis for the spread');
  assert(!(await widget.locator('.ct-intraday-axis-right').first().textContent()).includes('%'), 'The dollar remains on the right numeric axis');
  const spreadContrast = await widget.evaluate(element => {
    const luminance = color => color.match(/\d+/g).slice(0, 3).map(value => Number(value) / 255)
      .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
      .reduce((total, value, index) => total + [.2126, .7152, .0722][index] * value, 0);
    const axis = element.querySelector('.ct-intraday-axis-left');
    const text = luminance(getComputedStyle(axis).fill);
    const background = luminance(getComputedStyle(element).backgroundColor);
    return (Math.max(text, background) + .05) / (Math.min(text, background) + .05);
  });
  assert(spreadContrast >= 4.5, `The spread axis stays legible in this theme (${spreadContrast.toFixed(2)}:1)`);
  assert(/12,00\s*%/.test(await spreadValue.textContent()), 'The in-widget spread uses the stored instrument’s price factor');
  await screenshot('widget-with-reference', widget);
  const chosenDay = await selectedDay();
  const bothTicks = await widget.locator('.ct-intraday-axis-left').allTextContents();
  const timeTicks = widget.locator('.ct-intraday-axis-time');
  const rangeDates = await timeTicks.allTextContents();
  const plotCoverage = () => widget.locator('svg[role="img"]').evaluate(svg =>
    svg.querySelector('.ct-intraday-grid').getBBox().width / svg.viewBox.baseVal.width);
  assert(await plotCoverage() > 0.75, 'Both axes leave most of the widget width for the data');
  await spreadOnly.click();
  assert(await spreadOnly.getAttribute('aria-pressed') === 'true' &&
    !await widget.locator('.ct-intraday-axis-right, svg .ct-intraday-line-ratio, .ct-intraday-legend .ct-intraday-line-ratio').count(),
  'Sólo brecha hides the dollar line, legend and right axis');
  assert(await selectedDay() === chosenDay && JSON.stringify(await widget.locator('.ct-intraday-axis-left').allTextContents()) === JSON.stringify(bothTicks),
    'Sólo brecha keeps the selected session and spread scale');
  assert(rangeDates.length === 2 && JSON.stringify(await timeTicks.allTextContents()) === JSON.stringify(rangeDates),
    'Sólo brecha keeps the same date axis when the latest session has no reference quotes');
  const controls = await widget.locator('.ct-intraday-controls').boundingBox();
  assert(controls.height <= 32, 'Controls fit on one compact row at the default width');
  assert(await plotCoverage() > 0.85, 'Sólo brecha reclaims the right axis margin');
  await screenshot('widget-spread-only', widget);
  await spreadOnly.click();
  assert(await widget.locator('svg .ct-intraday-line-ratio').count() === 1, 'Toggling again restores the dollar line');
  const resize = widget.getByRole('button', { name: 'Redimensionar Dólar intradiario', exact: true });
  const plot = widget.getByRole('img');
  const plotSize = () => plot.evaluate(svg => [svg.viewBox.baseVal.width, svg.viewBox.baseVal.height]);
  const waitForSize = (width, height) => page.waitForFunction(([width, height]) => {
    const box = document.querySelector('.ct-intraday-widget')?.getBoundingClientRect();
    return box?.width === width && box?.height === height;
  }, [width, height]);
  const dragTo = async (width, height, expectedWidth = width) => {
    await idle();
    await resize.scrollIntoViewIfNeeded();
    const [handle, box] = await Promise.all([resize.boundingBox(), widget.boundingBox()]);
    const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + width - box.width, y + height - box.height, { steps: 4 });
    await waitForSize(expectedWidth, height);
  };
  const originalPlot = await plotSize();
  const [neighborBox, originalBox] = await Promise.all([page.locator('.ct-ratios-widget').boundingBox(), widget.boundingBox()]);
  const availableWidth = Math.floor(neighborBox.x - originalBox.x);
  await dragTo(availableWidth + 100, 400, availableWidth);
  await page.waitForFunction(([width, height]) => {
    const svg = document.querySelector('.ct-intraday-widget svg[role="img"]');
    return svg?.viewBox.baseVal.width > width && svg.viewBox.baseVal.height > height;
  }, originalPlot);
  await page.mouse.up();
  await idle();
  await waitForSize(availableWidth, 400);
  const enlargedWidget = await widget.boundingBox();
  assert(enlargedWidget.x + enlargedWidget.width <= neighborBox.x, 'The saved size stops at the neighboring widget');
  const largePlot = await plotSize();
  assert(largePlot[0] > originalPlot[0] && largePlot[1] > originalPlot[1], 'The plot grows during a drag');
  await dragTo(360, 180);
  await page.mouse.up();
  await idle();
  await waitForSize(360, 180);
  const smallPlot = await plotSize();
  const compactOverflow = () => widget.evaluate(element => {
    const body = element.querySelector('.ct-intraday-body');
    const plot = body.querySelector('.ct-intraday-plot');
    const days = body.querySelector('.ct-intraday-days').getBoundingClientRect();
    const bounds = body.getBoundingClientRect(), chart = plot.getBoundingClientRect();
    return Math.max(body.scrollHeight - body.clientHeight, chart.bottom - bounds.bottom,
      bounds.left - days.left, days.right - bounds.right, days.bottom - chart.top);
  });
  assert(smallPlot[0] < originalPlot[0] && smallPlot[1] < originalPlot[1] && await compactOverflow() <= 1,
    'The plot and five session buttons fit inside the minimum widget size');
  await dayButton('5D').click();
  await widget.locator('.ct-intraday-axis-time').first().waitFor();
  assert(await timeTicks.evaluateAll(labels => labels.length > 2 && labels.every((label, i) => {
    const box = label.getBoundingClientRect(), plot = label.closest('svg').getBoundingClientRect();
    return box.left >= plot.left && box.right <= plot.right && (!i || box.left >= labels[i - 1].getBoundingClientRect().right);
  })) && await compactOverflow() <= 1, 'The 5D date labels fit without overlap at the minimum widget size');
  await dayButton(chosenDay).click();
  await screenshot('widget-minimum', widget);
  const storedInstruments = await page.evaluate(() => {
    const dashboard = window.mainStore.dashboardStore.currentDashboard;
    const { a, b, c } = dashboard.layout.find(item => item.component === 'ChuchoTrizIntradayDollarWidget').settings.chuchotrizIntradayDollar;
    return { a, b, c };
  });
  const seriesLegend = widget.locator('.ct-intraday-legend');
  const longInstruments = Object.fromEntries(Object.entries(storedInstruments).map(([leg, instrument]) => [leg, {
    ...instrument, symbol: `INSTRUMENTO-${leg.toUpperCase()}-CON-NOMBRE-EXTENDIDO`,
  }]));
  await seriesLegend.evaluate(legend => { legend.style.fontSize = '12px'; });
  await changeSavedWidget(longInstruments);
  await seriesLegend.getByText('Brecha vs ' + longInstruments.c.symbol, { exact: true }).waitFor();
  const overflow = await compactOverflow();
  assert(overflow <= 1 && await selectedDay() === '2D', `Long instrument names and 12px legend text fit at 360 × 180 (overflow ${overflow}px)`);
  await screenshot('widget-minimum-long-labels', widget);
  await changeSavedWidget(storedInstruments);
  await seriesLegend.evaluate(legend => { legend.style.removeProperty('font-size'); });
  await seriesLegend.getByText('Brecha vs D30N6', { exact: true }).waitFor();
  const aboveResizeHandle = locator => locator.evaluate(control => {
    const widget = control.closest('.ct-intraday-widget');
    const bottom = widget.querySelector('.ct-ratios-resize').getBoundingClientRect().top;
    return control.getBoundingClientRect().bottom <= bottom;
  });
  await configurePair.click();
  assert(await aboveResizeHandle(widget.getByRole('button', { name: 'Guardar', exact: true })), 'The compact A/B editor fits above the handle');
  await widget.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await widget.getByRole('button', { name: 'Configurar Referencia C' }).click();
  assert(await aboveResizeHandle(widgetEditor.getByRole('button', { name: 'Guardar', exact: true })), 'The compact C editor fits above the handle');
  await widgetEditor.getByRole('button', { name: 'Cancelar', exact: true }).click();
  await resize.focus();
  await page.keyboard.press('ArrowUp');
  await waitForSize(360, 180);
  assert(await resize.getAttribute('aria-disabled') === 'false', 'An arrow at the minimum does not start a save');
  await page.keyboard.press('ArrowRight');
  await idle();
  await waitForSize(380, 180);
  assert(await resize.evaluate(button => document.activeElement === button && button.matches(':focus-visible')), 'The resize handle keeps visible keyboard focus after saving');
  await page.keyboard.press('ArrowDown');
  await idle();
  await waitForSize(380, 200);
  assert(await selectedDay() === chosenDay, 'Keyboard resizing keeps the selected session');
  await dayButton('Hoy').click();
  await valueIs(spreadValue, '—', 'The current session does not use an older reference close');
  await dayButton('4D').click();
  await spreadOnly.click();
  await idle();
  await dollarButton.click();
  const firstChart = widget.nth(0), secondChart = widget.nth(1);
  const secondFiveDays = ranges(secondChart).getByRole('button', { name: '5D', exact: true });
  await secondFiveDays.click();
  assert(await ranges(firstChart).getByRole('button', { pressed: true }).textContent() === '4D',
    'Changing a second chart to 5D leaves the first chart on 4D');
  const assertStoredViews = async detail => {
    await ranges(firstChart).getByRole('button', { name: '4D', exact: true, pressed: true }).waitFor();
    await ranges(secondChart).getByRole('button', { name: '5D', exact: true, pressed: true }).waitFor();
    assert(await firstChart.getByRole('button', { name: 'Sólo brecha', pressed: true }).isVisible(), detail);
  };
  await page.evaluate(() => window.ratiosFixture.switchDashboard());
  await firstChart.waitFor({ state: 'detached' });
  await page.evaluate(() => window.ratiosFixture.switchDashboard());
  await assertStoredViews('Both chart ranges and the spread mode survive changing dashboards');
  await page.reload();
  await assertStoredViews('Both chart ranges and the spread mode survive a full reload');
  await idle();
  await secondChart.getByRole('button', { name: 'Cerrar widget de dólar intradiario' }).click();
  await secondChart.waitFor({ state: 'detached' });
  await widget.getByRole('button', { name: 'Configurar Referencia C' }).filter({ hasText: 'C · D30N6' }).waitFor();
  await waitForSize(380, 200);
  checks.push('The exact widget size survives a reload');
  await spreadOnly.click();
  await page.evaluate(() => sessionStorage.setItem('ct-ratios-fail-widget-storage', 'write'));
  await dayButton('3D').click();
  const saveAlert = widget.getByRole('alert').filter({ hasText: 'No se pudo guardar la configuración local.' });
  await saveAlert.waitFor();
  assert(await selectedDay() === '3D', 'A local write failure shows a warning while keeping the requested range');
  await dayButton('3D').click();
  await saveAlert.waitFor({ state: 'detached' });
  await page.evaluate(() => sessionStorage.setItem('ct-ratios-fail-widget-storage', 'read'));
  await page.reload();
  await widget.getByRole('alert').filter({ hasText: 'No se pudo recuperar la configuración local.' }).waitFor();
  assert(await selectedDay() === 'Hoy', 'A failed read shows the warning and today as the fallback range');
  await page.reload();
  await daySelector.getByRole('button', { name: '3D', pressed: true }).waitFor();
  checks.push('A new load restores the successfully retried range');
  await dayButton('2D').click();
  await widget.locator('.ct-intraday-axis-left').first().waitFor();
  checks.push('The widget reference and its converted spread survive reload');
  await idle();
  const configureC = widget.getByRole('button', { name: 'Configurar Referencia C', exact: true });
  await configureC.click();
  await changeSavedWidget({});
  await configureC.filter({ hasText: /^C · D30N6$/ }).waitFor();
  await widgetEditor.getByRole('button', { name: 'Quitar C', exact: true }).click();
  await widget.getByRole('alert').filter({ hasText: /El widget cambió mientras lo editabas/ }).waitFor();
  assert((await configureC.textContent()).trim() === 'C · D30N6', 'A stale reference removal leaves a newer dashboard change intact');
  await widgetEditor.getByRole('button', { name: 'Cancelar', exact: true }).click();

  await page.evaluate(() => {
    const nav = document.querySelector('.DirectAccessBar');
    Object.assign(nav.style, { position: 'fixed', left: '0', top: '0', width: '40px', height: '40px' });
  });
  await page.getByRole('link', { name: 'Configuración (ChuchoTriz)', exact: true }).click();
  await button('Ratios').click();
  const monitorTable = page.locator('.ro-monitor-table');
  const monitorRatio = monitorTable.getByRole('button', { name: 'Ver intradiario de BMA/GGAL', exact: true });
  const monitorReference = monitorTable.getByRole('button', { name: 'Comparar MEP AL30 con DLR/SPOT', exact: true });
  assert((await monitorRatio.textContent()).trim() === '5m' && (await monitorReference.textContent()).trim() === 'C',
    'Monitor labels the intraday buttons by the chart available on each row');
  await monitorRatio.press('Enter');
  const monitorRatioDialog = page.getByRole('dialog', { name: 'BMA/GGAL', exact: true });
  const monitorRatioPlot = monitorRatioDialog.getByRole('img', { name: 'Gráfico intradiario de BMA/GGAL' });
  await monitorRatioPlot.waitFor();
  await valueIs(monitorRatioDialog.locator('.ct-intraday-line-ratio strong'), savedRatio, 'Monitor A/B uses the same percentage format as the row');
  assert(!await monitorRatioDialog.getByRole('group', { name: 'Vista intradiaria' }).count(), 'Monitor A/B shows the ratio without reference controls');
  const monitorRanges = ranges(monitorRatioDialog);
  const monitorFiveDays = monitorRanges.getByRole('button', { name: '5D', exact: true });
  await monitorRatioDialog.locator('.ct-intraday-body[aria-busy="false"]').waitFor();
  const monitorReads = await historyReads();
  await monitorFiveDays.press('Space');
  assert(await monitorFiveDays.getAttribute('aria-pressed') === 'true' &&
    (await monitorRatioPlot.locator('.ct-intraday-line-ratio path').getAttribute('d')).match(/M/g)?.length === 5 &&
    await monitorRanges.locator('.ct-intraday-range').textContent() === expectedDates[0],
  'The Monitor A/B popup displays five separate sessions, including the oldest available date');
  assert(await monitorFiveDays.evaluate(element => {
    const style = getComputedStyle(element);
    return element.matches(':focus-visible') && style.outlineStyle === 'solid' &&
      style.outlineColor === getComputedStyle(element.closest('.ct-intraday-body')).color &&
      style.textDecorationLine.includes('underline');
  }), 'The selected range shows underline and visible keyboard focus in the dialog theme');
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 640 });
  assert(await monitorRanges.evaluate(element => {
    const dialog = element.closest('dialog');
    const bounds = dialog.getBoundingClientRect();
    return dialog.scrollWidth <= dialog.clientWidth && [...element.children].every(child => {
      const item = child.getBoundingClientRect();
      return item.left >= bounds.left && item.right <= bounds.right && item.bottom <= bounds.bottom;
    });
  }), 'The popup date label and five buttons fit at a 360 px viewport');
  await screenshot('popup-five-sessions', monitorRatioDialog);
  if (viewport) await page.setViewportSize(viewport);
  await monitorRanges.getByRole('button', { name: 'Hoy', exact: true }).click();
  assert((await monitorRatioPlot.locator('.ct-intraday-axis-time').allTextContents()).every(label => /^\d{2}:\d{2}$/.test(label)) &&
    await historyReads() === monitorReads, 'Returning to Hoy restores intraday times and reuses the loaded history');
  await page.keyboard.press('Escape');
  await monitorRatioDialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.matches('.ro-monitor-table button[aria-label="Ver intradiario de BMA/GGAL"]'));
  assert(!await page.locator('.ct-ratio-history').count(), 'Opening the Monitor popup leaves the daily history closed');
  checks.push('Monitor opens an A/B popup with the 5m button and returns focus when closed');
  await monitorReference.click();
  const monitorReferenceDialog = page.getByRole('dialog', { name: 'MEP AL30 vs DLR/SPOT' });
  await monitorReferenceDialog.getByRole('img').waitFor();
  const comparisonFiveDays = ranges(monitorReferenceDialog).getByRole('button', { name: '5D', exact: true });
  await comparisonFiveDays.click();
  await monitorReferenceDialog.getByRole('button', { name: 'Brecha %', exact: true }).click();
  await monitorReferenceDialog.getByRole('img', { name: 'Brecha intradiaria de MEP AL30 contra DLR/SPOT', exact: true }).waitFor();
  assert(await comparisonFiveDays.getAttribute('aria-pressed') === 'true' &&
    await ranges(monitorReferenceDialog).locator('.ct-intraday-range').textContent() === expectedDates[0],
  'The reference popup keeps its five-session range when switching to Brecha %');
  await page.keyboard.press('Escape');
  checks.push('Monitor opens the chart for its own row reference');

  await page.locator('.ro-monitor-toolbar').getByRole('button', { name: 'Agregar ratio', exact: true }).click();
  const pairDialog = page.getByRole('dialog', { name: 'Nuevo ratio', exact: true });
  const addReference = pairDialog.getByRole('checkbox', { name: 'Agregar referencia C', exact: true });
  await addReference.check();
  assert(await pairDialog.getByRole('checkbox', { name: /dividir/i }).count() === 0, 'Monitor uses the instrument factor without a divisor control');
  await addReference.uncheck();
  for (const [leg, symbol] of [['A', 'BMA'], ['B', 'ALUA']]) {
    const picker = pairDialog.getByRole('combobox', { name: `Instrumento ${leg}`, exact: true });
    await picker.fill(symbol);
    await picker.locator('..').getByRole('option').filter({ has: page.getByText(symbol, { exact: true }) }).click();
  }
  await pairDialog.getByRole('button', { name: 'Agregar ratio', exact: true }).click();
  await monitorTable.getByRole('button', { name: 'Ver intradiario de BMA/ALUA', exact: true }).waitFor();
  const detection = page.getByRole('switch', { name: 'Detectar saltos intradiarios', exact: true });
  const popups = page.getByRole('checkbox', { name: 'Mostrar aviso emergente', exact: true });
  const notice = page.getByRole('complementary', { name: 'Aviso de salto intradiario', exact: true });
  const marker = monitorTable.getByRole('button', { name: 'Ver alerta de BMA/GGAL', exact: true });
  assert(!await detection.isChecked() && await popups.isChecked(), 'The Monitor starts with global detection disabled');
  const lastAlertStep = 537;
  const testStart = await page.evaluate(lastStep => {
    // Set the fixture clock before activation so the reference seed observes the same timeline.
    // The profile is shared with Matriz. A Playwright Clock would change every tab.
    const realDate = Date;
    const sessionEnd = window.ratiosFixture.sessionStart + 86_400_000;
    let now = Math.min(realDate.now(), sessionEnd - lastStep * 1_000 - 1);
    window.ratiosFixture.setAlertTime = value => { now = value; };
    window.Date = new Proxy(realDate, {
      apply: date => new date(now).toString(),
      construct: (date, args, target) => Reflect.construct(date, args.length ? args : [now], target),
      get: (date, key, receiver) => key === 'now' ? () => now : Reflect.get(date, key, receiver),
    });
    return now;
  }, lastAlertStep);
  const started = await page.evaluateHandle(() => ({ result: new Promise(resolve => {
    let requestId;
    const listen = ({ data }) => {
      if (data?.kind === 'request' && data.method === 'ratioWatchAlerts') requestId = data.id;
      if (requestId && data?.kind === 'response' && data.id === requestId) {
        window.removeEventListener('message', listen);
        resolve(data.result === true);
      }
    };
    window.addEventListener('message', listen);
    setTimeout(() => { window.removeEventListener('message', listen); resolve(false); }, 5000);
  }) }));
  await detection.press('Space');
  assert(await started.evaluate(handle => handle.result), 'Global activation attaches to the existing Matriz fixture socket');
  await started.dispose();
  const frame = async (seconds, books) => {
    await page.evaluate(({ levels, now }) => new Promise((resolve, reject) => {
      window.ratiosFixture.setAlertTime(now);
      const listen = ({ data }) => {
        if (data?.kind !== 'ratioAlertQuotes' || !data.quotes.some(quote => quote.id === levels[0][0])) return;
        window.removeEventListener('message', listen);
        clearTimeout(timeout);
        resolve();
      };
      const timeout = setTimeout(() => { window.removeEventListener('message', listen); reject(Error('Missing alert quote event')); }, 4000);
      window.addEventListener('message', listen);
      window.ratiosFixture.bookTicks(levels);
    }), { levels: books, now: testStart + seconds * 1000 });
  };
  const regainVisibilityAt = seconds => page.evaluate(now => {
    window.ratiosFixture.setAlertTime(now);
    document.dispatchEvent(new Event('visibilitychange'));
  }, testStart + seconds * 1000);
  const normalBooks = [['BMA-2', 11950, 12000, 100], ['GGAL-2', 10998, 11000, 100], ['ALUA-2', 775, 776, 100]];
  const jump = [['BMA-2', 11880, 11900, 3000]];
  for (let i = 0; i < 12; i++) await frame(i * 10, normalBooks);
  await page.getByText(/^Calibrados 2\//).waitFor();
  await frame(111, [['BMA-2', 11970, 11980, 100]]);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert(!await notice.count() && !await marker.count(), 'A tighter spread with a steady midpoint and ordinary size leaves no alert');
  await frame(112, [['BMA-2', 11880, 11900, 100]]);
  await frame(113, normalBooks);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert(!await notice.count() && !await marker.count(), 'A brief large price move with ordinary size leaves no alert');
  await frame(114, [...jump, ...normalBooks]);
  await notice.getByText('2 avisos pendientes', { exact: true }).waitFor();
  assert(await marker.isVisible() && (await marker.getAttribute('title')).includes('tamaño excepcional en BMA'),
    'A transient book change leaves a marker with the observed size after the price recovers');
  const first = (await notice.locator('strong').textContent()).trim();
  const pairs = ['BMA/GGAL', 'BMA/ALUA'];
  assert(pairs.includes(first), 'The first notice belongs to one of the affected pairs');
  const openNotice = notice.getByRole('button', { name: 'Ver intradiario', exact: true });
  for (const name of [first, pairs.find(pair => pair !== first)]) {
    await notice.getByText(name, { exact: true }).waitFor();
    const detail = await notice.getByRole('status').locator('small').first().textContent();
    await openNotice.press('Enter');
    const dialog = page.getByRole('dialog', { name, exact: true });
    await dialog.getByRole('img').waitFor();
    assert(detail.includes('Puntas') && await dialog.getByText(detail, { exact: false }).isVisible() &&
      await dialog.getByText(/El gráfico agrupa precios operados en intervalos de 5 min/).isVisible() &&
      await dialog.evaluate(element => document.getElementById(element.getAttribute('aria-describedby'))?.textContent.includes('Puntas')),
      'The chart presents and announces the alert details and identifies the five-minute trade series');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => document.activeElement?.matches('.ro-alert-toast button[aria-haspopup="dialog"]'));
    if (name === first) await notice.getByRole('button', { name: 'Cerrar aviso de salto intradiario' }).click();
  }
  checks.push('Both simultaneously affected pairs have a notice and a keyboard-accessible chart');
  await regainVisibilityAt(205);
  await notice.waitFor({ state: 'hidden' });
  assert(await marker.isVisible() && await detection.evaluate(element => document.activeElement === element),
    'The focused notice expires without another quote, keeps its row marker and returns focus to the switch');
  await popups.click();
  await notice.waitFor({ state: 'hidden' });
  await page.locator('.ro-alert-controls input[type="checkbox"]:not([role]):enabled:not(:checked)').waitFor();
  for (const seconds of [205, 215, 225, 235]) await frame(seconds, normalBooks);
  await frame(236, [['BMA-2', 11950, 11960, 350000]]);
  await page.waitForFunction(() => document.querySelector('.ro-alert-marker')?.getAttribute('title')?.includes('350.000'));
  assert(!await notice.count() && await marker.isVisible(), 'Icon-only mode keeps detecting jumps and does not show an emergent notice');
  await marker.click();
  await monitorRatioDialog.getByRole('img').waitFor();
  assert(await monitorRatioDialog.getByText(/Puntas.*tamaño excepcional en BMA.*350\.000/).isVisible(),
    'The icon-only chart names the instrument that contributed exceptional size');
  await page.keyboard.press('Escape');
  await monitorRatioDialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.matches('.ro-alert-marker[aria-label="Ver alerta de BMA/GGAL"]'));
  await marker.press('Enter');
  await monitorRatioDialog.getByRole('img').waitFor();
  await regainVisibilityAt(lastAlertStep);
  await marker.waitFor({ state: 'hidden' });
  assert(await monitorRatioDialog.isVisible(), 'The row marker expires while its already open chart remains usable');
  await page.keyboard.press('Escape');
  await monitorRatioDialog.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.activeElement?.matches('.ro-alert-controls input[role="switch"]'));
  await detection.press('Space');
  await marker.waitFor({ state: 'hidden' });
  await page.locator('.ro-alert-controls input[role="switch"]:enabled:not(:checked)').waitFor();
  await page.reload();
  await page.locator('.ro-alert-controls input[role="switch"]:enabled').waitFor();
  assert(!await detection.isChecked() && !await popups.isChecked() && !await marker.count(), 'Both controls persist, with markers cleared when monitoring is disabled');
  assert(errors.length === 0, 'No browser exceptions: ' + errors.join(', '));
  assert(blocked.length === 0, 'All requests stayed on the loopback fixture');
  return { passed: checks.length, checks };
};
