import assert from 'node:assert/strict';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Aedes } from 'aedes';
import mqtt from 'mqtt';
import { createApp } from '../server/app.js';
import { AutomationsBridge } from '../server/bridge.js';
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
 * A z2m-shaped stub: it answers `bridge/request/permit_join` the way zigbee2mqtt 2.6.1 does and
 * republishes `bridge/info` with the resulting permit-join state, exactly as `onPermitJoinChanged`
 * does. It also serves a device and a group so discovery is reachable.
 *
 * @param {string} url broker URL
 * @returns {Promise<{requests: Array<{time: number, transaction?: string}>, publish: (topic: string, body: unknown) => void, stop: () => Promise<void>}>} stub
 */
async function startZ2mStub(url) {
  const client = mqtt.connect(url, { reconnectPeriod: 0 });
  const requests = [];
  // When true the stub records a pairing request but leaves it unanswered, so a test can answer it
  // itself — as a broker peer with publish rights would.
  const hold = { permit: false };
  await new Promise((resolve, reject) => {
    client.once('connect', resolve);
    client.once('error', reject);
  });
  await new Promise((resolve) => client.subscribe(`${BASE_TOPIC}/bridge/request/permit_join`, resolve));

  const publish = (topic, body, retain = true) => client.publish(`${BASE_TOPIC}/${topic}`, JSON.stringify(body), { retain });

  client.on('message', (topic, payload) => {
    if (topic !== `${BASE_TOPIC}/bridge/request/permit_join`) return;
    const body = JSON.parse(payload.toString('utf8'));
    requests.push({ time: body.time, transaction: body.transaction });
    if (hold.permit) return;
    const time = Number(body.time);
    // The answer, then the same `bridge/info` republish z2m performs on every permit-join change.
    client.publish(`${BASE_TOPIC}/bridge/response/permit_join`, JSON.stringify({ status: 'ok', data: { time }, transaction: body.transaction }));
    publish('bridge/info', { permit_join: time > 0, permit_join_end: time > 0 ? Date.now() + time * 1000 : undefined });
  });

  publish('bridge/devices', [
    {
      friendly_name: 'Lamp',
      ieee_address: '0x00158d0001a2b3c4',
      type: 'Router',
      definition: { model: 'LED1545G12', vendor: 'IKEA', exposes: [{ type: 'light', features: [{ type: 'binary', property: 'state' }, { type: 'numeric', property: 'brightness' }] }] },
      endpoints: {},
    },
  ]);
  publish('bridge/groups', [{ id: 1, friendly_name: 'Downstairs', members: [], scenes: [] }]);
  publish('bridge/info', { permit_join: false });
  publish('bridge/state', 'online');

  return {
    requests,
    hold,
    publish: (topic, body) => publish(topic, body),
    stop: () => new Promise((resolve) => client.end(false, {}, resolve)),
  };
}

/**
 * Poll a function until it returns a truthy value or the deadline passes.
 *
 * @param {() => Promise<any>} fn probe
 * @param {string} what description for the failure
 * @param {number} [timeoutMs] how long to wait
 * @returns {Promise<any>} the first truthy value
 */
async function waitFor(fn, what, timeoutMs = 4000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`timed out waiting for ${what}; last value: ${JSON.stringify(last)}`);
}

