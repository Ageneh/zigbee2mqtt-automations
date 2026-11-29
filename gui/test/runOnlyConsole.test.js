import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

// What a run-only console renders: Run stays live, every change is turned off, and Discovery says
// what this console does not do. A server render shows the real templates, so a control that is
// disabled here is disabled for the person holding the link.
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
    AutomationDetail: (await server.ssrLoadModule('/src/components/AutomationDetail.vue')).default,
    SceneList: (await server.ssrLoadModule('/src/components/SceneList.vue')).default,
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
 * Whether a button with this label carries the `disabled` attribute.
 *
 * @param {string} html rendered markup
 * @param {string} label the button's text
 * @returns {boolean} true when the button is disabled
 */
function disabled(html, label) {
  return new RegExp(`<button[^>]*\\bdisabled\\b[^>]*>\\s*${label}`).test(html);
}

describe('an automation on a run-only link', () => {
  it('offers Run and turns off every control that would change something', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Morning',
      summary: { active: true, definition: { trigger: [{ kind: 'time', time: '07:00' }] } },
      definition: { trigger: [{ kind: 'time', time: '07:00' }] },
      viewOnly: true,
      canRun: true,
      canMutate: false,
    });
    assert.ok(!disabled(html, 'Run now'), 'Run stays live');
    for (const label of ['Edit', 'Duplicate', 'Remove', 'Test']) {
      assert.ok(disabled(html, label), `${label} is off`);
    }
    assert.ok(disabled(html, 'Disable') || disabled(html, 'Enable'), 'the enable toggle is off');
    assert.doesNotMatch(html, /honour conditions/, 'a handed-over link cannot turn the guard off');
  });

  it('sends honour_conditions true unless an administrator unchecks it', async () => {
    // Run honours the automation's own conditions by default: a rule written to water only when the
    // soil is dry must not water because someone pressed Run. The box is the deliberate "run anyway",
    // and it is absent on a run-only link (asserted above).
    const source = await readFile(new URL('../src/components/AutomationDetail.vue', import.meta.url), 'utf8');
    assert.match(source, /const honourConditions = ref\(true\)/);
  });
});

describe('a scene on a run-only link', () => {
  it('offers Run and turns off New, Edit and Remove', async () => {
    const html = await render(components.SceneList, {
      scenes: ['Evening'],
      sceneSummaries: [{ name: 'Evening' }],
      discovery: {},
      // The row's Edit and Remove wait until the entries are known; a run-only console must show
      // them turned off rather than absent.
      entriesState: 'loaded',
      viewOnly: true,
      canRun: true,
      canMutate: false,
    });
    assert.ok(!disabled(html, 'Run'), 'Run stays live');
    for (const label of ['New scene', 'Edit', 'Remove']) {
      assert.ok(disabled(html, label), `${label} is off`);
    }
  });
});

describe('Discovery on a run-only link', () => {
  it('says in one line that this console manages automations and does not touch device state', async () => {
    const html = await render(components.DiscoveryPanel, { discovery: {}, automations: [], viewOnly: true });
    assert.match(html, /data-testid="discovery-scope"/);
    assert.match(html, /manages automations and scenes/);
    assert.match(html, /does not read or toggle device state/);
  });

  it('cannot open the pairing window', async () => {
    const html = await render(components.DiscoveryPanel, {
      discovery: { reachable: true, connected: true, permit_join: { active: false, stale: false } },
      automations: [],
      viewOnly: true,
    });
    assert.ok(disabled(html, 'Open pairing \\(4 min\\)'), 'pairing is off');
  });
});
