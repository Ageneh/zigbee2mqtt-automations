import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { RECONNECTING_TEXT, listState, listStateText, mergeHistory, startShell } from '../src/shellState.js';

// The console is restarted by every add-on update and by the Supervisor, and the owner leaves it
// open in the Home Assistant sidebar. The report that found this defect drove a real console: an
// already-open tab went blank after the restart and stayed blank, under a sentence blaming
// Zigbee2MQTT for a state the console had held a second earlier. Two things made that permanent —
// the shell trusted `EventSource` to reconnect (it does not, once a failure is not a plain network
// error) and it had no way to tell "I hold a last-known state" from "I have never heard anything".
//
// The list half is checked through the real component, because the false sentence lived in its
// template, not in a helper.

let server;
let AutomationList;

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
  AutomationList = (await server.ssrLoadModule('/src/components/AutomationList.vue')).default;
});

after(async () => {
  await server?.close();
});

/**
 * @param {number} ms how long to wait
 * @returns {Promise<void>} resolves after the wait
 */
function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * A shell whose bodies answer immediately, with a `subscribe` that hands out a fresh stream per
 * call so a test can see a reconnect happen.
 *
 * @returns {{refs: object, api: object, subscribe: Function, streams: Array<object>, calls: string[]}} the shell's parts
 */
function makeShell() {
  const refs = {
    state: { value: undefined },
    discovery: { value: undefined },
    events: { value: [] },
    connected: { value: true },
    hasConnected: { value: false },
    error: { value: undefined },
    liveError: { value: undefined },
  };
  const calls = [];
  const api = {
    state: () => {
      calls.push('state');
      return Promise.resolve({ automations: [{ name: 'Hall light on motion' }], scenes: [] });
    },
    discovery: () => {
      calls.push('discovery');
      return Promise.resolve({ devices: [], reachable: true, state_loaded: true });
    },
    history: () => {
      calls.push('history');
      return Promise.resolve([]);
    },
  };
  const streams = [];
  const subscribe = (handlers) => {
    const stream = {
      handlers,
      closed: false,
      close() {
        this.closed = true;
      },
    };
    streams.push(stream);
    return stream;
  };
  return { refs, api, subscribe, streams, calls };
}

describe('the console owns its reconnect (a restart under an open tab)', () => {
  it('re-opens the stream after it stops, and re-reads the state once it is back', async () => {
    const { refs, api, subscribe, streams, calls } = makeShell();
    const shell = startShell({
      ...refs,
      api,
      subscribe,
      mergeEvents: mergeHistory,
      reconnectBaseMs: 5,
      reconnectMaxMs: 20,
    });
    await shell.ready;
    assert.equal(streams.length, 1);
    const readsBefore = calls.filter((call) => call === 'state').length;

    // The console process goes away under the page: the stream dies and the browser will not bring
    // it back by itself.
    streams[0].handlers.onError();
    assert.equal(streams[0].closed, true, 'the dead stream is closed rather than left to retry');
    assert.equal(refs.liveError.value, RECONNECTING_TEXT);

    await wait(40);
    assert.equal(streams.length, 2, 'a new stream was opened on the console\'s own backoff');

    // The stream is back. The frames it missed are gone, so the bodies have to be read again.
    streams[1].handlers.onOpen();
    await wait(20);
    assert.equal(calls.filter((call) => call === 'state').length, readsBefore + 1);
    assert.equal(refs.liveError.value, undefined, 'the reconnect banner is gone once the stream is back');
    assert.deepEqual(refs.state.value, { automations: [{ name: 'Hall light on motion' }], scenes: [] });
    shell.dispose();
  });

  it('stops re-opening once the shell is disposed', async () => {
    const { refs, api, subscribe, streams } = makeShell();
    const shell = startShell({
      ...refs,
      api,
      subscribe,
      mergeEvents: mergeHistory,
      reconnectBaseMs: 5,
      reconnectMaxMs: 20,
    });
    await shell.ready;
    // The stream dies while the page is still open, so a reconnect is pending when it unmounts.
    streams[0].handlers.onError();
    shell.dispose();
    await wait(40);
    assert.equal(streams[0].closed, true, 'the unmounted page closes the stream it held');
    assert.equal(streams.length, 1, 'an unmounted page does not keep reconnecting');
  });

  it('does not treat a stream error as the broker going down while a state is held', async () => {
    const { refs, api, subscribe, streams } = makeShell();
    const shell = startShell({
      ...refs,
      api,
      subscribe,
      mergeEvents: mergeHistory,
      reconnectBaseMs: 5,
      reconnectMaxMs: 20,
    });
    await shell.ready;
    streams[0].handlers.onError();
    assert.equal(refs.connected.value, true, 'the console never heard that the broker went away');
    shell.dispose();
  });
});

describe('a lost connection is never "never heard from Zigbee2MQTT"', () => {
  it('calls a held state last known, not offline', () => {
    const state = listState({ connected: false, loaded: true, stateLoaded: true, count: 3 });
    assert.equal(state, 'stale');
    const text = listStateText(state);
    assert.match(text, /Last known/);
    assert.doesNotMatch(text, /hasn't heard|has not published/);
  });

  it('still says offline for a console that holds nothing', () => {
    assert.equal(listState({ connected: false, loaded: false, stateLoaded: true, count: 0 }), 'offline');
  });

  it('keeps the rows on screen under the last-known sentence', async () => {
    const markup = await renderToString(
      createSSRApp({
        render: () =>
          h(AutomationList, {
            automations: [{ name: 'Hall light on motion', active: true, type: 'event' }],
            loaded: true,
            connected: false,
            listState: 'stale',
          }),
      }),
    );
    assert.doesNotMatch(markup, /hasn't heard from Zigbee2MQTT yet/);
    assert.match(markup, /Hall light on motion/, 'the row the console holds is still readable');
  });
});
