import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

// A handed-over link puts its grant in the address bar. The module reads it once, takes it out of
// the address and the history entry, and carries it in a header instead. Each case imports a fresh
// copy of the module, because the read happens at load.

/**
 * Load a fresh copy of api.js against a fake address.
 *
 * @param {string} href the address the page was opened at
 * @returns {Promise<{api: object, replaced: string[], requests: Array<{url: string, headers: Record<string, string>}>}>} the module and what it did
 */
async function load(href) {
  const replaced = [];
  const requests = [];
  const saved = { document: globalThis.document, window: globalThis.window, fetch: globalThis.fetch };
  globalThis.document = { baseURI: 'http://localhost/console/' };
  globalThis.window = { location: { href }, history: { replaceState: (_state, _title, url) => replaced.push(url) } };
  globalThis.fetch = async (url, init) => {
    requests.push({ url: String(url), headers: init?.headers ?? {} });
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    const module = await import(`../src/api.js?address=${encodeURIComponent(href)}`);
    await module.api.capabilities();
    return { api: module.api, replaced, requests };
  } finally {
    globalThis.document = saved.document;
    globalThis.window = saved.window;
    globalThis.fetch = saved.fetch;
  }
}

describe('the grant in a handed-over link', () => {
  it('is taken out of the address and the history entry, keeping the path, query and hash', async () => {
    const { replaced } = await load('http://localhost/console/?grant=secret-token&screen=rules#run');
    assert.deepEqual(replaced, ['/console/?screen=rules#run']);
  });

  it('is sent as a header, and the address it was read from carries it no longer', async () => {
    const { requests } = await load('http://localhost/console/?grant=secret-token');
    assert.equal(requests[0].headers['x-z2m-grant'], 'secret-token');
    assert.ok(!requests[0].url.includes('secret-token'), 'the token is not in the request URL');
  });

  it('leaves an address without a grant alone', async () => {
    const { replaced, requests } = await load('http://localhost/console/?screen=rules');
    assert.deepEqual(replaced, []);
    assert.equal(requests[0].headers['x-z2m-grant'], undefined);
  });
});
