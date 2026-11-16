import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ACTION_FIELDS,
  LIST_KEYS,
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
