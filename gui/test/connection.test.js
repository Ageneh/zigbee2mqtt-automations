import assert from 'node:assert/strict';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Aedes } from 'aedes';
import mqtt from 'mqtt';
import { createApp } from '../server/app.js';
import { AutomationsBridge } from '../server/bridge.js';
import { NOT_CONNECTED_CODE } from '../server/config.js';
import { TEST_TOKEN, withAdminToken } from './adminAccess.js';

// Every request in this file is an authorized caller's unless it says otherwise.
const fetch = withAdminToken(globalThis.fetch);

// The connection lifecycle is where the console is most tempted to lie: a stopped z2m keeps its
// retained payloads, and a reconnect keeps the cache. Every test here runs against a broker on
// loopback with fixture retained payloads.

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(here, '..', 'dist');
const BASE_TOPIC = 'zigbee2mqtt';

const DEVICES = [
  {
    friendly_name: 'Lamp',
    ieee_address: '0x00158d0001a2b3c4',
    type: 'Router',
    definition: { model: 'LED1545G12', vendor: 'IKEA', exposes: [{ type: 'binary', property: 'state' }] },
    endpoints: {},
  },
];
const GROUPS = [{ id: 1, friendly_name: 'Downstairs', members: [], scenes: [] }];

/**
 * A port nothing is listening on right now, so a broker can be restarted on the same one.
 *
 * @returns {Promise<number>} free TCP port
 */
