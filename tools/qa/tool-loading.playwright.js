// Exercise the packaged content script against the local fixture.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture\?scenario=regression$/.test(page.url())) throw Error('Select the local regression fixture.');
  const checks = [], seen = [];
  const assert = (ok, detail) => { if (!ok) throw Error(detail); checks.push(detail); };
  const chunk = name => new RegExp('/assets/' + name + '-[\\w-]+\\.js$');
  const simulator = chunk('OptionsSimulator'), operations = chunk('OptionsOperations'), ratios = chunk('RatioOperations');
  const copyControls = chunk('SyncSnapshotControls'), copyStorage = chunk('chromeSyncSnapshot');
  const monitorSync = chunk('monitorSync');
  const preferenceWriter = chunk('preferencesStorage');
  const pnl = chunk('IntradayPnl'), heatmap = chunk('Heatmap');
  const presetEditor = chunk('InstrumentPresetsOptions');
  const count = pattern => seen.filter(url => pattern.test(url)).length;
  const onRequest = request => { seen.push(new URL(request.url()).pathname); };
  page.on('request', onRequest);

  const ticket = page.locator('#MiniOrderForm');
  const panel = page.getByRole('region', { name: 'Configuración de ChuchoTriz' });
  const tab = name => panel.getByRole('button', { name, exact: true });
  const operationsTab = panel.getByRole('tab', { name: 'Operaciones', exact: true });
  const openPresets = async () => {
    await ticket.getByRole('button', { name: 'Configurar cantidades rápidas de AL30' }).click();
    await panel.locator('input[role="searchbox"]:enabled').waitFor();
  };
  const hasTools = () => [simulator, operations, pnl, ratios, chunk('Capitalizables'), heatmap].some(pattern => count(pattern) > 0);

  const statusContrast = status => status.evaluate(element => {
    const luminance = value => value.match(/[\d.]+/g).slice(0, 3).map(Number)
      .map(channel => channel / 255)
      .reduce((total, channel, index) => total + [.2126, .7152, .0722][index] *
        (channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4), 0);
    const text = luminance(getComputedStyle(element).color);
    let backgroundColor = 'rgb(255, 255, 255)';
    for (let parent = element; parent; parent = parent.parentElement) {
      const color = getComputedStyle(parent).backgroundColor;
      if (!color.startsWith('rgb(')) continue;
      backgroundColor = color;
      break;
    }
    const background = luminance(backgroundColor);
    return (Math.max(text, background) + .05) / (Math.min(text, background) + .05);
  });

  try {
    await page.reload({ waitUntil: 'load' });
    await ticket.locator('.ButtonPreset').first().waitFor();
    assert(!hasTools(), 'The ticket becomes ready without requesting a tool module');
    assert(!count(copyControls) && !count(copyStorage) && !count(preferenceWriter),
      'The ticket does not request copy controls, the preference writer or Chrome Sync storage');
    assert(count(presetEditor) === 0 && await panel.locator('.options-window').count() === 0,
      'The ticket becomes ready without downloading or mounting the preset editor');
    let releaseEditor;
    const editorGate = new Promise(resolve => { releaseEditor = resolve; });
    const holdEditor = async route => { await editorGate; await route.continue(); };
    await page.route(presetEditor, holdEditor);
    try {
      const started = page.waitForRequest(request => presetEditor.test(request.url()));
      await ticket.getByRole('button', { name: 'Configurar cantidades rápidas de AL30' }).click();
      await started;
      const status = panel.getByRole('status').filter({ hasText: 'Cargando herramienta' });
      assert(await statusContrast(status) >= 4.5, 'The first preset-editor loading state meets the 4.5:1 contrast minimum');
      assert(await panel.locator('.options-window').count() === 0, 'The editor stays unmounted while its module is in flight');
    } finally {
      releaseEditor();
      await page.unroute(presetEditor, holdEditor);
    }
    await panel.locator('input[role="searchbox"]:enabled').waitFor();
    assert(!hasTools(), 'The ticket shortcut opens presets without loading Ratios, the simulator, or options executions');
    assert(count(presetEditor) === 1, 'The first visit requests one preset editor module');
    assert(!count(copyControls) && !count(copyStorage) && !count(preferenceWriter),
      'Opening presets leaves all Chrome copy modules deferred');
    const savedPresets = () => page.evaluate(async () => (await chrome.storage.local.get('InstrumentPresets')).InstrumentPresets);
    const original = JSON.stringify(await savedPresets());
    await panel.getByText('AL30 usa la configuración de AL.', { exact: true }).waitFor();
    await panel.getByRole('button', { name: 'Editar cantidad del preset 1 de AL', exact: true }).click();
    const quantity = panel.getByRole('spinbutton', { name: 'Cantidad del preset 1 de AL', exact: true });
    await quantity.fill('234567');

    await tab('General').click();
    await panel.getByRole('checkbox', { name: 'Habilitar cantidades rápidas' }).and(panel.locator('input:enabled')).waitFor();
    const copies = panel.getByRole('region', { name: 'Copias en Chrome' });
    const copiesOf = name => copies.locator('details').filter({ has: page.getByText(name, { exact: true }) });
    const monitorCopy = copiesOf('Copia de pares del Monitor en Chrome');
    const operationsCopy = copiesOf('Copia de operaciones abiertas de Ratios en Chrome');
    await monitorCopy.locator('summary').click();
    await operationsCopy.locator('summary').click();
    assert(count(copyControls) === 1 && !count(copyStorage) && !count(monitorSync) && !count(preferenceWriter) &&
      !count(ratios) && !seen.includes('/ratio-operations-reader.js'),
      'General shows the copy controls without reading Matriz, loading Ratios or initializing Chrome Sync');
    const saltKey = 'OptionsPositionSaltV1:' + new URL(page.url()).origin;
    await page.evaluate(async key => {
      const store = window.mainStore.securityStore;
      store.securities = [...store.underlyingsForMatrix, ...store.options];
      await chrome.storage.local.remove(key);
    }, saltKey);
    for (const copy of [monitorCopy, operationsCopy]) {
      await copy.getByRole('button', { name: 'Recuperar de Chrome' }).click();
      await copy.getByRole('button', { name: 'Confirmar recuperación' }).waitFor();
      await copy.getByRole('button', { name: 'Cancelar' }).click();
    }
    assert(!count(copyStorage) && !count(ratios) &&
      !await page.evaluate(async key => (await chrome.storage.local.get(key))[key], saltKey),
      'Preparing and cancelling a Monitor or operations restore loads neither Sync nor Ratios and creates no local account salt');
    await tab('Cantidades rápidas').click();
    assert(await quantity.inputValue() === '234567' && count(presetEditor) === 1,
      'Visiting General keeps the draft and reuses the preset editor');

    const initialSheets = await page.evaluate(() => document.adoptedStyleSheets.length);
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    const hold = async route => { await gate; await route.continue(); };
    await page.route(simulator, hold);
    try {
      const started = page.waitForRequest(request => simulator.test(request.url()));
      await tab('Simulador de opciones').click();
      await started;
      const status = panel.getByRole('status').filter({ hasText: 'Cargando herramienta' });
      await status.waitFor();
      assert(count(simulator) === 1 && !count(operations) && !count(ratios), 'Only the selected simulator is requested and its loading state is visible');
      assert(await statusContrast(status) >= 4.5, 'Loading text meets the 4.5:1 contrast minimum');
      await page.keyboard.press('Tab');
      assert(await tab('P/L de hoy').evaluate(button => button.matches(':focus-visible')), 'Keyboard focus moves to the next tool while loading');
      await tab('Cantidades rápidas').click();
      await panel.locator('input[role="searchbox"]:enabled').waitFor();
    } finally {
      release();
      await page.unroute(simulator, hold);
    }

    await page.waitForFunction(start => document.adoptedStyleSheets.length === start + 1, initialSheets);
    assert(await panel.locator('.ct-sim').count() === 0 && !seen.includes('/options-market-reader.js'),
      'Leaving during download keeps the simulator unmounted without starting its data reader');
    await tab('Simulador de opciones').click();
    await panel.locator('.ct-sim').waitFor();
    assert(await page.evaluate(start => document.adoptedStyleSheets.length === start + 1, initialSheets), 'The simulator styles arrive with its module');
    await tab('Cantidades rápidas').click();
    assert(await quantity.inputValue() === '234567' && count(presetEditor) === 1,
      'Switching tools preserves the unsaved quantity and reuses the editor');
    assert(JSON.stringify(await savedPresets()) === original, 'The draft remains unsaved after switching tools');
    await panel.getByRole('button', { name: 'RAW', exact: true }).click();
    const rawFitsPanel = await panel.getByRole('textbox', { name: 'Presets RAW' }).evaluate(textarea => {
      const style = getComputedStyle(textarea);
      const editor = textarea.closest('.raw-presets-editor');
      return editor && getComputedStyle(editor).maxWidth === 'none' && style.minHeight === '100px' && style.resize === 'none';
    });
    assert(rawFitsPanel, 'The deferred styles preserve the embedded RAW width and height');
    await panel.getByRole('button', { name: 'Visual', exact: true }).click();
    await tab('Simulador de opciones').click();
    await panel.locator('.ct-sim').waitFor();
    await page.evaluate(() => { window.originalSimulatorPane = document.querySelector('.ct-sim'); });
    assert(!count(operations) && !seen.includes('/options-executions-reader.js'), 'Armado does not preload Operations or its reader');
    await operationsTab.click();
    await panel.getByRole('button', { name: 'Copiar Calls y Puts' }).waitFor();
    assert(count(operations) === 1 && !count(ratios), 'Options executions load on their own first visit');
    await panel.getByRole('button', { name: 'Volver a Matriz' }).click();
    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
    await panel.locator('.ro-monitor-table').waitFor();
    assert(count(ratios) === 1, 'The menu selects Ratios and loads it on its first visit');
    await tab('Simulador de opciones').click();
    await panel.locator('.ct-sim').waitFor();
    assert(count(simulator) === 1 && await page.evaluate(() => window.originalSimulatorPane === document.querySelector('.ct-sim')), 'Returning to the simulator reuses the module and preserves the mounted editor');

    await page.reload({ waitUntil: 'load' });
    const reject = route => route.abort();
    await page.route(operations, reject);
    try {
      await openPresets();
      await tab('Simulador de opciones').click();
      await operationsTab.click();
      const alert = panel.getByRole('alert').filter({ hasText: 'No se pudo cargar esta herramienta' });
      await alert.waitFor();
      assert(await statusContrast(alert) >= 4.5, 'Error text meets the 4.5:1 contrast minimum');
      await tab('Simulador de opciones').focus();
      await page.keyboard.press('Tab');
      assert(await tab('P/L de hoy').evaluate(button => button.matches(':focus-visible')) && count(pnl) === 0,
        'Keyboard focus moves to P/L without downloading the tool');
      await page.keyboard.press('Tab');
      assert(await tab('Mapa de la rueda').evaluate(button => button.matches(':focus-visible')) && count(heatmap) === 0, 'Keyboard focus reaches the map without downloading the tool');
      await page.keyboard.press('Tab');
      assert(await tab('Cantidades rápidas').evaluate(button => button.matches(':focus-visible')), 'Keyboard focus can leave the failed tool');
      await page.keyboard.press('Enter');
      await panel.locator('input[role="searchbox"]:enabled').waitFor();
      await page.keyboard.press('Escape');
      await panel.waitFor({ state: 'hidden' });
      assert(await ticket.getByRole('button', { name: 'Configurar cantidades rápidas de AL30' }).evaluate(button => button.matches(':focus')), 'Escape returns focus to the ticket shortcut');
      await ticket.locator('.ButtonPreset').first().click();
      assert(Number(await page.locator('#cantidad').inputValue()) > 0, 'A failed download leaves the preset editor and ticket usable');
    } finally { await page.unroute(operations, reject); }

    seen.length = 0;
    await page.reload({ waitUntil: 'load' });
    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)' }).click();
    await panel.locator('.ro-monitor-table').waitFor();
    assert(count(presetEditor) === 0 && await panel.locator('.options-window').count() === 0,
      'Opening Configuración on Ratios leaves the preset editor unmounted and undownloaded');
    assert(!count(copyControls) && !count(copyStorage) && !count(monitorSync),
      'Ratios starts without loading the copy controls or Chrome Sync');
    await tab('General').click();
    await panel.getByRole('checkbox', { name: 'Habilitar cantidades rápidas' }).and(panel.locator('input:enabled')).waitFor();
    assert(count(presetEditor) === 0 && await panel.locator('.options-window').count() === 0,
      'Opening General leaves the preset editor unmounted and undownloaded');
    await page.route(presetEditor, reject);
    try {
      await tab('Cantidades rápidas').click();
      const alert = panel.getByRole('alert').filter({ hasText: 'No se pudo cargar esta herramienta' });
      await alert.waitFor();
      assert(await statusContrast(alert) >= 4.5, 'A failed preset-editor download exposes a readable error');
      await tab('Ratios').click();
      await panel.locator('.ro-monitor-table').waitFor();
      await panel.getByRole('button', { name: 'Volver a Matriz' }).click();
      await ticket.locator('.ButtonPreset').first().click();
      assert(Number(await page.locator('#cantidad').inputValue()) > 0, 'A failed preset-editor download leaves the other tools and ticket usable');
    } finally { await page.unroute(presetEditor, reject); }
  } finally { page.off('request', onRequest); }
  return { checks };
}
