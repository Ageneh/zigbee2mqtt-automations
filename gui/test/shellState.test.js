import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  anchorScrollTop,
  appendEvent,
  autoDismisses,
  eventKey,
  FEED_LIMIT,
  listState,
  listStateText,
  mergeHistory,
  plural,
  reloadFailureText,
  reloadSummary,
  viewChangeClears,
} from '../src/shellState.js';

describe('listState', () => {
  it('says stale when the cached copy predates a dropped connection', () => {
    const state = listState({ connected: false, loaded: true, stateLoaded: true, stateStale: true, count: 3 });
    assert.equal(state, 'stale');
  });

  it('says offline when the console is not connected and holds nothing', () => {
    assert.equal(listState({ connected: false, loaded: false, stateLoaded: false, stateStale: false, count: 0 }), 'offline');
  });

  it('says waiting when the extension has never published anything', () => {
    const state = listState({ connected: true, loaded: false, stateLoaded: false, stateStale: false, count: 0 });
    assert.equal(state, 'waiting');
  });

  it('says waiting when the console holds an empty body but nothing was ever published', () => {
    const state = listState({ connected: true, loaded: true, stateLoaded: false, stateStale: false, count: 0 });
    assert.equal(state, 'waiting');
  });

  it('says loading when the extension has published but the console has not received it yet', () => {
    const state = listState({ connected: true, loaded: false, stateLoaded: true, stateStale: false, count: 0 });
    assert.equal(state, 'loading');
  });

  it('says loading, not waiting, when a slow link has not said yet whether the extension published', () => {
    // The connection frame reaches the console long before the discovery body that carries
    // `state_loaded`. Unknown is not the extension's "never published" verdict.
    const state = listState({ connected: true, loaded: false, stateLoaded: undefined, stateStale: false, count: 0 });
    assert.equal(state, 'loading');
  });

  it('says empty, not waiting, when a state body is held but the published flag is still in flight', () => {
    // A state body is itself the extension's publish, so holding one settles the question.
    const state = listState({ connected: true, loaded: true, stateLoaded: undefined, stateStale: false, count: 0 });
    assert.equal(state, 'empty');
  });

  it('says empty when the extension published an empty list', () => {
    const state = listState({ connected: true, loaded: true, stateLoaded: true, stateStale: false, count: 0 });
    assert.equal(state, 'empty');
  });

  it('says ready when the console holds automations', () => {
    const state = listState({ connected: true, loaded: true, stateLoaded: true, stateStale: false, count: 2 });
    assert.equal(state, 'ready');
  });

  it('returns one of the six states for every combination', () => {
    const allowed = new Set(['offline', 'waiting', 'loading', 'stale', 'empty', 'ready']);
    for (const connected of [true, false]) {
      for (const loaded of [true, false]) {
        for (const stateLoaded of [true, false]) {
          for (const stateStale of [true, false]) {
            for (const count of [0, 1]) {
              const state = listState({ connected, loaded, stateLoaded, stateStale, count });
              assert.ok(allowed.has(state), `${state} is not one of the six states`);
            }
          }
        }
      }
    }
  });
});