async function freePort() {
  const server = createNetServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/**
 * Start an in-process broker.
 *
 * @param {number} port TCP port
 * @returns {Promise<{url: string, stop: () => Promise<void>}>} broker handle
 */
async function startBroker(port) {
  const broker = await Aedes.createBroker();
  const server = createNetServer(broker.handle);
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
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
 * A publishing client that stands in for zigbee2mqtt.
 *
 * @param {string} url broker URL
 * @returns {Promise<{publish: (topic: string, body: unknown) => void, publishRaw: (topic: string, text: string) => void, stop: () => Promise<void>}>} publisher
 */
async function startPublisher(url) {
  const client = mqtt.connect(url, { reconnectPeriod: 0 });
  await new Promise((resolve, reject) => {
    client.once('connect', resolve);
    client.once('error', reject);
  });
  return {
    publish: (topic, body) => client.publish(`${BASE_TOPIC}/${topic}`, JSON.stringify(body), { retain: true }),
    publishRaw: (topic, text) => client.publish(`${BASE_TOPIC}/${topic}`, text, { retain: true }),
    stop: () => new Promise((resolve) => client.end(false, {}, resolve)),
  };
}

/**
 * Poll until the probe returns a truthy value.
 *
 * @param {() => Promise<any>} fn probe
 * @param {string} what description for the failure
 * @param {number} [timeoutMs] how long to wait
 * @returns {Promise<any>} the first truthy value
 */
async function waitFor(fn, what, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = await fn();
    if (last) return last;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`timed out waiting for ${what}; last value: ${JSON.stringify(last)}`);
}

/**
 * Broker, bridge and HTTP server wired the way the service wires them.
 *
 * @param {number} port TCP port
 * @returns {Promise<{origin: string, bridge: AutomationsBridge, publisher: any, discovery: () => Promise<any>, close: () => Promise<void>}>} harness
 */
async function harness(port) {
  const broker = await startBroker(port);
  const publisher = await startPublisher(broker.url);
  const bridge = new AutomationsBridge({ mqtt: { url: broker.url, baseTopic: BASE_TOPIC }, requestTimeoutMs: 1500 }).start();
  // The service logs bridge errors; the test only cares that they do not go unhandled.
  bridge.on('error', () => {});
  const server = createApp({ config: { basePath: '', requestTimeoutMs: 1500, token: TEST_TOKEN }, bridge, distDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const discovery = async () => (await fetch(`${origin}/api/discovery`)).json();
  return {
    origin,
    bridge,
    publisher,
    discovery,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await bridge.stop();
      await publisher.stop();
      await broker.stop();
    },
  };
}

describe('connection honesty', () => {
  // FIX-05: a clean z2m stop leaves the retained payloads behind, including a permit-join window
  // nobody holds. Reachability and the window must both follow the bridge state.
  it('does not present a stopped z2m as reachable, and keeps the last-known devices as stale', async () => {
    const port = await freePort();
    const service = await harness(port);
    try {
      service.publisher.publish('bridge/devices', DEVICES);
      service.publisher.publish('bridge/groups', GROUPS);
      service.publisher.publish('bridge/info', { permit_join: true, permit_join_end: Date.now() + 240_000 });
      service.publisher.publish('bridge/state', 'online');
      await waitFor(async () => (await service.discovery()).reachable === true, 'the bridge to become reachable');

      service.publisher.publish('bridge/state', 'offline');
      const stopped = await waitFor(async () => {
        const model = await service.discovery();
        return model.reachable === false ? model : undefined;
      }, 'the model to follow the bridge state');
      assert.equal(stopped.bridge_state, 'offline');
      assert.equal(stopped.stale, true);
      assert.equal(stopped.stale_reason, 'bridge-offline');
      assert.deepEqual(stopped.permit_join, { active: false, end: null, stale: true });
      // The devices stay visible; the frontend marks them stale and unselectable.
      assert.equal(stopped.devices.length, 1);
      assert.equal(stopped.devices[0].friendly_name, 'Lamp');
    } finally {
      await service.close();
    }
  });

  // FIX-06: after an outage the cache predates the connection, so it proves nothing until the
  // retained topics have been re-read on the new connection.
  it('does not treat the pre-outage cache as live after a reconnect', async () => {
    const port = await freePort();
    let broker = await startBroker(port);
    const publisher = await startPublisher(broker.url);
    const bridge = new AutomationsBridge({ mqtt: { url: `mqtt://127.0.0.1:${port}`, baseTopic: BASE_TOPIC }, requestTimeoutMs: 1500 }).start();
    bridge.on('error', () => {});
    const server = createApp({ config: { basePath: '', requestTimeoutMs: 1500, token: TEST_TOKEN }, bridge, distDir });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const discovery = async () => (await fetch(`${origin}/api/discovery`)).json();
    let publisher2;
    try {
      publisher.publish('bridge/devices', DEVICES);
      publisher.publish('bridge/groups', GROUPS);
      publisher.publish('bridge/info', { permit_join: false });
      publisher.publish('bridge/state', 'online');
      const before = await waitFor(async () => {
        const model = await discovery();
        return model.reachable === true ? model : undefined;
      }, 'the first read');

      // The broker goes away, and comes back empty: nothing is retained on the new one. The bridge's
      // socket is dropped first so the broker's own shutdown does not wait for it.
      await publisher.stop();
      bridge.client.stream.destroy();
      await broker.stop();
      broker = await startBroker(port);

      // Same bridge instance, same cached payloads, a fresh connection.
      const reconnected = await waitFor(async () => {
        const model = await discovery();
        return model.connected === true && bridge.connectedAt !== null ? model : undefined;
      }, 'the reconnect');
      assert.equal(reconnected.reachable, false);
      assert.equal(reconnected.stale, true);
      assert.equal(reconnected.stale_reason, 'awaiting-bridge-data');
      assert.equal(reconnected.last_read, null);
      // The cache is still there — it is marked stale, not discarded.
      assert.equal(reconnected.devices.length, 1);

      publisher2 = await startPublisher(`mqtt://127.0.0.1:${port}`);
      publisher2.publish('bridge/devices', DEVICES);
      publisher2.publish('bridge/groups', GROUPS);
      publisher2.publish('bridge/info', { permit_join: false });
      publisher2.publish('bridge/state', 'online');
      const live = await waitFor(async () => {
        const model = await discovery();
        return model.reachable === true ? model : undefined;
      }, 'the re-read');
      assert.ok(live.last_read > before.last_read, `last_read ${live.last_read} is newer than ${before.last_read}`);
    } finally {
      await publisher2?.stop();
      await new Promise((resolve) => server.close(resolve));
      await bridge.stop();
      await broker.stop();
    }
  });

  // FIX-07: the discovery model has to follow the connection, not only the bridge topics.
  it('streams a discovery frame when the connection drops', async () => {
    const port = await freePort();
    const service = await harness(port);
    const controller = new AbortController();
    try {
      service.publisher.publish('bridge/devices', DEVICES);
      service.publisher.publish('bridge/groups', GROUPS);
      service.publisher.publish('bridge/info', { permit_join: false });
      service.publisher.publish('bridge/state', 'online');
      await waitFor(async () => (await service.discovery()).reachable === true, 'the bridge to become reachable');

      const response = await fetch(`${service.origin}/api/events`, { signal: controller.signal });
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const readUntil = async (needle) => {
        const deadline = Date.now() + 8000;
        while (!buffer.includes(needle) && Date.now() < deadline) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
        }
        return buffer.includes(needle);
      };
      assert.equal(await readUntil('event: discovery'), true);

      // A dropped socket is what an outage looks like from the client's side.
      service.bridge.client.stream.destroy();
      assert.equal(await readUntil('"connected":false'), true);
      controller.abort();
    } finally {
      controller.abort();
      await service.close();
    }
  });
});

// WP-01: the extension's own state used to survive a reconnect unmarked, so the console presented
// dead automations as live and every action against them waited five seconds for nothing.
describe('extension state freshness', () => {
  const STATE = { automations: [{ name: 'Evening lights', entities: ['Lamp'], active: true }] };
  const STATE2 = { automations: [{ name: 'Morning lights', entities: ['Lamp'], active: true }] };

  /**
   * A bridge and server that outlive the broker, so one instance can be observed across a
   * reconnect. The port is fixed because the second broker must land where the first one was.
   *
   * @returns {Promise<object>} handle with the pieces the cases below need
   */
  async function restartableHarness() {
    const port = await freePort();
    let broker = await startBroker(port);
    const bridge = new AutomationsBridge({ mqtt: { url: `mqtt://127.0.0.1:${port}`, baseTopic: BASE_TOPIC }, requestTimeoutMs: 1500 }).start();
    bridge.on('error', () => {});
    const server = createApp({ config: { basePath: '', requestTimeoutMs: 1500, token: TEST_TOKEN }, bridge, distDir });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    const publishers = [];
    return {
      origin,
      bridge,
      discovery: async () => (await fetch(`${origin}/api/discovery`)).json(),
      state: () => fetch(`${origin}/api/state`),
      async connectPublisher() {
        const publisher = await startPublisher(`mqtt://127.0.0.1:${port}`);
        publishers.push(publisher);
        return publisher;
      },
      // Every socket to the old broker is dropped first, or its shutdown waits for them: the
      // bridge's, and each stand-in publisher's.
      async restartEmpty() {
        for (const publisher of publishers.splice(0)) await publisher.stop().catch(() => {});
        bridge.client.stream.destroy();
        await broker.stop();
        broker = await startBroker(port);
      },
      async close() {
        for (const publisher of publishers) await publisher.stop().catch(() => {});
        await new Promise((resolve) => server.close(resolve));
        await bridge.stop();
        await broker.stop();
      },
    };
  }

  it('marks the cached state stale after a reconnect and keeps serving it', async () => {
    const service = await restartableHarness();
    try {
      const publisher = await service.connectPublisher();
      publisher.publish('automations/state', STATE);
      await waitFor(async () => {
        const model = await service.discovery();
        return model.state_loaded === true && model.state_stale === false ? model : undefined;
      }, 'the state to arrive on the first connection');

      await service.restartEmpty();
      const reconnected = await waitFor(async () => {
        const model = await service.discovery();
        return model.connected === true && model.state_stale === true ? model : undefined;
      }, 'the reconnect to mark the cached state stale');
      assert.equal(reconnected.state_loaded, true);
      assert.equal(reconnected.base_topic, BASE_TOPIC);

      // The cached body is still served: the model carries the truth, not the endpoint.
      const response = await service.state();
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), STATE);
    } finally {
      await service.close();
    }
  });

  it('treats the state as current again once the extension republishes', async () => {
    const service = await restartableHarness();
    try {
      const publisher = await service.connectPublisher();
      publisher.publish('automations/state', STATE);
      await waitFor(async () => (await service.discovery()).state_loaded === true, 'the first state');

      await service.restartEmpty();
      await waitFor(async () => (await service.discovery()).state_stale === true, 'the cached state to go stale');

      const publisher2 = await service.connectPublisher();
      publisher2.publish('automations/state', STATE2);
      const live = await waitFor(async () => {
        const model = await service.discovery();
        return model.state_stale === false ? model : undefined;
      }, 'the republished state to be current again');
      assert.equal(live.state_loaded, true);

      const response = await service.state();
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), STATE2);
    } finally {
      await service.close();
    }
  });

  it('reports no state at all on a fresh service, and names the topic it waits on', async () => {
    const port = await freePort();
    const service = await harness(port);
    try {
      const model = await service.discovery();
      assert.equal(model.state_loaded, false);
      assert.equal(model.state_stale, false);
      assert.equal(model.base_topic, BASE_TOPIC);

      const response = await fetch(`${service.origin}/api/state`);
      assert.equal(response.status, 503);
      assert.match((await response.json()).error, /has not published its state yet/);
    } finally {
      await service.close();
    }
  });

  // FIX: the timeout message used to name the operation and its millisecond budget, which a person
  // cannot act on.
  it('writes a timeout as a sentence, without the operation name or a millisecond budget', async () => {
    const port = await freePort();
    const service = await harness(port);
    try {
      // A request only goes out on a live connection; without this the refusal is the wrong one.
      await waitFor(async () => service.bridge.connected === true, 'the bridge to connect');
      await assert.rejects(
        () => service.bridge.request('reload', {}),
        (error) => {
          assert.match(
            error.message,
            /^the z2auto extension did not answer within 1\.5 seconds\. Check that it is installed and that it publishes on zigbee2mqtt\/automations\.$/,
          );
          assert.doesNotMatch(error.message, /reload/);
          assert.doesNotMatch(error.message, /ms\b/);
          // z2m may be answering perfectly; the blame must land on the extension.
          assert.doesNotMatch(error.message, /zigbee2mqtt did not answer/);
          return true;
        },
      );
    } finally {
      await service.close();
    }
  });

  // FIX: the not-connected refusal was `not connected to the MQTT broker`, an internal fact.
  it('says the console is not connected instead of naming an operation', async () => {
    const bridge = new AutomationsBridge({ mqtt: { url: 'mqtt://127.0.0.1:1', baseTopic: BASE_TOPIC }, requestTimeoutMs: 300 }).start();
    bridge.on('error', () => {});
    bridge.on('connection-error', () => {});
    const server = createApp({ config: { basePath: '', requestTimeoutMs: 300, token: TEST_TOKEN }, bridge, distDir });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    try {
      await assert.rejects(() => bridge.request('save', {}), { message: /^The console isn't connected to the broker, so nothing was sent\./ });

      const response = await fetch(`${origin}/api/discovery/permit_join`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ time: 240 }),
      });
      assert.equal(response.status, 409);
      const body = await response.json();
      assert.equal(body.error, "The console isn't connected to the broker, so pairing can't be opened.");
      assert.equal(body.code, NOT_CONNECTED_CODE, 'the refusal carries the machine code the console clears by');
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await bridge.stop();
    }
  });

  // The console clears a banner by this code, so a request refusal has to carry it on the wire too,
  // not only the pairing refusal. Without it the banner outlives the condition it names.
  it('carries the not-connected code on a refused request, and on no other failure', async () => {
    const bridge = new AutomationsBridge({ mqtt: { url: 'mqtt://127.0.0.1:1', baseTopic: BASE_TOPIC }, requestTimeoutMs: 300 }).start();
    bridge.on('error', () => {});
    bridge.on('connection-error', () => {});
    const server = createApp({ config: { basePath: '', requestTimeoutMs: 300, token: TEST_TOKEN }, bridge, distDir });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const origin = `http://127.0.0.1:${server.address().port}`;
    try {
      await assert.rejects(
        () => bridge.request('save', {}),
        (error) => error.code === NOT_CONNECTED_CODE,
        'the refusal the bridge raises carries the code',
      );

      const refused = await fetch(`${origin}/api/reload`, { method: 'POST', body: '{}' });
      assert.equal(refused.status, 502);
      assert.equal((await refused.json()).code, NOT_CONNECTED_CODE);
    } finally {
      await new Promise((resolve) => server.close(resolve));
      await bridge.stop();
    }
  });
});

