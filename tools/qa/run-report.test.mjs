import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { StdioClient } from './mcp-stdio.mjs';
import { newReport, runSuites, saveReport } from './run-report.mjs';
import { testPlan } from './test-plan.mjs';

const suites = testPlan('regression', 'opening');
const metadata = { mode: 'regression', version: '0.0.46', selectedGroup: 'opening', zipSHA256: 'zip', planSHA256: 'plan' };
const reader = String.raw`
import {createInterface} from 'node:readline';
let requests = 0;
for await (const line of createInterface({input: process.stdin})) {
  const {id, params} = JSON.parse(line);
  if (process.argv[1] === 'cut' && ++requests === 2) process.exit(42);
  const result = {status:'COMPLETED', result:{checks:[params.id]}};
  process.stdout.write(JSON.stringify({jsonrpc:'2.0',id,result})+'\n');
}`;

test('a stdio cut preserves the dark checkpoint and resume executes only pending light with the same ZIP', async t => {
  const output = mkdtempSync(join(tmpdir(), 'chuchotriz-qa-test-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const original = newReport(metadata, suites);
  const client = new StdioClient(process.execPath, ['--input-type=module', '-e', reader, 'cut']);
  try {
    await runSuites(original, suites, suite => client.request('tools/call', { id: suite.id }), () => saveReport(output, original));
  } finally { await client.close(); }
  assert.equal(original.passed, 1);
  assert.equal(original.failed, 0);
  assert.equal(original.blocked, 1);
  assert.deepEqual(original.completedSuites, ['dark/opening']);
  assert.deepEqual(original.pendingSuites, ['light/opening']);
  assert.match(original.cases[1].detail, /MCP closed/);

  const path = join(output, 'report.json');
  assert.throws(() => newReport({ ...metadata, zipSHA256: 'different' }, suites, path), /same ZIP/);
  assert.throws(() => newReport({ ...metadata, planSHA256: 'different' }, suites, path), /same suite plan/);
  const resumed = newReport(metadata, suites, path);
  const seen = [];
  const nextClient = new StdioClient(process.execPath, ['--input-type=module', '-e', reader, 'resume']);
  try {
    await runSuites(resumed, suites, suite => {
      seen.push(suite.id);
      return nextClient.request('tools/call', { id: suite.id });
    }, () => {});
  } finally { await nextClient.close(); }
  assert.deepEqual(seen, ['light/opening']);
  assert.deepEqual(resumed.carriedSuites, ['dark/opening']);
  assert.deepEqual(resumed.completedSuites, suites.map(suite => suite.id));
  assert.deepEqual(resumed.cases.map(entry => entry.status), ['PASS', 'PASS']);
  assert.deepEqual(JSON.parse(readFileSync(path)).pendingSuites, ['light/opening']);
});

test('assertion failures stay confirmed while invalid outcomes stay pending', async t => {
  const output = mkdtempSync(join(tmpdir(), 'chuchotriz-qa-test-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const report = newReport(metadata, suites);
  await runSuites(report, suites, async ({ theme }) => theme === 'dark'
    ? { status: 'FAIL', detail: 'assertion failed' } : { status: 'COMPLETED', result: { checks: [] } }, () => saveReport(output, report));
  assert.equal(report.failed, 1);
  assert.equal(report.blocked, 1);
  assert.deepEqual(report.pendingSuites, ['light/opening']);
  const resumed = newReport(metadata, suites, join(output, 'report.json'));
  assert.equal(resumed.cases[0].status, 'FAIL');
  assert.deepEqual(resumed.completedSuites, ['dark/opening']);

  writeFileSync(join(output, 'report.json'), JSON.stringify({ ...report, cases: [] }));
  assert.throws(() => newReport(metadata, suites, join(output, 'report.json')), /Incomplete case results/);
});

test('a failed assertion survives a tab cleanup failure and leaves the next suite pending', async t => {
  const output = mkdtempSync(join(tmpdir(), 'chuchotriz-qa-test-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const activeTab = { token: randomUUID(), origin: 'http://127.0.0.1:41001',
    peer: { token: randomUUID(), targetId: 'a'.repeat(32) } };
  const report = { ...newReport(metadata, suites), activeTab };
  const seen = [];
  await runSuites(report, suites, async suite => {
    seen.push(suite.id);
    return { status: 'FAIL', detail: 'assertion failed', cleanupError: 'tab did not close' };
  }, () => saveReport(output, report));
  assert.deepEqual(seen, ['dark/opening']);
  assert.deepEqual(report.pendingSuites, ['light/opening']);
  assert.deepEqual(report.cases.map(({ status, detail }) => [status, detail]), [
    ['FAIL', 'assertion failed'], ['BLOCKED', 'dark/opening: tab did not close'],
  ]);
  const resumed = newReport(metadata, suites, join(output, 'report.json'));
  assert.equal(resumed.cases[0].status, 'FAIL');
  assert.deepEqual(resumed.activeTab, activeTab);

  const path = join(output, 'report.json');
  writeFileSync(path, JSON.stringify({ ...report, activeTab: { ...activeTab, peer: { token: activeTab.token } } }));
  assert.throws(() => newReport(metadata, suites, path), /Invalid QA tab identity/);
});

test('a checkpoint cannot carry a truncated passing baseline', async t => {
  const output = mkdtempSync(join(tmpdir(), 'chuchotriz-qa-test-'));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const baseline = testPlan('regression', 'baseline');
  const report = newReport(metadata, baseline);
  report.completedSuites.push('dark/baseline');
  report.cases.push({ id: 'baseline-1', group: 'baseline', theme: 'dark', status: 'PASS', detail: 'first check' });
  saveReport(output, report);
  assert.throws(() => newReport(metadata, baseline, join(output, 'report.json')), /Incomplete case results/);
});
