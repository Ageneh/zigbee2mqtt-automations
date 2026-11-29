/**
 * @description Engine tests for the three facts the console's register reads: which entities a rule
 * uses, whether a rule that keeps being blocked is distinguishable from one that never fired, and
 * whether Enable and Disable refuse a stale hash the way Save and Remove do.
 * @file engine-list-truth.test.js
 */

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, latestState, removeConfigDir, request, writeConfig } = require('./helpers/harness');

const ENTITIES = [
  { ID: '0x001', name: 'lamp' },
  { ID: '0x002', name: 'desk' },
];
const LAMP_ON = [{ entity: 'lamp', payload: 'turn_on' }];

/**
 * Set up one isolated extension for a test.
 *
 * @param {object} [options] setup options
 * @param {string} [options.start] clock start time
 * @param {Record<string, unknown>} [options.automations] automations.yaml content
 * @param {Record<string, object>} [options.states] entity states keyed by entity ID
 * @returns {object} the fixture
 */
function setup({ start = '2026-06-15T10:00:00', automations = {}, states = {} } = {}) {
  const clock = new FakeClock(start);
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

describe('F7 a summary lists the entities a rule uses, not only the ones it triggers on', () => {
  it('names the entity a time-triggered rule switches', async () => {
    const fixture = setup({
      automations: { dusk: { trigger: { time: '18:00:00' }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      assert.deepEqual(summaryOf(fixture, 'dusk').entities, ['lamp'], 'the lamp it switches is listed');
    } finally {
      teardown(fixture);
    }
  });

  it('lists the trigger entity and the switched entity together, each once', async () => {
    const fixture = setup({
      automations: {
        motion: {
          trigger: { entity: 'desk', state: 'ON' },
          action: [
            { entity: 'lamp', payload: 'turn_on' },
            { entity: 'lamp', payload_off: 'turn_off' },
          ],
        },
      },
    });
    try {
      await fixture.extension.start();
      assert.deepEqual(summaryOf(fixture, 'motion').entities, ['desk', 'lamp'], 'triggers first, then actions, deduplicated');
    } finally {
      teardown(fixture);
    }
  });
});

describe('F8 a rule blocked by a condition does not publish the summary of a rule that never fired', () => {
  const BLOCKED = {
    trigger: { entity: 'lamp', state: 'ON' },
    condition: { entity: 'desk', state: 'ON' },
    action: LAMP_ON,
  };

  it('publishes last_blocked with the condition that stopped it, and no run', async () => {
    const fixture = setup({ automations: { gate: BLOCKED }, states: { '0x002': { state: 'OFF' } } });
    try {
      await fixture.extension.start();
      fixture.host.emitStateChange('0x001', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      const summary = summaryOf(fixture, 'gate');
      assert.equal(summary.last_run, undefined, 'nothing ran, so no run is recorded');
      assert.ok(summary.last_blocked, 'the block is published');
      assert.equal(summary.last_blocked.condition_index, 0, 'it names the first condition');
      assert.equal(typeof summary.last_blocked.at, 'string', 'it carries the instant');
      assert.equal(fixture.host.setMessages.length, 0, 'no action was sent');
    } finally {
      teardown(fixture);
    }
  });

  it('drops last_blocked once a later fire passes its conditions and runs', async () => {
    const fixture = setup({ automations: { gate: BLOCKED }, states: { '0x002': { state: 'OFF' } } });
    try {
      await fixture.extension.start();
      fixture.host.emitStateChange('0x001', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      assert.ok(summaryOf(fixture, 'gate').last_blocked, 'blocked first');
      fixture.host.states.set('0x002', { state: 'ON' });
      fixture.host.emitStateChange('0x001', { state: 'OFF' }, { state: 'ON' }, { state: 'OFF' });
      fixture.host.emitStateChange('0x001', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      const summary = summaryOf(fixture, 'gate');
      assert.ok(summary.last_run, 'the run is recorded');
      assert.equal(summary.last_blocked, undefined, 'the block is history now');
      assert.equal(fixture.host.setMessages.length, 1, 'the action was sent');
    } finally {
      teardown(fixture);
    }
  });

  it('still publishes the conditions_failed event the history panel reads', async () => {
    const fixture = setup({ automations: { gate: BLOCKED }, states: { '0x002': { state: 'OFF' } } });
    try {
      await fixture.extension.start();
      fixture.host.emitStateChange('0x001', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      const events = fixture.host.published
        .filter((message) => message.topic === 'automations/event')
        .map((message) => JSON.parse(message.payload));
      const blocked = events.find((event) => event.type === 'conditions_failed');
      assert.ok(blocked, 'the event is unchanged');
      assert.equal(blocked.conditions[0].index, 0);
    } finally {
      teardown(fixture);
    }
  });
});

describe('F4 Enable and Disable refuse a hash the definition has moved past', () => {
  const EVENT = { trigger: { entity: 'lamp', state: 'ON' }, action: LAMP_ON };

  it('refuses an enable whose hash is stale and leaves the file as it is', async () => {
    const fixture = setup({ automations: { evening: EVENT } });
    try {
      await fixture.extension.start();
      const read = request(fixture.host, 'read', { name: 'evening' });
      assert.equal(read.status, 'ok', JSON.stringify(read));
      assert.equal(request(fixture.host, 'save', { name: 'evening', definition: { ...EVENT, active: false } }).status, 'ok');
      const response = request(fixture.host, 'enable', { name: 'evening', expected_hash: read.data.hash });
      assert.equal(response.status, 'error', JSON.stringify(response));
      assert.match(response.error, /changed since it was read/);
      assert.equal(fixture.extension.definitions.evening.active, false, 'the newer version stands');
    } finally {
      teardown(fixture);
    }
  });

  it('applies the toggle under the hash the caller read', async () => {
    const fixture = setup({ automations: { evening: EVENT } });
    try {
      await fixture.extension.start();
      const read = request(fixture.host, 'read', { name: 'evening' });
      const response = request(fixture.host, 'disable', { name: 'evening', expected_hash: read.data.hash });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(fixture.extension.definitions.evening.active, false);
    } finally {
      teardown(fixture);
    }
  });

  it('keeps the old behaviour for a caller that sends no hash', async () => {
    const fixture = setup({ automations: { evening: EVENT } });
    try {
      await fixture.extension.start();
      assert.equal(request(fixture.host, 'disable', { name: 'evening' }).status, 'ok');
      assert.equal(fixture.extension.definitions.evening.active, false);
    } finally {
      teardown(fixture);
    }
  });
});
