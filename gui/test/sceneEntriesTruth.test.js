import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

// With the engine down the Scenes page showed its error banner and then, under every scene,
// "This scene has no entries." The scenes had two entries each; the console simply could not read
// them. A person reading that concludes their scenes are empty and may well re-create them.
//
// A failed read and a read still in flight are not "this scene is empty", and the card now says
// which of the three it is. The read happens in `onMounted`, which a server render never runs, so
// the settled state arrives as the `entriesState` prop the same way `draft` and `runResult` do.

let server;
let SceneList;
let entriesNote;
let ENTRIES_FAILED_TEXT;
let ENTRIES_SLOW_TEXT;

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
  const module = await server.ssrLoadModule('/src/components/SceneList.vue');
  SceneList = module.default;
  entriesNote = module.entriesNote;
  ENTRIES_FAILED_TEXT = module.ENTRIES_FAILED_TEXT;
  ENTRIES_SLOW_TEXT = module.ENTRIES_SLOW_TEXT;
});

after(async () => {
  await server?.close();
});

/**
 * @param {Record<string, unknown>} props the component's props
 * @returns {Promise<string>} the rendered markup
 */
function render(props) {
  return renderToString(createSSRApp({ render: () => h(SceneList, props) }));
}

const SCENES = ['Movie night', 'Everything off'];

describe('a scene card does not call an unread scene empty', () => {
  it('says the entries could not be read when the read failed', async () => {
    const html = await render({ scenes: SCENES, entriesState: 'failed', listState: 'ready' });
    assert.match(html, /The entries could not be read/);
    assert.doesNotMatch(html, /This scene has no entries\./);
  });

  it('gives the in-flight read its own line instead of an empty scene', async () => {
    const html = await render({ scenes: SCENES, entriesState: 'loading', listState: 'ready' });
    assert.match(html, /Loading entries…/);
    assert.doesNotMatch(html, /This scene has no entries\./);
  });

  it('says an empty scene is empty only once the read succeeded', async () => {
    const html = await render({ scenes: SCENES, entriesState: 'loaded', listState: 'ready' });
    assert.match(html, /This scene has no entries\./);
    assert.doesNotMatch(html, /could not be read/);
  });

  it('still offers Run on a card whose entries are unknown, but not Edit or Remove', async () => {
    // F4: Run acts on the scene as the extension holds it, so a failed entries read must not take
    // it away — the engine would still run it. Edit and Remove act on the contents, so they wait.
    const html = await render({ scenes: SCENES, entriesState: 'failed', listState: 'ready' });
    assert.match(html, /aria-label="Run Movie night"/, 'Run survives a failed read');
    assert.doesNotMatch(html, /aria-label="Edit Movie night"/);
    assert.doesNotMatch(html, /aria-label="Remove Movie night"/);
  });
});

describe('the entries sentence itself', () => {
  it('names the failed read and never the empty scene', () => {
    assert.equal(entriesNote('failed'), ENTRIES_FAILED_TEXT);
    assert.doesNotMatch(ENTRIES_FAILED_TEXT, /no entries/i);
  });

  it('says which side a slow read is waiting on', () => {
    assert.equal(entriesNote('loading', true), ENTRIES_SLOW_TEXT);
    assert.match(ENTRIES_SLOW_TEXT, /has not answered yet/);
  });

  it('has nothing to say once the entries are on screen', () => {
    assert.equal(entriesNote('loaded'), undefined);
  });
});
