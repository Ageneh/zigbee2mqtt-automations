import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CONFLICT_MESSAGE, resolveConflict, saveDefinition } from '../src/saveFlow.js';
import { saveAllowed, seedEditor } from '../src/editorState.js';

// The save path is the one place a create can destroy work. Every case here asserts on the calls a
// fake api did or did not receive: a refused save must not reach `save` at all.

const NEXT = { trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] };

// The version that appeared on disk while the editor was open, and the rows the person typed
// against the version before it.
const DISK = { trigger: [{ entity: 'strip', for: 10 }], action: [{ entity: 'strip', payload: 'turn_on' }] };
const TYPED = { trigger: [{ entity: 'lamp', for: 30 }], action: [{ entity: 'lamp', payload: 'toggle' }] };

/**
 * @param {{names?: Array<{name: string}|string>, valid?: boolean, errors?: Array<{path?: string, message: string}>, save?: Function, list?: Function, read?: Function}} [options]
 *   the fake's behaviour
 * @returns {{api: object, calls: string[][]}} the fake api and the calls it received
 */
function fakeApi({ names = [], valid = true, errors, save, list, read } = {}) {
  const calls = [];
  const api = {
    read: async (target) => {
      calls.push(['read', target]);
      if (read) return read(target);
      return { definition: DISK, hash: 'h2' };
    },
    list: async () => {
      calls.push(['list']);
      if (list) return list();
      return names.map((name) => (typeof name === 'string' ? { name } : name));
    },
    validate: async (definition, target) => {
      calls.push(['validate', definition, target]);
      if (valid) return { valid: true, errors: [] };
      return {
        valid: false,
        errors: errors ?? [{ path: 'trigger[0]', message: 'trigger has none of action, attribute or state' }],
      };
    },
    save: async (target, definition, expectedHash) => {
      calls.push(['save', target, definition, expectedHash]);
      if (save) return save(target, definition, expectedHash);
      return { hash: 'h-new' };
    },
  };
  return { api, calls };
}

const saved = (calls) => calls.filter((call) => call[0] === 'save');

describe('saveDefinition', () => {
  it('refuses a create whose name already exists, without writing', async () => {
    const { api, calls } = fakeApi({ names: ['Kitchen light'] });

    const result = await saveDefinition({
      api,
      creating: true,
      target: 'Kitchen light',
      next: NEXT,
      seededHash: undefined,
      currentHash: undefined,
    });

    assert.equal(result.ok, false);
    assert.equal(result.duplicate, true);
    assert.equal(result.conflict, false);
    assert.match(result.error, /An automation called “Kitchen light” already exists\./);
    assert.match(result.error, /Close this and open it to change it\./);
    assert.deepEqual(saved(calls), []);
  });

  it('sends an empty expected hash on a create, so a name that appears meanwhile is refused', async () => {
    const { api, calls } = fakeApi();

    const result = await saveDefinition({
      api,
      creating: true,
      target: 'New one',
      next: NEXT,
      seededHash: undefined,
      currentHash: undefined,
    });

    assert.equal(result.ok, true);
    assert.equal(result.duplicate, false);
    assert.deepEqual(saved(calls), [['save', 'New one', NEXT, '']]);
  });

  it('maps an engine hash mismatch on a create to a duplicate, closing the race', async () => {
    const failure = new Error('definition changed since it was read');
    const { api } = fakeApi({
      save: async () => {
        throw failure;
      },
    });

    const result = await saveDefinition({
      api,
      creating: true,
      target: 'New one',
      next: NEXT,
      seededHash: undefined,
      currentHash: undefined,
    });

    assert.equal(result.duplicate, true);
    assert.equal(result.ok, false);
    assert.match(result.error, /already exists/);
  });

  it('saves an edit under the hash the rows were built from', async () => {
    const { api, calls } = fakeApi({ names: ['Kitchen light'] });

    const result = await saveDefinition({
      api,
      creating: false,
      target: 'Kitchen light',
      next: NEXT,
      seededHash: 'h1',
      currentHash: 'h1',
    });

    assert.equal(result.ok, true);
    assert.deepEqual(saved(calls), [['save', 'Kitchen light', NEXT, 'h1']]);
  });

  it('reports a conflict and writes nothing when the rows belong to an older version', async () => {
    const { api, calls } = fakeApi({ names: ['Kitchen light'] });

    const result = await saveDefinition({
      api,
      creating: false,
      target: 'Kitchen light',
      next: NEXT,
      seededHash: 'h1',
      currentHash: 'h2',
    });

    assert.equal(result.conflict, true);
    assert.equal(result.ok, false);
    assert.deepEqual(saved(calls), []);
  });

  it('maps an engine hash mismatch on an edit to a conflict', async () => {
    const { api } = fakeApi({
      save: async () => {
        throw new Error('definition changed since it was read');
      },
    });

    const result = await saveDefinition({
      api,
      creating: false,
      target: 'Kitchen light',
      next: NEXT,
      seededHash: 'h1',
      currentHash: 'h1',
    });

    assert.equal(result.conflict, true);
    assert.equal(result.ok, false);
  });

  it('does not write a definition the extension rejects', async () => {
    const { api, calls } = fakeApi({ valid: false });

    const result = await saveDefinition({
      api,
      creating: true,
      target: 'New one',
      next: NEXT,
      seededHash: undefined,
      currentHash: undefined,
    });

    assert.equal(result.ok, false);
    assert.equal(result.duplicate, false);
    assert.equal(result.error, 'Could not save: Trigger 1 has none of action, attribute or state.');
    assert.deepEqual(saved(calls), []);
  });

  // The refusal is rendered in one `role="alert"` slot, so it is one string. It must name the row
  // the way the form does ("Trigger 1"), not the engine's path syntax, which appears nowhere in
  // the dialog.
  it('names each row the way the form does, without the engine path syntax', async () => {
    const { api } = fakeApi({
      valid: false,
      errors: [
        { path: 'trigger[0]', message: 'trigger has none of action, attribute or state' },
        { path: 'action[1]', message: 'action payload not defined' },
      ],
    });

    const result = await saveDefinition({
      api,
      creating: true,
      target: 'New one',
      next: NEXT,
      seededHash: undefined,
      currentHash: undefined,
    });

    assert.equal(
      result.error,
      'Could not save: Trigger 1 has none of action, attribute or state; Action 2 payload not defined.',
    );
    assert.match(result.error, /Trigger 1/);
    assert.doesNotMatch(result.error, /\[0\]/);
  });

  it('keeps the quoted device name from an entity message', async () => {
    const { api } = fakeApi({
      valid: false,
      errors: [{ path: 'action[0]', message: 'action entity #Kitchen Plug# not found' }],
    });

    const result = await saveDefinition({
      api,
      creating: true,
      target: 'New one',
      next: NEXT,
      seededHash: undefined,
      currentHash: undefined,
    });

    assert.equal(result.error, 'Could not save: Action 1 entity “Kitchen Plug” not found.');
  });
});

