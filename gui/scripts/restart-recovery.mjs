#!/usr/bin/env node
/**
 * Reproduce the defect the end-to-end session found: a console restarted under an open tab left
 * that tab blank, blaming Zigbee2MQTT, and it never came back without a manual page reload.
 *
 * This drives the real thing — the built console from `gui/dist`, a stub broker on loopback, and a
 * real Chrome through Playwright — because the failure only exists in a browser: the shell's own
 * `EventSource` stops for good once a failure is not a plain network error, and nothing in the
 * page notices.
 *
 * The reproduction, in the order the report performed it:
 *   1. Serve the console, open it, and wait for the automation rows.
 *   2. Kill the console process under the open page, and leave a responder on its port that answers
 *      502 — the ingress the add-on restarts behind. A plain refused connection is not the failure:
 *      the browser's own `EventSource` retries that by itself. A 502 makes it give up for good, so
 *      only the console's own reconnect can bring the stream back.
 *   3. Stop the responder and start the console again on the same port.
 *   4. Assert, without touching the page, that a row the restarted console publishes — one the page
 *      never held before the restart — reaches it, that the console asked for the state body again
 *      after the restart, and that the page never claims the extension has not been heard from. A
 *      row the page already held would prove nothing: it survives the outage.
 *
 * Invocation (no new dependency; Playwright comes from the machine's npx cache)
 *
 *   cd gui
 *   npm run build
 *   node scripts/restart-recovery.mjs
 *
 * It only ever talks to loopback and to the broker it starts itself.
 */
import { createRequire } from 'node:module';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { createServer as createHttpServer } from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Aedes } from 'aedes';
import mqtt from 'mqtt';
import { createApp } from '../server/app.js';
import { AutomationsBridge } from '../server/bridge.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const guiRoot = path.resolve(here, '..');
const distDir = path.join(guiRoot, 'dist');

const TOKEN = 'restart-recovery-token-0123456789';
const BASE_TOPIC = 'zigbee2mqtt';
const PREFIX = `${BASE_TOPIC}/automations`;

const ROW = 'Hall light on motion';
// Published after the restart. The page already holds ROW through the outage, so ROW coming back
// cannot distinguish a re-read from the page never having lost it.
const ROW_AFTER = 'Porch light at dusk';
const NOT_HEARD = "The console hasn't heard from Zigbee2MQTT yet";
const RECONNECTING = 'The console is reconnecting.';

// How long the page gets to bring itself back after the console answers again. The console's own
// backoff is capped at 15 s, so this has to outlast one full wait plus the round trip.
const RECOVERY_TIMEOUT_MS = 30_000;

const STATE = {
  automations: [
    {
      name: ROW,
      active: true,
      kind: 'event',
      next_fire: null,
      last_run: { at: '2026-11-17T07:12:00.000Z', outcome: 'ran' },
      last_error: null,
      entities: ['motion_hall', 'lamp_hall'],
    },
  ],
  scenes: [],
};

const STATE_AFTER = {
  automations: [
    ...STATE.automations,
    {
      name: ROW_AFTER,
      active: true,
      kind: 'time',
      next_fire: null,
      last_run: null,
      last_error: null,
      entities: ['lamp_porch'],
    },
  ],
  scenes: [],
};

/**
 * Resolve Playwright from this package or from the machine's npx cache.
 *
 * @returns {Promise<typeof import('playwright')>} the playwright module
 */
async function loadPlaywright() {
  try {
    return await import('playwright');
  } catch {
    // Not a dependency of this package: fall through to the npx cache.
  }
  const cacheRoot = path.join(os.homedir(), '.npm', '_npx');
  let entries;
  try {
    entries = await readdir(cacheRoot);
  } catch {
    throw new Error('playwright is not installed and no npx cache exists; run `npx playwright --version` once');
  }
  const candidates = [];
  for (const entry of entries) {
    const manifest = path.join(cacheRoot, entry, 'node_modules', 'playwright', 'package.json');
    try {
      const { version } = JSON.parse(await (await import('node:fs/promises')).readFile(manifest, 'utf8'));
      candidates.push({ dir: path.join(cacheRoot, entry), version });
    } catch {
      // Not a playwright cache entry.
    }
  }
  if (candidates.length === 0) throw new Error('no cached playwright install found; run `npx playwright --version` once');
  candidates.sort((left, right) => right.version.localeCompare(left.version, undefined, { numeric: true }));
  const require = createRequire(path.join(candidates[0].dir, 'node_modules', 'playwright', 'package.json'));
  return require('playwright');
}

