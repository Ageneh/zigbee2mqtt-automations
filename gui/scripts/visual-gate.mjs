#!/usr/bin/env node
/**
 * Measure the built console in a real browser, instead of grepping its source.
 *
 * The gate starts a stub MQTT broker on loopback carrying plausible retained topics, serves the
 * built console from `gui/dist` on loopback, drives it at 390 px, and prints one PASS / FAIL /
 * PENDING line per fact. It exits non-zero when any fact fails.
 *
 * Facts
 *   1. A checked `.fd-check` paints a non-zero area.
 *   2. At 390 px, no table column is clipped without a visible replacement for its information.
 *   3. The humanised last error is present somewhere on the list at 390 px.
 *   4. Opening a detail by keyboard leaves the keyboard on the detail heading, closing the editor
 *      returns it to the "Edit" button, and going back returns it to the originating row.
 *   5. The Test and Run presses sit inside their own sections at 390 px, each with a painted area.
 *   6. The transient feedback the console really has is visible at 390 px, and the reload result
 *      covers none of the list's controls: the reload reply and the editor's refusal slot.
 *   7. With a twelve-row list the status strip is inside the viewport at 1280, 390 and 320 px, at
 *      the top of the list and with it scrolled to the end.
 *   8. At 390 px, every Discovery "Used by" pill stays inside its container and a long automation
 *      name is still reachable (wrapped, or carried in `title`).
 *   9. The reload toast enters on the arrival token (`--fd-med`), and `prefers-reduced-motion:
 *      reduce` collapses that entrance to 0.01 ms.
 *  10. At 390×844 and 320×800 the first automation row is inside the top half of the viewport, so
 *      a person holding the phone does not scroll before seeing the list.
 *  11. The status strip fits its viewport at 390 and 320 px: its scroll width is no wider than its
 *      client width, so no cell is cut off with nothing saying the strip scrolls.
 *  12. Every event automation reads one Next fire phrase, whether or not it has run.
 *  13. At 390 px the Schedule screen does not overflow horizontally.
 *  14. A rule with no scheduled fire is listed under "No scheduled fire" with its reason, and no
 *      fire card plots it at an hour.
 *  15. The Schedule screen's shared-device block states the number of rules it renders, for every
 *      device more than one rule names.
 *  16. At 390 px the Migration screen does not overflow horizontally.
 *  17. A refused-name group whose name carries a space or punctuation carries an accessible name:
 *      every id in its `aria-labelledby` resolves and carries the group's heading.
 *  18. With nothing refused, the Migration screen says so in one plain line.
 *  19. At 390 px every interactive control on the Schedule and Migration screens is at least
 *      44 by 44 px.
 *  20. A handed-over run-only link says it is view-only without costing the list its first row:
 *      at 320×800 the notice is on screen, the first automation row is still in the top half, and
 *      the grant is gone from the address bar.
 *
 * Fact 3 reports PENDING when the element it measures is not in the console yet. Every other fact
 * drives the controls that produce its elements, so it always has something to measure and can
 * always fail: a gate fact that can never fail is worse than no fact at all.
 *
 * Invocation (no new dependency; Playwright comes from the machine's npx cache)
 *
 *   cd gui
 *   npm run build
 *   node scripts/visual-gate.mjs
 *
 * The script needs `playwright` either resolvable from this package or present in an
 * `~/.npm/_npx/*` cache entry; it picks the newest cached install otherwise. It is deliberately
 * not part of `npm test`: it opens a browser and is invoked by hand per wave.
 *
 * It only ever talks to loopback and to the broker it starts itself.
 */
import { createRequire } from 'node:module';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateSync } from 'node:zlib';
import { Aedes } from 'aedes';
import mqtt from 'mqtt';
import { createApp } from '../server/app.js';
import { AutomationsBridge } from '../server/bridge.js';
import { entityLabel, humanise } from '../src/format.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const guiRoot = path.resolve(here, '..');
const distDir = path.join(guiRoot, 'dist');
const NARROW_VIEWPORT = { width: 390, height: 844 };

const GATE_TOKEN = 'visual-gate-token-0123456789';
const BASE_TOPIC = 'zigbee2mqtt';
const PREFIX = `${BASE_TOPIC}/automations`;

// A device list so the humanised error can resolve `#lamp_hall#` to a friendly name.
//
// Two of these mirror what the live house check found and every earlier fixture missed: a friendly
// name that names two devices, and a name carrying punctuation and non-ASCII text. Both travel into
// every surface the console builds from a name — the Discovery register, the entity label, the
// `#entity#` marker in a humanised error — so a name-based lookup is ambiguous here as it is at home.
// Exported so a product test can assert against the same facts the gate drives, instead of a copy
// that drifts from it.
export const DEVICES = [
  {
    ieee_address: '0x00158d0000000001',
    friendly_name: 'lamp_hall',
    type: 'Router',
    definition: { model: 'LED1545G12', vendor: 'IKEA', exposes: [{ type: 'light', features: [{ property: 'state' }] }] },
  },
  {
    ieee_address: '0x00158d0000000002',
    friendly_name: 'motion_hall',
    type: 'EndDevice',
    definition: { model: 'RTCGQ11LM', vendor: 'Xiaomi', exposes: [{ type: 'binary', property: 'occupancy' }] },
  },
  {
    // The duplicate: a second device named `lamp_hall`, a different physical bulb, so a lookup by
    // friendly name picks one of two and nothing says which.
    ieee_address: '0x00158d0000000003',
    friendly_name: 'lamp_hall',
    type: 'Router',
    definition: {
      model: 'TRADFRI bulb E27 WS',
      vendor: 'IKEA',
      exposes: [{ type: 'light', features: [{ property: 'state' }, { property: 'brightness' }] }],
    },
  },
  {
    // A name carrying punctuation and a non-ASCII character, as 531 real names do.
    ieee_address: '0x00158d0000000004',
    friendly_name: 'Küche & Flur (Licht)',
    type: 'Router',
    definition: {
      model: 'LCT015',
      vendor: 'Philips',
      exposes: [{ type: 'light', features: [{ property: 'state' }, { property: 'brightness' }, { property: 'color_temp' }] }],
    },
  },
];

// The retained bridge info the console reads. `permit_join` is not decoration: the server answers
// the Discovery panel's permit window from it, and without the key the panel can only report that
// pairing cannot be read. Exported so a lane serves the same facts the gate serves.
export const BRIDGE_INFO = { version: '2.0.0', permit_join: false };

const LAST_ERROR_MESSAGE = 'config validation error: action[0] payload_off is not a valid payload for #lamp_hall#';

// The definition the editor opens for a row. Only its shape matters: the stub answers validation
// itself, so the editor needs rows to build and nothing more. The clock is written HH:MM:SS, the
// form the editor itself saves, so an untouched editor compares equal to this and closes on Escape
// rather than asking whether to discard an edit nobody made.
const DEFINITION = {
  trigger: [{ time: '07:00:00' }],
  action: [{ entity: 'lamp_hall', payload: { state: 'ON' } }],
};

// What the stub answers a save with. A refusal is the editor's error slot, which fact 4 measures.
const SAVE_REFUSAL = 'The extension refused the write: “lamp_hall” is not in its device list.';

// The motion audit's G1 used a 107-character automation name; the Discovery "Used by" pill for it
// rendered 596 px wide inside a 390 px viewport and was clipped. This name is long enough to
// overflow a 390 px row without truncation, so fact 5 can tell a clipped pill from a contained one.
const LONG_AUTOMATION_NAME =
  'Bedroom ceiling light on motion after sunset, only while the hallway lamp is off and the house is empty';

