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
  const toggle = (label, name) => toggles(label).getByRole('button', { name, exact: true });
  const selected = async (label, name) => await toggle(label, name).getAttribute('aria-pressed') === 'true' &&
    await toggles(label).getByRole('button', { pressed: true }).count() === 1;
  const quantity = ticker => widget.getByRole('textbox', { name: 'Cantidad de ' + ticker, exact: true });
  const result = ticker => widget.getByLabel('Cantidad estimada de ' + ticker, { exact: true });
  const expectedRatio = async (value, detail) => {
    await wait(value => document.querySelector('.ct-quantity-ratio strong')?.textContent === value, value);
    checks.push(detail);
  };
  const expected = async (ticker, value, detail) => {
    await wait(({ ticker, value }) => document.querySelector('output[aria-label="Cantidad estimada de ' + ticker + '"]')?.textContent === value, { ticker, value });
    checks.push(detail);
  };
  const ticker = async (leg, symbol) => {
    await widget.getByRole('combobox', { name: 'Instrumento ' + leg, exact: true }).fill(symbol);
    await widget.getByRole('option', { name: new RegExp('^' + symbol + ' BYMA') }).click();
  };
  const setMarket = () => page.evaluate(() => {
    const store = window.mainStore;
    const catalogue = store.securityStore.securities;
    const stock = catalogue.find(s => s.id === 'BMA-2');
    catalogue.push({ ...stock, id: 'BMAC120-2', symbol: 'BMAC120', symbolStr: 'BMAC120',
      cfiCode: 'OCASPS', refData: { factor: 1, totalAmountFactor: 1, contractMultiplier: 1, roundLot: 100 },
      md: { ...stock.md, lst: 50 } });
    window.quantityReads = [];
    window.quantitySubscriptions = [];
    store.dmaWebSocket.addSubscription = (_, ids) => window.quantitySubscriptions.push(...ids);
    window.addEventListener('message', ({ data, origin }) => {
      if (origin === location.origin && data?.kind === 'request' && data.method === 'ratiosState') window.quantityReads.push(data.params.visibleWidgetIds?.length ?? 0);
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
  await widget.getByRole('combobox', { name: 'Instrumento A', exact: true }).waitFor();
  await wait(() => document.activeElement?.getAttribute('role') === 'combobox');
  assert(await action('Guardar par').isDisabled(), 'A new widget focuses the picker and requires a valid pair');
  await ticker('A', 'BMA');
  await ticker('B', 'BMA');
  assert(await action('Guardar par').isDisabled(), 'Rejects the same instrument in both legs');
  await ticker('B', 'BBAR');
  await action('Guardar par').click();
  await quantity('BMA').waitFor();
  await wait(() => document.activeElement?.matches('.ct-quantity-amounts input'));
  assert(await result('BBAR').innerText() === '—', 'Empty entry displays no estimate');
  assert(await selected('Precio de A · BMA', 'Last') && await selected('Precio de B · BBAR', 'Last') &&
    await selected('Calcular desde', 'A · BMA'), 'Each group starts with one active button: Last on each leg and ticker A');
  await expectedRatio('2,00', 'Shows the current A/B ratio even without an entered quantity');
  await quantity('BMA').fill('100');
  await expected('BBAR', '200', '100 BMA at last prices equates to 200 BBAR');
  await quantity('BMA').fill('1.000');
  await expected('BBAR', '2.000', 'Accepts quantities with Argentine thousands separators');
  await quantity('BMA').fill('100');
  await toggle('Precio de A · BMA', 'Bid').press('Enter');
  await toggle('Precio de B · BBAR', 'Ask').click();
  assert(await selected('Precio de A · BMA', 'Bid') && await selected('Precio de B · BBAR', 'Ask'), 'Keyboard and pointer select independent price sources');
  await expected('BBAR', '195', 'Mixes Bid and Ask and rounds the result to the nearest BBAR lot');
  await expectedRatio('1,95082', 'The ratio uses the selected Bid for A and Ask for B');
  await toggle('Calcular desde', 'B · BBAR').press('Space');
  assert(await selected('Calcular desde', 'B · BBAR') && await selected('Precio de A · BMA', 'Bid') &&
    await selected('Precio de B · BBAR', 'Ask'), 'The ticker toggle selects one direction and preserves both price selections');
  await expected('BMA', '51', 'Reverses the calculation while keeping each price source and the entered quantity');
  await expectedRatio('1,95082', 'Reversing the quantity direction keeps the ratio in A/B order');
  await quantity('BBAR').fill('101');
  await expected('BMA', '—', 'Invalid source lots clear the estimate');
  assert(await widget.getByText('La cantidad de BBAR debe ser múltiplo de 5.').isVisible(), 'Explains the lot restriction');
  await quantity('BBAR').fill('100');
  const presentation = await result('BMA').evaluate(output => {
    const rgb = color => color.match(/[\d.]+/g).slice(0, 3).map(value => Number(value) * (color.startsWith('color(srgb ') ? 255 : 1));
    const light = channels => channels.reduce((sum, value, index) => {
      const x = value / 255;
      return sum + [.2126, .7152, .0722][index] * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
    }, 0);
    const widget = output.closest('.ct-quantity-widget');
    const style = getComputedStyle(output);
    const background = light(rgb(getComputedStyle(widget).backgroundColor));
    const figures = [...widget.querySelectorAll('.ct-quantity-prices strong, .ct-quantity-amounts output')];
    const contrast = (color, surface = background) => {
      const foreground = light(rgb(color));
      return (Math.max(foreground, surface) + .05) / (Math.min(foreground, surface) + .05);
    };
    const fits = () => {
      const box = widget.getBoundingClientRect();
      const body = widget.querySelector('.ct-quantity-body');
      return body.scrollHeight <= body.clientHeight && [...widget.querySelectorAll('.ct-quantity-calculation :is(input,button,output,strong)')].every(control => {
        const rect = control.getBoundingClientRect();
        return rect.left >= box.left && rect.right <= box.right && rect.bottom <= box.bottom && control.scrollWidth <= control.clientWidth;
      });
    };
    const fitsDefault = fits();
    widget.style.width = '300px';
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
      contrast: Math.min(...figures.map(figure => contrast(getComputedStyle(figure).color))), fitsDefault, fitsNarrow, fitsMinimum,
      buttonContrast: Math.min(...buttonStyles.map(style => contrast(style.color, light(rgb(style.backgroundColor))))),
      priceColors: priceColors.size, activeOutline: activeStyles.length === 3 && activeStyles.every(style => style.boxShadow !== 'none'),
      fontMatches: figures.length === 4 && figures.every(figure => getComputedStyle(figure).fontSize === getComputedStyle(widget.querySelector('.ct-quantity-amounts input')).fontSize),
      plainOutput: style.borderTopWidth === '0px' && style.backgroundColor === 'rgba(0, 0, 0, 0)' && output.tabIndex === -1,
    };
  });
  assert(presentation.contrast >= 4.5 && presentation.fitsDefault && presentation.fitsNarrow, 'Prices and results meet 4.5:1 contrast and fit at default and narrow widths');
  assert(presentation.fitsMinimum, 'Ratio, buttons and quantity fit the widget at its minimum native size of 360 × 180');
  assert(presentation.buttonContrast >= 4.5 && presentation.priceColors === 3 && presentation.activeOutline,
    'Toggles meet 4.5:1 contrast, distinguish Bid, Last and Ask by color and mark the active button with a stronger border');
  assert(presentation.fontMatches, 'Prices, ratio and estimated quantity use the input font size');
  assert(presentation.plainOutput, 'The estimated quantity has no field chrome or tab stop');
  await quantity('BBAR').click();
  await page.keyboard.press('Shift+Tab');
  await wait(() => document.activeElement?.matches('.ct-quantity-direction button[aria-pressed=true]') &&
    document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle === 'solid');
  checks.push('Keyboard focus is visible on the direction control');

  await page.evaluate(() => { window.mainStore.securityStore.securities.find(s => s.id === 'BBAR-2').md.asz = 0; });
  await widget.getByText('Sin precio Ask para BBAR.').waitFor();
  await expected('BMA', '—', 'An empty selected Ask clears the estimate without falling back to last');
  await expectedRatio('—', 'Clears the ratio when either selected quote is missing');
  await page.evaluate(() => { Object.assign(window.mainStore.securityStore.securities.find(s => s.id === 'BBAR-2').md, { asz: 100, ask: 6500 }); });
  await expected('BMA', '55', 'Updates the quantity when the selected quote changes');
  await expectedRatio('1,830769', 'Updates the ratio when the selected Ask changes');
  await page.evaluate(() => window.ratiosFixture.connected(false));
  await widget.getByText('Mercado desconectado.').waitFor();
  await expected('BMA', '—', 'Disconnection clears the estimate');
  await expectedRatio('—', 'Disconnection clears the ratio');
  await page.evaluate(() => window.ratiosFixture.connected(true));
  await widget.getByText('Esperando puntas actualizadas de BBAR.').waitFor();
  await expected('BMA', '—', 'Reconnection does not reuse the cached book');
  await page.evaluate(() => {
    window.ratiosFixture.price('BMA-2', 12000);
    window.ratiosFixture.price('BBAR-2', 6000);
  });
  await expected('BMA', '55', 'Reconnection restores the estimate after new market data');
  await expectedRatio('1,830769', 'Fresh market data restores the ratio after reconnecting');
  const subscribed = await page.evaluate(() => [...new Set(window.quantitySubscriptions)].sort().join(','));
  assert(subscribed === 'md.BBAR-2,md.BMA-2', 'The calculator subscribes to the exact catalogue IDs');
  await action('Editar instrumentos').click();
  await action('Cancelar').click();
  await expected('BMA', '55', 'Cancel preserves the in-progress calculation');
  assert(await action('Editar instrumentos').evaluate(element => element === document.activeElement), 'Cancel restores focus to the edit control');
  await page.evaluate(() => window.ratiosFixture.switchDashboard());
  await widget.waitFor({ state: 'detached' });
  await page.evaluate(() => window.ratiosFixture.switchDashboard());
  await expected('BMA', '55', 'Returning to the dashboard restores the calculation with live quotes');
  await page.reload({ waitUntil: 'domcontentloaded' });
  await setMarket();
  await expected('BMA', '51', 'A full reload restores the calculation and uses the new quotes');
  assert(await quantity('BBAR').inputValue() === '100' && await selected('Calcular desde', 'B · BBAR') &&
    await selected('Precio de A · BMA', 'Bid') && await selected('Precio de B · BBAR', 'Ask'),
  'The calculator restores the quantity, direction and both price sources');
  await action('Editar instrumentos').click();
  await action('Guardar par').click();
  await expected('BMA', '51', 'Saving the same ordered pair keeps the active calculation');
  assert(await quantity('BBAR').inputValue() === '100', 'Saving unchanged instruments preserves the input');
  await page.evaluate(() => sessionStorage.setItem('ct-ratios-fail-widget-storage', 'write'));
  await quantity('BBAR').fill('105');
  const saveAlert = widget.getByRole('alert').filter({ hasText: 'No se pudo guardar la configuración local.' });
  await saveAlert.waitFor();
  assert(await quantity('BBAR').inputValue() === '105', 'A local write failure is visible and keeps the typed input');
  await quantity('BBAR').fill('100');
  await saveAlert.waitFor({ state: 'detached' });
  checks.push('A successful write clears the calculator warning');

  const origin = new URL(page.url()).origin;
  await peer.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await peer.routeWebSocket('**/*', socket => socket.close());
  await peer.bringToFront();
  await peer.goto(page.url(), { waitUntil: 'domcontentloaded' });
  const staleAmount = peer.getByRole('textbox', { name: 'Cantidad de BBAR', exact: true });
  await staleAmount.waitFor();
  await page.bringToFront();
  await action('Editar instrumentos').click();
  await ticker('B', 'AL30');
  await action('Guardar par').click();
  await quantity('BMA').waitFor();
  assert(await quantity('BMA').inputValue() === '' && await selected('Precio de A · BMA', 'Last') &&
    await selected('Precio de B · AL30', 'Last'), 'A changed pair starts a fresh calculation');
  await quantity('BMA').fill('100');
  await expected('AL30', '1.714', 'Applies the bond factor per 100 nominales instead of dividing the displayed prices');
  await peer.bringToFront();
  await staleAmount.fill('302');
  await peer.getByRole('button', { name: 'Editar instrumentos', exact: true }).click();
  await peer.getByRole('button', { name: 'Guardar par', exact: true }).click();
  await staleAmount.waitFor();
  await page.bringToFront();
  await expectedRatio('0,171429', 'The ratio divides the displayed prices even when nominal sizing uses a bond factor');
  await page.evaluate(() => { window.mainStore.securityStore.securities.find(s => s.id === 'AL30-2').currency = 'USD'; });
  await widget.getByText('Elegí instrumentos en la misma moneda para igualar los montos.').waitFor();
  await expected('AL30', '—', 'Checks the live catalogue currency rather than the saved currency');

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
  await action('Editar instrumentos').click();
  await ticker('B', 'BMAC120');
  await action('Guardar par').click();
  await quantity('BMA').fill('100');
  await expected('BMAC120 (contratos)', '240', 'A listed option applies the contract factor and identifies the result unit');
  await toggle('Calcular desde', 'B · BMAC120').click();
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
  await action('Cerrar calculadora de ratios').click();
  await widget.waitFor({ state: 'detached' });
  await wait(() => !Object.keys(JSON.parse(localStorage.getItem('ct-ratios-fixture-settings') || '{}'))
    .some(key => key.startsWith('RatioWidgetSettingsV1:')));
  checks.push('Deleting the calculator clears its local settings');
  assert(await page.getByText('Widget nativo de control').isVisible(), 'Closing the calculator preserves native widgets');
  return { passed: checks.length, checks, contrast: Number(presentation.contrast.toFixed(2)), buttonContrast: Number(presentation.buttonContrast.toFixed(2)), simulated: true };
}
