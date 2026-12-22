// Production Monitor over the offline native-series fixture.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url())) throw Error('Use the offline Ratios fixture.');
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
    const store = window.mainStore.seriesStore, original = store.getDailySeries;
    store.getDailySeries = async function (id, from, to) {
      const response = await original.call(this, id, from, to);
      return { ...response, series: response.series.map(point => {
        const up = Math.round(+point.date / 86400000) % 2 === 0;
        const closes = { 'BMA-2': up ? 10200 : 9800, 'GGAL-2': 10000, 'AL30-2': up ? 50500 : 49500, 'AL30D-2': 50 };
        return { ...point, close: closes[id] ?? point.close };
      }) };
    };
    for (const [id, value] of [['BMA-2', 10300], ['GGAL-2', 10000], ['AL30-2', 48500], ['AL30D-2', 50]]) window.ratiosFixture.price(id, value);
  });
  await open();
  const findChip = (target, value) => target.locator('.ro-deviation-chip').filter({ hasText: value });
  await findChip(bma, '↑1σ').waitFor();
  await findChip(mep, '↓2σ').waitFor();
  assert(await filter.evaluate(node => node.closest('th') === node.closest('tr').lastElementChild &&
    node.getBoundingClientRect().height <= 26 && node.closest('thead').rows.length === 1),
  'The compact chips replace Acciones in the only header row');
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
  await mep.locator('.ro-deviation-chip[title$="Estáticas · 3 meses"]').waitFor();
  const ratioColumn = settings.getByRole('checkbox', { name: 'Ratio / brecha', exact: true });
  await ratioColumn.uncheck();
  await monitor.getByRole('columnheader', { name: /Ratio \/ brecha/ }).waitFor({ state: 'detached' });
  assert(await mep.isVisible() && await one.getAttribute('aria-pressed') === 'true', 'The active filter works even with its ratio column hidden');
  await ratioColumn.check();
  await page.keyboard.press('Escape');
  await settings.waitFor({ state: 'hidden' });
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
  return { checks };
};