// Plausible retained state: one row per fact the list can show, including the last error the
// humanisation check reads.
export const STATE = {
  loaded_at: '2026-11-17T06:00:00.000Z',
  automations: [
    {
      name: 'Hall light on motion',
      active: true,
      kind: 'event',
      next_fire: null,
      last_run: { at: '2026-11-17T07:12:00.000Z', outcome: 'ran' },
      last_error: null,
      entities: ['motion_hall', 'lamp_hall'],
    },
    {
      name: 'Evening scene',
      active: true,
      kind: 'time',
      next_fire: '2026-11-17T18:30:00.000Z',
      last_run: { at: '2026-11-16T18:30:04.000Z', outcome: 'ran' },
      last_error: { at: '2026-11-16T18:31:00.000Z', message: LAST_ERROR_MESSAGE },
      entities: ['lamp_hall'],
    },
    {
      // The long name fact 6 measures on the Discovery panel: it references lamp_hall, so it is the
      // "Used by" pill whose width the old CSS let run past its row. It replaces a short row rather
      // than adding one, so the list stays the twelve rows fact 5's status-strip check expects.
      name: LONG_AUTOMATION_NAME,
      active: false,
      kind: 'suncalc',
      next_fire: '2026-11-17T16:05:00.000Z',
      last_run: null,
      last_error: null,
      entities: ['lamp_hall'],
    },
    // Nine more rows, so the list is twelve long: fact 5 needs a list that does not fit the
    // viewport, which is the only state in which the status strip used to scroll off screen.
    {
      name: 'Hallway night light',
      active: true,
      kind: 'event',
      next_fire: null,
      last_run: { at: '2026-11-17T02:41:00.000Z', outcome: 'ran' },
      last_error: null,
      entities: ['motion_hall', 'lamp_hall'],
    },
    {
      name: 'Morning blinds',
      active: true,
      kind: 'time',
      next_fire: '2026-11-18T06:45:00.000Z',
      last_run: { at: '2026-11-17T06:45:00.000Z', outcome: 'ran' },
      last_error: null,
      entities: [],
    },
    {
      name: 'Away mode',
      active: false,
      kind: 'event',
      next_fire: null,
      last_run: { at: '2026-11-15T09:00:00.000Z', outcome: 'skipped' },
      last_error: null,
      entities: ['motion_hall'],
    },
    {
      name: 'Kitchen ceiling off at midnight',
      active: true,
      kind: 'time',
      next_fire: '2026-11-18T00:00:00.000Z',
      last_run: { at: '2026-11-17T00:00:01.000Z', outcome: 'ran' },
      last_error: null,
      entities: ['lamp_hall'],
    },
    {
      name: 'Porch light dusk to dawn',
      active: true,
      kind: 'suncalc',
      next_fire: '2026-11-17T16:20:00.000Z',
      last_run: { at: '2026-11-16T16:22:00.000Z', outcome: 'ran' },
      last_error: null,
      entities: ['lamp_hall'],
    },
    {
      name: 'Bathroom fan timer',
      active: true,
      kind: 'event',
      next_fire: null,
      last_run: { at: '2026-11-17T07:02:00.000Z', outcome: 'ran' },
      last_error: null,
      entities: [],
    },
    {
      name: 'Guest room lamp',
      active: false,
      kind: 'event',
      next_fire: null,
      last_run: null,
      last_error: null,
      entities: ['lamp_hall'],
    },
    {
      name: 'Weekend wake-up',
      active: true,
      kind: 'time',
      next_fire: '2026-11-22T08:30:00.000Z',
      last_run: { at: '2026-11-16T08:30:00.000Z', outcome: 'ran' },
      last_error: null,
      entities: ['lamp_hall'],
    },
    {
      name: 'Hall lamp off when nobody home',
      active: true,
      kind: 'event',
      next_fire: null,
      last_run: { at: '2026-11-17T11:14:00.000Z', outcome: 'ran' },
      last_error: null,
      entities: ['motion_hall', 'lamp_hall'],
    },
  ],
  // The state topic carries one summary per scene (`sceneSummaryFor`), not a card with entries.
  scenes: [{ name: 'Evening' }],
};

// The engine's `scenes` op answers a map of name to entries (`opScenes`). It is a different shape
// from the state topic above, and a lane that saves a scene reads it back through this one.
export const SCENES = { Evening: [] };

// The refusal sentences the engine publishes on a summary the extension could not load, copied
// from `ambiguousEntityIssue` in src/automations.ts. The first names the fixture's punctuated,
// non-ASCII device, so the Migration screen's group heading carries a space, an `&` and a `(` —
// the shape that used to leave the group unnamed.
const AMBIGUOUS_REFUSAL =
  'entity #Küche & Flur (Licht)# is ambiguous: 2 devices share that name (0x00158d0000000004 (LCT015), 0x00158d0000000005 (LCT015)); rename one or use its IEEE address';
const OTHER_REFUSAL = "trigger[0] is not a valid trigger: 'time' must be HH:MM or HH:MM:SS";

// The state the Migration facts measure: the same twelve automations, two of them refused, plus a
// scene refused for the same duplicated name so the group carries more than one item. It is a
// separate export rather than a change to STATE because the other facts count the twelve rows and
// read the list's own error slot; publishing this state only for the Migration facts keeps both.
export const MIGRATION_STATE = {
  automations: STATE.automations.map((automation) => {
    if (automation.name === 'Guest room lamp') {
      return { ...automation, load_error: { path: 'automations[9].trigger[0].entity', message: AMBIGUOUS_REFUSAL } };
    }
    if (automation.name === 'Bathroom fan timer') {
      return { ...automation, load_error: { path: 'automations[8].trigger[0]', message: OTHER_REFUSAL } };
    }
    return automation;
  }),
  scenes: [{ name: 'Evening', load_error: { path: 'scenes[0].actions[0].entity', message: AMBIGUOUS_REFUSAL } }],
};

// The stub's answers, by operation. Everything the gate drives is listed; the rest is a bare `ok`
// so an unvisited route cannot fail the gate by timeout.
export const ANSWERS = {
  reload: { status: 'ok', data: { automations: STATE.automations.length, scenes: STATE.scenes.length, errors: [] } },
  read: { status: 'ok', data: { hash: 'hash-evening-scene', definition: DEFINITION } },
  // The engine's own answer for the op, so a lane can read back the scene it saved.
  scenes: { status: 'ok', data: SCENES },
  // The history op answers with the list itself, not a wrapper: the detail page assigns it straight
  // to the array it renders.
  history: { status: 'ok', data: [] },
  validate: { status: 'ok', data: { valid: true } },
  save: { status: 'error', error: SAVE_REFUSAL },
  // The house's own state as the engine reports it. The console holds no live entity state of its
  // own; the Test answer is the one surface where a real entity's state reaches it, so the real
  // house's four missing facts land here too: an entity `unavailable`, one `unknown`, and a light
  // whose `brightness` is absent because it is off — an attribute that exists only in one state.
  //
  // The sentences are the engine's own at HEAD, copied from `evaluateEntityCondition` and
  // `evaluateTrigger` rather than paraphrased: a lane that tests against this fixture must test the
  // product's words, not a fixture's idea of them. The trigger detail carries its comparator
  // (`= "ON"`), and each condition says why it could not read the value.
  test: {
    status: 'ok',
    data: {
      trigger_match: false,
      triggers: [{ index: 0, kind: 'event', detail: 'lamp_hall.state = "unavailable" = "ON"' }],
      conditions: [
        { index: 0, result: false, detail: "event condition is false for entity #lamp_hall#: it is unavailable, so attribute 'state' could not be read" },
        { index: 1, result: false, detail: "event condition is false for entity #motion_hall#: it is unknown, so attribute 'occupancy' could not be read" },
        { index: 2, result: false, detail: "event condition is false for entity #Küche & Flur (Licht)#: it does not report attribute 'brightness' in its current state" },
      ],
    },
  },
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
  let entries = [];
  try {
    entries = await readdir(cacheRoot);
  } catch {
    throw new Error('playwright is not installed and no npx cache exists; run `npx playwright --version` once');
  }
  const candidates = [];
  for (const entry of entries) {
    const manifest = path.join(cacheRoot, entry, 'node_modules', 'playwright', 'package.json');
    try {
      const parsed = JSON.parse(await readFile(manifest, 'utf8'));
      candidates.push({ dir: path.join(cacheRoot, entry), version: parsed.version });
    } catch {
      // Not a playwright cache entry.
    }
  }
  if (candidates.length === 0) throw new Error('no cached playwright install found; run `npx playwright --version` once');
  candidates.sort((left, right) => compareVersions(right.version, left.version));
  const require = createRequire(path.join(candidates[0].dir, 'node_modules', 'playwright', 'package.json'));
  return require('playwright');
}

/**
 * Compare two dotted version strings.
 *
 * @param {string} left first version
 * @param {string} right second version
 * @returns {number} positive when left is newer
 */
function compareVersions(left, right) {
  const a = left.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const b = right.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const delta = (a[index] ?? 0) - (b[index] ?? 0);
    if (delta !== 0) return delta;
  }
  return 0;
}

/**
 * Decode a PNG buffer into raw channels. Enough of the format for a Chromium screenshot: 8-bit
 * RGB or RGBA, no interlacing.
 *
 * @param {Buffer} buffer PNG bytes
 * @returns {{width: number, height: number, channels: number, pixels: Uint8Array}} decoded image
 */
function decodePng(buffer) {
  if (buffer.readUInt32BE(0) !== 0x89504e47) throw new Error('not a PNG');
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const idat = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const data = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      const bitDepth = data[8];
      const colorType = data[9];
      if (bitDepth !== 8) throw new Error(`unsupported PNG bit depth ${bitDepth}`);
      channels = colorType === 6 ? 4 : colorType === 2 ? 3 : 0;
      if (channels === 0) throw new Error(`unsupported PNG colour type ${colorType}`);
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const pixels = new Uint8Array(stride * height);
  const previous = new Uint8Array(stride);
  for (let row = 0; row < height; row += 1) {
    const filter = raw[row * (stride + 1)];
    const line = raw.subarray(row * (stride + 1) + 1, (row + 1) * (stride + 1));
    const out = pixels.subarray(row * stride, (row + 1) * stride);
    for (let index = 0; index < stride; index += 1) {
      const left = index >= channels ? out[index - channels] : 0;
      const up = previous[index];
      const upLeft = index >= channels ? previous[index - channels] : 0;
      let value = line[index];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) {
        const estimate = left + up - upLeft;
        const pa = Math.abs(estimate - left);
        const pb = Math.abs(estimate - up);
        const pc = Math.abs(estimate - upLeft);
        value += pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft;
      }
      out[index] = value & 0xff;
    }
    previous.set(out);
  }
  return { width, height, channels, pixels };
}

