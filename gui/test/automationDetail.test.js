import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { duplicateMessage } from '../src/saveFlow.js';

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
    DefinitionEditor: (await server.ssrLoadModule('/src/components/DefinitionEditor.vue')).default,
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

  // WP-03: the duplicate refusal has to be readable where the person pressed save, which is the
  // editor's own error slot — the page banner sits behind the scrim.
  it('shows the duplicate refusal in the editor error slot', async () => {
    const html = await render(components.DefinitionEditor, {
      name: '',
      definition: { trigger: [{}], action: [{}] },
      error: duplicateMessage('Kitchen light'),
    });
    assert.match(html, /role="alert"/);
    assert.match(html, /An automation called “Kitchen light” already exists\. Close this and open it to change it\./);
  });
});
