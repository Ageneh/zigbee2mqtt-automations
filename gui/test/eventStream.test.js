import assert from 'node:assert/strict';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Aedes } from 'aedes';
import mqtt from 'mqtt';
import { createApp } from '../server/app.js';
import { AutomationsBridge } from '../server/bridge.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(here, '..', 'dist');
const BASE_TOPIC = 'zigbee2mqtt';
// Mirrors COALESCE_MS in gui/server/app.js: the window a burst is collapsed into one send.
const COALESCE_MS = 100;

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
 * The extension's publishing side: state and events on the retained and unretained topics.
 *
 * @param {string} url broker URL
 * @returns {Promise<{client: import('mqtt').MqttClient, publish: (topic: string, body: unknown) => void, stop: () => Promise<void>}>} stub
 */
async function startStub(url) {
  const client = mqtt.connect(url, { reconnectPeriod: 0 });
  await new Promise((resolve, reject) => {
    client.once('connect', resolve);
    client.once('error', reject);
  });
  return {
    client,
    publish: (topic, body) => client.publish(`${BASE_TOPIC}/automations/${topic}`, JSON.stringify(body), { retain: true }),
    stop: () => new Promise((resolve) => client.end(false, {}, resolve)),
  };
}

/**
 * A state body the size of a two-year-old installation: 200 automation summaries, each naming the
 * entities it acts on.
 *
 * @param {number} marker written into every automation's `last_run`, so a body can be told apart
 * @returns {object} retained state
 */
function makeState(marker) {
  const automations = [];
  for (let index = 0; index < 200; index += 1) {
    automations.push({
      name: `Automation ${String(index).padStart(3, '0')}`,
      active: index % 3 !== 0,
      kind: 'event',
      entities: [`lamp_${index}_hall`, `motion_${index}_hall`, `lamp_${index}_kitchen`, `switch_${index}_kitchen`],
      last_run: `2026-11-15T00:00:${String(marker % 60).padStart(2, '0')}.000Z`,
      next_fire: null,
    });
  }
  return { version: 1, loaded_at: '2026-11-15T00:00:00.000Z', automations, scenes: ['Evening', 'Morning'] };
}

/**
 * The retained z2m bridge payloads a two-year-old installation holds, so the discovery model has
 * the same weight it has in the report (300 devices, 50 groups).
 */
function bridgePayloads() {
  const devices = [];
  for (let index = 0; index < 300; index += 1) {
    devices.push({
      friendly_name: `Device ${index}`,
      ieee_address: `0x${String(index).padStart(4, '0')}`,
      type: 'Router',
      model_id: 'LED1545G12',
      manufacturer: 'IKEA',
      definition: {
        model: 'LED1545G12',
        vendor: 'IKEA',
        description: 'TRADFRI bulb E27',
        exposes: [
          { type: 'light', features: [{ property: 'state' }, { property: 'brightness' }, { property: 'color_temp' }] },
          { property: 'linkquality' },
        ],
      },
    });
  }
  const groups = [];
  for (let index = 0; index < 50; index += 1) {
    groups.push({ id: index + 1, friendly_name: `Group ${index}`, members: [{ ieee_address: `0x${String(index).padStart(4, '0')}` }], scenes: [] });
  }
  return { devices, groups };
}

/**
 * Open the event stream and collect frames as they arrive, counting bytes.
 *
 * @param {string} origin server origin
 * @param {AbortController} controller aborts the stream on close
 * @returns {Promise<{frames: Array<{type: string, data: any, bytes: number}>, bytes: () => number, wait: (predicate: (frames: Array<object>) => boolean, timeoutMs?: number) => Promise<boolean>, close: () => void}>} stream handle
 */
