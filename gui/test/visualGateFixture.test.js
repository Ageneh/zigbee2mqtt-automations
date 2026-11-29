import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { ANSWERS, BRIDGE_INFO, DEVICES, STATE } from '../scripts/visual-gate.mjs';
import { engineSentence, entityLabel } from '../src/format.js';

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
  it('renders the engine’s unreadable-value sentence with the device named', () => {
    const text = engineSentence(conditionDetail(0), { devices: DEVICES });
    assert.equal(text, "event condition is false for entity “lamp_hall”: it is unavailable, so attribute 'state' could not be read");
  });

  it('renders an unknown value the same way', () => {
    const text = engineSentence(conditionDetail(1), { devices: DEVICES });
    assert.match(text, /entity “motion_hall”: it is unknown/);
  });

  it('keeps the comparator a trigger read against an unreadable state', () => {
    // The comparator here names `ON`, not the unreadable value, so the engine refused it. The line
    // shows that comparison, and never claims the state cannot be compared.
    const text = engineSentence(test.triggers[0].detail, { devices: DEVICES });
    assert.equal(text, 'lamp_hall.state = "unavailable" = "ON"');
    assert.doesNotMatch(text, /cannot be compared/);
  });
});

describe('an attribute absent in one state', () => {
  it('renders the engine’s absent-attribute sentence with the device named', () => {
    const text = engineSentence(conditionDetail(2), { devices: DEVICES });
    assert.equal(
      text,
      "event condition is false for entity “Küche & Flur (Licht)”: it does not report attribute 'brightness' in its current state",
    );
  });
});

describe('a punctuated, non-ASCII name', () => {
  it('resolves to the name the person knows, unaltered', () => {
    assert.equal(entityLabel('Küche & Flur (Licht)', DEVICES), 'Küche & Flur (Licht)');
  });
});

// The three fixture facts a lane had to add for itself before it could test what it came for.
describe('the fixture answers in the shapes the engine uses', () => {
  it('names every device by IEEE address, so an ambiguity test can name one', () => {
    for (const device of DEVICES) assert.match(device.ieee_address, /^0x[0-9a-f]{16}$/);
    assert.ok(DEVICES.some((left, index) => DEVICES.some((right, other) => other !== index && right.friendly_name === left.friendly_name)));
  });

  it('answers the scenes op as a map of name to entries, as `opScenes` does', () => {
    const scenes = ANSWERS.scenes.data;
    assert.ok(!Array.isArray(scenes));
    assert.ok(Array.isArray(scenes.Evening));
    assert.equal(ANSWERS.reload.data.scenes, STATE.scenes.length);
  });

  it('carries the state topic’s scene summaries, not the op’s map', () => {
    for (const scene of STATE.scenes) assert.equal(typeof scene.name, 'string');
  });

  it('carries the bridge info’s permit_join, which the discovery panel reads', () => {
    assert.equal(typeof BRIDGE_INFO.permit_join, 'boolean');
  });
});
