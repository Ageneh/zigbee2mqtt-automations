import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  autoDismisses,
  listState,
  listStateText,
  mergeHistory,
  plural,
  reloadFailureText,
  reloadSummary,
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
  it('names the extension and its topic while waiting, and no plumbing', () => {
    const text = listStateText('waiting', { baseTopic: 'home/zigbee2mqtt' });
    assert.match(text, /home\/zigbee2mqtt has not published the automations yet/);
    assert.match(text, /Check that the extension is installed/);
    assert.doesNotMatch(text, /broker/i);
  });

  it('names the default topic when the console does not know it', () => {
    assert.match(listStateText('waiting'), /zigbee2mqtt has not published the automations yet/);
  });

  it('marks a stale copy as last known', () => {
    assert.match(listStateText('stale'), /has not republished since the connection dropped\. Last known\./);
  });

  it('says nothing for the states the screen already shows', () => {
    for (const state of ['offline', 'loading', 'empty', 'ready']) {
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

describe('mergeHistory', () => {
  const first = { at: '2026-01-01T10:00:00.000Z', name: 'a', type: 'ran' };
  const second = { at: '2026-01-01T10:05:00.000Z', name: 'a', type: 'triggered' };
  const third = { at: '2026-01-01T10:10:00.000Z', name: 'b', type: 'error' };

  it('orders the merged list newest first', () => {
    const merged = mergeHistory([second, first], [third], 200);
    assert.deepEqual(merged, [third, second, first]);
  });

  it('counts an event once when the history and the stream both carry it', () => {
    const merged = mergeHistory([second, first], [third, second], 200);
    assert.deepEqual(merged, [third, second, first]);
  });

  it('keeps distinct events that share a timestamp', () => {
    const left = { at: '2026-01-01T10:00:00.000Z', name: 'a', type: 'ran' };
    const right = { at: '2026-01-01T10:00:00.000Z', name: 'b', type: 'ran' };
    assert.equal(mergeHistory([left], [right], 200).length, 2);
  });

  it('caps the result at the limit', () => {
    assert.deepEqual(mergeHistory([second, first], [third], 2), [third, second]);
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
