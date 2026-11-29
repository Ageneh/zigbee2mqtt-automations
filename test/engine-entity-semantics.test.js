/**
 * @description Engine tests for the three entity semantics a live-house check found unhandled:
 * a friendly name two devices share, an entity that is unavailable or unknown, and an attribute
 * that exists only in one state. Each is pinned to a stated, tested behaviour rather than a guess.
 * Fake clock, no broker, no network.
 * @file engine-entity-semantics.test.js
 */

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, latestState, removeConfigDir, request, writeConfig } = require('./helpers/harness');

// Two devices share `lamp_hall` on purpose: z2m keeps names unique, but a hand-edited database or a
// fixture can hold two, and that is the case the engine used to resolve to the first one silently.
const ENTITIES = [
  { ID: '0x001', name: 'lamp_hall' },
  { ID: '0x003', name: 'lamp_hall' },
  { ID: '0x002', name: 'motion_hall' },
  { ID: '0x004', name: 'kitchen' },
  { ID: '0x005', name: 'hall_light' },
];
const LAMP_ON = [{ entity: 'kitchen', payload: 'turn_on' }];

/**
 * Set up one isolated extension for a test.
 *
 * @param {object} [options] setup options
 * @param {Record<string, unknown>} [options.automations] automations.yaml content
 * @param {Record<string, object>} [options.states] entity states keyed by entity ID
 * @returns {object} the fixture
 */
function setup({ automations = {}, states = {} } = {}) {
  const clock = new FakeClock('2026-06-15T10:00:00');
  clock.install();
  const dir = createConfigDir();
  writeConfig('automations.yaml', automations);
  writeConfig('scenes.yaml', {});
  const host = createHost({ entities: ENTITIES, states });
  const extension = createExtension(host);
  return { clock, dir, host, extension };
}

/**
 * Tear one fixture down.
 *
 * @param {object} fixture fixture returned by setup
 */
function teardown(fixture) {
  fixture.clock.restore();
  removeConfigDir(fixture.dir);
}

/**
 * The summary the retained state publishes for one automation.
 *
 * @param {object} fixture fixture returned by setup
 * @param {string} name the automation's name
 * @returns {Record<string, any>} its summary
 */
function summaryOf(fixture, name) {
  return latestState(fixture.host).automations.find((automation) => automation.name === name);
}

/**
 * Every event of one type the extension published.
 *
 * @param {object} fixture fixture returned by setup
 * @param {string} type the event type
 * @returns {Array<Record<string, any>>} the matching events
 */
function eventsOf(fixture, type) {
  return fixture.host.published
    .filter((message) => message.topic === 'automations/event')
    .map((message) => JSON.parse(message.payload))
    .filter((event) => event.type === type);
}

