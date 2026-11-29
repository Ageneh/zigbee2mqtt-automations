import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { blockedSentence, DISPLAY_PLACEHOLDER, clock, definitionStaleNote, definitionStaleness, displayText, engineSentence, errorPill, failureText, formatTime, humanise, kindLabel, lastErrorSentence, loadErrorSentence, recordFollowsPress, relative, staleWriteRefusal, STALE_WRITE_SENTENCE } from '../src/format.js';

// The console has one vocabulary for time: a table wants a clock time, a tooltip the absolute
// stamp, a feed row "12 min ago". Every case below is a string a person reads.

const NOW = new Date('2026-11-17T22:41:00').getTime();

/**
 * @param {number} milliseconds offset from the fixed clock
 * @returns {string} ISO timestamp
 */
function offset(milliseconds) {
  return new Date(NOW + milliseconds).toISOString();
}

describe('formatTime', () => {
  it('shows the clock time for a stamp from today', () => {
    assert.match(formatTime(new Date().toISOString()), /\d{1,2}:\d{2}/);
  });

  it('shows the date and time for another day', () => {
    assert.match(formatTime('2020-01-02T03:04:00'), /2020/);
  });

  it('shows an em dash when there is no stamp', () => {
    assert.equal(formatTime(undefined), '—');
    assert.equal(formatTime(null), '—');
    assert.equal(formatTime(''), '—');
  });

  it('shows an em dash for a stamp that is not a date', () => {
    assert.equal(formatTime('not a date'), '—');
  });
});

describe('relative', () => {
  it('shows an em dash when there is no stamp', () => {
    assert.equal(relative(undefined, NOW), '—');
    assert.equal(relative('', NOW), '—');
    assert.equal(relative('not a date', NOW), '—');
  });

  it('calls anything under a minute "just now"', () => {
    assert.equal(relative(offset(-59_000), NOW), 'just now');
    assert.equal(relative(offset(59_000), NOW), 'just now');
  });

  it('counts minutes in both directions', () => {
    assert.equal(relative(offset(47 * 60_000), NOW), 'in 47 min');
    assert.equal(relative(offset(-12 * 60_000), NOW), '12 min ago');
    assert.equal(relative(offset(-60 * 60_000), NOW), '1 h ago');
  });

  it('counts hours up to a day', () => {
    assert.equal(relative(offset(-5 * 3_600_000), NOW), '5 h ago');
    assert.equal(relative(offset(3 * 3_600_000), NOW), 'in 3 h');
  });

  it('names the neighbouring day instead of a number of hours', () => {
    assert.equal(relative(offset(-26 * 3_600_000), NOW), 'yesterday');
    assert.equal(relative(offset(26 * 3_600_000), NOW), 'tomorrow');
  });

  it('falls back to the date beyond two days', () => {
    const text = relative(offset(-3 * 24 * 3_600_000), NOW);
    assert.notEqual(text, 'yesterday');
    assert.match(text, /2026/);
  });
});

describe('clock', () => {
  it('shows the time of day', () => {
    assert.equal(clock('2026-11-17T22:41:00'), '22:41');
    assert.equal(clock('2026-11-17T09:05:00'), '09:05');
  });

  it('shows an em dash when there is nothing to show', () => {
    assert.equal(clock(undefined), '—');
    assert.equal(clock('not a date'), '—');
  });
});

