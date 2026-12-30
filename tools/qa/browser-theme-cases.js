// Computed colors from the production bundle on an owned loopback fixture.
async (page, group) => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture(?:\?scenario=regression)?$/.test(page.url())) throw Error('Local theme fixture required');
  const theme = await page.evaluate(() => matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark');
  const colors = theme === 'light' ? {
    axis: [104, 117, 135], blue: [36, 85, 179], cyan: [0, 115, 138], gold: [146, 89, 4],
    green: [8, 117, 72], muted: [82, 119, 188], red: [178, 38, 73], violet: [107, 67, 171],
  } : {
    axis: [163, 174, 192], blue: [138, 183, 255], cyan: [97, 212, 230], gold: [255, 205, 105],
    green: [90, 216, 155], muted: [121, 158, 223], red: [255, 129, 150], violet: [197, 168, 255],
  };
  const cases = [];
  const contrast = async (id, name, locator, { foreground = 'color', minimum = 4.5, state = 'visible' } = {}) => {
    await locator.waitFor({ state });
    await locator.evaluate(async (element, property) => {
      // Force style resolution before waiting for the CSS transition.
      void getComputedStyle(element).getPropertyValue(property);
      await Promise.allSettled(element.getAnimations().map(animation => animation.finished));
    }, foreground);
    // Resolve the locator again in case React replaced the element while its transition ended.
    const result = await locator.evaluate((element, { property, control }) => {
      const style = getComputedStyle(element);
      const rgb = value => {
        const srgb = value.match(/^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)(?: \/ ([\d.]+))?\)$/);
        if (srgb) return [...srgb.slice(1, 4).map(channel => Number(channel) * 255), Number(srgb[4] ?? 1)];
        const parts = value.match(/^rgba?\(([^)]+)\)$/)?.[1].split(',').map(Number);
        if (!parts || parts.length < 3 || parts.some(x => !Number.isFinite(x))) {
          throw Error(`Unsupported computed color ${JSON.stringify(value)} for ${control}`);
        }
        return [parts[0], parts[1], parts[2], parts[3] ?? 1];
      };
      const overlay = (front, back) => front.slice(0, 3).map((value, channel) => value * front[3] + back[channel] * (1 - front[3]));
      const layers = [];
      for (let node = element; node; node = node.parentElement) layers.unshift(rgb(getComputedStyle(node).backgroundColor));
      const background = layers.reduce((back, front) => overlay(front, back), [255, 255, 255]);
      const text = overlay(rgb(style.getPropertyValue(property)), background);
      const luminance = channels => channels.reduce((total, channel, i) => {
        const x = channel / 255;
        return total + [.2126, .7152, .0722][i] * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
      }, 0);
      const a = luminance(text), b = luminance(background);
      return { ratio: (Math.max(a, b) + .05) / (Math.min(a, b) + .05), text, background,
        alpha: rgb(style.backgroundColor)[3], border: style.borderTopColor };
    }, { property: foreground, control: name });
    const detail = `${name}: ${result.ratio.toFixed(2)}:1 (mínimo ${minimum}:1)`;
    if (result.ratio < minimum) throw Error(`${detail}. RGB ${result.text} sobre ${result.background}.`);
    cases.push({ id, status: 'PASS', detail });
    return result;
  };
  const iconContrast = async (id, name, icon) => {
    await icon.waitFor();
    const strokes = await icon.locator('path').all();
    if (!strokes.length) throw Error(`Faltan trazos en ${name}`);
    return Promise.all(strokes.map((stroke, index) =>
      contrast(id, `${name}, trazo ${index + 1}`, stroke, { foreground: 'stroke', minimum: 3, state: 'attached' })));
  };

  if (group === 'panel-layout') {
    await page.setViewportSize({ width:1320, height:560 });
    await page.addStyleTag({ content: `
      html { overflow: scroll; }
      html::-webkit-scrollbar { width: 12px; height: 10px; }
      #MiniOrderForm:not(.ExpandedForm) { height:64px !important; }
    ` });
    await page.evaluate(() => window.ctAddPresetExpansion());
    await page.evaluate(() => {
      // Headless Chromium can hide viewport scrollbars. Preserve the viewport
      // size mismatch being tested when the browser does not supply a gutter.
      const root = document.documentElement;
      if (innerWidth === root.clientWidth) Object.defineProperty(window, 'innerWidth', { get: () => root.clientWidth + 12 });
      if (innerHeight === root.clientHeight) Object.defineProperty(window, 'innerHeight', { get: () => root.clientHeight + 10 });
    });
    await page.getByRole('link', { name:'Configuración (ChuchoTriz)' }).click();
    const panel = page.locator(`#ct-free-settings-panel[data-color-scheme="${theme}"]`);
    const form = page.locator('#MiniOrderForm');
    const toggle = form.getByRole('button', { name:'Expandir o contraer mini formulario' });
    await panel.waitFor();
    for (const tool of ['Ratios', 'Curva y tabla', 'General']) {
      await panel.getByRole('button', { name:tool, exact:true }).click();
      for (const expanded of [true, false]) {
        if (await form.evaluate(el => el.classList.contains('ExpandedForm')) !== expanded) {
          await toggle.evaluate(el => el.click());
        }
        const detail = `${tool}, formulario ${expanded ? 'desplegado' : 'plegado'}`;
        const measure = () => {
          const panel = document.querySelector('#ct-free-settings-panel').getBoundingClientRect();
          const form = document.querySelector('#MiniOrderForm').getBoundingClientRect();
          const tools = document.querySelector('#ToolPanel').getBoundingClientRect();
          return { bottomGap:form.top - panel.bottom, rightGap:tools.left - panel.right, formHeight:form.height };
        };
        const formHeight = expanded ? 130 : 64;
        await page.waitForFunction(expected => {
          const panel = document.querySelector('#ct-free-settings-panel').getBoundingClientRect();
          const form = document.querySelector('#MiniOrderForm').getBoundingClientRect();
          const tools = document.querySelector('#ToolPanel').getBoundingClientRect();
          return form.height === expected && Math.abs(form.top - panel.bottom) <= 1 && Math.abs(tools.left - panel.right) <= 1;
        }, formHeight, { timeout:1500 }).catch(async () => {
          throw Error(`${detail}: ${JSON.stringify(await page.evaluate(measure))}`);
        });
        cases.push({ id:'TH-panel', status:'PASS', detail });
      }
    }
  } else if (group === 'theme-controls') {
    const preset = page.locator('#MiniOrderForm .ButtonPreset').first();
    const rest = await contrast('TH-01', 'Preset del ticket', preset);
    await preset.hover();
    const hovered = await contrast('TH-15', 'Preset al pasar el mouse', preset, { minimum: rest.ratio });
    if (rest.alpha !== 0 || hovered.alpha <= 0 || hovered.alpha >= 1 || hovered.border === rest.border) {
      throw Error('Preset hover must add a translucent tint and change the border');
    }
    await page.mouse.move(2, 2);
    await contrast('TH-02', 'Autocompletar del ticket', page.locator('#MiniOrderForm .instrument-autocomplete label'));
    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
    const panel = page.locator(`#ct-free-settings-panel[data-color-scheme="${theme}"]`);
    await panel.waitFor({ state: 'visible' });
    await contrast('TH-03', 'Encabezado de Configuración', panel.locator('h1'));
    await contrast('TH-04', 'Pestaña Ratios seleccionada al abrir', panel.getByRole('button', { name: 'Ratios', exact: true, pressed: true }));
    const shortcutIcons = [
      ['Ratios', ['green', 'red']], ['Curva y tabla', ['axis', 'cyan']],
      ['Simulador de opciones', ['axis', 'red', 'green', 'red']],
      ['P/L de hoy', ['axis', 'green', 'red']],
      ['Mapa de la rueda', ['green', 'red']],
    ];
    const menuIcons = [...shortcutIcons,
      ['Cantidades rápidas', ['gold']], ['General', ['violet']],
    ];
    const checkPalette = async (name, icon, tones, id = 'TH-36') => {
      const colorsShown = await iconContrast(id, name, icon);
      if (JSON.stringify(colorsShown.map(result => result.text)) !== JSON.stringify(tones.map(tone => colors[tone]))) {
        throw Error(`Paleta inesperada para ${name} en ${theme}`);
      }
    };
    await panel.getByRole('button', { name: 'General', exact: true }).click();
    for (const [name, tones] of menuIcons) {
      const tab = panel.getByRole('button', { name, exact: true });
      const icon = tab.locator('svg.ct-tool-icon');
      if (name !== 'General') await checkPalette(name, icon, tones);
      else await iconContrast('TH-36', `${name} seleccionado`, icon);
    }
    await panel.getByRole('button', { name: 'Ratios', exact: true }).click();
    await checkPalette('General en reposo', panel.getByRole('button', { name: 'General', exact: true }).locator('svg.ct-tool-icon'), ['violet']);
    await iconContrast('TH-36', 'Ratios seleccionado', panel.getByRole('button', { name: 'Ratios', exact: true }).locator('svg.ct-tool-icon'));
    await panel.getByRole('button', { name: 'P/L de hoy', exact: true }).click();
    await iconContrast('TH-36', 'P/L de hoy seleccionado', panel.getByRole('button', { name: 'P/L de hoy', exact: true, pressed: true }).locator('svg.ct-tool-icon'));
    await panel.getByRole('button', { name: 'Simulador de opciones' }).click();
    await iconContrast('TH-36', 'Butterfly seleccionado', panel.getByRole('button', { name: 'Simulador de opciones' }).locator('svg.ct-tool-icon'));
    await panel.getByRole('tab', { name: 'Entre bases', exact: true }).click();
    const notice = panel.getByRole('tabpanel', { name: 'Entre bases' }).getByRole('status');
    await contrast('TH-bases-access', 'Título del aviso de Cocos Pro', notice.locator('strong'));
    await contrast('TH-bases-access', 'Texto del aviso de Cocos Pro', notice.locator('p'));
    await contrast('TH-bases-access', 'Borde del aviso de Cocos Pro', notice, { foreground: 'border-inline-start-color', minimum: 3 });
    await iconContrast('TH-bases-access', 'Ícono del aviso de Cocos Pro', notice.locator('svg'));
    await panel.getByRole('tab', { name: 'Armado', exact: true }).click();
    await contrast('TH-05', 'Un encabezado de la cadena de opciones', panel.locator('.ct-sim th').first());
    await panel.getByRole('button', { name: 'Configurar cadena de opciones' }).click();
    const greekSource = panel.getByLabel('Fuente de Gamma, Theta y Vega', { exact: true });
    await page.keyboard.press('Tab');
    await greekSource.focus();
    if (!await greekSource.evaluate(el => el === document.activeElement && el.matches(':focus-visible'))) {
      throw Error('El selector de fuente de griegas debe conservar el foco visible del teclado.');
    }
    await contrast('TH-05-greeks', 'Selector de fuente de griegas', greekSource);
    await page.evaluate(() => {
      const storage = chrome.storage.local;
      const original = storage.set.bind(storage);
      const waiting = new Promise(resolve => { window.releaseGreekSourceSave = resolve; });
      storage.set = async values => {
        if (Object.hasOwn(values, 'OptionsSimulatorNativeGreeks:' + location.origin)) {
          await waiting;
          storage.set = original;
        }
        return original(values);
      };
    });
    try {
      await greekSource.press('End');
      await panel.locator('.ct-opt-greek-source select[aria-disabled="true"]').waitFor();
      if (!await greekSource.evaluate(el => el === document.activeElement && el.matches(':focus-visible') && !el.disabled)) {
        throw Error('El selector de griegas perdió el foco durante el guardado.');
      }
    } finally {
      await page.evaluate(() => window.releaseGreekSourceSave());
    }
    await panel.locator('.ct-opt-greek-source select:not([aria-disabled])').waitFor();
    if (!await greekSource.evaluate(el => el === document.activeElement && el.value === 'matriz')) {
      throw Error('El selector debe conservar el foco al confirmar la fuente Matriz.');
    }
    cases.push({ id: 'TH-05-greeks', status: 'PASS', detail: 'Foco de teclado durante y después del guardado de la fuente.' });
    await panel.getByRole('button', { name: 'Listo', exact: true }).press('Enter');
    await contrast('TH-05-greeks', 'Celda sin griega de Matriz', panel.locator('td[aria-label^="Theta de Matriz DEMO"]').first());
    const quotes = panel.getByRole('button', { name: 'Cotizaciones', exact: true });
    const position = panel.getByRole('button', { name: 'Posición actual', exact: true });
    await iconContrast('TH-37', 'Cotizaciones seleccionada', quotes.locator('svg'));
    await position.click();
    await iconContrast('TH-37', 'Posición actual seleccionada', panel.getByRole('button', { name: 'Posición actual', pressed: true }).locator('svg'));
    await quotes.click();
    await panel.getByRole('button', { name: 'Elegir estrategia', exact: true }).click();
    const closeStrategy = panel.getByRole('button', { name: 'Cerrar selector de estrategias' });
    await checkPalette('Cerrar selector de estrategias', closeStrategy.locator('svg'), ['red'], 'TH-37');
    await closeStrategy.click();
    const analysisTab = panel.getByRole('tab', { name: 'Análisis', exact: true });
    await analysisTab.click();
    await iconContrast('TH-37', 'Análisis seleccionado', analysisTab.locator('svg'));
    await panel.getByRole('tab', { name: 'Armado', exact: true }).click();
    await panel.getByRole('button', { name: 'Cantidades rápidas' }).click();
    await iconContrast('TH-36', 'Cantidades rápidas seleccionada', panel.getByRole('button', { name: 'Cantidades rápidas', pressed: true }).locator('svg.ct-tool-icon'));
    await contrast('TH-06', 'Instrumento del editor de presets', panel.locator('#selected-instrument'));
    if (await panel.locator('.ct-sync-snapshot').count()) throw Error('Cantidades rápidas no debe mostrar controles de copia');
    const general = panel.getByRole('button', { name: 'General', exact: true });
    const chromeCopies = panel.getByRole('region', { name: 'Copias en Chrome' });
    await general.click();
    const feeSection = panel.getByRole('region', { name: 'Comisiones por broker' });
    await contrast('TH-44', 'Comisión por opciones', feeSection.getByRole('textbox', { name: /Opciones/ }));
    const optionFee = feeSection.getByRole('textbox', { name: /Opciones/ });
    const originalFee = await optionFee.inputValue();
    await optionFee.fill('-1');
    await feeSection.getByRole('alert').waitFor();
    if (await feeSection.getByRole('button', { name: 'Guardar comisiones' }).isEnabled()) throw Error('Comisión negativa aceptada');
    await optionFee.fill(originalFee);
    const prefsSync = chromeCopies.locator('.ct-sync-snapshot').filter({ hasText: 'Copia de preferencias en Chrome' });
    const monitorSync = chromeCopies.locator('.ct-sync-snapshot').filter({ hasText: 'Copia de pares del Monitor en Chrome' });
    const operationsSync = chromeCopies.locator('.ct-sync-snapshot').filter({ hasText: 'Copia de operaciones abiertas de Ratios en Chrome' });
    const hostCopyStyles = await page.addStyleTag({ content: `
      body .ct-general-sync h2 { color: #000; }
      body .ct-general-sync button { background: #eee; color: #ececec; }
    ` });
    await contrast('TH-40', 'Título Copias en Chrome con estilos del sitio', chromeCopies.getByRole('heading', { name: 'Copias en Chrome' }));
    await contrast('TH-40', 'Control de copia de preferencias', prefsSync.locator('summary'));
    await prefsSync.locator('summary').press('Enter');
    await monitorSync.locator('summary').press('Enter');
    await contrast('TH-44', 'Control de copia de operaciones en General', operationsSync.locator('summary'));
    await operationsSync.locator('summary').press('Enter');
    for (const [label, copy] of [['Preferencias', prefsSync], ['Monitor', monitorSync], ['Operaciones', operationsSync]]) {
      const saveCopy = copy.getByRole('button', { name: 'Guardar en Chrome', exact: true });
      const restoreCopy = copy.getByRole('button', { name: 'Recuperar de Chrome', exact: true });
      for (const [action, control] of [['Guardar', saveCopy], ['Recuperar', restoreCopy]]) {
        if (!(await control.isEnabled())) throw Error(`${label}: ${action} debe estar habilitado`);
        await contrast('TH-40', `${label}: ${action} con estilos del sitio`, control);
        await iconContrast('TH-40', `${label}: icono de ${action}`, control.locator('svg[aria-hidden="true"]'));
        await control.hover();
        await contrast('TH-40', `${label}: ${action} al pasar el puntero`, control);
      }
      const arrow = control => control.locator('svg path').last().getAttribute('d');
      if (await arrow(saveCopy) === await arrow(restoreCopy)) throw Error(`${label}: las flechas deben distinguir las dos acciones`);
    }
    const prefsSave = prefsSync.getByRole('button', { name: 'Guardar en Chrome', exact: true });
    await prefsSync.locator('summary').focus();
    await page.keyboard.press('Tab');
    if (!await prefsSave.evaluate(button => button.matches(':focus-visible') && getComputedStyle(button).outlineStyle !== 'none')) {
      throw Error('Guardar en Chrome debe ser enfocable con teclado');
    }
    await contrast('TH-40', 'Contorno de foco de Guardar en Chrome', prefsSave, { foreground: 'outline-color', minimum: 3 });
    await prefsSave.evaluate(button => { button.disabled = true; });
    await contrast('TH-40', 'Guardar en Chrome deshabilitado', prefsSave);
    await prefsSave.evaluate(button => { button.disabled = false; });
    const previousViewport = page.viewportSize();
    await page.setViewportSize({ width: 420, height: 900 });
    if (!await chromeCopies.locator('.ct-sync-actions').evaluateAll(rows => rows.every(row =>
      row.scrollWidth <= row.clientWidth + 1 && [...row.querySelectorAll('button')].every(button => button.scrollWidth <= button.clientWidth + 1)))) {
      throw Error('Los botones de copia deben caber completos a 420 px');
    }
    cases.push({ id: 'TH-40', status: 'PASS', detail: 'Las filas de acciones caben a 420 px' });
    await page.setViewportSize(previousViewport);
    await monitorSync.locator('summary').click();
    await operationsSync.locator('summary').click();
    await hostCopyStyles.evaluate(style => style.remove());
    await prefsSync.getByRole('button', { name: 'Guardar en Chrome' }).evaluate(button => button.click());
    if (await prefsSync.getByRole('button', { name: 'Confirmar guardado' }).count()) {
      throw Error('Un clic sintético no puede iniciar la copia');
    }
    await prefsSync.getByRole('button', { name: 'Recuperar de Chrome' }).click();
    await prefsSync.getByRole('button', { name: 'Confirmar recuperación' }).press('Enter');
    await contrast('TH-41', 'Aviso de copia inexistente', prefsSync.getByRole('alert'));
    await page.evaluate(() => chrome.storage.local.set({ OptionsOperationsDateLocale: 'en-US' }));
    await prefsSync.getByRole('button', { name: 'Guardar en Chrome' }).click();
    await contrast('TH-42', 'Botón Confirmar guardado', prefsSync.getByRole('button', { name: 'Confirmar guardado' }));
    await contrast('TH-42', 'Botón Cancelar la copia', prefsSync.getByRole('button', { name: 'Cancelar' }));
    await prefsSync.getByRole('button', { name: 'Confirmar guardado' }).click();
    await contrast('TH-42', 'Confirmación de copia de preferencias', prefsSync.getByRole('status'));
    await page.evaluate(() => chrome.storage.local.set({ OptionsOperationsDateLocale: 'es-AR' }));
    await prefsSync.getByRole('button', { name: 'Recuperar de Chrome' }).click();
    await prefsSync.getByRole('button', { name: 'Cancelar' }).click();
    const format = () => page.evaluate(async () => (await chrome.storage.local.get('OptionsOperationsDateLocale')).OptionsOperationsDateLocale);
    if (await format() !== 'es-AR') throw Error('Cancelar debe dejar el formato local intacto');
    await prefsSync.getByRole('button', { name: 'Recuperar de Chrome' }).click();
    await prefsSync.getByRole('button', { name: 'Confirmar recuperación' }).click();
    await prefsSync.getByRole('status').filter({ hasText: 'Copia recuperada' }).waitFor();
    if (await format() !== 'en-US') throw Error('La recuperación debe actualizar el formato de fecha');
    await page.evaluate(() => chrome.storage.local.remove('OptionsOperationsDateLocale'));
    await panel.getByRole('button', { name: 'Cantidades rápidas', exact: true }).click();
    const footer = panel.locator('.options-footer');
    const restore = footer.getByRole('button', { name: 'Restablecer valores' });
    const discard = footer.getByRole('button', { name: 'Descartar cambios' });
    const save = footer.getByRole('button', { name: 'Guardar cambios' });
    await restore.click();
    const status = footer.getByRole('status').filter({ hasText: 'Valores por defecto cargados' });
    await contrast('TH-06', 'Estado del editor de presets', status);
    const boxes = await Promise.all([restore, discard, save, status].map(control => control.boundingBox()));
    const gap = await footer.evaluate(element => parseFloat(getComputedStyle(element).columnGap));
    if (boxes.some((box, i) => {
      if (!i) return false;
      const previous = boxes[i - 1];
      const distance = box.x - (previous.x + previous.width);
      return distance < -1 || distance > gap + 1 || box.y >= previous.y + previous.height;
    })) throw Error('Restablecer, Descartar, Guardar y el estado deben quedar juntos en ese orden');
    await discard.click();
    const tickerHeading = panel.locator('#selected-instrument');
    const ticker = (await tickerHeading.textContent()).trim();
    await checkPalette('Agregar instrumento', panel.getByRole('button', { name: 'Agregar instrumento', exact: true }).locator('svg'), ['green'], 'TH-37');
    const editPreset = panel.getByRole('button', { name: `Editar preset 1 de ${ticker}`, exact: true });
    await checkPalette('Editar preset', editPreset.locator('svg'), ['gold'], 'TH-37');
    await editPreset.click();
    const finishPreset = panel.getByRole('button', { name: `Terminar edición del preset 1 de ${ticker}`, exact: true });
    await checkPalette('Confirmar edición de preset', finishPreset.locator('svg'), ['green'], 'TH-37');
    await finishPreset.click();
    const removeLabel = `Quitar instrumento ${ticker}`;
    const removeInstrument = panel.getByRole('button', { name: removeLabel, exact: true });
    const removeIcon = removeInstrument.locator('svg[aria-hidden="true"]');
    await iconContrast('TH-35', 'Icono para quitar el instrumento', removeIcon);
    const [tickerBox, removeBox] = await Promise.all([tickerHeading.boundingBox(), removeInstrument.boundingBox()]);
    const tickerGap = removeBox.x - (tickerBox.x + tickerBox.width);
    if (Math.abs(tickerGap - 8) > 1 || Math.abs(tickerBox.y + tickerBox.height / 2 - removeBox.y - removeBox.height / 2) > 1 ||
        (await removeInstrument.textContent()).trim() || await removeInstrument.getAttribute('title') !== removeLabel) {
      throw Error('La papelera debe estar alineada junto al ticker y tener un nombre accesible con el instrumento');
    }
    await removeInstrument.hover();
    await iconContrast('TH-35', 'Icono para quitar al pasar el puntero', removeIcon);
    await removeInstrument.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    if (!await removeInstrument.evaluate(button => button === document.activeElement && button.matches(':focus-visible'))) {
      throw Error('El botón para quitar instrumento debe mostrar el foco de teclado');
    }
    const configured = panel.getByRole('navigation', { name: 'Instrumentos configurados' });
    const listedTicker = configured.getByText(ticker, { exact: true });
    await removeInstrument.press('Enter');
    await listedTicker.waitFor({ state: 'hidden' });
    await discard.click();
    await listedTicker.waitFor({ state: 'visible' });
    cases.push({ id: 'TH-35', status: 'PASS', detail: 'Papelera junto al ticker, nombre accesible, foco y descarte de la eliminación' });
    await panel.getByRole('button', { name: 'Simulador de opciones' }).click();
    const operationsTab = panel.getByRole('tab', { name: 'Operaciones', exact: true });
    await checkPalette('Operaciones dentro del simulador', operationsTab.locator('svg'), ['muted', 'blue', 'blue']);
    await operationsTab.click();
    await contrast('TH-36', 'Pestaña Operaciones seleccionada', operationsTab);
    await iconContrast('TH-36', 'Ícono de Operaciones seleccionado', operationsTab.locator('svg'));
    await contrast('TH-07', 'Encabezado de una ejecución', panel.locator('.ct-operations-group h3').first());
    await contrast('TH-07', 'Formato de números', panel.locator('.ct-sim-topbar').getByRole('combobox', { name: 'Formato de números' }));
    await contrast('TH-07', 'Formato de fecha', panel.locator('.ct-sim-topbar').getByRole('combobox', { name: 'Formato de fecha' }));
    await checkPalette('Copiar dentro de Operaciones', panel.locator('.ct-operations-copy-button:enabled svg').first(), ['muted', 'blue', 'blue']);
    await checkPalette('Actualizar dentro de Operaciones', panel.getByRole('button', { name: 'Actualizar desde Matriz' }).locator('svg'), ['cyan']);
    await page.evaluate(() => {
      const catalog = window.mainStore.securityStore;
      catalog.securities = [...catalog.underlyingsForMatrix, ...catalog.options];
    });
    await panel.getByRole('button', { name: 'Ratios', exact: true }).click();
    const readyMonitor = panel.locator('.ro-monitor-toolbar button.ro-primary:enabled');
    // Wait for the account-backed Monitor before seeding its stored pairs.
    await readyMonitor.waitFor();
    const deviationSort = panel.getByRole('button', { name: 'Ordenar por Desvío', exact: true });
    const absoluteSort = deviationSort.locator('..').and(page.locator('th[aria-sort="other"]'));
    await absoluteSort.waitFor();
    await deviationSort.and(panel.locator('button:enabled')).waitFor();
    await page.evaluate(() => {
      const storage = chrome.storage.local;
      const set = storage.set;
      storage.set = async values => {
        if (Object.keys(values).some(key => key.startsWith('RatioMonitorSortV1:'))) {
          storage.set = set;
          throw Error('Falla simulada de guardado');
        }
        return set.call(storage, values);
      };
    });
    await deviationSort.press('Enter');
    await contrast('TH-45', 'Error al guardar el orden del Monitor',
      panel.getByRole('alert').filter({ hasText: 'No se pudo guardar el orden del Monitor' }));
    await absoluteSort.waitFor();
    if (await panel.locator('.ct-sync-snapshot').count()) throw Error('Ratios no debe mostrar controles de copia');
    const saltKey = 'OptionsPositionSaltV1:' + new URL(page.url()).origin;
    await page.waitForFunction(async key => !!(await chrome.storage.local.get(key))[key], saltKey);
    const storedWatch = await page.evaluate(async key => {
      const salt = (await chrome.storage.local.get(key))[key];
      const active = window.mainStore.profileStore.activeAccount;
      const bytes = new TextEncoder().encode(JSON.stringify([salt, location.origin, active]));
      const digest = await crypto.subtle.digest('SHA-256', bytes);
      const scope = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
      const watchKey = 'RatioOperationsV1:' + scope;
      const instrument = symbol => ({ id: symbol, symbol, market: 'bm', currency: 'ARS', settlement: '2', cfi: 'ESXXXX', quantityUnit: 'nominales' });
      const a = instrument('SYNTH-A'), b = instrument('SYNTH-B'), c = { ...instrument('SYNTH-C'), priceFactor: 100 };
      const group = { id: crypto.randomUUID(), name: 'Bonos simulados' };
      const watch = [{ id: 'second', a, b, c, groupId: group.id }, { id: 'first', a: b, b: a }];
      await chrome.storage.local.set({ [watchKey]: {
        schema: 2, revision: "", watchDefaults: 1, watch, watchGroups: [group], operations: [],
      } });
      return { watchKey, rowIds: watch.map(pair => pair.id), group };
    }, saltKey);
    const groupFilter = panel.getByRole('group', { name: 'Filtrar ratios por grupo' });
    await groupFilter.getByRole('button', { name: 'Todos 2', exact: true }).waitFor();
    await general.click();
    await contrast('TH-43', 'Control de copia del Monitor en General', monitorSync.locator('summary'));
    await monitorSync.locator('summary').click();
    await monitorSync.getByRole('button', { name: 'Guardar en Chrome' }).click();
    await monitorSync.getByRole('button', { name: 'Confirmar guardado' }).click();
    await monitorSync.getByRole('status').filter({ hasText: 'Copia guardada' }).waitFor();
    const { watchKey } = storedWatch;
    await monitorSync.getByRole('button', { name: 'Guardar en Chrome' }).click();
    const confirmSave = monitorSync.getByRole('button', { name: 'Confirmar guardado' });
    await confirmSave.waitFor();
    await page.evaluate(key => chrome.storage.local.remove(key), watchKey);
    await confirmSave.click();
    await monitorSync.getByRole('alert').filter({ hasText: 'El registro local del Monitor ya no está disponible' }).waitFor();
    await page.evaluate(() => {
      window.ctMonitorCopySalts = [];
      window.addEventListener('message', event => {
        if (event.data?.kind === 'request' && event.data.method === 'ratioContext') {
          window.ctMonitorCopySalts.push(event.data.params.storageSalt);
        }
      });
    });
    await monitorSync.getByRole('button', { name: 'Recuperar de Chrome' }).click();
    const confirmMonitor = monitorSync.getByRole('button', { name: 'Confirmar recuperación' });
    await confirmMonitor.waitFor();
    const originalAccount = await page.evaluate(() => {
      const profile = window.mainStore.profileStore;
      const account = profile.activeAccount;
      profile.activeAccount = 'fixture-other-monitor-account';
      return account;
    });
    await confirmMonitor.click();
    await monitorSync.getByRole('alert').filter({ hasText: 'Cambió la cuenta o conexión de Matriz' }).waitFor();
    await page.evaluate(account => { window.mainStore.profileStore.activeAccount = account; }, originalAccount);
    if (await page.evaluate(async key => (await chrome.storage.local.get(key))[key] !== undefined, watchKey)) {
      throw Error('Una confirmación de otra cuenta no debe recuperar el Monitor');
    }
    await monitorSync.getByRole('button', { name: 'Recuperar de Chrome' }).click();
    await confirmMonitor.click();
    await monitorSync.getByRole('status').filter({ hasText: 'Copia recuperada' }).waitFor();
    const hiddenSeed = await page.evaluate(async () => {
      const seed = (await chrome.storage.sync.getKeys()).find(key => key.startsWith('ChuchoTrizSyncV1:ratioSeed:'))?.split(':').at(-1);
      return !!seed && window.ctMonitorCopySalts.length > 0 && !window.ctMonitorCopySalts.includes(seed);
    });
    if (!hiddenSeed) throw Error('La recuperación no debe revelar la semilla de Chrome al lector de Matriz');
    const restored = await page.evaluate(async key => {
      const { watch, watchGroups } = (await chrome.storage.local.get(key))[key];
      return { rowIds: watch.map(pair => pair.id), group: watchGroups[0], groupId: watch[0].groupId };
    }, watchKey);
    if (JSON.stringify(restored.rowIds) !== JSON.stringify(storedWatch.rowIds)) throw Error('La recuperación debe respetar el orden de los pares');
    if (restored.group?.name !== storedWatch.group.name || restored.groupId !== storedWatch.group.id ||
        restored.group.id !== storedWatch.group.id) throw Error('La recuperación debe restablecer los grupos y la pertenencia de los pares');
    await panel.getByRole('button', { name: 'Ratios', exact: true }).click();
    await groupFilter.getByRole('button', { name: 'Bonos simulados 1', exact: true }).click();
    await groupFilter.getByRole('button', { name: 'Todos 2', exact: true }).click();
    cases.push({ id: 'TH-43', status: 'PASS', detail: 'Copia de un registro anterior, rechazo al cambiar de cuenta y restauración del orden y los grupos' });

    const operationsFixture = await page.evaluate(async key => {
      const book = (await chrome.storage.local.get(key))[key];
      const { a, b } = book.watch[0];
      const openedAt = '2026-01-01T13:00:00.000Z', at = '2026-01-02T13:00:00.000Z';
      const leg = (instrument, side, closedQuantity) => ({
        instrument, side, quantity: 10, entry: 100, factor: 1, step: 1, ddmm: 0,
        exits: closedQuantity ? [{ quantity: closedQuantity, price: 102, at, closeId: 'fixture-close' }] : [],
      });
      const operation = (id, closedQuantity) => ({
        id, openedAt, direction: 1, commission: .3, fx: 1, targetRatio: 1.05,
        legs: [leg(a, 1, closedQuantity), leg(b, -1, closedQuantity)],
      });
      const partial = operation('partial-source', 5);
      await chrome.storage.local.set({ [key]: { ...book, revision: crypto.randomUUID(),
        operations: [partial, operation('later-closed', 0), operation('closed-source', 10)],
      } });
      return { partial, closed: operation('later-closed', 10), existing: operation('local-open', 0) };
    }, watchKey);
    await general.click();
    await operationsSync.locator('summary').press('Enter');
    await operationsSync.getByRole('button', { name: 'Guardar en Chrome' }).click();
    const confirmOperationsSave = operationsSync.getByRole('button', { name: 'Confirmar guardado' });
    await contrast('TH-44', 'Confirmación de guardado de operaciones', confirmOperationsSave);
    await confirmOperationsSave.click();
    await contrast('TH-44', 'Resultado del guardado de operaciones', operationsSync.getByRole('status').filter({ hasText: 'Copia guardada' }));

    await page.evaluate(async ({ key, closed, existing }) => {
      const book = (await chrome.storage.local.get(key))[key];
      await chrome.storage.local.set({ [key]: { ...book, revision: crypto.randomUUID(), operations: [closed, existing] } });
    }, { key: watchKey, ...operationsFixture });
    const restoreOperations = operationsSync.getByRole('button', { name: 'Recuperar de Chrome' });
    const confirmOperationsRestore = operationsSync.getByRole('button', { name: 'Confirmar recuperación' });
    await restoreOperations.click();
    await contrast('TH-44', 'Aviso de recuperación de operaciones', operationsSync.getByText('Vas a agregar las operaciones', { exact: false }));
    await page.evaluate(async key => {
      const book = (await chrome.storage.local.get(key))[key];
      await chrome.storage.local.set({ [key]: { ...book, revision: crypto.randomUUID() } });
    }, watchKey);
    await confirmOperationsRestore.click();
    await contrast('TH-44', 'Error por actualización concurrente', operationsSync.getByRole('alert').filter({ hasText: 'Otra pestaña actualizó' }));

    await restoreOperations.click();
    await confirmOperationsRestore.click();
    await contrast('TH-44', 'Resultado de la recuperación de operaciones',
      operationsSync.getByRole('status').filter({ hasText: 'Se recuperó 1 operación abierta' }));
    const operationsRestored = await page.evaluate(async key => (await chrome.storage.local.get(key))[key], watchKey);
    const { partial, closed, existing } = operationsFixture;
    const expectedOperations = [closed, existing, partial];
    if (JSON.stringify(operationsRestored.operations) !== JSON.stringify(expectedOperations) ||
        operationsRestored.watch.map(pair => pair.id).join() !== storedWatch.rowIds.join() ||
        operationsRestored.watchGroups[0]?.id !== storedWatch.group.id) {
      throw Error('La recuperación debe agregar la operación parcial y conservar las operaciones y los pares locales');
    }
    await restoreOperations.click();
    await confirmOperationsRestore.click();
    await operationsSync.getByRole('status').filter({ hasText: 'La copia no agregó operaciones' }).waitFor();
    if (await page.evaluate(async key => (await chrome.storage.local.get(key))[key].revision, watchKey) !== operationsRestored.revision) {
      throw Error('La recuperación repetida debe conservar la revisión del registro');
    }
    await restoreOperations.click();
    await confirmOperationsRestore.waitFor();
    await page.evaluate(async key => {
      const book = (await chrome.storage.local.get(key))[key];
      await chrome.storage.local.set({ [key]: { ...book, revision: crypto.randomUUID(),
        operations: book.operations.filter(operation => operation.id !== 'partial-source') } });
    }, watchKey);
    await confirmOperationsRestore.click();
    await operationsSync.getByRole('alert').filter({ hasText: 'Otra pestaña actualizó' }).waitFor();
    await restoreOperations.click();
    await confirmOperationsRestore.click();
    await operationsSync.getByRole('status').filter({ hasText: 'Se recuperó 1 operación abierta' }).waitFor();
    await panel.getByRole('button', { name: 'Ratios', exact: true }).click();
    await panel.getByRole('button', { name: '3 · Operaciones abiertas (2)', exact: true }).waitFor();
    await page.evaluate(async key => {
      const book = (await chrome.storage.local.get(key))[key];
      await chrome.storage.local.set({ [key]: { ...book, revision: crypto.randomUUID(), operations: [] } });
    }, watchKey);
    cases.push({ id: 'TH-44', status: 'PASS', detail: 'Recuperación de una operación parcial, conservación de registros locales y repetición sin duplicados' });
    const ratioSteps = panel.getByRole('navigation', { name: 'Pasos de ratios' });
    await contrast('TH-08', 'Pestaña Monitor seleccionada', ratioSteps.getByRole('button', { name: '1 · Monitor', exact: true, pressed: true }));
    if (!await ratioSteps.evaluate(nav => nav === nav.parentElement.firstElementChild)) {
      throw Error('El panel de Ratios debe empezar con la navegación');
    }
    const addRatio = panel.getByRole('button', { name: 'Agregar ratio', exact: true });
    await readyMonitor.waitFor();
    await contrast('TH-31', 'Agregar ratio arriba de la grilla', addRatio);
    await iconContrast('TH-31', 'Icono de Agregar ratio', addRatio.locator('svg'));
    const columns = panel.getByRole('button', { name: 'Configurar Monitor', exact: true });
    await iconContrast('TH-31', 'Engranaje de columnas del Monitor', columns.locator('svg'));
    const gearPlacement = await columns.evaluate(button => {
      const header = button.closest('th');
      const sort = header?.querySelector('.ro-sort-button');
      return header === header?.closest('tr').firstElementChild && sort && button.getBoundingClientRect().right <= sort.getBoundingClientRect().left;
    });
    if (!gearPlacement) throw Error('El engranaje debe quedar a la izquierda de Par A/B en el primer encabezado');
    await columns.press('Enter');
    const columnsMenu = panel.getByRole('dialog', { name: 'Configurar Monitor', exact: true });
    await contrast('TH-31', 'Opción Último A del menú de columnas', columnsMenu.locator('label').filter({ hasText: 'Último A' }));
    const menuBox = await columnsMenu.boundingBox(), gearBox = await columns.boundingBox();
    if (!menuBox || !gearBox || Math.abs(menuBox.x - gearBox.x) > 2 || Math.abs(menuBox.y - gearBox.y - gearBox.height - 4) > 2) {
      throw Error('El menú debe abrirse debajo del engranaje y alineado a la izquierda');
    }
    await page.keyboard.press('Escape');
    await columnsMenu.waitFor({ state: 'hidden' });
    await addRatio.click();
    const pairDialog = panel.getByRole('dialog', { name: 'Nuevo ratio', exact: true });
    await contrast('TH-31', 'Título del diálogo Nuevo ratio', pairDialog.getByRole('heading'));
    await contrast('TH-31', 'Agregar referencia C en el diálogo', pairDialog.locator('.ro-compare'));
    await contrast('TH-31', 'Cancelar en el diálogo', pairDialog.getByRole('button', { name: 'Cancelar' }));
    await pairDialog.getByRole('button', { name: 'Cancelar' }).click();

    const ratioStepNames = ['2 · Abrir operación de ratio', '3 · Operaciones abiertas (0)', '1 · Monitor'];
    for (const name of ratioStepNames) {
      const step = ratioSteps.getByRole('button', { name, exact: true, pressed: false });
      const icon = step.locator('svg[aria-hidden="true"][focusable="false"]');
      await iconContrast('TH-32', `Icono de ${name} en reposo`, icon);
      await step.press('Enter');
      const selected = ratioSteps.getByRole('button', { name, exact: true, pressed: true });
      if (!await selected.evaluate(button => button.matches(':focus-visible'))) throw Error(`Se perdió el foco de ${name}`);
      await iconContrast('TH-32', `Icono de ${name} seleccionado`, selected.locator('svg'));
    }
    const viewport = page.viewportSize();
    await page.setViewportSize({ ...viewport, width: 420 });
    // The settings panel recomputes its right edge on the frame following resize.
    await page.waitForFunction(() => document.querySelector('#ct-free-settings-panel')?.getBoundingClientRect().right === innerWidth);
    const stepsFit = await ratioSteps.evaluate(nav => {
      const bounds = nav.getBoundingClientRect();
      return [...nav.querySelectorAll('button')].every(button => {
        const { left, right } = button.getBoundingClientRect();
        const icon = button.querySelector('svg').getBoundingClientRect();
        const label = button.querySelector('span').getBoundingClientRect();
        return left >= bounds.left && right <= bounds.right + 1 && icon.width >= 14 && icon.right < label.left && label.right <= right;
      });
    });
    await page.setViewportSize(viewport);
    await page.waitForFunction(() => {
      const panelRight = document.querySelector('#ct-free-settings-panel').getBoundingClientRect().right;
      return panelRight === document.querySelector('#ToolPanel').getBoundingClientRect().left;
    });
    if (!stepsFit) throw Error('Los iconos y las etiquetas de Ratios deben entrar a 420 px');
    cases.push({ id: 'TH-32', status: 'PASS', detail: 'Iconos y etiquetas de las tres pestañas de Ratios alineados a 420 px' });

    const menu = page.getByRole('link', { name: 'Configuración (ChuchoTriz)' });
    const generalTab = panel.getByRole('button', { name: 'General', exact: true });
    const preference = panel.getByRole('checkbox', { name: 'Mostrar herramientas en la barra izquierda' });
    const sidebarPreference = panel.locator('.ct-general-preference').filter({
      has: page.getByRole('checkbox', { name: 'Mostrar herramientas en la barra izquierda' }),
    });
    const rail = page.locator('.DirectAccessBar');
    const shortcuts = rail.locator('.ct-free-tool-shortcut');
    await generalTab.click();
    await contrast('TH-25', 'Preferencia de la barra izquierda', sidebarPreference.locator('label'));
    if (await preference.isChecked() || await shortcuts.count() !== 0) throw Error('El modo inicial debe agrupar las herramientas');
    await page.evaluate(() => {
      const save = chrome.storage.local.set;
      chrome.storage.local.set = async () => {
        chrome.storage.local.set = save;
        throw Error('Simulated storage failure');
      };
    });
    await preference.click();
    const error = sidebarPreference.getByRole('alert');
    await contrast('TH-26', 'Error al guardar la preferencia', error);
    if (await preference.isChecked() || await shortcuts.count() !== 0) throw Error('Un error de guardado debe conservar el modo actual');
    await preference.check();
    await panel.getByRole('heading', { name: 'ChuchoTriz · Configuración', exact: true }).waitFor();
    const tabs = panel.locator('.ct-tools-tabs .ct-tool-icon-button');
    if (!await generalTab.evaluate(tab => tab.previousElementSibling?.textContent.trim() === 'Cantidades rápidas')) {
      throw Error('General debe quedar al lado de Cantidades rápidas');
    }
    await panel.getByRole('button', { name: 'Cantidades rápidas', exact: true }).click();
    const presetsTab = panel.getByRole('button', { name: 'Cantidades rápidas', exact: true, pressed: true });
    await contrast('TH-30', 'Pestaña Cantidades rápidas seleccionada en Configuración', presetsTab);
    const controls = await presetsTab.getAttribute('aria-controls');
    if (await tabs.count() !== 2 || await shortcuts.count() !== shortcutIcons.length
        || !await panel.locator(`[id="${controls}"]`).isVisible()) {
      throw Error('Configuración debe conservar Cantidades rápidas y General y mostrar todos los accesos independientes');
    }
    for (const [name, tones] of shortcutIcons) {
      await checkPalette(`${name} en la barra izquierda`, rail.getByRole('link', { name, exact: true }).locator('svg'), tones);
    }
    const targets = [
      ['Ratios', '.ro-steps'],
      ['Simulador de opciones', '.ct-sim th'],
      ['P/L de hoy', '.ct-pnl'],
    ];
    for (const [name, selector] of targets) {
      const button = rail.getByRole('link', { name, exact: true });
      await button.click();
      await panel.getByRole('heading', { name, exact: true }).waitFor();
      await panel.locator(selector).first().waitFor();
      if (name === 'Ratios') {
        await contrast('TH-08', 'Título Ratios del panel independiente', panel.getByRole('heading', { name, exact: true }));
        if (await panel.getByRole('heading', { name: 'Ratios · Long / Short', exact: true }).count()) {
          throw Error('El panel independiente de Ratios debe mostrar un solo título');
        }
      }
      if (await button.getAttribute('aria-expanded') !== 'true' || await menu.getAttribute('aria-expanded') !== 'false' || await tabs.count() !== 0) {
        throw Error(`La barra debe marcar únicamente el acceso activo de ${name}`);
      }
      if (name === 'P/L de hoy') {
        await iconContrast('TH-28', 'Icono activo de P/L de hoy', button.locator('svg'));
      }
    }
    const simulator = rail.getByRole('link', { name: 'Simulador de opciones', exact: true });
    await simulator.click();
    await operationsTab.click();
    await panel.locator('.ct-operations-group h3').first().waitFor();
    if (await rail.getByRole('link', { name: 'Operaciones de opciones', exact: true }).count() !== 0
      || await simulator.getAttribute('aria-current') !== 'page') {
      throw Error('Operaciones debe mantener seleccionado el acceso único al simulador');
    }
    await page.mouse.move(2, 2);
    await iconContrast('TH-28', 'Ícono activo del simulador en Operaciones', simulator.locator('svg'));
    await panel.getByRole('button', { name: 'Volver a Matriz' }).press('Escape');
    if (!await simulator.evaluate(button => button === document.activeElement)) throw Error('Escape debe devolver el foco al acceso del simulador');
    await page.reload();
    await simulator.waitFor();
    await menu.click();
    await panel.getByRole('heading', { name: 'ChuchoTriz · Configuración', exact: true }).waitFor();
    await presetsTab.waitFor();
    await generalTab.click();
    if (!await preference.isChecked()) throw Error('La preferencia debe conservarse al recargar');
    await panel.getByRole('button', { name: 'Volver a Matriz' }).click();
    await page.goto(new URL('#chuchotriz', page.url()).href);
    await panel.getByRole('heading', { name: 'ChuchoTriz · Configuración', exact: true }).waitFor();
    await generalTab.click();
    await preference.focus();
    await page.evaluate(() => chrome.storage.local.set({ ChuchoTrizSidebarShortcuts: false }));
    await panel.getByRole('button', { name: 'General', pressed: true }).waitFor();
    if (!await preference.evaluate(checkbox => checkbox === document.activeElement)) {
      throw Error('Un cambio recibido desde almacenamiento debe mantener el foco en el editor');
    }
    await preference.check();
    await simulator.waitFor();
    await rail.evaluate(element => { element.style.display = 'none'; });
    await panel.getByRole('button', { name: 'Ratios', exact: true }).waitFor();
    await generalTab.waitFor();
    await rail.evaluate(element => element.style.removeProperty('display'));
    await simulator.waitFor();
    await panel.getByRole('heading', { name: 'ChuchoTriz · Configuración', exact: true }).waitFor();
    await preference.uncheck();
    await panel.getByRole('button', { name: 'General', pressed: true }).waitFor();
    if (await shortcuts.count() !== 0) throw Error('Desactivar debe devolver las herramientas al menú');
    cases.push({ id: 'TH-29', status: 'PASS', detail: 'Seis accesos, foco, persistencia, pestaña General y regreso al menú agrupado' });

    const quickQuantities = panel.getByRole('checkbox', { name: 'Habilitar cantidades rápidas' });
    const quickPreference = panel.locator('.ct-general-preference').filter({
      has: page.getByRole('checkbox', { name: 'Habilitar cantidades rápidas' }),
    });
    const preferenceLabel = quickPreference.locator('label');
    const ticketPresets = page.locator('#MiniOrderForm #root-chuchotriz');
    const quantity = page.locator('#cantidad');
    const openQuickQuantities = async () => {
      await menu.click();
      await generalTab.click();
      await quickQuantities.and(panel.locator('input:enabled')).waitFor();
    };
    await contrast('TH-34', 'Cantidades rápidas activadas', preferenceLabel);
    await contrast('TH-34', 'Alcance del ajuste general', quickPreference.locator('p').first());
    if (!await quickQuantities.isChecked()) throw Error('Las cantidades rápidas deben iniciar activadas');
    const instrumentSettings = { InstrumentPresets: { AL30: [{ cantidad: 742, mostrar: 0 }] }, 'AutocompleteInstrument:AL30': true };
    await page.evaluate(values => chrome.storage.local.set(values), instrumentSettings);
    await page.getByRole('button', { name: '742', exact: true }).waitFor({ state: 'attached' });
    await page.evaluate(() => {
      const save = chrome.storage.local.set;
      chrome.storage.local.set = async value => {
        chrome.storage.local.set = save;
        if (value.QuickQuantitiesEnabled === false) throw Error('Simulated storage failure');
        return save(value);
      };
    });
    await quickQuantities.press('Space');
    await contrast('TH-34', 'Error al guardar el ajuste general', quickPreference.getByRole('alert'));
    if (!await quickQuantities.isChecked() || await ticketPresets.count() !== 1) throw Error('Un error debe conservar el ticket activo');
    await quantity.evaluate(input => { input.value = '25'; });
    await quickQuantities.press('Space');
    await ticketPresets.waitFor({ state: 'detached' });
    await contrast('TH-34', 'Cantidades rápidas desactivadas', preferenceLabel);
    if (await quickQuantities.isChecked() || await quantity.inputValue() !== '25' ||
        !await quickQuantities.evaluate(input => document.activeElement === input && input.matches(':focus-visible'))) {
      throw Error('Al apagar se deben mantener la cantidad y el foco del ajuste');
    }

    await page.reload();
    await openQuickQuantities();
    if (await quickQuantities.isChecked() || await ticketPresets.count()) throw Error('El ajuste apagado debe persistir al recargar');
    await panel.getByRole('button', { name: 'Volver a Matriz' }).click();
    await page.locator('#precio').focus();
    if (await quantity.inputValue()) throw Error('Autocompletar debe quedar apagado para todos los instrumentos');
    await quantity.fill('17');
    await openQuickQuantities();
    await quickQuantities.press('Space');
    await ticketPresets.waitFor({ state: 'attached' });
    const stored = await page.evaluate(() => chrome.storage.local.get(null));
    for (const [key, value] of Object.entries(instrumentSettings)) {
      if (JSON.stringify(stored[key]) !== JSON.stringify(value)) throw Error(`Se modificó la preferencia ${key}`);
    }
    if (await quantity.inputValue() !== '17') throw Error('Reactivar debe conservar la cantidad manual');
    await panel.getByRole('button', { name: 'Volver a Matriz' }).click();
    await quantity.fill('');
    await page.locator('#precio').focus();
    await page.waitForFunction(() => document.getElementById('cantidad').value === '742');
    cases.push({ id: 'TH-34', status: 'PASS', detail: 'Apagado global, reintento, teclado, persistencia, cantidad manual y recuperación de Autocompletar' });

    await page.addInitScript(() => {
      window.chrome = {
        runtime: { getURL: path => new URL(`/${path}`, location.origin).href },
        storage: {
          local: { get: async () => ({}), set: async () => {} },
          onChanged: { addListener() {}, removeListener() {} },
        },
      };
    });
    await page.goto(new URL('/index.html', page.url()).href, { waitUntil: 'domcontentloaded' });
    await contrast('TH-09', 'Título de Opciones independiente', page.locator('.options-heading h1'));
    await page.getByRole('button', { name: 'Ratios', exact: true }).click();
    const ratiosTitle = page.getByRole('heading', { name: 'Ratios', exact: true, level: 1 });
    const { alpha } = await contrast('TH-09', 'Título Ratios en la página de Opciones', ratiosTitle);
    if (alpha !== 0) throw Error('El título de Ratios en Opciones debe quedar sobre el fondo de la herramienta');
    await page.getByRole('navigation', { name: 'Pasos de ratios' }).waitFor();
  } else if (group === 'a3500-options') {
    await page.addInitScript(() => {
      window.chrome = {
        runtime: { getURL: path => new URL(`/${path}`, location.origin).href },
        storage: {
          local: { get: async () => ({}) },
          onChanged: { addListener() {}, removeListener() {} },
        },
        get permissions() {
          window.a3500PermissionsRead = true;
          return undefined;
        },
      };
    });
    await page.goto(new URL('/index.html', page.url()).href, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Ratios', exact: true }).click();
    await page.getByRole('navigation', { name: 'Pasos de ratios' }).waitFor();
    if (await page.getByRole('region', { name: 'Actualización de A 3500' }).count() ||
      await page.evaluate(() => window.a3500PermissionsRead)) {
      throw Error('Opciones debe funcionar sin solicitar permisos para el BCRA');
    }
    cases.push({ id: 'TH-39', status: 'PASS', detail: 'Opciones abre sin el control de autorización del BCRA' });
  } else if (group === 'ticket-position') {
    // Simulate the broker timestamp inside the fixture. The Playwright clock affects the shared browser context.
    const olderReport = await page.evaluate(() => {
      const portfolio = Object.getPrototypeOf(window.mainStore.portfolioStore);
      const read = portfolio.getDetailedPositionReport;
      const timeZone = 'America/Argentina/Buenos_Aires';
      const day = new Intl.DateTimeFormat('es-AR', { timeZone, dateStyle: 'short' });
      const now = Date.now();
      const today = day.format(now);
      const earlier = [30 * 60_000, 5 * 60_000 + 1000].map(age => now - age).find(time => day.format(time) === today);
      if (earlier === undefined) return null;
      portfolio.getDetailedPositionReport = async function (...args) {
        const report = await read.apply(this, args);
        if (day.format(Date.now()) === today) report.lastCalculation = new Date(earlier);
        return report;
      };
      const reportTime = new Intl.DateTimeFormat('es-AR', { timeZone, dateStyle: 'short', timeStyle: 'short' });
      return { today, age: now - earlier, tooltip: `Último cálculo de Matriz: ${reportTime.format(earlier)}` };
    });
    const panel = page.getByRole('region', { name: 'Tenencia del instrumento', exact: true });
    const close = page.getByRole('button', { name: 'Ocultar tenencia', exact: true });
    const eye = page.getByRole('button', { name: 'Mostrar tenencia', exact: true });
    const qty = page.locator('#cantidad');
    const select = (term = 'CI') => page.evaluate(value => window.ctUseTicketPositionFixture(value), term);
    const expectRows = async (ci, next) => {
      await panel.locator('table').waitFor();
      const expected = JSON.stringify([ci, next]);
      await page.waitForFunction(expected => {
        const rows = Array.from(document.querySelectorAll('#ct-ticket-position tbody tr'), row =>
          Array.from(row.cells, cell => cell.textContent));
        return JSON.stringify(rows) === expected;
      }, expected, { timeout: 6000 }).catch(async () => {
        const result = await panel.locator('tbody').evaluate(element => [...element.rows].map(row => [...row.cells].map(cell => cell.textContent)));
        throw Error(`Saldos incorrectos. Esperado ${expected}, observado ${JSON.stringify(result)}`);
      });
    };
    await select();
    await qty.fill('2500');
    await expectRows(['CI', '12.500', '15.000', '10.000'], ['24 h', '10.000', '12.500', '7.500']);
    await panel.getByRole('button', { name: /^Usar 10\.000/ }).waitFor();
    const tooltip = await panel.locator('.ct-ticket-position-projection').getAttribute('title');
    if (await panel.getByRole('status').isVisible() || !tooltip?.startsWith('Último cálculo de Matriz: ')) {
      throw Error('La fecha debe quedar en el tooltip sin ocultar Usar');
    }
    const currentDay = await page.evaluate(() => new Intl.DateTimeFormat('es-AR', {
      timeZone: 'America/Argentina/Buenos_Aires', dateStyle: 'short',
    }).format(new Date()));
    if (olderReport?.today === currentDay) {
      if (tooltip !== olderReport.tooltip) throw Error('El tooltip debe mostrar la hora del cálculo simulado');
      const minutes = Math.floor(olderReport.age / 60_000);
      const seconds = (olderReport.age % 60_000) / 1000;
      cases.push({ id: 'TP-13', status: 'PASS', detail: `Cálculo del día con ${minutes} min y ${seconds} s de antigüedad: Usar disponible y hora exacta en el tooltip` });
    }
    const buy = await contrast('TP-01', 'Columna Si comprás', panel.locator('thead .ct-buy'));
    const sell = await contrast('TP-02', 'Columna Si vendés', panel.locator('thead .ct-sell'));
    if (buy.ratio === sell.ratio) throw Error('Compra y venta deben usar colores distintos');
    await contrast('TP-03', 'Tenencia actual', panel.locator('.ct-current').first());
    const closeIcon = await contrast('TP-04', 'Cruz de cierre', close.locator('svg'), { foreground: 'stroke', minimum: 3 });
    if (String(closeIcon.text) !== String(colors.red)) throw Error('La cruz debe usar el rojo de la paleta');
    await select('24hs');
    await panel.getByText('Orden a 24 h', { exact: true }).waitFor();
    await expectRows(['CI', '12.500', '12.500', '12.500'], ['24 h', '10.000', '12.500', '7.500']);
    const [stripBox, closeBox] = await Promise.all([panel.boundingBox(), close.boundingBox()]);
    if (!stripBox || !closeBox || closeBox.y - stripBox.y > 4 || stripBox.x + stripBox.width - closeBox.x - closeBox.width > 4) {
      throw Error('Cruz fuera de la esquina del panel');
    }
    const arrows = page.locator('#MiniOrderForm .DblArrowButton');
    const [qtyBefore, arrowsBefore] = await Promise.all([qty.boundingBox(), arrows.boundingBox()]);
    if (!qtyBefore || !arrowsBefore) throw Error('Faltan Cantidad o las flechas de Monto en el fixture');
    await close.press('Space');
    await eye.waitFor();
    await panel.waitFor({ state: 'hidden' });
    if (!await eye.evaluate(button => document.activeElement === button && button.matches(':focus-visible'))) throw Error('Foco perdido al ocultar');
    if (await qty.inputValue() !== '2500') throw Error('Ocultar alteró la cantidad');
    const [eyeBox, qtyBox, arrowsBox] = await Promise.all([eye.boundingBox(), qty.boundingBox(), arrows.boundingBox()]);
    const eyeKeepsClear = await eye.evaluate(button => {
      const rect = button.getBoundingClientRect();
      const input = button.previousElementSibling.querySelector('input');
      const contentRight = input.getBoundingClientRect().right - parseFloat(getComputedStyle(input).paddingRight);
      return getComputedStyle(button).borderRightWidth === '0px' && rect.left >= contentRight - 1 &&
        button.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2));
    });
    if (!eyeBox || !qtyBox || !arrowsBox || !eyeKeepsClear || Math.abs(qtyBox.width - qtyBefore.width) > 1 ||
        Math.abs(arrowsBox.x - arrowsBefore.x) > 1 || eyeBox.x + eyeBox.width > arrowsBox.x - 4 ||
        eyeBox.x + eyeBox.width > qtyBox.x + qtyBox.width || Math.abs(eyeBox.y + eyeBox.height / 2 - qtyBox.y - qtyBox.height / 2) > 2) {
      throw Error('El ojo debe quedar dentro de Cantidad y separado del texto y las flechas');
    }
    const eyeIcon = await contrast('TP-05', 'Ojo integrado en Cantidad y separado de las flechas', eye.locator('svg'), { foreground: 'stroke', minimum: 3 });
    if (String(eyeIcon.text) !== String(colors.blue)) throw Error('El ojo debe usar el azul de la paleta');
    await eye.evaluate(button => button.click());
    if ((await page.evaluate(() => chrome.storage.local.get('TicketPositionVisible'))).TicketPositionVisible !== false) {
      throw Error('Un clic sintético cambió la preferencia persistida');
    }
    await page.reload();
    await select('24hs');
    await eye.waitFor();
    await panel.waitFor({ state: 'hidden' });
    if (await select('24hs') !== 0) throw Error('Se consultó la tenencia con la franja oculta');
    await qty.fill('2500');
    await eye.press('Enter');
    await close.waitFor();
    await expectRows(['CI', '12.500', '12.500', '12.500'], ['24 h', '10.000', '12.500', '7.500']);
    if (!await close.evaluate(button => document.activeElement === button && button.matches(':focus-visible'))) throw Error('Foco perdido al mostrar');
    await panel.getByRole('button', { name: /^Usar 10\.000/ }).click();
    await page.waitForFunction(() => document.getElementById('cantidad').value === '10000');
    await expectRows(['CI', '12.500', '12.500', '12.500'], ['24 h', '10.000', '20.000', '0']);
    await page.reload();
    await select();
    await panel.locator('table').waitFor();
    cases.push({ id: 'TP-06', status: 'PASS', detail: 'CI y 24 h, cruz y ojo con teclado, borrador conservado, preferencia oculta/visible tras recarga, pausa y recarga de posición' });

    await qty.fill('2500');
    await expectRows(['CI', '12.500', '15.000', '10.000'], ['24 h', '10.000', '12.500', '7.500']);
    const hiddenTicket = await page.evaluate(async () => {
      // Drive the visibility signal deterministically without changing other tabs.
      const previous = Object.getOwnPropertyDescriptor(document, 'hidden');
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
      try {
        const reads = window.ctUseTicketPositionFixture('24hs');
        await new Promise(resolve => setTimeout(resolve, 1100));
        return {
          newReads: window.ctUseTicketPositionFixture('24hs') - reads,
          term: document.querySelector('.ct-ticket-position-label span').textContent,
          projectionVisible: !document.querySelector('.ct-ticket-position-projection').hidden,
        };
      } finally {
        if (previous) Object.defineProperty(document, 'hidden', previous);
        else delete document.hidden;
        document.dispatchEvent(new Event('visibilitychange'));
      }
    });
    if (hiddenTicket.newReads !== 0 || hiddenTicket.term !== 'Orden en CI' || !hiddenTicket.projectionVisible) {
      throw Error('El ticket oculto siguió actualizándose');
    }
    await panel.getByText('Orden a 24 h', { exact: true }).waitFor();
    await expectRows(['CI', '12.500', '12.500', '12.500'], ['24 h', '10.000', '12.500', '7.500']);
    if (await qty.inputValue() !== '2500') throw Error('Volver a la pestaña alteró la cantidad');
    cases.push({ id: 'TP-15', status: 'PASS', detail: 'Pausa con la pestaña oculta, relectura del instrumento vigente al volver y cantidad conservada' });

    const retiredForm = 'ct-fixture-retired-ticket';
    await page.evaluate(id => { document.getElementById('MiniOrderForm').id = id; }, retiredForm);
    await page.waitForFunction(id => !document.getElementById(id).querySelector('.ct-ticket-position, .ct-ticket-position-show'), retiredForm);
    await page.evaluate(id => { document.getElementById(id).id = 'MiniOrderForm'; }, retiredForm);
    await expectRows(['CI', '12.500', '12.500', '12.500'], ['24 h', '10.000', '12.500', '7.500']);
    if (await qty.inputValue() !== '2500') throw Error('Redetectar el formulario alteró la cantidad');
    cases.push({ id: 'TP-16', status: 'PASS', detail: 'Retiro de los controles y montaje en el formulario vigente cuando cambia su identificador' });
    await select();

    const settings = page.locator('#ct-free-settings-panel');
    const projection = settings.getByRole('checkbox', { name: 'Mostrar proyección de tenencia' });
    await qty.fill('2500');
    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
    await settings.getByRole('button', { name: 'General', exact: true }).click();
    const projectionPreference = settings.locator('.ct-general-preference').filter({
      has: page.getByRole('checkbox', { name: 'Mostrar proyección de tenencia' }),
    });
    await contrast('TP-14', 'Preferencia de proyección de tenencia', projectionPreference.locator('label'));
    if (!await projection.isChecked()) throw Error('La proyección debe iniciar habilitada');
    await projection.uncheck();
    await panel.getByRole('columnheader', { name: 'Si comprás' }).waitFor({ state: 'hidden' });
    await panel.getByRole('columnheader', { name: 'Si vendés' }).waitFor({ state: 'hidden' });
    await contrast('TP-14', 'Tenencia actual sin proyección', panel.locator('.ct-current').first());
    await panel.getByRole('button', { name: /^Usar 10\.000/ }).waitFor();
    if (await qty.inputValue() !== '2500') throw Error('Apagar la proyección debe conservar Cantidad');
    await page.reload();
    await projection.and(settings.locator('input:enabled')).waitFor();
    if (await projection.isChecked()) throw Error('La proyección apagada debe persistir al recargar');
    await select();
    await panel.getByRole('columnheader', { name: 'Tenencia actual' }).waitFor();
    await panel.getByRole('columnheader', { name: 'Si vendés' }).waitFor({ state: 'hidden' });
    await projection.check();
    await settings.getByRole('button', { name: 'Volver a Matriz' }).click();
    await qty.fill('2500');
    await panel.getByRole('columnheader', { name: 'Si comprás' }).waitFor();
    await expectRows(['CI', '12.500', '15.000', '10.000'], ['24 h', '10.000', '12.500', '7.500']);
    await qty.fill('');
    cases.push({ id: 'TP-14', status: 'PASS', detail: 'General controla las columnas proyectadas sin ocultar la tenencia ni Usar; persiste y se reactiva' });

    await page.evaluate(() => {
      const portfolio = Object.getPrototypeOf(window.mainStore.portfolioStore);
      const read = portfolio.getDetailedPositionReport;
      portfolio.getDetailedPositionReport = () => new Promise((_, reject) => {
        window.ctRejectTicketPositionRead = () => {
          portfolio.getDetailedPositionReport = read;
          reject(Error('Falla de posición simulada'));
        };
      });
    });
    await select('24hs');
    const status = panel.getByRole('status');
    await panel.getByText('Consultando posición 24 h…', { exact: true }).waitFor();
    await contrast('TP-07', 'Consulta de posición', status);
    await page.waitForFunction(() => typeof window.ctRejectTicketPositionRead === 'function');
    await page.evaluate(() => window.ctRejectTicketPositionRead());
    await panel.getByText('Posición no disponible', { exact: true }).waitFor();
    await contrast('TP-08', 'Posición no disponible', status);
    await panel.locator('table').waitFor({ state: 'hidden' });

    await page.evaluate(() => {
      const group = window.mainStore.portfolioStore.detailedPositionReport.types.find(item => item.type === 'BOND');
      group.securitiesDetailed[0].detailedPositions[0].totalCollateralSize = 1;
    });
    await select();
    await panel.getByText('Incluye garantía', { exact: true }).waitFor();
    await contrast('TP-09', 'Tenencia con garantía', status);
    await panel.locator('.ct-ticket-position-fill').waitFor({ state: 'hidden' });
    await page.evaluate(() => {
      const instrument = window.mainStore.portfolioStore.detailedPositionReport.types.find(item => item.type === 'BOND').securitiesDetailed[0];
      delete instrument.instrumentCollateralSize;
      delete instrument.detailedPositions[0].totalCollateralSize;
    });
    await select('24hs');
    await panel.getByText('Garantía sin verificar', { exact: true }).waitFor();
    await contrast('TP-11', 'Garantía sin verificar', status);
    await panel.locator('.ct-ticket-position-fill').waitFor({ state: 'hidden' });
    await page.evaluate(() => {
      const group = window.mainStore.portfolioStore.detailedPositionReport.types.find(item => item.type === 'BOND');
      group.securitiesDetailed = [];
    });
    await select();
    await expectRows(['CI', '0', '—', '—'], ['24 h', '0', '—', '—']);
    await contrast('TP-10', 'Tenencia en cero', panel.locator('.ct-current').first());
    await panel.locator('.ct-ticket-position-fill').waitFor({ state: 'hidden' });

    await page.evaluate(() => {
      Object.getPrototypeOf(window.mainStore.portfolioStore).getDetailedPositionReport = () => new Promise(() => {});
    });
    await select('24hs');
    await panel.getByText('Matriz no respondió.', { exact: false }).waitFor({ timeout: 15_000 });
    await contrast('TP-12', 'Tiempo de espera agotado', status);
  } else if (group === 'theme-widgets') {
    const ratiosLabel = 'Panel de ratios - ChuchoTriz';
    for (const label of [ratiosLabel, 'Grafico intradiario de ratio - ChuchoTriz', 'Calculadora de ratios - ChuchoTriz']) {
      const button = page.getByRole('button', { name: label, exact: true });
      await button.waitFor({ state: 'visible' });
      const textTransform = await button.evaluate(element => getComputedStyle(element).textTransform);
      if (textTransform !== 'none') throw Error(`El rótulo ${label} se muestra con text-transform: ${textTransform}`);
    }
    cases.push({ id: 'TH-33', status: 'PASS', detail: 'Los tres rótulos de Ratios en Nuevo widget respetan mayúsculas y minúsculas' });
    await page.getByRole('button', { name: ratiosLabel, exact: true }).click();
    await contrast('TH-10', 'Cabecera del widget Ratios', page.locator('.ct-ratios th').first());
    await contrast('TH-11', 'Valor de un ratio del dashboard', page.locator('.ct-ratios .ct-ratios-value').first());
    const ratios = page.getByRole('region', { name: 'Ratios de instrumentos' });
    for (const [label, action] of [
      ['Agregar ratio al widget', ratios.getByRole('button', { name: 'Agregar ratio', exact: true })],
      ['Cerrar widget de Ratios', ratios.getByRole('button', { name: 'Cerrar widget de ratios' })],
      ['Editar ratio del widget', ratios.getByRole('button', { name: /^Editar / }).first()],
      ['Invertir ratio del widget', ratios.locator('button[aria-label^="Invertir "]:enabled').first()],
    ]) await iconContrast('TH-38', label, action.locator('svg'));
    const columnSettings = ratios.getByRole('button', { name: 'Opciones de columnas' });
    await iconContrast('TH-38', 'Opciones de columnas de Ratios', columnSettings.locator('svg'));
    await columnSettings.hover();
    await iconContrast('TH-38', 'Opciones de columnas de Ratios al pasar el puntero', columnSettings.locator('svg'));
    const trigger = page.getByRole('button', { name: 'Gráfico intradiario de AL30' });
    await trigger.evaluate(element => {
      const header = element.closest('.NewWidgetHeader');
      Object.assign(header.parentElement.style, { position: 'absolute', top: '360px', left: '420px', width: '320px', height: '240px' });
      Object.assign(header.style, { display: 'flex', justifyContent: 'space-between', alignItems: 'center', height: '32px', backgroundColor: '#114068' });
      element.parentElement.style.color = '#1890ff';
    });
    const icon = await contrast('TH-24', 'Icono del gráfico intradiario en el encabezado del Book', trigger.locator('svg path'),
      { foreground: 'stroke', minimum: 3 });
    if (String(icon.text) !== '97,212,230') throw Error('El icono del Book debe usar el cian claro sobre el encabezado oscuro');
    await page.locator('.SecurityCardWidget .NewWidgetHeader > a').focus();
    await page.keyboard.press('Tab');
    const book = page.locator('.ct-book-intraday');
    await contrast('TH-12', 'Título del Book intradiario', book.locator('strong'));
    await contrast('TH-13', 'Etiqueta del eje del Book intradiario', book.locator('svg text').first(), { foreground: 'fill' });
    // The SVG is visible even when a single trade gives the polyline a zero-height box.
    await contrast('TH-14', 'Línea de precio del Book intradiario', book.locator('.ct-book-intraday-line'),
      { foreground: 'stroke', minimum: 3, state: 'attached' });
    const placement = async (id, side, detail) => {
      await page.waitForFunction(side => {
        const widget = document.querySelector('.SecurityCardWidget').getBoundingClientRect();
        const preview = document.querySelector('.ct-book-intraday');
        const plot = preview?.querySelector('svg')?.getBoundingClientRect();
        if (!plot) return false;
        const { left, top, right, bottom } = preview.getBoundingClientRect();
        if (left < 0 || top < 0 || right > innerWidth || bottom > innerHeight || plot.bottom > bottom) return false;
        if (side === 'above') return bottom < widget.top;
        if (side === 'below') return top > widget.bottom;
        return side === 'right' ? left > widget.right : right < widget.left;
      }, side, { timeout: 3000 }).catch(error => { throw Error(`${detail}. ${error.message}`); });
      cases.push({ id, status: 'PASS', detail });
    };
    await placement('TH-16', 'above', 'El gráfico del widget abre arriba si entra completo');
    await page.evaluate(() => window.scrollTo(0, 320));
    await placement('TH-17', 'right', 'El gráfico pasa a la derecha cuando falta espacio arriba');
    const widget = page.locator('.SecurityCardWidget');
    await widget.evaluate(element => { element.style.width = '450px'; });
    await placement('TH-20', 'right', 'El gráfico sigue al widget cuando cambia su ancho');
    await widget.evaluate(element => { element.style.width = '320px'; });
    await page.setViewportSize({ width: 1024, height: 800 });
    await placement('TH-18', 'right', 'El gráfico se ajusta al ancho disponible a la derecha');
    const labels = await book.locator('svg text').evaluateAll(labels => labels.map(label => {
      const bounds = label.getBoundingClientRect(), plot = label.ownerSVGElement.getBoundingClientRect();
      const fontSize = parseFloat(getComputedStyle(label).fontSize) * label.getScreenCTM().a;
      return bounds.left >= plot.left && bounds.right <= plot.right && bounds.top >= plot.top && bounds.bottom <= plot.bottom && fontSize >= 8;
    }));
    if (!labels.length || labels.some(visible => !visible) || !await trigger.evaluate(element => element === document.activeElement)) {
      throw Error('El gráfico compacto debe conservar las etiquetas dentro del eje y el foco en el botón');
    }
    await contrast('TH-21', 'Etiqueta del eje del Book en ancho reducido', book.locator('svg text').first(), { foreground: 'fill' });
    await page.setViewportSize({ width: 760, height: 800 });
    await placement('TH-19', 'left', 'En el borde derecho, el gráfico aprovecha el espacio a la izquierda');
    await widget.evaluate(element => Object.assign(element.style, { left: '120px', width: '520px' }));
    await placement('TH-22', 'below', 'Sin espacio lateral, el gráfico queda debajo del libro completo');
    await widget.evaluate(element => Object.assign(element.style, { top: '330px', height: '780px' }));
    await book.waitFor({ state: 'hidden' });
    await widget.evaluate(element => Object.assign(element.style, { top: '360px', height: '240px' }));
    await placement('TH-23', 'below', 'El gráfico reaparece cuando vuelve a haber espacio fuera del libro');
    await book.waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await book.waitFor({ state: 'hidden' });
    await page.goto(new URL('/security/AL30-2?ctRatio=GD30-2', page.url()).href);
    const chartNotice = page.getByRole('button', { name: 'Cerrar aviso del gráfico' });
    await iconContrast('TH-38', 'Cerrar aviso del gráfico sobre su fondo oscuro', chartNotice.locator('svg'));
    await chartNotice.click();
    await chartNotice.waitFor({ state: 'hidden' });
  } else {
    throw Error(`Unknown theme group: ${group}`);
  }
  return { cases };
}
