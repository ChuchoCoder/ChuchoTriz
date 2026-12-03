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

  await verify('direct-monitor-cold', 'The Monitor opens when Matriz strips the query before ChuchoTriz starts', async () => {
    const native = `${base}?vista=%20renta&bandera`;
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
    await panel.getByRole('button', { name: 'Volver a Matriz', exact: true }).press('Escape');
    await waitForAddress(native);
    await panel.waitFor({ state: 'hidden' });
  });
  return { cases };
};