describe('humanise', () => {
  it('turns a friendly name the device list knows into a quoted name', () => {
    const devices = [{ friendly_name: 'Kitchen Plug', ieee_address: '0x00158d0001a2b3c4' }];
    assert.equal(
      humanise('action[0]: action entity #Kitchen Plug# not found', { devices }),
      'Action 1: action entity “Kitchen Plug” not found',
    );
  });

  it('resolves an ieee address to the friendly name the person picked', () => {
    const devices = [{ friendly_name: 'Lamp', ieee_address: '0x00158d0001a2b3c4' }];
    assert.equal(
      humanise("event condition is false for entity #0x00158d0001a2b3c4# attribute 'state' is 'OFF' not 'ON'", { devices }),
      "event condition is false for entity “Lamp” attribute 'state' is 'OFF' not 'ON'",
    );
  });

  it('keeps an id the device list does not know, still quoted', () => {
    assert.equal(humanise('entity #Missing# not found', { devices: [] }), 'entity “Missing” not found');
    assert.equal(humanise('entity #Missing# not found'), 'entity “Missing” not found');
  });

  it('handles several markers in one message', () => {
    const devices = [{ friendly_name: 'Lamp', ieee_address: '0x00158d0001a2b3c4' }];
    assert.equal(
      humanise('copied #0x00158d0001a2b3c4# onto #Missing#', { devices }),
      'copied “Lamp” onto “Missing”',
    );
  });

  it('numbers entries one higher than the engine does', () => {
    assert.equal(humanise('trigger[0] and condition[1] and action[2]'), 'Trigger 1 and Condition 2 and Action 3');
  });

  it('strips the validation prefix', () => {
    assert.equal(humanise('config validation error: after #18:00# is not a time'), 'after “18:00” is not a time');
  });

  it('turns the engine snake-case keys into words', () => {
    assert.equal(humanise('payload_off ignored, turn_off_after not set'), 'payload off ignored, turn off after not set');
  });

  it('returns an empty string for no text', () => {
    assert.equal(humanise(undefined), '');
    assert.equal(humanise(''), '');
  });

  // W13: a blank YAML value reaches the console as `#null#` in the positions that hold something
  // other than a name — a duration, a time — and must not print its word into a sentence.
  it('describes a marker that carries no value instead of printing null', () => {
    assert.equal(humanise('turn_off_after #null# is not a number of seconds'), 'turn off after an empty value is not a number of seconds');
    assert.equal(humanise('trigger for #null# is not a number of seconds'), 'trigger for an empty value is not a number of seconds');
    assert.doesNotMatch(humanise('trigger for #null# is not a number of seconds'), /null|no name/);
  });
});

describe('loadErrorSentence', () => {
  // W13: the rejection the extension publishes is now read on the list and the detail page, so a
  // blank value in the definition must not reach the owner as a name or as `null`.
  it('names the empty value a blank definition key carries, not a name', () => {
    const sentence = loadErrorSentence({ path: 'action[0]', message: 'turn_off_after #null# is not a number of seconds' });
    assert.equal(
      sentence,
      'Not armed: the extension rejected it when it loaded it (Action 1): turn off after an empty value is not a number of seconds.',
    );
  });
});

describe('kindLabel', () => {
  it('names each trigger kind', () => {
    assert.equal(kindLabel('suncalc'), 'sun');
    assert.equal(kindLabel('time'), 'time');
    assert.equal(kindLabel('event'), 'event');
    assert.equal(kindLabel('something new'), 'event');
  });
});

