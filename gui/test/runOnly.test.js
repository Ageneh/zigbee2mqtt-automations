import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createApp, EXPIRED_GRANT_REFUSAL, RUN_ONLY_REFUSAL } from '../server/app.js';
import { runRefusal, viewOnlyNotice } from '../src/authorization.js';

// A handed-over link is a grant an administrator creates: it carries a scope of `run` and an expiry,
// and the server enforces both. These tests drive the real routes, so a refusal proved here is the
// refusal a person's browser meets, not a UI opinion.

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(here, '..', 'dist');

const ADMIN = { 'x-remote-user-name': 'henock', 'x-remote-user-is-admin': 'true' };
const JSON_HEADERS = { 'content-type': 'application/json' };

// Every mutating route except the two a run-only grant may call.
const OTHER_MUTATIONS = [
  { name: 'create an automation', method: 'POST', path: '/api/automations', body: { name: 'New', definition: { trigger: {} } } },
  { name: 'overwrite an automation', method: 'POST', path: '/api/automations', body: { name: 'Motion on', definition: {}, expected_hash: 'abc' } },
  { name: 'delete an automation', method: 'DELETE', path: '/api/automations/Motion%20on', body: {} },
  { name: 'enable an automation', method: 'POST', path: '/api/automations/Motion%20on/enable', body: {} },
  { name: 'disable an automation', method: 'POST', path: '/api/automations/Motion%20on/disable', body: {} },
  { name: 'test an automation', method: 'POST', path: '/api/automations/Motion%20on/test', body: {} },
  { name: 'create a scene', method: 'POST', path: '/api/scenes', body: { name: 'Morning', entries: [] } },
  { name: 'delete a scene', method: 'DELETE', path: '/api/scenes/Morning', body: {} },
  { name: 'open the pairing window', method: 'POST', path: '/api/discovery/permit_join', body: { time: 60 } },
  { name: 'reload from disk', method: 'POST', path: '/api/reload', body: {} },
  { name: 'create a grant', method: 'POST', path: '/api/grants', body: {} },
  { name: 'revoke a grant', method: 'DELETE', path: '/api/grants/whatever', body: {} },
];

const RUN_ROUTES = [
  { name: 'run an automation', method: 'POST', path: '/api/automations/Motion%20on/run', body: {} },
  { name: 'run a scene', method: 'POST', path: '/api/scenes/Morning/run', body: {} },
];

let server;
let origin;
let calls;
let clock;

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
 * @param {{method: string, path: string, body?: unknown}} route route under test
 * @param {Record<string, string>} headers request headers
 * @returns {Promise<Response>} the response
 */
function call(route, headers) {
  return fetch(`${origin}${route.path}`, {
    method: route.method,
    headers: { ...JSON_HEADERS, ...headers },
    body: JSON.stringify(route.body ?? {}),
  });
}

/**
 * Create a grant as the administrator and return its token.
 *
 * @param {number} [ttlSeconds] lifetime to ask for
 * @returns {Promise<{token: string, expires_at: string, scope: string}>} the created grant
 */
async function newGrant(ttlSeconds) {
  const response = await call(
    { method: 'POST', path: '/api/grants', body: ttlSeconds === undefined ? {} : { ttl_seconds: ttlSeconds } },
    ADMIN,
  );
  assert.equal(response.status, 201);
  return response.json();
}

