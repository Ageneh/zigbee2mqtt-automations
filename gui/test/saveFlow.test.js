import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CONFLICT_MESSAGE,
  deletedMessage,
  nameChanged,
  rememberSaved,
  resolveConflict,
  saveDefinition,
  takeSaved,
} from '../src/saveFlow.js';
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
function fakeApi({ names = [], valid = true, errors, save, list, read, validate } = {}) {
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
      if (validate) return validate(definition, target);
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

  // A save is the owner's word that a spent one-shot may run again, so an unchanged definition must
  // still reach the extension. Nothing here may short-circuit on the definition looking the same.
  it('writes a definition that is unchanged, so a spent one-shot is re-armed', async () => {
    const { api, calls } = fakeApi({ names: ['Kitchen light'] });

    const result = await saveDefinition({
      api,
      creating: false,
      target: 'Kitchen light',
      next: DISK,
      seededHash: 'h2',
      currentHash: 'h2',
    });

    assert.equal(result.ok, true);
    assert.deepEqual(saved(calls), [['save', 'Kitchen light', DISK, 'h2']]);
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

// A save that never reaches the extension is still a save that must say so. Before this guard the
// validate call sat outside any `try`, so a timeout rejected out of `saveDefinition`, the dialog's
// `try … finally` had no `catch`, and the person was left with Save disabled and nothing on screen.
const TIMEOUT = 'the z2auto extension did not answer within 5 seconds. Check that it is installed and that it publishes on zigbee2mqtt/automations.';

describe('saveDefinition transport failures', () => {
  it('reports a validate timeout instead of letting it escape', async () => {
    const { api, calls } = fakeApi({
      validate: async () => {
        throw new Error(TIMEOUT);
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

    assert.equal(result.ok, false);
    assert.equal(result.conflict, false);
    assert.equal(result.error, TIMEOUT);
    assert.deepEqual(saved(calls), [], 'nothing was written');
  });

  it('reports a validate gateway failure with its own sentence', async () => {
    const { api, calls } = fakeApi({
      validate: async () => {
        const failure = new Error('request failed with 502');
        failure.status = 502;
        throw failure;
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

    assert.equal(result.ok, false);
    assert.equal(result.error, 'request failed with 502');
    assert.deepEqual(saved(calls), []);
  });

  it('reports a network error on validate with its own sentence', async () => {
    const { api } = fakeApi({
      validate: async () => {
        throw new Error('fetch failed');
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

    assert.equal(result.ok, false);
    assert.equal(result.error, 'fetch failed');
  });

  // A webhook id is a capability. The engine may quote the URL in a refusal, and the console's error
  // slot is not a place to print it whole.
  it('redacts a webhook URL the engine quoted in a validation refusal', async () => {
    const { api } = fakeApi({
      validate: async () => ({
        valid: false,
        errors: [{ path: 'action[0]', message: 'webhook URL is not http(s): http://homeassistant.local:8123/api/webhook/6f1c9a2b4d8e' }],
      }),
    });

    const result = await saveDefinition({
      api,
      creating: true,
      target: 'Guest mode',
      next: NEXT,
      seededHash: undefined,
      currentHash: undefined,
    });

    assert.equal(result.ok, false);
    assert.doesNotMatch(result.error, /6f1c9a2b4d8e/);
    assert.match(result.error, /homeassistant\.local:8123\/api\/webhook\/…/);
  });

  it('reports a timeout on the save request itself', async () => {
    const { api } = fakeApi({
      save: async () => {
        throw new Error(TIMEOUT);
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

    assert.equal(result.ok, false);
    assert.equal(result.error, TIMEOUT);
  });

  it('keeps the definition and lets the same save go through once the extension answers', async () => {
    let attempt = 0;
    const { api, calls } = fakeApi({
      validate: async () => {
        attempt += 1;
        if (attempt === 1) throw new Error(TIMEOUT);
        return { valid: true, errors: [] };
      },
    });

    const first = await saveDefinition({
      api,
      creating: true,
      target: 'New one',
      next: NEXT,
      seededHash: undefined,
      currentHash: undefined,
    });
    assert.equal(first.ok, false);

    // The person presses Save again with the rows still on screen: the same definition object.
    const second = await saveDefinition({
      api,
      creating: true,
      target: 'New one',
      next: NEXT,
      seededHash: undefined,
      currentHash: undefined,
    });

    assert.equal(second.ok, true);
    assert.deepEqual(saved(calls), [['save', 'New one', NEXT, '']]);
  });
});

// A tab whose automation was deleted elsewhere must not recreate it. The extension refuses a save
// that carries a hash for a name it no longer holds (`src/automations.ts:1249`), so the console needs
// no read of its own: it reports that refusal and the delete stands.
describe('saveDefinition deleted elsewhere', () => {
  it('refuses an edit whose automation was deleted, without recreating it', async () => {
    const { api, calls } = fakeApi({
      save: async () => {
        throw new Error('automation was deleted');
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

    assert.equal(result.ok, false);
    assert.equal(result.conflict, false);
    assert.equal(result.duplicate, false);
    assert.equal(result.error, deletedMessage('Kitchen light'));
    assert.match(result.error, /deleted elsewhere/);
    assert.deepEqual(
      calls.filter((call) => call[0] === 'read'),
      [],
      'the extension answers for itself, so no read precedes the write',
    );
  });

  it('saves an edit that is still there in two requests', async () => {
    const { api, calls } = fakeApi();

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
    assert.deepEqual(
      calls.map((call) => call[0]),
      ['validate', 'save'],
      'an edit save is a validate and a write, nothing else',
    );
  });

  it('does not read before a create, which has no version to check', async () => {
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
    assert.deepEqual(
      calls.filter((call) => call[0] === 'read'),
      [],
    );
  });
});

describe('a typed name is unsaved work', () => {
  it('counts a name the person typed, so the reload guard covers it', () => {
    assert.equal(nameChanged({ creating: true, typed: 'Landing light', seeded: '' }), true);
    assert.equal(nameChanged({ creating: true, typed: 'Landing light', seeded: 'Hallway copy' }), true);
  });

  it('counts the untouched suggestion as no work', () => {
    assert.equal(nameChanged({ creating: true, typed: 'Hallway copy', seeded: 'Hallway copy' }), false);
    assert.equal(nameChanged({ creating: true, typed: '', seeded: '' }), false);
  });

  it('never reads the field in edit mode, where the name cannot change', () => {
    assert.equal(nameChanged({ creating: false, typed: 'anything', seeded: '' }), false);
  });

  it('treats whitespace around a name as the same name', () => {
    assert.equal(nameChanged({ creating: true, typed: '  Hallway copy  ', seeded: 'Hallway copy' }), false);
  });
});

describe('the note a create leaves for the page that replaces it', () => {
  /**
   * @returns {Storage} an in-memory storage, the shape the browser offers
   */
  function fakeStorage() {
    const items = new Map();
    return {
      getItem: (key) => (items.has(key) ? items.get(key) : null),
      setItem: (key, value) => items.set(key, String(value)),
      removeItem: (key) => items.delete(key),
    };
  }

  it('speaks once, on the page for the automation that was saved', () => {
    const storage = fakeStorage();
    rememberSaved({ storage, name: 'Landing light', at: 1000 });
    assert.equal(takeSaved({ storage, name: 'Landing light', at: 1000 }), true, 'the note is taken');
    assert.equal(takeSaved({ storage, name: 'Landing light', at: 1000 }), false, 'and only once');
  });

  it('never speaks for another automation', () => {
    const storage = fakeStorage();
    rememberSaved({ storage, name: 'Landing light', at: 1000 });
    assert.equal(takeSaved({ storage, name: 'Kitchen light', at: 1000 }), false);
  });

  it('drops a note older than the window, so a closed tab cannot announce a save', () => {
    const storage = fakeStorage();
    rememberSaved({ storage, name: 'Landing light', at: 1000 });
    assert.equal(takeSaved({ storage, name: 'Landing light', at: 1000 + 60_000 }), false);
  });

  it('costs only the confirmation when there is no storage at all', () => {
    assert.doesNotThrow(() => rememberSaved({ storage: undefined, name: 'x', at: 1 }));
    assert.equal(takeSaved({ storage: undefined, name: 'x', at: 1 }), false);
  });
});
