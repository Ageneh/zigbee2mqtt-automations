import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer as createNetServer } from 'node:net';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Aedes } from 'aedes';
import mqtt from 'mqtt';

// FIX-39: the service used to call `server.close()` and then exit at once, cutting off whatever was
// still being answered. This runs the real entry point as a child process so the signal path is the
// one that ships.

const here = path.dirname(fileURLToPath(import.meta.url));
const guiDir = path.resolve(here, '..');
const BASE_TOPIC = 'zigbee2mqtt';
const RESPONSE_DELAY_MS = 800;

/**
 * Start an in-process broker and an extension stub that answers `history` slowly.
 *
 * @returns {Promise<{url: string, stop: () => Promise<void>}>} broker handle
 */
async function startBroker() {
  const broker = await Aedes.createBroker();
  const server = createNetServer(broker.handle);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const client = mqtt.connect(`mqtt://127.0.0.1:${port}`, { reconnectPeriod: 0 });
  await new Promise((resolve, reject) => {
    client.once('connect', resolve);
    client.once('error', reject);
  });
  await new Promise((resolve) => client.subscribe(`${BASE_TOPIC}/automations/request/+`, resolve));
  client.on('message', (topic, payload) => {
    const op = topic.slice(`${BASE_TOPIC}/automations/request/`.length);
    const body = JSON.parse(payload.toString('utf8'));
    setTimeout(() => {
      client.publish(
        `${BASE_TOPIC}/automations/response/${op}`,
        JSON.stringify({ status: 'ok', data: { op, slow: true }, transaction: body.transaction }),
      );
    }, RESPONSE_DELAY_MS);
  });
  return {
    url: `mqtt://127.0.0.1:${port}`,
    stop: async () => {
      await new Promise((resolve) => client.end(false, {}, resolve));
      await new Promise((resolve) => {
        server.close(() => {
          const closed = broker.close();
          if (closed && typeof closed.then === 'function') closed.then(resolve);
          else resolve();
        });
      });
    },
  };
}

/**
 * Start the service as it ships and resolve once it says where it listens.
 *
 * @param {string} mqttUrl broker URL
 * @param {string} configDir directory for the service config
 * @returns {Promise<{child: import('node:child_process').ChildProcess, origin: string, exited: Promise<{code: number|null, output: string}>}>} running service
 */
async function startService(mqttUrl, configDir) {
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: guiDir,
    env: {
      ...process.env,
      Z2M_GUI_PORT: '0',
      Z2M_GUI_BIND: '127.0.0.1',
      Z2M_GUI_BASE_PATH: '',
      Z2M_GUI_CONFIG_DIR: configDir,
      Z2M_GUI_MQTT_URL: mqttUrl,
      Z2M_GUI_MQTT_BASE_TOPIC: BASE_TOPIC,
      Z2M_GUI_REQUEST_TIMEOUT_MS: '5000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const exited = new Promise((resolve) => {
    child.on('exit', (code) => resolve({ code, output }));
  });
  const origin = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`the service never listened: ${output}`)), 10_000);
    const onData = (chunk) => {
      output += chunk.toString('utf8');
      const match = output.match(/listening on http:\/\/127\.0\.0\.1:(\d+)/);
      if (!match) return;
      clearTimeout(timer);
      child.stdout.off('data', onData);
      child.stdout.on('data', (chunk) => {
        output += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk) => {
        output += chunk.toString('utf8');
      });
      resolve(`http://127.0.0.1:${match[1]}`);
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', (chunk) => {
      output += chunk.toString('utf8');
    });
    child.on('exit', () => {
      clearTimeout(timer);
      reject(new Error(`the service exited before listening: ${output}`));
    });
  });
  return { child, origin, exited };
}

/**
 * Wait until the service's own MQTT client is connected.
 *
 * The service starts listening before it connects to the broker, and a request that arrives in that
 * window is refused at once with "isn't connected to the broker" — a correct answer, but not the
 * request this test is about. Asking the liveness route first is what makes the request land on the
 * bridge, so that it is genuinely in flight when the signal arrives.
 *
 * @param {string} origin service origin
 */
async function waitForConnection(origin) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const response = await fetch(`${origin}/api/health`);
    const body = await response.json();
    if (body.mqtt?.connected === true) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`the service never connected to the broker: ${origin}`);
}

describe('shutdown', () => {
  it('lets an in-flight request finish before it exits', async () => {
    const broker = await startBroker();
    const service = await startService(broker.url, path.join(here, 'tmp-shutdown'));
    try {
      await waitForConnection(service.origin);
      const pending = fetch(`${service.origin}/api/history?name=Motion%20on`).then(async (response) => ({
        status: response.status,
        body: await response.json(),
      }));
      // The request is on the wire and the extension has not answered yet.
      await new Promise((resolve) => setTimeout(resolve, 200));
      service.child.kill('SIGTERM');

      const result = await pending;
      assert.equal(result.status, 200);
      assert.equal(result.body.slow, true);

      const exit = await service.exited;
      assert.equal(exit.code, 0);
    } finally {
      if (service.child.exitCode === null) service.child.kill('SIGKILL');
      await broker.stop();
    }
  });
});