describe('discovery and pairing', () => {
  let broker;
  let stub;
  let bridge;
  let server;
  let origin;

  const discovery = async () => (await fetch(`${origin}/api/discovery`)).json();

  before(async () => {
    broker = await startBroker();
    stub = await startZ2mStub(broker.url);
    bridge = new AutomationsBridge({ mqtt: { url: broker.url, baseTopic: BASE_TOPIC }, requestTimeoutMs: 1500 }).start();
    server = createApp({ config: { basePath: '', requestTimeoutMs: 1500, token: TEST_TOKEN }, bridge, distDir });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
    await waitFor(async () => (await discovery()).reachable === true, 'discovery to become reachable');
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await bridge.stop();
    await stub.stop();
    await broker.stop();
  });

  it('serves the live discovery model from the retained bridge topics', async () => {
    const model = await discovery();
    assert.equal(model.reachable, true);
    assert.equal(model.bridge_state, 'online');
    assert.equal(model.devices.length, 1);
    assert.equal(model.devices[0].friendly_name, 'Lamp');
    assert.equal(model.devices[0].capabilities.brightness, true);
    assert.equal(model.groups[0].friendly_name, 'Downstairs');
  });

  it('publishes nothing on the permit-join topic before a click', async () => {
    await discovery();
    assert.equal(stub.requests.length, 0);
  });

  it('opens permit join with the exact z2m request shape', async () => {
    const response = await fetch(`${origin}/api/discovery/permit_join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ time: 240 }),
    });
    assert.equal(response.status, 200);
    const request = await waitFor(() => stub.requests[0], 'the permit-join request');
    assert.equal(request.time, 240);
    assert.match(String(request.transaction), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);

    const model = await waitFor(async () => {
      const next = await discovery();
      return next.permit_join.active ? next : undefined;
    }, 'permit join to become active');
    assert.equal(model.permit_join.active, true);
    // The countdown is the broker's absolute end time, within a second of four minutes from now.
    assert.ok(model.permit_join.end > Date.now() + 239_000, `end ${model.permit_join.end} is ~4 minutes ahead`);
    assert.ok(model.permit_join.end <= Date.now() + 240_000, `end ${model.permit_join.end} is not beyond four minutes`);
  });

  it('closes permit join early with time 0', async () => {
    const response = await fetch(`${origin}/api/discovery/permit_join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ time: 0 }),
    });
    assert.equal(response.status, 200);
    const request = await waitFor(() => stub.requests.find((entry) => entry.time === 0), 'the early-close request');
    assert.equal(request.time, 0);

    const model = await waitFor(async () => {
      const next = await discovery();
      return next.permit_join.active === false ? next : undefined;
    }, 'permit join to close');
    assert.equal(model.permit_join.active, false);
  });

  it('rejects a bad time value', async () => {
    const response = await fetch(`${origin}/api/discovery/permit_join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ time: 999 }),
    });
    assert.equal(response.status, 400);
  });

  // FIX-28: an explicit null used to be coerced to the 240-second default and opened a window.
  it('rejects an explicit null time instead of applying the default', async () => {
    const before = stub.requests.length;
    const response = await fetch(`${origin}/api/discovery/permit_join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ time: null }),
    });
    assert.equal(response.status, 400);
    assert.match((await response.json()).error, /time must be an integer/);
    assert.equal(stub.requests.length, before, 'no permit-join request reached z2m');
  });

  // FIX-26: two clicks in quick succession are one request, not two racing publishes.
  it('coalesces concurrent identical permit-join requests', async () => {
    const before = stub.requests.length;
    const post = () =>
      fetch(`${origin}/api/discovery/permit_join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ time: 240 }),
      });
    const [first, second] = await Promise.all([post(), post()]);
    assert.equal(first.status, 200);
    assert.equal(second.status, 200);
    await waitFor(async () => {
      const model = await discovery();
      return model.permit_join.active ? model : undefined;
    }, 'permit join to become active');
    assert.equal(stub.requests.length - before, 1, 'one request reached z2m');

    const close = await fetch(`${origin}/api/discovery/permit_join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ time: 0 }),
    });
    assert.equal(close.status, 200);
    await waitFor(async () => {
      const model = await discovery();
      return model.permit_join.active === false ? model : undefined;
    }, 'permit join to close');
  });

  // FIX-26: a close and an open in flight together are applied in the order they were asked for.
  it('serialises a close and an open that overlap', async () => {
    const post = (time) =>
      fetch(`${origin}/api/discovery/permit_join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ time }),
      });
    assert.equal((await post(240)).status, 200);
    await waitFor(async () => {
      const model = await discovery();
      return model.permit_join.active ? model : undefined;
    }, 'permit join to be open before the race');

    const before = stub.requests.length;
    const [closing, opening] = await Promise.all([post(0), post(240)]);
    assert.equal(closing.status, 200);
    assert.equal(opening.status, 200);
    const sent = stub.requests.slice(before).map((request) => request.time);
    assert.deepEqual(sent, [0, 240]);

    const closed = await post(0);
    assert.equal(closed.status, 200);
    await waitFor(async () => {
      const model = await discovery();
      return model.permit_join.active === false ? model : undefined;
    }, 'permit join to close again');
  });

  // The pairing write is bound to its own operation. A reply published on another bridge response
  // topic is not z2m's answer, so the request stays pending for the real one.
  it('binds a permit-join reply to its own bridge response topic', async () => {
    stub.hold.permit = true;
    try {
      const before = stub.requests.length;
      const pending = fetch(`${origin}/api/discovery/permit_join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ time: 120 }),
      });
      const request = await waitFor(() => stub.requests.slice(before).find((entry) => entry.time === 120), 'the permit-join request');
      // A peer answers on a topic that has nothing to do with pairing.
      stub.publish('bridge/response/devices', { status: 'ok', data: { forged: true }, transaction: request.transaction });
      // z2m's own answer on the right topic still settles it.
      stub.publish('bridge/response/permit_join', { status: 'ok', data: { time: 120 }, transaction: request.transaction });
      stub.publish('bridge/info', { permit_join: true, permit_join_end: Date.now() + 120_000 });
      const response = await pending;
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { time: 120 });
      // Close the window again so the next test starts from a known state.
      stub.publish('bridge/info', { permit_join: false });
      await waitFor(async () => ((await discovery()).permit_join.active === false ? true : undefined), 'permit join to close');
    } finally {
      stub.hold.permit = false;
    }
  });

  // A forged success on the right topic cannot be told apart from z2m's reply, so the console must
  // not let it suppress the next real request. Only z2m's own retained info can do that.
  it('does not let a forged permit-join success suppress the next real request', async () => {
    stub.hold.permit = true;
    try {
      const before = stub.requests.length;
      const first = fetch(`${origin}/api/discovery/permit_join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ time: 200 }),
      });
      const request = await waitFor(() => stub.requests.slice(before).find((entry) => entry.time === 200), 'the first permit-join request');
      stub.publish('bridge/response/permit_join', { status: 'ok', data: { time: 200 }, transaction: request.transaction });
      assert.equal((await first).status, 200);
      // The panel must not show the forged window as open: only z2m's own retained state can.
      assert.equal((await discovery()).permit_join.active, false, 'a forged reply is not shown as an open window');
      // No bridge/info ever confirmed the window, so the same click must reach z2m again.
      stub.hold.permit = false;
      const second = await fetch(`${origin}/api/discovery/permit_join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ time: 200 }),
      });
      assert.equal(second.status, 200);
      assert.deepEqual(stub.requests.slice(before).map((entry) => entry.time), [200, 200]);
    } finally {
      stub.hold.permit = false;
    }
  });

  // The same window is a no-op once z2m's retained info says it is open.
  it('treats the same window as already open when z2m confirms it', async () => {
    const open = await fetch(`${origin}/api/discovery/permit_join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ time: 240 }),
    });
    assert.equal(open.status, 200);
    await waitFor(async () => {
      const model = await discovery();
      return model.permit_join.active ? model : undefined;
    }, 'permit join to open');
    const before = stub.requests.length;
    const again = await fetch(`${origin}/api/discovery/permit_join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ time: 240 }),
    });
    assert.equal(again.status, 200);
    assert.equal((await again.json()).noop, true);
    assert.equal(stub.requests.length, before, 'nothing new was sent to z2m');
  });

  it('disables the control and says why when the broker is not connected', async () => {
    const offline = new AutomationsBridge({ mqtt: { url: 'mqtt://127.0.0.1:1', baseTopic: BASE_TOPIC }, requestTimeoutMs: 300 }).start();
    offline.on('error', () => {});
    const offlineServer = createApp({ config: { basePath: '', requestTimeoutMs: 300, token: TEST_TOKEN }, bridge: offline, distDir });
    await new Promise((resolve) => offlineServer.listen(0, '127.0.0.1', resolve));
    const offlineOrigin = `http://127.0.0.1:${offlineServer.address().port}`;
    try {
      const model = await (await fetch(`${offlineOrigin}/api/discovery`)).json();
      assert.equal(model.connected, false);
      assert.equal(model.reachable, false);
      const response = await fetch(`${offlineOrigin}/api/discovery/permit_join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ time: 240 }),
      });
      assert.equal(response.status, 409);
      assert.match((await response.json()).error, /isn't connected to the broker/);
    } finally {
      await new Promise((resolve) => offlineServer.close(resolve));
      await offline.stop();
    }
  });
});