describe('listStateText', () => {
  it('names the extension and its own topic while waiting, and no plumbing', () => {
    const text = listStateText('waiting', { baseTopic: 'home/zigbee2mqtt' });
    assert.match(text, /The automations extension has not published on home\/zigbee2mqtt\/automations yet\./);
    assert.match(text, /Check that the extension is installed/);
    assert.doesNotMatch(text, /broker/i);
  });

  it('names the default topic when the console does not know it', () => {
    assert.match(listStateText('waiting'), /The automations extension has not published on zigbee2mqtt\/automations yet\./);
  });

  it('says the files are read on start and on a reload, not when they change', () => {
    const text = listStateText('waiting');
    // The extension has no file watcher: a hand edit is only seen after Reload from disk.
    assert.doesNotMatch(text, /when its files change|when they change/);
    assert.match(text, /on start and after a reload from disk/);
  });

  it('says which half is missing: Zigbee2MQTT answers, the extension does not', () => {
    const text = listStateText('waiting', { baseTopic: 'zigbee2mqtt', reachable: true, deviceCount: 3 });
    assert.match(text, /Zigbee2MQTT is answering \(3 devices\)/);
    assert.match(text, /so check that the extension is installed/);
    // One component per sentence: the extension publishes, Zigbee2MQTT answers.
    assert.doesNotMatch(text, /Zigbee2MQTT has not published/);
    assert.match(listStateText('waiting', { reachable: true, deviceCount: 1 }), /answering \(1 device\)/);
  });

  it('does not claim Zigbee2MQTT is answering when it is not', () => {
    const text = listStateText('waiting', { baseTopic: 'zigbee2mqtt', reachable: false });
    assert.match(text, /Zigbee2MQTT is not answering either/);
    assert.doesNotMatch(text, /is answering/);
  });

  it('keeps the topic the extension publishes on, not the z2m root', () => {
    const text = listStateText('waiting', { baseTopic: 'home/zigbee2mqtt', reachable: true, deviceCount: 2 });
    assert.match(text, /home\/zigbee2mqtt\/automations/);
  });

  it('marks a stale copy as last known', () => {
    assert.equal(
      listStateText('stale'),
      'The console has not heard from zigbee2mqtt/automations since its connection dropped. Last known.',
    );
  });

  it('names the console, not the extension, while a slow link is still delivering the state', () => {
    const text = listStateText('loading', { baseTopic: 'home/zigbee2mqtt' });
    assert.match(text, /The console is connected and has not received the automations state from home\/zigbee2mqtt\/automations yet\./);
    // A link that is merely slow must never accuse the extension of not publishing.
    assert.doesNotMatch(text, /has not published/);
    assert.doesNotMatch(text, /check that the extension is installed/i);
    assert.doesNotMatch(text, /broker/i);
  });

  it('says nothing for the states the screen already shows', () => {
    for (const state of ['offline', 'empty', 'ready']) {
      assert.equal(listStateText(state), undefined);
    }
  });
});

describe('plural', () => {
  it('uses the singular for one and the plural otherwise', () => {
    assert.equal(plural(1, 'automation', 'automations'), '1 automation');
    assert.equal(plural(0, 'automation', 'automations'), '0 automations');
    assert.equal(plural(8, 'scene', 'scenes'), '8 scenes');
  });
});

describe('reload copy', () => {
  it('summarises what the reload brought in', () => {
    assert.equal(reloadSummary(2, 1), 'Reloaded 2 automations and 1 scene.');
    assert.equal(reloadSummary(0, 0), 'Reloaded 0 automations and 0 scenes.');
    assert.equal(reloadSummary(undefined, undefined), 'Reloaded 0 automations and 0 scenes.');
  });

  it('says how many definitions could not be loaded', () => {
    assert.equal(reloadFailureText(1), '1 automation could not be loaded');
    assert.equal(reloadFailureText(3), '3 automations could not be loaded');
  });
});

describe('autoDismisses', () => {
  it('lets a clean result go on its own', () => {
    assert.equal(autoDismisses([]), true);
    assert.equal(autoDismisses(undefined), true);
  });

  it('keeps a result that dropped definitions', () => {
    assert.equal(autoDismisses([{ path: 'a.yaml', message: 'bad' }]), false);
  });
});

describe('viewChangeClears (O7)', () => {
  it('ends a request failure and a clean reload toast, and leaves the live-stream notice alone', () => {
    assert.deepEqual(viewChangeClears({ reloadErrors: [] }), {
      dismissReload: true,
      clearRequestError: true,
      clearLiveError: false,
    });
  });

  it('keeps a reload result that dropped definitions', () => {
    const clears = viewChangeClears({ reloadErrors: [{ path: 'a.yaml', message: 'bad' }] });
    assert.equal(clears.dismissReload, false);
    // The request banner still goes: it is about the request, not about the loss.
    assert.equal(clears.clearRequestError, true);
  });

  it('survives an absent error list', () => {
    assert.equal(viewChangeClears().dismissReload, true);
  });
});