// O2: the conflict message promises two recoveries, so both must exist and both must be proven on
// the calls the fake api received. `keep` adopts the disk hash without touching the rows; `load`
// reads the definition and reseeds from it.
describe('conflict recovery', () => {
  it('keeps the typed rows and replaces the disk version on the next save', async () => {
    let attempt = 0;
    const { api, calls } = fakeApi({
      save: async () => {
        attempt += 1;
        if (attempt === 1) throw new Error('definition changed since it was read');
        return { hash: 'h3' };
      },
    });
    // The rows the editor holds, and the one edit the person made in them.
    const rows = seedEditor(TYPED);
    rows.triggers[0].fields.entity = 'typed-by-hand';
    const keptTriggers = rows.triggers;

    const first = await saveDefinition({
      api,
      creating: false,
      target: 'Kitchen light',
      next: NEXT,
      seededHash: 'h1',
      currentHash: 'h1',
    });

    assert.equal(first.conflict, true);
    assert.equal(first.error, CONFLICT_MESSAGE);

    const adopted = await resolveConflict('keep', { api, target: 'Kitchen light' });

    assert.equal(adopted.hash, 'h2');
    assert.equal(adopted.reseed, false);
    assert.equal(adopted.definition, undefined, 'nothing to reseed from, so the rows cannot be replaced');
    assert.equal(rows.triggers, keptTriggers);
    assert.equal(rows.triggers[0].fields.entity, 'typed-by-hand');

    const second = await saveDefinition({
      api,
      creating: false,
      target: 'Kitchen light',
      next: NEXT,
      seededHash: adopted.hash,
      currentHash: adopted.hash,
    });

    assert.equal(second.ok, true);
    assert.deepEqual(
      saved(calls),
      [
        ['save', 'Kitchen light', NEXT, 'h1'],
        ['save', 'Kitchen light', NEXT, 'h2'],
      ],
      'the retry carries the hash now on disk, which the extension accepts',
    );
  });

  it('loads the saved version and reseeds the rows from it', async () => {
    const { api, calls } = fakeApi();
    const rows = seedEditor(TYPED);
    rows.triggers[0].fields.entity = 'typed-by-hand';

    const adopted = await resolveConflict('load', { api, target: 'Kitchen light' });

    assert.equal(adopted.reseed, true);
    assert.equal(adopted.hash, 'h2');
    assert.deepEqual(adopted.definition, DISK);
    const reseeded = seedEditor(adopted.definition);
    assert.equal(reseeded.triggers[0].fields.entity, 'strip', 'the rows are the disk version now');
    assert.equal(reseeded.actions[0].fields.entity, 'strip');
    assert.deepEqual(calls, [['read', 'Kitchen light']], 'one read and no write');
  });

  it('allows a second save once the conflict hash is adopted', async () => {
    const { api, calls } = fakeApi();
    const adopted = await resolveConflict('keep', { api, target: 'Kitchen light' });

    assert.equal(saveAllowed({ creating: false, seededHash: adopted.hash, currentHash: adopted.hash }), true);

    const second = await saveDefinition({
      api,
      creating: false,
      target: 'Kitchen light',
      next: NEXT,
      seededHash: adopted.hash,
      currentHash: adopted.hash,
    });

    assert.equal(second.ok, true);
    assert.equal(second.conflict, false);
    assert.deepEqual(saved(calls), [['save', 'Kitchen light', NEXT, 'h2']]);
  });

  it('refuses an unknown choice rather than guessing one', async () => {
    const { api } = fakeApi();
    await assert.rejects(() => resolveConflict('overwrite', { api, target: 'Kitchen light' }), /unknown conflict choice: overwrite/);
  });
});