/**
 * A port nothing is listening on right now, so the restarted console can take the same one back.
 *
 * @returns {Promise<number>} the port
 */
async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/**
 * Start a stub broker on loopback and publish the retained topics the console reads.
 *
 * @returns {Promise<{port: number, publish: (topic: string, payload: unknown) => Promise<void>, close: () => Promise<void>}>} the broker handle
 */
async function startStubBroker() {
  const broker = await Aedes.createBroker();
  const server = net.createServer(broker.handle);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;

  const client = await mqtt.connectAsync(`mqtt://127.0.0.1:${port}`, { connectTimeout: 5000 });
  const publish = (topic, payload) =>
    new Promise((resolve, reject) => {
      client.publish(topic, JSON.stringify(payload), { retain: true, qos: 0 }, (error) => (error ? reject(error) : resolve()));
    });
  await publish(`${PREFIX}/state`, STATE);
  await publish(`${BASE_TOPIC}/bridge/devices`, []);
  await publish(`${BASE_TOPIC}/bridge/groups`, []);
  await publish(`${BASE_TOPIC}/bridge/info`, { version: '2.0.0', permit_join: false });
  await publish(`${BASE_TOPIC}/bridge/state`, { state: 'online' });

  return {
    port,
    publish,
    close: async () => {
      await client.endAsync();
      await new Promise((resolve) => broker.close(resolve));
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/**
 * Start the console against the stub broker, serving the built frontend on a fixed port.
 *
 * @param {number} brokerPort stub broker port
 * @param {number} port the port the console listens on, so a restart can take it back
 * @param {string} configDir throwaway config directory
 * @returns {Promise<{close: () => Promise<void>}>} the console handle
 */
async function startConsole(brokerPort, port, configDir) {
  const config = {
    port,
    bind: '127.0.0.1',
    basePath: '',
    configDir,
    requestTimeoutMs: 2000,
    mqtt: { url: `mqtt://127.0.0.1:${brokerPort}`, baseTopic: BASE_TOPIC },
    token: TOKEN,
  };
  const bridge = new AutomationsBridge(config);
  bridge.on('error', () => {});
  bridge.on('connection-error', () => {});
  bridge.start();
  const server = createApp({ config, bridge, distDir });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    close: async () => {
      // The page holds an open event stream, and `server.close()` waits for every connection to
      // end on its own — which the stream never does. Killing the process is what an add-on update
      // does; destroying the sockets is the in-process equivalent.
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections?.();
      await closed;
      await bridge.stop();
    },
  };
}

/**
 * Hold the console's port while it is down and answer like the ingress that fronts it during an
 * add-on restart: every request gets a 502. A plain refused connection is retried by the browser's
 * own `EventSource`; a 502 fails it for good, so recovering from it requires the console to open
 * the stream itself.
 *
 * @param {number} port the port the console will take back
 * @returns {Promise<{close: () => Promise<void>}>} the responder handle
 */
async function startFailureResponder(port) {
  const server = createHttpServer((request, response) => {
    response.writeHead(502, { 'content-type': 'text/plain' });
    response.end('bad gateway');
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    close: async () => {
      const closed = new Promise((resolve) => server.close(resolve));
      server.closeAllConnections?.();
      await closed;
    },
  };
}

/**
 * @param {number} ms how long to wait
 * @returns {Promise<void>} resolves after the wait
 */
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * @param {import('playwright').Page} page the driven page
 * @param {string} text the text to look for
 * @returns {Promise<boolean>} whether the page body contains it
 */
async function pageHas(page, text) {
  return page.evaluate((needle) => document.body.innerText.includes(needle), text);
}

const results = [];

/**
 * @param {string} fact what was measured
 * @param {boolean} passed the outcome
 * @param {string} [detail] the evidence
 */
function record(fact, passed, detail = '') {
  results.push({ fact, passed, detail });
  console.log(`${passed ? 'PASS' : 'FAIL'}  ${fact}${detail ? ` — ${detail}` : ''}`);
}

async function main() {
  const { chromium } = await loadPlaywright();
  const configDir = await mkdtemp(path.join(os.tmpdir(), 'z2auto-restart-'));
  let broker;
  let consoleHandle;
  let failureResponder;
  let browser;

  try {
    broker = await startStubBroker();
    const port = await freePort();
    const origin = `http://127.0.0.1:${port}`;
    consoleHandle = await startConsole(broker.port, port, configDir);

    browser = await chromium.launch({ headless: true, channel: 'chrome' }).catch(async (error) => {
      try {
        return await chromium.launch({ headless: true });
      } catch {
        throw new Error(`no launchable browser: ${error.message}`);
      }
    });
    const page = await browser.newPage();
    // Every request the page makes, so a state read after the restart can be told from the first
    // load the page did before the outage.
    const requests = [];
    page.on('request', (request) => requests.push({ url: request.url(), at: Date.now() }));
    // The page's own event streams, recorded so a failure can name the source that reported it.
    await page.addInitScript(() => {
      const Native = window.EventSource;
      window.__streams = [];
      window.EventSource = class extends Native {
        constructor(url, init) {
          super(url, init);
          const entry = { url: String(url), events: [] };
          window.__streams.push(entry);
          this.addEventListener('open', () => entry.events.push(`open@${Date.now()}`));
          this.addEventListener('error', () => entry.events.push(`error@${Date.now()} readyState=${this.readyState}`));
        }
      };
    });
    await page.goto(origin, { waitUntil: 'domcontentloaded' });

    // 1. The console is up and the row is on screen.
    await page.waitForFunction((row) => document.body.innerText.includes(row), ROW, { timeout: 15_000 });
    record('a fresh page shows the automation row', true, ROW);

    // 2. The console process goes away under the open page — an add-on update, a Supervisor restart.
    // Its ingress keeps answering, and a 502 is what the page sees: the browser gives up on the
    // stream for good rather than retrying it.
    await consoleHandle.close();
    consoleHandle = undefined;
    failureResponder = await startFailureResponder(port);
    await wait(6000);
    const lost = await pageHas(page, ROW);
    record('the page keeps the row it already had while the console is down', lost, lost ? '' : 'rows vanished early');

    // 3. The console comes back on the same port, so the responder has to let go of it first.
    await failureResponder.close();
    failureResponder = undefined;
    const restartedAt = Date.now();
    consoleHandle = await startConsole(broker.port, port, configDir);

    // 4. Nothing touches the page. It has to find its own way back, and the only proof of that is a
    // row the page did not hold before the restart: the broker publishes one now, and only the
    // console's own re-read can carry it into the open page.
    await broker.publish(`${PREFIX}/state`, STATE_AFTER);
    let recovered = false;
    const deadline = Date.now() + RECOVERY_TIMEOUT_MS;
    while (Date.now() < deadline) {
      if (await pageHas(page, ROW_AFTER)) {
        recovered = true;
        break;
      }
      await wait(500);
    }
    record(
      "the restarted console's re-read reaches the page with no reload",
      recovered,
      recovered ? ROW_AFTER : 'the new row never arrived',
    );

    // The row can arrive on a state frame alone; the re-read the intent requires is the state body
    // being asked for again, which only the shell's `open` handler does.
    const reread = requests.filter((entry) => entry.at > restartedAt && entry.url.endsWith('/api/state'));
    record(
      'the restarted console asks for the state body again',
      reread.length > 0,
      reread.length > 0 ? `${reread.length} request(s) after the restart` : 'no api/state request after the restart',
    );

    const blamed = await pageHas(page, NOT_HEARD);
    record('the page never claims Zigbee2MQTT has not been heard from', !blamed, blamed ? 'the false sentence is on screen' : '');

    const connected = await page.evaluate(() => {
      const pill = document.querySelector('[data-testid="connection"]');
      return pill ? pill.textContent.trim() : '';
    });
    record('the connection pill says the broker is connected again', connected === 'broker connected', connected);

    // The banner is cleared by the same `open` event that triggers the re-read, so give the page a
    // moment to settle before judging it.
    let reconnecting = true;
    const bannerDeadline = Date.now() + 5000;
    while (Date.now() < bannerDeadline) {
      reconnecting = await pageHas(page, RECONNECTING);
      if (!reconnecting) break;
      await wait(200);
    }
    if (reconnecting) {
      const alerts = await page.evaluate(() => [...document.querySelectorAll('[role="alert"]')].map((node) => node.textContent.trim()));
      const streams = await page.evaluate(() => window.__streams);
      console.log('      banners on screen:', JSON.stringify(alerts));
      console.log('      streams:', JSON.stringify(streams, null, 2));
    }
    record('the reconnect banner is gone once the stream is back', !reconnecting, reconnecting ? 'banner still up' : '');
  } finally {
    await browser?.close();
    await consoleHandle?.close();
    await failureResponder?.close();
    await broker?.close();
    await rm(configDir, { recursive: true, force: true });
  }

  const failed = results.filter((result) => !result.passed);
  console.log(`\n${results.length - failed.length}/${results.length} facts passed`);
  if (failed.length > 0) process.exitCode = 1;
}

await main();
