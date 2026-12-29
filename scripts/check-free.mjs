import { execFileSync } from 'node:child_process';
import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { resolve, relative, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertVendoredPicomatch } from './security/vendored-picomatch.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const hosts = ['https://*.xoms.com.ar/*', 'https://matriz.maxcapital.matrizoms.com.ar/*', 'https://remarkets.matriz.com.ar/*'];
const matrizResources = ['options-market-reader.js', 'options-position-reader.js', 'options-executions-reader.js', 'ratios-reader.js', 'ratio-operations-reader.js', 'ratio-chart-reader.js', 'ticket-position.js', 'mini-order-draft.js', 'heatmap-reader.js', 'ppc-chart-reader.js'];
const sourceWorker = 'src/bcraA3500Worker.ts';
const builtWorkerLoader = 'service-worker-loader.js';
const workerLoaderImport = /^import ['"]\.\/(assets\/bcraA3500Worker\.ts-[\w-]+\.js)['"];?\s*$/;
const builtToolScripts = /^assets\/(?:src-main\.tsx|InstrumentPresetsRepository|InstrumentPresetsOptions|ChuchoTrizTools|rolldown-runtime|OptionsOperations|IntradayPnl|PpcChart|intradayTradePnl|OptionsSimulator|OptionsBases|dailyRatioHistory|OptionQuoteValue|RatioOperations|RatioHistory|Capitalizables|CerCurve|InflationCurve|cerBonds|preferences|matrizHost|Heatmap|calendar|officialDollar|bcraA3500|toolStyles|positionStorage|SyncSnapshotControls|chromeSyncSnapshot|preferencesSync|preferencesStorage|presetPriority|monitorSync|storageSelection|extensionConfig|format|tradingMarket|tradingStorage)-[\w-]+\.js$/;
const builtSharedToolsStyles = /^assets\/ChuchoTrizTools-[\w-]+\.css$/;
const builtEntryAssets = /^assets\/(?:main\.tsx-loader|src-main(?:\.tsx)?|InstrumentPresetsRepository|InstrumentPresetsOptions|ChuchoTrizTools|index(?:\.html)?|manifest)-[\w-]+\.(?:js|css|json)$/;
const same = (actual, expected) => JSON.stringify(actual) === JSON.stringify(expected);
const assert = (condition, message) => { if (!condition) throw new Error(message); };

// Exact filenames require an explicit scope review whenever files are added.
export function assertAllowed(paths, allowed) {
  for (const path of paths) assert(allowed.includes(path), `Unreviewed file: ${path}`);
}

export function filesIn(directory, base = directory) {
  return readdirSync(directory).flatMap(name => {
    const path = join(directory, name);
    const stat = lstatSync(path);
    assert(!stat.isSymbolicLink(), `Symbolic links are not allowed: ${path}`);
    return stat.isDirectory() ? filesIn(path, base) : [relative(base, path).replaceAll('\\', '/')];
  });
}

export function assertManifest(manifest, built = false) {
  assert(manifest.manifest_version === 3, 'Manifest V3 required');
  assert(same(manifest.permissions, ['storage']), 'Only the storage permission is allowed');
  if ('background' in manifest) {
    const background = manifest.background;
    assert(background && Object.keys(background).length === 2 && background.type === 'module' &&
      background.service_worker === (built ? builtWorkerLoader : sourceWorker), 'Unexpected BCRA worker entry');
  }
  if ('optional_host_permissions' in manifest) {
    assert(same(manifest.optional_host_permissions, ['https://www.bcra.gob.ar/*', 'https://www.indec.gob.ar/*']),
      'Only the official REM and IPC publication hosts may be granted optionally');
  }
  for (const key of ['action', 'host_permissions', 'optional_permissions',
    'externally_connectable', 'declarative_net_request', 'sandbox', 'devtools_page', 'side_panel', 'update_url', 'key']) {
    assert(!(key in manifest), `Unexpected manifest capability: ${key}`);
  }
  assert(manifest.content_scripts?.length === 1, 'Expected only the presets content script');
  const csp = manifest.content_security_policy;
  assert(csp === undefined || (csp && typeof csp === 'object' && !Array.isArray(csp) &&
    Object.keys(csp).length === 1 && csp.extension_pages === "script-src 'self'; object-src 'self';"),
    'Unexpected extension CSP');
  const script = manifest.content_scripts[0];
  for (const key of ['all_frames', 'match_about_blank', 'match_origin_as_fallback']) {
    assert(!script[key], `Unexpected content-script capability: ${key}`);
  }
  assert(same(script.matches, hosts), 'Unexpected content-script hosts');
  assert(!script.world || script.world === 'ISOLATED', 'Content script must use the isolated world');
  assert(script.js?.length === 1, 'Expected a single content-script entry');
  assert(script.run_at === 'document_end', 'Unexpected content-script timing');
  if (!built) {
    assert(same(script.js, ['src/main.tsx']), 'Unexpected content-script entry');
    if (manifest.web_accessible_resources !== undefined) {
      assert([1, 2, 3, 5, 6, 7, 8, 9, 10].map(count => matrizResources.slice(0, count)).some(resources =>
        same(manifest.web_accessible_resources, [{ resources, matches: hosts }])),
        'Only the reviewed Matriz resources may be exposed by the source manifest');
    }
  } else {
    assert(/^assets\/main\.tsx-loader-[\w-]+\.js$/.test(script.js[0]), 'Unexpected content loader');
    for (const resource of manifest.web_accessible_resources ?? []) {
      assert(!('extension_ids' in resource), 'Resource exposure to other extensions is not allowed');
      assert(same(resource.matches, hosts), 'Unexpected resource hosts');
      for (const path of resource.resources) {
        assert(matrizResources.includes(path) || builtToolScripts.test(path) || builtSharedToolsStyles.test(path), 'Unexpected exposed resource');
      }
    }
  }
}

export function assertFreeText(text, path, fetchCount = 0) {
  const forbidden = /matriz-bridge|CHUCHOTRIZ_BRIDGE|__matriz|\b(?:WebSocket|XMLHttpRequest|eval)\s*\(/i;
  const fetches = (text.match(/\bfetch\s*\(/gi) ?? []).length;
  assert(fetches === fetchCount, `Unexpected fetch in ${path}`);
  assert(!forbidden.test(text), `Unexpected page bridge or network code found in ${path}`);
  assert(!/\b(?:orderStore|orderEntryStore|positionStore|balanceStore)\b|\b(?:sendOrder|cancelOrder|replaceOrder|submitOrder)\s*\(/.test(text),
    `Unexpected account or execution capability found in ${path}`);
  assert(!/sourceMappingURL\s*=|(?:github_pat_|ghp_)[a-zA-Z0-9]{20,}|-----BEGIN [\w ]*PRIVATE KEY-----/.test(text),
    `Source map or possible secret found in ${path}`);
}

export function checkFree({ built = false, directory = root, distDirectory = join(directory, 'dist'), archive } = {}) {
  assertVendoredPicomatch(new URL('../vendor/picomatch/', import.meta.url));
  const allowed = readJson(join(directory, 'free-files.json'));
  const paths = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    { cwd: directory, encoding: 'utf8' }).split('\0').filter(Boolean);
  assertAllowed(paths, allowed);
  // Also inspect ignored files in build input directories: Git visibility is insufficient.
  const input = readJson(join(directory, 'manifest.json'));
  assertManifest(input);
  for (const folder of ['src', 'public']) {
    const inputs = filesIn(join(directory, folder)).map(path => `${folder}/${path}`);
    assertAllowed(inputs, allowed);
    for (const path of inputs.filter(path => /\.(?:tsx?|css|js|json|txt)$/.test(path))) {
      const fetchCount = input.background?.service_worker === path || path === 'src/usageWorker.ts' ? 1 : 0;
      assertFreeText(readFileSync(join(directory, path), 'utf8'), path, fetchCount);
    }
  }
  if (built) {
    const staticFiles = ['manifest.json', 'index.html', ...allowed.filter(path => path.startsWith('public/')).map(path => path.slice(7))];
    const files = archive ? Object.keys(archive) : filesIn(distDirectory);
    const read = file => archive ? Buffer.from(archive[file]).toString('utf8') : readFileSync(join(distDirectory, file), 'utf8');
    // Reject unexpected paths before reading an archive entry or a worker loader.
    for (const path of files) {
      assert(staticFiles.includes(path) || builtEntryAssets.test(path) || builtToolScripts.test(path) ||
        (input.background && (path === builtWorkerLoader || /^assets\/bcraA3500Worker\.ts-[\w-]+\.js$/.test(path))),
        `Unexpected packaged file: ${path}`);
    }
    assert(files.includes('manifest.json'), 'Missing packaged manifest');
    const manifest = JSON.parse(read('manifest.json'));
    assertManifest(manifest, true);
    assert(Boolean(manifest.background) === Boolean(input.background), 'Stale or changed BCRA worker entry');
    let workerPath;
    if (input.background) {
      assert(files.includes(builtWorkerLoader), 'Missing packaged BCRA worker loader');
      workerPath = workerLoaderImport.exec(read(builtWorkerLoader))?.[1];
      assert(workerPath && files.includes(workerPath), 'Unexpected packaged BCRA worker loader');
      assert(files.filter(path => /^assets\/bcraA3500Worker\.ts-[\w-]+\.js$/.test(path)).length === 1, 'Expected exactly one BCRA worker chunk');
    }
    for (const path of files) {
      if (!/\.(?:js|css|json|html|txt)$/.test(path)) continue;
      const text = read(path);
      if (path === workerPath) assert(!text.includes('/ChuchoTrizTools-'), 'Worker must not import the content script');
      const fetchCount = path === workerPath ? (text.includes('no-referrer') ? 2 : 1) : 0;
      assertFreeText(text, path, fetchCount);
    }
    assert(manifest.version === input.version, 'Stale build version');
    const referenced = [manifest.options_page, ...Object.values(manifest.icons),
      ...manifest.content_scripts.flatMap(script => [...script.js, ...(script.css ?? [])]),
      ...(manifest.web_accessible_resources ?? []).flatMap(resource => resource.resources)];
    for (const path of referenced) assert(files.includes(path), `Missing packaged resource: ${path}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkFree({ built: process.argv.includes('--dist') });
  console.log('Package verified' + (process.argv.includes('--dist') ? ' (source and dist)' : ' (source)'));
}
