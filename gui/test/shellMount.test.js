import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NOT_CONNECTED_CODE, listState, listStateText, mergeHistory, startShell } from '../src/shellState.js';

// The shell's mount order, exercised through the function App.vue's `onMounted` calls. The bug this
// guards was an ordering bug, so a unit test of `listState` alone cannot catch it: what matters is
// whether the connection frame can arrive while the initial bodies are still in flight.

const LOADING = 'The console is connected and has not received the automations state from zigbee2mqtt/automations yet.';
const NEVER_OPENED = 'The console has not heard from zigbee2mqtt/automations yet. Last known.';
const DROPPED =
  'The console has not heard from zigbee2mqtt/automations since its connection dropped. Last known.';

/**
 * A promise whose settlement the test controls.
 *
 * @returns {{promise: Promise<unknown>, resolve: (value?: unknown) => void, reject: (reason?: unknown) => void}} the deferred
 */
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((settle, fail) => {
    resolve = settle;
    reject = fail;
  });
  return { promise, resolve, reject };
}

/**
 * A shell whose state, discovery and history answers are the test's to settle.
 *
 * @param {{state?: Promise<unknown>, discovery?: Promise<unknown>, history?: Promise<unknown>}} [bodies] the answers
 * @returns {object} the shell's refs, the fake api, and the fake stream
 */
function makeShell(bodies = {}) {
  const shell = {
    state: { value: undefined },
    discovery: { value: undefined },
    events: { value: [] },
    connected: { value: false },
    hasConnected: { value: false },
    error: { value: undefined },
    liveError: { value: undefined },
  };
  const calls = [];
  const api = {
    state: () => {
      calls.push('state');
      return bodies.state ?? Promise.resolve({ automations: [], scenes: [] });
    },
    discovery: () => {
      calls.push('discovery');
      return bodies.discovery ?? Promise.resolve({ devices: [], reachable: true, state_loaded: false });
    },
    history: () => {
      calls.push('history');
      return bodies.history ?? Promise.resolve([]);
    },
  };
  const stream = { handlers: undefined, closed: false, close() { this.closed = true; } };
  let subscriptions = 0;
  const subscribe = (handlers) => {
    subscriptions += 1;
    calls.push('subscribe');
    stream.handlers = handlers;
    return stream;
  };
  return { shell, api, subscribe, stream, calls, subscriptions: () => subscriptions };
}

/**
 * The sentence the screen would show for the shell's current refs.
 *
 * @param {object} refs the shell's refs
 * @returns {string|undefined} display text
 */
function sentence({ state, discovery, connected, hasConnected, events }) {
  const automations = state.value?.automations ?? [];
  return listStateText(
    listState({
      connected: connected.value,
      loaded: state.value !== undefined,
      stateLoaded: discovery.value?.state_loaded,
      stateStale: discovery.value?.state_stale === true,
      count: automations.length,
    }),
    {
      baseTopic: discovery.value?.base_topic,
      reachable: discovery.value?.reachable,
      deviceCount: (discovery.value?.devices ?? []).length,
      hasConnected: hasConnected?.value,
    },
  );
}

