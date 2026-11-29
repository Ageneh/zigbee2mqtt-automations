import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACTION_FIELDS,
  CONDITION_FIELDS,
  CONDITION_KIND_FIELDS,
  LIST_KEYS,
  NUMBER_KEYS,
  SUN_CALC_VALUES,
  TRIGGER_FIELDS,
  TRIGGER_KIND_FIELDS,
  NO_ACTION_MESSAGE,
  NO_TRIGGER_MESSAGE,
  actionKindOf,
  actionTargetMessage,
  buildDefinition,
  buildSceneEntry,
  canonical,
  definitionRows,
  conditionKindOf,
  definitionsEqual,
  fieldsForRow,
  firstActionWithoutTarget,
  fromRow,
  parsePayload,
  parseScalar,
  rowKeys,
  rowsChanged,
  sceneEntryKind,
  sceneNameTaken,
  sceneRows,
  toList,
  topLevelUnknownKeys,
  toRow,
  triggerCriterionMessage,
  triggerKindOf,
  typedScalar,
  webhookUrlMessage,
} from '../src/definitionModel.js';
import { seedEditor } from '../src/editorState.js';

const triggerKeys = TRIGGER_FIELDS.map((field) => field.key);
const conditionKeys = CONDITION_FIELDS.map((field) => field.key);
const actionKeys = ACTION_FIELDS.map((field) => field.key);

/**
 * @param {Record<string, unknown>} definition a definition to round trip
 * @returns {Record<string, unknown>} what the editor would save unchanged
 */
function roundTrip(definition) {
  const rows = definitionRows(definition);
  return buildDefinition({
    triggers: rows.triggers,
    conditions: rows.conditions,
    actions: rows.actions,
    executeOnce: definition?.execute_once === true,
    active: definition?.active !== false,
  });
}

describe('entity lists (FIX-03)', () => {
  it('treats entity as a list field, like state and weekday', () => {
    assert.equal(LIST_KEYS.has('entity'), true);
    assert.equal(LIST_KEYS.has('state'), true);
    assert.equal(LIST_KEYS.has('weekday'), true);
  });

  it('round-trips an entity array unchanged', () => {
    const definition = { trigger: [{ entity: ['lamp', 'strip'] }], action: [{ entity: 'lamp', payload: 'toggle' }] };
    assert.deepEqual(roundTrip(definition), definition);
  });

  it('splits a comma-separated entity field into a list', () => {
    const row = toRow({ entity: ['lamp', 'strip'] }, triggerKeys);
    assert.equal(row.entity, 'lamp, strip');
    assert.deepEqual(fromRow(row, triggerKeys), { entity: ['lamp', 'strip'] });
  });

  it('leaves a single entity a string', () => {
    assert.deepEqual(fromRow(toRow({ entity: 'lamp' }, triggerKeys), triggerKeys), { entity: 'lamp' });
  });
});

describe('suncalc triggers (FIX-10)', () => {
  it('shows latitude, longitude and elevation as number fields', () => {
    const keys = new Map(TRIGGER_FIELDS.map((field) => [field.key, field.type]));
    assert.equal(keys.get('latitude'), 'number');
    assert.equal(keys.get('longitude'), 'number');
    assert.equal(keys.get('elevation'), 'number');
  });

  it('round-trips a suncalc trigger without losing its coordinates', () => {
    const definition = {
      trigger: [{ time: 'sunset', latitude: 52.5, longitude: 13.4, elevation: 30 }],
      action: [{ entity: 'lamp', payload: 'turn_on' }],
    };
    assert.deepEqual(roundTrip(definition), definition);
  });

  it('keeps the numbers numeric, not strings', () => {
    const saved = roundTrip({ trigger: [{ time: 'sunrise', latitude: 0, longitude: -13.4 }], action: [{ entity: 'lamp', payload: 'toggle' }] });
    assert.equal(typeof saved.trigger[0].latitude, 'number');
    assert.equal(saved.trigger[0].longitude, -13.4);
  });
});