/**
 * Count pixels that differ between two screenshots of the same region.
 *
 * @param {Buffer} first PNG bytes
 * @param {Buffer} second PNG bytes
 * @returns {number} differing pixel count
 */
function differingPixels(first, second) {
  const a = decodePng(first);
  const b = decodePng(second);
  if (a.width !== b.width || a.height !== b.height || a.channels !== b.channels) {
    throw new Error('screenshots have different dimensions');
  }
  let count = 0;
  for (let index = 0; index < a.pixels.length; index += a.channels) {
    const delta =
      Math.abs(a.pixels[index] - b.pixels[index]) +
      Math.abs(a.pixels[index + 1] - b.pixels[index + 1]) +
      Math.abs(a.pixels[index + 2] - b.pixels[index + 2]);
    if (delta > 24) count += 1;
  }
  return count;
}

/**
 * Start a stub broker on loopback and publish the retained topics the console reads.
 *
 * @returns {Promise<{port: number, close: () => Promise<void>}>} the broker handle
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
  await publish(`${BASE_TOPIC}/bridge/devices`, DEVICES);
  await publish(`${BASE_TOPIC}/bridge/groups`, []);
  await publish(`${BASE_TOPIC}/bridge/info`, BRIDGE_INFO);
  await publish(`${BASE_TOPIC}/bridge/state`, { state: 'online' });

  // Fact 4 presses the controls that produce transient feedback, so the stub answers the requests
  // behind them: a reload that succeeds, a read and a history the editor page needs, and a save
  // the extension refuses — the refusal is what lands in the editor's error slot.
  await client.subscribeAsync(`${PREFIX}/request/+`);
  client.on('message', (topic, payload) => {
    const op = topic.slice(`${PREFIX}/request/`.length);
    let transaction;
    try {
      transaction = JSON.parse(payload.toString()).transaction;
    } catch {
      return;
    }
    const answer = ANSWERS[op] ?? { status: 'ok', data: {} };
    client.publish(`${PREFIX}/response/${op}`, JSON.stringify({ ...answer, transaction }), { qos: 1 });
  });

  return {
    port,
    // The Migration facts measure a state the console has not read yet: a refusal exists only on
    // the summary the extension published, so the gate republishes the state topic and reloads.
    publish,
    close: async () => {
      await client.endAsync();
      await new Promise((resolve) => broker.close(resolve));
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/**
 * Start the console against the stub broker, serving the built frontend.
 *
 * @param {number} brokerPort stub broker port
 * @param {string} configDir throwaway config directory
 * @returns {Promise<{port: number, close: () => Promise<void>}>} the console handle
 */
async function startConsole(brokerPort, configDir) {
  const config = {
    port: 0,
    bind: '127.0.0.1',
    basePath: '',
    configDir,
    requestTimeoutMs: 2000,
    mqtt: { url: `mqtt://127.0.0.1:${brokerPort}`, baseTopic: BASE_TOPIC },
    // The gate presses Reload and Save, which the console refuses unless the caller is authorized.
    // The browser presents the same bearer token a script would.
    token: GATE_TOKEN,
  };
  const bridge = new AutomationsBridge(config);
  bridge.on('error', () => {});
  bridge.on('connection-error', () => {});
  bridge.start();
  const server = createApp({ config, bridge, distDir });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  return {
    port: server.address().port,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await bridge.stop();
    },
  };
}

/**
 * Fact 1: a checked `.fd-check` paints a non-zero area.
 *
 * Uses the first real `.fd-check` on the page when one exists; otherwise injects a probe carrying
 * the class, so the measurement is of the stylesheet the console actually ships.
 *
 * @param {import('playwright').Page} page driven page
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureCheckboxPaint(page) {
  const box = await page.evaluate(() => {
    const existing = Array.from(document.querySelectorAll('.fd-check')).find((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });
    let element = existing;
    let injected = false;
    if (!element) {
      element = document.createElement('input');
      element.type = 'checkbox';
      element.className = 'fd-check';
      element.id = 'visual-gate-probe';
      element.checked = true;
      Object.assign(element.style, { position: 'fixed', left: '8px', top: '8px', zIndex: '2147483647' });
      document.body.appendChild(element);
      injected = true;
    }
    element.checked = true;
    const rect = element.getBoundingClientRect();
    return {
      injected,
      x: Math.floor(rect.left) - 4,
      y: Math.floor(rect.top) - 4,
      width: Math.ceil(rect.width) + 8,
      height: Math.ceil(rect.height) + 8,
      found: !injected,
    };
  });
  const clip = {
    x: Math.max(0, box.x),
    y: Math.max(0, box.y),
    width: Math.max(1, box.width),
    height: Math.max(1, box.height),
  };
  const checkedShot = await page.screenshot({ clip });
  await page.evaluate(() => {
    const element = document.querySelector('#visual-gate-probe') ?? document.querySelector('.fd-check');
    if (element) element.checked = false;
  });
  const uncheckedShot = await page.screenshot({ clip });
  await page.evaluate(() => document.getElementById('visual-gate-probe')?.remove());
  const area = differingPixels(checkedShot, uncheckedShot);
  const source = box.found ? 'the console’s own .fd-check' : 'an injected .fd-check probe';
  return {
    pass: area > 0,
    detail: `${area} px change between checked and unchecked on ${source}`,
  };
}

/**
 * Fact 2: at 390 px, every table column is either displayed and reachable, or its information
 * appears somewhere visible in the row.
 *
 * @param {import('playwright').Page} page driven page
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureTableColumns(page) {
  const report = await page.evaluate(() => {
    const table = document.querySelector('[data-testid="automations"]');
    if (!table) return { missing: true };
    const headers = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent.trim());
    const rows = Array.from(table.querySelectorAll('tbody tr'));
    const failures = [];
    const normalise = (text) => text.replace(/\s+/g, ' ').trim();

    for (let column = 0; column < headers.length; column += 1) {
      for (const row of rows) {
        const cell = row.children[column];
        if (!cell) continue;
        const style = getComputedStyle(cell);
        const rect = cell.getBoundingClientRect();
        const visible = style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
        const text = normalise(cell.textContent);
        if (!text || text === '—') continue;

        if (visible) {
          const overflowX = getComputedStyle(cell).overflowX;
          const clipped = (overflowX === 'hidden' || overflowX === 'clip') && cell.scrollWidth > cell.clientWidth + 1;
          if (clipped) {
            failures.push({ column, header: headers[column], reason: 'content is clipped inside its cell' });
          }
          continue;
        }

        // The column is not displayed: its information must be readable elsewhere in the row.
        const visibleText = normalise(
          Array.from(row.querySelectorAll('*'))
            .filter((element) => {
              const elementStyle = getComputedStyle(element);
              const elementRect = element.getBoundingClientRect();
              return (
                elementStyle.display !== 'none' &&
                elementStyle.visibility !== 'hidden' &&
                elementRect.width > 0 &&
                elementRect.height > 0
              );
            })
            .map((element) => Array.from(element.childNodes).filter((node) => node.nodeType === 3).map((node) => node.textContent).join(' '))
            .join(' '),
        );
        if (!visibleText.includes(text)) {
          failures.push({
            column,
            header: headers[column],
            reason: `column is not displayed and “${text}” appears nowhere visible in the row`,
          });
        }
      }
    }
    return { failures, headers };
  });

  if (report.missing) return { pass: false, detail: 'the automations table is not on the page' };
  if (report.failures.length === 0) {
    return { pass: true, detail: `${report.headers.length} columns reachable or replaced at 390 px` };
  }
  const first = report.failures[0];
  const distinct = new Set(report.failures.map((failure) => failure.header));
  return {
    pass: false,
    detail: `${report.failures.length} clipped-or-missing cell(s) across ${distinct.size} column(s); first: “${first.header}” — ${first.reason}`,
  };
}

/**
 * Fact 3: the humanised last error is present somewhere visible on the list at 390 px.
 *
 * @param {import('playwright').Page} page driven page
 * @returns {Promise<{pass: boolean, pending?: boolean, detail: string}>} the measurement
 */
