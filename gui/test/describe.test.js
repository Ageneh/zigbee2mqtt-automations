import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  EVENT_TYPES,
  SUN_CONDITION_EVENTS,
  SUN_CONDITION_HELP,
  SUN_CONDITION_LABEL,
  describeAction,
  describeCondition,
  describeEvent,
  describeTrigger,
  eventTypeLabel,
  redactWebhookUrls,
  sunEventUnavailable,
  webhookTarget,
} from '../src/describe.js';

// Entries below are the shapes `src/automations.ts` writes into a definition and into an event
// record. Each one becomes an identifier plus parts in words, never JSON.

const devices = [
  { friendly_name: 'Lamp', ieee_address: '0x00158d0001a2b3c4' },
  { friendly_name: 'Kitchen Plug', ieee_address: '0x00158d0001a2b3c5' },
];

describe('describeTrigger', () => {
  it('describes an event trigger', () => {
    const described = describeTrigger({ entity: 'Lamp', action: 'on', for: 30 });
    assert.equal(described.identifier, 'Lamp');
    assert.deepEqual(described.parts, [
      { key: 'action', value: 'turn on' },
      { key: 'for', value: 'at least 30 s' },
    ]);
  });

  it('says toggle instead of turn toggle', () => {
    const described = describeTrigger({ entity: 'Lamp', action: 'toggle' });
    assert.deepEqual(described.parts, [{ key: 'action', value: 'toggle' }]);
  });

  it('turns a turn action into words', () => {
    assert.deepEqual(describeTrigger({ entity: 'Lamp', action: 'on' }).parts, [{ key: 'action', value: 'turn on' }]);
    assert.deepEqual(describeTrigger({ entity: 'Lamp', action: 'off' }).parts, [{ key: 'action', value: 'turn off' }]);
    assert.deepEqual(describeTrigger({ entity: 'Lamp', action: 'turn_on' }).parts, [{ key: 'action', value: 'turn on' }]);
    assert.deepEqual(describeTrigger({ entity: 'Lamp', action: 'turn_off' }).parts, [{ key: 'action', value: 'turn off' }]);
  });

  it('prints a value that is not a turn action as it is', () => {
    const described = describeTrigger({ entity: '0x00158d0001a2b3c4', action: 'occupancy' });
    assert.deepEqual(described.parts, [{ key: 'action', value: 'occupancy' }]);
    assert.doesNotMatch(described.parts[0].value, /^turn /);
  });

  it('names the device the trigger points at', () => {
    assert.equal(describeTrigger({ entity: '0x00158d0001a2b3c4' }, { devices }).identifier, 'Lamp');
    assert.equal(describeTrigger({ entity: ['0x00158d0001a2b3c4', '0x00158d0001a2b3c5'] }, { devices }).identifier, 'Lamp, Kitchen Plug');
  });

  it('keeps an identifier no device claims', () => {
    assert.equal(describeTrigger({ entity: '0xffffffffffffffff' }, { devices }).identifier, '0xffffffffffffffff');
    assert.equal(describeTrigger({ entity: '0xffffffffffffffff' }).identifier, '0xffffffffffffffff');
  });

  it('describes the state and the comparison', () => {
    const described = describeTrigger({ entity: 'Lamp', attribute: 'brightness', above: 100 });
    assert.deepEqual(described.parts, [
      { key: 'attribute', value: 'brightness' },
      { key: 'above', value: '100' },
    ]);
  });

  it('describes a time trigger', () => {
    assert.deepEqual(describeTrigger({ kind: 'time', time: '18:00' }), {
      identifier: '',
      parts: [{ key: 'at', value: '18:00' }],
    });
  });

  it('describes a sun trigger', () => {
    assert.deepEqual(describeTrigger({ kind: 'suncalc', time: 'sunset' }), {
      identifier: '',
      parts: [{ key: 'at', value: 'sunset' }],
    });
  });

  // A definition's trigger has no `kind`: the extension only writes `kind` on the summary of a
  // `triggered` event. Reading `kind` alone sent every definition trigger down the event branch,
  // so a sunset automation described as nothing at all.
  it('describes a definition sun trigger from its own time', () => {
    assert.deepEqual(describeTrigger({ time: 'sunset', latitude: 52.52, longitude: 13.405 }), {
      identifier: '',
      parts: [{ key: 'at', value: 'sunset' }],
    });
  });

  it('reads a camel-case sun value in words', () => {
    assert.deepEqual(describeTrigger({ time: 'sunriseEnd' }).parts, [{ key: 'at', value: 'sunrise end' }]);
  });

  it('describes a definition clock trigger from its own time', () => {
    assert.deepEqual(describeTrigger({ time: '07:30:00' }), {
      identifier: '',
      parts: [{ key: 'at', value: '07:30:00' }],
    });
  });

  it('names how late a clock trigger ran', () => {
    // The engine carries the lateness on the trigger it fired, and the event feed is where a person
    // reads what happened. Without this the feed renders a late fire as an ordinary one.
    assert.deepEqual(describeTrigger({ time: '07:30:00', late_ms: 45_000 }), {
      identifier: '',
      parts: [
        { key: 'at', value: '07:30:00' },
        { key: '', value: '45 s late' },
      ],
    });
  });

  it('says nothing about lateness for a trigger that ran on time', () => {
    // The positive control for the branch above: a fire with no lateness must read as it always did.
    assert.deepEqual(describeTrigger({ time: '07:30:00', late_ms: 0 }), {
      identifier: '',
      parts: [{ key: 'at', value: '07:30:00' }],
    });
  });

  it('keeps an event trigger an event trigger when it carries no time', () => {
    const described = describeTrigger({ entity: 'Lamp', action: 'on' });
    assert.equal(described.identifier, 'Lamp');
    assert.deepEqual(described.parts, [{ key: 'action', value: 'turn on' }]);
  });

  it('lists several entities', () => {
    const described = describeTrigger({ entity: ['Lamp', 'Kitchen Plug'], action: 'off' });
    assert.equal(described.identifier, 'Lamp, Kitchen Plug');
  });

  it('says nothing for a missing trigger', () => {
    assert.deepEqual(describeTrigger(undefined), { identifier: '', parts: [] });
  });
});

