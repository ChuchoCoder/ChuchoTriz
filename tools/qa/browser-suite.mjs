import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { toolJSON } from './mcp-stdio.mjs';
import { fixtureTheme } from './themes.mjs';

const maxOutcomeBytes = 1024 * 1024;
const outcomeGraceMs = 1000;
const isOutcome = value => (value?.status === 'COMPLETED' && value.result !== undefined ||
  ['FAIL', 'BLOCKED'].includes(value?.status) && typeof value.detail === 'string') &&
  (value.cleanupError === undefined || typeof value.cleanupError === 'string');

export function browserFailure(detail, checking, interrupted) {
  const disconnected = /Target page, context or browser has been closed|browser.*disconnected|Page crashed|Session closed/i.test(detail);
  return { status: checking && !interrupted && !disconnected ? 'FAIL' : 'BLOCKED', detail };
}

export async function openBrowserResults() {
  const pending = new Map();
  const server = createServer({ requestTimeout: 10000, connectionsCheckingInterval: 1000 }, async (request, response) => {
    const accept = pending.get(request.url);
    if (request.method !== 'POST' || !accept) { response.writeHead(404).end(); return; }
    if (request.headers['content-type']?.split(';')[0] !== 'application/json') { response.writeHead(415).end(); return; }
    try {
      const chunks = [];
      let size = 0;
      for await (const chunk of request) {
        size += chunk.length;
        if (size > maxOutcomeBytes) { response.writeHead(413).end(); return; }
        chunks.push(chunk);
      }
      const outcome = JSON.parse(Buffer.concat(chunks));
      if (!isOutcome(outcome) || pending.get(request.url) !== accept) { response.writeHead(400).end(); return; }
      pending.delete(request.url);
      response.writeHead(204).end();
      accept(outcome);
    } catch { if (!response.destroyed) response.writeHead(400).end(); }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => { server.removeListener('error', reject); resolve(); });
  });

  return {
    async run(client, buildCode, timeout) {
      const path = '/' + randomUUID();
      const receiver = `http://127.0.0.1:${server.address().port}${path}`;
      const result = new Promise(resolve => pending.set(path, resolve));
      const controller = new AbortController();
      try {
        const rpc = client.request('tools/call', { name: 'browser_run_code_unsafe', arguments: { code: buildCode(receiver) } },
          timeout, controller.signal).then(raw => {
          const outcome = toolJSON(raw);
          if (!isOutcome(outcome)) throw Error('Invalid browser outcome.');
          return outcome;
        });
        return await Promise.race([result, rpc]);
      } catch (error) {
        // The closed tab may already have sent its outcome over loopback.
        let timer;
        try {
          const late = await Promise.race([result, new Promise(resolve => { timer = setTimeout(resolve, outcomeGraceMs); })]);
          if (late) return late;
          throw error;
        } finally { clearTimeout(timer); }
      } finally {
        pending.delete(path);
        controller.abort();
      }
    },
    close() {
      return new Promise(resolve => {
        server.close(resolve);
        server.closeAllConnections();
      });
    },
  };
}

function tabMarker(token) {
  return 'about:blank#chuchotriz-qa-' + token;
}

async function browserTool(client, code) {
  return toolJSON(await client.request('tools/call', {
    name: 'browser_run_code_unsafe', arguments: { code },
  }));
}

export async function prepareBrowserTab(client, token) {
  const result = await browserTool(client, `async currentPage => {
    const session = await currentPage.context().newCDPSession(currentPage);
    try {
      return await session.send('Target.createTarget', { url: ${JSON.stringify(tabMarker(token))} });
    } finally { await session.detach().catch(() => {}); }
  }`);
  if (typeof result?.targetId !== 'string' || !/^[a-f\d]{32}$/i.test(result.targetId)) throw Error('Missing QA tab identity.');
  return result.targetId;
}

export async function recoverBrowserTab(client, { token, targetId, origin }) {
  const result = await browserTool(client, `async currentPage => {
    const browser = currentPage.context().browser();
    const session = await browser.newBrowserCDPSession();
    const marker = ${JSON.stringify(tabMarker(token))};
    const targetId = ${JSON.stringify(targetId ?? null)};
    const origin = ${JSON.stringify(origin)};
    try {
      const { targetInfos } = await session.send('Target.getTargets');
      const target = targetInfos.find(info => info.type === 'page' &&
        (info.url === marker || (info.targetId === targetId && info.url.startsWith(origin + '/'))));
      if (!target) {
        if (targetInfos.some(info => info.targetId === targetId)) throw Error('The QA tab left its fixture. Close it manually before resuming.');
        return { closed: false };
      }
      const { success } = await session.send('Target.closeTarget', { targetId: target.targetId });
      if (!success) throw Error('Could not close the interrupted QA tab.');
      return { closed: true };
    } finally { await session.detach().catch(() => {}); }
  }`);
  if (typeof result?.closed !== 'boolean') throw Error('Could not confirm cleanup of the interrupted QA tab.');
  return result.closed;
}