describe('displayText', () => {
  it('replaces a bidi override with a visible placeholder', () => {
    // U+202E makes what follows read in the wrong direction.
    assert.equal(displayText('In\u202evoice'), `In${DISPLAY_PLACEHOLDER}voice`);
  });

  it('replaces a NUL and other control characters', () => {
    assert.equal(displayText('a\u0000b'), `a${DISPLAY_PLACEHOLDER}b`);
    assert.equal(displayText('a\u001bb'), `a${DISPLAY_PLACEHOLDER}b`);
    assert.equal(displayText('a\u009fb'), `a${DISPLAY_PLACEHOLDER}b`);
  });

  it('replaces the bidi embeddings and isolates', () => {
    // U+2067 opens a right-to-left isolate; U+202D is a left-to-right override.
    assert.equal(displayText('a\u2067b'), `a${DISPLAY_PLACEHOLDER}b`);
    assert.equal(displayText('a\u202db'), `a${DISPLAY_PLACEHOLDER}b`);
  });

  it('keeps an Arabic name, including its letter mark', () => {
    // U+061C is the Arabic letter mark: part of the name, not an attack.
    assert.equal(displayText('\u061c\u0627\u0644\u0636\u0648\u0621'), '\u061c\u0627\u0644\u0636\u0648\u0621');
  });

  it('keeps a Hebrew name, including the left-to-right mark', () => {
    // U+200E keeps a number reading in the right order inside the Hebrew text.
    assert.equal(displayText('\u05d0\u05d5\u05e8 \u200e12'), '\u05d0\u05d5\u05e8 \u200e12');
  });

  it('keeps an emoji sequence joined by a zero-width joiner', () => {
    // U+200D joins the woman and the laptop into one glyph; U+FE0F selects the emoji form.
    assert.equal(displayText('\u{1f469}\u200d\u{1f4bb}'), '\u{1f469}\u200d\u{1f4bb}');
    assert.equal(displayText('\u{1f468}\u200d\u{1f469}\u200d\u{1f467}'), '\u{1f468}\u200d\u{1f469}\u200d\u{1f467}');
  });

  it('keeps a zero-width non-joiner and a soft hyphen', () => {
    assert.equal(displayText('\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645'), '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645');
    assert.equal(displayText('Wohnzimmer\u00adlampe'), 'Wohnzimmer\u00adlampe');
  });

  it('leaves ordinary text alone', () => {
    assert.equal(displayText('Evening lights'), 'Evening lights');
    assert.equal(displayText('K\u00fcche \u2014 \u201eLicht\u201c'), 'K\u00fcche \u2014 \u201eLicht\u201c');
    assert.equal(displayText(undefined), '');
    assert.equal(displayText(null), '');
  });

  it('keeps the engine text safe through humanise', () => {
    assert.equal(humanise('a\u202eb'), `a${DISPLAY_PLACEHOLDER}b`);
  });
});

describe('definitionStaleNote', () => {
  // The published hash covers the whole definition, `active` included, so it can only ever say that
  // the two copies differ. The note may not name a part that changed, and may not call either side
  // the current one.
  it('says the copies differ and that any part may have moved', () => {
    const note = definitionStaleNote({ stale: true });
    assert.match(note, /this page and the extension hold different versions of this automation/);
    assert.match(note, /may differ in any part/);
    assert.match(note, /are not shown/);
    assert.doesNotMatch(note, /not the ones the extension holds/);
    assert.doesNotMatch(note, /is the current one/);
    assert.doesNotMatch(note, /The extension holds a different version/);
  });

  it('says nothing while this page’s own change is in flight', () => {
    // The extension publishes the new hash before the page's re-read returns, so a mutation made
    // here would otherwise read as a change made out of band.
    assert.equal(definitionStaleNote({ stale: true, pending: true }), undefined);
  });

  it('says nothing when the copies agree', () => {
    // The positive control: a note that always rendered would pass the two tests above.
    assert.equal(definitionStaleNote({ stale: false }), undefined);
    assert.equal(definitionStaleNote({}), undefined);
    assert.equal(definitionStaleNote(), undefined);
  });
});

