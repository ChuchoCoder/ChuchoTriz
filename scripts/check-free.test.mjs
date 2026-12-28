import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertAllowed, assertManifest, assertFreeText, checkFree } from './check-free.mjs';

const manifest = () => ({ manifest_version: 3, permissions: ['storage'], content_scripts: [{
  matches: ['https://*.xoms.com.ar/*', 'https://matriz.maxcapital.matrizoms.com.ar/*', 'https://remarkets.matriz.com.ar/*'], js: ['src/main.tsx'], run_at: 'document_end',
}] });

test('rejects an extra source file, including an unused module', () => {
  assert.throws(() => assertAllowed(['src/main.tsx', 'src/extra.ts'], ['src/main.tsx']), /Unreviewed/);
});

test('checks packaged paths before a QA archive can be extracted', () => {
  assert.throws(() => checkFree({ built: true, archive: { '../unreviewed.txt': Buffer.from('fixture') } }), /Unexpected packaged file/);
});
test('accepts the minimal manifest and rejects extra capabilities', () => {
  assert.doesNotThrow(() => assertManifest(manifest()));
  for (const change of [{ permissions: ['storage', 'tabs'] }, { permissions: ['storage', 'declarativeNetRequest'] },
    { declarative_net_request: { rule_resources: [] } }, { action: { default_popup: 'index.html' } },
    { background: {} }, { web_accessible_resources: [] },
    { host_permissions: ['<all_urls>'] }, { optional_permissions: ['scripting'] },
    { content_scripts: [{ ...manifest().content_scripts[0], world: 'MAIN' }] },
    { content_scripts: [{ ...manifest().content_scripts[0], matches: ['<all_urls>'] }] }]) {
    assert.throws(() => assertManifest({ ...manifest(), ...change }));
  }
});
test('requires the exact Max Capital origin in the content script and reader resources', () => {
  const source = manifest();
  const [script] = source.content_scripts;
  const reader = { resources: ['options-market-reader.js', 'options-position-reader.js', 'options-executions-reader.js',
    'ratios-reader.js', 'ratio-operations-reader.js'], matches: script.matches };
  assert.doesNotThrow(() => assertManifest({ ...source, web_accessible_resources: [reader] }));
  for (const pattern of ['https://*.matrizoms.com.ar/*', 'https://*.maxcapital.matrizoms.com.ar/*',
    'http://matriz.maxcapital.matrizoms.com.ar/*']) {
    const broaderMatches = script.matches.map(host => host === 'https://matriz.maxcapital.matrizoms.com.ar/*' ? pattern : host);
    assert.throws(() => assertManifest({ ...source, content_scripts: [{ ...script, matches: broaderMatches }] }),
      /Unexpected content-script hosts/);
    assert.throws(() => assertManifest({ ...source, web_accessible_resources: [{ ...reader, matches: broaderMatches }] }),
      /Only the reviewed Matriz resources/);
  }
});
test('permits the reviewed BCRA worker without granting host permissions or exposing the worker', () => {
  const bcraOrigin = ['https://api.bcra.gob.ar/*'];
  const scoped = { ...manifest(), background: { service_worker: 'src/bcraA3500Worker.ts', type: 'module' } };
  assert.doesNotThrow(() => assertManifest(scoped));
  for (const change of [
    { optional_host_permissions: bcraOrigin }, { host_permissions: bcraOrigin },
    { background: { service_worker: 'src/main.tsx', type: 'module' } },
    { background: { service_worker: 'src/bcraA3500Worker.ts', type: 'module', scripts: [] } },
  ]) assert.throws(() => assertManifest({ ...scoped, ...change }));
  const publicationHosts = ['https://www.bcra.gob.ar/*', 'https://www.indec.gob.ar/*'];
  assert.doesNotThrow(() => assertManifest({ ...scoped, optional_host_permissions: publicationHosts }));
  assert.throws(() => assertManifest({ ...scoped, optional_host_permissions: [...publicationHosts, '<all_urls>'] }));
  const built = { ...scoped, background: { service_worker: 'service-worker-loader.js', type: 'module' },
    content_scripts: [{ ...scoped.content_scripts[0], js: ['assets/main.tsx-loader-test.js'] }] };
  assert.doesNotThrow(() => assertManifest(built, true));
  for (const path of ['service-worker-loader.js', 'assets/bcraA3500Worker.ts-test.js']) {
    assert.throws(() => assertManifest({ ...built, web_accessible_resources: [{ resources: [path], matches: manifest().content_scripts[0].matches }] }, true));
  }
  assert.doesNotThrow(() => assertFreeText('fetch(fixedUrl, options)', 'worker', true));
  assert.throws(() => assertFreeText('fetch(fixedUrl); fetch(other)', 'worker', true));
  assert.throws(() => assertFreeText('fetch(fixedUrl); new XMLHttpRequest()', 'worker', true));
});