describe('a number typed into a number field', () => {
  // Vue's v-model casts an <input type="number"> value to a Number before writing it to the bound
  // row, so the model has to accept a number where a text input would have produced a string. It
  // used to call raw.trim() on it and throw `raw.trim is not a function`, which made every
  // automation with a number field impossible to save.
  const PLACEMENT = [
    ['for', 'trigger'],
    ['latitude', 'trigger'],
    ['longitude', 'trigger'],
    ['elevation', 'trigger'],
    ['above', 'trigger'],
    ['below', 'trigger'],
    ['offset', 'condition'],
    ['turn_off_after', 'action'],
    ['timeout', 'action'],
  ];

  /**
   * @param {string} key the number field being typed into
   * @param {'trigger'|'condition'|'action'} place the list the editor renders it in
   * @param {number} value the typed value
   * @returns {Record<string, unknown>} the editor state holding that one row
   */
  function typedState(key, place, value) {
    // The row carries the kind the card is showing, so the save knows which fields to write. The
    // coordinates belong to a time trigger, so the row needs one; `for`/`above`/`below` belong to
    // an event trigger. `offset` belongs to a sun condition.
    const isTime = ['latitude', 'longitude', 'elevation'].includes(key);
    const action = {
      fields: { entity: 'lamp' },
      kind: 'entity',
      sourceKeys: ['entity'],
      payload: { preset: 'turn_off', json: '' },
      payloadOff: '',
    };
    return {
      triggers: [
        {
          fields: place === 'trigger' ? (isTime ? { time: '07:00', [key]: value } : { [key]: value }) : { entity: 'lamp' },
          kind: place === 'trigger' ? (isTime ? 'time' : 'event') : 'event',
          sourceKeys: [],
        },
      ],
      // `offset` is a sun condition's field, so its card has to be the sun kind for the save to
      // write it; the other places need no condition row at all.
      conditions: place === 'condition' ? [{ fields: { sun: 'sunset', [key]: value }, kind: 'sun', sourceKeys: ['sun'] }] : [],
      // `timeout` is a webhook field, so its card has to be the webhook kind for the save to write it.
      actions: [place === 'action' ? { ...action, fields: { [key]: value }, kind: key === 'timeout' ? 'webhook' : 'entity' } : action],
    };
  }

  it('covers every number key the model declares', () => {
    assert.deepEqual(new Set(PLACEMENT.map(([key]) => key)), NUMBER_KEYS);
  });

  for (const [key, place] of PLACEMENT) {
    it(`keeps the number typed into ${key}`, () => {
      const saved = buildDefinition(typedState(key, place, 30));
      const entry = place === 'trigger' ? saved.trigger[0] : place === 'condition' ? saved.condition[0] : saved.action[0];
      assert.equal(entry[key], 30);
      assert.equal(typeof entry[key], 'number');
    });
  }

  it('keeps a fractional and a zero value', () => {
    const latitude = buildDefinition(typedState('latitude', 'trigger', 52.5));
    assert.equal(latitude.trigger[0].latitude, 52.5);
    const zero = buildDefinition(typedState('for', 'trigger', 0));
    assert.equal(zero.trigger[0].for, 0);
  });

  it('keeps a number that arrives through the rows the editor seeds', () => {
    const rows = definitionRows({ trigger: [{ entity: 'lamp', for: 30 }], action: [{ entity: 'lamp', payload: 'toggle' }] });
    // What typing into the field does: the seeded string becomes a Number in the row.
    rows.triggers[0].fields.for = 30;
    const saved = buildDefinition({ triggers: rows.triggers, conditions: rows.conditions, actions: rows.actions });
    assert.deepEqual(saved.trigger[0], { entity: 'lamp', for: 30 });
  });

  it('still drops an empty or absent number field', () => {
    assert.deepEqual(fromRow({ for: '' }, triggerKeys), {});
    assert.deepEqual(fromRow({ for: '   ' }, triggerKeys), {});
    assert.deepEqual(fromRow({ for: null }, triggerKeys), {});
    assert.deepEqual(fromRow({ for: undefined }, triggerKeys), {});
  });

  it('takes a number in a non-number field as its text form', () => {
    assert.deepEqual(fromRow({ state: 1 }, conditionKeys), { state: 1 });
    assert.deepEqual(fromRow({ entity: 7 }, triggerKeys), { entity: 7 });
  });
});

describe('definition round trip', () => {
  it('keeps conditions, payloads and flags', () => {
    const definition = {
      trigger: [{ entity: 'sensor', attribute: 'occupancy' }],
      condition: [{ entity: 'lamp', state: 'off' }],
      action: [
        { entity: 'lamp', payload: { brightness: 128 } },
        { scene: 'evening', turn_off_after: 60 },
      ],
      execute_once: true,
      active: false,
    };
    assert.deepEqual(roundTrip(definition), definition);
  });

  it('drops nothing an editor field covers and nothing it does not', () => {
    const rows = definitionRows({ trigger: [{ entity: 'lamp', for: 30 }], action: [{ entity: 'lamp', payload: 'toggle' }] });
    assert.equal(rows.triggers[0].fields.for, '30');
    assert.equal(rows.triggers[0].fields.entity, 'lamp');
    assert.equal(rows.actions[0].payload.preset, 'toggle');
  });
});

describe('scalars and lists', () => {
  it('parses the YAML scalars the editor offers', () => {
    assert.equal(parseScalar('true'), true);
    assert.equal(parseScalar('false'), false);
    assert.equal(parseScalar('12'), 12);
    assert.equal(parseScalar('-1.5'), -1.5);
    assert.equal(parseScalar('ON'), 'ON');
    assert.equal(parseScalar(''), '');
  });

  it('turns a missing value into an empty list', () => {
    assert.deepEqual(toList(undefined), []);
    assert.deepEqual(toList(null), []);
    assert.deepEqual(toList('one'), ['one']);
    assert.deepEqual(toList(['one', 'two']), ['one', 'two']);
  });
});

describe('dirty comparison (FIX-32)', () => {
  it('compares equal definitions whatever order their keys arrived in', () => {
    const left = { trigger: [{ entity: 'lamp', for: 5 }], action: [{ payload: 'toggle', entity: 'lamp' }] };
    const right = { action: [{ entity: 'lamp', payload: 'toggle' }], trigger: [{ for: 5, entity: 'lamp' }] };
    assert.equal(canonical(left), canonical(right));
    assert.equal(definitionsEqual(left, right), true);
  });

  it('reports an edit as a difference', () => {
    assert.equal(definitionsEqual({ trigger: [{ entity: 'lamp' }] }, { trigger: [{ entity: 'strip' }] }), false);
  });

  it('treats the engine\'s active: true as absent on both sides (W2-06)', () => {
    const bare = { trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] };
    const withActiveTrue = { ...bare, active: true };
    assert.equal(definitionsEqual(bare, withActiveTrue), true);
    assert.equal(definitionsEqual(withActiveTrue, bare), true);
    assert.equal(definitionsEqual(withActiveTrue, { ...withActiveTrue }), true);
  });

  it('still reports a disabled automation as a difference (W2-06)', () => {
    const bare = { trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] };
    assert.equal(definitionsEqual(bare, { ...bare, active: false }), false);
    assert.equal(definitionsEqual({ ...bare, active: true }, { ...bare, active: false }), false);
  });
});