describe('definitionStaleness', () => {
  // The card withholds its copy exactly when it has a sentence to explain that with, so a card that
  // hides its rows never does so silently.
  it('withholds the copy and explains it when the two versions differ', () => {
    const state = definitionStaleness({ published: 'v2', loadedHash: 'v1' });
    assert.equal(state.stale, true);
    assert.equal(state.withheld, true);
    assert.match(state.note, /hold different versions of this automation/);
  });

  it('compares the version of the copy on screen, which is the only version it is given', () => {
    // A save conflict moves the page's save token to the version on disk while the copy on screen
    // stays the one the person read. This function has no token input, so it cannot mistake one for
    // the other: equal hashes mean the copies agree.
    assert.equal(definitionStaleness({ published: 'v1', loadedHash: 'v1' }).stale, false);
    assert.equal(definitionStaleness({ published: 'v1', loadedHash: 'v1' }).withheld, false);
  });

  it('says nothing and withholds nothing when the versions agree or the hash is unknown', () => {
    // The positive control: a card that always withheld would pass the tests above.
    assert.deepEqual(definitionStaleness({ published: 'v1', loadedHash: 'v1' }), { stale: false, withheld: false, note: undefined });
    assert.equal(definitionStaleness({ published: undefined, loadedHash: 'v1' }).withheld, false);
    assert.equal(definitionStaleness({ published: 'v1', loadedHash: undefined }).withheld, false);
    assert.equal(definitionStaleness().withheld, false);
  });

  it('keeps the copy and the note quiet while this page’s own change is in flight', () => {
    // A toggle or an edit, and the save whose re-read is still running, publish the new hash before
    // the page's own read returns. The person's own change is not a disagreement.
    for (const operation of ['toggle', 'edit']) {
      assert.deepEqual(definitionStaleness({ published: 'v2', loadedHash: 'v1', operation }), { stale: true, withheld: false, note: undefined });
    }
    assert.deepEqual(definitionStaleness({ published: 'v2', loadedHash: 'v1', saving: true }), { stale: true, withheld: false, note: undefined });
  });

  it('still explains a disagreement while Test or Run is in flight', () => {
    // Test and Run change nothing, so they must not suppress the note on a card that has already
    // said the copies differ: otherwise the rows vanish with no explanation.
    for (const operation of ['test', 'run']) {
      const state = definitionStaleness({ published: 'v2', loadedHash: 'v1', operation });
      assert.equal(state.stale, true);
      assert.equal(state.withheld, true);
      assert.match(state.note, /hold different versions of this automation/);
    }
  });
});

describe('errorPill', () => {
  // One rule, read by the list and the detail page: a late or missed trigger is a warning, a failure
  // is critical only while it is still the current state.
  it('warns for a late or missed trigger and never calls it critical', () => {
    const record = { at: '2026-11-17T10:00:00.000Z', kind: 'missed', message: 'trigger #08:00:00# was missed' };
    assert.equal(errorPill({ last_error: record }), 'fd-pill--warn');
    assert.equal(errorPill({ last_error: { ...record, kind: 'late' } }), 'fd-pill--warn');
  });

  it('calls a current failure critical and one a later run superseded not', () => {
    const record = { at: '2026-11-17T10:00:00.000Z', kind: 'error', message: 'action[0] #desk# not found, so this action was skipped' };
    assert.equal(errorPill({ last_run: { at: '2026-11-17T10:00:00.000Z' }, last_error: record }), 'fd-pill--crit');
    assert.equal(errorPill({ last_run: { at: '2026-11-17T10:05:00.000Z' }, last_error: record }), '');
  });
});

describe('recordFollowsPress', () => {
  // The engine's state frame arrives after the run's own answer, so a record the page already held
  // when Run was pressed belongs to an earlier run and is not this run's reason.
  it('accepts a record newer than anything the press-time summary carried', () => {
    const before = { last_run: { at: '2026-11-17T10:00:00.000Z' }, last_error: { at: '2026-11-17T10:00:00.000Z' } };
    assert.equal(recordFollowsPress({ last_error: { at: '2026-11-17T10:00:01.000Z' } }, before), true);
    assert.equal(recordFollowsPress({ last_error: { at: '2026-11-17T10:00:00.000Z' } }, before), false);
    assert.equal(recordFollowsPress({ last_error: { at: '2026-11-17T09:59:59.000Z' } }, before), false);
  });

  it('rejects a record the page held even when no run was ever recorded', () => {
    // A fire that threw before the engine recorded a run leaves a record with no last_run. Comparing
    // only the run would accept that record as the reason for a press made after it.
    const before = { last_error: { at: '2026-11-17T10:00:00.000Z' } };
    assert.equal(recordFollowsPress({ last_error: { at: '2026-11-17T10:00:00.000Z' } }, before), false);
    assert.equal(recordFollowsPress({ last_error: { at: '2026-11-17T10:00:01.000Z' } }, before), true);
  });

  it('accepts the first record when the page held none', () => {
    // The positive control: the first run after a page load has nothing earlier to compare.
    assert.equal(recordFollowsPress({ last_error: { at: '2026-11-17T10:00:01.000Z' } }, undefined), true);
    assert.equal(recordFollowsPress({ last_error: { at: '2026-11-17T10:00:01.000Z' } }, {}), true);
  });

  it('has nothing to accept when the summary carries no record', () => {
    assert.equal(recordFollowsPress({ last_run: { at: '2026-11-17T10:00:01.000Z' } }, undefined), false);
  });
});

