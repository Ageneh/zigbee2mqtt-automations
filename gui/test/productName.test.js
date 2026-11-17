import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { entityGroups, entityGroupsNotice } from '../src/discoveryOptions.js';
import { listStateText } from '../src/shellState.js';

// The captain's copy decision: the product is `Zigbee2MQTT` wherever the interface names it.
// `broker` stays where it means the MQTT broker, and a topic keeps its lowercase spelling because
// a topic is a wire value, not a product mention. Everything a person reads must pass this file.

let server;
let components;

before(async () => {
  globalThis.document = { baseURI: 'http://localhost/' };
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  components = {
    AutomationList: (await server.ssrLoadModule('/src/components/AutomationList.vue')).default,
    DiscoveryPanel: (await server.ssrLoadModule('/src/components/DiscoveryPanel.vue')).default,
    EntityPicker: (await server.ssrLoadModule('/src/components/EntityPicker.vue')).default,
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
 * The rendered markup with the entities Vue escapes turned back into the characters a person sees.
 *
 * @param {string} html rendered markup
 * @returns {string} the same markup with text entities decoded
 */
function text(html) {
  return html
    .replace(/<!--[\s\S]*?-->/g, '')
    .replaceAll('&#39;', "'")
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');
}

/**
 * The copy with topic paths removed, so a lowercase `zigbee2mqtt/automations` is not mistaken for a
 * product mention. A topic is out of scope; a product mention is not.
 *
 * @param {string} copy user-facing text
 * @returns {string} the same text with every topic path replaced
 */
function withoutTopics(copy) {
  return copy
    .replace(/zigbee2mqtt\/[\w/.-]*/g, '<topic>')
    .replace(/[\w-]+\/zigbee2mqtt\b/g, '<topic>');
}

/**
 * Asserts one string never names the product as `z2m` or in lowercase.
 *
 * @param {string} copy user-facing text
 * @param {string} where which surface produced it
 */
function assertProductName(copy, where) {
  const stripped = withoutTopics(copy);
  assert.doesNotMatch(stripped, /z2m/i, `${where}: no z2m in user-facing copy`);
  assert.doesNotMatch(stripped, /zigbee2mqtt/, `${where}: the product is spelled Zigbee2MQTT`);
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

describe('product name in user-facing copy', () => {
  it('names the product Zigbee2MQTT in the shell list state', () => {
    const cases = [
      ['waiting, Zigbee2MQTT answering', listStateText('waiting', { reachable: true, deviceCount: 3 })],
      ['waiting, Zigbee2MQTT silent', listStateText('waiting', { reachable: false })],
      ['waiting, unknown', listStateText('waiting')],
      // The stale sentence names the root topic the extension publishes on, and a topic is a wire
      // value, not a product mention, so it keeps its configured spelling.
      ['stale', listStateText('stale', { baseTopic: 'home/zigbee2mqtt' })],
    ];
    for (const [where, copy] of cases) {
      if (copy === undefined) continue;
      assertProductName(copy, where);
    }
    assert.match(listStateText('waiting', { reachable: true, deviceCount: 3 }), /Zigbee2MQTT is answering/);
  });

  it('names the product Zigbee2MQTT in every entity-group notice', () => {
    const discoveries = [
      ['no model', undefined],
      ['unreachable', model({ reachable: false })],
      ['unnamed devices', model({ devices: [{ friendly_name: '', model: 'TS011F' }] })],
      ['nothing reported', model({ devices: [] })],
    ];
    for (const [where, discovery] of discoveries) {
      assertProductName(entityGroupsNotice(discovery), `notice: ${where}`);
    }
    assert.match(entityGroupsNotice(undefined), /^Zigbee2MQTT has not reported anything yet\./);
  });

  it('names the product Zigbee2MQTT in the picker hints and fallback group label', () => {
    const groups = entityGroups(
      model({
        devices: [{ friendly_name: 'lamp', supported: false }],
        config_entities: ['ghost'],
      }),
    );
    const copy = JSON.stringify(groups);
    assertProductName(copy, 'entity groups');
    assert.match(copy, /not supported by Zigbee2MQTT/);

    const offline = entityGroups(model({ reachable: false, devices: [], config_entities: ['ghost'] }));
    assertProductName(JSON.stringify(offline), 'entity groups, unreachable');
    assert.match(JSON.stringify(offline), /From config file \(Zigbee2MQTT not reachable\)/);
  });

  it('names the product Zigbee2MQTT in the rendered DiscoveryPanel', async () => {
    const html = text(
      await render(components.DiscoveryPanel, {
        discovery: model({
          devices: [{ friendly_name: 'lamp', supported: false }],
          rejections: [{ topic: 'bridge/devices', at: '2026-11-17T22:41:03.000Z', message: 'Unexpected token < in JSON' }],
        }),
      }),
    );
    assertProductName(html, 'DiscoveryPanel');
    assert.match(html, /Zigbee2MQTT answering/);
  });

  it('names the product Zigbee2MQTT in the rendered AutomationList', async () => {
    const html = text(await render(components.AutomationList, { listState: 'offline' }));
    assertProductName(html, 'AutomationList');
  });

  it('names the product Zigbee2MQTT in the rendered EntityPicker notice', async () => {
    const options = entityGroups(model({ devices: [{ friendly_name: '', model: 'TS011F' }] }));
    const html = text(await render(components.EntityPicker, { options }));
    assertProductName(html, 'EntityPicker');
  });
});
