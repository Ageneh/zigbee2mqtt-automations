import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { CONFLICT_MESSAGE, duplicateMessage } from '../src/saveFlow.js';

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

  // WP-06: the definition is the page that exists to explain what an automation does, so it reads
  // as labelled rows in words. The raw JSON is the escape hatch, not the answer.
  it('renders a time trigger and three actions as labelled rows, without JSON', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Morning',
      definition: {
        trigger: [{ kind: 'time', time: '07:00' }],
        action: [
          { entity: 'light.kitchen', payload: { state: 'ON', brightness: 180 } },
          { entity: 'light.hall', payload: { state: 'ON' } },
          { scene: 'Evening' },
        ],
      },
    });
    assert.match(html, /fd-entry-label">Time</);
    assert.match(html, /fd-entry-label">Action 1</);
    assert.match(html, /fd-entry-label">Action 2</);
    assert.match(html, /fd-entry-label">Action 3</);
    assert.match(html, /light\.kitchen/);
    assert.match(html, /state ON, brightness 180/);
    assert.match(html, /Evening/);
    assert.doesNotMatch(html, /\{/);
  });

  it('reads a suncalc trigger as a sun kind, not as its raw value', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Dusk',
      definition: { trigger: [{ kind: 'suncalc', time: 'sunset' }], action: [{ scene: 'Evening' }] },
    });
    assert.match(html, /fd-entry-label">Sun</);
    assert.match(html, /at sunset/);
    assert.doesNotMatch(html, /suncalc/);
  });

  it('still exposes the raw definition behind Show JSON', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Morning',
      showJson: true,
      definition: { trigger: [{ kind: 'time', time: '07:00' }], action: [{ scene: 'Evening' }] },
    });
    assert.match(html, /Hide JSON/);
    assert.match(html, /&quot;kind&quot;: &quot;time&quot;/);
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

  // WP-08 / O2: the conflict banner names two actions, so the second one has to be on screen with
  // it. Without the button the message would promise a choice the dialog does not offer.
  it('offers the load action next to a conflict, and only then', async () => {
    const conflicting = await render(components.DefinitionEditor, {
      name: 'Kitchen light',
      definition: { trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] },
      error: CONFLICT_MESSAGE,
      conflict: true,
    });
    assert.match(conflicting, /role="alert"/);
    assert.match(conflicting, /Save again to replace the saved version, or load the saved version to discard yours\./);
    assert.match(conflicting, /Load the saved version<\/button>/);

    const duplicate = await render(components.DefinitionEditor, {
      name: 'Kitchen light',
      definition: { trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] },
      error: duplicateMessage('Kitchen light'),
    });
    assert.doesNotMatch(duplicate, /Load the saved version/);
  });
});