describe('mergeHistory', () => {
  const first = { at: '2026-01-01T10:00:00.000Z', name: 'a', type: 'ran' };
  const second = { at: '2026-01-01T10:05:00.000Z', name: 'a', type: 'triggered' };
  const third = { at: '2026-01-01T10:10:00.000Z', name: 'b', type: 'error' };

  it('orders the merged list newest first', () => {
    // The service serves the history oldest-first.
    const merged = mergeHistory([first, second], [third], 200);
    assert.deepEqual(merged, [third, second, first]);
  });

  it('counts an event once when the history and the stream both carry it', () => {
    const merged = mergeHistory([first, second], [third, second], 200);
    assert.deepEqual(merged, [third, second, first]);
  });

  it('keeps distinct events that share a timestamp', () => {
    const left = { at: '2026-01-01T10:00:00.000Z', name: 'a', type: 'ran' };
    const right = { at: '2026-01-01T10:00:00.000Z', name: 'b', type: 'ran' };
    assert.equal(mergeHistory([left], [right], 200).length, 2);
  });

  it('caps the result at the limit', () => {
    assert.deepEqual(mergeHistory([first, second], [third], 2), [third, second]);
  });

  it('survives an absent history and an absent stream', () => {
    assert.deepEqual(mergeHistory(undefined, [first], 200), [first]);
    assert.deepEqual(mergeHistory([first], undefined, 200), [first]);
    assert.deepEqual(mergeHistory(undefined, undefined, 200), []);
  });

  it('drops records that are not events', () => {
    assert.deepEqual(mergeHistory([null, first, undefined], [], 200), [first]);
  });
});

describe('mergeHistory on event content (O4)', () => {
  const burst = Array.from({ length: 5 }, (_, index) => ({
    at: '2026-11-16T10:00:00.000Z',
    name: 'evening lights',
    type: 'error',
    error: `device ${index} did not answer`,
  }));

  it('keeps five distinct errors that share one millisecond', () => {
    // The old `at|name|type` key collapsed the whole burst to one row.
    assert.equal(mergeHistory([], burst).length, 5);
  });

  it('drops a history replay the live feed already holds', () => {
    const replayed = mergeHistory(burst, burst);
    assert.equal(replayed.length, 5);
    // And again, a pass later: a reconnect must not double every row.
    assert.equal(mergeHistory(replayed, burst).length, 5);
  });

  it('treats two records that differ only in field order as one event', () => {
    const left = { at: '2026-11-16T10:00:00.000Z', name: 'a', type: 'ran', actions: [] };
    const right = { actions: [], type: 'ran', name: 'a', at: '2026-11-16T10:00:00.000Z' };
    assert.equal(mergeHistory([left], [right]).length, 1);
  });

  it('collapses the same event replayed from the history and held by the live feed', () => {
    const event = { at: '2026-11-16T10:00:00.000Z', name: 'a', type: 'ran', actions: [] };
    assert.equal(mergeHistory([event], [{ ...event }]).length, 1);
  });
});

describe('mergeHistory never deduplicates live against live (W10b)', () => {
  const event = { at: '2026-11-16T10:00:00.000Z', name: 'evening lights', type: 'error', error: 'device 0 did not answer' };

  it('keeps two live arrivals that are identical in every field', () => {
    // A retry storm, or the same error fired twice inside one millisecond. Content alone cannot
    // tell these apart, so the feed must not decide they are one event.
    const merged = mergeHistory([], [event, { ...event }]);
    assert.equal(merged.length, 2);
    assert.deepEqual(merged[0], event);
    assert.deepEqual(merged[1], event);
  });

  it('keeps them one arrival at a time, the way the live stream delivers them', () => {
    const first = appendEvent([], event);
    const second = appendEvent(first, { ...event });
    assert.equal(second.length, 2);
    // And a history replay of the same list still adds nothing on top of them.
    assert.equal(mergeHistory([event], second).length, 2);
  });

  it('keeps two history entries that repeat one record, on load and after a reconnect (positive control)', () => {
    // Deduplication is a history-against-live relation, never history against history.
    assert.equal(mergeHistory([event, { ...event }], []).length, 2);
    // A reconnect still drops a history entry the live feed already holds, so it never doubles.
    assert.equal(mergeHistory([event, { ...event }], [{ ...event }]).length, 1);
  });
});

