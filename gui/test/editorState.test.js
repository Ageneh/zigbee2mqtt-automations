import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { saveAllowed, seedEditor } from '../src/editorState.js';

// The editor's rows belong to one version of the definition. Two defects live here: rows seeded
// once and never re-derived (so a re-read never reaches the person), and rows sent under a hash
// they were not built from (so the newer version on disk is overwritten).

const FIRST = {
  trigger: [{ entity: 'lamp', for: 30 }],
  action: [{ entity: 'lamp', payload: 'toggle' }],
};

const SECOND = {
  trigger: [{ entity: 'strip', for: 10 }],
  action: [{ entity: 'strip', payload: 'turn_on' }],
  active: false,
};

describe('seedEditor', () => {
  it('derives every row from the definition it is given', () => {
    const rows = seedEditor(FIRST);
    assert.equal(rows.triggers.length, 1);
    assert.equal(rows.triggers[0].fields.entity, 'lamp');
    assert.equal(rows.actions[0].fields.entity, 'lamp');
    assert.equal(rows.executeOnce, false);
    assert.equal(rows.active, true);
  });

  it('carries the flags the definition sets', () => {
    const rows = seedEditor({ ...FIRST, execute_once: true, active: false });
    assert.equal(rows.executeOnce, true);
    assert.equal(rows.active, false);
  });

  // FIX-12: after a re-read the editor must show the version on disk, not the rows that were typed.
  it('replaces an edited row with the re-read definition', () => {
    const rows = seedEditor(FIRST);
    rows.triggers[0].fields.entity = 'typed-by-hand';

    const reread = seedEditor(SECOND);

    assert.equal(reread.triggers[0].fields.entity, 'strip');
    assert.equal(reread.actions[0].fields.entity, 'strip');
  });
});

describe('saveAllowed', () => {
  // FIX-12/4.2: the second save must not carry stale rows under the new hash.
  it('refuses rows seeded from an older version', () => {
    assert.equal(saveAllowed({ creating: false, seededHash: 'h1', currentHash: 'h2' }), false);
  });

  it('allows the save once the editor has re-seeded from the version on disk', () => {
    assert.equal(saveAllowed({ creating: false, seededHash: 'h2', currentHash: 'h2' }), true);
  });

  it('allows a new automation, which has no version yet', () => {
    assert.equal(saveAllowed({ creating: true, seededHash: undefined, currentHash: undefined }), true);
  });

  it('refuses a save for an existing automation whose version was never read', () => {
    assert.equal(saveAllowed({ creating: false, seededHash: undefined, currentHash: 'h2' }), false);
  });
});
