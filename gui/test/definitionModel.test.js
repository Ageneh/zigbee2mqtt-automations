import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACTION_FIELDS,
  CONDITION_FIELDS,
  LIST_KEYS,
  NUMBER_KEYS,
  SUN_CALC_VALUES,
  TRIGGER_FIELDS,
  TRIGGER_KIND_FIELDS,
  actionKindOf,
  buildDefinition,
  canonical,
  definitionRows,
  conditionKindOf,
  definitionsEqual,
  fieldsForRow,
  fromRow,
  parseScalar,
  rowKeys,
  sceneNameTaken,
  sceneRows,
  toList,
  toRow,
  triggerKindOf,
} from '../src/definitionModel.js';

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
    ['turn_off_after', 'action'],
  ];

  /**
   * @param {string} key the number field being typed into
   * @param {'trigger'|'action'} place the list the editor renders it in
   * @param {number} value the typed value
   * @returns {Record<string, unknown>} the editor state holding that one row
   */
  function typedState(key, place, value) {
    // The row carries the kind the card is showing, so the save knows which fields to write. The
    // coordinates belong to a time trigger, so the row needs one; `for`/`above`/`below` belong to
    // an event trigger.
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
      conditions: [],
      actions: [place === 'action' ? { ...action, fields: { [key]: value }, kind: 'entity' } : action],
    };
  }

  it('covers every number key the model declares', () => {
    assert.deepEqual(new Set(PLACEMENT.map(([key]) => key)), NUMBER_KEYS);
  });

  for (const [key, place] of PLACEMENT) {
    it(`keeps the number typed into ${key}`, () => {
      const saved = buildDefinition(typedState(key, place, 30));
      const entry = place === 'trigger' ? saved.trigger[0] : saved.action[0];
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

describe('scene rows (FIX-11)', () => {
  it('yields no rows for a scene whose entries never arrived', () => {
    assert.deepEqual(sceneRows(undefined), []);
    assert.deepEqual(sceneRows({}), []);
  });

  it('turns entries into rows, defaulting a missing payload', () => {
    assert.deepEqual(sceneRows([{ entity: 'lamp', payload: 'turn_on' }]), [{ entity: 'lamp', payload: 'turn_on' }]);
    assert.deepEqual(sceneRows([{ entity: 'lamp' }]), [{ entity: 'lamp', payload: 'turn_on' }]);
    assert.deepEqual(sceneRows([{ entity: 'lamp', payload: { brightness: 40 } }]), [
      { entity: 'lamp', payload: JSON.stringify({ brightness: 40 }, null, 2) },
    ]);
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

  it('reads an action by whether it names a scene', () => {
    assert.equal(actionKindOf({ entity: 'lamp' }), 'entity');
    assert.equal(actionKindOf({ scene: 'evening' }), 'scene');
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
      condition: [{ after: '20:00', before: '23:00' }],
      action: [{ scene: 'evening' }],
    };
    assert.deepEqual(roundTrip(definition), definition);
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
