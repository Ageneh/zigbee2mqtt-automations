/**
 * @description A scene that includes itself, or a ring of scenes that include each other, recurses
 * until the stack overflows and loses the run. This proves the refusal against the built engine: a
 * scenes file whose inclusions form a cycle is refused at load and at save, with an error naming the
 * scenes on the cycle, while a scene that nests without a cycle still runs. Fake clock, no broker.
 * @file engine-scene-cycle.test.js
 */

const assert = require('node:assert/strict');
const { describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, latestState, readConfig, removeConfigDir, request, writeConfig } = require('./helpers/harness');

const ENTITIES = [
  { ID: '0x001', name: 'lamp' },
  { ID: '0x002', name: 'desk' },
];
const LAMP_ON = [{ entity: 'lamp', payload: 'turn_on' }];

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
 * The error lines the engine logged.
 *
 * @param {object} fixture fixture returned by setup
 * @returns {string[]} the messages
 */
function errorLines(fixture) {
  return fixture.host.logLines.filter((line) => line.level === 'error').map((line) => line.message);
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

describe('F5 a scene cannot include itself or form a ring', () => {
  it('refuses a scene that includes itself at load and names it', async () => {
    const fixture = setup({ loop: [{ scene: 'loop' }] });
    try {
      await fixture.extension.start();
      assert.equal(fixture.extension.scenes.loop, undefined, 'the self-including scene is not loaded');
      assert.deepEqual(latestState(fixture.host).scenes, [], 'the retained state lists no scene');
      assert.ok(
        errorLines(fixture).some((line) => /scene inclusion cycle/.test(line) && /#loop# -> #loop#/.test(line)),
        `no cycle error named the scene: ${JSON.stringify(errorLines(fixture))}`,
      );
    } finally {
      teardown(fixture);
    }
  });

  it('refuses a two-scene ring at load and names both scenes', async () => {
    const fixture = setup({ a: [{ scene: 'b' }], b: [{ scene: 'a' }] });
    try {
      await fixture.extension.start();
      assert.equal(fixture.extension.scenes.a, undefined, 'the first scene of the ring is not loaded');
      assert.equal(fixture.extension.scenes.b, undefined, 'the second scene of the ring is not loaded');
      const cycle = errorLines(fixture).find((line) => /scene inclusion cycle/.test(line));
      assert.ok(cycle, `no cycle error was logged: ${JSON.stringify(errorLines(fixture))}`);
      assert.match(cycle, /#a#/, 'the error names the first scene');
      assert.match(cycle, /#b#/, 'the error names the second scene');
    } finally {
      teardown(fixture);
    }
  });

  it('still runs a scene that includes another scene without a cycle', async () => {
    const fixture = setup({ inner: LAMP_ON, outer: [{ scene: 'inner' }] });
    try {
      await fixture.extension.start();
      assert.ok(fixture.extension.scenes.outer, 'the nesting scene is loaded');
      assert.ok(fixture.extension.scenes.inner, 'the nested scene is loaded');
      assert.equal(request(fixture.host, 'scene_run', { name: 'outer' }).status, 'ok');
      assert.deepEqual(sends(fixture), [{ topic: 'zigbee2mqtt/lamp/set', payload: { state: 'ON' } }]);
    } finally {
      teardown(fixture);
    }
  });

  it('refuses a save that would close a ring, and keeps the file as it was', async () => {
    const fixture = setup({ a: LAMP_ON });
    try {
      await fixture.extension.start();
      assert.equal(request(fixture.host, 'scene_save', { name: 'b', entries: [{ scene: 'a' }] }).status, 'ok');
      const response = request(fixture.host, 'scene_save', { name: 'a', entries: [{ scene: 'b' }] });
      assert.equal(response.status, 'error', JSON.stringify(response));
      assert.match(response.error, /scene inclusion cycle/);
      assert.match(response.error, /#a#/);
      assert.match(response.error, /#b#/);
      assert.deepEqual(fixture.extension.scenes.a, LAMP_ON, 'the refused save did not replace the scene');
    } finally {
      teardown(fixture);
    }
  });

  it('refuses a cycle that arrives through a reload', async () => {
    const fixture = setup({ a: LAMP_ON });
    try {
      await fixture.extension.start();
      writeConfig('scenes.yaml', { a: [{ scene: 'b' }], b: [{ scene: 'a' }] });
      assert.equal(request(fixture.host, 'reload').status, 'ok');
      assert.equal(fixture.extension.scenes.a, undefined, 'the reload did not install the ring');
      assert.equal(fixture.extension.scenes.b, undefined, 'the reload did not install the ring');
    } finally {
      teardown(fixture);
    }
  });

  it('keeps a scene refused at load in the file when an unrelated scene is saved', async () => {
    const loop = [{ scene: 'loop' }];
    const fixture = setup({ ordinary: LAMP_ON, loop });
    try {
      await fixture.extension.start();
      assert.equal(fixture.extension.scenes.loop, undefined, 'the self-including scene is not loaded');
      assert.equal(request(fixture.host, 'scene_save', { name: 'unrelated', entries: LAMP_ON }).status, 'ok');
      const file = readConfig('scenes.yaml');
      assert.deepEqual(file.loop, loop, 'the refused scene is still in scenes.yaml, byte-for-byte');
      assert.deepEqual(file.ordinary, LAMP_ON, 'the ordinary scene is still there');
      assert.deepEqual(file.unrelated, LAMP_ON, 'the saved scene was written');
    } finally {
      teardown(fixture);
    }
  });

  // F8: the file is truth only at load, so a hand fix made without a reload used to be replaced by
  // the copy in memory on the next unrelated write, refused scenes and all.
  it('refuses a write when scenes.yaml was hand-edited since the load, and keeps the edit', async () => {
    const loop = [{ scene: 'loop' }];
    const fixed = [{ entity: 'lamp', payload: 'turn_on' }];
    const fixture = setup({ ordinary: LAMP_ON, loop });
    try {
      await fixture.extension.start();
      writeConfig('scenes.yaml', { ordinary: LAMP_ON, loop: fixed });
      const response = request(fixture.host, 'scene_save', { name: 'unrelated', entries: LAMP_ON });
      assert.equal(response.status, 'error', JSON.stringify(response));
      assert.match(response.error, /scenes\.yaml changed since it was read/);
      assert.deepEqual(readConfig('scenes.yaml').loop, fixed, 'the hand fix is still in the file');

      // Reload accepts the file's version, and the same write then goes through.
      assert.equal(request(fixture.host, 'reload').status, 'ok');
      assert.equal(request(fixture.host, 'scene_save', { name: 'unrelated', entries: LAMP_ON }).status, 'ok');
      const file = readConfig('scenes.yaml');
      assert.deepEqual(file.loop, fixed, 'the fixed scene survives the save');
      assert.deepEqual(file.unrelated, LAMP_ON, 'the saved scene was written');

      // A remove writes the file back too, so it carries the same guard.
      writeConfig('scenes.yaml', { ...file, ordinary: [{ entity: 'desk', payload: 'turn_on' }] });
      const removal = request(fixture.host, 'scene_remove', { name: 'unrelated' });
      assert.equal(removal.status, 'error', JSON.stringify(removal));
      assert.match(removal.error, /scenes\.yaml changed since it was read/);
    } finally {
      teardown(fixture);
    }
  });

  it('keeps a scene refused at load in the file when an unrelated scene is removed', async () => {
    const loop = [{ scene: 'loop' }];
    const fixture = setup({ ordinary: LAMP_ON, loop });
    try {
      await fixture.extension.start();
      assert.equal(request(fixture.host, 'scene_remove', { name: 'ordinary' }).status, 'ok');
      const file = readConfig('scenes.yaml');
      assert.deepEqual(file.loop, loop, 'the refused scene survives a remove of an unrelated scene');
      assert.equal(file.ordinary, undefined, 'the removed scene is gone');
    } finally {
      teardown(fixture);
    }
  });
});