describe('startShell: silence is loading until something fails (F-2)', () => {
  it('leaves the connection unknown, not offline, through a uniformly slow first round trip', async () => {
    const state = deferred();
    const discovery = deferred();
    const { api, subscribe, stream } = makeShell({ state: state.promise, discovery: discovery.promise });
    const refs = makeShellRefs();
    refs.connected.value = undefined;
    const { ready, dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    assert.equal(refs.connected.value, undefined);
    const during = listStateText(
      listState({ connected: refs.connected.value, loaded: false, stateLoaded: undefined, count: 0 }),
      { heard: refs.connected.value !== undefined },
    );
    assert.match(during, /waiting for its first answer/);
    stream.handlers.onConnection({ connected: true });
    state.resolve({ automations: [], scenes: [] });
    discovery.resolve({ devices: [], reachable: true, state_loaded: true });
    await ready;
    assert.equal(refs.connected.value, true);
    dispose();
  });

  it('calls the broker offline once a request fails to reach the service', async () => {
    const { api, subscribe } = makeShell({ state: Promise.reject(new Error('network down')) });
    const refs = makeShellRefs();
    refs.connected.value = undefined;
    const { ready, dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    await ready;
    assert.equal(refs.connected.value, false);
    dispose();
  });

  it('calls the broker offline once the stream errors', () => {
    const { api, subscribe, stream } = makeShell({ state: new Promise(() => {}), discovery: new Promise(() => {}) });
    const refs = makeShellRefs();
    refs.connected.value = undefined;
    const { dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    stream.handlers.onError();
    assert.equal(refs.connected.value, false);
    dispose();
  });

  it('calls the broker offline when the stated grace passes with no answer', async () => {
    const { api, subscribe } = makeShell({ state: new Promise(() => {}), discovery: new Promise(() => {}) });
    const refs = makeShellRefs();
    refs.connected.value = undefined;
    const { dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory, graceMs: 20 });
    assert.equal(refs.connected.value, undefined);
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.equal(refs.connected.value, false);
    dispose();
  });

  it('does not count a 503 as a failure of the link', async () => {
    const failure = Object.assign(new Error('not published'), { status: 503 });
    const { api, subscribe } = makeShell({ state: Promise.reject(failure) });
    const refs = makeShellRefs();
    refs.connected.value = undefined;
    const { ready, dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    await ready;
    assert.equal(refs.connected.value, undefined);
    dispose();
  });
});

describe('a connection that never opened is not a dropped one', () => {
  it('does not claim a drop for a console that holds a state but never heard a connection', async () => {
    const { api, subscribe, stream } = makeShell();
    const refs = makeShellRefs();
    refs.connected.value = undefined;
    const { ready, dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    await ready;

    // The stream dies before it ever delivers a connection frame, while the HTTP body landed.
    stream.handlers.onError();
    assert.equal(refs.hasConnected.value, false);
    assert.equal(refs.connected.value, false);
    assert.equal(listState({ connected: refs.connected.value, loaded: true, stateLoaded: true, count: 0 }), 'stale');
    assert.equal(sentence(refs), NEVER_OPENED);
    assert.doesNotMatch(sentence(refs), /since its connection dropped/);
    dispose();
  });

  it('says the connection dropped once a connection was established', async () => {
    const { api, subscribe, stream } = makeShell();
    const refs = makeShellRefs();
    refs.connected.value = undefined;
    const { ready, dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    stream.handlers.onConnection({ connected: true });
    await ready;

    // The broker goes away after the console had a connection: this one did drop.
    stream.handlers.onConnection({ connected: false });
    assert.equal(refs.hasConnected.value, true);
    assert.equal(sentence(refs), DROPPED);
    dispose();
  });
});

describe('startShell mount order', () => {
  it('opens the live stream before it asks for the initial bodies', async () => {
    const { api, subscribe, calls } = makeShell();
    const refs = makeShellRefs();
    startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    assert.deepEqual(calls, ['subscribe', 'state', 'discovery', 'history']);
  });

  it('says loading, not offline, while a slow link still owes the initial bodies', async () => {
    const state = deferred();
    const discovery = deferred();
    const { api, subscribe, stream } = makeShell({ state: state.promise, discovery: discovery.promise });
    const refs = makeShellRefs();
    const { ready } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });

    // The connection frame arrives first, as it does on a slow link; the bodies are still pending.
    stream.handlers.onConnection({ connected: true });

    const during = sentence(refs);
    assert.equal(during, LOADING);
    assert.doesNotMatch(during, /hasn't heard from|has not published/);

    state.resolve({ automations: [], scenes: [] });
    discovery.resolve({ devices: [], reachable: true, state_loaded: false });
    await ready;

    // Once the bodies land and the extension genuinely has not published, the honest sentence is
    // the waiting one. The slow window itself must never have read as an accusation.
    assert.match(sentence(refs), /has not published/);
  });

  it('lets a live frame that arrives first survive the initial bodies landing', async () => {
    const state = deferred();
    const discovery = deferred();
    const { api, subscribe, stream } = makeShell({ state: state.promise, discovery: discovery.promise });
    const refs = makeShellRefs();
    const { ready } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });

    const liveState = { automations: [{ name: 'live' }], scenes: [] };
    stream.handlers.onState(liveState);
    stream.handlers.onDiscovery({ devices: [], reachable: true, state_loaded: true });

    // The bodies that were in flight land after the live frame; they must not clobber it.
    state.resolve({ automations: [{ name: 'stale' }], scenes: [] });
    discovery.resolve({ devices: [], reachable: true, state_loaded: false });
    await ready;

    assert.deepEqual(refs.state.value, liveState);
    assert.equal(refs.discovery.value.state_loaded, true);
  });

  it('merges a live event that arrived first with the history that lands after it', async () => {
    const history = deferred();
    const { api, subscribe, stream } = makeShell({ history: history.promise });
    const refs = makeShellRefs();
    const { ready } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });

    const live = { at: '2026-11-17T10:00:01.000Z', name: 'live', type: 'run' };
    stream.handlers.onEvent(live);
    history.resolve([{ at: '2026-11-17T10:00:00.000Z', name: 'old', type: 'run' }]);
    await ready;

    assert.deepEqual(
      refs.events.value.map((event) => event.name),
      ['live', 'old'],
    );
  });

  it('subscribes exactly once, so a reconnect cannot duplicate listeners', async () => {
    const { api, subscribe, subscriptions } = makeShell();
    const refs = makeShellRefs();
    const { ready } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    await ready;
    assert.equal(subscriptions(), 1);
  });
});

