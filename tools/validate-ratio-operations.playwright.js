// Run using the shared Playwright MCP on tools/preview-free.mjs /fixture?scenario=regression.
// The catalog below is synthetic and exists only in this owned loopback page.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture\?scenario=regression$/.test(page.url())) throw Error('Select the local regression fixture.');
  const checks = [], assert = (ok, message) => { if (!ok) throw Error(message); };
  await page.setViewportSize({ width: 1440, height: 1000 });
  const label = name => page.getByLabel(name, { exact: true });
  const ratioGoal = label('Ratio objetivo');
  const button = name => page.getByRole('button', { name, exact: true });
  const legSide = leg => page.getByRole('region', { name: 'Pata ' + leg, exact: true }).getByRole('button', { name: /Invertir lados/ });
  const invert = button('Invertir lados'), refreshSides = button('Actualizar puntas');
  const quantityMode = page.getByRole('group', { name: 'Calcular desde', exact: true });
  const sizeFrom = leg => quantityMode.getByRole('button', { name: new RegExp('^' + leg + '(?: ·|$)') });
  const fixBoth = quantityMode.getByRole('button', { name: 'Fijar ambas', exact: true });
  const quantityA = label('Cantidad A'), quantityB = label('Cantidad B');
  const entryActions = page.locator('.ro-entry-costs > .ro-entry-footer');
  const finishAnimations = () => page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      if (animation.playbackRate && Number.isFinite(animation.effect?.getComputedTiming().endTime)) animation.finish();
    }
  });
  const click = async locator => { await finishAnimations(); await locator.click({ force: true }); };
  const wait = async (fn, arg = null) => page.waitForFunction(fn, arg, { polling: 100, timeout: 10000 });
  const book = () => page.evaluate(async () => Object.values(await chrome.storage.local.get(null)).find(v => [1, 2, 3, 4, 5, 6].includes(v?.schema) && Array.isArray(v.operations)));
  async function checkControlColor(control, tone, focusSurface = 'dialog') {
    const matches = await control.evaluate((element, { expected, focusSurface }) => {
      const style = getComputedStyle(element);
      const rgb = value => value.match(/\d+/g).slice(0, 3).map(Number);
      const hue = ([r, g, b]) => expected === 'neutral' ? Math.max(r, g, b) - Math.min(r, g, b) < 40
        : expected === 'green' ? g > r + 12 && g > b : r > g + 12 && r > b;
      const luminance = channels => channels.map(value => value / 255).reduce((sum, value, i) =>
        sum + [.2126, .7152, .0722][i] * (value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4), 0);
      const contrast = (color1, color2) => {
        const lightness = [luminance(rgb(color1)), luminance(rgb(color2))];
        return (Math.max(...lightness) + .05) / (Math.min(...lightness) + .05);
      };
      if (expected === 'focus') return element.matches(':focus-visible') &&
        contrast(style.outlineColor, getComputedStyle(element.closest(focusSurface)).backgroundColor) >= 3;
      const background = rgb(style.backgroundColor), border = rgb(style.borderTopColor);
      const isPosition = element.matches('.ro-leg-side, [aria-pressed="true"]');
      return contrast(style.backgroundColor, style.color) >= 4.5 && (!expected || isPosition && hue(background) && hue(border));
    }, { expected: tone, focusSurface });
    assert(matches, `The ${await control.innerText()} control has the expected ${tone || 'text'} color and contrast`);
  }
  async function checkEntryActionsLayout(width, previousControl, sizingPlacement) {
    const layout = await entryActions.evaluate((actions, previousControl) => {
      const rect = element => element.getBoundingClientRect();
      const costs = actions.parentElement;
      const sizing = costs.parentElement.querySelector(':scope > .ro-sizing');
      const lastControl = actions.previousElementSibling;
      const actionBounds = rect(actions), costsBounds = rect(costs);
      return {
        afterControl: actions === costs.lastElementChild && lastControl?.textContent.includes(previousControl) &&
          Math.max(...[...costs.children].filter(child => child !== actions).map(child => rect(child).bottom)) <= actionBounds.top,
        right: sizing && actionBounds.left >= rect(sizing).right,
        stacked: sizing && actionBounds.top >= rect(sizing).bottom,
        fits: [...actions.children].every(control => rect(control).right <= costsBounds.right && control.scrollWidth <= control.clientWidth),
      };
    }, previousControl);
    assert(layout.afterControl && layout.fits && (!sizingPlacement || layout[sizingPlacement]),
      `Entry actions fit below "${previousControl}" at ${width}px`);
  }
  async function checkOpeningActionsLayout(previousControl) {
    for (const width of [420, 1024, 1440]) {
      await page.setViewportSize({ width, height: 1000 });
      await checkEntryActionsLayout(width, previousControl, width === 420 ? 'stacked' : 'right');
      const layout = await entryActions.evaluate(actions => {
        const panel = actions.parentElement;
        const gridNode = panel.parentElement;
        const grid = gridNode.getBoundingClientRect();
        const leg = gridNode.querySelector('.ro-leg[data-leg=b]').getBoundingClientRect();
        const data = panel.getBoundingClientRect();
        return {
          inputsFit: [...panel.querySelectorAll('input')].every(input => input.getBoundingClientRect().right <= data.right),
          beside: data.left >= leg.right && data.top < leg.bottom && data.right <= grid.right + 1,
          below: data.top >= leg.bottom,
        };
      });
      assert(layout.inputsFit && (width === 420 ? layout.below : layout.beside),
        `Commission, date and ratio target fit ${width === 420 ? 'below' : 'to the right of'} both legs at ${width}px (${JSON.stringify(layout)})`);
    }
  }
  async function choose(name, value) {
    const control = label(name); await control.fill(value); await control.blur();
    await control.locator('..').locator('small[title]').waitFor({ state: 'visible', timeout: 10000 });
  }
  await page.addInitScript(() => {
    let store;
    Object.defineProperty(window, 'mainStore', { configurable: true, get: () => store, set: next => {
      store = next;
      const make = (id, cfiCode, currency, last, factor = 1) => ({ id, symbolStr: id, marketId: 'bm', currency, settlementType: '2', cfiCode,
        refData: { factor, totalAmountFactor: factor, contractMultiplier: 1, roundLot: 1 }, md: { lst: last, refp: last, refdStr: new Date(Date.now() - 86400000).toISOString().slice(0, 10), seq: 10, bid: last - .1, bsz: 120, ask: last + .1, asz: 150, lstdStr: new Date().toISOString() },
        book: Object.fromEntries(Array.from({ length: 4 }, (_, i) => i + 1).flatMap(i => [[`bidBook${i}`, last - (i + 1) / 10], [`bszBook${i}`, 1000 + i], [`askBook${i}`, last + (i + 1) / 10], [`aszBook${i}`, 2000 + i]])) });
      const instruments = [make('BMA', 'ESXXXX', 'ARS', 100), make('GGAL', 'ESXXXX', 'ARS', 50), make('AL30', 'DBXXXX', 'ARS', 80000, .01), make('AL30D', 'DBXXXX', 'USD', 50, .01), make('AL30C', 'DBXXXX', 'EXT', 48, .01), make('GD30', 'DBXXXX', 'ARS', 90000, .01), make('SPY', 'EMXXXX', 'ARS', 100), make('LETRA', 'DYXTXR', 'ARS', 100), make('ON', 'DBXXFR', 'ARS', 100),
        ...['ALUA', 'TXAR', 'TGSU2', 'TGNO4'].map(id => make(id, 'ESXXXX', 'ARS', 100)),
        ...[1, 7].map(days => ({ ...make(`bm_MERV_PESOS_${days}D`, 'RPXXXX', 'ARS', days === 1 ? 18.8 : 20.5), symbolStr: `PESOS - ${days}D`, settlementType: null }))];
      instruments.push({ ...make('rx_DDF_DLR_SPOT', 'MRIXXX', 'ARS', 1572.5), marketId: 'rx', settlementType: null });
      const future = make('rx_DDF_DLR_DIC26', 'FXXXXX', 'ARS', 1600);
      instruments.push({ ...future, symbolStr: 'DLR/DIC26', marketId: 'rx', settlementType: null,
        refData: { ...future.refData, contractMultiplier: 1000 } });
      instruments.push(make('D29E7', 'DYXTXR', 'ARS', 158000, .01), make('D15E7', 'DYXTXR', 'ARS', 157500, .01));
      next.securityStore.securities = instruments;
      const original = next.securityStore.getSecurity;
      next.securityStore.getSecurity = async id => instruments.find(i => i.id === id) || original(id);
      const today = Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires',
        year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now()));
      const dailyPrices = {
        BMA: { 50: 400, 8: 100, 6: 125, 2: 900, 0: 900 },
        GGAL: { 50: 50, 8: 50, 6: 50, 0: 50 },
        SPY: { 8: 0, 6: 0 },
        AL30: { 8: 70000, 6: 80000 }, AL30D: { 8: 50, 6: 50 },
        ROUNDFACTOR: { 8: 125, 6: 150 },
      };
      next.seriesStore = { ...next.seriesStore, getDailySeries: async (id, from, to) => ({
        series: Object.entries(dailyPrices[id] ?? {}).map(([age, close]) => ({
          date: new Date(today - age * 86400000), close,
        })).filter(({ date }) => date.getTime() / 1000 >= from && date.getTime() / 1000 <= to),
      }) };
    } });
  });
  await page.evaluate(() => localStorage.removeItem('ct-demo-regression'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: 'Configuración' }).click(); await click(button('Ratios'));
  const addRatio = page.locator('.ro-monitor-toolbar').getByRole('button', { name: 'Agregar ratio', exact: true });
  const pairDialog = page.getByRole('dialog', { name: 'Nuevo ratio', exact: true });
  const savePair = pairDialog.getByRole('button', { name: 'Agregar ratio', exact: true });
  const openPair = () => addRatio.click();
  const cancelPair = pairDialog.getByRole('button', { name: 'Cancelar', exact: true });
  await wait(() => document.querySelectorAll('.ro-table-wrap tbody tr').length === 10);
  const dailyHeader = button('Ordenar por Var. diaria');
  assert(await button('Ordenar por Desvío').locator('..').getAttribute('aria-sort') === 'other', 'A new account defaults to absolute deviation');
  const seededPairs = await page.locator('.ro-table-wrap tbody tr').evaluateAll(rows =>
    Object.fromEntries(rows.map(row => [row.dataset.rowId, row.querySelector('td:first-child strong').textContent])));
  assert(JSON.stringify((await book()).watch.map(pair => seededPairs[pair.id])) === JSON.stringify(['MEP AL30', 'CCL AL30', 'CANJE AL30', 'GD30/AL30', 'BMA/GGAL', 'ALUA/TXAR', 'TGSU2/TGNO4', 'PESOS - 7D/PESOS - 1D', 'MEP AL30 vs DLR/SPOT', 'CCL AL30 vs DLR/SPOT']), 'Default pair seeding retains its manual order');
  const compareToggle = label('Agregar referencia C');
  const reference = label('Referencia C · ej. DLR/SPOT');
  const numerator = label('Instrumento A'), denominator = label('Instrumento B');
  const focusIs = control => control.evaluate(element => document.activeElement === element);
  assert(await numerator.count() === 0, 'Monitor only mounts the pickers when adding a ratio');
  await addRatio.press('Enter');
  await pairDialog.waitFor();
  assert(await focusIs(numerator) && await savePair.isDisabled(), 'The dialog starts on A and requires both instruments');
  await numerator.fill('al3');
  await numerator.locator('..').locator('[role=option][aria-selected=true]').filter({ has: page.getByText('AL30', { exact: true }) }).waitFor();
  await page.keyboard.press('Tab');
  await numerator.locator('..').locator('small[title="AL30"]').waitFor();
  assert(await focusIs(denominator), 'Tab confirms the first suggestion for al3 and moves from A to B');
  await denominator.fill('30d'); await page.keyboard.press('Tab');
  await denominator.locator('..').locator('small[title="AL30D"]').waitFor();
  assert(await focusIs(compareToggle), 'Tab resolves a partial B ticker and reaches the optional reference toggle');
  await compareToggle.press('Space');
  assert(await focusIs(reference) && await savePair.isDisabled(), 'Enabling C focuses its picker and makes it required');
  await reference.fill('DLR');
  await page.keyboard.press('Escape');
  assert(await pairDialog.isVisible() && !(await pairDialog.getByRole('listbox').count()), 'Escape closes the suggestions first');
  await page.keyboard.press('Escape');
  await pairDialog.waitFor({ state: 'hidden' });
  await wait(() => document.activeElement === document.querySelector('.ro-monitor-toolbar .ro-primary'));
  await openPair();
  assert(await numerator.inputValue() === '' && await denominator.inputValue() === '' && !await compareToggle.isChecked(), 'Escape discards the draft');
  await choose('Instrumento A', 'BMA'); await choose('Instrumento B', 'GGAL');
  await savePair.press('Enter');
  const duplicateIssue = pairDialog.getByRole('alert').filter({ hasText: 'El par ya está en el monitor.' });
  await duplicateIssue.and(page.locator(':focus')).waitFor();
  await checkControlColor(duplicateIssue);
  assert(await numerator.inputValue() === 'BMA' && await denominator.inputValue() === 'GGAL', 'A duplicate keeps the draft visible for correction');
  await click(cancelPair);
  await pairDialog.waitFor({ state: 'hidden' });
  await wait(() => document.activeElement === document.querySelector('.ro-monitor-toolbar .ro-primary'));
  checks.push('Add ratio dialog supports keyboard selection, optional C, duplicate errors, cancellation and return focus');
  const rates = page.locator('.ro-table-wrap tr').filter({ hasText: 'PESOS - 7D/PESOS - 1D' });
  assert(!await rates.getByRole('button', { name: 'Sólo monitor' }).isEnabled(), 'Rates cannot open price operations');
  await wait(() => [...document.querySelectorAll('.ro-table-wrap tr')].find(r => r.textContent.includes('PESOS - 7D/PESOS - 1D'))?.textContent.includes('20,50% TNA'));
  checks.push('Ten initial pairs including both dollar spreads in requested order, live TNA ratio and monitor-only cauciones');
  const bounds = await page.evaluate(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect();
    return { table: rect('.ro-monitor-table').width, panel: rect('.ct-ratio-ops').width, row: rect('.ro-monitor-table tbody tr').height,
      above: rect('.ro-monitor-toolbar').bottom <= rect('.ro-monitor-wrap').top };
  });
  assert(bounds.table < bounds.panel && bounds.row < 48, 'Compact content-sized columns and rows');
  assert(bounds.above, 'The add actions are above the grid');
  for (const width of [1024, 420, 1440]) {
    await page.setViewportSize({ width, height: 1000 }); await finishAnimations();
    const layout = await page.evaluate(() => {
      const panel = document.querySelector('.ct-ratio-ops').getBoundingClientRect();
      const toolbar = document.querySelector('.ro-monitor-toolbar');
      const controlsFit = [...toolbar.querySelectorAll(':scope > button')].every(e => {
        const r = e.getBoundingClientRect();
        return r.left >= panel.left - 1 && r.right <= panel.right + 1;
      });
      const chartLinks = [...document.querySelectorAll('.ro-monitor-table .ct-ratio-chart-link')];
      const chartX = chartLinks.map(link => link.getBoundingClientRect().left);
      const chartsAligned = chartLinks.length === 10 && Math.max(...chartX) - Math.min(...chartX) < 1;
      const header = document.querySelector('.ro-monitor-table thead th');
      const gear = header.querySelector('.ro-column-gear').getBoundingClientRect();
      const sort = header.querySelector('.ro-sort-button').getBoundingClientRect();
      return { controlsFit, chartsAligned, gearFits: gear.left >= panel.left && gear.right <= sort.left };
    });
    assert(layout.controlsFit, 'Monitor controls fit at ' + width);
    assert(layout.gearFits, 'Columns gear fits to the left of the pair heading at ' + width);
    assert(layout.chartsAligned, 'Chart links align in tradable and monitor-only rows at ' + width);
  }
  checks.push('Compact table, aligned chart links and toolbar controls at desktop, tablet and narrow widths');
  const bma = page.locator('.ro-monitor-table tr').filter({ hasText: 'BMA/GGAL' });
  const originalId = (await book()).watch.find(p => p.a.symbol === 'BMA').id;
  await click(button('Invertir BMA/GGAL')); await button('Invertir GGAL/BMA').waitFor();
  const inverse = page.locator('.ro-monitor-table tr').filter({ hasText: 'GGAL/BMA' });
  assert((await inverse.locator('.ro-ratio').innerText()).includes('-50,00%'), 'Inverse ratio');
  assert((await book()).watch.find(p => p.id === originalId).a.symbol === 'GGAL', 'Inverse keeps ID');
  assert(await inverse.locator('.ct-opt-quote-changed').count() === 0, 'New pair identity does not flash');
  await click(button('Invertir GGAL/BMA')); await button('Invertir BMA/GGAL').waitFor();
  checks.push('Pair inversion preserves row ID and recalculates values without false update flashes');
  await page.evaluate(() => {
    const row = [...document.querySelectorAll('.ro-monitor-table tr')].find(r => r.textContent.includes('BMA/GGAL'));
    window.__ratioMonitorPulses = [];
    new MutationObserver(() => { for (const index of [1, 2, 4]) { const node = row.cells[index].querySelector('.ct-opt-quote-changed'); if (node) window.__ratioMonitorPulses.push({ index, up: node.classList.contains('ct-opt-quote-up'), down: node.classList.contains('ct-opt-quote-down'), animation: getComputedStyle(node).animationName, background: getComputedStyle(node).backgroundColor }); } }).observe(row, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    const s = mainStore.securityStore.securities.find(s => s.id === 'BMA'); s.md.lst = 110; s.md.seq++;
  });
  await page.waitForFunction(() => window.__ratioMonitorPulses.some(p => p.index === 1 && p.up) && window.__ratioMonitorPulses.some(p => p.index === 4 && p.up), null, { polling: 50, timeout: 10000 });
  assert((await bma.locator('.ro-daily').innerText()) === '+10,00%', 'Daily variation of ratio');
  await page.waitForFunction(() => !document.querySelector('.ro-monitor-table .ct-opt-quote-changed'), null, { polling: 50, timeout: 10000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => { window.__ratioMonitorPulses = []; const s = mainStore.securityStore.securities.find(s => s.id === 'BMA'); s.md.lst = 105; s.md.seq++; });
  await page.waitForFunction(() => window.__ratioMonitorPulses.some(p => p.index === 4 && p.down && p.animation === 'none' && p.background !== 'rgba(0, 0, 0, 0)'), null, { polling: 50, timeout: 10000 });
  await page.waitForFunction(() => !document.querySelector('.ro-monitor-table .ct-opt-quote-changed'), null, { polling: 50, timeout: 10000 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  checks.push('Daily variation uses native reference prices; subtle directional pulses and reduced-motion cleanup');
  await page.evaluate(() => { const s = mainStore.securityStore.securities.find(s => s.id === 'BMA'); s.md.lst = 100; s.md.seq++; s.md.refp = undefined; });
  await wait(() => [...document.querySelectorAll('.ro-monitor-table tr')].find(r => r.textContent.includes('BMA/GGAL'))?.querySelector('.ro-daily').textContent === '—');
  assert((await bma.locator('.ro-ratio').innerText()).includes('100,00%'), 'Missing reference does not hide current ratio');
  assert((await bma.locator('.ro-daily').getAttribute('title')).includes('referencia'), 'Missing reference explained');
  await page.evaluate(() => { const s = mainStore.securityStore.securities.find(s => s.id === 'BMA'); s.md.refp = 100; s.md.refdStr = '2020-01-01'; });
  await wait(() => [...document.querySelectorAll('.ro-monitor-table tr')].find(r => r.textContent.includes('BMA/GGAL'))?.querySelector('.ro-daily').title.includes('distintas'));
  await page.evaluate(() => { const s = mainStore.securityStore.securities.find(s => s.id === 'BMA'); s.md.refdStr = mainStore.securityStore.securities.find(s => s.id === 'GGAL').md.refdStr; });
  await wait(() => [...document.querySelectorAll('.ro-monitor-table tr')].find(r => r.textContent.includes('BMA/GGAL'))?.querySelector('.ro-daily').textContent === '0,00%');
  checks.push('Missing or mismatched daily references show a dash while retaining the current ratio');
  const monitorRows = page.locator('.ro-monitor-table tbody tr');
  const dailyTop = () => monitorRows.first().locator('.ro-daily').innerText();
  const alua = monitorRows.filter({ hasText: 'ALUA/TXAR' }).locator('.ro-daily');
  const gd30 = monitorRows.filter({ hasText: 'GD30/AL30' }).locator('.ro-daily');
  const savedDailyBook = await book();
  for (let i = 0; i < 3; i++) await dailyHeader.press('Enter');
  const dailyBackup = await page.evaluate(() => {
    const updates = { BMA: { lst: 88 }, ALUA: { lst: 108 }, GD30: { refp: undefined } };
    return Object.entries(updates).map(([id, change]) => {
      const { md } = mainStore.securityStore.securities.find(security => security.id === id);
      const previous = { lst: md.lst, refp: md.refp };
      Object.assign(md, change, { seq: md.seq + 1 });
      return { id, previous };
    });
  });
  await bma.getByText('-12,00%', { exact: true }).first().waitFor();
  await alua.getByText('+8,00%', { exact: true }).waitFor();
  await gd30.getByText('—', { exact: true }).waitFor();
  assert(await dailyTop() === '-12,00%' && await monitorRows.nth(1).locator('.ro-daily').innerText() === '+8,00%',
    'With daily magnitude selected, the largest positive and negative daily moves are ranked by magnitude');
  const monitorColumns = page.getByRole('dialog', { name: 'Configurar Monitor', exact: true });
  const dailyColumn = monitorColumns.getByRole('checkbox', { name: 'Var. diaria', exact: true });
  await button('Configurar Monitor').click();
  await dailyColumn.uncheck();
  await dailyHeader.waitFor({ state: 'hidden' });
  assert(await button('Orden manual').isDisabled(), 'Hiding the selected column temporarily restores manual order');
  await dailyColumn.check();
  await dailyHeader.waitFor();
  assert(await dailyHeader.locator('..').getAttribute('aria-sort') === 'other', 'Showing the daily column restores absolute daily variation');
  await page.keyboard.press('Escape');
  await click(button('Orden manual'));
  await dailyHeader.press('Enter');
  assert(await dailyHeader.locator('..').getAttribute('aria-sort') === 'ascending' && await dailyTop() === '-12,00%', 'Daily sort starts with signed ascending order');
  await dailyHeader.press('Enter');
  assert(await dailyHeader.locator('..').getAttribute('aria-sort') === 'descending' && await dailyTop() === '+8,00%', 'Daily sort keeps signed descending order');
  await dailyHeader.press('Enter');
  assert(await dailyHeader.locator('..').getAttribute('aria-sort') === 'other' &&
    (await dailyHeader.getAttribute('aria-description')).includes('valor absoluto') &&
    (await dailyHeader.innerText()).includes('|%|'), 'Absolute order has a distinct visible and accessible indicator');
  const dailyOrder = await monitorRows.locator('.ro-daily').allTextContents();
  assert(dailyOrder[0] === '-12,00%' && dailyOrder[1] === '+8,00%' && dailyOrder.at(-1) === '—',
    'Absolute daily order ranks both signs by magnitude and puts missing values last');
  await page.evaluate(() => {
    const { md } = mainStore.securityStore.securities.find(security => security.id === 'ALUA');
    md.lst = 120; md.seq++;
  });
  await monitorRows.first().locator('.ro-daily').getByText('+20,00%', { exact: true }).waitFor();
  await dailyHeader.press('Enter');
  assert(await dailyHeader.locator('..').getAttribute('aria-sort') === 'none' &&
    JSON.stringify(await monitorRows.evaluateAll(rows => rows.map(row => row.dataset.rowId))) === JSON.stringify(savedDailyBook.watch.map(pair => pair.id)) &&
    (await book()).revision === savedDailyBook.revision, 'Fourth click restores manual order and leaves the saved register intact');
  await page.evaluate(backup => {
    for (const { id, previous } of backup) {
      const { md } = mainStore.securityStore.securities.find(security => security.id === id);
      Object.assign(md, previous, { seq: md.seq + 1 });
    }
  }, dailyBackup);
  await alua.getByText('0,00%', { exact: true }).waitFor();
  checks.push('Daily variation cycles signed ascending, signed descending, absolute and manual; live updates keep both signs, missing values last and the saved register intact');
  await click(button('Quitar par MEP AL30'));
  await wait(() => document.querySelectorAll('.ro-table-wrap tbody tr').length === 9);
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.getByRole('link', { name: 'Configuración' }).click(); await click(button('Ratios'));
  await wait(() => document.querySelectorAll('.ro-table-wrap tbody tr').length === 9);
  assert((await book()).watchDefaults === 1, 'Initialization retained');
  await click(button('Agregar pares predeterminados'));
  await wait(() => document.querySelectorAll('.ro-table-wrap tbody tr').length === 10);
  checks.push('Removed defaults stay removed after reload; explicit restoration adds only missing pairs');
  await openPair();
  await choose('Instrumento A', 'SPY'); await choose('Instrumento B', 'GGAL');
  await page.evaluate(() => {
    const store = mainStore.securityStore;
    const original = store.getSecurity;
    const pending = new Promise(resolve => {
      window.releaseSpyQuote = () => { store.getSecurity = original; resolve(); };
    });
    store.getSecurity = async id => {
      if (id === 'SPY') await pending;
      return original.call(store, id);
    };
  });
  await savePair.press('Enter'); await wait(() => document.querySelectorAll('.ro-table-wrap tbody tr').length === 11);
  await pairDialog.waitFor({ state: 'hidden' });
  await wait(() => document.activeElement === document.querySelector('.ro-monitor-toolbar .ro-primary'));
  const spy = page.locator('.ro-monitor-table tr').filter({ has: button('Invertir SPY/GGAL') });
  await click(spy.getByRole('button', { name: 'Abrir operación', exact: true }));
  assert(await label('Precio de entrada A').inputValue() === '', 'New pair waits for its first snapshot');
  await page.getByText(/Promedio del último mes no disponible/).waitFor();
  assert(await ratioGoal.inputValue() === '', 'Matching zero closes do not produce an invalid -100% goal');
  await label('Precio de entrada B').fill('49');
  await page.evaluate(() => window.releaseSpyQuote());
  await wait(() => document.querySelector('[aria-label="Usar Venta nivel 1 de A"]')?.getAttribute('aria-pressed') === 'true');
  assert(await label('Precio de entrada A').inputValue() === '100.1' && await label('Precio de entrada B').inputValue() === '49', 'The first snapshot fills the pending Ask and preserves manual input');
  assert(await ratioGoal.inputValue() === '', 'Live quotes do not replace the unavailable historical goal');
  await click(button('Volver al monitor'));
  await wait(() => [...document.querySelectorAll('.ro-table-wrap tr')].find(r => r.textContent.includes('BMA/GGAL'))?.textContent.includes('100,00'));
  checks.push('Exact ticker blur, monitor live ratio and first snapshot prefill for a newly added pair');
  await click(bma.getByRole('button', { name: 'Histórico diario de BMA/GGAL' }));
  await button('1 mes').click();
  await page.locator('text[data-band-label="0"]').filter({ hasText: /^Media 125%$/ }).waitFor();
  await click(button('Cerrar histórico de Ratios'));
  const openBmaGgal = bma.getByRole('button', { name: 'Abrir operación' });
  await click(openBmaGgal); await label('Precio de entrada A').waitFor();
  const monthlyHint = page.getByText(/Automático · Promedio del último mes/);
  await monthlyHint.waitFor();
  assert(await page.locator('.ro-entry-heading').count() === 0, 'No redundant opening title');
  await checkOpeningActionsLayout('Ratio ≥ objetivo');
  await label('DDMM B %').press('Tab');
  assert(await focusIs(label('Comisión %')), 'Tab from the final DDMM field enters the data panel');
  await label('Ratio objetivo').press('Tab');
  const submitEntry = entryActions.getByRole('button', { name: 'Abrir operación', exact: true });
  assert(await focusIs(submitEntry), 'Tab from the target ratio focuses the opening action');
  await checkControlColor(submitEntry, 'focus', '.ct-ratio-ops');
  await checkControlColor(submitEntry);
  const backToMonitor = entryActions.getByRole('button', { name: 'Volver al monitor', exact: true });
  await page.keyboard.press('Tab');
  assert(await focusIs(backToMonitor), 'Tab from the submit action focuses the return action');
  await checkControlColor(backToMonitor, 'focus', '.ct-ratio-ops');
  await checkControlColor(backToMonitor);
  checks.push('Opening without C keeps both actions below the operation data, with keyboard focus and contrast');
  const sideA = legSide('A'), sideB = legSide('B');
  assert(await sideA.getAttribute('aria-label') === 'BMA Long Compra. Invertir lados y pasar BMA a Short' &&
    await sideB.getAttribute('aria-label') === 'GGAL Short Venta. Invertir lados y pasar GGAL a Long', 'Both controls name the actual ticker and side');
  await checkControlColor(sideA, 'green');
  await checkControlColor(sideB, 'red');
  assert(await label('Precio de entrada A').inputValue() === '100.1' && await label('Precio de entrada B').inputValue() === '49.9', 'Opening from Monitor prefills Ask A / Bid B');
  const goalHint = page.locator('#ro-ratio-goal-condition');
  const goalMatches = async expected => Math.abs(Number(await ratioGoal.inputValue()) - expected) < 1e-9;
  assert(await goalMatches(125) && (await goalHint.innerText()).includes('Ratio ≥ objetivo'), 'Long A uses the average of matching closes within the month');
  await checkControlColor(ratioGoal);
  assert(await button('Usar Venta nivel 1 de A').getAttribute('aria-pressed') === 'true' && await button('Usar Compra nivel 1 de B').getAttribute('aria-pressed') === 'true', 'Opening from Monitor highlights both best prices');
  await button('Usar último de A').press('Tab');
  assert(await focusIs(sideA), 'Tab moves from price on the left to the position button on the right in A');
  const marketRatio = label('Ratio de mercado A/B');
  assert((await marketRatio.innerText()) === '100,00%', 'Opening shows the same last-price A/B ratio as Monitor');
  await sideA.press('Space');
  assert(await focusIs(sideA), 'Inverting from A keeps focus on its control');
  await checkControlColor(sideA, 'focus', '.ro-leg > header');
  assert((await sideA.getAttribute('aria-label')).startsWith('BMA Short Venta') &&
    (await sideB.getAttribute('aria-label')).startsWith('GGAL Long Compra'), 'Inverting A swaps the side on both tickers');
  assert(await label('Precio de entrada A').inputValue() === '99.9' && await label('Precio de entrada B').inputValue() === '50.1', 'Long B selects Bid A / Ask B');
  assert(await goalMatches(125) && (await goalHint.innerText()).includes('Ratio ≤ objetivo'), 'Short A keeps the same average and compares it downwards');
  assert(await button('Usar Compra nivel 1 de A').getAttribute('aria-pressed') === 'true' && await button('Usar Venta nivel 1 de B').getAttribute('aria-pressed') === 'true', 'Both selected book sides highlighted');
  assert((await marketRatio.innerText()) === '100,00%', 'Reversing long/short leaves the displayed market ratio in A/B order');
  await click(sideB);
  assert(await label('Precio de entrada A').inputValue() === '100.1' && await label('Precio de entrada B').inputValue() === '49.9', 'Long A selects Ask A / Bid B');
  assert(await label('Cantidad A').inputValue() === '100' && await label('Cantidad B').inputValue() === '201', 'Auto sizing uses entry quotes without copying book sizes');
  assert(await sizeFrom('A').getAttribute('aria-pressed') === 'true' &&
    await quantityA.isEditable() && !await quantityB.isEditable(), 'A is the default quantity base');
  await sizeFrom('B').press('Space');
  assert(await sizeFrom('B').getAttribute('aria-pressed') === 'true' && await focusIs(sizeFrom('B')) &&
    !await quantityA.isEditable() && await quantityB.isEditable() && await quantityB.inputValue() === '201',
    'Switching to B keeps its displayed quantity and makes A calculated');
  await checkControlColor(sizeFrom('B'));
  await checkControlColor(quantityA);
  await label('Precio de entrada A').fill('8365');
  await label('Precio de entrada B').fill('2832.5');
  await quantityB.fill('10000');
  assert(await quantityA.inputValue() === '3386' && (await sideB.getAttribute('aria-label')).startsWith('GGAL Short Venta') &&
    (await marketRatio.innerText()) === '100,00%', 'Sizing from B changes quantities while keeping the instruments and sides');
  await quantityB.fill('');
  assert(await quantityA.inputValue() === '', 'Clearing the base clears the calculated quantity');
  await quantityB.fill('2.5');
  assert(await quantityA.inputValue() === '' && await quantityB.evaluate(input => input.validity.stepMismatch),
    'A fractional base does not show a calculated quantity');
  await quantityB.fill('10000');
  await click(fixBoth);
  assert(await fixBoth.getAttribute('aria-pressed') === 'true' && await quantityA.isEditable() && await quantityB.isEditable() &&
    await quantityA.inputValue() === '3386' && await quantityB.inputValue() === '10000', 'Manual sizing starts from both displayed quantities');
  await quantityA.fill('100');
  await quantityB.fill('150');
  await click(refreshSides);
  assert(await quantityA.inputValue() === '100' && await quantityB.inputValue() === '150', 'Refreshing prices preserves both fixed quantities');
  await click(sizeFrom('A'));
  assert(await quantityA.inputValue() === '100' && await quantityB.inputValue() === '201' && !await quantityB.isEditable(),
    'Returning to A restores automatic B using the existing A quantity');
  checks.push('Opening calculates from A or B, supports independent quantities and keeps accessible focus and contrast');
  await click(invert);
  assert((await sideA.getAttribute('aria-label')).startsWith('BMA Short Venta'), 'The global control also inverts both legs');
  await click(invert);
  await label('Precio de entrada A').fill('123');
  assert(await goalMatches(125), 'The monthly goal stays fixed when the entry price is edited');
  await ratioGoal.fill('110');
  await click(invert);
  assert(await ratioGoal.inputValue() === '110' && !(await goalHint.innerText()).includes('Automático'), 'A manual goal survives a change of side and prices');
  await click(button('1 · Monitor')); await click(button('2 · Abrir operación de ratio'));
  assert(await ratioGoal.inputValue() === '110', 'Returning to an unfinished draft preserves its manual goal');
  await ratioGoal.fill('');
  await click(invert); await click(refreshSides);
  assert(await ratioGoal.inputValue() === '', 'Clearing the goal keeps it empty when prices change');
  checks.push('Monthly ratio goal matches the chart, excludes today, unpaired closes and older closes, works in both directions and can be overridden or cleared');
  assert(await label('Precio de entrada A').inputValue() === '100.1', 'Refreshing best quotes keeps the current sides');
  await page.evaluate(() => { const s=mainStore.securityStore.securities.find(i=>i.id==='BMA'); s.md.ask=undefined; s.md.seq++; });
  await wait(() => document.querySelector('[aria-label="Usar Venta nivel 1 de A"]').disabled);
  await click(refreshSides);
  assert(await label('Precio de entrada A').inputValue() === '' && await label('Precio de entrada B').inputValue() === '49.9', 'Missing Ask clears only that price instead of substituting last or deeper ask');
  assert((await page.getByRole('alert').innerText()).includes('Ask de BMA'), 'Missing side identified');
  await click(button('Volver al monitor')); await click(openBmaGgal);
  assert(await label('Precio de entrada A').inputValue() === '' && await label('Precio de entrada B').inputValue() === '49.9', 'Opening from Monitor leaves only the missing side empty');
  assert((await page.getByRole('alert').innerText()).includes('Ask de BMA'), 'Opening from Monitor identifies the missing Ask');
  await page.evaluate(() => { const s=mainStore.securityStore.securities.find(i=>i.id==='BMA'); s.md.ask=100.1; s.md.seq++; });
  await wait(() => !document.querySelector('[aria-label="Usar Venta nivel 1 de A"]').disabled);
  assert(await label('Precio de entrada A').inputValue() === '', 'Quote arrival does not silently reset the entry');
  await click(refreshSides); assert(await label('Precio de entrada A').inputValue() === '100.1', 'Explicit retry takes the recovered best Ask');
  await monthlyHint.waitFor();
  assert(await goalMatches(125), 'Starting a fresh draft restores the automatic goal');
  assert(await page.getByRole('alert').count() === 0 && (await book()).operations.length === 0, 'Direction selection neither registers nor submits');
  checks.push('The ticker buttons and global control swap both sides while keeping A/B in place. Keyboard focus, contrast, best quotes and retries verified');
  await click(button('Usar último de A')); await click(button('Usar último de B'));
  assert(await label('DDMM A %').inputValue() === '0.0605', 'Equity DDMM A'); assert(await label('DDMM B %').inputValue() === '0.0605', 'Equity DDMM B'); assert(await label('Comisión %').inputValue() === '0', 'Commission default');
  await page.waitForFunction(() => document.querySelector('[aria-label="Cantidad B"]').value === '200', null, { polling: 100 });
  const orderBook = page.getByRole('table', { name: 'Book de A', exact: true });
  assert(await orderBook.locator('tbody tr').count() === 5, 'Five native book levels');
  assert((await orderBook.locator('tbody tr').first().innerText()).includes('120,00'), 'Best-level volume');
  assert((await orderBook.locator('tbody tr').nth(4).innerText()).includes('2.004,00'), 'Fifth-level native volume');
  for (const width of [1440, 1024, 420, 1440]) {
    await page.setViewportSize({ width, height: 1000 }); await finishAnimations();
    const fits = await page.evaluate(() => [...document.querySelectorAll('.ro-leg')].every(leg => {
      const instrument = leg.querySelector('.ct-ratio-picker input').getBoundingClientRect(), price = leg.querySelector('[aria-label^="Precio de entrada"]').getBoundingClientRect(), quantity = leg.querySelector('[aria-label^="Cantidad"]').getBoundingClientRect();
      const book = leg.querySelector('.ro-book-table').getBoundingClientRect(), bounds = leg.getBoundingClientRect();
      return instrument.left < price.left && price.left < quantity.left && Math.abs(instrument.top - price.top) < 1 && Math.abs(price.top - quantity.top) < 1 && Math.abs(instrument.height - price.height) < 1 && Math.abs(price.height - quantity.height) < 1 && quantity.right <= bounds.right + 1 && book.right <= bounds.right + 1 && book.left >= bounds.left - 1;
    })); assert(fits, 'Instrument, price and quantity share an aligned row and book fits at ' + width);
    const compact = await page.evaluate(() => {
      const direction = document.querySelector('.ro-direction'), panel = direction.getBoundingClientRect(),
        ratios = [...direction.querySelectorAll('.ro-opening-ratio')].map(ratio => ratio.getBoundingClientRect()),
        controls = direction.querySelector('.ro-opening-controls').getBoundingClientRect(),
        sizingControls = [...direction.querySelectorAll('.ro-quantity-options button')],
        [a, b] = [...document.querySelectorAll('.ro-leg')].map(leg => leg.getBoundingClientRect());
      const fitsHeader = [...document.querySelectorAll('.ro-leg > header')].every(header => {
        const bounds = header.getBoundingClientRect(), side = header.querySelector('.ro-leg-side').getBoundingClientRect(),
          market = header.querySelector('.ro-leg-header-market').getBoundingClientRect(),
          identity = header.querySelector('.ro-leg-header-identity').getBoundingClientRect();
        const ordered = header.parentElement.dataset.leg === 'a' ? market.right <= identity.left : identity.right <= market.left;
        return ordered && Math.abs(market.left + market.right - bounds.left - bounds.right) < 1 &&
          side.left >= bounds.left && side.right <= bounds.right && side.bottom <= bounds.bottom;
      });
      const desktopPanel = document.querySelector('.ct-free-settings-panel').clientWidth > 1024;
      const placed = desktopPanel ? a.right <= panel.left && panel.right <= b.left : panel.bottom <= a.top;
      return fitsHeader && placed && ratios.every(ratio => ratio.bottom <= controls.top) &&
        sizingControls.every(control => { const box = control.getBoundingClientRect(); return box.left >= panel.left && box.right <= panel.right && control.scrollWidth <= control.clientWidth; }) &&
        [...document.querySelectorAll('.ro-sizing-leg')].every(group => { const input = group.querySelector('input').getBoundingClientRect(), amount = group.querySelector('span').getBoundingClientRect(); return input.right <= amount.left && group.querySelector('input').getAttribute('aria-label').includes(group.textContent.includes('Monto A') ? 'A' : 'B'); });
    }); assert(compact, 'Ratio, direction controls and DDMM fit at ' + width);
  }
  const settingsPanel = page.locator('.ct-free-settings-panel');
  await settingsPanel.evaluate(panel => panel.style.setProperty('width', '810px', 'important'));
  assert(await settingsPanel.evaluate(panel => {
    const rect = selector => panel.querySelector(selector).getBoundingClientRect();
    return window.innerWidth === 1440 && rect('.ro-direction').bottom <= rect('.ro-leg[data-leg=a]').top;
  }), 'A narrow Matriz pane reflows the ratio controls at a fixed desktop viewport');
  await settingsPanel.evaluate(panel => panel.style.removeProperty('width'));
  checks.push('Each quote is centered. The ratios and invert button fit between the books on desktop and above them on narrow layouts');
  await page.evaluate(() => {
    window.ctNativeOrderSubmits = 0;
    document.querySelector('#MiniOrderForm form').addEventListener('submit', event => { event.preventDefault(); window.ctNativeOrderSubmits++; });
  });
  const nativeTicket = (id, price, quantity) => wait(({id,price,quantity}) =>
    mainStore.uiStore.newOrderMiniPanel.security.id === id &&
    Number(document.querySelector('#MiniOrderForm #precio').getAttribute('aria-valuenow')) === price &&
    Number(document.querySelector('#MiniOrderForm #cantidad').getAttribute('aria-valuenow')) === quantity, {id,price,quantity});
  await click(button('Usar volumen de Compra nivel 1 de A'));
  assert(await label('Precio de entrada A').inputValue() === '99.9' && await label('Cantidad A').inputValue() === '120',
    'The bid volume fills both entry fields from the same level');
  await nativeTicket('BMA', 99.9, 120);
  await page.locator('.ro-entry-ticket-status').filter({ hasText: 'Comprar' }).waitFor();
  await click(button('Usar Venta nivel 2 de A')); assert(await label('Precio de entrada A').inputValue() === '100.2', 'Deeper ask sets entry');
  await nativeTicket('BMA', 100.2, 2001);
  assert(await label('Cantidad A').inputValue() === '2001', 'The price click copies the matching ask volume');
  assert(await button('Usar Venta nivel 2 de A').getAttribute('aria-pressed') === 'true', 'Selected ask');
  const tint = await button('Usar Venta nivel 2 de A').evaluate(e => getComputedStyle(e).backgroundColor.match(/[\d.]+/g).map(Number));
  assert(tint[0] > tint[1], 'Selected ask is red');
  await click(button('Usar volumen de Compra nivel 1 de B'));
  await nativeTicket('GGAL', 49.9, 120);
  await page.locator('.ro-entry-ticket-status').filter({ hasText: 'Vender' }).waitFor();
  assert(await label('Precio de entrada B').inputValue() === '49.9' && await label('Cantidad B').inputValue() === '120' &&
    await label('Cantidad A').inputValue() === '2001', 'The B level fixes its own nominal without changing A');
  assert(await fixBoth.getAttribute('aria-pressed') === 'true', 'Copying the calculated leg from its book fixes both quantities');
  await click(sizeFrom('A'));
  assert(await label('Cantidad B').inputValue() !== '120' && await page.locator('#MiniOrderForm #cantidad').inputValue() === '', 'Restoring automatic B discards its unedited native draft');
  const ticket = page.locator('#MiniOrderForm');
  const status = page.locator('.ro-entry-ticket-status');
  const blankTicket = async () => !await ticket.locator('#precio').inputValue() && !await ticket.locator('#cantidad').inputValue();
  await page.evaluate(() => { window.ctTicketFixture.reportedId = 'BMA-CI'; });
  await click(button('Usar Compra nivel 1 de A'));
  await status.filter({ hasText: 'seleccionó otro instrumento' }).waitFor();
  assert(await blankTicket(), 'The same ticker at a different settlement leaves both native fields empty');
  await page.evaluate(() => {
    const fixture = window.ctTicketFixture;
    fixture.reportedId = null;
    fixture.rejectQuantity = true;
  });
  await click(button('Usar Compra nivel 1 de A'));
  await status.filter({ hasText: 'no aceptó la cantidad' }).waitFor();
  assert(await blankTicket(), 'A native quantity rejection rolls back the accepted price');
  await page.evaluate(() => {
    const fixture = window.ctTicketFixture;
    fixture.rejectQuantity = false;
    fixture.delays.BMA = 850;
    fixture.started.length = 0;
    fixture.resolved.length = 0;
  });
  await click(button('Usar Compra nivel 1 de A'));
  await wait(() => window.ctTicketFixture.started.at(-1) === 'BMA');
  await ticket.locator('#rc_select_2').fill('GGAL');
  const manualOption = page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option[title="GGAL"]');
  await manualOption.evaluate(option => option.click());
  await wait(() => window.ctTicketFixture.resolved.includes('GGAL'));
  await click(button('Usar volumen de Compra nivel 1 de B'));
  await nativeTicket('GGAL', 49.9, 120);
  assert(JSON.stringify(await page.evaluate(() => window.ctTicketFixture.resolved)) === '["GGAL","BMA","GGAL"]',
    'An intervening manual selection does not release a delayed selection for another instrument');
  await ticket.locator('#cantidad').fill('321');
  await status.waitFor({ state: 'hidden' });
  await click(invert);
  assert(await ticket.locator('#cantidad').inputValue() === '321', 'The ratio leaves a manually edited native draft in place on inversion');
  await click(invert);
  await click(ticket.getByRole('button', { name: 'Limpiar', exact: true }));
  await page.evaluate(() => {
    delete window.ctTicketFixture.delays.BMA;
    window.ctTicketFixture.quantityDelay = 250;
    window.ctTicketFixture.quantityCommits.length = 0;
  });
  await click(button('Usar Venta nivel 2 de A'));
  await wait(() => window.ctTicketFixture.pendingQuantities === 1);
  await click(button('Usar volumen de Compra nivel 1 de B'));
  await nativeTicket('GGAL', 49.9, 120);
  assert(JSON.stringify(await page.evaluate(() => window.ctTicketFixture.quantityCommits)) === '["BMA","GGAL"]',
    'Each delayed quantity commits against its own instrument');
  await page.evaluate(() => { window.ctTicketFixture.quantityDelay = 1800; });
  await click(button('Usar Venta nivel 2 de A'));
  await wait(() => window.ctTicketFixture.pendingQuantities === 1);
  await page.evaluate(() => { window.ctTicketFixture.quantityDelay = 0; });
  await click(ticket.getByRole('button', { name: 'Limpiar', exact: true }));
  await click(button('Usar volumen de Compra nivel 1 de B'));
  await status.filter({ hasText: 'todavía no confirmó la carga anterior' }).waitFor();
  assert(await ticket.locator('#rc_select_2').inputValue() === 'BMA', 'Clearing a timed-out quantity does not allow another instrument to overwrite it');
  await wait(() => window.ctTicketFixture.pendingQuantities === 0);
  await wait(() => !document.querySelector('#MiniOrderForm #precio')?.value && !document.querySelector('#MiniOrderForm #cantidad')?.value);
  await click(button('Usar volumen de Compra nivel 1 de B'));
  await nativeTicket('GGAL', 49.9, 120);
  await click(sizeFrom('A'));
  await click(button('Usar último de B'));
  await click(button('Usar Venta nivel 2 de A'));
  await nativeTicket('BMA', 100.2, 2001);
  assert(await page.evaluate(() => window.ctNativeOrderSubmits) === 0 && (await book()).operations.length === 0, 'Book clicks only prepare drafts');
  await page.evaluate(() => { const s = mainStore.securityStore.securities.find(i => i.id === 'BMA'); s.book.askBook1 = 101.2; s.md.seq++; });
  await page.waitForFunction(() => document.querySelector('[aria-label="Usar Venta nivel 2 de A"]')?.textContent.includes('101,20'), null, { polling: 100, timeout: 10000 });
  assert(await label('Precio de entrada A').inputValue() === '100.2', 'Live book update does not move chosen entry');
  checks.push('Price and volume fill the exact level without sending. Native identity, rejected quantities, overlapping selections and manual ownership are verified');
  await label('Cantidad A').fill('100');
  await label('Precio de entrada A').fill('100'); await label('Ratio objetivo').fill('105');
  await click(fixBoth);
  await label('Cantidad B').fill('200');
  await page.evaluate(() => { const s = mainStore.securityStore.securities.find(i => i.id === 'BMA'); s.md.lst = 110; s.md.seq++; });
  await page.waitForFunction(() => document.querySelector('[aria-label="Usar último de A"]')?.textContent.includes('110,00'), null, { polling: 100 });
  assert(await label('Precio de entrada A').inputValue() === '100', 'Live updates preserve entry');
  assert((await marketRatio.innerText()) === '120,00%', 'Market ratio updates with the latest trade independently of chosen prices');
  checks.push('Default DDMM, auto sizing, depth, ask selection and frozen entry');
  await click(button('Abrir operación')); await button('Editar').waitFor();
  let saved = await book(); assert(saved.operations.length === 1 && saved.watch.length === 11, 'Record and watched pairs'); const id = saved.operations[0].id;
  assert(saved.operations[0].targetRatio === 2.05 && saved.operations[0].legs.every((leg, index) => leg.quantity === [100, 200][index]),
    'Canonical goal and both fixed quantities are saved');
  await click(button('2 · Abrir operación de ratio'));
  await monthlyHint.waitFor();
  assert(await goalMatches(125),
    'The opening tab restarts automatic targeting after saving a manual goal with the same pair');
  assert((await book()).operations[0].targetRatio === 2.05, 'Restarting the draft leaves the saved goal intact');
  await click(button('3 · Operaciones abiertas (1)'));
  assert((await page.locator('.ro-detail-ratio').innerText()).includes('Objetivo ≥ 105,00%'), 'Simple ratio monitoring shows the direction-derived condition');
  const closeDate = label('Fecha/hora del cierre · Argentina');
  assert(await closeDate.evaluate(element => {
    const age = Date.now() - Date.parse(element.value + ':00-03:00');
    return age >= 0 && age < 65_000;
  }), 'Closing defaults to the current date and minute in Argentina');
  await wait(() => document.querySelector('[aria-label="Precio cierre A"]')?.value === '110' &&
    document.querySelector('[aria-label="Precio cierre B"]')?.value === '50');
  assert(await label('Cantidad cierre A').inputValue() === '100' &&
    await label('Cantidad cierre B').inputValue() === '200' && await button('Registrar cierre').isEnabled(),
    'Closing defaults to all open quantities and the latest prices for both legs');
  checks.push('Closing proposes the current Argentina date and time, all open quantities and the latest prices');
  for (const width of [2048, 1920, 1440, 1024, 420]) {
    await page.setViewportSize({ width, height: 1000 });
    const layout = await page.locator('.ro-detail').evaluate(detail => {
      const rect = element => element.getBoundingClientRect();
      const [a, b] = detail.querySelectorAll('.ro-close-leg');
      const summary = detail.querySelector('.ro-pnl-lines'), position = detail.querySelector('.ro-detail-summary table');
      const fits = [...detail.querySelectorAll('.ro-close-leg :is(input,button)')].every(control => rect(control).right <= rect(detail).right && control.scrollWidth <= control.clientWidth);
      const quotesInRows = [a, b].every(leg => {
        const [bid, last, ask] = leg.querySelectorAll('.ro-close-quotes button');
        return bid?.firstElementChild?.textContent === 'Compra' &&
          last?.firstElementChild?.textContent === 'Último' && ask?.firstElementChild?.textContent === 'Venta' &&
          rect(bid).top === rect(last).top && rect(last).top === rect(ask).top &&
          rect(bid).right < rect(last).left && rect(last).right < rect(ask).left;
      });
      return { fits, quotesInRows, legsSideBySide: rect(a).right < rect(b).left, summarySideBySide: rect(summary).right < rect(position).left,
        contentWidth: rect(detail.querySelector('.ro-detail-summary')).width };
    });
    assert(layout.fits && layout.quotesInRows, 'Close fields fit and quotes run horizontally at ' + width);
    assert(layout.legsSideBySide === (layout.contentWidth >= 420), 'The closing legs reflow for the actual detail width at ' + width);
    assert(layout.summarySideBySide === (layout.contentWidth >= 660), 'The summary reflows for the actual detail width at ' + width);
    if (width === 2048) assert(layout.legsSideBySide && layout.summarySideBySide, 'Wide detail lays out both legs and both summary sections side by side');
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  checks.push('Close places Last between Bid and Ask on narrow and wide displays and lays out both legs and summaries side by side when space allows');
  const closeQuote = (source, leg) => page.getByRole('button', { name: new RegExp(`^Usar ${source} para el cierre ${leg}:`) });
  assert(await page.locator('.ro-close-book-side').count() === 2 &&
    (await closeQuote('Compra', 'A').getAttribute('class')).includes('ro-close-book-side') &&
    (await closeQuote('Venta', 'B').getAttribute('class')).includes('ro-close-book-side'), 'Close highlights Bid for long and Ask for short');
  await closeQuote('Compra', 'A').click(); await closeQuote('Último', 'B').click();
  assert(await label('Precio cierre A').inputValue() === '99.9' && await label('Precio cierre B').inputValue() === '50', 'Click copies each live quote into its own field');
  await page.evaluate(() => {
    const [a, b] = ['BMA', 'GGAL'].map(id => mainStore.securityStore.securities.find(i => i.id === id));
    a.md.bid = 98.75; a.md.seq++;
    b.md.ask = undefined; b.md.lst = 51; b.md.seq++;
  });
  await wait(() => document.querySelector('[aria-label^="Usar Compra para el cierre A:"]')?.textContent.includes('98,75') &&
    document.querySelector('[aria-label^="Usar Último para el cierre B:"]')?.textContent.includes('51,00') &&
    document.querySelector('[aria-label^="Usar Venta para el cierre B:"]')?.disabled);
  assert(await label('Precio cierre A').inputValue() === '99.9' && await label('Precio cierre B').inputValue() === '50', 'New quotes do not overwrite copied prices');
  assert(JSON.stringify((await book()).operations) === JSON.stringify(saved.operations), 'Quote buttons leave the ledger untouched');
  await page.evaluate(() => {
    const s = mainStore.securityStore.securities.find(i => i.id === 'GGAL');
    s.md.ask = 50.1; s.md.lst = 50; s.md.seq++;
  });
  await wait(() => document.querySelector('[aria-label^="Usar Venta para el cierre B:"]')?.disabled === false);
  await closeQuote('Venta', 'B').click(); await label('Precio cierre A').fill('110');
  checks.push('Close shows both live quotes and corresponding book sides, holds copied prices and disables missing quotes');
  await click(button('Cerrar 25%'));
  await wait(() => document.querySelector('.ro-operations-table')?.textContent.includes('Parcial'));
  saved = await book();
  assert(saved.operations[0].legs[0].exits[0].quantity === 25 && saved.operations[0].legs[0].exits[0].price === 110 &&
    saved.operations[0].legs[1].exits[0].price === 50.1, 'Partial close saves both manual and copied prices');
  await click(button('Editar'));
  assert((await label('Ratio de entrada A/B').innerText()) === '100,00%', 'The entry ratio uses the stored prices in edit');
  await label('Precio de entrada B').fill('40');
  assert(await label('Cantidad B').inputValue() === '200', 'Correcting a saved price preserves B even when it initially matches the formula');
  await label('Precio de entrada B').fill('50');
  const saveEdit = entryActions.getByRole('button', { name: 'Guardar cambios', exact: true });
  const cancelEdit = entryActions.getByRole('button', { name: 'Cancelar edición', exact: true });
  for (const width of [420, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await checkEntryActionsLayout(width, 'Ratio ≥ objetivo', width === 420 ? 'stacked' : 'right');
  }
  await checkControlColor(saveEdit);
  await checkControlColor(cancelEdit);
  await label('Comisión %').fill('0.75');
  await label('Ratio objetivo').press('Tab');
  assert(await focusIs(saveEdit), 'Tab from the ratio goal focuses Save in edit mode');
  await checkControlColor(saveEdit, 'focus', '.ct-ratio-ops');
  await page.keyboard.press('Tab');
  assert(await focusIs(cancelEdit), 'Tab from Save focuses Cancel in edit mode');
  await checkControlColor(cancelEdit, 'focus', '.ct-ratio-ops');
  await page.keyboard.press('Enter');
  await button('Editar').waitFor();
  assert(JSON.stringify((await book()).operations) === JSON.stringify(saved.operations), 'Cancel leaves the stored operation unchanged');
  await click(button('Editar'));
  await label('Comisión %').fill('0.5'); await click(saveEdit);
  await button('Editar').waitFor();
  saved = await book(); assert(saved.operations.length === 1 && saved.operations[0].id === id && saved.operations[0].legs[0].exits.length === 1 && saved.operations[0].commission === .5, 'Edit keeps identity and close');
  checks.push('Edit actions fit below ratio goal help at three widths. Tab reaches both, Cancel discards changes and Save retains history');
  const removeOpen = button('Eliminar');
  const removeDialog = page.getByRole('alertdialog', { name: '¿Eliminar la operación abierta?', exact: true });
  const cancelRemove = removeDialog.getByRole('button', { name: 'Cancelar', exact: true });
  const confirmRemove = removeDialog.getByRole('button', { name: 'Eliminar operación', exact: true });
  await removeOpen.press('Enter');
  await removeDialog.waitFor();
  assert(await removeDialog.getByRole('heading', { level: 2 }).isVisible(), 'Removal dialog has a level-two heading');
  assert(await focusIs(cancelRemove) && JSON.stringify(await book()) === JSON.stringify(saved), 'Open operation waits for confirmation with focus on Cancelar');
  assert(await removeDialog.locator('time').getAttribute('datetime') === saved.operations[0].openedAt, 'Confirmation identifies the opening time of the selected record');
  await checkControlColor(cancelRemove, 'focus');
  await checkControlColor(confirmRemove);
  await page.keyboard.press('Escape');
  await removeDialog.waitFor({ state: 'hidden' });
  assert(await focusIs(removeOpen) && JSON.stringify(await book()) === JSON.stringify(saved), 'Escape keeps the record and restores focus to Eliminar');
  await click(removeOpen);
  await click(cancelRemove);
  await removeDialog.waitFor({ state: 'hidden' });
  assert(JSON.stringify(await book()) === JSON.stringify(saved), 'Cancelar leaves the saved record unchanged');
  await click(removeOpen);
  await confirmRemove.press('Enter');
  const undoRemoval = button('Deshacer eliminación');
  await undoRemoval.and(page.locator(':focus')).waitFor();
  assert((await book()).operations.length === 0, 'Confirmed deletion');
  await undoRemoval.press('Enter'); await button('Editar').waitFor();
  assert((await book()).operations[0].id === id, 'Undo');
  const original = JSON.stringify((await book()).operations);
  await page.reload({ waitUntil: 'domcontentloaded' }); await page.getByRole('link', { name: 'Configuración' }).click(); await click(button('Ratios'));
  await button('Abrir operación').first().waitFor(); assert(JSON.stringify((await book()).operations) === original, 'Reload preserves records');
  checks.push('An open operation confirms deletion, handles Escape and Cancelar, and the undone record survives reload');
  await page.evaluate(() => { mainStore.profileStore.activeAccount = 'OTHER-DEMO'; });
  await wait(() => document.querySelectorAll('.ro-table-wrap tbody tr').length === 10);
  assert(await page.locator('.ro-table-wrap tr').filter({ hasText: 'SPY/GGAL' }).count() === 0, 'Account isolation');
  await page.evaluate(() => { mainStore.profileStore.activeAccount = 'DEMO-NO-BROKER'; });
  await wait(() => document.querySelectorAll('.ro-table-wrap tbody tr').length === 11); checks.push('Account switch clears old account, seeds defaults separately and restores original local book');
  const bond = page.locator('.ro-monitor-table tr').filter({ has: button('Invertir MEP AL30') }); await click(bond.getByRole('button', { name: 'Abrir operación' }));
  await checkOpeningActionsLayout('El P&L se mantiene separado por moneda.');
  assert(await label('DDMM A %').inputValue() === '0.01', 'Bond DDMM');
  assert(await label('Conversión para cantidades').count() === 0, 'Mixed currencies require no FX input');
  await wait(() => document.querySelector('[aria-label="Cantidad B"]').value === '100');
  await label('Cantidad A').fill('137'); assert(await label('Cantidad B').inputValue() === '137', 'B copies nominal quantity A');
  await label('Cantidad A').fill('250'); await label('Precio de entrada B').fill('55');
  assert(await label('Cantidad B').inputValue() === '250', 'Changing entry prices does not rebalance mixed-currency nominals');
  await wait(() => ['A', 'B'].every(leg => document.querySelector(`[aria-label="Usar último de ${leg}"]`)?.disabled === false));
  await click(button('Usar último de A'));
  await click(button('Usar último de B')); assert(await label('Cantidad B').inputValue() === '250', 'Quote selection retains copied nominals');
  await click(sizeFrom('B'));
  await quantityB.fill('137');
  assert(await quantityA.inputValue() === '137', 'Mixed currencies also copy the nominal quantity from B to A');
  await quantityB.fill('100');
  assert((await marketRatio.innerText()).includes('1.600,00'), 'Raw mixed currency market ratio');
  await monthlyHint.waitFor();
  assert(await goalMatches(1500), 'A mixed-currency pair shows the monthly mean as a raw ratio');
  await click(button('Abrir operación'));
  await button('Editar').nth(1).waitFor();
  saved = await book(); assert(saved.operations.length === 2 && saved.operations[1].legs[0].factor === .01 && saved.operations[1].legs[1].quantity === 100 && saved.operations[1].fx === 1, 'Bond units and equal nominal quantities');
  assert(saved.operations[1].targetRatio === 1500, 'The automatic mixed-currency goal is saved as a raw ratio');
  assert((await page.locator('.ro-operations-table').innerText()).includes('USD'), 'Separate monetary P&L');
  checks.push('Mixed currencies copy A nominals without FX or price rebalancing, retain factors and separate P&L');
  const mixedId = saved.operations[1].id;
  await page.evaluate(async id => {
    const values = await chrome.storage.local.get(null);
    for (const [key, value] of Object.entries(values)) if ([1, 2, 3, 4, 5, 6].includes(value?.schema) && value.operations.some(o => o.id === id)) {
      const old = value.operations.find(o => o.id === id); old.legs[1].quantity = 80; old.fx = 1600; value.revision = crypto.randomUUID(); await chrome.storage.local.set({ [key]: value });
    }
  }, mixedId);
  await wait(() => document.querySelector('.ro-operations-table')?.textContent.includes('100,00 / 80,00'));
  const mixedRow = page.locator('.ro-operations-table tr').filter({ has: page.getByLabel('Par AL30/AL30D', { exact: true }) });
  await click(mixedRow.getByRole('button', { name: 'Editar', exact: true }));
  assert(await label('Cantidad B').inputValue() === '80', 'Historical B quantity retained on edit');
  for (const width of [420, 1024, 1440]) {
    await page.setViewportSize({ width, height: 1000 });
    await checkEntryActionsLayout(width, 'El P&L se mantiene separado por moneda.', width === 420 ? 'stacked' : 'right');
  }
  await label('Comisión %').fill('0.25'); await click(button('Guardar cambios')); await mixedRow.getByRole('button', { name: 'Editar', exact: true }).waitFor();
  saved = await book(); assert(saved.operations[1].legs[1].quantity === 80 && saved.operations[1].fx === 1600, 'Unrelated correction does not rewrite historical sizing');
  await click(mixedRow.getByRole('button', { name: 'Editar', exact: true })); await label('Cantidad A').fill('120');
  assert(await label('Cantidad B').inputValue() === '120', 'Explicit A change synchronizes historical B');
  await click(button('Guardar cambios')); await mixedRow.getByRole('button', { name: 'Editar', exact: true }).waitFor();
  saved = await book(); assert(saved.operations[1].legs[0].quantity === 120 && saved.operations[1].legs[1].quantity === 120, 'Equal nominal correction saved');
  checks.push('Legacy unequal quantities survive other edits; changing A explicitly synchronizes B');
  await label('Precio cierre A').fill('80000'); await label('Precio cierre B').fill('50'); await click(button('Cerrar todo'));
  await wait(() => document.querySelector('.ro-operations-table')?.textContent.includes('Cerrada'));
  const closedRow = page.locator('.ro-operations-table tr').filter({ has: page.getByLabel('Par AL30/AL30D', { exact: true }) });
  await click(closedRow.getByRole('button', { name: 'Eliminar', exact: true })); await button('Deshacer eliminación').waitFor();
  assert((await book()).operations.length === 1, 'Closed history can be removed');
  await click(button('Deshacer eliminación')); await closedRow.waitFor(); assert((await book()).operations[1].legs[0].exits.length === 1, 'Closed history restored');
  checks.push('Closed-record cleanup and undo retain final exit history');
  await click(button('1 · Monitor'));
  await click(page.locator('.ro-monitor-table tr').filter({ hasText: 'BMA/GGAL' }).getByRole('button', { name: 'Abrir operación', exact: true }));
  await page.evaluate(() => { const s=mainStore.securityStore.securities.find(i=>i.id==='BMA'); mainStore.securityStore.securities.push({ ...s, id:'LOT10', symbolStr:'LOT10', refData:{ ...s.refData, totalAmountFactor:undefined, roundLot:10 } }); });
  await choose('Instrumento A', 'LOT10');
  await wait(() => document.querySelector('[aria-label="Cantidad A"]').min === '10' && Number(document.querySelector('[aria-label="Precio de entrada A"]').value) > 0);
  assert(await label('Lote mínimo').count() === 0, 'A missing factor cannot expose the published lot as editable');
  await label('Factor monetario por unidad').fill('1');
  const searchesBefore = await page.evaluate(() => window.ctTicketFixture.started.length);
  await click(button('Usar volumen de Venta nivel 2 de A'));
  assert(await label('Cantidad A').inputValue() === '100' && await page.evaluate(() => window.ctTicketFixture.started.length) === searchesBefore,
    'A level outside the published lot leaves the leg and ticket untouched');
  assert(await label('Cantidad A').evaluate(e=>!e.validity.stepMismatch&&e.checkValidity()), 'Default 100 is valid for a native lot of ten');
  await quantityA.fill('105');
  assert(await quantityA.evaluate(input => input.validity.stepMismatch) && await quantityB.inputValue() === '',
    'A base outside its native lot does not show a calculated quantity');
  await label('Cantidad A').fill('110'); await click(refreshSides);
  assert(await label('Cantidad A').evaluate(e=>e.checkValidity()), 'Another multiple of ten is valid');
  await click(sizeFrom('B'));
  await label('Factor monetario por unidad').fill('0.5');
  await label('Precio de entrada A').fill('100');
  await label('Precio de entrada B').fill('50');
  await quantityB.fill('227');
  assert(await quantityA.inputValue() === '230', 'Sizing from B uses A’s monetary factor and rounds A to its native lot');
  await click(button('Abrir operación'));
  const lotRow = page.locator('.ro-operations-table tr').filter({ has:page.getByLabel('Par LOT10/GGAL',{exact:true}) }); await lotRow.waitFor();
  assert(JSON.stringify((await book()).operations.find(o=>o.legs[0].instrument.symbol==='LOT10')?.legs.map(l => l.quantity)) === '[230,227]',
    'Both the rounded A quantity and the exact B quantity persist on opening');
  await click(lotRow.getByRole('button',{name:'Eliminar',exact:true}));
  await click(confirmRemove);
  await lotRow.waitFor({ state: 'hidden' });
  checks.push('Native lots greater than one accept and save valid multiples while rejecting nonmultiples');
  await button('1 · Monitor').click();
  await click(page.locator('.ro-monitor-table tr').filter({ hasText: 'BMA/GGAL' }).getByRole('button', { name: 'Abrir operación', exact: true }));
  await click(invert); await button('Abrir operación').click();
  const sideRows = page.locator('.ro-operations-table tr').filter({ has: page.getByLabel('Par BMA/GGAL', { exact: true }) });
  await wait(() => document.querySelectorAll('.ro-operations-table [aria-label="Par BMA/GGAL"]').length === 2);
  for (const [index, sides] of [[0, ['Long', 'Short']], [1, ['Short', 'Long']]]) {
    const chips = await sideRows.nth(index).locator('.ro-pair-chips>.ro-chip').evaluateAll(es => es.map(e => ({ ticker:e.querySelector('strong').textContent, side:e.querySelector('span').textContent, buy:e.classList.contains('buy'), sell:e.classList.contains('sell') })));
    assert(chips.length === 2 && chips.every((c,i) => c.ticker === ['BMA','GGAL'][i] && c.side === sides[i] && c.buy === (sides[i] === 'Long') && c.sell === (sides[i] === 'Short')), 'Operation chips preserve A/B order and identify the actual long/short legs');
  }
  const chipAlignment = await page.locator('.ro-operations-table tbody tr').evaluateAll(es => es.map(e => {
    const center = selector => { const r = e.querySelector(selector).getBoundingClientRect(); return r.y + r.height / 2; };
    return !/Abierta|Parcial|Cerrada/.test(e.querySelector('.ro-pair-cell').textContent) && !!e.querySelector('.ro-state') && Math.abs(center('.ro-pair-chips') - center('.ro-actions')) < 1;
  }));
  assert(chipAlignment.length && chipAlignment.every(Boolean), 'State has its own column and chips align vertically with row actions');
  checks.push('Operation pairs use green Long and red Short chips in both directions without changing A/B order; state is separate and chips centered');
  await click(button('1 · Monitor'));
  await click(button('Quitar par MEP AL30 vs DLR/SPOT'));
  await openPair();
  await choose('Instrumento A', 'AL30'); await choose('Instrumento B', 'AL30D');
  await page.getByLabel('Agregar referencia C', { exact: true }).check();
  await choose('Referencia C · ej. DLR/SPOT', 'Dólar oficial');
  await click(savePair);
  const comparison = page.locator('.ro-monitor-table tr').filter({ hasText: 'MEP AL30 vs DLR/SPOT' });
  await comparison.waitFor();
  await wait(() => [...document.querySelectorAll('.ro-monitor-table .ro-ratio .ct-opt-quote-value')].some(e => e.textContent === '1,75% (27,50)'));
  assert((await comparison.innerText()).includes('1.572,50'), 'The comparison shows native official spot alongside MEP bond prices');
  assert(await comparison.getByRole('button', { name: 'Abrir operación', exact: true }).isEnabled(), 'Valid A/B can open with a spot reference');
  assert((await book()).schema >= 2, 'Three-price monitor books reject legacy readers');
  await page.evaluate(() => { const s = mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_SPOT'); s.md.lst = 1600; s.md.seq++; });
  await wait(() => [...document.querySelectorAll('.ro-monitor-table tr')].some(e => e.textContent.includes('MEP AL30 vs DLR/SPOT') && e.querySelector('.ro-ratio .ct-opt-quote-value').textContent === '0,00% (0,00)'));
  const cclComparison = page.locator('.ro-monitor-table tr').filter({ hasText: 'CCL AL30 vs DLR/SPOT' });
  await wait(() => [...document.querySelectorAll('.ro-monitor-table tr')].some(e => e.textContent.includes('CCL AL30 vs DLR/SPOT') && e.querySelector('.ro-ratio .ct-opt-quote-value').textContent === '4,17% (66,67)'));
  assert(await cclComparison.getByRole('button', { name: 'Abrir operación', exact: true }).isEnabled(), 'CCL can also open with a spot reference');
  checks.push('MEP and CCL spreads refresh independently from the same official spot');
  await page.evaluate(() => mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_SPOT').md.refp = undefined);
  await wait(() => [...document.querySelectorAll('.ro-monitor-table tr')].filter(e => e.querySelector('strong')?.textContent.includes(' vs DLR/SPOT')).every(e => e.querySelector('.ro-daily').textContent === '—'));
  assert(await cclComparison.locator('.ro-ratio .ct-opt-quote-value').innerText() === '4,17% (66,67)', 'Missing C reference retains the CCL ratio');
  await page.evaluate(() => Object.assign(mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_SPOT').md, { refp: 1565, refdStr: '2020-01-01' }));
  await wait(() => [...document.querySelectorAll('.ro-monitor-table tr')].filter(e => e.querySelector('strong')?.textContent.includes(' vs DLR/SPOT')).every(e => e.querySelector('.ro-daily').title.includes('distintas')));
  checks.push('Missing or mismatched official daily references hide only the daily variation of both spreads');
  await page.evaluate(() => { const s = mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_SPOT'); s.md.lst = 0; s.md.seq++; });
  await wait(() => [...document.querySelectorAll('.ro-monitor-table tr')].filter(e => e.querySelector('strong')?.textContent.includes(' vs DLR/SPOT')).every(e => e.querySelector('.ro-ratio .ct-opt-quote-value').textContent === '—'));
  checks.push('A zero official quote never falls back to unnormalized MEP or CCL');
  await page.evaluate(() => mainStore.webSocketConnectionStatus = false);
  await wait(() => !!document.querySelector('.ro-issue')?.textContent.includes('desconectado'));
  await page.evaluate(() => { const s = mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_SPOT'); Object.assign(s.md, { lst: 1600, seq: 0, refdStr: mainStore.securityStore.securities.find(s => s.id === 'AL30').md.refdStr }); mainStore.webSocketConnectionStatus = true; });
  await wait(() => [...document.querySelectorAll('.ro-monitor-table tr')].some(e => e.textContent.includes('CCL AL30 vs DLR/SPOT') && e.querySelector('.ro-ratio .ct-opt-quote-value').textContent === '4,17% (66,67)'));
  assert(await comparison.locator('.ro-ratio .ct-opt-quote-value').innerText() === '0,00% (0,00)', 'MEP comparison restored after official reconnect');
  checks.push('Disconnect/reconnect preserves both saved comparisons and accepts a reset official quote sequence');
  checks.push('MEP/official spread, native spot updates, opening availability and schema compatibility');
  await page.evaluate(() => { const s = mainStore.securityStore.securities.find(s => s.id === 'AL30'); s.md.lst = 70000; s.md.seq++; });
  await wait(() => [...document.querySelectorAll('.ro-monitor-table tr')].some(e => e.textContent.includes('MEP AL30 vs DLR/SPOT') && e.querySelector('.ro-ratio .ct-opt-quote-value').textContent === '-12,50% (200,00)'));
  assert(await comparison.locator('.ro-ratio .ct-opt-quote-value').innerText() === '-12,50% (200,00)', 'Negative spread keeps its sign only in the percentage');
  checks.push('Reference C comparisons omit the plus sign, preserve the minus sign and include unsigned absolute quote differences');
  await page.evaluate(() => { const ss = mainStore.securityStore.securities; Object.assign(ss.find(s => s.id === 'AL30').md, { lst: 80000 }); ss.find(s => s.id === 'AL30').md.seq++; ss.find(s => s.id === 'rx_DDF_DLR_SPOT').md.lst = 1000; ss.find(s => s.id === 'rx_DDF_DLR_SPOT').md.seq++; });
  await wait(() => [...document.querySelectorAll('.ro-monitor-table .ro-ratio .ct-opt-quote-value')].some(e => e.textContent === '60,00% (600,00)'));
  await page.evaluate(() => { const ss = mainStore.securityStore.securities; ss.find(s => s.id === 'AL30').md.lst = 160000; ss.find(s => s.id === 'AL30').md.seq++; ss.find(s => s.id === 'rx_DDF_DLR_SPOT').md.lst = 2000; ss.find(s => s.id === 'rx_DDF_DLR_SPOT').md.seq++; });
  await wait(() => [...document.querySelectorAll('.ro-monitor-table .ro-ratio .ct-opt-quote-value')].some(e => e.textContent === '60,00% (1.200,00)'));
  checks.push('The absolute difference refreshes even when the normalized ratio remains unchanged');
  const rowIds = selector => page.locator(selector + ' tbody tr').evaluateAll(es => es.map(e => e.dataset.rowId));
  const originalOrder = (await book()).watch.map(p => p.id), originalRevision = (await book()).revision;
  const financialSnapshot = () => book().then(b => JSON.stringify([...b.operations].sort((a,b) => a.id.localeCompare(b.id))));
  const originalFinancial = await financialSnapshot();
  await click(button('Ordenar por Último A'));
  assert(await button('Ordenar por Último A').locator('..').getAttribute('aria-sort') === 'ascending', 'Header exposes ascending order');
  const visibleNumbers = () => page.locator('.ro-monitor-table tbody tr td:nth-child(2)').allTextContents().then(ts => ts.map(t => parseFloat(t.replace(/\./g,'').replace(',','.'))).filter(Number.isFinite));
  let numbers = await visibleNumbers(); assert(numbers.every((n,i) => !i || numbers[i-1] <= n), 'Monitor prices sort numerically ascending');
  await click(button('Ordenar por Último A')); numbers = await visibleNumbers();
  assert(numbers.every((n,i) => !i || numbers[i-1] >= n), 'Monitor prices sort numerically descending');
  assert((await book()).revision === originalRevision, 'Column sorting never writes the ledger');
  await wait(() => Object.entries(JSON.parse(localStorage.getItem('ct-demo-regression') || '{}'))
    .some(([key, value]) => key.startsWith('RatioMonitorSortV1:') && value?.column === 'a' && value.direction === 'desc'));
  await click(button('2 · Abrir operación de ratio')); await click(button('1 · Monitor'));
  assert(await button('Ordenar por Último A').locator('..').getAttribute('aria-sort') === 'descending',
    'The selected Monitor sort survives leaving and returning to the tab');
  await page.reload({waitUntil:'domcontentloaded'}); await page.getByRole('link',{name:'Configuración'}).click(); await click(button('Ratios'));
  await page.locator('.ro-monitor-table th[aria-sort="descending"]').filter({ has: button('Ordenar por Último A') }).waitFor();
  assert((await book()).revision === originalRevision, 'The Monitor reloads its saved sort independently of the trading register');
  checks.push('The Monitor saves the selected column and direction locally when navigating and reloading');
  await click(button('Ordenar por Último A')); assert(JSON.stringify(await rowIds('.ro-monitor-table')) === JSON.stringify(originalOrder), 'Third click restores saved manual order');
  await wait(() => [...document.querySelectorAll('.ro-monitor-table tbody tr td:nth-child(4)')]
    .filter(cell => cell.textContent.trim() !== '—').length === 2);
  for (let i=0;i<2;i++) {
    await click(button('Ordenar por Referencia C'));
    assert(await button('Ordenar por Referencia C').locator('..').getAttribute('aria-sort') === (i === 0 ? 'ascending' : 'descending'),
      'The reference column exposes both sort directions');
    await wait(() => {
      const values = [...document.querySelectorAll('.ro-monitor-table tbody tr td:nth-child(4)')].map(cell => cell.textContent.trim());
      return values.length > 2 && values.slice(0,2).every(value => value !== '—') && values.slice(2).every(value => value === '—');
    });
  }
  checks.push('Numeric ascending/descending sorting, accessible headers, missing values last and manual reset do not mutate saved records');
  await click(button('Ordenar por Par A/B'));
  await page.setViewportSize({width:1440,height:1400});
  await page.waitForFunction(()=>document.querySelector('.ro-monitor-table th[aria-sort=ascending] .ro-sort-button')?.textContent.includes('Par A/B'));
  const sortedMonitor = await rowIds('.ro-monitor-table'), expectedMonitor = [...sortedMonitor.slice(1), sortedMonitor[0]];
  await page.locator('.ro-monitor-table tbody tr').first().locator('.ro-row-handle').dragTo(
    page.locator('.ro-monitor-table tbody tr').last().locator('td').first(), { timeout: 12000 });
  await page.waitForFunction(id => document.querySelector('.ro-monitor-table tbody tr')?.dataset.rowId === id && document.querySelector('.ro-row-handle').getAttribute('aria-disabled') === 'false', expectedMonitor[0], {polling:100,timeout:10000});
  assert(JSON.stringify((await book()).watch.map(p => p.id)) === JSON.stringify(expectedMonitor), 'Real drag converts the visible sorted order to saved manual order');
  assert(await button('Ordenar por Par A/B').locator('..').getAttribute('aria-sort') === 'none', 'Drag switches back to manual mode');
  const keyboardId = expectedMonitor[0];
  await page.locator('.ro-monitor-table tbody tr').first().locator('.ro-row-handle').focus();
  await page.locator('.ro-monitor-table tbody tr').first().locator('.ro-row-handle').press('ArrowDown');
  await page.waitForFunction(id => document.querySelector('.ro-monitor-table tbody tr:nth-child(2)')?.dataset.rowId === id && document.querySelector('.ro-row-handle').getAttribute('aria-disabled') === 'false', keyboardId, {polling:100,timeout:10000});
  let keyboardOrder = (await book()).watch.map(p => p.id);
  assert(keyboardOrder[1] === keyboardId, 'Keyboard moves the focused row one slot');
  assert(await page.evaluate(id=>document.activeElement?.closest('tr')?.dataset.rowId===id,keyboardId), 'Keyboard focus survives the first save');
  await page.keyboard.press('ArrowDown');
  await page.waitForFunction(id=>document.querySelector('.ro-monitor-table tbody tr:nth-child(3)')?.dataset.rowId===id&&document.querySelector('.ro-row-handle').getAttribute('aria-disabled')==='false',keyboardId,{polling:100,timeout:10000});
  keyboardOrder=(await book()).watch.map(p=>p.id);
  assert(keyboardOrder[2]===keyboardId,'A second keyboard move works without refocusing');
  assert(await financialSnapshot() === originalFinancial, 'Monitor reordering leaves operation prices, fees and history intact');
  await page.reload({waitUntil:'domcontentloaded'}); await page.getByRole('link',{name:'Configuración'}).click(); await click(button('Ratios'));
  await wait(() => !!document.querySelector('.ro-row-handle') && document.querySelector('.ro-row-handle').getAttribute('aria-disabled') === 'false');
  assert(JSON.stringify(await rowIds('.ro-monitor-table')) === JSON.stringify(keyboardOrder), 'Manual monitor order survives reload');
  checks.push('Real drag from sorted view and keyboard ordering persist by account without changing operation data');
  const lastAHeader = button('Ordenar por Último A');
  const sortedColumnVisibility = monitorColumns.getByRole('checkbox', { name: 'Último A', exact: true });
  await click(lastAHeader);
  await button('Configurar Monitor').click();
  await sortedColumnVisibility.uncheck();
  await lastAHeader.waitFor({ state: 'hidden' });
  await page.keyboard.press('Escape');
  const movedWhileHidden = page.locator('.ro-monitor-table tbody tr').first();
  const movedWhileHiddenId = await movedWhileHidden.getAttribute('data-row-id');
  await movedWhileHidden.locator('.ro-row-handle').press('ArrowDown');
  await wait(id => document.querySelector('.ro-monitor-table tbody tr:nth-child(2)')?.dataset.rowId === id, movedWhileHiddenId);
  await button('Configurar Monitor').click();
  await sortedColumnVisibility.check();
  await lastAHeader.locator('..').and(page.locator('th[aria-sort="ascending"]')).waitFor();
  await page.keyboard.press('Escape');
  await click(button('Orden manual'));
  checks.push('Moving a row in the manual projection keeps the chosen sort of a hidden column');
  await click(page.getByRole('button',{name:/^3 · Operaciones abiertas/})); await click(button('Todas'));
  await page.getByLabel('Moneda para ordenar P&L',{exact:true}).selectOption('USD');
  await click(button('Ordenar por Neto total'));
  const mixedOperation = (await book()).operations.find(o => o.legs[1].instrument.currency === 'USD');
  assert((await rowIds('.ro-operations-table'))[0] === mixedOperation.id, 'P&L sorting uses only the selected currency, placing other currencies last');
  assert((await button('Ordenar por Neto total').getAttribute('title')).includes('USD'), 'Money sort describes its currency');
  const sortedOperations = await rowIds('.ro-operations-table'), expectedOperations = [...sortedOperations.slice(1), sortedOperations[0]];
  await page.locator('.ro-operations-table tbody tr').first().locator('.ro-row-handle').dragTo(
    page.locator('.ro-operations-table tbody tr').last().locator('td').first(), { timeout: 12000 });
  await page.waitForFunction(id => document.querySelector('.ro-operations-table tbody tr')?.dataset.rowId === id && document.querySelector('.ro-row-handle').getAttribute('aria-disabled') === 'false', expectedOperations[0], {polling:100,timeout:10000});
  assert(JSON.stringify((await book()).operations.map(o => o.id)) === JSON.stringify(expectedOperations), 'Operation drag saves the projected order');
  const closedId = mixedOperation.id, closedIndex = expectedOperations.indexOf(closedId);
  await click(button('Abiertas'));
  const firstOpenId = (await rowIds('.ro-operations-table'))[0];
  await page.locator('.ro-operations-table tbody tr').first().locator('.ro-row-handle').press('ArrowDown');
  await page.waitForFunction(id => document.querySelector('.ro-operations-table tbody tr:nth-child(2)')?.dataset.rowId === id && document.querySelector('.ro-row-handle').getAttribute('aria-disabled') === 'false', firstOpenId, {polling:100,timeout:10000});
  assert((await rowIds('.ro-operations-table'))[1] === firstOpenId && (await book()).operations[closedIndex].id === closedId, 'Filtered keyboard reorder preserves hidden closed-record slots');
  assert(await financialSnapshot() === originalFinancial, 'Operation reordering preserves all financial fields and close history');
  checks.push('Operation ordering separates currencies, supports drag and keyboard, and preserves hidden records and accounting');
  await page.locator('.ro-operations-table tbody tr').first().locator('.ro-pair-chips').click({force:true});
  assert(await page.locator('.ro-operations-table tr.ro-selected').count() === 1 && await page.locator('.ro-detail').count() === 1, 'Clicking a row selects it and opens its detail');
  const theme = await page.evaluate(() => document.documentElement.dataset.theme === 'dma_day' ? 'light' : 'dark');
  await page.locator(`.ct-free-settings-panel[data-color-scheme="${theme}"]`).waitFor();
  const styles = await page.evaluate(()=>{const table=document.querySelector('.ro-operations-table'),header=getComputedStyle(table.querySelector('th')),even=getComputedStyle(table.querySelector('tbody tr:nth-child(2)')),selected=getComputedStyle(table.querySelector('tr.ro-selected'));return{head:header.backgroundColor,weight:header.fontWeight,sticky:header.position,even:even.backgroundColor,selected:selected.backgroundColor};});
  assert(styles.head !== 'rgba(0, 0, 0, 0)' && styles.weight === '700' && styles.sticky === 'sticky' && styles.even !== styles.head && styles.selected !== styles.head, 'Styled headers, stripes and selected row remain distinct in '+theme);
  await page.reload({waitUntil:'domcontentloaded'}); await page.getByRole('link',{name:'Configuración'}).click(); await click(button('Ratios'));
  await wait(()=>!!document.querySelector('.ro-row-handle')&&document.querySelector('.ro-row-handle').getAttribute('aria-disabled') === 'false');
  await click(page.getByRole('button',{name:/^3 · Operaciones abiertas/})); await click(button('Todas'));
  assert(JSON.stringify(await rowIds('.ro-operations-table')) === JSON.stringify((await book()).operations.map(o=>o.id)), 'Manual operation order survives reload');
  checks.push('Distinct headers and selected rows retain operation detail and manual order after reload in ' + theme);
  await page.evaluate(()=>{
    const original=chrome.storage.local.set; window.__gridOriginalSet=original;
    chrome.storage.local.set=async values=>{if(Object.keys(values).some(k=>k.startsWith('RatioOperationsV1:')))await new Promise(resolve=>window.__gridReleaseSave=resolve);return original.call(chrome.storage.local,values);};
  });
  try {
    await page.locator('.ro-operations-table tbody tr').first().locator('.ro-row-handle').press('ArrowDown');
    await wait(()=>typeof window.__gridReleaseSave==='function');
    await click(button('Ordenar por Par / sentido'));
    await page.evaluate(()=>window.__gridReleaseSave());
    await wait(()=>document.querySelector('.ro-row-handle').getAttribute('aria-disabled')==='false');
    assert(await button('Ordenar por Par / sentido').locator('..').getAttribute('aria-sort')==='ascending','A newer column sort survives an earlier reorder save completing');
    assert(await financialSnapshot()===originalFinancial,'Delayed reorder does not alter financial records');
  } finally {
    await page.evaluate(()=>{chrome.storage.local.set=window.__gridOriginalSet;window.__gridReleaseSave?.();delete window.__gridOriginalSet;delete window.__gridReleaseSave;});
  }
  checks.push('Repeated keyboard movement retains focus and a later sort choice wins over pending saves');
  const staleRows=await rowIds('.ro-operations-table'),transfer=await page.evaluateHandle(()=>new DataTransfer());
  await page.locator('.ro-operations-table tbody tr').first().locator('.ro-row-handle').dispatchEvent('dragstart',{dataTransfer:transfer});
  await page.evaluate(async()=>{const values=await chrome.storage.local.get(null);for(const [key,value] of Object.entries(values))if(key.startsWith('RatioOperationsV1:'))await chrome.storage.local.set({[key]:{...value,revision:crypto.randomUUID()}});});
  await finishAnimations();
  const beforeRejected=(await book()).operations.map(o=>o.id);
  await page.locator('.ro-operations-table tbody tr').last().dispatchEvent('drop',{dataTransfer:transfer});
  await wait(()=>document.querySelector('.ro-issue')?.textContent.includes('grilla cambió'));
  assert(JSON.stringify((await book()).operations.map(o=>o.id))===JSON.stringify(beforeRejected)&&await financialSnapshot()===originalFinancial&&staleRows.length===beforeRejected.length,'Concurrent revision changes reject stale drag without overwriting records');
  await transfer.dispose();
  checks.push('Stale drag after another writer changes the revision is rejected without data loss');

  await click(page.getByRole('button',{name:/^1 · Monitor/}));
  const columnsLedger = JSON.stringify(await book());
  const monitorColumnsButton = button('Configurar Monitor');
  const monitorPicker = page.getByRole('dialog', { name: 'Configurar Monitor', exact: true });
  await click(button('Ordenar por Último A'));
  await monitorColumnsButton.press('Enter');
  await page.evaluate(() => {
    const write = chrome.storage.local.set;
    chrome.storage.local.set = async values => {
      if (Object.keys(values).some(key => key.startsWith('RatioGridColumnsV1:') && key.endsWith(':monitor'))) {
        chrome.storage.local.set = write;
        await new Promise(resolve => { window.finishMonitorColumnsSave = resolve; });
      }
      return write(values);
    };
  });
  const lastAColumn = monitorPicker.getByLabel('Último A', { exact: true });
  await lastAColumn.press('Space');
  await wait(() => typeof window.finishMonitorColumnsSave === 'function');
  assert(await lastAColumn.isDisabled(), 'Column controls wait for the pending save');
  await page.evaluate(() => { window.finishMonitorColumnsSave(); delete window.finishMonitorColumnsSave; });
  await wait(() => {
    const input = document.querySelector('.ro-column-popover input');
    return input === document.activeElement && !input.disabled && !input.checked;
  });
  await wait(()=>!document.querySelector('.ro-monitor-table [aria-label="Ordenar por Último A"]'));
  await wait(()=>document.querySelector('.ro-manual-order')?.disabled);
  assert(await button('Orden manual').isDisabled(),'Hiding the sorted column clears its invisible sort');
  await page.keyboard.press('Escape');
  await monitorPicker.waitFor({state:'hidden'});
  await click(page.getByRole('button',{name:/^3 · Operaciones abiertas/}));
  const operationPicker=page.locator('.ro-columns');
  await click(operationPicker.locator('summary'));
  await operationPicker.getByLabel('Realizado',{exact:true}).uncheck();
  await wait(()=>!document.querySelector('.ro-operations-table [aria-label="Ordenar por Realizado"]'));
  await wait(()=>document.querySelector('.ro-column-options button')?.disabled===false);
  await click(operationPicker.locator('summary'));
  await page.reload({waitUntil:'domcontentloaded'}); await page.getByRole('link',{name:'Configuración'}).click();await click(button('Ratios'));
  await wait(()=>!!document.querySelector('.ro-row-handle')&&document.querySelector('.ro-row-handle').getAttribute('aria-disabled')==='false');
  await wait(()=>!document.querySelector('.ro-monitor-table [aria-label="Ordenar por Último A"]'));
  assert(await button('Ordenar por Realizado').count()===0,'Only the active grid is rendered');
  await click(page.getByRole('button',{name:/^3 · Operaciones abiertas/}));
  await wait(()=>!document.querySelector('.ro-operations-table [aria-label="Ordenar por Realizado"]'));
  assert(await button('Ordenar por Últ. valor').count()===1,'Update time is available in operations');
  await click(page.locator('.ro-columns summary'));await click(button('Restablecer columnas'));await click(page.locator('.ro-columns summary'));
  await click(page.getByRole('button',{name:/^1 · Monitor/}));
  assert(await button('Ordenar por Último A').count()===0,'Restoring operations does not change monitor preferences');
  await monitorColumnsButton.click();
  await monitorPicker.getByRole('button',{name:'Restablecer columnas'}).click();
  await monitorColumnsButton.click();
  await wait(()=>!!document.querySelector('.ro-monitor-table [aria-label="Ordenar por Último A"]'));
  assert(JSON.stringify(await book())===columnsLedger,'Column preferences do not write the financial ledger');
  checks.push('Independent column preferences preserve keyboard focus on save, persist across reload, reset separately and clear hidden sorts without ledger changes');
  const timed=await page.evaluate(async()=>{
    const v=await chrome.storage.local.get(null),b=Object.entries(v).find(([k])=>k.startsWith('RatioOperationsV1:'))[1],p=b.watch.find(p=>p.c),at=Date.now()-600000;
    const ids=[p.a.id,p.b.id,p.c.id];
    window.__ratioClockBackup=ids.map(id=>{const s=mainStore.securityStore.securities.find(s=>s.id===id);const previous={...s.md};s.md.lstdStr=new Date(at).toISOString();s.md.seq++;return {id,md:previous};});
    return {id:p.id,c:p.c.id,at};
  });
  const clock=at=>new Date(at).toLocaleTimeString('es-AR',{timeZone:'America/Argentina/Buenos_Aires',hourCycle:'h23'});
  await wait(({id,time})=>document.querySelector('.ro-monitor-table tr[data-row-id="'+id+'"] .ro-updated')?.textContent===time,{id:timed.id,time:clock(timed.at)});
  await page.evaluate(({id,at})=>{const s=mainStore.securityStore.securities.find(s=>s.id===id);s.md.lstdStr=new Date(at+300000).toISOString();s.md.lst+=1;s.md.seq++;},{id:timed.c,at:timed.at});
  await wait(({id,time})=>document.querySelector('.ro-monitor-table tr[data-row-id="'+id+'"] .ro-updated')?.textContent===time,{id:timed.id,time:clock(timed.at+300000)});
  await page.evaluate(id=>{const s=mainStore.securityStore.securities.find(s=>s.id===id);s.md.lst+=1;s.md.lstdStr=undefined;s.md.seq++;},timed.c);
  await wait(id=>document.querySelector('.ro-monitor-table tr[data-row-id="'+id+'"] .ro-updated')?.textContent==='—',timed.id);
  await page.evaluate(()=>{for(const b of window.__ratioClockBackup){const s=mainStore.securityStore.securities.find(s=>s.id===b.id);s.md={...b.md,seq:Math.max(s.md.seq,b.md.seq)+1};}delete window.__ratioClockBackup;});
  checks.push('Latest value uses actual A/B/C market times, updates with C and shows a missing time for a new price');
  for(const view of [1,3]){
    await click(page.getByRole('button',{name:view===1?/^1 · Monitor/:/^3 · Operaciones abiertas/}));
    const gap=await page.locator('.ro-grid-wrap').evaluate(el=>{const a=el.getBoundingClientRect(),b=el.querySelector('table').getBoundingClientRect();return a.right-b.right;});
    assert(gap<=2,'No reserved empty scrollbar gutter at the right of grid '+view);
  }
  checks.push('Both grids end at the actions column without a reserved scrollbar strip');
  await click(button('1 · Monitor'));
  await click(page.locator('.ro-monitor-table tr').filter({has:button('Invertir BMA/GGAL')}).getByRole('button',{name:'Abrir operación',exact:true}));
  await label('Cantidad A').fill('100'); await label('Precio de entrada A').fill('100'); await label('Precio de entrada B').fill('50');
  await click(button('Abrir operación')); await button('Registrar cierre').waitFor();
  assert(await page.locator('.ro-detail-heading').getByRole('heading', { level: 2 }).isVisible()
    && await page.getByRole('heading', { name: 'Registrar cierre', exact: true, level: 3 }).isVisible(),
  'The close heading is nested under the operation detail heading');
  const dateFit = await label('Fecha/hora del cierre · Argentina').evaluate(input => {
    const probe = input.cloneNode();
    probe.style.cssText = 'position:fixed;visibility:hidden;width:max-content';
    input.parentElement.append(probe);
    const nativeWidth = probe.getBoundingClientRect().width;
    probe.remove();
    const width = input.getBoundingClientRect().width;
    const form = input.closest('.ro-close-form');
    return { width, nativeWidth, fits: input.getBoundingClientRect().right <= form.getBoundingClientRect().right };
  });
  assert(dateFit.width >= dateFit.nativeWidth && dateFit.fits,
    'The native close date fits all its locale segments inside the detail at 1440 px: ' + JSON.stringify(dateFit));
  const manualId=(await book()).operations.at(-1).id;
  const manual=async()=> (await book()).operations.find(o=>o.id===manualId);
  await label('Cantidad cierre A').fill('25');
  assert(await label('Cantidad cierre B').inputValue()==='50','A calculates B using the open proportion');
  await label('Cantidad cierre B').fill('60');
  assert(await label('Cantidad cierre A').inputValue()==='30','B becomes the editable source and recalculates A');
  await label('Precio cierre A').fill('110');await label('Precio cierre B').fill('45');
  assert(await label('Cantidad cierre A').inputValue()==='30','Changing exit prices does not resize quantities');
  const beforeInvalid=JSON.stringify(await manual());
  for(const amount of ['101','0','1.5','']){
    await label('Cantidad cierre A').fill(amount);
    assert(await button('Registrar cierre').isDisabled(),'Invalid nominal close blocked: '+amount);
    assert(JSON.stringify(await manual())===beforeInvalid,'Invalid input never changes the journal');
  }
  await label('Cantidad cierre A').fill('25');await click(button('Registrar cierre'));
  await page.waitForFunction(id=>{const values=JSON.parse(localStorage.getItem('ct-demo-regression')||'{}');const o=Object.values(values).flatMap(b=>b?.operations||[]).find(o=>o.id===id);return JSON.stringify(o?.legs.map(l=>l.exits.map(e=>e.quantity)))==='[[25],[50]]';},manualId,{polling:100,timeout:10000});
  let manualRecord=await manual();
  assert(manualRecord.legs[0].exits[0].quantity===25&&manualRecord.legs[1].exits[0].quantity===50&&manualRecord.legs[0].exits[0].price===110,'Nominal close saves both quantities and actual prices');
  await wait(()=>document.querySelector('[aria-label="Cantidad cierre A"]')?.value==='75'&&document.querySelector('[aria-label="Cantidad cierre B"]')?.value==='150');
  await label('Cantidad cierre B').fill('30');
  assert(await label('Cantidad cierre A').inputValue()==='15','Next close sizes against remaining 75/150');
  await click(button('Registrar cierre'));
  await page.waitForFunction(id=>{const values=JSON.parse(localStorage.getItem('ct-demo-regression')||'{}');const o=Object.values(values).flatMap(b=>b?.operations||[]).find(o=>o.id===id);return JSON.stringify(o?.legs.map(l=>l.exits.map(e=>e.quantity)))==='[[25,15],[50,30]]';},manualId,{polling:100,timeout:10000});
  manualRecord=await manual();
  assert(JSON.stringify(manualRecord.legs.map(l=>l.exits.map(e=>e.quantity)))==='[[25,15],[50,30]]','Repeated A/B closes keep both exit histories');
  const manualSnapshot=JSON.stringify(manualRecord);
  await page.reload({waitUntil:'domcontentloaded'});await page.getByRole('link',{name:'Configuración'}).click();await click(button('Ratios'));
  await wait(()=>!!document.querySelector('.ro-row-handle')&&document.querySelector('.ro-row-handle').getAttribute('aria-disabled')==='false');
  await click(page.getByRole('button',{name:/^3 · Operaciones abiertas/}));await click(button('Todas'));
  await click(page.locator('.ro-operations-table tr[data-row-id="'+manualId+'"]').getByRole('button',{name:'Detalle',exact:true}));
  assert(JSON.stringify(await manual())===manualSnapshot,'Manual close history survives reload');
  await label('Precio cierre A').fill('110');await label('Precio cierre B').fill('45');
  checks.push('Nominal closes from either leg use remaining quantities, ignore price changes, reject invalid sizes and persist both histories');
  await label('Cantidad cierre B').fill('20');
  await page.evaluate(async id => {
    const values = await chrome.storage.local.get(null);
    for (const [key, value] of Object.entries(values)) {
      const operation = value?.operations?.find(o => o.id === id);
      if (!operation) continue;
      operation.targetRatio = (operation.targetRatio ?? 1) + 0.1;
      await chrome.storage.local.set({ [key]: { ...value, revision: crypto.randomUUID() } });
    }
  }, manualId);
  await wait(()=>document.querySelector('.ro-close-issue')?.textContent.includes('operación cambió'));
  assert(await button('Registrar cierre').isDisabled() && await button('Cerrar todo').isDisabled() &&
    await label('Cantidad cierre B').inputValue() === '20', 'An external edit keeps the old close visible and blocks registration');
  await click(button('Actualizar datos del cierre'));
  await label('Precio cierre A').fill('110'); await label('Precio cierre B').fill('45');
  await label('Cantidad cierre A').fill('60');assert(await label('Cantidad cierre B').inputValue()==='120','Full remaining source takes the exact other remainder');
  await click(button('Registrar cierre'));
  await wait(()=>!document.querySelector('[aria-label="Cantidad cierre A"]'));
  manualRecord=await manual();assert(JSON.stringify(manualRecord.legs.map(l=>l.exits.map(e=>e.quantity)))==='[[25,15,60],[50,30,120]]','Manual full close keeps all earlier exits');
  checks.push('Stale nominal close drafts require a fresh quantity; a full nominal close takes both exact remainders');
  await click(button('1 · Monitor'));
  const openLotOperation = page.locator('.ro-monitor-table tr').filter({has:button('Invertir BMA/GGAL')}).getByRole('button',{name:'Abrir operación',exact:true});
  await openLotOperation.press('Enter');
  await page.getByRole('form', { name: 'Abrir operación de ratio', exact: true }).waitFor();
  await page.evaluate(()=>{const s=mainStore.securityStore.securities.find(s=>s.id==='BMA');if(!mainStore.securityStore.securities.some(s=>s.id==='LOT10'))mainStore.securityStore.securities.push({...s,id:'LOT10',symbolStr:'LOT10',refData:{...s.refData,roundLot:10}});});
  await choose('Instrumento A','LOT10');await label('Cantidad A').fill('100');await label('Precio de entrada A').fill('100');await label('Precio de entrada B').fill('50');await click(button('Abrir operación'));await button('Registrar cierre').waitFor();
  const lotCloseId=(await book()).operations.at(-1).id;
  await label('Precio cierre A').fill('110');await label('Precio cierre B').fill('45');
  assert(await label('Cantidad cierre A').getAttribute('step')==='10','Close input respects the stored lot');
  await label('Cantidad cierre A').fill('25');assert(await button('Registrar cierre').isDisabled(),'Source lot violation rejected');
  await label('Cantidad cierre B').fill('1');assert(await button('Registrar cierre').isDisabled(),'A close below one automatic lot is rejected');
  await label('Cantidad cierre B').fill('60');await wait(()=>document.querySelector('[aria-label="Cantidad cierre A"]')?.value==='30');assert(await label('Cantidad cierre A').inputValue()==='30','Automatic lot rounding from B');
  await click(button('Registrar cierre'));
  await page.waitForFunction(id=>{const values=JSON.parse(localStorage.getItem('ct-demo-regression')||'{}');const o=Object.values(values).flatMap(b=>b?.operations||[]).find(o=>o.id===id);return JSON.stringify(o?.legs.map(l=>l.exits.map(e=>e.quantity)))==='[[30],[60]]';},lotCloseId,{polling:100,timeout:10000});
  assert(JSON.stringify((await book()).operations.find(o=>o.id===lotCloseId).legs.map(l=>l.exits[0].quantity))==='[30,60]','Lot-aligned nominal quantities are saved');
  await label('Cantidad cierre A').fill('10');
  await page.evaluate(()=>{mainStore.profileStore.activeAccount='OTHER-DEMO';});
  await wait(()=>!document.querySelector('[aria-label="Cantidad cierre A"]')&&document.querySelectorAll('.ro-monitor-table tbody tr').length===10);
  await page.evaluate(()=>{mainStore.profileStore.activeAccount='DEMO-NO-BROKER';});
  await wait(()=>document.querySelectorAll('.ro-monitor-table tbody tr').length===11);
  await click(page.getByRole('button',{name:/^3 · Operaciones abiertas/}));await click(button('Todas'));
  await click(page.locator('.ro-operations-table tr[data-row-id="'+lotCloseId+'"]').getByRole('button',{name:'Detalle',exact:true}));
  assert(await label('Cantidad cierre A').inputValue()==='70'&&await label('Cantidad cierre B').inputValue()==='140','Returning to an account proposes its current remainders');
  checks.push('Nominal close inputs enforce source and automatic lots and clear drafts on account changes');
  const reviewOpen=async (pair,pa,pb)=>{
    await click(button('1 · Monitor'));
    await click(page.locator('.ro-monitor-table tr').filter({has:button('Invertir '+pair)}).getByRole('button',{name:'Abrir operación',exact:true}));
    await label('Cantidad A').fill('100');await label('Precio de entrada A').fill(pa);await label('Precio de entrada B').fill(pb);
    await finishAnimations();
    await button('Abrir operación').click();
    await button('Registrar cierre').waitFor();
    return (await book()).operations.at(-1).id;
  };
  const reviewRecord=async id=>(await book()).operations.find(o=>o.id===id);
  const reviewWaitHistory=async(id,expected)=>page.waitForFunction(({id,expected})=>{
    const values=JSON.parse(localStorage.getItem('ct-demo-regression')||'{}'),o=Object.values(values).flatMap(b=>b?.operations||[]).find(o=>o.id===id);
    return JSON.stringify(o?.legs.map(l=>l.exits.map(e=>e.quantity)))===expected;
  },{id,expected:JSON.stringify(expected)},{polling:100,timeout:10000});
  const reviewHoldLock=async id=>page.evaluate(async id=>{
    const values=await chrome.storage.local.get(null),key=Object.entries(values).find(([,v])=>v?.operations?.some(o=>o.id===id))?.[0];
    if(!key)throw Error('Missing fixture journal');
    await new Promise(held=>{void navigator.locks.request(key,()=>new Promise(release=>{window.__qaReleaseNominalLock=release;held();}));});
    return key;
  },id);
  const reviewReleaseLock=async()=>page.evaluate(()=>{window.__qaReleaseNominalLock?.();delete window.__qaReleaseNominalLock;});
  const reviewWaitLock=async(key,queued)=>page.waitForFunction(async({key,queued})=>{
    const {held,pending}=await navigator.locks.query();
    return pending.filter(lock=>lock.name===key).length===(queued?1:0)&&held.some(lock=>lock.name===key)===queued;
  },{key,queued});
  const currencyCloseId=await reviewOpen('MEP AL30','80000','50');
  await label('Precio cierre A').fill('81000');await label('Precio cierre B').fill('49');await label('Cantidad cierre B').fill('40');
  assert(await label('Cantidad cierre A').inputValue()==='40','Mixed currency nominal close copies equal open quantities without FX');
  await click(button('Registrar cierre'));await reviewWaitHistory(currencyCloseId,[[40],[40]]);
  const realizedRow=page.locator('.ro-pnl-lines>div').filter({has:page.getByText('Realizado neto',{exact:true})});
  await wait(()=>[...document.querySelectorAll('.ro-pnl-lines>div')].some(e=>e.textContent.includes('Realizado neto')&&e.textContent.includes('393,56')&&e.textContent.includes('0,40')));
  const realizedBeforeMarket=await realizedRow.innerText();
  await page.evaluate(()=>{const ss=mainStore.securityStore.securities;for(const [id,last] of [['AL30',82000],['AL30D',48]]){const s=ss.find(s=>s.id===id);s.md.lst=last;s.md.seq++;}});
  await wait(()=>[...document.querySelectorAll('.ro-pnl-lines>div')].some(e=>e.textContent.includes('Remanente neto')&&e.textContent.includes('1.190,28')&&e.textContent.includes('1,19')));
  assert(await realizedRow.innerText()===realizedBeforeMarket,'Native factors and DDMM produce separately frozen realized ARS/USD P&L');
  await page.evaluate(async id=>{const values=await chrome.storage.local.get(null);for(const [key,value] of Object.entries(values))if(value?.operations?.some(o=>o.id===id)){value.operations.find(o=>o.id===id).legs[1].quantity=80;await chrome.storage.local.set({[key]:{...value,revision:crypto.randomUUID()}});}},currencyCloseId);
  await wait(()=>document.querySelector('.ro-detail')?.textContent.includes('40,00 / 80,00'));
  await label('Cantidad cierre B').fill('20');assert(await label('Cantidad cierre A').inputValue()==='30','Legacy mixed currencies retain the actual remaining proportion 60/40');
  await click(button('Registrar cierre'));await reviewWaitHistory(currencyCloseId,[[40,30],[40,20]]);
  await label('Cantidad cierre A').fill('30');assert(await label('Cantidad cierre B').inputValue()==='20','Completing a legacy source takes its exact other remainder');
  await click(button('Registrar cierre'));await reviewWaitHistory(currencyCloseId,[[40,30,30],[40,20,20]]);
  checks.push('Mixed-currency nominal closes preserve native factors, DDMM, frozen currency-separated P&L and legacy unequal remainders');
  const oneLegId=await reviewOpen('BMA/GGAL','100','50');
  await page.evaluate(async id=>{const values=await chrome.storage.local.get(null);for(const [key,value] of Object.entries(values))if(value?.operations?.some(o=>o.id===id)){value.operations.find(o=>o.id===id).legs[1].exits=[{quantity:200,price:45,at:new Date().toISOString()}];await chrome.storage.local.set({[key]:{...value,revision:crypto.randomUUID()}});}},oneLegId);
  await wait(()=>document.querySelector('[aria-label="Cantidad cierre B"]')?.disabled);
  await label('Precio cierre A').fill('110');
  await label('Cantidad cierre A').fill('25');assert(await label('Cantidad cierre B').inputValue()==='0','Already-closed counterpart stays at zero and cannot be edited');
  await click(button('Registrar cierre'));await reviewWaitHistory(oneLegId,[[25],[200]]);
  await label('Cantidad cierre A').fill('75');await click(button('Registrar cierre'));await reviewWaitHistory(oneLegId,[[25,75],[200]]);
  checks.push('A historical position with one closed leg finishes without duplicating that leg exit or fees');
  const revisionCloseId=await reviewOpen('BMA/GGAL','100','50');
  await label('Precio cierre A').fill('110');await label('Precio cierre B').fill('45');await label('Cantidad cierre A').fill('25');
  const beforeRejectedClose=JSON.stringify(await reviewRecord(revisionCloseId));
  const revisionLock=await reviewHoldLock(revisionCloseId);
  try{
    await click(button('Registrar cierre'));
    await reviewWaitLock(revisionLock,true);
    await page.evaluate(async id=>{const values=await chrome.storage.local.get(null);for(const [key,value] of Object.entries(values))if(value?.operations?.some(o=>o.id===id))await chrome.storage.local.set({[key]:{...value,revision:crypto.randomUUID()}});},revisionCloseId);
    await reviewReleaseLock();
    await wait(()=>document.querySelector('.ro-issue')?.textContent.includes('Otra pestaña'));
    assert(JSON.stringify(await reviewRecord(revisionCloseId))===beforeRejectedClose,'A revision change while awaiting the lock does not append exits');
  }finally{await reviewReleaseLock();}
  checks.push('Concurrent revision changes reject a queued nominal close without appending exits');
  await page.waitForFunction(()=>document.querySelector('.ro-register-close')?.disabled===false);
  await reviewHoldLock(revisionCloseId);
  try{
    await button('Registrar cierre').evaluate(e=>{e.click();e.click();});
    await reviewWaitLock(revisionLock,true);
  }finally{await reviewReleaseLock();}
  await reviewWaitHistory(revisionCloseId,[[25],[50]]);
  await reviewWaitLock(revisionLock,false);
  await wait(()=>document.querySelector('[aria-label="Cantidad cierre A"]')?.value==='75'&&document.querySelector('[aria-label="Cantidad cierre B"]')?.value==='150');
  assert((await reviewRecord(revisionCloseId)).legs.every(l=>l.exits.length===1),'A double click records each leg exactly once');
  checks.push('Retrying a nominal close with a double click queues one write and records each exit exactly once');
  await wait(() => document.querySelector('.ro-register-close')?.disabled === false);
  const defaultPrices = await Promise.all(['A', 'B'].map(leg => label('Precio cierre ' + leg).inputValue().then(Number)));
  const defaultDate = Date.parse(await closeDate.inputValue() + ':00-03:00');
  await click(button('Registrar cierre'));
  await reviewWaitHistory(revisionCloseId, [[25,75],[50,150]]);
  const defaultClosed = await reviewRecord(revisionCloseId);
  assert(defaultClosed.legs.every((leg, index) => leg.exits[1].price === defaultPrices[index] &&
    Date.parse(leg.exits[1].at) >= defaultDate && Date.parse(leg.exits[1].at) - defaultDate < 65_000),
  'Registering with untouched defaults closes the exact remainders at the displayed prices and current time');
  checks.push('The primary action records a full remainder close from defaults and preserves earlier exits');
  const accountCloseId=await reviewOpen('BMA/GGAL','100','50');
  await label('Precio cierre A').fill('110');await label('Precio cierre B').fill('45');await label('Cantidad cierre A').fill('25');
  const beforeAccountClose=JSON.stringify(await reviewRecord(accountCloseId));
  const accountLock=await reviewHoldLock(accountCloseId);
  try{
    await click(button('Registrar cierre'));
    await reviewWaitLock(accountLock,true);
    await page.evaluate(()=>{mainStore.profileStore.activeAccount='OTHER-DEMO';});
    await wait(()=>document.querySelectorAll('.ro-monitor-table tbody tr').length===10);
    await reviewReleaseLock();
    await reviewWaitLock(accountLock,false);
    await wait(()=>document.querySelector('.ro-row-handle')?.getAttribute('aria-disabled')==='false');
    assert(JSON.stringify(await reviewRecord(accountCloseId))===beforeAccountClose,'Account change before save leaves the original operation untouched');
  }finally{await reviewReleaseLock();}
  await page.evaluate(()=>{mainStore.profileStore.activeAccount='DEMO-NO-BROKER';});
  await wait(()=>document.querySelectorAll('.ro-monitor-table tbody tr').length===11&&document.querySelector('.ro-row-handle')?.getAttribute('aria-disabled')==='false');
  const watchRegisters = () => page.evaluate(async () => Object.entries(await chrome.storage.local.get(null))
    .filter(([key]) => key.startsWith('RatioOperationsV1:')).map(([key, value]) => [key, value.revision, value.watch]));
  const watchBefore = await watchRegisters();
  await openPair();
  await choose('Instrumento A', 'ON'); await choose('Instrumento B', 'GGAL');
  const watchLock = await reviewHoldLock(accountCloseId);
  try {
    await savePair.press('Enter');
    await reviewWaitLock(watchLock, true);
    await page.evaluate(() => { mainStore.profileStore.activeAccount = 'OTHER-DEMO'; });
    await pairDialog.waitFor({ state: 'hidden' });
    await wait(() => document.querySelectorAll('.ro-monitor-table tbody tr').length === 10);
    await reviewReleaseLock();
    await reviewWaitLock(watchLock, false);
    await wait(() => document.querySelector('.ro-monitor-toolbar .ro-primary')?.disabled === false);
    assert(JSON.stringify(await watchRegisters()) === JSON.stringify(watchBefore), 'A queued pair save cannot cross accounts or change either saved watch list');
  } finally { await reviewReleaseLock(); }
  await page.evaluate(() => { mainStore.profileStore.activeAccount = 'DEMO-NO-BROKER'; });
  await wait(() => document.querySelectorAll('.ro-monitor-table tbody tr').length === 11);
  await openPair();
  assert(await numerator.inputValue() === '' && await denominator.inputValue() === '', 'Reopening after an account switch starts without the previous draft');
  await click(cancelPair);
  checks.push('Account switching during a locked pair save closes the dialog, discards its draft and leaves both watch lists intact');
  await click(page.getByRole('button',{name:/^3 · Operaciones abiertas/}));await click(button('Todas'));
  await click(page.locator('.ro-operations-table tr[data-row-id="'+accountCloseId+'"]').getByRole('button',{name:'Detalle',exact:true}));
  assert(await label('Cantidad cierre A').inputValue()==='100'&&await label('Cantidad cierre B').inputValue()==='200','Returning to the original account proposes full balances instead of the pending partial close');
  checks.push('Account switching during a locked nominal close cancels the write and clears the draft on return');
  await page.evaluate(()=>{const version=[...document.querySelectorAll('main p')].find(e=>e.textContent==='Versión: 4.24.4');if(!version)throw Error('Missing fixture version');version.textContent='Versión: 4.24.5';});
  const versionContext=await page.evaluate(()=>new Promise((resolve,reject)=>{
    const channel='qa-version-'+crypto.randomUUID(),id=crypto.randomUUID();
    const cleanup=()=>{clearTimeout(timer);window.removeEventListener('message',receive);window.postMessage({channel,kind:'detach'},location.origin);};
    const receive=event=>{const m=event.data;if(event.source===window&&m?.channel===channel&&m.kind==='response'&&m.id===id){cleanup();resolve(m);}};
    const timer=setTimeout(()=>{cleanup();reject(Error('No version context response'));},8000);
    window.addEventListener('message',receive);window.__chuchotrizRatioOperations.attach(channel);
    window.postMessage({channel,id,kind:'request',method:'ratioContext',params:{storageSalt:'a'.repeat(64)}},location.origin);
  }));
  assert(!versionContext.error&&typeof versionContext.result?.contextId==='string'&&/^[a-f0-9]{64}$/.test(versionContext.result.storageScope),'A fresh reader request accepts verified 4.24.5');
  assert(JSON.stringify((await book()).operations.find(o=>o.id===lotCloseId).legs.map(l=>l.exits[0].quantity))==='[30,60]','Verified 4.24.5 context retains the same local journal');
  checks.push('Verified Matriz 4.24.5 catalog context retains the journal and existing read-only guards');

  await click(button('1 · Monitor'));
  await click(page.locator('.ro-monitor-table tr').filter({ has: button('Invertir BMA/GGAL') }).getByRole('button', { name: 'Abrir operación', exact: true }));
  await page.evaluate(() => {
    const catalog = mainStore.securityStore.securities;
    const source = catalog.find(s => s.id === 'BMA');
    catalog.push({ ...source, id: 'ROUNDFACTOR', symbolStr: 'ROUNDFACTOR', refData: { ...source.refData, totalAmountFactor: 0.1, contractMultiplier: 3 } });
  });
  await choose('Instrumento A', 'ROUNDFACTOR');
  await label('Precio de entrada A').fill('100'); await label('Precio de entrada B').fill('50');
  await monthlyHint.waitFor();
  await click(button('Abrir operación')); await button('Registrar cierre').waitFor();
  assert((await book()).operations.at(-1).legs[0].factor === 0.3, 'Opening saves the displayed factor precision');
  assert((await book()).operations.at(-1).targetRatio === 2.75, 'Changing the instrument computes and stores the new pair mean as a raw ratio');
  await wait(() => document.querySelector('[aria-label^="Usar Último para el cierre A:"]')?.disabled === false);
  const factorPnl = page.locator('.ro-pnl-lines > div').filter({ hasText: 'Neto al desarme' });
  assert(!(await factorPnl.innerText()).includes('—'), 'P&L uses the quote at the saved factor precision');
  await closeQuote('Compra', 'A').click();
  assert(await label('Precio cierre A').inputValue() === '99.9', 'A harmless decimal roundoff still allows copying the close quote');
  const editedFactorId = (await book()).operations.at(-1).id;
  await click(page.locator(`.ro-operations-table tr[data-row-id="${editedFactorId}"]`).getByRole('button', { name: 'Editar', exact: true }));
  await click(invert);
  await click(button('Guardar cambios')); await button('Registrar cierre').waitFor();
  assert((await book()).operations.at(-1).direction === -1, 'Editing reverses the same operation');
  assert((await book()).operations.at(-1).targetRatio === 2.75, 'Changing a registered operation keeps its saved goal');
  assert(await label('Precio cierre A').inputValue() === '100' &&
    (await closeQuote('Venta', 'A').getAttribute('class')).includes('ro-close-book-side'), 'Reversing a leg discards the old bid and highlights its new ask');
  checks.push('Editing the direction of an open operation invalidates the previous close price selection');
  await closeQuote('Venta', 'A').click();
  await page.evaluate(() => { mainStore.securityStore.securities.find(s => s.id === 'ROUNDFACTOR').refData.contractMultiplier = 4; });
  await wait(() => document.querySelector('[aria-label^="Usar Compra para el cierre A:"]')?.disabled);
  assert(await label('Precio cierre A').inputValue() === '100.1', 'A changed unit disables market selection and retains the entered price');
  assert((await factorPnl.innerText()).includes('—') && (await page.locator('.ro-detail > .ro-issue').innerText()).includes('Cambió la unidad'), 'P&L flags a genuine quote unit change');
  checks.push('Close quotes and P&L agree on rounding at the saved factor precision and on genuine quote unit changes');

  const correctionId = await reviewOpen('BMA/GGAL', '100', '50');
  await label('Precio cierre A').fill('110'); await label('Precio cierre B').fill('45');
  await click(button('Cerrar 25%')); await reviewWaitHistory(correctionId, [[25], [50]]);
  await click(button('Cerrar todo')); await reviewWaitHistory(correctionId, [[25, 75], [50, 150]]);
  const history = page.getByRole('region', { name: 'Historial de cierres', exact: true });
  assert(await history.getByRole('heading', { level: 3 }).isVisible(), 'The close history heading is nested under the operation detail heading');
  const closeRows = history.getByRole('listitem');
  // Both closes can have the same timestamp at the form's minute precision.
  const partialClose = closeRows.filter({ hasText: /BMA · 25,00 a / });
  assert(await closeRows.count() === 2 && (await partialClose.innerText()).includes('GGAL'), 'Each close has one row with both legs');
  const originalClose = await reviewRecord(correctionId);
  const closedPnl = await realizedRow.innerText();
  const closeEditor = page.getByRole('form', { name: 'Editar cierre', exact: true });
  const editPartialClose = partialClose.getByRole('button', { name: 'Editar cierre', exact: true });
  const correctionQuantity = closeEditor.getByLabel('Cantidad A · nominales', { exact: true });
  const saveCorrection = closeEditor.getByRole('button', { name: 'Guardar cierre', exact: true });
  await editPartialClose.press('Enter');
  await closeEditor.getByLabel('Precio A', { exact: true }).fill('115');
  await closeEditor.getByRole('button', { name: 'Cancelar', exact: true }).press('Enter');
  assert(JSON.stringify(await reviewRecord(correctionId)) === JSON.stringify(originalClose), 'Cancel leaves the close record unchanged');
  assert(await editPartialClose.evaluate(button => button === document.activeElement), 'Cancel returns keyboard focus to Editar cierre');
  await editPartialClose.press('Enter');
  await correctionQuantity.fill('26');
  assert(await correctionQuantity.evaluate(input => input.validity.rangeOverflow), 'Quantity exceeds the available nominal amount');
  await saveCorrection.press('Enter');
  assert(await closeEditor.isVisible() && JSON.stringify(await reviewRecord(correctionId)) === JSON.stringify(originalClose), 'Correction cannot close more than the operation total');
  await correctionQuantity.fill('20');
  await closeEditor.getByLabel('Cantidad B · nominales', { exact: true }).fill('40');
  await closeEditor.getByLabel('Precio A', { exact: true }).fill('1.12e2');
  await closeEditor.getByLabel('Precio B', { exact: true }).fill('.45');
  await saveCorrection.press('Enter');
  await reviewWaitHistory(correctionId, [[20, 75], [40, 150]]);
  await page.getByText('Cierre actualizado.', { exact: true }).waitFor();
  const corrected = await reviewRecord(correctionId);
  assert(corrected.legs[0].exits[0].price === 112 && corrected.legs[1].exits[0].price === .45 &&
    corrected.legs[0].exits[0].at === originalClose.legs[0].exits[0].at &&
    JSON.stringify(corrected.legs.map(l => l.exits[1])) === JSON.stringify(originalClose.legs.map(l => l.exits[1])), 'Edit accepts numeric input formats and preserves original time and later closes');
  assert(await realizedRow.innerText() !== closedPnl, 'The realized P&L changes after correction');
  const correctionRow = page.locator(`.ro-operations-table tr[data-row-id="${correctionId}"]`);
  assert((await correctionRow.innerText()).includes('Parcial') && (await correctionRow.innerText()).includes('5,00 / 10,00'), 'Editing a full close can reopen both legs');
  const fullClose = closeRows.filter({ hasText: /BMA · 75,00 a / });
  await click(fullClose.getByRole('button', { name: 'Eliminar cierre', exact: true }));
  const confirmation = page.getByRole('group', { name: 'Confirmar eliminación del cierre' });
  await click(confirmation.getByRole('button', { name: 'Cancelar', exact: true }));
  assert(JSON.stringify(await reviewRecord(correctionId)) === JSON.stringify(corrected), 'Canceling confirmation leaves both legs in the ledger');
  await click(fullClose.getByRole('button', { name: 'Eliminar cierre', exact: true }));
  await click(button('Confirmar eliminación'));
  await reviewWaitHistory(correctionId, [[20], [40]]);
  await page.getByText('Cierre eliminado del registro local.', { exact: true }).waitFor();
  assert((await correctionRow.innerText()).includes('80,00 / 160,00'), 'Deleting the latest close restores exactly its quantities');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: 'Configuración' }).click(); await click(button('Ratios'));
  await click(page.getByRole('button', { name: /^3 · Operaciones abiertas \([1-9]\d*\)$/ }));
  await click(correctionRow.getByRole('button', { name: 'Detalle', exact: true }));
  assert(await closeRows.count() === 1 && (await closeRows.first().innerText()).includes('112,00'), 'Edited prices and deleted closes persist after reload');
  checks.push('Recorded closes group both legs and support cancellation, validated edits and confirmed deletion with persisted balances and P&L');

  assert((await closeRows.first().innerText()).includes('Ratio de cierre'), 'Common ratios show the ratio calculated from the historical closing prices');

  await click(button('1 · Monitor'));
  const lastC = page.getByRole('button', { name: /^Usar último C/ });
  const openingDate = label('Fecha/hora de apertura · Argentina');
  // Keep both opening minutes deterministic in this fixture while the shared clock advances.
  const fixtureDate = await page.evaluateHandle(() => {
    const NativeDate = window.Date;
    const currentTime = NativeDate.now();
    let draftTime = currentTime - 120_000;
    window.Date = new Proxy(NativeDate, {
      construct(target, args, newTarget) {
        return Reflect.construct(target, args.length ? args : [draftTime], newTarget);
      },
    });
    return {
      advanceMinute() { draftTime = currentTime; },
      restore() { window.Date = NativeDate; },
    };
  });
  try {
    await click(comparison.getByRole('button', { name: 'Abrir operación', exact: true }));
    await lastC.click();
    await wait(() => document.querySelector('.ro-entry-reference input')?.value === '1572.5' &&
      Boolean(document.querySelector('[aria-label="Precio de entrada B"]')?.value));
    const openedMinute = await openingDate.inputValue();
    await fixtureDate.evaluate(clock => clock.advanceMinute());
    await page.evaluate(() => {
      const spot = mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_SPOT');
      spot.md.lst = 1580; spot.md.seq++;
    });
    await page.getByRole('button', { name: 'Usar último C · 1.580,00', exact: true }).waitFor();
    await button('Usar último de A').click();
    await wait(previous => document.querySelector('.ro-entry-costs input[type="datetime-local"]')?.value > previous &&
      document.querySelector('.ro-entry-reference input')?.value === '' &&
      document.querySelector('[aria-label="Precio de entrada B"]')?.value === '', openedMinute);
    await lastC.click();
    await wait(() => document.querySelector('.ro-entry-reference input')?.value === '1580' &&
      Boolean(document.querySelector('[aria-label="Precio de entrada A"]')?.value));
  } finally {
    try { await fixtureDate.evaluate(clock => clock.restore()); }
    finally { await fixtureDate.dispose(); }
  }
  await label('Fecha/hora de apertura · Argentina').fill('2026-01-02T10:00');
  assert(await label('Precio de entrada A').inputValue() === '' && await label('Precio de entrada B').inputValue() === '',
    'Changing the opening date clears current market prefills');
  await click(legSide('B'));
  assert(await label('Precio de entrada A').inputValue() === '' && await label('Precio de entrada B').inputValue() === '' &&
    (await legSide('A').getAttribute('aria-label')).startsWith('AL30 Short Venta') &&
    await refreshSides.count() === 0 && await lastC.isDisabled() && await button('Usar último de A').isDisabled() && await button('Usar Venta nivel 1 de A').isDisabled(),
    'Historical dates prevent prefilling or copying present-market prices');
  await click(invert);
  await label('Precio de entrada A').fill('80000'); await label('Precio de entrada B').fill('50');
  const entryC = label('Precio C al abrir');
  assert(await entryC.inputValue() === '' && await page.getByRole('group', { name: 'Posición de la pata C' }).count() === 0,
    'Spot C requires an explicit quote and is a benchmark');
  await click(button('Abrir operación'));
  assert(await entryC.isVisible(), 'Entry with a missing C is blocked');
  const referencePanel = page.getByRole('region', { name: /^Referencia C/ });
  assert(await referencePanel.getByRole('heading', { level: 2 }).isVisible()
    && await page.getByRole('heading', { name: 'Datos de la operación', exact: true, level: 2 }).isVisible(),
  'Both entry sections have level-two headings');
  const placement = () => referencePanel.evaluate(panel => {
    const grid = panel.parentElement;
    const [a, b] = [...grid.querySelectorAll(':scope > .ro-leg')].map(leg => leg.getBoundingClientRect());
    const c = panel.getBoundingClientRect();
    const data = grid.querySelector(':scope > .ro-entry-costs');
    const d = data.getBoundingClientRect();
    const direction = grid.querySelector('.ro-direction').getBoundingClientRect();
    const aligned = (x, y) => Math.abs(x - y) < 2;
    const sameRow = (x, y) => aligned(x.top, y.top);
    return {
      centered: a.right <= direction.left && direction.right <= b.left && sameRow(a, b) && sameRow(a, direction),
      sidebar: c.top >= Math.max(a.bottom, b.bottom) && c.right <= d.left && b.right <= d.left &&
        sameRow(d, direction) && d.top < b.bottom && [...data.querySelectorAll('input')].every(input => input.getBoundingClientRect().right <= d.right),
      stack: c.top >= Math.max(a.bottom, b.bottom) && d.top >= c.bottom,
      directionsAbove: aligned(direction.left, a.left) && aligned(direction.right, Math.max(a.right, b.right)) && direction.bottom <= a.top,
      inlineControls: !!data.querySelector('[type="submit"]') &&
        [...grid.querySelectorAll(':scope > .ro-leg')].every(leg => {
          const amount = leg.querySelector('.ro-sizing-leg strong');
          return !!leg.querySelector('.ro-sizing-leg input') && amount && getComputedStyle(amount).display === 'block';
        }),
    };
  });
  const desktop = await placement();
  await checkEntryActionsLayout(1440, 'El P&L se mantiene separado por moneda.');
  assert(desktop.centered && desktop.sidebar && desktop.inlineControls, 'The ratios sit between A and B with operation data to their right and C below');
  await page.setViewportSize({ width: 1024, height: 950 });
  const intermediate = await placement();
  await checkEntryActionsLayout(1024, 'El P&L se mantiene separado por moneda.');
  assert(intermediate.sidebar && intermediate.directionsAbove, 'At intermediate widths ratios span A and B while operation data stays on the right');
  await page.setViewportSize({ width: 760, height: 950 });
  const narrow = await placement();
  await checkEntryActionsLayout(760, 'El P&L se mantiene separado por moneda.');
  assert(narrow.stack && narrow.directionsAbove, 'At narrow widths the cards stack in order and the direction controls fit above A');
  await entryC.focus();
  await page.keyboard.press('Tab');
  assert(await label('Objetivo de brecha para el desarme (%)').evaluate(el => document.activeElement === el && el.matches(':focus-visible')),
    'Keyboard reaches the spread target with visible focus at tablet width');
  assert(await entryC.evaluate(el => {
    const field = el.getBoundingClientRect(), area = el.closest('section').getBoundingClientRect(), style = getComputedStyle(el);
    return field.width > 40 && field.left >= area.left && field.right <= area.right &&
      field.right <= innerWidth && style.color !== style.backgroundColor;
  }), 'Historical C price remains legible and fits at tablet width');
  await page.setViewportSize({ width: 1440, height: 1000 });
  assert(await label('Ratio objetivo').count() === 0 && await label('Objetivo de brecha para el desarme (%)').count() === 1 &&
    (await label('Brecha de mercado').innerText()).endsWith('%'), 'Only the spread goal and the market spread are shown when opening with C');
  const spreadCondition = referencePanel.locator('#ro-spread-goal-condition');
  assert(await label('Condición de brecha').count() === 0 && (await spreadCondition.innerText()).includes('Brecha ≥ objetivo'),
    'Long A derives an inclusive upper target without a separate condition field');
  await click(invert);
  assert((await spreadCondition.innerText()).includes('Brecha ≤ objetivo'), 'Short A derives an inclusive lower target');
  await entryC.fill('1572.5');
  await label('Objetivo de brecha para el desarme (%)').fill('1');
  assert(await label('Brecha de entrada').innerText() === '1,75%', 'Entry spread uses the manual C');
  await click(button('Abrir operación')); await button('Registrar cierre').waitFor();
  const spotOp = (await book()).operations.at(-1);
  assert(spotOp.legs.length === 2 && spotOp.reference.entry === 1572.5 && spotOp.reference.goal.comparison === 'below' && spotOp.targetRatio === null &&
    spotOp.openedAt === '2026-01-02T13:00:00.000Z' && (await book()).schema >= 4, 'Manual historical spot and its only goal persist in a two-leg operation');
  const spotRow = page.locator(`.ro-operations-table tr[data-row-id="${spotOp.id}"]`);
  const spotDetail = page.locator('.ro-detail');
  assert((await spotRow.locator('.ro-reference-position').innerText()).includes('DLR/SPOT') &&
    await spotRow.locator('.ro-reference-position .ro-chip').count() === 0, 'A benchmark is inline with A/B and has no position chip');
  const spreadGoalStatus = async text => {
    await spotRow.getByText(text, { exact: true }).waitFor();
    await spotDetail.getByText(text, { exact: true }).waitFor();
  };
  await spreadGoalStatus('Objetivo de brecha ≤ 1,00% · pendiente');
  const legacySpot = (goal) => page.evaluate(async ({ id, goal }) => {
    const values = await chrome.storage.local.get(null);
    for (const [key, value] of Object.entries(values)) {
      const old = value?.operations?.find(o => o.id === id);
      if (!old) continue;
      old.targetRatio = 1;
      if (goal) old.reference.goal = goal;
      else delete old.reference.goal;
      await chrome.storage.local.set({ [key]: { ...value, revision: crypto.randomUUID() } });
    }
  }, { id: spotOp.id, goal });
  await legacySpot(null);
  await spreadGoalStatus('Sin objetivo de brecha');
  await legacySpot({ ...spotOp.reference.goal, comparison: 'above' });
  await spreadGoalStatus('Objetivo de brecha ≥ 1,00% · alcanzado');
  assert(!/Objetivo A\/B|Sin objetivo de ratio/.test(await spotRow.innerText() + await spotDetail.innerText()), 'Legacy A/B targets never surface for operations with C');
  await click(spotRow.getByRole('button', { name: 'Editar', exact: true }));
  assert(await label('Objetivo de brecha para el desarme (%)').inputValue() === '1' && await label('Ratio objetivo').count() === 0,
    'Editing a legacy operation preserves its spread goal as the only input');
  assert((await spreadCondition.innerText()).includes('Condición guardada · Brecha ≥ objetivo'), 'An older contrary target is shown as saved');
  await label('Objetivo de brecha para el desarme (%)').fill('1.0');
  assert((await spreadCondition.innerText()).includes('Condición guardada · Brecha ≥ objetivo'), 'Changing only the numeric spelling preserves an older condition');
  await click(button('Guardar cambios')); await button('Registrar cierre').waitFor();
  const unchangedSpot = (await book()).operations.find(o => o.id === spotOp.id);
  assert(unchangedSpot.targetRatio === null && unchangedSpot.reference.goal.comparison === 'above', 'Saving without changing the spread goal keeps its explicitly stored condition');
  await click(spotRow.getByRole('button', { name: 'Editar', exact: true }));
  await label('Objetivo de brecha para el desarme (%)').fill('1.1');
  assert((await spreadCondition.innerText()).includes('Según el sentido A/B · Brecha ≤ objetivo'), 'Changing an old goal derives its condition from the position');
  await click(button('Guardar cambios')); await button('Registrar cierre').waitFor();
  await spreadGoalStatus('Objetivo de brecha ≤ 1,10% · pendiente');
  const pnlBeforeReferenceMove = await spotDetail.locator('.ro-pnl-lines').innerText();
  await page.evaluate(() => { const spot = mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_SPOT'); spot.md.lst = 0; spot.md.seq++; });
  await spreadGoalStatus('Objetivo de brecha ≤ 1,10% · sin cotización');
  assert((await label('Brecha de la operación').innerText()).includes('1,75% → —'), 'Without C, the current spread stays unavailable');
  await page.evaluate(() => { const spot = mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_SPOT'); spot.md.lst = 1600; spot.md.seq++; });
  await spreadGoalStatus('Objetivo de brecha ≤ 1,10% · alcanzado');
  assert(await spotDetail.locator('.ro-pnl-lines').innerText() === pnlBeforeReferenceMove, 'A change in spot alone can reach the spread goal while leaving P&L identical');
  assert(await label('Precio C al cerrar').inputValue() === '1600', 'The latest reference C is proposed for a current close');
  await lastC.click();
  await label('Fecha/hora del cierre · Argentina').fill('2026-01-05T10:00');
  assert(await lastC.isDisabled() && await closeQuote('Último', 'A').isDisabled() &&
    await label('Precio cierre A').inputValue() === '' && await label('Precio cierre B').inputValue() === '' &&
    await label('Precio C al cerrar').inputValue() === '', 'Historical close requires its own C and disables market quote copying');
  await label('Precio cierre A').fill('79000'); await label('Precio cierre B').fill('50');
  assert(await button('Cerrar todo').isDisabled(), 'Missing closing C blocks saving a close');
  await label('Precio C al cerrar').fill('1580');
  await label('Cantidad cierre A').fill('25');
  assert(await button('Registrar cierre').isEnabled(), 'A reviewed historical partial close is ready to save');
  await page.evaluate(async id => {
    const entries = Object.entries(await chrome.storage.local.get(null));
    const [key, book] = entries.find(([, value]) => value?.operations?.some(operation => operation.id === id));
    book.operations.find(operation => operation.id === id).commission += .01;
    await chrome.storage.local.set({ [key]: { ...book, revision: crypto.randomUUID() } });
  }, spotOp.id);
  await button('Actualizar datos del cierre').waitFor();
  assert(await button('Registrar cierre').isDisabled() && await button('Cerrar todo').isDisabled() &&
    await closeDate.inputValue() === '2026-01-05T10:00' && await label('Cantidad cierre A').inputValue() === '25',
    'An externally edited operation with C never converts a historical partial draft into a current full close');
  await click(button('Actualizar datos del cierre'));
  await closeDate.fill('2026-01-05T10:00');
  await label('Precio cierre A').fill('79000'); await label('Precio cierre B').fill('50');
  await label('Precio C al cerrar').fill('1580');
  await click(button('Cerrar todo')); await history.waitFor();
  await spreadGoalStatus('Objetivo de brecha ≤ 1,10%');
  assert((await label('Brecha de la operación').innerText()).includes('1,75% → 0,00%'), 'The closed summary uses the spread at the recorded close');
  assert((await history.innerText()).includes('Brecha de cierre · 0,00%'), 'Historical close shows the gap using its own C');
  await click(history.getByRole('button', { name: 'Editar cierre', exact: true }));
  await closeEditor.getByLabel('Precio referencia C', { exact: true }).fill('1600');
  await click(closeEditor.getByRole('button', { name: 'Guardar cierre', exact: true }));
  await history.getByText('Brecha de cierre · -1,25%', { exact: true }).waitFor();
  checks.push('Both spread goal directions are derived at opening, legacy conditions persist until the goal changes, and live and closing spread metrics remain consistent');

  await click(button('1 · Monitor'));
  await openPair();
  await choose('Instrumento A', 'AL30'); await choose('Instrumento B', 'AL30D');
  await label('Agregar referencia C').check();
  await choose('Referencia C · ej. DLR/SPOT', 'DLR/DIC26');
  await click(savePair);
  const futureComparison = page.locator('.ro-monitor-table tr').filter({ hasText: 'MEP AL30 vs DLR/DIC26' });
  await futureComparison.waitFor();
  await page.evaluate(async () => {
    const values = await chrome.storage.local.get(null);
    const [key, value] = Object.entries(values).find(([, value]) => value?.watch?.some(pair => pair.c?.symbol === 'DLR/DIC26'));
    const pair = value.watch.find(pair => pair.c?.symbol === 'DLR/DIC26');
    delete pair.c.amountFactor; delete pair.c.contractMultiplier; delete pair.c.quantityStep; delete pair.c.priceFactor;
    pair.cDivisor = 100;
    await chrome.storage.local.set({ [key]: { ...value, schema: Math.max(value.schema, 3), revision: crypto.randomUUID() } });
  });
  await click(futureComparison.getByRole('button', { name: 'Abrir operación', exact: true }));
  await label('Fecha/hora de apertura · Argentina').fill('2026-01-02T11:00');
  await label('Precio de entrada A').fill('80000'); await label('Precio de entrada B').fill('50');
  await label('Precio C al abrir').fill('1600');
  await label('Objetivo de brecha para el desarme (%)').fill('0.5');
  const referenceDirection = page.getByRole('group', { name: 'Posición de la pata C' });
  const cDirection = name => referenceDirection.getByRole('button', { name, exact: true });
  const selectedC = name => cDirection(name).getAttribute('aria-pressed');
  await checkControlColor(legSide('A'), 'green');
  await checkControlColor(cDirection('Sin pata C'), 'neutral');
  assert(await selectedC('Sin pata C') === 'true' && await label('Contratos C').count() === 0 &&
    (await referenceDirection.boundingBox()).y < (await referencePanel.boundingBox()).y,
    'C is initially a reference and its three position buttons are above the price');
  await click(cDirection('Long C'));
  await checkControlColor(cDirection('Long C'), 'green');
  assert(await selectedC('Long C') === 'true' && await selectedC('Sin pata C') === 'false', 'Long C selects the position in one action');
  await click(cDirection('Sin pata C'));
  assert(await selectedC('Sin pata C') === 'true' && await label('Contratos C').count() === 0 &&
    await label('Precio C al abrir').inputValue() === '1600', 'Returning to reference-only keeps its price');
  await click(cDirection('Short C'));
  await checkControlColor(cDirection('Short C'), 'red');
  assert(await selectedC('Short C') === 'true' && await selectedC('Long C') === 'false', 'Short C selects the opposite position');
  checks.push('Three exclusive C position buttons sit above the price and keep the reference quote when deselected');
  await referencePanel.getByText(/Factor monetario 1000 · Lote mínimo 1 · Multiplicador/).waitFor();
  assert(await label('Contratos C').inputValue() === '' && await label('Factor monetario C').count() === 0 && await label('Lote mínimo C').count() === 0 &&
    await referencePanel.getByText(/Por debajo del lote mínimo de C · Remanente estimado USD 50,00/).isVisible(),
    'A saved future recovers its native units and starts blank below one lot');
  await label('Cantidad A').fill('2150');
  assert(await label('Contratos C').inputValue() === '1' && await referencePanel.getByText(/Remanente estimado USD 75,00/).isVisible(),
    'USD 1,075 suggests one USD 1,000 contract and shows the residual');
  await label('Contratos C').fill('2');
  await label('Cantidad A').fill('100');
  assert(await label('Contratos C').inputValue() === '2', 'Changing A/B leaves a manually recorded quantity alone');
  await label('DDMM C (%)').fill('0');
  await click(button('Abrir operación')); await button('Registrar cierre').waitFor();
  const future = (await book()).operations.at(-1);
  assert(future.legs.length === 3 && future.legs[2].side === -1 && future.legs[2].entry === 1600 && future.reference.instrument.priceFactor === 1 && future.reference.goal.comparison === 'above' &&
    (await page.locator('.ro-detail-ratio').innerText()).includes('0,00%'), 'Third leg retains its raw entry price and the catalog conversion factor applies to the spread only');
  const futureRow = page.locator(`.ro-operations-table tr[data-row-id="${future.id}"]`);
  const futureReference = futureRow.locator('.ro-reference-position');
  await page.evaluate(async id => {
    const values = await chrome.storage.local.get(null);
    const [key, value] = Object.entries(values).find(([, value]) => value?.operations?.some(o => o.id === id));
    const operation = value.operations.find(o => o.id === id);
    const leg = operation.legs[2];
    leg.factor = 5;
    leg.ddmm = .003;
    for (const instrument of [leg.instrument, operation.reference.instrument]) {
      delete instrument.amountFactor;
      delete instrument.contractMultiplier;
      delete instrument.quantityStep;
    }
    await chrome.storage.local.set({ [key]: { ...value, revision: crypto.randomUUID() } });
  }, future.id);
  await spotDetail.getByText('DDMM 0.003% · ALyC 0%', { exact: true }).waitFor();
  await wait(() => document.querySelector('[aria-label^="Usar Último para el cierre C:"]')?.disabled === false);
  assert(await label('Cantidad cierre C').inputValue() === '2' && await label('Precio cierre C').inputValue() === '1600',
    'A traded C leg also starts with its full open contracts and latest price');
  assert(!(await factorPnl.innerText()).includes('—'), 'An older manual C factor still produces a pending P&L with live quotes');
  for (const summary of [futureRow.locator('.ro-position-summary'), spotDetail.locator('.ro-position-summary')]) {
    assert(await summary.evaluate(el => {
      const [a,b,c] = [...el.querySelectorAll('.ro-chip')];
      if (!a || !b || !c || !c.textContent.includes('DLR/DIC26') || !c.textContent.includes('Short') || !c.classList.contains('sell')) return false;
      const boxes = [a,b,c].map(chip => chip.getBoundingClientRect());
      return boxes[0].right < boxes[1].left && boxes[1].right < boxes[2].left &&
        boxes.every(box => Math.abs(box.top - boxes[0].top) < 2);
    }), 'The operations list and detail show A Long, B Short and C Short on the same line');
  }
  const futureEdit = futureRow.getByRole('button', { name: 'Editar', exact: true });
  await click(futureEdit);
  await click(legSide('A'));
  await checkControlColor(legSide('A'), 'red');
  checks.push('The ticker and C controls use green for Long and red for Short, with neutral gray for benchmark-only and readable text');
  assert(await selectedC('Short C') === 'true', 'Reversing A/B keeps the saved C direction selected');
  await click(cDirection('Long C'));
  await click(button('Guardar cambios')); await button('Registrar cierre').waitFor();
  const reversedFuture = await reviewRecord(future.id);
  assert(reversedFuture.legs[2].side === 1 && reversedFuture.reference.goal.comparison === 'below' && reversedFuture.legs[2].factor === 5,
    'An explicit C direction is saved with the A/B exit goal and the legacy monetary factor');
  await futureReference.locator('.ro-chip.buy').getByText('Long', { exact: true }).waitFor();
  await click(futureEdit);
  await click(legSide('B'));
  assert(await selectedC('Long C') === 'true', 'Changing A/B again leaves the explicit Long C selected');
  await click(cDirection('Short C'));
  await click(button('Guardar cambios')); await button('Registrar cierre').waitFor();
  assert((await reviewRecord(future.id)).legs[2].side === -1, 'An explicit edit saves Short C again');
  await label('Fecha/hora del cierre · Argentina').fill('2026-01-05T11:00');
  await label('Precio cierre A').fill('80000'); await label('Precio cierre B').fill('50'); await label('Precio cierre C').fill('1580');
  await label('Cantidad cierre C').fill('1');
  assert(await label('Cantidad cierre A').inputValue() === '50' && await label('Cantidad cierre B').inputValue() === '50', 'A/B close in proportion to the manually selected number of contracts');
  await click(button('Registrar cierre')); await history.getByText('Brecha de cierre · 1,27%', { exact: true }).waitFor();
  assert((await book()).operations.at(-1).legs[2].exits[0].quantity === 1, 'Partial closing quantities include C');
  await label('Ingresar cantidades por pata').check();
  await label('Fecha/hora del cierre · Argentina').fill('2026-01-05T12:00');
  await label('Precio cierre C').fill('1590');
  await label('Cantidad cierre C').fill('1');
  assert(await label('Cantidad cierre A').inputValue() === '' && await label('Cantidad cierre B').inputValue() === '',
    'Independent mode leaves A and B amounts blank when only C closes');
  await click(button('Registrar cierre'));
  await reviewWaitHistory(future.id, [[50], [50], [1, 1]]);
  const separateClose = (await book()).operations.at(-1);
  assert(separateClose.legs[2].exits[1].price === 1590 && separateClose.legs[2].exits[1].at === '2026-01-05T15:00:00.000Z',
    'Independent C close records its own execution and timestamp');
  await label('Ingresar cantidades por pata').check();
  await label('Fecha/hora del cierre · Argentina').fill('2026-01-05T13:00');
  await label('Precio cierre A').fill('80000'); await label('Precio cierre B').fill('50');
  await label('Cantidad cierre A').fill('10');
  assert(await button('Registrar cierre').isDisabled(), 'A and B remain paired when each has an open balance');
  await label('Cantidad cierre B').fill('10');
  assert(await button('Registrar cierre').isDisabled(), 'The paired exit requires a benchmark when C is already flat');
  await label('Precio C al cerrar').fill('1600');
  await click(button('Registrar cierre'));
  await reviewWaitHistory(future.id, [[50, 10], [50, 10], [1, 1]]);
  await history.getByText('Brecha de cierre · 0,00%', { exact: true }).waitFor();
  await label('Precio cierre A').fill('80000'); await label('Precio cierre B').fill('50');
  await label('Precio C al cerrar').fill('1600');
  assert(await button('Cerrar 25%').isEnabled(), 'Percentage shortcuts stay available for A/B after the C contract is closed');
  await click(button('Cerrar 25%'));
  await reviewWaitHistory(future.id, [[50, 10, 10], [50, 10, 10], [1, 1]]);
  checks.push('Opening cards reflow with keyboard focus and support independent future closes');
  await click(button('1 · Monitor')); await click(button('Quitar par MEP AL30 vs DLR/DIC26'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: 'Configuración' }).click(); await click(button('Ratios'));
  await click(page.getByRole('button', { name: /^3 · Operaciones abiertas \([1-9]\d*\)$/ }));
  await click(futureRow.getByRole('button', { name: 'Detalle', exact: true }));
  await history.getByText('Brecha de cierre · 1,27%', { exact: true }).waitFor();
  assert((await book()).operations.at(-1).reference.instrument.id === future.reference.instrument.id, 'Operations retain their contract and spread after monitor removal and refresh');
  await page.evaluate(async id => {
    const values = await chrome.storage.local.get(null);
    for (const [key, value] of Object.entries(values)) {
      const operation = value?.operations?.find(o => o.id === id);
      if (!operation) continue;
      operation.legs[2].side = 1;
      await chrome.storage.local.set({ [key]: { ...value, revision: crypto.randomUUID() } });
    }
  }, future.id);
  await futureReference.locator('.ro-chip.buy').getByText('Long', { exact: true }).waitFor();
  await click(futureEdit);
  assert(await selectedC('Long C') === 'true' &&
    (await Promise.all(['Long C', 'Sin pata C', 'Short C'].map(name => cDirection(name).isDisabled()))).every(Boolean),
    'The recorded C direction is selected and locked when editing a partially closed operation');
  assert(await legSide('A').isDisabled() && await legSide('B').isDisabled() && await invert.isDisabled(),
    'All A/B direction controls are locked when editing a partially closed operation');
  await label('Comisión %').fill('0.1');
  await click(button('Guardar cambios')); await button('Registrar cierre').waitFor();
  assert((await reviewRecord(future.id)).legs[2].side === 1, 'Editing costs preserves an older executed C side');
  await reviewWaitHistory(future.id, [[50, 10, 10], [50, 10, 10], [1, 1]]);
  checks.push('A historical future preserves its selected C direction, conversion factor and partial exits during unrelated edits');

  await click(button('1 · Monitor'));
  await openPair();
  await choose('Instrumento A', 'AL30D'); await choose('Instrumento B', 'AL30');
  await label('Agregar referencia C').check();
  await choose('Referencia C · ej. DLR/SPOT', 'DLR/DIC26');
  await click(savePair);
  const reversedMonitor = page.locator('.ro-monitor-table tr').filter({ hasText: 'AL30D/AL30 vs DLR/DIC26' });
  await reversedMonitor.getByText(/brecha \(B\/A/).waitFor();
  await click(reversedMonitor.getByRole('button', { name: 'Abrir operación', exact: true }));
  await label('Fecha/hora de apertura · Argentina').fill('2026-01-02T11:00');
  await click(cDirection('Short C'));
  await choose('Instrumento A', 'BMA');
  assert(await selectedC('Short C') === 'true', 'Changing A to a peso instrument keeps the selected C direction');
  await choose('Instrumento A', 'AL30D');
  await click(invert);
  assert((await legSide('A').getAttribute('aria-label')).startsWith('AL30D Short Venta'), 'Inverting makes the dollar-denominated A leg Short');
  await label('Precio de entrada A').fill('50'); await label('Precio de entrada B').fill('80000');
  await label('Precio C al abrir').fill('1600');
  await label('Contratos C').fill('2'); await label('DDMM C (%)').fill('0');
  await label('Objetivo de brecha para el desarme (%)').fill('0.5');
  assert(await selectedC('Short C') === 'true' &&
    (await spreadCondition.innerText()).includes('Brecha ≥ objetivo') &&
    (await label('Brecha de entrada').innerText()) === '0,00%', 'A reversed DLR pair keeps the same economic spread, goal and C side');
  await click(button('Abrir operación')); await button('Registrar cierre').waitFor();
  const reversed = (await book()).operations.at(-1);
  assert(reversed.legs[0].instrument.symbol === 'AL30D' && reversed.legs[2].side === -1 &&
    reversed.reference.invertPair === true && reversed.reference.goal.comparison === 'above' && (await book()).schema >= 5,
    'The order of A and B persists with the normalized spread orientation');
  await label('Fecha/hora del cierre · Argentina').fill('2026-01-05T11:00');
  await label('Precio cierre A').fill('50'); await label('Precio cierre B').fill('82000'); await label('Precio cierre C').fill('1600');
  await click(button('Cerrar todo'));
  await history.getByText('Brecha de cierre · 2,50%', { exact: true }).waitFor();
  assert((await page.locator('.ro-detail-ratio').innerText()).includes('0,00% → 2,50%'), 'The reversed spread remains normalized in closed history and detail');
  checks.push('The inverse DLR pair preserves A/B order and uses the peso numerator across monitor, entry, goal and exit');

  for (const [ticker, side, value, color, nominal, price] of [
    ['D29E7', 'Long', '1', 'buy', '120', '158100'],
    ['D15E7', 'Short', '-1', 'sell', '350', '157550'],
  ]) {
    await click(button('1 · Monitor'));
    await openPair();
    await choose('Instrumento A', 'AL30'); await choose('Instrumento B', 'AL30D');
    await label('Agregar referencia C').check();
    await choose('Referencia C · ej. DLR/SPOT', ticker);
    assert(await page.getByRole('checkbox', { name: /dividir/i }).count() === 0, 'The C conversion requires no checkbox');
    await click(savePair);
    const monitor = page.locator('.ro-monitor-table tr').filter({ hasText: `MEP AL30 vs ${ticker}` });
    const setFactor = factor => page.evaluate(({ ticker, factor }) => {
      window.mainStore.securityStore.securities.find(security => security.id === ticker).refData.factor = factor;
    }, { ticker, factor });
    if (ticker === 'D29E7') {
      await monitor.getByRole('cell', { name: '1.580,00', exact: true }).waitFor();
      await setFactor(.02);
      await monitor.getByRole('cell', { name: '3.160,00', exact: true }).waitFor();
      await setFactor(.01);
      await monitor.getByRole('cell', { name: '1.580,00', exact: true }).waitFor();
      checks.push('The Monitor applies a catalog price-factor correction to a saved row without reentry');
    }
    await click(monitor.getByRole('button', { name: 'Abrir operación', exact: true }));
    await label('Fecha/hora de apertura · Argentina').fill('2026-01-02T11:00');
    await label('Precio de entrada A').fill('80000'); await label('Precio de entrada B').fill('50');
    assert(await selectedC('Sin pata C') === 'true' && await label('Nominales C').count() === 0, 'Letters start as reference-only');
    await click(cDirection(`${side} C`));
    assert(await selectedC(`${side} C`) === 'true' && await label('Factor monetario C').count() === 0 &&
      await label('Lote mínimo C').count() === 0 && await label('DDMM C (%)').inputValue() === '0.001' &&
      await referencePanel.getByText('Factor monetario 0,01 · Lote mínimo 1', { exact: true }).isVisible(),
      'The letter starts with native nominal units and an explicit side selection');
    assert(await label('Nominales C').inputValue() === '50', 'USD 50 of the dollar leg suggests 50 USD-linked nominals');
    const nominalControl = label('Nominales C'), priceControl = label('Precio ejecutado C');
    // Read the related boxes together. Keyboard focus can scroll the panel after a resize.
    const referenceLayout = () => referencePanel.evaluate(panel => {
      const card = panel.getBoundingClientRect();
      const direction = panel.parentElement.querySelector('.ro-reference-direction').getBoundingClientRect();
      const costs = panel.parentElement.querySelector('.ro-entry-costs').getBoundingClientRect();
      const [price, nominal] = [...panel.querySelectorAll('.ro-close-fields input')].map(input => input.getBoundingClientRect());
      return {
        directionAbove: direction.bottom <= card.top && Math.abs(direction.left - card.left) < 1,
        costsBeside: card.right <= costs.left && costs.top < card.top,
        quantityBelow: nominal.top >= price.bottom && Math.abs(nominal.left - price.left) < 1,
      };
    });
    assert((await referenceLayout()).quantityBelow, 'Nominal quantity is directly under the price at desktop width');
    await nominalControl.fill(nominal);
    if (ticker === 'D29E7') {
      await page.setViewportSize({ width: 1024, height: 950 });
      const mediumLayout = await referenceLayout();
      assert(mediumLayout.directionAbove && mediumLayout.costsBeside && mediumLayout.quantityBelow,
        'The button group stays above the reference and costs stay on the right at 1024 px');
      await page.setViewportSize({ width: 420, height: 950 });
      await page.keyboard.press('Tab');
      const narrowLayout = await referenceLayout();
      assert(narrowLayout.directionAbove, 'The position buttons stay above the C card at 420 px');
      assert(narrowLayout.quantityBelow, 'Nominal quantity is directly under the price at 420 px');
      const fields = [cDirection('Long C'), cDirection('Sin pata C'), cDirection('Short C'), priceControl, nominalControl, button('Usar cantidad sugerida')];
      for (const field of fields) {
        await field.focus();
        assert(await field.evaluate(el => {
          const { left, right } = el.getBoundingClientRect();
          return left >= 0 && right <= window.innerWidth && document.activeElement === el && el.matches(':focus-visible');
        }), 'Each changed third-leg field fits and has keyboard focus at 420 px');
      }
      await page.setViewportSize({ width: 1440, height: 1000 });
    }
    await priceControl.fill(price);
    const expected = ((1600 / (Number(price) * .01) - 1) * 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
    assert(await label('Brecha de entrada').innerText() === expected, 'Opening spread converts the raw letter price once');
    const savedPriceFactor = ticker === 'D29E7' ? .02 : .01;
    if (ticker === 'D29E7') {
      await setFactor(savedPriceFactor);
      const corrected = ((1600 / (Number(price) * savedPriceFactor) - 1) * 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + '%';
      const entrySpread = label('Brecha de entrada');
      await entrySpread.filter({ hasText: corrected }).waitFor({ timeout: 10000 });
      assert(await entrySpread.innerText() === corrected, 'The displayed entry spread uses the corrected catalogue factor');
      checks.push('A catalog correction reaches the new opening without altering executed price');
    }
    assert(await selectedC(`${side} C`) === 'true', 'The chosen side stays selected through price and quantity edits');
    await click(button('Abrir operación')); await button('Registrar cierre').waitFor();
    const letter = (await book()).operations.at(-1);
    assert(letter.legs[2].instrument.symbol === ticker && letter.legs[2].side === Number(value) &&
      letter.legs[2].instrument.quantityUnit === 'nominales' && letter.legs[2].quantity === Number(nominal) &&
      letter.legs[2].entry === Number(price) && letter.reference.entry === Number(price) &&
      letter.legs[2].factor === .01 && letter.reference.instrument.priceFactor === savedPriceFactor && !Object.hasOwn(letter.reference, 'divisor'),
      'The raw execution and catalogue conversion factor are stored separately');
    if (ticker === 'D29E7') await setFactor(.01);
    const row = page.locator(`.ro-operations-table tr[data-row-id="${letter.id}"]`);
    const chip = row.locator(`.ro-reference-position .ro-chip.${color}`);
    await chip.getByText(ticker, { exact: true }).waitFor();
    await chip.getByText(side, { exact: true }).waitFor();
    await spotDetail.locator(`.ro-reference-position .ro-chip.${color}`).getByText(ticker, { exact: true }).waitFor();
  }
  checks.push('D29E7 and D15E7 record manually chosen Long and Short positions in nominal units and show their chips next to A and B');

  await futureRow.getByRole('button', { name: 'Detalle', exact: true }).click();
  await page.setViewportSize({ width: 320, height: 950 });
  const detailHeading = spotDetail.locator('.ro-detail-position');
  assert(await detailHeading.evaluate(el => el.scrollWidth > el.clientWidth), 'At narrow width the detail heading scrolls without wrapping the chips');
  await page.locator('.ro-operations-table tbody tr').last().getByRole('button', { name: 'Eliminar', exact: true }).focus();
  await page.keyboard.press('Tab');
  assert(await detailHeading.evaluate(el => document.activeElement === el && el.matches(':focus-visible')), 'The narrow heading is reachable with Tab');
  await page.keyboard.press('ArrowRight');
  await wait(() => document.querySelector('.ro-detail-position').scrollLeft > 0);
  checks.push('At 320 px the operation chips stay on one line and C is reachable by scrolling the detail header with the keyboard');

  await page.setViewportSize({ width: 1440, height: 1000 });
  await click(button('1 · Monitor'));
  const letterComparison = page.locator('.ro-monitor-table tr').filter({ hasText: 'MEP AL30 vs D29E7' });
  await click(letterComparison.getByRole('button', { name: 'Abrir operación', exact: true }));
  await label('Fecha/hora de apertura · Argentina').fill('2026-01-02T11:00');
  await label('Precio de entrada A').fill('80000'); await label('Precio de entrada B').fill('50');
  await click(cDirection('Long C'));
  await label('Precio ejecutado C').fill('158000');
  await click(cDirection('Sin pata C'));
  assert(await selectedC('Sin pata C') === 'true' && await label('Nominales C').count() === 0 &&
    await label('Precio C al abrir').inputValue() === '158000', 'Removing the position leaves the letter reference available');
  await click(button('Abrir operación')); await button('Registrar cierre').waitFor();
  const referenceOnly = (await book()).operations.at(-1);
  assert(referenceOnly.legs.length === 2 && referenceOnly.reference.instrument.symbol === 'D29E7' && referenceOnly.reference.entry === 158000,
    'Saving Sin pata C records the benchmark with two operated legs');
  checks.push('Sin pata C saves only A/B legs and retains the original reference price');
  const referenceOnlyRow = page.locator(`.ro-operations-table tr[data-row-id="${referenceOnly.id}"]`);
  await click(referenceOnlyRow.getByRole('button', { name: 'Eliminar', exact: true }));
  await removeDialog.waitFor();
  await page.evaluate(async id => {
    const values = await chrome.storage.local.get(null);
    const [key, value] = Object.entries(values).find(([, stored]) => stored?.operations?.some(o => o.id === id));
    value.operations.find(o => o.id === id).commission = .1;
    await chrome.storage.local.set({ [key]: { ...value, revision: crypto.randomUUID() } });
  }, referenceOnly.id);
  await click(confirmRemove);
  await page.getByRole('alert').filter({
    hasText: /^(La operación cambió\. Revisala antes de eliminarla\.|Otra pestaña actualizó este registro\. Revisá los datos actualizados antes de repetir el cambio\.)$/,
  })
    .and(page.locator(':focus')).waitFor();
  assert((await book()).operations.find(o => o.id === referenceOnly.id)?.commission === .1,
    'Confirmation cannot delete an open record changed after the dialog appeared');
  checks.push('Confirmation rejects changes to a record made in another tab before deletion');

  const popoverSupport = await page.evaluateHandle(() => {
    const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'showPopover');
    Object.defineProperty(HTMLElement.prototype, 'showPopover', { value: undefined, configurable: true, writable: true });
    return original;
  });
  try {
    await click(button('1 · Monitor'));
    const fallback = page.locator('details.ro-column-fallback');
    const gear = fallback.locator('summary');
    await gear.press('Enter');
    const option = fallback.getByRole('checkbox', { name: 'Último A', exact: true });
    await option.waitFor();
    await option.press('Escape');
    await option.waitFor({ state: 'hidden' });
    assert(await gear.evaluate(control => document.activeElement === control) && await monitorRows.first().isVisible(),
      'Escape from the fallback menu returns focus to the gear and keeps the Monitor open');
  } finally {
    await page.evaluate(original => Object.defineProperty(HTMLElement.prototype, 'showPopover', original), popoverSupport);
    await popoverSupport.dispose();
  }
  checks.push('The columns gear uses a keyboard-accessible disclosure when Popover API is unavailable');

  const holdMonthlyGoal = () => page.evaluate(() => {
    const store = mainStore.seriesStore;
    window.monthlyGoalRequested = false;
    const pending = new Promise(resolve => { window.releaseMonthlyGoal = resolve; });
    mainStore.seriesStore = { ...store, async getDailySeries(id, from, to) {
      const day = 86400;
      if (id === 'BMA' && to - from > 100 * day && Date.now() / 1000 - to < 2 * day) {
        window.monthlyGoalRequested = true;
        await pending;
      }
      return store.getDailySeries(id, from, to);
    } };
  });
  const skipGoal = button('Omitir objetivo');
  await holdMonthlyGoal();
  await click(openBmaGgal);
  try {
    await wait(() => window.monthlyGoalRequested === true);
    await skipGoal.focus();
  } finally {
    await page.evaluate(() => window.releaseMonthlyGoal());
  }
  await monthlyHint.waitFor();
  assert(await focusIs(ratioGoal) && await goalMatches(125),
    'Completing the history returns focus from the disappearing skip button to the populated goal');
  await click(backToMonitor);
  await holdMonthlyGoal();
  await click(openBmaGgal);
  try {
    await wait(() => window.monthlyGoalRequested === true);
    await label('Precio de entrada A').fill('100');
    await label('Precio de entrada B').fill('50');
    assert(await submitEntry.isDisabled() && await ratioGoal.inputValue() === '', 'The auto goal is still loading');
    await page.setViewportSize({ width: 420, height: 1000 });
    await checkEntryActionsLayout(420, 'Ratio ≥ objetivo', 'stacked');
    await checkControlColor(skipGoal);
    await skipGoal.press('Enter');
    assert(await focusIs(ratioGoal) && await submitEntry.isEnabled(), 'Omitting a pending goal returns focus and enables registration');
    await click(submitEntry);
    await button('Registrar cierre').waitFor();
    assert((await book()).operations.at(-1).targetRatio === null, 'The operation saves without a goal while the history is still pending');
  } finally {
    await page.evaluate(() => window.releaseMonthlyGoal());
  }
  checks.push('A pending monthly history keeps keyboard focus when it completes or is omitted and can be omitted before saving');

  return { checks, count: checks.length, productionBundle: true, syntheticOnly: true };
}
