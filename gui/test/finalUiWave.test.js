import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

// The w6 final-UI fixes, each with the check it can have. Two are behaviour a server render can
// show (the JSON dump and the stylesheet's measurable rules); the rest are wiring in a component
// whose click path needs a browser, so the component's own source is read — the same technique
// consoleStyles.test.js already uses for the table's markup.
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
const detailSource = readFileSync(new URL('../src/components/AutomationDetail.vue', import.meta.url), 'utf8');
const sceneSource = readFileSync(new URL('../src/components/SceneList.vue', import.meta.url), 'utf8');
const listSource = readFileSync(new URL('../src/components/AutomationList.vue', import.meta.url), 'utf8');
const discoverySource = readFileSync(new URL('../src/components/DiscoveryPanel.vue', import.meta.url), 'utf8');
const feedSource = readFileSync(new URL('../src/components/EventFeed.vue', import.meta.url), 'utf8');

let server;
let AutomationDetail;

before(async () => {
  globalThis.document = { baseURI: 'http://localhost/' };
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  AutomationDetail = (await server.ssrLoadModule('/src/components/AutomationDetail.vue')).default;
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
 * @param {number} width the max-width of a media query in px
 * @returns {string} the media query body
 */
function mediaBlock(width) {
  const start = css.indexOf(`@media (max-width: ${width}px) {`);
  assert.notEqual(start, -1, `there is no ${width} px media query`);
  const next = css.indexOf('@media (', start + 1);
  return css.slice(start, next === -1 ? css.length : next);
}

describe('the w6 final UI', () => {
  // The JSON dump is the one screen that would print a webhook URL whole; every other surface
  // redacts it, because the id is a capability.
  it('redacts a webhook URL in Show JSON', async () => {
    const html = await render(AutomationDetail, {
      name: 'Webhook test',
      showJson: true,
      definition: {
        trigger: [{ kind: 'time', time: '07:00' }],
        action: [{ webhook: 'http://homeassistant.local:8123/api/webhook/supersecretid123' }],
      },
    });
    assert.doesNotMatch(html, /supersecretid123/, 'the webhook id must not reach the dump');
    assert.match(html, /homeassistant\.local:8123\/api\/webhook\/…/, 'the host and the cut path stay');
  });

  // The engine's structured detail is an engine key; printing it after the sentence reads like a
  // stack trace on a screen.
  it('shows the engine sentence without its structured detail', () => {
    assert.doesNotMatch(detailSource, /JSON\.stringify\(failure\.details\)/);
    assert.doesNotMatch(sceneSource, /JSON\.stringify\(failure\.details\)/);
  });

  // A control that disables itself while its request runs drops the keyboard to `<body>` unless
  // the component puts focus back.
  it('keeps focus across the busy flag on scene Run and Open pairing', () => {
    assert.match(sceneSource, /keepFocusAcrossBusy\(computed\(\(\) => busy\.value !== undefined\)\)/);
    assert.match(discoverySource, /keepFocusAcrossBusy\(computed\(\(\) => Boolean\(busy\.value\)\)\)/);
  });

  // The recorded ruling: a control that moves focus into a dialog is its own announcement, so it
  // gets no live-region line; a control that changes state without moving focus does.
  it('announces the controls that change state without moving focus', () => {
    assert.match(discoverySource, /announce\('Refreshing the device list\.'\)/);
    assert.match(feedSource, /watch\(typeFilter/);
    assert.match(feedSource, /announce\(type === '' \? 'Showing every event type\.'/);
  });

  it('stays quiet where focus already announces the dialog', () => {
    assert.doesNotMatch(detailSource, /announce\(/);
    assert.doesNotMatch(sceneSource, /announce\(/);
    assert.doesNotMatch(listSource, /announce\(/);
  });

  // Two controls were under a finger's 44 px at phone width.
  it('gives the skip link and the scene editor’s Add entry a 44 px target', () => {
    assert.match(css, /\.fd-skip \{[^}]*min-height: 44px/);
    assert.match(mediaBlock(900), /\.fd-add-entry \{[^}]*min-height: 44px/);
    assert.match(sceneSource, /class="fd-btn fd-btn--sm fd-add-entry"/);
  });

  // The phone layout budget: the orientation card and the boundary sentence move under the
  // register, and the stack's gaps and the page's top padding take the tightest step.
  it('moves the teaching text under the register at phone width', () => {
    assert.match(mediaBlock(720), /\[data-testid="first-run"\] \{\s*order: 1;/);
    assert.match(mediaBlock(390), /\[data-testid="console-boundary"\] \{\s*order: 2;/);
    assert.match(mediaBlock(390), /\.fd-main \.fd-stack \{\s*gap: var\(--fd-1\);/);
    assert.match(mediaBlock(390), /\.fd-main \{[^}]*padding: var\(--fd-1\) var\(--fd-2\);/);
  });
});
