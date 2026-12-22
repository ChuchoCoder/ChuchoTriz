// Packaged Monitor on the offline Ratios fixture.
async (page, _group, peer) => {
  const url = new URL(page.url());
  if (url.hostname !== '127.0.0.1' || url.pathname !== '/fixture') throw Error('Use the offline Ratios fixture.');
  if (!peer) throw Error('The Ratios groups validator requires two prepared QA tabs.');
  const checks = [], assert = (ok, message) => { if (!ok) throw Error(message); checks.push(message); };
  const button = (name, root = page) => root.getByRole('button', { name, exact: true });
  const tabs = page.getByRole('group', { name: 'Filtrar ratios por grupo' });
  const groupActions = page.getByRole('group', { name: 'Administrar grupos del Monitor' });
  const pairActions = page.getByRole('group', { name: 'Agregar pares al Monitor' });
  const alertControls = page.getByRole('group', { name: 'Alertas dinámicas' });
  const detection = alertControls.getByText('Detectar saltos intradiarios', { exact: true });
  const popup = alertControls.getByText('Mostrar aviso emergente', { exact: true });
  const remove = button('Eliminar grupo', groupActions);
  const tab = name => tabs.getByRole('button', { name });
  const rows = page.locator('.ro-monitor-table tbody tr');
  const dialog = page.getByRole('dialog');
  const group = dialog.getByRole('combobox', { name: 'Grupo' });
  const allVisible = page.getByRole('checkbox', { name: 'Seleccionar filas visibles' });
  const ids = () => rows.evaluateAll(elements => elements.map(row => row.dataset.rowId));
  const waitForCount = count => page.waitForFunction(n => document.querySelectorAll('.ro-monitor-table tbody tr').length === n, count);
  const focusIs = locator => locator.evaluate(element => element === document.activeElement);
  async function open(browserTab = page) {
    await browserTab.getByRole('link', { name: 'Configuración (ChuchoTriz)', exact: true }).click();
    await button('Ratios', browserTab).click();
    await button('Editar BMA/GGAL', browserTab).waitFor();
  }
  async function create(name) {
    await button('Nuevo grupo').click();
    await dialog.getByLabel('Nombre del grupo').fill(name);
    await button('Crear grupo', dialog).click();
    await dialog.waitFor({ state: 'hidden' });
  }
  async function pick(name, ticker) {
    await dialog.getByLabel(name, { exact: true }).fill(ticker);
    await dialog.getByRole('option').filter({ hasText: ticker }).first().click();
  }
  await open();
  const originalCount = await rows.count();
  const presetNames = ['Acciones 0', 'Bonos 0', 'Dólar 0', 'CEDEARs 0', `Sin grupo ${originalCount}`];
  const groupLabels = () => tabs.locator('.ro-watch-group-scroll button').evaluateAll(buttons => buttons.map(item => item.textContent.trim()));
  assert(JSON.stringify(await groupLabels()) === JSON.stringify(presetNames),
    'A new Monitor starts with the four empty preset groups in order');
  assert(await tab(/^Todos /).getAttribute('aria-pressed') === 'true' &&
    (await tab(/^Sin grupo /).textContent()).trim() === `Sin grupo ${originalCount}`,
  'Todos and Sin grupo include existing pairs');
  assert(await button('Nuevo grupo', groupActions).isVisible() && await remove.count() === 0,
    'Nuevo grupo is available beside the filters and Todos does not offer group deletion');
  assert(await allVisible.evaluate(input => {
    const header = input.closest('th');
    const gear = header.querySelector('.ro-column-gear').getBoundingClientRect();
    const sort = header.querySelector('.ro-sort-button').getBoundingClientRect();
    return input.getBoundingClientRect().right < gear.left && gear.right <= sort.left;
  }), 'The selection checkbox, columns menu and sort control fit in the same header');

  await tab(/^Dólar 0$/).click();
  await page.getByText('Todavía no hay ratios en este grupo.').waitFor();
  await tab(/^Dólar 0$/).and(page.locator(':focus')).waitFor();
  await remove.waitFor();
  const [selectedTabBox, createBox, removeBox, addBox, defaultsBox] = await Promise.all([
    tab(/^Dólar 0$/).boundingBox(), button('Nuevo grupo', groupActions).boundingBox(), remove.boundingBox(),
    button('Agregar ratio', pairActions).boundingBox(), button('Agregar pares predeterminados', pairActions).boundingBox(),
  ]);
  assert([selectedTabBox, createBox, removeBox, addBox, defaultsBox].every(Boolean) &&
    Math.abs(selectedTabBox.y - createBox.y) <= 4 && createBox.x >= selectedTabBox.x + selectedTabBox.width &&
    createBox.y === removeBox.y && Math.abs(removeBox.x - createBox.x - createBox.width) <= 8 &&
    addBox.y === defaultsBox.y && Math.abs(defaultsBox.x - addBox.x - addBox.width) <= 8,
  'Desktop groups the actions beside the tabs and keeps both add-pair actions together');
  const [detectionBox, popupBox] = await Promise.all([detection.boundingBox(), popup.boundingBox()]);
  const centerY = box => box.y + box.height / 2;
  assert(detectionBox && popupBox &&
    detectionBox.x >= defaultsBox.x + defaultsBox.width && popupBox.x >= detectionBox.x + detectionBox.width &&
    Math.abs(centerY(detectionBox) - centerY(defaultsBox)) <= 1 &&
    Math.abs(centerY(popupBox) - centerY(defaultsBox)) <= 1,
  'Desktop aligns detection and popup controls to the right of Agregar pares predeterminados');
  const actionColors = await page.getByRole('button', {
    name: /^(Nuevo grupo|Eliminar grupo|Agregar pares predeterminados)$/,
  }).evaluateAll(buttons => {
    const luminance = color => color.match(/\d+(?:\.\d+)?/g).slice(0, 3).reduce((total, channel, i) => {
      const x = Number(channel) / 255;
      return total + [.2126, .7152, .0722][i] * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
    }, 0);
    const contrast = (color, background) => (Math.max(color, background) + .05) / (Math.min(color, background) + .05);
    return buttons.map(button => {
      const svg = button.querySelector('svg');
      const path = svg?.querySelector('path');
      if (!path) return null;
      const style = getComputedStyle(button);
      const box = svg.getBoundingClientRect();
      const background = luminance(style.backgroundColor);
      return { icon: path.getAttribute('d'), visible: box.width > 0 && box.height > 0 && svg.getAttribute('aria-hidden') === 'true',
        iconContrast: contrast(luminance(getComputedStyle(path).stroke), background),
        textContrast: contrast(luminance(style.color), background) };
    });
  });
  assert(actionColors.length === 3 && new Set(actionColors.map(action => action?.icon)).size === 3 &&
    actionColors.every(action => action?.visible && action.iconContrast >= 3 && action.textContrast >= 4.5),
  'All three actions have distinct, visible icons and legible labels');
  checks.push(`Minimum contrast: icons ${Math.min(...actionColors.map(action => action.iconContrast)).toFixed(2)}:1, labels ${Math.min(...actionColors.map(action => action.textContrast)).toFixed(2)}:1`);
  await button('Agregar ratio').click();
  const dollarId = await group.inputValue();
  assert(Boolean(dollarId), 'New ratio inherits the selected group');
  await pick('Instrumento A', 'BBAR');
  await pick('Instrumento B', 'GGAL');
  await button('Agregar ratio', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  await button('Editar BBAR/GGAL').waitFor();

  await tab(/^Todos /).click();
  const edit = button('Editar BMA/GGAL');
  await edit.click();
  assert(await group.inputValue() === '' && await focusIs(group), 'Editing a legacy ratio focuses its optional group');
  await group.selectOption(dollarId);
  await page.keyboard.press('Escape');
  await edit.and(page.locator(':focus')).waitFor();
  await edit.click();
  assert(await group.inputValue() === '', 'Cancel discards grouping changes');
  await group.selectOption(dollarId);
  await button('Guardar cambios', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  await button('Orden manual').click();
  const globalOrder = await ids();
  const tableWrap = page.locator('.ro-monitor-wrap');
  const scrolled = await tableWrap.evaluate(element => {
    element.style.maxHeight = '85px';
    element.scrollTop = element.scrollHeight;
    return element.scrollTop > 0;
  });
  await tab(/^Dólar 2$/).click();
  await waitForCount(2);
  assert(scrolled && await tableWrap.evaluate(element => element.scrollTop === 0),
    'Changing groups opens the next table at its first row');
  await tableWrap.evaluate(element => element.style.removeProperty('max-height'));
  const beforeOrder = await ids();
  await rows.first().locator('.ro-row-handle').press('ArrowDown');
  await page.waitForFunction(id => document.querySelector('.ro-monitor-table tbody tr:nth-child(2)')?.dataset.rowId === id &&
    document.querySelector('.ro-row-handle')?.getAttribute('aria-disabled') === 'false', beforeOrder[0]);
  await tab(/^Todos /).click();
  const afterOrder = await ids();
  assert(afterOrder.every((id, index) => beforeOrder.includes(id) || id === globalOrder[index]),
    'Group reorder keeps the positions of other pairs');

  await tab(/^Dólar 2$/).click();
  await rows.first().getByRole('checkbox').check();
  assert(await allVisible.evaluate(element => element.indeterminate), 'The header reflects a partial selection');
  await allVisible.check();
  await button('Mover a grupo').click();
  await group.selectOption({ label: '+ Crear grupo…' });
  const name = dialog.getByLabel('Nombre del grupo');
  await name.fill('dolar');
  await button('Mover ratios', dialog).click();
  await dialog.getByRole('alert').filter({ hasText: 'Ya existe un grupo con ese nombre.' }).waitFor();
  await name.fill('Acciones locales');
  await button('Mover ratios', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Todavía no hay ratios en este grupo.').waitFor();
  await button('Ver Acciones locales').click();
  await waitForCount(2);
  assert(await tab(/^Acciones locales 2$/).getAttribute('aria-pressed') === 'true', 'Bulk assignment updates both groups and links to the destination');

  await edit.click();
  await group.selectOption('');
  await button('Guardar cambios', dialog).click();
  await button('Ver Sin grupo').click();
  await edit.waitFor();
  await page.reload();
  await open();
  await tab(/^Acciones locales 1$/).click();
  await button('Editar BBAR/GGAL').waitFor();
  assert(await rows.count() === 1 && await tab(/^Dólar 0$/).count() === 1, 'Group membership and empty groups survive reload');

  const book = () => page.evaluate(async () => Object.entries(await chrome.storage.local.get(null))
    .find(([key]) => key.startsWith('RatioOperationsV1:'))?.[1]);
  const revision = async () => (await book()).revision;
  const beforeNoop = await revision();
  await allVisible.check();
  await button('Mover a grupo').click();
  await group.selectOption({ label: 'Acciones locales' });
  await button('Mover ratios', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('La selección ya está en el grupo elegido.', { exact: true }).waitFor();
  assert(typeof beforeNoop === 'string' && await revision() === beforeNoop,
    'Reassigning the same group leaves the saved revision intact');

  await tab(/^Todos /).click();
  await page.getByRole('checkbox', { name: 'Seleccionar BBAR/GGAL', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Seleccionar BMA/GGAL', exact: true }).check();
  await button('Mover a grupo').click();
  await group.selectOption({ label: 'Acciones locales' });
  await button('Mover ratios', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  const moveNotice = page.getByText('Ratio movido.', { exact: true });
  await moveNotice.waitFor();
  assert(await tab(/^Acciones locales 2$/).isVisible(),
    'A mixed selection only counts the pairs that actually move');

  await tab(/^Acciones locales 2$/).click();
  await button('Quitar par BMA/GGAL').click();
  await waitForCount(1);
  await button('Agregar pares predeterminados').click();
  await page.getByText('Se agregó un par predeterminado.', { exact: true }).waitFor();
  await button('Ver Sin grupo').click();
  await edit.waitFor();
  assert(await tab(/^Sin grupo /).getAttribute('aria-pressed') === 'true' && await remove.count() === 0,
    'Restoring a default links to Sin grupo, which does not offer group deletion');

  await page.setViewportSize({ width: 420, height: 900 });
  assert(await alertControls.evaluate(group => {
    const { left, right } = group.closest('.ro-monitor-toolbar').getBoundingClientRect();
    const labels = [...group.querySelectorAll('label')];
    return labels.length === 2 && left >= 0 && right <= innerWidth + 1 && labels.every(label => {
      const bounds = label.getBoundingClientRect();
      return bounds.width > 0 && bounds.left >= left - 1 && bounds.right <= right + 1;
    });
  }), 'Detection and popup controls fit inside the Monitor toolbar at 420px');
  await create('Acciones internacionales');
  await create('Bonos corporativos USD');
  const geometry = await tabs.evaluate(element => {
    const all = element.firstElementChild.getBoundingClientRect();
    const strip = element.lastElementChild;
    return [all.left >= 0 && all.right <= innerWidth, strip.scrollWidth > strip.clientWidth, element.getBoundingClientRect().right <= innerWidth];
  });
  const cedears = tab(/^CEDEARs 0$/);
  await tab(/^Dólar 0$/).focus();
  await page.keyboard.press('Tab');
  await cedears.and(page.locator(':focus-visible')).waitFor();
  await page.keyboard.press('Enter');
  await page.getByText('Todavía no hay ratios en este grupo.').waitFor();
  assert(await cedears.evaluate(button => {
    const focus = getComputedStyle(button);
    const bounds = button.getBoundingClientRect();
    const strip = button.parentElement.getBoundingClientRect();
    return button.getAttribute('aria-pressed') === 'true' && button.matches(':focus-visible') &&
      focus.outlineStyle !== 'none' && Number.parseFloat(focus.outlineWidth) > 0 &&
      bounds.left >= strip.left - 1 && bounds.right <= strip.right + 1;
  }), 'A preset group scrolls into view and can be selected with Tab and Enter at 420px');
  await tab(/^Todos /).click();
  await waitForCount(originalCount + 1);
  assert(geometry.every(Boolean), 'Todos stays visible while group tabs scroll on a narrow screen');
  await page.setViewportSize({ width: 1440, height: 1000 });

  const reference = (await book()).watch.find(pair => pair.c);
  if (!reference) throw Error('The fixture needs a pair with reference C.');
  await rows.and(page.locator(`tr[data-row-id="${reference.id}"]`))
    .getByRole('button', { name: /^Editar / }).click();
  await group.selectOption({ label: 'Acciones locales' });
  await button('Guardar cambios', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  await tab(/^Acciones locales 2$/).waitFor();
  const before = await book();
  const removedId = before.watchGroups.find(item => item.name === 'Acciones locales').id;
  const expectedWatch = before.watch.map(pair => {
    if (pair.groupId !== removedId) return pair;
    const { groupId: _, ...withoutGroup } = pair;
    return withoutGroup;
  });
  const expectedGroups = before.watchGroups.filter(item => item.id !== removedId);

  const errors = [], external = [];
  peer.on('pageerror', error => errors.push(error.message));
  await peer.route('**/*', route => {
    const origin = new URL(route.request().url()).origin;
    if (origin === url.origin) return route.continue();
    external.push(origin);
    return route.abort();
  });
  const session = await peer.context().newCDPSession(peer);
  try {
    await session.send('Network.enable');
    await session.send('Network.setBlockedURLs', { urls: ['ws://*', 'wss://*'] });
    session.on('Network.webSocketCreated', event => external.push(new URL(event.url).origin));
    const theme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    await peer.emulateMedia({ colorScheme: theme });
    await peer.setViewportSize({ width: 1440, height: 1000 });
    peer.setDefaultTimeout(6000);
    await peer.goto(url.href, { waitUntil: 'domcontentloaded' });
    await peer.bringToFront();
    await open(peer);
    assert(await peer.evaluate(() => getComputedStyle(document.documentElement).colorScheme) === theme,
      'Both tabs use the selected theme');

    const peerTabs = peer.getByRole('group', { name: 'Filtrar ratios por grupo' });
    const peerDialog = peer.getByRole('dialog', { name: 'Eliminar grupo' });
    await peerTabs.getByRole('button', { name: /^Acciones locales 2$/ }).click();
    await button('Eliminar grupo', peer).click();
    await peerDialog.waitFor();

    await page.bringToFront();
    await tab(/^Acciones locales 2$/).click();
    await page.setViewportSize({ width: 420, height: 900 });
    const narrowActions = await groupActions.evaluate(group => {
      const [create, remove] = [...group.querySelectorAll('button')].map(button => button.getBoundingClientRect());
      const row = group.getBoundingClientRect();
      return { aligned: Math.abs(create.y - remove.y) <= 1, gap: remove.left - create.right,
        left: create.left, right: remove.right, containerLeft: row.left, containerRight: row.right, viewport: innerWidth };
    });
    assert(narrowActions.aligned && narrowActions.gap >= 0 && narrowActions.left >= narrowActions.containerLeft - 1 &&
      narrowActions.right <= narrowActions.containerRight + 1 && narrowActions.containerRight <= narrowActions.viewport,
    `At 420px both group actions fit together without extending outside the viewport (${JSON.stringify(narrowActions)})`);
    await button('Nuevo grupo').focus();
    await page.keyboard.press('Tab');
    await remove.and(page.locator(':focus-visible')).waitFor();
    const outline = await remove.evaluate(element => {
      const luminance = color => color.match(/\d+(?:\.\d+)?/g).slice(0, 3).reduce((total, channel, i) => {
        const x = Number(channel) / 255;
        return total + [.2126, .7152, .0722][i] * (x <= .04045 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4);
      }, 0);
      const style = getComputedStyle(element);
      const color = luminance(style.outlineColor);
      const background = luminance(getComputedStyle(element.closest('.ct-ratio-ops')).backgroundColor);
      const contrast = (Math.max(color, background) + .05) / (Math.min(color, background) + .05);
      return { contrast, width: Number.parseFloat(style.outlineWidth), style: style.outlineStyle };
    });
    assert(outline.contrast >= 3 && outline.width > 0 && !['none', 'hidden'].includes(outline.style),
      `The keyboard focus outline on Eliminar grupo has ${outline.contrast.toFixed(2)}:1 contrast`);
    await page.keyboard.press('Enter');
    await button('Cancelar', dialog).and(page.locator(':focus')).waitFor();
    assert(await dialog.evaluate(element => {
      const rect = element.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight &&
        element.scrollWidth <= element.clientWidth;
    }), 'The keyboard confirmation fits at 420px');
    await dialog.getByText('Se eliminará el grupo «Acciones locales». Sus pares pasarán a Sin grupo.').waitFor();
    const dangerColor = await button('Eliminar grupo', dialog).evaluate(element => getComputedStyle(element).color);
    await page.keyboard.press('Escape');
    await remove.and(page.locator(':focus')).waitFor();
    assert(dangerColor === (theme === 'light' ? 'rgb(129, 38, 65)' : 'rgb(255, 141, 153)') &&
      await revision() === before.revision, 'The confirmation follows the theme and Escape cancels without a write');

    await page.setViewportSize({ width: 1440, height: 1000 });
    await remove.click();
    await button('Eliminar grupo', dialog).click();
    await dialog.waitFor({ state: 'hidden' });
    await tab(/^Sin grupo /).and(page.locator(':focus')).waitFor();
    await button('Editar BBAR/GGAL').waitFor();
    const after = await book();
    assert(JSON.stringify(after.watch) === JSON.stringify(expectedWatch) &&
      JSON.stringify(after.watchGroups) === JSON.stringify(expectedGroups) &&
      JSON.stringify(after.operations) === JSON.stringify(before.operations),
      'Deleting the group keeps all pairs in order, preserves reference C and leaves operations intact');

    await peer.bringToFront();
    await peer.locator('.ro-watch-group-scroll button').filter({ hasText: /^Acciones locales 2$/ }).waitFor({ state: 'detached' });
    await button('Eliminar grupo', peerDialog).click();
    await peerDialog.getByRole('alert').filter({ hasText: 'El registro cambió.' }).waitFor();
    await button('Cancelar', peerDialog).click();
    assert(await revision() === after.revision &&
      await peerTabs.getByRole('button', { name: /^Todos / }).getAttribute('aria-pressed') === 'true',
      'The second tab sees the deletion and rejects its stale confirmation without another write');

    await peerTabs.getByRole('button', { name: /^Dólar 0$/ }).click();
    await button('Eliminar grupo', peer).click();
    await button('Eliminar grupo', peerDialog).click();
    await peerDialog.waitFor({ state: 'hidden' });
    await page.bringToFront();
    await tab(/^Dólar 0$/).waitFor({ state: 'detached' });
    const final = await book();
    assert(JSON.stringify(final.watch) === JSON.stringify(expectedWatch) &&
      JSON.stringify(final.operations) === JSON.stringify(before.operations),
      'Deleting an empty group updates the other tab without changing any pair');
    await page.reload();
    await open();
    const afterReload = await groupLabels();
    assert(!afterReload.some(label => label.startsWith('Dólar ')) &&
      ['Acciones 0', 'Bonos 0', 'CEDEARs 0'].every(label => afterReload.includes(label)),
      'Reload keeps the deleted preset group absent and preserves the other preset groups');
    assert(!errors.length && !external.length, 'Both tabs stayed on the offline fixture without page errors');
  } finally {
    await session.detach().catch(() => {});
  }
  return { checks };
}
