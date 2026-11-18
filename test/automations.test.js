/**
 * @description Engine tests for the z2auto extension. Each block reproduces one defect from the
 * reconciled review and asserts the behaviour the fix must restore. Everything runs against the
 * built output with a fake clock, a fake z2m host and stubbed zigbee2mqtt util modules: no broker
 * and no real zigbee2mqtt is contacted.
 * @file automations.test.js
 */

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { FakeClock, corruptConfig, createConfigDir, createExtension, createHost, latestState, removeConfigDir, request, writeConfig } = require('./helpers/harness');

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

describe('FIX-02 a failed reload keeps the engine running and the state honest', () => {
  const EVENT_AUTOMATION = { trigger: { entity: 'lamp', state: 'ON' }, action: LAMP_ON };

  it('keeps the registrations and the retained state when automations.yaml cannot be read', async () => {
    const fixture = setup({ automations: { evening: EVENT_AUTOMATION } });
    try {
      await fixture.extension.start();
      const before = latestState(fixture.host);
      assert.equal(before.automations[0].active, true);
      corruptConfig('automations.yaml');
      const response = request(fixture.host, 'reload');
      assert.equal(response.status, 'error', JSON.stringify(response));
      assert.match(response.error, /automations\.yaml/);
      assert.deepEqual(latestState(fixture.host), before, 'the retained state still lists the running automation');
      assert.ok(fixture.extension.midnightTimeout, 'the midnight clock keeps running');
      fixture.host.emitStateChange('0x001', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      assert.equal(sends(fixture).length, 1, 'the previous automation still fires');
    } finally {
      teardown(fixture);
    }
  });

  it('reports the new counts after a successful reload', async () => {
    const fixture = setup({ automations: { evening: EVENT_AUTOMATION } });
    try {
      await fixture.extension.start();
      writeConfig('automations.yaml', {
        evening: EVENT_AUTOMATION,
        night: { trigger: { entity: 'desk', state: 'ON' }, action: LAMP_ON },
      });
      const response = request(fixture.host, 'reload');
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(response.data.automations, 2);
      assert.equal(response.data.scenes, 0);
    } finally {
      teardown(fixture);
    }
  });
});

describe('FIX-03 multi-entity triggers and per-instance for timers', () => {
  it('registers one instance per entity of an array trigger and fires on either', async () => {
    const fixture = setup();
    try {
      await fixture.extension.start();
      const definition = { trigger: { entity: ['lamp', 'desk'], state: 'ON' }, action: LAMP_ON };
      const saved = request(fixture.host, 'save', { name: 'both', definition });
      assert.equal(saved.status, 'ok', JSON.stringify(saved));
      assert.equal(fixture.extension.eventAutomations['0x001'].length, 1);
      assert.equal(fixture.extension.eventAutomations['0x002'].length, 1);
      fixture.host.emitStateChange('0x001', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      fixture.host.emitStateChange('0x002', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      assert.equal(sends(fixture).length, 2, 'each entity of the array triggers the automation');
    } finally {
      teardown(fixture);
    }
  });

  it('names the entity that does not resolve in an array trigger', async () => {
    const fixture = setup();
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'validate', {
        definition: { trigger: { entity: ['lamp', 'nope'], state: 'ON' }, action: LAMP_ON },
      });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(response.data.valid, false);
      assert.ok(
        response.data.errors.some((issue) => issue.message.includes('#nope#')),
        JSON.stringify(response.data.errors),
      );
    } finally {
      teardown(fixture);
    }
  });

  it('gives two automations on one shared trigger object their own for timer', async () => {
    const fixture = setup();
    try {
      await fixture.extension.start();
      // A YAML anchor hands both automations the same trigger object; js-yaml shares it.
      const shared = { entity: 'lamp', state: 'ON', for: 5 };
      fixture.extension.registerAutomation('first', { trigger: shared, action: LAMP_ON });
      fixture.extension.registerAutomation('second', { trigger: shared, action: [{ entity: 'desk', payload: 'turn_on' }] });
      fixture.host.emitStateChange('0x001', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      assert.equal(fixture.extension.triggerForTimeouts.size, 2, 'one for timer per instance');
      assert.equal(fixture.extension.pendingFor.size, 2);
      fixture.clock.tick(5 * 1000);
      assert.equal(sends(fixture).length, 2, 'both automations run once');
    } finally {
      teardown(fixture);
    }
  });
});

describe('a save under a hash refuses a name that moved or is gone', () => {
  const EVENT = { trigger: { entity: 'lamp', state: 'ON' }, action: LAMP_ON };

  it('refuses an edit whose automation was deleted instead of recreating it', async () => {
    const fixture = setup({ automations: { evening: EVENT } });
    try {
      await fixture.extension.start();
      const read = request(fixture.host, 'read', { name: 'evening' });
      assert.equal(read.status, 'ok', JSON.stringify(read));
      assert.equal(request(fixture.host, 'remove', { name: 'evening', expected_hash: read.data.hash }).status, 'ok');
      const response = request(fixture.host, 'save', {
        name: 'evening',
        definition: EVENT,
        expected_hash: read.data.hash,
      });
      assert.equal(response.status, 'error', JSON.stringify(response));
      assert.match(response.error, /deleted/);
      assert.equal(fixture.extension.definitions.evening, undefined, 'the delete stands and nothing was written');
    } finally {
      teardown(fixture);
    }
  });

  it('refuses an edit whose automation changed under the same name', async () => {
    const fixture = setup({ automations: { evening: EVENT } });
    try {
      await fixture.extension.start();
      const read = request(fixture.host, 'read', { name: 'evening' });
      assert.equal(request(fixture.host, 'save', { name: 'evening', definition: { ...EVENT, active: false } }).status, 'ok');
      const response = request(fixture.host, 'save', {
        name: 'evening',
        definition: EVENT,
        expected_hash: read.data.hash,
      });
      assert.equal(response.status, 'error', JSON.stringify(response));
      assert.match(response.error, /changed since it was read/);
    } finally {
      teardown(fixture);
    }
  });

  it('still saves a create that carries an empty hash', async () => {
    const fixture = setup();
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'save', { name: 'fresh', definition: EVENT, expected_hash: '' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.ok(fixture.extension.definitions.fresh, 'the create wrote');
    } finally {
      teardown(fixture);
    }
  });
});

describe('FIX-14 run now executes the action list once', () => {
  it('sends each action once for an automation with two triggers', async () => {
    const fixture = setup({
      automations: {
        pair: {
          trigger: [
            { entity: 'lamp', state: 'ON' },
            { entity: 'desk', state: 'ON' },
          ],
          action: LAMP_ON,
        },
      },
    });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'run', { name: 'pair' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(sends(fixture).length, 1, 'one click, one device command');
    } finally {
      teardown(fixture);
    }
  });
});

describe('FIX-15 a missing scene is skipped, not thrown', () => {
  it('keeps running the sibling actions and records the missing scene', async () => {
    const fixture = setup({
      automations: {
        bedtime: {
          trigger: { entity: 'lamp', state: 'ON' },
          action: [{ scene: 'evening' }, { entity: 'desk', payload: 'turn_on' }],
        },
      },
      scenes: { evening: [{ entity: 'lamp', payload: 'turn_off' }] },
    });
    try {
      await fixture.extension.start();
      assert.equal(request(fixture.host, 'scene_remove', { name: 'evening' }).status, 'ok');
      fixture.host.emitStateChange('0x001', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      assert.deepEqual(sends(fixture), [{ topic: 'zigbee2mqtt/desk/set', payload: { state: 'ON' } }], 'the sibling action still ran');
      const summary = latestState(fixture.host).automations.find((automation) => automation.name === 'bedtime');
      assert.match(summary.last_error.message, /evening/, JSON.stringify(summary));
      // The positive control for the class: a genuine failure says it is one, so the console keeps
      // rendering it as an error and never as a late or missed trigger.
      assert.equal(summary.last_error.kind, 'error', JSON.stringify(summary));
    } finally {
      teardown(fixture);
    }
  });
});

describe('a run that sent nothing reports why, so the console does not guess conditions', () => {
  it('marks a condition stop and leaves an all-actions-skipped run unmarked', async () => {
    const fixture = setup({
      automations: {
        // Condition is false at the fixture's clock time (10:00), so honouring it stops the run.
        gated: { trigger: { time: '18:00:00' }, condition: [{ between: '20:00:00-22:00:00' }], action: LAMP_ON },
        // No condition at all, and its only action names a scene that is removed after load: every
        // action is skipped at run time, which answers the same empty shape a condition stop does.
        broken: { trigger: { time: '18:00:00' }, action: [{ scene: 'Solo' }] },
      },
      scenes: { Solo: [{ entity: 'lamp', payload: 'turn_on' }] },
    });
    try {
      await fixture.extension.start();
      const gated = request(fixture.host, 'run', { name: 'gated', honour_conditions: true });
      assert.equal(gated.status, 'ok', JSON.stringify(gated));
      assert.deepEqual(gated.data, { ran: false, actions: [], conditions_failed: true }, 'a condition stop says so');

      assert.equal(request(fixture.host, 'scene_remove', { name: 'Solo' }).status, 'ok');
      const broken = request(fixture.host, 'run', { name: 'broken', honour_conditions: true });
      assert.equal(broken.status, 'ok', JSON.stringify(broken));
      assert.equal(broken.data.ran, false, JSON.stringify(broken.data));
      assert.deepEqual(broken.data.actions, [], 'the skipped action sent nothing');
      assert.equal(broken.data.conditions_failed, undefined, 'no condition failed, so the run must not blame one');
      assert.deepEqual(sends(fixture), [], 'neither run reached a device');
    } finally {
      teardown(fixture);
    }
  });
});

// W12: a skipped action only logged before, so a manual run that sent nothing left the summary with
// an outcome and no reason. Every skip path now records the action and the reason in the one record
// the console already reads, and the run publishes it.
describe('W12 a skipped action records why, in the summary the console reads', () => {
  it('names the action and the reason when its entity is no longer there', async () => {
    const fixture = setup({
      automations: {
        gone: {
          trigger: { entity: 'lamp', state: 'ON' },
          action: [
            { entity: 'lamp', payload: 'turn_on' },
            { entity: 'desk', payload: 'turn_on' },
          ],
        },
      },
    });
    try {
      await fixture.extension.start();
      // The device leaves zigbee2mqtt after the definition was written: it resolved at load, so the
      // definition was accepted, and it does not resolve at run time.
      fixture.host.byId.delete('0x001');
      const response = request(fixture.host, 'run', { name: 'gone' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.deepEqual(sends(fixture), [{ topic: 'zigbee2mqtt/desk/set', payload: { state: 'ON' } }], 'the sibling action still ran');
      const summary = latestState(fixture.host).automations.find((automation) => automation.name === 'gone');
      assert.match(summary.last_error.message, /action\[0\]/, JSON.stringify(summary));
      assert.match(summary.last_error.message, /lamp/, JSON.stringify(summary));
      assert.match(summary.last_error.message, /skipped/, JSON.stringify(summary));
      assert.equal(summary.last_error.kind, 'error', JSON.stringify(summary));
    } finally {
      teardown(fixture);
    }
  });

  it('names the action and the payload a target will not accept', async () => {
    const fixture = setup({
      automations: {
        odd: { trigger: { time: '18:00:00' }, action: [{ entity: 'lamp', payload: 42 }] },
      },
    });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'run', { name: 'odd' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(response.data.ran, false, JSON.stringify(response));
      assert.deepEqual(response.data.actions, [], 'the refused action sent nothing');
      assert.equal(response.data.skipped.length, 1, 'the run carries the skip beside the actions that ran');
      assert.equal(response.data.skipped[0].index, 0);
      assert.deepEqual(sends(fixture), [], 'a refused payload reached no device');
      const summary = latestState(fixture.host).automations.find((automation) => automation.name === 'odd');
      assert.match(summary.last_error.message, /action\[0\]/, JSON.stringify(summary));
      assert.match(summary.last_error.message, /42/, 'the reason names the payload it refused');
      assert.match(summary.last_error.message, /turn_on/, 'the reason names what the target accepts');
      assert.equal(summary.last_error.kind, 'error', JSON.stringify(summary));
    } finally {
      teardown(fixture);
    }
  });

  it('names the action and the reason when its scene is no longer there', async () => {
    const fixture = setup({
      automations: {
        bedtime: { trigger: { time: '18:00:00' }, action: [{ scene: 'Solo' }] },
      },
      scenes: { Solo: [{ entity: 'lamp', payload: 'turn_on' }] },
    });
    try {
      await fixture.extension.start();
      assert.equal(request(fixture.host, 'scene_remove', { name: 'Solo' }).status, 'ok');
      const response = request(fixture.host, 'run', { name: 'bedtime' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      const summary = latestState(fixture.host).automations.find((automation) => automation.name === 'bedtime');
      assert.match(summary.last_error.message, /action\[0\]/, JSON.stringify(summary));
      assert.match(summary.last_error.message, /Solo/, JSON.stringify(summary));
      assert.match(summary.last_error.message, /skipped/, JSON.stringify(summary));
      assert.equal(summary.last_error.kind, 'error', JSON.stringify(summary));
    } finally {
      teardown(fixture);
    }
  });

  it('publishes the run so a reader sees the outcome without reloading', async () => {
    const fixture = setup({
      automations: {
        pair: { trigger: { time: '18:00:00' }, action: [{ entity: 'lamp', payload: 'turn_on' }] },
      },
    });
    try {
      await fixture.extension.start();
      const before = fixture.host.published.filter((entry) => entry.topic === 'automations/state').length;
      assert.equal(request(fixture.host, 'run', { name: 'pair' }).status, 'ok');
      const published = fixture.host.published.filter((entry) => entry.topic === 'automations/state');
      assert.ok(published.length > before, 'the run republished the summary the page reads');
      const summary = latestState(fixture.host).automations.find((automation) => automation.name === 'pair');
      assert.equal(summary.last_run.outcome, 'ran', 'the published summary carries this run');
    } finally {
      teardown(fixture);
    }
  });

  it('still reports a run that executes exactly as it does today', async () => {
    const fixture = setup({
      automations: {
        pair: { trigger: { time: '18:00:00' }, action: [{ entity: 'lamp', payload: 'turn_on' }] },
      },
    });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'run', { name: 'pair' });
      assert.deepEqual(response.data, { ran: true, actions: [{ entity: 'lamp', payload: { state: 'ON' } }] }, JSON.stringify(response));
      assert.deepEqual(sends(fixture), [{ topic: 'zigbee2mqtt/lamp/set', payload: { state: 'ON' } }]);
      const summary = latestState(fixture.host).automations.find((automation) => automation.name === 'pair');
      assert.equal(summary.last_run.outcome, 'ran', JSON.stringify(summary));
      assert.equal(summary.last_error, undefined, 'a run that sent its actions records no error');
    } finally {
      teardown(fixture);
    }
  });

  // A skip inside a scene is the outer automation's outcome, not the scene's: the scene is not a
  // published definition, so a record kept under its name never reaches the console.
  it('records a skip inside a scene on the automation that ran it', async () => {
    const fixture = setup({
      automations: { evening: { trigger: { time: '18:00:00' }, action: [{ scene: 'Evening' }] } },
      scenes: { Evening: [{ entity: 'desk', payload: 'turn_on' }] },
    });
    try {
      await fixture.extension.start();
      fixture.host.byId.delete('0x002');
      const response = request(fixture.host, 'run', { name: 'evening' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      const summary = latestState(fixture.host).automations.find((automation) => automation.name === 'evening');
      assert.match(summary.last_error.message, /action\[0\]/, JSON.stringify(summary));
      assert.match(summary.last_error.message, /desk/, JSON.stringify(summary));
      assert.equal(summary.last_error.kind, 'error', JSON.stringify(summary));
    } finally {
      teardown(fixture);
    }
  });

  // The reason must not read as older than the run that made it: the console calls a record older
  // than last_run history. The clock advances on every read here, so a second read inside the run
  // would put last_run after the record, which is the failure this pins.
  it('stamps the run and the reason it records with the same instant', async () => {
    const fixture = setup({ automations: { gone: { trigger: { time: '18:00:00' }, action: [{ entity: 'desk', payload: 'turn_on' }] } } });
    try {
      await fixture.extension.start();
      fixture.host.byId.delete('0x002');
      const RealDate = global.Date;
      global.Date = class AdvancingDate extends RealDate {
        /**
         * @param {...unknown} args same arguments as Date
         */
        constructor(...args) {
          if (args.length === 0) {
            fixture.clock.now += 1;
            super(fixture.clock.now);
          } else super(...args);
        }

        /** @returns {number} the fake current time */
        static now() {
          return fixture.clock.now;
        }
      };
      try {
        assert.equal(request(fixture.host, 'run', { name: 'gone' }).status, 'ok');
      } finally {
        global.Date = RealDate;
      }
      const summary = latestState(fixture.host).automations.find((automation) => automation.name === 'gone');
      assert.equal(summary.last_error.at, summary.last_run.at, JSON.stringify(summary));
    } finally {
      teardown(fixture);
    }
  });

  // A scene is not a published automation, so its record has nowhere to ride unless the scene entry
  // itself carries it. A person who pressed Run on the scene reads the reason there.
  it('publishes the reason a scene run skipped its every entry with the scene', async () => {
    const fixture = setup({ scenes: { Evening: [{ entity: 'desk', payload: 'turn_on' }] } });
    try {
      await fixture.extension.start();
      fixture.host.byId.delete('0x002');
      const response = request(fixture.host, 'scene_run', { name: 'Evening' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(response.data.ran, false, JSON.stringify(response));
      assert.deepEqual(response.data.actions, [], 'no entry reached a device');
      assert.equal(response.data.skipped.length, 1, 'the scene run carries its skip');
      const scene = latestState(fixture.host).scenes.find((entry) => entry.name === 'Evening');
      assert.match(scene.last_error.message, /action\[0\]/, JSON.stringify(scene));
      assert.match(scene.last_error.message, /desk/, JSON.stringify(scene));
      assert.equal(scene.last_error.kind, 'error', JSON.stringify(scene));
      assert.equal(scene.last_run.outcome, 'nothing_to_do', JSON.stringify(scene));
    } finally {
      teardown(fixture);
    }
  });

  // The positive control: a scene run that sent its entries publishes its outcome and no record.
  it('publishes a scene run that executed with no record', async () => {
    const fixture = setup({ scenes: { Evening: [{ entity: 'lamp', payload: 'turn_on' }] } });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'scene_run', { name: 'Evening' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(response.data.ran, true, JSON.stringify(response.data));
      const scene = latestState(fixture.host).scenes.find((entry) => entry.name === 'Evening');
      assert.equal(scene.last_run.outcome, 'ran', JSON.stringify(scene));
      assert.equal(scene.last_error, undefined, 'a scene run that sent its entries records no error');
    } finally {
      teardown(fixture);
    }
  });
});

// W13: a run that skipped several actions published only the last one, because one `last_error`
// record is overwritten per skip. The run now carries every skip beside the actions that ran, and
// the single record stays for a genuine error, exactly as it was.
describe('W13 a run carries every action it skipped', () => {
  it('names every skipped action, not only the last', async () => {
    const fixture = setup({
      automations: {
        pair: {
          trigger: { entity: 'lamp', state: 'ON' },
          action: [
            { entity: 'lamp', payload: 'turn_on' },
            { entity: 'desk', payload: 'turn_on' },
            { entity: 'sensor', payload: 'turn_on' },
          ],
        },
      },
    });
    try {
      await fixture.extension.start();
      // Two devices leave zigbee2mqtt after the definition was written.
      fixture.host.byId.delete('0x002');
      fixture.host.byId.delete('0x003');
      const response = request(fixture.host, 'run', { name: 'pair' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.deepEqual(response.data.actions, [{ entity: 'lamp', payload: { state: 'ON' } }], 'the remaining action still ran');
      assert.deepEqual(
        response.data.skipped.map((entry) => entry.index),
        [1, 2],
        'every skip rides with the run, in definition order',
      );
      assert.match(response.data.skipped[0].message, /desk/);
      assert.match(response.data.skipped[1].message, /sensor/);
      const summary = latestState(fixture.host).automations.find((automation) => automation.name === 'pair');
      assert.match(summary.last_error.message, /sensor/, 'the one record keeps the last skip, as it always did');
      const event = fixture.host.published
        .filter((entry) => entry.topic === 'automations/event')
        .map((entry) => JSON.parse(entry.payload))
        .filter((record) => record.type === 'ran')
        .pop();
      assert.equal(event.skipped.length, 2, 'the run event carries every skip too');
    } finally {
      teardown(fixture);
    }
  });

  // A skip inside a scene belongs to the run that asked for the scene, so the entries it could not
  // send are listed with the actions of the definition that named it.
  it('carries a skipped scene entry up to the run that named the scene', async () => {
    const fixture = setup({
      automations: { evening: { trigger: { time: '18:00:00' }, action: [{ scene: 'Evening' }] } },
      scenes: { Evening: [{ entity: 'desk', payload: 'turn_on' }] },
    });
    try {
      await fixture.extension.start();
      fixture.host.byId.delete('0x002');
      const response = request(fixture.host, 'run', { name: 'evening' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(response.data.skipped.length, 1, JSON.stringify(response.data));
      assert.match(response.data.skipped[0].message, /desk/);
    } finally {
      teardown(fixture);
    }
  });

  // A scene entry reaches the run without a payload: scenes.yaml is only logged at load, never
  // refused, so the reason used to carry `#undefined#` and a blank key was sent as the word `null`.
  it('names a scene entry with no payload instead of printing undefined', async () => {
    const fixture = setup({
      scenes: { Missing: [{ entity: 'lamp' }], Blank: [{ entity: 'lamp', payload: null }] },
    });
    try {
      await fixture.extension.start();
      for (const name of ['Missing', 'Blank']) {
        const response = request(fixture.host, 'scene_run', { name });
        assert.equal(response.status, 'ok', JSON.stringify(response));
        assert.equal(response.data.ran, false, JSON.stringify(response.data));
        assert.equal(response.data.skipped.length, 1, JSON.stringify(response.data));
        assert.doesNotMatch(response.data.skipped[0].message, /undefined|null/, 'no user-facing sentence prints undefined or null');
        assert.match(response.data.skipped[0].message, /has no payload, so this action was skipped/);
      }
      assert.deepEqual(sends(fixture), [], 'a payload that is not there reached no device');
    } finally {
      teardown(fixture);
    }
  });
});

// W13: scenes.yaml is only logged at load, so a blank entry, a blank entity and a blank scene all
// reach the run. Each is named and skipped; none throws out of the run or drops the entries after it.
describe('W13 a blank scene entry is named, not thrown', () => {
  it('skips a blank entry and a blank entity and still runs the rest', async () => {
    const fixture = setup({ scenes: { Odd: [null, { entity: null }, { entity: 'lamp', payload: 'turn_on' }] } });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'scene_run', { name: 'Odd' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.deepEqual(
        response.data.skipped.map((entry) => entry.index),
        [0, 1],
        JSON.stringify(response.data),
      );
      assert.match(response.data.skipped[0].message, /is not an object/);
      assert.match(response.data.skipped[1].message, /neither an entity nor a scene/);
      assert.deepEqual(sends(fixture), [{ topic: 'zigbee2mqtt/lamp/set', payload: { state: 'ON' } }], 'the entry after them still ran');
    } finally {
      teardown(fixture);
    }
  });

  it('skips a blank scene name as an entry that names nothing', async () => {
    const fixture = setup({ scenes: { Odd: [{ scene: null }] } });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'scene_run', { name: 'Odd' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(response.data.skipped.length, 1, JSON.stringify(response.data));
      assert.match(response.data.skipped[0].message, /neither an entity nor a scene/);
      assert.doesNotMatch(response.data.skipped[0].message, /null/);
    } finally {
      teardown(fixture);
    }
  });

  it('carries a blank scene entry up to the automation run instead of dropping it', async () => {
    const fixture = setup({
      automations: { evening: { trigger: { time: '18:00:00' }, action: [{ scene: 'Odd' }, { entity: 'lamp', payload: 'turn_on' }] } },
      scenes: { Odd: [null] },
    });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'run', { name: 'evening' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.deepEqual(response.data.actions.at(-1), { entity: 'lamp', payload: { state: 'ON' } }, 'the action after the scene still ran');
      assert.equal(response.data.skipped.length, 1, JSON.stringify(response.data));
      const event = fixture.host.published
        .filter((entry) => entry.topic === 'automations/event')
        .map((entry) => JSON.parse(entry.payload))
        .filter((record) => record.type === 'ran')
        .pop();
      assert.equal(event.skipped.length, 1, 'the run event carries the blank entry');
    } finally {
      teardown(fixture);
    }
  });
});

// W13: a scenes.yaml written as `{ "Name": { "entries": [...] } }` instead of the documented
// `{ "Name": [...] }` loaded without a word and then ran as `Action 1 "undefined" not found`.
describe('W13 a wrongly shaped scene says what is wrong', () => {
  it('names the wrong shape at load and describes the entry as what it is', async () => {
    const fixture = setup({ scenes: { 'Everything off': { entries: [{ entity: 'lamp', payload: 'turn_on' }] } } });
    try {
      await fixture.extension.start();
      const errors = fixture.host.logLines.filter((line) => line.level === 'error').map((line) => line.message);
      assert.ok(
        errors.some((message) => /entries list/.test(message) && /list of entries/.test(message)),
        `the loader says what is wrong with the scene: ${JSON.stringify(errors)}`,
      );
      const response = request(fixture.host, 'scene_run', { name: 'Everything off' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(response.data.ran, false);
      assert.equal(response.data.skipped.length, 1);
      assert.doesNotMatch(response.data.skipped[0].message, /undefined/, 'no user-facing sentence prints undefined');
      assert.match(response.data.skipped[0].message, /neither an entity nor a scene/);
    } finally {
      teardown(fixture);
    }
  });

  // The positive control: a scene in the documented shape loads with no validation message.
  it('loads a well-formed scene without a validation message', async () => {
    const fixture = setup({ scenes: { Evening: [{ entity: 'lamp', payload: 'turn_on' }] } });
    try {
      await fixture.extension.start();
      const errors = fixture.host.logLines.filter((line) => line.level === 'error');
      assert.deepEqual(errors, [], 'a well-formed scene loads silently');
    } finally {
      teardown(fixture);
    }
  });
});

// W13: an automation the extension refused at load published as merely inactive, and the reason
// lived only in the reload answer. The summary now carries it, in the reload answer's own shape.
describe('W13 an automation rejected at load publishes why', () => {
  it('publishes the reason the extension refused it', async () => {
    const fixture = setup({ automations: { broken: { trigger: { entity: 'lamp' }, action: LAMP_ON } } });
    try {
      await fixture.extension.start();
      const summary = latestState(fixture.host).automations.find((automation) => automation.name === 'broken');
      assert.equal(summary.active, false);
      assert.equal(summary.load_error.path, 'trigger[0]');
      assert.match(summary.load_error.message, /none of action, attribute or state/);
    } finally {
      teardown(fixture);
    }
  });

  // The positive control: an automation the owner switched off is inactive for its own reason and
  // carries no rejection.
  it('publishes no reason for an automation the owner disabled', async () => {
    const fixture = setup({ automations: { off: { active: false, trigger: { time: '18:00:00' }, action: LAMP_ON } } });
    try {
      await fixture.extension.start();
      const summary = latestState(fixture.host).automations.find((automation) => automation.name === 'off');
      assert.equal(summary.active, false);
      assert.equal(summary.load_error, undefined, 'a deliberately disabled automation was not rejected');
    } finally {
      teardown(fixture);
    }
  });
});

describe('FIX-16 time triggers at 00:00:00 and 00:00:01 fire', () => {
  it('fires both after the midnight reload tick', async () => {
    const fixture = setup({
      start: '2026-06-15T23:59:59',
      automations: {
        midnight: { trigger: { time: '00:00:00' }, action: LAMP_ON },
        oneSecond: { trigger: { time: '00:00:01' }, action: [{ entity: 'desk', payload: 'turn_on' }] },
      },
    });
    try {
      await fixture.extension.start();
      // The reload tick lands at 00:00:01; advance just past it.
      fixture.clock.tick(2500);
      assert.deepEqual(
        sends(fixture)
          .map((send) => send.topic)
          .sort(),
        ['zigbee2mqtt/desk/set', 'zigbee2mqtt/lamp/set'],
        'each of the two earliest times fires once',
      );
    } finally {
      teardown(fixture);
    }
  });
});

describe('FIX-17 a scene rejects a turn_off_after that is not a number', () => {
  it('refuses a non-numeric turn_off_after on save', async () => {
    const fixture = setup();
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'scene_save', { name: 'bad', entries: [{ entity: 'lamp', payload: 'turn_on', turn_off_after: 'abc' }] });
      assert.equal(response.status, 'error', JSON.stringify(response));
      assert.match(response.error, /turn_off_after/);
      assert.equal(fixture.extension.scenes.bad, undefined, 'nothing was stored');
    } finally {
      teardown(fixture);
    }
  });

  it('accepts a numeric turn_off_after and waits for it', async () => {
    const fixture = setup({ scenes: { evening: [{ entity: 'lamp', payload: 'turn_on', turn_off_after: 30 }] } });
    try {
      await fixture.extension.start();
      assert.equal(request(fixture.host, 'scene_run', { name: 'evening' }).status, 'ok');
      fixture.clock.tick(1000);
      assert.equal(fixture.host.mqttMessages.length, 0, 'nothing is turned off one second in');
      fixture.clock.tick(29 * 1000);
      assert.deepEqual(
        fixture.host.mqttMessages.map((message) => JSON.parse(message.message)),
        [{ state: 'OFF' }],
      );
    } finally {
      teardown(fixture);
    }
  });

  it('runs a scenes.yaml scene with a non-numeric turn_off_after without scheduling a turn-off', async () => {
    const fixture = setup({
      scenes: {
        bad: [
          { entity: 'lamp', payload: 'turn_on', turn_off_after: 'abc' },
          { entity: 'desk', payload: 'turn_on' },
        ],
      },
    });
    try {
      await fixture.extension.start();
      assert.equal(request(fixture.host, 'scene_run', { name: 'bad' }).status, 'ok');
      // NaN seconds runs a Node timer after ~1 ms, so this is the window the old code turned off in.
      fixture.clock.tick(1);
      assert.deepEqual(sends(fixture), [
        { topic: 'zigbee2mqtt/lamp/set', payload: { state: 'ON' } },
        { topic: 'zigbee2mqtt/desk/set', payload: { state: 'ON' } },
      ]);
      fixture.clock.tick(30 * 1000);
      assert.deepEqual(fixture.host.mqttMessages, [], 'no turn-off is ever sent');
      assert.equal(fixture.extension.turnOffAfterTimeouts.badlamp, undefined, 'no timer is armed');
      const errors = fixture.host.logLines.filter((line) => line.level === 'error').map((line) => line.message);
      assert.ok(
        errors.some((message) => message.includes('turn_off_after')),
        JSON.stringify(errors),
      );
    } finally {
      teardown(fixture);
    }
  });
});

describe('FIX-18 a pending turn_off_after is cancelled by disable and remove', () => {
  const WITH_TURN_OFF = [{ entity: 'lamp', payload: 'turn_on', turn_off_after: 30 }];

  it('sends no turn-off after the automation is disabled', async () => {
    const fixture = setup({ automations: { evening: { trigger: { entity: 'lamp', state: 'ON' }, action: WITH_TURN_OFF } } });
    try {
      await fixture.extension.start();
      fixture.host.emitStateChange('0x001', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      assert.equal(fixture.extension.turnOffAfterTimeouts.eveninglamp !== undefined, true, 'the turn-off is pending');
      assert.equal(request(fixture.host, 'disable', { name: 'evening' }).status, 'ok');
      fixture.clock.tick(31 * 1000);
      assert.equal(fixture.host.mqttMessages.length, 0, 'the disabled automation sends nothing');
    } finally {
      teardown(fixture);
    }
  });

  it('sends no turn-off after the automation is removed', async () => {
    const fixture = setup({ automations: { evening: { trigger: { entity: 'lamp', state: 'ON' }, action: WITH_TURN_OFF } } });
    try {
      await fixture.extension.start();
      fixture.host.emitStateChange('0x001', { state: 'ON' }, { state: 'OFF' }, { state: 'ON' });
      assert.equal(request(fixture.host, 'remove', { name: 'evening' }).status, 'ok');
      fixture.clock.tick(31 * 1000);
      assert.equal(fixture.host.mqttMessages.length, 0, 'the removed automation sends nothing');
    } finally {
      teardown(fixture);
    }
  });
});

describe('FIX-19 execute works on a time automation', () => {
  it('runs the actions of a time automation when execute is published', async () => {
    const fixture = setup({ automations: { evening: { trigger: { time: '18:00:00' }, action: LAMP_ON } } });
    try {
      await fixture.extension.start();
      fixture.host.emitMQTTMessage('zigbee2mqtt-automations/evening', 'execute');
      assert.deepEqual(sends(fixture), [{ topic: 'zigbee2mqtt/lamp/set', payload: { state: 'ON' } }]);
    } finally {
      teardown(fixture);
    }
  });
});

describe('FIX-20 a suncalc trigger at latitude or longitude 0 is valid', () => {
  it('validates, registers and survives the nightly reload', async () => {
    const fixture = setup();
    try {
      await fixture.extension.start();
      const definition = { trigger: { time: 'sunset', latitude: 0, longitude: 0 }, action: LAMP_ON };
      const validation = request(fixture.host, 'validate', { definition });
      assert.equal(validation.data.valid, true, JSON.stringify(validation.data.errors));
      assert.equal(request(fixture.host, 'save', { name: 'equator', definition }).status, 'ok');
      assert.ok(latestState(fixture.host).automations[0].next_fire, 'the summary reports a next fire');
      fixture.extension.reloadTimeAutomations();
      const registered = Object.values(fixture.extension.timeAutomations)
        .flat()
        .map((automation) => automation.name);
      assert.deepEqual(registered, ['equator'], 'the nightly reload keeps it');
    } finally {
      teardown(fixture);
    }
  });
});

describe('FIX-21 a between condition with equal endpoints is rejected', () => {
  it('refuses a time span that starts and ends at the same moment', async () => {
    const fixture = setup();
    try {
      await fixture.extension.start();
      const definition = {
        trigger: { entity: 'lamp', state: 'ON' },
        condition: [{ between: '08:00:00-08:00:00' }],
        action: LAMP_ON,
      };
      const response = request(fixture.host, 'validate', { definition });
      assert.equal(response.data.valid, false);
      assert.ok(
        response.data.errors.some((issue) => issue.message.includes('is not a time span')),
        JSON.stringify(response.data.errors),
      );
      const realSpan = { ...definition, condition: [{ between: '08:00:00-20:00:00' }] };
      assert.equal(request(fixture.host, 'validate', { definition: realSpan }).data.valid, true);
    } finally {
      teardown(fixture);
    }
  });
});

describe('FIX-22 a failing subscribe does not end the process', () => {
  it('resolves start and logs when subscribe rejects', async () => {
    const clock = new FakeClock('2026-06-15T10:00:00');
    clock.install();
    const dir = createConfigDir();
    writeConfig('automations.yaml', {});
    writeConfig('scenes.yaml', {});
    const host = createHost({ entities: ENTITIES, subscribeRejects: true });
    try {
      const extension = createExtension(host);
      await extension.start();
      const errors = host.logLines.filter((line) => line.level === 'error').map((line) => line.message);
      assert.ok(
        errors.some((message) => message.includes('cannot subscribe')),
        JSON.stringify(errors),
      );
    } finally {
      clock.restore();
      removeConfigDir(dir);
    }
  });
});

describe('the summary names the definition its next fire was computed from', () => {
  it('publishes the hash the read op returns, and a new one when the definition changes', async () => {
    // A page that read the definition earlier compares its hash with this one, so it never pairs one
    // version's trigger line with another version's next fire.
    const fixture = setup({ automations: { morning: { trigger: { time: '07:00:00' }, action: LAMP_ON } } });
    try {
      await fixture.extension.start();
      const read = request(fixture.host, 'read', { name: 'morning' });
      assert.equal(read.status, 'ok', JSON.stringify(read));
      const first = latestState(fixture.host).automations.find((automation) => automation.name === 'morning');
      assert.equal(first.definition_hash, read.data.hash, 'the summary names the version it describes');

      const saved = request(fixture.host, 'save', {
        name: 'morning',
        definition: { trigger: { time: '08:00:00' }, action: LAMP_ON },
        expected_hash: read.data.hash,
      });
      assert.equal(saved.status, 'ok', JSON.stringify(saved));
      const second = latestState(fixture.host).automations.find((automation) => automation.name === 'morning');
      assert.notEqual(second.definition_hash, first.definition_hash, 'a changed definition is a different version');
      assert.equal(second.definition_hash, request(fixture.host, 'read', { name: 'morning' }).data.hash);
    } finally {
      teardown(fixture);
    }
  });

  it('publishes the same hash while the definition is unchanged', async () => {
    const fixture = setup({ automations: { morning: { trigger: { time: '07:00:00' }, action: LAMP_ON } } });
    try {
      await fixture.extension.start();
      const before = latestState(fixture.host).automations[0].definition_hash;
      // A state frame moves for reasons that are not a definition change: a run, an event, a reload.
      request(fixture.host, 'run', { name: 'morning', honour_conditions: false });
      const after = latestState(fixture.host).automations[0].definition_hash;
      assert.equal(after, before, 'an unchanged definition keeps its version');
    } finally {
      teardown(fixture);
    }
  });
});
