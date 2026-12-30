async (page, _group, peer) => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url()) || !await page.evaluate(() => !!window.ratiosFixture)) throw Error('Local ratios fixture required');
  if (!peer) throw Error('A second fixture tab is required to check a stale calculator.');
  await page.evaluate(() => localStorage.removeItem('ct-ratios-fixture-main'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  const checks = [];
  const assert = (ok, detail) => { if (!ok) throw Error(detail); checks.push(detail); };
  const wait = (fn, args) => page.waitForFunction(fn, args, { timeout: 7000, polling: 50 });
  const widget = page.getByRole('region', { name: 'Calculadora de ratios', exact: true });
  const action = name => widget.getByRole('button', { name, exact: true });
  const toggles = label => widget.getByRole('group', { name: label, exact: true });
  const toggle = (label, name) => toggles(label).getByRole('button', { name: new RegExp('^' + name + ' ') });
  const selected = async (label, name) => await toggle(label, name).getAttribute('aria-pressed') === 'true' &&
    await toggles(label).getByRole('button', { pressed: true }).count() === 1;
  const quantity = ticker => widget.getByRole('textbox', { name: 'Cantidad de ' + ticker, exact: true });
  const expectedRatio = async (value, detail) => {
    await wait(value => document.querySelector('.ct-quantity-ratio strong')?.textContent === value, value);
    checks.push(detail);
  };
  const expected = async (ticker, value, detail) => {
    await wait(({ ticker, value }) => [...document.querySelectorAll('.ct-quantity-amount input')].some(input =>
      input.labels[0]?.textContent === 'Cantidad de ' + ticker && input.value === value), { ticker, value });
    checks.push(detail);
  };
  const picker = leg => widget.getByRole('combobox', { name: 'Instrumento ' + leg, exact: true });
  const ticker = async (leg, symbol, keyboard = false) => {
    if (await picker(leg).inputValue() === symbol) await picker(leg).press('ArrowDown');
    else await picker(leg).fill(symbol);
    const option = widget.getByRole('option', { name: new RegExp('^' + symbol + ' BYMA') });
    await option.waitFor();
    if (keyboard) await picker(leg).press('Enter');
    else await option.click();
  };
  const ready = symbol => toggles('Precio de B · ' + symbol).getByRole('button', { pressed: true }).waitFor();
  const setMarket = () => page.evaluate(() => {
    const store = window.mainStore;
    const catalogue = store.securityStore.securities;
    const stock = catalogue.find(s => s.id === 'BMA-2');
    catalogue.push({ ...stock, id: 'BMAC120-2', symbol: 'BMAC120', symbolStr: 'BMAC120',
      cfiCode: 'OCASPS', refData: { factor: 1, totalAmountFactor: 1, contractMultiplier: 1, roundLot: 100 },
      md: { ...stock.md, lst: 50 } });
    window.quantityReads = [];
    window.quantitySubscriptions = [];
    window.quantityEdits = [];
    store.dmaWebSocket.addSubscription = (_, ids) => window.quantitySubscriptions.push(...ids);
    window.addEventListener('message', ({ data, origin }) => {
      if (origin === location.origin && data?.kind === 'request' && data.method === 'ratiosState') window.quantityReads.push(data.params.visibleWidgetIds?.length ?? 0);
      if (origin === location.origin && data?.kind === 'request' && data.method === 'quantityEdit') window.quantityEdits.push([data.params.a, data.params.b]);
    });
    for (const [id, cfiCode, roundLot, totalAmountFactor, bid, ask] of [
      ['BMA-2', 'ESXXXX', 1, 1, 11900, 12100],
      ['BBAR-2', 'ESXXXX', 5, 1, 5850, 6100],
      ['AL30-2', 'DBXXXX', 1, .01, 69000, 71000],
    ]) {
      const item = store.securityStore.securities.find(s => s.id === id);
      Object.assign(item, { cfiCode, refData: { ...item.refData, totalAmountFactor, contractMultiplier: 1, roundLot } });
      Object.assign(item.md, { bid, ask, bsz: 500, asz: 600 });
    }
  });
  await setMarket();
  await page.getByRole('button', { name: 'Calculadora de ratios - ChuchoTriz', exact: true }).click();
  await picker('A').waitFor();
  await wait(() => document.activeElement?.getAttribute('role') === 'combobox');
  assert(await widget.getByRole('textbox', { name: 'Cantidad A', exact: true }).isDisabled() &&
    !await action('Editar instrumentos').count() && !await action('Guardar par').count(), 'A new widget opens the inline fields and requires a valid pair');
  await ticker('A', 'BMA');
  assert(await quantity('BMA').isDisabled(), 'Selecting only one instrument does not enable calculation');
  await ticker('B', 'BMA');
  await widget.getByRole('alert').filter({ hasText: 'Elegí dos instrumentos diferentes.' }).waitFor();
  assert(await picker('B').inputValue() === '' && await page.evaluate(() => window.quantityEdits.length === 0),
    'A duplicate selection leaves both the draft and the dashboard intact');
  await ticker('B', 'BBAR', true);
  await ready('BBAR');
  await expectedRatio('2,00', 'Shows the current A/B ratio even without an entered quantity');
  assert(await picker('B').evaluate(input => document.activeElement === input), 'Accepting the suggestion by keyboard preserves focus');
  assert(await page.evaluate(() => JSON.stringify(window.quantityEdits) === JSON.stringify([['BMA-2', 'BBAR-2']])),
    'The first valid pair saves once with the exact catalogue IDs');
  assert(await quantity('BMA').isEditable() && await quantity('BBAR').isEditable() &&
    await quantity('BMA').inputValue() === '' && await quantity('BBAR').inputValue() === '', 'Both quantities are editable and start empty');
  assert(await selected('Precio de A · BMA', 'Last') && await selected('Precio de B · BBAR', 'Last'),
    'Each group starts with Last as its only active source');
  assert(await toggle('Precio de A · BMA', 'Bid').getByText('11.900,00', { exact: true }).isVisible() &&
    await toggle('Precio de A · BMA', 'Last').getByText('12.000,00', { exact: true }).isVisible() &&
    await toggle('Precio de A · BMA', 'Ask').getByText('12.100,00', { exact: true }).isVisible() &&
    await toggle('Precio de B · BBAR', 'Bid').getByText('5.850,00', { exact: true }).isVisible() &&
    await toggle('Precio de B · BBAR', 'Last').getByText('6.000,00', { exact: true }).isVisible() &&
    await toggle('Precio de B · BBAR', 'Ask').getByText('6.100,00', { exact: true }).isVisible(), 'Shows all six prices beside their sources');
  await quantity('BMA').fill('100');
  await expected('BBAR', '200', '100 BMA at last prices equates to 200 BBAR');
  await quantity('BBAR').focus();
  await quantity('BBAR').evaluate(input => input.setSelectionRange(2, 3));
  await quantity('BBAR').press('0');
  await page.evaluate(() => window.ratiosFixture.price('BMA-2', 15000));
  await expected('BMA', '80', 'Replacing a digit with the same text still makes that field the origin');
  assert(await quantity('BBAR').inputValue() === '200', 'The re-entered estimate stays fixed as quotes change');
  await page.evaluate(() => window.ratiosFixture.price('BMA-2', 12000));
  await expected('BMA', '100', 'Restoring the quote recalculates from the same entered quantity');
  await quantity('BMA').fill('1.000');
  await expected('BBAR', '2.000', 'Accepts quantities with Argentine thousands separators');
  await quantity('BMA').fill('100');
  await toggle('Precio de A · BMA', 'Bid').press('Enter');
  await toggle('Precio de B · BBAR', 'Ask').click();
  assert(await selected('Precio de A · BMA', 'Bid') && await selected('Precio de B · BBAR', 'Ask'), 'Keyboard and pointer select independent price sources');
  await expected('BBAR', '195', 'Mixes Bid and Ask and rounds the result to the nearest BBAR lot');
  await expectedRatio('1,95082', 'The ratio uses the selected Bid for A and Ask for B');
  await quantity('BBAR').focus();
  await page.evaluate(() => { window.mainStore.securityStore.securities.find(s => s.id === 'BBAR-2').md.ask = 1190; });
  await expected('BBAR', '1.000', 'The calculated field receives a longer estimate while focused');
  assert(await quantity('BBAR').evaluate(input => input.selectionStart === 0 && input.selectionEnd === input.value.length),
    'A quote update preserves the selection in the focused calculated field');
  await quantity('BBAR').press('1');
  assert(await quantity('BBAR').inputValue() === '1', 'Typing after a live update replaces the selection');
  await quantity('BBAR').press('0');
  await quantity('BBAR').press('0');
  await page.evaluate(() => { window.mainStore.securityStore.securities.find(s => s.id === 'BBAR-2').md.ask = 6100; });
  await expected('BMA', '51', 'Editing B directly makes it the origin and updates A');
  assert(await widget.getByRole('status').filter({ hasText: 'Cantidad calculada de BMA: 51' }).count() === 1,
    'The calculated amount is announced with the instrument name');
  assert(await quantity('BBAR').inputValue() === '100' && await quantity('BBAR').getAttribute('aria-describedby') &&
    await widget.getByText('Ingresada', { exact: true }).isVisible() && await widget.getByText('Calculada', { exact: true }).isVisible() &&
    await selected('Precio de A · BMA', 'Bid') && await selected('Precio de B · BBAR', 'Ask'),
    'Identifies the entered and calculated fields and keeps both price selections');
  await expectedRatio('1,95082', 'Reversing the quantity direction keeps the ratio in A/B order');
  await quantity('BBAR').fill('101');
  await expected('BMA', '', 'Invalid source lots clear the estimate');
  assert(await widget.getByText('La cantidad de BBAR debe ser múltiplo de 5.').isVisible(), 'Explains the lot restriction');
  await quantity('BBAR').fill('100');
  const presentation = await quantity('BMA').evaluate(output => {
    const rgb = color => color.match(/[\d.]+/g).slice(0, 3).map(value => Number(value) * (color.startsWith('color(srgb ') ? 255 : 1));
    const light = channels => channels.reduce((sum, value, index) => {
      const x = value / 255;
      return sum + [.2126, .7152, .0722][index] * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
    }, 0);
    const widget = output.closest('.ct-quantity-widget');
    const background = light(rgb(getComputedStyle(widget).backgroundColor));
    const contrast = (color, surface = background) => {
      const foreground = light(rgb(color));
      return (Math.max(foreground, surface) + .05) / (Math.min(foreground, surface) + .05);
    };
    const fits = () => {
      const box = widget.getBoundingClientRect();
      const body = widget.querySelector('.ct-quantity-body');
      return body.scrollHeight <= body.clientHeight && [...widget.querySelectorAll('.ct-quantity-calculation :is(input,button,strong), .ct-ratios-title button')].every(control => {
        const rect = control.getBoundingClientRect();
        return rect.left >= box.left && rect.right <= box.right && rect.bottom <= box.bottom && control.scrollWidth <= control.clientWidth + 1;
      });
    };
    const fitsDefault = fits();
    widget.style.width = '300px';
    widget.style.height = '310px';
    const fitsNarrow = fits();
    widget.style.width = '360px';
    widget.style.height = '180px';
    const fitsMinimum = fits();
    widget.style.removeProperty('width');
    widget.style.removeProperty('height');
    const buttons = [...widget.querySelectorAll('.ct-quantity-toggles button')];
    const buttonStyles = buttons.map(button => getComputedStyle(button));
    const activeStyles = buttonStyles.filter((_, index) => buttons[index].getAttribute('aria-pressed') === 'true');
    const priceColors = new Set(buttonStyles.slice(0, 3).map(style => style.color));
    return {
      contrast: Math.min(...buttons.map((button, index) => contrast(getComputedStyle(button.querySelector('strong')).color, light(rgb(buttonStyles[index].backgroundColor))))),
      quantityContrast: contrast(getComputedStyle(output).color, light(rgb(getComputedStyle(output).backgroundColor))), fitsDefault, fitsNarrow, fitsMinimum,
      buttonContrast: Math.min(...buttonStyles.map(style => contrast(style.color, light(rgb(style.backgroundColor))))),
      priceColors: priceColors.size, activeOutline: activeStyles.length === 2 && activeStyles.every(style => style.boxShadow !== 'none'),
      estimatedAppearance: output.tabIndex === 0 && output.closest('.ct-quantity-amount').dataset.origin === 'false' &&
        getComputedStyle(output).backgroundColor !== getComputedStyle(widget.querySelector('[data-origin=true] input')).backgroundColor,
    };
  });
  assert(presentation.contrast >= 4.5 && presentation.quantityContrast >= 4.5 && presentation.fitsDefault && presentation.fitsNarrow,
    'Prices and results meet 4.5:1 contrast and fit at default and narrow widths');
  assert(presentation.fitsMinimum, 'Ratio, buttons and quantity fit the widget at its minimum native size of 360 × 180');
  assert(presentation.buttonContrast >= 4.5 && presentation.priceColors === 3 && presentation.activeOutline,
    'Toggles meet 4.5:1 contrast, distinguish Bid, Last and Ask by color and mark the active button with a stronger border');
  assert(presentation.estimatedAppearance, 'The calculated field is tabbable and has a different background');
  await toggle('Precio de B · BBAR', 'Ask').focus();
  await page.keyboard.press('Tab');
  await wait(() => document.activeElement?.matches('.ct-quantity-amount input') &&
    document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle === 'solid');
  checks.push('Keyboard focus is visible on the quantity input');

  await page.evaluate(() => { window.mainStore.securityStore.securities.find(s => s.id === 'BBAR-2').md.asz = 0; });
  await widget.getByText('Sin precio Ask para BBAR.').waitFor();
  await expected('BMA', '', 'An empty selected Ask clears the estimate without falling back to last');
  assert(await toggle('Precio de B · BBAR', 'Ask').getByText('—', { exact: true }).isVisible() &&
    await toggle('Precio de B · BBAR', 'Last').getByText('6.000,00', { exact: true }).isVisible(),
  'A missing Ask is marked individually and leaves the available Last visible');
  await expectedRatio('—', 'Clears the ratio when either selected quote is missing');
  await page.evaluate(() => { Object.assign(window.mainStore.securityStore.securities.find(s => s.id === 'BBAR-2').md, { asz: 100, ask: 6500 }); });
  await expected('BMA', '55', 'Updates the quantity when the selected quote changes');
  await expectedRatio('1,830769', 'Updates the ratio when the selected Ask changes');
  await page.evaluate(() => window.ratiosFixture.connected(false));
  await widget.getByText('Mercado desconectado.').waitFor();
  await expected('BMA', '', 'Disconnection clears the estimate');
  assert(await widget.locator('.ct-quantity-toggles strong').allTextContents().then(prices => prices.every(value => value === '—')) &&
    await quantity('BBAR').inputValue() === '100', 'Disconnection clears each quote and preserves the entered amount');
  await expectedRatio('—', 'Disconnection clears the ratio');
  await page.evaluate(() => window.ratiosFixture.connected(true));
  await widget.getByText('Esperando puntas actualizadas de BBAR.').waitFor();
  await expected('BMA', '', 'Reconnection does not reuse the cached book');
  await page.evaluate(() => {
    window.ratiosFixture.price('BMA-2', 12000);
    window.ratiosFixture.price('BBAR-2', 6000);
  });
  await expected('BMA', '55', 'Reconnection restores the estimate after new market data');
  await expectedRatio('1,830769', 'Fresh market data restores the ratio after reconnecting');
  const subscribed = await page.evaluate(() => [...new Set(window.quantitySubscriptions)].sort().join(','));
  assert(subscribed === 'md.BBAR-2,md.BMA-2', 'The calculator subscribes to the exact catalogue IDs');
  await picker('B').fill('A');
  const list = widget.getByRole('listbox', { name: 'Resultados de Instrumento B' });
  const options = list.getByRole('option');
  await options.last().waitFor();
  const optionCount = await options.count();
  assert(optionCount > 5 && await list.evaluate(menu => menu.scrollHeight > menu.clientHeight),
    'The catalogue query produces a scrollable autocomplete list');
  for (let index = 1; index < optionCount; index++) await picker('B').press('ArrowDown');
  const activeOption = await options.last().evaluate(option => {
    const menu = option.parentElement;
    const top = menu.getBoundingClientRect().top + menu.clientTop;
    const box = option.getBoundingClientRect();
    return {
      selected: option.getAttribute('aria-selected'), scrollTop: menu.scrollTop,
      optionTop: box.top - top, optionBottom: box.bottom - top, menuHeight: menu.clientHeight,
    };
  });
  if (activeOption.selected !== 'true' || activeOption.scrollTop <= 0 || activeOption.optionTop < -1 ||
    activeOption.optionBottom > activeOption.menuHeight + 1) throw Error('Keyboard autocomplete geometry: ' + JSON.stringify(activeOption));
  checks.push('Arrow Down scrolls the active ticker fully into view');
  await picker('B').press('Escape');
  await picker('B').fill('ZZZZSINCOINCIDENCIAS');
  const noMatches = 'Sin coincidencias en el catálogo de Matriz';
  await widget.getByRole('status').filter({ hasText: noMatches }).waitFor();
  assert(await list.getByText(noMatches, { exact: true }).isVisible() && !await list.getAttribute('aria-busy'),
    'A completed search without matches is visible and announced');
  const failNextSearch = message => page.evaluate(message => {
    const catalogue = window.mainStore.securityStore.securities;
    catalogue.map = function (callback, ...args) {
      if (callback.name === 'instrument') {
        delete catalogue.map;
        throw Error(message);
      }
      return Array.prototype.map.call(this, callback, ...args);
    };
  }, message);
  const catalogueError = 'Catálogo simulado no disponible.';
  await failNextSearch(catalogueError);
  await picker('B').fill('AL30');
  await widget.getByRole('status').filter({ hasText: catalogueError }).waitFor();
  assert(await list.getByText(catalogueError, { exact: true }).isVisible() && !await list.getAttribute('aria-busy'),
    'A failed catalogue search is visible and announced without saving an instrument');
  await picker('B').press('Escape');
  await failNextSearch(' ');
  await picker('B').fill('AL30');
  const genericError = 'No se pudo buscar el instrumento.';
  await widget.getByRole('status').filter({ hasText: genericError }).waitFor();
  assert(await list.getByText(genericError, { exact: true }).isVisible(), 'A failure with a blank error message still announces a search failure');
  await picker('B').press('Escape');
  await picker('B').fill('AL30');
  await widget.getByRole('option', { name: /^AL30 BYMA/ }).waitFor();
  await expected('BMA', '55', 'Typing in the picker keeps using the confirmed pair');
  await picker('B').press('Escape');
  assert(await picker('B').inputValue() === 'BBAR' && await picker('B').evaluate(input => document.activeElement === input),
    'Escape restores the selected ticker and keeps focus');
  await picker('B').fill('AL30');
  await quantity('BMA').focus();
  assert(await picker('B').inputValue() === 'BBAR' && await page.evaluate(() => window.quantityEdits.length === 1),
    'Blurring a search does not save an unselected ticker');
  await page.evaluate(() => window.ratiosFixture.switchDashboard());
  await widget.waitFor({ state: 'detached' });
  await page.evaluate(() => window.ratiosFixture.switchDashboard());
  await expected('BMA', '55', 'Returning to the dashboard restores the calculation with live quotes');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await setMarket();
  await expected('BMA', '51', 'A full reload restores the calculation and uses the new quotes');
  assert(await quantity('BBAR').inputValue() === '100' &&
    await selected('Precio de A · BMA', 'Bid') && await selected('Precio de B · BBAR', 'Ask'),
  'The calculator restores the quantity, direction and both price sources');
  await ticker('B', 'BBAR');
  await expected('BMA', '51', 'Reselecting the same instrument keeps the calculation');
  assert(await quantity('BBAR').inputValue() === '100' && await page.evaluate(() => window.quantityEdits.length === 0),
    'Reselecting the same ticker keeps the quantity without writing the dashboard');
  await page.evaluate(() => sessionStorage.setItem('ct-ratios-fail-widget-storage', 'write'));
  await quantity('BBAR').fill('105');
  const saveAlert = widget.getByRole('alert').filter({ hasText: 'No se pudo guardar la configuración local.' });
  await saveAlert.waitFor();
  assert(await quantity('BBAR').inputValue() === '105', 'A local write failure is visible and keeps the typed input');
  await quantity('BBAR').fill('100');
  await saveAlert.waitFor({ state: 'detached' });
  checks.push('A successful write clears the calculator warning');
  await page.evaluate(() => {
    const storage = chrome.storage.local;
    const originalSet = storage.set;
    storage.set = values => {
      if (!Object.keys(values).some(key => key.endsWith(':quantity'))) return originalSet(values);
      storage.set = originalSet;
      return new Promise((resolve, reject) => { window.rejectQuantityWrite = reject; });
    };
  });
  await quantity('BMA').fill('105');
  await toggle('Precio de B · BBAR', 'Last').click();
  await page.evaluate(() => window.rejectQuantityWrite(new Error('Simulated delayed quantity failure')));
  await saveAlert.waitFor();
  await toggle('Precio de B · BBAR', 'Ask').click();
  assert(await saveAlert.isVisible() && await quantity('BMA').inputValue() === '105',
    'An independent price write does not mask a failed quantity write');
  await quantity('BBAR').fill('100');
  await saveAlert.waitFor({ state: 'detached' });
  await expected('BMA', '51', 'Re-entering the quantity saves both the origin and the amount again');

  const origin = new URL(page.url()).origin;
  await peer.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await peer.routeWebSocket('**/*', socket => socket.close());
  await peer.bringToFront();
  await peer.goto(page.url(), { waitUntil: 'domcontentloaded' });
  const staleAmount = peer.getByRole('textbox', { name: 'Cantidad de BBAR', exact: true });
  await staleAmount.waitFor();
  await page.bringToFront();
  await ticker('B', 'AL30');
  await ready('AL30');
  assert(await quantity('BMA').inputValue() === '' && await selected('Precio de A · BMA', 'Last') &&
    await selected('Precio de B · AL30', 'Last'), 'A changed pair starts a fresh calculation');
  await quantity('BMA').fill('100');
  await expected('AL30', '1.714', 'Applies the bond factor per 100 nominales instead of dividing the displayed prices');
  await peer.bringToFront();
  await staleAmount.fill('302');
  assert(await staleAmount.inputValue() === '302', 'A stale tab can edit its previous pair without changing the active pair');
  await page.bringToFront();
  await expectedRatio('0,171429', 'The ratio divides the displayed prices even when nominal sizing uses a bond factor');
  await page.evaluate(() => { window.mainStore.securityStore.securities.find(s => s.id === 'AL30-2').currency = 'USD'; });
  await widget.getByText('Elegí instrumentos en la misma moneda para igualar los montos.').waitFor();
  await expected('AL30', '', 'Checks the live catalogue currency rather than the saved currency');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await setMarket();
  await expected('AL30', '1.714', 'Restores the new pair and quantity after a stale tab edited the previous pair');
  await page.evaluate(() => {
    const host = document.querySelector('.ct-quantity-widget').closest('.DashboardGridItem');
    host.style.display = 'none';
  });
  await page.waitForTimeout(2200);
  const before = await page.evaluate(() => window.quantityReads.length);
  await page.waitForTimeout(1800);
  assert(await page.evaluate(() => window.quantityReads.length) === before, 'Hidden calculator stops the shared polling loop when it is the only consumer');
  await page.evaluate(() => {
    window.ratiosFixture.price('AL30-2', 80000);
    document.querySelector('.ct-quantity-widget').closest('.DashboardGridItem').style.display = '';
  });
  await expected('AL30', '1.500', 'Revealing the calculator requests current quotes');
  await ticker('B', 'BMAC120');
  await ready('BMAC120');
  await quantity('BMA').fill('100');
  await expected('BMAC120 (contratos)', '240', 'A listed option applies the contract factor and identifies the result unit');
  await quantity('BMAC120 (contratos)').fill('5');
  await expected('BMA', '2', 'The reverse option calculation identifies the input unit');
  await page.evaluate(() => {
    sessionStorage.setItem('ct-ratios-fail-widget-storage', 'read');
    window.ratiosFixture.switchDashboard();
  });
  await widget.waitFor({ state: 'detached' });
  await page.evaluate(() => window.ratiosFixture.switchDashboard());
  const readAlert = widget.getByRole('alert').filter({ hasText: 'No se pudo recuperar la configuración local.' });
  await readAlert.waitFor();
  assert(await quantity('BMA').inputValue() === '', 'A failed settings read shows the warning and calculation defaults');
  await page.evaluate(() => window.ratiosFixture.switchDashboard());
  await widget.waitFor({ state: 'detached' });
  await page.evaluate(() => window.ratiosFixture.switchDashboard());
  await expected('BMA', '2', 'Returning again recovers the quantity after a failed read');
  const beforeSwap = await page.evaluate(() => window.quantityEdits.length);
  await action('Intercambiar instrumentos A y B').click();
  await ready('BMA');
  await expectedRatio('0,004167', 'Swapping the instruments inverts the A/B ratio');
  assert(await picker('A').inputValue() === 'BMAC120' && await picker('B').inputValue() === 'BMA' &&
    await page.evaluate(beforeSwap => window.quantityEdits.length === beforeSwap + 1 &&
      JSON.stringify(window.quantityEdits.at(-1)) === JSON.stringify(['BMAC120-2', 'BMA-2']), beforeSwap),
  'Swapping persists both legs in one dashboard write');
  await action('Cerrar calculadora de ratios').click();
  await widget.waitFor({ state: 'detached' });
  await wait(() => !Object.keys(JSON.parse(localStorage.getItem('ct-ratios-fixture-settings') || '{}'))
    .some(key => key.startsWith('RatioWidgetSettingsV1:')));
  checks.push('Deleting the calculator clears its local settings');
  assert(await page.getByText('Widget nativo de control').isVisible(), 'Closing the calculator preserves native widgets');
  return { passed: checks.length, checks, contrast: Number(presentation.contrast.toFixed(2)),
    quantityContrast: Number(presentation.quantityContrast.toFixed(2)), buttonContrast: Number(presentation.buttonContrast.toFixed(2)), simulated: true };
}