describe('describeCondition', () => {
  it('describes an entity condition', () => {
    const described = describeCondition({ entity: 'Lamp', attribute: 'state', not_equal: 'OFF' });
    assert.equal(described.identifier, 'Lamp');
    assert.deepEqual(described.parts, [
      { key: 'attribute', value: 'state' },
      { key: 'is not', value: '“OFF”' },
    ]);
  });

  it('names the device the condition points at', () => {
    assert.equal(describeCondition({ entity: '0x00158d0001a2b3c5', state: 'ON' }, { devices }).identifier, 'Kitchen Plug');
    assert.equal(describeCondition({ entity: '0xffffffffffffffff' }, { devices }).identifier, '0xffffffffffffffff');
  });

  it('describes a time condition', () => {
    const described = describeCondition({ after: '18:00', weekday: ['mon', 'tue'] });
    assert.equal(described.identifier, '');
    assert.deepEqual(described.parts, [
      { key: 'after', value: '18:00' },
      { key: 'on', value: 'mon, tue' },
    ]);
  });

  it('describes a range', () => {
    const described = describeCondition({ between: '08:00-20:00' });
    assert.deepEqual(described.parts, [{ key: 'between', value: '08:00-20:00' }]);
  });

  it('says nothing for a missing condition', () => {
    assert.deepEqual(describeCondition(undefined), { identifier: '', parts: [] });
  });

  // A sun condition carries no date, so the sentence says from when it holds: from the sun event
  // until midnight, or from midnight until the sun event.
  it('describes a sun condition', () => {
    assert.deepEqual(describeCondition({ sun: 'sunset' }), { identifier: '', parts: [{ key: '', value: 'from sunset' }] });
  });

  it('reads a sun condition with an offset', () => {
    assert.deepEqual(describeCondition({ sun: 'sunset', offset: -30 }).parts, [
      { key: '', value: 'from 30 minutes before sunset' },
    ]);
    assert.deepEqual(describeCondition({ sun: 'sunrise', offset: 15 }).parts, [
      { key: '', value: 'from 15 minutes after sunrise' },
    ]);
  });

  it('says a before sun condition ends at the sun event', () => {
    assert.deepEqual(describeCondition({ sun: 'sunrise', after: false }).parts, [{ key: '', value: 'until sunrise' }]);
    assert.deepEqual(describeCondition({ sun: 'sunset', offset: -30, after: false }).parts, [
      { key: '', value: 'until 30 minutes before sunset' },
    ]);
  });

  it('says one minute in the singular', () => {
    assert.deepEqual(describeCondition({ sun: 'sunset', offset: -1 }).parts, [
      { key: '', value: 'from 1 minute before sunset' },
    ]);
  });

  it('reads an offset the file wrote as text', () => {
    assert.deepEqual(describeCondition({ sun: 'sunset', offset: '-30' }).parts, [
      { key: '', value: 'from 30 minutes before sunset' },
    ]);
  });

  // The sun condition's `after` is a true/false flag, not a clock time, and the time branch must not
  // pick it up.
  it('does not read the sun condition flag as a clock time', () => {
    assert.deepEqual(describeCondition({ sun: 'sunset', after: false }).parts, [{ key: '', value: 'until sunset' }]);
    assert.deepEqual(describeCondition({ after: '18:00' }).parts, [{ key: 'after', value: '18:00' }]);
  });
});

