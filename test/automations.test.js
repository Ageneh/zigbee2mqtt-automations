/**
 * @description Engine tests for the z2auto extension. Each block reproduces one defect from the
 * reconciled review and asserts the behaviour the fix must restore. Everything runs against the
 * built output with a fake clock, a fake z2m host and stubbed zigbee2mqtt util modules: no broker
 * and no real zigbee2mqtt is contacted.
 * @file automations.test.js
 */

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, latestState, removeConfigDir, request, writeConfig } = require('./helpers/harness');

const ENTITIES = [
  { ID: '0x001', name: 'lamp' },
  { ID: '0x002', name: 'desk' },
  { ID: '0x003', name: 'sensor' },
];
const LAMP_ON = [{ entity: 'lamp', payload: 'turn_on' }];
const HOUR = 60 * 60 * 1000;

/**
 * Set up one isolated extension for a test.
 *
 * @param {object} [options] setup options
 * @param {string} [options.start] clock start time
 * @param {Record<string, unknown>} [options.automations] automations.yaml content
 * @param {Record<string, unknown>} [options.scenes] scenes.yaml content
 * @param {Record<string, object>} [options.states] entity states
 * @returns {object} the fixture
 */
function setup({ start = '2026-06-15T10:00:00', automations = {}, scenes = {}, states = {} } = {}) {
  const clock = new FakeClock(start);
  clock.install();
  const dir = createConfigDir();
  writeConfig('automations.yaml', automations);
  writeConfig('scenes.yaml', scenes);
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
 * The messages the extension asked z2m to send, with their payloads parsed.
 *
 * @param {object} fixture fixture returned by setup
 * @returns {object[]} the sends
 */
function sends(fixture) {
  return fixture.host.setMessages.map((message) => ({ topic: message.topic, payload: JSON.parse(message.message) }));
}

describe('FIX-01 a time automation saved or enabled through the console is armed', () => {
  it('fires a time automation saved through the console', async () => {
    const fixture = setup();
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'save', { name: 'evening', definition: { trigger: { time: '18:00:00' }, action: LAMP_ON } });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(fixture.extension.timeTriggerTimeouts.size, 1, 'exactly one timer is armed for the saved instance');
      assert.ok(latestState(fixture.host).automations[0].next_fire, 'the summary still reports a next fire');
      fixture.clock.tick(8 * HOUR);
      assert.deepEqual(sends(fixture), [{ topic: 'zigbee2mqtt/lamp/set', payload: { state: 'ON' } }]);
    } finally {
      teardown(fixture);
    }
  });

  it('fires a time automation enabled through the console', async () => {
    const fixture = setup({
      automations: { evening: { active: false, trigger: { time: '18:00:00' }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      assert.equal(fixture.extension.timeTriggerTimeouts.size, 0, 'a disabled automation is not armed');
      const response = request(fixture.host, 'enable', { name: 'evening' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(fixture.extension.timeTriggerTimeouts.size, 1);
      fixture.clock.tick(8 * HOUR);
      assert.equal(sends(fixture).length, 1);
    } finally {
      teardown(fixture);
    }
  });

  it('still fires a time automation loaded from YAML', async () => {
    const fixture = setup({ automations: { evening: { trigger: { time: '18:00:00' }, action: LAMP_ON } } });
    try {
      await fixture.extension.start();
      assert.equal(fixture.extension.timeTriggerTimeouts.size, 1);
      fixture.clock.tick(8 * HOUR);
      assert.equal(sends(fixture).length, 1);
    } finally {
      teardown(fixture);
    }
  });
});