async function openStream(origin, controller) {
  const response = await fetch(`${origin}/api/events`, { signal: controller.signal });
  assert.equal(response.status, 200);
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const frames = [];
  let total = 0;
  let buffer = '';

  const pump = (async () => {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      total += value.length;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf('\n\n');
      while (boundary !== -1) {
        const block = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const type = block.match(/^event: (.+)$/m)?.[1];
        const data = block.match(/^data: (.+)$/m)?.[1];
        if (type !== undefined) frames.push({ type, data: data === undefined ? undefined : JSON.parse(data), bytes: Buffer.byteLength(block) + 2 });
        boundary = buffer.indexOf('\n\n');
      }
    }
  })();
  pump.catch(() => {});

  const wait = async (predicate, timeoutMs = 5000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (predicate(frames)) return true;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    return predicate(frames);
  };

  // Resolve once no new frame of `type` has arrived for `quietMs`, so an assertion runs on a
  // settled stream rather than on the instant the first matching frame appeared.
  const settle = async (type, quietMs = 250, timeoutMs = 5000) => {
    const deadline = Date.now() + timeoutMs;
    let count = frames.filter((frame) => frame.type === type).length;
    let quietSince = Date.now();
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      const now = frames.filter((frame) => frame.type === type).length;
      if (now !== count) {
        count = now;
        quietSince = Date.now();
      } else if (Date.now() - quietSince >= quietMs) {
        return true;
      }
    }
    return false;
  };

  return {
    frames,
    bytes: () => total,
    wait,
    settle,
    close: () => controller.abort(),
  };
}