describe('reconnect logging', () => {
  // FIX-38: the client retries every two seconds; each failure used to be logged.
  it('reports one connection error per outage and one recovery', async () => {
    const port = await freePort();
    const bridge = new AutomationsBridge({ mqtt: { url: `mqtt://127.0.0.1:${port}`, baseTopic: BASE_TOPIC }, requestTimeoutMs: 300 }).start();
    const failures = [];
    let recovered = 0;
    bridge.on('connection-error', (error) => failures.push(error));
    bridge.on('recovered', () => {
      recovered += 1;
    });
    bridge.on('error', () => {});
    let broker;
    try {
      await waitFor(async () => failures.length > 0, 'the first connection failure');
      // Several retries at the client's two-second period must not add another line.
      await new Promise((resolve) => setTimeout(resolve, 2500));
      assert.equal(failures.length, 1);

      broker = await startBroker(port);
      await waitFor(async () => bridge.connected === true, 'the reconnect');
      assert.equal(recovered, 1);
    } finally {
      await bridge.stop();
      await broker?.stop();
    }
  });
});

describe('malformed bridge payloads', () => {
  // FIX-23: a payload that cannot be parsed must not leave the previous picture looking current.
  it('records the rejected payload and marks the model stale', async () => {
    const port = await freePort();
    const service = await harness(port);
    try {
      service.publisher.publish('bridge/devices', DEVICES);
      service.publisher.publish('bridge/groups', GROUPS);
      service.publisher.publish('bridge/info', { permit_join: false });
      service.publisher.publish('bridge/state', 'online');
      await waitFor(async () => (await service.discovery()).reachable === true, 'the first read');

      service.publisher.publishRaw('bridge/devices', '{not json');
      const rejected = await waitFor(async () => {
        const model = await service.discovery();
        return model.rejections.length > 0 ? model : undefined;
      }, 'the rejection to be recorded');
      assert.equal(rejected.rejections[0].topic, 'bridge/devices');
      assert.match(rejected.rejections[0].message, /invalid JSON/);
      assert.equal(rejected.stale, true);
      assert.equal(rejected.stale_reason, 'rejected-payload');
      // The last accepted devices are still listed; they are just no longer claimed as current.
      assert.equal(rejected.devices.length, 1);
    } finally {
      await service.close();
    }
  });

  // FIX-24: `bridge/info` used to accept any JSON, so a bare string made the bridge look reachable.
  it('refuses a non-object bridge/info instead of counting it as bridge data', async () => {
    const port = await freePort();
    const service = await harness(port);
    try {
      service.publisher.publish('bridge/devices', DEVICES);
      service.publisher.publish('bridge/groups', GROUPS);
      service.publisher.publishRaw('bridge/info', '"zigbee2mqtt"');
      service.publisher.publish('bridge/state', 'online');

      const model = await waitFor(async () => {
        const next = await service.discovery();
        return next.rejections.length > 0 ? next : undefined;
      }, 'the info rejection');
      assert.equal(model.reachable, false);
      assert.equal(model.rejections[0].topic, 'bridge/info');
      assert.match(model.rejections[0].message, /not a JSON object/);
    } finally {
      await service.close();
    }
  });
});
