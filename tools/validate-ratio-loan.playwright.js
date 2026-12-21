// Run on the Ratios loopback fixture with the shared Playwright MCP.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url())) throw Error('Select the local Ratios fixture.');
  const button = name => page.getByRole('button', { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });
  const assert = (ok, detail) => { if (!ok) throw Error(detail); };
  const checks = [];
  const detail = page.locator('.ro-detail');
  const entryDate = field('Fecha/hora de apertura · Argentina');
  const estimateLoan = button('Estimar préstamo · GGAL');
  const editLoan = button('Editar préstamo · GGAL');
  const start = field('Inicio del préstamo · Argentina');
  const rate = field('TNA promedio (%)');
  const base = field('Precio base · ARS');
  const interest = detail.locator('.ro-pnl-lines > div').filter({ hasText: 'Interés estimado del préstamo' });
  const data = () => page.evaluate(async () => Object.values(await chrome.storage.local.get(null)).find(value => value?.operations?.length).operations[0]);
  const replaceOperation = operation => page.evaluate(async operation => {
    const values = await chrome.storage.local.get(null);
    const [key, book] = Object.entries(values).find(([, value]) => value?.operations?.some(candidate => candidate.id === operation.id));
    await chrome.storage.local.set({ [key]: { ...book, revision: crypto.randomUUID(),
      operations: book.operations.map(candidate => candidate.id === operation.id ? operation : candidate) } });
  }, operation);
  const showInterest = async (value, days) => {
    await interest.getByText(`ARS -${value}`, { exact: true }).waitFor();
    await detail.getByText(new RegExp(`^Préstamo · .+% TNA · ${days} ${days === 1 ? 'día' : 'días'}$`)).waitFor();
  };

  await page.addInitScript(({ origin, fixedTime }) => {
    if (location.origin !== origin) return;
    // Playwright's clock is shared by the browser context. Freeze only this fixture page.
    const NativeDate = Date;
    window.Date = new Proxy(NativeDate, {
      apply: () => new NativeDate(fixedTime).toString(),
      construct: (target, args, newTarget) => Reflect.construct(target, args.length ? args : [fixedTime], newTarget),
      get: (target, property, receiver) => property === 'now' ? () => fixedTime : Reflect.get(target, property, receiver),
    });
    let store;
    Object.defineProperty(window, 'mainStore', { configurable: true, get: () => store, set: next => {
      store = next;
      for (const instrument of next.securityStore.securities.filter(i => ['BMA-2', 'GGAL-2'].includes(i.id))) {
        instrument.cfiCode = 'ESXXXX';
        Object.assign(instrument.refData, { totalAmountFactor: 1, contractMultiplier: 1, roundLot: 1 });
      }
    } });
  }, { origin: new URL(page.url()).origin, fixedTime: Date.parse('2026-01-08T13:00:00.000Z') });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: 'Configuración' }).click();
  await button('Ratios').click();
  const row = page.locator('.ro-monitor-table tr').filter({ has: button('Invertir BMA/GGAL') });
  await row.getByRole('button', { name: 'Abrir operación', exact: true }).click();
  await entryDate.fill('2026-01-02T11:00');
  await field('Cantidad A').fill('100');
  await field('Precio de entrada A').fill('100');
  await field('Precio de entrada B').fill('50');
  await button('Abrir operación').click();
  await showInterest('1,64', 3);
  assert(await detail.getByRole('button', { name: /^Editar préstamo/ }).count() === 1, 'Only the short leg offers a loan');
  await editLoan.press('Enter');
  assert(await editLoan.getAttribute('aria-expanded') === 'true' && await rate.inputValue() === '2', 'Keyboard opens the automatic loan with 2% TNA');
  await detail.getByRole('heading', { level: 3, name: 'Préstamo de valores · GGAL', exact: true }).waitFor();
  assert(await start.inputValue() === '2026-01-05' && await start.getAttribute('min') === '2026-01-05', 'Friday opening defaults to the next settlement day');
  await start.fill('2026-01-03');
  await button('Guardar estimación').click();
  assert(!await start.evaluate(input => input.validity.valid) && !(await data()).legs[1].securitiesLoan, 'An invalid start does not replace the default');
  await start.fill('2026-01-10');
  await button('Guardar estimación').click();
  await page.getByRole('alert').filter({ hasText: 'Ingresá una fecha efectiva de liquidación para el préstamo de 24 h.' }).waitFor();
  assert(!(await data()).legs[1].securitiesLoan, 'A weekend after the minimum still cannot be saved');
  await start.fill('2026-01-05');
  await rate.press('Tab');
  const layout = await page.locator('.ro-loan-fields').evaluate(grid => {
    const { left, right } = grid.getBoundingClientRect();
    const inputs = [...grid.querySelectorAll('input')];
    const fits = inputs.every(input => input.getBoundingClientRect().left >= left && input.getBoundingClientRect().right <= right + 1);
    const luminance = color => color.match(/[0-9]+/g).slice(0, 3).map(Number).map(value => value / 255)
      .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
      .reduce((sum, value, index) => sum + [.2126, .7152, .0722][index] * value, 0);
    const contrast = (a, b) => (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
    const surface = luminance(getComputedStyle(grid.closest('.ct-ratio-ops')).backgroundColor);
    const style = getComputedStyle(inputs[2]);
    return { fits, focus: inputs[2] === document.activeElement && inputs[2].matches(':focus-visible'),
      focusContrast: contrast(luminance(style.outlineColor), surface),
      textContrast: contrast(luminance(style.color), luminance(style.backgroundColor)) };
  });
  assert(layout.fits && layout.focus && layout.focusContrast >= 3 && layout.textContrast >= 4.5,
    'Loan inputs fit and show legible text and keyboard focus: ' + JSON.stringify(layout));
  await button('Guardar estimación').click();
  await showInterest('1,64', 3);
  const costStyle = await interest.locator('strong > span').evaluate(amount => {
    const { color } = getComputedStyle(amount);
    const background = getComputedStyle(amount.closest('.ct-ratio-ops')).backgroundColor;
    const channels = color => color.match(/\d+/g).slice(0, 3).map(Number);
    const luminance = color => channels(color).map(value => value / 255)
      .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4)
      .reduce((sum, value, index) => sum + [.2126, .7152, .0722][index] * value, 0);
    const [r, g, b] = channels(color);
    const [lighter, darker] = [luminance(color), luminance(background)].sort((a, b) => b - a);
    return { red: r > g && r > b, contrast: (lighter + .05) / (darker + .05) };
  });
  assert(costStyle.red && costStyle.contrast >= 4.5, 'The negative interest is legible in red: ' + JSON.stringify(costStyle));
  const fullViewport = page.viewportSize();
  try {
    await page.setViewportSize({ width: 420, height: fullViewport?.height ?? 1000 });
    const fits = await detail.evaluate(card => {
      const loan = [...card.querySelectorAll('td small')].find(label => label.textContent.startsWith('Préstamo · '));
      const interest = [...card.querySelectorAll('.ro-pnl-lines > div')].find(line => line.firstElementChild.textContent === 'Interés estimado del préstamo');
      if (!loan || !interest) return false;
      const { left, right } = card.getBoundingClientRect();
      return [loan, interest].every(element => {
        const text = document.createRange();
        text.selectNodeContents(element);
        return [...text.getClientRects()].every(rect => rect.left >= left && rect.right <= right + 1);
      });
    });
    assert(fits, 'The loan days, interest label and amount fit inside the detail at 420 px');
  } finally {
    if (fullViewport) await page.setViewportSize(fullViewport);
  }
  await editLoan.and(page.locator(':focus')).waitFor();
  assert((await data()).legs[1].securitiesLoan.basePrice === undefined, 'An empty base uses the entry price');
  await editLoan.press('Enter');
  await button('Cancelar').press('Enter');
  await editLoan.and(page.locator(':focus')).waitFor();
  checks.push('Automatic 2% loan starts on the next settlement day, shows elapsed days and a red negative interest, and validates edits');

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: 'Configuración' }).click();
  await button('Ratios').click();
  await button('3 · Operaciones abiertas (1)').click();
  await showInterest('1,64', 3);
  await editLoan.click();
  await rate.fill('4');
  await base.fill('100');
  await button('Guardar estimación').click();
  await showInterest('6,58', 3);
  assert((await data()).legs[1].securitiesLoan.annualRate === 4, 'A revised average is persisted');
  checks.push('Persisted settings reload and the new TNA and base price recalculate earlier days');

  const confirmedOperation = await data();
  const earlierDate = structuredClone(confirmedOperation);
  earlierDate.legs[1].securitiesLoan.startDate = '2026-01-03';
  await replaceOperation(earlierDate);
  await showInterest('10,96', 5);
  await editLoan.click();
  assert(await start.inputValue() === '2026-01-03' && await start.evaluate(input => input.validity.valid),
    'An already saved effective date remains valid in the editor');
  await rate.fill('2');
  await button('Guardar estimación').click();
  await showInterest('5,48', 5);
  assert((await data()).legs[1].securitiesLoan.startDate === '2026-01-03', 'Repricing preserves the confirmed effective date');
  checks.push('A saved effective date can still be repriced after a calendar change');

  await editLoan.click();
  const revised = structuredClone(confirmedOperation);
  revised.direction = -1;
  revised.legs[0].side = -1;
  revised.legs[1].side = 1;
  delete revised.legs[1].securitiesLoan;
  await replaceOperation(revised);
  await button('Editar préstamo · BMA').waitFor();
  await rate.waitFor({ state: 'detached' });
  await replaceOperation(confirmedOperation);
  await showInterest('6,58', 3);
  assert(await rate.count() === 0, 'The stale draft stays closed when the original leg returns');
  checks.push('A revised short direction dismisses an obsolete loan draft');

  await editLoan.click();
  await button('Quitar estimación').click();
  await estimateLoan.waitFor();
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('link', { name: 'Configuración' }).click();
  await button('Ratios').click();
  await button('3 · Operaciones abiertas (1)').click();
  await estimateLoan.waitFor();
  assert(await interest.count() === 0, 'Removing the estimate survives reloading');
  await estimateLoan.click();
  assert(await start.inputValue() === '2026-01-05' && await rate.inputValue() === '2', 'A removed estimate can be enabled with the default values');
  await rate.fill('4');
  await base.fill('100');
  await button('Guardar estimación').click();
  await showInterest('6,58', 3);
  checks.push('Removing the estimate survives reload and manual editing can enable it again');

  const outsideCalendar = structuredClone(confirmedOperation);
  outsideCalendar.openedAt = '2025-12-30T14:00:00.000Z';
  delete outsideCalendar.legs[1].securitiesLoan;
  // The fixture can preserve schema 6 even when the last manual loan is removed.
  await replaceOperation(outsideCalendar);
  await estimateLoan.click();
  await detail.getByText(/Confirmá la fecha de inicio/).waitFor();
  assert(await start.inputValue() === '' && await rate.inputValue() === '2' && await interest.count() === 0,
    'The form leaves the start blank and the P&L excludes interest until an effective date is supplied');
  await button('Cancelar').click();
  await replaceOperation(confirmedOperation);
  await showInterest('6,58', 3);
  checks.push('Outside the verified calendar the editor requires an explicit date before accruing interest');

  for (const [date, action, cost, days] of [['2026-01-06', 'Cerrar 25%', '5,48', 3], ['2026-01-07', 'Cerrar todo', '3,84', 2]]) {
    await field('Fecha/hora del cierre · Argentina').fill(date + 'T11:00');
    await field('Precio cierre A').fill('100');
    await field('Precio cierre B').fill('50');
    await button(action).click();
    await showInterest(cost, days);
  }
  assert((await data()).legs[1].exits.map(exit => exit.quantity).join(',') === '50,150', 'Only the recorded remaining quantity accrues after a partial close');
  assert(await editLoan.count() === 0, 'A fully closed operation keeps its cost and leaves the settings read-only');
  checks.push('Backdated partial and total closures freeze the respective short quantities');
  return { checks, count: checks.length, costStyle, productionBundle: true, syntheticOnly: true };
}