describe('event stream', () => {
  let broker;
  let stub;
  let bridge;
  let server;
  let origin;

  before(async () => {
    broker = await startBroker();
    stub = await startStub(broker.url);
    bridge = new AutomationsBridge({ mqtt: { url: broker.url, baseTopic: BASE_TOPIC }, requestTimeoutMs: 1500 }).start();
    await new Promise((resolve) => bridge.once('connection', resolve));
    const payloads = bridgePayloads();
    stub.publish('bridge/devices', payloads.devices);
    stub.publish('bridge/groups', payloads.groups);
    stub.publish('bridge/info', { version: '2.0.0', permit_join: false });
    stub.publish('bridge/state', 'online');
    server = createApp({ config: { basePath: '', requestTimeoutMs: 1500 }, bridge, distDir });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${server.address().port}`;
    stub.publish('state', makeState(0));
    await new Promise((resolve) => bridge.once('state', resolve));
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await bridge.stop();
    await stub.stop();
    await broker.stop();
  });

  it('writes the connection frame before the state body', async () => {
    const controller = new AbortController();
    const stream = await openStream(origin, controller);
    try {
      assert.equal(await stream.wait((frames) => frames.some((frame) => frame.type === 'connection')), true);
      // On a slow link the 200 KB state body takes seconds to cross. The shell reads the connection
      // frame to decide whether to say "broker offline", so that frame must not wait behind it.
      const types = stream.frames.map((frame) => frame.type);
      assert.equal(types[0], 'connection');
      assert.equal(types.includes('state'), true);
      assert.equal(types.includes('discovery'), true);
      assert.equal(stream.frames[0].data.connected, true);
    } finally {
      stream.close();
    }
  });

  it('forwards an unchanged state once, however often the extension republishes it', async () => {
    const controller = new AbortController();
    const stream = await openStream(origin, controller);
    try {
      assert.equal(await stream.wait((frames) => frames.some((frame) => frame.type === 'state')), true);
      const before = stream.frames.filter((frame) => frame.type === 'state').length;
      // The extension republishes the whole retained state on every event, and an event that does
      // not change an automation leaves those bytes identical. Twenty of those are zero news.
      for (let index = 0; index < 20; index += 1) stub.publish('state', makeState(0));
      await new Promise((resolve) => setTimeout(resolve, 400));
      const after = stream.frames.filter((frame) => frame.type === 'state').length;
      assert.equal(after, before, 'an unchanged state was forwarded again');
      assert.equal(stream.frames.filter((frame) => frame.type === 'discovery').length <= 1, true);
    } finally {
      stream.close();
    }
  });

  it('collapses a burst into one send carrying the newest state', async () => {
    const controller = new AbortController();
    const stream = await openStream(origin, controller);
    try {
      assert.equal(await stream.wait((frames) => frames.some((frame) => frame.type === 'state')), true);
      const before = stream.frames.filter((frame) => frame.type === 'state').length;
      const newest = makeState(50).automations[0].last_run;
      const started = Date.now();
      // Fifty publishes in one tick, each carrying a different marker. Fifty whole-state bodies a
      // second is what made the console stutter; one per window is enough to keep it current.
      for (let marker = 1; marker <= 50; marker += 1) stub.publish('state', makeState(marker));
      // The send is scheduled, so on a loaded machine the burst can straddle a coalescing window and
      // land as more than one send, the first carrying a state from the middle of the burst. Assert
      // on convergence instead of on a fixed sleep: the newest publish must arrive, and soon — a
      // flush that stalls seconds is a regression the old 400 ms window caught by accident.
      assert.equal(
        await stream.wait(
          (frames) => frames.some((frame) => frame.type === 'state' && frame.data.automations[0].last_run === newest),
          5000,
        ),
        true,
        'the newest state of the burst was not sent within 5 s',
      );
      // Settle before counting: a regression that replays a stale body after the newest one would
      // otherwise slip past a snapshot taken the instant the newest frame appeared.
      assert.equal(await stream.settle('state'), true);
      const sent = stream.frames.filter((frame) => frame.type === 'state').slice(before);
      assert.ok(sent.length >= 1);
      // The contract is one send per coalescing window, so the send count is bounded by how long
      // the burst took to cross the socket, not by a fixed budget a slow machine would break.
      const spanMs = Date.now() - started;
      const windows = Math.ceil(spanMs / COALESCE_MS) + 2;
      assert.ok(sent.length <= windows, `a burst of 50 publishes over ${spanMs} ms produced ${sent.length} state sends`);
      // The newest state must not be dropped: the last send carries the last publish.
      assert.equal(sent.at(-1).data.automations[0].last_run, newest);
      // No body may be sent twice. Digest suppression makes an identical repeat impossible on a
      // correct server, so a repeat here means a write path bypassed it; this also catches a
      // duplicate of an intermediate body, which the last-send check cannot see.
      const markers = sent.map((frame) => frame.data.automations[0].last_run);
      assert.equal(new Set(markers).size, markers.length, 'a state body was sent twice');
    } finally {
      stream.close();
    }
  });

  it('gives a client that connects later the current state at once', async () => {
    const first = new AbortController();
    const stream = await openStream(origin, first);
    try {
      assert.equal(await stream.wait((frames) => frames.some((frame) => frame.type === 'state')), true);
      const late = new AbortController();
      const second = await openStream(origin, late);
      try {
        assert.equal(await second.wait((frames) => frames.some((frame) => frame.type === 'state')), true);
        const state = second.frames.find((frame) => frame.type === 'state');
        assert.equal(state.data.automations.length, 200);
      } finally {
        second.close();
      }
    } finally {
      stream.close();
    }
  });

  it('sends no state bytes for 3,000 events that do not change it', async () => {
    const controller = new AbortController();
    const stream = await openStream(origin, controller);
    try {
      assert.equal(await stream.wait((frames) => frames.some((frame) => frame.type === 'state')), true);
      // Settle on the body this test measures: an earlier test may have left a different state
      // retained, and that one delivery is not part of the 3,000.
      stub.publish('state', makeState(0));
      await new Promise((resolve) => setTimeout(resolve, 400));
      const baseline = stream.bytes();
      const baselineFrames = stream.frames.length;
      // The harness scenario: 3,000 events, each followed by the extension's whole-state republish,
      // with nothing in the state actually changed. Before the change this cost 203 KB per event;
      // the only bytes that remain are the events themselves.
      for (let index = 0; index < 3000; index += 1) {
        stub.publish('event', { at: '2026-11-15T00:00:01.000Z', name: 'Automation 001', type: 'ran', actions: [] });
        stub.publish('state', makeState(0));
      }
      assert.equal(
        await stream.wait((frames) => frames.filter((frame) => frame.type === 'event').length >= 3000, 60000),
        true,
        'not every event arrived',
      );
      await new Promise((resolve) => setTimeout(resolve, 300));
      const frames = stream.frames.slice(baselineFrames);
      const stateBytes = frames
        .filter((frame) => frame.type === 'state' || frame.type === 'discovery')
        .reduce((sum, frame) => sum + frame.bytes, 0);
      const eventBytes = frames.filter((frame) => frame.type === 'event').reduce((sum, frame) => sum + frame.bytes, 0);
      assert.equal(stateBytes, 0, 'a state or discovery body was forwarded for an unchanged state');
      assert.equal(frames.filter((frame) => frame.type === 'event').length, 3000);
      // Events are the only traffic left. An event record is ~110 bytes on the wire, so the same
      // feed at the harness's 50 events/s costs about 5 KB/s — under a tenth of the 50 KB/s bound.
      assert.ok(eventBytes / 3000 < 200, `${Math.round(eventBytes / 3000)} bytes per event`);
      assert.ok(stream.bytes() - baseline < 1_000_000, `${stream.bytes() - baseline} bytes for 3,000 unchanged events`);
    } finally {
      stream.close();
    }
  });
});
