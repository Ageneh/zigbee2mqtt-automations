import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { FEED_LIMIT } from '../src/shellState.js';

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

  it('asks the extension for the whole history it keeps (W2-07)', async () => {
    // `loadHistory` runs from `onMounted`, which a server render never reaches, so the request
    // cannot be observed by rendering. The assertion is on the source: the shell must hand the
    // feed's own limit to `api.history`, and must no longer carry a second, smaller constant. The
    // request moved into `startShell`, so that is where the limit is checked.
    const source = await readFile(new URL('../src/shellState.js', import.meta.url), 'utf8');
    assert.match(source, /api\.history\(undefined, limit\)/);
    assert.match(source, /limit = FEED_LIMIT/);
    assert.doesNotMatch(source, /HISTORY_LIMIT\s*=\s*\d+/);
    assert.equal(FEED_LIMIT, 200);
  });

  it('announces the broker state in a narrow live region of its own', async () => {
    const html = await render(components.App, {});
    assert.match(html, /data-testid="connection"[^>]*role="status"|role="status"[^>]*data-testid="connection"/);
  });

  it('says what the console is before the screen says what it lists', async () => {
    // A cold landing used to carry the product name only in the wordmark's alt text, so the first
    // thing a newcomer read was a dense table. The line is the first thing in the content column.
    const html = await render(components.App, {});
    assert.match(html, /<main class="fd-main"><p class="fd-intro">/);
    assert.match(html, /Automations and scenes for Zigbee2MQTT\./);
    assert.match(html, /An automation fires on a trigger; a scene sets a group of devices at once\./);
    assert.ok(html.indexOf('fd-intro') < html.indexOf('fd-title'), 'the orientation precedes the screen heading');
  });

  it('explains what Reload from disk re-reads and what it can drop', async () => {
    // The sentence is one value read twice: the button's tooltip and the line beside it. Asserting
    // both against the same string is what keeps them from drifting apart.
    const html = await render(components.App, {});
    const hint = 'Reloads automations.yaml and scenes.yaml. Definitions that no longer validate are dropped.';
    assert.ok(html.includes(`title="${hint}"`), 'the button carries the sentence as its tooltip');
    assert.ok(html.includes(`<span class="fd-note fd-topbar-help">${hint}</span>`), 'and shows it in the bar');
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

  it('speaks the console’s words, not the engine’s paths (M2)', async () => {
    const errors = [
      { path: 'trigger[0]', message: 'trigger has none of action, attribute or state' },
      { path: 'action[1]', message: 'unknown entity #0xabc#' },
    ];
    const html = await render(components.ReloadResult, {
      note: 'Reloaded 0 automations and 0 scenes.',
      errors,
      devices: [{ friendly_name: 'Kitchen Lamp', ieee_address: '0xabc' }],
    });
    assert.match(html, /Trigger 1: trigger has none of action, attribute or state/);
    assert.match(html, /Action 2: unknown entity “Kitchen Lamp”/);
    assert.doesNotMatch(html, /trigger\[0\]/);
    assert.doesNotMatch(html, /#0xabc#/);
    // The lines wrap inside the toast; the tooltip-only clipping is gone.
    assert.doesNotMatch(html, /fd-truncate/);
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
