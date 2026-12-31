// Runs against the packaged extension on the simulated loopback fixture.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture\?scenario=regression$/.test(page.url())) throw Error('Select the local regression fixture.');
  const checks = [];
  const check = (condition, label) => { if (!condition) throw Error(label); checks.push(label); };
  async function checkCompact(view, chart, title, method, action) {
    await chart.getByRole('heading', { name: title, exact: true }).waitFor();
    const disclosure = chart.getByLabel('Metodología y fuente', { exact: true });
    const notes = chart.getByText(method, { exact: false });
    check(!await view.locator('.ct-curve-heading:visible').count() && !await notes.isVisible() &&
      await disclosure.locator('svg path').evaluate(path => getComputedStyle(path).stroke !== 'none') &&
      await view.locator('.ct-curve-toolbar').getByRole('button', { name: action }).isVisible(),
      `${title} muestra la métrica y ubica la acción en los controles`);
    await disclosure.press('Enter');
    check(await notes.isVisible() && await disclosure.evaluate(button => {
      const anchor = button.getBoundingClientRect();
      const popup = button.nextElementSibling.getBoundingClientRect();
      const gap = Math.min(Math.abs(popup.top - anchor.bottom), Math.abs(anchor.top - popup.bottom));
      return Math.abs(popup.right - anchor.right) <= 1 && gap <= 8;
    }), `${title} abre la metodología junto al botón con teclado`);
    await disclosure.press('Escape');
    check(!await notes.isVisible() && await chart.isVisible() &&
      await disclosure.evaluate(button => button === document.activeElement),
      `${title} cierra la metodología con Escape, conserva el foco y deja la curva abierta`);
    const viewport = page.viewportSize();
    try {
      for (const [width, height] of [[320, 480], [650, 550]]) {
        await page.setViewportSize({ width, height });
        await page.waitForFunction(expected => {
          const heading = document.querySelector('.ct-curve-card-heading');
          return innerWidth === expected && heading && heading.clientWidth > 0 && heading.clientWidth <= innerWidth;
        }, width);
        await disclosure.scrollIntoViewIfNeeded();
        await disclosure.press('Enter');
        check(await notes.isVisible() && await disclosure.evaluate(button => {
          const box = button.nextElementSibling.getBoundingClientRect();
          const viewport = document.documentElement;
          const trigger = button.getBoundingClientRect();
          const hit = document.elementFromPoint(trigger.left + trigger.width / 2, trigger.top + trigger.height / 2);
          return box.left >= 0 && box.right <= viewport.clientWidth && box.top >= 0 && box.bottom <= viewport.clientHeight &&
            button.contains(hit) && button === document.activeElement;
        }), `${title} mantiene visibles la metodología y el botón enfocado a ${width} px`);
        await disclosure.press('Escape');
      }
    } finally {
      await page.setViewportSize(viewport);
    }
  }
  const modules = [];
  const observe = request => { if (/\/Capitalizables-[\w-]+\.js$/.test(request.url())) modules.push(request.url()); };
  page.on('request', observe);
  const fixtureOrigin = new URL(page.url()).origin;
  await page.addInitScript(origin => {
    if (location.origin !== origin || location.pathname !== '/fixture') return;
    window.curveTestNow = Date.parse('2026-12-01T17:00:00Z');
    // The Playwright clock applies to the entire shared profile. Mock dates only in this fixture.
    window.Date = new Proxy(Date, {
      construct: (date, args, target) => Reflect.construct(date, args.length ? args : [window.curveTestNow], target),
      apply: date => new date(window.curveTestNow).toString(),
      get: (date, key, receiver) => key === 'now' ? () => window.curveTestNow : Reflect.get(date, key, receiver),
    });
  }, fixtureOrigin);
  await page.reload();
  try {
    await page.locator('#MiniOrderForm .ButtonPreset').first().waitFor();
    await page.evaluate(() => {
      const securities = window.mainStore.securityStore.securities = [];
      securities.push(...[
        ['T15E7', '20270115', 100, 101],
        ['S29E7', '20270129', 97, 99],
        ['S16F7', '20270216', undefined, 101],
        ['S15E7', '20270115', undefined, undefined],
        ['S16M7', undefined, undefined, undefined],
      ].map(([ticker, maturityDateStr, last, close]) => ({
        id: ticker + '-24h', marketId: 'bm', currency: 'ARS', cfiCode: 'DBXXXX', settlementType: '2', symbolStr: ticker,
        close, refData: { maturityDateStr, factor: .01 }, md: { lst: last, lstdStr: '2026-12-01T15:01:05Z' },
      })));
      const references = { AL30D: 50, GD30D: 64, YMCJD: 98, GD30: 90000 };
      const bondSecurities = [
        ['AL30D', 'USD', 60], ['GD30D', 'USD', 62], ['YMCJD', 'USD', 98], ['BA7DD', 'USD', 76],
        ['AL35D', 'USD', 66], ['GD35D', 'USD', 68], ['TTCAD', 'USD', 95], ['BB7DD', 'USD', 72],
        ['AL30', 'ARS', 90000], ['GD30', 'ARS', 94500], ['YMCJO', 'ARS', 150000], ['BA37D', 'ARS', 115000],
        ['AL30C', 'EXT', 59.35], ['GD30C', 'EXT', 62.20], ['YMCJC', 'EXT', 99.30], ['DEMO30D', 'USD', 93],
      ].map(([ticker, currency, last]) => ({
        id: ticker + '-24h', marketId: 'bm', currency, cfiCode: 'DBXXXX', settlementType: '2', symbolStr: ticker,
        securityMepId: /^(AL30|GD30)$/.test(ticker) ? ticker + 'D-24h' : undefined,
        refData: { factor: .01 }, md: { lst: last, refp: references[ticker], lstdStr: '2026-12-01T15:01:05Z' },
      }));
      securities.push(...bondSecurities);
      window.curveFixture = { daily: [], quotes: 0, bonds: 0, bondSecurities };
      window.curveFixture.initialLetterBooks = securities.filter(security => !bondSecurities.includes(security))
        .map(security => [security, security.md]);
      window.curveFixture.initialLetterBooks.forEach(([security]) => { security.md = {}; });
      securities.splice(0, securities.length, ...bondSecurities);
      window.addEventListener('message', event => {
        if (event.data?.kind === 'request' && event.data.method === 'curveMarket') {
          window.curveFixture.quotes++;
          if (event.data.params.tickers.length) window.curveFixture.firstSelectedRead ??= event.data.id;
        }
        if (event.data?.kind === 'response' && event.data.id === window.curveFixture.firstSelectedRead) {
          window.curveFixture.firstCatalogSize = event.data.result?.catalog?.length;
        }
        if (event.data?.kind === 'request' && event.data.method === 'bondCurveMarket') {
          window.curveFixture.bonds++;
          window.curveFixture.bondRequest = event.data.id;
          window.curveFixture.bondSpecies = event.data.params.species.map(item => item.ticker);
        }
        if (event.data?.kind === 'response' && event.data.id === window.curveFixture.bondRequest) {
          window.curveFixture.bondResponses = window.curveFixture.bonds;
        }
      });
      window.mainStore.seriesStore = { getDailySeries: async (id, from, to) => {
        window.curveFixture.daily.push([id, from, to]);
        const close = securities.find(s => s.id === id)?.close;
        if (!close) return { series: [] };
        const bars = [['2026-11-12', close + 2, 10], ['2026-11-18', close + 9, 10], ['2026-11-20', close + 1, id === 'T15E7-24h' ? 10 : 0],
          ['2026-11-23', 50, 10], ['2026-11-28', 60, 10], ['2026-11-30', close, 10]];
        return { series: bars.map(([day, price, volume]) => ({ date: new Date(day), close: price, volume }))
          .filter(point => point.date.getTime() / 1000 >= from && point.date.getTime() / 1000 <= to) };
      } };
    });
    check(!modules.length && await page.evaluate(() => window.curveFixture.quotes === 0), 'Arranque sin módulo ni consultas de la curva');
    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
    const panel = page.getByRole('region', { name: 'Configuración de ChuchoTriz' });
    const curveTab = panel.getByRole('button', { name: 'Curva y tabla', exact: true });
    check(await curveTab.locator('svg path').evaluateAll(paths => paths.some(path => /[cC]/.test(path.getAttribute('d') || ''))),
      'El menú muestra ejes y una línea curva');
    await curveTab.click();
    const curve = panel.locator('.ct-curve');
    const mode = curve.getByLabel('Comparar con', { exact: true });
    const compare = curve.getByRole('checkbox', { name: 'Comparar', exact: true });
    const start = curve.getByLabel('Desde', { exact: true });
    const letterChart = curve.getByRole('region', { name: 'Curva de rendimientos' });
    const loadingLetters = letterChart.getByRole('status').filter({ hasText: 'Buscando precios actuales en Matriz…' });
    await page.waitForFunction(() => window.curveFixture.firstCatalogSize === 0);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    check(await loadingLetters.isVisible() && await letterChart.getByRole('button', { name: /· Actual/ }).count() === 0,
      'El aviso sigue visible tras la primera respuesta con catálogo vacío');
    await page.evaluate(() => {
      window.mainStore.securityStore.securities.unshift(...window.curveFixture.initialLetterBooks.map(([security]) => security));
    });
    await curve.getByText('Cobertura TEM · Actual 0/8 · Promedio 3/8 · Comparables 0/8').waitFor();
    check(await loadingLetters.isVisible() && await loadingLetters.locator('span[aria-hidden="true"]').isVisible() &&
      await letterChart.getByRole('button', { name: /T15E7 · Promedio/ }).isVisible() &&
      !await letterChart.getByRole('button', { name: /· Actual/ }).count(),
      'El gráfico indica que busca precios actuales mientras muestra el promedio ya disponible');
    const loadingColors = await loadingLetters.evaluate(element => ({
      text: getComputedStyle(element).color, indicator: getComputedStyle(element.firstElementChild).borderTopColor,
      background: getComputedStyle(element.closest('.ct-curve-card')).backgroundColor,
    }));
    await page.evaluate(() => {
      window.curveFixture.initialLetterBooks.forEach(([security, md]) => { security.md = md; });
      delete window.curveFixture.initialLetterBooks;
    });
    await curve.getByText('Cobertura TEM · Actual 2/8 · Promedio 3/8 · Comparables 2/8').waitFor();
    check(!await loadingLetters.count() && await letterChart.getByRole('button', { name: /T15E7 · Actual/ }).isVisible(),
      'El aviso se retira al terminar la espera inicial y deja visibles los precios disponibles');
    check(await compare.isChecked() && await mode.inputValue() === 'average' && await start.inputValue() === '2026-11-17' &&
      (await curve.innerText()).includes('Hasta 30/11/2026 · 9 ruedas'), 'Comparar abre tildado en el promedio de los últimos 14 días corridos');
    const initialCalls = await page.evaluate(() => window.curveFixture.daily);
    check(initialCalls.length === 3 && initialCalls.every(([, from, to]) => from === Date.parse('2026-11-17') / 1000 &&
      to === Date.parse('2026-12-01') / 1000 - 1), 'Una consulta de rango por ticker de catálogo en la carga inicial');
    await compare.uncheck();
    await curve.getByText('Cobertura TEM · Actual 2/8', { exact: true }).waitFor();
    check(await mode.isDisabled() && await start.count() === 0 && await curve.locator('.ct-curve-fit.ct-curve-historical').count() === 0 &&
      await curve.getByRole('columnheader', { name: 'Δ pb' }).count() === 0 && await page.evaluate(() => window.curveFixture.daily.length === 3),
      'Destildar Comparar deja solo la curva y la tabla actuales, sin consultar el histórico');
    await compare.check();
    await curve.getByText('Cobertura TEM · Actual 2/8 · Promedio 3/8 · Comparables 2/8').waitFor();
    check(await page.evaluate(() => window.curveFixture.daily.length === 3), 'Volver a tildar Comparar reutiliza la ventana en caché');
    await mode.selectOption('session');
    await curve.getByText('Cobertura TEM · Actual 2/8 · Histórica 3/8 · Comparables 2/8').waitFor();
    const row = symbol => curve.locator('tr[data-ticker="' + symbol + '"]');
    const defaults = [
      ['T15E7', '2027-01-15', 161.10], ['S29E7', '2027-01-29', 111.68],
      ['S16F7', '2027-02-16', 105.67], ['S26F7', '2027-02-26', 108.37],
      ['T30A7', '2027-04-30', 157.34], ['T31Y7', '2027-05-31', 151.56],
      ['T30J7', '2027-06-30', 156.04], ['S16L7', '2027-07-16', 120.44],
    ];
    const expectedTickers = defaults.map(([symbol]) => symbol);
    check(JSON.stringify(await curve.locator('tbody tr').evaluateAll(rows => rows.map(row => row.dataset.ticker))) ===
      JSON.stringify(expectedTickers), 'La tabla precarga los ocho instrumentos por vencimiento');
    check(modules.length === 1, 'El módulo se carga una vez al abrir la vista');
    await curve.locator('.ct-curve-ticker-labels span').filter({ hasText: 'S16F7' }).waitFor();
    const labels = await curve.locator('.ct-curve-ticker-labels span').allTextContents();
    check(labels.sort().join(',') === 'S16F7,S29E7,T15E7', 'Hay un rótulo por ticker, incluidos los que tienen solo cierre histórico');
    const axis = await curve.evaluate(element => ({
      firstTick: Number(element.querySelector('.ct-curve-x-axis span').textContent),
      markerX: [...element.querySelectorAll('.ct-curve-point svg')].map(point => parseFloat(point.getAttribute('x'))),
    }));
    check(axis.firstTick > 0 && Math.min(...axis.markerX) > 0 && Math.max(...axis.markerX) < 100,
      'El eje de días se ajusta a los vencimientos de ambas ruedas con margen a la izquierda y a la derecha');
    const density = await curve.evaluate(element => {
      const panel = element.closest('.ct-free-settings-panel');
      const style = selector => getComputedStyle(element.querySelector(selector));
      return {
        fontMatches: getComputedStyle(element).fontFamily === getComputedStyle(panel.querySelector('.ct-free-settings-header')).fontFamily,
        backgroundMatches: getComputedStyle(element).backgroundColor === getComputedStyle(panel).backgroundColor,
        titleMatches: style('.ct-curve-card-heading h3').fontSize === style('.ct-curve-grid > section > h3').fontSize,
        ticks: style('.ct-curve-x-axis span').fontSize, text: style('td').fontSize,
        actionHeight: element.querySelector('.ct-curve-toolbar .ct-curve-actions button').getBoundingClientRect().height,
        rowHeight: element.querySelector('tbody tr').getBoundingClientRect().height,
      };
    });
    check(density.fontMatches && density.backgroundMatches && density.titleMatches && density.ticks === '11px' &&
      density.text === '12px' && density.actionHeight <= 28 && density.rowHeight <= 26,
      'Tipografía, fondo y densidad de la vista alineados con Matriz');
    await checkCompact(curve.locator('.ct-curve-letters'), letterChart, 'TEM bruta (%)', 'Liquidación T+1 · Último operado', 'Configurar instrumentos');
    await curve.getByRole('button', { name: 'Configurar instrumentos' }).click();
    const maturity = curve.getByLabel('Vencimiento', { exact: true });
    const ticker = curve.getByLabel('Ticker', { exact: true });
    const rescue = curve.getByLabel('Valor de rescate', { exact: true });
    const include = curve.getByRole('button', { name: 'Incluir instrumento' });
    const save = curve.getByRole('button', { name: 'Guardar cambios' });
    const unit = curve.getByLabel('Unidad del rescate');
    const editor = await maturity.evaluate(input => ({
      font: getComputedStyle(input).fontFamily, inputHeight: input.getBoundingClientRect().height,
      field: getComputedStyle(input).backgroundColor, native: getComputedStyle(input.closest('.ct-curve')).getPropertyValue('--ant-input-background').trim(),
    }));
    check(editor.inputHeight <= 28 && editor.font.includes('Lato') && editor.field !== 'rgba(0, 0, 0, 0)' && !!editor.native,
      'Editor compacto con la tipografía y superficie de los controles de Matriz');
    const listed = symbol => curve.getByRole('button', { name: symbol, exact: true });
    for (const [symbol, expiration, payment] of defaults) {
      await listed(symbol).click();
      if (await ticker.inputValue() !== symbol || await maturity.inputValue() !== expiration ||
          Number(await rescue.inputValue()) !== payment || await unit.inputValue() !== '100') {
        throw Error('Datos predeterminados incorrectos de ' + symbol);
      }
    }
    check(true, 'Los ocho vencimientos y pagos finales precargados coinciden en ARS por VN 100');
    await curve.getByRole('button', { name: 'Nuevo instrumento' }).click();
    await ticker.fill('S15E7');
    await page.waitForFunction(() => document.querySelector('.ct-curve input[type=date]')?.value === '2027-01-15');
    check(await maturity.inputValue() === '2027-01-15', 'Toma vencimiento de Matriz para un instrumento nuevo');
    await listed('T15E7').click();
    await maturity.fill('2027-01-16');
    await rescue.fill('-1');
    await save.click();
    await curve.getByRole('alert').filter({ hasText: 'mayor que cero' }).waitFor();
    await rescue.fill('1650');
    await unit.selectOption('1000');
    await save.click();
    await curve.getByText('T15E7 guardado').waitFor();
    await curve.getByRole('button', { name: 'Guardar cambios' }).waitFor();
    check(await ticker.inputValue() === 'T15E7' && await maturity.inputValue() === '2027-01-16' &&
      await rescue.inputValue() === '1650' && await unit.inputValue() === '1000', 'La configuración guardada prevalece sobre el valor predeterminado');
    await listed('S16L7').click();
    await curve.getByRole('button', { name: 'Quitar S16L7' }).click();
    await curve.getByText('Instrumento quitado').waitFor();
    await ticker.fill('S16M7');
    await include.click();
    await curve.getByText('S16M7 guardado').waitFor();
    check(await maturity.inputValue() === '', 'Permite conservar una especie con campos faltantes');
    await curve.getByRole('button', { name: 'Volver a Curva y tabla' }).click();
    await curve.getByText('Cobertura TEM · Actual 2/8 · Histórica 3/8 · Comparables 2/8').waitFor();
    check(await curve.getByRole('button', { name: 'Configurar instrumentos' }).evaluate(button => button === document.activeElement),
      'Volver de la configuración de Letras devuelve el foco al botón que la abrió');
    check(await row('S16L7').count() === 0 && await row('S16M7').count() === 1, 'Respeta una exclusión y un alta sin precio');
    const point = curve.getByRole('button', { name: /S29E7 · Actual/ });
    await point.focus();
    await point.press('Enter');
    check(await row('S29E7').getAttribute('data-selected') === 'true', 'Seleccionar el punto por teclado selecciona la fila');
    await curve.getByRole('button', { name: /T15E7 · Actual/ }).locator('.ct-curve-mark').click();
    check(await row('T15E7').getAttribute('data-selected') === 'true', 'El marcador mantiene la selección con el puntero');
    const detail = curve.getByRole('region', { name: 'Detalle de la especie' });
    check((await detail.innerText()).includes('16/01/2027') && (await detail.innerText()).includes('12:01:05'), 'El detalle conserva el vencimiento corregido y muestra la hora local');
    check(await curve.locator('.ct-curve-fit').count() === 2, 'Dibuja los dos ajustes dentro del rango de cada rueda');
    const date = curve.getByLabel('Rueda histórica', { exact: true });
    check(await date.inputValue() === '2026-11-30', 'Abre en la rueda anterior');
    await date.fill('2026-11-27');
    await curve.getByText('Cobertura TEM · Actual 2/8 · Histórica 0/8 · Comparables 0/8').waitFor();
    await page.waitForFunction(() => window.curveFixture.daily.some(([, from]) => from === Date.parse('2026-11-27') / 1000));
    check((await curve.innerText()).includes('Liquida 30/11/2026 · Cierre'), 'La rueda histórica usa su liquidación T+1');
    await row('S16M7').getByRole('button').click();
    check((await detail.innerText()).includes('Falta vencimiento') && (await detail.innerText()).includes('Sin precio'), 'La tabla conserva y explica las faltantes');
    await date.fill('2026-11-29');
    await curve.getByText('Elegí una rueda anterior con liquidación T+1 confirmada en el calendario BYMA.').waitFor();
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 850 });
    await page.waitForFunction(() => {
      const chart = document.querySelector('.ct-curve-chart'), plot = chart?.querySelector('.ct-curve-plot');
      const labels = [...(plot?.querySelectorAll('.ct-curve-ticker-labels span') ?? [])].map(label => label.getBoundingClientRect());
      return plot && chart.getBoundingClientRect().width > 0 && chart.getBoundingClientRect().width < 400 &&
        labels.length === 2 && labels.every(box => box.right <= plot.getBoundingClientRect().right + 1);
    });
    const compact = await curve.evaluate(element => {
      const tick = element.querySelector('.ct-curve-x-axis span');
      const chart = element.querySelector('.ct-curve-chart').getBoundingClientRect();
      const table = element.querySelector('.ct-curve-table').getBoundingClientRect();
      return { axis: getComputedStyle(tick).fontSize, stacked: table.top > chart.bottom,
        fits: element.scrollWidth <= element.clientWidth + 1 };
    });
    check(compact.axis === density.ticks && compact.stacked && compact.fits, 'Gráfico y tabla apilados con rótulos de ticker visibles en móvil');
    await page.setViewportSize(viewport);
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
    const loadingBackground = luminance(loadingColors.background);
    const contrast = color => (Math.max(luminance(color), loadingBackground) + .05) / (Math.min(luminance(color), loadingBackground) + .05);
    check(contrast(loadingColors.text) >= 4.5 && contrast(loadingColors.indicator) >= 3,
      'Mensaje y animación de precios legibles sobre el gráfico');
    await panel.getByRole('button', { name: 'Cantidades rápidas', exact: true }).click();
    await curve.waitFor({ state: 'detached' });
    const before = await page.evaluate(() => window.curveFixture.quotes);
    await page.waitForTimeout(5300);
    check(await page.evaluate(() => window.curveFixture.quotes) === before, 'Salir de Curva y tabla detiene el sondeo');
    await panel.getByRole('button', { name: 'Curva y tabla', exact: true }).click();
    check(await date.inputValue() === '2026-11-29', 'Reabrir Letras conserva la fecha y deja disponible su validación');
    await date.fill('');
    await curve.getByText('Cobertura TEM · Actual 2/8 · Histórica 3/8 · Comparables 2/8').waitFor();
    await mode.selectOption('average');
    await curve.getByText('Cobertura TEM · Actual 2/8 · Promedio 3/8 · Comparables 2/8').waitFor();
    check(await loadingLetters.isVisible() && await letterChart.getByRole('button', { name: /T15E7 · Actual/ }).isVisible(),
      'Con cobertura parcial se muestran a la vez el aviso y los precios disponibles');
    await row('T15E7').getByRole('button').click();
    check((await detail.innerText()).includes('16/01/2027') && await row('S16L7').count() === 0,
      'La edición y la exclusión persisten al reabrir');
    const callsBeforeAverage = await page.evaluate(() => window.curveFixture.daily.length);
    const expected = [[110, 58], [102, 53], [101, 46]].reduce((sum, [close, days]) => sum + ((165 / close) ** (30 / days) - 1) / 3, 0) * 100;
    const expectedText = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(expected) + ' %';
    const averageCell = row('T15E7').locator('td').nth(1);
    check((await averageCell.innerText()).includes(expectedText) && (await averageCell.innerText()).includes('3/9 ruedas') &&
      (await row('S29E7').innerText()).includes('2/9 ruedas'), 'TEM media por rueda, con feriados, fines de semana y volumen cero excluidos');
    check(await averageCell.evaluate(cell => {
      const tempo = document.createRange();
      tempo.selectNode(cell.firstChild);
      const rate = tempo.getBoundingClientRect(), count = cell.querySelector('small').getBoundingClientRect();
      return count.left > rate.right && count.top < rate.bottom && count.bottom > rate.top;
    }), 'La cobertura queda a la derecha de la TEM media en la misma línea');
    const chartBounds = () => curve.evaluate(element => ({
      plot: element.querySelector('.ct-curve-plot').clientHeight,
      table: element.querySelector('.ct-curve-grid .ct-curve-table').clientHeight,
      detailVisible: element.querySelector('.ct-curve-detail').getBoundingClientRect().bottom <= element.getBoundingClientRect().bottom + 1,
    }));
    await page.setViewportSize({ width: viewport.width, height: 760 });
    const short = await chartBounds();
    await page.setViewportSize(viewport);
    await page.waitForFunction(previous => document.querySelector('.ct-curve-plot').clientHeight >= previous + 120, short.plot);
    const tall = await chartBounds();
    check(tall.table >= short.table + 120 && tall.detailVisible, 'El gráfico y la tabla crecen con el panel y el detalle sigue visible');
    const expectedDelta = (((165 / 100) ** (30 / 45) - 1) * 100 - expected) * 100;
    const deltaText = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2, signDisplay: 'exceptZero' }).format(expectedDelta);
    check(await row('T15E7').locator('td').nth(2).innerText() === deltaText, 'Δ pb compara la TEM actual con la TEM media sin redondeo previo');
    await curve.getByRole('button', { name: /T15E7 · Promedio 14 días/ }).waitFor();
    check((await detail.innerText()).includes('Días medios al vencimiento') && (await detail.innerText()).includes('3 de 9 ruedas con TEM válida'),
      'La curva y el detalle identifican el promedio y su muestra');
    await start.fill('2026-11-10');
    await averageCell.getByText('4/13 ruedas', { exact: true }).waitFor();
    await curve.getByRole('button', { name: /T15E7 · Promedio 21 días/ }).waitFor();
    const longerCalls = await page.evaluate(count => window.curveFixture.daily.slice(count), callsBeforeAverage);
    check((await curve.innerText()).includes('Hasta 30/11/2026') && await start.getAttribute('max') === '2026-11-30' &&
      longerCalls.length === 4 && longerCalls.every(([, from, to]) => from === Date.parse('2026-11-10') / 1000 &&
        to === Date.parse('2026-12-01') / 1000 - 1), 'Una fecha inicial más antigua suma ruedas y mantiene el cierre de la ventana');
    await start.fill('');
    await averageCell.getByText('3/9 ruedas', { exact: true }).waitFor();
    check(await start.inputValue() === '2026-11-17', 'Limpiar Desde vuelve a los últimos 14 días');
    await curve.getByRole('button', { name: 'Actualizar promedio' }).click();
    await page.waitForFunction(count => window.curveFixture.daily.length === count, callsBeforeAverage + 8);
    await averageCell.getByText('3/9 ruedas', { exact: true }).waitFor();
    await mode.selectOption('session');
    await curve.getByText('Cobertura TEM · Actual 2/8 · Histórica 3/8 · Comparables 2/8').waitFor();
    check(await page.evaluate(start => window.curveFixture.daily.length === start, callsBeforeAverage + 8),
      'Actualizar el promedio conserva la caché de la comparación de una rueda');
    check(await page.evaluate(() => window.curveFixture.bonds === 0), 'Los bonos permanecen sin sondeo hasta abrir el panel');
    const dailyRequestsBeforeBonds = await page.evaluate(() => window.curveFixture.daily.length);
    await page.evaluate(() => {
      const bonds = window.curveFixture.bondSecurities;
      window.curveFixture.initialBondBooks = bonds.map(security => [security, security.md]);
      bonds.forEach(security => { security.md = {}; });
    });
    const bondsTab = curve.getByRole('button', { name: 'Bonos USD', exact: true });
    const buttonIcon = button => button.locator('svg.ct-tool-icon[aria-hidden="true"][focusable="false"]');
    check(await buttonIcon(bondsTab).isVisible() &&
      await buttonIcon(curve.getByRole('button', { name: 'Letras y capitalizables', exact: true })).isVisible(),
      'Las pestañas de renta fija tienen iconos junto al texto');
    await bondsTab.click();
    const bondDetail = curve.getByRole('region', { name: 'Detalle del bono' });
    const bondTable = curve.getByRole('region', { name: 'Tabla comparativa de bonos' });
    const loadingBonds = curve.getByRole('status').filter({hasText:'Buscando cotizaciones a 24 h en Matriz…'});
    await page.waitForFunction(() => window.curveFixture.bonds > 0);
    check(await loadingBonds.isVisible() && await loadingBonds.locator('span[aria-hidden="true"]').isVisible(),
      'El indicador de cotizaciones se muestra desde el primer libro vacío');
    await page.evaluate(() => {
      window.curveFixture.initialBondBooks.forEach(([security, md]) => { security.md = md; });
      delete window.curveFixture.initialBondBooks;
    });
    await bondDetail.getByText('60,00 USD MEP', { exact: true }).waitFor();
    await checkCompact(curve.locator('.ct-bond-curve'), curve.getByRole('region', { name: 'Curva de rendimientos' }),
      'TIR anual en USD (%)', 'TIR efectiva anual bruta al vencimiento', 'Configurar instrumentos');
    check(!await loadingBonds.count(), 'El indicador se retira cuando llegan precios de la rueda');
    check(await bondTable.getByRole('row').count() === 61, 'El catálogo de Bonos USD carga los 60 títulos con sus especies');
    const changeFor = ticker => bondTable.getByRole('row', {name: new RegExp(ticker)}).getByRole('cell').nth(2);
    check(await bondTable.getByRole('columnheader', {name:'Var. diaria %',exact:true}).isVisible() &&
      !await bondTable.getByRole('columnheader', {name:/^(Tipo|Pago)$/}).count() &&
      await changeFor('AL30D').innerText() === '+20,00 %' && await changeFor('GD30D').innerText() === '-3,13 %' &&
      await changeFor('YMCJD').innerText() === '0,00 %' && await changeFor('BA7DD').innerText() === '—' &&
      await page.evaluate(previous => window.curveFixture.daily.length === previous, dailyRequestsBeforeBonds),
      'La tabla muestra variación positiva, negativa, nula y sin referencia sin nuevas consultas históricas');
    const colorOf = ticker => changeFor(ticker).evaluate(cell => getComputedStyle(cell).color);
    check(await colorOf('AL30D') === (light ? 'rgb(7, 93, 54)' : 'rgb(129, 225, 182)') &&
      await colorOf('GD30D') === (light ? 'rgb(162, 24, 52)' : 'rgb(255, 164, 175)') &&
      await colorOf('YMCJD') === await colorOf('BA7DD'), 'La variación positiva es verde y la negativa roja, con cero y faltantes neutros');
    check(await bondTable.locator('thead th button').count() === 9 && !await bondTable.locator('thead th[aria-sort]').count(),
      'Todos los encabezados permiten ordenar y el catálogo conserva su orden inicial');
    const ordered = (index, descending) => bondTable.evaluate((region, {index, descending}) => {
      const values = [...region.querySelectorAll('tbody tr')].map(row => {
        const text = row.cells[index].textContent.trim();
        return text === '—' ? undefined : parseFloat(text.replaceAll('.', '').replace(',', '.'));
      });
      const known = values.filter(value => value !== undefined);
      return known.length >= 2 && known.every(Number.isFinite) && values.slice(known.length).every(value => value === undefined) &&
        known.slice(1).every((value, i) => descending ? value <= known[i] : value >= known[i]);
    }, {index,descending});
    for (const [label, index] of [['Var. diaria %', 3], ['TIR USD (%)', 4], ['Duración', 5]]) {
      const header = bondTable.getByRole('columnheader', {name:label,exact:true});
      const button = header.getByRole('button');
      await button.press('Enter');
      check(await header.getAttribute('aria-sort') === 'ascending' && await ordered(index, false),
        `Orden ascendente de ${label} por teclado con faltantes al final`);
      await button.click();
      check(await header.getAttribute('aria-sort') === 'descending' && await ordered(index, true) &&
        await bondTable.locator('thead th[aria-sort]').count() === 1,
        `Segundo clic en ${label} invierte el orden con faltantes al final`);
    }
    const bondFamilies = curve.getByRole('group', { name: 'Tipo de bono', exact: true });
    const lawAr = bondFamilies.getByRole('button', { name: 'HD Ley Arg.', exact: true });
    const lawNy = bondFamilies.getByRole('button', { name: 'HD Ley NY', exact: true });
    const provinces = bondFamilies.getByRole('button', { name: 'Subsoberanos', exact: true });
    const companies = bondFamilies.getByRole('button', { name: 'ONs', exact: true });
    check((await Promise.all([lawAr, lawNy, provinces, companies].map(button => buttonIcon(button).locator('path').getAttribute('d'))))
      .every((path, index, paths) => path && paths.indexOf(path) === index) &&
      await buttonIcon(curve.getByRole('button', { name: /^Referencia MEP/ })).isVisible() &&
      await buttonIcon(curve.locator('.ct-bond-curve').getByRole('button', { name: 'Configurar instrumentos', exact: true })).isVisible(),
      'Los cuatro tipos, la referencia y la configuración tienen iconos distinguibles');
    const flowsToggle = bondDetail.getByRole('button', { name: /Ver los \d+ pagos/ });
    const expandIcon = await buttonIcon(flowsToggle).locator('path').getAttribute('d');
    await flowsToggle.click();
    const collapseFlows = bondDetail.getByRole('button', { name: 'Mostrar próximos 3', exact: true });
    check(await collapseFlows.getAttribute('aria-expanded') === 'true' &&
      await buttonIcon(collapseFlows).locator('path').getAttribute('d') !== expandIcon,
      'El icono de pagos cambia al desplegar el flujo');
    await collapseFlows.click();
    const filtersOnOneLine = width => {
      if (width !== undefined && innerWidth !== width) return false;
      const group = document.querySelector('.ct-bond-curve .ct-bond-types');
      const currency = group?.parentElement.querySelector('select[aria-label="Cotización"]');
      if (!currency) return false;
      const buttons = [...group.querySelectorAll('button')];
      const center = node => { const rect = node.getBoundingClientRect(); return rect.top + rect.height / 2; };
      return buttons.length === 4 && buttons.every(button => Math.abs(center(button) - center(currency)) < 2);
    };
    const waitForFilters = async width => {
      try {
        const result = await page.waitForFunction(filtersOnOneLine, width);
        await result.dispose();
        return true;
      } catch (error) {
        if (error.name !== 'TimeoutError') throw error;
        return false;
      }
    };
    const yieldCurves = curve.locator('.ct-bond-curve .ct-curve-fit');
    await yieldCurves.last().waitFor();
    check(await page.evaluate(filtersOnOneLine) && await bondFamilies.getByRole('button', { pressed: true }).count() === 4,
      'Los cuatro grupos arrancan activos en la misma línea que Cotización');
    check(JSON.stringify(await yieldCurves.evaluateAll(lines => lines.map(line => line.dataset.bondSeries))) ===
      JSON.stringify(['argentina', 'nueva-york', 'subsoberano', 'on']),
      'El gráfico dibuja cuatro curvas independientes cuando hay observaciones suficientes');
    check(await yieldCurves.evaluateAll(lines => lines.every(line => {
      const x = [...line.closest('svg[role=group]').querySelectorAll(`[role=button][data-bond-series="${line.dataset.bondSeries}"] svg`)]
        .map(marker => parseFloat(marker.getAttribute('x')));
      const fit = line.getAttribute('points').split(' ').map(point => point.split(',').map(Number));
      return x.length >= 2 && fit.every(point => point.every(Number.isFinite)) &&
        Math.abs(fit[0][0] - Math.min(...x)) < 0.0001 && Math.abs(fit.at(-1)[0] - Math.max(...x)) < 0.0001;
    })), 'Cada curva usa sólo el rango de duraciones de su propio grupo');
    const visibility = bondTable.getByRole('checkbox');
    check(await visibility.count() === 60 && await visibility.evaluateAll(boxes => boxes.every(box => box.checked)),
      'Todos los bonos arrancan marcados para mostrarse en el gráfico');
    const al35 = bondTable.getByRole('checkbox', { name: 'Mostrar AL35D en el gráfico' });
    const al35Point = curve.getByRole('button', { name: /AL35D · Actual/ });
    const argentineFit = yieldCurves.and(curve.locator('[data-bond-series="argentina"]'));
    await al35.press('Space');
    check(!await al35.isChecked() && !await al35Point.count() && !await argentineFit.count() &&
      await bondTable.getByRole('row').count() === 61 &&
      await bondTable.getByRole('button', { name: 'AL30D', exact: true }).getAttribute('aria-pressed') === 'true',
      'Ocultar un bono por teclado lo excluye del ajuste de su grupo y conserva la tabla y la selección');
    await al35.check();
    check(await al35Point.count() === 1 && await yieldCurves.count() === 4,
      'Volver a marcar el bono restaura su punto y la curva de su grupo');
    await companies.press('Space');
    await page.waitForFunction(() => window.curveFixture.bondSpecies.length === 38);
    check(await bondTable.getByRole('row').count() === 40 && await companies.getAttribute('aria-pressed') === 'false',
      'Desactivar ONs por teclado conserva soberanos y subsoberanos en la tabla y en la consulta');
    await provinces.click();
    await page.waitForFunction(() => window.curveFixture.bondSpecies.length === 16);
    check(await bondTable.getByRole('row').count() === 18, 'El filtro soberano acota la tabla y la consulta al catálogo Hard Dollar');
    await lawNy.click();
    await page.waitForFunction(() => window.curveFixture.bondSpecies.length === 9);
    check(await bondTable.getByRole('row').count() === 10 &&
      await bondTable.getByRole('button', { name: 'AL30D', exact: true }).isVisible() &&
      !await bondTable.getByRole('button', { name: 'GD30D', exact: true }).count(),
      'Ley argentina muestra sólo sus bonos y suscribe únicamente sus especies');
    await lawAr.click();
    check(await curve.getByText('Seleccioná al menos un tipo de bono.').isVisible() &&
      !await bondTable.count() && await curve.getByLabel('Cotización', { exact: true }).isVisible(),
      'Al desactivar todos los tipos se conserva la fila de filtros para volver a seleccionar');
    await lawNy.click();
    await page.waitForFunction(() => window.curveFixture.bondSpecies.length === 7);
    await yieldCurves.first().waitFor();
    check(await bondTable.getByRole('row').count() === 9 && await yieldCurves.count() === 1 &&
      await yieldCurves.first().getAttribute('data-bond-series') === 'nueva-york' &&
      await bondTable.getByRole('button', { name: 'PAY5', exact: true }).isVisible(),
      'Ley Nueva York conserva PAY5 y muestra únicamente su curva');
    await lawNy.click();
    await provinces.click();
    await page.waitForFunction(() => window.curveFixture.bondSpecies.length === 22);
    check(await bondTable.getByRole('row').count() === 23, 'El filtro subsoberano acota la tabla y las especies de la consulta');
    await companies.click();
    await page.waitForFunction(() => window.curveFixture.bondSpecies.length === 43);
    check(await bondTable.getByRole('row').count() === 44, 'Subsoberanos y ONs se combinan en la tabla y en la consulta');
    await provinces.click();
    await page.waitForFunction(() => window.curveFixture.bondSpecies.length === 21);
    check(await bondTable.getByRole('row').count() === 22, 'El filtro ON conserva YMCJD junto a las 20 ONs del ranking');
    await lawAr.click();
    await lawNy.click();
    await provinces.click();
    await curve.getByRole('button', { name: /GD30D · Actual/ }).press('Enter');
    check(await bondTable.getByRole('button', { name: 'GD30D', exact: true }).getAttribute('aria-pressed') === 'true',
      'Punto, tabla y detalle comparten la selección');
    const schedule = bondDetail.getByRole('table');
    const expectedFlows = await schedule.innerText();
    await curve.getByLabel('Cotización', { exact: true }).selectOption('ARS');
    await bondDetail.getByText('94.500,00 ARS', { exact: true }).waitFor();
    check(await changeFor('GD30').innerText() === '+5,00 %', 'La variación usa la referencia de la especie cotizada en pesos');
    const mepStatus = curve.locator('[aria-label="MEP de referencia"]');
    await mepStatus.filter({ hasText: /AL30\/AL30D · 1\.500,00/ }).waitFor();
    check(await schedule.innerText() === expectedFlows && (await bondDetail.innerText()).includes('Precio convertido 63,00 USD MEP'),
      'Pasar a ARS conserva el flujo USD y convierte con el implícito AL30/AL30D a 24 h');
    const manualMep = curve.getByLabel('MEP manual de la rueda (ARS/USD)');
    await manualMep.fill('1575');
    await bondDetail.getByText('Precio convertido 60,00 USD MEP').waitFor();
    await manualMep.fill('');
    await curve.getByLabel('Cotización', { exact: true }).selectOption('EXT');
    await bondTable.getByRole('row', { name: /BA7DC/ })
      .getByText('Especie 24 h fuera del catálogo').waitFor();
    await bondTable.getByRole('button', { name: 'BA7DC', exact: true }).click();
    check((await bondDetail.innerText()).includes('01/03/2027') && (await bondDetail.innerText()).includes('3,28'),
      'La fila sin cotización mantiene el flujo provincial oficial');
    const bondLayout = () => curve.evaluate(element => {
      const chart = element.querySelector('.ct-bond-chart').getBoundingClientRect();
      const detail = element.querySelector('.ct-bond-detail').getBoundingClientRect();
      const list = element.querySelector('.ct-bond-comparison');
      const table = list.getBoundingClientRect();
      const scroll = list.querySelector('.ct-curve-table');
      return { alongside: table.left >= chart.right && Math.abs(table.top - chart.top) < 2,
        fullHeight: Math.abs(table.bottom - detail.bottom) < 2 && Math.abs(scroll.getBoundingClientRect().bottom - table.bottom) < 2,
        scrolls: scroll.scrollHeight > scroll.clientHeight,
        stacked: detail.top >= chart.bottom && Math.abs(detail.left - chart.left) < 2,
        below: table.top >= detail.bottom, fits: element.scrollWidth <= element.clientWidth + 1,
        scheme: getComputedStyle(element.querySelector('.ct-bond-curve')).colorScheme };
    });
    const desktop = await bondLayout();
    check(desktop.alongside && desktop.fullHeight && desktop.scrolls && desktop.stacked && desktop.fits &&
      desktop.scheme === (light ? 'light' : 'dark'),
      'Tabla desplazable a la derecha de toda la altura, detalle bajo la curva y tema nativo en escritorio');
    await page.setViewportSize({ width: 500, height: 850 });
    check(await waitForFilters(500), 'Los cuatro filtros conservan la fila en un ancho intermedio');
    await page.setViewportSize({ width: 390, height: 850 });
    // The width can update before the chart finishes laying out its contents.
    await page.waitForFunction(() => {
      const tool = document.querySelector('.ct-curve');
      return innerWidth === 390 && tool && tool.scrollWidth <= tool.clientWidth + 1;
    });
    const narrow = await bondLayout();
    check(narrow.stacked && narrow.below && narrow.fits, 'Curva, detalle y tabla en orden vertical a 390 px');
    check(await waitForFilters(390) && (await Promise.all([lawAr, lawNy, provinces, companies].map(button => buttonIcon(button).isVisible()))).every(Boolean),
      'Los cuatro iconos, sus rótulos y Cotización comparten la línea a 390 px');
    await page.setViewportSize(viewport);
    const referenceButton = curve.getByRole('button', { name: /^Referencia MEP/ });
    await referenceButton.click();
    const mepConfig = curve.getByRole('region', { name: 'Configurar referencia MEP' });
    check(await mepConfig.getByLabel('Pata en pesos').inputValue() === 'AL30' &&
      await mepConfig.getByLabel('Pata en USD MEP').inputValue() === 'AL30D' &&
      !await curve.getByRole('table', { name: 'Bonos configurados' }).count(),
      'La referencia se abre desde la curva en una pantalla propia con AL30/AL30D');
    check(await buttonIcon(mepConfig.getByRole('button', { name: 'Guardar referencia', exact: true })).isVisible() &&
      await buttonIcon(mepConfig.getByRole('button', { name: 'Volver', exact: true })).isVisible(),
      'Guardar referencia y Volver conservan su texto y muestran iconos');
    await mepConfig.getByLabel('Pares sugeridos').selectOption('GD30/GD30D');
    await mepConfig.getByRole('button', { name: 'Guardar referencia' }).click();
    await curve.getByRole('button', { name: 'Referencia MEP GD30/GD30D' }).waitFor();
    const configButton = curve.locator('.ct-bond-curve').getByRole('button', { name: 'Configurar instrumentos', exact: true });
    await configButton.click();
    const config = curve.getByRole('region', { name: 'Configurar instrumentos', exact: true });
    const configured = config.getByRole('table', { name: 'Bonos configurados' });
    check(await configured.locator('tbody tr').count() === 60 && !await config.getByRole('form').count(),
      'La configuración abre la tabla de todos los bonos con sus acciones');
    check(await buttonIcon(config.getByRole('button', { name: 'Agregar bono', exact: true })).isVisible() &&
      await buttonIcon(configured.getByRole('button', { name: 'Editar YMCJD', exact: true })).isVisible() &&
      await buttonIcon(configured.getByRole('button', { name: 'Eliminar YMCJD', exact: true })).isVisible(),
      'Las acciones de alta, edición y eliminación muestran iconos y conservan el nombre accesible');
    const bondSearch = config.getByRole('searchbox', { name: 'Buscar instrumentos' });
    await bondSearch.fill('  ymCJo ');
    check(await configured.locator('tbody tr').count() === 1 && await configured.getByRole('button', { name: 'Editar YMCJD' }).isVisible(),
      'Buscar una especie alternativa filtra el mismo bono');
    await bondSearch.fill('BUÉNOS aires');
    check(await configured.getByRole('button', { name: 'Editar BA7DD' }).isVisible() && !await configured.getByRole('button', { name: 'Editar YMCJD' }).count(),
      'Buscar un emisor ignora acentos y mayúsculas');
    await bondSearch.fill('sin-coincidencias');
    check(await config.getByRole('status').filter({hasText:'No se encontraron bonos.'}).isVisible(), 'El buscador informa cuando no hay coincidencias');
    await bondSearch.fill('YMCJO');
    const beforeEditing = await page.evaluate(() => window.curveFixture.bonds);
    await configured.getByRole('button', { name: 'Editar YMCJD' }).click();
    const edit = curve.getByRole('region', { name: 'Editar YMCJD', exact: true });
    const editForm = edit.getByRole('form', { name: 'Datos del bono' });
    check(!await configured.count() && await editForm.locator('details.ct-bond-payments').evaluate(el => el.open) &&
      await editForm.getByLabel('Fecha del pago 1', { exact: true }).inputValue() === '2026-03-30',
      'Editar abre una página sin listado con los pagos del bono inicial desplegados');
    await editForm.getByLabel('Nombre del título').fill('YPF · Clase XVIII 2033 editada');
    await edit.getByRole('button', { name: 'Referencia MEP GD30/GD30D' }).click();
    await mepConfig.getByRole('button', { name: 'Cancelar' }).click();
    check(await editForm.getByLabel('Nombre del título').inputValue() === 'YPF · Clase XVIII 2033 editada',
      'Consultar la referencia MEP conserva el borrador al volver al editor');
    await editForm.getByRole('button', { name: 'Guardar cambios' }).click();
    await configured.getByText('YPF · Clase XVIII 2033 editada').waitFor();
    check(await bondSearch.inputValue() === 'YMCJO' && await configured.locator('tbody tr').count() === 1,
      'Volver del editor mantiene la búsqueda activa');
    await bondSearch.fill('');
    await configured.getByRole('button', { name: 'Eliminar AL30D', exact: true }).click();
    const confirmation = config.getByRole('region', { name: 'Confirmar eliminación' });
    await confirmation.getByRole('button', { name: 'Eliminar bono', exact: true }).click();
    await config.getByText('AL30D eliminado de la curva.').waitFor();
    await config.getByRole('button', { name: 'Deshacer', exact: true }).click();
    await configured.getByRole('button', { name: 'Editar AL30D', exact: true }).waitFor();
    await configured.getByRole('button', { name: 'Eliminar AL30D', exact: true }).click();
    await confirmation.getByRole('button', { name: 'Eliminar bono', exact: true }).click();
    await config.getByText('AL30D eliminado de la curva.').waitFor();
    check(await config.locator('.ct-bond-excluded summary').textContent() === 'Bonos del catálogo fuera de la curva · 1',
      'Se puede deshacer la eliminación y recuperar un bono inicial que quedó fuera');
    await bondSearch.fill('AL30C');
    check(await config.getByRole('button', { name: 'Reincorporar AL30D', exact: true }).isVisible(),
      'El buscador encuentra los bonos del catálogo fuera de la curva');
    await bondSearch.fill('');
    await config.getByRole('button', { name: 'Agregar bono', exact: true }).click();
    const form = curve.getByRole('region', { name: 'Agregar bono', exact: true }).getByRole('form', { name: 'Datos del bono' });
    check(!await configured.count() && await form.locator('details.ct-bond-payments').evaluate(el => el.open) &&
      await form.getByRole('button', { name: 'Agregar pago', exact: true }).isVisible(),
      'El alta abre una página sin listado con la sección de pagos desplegada');
    await page.setViewportSize({ width: 390, height: 850 });
    await form.getByRole('button', { name: 'Agregar pago', exact: true }).click();
    check(await form.evaluate(el => el.scrollWidth <= el.clientWidth + 1) &&
      await form.getByLabel('Fecha del pago 1', { exact: true }).evaluate(el => el === document.activeElement),
      'El editor cabe a 390 px y enfoca la fecha al agregar un pago');
    await page.setViewportSize(viewport);
    await form.getByLabel('Nombre del título').fill('ON de prueba');
    await form.getByLabel('Tipo', { exact: true }).selectOption('on');
    await form.getByLabel('Especie en USD MEP', { exact: true }).fill('DEMO30D');
    await form.getByLabel('Fecha del pago 1', { exact: true }).fill('2028-06-30');
    await form.getByLabel('Interés del pago 1', { exact: true }).fill('3,50');
    await form.getByText('Pegar pagos', { exact: true }).click();
    await form.locator('textarea').fill('2028-12-30;3,50;100');
    await form.getByRole('button', { name: 'Agregar pagos pegados' }).click();
    await form.locator('textarea').fill('fecha inválida;1;0');
    await form.getByRole('button', { name: 'Agregar a la curva' }).click();
    await curve.getByRole('alert').filter({ hasText: 'Revisá el pago 1' }).waitFor();
    await form.locator('textarea').fill('2028-09-30;1;0');
    await form.getByRole('button', { name: 'Agregar a la curva' }).click();
    await configured.getByRole('button', { name: 'Editar DEMO30D' }).waitFor();
    await configured.getByRole('button', { name: 'Editar DEMO30D' }).click();
    check(await curve.getByLabel('Fecha del pago 2', { exact: true }).inputValue() === '2028-09-30',
      'Guardar valida y conserva los pagos que quedaron en el campo de pegado');
    await curve.getByRole('button', { name: 'Cancelar', exact: true }).click();
    check(await configured.getByRole('button', { name: 'Editar DEMO30D' }).isVisible(),
      'Guardar y cancelar vuelven al listado con el alta y sus flujos guardados');
    await page.waitForTimeout(5100);
    check(await page.evaluate(() => window.curveFixture.bonds) === beforeEditing,
      'El editor pausa el sondeo de bonos durante todo un intervalo, incluso tras guardar los cambios');
    await config.getByRole('button', { name: 'Volver a Curva y detalle' }).click();
    await curve.getByRole('button', { name: 'Letras y capitalizables', exact: true }).click();
    await curve.getByText(/Cobertura TEM · Actual 2\/8/).waitFor();
    check(await mode.inputValue() === 'session', 'Volver a Letras conserva el modo de comparación anterior');
    await curve.getByRole('button', { name: 'Bonos USD', exact: true }).click();
    const currency = curve.getByLabel('Cotización', { exact: true });
    check(await currency.inputValue() === 'EXT', 'Volver a Bonos USD conserva la moneda elegida');
    await currency.selectOption('USD');
    await bondTable.getByRole('button', { name: 'DEMO30D', exact: true }).click();
    check(await bondTable.getByRole('button', { name: 'AL30D', exact: true }).count() === 0 &&
      (await bondDetail.innerText()).includes('3,50'), 'Reabrir conserva el bono con sus flujos y la exclusión de AL30');
    await curve.getByLabel('Cotización', { exact: true }).selectOption('ARS');
    await mepStatus.filter({ hasText: /GD30\/GD30D · 1\.524,19/ }).waitFor();
    const gd30Row = bondTable.getByRole('row').filter({ has: page.getByRole('button', { name: 'GD30', exact: true }) });
    const bondChart = curve.getByRole('region', { name: 'Curva de rendimientos' });
    const gd30Point = bondChart.getByRole('button', { name: /^GD30 · Actual/ });
    const previousRow = await gd30Row.innerText();
    const previousPoint = await gd30Point.getAttribute('aria-label');
    const beforePartialRead = await page.evaluate(() => {
      const { bondSecurities } = window.curveFixture;
      window.mainStore.securityStore.securities = [];
      bondSecurities.find(security => security.id === 'GD30D-24h').md = { lst: 62 };
      return window.curveFixture.bonds;
    });
    await page.waitForFunction(before => window.curveFixture.bondResponses > before, beforePartialRead);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    check(await gd30Row.innerText() === previousRow && await gd30Point.getAttribute('aria-label') === previousPoint &&
      (await mepStatus.innerText()).includes('1.524,19') && await bondChart.getByText(/La curva aparecerá/).count() === 0,
      'Una lectura sin catálogo ni libros conserva precio, TIR, duración, MEP y gráfico');
    await page.evaluate(() => {
      const { bondSecurities } = window.curveFixture;
      bondSecurities.find(security => security.id === 'GD30D-24h').md = { lst: 63, lstdStr: '2026-12-01T15:02:05Z' };
      window.mainStore.securityStore.securities = bondSecurities;
    });
    await mepStatus.filter({ hasText: /GD30\/GD30D · 1\.500,00/ }).waitFor({ timeout: 9000 });
    check(await gd30Row.innerText() !== previousRow && await gd30Point.getAttribute('aria-label') !== previousPoint,
      'Una nueva operación válida actualiza la TIR en la fila y el gráfico');
    await page.evaluate(() => {
      const { bondSecurities } = window.curveFixture;
      const index = bondSecurities.findIndex(security => security.id === 'GD30D-24h');
      const id = 'GD30D-relisted-24h';
      bondSecurities[index] = { ...bondSecurities[index], id, md: {} };
      bondSecurities.find(security => security.id === 'GD30-24h').securityMepId = id;
    });
    await mepStatus.filter({ hasText: /Esperando precios de ambas patas/ }).waitFor({ timeout: 9000 });
    check((await gd30Row.innerText()).includes('94.500,00 ARS') && await gd30Point.count() === 0,
      'Un ID nuevo en la pata USD conserva el precio en pesos y espera el MEP de la especie nueva');
    await page.evaluate(() => {
      window.curveFixture.bondSecurities.find(security => security.id === 'GD30D-relisted-24h').md =
        { lst: 64, lstdStr: '2026-12-01T15:03:05Z' };
    });
    await mepStatus.filter({ hasText: /GD30\/GD30D · 1\.476,56/ }).waitFor({ timeout: 9000 });
    check(await gd30Point.isVisible(), 'El nuevo ID vuelve a formar el MEP y actualiza el gráfico al recibir su primer negocio');
    await page.evaluate(async () => {
      const { securities } = window.mainStore.securityStore;
      securities.push(...[['DIC26', '20261230'], ['ENE27', '20270129']].map(([code, maturityDateStr]) => ({
        id: 'rx_DDF_DLR_' + code, symbolStr: 'DLR/' + code, marketId: 'rx', currency: 'ARS', cfiCode: 'FXXXSX', refData: { maturityDateStr },
      })));
      securities.push({ id: 'rx_DDF_DLR_SPOT', marketId: 'rx', currency: 'ARS', md: { refp: 1600, refdStr: '2026-11-30' } });
      const futures = window.curveFixture.futures = { calls: [], requests: [], retired: [], onlyWithoutReference: false };
      window.addEventListener('message', event => {
        if (event.source !== window || event.origin !== location.origin) return;
        const message = event.data;
        if (message?.kind === 'request' && message.method === 'curveSessionPrices') futures.quoteReads = (futures.quoteReads ?? 0) + 1;
        if (message?.kind === 'request' && message.method === 'dollarFuturesHistory') futures.requests.push(message);
        const request = futures.requests.at(-1);
        if (!request || message?.channel !== request.channel || message.id !== request.id) return;
        if (message.kind === 'retire') futures.retired.push(message.id);
        if (message.kind === 'response' && futures.invalidResponse && Array.isArray(message.result?.contracts)) {
          futures.invalidResponse = false;
          event.stopImmediatePropagation();
          const contracts = message.result.contracts.map(contract => contract.ticker === 'DLR/DIC26'
            ? { ...contract, maturity: '2027-01-30' } : contract);
          window.postMessage({ ...message, result: { ...message.result, contracts } }, location.origin);
        }
      });
      await chrome.storage.local.set({ 'DollarFutures:A3500:2026-11-26': 1580 });
      const daily = window.mainStore.seriesStore.getDailySeries;
      window.mainStore.seriesStore.getDailySeries = (id, from, to) => {
        if (!id.startsWith('rx_DDF_DLR_')) return daily(id, from, to);
        futures.calls.push([id, from, to]);
        const reply = series => Promise.resolve(futures.pause).then(() => ({ series }));
        if (id === 'rx_DDF_DLR_SPOT') return reply([{ date: '2026-11-27', close: 1590, volume: 0 }]);
        if (futures.onlyWithoutReference) return reply([{ date: '2026-11-29', close: futures.unmatchedClose ?? 1632, volume: 10 }]);
        const closes = id.endsWith('DIC26') ? [1605, 1621, 1632, 1700] : [1640, 1650, 1670, 1720];
        return reply(['2026-11-26','2026-11-27','2026-11-30','2026-12-01']
          .map((date, i) => ({ date, close: closes[i], volume: 10 })));
      };
    });
    const futuresTab = curve.getByRole('button', { name: 'Futuros de dólar', exact: true });
    check(await page.evaluate(() => !window.curveFixture.futures.calls.length && !window.curveFixture.futures.quoteReads),
      'Futuros no consulta Matriz antes de abrir su vista');
    await futuresTab.click();
    const futures = curve.locator('.ct-futures-curve');
    const contracts = futures.getByRole('region', { name: 'Contratos de futuros' });
    const dec = contracts.getByRole('row').filter({hasText:'DLR/DIC26'});
    const dollarSource = futures.getByRole('combobox', {name:'Referencia de dólar',exact:true});
    await futures.getByText('1.608,47 ARS/USD · A 3500 · BCRA', {exact:true}).waitFor();
    await checkCompact(futures, futures.getByRole('region', { name: 'Curva de futuros de dólar' }),
      'TNA implícita (%)', 'Cierres diarios de Matriz', 'Actualizar cierres');
    check(await dollarSource.inputValue() === 'auto' && await dec.locator('sup[aria-label="Referencias distintas"]').count() === 1,
      'La referencia automática prefiere A 3500 y marca el Δ si el promedio incluye una referencia manual');
    await dollarSource.selectOption('matriz');
    await dec.getByText('24,33 %', {exact:true}).waitFor();
    const decemberLabel = futures.locator('.ct-curve-ticker-labels > span').filter({hasText:'DLR/DIC26'});
    const decemberRate = decemberLabel.locator('.ct-curve-ticker-rate');
    await decemberRate.waitFor();
    check(await decemberLabel.evaluate(label => {
      const rate = label.querySelector('.ct-curve-ticker-rate');
      return rate.textContent === '24,33 %' && rate.getBoundingClientRect().top > label.getBoundingClientRect().top;
    }), 'La TNA vigente de futuros aparece debajo del ticker al comparar');
    check(await futures.getByText('Rueda 30/11/2026', {exact:true}).isVisible() && await dec.getByText('2/2', {exact:true}).isVisible() &&
      await futures.locator('.ct-curve-point').count() === 4, 'Futuros muestra TNA ACT/365 y promedio de las ruedas emparejadas');
    check(await futures.getByText('1.600,00 ARS/USD · DLR/SPOT · Matriz', {exact:true}).isVisible(),
      'La fuente Matriz usa el DLR/SPOT fechado de esa rueda');
    await dollarSource.selectOption('bcra');
    await futures.getByText('1.608,47 ARS/USD · A 3500 · BCRA', {exact:true}).waitFor();
    const futuresMethod = futures.getByLabel('Metodología y fuente', { exact: true });
    await futuresMethod.click();
    check(await futures.getByRole('link', {name:'Serie A 3500 del BCRA'}).isVisible(),
      'A 3500 se puede elegir explícitamente para usar su serie histórica');
    await futuresMethod.click();
    await dollarSource.selectOption('matriz');
    await futures.getByRole('combobox', {name:'Comparar con',exact:true}).selectOption('session');
    await futures.getByLabel('Rueda histórica', {exact:true}).selectOption('2026-11-26');
    const metrics = await page.evaluate(() => window.curveFixture.futures);
    check(metrics.calls.length === 3 && metrics.calls.every(call => call[2] === Date.parse('2026-12-01') / 1000 - 1) &&
      await futures.getByRole('button', {name:/DLR\/DIC26 · 26\/11\/2026/}).count() === 1,
      'La comparación cambia de rueda sin refetch y excluye la vela diaria de hoy');
    await futures.getByRole('checkbox', {name:'Comparar',exact:true}).uncheck();
    check(await futures.locator('.ct-curve-point').count() === 2 &&
      !await contracts.getByRole('columnheader', {name:'TNA comparada'}).count(), 'Se puede quitar la comparación de curva y tabla');
    check(await decemberRate.textContent() === '24,33 %', 'La etiqueta conserva la TNA al ocultar la comparación');
    await page.setViewportSize({width:390,height:850});
    await page.waitForFunction(() => {
      const panel = document.querySelector('.ct-curve');
      return panel && panel.scrollWidth <= panel.clientWidth + 1;
    }, undefined, {timeout:3000});
    check(await curve.evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'Los controles y la curva de futuros caben a 390 px');
    await page.setViewportSize(viewport);
    await futures.getByRole('button', {name:'Cargar referencia',exact:true}).click();
    const refInput = futures.getByRole('textbox', {name:/Fecha y valor en ARS\/USD/});
    await refInput.fill('2026-11-30\t1580,00');
    await futures.getByRole('button', {name:'Guardar referencias',exact:true}).click();
    await dec.getByText('40,04 %', {exact:true}).waitFor();
    check(await page.evaluate(async () => (await chrome.storage.local.get('DollarFutures:A3500:2026-11-26'))['DollarFutures:A3500:2026-11-26']) === 1580 &&
      await futures.getByText('1.580,00 ARS/USD · Referencia manual', {exact:true}).isVisible(),
      'Cargar una referencia recalcula la TNA sin borrar referencias anteriores');
    await futures.getByRole('button', {name:'Cargar referencia',exact:true}).click();
    await futures.getByLabel('Referencia manual guardada').selectOption('2026-11-30');
    await futures.getByRole('button', {name:'Quitar referencia manual',exact:true}).click();
    await futures.getByText('1.600,00 ARS/USD · DLR/SPOT · Matriz', {exact:true}).waitFor();
    check(await futures.getByLabel('Referencia manual guardada').inputValue() === '2026-11-26',
      'Quitar una referencia manual recupera la fuente por defecto y conserva las demás fechas');
    await futures.getByRole('button', {name:'Cargar referencia',exact:true}).click();
    await page.evaluate(() => { window.curveFixture.futures.onlyWithoutReference = true; });
    await futures.getByRole('button', {name:'Actualizar cierres',exact:true}).click();
    await futures.getByText('Cargá una referencia para calcular la TNA de esta rueda.').waitFor();
    check(await dec.getByText('1.632,00', {exact:true}).isVisible() && !await futures.locator('.ct-curve-point').count(),
      'La falta de referencia conserva los precios sin simular una TNA');
    await page.evaluate(() => {
      window.mainStore.securityStore.securities.find(s => s.id === 'rx_DDF_DLR_SPOT').md = { refp: 1601, refdStr: '2026-11-29' };
    });
    await dollarSource.selectOption('auto');
    await futures.getByRole('button', {name:'Actualizar cierres',exact:true}).click();
    await futures.getByText('1.601,00 ARS/USD · DLR/SPOT · Matriz (provisoria)', {exact:true}).waitFor();
    await futures.getByRole('button', {name:'Cargar referencia',exact:true}).click();
    await futures.getByLabel('Tipo de carga').selectOption('bcra');
    await futures.getByRole('textbox', {name:'Respuesta JSON del BCRA',exact:true}).fill(
      JSON.stringify({status:200,results:[{idVariable:5,detalle:[{fecha:'2026-11-29',valor:1610}]}]}));
    await futures.getByRole('button', {name:'Guardar referencias',exact:true}).click();
    await futures.getByText('1.610,00 ARS/USD · A 3500 · BCRA', {exact:true}).waitFor();
    check(await futures.getByText(/provisoria/).count() === 0, 'Importar el A 3500 reemplaza el DLR/SPOT provisorio para la misma fecha');

    const refreshFutures = futures.getByRole('button', { name: 'Actualizar cierres', exact: true });
    const invalidHistory = futures.getByRole('alert').filter({ hasText: 'Matriz devolvió un histórico de futuros inválido.' });
    await page.evaluate(() => { window.curveFixture.futures.invalidResponse = true; });
    await refreshFutures.click();
    await invalidHistory.waitFor();
    check(await dec.getByText('1.632,00', {exact:true}).isVisible(), 'Un vencimiento incompatible con el ticker muestra el error y conserva el último cierre válido');
    await page.evaluate(() => { window.curveFixture.futures.unmatchedClose = 1642; });
    await refreshFutures.click();
    await dec.getByText('1.642,00', {exact:true}).waitFor();
    await invalidHistory.waitFor({ state: 'hidden' });
    await refreshFutures.and(page.locator(':enabled')).waitFor();
    check(!await futures.getByRole('alert').count(), 'Actualizar muestra un cierre nuevo después de una respuesta inválida');

    const callsBeforePause = await page.evaluate(() => {
      const futures = window.curveFixture.futures;
      futures.pause = new Promise(resolve => { futures.resume = resolve; });
      return futures.calls.length;
    });
    await refreshFutures.click();
    await page.waitForFunction(count => window.curveFixture.futures.calls.length > count, callsBeforePause);
    const pendingRequest = await page.evaluate(() => window.curveFixture.futures.requests.at(-1));
    try {
      await curve.getByRole('button', { name: 'Bonos USD', exact: true }).click();
      await page.waitForFunction(id => window.curveFixture.futures.retired.includes(id), pendingRequest.id);
    } finally {
      await page.evaluate(() => {
        const futures = window.curveFixture.futures;
        futures.resume();
        delete futures.pause;
      });
    }
    await futuresTab.click();
    await dec.getByText('1.642,00', {exact:true}).waitFor();
    check(pendingRequest.params.refresh === true && !await invalidHistory.count(),
      'Salir de Futuros cancela la recarga en curso y reabrir recupera los cierres');

    await page.evaluate(() => {
      const all = window.mainStore.securityStore.securities;
      window.curveTestNow = Date.parse('2026-12-03T17:00:00Z');
      all.find(s => s.id === 'rx_DDF_DLR_DIC26').md = { lst: 1670, lstdStr: '2026-12-03T16:58:00Z' };
      all.find(s => s.id === 'rx_DDF_DLR_SPOT').md = { lst: 1615, lstdStr: '2026-12-03T16:59:00Z' };
      all.find(s => s.id === 'rx_DDF_DLR_ENE27').md = { lst: 1700, lstdStr: '2026-11-30T17:00:00Z' };
    });
    await dec.getByText('Último · 13:58 ART', { exact:true }).waitFor({ timeout:9000 });
    await refreshFutures.and(page.locator(':enabled')).waitFor();
    const closeCalls = await page.evaluate(() => window.curveFixture.futures.calls.length);
    check(await dec.getByText('1.670,00', { exact:true }).isVisible() &&
      !await contracts.getByText('1.700,00', { exact:true }).count(),
      'Futuros toma el último de esta rueda con DLR/SPOT de hoy y descarta el último del día anterior');
    await futures.getByRole('button', { name:'Cargar referencia', exact:true }).click();
    check(await futures.getByRole('textbox', { name:/Fecha y valor en ARS\/USD/ }).inputValue() === '2026-12-03;',
      'La carga manual de una referencia provisoria usa la fecha del último operado');
    await futures.getByRole('button', { name:'Cargar referencia', exact:true }).click();
    await page.evaluate(() => { window.curveTestNow = Date.parse('2026-12-03T18:01:00Z'); });
    await dec.getByText('1.642,00', { exact:true }).waitFor({ timeout:9000 });
    check(!await dec.getByText('Último · 13:58 ART', { exact:true }).count(),
      'Al cerrar A3 vuelve al cierre previo aunque Matriz conserve el último de hoy');
    await page.evaluate(() => {
      const all = window.mainStore.securityStore.securities;
      all.find(s => s.id === 'rx_DDF_DLR_DIC26').securityState = { settlementPrice:1668, settlementDateTimeStr:'2026-12-03' };
      all.find(s => s.id === 'rx_DDF_DLR_SPOT').md = { refp:1616, refdStr:'2026-12-03' };
    });
    await dec.getByText('Cierre · 03/12/2026', { exact:true }).waitFor({ timeout:9000 });
    const updateMetrics = await page.evaluate(() => ({ history:window.curveFixture.futures.calls.length, prices:window.curveFixture.futures.quoteReads }));
    check(await dec.getByText('1.668,00', { exact:true }).isVisible() && updateMetrics.history === closeCalls && updateMetrics.prices > 0,
      `El ajuste con DLR/SPOT fechado reemplaza el último y no relee cierres diarios (${closeCalls} antes y ${updateMetrics.history} después)`);
    await page.evaluate(() => { window.curveTestNow = Date.parse('2026-12-01T17:00:00Z'); });

    await curve.getByRole('button', { name: 'Letras y capitalizables', exact: true }).click();
    await compare.check();
    await mode.selectOption('average');
    await start.fill('2026-11-12');
    await mode.selectOption('session');
    const historicalDay = curve.getByLabel('Rueda histórica', { exact: true });
    await historicalDay.fill('2026-11-18');
    await row('S29E7').click();
    await compare.uncheck();
    await bondsTab.click();
    await currency.selectOption('EXT');
    await companies.click();
    await bondTable.getByRole('button', { name: 'GD30C', exact: true }).click();
    const gd30c = bondTable.getByRole('checkbox', { name: 'Mostrar GD30C en el gráfico' });
    await gd30c.uncheck();
    const speciesHeader = bondTable.getByRole('columnheader', { name: 'Especie' });
    await speciesHeader.getByRole('button').click();
    await page.reload();
    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
    await curveTab.click();
    await gd30c.waitFor();
    check(await bondsTab.getAttribute('aria-pressed') === 'true' && await currency.inputValue() === 'EXT' &&
      await companies.getAttribute('aria-pressed') === 'false' && !await gd30c.isChecked() &&
      await speciesHeader.getAttribute('aria-sort') === 'ascending' &&
      await bondTable.getByRole('button', { name: 'GD30C', exact: true }).getAttribute('aria-pressed') === 'true',
      'Recargar abre Bonos USD con su moneda, filtros, bono oculto, orden y detalle');
    await curve.getByRole('button', { name: 'Letras y capitalizables', exact: true }).click();
    await row('S29E7').waitFor();
    check(!await compare.isChecked() && await mode.inputValue() === 'session' &&
      await row('S29E7').getAttribute('data-selected') === 'true',
      'Recargar conserva la comparación apagada y el detalle seleccionado de Letras');
    await compare.check();
    check(await historicalDay.inputValue() === '2026-11-18', 'Letras recupera la rueda histórica elegida');
    await mode.selectOption('average');
    check(await start.inputValue() === '2026-11-12', 'Letras recupera por separado el inicio del promedio');

    await bondsTab.click();
    await page.evaluate(() => {
      const local = chrome.storage.local;
      const read = local.get;
      const key = 'BondCurve:mep';
      window.setBondPreferencesFailure = async fail => {
        const saved = (await read(key))[key] ?? { ars: 'AL30', usd: 'AL30D' };
        local.get = fail ? async keys => {
          if (keys === null) throw Error('Lectura local simulada');
          return read(keys);
        } : read;
        await local.set({ [key]: saved });
      };
    });
    const bondOverview = curve.locator('.ct-bond-curve');
    const bondToolbar = bondOverview.getByRole('group', { name: 'Controles de Bonos USD', exact: true });
    const readError = bondOverview.getByRole('alert').filter({ hasText: 'No se pudo leer la configuración de bonos.' });
    const bondMethod = bondOverview.getByLabel('Metodología y fuente', { exact: true });
    await bondMethod.scrollIntoViewIfNeeded();
    await bondMethod.press('Enter');
    await page.evaluate(() => window.setBondPreferencesFailure(true));
    await readError.waitFor();
    await page.waitForFunction(() => {
      const button = document.querySelector('.ct-bond-curve .ct-curve-method-trigger');
      const trigger = button.getBoundingClientRect();
      const popup = button.nextElementSibling.getBoundingClientRect();
      const hit = document.elementFromPoint(trigger.left + trigger.width / 2, trigger.top + trigger.height / 2);
      const gap = Math.min(Math.abs(popup.top - trigger.bottom), Math.abs(trigger.top - popup.bottom));
      return button.contains(hit) && gap <= 8;
    });
    check(true, 'La metodología sigue junto al botón cuando aparece un aviso encima del gráfico');
    await bondMethod.press('Escape');
    await page.evaluate(() => window.setBondPreferencesFailure(false));
    await readError.waitFor({ state: 'hidden' });
    await page.setViewportSize({ width: 390, height: 410 });
    for (const [action, back] of [['Configurar instrumentos', 'Volver a Curva y detalle'], [/^Referencia MEP/, 'Volver']]) {
      const trigger = bondOverview.getByRole('button', { name: action });
      await trigger.click();
      const backButton = curve.getByRole('button', { name: back, exact: true });
      await backButton.waitFor();
      await page.evaluate(() => window.setBondPreferencesFailure(true));
      await curve.getByRole('alert').filter({ hasText: 'Guardado local de bonos no disponible.' }).waitFor();
      await backButton.press('Enter');
      await bondToolbar.and(page.locator(':focus')).waitFor();
      await readError.waitFor();
      const disabled = await trigger.isDisabled();
      const errorInView = await readError.evaluate(alert => {
        const bounds = alert.getBoundingClientRect();
        const scrollport = alert.closest('.ct-curve').getBoundingClientRect();
        return bounds.top >= scrollport.top - 1 && bounds.bottom <= scrollport.bottom + 1 && bounds.bottom <= innerHeight;
      });
      await page.evaluate(() => window.setBondPreferencesFailure(false));
      await readError.waitFor({ state: 'hidden' });
      check(disabled && errorInView && await trigger.isEnabled() && await bondToolbar.evaluate(toolbar => toolbar === document.activeElement),
        `Volver desde ${back} muestra el error y conserva el foco en los controles al recuperarse la configuración de bonos`);
    }
  } finally { page.off('request', observe); }
  return { checks };
}
