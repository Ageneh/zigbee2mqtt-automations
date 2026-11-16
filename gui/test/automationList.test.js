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
    AutomationList: (await server.ssrLoadModule('/src/components/AutomationList.vue')).default,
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