// The README documents `trigger:`, `condition:` and `action:` as single objects, and the schema also
// allows a list of one. `buildDefinition` always writes the list form, so the comparison has to read
// the two spellings as the same definition. It did not: an editor opened on a README-shaped file
// claimed unsaved changes before the person touched anything, and the browser asked whether to leave
// the site on the way out.
describe('a single entry and a list of one are the same definition (W16)', () => {
  const README_SHAPES = [
    {
      label: 'object trigger and object action',
      definition: { trigger: { time: '18:30:00' }, action: { entity: 'lamp_hall', payload: 'turn_on' } },
    },
    {
      label: 'object trigger and list action',
      definition: { trigger: { time: '18:30:00' }, action: [{ entity: 'lamp_hall', payload: 'turn_on' }] },
    },
    {
      label: 'object condition with a weekday list',
      definition: {
        trigger: [{ entity: 'lamp_hall' }],
        condition: { after: '08:30:00', before: '22:30:00', weekday: ['mon', 'tue', 'fri'] },
        action: { entity: 'lamp_hall', payload: 'toggle' },
      },
    },
    {
      label: 'object trigger with a one-name entity list',
      definition: {
        trigger: { entity: ['Contact sensor'], attribute: 'contact', equal: false },
        action: { entity: 'lamp_hall', payload: 'turn_on' },
      },
    },
  ];

  for (const { label, definition } of README_SHAPES) {
    it(`reports an untouched ${label} as unchanged`, () => {
      // The exact comparison the editor's `dirty` makes, from the rows it seeds.
      assert.equal(rowsChanged({ ...seedEditor(definition), source: definition }), false);
      // And the brief's own form: the rebuild equals the file it came from.
      assert.equal(definitionsEqual(buildDefinition(seedEditor(definition)), definition), true);
    });
  }

  it('reads the two spellings as equal in both directions', () => {
    const objectForm = { trigger: { entity: 'lamp' }, action: { entity: 'lamp', payload: 'toggle' } };
    const listForm = { trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] };
    assert.equal(definitionsEqual(objectForm, listForm), true);
    assert.equal(definitionsEqual(listForm, objectForm), true);
  });

  it('never equates a list of two with a single entry', () => {
    const one = { trigger: { entity: 'lamp' } };
    const two = { trigger: [{ entity: 'lamp' }, { entity: 'strip' }] };
    assert.equal(definitionsEqual(one, two), false);
    assert.equal(definitionsEqual(two, one), false);
  });

  it('still compares the order of a list', () => {
    const forward = { trigger: [{ entity: 'lamp' }, { entity: 'strip' }] };
    const backward = { trigger: [{ entity: 'strip' }, { entity: 'lamp' }] };
    assert.equal(definitionsEqual(forward, backward), false);
  });

  it('still reports an edit inside the object form', () => {
    const opened = { trigger: { entity: 'lamp', state: 'ON' }, action: { entity: 'lamp', payload: 'turn_on' } };
    const edited = { trigger: { entity: 'lamp', state: 'OFF' }, action: { entity: 'lamp', payload: 'turn_on' } };
    assert.equal(definitionsEqual(opened, edited), false);
    const rows = seedEditor(opened);
    rows.triggers[0].fields.state = 'OFF';
    assert.equal(rowsChanged({ ...rows, source: opened }), true);
  });

  it('does not hide a key the editor carries through a save', () => {
    const withKey = { trigger: { time: '18:30:00' }, action: { entity: 'lamp', payload: 'toggle' }, description: 'why' };
    const withoutKey = { trigger: { time: '18:30:00' }, action: { entity: 'lamp', payload: 'toggle' } };
    assert.equal(definitionsEqual(withKey, withoutKey), false);
    assert.equal(definitionsEqual(withoutKey, withKey), false);
  });
});