describe('the feed lists the newer arrival first within one millisecond (W10b)', () => {
  const at = '2026-11-16T10:00:05.000Z';
  const older = { at, name: 'evening lights', type: 'error', error: 'arrival-A' };
  const newer = { at, name: 'evening lights', type: 'error', error: 'arrival-B' };

  it('puts a new arrival above one that shares its stamp', () => {
    const feed = appendEvent(appendEvent([], older), newer);
    assert.deepEqual(feed.map((event) => event.error), ['arrival-B', 'arrival-A']);
  });

  it('puts the live feed above a history replay of the same instant', () => {
    const merged = mergeHistory([older], [newer]);
    assert.deepEqual(merged.map((event) => event.error), ['arrival-B', 'arrival-A']);
  });

  it('puts a newer history arrival above an older one that shares its stamp', () => {
    // The service serves the history oldest-first: A arrived before B.
    const merged = mergeHistory([older, newer], []);
    assert.deepEqual(merged.map((event) => event.error), ['arrival-B', 'arrival-A']);
  });

  it('still orders strictly newer events first across different stamps (positive control)', () => {
    const late = { at: '2026-11-16T10:00:06.000Z', name: 'evening lights', type: 'error', error: 'later' };
    const feed = appendEvent([newer, older], late);
    assert.deepEqual(feed.map((event) => event.error), ['later', 'arrival-B', 'arrival-A']);
  });
});

describe('eventKey', () => {
  it('is stable across key order and unique across content', () => {
    const one = { at: 'x', name: 'a', type: 'ran' };
    const same = { type: 'ran', at: 'x', name: 'a' };
    const other = { at: 'x', name: 'a', type: 'error' };
    assert.equal(eventKey(one), eventKey(same));
    assert.notEqual(eventKey(one), eventKey(other));
  });
});

describe('anchorScrollTop (M4)', () => {
  it('holds the row a scrolled-up reader is on when content grows above it', () => {
    assert.equal(anchorScrollTop({ scrollTop: 120, addedAbove: 48 }), 168);
  });

  it('leaves a reader at the top at the top, where the newest event is', () => {
    assert.equal(anchorScrollTop({ scrollTop: 0, addedAbove: 48 }), 0);
  });

  it('does not move backwards when the content shrank', () => {
    assert.equal(anchorScrollTop({ scrollTop: 120, addedAbove: -40 }), 120);
  });
});

describe('FEED_LIMIT', () => {
  it('is the history the extension holds, and the cap the feed keeps', () => {
    assert.equal(FEED_LIMIT, 200);
    const many = Array.from({ length: 250 }, (_, index) => ({
      at: `2026-11-16T10:00:${String(index % 60).padStart(2, '0')}.000Z`,
      name: `n${index}`,
      type: 'ran',
    }));
    assert.equal(mergeHistory(many, [], FEED_LIMIT).length, FEED_LIMIT);
  });
});

describe('a link that has not answered yet is not offline (F-2)', () => {
  it('says loading while the broker has not been heard from and nothing failed', () => {
    assert.equal(listState({ connected: undefined, loaded: false, stateLoaded: undefined, count: 0 }), 'loading');
  });

  it('does not say the console is connected or the broker offline in that window', () => {
    const text = listStateText('loading', { heard: false });
    assert.match(text, /waiting for its first answer/);
    assert.doesNotMatch(text, /is connected|hasn't heard|offline/);
  });

  it('keeps the connected loading sentence once the stream has answered', () => {
    assert.match(listStateText('loading', { heard: true }), /The console is connected/);
  });

  it('still says offline once something reported the broker down', () => {
    assert.equal(listState({ connected: false, loaded: false, count: 0 }), 'offline');
  });
});