describe('sun condition vocabulary', () => {
  it('labels the condition in the reader words', () => {
    assert.equal(SUN_CONDITION_LABEL, 'Sun');
  });

  it('offers the two sun events the engine accepts', () => {
    assert.deepEqual(SUN_CONDITION_EVENTS.map((event) => event.value), ['sunrise', 'sunset']);
  });

  // The help states the day boundary instead of hiding it: a sun condition has no date.
  it('states the day boundary and the offset in its help', () => {
    assert.match(SUN_CONDITION_HELP, /midnight/);
    assert.match(SUN_CONDITION_HELP, /negative offset/);
  });

  // The help says where the place comes from instead of asking for coordinates nobody has.
  it('names the sun trigger as the source of the place, not the coordinates', () => {
    assert.match(SUN_CONDITION_HELP, /sun trigger/);
    assert.doesNotMatch(SUN_CONDITION_HELP, /these coordinates/);
  });
});

describe('describeAction', () => {
  it('describes an entity action with its payload', () => {
    const described = describeAction({ entity: 'Lamp', payload: { brightness: 180, color: 'red' } });
    assert.equal(described.identifier, 'Lamp');
    assert.deepEqual(described.parts, [
      { key: 'brightness', value: '180' },
      { key: 'color', value: 'red' },
    ]);
  });

  it('describes the payload sent when it turns off, and when', () => {
    const described = describeAction({
      entity: 'Lamp',
      payload: { state: 'ON' },
      payload_off: { state: 'OFF' },
      turn_off_after: 30,
    });
    assert.deepEqual(described.parts, [
      { key: 'state', value: 'ON' },
      { key: 'off state', value: 'OFF' },
      { key: 'turn off after', value: '30 s' },
    ]);
  });

  // A preset payload is a bare string, not an object, so the old object-only path dropped it and
  // the row said only the entity — a person could not tell whether it turns on or off.
  it('describes a preset payload in words', () => {
    assert.deepEqual(describeAction({ entity: 'Downstairs', payload: 'turn_on' }), {
      identifier: 'Downstairs',
      parts: [{ key: 'action', value: 'turn on' }],
    });
    assert.deepEqual(describeAction({ entity: 'Downstairs', payload: 'turn_off' }).parts, [
      { key: 'action', value: 'turn off' },
    ]);
    assert.deepEqual(describeAction({ entity: 'Downstairs', payload: 'toggle' }).parts, [
      { key: 'action', value: 'toggle' },
    ]);
  });

  it('describes a scene action', () => {
    assert.deepEqual(describeAction({ scene: 'Movie' }), { identifier: 'Movie', parts: [] });
  });

  // An action row sits beside the trigger and condition rows, which already name a device by its
  // friendly name. The action printed the raw identifier, so the same lamp read two ways on one page.
  it('names the device by its friendly name when the devices are known', () => {
    const described = describeAction(
      { entity: '0x00158d0001a2b3c4', payload: { brightness: 180 } },
      { devices },
    );
    assert.equal(described.identifier, 'Lamp');
  });

  // The lookup is an answer about what is known, never a guess: an unknown id stays the id, and no
  // devices passed keeps the old behaviour for every caller that has none.
  it('keeps the raw identifier when no devices are passed or the device is unknown', () => {
    assert.equal(describeAction({ entity: '0x00158d0001a2b3c4' }).identifier, '0x00158d0001a2b3c4');
    assert.equal(
      describeAction({ entity: '0xffffffffffffffff' }, { devices }).identifier,
      '0xffffffffffffffff',
    );
  });

  it('says nothing for a missing action', () => {
    assert.deepEqual(describeAction(undefined), { identifier: '', parts: [] });
  });

  // A webhook id is a capability, so the definition row shows the host and a cut path and never the
  // whole URL. The body is user data and reads as its own keys, the way a device payload does.
  it('describes a webhook action without printing its id', () => {
    const url = 'http://homeassistant.local:8123/api/webhook/6f1c9a2b4d8e';
    const described = describeAction({ webhook: url, method: 'POST', payload: { mode: 'guest' }, timeout: 10 });
    assert.equal(described.identifier, 'homeassistant.local:8123/api/webhook/…');
    assert.deepEqual(described.parts, [
      { key: 'mode', value: 'guest' },
      { key: 'waits up to', value: '10 s' },
    ]);
    assert.doesNotMatch(JSON.stringify(described), /6f1c9a2b4d8e/);
  });

  it('says a run only requested the webhook', () => {
    assert.deepEqual(describeAction({ webhook: 'requested' }), {
      identifier: '',
      parts: [{ key: '', value: 'Home Assistant webhook requested; the run does not wait for an answer' }],
    });
  });

  it('never prints a value that is not a URL', () => {
    assert.equal(describeAction({ webhook: 'not a url' }).identifier, 'the webhook URL');
    assert.equal(webhookTarget('ftp://homeassistant.local/webhook/x'), 'the webhook URL');
  });
});

