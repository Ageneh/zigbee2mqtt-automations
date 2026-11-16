import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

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
    AutomationDetail: (await server.ssrLoadModule('/src/components/AutomationDetail.vue')).default,
    AutomationList: (await server.ssrLoadModule('/src/components/AutomationList.vue')).default,
    DefinitionEditor: (await server.ssrLoadModule('/src/components/DefinitionEditor.vue')).default,
    DiscoveryPanel: (await server.ssrLoadModule('/src/components/DiscoveryPanel.vue')).default,
    SceneList: (await server.ssrLoadModule('/src/components/SceneList.vue')).default,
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

const DEFINITION = {
  trigger: [{ entity: ['lamp', 'strip'], for: 30 }],
  action: [{ entity: 'lamp', payload: 'toggle' }],
};

/**
 * @param {string} html rendered markup
 * @returns {{labels: number, controls: number}} accessible-name bookkeeping
 */
function labelCoverage(html) {
  return {
    labels: (html.match(/<label[\s>]/g) ?? []).length,
    controls: (html.match(/<(input|select|textarea)[\s>]/g) ?? []).length,
  };
}

describe('DefinitionEditor', () => {
  it('shows an entity array as one comma-separated list (FIX-03)', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: DEFINITION });
    assert.match(html, /value="lamp, strip"/);
  });

  it('offers latitude, longitude and elevation as number inputs (FIX-10)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ time: 'sunset', latitude: 52.5, longitude: 13.4 }], action: [{ entity: 'lamp', payload: 'toggle' }] },
    });
    assert.match(html, /type="number"[^>]*value="52\.5"|value="52\.5"[^>]*type="number"/);
    assert.match(html, /latitude/);
    assert.match(html, /elevation/);
  });

  it('offers the scenes.yaml names and not z2m scenes (FIX-04)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: DEFINITION,
      sceneNames: ['evening'],
      discovery: { scenes: [{ name: 'z2m-scene' }], devices: [] },
    });
    assert.match(html, /<option value="evening"/);
    assert.doesNotMatch(html, /z2m-scene/);
  });

  it('renders a refused save inside the dialog, as an alert (FIX-09)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: DEFINITION,
      error: 'validation failed: trigger.entity: entity not found',
    });
    const dialog = html.slice(html.indexOf('class="fd-dialog"'));
    assert.match(dialog, /role="alert"/);
    assert.match(dialog, /entity not found/);
  });

  it('disables the save button while a save is in flight (FIX-32)', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: DEFINITION, saving: true });
    assert.match(html, /<button[^>]*disabled[^>]*>Validate and save<\/button>/);
  });

  it('is a modal dialog whose title it is labelled by (FIX-30)', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: DEFINITION });
    assert.match(html, /role="dialog"/);
    assert.match(html, /aria-modal="true"/);
    assert.match(html, /aria-labelledby="fd-editor-title"/);
    assert.match(html, /id="fd-editor-title"/);
  });

  it('gives every control an accessible name (FIX-30)', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: DEFINITION });
    const { labels, controls } = labelCoverage(html);
    assert.ok(controls > 0);
    assert.ok(labels >= controls, `${labels} labels for ${controls} controls`);
  });

  it('opens in create mode with an editable name (FIX-29)', async () => {
    const html = await render(components.DefinitionEditor, { name: '', definition: { trigger: [{}], action: [{}] } });
    assert.match(html, /New automation/);
    assert.doesNotMatch(html, /<input[^>]*value="[^"]+"[^>]*disabled/);
  });
});

describe('AutomationList', () => {
  it('offers a way to create an automation (FIX-29)', async () => {
    const html = await render(components.AutomationList, { automations: [], loaded: true });
    assert.match(html, />New automation</);
  });

  it('opens an automation from a real button (FIX-30)', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ name: 'evening lights', active: true, kind: 'event' }],
      loaded: true,
    });
    assert.match(html, /<button class="fd-linkish"[^>]*>evening lights<\/button>/);
  });

  it('separates not-connected, loading and genuinely empty (FIX-31)', async () => {
    const offline = await render(components.AutomationList, { automations: [], loaded: false, connected: false });
    assert.match(offline, /not connected to the broker/);
    const loading = await render(components.AutomationList, { automations: [], loaded: false, connected: true });
    assert.match(loading, /Loading automations/);
    const empty = await render(components.AutomationList, { automations: [], loaded: true, connected: true });
    assert.match(empty, /no automation yet/);
  });

  it('shows the last error message, not only its time (FIX-31)', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ name: 'x', active: true, kind: 'event', last_error: { at: '2026-11-16T10:00:00.000Z', message: 'entity not found' } }],
      loaded: true,
    });
    assert.match(html, /entity not found/);
    assert.match(html, /title="entity not found"/);
  });
});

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
});

describe('SceneList', () => {
  it('shows a loading line instead of going blank while the entries load (FIX-11)', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'] });
    assert.match(html, /Loading scenes/);
    assert.doesNotMatch(html, /No scene in scenes\.yaml yet/);
  });

  it('names both dialogs it can open (FIX-30)', async () => {
    const html = await render(components.SceneList, { scenes: [] });
    assert.match(html, />New scene</);
  });
});

describe('AutomationDetail', () => {
  it('renders the for timer the summary publishes (FIX-31)', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'x',
      summary: { pending_for: { started: '2026-11-16T10:00:00.000Z', fires_at: '2026-11-16T10:05:00.000Z' } },
    });
    assert.match(html, /for timer/);
    assert.match(html, /fires at/);
  });

  it('opens straight into the editor when creating (FIX-29)', async () => {
    const html = await render(components.AutomationDetail, { name: '' });
    assert.match(html, /New automation/);
    assert.match(html, /role="dialog"/);
    assert.doesNotMatch(html, /Press Test to evaluate/);
  });
});
