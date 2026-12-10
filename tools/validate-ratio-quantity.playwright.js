async (page) => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url()) || !await page.evaluate(() => !!window.ratiosFixture)) throw Error('Local ratios fixture required');
  await page.evaluate(() => localStorage.removeItem('ct-ratios-fixture-main'));
  await page.reload({ waitUntil: 'domcontentloaded' });
  const checks = [];
  const assert = (ok, detail) => { if (!ok) throw Error(detail); checks.push(detail); };
  const wait = (fn, args) => page.waitForFunction(fn, args, { timeout: 7000, polling: 50 });
  const widget = page.getByRole('region', { name: 'Calculadora de ratios', exact: true });
  const action = name => widget.getByRole('button', { name, exact: true });
  const option = (label, type) => widget.getByLabel(label, { exact: true }).selectOption(type);
  const quantity = ticker => widget.getByRole('textbox', { name: 'Cantidad de ' + ticker, exact: true });
  const result = ticker => widget.getByLabel('Cantidad estimada de ' + ticker, { exact: true });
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
  await quantity('BMA').fill('100');
  await expected('BBAR', '200', '100 BMA at last prices equates to 200 BBAR');
  await quantity('BMA').fill('1.000');
  await expected('BBAR', '2.000', 'Accepts quantities with Argentine thousands separators');
  await quantity('BMA').fill('100');
  await option('Precio de A · BMA', 'bid');
  await option('Precio de B · BBAR', 'ask');
  await expected('BBAR', '195', 'Mixes Bid and Ask and rounds the result to the nearest BBAR lot');
  await option('Calcular desde', 'b');
  await expected('BMA', '51', 'Reverses the calculation while keeping each price source and the entered quantity');
  await quantity('BBAR').fill('101');
  await expected('BMA', '—', 'Invalid source lots clear the estimate');
  assert(await widget.getByText('La cantidad de BBAR debe ser múltiplo de 5.').isVisible(), 'Explains the lot restriction');
  await quantity('BBAR').fill('100');
  assert(await widget.evaluate(element => getComputedStyle(element.querySelector('output')).fontSize === '17px'), 'Calculator CSS is active in the production bundle');
  const presentation = await result('BMA').evaluate(output => {
    const rgb = color => color.match(/[\d.]+/g).slice(0, 3).map(Number);
    const light = channels => channels.reduce((sum, value, index) => {
      const x = value / 255;
      return sum + [.2126, .7152, .0722][index] * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
    }, 0);
    const style = getComputedStyle(output);
    const background = getComputedStyle(output.closest('.ct-quantity-widget')).backgroundColor;
    const [a, b] = [light(rgb(style.color)), light(rgb(style.backgroundColor === 'rgba(0, 0, 0, 0)' ? background : style.backgroundColor))];
    const box = output.closest('.ct-quantity-widget').getBoundingClientRect();
    const fits = [...output.closest('.ct-quantity-amounts').querySelectorAll('input,select,output')].every(control => {
      const rect = control.getBoundingClientRect();
      return rect.left >= box.left && rect.right <= box.right && rect.bottom <= box.bottom;
    });
    return { contrast: (Math.max(a, b) + .05) / (Math.min(a, b) + .05), fits };
  });
  assert(presentation.contrast >= 4.5 && presentation.fits, 'Result contrast meets 4.5:1 and all quantity controls fit');
  await quantity('BBAR').click();
  await page.keyboard.press('Shift+Tab');
  await wait(() => document.activeElement?.closest('.ct-quantity-amounts')?.querySelector('select') === document.activeElement &&
    document.activeElement.matches(':focus-visible') && getComputedStyle(document.activeElement).outlineStyle === 'solid');
  checks.push('Keyboard focus is visible on the direction control');

  await page.evaluate(() => { window.mainStore.securityStore.securities.find(s => s.id === 'BBAR-2').md.asz = 0; });
  await widget.getByText('Sin precio Ask para BBAR.').waitFor();
  await expected('BMA', '—', 'An empty selected Ask clears the estimate without falling back to last');
  await page.evaluate(() => { Object.assign(window.mainStore.securityStore.securities.find(s => s.id === 'BBAR-2').md, { asz: 100, ask: 6500 }); });
  await expected('BMA', '55', 'Updates the quantity when the selected quote changes');
  await page.evaluate(() => window.ratiosFixture.connected(false));
  await widget.getByText('Mercado desconectado.').waitFor();
  await expected('BMA', '—', 'Disconnection clears the estimate');
  await page.evaluate(() => window.ratiosFixture.connected(true));
  await widget.getByText('Esperando puntas actualizadas de BBAR.').waitFor();
  await expected('BMA', '—', 'Reconnection does not reuse the cached book');
  await page.evaluate(() => {
    window.ratiosFixture.price('BMA-2', 12000);
    window.ratiosFixture.price('BBAR-2', 6000);
  });
  await expected('BMA', '55', 'Reconnection restores the estimate after new market data');
  const subscribed = await page.evaluate(() => [...new Set(window.quantitySubscriptions)].sort().join(','));
  assert(subscribed === 'md.BBAR-2,md.BMA-2', 'The calculator subscribes to the exact catalogue IDs');
  await action('Editar instrumentos').click();
  await action('Cancelar').click();
  await expected('BMA', '55', 'Cancel preserves the in-progress calculation');
  assert(await action('Editar instrumentos').evaluate(element => element === document.activeElement), 'Cancel restores focus to the edit control');
  await action('Editar instrumentos').click();
  await ticker('B', 'AL30');
  await action('Guardar par').click();
  await quantity('BMA').fill('100');
  await expected('AL30', '1.714', 'Applies the bond factor per 100 nominales instead of dividing the displayed prices');
  await page.evaluate(() => { window.mainStore.securityStore.securities.find(s => s.id === 'AL30-2').currency = 'USD'; });
  await widget.getByText('Elegí instrumentos en la misma moneda para igualar los montos.').waitFor();
  await expected('AL30', '—', 'Checks the live catalogue currency rather than the saved currency');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await setMarket();
  await quantity('BMA').fill('100');
  await expected('AL30', '1.714', 'Restores the exact pair on reload');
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
  await option('Calcular desde', 'b');
  await quantity('BMAC120 (contratos)').fill('5');
  await expected('BMA', '2', 'The reverse option calculation identifies the input unit');
  await action('Cerrar calculadora de ratios').click();
  await widget.waitFor({ state: 'detached' });
  assert(await page.getByText('Widget nativo de control').isVisible(), 'Closing the calculator preserves native widgets');
  return { passed: checks.length, checks, contrast: Number(presentation.contrast.toFixed(2)), simulated: true };
}