test('rejects page bridges, network code, secrets and source maps', () => {
  for (const text of ['matriz-bridge.js', 'CHUCHOTRIZ_BRIDGE', '__matriz',
    'new WebSocket(url)', 'new XMLHttpRequest()', 'fetch(url)', 'eval(code)',
    '//# sourceMappingURL=main.js.map', 'ghp_' + 'x'.repeat(36)]) {
    assert.throws(() => assertFreeText(text, 'fixture.js'));
  }
  assert.doesNotThrow(() => assertFreeText('const presets = [{ cantidad: 100, mostrar: 0 }];', 'fixture.js'));
});

test('allows only reviewed tool chunks on the Matriz hosts in production', () => {
  const built = manifest();
  const [script] = built.content_scripts;
  script.js = ['assets/main.tsx-loader-example.js'];
  const resources = ['assets/OptionsSimulator-example.js', 'assets/OptionsOperations-example.js', 'assets/RatioOperations-example.js', 'assets/calendar-example.js', 'assets/ChuchoTrizTools-example.css'];
  built.web_accessible_resources = [{ resources, matches: script.matches }];
  assert.doesNotThrow(() => assertManifest(built, true));
  for (const path of ['assets/unknown-example.js', 'assets/OptionsSimulator-example.css']) {
    assert.throws(() => assertManifest({ ...built, web_accessible_resources: [{ resources: [...resources, path], matches: script.matches }] }, true), /Unexpected exposed resource/);
  }
});

test('accepts exactly the scoped options market reader and rejects broader page exposure', () => {
  const resource = { resources: ['options-market-reader.js'], matches: manifest().content_scripts[0].matches };
  assert.doesNotThrow(() => assertManifest({ ...manifest(), web_accessible_resources: [resource] }));
  assert.doesNotThrow(() => assertManifest({ ...manifest(), web_accessible_resources: [
    { ...resource, resources: ['options-market-reader.js', 'options-position-reader.js'] },
  ] }));
  assert.doesNotThrow(() => assertManifest({ ...manifest(), web_accessible_resources: [
    { ...resource, resources: ['options-market-reader.js', 'options-position-reader.js', 'options-executions-reader.js'] },
  ] }));
  assert.doesNotThrow(() => assertManifest({ ...manifest(), web_accessible_resources: [
    { ...resource, resources: ['options-market-reader.js', 'options-position-reader.js', 'options-executions-reader.js', 'ratios-reader.js', 'ratio-operations-reader.js'] },
  ] }));
  assert.doesNotThrow(() => assertManifest({ ...manifest(), web_accessible_resources: [
    { ...resource, resources: ['options-market-reader.js', 'options-position-reader.js', 'options-executions-reader.js', 'ratios-reader.js', 'ratio-operations-reader.js', 'ratio-chart-reader.js'] },
  ] }));
  for (const change of [
    { resources: ['options-market-reader.js', 'other.js'] }, { matches: ['<all_urls>'] },
    { extension_ids: ['*'] }, { resources: ['https://remote.example/code.js'] },
  ]) assert.throws(() => assertManifest({ ...manifest(), web_accessible_resources: [{ ...resource, ...change }] }));
  for (const text of ['store.orderStore.orders', 'store.positionStore', 'store.balanceStore', 'sendOrder(dto)', 'cancelOrder(id)', 'replaceOrder(dto)'])
    assert.throws(() => assertFreeText(text, 'fixture.js'));
});
