// Packaged Monitor on the offline Ratios fixture.
async page => {
  const url = new URL(page.url());
  if (url.hostname !== '127.0.0.1' || url.pathname !== '/fixture') throw Error('Use the offline Ratios fixture.');
  const checks = [], assert = (ok, message) => { if (!ok) throw Error(message); checks.push(message); };
  const button = (name, root = page) => root.getByRole('button', { name, exact: true });
  const tabs = page.getByRole('group', { name: 'Filtrar ratios por grupo' });
  const tab = name => tabs.getByRole('button', { name });
  const rows = page.locator('.ro-monitor-table tbody tr');
  const dialog = page.getByRole('dialog');
  const group = dialog.getByRole('combobox', { name: 'Grupo' });
  const allVisible = page.getByRole('checkbox', { name: 'Seleccionar filas visibles' });
  const ids = () => rows.evaluateAll(elements => elements.map(row => row.dataset.rowId));
  const waitForCount = count => page.waitForFunction(n => document.querySelectorAll('.ro-monitor-table tbody tr').length === n, count);
  const focusIs = locator => locator.evaluate(element => element === document.activeElement);
  async function open() {
    await page.getByRole('link', { name: 'Configuración (ChuchoTriz)', exact: true }).click();
    await button('Ratios').click();
    await button('Editar BMA/GGAL').waitFor();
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
  assert(await tab(/^Todos /).getAttribute('aria-pressed') === 'true' &&
    (await tab(/^Sin grupo /).textContent()).trim() === `Sin grupo ${originalCount}`,
  'Todos and Sin grupo include existing pairs');
  assert(await allVisible.evaluate(input => {
    const header = input.closest('th');
    const gear = header.querySelector('.ro-column-gear').getBoundingClientRect();
    const sort = header.querySelector('.ro-sort-button').getBoundingClientRect();
    return input.getBoundingClientRect().right < gear.left && gear.right <= sort.left;
  }), 'The selection checkbox, columns menu and sort control fit in the same header');

  await create('Dólar');
  await page.getByText('Todavía no hay ratios en este grupo.').waitFor();
  await tab(/^Dólar 0$/).and(page.locator(':focus')).waitFor();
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
  await name.fill('Acciones');
  await button('Mover ratios', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('Todavía no hay ratios en este grupo.').waitFor();
  await button('Ver Acciones').click();
  await waitForCount(2);
  assert(await tab(/^Acciones 2$/).getAttribute('aria-pressed') === 'true', 'Bulk assignment updates both groups and links to the destination');

  await edit.click();
  await group.selectOption('');
  await button('Guardar cambios', dialog).click();
  await button('Ver Sin grupo').click();
  await edit.waitFor();
  await page.reload();
  await open();
  await tab(/^Acciones 1$/).click();
  await button('Editar BBAR/GGAL').waitFor();
  assert(await rows.count() === 1 && await tab(/^Dólar 0$/).count() === 1, 'Group membership and empty groups survive reload');

  const revision = () => page.evaluate(async () => Object.entries(await chrome.storage.local.get(null))
    .find(([key]) => key.startsWith('RatioOperationsV1:'))?.[1].revision);
  const beforeNoop = await revision();
  await allVisible.check();
  await button('Mover a grupo').click();
  await group.selectOption({ label: 'Acciones' });
  await button('Mover ratios', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('La selección ya está en el grupo elegido.', { exact: true }).waitFor();
  assert(typeof beforeNoop === 'string' && await revision() === beforeNoop,
    'Reassigning the same group leaves the saved revision intact');

  await tab(/^Todos /).click();
  await page.getByRole('checkbox', { name: 'Seleccionar BBAR/GGAL', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Seleccionar BMA/GGAL', exact: true }).check();
  await button('Mover a grupo').click();
  await group.selectOption({ label: 'Acciones' });
  await button('Mover ratios', dialog).click();
  await dialog.waitFor({ state: 'hidden' });
  const moveNotice = page.getByText('Ratio movido.', { exact: true });
  await moveNotice.waitFor();
  assert(await tab(/^Acciones 2$/).isVisible(),
    'A mixed selection only counts the pairs that actually move');

  await tab(/^Acciones 2$/).click();
  await button('Quitar par BMA/GGAL').click();
  await waitForCount(1);
  await button('Agregar pares predeterminados').click();
  await page.getByText('Se agregó un par predeterminado.', { exact: true }).waitFor();
  await button('Ver Sin grupo').click();
  await edit.waitFor();
  assert(await tab(/^Sin grupo /).getAttribute('aria-pressed') === 'true',
    'Restoring a default from a named group links to its row in Sin grupo');

  await page.setViewportSize({ width: 420, height: 900 });
  await create('Acciones internacionales');
  await create('Bonos corporativos USD');
  const geometry = await tabs.evaluate(element => {
    const all = element.firstElementChild.getBoundingClientRect();
    const strip = element.lastElementChild;
    return [all.left >= 0 && all.right <= innerWidth, strip.scrollWidth > strip.clientWidth, element.getBoundingClientRect().right <= innerWidth];
  });
  await tab(/^Todos /).click();
  await waitForCount(originalCount + 1);
  assert(geometry.every(Boolean), 'Todos stays visible while group tabs scroll on a narrow screen');
  await page.setViewportSize({ width: 1440, height: 1000 });
  return { checks };
}
