import assert from 'node:assert/strict';
import { test } from 'node:test';
import { openBrowserResults } from './browser-suite.mjs';
import { StdioClient } from './mcp-stdio.mjs';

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
