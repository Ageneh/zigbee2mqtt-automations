import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { saveDefinition } from '../src/saveFlow.js';

// The save path is the one place a create can destroy work. Every case here asserts on the calls a
// fake api did or did not receive: a refused save must not reach `save` at all.

const NEXT = { trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] };

/**
 * @param {{names?: Array<{name: string}|string>, valid?: boolean, save?: Function, list?: Function}} [options]
 *   the fake's behaviour
 * @returns {{api: object, calls: string[][]}} the fake api and the calls it received
 */
function fakeApi({ names = [], valid = true, save, list } = {}) {
  const calls = [];
  const api = {
    list: async () => {
      calls.push(['list']);
      if (list) return list();
      return names.map((name) => (typeof name === 'string' ? { name } : name));
    },
    validate: async (definition, target) => {
      calls.push(['validate', definition, target]);
      return valid ? { valid: true, errors: [] } : { valid: false, errors: [{ path: 'trigger', message: 'bad' }] };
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
    assert.match(result.error, /validation failed: trigger: bad/);
    assert.deepEqual(saved(calls), []);
  });
});
