import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

// The shell and its reload toast, rendered through Vite's own pipeline and Vue's server renderer:
// the real templates, no jsdom, no second copy of the markup. What a server render cannot show is a
// click or a six-second timer; the rules behind them live in shellState.js and are tested there.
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
    App: (await server.ssrLoadModule('/src/App.vue')).default,
    ReloadResult: (await server.ssrLoadModule('/src/components/ReloadResult.vue')).default,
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

describe('App', () => {
  it('shows the dark wordmark and nothing that depends on the colour scheme', async () => {
    const html = await render(components.App, {});
    assert.equal(html.match(/<img/g)?.length, 1);
    assert.match(html, /src="\.\/branding\/logo-z2auto-dark@2x\.png"/);
    assert.match(html, /alt="z2auto"/);
    assert.doesNotMatch(html, /<source/);
    assert.doesNotMatch(html, /prefers-color-scheme/);
  });

  it('starts with no reload result on screen', async () => {
    const html = await render(components.App, {});
    assert.doesNotMatch(html, /data-testid="reload-result"/);
  });
});

describe('ReloadResult', () => {
  it('answers the reload in a status toast that can be dismissed', async () => {
    const html = await render(components.ReloadResult, { note: 'Reloaded 2 automations and 1 scene.', errors: [] });
    assert.match(html, /role="status"/);
    assert.match(html, /class="fd-toast"/);
    assert.match(html, /Reloaded 2 automations and 1 scene\./);
    assert.match(html, />Dismiss</);
  });

  it('keeps the definitions the reload dropped, in compact lines', async () => {
    const errors = [
      { path: 'kitchen.yaml', message: 'trigger is missing' },
      { path: 'hall.yaml', message: 'unknown action' },
    ];
    const html = await render(components.ReloadResult, { note: 'Reloaded 0 automations and 0 scenes.', errors });
    assert.match(html, /2 automations could not be loaded/);
    assert.match(html, /kitchen\.yaml: trigger is missing/);
    assert.match(html, /hall\.yaml: unknown action/);
    assert.match(html, />Dismiss</);
  });
});
