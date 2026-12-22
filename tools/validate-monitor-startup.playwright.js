// Direct links using the packaged Monitor on the simulated Matriz dashboard.
async page => {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/fixture$/.test(page.url())) throw Error('Use the offline Ratios fixture.');
  const base = page.url();
  const cases = [];
  const panel = page.locator('#ct-free-settings-panel');
  const ready = panel.locator('.ro-alert-controls input[role="switch"]:enabled');
  const row = panel.locator('.ro-monitor-table').getByText('BMA/GGAL', { exact: true });
  const earlyStrip = 'ct-qa-monitor-early-strip';
  const secondStrip = 'ct-qa-monitor-second-strip';
  const verify = async (id, detail, run) => {
    try { await run(); cases.push({ id, status: 'PASS', detail }); }
    catch (error) { cases.push({ id, status: 'FAIL', detail: `${detail}: ${error.message}` }); }
  };
  async function waitForAddress(href) {
    // Matriz rewrites the address inside the same document.
    await page.waitForFunction(expected => location.href === expected, href, { polling: 100 });
  }
  async function monitorReady(href) {
    await ready.waitFor();
    await row.waitFor();
    await waitForAddress(href);
  }

  await verify('direct-monitor-replace', 'The Monitor stays ready after Matriz strips its query on the same dashboard', async () => {
    const requested = `${base}?chuchotriz=ratios`;
    await page.goto(requested, { waitUntil: 'domcontentloaded' });
    await monitorReady(requested);
    await page.evaluate(href => history.replaceState({ native: 'same dashboard' }, '', href), base);
    await monitorReady(requested);
    if (await page.evaluate(() => history.state?.native) !== 'same dashboard') throw Error('The Matriz history state changed');
    const otherView = `${base}?vista=ordenes`;
    await page.evaluate(href => history.replaceState({ native: 'other view' }, '', href), otherView);
    await waitForAddress(otherView);
    await panel.waitFor({ state: 'hidden' });
  });

  async function coldStart(native, columnsOpen = false) {
    const requested = `${native}&chuchotriz=ratios`;
    await page.addInitScript(({ requested, native, earlyStrip, secondStrip }) => {
      if (location.href !== requested) return;
      let rewrites = 0;
      const recordRewrite = () => {
        if (location.href !== native) return;
        performance.mark(++rewrites === 1 ? earlyStrip : secondStrip);
        if (rewrites === 2) navigation.removeEventListener('currententrychange', recordRewrite);
      };
      navigation.addEventListener('currententrychange', recordRewrite);
      history.replaceState({ native: 'early dashboard' }, '', native);
      const stripOnce = () => {
        if (location.href !== requested) return;
        navigation.removeEventListener('currententrychange', stripOnce);
        history.replaceState(history.state, '', native);
      };
      navigation.addEventListener('currententrychange', stripOnce);
    }, { requested, native, earlyStrip, secondStrip });
    await page.goto(requested, { waitUntil: 'domcontentloaded' });
    await monitorReady(requested);
    const bothRewrites = await page.evaluate(marks => marks.every(mark => performance.getEntriesByName(mark, 'mark').length === 1),
      [earlyStrip, secondStrip]);
    if (!bothRewrites) throw Error('The fixture did not exercise both Matriz URL rewrites');
    if (await page.evaluate(() => history.state?.native) !== 'early dashboard') throw Error('The initial Matriz history state changed');
    const back = panel.getByRole('button', { name: 'Volver a Matriz', exact: true });
    if (columnsOpen) {
      await panel.getByRole('button', { name: 'Columnas de Monitor', exact: true }).press('Enter');
      await panel.locator('.ro-column-popover:popover-open').waitFor();
    }
    await back.focus();
    await page.keyboard.press('Escape');
    await waitForAddress(native);
    await panel.waitFor({ state: 'hidden' });
    if (await page.evaluate(() => history.state?.native) !== 'early dashboard') throw Error('Closing changed the Matriz history state');
    await page.goBack();
    await monitorReady(requested);
    await page.goForward();
    await waitForAddress(native);
    await panel.waitFor({ state: 'hidden' });
  }
  await verify('direct-monitor-cold', 'Escape closes the recovered Monitor and preserves the original Matriz query', () =>
    coldStart(`${base}?vista=%20renta&bandera`));
  await verify('direct-monitor-cold-columns', 'Escape at Volver a Matriz closes the recovered Monitor with a column menu open', () =>
    coldStart(`${base}?vista=%20renta&bandera&filtro=a%2bb&filtro=a+b`, true));
  return { cases };
};