export function browserCode({ theme, groupArgument, focusEmulation = true }, { url, token, peerToken, validator, screenshot, receiver }) {
  return `async currentPage => {
    const errors = [], blocked = [], origin = ${JSON.stringify(new URL(url).origin)};
    const classify = ${browserFailure.toString()};
    let page, peer, session, checking = false, crashed = false, outcome;
    const peerMarker = ${JSON.stringify(peerToken ? tabMarker(peerToken) : null)};
    try {
      const context = currentPage.context(), marker = ${JSON.stringify(tabMarker(token))};
      const findTab = async expected => context.pages().find(tab => tab.url() === expected) ??
        context.waitForEvent('page', { predicate: tab => tab.url() === expected, timeout: 6000 });
      page = await findTab(marker);
      if (peerMarker) peer = await findTab(peerMarker);
      page.on('crash', () => { crashed = true; });
      session = await page.context().newCDPSession(page);
      page.on('pageerror', error => errors.push(error.message));
      await page.route('**/*', route => {
        const target = new URL(route.request().url()).origin;
        if (target === origin) return route.continue();
        blocked.push(target); return route.abort();
      });
      await session.send('Network.enable');
      await session.send('Network.setBlockedURLs', { urls: ['ws://*', 'wss://*'] });
      session.on('Network.webSocketCreated', event => blocked.push(new URL(event.url).origin));
      // Install before navigation. routeWebSocket can stall while attaching to the blank CDP tab.
      await page.addInitScript(ownedOrigin => {
        if (location.origin !== ownedOrigin) return;
        const attemptsKey = 'ct-qa-websocket-attempts';
        const attempts = JSON.parse(sessionStorage.getItem(attemptsKey) ?? '[]');
        Object.defineProperty(window, '__ctQaWebSocketAttempts', { value: attempts });
        window.WebSocket = new Proxy(window.WebSocket, { construct(_target, [url]) {
          attempts.push(new URL(url, location.href).origin);
          sessionStorage.setItem(attemptsKey, JSON.stringify(attempts));
          throw Error('WebSocket blocked in the QA fixture.');
        } });
        if (sessionStorage.getItem('ct-qa-started')) return;
        localStorage.clear(); sessionStorage.setItem('ct-qa-started', '1');
      }, origin);
      if (${focusEmulation}) await session.send('Emulation.setFocusEmulationEnabled', { enabled: true });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.emulateMedia({ colorScheme: ${JSON.stringify(theme)} });
      page.setDefaultTimeout(6000);
      await page.goto(${JSON.stringify(url)}, { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.bringToFront();
      const actual = await page.evaluate(() => ({
        fixture: document.documentElement.dataset.theme,
        scheme: getComputedStyle(document.documentElement).colorScheme,
        media: matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark',
      }));
      if (actual.fixture !== ${JSON.stringify(fixtureTheme(theme).attribute)} ||
          actual.scheme !== ${JSON.stringify(theme)} || actual.media !== ${JSON.stringify(theme)}) {
        throw Error('Unexpected fixture theme: ' + JSON.stringify(actual));
      }
      checking = true;
      const result = await (${validator})(page, ${JSON.stringify(groupArgument) ?? 'undefined'}, peer);
      blocked.push(...await page.evaluate(() => window.__ctQaWebSocketAttempts ?? []));
      if (errors.length) throw Error('Uncaught page errors: ' + errors.join('; '));
      if (blocked.length) throw Error('Unexpected external requests were blocked: ' + blocked.join(', '));
      outcome = { status: 'COMPLETED', result };
    } catch (error) {
      const detail = error?.message ?? String(error);
      outcome = classify(detail, checking, crashed || !page || page.isClosed());
      if (page && !crashed && !page.isClosed() && new URL(page.url()).origin === origin) {
        await page.screenshot({ path: ${JSON.stringify(screenshot)}, timeout: 5000 }).catch(() => {});
      }
    } finally {
      if (session) await session.detach().catch(() => {});
      if (!page || (peerMarker && !peer)) outcome.cleanupError = 'Could not identify every prepared QA tab.';
      for (const tab of [peer, page]) {
        if (!tab || tab.isClosed()) continue;
        try { await tab.close(); } catch (error) {
          if (!tab.isClosed()) outcome.cleanupError ??= 'Could not close a QA tab: ' + error.message;
        }
      }
    }
    await currentPage.request.post(${JSON.stringify(receiver)}, { data: outcome, timeout: 5000 }).catch(() => {});
    return outcome;
  }`;
}
