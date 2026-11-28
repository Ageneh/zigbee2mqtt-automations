import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { formatTime } from '../src/format.js';

// The console's screens are rendered through Vite's own pipeline and Vue's server renderer, so
// these are the real components with their real templates — no jsdom, no second copy of the
// markup. What a server render cannot show is a click; the behaviour behind the clicks lives in
// definitionModel.js and is tested there.
let server;
let components;

before(async () => {
  // api.js resolves its request base from the document at module load; a server render needs the
  // same anchor. Nothing fetches, because onMounted does not run during a server render.
  globalThis.document = { baseURI: 'http://localhost/' };
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  components = {
    DiscoveryPanel: (await server.ssrLoadModule('/src/components/DiscoveryPanel.vue')).default,
  };
});

after(async () => {
  await server?.close();
});

/**
 * @param {import('vue').Component} component component to render
 * @param {Record<string, unknown>} props its props
 * @returns {Promise<string>} the rendered markup
 */
function render(component, props) {
  return renderToString(createSSRApp({ render: () => h(component, props) }));
}

/**
 * The rendered markup with the entities Vue escapes turned back into the characters a person sees,
 * so an assertion can quote the copy as it is written in the component.
 *
 * @param {string} html rendered markup
 * @returns {string} the same markup with text entities decoded
 */
function text(html) {
  return html.replaceAll('&#39;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&');
}

/**
 * A discovery model shaped like the backend's, with every field the panel reads.
 *
 * @param {object} [overrides] model fields to override
 * @returns {object} a reachable discovery model
 */
function model(overrides = {}) {
  return {
    reachable: true,
    connected: true,
    bridge_state: 'online',
    last_read: '2026-11-17T22:41:03.000Z',
    stale: false,
    stale_reason: null,
    rejections: [],
    devices: [],
    groups: [],
    scenes: [],
    config_devices: [],
    permit_join: { active: false, end: null, stale: false },
    ...overrides,
  };
}