async function measureHumanisedError(page) {
  const expected = humanise(LAST_ERROR_MESSAGE, { devices: DEVICES });
  const report = await page.evaluate((wanted) => {
    const panel = document.querySelector('[data-testid="automations"]')?.closest('.fd-table-scroll') ?? document.body;
    const isVisible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const carriers = Array.from(panel.querySelectorAll('.fd-pill--crit, .fd-truncate, [data-testid="last-error"]'));
    const visibleCarriers = carriers.filter(isVisible);
    return {
      carriers: carriers.length,
      visibleCarriers: visibleCarriers.length,
      text: visibleCarriers.map((element) => element.textContent.replace(/\s+/g, ' ').trim()).join(' | '),
      wanted,
    };
  }, expected);

  if (report.carriers === 0) {
    return { pass: false, pending: true, detail: 'no last-error element in the list (humanised-error package in flight)' };
  }
  if (report.visibleCarriers === 0) {
    return {
      pass: false,
      pending: true,
      detail: 'last-error element exists but is not visible at 390 px (humanised-error package in flight)',
    };
  }
  if (report.text.includes(report.wanted)) {
    return { pass: true, detail: `visible error reads “${report.wanted}”` };
  }
  return {
    pass: false,
    detail: `visible error text does not contain the humanised form “${report.wanted}”`,
  };
}

/**
 * Fact 9: an event automation's Next fire cell says one phrase whether or not it has run. Before
 * this change the same row read "when triggered" until its first run and "not scheduled" after,
 * which framed an event trigger as something missing. The cell reads the trigger kind, so every
 * event row must say "on event" and none may carry the old wording.
 *
 * @param {import('playwright').Page} page driven page
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureEventNextFireWording(page) {
  const rows = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-testid="automations"] tbody tr')).map((row) => ({
      active: row.querySelectorAll('td')[1]?.textContent?.trim() ?? '',
      type: row.querySelectorAll('td')[2]?.textContent?.trim() ?? '',
      next: row.querySelectorAll('td')[3]?.textContent?.trim() ?? '',
    })),
  );
  // An inactive automation says "disabled" whatever its kind, which is a different fact and not
  // what this wording is about.
  const events = rows.filter((row) => row.type === 'event' && row.active.startsWith('active'));
  const right = events.filter((row) => row.next === 'on event');
  const wrong = events.filter((row) => /not scheduled|when triggered/.test(row.next));
  return {
    pass: events.length > 0 && wrong.length === 0 && right.length === events.length,
    detail: `${events.length} event row(s); ${right.length} read “on event”, ${wrong.length} carry the old wording`,
  };
}

/**
 * Every visible interactive control in the document, as a measurement. Shared by the touch-target
 * facts for both new screens: a control the shell draws while one of them is open is a control a
 * finger presses on that screen.
 *
 * @param {import('playwright').Page} page driven page
 * @param {string} screenLabel the lens button that opens the screen
 * @param {string} testId the screen section's `data-testid`
 * @returns {Promise<{present: boolean, controls: number, small: Array<{tag: string, text: string, width: number, height: number}>}>} the measurement
 */
async function measureInteractiveControls(page, screenLabel, testId) {
  await page.getByRole('button', { name: screenLabel }).click();
  await page.locator(`[data-testid="${testId}"]`).waitFor({ state: 'visible', timeout: 15_000 });
  return page.evaluate((id) => {
    const root = document.querySelector(`[data-testid="${id}"]`);
    if (!root) return { present: false, controls: 0, small: [] };
    const selector =
      'button, a[href], input, select, textarea, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="switch"]';
    const isVisible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const controls = Array.from(document.querySelectorAll(selector)).filter(isVisible);
    const small = controls
      .map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          text: (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 30) || element.getAttribute('aria-label') || '',
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        };
      })
      .filter((control) => control.width < 44 || control.height < 44);
    return { present: true, controls: controls.length, small };
  }, testId);
}

/**
 * The Schedule and Migration sections' horizontal fit at 390 px: neither the document nor the
 * section scrolls sideways, and no element inside the section reaches past the viewport.
 *
 * @param {import('playwright').Page} page driven page
 * @param {string} screenLabel the lens button that opens the screen
 * @param {string} testId the screen section's `data-testid`
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureNoHorizontalOverflow(page, screenLabel, testId) {
  await page.getByRole('button', { name: screenLabel }).click();
  await page.locator(`[data-testid="${testId}"]`).waitFor({ state: 'visible', timeout: 15_000 });
  const report = await page.evaluate((id) => {
    const root = document.querySelector(`[data-testid="${id}"]`);
    if (!root) return { missing: true };
    const viewport = window.innerWidth;
    const doc = document.scrollingElement ?? document.documentElement;
    const over = Array.from(root.querySelectorAll('*'))
      .filter((element) => {
        const style = getComputedStyle(element);
        if (style.display === 'none' || style.visibility === 'hidden') return false;
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.right > viewport + 1;
      })
      .map((element) => ({
        tag: element.tagName.toLowerCase(),
        text: (element.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 24),
        right: Math.round(element.getBoundingClientRect().right),
      }));
    return { viewport, docScroll: doc.scrollWidth, rootScroll: root.scrollWidth, rootClient: root.clientWidth, over };
  }, testId);
  if (report.missing) return { pass: false, detail: `the ${testId} screen is not on the page` };
  if (report.docScroll > report.viewport + 1) {
    return { pass: false, detail: `the document is ${report.docScroll} px wide in a ${report.viewport} px viewport` };
  }
  if (report.rootScroll > report.rootClient + 1) {
    return { pass: false, detail: `the ${testId} section is ${report.rootScroll} px wide in its ${report.rootClient} px box` };
  }
  if (report.over.length > 0) {
    const first = report.over[0];
    return { pass: false, detail: `${report.over.length} element(s) past the ${report.viewport} px viewport; first: ${first.tag} “${first.text}” ends at ${first.right} px` };
  }
  return { pass: true, detail: `${report.rootClient} px of content fits the ${report.viewport} px viewport with nothing past its edge` };
}

/**
 * The rules with no published next fire, as the schedule fixture declares them.
 *
 * @returns {Array<string>} their display names
 */
function unscheduledNames() {
  return STATE.automations.filter((automation) => !automation.next_fire).map((automation) => automation.name);
}

/**
 * The devices more than one fixture automation names, with how many name each. This is what the
 * Schedule screen's conflict block is supposed to say, measured against the same fixture the gate
 * serves rather than against a second copy of the counts.
 *
 * @returns {Map<string, number>} label to the number of rules naming it
 */
function sharedDeviceCounts() {
  const counts = new Map();
  for (const automation of STATE.automations) {
    for (const entity of automation.entities ?? []) {
      const label = entityLabel(entity, DEVICES);
      counts.set(label, (counts.get(label) ?? 0) + 1);
    }
  }
  return new Map([...counts].filter(([, count]) => count > 1));
}

