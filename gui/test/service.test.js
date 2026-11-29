import assert from 'node:assert/strict';
import http from 'node:http';
import net, { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Aedes } from 'aedes';
import mqtt from 'mqtt';
import { createApp } from '../server/app.js';
import { AutomationsBridge } from '../server/bridge.js';
import { normalizeBasePath, stripPrefix } from '../server/config.js';
import { TEST_TOKEN, withAdminToken } from './adminAccess.js';

// Every request in this file is an authorized caller's unless it says otherwise.
const fetch = withAdminToken(globalThis.fetch);

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(here, '..', 'dist');
const BASE_TOPIC = 'zigbee2mqtt';

/**
 * Start an in-process broker and return its URL and a stop function.
 *
 * @returns {Promise<{url: string, stop: () => Promise<void>}>} broker handle
 */
async function startBroker() {
  const broker = await Aedes.createBroker();
  const server = createNetServer(broker.handle);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    url: `mqtt://127.0.0.1:${port}`,
    stop: () =>
      new Promise((resolve) => {
        server.close(() => {
          const closed = broker.close();
          if (closed && typeof closed.then === 'function') closed.then(resolve);
          else resolve();
        });
      }),
  };
}

/**
 * The smallest thing that behaves like the extension on the wire: it answers every op and can be
 * told to answer with an error instead.
 *
 * @param {string} url broker URL
 * @returns {Promise<{client: import('mqtt').MqttClient, requests: Array<{op: string, payload: any}>, fail: Set<string>, publish: (topic: string, body: unknown) => void, stop: () => Promise<void>}>} stub
 */
async function startStub(url) {
  const client = mqtt.connect(url, { reconnectPeriod: 0 });
  const requests = [];
  const fail = new Set();
  const hold = new Set();
  // A refusal the real extension would send for a request the client got wrong, keyed by op.
  const refusals = new Map();
  await new Promise((resolve, reject) => {
    client.once('connect', resolve);
    client.once('error', reject);
  });
  await new Promise((resolve) => client.subscribe(`${BASE_TOPIC}/automations/request/+`, resolve));
  client.on('message', (topic, payload) => {
    const op = topic.slice(`${BASE_TOPIC}/automations/request/`.length);
    const body = JSON.parse(payload.toString('utf8'));
    requests.push({ op, payload: body });
    const transaction = body.transaction;
    // An op in `hold` is recorded but left unanswered, so a test can answer it itself.
    if (hold.has(op)) return;
    if (refusals.has(op)) {
      client.publish(
        `${BASE_TOPIC}/automations/response/${op}`,
        JSON.stringify({ status: 'error', error: refusals.get(op), transaction }),
      );
      return;
    }
    if (fail.has(op)) {
      client.publish(
        `${BASE_TOPIC}/automations/response/${op}`,
        JSON.stringify({ status: 'error', error: `stub refused ${op}`, data: { reason: 'refused' }, transaction }),
      );
      return;
    }
    client.publish(`${BASE_TOPIC}/automations/response/${op}`, JSON.stringify({ status: 'ok', data: { op, echo: body }, transaction }));
  });
  return {
    client,
    requests,
    fail,
    refusals,
    hold,
    publish: (topic, body) => client.publish(`${BASE_TOPIC}/automations/${topic}`, JSON.stringify(body), { retain: true }),
    stop: () => new Promise((resolve) => client.end(false, {}, resolve)),
  };
}

/**
 * Wait for a value a test can only observe asynchronously, such as a request the stub records.
 *
 * @param {() => unknown} probe reads the value; truthy means it has arrived
 * @param {string} what what is being waited for
 * @returns {Promise<any>} the value that satisfied the probe
 */
async function waitFor(probe, what) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const value = await probe();
    if (value) return value;
    // Yield to the event loop, not just the microtask queue: the message a probe waits for arrives
    // on a socket, and a bare `await` would spin here until the deadline.
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`timed out waiting for ${what}`);
}

/**
 * Send a request with a path fetch refuses to build, such as a malformed percent-escape.
 *
 * @param {string} origin server origin
 * @param {string} pathname request path, sent as written
 * @returns {Promise<{status: number, body: string}>} the response
 */