describe('DiscoveryPanel', () => {
  // FIX-33: the inline style carried a literal fallback (#b26b00) that is not the token value, so a
  // missing custom property drew the wrong colour. The border belongs to a class now.
  it('marks the pairing panel apart with a class, not an inline literal', async () => {
    const html = await render(components.DiscoveryPanel, {});
    const at = html.indexOf('data-testid="pairing-panel"');
    assert.notEqual(at, -1, 'the pairing panel is rendered');
    const tag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
    assert.match(tag, /class="[^"]*\bfd-panel--warn\b/);
    assert.doesNotMatch(tag, /style=|#b26b00|var\(--fd-warn,/);
  });

  // M3: the panel's scene list is Zigbee2MQTT's own, not the scenes.yaml list the Scenes page
  // shows. A title that just says "Scenes 0" reads as "your scenes are gone".
  it('names the scene block as Zigbee2MQTT\'s own, not the automation scenes', async () => {
    const html = await render(components.DiscoveryPanel, { discovery: model() });
    assert.match(html, /Scenes in Zigbee2MQTT \(not usable in automations\)/);
    assert.match(html, /No scenes reported by Zigbee2MQTT\./);
  });

  // W10b: with z2m not answering the console holds no group or scene list, so "no groups reported"
  // states a fact about z2m it cannot know. The Devices section two blocks above already says what
  // it has and has not read; these two now do the same.
  it('says nothing was read from z2m, not that there are none, while z2m is not answering (W10b)', async () => {
    const html = text(await render(components.DiscoveryPanel, {
      discovery: model({ reachable: false, stale: true, stale_reason: 'bridge-down' }),
    }));
    assert.match(html, /No groups read from Zigbee2MQTT yet\./);
    assert.match(html, /No scenes read from Zigbee2MQTT yet\./);
    assert.doesNotMatch(html, /No groups reported\./);
    assert.doesNotMatch(html, /No scenes reported by Zigbee2MQTT\./);
  });

  it('still reports an empty live network as empty when z2m is answering (positive control)', async () => {
    const html = text(await render(components.DiscoveryPanel, { discovery: model({ reachable: true }) }));
    assert.match(html, /No groups reported\./);
    assert.match(html, /No scenes reported by Zigbee2MQTT\./);
    assert.doesNotMatch(html, /read from Zigbee2MQTT yet/);
  });

  // W10b: a window whose end is behind the clock is over. The pill stopped saying open, and the
  // two buttons follow it: Close is no longer offered for a window that cannot be closed.
  it('does not offer Close on a window whose end has passed (W10b)', async () => {
    const html = await render(components.DiscoveryPanel, {
      discovery: model({ permit_join: { active: true, end: Date.now() - 5_000, stale: false } }),
    });
    const close = html.slice(html.indexOf('data-testid="pairing-close"'));
    const open = html.slice(html.indexOf('data-testid="pairing-open"'));
    assert.match(close.slice(0, close.indexOf('>')), /disabled/);
    assert.doesNotMatch(open.slice(0, open.indexOf('>')), /disabled/);
    assert.match(html, /expired/);
  });

  it('offers Close and disables Open while a live window is counting down (positive control)', async () => {
    const html = await render(components.DiscoveryPanel, {
      discovery: model({ permit_join: { active: true, end: Date.now() + 240_000, stale: false } }),
    });
    const close = html.slice(html.indexOf('data-testid="pairing-close"'));
    const open = html.slice(html.indexOf('data-testid="pairing-open"'));
    assert.doesNotMatch(close.slice(0, close.indexOf('>')), /disabled/);
    assert.match(open.slice(0, open.indexOf('>')), /disabled/);
    assert.match(html, /\d{1,2}:\d{2} left/);
  });

  // WP-11: `1 members` is what a template, not a person, writes.
  it('pluralises the group member count at 0, 1 and 2', async () => {
    const html = await render(components.DiscoveryPanel, {
      discovery: model({
        groups: [
          { id: 1, friendly_name: 'Empty', members: [] },
          { id: 2, friendly_name: 'Solo', members: ['0x1'] },
          { id: 3, friendly_name: 'Pair', members: ['0x1', '0x2'] },
        ],
      }),
    });
    assert.match(html, /0 members/);
    assert.match(html, /1 member<|1 member\s/);
    assert.match(html, /2 members/);
    assert.doesNotMatch(html, /1 members/);
  });

  // WP-11: a device z2m recognises but cannot drive must not look like a working one.
  it('marks an unsupported device and a disabled one', async () => {
    const html = await render(components.DiscoveryPanel, {
      discovery: model({
        devices: [
          { friendly_name: 'Mystery', ieee_address: '0x1', model: 'M', supported: false, disabled: false, capabilities: {} },
          { friendly_name: 'Old lamp', ieee_address: '0x2', model: 'M', supported: true, disabled: true, capabilities: {} },
          { friendly_name: 'Lamp', ieee_address: '0x3', model: 'M', supported: true, disabled: false, capabilities: {} },
        ],
      }),
    });
    assert.match(html, /data-testid="device-unsupported"[^>]*>[\s\S]*?not supported by Zigbee2MQTT/);
    assert.match(html, /data-testid="device-disabled"/);
    const lamp = html.slice(html.indexOf('Lamp</strong>'));
    assert.doesNotMatch(lamp.slice(0, lamp.indexOf('</div>')), /not supported by Zigbee2MQTT|device-disabled/);
  });

  // WP-11: the panel held a raw ISO stamp and printed it. The formatter owns the shape.
  it('renders the last successful read through the time formatter', async () => {
    const read = '2026-11-17T22:41:03.000Z';
    const html = text(
      await render(components.DiscoveryPanel, {
        discovery: model({ reachable: false, stale: true, stale_reason: 'bridge-offline', last_read: read }),
      }),
    );
    assert.doesNotMatch(html, /2026-11-17T22:41:03\.000Z/);
    assert.ok(html.includes(formatTime(read)), 'the banner shows the formatted read time');
    assert.match(html, /Zigbee2MQTT isn't answering/);
  });

  // WP-11: the rejection banner names the payload and the time, not the parser exception and the
  // topic twice.
  it('says what could not be read, in the product\'s words', async () => {
    const html = text(
      await render(components.DiscoveryPanel, {
        discovery: model({
          reachable: false,
          stale: true,
          stale_reason: 'rejected-payload',
          rejections: [{ topic: 'bridge/devices', at: '2026-11-17T22:41:03.000Z', message: 'Unexpected token < in JSON' }],
        }),
      }),
    );
    assert.match(html, /Zigbee2MQTT sent data the console couldn't read/);
    assert.match(html, /\(devices, \d{1,2}:\d{2}\)/);
    assert.doesNotMatch(html, /Unexpected token/);
    assert.doesNotMatch(html, /bridge\/devices/);
  });

  // W2-14: after the window opens the person is holding the device and needs the procedure, not a
  // second description of the button that started it.
  it('tells the person what to do once the pairing window is open', async () => {
    const html = text(
      await render(components.DiscoveryPanel, {
        discovery: model({ permit_join: { active: true, end: Date.now() + 240_000, stale: false } }),
      }),
    );
    const guidance = html.slice(html.indexOf('data-testid="pairing-guidance"'));
    assert.match(guidance, /hold the device's pairing button until it blinks/);
    assert.match(guidance, /appear under Devices below/);
    assert.match(guidance, /closes on its own when the countdown ends/);
    assert.doesNotMatch(guidance, /Nothing happens until you press this/);
  });

  it('describes the button while the window is still closed', async () => {
    const html = text(
      await render(components.DiscoveryPanel, {
        discovery: model({ permit_join: { active: false, end: null, stale: false } }),
      }),
    );
    const guidance = html.slice(html.indexOf('data-testid="pairing-guidance"'));
    assert.match(guidance, /Opens Zigbee2MQTT's pairing window for four minutes/);
    assert.doesNotMatch(guidance, /hold the device's pairing button/);
  });

  // WP-11: the vocabulary is Zigbee2MQTT in copy; `broker` stays in the connection indicator only.
  it('calls it Zigbee2MQTT, not z2m', async () => {
    const html = await render(components.DiscoveryPanel, { discovery: model() });
    assert.match(html, /Zigbee2MQTT answering/);
    assert.match(html, /Zigbee2MQTT: online/);
    assert.doesNotMatch(html, /z2m/);
  });

  // W2-08: a banner that appears on its own has to be spoken, not only drawn. The rejection banner
  // is the console's error surface for data it could not read, so it is an alert like every other
  // error in the console.
  it('announces the rejection banner as an alert', async () => {
    const html = await render(components.DiscoveryPanel, {
      discovery: model({
        reachable: false,
        stale: true,
        stale_reason: 'rejected-payload',
        rejections: [{ topic: 'bridge/devices', at: '2026-11-17T22:41:03.000Z', message: 'Unexpected token < in JSON' }],
      }),
    });
    const at = html.indexOf('data-testid="discovery-rejections"');
    assert.notEqual(at, -1, 'the rejection banner is rendered');
    const tag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
    assert.match(tag, /role="alert"/);
  });

  // The request-error slot is filled by a failed action, which a server render cannot reach, so the
  // one attribute that matters is asserted on the template — the same way the table's markup is.
  it('announces a failed request in the error slot as an alert', () => {
    const source = readFileSync(new URL('../src/components/DiscoveryPanel.vue', import.meta.url), 'utf8');
    assert.match(source, /<div v-if="error" class="fd-error" role="alert">/);
  });

  // W2-08: the countdown advances every second, so it must not be what a live region says. The pill
  // is the region, its visible label is hidden from the accessibility tree, and the spoken text is
  // the state alone — no digits, so no tick is announced.
  it('announces the pairing window state, not the countdown', async () => {
    const html = await render(components.DiscoveryPanel, {
      discovery: model({ permit_join: { active: true, end: Date.now() + 240_000, stale: false } }),
    });
    const at = html.indexOf('data-testid="pairing-state"');
    assert.notEqual(at, -1, 'the pairing pill is rendered');
    const tag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
    assert.match(tag, /role="status"/);
    assert.match(html, /<span aria-hidden="true">\d{1,2}:\d{2} left<\/span>/);
    const spoken = html.match(/<span class="fd-sr-only">([^<]*)<\/span>/g).join('');
    assert.match(spoken, /Pairing window open\./);
    assert.doesNotMatch(spoken, /\d/);
  });
});

describe('DiscoveryPanel device usage', () => {
  const lamp = { friendly_name: 'lamp_hall', ieee_address: '0x1', model: 'M', supported: true, disabled: false, capabilities: {} };
  const motion = { friendly_name: 'motion_hall', ieee_address: '0x2', model: 'M', supported: true, disabled: false, capabilities: {} };

  /**
   * One device's usage row, by its position in the list. Devices render in the order they arrive,
   * so the nth usage row is the nth device's; scoping the assertion this way keeps one row's names
   * from satisfying another's.
   *
   * @param {string} html rendered panel
   * @param {number} index the device's position in the list
   * @returns {string} that device's usage row
   */
  function usageRow(html, index) {
    const rows = html.split('data-testid="device-automations"').slice(1);
    assert.ok(rows[index], `usage row ${index} is rendered`);
    return rows[index].slice(0, rows[index].indexOf('</div>'));
  }

  // The list names every automation that reads the device, not a bare count.
  it('names both automations that reference one device', async () => {
    const html = text(
      await render(components.DiscoveryPanel, {
        discovery: model({ devices: [lamp] }),
        automations: [
          { name: 'Hall light on motion', entities: ['motion_hall', 'lamp_hall'] },
          { name: 'Evening scene', entities: ['lamp_hall'] },
          { name: 'Porch at dusk', entities: ['porch_lamp'] },
        ],
      }),
    );
    const row = usageRow(html, 0);
    assert.match(row, /Hall light on motion/);
    assert.match(row, /Evening scene/);
    assert.doesNotMatch(row, /Porch at dusk/);
    assert.doesNotMatch(row, /not used by any automation/);
  });

  // An absence is a fact: a device nothing reads says so instead of showing an empty row.
  it('says plainly when no automation uses a device', async () => {
    const html = text(
      await render(components.DiscoveryPanel, {
        discovery: model({ devices: [lamp, motion] }),
        automations: [{ name: 'Evening scene', entities: ['lamp_hall'] }],
      }),
    );
    assert.match(usageRow(html, 1), /not used by any automation/);
    assert.doesNotMatch(usageRow(html, 0), /not used by any automation/);
  });

  // The mapping is read from the summaries on every render, so a changed `entities` list moves it
  // without a reload: the second render is the panel after the shell published the new state.
  it('moves the reference when the published entities change', async () => {
    const before = text(
      await render(components.DiscoveryPanel, {
        discovery: model({ devices: [lamp] }),
        automations: [{ name: 'Hall light on motion', entities: ['lamp_hall'] }],
      }),
    );
    assert.match(usageRow(before, 0), /Hall light on motion/);
    const after = text(
      await render(components.DiscoveryPanel, {
        discovery: model({ devices: [lamp] }),
        automations: [{ name: 'Hall light on motion', entities: ['motion_hall'] }],
      }),
    );
    const row = usageRow(after, 0);
    assert.doesNotMatch(row, /Hall light on motion/);
    assert.match(row, /not used by any automation/);
  });

  // Names go through the console's one display helper, so an engine name carrying a control
  // character cannot hide itself in the row.
  it('shows automation names through displayText', async () => {
    const html = await render(components.DiscoveryPanel, {
      discovery: model({ devices: [lamp] }),
      automations: [{ name: 'Hall\u0000light', entities: ['lamp_hall'] }],
    });
    assert.match(html, /Hall�light/);
    assert.doesNotMatch(html, /Hall\u0000light/);
  });
});
