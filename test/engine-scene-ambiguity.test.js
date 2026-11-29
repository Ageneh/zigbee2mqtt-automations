/**
 * @description A scene entry naming a friendly name two devices share switches whichever duplicate
 * z2m resolves first, the silent wrong device an automation is already refused for. This proves the
 * same refusal at load and at save for scenes, the published reason the console reads, the IEEE
 * escape, and that the cycle guard still keeps a refused scene in scenes.yaml. Fake clock, no broker.
 * @file engine-scene-ambiguity.test.js
 */

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, latestState, readConfig, removeConfigDir, request, writeConfig } = require('./helpers/harness');

// Two devices share `lamp_hall` on purpose: z2m keeps names unique, but a hand-edited database or a
// fixture can hold two, and that is the case the engine used to resolve to the first one silently.
const ENTITIES = [
  { ID: '0x001', name: 'lamp_hall' },
  { ID: '0x003', name: 'lamp_hall' },
  { ID: '0x004', name: 'kitchen' },
];
const AMBIGUOUS = [{ entity: 'lamp_hall', payload: 'turn_on' }];
const KITCHEN_ON = [{ entity: 'kitchen', payload: 'turn_on' }];

/**
 * Set up one isolated extension with the given scenes.
 *
 * @param {Record<string, unknown>} scenes scenes.yaml content
 * @returns {object} the fixture
 */
function setup(scenes) {
  const clock = new FakeClock('2026-06-15T10:00:00');
  clock.install();
  const dir = createConfigDir();
  writeConfig('automations.yaml', {});
  writeConfig('scenes.yaml', scenes);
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
 * The summary the retained state publishes for one scene.
 *
 * @param {object} fixture fixture returned by setup
 * @param {string} name the scene's name
 * @returns {Record<string, any>|undefined} its summary
 */
function sceneSummaryOf(fixture, name) {
  return latestState(fixture.host).scenes.find((scene) => scene.name === name);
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

describe('W5-2 a scene naming a duplicated friendly name is refused', () => {
  it('refuses it at load, publishes the reason, and it does not run', async () => {
    const fixture = setup({ mood: AMBIGUOUS, ordinary: KITCHEN_ON });
    try {
      await fixture.extension.start();
      assert.equal(fixture.extension.scenes.mood, undefined, 'the ambiguous scene is not loaded');
      assert.ok(fixture.extension.scenes.ordinary, 'the unambiguous scene still loads');
      const summary = sceneSummaryOf(fixture, 'mood');
      assert.ok(summary, 'the refused scene is published so the console can show it');
      assert.ok(summary.load_error, 'the refusal is published with it');
      assert.equal(summary.load_error.path, 'entry[0]', 'the refusal names the entry');
      const message = summary.load_error.message;
      assert.match(message, /ambiguous/, `the refusal says so: ${message}`);
      assert.match(message, /lamp_hall/, 'it names the duplicated name');
      assert.match(message, /0x001/, 'it names the first candidate');
      assert.match(message, /0x003/, 'it names the second candidate');
      assert.match(message, /rename one or use its IEEE address/, 'it names both ways out');

      const run = request(fixture.host, 'scene_run', { name: 'mood' });
      assert.equal(run.status, 'error', JSON.stringify(run));
      assert.match(run.error, /refused at load/);
      assert.deepEqual(sends(fixture), [], 'nothing was sent');
    } finally {
      teardown(fixture);
    }
  });

  it('refuses a save that names the duplicated name and writes nothing', async () => {
    const fixture = setup({ ordinary: KITCHEN_ON });
    try {
      await fixture.extension.start();
      const answer = request(fixture.host, 'scene_save', { name: 'mood', entries: AMBIGUOUS });
      assert.equal(answer.status, 'error', JSON.stringify(answer));
      assert.match(answer.error, /ambiguous/);
      assert.match(answer.error, /0x001/);
      assert.match(answer.error, /0x003/);
      assert.equal(readConfig('scenes.yaml').mood, undefined, 'the refused scene was not written');
    } finally {
      teardown(fixture);
    }
  });

  it('loads and runs a scene that names the IEEE address instead', async () => {
    const fixture = setup({ mood: [{ entity: '0x003', payload: 'turn_on' }] });
    try {
      await fixture.extension.start();
      assert.ok(fixture.extension.scenes.mood, 'the address names one device, so the scene loads');
      assert.equal(sceneSummaryOf(fixture, 'mood')?.load_error, undefined, 'nothing is refused');
      const answer = request(fixture.host, 'scene_run', { name: 'mood' });
      assert.equal(answer.status, 'ok', JSON.stringify(answer));
      assert.deepEqual(answer.data.actions, [{ entity: '0x003', payload: { state: 'ON' } }], 'the named address is what ran');
      assert.equal(answer.data.skipped, undefined, 'no entry was skipped');
      assert.deepEqual(sends(fixture), [{ topic: 'zigbee2mqtt/lamp_hall/set', payload: { state: 'ON' } }]);
    } finally {
      teardown(fixture);
    }
  });

  it('keeps an ambiguous scene in the file when an unrelated scene is saved, and a fixed save clears it', async () => {
    const fixture = setup({ mood: AMBIGUOUS, ordinary: KITCHEN_ON });
    try {
      await fixture.extension.start();
      assert.equal(request(fixture.host, 'scene_save', { name: 'unrelated', entries: KITCHEN_ON }).status, 'ok');
      assert.deepEqual(readConfig('scenes.yaml').mood, AMBIGUOUS, 'the refused scene is still in scenes.yaml, byte-for-byte');

      const fixed = [{ entity: '0x003', payload: 'turn_on' }];
      assert.equal(request(fixture.host, 'scene_save', { name: 'mood', entries: fixed }).status, 'ok', 'the fixed scene saves');
      assert.deepEqual(readConfig('scenes.yaml').mood, fixed, 'the file holds the fixed entries');
      assert.equal(sceneSummaryOf(fixture, 'mood')?.load_error, undefined, 'the refusal is cleared');
      assert.equal(request(fixture.host, 'scene_run', { name: 'mood' }).status, 'ok', 'the fixed scene runs');
    } finally {
      teardown(fixture);
    }
  });

  it('keeps the cycle guard: a refused cyclic scene survives an unrelated save', async () => {
    const loop = [{ scene: 'loop' }];
    const fixture = setup({ ordinary: KITCHEN_ON, loop, mood: AMBIGUOUS });
    try {
      await fixture.extension.start();
      assert.equal(fixture.extension.scenes.loop, undefined, 'the self-including scene is not loaded');
      assert.equal(request(fixture.host, 'scene_save', { name: 'unrelated', entries: KITCHEN_ON }).status, 'ok');
      const file = readConfig('scenes.yaml');
      assert.deepEqual(file.loop, loop, 'the refused cyclic scene is still in scenes.yaml, byte-for-byte');
      assert.deepEqual(file.mood, AMBIGUOUS, 'the refused ambiguous scene is still in scenes.yaml too');
    } finally {
      teardown(fixture);
    }
  });

  it('refuses an ambiguous scene that arrives through a reload', async () => {
    const fixture = setup({ ordinary: KITCHEN_ON });
    try {
      await fixture.extension.start();
      writeConfig('scenes.yaml', { ordinary: KITCHEN_ON, mood: AMBIGUOUS });
      assert.equal(request(fixture.host, 'reload').status, 'ok');
      assert.equal(fixture.extension.scenes.mood, undefined, 'the reload did not install the ambiguous scene');
      assert.ok(sceneSummaryOf(fixture, 'mood')?.load_error, 'the reload publishes the reason');
    } finally {
      teardown(fixture);
    }
  });
});