describe('failureText and lastErrorSentence', () => {
  // A webhook id is a capability: the console promises never to print one whole, and the failure
  // path is where the engine quotes it back. Both surfaces read this one sentence.
  const WEBHOOK_FAILURE = {
    kind: 'error',
    message: 'action[1] webhook failed: HTTP 500 while calling http://homeassistant.local:8123/api/webhook/guest-mode-7f3a9c1e',
  };

  it('turns a webhook failure into the console sentence, with no URL', () => {
    const text = lastErrorSentence({ last_error: WEBHOOK_FAILURE });
    assert.equal(text, 'Action 2: the webhook did not answer (HTTP 500)');
    assert.doesNotMatch(text, /guest-mode|https?:/);
  });

  it('redacts a URL quoted by any other failure', () => {
    assert.equal(
      failureText('could not reach http://homeassistant.local:8123/api/states/light.hall'),
      'could not reach homeassistant.local:8123/api/states/…',
    );
  });

  it('keeps the device vocabulary for a failure that names an entity', () => {
    const devices = [{ friendly_name: 'Lamp', ieee_address: '0x00158d0001a2b3c4' }];
    assert.equal(
      failureText('action[0]: action entity #0x00158d0001a2b3c4# not found', { devices }),
      'Action 1: action entity “Lamp” not found',
    );
  });

  it('still says a late or missed trigger in the console words', () => {
    assert.equal(lastErrorSentence({ last_error: { kind: 'missed' } }), 'The trigger did not run: it was skipped as missed.');
  });
});

// W5: the engine's own sentence is the fact, so the console renders it, with the log syntax it
// writes made readable. A sentence the console used to paraphrase must not change the engine's
// words, and a friendly name must not be re-spelled.
describe('engineSentence', () => {
  const devices = [{ friendly_name: 'lamp_hall', ieee_address: '0x00158d0000000001' }];

  it('resolves a marker to the friendly name and keeps the engine’s words', () => {
    const text = engineSentence("entity #lamp_hall# attribute 'state' is 'unavailable'", { devices });
    assert.equal(text, "entity “lamp_hall” attribute 'state' is 'unavailable'");
  });

  it('renders the engine’s unreadable-value sentence as written', () => {
    const text = engineSentence("event condition is false for entity #lamp_hall#: it is unavailable, so attribute 'state' could not be read", { devices });
    assert.equal(text, "event condition is false for entity “lamp_hall”: it is unavailable, so attribute 'state' could not be read");
  });

  it('renders the engine’s absent-attribute sentence as written', () => {
    const text = engineSentence("event condition is false for entity #lamp_hall#: it does not report attribute 'brightness' in its current state", { devices });
    assert.match(text, /does not report attribute 'brightness' in its current state/);
  });

  // W5 F7: a trigger that names `unavailable` compared and matched. The engine's own line says so,
  // and the console must not add a claim that it cannot be compared.
  it('keeps a trigger that asks for the unreadable value comparable', () => {
    const text = engineSentence('lamp_hall.state = "unavailable" = "unavailable"', { devices });
    assert.equal(text, 'lamp_hall.state = "unavailable" = "unavailable"');
    assert.doesNotMatch(text, /cannot be compared/);
  });

  it('keeps the comparator the engine printed on a refused unreadable value', () => {
    const text = engineSentence('lamp_hall.state = "unavailable" = "ON"', { devices });
    assert.equal(text, 'lamp_hall.state = "unavailable" = "ON"');
  });

  it('turns an engine path into the console’s words for the same place', () => {
    const text = engineSentence('config validation error: entity #lamp_hall# not found at action[0]', { devices });
    assert.equal(text, 'entity “lamp_hall” not found at Action 1');
  });

  it('never un-snakes a friendly name that carries an underscore', () => {
    const text = engineSentence('entity #lamp_hall# not found', { devices });
    assert.match(text, /“lamp_hall”/);
    assert.doesNotMatch(text, /lamp hall/);
  });

  it('keeps the engine’s comparison words for a value that simply did not match', () => {
    const text = engineSentence("entity #lamp_hall# attribute 'state' is 'OFF' not 'ON'", { devices });
    assert.equal(text, "entity “lamp_hall” attribute 'state' is 'OFF' not 'ON'");
  });
});

