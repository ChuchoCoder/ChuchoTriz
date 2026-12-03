// Direct links using the packaged Monitor on the simulated Matriz dashboard.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url())) throw Error('Use the offline Ratios fixture.');
  const base = page.url();
  const cases = [];
  const panel = page.locator('#ct-free-settings-panel');
  const ready = panel.locator('.ro-alert-controls input[role="switch"]:enabled');
  const row = panel.locator('.ro-monitor-table').getByText('BMA/GGAL', { exact: true });
  const verify = async (id, detail, run) => {
    try { await run(); cases.push({ id, status: 'PASS', detail }); }
    catch (error) { cases.push({ id, status: 'FAIL', detail: `${detail}: ${error.message}` }); }
  };
  async function monitorReady() {
    await ready.waitFor();
    await row.waitFor();
  }

  await verify('direct-monitor-replace', 'The Monitor stays ready after Matriz strips its query on the same dashboard', async () => {
    const requested = `${base}?chuchotriz=ratios`;
    await page.goto(requested);
    await monitorReady();
    await page.evaluate(href => history.replaceState({ native: 'same dashboard' }, '', href), base);
    await page.waitForURL(requested, { timeout: 2500 });
    await monitorReady();
    if (await page.evaluate(() => history.state?.native) !== 'same dashboard') throw Error('The Matriz history state changed');
    const otherView = `${base}?vista=ordenes`;
    await page.evaluate(href => history.replaceState({ native: 'other view' }, '', href), otherView);
    await page.waitForURL(otherView);
    await panel.waitFor({ state: 'hidden' });
  });

  await verify('direct-monitor-cold', 'The Monitor opens when Matriz strips the query before ChuchoTriz starts', async () => {
    const native = `${base}?vista=%20renta&bandera`;
    const requested = `${native}&chuchotriz=ratios`;
    await page.addInitScript(({ requested, native }) => {
      if (location.href !== requested) return;
      history.replaceState({ native: 'early dashboard' }, '', native);
      const stripOnce = () => {
        if (location.href !== requested) return;
        navigation.removeEventListener('currententrychange', stripOnce);
        history.replaceState(history.state, '', native);
      };
      navigation.addEventListener('currententrychange', stripOnce);
    }, { requested, native });
    await page.goto(requested);
    await page.waitForURL(requested, { timeout: 2500 });
    await monitorReady();
    if (await page.evaluate(() => history.state?.native) !== 'early dashboard') throw Error('The initial Matriz history state changed');
    await panel.getByRole('button', { name: 'Volver a Matriz', exact: true }).press('Escape');
    await page.waitForURL(native);
    await panel.waitFor({ state: 'hidden' });
  });
  return { cases };
};
