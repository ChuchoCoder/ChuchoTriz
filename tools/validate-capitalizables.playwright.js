// Runs against the packaged extension on the simulated loopback fixture.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture\?scenario=regression$/.test(page.url())) throw Error('Select the local regression fixture.');
  const checks = [];
  const check = (condition, label) => { if (!condition) throw Error(label); checks.push(label); };
  const modules = [];
  const observe = request => { if (/\/Capitalizables-[\w-]+\.js$/.test(request.url())) modules.push(request.url()); };
  page.on('request', observe);
  await page.clock.setFixedTime(new Date('2026-12-01T17:00:00Z'));
  await page.reload();
  try {
    await page.locator('#MiniOrderForm .ButtonPreset').first().waitFor();
    await page.evaluate(() => {
      const securities = window.mainStore.securityStore.securities = [];
      securities.push(...[
        ['T15E7', '20270115', 100, 101],
        ['S29E7', '20270129', 97, 99],
        ['S16F7', undefined, undefined, undefined],
      ].map(([ticker, maturityDateStr, last, close]) => ({
        id: ticker + '-24h', marketId: 'bm', currency: 'ARS', cfiCode: 'DBXXXX', settlementType: '2', symbolStr: ticker,
        close, refData: { maturityDateStr, factor: .01 }, md: { lst: last, lstdStr: '2026-12-01T15:01:05Z' },
      })));
      window.curveFixture = { daily: [], quotes: 0 };
      window.addEventListener('message', event => {
        if (event.data?.kind === 'request' && event.data.method === 'curveMarket') window.curveFixture.quotes++;
      });
      window.mainStore.seriesStore = { getDailySeries: async (id, from) => {
        window.curveFixture.daily.push([id, from]);
        const close = securities.find(s => s.id === id)?.close;
        // No bar for the selected Friday. There is one for the default Monday.
        return { series: close && from === 1795996800 ? [{ date: new Date(from * 1000), close, volume: 10 }] : [] };
      } };
    });
    check(!modules.length && await page.evaluate(() => window.curveFixture.quotes === 0), 'Arranque sin módulo ni consultas de la curva');
    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
    const panel = page.getByRole('region', { name: 'Configuración de ChuchoTriz' });
    await panel.getByRole('button', { name: 'Curva y tabla', exact: true }).click();
    const curve = panel.locator('.ct-curve');
    await curve.getByText('Incluí instrumentos para calcular su TEM.').waitFor();
    check(modules.length === 1, 'El módulo se carga una vez al abrir la vista');
    await curve.getByRole('button', { name: 'Configurar instrumentos' }).click();
    const maturity = curve.getByLabel('Vencimiento', { exact: true });
    const ticker = curve.getByLabel('Ticker', { exact: true });
    const rescue = curve.getByLabel('Valor de rescate', { exact: true });
    const include = curve.getByRole('button', { name: 'Incluir instrumento' });
    await ticker.fill('T15E7');
    await page.waitForFunction(() => document.querySelector('.ct-curve input[type=date]')?.value === '2027-01-15');
    check(await maturity.inputValue() === '2027-01-15', 'Toma vencimiento de Matriz');
    await maturity.fill('2027-01-16');
    await rescue.fill('-1');
    await include.click();
    await curve.getByRole('alert').filter({ hasText: 'mayor que cero' }).waitFor();
    await rescue.fill('1030');
    await curve.getByLabel('Unidad del rescate').selectOption('1000');
    await include.click();
    await curve.getByText('T15E7 guardado').waitFor();
    await curve.getByRole('button', { name: 'Guardar cambios' }).waitFor();
    check(await ticker.inputValue() === 'T15E7' && await maturity.inputValue() === '2027-01-16' &&
      await rescue.inputValue() === '1030' && await curve.getByLabel('Unidad del rescate').inputValue() === '1000', 'El editor conserva la configuración guardada');
    await curve.getByRole('button', { name: 'Nuevo instrumento' }).click();
    await ticker.fill('S29E7');
    await rescue.fill('105,5');
    await include.click();
    await curve.getByText('S29E7 guardado').waitFor();
    await curve.getByRole('button', { name: 'Nuevo instrumento' }).click();
    await ticker.fill('S16F7');
    await include.click();
    await curve.getByText('S16F7 guardado').waitFor();
    check(await maturity.inputValue() === '', 'Permite conservar una especie con campos faltantes');
    await curve.getByRole('button', { name: 'Volver a Curva y tabla' }).click();
    await curve.getByText('Cobertura TEM · Actual 2/3 · Histórica 2/3 · Comparables 2/3').waitFor();
    const row = symbol => curve.locator('tr[data-ticker="' + symbol + '"]');
    const point = curve.getByRole('button', { name: /S29E7 · Actual/ });
    await point.focus();
    await point.press('Enter');
    check(await row('S29E7').getAttribute('data-selected') === 'true', 'Seleccionar el punto por teclado selecciona la fila');
    await row('T15E7').getByRole('button').click();
    const detail = curve.getByRole('region', { name: 'Detalle de la especie' });
    check((await detail.innerText()).includes('16/01/2027') && (await detail.innerText()).includes('12:01:05'), 'El detalle conserva el vencimiento corregido y muestra la hora local');
    check(await curve.locator('.ct-curve-fit').count() === 2, 'Dibuja los dos ajustes dentro del rango de cada rueda');
    const date = curve.getByLabel('Rueda histórica', { exact: true });
    check(await date.inputValue() === '2026-11-30', 'Abre en la rueda anterior');
    await date.fill('2026-11-27');
    await curve.getByText('Cobertura TEM · Actual 2/3 · Histórica 0/3 · Comparables 0/3').waitFor();
    await page.waitForFunction(() => window.curveFixture.daily.some(([, from]) => from === Date.parse('2026-11-27') / 1000));
    check((await curve.innerText()).includes('Liquida 30/11/2026 · Cierre'), 'La rueda histórica usa su liquidación T+1');
    await row('S16F7').getByRole('button').click();
    check((await detail.innerText()).includes('Falta vencimiento') && (await detail.innerText()).includes('Sin precio'), 'La tabla conserva y explica las faltantes');
    await date.fill('2026-11-29');
    await curve.getByText('Elegí una rueda anterior con liquidación T+1 confirmada en el calendario BYMA.').waitFor();
    const layout = await curve.evaluate(element => {
      const style = getComputedStyle(element);
      return { scheme: style.colorScheme, text: style.color, background: style.backgroundColor };
    });
    const light = await page.locator('html').getAttribute('data-theme') === 'dma_day';
    const luminance = color => color.match(/[\d.]+/g).slice(0, 3).map(Number).map(value => value / 255)
      .reduce((sum, value, index) => sum + [.2126, .7152, .0722][index] *
        (value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4), 0);
    const text = luminance(layout.text), bg = luminance(layout.background);
    check(layout.scheme === (light ? 'light' : 'dark') && (Math.max(text, bg) + .05) / (Math.min(text, bg) + .05) >= 4.5,
      'Tema nativo y contraste mínimo de texto en la vista');
    await panel.getByRole('button', { name: 'Cantidades rápidas', exact: true }).click();
    await curve.waitFor({ state: 'detached' });
    const before = await page.evaluate(() => window.curveFixture.quotes);
    await page.waitForTimeout(5300);
    check(await page.evaluate(() => window.curveFixture.quotes) === before, 'Salir de Curva y tabla detiene el sondeo');
  } finally { page.off('request', observe); }
  return { checks };
}