describe('describeEvent', () => {
  it('normalises an error with the device list', () => {
    assert.equal(
      describeEvent({ type: 'error', error: 'action[0]: action entity #Kitchen Plug# not found' }, { devices }),
      'Action 1: action entity “Kitchen Plug” not found',
    );
  });

  it('describes every action a run executed', () => {
    assert.equal(
      describeEvent({
        type: 'ran',
        actions: [{ entity: 'Lamp', payload: { brightness: 180 } }, { scene: 'Movie' }],
      }),
      'Lamp — brightness 180; Movie',
    );
  });

  it('says a run with nothing executed did nothing', () => {
    assert.equal(describeEvent({ type: 'ran', actions: [] }), 'nothing to do');
  });

  // The feed lists the actions a run executed, so it owes the reader the same device names the
  // trigger line beside it uses.
  it('names each executed action by its friendly name when the devices are known', () => {
    assert.equal(
      describeEvent(
        { type: 'ran', actions: [{ entity: '0x00158d0001a2b3c4', payload: { brightness: 180 } }] },
        { devices },
      ),
      'Lamp — brightness 180',
    );
  });

  it('describes a condition from the text the engine records', () => {
    // Byte for byte what the engine's `stringify` publishes: bare keys, single-quoted strings.
    const detail = "{ entity: 'Lamp', attribute: 'state', not_equal: 'OFF' }";
    assert.equal(
      describeEvent({ type: 'conditions_failed', conditions: [{ index: 0, result: false, detail }] }),
      'Condition 1 not met: Lamp — attribute state, is not “OFF”',
    );
  });

  it('humanises a condition detail that is not JSON', () => {
    assert.equal(
      describeEvent(
        {
          type: 'conditions_failed',
          conditions: [{ index: 0, result: false, detail: 'event condition is false for entity #0x00158d0001a2b3c4#' }],
        },
        { devices },
      ),
      'Condition 1 not met: event condition is false for entity “Lamp”',
    );
  });

  // W5: a run record that names an unreadable device says so, instead of reading as a plain
  // value mismatch under a `conditions not met` line.
  it('renders the engine’s prose condition detail as written', () => {
    const text = describeEvent(
      {
        type: 'conditions_failed',
        conditions: [{ index: 0, result: false, detail: "entity #0x00158d0001a2b3c4# attribute 'state' is 'unavailable'" }],
      },
      { devices },
    );
    assert.match(text, /Condition 1 not met:/);
    assert.match(text, /entity “Lamp” attribute/);
    assert.match(text, /unavailable/);
  });

  // W5 F4: the engine puts the why on `condition.reason`, and the feed must say it. Without it the
  // history says only the definition, and an offline device reads as a wrong value.
  it('says why a condition with no reading failed, from the published reason', () => {
    const text = describeEvent(
      {
        type: 'conditions_failed',
        conditions: [
          {
            index: 0,
            result: false,
            detail: "{ entity: '0x00158d0001a2b3c4', attribute: 'state', state: 'ON' }",
            reason: "event condition is false for entity #0x00158d0001a2b3c4#: it is unavailable, so attribute 'state' could not be read",
          },
        ],
      },
      { devices },
    );
    assert.equal(
      text,
      "Condition 1 not met: event condition is false for entity “Lamp”: it is unavailable, so attribute 'state' could not be read",
    );
  });

  it('prefers the engine’s reason to the definition description', () => {
    const text = describeEvent(
      {
        type: 'conditions_failed',
        conditions: [
          {
            index: 0,
            result: false,
            detail: "{ entity: 'Lamp', attribute: 'state', state: 'ON' }",
            reason: "event condition is false for entity #Lamp# attribute 'state' is 'OFF' not 'ON'",
          },
        ],
      },
      { devices },
    );
    assert.equal(text, "Condition 1 not met: event condition is false for entity “Lamp” attribute 'state' is 'OFF' not 'ON'");
  });

  it('shows the reason the engine published when a sun event does not happen today', () => {
    const reason = 'The sunrise does not occur at latitude 69.65, longitude 18.96 on 2026-12-15, so this trigger is not armed today; it comes back next year.';
    assert.equal(describeEvent({ type: 'not_armed', name: 'winter sun', reason }), reason);
    assert.equal(describeEvent({ type: 'not_armed', name: 'winter sun' }), 'it is not armed today');
  });

  it('describes a trigger', () => {
    assert.equal(describeEvent({ type: 'triggered', trigger: { kind: 'suncalc', time: 'sunset' } }), 'at sunset');
  });

  it('names the device a trigger event points at', () => {
    assert.equal(
      describeEvent(
        { type: 'triggered', trigger: { entity: '0x00158d0001a2b3c4', action: 'occupancy' } },
        { devices },
      ),
      'Lamp — action occupancy',
    );
    assert.equal(
      describeEvent(
        { type: 'triggered', trigger: { entity: '0xffffffffffffffff', action: 'occupancy' } },
        { devices },
      ),
      '0xffffffffffffffff — action occupancy',
    );
  });

  it('says nothing for an unknown event type', () => {
    assert.equal(describeEvent({ type: 'something new' }), '');
    assert.equal(describeEvent(undefined), '');
  });

  // The engine's failure record names the action and an outcome class. The console rewrites it into
  // one sentence a householder reads, and the automation's name sits beside it on every surface.
  it('says a webhook did not answer, in the console’s own words', () => {
    assert.equal(
      describeEvent({ type: 'error', error: 'action[1]: webhook did not answer (timeout)' }),
      'Action 2: the webhook did not answer (timeout)',
    );
    assert.equal(
      describeEvent({ type: 'error', error: 'action[0]: webhook did not answer (HTTP 500)' }),
      'Action 1: the webhook did not answer (HTTP 500)',
    );
    assert.equal(
      describeEvent({ type: 'error', error: 'action[0]: webhook did not answer (refused)' }),
      'Action 1: the webhook did not answer (refused)',
    );
  });

  it('drops a URL the engine quoted in a webhook failure', () => {
    const said = describeEvent({
      type: 'error',
      error: 'action[0]: webhook http://homeassistant.local:8123/api/webhook/secret-id did not answer (timeout)',
    });
    assert.equal(said, 'Action 1: the webhook did not answer (timeout)');
    assert.doesNotMatch(said, /secret-id/);
  });

  it('leaves an ordinary error in the engine’s words', () => {
    assert.equal(
      describeEvent({ type: 'error', error: 'action[0]: action entity #Lamp# not found' }),
      'Action 1: action entity “Lamp” not found',
    );
  });
});

