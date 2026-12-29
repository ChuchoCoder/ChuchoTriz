async page => {
  const url = page.url();
  const fixture = new URL(url);
  if (fixture.hostname !== '127.0.0.1') throw Error('Local usage fixture required');
  await page.route('**/market-fixture.js?scenario=regression', async route => {
    const response = await route.fetch();
    const source = await response.text();
    await route.fulfill({ response, body: source + `
      window.ctUsageEvents = [];
      const sendFixture = chrome.runtime.sendMessage;
      chrome.runtime.sendMessage = message => {
        if (message.type !== 'chuchotriz:usage') return sendFixture(message);
        ctUsageEvents.push(message.event);
        return Promise.resolve();
      };
    ` });
  });
  await page.goto(url);
  await page.evaluate(() => chrome.storage.local.remove('ChuchoTrizUsageConsentV1'));
  const entry = page.getByRole('link', { name: 'Configuración (ChuchoTriz)' });
  const notice = page.getByRole('dialog', { name: 'Ayudanos a mejorar ChuchoTriz' });
  const consent = notice.getByRole('switch', { name: 'Compartir estadísticas de uso' });
  const accept = notice.getByRole('button', { name: 'Aceptar', exact: true });
  const panel = page.locator('#ct-free-settings-panel');
  const tool = name => panel.getByRole('button', { name, exact: true });
  const state = () => page.evaluate(async () => ({
    choice: (await chrome.storage.local.get('ChuchoTrizUsageConsentV1')).ChuchoTrizUsageConsentV1 ?? null,
    events: ctUsageEvents,
  }));
  const checks = [];
  const check = (condition, label) => { if (!condition) throw Error(label); checks.push(label); };
  const exercise = async () => { await tool('Ratios').click(); await tool('Simulador de opciones').click(); };

  await entry.click();
  await notice.waitFor();
  check(await consent.isChecked(), 'La selección inicial debe estar tildada');
  check(await notice.getByRole('button').count() === 1, 'Aceptar debe ser el único botón');
  check(await notice.evaluate(el => el.clientHeight < innerHeight && el.clientWidth <= innerWidth), 'Aviso fuera del área visible');
  const palette = await notice.evaluate(el => ({ text: getComputedStyle(el).color, background: getComputedStyle(el).backgroundColor }));
  const light = await page.evaluate(() => matchMedia('(prefers-color-scheme: light)').matches);
  check(palette.background === (light ? 'rgb(245, 246, 250)' : 'rgb(32, 43, 61)') &&
    palette.text === (light ? 'rgb(34, 41, 54)' : 'rgb(232, 237, 246)'), 'Paleta incorrecta en el aviso');
  check((await state()).choice === null, 'Mostrar el aviso no debe grabar consentimiento');
  await page.keyboard.press('Escape');
  await notice.waitFor({ state: 'hidden' });
  await exercise();
  check((await state()).events.length === 0, 'Cerrar el aviso no debe habilitar la medición');

  await page.goto(url);
  await entry.click();
  await consent.uncheck();
  await accept.click();
  await notice.waitFor({ state: 'hidden' });
  await exercise();
  const rejected = await state();
  check(rejected.choice === false && rejected.events.length === 0, 'Aceptar destildado debe guardar el rechazo');

  await page.evaluate(() => chrome.storage.local.remove('ChuchoTrizUsageConsentV1'));
  await page.goto(url);
  await entry.click();
  await accept.click();
  await notice.waitFor({ state: 'hidden' });
  check((await state()).events.length === 0, 'No se debe medir la vista abierta antes de aceptar');
  await exercise();
  const accepted = await state();
  check(accepted.choice === true && accepted.events.includes('simulator_open'), 'Aceptar tildado debe habilitar eventos nuevos');

  await tool('General').click();
  const preference = panel.getByRole('switch', { name: 'Compartir estadísticas de uso' });
  check(await preference.isChecked(), 'General debe mostrar la aceptación guardada');
  await preference.uncheck();
  await exercise();
  const revoked = await state();
  check(revoked.choice === false && revoked.events.length === accepted.events.length, 'Revocar debe detener la medición');

  await tool('General').click();
  await preference.click();
  await notice.waitFor();
  check(await consent.isChecked() && (await state()).choice === false, 'Reactivar requiere confirmar el aviso');
  await accept.click();
  await notice.waitFor({ state: 'hidden' });
  await exercise();
  check((await state()).events.length > revoked.events.length, 'Confirmar la reactivación permite medir de nuevo');
  return { checks, theme: light ? 'light' : 'dark' };
}