// A save writes the file it read. `buildDefinition` used to write the list form whatever shape it
// was handed, so the first console save of a README-shaped automation rewrote the file's shape — a
// change the person never made. The shape comes back only where it is unambiguous: one object in,
// one row out.
describe('a save writes the shape it read (W16)', () => {
  const OBJECT_FORM = { trigger: { time: '18:30:00' }, action: { entity: 'lamp_hall', payload: 'turn_on' } };

  it('writes an untouched object-form automation back as the object it was', () => {
    const saved = buildDefinition({ ...seedEditor(OBJECT_FORM), source: OBJECT_FORM });
    assert.deepEqual(saved, OBJECT_FORM);
  });

  it('writes an object-form condition back as an object', () => {
    const definition = { ...OBJECT_FORM, condition: { entity: 'lamp_hall', state: 'ON' } };
    const saved = buildDefinition({ ...seedEditor(definition), source: definition });
    assert.deepEqual(saved, definition);
  });

  it('writes the list form again once a second row is there', () => {
    const rows = seedEditor(OBJECT_FORM);
    rows.triggers.push(...definitionRows({ trigger: [{ entity: 'strip' }] }).triggers);
    const saved = buildDefinition({ ...rows, source: OBJECT_FORM });
    assert.equal(Array.isArray(saved.trigger), true);
    assert.equal(saved.trigger.length, 2);
  });

  it('keeps a list that was already a list', () => {
    const definition = { trigger: [{ time: '18:30:00' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] };
    const saved = buildDefinition({ ...seedEditor(definition), source: definition });
    assert.deepEqual(saved, definition);
  });

  it('keeps execute_once on the save, so a spent one-shot is re-armed', () => {
    const definition = { ...OBJECT_FORM, execute_once: true };
    const saved = buildDefinition({ ...seedEditor(definition), source: definition });
    assert.deepEqual(saved, definition);
  });

  it('writes a new automation, which has no source, in the list form', () => {
    const saved = buildDefinition(seedEditor(OBJECT_FORM));
    assert.equal(Array.isArray(saved.trigger), true);
    assert.equal(Array.isArray(saved.action), true);
  });
});

describe('scene rows (FIX-11)', () => {
  it('yields no rows for a scene whose entries never arrived', () => {
    assert.deepEqual(sceneRows(undefined), []);
    assert.deepEqual(sceneRows({}), []);
  });

  it('turns entries into rows, defaulting a missing payload', () => {
    assert.deepEqual(sceneRows([{ entity: 'lamp', payload: 'turn_on' }]), [
      { kind: 'entity', entity: 'lamp', payload: 'turn_on', scene: '', webhook: '', method: 'POST', timeout: '', turnOffAfter: '', logger: '', source: { entity: 'lamp', payload: 'turn_on' } },
    ]);
    assert.deepEqual(sceneRows([{ entity: 'lamp' }]), [
      { kind: 'entity', entity: 'lamp', payload: 'turn_on', scene: '', webhook: '', method: 'POST', timeout: '', turnOffAfter: '', logger: '', source: { entity: 'lamp' } },
    ]);
    assert.deepEqual(sceneRows([{ entity: 'lamp', payload: { brightness: 40 } }]), [
      { kind: 'entity', entity: 'lamp', payload: JSON.stringify({ brightness: 40 }, null, 2), scene: '', webhook: '', method: 'POST', timeout: '', turnOffAfter: '', logger: '', source: { entity: 'lamp', payload: { brightness: 40 } } },
    ]);
  });
});

describe('a scene editor round trip keeps every kind of entry (F2)', () => {
  /**
   * Save what the editor would save: each row rebuilt with its payload parsed, the way
   * `SceneList.saveEditor` does it.
   *
   * @param {Array<Record<string, any>>} entries the scene as the extension returned it
   * @returns {Array<Record<string, unknown>>} the entries a save would write
   */
  function saved(entries) {
    return sceneRows(entries).map((row) => buildSceneEntry(row, parsePayload(row.payload)));
  }

  it('reads the shape each entry has, in the engine order', () => {
    assert.equal(sceneEntryKind({ entity: 'lamp', payload: 'turn_on' }), 'entity');
    assert.equal(sceneEntryKind({ scene: 'Movie night' }), 'scene');
    assert.equal(sceneEntryKind({ webhook: 'https://example.test/hook' }), 'webhook');
    assert.equal(sceneEntryKind({ payload: 'turn_on' }), undefined);
    assert.equal(sceneEntryKind(undefined), undefined);
  });

  it('saves a device entry unchanged', () => {
    const entries = [{ entity: 'lamp_hall', payload: { state: 'ON', brightness: 140 } }];
    assert.deepEqual(saved(entries), entries);
  });

  it('saves a nested scene unchanged', () => {
    const entries = [{ scene: 'Movie night' }];
    assert.deepEqual(saved(entries), entries);
  });

  it('saves a webhook entry unchanged, method and timeout included', () => {
    const entries = [{ webhook: 'https://homeassistant.local:8123/api/webhook/abc', method: 'GET', timeout: 10 }];
    assert.deepEqual(saved(entries), entries);
  });

  it('saves a delayed turn-off and a log level unchanged', () => {
    const entries = [{ entity: 'lamp_hall', payload: 'turn_on', turn_off_after: 30, logger: 'warning' }];
    assert.deepEqual(saved(entries), entries);
  });

  it('saves a key the editor has no control for, byte for byte', () => {
    const entries = [{ entity: 'lamp_hall', payload: 'turn_on', description: 'porch, hand-written' }];
    assert.deepEqual(saved(entries), entries);
  });

  it('keeps every kind of entry when the scene also holds one it is editing', () => {
    const entries = [
      { entity: 'lamp_hall', payload: 'turn_on' },
      { scene: 'Movie night' },
      { webhook: 'https://example.test/hook' },
      { entity: 'lamp_kitchen', payload: 'turn_off', turn_off_after: 5, logger: 'info' },
    ];
    assert.deepEqual(saved(entries), entries);
  });

  it('writes only the fields the chosen shape carries, so switching a row never names two things', () => {
    const row = { kind: 'scene', entity: 'lamp_hall', payload: { preset: 'turn_on', json: '' }, scene: 'Movie night', webhook: '', method: 'POST', timeout: '', turnOffAfter: '', logger: '', source: { entity: 'lamp_hall', payload: 'turn_on' } };
    assert.deepEqual(buildSceneEntry(row, 'turn_on'), { scene: 'Movie night' });
  });
});

describe('scene name collision (FIX-13)', () => {
  it('refuses a new scene under an existing name', () => {
    assert.equal(sceneNameTaken(['evening'], 'evening', ''), true);
  });

  it('allows saving the scene the editor was opened on', () => {
    assert.equal(sceneNameTaken(['evening'], 'evening', 'evening'), false);
  });

  it('allows a genuinely new name', () => {
    assert.equal(sceneNameTaken(['evening'], 'morning', ''), false);
  });
});

describe('kinds (WP-07)', () => {
  it('reads a device event as an event trigger', () => {
    assert.equal(triggerKindOf({ entity: 'lamp', state: 'ON' }), 'event');
    assert.equal(triggerKindOf({}), 'event');
  });

  it('reads a clock time as a time trigger', () => {
    assert.equal(triggerKindOf({ time: '07:30' }), 'time');
    assert.equal(triggerKindOf({ time: '07:30:00', latitude: 52.5, longitude: 13.4 }), 'time');
  });

  it('reads every sun value as a suncalc trigger', () => {
    for (const value of SUN_CALC_VALUES) {
      assert.equal(triggerKindOf({ time: value }), 'suncalc', value);
    }
    assert.equal(SUN_CALC_VALUES.length, 14);
  });

  it('reads a condition by its time fields', () => {
    assert.equal(conditionKindOf({ entity: 'lamp', state: 'ON' }), 'entity');
    for (const key of ['after', 'before', 'between', 'weekday']) {
      assert.equal(conditionKindOf({ [key]: 'x' }), 'time', key);
    }
  });

  it('reads a sun condition by its sun key, ahead of its after flag', () => {
    assert.equal(conditionKindOf({ sun: 'sunset' }), 'sun');
    // A sun condition's `after` is a true/false flag; the time test must not claim it.
    assert.equal(conditionKindOf({ sun: 'sunset', after: true }), 'sun');
    assert.equal(conditionKindOf({ sun: 'sunrise', offset: -30, after: false }), 'sun');
    assert.equal(conditionKindOf({ sun: '' }), 'entity');
  });

  it('offers the sun condition its own fields', () => {
    const keys = (kind) => CONDITION_KIND_FIELDS[kind].map((field) => field.key);
    assert.deepEqual(keys('sun'), ['sun', 'offset', 'after', 'latitude', 'longitude', 'elevation']);
    assert.deepEqual(keys('time'), ['after', 'before', 'between', 'weekday']);
    // A sun card and a time card both carry `after`, and it means two different things, so the two
    // descriptors must not be the same object.
    const sunAfter = CONDITION_KIND_FIELDS.sun.find((field) => field.key === 'after');
    const timeAfter = CONDITION_KIND_FIELDS.time.find((field) => field.key === 'after');
    assert.notEqual(sunAfter, timeAfter);
    assert.notEqual(sunAfter.label, timeAfter.label);
  });

  it('reads an action by whether it names a scene', () => {
    assert.equal(actionKindOf({ entity: 'lamp' }), 'entity');
    assert.equal(actionKindOf({ scene: 'evening' }), 'scene');
  });

  it('reads a webhook action by its URL, ahead of a scene', () => {
    assert.equal(actionKindOf({ webhook: 'http://homeassistant.local:8123/api/webhook/abc' }), 'webhook');
    // An entry that names both is one the engine refuses; the card shows the URL to fix, not the scene.
    assert.equal(actionKindOf({ webhook: 'http://ha/api/webhook/x', scene: 'evening' }), 'webhook');
    assert.equal(actionKindOf({ webhook: '' }), 'entity');
  });

  it('gives a sun trigger the same fields as a clock time', () => {
    const keys = (kind) => TRIGGER_KIND_FIELDS[kind].map((field) => field.key);
    assert.deepEqual(keys('suncalc'), ['time', 'latitude', 'longitude', 'elevation']);
    assert.deepEqual(keys('time'), keys('suncalc'));
    assert.deepEqual(keys('event'), ['entity', 'attribute', 'action', 'state', 'equal', 'not_equal', 'above', 'below', 'for']);
  });

  it('shows the kind’s fields, and the whole schema when asked', () => {
    const time = { fields: {}, kind: 'time' };
    assert.deepEqual(fieldsForRow(time, 'trigger').map((field) => field.key), ['time', 'latitude', 'longitude', 'elevation']);
    assert.deepEqual(
      fieldsForRow({ ...time, showAll: true }, 'trigger').map((field) => field.key),
      TRIGGER_FIELDS.map((field) => field.key),
    );
  });
});

describe('a sun condition (F1)', () => {
  const TRIGGER = { entity: 'sensor' };
  const ACTION = { entity: 'lamp_hall', payload: 'turn_on' };

  /**
   * @param {Record<string, unknown>} condition one condition as it sits in the file
   * @param {Record<string, string>} edits the field values the person sets, by key
   * @returns {Record<string, unknown>} the condition as the save writes it
   */
  function saveCondition(condition, edits = {}) {
    const rows = definitionRows({ trigger: [TRIGGER], condition: [condition], action: [ACTION] });
    Object.assign(rows.conditions[0].fields, edits);
    return buildDefinition({ triggers: rows.triggers, conditions: rows.conditions, actions: rows.actions }).condition[0];
  }

  it('seeds a sun condition as a sun card with its values shown', () => {
    const [row] = definitionRows({ condition: [{ sun: 'sunset', offset: -30, after: false }] }).conditions;
    assert.equal(row.kind, 'sun');
    assert.equal(row.fields.sun, 'sunset');
    assert.equal(row.fields.offset, '-30');
    assert.equal(row.fields.after, 'false');
  });

  it('writes nothing when a sun condition is opened and saved untouched', () => {
    const source = { trigger: TRIGGER, condition: { sun: 'sunset', offset: -30, after: true }, action: ACTION };
    const rows = definitionRows(source);
    const saved = buildDefinition({ ...rows, source });
    assert.deepEqual(saved.condition, { sun: 'sunset', offset: -30, after: true });
    assert.equal(rowsChanged({ ...rows, source }), false);
  });

  it('writes the fields a person sets from the controls', () => {
    const saved = saveCondition({ sun: 'sunset' }, { sun: 'sunrise', offset: '-30', after: 'false' });
    assert.deepEqual(saved, { sun: 'sunrise', offset: -30, after: false });
  });

  it('keeps after as the flag the engine validates, never as a clock text', () => {
    assert.equal(saveCondition({ sun: 'sunset', after: true }).after, true);
    assert.equal(saveCondition({ sun: 'sunset', after: false }).after, false);
    // Picking "After" from the select writes the boolean, not the string.
    assert.equal(saveCondition({ sun: 'sunset' }, { after: 'true' }).after, true);
  });

  it('carries coordinates typed on the condition', () => {
    const saved = saveCondition({ sun: 'sunset' }, { latitude: '52.5', longitude: '13.4' });
    assert.equal(saved.latitude, 52.5);
    assert.equal(saved.longitude, 13.4);
  });
});

describe('what a save writes (WP-07)', () => {
  it('never sends a field the card’s kind does not carry', () => {
    const row = { fields: { time: '07:30', entity: 'lamp' }, kind: 'time', sourceKeys: [] };
    assert.deepEqual(rowKeys(row, 'trigger'), ['time', 'latitude', 'longitude', 'elevation']);
    const saved = buildDefinition({ triggers: [row], actions: [{ fields: { entity: 'lamp' }, kind: 'entity', payload: { preset: '', json: '' }, payloadOff: '' }] });
    // A clock time written as `HH:MM` leaves as the `HH:MM:SS` the engine requires.
    assert.deepEqual(saved.trigger[0], { time: '07:30:00' });
  });

  it('keeps a field the entry already had on disk, because the engine registers both', () => {
    // src/automations.ts registers a trigger carrying a time and an entity as a time trigger *and*
    // an event trigger, so the editor must not drop the entity when it saves.
    const definition = { trigger: [{ time: '07:30:00', entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] };
    assert.deepEqual(roundTrip(definition), definition);
  });

  it('round-trips a suncalc trigger with its coordinates', () => {
    const definition = { trigger: [{ time: 'dusk', latitude: 52.5, longitude: 13.4 }], action: [{ entity: 'lamp', payload: 'turn_on' }] };
    assert.deepEqual(roundTrip(definition), definition);
  });

  it('round-trips a condition and a scene action', () => {
    const definition = {
      trigger: [{ entity: 'sensor' }],
      condition: [{ after: '20:00:00', before: '23:00:00' }],
      action: [{ scene: 'evening' }],
    };
    assert.deepEqual(roundTrip(definition), definition);
  });

  // The shape the engine accepts: `webhook` is the URL itself, with `payload`, `method` and `timeout`
  // beside it. A card built from those controls writes exactly that and nothing else.
  it('round-trips a webhook action', () => {
    const definition = {
      trigger: [{ time: '20:00:00' }],
      action: [
        {
          webhook: 'http://homeassistant.local:8123/api/webhook/6f1c9a2b4d8e',
          method: 'POST',
          payload: { mode: 'guest' },
          timeout: 10,
        },
      ],
    };
    assert.deepEqual(roundTrip(definition), definition);
  });

  it('writes a webhook built only from the card’s controls', () => {
    const rows = definitionRows({ trigger: [{ entity: 'lamp' }], action: [{}] });
    const [action] = rows.actions;
    action.kind = 'webhook';
    action.fields.webhook = 'http://homeassistant.local:8123/api/webhook/abc';
    action.fields.method = 'POST';
    action.fields.timeout = '10';
    action.payload = { preset: 'object', json: '{"mode":"guest"}' };
    const saved = buildDefinition({ triggers: rows.triggers, actions: [action] });
    assert.deepEqual(saved.action, [
      {
        webhook: 'http://homeassistant.local:8123/api/webhook/abc',
        method: 'POST',
        timeout: 10,
        payload: { mode: 'guest' },
      },
    ]);
  });
});

// An unchanged open-and-save must rewrite nothing: the value a person typed comes back exactly.
// Each case below failed before the fix — `parseScalar` trimmed and coerced, `rowKeys` dropped
// unknown keys, and `toRow`/`fromRow` turned a null into the string "null".
describe('an unchanged save rewrites nothing (W3 values)', () => {
  /**
   * @param {Record<string, unknown>} trigger one trigger as it sits in the file
   * @returns {Record<string, unknown>} the trigger as an unchanged editor save writes it
   */
  function saveTrigger(trigger) {
    return roundTrip({ trigger: [trigger], action: [{ entity: 'lamp', payload: 'toggle' }] }).trigger[0];
  }

  it('keeps a numeric-looking value as the text it was', () => {
    assert.equal(saveTrigger({ entity: 'lamp', state: '007' }).state, '007');
    assert.equal(saveTrigger({ entity: 'lamp', state: '1.50' }).state, '1.50');
    assert.equal(saveTrigger({ entity: 'lamp', attribute: '-5' }).attribute, '-5');
  });

  it('keeps the spaces a value was written with', () => {
    assert.equal(saveTrigger({ entity: 'lamp', state: ' on ' }).state, ' on ');
  });

  it('keeps a null a null', () => {
    const saved = saveTrigger({ entity: 'lamp', attribute: null });
    assert.equal(Object.prototype.hasOwnProperty.call(saved, 'attribute'), true);
    assert.equal(saved.attribute, null);
  });

  it('keeps the keys the editor has no field for, including a nested one', () => {
    const saved = saveTrigger({ entity: 'lamp', description: 'notes the editor does not know', foo: { bar: 1 } });
    assert.equal(saved.description, 'notes the editor does not know');
    assert.deepEqual(saved.foo, { bar: 1 });
  });

  it('keeps a boolean a boolean', () => {
    assert.equal(saveTrigger({ entity: 'lamp', state: true }).state, true);
  });

  it('round-trips the whole definition byte for byte', () => {
    const definition = {
      trigger: [{ entity: 'lamp', state: '007', attribute: null, description: 'kept', foo: { bar: 1 } }],
      condition: [{ entity: 'sensor', state: '1.50' }],
      action: [{ entity: 'lamp', payload: 'toggle' }],
    };
    assert.deepEqual(roundTrip(definition), definition);
  });

  it('still writes a value the person did change as text, not a number', () => {
    const rows = definitionRows({ trigger: [{ entity: 'lamp', state: '007' }], action: [{ entity: 'lamp', payload: 'toggle' }] });
    rows.triggers[0].fields.state = '008';
    const saved = buildDefinition({ triggers: rows.triggers, conditions: rows.conditions, actions: rows.actions });
    assert.equal(saved.trigger[0].state, '008');
  });
});

describe('clock times typed the natural way (W3 defect 1)', () => {
  it('accepts HH:MM and writes HH:MM:SS', () => {
    const definition = { trigger: [{ time: '07:30' }], action: [{ entity: 'lamp', payload: 'toggle' }] };
    assert.equal(roundTrip(definition).trigger[0].time, '07:30:00');
  });

  it('pads a single-digit hour', () => {
    const definition = { trigger: [{ time: '7:05' }], action: [{ entity: 'lamp', payload: 'toggle' }] };
    assert.equal(roundTrip(definition).trigger[0].time, '07:05:00');
  });

  it('keeps HH:MM:SS as it is', () => {
    const definition = { trigger: [{ time: '07:30:00' }], action: [{ entity: 'lamp', payload: 'toggle' }] };
    assert.equal(roundTrip(definition).trigger[0].time, '07:30:00');
  });

  it('leaves a sun event word alone', () => {
    const definition = { trigger: [{ time: 'sunset', latitude: 52.5, longitude: 13.4 }], action: [{ entity: 'lamp', payload: 'toggle' }] };
    assert.equal(roundTrip(definition).trigger[0].time, 'sunset');
  });

  it('normalises a typed value through the editor rows', () => {
    const rows = definitionRows({ trigger: [{ time: '' }], action: [{ entity: 'lamp', payload: 'toggle' }] });
    rows.triggers[0].fields.time = '07:30';
    const saved = buildDefinition({ triggers: rows.triggers, conditions: rows.conditions, actions: rows.actions });
    assert.equal(saved.trigger[0].time, '07:30:00');
  });
});

// A trigger's `state`/`equal` and a condition's are compared by identity (`===` in
// `src/automations.ts`), and zigbee2mqtt publishes a numeric attribute as a JSON number. Writing
// the typed `100` back as the string `"100"` made the most common numeric automation silently never
// fire. The value a person edits now takes the type its text honestly spells.
describe('a typed comparison value keeps its honest type (W3 fix 2)', () => {
  const ACTION = { entity: 'lamp', payload: 'toggle' };

  /**
   * @param {Record<string, unknown>} trigger one trigger as it sits in the file
   * @param {string} key the field the person edits
   * @param {string|number} value what they typed
   * @returns {Record<string, unknown>} the trigger as the save writes it
   */
  function editTrigger(trigger, key, value) {
    const rows = definitionRows({ trigger: [trigger], action: [ACTION] });
    rows.triggers[0].fields[key] = value;
    return buildDefinition({ triggers: rows.triggers, conditions: rows.conditions, actions: rows.actions }).trigger[0];
  }

  /**
   * @param {Record<string, unknown>} condition one condition as it sits in the file
   * @param {string} key the field the person edits
   * @param {string|number} value what they typed
   * @returns {Record<string, unknown>} the condition as the save writes it
   */
  function editCondition(condition, key, value) {
    const rows = definitionRows({ trigger: [{ entity: 'sensor' }], condition: [condition], action: [ACTION] });
    rows.conditions[0].fields[key] = value;
    return buildDefinition({ triggers: rows.triggers, conditions: rows.conditions, actions: rows.actions }).condition[0];
  }

  it('stores a numeric state typed in the dialog as a number that would match', () => {
    const saved = editTrigger({ entity: 'sensor', attribute: 'battery' }, 'state', '100');
    assert.equal(typeof saved.state, 'number');
    assert.equal(saved.state, 100);
    // The engine's own comparator: `value === equalValue`. A string here never fires.
    assert.equal(100 === saved.state, true);
  });

  it('does the same for equal and for a condition', () => {
    assert.equal(editTrigger({ entity: 'sensor', attribute: 'battery' }, 'equal', '80').equal, 80);
    assert.equal(editCondition({ entity: 'sensor', attribute: 'battery' }, 'state', '55').state, 55);
    assert.equal(editCondition({ entity: 'sensor', attribute: 'battery' }, 'equal', '55').equal, 55);
  });

  it('keeps a negative and a fractional number numeric', () => {
    assert.equal(editTrigger({ entity: 'sensor', attribute: 'temperature' }, 'state', '-5').state, -5);
    assert.equal(editTrigger({ entity: 'sensor', attribute: 'temperature' }, 'state', '21.5').state, 21.5);
  });

  it('keeps above and below numeric, which they already were', () => {
    assert.equal(editTrigger({ entity: 'sensor', attribute: 'battery' }, 'above', '50').above, 50);
    assert.equal(editTrigger({ entity: 'sensor', attribute: 'battery' }, 'below', '10').below, 10);
  });

  it('leaves text that is not a number the text it was', () => {
    assert.equal(editTrigger({ entity: 'lamp' }, 'state', 'on').state, 'on');
    // A code with a leading zero and a fixed-point spelling are not the number they resemble.
    assert.equal(editTrigger({ entity: 'lamp' }, 'state', '007').state, '007');
    assert.equal(editTrigger({ entity: 'lamp' }, 'state', '1.50').state, '1.50');
    assert.equal(editTrigger({ entity: 'lamp' }, 'state', '1e3').state, '1e3');
  });

  it('types each item of a value list on its own', () => {
    assert.deepEqual(editTrigger({ entity: 'lamp' }, 'state', '1,2').state, [1, 2]);
    assert.deepEqual(editTrigger({ entity: 'lamp' }, 'state', 'on,off').state, ['on', 'off']);
    assert.deepEqual(editTrigger({ entity: 'lamp' }, 'state', '007,008').state, ['007', '008']);
  });

  it('keeps a numeric value the person did not touch numeric', () => {
    const saved = roundTrip({ trigger: [{ entity: 'sensor', attribute: 'battery', state: 100 }], action: [ACTION] });
    assert.equal(saved.trigger[0].state, 100);
    assert.equal(typeof saved.trigger[0].state, 'number');
  });

  it('converts only text a number prints back identically', () => {
    assert.equal(typedScalar('100'), 100);
    assert.equal(typedScalar('-5'), -5);
    assert.equal(typedScalar('21.5'), 21.5);
    assert.equal(typedScalar('007'), '007');
    assert.equal(typedScalar('1.50'), '1.50');
    assert.equal(typedScalar('1e3'), '1e3');
    assert.equal(typedScalar(' 100 '), ' 100 ');
  });
});

describe('clock times in conditions (W3 fix 2)', () => {
  const ACTION = { entity: 'lamp', payload: 'toggle' };

  /**
   * @param {Record<string, unknown>} condition one time condition
   * @returns {Record<string, unknown>} the condition as an unchanged save writes it
   */
  function saveCondition(condition) {
    return roundTrip({ trigger: [{ entity: 'sensor' }], condition: [condition], action: [ACTION] }).condition[0];
  }

  it('normalises after and before to HH:MM:SS', () => {
    const saved = saveCondition({ after: '20:00', before: '23:00' });
    assert.equal(saved.after, '20:00:00');
    assert.equal(saved.before, '23:00:00');
  });

  it('normalises both halves of between', () => {
    assert.equal(saveCondition({ between: '20:00-08:00' }).between, '20:00:00-08:00:00');
    assert.equal(saveCondition({ between: '20:00 - 08:00' }).between, '20:00:00-08:00:00');
  });

  it('tolerates surrounding spaces in every clock field', () => {
    assert.equal(saveCondition({ after: ' 20:00 ' }).after, '20:00:00');
    assert.equal(saveCondition({ before: '07:30:00 ' }).before, '07:30:00');
    assert.equal(roundTrip({ trigger: [{ time: ' 07:30 ' }], action: [ACTION] }).trigger[0].time, '07:30:00');
  });

  it('leaves a value the engine will refuse for the right reason', () => {
    assert.equal(saveCondition({ after: '25:00' }).after, '25:00');
    assert.equal(saveCondition({ between: '20:00' }).between, '20:00');
    assert.equal(saveCondition({ weekday: 'mon' }).weekday, 'mon');
  });
});

// `buildDefinition` used to be given only the rows, so a hand-written top-level key such as
// `description` was deleted the first time the editor saved the automation.
describe('top-level keys the editor has no field for (W3 fix 2)', () => {
  const ACTION = { entity: 'lamp', payload: 'toggle' };

  it('carries a hand-written description through a save', () => {
    const definition = { trigger: [{ entity: 'lamp' }], action: [ACTION], description: 'why this exists' };
    const rows = definitionRows(definition);
    const saved = buildDefinition({ ...rows, source: definition });
    assert.equal(saved.description, 'why this exists');
  });

  it('round-trips the whole automation, unknown keys and all', () => {
    const definition = { trigger: [{ entity: 'lamp' }], action: [ACTION], description: 'kept', owner: 'hallway' };
    const rows = definitionRows(definition);
    assert.deepEqual(buildDefinition({ ...rows, source: definition }), definition);
  });

  it('lists the keys it carries, and none of the schema keys', () => {
    assert.deepEqual(topLevelUnknownKeys({ trigger: [], description: 'x', foo: 1 }), ['description', 'foo']);
    assert.deepEqual(
      topLevelUnknownKeys({ trigger: [], condition: [], action: [], execute_once: true, active: false }),
      [],
    );
    assert.deepEqual(topLevelUnknownKeys(undefined), []);
  });
});

// An untouched open-and-save must write the file it read. `condition: []` and `execute_once: false`
// are semantically the defaults, but dropping them made `definitionsEqual` report a change, so the
// dialog claimed unsaved work for an automation nobody touched.
describe('an unchanged save rewrites no key either (W3 fix 2)', () => {
  const BASE = { trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] };

  it('writes back an explicit empty condition list', () => {
    const definition = { ...BASE, condition: [] };
    const rows = definitionRows(definition);
    const saved = buildDefinition({ ...rows, source: definition });
    assert.deepEqual(saved, definition);
    assert.equal(definitionsEqual(saved, definition), true);
  });

  it('writes back an explicit execute_once: false', () => {
    const definition = { ...BASE, execute_once: false };
    const rows = definitionRows(definition);
    const saved = buildDefinition({ ...rows, source: definition });
    assert.deepEqual(saved, definition);
    assert.equal(definitionsEqual(saved, definition), true);
  });

  it('still writes nothing for a definition that never spelled them out', () => {
    const rows = definitionRows(BASE);
    const saved = buildDefinition({ ...rows, source: BASE });
    assert.equal(Object.prototype.hasOwnProperty.call(saved, 'condition'), false);
    assert.equal(Object.prototype.hasOwnProperty.call(saved, 'execute_once'), false);
    assert.equal(definitionsEqual(saved, BASE), true);
  });
});

describe('the first-save refusals name the card that is on screen', () => {
  // A new automation opens with one empty trigger and one action carrying only a payload. Both are
  // visible cards, so the refusal must say what to fill, not tell the person to add a row they can
  // already see. "Add" is kept for a list that holds no row at all.
  it('says fill for a trigger card that exists, add only when the list is empty', () => {
    assert.equal(NO_TRIGGER_MESSAGE, 'Add at least one trigger.');
    assert.equal(triggerCriterionMessage(0), 'Trigger 1 needs something to watch: fill Action, Attribute or State.');
    assert.equal(triggerCriterionMessage(2), 'Trigger 3 needs something to watch: fill Action, Attribute or State.');
    assert.match(triggerCriterionMessage(0), /^fill |: fill /, 'the verb is fill, never add');
  });

  it('says which action card has no device or scene, add only when there is no action row', () => {
    assert.equal(NO_ACTION_MESSAGE, 'Add at least one action.');
    assert.equal(firstActionWithoutTarget({ action: [{ payload: 'turn_on' }] }), 0);
    assert.equal(actionTargetMessage(0), 'Action 1 needs a device or a scene.');
    assert.equal(firstActionWithoutTarget({ action: [{ entity: 'lamp' }, { payload: 'toggle' }] }), 1);
    assert.equal(actionTargetMessage(1), 'Action 2 needs a device or a scene.');
    // No row at all is the only case that keeps the add wording.
    assert.equal(firstActionWithoutTarget({ action: [] }), -1);
    assert.equal(firstActionWithoutTarget(undefined), -1);
    // A card that names a target is not refused.
    assert.equal(firstActionWithoutTarget({ action: [{ entity: 'lamp' }, { scene: 'Evening' }] }), -1);
    // A webhook card names its target by its URL, and it is refused only when that URL is missing.
    assert.equal(firstActionWithoutTarget({ action: [{ webhook: 'http://ha/api/webhook/x' }] }), -1);
    assert.equal(firstActionWithoutTarget({ action: [{ webhook: '' }] }), 0);
  });

  it('names the webhook URL a card is missing, or the scheme it got wrong', () => {
    assert.equal(webhookUrlMessage(0), 'Action 1 needs the Home Assistant webhook URL.');
    assert.equal(webhookUrlMessage(2, 'scheme'), 'Action 3: the webhook URL must start with http:// or https://.');
  });
});
