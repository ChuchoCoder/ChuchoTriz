// Exercise the packaged content script while the simulated Matriz shell mounts and unmounts.
async page => {
  const fixture = new URL(page.url());
  if (fixture.hostname !== '127.0.0.1' || fixture.pathname !== '/fixture' || fixture.search !== '?scenario=regression') {
    throw Error('Select the local regression fixture.');
  }
  const checks = [];
  const assert = (ok, detail) => { if (!ok) throw Error(detail); checks.push(detail); };
  const panel = page.locator('#ct-free-settings-panel');
  const password = page.locator('#loginScreen_input_password');
  const launchers = page.locator('.ct-free-settings-slot');
  const loginMarkup = `<script>
    const markers = [...document.querySelectorAll('.HeaderDMA, .DirectAccessBar, #ToolPanel, #MiniOrderForm')];
    const login = document.createElement('div');
    login.className = 'loginScreen';
    login.style.cssText = 'position:absolute;top:36%;left:36%';
    login.innerHTML = '<label for="loginScreen_input_password">Contraseña</label>' +
      '<input type="password" id="loginScreen_input_password"><button>Iniciar sesión</button>';
    window.showFixtureLogin = (keepShell = false) => {
      if (!keepShell) markers.forEach(node => node.remove());
      document.body.append(login);
    };
    window.mountFixtureWorkspace = () => {
      markers.forEach(node => { if (!node.isConnected) document.body.append(node); });
    };
    login.querySelector('button').onclick = () => login.remove();
    window.showFixtureLogin();
  </script>`;
  const serveLogin = async route => {
    const source = new URL(route.request().url());
    source.pathname = '/fixture';
    const response = await route.fetch({ url: source.href });
    const body = (await response.text()).replace('<script type="module"', `${loginMarkup}<script type="module"`);
    await route.fulfill({ response, body });
  };
  const chartPath = '/security/login-fixture';
  const isFixture = url => url.origin === fixture.origin && (url.pathname === '/fixture' || url.pathname === chartPath);
  const nextPaint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const waitForExtension = async () => {
    await page.locator('#root-chuchotriz-settings').waitFor({ state: 'attached' });
    await nextPaint();
  };
  const verifyLogin = async detail => {
    await password.waitFor();
    assert(!(await panel.isVisible()) && await password.evaluate(input => {
      const { x, y, width, height } = input.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2) === input;
    }), detail);
    await password.click();
    assert(await password.evaluate(input => input === document.activeElement), 'The password field can receive focus');
  };
  await page.route(isFixture, serveLogin);
  try {
    fixture.searchParams.set('chuchotriz', 'general');
    await page.goto(fixture.href);
    await waitForExtension();
    await verifyLogin('A direct tool URL leaves the Matriz login uncovered');
    assert(page.url() === fixture.href, 'The requested tool stays in the URL while signed out');
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
    await nextPaint();
    assert(!(await panel.isVisible()), 'The panel stays closed during Matriz startup after login');
    await page.evaluate(() => window.mountFixtureWorkspace());
    await panel.getByRole('checkbox', { name: 'Habilitar cantidades rápidas' }).waitFor();
    assert(await panel.isVisible() && await launchers.count() === 1, 'The same URL opens General as soon as Matriz mounts');
    await page.evaluate(() => window.showFixtureLogin(true));
    await panel.waitFor({ state: 'hidden' });
    assert(await launchers.count() === 0, 'The sidebar shortcuts are removed when login returns');
    await verifyLogin('The panel closes when login returns even if the shell remains mounted');

    fixture.searchParams.delete('chuchotriz');
    fixture.hash = 'chuchotriz';
    await page.goto(fixture.href);
    await waitForExtension();
    await verifyLogin('Legacy #chuchotriz links also leave login uncovered');
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
    await page.evaluate(() => window.mountFixtureWorkspace());
    await panel.getByRole('button', { name: 'Volver a Matriz' }).waitFor();
    assert(await panel.isVisible(), 'The legacy link opens the ChuchoTriz menu after login');

    const chart = new URL(`${chartPath}?chuchotriz=general`, fixture);
    const canonical = new URL(`${chartPath}?interval=5`, fixture);
    const restore = new URL(canonical);
    restore.searchParams.set('chuchotriz', 'general');
    await page.goto(chart.href);
    await waitForExtension();
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
    await page.evaluate(href => history.replaceState({ native: 'chart' }, '', href), canonical.href);
    await nextPaint();
    assert(page.url() === canonical.href && !(await panel.isVisible()), 'Matriz can normalize the chart URL while the workspace loads');
    await page.evaluate(() => window.mountFixtureWorkspace());
    await page.waitForURL(restore.href, { timeout: 5000 }).catch(() => {});
    assert(page.url() === restore.href && await panel.isVisible(), 'The tool opens after Matriz rewrites the URL of the same chart');
    assert(await page.evaluate(() => history.state?.native === 'chart'), 'Restoring the tool preserves native chart history state');

    const otherScreen = new URL('/fixture?scenario=regression&vista=ordenes', fixture);
    for (const copied of [false, true]) {
      const destination = new URL(otherScreen);
      if (copied) destination.searchParams.set('chuchotriz', 'general');
      await page.goto(chart.href);
      await waitForExtension();
      await page.getByRole('button', { name: 'Iniciar sesión' }).click();
      await page.evaluate(href => history.replaceState({ native: 'orders' }, '', href), destination.href);
      await nextPaint();
      if (copied) assert(page.url() === destination.href, 'ChuchoTriz leaves the copied query untouched while Matriz loads');
      await page.evaluate(() => window.mountFixtureWorkspace());
      await launchers.waitFor();
      await page.waitForURL(otherScreen.href, { timeout: 5000 }).catch(() => {});
      await nextPaint();
      assert(page.url() === otherScreen.href && !(await panel.isVisible()), copied
        ? 'A copied query cannot open a tool on a different Matriz screen'
        : 'Navigating to a different Matriz screen discards the pending tool');
    }
  } finally {
    await page.unroute(isFixture, serveLogin);
  }
  return { checks };
}
