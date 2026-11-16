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