describe('redactWebhookUrls', () => {
  it('shows a URL by host and cut path, wherever it appears', () => {
    assert.equal(
      redactWebhookUrls('could not call http://homeassistant.local:8123/api/webhook/abc123'),
      'could not call homeassistant.local:8123/api/webhook/…',
    );
  });

  it('leaves text with no URL alone', () => {
    assert.equal(redactWebhookUrls('the webhook did not answer'), 'the webhook did not answer');
    assert.equal(redactWebhookUrls(undefined), '');
  });
});

describe('sunEventUnavailable', () => {
  // The extension arms nothing when a sun event does not happen at that place that day, and the
  // console used to show an active automation with a blank next fire and no reason. These are the
  // sentences that replaced the blank.
  it('names the event and the place, and says no reason was published', () => {
    const sentence = sunEventUnavailable({ time: 'night', latitude: 52.52, longitude: 13.405 });
    assert.equal(
      sentence,
      'The extension published no next fire for the “night” trigger at 52.52, 13.405 and no reason for it; the sun event may not occur there today.',
    );
  });

  it('names no season: the console cannot know the hemisphere or that the event is the cause', () => {
    assert.doesNotMatch(sunEventUnavailable({ time: 'sunset', latitude: 78.22, longitude: 15.65 }), /winter|spring|summer|autumn|does not reach/);
  });

  it('speaks of the place in words when the definition names no coordinates', () => {
    const sentence = sunEventUnavailable({ time: 'nightEnd' });
    assert.match(sentence, /“night end”/);
    assert.match(sentence, /at this place/);
  });

  it('says nothing about a trigger that is not a sun event', () => {
    assert.equal(sunEventUnavailable({ time: '07:30' }), undefined);
    assert.equal(sunEventUnavailable({ entity: 'Lamp', action: 'on' }), undefined);
    assert.equal(sunEventUnavailable(undefined), undefined);
  });
});