describe('W5-1 a friendly name two devices share is refused at load', () => {
  const AMBIGUOUS = { trigger: { entity: 'lamp_hall', state: 'ON' }, action: LAMP_ON };

  it('validate names both candidates and refuses the definition', async () => {
    const fixture = setup();
    try {
      await fixture.extension.start();
      const answer = request(fixture.host, 'validate', { definition: AMBIGUOUS });
      assert.equal(answer.status, 'ok', JSON.stringify(answer));
      assert.equal(answer.data.valid, false, 'the definition is refused');
      const message = answer.data.errors.map((issue) => issue.message).join(' ');
      assert.match(message, /ambiguous/, `the refusal says so: ${message}`);
      assert.match(message, /0x001/, 'it names the first device');
      assert.match(message, /0x003/, 'it names the second device');
    } finally {
      teardown(fixture);
    }
  });

  it('refuses it at load and publishes the reason, and it never runs', async () => {
    const fixture = setup({ automations: { gate: AMBIGUOUS }, states: { '0x001': { state: 'OFF' } } });
    try {
      await fixture.extension.start();
      const summary = summaryOf(fixture, 'gate');
      assert.ok(summary.load_error, 'the refusal is published');
      assert.match(summary.load_error.message, /ambiguous/);
      assert.equal(summary.active, false, 'a refused automation is not active');
      fixture.host.emitStateChange('0x001', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      assert.equal(fixture.host.setMessages.length, 0, 'nothing ran');
    } finally {
      teardown(fixture);
    }
  });

  it('save refuses it rather than writing an ambiguous rule', async () => {
    const fixture = setup();
    try {
      await fixture.extension.start();
      const answer = request(fixture.host, 'save', { name: 'gate', definition: AMBIGUOUS });
      assert.equal(answer.status, 'error', JSON.stringify(answer));
      assert.match(answer.error, /ambiguous/);
    } finally {
      teardown(fixture);
    }
  });

  it('accepts the IEEE address that disambiguates the same device', async () => {
    const fixture = setup();
    try {
      await fixture.extension.start();
      const answer = request(fixture.host, 'validate', {
        definition: { trigger: { entity: '0x001', state: 'ON' }, action: LAMP_ON },
      });
      assert.equal(answer.data.valid, true, JSON.stringify(answer.data.errors));
    } finally {
      teardown(fixture);
    }
  });

  it('leaves an unambiguous name alone', async () => {
    const fixture = setup();
    try {
      await fixture.extension.start();
      const answer = request(fixture.host, 'validate', {
        definition: { trigger: { entity: 'motion_hall', state: 'ON' }, action: LAMP_ON },
      });
      assert.equal(answer.data.valid, true, JSON.stringify(answer.data.errors));
    } finally {
      teardown(fixture);
    }
  });
});

describe('W5-2 an unavailable or unknown entity has no reading', () => {
  const NOT_EQUAL_GATE = {
    trigger: { entity: 'motion_hall', state: 'ON' },
    condition: { entity: 'hall_light', not_equal: 'on' },
    action: LAMP_ON,
  };

  it('a not_equal condition on an unavailable entity fails closed and records why', async () => {
    const fixture = setup({ automations: { gate: NOT_EQUAL_GATE }, states: { '0x005': { state: 'unavailable' } } });
    try {
      await fixture.extension.start();
      fixture.host.emitStateChange('0x002', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      const summary = summaryOf(fixture, 'gate');
      assert.equal(fixture.host.setMessages.length, 0, 'the action was not sent');
      assert.equal(summary.last_run, undefined, 'nothing ran');
      assert.ok(summary.last_blocked, 'the block is published');
      assert.match(summary.last_blocked.reason, /unavailable/, `the reason names it: ${summary.last_blocked.reason}`);
    } finally {
      teardown(fixture);
    }
  });

  it('the conditions_failed event carries the same reason', async () => {
    const fixture = setup({ automations: { gate: NOT_EQUAL_GATE }, states: { '0x005': { state: 'unavailable' } } });
    try {
      await fixture.extension.start();
      fixture.host.emitStateChange('0x002', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      const [blocked] = eventsOf(fixture, 'conditions_failed');
      assert.ok(blocked, 'the event is published');
      assert.match(blocked.conditions[0].reason, /unavailable/, `the event names it: ${blocked.conditions[0].reason}`);
    } finally {
      teardown(fixture);
    }
  });

  it('an unknown value behaves the same as unavailable', async () => {
    const fixture = setup({ automations: { gate: NOT_EQUAL_GATE }, states: { '0x005': { state: 'unknown' } } });
    try {
      await fixture.extension.start();
      fixture.host.emitStateChange('0x002', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      assert.equal(fixture.host.setMessages.length, 0, 'the action was not sent');
      assert.match(summaryOf(fixture, 'gate').last_blocked.reason, /unknown/);
    } finally {
      teardown(fixture);
    }
  });

  it('an attribute trigger with not_equal does not fire on an unavailable value', async () => {
    const fixture = setup({
      automations: { watch: { trigger: { entity: 'hall_light', attribute: 'occupancy', not_equal: 'present' }, action: LAMP_ON } },
      states: { '0x005': { occupancy: 'present' } },
    });
    try {
      await fixture.extension.start();
      fixture.host.emitStateChange('0x005', { occupancy: 'unknown' }, { occupancy: 'present' }, { occupancy: 'unknown' });
      const summary = summaryOf(fixture, 'watch');
      assert.equal(summary.last_run, undefined, 'the trigger did not fire');
      assert.equal(fixture.host.setMessages.length, 0, 'nothing ran');
    } finally {
      teardown(fixture);
    }
  });

  it('a trigger that names unavailable explicitly still fires', async () => {
    const fixture = setup({
      automations: { watch: { trigger: { entity: 'hall_light', state: 'unavailable' }, action: LAMP_ON } },
      states: { '0x005': { state: 'on' } },
    });
    try {
      await fixture.extension.start();
      fixture.host.emitStateChange('0x005', { state: 'unavailable' }, { state: 'on' }, { state: 'unavailable' });
      assert.equal(fixture.host.setMessages.length, 1, 'the owner asked for it by name, so it fires');
    } finally {
      teardown(fixture);
    }
  });

  it('test reports the unavailable condition false with a plain sentence', async () => {
    const fixture = setup({ automations: { gate: NOT_EQUAL_GATE }, states: { '0x005': { state: 'unavailable' } } });
    try {
      await fixture.extension.start();
      const answer = request(fixture.host, 'test', { name: 'gate' });
      assert.equal(answer.status, 'ok', JSON.stringify(answer));
      assert.equal(answer.data.conditions[0].result, false, 'the condition is not met');
      assert.match(answer.data.conditions[0].detail, /unavailable/, `the detail says why: ${answer.data.conditions[0].detail}`);
    } finally {
      teardown(fixture);
    }
  });
});

describe('W5-3 an attribute absent in one state is not a reading', () => {
  const BRIGHTNESS_GATE = {
    trigger: { entity: 'motion_hall', state: 'ON' },
    condition: { entity: 'kitchen', attribute: 'brightness', above: 0 },
    action: LAMP_ON,
  };

  it('a condition on a brightness the dark lamp does not publish fails closed', async () => {
    const fixture = setup({ automations: { gate: BRIGHTNESS_GATE }, states: { '0x004': { state: 'off' } } });
    try {
      await fixture.extension.start();
      fixture.host.emitStateChange('0x002', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      const summary = summaryOf(fixture, 'gate');
      assert.equal(fixture.host.setMessages.length, 0, 'the action was not sent');
      assert.ok(summary.last_blocked, 'the block is published');
      assert.match(summary.last_blocked.reason, /does not report attribute 'brightness'/, `the reason names the attribute: ${summary.last_blocked.reason}`);
    } finally {
      teardown(fixture);
    }
  });

  it('a not_equal on an absent attribute fails closed too', async () => {
    const fixture = setup({
      automations: {
        gate: {
          trigger: { entity: 'motion_hall', state: 'ON' },
          condition: { entity: 'kitchen', attribute: 'brightness', not_equal: 0 },
          action: LAMP_ON,
        },
      },
      states: { '0x004': { state: 'off' } },
    });
    try {
      await fixture.extension.start();
      fixture.host.emitStateChange('0x002', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      assert.equal(fixture.host.setMessages.length, 0, 'the action was not sent');
      assert.match(summaryOf(fixture, 'gate').last_blocked.reason, /does not report attribute/);
    } finally {
      teardown(fixture);
    }
  });

  it('test tells an absent attribute apart from a missing entity', async () => {
    const fixture = setup({ automations: { gate: BRIGHTNESS_GATE }, states: { '0x004': { state: 'off' } } });
    try {
      await fixture.extension.start();
      const absent = request(fixture.host, 'test', { name: 'gate' });
      assert.match(absent.data.conditions[0].detail, /does not report attribute 'brightness'/, 'the attribute is absent');
      // Remove the entity: the same condition now names a missing entity, not a missing attribute.
      fixture.host.byId.delete('0x004');
      const missing = request(fixture.host, 'test', { name: 'gate' });
      assert.match(missing.data.conditions[0].detail, /not found/, 'the entity is missing');
      assert.notEqual(absent.data.conditions[0].detail, missing.data.conditions[0].detail, 'the two cases read differently');
    } finally {
      teardown(fixture);
    }
  });
});
