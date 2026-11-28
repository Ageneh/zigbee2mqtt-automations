import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

// T4: the shell owns one polite live region, and it is mounted from the first paint. A region that
// appears only once it has something to say is not a region yet — the first announcement would be
// the one that inserts it, and a screen reader does not announce that.
let server;
let App;

before(async () => {
  globalThis.document = { baseURI: 'http://localhost/' };
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  App = (await server.ssrLoadModule('/src/App.vue')).default;
});

after(async () => {
  await server?.close();
});

describe('shell live region', () => {
  it('is mounted with the shell, empty, before anything is announced', async () => {
    const html = await renderToString(createSSRApp({ render: () => h(App) }));
    const region = html.match(/<span class="fd-sr-only" role="status" data-testid="shell-announcement"[^>]*>([\s\S]*?)<\/span>/);
    assert.ok(region, 'the shell has no live region');
    assert.equal(region[1].trim(), '', 'the region started with text a screen reader never saw change');
  });
});