// A log line the console must print but cannot restate — an error, a skip reason — keeps the
// humaniser, which turns `action[0]` and `payload_off` into words.
describe('a log line the console has to print', () => {
  it('renders an engine message with its log syntax made readable', () => {
    const text = humanise('action[0]: action entity #Missing# not found, payload_off ignored');
    assert.equal(text, 'Action 1: action entity “Missing” not found, payload off ignored');
  });
});

// F8: the sentence a blocked rule shows, from the position the engine publishes and no engine key.
describe('blockedSentence', () => {
  it('names the condition by its place in the definition, one-based', () => {
    assert.equal(
      blockedSentence({ at: '2026-11-17T11:40:00.000Z', condition_index: 1 }),
      'Triggered, but condition 2 did not hold, so nothing ran.',
    );
  });

  it('says a condition without inventing a number when the position is absent', () => {
    assert.equal(
      blockedSentence({ at: '2026-11-17T11:40:00.000Z' }),
      'Triggered, but a condition did not hold, so nothing ran.',
    );
  });

  it('says nothing for a summary with no block', () => {
    assert.equal(blockedSentence(undefined), '');
    assert.equal(blockedSentence({}), '');
  });

  // W5: a device that is offline is why the condition did not hold, and the row says so.
  it('names why the condition did not hold when the extension publishes a reason', () => {
    const devices = [{ friendly_name: 'lamp_hall', ieee_address: '0x00158d0000000001' }];
    const sentence = blockedSentence(
      { at: '2026-11-17T11:40:00.000Z', condition_index: 0, reason: "entity #lamp_hall# attribute 'state' is 'unavailable'" },
      { devices },
    );
    assert.match(sentence, /^Triggered, but condition 1 did not hold, so nothing ran\./);
    assert.match(sentence, /Entity “lamp_hall” attribute/);
    assert.match(sentence, /unavailable/);
  });

  // W5 F3: the engine's own sentence follows a full stop, so it must not begin lowercase.
  it('capitalises an engine sentence the console appends', () => {
    const devices = [{ friendly_name: 'lamp_hall', ieee_address: '0x00158d0000000001' }];
    const sentence = blockedSentence(
      {
        at: '2026-11-17T11:40:00.000Z',
        condition_index: 0,
        reason: "event condition is false for entity #lamp_hall#: it is unavailable, so attribute 'state' could not be read",
      },
      { devices },
    );
    assert.match(sentence, /nothing ran\. Event condition is false for entity “lamp_hall”: it is unavailable/);
    assert.doesNotMatch(sentence, /nothing ran\. event/);
  });
});

// F4: the one engine sentence a toggle turns into the console's own, so a stale write says what
// changed and what to do instead of printing the extension's wording.
describe('staleWriteRefusal', () => {
  it('recognises the refusal the extension sends for a hash it has moved past', () => {
    assert.equal(staleWriteRefusal('definition changed since it was read'), true);
  });

  it('leaves every other failure to its own wording', () => {
    assert.equal(staleWriteRefusal('unknown automation gate'), false);
    assert.equal(staleWriteRefusal(undefined), false);
  });

  it('names the rule and the control that re-reads it, without the file name', () => {
    assert.match(STALE_WRITE_SENTENCE, /edited elsewhere/);
    assert.match(STALE_WRITE_SENTENCE, /Reload/);
    assert.match(STALE_WRITE_SENTENCE, /^Not changed:/);
    assert.doesNotMatch(STALE_WRITE_SENTENCE, /\.yaml/);
  });
});