/**
 * The refs `startShell` writes, in the shape App.vue passes them.
 *
 * @returns {object} fresh refs
 */
function makeShellRefs() {
  return {
    state: { value: undefined },
    discovery: { value: undefined },
    events: { value: [] },
    connected: { value: false },
    hasConnected: { value: false },
    error: { value: undefined },
    errorCode: { value: undefined },
    liveError: { value: undefined },
  };
}

describe('a request banner ends only when its own condition does', () => {
  it('clears the not-connected refusal when the connection returns, with no further action', async () => {
    const failure = Object.assign(new Error("The console isn't connected to the broker, so nothing was sent."), {
      status: 502,
      code: NOT_CONNECTED_CODE,
    });
    const { api, subscribe, stream } = makeShell({ state: Promise.reject(failure) });
    const refs = makeShellRefs();
    refs.connected.value = false;
    const { ready, dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    await ready;
    assert.equal(refs.error.value, failure.message, 'the refusal is on screen while the broker is down');
    assert.equal(refs.errorCode.value, NOT_CONNECTED_CODE);

    stream.handlers.onConnection({ connected: true });
    assert.equal(refs.error.value, undefined, 'the banner does not outlive the connection it named');
    assert.equal(refs.errorCode.value, undefined);
    dispose();
  });

  it('keeps a banner for a failure a reconnect cannot fix', async () => {
    const failure = Object.assign(new Error('definition changed since it was read'), { status: 409 });
    const { api, subscribe, stream } = makeShell({ state: Promise.reject(failure) });
    const refs = makeShellRefs();
    refs.connected.value = false;
    const { ready, dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    await ready;

    stream.handlers.onConnection({ connected: true });
    assert.equal(refs.error.value, 'definition changed since it was read', 'an unrelated failure is not cleared by a reconnect');
    dispose();
  });
});

describe('startShell: what this browser may change is read on load and after a reconnect', () => {
  /**
   * @param {() => Promise<{canMutate?: boolean}>} answer the capabilities reply
   * @returns {object} refs with a capabilities slot, the fake api, the fake stream
   */
  function shellWithCapabilities(answer) {
    const refs = { ...makeShellRefs(), capabilities: { value: undefined } };
    let reads = 0;
    const api = {
      state: () => Promise.resolve({ automations: [], scenes: [] }),
      discovery: () => Promise.resolve({ devices: [], reachable: true, state_loaded: true }),
      history: () => Promise.resolve([]),
      capabilities: () => {
        reads += 1;
        return answer();
      },
    };
    const stream = { handlers: undefined, closed: false, close() { this.closed = true; } };
    const subscribe = (handlers) => {
      stream.handlers = handlers;
      return stream;
    };
    return { refs, api, subscribe, stream, reads: () => reads };
  }

  it('reads it when the console loads', async () => {
    const { refs, api, subscribe, reads } = shellWithCapabilities(() => Promise.resolve({ canMutate: false }));
    const { ready, dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    await ready;
    assert.equal(refs.capabilities.value.canMutate, false);
    assert.equal(reads(), 1);
    dispose();
  });

  it('reads it again after a reconnect, so a change while the stream was down is seen', async () => {
    let answer = { canMutate: false };
    const { refs, api, subscribe, stream, reads } = shellWithCapabilities(() => Promise.resolve(answer));
    const { ready, dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    await ready;
    assert.equal(refs.capabilities.value.canMutate, false);

    stream.handlers.onOpen();
    assert.equal(reads(), 1, 'a first open has nothing to re-read');

    answer = { canMutate: true };
    stream.handlers.onError();
    stream.handlers.onOpen();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(refs.capabilities.value.canMutate, true, 'the answer is re-read, not remembered');
    assert.equal(reads(), 2);
    dispose();
  });

  it('leaves the question unanswered when the request fails, which is not a refusal', async () => {
    const { refs, api, subscribe } = shellWithCapabilities(() => Promise.reject(new Error('the console is restarting')));
    const { ready, dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    await ready;
    assert.equal(refs.capabilities.value, undefined, 'the controls stay as they were');
    dispose();
  });

  it('keeps the last answer when a later re-read fails, so a refusal is not undone', async () => {
    // A failed re-read is not an answer. Turning a known "no" into "unanswered" would let a caller
    // who was already refused reopen the destructive dialog while the banner still refused them.
    let answer = { canMutate: false };
    const { refs, api, subscribe, stream } = shellWithCapabilities(() =>
      answer === undefined ? Promise.reject(new Error('the console is restarting')) : Promise.resolve(answer),
    );
    const { ready, dispose } = startShell({ ...refs, api, subscribe, mergeEvents: mergeHistory });
    await ready;
    assert.equal(refs.capabilities.value.canMutate, false);

    answer = undefined;
    stream.handlers.onError();
    stream.handlers.onOpen();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(refs.capabilities.value.canMutate, false, 'the last answer stands');
    dispose();
  });
});
