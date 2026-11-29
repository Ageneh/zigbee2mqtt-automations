import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ANSWERS, DEVICES } from '../scripts/visual-gate.mjs';
import { engineDetailText, entityLabel } from '../src/format.js';

// The gate's fixture carries the four facts the live house check found — a duplicate name, an
// unavailable entity, an unknown entity and an attribute absent in one state — plus a punctuated
// name. Until now only the gate read them, and only for layout. These tests assert the product's
// behaviour under each, against the same literals the gate serves, so a fixture that drifts from
// the engine, or a product that stops handling a fact, fails here rather than at home.
const test = ANSWERS.test.data;

/**
 * @param {number} index condition position in the fixture
 * @returns {string} the condition's engine detail
 */
function conditionDetail(index) {
  return test.conditions[index].detail;
}

describe('visual-gate fixture answers in the engine shapes', () => {
  it('states each condition the way the engine states it, not a paraphrase', () => {
    assert.match(conditionDetail(0), /^event condition is false for entity #[^#]+#: it is unavailable, so attribute '[^']+' could not be read$/);
    assert.match(conditionDetail(1), /^event condition is false for entity #[^#]+#: it is unknown, so attribute '[^']+' could not be read$/);
    assert.match(conditionDetail(2), /^event condition is false for entity #[^#]+#: it does not report attribute '[^']+' in its current state$/);
  });

  it('carries the trigger comparator the engine includes', () => {
    assert.match(test.triggers[0].detail, /= "unavailable" = "ON"$/);
  });
});

describe('a name two devices share', () => {
  it('resolves each device by its IEEE address to the shared name', () => {
    assert.equal(entityLabel('0x00158d0000000001', DEVICES), 'lamp_hall');
    assert.equal(entityLabel('0x00158d0000000003', DEVICES), 'lamp_hall');
  });
});

describe('an entity Zigbee2MQTT cannot read', () => {
  it('says an unavailable entity is offline, not merely not met', () => {
    const text = engineDetailText(conditionDetail(0), { devices: DEVICES });
    assert.match(text, /“lamp_hall” is offline/);
    assert.doesNotMatch(text, /could not be read/);
  });

  it('says an unknown entity is not reporting a value', () => {
    const text = engineDetailText(conditionDetail(1), { devices: DEVICES });
    assert.match(text, /“motion_hall” is not reporting a value/);
    assert.doesNotMatch(text, /could not be read/);
  });

  it('rewrites a trigger that read an unreadable state', () => {
    const text = engineDetailText(test.triggers[0].detail, { devices: DEVICES });
    assert.match(text, /“lamp_hall” is offline/);
    assert.match(text, /cannot be compared/);
  });
});

describe('an attribute absent in one state', () => {
  it('says the device has no such attribute now, and it is not the same as missing', () => {
    const text = engineDetailText(conditionDetail(2), { devices: DEVICES });
    assert.match(text, /“Küche & Flur \(Licht\)” has no brightness right now/);
    assert.match(text, /not the same as the device being missing/);
    assert.doesNotMatch(text, /does not report attribute/);
  });
});

describe('a punctuated, non-ASCII name', () => {
  it('resolves to the name the person knows, unaltered', () => {
    assert.equal(entityLabel('Küche & Flur (Licht)', DEVICES), 'Küche & Flur (Licht)');
  });
});
