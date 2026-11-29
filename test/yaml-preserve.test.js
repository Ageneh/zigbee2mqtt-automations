/**
 * @description H4: a write from the console keeps what the person wrote in the file. A save used
 * to dump the whole parsed object with js-yaml, so every comment, blank line, quoting choice and
 * YAML anchor was gone after one enable. These cases drive the request path the console uses and
 * assert on the file's text, not on a parsed copy.
 * @file yaml-preserve.test.js
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { describe, it } = require('node:test');

const { parse } = require('yaml');

const { FakeClock, createConfigDir, createExtension, createHost, removeConfigDir, request, writeRawConfig } = require('./helpers/harness');

const ENTITIES = [
  { ID: '0x001', name: 'Hallway light' },
  { ID: '0x002', name: 'Hallway motion' },
  { ID: '0x003', name: 'Garden pump' },
];

const AUTOMATIONS_TEXT = `# House automations. Hand-edited since 2024.
# Keep the comments: they are the only place I wrote down WHY.
#
# 2026-11-20: hallway rule disabled while the painter is here.

Hallway light on motion:
  # Fires from the PIR in the hallway; 60 s is the PIR's own retrigger window.
  trigger:
    entity: Hallway motion
    attribute: occupancy
    equal: true
  action:
    entity: Hallway light
    payload: turn_on # turn_on, not on, or z2m ignores it
    turn_off_after: 120

Garden pump every morning:
  # Skipped on rainy days: moisture above 40 means the soil is already wet.
  trigger:
    time: '06:30:00'
  action:
    entity: Garden pump
    payload: turn_on
`;

const ANCHORS_TEXT = `# Shared trigger for the hallway rules.

Hallway morning: &hallway
  trigger:
    entity: Hallway motion
    attribute: occupancy
    equal: true
  action:
    entity: Hallway light
    payload: turn_on # the one the person actually uses

Hallway evening:
  <<: *hallway
  action:
    entity: Hallway light
    payload: turn_off
`;

const SCENES_TEXT = `# Scenes the console drives.
# The evening scene is the one the wall switch runs.

Evening:
  - entity: Hallway light
    payload: turn_on # full brightness

Night:
  - entity: Hallway light
    payload:
      state: OFF
`;

/**
 * Set up one isolated extension with hand-written YAML on disk.
 *
 * @param {object} files file name to raw text
 * @returns {object} the fixture, plus helpers to read the files back
 */
