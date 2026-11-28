import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { REMOVE_REFUSAL } from '../src/authorization.js';

// Every route that changes something must refuse a caller that is not a Home Assistant
// administrator, and must refuse it before the bridge hears about it. The server under test sees
// the test's own loopback address as the Supervisor, so the ingress headers count as evidence here
// the way they do behind the real ingress gateway.

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(here, '..', 'dist');
const TOKEN = 'authorization-test-token-0123456789';

const ADMIN = { 'x-remote-user-name': 'henock', 'x-remote-user-is-admin': 'true' };
const NON_ADMIN = { 'x-remote-user-name': 'guest', 'x-remote-user-is-admin': 'false' };

const JSON_HEADERS = { 'content-type': 'application/json' };

// The mutating routes, one row each. `body` is what a valid call sends.
const MUTATING_ROUTES = [
  { name: 'create an automation', method: 'POST', path: '/api/automations', body: { name: 'New', definition: { trigger: {} } } },
  { name: 'overwrite an automation', method: 'POST', path: '/api/automations', body: { name: 'Motion on', definition: { trigger: {} }, expected_hash: 'abc' } },
  { name: 'delete an automation', method: 'DELETE', path: '/api/automations/Motion%20on', body: { expected_hash: 'abc' } },
  { name: 'enable an automation', method: 'POST', path: '/api/automations/Motion%20on/enable', body: {} },
  { name: 'disable an automation', method: 'POST', path: '/api/automations/Motion%20on/disable', body: {} },
  { name: 'run an automation', method: 'POST', path: '/api/automations/Motion%20on/run', body: {} },
  { name: 'test an automation', method: 'POST', path: '/api/automations/Motion%20on/test', body: {} },
  { name: 'create a scene', method: 'POST', path: '/api/scenes', body: { name: 'Morning', entries: [] } },
  { name: 'run a scene', method: 'POST', path: '/api/scenes/Morning/run', body: {} },
  { name: 'delete a scene', method: 'DELETE', path: '/api/scenes/Morning', body: {} },
  { name: 'open the pairing window', method: 'POST', path: '/api/discovery/permit_join', body: { time: 60 } },
  { name: 'reload from disk', method: 'POST', path: '/api/reload', body: {} },
];

const READ_ROUTES = ['/api/health', '/api/ready', '/api/state', '/api/capabilities', '/api/automations', '/api/discovery', '/api/scenes', '/api/history?limit=1'];

let server;
let origin;
let calls;

/** A bridge that answers every request and writes down that it was asked. */
function recordingBridge() {
  return {
    connected: true,
    state: { automations: [] },
    on() {},
    off() {},
    discovery: () => ({ devices: [] }),
    permitJoin: async (time) => {
      calls.push(`permit_join:${time}`);
      return { permit_join: time > 0 };
    },
    request: async (op) => {
      calls.push(op);
      return { op };
    },
  };
}

/**
 * @param {typeof MUTATING_ROUTES[number]} route route under test
 * @param {Record<string, string>} headers extra request headers
 * @returns {Promise<Response>} the response
 */
function call(route, headers) {
  return fetch(`${origin}${route.path}`, {
    method: route.method,
    headers: { ...JSON_HEADERS, ...headers },
    body: JSON.stringify(route.body),
  });
}