/**
 * Fact: a rule with no scheduled fire is listed with its reason and never plotted at an hour.
 *
 * A rule with no `next_fire` has no time the console may show: the engine is the only thing that
 * schedules, so any clock beside such a rule would be invented. The screen must list it under "No
 * scheduled fire" with the short reason it already has, and no fire card may carry it.
 *
 * @param {import('playwright').Page} page driven page
 * @param {Array<string>} names the rules the fixture gives no next fire
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureUnscheduledRules(page, names) {
  await page.getByRole('button', { name: 'Schedule' }).click();
  await page.locator('[data-testid="schedule"]').waitFor({ state: 'visible', timeout: 15_000 });
  const report = await page.evaluate(() => {
    const normalise = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
    const fired = Array.from(document.querySelectorAll('[data-testid="schedule-fire"]')).map((card) => ({
      name: normalise(card.querySelector('.fd-schedule-fire__name')?.textContent),
      time: normalise(card.querySelector('.fd-schedule-fire__time')?.textContent),
    }));
    const restSection = document.querySelector('[data-testid="schedule"] section[aria-labelledby="schedule-rest-title"]');
    const listed = restSection
      ? Array.from(restSection.querySelectorAll('li')).map((row) => ({
          name: normalise(row.querySelector('.fd-schedule-fire__name')?.textContent),
          reason: normalise(row.querySelector('.fd-muted')?.textContent),
        }))
      : null;
    return { fired, listed };
  });
  if (report.listed === null) {
    return { pass: false, detail: 'the schedule has no “No scheduled fire” section for the rules without one' };
  }
  for (const name of names) {
    const rows = report.listed.filter((row) => row.name === name);
    if (rows.length === 0) return { pass: false, detail: `“${name}” has no scheduled fire and is not listed with the reason it has none` };
    if (rows.some((row) => row.reason === '')) return { pass: false, detail: `“${name}” is listed under “No scheduled fire” with no reason beside it` };
    const plotted = report.fired.filter((card) => card.name === name);
    if (plotted.length > 0) {
      return { pass: false, detail: `“${name}” has no scheduled fire but is plotted at “${plotted[0].time}”` };
    }
  }
  return {
    pass: true,
    detail: `all ${names.length} rule(s) without a scheduled fire are listed with their reason and none is plotted at an hour`,
  };
}

/**
 * Fact: the shared-device block says what it actually lists.
 *
 * The block's per-device line is a count ("N rules name this device"), and a count that disagrees
 * with the rules rendered under it is the screen lying about its own content. Measured against the
 * fixture: one card per device more than one rule names, its stated count equal to the rules it
 * renders and to the fixture's own count, and no card for a device only one rule names.
 *
 * @param {import('playwright').Page} page driven page
 * @param {Map<string, number>} expected label to the number of rules naming it
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureSharedDeviceCounts(page, expected) {
  await page.getByRole('button', { name: 'Schedule' }).click();
  await page.locator('[data-testid="schedule"]').waitFor({ state: 'visible', timeout: 15_000 });
  const report = await page.evaluate(() => {
    const normalise = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
    return Array.from(document.querySelectorAll('[data-testid="schedule-shared"]')).map((card) => {
      const label = normalise(card.querySelector('h3')?.textContent);
      const stated = normalise(card.querySelector('.fd-row .fd-muted')?.textContent);
      const statedCount = Number.parseInt(stated, 10);
      const rendered = card.querySelectorAll('ul li').length;
      return { label, stated, statedCount, rendered };
    });
  });
  const seen = new Set();
  for (const card of report) {
    seen.add(card.label);
    if (!expected.has(card.label)) {
      return { pass: false, detail: `the block lists “${card.label}”, which only one rule names` };
    }
    if (card.rendered !== expected.get(card.label)) {
      return { pass: false, detail: `“${card.label}” renders ${card.rendered} rule(s) but the fixture gives ${expected.get(card.label)}` };
    }
    if (!Number.isFinite(card.statedCount) || card.statedCount !== card.rendered) {
      return { pass: false, detail: `“${card.label}” says “${card.stated}” over ${card.rendered} rendered rule(s)` };
    }
  }
  const missing = [...expected.keys()].filter((label) => !seen.has(label));
  if (missing.length > 0) {
    return { pass: false, detail: `the block omits “${missing[0]}”, which ${expected.get(missing[0])} rules name` };
  }
  return {
    pass: true,
    detail: `${report.length} shared device(s), each stating the number of rules it renders`,
  };
}

/**
 * Fact: at 390 px a refused group whose name carries a space or punctuation carries an accessible
 * name that resolves to a real id.
 *
 * `aria-labelledby` is a space-separated list of ids, so binding it to the duplicated name
 * ("Küche & Flur (Licht)") splits it into four ids that do not exist and leaves the section
 * unnamed. The screen binds it to a position instead; this resolves every id and checks the text
 * that comes back is the group's own heading.
 *
 * @param {import('playwright').Page} page driven page
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureMigrationGroupNames(page) {
  await page.getByRole('button', { name: 'Migration' }).click();
  await page.locator('[data-testid="migration-group"]').first().waitFor({ state: 'visible', timeout: 15_000 });
  const report = await page.evaluate(() => {
    const normalise = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
    return Array.from(document.querySelectorAll('[data-testid="migration-group"]')).map((section) => {
      const labelledby = section.getAttribute('aria-labelledby') ?? '';
      const ids = labelledby.split(/\s+/).filter(Boolean);
      const resolved = ids.map((id) => document.getElementById(id));
      return {
        labelledby,
        ids,
        resolvedCount: resolved.filter(Boolean).length,
        resolvedAll: ids.length > 0 && resolved.every(Boolean),
        text: resolved.filter(Boolean).map((element) => normalise(element.textContent)).join(' '),
        heading: normalise(section.querySelector('h2')?.textContent),
      };
    });
  });
  if (report.length === 0) return { pass: false, detail: 'the Migration screen rendered no refused-name group' };
  const punctuated = report.filter((group) => /[\s&()[\],.;:'"!?]/.test(group.heading));
  if (punctuated.length === 0) {
    return { pass: false, detail: 'no refused-name group carries a name with a space or punctuation to measure' };
  }
  for (const group of report) {
    if (!group.resolvedAll) {
      return { pass: false, detail: `the group “${group.heading}” names ${group.ids.length} id(s) in aria-labelledby and only ${group.resolvedCount} resolve` };
    }
    const name = group.heading.replace(/[“”]/g, '').trim();
    if (!group.text.includes(name)) {
      return { pass: false, detail: `the group “${group.heading}” resolves to “${group.text}”, which does not carry its name` };
    }
  }
  return {
    pass: true,
    detail: `${report.length} group(s) resolve their aria-labelledby to a real id, including ${punctuated[0].heading}`,
  };
}

/**
 * Fact: with nothing refused, the Migration screen says so in one line rather than looking broken.
 *
 * @param {import('playwright').Page} page driven page
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureMigrationEmptyState(page) {
  await page.getByRole('button', { name: 'Migration' }).click();
  await page.locator('[data-testid="migration-empty"]').waitFor({ state: 'visible', timeout: 15_000 });
  const report = await page.evaluate(() => {
    const slots = Array.from(document.querySelectorAll('[data-testid="migration-empty"]'));
    const slot = slots[0];
    const style = slot ? getComputedStyle(slot) : null;
    const rect = slot?.getBoundingClientRect();
    return {
      slots: slots.length,
      text: (slot?.textContent ?? '').replace(/\s+/g, ' ').trim(),
      visible: Boolean(slot) && style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
      children: slot?.childElementCount ?? 0,
      groups: document.querySelectorAll('[data-testid="migration-group"]').length,
    };
  });
  if (report.slots !== 1) return { pass: false, detail: `the empty state is rendered ${report.slots} time(s), not once` };
  if (!report.visible) return { pass: false, detail: 'the empty state has no painted area at 390 px' };
  if (report.groups > 0) return { pass: false, detail: `the screen says nothing is refused while rendering ${report.groups} group(s)` };
  if (report.children > 0) return { pass: false, detail: 'the empty state is not one plain line of text' };
  if (report.text !== 'Nothing is refused. Every automation and scene the extension holds loaded.') {
    return { pass: false, detail: `the empty state reads “${report.text}”` };
  }
  return { pass: true, detail: `the empty state reads “${report.text}” as one plain line with no group rendered` };
}

/**
 * Fact 4: opening a detail by keyboard leaves the keyboard on the detail, closing the editor puts it
 * back on the "Edit" button that opened it, and going back puts it on the row that opened the detail.
 *
 * Both ends were `<body>` before this slice. Opening a detail removes the row link that had focus,
 * and entering edit mode disables the Edit button — a disabled control cannot hold focus — before the
 * dialog captures its opener. The way back is measured too: it is the other end of the same gesture,
 * and a list that re-mounts without restoring focus loses the keyboard just as thoroughly.
 *
 * @param {import('playwright').Page} page driven page
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureKeyboardFocus(page) {
  /**
   * @returns {Promise<{tag: string, text: string, name: string|null}>} the element that has focus
   */
  const active = () =>
    page.evaluate(() => {
      const element = document.activeElement;
      return {
        tag: element?.tagName ?? '',
        text: (element?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        label: element?.getAttribute?.('aria-label') ?? null,
      };
    });
  const short = (text) => text.slice(0, 40);

  // The row's own accessible name: the visible, sanitised text, which is what the detail's heading
  // shows as well. The real name is never published in the markup.
  const row = page.locator('[data-testid="automations"] tbody tr .fd-linkish').first();
  const opened = await row.getAttribute('aria-label');
  await row.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: opened, exact: true }).waitFor({ state: 'visible', timeout: 15_000 });

  const afterOpen = await active();
  if (afterOpen.tag !== 'H1' || afterOpen.text !== opened) {
    return {
      pass: false,
      detail: `opening “${opened}” by keyboard left focus on ${afterOpen.tag || 'nothing'} (“${short(afterOpen.text)}”), not the detail heading`,
    };
  }

  await page.getByRole('button', { name: 'Edit', exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.locator('.fd-scrim [role="dialog"]').waitFor({ state: 'visible', timeout: 15_000 });
  await page.keyboard.press('Escape');
  await page.locator('.fd-scrim').waitFor({ state: 'detached', timeout: 15_000 });

  const afterClose = await active();
  if (afterClose.tag !== 'BUTTON' || afterClose.text !== 'Edit') {
    return {
      pass: false,
      detail: `closing the editor left focus on ${afterClose.tag || 'nothing'} (“${short(afterClose.text)}”), not the Edit button`,
    };
  }

  await page.getByRole('button', { name: '← All automations' }).focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('[data-testid="automations"] tbody tr', { timeout: 15_000 });

  const afterBack = await active();
  if (afterBack.label !== opened) {
    return {
      pass: false,
      detail: `going back left focus on ${afterBack.tag || 'nothing'} (“${short(afterBack.text)}”), not the row for “${opened}”`,
    };
  }

  return {
    pass: true,
    detail: `keyboard open lands on the detail heading, closing the editor returns to “Edit”, and going back returns to the “${opened}” row`,
  };
}

/**
 * Fact 5: the Test and Run presses live inside their own sections, not only in the toolbar.
 *
 * At 390 px the toolbar is two screens above the panels, so a section that says "Press Test" with no
 * button of its own sends the reader scrolling. This opens a detail, finds each section's press,
 * and checks the button sits inside that section's box with a painted area.
 *
 * @param {import('playwright').Page} page driven page
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureSectionActions(page) {
  const sections = { 'test-panel': 'Test', 'run-panel': 'Run now' };
  await page.locator('[data-testid="automations"] tbody tr .fd-linkish').first().click();
  await page.getByRole('button', { name: '← All automations' }).waitFor({ state: 'visible', timeout: 15_000 });
  // The panels live behind the definition read, so the back button alone is too early.
  await page.locator('[data-testid="test-panel"]').waitFor({ state: 'visible', timeout: 15_000 });

  const measured = await page.evaluate((wanted) => {
    const result = {};
    for (const [testId, label] of Object.entries(wanted)) {
      const panel = document.querySelector(`[data-testid="${testId}"]`);
      if (!panel) {
        result[testId] = { panel: false };
        continue;
      }
      const button = Array.from(panel.querySelectorAll('button')).find(
        (candidate) => (candidate.textContent ?? '').replace(/\s+/g, ' ').trim() === label,
      );
      if (!button) {
        result[testId] = { panel: true, button: false };
        continue;
      }
      const panelRect = panel.getBoundingClientRect();
      const buttonRect = button.getBoundingClientRect();
      result[testId] = {
        panel: true,
        button: true,
        visible: buttonRect.width > 0 && buttonRect.height > 0,
        inside: buttonRect.top >= panelRect.top && buttonRect.bottom <= panelRect.bottom + 1,
      };
    }
    return result;
  }, sections);

  await page.getByRole('button', { name: '← All automations' }).click();
  await page.waitForSelector('[data-testid="automations"] tbody tr', { timeout: 15_000 });

  for (const [testId, label] of Object.entries(sections)) {
    const fact = measured[testId];
    if (!fact.panel) return { pass: false, detail: `the ${testId} section is not rendered on a detail` };
    if (!fact.button) return { pass: false, detail: `no “${label}” press is inside the ${testId} section` };
    if (!fact.visible) return { pass: false, detail: `the “${label}” press in the ${testId} section has no area` };
    if (!fact.inside) return { pass: false, detail: `the “${label}” press sits outside the ${testId} section's box` };
  }
  return { pass: true, detail: 'the Test and Run presses sit inside their own sections, each with a painted area' };
}

/**
 * Fact 6: the transient feedback the console really has is visible at 390 px, and the reload result
 * covers none of the list's controls.
 *
 * Both halves are driven, not waited for: the gate presses Reload and reads the reply, then opens an
 * automation, opens its editor and presses Save so the stub's refusal lands in the editor's error
 * slot. The reload result is an overlay, so it is the one that can hide a control; the editor's slot
 * lives inside a dialog and only has to be visible.
 *
 * @param {import('playwright').Page} page driven page
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureTransientFeedback(page) {
  await page.getByRole('button', { name: 'Reload from disk' }).click();
  await page.locator('[data-testid="reload-result"]').waitFor({ state: 'visible', timeout: 15_000 });

  const reload = await page.evaluate(() => {
    const toast = document.querySelector('[data-testid="reload-result"]');
    const table = document.querySelector('[data-testid="automations"]');
    const isVisible = (element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    if (!toast || !table) return { toast: false, table: Boolean(table) };
    const box = toast.getBoundingClientRect();
    // The list's interactive area is every control a person can press inside the table: the row
    // buttons that open an automation, and anything else focusable beside them.
    const controls = Array.from(table.querySelectorAll('button, a, input, select, textarea')).filter(isVisible);
    const covered = controls.filter((element) => {
      const control = element.getBoundingClientRect();
      const overlapX = Math.min(box.right, control.right) - Math.max(box.left, control.left);
      const overlapY = Math.min(box.bottom, control.bottom) - Math.max(box.top, control.top);
      return overlapX > 0 && overlapY > 0;
    });
    return {
      toast: isVisible(toast),
      table: true,
      text: toast.textContent.replace(/\s+/g, ' ').trim(),
      controls: controls.length,
      covered: covered.map((element) => element.textContent.replace(/\s+/g, ' ').trim().slice(0, 40)),
    };
  });

  if (!reload.table) return { pass: false, detail: 'the list is not on the page when the reload result appears' };
  if (!reload.toast) return { pass: false, detail: 'pressing Reload produced no visible reload result at 390 px' };
  if (reload.covered.length > 0) {
    return {
      pass: false,
      detail: `the reload result covers ${reload.covered.length} list control(s): ${reload.covered.join(', ')}`,
    };
  }

  await page.locator('[data-testid="automations"] tbody tr button').first().click();
  // The detail page reads the definition and its history before it settles, and every render
  // replaces its header buttons: wait for the definition panel so the click lands on a stable one.
  await page.getByRole('heading', { name: 'Definition' }).waitFor({ state: 'visible', timeout: 15_000 });
  await page.getByRole('button', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await page.locator('.fd-scrim .fd-error').waitFor({ state: 'visible', timeout: 15_000 });

  const editor = await page.evaluate(() => {
    const slot = document.querySelector('.fd-scrim .fd-error');
    if (!slot) return { present: false };
    const style = getComputedStyle(slot);
    const rect = slot.getBoundingClientRect();
    return {
      present: true,
      visible: style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
      text: slot.textContent.replace(/\s+/g, ' ').trim(),
    };
  });

  if (!editor.present) return { pass: false, detail: 'the refused save left no editor error slot' };
  if (!editor.visible) return { pass: false, detail: 'the editor error slot is not visible at 390 px' };

  return {
    pass: true,
    detail:
      `the reload result is visible (“${reload.text}”) and covers none of the list's ${reload.controls} control(s); ` +
      `the editor error slot is visible (“${editor.text.slice(0, 60)}”)`,
  };
}

/**
 * Fact 7: with the twelve-row list, the status strip is inside the viewport at every width.
 *
 * The long list is the state in which the strip used to sit below the fold: `top:1199` against a
 * 900 px viewport at 1280, `top:2696` against 800 at 390. It is measured at the top of the list
 * and again with the main column scrolled to its end, so a strip that only starts in view and
 * scrolls away still fails. The page is reloaded first: fact 4 leaves its editor open.
 *
 * @param {import('playwright').Page} page driven page
 * @param {string} baseUrl the console root
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureStatusStripVisibility(page, baseUrl) {
  const viewports = [
    { width: 1280, height: 900 },
    { width: 390, height: 800 },
    { width: 320, height: 800 },
  ];
  const failures = [];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="automations"] tbody tr', { timeout: 15_000 });
    const report = await page.evaluate(() => {
      const rows = document.querySelectorAll('[data-testid="automations"] tbody tr').length;
      const strip = document.querySelector('.fd-statusbar');
      const main = document.querySelector('.fd-main');
      if (!strip || !main) return { missing: true, rows };
      const atTop = strip.getBoundingClientRect().top;
      main.scrollTop = main.scrollHeight;
      const atEnd = strip.getBoundingClientRect().top;
      return { rows, atTop, atEnd, viewport: window.innerHeight };
    });
    const label = `${viewport.width}×${viewport.height}`;
    if (report.missing) {
      failures.push(`the status strip or the main column is missing at ${label}`);
      continue;
    }
    if (report.rows !== 12) {
      failures.push(`the list has ${report.rows} rows at ${label}, not the 12 the strip is measured against`);
      continue;
    }
    if (!(report.atTop >= 0 && report.atTop < report.viewport)) {
      failures.push(`the strip's top is ${Math.round(report.atTop)} px against a ${report.viewport} px viewport at ${label}, list at the top`);
    }
    if (!(report.atEnd >= 0 && report.atEnd < report.viewport)) {
      failures.push(`the strip's top is ${Math.round(report.atEnd)} px against a ${report.viewport} px viewport at ${label}, list scrolled to the end`);
    }
  }
  if (failures.length > 0) {
    return { pass: false, detail: `${failures.length} failure(s) with the 12-row list; first: ${failures[0]}` };
  }
  return {
    pass: true,
    detail: 'the status strip is inside the viewport at 1280×900, 390×800 and 320×800 with the 12-row list, at the top and scrolled to the end',
  };
}

/**
 * Fact 8: at 390 px, every Discovery "Used by" pill stays inside its container and a long
 * automation name is still reachable.
 *
 * The audit's G1: the pill for a long name rendered 596 px wide inside a 390 px viewport and was
 * silently clipped. This measures the real pills the Discovery panel renders for the stub's
 * automations, so a pill that overflows its row fails it, and a long name that is neither wrapped
 * nor carried in `title` fails it too.
 *
 * @param {import('playwright').Page} page driven page
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureDiscoveryPills(page) {
  // Fact 5 leaves the viewport at 320 px and the page at the list; restore the narrow phone width
  // this fact measures. Fact 5 also reloads the page, so any editor fact 4 opened is already gone.
  await page.setViewportSize(NARROW_VIEWPORT);
  await page.goto(page.url(), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="automations"] tbody tr', { timeout: 15_000 });
  await page.getByRole('button', { name: 'Discovery' }).click();
  await page.locator('[data-testid="device-automation"]').first().waitFor({ state: 'visible', timeout: 15_000 });

  const report = await page.evaluate((longName) => {
    const pills = Array.from(document.querySelectorAll('[data-testid="device-automation"]'));
    const measured = pills.map((pill) => {
      const container = pill.parentElement;
      const pillRect = pill.getBoundingClientRect();
      const containerRect = container.getBoundingClientRect();
      const style = getComputedStyle(pill);
      const text = pill.textContent.replace(/\s+/g, ' ').trim();
      return {
        text,
        inside: pillRect.right <= containerRect.right + 0.5 && pillRect.width <= containerRect.width + 0.5,
        // Reachable either by wrapping onto a second line, or by carrying the full text in `title`.
        reachable: pillRect.height > 22.5 || style.whiteSpace !== 'nowrap' || (pill.getAttribute('title') ?? '').trim() === text,
        right: Math.round(pillRect.right),
        containerRight: Math.round(containerRect.right),
        width: Math.round(pillRect.width),
        containerWidth: Math.round(containerRect.width),
      };
    });
    return {
      count: measured.length,
      overflowing: measured.filter((item) => !item.inside),
      unreachable: measured.filter((item) => !item.reachable),
      longPill: measured.find((item) => item.text === longName),
    };
  }, LONG_AUTOMATION_NAME);

  if (report.count === 0) return { pass: false, detail: 'the Discovery panel rendered no “Used by” pill to measure' };
  if (!report.longPill) {
    return { pass: false, detail: `no “Used by” pill carries the long name “${LONG_AUTOMATION_NAME.slice(0, 40)}…”` };
  }
  if (report.overflowing.length > 0) {
    const first = report.overflowing[0];
    return {
      pass: false,
      detail: `“${first.text.slice(0, 40)}…” runs ${first.width} px wide to right ${first.right}, past its ${first.containerWidth} px container ending at ${first.containerRight}`,
    };
  }
  if (report.unreachable.length > 0) {
    return {
      pass: false,
      detail: `“${report.unreachable[0].text.slice(0, 40)}…” is neither wrapped nor carries its full text in title`,
    };
  }
  return {
    pass: true,
    detail: `all ${report.count} “Used by” pill(s) sit inside their container at 390 px; the long name is reachable (${report.longPill.width} px, truncated with title)`,
  };
}

/**
 * Read a CSS time as milliseconds.
 *
 * @param {string} value a CSS time, e.g. `0.18s`, `180ms` or `1e-05s`
 * @returns {number} milliseconds, or NaN when the value is not a time
 */
function timeToMs(value) {
  const text = String(value).trim();
  const amount = Number.parseFloat(text);
  if (!Number.isFinite(amount)) return Number.NaN;
  if (text.endsWith('ms')) return amount;
  if (text.endsWith('s')) return amount * 1000;
  return Number.NaN;
}

/**
 * The duration part of a motion token, e.g. `180ms cubic-bezier(...)` → 180.
 *
 * @param {string} token the computed custom property value
 * @returns {number} milliseconds, or NaN when the token is not a time
 */
function tokenDurationMs(token) {
  const first = String(token).trim().split(/\s+/)[0] ?? '';
  return timeToMs(first);
}

/**
 * Read the reload toast's entrance animation and the arrival token it is meant to follow. Presses
 * Reload itself when no toast is up, so the measurement does not depend on what ran before it.
 *
 * @param {import('playwright').Page} page driven page
 * @returns {Promise<{name: string, duration: string, token: string}>} computed animation and token
 */
async function readToastEntrance(page) {
  if ((await page.locator('[data-testid="reload-result"]').count()) === 0) {
    await page.getByRole('button', { name: 'Reload from disk' }).click();
  }
  await page.locator('[data-testid="reload-result"]').waitFor({ state: 'visible', timeout: 15_000 });
  return page.evaluate(() => {
    const toast = document.querySelector('[data-testid="reload-result"]');
    const style = getComputedStyle(toast);
    const token = getComputedStyle(document.documentElement).getPropertyValue('--fd-med').trim();
    return { name: style.animationName, duration: style.animationDuration, token };
  });
}

/**
 * Fact 9: the reload toast enters on the arrival token, and reduced motion neutralises it.
 *
 * The toast used to appear instantly while every other surface changed over a motion token. This
 * measures the entrance against the token itself, then emulates `prefers-reduced-motion: reduce`
 * and proves the same animation collapses to 0.01 ms — the state change still lands, decoration
 * does not run.
 *
 * @param {import('playwright').Page} page driven page
 * @param {string} url the console's loopback URL
 * @returns {Promise<{pass: boolean, detail: string}>} the measurement
 */
async function measureToastEntrance(page, url) {
  // The facts before this one leave the page on Discovery at phone width; start again from the
  // list at the width this gate measures.
  await page.setViewportSize(NARROW_VIEWPORT);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('[data-testid="automations"] tbody tr', { timeout: 15_000 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  const normal = await readToastEntrance(page);
  const wanted = tokenDurationMs(normal.token);
  const measured = timeToMs(normal.duration);

  await page.locator('[data-testid="reload-result"]').getByRole('button', { name: 'Dismiss' }).click();
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await readToastEntrance(page);
  const reducedMs = timeToMs(reduced.duration);
  await page.emulateMedia({ reducedMotion: null });
  await page
    .locator('[data-testid="reload-result"]')
    .getByRole('button', { name: 'Dismiss' })
    .click({ timeout: 2000 })
    .catch(() => {});

  if (normal.name === 'none') return { pass: false, detail: 'the reload toast has no entrance animation' };
  if (!Number.isFinite(wanted)) {
    return { pass: false, detail: `the arrival token --fd-med does not name a duration (“${normal.token}”)` };
  }
  if (!Number.isFinite(measured) || Math.abs(measured - wanted) > 1) {
    return {
      pass: false,
      detail: `the toast enters over ${normal.duration}, not the arrival token’s ${wanted} ms`,
    };
  }
  if (!Number.isFinite(reducedMs) || reducedMs > 0.02) {
    return {
      pass: false,
      detail: `reduced motion still animates the toast (${reduced.duration}, expected 0.01 ms)`,
    };
  }
  return {
    pass: true,
    detail:
      `the toast enters over the arrival token --fd-med (${normal.name} ${normal.duration} = ${wanted} ms) ` +
      `and collapses to ${reduced.duration} under reduced motion`,
  };
}

/**
 * Measure the phone layout budget: where the first automation row sits, and whether the status
 * strip overflows its viewport.
 *
 * The row used to start 56 % down a 390×844 screen because the stats card sat above it and wrapped
 * its three figures onto two lines. The strip used to be 40 px wider than a 390 px viewport with no
 * indication that it scrolled. Both are measured at 390 and again at 320, the width the strip has
 * always been checked against.
 *
 * @param {import('playwright').Page} page driven page
 * @param {string} baseUrl the console root
 * @returns {Promise<{rows: Array<object>}>} one measurement per width
 */
async function measurePhoneBudget(page, baseUrl) {
  const viewports = [
    { width: 390, height: 844 },
    { width: 320, height: 800 },
  ];
  const rows = [];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="automations"] tbody tr', { timeout: 15_000 });
    rows.push(
      await page.evaluate(() => {
        const row = document.querySelector('[data-testid="automations"] tbody tr');
        const strip = document.querySelector('.fd-statusbar');
        const stats = document.querySelector('[data-testid="automation-stats"]');
        const rect = row.getBoundingClientRect();
        const statsStyle = stats ? getComputedStyle(stats) : null;
        return {
          width: window.innerWidth,
          height: window.innerHeight,
          rowTop: Math.round(rect.top),
          stripScrollW: strip.scrollWidth,
          stripClientW: strip.clientWidth,
          statsPresent: Boolean(stats) && statsStyle.display !== 'none',
        };
      }),
    );
  }
  return { rows };
}

/**
 * Fact 20: open the console through a run-only grant the administrator minted, and measure what a
 * person holding that link sees. The notice must be on screen before anything is pressed, the first
 * row must still be in the top half, and the token must be gone from the address bar.
 *
 * @param {import('playwright').Browser} browser launched browser
 * @param {string} baseUrl the console root
 * @returns {Promise<{pass: boolean, detail: string}>} the verdict
 */
async function measureRunOnlyConsole(browser, baseUrl) {
  const created = await fetch(`${baseUrl}api/grants`, {
    method: 'POST',
    headers: { authorization: `Bearer ${GATE_TOKEN}`, 'content-type': 'application/json' },
    body: '{}',
  });
  if (!created.ok) return { pass: false, detail: `the administrator's grant was refused with ${created.status}` };
  const { token } = await created.json();
  const page = await browser.newPage({ viewport: { width: 320, height: 800 } });
  try {
    await page.goto(`${baseUrl}?grant=${encodeURIComponent(token)}`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="run-only-pill"]', { timeout: 15_000 });
    await page.waitForSelector('[data-testid="automations"] tbody tr', { timeout: 15_000 });
    const measured = await page.evaluate(() => {
      const row = document.querySelector('[data-testid="automations"] tbody tr').getBoundingClientRect();
      const pill = document.querySelector('[data-testid="run-only-pill"]');
      return {
        text: `${pill.textContent.trim()} — ${pill.getAttribute('title')}`,
        rowTop: Math.round(row.top),
        height: window.innerHeight,
        address: `${window.location.pathname}${window.location.search}`,
      };
    });
    const keepsToken = measured.address.includes('grant');
    const placed = measured.rowTop >= 0 && measured.rowTop < measured.height / 2;
    return {
      pass: /View only/.test(measured.text) && placed && !keepsToken,
      detail: `the link reads “${measured.text}”; the first row starts at ${measured.rowTop} px of ${measured.height} at 320×800; the address bar ${keepsToken ? 'still carries' : 'no longer carries'} the grant`,
    };
  } finally {
    await page.close().catch(() => {});
  }
}

/**
 * Turn the phone-budget measurements into the two gate facts.
 *
 * @param {{rows: Array<{width: number, height: number, rowTop: number, stripScrollW: number, stripClientW: number, statsPresent: boolean}>}} budget measurements
 * @returns {{row: {pass: boolean, detail: string}, strip: {pass: boolean, detail: string}}} the two verdicts
 */
function phoneBudgetFacts(budget) {
  const label = (row) => `${row.width}×${row.height}`;
  const placed = budget.rows.filter((row) => !(row.rowTop >= 0 && row.rowTop < row.height / 2));
  const lost = budget.rows.filter((row) => !row.statsPresent);
  const fits = budget.rows.filter((row) => row.stripScrollW > row.stripClientW + 1);
  const measured = budget.rows.map((row) => `${label(row)}: first row at ${row.rowTop} px of ${row.height}`).join(', ');
  const widths = budget.rows
    .map((row) => `${label(row)}: ${row.stripScrollW} px content in ${row.stripClientW} px`)
    .join(', ');

  return {
    row: {
      pass: placed.length === 0 && lost.length === 0,
      detail:
        placed.length > 0
          ? `the first row starts at ${placed[0].rowTop} px, at or below the half-way mark of ${placed[0].height} px at ${label(placed[0])}`
          : lost.length > 0
            ? `the stats strip is not visible at ${label(lost[0])}, so its counts are unreachable`
            : `${measured}`,
    },
    strip: {
      pass: fits.length === 0,
      detail:
        fits.length > 0
          ? `the strip is ${fits[0].stripScrollW - fits[0].stripClientW} px wider than its viewport at ${label(fits[0])}`
          : `${widths}`,
    },
  };
}

/**
 * Print one line per fact and decide the exit code.
 *
 * @param {Array<{name: string, result: {pass: boolean, pending?: boolean, detail: string}}>} facts measured facts
 * @returns {number} process exit code
 */
function report(facts) {
  let failed = 0;
  for (const [index, fact] of facts.entries()) {
    const verdict = fact.result.pending ? 'PENDING' : fact.result.pass ? 'PASS' : 'FAIL';
    if (verdict === 'FAIL') failed += 1;
    console.log(`${verdict} fact ${index + 1}: ${fact.name} — ${fact.result.detail}`);
  }
  return failed === 0 ? 0 : 1;
}

/**
 * Launch a Chromium build that exists on this machine: the installed Chrome first, then whatever
 * the resolved Playwright ships, so the gate does not need a browser download.
 *
 * @param {typeof import('playwright').chromium} chromium playwright's chromium driver
 * @returns {Promise<import('playwright').Browser>} the launched browser
 */
async function launchBrowser(chromium) {
  try {
    return await chromium.launch({ headless: true, channel: 'chrome' });
  } catch (error) {
    try {
      return await chromium.launch({ headless: true });
    } catch {
      throw new Error(`no launchable browser: ${error.message}`);
    }
  }
}

async function main() {
  await readFile(path.join(distDir, 'index.html')).catch(() => {
    throw new Error(`no built frontend at ${distDir}; run \`npm run build\` in gui/ first`);
  });
  const { chromium } = await loadPlaywright();
  const configDir = await mkdtemp(path.join(os.tmpdir(), 'visual-gate-'));
  let broker;
  let consoleApp;
  let browser;
  try {
    broker = await startStubBroker();
    consoleApp = await startConsole(broker.port, configDir);
    browser = await launchBrowser(chromium);
    const page = await browser.newPage({ viewport: NARROW_VIEWPORT, extraHTTPHeaders: { authorization: `Bearer ${GATE_TOKEN}` } });
    page.setDefaultTimeout(15_000);
    const baseUrl = `http://127.0.0.1:${consoleApp.port}/`;
    await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('[data-testid="automations"] tbody tr', { timeout: 15_000 });

    const budget = phoneBudgetFacts(await measurePhoneBudget(page, baseUrl));

    const facts = [
      { name: 'a checked .fd-check paints a non-zero area', result: await measureCheckboxPaint(page) },
      { name: 'at 390 px no table column is clipped without a visible replacement', result: await measureTableColumns(page) },
      { name: 'the humanised last error is present on the list at 390 px', result: await measureHumanisedError(page) },
      {
        name: 'a keyboard open, editor close and back each land focus on a real element',
        result: await measureKeyboardFocus(page),
      },
      {
        name: 'the Test and Run presses sit inside their own sections at 390 px',
        result: await measureSectionActions(page),
      },
      {
        name: 'the transient feedback is visible and the reload result covers no list control',
        result: await measureTransientFeedback(page),
      },
      {
        name: 'with a 12-row list the status strip is inside the viewport at 1280, 390 and 320 px',
        result: await measureStatusStripVisibility(page, baseUrl),
      },
      {
        name: 'at 390 px every Discovery “Used by” pill stays inside its container and the long name is reachable',
        result: await measureDiscoveryPills(page),
      },
      {
        name: 'the reload toast enters on the arrival token and reduced motion neutralises it',
        result: await measureToastEntrance(page, baseUrl),
      },
      {
        name: 'at 390×844 and 320×800 the first automation row is in the top half of the viewport',
        result: budget.row,
      },
      {
        name: 'the status strip fits its viewport at 390 and 320 px with no horizontal overflow',
        result: budget.strip,
      },
      {
        name: 'every event automation reads one Next fire phrase, whether or not it has run',
        result: await measureEventNextFireWording(page),
      },
      {
        name: 'at 390 px the Schedule screen does not overflow horizontally',
        result: await measureNoHorizontalOverflow(page, 'Schedule', 'schedule'),
      },
      {
        name: 'a rule with no scheduled fire is listed with its reason and never plotted at an hour',
        result: await measureUnscheduledRules(page, unscheduledNames()),
      },
      {
        name: 'the shared-device block states the number of rules it renders',
        result: await measureSharedDeviceCounts(page, sharedDeviceCounts()),
      },
      // The Migration facts need a refusal, which exists only on the summary the extension
      // published: republish the state with two refusals, then put the clean state back.
      {
        name: 'at 390 px the Migration screen does not overflow horizontally',
        result: await (async () => {
          await broker.publish(`${PREFIX}/state`, MIGRATION_STATE);
          await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
          return measureNoHorizontalOverflow(page, 'Migration', 'migration');
        })(),
      },
      {
        name: 'a refused-name group whose name carries a space or punctuation carries a resolving accessible name',
        result: await measureMigrationGroupNames(page),
      },
      {
        name: 'with nothing refused the Migration screen says so in one plain line',
        result: await (async () => {
          await broker.publish(`${PREFIX}/state`, STATE);
          await page.goto(baseUrl, { waitUntil: 'domcontentloaded' });
          return measureMigrationEmptyState(page);
        })(),
      },
      {
        name: 'at 390 px every interactive control on the Schedule and Migration screens is at least 44 by 44 px',
        result: await (async () => {
          const schedule = await measureInteractiveControls(page, 'Schedule', 'schedule');
          const migration = await measureInteractiveControls(page, 'Migration', 'migration');
          const missing = [schedule, migration].find((measured) => !measured.present);
          if (missing) return { pass: false, detail: 'one of the two screens is not on the page' };
          const small = [
            ...schedule.small.map((control) => `Schedule: ${control.tag} “${control.text}” ${control.width}×${control.height}`),
            ...migration.small.map((control) => `Migration: ${control.tag} “${control.text}” ${control.width}×${control.height}`),
          ];
          if (small.length > 0) {
            return { pass: false, detail: `${small.length} control(s) under 44×44 px; first: ${small[0]}` };
          }
          return {
            pass: true,
            detail: `${schedule.controls} control(s) on Schedule and ${migration.controls} on Migration all reach 44×44 px`,
          };
        })(),
      },
      {
        name: 'a run-only link states it is view-only without costing the list its first row',
        result: await measureRunOnlyConsole(browser, baseUrl),
      },
    ];
    process.exitCode = report(facts);
  } finally {
    await browser?.close().catch(() => {});
    await consoleApp?.close().catch(() => {});
    await broker?.close().catch(() => {});
    await rm(configDir, { recursive: true, force: true }).catch(() => {});
  }
}

// Run only as a script. A product test imports the fixture above to assert against the same facts,
// and importing this module must not start a browser.
if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`visual-gate: ${error.message}`);
    process.exitCode = 2;
  });
}
