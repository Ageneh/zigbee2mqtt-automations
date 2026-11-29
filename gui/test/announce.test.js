import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  activeChangeSentences,
  activeStates,
  announce,
  announcement,
  sceneRunKey,
  sceneRunSentence,
} from '../src/announce.js';

// A state change that arrives from the extension is invisible to a screen reader: the row's text
// changes and nothing is spoken. These are the sentences the shell's one live region carries, and
// the two rules that make them speakable at all — a region only speaks when its text changes, and
// the first state a console reads is not a change.

/**
 * A scheduler the test runs by hand.
 *
 * @returns {{schedule: (callback: () => void, delay: number) => void, run: () => void}} the fake scheduler
 */
function scheduler() {
  const queue = [];
  return {
    schedule: (callback) => queue.push(callback),
    run: () => {
      for (const callback of queue.splice(0)) callback();
    },
  };
}

const AT = '2026-11-28T18:30:00.000Z';
const NOW = Date.parse(AT);

describe('announce', () => {
  it('writes the sentence into the shell region on the next task', () => {
    const fake = scheduler();
    announce('Hall light on motion is now inactive.', { schedule: fake.schedule });
    assert.equal(announcement.value, '', 'the region was written in the same task as the clear');
    fake.run();
    assert.equal(announcement.value, 'Hall light on motion is now inactive.');
  });

  it('clears first, so the same sentence twice speaks twice', () => {
    const fake = scheduler();
    announce('Evening is now active.', { schedule: fake.schedule });
    fake.run();
    announce('Evening is now active.', { schedule: fake.schedule });
    assert.equal(announcement.value, '', 'a repeated sentence never changed the region');
    fake.run();
    assert.equal(announcement.value, 'Evening is now active.');
  });

  it('lets the last of two calls in one task win', () => {
    const fake = scheduler();
    announce('first', { schedule: fake.schedule });
    announce('second', { schedule: fake.schedule });
    fake.run();
    assert.equal(announcement.value, 'second');
  });
});

describe('activeChangeSentences', () => {
  const automations = [
    { name: 'Porch light dusk to dawn', active: false },
    { name: 'Hall light on motion', active: true },
  ];

  it('says nothing on the first state the console reads', () => {
    assert.deepEqual(activeChangeSentences(new Map(), automations), []);
  });

  it('says one sentence for an automation that was switched off', () => {
    const before = activeStates([{ name: 'Porch light dusk to dawn', active: true }, { name: 'Hall light on motion', active: true }]);
    assert.deepEqual(activeChangeSentences(before, automations), ['Porch light dusk to dawn is now inactive.']);
  });

  it('says one sentence for an automation that was switched on', () => {
    const before = activeStates([{ name: 'Hall light on motion', active: false }]);
    assert.deepEqual(activeChangeSentences(before, [{ name: 'Hall light on motion', active: true }]), [
      'Hall light on motion is now active.',
    ]);
  });

  it('says nothing when nothing changed', () => {
    const before = activeStates(automations);
    assert.deepEqual(activeChangeSentences(before, automations), []);
  });

  it('says nothing about an automation it has never seen', () => {
    const before = activeStates([{ name: 'Hall light on motion', active: true }]);
    assert.deepEqual(activeChangeSentences(before, [{ name: 'Evening scene', active: true }]), []);
  });

  it('keeps a bidi override out of the spoken sentence', () => {
    const before = activeStates([{ name: 'safe ‮evil‬', active: true }]);
    const [sentence] = activeChangeSentences(before, [{ name: 'safe ‮evil‬', active: false }]);
    assert.doesNotMatch(sentence, /[‪-‮⁦-⁩]/);
  });

  it('skips a change this console itself wrote, so the row is the only one that speaks', () => {
    const before = activeStates([{ name: 'Hall light on motion', active: true }]);
    const written = new Map([['Hall light on motion', false]]);
    assert.deepEqual(activeChangeSentences(before, [{ name: 'Hall light on motion', active: false }], written), []);
  });

  it('still speaks a change nobody here wrote', () => {
    const before = activeStates([{ name: 'Hall light on motion', active: false }]);
    // The console wrote "off"; the publish says "on" — someone else made that change.
    const written = new Map([['Hall light on motion', false]]);
    assert.deepEqual(activeChangeSentences(before, [{ name: 'Hall light on motion', active: true }], written), [
      'Hall light on motion is now active.',
    ]);
  });
});

describe('sceneRunKey', () => {
  it('is empty for a scene that has never run', () => {
    assert.equal(sceneRunKey({ name: 'Evening' }), '');
    assert.equal(sceneRunKey(undefined), '');
  });

  it('is the run timestamp when the scene has run', () => {
    assert.equal(sceneRunKey({ name: 'Evening', last_run: { at: AT } }), AT);
  });
});

describe('sceneRunSentence', () => {
  it('names the scene, how long ago it ran and what the engine made of it', () => {
    assert.equal(
      sceneRunSentence({ name: 'Evening', last_run: { at: AT, outcome: 'ran' } }, NOW),
      'Scene “Evening” ran just now · ran.',
    );
  });

  it('leaves the outcome out when the extension recorded none', () => {
    assert.equal(sceneRunSentence({ name: 'Evening', last_run: { at: AT } }, NOW), 'Scene “Evening” ran just now.');
  });

  it('says nothing when the run has no readable time', () => {
    assert.equal(sceneRunSentence({ name: 'Evening', last_run: { at: 'not a date' } }, NOW), '');
    assert.equal(sceneRunSentence({ name: 'Evening' }, NOW), '');
  });
});