before(async () => {
  calls = [];
  server = createApp({
    config: { basePath: '', requestTimeoutMs: 1000, token: TOKEN, ingressPeers: ['127.0.0.1'] },
    bridge: recordingBridge(),
    distDir,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('mutating routes need a Home Assistant administrator', () => {
  for (const route of MUTATING_ROUTES) {
    it(`${route.name}: refused for a non-admin, accepted for an admin`, async () => {
      calls.length = 0;
      const refused = await call(route, NON_ADMIN);
      assert.equal(refused.status, 403, `${route.method} ${route.path} must refuse a non-admin`);
      assert.match((await refused.json()).error, /Home Assistant sidebar as an administrator/);
      assert.deepEqual(calls, [], 'a refused request must not reach the bridge');

      const accepted = await call(route, ADMIN);
      assert.equal(accepted.status, 200, `${route.method} ${route.path} must accept an admin`);
      assert.equal(calls.length, 1, 'an accepted request reaches the bridge once');
    });
  }
});

describe('a direct call without ingress markers', () => {
  it('is refused on every mutating route, with a sentence that says what to do', async () => {
    calls.length = 0;
    for (const route of MUTATING_ROUTES) {
      const response = await call(route, {});
      assert.equal(response.status, 403, `${route.method} ${route.path} must refuse a direct call`);
      const { error } = await response.json();
      assert.match(error, /Home Assistant sidebar as an administrator/, 'the sentence says where to go');
      // The body is rendered by the console too, so it must not send a person after a header or a
      // setting they cannot reach from the page.
      assert.doesNotMatch(error, /Authorization|Bearer|Z2M_GUI_TOKEN/, 'no header, no token, no env var');
    }
    assert.deepEqual(calls, []);
  });

  it('is refused when only one of the two markers is present', async () => {
    const route = MUTATING_ROUTES[11];
    assert.equal((await call(route, { 'x-remote-user-is-admin': 'true' })).status, 403, 'admin flag without a user name');
    assert.equal((await call(route, { 'x-remote-user-name': 'henock' })).status, 403, 'user name without the admin flag');
    assert.equal((await call(route, { 'x-remote-user-name': ' ', 'x-remote-user-is-admin': 'true' })).status, 403, 'blank user name');
  });

  it('is refused when the markers come from an address that is not the ingress gateway', async () => {
    // The default peer is the Supervisor's 172.30.32.2; this test's loopback caller is not it, so
    // headers a container wrote itself prove nothing.
    const strict = createApp({ config: { basePath: '', requestTimeoutMs: 1000 }, bridge: recordingBridge(), distDir });
    await new Promise((resolve) => strict.listen(0, '127.0.0.1', resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${strict.address().port}/api/reload`, { method: 'POST', headers: { ...JSON_HEADERS, ...ADMIN }, body: '{}' });
      assert.equal(response.status, 403);
    } finally {
      await new Promise((resolve) => strict.close(resolve));
    }
  });

  it('is accepted with the configured bearer token, and refused with a wrong one', async () => {
    const route = MUTATING_ROUTES[11];
    assert.equal((await call(route, { authorization: `Bearer ${TOKEN}` })).status, 200);
    assert.equal((await call(route, { authorization: 'Bearer wrong-token-wrong-token' })).status, 403);
    assert.equal((await call(route, { authorization: `Basic ${TOKEN}` })).status, 403);
  });

  it('ignores a bearer token when none is configured', async () => {
    const open = createApp({ config: { basePath: '', requestTimeoutMs: 1000 }, bridge: recordingBridge(), distDir });
    await new Promise((resolve) => open.listen(0, '127.0.0.1', resolve));
    try {
      const response = await fetch(`http://127.0.0.1:${open.address().port}/api/reload`, { method: 'POST', headers: { ...JSON_HEADERS, authorization: 'Bearer ' }, body: '{}' });
      assert.equal(response.status, 403);
    } finally {
      await new Promise((resolve) => open.close(resolve));
    }
  });
});

describe('read routes stay open', () => {
  for (const route of READ_ROUTES) {
    it(`GET ${route} answers with no credentials at all`, async () => {
      const response = await fetch(`${origin}${route}`);
      assert.equal(response.status, 200, `GET ${route}`);
    });
  }

  it('POST /api/automations/validate writes nothing and stays open', async () => {
    const response = await fetch(`${origin}/api/automations/validate`, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify({ name: 'x', definition: {} }) });
    assert.equal(response.status, 200);
  });
});

describe('the capabilities route answers what this caller may change', () => {
  it('answers no for a non-admin, and the mutation it warns about is the one the server refuses', async () => {
    // The console asks this before it offers a destructive control, so a person who will be refused
    // reads it where they pressed rather than after confirming. The answer is the same verdict the
    // mutating routes apply, from the same predicate.
    const answer = await (await fetch(`${origin}/api/capabilities`, { headers: NON_ADMIN })).json();
    assert.equal(answer.canMutate, false);
    assert.equal((await call(MUTATING_ROUTES[0], NON_ADMIN)).status, 403, 'the answer matches the refusal');
    // The sentence the console shows is the server's, so the two places cannot drift apart. It
    // speaks to a person looking at a page: the bearer token is not something they can add there.
    assert.match(answer.refusal, /Home Assistant sidebar as an administrator/);
    assert.doesNotMatch(answer.refusal, /Authorization: Bearer/, 'the page cannot carry a header');
  });

  it('answers yes for a Home Assistant administrator, who then gets through', async () => {
    const answer = await (await fetch(`${origin}/api/capabilities`, { headers: ADMIN })).json();
    assert.equal(answer.canMutate, true);
    assert.equal(answer.refusal, undefined, 'nothing to refuse, so nothing to say');
    assert.equal((await call(MUTATING_ROUTES[0], ADMIN)).status, 200, 'the answer matches the acceptance');
  });

  it('answers yes for the configured token', async () => {
    const answer = await (await fetch(`${origin}/api/capabilities`, { headers: { authorization: `Bearer ${TOKEN}` } })).json();
    assert.equal(answer.canMutate, true);
  });

  it('answers no for a direct call that carries no ingress markers', async () => {
    const answer = await (await fetch(`${origin}/api/capabilities`)).json();
    assert.equal(answer.canMutate, false);
  });
});

describe('one refusal, one sentence, in the reader’s words', () => {
  // Three paths say no: the sentence the console shows beside a control (from /api/capabilities),
  // the body of a refused request (403), and the console's own fallback for a server that answered
  // without one. A person must not meet three different refusals, so all three are one string.
  const refusalOf = async () => (await (await fetch(`${origin}/api/capabilities`, { headers: NON_ADMIN })).json()).refusal;

  it('the console’s fallback is the server’s sentence, verbatim', async () => {
    assert.equal(REMOVE_REFUSAL, await refusalOf(), 'the page copy and the server copy must not drift apart');
  });

  it('the refused control and the refused request carry the same sentence', async () => {
    const answer = await refusalOf();
    const { error } = await (await call(MUTATING_ROUTES[0], NON_ADMIN)).json();
    assert.equal(error, answer, 'the 403 body and the capabilities answer are one sentence');
  });

  it('is one sentence, naming no HTTP header, no environment variable and no token', async () => {
    const sentences = [await refusalOf(), REMOVE_REFUSAL];
    for (const sentence of sentences) {
      assert.ok(!sentence.includes('. '), 'one sentence, not two');
      assert.equal((sentence.match(/\./g) ?? []).length, 1, 'exactly one full stop');
      assert.doesNotMatch(sentence, /Authorization|Bearer|Z2M_GUI_TOKEN/i, 'no header, no token, no env var');
    }
  });
});

describe('configuration', () => {
  it('reads the token and the ingress peers from the environment', () => {
    const config = loadConfig({ Z2M_GUI_CONFIG_DIR: '/nonexistent', Z2M_GUI_TOKEN: TOKEN, Z2M_GUI_INGRESS_PEERS: '10.0.0.5, 10.0.0.6' });
    assert.equal(config.token, TOKEN);
    assert.deepEqual(config.ingressPeers, ['10.0.0.5', '10.0.0.6']);
  });

  it('defaults to no token and the Supervisor as the only ingress peer', () => {
    const config = loadConfig({ Z2M_GUI_CONFIG_DIR: '/nonexistent' });
    assert.equal(config.token, undefined);
    assert.deepEqual(config.ingressPeers, ['172.30.32.2']);
  });

  it('refuses to start with a token too short to resist guessing', () => {
    assert.throws(() => loadConfig({ Z2M_GUI_CONFIG_DIR: '/nonexistent', Z2M_GUI_TOKEN: 'short' }), /at least 16 characters/);
  });
});
