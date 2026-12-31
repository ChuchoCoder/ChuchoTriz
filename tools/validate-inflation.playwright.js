// The packaged gate is checked first. The positive fixture substitutes its loopback origin in the served bundle only.
async page => {
  const origin = new URL(page.url()).origin;
  if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(origin)) throw Error('Select the local regression fixture.');
  const cocos = 'https://matriz.cocos.xoms.com.ar';
  // Minimal XLSX with the seven monthly medians for the November 2026 edition.
  const remWorkbook = 'UEsDBBQAAAAIAIJ+mF0yOPGSWAAAAGsAAAAPAAAAeGwvd29ya2Jvb2sueG1sNc0xCoAwDEDRq4RcoOBY2g7q4jEqDSjaRpKIHt/FTn/6vPCwHCvzAW89m3qJeEvzRmqYgm5Epn+h5UoRx6wEhWDOxgoT1+skywji9xJRljKgS8H11XUgfVBLAwQUAAAACACCfphdCH+BhD4AAABXAAAAGgAAAHhsL19yZWxzL3dvcmtib29rLnhtbC5yZWxzswlKzUksyczPK87ILCi2Q+EqeKbYKhV5phgpKYQkFqWnltgqlecXZRdnpKaWFOuDKSO9itwcJX07G31UcwBQSwMEFAAAAAgAgn6YXemR4TVXAAAAZgAAABQAAAB4bC9zaGFyZWRTdHJpbmdzLnhtbLMpLi6xsynOtLMpsQsoSk3OzC9WyM3Myy/KLC5JLFbQ8AxwVsjLLEvNUUhPzUstSsyxVvD0c3F11rTRB+rTB2mEaC5LLNJTUFXITc0rLk3MQcjqgywAAFBLAwQUAAAACACCfphdYlhES+EAAAAlBAAAGAAAAHhsL3dvcmtzaGVldHMvc2hlZXQyLnhtbH3UbQqDMAyA4asMD2DXNq0VusK+DjLGYLAfgopef2CmjRnNL8EX0ocUGueu/wzv12tMcfncHuMjxb6bU3we+lN11lWKUwJvnY9qSlE9f+Wiq8N4qoalH/ftSpvet9s20TT7csei67D9V4uEcEyRYwQObZyTJ3IOFl23YELw4ELbemtNGWeLOCvgaOO4bWLIO0EcFnFXUOSAwKGNc9aJoFvGwaLrvMM/jitynMChjXPWiQD86rCI2/FFjhc4tHHOOhEafllYxO00RU4jcGjjnHWiO3IOFl3nk5CjyBOg8svwBVBLAQIUABQAAAAIAIJ+mF0yOPGSWAAAAGsAAAAPAAAAAAAAAAAAAAAAAAAAAAB4bC93b3JrYm9vay54bWxQSwECFAAUAAAACACCfphdCH+BhD4AAABXAAAAGgAAAAAAAAAAAAAAAACFAAAAeGwvX3JlbHMvd29ya2Jvb2sueG1sLnJlbHNQSwECFAAUAAAACACCfphd6ZHhNVcAAABmAAAAFAAAAAAAAAAAAAAAAAD7AAAAeGwvc2hhcmVkU3RyaW5ncy54bWxQSwECFAAUAAAACACCfphdYlhES+EAAAAlBAAAGAAAAAAAAAAAAAAAAACEAQAAeGwvd29ya3NoZWV0cy9zaGVldDIueG1sUEsFBgAAAAAEAAQADQEAAJsCAAAAAA==';
  const checks = [];
  const check = (condition,label) => { if (!condition) throw Error(label); checks.push(label); };
  const open = async () => {
    await page.getByRole('link', { name:'Configuración (ChuchoTriz)' }).last().evaluate(anchor => anchor.click());
    await page.getByRole('button', { name:'Curva y tabla', exact:true }).last().evaluate(button => button.click());
    await page.getByRole('button', { name:'Inflación implícita', exact:true }).click();
  };
  await page.evaluate(() => { window.inflationCalls = 0; chrome.runtime.sendMessage = () => { window.inflationCalls++; }; });
  await open();
  const accessNotice = page.getByRole('region', { name:'Inflación implícita', exact:true });
  check(await accessNotice.getByRole('heading', { name:'Disponible para usuarios de Cocos Pro', exact:true }).isVisible() &&
    await accessNotice.getByText('Abrí Matriz desde Cocos Pro para consultar la inflación implícita.').isVisible(),
    'Otro bróker ve la condición de acceso y dónde consultar el gráfico');
  const noticeStyle = notice => notice.evaluate(el => {
    const style = getComputedStyle(el);
    return { background: style.backgroundColor, border: style.borderInlineStart, icon: getComputedStyle(el.querySelector('svg path')).stroke };
  });
  const accessStyle = await noticeStyle(accessNotice);
  const initialViewport = page.viewportSize();
  await page.setViewportSize({ width:390, height:450 });
  check(await accessNotice.evaluate(el => el.scrollWidth <= el.clientWidth && el.querySelector('svg').getBoundingClientRect().width > 0),
    'El aviso de Cocos Pro conserva el ícono y ajusta el texto a 390 px');
  await page.setViewportSize(initialViewport);
  check(await page.evaluate(() => window.inflationCalls === 0), 'La vista restringida no consulta fuentes');
  await page.evaluate(() => localStorage.removeItem('ct-demo-regression'));
  const fixtureScripts = url => url.origin === origin && url.pathname.endsWith('.js');
  await page.route(fixtureScripts, async route => {
    const response = await route.fetch();
    const body = (await response.text()).replaceAll(cocos, origin);
    await route.fulfill({ response, body });
  });
  try {
    await page.addInitScript(host => {
      if (location.origin !== host || !location.search.includes('scenario=regression')) return;
      window.inflationTestNow = Date.parse('2026-12-24T17:30:00Z');
      window.Date = new Proxy(Date, {
        construct: (target,args) => Reflect.construct(target,args.length ? args : [window.inflationTestNow]),
        get: (target,key,receiver) => key === 'now' ? () => window.inflationTestNow : Reflect.get(target,key,receiver),
      });
    }, origin);
    await page.addInitScript(host => {
      if (location.origin !== host || location.search !== '?inflation-sources=1') return;
      chrome.permissions = {
        contains: async () => sessionStorage.getItem('inflation-granted') === 'yes',
        request: permissions => {
          window.inflationRequested = permissions.origins;
          return new Promise((resolve, reject) => {
            window.finishInflationRequest = outcome => {
              if (outcome === 'error') reject(Error('Chrome no abrió el aviso.'));
              else {
                if (outcome) sessionStorage.setItem('inflation-granted', 'yes');
                resolve(outcome);
              }
            };
          });
        },
      };
      chrome.tabs = {
        getCurrent: async () => ({ id: 20, openerTabId: 10 }),
        update: async (id, properties) => { window.inflationReturn = { id, ...properties }; },
        sendMessage: async (id, message, options) => { window.inflationReturnMessage = { id, message, options }; },
      };
    }, origin);
    await page.goto(`${origin}/fixture?scenario=regression`);
    await page.locator('#MiniOrderForm .ButtonPreset').first().waitFor();
    await page.evaluate(rem => {
      const prices = { S29E7:109.336, X29E7:108.36, T30A7:144.12, TZXA7:133.55, T31Y7:135.85, TZXY7:131.15, T30J7:136.45, TZX27:430.45 };
      const securities = [['S29E7','20270129'],['X29E7','20270129'],['T30A7','20270430'],['TZXA7','20270430'],
        ['T31Y7','20270531'],['TZXY7','20270531'],['T30J7','20270630'],['TZX27','20270630']].map(([ticker,maturityDateStr]) => ({
        id:ticker + '-24h', marketId:'bm', currency:'ARS', cfiCode:'DBXXXX', settlementType:'2', symbolStr:ticker,
        refData:{ factor:.01, maturityDateStr },
      }));
      window.mainStore.securityStore.securities = securities;
      window.inflationReads = { closes:[], sources:0, prices:0 };
      window.addEventListener('message', event => {
        if (event.source === window && event.origin === location.origin &&
          event.data?.kind === 'request' && event.data.method === 'curveSessionPrices') window.inflationReads.prices++;
      });
      window.inflationPermission = false;
      window.inflationPermissionReads = 0;
      window.inflationOpens = 0;
      const listeners = new Set();
      chrome.runtime.onMessage = {
        addListener: listener => listeners.add(listener),
        removeListener: listener => listeners.delete(listener),
      };
      window.confirmInflationPermission = () => {
        window.inflationPermission = true;
        for (const listener of listeners) listener({ type:'inflation:permission-granted' }, {
          id:chrome.runtime.id, url:chrome.runtime.getURL('index.html?inflation-sources=1'),
        });
      };
      window.mainStore.seriesStore = { getDailySeries: async (id,from) => {
        window.inflationReads.closes.push({ id, from });
        return { series:['2026-12-14','2026-12-15','2026-12-23'].map(date => ({ date, close:prices[id.replace('-24h','')], volume:1 })) };
      } };
      chrome.runtime.sendMessage = message => {
        if (message.type === 'inflation:enable') return Promise.resolve(++window.inflationOpens > 1);
        if (message.type === 'inflation:permission') {
          window.inflationPermissionReads++;
          return Promise.resolve(window.inflationPermission);
        }
        if (message.type !== 'inflation:sources') return Promise.resolve(false);
        window.inflationReads.sources++;
        if (!window.inflationPermission) return Promise.resolve({ permission:false });
        const schedule = (date,month,day) => ({
          url:`https://www.indec.gob.ar/Calendario/FiltrosCalendario/mes/${date}-2026/0`,
          html:`<div><div class="nro-dia">${day}</div></div><div class="col-xl-9"><a href="/uploads/informesdeprensa/ipc_fixture.pdf">Índice de precios al consumidor (IPC). Cobertura nacional. ${month} de 2026 16:00hs</a></div>`,
        });
        return Promise.resolve({ permission:true, cer:{ '2026-12-15':889.84858234182, '2027-01-15':903.19631107695 }, rem,
          remCalendar:'<table></table>', remLatest:'<p>RESUMEN EJECUTIVO | NOVIEMBRE DE 2026</p><p>publicado el día 4 de diciembre de 2026</p>',
          ipc:JSON.stringify({ results:[{ idVariable:27, detalle:[{ fecha:'2026-10-31',valor:2.2 },{ fecha:'2026-11-30',valor:1.5 }] }] }),
          schedules:[schedule('Noviembre','Octubre',12),schedule('Diciembre','Noviembre',15)] });
      };
    }, remWorkbook);
    check(await page.evaluate(() => window.inflationReads.sources === 0 && window.inflationReads.closes.length === 0 && window.inflationReads.prices === 0),
      'El arranque no activa la nueva vista');
    await open();
    const feature = page.locator('.ct-inflation');
    await feature.getByRole('heading', { name:'Falta autorizar las fuentes oficiales' }).waitFor();
    check(JSON.stringify(await noticeStyle(feature.locator('.ct-inflation-notice'))) === JSON.stringify(accessStyle),
      'El aviso de Cocos Pro comparte el fondo, el borde y el ícono del aviso de permisos');
    const openPermission = feature.getByRole('button', { name:'Abrir autorización' });
    check(await feature.getByText(/elegí Permitir/).isVisible() && await feature.getByRole('button').count() === 1,
      'Matriz explica el permiso y muestra una sola acción');
    const blockedReads = await page.evaluate(() => ({
      permission: window.inflationPermissionReads,
      sources: window.inflationReads.sources,
      closes: window.inflationReads.closes.filter(item => item.from === Date.parse('2026-10-23') / 1000),
    }));
    check(blockedReads.permission === 1 && blockedReads.sources === 0 && blockedReads.closes.length === 0,
      `Con permiso pendiente, la apertura se pausa antes de leer datos: ${JSON.stringify(blockedReads)}`);
    await openPermission.click();
    await feature.getByRole('alert').getByText(/No se pudo abrir/).waitFor();
    await openPermission.click();
    check(await page.evaluate(() => window.inflationOpens === 2), 'Matriz permite reintentar abrir la autorización');
    const start = Date.now();
    await page.evaluate(() => {
      window.inflationReads.sources = 0;
      window.confirmInflationPermission();
    });
    await feature.getByRole('group', { name:'Inflación implícita por rueda' }).waitFor();
    await feature.locator('.ct-inflation-dot').first().waitFor();
    const firstPlotMs = Date.now() - start;
    check(await feature.locator('.ct-inflation-dot:not(.ct-inflation-rem)').count() === 10, 'Cocos con cuenta activa ve los cierres comparables');
    check(await feature.getByText(/15\/12\/2026 · IPC de noviembre publicado/).isVisible(), 'El histórico marca el cambio de tramo de CER');
    await feature.locator('.ct-inflation-legend').getByRole('button', { name:/T30J7 \/ TZX27/ }).click();
    check(await feature.locator('.ct-inflation-rem').count() === 3, 'La evolución dibuja el REM del par seleccionado');
    const plotLabels = feature.locator('.ct-inflation-plot-label');
    check(await plotLabels.count() === 2 && (await plotLabels.allTextContents()).filter(text => text.startsWith('REM ')).length === 1,
      'En la evolución se etiquetan los dos valores del par y la rueda seleccionados');
    const remToggle = feature.locator('.ct-inflation-rem-toggle');
    const remMarker = feature.locator('.ct-inflation-rem').first();
    const markerStyle = locator => locator.evaluate(el => {
      const style = getComputedStyle(el);
      return { color: style.borderTopColor, radius: style.borderRadius, rotation: style.transform.split(',').slice(0, 4).join(',') };
    });
    const remStyle = await markerStyle(remMarker);
    check(JSON.stringify(remStyle) === JSON.stringify(await markerStyle(remToggle.locator('.ct-inflation-key-rem'))),
      'La leyenda del REM comparte el color y el rombo del gráfico');
    const remRgb = remStyle.color.match(/\d+/g).map(Number);
    const hasRemLine = () => feature.locator('canvas').evaluate((canvas, rgb) => {
      const pixels = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i+3] > 0 && rgb.every((value, index) => pixels[i+index] === value)) return true;
      }
      return false;
    }, remRgb);
    const axis = await feature.locator('.ct-inflation-rule > span').allTextContents();
    const detail = feature.locator('.ct-inflation-detail');
    const beforeToggle = await detail.innerText();
    check(await hasRemLine(), 'La línea del REM usa el color de su marcador');
    await remToggle.press('Space');
    check(await remToggle.getAttribute('aria-pressed') === 'false' && await remMarker.count() === 0 &&
      !(await plotLabels.allTextContents()).some(text => text.startsWith('REM ')) && !await hasRemLine(),
      'Con el teclado se ocultan el trazo, los rombos y los porcentajes del REM');
    check(JSON.stringify(await feature.locator('.ct-inflation-rule > span').allTextContents()) === JSON.stringify(axis) &&
      await detail.innerText() === beforeToggle,
      'Al ocultar el REM se mantiene la escala del gráfico y la lectura del panel de detalle');
    await feature.getByRole('button', { name:'Por vencimiento', exact:true }).click();
    check(await remToggle.getAttribute('aria-pressed') === 'false' && await remMarker.count() === 0,
      'La elección de la leyenda se conserva al pasar a vencimientos');
    await remToggle.click();
    check(await remToggle.getAttribute('aria-pressed') === 'true' && await remMarker.count() === 1,
      'Un clic vuelve a mostrar los rombos del REM por vencimiento');
    const plot = feature.locator('.ct-inflation-plot');
    const labelLayout = el => {
      const nodes = [...el.querySelectorAll('.ct-inflation-plot-label')];
      const markers = [...el.querySelectorAll('.ct-inflation-dot')];
      const labels = nodes.map(node => node.getBoundingClientRect());
      const dots = markers.map(node => node.getBoundingClientRect());
      const bounds = el.getBoundingClientRect();
      const overlaps = (a,b) => a.x < b.right && b.x < a.right && a.y < b.bottom && b.y < a.bottom;
      return {
        current: nodes.map(node => node.textContent).sort(),
        expected: markers.map(node => node.getAttribute('aria-label').split(' · ').at(-1).replace(/^Implícita /, '')).sort(),
        near: dots.some((a,i) => dots.slice(i+1).some(b => overlaps(a,b))),
        separated: nodes.every(node => node.scrollWidth <= node.clientWidth) && labels.every((label, i) =>
          label.left >= bounds.left - 1 && label.right <= bounds.right + 1 && label.top >= bounds.top - 1 && label.bottom <= bounds.bottom + 1 &&
          !dots.some(dot => overlaps(label,dot)) && !labels.slice(i+1).some(other => overlaps(label,other))),
      };
    };
    const desktopLabels = await plot.evaluate(labelLayout);
    check(desktopLabels.near && desktopLabels.separated && JSON.stringify(desktopLabels.current) === JSON.stringify(desktopLabels.expected),
      `Por vencimiento se ven las tasas de las dos series aun con puntos muy próximos: ${JSON.stringify(desktopLabels)}`);
    const chartViewport = page.viewportSize();
    await page.setViewportSize({ width:390, height:560 });
    await page.waitForFunction(() => {
      const plot = document.querySelector('.ct-inflation-plot');
      const right = plot.getBoundingClientRect().right;
      return [...plot.querySelectorAll('.ct-inflation-plot-label')].every(label => label.getBoundingClientRect().right <= right + 1);
    });
    const narrowLabels = await plot.evaluate(labelLayout);
    check(narrowLabels.separated && JSON.stringify(narrowLabels.current) === JSON.stringify(desktopLabels.expected),
      `Los porcentajes siguen legibles, separados y dentro del gráfico a 390 px: ${JSON.stringify(narrowLabels)}`);
    await page.setViewportSize(chartViewport);
    await feature.getByRole('button', { name:'CER acumulado', exact:true }).click();
    check((await feature.locator('.ct-inflation-detail').innerText()).includes('9,21'), 'El detalle coincide con el cierre de control');
    await feature.getByText('Datos de cálculo', { exact:true }).click();
    check(await feature.getByText('15/01/2027', { exact:true }).isVisible(), 'El detalle expone el corte conocido');
    const reads = await page.evaluate(() => window.inflationReads);
    const requested = reads.closes.filter(item => item.from === Date.parse('2026-10-23') / 1000);
    check(requested.length === 8 && new Set(requested.map(item => item.id)).size === 8 && reads.sources === 1,
      `Una lectura oficial y un cierre por especie al abrir: ${JSON.stringify(reads)}`);
    await page.evaluate(() => {
      window.inflationTestNow = Date.parse('2026-12-24T17:30:00Z');
      const all = window.mainStore.securityStore.securities;
      for (const [ticker, lst, lstdStr] of [
        ['T30J7',138,'2026-12-24T17:27:00Z'], ['TZX27',435,'2026-12-24T17:28:00Z'],
        ['T30A7',144,'2026-12-24T17:29:00Z'], ['TZXA7',133,'2026-12-23T17:29:00Z'],
      ]) all.find(s => s.symbolStr === ticker).md = { lst, lstdStr };
    });
    await detail.getByText(/Últimos · 14:27 \/ 14:28 ART/).waitFor({ timeout:9000 });
    check(await detail.getByText(/Fijo \/ CER 138 \/ 435/).isVisible(), 'Inflación usa los últimos de hoy y muestra ambas horas');
    const fallbackPoint = feature.getByRole('button', { name:/T30A7 \/ TZXA7 · Cierre · 23\/12\/2026 · Implícita/ });
    await fallbackPoint.click();
    check(await feature.getByRole('combobox', { name:'Rueda', exact:true }).inputValue() === '' &&
      await feature.getByRole('button', { name:/T30J7 \/ TZX27 · Últimos ·.*Implícita/ }).isVisible(),
      'Elegir un cierre en el gráfico de vencimientos conserva los pares de hoy y el modo automático');
    await feature.locator('.ct-inflation-legend').getByRole('button', { name:/T30A7 \/ TZXA7/ }).click();
    check(await detail.getByText(/Cierre · 23\/12\/2026 · Fijo \/ CER 144,12 \/ 133,55/).isVisible(),
      'Si falta una pata de hoy usa ambos cierres de la última rueda común');
    await feature.locator('.ct-inflation-legend').getByRole('button', { name:/T30J7 \/ TZX27/ }).click();
    await feature.getByRole('combobox', { name:'Rueda', exact:true }).selectOption('2026-12-24');
    await page.evaluate(() => { window.inflationTestNow = Date.parse('2026-12-24T18:01:00Z'); });
    await detail.getByText(/Cierre · 23\/12\/2026 · Fijo \/ CER 136,45 \/ 430,45/).waitFor({ timeout:9000 });
    check(!await detail.getByText(/Últimos/).count() &&
      await feature.getByRole('combobox', { name:'Rueda', exact:true }).inputValue() === '',
      'Al cierre reducido de BYMA vuelve al modo automático con los cierres anteriores');
    await page.evaluate(() => {
      for (const [ticker, closingPrice] of [['T30J7',137],['TZX27',432]]) {
        const security = window.mainStore.securityStore.securities.find(item => item.symbolStr === ticker);
        security.md = { von: 20 };
        security.securityState = { closingPrice, closingDateTimeStr:'2026-12-24' };
      }
    });
    await detail.getByText(/Cierre · 24\/12\/2026 · Fijo \/ CER 137 \/ 432/).waitFor({ timeout:9000 });
    check(await feature.getByRole('combobox', { name:'Rueda', exact:true }).inputValue() === '' &&
      await feature.locator('.ct-inflation-legend').getByRole('button',{ name:/T30A7 \/ TZXA7/ }).isVisible(),
      'El cierre sin hora de último se incorpora sin reactivar la selección anterior ni quitar los otros pares');
    const after = await page.evaluate(() => window.inflationReads);
    check(after.closes.length === reads.closes.length && after.sources === reads.sources && after.prices > 0,
      `La actualización de últimos conserva ${after.closes.length} consultas de cierres y ${after.sources} consulta macro`);
    const sessionSelect = feature.getByRole('combobox', { name:'Rueda', exact:true });
    await sessionSelect.selectOption('2026-12-24');
    try {
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable:true, value:true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.waitForFunction(() => ![...document.querySelectorAll('.ct-inflation select option')].some(option => option.value === '2026-12-24'));
    } finally {
      await page.evaluate(() => {
        Reflect.deleteProperty(document, 'hidden');
        document.dispatchEvent(new Event('visibilitychange'));
      });
    }
    await page.waitForFunction(() => [...document.querySelectorAll('.ct-inflation select')].some(select => select.value === '2026-12-24'));
    check(await detail.getByText(/Cierre · 24\/12\/2026/).isVisible(), 'Ocultar y volver a la pestaña recupera la rueda elegida');
    const sourcesBeforeExit = await page.evaluate(() => window.inflationReads.sources);
    await page.getByRole('button', { name:'Bonos USD', exact:true }).last().click();
    check(await feature.count() === 0 && await page.evaluate(count => window.inflationReads.sources === count, sourcesBeforeExit),
      'Salir desmonta la vista sin otra consulta oficial');

    await page.goto(`${origin}/index.html?inflation-sources=1`);
    const access = page.locator('.ct-inflation-access');
    const showPrompt = access.getByRole('button', { name:'Mostrar aviso de Chrome' });
    await showPrompt.waitFor();
    const theme = await page.evaluate(() => matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
    const viewport = page.viewportSize();
    await page.setViewportSize({ width: 1100, height: 450 });
    const steps = access.getByRole('listitem');
    const layout = async () => {
      const [first, second] = await Promise.all([steps.first().boundingBox(), steps.last().boundingBox()]);
      return { first, second };
    };
    const wide = await layout();
    check(wide.first.y === wide.second.y && wide.second.y + wide.second.height < 450 &&
      await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme) === theme,
      'Los pasos se muestran juntos, dentro de una ventana baja y con el tema activo');
    await page.setViewportSize({ width: 390, height: 560 });
    const narrow = await layout();
    check(narrow.first.y < narrow.second.y && narrow.second.x + narrow.second.width <= 390,
      'Los pasos se apilan en una ventana angosta');
    await showPrompt.click();
    check(await steps.last().getAttribute('aria-current') === 'step' &&
      await access.getByRole('button', { name:'Esperando tu respuesta' }).isDisabled() &&
      await access.getByText('Permitir', { exact:true }).isVisible(), 'El aviso pendiente resalta exactamente qué pulsar');
    check(await page.evaluate(() => window.inflationRequested.join(',') === 'https://www.bcra.gob.ar/*,https://www.indec.gob.ar/*'),
      'El clic solicita los dos sitios oficiales');
    await page.evaluate(() => window.finishInflationRequest(false));
    const feedback = access.getByRole('status');
    await feedback.getByText(/El permiso sigue pendiente/).waitFor();
    const retry = access.getByRole('button', { name:'Volver a mostrar el aviso' });
    await retry.click();
    await page.evaluate(() => window.finishInflationRequest('error'));
    await feedback.getByText(/Chrome no pudo abrir el aviso/).waitFor();
    await retry.click();
    await page.evaluate(() => window.finishInflationRequest(true));
    const back = access.getByRole('button', { name:'Volver a Matriz' });
    await back.click();
    await page.waitForFunction(() => window.inflationReturn?.id === 10 && window.inflationReturn.active &&
      window.inflationReturnMessage?.id === 10 && window.inflationReturnMessage.message.type === 'inflation:permission-granted');
    check(await access.getByRole('heading', { name:'Fuentes autorizadas' }).isVisible(), 'Tras reintentar, el permiso concedido lleva a la pestaña original');
    await page.reload();
    await back.waitFor();
    check(await showPrompt.count() === 0, 'Si ya hay permiso, no se vuelve a pedir');
    if (viewport) await page.setViewportSize(viewport);
    return { checks, firstPlotMs, reads };
  } finally {
    await page.unroute(fixtureScripts);
    await page.goto(`${origin}/fixture?scenario=regression`);
  }
}
