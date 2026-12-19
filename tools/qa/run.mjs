import { spawn, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, openSync, closeSync, unlinkSync, existsSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { runInThisContext } from 'node:vm';
import { unzipSync } from 'fflate';
import { checkFree } from '../../scripts/check-free.mjs';
import { StdioClient } from './mcp-stdio.mjs';
import { testPlan } from './test-plan.mjs';
import { browserCode, openBrowserResults, prepareBrowserTab, recoverBrowserTab, runHeadlessSuite } from './browser-suite.mjs';
import { newReport, packagePath, runSuites, saveReport } from './run-report.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const { values } = parseArgs({ options: {
  smoke: { type: 'boolean' }, group: { type: 'string' }, resume: { type: 'string' }, build: { type: 'boolean' },
  headless: { type: 'boolean' }, theme: { type: 'string' },
} });
const mode = values.smoke ? 'smoke' : 'regression';
const browserMode = values.headless ? 'headless' : 'shared';
const suites = testPlan(mode, values.group, values.theme);
const launcher = process.env.CHUCHOTRIZ_BROWSER_LAUNCHER ?? join(process.env.LOCALAPPDATA ?? '', 'AgentBrowsers/ChuchoTriz/Start-Browser.ps1');
const reports = join(root, 'test-results');
mkdirSync(reports, { recursive: true });
const output = mkdtempSync(join(reports, `qa-${new Date().toISOString().replace(/[:.]/g, '-')}-`));
const fixtureDist = join(output, 'dist');
const metadata = { mode, browserMode, startedAt: new Date().toISOString(), commit: execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim(),
  dirty: !!execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8' }).trim(),
  version: JSON.parse(readFileSync(join(root, 'manifest.json'))).version, selectedGroup: values.group, selectedTheme: values.theme,
  expectedSuites: testPlan(mode, undefined, values.theme).map(suite => suite.id),
  manual: 'See docs/manual-regression.md: installed Matriz, live freshness and human visual review.' };
