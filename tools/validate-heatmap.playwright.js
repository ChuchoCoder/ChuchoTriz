// Run with the packaged Free extension on its synthetic loopback fixture.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture\?scenario=regression$/.test(page.url())) throw Error('Se requiere el fixture local.');
  const checks = [];
  const check = (condition, message) => { if (!condition) throw Error(message); checks.push(message); };
  const resources = [];
  const track = request => { if (/heatmap-reader|\/Heatmap-/.test(request.url())) resources.push(request.url()); };
  page.on('request', track);
  try {
    await page.locator('#MiniOrderForm .ButtonPreset').first().waitFor();
    await page.addScriptTag({ url: new URL('/heatmap-fixture.js', page.url()).href });
    await page.evaluate(() => {
      window.heatmapRequests = 0;
      window.heatmapRefreshes = [];
      window.addEventListener('message', e => {
        if (e.data?.kind === 'request' && e.data.method === 'heatmap') {
          window.heatmapRequests++;
          if (e.data.params.refresh) window.heatmapRefreshes.push(e.data.params.path);
        }
      });
    });
    const panel = page.locator('#ct-free-settings-panel');
    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
    check(resources.length === 0, 'Arranque sin recursos del mapa');
    // Hold the synthetic feed until the loading indicator has been observed.
    await page.evaluate(() => { window.mainStore.webSocketConnectionStatus = false; });
    await panel.getByRole('button', { name: 'Mapa de la rueda', exact: true }).click();
    const map = panel.locator('.ct-heat'), type = map.getByLabel('Tipo de instrumento'), venue = map.getByLabel('Moneda / plaza');
    await map.getByRole('status').filter({ hasText: 'calculando' }).waitFor();
    await page.evaluate(() => { window.mainStore.webSocketConnectionStatus = true; });
    const detail = map.locator('aside'), table = detail.locator('table');
    await map.locator('canvas').waitFor();
    const canvas = map.locator('canvas');
    const show = map.getByRole('button', { name: 'Mostrar detalle' });
    const fold = map.getByRole('button', { name: 'Plegar detalle' });
    const fullWidth = () => canvas.evaluate(el => Math.abs(el.getBoundingClientRect().width - el.closest('.ct-heat-grid').clientWidth) < 2);
    check(await show.getAttribute('aria-expanded') === 'false' && await detail.isHidden() && await fullWidth(),
      'El mosaico abre con el detalle plegado y ocupa todo el ancho');
    const box = await canvas.boundingBox();
    const position = { x: Math.floor(box.width * .8), y: 10 };
    await canvas.hover({ position });
    const ticker = (await canvas.getAttribute('title')).split(' · ')[0];
    await canvas.click({ position });
    await detail.getByRole('heading', { name: ticker, exact: true }).waitFor();
    check(ticker !== 'GGAL' && await fold.getAttribute('aria-expanded') === 'true' && !(await fullWidth()),
      'Un clic abre el detalle del bloque elegido antes de redimensionar el mosaico');
    await fold.click();
    await show.focus(); await show.press('Enter');
    check(await detail.getByRole('heading', { name: ticker, exact: true }).isVisible(), 'Mostrar detalle por teclado conserva la especie');
    await canvas.click({ position: { x: 6, y: 6 } });
    await detail.getByRole('heading', { name: 'GGAL', exact: true }).waitFor();
    check(await fold.isVisible(), 'Elegir otra especie cambia el detalle sin plegarlo');
    await canvas.click({ position: { x: 6, y: 6 } });
    check(await detail.isHidden() && await fullWidth(), 'Otro clic en GGAL pliega el detalle y recupera el ancho');
    await canvas.click({ position: { x: 6, y: 6 } });
    await detail.getByRole('heading', { name: 'GGAL', exact: true }).waitFor();
    const layout = () => map.evaluate(el => {
      const plot = el.querySelector('canvas, .ct-heat-empty').getBoundingClientRect();
      const legend = el.querySelector('.ct-heat-legend').getBoundingClientRect();
      const panel = el.getBoundingClientRect();
      return { plotHeight: plot.height, footerVisible: legend.top >= plot.bottom - 1 && legend.bottom <= innerHeight + 1 &&
        Math.abs(panel.bottom - legend.bottom - parseFloat(getComputedStyle(el).paddingBottom)) <= 2 &&
        el.scrollHeight <= el.clientHeight + 1 && el.scrollTop === 0 };
    });
    const tall = await layout();
    await page.setViewportSize({ width: 1440, height: 680 });
    await page.waitForFunction(old => document.querySelector('.ct-heat canvas').getBoundingClientRect().height < old - 200, tall.plotHeight);
    const short = await layout();
    check(tall.footerVisible && short.footerVisible && short.plotHeight > 100, 'El mosaico se adapta al alto y deja la escala visible en ambas ventanas');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.waitForFunction(old => Math.abs(document.querySelector('.ct-heat canvas').getBoundingClientRect().height - old) < 2, tall.plotHeight);
    const controls = map.locator('.ct-heat-controls');
    const oneRow = await controls.evaluate(el => {
      const boxes = Array.from(el.children, node => node.getBoundingClientRect());
      return Math.max(...boxes.map(b => b.top)) < Math.min(...boxes.map(b => b.bottom));
    });
    check(oneRow && !await map.locator('h2').count() && await controls.locator('select').count() === 2 &&
      await controls.locator('strong').isVisible() && await controls.getByRole('button', { name: 'Actualizar' }).isVisible(),
      'Filtros, monto, cobertura, lectura y actualización en una sola fila en escritorio');
    const scale = map.locator('.ct-heat-scale');
    const bands = scale.locator('span');
    const marks = (await bands.allTextContents()).map(s => s.replace(/\s/g, ''));
    check(marks.join(' ') === '-5,5% -3,5% -1,5% 0% 1,5% 3,5% 5,5%' && await map.locator('.ct-heat-missing').isVisible(),
      'Siete marcas de variación con cero central y trama separada para Sin dato');
    await canvas.hover({ position: { x: 6, y: 6 } });
    const sampledColor = await canvas.evaluate(el => {
      const box = el.getBoundingClientRect();
      const data = el.getContext('2d').getImageData(Math.floor(6 * el.width / box.width), Math.floor(6 * el.height / box.height), 1, 1).data;
      return 'rgb(' + Array.from(data.slice(0, 3)).join(', ') + ')';
    });
    check((await canvas.getAttribute('title'))?.startsWith('GGAL') && sampledColor === await bands.nth(5).locator('i').evaluate(el => getComputedStyle(el).backgroundColor),
      'El bloque de GGAL al +2,50 % usa el mismo verde que su tramo');
    await canvas.hover({ position: { x: 35, y: 35 } });
    check(await canvas.evaluate(el => el.matches(':hover') && !!el.title && getComputedStyle(el).cursor === 'pointer'),
      'Manito nativa sobre una especie del mosaico');
    check((await detail.textContent()).includes('ARS 6.000.000') && (await table.textContent()).includes('2.000.000'), 'CI + 24 h sin contar dos veces una identidad');
    check((await detail.textContent()).includes('+2,50 % · 24 h'), 'Color de 24 h');
    await page.evaluate(() => { const s = window.mainStore.securityStore.securities[0]; s.md.seq = 11; s.md.voe = 5000000; });
    const refresh = map.getByRole('button', { name: 'Actualizar', exact: true });
    await refresh.click(); await detail.getByText(/Monto informado · ARS 7.000.000/).waitFor();
    await page.evaluate(() => { const s = window.mainStore.securityStore.securities[0]; s.md.seq = 9; s.md.voe = 123; });
    await refresh.click(); await map.locator('canvas').waitFor();
    await map.getByLabel('Especie', { exact: true }).selectOption('ESXXXX/GGAL');
    check((await detail.textContent()).includes('Monto parcial · ARS 2.000.000'), 'Actualizar conserva la secuencia de cada plazo');
    await page.evaluate(() => { const s = window.mainStore.securityStore.securities[0]; s.md.seq = 12; s.md.voe = 4000000; });
    await refresh.click(); await detail.getByText(/Monto informado · ARS 6.000.000/).waitFor();
    await map.getByLabel('Especie', { exact: true }).selectOption('ESXXXX/BMA');
    check((await detail.textContent()).includes('Monto parcial') && (await detail.textContent()).includes('+3,00 % · CI'), 'Descarta rueda anterior y conserva CI');
    await map.getByText('Fuera del mapa (3)').click();
    await map.getByRole('button', { name: 'SUPV · Monto sin dato' }).click();
    check(await detail.getByRole('heading', { name: 'SUPV' }).isVisible(), 'Detalle accesible para especies sin área');
    for (const [id, status] of [['TRAN', 'Sin operaciones'], ['SUPV', 'Monto sin dato'], ['AMB','Identidad ambigua']]) {
      await map.getByLabel('Especie', { exact: true }).selectOption('ESXXXX/' + id);
      check((await detail.textContent()).includes(status), status);
    }
    await type.selectOption('/byma/general'); await detail.getByRole('heading', { name: 'MORI' }).waitFor();
    const species = map.getByLabel('Especie', { exact: true });
    check(await species.locator('option').count() === 2 && !(await species.textContent()).includes('MERV'), 'Acciones sin el ETF ni el índice de referencia');
    await type.selectOption('/byma/etf'); await detail.getByRole('heading', { name: 'MERV' }).waitFor();
    check((await detail.textContent()).includes('ARS 5.000.000') && await species.locator('option').count() === 3, 'MERV aporta su monto al panel ETF');
    check(await detail.getByText(/último dato recibido de la rueda/i).isVisible(), 'El ETF MERV avisa cuando su actualización depende del dato recibido por Matriz');
    await page.evaluate(() => {
      const merv = window.mainStore.securityStore.securities.find(s => s.symbolStr === 'MERV');
      merv.md.seq++; merv.md.voe = undefined;
    });
    await refresh.click();
    await species.selectOption('ESXXXX/MERV');
    await detail.getByText(/Matriz aún no entregó un monto confirmado/).waitFor();
    check(await detail.getByText('Monto sin dato · Sin dato').isVisible(), 'MERV sin monto en ETF explica la ausencia del dato');
    const capture = await page.evaluateHandle(() => {
      const proto = CanvasRenderingContext2D.prototype;
      const { clearRect, fillText, strokeText } = proto;
      const frame = { labels: new Map(), strokes: 0 };
      proto.clearRect = function (...args) {
        if (this.canvas.closest('.ct-heat')) {
          frame.labels.clear();
          frame.strokes = 0;
        }
        return clearRect.apply(this, args);
      };
      proto.fillText = function (label, ...args) {
        if (this.canvas.closest('.ct-heat')) frame.labels.set(label, this.fillStyle);
        return fillText.call(this, label, ...args);
      };
      proto.strokeText = function (...args) {
        if (this.canvas.closest('.ct-heat')) frame.strokes++;
        return strokeText.apply(this, args);
      };
      return { frame, restore: () => { Object.assign(proto, { clearRect, fillText, strokeText }); } };
    });
    try {
      await type.selectOption('/byma/cedears');
      await map.getByText('12 de 12 especies con área').waitFor();
      await page.waitForFunction(({ frame }) => frame.labels.has('Sin dato') && frame.labels.has('+9,02 %'), capture);
      const whiteLabels = await capture.evaluate(({ frame: { labels, strokes } }) => labels.size === 24 && strokes === 0 &&
        [...labels.values()].every(ink => ink === '#ffffff'));
      check(whiteLabels, 'Los 12 símbolos y sus variaciones o Sin dato se dibujan en blanco sin contorno');
      const contrasts = await map.locator('.ct-heat-scale i, .ct-heat-missing i').evaluateAll(swatches =>
        swatches.map(swatch => {
          const channels = getComputedStyle(swatch).backgroundColor.match(/\d+/g).slice(0, 3).map(value => Number(value) / 255);
          const luminance = channels.reduce((sum, value, i) => sum + [.2126, .7152, .0722][i] *
            (value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4), 0);
          return 1.05 / (luminance + .05);
        }));
      check(contrasts.length === 8 && Math.min(...contrasts) >= 4.5,
        `El contraste con blanco alcanza 4,5:1 en todos los fondos (mínimo ${Math.min(...contrasts).toFixed(2)}:1)`);
    } finally {
      await capture.evaluate(({ restore }) => restore());
      await capture.dispose();
    }
    await type.selectOption('/byma/bonos');
    const collecting = controls.getByRole('status').filter({ hasText: 'Cargando cotizaciones' });
    await collecting.waitFor();
    check(await detail.getByRole('heading', { name: 'AL30', exact: true }).isVisible() && await map.getByText('1 de 2 especies con área').isVisible(),
      'AL30 aparece con el indicador de carga mientras faltan otras especies');
    await controls.getByText('Datos parciales', { exact: true }).waitFor({ timeout: 7500 });
    check(await map.getByText('1 de 2 especies con área').isVisible(), 'Al terminar los reintentos rápidos el mapa sigue indicando que faltan datos');
    await page.evaluate(() => {
      const gd30 = window.mainStore.securityStore.securities.find(s => s.symbolStr === 'GD30');
      gd30.md.seq++; gd30.md.voe = 450000;
    });
    await map.getByText('2 de 2 especies con área').waitFor({ timeout: 15000 });
    check(await controls.getByRole('status').isHidden(), 'El indicador desaparece cuando llega el monto del segundo bono en el sondeo normal');
    const green = await bands.nth(3).locator('i').evaluate(el => getComputedStyle(el).backgroundColor);
    const zeroTile = await canvas.evaluate(el => {
      const ctx = el.getContext('2d');
      return 'rgb(' + Array.from(ctx.getImageData(el.width - 6, el.height - 6, 1, 1).data.slice(0, 3)).join(', ') + ')';
    });
    check(green === 'rgb(38, 59, 49)' && zeroTile === green, 'El bono con variación cero usa el verde suave de la escala');
    await venue.locator('option[value="MEP"]').waitFor({ state: 'attached' });
    await page.evaluate(() => {
      window.heatmapRefreshes.length = 0;
      const al30 = window.mainStore.securityStore.securities.find(s => s.symbolStr === 'AL30');
      al30.md.seq = 2;
    });
    await refresh.focus();
    await refresh.press('Enter');
    await detail.getByRole('heading', { name: 'AL30', exact: true }).waitFor();
    check(await refresh.evaluate(el => el === document.activeElement), 'Actualizar conserva el foco de teclado');
    await page.evaluate(() => { window.mainStore.webSocketConnectionStatus = false; });
    await venue.focus();
    await venue.selectOption('MEP');
    await map.getByRole('alert').filter({ hasText: 'desconectada' }).waitFor();
    check(await venue.inputValue() === 'MEP' && await venue.evaluate(el => document.activeElement === el && !el.disabled && el.options.length >= 3),
      'La plaza conserva las opciones y el foco cuando su lectura falla');
    await page.evaluate(() => { window.mainStore.webSocketConnectionStatus = true; });
    await venue.selectOption('EXT'); await detail.getByRole('heading', { name: 'AL30C' }).waitFor();
    check((await detail.textContent()).includes('USD 450'), 'Plaza cable separada y filtro recuperable después del error');
    await venue.selectOption('MEP'); await detail.getByRole('heading', { name: 'AL30D' }).waitFor();
    check((await detail.textContent()).includes('USD 2.450'), 'Plaza MEP separada');
    await venue.selectOption('ARS'); await detail.getByRole('heading', { name: 'AL30', exact: true }).waitFor();
    await type.selectOption('/byma/lider'); await detail.getByRole('heading', { name: 'GGAL' }).waitFor();
    await page.evaluate(() => {
      const al30 = window.mainStore.securityStore.securities.find(s => s.symbolStr === 'AL30');
      al30.md.seq = 1; al30.md.voe = 999999;
    });
    await type.selectOption('/byma/bonos');
    await detail.getByRole('heading', { name: 'GD30' }).waitFor();
    await species.selectOption('DBXXXX/AL30');
    check((await detail.textContent()).includes('Monto sin dato · Sin dato'), 'Volver a Bonos conserva la secuencia máxima de AL30');
    check((await page.evaluate(() => window.heatmapRefreshes)).join() === '/byma/bonos', 'Actualizar fuerza el índice una vez al cambiar plaza o categoría');
    await type.selectOption('/byma/ons'); await type.selectOption('/byma/lider');
    await detail.getByRole('heading', { name: 'GGAL' }).waitFor();
    check(!(await detail.textContent()).includes('ON0'), 'Descarta panel anterior');
    await type.selectOption('/byma/ons'); await map.getByText(/2500 de 2500/).waitFor();
    check(await map.locator('canvas').count() === 1 && await detail.locator('select option').count() <= 101, '2500 especies con un lienzo y selección acotada');
    await page.evaluate(() => { window.mainStore.webSocketConnectionStatus = false; });
    await type.selectOption('/byma/lider'); await type.selectOption('/byma/ons');
    check(await canvas.isHidden() && await map.getByRole('status').filter({ hasText: 'calculando' }).isVisible(),
      'Volver rápido a la misma categoría espera una lectura nueva');
    await page.evaluate(() => { window.mainStore.webSocketConnectionStatus = true; });
    await page.evaluate(() => {
      for (const s of window.mainStore.securityStore.securities.filter(s => s.cfiCode === 'DYXTXR')) s.md.seq = 0;
    });
    await type.selectOption('/byma/letras');
    await map.getByText(/Esperando datos del panel de Matriz/).waitFor();
    check(true, 'Distingue la espera del feed de una rueda sin monto');
    await page.evaluate(() => { window.mainStore.webSocketConnectionStatus = false; });
    await refresh.click(); await map.getByRole('alert').filter({ hasText: 'desconectada' }).waitFor();
    await page.evaluate(() => { window.mainStore.webSocketConnectionStatus = true; });
    check(true, 'Indica desconexión y permite recuperar otro panel');
    await type.selectOption('/fci'); await map.getByText('El catálogo de Matriz no ofrece especies para este panel.').waitFor();
    check((await layout()).footerVisible, 'La escala conserva su lugar cuando no hay especies');
    await type.selectOption('/byma/lider'); await map.locator('canvas').waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForFunction(() => {
      const panel = document.querySelector('.ct-heat');
      const bounds = panel?.getBoundingClientRect();
      return bounds?.right <= innerWidth + 1 && panel.scrollWidth <= panel.clientWidth + 1;
    }, undefined, { timeout: 3000 });
    check(true, 'Sin desborde horizontal a 390 px');
    check(await controls.evaluate(el => {
      const box = el.getBoundingClientRect();
      return Array.from(el.children).every(node => {
        const r = node.getBoundingClientRect();
        return r.width > 0 && r.left >= box.left - 1 && r.right <= box.right + 1;
      });
    }), 'La cabecera se ajusta sin recortar los controles a 390 px');
    const strip = await bands.locator('i').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().toJSON()));
    check(strip.every(b => b.top === strip[0].top && b.width > 25 && Math.abs(b.width - strip[0].width) < 1), 'Barra completa en una fila a 390 px');
    const scrolled = await detail.evaluate(el => { el.scrollTop = el.scrollHeight; return el.scrollTop > 0; });
    check(scrolled && (await layout()).footerVisible, 'En móvil el detalle se desplaza sin sacar la escala de la ventana');
    const mobileOpen = await layout();
    await fold.click();
    check(await detail.isHidden() && (await layout()).plotHeight > mobileOpen.plotHeight && (await layout()).footerVisible,
      'Plegar el detalle en móvil recupera su alto y conserva la escala');
    await canvas.click({ position: { x: 6, y: 6 } });
    await detail.getByRole('heading', { name: 'GGAL', exact: true }).waitFor();
    await page.setViewportSize({ width: 1360, height: 860 });
    await panel.getByRole('button', { name: 'Volver a Matriz', exact: true }).click();
    await map.waitFor({ state: 'hidden' });
    const count = await page.evaluate(async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return window.heatmapRequests;
    });
    await page.waitForTimeout(10200);
    check(count === await page.evaluate(() => window.heatmapRequests), 'Sin lecturas posteriores al cierre');

    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
    await panel.getByRole('button', { name: 'General', exact: true }).click();
    await panel.getByRole('checkbox', { name: 'Mostrar herramientas en la barra izquierda' }).check();
    const rail = page.locator('.DirectAccessBar');
    const mapShortcut = rail.getByRole('link', { name: 'Mapa de la rueda', exact: true });
    await mapShortcut.click();
    await canvas.waitFor();
    check(await mapShortcut.getAttribute('aria-current') === 'page' &&
      await rail.getByRole('link', { name: 'P/L de hoy', exact: true }).isVisible(),
      'El acceso de la barra abre el mapa junto al acceso de P/L de hoy');

    async function delayNativeNavigation(path) {
      await page.locator(`.HeaderDMA a[href="${path}"]`).first().evaluate(link => {
        link.onclick = event => {
          event.preventDefault();
          window.finishHeatmapNavigation = () => history.pushState(history.state, '', link.pathname);
        };
      });
      await type.selectOption(path);
    }
    async function completeNativeNavigation(path) {
      await page.evaluate(() => window.finishHeatmapNavigation());
      await page.waitForURL(url => url.pathname === path && !url.search);
    }
    await delayNativeNavigation('/byma/bonos');
    await panel.getByRole('button', { name: 'Volver a Matriz', exact: true }).click();
    await completeNativeNavigation('/byma/bonos');
    check(await map.isHidden(), 'La navegación tardía de Matriz no reabre el mapa cerrado');

    await mapShortcut.click();
    await type.waitFor();
    await delayNativeNavigation('/byma/lider');
    await rail.getByRole('link', { name: 'P/L de hoy', exact: true }).click();
    await panel.locator('.ct-pnl').waitFor();
    await completeNativeNavigation('/byma/lider');
    check(await map.isHidden(), 'La navegación tardía de Matriz no vuelve al mapa después de cambiar a P/L de hoy');
    return { checks };
  } finally { page.off('request', track); }
}
