// Called by run.mjs for the owned local fixture.
async (page, group) => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture\?scenario=regression$/.test(page.url())) throw Error('Local regression fixture required');
  const fixtureUrl = page.url();
  const cases = [];
  const b = name => page.getByRole('button', { name, exact: true });
  const label = name => ['Cantidad', 'Cantidad a mostrar', 'Precio', 'Instrumento'].includes(name)
    ? page.locator('#MiniOrderForm').getByLabel(name, { exact: true }) : page.getByLabel(name, { exact: true });
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const equal = (actual, expected, message) => assert(JSON.stringify(actual) === JSON.stringify(expected), `${message}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
  const pass = (id, detail) => cases.push({ id, status: 'PASS', detail });
  const open = () => page.getByRole('link', { name: /Configuración/ }).click();
  const openSimulator = async () => { await open(); await b('Simulador de opciones').click(); };
  const simulatorTab = name => page.getByRole('tab', { name, exact: true });
  const openOperations = async () => { await openSimulator(); await simulatorTab('Operaciones').click(); };
  const value = async (name, expected) => {
    try { await page.waitForFunction(({ name, expected }) => [...document.querySelectorAll('input')].some(e => e.getAttribute('aria-label') === name && e.value === expected), { name, expected }); }
    catch { throw Error(`${name}: expected ${expected}, got ${await label(name).inputValue()}`); }
  };
  const field = async (name, text) => { await label(name).fill(text); await label(name).press('Tab'); };
  const selectCall = () => b('Comprar DEMO CALL 100 en simulación').click();
  const edit = async (name, text) => { await b(`Editar ${name}`).click(); await label(name).fill(text); await label(name).press('Enter'); };
  const pnl = () => page.locator('.ct-sim-inspect output').first().innerText().then(text => Number(text.replace(/\s*ARS$/, '').replaceAll('.', '').replace(',', '.').replace('−', '-')));
  const reloadPosition = async () => { await b('Recargar tenencia').click(); await b('Cargando posición…').waitFor({ state: 'hidden' }); };
  const loadPosition = async () => {
    await b('Posición actual').click();
    await b('Recargar tenencia').waitFor();
    await value('Cantidad posición CALL 100', '+2');
  };
  const reset = async () => {
    await page.goto(fixtureUrl);
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.getByRole('link', { name: /Configuración/ }).waitFor();
  };
  await reset();
  if (group === 'opening') {
    const menu = page.getByRole('link', { name: 'Configuración (ChuchoTriz)' });
    const host = new URL(page.url());
    host.search += '&vista=a%20b&bandera&firma=%7e';
    host.hash = '/pane/quotes/rentals';
    await page.evaluate(href => history.replaceState({ native: 'host' }, '', href), host.href);
    const source = page.url();
    const origin = new URL(source).origin;
    const route = name => {
      const url = new URL(source);
      url.search += '&chuchotriz=' + name;
      return url.href;
    };
    const destination = route('ratios');
    await menu.and(page.locator(`a[href="${destination}"]`)).waitFor();
    equal(await menu.evaluate(link => link.href), destination, 'The menu keeps Matriz path, query and hash');
    const context = page.context();
    const initialTabs = new Set(context.pages());
    let openedSession;
    try {
      const [opened] = await Promise.all([
        context.waitForEvent('page', {
          predicate: async tab => tab.waitForURL(url => url.origin === origin, { waitUntil: 'commit', timeout: 6000 })
            .then(() => true, () => false),
          timeout: 6000,
        }),
        menu.click({ button: 'middle' }),
      ]);
      opened.setDefaultTimeout(6000);
      await opened.bringToFront();
      openedSession = await context.newCDPSession(opened);
      await openedSession.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      const blocked = [];
      await opened.route('**/*', route => {
        const target = new URL(route.request().url()).origin;
        if (target === origin) return route.continue();
        blocked.push(target);
        return route.abort();
      });
      await opened.routeWebSocket('**/*', socket => { blocked.push(new URL(socket.url()).origin); socket.close(); });
      await opened.waitForURL(destination);
      const panel = opened.getByRole('region', { name: 'Configuración de ChuchoTriz' });
      await panel.getByRole('button', { name: 'Ratios', exact: true, pressed: true }).waitFor();
      const theme = await page.locator('html').evaluate(html => getComputedStyle(html).colorScheme);
      await panel.and(opened.locator(`[data-color-scheme="${theme}"]`)).waitFor();
      await opened.reload();
      await panel.getByRole('button', { name: 'Ratios', exact: true, pressed: true }).waitFor();
      await panel.getByRole('button', { name: 'Volver a Matriz' }).press('Escape');
      await opened.waitForURL(source);
      await panel.waitFor({ state: 'hidden' });
      equal(blocked, [], 'The new tab makes only local fixture requests');
      equal(page.url(), source, 'The original tab keeps its URL');
      equal(await menu.getAttribute('aria-expanded'), 'false', 'The original tab stays on Matriz');
    } finally {
      await openedSession?.detach().catch(() => {});
      for (const tab of context.pages()) {
        if (!initialTabs.has(tab) && new URL(tab.url()).origin === origin) await tab.close();
      }
      await page.bringToFront();
    }
    pass('SM-01a', 'Middle click opens Ratios in a new tab, reload restores it and closing returns to Matriz');

    for (let i = 0; i < 2; i++) {
      if (i === 0) {
        await menu.focus(); await page.keyboard.press('Enter');
      } else await open();
      await page.getByRole('button', { name: 'Ratios', exact: true, pressed: true }).waitFor();
      equal(await page.getByRole('region', { name: 'Configuración de ChuchoTriz', exact: true }).count(), 1, 'One panel');
      await b('Cantidades rápidas').click(); await b('Simulador de opciones').click();
      await b('Volver a Matriz').click();
      assert(await menu.evaluate(link => link === document.activeElement), 'Closing returns focus to the ChuchoTriz menu');
    }
    pass('SM-01', 'Keyboard and mouse entry select Ratios, tools coexist and closing restores focus');

    await open();
    await page.waitForURL(route('ratios'));
    equal(await b('Simulador de opciones').getAttribute('href'), route('simulador'), 'Grouped tools have copyable links');
    await b('Simulador de opciones').press('Space');
    await page.waitForURL(route('simulador'));
    await b('Cantidades rápidas').click();
    await page.waitForURL(route('configuracion'));
    const pressed = name => page.getByRole('button', { name, exact: true, pressed: true });
    await page.goBack();
    await pressed('Simulador de opciones').waitFor();
    await page.waitForURL(route('simulador'));
    await page.goBack();
    await pressed('Ratios').waitFor();
    await page.waitForURL(route('ratios'));
    await page.goBack();
    await page.locator('#ct-free-settings-panel').waitFor({ state: 'hidden' });
    await page.waitForURL(source);
    await page.goForward();
    await pressed('Ratios').waitFor();
    equal(await page.evaluate(() => history.state), { native: 'host' }, 'ChuchoTriz preserves native history state');
    pass('SM-01b', 'Browser history restores the selected tool or returns to Matriz');

    await page.evaluate(() => chrome.storage.local.set({ ChuchoTrizSidebarShortcuts: true }));
    const sidebar = page.locator('.DirectAccessBar');
    for (const [name, slug, heading] of [
      ['Ratios', 'ratios', 'Ratios'],
      ['Simulador de opciones', 'simulador', 'Simulador de opciones'],
      ['Configuración (ChuchoTriz)', 'configuracion', 'ChuchoTriz · Configuración'],
    ]) {
      const link = sidebar.getByRole('link', { name, exact: true });
      const href = route(slug);
      await link.and(page.locator(`a[href="${href}"]`)).waitFor();
      await page.goto(href);
      const header = page.locator('.ct-free-settings-header');
      await header.getByRole('heading', { name: heading, exact: true }).waitFor();
      await link.and(page.locator('[aria-current=page]')).waitFor();
      if (slug === 'configuracion') {
        await page.locator('#ct-free-settings-panel input[role="searchbox"]:enabled').waitFor();
      }
    }
    await sidebar.locator('a.Item[href="#favoritos"]').click();
    await page.waitForURL(new URL('#favoritos', source).href);
    await page.locator('#ct-free-settings-panel').waitFor({ state: 'hidden' });
    await page.goBack();
    await page.waitForURL(route('configuracion'));
    await page.locator('.ct-free-settings-header').getByRole('heading', { name: 'ChuchoTriz · Configuración', exact: true }).waitFor();
    await page.goForward();
    await page.waitForURL(new URL('#favoritos', source).href);
    await page.locator('#ct-free-settings-panel').waitFor({ state: 'hidden' });
    pass('SM-01c', 'Each sidebar link opens its tool directly and native hash navigation preserves the previous tool entry');

    const chart = new URL(source);
    chart.pathname = '/security/fixture';
    await page.evaluate(href => history.pushState({ native: 'chart' }, '', href), chart.href);
    const simulatorLink = sidebar.getByRole('link', { name: 'Simulador de opciones', exact: true });
    await simulatorLink.click();
    await simulatorLink.and(page.locator('[aria-current=page]')).waitFor();
    const cleanChart = new URL(chart.href);
    cleanChart.search = '?interval=5';
    const routedChart = new URL(cleanChart.href);
    routedChart.search += '&chuchotriz=simulador';
    for (let i = 0; i < 2; i++) {
      await page.evaluate(href => history.replaceState({ native: 'chart' }, '', href), cleanChart.href);
      await page.waitForURL(routedChart.href);
    }
    equal(await sidebar.getByRole('link', { name: 'Operaciones de opciones', exact: true }).count(), 0, 'Operations has no sidebar shortcut');
    const operationsChart = new URL(routedChart.href);
    operationsChart.searchParams.set('chuchotriz', 'operaciones');
    await simulatorTab('Operaciones').click();
    await page.waitForURL(operationsChart.href);
    await simulatorLink.and(page.locator('[aria-current=page]')).waitFor();
    await page.goBack();
    await page.waitForURL(routedChart.href);
    equal(await simulatorTab('Armado').getAttribute('aria-selected'), 'true', 'Back restores the simulator view');
    await page.goForward();
    await page.waitForURL(operationsChart.href);
    await page.getByRole('tabpanel', { name: 'Operaciones', exact: true }).waitFor();
    await page.goBack();
    await page.waitForURL(routedChart.href);
    await b('Volver a Matriz').press('Escape');
    await page.waitForURL(cleanChart.href);
    assert(await simulatorLink.evaluate(link => link === document.activeElement), 'Closing a direct tool link restores its own sidebar link');
    equal(await page.evaluate(() => history.state), { native: 'chart' }, 'Canonical native state survives route restoration');
    await page.goBack();
    await page.waitForURL(routedChart.href);
    await simulatorLink.and(page.locator('[aria-current=page]')).waitFor();
    await page.goForward();
    await page.waitForURL(cleanChart.href);
    await page.locator('#ct-free-settings-panel').waitFor({ state: 'hidden' });
    pass('SM-01d', 'The tool survives repeated chart query canonicalization and Escape is reversible in browser history');

    await page.goBack();
    await simulatorLink.and(page.locator('[aria-current=page]')).waitFor();
    const nativeScreen = new URL(routedChart.href);
    nativeScreen.pathname = '/fixture';
    nativeScreen.search = '?scenario=regression&vista=cartera&chuchotriz=simulador';
    await page.evaluate(href => history.replaceState({ native: 'portfolio' }, '', href), nativeScreen.href);
    nativeScreen.search = '?scenario=regression&vista=cartera';
    await page.waitForURL(nativeScreen.href);
    await page.locator('#ct-free-settings-panel').waitFor({ state: 'hidden' });
    await simulatorLink.click();
    await simulatorLink.and(page.locator('[aria-current=page]')).waitFor();
    nativeScreen.search = '?scenario=regression&vista=ordenes';
    await page.evaluate(href => history.replaceState({ native: 'orders' }, '', href), nativeScreen.href);
    await page.waitForURL(nativeScreen.href);
    await page.locator('#ct-free-settings-panel').waitFor({ state: 'hidden' });
    pass('SM-01e', 'Native replace navigation on a different screen closes the tool and preserves the host URL');

    await page.evaluate(href => history.pushState({ native: 'chart' }, '', href), chart.href);
    await simulatorLink.click();
    await simulatorLink.and(page.locator('[aria-current=page]')).waitFor();
    const removals = await page.evaluate(async ({ clean, routed }) => {
      let count = 0;
      const strip = () => {
        if (count >= 4) return;
        count++;
        history.replaceState(history.state, '', clean);
      };
      const reactToRestoration = () => {
        if (location.href === routed) queueMicrotask(() => {
          if (location.href === routed) strip();
        });
      };
      navigation.addEventListener('currententrychange', reactToRestoration);
      try {
        strip();
        await new Promise(resolve => setTimeout(resolve, 0));
        return count;
      } finally {
        navigation.removeEventListener('currententrychange', reactToRestoration);
      }
    }, { clean: cleanChart.href, routed: routedChart.href });
    equal(removals, 3, 'Chart URL recovery stops after two attempts');
    await page.waitForURL(cleanChart.href);
    await page.locator('#ct-free-settings-panel').waitFor({ state: 'hidden' });

    const removalsOnClick = await simulatorLink.evaluate((link, { clean, routed }) => {
      let count = 0;
      const rejectRoute = () => {
        if (location.href !== routed || count >= 4) return;
        count++;
        history.replaceState(history.state, '', clean);
      };
      navigation.addEventListener('currententrychange', rejectRoute);
      try {
        link.click();
        return count;
      } finally {
        navigation.removeEventListener('currententrychange', rejectRoute);
      }
    }, { clean: cleanChart.href, routed: routedChart.href });
    equal(removalsOnClick, 3, 'Chart URL recovery also stops when the site responds synchronously');
    await page.waitForURL(cleanChart.href);
    await page.locator('#ct-free-settings-panel').waitFor({ state: 'hidden' });
    pass('SM-01f', 'Synchronous and asynchronous chart rewrites converge to Matriz without endless history updates');
  } else if (group === 'presets') {
    // This suite explicitly exercises opt-in autocomplete; new installations default to off.
    await page.evaluate(() => chrome.storage.local.set({ 'AutocompleteInstrument:AL30': true, 'AutocompleteInstrument:GD30': true }));
    await open(); await b('Cantidades rápidas').click(); await b('RAW').click();
    const raw = 'AL30 100 200/20 300/R10 +50\nGD30 400';
    await label('Presets RAW').fill(raw); await b('Guardar cambios').click();
    await page.getByText('Cambios guardados', { exact: false }).waitFor();
    await page.reload(); await open(); await b('Cantidades rápidas').click(); await b('RAW').click();
    equal((await label('Presets RAW').inputValue()).trim(), raw, 'RAW survives reload');
    await label('Presets RAW').fill('AL30 nope'); await b('Guardar cambios').click();
    assert(await page.getByRole('alert').count() > 0, 'Invalid RAW rejected');
    await page.reload(); await open(); await b('Cantidades rápidas').click(); await b('RAW').click();
    equal((await label('Presets RAW').inputValue()).trim(), raw, 'Invalid edit did not replace saved book');
    await b('Visual').click();
    await b('Editar preset 4 de AL30').click();
    const mode = page.getByRole('group', { name: 'Modo del preset 4 de AL30' });
    const add = mode.getByRole('button', { name: 'Sumar', exact: true });
    equal(await add.getAttribute('aria-pressed'), 'true', 'RAW additive mode opens in the visual editor');
    await mode.getByRole('button', { name: 'Mostrar todo', exact: true }).click();
    await add.click();
    equal(await add.getAttribute('aria-pressed'), 'true', 'Visual editor selects Sumar');
    const editingLayout = () => mode.evaluate(group => {
      const row = group.closest('.preset-row');
      const quantity = row.querySelector('[data-field="cantidad"]').getBoundingClientRect();
      const actions = row.querySelector('.preset-row-actions').getBoundingClientRect();
      const value = row.querySelector('[data-field="mostrar"]')?.getBoundingClientRect();
      const selection = group.getBoundingClientRect();
      const edge = row.getBoundingClientRect().right;
      const center = rect => rect.top + rect.height / 2;
      const buttons = [...group.querySelectorAll('button')];
      return {
        oneRow: buttons.every(button => Math.abs(button.getBoundingClientRect().top - buttons[0].getBoundingClientRect().top) <= 1),
        aligned: Math.abs(center(selection) - center(quantity)) <= 2 && Math.abs(center(actions) - center(quantity)) <= 2,
        inside: [actions, selection, ...(value ? [value] : [])].every(rect => rect.right <= edge + 1) &&
          buttons.every(button => button.scrollWidth <= button.clientWidth + 1),
        valueAligned: !value || Math.abs(center(value) - center(quantity)) <= 2,
      };
    });
    const wide = await editingLayout();
    assert(wide.oneRow && wide.aligned && wide.inside, 'The four modes align with the quantity and actions');
    await mode.getByRole('button', { name: 'Fija', exact: true }).click();
    const fixed = await editingLayout();
    assert(fixed.oneRow && fixed.aligned && fixed.inside && fixed.valueAligned, 'Fixed value fits on the same row');
    const desktop = page.viewportSize();
    await page.setViewportSize({ width: 390, height: 900 });
    // Let the settings container finish its responsive layout after resizing the viewport.
    await mode.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const narrow = await editingLayout();
    assert(narrow.oneRow && narrow.inside, 'The narrow editor keeps the modes and value inside the row');
    await page.setViewportSize(desktop);
    await add.click();
    pass('RG-01-editor-layout', 'Mode selector is horizontal on wide and narrow editors and aligned with the fields on desktop');
    await b('Guardar cambios').click();
    await page.getByText('Cambios guardados', { exact: false }).waitFor();
    await b('Volver a Matriz').click();
    const ticket = page.locator('#MiniOrderForm');
    const preset = name => ticket.getByRole('button', { name, exact: true });
    const toggle = ticket.getByRole('button', { name: 'Expandir o contraer mini formulario' });
    const displayed = label('Cantidad a mostrar');
    await page.evaluate(() => window.ctAddPresetExpansion());
    await toggle.click();
    await preset('100').click();
    equal(await label('Cantidad').inputValue(), '100', 'Whole preset fills quantity');
    equal(await displayed.count(), 0, 'Whole preset keeps collapsed panel closed');
    await preset('200/20').click();
    equal(await label('Cantidad').inputValue(), '200', 'Fixed preset quantity');
    equal(await displayed.inputValue(), '20', 'Fixed preset opens panel and fills displayed quantity');
    await preset('100').click();
    equal(await displayed.inputValue(), '', 'Whole preset clears a visible partial and keeps panel open');
    await preset('300/R10').click();
    const shown = Number(await displayed.inputValue());
    assert(shown === 30, 'Random displayed quantity inside documented range');
    await toggle.click();
    await preset('100').click();
    equal(await displayed.count(), 0, 'Removing a hidden partial keeps panel closed');
    equal(await page.evaluate(() => JSON.stringify({ displayQty: window.mainStore.uiStore.newOrderMiniPanel.displayQty })), '{}', 'Draft omits displayed quantity');
    pass('RG-01-expansion', 'Only partial presets expand; switching to Mostrar todo clears the visible or hidden partial');
    await preset('+50').click();
    equal(await label('Cantidad').inputValue(), '150', 'A plus preset adds to total');
    equal(await displayed.count(), 0, 'A plus preset keeps the panel closed');
    await preset('200/20').click();
    equal(await label('Cantidad').inputValue(), '200', 'A fixed partial preset still replaces the total');
    await preset('+50').click();
    equal(await label('Cantidad').inputValue(), '250', 'A plus preset adds above a partial');
    equal(await displayed.inputValue(), '20', 'A plus preset preserves the existing partial');
    await label('Cantidad').fill('78,14');
    await preset('+50').click();
    equal(await label('Cantidad').inputValue(), '128,14', 'A plus preset preserves the decimal quantity accepted by Matriz');
    equal(await displayed.inputValue(), '20', 'Adding to decimals preserves the existing partial');
    await preset('200/20').click();
    pass('RG-01-additive', 'The same ticket supports additive and replacement presets. Additive clicks preserve the existing partial');
    await label('Instrumento').fill('GD30 (CI)'); await label('Cantidad').fill(''); await label('Precio').focus();
    await page.waitForFunction(() => document.querySelector('#cantidad').value === '400');
    await label('Instrumento').fill('AL30 (CI)'); await label('Cantidad').fill(''); await label('Precio').focus();
    await page.waitForFunction(() => document.querySelector('#cantidad').value === '200');
    pass('SM-02/RG-01', 'RAW valid/invalid, reload, fixed/random display, per-instrument last preset');
    await page.evaluate(() => {
      const old = document.getElementById('MiniOrderForm'); const next = old.cloneNode(true);
      next.querySelector('#root-chuchotriz')?.remove(); next.querySelector('#cantidad').value = '';
      window.ctOldTicket = old; old.replaceWith(next); next.querySelector('#precio').focus();
    });
    await page.waitForFunction(() => document.querySelector('#cantidad').value === '200');
    equal(await page.locator('#root-chuchotriz').count(), 1, 'One mounted preset panel');
    await ticket.getByRole('button', { name: 'Limpiar', exact: true }).click();
    equal(await label('Cantidad').inputValue(), '', 'Clear does not immediately reapply');
    await label('Precio').focus();
    await page.waitForFunction(() => document.querySelector('#cantidad').value === '100');
    await page.evaluate(() => {
      const quote = document.createElement('button'); quote.className = 'PriceCell'; quote.textContent = 'Cotización ficticia';
      quote.onclick = () => document.getElementById('precio').focus(); document.querySelector('main').append(quote);
    });
    await b('Cotización ficticia').click();
    await page.waitForFunction(() => document.activeElement === document.getElementById('cantidad'));
    await label('Precio').click();
    equal(await page.evaluate(() => document.activeElement.id), 'precio', 'Direct price click keeps focus');
    pass('SM-03', 'Form remount keeps preset, Clear forgets it, quote redirects focus and direct click does not');

    await label('Instrumento').fill('GD30 (24hs)');
    const shortcut = ticket.getByRole('button', { name: 'Configurar cantidades rápidas de GD30' });
    const quantityBefore = await label('Cantidad').inputValue();
    await shortcut.press('Enter');
    const instrument = ticker => page.getByRole('heading', { name: ticker, exact: true });
    await instrument('GD30').waitFor();
    equal(await b('Cantidades rápidas').getAttribute('aria-pressed'), 'true', 'Quick quantities tab selected');
    equal(await label('Cantidad').inputValue(), quantityBefore, 'Opening keeps the ticket quantity');
    await b('RAW').click();
    const draft = `${raw}\nGGAL ${Array.from({length: 29}, (_, index) => 123 + index).join(' ')}`;
    await label('Presets RAW').fill(draft);
    await b('Volver a Matriz').click();
    assert(await shortcut.evaluate(button => document.activeElement === button), 'Closing returns focus to the shortcut');
    await shortcut.press('Space');
    await instrument('GD30').waitFor();
    await b('RAW').click();
    equal((await label('Presets RAW').inputValue()).trim(), draft, 'The shortcut preserves a valid unsaved RAW draft');
    await label('Presets RAW').fill('GD30 inválido');
    await b('Volver a Matriz').click();
    await label('Instrumento').fill('GGAL (CI)');
    const ggalShortcut = ticket.getByRole('button', { name: 'Configurar cantidades rápidas de GGAL' });
    await ggalShortcut.click();
    equal(await label('Presets RAW').inputValue(), 'GD30 inválido', 'Invalid RAW stays available for correction');
    await page.getByRole('alert').filter({ hasText: 'Línea 1' }).waitFor();
    await label('Presets RAW').fill(draft);
    await b('Visual').click();
    await instrument('GGAL').waitFor();
    const detail = page.locator('.instrument-detail');
    assert(await detail.evaluate(element => { element.scrollTop = element.scrollHeight; return element.scrollTop > 0; }), 'Long preset detail can scroll');
    await b('Volver a Matriz').click();
    await ggalShortcut.click();
    equal(await detail.evaluate(element => element.scrollTop), 0, 'Opening the shortcut shows the beginning of the preset detail');
    await b('Volver a Matriz').click();

    await label('Instrumento').fill('TICKER-NUEVO (CI)');
    await label('Precio').fill('');
    await ticket.getByRole('button', { name: 'Configurar cantidades rápidas de TICKER-NUEVO' }).click();
    await instrument('Cantidades predeterminadas para TICKER-NUEVO').waitFor();
    equal(await label('Nuevo instrumento').inputValue(), 'TICKER-NUEVO', 'Prefills new ticker even without a price');
    equal(await page.locator('.preset-preview .preset-chip').allTextContents(), ['10k/2.5k', '5k/2.5k', '1k/250', '100/25', '+100', '+500'], 'Fallback previews partial and additive presets');
    equal((await page.evaluate(() => chrome.storage.local.get('InstrumentPresets'))).InstrumentPresets['TICKER-NUEVO'], undefined, 'Opening never saves a new ticker');
    await b('Descartar cambios').click();
    await b('Volver a Matriz').click();

    await page.evaluate(() => chrome.storage.local.set({ InstrumentPresets: {
      A: [{ cantidad: 50, mostrar: 0 }], AL: [{ cantidad: 500000, mostrar: 'R6' }],
    } }));
    await label('Instrumento').fill('AL30 (CI)');
    await label('Precio').fill('70000');
    await label('Cantidad').focus();
    await ticket.getByRole('button', { name: '500k/R6', exact: true }).waitFor();
    const al30Shortcut = ticket.getByRole('button', { name: 'Configurar cantidades rápidas de AL30' });
    await al30Shortcut.click();
    await instrument('AL').waitFor();
    equal(await page.locator('.preset-preview .preset-chip').allTextContents(), ['500k/R6'], 'Editor uses the same prefix configuration as the ticket');
    await b('RAW').click();
    await label('Presets RAW').fill('A 50\nAL 500000/R6\nAL30 999');
    await b('Volver a Matriz').click();
    await al30Shortcut.click();
    await instrument('AL').waitFor();
    equal(await page.locator('.preset-preview .preset-chip').allTextContents(), ['500k/R6'], 'An unsaved exact match does not replace the active configuration');
    pass('SM-02-shortcut', 'Shortcut opens the effective configuration, preserves drafts, restores focus and previews defaults');
  } else if (group === 'autocomplete') {
    await page.evaluate(() => chrome.storage.local.set({ Autocomplete: true,
      'AutocompleteInstrument:KEEP': true, 'AutocompleteInstrument:OFF': false }));
    const ticket = page.locator('#MiniOrderForm');
    const box = ticker => ticket.getByRole('checkbox', { name: `Autocompletar para ${ticker}`, exact: true });
    const ready = async ticker => {
      await box(ticker).waitFor();
      await page.waitForFunction(ticker => {
        const input = document.querySelector(`[aria-label="Autocompletar para ${ticker}"]`);
        return input && !input.disabled;
      }, ticker);
    };
    const checked = async (ticker, expected) => {
      await ready(ticker);
      equal(await box(ticker).isChecked(), expected, `${ticker} autocomplete state`);
    };
    const change = async ticker => {
      await label('Instrumento').fill(ticker);
      await label('Cantidad').fill('');
      await label('Precio').focus();
    };
    const quantity = async expected => {
      try { await page.waitForFunction(expected => document.querySelector('#cantidad').value === expected, expected); }
      catch { throw Error(`Autocomplete quantity: expected ${expected}, got ${await label('Cantidad').inputValue()}`); }
    };
    await checked('AL30', false);
    await label('Precio').focus();
    equal(await label('Cantidad').inputValue(), '', 'Legacy global true is ignored; default off leaves empty ticket');
    await ticket.getByRole('button', { name: '100k', exact: true }).click();
    equal(await label('Cantidad').inputValue(), '100000', 'Manual preset works with autocomplete off');
    await b('Limpiar').click();
    await label('Precio').focus();
    await box('AL30').check();
    await checked('AL30', true);
    equal(await label('Cantidad').inputValue(), '', 'Enabling does not write the current ticket');
    await label('Precio').focus();
    await quantity('500000');
    pass('AC-01', 'Off by default, manual presets work, opt-in after prior focus applies on next focus only');

    await ticket.getByRole('button', { name: '100k', exact: true }).click();
    await change('GD30 (CI)'); await checked('GD30', false);
    equal(await label('Cantidad').inputValue(), '', 'Other ticker stays empty');
    await change('AL30D (CI)'); await checked('AL30D', false);
    equal(await label('Cantidad').inputValue(), '', 'Shared preset prefix does not share preference');
    await change('AL30 (CI)'); await checked('AL30', true); await quantity('100000');
    await change('AL30 (24hs)'); await checked('AL30', true); await quantity('500000');
    pass('AC-02', 'Exact ticker overrides, independent prefix matches, last-used preset and shared settlement preference');

    await page.reload(); await checked('AL30', true);
    equal(await label('Cantidad').inputValue(), '', 'Reload does not write ticket before focus');
    await label('Cantidad').fill('1234'); await label('Cantidad a mostrar').fill('123');
    await box('AL30').uncheck(); await checked('AL30', false);
    equal(await label('Cantidad').inputValue(), '1234', 'Disabling preserves total');
    equal(await label('Cantidad a mostrar').inputValue(), '123', 'Disabling preserves displayed quantity');
    await page.reload(); await checked('AL30', false);
    await label('Precio').focus();
    equal(await label('Cantidad').inputValue(), '', 'Persisted false overrides default');
    pass('AC-03', 'Reload persists true and false, toggles preserve both ticket quantities');

    await open(); await b('Cantidades rápidas').click();
    equal(await page.locator('[name="autocompleteWithFirstPreset"]').count(), 0, 'Configuration has no global autocomplete control');
    await b('Guardar cambios').click();
    await page.getByText('Cambios guardados', { exact: false }).waitFor();
    await b('Volver a Matriz').click();
    const preserved = await page.evaluate(() => chrome.storage.local.get(null));
    equal(preserved['AutocompleteInstrument:KEEP'], true, 'Preset save preserves enabled ticker');
    equal(preserved['AutocompleteInstrument:OFF'], false, 'Preset save preserves disabled ticker');
    await checked('AL30', false);
    await change('GD30 (CI)'); await checked('GD30', false);
    equal(await label('Cantidad').inputValue(), '', 'Unconfigured ticker stays empty despite legacy global true');
    await box('GD30').check(); await checked('GD30', true); await label('Precio').focus(); await quantity('300000');
    await box('GD30').uncheck(); await checked('GD30', false);
    await label('Precio').fill(''); await change('NUEVO (CI)'); await checked('NUEVO', false);
    equal(await ticket.locator('.ButtonPreset').count(), 0, 'No preset buttons for unknown ticker without price');
    await page.evaluate(() => chrome.storage.local.set({ Autocomplete: false }));
    await checked('NUEVO', false);
    await page.evaluate(() => chrome.storage.local.set({ 'AutocompleteInstrument:NUEVO': true }));
    await checked('NUEVO', true);
    await change('GD30 (CI)'); await checked('GD30', false);
    await label('Instrumento').fill('');
    await ticket.locator('.instrument-autocomplete').waitFor({ state: 'hidden' });
    pass('AC-04', 'Global control removed and legacy flag ignored; ticker preferences preserved on preset save; default off, external events and empty instrument');

    await change('AL30 (CI)'); await label('Precio').fill('70000');
    await checked('AL30', false);
    await page.evaluate(() => {
      const set = chrome.storage.local.set;
      let fail = true;
      chrome.storage.local.set = async values => {
        if (fail) { fail = false; throw Error('Simulated storage failure'); }
        return set(values);
      };
    });
    await box('AL30').click();
    await ticket.getByRole('alert').waitFor(); await checked('AL30', false);
    await box('AL30').focus(); await page.keyboard.press('Space'); await checked('AL30', true);
    equal(await ticket.getByRole('alert').count(), 0, 'Retry clears save error');
    equal(await label('Cantidad').inputValue(), '', 'Keyboard toggle preserves ticket');
    pass('AC-05', 'Failed persistence is visible, retry works with keyboard without writing quantity');

    await page.evaluate(() => {
      const set = chrome.storage.local.set;
      window.ctSaveImmediately = set;
      chrome.storage.local.set = async values => {
        await set(values);
        await new Promise(resolve => { window.ctFinishSave = resolve; });
      };
    });
    await box('AL30').uncheck();
    await page.waitForFunction(() => typeof window.ctFinishSave === 'function');
    assert(await box('AL30').isDisabled(), 'Pending save disables checkbox');
    await change('GD30 (CI)'); await checked('GD30', false);
    await page.evaluate(async () => {
      await window.ctSaveImmediately({ 'AutocompleteInstrument:AL30': true });
      window.ctFinishSave();
      chrome.storage.local.set = window.ctSaveImmediately;
    });
    await checked('GD30', false);
    await change('AL30 (CI)'); await checked('AL30', true); await quantity('500000');
    pass('AC-06', 'Delayed save remains scoped to original ticker and cannot overwrite a newer preference event');

    await page.evaluate(() => {
      const buttons = document.querySelector('#MiniOrderForm > .MiniOrderForm_buttonsBlock');
      buttons.replaceWith(buttons.cloneNode(true));
    });
    await checked('AL30', true);
    equal(await ticket.locator('#root-chuchotriz').count(), 1, 'One panel after button replacement');
    await box('AL30').uncheck(); await checked('AL30', false);
    await page.evaluate(() => {
      const form = document.getElementById('MiniOrderForm');
      const replacement = form.cloneNode(true);
      replacement.querySelector('#cantidad').value = '';
      form.replaceWith(replacement);
    });
    await checked('AL30', false);
    equal(await ticket.locator('#root-chuchotriz').count(), 1, 'One panel after form replacement');
    await box('AL30').check(); await checked('AL30', true);
    equal(await label('Cantidad').inputValue(), '', 'Replacement toggle does not fill');
    await label('Precio').focus(); await quantity('500000');
    pass('AC-07', 'Cloned button block and complete form remount preserve preference and restore working listeners');

    for (const width of [1024, 1440, 1920]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const inMenu = await box('AL30').count() === 0;
      if (inMenu) await ticket.getByRole('button', { name: 'Presets de cantidad' }).press('Enter');
      const bounds = await box('AL30').boundingBox();
      assert(bounds && bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= width && bounds.y + bounds.height <= 1000,
        `Checkbox within viewport at ${width}`);
      await box('AL30').focus(); await page.keyboard.press('Space'); await checked('AL30', false);
      await box('AL30').focus();
      await page.keyboard.press('Space'); await checked('AL30', true);
      if (inMenu) await page.keyboard.press('Escape');
    }
    pass('AC-08', 'Checkbox remains keyboard-operable inline or in the menu at 1024/1440/1920');
  } else if (group === 'mini-layout') {
    // Reproduce Matriz's existing rows and fixed form heights without broker actions.
    await page.addStyleTag({ content: `
      :where(#MiniOrderForm.ct-qa-mini-layout) {
        display:flex; align-items:center; gap:18px;
        min-height:56px; max-height:56px;
        --mini-form-button-width:76px; --mini-form-button-height:28px;
      }
      :where(#MiniOrderForm.ct-qa-mini-layout > form) {
        flex:1 1 0; min-width:0; flex-direction:column; gap:8px;
      }
      :where(#MiniOrderForm.ct-qa-mini-layout form > div) {
        display:flex; gap:12px; align-items:center; min-width:0;
      }
      :where(#MiniOrderForm.ct-qa-mini-layout form > div > div) {
        flex:0 1 162px; min-width:72px; height:46px;
      }
      :where(#MiniOrderForm.ct-qa-mini-layout form input) { box-sizing:border-box; width:100%; }
      :where(#MiniOrderForm.ct-qa-mini-layout.IsNotExpandedForm .MiniOrderForm_FormMiniOrdenPanel_row-bottom__div) { display:none; }
      :where(#MiniOrderForm.ct-qa-mini-layout > .MiniOrderForm_checkBoxesBlock) { flex:none; margin-inline-end:8px; }
      :where(#MiniOrderForm.ct-qa-mini-layout.DesktopExpanded > .MiniOrderForm_checkBoxesBlock) { min-height:62px; }
      :where(#MiniOrderForm.ct-qa-column) { gap:4px; }
      :where(#MiniOrderForm.ct-qa-column form > div > div) { height:38px; }
      :where(#MiniOrderForm.ct-qa-mini-layout > .MiniOrderForm_buttonsBlock) {
        display:flex; align-items:center; gap:8px; flex-shrink:0; width:280px;
      }
      :where(#MiniOrderForm.ct-qa-mini-layout .OrderButton) {
        width:var(--mini-form-button-width); height:var(--mini-form-button-height);
        flex-shrink:0; display:flex; align-items:center; justify-content:center;
        padding:0 7px; border:1px solid; box-sizing:border-box; white-space:nowrap;
      }
    ` });
    await page.evaluate(async () => {
      const form = document.getElementById('MiniOrderForm');
      form.classList.add('ct-qa-mini-layout');
      form.style.height = ''; form.style.left = '0'; form.style.right = '0';
      const fields = form.querySelector('form');
      fields.classList.add('MiniOrderForm_FormMiniOrdenPanel');
      const top = document.createElement('div');
      top.className = 'MiniOrderForm_FormMiniOrdenPanel_row-top__div';
      const bottom = document.createElement('div');
      bottom.className = 'MiniOrderForm_FormMiniOrdenPanel_row-bottom__div';
      const [instrument, price, quantity, shown] = [...fields.children];
      top.append(instrument, price, quantity);
      bottom.append(shown);
      for (const text of ['Cuenta', 'Monto', 'Tipo', 'Vencimiento', 'Fecha']) {
        const field = document.createElement('div');
        field.textContent = text;
        (['Cuenta', 'Monto'].includes(text) ? top : bottom).append(field);
      }
      fields.append(top, bottom);
      const block = form.querySelector('.MiniOrderForm_buttonsBlock');
      const declarations = document.createElement('div');
      declarations.className = 'MiniOrderForm_checkBoxesBlock';
      declarations.textContent = 'DDJJ';
      block.before(declarations);
      block.querySelector(':scope > .ButtonLimpiar').classList.add('OrderButton');
      for (const [name, className] of [['Vender', 'ButtonVender'], ['Comprar', 'ButtonComprar']]) {
        const button = document.createElement('button');
        button.type = 'button'; button.textContent = name;
        button.className = 'OrderButton ' + className; block.prepend(button);
      }
      await chrome.storage.local.set({ InstrumentPresets: { AL30: [1000, 500, 100, 50, 30, 20, 10, 5, 4, 3, 2, 1]
        .map(cantidad => ({ cantidad, mostrar: 0 })) } });
    });
    const ticket = page.locator('#MiniOrderForm');
    await label('Precio').focus();
    await ticket.getByRole('button', { name:'1k', exact:true }).waitFor();
    equal(await ticket.locator('.ButtonPreset').count(), 12, 'Twelve layout presets loaded');
    const ticketValues = () => page.locator('#MiniOrderForm input:not([type="checkbox"])').evaluateAll(es => es.map(e => e.value));
    const initialValues = await ticketValues();
    const readLayout = () => ticket.evaluate(form => {
      const rect = e => { const r = e.getBoundingClientRect(); return { x:r.x, y:r.y, width:r.width, height:r.height, right:r.right, bottom:r.bottom }; };
      const native = [...form.querySelectorAll('.MiniOrderForm_buttonsBlock > button')].map(rect);
      const buttons = [...form.querySelectorAll('.ButtonPreset')];
      const grid = form.querySelector('.preset-inline');
      const menu = form.querySelector('.preset-panel:popover-open');
      const trigger = form.querySelector('.preset-overflow');
      const fields = [...form.querySelectorAll('form > div > div, .MiniOrderForm_checkBoxesBlock')]
        .map(rect).filter(r => r.width && r.height);
      const inline = grid ? [...grid.children].map(rect) : [];
      const checkbox = grid?.querySelector('.instrument-autocomplete');
      const shortcut = grid?.querySelector('.preset-settings-button');
      return { form:rect(form), native, inline, fields, menu:menu && rect(menu), checkbox:checkbox && rect(checkbox),
        shortcut:shortcut && rect(shortcut),
        menuPresets:menu ? [...menu.querySelectorAll('.ButtonPreset')].map(rect) : [],
        presets:grid ? [...grid.querySelectorAll('.ButtonPreset')].map(rect) : [],
        trigger:trigger?.getClientRects().length ? rect(trigger) : null,
        overflow:grid && (grid.scrollWidth > grid.clientWidth + 1 || grid.scrollHeight > grid.clientHeight + 1),
        clippedLabels:buttons.filter(e => e.getClientRects().length &&
          e.firstElementChild.scrollWidth > e.firstElementChild.clientWidth + 1).map(e => e.textContent) };
    });
    const assertControlsFit = (layout, mode) => {
      const context = mode.name + ' at ' + mode.width;
      const [buy, sell, clear] = layout.native;
      equal(layout.form.height, mode.height, `Matriz form keeps its native height ${context}`);
      assert(clear.right < buy.x && buy.right < sell.x && Math.abs(layout.form.right - sell.right - 8) < 1,
        `Buy and sell at the far right ${context}`);
      assert(layout.inline.every(control => control.right <= clear.x &&
        layout.fields.every(r => r.right <= control.x || r.x >= control.right || r.bottom <= control.y || r.y >= control.bottom)),
        `Presets stay left of the actions and clear of the fields ${context}`);
      assert([...layout.native, ...layout.inline].every(r =>
        r.x >= layout.form.x && r.right <= layout.form.right + 1 && r.y >= layout.form.y && r.bottom <= layout.form.bottom + 1),
        `Controls fit without clipping ${context}`);
      if (layout.checkbox) {
        assert(layout.shortcut.x >= layout.checkbox.right && layout.shortcut.right <= clear.x,
          `Settings shortcut fits next to Autocomplete ${context}`);
      }
      assert(!layout.overflow, `Preset grid does not need a scrollbar ${context}`);
      equal(layout.clippedLabels, [], `Preset labels fit without truncation ${context}`);
    };
    const modes = [
      { name:'DesktopUltrawideExpanded', width:2048, height:125 },
      { name:'DesktopLargeExpanded', width:1600, height:125 },
      { name:'DesktopExpanded', width:1440, height:125 },
      { name:'DesktopUltrawideCollapsed', width:1920, height:56 },
      { name:'NotebookCollapsed', width:1024, height:56, sidePanels:true },
      { name:'NotebookExpanded', width:1024, height:140, column:true },
      { name:'TabletExpanded', width:768, height:160, column:true },
      { name:'TabletCollapsed', width:768, height:100, column:true },
    ];
    const setMode = async mode => {
      const { width } = mode;
      await page.setViewportSize({ width, height:1000 });
      await ticket.evaluate((form, {name,height,column,sidePanels}) => {
        form.className = ['ct-qa-mini-layout', name.endsWith('Expanded') ? 'ExpandedForm' : 'IsNotExpandedForm', name].join(' ');
        form.classList.toggle('ct-qa-column', !!column);
        Object.assign(form.style, {
          flexDirection:column ? 'column' : 'row',
          minHeight:`${height}px`, maxHeight:`${height}px`,
          left:sidePanels ? '40px' : '0', right:sidePanels ? '180px' : '0',
        });
      }, mode);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    };
    const nativePositions = [];
    let hasPartialOverflow = false;
    for (const mode of modes) {
      await setMode(mode);
      const layout = await readLayout();
      assertControlsFit(layout, mode);
      nativePositions.push(layout.native);
      for (let i = 1; i < layout.presets.length; i++) {
        const prior = layout.presets[i - 1], preset = layout.presets[i];
        if (Math.abs(prior.y - preset.y) < 1) assert(Math.abs(preset.x - prior.right - 8) < 1, 'Consistent horizontal spacing');
      }
      equal(await ticketValues(), initialValues, 'Layout preserves ticket values');
      if (mode.width === 2048) {
        equal(layout.presets.length, 12, 'All 12 presets fit on ultrawide desktop');
        assert(new Set(layout.presets.map(preset => preset.y)).size >= 2, 'Presets wrap to the next row');
      }
      if (mode.width === 2048 || mode.width === 1920) {
        assert(layout.checkbox && layout.presets.length > 0 && layout.presets.every(preset => preset.y >= layout.checkbox.bottom),
          'Autocomplete sits alone above the presets when they cannot share a single row');
      }
      if (layout.trigger && layout.presets.length > 0) hasPartialOverflow = true;
    }
    assert(hasPartialOverflow, 'Medium layouts keep the presets that fit, with the remaining presets in the menu');
    pass('SM-11', 'Presets wrap to the left of the actions without a scrollbar or any change to native form heights');
    await setMode(modes[0]);
    const slot = ticket.locator('.preset-slot');
    await slot.evaluate(el => { el.style.inlineSize = '76px'; });
    const narrowTrigger = ticket.getByRole('button', {name:'Presets de cantidad'});
    await narrowTrigger.waitFor();
    equal(await ticket.locator('.preset-inline .ButtonPreset').count(), 2,
      'A single column can still use its available rows for presets');
    await narrowTrigger.click();
    const narrowMenu = ticket.locator('.preset-panel:popover-open');
    await narrowMenu.getByRole('button', { name:'Configurar cantidades rápidas de AL30' }).click();
    await narrowMenu.waitFor({state:'hidden'});
    await page.getByRole('heading', {name:'AL30', exact:true}).waitFor();
    await b('Volver a Matriz').click();
    assert(await narrowTrigger.evaluate(el => document.activeElement === el), 'Closing settings restores focus to the menu trigger');
    equal(await ticketValues(), initialValues, 'Opening settings from the menu preserves ticket values');
    await narrowTrigger.click();
    await narrowMenu.waitFor();
    await narrowMenu.getByRole('button', { name:'100', exact:true }).focus();
    await slot.evaluate(el => { el.style.inlineSize = ''; });
    await ticket.locator('.preset-panel:popover-open').waitFor({state:'detached'});
    equal(await ticket.locator('.preset-inline .ButtonPreset').count(), 12,
      'Resizing moves every preset inline and closes the menu');
    equal(await ticket.locator('.preset-inline .ButtonPreset:focus').textContent(), '100',
      'A preset that moves out of the menu retains keyboard focus');
    await slot.evaluate(el => { el.style.inlineSize = '76px'; });
    await narrowTrigger.waitFor();
    assert(await narrowTrigger.evaluate(el => document.activeElement === el),
      'A preset that moves into the closed menu hands focus to its trigger');
    await narrowTrigger.click();
    await narrowMenu.getByRole('button', { name:'Configurar cantidades rápidas de AL30' }).click();
    await page.getByRole('heading', {name:'AL30', exact:true}).waitFor();
    await slot.evaluate(el => { el.style.inlineSize = ''; });
    const inlineShortcut = ticket.locator('.preset-inline .preset-settings-button');
    await inlineShortcut.waitFor();
    await b('Volver a Matriz').click();
    assert(await inlineShortcut.evaluate(el => document.activeElement === el), 'Closing settings focuses the current shortcut after reflow');
    await page.evaluate(() => {
      const save = chrome.storage.local.set;
      chrome.storage.local.set = values => {
        if (!('AutocompleteInstrument:AL30' in values)) return save(values);
        return new Promise((_, reject) => {
          window.ctRejectAutocompleteSave = () => {
            chrome.storage.local.set = save;
            reject(Error('Simulated delayed storage failure'));
          };
        });
      };
    });
    const autocomplete = ticket.getByRole('checkbox', { name:'Autocompletar para AL30' });
    await autocomplete.click();
    await page.waitForFunction(() => typeof window.ctRejectAutocompleteSave === 'function');
    await slot.evaluate(el => { el.style.inlineSize = '76px'; });
    await narrowTrigger.click();
    const menuCheckbox = narrowMenu.getByRole('checkbox', { name:'Autocompletar para AL30' });
    assert(await menuCheckbox.isDisabled(), 'A pending save stays disabled when the checkbox moves to the menu');
    await page.evaluate(() => window.ctRejectAutocompleteSave());
    await narrowMenu.getByRole('alert').waitFor();
    await slot.evaluate(el => { el.style.inlineSize = ''; });
    await inlineShortcut.waitFor();
    await ticket.locator('.preset-inline').getByRole('alert').waitFor();
    await autocomplete.check();
    await ticket.locator('.preset-inline').getByRole('alert').waitFor({state:'hidden'});
    await autocomplete.uncheck();
    pass('SM-11-autocomplete', 'A pending save and its error follow Autocomplete between the inline grid and menu');
    await ticket.locator('.ButtonComprar').focus();
    for (const className of ['ButtonVender', 'ButtonLimpiar']) {
      await page.keyboard.press('Tab');
      assert(await ticket.locator('button:focus').evaluate((el, cls) => el.classList.contains(cls), className),
        'Expanded form keeps the native action tab sequence');
    }
    await page.keyboard.press('Tab');
    equal(await ticket.locator('input[type="checkbox"]:focus').count(), 1, 'Tab reaches Autocomplete');
    await page.keyboard.press('Tab');
    equal(await ticket.locator('.preset-settings-button:focus').count(), 1, 'Tab reaches preset settings');
    await page.keyboard.press('Tab');
    equal(await ticket.locator('.ButtonPreset:focus').textContent(), '1k', 'Tab reaches the first preset');
    await page.evaluate(() => chrome.storage.local.set({ InstrumentPresets: { GD30: [{cantidad:400, mostrar:0}] } }));
    await label('Instrumento').fill('GD30 (CI)'); await label('Precio').focus();
    await ticket.getByRole('button', { name:'400', exact:true }).waitFor();
    const singleRow = await readLayout();
    assert(singleRow.checkbox && singleRow.checkbox.bottom > singleRow.presets[0].y && singleRow.checkbox.right <= singleRow.presets[0].x,
      'Autocomplete shares the row when the controls all fit');
    await page.evaluate(() => chrome.storage.local.set({ InstrumentPresets: undefined }));
    await label('Instrumento').fill('AO20 (CI)'); await label('Precio').focus();
    await ticket.getByRole('button', { name:'300k/100k', exact:true }).waitFor();
    equal(await ticket.locator('.ButtonPreset').count(), 10, 'Ten default AO2 presets loaded');
    for (const [i, mode] of modes.entries()) {
      await setMode(mode);
      const layout = await readLayout();
      assertControlsFit(layout, mode);
      equal(layout.native, nativePositions[i], 'Changing instrument and preset count preserves action coordinates');
    }
    pass('SM-11-labels', 'Ten default AO2 presets remain legible, with action coordinates unchanged');
    await setMode(modes.find(mode => mode.sidePanels));
    const overflowButton = ticket.getByRole('button', {name:'Presets de cantidad'});
    await overflowButton.waitFor();
    equal(await overflowButton.getAttribute('aria-expanded'), 'false', 'Compact menu starts collapsed');
    await ticket.locator('.ButtonComprar').focus();
    for (const className of ['ButtonVender', 'ButtonLimpiar']) {
      await page.keyboard.press('Tab');
      equal(await ticket.locator('button:focus').evaluate((el, cls) => el.classList.contains(cls), className), true,
        'Compact form keeps native actions together in the tab sequence');
    }
    await page.keyboard.press('Tab');
    equal(await ticket.locator('.preset-inline .ButtonPreset:focus').textContent(), '300k/100k',
      'Tab reaches the preset in the first available row');
    await page.keyboard.press('Tab');
    assert(await overflowButton.evaluate(el => document.activeElement === el), 'Tab reaches the compact preset menu');
    await page.keyboard.press('Enter');
    await ticket.locator('.preset-panel:popover-open').waitFor();
    const opened = await readLayout();
    assert(opened.menuPresets.every(preset => preset.x >= opened.menu.x && preset.right <= opened.menu.right),
      'Menu wraps its presets without horizontal scrolling');
    assert(Math.abs(opened.menu.bottom - opened.form.y) < 1, 'Preset menu is anchored above the form');
    assert(Math.abs(opened.menu.x - opened.trigger.x) < 1,
      `Preset menu starts at the overflow button (${opened.menu.x}px vs ${opened.trigger.x}px)`);
    equal(opened.form.height, 56, 'Opening the preset menu preserves the native form height');
    await page.keyboard.press('Escape');
    await ticket.locator('.preset-panel:popover-open').waitFor({state:'hidden'});
    await page.waitForFunction(() => document.querySelector('.preset-overflow').getAttribute('aria-expanded') === 'false');
    await overflowButton.click();
    await ticket.getByRole('button', { name:'100k/50k', exact:true }).click();
    await ticket.locator('.preset-panel:popover-open').waitFor({state:'hidden'});
    equal(await label('Cantidad').inputValue(), '100000', 'Choosing a preset closes the menu and fills the ticket');
    pass('SM-11-column', 'Compact and column layouts keep the native action row and a keyboard-accessible menu aligned with its button');

    await page.evaluate(() => chrome.storage.local.set({ InstrumentPresets: { LONG: Array.from({ length: 360 },
      (_, index) => ({ cantidad: index + 1, mostrar: 0 })) } }));
    await label('Instrumento').fill('LONG (CI)'); await label('Precio').focus();
    await overflowButton.click();
    const longMenu = ticket.locator('.preset-panel:popover-open');
    await setMode(modes.find(mode => mode.name === 'DesktopUltrawideCollapsed'));
    const nearEdge = await readLayout();
    assert(Math.abs(nearEdge.menu.right - nearEdge.trigger.right) < 1 && nearEdge.menu.x >= 0,
      'A wide menu aligns with the right edge of the overflow button when it would overflow the viewport');
    await setMode(modes.find(mode => mode.sidePanels));
    const resized = await readLayout();
    assert(resized.menu.x >= 0 && resized.menu.right <= page.viewportSize().width &&
      (Math.abs(resized.menu.x - resized.trigger.x) < 1 || Math.abs(resized.menu.right - resized.trigger.right) < 1),
      'The open preset menu follows the overflow button after resizing');
    await page.keyboard.press('Escape');
    await longMenu.waitFor({state:'hidden'});
    await overflowButton.click();
    const reopened = await readLayout();
    assert(Math.abs(reopened.menu.x - reopened.trigger.x) < 1,
      'Reopening the preset menu uses left alignment when there is room');
    const lastPreset = longMenu.getByRole('button', { name: '360', exact: true });
    await lastPreset.scrollIntoViewIfNeeded();
    assert(await longMenu.evaluate(el => el.scrollTop > 0 && el.scrollWidth <= el.clientWidth + 1),
      'Long preset lists can scroll vertically within the overflow menu');
    await lastPreset.click();
    equal(await label('Cantidad').inputValue(), '360', 'Last preset remains reachable in a long list');
    assertControlsFit(await readLayout(), modes.find(mode => mode.sidePanels));
    pass('SM-11-menu', 'The menu flips at the viewport edge, follows its button on resize, and scrolls long lists inside the menu');

    await setMode(modes[0]);
    await page.evaluate(() => chrome.storage.local.set({ InstrumentPresets: { CUSTOM: [
      { cantidad: 1234567, mostrar: 1012345 }, { cantidad: 500, mostrar: 0 }, { cantidad: 1234567, mostrar: 1023456 },
    ] } }));
    await label('Instrumento').fill('CUSTOM (CI)'); await label('Precio').focus();
    const inline = ticket.locator('.preset-inline');
    await inline.getByRole('button', {name:'500', exact:true}).waitFor();
    equal(await inline.locator('.ButtonPreset').allTextContents(), ['500'], 'Only presets with room for the full label are inline');
    await overflowButton.click();
    equal(await longMenu.locator('.ButtonPreset').allTextContents(), ['1.234567m/1.012345m', '1.234567m/1.023456m'],
      'The menu displays both quantities in full and preserves their order');
    equal((await readLayout()).clippedLabels, [], 'Long labels remain fully legible');
    await longMenu.getByRole('button', {name:'1.234567m/1.023456m', exact:true}).click();
    equal(await label('Cantidad').inputValue(), '1234567', 'The chosen preset fills its total');
    equal(await label('Cantidad a mostrar').inputValue(), '1023456', 'The chosen preset fills its exact displayed quantity');
    pass('SM-11-long-labels', 'Different quantities with long labels remain distinguishable and apply exactly');

    await label('Instrumento').fill(''); await label('Precio').focus();
    await page.waitForFunction(() => !document.querySelector('#MiniOrderForm .ButtonPreset'));
    for (const [i, mode] of modes.entries()) {
      await setMode(mode);
      const layout = await readLayout();
      assertControlsFit(layout, mode);
      equal(layout.native, nativePositions[i], 'Hiding presets preserves action coordinates');
    }
    pass('SM-11-empty', 'Empty ticket preserves the coordinates of the action buttons');
  } else if (group === 'quotes') {
    await openSimulator();
    await page.evaluate(() => { const c = window.mainStore.securityStore.options.find(c => c.id === 'call-100'); c.md.ask = undefined; c.md.asz = undefined; c.md.lst = 9; c.md.seq++; });
    await page.waitForFunction(() => document.querySelector('[aria-label="Comprar DEMO CALL 100 en simulación"]')?.innerText.includes('—'));
    await selectCall(); equal(await b('Editar Precio pata 1').innerText(), '9', 'Missing ask uses last trade');
    await selectCall(); equal(await b('Quitar pata 1').count(), 0, 'Repeated quote deselects');
    await page.evaluate(() => { const c = window.mainStore.securityStore.options.find(c => c.id === 'call-100'); c.md.lst = undefined; c.md.seq++; });
    // Wait on the public last-price cell, then choose the unavailable quote.
    await label('Cambiar columna Volumen nominal de Calls').selectOption('last');
    await page.waitForFunction(() => document.querySelector('[aria-label="Último precio operado DEMO CALL 100"]').textContent === '—');
    await selectCall(); equal(await b('Editar Precio pata 1').innerText(), '—', 'Missing ask and last require manual premium');
    const load = b('Cargar Op. · compra de DEMO CALL 100 en el Mini Order Form');
    assert(await load.isDisabled(), 'Cannot preload absent quote');
    await b('Fijar 10 contratos').click();
    await b('Vender DEMO PUT 100 en simulación').click();
    equal(await page.locator('.ct-sim-quantity-stepper .ct-sim-cell-value').allTextContents(), ['+10', '−1'], 'Call buy and put sell sides');
    pass('SM-04', 'Call/put selection, deselection, last-trade fallback, missing premium and blocked preload');
    const strike = value => page.locator(`tr[data-option-strike="${value}"] th[scope="row"]`);
    const dragQuote = async (source, target, { highlight, cancel = false } = {}) => {
      await source.scrollIntoViewIfNeeded();
      await target.scrollIntoViewIfNeeded();
      const from = await source.boundingBox(), to = await target.boundingBox();
      await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
      await page.mouse.down();
      try {
        await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
        if (highlight) await page.locator(`tr[data-option-strike="${highlight}"] th.ct-opt-strike-target`).waitFor();
        if (cancel) await page.keyboard.press('Escape');
      } finally {
        await page.mouse.up();
      }
    };
    const ask100 = b('Comprar DEMO CALL 100 en simulación'), ask120 = b('Comprar DEMO CALL 120 en simulación');
    const bid100 = b('Vender DEMO PUT 100 en simulación'), bid90 = b('Vender DEMO PUT 90 en simulación');
    equal(await ask120.getAttribute('draggable'), 'false', 'Unselected quote cannot start a drag');
    await dragQuote(ask100, strike(120), { highlight: 120, cancel: true });
    equal(await ask100.getAttribute('aria-pressed'), 'true', 'Escape leaves the source selected');
    equal(await ask120.getAttribute('aria-pressed'), 'false', 'Escape cancels the move');
    equal(await page.locator('.ct-opt-strike-target').count(), 0, 'Escape clears the highlight');
    await dragQuote(ask100, b('Vender DEMO PUT 120 en simulación'));
    equal(await ask100.getAttribute('aria-pressed'), 'true', 'Other type and side cannot receive the drag');
    await dragQuote(ask100, ask120, { highlight: 120 });
    equal(await ask120.getAttribute('aria-pressed'), 'true', 'ASK moves to higher strike');
    equal(await ask100.getAttribute('aria-pressed'), 'false', 'Original quote is deselected');
    equal(await b('Editar Contratos pata 1').innerText(), '+10', 'Move retains selected quantity');
    equal(await b('Editar Precio pata 1').innerText(), '4,1', 'Move uses destination ASK');
    await dragQuote(ask120, strike(100));
    equal(await ask120.getAttribute('aria-pressed'), 'true', 'Drop rejected when the destination has no ASK');
    await page.evaluate(() => {
      const put = window.mainStore.securityStore.options.find(option => option.id === 'put-100');
      put.md.bid = put.md.ask;
      put.md.seq++;
    });
    await page.waitForFunction(() => document.querySelector('[aria-label="Vender DEMO PUT 100 en simulación"]').title.includes('cerrado o cruzado'));
    assert(await b('Comprar DEMO PUT 100 en simulación').isDisabled(), 'Cannot select the other side of a crossed book');
    await bid100.hover();
    assert(await b('Cargar Op. · venta de DEMO PUT 100 en el Mini Order Form').isDisabled(), 'Cannot preload a crossed quote');
    await dragQuote(bid100, strike(90), { highlight: 90 });
    equal(await bid90.getAttribute('aria-pressed'), 'true', 'BID moves to lower strike');
    equal(await b('Editar Precio pata 2').innerText(), '5,9', 'Move uses destination BID');
    await b('Vender DEMO CALL 110 en simulación').click();
    await dragQuote(ask120, strike(110));
    equal(await ask120.getAttribute('aria-pressed'), 'true', 'Drop rejected when the contract already has a leg');
    equal(await b('Vender DEMO CALL 110 en simulación').getAttribute('aria-pressed'), 'true', 'Existing leg is preserved');
    await page.getByRole('tab', { name: 'Análisis', exact: true }).click();
    await page.getByText('VI por pata', { exact: true }).click();
    equal(await b('Editar VI pata 1').innerText(), '45,00', 'Move uses destination IV');
    pass('SM-04-drag', 'Native BID/ASK drag reprices the leg, handles crossed source and Escape, and rejects mismatched, missing or occupied targets');
    await reset();
    await page.evaluate(() => {
      const call = window.mainStore.securityStore.options.find(option => option.id === 'call-100');
      call.book = { askBook1: 8.25, aszBook1: 20 };
    });
    await openSimulator();
    const askPrice = (strike, price) => page.waitForFunction(({ strike, price }) =>
      document.querySelector(`[aria-label="Comprar DEMO CALL ${strike} en simulación"] .ct-opt-quote-value`)?.textContent === '$ ' + price,
    { strike, price });
    await askPrice(100, '8,25');
    await page.evaluate(() => {
      const market = window.mainStore;
      market.dmaWebSocket.socket = {};
      const call = market.securityStore.options.find(option => option.id === 'call-100');
      call.book.askBook1 = 9.5;
    });
    await askPrice(100, '9,5');
    await page.evaluate(() => {
      const market = window.mainStore;
      market.dmaWebSocket.socket = {};
      // This fresh quote confirms Armado published the snapshot for the new socket.
      const other = market.securityStore.options.find(option => option.id === 'call-110');
      Object.assign(other.md, { seq: 1, ask: 6.25 });
    });
    await askPrice(110, '6,25');
    equal(await ask100.locator('.ct-opt-quote-value').innerText(), '—', 'The second reconnect hides unchanged depth in Armado');
    await page.evaluate(() => {
      const call = window.mainStore.securityStore.options.find(option => option.id === 'call-100');
      call.book.askBook1 = 9.75;
      call.md.seq = 1;
    });
    await askPrice(100, '9,75');
    pass('SM-04-reconnect', 'Armado oculta la profundidad retenida tras dos reconexiones y recupera la punta al llegar una secuencia nueva.');
  } else if (group === 'columns') {
    await openSimulator(); await b('Configurar cadena de opciones').click();
    await page.getByRole('checkbox', { name: 'Volumen nominal', exact: true }).uncheck();
    await page.getByRole('checkbox', { name: 'Mid', exact: true }).check();
    await b('Mover Mid hacia el borde').click(); await b('Listo').click();
    const columns = () => page.locator('select[aria-label^="Cambiar columna"]').evaluateAll(es => es.map(e => e.value));
    const reloadColumns = async expected => {
      await page.reload(); await openSimulator();
      await page.waitForFunction(expected => {
        const values = [...document.querySelectorAll('select[aria-label^="Cambiar columna"]')].map(element => element.value);
        return JSON.stringify(values) === JSON.stringify(expected);
      }, expected);
    };
    const expected = await columns();
    assert(expected.includes('mid') && !expected.includes('volume'), 'Columns changed');
    equal(expected.slice(0, expected.length / 2), expected.slice(expected.length / 2).reverse(), 'Mirrored call/put columns');
    await reloadColumns(expected);
    await label('Cambiar columna Mid de Calls').selectOption('volume');
    equal(await label('Cambiar columna Volumen nominal de Puts').inputValue(), 'volume', 'Header change mirrored');
    for (const fixed of ['BID · Vender', 'ASK · Comprar', 'VI', 'Strike']) assert(await page.getByRole('columnheader', { name: fixed, exact: true }).count() > 0, `Fixed ${fixed}`);
    pass('SM-05', 'Hide/show/reorder, reload persistence, mirrored header replacement and fixed columns');
    await b('Configurar cadena de opciones').click();
    for (const name of ['Extrínseco Bid', 'Extrínseco Ask']) await page.getByRole('checkbox', { name, exact: true }).check();
    const beforeMove = await columns();
    const movedCalls = beforeMove.slice(0, beforeMove.length / 2);
    const bidIndex = movedCalls.indexOf('extrinsicBid');
    assert(bidIndex > 0, 'Bid can move toward the edge');
    [movedCalls[bidIndex - 1], movedCalls[bidIndex]] = [movedCalls[bidIndex], movedCalls[bidIndex - 1]];
    await b('Mover Extrínseco Bid hacia el borde').click(); await b('Listo').click();
    const extrinsicColumns = await columns();
    equal(extrinsicColumns, [...movedCalls, ...movedCalls.toReversed()], 'Bid actually moves and both sides mirror the new order');
    await reloadColumns(extrinsicColumns);
    await label('Cambiar columna Extrínseco Bid de Calls').selectOption('extrinsicAsk');
    const swapped = await columns();
    const swappedCalls = movedCalls.map(column => column === 'extrinsicBid' ? 'extrinsicAsk' : column === 'extrinsicAsk' ? 'extrinsicBid' : column);
    equal(swapped, [...swappedCalls, ...swappedCalls.toReversed()], 'Bid/Ask actually swap positions and both sides mirror the new order');
    const metric = async (name, expected) => {
      await page.waitForFunction(({ name, expected }) => document.querySelector(`[aria-label="${name}"]`)?.textContent === expected, { name, expected });
    };
    for (const kind of ['CALL', 'PUT']) {
      await metric(`Extrínseco Bid DEMO ${kind} 100`, '7,9');
      await metric(`Extrínseco Ask DEMO ${kind} 100`, '8,1');
    }
    pass('SM-05-extrinsic-columns', 'Bid/Ask columns selectable, reorderable, persisted, mirrored and swappable from headers');
    await page.evaluate(() => {
      const options = window.mainStore.securityStore.options;
      const call = options.find(c => c.id === 'call-90');
      Object.assign(call.md, { bid: 8, bsz: 100, ask: undefined, asz: undefined }); call.md.seq++;
      const put = options.find(c => c.id === 'put-110');
      Object.assign(put.md, { bid: undefined, bsz: undefined, ask: 10, asz: 100 }); put.md.seq++;
      for (const id of ['call-110', 'put-90']) {
        const c = options.find(c => c.id === id);
        Object.assign(c.md, { bid: 1.25, bsz: 100, ask: 1.75, asz: 100 }); c.impliedVolatility = undefined; c.md.seq++;
      }
    });
    await metric('Extrínseco Bid DEMO CALL 90', '-2'); await metric('Extrínseco Ask DEMO CALL 90', '—');
    await metric('Extrínseco Bid DEMO PUT 110', '—'); await metric('Extrínseco Ask DEMO PUT 110', '0');
    for (const symbol of ['CALL 110', 'PUT 90']) {
      await metric(`Extrínseco Bid DEMO ${symbol}`, '1,25'); await metric(`Extrínseco Ask DEMO ${symbol}`, '1,75');
    }
    pass('SM-05-extrinsic-values', 'ATM/ITM/OTM calls and puts, one-sided books, zero/negative extrinsic and missing VI');
    await page.evaluate(() => {
      const options = window.mainStore.securityStore.options;
      const call = options.find(c => c.id === 'call-100'); call.md.bsz = 0; call.md.seq++;
      const put = options.find(c => c.id === 'put-100'); put.md.ask = 0; put.md.seq++;
    });
    await metric('Extrínseco Bid DEMO CALL 100', '—'); await metric('Extrínseco Ask DEMO CALL 100', '8,1');
    await metric('Extrínseco Bid DEMO PUT 100', '7,9'); await metric('Extrínseco Ask DEMO PUT 100', '—');
    await page.evaluate(() => { window.mainStore.webSocketConnectionStatus = false; });
    for (const kind of ['CALL', 'PUT']) {
      await metric(`Extrínseco Bid DEMO ${kind} 100`, '—'); await metric(`Extrínseco Ask DEMO ${kind} 100`, '—');
    }
    await page.evaluate(() => {
      window.mainStore.webSocketConnectionStatus = true;
      const options = window.mainStore.securityStore.options;
      const call = options.find(c => c.id === 'call-100'); call.md.bsz = 100; call.md.seq++;
      const put = options.find(c => c.id === 'put-100'); put.md.ask = 8.1; put.md.seq++;
      for (const underlying of window.mainStore.securityStore.underlyingsForMatrix) underlying.md.seq++;
    });
    await metric('Extrínseco Bid DEMO CALL 100', '7,9'); await metric('Extrínseco Ask DEMO PUT 100', '8,1');
    pass('SM-05-extrinsic-freshness', 'Invalid own price/size hides only that side; disconnect clears metrics and reconnect restores them');
    await reset();
    await page.evaluate(() => {
      const options = window.mainStore.securityStore.options;
      Object.assign(options.find(c => c.id === 'call-100').greeks, { ggg: .00123, ggt: -.42, ggv: 1.25 });
      Object.assign(options.find(c => c.id === 'put-100').greeks, { ggt: -0, ggv: '1,25' });
    });
    await openSimulator();
    const analysis = page.getByRole('tab', { name: 'Análisis', exact: true });
    const build = page.getByRole('tab', { name: 'Armado', exact: true });
    const selectManualRate = async () => {
      await analysis.click();
      await page.getByText('Supuestos de valuación', { exact: true }).click();
      await label('Origen de la tasa').selectOption('manual');
      equal(await label('Tasa anual continua %').inputValue(), '0', 'Manual rate for Greek comparison');
      await build.click();
    };
    await selectManualRate();
    await b('Configurar cadena de opciones').click();
    const source = label('Fuente de Gamma, Theta y Vega');
    equal(await source.inputValue(), 'theoretical', 'Theoretical default');
    for (const name of ['Gamma teórica', 'Vega teórica']) await page.getByRole('checkbox', { name, exact: true }).check();
    await b('Listo').press('Enter');
    await selectCall();
    const theoreticalLabels = ['Gamma teórica', 'Theta teórico', 'Vega teórica'].map(name => name + ' DEMO CALL 100');
    const theoreticalValues = await Promise.all(theoreticalLabels.map(name => label(name).innerText()));
    assert(theoreticalValues.every(value => value !== '—' && value !== ''), 'All three theoretical Greeks are calculated');
    await analysis.click();
    const before = await pnl();
    await build.click();
    await b('Configurar cadena de opciones').click();
    await source.press('End');
    await page.waitForFunction(() => document.querySelector('.ct-opt-greek-source select')?.value === 'matriz');
    await b('Listo').press('Enter');
    for (const [name, text] of [['Gamma', '0,00123'], ['Theta', '-0,42'], ['Vega', '1,25']])
      await metric(`${name} de Matriz DEMO CALL 100`, text);
    for (const [name, text] of [['Gamma', '—'], ['Theta', '0'], ['Vega', '—']])
      await metric(`${name} de Matriz DEMO PUT 100`, text);
    await page.evaluate(() => { window.mainStore.securityStore.options.find(c => c.id === 'call-100').greeks.ggv = 1.5; });
    await metric('Vega de Matriz DEMO CALL 100', '1,5');
    await analysis.click();
    equal(await pnl(), before, 'Analysis is unchanged by the source');
    await reloadColumns(await columns());
    await selectManualRate();
    await b('Configurar cadena de opciones').click();
    equal(await source.inputValue(), 'matriz', 'Native source persists');
    await source.selectOption('theoretical');
    await page.getByRole('checkbox', { name: 'Gamma teórica', exact: true }).waitFor();
    await b('Listo').press('Enter');
    for (const [index, name] of theoreticalLabels.entries()) await metric(name, theoreticalValues[index]);
    pass('SM-05-greeks', 'Default and persisted source, raw numbers, zero, missing data, updates, unchanged analysis and all three BSM values with a manual rate');
  } else if (group === 'tooltip') {
    await openSimulator(); const trigger = b('VI 35,00 % · DEMO CALL 100');
    await trigger.click();
    await page.getByRole('tooltip').getByText('Probabilidad teórica al vencimiento', { exact: true }).waitFor();
    const text = (await page.getByRole('tooltip').innerText()).replace(/\s/g, ' ');
    for (const term of ['48 %', '52 %', 'Delta', 'Theta', 'Gamma', 'Vega']) assert(text.includes(term), `Tooltip ${term}`);
    await page.keyboard.press('Escape'); equal(await page.getByRole('tooltip').count(), 0, 'Escape closes');
    await trigger.click(); await page.getByRole('heading', { name: 'ChuchoTriz', exact: true }).click();
    equal(await page.getByRole('tooltip').count(), 0, 'Outside click closes');
    await page.evaluate(() => { const c = window.mainStore.securityStore.options.find(c => c.id === 'call-100'); c.impliedVolatility = undefined; c.md.seq++; });
    await b('VI sin dato · DEMO CALL 100').click();
    await page.getByRole('tooltip').getByText(/Probabilidades y griegas teóricas no disponibles/).waitFor();
    equal(await page.getByRole('tooltip').getByText('Delta', { exact: true }).count(), 0, 'No invented Greeks without IV');
    pass('SM-06', 'IV tooltip values, Escape/outside dismissal, missing-IV state');
  } else if (group === 'preload') {
    for (const [side, verb, price] of [['buy', 'Comprar', '8.1'], ['sell', 'Vender', '7.9']]) {
      await reset(); await openSimulator();
      await b(`${verb} DEMO CALL 100 en simulación`).click();
      await b('Fijar 10 contratos').click();
      await b(`Cargar Op. · ${side === 'buy' ? 'compra' : 'venta'} de DEMO CALL 100 en el Mini Order Form`).click();
      await page.waitForFunction(price => document.querySelector('#cantidad').value === '10' && Number(document.querySelector('#precio').value.replace(',', '.')) === Number(price), price);
      equal(await label('Instrumento').inputValue(), 'DEMO CALL 100', 'Native ticket instrument');
      await page.locator('#MiniOrderForm').getByRole('button', { name: 'Limpiar', exact: true }).click();
    }
    await openSimulator(); await b('Editar Precio pata 1').click(); await label('Precio pata 1').fill('1'); await label('Precio pata 1').press('Enter');
    await b('Cargar venta de la pata 1 en el Mini Order Form').click();
    await page.waitForFunction(() => document.querySelector('#precio').value === '1' && document.querySelector('#cantidad').value === '10');
    await page.locator('#MiniOrderForm').getByRole('button', { name: 'Limpiar', exact: true }).click();
    pass('SM-10', 'BID/ASK preload quantity 10 and edited leg price; only fake ticket, cleared');
  } else if (group === 'position') {
    await openSimulator(); await loadPosition();
    await value('Cantidad posición CALL 110', '−1');
    await value('Prima histórica CALL 100', '');
    await b('Cotizaciones').click(); await selectCall();
    await b('Posición actual').click(); await b('Cotizaciones').click();
    equal(await b('Editar Contratos pata 1').innerText(), '+1', 'Adjustment kept across modes');
    pass('SM-08', 'Imported +2/-1 position, unknown premiums blank, adjustments survive mode switches');
  } else if (group === 'operations') {
    await page.evaluate(() => chrome.storage.local.set({ OptionsOperationsLocale:'es-AR' }));
    await openSimulator();
    await selectCall();
    const draft = await b('Editar Contratos pata 1').innerText();
    const tabs = page.getByRole('tablist', { name: 'Vistas del simulador' });
    equal(await tabs.getByRole('tab').allTextContents(), ['Armado', 'Análisis', 'Entre bases', 'Operaciones'], 'Simulator tab order');
    equal(await b('Operaciones de opciones').count(), 0, 'No separate menu entry');
    await simulatorTab('Armado').press('End');
    await b('Copiar Calls y Puts').waitFor();
    assert(await simulatorTab('Operaciones').evaluate(tab => tab === document.activeElement), 'End selects and focuses Operations');
    const operations = page.getByRole('tabpanel', { name: 'Operaciones', exact: true });
    await operations.getByRole('table', { name: 'Calls', exact: true }).waitFor();
    const tablesFit = await operations.locator('.ct-operations-table').evaluateAll(tables =>
      tables.map(table => table.scrollWidth <= table.clientWidth + 1));
    equal(tablesFit, [true, true], 'Calls and Puts show all columns at desktop width');
    equal(await page.getByLabel('Subyacente de opciones', { exact: true }).count(), 0, 'Operations hides the chain controls');
    equal(await page.locator('.ct-sim-topbar').getByRole('combobox').count(), 2, 'Both format selectors share the topbar with the tabs');
    const numberFormat = page.getByRole('combobox', { name:'Formato de números', exact:true });
    const dateFormat = page.getByRole('combobox', { name:'Formato de fecha', exact:true });
    equal(await numberFormat.inputValue(), 'es-AR', 'Legacy preference retained for numbers');
    equal(await dateFormat.inputValue(), 'es-AR', 'Legacy preference retained for dates');
    const grouping = page.getByRole('checkbox', { name: 'Agrupar por strike', exact: true });
    assert(await grouping.isChecked(), 'Executions grouped by default');
    equal(await page.getByRole('table', { name: 'Calls', exact: true }).locator('tbody tr').count(), 2, 'Grouped call rows');
    await grouping.uncheck();
    await simulatorTab('Operaciones').press('ArrowRight');
    equal(await b('Editar Contratos pata 1').innerText(), draft, 'Wrapping back to Armado retains the draft');
    await page.evaluate(async () => {
      const store = window.mainStore.orderEventStore;
      const rows = await store.getOrderEventsForAccountReport('DEMO-NO-BROKER');
      store.getOrderEventsForAccountReport = async () => rows.filter(row => row.id !== 2);
    });
    await simulatorTab('Armado').press('ArrowLeft');
    await b('Copiar Calls y Puts').waitFor();
    assert(await grouping.isChecked(), 'Grouping defaults on re-entry');
    const callQuantities = await page.getByRole('table', { name: 'Calls', exact: true }).locator('tbody tr td:nth-child(2)').allTextContents();
    assert(callQuantities.includes('2') && !callQuantities.includes('8'), 'Re-entry reads the updated report automatically');
    await page.evaluate(() => {
      const store = window.mainStore.orderEventStore;
      const read = store.getOrderEventsForAccountReport;
      store.getOrderEventsForAccountReport = async account => {
        const rows = await read(account);
        return [...rows, { ...rows.find(row => row.id === 1), id: 2, lastQty: 6, lastPx: 16 }];
      };
    });
    await b('Actualizar desde Matriz').click();
    await b('Copiar Calls y Puts').waitFor();
    await grouping.uncheck();
    await numberFormat.selectOption('es-AR');
    await dateFormat.selectOption('es-AR');
    const displayedRows = [];
    for (const kind of ['Calls', 'Puts']) {
      displayedRows.push(...await page.getByRole('table', { name:kind, exact:true }).locator('tbody tr')
        .evaluateAll(rows => rows.map(row => [...row.querySelectorAll('td')].map(cell => cell.textContent))));
    }
    await page.evaluate(() => { window.ctCopyOriginal = navigator.clipboard.writeText; window.ctCopy = ''; navigator.clipboard.writeText = async text => { window.ctCopy = text; }; });
    try {
      await b('Copiar Calls y Puts').click(); await page.waitForFunction(() => window.ctCopy.length > 0);
      const copy = await page.evaluate(() => window.ctCopy);
      const data = copy.split('\n').filter(line => line.includes('\t')).map(line => line.split('\t'));
      equal(data, displayedRows, 'Copied operation dates, signed quantities, strikes, premiums match the tables');
      assert(copy.includes('OPERACIONES CALLS') && copy.includes('OPERACIONES PUTS'), 'Both sections');
      await page.evaluate(async () => {
        const store = window.mainStore.orderEventStore;
        const rows = await store.getOrderEventsForAccountReport('DEMO-NO-BROKER');
        const call = rows.find(row => row.securityId.startsWith('call-'));
        const put = rows.find(row => row.securityId.startsWith('put-'));
        for (const row of [call, put]) {
          const contract = await window.mainStore.securityStore.getSecurity(row.securityId);
          contract.refData.strikePrice = 1234.5; contract.refData.maturityDateStr = '20261218';
        }
        const transactTime = new Date(2026, 10, 16, 12).toISOString();
        store.getOrderEventsForAccountReport = async () => [
          { ...call, id:101, lastQty:2, lastPx:1234.56, transactTime },
          { ...put, id:102, lastQty:3, lastPx:12.75, transactTime },
        ];
      });
      await b('Actualizar desde Matriz').click(); await b('Copiar Calls y Puts').waitFor();
      for (const numbers of ['es-AR', 'en-US']) {
        for (const dates of ['es-AR', 'en-US']) {
          await numberFormat.selectOption(numbers); await dateFormat.selectOption(dates);
          const operationDate = dates === 'es-AR' ? '16/11/2026' : '11/16/2026';
          const expiry = dates === 'es-AR' ? '18/12/2026' : '12/18/2026';
          const strike = numbers === 'es-AR' ? '1.234,5' : '1,234.5';
          const premium = numbers === 'es-AR' ? '1.234,56' : '1,234.56';
          const putPremium = numbers === 'es-AR' ? '12,75' : '12.75';
          const tableCells = kind => page.getByRole('table', { name:kind, exact:true }).locator('tbody td').allTextContents();
          equal(await tableCells('Calls'), [operationDate, '2', strike, premium], `Call grid ${numbers}/${dates}`);
          equal(await tableCells('Puts'), [operationDate, '-3', strike, putPremium], `Put grid ${numbers}/${dates}`);
          equal(await page.locator('.ct-operations-group time').innerText(), expiry, 'Displayed header expiry');
          const callLine = `${operationDate}\t2\t${strike}\t${premium}`, putLine = `${operationDate}\t-3\t${strike}\t${putPremium}`;
          for (const [scope, expected] of [['Calls', callLine], ['Puts', putLine],
            ['both', `OPERACIONES CALLS (SIN PROMEDIOS)\n${callLine}\n\nOPERACIONES PUTS (SIN PROMEDIOS)\n${putLine}`]]) {
            await page.evaluate(() => { window.ctCopy = ''; });
            const copyButton = scope === 'both'
              ? page.locator('.ct-operations-group > .ct-operations-heading > .ct-operations-copy-button')
              : page.locator('.ct-operations-side').filter({ has:page.getByRole('table', { name:scope, exact:true }) }).locator('.ct-operations-copy-button');
            await copyButton.click(); await page.waitForFunction(() => window.ctCopy.length > 0);
            equal(await page.evaluate(() => window.ctCopy), expected, `${scope} clipboard ${numbers}/${dates}`);
          }
        }
      }
      pass('SM-09-formats', 'Independent date/number combinations update both grids, header and raw clipboard for Calls, Puts and both');
    } finally { await page.evaluate(() => { navigator.clipboard.writeText = window.ctCopyOriginal; delete window.ctCopyOriginal; delete window.ctCopy; }); }
    pass('SM-09', 'Automatic load/re-entry refresh, grouping by default, manual refresh and clipboard over synthetic executions');
    await numberFormat.selectOption('es-AR'); await dateFormat.selectOption('en-US');
    await page.reload(); await b('Copiar Calls y Puts').waitFor();
    equal(await simulatorTab('Operaciones').getAttribute('aria-selected'), 'true', 'The existing Operations URL opens the nested tab after reload');
    equal(await numberFormat.inputValue(), 'es-AR', 'Number preference survives reload');
    equal(await dateFormat.inputValue(), 'en-US', 'Date preference survives reload independently');
    pass('SM-09-format-storage', 'Legacy regional setting inherited and independent mixed preferences preserved across reload');
  } else if (group === 'analysis') {
    await openSimulator(); await selectCall();
    const outputs = () => page.locator('.ct-sim-inspect output').allTextContents();
    const before = await outputs(); await page.getByRole('tab', { name: 'Análisis', exact: true }).click();
    equal(await outputs(), before, 'Shared analysis results');
    equal(await page.locator('.ct-sim-scenario-results tbody tr').count(), 25, '25 scenarios');
    await b('Fecha Vencimiento').click(); const expiry = await outputs(); equal(expiry[0], expiry[1], 'Theory equals payoff at expiry');
    const path = () => page.locator('.ct-sim-chart .ct-sim-expiry-line').getAttribute('d');
    const auto = await path(); await b('Ampliar rango de precios').click(); assert(await path() !== auto, 'Zoom changes curve coordinates');
    await b('Ajustar').click(); equal(await path(), auto, 'Fit restores auto extent');
    await page.getByText('Supuestos de valuación', { exact: true }).click();
    assert((await label('Tasa automática de valuación').innerText()).includes('Caución ARS 7 días'), 'Automatic caucion reference');
    await label('Origen de la tasa').selectOption('manual'); await field('Tasa anual continua %', '30');
    await label('Origen de la tasa').selectOption('automatic'); await label('Origen de la tasa').selectOption('manual');
    equal(await label('Tasa anual continua %').inputValue(), '30', 'Manual rate survives switching');
    pass('SM-07/RG-08', 'Shared views, 25 scenarios, expiry, zoom/fit and automatic/manual rate');
  } else if (group === 'oracle') {
    await openSimulator(); await b('+ Pata manual').click();
    await edit('Precio pata 1', '8'); await edit('Strike pata 1', '100');
    await page.getByRole('tab', { name: 'Análisis', exact: true }).click();
    await page.getByText('Supuestos de valuación', { exact: true }).click();
    await field('Precio de referencia', '100'); await field('Factor monetario por contrato', '100');
    await field('Otros gastos de entrada', '0'); await b('Fecha Vencimiento').click();
    for (const [price, expected] of [['90', -801.94], ['100', -801.94], ['110', 198.06]]) { await field('Precio del escenario', price); equal(await pnl(), expected, `Long call at ${price}`); }
    await page.getByRole('tab', { name: 'Armado', exact: true }).click(); await edit('Contratos pata 1', '-1');
    await page.getByRole('tab', { name: 'Análisis', exact: true }).click();
    for (const [price, expected] of [['90', 798.06], ['100', 798.06], ['110', -201.94]]) { await field('Precio del escenario', price); equal(await pnl(), expected, `Short call at ${price}`); }
    pass('RG-04', 'Independent manual call payoff oracle at 90/100/110, long and short');
  } else if (group === 'editing') {
    await openSimulator(); await selectCall();
    const quantities = await page.locator('.ct-sim-quantity-stepper .ct-sim-cell-value').allTextContents();
    const premium = await b('Editar Precio pata 1').innerText();
    await page.getByRole('tab', { name: 'Análisis', exact: true }).click();
    const before = await page.locator('.ct-sim-inspect output').allTextContents();
    await page.getByText('VI por pata', { exact: true }).click(); await edit('VI pata 1', '45');
    const after = await page.locator('.ct-sim-inspect output').allTextContents();
    equal(after[0], before[0], 'Per-leg IV does not change expiry P&L');
    assert(after[1] !== before[1], 'Per-leg IV changes theoretical P&L');
    await page.getByRole('tab', { name: 'Armado', exact: true }).click();
    equal(await page.locator('.ct-sim-quantity-stepper .ct-sim-cell-value').allTextContents(), quantities, 'IV preserves contracts');
    equal(await b('Editar Precio pata 1').innerText(), premium, 'IV preserves entry premium');
    await b('Quitar pata 1').click(); equal(await b('Quitar pata 1').count(), 0, 'Remove leg');
    pass('RG-03-editing', 'Per-leg IV changes only theoretical value; premium/quantity preserved; remove leg');
  } else if (group === 'accounting') {
    await openSimulator(); await loadPosition();
    await field('Prima histórica CALL 100', '8'); await field('Prima histórica CALL 110', '6');
    await field('Costo promedio por nominal', '90'); await field('Gastos de la posición', '40'); await field('Resultado realizado neto', '200');
    await label('Incluir posición actual en Análisis').check(); equal(await pnl(), 160, 'Position expiry includes premiums/nominals/costs/realized');
    await field('Nominales del subyacente', '200'); equal(await pnl(), 1160, 'Edited nominal quantity adds 1000 at spot');
    await reloadPosition(); await value('Nominales del subyacente', '100'); equal(await pnl(), 160, 'Reload restores broker quantity and saved cost');
    await b('Cotizaciones').click(); await selectCall();
    await label('Incluir posición actual en Análisis').uncheck(); equal(await pnl(), -811.96, 'Adjustment alone excludes historical costs');
    await label('Incluir posición actual en Análisis').check(); equal(await pnl(), -651.96, 'Position plus adjustment without duplicate costs');
    await page.reload(); await openSimulator(); await loadPosition();
    await value('Prima histórica CALL 100', '8'); await value('Prima histórica CALL 110', '6');
    await value('Costo promedio por nominal', '90'); await value('Gastos de la posición', '40'); await value('Resultado realizado neto', '200');
    pass('RG-05', 'Independent total 160, edited nominals 1160, isolated adjustment -811.96, combined -651.96, saved accounting survives reload');
  } else if (group === 'scope') {
    await openSimulator(); await loadPosition(); await field('Prima histórica CALL 100', '8');
    await page.evaluate(() => { window.mainStore.portfolioStore.detailedPositionReport.types[0].securitiesDetailed[0].detailedPositions[0].totalCurrentSize = 3; });
    await reloadPosition(); await value('Cantidad posición CALL 100', '+3'); await value('Prima histórica CALL 100', '8');
    await b('Ver aviso de prima histórica CALL 100').click(); await b('Confirmar prima histórica CALL 100').click();
    await page.evaluate(() => { window.mainStore.profileStore.activeAccount = 'DEMO-SECOND'; });
    await reloadPosition(); await value('Prima histórica CALL 100', '');
    await field('Prima histórica CALL 100', '12');
    await page.evaluate(() => { window.mainStore.profileStore.activeAccount = 'DEMO-NO-BROKER'; });
    await reloadPosition(); await value('Prima histórica CALL 100', '8');
    await page.evaluate(() => { window.mainStore.portfolioStore.detailedPositionReport.types[0].securitiesDetailed[0].detailedPositions[0].totalCurrentSize = -3; });
    await reloadPosition(); await value('Cantidad posición CALL 100', '−3'); await value('Prima histórica CALL 100', '');
    pass('RG-06', 'Changed quantity retains premium for review, account cost separation, side reversal clears premium');
    await reset();
    // Extend only the fake external catalogue/report with a second maturity.
    await page.evaluate(() => {
      const store = window.mainStore.securityStore;
      const maturity = new Date(); maturity.setDate(maturity.getDate() + 60);
      const stamp = `${maturity.getFullYear()}${String(maturity.getMonth() + 1).padStart(2, '0')}${String(maturity.getDate()).padStart(2, '0')}`;
      const next = store.options.map(option => ({ ...option, id: 'next-' + option.id, symbolStr: 'NEXT ' + option.symbolStr,
        fixSymbol: 'NEXT ' + option.fixSymbol, refData: { ...option.refData, maturityDateStr: stamp }, md: { ...option.md } }));
      store.options = [...store.options, ...next];
      const originalFind = store.findSecurityFromId, originalGet = store.getSecurity;
      store.findSecurityFromId = id => next.find(option => option.id === id) ?? originalFind(id);
      store.getSecurity = async id => next.find(option => option.id === id) ?? originalGet(id);
      window.mainStore.portfolioStore.detailedPositionReport.types[0].securitiesDetailed.push({ detailedPositions: [
        { tradingSymbol: 'NEXT DEMO FIX call 100', totalCurrentSize: 4, totalCollateralSize: 0 },
      ] });
    });
    await openSimulator(); await loadPosition(); await field('Prima histórica CALL 100', '8');
    const expiries = await label('Vencimiento de opciones').evaluate(e => [...e.options].map(o => o.value).filter(Boolean));
    equal(expiries.length, 2, 'Two fixture maturities');
    await b('Nueva simulación').click(); await label('Vencimiento de opciones').selectOption(expiries[1]);
    await b('Posición actual').click(); await value('Cantidad posición CALL 100', '+4'); await value('Prima histórica CALL 100', '');
    await field('Prima histórica CALL 100', '12');
    await b('Nueva simulación').click(); await label('Vencimiento de opciones').selectOption(expiries[0]); await b('Posición actual').click();
    await value('Prima histórica CALL 100', '8');
    pass('RG-06-chain', 'Distinct expirations do not inherit premiums; returning restores original chain cost');
  } else if (group === 'roll') {
    await openSimulator(); await loadPosition();
    await b('Rolar posición CALL 110').click(); await b('Rolar a 120').click(); await b('Usar mínimo sin débito').click();
    let dialog = page.getByRole('dialog');
    assert((await dialog.innerText()).includes('166,64 ARS'), 'Short roll net 166.64 with 0.242% fees');
    await field('Gastos del rolado (%)', '1'); assert((await dialog.innerText()).includes('156,1 ARS'), 'Short roll net 156.10 with 1% fees');
    await b('Cargar en Cotizaciones →').click();
    equal(await page.locator('.ct-sim-quantity-stepper .ct-sim-cell-value').allTextContents(), ['+1', '−2'], 'Short roll closing and opening quantities');
    for (const name of ['Comprar DEMO CALL 110 en simulación', 'Vender DEMO CALL 120 en simulación'])
      equal(await b(name).getAttribute('draggable'), 'false', 'Roll legs are not draggable');
    assert(await label('Incluir posición actual en Análisis').isChecked(), 'Roll includes current position');
    await b('Limpiar ajustes').click(); await b('Posición actual').click();
    await b('Rolar posición CALL 100').click(); await b('Rolar a 110').click(); await b('Usar máximo sin débito').click();
    assert((await dialog.innerText()).includes('353,22 ARS'), 'Long roll net 353.22');
    await b('Cargar en Cotizaciones →').click();
    equal(await page.locator('.ct-sim-quantity-stepper .ct-sim-cell-value').allTextContents(), ['−2', '+2'], 'Long roll closing and opening quantities');
    await b('Limpiar ajustes').click(); await b('Posición actual').click();
    await page.evaluate(() => { const c = window.mainStore.securityStore.options.find(c => c.id === 'call-120'); c.md.bsz = 0; c.md.seq++; });
    await b('Rolar posición CALL 110').click();
    await page.waitForFunction(() => document.querySelector('[aria-label="Rolar a 120"]')?.disabled);
    assert(await b('Cargar en Cotizaciones →').isDisabled(), 'Missing liquidity blocks loading');
    await page.keyboard.press('Escape'); equal(await page.getByRole('dialog').count(), 0, 'Roll dialog Escape');
    pass('RG-07', 'Bought/sold rolls, min/max financing, fees 0.242/1%, two legs, unavailable liquidity and Escape');
  } else if (group === 'limits') {
    await openSimulator(); await b('Elegir estrategia').click();
    await page.locator('[data-family-name="butterfly"]').click();
    const preview = await label('Patas de la plantilla').innerText();
    for (const expected of ['Compra 1× DEMO CALL 90', 'Venta 2× DEMO CALL 100', 'Compra 1× DEMO CALL 110']) assert(preview.includes(expected), 'Butterfly preview ' + expected);
    await page.locator('[data-family-name="butterfly"]').locator('..').locator('.ct-sim-strategy-apply').click();
    equal(await page.locator('.ct-sim-leg-strike').allTextContents(), ['90', '100', '110'], 'Preview/build strikes');
    equal(await page.locator('.ct-sim-quantity-stepper .ct-sim-cell-value').allTextContents(), ['+1', '−2', '+1'], 'Preview/build proportions');
    assert(await b('Bajar cantidades de toda la estrategia').isDisabled(), 'Ratio floor cannot go below one');
    await b('Limpiar patas').click(); await selectCall();
    assert(await b('Reducir contratos pata 1').isDisabled(), 'Leg cannot cross zero');
    await edit('Contratos pata 1', '10000000000');
    assert(await b('Aumentar contratos pata 1').isDisabled(), 'Upper quantity limit');
    await edit('Contratos pata 1', '1');
    for (let i = 0; i < 3; i++) await b('Subir strikes de toda la estrategia').click();
    assert(await b('Subir strikes de toda la estrategia').isDisabled(), 'Outer upper strike boundary');
    for (let i = 0; i < 6; i++) await b('Bajar strikes de toda la estrategia').click();
    assert(await b('Bajar strikes de toda la estrategia').isDisabled(), 'Outer lower strike boundary');
    pass('RG-02-limits', 'Preview/build correspondence, quantity floor/ceiling, upper/lower chain boundaries');
  } else if (group === 'reader-errors') {
    await openOperations(); await b('Copiar Calls y Puts').waitFor();
    await page.evaluate(() => { window.mainStore.profileStore.activeAccount = 'DEMO-SECOND'; });
    await page.getByRole('alert').filter({ hasText: 'Cambió la cuenta' }).waitFor();
    equal(await b('Copiar Calls y Puts').count(), 0, 'Stale account executions removed');
    await page.evaluate(() => { window.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => []; });
    await b('Actualizar desde Matriz').click(); await page.getByText('No hay ejecuciones de opciones disponibles en el reporte de Matriz.', { exact: true }).waitFor();
    await page.evaluate(() => { window.mainStore.orderEventStore.getOrderEventsForAccountReport = async () => { throw Error('synthetic-private-marker'); }; });
    await b('Actualizar desde Matriz').click(); await page.getByRole('alert').filter({ hasText: 'No se pudo leer' }).waitFor();
    assert(!(await page.getByRole('alert').innerText()).includes('synthetic-private-marker'), 'Reader sanitizes errors');
    await simulatorTab('Armado').click();
    await page.evaluate(() => { window.mainStore.portfolioStore.getDetailedPositionReport = async () => { throw Error('synthetic-private-marker'); }; });
    await b('Posición actual').click(); await page.getByText('No se pudo actualizar la posición de Matriz. Revisá la conexión y volvé a intentar.', { exact: true }).waitFor();
    await page.evaluate(() => { const report = window.mainStore.portfolioStore.detailedPositionReport; report.types = []; window.mainStore.portfolioStore.getDetailedPositionReport = async () => report; });
    await reloadPosition(); await page.getByText('No hay posición abierta en esta cadena. Podés ingresar una posición manual.', { exact: true }).waitFor();
    pass('SM-08/SM-09-errors', 'Empty/error readers and stale-account clearing, sanitized failures and recovery');
  } else if (group === 'option-bases') {
    await page.setViewportSize({ width: 1440, height: 670 });
    const openBases = async () => {
      await openSimulator();
      await page.waitForFunction(() => {
        const quote = document.querySelector('[aria-label="Comprar DEMO CALL 100 en simulación"]');
        return quote && !quote.disabled && !quote.innerText.includes('—');
      });
      const tab = page.getByRole('tab', { name: 'Entre bases', exact: true });
      await tab.click();
      await tab.and(page.locator('[aria-selected="true"]')).waitFor();
    };
    await openBases();
    const accessNotice = page.getByRole('tabpanel', { name: 'Entre bases' }).getByRole('status');
    await accessNotice.getByText('Disponible para usuarios de Cocos Pro', { exact: true }).waitFor();
    await accessNotice.getByText('Abrí Matriz desde Cocos Pro para consultar Entre bases.', { exact: true }).waitFor();
    equal(await page.getByRole('region', { name: 'Histórico entre bases' }).count(), 0, 'Restricted origin does not mount the feature');
    assert(await page.evaluate(() => !performance.getEntriesByType('resource').some(entry => /\/OptionsBases-[\w-]+\.js$/.test(entry.name))),
      'Restricted origin avoids loading the feature chunk');
    pass('bases-access', 'Aviso Cocos Pro en un origen ajeno, sin montar ni descargar la vista.');

    // Emulate the allowed origin in the loopback fixture only. The shipped
    // package and the first (restricted) check use the exact production policy.
    const fixtureOrigin = new URL(fixtureUrl).origin;
    const scopedFiles = url => url.origin === fixtureOrigin &&
      (/^\/assets\/(?:OptionsSimulator|ChuchoTrizTools|matrizHost)-[\w-]+\.js$/.test(url.pathname) ||
        url.pathname === '/ratio-operations-reader.js');
    await page.route(scopedFiles, async route => {
      const response = await route.fetch();
      const body = (await response.text()).replaceAll('https://matriz.cocos.xoms.com.ar', fixtureOrigin);
      await route.fulfill({ response, body });
    });
    await reset();
    const seedBases = () => page.evaluate(() => {
      // Playwright's page.clock affects every tab in the shared context.
      // Fix the snapshot time only inside this fixture, including after reload.
      const today = Date.parse(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date()));
      Date.now = () => today + 20 * 3600 * 1000;
      const market = window.mainStore, store = market.securityStore;
      const underlying = store.underlyingsForMatrix[0];
      underlying.settlementType = '2';
      store.underlyingsForMatrix.push({ ...underlying, id: 'no-settlement', symbolStr: 'SIN PLAZO', settlementType: undefined });
      store.options.push({ ...store.options[0], id: 'other-option', underlying: 'no-settlement' });
      const sample = store.options.find(item => item.id === 'call-100');
      const originalGetSecurity = store.getSecurity.bind(store);
      store.getSecurity = async id => store.options.find(item => item.id === id) ?? originalGetSecurity(id);
      for (const strike of [40, 50, 60, 140, 150, 160]) {
        store.options.push({ ...sample, id: 'call-' + strike, symbolStr: 'DEMO CALL ' + strike,
          refData: { ...sample.refData, strikePrice: strike }, md: { ...sample.md } });
      }
      store.securities = [underlying, ...store.options];
      for (const base of store.options) {
        base.book = { bidBook1: base.md.bid - .1, askBook1: base.md.ask + .1, bszBook1: 90, aszBook1: 80 };
        Object.assign(base.md, { bsz: 25, asz: 15 });
        if (base.id.startsWith('put-')) base.refData.totalAmountFactor = 0.5;
        if (base.id === 'put-100') Object.assign(base.md, { lst: 14, bid: 13.75, ask: 14.25 });
        if (base.id === 'put-90') base.refData.roundLot = 50;
      }
      const at = (hour, minute, second = 0) => new Date(today + (hour * 3600 + minute * 60 + second) * 1000).toISOString();
      underlying.md.lstdStr = at(15, 44, 14);
      for (const base of store.options) base.md.lstdStr = at(-10, 0);
      store.options.find(base => base.id === 'put-70').md.lstdStr = at(13, 30);
      store.options.find(base => base.id === 'put-100').md.lstdStr = at(13, 41, 12);
      store.options.find(base => base.id === 'put-110').md.lstdStr = at(14, 42, 13);
      Object.assign(store.options.find(base => base.id === 'put-100').md, { von: 125, low: 10, hgh: 15 });
      window.basesHistoryReads = 0;
      window.basesPlotObservers = new Set();
      const NativeResizeObserver = window.ResizeObserver;
      window.ResizeObserver = class extends NativeResizeObserver {
        observe(element) {
          if (element.matches('.ct-bases-plot')) window.basesPlotObservers.add(this);
          super.observe(element);
        }
        disconnect() {
          window.basesPlotObservers.delete(this);
          super.disconnect();
        }
      };
      market.seriesStore = { getDailySeries: async id => {
        window.basesHistoryReads++;
        const base = store.securities.find(row => row.id === id);
        return { series: Array.from({ length: 28 }, (_, i) => ({ date: today - (27 - i) * 86_400_000,
          close: i === 27 ? 999999 : base.md.lst + (i - 15) / 10,
          low: base.md.lst + (i - 15) / 10 - 1, high: base.md.lst + (i - 15) / 10 + 1,
          volume: (id === 'put-70' && i !== 24) || (id === 'put-100' && i === 19) || (id === underlying.id && i === 26) ? 0 : 10 })) };
      } };
    });
    await seedBases();
    await openBases();
    const panel = page.getByRole('region', { name: 'Histórico entre bases' });
    await panel.getByRole('table', { name: 'Radar de pares' }).waitFor();
    equal(await panel.getByLabel('Cantidad de bases', { exact: true }).inputValue(), '10', 'Radar defaults to ten bases');
    const center = panel.getByLabel('Centrar bases', { exact: true });
    await center.locator('option:checked').filter({ hasText: 'ATM 100' }).waitFor({ state: 'attached' });
    await panel.getByRole('button', { name: 'Desplazar a bases mayores' }).click();
    equal(await center.inputValue(), '110', 'Arrow advances one strike');
    await center.selectOption('');
    await panel.locator('.ct-bases-picker summary').click();
    await panel.getByRole('button', { name: 'Limpiar', exact: true }).click();
    for (const name of ['100', '110']) await panel.locator('.ct-bases-picker').getByRole('button', { name, exact: true }).click();
    await panel.getByRole('button', { name: 'Aplicar (2)' }).click();
    equal(await panel.locator('.ct-bases-matrix tbody tr').count(), 2, 'Custom radar can show just two strikes');
    await panel.getByLabel('Cantidad de bases', { exact: true }).selectOption('10');
    equal(await panel.getByLabel('Subyacente de bases').locator('option').count(), 1, 'Only history-eligible underlyings are selectable');
    await panel.getByRole('button', { name: 'Par 100/110', exact: true }).click();
    await panel.getByRole('heading', { name: 'Bull Call 100/110' }).waitFor();
    await panel.getByText('15 disponibles en el libro', { exact: false }).waitFor();
    const radar = panel.getByRole('table', { name: 'Radar de pares' });
    const radarSource = panel.getByLabel('Fuente del Radar', { exact: true });
    const checkAxes = async (kind, exact) => {
      const result = await radar.evaluate(table => {
        const columns = [...table.querySelectorAll('thead th')].slice(1);
        const rows = [...table.tBodies[0].rows];
        const marks = headers => headers.map(h => h.dataset.zone);
        const cuts = els => els.flatMap((el, i) => el.hasAttribute('data-divider') ? [i] : []);
        const arrows = headers => headers.flatMap((h, i) => {
          const marker = h.querySelector('.ct-radar-itm');
          return marker ? [[i, marker.textContent]] : [];
        });
        const vertical = getComputedStyle(columns.find(c => c.hasAttribute('data-divider')), '::after');
        const horizontal = getComputedStyle(rows.find(r => r.hasAttribute('data-divider')).cells[0], '::before');
        // Chrome snaps a 1px CSS border to physical pixels at fractional display scales.
        const probe = document.createElement('div');
        probe.style.cssText = 'position:absolute;visibility:hidden;border:1px dashed';
        document.body.append(probe);
        const thin = getComputedStyle(probe).borderLeftWidth;
        probe.remove();
        return { thin, strikes: columns.map(h => Number(h.firstChild.textContent)), cols: marks(columns),
          rows: marks(rows.map(row => row.cells[0])), xs: cuts(columns), ys: cuts(rows),
          aligned: rows.every(row => cuts([...row.cells].slice(1)).join() === cuts(columns).join()),
          colArrows: arrows(columns), rowArrows: arrows(rows.map(row => row.cells[0])),
          vertical: [vertical.borderLeftWidth, vertical.borderLeftStyle],
          horizontal: [horizontal.borderTopWidth, horizontal.borderTopStyle] };
      });
      const expected = result.strikes.map(k => exact && k === 100 ? 'ATM' : (k < (exact ? 100 : 101)) === (kind === 'call') ? 'ITM' : 'OTM');
      const cuts = expected.flatMap((zone, i) => i && expected[i - 1] !== zone ? [i] : []);
      equal(result.cols, expected, 'Sale axis follows the underlying');
      equal(result.rows, expected, 'Purchase axis follows the underlying');
      equal(result.xs, cuts, 'Vertical dividers');
      equal(result.ys, cuts, 'Horizontal dividers');
      const edge = kind === 'call' ? expected.lastIndexOf('ITM') : expected.indexOf('ITM');
      equal(result.colArrows, [[edge, kind === 'call' ? '← ITM' : '→ ITM']], 'Column arrow points into ITM');
      equal(result.rowArrows, [[edge, kind === 'call' ? '↑ ITM' : '↓ ITM']], 'Row arrow points into ITM');
      equal(result.vertical, [result.thin, 'dashed'], 'Thin vertical divider');
      equal(result.horizontal, [result.thin, 'dashed'], 'Thin horizontal divider');
      assert(result.aligned, 'Lines use the existing gaps');
    };
    await radar.locator('.ct-radar-corner[data-reference=last]').waitFor();
    await checkAxes('call', true);
    equal(await radarSource.inputValue(), 'auto', 'Radar defaults to automatic pricing');
    const bull = radar.getByRole('button', { name: 'Par 100/110', exact: true });
    const bear = radar.getByRole('button', { name: 'Par 110/100', exact: true });
    equal(await panel.getByRole('button', { name: /Alcista|Bajista/ }).count(), 0, 'Direction comes from the selected triangle');
    equal(await radar.locator('tbody button').count(), 90, 'Ten strikes show both directions of each pair');
    equal(await radar.locator('.ct-bases-diagonal').count(), 10, 'Each diagonal cell contains an individual quote');
    equal(await radar.locator('.ct-bases-diagonal[title^="DEMO CALL 100 "] small').innerText(), '7,9 / 8,1',
      'The diagonal shows confirmed BID and ASK for the selected strike');
    const checkFlow = async (amount, debit) => {
      const { text, color } = await amount.evaluate(el => ({ text: el.innerText, color: getComputedStyle(el).color }));
      assert(text.startsWith(debit ? '−$ ' : '+$ '), 'Signed cash flow ' + text);
      const [r, g, b] = color.match(/\d+/g).map(Number);
      assert(debit ? r > Math.max(g, b) : g > Math.max(r, b), 'Cash color follows net sign in the current theme ' + color);
    };
    equal(await bull.locator('b').innerText(), '−$ 2,23', 'Bull Call buys the low ASK and sells the high BID');
    equal(await bear.locator('b').innerText(), '+$ 1,77', 'Bear Call uses the other sides of the book');
    await checkFlow(bull.locator('b'), true);
    await checkFlow(bear.locator('b'), false);
    await bull.hover();
    equal(await bear.evaluate(b => getComputedStyle(b).outlineStyle), 'dashed', 'Hover highlights the inverse');
    await bear.click();
    await panel.getByRole('heading', { name: 'Bear Call 100/110' }).waitFor();
    equal(await radar.locator('[aria-pressed=true]').count(), 1, 'Only one direction is selected');
    equal(await panel.locator('.ct-bases-ticket strong').innerText(), '+$ 1,77', 'Ticket follows the lower triangle');
    await checkFlow(panel.locator('.ct-bases-ticket strong'), false);
    await panel.getByLabel('Personalizar gastos del vertical').click();
    await panel.getByLabel('Gastos del vertical').fill('1.8');
    equal(await bear.locator('b').innerText(), '$ 0', 'Zero net cash is unsigned');
    equal(await bear.locator('b').getAttribute('data-flow'), null, 'Zero has no debit or credit color');
    await panel.getByLabel('Gastos del vertical').fill('2');
    await checkFlow(bear.locator('b'), true);
    await panel.getByLabel('Usar gastos automáticos').click();
    await bull.click();
    pass('bases-inverse', 'Ambos sentidos, puntas de la diagonal, resaltado del inverso y detalle del Bear Call.');
    const views = panel.getByRole('group', { name: 'Vistas entre bases' });
    const checkViews = async active => {
      equal(await views.locator('button[aria-pressed="true"]').innerText(), active, 'Selected view');
      const buttons = await views.getByRole('button').evaluateAll(items => items.map(button => {
        const icon = button.querySelector('svg[aria-hidden="true"]');
        const bounds = button.getBoundingClientRect();
        const glyph = icon?.getBoundingClientRect();
        return { name: button.innerText, top: bounds.top, height: bounds.height,
          fits: glyph && glyph.width > 0 && glyph.height > 0 && glyph.left >= bounds.left && glyph.right <= bounds.right
            && glyph.top >= bounds.top && glyph.bottom <= bounds.bottom && button.scrollWidth <= button.clientWidth + 1 };
      }));
      equal(buttons.map(item => item.name), ['Radar', 'Histórico', 'Curva de primas', 'Volumen'], 'View labels');
      assert(buttons.every(item => item.fits && item.top === buttons[0].top && item.height <= 26),
        `View icons and text fit one compact row in ${active}: ${JSON.stringify(buttons)}`);
    };
    for (const [width, height] of [[1440, 670], [2498, 825], [1024, 560]]) {
      await page.setViewportSize({ width, height });
      await checkViews('Radar');
      const layout = await radar.evaluate(table => {
        const columns = [...table.querySelectorAll('thead th[scope="col"]')].slice(1)
          .map(cell => cell.getBoundingClientRect().width);
        const buttons = [...table.querySelectorAll('tbody button')];
        return { columns, tallest: Math.max(...buttons.map(button => button.getBoundingClientRect().height)),
          clips: buttons.some(button => button.scrollWidth > button.clientWidth + 1),
          tableScrolls: table.parentElement.scrollWidth > table.parentElement.clientWidth + 1,
          pageScrolls: document.documentElement.scrollWidth > innerWidth };
      });
      equal(layout.columns.length, 10, 'Radar shows ten strikes from a larger chain');
      assert(Math.max(...layout.columns) - Math.min(...layout.columns) <= 2,
        `Radar strike columns have equal width at ${width}×${height}: ${layout.columns.join(', ')}`);
      assert(layout.tallest <= 38 && !layout.clips, `Radar cells stay compact and legible at ${width}×${height}`);
      equal(layout.tableScrolls, width < 2000, 'Radar scroll stays inside its card only when needed');
      if (layout.tableScrolls) {
        assert(await radar.evaluate(table => {
          const scroll = table.parentElement;
          scroll.scrollLeft = scroll.scrollWidth;
          const frame = scroll.getBoundingClientRect();
          const lastColumn = table.querySelector('thead th:last-child').getBoundingClientRect();
          const labels = [...table.querySelectorAll('tr > th:first-child')];
          return scroll.scrollLeft > 0 && lastColumn.right <= frame.right + 1 && labels.every(label => {
            const bounds = label.getBoundingClientRect();
            return bounds.left >= frame.left - 1 && bounds.right < lastColumn.left && label.scrollWidth <= label.clientWidth + 1;
          });
        }), 'The lower strikes and last column remain visible together at the right edge');
      }
      assert(!layout.pageScrolls, 'Radar does not widen the Matriz page');
    }
    await page.setViewportSize({ width: 1440, height: 670 });
    const moveSpot = value => page.evaluate(value => {
      const md = window.mainStore.securityStore.underlyingsForMatrix[0].md;
      md.lst = value;
      md.seq++;
    }, value);
    await moveSpot(119);
    await center.locator('option:checked').filter({ hasText: 'ATM 120' }).waitFor({ state: 'attached' });
    await radarSource.selectOption('close');
    await center.locator('option:checked').filter({ hasText: 'ATM 100' }).waitFor({ state: 'attached' });
    await moveSpot(100);
    await radarSource.selectOption('auto');
    await radar.locator('.ct-radar-corner[data-reference=last]').filter({ hasText: '$ 100' }).waitFor();
    pass('bases-radar-layout', 'Diez strikes del mismo ancho, filas compactas y desplazamiento dentro del Radar.');
    await panel.getByRole('button', { name: 'Puts', exact: true }).click();
    await panel.getByRole('heading', { name: 'Bull Put 100/110' }).waitFor();
    await radar.locator('.ct-radar-corner[data-reference=last]').waitFor();
    await checkAxes('put', true);
    assert(await panel.getByRole('button', { name: 'Ir a Armado' }).isDisabled(), 'Incompatible payoff scale blocks transfer');
    await panel.getByText(/prima y el ejercicio usan multiplicadores distintos/).waitFor();
    await bear.click();
    await panel.getByRole('heading', { name: 'Bear Put 100/110' }).waitFor();
    await bear.locator('b').filter({ hasText: '−$' }).waitFor();
    await bull.locator('b').filter({ hasText: '+$' }).waitFor();
    await checkFlow(bear.locator('b'), true);
    await checkFlow(bull.locator('b'), false);
    await checkFlow(panel.locator('.ct-bases-ticket strong'), true);
    pass('bases-signed-flow', 'Débitos y créditos con signo y color, incluidos flujo cero y cambio de signo por gastos.');
    equal(await radar.locator('button[aria-label="Par 100/90"]:disabled').count(), 1, 'Inverse respects incompatible lots');
    await panel.locator('.ct-bases-matrix [aria-pressed=true] .ct-bases-delta').filter({ hasText: /Δ [+-]?\d/ }).waitFor();
    pass('bases-radar', 'Calls y puts, dirección y tamaño confirmado en el libro.');
    const sourceReads = await page.evaluate(() => window.basesHistoryReads);
    const bookTable = panel.getByRole('table', { name: 'Detalle de puntas' });
    const checkQuantities = async visible => {
      const headers = await bookTable.locator('thead th').allTextContents();
      const levels = await bookTable.locator('tbody td:nth-child(2), tbody td:nth-child(3)').allTextContents();
      equal(headers.filter(text => text.includes('cant.')).length, visible ? 2 : 0, 'Only book headers mention sizes');
      assert(levels.some(text => text !== '—'), 'Available leg prices remain visible');
      equal(levels.some(text => text.includes(' · ')), visible, 'Only confirmed book pairs show quantities');
    };
    equal(await bear.getAttribute('data-source'), 'book', 'Confirmed book takes priority over trades');
    await checkQuantities(true);
    const grossDelta = await bear.locator('.ct-bases-delta').innerText();
    const automaticCash = await bear.locator('b').innerText();
    await panel.getByLabel('Personalizar gastos del vertical').click();
    await panel.getByLabel('Gastos del vertical').fill('1.25');
    assert(await bear.locator('b').innerText() !== automaticCash, 'Book cash includes manual charges');
    equal(await bear.locator('.ct-bases-delta').innerText(), grossDelta, 'Book delta remains gross when charges change');
    await radarSource.selectOption('last');
    assert(await panel.getByLabel('Gastos del vertical').isDisabled(), 'Manual charges are inactive for last trades');
    await bear.locator('.ct-bases-source').filter({ hasText: 'Últ.' }).waitFor();
    const ticket = panel.locator('.ct-bases-ticket');
    equal(await ticket.locator('time').allTextContents(), ['11:42:13', '10:41:12'], 'Last trades follow the direction of the legs');
    equal(await ticket.locator('strong').innerText(), await bear.locator('b').innerText(), 'Last price matches the selected cell');
    const lastCash = await bear.locator('b').innerText();
    await checkQuantities(false);
    equal(await radar.locator('[data-signal]').count(), 0, 'Last trades do not generate executable signals');
    const missingToday = radar.getByRole('button', { name: 'Par 80/100', exact: true });
    equal(await missingToday.getAttribute('data-source'), null, 'A prior-day trade cannot complete a vertical');
    await radarSource.selectOption('close');
    equal(await bear.getAttribute('data-source'), 'close', 'Manual close ignores available quotes and trades');
    await radar.locator('.ct-radar-corner[data-reference=close]').waitFor();
    await checkAxes('put', false);
    pass('bases-price-axis', 'Referencia de último y cierre, corte ITM/OTM en ambos ejes, Calls, Puts y ATM exacto.');
    assert(await panel.getByLabel('Usar gastos automáticos').isDisabled(), 'Close ignores broker charges');
    await checkQuantities(false);
    for (const cell of [bull, bear]) {
      const flow = await cell.locator('b').innerText();
      assert((await cell.getAttribute('title')).endsWith(' · ' + flow), 'Close tooltip matches the signed flow ' + flow);
    }
    equal(await radar.locator('[data-signal]').count(), 0, 'Closes do not generate executable signals');
    await page.evaluate(() => {
      const quote = window.mainStore.securityStore.options.find(base => base.id === 'put-100').md;
      quote.bsz = 0;
      quote.seq++;
    });
    await radarSource.selectOption('book');
    await bear.getByText('Sin puntas', { exact: true }).waitFor();
    equal(await bull.getAttribute('data-source'), 'book', 'The opposite direction still has both quotes');
    await radarSource.selectOption('auto');
    equal(await bear.getAttribute('data-source'), 'last', 'A missing bid falls back to both trades');
    await checkQuantities(false);
    await panel.getByLabel('Usar gastos automáticos').click();
    equal(await bear.locator('b').innerText(), lastCash, 'Automatic fallback stays gross under either fee setting');
    equal(await bull.getAttribute('data-source'), 'book', 'Auto chooses a source per direction');
    equal(await missingToday.getAttribute('data-source'), 'close', 'Incomplete trades fall back to the last common close');
    equal(await bear.getAttribute('data-signal'), null, 'Fallback prices do not trigger alerts');
    await page.evaluate(() => {
      const quote = window.mainStore.securityStore.options.find(base => base.id === 'put-100').md;
      quote.bsz = 25;
      quote.seq++;
    });
    await bear.locator('.ct-bases-source').filter({ hasText: 'Libro' }).waitFor();
    await checkQuantities(true);
    equal(await bear.locator('b').innerText(), automaticCash, 'Restored book uses broker fees again');
    equal(await page.evaluate(() => window.basesHistoryReads), sourceReads, 'Changing sources reuses the same closes');
    pass('bases-radar-source', 'Fuentes manuales, prioridad por sentido, horarios por pata y recuperación del libro.');
    await page.evaluate(() => {
      window.basesTodaySnapshots = [];
      window.addEventListener('message', event => {
        const { kind, method, params } = event.data ?? {};
        if (event.source === window && kind === 'request' && method === 'snapshot' && params?.bestOnly) {
          window.basesTodaySnapshots.push(params.ids);
        }
      });
    });
    equal(await panel.getByRole('button', { name: /^(Comparar par|Quitar par)$/ }).count(), 0, 'Radar has no comparison toggles');
    await panel.getByRole('button', { name: 'Ver histórico del par', exact: true }).click();
    await panel.getByRole('img', { name: 'Evolución de los pares por rueda' }).waitFor();
    await checkViews('Histórico');
    const selectedPair = panel.locator('.ct-bases-comparison button[aria-current="true"]');
    const summary = panel.getByRole('group', { name: 'Resumen del par' });
    await summary.locator('.ct-bases-now').filter({ hasText: 'Bear Put · Libro bruto' }).waitFor();
    await panel.locator('.ct-bases-level').waitFor({ state: 'attached' });
    await panel.getByLabel('Métrica histórica', { exact: true }).selectOption('relative');
    await summary.locator('.ct-bases-now').filter({ hasText: 'Medias BID/ASK' }).waitFor();
    await panel.getByLabel('Métrica histórica', { exact: true }).selectOption('fill');
    equal(await selectedPair.getAttribute('aria-label'), 'Quitar 100/110', 'Radar highlights the chosen pair');
    equal(await panel.getByLabel('Par de la tabla', { exact: true }).inputValue(), '100/110', 'Radar opens the selected pair');
    equal(await panel.locator('.ct-bases-plot g[data-selected=true]').getAttribute('data-series'), await selectedPair.getAttribute('data-series'), 'The chart highlights the selected pair');
    const comparisonLines = panel.locator('.ct-bases-series-line');
    equal(await comparisonLines.count(), 1, 'Radar first opens only the chosen pair');
    await panel.getByLabel('Agregar par comparado', { exact: true }).selectOption({ index: 1 });
    await comparisonLines.nth(1).waitFor({ state: 'attached' });
    equal(await comparisonLines.count(), 2, 'Historical view adds a comparison');
    const strokes = await comparisonLines.evaluateAll(lines => lines.map(line => parseFloat(getComputedStyle(line).strokeWidth)));
    assert(strokes[0] > strokes[1], 'Chosen pair stands out after adding a comparison');
    pass('bases-selected-history', 'El par del Radar queda resaltado en el gráfico y en la leyenda al sumar otra serie.');
    const table = panel.getByRole('table', { name: 'Cierres de opciones' });
    const closedRows = table.locator('tbody tr:not([data-day="today"])');
    await closedRows.nth(23).waitFor();
    equal(await closedRows.count(), 24, 'Today is shown in addition to the 24 closed sessions');
    const todayRow = table.locator('[data-day="today"]');
    await todayRow.getByRole('button', { name: 'Hoy · en curso', exact: true }).waitFor();
    await todayRow.getByText('11:42:13', { exact: true }).waitFor();
    equal(await todayRow.locator('td').nth(1).innerText(), '—', 'Today has no daily change without a dated native reference');
    await page.evaluate(() => {
      const underlying = window.mainStore.securityStore.underlyingsForMatrix[0];
      underlying.md.refp = underlying.md.lst / 1.05;
      // Anchor the previous close to the simulated Buenos Aires session, even after 21:00.
      underlying.md.refdStr = new Date(Date.parse(underlying.md.lstdStr) - 86400000).toISOString().slice(0, 10);
      underlying.md.seq++;
    });
    await todayRow.getByText('5%', { exact: true }).waitFor();
    equal(await todayRow.locator('td').nth(2).locator('time').innerText(), '10:41:12', 'Lower leg uses its local trade time');
    assert(await todayRow.locator('td').nth(5).innerText() !== '—', 'Current vertical requires both legs to have traded today');
    const historyChart = panel.getByRole('img', { name: 'Evolución de los pares por rueda' });
    await historyChart.locator('.ct-bases-live-dot').first().waitFor();
    const period = panel.getByLabel('Período de bases', { exact: true });
    await period.selectOption('all');
    equal(await closedRows.count(), 27, 'All available closed sessions');
    await historyChart.evaluate(svg => {
      const bounds = svg.getBoundingClientRect();
      svg.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: bounds.right - 25, clientY: bounds.top + 40 }));
    });
    await panel.locator('.ct-bases-plot-tip').getByText('Hoy', { exact: true }).waitFor();
    await period.selectOption('24');
    await panel.locator('.ct-bases-plot-tip').waitFor({ state: 'hidden' });
    await period.selectOption('all');
    equal(await panel.locator('.ct-bases-plot-tip').count(), 0, 'Expanding the history does not restore stale hover');
    await period.selectOption('24');
    await historyChart.waitFor();
    const liveRequests = await page.evaluate(() => window.basesTodaySnapshots);
    assert(liveRequests.some(ids => ids.length === 3 && ids.includes('put-100') && ids.includes('put-110')),
      'History reads only the selected puts and underlying before adding another pair');
    const closedReads = await page.evaluate(() => window.basesHistoryReads);
    await page.evaluate(() => {
      const quote = window.mainStore.securityStore.options.find(base => base.id === 'put-110').md;
      window.basesCurrentPutTime = quote.lstdStr;
      quote.lstdStr = new Date(Date.now() - 86400000).toISOString();
      quote.seq++;
    });
    await page.waitForFunction(() => {
      const row = document.querySelector('[data-day="today"]');
      return row?.querySelectorAll('td')[3]?.textContent === '—' && row.querySelectorAll('td')[5]?.textContent === '—';
    });
    await page.evaluate(() => {
      const quote = window.mainStore.securityStore.options.find(base => base.id === 'put-110').md;
      quote.lstdStr = window.basesCurrentPutTime;
      quote.seq++;
    });
    await todayRow.getByText('11:42:13', { exact: true }).waitFor();
    equal(await page.evaluate(() => window.basesHistoryReads), closedReads, 'Intraday ticks do not refresh daily closes');
    const latest = closedRows.first();
    equal(await latest.locator('td').first().innerText(), '—', 'Missing underlying close is left blank');
    equal(await latest.locator('td').nth(2).innerText(), '7,55', 'Option close is shown in ARS per nominal');
    assert(await latest.locator('td').nth(5).innerText() !== '—', 'Vertical close remains visible without the underlying close');
    equal(await closedRows.nth(7).locator('td').nth(2).innerText(), '—', 'Hueco de put sin operaciones');
    for (const label of ['Par de la tabla', 'Agregar par comparado']) {
      equal(await panel.getByLabel(label, { exact: true }).locator('option[value="90/100"]').count(), 0,
        'Incompatible lot sizes stay out of the historical selectors');
    }
    const layout = await panel.evaluate(root => {
      const chart = root.querySelector('.ct-bases-plot').getBoundingClientRect();
      const table = root.querySelector('.ct-bases-history-table').getBoundingClientRect();
      const bottom = root.closest('.ct-sim').getBoundingClientRect().bottom;
      return { beside: table.left > chart.right, fits: chart.bottom <= bottom + 1 && table.bottom <= bottom + 1,
        overflow: document.documentElement.scrollWidth > innerWidth };
    });
    assert(layout.beside && layout.fits && !layout.overflow, 'Compact historical chart and table fit in the panel at 1440×670');
    const reads = await page.evaluate(() => window.basesHistoryReads);
    await panel.getByLabel('Proporción directa').selectOption('2');
    equal(await page.evaluate(() => window.basesHistoryReads), reads, 'Proportion changes do not reload history');
    pass('bases-historical', 'Dos paneles lado a lado, cierres coincidentes, huecos y proporciones sin red.');
    await panel.getByRole('button', { name: 'Curva de primas', exact: true }).click();
    await panel.getByRole('img', { name: 'Primas por strike con base activa' }).waitFor();
    await checkViews('Curva de primas');
    await panel.getByLabel('Elegir base activa').selectOption('100');
    await panel.getByRole('heading', { name: 'Base 100', exact: true }).waitFor();
    assert(await panel.getByRole('table', { name: 'Desvíos por base' }).evaluate(el => el.scrollWidth <= el.parentElement.clientWidth + 1),
      'Curve detail shows all columns without horizontal scrolling');
    const wheel = panel.getByLabel('Rueda de la curva', { exact: true });
    const closedWheel = await wheel.locator('option:not([value="today"]):not([value="book"])').first().getAttribute('value');
    await wheel.selectOption('today');
    const curveRows = panel.getByRole('table', { name: 'Desvíos por base' });
    const baseline = panel.getByLabel('Cierre de referencia', { exact: true });
    equal(await baseline.inputValue(), closedWheel, 'Curve compares with latest closed wheel by default');
    equal(await panel.locator('.ct-bases-series-line').count(), 2, 'Two curves visible');
    await panel.getByRole('button', { name: 'Var. %', exact: true }).click();
    equal(await panel.locator('.ct-bases-series-line').count(), 1, 'Relative curve shows percentage changes');
    await baseline.selectOption({ index: 2 });
    await panel.getByRole('button', { name: 'Primas', exact: true }).click();
    await baseline.selectOption('off');
    equal(await panel.locator('.ct-bases-series-line').count(), 1, 'Overlay can be disabled');
    await baseline.selectOption(closedWheel);
    pass('bases-live-comparison', 'Cambio del vertical, libro vs. cierres y curva por base con referencia y variación.');
    await curveRows.getByText('10:41:12', { exact: true }).waitFor();
    const priorPut = curveRows.getByRole('row').filter({ has: page.getByRole('button', { name: '80', exact: true }) });
    equal(await priorPut.locator('td').first().innerText(), '—', 'A trade from a prior wheel is absent from today’s curve');
    equal(await priorPut.locator('td').nth(1).innerText(), '—', 'Missing trade has no timestamp');
    equal(await priorPut.locator('.ct-bases-change').innerText(), '—', 'Missing trade has no variation');
    await wheel.selectOption(closedWheel);
    pass('bases-today', 'Hoy en curso muestra las horas de ambas patas y un punto separado. La curva incluye solo las operaciones de hoy.');
    await page.evaluate(() => {
      const market = window.mainStore, socket = market.dmaWebSocket;
      const original = socket.addSubscription;
      window.basesBookTraffic = [];
      window.basesBookSnapshots = [];
      window.addEventListener('message', event => {
        const { kind, method, params } = event.data ?? {};
        if (event.source === window && kind === 'request' && method === 'snapshot' && params?.bestOnly) {
          window.basesBookSnapshots.push(params.ids);
        }
      });
      socket.addSubscription = function (topic, ids) {
        window.basesBookTraffic.push({ topic, ids });
        return original.call(this, topic, ids);
      };
      socket.socket = {};
      for (const security of market.securityStore.securities) security.md.seq = 1;
    });
    await wheel.selectOption('book');
    const liveCurve = panel.getByRole('img', { name: 'Primas por strike con base activa' });
    await liveCurve.locator('.ct-bases-whisker').first().waitFor({ state: 'attached' });
    const traffic = await page.evaluate(() => window.basesBookTraffic.flatMap(({ topic, ids }) => ids.map(id => [topic, id])));
    const activeIds = traffic.filter(([topic, id]) => topic === 'md' && id.startsWith('md.put-'));
    const oppositeIds = traffic.filter(([topic, id]) => topic === 'md' && id.startsWith('md.call-'));
    equal(activeIds.length, 7, 'Book curve subscribes to all seven active puts');
    equal(oppositeIds.length, 0, 'Book curve md subscriptions for the opposite kind');
    const requests = await page.evaluate(() => window.basesBookSnapshots);
    assert(requests.length > 0 && requests.every(ids => ids.length === 8 && !ids.some(id => id.startsWith('call-'))),
      'Book curve requests all seven puts and the underlying');
    equal(traffic.filter(([topic]) => topic === 'book').length, 0, 'Book curve needs native top only');
    const focusRow = panel.getByRole('table', { name: 'Desvíos por base' }).getByRole('row').filter({
      has: page.getByRole('button', { name: '100', exact: true }),
    });
    equal(await focusRow.locator('td').first().innerText(), '7', 'Put book midpoint is shown in ARS per nominal');

    await page.evaluate(() => { window.basesBookSnapshots = []; });
    await panel.getByRole('button', { name: 'Calls', exact: true }).click();
    await panel.getByRole('heading', { name: 'Curva de primas · Calls' }).waitFor();
    await liveCurve.locator('.ct-bases-whisker').first().waitFor({ state: 'attached' });
    const callRequests = await page.evaluate(() => window.basesBookSnapshots.filter(ids => ids.some(id => id.startsWith('call-'))));
    assert(callRequests.length >= 2 && callRequests.every(ids => ids.length <= 13 && !ids.some(id => id.startsWith('put-'))),
      'Call book curve stays within the top-of-book batch limit');
    equal(new Set(callRequests.flat()).size, 14, 'All thirteen calls and the underlying are covered');
    equal(await panel.locator('.ct-bases-curve-table tbody tr').count(), 13, 'Curve includes strikes beyond the radar');
    await panel.getByRole('button', { name: 'Histórico', exact: true }).click();
    await panel.getByLabel('Par de la tabla', { exact: true }).selectOption('40/160');
    await panel.getByRole('button', { name: 'Quitar 40/160' }).waitFor();
    await panel.getByRole('button', { name: 'Radar', exact: true }).click();
    await panel.getByRole('button', { name: 'Par 100/110', exact: true }).click();
    await panel.getByRole('button', { name: 'Ver histórico del par', exact: true }).click();
    equal(await panel.getByRole('button', { name: 'Quitar 40/160' }).count(), 1,
      'The comparison outside the radar window survives opening another pair');
    await panel.getByRole('button', { name: 'Quitar 100/110' }).click();
    await panel.getByRole('button', { name: 'Radar', exact: true }).click();
    await center.selectOption('110');
    await panel.getByRole('button', { name: 'Curva de primas', exact: true }).click();
    await panel.getByRole('button', { name: 'Histórico', exact: true }).click();
    equal(await panel.getByLabel('Par de la tabla', { exact: true }).inputValue(), '40/160',
      'Returning from the curve keeps the table on the remaining plotted pair');
    await panel.locator('.ct-bases-plot g[data-selected=true]').waitFor({ state: 'attached' });
    equal(await selectedPair.getAttribute('aria-label'), 'Quitar 40/160', 'History still highlights that pair');
    await panel.getByRole('button', { name: 'Curva de primas', exact: true }).click();
    await panel.getByLabel('Elegir base activa').selectOption('100');
    pass('bases-book-curve', 'Todas las bases del tipo activo, sin lecturas del tipo opuesto ni de profundidad.');
    await panel.getByRole('button', { name: 'Puts', exact: true }).click();
    await wheel.selectOption('today');
    await panel.getByRole('button', { name: 'Ver pares con 100' }).click();
    equal(await panel.getByRole('table', { name: 'Radar de pares' }).locator('button:enabled').count(), 10,
      'Focused strike filters the radar to compatible pairs');
    await panel.getByRole('button', { name: 'Histórico', exact: true }).click();
    await panel.getByLabel('Par de la tabla', { exact: true }).selectOption('70/80');
    equal(await panel.getByLabel('Par de la tabla', { exact: true }).inputValue(), '70/80', 'Radar filter does not constrain the historical pair');
    await panel.getByRole('button', { name: 'Radar', exact: true }).click();
    await panel.getByRole('button', { name: 'Par 70/100', exact: true }).click();
    await panel.getByRole('button', { name: 'Ver histórico del par', exact: true }).click();
    const highlighted = panel.locator('.ct-bases-plot g[data-selected=true]');
    await highlighted.locator('.ct-bases-live-dot').waitFor();
    const sparseSeries = await highlighted.getAttribute('data-series');
    const sparse = historyChart.locator(`g[data-series="${sparseSeries}"]`);
    const dotSizes = () => sparse.locator('circle').evaluateAll(dots => dots.map(dot => dot.getBoundingClientRect().width));
    const selectedSizes = await dotSizes();
    equal(selectedSizes.length, 2, 'One isolated close and one intraday trade');
    assert(!(await sparse.locator('path').getAttribute('d')).includes('L'), 'Sparse series has no connecting segments');
    await panel.getByLabel('Par de la tabla', { exact: true }).selectOption('70/80');
    const regularSizes = await dotSizes();
    assert(selectedSizes.every((size, i) => size > regularSizes[i]), 'Both dots are larger when their pair is selected');
    const previousReads = await page.evaluate(() => window.basesHistoryReads);
    await page.evaluate(() => {
      const store = window.mainStore.securityStore;
      store.options = store.options.filter(base => base.id !== 'put-70');
      window.mainStore.webSocketConnectionStatus = false;
    });
    await panel.getByRole('button', { name: 'Actualizar cierres', exact: true }).click();
    await panel.getByLabel('Par de la tabla', { exact: true }).locator('option[value="70/80"]').waitFor({ state: 'detached' });
    assert(await panel.getByLabel('Par de la tabla', { exact: true }).inputValue() !== '70/80',
      'Refreshing historical closes replaces options removed from the catalog');
    await page.waitForFunction(before => window.basesHistoryReads > before, previousReads);
    await panel.getByRole('img', { name: 'Evolución de los pares por rueda' }).waitFor();
    equal(await page.evaluate(() => window.basesPlotObservers.size), 2, 'Visible plot measures its frame and size');
    await page.getByRole('tab', { name: 'Armado', exact: true }).click();
    await page.waitForFunction(() => window.basesPlotObservers.size === 0);
    pass('bases-curve', 'Base activa, filtro del Radar, actualización de cierres sin conexión en vivo y pausa de los observadores.');
    const prefKey = 'OptionsBasesV1:' + fixtureOrigin;
    const readPrefs = () => page.evaluate(async key => (await chrome.storage.local.get(key))[key], prefKey);
    const reopen = async () => {
      await page.reload();
      await page.getByRole('link', { name: /Configuración/ }).waitFor();
      await seedBases();
      await openBases();
      await panel.getByLabel('Vencimiento de bases').locator('option').first().waitFor({ state: 'attached' });
    };
    const basesButton = name => panel.getByRole('button', { name, exact: true });
    await reopen();
    await basesButton('Restablecer Entre bases').click();
    await basesButton('Puts').click();
    await panel.getByLabel('Cantidad de bases').selectOption('6');
    await center.selectOption('110');
    await panel.getByLabel('Personalizar gastos del vertical').click();
    await panel.getByLabel('Gastos del vertical').fill('1.25');
    await radarSource.selectOption('last');
    await panel.locator('.ct-bases-picker summary').click();
    await basesButton('Limpiar').click();
    for (const name of ['100', '110']) await panel.locator('.ct-bases-picker').getByRole('button', { name, exact: true }).click();
    await basesButton('Aplicar (2)').click();
    await bear.click();
    await basesButton('Ver histórico del par').click();
    await panel.getByLabel('Agregar par comparado').selectOption('110/120');
    await panel.getByLabel('Métrica histórica').selectOption('ratio');
    await panel.getByLabel('Proporción directa').selectOption('3');
    await panel.getByLabel('Período de bases').selectOption('all');
    await reopen();
    await basesButton('Quitar 100/110').waitFor();
    await basesButton('Quitar 110/120').waitFor();
    equal(await panel.getByLabel('Métrica histórica').inputValue(), 'ratio', 'Restored history metric');
    equal(await panel.getByLabel('Proporción directa').inputValue(), '3', 'Restored ratio');
    equal(await panel.getByLabel('Período de bases').inputValue(), 'all', 'Restored period');
    await basesButton('Radar').click();
    equal(await panel.locator('.ct-bases-matrix tbody tr').count(), 2, 'Restored custom strikes');
    equal(await basesButton('Puts').getAttribute('aria-pressed'), 'true', 'Restored option type');
    equal(await bear.getAttribute('aria-pressed'), 'true', 'Restored lower triangle selection');
    equal(await panel.getByLabel('Gastos del vertical').inputValue(), '1.25', 'Restored fees');
    equal(await radarSource.inputValue(), 'last', 'Restored radar source');
    await basesButton('Curva de primas').click();
    await wheel.selectOption('book');
    await basesButton('Var. %').click();
    await reopen();
    equal(await wheel.inputValue(), 'book', 'Restored book source');
    await panel.locator('.ct-bases-curve button[aria-pressed=true]').filter({ hasText: 'Var. %' }).waitFor();
    const saved = await readPrefs();
    assert(!('quotes' in saved || 'history' in saved || 'reference' in saved), 'Prices stay out of preferences');
    pass('bases-local', 'Recarga con Puts, bases propias, gastos, pares, métrica, período y curva de libro en porcentaje.');
    await page.evaluate(({ key, saved }) => chrome.storage.local.set({ [key]: { ...saved, view: 'radar', expiration: '20000101' } }),
      { key: prefKey, saved });
    await reopen();
    await center.locator('option:checked').filter({ hasText: 'ATM 100' }).waitFor({ state: 'attached' });
    equal(await panel.getByLabel('Vencimiento de bases').inputValue(), saved.expiration, 'Use the next active expiry');
    equal(await panel.getByLabel('Cantidad de bases').inputValue(), '6', 'Preserve window size, discard old strikes');
    equal(await basesButton('Puts').getAttribute('aria-pressed'), 'true', 'Keep Puts at rollover');
    await basesButton('Restablecer Entre bases').click();
    equal(await readPrefs(), undefined, 'Reset removes only Entre bases preferences');
    await reopen();
    equal(await panel.getByLabel('Cantidad de bases').inputValue(), '10', 'Reset size survives reload');
    equal(await basesButton('Calls').getAttribute('aria-pressed'), 'true', 'Reset option type');
    equal(await readPrefs(), undefined, 'Opening the tool does not persist defaults');
    pass('bases-rollover', 'Al vencer, conserva las preferencias generales, vuelve a ATM y permite restablecer los valores iniciales.');
    await page.evaluate(key => {
      const write = chrome.storage.local.set;
      chrome.storage.local.set = async values => {
        if (key in values) {
          chrome.storage.local.set = write;
          throw new Error('Storage temporarily unavailable');
        }
        return write(values);
      };
    }, prefKey);
    await panel.getByLabel('Cantidad de bases').selectOption('8');
    const warning = panel.getByRole('status').filter({ hasText: 'No se pudo guardar' });
    await warning.waitFor();
    equal(await readPrefs(), undefined, 'A failed save does not change storage');
    await center.selectOption('110');
    await warning.waitFor({ state: 'detached' });
    await reopen();
    equal(await center.inputValue(), '110', 'Restored manual center');
    equal(await panel.getByLabel('Cantidad de bases').inputValue(), '8', 'A successful retry includes previous edits');
    pass('bases-save-error', 'Un error local avisa en pantalla y la siguiente edición recupera la configuración completa.');
    await basesButton('Volumen').click();
    const volume = page.getByRole('region', { name: 'Volumen por base' });
    const volumeButton = name => page.getByRole('button', { name, exact: true });
    const detail = volume.getByRole('table', { name: 'Volumen por rueda' });
    await detail.waitFor();
    const includeToday = volume.getByRole('button', { name: 'Incluir hoy' });
    const todayVolumeRow = detail.locator('tbody tr[data-live=true]');
    await todayVolumeRow.waitFor();
    equal(await includeToday.getAttribute('aria-pressed'), 'true', 'Today is enabled by default');
    equal(await detail.locator('tbody tr').count(), 20, 'Today counts as one wheel');
    await volume.getByLabel('Base', { exact: true }).selectOption('100');
    equal(await todayVolumeRow.locator('td').nth(4).innerText(), '—', 'Previous-day call is excluded');
    equal(await todayVolumeRow.locator('td').nth(7).innerText(), '125', 'Nominal volume from the current wheel');
    equal(await todayVolumeRow.locator('td').nth(8).innerText(), '80,0%', 'Live last, low and high');
    await todayVolumeRow.locator('td').nth(7).click();
    const profileDay = volume.getByRole('button', { name: /^Rueda ·/ });
    equal(await profileDay.innerText(), 'Rueda · Hoy', 'Clicking the volume cell selects today');
    equal(await profileDay.getAttribute('aria-pressed'), 'true', 'Daily view via table row');
    await volume.locator('.bv-profile [aria-label="Base 100 · 125"]').waitFor();
    await todayVolumeRow.locator('td').nth(7).click();
    equal(await volumeButton('Acumulado').getAttribute('aria-pressed'), 'true', 'Clicking the active live row restores the period');
    equal(await volume.getByLabel('Base', { exact: true }).inputValue(), '100', 'Toggling the live row keeps the selected strike');
    await includeToday.click();
    await todayVolumeRow.waitFor({ state: 'detached' });
    pass('bases-volume-today', 'Hoy parcial, volumen nominal, rango, exclusión de precios viejos y regreso a las ruedas cerradas.');
    const readCount = await page.evaluate(() => window.basesHistoryReads);
    equal(await detail.locator('tbody tr').count(), 20, 'Twenty closed wheels');
    await volume.getByLabel('Base', { exact: true }).selectOption('100');
    equal(await detail.locator('tbody tr:first-child td').nth(4).innerText(), '10', 'Daily volume is not the contract multiplier');
    const rangeColor = () => detail.locator('td[data-side=put] .bv-rail i').first().evaluate(el => getComputedStyle(el).backgroundColor);
    const putColor = await rangeColor();
    await volume.getByRole('button', { name: 'Puts', exact: true }).click();
    equal(await rangeColor(), putColor, 'Put range retains its color in single-side mode');
    await volume.getByRole('button', { name: 'Ambos', exact: true }).click();
    await volumeButton('Ocultar').click();
    equal(await volume.locator('.bv-profile').count(), 0, 'Chart collapses');
    await volumeButton('Ver perfil').click();
    await volumeButton('Mapa').click();
    const volumeMap = volume.getByRole('table', { name: 'Mapa de volumen por base' });
    await volumeMap.waitFor();
    await volume.getByRole('button', { name: 'Valores', exact: true }).click();
    const optionFilters = volume.getByRole('group', { name: 'Tipo de opción' });
    const swatch = name => optionFilters.getByRole('button', { name, exact: true }).locator('.bv-side-swatch');
    const swatchStyle = (name, property) => swatch(name).evaluate((el, key) => getComputedStyle(el)[key], property);
    assert((await swatchStyle('Ambos', 'backgroundImage')).startsWith('linear-gradient'), 'Both filters show a split swatch');
    assert(await swatchStyle('Calls', 'backgroundColor') !== await swatchStyle('Puts', 'backgroundColor'), 'Each side has its own swatch');
    const legend = volume.getByRole('img', { name: /Escala logarítmica de volumen nominal/ });
    const legendLabel = await legend.getAttribute('aria-label');
    const mark = legend.locator('.bv-legend-mark[data-value="10"]');
    equal(await mark.textContent(), '10', 'Intermediate nominal volume value in legend');
    assert(Math.abs(parseFloat(await mark.evaluate(el => el.style.left)) - 100 * Math.log1p(10) / Math.log1p(20)) < .01,
      'Legend marks use the same logarithmic scale as the cells');
    const mapRow = volumeMap.locator('tbody tr').first();
    const callVolume = mapRow.getByRole('button', { name: / · 40 · 10$/ });
    const peakVolume = mapRow.getByRole('button', { name: / · 110 · 20$/ });
    const cellColor = cell => cell.evaluate(el => getComputedStyle(el).backgroundColor);
    const callColor = await cellColor(callVolume);
    assert(callColor !== await cellColor(peakVolume), 'Different volumes have different intensity');
    await optionFilters.getByRole('button', { name: 'Calls', exact: true }).click();
    equal(await cellColor(callVolume), callColor, 'Same volume keeps the same color when filtering Calls');
    equal(await legend.getAttribute('aria-label'), legendLabel, 'Shared maximum in Calls');
    await optionFilters.getByRole('button', { name: 'Puts', exact: true }).click();
    equal(await cellColor(mapRow.getByRole('button', { name: / · 110 · 10$/ })), callColor, 'Same volume keeps the same color in Puts');
    equal(await legend.getAttribute('aria-label'), legendLabel, 'Shared maximum in Puts');
    await optionFilters.getByRole('button', { name: 'Ambos', exact: true }).click();
    const heatContrast = cell => cell.evaluate(cell => {
      const ctx = document.createElement('canvas').getContext('2d');
      const luminance = color => {
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map(v => {
          const x = v / 255;
          return x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4;
        });
        return .2126 * r + .7152 * g + .0722 * b;
      };
      const original = cell.style.getPropertyValue('--heat');
      const originalStrong = cell.dataset.strong;
      const ratios = [0, 8, 36, 54, 57, 61, 76, 100].map(heat => {
        cell.style.setProperty('--heat', heat + '%');
        cell.dataset.strong = String(heat > 57);
        const style = getComputedStyle(cell);
        const a = luminance(style.color), b = luminance(style.backgroundColor);
        return (Math.max(a,b) + .05) / (Math.min(a,b) + .05);
      });
      cell.style.setProperty('--heat', original);
      cell.dataset.strong = originalStrong;
      return Math.min(...ratios);
    });
    const volumeContrast = await heatContrast(callVolume);
    assert(volumeContrast >= 4.5, 'Volume text contrast ' + volumeContrast);
    await volume.getByRole('button', { name: 'Rango %', exact: true }).click();
    const minContrast = await heatContrast(mapRow.getByRole('button', { name: / · 100 · 50,0%/ }));
    assert(minContrast >= 4.5, 'Heatmap text contrast ' + minContrast);
    await volumeMap.locator('tbody tr').first().getByRole('button', { name: / · 100 · 50,0%/ }).click();
    await detail.locator('tbody tr[data-focus=true]').waitFor();
    equal(await profileDay.getAttribute('aria-pressed'), 'true', 'Map opens the exact day');
    equal(await volume.locator('.bv-strike[aria-pressed=true]').getAttribute('aria-label'), 'Base 100 · 10', 'Day-only chart');
    await volume.locator('.bv-strike').filter({ hasText: '110' }).first().click();
    equal(await profileDay.getAttribute('aria-pressed'), 'true', 'Changing strikes preserves the day');
    const olderRow = detail.locator('tbody tr').nth(1);
    const olderDate = olderRow.getByRole('button');
    await olderRow.locator('td').first().click();
    equal(await olderRow.getAttribute('data-focus'), 'true', 'Clicking the underlying price selects that closed wheel');
    equal(await profileDay.innerText(), 'Rueda · ' + await olderDate.innerText(), 'Profile shows the chosen day');
    equal(await volume.getByLabel('Base', { exact: true }).inputValue(), '110', 'Clicking a row keeps the selected strike');
    const latestDate = detail.locator('tbody tr').first().getByRole('button');
    await latestDate.press('Enter');
    equal(await latestDate.getAttribute('aria-pressed'), 'true', 'Date button still selects its wheel by keyboard');
    equal(await olderDate.getAttribute('aria-pressed'), 'false', 'Previous wheel is deselected');
    await latestDate.press('Enter');
    equal(await latestDate.getAttribute('aria-pressed'), 'false', 'Activating the selected date again clears its pressed state');
    equal(await volumeButton('Acumulado').getAttribute('aria-pressed'), 'true', 'Repeat keyboard activation restores the period');
    equal(await volume.locator('.bv-strike[aria-pressed=true]').getAttribute('aria-label'), 'Base 110 · 200', 'Period restored');
    pass('bases-volume-day', 'Mapa y las filas abren el perfil por rueda. Al volver a activar la misma Fecha con Enter se recupera el acumulado.');
    await volume.getByRole('button', { name: 'Ambos', exact: true }).click();
    await volumeButton('Espejo').click();
    equal(await volume.locator('.bv-mirror table').count(), 2, 'Compact ranking');
    const mirrorSort = volume.getByLabel('Ordenar por');
    equal(await mirrorSort.inputValue(), 'strike', 'Mirror defaults to ascending strike');
    const mirrorStrikes = async () => (await volume.locator('.bv-middle button').allTextContents())
      .map(text => Number(text.replace('◆', '').trim()));
    const initialStrikes = await mirrorStrikes();
    assert(initialStrikes.length > 1 && initialStrikes.every((strike, i) => !i || strike > initialStrikes[i - 1]),
      'Strike order continues across both tables');
    await volumeButton('Una tabla').click();
    equal(await mirrorStrikes(), initialStrikes, 'Single table keeps the same order');
    await mirrorSort.selectOption('volume');
    await mirrorSort.selectOption('strike');
    equal(await mirrorStrikes(), initialStrikes, 'Returning to strike restores ascending order');
    await volume.locator('.bv-middle button').filter({ hasText: '110' }).click();
    equal(await volume.getByLabel('Base', { exact: true }).inputValue(), '110', 'Mirror opens the chosen strike');
    await volume.getByLabel('Ruedas', { exact: true }).selectOption('5');
    equal(await detail.locator('tbody tr').count(), 5, 'Five wheels');
    equal(await page.evaluate(() => window.basesHistoryReads), readCount, 'No new native reads on local interactions');
    await volumeButton('Radar').click();
    await radar.waitFor();
    pass('bases-volume', 'Perfil, mapa y espejo reutilizan las lecturas. La escala y el contraste del mapa se verifican al cambiar de filtro.');
    await page.route(/\/assets\/BasisVolume-[\w-]+\.js$/, route => route.abort(), { times: 1 });
    await reset();
    await seedBases();
    await page.evaluate(() => {
      window.volumeRequests = [];
      window.addEventListener('message', ({ data }) => {
        if (data?.kind === 'request' && (data.params?.bars || data.params?.dailyStats)) window.volumeRequests.push(data.method);
      });
    });
    await openBases();
    await basesButton('Volumen').click();
    await page.getByText('No se pudo cargar esta herramienta. Recargá la página para volver a intentarlo.', { exact: true }).waitFor();
    equal(await page.evaluate(() => window.volumeRequests), [], 'No volume history or live reads after module failure');
    await volumeButton('Radar').click();
    await radar.waitFor();
    pass('bases-volume-load-error', 'Se puede volver al Radar si falla la descarga de Volumen.');
    await reset();
    await seedBases();
    await page.evaluate(() => {
      const options = window.mainStore.securityStore.options;
      const low = options.find(base => base.id === 'put-100');
      const high = options.find(base => base.id === 'put-110');
      Object.assign(low.md, { bid: 14, ask: 14.2 });
      Object.assign(high.md, { bid: 11.8, ask: 12 });
      for (const base of [low, high]) {
        Object.assign(base.book, { bidBook1: base.md.bid, askBook1: base.md.ask });
      }
    });
    const otherBroker = 'BrokerFeesV1:https://other-broker.example';
    const otherRates = { equity: 0.2, options: 0.7, debt: 0.3, futures: 0 };
    await page.evaluate(({ key, rates }) => chrome.storage.local.set({ [key]: rates }), { key: otherBroker, rates: otherRates });
    await openBases();
    const chooseBearPut = async () => {
      await basesButton('Puts').click();
      await bear.click();
      await panel.getByRole('heading', { name: 'Bear Put 100/110' }).waitFor();
    };
    await chooseBearPut();
    await bear.locator('.ct-bases-delta').filter({ hasText: /Δ [+-]?\d/ }).waitFor();
    const referenceDelta = await bear.locator('.ct-bases-delta').innerText();
    const rank = async () => (await bear.locator('small').innerText()).match(/\bP\d+\b/)?.[0];
    const referenceRank = await rank();
    assert(referenceRank, 'Book prices have a gross historical percentile');
    equal(await bear.locator('b').innerText(), '+$ 0,97', 'Book cash with market charges and zero broker commission');

    const feeSection = page.getByRole('region', { name: 'Comisiones por broker' });
    const optionsCommission = feeSection.getByRole('textbox', { name: /Opciones/ });
    await b('General').click();
    await optionsCommission.fill('1');
    await feeSection.getByRole('button', { name: 'Guardar comisiones' }).click();
    await feeSection.getByRole('status').filter({ hasText: 'Comisiones guardadas.' }).waitFor();
    await b('Simulador de opciones').click();
    await simulatorTab('Entre bases').click();
    await chooseBearPut();

    const waitForSource = (cell, source) => cell.and(page.locator('[data-source="' + source + '"]')).waitFor();
    const checkReference = async (source, cash) => {
      await waitForSource(bear, source);
      equal(await bear.locator('b').innerText(), cash, 'Fallback uses gross cash from ' + source);
      equal(await bull.getAttribute('data-source'), 'book', 'The inverse direction keeps its book');
      equal(await bear.getAttribute('data-signal'), null, 'No executable signal on ' + source);
      await checkQuantities(false);
      await ticket.getByText(/Referencia bruta/).waitFor();
    };
    await bear.locator('b').filter({ hasText: '+$ 0,84' }).waitFor();
    equal(await bear.getAttribute('data-signal'), 'edge', 'Confirmed net book can show a signal');
    await checkQuantities(true);
    equal(await bear.locator('.ct-bases-delta').innerText(), referenceDelta, 'Broker fees leave the gross delta unchanged');
    equal(await rank(), referenceRank, 'Broker fees leave the gross percentile unchanged');

    await page.evaluate(() => {
      const quote = window.mainStore.securityStore.options.find(base => base.id === 'put-100').md;
      Object.assign(quote, { bsz: 0, lst: 15, seq: quote.seq + 1 });
    });
    await checkReference('last', '−$ 0,5');
    await page.evaluate(() => {
      const options = window.mainStore.securityStore.options;
      const quote = options.find(base => base.id === 'put-100').md;
      quote.lstdStr = options.find(base => base.id === 'put-80').md.lstdStr;
      quote.seq++;
    });
    await checkReference('close', '−$ 1');
    await page.evaluate(() => {
      const quote = window.mainStore.securityStore.options.find(base => base.id === 'put-100').md;
      quote.bsz = 25;
      quote.seq++;
    });
    await waitForSource(bear, 'book');
    equal(await bear.locator('b').innerText(), '+$ 0,84', 'Restored book charges the 1% commission once per leg');
    await checkQuantities(true);

    await radarSource.selectOption('last');
    await basesButton('Curva de primas').click();
    await wheel.selectOption('book');
    await reopen();
    equal(await wheel.inputValue(), 'book', 'Curve keeps its own source after reload');
    await basesButton('Radar').click();
    equal(await radarSource.inputValue(), 'last', 'Radar keeps its own source after reload');
    await b('General').click();
    equal(await optionsCommission.inputValue(), '1', 'Commission persists for this broker');
    const otherStored = await page.evaluate(async key => (await chrome.storage.local.get(key))[key], otherBroker);
    equal(otherStored, otherRates, 'Saving one broker leaves another broker unchanged');
    pass('bases-broker-radar', 'Comisión de General, neto del libro, señales y tamaños, dos fallbacks brutos por sentido, delta y percentil brutos y persistencia independiente.');
    await reset();
    await seedBases();
    await page.evaluate(() => {
      for (const base of window.mainStore.securityStore.options.filter(base => base.id.startsWith('put-'))) {
        base.refData.totalAmountFactor = 1;
        base.refData.roundLot = 50;
      }
    });
    await openBases();
    await waitForSource(bull, 'book');
    await bull.click();
    const openBuild = basesButton('Ir a Armado');
    const radarExpiry = await panel.getByLabel('Vencimiento de bases').inputValue();
    await openBuild.click();
    const checkSpread = async (first, second, kind) => {
      await simulatorTab('Armado').and(page.locator('[aria-selected=true]')).waitFor();
      await page.getByLabel('Vencimiento de opciones', { exact: true }).locator('option:checked').filter({ hasText: /\d/ }).waitFor({ state: 'attached' });
      equal(await page.getByLabel('Vencimiento de opciones', { exact: true }).inputValue(), radarExpiry, 'Radar expiry');
      equal(await page.locator('.ct-sim-leg-strike').allTextContents(), [first, second], 'Buy row and sell column');
      equal(await page.locator('.ct-sim-kind-chip abbr').allTextContents(), [kind, kind], 'Option kind');
      equal(await b('Editar Contratos pata 1').innerText(), '+1', 'Buy one');
      equal(await b('Editar Contratos pata 2').innerText(), '−1', 'Sell one');
    };
    await checkSpread('100', '110', 'C');
    equal(await b('Editar Precio pata 1').innerText(), '8,1', 'Buy at ASK');
    equal(await b('Editar Precio pata 2').innerText(), '5,9', 'Sell at BID');
    await b('VI 35,00 % · DEMO CALL 100').waitFor();
    await simulatorTab('Análisis').click();
    await page.getByLabel('Patas analizadas').waitFor();
    await page.getByText('VI por pata', { exact: true }).click();
    equal(await b('Editar VI pata 1').innerText(), '35,00', 'Buy leg gets matching Armado VI');
    equal(await b('Editar VI pata 2').innerText(), '40,00', 'Sell leg gets matching Armado VI');
    await edit('VI pata 1', '47');
    await simulatorTab('Armado').click();
    await b('VI 35,00 % · DEMO CALL 100').waitFor();
    await simulatorTab('Análisis').click();
    if (!await b('Editar VI pata 1').isVisible()) await page.getByText('VI por pata', { exact: true }).click();
    equal(await b('Editar VI pata 1').innerText(), '47,00', 'Subsequent snapshots respect manual VI');
    await simulatorTab('Entre bases').click();
    await chooseBearPut();
    await radarSource.selectOption('last');
    await waitForSource(bear, 'last');
    await openBuild.click();
    await basesButton('Cancelar').click();
    await simulatorTab('Armado').click();
    await checkSpread('100', '110', 'C');
    await simulatorTab('Entre bases').click();
    await waitForSource(bear, 'last');
    await openBuild.click();
    const appendPair = basesButton('Sumar al armado');
    await appendPair.click();
    await panel.getByRole('alert').filter({ hasText: 'moneda y factor' }).waitFor();
    equal(await page.locator('.ct-sim-leg-strike').allTextContents(), ['100', '110'], 'Incompatible factor leaves the draft intact');
    await basesButton('Reemplazar').click();
    await checkSpread('110', '100', 'P');
    equal(await b('Editar Precio pata 2').innerText(), '14', 'Put uses native last trade, not scaled premium');
    await simulatorTab('Entre bases').click();
    await radarSource.selectOption('close');
    await waitForSource(bear, 'close');
    await openBuild.click();
    await basesButton('Reemplazar').click();
    await checkSpread('110', '100', 'P');
    equal(await b('Editar Precio pata 1').innerText(), '17,1', 'Native common close for buy');
    equal(await b('Editar Precio pata 2').innerText(), '15,1', 'Native common close for sell');
    await page.getByRole('status').filter({ hasText: 'Radar · Cierre común' }).waitFor();
    pass('bases-build', 'Desde Radar se simula el par en Armado con sus primas, sentido y vencimiento. Cancelar conserva el borrador.');
    await edit('Precio pata 1', '18');
    await edit('Contratos pata 2', '-3');
    await simulatorTab('Entre bases').click();
    await waitForSource(bear, 'close');
    await openBuild.click();
    await appendPair.click();
    await simulatorTab('Armado').and(page.locator('[aria-selected=true]')).waitFor();
    equal(await page.locator('.ct-sim-leg-strike').allTextContents(), ['110', '100', '110', '100'], 'Append keeps all four legs');
    const legValues = name => Promise.all([1,2,3,4].map(i => b('Editar ' + name + ' pata ' + i).innerText()));
    equal(await legValues('Contratos'), ['+1', '−3', '+1', '−1'], 'Existing quantities are preserved');
    equal(await legValues('Precio'), ['18', '15,1', '17,1', '15,1'], 'Repeated strikes retain separate premiums');
    const repeatedBuy = b('Comprar DEMO PUT 110 en simulación');
    await repeatedBuy.locator('.ct-opt-marker').filter({ hasText: '2 patas' }).waitFor();
    await repeatedBuy.click();
    equal(await legValues('Precio'), ['18', '15,1', '17,1', '15,1'], 'Chain click never clears multiple legs');
    await simulatorTab('Análisis').click();
    equal(await page.locator('.ct-sim-strategy-summary > span').count(), 4, 'Analysis includes both pairs');
    await simulatorTab('Armado').click();
    await b('Quitar pata 3').click();
    equal(await page.locator('.ct-sim-leg-strike').allTextContents(), ['110', '100', '100'], 'Only one repeated leg is removed');
    equal(await b('Editar Precio pata 1').innerText(), '18', 'Original leg is unchanged');
    pass('bases-append', 'Sumar conserva precios y cantidades, bloquea series incompatibles y permite editar patas repetidas por separado.');
  } else if (group === 'layout') {
    await page.evaluate(() => {
      const options = window.mainStore.securityStore.options;
      for (const option of options) option.impliedVolatility = option.id === 'call-100' ? 30 : 20;
      options.push({ ...options[0], id: 'incomplete-option', fixSymbol: 'DEMO FIX incomplete', refData: { ...options[0].refData, strikePrice: 0 } });
    });
    await openSimulator();
    const viewTabs = page.getByRole('tablist', { name: 'Vistas del simulador' }).getByRole('tab');
    const tabSizes = () => viewTabs.evaluateAll(tabs => tabs.map(tab => {
      const { width, height } = tab.getBoundingClientRect();
      return { width, height };
    }));
    const viewports = [[1024, 1000], [1920, 670]];
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await simulatorTab('Entre bases').click();
      const compact = await tabSizes();
      equal(compact.map(tab => tab.height), [27, 27, 27, 27], `Compact tab heights at ${width}×${height}`);
      for (const view of ['Análisis', 'Operaciones', 'Armado']) {
        await simulatorTab(view).click();
        equal(await tabSizes(), compact, `Tab sizes in ${view} at ${width}×${height}`);
      }
    }
    pass('RG-simulator-tabs', 'Las cuatro pestañas conservan ancho y alto compactos al cambiar de vista a 1024×1000 y 1920×670.');
    await b('Comprar DEMO CALL 90 en simulación').click();
    const warning = page.locator('.ct-sim-chain-counts').getByText('1 incompletos', { exact: false });
    await warning.waitFor();
    equal(await page.locator('.ct-sim-market-toolbar').getByRole('group', { name: 'Desvíos estándar', exact: true }).count(), 0,
      'The market toolbar has no duplicate deviation summary');
    const sigma = page.getByRole('group', { name: 'Desvíos estándar en la cadena', exact: true });
    const labels = sigma.locator('.ct-opt-sigma-center');
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await warning.scrollIntoViewIfNeeded();
      assert(await warning.evaluate(element => {
        const bounds = element.getBoundingClientRect();
        const toolbar = element.closest('.ct-sim-market-toolbar').getBoundingClientRect();
        return bounds.width > 0 && bounds.height > 0
          && bounds.left >= Math.max(0, toolbar.left) - 1 && bounds.right <= Math.min(innerWidth, toolbar.right) + 1
          && bounds.top >= Math.max(0, toolbar.top) - 1 && bounds.bottom <= Math.min(innerHeight, toolbar.bottom) + 1;
      }), `Incomplete-contract warning fits at ${width}×${height}`);
      await page.waitForFunction(() => document.querySelector('.ct-opt-chain-grid')?.clientWidth > 0);
      await labels.first().waitFor();
      equal(await labels.locator('span[class*="ct-opt-sigma-"]:not(.ct-opt-sigma-spot)').count(), 4,
        `All four deviation labels are present at ${width}×${height}`);
      const layout = await page.locator('.ct-opt-chain-grid').evaluate(grid => {
        const width = grid.getBoundingClientRect().width;
        return { table: grid.querySelector('table').getBoundingClientRect().width, width,
          overlays: [...grid.querySelectorAll('.ct-opt-sigma-line')].map(e => e.getBoundingClientRect().width),
          pageOverflow: document.documentElement.scrollWidth > innerWidth };
      });
      assert(Math.abs(layout.table - layout.width) < 2, `Aligned grid at ${width}`);
      assert(layout.overlays.every(w => Math.abs(w - layout.width) < 2), `Aligned sigma at ${width}`);
      assert(!layout.pageOverflow, `No page overflow at ${width}`);
      for (const label of await labels.all()) {
        assert(await label.evaluate(element => {
          element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
          const bounds = element.getBoundingClientRect();
          const scroll = element.closest('.ct-opt-chain-scroll');
          const frame = scroll.getBoundingClientRect();
          const header = scroll.querySelector('thead').getBoundingClientRect();
          return bounds.left >= Math.max(0, frame.left) - 1 && bounds.right <= Math.min(innerWidth, frame.left + scroll.clientWidth) + 1
            && bounds.top >= Math.max(0, frame.top, header.bottom) - 1
            && bounds.bottom <= Math.min(innerHeight, frame.top + scroll.clientHeight) + 1;
        }), `Deviation label fits when scrolled into view at ${width}×${height}`);
      }
      const config = b('Configurar cadena de opciones');
      if (width === 1024) await config.press('Enter');
      else await config.click();
      await page.getByText('Referencia de desvíos', { exact: true }).waitFor();
      await page.getByText(/Desvíos de la simulación · VI 20,00 % · \d+ días restantes/).waitFor();
      await b('Listo').click();
    }
    const tab = page.getByRole('tab', { name: 'Armado', exact: true }); await tab.focus(); await page.keyboard.press('ArrowRight');
    equal(await page.getByRole('tab', { name: 'Análisis', exact: true }).getAttribute('aria-selected'), 'true', 'Keyboard switches analysis tab');
    await page.keyboard.press('ArrowLeft');
    await b('Elegir estrategia').click(); await page.keyboard.press('Escape');
    equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Elegir estrategia', 'Selector restores focus');
    await loadPosition();
    await labels.first().waitFor();
    const reference = b('Referencia de desvíos');
    const panel = page.getByRole('group', { name: 'Referencia de desvíos', exact: true });
    for (const [width, height] of viewports) {
      await page.setViewportSize({ width, height });
      await reference.scrollIntoViewIfNeeded();
      assert(await reference.evaluate(button => {
        const bounds = button.getBoundingClientRect();
        const cell = button.closest('th').getBoundingClientRect();
        const frame = button.closest('.ct-opt-chain-scroll').getBoundingClientRect();
        return bounds.left >= Math.max(0, cell.left, frame.left) - 1 && bounds.right <= Math.min(innerWidth, cell.right, frame.right) + 1
          && bounds.top >= Math.max(0, cell.top, frame.top) - 1 && bounds.bottom <= Math.min(innerHeight, cell.bottom, frame.bottom) + 1;
      }), `Position deviation button fits the Strike header at ${width}×${height}`);
      if (width === 1024) await reference.press('Enter');
      else await reference.click();
      const details = panel.getByText(/Desvíos de la simulación · VI 30,00 % · \d+ días restantes/);
      await details.waitFor();
      assert(await details.evaluate(element => {
        const popup = element.closest('.ct-opt-chain-config').getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(element);
        const lines = [...range.getClientRects()].filter(rect => rect.width > 0 && rect.height > 0);
        return lines.length > 0 && lines.every(rect =>
          rect.left >= Math.max(0, popup.left) - 1 && rect.right <= Math.min(innerWidth, popup.right) + 1
          && rect.top >= Math.max(0, popup.top) - 1 && rect.bottom <= Math.min(innerHeight, popup.bottom) + 1);
      }), `Position reference text fits at ${width}×${height}`);
      equal(await panel.getByLabel('Columnas de cotizaciones').count(), 0, 'Position panel only shows the reference');
      equal(await b('Posición actual').getAttribute('aria-pressed'), 'true', 'Reference opens without leaving position mode');
      await b('Listo').click();
    }
    pass('RG-10', 'Aviso y niveles visibles a 1024/1920, con la referencia correcta en Cotizaciones y Posición actual.');
  } else {
    throw Error(`Unimplemented group ${group}`);
  }
  return { cases };
}
