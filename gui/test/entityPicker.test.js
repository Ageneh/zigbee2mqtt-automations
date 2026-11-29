import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { entityGroups } from '../src/discoveryOptions.js';

// M3: the pickers can be empty while the extension is publishing. This renders the real picker
// through Vite's pipeline, so the note a person would read is the one asserted here.
let server;
let EntityPicker;

before(async () => {
  globalThis.document = { baseURI: 'http://localhost/' };
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  EntityPicker = (await server.ssrLoadModule('/src/components/EntityPicker.vue')).default;
});

after(async () => {
  await server?.close();
});

/**
 * @param {Record<string, unknown>} props component props
 * @returns {Promise<string>} the rendered markup
 */
function render(props) {
  return renderToString(createSSRApp({ render: () => h(EntityPicker, props) }));
}

describe('EntityPicker', () => {
  it('says why it is empty instead of showing a bare placeholder', async () => {
    const html = await render({ options: entityGroups({ reachable: true, devices: [], groups: [], config_entities: [] }) });
    const notice = html.slice(html.indexOf('data-testid="entity-picker-notice"'));
    assert.notEqual(notice, '', 'the notice is rendered');
    assert.match(notice, /Zigbee2MQTT is not reporting devices yet/);
    assert.doesNotMatch(html, /<optgroup/, 'a notice is not an option group');
    assert.match(html, /Type a name/, 'the manual escape hatch stays');
  });

  // W5: two devices can share a friendly name, and the rule stores the name alone. Both are shown,
  // neither can be chosen, and the note says how to get a rule that means one of them.
  it('shows both devices for a duplicated name and lets neither be chosen', async () => {
    const html = await render({
      options: entityGroups({
        reachable: true,
        devices: [
          { friendly_name: 'lamp_hall', model: 'LED1545G12', supported: true, disabled: false },
          { friendly_name: 'lamp_hall', model: 'TRADFRI bulb E27 WS', supported: true, disabled: false },
        ],
        groups: [],
        config_entities: [],
      }),
    });
    assert.match(html, /LED1545G12/);
    assert.match(html, /TRADFRI bulb E27 WS/);
    const options = html.match(/<option[^>]*value="lamp_hall"[^>]*>/g) ?? [];
    assert.equal(options.length, 2, 'both devices are listed');
    for (const option of options) assert.match(option, /disabled/, 'an ambiguous name cannot be picked');
    assert.match(html, /data-testid="entity-picker-ambiguous"/);
    assert.match(html, /matches more than one device/);
  });

  // F9: the note tells the person to type the address, so both candidates' addresses are on screen.
  it('shows each duplicate’s IEEE address beside the model', async () => {
    const html = await render({
      options: entityGroups({
        reachable: true,
        devices: [
          { friendly_name: 'lamp_hall', model: 'LED1545G12', ieee_address: '0x001', supported: true, disabled: false },
          { friendly_name: 'lamp_hall', model: 'TRADFRI bulb E27 WS', ieee_address: '0x003', supported: true, disabled: false },
        ],
        groups: [],
        config_entities: [],
      }),
    });
    assert.match(html, /0x001/);
    assert.match(html, /0x003/);
  });

  it('shows no notice when there is something to pick', async () => {
    const html = await render({
      options: entityGroups({
        reachable: true,
        devices: [{ friendly_name: 'Lamp', model: 'M', supported: true, disabled: false }],
        groups: [],
        config_entities: [],
      }),
    });
    assert.doesNotMatch(html, /entity-picker-notice/);
    assert.match(html, /<optgroup[^>]*label="Devices"/);
  });
});