let report = newReport(metadata, suites);
const lock = join(tmpdir(), 'chuchotriz-free-qa.lock');
let lockFd, client, receiver, browser;
const servers = new Map();
const checkpoint = () => saveReport(output, report);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function snapshotPackage(zip) {
  const filenames = new Set();
  const packed = unzipSync(zip, { filter({ name }) {
    const normalized = name.toLowerCase();
    if (filenames.has(normalized)) throw Error(`Duplicate packaged file: ${name}`);
    filenames.add(normalized);
    return true;
  } });
  // Validate paths and the manifest before extracting anything from the archive.
  checkFree({ built: true, archive: packed });
  for (const [file, bytes] of Object.entries(packed)) {
    const path = join(fixtureDist, file);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
}

const planFiles = [...new Set([...suites.map(suite => suite.file), 'preview-free.mjs', 'heatmap-fixture.mjs', 'ratios-fixture.mjs', 'qa/themes.mjs',
  'qa/run.mjs', 'qa/test-plan.mjs', 'qa/mcp-stdio.mjs', 'qa/browser-suite.mjs', 'qa/run-report.mjs', '../scripts/check-free.mjs',
  '../scripts/security/vendored-picomatch.mjs', '../free-files.json', '../package-lock.json'])].sort();
const readPlan = () => new Map(planFiles.map(file => [file, readFileSync(join(root, 'tools', file))]));
const planHash = sources => sha256(JSON.stringify([mode, browserMode, values.group, values.theme, suites, [...sources].map(([file, bytes]) => [file, sha256(bytes)])]));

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
  const zip = readFileSync(resume ? packagePath(dirname(resume)) : join(root, 'releases', `chuchotriz-free-${metadata.version}.zip`));
  const sources = readPlan();
  const planSHA256 = planHash(sources);
  const assertPlan = () => {
    if (planHash(readPlan()) !== planSHA256) throw Error('The QA plan changed during execution. Restore it before resuming.');
  };
  const verified = newReport({ ...metadata, zipSHA256: sha256(zip), planSHA256 }, suites, resume);
  snapshotPackage(zip);
  writeFileSync(packagePath(output), zip);
  report = verified;
  checkpoint();
  if (values.headless && report.pendingSuites.length) {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({ headless: true, channel: 'chromium' });
  } else if (!values.headless && (report.pendingSuites.length || report.activeTab)) {
    if (process.platform !== 'win32' || !existsSync(launcher)) {
      throw Error('Shared ChuchoTriz launcher unavailable. Set CHUCHOTRIZ_BROWSER_LAUNCHER to Start-Browser.ps1 on Windows. No isolated browser fallback.');
    }
    client = new StdioClient('pwsh', ['-NoLogo', '-NoProfile', '-File', launcher, '-Mcp']);
    await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'chuchotriz-free-qa', version: '1.0.0' } });
    client.notify('notifications/initialized');
    const tools = await client.request('tools/list', {});
    if (!tools.tools.some(tool => tool.name === 'browser_run_code_unsafe')) throw Error('The shared MCP server does not expose browser_run_code_unsafe.');
    if (report.activeTab) {
      const { peer, origin } = report.activeTab;
      if (peer) {
        const closed = await recoverBrowserTab(client, { ...peer, origin });
        console.log(closed ? 'Closed the interrupted peer QA tab.' : 'The interrupted peer QA tab is already gone.');
      }
      const closed = await recoverBrowserTab(client, report.activeTab);
      console.log(closed ? 'Closed the interrupted QA tab.' : 'The interrupted QA tab is already gone.');
      delete report.activeTab;
      checkpoint();
    }
    receiver = await openBrowserResults();
  }

  await runSuites(report, suites, async suite => {
    const { id, group, theme, fixture, file, mcpTimeoutMs = 180000 } = suite;
    console.log(`QA ${id}...`);
    assertPlan();
    const url = await fixtureUrl(fixture, theme);
    const validator = sources.get(file).toString('utf8').trim().replace(/;$/, '');
    const screenshot = join(output, `${theme}-${group}.png`);
    if (browser) {
      const validate = runInThisContext(`(${validator})`, { filename: file });
      const outcome = await runHeadlessSuite(browser, suite, { url, screenshot }, validate);
      assertPlan();
      return outcome;
    }
    const token = randomUUID();
    report.activeTab = { token, origin: new URL(url).origin };
    const peer = suite.peer ? { token: randomUUID() } : undefined;
    if (peer) report.activeTab.peer = peer;
    checkpoint();
    report.activeTab.targetId = await prepareBrowserTab(client, token);
    checkpoint();
    if (peer) {
      peer.targetId = await prepareBrowserTab(client, peer.token);
      checkpoint();
    }
    const outcome = await receiver.run(client, endpoint => browserCode(suite, { url, token, peerToken: peer?.token,
      validator, screenshot, receiver: endpoint }), mcpTimeoutMs);
    if (!outcome.cleanupError) delete report.activeTab;
    assertPlan();
    return outcome;
  }, () => {
    checkpoint();
    console.log(`  ${report.passed} PASS / ${report.failed} FAIL / ${report.blocked} BLOCKED (accumulated)`);
  });
} catch (error) {
  report.cases.push({ id: 'infrastructure', status: 'BLOCKED', detail: error.message });
} finally {
  await browser?.close().catch(error => report.cases.push({ id: 'infrastructure', status: 'BLOCKED', detail: error.message }));
  await receiver?.close();
  await client?.close();
  for (const { child } of servers.values()) child.kill();
  if (lockFd !== undefined) { closeSync(lockFd); unlinkSync(lock); }
  checkpoint();
}
console.log(`Report: ${join(output, 'report.md')}`);
for (const { theme, group, status, detail } of report.cases) {
  if (status !== 'PASS') console.error(`${status} ${[theme, group].filter(Boolean).join('/')}: ${detail}`);
}
if ((report.pendingSuites.length || report.activeTab) && report.zipSHA256) {
  const flags = [values.headless && '--headless', values.theme && `--theme=${values.theme}`, values.group && `--group=${values.group}`].filter(Boolean);
  console.log(`Resume: npm run test:${mode} -- ${[...flags, `--resume="${join(output, 'report.json')}"`].join(' ')}`);
}
process.exitCode = report.failed || report.blocked || report.pendingSuites.length || report.activeTab ? 1 : 0;
