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
    assert.match(notice, /zigbee2mqtt is not reporting devices yet/);
    assert.doesNotMatch(html, /<optgroup/, 'a notice is not an option group');
    assert.match(html, /Type a name/, 'the manual escape hatch stays');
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
