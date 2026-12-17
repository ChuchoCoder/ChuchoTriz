// Two owned tabs on the same local regression fixture.
async (page, _group, peer) => {
  const url = new URL(page.url());
  if (url.protocol !== 'http:' || url.hostname !== '127.0.0.1' || url.pathname !== '/fixture' ||
      url.searchParams.get('scenario') !== 'regression') throw Error('Use the local Ratios regression fixture.');

  const accountA = 'DEMO-NO-BROKER', accountB = 'OTHER-DEMO';
  const row = (tab, id) => tab.locator(`.ro-operations-table tbody tr[data-row-id="${id}"]`);
  const button = (tab, name) => tab.getByRole('button', { name, exact: typeof name === 'string' });
  const operations = tab => button(tab, /^3 · Operaciones abiertas/);
  const showRatios = async tab => {
    await tab.getByRole('link', { name: 'Configuración' }).click();
    await button(tab, 'Ratios').click();
    await tab.getByRole('region', { name: 'Operaciones de ratios' }).waitFor();
  };
  const state = (tab, id, text) => row(tab, id).locator('.ro-state').getByText(text, { exact: true }).waitFor({ timeout: 8000 });

  async function setupCatalog(tab) {
    await tab.evaluate(() => {
      const catalog = ['BMA', 'GGAL', 'ALUA', 'TXAR'].map((symbolStr, i) => ({
        id: symbolStr, symbolStr, marketId: 'bm', currency: 'ARS', settlementType: '2', cfiCode: 'ESXXXX',
        refData: { factor: 1, totalAmountFactor: 1, contractMultiplier: 1, roundLot: 1 },
        md: { lst: 100 - i, refp: 100 - i, seq: 1, bid: 99 - i, ask: 101 - i, bsz: 50, asz: 50 },
      }));
      mainStore.securityStore.securities = catalog;
      mainStore.securityStore.getSecurity = async id => catalog.find(item => item.id === id);
    });
  }

  async function holdRead(tab, key) {
    await tab.evaluate(key => {
      const get = chrome.storage.local.get;
      const gate = window.ctRegisterReadGate = {};
      chrome.storage.local.get = async requested => {
        const value = await get(requested);
        if (requested === key && !gate.release) {
          gate.captured = value;
          await new Promise(resolve => { gate.release = resolve; });
        }
        return value;
      };
    }, key);
  }

  async function releaseRead(tab) {
    await tab.evaluate(async () => {
      window.ctRegisterReadGate.release();
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
  }

  await setupCatalog(page);
  const keyA = await page.evaluate(async ([accountA, accountB]) => {
    const salt = 'a'.repeat(64);
    const key = async account => {
      const fingerprint = await crypto.subtle.digest('SHA-256',
        new TextEncoder().encode(JSON.stringify([salt, location.origin, account])));
      return 'RatioOperationsV1:' + [...new Uint8Array(fingerprint)].map(byte => byte.toString(16).padStart(2, '0')).join('');
    };
    const instrument = id => ({ id, symbol: id, market: 'bm', currency: 'ARS', settlement: '2', cfi: 'ESXXXX',
      amountFactor: 1, quantityStep: 1, quantityUnit: 'nominales' });
    const ledger = (id, symbols) => ({
      schema: 1, revision: 'fixture-initial-' + id, watchDefaults: 1, watch: [],
      operations: [{
        id, openedAt: '2025-01-01T10:00:00.000Z', direction: 1, commission: 0, fx: 1, targetRatio: null,
        legs: symbols.map((symbol, i) => ({
          instrument: instrument(symbol), side: i === 0 ? 1 : -1, quantity: 100, entry: 100 - i, factor: 1, step: 1, ddmm: 0, exits: [],
        })),
      }],
    });
    const keyA = await key(accountA), keyB = await key(accountB);
    await chrome.storage.local.set({
      ['OptionsPositionSaltV1:' + location.origin]: salt,
      [keyA]: ledger('demo-a', ['BMA', 'GGAL']),
      [keyB]: ledger('demo-b', ['ALUA', 'TXAR']),
    });
    return keyA;
  }, [accountA, accountB]);

  if (!peer) throw Error('The Ratios register validator requires two prepared QA tabs.');
  const errors = [], external = [];
  let session;
  try {
    peer.on('pageerror', error => errors.push(error.message));
    await peer.route('**/*', route => {
      const origin = new URL(route.request().url()).origin;
      if (origin === url.origin) return route.continue();
      external.push(origin);
      return route.abort();
    });
    session = await peer.context().newCDPSession(peer);
    await session.send('Network.enable');
    await session.send('Network.setBlockedURLs', { urls: ['ws://*', 'wss://*'] });
    session.on('Network.webSocketCreated', event => external.push(new URL(event.url).origin));
    const theme = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme);
    await peer.emulateMedia({ colorScheme: theme });
    await peer.setViewportSize({ width: 1440, height: 1000 });
    await peer.goto(url.href, { waitUntil: 'domcontentloaded' });
    await peer.bringToFront();
    await setupCatalog(peer);
    await showRatios(peer);
    await operations(peer).click();
    await state(peer, 'demo-a', 'Abierta');

    await page.bringToFront();
    await holdRead(page, keyA);
    await showRatios(page);
    await page.waitForFunction(() => typeof window.ctRegisterReadGate.release === 'function');
    await operations(page).click();
    await button(page, 'Todas').click();

    await peer.bringToFront();
    await row(peer, 'demo-a').getByRole('button', { name: 'Detalle' }).click();
    await peer.getByLabel('Precio cierre A', { exact: true }).fill('110');
    await peer.getByLabel('Precio cierre B', { exact: true }).fill('105');
    await button(peer, 'Cerrar todo').click();
    await button(peer, 'Todas').click();
    await state(peer, 'demo-a', 'Cerrada');
    await page.bringToFront();
    await state(page, 'demo-a', 'Cerrada');
    await releaseRead(page);
    if ((await row(page, 'demo-a').locator('.ro-state').innerText()) !== 'Cerrada') {
      throw Error('La lectura inicial anterior reabrió visualmente la operación.');
    }
    await page.evaluate(async key => {
      const older = window.ctRegisterReadGate.captured[key];
      window.dispatchEvent(new StorageEvent('storage', {
        key: 'ct-demo-regression', storageArea: localStorage,
        oldValue: JSON.stringify({ [key]: { ...older, revision: 'fixture-prior' } }),
        newValue: JSON.stringify({ [key]: older }),
      }));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, keyA);
    if ((await row(page, 'demo-a').locator('.ro-state').innerText()) !== 'Cerrada') {
      throw Error('Un aviso anterior reabrió visualmente la operación.');
    }

    await page.reload({ waitUntil: 'domcontentloaded' });
    await setupCatalog(page);
    await holdRead(page, keyA);
    await showRatios(page);
    await page.waitForFunction(() => typeof window.ctRegisterReadGate.release === 'function');
    await page.evaluate(account => { mainStore.profileStore.activeAccount = account; }, accountB);
    await button(page, /^3 · Operaciones abiertas \(1\)$/).click();
    await state(page, 'demo-b', 'Abierta');
    await releaseRead(page);
    if (await row(page, 'demo-a').count() || (await row(page, 'demo-b').locator('.ro-state').innerText()) !== 'Abierta') {
      throw Error('La lectura pendiente de la otra cuenta reemplazó el registro actual.');
    }
    await page.evaluate(account => { mainStore.profileStore.activeAccount = account; }, accountA);
    await page.getByRole('button', { name: /^1 · Monitor/, pressed: true }).waitFor();
    await button(page, /^3 · Operaciones abiertas \(0\)$/).click();
    await button(page, 'Todas').click();
    await state(page, 'demo-a', 'Cerrada');
    if (await row(page, 'demo-b').count()) throw Error('El registro volvió con datos de la otra cuenta.');

    if (errors.length || external.length) throw Error('La segunda pestaña registró errores o solicitudes externas bloqueadas.');
    return { passed: 3, checks: [
      'Dos pestañas: el cierre guardado desde la segunda conserva su estado cuando se entrega la lectura inicial anterior.',
      'Un aviso demorado con una revisión anterior conserva el cierre ya observado.',
      'Cambio de cuenta durante una lectura: se mantiene el registro de destino y al volver se recupera el cierre vigente.',
    ] };
  } finally {
    await session?.detach().catch(() => {});
  }
}
