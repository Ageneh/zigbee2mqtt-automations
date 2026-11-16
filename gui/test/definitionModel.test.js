import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACTION_FIELDS,
  CONDITION_FIELDS,
  LIST_KEYS,
  NUMBER_KEYS,
  TRIGGER_FIELDS,
  buildDefinition,
  canonical,
  definitionRows,
  definitionsEqual,
  fromRow,
  parseScalar,
  sceneNameTaken,
  sceneRows,
  toList,
  toRow,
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
    const action = { fields: { entity: 'lamp' }, payload: { preset: 'turn_off', json: '' }, payloadOff: '' };
    return {
      triggers: [{ fields: place === 'trigger' ? { [key]: value } : { entity: 'lamp' } }],
      conditions: [],
      actions: [place === 'action' ? { ...action, fields: { [key]: value } } : action],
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
