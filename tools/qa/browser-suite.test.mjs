import assert from 'node:assert/strict';
import { test } from 'node:test';
import { browserFailure, openBrowserResults, runHeadlessSuite } from './browser-suite.mjs';
import { StdioClient } from './mcp-stdio.mjs';
import { newReport, runSuites } from './run-report.mjs';

test('a completed browser outcome survives loss of its MCP reply', async () => {
  const results = await openBrowserResults();
  const client = new StdioClient(process.execPath, ['--input-type=module', '-e', String.raw`
    import {createInterface} from 'node:readline';
    for await (const line of createInterface({input:process.stdin})) {
      const {params} = JSON.parse(line);
      const body = JSON.stringify({status:'COMPLETED',result:{checks:['fixture finished']}});
      const response = await fetch(params.arguments.code, {method:'POST',headers:{'content-type':'application/json'},body});
      process.exit(response.status === 204 ? 42 : 1);
    }
  `]);
  try {
    const outcome = await results.run(client, endpoint => endpoint, 5000);
    assert.deepEqual(outcome, { status: 'COMPLETED', result: { checks: ['fixture finished'] } });
  } finally { await client.close(); await results.close(); }
});

test('an invalid acknowledgment cannot substitute for the MCP result', async () => {
  const results = await openBrowserResults();
  try {
    const client = { async request(_method, { arguments: { code } }) {
      const response = await fetch(code, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"status":"COMPLETED"}' });
      assert.equal(response.status, 400);
      throw Error('MCP disconnected');
    } };
    await assert.rejects(results.run(client, endpoint => endpoint, 5000), /MCP disconnected/);
  } finally { await results.close(); }
});

test('a browser acknowledgment already in flight can arrive after MCP disconnects', async () => {
  const results = await openBrowserResults();
  let delivered;
  try {
    const client = { async request(_method, { arguments: { code } }) {
      delivered = new Promise(resolve => setTimeout(resolve, 30)).then(() => fetch(code, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ status: 'COMPLETED', result: { checks: ['received after the cut'] } }),
      }));
      throw Error('MCP disconnected');
    } };
    const outcome = await results.run(client, endpoint => endpoint, 5000);
    assert.deepEqual(outcome.result.checks, ['received after the cut']);
    assert.equal((await delivered).status, 204);
  } finally { await results.close(); }
});

test('browser and setup interruptions stay pending while assertions fail the suite', () => {
  assert.equal(browserFailure('Page crashed', true, false).status, 'BLOCKED');
  assert.equal(browserFailure('locator wait timed out', true, true).status, 'BLOCKED');
  assert.equal(browserFailure('Unexpected fixture theme', false, false).status, 'BLOCKED');
  assert.equal(browserFailure('locator wait timed out', true, false).status, 'FAIL');
});

test('a Chromium context close failure preserves confirmed assertions and blocks passing suites', async () => {
  const suite = { id: 'dark/opening', theme: 'dark', group: 'opening' };
  const url = 'http://127.0.0.1:41001/fixture';
  const cleanupMessage = 'Could not close the QA browser context: transport closed';
  const context = {
    async route() {},
    async routeWebSocket() {},
    async newCDPSession() { return { async send() {}, on() {}, async detach() {} }; },
    async close() { throw Error('transport closed'); },
    async newPage() {
      let themeChecked = false;
      return {
        on() {}, context: () => context, isClosed: () => false, url: () => url,
        async route() {}, async addInitScript() {}, async setViewportSize() {}, async emulateMedia() {},
        setDefaultTimeout() {}, async goto() {}, async bringToFront() {}, async screenshot() {},
        async evaluate() {
          if (themeChecked) return [];
          themeChecked = true;
          return { fixture: 'dma_night', scheme: 'dark', media: 'dark' };
        },
      };
    },
  };
  const browser = { async newContext() { return context; } };
  const run = async validator => {
    const report = newReport({}, [suite]);
    await runSuites(report, [suite], () => runHeadlessSuite(browser, suite, { url }, validator), () => {});
    return report;
  };

  for (const validator of [
    async () => { throw Error('assertion failed'); },
    async () => ({ cases: [{ id: 'check', status: 'FAIL', detail: 'assertion failed' }] }),
  ]) {
    const report = await run(validator);
    assert.deepEqual(report.completedSuites, [suite.id]);
    assert.deepEqual(report.cases.map(({ status, detail }) => [status, detail]), [
      ['FAIL', 'assertion failed'], ['BLOCKED', `${suite.id}: ${cleanupMessage}`],
    ]);
  }

  const report = await run(async () => ({ checks: ['fixture finished'] }));
  assert.deepEqual(report.completedSuites, []);
  assert.deepEqual(report.cases.map(({ status, detail }) => [status, detail]), [['BLOCKED', cleanupMessage]]);

  context.route = async () => { throw Error('fixture route unavailable'); };
  const setup = await run(async () => assert.fail('the validator should not run'));
  assert.deepEqual(setup.completedSuites, []);
  assert.deepEqual(setup.cases.map(({ status, detail }) => [status, detail]), [
    ['BLOCKED', `fixture route unavailable · ${cleanupMessage}`],
  ]);
});
