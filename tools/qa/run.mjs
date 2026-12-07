import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, openSync, closeSync, unlinkSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { unzipSync } from 'fflate';
import { filesIn } from '../../scripts/check-free.mjs';
import { StdioClient } from './mcp-stdio.mjs';
import { testPlan } from './test-plan.mjs';
import { browserCode, openBrowserResults } from './browser-suite.mjs';
import { newReport, runSuites, saveReport } from './run-report.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { values } = parseArgs({ options: {
  smoke: { type: 'boolean' }, group: { type: 'string' }, resume: { type: 'string' }, build: { type: 'boolean' },
} });
const mode = values.smoke ? 'smoke' : 'regression';
const suites = testPlan(mode, values.group);
const launcher = process.env.CHUCHOTRIZ_BROWSER_LAUNCHER ?? join(process.env.LOCALAPPDATA ?? '', 'AgentBrowsers/ChuchoTriz/Start-Browser.ps1');
const reports = join(root, 'test-results');
mkdirSync(reports, { recursive: true });
const output = mkdtempSync(join(reports, `qa-${new Date().toISOString().replace(/[:.]/g, '-')}-`));
const fixtureDist = join(output, 'dist');
const metadata = { mode, startedAt: new Date().toISOString(), commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  dirty: !!execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim(),
  version: JSON.parse(readFileSync(join(root, 'manifest.json'))).version, selectedGroup: values.group,
  expectedSuites: testPlan(mode).map(suite => suite.id),
  manual: 'See docs/manual-regression.md: installed Matriz, live freshness and human visual review.' };
let report = newReport(metadata, suites);
const lock = join(tmpdir(), 'chuchotriz-free-qa.lock');
let lockFd, client, receiver;
const servers = new Map();
const checkpoint = () => saveReport(output, report);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function snapshotPackage() {
  const zip = readFileSync(join(root, 'releases', `chuchotriz-free-${metadata.version}.zip`));
  const packed = unzipSync(zip);
  const dist = join(root, 'dist');
  const files = filesIn(dist);
  if (files.length !== Object.keys(packed).length ||
      files.some(file => !Object.hasOwn(packed, file) || !readFileSync(join(dist, file)).equals(packed[file]))) {
    throw Error('The fixture dist does not match the ZIP. Restore the tested build before resuming.');
  }
  for (const file of files) {
    const path = join(fixtureDist, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, packed[file]);
  }
  return sha256(zip);
}

function planHash() {
  const files = [...new Set([...suites.map(suite => suite.file), 'preview-free.mjs', 'ratios-fixture.mjs', 'qa/themes.mjs',
    'qa/run.mjs', 'qa/test-plan.mjs', 'qa/mcp-stdio.mjs', 'qa/browser-suite.mjs', 'qa/run-report.mjs', '../scripts/check-free.mjs'])].sort();
  return sha256(JSON.stringify([mode, values.group, suites, files.map(file => [file, sha256(readFileSync(join(root, 'tools', file)))])]));
}

function fixtureUrl(kind, theme) {
  const key = `${theme}/${kind}`;
  if (servers.has(key)) return servers.get(key).ready;
  const runner = kind === 'ratios' ? 'ratios-fixture.mjs' : 'preview-free.mjs';
  const child = spawn(process.execPath, [join(root, 'tools', runner)], { cwd: root, env: {
    ...process.env, CHUCHOTRIZ_PREVIEW_PORT: '0', CHUCHOTRIZ_PREVIEW_THEME: theme,
    CHUCHOTRIZ_QA_DIST: fixtureDist,
  }, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error(`Fixture startup timed out: ${key}`)), 10000);
    let stdout = '', stderr = '';
    child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-2000); });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.once('exit', code => { clearTimeout(timer); reject(Error(`Fixture ${key} exited (${code}): ${stderr}`)); });
    child.stdout.on('data', chunk => {
      stdout += chunk;
      const match = stdout.match(/(?:Local preview|Ratios fixture): (http:\/\/127\.0\.0\.1:\d+)/);
      if (match) {
        clearTimeout(timer);
        resolve(match[1] + (kind === 'ratios' ? '/fixture' : '/fixture?scenario=regression'));
      }
    });
  });
  servers.set(key, { child, ready });
  return ready;
}

try {
  try { lockFd = openSync(lock, 'wx'); writeFileSync(lockFd, String(process.pid)); }
  catch { throw Error(`Another QA run holds ${lock}. If interrupted, verify that its recorded PID is gone before removing the lock.`); }

  if (values.build && values.resume === undefined) {
    if (!process.env.npm_execpath) throw Error('Run the packaged browser QA command through npm.');
    execFileSync(process.execPath, [process.env.npm_execpath, 'run', 'package:free'], { cwd: root, stdio: 'inherit' });
  }

  const resume = values.resume === undefined ? undefined : resolve(values.resume);
  report = newReport({ ...metadata, zipSHA256: snapshotPackage(), planSHA256: planHash() }, suites, resume);
  checkpoint();
  if (report.pendingSuites.length) {
    if (process.platform !== 'win32' || !existsSync(launcher)) {
      throw Error('Shared ChuchoTriz launcher unavailable. Set CHUCHOTRIZ_BROWSER_LAUNCHER to Start-Browser.ps1 on Windows. No isolated browser fallback.');
    }
    client = new StdioClient('pwsh', ['-NoLogo', '-NoProfile', '-File', launcher, '-Mcp']);
    await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'chuchotriz-free-qa', version: '1.0.0' } });
    client.notify('notifications/initialized');
    const tools = await client.request('tools/list', {});
    if (!tools.tools.some(tool => tool.name === 'browser_run_code_unsafe')) throw Error('The shared MCP server does not expose browser_run_code_unsafe.');
    receiver = await openBrowserResults();

    await runSuites(report, suites, async suite => {
      const { id, group, theme, fixture, file, mcpTimeoutMs = 180000 } = suite;
      console.log(`QA ${id}...`);
      const url = await fixtureUrl(fixture, theme);
      const validator = readFileSync(join(root, 'tools', file), 'utf8').trim().replace(/;$/, '');
      const screenshot = join(output, `${theme}-${group}.png`);
      return receiver.run(client, endpoint => browserCode(suite, { url, validator, screenshot, receiver: endpoint }), mcpTimeoutMs);
    }, () => {
      checkpoint();
      console.log(`  ${report.passed} PASS / ${report.failed} FAIL / ${report.blocked} BLOCKED (accumulated)`);
    });
  }
} catch (error) {
  report.cases.push({ id: 'infrastructure', status: 'BLOCKED', detail: error.message });
} finally {
  await receiver?.close();
  await client?.close();
  for (const { child } of servers.values()) child.kill();
  if (lockFd !== undefined) { closeSync(lockFd); unlinkSync(lock); }
  checkpoint();
}
console.log(`Report: ${join(output, 'report.md')}`);
if (report.pendingSuites.length && report.zipSHA256) {
  console.log(`Resume: npm.cmd run test:${mode} -- ${values.group ? '--group=' + values.group + ' ' : ''}--resume="${join(output, 'report.json')}"`);
}
process.exitCode = report.failed || report.blocked || report.pendingSuites.length ? 1 : 0;