before(async () => {
  calls = [];
  clock = 1_700_000_000_000;
  server = createApp({
    config: { basePath: '', requestTimeoutMs: 1000, token: 'run-only-test-token-0123456789', ingressPeers: ['127.0.0.1'] },
    bridge: recordingBridge(),
    distDir,
    now: () => clock,
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

describe('a grant is created by the administrator, with a scope and an expiry', () => {
  it('answers with a token, an id, the run scope and an expiry, and never with the token in a refusal', async () => {
    const grant = await newGrant();
    assert.equal(grant.scope, 'run');
    assert.equal(typeof grant.token, 'string');
    assert.ok(grant.token.length >= 32, 'a token that resists guessing');
    assert.match(grant.id, /^[0-9a-f]{18}$/, 'the id an administrator revokes by');
    const expiresAt = Date.parse(grant.expires_at);
    assert.equal(expiresAt, clock + 24 * 60 * 60 * 1000, 'default lifetime is one day');
  });

  it('refuses a lifetime outside the range it accepts', async () => {
    for (const ttl of [0, -1, 12, 60 * 60 * 24 * 8, 1.5]) {
      const response = await call({ method: 'POST', path: '/api/grants', body: { ttl_seconds: ttl } }, ADMIN);
      assert.equal(response.status, 400, `ttl ${ttl}`);
    }
  });

  it('is refused to anyone who is not an administrator', async () => {
    const response = await call({ method: 'POST', path: '/api/grants', body: {} }, {});
    assert.equal(response.status, 403);
  });
});

describe('a run-only grant runs, and nothing else', () => {
  for (const route of RUN_ROUTES) {
    it(`allows ${route.name}`, async () => {
      const { token } = await newGrant();
      calls.length = 0;
      const response = await call(route, { 'x-z2m-grant': token });
      assert.equal(response.status, 200, `${route.method} ${route.path}`);
      assert.equal(calls.length, 1, 'the run reached the bridge once');
    });
  }

  for (const route of OTHER_MUTATIONS) {
    it(`refuses ${route.name} with the run-only sentence, before the bridge hears of it`, async () => {
      const { token } = await newGrant();
      calls.length = 0;
      const response = await call(route, { 'x-z2m-grant': token });
      assert.equal(response.status, 403, `${route.method} ${route.path}`);
      const { error } = await response.json();
      assert.equal(error, RUN_ONLY_REFUSAL);
      assert.ok(!error.includes(token), 'the grant never travels in a refusal');
      assert.deepEqual(calls, [], 'a refused request never reaches the bridge');
    });
  }
});

describe('an administrator can revoke a forwarded link', () => {
  it('drops the grant, and the token is then refused with the expiry sentence', async () => {
    const { token, id } = await newGrant();
    calls.length = 0;
    assert.equal((await call(RUN_ROUTES[0], { 'x-z2m-grant': token })).status, 200, 'the link works first');

    const revoked = await call({ method: 'DELETE', path: `/api/grants/${id}`, body: {} }, ADMIN);
    assert.equal(revoked.status, 200);
    assert.deepEqual(await revoked.json(), { revoked: true });

    calls.length = 0;
    const refused = await call(RUN_ROUTES[0], { 'x-z2m-grant': token });
    assert.equal(refused.status, 403);
    assert.equal((await refused.json()).error, EXPIRED_GRANT_REFUSAL);
    assert.deepEqual(calls, []);
  });

  it('answers 404 for an id nobody holds', async () => {
    const response = await call({ method: 'DELETE', path: '/api/grants/000000000000000000', body: {} }, ADMIN);
    assert.equal(response.status, 404);
  });

  it('is refused to the grant itself, which may only run', async () => {
    const { token, id } = await newGrant();
    const response = await call({ method: 'DELETE', path: `/api/grants/${id}`, body: {} }, { 'x-z2m-grant': token });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, RUN_ONLY_REFUSAL);
  });
});

describe('a grant expires', () => {
  it('refuses a run once its expiry has passed, naming the expiry', async () => {
    const { token, expires_at } = await newGrant(60);
    clock = Date.parse(expires_at);
    calls.length = 0;
    const response = await call(RUN_ROUTES[0], { 'x-z2m-grant': token });
    assert.equal(response.status, 403);
    const body = await response.json();
    assert.equal(body.error, EXPIRED_GRANT_REFUSAL);
    assert.match(body.error, /expired/, 'the sentence names the expiry');
    assert.equal(body.code, 'grant_expired', 'a stable code the console can act on');
    assert.deepEqual(calls, []);
  });

  it('refuses an unknown grant with the same actionable sentence', async () => {
    const response = await call(RUN_ROUTES[0], { 'x-z2m-grant': 'not-a-grant-anyone-issued' });
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error, EXPIRED_GRANT_REFUSAL);
  });
});

describe('the console asks what it may do, and is told before anything is pressed', () => {
  it('reports run-only for a valid grant', async () => {
    const { token } = await newGrant();
    const answer = await (await fetch(`${origin}/api/capabilities`, { headers: { 'x-z2m-grant': token } })).json();
    assert.deepEqual(answer, { canMutate: false, canRun: true, runOnly: true, refusal: RUN_ONLY_REFUSAL });
  });

  it('reports no run and no mutation for a bare address', async () => {
    const answer = await (await fetch(`${origin}/api/capabilities`)).json();
    assert.equal(answer.canMutate, false);
    assert.equal(answer.canRun, false);
    assert.equal(answer.runOnly, undefined);
    assert.match(answer.refusal, /Home Assistant sidebar as an administrator/);
  });

  it('reports the expiry sentence for an expired grant', async () => {
    const { token, expires_at } = await newGrant(60);
    clock = Date.parse(expires_at) + 1;
    const answer = await (await fetch(`${origin}/api/capabilities`, { headers: { 'x-z2m-grant': token } })).json();
    assert.equal(answer.canRun, false);
    assert.equal(answer.refusal, EXPIRED_GRANT_REFUSAL);
    assert.equal(answer.code, 'grant_expired');
  });

  it('still lets a run-only caller read every read route', async () => {
    const { token } = await newGrant();
    for (const route of ['/api/health', '/api/state', '/api/automations', '/api/scenes', '/api/discovery']) {
      const response = await fetch(`${origin}${route}`, { headers: { 'x-z2m-grant': token } });
      assert.equal(response.status, 200, `GET ${route}`);
    }
  });
});

describe('the console says it is view-only up front', () => {
  it('turns a run-only answer into one statement a person reads before pressing', () => {
    const notice = viewOnlyNotice({ canMutate: false, canRun: true, runOnly: true });
    assert.match(notice, /View only/);
    assert.match(notice, /run/);
    assert.equal(viewOnlyNotice({ canMutate: true, canRun: true }), undefined);
    assert.equal(viewOnlyNotice({ canMutate: false, canRun: false }), undefined, 'the bare address keeps its press-time refusal');
  });

  it('lets Run through only when the answer says the caller may run', () => {
    assert.equal(runRefusal({ canRun: true, canMutate: false, refusal: RUN_ONLY_REFUSAL }), undefined);
    assert.equal(runRefusal({ canRun: false, canMutate: false, refusal: EXPIRED_GRANT_REFUSAL }), EXPIRED_GRANT_REFUSAL);
    // A server that predates `canRun` keeps the old mutation gate.
    assert.equal(runRefusal({ canMutate: false, refusal: 'no' }), 'no');
    assert.equal(runRefusal({ canMutate: true }), undefined);
  });
});