describe('the words a screen shows', () => {
  // T7: none of the engine's own words reaches a line this module writes. The list is the ticket's
  // own, and every function that produces screen text is covered. The guard is over this module's
  // vocabulary, not over arbitrary event data: a fixture that already carries engine prose would
  // still carry it, and the fallback in `humanise` is where that text is rewritten.
  const ENGINE_WORDS = /execute_once|payload|trigger_match|scene_save|canMutate|hash|definition|automations\.yaml/i;
  const text = (described) =>
    `${described.identifier} ${described.parts.map((part) => `${part.key} ${part.value}`.trim()).join(' ')}`;

  const lines = [
    text(describeTrigger({ entity: 'Lamp', action: 'on', for: 30 }, { devices })),
    text(describeTrigger({ time: '07:30:00', late_ms: 45_000 })),
    text(describeTrigger({ time: 'sunset', latitude: 52.52, longitude: 13.405 })),
    text(describeCondition({ entity: 'Lamp', attribute: 'state', not_equal: 'OFF' }, { devices })),
    text(describeCondition({ after: '18:00', weekday: ['mon'] })),
    text(describeCondition({ sun: 'sunset', offset: -30 })),
    text(describeAction({ entity: 'Lamp', payload: { brightness: 180 }, payload_off: { state: 'OFF' }, turn_off_after: 30 })),
    text(describeAction({ scene: 'Movie' })),
    text(describeAction({ webhook: 'http://homeassistant.local:8123/api/webhook/abc', payload: { mode: 'guest' }, timeout: 10 })),
    text(describeAction({ webhook: 'requested' })),
    describeEvent({ type: 'error', error: 'action[0]: webhook did not answer (timeout)' }),
    describeEvent({ type: 'ran', actions: [{ entity: 'Lamp', payload: 'turn_on' }] }),
    describeEvent(
      { type: 'conditions_failed', conditions: [{ index: 0, result: false, detail: "{ entity: 'Lamp', attribute: 'state', not_equal: 'OFF' }" }] },
      { devices },
    ),
    describeEvent({ type: 'missed', trigger: { kind: 'time', time: '07:30:00', due_at: '2026-11-17T06:30:00.000Z' } }),
    describeEvent({ type: 'not_armed', reason: 'The sunrise does not occur today.' }),
    describeEvent({ type: 'triggered', trigger: { entity: 'Lamp', action: 'on' } }, { devices }),
    sunEventUnavailable({ time: 'night', latitude: 52.52, longitude: 13.405 }),
    ...EVENT_TYPES.map((type) => eventTypeLabel(type)),
  ];

  it('never prints an engine term', () => {
    for (const line of lines) assert.doesNotMatch(String(line), ENGINE_WORDS, `screen text: ${String(line)}`);
  });
});

describe('eventTypeLabel', () => {
  it('names each event type', () => {
    assert.equal(eventTypeLabel('triggered'), 'triggered');
    assert.equal(eventTypeLabel('ran'), 'ran');
    assert.equal(eventTypeLabel('conditions_failed'), 'conditions not met');
    assert.equal(eventTypeLabel('error'), 'error');
    assert.equal(eventTypeLabel('not_armed'), 'not armed');
  });

  it('passes an unknown type through', () => {
    assert.equal(eventTypeLabel('something new'), 'something new');
  });
});