function setup(files) {
  const clock = new FakeClock('2026-06-15T10:00:00');
  clock.install();
  const dir = createConfigDir();
  for (const [name, text] of Object.entries(files)) writeRawConfig(name, text);
  const host = createHost({ entities: ENTITIES });
  const extension = createExtension(host);
  const fileOf = (name) => path.join(dir, name);
  return {
    clock,
    dir,
    extension,
    host,
    text: (name) => fs.readFileSync(fileOf(name), 'utf8'),
    mtime: (name) => fs.statSync(fileOf(name)).mtimeMs,
  };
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
 * The comment text of every comment line, inline or alone. The value on an inline comment's line
 * may be the one the write changes, so the assertion is on the comment, not on the whole line.
 *
 * @param {string} text file contents
 * @returns {string[]} one comment per line
 */
function comments(text) {
  return text
    .split('\n')
    .map((line) => {
      const at = line.indexOf('#');
      return at === -1 ? '' : line.slice(at).trim();
    })
    .filter((comment) => comment.length > 0);
}

/**
 * @param {string} text file contents
 * @returns {string[]} the top-level keys in the order the file lists them
 */
function topLevelKeys(text) {
  return text
    .split('\n')
    .filter((line) => /^[^\s#]/.test(line))
    .map((line) => line.slice(0, line.indexOf(':')));
}

describe('H4 a console write keeps the person’s comments', () => {
  it('an enable adds the one line and leaves every comment and the key order alone', async () => {
    const fixture = setup({ 'automations.yaml': AUTOMATIONS_TEXT });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'enable', { name: 'Hallway light on motion' });
      assert.equal(response.status, 'ok', JSON.stringify(response));

      const after = fixture.text('automations.yaml');
      const expected = AUTOMATIONS_TEXT.replace('    turn_off_after: 120\n', '    turn_off_after: 120\n  active: true\n');
      assert.equal(after, expected, 'the file is byte-identical apart from the added line');
      for (const line of comments(AUTOMATIONS_TEXT)) assert.ok(after.includes(line), `comment kept: ${line}`);
      assert.deepEqual(topLevelKeys(after), topLevelKeys(AUTOMATIONS_TEXT), 'top-level key order is unchanged');
    } finally {
      teardown(fixture);
    }
  });

  it('a second identical enable leaves the file byte-identical and untouched', async () => {
    const fixture = setup({ 'automations.yaml': AUTOMATIONS_TEXT });
    try {
      await fixture.extension.start();
      request(fixture.host, 'enable', { name: 'Hallway light on motion' });
      const first = fixture.text('automations.yaml');
      const firstMtime = fixture.mtime('automations.yaml');

      const response = request(fixture.host, 'enable', { name: 'Hallway light on motion' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(fixture.text('automations.yaml'), first, 'the file is byte-identical');
      assert.equal(fixture.mtime('automations.yaml'), firstMtime, 'the unchanged write did not touch the file');
    } finally {
      teardown(fixture);
    }
  });

  it('a save that changes one value rewrites only that line', async () => {
    const fixture = setup({ 'automations.yaml': AUTOMATIONS_TEXT });
    try {
      await fixture.extension.start();
      const definition = fixture.extension.definitions['Hallway light on motion'];
      const response = request(fixture.host, 'save', {
        name: 'Hallway light on motion',
        definition: { ...definition, action: { ...definition.action, turn_off_after: 300 } },
      });
      assert.equal(response.status, 'ok', JSON.stringify(response));

      const after = fixture.text('automations.yaml');
      const expected = AUTOMATIONS_TEXT.replace('    turn_off_after: 120', '    turn_off_after: 300');
      assert.equal(after, expected, 'the file is byte-identical apart from the changed value');
      for (const line of comments(AUTOMATIONS_TEXT)) assert.ok(after.includes(line), `comment kept: ${line}`);
      assert.deepEqual(topLevelKeys(after), topLevelKeys(AUTOMATIONS_TEXT), 'top-level key order is unchanged');
      assert.ok(after.includes('    payload: turn_on # turn_on, not on, or z2m ignores it'), 'the inline comment on the edited block survives');
    } finally {
      teardown(fixture);
    }
  });

  it('a remove drops the block with its comments and leaves the rest of the file alone', async () => {
    const fixture = setup({ 'automations.yaml': AUTOMATIONS_TEXT });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'remove', { name: 'Garden pump every morning' });
      assert.equal(response.status, 'ok', JSON.stringify(response));

      const after = fixture.text('automations.yaml');
      assert.ok(!after.includes('Garden pump every morning:'), 'the removed automation is gone');
      assert.ok(!after.includes('Skipped on rainy days'), 'its own comment went with it');
      assert.ok(!after.includes('Garden pump'), 'no line of its block is left behind');

      // The blank line before the removed block separated it from the one above, so it goes too.
      const kept = AUTOMATIONS_TEXT.slice(0, AUTOMATIONS_TEXT.indexOf('Garden pump every morning:')).trimEnd();
      assert.equal(after, `${kept}\n`, 'everything before the removed block is byte-identical');
      assert.ok(after.startsWith('# House automations.'), 'the leading comment is still first');
      assert.deepEqual(parse(after), { 'Hallway light on motion': fixture.extension.definitions['Hallway light on motion'] });
    } finally {
      teardown(fixture);
    }
  });

  it('a rename loses the renamed block’s own comments and nothing else', async () => {
    // A rename is not one write: the console refuses a save under another name, and the path it
    // names is create-then-remove. This pins what that leaves on disk.
    const fixture = setup({ 'automations.yaml': AUTOMATIONS_TEXT });
    try {
      await fixture.extension.start();
      const old = fixture.extension.definitions['Garden pump every morning'];
      const saved = request(fixture.host, 'save', { name: 'Garden pump at dawn', definition: old });
      assert.equal(saved.status, 'ok', JSON.stringify(saved));
      const removed = request(fixture.host, 'remove', { name: 'Garden pump every morning' });
      assert.equal(removed.status, 'ok', JSON.stringify(removed));

      const after = fixture.text('automations.yaml');
      assert.ok(!after.includes('Skipped on rainy days'), 'the old block’s own comment is gone with it');
      assert.ok(after.startsWith('# House automations.'), 'the file-level comment is still first');
      assert.ok(after.includes("  # Fires from the PIR in the hallway; 60 s is the PIR's own retrigger window."), 'the other automation keeps its comment');

      // The blank line that separated the removed block went with it; the new block is appended.
      const kept = AUTOMATIONS_TEXT.slice(0, AUTOMATIONS_TEXT.indexOf('Garden pump every morning:')).trimEnd();
      const expected = `${kept}\nGarden pump at dawn:\n  trigger:\n    time: 06:30:00\n  action:\n    entity: Garden pump\n    payload: turn_on\n`;
      assert.equal(after, expected, 'the renamed rule is a new block at the end; the rest of the file is byte-identical');
      assert.deepEqual(parse(after)['Garden pump at dawn'], old, 'the definition itself survives the rename');
    } finally {
      teardown(fixture);
    }
  });

  it('a scene save keeps the comments in scenes.yaml', async () => {
    const fixture = setup({ 'scenes.yaml': SCENES_TEXT });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'scene_save', {
        name: 'Evening',
        entries: [
          { entity: 'Hallway light', payload: 'turn_off' },
          { entity: 'Garden pump', payload: 'turn_on' },
        ],
      });
      assert.equal(response.status, 'ok', JSON.stringify(response));

      const after = fixture.text('scenes.yaml');
      const expected = SCENES_TEXT.replace(
        '  - entity: Hallway light\n    payload: turn_on # full brightness',
        '  - entity: Hallway light\n    payload: turn_off # full brightness\n  - entity: Garden pump\n    payload: turn_on',
      );
      assert.equal(after, expected, 'the file is byte-identical apart from the changed entry and the added one');
      for (const line of comments(SCENES_TEXT)) assert.ok(after.includes(line), `comment kept: ${line}`);
      assert.deepEqual(parse(after).Night, [{ entity: 'Hallway light', payload: { state: 'OFF' } }], 'the untouched scene is intact');
    } finally {
      teardown(fixture);
    }
  });

  it('an anchor and a merge key survive an enable and the file still parses', async () => {
    const fixture = setup({ 'automations.yaml': ANCHORS_TEXT });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'enable', { name: 'Hallway evening' });
      assert.equal(response.status, 'ok', JSON.stringify(response));

      const after = fixture.text('automations.yaml');
      const expected = ANCHORS_TEXT.replace('    payload: turn_off\n', '    payload: turn_off\n  active: true\n');
      assert.equal(after, expected, 'the file is byte-identical apart from the added line');
      assert.ok(after.includes('Hallway morning: &hallway'), 'the anchor is not renamed');
      assert.ok(after.includes('  <<: *hallway'), 'the merge key is not inlined');
      assert.ok(after.includes('payload: turn_on # the one the person actually uses'), 'the inline comment survives');

      const parsed = parse(after, { merge: true });
      assert.equal(parsed['Hallway evening'].trigger.entity, 'Hallway motion', 'the merged trigger still resolves');
      assert.equal(parsed['Hallway evening'].active, true, 'the enable is in the file');
      assert.equal(parsed['Hallway morning'].active, undefined, 'the anchor definition was not given the value');
    } finally {
      teardown(fixture);
    }
  });
});
