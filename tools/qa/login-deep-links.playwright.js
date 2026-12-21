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
    const response = await route.fetch();
    const body = (await response.text()).replace('<script type="module"', `${loginMarkup}<script type="module"`);
    await route.fulfill({ response, body });
  };
  const isFixture = url => url.origin === fixture.origin && url.pathname === fixture.pathname;
  const nextPaint = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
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
    await page.locator('#root-chuchotriz-settings').waitFor({ state: 'attached' });
    await nextPaint();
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
    await page.locator('#root-chuchotriz-settings').waitFor({ state: 'attached' });
    await nextPaint();
    await verifyLogin('Legacy #chuchotriz links also leave login uncovered');
    await page.getByRole('button', { name: 'Iniciar sesión' }).click();
    await page.evaluate(() => window.mountFixtureWorkspace());
    await panel.getByRole('button', { name: 'Volver a Matriz' }).waitFor();
    assert(await panel.isVisible(), 'The legacy link opens the ChuchoTriz menu after login');
  } finally {
    await page.unroute(isFixture, serveLogin);
  }
  return { checks };
}