function rawGet(origin, pathname) {
  return new Promise((resolve, reject) => {
    const { hostname, port } = new URL(origin);
    const request = http.get({ hostname, port, path: pathname }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    });
    request.on('error', reject);
  });
}

/**
 * Send one request line exactly as written, for targets the HTTP client refuses to build.
 *
 * @param {string} origin server origin
 * @param {string} target request target, sent verbatim after `GET `
 * @returns {Promise<{status: number, body: string}>} the response
 */
function rawRequestLine(origin, target) {
  return new Promise((resolve, reject) => {
    const { hostname, port } = new URL(origin);
    const socket = net.connect({ hostname, port }, () => {
      socket.write(`GET ${target} HTTP/1.1\r\nHost: ${hostname}\r\nConnection: close\r\n\r\n`);
    });
    const chunks = [];
    socket.on('data', (chunk) => chunks.push(chunk));
    socket.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const [head, ...rest] = text.split('\r\n\r\n');
      const status = Number(head.split(' ')[1]);
      resolve({ status, body: rest.join('\r\n\r\n') });
    });
    socket.on('error', reject);
  });
}

describe('service', () => {
  let broker;
  let stub;
  let bridge;
  let server;
  let origin;

  before(async () => {
    broker = await startBroker();
    stub = await startStub(broker.url);
    bridge = new AutomationsBridge({
      mqtt: { url: broker.url, baseTopic: BASE_TOPIC },
      requestTimeoutMs: 1500,
    }).start();
    await new Promise((resolve) => bridge.once('connection', resolve));
    server = createApp({ config: { basePath: '', requestTimeoutMs: 1500, token: TEST_TOKEN }, bridge, distDir });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
    stub.publish('state', { version: 1, loaded_at: '2026-11-15T00:00:00Z', automations: [{ name: 'Motion on', active: true, kind: 'event' }], scenes: ['Evening'] });
    await new Promise((resolve) => bridge.once('state', resolve));
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await bridge.stop();
    await stub.stop();
    await broker.stop();
  });

  it('reports health', async () => {
    const response = await fetch(`${origin}/api/health`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.mqtt.connected, true);
    assert.equal(body.state_loaded, true);
  });

  it('serves the retained state and the automation list from it', async () => {
    const state = await (await fetch(`${origin}/api/state`)).json();
    assert.equal(state.automations[0].name, 'Motion on');
    const list = await (await fetch(`${origin}/api/automations`)).json();
    assert.deepEqual(list, [{ name: 'Motion on', active: true, kind: 'event' }]);
  });

  it('forwards read', async () => {
    const response = await fetch(`${origin}/api/automations/Motion%20on`);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.op, 'read');
    assert.equal(body.echo.name, 'Motion on');
    assert.match(body.echo.transaction, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('ignores a reply published on another operation’s response topic (F3)', async () => {
    stub.hold.add('read');
    try {
      const before = stub.requests.length;
      const pending = fetch(`${origin}/api/automations/Motion%20on`);
      const request = await waitFor(() => stub.requests.slice(before).find((entry) => entry.op === 'read'), 'the read request');
      // A third party answers the read on the validate topic, carrying the read's own transaction.
      stub.publish('response/validate', { status: 'ok', data: { forged: true }, transaction: request.payload.transaction });
      const response = await pending;
      // The reply is not the read's answer, so the request runs out its timeout instead of resolving.
      assert.equal(response.status, 504);
      assert.notEqual((await response.json()).forged, true);
    } finally {
      stub.hold.delete('read');
    }
    // A reply on the right topic still resolves the request.
    const honest = await fetch(`${origin}/api/automations/Motion%20on`);
    assert.equal(honest.status, 200);
    assert.equal((await honest.json()).op, 'read');
  });

  it('forwards save with the definition and the expected hash', async () => {
    const response = await fetch(`${origin}/api/automations`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Night', definition: { trigger: [{ entity: 'Door' }], action: [{ entity: 'Lamp' }] }, expected_hash: 'abc' }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.op, 'save');
    assert.equal(body.echo.name, 'Night');
    assert.equal(body.echo.expected_hash, 'abc');
    assert.deepEqual(body.echo.definition, { trigger: [{ entity: 'Door' }], action: [{ entity: 'Lamp' }] });
  });

  it('forwards validate', async () => {
    const response = await fetch(`${origin}/api/automations/validate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ definition: { trigger: [], action: [] } }),
    });
    const body = await response.json();
    assert.equal(body.op, 'validate');
  });

  it('forwards remove', async () => {
    const response = await fetch(`${origin}/api/automations/Night`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ expected_hash: 'abc' }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.op, 'remove');
    assert.equal(body.echo.expected_hash, 'abc');
  });

  for (const action of ['enable', 'disable']) {
    it(`forwards ${action}`, async () => {
      const response = await fetch(`${origin}/api/automations/Motion%20on/${action}`, { method: 'POST' });
      const body = await response.json();
      assert.equal(body.op, action);
      assert.equal(body.echo.name, 'Motion on');
    });
  }

  it('forwards test with entity state overrides', async () => {
    const response = await fetch(`${origin}/api/automations/Motion%20on/test`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entity_state: { Lamp: { state: 'ON' } } }),
    });
    const body = await response.json();
    assert.equal(body.op, 'test');
    assert.deepEqual(body.echo.entity_state, { Lamp: { state: 'ON' } });
  });

  it('forwards run with the honour_conditions flag', async () => {
    const response = await fetch(`${origin}/api/automations/Motion%20on/run`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ honour_conditions: true }),
    });
    const body = await response.json();
    assert.equal(body.op, 'run');
    assert.equal(body.echo.honour_conditions, true);
  });

  it('forwards history with its query', async () => {
    const response = await fetch(`${origin}/api/history?name=Motion%20on&limit=5`);
    const body = await response.json();
    assert.equal(body.op, 'history');
    assert.equal(body.echo.name, 'Motion on');
    assert.equal(body.echo.limit, 5);
  });

  it('forwards every scene op', async () => {
    assert.equal((await (await fetch(`${origin}/api/scenes`)).json()).op, 'scenes');

    const saved = await (
      await fetch(`${origin}/api/scenes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Morning', entries: [{ entity: 'Lamp', payload: 'turn_on' }] }),
      })
    ).json();
    assert.equal(saved.op, 'scene_save');
    assert.deepEqual(saved.echo.entries, [{ entity: 'Lamp', payload: 'turn_on' }]);

    const run = await (await fetch(`${origin}/api/scenes/Morning/run`, { method: 'POST' })).json();
    assert.equal(run.op, 'scene_run');

    const removed = await (await fetch(`${origin}/api/scenes/Morning`, { method: 'DELETE' })).json();
    assert.equal(removed.op, 'scene_remove');
  });

  it('forwards reload', async () => {
    const response = await fetch(`${origin}/api/reload`, { method: 'POST' });
    assert.equal((await response.json()).op, 'reload');
  });

  // A refusal that names the request as invalid is the client's mistake, not the gateway's. The
  // console said 502 for every extension error, so a person's empty name was reported as a server
  // failure.
  it('answers 400 when the extension refuses the request as invalid', async () => {
    stub.refusals.set('save', 'name is required');
    try {
      const response = await fetch(`${origin}/api/automations`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: '', definition: { trigger: [{}], action: [{}] }, expected_hash: '' }),
      });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, 'name is required');
    } finally {
      stub.refusals.delete('save');
    }
  });

  it('answers 400 when the extension refuses the definition', async () => {
    stub.refusals.set('validate', 'validation failed: no triggers defined');
    try {
      const response = await fetch(`${origin}/api/automations/validate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Anything', definition: {} }),
      });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, 'validation failed: no triggers defined');
    } finally {
      stub.refusals.delete('validate');
    }
  });

  // The engine refuses a scene the caller's own definition cannot use with its own sentence. The
  // console reported that as the gateway's 502, so a person's cycle was blamed on the server.
  it('answers 400 with the engine sentence when the scene definition is refused', async () => {
    const sentence = 'scene inclusion cycle #Evening# -> #Cycle B# -> #Evening#';
    stub.refusals.set('scene_save', sentence);
    try {
      const response = await fetch(`${origin}/api/scenes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Evening', entries: [{ scene: 'Cycle B' }] }),
      });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, sentence);
    } finally {
      stub.refusals.delete('scene_save');
    }
  });

  it('answers 400 with the engine sentence when a scene entry is refused', async () => {
    const sentence = 'entry 0 entity #lamp_hall# not found';
    stub.refusals.set('scene_save', sentence);
    try {
      const response = await fetch(`${origin}/api/scenes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Evening', entries: [{ entity: 'lamp_hall', payload: 'turn_on' }] }),
      });
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error, sentence);
    } finally {
      stub.refusals.delete('scene_save');
    }
  });

  it('turns an extension error response into a 502 with its details', async () => {
    stub.fail.add('read');
    try {
      const response = await fetch(`${origin}/api/automations/Anything`);
      assert.equal(response.status, 502);
      const body = await response.json();
      assert.equal(body.error, 'stub refused read');
      assert.deepEqual(body.details, { reason: 'refused' });
    } finally {
      stub.fail.delete('read');
    }
  });

  it('answers 504 when the extension does not reply', async () => {
    const silent = new AutomationsBridge({ mqtt: { url: broker.url, baseTopic: 'nobody-home' }, requestTimeoutMs: 150 }).start();
    await new Promise((resolve) => silent.once('connection', resolve));
    // The message is written for a person: it names the extension and the topic it should publish on,
    // never zigbee2mqtt (which may be answering perfectly) and never the op name.
    await assert.rejects(() => silent.request('list', {}), {
      message: /^the z2auto extension did not answer within .* seconds\. Check that it is installed and that it publishes on nobody-home\/automations\.$/,
    });
    await silent.stop();
  });

  it('rejects an unknown endpoint and a bad body', async () => {
    assert.equal((await fetch(`${origin}/api/nope`)).status, 404);
    const bad = await fetch(`${origin}/api/automations`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: 'not json' });
    assert.equal(bad.status, 400);
    assert.match((await bad.json()).error, /not valid JSON/);
  });

  // FIX-40: a body is only ever JSON, so a plain-text or form post is refused rather than parsed.
  it('refuses a body that does not declare application/json', async () => {
    const before = stub.requests.length;
    const response = await fetch(`${origin}/api/automations`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{"name":"Night"}',
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /content-type must be application\/json/);
    assert.equal(stub.requests.length, before, 'nothing reached the extension');

    const form = await fetch(`${origin}/api/automations`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'name=Night',
    });
    assert.equal(form.status, 400);
  });

  // FIX-40: with a prefix configured, the API is not answered outside it.
  it('answers only below a configured base path', async () => {
    const prefixed = createApp({ config: { basePath: '/ui', requestTimeoutMs: 1500, token: TEST_TOKEN }, bridge, distDir });
    await new Promise((resolve) => prefixed.listen(0, '127.0.0.1', resolve));
    const prefixedOrigin = `http://127.0.0.1:${prefixed.address().port}`;
    try {
      assert.equal((await fetch(`${prefixedOrigin}/api/health`)).status, 404);
      assert.equal((await fetch(`${prefixedOrigin}/api/discovery`)).status, 404);
      const health = await fetch(`${prefixedOrigin}/ui/api/health`);
      assert.equal(health.status, 200);
      assert.equal((await health.json()).ok, true);
    } finally {
      await new Promise((resolve) => prefixed.close(resolve));
    }
  });

  // F5: a bare X-Forwarded-Prefix that names a prefix the operator did not configure is not evidence
  // that a proxy forwarded the request, so it cannot skip the base-path guard. The header is still
  // honoured on its own when it names the configured base path, which is the proxy the README
  // documents; and a request carrying a proxy marker gets it honoured whatever it names.
  it('does not let a bare X-Forwarded-Prefix naming another prefix skip the base-path guard (F5)', async () => {
    const prefixed = createApp({ config: { basePath: '/ui', requestTimeoutMs: 1500, token: TEST_TOKEN }, bridge, distDir });
    await new Promise((resolve) => prefixed.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${prefixed.address().port}`;
    try {
      const foreign = await fetch(`${base}/api/health`, { headers: { 'x-forwarded-prefix': '/evil' } });
      assert.equal(foreign.status, 404);
      const forwarded = await fetch(`${base}/api/health`, { headers: { 'x-forwarded-prefix': '/ui', 'x-forwarded-proto': 'https' } });
      assert.equal(forwarded.status, 200);
    } finally {
      await new Promise((resolve) => prefixed.close(resolve));
    }
  });

  // The documented proxy: it strips the path and sends only X-Forwarded-Prefix. Before this fix the
  // marker requirement answered it 404 even though the header named the configured base path.
  it('answers a proxy that sends only X-Forwarded-Prefix naming the configured base path', async () => {
    const prefixed = createApp({ config: { basePath: '/ui', requestTimeoutMs: 1500, token: TEST_TOKEN }, bridge, distDir });
    await new Promise((resolve) => prefixed.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${prefixed.address().port}`;
    try {
      const response = await fetch(`${base}/api/health`, { headers: { 'x-forwarded-prefix': '/ui' } });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).ok, true);
    } finally {
      await new Promise((resolve) => prefixed.close(resolve));
    }
  });

  // F6: a malformed percent-escape is the client's mistake, so it is a 400 with a fixed sentence —
  // not a 500 carrying Node's own message.
  it('answers a malformed percent-escape with 400 and no internal message (F6)', async () => {
    const response = await rawGet(origin, '/api/%');
    assert.equal(response.status, 400);
    assert.deepEqual(JSON.parse(response.body), { error: 'malformed path' });
  });

  // Every malformed segment answers the same 400 with the same sentence, not only the one class the
  // first fix covered.
  for (const [what, pathname] of [
    ['a malformed percent-escape', '/api/%ZZ'],
    ['a dot segment', '/api/%2e%2e'],
    ['a null byte', '/api/automations/a%00b'],
    ['an over-long segment', `/api/automations/${'a'.repeat(600)}`],
  ]) {
    it(`answers ${what} with 400 and the fixed sentence`, async () => {
      const response = await rawGet(origin, pathname);
      assert.equal(response.status, 400);
      assert.deepEqual(JSON.parse(response.body), { error: 'malformed path' });
    });
  }

  // A request target the client wrote wrongly is a client mistake too. The parse used to sit outside
  // every try, so an unbalanced IPv6 literal was a 500 with a log line and no security headers.
  for (const [what, target] of [
    ['an unbalanced IPv6 literal', 'http://[::1/api/health'],
    ['a bare percent', 'http://%/api/health'],
  ]) {
    it(`answers ${what} with 400 and the common headers`, async () => {
      const response = await rawRequestLine(origin, target);
      assert.equal(response.status, 400);
      assert.equal(JSON.parse(response.body).error, 'malformed request target');
    });
  }

  // The right-topic race: a peer that answers on the correct response topic is indistinguishable
  // from the extension, so the console cannot refuse it — but a message that is not a reply at all
  // must not consume the pending entry and stop the honest answer from arriving.
  it('keeps waiting when the right topic carries something that is not a reply', async () => {
    stub.hold.add('read');
    try {
      const before = stub.requests.length;
      const pending = fetch(`${origin}/api/automations/Motion%20on`);
      const request = await waitFor(() => stub.requests.slice(before).find((entry) => entry.op === 'read'), 'the read request');
      // The transaction is public on the request topic, so a peer can answer on the right topic. A
      // body with no status is not an answer, and the request stays pending.
      stub.publish('response/read', { transaction: request.payload.transaction, forged: true });
      // The honest reply still resolves it.
      stub.publish('response/read', { status: 'ok', data: { op: 'read', honest: true }, transaction: request.payload.transaction });
      const response = await pending;
      assert.equal(response.status, 200);
      assert.equal((await response.json()).honest, true);
    } finally {
      stub.hold.delete('read');
    }
  });

  // FIX-40 regression: the README promises a prefix is tolerated "either the configured basePath,
  // or the X-Forwarded-Prefix header", with both a stripping and a non-stripping proxy. The guard
  // must refuse only a request that arrived with no prefix at all.
  it('answers below the prefix whichever way the proxy presents it', async () => {
    const prefixed = createApp({ config: { basePath: '/z2auto', requestTimeoutMs: 1500, token: TEST_TOKEN }, bridge, distDir });
    await new Promise((resolve) => prefixed.listen(0, '127.0.0.1', resolve));
    const base = `http://127.0.0.1:${prefixed.address().port}`;
    try {
      // No prefix anywhere: not ours.
      assert.equal((await fetch(`${base}/api/health`)).status, 404);
      // A proxy that does not strip: the path still carries the configured prefix.
      assert.equal((await fetch(`${base}/z2auto/api/health`)).status, 200);
      // A proxy that strips it and announces it: the path is already relative to the prefix.
      const stripped = await fetch(`${base}/api/health`, { headers: { 'x-forwarded-prefix': '/z2auto', 'x-forwarded-proto': 'https' } });
      assert.equal(stripped.status, 200);
      assert.equal((await stripped.json()).ok, true);
    } finally {
      await new Promise((resolve) => prefixed.close(resolve));
    }
  });

  // The ingress shape: no basePath configured, the proxy announces the prefix and strips it.
  it('answers a stripped path announced by a proxy when no base path is configured', async () => {
    const health = await fetch(`${origin}/api/health`, { headers: { 'x-forwarded-prefix': '/ingress', 'x-forwarded-proto': 'https' } });
    assert.equal(health.status, 200);
    assert.equal((await health.json()).ok, true);
  });

  it('streams state and events over server-sent events', async () => {
    const controller = new AbortController();
    const response = await fetch(`${origin}/api/events`, { signal: controller.signal });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/event-stream/);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const readUntil = async (needle) => {
      const deadline = Date.now() + 3000;
      while (!buffer.includes(needle) && Date.now() < deadline) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
      }
      return buffer.includes(needle);
    };
    assert.equal(await readUntil('event: state'), true);
    stub.publish('event', { at: '2026-11-15T00:00:01Z', name: 'Motion on', type: 'ran', actions: [] });
    assert.equal(await readUntil('event: event'), true);
    assert.match(buffer, /"type":"ran"/);
    controller.abort();
  });

  it('serves the built frontend with relative assets and a strict content security policy', async () => {
    const response = await fetch(`${origin}/`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-security-policy'), /default-src 'self'/);
    const html = await response.text();
    assert.match(html, /src="\.\/assets\//);
    assert.equal(/src="https?:/.test(html), false);
    assert.equal(/href="https?:/.test(html), false);

    const assetPath = html.match(/src="\.\/(assets\/[^"]+)"/)[1];
    const asset = await fetch(`${origin}/${assetPath}`);
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('content-type'), /javascript/);
  });

  it('serves the app shell for an unknown path without an extension', async () => {
    const response = await fetch(`${origin}/automations/Motion%20on`);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /<div id="app">/);
  });

  it('works behind a path prefix announced by a proxy', async () => {
    const health = await fetch(`${origin}/prefix/api/health`, { headers: { 'x-forwarded-prefix': '/prefix', 'x-forwarded-proto': 'https' } });
    assert.equal(health.status, 200);
    const page = await fetch(`${origin}/prefix/`, { headers: { 'x-forwarded-prefix': '/prefix', 'x-forwarded-proto': 'https' } });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /src="\.\/assets\//);
    const bare = await fetch(`${origin}/prefix`, { headers: { 'x-forwarded-prefix': '/prefix', 'x-forwarded-proto': 'https' }, redirect: 'manual' });
    assert.equal(bare.status, 301);
    assert.equal(bare.headers.get('location'), '/prefix/');
  });

  it('normalises and strips a configured prefix', () => {
    assert.equal(normalizeBasePath(''), '');
    assert.equal(normalizeBasePath('/'), '');
    assert.equal(normalizeBasePath('ui/'), '/ui');
    assert.equal(normalizeBasePath('ui'), '/ui');
    assert.deepEqual(stripPrefix('/ui/api/health', '/ui', undefined), { path: '/api/health', prefix: '/ui' });
    assert.deepEqual(stripPrefix('/api/health', '/ui', undefined), { path: '/api/health', prefix: '/ui' });
    assert.deepEqual(stripPrefix('/api/health', '', '/ingress'), { path: '/api/health', prefix: '/ingress' });
  });
});
