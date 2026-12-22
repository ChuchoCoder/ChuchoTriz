// Full production bundle + real ratios reader; simulated native stores on loopback only.
async (page) => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url()) || !await page.evaluate(() => !!window.ratiosFixture)) throw Error("The offline ratios fixture is required.");
  const origin = new URL(page.url()).origin;
  const blocked = [];
  await page.route('**/*', route => {
    const target = new URL(route.request().url()).origin;
    if (target === origin) return route.continue();
    blocked.push(target);
    return route.abort();
  });
  await page.addInitScript(() => {
    window.ratiosStateRequests = 0;
    let loadCatalogue;
    const delayed = sessionStorage.getItem('ct-delay-ratios-catalog');
    if (delayed) {
      sessionStorage.removeItem('ct-delay-ratios-catalog');
      if (delayed === 'hidden') {
        window.addEventListener('DOMContentLoaded', () => { document.querySelector('.WidgetsComponentsPopoverList').style.display = 'none'; }, { once: true });
      }
      Object.defineProperty(window, 'mainStore', { configurable: true, set(store) {
        delete window.mainStore;
        const catalogue = store.securityStore;
        window.mainStore = { ...store, securityStore: undefined };
        loadCatalogue = () => { window.mainStore.securityStore = catalogue; window.ratiosCatalogueReady = true; };
      } });
    }
    window.addEventListener('message', event => {
      if (event.origin !== location.origin || event.data?.kind !== 'request' || event.data?.method !== 'ratiosState') return;
      if (++window.ratiosStateRequests === 4 && loadCatalogue) setTimeout(loadCatalogue, 100);
    });
  });
  await page.evaluate(() => {
    localStorage.removeItem('ct-ratios-fixture-main');
    localStorage.removeItem('ct-ratios-fixture-alternate');
    sessionStorage.setItem('ct-delay-ratios-catalog', '1');
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const checks = [];
  const assert = (ok, detail) => { if (!ok) throw Error(detail); checks.push(detail); };
  const wait = fn => page.waitForFunction(fn, null, { polling: 100, timeout: 12000 });
  const idle = () => wait(() => !!document.querySelector('.ct-ratios-add') && !document.querySelector('.ct-ratios-add').disabled);
  const b = name => page.getByRole('button', { name, exact: true });
  const select = async (index, query, symbol, detail = 'ARS') => {
    const picker = page.locator('.ct-ratio-picker').nth(index);
    await picker.getByRole('combobox').fill(query, { force: true });
    await page.waitForFunction(i => !!document.querySelectorAll('.ct-ratio-picker')[i]?.querySelector('[role=option]'), index, { polling: 100, timeout: 6000 });
    const options = picker.getByRole('option').filter({ hasText: detail });
    const chosen = options.filter({ has: page.locator('strong', { hasText: new RegExp('^' + symbol + '$') }) });
    await chosen.click();
  };
  const save = async () => { await page.locator('.ct-ratios button[type=submit]').click(); await wait(() => !document.querySelector('.ct-ratios-editor')); await idle(); };
  const addPair = async (a, aSymbol, bb, bSymbol, aDetail, bDetail) => {
    if (!await page.locator('.ct-ratios-editor').count()) await b('Agregar ratio').click();
    await select(0, a, aSymbol, aDetail); await select(1, bb, bSymbol, bDetail); await save();
  };
  const snapshot = () => page.evaluate(() => window.mainStore.dashboardStore.currentDashboard.layout.map(w => ({ component: w.component, x: w.x, y: w.y, w: w.w, h: w.h, settings: JSON.parse(JSON.stringify(w.settings)) })));
  const reads = () => page.evaluate(() => window.ratiosStateRequests);
  const staysIdle = async detail => {
    // Observe more than two polling intervals to detect accidental rescheduling.
    const start = await reads();
    await page.waitForTimeout(3200);
    assert(await reads() === start, detail);
  };
  const before = await snapshot();
  await page.waitForFunction(() => document.querySelector('.ct-ratios-add')?.disabled === false, null, { timeout: 20000 });
  assert(await reads() === 5, 'An open menu recovers when Matriz hydrates after the fast startup attempts without a DOM change');
  await staysIdle('A dashboard without ratios does not poll even with the widget menu mounted');
  await page.evaluate(() => sessionStorage.setItem('ct-delay-ratios-catalog', 'hidden'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  await wait(() => window.ratiosCatalogueReady);
  assert(await reads() === 4, 'A hidden menu stops after the fast startup attempts');
  await page.evaluate(() => { document.querySelector('.WidgetsComponentsPopoverList').style.removeProperty('display'); });
  await idle();
  assert(await reads() === 5, 'Revealing an already mounted menu refreshes its availability');
  await page.evaluate(() => {
    const popover = document.querySelector('.WidgetsComponentsPopoverList');
    popover.remove();
    document.body.insertAdjacentHTML('beforeend', '<aside id="ToolPanel"><div class="ToolContent"><header class="ToolContentHeaderText"><span>Otro panel</span></header></div></aside>');
  });
  await b('Panel de ratios - ChuchoTriz').waitFor({ state: 'detached' });
  await page.locator('.ToolContentHeaderText span').evaluate(label => { label.textContent = 'Nuevo widget'; });
  await idle();
  const menuChoices = page.locator('#ToolPanel .ct-ratios-add');
  const widgetChoices = [
    'Panel de ratios - ChuchoTriz',
    'Grafico intradiario de ratio - ChuchoTriz',
    'Calculadora de ratios - ChuchoTriz',
  ];
  for (const name of widgetChoices) {
    await menuChoices.and(page.getByRole('button', { name, exact: true, disabled: false })).waitFor({ state: 'visible' });
  }
  assert(await menuChoices.count() === widgetChoices.length,
    'A nested drawer title change exposes the Ratios panel, intraday chart and calculator');
  await page.locator('.ToolContentHeaderText span').evaluate(label => { label.textContent = 'Otro panel'; });
  await b('Panel de ratios - ChuchoTriz').waitFor({ state: 'detached' });
  await page.evaluate(() => {
    document.getElementById('ToolPanel').remove();
    document.querySelector('.CustomDashboard').insertAdjacentHTML('afterbegin', '<div class="WidgetsComponentsPopoverList"></div>');
  });
  await idle();
  await page.waitForTimeout(150);
  await page.evaluate(() => {
    window.ratiosFixture.connected(false);
    document.querySelector('.ct-ratios-add').click();
  });
  await page.locator('.ct-ratios-menu-error').filter({ hasText: 'Cambió el dashboard' }).waitFor();
  await wait(() => document.querySelector('.ct-ratios-add')?.title.includes('Mercado desconectado'));
  assert((await snapshot()).length === before.length, 'A rejected write refreshes the stale context without adding a widget');
  await b('Panel de ratios - ChuchoTriz').click(); await idle();
  await page.evaluate(() => window.ratiosFixture.connected(true));
  const defaults = ['MEP AL30', 'CCL AL30', 'CANJE AL30', 'GD30/AL30', 'BMA/GGAL', 'ALUA/TXAR', 'PESOS - 7D/PESOS - 1D', 'MEP AL30 vs DLR/SPOT', 'CCL AL30 vs DLR/SPOT'];
  assert(JSON.stringify(await page.locator('.ct-ratios-pair strong').allTextContents()) === JSON.stringify(defaults), 'New widgets start with all nine requested pairs in order');
  await wait(() => [...document.querySelectorAll('.ct-ratios-value')].every(e => e.textContent !== '—'));
  const marketQuotes = page.locator('.ct-ratios-quote');
  const colorContrast = locator => locator.evaluateAll(cells => {
    const luminance = color => {
      const [r, g, b] = color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => value / 255)
        .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
      return .2126 * r + .7152 * g + .0722 * b;
    };
    return cells.map(cell => {
      const text = getComputedStyle(cell);
      const surface = luminance(getComputedStyle(cell.closest('.ct-ratios')).backgroundColor);
      const ink = luminance(text.color);
      return { siteColor: text.getPropertyValue('--lst-color').trim(), color: text.color,
        contrast: (Math.max(ink, surface) + .05) / (Math.min(ink, surface) + .05) };
    });
  });
  const light = await page.evaluate(() => document.documentElement.dataset.theme === 'dma_day');
  async function checkQuoteContrast(surface) {
    const quotes = await colorContrast(marketQuotes);
    assert(quotes.length > 0 && quotes.every(quote => !quote.siteColor && quote.contrast >= 4.5
      && (light || quote.color === 'rgb(3, 155, 229)')),
    'Quote fallback meets 4.5:1 ' + surface + '; minimum: ' + Math.min(...quotes.map(quote => quote.contrast)).toFixed(2));
  }
  await checkQuoteContrast('with the site surface');
  const widget = page.locator('.ct-ratios');
  const negativeChanges = widget.locator('.ct-ratios-down');
  async function checkNegativeContrast(surface) {
    const changes = await colorContrast(negativeChanges);
    assert(changes.length > 0 && changes.every(change => change.contrast >= 4.5),
      'Negative changes meet 4.5:1 ' + surface + '; minimum: ' + Math.min(...changes.map(change => change.contrast)).toFixed(2));
  }
  await widget.evaluate(node => node.style.setProperty('--red-counter', 'initial'));
  await checkNegativeContrast('with the site surface');
  const palette = ['--panel-body-background', '--text-color', '--green-counter', '--red-counter', '--equal-letter-color'];
  await widget.evaluate((node, tokens) => {
    for (const token of tokens) node.style.setProperty(token, 'initial');
  }, palette);
  await checkQuoteContrast('without the site palette');
  await checkNegativeContrast('without the site palette');
  assert((await colorContrast(widget.locator('.ct-ratios-value'))).every(value => value.contrast >= 4.5),
    'Ratio values remain legible with the fallback surface');
  if (light) {
    const changes = await colorContrast(widget.locator('.ct-ratios-up, .ct-ratios-down, .ct-ratios-flat'));
    assert(changes.length > 0 && changes.every(change => change.contrast >= 4.5),
      'Daily changes remain legible without the light site palette');
  }
  await widget.evaluate((node, tokens) => {
    for (const token of tokens) node.style.removeProperty(token);
  }, palette);
  await widget.evaluate(node => {
    node.style.setProperty('--lst-color', '#7650a1');
    node.style.setProperty('--red-counter', '#d49aaf');
  });
  assert(await marketQuotes.evaluateAll(cells => cells.every(cell => getComputedStyle(cell).color === 'rgb(118, 80, 161)')),
    'The site quote color overrides the themed fallback');
  assert(await negativeChanges.evaluateAll(cells => cells.every(cell => getComputedStyle(cell).color === 'rgb(212, 154, 175)')),
    'The site negative change color overrides the themed fallback');
  await widget.evaluate(node => {
    node.style.removeProperty('--lst-color');
    node.style.removeProperty('--red-counter');
  });
  assert(JSON.stringify(await page.locator('.ct-ratios-value').allTextContents().then(values => values.map(v => v.includes('%')))) === JSON.stringify([false, false, false, true, true, true, true, true, true]), 'Default pair formats follow the native catalogue currencies');
  const expectedSpread = (denominator, official) => ((70000 / denominator / official - 1) * 100).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'exceptZero' }) + '% (' + Math.abs(70000 / denominator - official).toLocaleString('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ')';
  const initialMep = page.locator('.ct-ratios tbody tr').filter({ hasText: 'MEP AL30 vs DLR/SPOT' });
  const initialCcl = page.locator('.ct-ratios tbody tr').filter({ hasText: 'CCL AL30 vs DLR/SPOT' });
  const waitSpreads = async official => {
    for (const [label, denominator] of [['MEP AL30 vs DLR/SPOT', 50], ['CCL AL30 vs DLR/SPOT', 51]]) {
      await page.waitForFunction(({ label, expected }) => [...document.querySelectorAll('.ct-ratios tbody tr')].find(r => r.querySelector('strong')?.textContent === label)?.querySelector('.ct-ratios-value').textContent === expected, { label, expected: expectedSpread(denominator, official) });
    }
  };
  await waitSpreads(1572.5);
  assert(true, 'Both default MEP and CCL spreads use their own bond denominator and the official reference');
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await staysIdle('A hidden document pauses polling even with a populated widget');
  await page.evaluate(() => {
    window.ratiosFixture.price('rx_DDF_DLR_SPOT', 1580);
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await waitSpreads(1580);
  assert(true, 'Returning to the document refreshes a quote that changed while hidden');
  await page.addStyleTag({ content: 'body { min-height: 2600px; }' });
  await page.evaluate(() => { window.scrollTo(0, document.body.scrollHeight); });
  assert(await page.locator('[data-ct-ratios-slot]').first().evaluate(slot => slot.getBoundingClientRect().bottom <= 0), 'The Ratios widget is above the viewport after scrolling');
  await page.waitForTimeout(150);
  await staysIdle('A widget out of view does not keep its polling timer running');
  await page.evaluate(() => window.ratiosFixture.price('rx_DDF_DLR_SPOT', 1590));
  await page.evaluate(() => { window.scrollTo(0, 0); });
  await waitSpreads(1590);
  assert(true, 'A widget refreshes when it becomes visible again');
  await page.evaluate(() => window.ratiosFixture.price('rx_DDF_DLR_SPOT', 1600)); await waitSpreads(1600);
  assert(true, 'One official-dollar update refreshes both default spreads independently');
  await page.evaluate(() => window.mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_SPOT').md.refp = undefined);
  await wait(() => [...document.querySelectorAll('.ct-ratios tbody tr')].filter(r => r.querySelector('strong')?.textContent.includes(' vs DLR/SPOT')).every(r => r.cells[5].textContent === '—'));
  assert(await initialCcl.locator('.ct-ratios-value').innerText() === expectedSpread(51, 1600), 'Missing official daily reference keeps the CCL spread and hides only its daily variation');
  await page.evaluate(() => {
    const ss = window.mainStore.securityStore.securities;
    for (const id of ['AL30-2', 'AL30D-2', 'AL30C-2']) ss.find(s => s.id === id).md.refdStr = '2026-11-19';
    Object.assign(ss.find(s => s.id === 'rx_DDF_DLR_SPOT').md, { refp: 1565, refdStr: '2026-11-18' });
  });
  await wait(() => [...document.querySelectorAll('.ct-ratios tbody tr')].filter(r => r.querySelector('strong')?.textContent.includes(' vs DLR/SPOT')).every(r => r.cells[5].title === 'Referencias de fechas distintas'));
  assert(true, 'A mismatched official reference date hides the daily variation of both spreads');
  await page.evaluate(() => window.ratiosFixture.connected(false));
  await wait(() => [...document.querySelectorAll('.ct-ratios tbody tr')].filter(r => r.querySelector('strong')?.textContent.includes(' vs DLR/SPOT')).every(r => r.querySelector('.ct-ratios-value').textContent === '—' && r.cells[3].textContent === '—'));
  assert(true, 'Disconnect clears the official quote and both compound spreads');
  await page.evaluate(() => { const s = window.mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_SPOT'); Object.assign(s.md, { seq: 0, lst: 1572.5, refdStr: '2026-11-19' }); window.ratiosFixture.connected(true); });
  await waitSpreads(1572.5);
  assert(true, 'Reconnect accepts a reset official sequence and restores both default spreads');
  assert(await initialMep.getByRole('button', { name: 'Invertir MEP AL30 vs DLR/SPOT', exact: true }).isDisabled(), 'Default compound rows cannot invert only their bond legs');
  const seeded = await snapshot();
  await page.reload({ waitUntil: 'domcontentloaded' }); await idle();
  assert(JSON.stringify(await snapshot()) === JSON.stringify(seeded), 'Default pairs and their identities persist after reloading');
  await b('Editar MEP AL30 vs DLR/SPOT').click();
  const editor = page.locator('.ct-ratios-editor');
  const numerator = editor.getByRole('combobox', { name: 'A · Numerador', exact: true });
  const denominator = editor.getByRole('combobox', { name: 'B · Denominador', exact: true });
  const referenceTicker = editor.getByRole('combobox', { name: 'Referencia C · ej. Dólar oficial', exact: true });
  const hasFocus = control => control.evaluate(element => document.activeElement === element);
  assert(await hasFocus(numerator), 'Editing a saved comparison starts in A');
  await numerator.fill('al30'); await page.keyboard.press('Tab');
  await numerator.locator('..').locator('small[title="AL30-2"]').waitFor();
  assert(await hasFocus(denominator), 'Tab moves from A to B and resolving A leaves focus in B');
  await denominator.fill('al30d'); await page.keyboard.press('Tab');
  await denominator.locator('..').locator('small[title="AL30D-2"]').waitFor();
  assert(await hasFocus(referenceTicker), 'Tab moves from B to C and resolving B leaves focus in C');
  await page.keyboard.press('Shift+Tab');
  assert(await hasFocus(denominator), 'Shift+Tab returns from C to B');
  await b('Cancelar').click();

  await page.evaluate(() => { window.mainStore.securityStore.securities.find(s => s.id === 'AL30C-2').currency = 'USD'; });
  for (const [name, generic] of [['CCL AL30', 'AL30/GD30'], ['CANJE AL30', 'AL30D/GD30']]) {
    await b('Editar ' + name).click(); await select(1, 'GD30', 'GD30'); await save();
    await b('Editar ' + generic).click(); await select(1, 'AL30C', 'AL30C', 'USD'); await save();
    await b('Editar ' + name).waitFor();
  }
  await page.reload({ waitUntil: 'domcontentloaded' }); await idle();
  const savedCablePairs = (await snapshot()).find(w => w.component === 'ChuchoTrizRatiosWidget').settings.chuchotrizRatios.pairs
    .filter(pair => pair.b.id === 'AL30C-2' && !pair.c);
  assert(savedCablePairs.length === 2 && savedCablePairs.every(pair => pair.b.currency === 'USD'), 'Edited rows persisted the USD cable descriptor');
  assert(JSON.stringify(await page.locator('.ct-ratios-pair strong').allTextContents()) === JSON.stringify(defaults), 'Edited CCL and CANJE keep their names after reloading with a USD cable descriptor');
  for (const pair of defaults) { await b('Eliminar ' + pair).click(); await idle(); }
  await page.reload({ waitUntil: 'domcontentloaded' }); await idle();
  assert(await page.locator('.ct-ratios tbody tr').count() === 0, 'Deleted defaults do not reappear in an existing widget after reloading');
  await b('Agregar ratio').click();
  assert(await page.locator('.ct-ratio-picker input').first().evaluate(input => document.activeElement === input), 'Opening the ratio editor focuses the numerator input');
  await b('Cancelar').click(); await b('Agregar ratio').click();
  assert(await page.locator('.ct-ratio-picker input').first().evaluate(input => document.activeElement === input), 'Reopening the ratio editor focuses the numerator again');
  for (const [index, ticker] of ['BMA', 'GGAL'].entries()) {
    const input = page.locator('.ct-ratio-picker input').nth(index);
    await input.fill(ticker, { force: true }); await input.press('Tab');
    if (index === 0) assert(await page.locator('.ct-ratio-picker input').nth(1).evaluate(input => document.activeElement === input), 'Tab moves directly from numerator to denominator');
    await page.waitForFunction(i => document.querySelectorAll('.ct-ratio-picker')[i]?.querySelector('[role=status]')?.textContent.includes('ARS'), index, { polling: 100 });
    if (index === 0) assert(await page.locator('.ct-ratio-picker input').nth(1).evaluate(input => document.activeElement === input), 'Resolving the numerator ticker preserves focus in the denominator');
    if (index === 0) {
      await page.locator('.ct-ratio-picker input').nth(1).press('Shift+Tab');
      assert(await input.evaluate(input => document.activeElement === input), 'Shift+Tab returns directly from denominator to numerator');
      await input.press('Tab');
    }
  }
  assert(await page.getByLabel('Formato del ratio').inputValue() === 'percent', 'Same-currency BMA/GGAL defaults to percent');
  await select(1, 'AL30D', 'AL30D', 'USD');
  assert(await page.getByLabel('Formato del ratio').inputValue() === 'number', 'Changing the new pair to different currencies defaults to number');
  await select(1, 'GGAL', 'GGAL');
  assert(await page.getByLabel('Formato del ratio').inputValue() === 'percent', 'The automatic default follows the selected currencies until manually chosen');
  await save();
  await wait(() => document.querySelector('.ct-ratios-value')?.textContent === '9,09%');
  assert(true, 'The inferred percent format is saved with the new pair');
  await b('Editar BMA/GGAL').click();
  await page.getByLabel('Formato del ratio').selectOption('number');
  await select(1, 'AL30D', 'AL30D', 'USD'); await select(1, 'GGAL', 'GGAL');
  assert(await page.getByLabel('Formato del ratio').inputValue() === 'number', 'An explicit format choice is preserved when changing instruments');
  await save();
  assert(true, 'Exact typed tickers resolve on blur without selecting a suggestion');
  await wait(() => document.querySelector('.ct-ratios-value')?.textContent === '1,090909');
  assert((await page.locator('.ct-ratios tbody tr').first().innerText()).includes('+9,09%'), 'BMA/GGAL uses last prices and exact daily ratio variation');
  await addPair('ALUA', 'ALUA', 'TXAR', 'TXAR');
  await addPair('AL30', 'AL30', 'AL30D', 'AL30D', 'ARS', 'USD');
  assert((await page.locator('.ct-ratios-value').nth(1).innerText()).endsWith('%') && !(await page.locator('.ct-ratios-value').nth(2).innerText()).endsWith('%'), 'Each new pair independently defaults by currency, without inheriting a previous manual choice');
  assert(await page.locator('.ct-ratios tbody tr').count() === 3, 'Three independently selected ratios coexist in one widget');
  assert((await page.locator('.ct-ratios tbody tr').nth(2).innerText()).includes('1.400,00'), 'ARS/USD bond ratio divides raw published prices without conversion');
  await page.evaluate(() => window.ratiosFixture.price('BMA-2', 13000));
  await wait(() => document.querySelector('.ct-ratios-value')?.textContent === '1,181818');
  assert(true, 'Quote update refreshes the ratio');
  await b('Editar BMA/GGAL').click();
  await page.getByLabel('Formato del ratio').selectOption('percent'); await save();
  await wait(() => document.querySelector('.ct-ratios-value')?.textContent === '18,18%');
  assert((await page.locator('.ct-ratios-value').nth(2).innerText()) === '1.400,00', 'Percent uses (A/B - 1) times 100 and each row keeps its own format');
  await page.reload({ waitUntil: 'domcontentloaded' }); await idle();
  await wait(() => document.querySelector('.ct-ratios-value')?.textContent === '9,09%');
  assert(true, 'Per-row percent format survives a full reload');
  await b('Editar BMA/GGAL').click();
  assert(await page.getByLabel('Formato del ratio').inputValue() === 'percent', 'Editor restores the persisted format');
  await page.getByLabel('Formato del ratio').selectOption('number'); await save();
  await page.evaluate(() => window.ratiosFixture.price('BMA-2', 13000));
  await wait(() => document.querySelector('.ct-ratios-value')?.textContent === '1,181818');
  await b('Invertir BMA/GGAL').click(); await idle();
  await wait(() => document.querySelector('.ct-ratios-pair strong')?.textContent === 'GGAL/BMA');
  assert((await page.locator('.ct-ratios tbody tr').first().innerText()).includes('-15,38%'), 'Inverting A/B recomputes the ratio and its daily variation');
  await b('Editar ALUA/TXAR').click();
  await select(0, 'AL30', 'AL30 CI'); await save();
  assert((await page.locator('.ct-ratios tbody tr').nth(1).innerText()).includes('AL30 CI/TXAR'), 'Editing preserves settlement in the ticker without repeating it');
  await b('Agregar ratio').click();
  await select(0, 'AL30', 'AL30'); await select(1, 'AL30D', 'AL30D', 'USD');
  await page.locator('.ct-ratios button[type=submit]').click();
  await wait(() => document.querySelector('.ct-ratios-issue')?.textContent.includes('ya está'));
  assert(await page.locator('.ct-ratios tbody tr').count() === 3, 'Duplicate pairs are rejected without changing the saved table');
  await b('Cancelar').click();
  await page.evaluate(() => window.ratiosFixture.price('GGAL-2', undefined));
  await wait(() => document.querySelector('.ct-ratios-value')?.getAttribute('title') === 'Sin último precio');
  assert(true, 'Missing last price is never replaced with a reference or a bid/ask');
  await page.evaluate(() => { window.ratiosFixture.price('GGAL-2', 11000); window.mainStore.securityStore.securities.find(s => s.id === 'GGAL-2').md.refp = undefined; });
  await wait(() => document.querySelector('.ct-ratios tbody tr td:nth-child(5)')?.getAttribute('title') === 'Sin referencia diaria');
  assert(true, 'Missing daily reference hides only the daily variation');
  await page.evaluate(() => window.ratiosFixture.connected(false));
  await wait(() => document.querySelector('.ct-ratios-issue')?.textContent.includes('desconectado'));
  assert(await page.locator('.ct-ratios-value').first().getAttribute('title') === 'Sin último precio', 'Disconnect clears displayed quote values');
  await page.evaluate(() => { const s = window.mainStore.securityStore.securities.find(s => s.id === 'GGAL-2'); s.md.refp = 10000; s.md.seq = 0; window.ratiosFixture.connected(true); });
  await wait(() => document.querySelector('.ct-ratios-value')?.textContent === '0,846154');
  assert(true, 'Reconnect accepts a reset market sequence');
  await b('Eliminar MEP AL30').click(); await idle();
  assert(await page.locator('.ct-ratios tbody tr').count() === 2, 'Deleting a pair preserves the other pairs');
  await b('Panel de ratios - ChuchoTriz').click(); await idle();
  assert(await page.locator('.ct-ratios').count() === 2, 'Multiple ratio widgets can be added');
  await page.locator('.ct-ratios').nth(1).getByRole('button', { name: 'Cerrar widget de ratios' }).click(); await idle();
  assert(await page.locator('.ct-ratios').count() === 1 && await page.locator('.ct-ratios tbody tr').count() === 2, 'Closing a new default widget does not delete another widget');
  const handle = await b('Redimensionar Ratios').boundingBox();
  await page.mouse.move(handle.x + 10, handle.y + 10); await page.mouse.down(); await page.mouse.move(handle.x + 90, handle.y + 50); await page.mouse.up(); await idle();
  const resized = await snapshot();
  assert(resized.find(w => w.component === 'ChuchoTrizRatiosWidget').w === 640, 'Pointer resize updates the compact native widget size');
  await page.evaluate(() => window.ratiosFixture.switchDashboard());
  await wait(() => !document.querySelector('.ct-ratios'));
  assert(true, 'Changing dashboards removes the previous dashboard table');
  await page.evaluate(() => window.ratiosFixture.switchDashboard()); await wait(() => !!document.querySelector('.ct-ratios')); await idle();
  await page.reload({ waitUntil: 'domcontentloaded' }); await wait(() => !!document.querySelector('.ct-ratios')); await idle();
  const after = await snapshot();
  assert(JSON.stringify(after) === JSON.stringify(resized), 'Pairs, identity, revisions and geometry persist after a complete reload');
  assert(JSON.stringify(before[0]) === JSON.stringify(after[0]), 'The native control widget remains unchanged');
  await b('Agregar ratio').click();
  await select(0, 'AL30', 'AL30', 'ARS'); await select(1, 'AL30D', 'AL30D', 'USD');
  await page.getByLabel('Comparar A/B con una referencia', { exact: true }).check();
  const reference = page.getByLabel('Referencia C · ej. Dólar oficial', { exact: true });
  assert(await hasFocus(reference), 'Enabling the comparison focuses the new reference input');
  await reference.fill('Dólar oficial'); await reference.blur();
  await wait(() => [...document.querySelectorAll('.ct-ratio-picker small')].some(e => e.title === 'rx_DDF_DLR_SPOT'));
  assert(await page.getByLabel('Formato del ratio', { exact: true }).inputValue() === 'percent', 'MEP/official comparison defaults to percent');
  await save();
  const spread = page.locator('.ct-ratios tbody tr').filter({ hasText: 'MEP AL30 vs DLR/SPOT' });
  await spread.waitFor();
  await wait(() => [...document.querySelectorAll('.ct-ratios-value')].some(e => e.textContent === '-10,97% (172,50)'));
  assert((await spread.innerText()).includes('1.572,50'), 'Comparison shows the native official dollar separately from the bond prices');
  assert(await spread.getByRole('button', { name: 'Invertir MEP AL30 vs DLR/SPOT', exact: true }).isDisabled(), 'Composite inversion cannot accidentally invert only its bond legs');
  assert((await snapshot()).find(w => w.component === 'ChuchoTrizRatiosWidget').settings.chuchotrizRatios.schema === 2, 'Composite widgets use a schema rejected by older readers');
  await page.reload({ waitUntil: 'domcontentloaded' }); await spread.waitFor();
  await wait(() => [...document.querySelectorAll('.ct-ratios-value')].some(e => e.textContent === '-10,97% (172,50)'));
  assert((await spread.innerText()).includes('1.572,50'), 'Reference C and spread persist after reload');
  await page.evaluate(() => window.ratiosFixture.price('rx_DDF_DLR_SPOT', 1600));
  await wait(() => [...document.querySelectorAll('.ct-ratios-value')].some(e => e.textContent === '-12,50% (200,00)'));
  assert(true, 'Updating only the dollar quote refreshes the spread');
  await page.evaluate(() => window.ratiosFixture.price('rx_DDF_DLR_SPOT', 0));
  await wait(() => [...document.querySelectorAll('.ct-ratios-value')].some(e => e.title === 'Sin cotización válida de la referencia C' && e.textContent === '—'));
  assert(true, 'Zero or missing comparison quote never falls back to raw MEP');
  await spread.getByRole('button', { name: 'Editar MEP AL30 vs DLR/SPOT', exact: true }).click();
  assert(await reference.inputValue() === 'DLR/SPOT', 'Editing restores reference C');
  await page.getByLabel('Comparar A/B con una referencia', { exact: true }).uncheck(); await save();
  assert(true, 'Editing a saved comparison allows a normal pointer click on its reference checkbox without closing an unsolicited dropdown');
  assert((await snapshot()).find(w => w.component === 'ChuchoTrizRatiosWidget').settings.chuchotrizRatios.schema === 1, 'Removing the last C returns a plain widget to legacy compatibility');
  await page.evaluate(() => window.ratiosFixture.price('rx_DDF_DLR_SPOT', 1572.5));
  await b('Editar MEP AL30').click();
  await page.getByLabel('Comparar A/B con una referencia', { exact: true }).check();
  await reference.fill('Dólar oficial'); await reference.blur();
  await wait(() => [...document.querySelectorAll('.ct-ratio-picker small')].some(e => e.title === 'rx_DDF_DLR_SPOT'));
  await save();
  const primaryWidget = page.locator('.ct-ratios').first();
  const gear = primaryWidget.getByRole('button', { name: 'Opciones de columnas', exact: true });
  const options = page.getByRole('dialog', { name: 'Columnas del widget de Ratios', exact: true });
  await gear.click(); await options.waitFor();
  assert(await options.getByRole('checkbox').count() === 3 && await options.getByRole('checkbox', { checked: true }).count() === 3, 'The actions-header gear offers three initially visible quote columns');
  const originalRatios = await primaryWidget.locator('.ct-ratios-value').allTextContents();
  for (const column of ['Último A', 'Último B', 'Referencia C']) {
    await options.getByRole('checkbox', { name: column, exact: true }).click();
    await primaryWidget.getByRole('columnheader', { name: column, exact: true }).waitFor({ state: 'detached' });
    await options.getByRole('checkbox', { name: column, exact: true }).waitFor({ state: 'visible' });
    await wait(() => !document.querySelector('.ct-ratios-column-menu input:disabled'));
  }
  assert(await primaryWidget.getByRole('columnheader').count() === 4, 'All three quote columns can be hidden independently while pair, ratio, daily variation and actions remain');
  assert(JSON.stringify(await primaryWidget.locator('.ct-ratios-value').allTextContents()) === JSON.stringify(originalRatios), 'Hiding quote columns leaves the calculations unchanged');
  await page.keyboard.press('Escape'); await options.waitFor({ state: 'hidden' });
  assert(await gear.evaluate(e => e === document.activeElement), 'Escape dismisses column options and restores focus to the gear');
  await page.evaluate(() => window.ratiosFixture.price('rx_DDF_DLR_SPOT', 1600));
  await wait(() => [...document.querySelectorAll('.ct-ratios-value')].some(e => e.textContent === '-12,50% (200,00)'));
  assert(true, 'A hidden official quote remains subscribed and refreshes the displayed spread');
  await page.reload({ waitUntil: 'domcontentloaded' }); await idle();
  assert(await primaryWidget.getByRole('columnheader').count() === 4, 'Hidden columns persist after a full dashboard reload');
  await b('Panel de ratios - ChuchoTriz').click(); await idle();
  const secondWidget = page.locator('.ct-ratios').nth(1);
  assert(await secondWidget.getByRole('columnheader', { name: 'Último A', exact: true }).count() === 1 && await secondWidget.getByRole('columnheader', { name: 'Referencia C', exact: true }).count() === 1, 'A second widget starts with visible columns independently of the first');
  await secondWidget.getByRole('button', { name: 'Cerrar widget de ratios', exact: true }).click(); await idle();
  await gear.click();
  for (const column of ['Último A', 'Último B', 'Referencia C']) {
    await options.getByRole('checkbox', { name: column, exact: true }).click();
    await primaryWidget.getByRole('columnheader', { name: column, exact: true }).waitFor();
    await wait(() => !document.querySelector('.ct-ratios-column-menu input:disabled'));
  }
  await gear.click(); await options.waitFor({ state: 'hidden' });
  assert(await primaryWidget.getByRole('columnheader').count() === 7, 'The same gear restores all three columns and toggles its menu closed');
  await gear.click(); await page.locator('h1').click(); await options.waitFor({ state: 'hidden' });
  assert(true, 'Clicking outside dismisses column options');
  await gear.focus(); await page.keyboard.press('Enter'); await options.waitFor();
  await wait(() => document.activeElement?.matches('.ct-ratios-column-menu input[data-column=lastA]'));
  assert(true, 'Column options are keyboard accessible from the header gear');
  const menuBox = await options.boundingBox(), viewport = page.viewportSize() || await page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
  assert(menuBox.x >= 0 && menuBox.y >= 0 && menuBox.x + menuBox.width <= viewport.width && menuBox.y + menuBox.height <= viewport.height, 'The popover is inside the viewport even when the table scrolls horizontally');
  await page.keyboard.press('Escape');
  for (const width of [360, 560, 640]) {
    await page.evaluate(width => {
      const dashboard = window.mainStore.dashboardStore.currentDashboard;
      const widget = dashboard.layout.find(w => w.component === 'ChuchoTrizRatiosWidget');
      widget.w = width; widget.settings.chuchotrizRatiosSize.width = width; dashboard.layout = [...dashboard.layout];
      document.querySelector('.ct-ratios-table-wrap').scrollLeft = 0;
    }, width);
    await page.waitForFunction(width => Math.abs(document.querySelector('.ct-ratios').getBoundingClientRect().width - width) < 1, width);
    const widgetBox = await primaryWidget.boundingBox(), gearBox = await gear.boundingBox();
    assert(gearBox.x >= widgetBox.x && gearBox.x + gearBox.width <= widgetBox.x + widgetBox.width, 'The gear and actions stay accessible at widget width ' + width);
  }
  await primaryWidget.getByRole('button', { name: 'Editar MEP AL30 vs DLR/SPOT', exact: true }).click();
  await page.getByLabel('Formato del ratio', { exact: true }).selectOption('number');
  await gear.click(); await options.getByRole('checkbox', { name: 'Último B', exact: true }).click();
  await primaryWidget.getByRole('columnheader', { name: 'Último B', exact: true }).waitFor({ state: 'detached' });
  await wait(() => !document.querySelector('.ct-ratios-column-menu input:disabled'));
  await page.keyboard.press('Escape'); await save();
  const editedConfig = (await snapshot()).find(w => w.component === 'ChuchoTrizRatiosWidget').settings;
  assert(editedConfig.chuchotrizRatios.pairs.some(p => p.c && p.a.symbol === 'AL30' && p.format === 'number') && !editedConfig.chuchotrizRatiosColumns.visible.lastB, 'Changing column visibility while editing preserves the unsaved pair draft and allows saving it');
  await gear.click(); await options.getByRole('checkbox', { name: 'Último B', exact: true }).click();
  await primaryWidget.getByRole('columnheader', { name: 'Último B', exact: true }).waitFor(); await page.keyboard.press('Escape');
  const absoluteRow = primaryWidget.locator('tbody tr').filter({ hasText: 'MEP AL30 vs DLR/SPOT' });
  assert(await absoluteRow.locator('.ct-ratios-value').innerText() === '0,890302 (172,50)', 'Number format with C retains its quotient and appends the unsigned quote difference');
  await absoluteRow.getByRole('button', { name: 'Editar MEP AL30 vs DLR/SPOT', exact: true }).click();
  await page.getByLabel('Formato del ratio', { exact: true }).selectOption('percent'); await save();
  await page.evaluate(() => window.ratiosFixture.price('AL30-2', 80000));
  await wait(() => [...document.querySelectorAll('.ct-ratios-value')].some(e => e.textContent === '+1,75% (27,50)'));
  assert(true, 'A positive C spread shows an explicit plus and the unsigned difference');
  await page.evaluate(() => window.ratiosFixture.price('rx_DDF_DLR_SPOT', 1600));
  await wait(() => [...document.querySelectorAll('.ct-ratios-value')].some(e => e.textContent === '0,00% (0,00)'));
  await page.evaluate(() => window.ratiosFixture.price('rx_DDF_DLR_SPOT', 1700));
  await wait(() => [...document.querySelectorAll('.ct-ratios-value')].some(e => e.textContent === '-5,88% (100,00)'));
  assert(true, 'Zero and negative C spreads never add a sign inside parentheses');
  await page.evaluate(() => window.ratiosFixture.price('rx_DDF_DLR_SPOT', undefined));
  await wait(() => [...document.querySelectorAll('.ct-ratios-value')].some(e => e.title === 'Sin cotización válida de la referencia C' && e.textContent === '—'));
  assert(true, 'A missing reference clears the percentage and its absolute difference together');
  assert(!blocked.length, 'All widget requests stayed on the loopback fixture');
  return { passed: checks.length, checks, before, after, simulated: true, brokerConnection: false };
}
