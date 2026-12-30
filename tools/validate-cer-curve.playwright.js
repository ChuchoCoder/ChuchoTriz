// Runs against the packaged content bundle with a simulated market and BCRA response.
async (page, _group, peer) => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture\?scenario=regression$/.test(page.url())) throw Error('Select the local regression fixture.');
  const checks = [];
  const check = (condition, label) => { if (!condition) throw Error(label); checks.push(label); };
  const origin = new URL(page.url()).origin;
  function installClock(expected) {
    if (location.origin !== expected || location.pathname !== '/fixture') return;
    const fixed = Date.parse(sessionStorage.getItem('cer-fixture-time') ?? '2026-12-21T17:00:00Z');
    window.Date = new Proxy(Date, {
      construct: (date, args, target) => Reflect.construct(date, args.length ? args : [fixed], target),
      get: (date, key, receiver) => key === 'now' ? () => fixed : Reflect.get(date, key, receiver),
    });
  }
  await page.addInitScript(installClock, origin);
  await page.reload();
  await page.locator('#MiniOrderForm .ButtonPreset').first().waitFor();
  await page.evaluate(() => {
    const state = window.cerFixture = { dates: [], reply: null, batches: [], closes: [], partial: true };
    chrome.runtime.sendMessage = message => new Promise(resolve => {
      if (message.type === 'cer:history') {
        state.batches.push(message.dates);
        const values = { '2026-11-20': 873.85699375966, '2026-12-03': 882.13642360883 };
        const dates = message.dates.filter(date => date in values && !(state.partial && date === '2026-11-20'));
        return resolve({ rates: Object.fromEntries(dates.map(date => [date, values[date]])),
          issue: dates.length < message.dates.length ? 'missing' : undefined });
      }
      if (message.type !== 'cer:sync') return resolve('unavailable');
      state.dates.push(message.date);
      state.reply = resolve;
    });
    window.mainStore.securityStore.securities = [
      ['X29E7', 106.5], ['TZXA7', 132.7], ['TZXS7', 115.6], ['TZXD7', 296.45], ['TZXM8', 106.4],
      ['TZXS8', 100.3], ['TZXD8', 91], ['TZXM9', 97.15], ['TX31', 1454],
      ['DICP', 49775], ['DIP0', 49500], ['PARP', 32200], ['PAP0', 32015], ['CUAP', 40200],
      ['TZXM7', 248], ['TZXY7', 137], ['TZX27', 426.95], ['TZXO7', 104], ['TZX28', 375], ['TX28', 1430],
    ].map(([ticker, last]) => ({
      id: ticker + '-24h', marketId: 'bm', currency: 'ARS', cfiCode: 'DBXXXX', settlementType: '2', symbolStr: ticker,
      refData: { factor: .01 }, md: { lst: last, lstdStr: '2026-12-21T15:01:05Z' },
    }));
    state.lateSecurity = window.mainStore.securityStore.securities.pop();
    window.mainStore.seriesStore = { getDailySeries: async (id, from, to) => {
      const last = window.mainStore.securityStore.securities.find(s => s.id === id)?.md.lst;
      state.closes.push([id, from, to]);
      return { series: [
        { date: '2026-12-07', close: last - 1.25, volume: id === 'TX28-24h' ? 0 : 10 },
        { date: '2026-12-08', close: 1, volume: 50 },
        { date: '2026-12-18', close: last, volume: 10 },
      ] };
    } };
  });
  await page.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
  await page.getByRole('button', { name: 'Curva y tabla', exact: true }).click();
  const section = page.locator('.ct-curve');
  check(await page.evaluate(() => !window.cerFixture.dates.length && !window.cerFixture.batches.length && !window.cerFixture.closes.length),
    'Letras no consulta el CER ni los cierres CER');
  const letters = section.locator('.ct-curve-letters');
  check(await letters.getByLabel('Liquidación 24 h según Matriz').count() === 0,
    'Letras usa el calendario sin pedir una fecha en una rueda cubierta');
  const lettersMethod = letters.getByLabel('Metodología y fuente', { exact: true });
  await lettersMethod.press('Enter');
  await letters.locator('.ct-curve-method:popover-open').waitFor();
  await section.getByRole('button', { name: 'Bonos CER', exact: true }).press('Enter');
  await page.locator('.ct-curve[data-family="cer"]').waitFor();
  check(!await letters.locator('.ct-curve-method:popover-open').count(), 'Cambiar de Letras a CER con teclado cierra la metodología anterior');
  const coverage = section.getByLabel('Cobertura TIR real');
  await section.getByText('Consultando CER del BCRA…').waitFor();
  check(await coverage.innerText() === '0/20 con TIR', 'El estado de carga conserva los instrumentos');
  check(await section.getByRole('button', { name: 'Configurar acceso al BCRA' }).count() === 0,
    'Bonos CER consulta el índice al abrir sin pedir activación');
  await page.waitForFunction(() => window.cerFixture.reply !== null);
  await page.evaluate(() => window.cerFixture.reply('missing'));
  await section.getByText('El BCRA no devolvió el CER de la fecha requerida.').waitFor();
  check(await section.getByRole('button', { name: /· Actual ·/ }).count() === 0, 'Un índice actual faltante omite solo los puntos actuales');
  const retry = section.locator('.ct-curve-toolbar').getByRole('button', { name: 'Reintentar CER' });
  await retry.click();
  await page.waitForFunction(() => window.cerFixture.dates.length === 2);
  await page.evaluate(() => window.cerFixture.reply(882.77654256423));
  await section.getByText('19/20 con TIR', { exact: true }).waitFor();
  await page.waitForFunction(() => window.cerFixture.batches.length > 0);
  check(await page.evaluate(() => window.cerFixture.closes.every(([id]) => id !== window.cerFixture.lateSecurity.id)),
    'La primera comparación consulta los cierres de las especies disponibles');
  await page.evaluate(() => window.mainStore.securityStore.securities.push(window.cerFixture.lateSecurity));
  await section.getByText('20/20 con TIR', { exact: true }).waitFor();
  await page.waitForFunction(() => window.cerFixture.closes.some(([id]) => id === window.cerFixture.lateSecurity.id));
  check(true, 'Al completarse el catálogo en la misma conexión se solicitan los cierres nuevos sin intervención');
  check(JSON.stringify(await page.evaluate(() => window.cerFixture.dates)) === '["2026-12-04","2026-12-04"]',
    'El BCRA recibe la fecha con rezago bancario una vez por intento');
  check(await section.getByRole('group', { name: 'TIR real anual por duración modificada en años' }).isVisible() &&
    await section.getByRole('button', { name: /· Actual ·/ }).count() === 20, 'La curva rotula los ejes y muestra las veinte especies');
  const chart = section.getByRole('region', { name: 'Curva CER', exact: true });
  const method = chart.getByLabel('Metodología y fuente', { exact: true });
  const convention = chart.getByText('30/360 · BYMA 24 h · Último operado');
  check(!await section.locator('.ct-curve-heading:visible').count() &&
    await chart.getByRole('heading', { name: 'TIR real anual (%)', exact: true }).isVisible() &&
    !await convention.isVisible(), 'La curva CER muestra la métrica sin repetir el nombre de la pestaña');
  const chartHeight = await chart.evaluate(element => element.getBoundingClientRect().height);
  await method.press('Enter');
  check(await convention.isVisible() && await chart.evaluate(element => element.getBoundingClientRect().height) === chartHeight &&
    await method.evaluate(button => {
      const anchor = button.getBoundingClientRect();
      const popup = button.nextElementSibling.getBoundingClientRect();
      const gap = Math.min(Math.abs(popup.top - anchor.bottom), Math.abs(anchor.top - popup.bottom));
      return Math.abs(popup.right - anchor.right) <= 1 && gap <= 8;
    }), 'El teclado abre la metodología CER junto al botón sin sumar altura al gráfico');
  const nativeHeader = page.locator('.HeaderDMA');
  const nativeHeight = await nativeHeader.evaluate(element => element.style.height);
  const originalTriggerTop = await method.evaluate(button => button.getBoundingClientRect().top);
  try {
    await nativeHeader.evaluate(element => { element.style.height = `${element.offsetHeight + 32}px`; });
    await page.waitForFunction(start => {
      const button = document.querySelector('.ct-curve[data-family="cer"] .ct-curve-method-trigger');
      const popup = document.querySelector('.ct-curve[data-family="cer"] .ct-curve-method-popover:popover-open');
      if (!button || !popup) return false;
      const trigger = button.getBoundingClientRect();
      const notes = popup.getBoundingClientRect();
      const gap = Math.min(Math.abs(notes.top - trigger.bottom), Math.abs(trigger.top - notes.bottom));
      return Math.abs(trigger.top - start) >= 28 && gap <= 8;
    }, originalTriggerTop);
    check(true, 'La metodología sigue junto al botón al desplazarse el panel por la altura del encabezado de Matriz');
  } finally {
    await nativeHeader.evaluate((element, height) => { element.style.height = height; }, nativeHeight);
    await page.waitForFunction(start => {
      const button = document.querySelector('.ct-curve[data-family="cer"] .ct-curve-method-trigger');
      return button && Math.abs(button.getBoundingClientRect().top - start) <= 1;
    }, originalTriggerTop);
  }
  await method.press('Escape');
  check(!await convention.isVisible() && await chart.isVisible() && await method.evaluate(button => button === document.activeElement),
    'Escape cierra la metodología CER y conserva el foco dentro de la curva');
  const viewport = page.viewportSize();
  try {
    for (const width of [320, 510]) {
      await page.setViewportSize({ width, height: 480 });
      await page.waitForFunction(expected => {
        const heading = document.querySelector('.ct-curve[data-family="cer"] .ct-curve-card-heading');
        return innerWidth === expected && heading && heading.clientWidth > 0 && heading.clientWidth <= innerWidth;
      }, width);
      await method.scrollIntoViewIfNeeded();
      await method.press('Enter');
      const bounds = await convention.evaluate(popup => {
        const box = popup.getBoundingClientRect();
        return { left: box.left, right: box.right, top: box.top, bottom: box.bottom,
          width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
      });
      check(await convention.isVisible() && bounds.left >= 0 && bounds.right <= bounds.width &&
        bounds.top >= 0 && bounds.bottom <= bounds.height, `La metodología CER queda visible a ${width} px`);
      await method.press('Escape');
    }
    await page.setViewportSize({ width: 390, height: 650 });
    await page.waitForFunction(() => {
      const curve = document.querySelector('.ct-curve[data-family="cer"]');
      return innerWidth === 390 && curve && curve.clientWidth <= innerWidth && curve.scrollWidth <= curve.clientWidth + 1;
    });
    check(true, 'A 390 px los filtros CER se ajustan al ancho y la tabla mantiene su desplazamiento interno');
  } finally {
    await page.setViewportSize(viewport);
  }
  const expectedFits = ['coupon', 'exchange', 'zero'];
  const fitGroups = async when => section.locator(`.ct-curve-fit.ct-curve-${when}`).evaluateAll(lines => lines.map(line => line.dataset.bondSeries).sort());
  check(JSON.stringify(await fitGroups('actual')) === JSON.stringify(expectedFits),
    'El ajuste se calcula por familia y LECER aparece como punto sin línea');
  await section.getByRole('button', { name: /^TX28 · Actual/ }).press('Enter');
  const detail = section.getByRole('region', { name: 'Detalle del bono CER' });
  check((await detail.innerText()).includes('10/05/2027') && await detail.locator('tbody tr').count() === 4,
    'Seleccionar el amortizante actualiza el detalle y muestra los pagos pendientes');
  const compare = section.getByRole('checkbox', { name: 'Comparar' });
  const controls = section.locator('.ct-bond-curve .ct-curve-controls');
  const mode = controls.getByLabel('Comparar con');
  const tzx27 = section.locator('tr[data-ticker=TZX27]');
  await section.getByText('Faltan datos CER para algunas ruedas del período.').waitFor();
  check(await compare.isChecked() && await mode.inputValue() === 'average' && await controls.getByLabel('Desde').inputValue() === '2026-12-05' &&
    (await tzx27.innerText()).includes('1/9 ruedas'), 'El promedio abre en 14 días corridos y conserva cobertura parcial');
  check(await page.evaluate(() => window.cerFixture.batches.every(dates => dates.join(',') === '2026-11-20,2026-12-03')),
    'Para el 7 y 18 de diciembre se piden sus fijaciones propias, sin barras del feriado');
  await page.evaluate(() => { window.cerFixture.partial = false; });
  await section.getByRole('button', { name: 'Actualizar promedio' }).click();
  await tzx27.getByText('2/9 ruedas', { exact: true }).waitFor();
  check(await section.locator('tr[data-ticker=TX28]').getByText('1/9 ruedas', { exact: true }).isVisible(),
    'Actualizar incorpora el CER recuperado y excluye cierres sin volumen');
  check(JSON.stringify(await fitGroups('historical')) === JSON.stringify(expectedFits),
    'El promedio ajusta un tramo separado para cada familia con suficientes especies');
  check(await section.evaluate(el => {
    const strokes = group => ['actual', 'historical'].map(style =>
      getComputedStyle(el.querySelector(`.ct-curve-fit.ct-curve-${style}[data-bond-series="${group}"]`)).stroke);
    const pairs = ['zero', 'coupon', 'exchange'].map(strokes);
    return pairs.every(([actual, average]) => actual === average) && new Set(pairs.map(([actual]) => actual)).size === 3;
  }), 'Cada familia conserva su color entre la rueda actual y el promedio');
  await mode.selectOption('session');
  const past = section.getByRole('button', { name: /^TZX27 · Histórica/ });
  await past.press('Enter');
  check(await controls.getByLabel('Rueda histórica', { exact: true }).inputValue() === '2026-12-18' &&
    (await tzx27.innerText()).includes('6,00 %') && (await detail.getByLabel('Detalle histórico').innerText()).includes('03/12/2026 · 882,1364'),
    'La rueda histórica del TZX27 reproduce 6,00% en 30/360 con el CER exacto');
  const historicalCount = await page.evaluate(() => window.cerFixture.closes.length);
  await compare.uncheck();
  check(await past.count() === 0 && await mode.isDisabled() &&
    await page.evaluate(() => window.cerFixture.closes.length) === historicalCount, 'Apagar la comparación conserva la rueda actual y pausa nuevas lecturas');
  const groups = section.getByRole('group', { name: 'Familias CER' });
  for (const label of ['BONCER cero cupón', 'BONCER con cupón', 'LECER']) await groups.getByRole('button', { name: label, exact: true }).click();
  await section.getByText('5/5 con TIR', { exact: true }).waitFor();
  check((await section.locator('.ct-bond-curve tr[data-ticker]').evaluateAll(rows => rows.map(row => row.dataset.ticker))).join(',') === 'DICP,DIP0,PARP,PAP0,CUAP' &&
    JSON.stringify(await fitGroups('actual')) === '["exchange"]', 'Aislar Canje CER mantiene sus cinco especies y su propia curva');
  const palette = await section.evaluate(curve => ({
    theme: document.documentElement.dataset.theme,
    background: getComputedStyle(curve.querySelector('.ct-bond-chart')).backgroundColor,
    text: getComputedStyle(curve.querySelector('tbody td')).color,
    dot: getComputedStyle(curve.querySelector('.ct-curve-mark')).fill,
  }));
  check(new Set([palette.background, palette.text, palette.dot]).size === 3 && palette.dot !== 'none',
    'Fondo, texto y punto usan colores diferenciados');

  await compare.check();
  await controls.getByLabel('Rueda histórica', { exact: true }).fill('2026-12-07');
  await mode.selectOption('average');
  await controls.getByLabel('Desde', { exact: true }).fill('2026-12-01');
  await mode.selectOption('session');
  await compare.uncheck();
  await section.locator('tr[data-ticker=PARP]').getByRole('button', { name: 'PARP', exact: true }).click();
  const cerTab = section.getByRole('button', { name: 'Bonos CER', exact: true });
  await section.getByRole('button', { name: 'Letras y capitalizables', exact: true }).click();
  const letterControls = section.locator('.ct-curve-letters');
  check(await letterControls.getByRole('checkbox', { name: 'Comparar' }).isChecked() &&
    await letterControls.getByLabel('Comparar con').inputValue() === 'average', 'Letras y CER conservan ajustes independientes');
  await cerTab.click();
  await detail.getByRole('heading', { name: /^PARP/ }).waitFor();
  check(!await compare.isChecked() && await groups.getByRole('button', { pressed: true }).count() === 1,
    'Volver a CER conserva la familia, el detalle y la comparación apagada');
  await page.reload();
  await page.locator('#MiniOrderForm .ButtonPreset').first().waitFor();
  await page.evaluate(() => { chrome.runtime.sendMessage = async () => 'unavailable'; });
  await page.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
  await page.getByRole('button', { name: 'Curva y tabla', exact: true }).click();
  await detail.getByRole('heading', { name: /^PARP/ }).waitFor();
  check(await cerTab.getAttribute('aria-pressed') === 'true' && !await compare.isChecked() &&
    await mode.inputValue() === 'session' && await groups.getByRole('button', { pressed: true }).count() === 1 &&
    await groups.getByRole('button', { name: 'Canje CER', exact: true }).getAttribute('aria-pressed') === 'true',
    'Recargar abre CER con Canje, PARP y la comparación apagada en modo histórico');
  await compare.check();
  check(await controls.getByLabel('Rueda histórica', { exact: true }).inputValue() === '2026-12-07', 'CER recupera la rueda histórica elegida');
  await mode.selectOption('average');
  check(await controls.getByLabel('Desde', { exact: true }).inputValue() === '2026-12-01', 'CER recupera por separado el inicio del promedio');

  await compare.uncheck();
  await peer.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
  await peer.goto(page.url(), { waitUntil: 'domcontentloaded' });
  await peer.bringToFront();
  await peer.locator('#MiniOrderForm .ButtonPreset').first().waitFor();
  await peer.evaluate(() => { chrome.runtime.sendMessage = async () => 'unavailable'; });
  await peer.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
  await peer.getByRole('button', { name: 'Curva y tabla', exact: true }).click();
  const peerGroups = peer.getByRole('group', { name: 'Familias CER' });
  await peerGroups.getByRole('button', { name: 'Canje CER', exact: true, pressed: true }).waitFor();
  await page.bringToFront();
  await groups.getByRole('button', { name: 'Canje CER', exact: true }).click();
  await peer.bringToFront();
  await peerGroups.getByRole('button', { name: 'LECER', exact: true }).click();
  await page.bringToFront();
  await page.getByRole('button', { name: 'Cantidades rápidas', exact: true }).click();
  await page.getByRole('button', { name: 'Curva y tabla', exact: true }).click();
  await groups.getByRole('button', { name: 'LECER', exact: true, pressed: true }).waitFor();
  check(await groups.getByRole('button', { name: 'Canje CER', exact: true }).getAttribute('aria-pressed') === 'false',
    'Dos pestañas abiertas conservan cambios de visibilidad en familias distintas');

  async function openOn(day, { tab = page, quoteDay = day, holdFixingNotice = false } = {}) {
    await tab.evaluate(date => sessionStorage.setItem('cer-fixture-time', `${date}T17:00:00Z`), day);
    await tab.reload();
    await tab.locator('#MiniOrderForm .ButtonPreset').first().waitFor();
    await tab.evaluate(({ date, holdFixingNotice }) => {
      if (holdFixingNotice) {
        const changed = chrome.storage.onChanged;
        const { addListener, removeListener } = changed;
        const listeners = new WeakMap();
        window.heldDateNotifications = [];
        changed.addListener = listener => {
          const wrapped = (changes, area) => {
            if (Object.entries(changes).some(([key, change]) =>
              key.startsWith('curveView:cerFixing:') && change.newValue?.value === '2026-12-16' ||
              key === 'curveView:manualSettlement' && change.newValue?.settlement === '2027-01-07')) {
              window.heldDateNotifications.push(() => listener(changes, area));
            } else listener(changes, area);
          };
          listeners.set(listener, wrapped);
          addListener(wrapped);
        };
        changed.removeListener = listener => removeListener(listeners.get(listener) ?? listener);
      }
      chrome.runtime.sendMessage = async () => 'unavailable';
      const securityStore = window.mainStore.securityStore;
      const securities = [
        ['T15E7', 'ARS', 155, '20270115'], ['X29E7', 'ARS', 106.5, '20270129'],
        ['AL30', 'ARS', 90000], ['AL30D', 'USD', 60],
      ].map(([ticker, currency, last, maturityDateStr]) => ({
        id: `${ticker}-24h`, marketId: 'bm', currency, cfiCode: 'DBXXXX', settlementType: '2', symbolStr: ticker,
        securityMepId: ticker === 'AL30' ? 'AL30D-24h' : undefined,
        refData: { maturityDateStr, factor: .01 }, md: { lst: last, lstdStr: `${date}T15:01:05Z` },
      }));
      securityStore.securities = [...(securityStore.securities ?? []), ...securities];
      window.mainStore.seriesStore = { getDailySeries: async id => ({ series: id === 'T15E7-24h'
        ? [{ date: '2026-12-30', close: 155, volume: 10 }] : [] }) };
    }, { date: quoteDay, holdFixingNotice });
    await tab.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
    await tab.getByRole('button', { name: 'Curva y tabla', exact: true }).click();
  }
  const settlement = section.getByLabel('Liquidación 24 h según Matriz');
  const waitForDate = (tab, label, value) => tab.waitForFunction(({ label, value }) =>
    [...document.querySelectorAll('.ct-curve label')].some(field =>
      field.textContent.trim() === label && field.querySelector('input')?.value === value), { label, value });
  const releaseDateNotifications = () => page.evaluate(() => {
    window.heldDateNotifications.splice(0).forEach(notify => notify());
    return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  const lettersTab = section.getByRole('button', { name: 'Letras y capitalizables', exact: true });
  const letterRate = letters.locator('tr[data-ticker="T15E7"] td').first();
  const usdTab = section.getByRole('button', { name: 'Bonos USD', exact: true });
  await openOn('2026-12-30');
  await section.getByRole('link', { name: 'CER BCRA 17/12/2026', exact: true }).waitFor();
  check(await settlement.count() === 0 && (await section.innerText()).includes('Liquida 04/01/2027'),
    'CER valúa el cruce de año con la liquidación del calendario');
  await usdTab.click();
  await section.getByRole('group', { name: 'Controles de Bonos USD' }).getByText('04/01/2027', { exact: true }).waitFor();
  check(await settlement.count() === 0, 'Bonos USD resuelve automáticamente la liquidación de fin de año');
  await lettersTab.click();
  await letterRate.filter({ hasText: /^11,10 %$/ }).waitFor();
  check(await settlement.count() === 0 && (await letters.innerText()).includes('Liquida 04/01/2027'),
    'Letras calcula la TEM del 30 de diciembre con liquidación automática el 4 de enero');
  await openOn('2027-01-02', { quoteDay: '2026-12-30' });
  await letterRate.filter({ hasText: /^11,10 %$/ }).waitFor();
  check(await settlement.count() === 0 && (await letters.innerText()).includes('Rueda 30/12/2026 · Liquida 04/01/2027'),
    'Durante el cierre de Año Nuevo, Letras conserva la última rueda y su cotización');

  await openOn('2027-01-04');
  await settlement.waitFor();
  check(await settlement.inputValue() === '', 'La rueda del 4 de enero pide confirmar su liquidación');
  const historicalRate = letters.locator('tr[data-ticker="T15E7"] td').nth(1);
  await historicalRate.filter({ hasText: /^11,10 %/ }).waitFor();
  check(await letters.getByLabel('Desde', { exact: true }).inputValue() === '2026-12-21',
    'El promedio de Letras incluye el cierre del 30 de diciembre antes de confirmar la liquidación actual');
  await settlement.fill('2027-01-04');
  check((await letters.innerText()).includes('Liquida —') && (await letterRate.textContent()) === '—',
    'Letras deja la TEM pendiente si la liquidación no es posterior a la rueda');
  await page.evaluate(() => {
    const storage = chrome.storage.local;
    const { get, set } = storage;
    const access = window.manualSettlementAccess = { reads: 0, writes: 0 };
    storage.get = keys => {
      if (Array.isArray(keys) && keys.some(key => key.startsWith('curveView:'))) access.reads++;
      return get(keys);
    };
    storage.set = values => {
      if ('curveView:manualSettlement' in values) access.writes++;
      return set(values);
    };
  });
  await settlement.fill('2027-01-05');
  await letterRate.filter({ hasText: /^12,28 %$/ }).waitFor();
  check((await letters.innerText()).includes('Rueda 04/01/2027 · Liquida 05/01/2027'),
    'La carga manual calcula la TEM de Letras en una rueda fuera del calendario');
  await usdTab.click();
  await settlement.waitFor();
  check(await settlement.inputValue() === '2027-01-05' && (await section.innerText()).includes('05/01/2027 (ingresada)'),
    'Bonos USD recupera la liquidación ingresada en Letras');
  await cerTab.click();
  await page.getByRole('button', { name: 'Cantidades rápidas', exact: true }).click();
  await page.getByRole('button', { name: 'Curva y tabla', exact: true }).click();
  await settlement.waitFor();
  check(await settlement.inputValue() === '2027-01-05', 'La liquidación sigue ingresada al salir de Curva y tabla y volver');
  const access = await page.evaluate(() => window.manualSettlementAccess);
  check(access.writes === 1 && access.reads === 1,
    'La edición escribe una vez y la reapertura recupera la fecha en la lectura conjunta de ajustes');
  const fixing = section.getByLabel('Fecha CER (10 hábiles previos)');
  await page.evaluate(() => {
    const storage = chrome.storage.local;
    const { set } = storage;
    storage.set = async values => {
      if (Object.entries(values).some(([key, value]) => key.startsWith('curveView:cerFixing:') && value?.value === '2026-12-17')) {
        await new Promise(resolve => { window.releaseFirstFixing = resolve; });
      }
      return set(values);
    };
  });
  await fixing.fill('2026-12-17');
  await page.waitForFunction(() => typeof window.releaseFirstFixing === 'function');
  await fixing.fill('2026-12-18');
  await page.evaluate(() => window.releaseFirstFixing());
  await page.waitForFunction(async () => Object.entries(await chrome.storage.local.get(null))
    .some(([key, value]) => key.startsWith('curveView:cerFixing:') && value?.value === '2026-12-18'));
  check(await fixing.inputValue() === '2026-12-18', 'Una escritura atrasada conserva la última fecha CER ingresada');
  await openOn('2027-01-04', { holdFixingNotice: true });
  await fixing.waitFor();
  check(await settlement.inputValue() === '2027-01-05' && await fixing.inputValue() === '2026-12-18',
    'CER recupera la liquidación ingresada en Letras y la fecha CER manual');
  await fixing.fill('2026-12-16');
  await page.waitForFunction(() => window.heldDateNotifications.length > 0);
  await fixing.fill('2026-12-18');
  await page.waitForFunction(async () => Object.entries(await chrome.storage.local.get(null))
    .some(([key, value]) => key.startsWith('curveView:cerFixing:') && value?.value === '2026-12-18'));
  await releaseDateNotifications();
  check(await fixing.inputValue() === '2026-12-18', 'Una notificación anterior entregada después de la nueva conserva la fecha CER guardada');

  await peer.addInitScript(installClock, origin);
  await peer.bringToFront();
  await openOn('2027-01-04', { tab: peer });
  const peerFixing = peer.getByLabel('Fecha CER (10 hábiles previos)');
  await peerFixing.waitFor();
  check(await peerFixing.inputValue() === '2026-12-18', 'La segunda pestaña abre con la fijación original');
  await page.bringToFront();
  await usdTab.click();
  await settlement.fill('2027-01-06');
  await cerTab.click();
  await fixing.waitFor();
  check(await settlement.inputValue() === '2027-01-06' && await fixing.inputValue() === '',
    'Corregir la liquidación en Bonos USD pide confirmar de nuevo la fecha CER');
  await peer.bringToFront();
  await waitForDate(peer, 'Liquidación 24 h según Matriz', '2027-01-06');
  check(await peerFixing.inputValue() === '', 'La segunda pestaña actualiza la liquidación e invalida la fijación anterior sin recargar');
  await peerFixing.fill('2026-12-22');
  await page.bringToFront();
  await waitForDate(page, 'Fecha CER (10 hábiles previos)', '2026-12-22');
  await page.waitForFunction(async () => (await chrome.storage.local.getKeys()).filter(key => key.startsWith('curveView:cerFixing:')).length === 1);
  check(true, 'La corrección retira la clave de fijación reemplazada');
  await page.evaluate(() => chrome.storage.local.set(Object.fromEntries(
    Array.from({ length: 30 }, (_, index) => [`curveView:cerFixing:obsolete-${index}`, '2026-12-18']))));
  await openOn('2027-01-04');
  await fixing.waitFor();
  check(await settlement.inputValue() === '2027-01-06' && await fixing.inputValue() === '2026-12-22',
    'La fijación de la liquidación corregida se sincroniza y se conserva al recargar');
  await page.waitForFunction(async () => (await chrome.storage.local.getKeys()).filter(key => key.startsWith('curveView:cerFixing:')).length === 1);
  check(true, 'La reapertura limpia 30 fijaciones obsoletas y conserva la revisión activa');
  await page.evaluate(() => {
    const storage = chrome.storage.local;
    const { set } = storage;
    storage.set = async values => {
      const fixing = Object.entries(values).find(([key]) => key.startsWith('curveView:cerFixing:'))?.[1];
      if (fixing?.value === '') await new Promise(resolve => { window.releaseFixingClear = resolve; });
      if (fixing?.value === '2026-12-21' || values['curveView:manualSettlement']?.settlement === '2027-01-07') {
        if (values['curveView:manualSettlement']) window.failedRemountSettlement = true;
        throw Error('Escritura local simulada al volver a las curvas');
      }
      return set(values);
    };
  });
  await fixing.fill('');
  await page.waitForFunction(() => typeof window.releaseFixingClear === 'function');
  await page.getByRole('button', { name: 'Cantidades rápidas', exact: true }).click();
  await page.getByRole('button', { name: 'Curva y tabla', exact: true }).click();
  await fixing.fill('2026-12-21');
  await page.evaluate(() => window.releaseFixingClear());
  const storageWarning = section.getByRole('alert').filter({ hasText: 'No se pudo guardar un ajuste de las curvas.' });
  await storageWarning.waitFor();
  await page.waitForFunction(async () => {
    const records = Object.entries(await chrome.storage.local.get(null)).filter(([key]) => key.startsWith('curveView:cerFixing:'));
    return records.length === 1 && records[0][1]?.value === '';
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  check(await fixing.inputValue() === '2026-12-21', 'Un borrado demorado conserva la fijación local más nueva al reabrir y avisa si falla el guardado');
  await settlement.fill('2027-01-07');
  await page.waitForFunction(() => window.failedRemountSettlement);
  await settlement.fill('2027-01-08');
  await page.waitForFunction(async () => {
    const values = await chrome.storage.local.get(null);
    return values['curveView:manualSettlement']?.settlement === '2027-01-08' &&
      !Object.keys(values).some(key => key.startsWith('curveView:cerFixing:'));
  });
  check(true, 'Un reintento exitoso retira la marca de borrado de la última liquidación guardada');
  await openOn('2027-01-05', { holdFixingNotice: true });
  await settlement.waitFor();
  check(await settlement.inputValue() === '', 'Una rueda nueva requiere su propia liquidación');
  await page.evaluate(() => {
    const storage = chrome.storage.local;
    const { set } = storage;
    window.rejectedDateWrites = [];
    storage.set = async values => {
      if (Object.keys(values).some(key => key.startsWith('curveView:cerFixing:')) ||
          window.failCerSettlement && 'curveView:manualSettlement' in values) {
        window.rejectedDateWrites.push(...Object.values(values).map(value => value.value ?? value.settlement));
        throw Error('Escritura local simulada');
      }
      return set(values);
    };
    chrome.runtime.sendMessage = async () => 882.77654256423;
  });
  await settlement.fill('2027-01-06');
  await fixing.fill('2026-12-21');
  await storageWarning.waitFor();
  await section.getByRole('link', { name: 'CER BCRA 21/12/2026', exact: true }).waitFor();
  await coverage.filter({ hasText: /^1\/\d+ con TIR$/ }).waitFor();
  check(await fixing.inputValue() === '2026-12-21', 'CER conserva la fijación y calcula la TIR aunque falle su escritura');
  await peer.bringToFront();
  await openOn('2027-01-05', { tab: peer });
  await peerFixing.fill('2026-12-16');
  await page.bringToFront();
  await page.waitForFunction(() => window.heldDateNotifications.length > 0);
  await fixing.fill('2026-12-22');
  await page.waitForFunction(() => window.rejectedDateWrites.includes('2026-12-22'));
  await releaseDateNotifications();
  check(await fixing.inputValue() === '2026-12-22', 'CER conserva la fijación local si llega una notificación de una escritura anterior');
  await page.evaluate(() => {
    const storage = chrome.storage.local;
    const { set } = storage;
    storage.set = async values => {
      if (Object.entries(values).some(([key, value]) => key.startsWith('curveView:cerFixing:') && value?.value === '2026-12-17')) {
        await new Promise(resolve => { window.releaseFailedFixing = resolve; });
      }
      return set(values);
    };
  });
  await fixing.fill('2026-12-17');
  await page.waitForFunction(() => typeof window.releaseFailedFixing === 'function');
  await fixing.fill('2026-12-18');
  await peer.bringToFront();
  await peerFixing.fill('2026-12-23');
  await page.bringToFront();
  await page.waitForFunction(async () => Object.entries(await chrome.storage.local.get(null))
    .some(([key, value]) => key.startsWith('curveView:cerFixing:') && value?.value === '2026-12-23'));
  await page.evaluate(() => window.releaseFailedFixing());
  await waitForDate(page, 'Fecha CER (10 hábiles previos)', '2026-12-23');
  check(true, 'Tras fallar las escrituras en cola, CER recibe una corrección posterior desde otra pestaña');
  await peer.bringToFront();
  await peer.getByLabel('Liquidación 24 h según Matriz').fill('2027-01-07');
  await page.bringToFront();
  await page.waitForFunction(() => window.heldDateNotifications.length > 0);
  await page.evaluate(() => { window.failCerSettlement = true; });
  await settlement.fill('2027-01-08');
  await page.waitForFunction(() => window.rejectedDateWrites.includes('2027-01-08'));
  await fixing.fill('2026-12-22');
  await section.getByRole('link', { name: 'CER BCRA 22/12/2026', exact: true }).waitFor();
  await coverage.filter({ hasText: /^1\/\d+ con TIR$/ }).waitFor();
  await releaseDateNotifications();
  check(await settlement.inputValue() === '2027-01-08' && await fixing.inputValue() === '2026-12-22',
    'CER calcula la TIR con la liquidación y la fijación en memoria si falla el guardado local');
  await peer.bringToFront();
  await peer.getByLabel('Liquidación 24 h según Matriz').fill('2027-01-11');
  await page.bringToFront();
  await waitForDate(page, 'Liquidación 24 h según Matriz', '2027-01-11');
  check(await fixing.inputValue() === '', 'Una liquidación guardada en otra pestaña reemplaza el ajuste local que falló');
  await page.evaluate(() => {
    window.failCerSettlement = false;
    const storage = chrome.storage.local;
    const { get } = storage;
    storage.get = keys => {
      if (keys === 'curveView:manualSettlement' && !window.syncReadFailed) {
        window.syncReadFailed = true;
        throw Error('Error de lectura local sin promesa');
      }
      return get(keys);
    };
  });
  await settlement.fill('2027-01-12');
  await page.waitForFunction(async () => (await chrome.storage.local.get('curveView:manualSettlement'))['curveView:manualSettlement']?.settlement === '2027-01-12');
  check(await page.evaluate(() => window.syncReadFailed), 'Un error síncrono al leer el ajuste anterior permite guardar la nueva liquidación');
  await page.evaluate(() => {
    const storage = chrome.storage.local;
    const { get } = storage;
    storage.get = keys => {
      const values = get(keys);
      if (keys !== 'curveView:manualSettlement' || window.releaseCleanupRead) return values;
      return new Promise(resolve => { window.releaseCleanupRead = () => resolve(values); });
    };
  });
  await settlement.fill('2027-01-13');
  await page.waitForFunction(() => typeof window.releaseCleanupRead === 'function');
  await page.waitForFunction(async () => (await chrome.storage.local.get('curveView:manualSettlement'))['curveView:manualSettlement']?.settlement === '2027-01-13');
  await page.evaluate(() => window.releaseCleanupRead());
  check(true, 'La liquidación se guarda incluso si queda pendiente la lectura para limpiar la fijación anterior');
  await lettersTab.click();
  await openOn('2027-01-08');
  await page.evaluate(() => {
    const storage = chrome.storage.local;
    const { set } = storage;
    storage.set = async values => {
      const date = values['curveView:manualSettlement']?.settlement;
      if (date === '2027-01-11') await new Promise(resolve => { window.releasePreviousSettlement = resolve; });
      if (date === '2027-01-12') {
        window.rejectedRemountSettlement = true;
        throw Error('Escritura local simulada al volver a las curvas');
      }
      return set(values);
    };
  });
  await settlement.fill('2027-01-11');
  await page.waitForFunction(() => typeof window.releasePreviousSettlement === 'function');
  await page.getByRole('button', { name: 'Cantidades rápidas', exact: true }).click();
  await page.getByRole('button', { name: 'Curva y tabla', exact: true }).click();
  await settlement.fill('2027-01-12');
  await page.evaluate(() => window.releasePreviousSettlement());
  await page.waitForFunction(() => window.rejectedRemountSettlement);
  await storageWarning.waitFor();
  check(await settlement.inputValue() === '2027-01-12', 'Al reabrir la curva, la escritura anterior no reemplaza la nueva fecha local');
  await openOn('2027-01-09', { quoteDay: '2027-01-08' });
  await letterRate.filter({ hasText: /^33,58 %$/ }).waitFor();
  check(await settlement.inputValue() === '2027-01-11' && (await letters.innerText()).includes('Rueda 08/01/2027'),
    'Un sábado fuera de cobertura conserva la cotización y la fecha manual de la rueda anterior');
  await usdTab.click();
  await section.getByLabel('Cotización').selectOption('ARS');
  const usdConversion = section.getByText('Precio convertido 60,00 USD MEP', { exact: true });
  await usdConversion.waitFor();
  check((await section.getByLabel('MEP de referencia').innerText()).includes('1.500,00 ARS/USD'),
    'Bonos USD usa el MEP de la rueda del viernes durante el fin de semana');
  await page.evaluate(() => {
    window.mainStore.securityStore.securities.find(security => security.id === 'AL30D-24h').md = {};
    const observe = event => {
      const quote = event.data?.kind === 'response' && event.data.result?.quotes?.['AL30D/USD'];
      if (!quote || quote.value !== undefined) return;
      window.partialUsdRead = true;
      window.removeEventListener('message', observe);
    };
    window.addEventListener('message', observe);
  });
  await page.waitForFunction(() => window.partialUsdRead);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  await usdConversion.waitFor();
  check((await section.getByLabel('MEP de referencia').innerText()).includes('1.500,00 ARS/USD'),
    'Bonos USD conserva el MEP del viernes al recibir una lectura parcial el sábado');
  await lettersTab.click();
  await openOn('2027-01-20');
  await letters.getByText('Sin ruedas con liquidación confirmada en los últimos 14 días.', { exact: false }).waitFor();
  check(await letters.getByLabel('Desde', { exact: true }).inputValue() === '' && await historicalRate.textContent() === '—',
    'El promedio reciente queda pendiente cuando la última rueda confirmada supera los 14 días');
  await letters.getByLabel('Desde', { exact: true }).fill('2026-12-17');
  await historicalRate.filter({ hasText: /^11,10 %/ }).waitFor();
  check(await letters.getByText(/Hasta 30\/12\/2026/).isVisible(), 'Letras conserva la consulta explícita de un período anterior confirmado');

  await page.getByRole('button', { name: 'Cantidades rápidas', exact: true }).click();
  await page.evaluate(() => {
    const storage = chrome.storage.local;
    const { get, set } = storage;
    storage.get = async keys => {
      if (Array.isArray(keys) && keys.includes('curveView:section')) throw Error('Lectura local simulada');
      return get(keys);
    };
    storage.set = async values => {
      if ('curveView:lettersComparing' in values) throw Error('Escritura local simulada');
      return set(values);
    };
  });
  await page.getByRole('button', { name: 'Curva y tabla', exact: true }).click();
  await section.getByRole('alert').filter({ hasText: 'No se pudieron recuperar los ajustes de las curvas.' }).waitFor();
  const letterCompare = letterControls.getByRole('checkbox', { name: 'Comparar' });
  check(await letterCompare.isChecked(), 'Un error de lectura deja disponibles los ajustes iniciales');
  await letterCompare.uncheck();
  await section.getByRole('alert').filter({ hasText: 'No se pudo guardar un ajuste de las curvas.' }).waitFor();
  check(!await letterCompare.isChecked(), 'Un error de guardado se informa y permite usar la vista');
  return { checks, palette };
}
