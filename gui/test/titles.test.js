import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { BASE_TITLE, viewTitle } from '../src/titles.js';

// The console is one page, so the document title is the only place a view names itself. These tests
// hold the two halves of that: the title the shell sets per view, and the skip link that is the
// keyboard's way past the lens bar into the content.

describe('viewTitle', () => {
  it('names each of the views and the product', () => {
    assert.equal(viewTitle('automations'), `Rules · ${BASE_TITLE}`);
    assert.equal(viewTitle('scenes'), `Scenes · ${BASE_TITLE}`);
    assert.equal(viewTitle('schedule'), `Schedule · ${BASE_TITLE}`);
    assert.equal(viewTitle('events'), `Events · ${BASE_TITLE}`);
    assert.equal(viewTitle('discovery'), `Discovery · ${BASE_TITLE}`);
    assert.equal(viewTitle('automations', true), `New automation · ${BASE_TITLE}`);
  });

  it('gives every view a title of its own, so two open tabs can be told apart', () => {
    const titles = ['automations', 'scenes', 'schedule', 'events', 'discovery'].map((view) => viewTitle(view));
    assert.equal(new Set(titles).size, titles.length);
  });

  it('falls back to the base title for a view it does not know', () => {
    assert.equal(viewTitle('nowhere'), BASE_TITLE);
  });
});

describe('the shell restores the base title on unmount', () => {
  it('sets a view title on mount and puts the base title back on unmount', async () => {
    // The behaviour is in App.vue's lifecycle hooks, which a server render never reaches, so the
    // assertion is on the source: both the per-view title and the restore must be wired.
    const source = await readFile(new URL('../src/App.vue', import.meta.url), 'utf8');
    assert.match(source, /document\.title = viewTitle\(view\.value, creating\.value\)/);
    assert.match(source, /document\.title = BASE_TITLE/);
    assert.match(source, /onMounted\(\(\) => \{[\s\S]*?applyTitle\(\)/);
  });
});

let server;
let App;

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
  App = (await server.ssrLoadModule('/src/App.vue')).default;
});

after(async () => {
  await server?.close();
});

/**
 * @param {import('vue').Component} component component to render
 * @returns {Promise<string>} the rendered markup
 */
function render(component) {
  return renderToString(createSSRApp({ render: () => h(component) }));
}

describe('skip link', () => {
  it('is the first focusable thing, ahead of the top bar and the lens bar', async () => {
    const html = await render(App);
    const skip = html.indexOf('data-testid="skip-link"');
    assert.ok(skip > -1, 'the skip link is in the shell');
    assert.match(html, /<a class="fd-skip" href="#main-content"[^>]*>Skip to content<\/a>/);
    assert.ok(skip < html.indexOf('fd-topbar'), 'the skip link precedes the top bar');
    assert.ok(skip < html.indexOf('aria-label="Screens"'), 'and the lens bar');
  });

  it('lands in the main region without adding a second tab stop', async () => {
    const html = await render(App);
    const main = html.indexOf('<main class="fd-main">');
    const target = html.indexOf('id="main-content"');
    assert.ok(main > -1, 'the shell keeps its main region');
    assert.ok(target > main, 'the landing point sits inside the main region');
    assert.match(html, /id="main-content"[^>]*tabindex="-1"/);
  });

  it('is invisible until focused', async () => {
    // Invisible-until-focused is a style, not markup: the link is off-screen until the keyboard
    // reaches it, and slides in when it takes focus.
    const source = await readFile(new URL('../src/App.vue', import.meta.url), 'utf8');
    assert.match(source, /\.fd-skip \{[^}]*transform: translateY\(-200%\)/);
    assert.match(source, /\.fd-skip:focus \{[^}]*transform: none/);
  });
});
