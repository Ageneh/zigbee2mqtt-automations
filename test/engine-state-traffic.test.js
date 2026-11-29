/**
 * @description Every event used to republish the whole retained state, so one line of news cost a
 * full snapshot. This proves against the built engine that an event which changes nothing writes
 * nothing, a run writes one snapshot rather than two, and a reconnect still rewrites the retained
 * snapshot even when it is unchanged. Fake clock, no broker, no network.
 * @file engine-state-traffic.test.js
 */

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, removeConfigDir, writeConfig } = require('./helpers/harness');

const ENTITIES = [
  { ID: '0x001', name: 'lamp' },
  { ID: '0x002', name: 'desk' },
];
const LAMP_ON = [{ entity: 'lamp', payload: 'turn_on' }];
const EVENT_AUTOMATION = { trigger: { entity: 'lamp', state: 'ON' }, action: LAMP_ON };

/**
 * Set up one isolated extension with the given automations.
 *
 * @param {Record<string, unknown>} automations automations.yaml content
 * @returns {object} the fixture
 */
function setup(automations) {
  const clock = new FakeClock('2026-06-15T10:00:00');
  clock.install();
  const dir = createConfigDir();
  writeConfig('automations.yaml', automations);
  writeConfig('scenes.yaml', {});
  const host = createHost({ entities: ENTITIES });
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
 * How many retained state messages were published so far.
 *
 * @param {object} fixture fixture returned by setup
 * @returns {number} the count
 */
function statePublishes(fixture) {
  return fixture.host.published.filter((entry) => entry.topic === 'automations/state').length;
}

describe('F6 an event does not republish an unchanged snapshot', () => {
  it('publishes the retained state once for a run, not once per event record', async () => {
    const fixture = setup({ evening: EVENT_AUTOMATION });
    try {
      await fixture.extension.start();
      const before = statePublishes(fixture);
      fixture.host.emitStateChange('0x001', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      assert.equal(statePublishes(fixture) - before, 1, 'the run wrote one snapshot, not two');
    } finally {
      teardown(fixture);
    }
  });

  it('publishes no state for a change that matches no automation', async () => {
    const fixture = setup({ evening: EVENT_AUTOMATION });
    try {
      await fixture.extension.start();
      const before = statePublishes(fixture);
      fixture.host.emitStateChange('0x002', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      assert.equal(statePublishes(fixture) - before, 0, 'nothing changed, so nothing was written');
    } finally {
      teardown(fixture);
    }
  });

  it('rewrites the retained snapshot on reconnect even when it is unchanged', async () => {
    const fixture = setup({ evening: EVENT_AUTOMATION });
    try {
      await fixture.extension.start();
      const before = statePublishes(fixture);
      for (const handler of fixture.host.publishedHandlers) handler({ topic: 'zigbee2mqtt/bridge/state', payload: '{"state":"online"}' });
      assert.equal(statePublishes(fixture) - before, 1, 'the broker restart is recoverable');
    } finally {
      teardown(fixture);
    }
  });
});
