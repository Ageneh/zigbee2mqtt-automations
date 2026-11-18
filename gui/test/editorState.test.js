import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createConflicts, editOpening, saveAllowed, seedEditor } from '../src/editorState.js';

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

describe('createConflicts', () => {
  // WP-03: a create under a name that is already taken replaces that automation. The check runs
  // against the list the console already holds, before anything is written.
  it('reports a create whose name is taken', () => {
    assert.equal(createConflicts({ creating: true, target: 'Kitchen light', names: ['Kitchen light'] }), true);
  });

  it('accepts the list entries the console keeps, which are objects', () => {
    assert.equal(createConflicts({ creating: true, target: 'Kitchen light', names: [{ name: 'Kitchen light' }] }), true);
  });

  it('allows a create under a name nothing uses', () => {
    assert.equal(createConflicts({ creating: true, target: 'Hallway', names: ['Kitchen light'] }), false);
  });

  it('never reports a conflict for an edit, which is meant to replace its own name', () => {
    assert.equal(createConflicts({ creating: false, target: 'Kitchen light', names: ['Kitchen light'] }), false);
  });

  it('allows a create when the console holds no list at all', () => {
    assert.equal(createConflicts({ creating: true, target: 'Hallway', names: [] }), false);
  });
});

// A name that renders the same as another must not become a second automation. NFC and NFD spell
// the same visible name differently, and a trailing newline renders like no newline at all; both
// were accepted and both listed as two rows a person cannot tell apart.
describe('createConflicts near-identical names', () => {
  const NFC = 'Küche'; // K u U+00FC c h e
  const NFD = 'Küche'; // K u U+0308 c h e — the same word, decomposed

  it('reports a name that differs only in Unicode normalisation', () => {
    assert.equal(createConflicts({ creating: true, target: NFD, names: [NFC] }), true);
    assert.equal(createConflicts({ creating: true, target: NFC, names: [NFD] }), true);
  });

  it('reports a name that differs only in trailing whitespace', () => {
    assert.equal(createConflicts({ creating: true, target: 'trailing\n', names: ['trailing'] }), true);
    assert.equal(createConflicts({ creating: true, target: 'trailing', names: ['trailing\n'] }), true);
    assert.equal(createConflicts({ creating: true, target: 'trailing  ', names: ['trailing'] }), true);
  });

  it('reports a name that differs only in case or in a run of internal whitespace', () => {
    assert.equal(createConflicts({ creating: true, target: 'Kitchen  light', names: ['Kitchen light'] }), true);
    assert.equal(createConflicts({ creating: true, target: 'kitchen light', names: ['Kitchen light'] }), true);
    assert.equal(createConflicts({ creating: true, target: 'Kitchen\tlight', names: ['Kitchen light'] }), true);
  });

  it('reports a name that differs only in an invisible format character', () => {
    // U+200B zero-width space, U+00AD soft hyphen: neither renders, so both read as the plain name.
    const zeroWidth = `Kitchen${String.fromCharCode(0x200b)}light`;
    const softHyphen = `Kit${String.fromCharCode(0x00ad)}chen light`;
    assert.equal(createConflicts({ creating: true, target: zeroWidth, names: ['Kitchenlight'] }), true);
    assert.equal(createConflicts({ creating: true, target: softHyphen, names: ['Kitchen light'] }), true);
  });

  it('still allows a name that really is different', () => {
    // A trailing digit is how a person tells two otherwise identical automations apart.
    assert.equal(createConflicts({ creating: true, target: 'Kitchen light 2', names: ['Kitchen light'] }), false);
    // Diacritics are deliberately not folded: Küche and Kuce are different names.
    assert.equal(createConflicts({ creating: true, target: 'Küche', names: ['Kuce'] }), false);
    assert.equal(createConflicts({ creating: true, target: 'Hallway', names: ['Kitchen light'] }), false);
  });
});

describe('editOpening', () => {
  // Opening the editor on the copy the card just called out of date is the defect: the rows would
  // be seeded from that copy and a save from them would carry its hash and land in a conflict.
  it('re-reads before opening on a loaded automation', () => {
    assert.deepEqual(editOpening({ creating: false }), { readFirst: true, open: true });
  });

  it('keeps the editor shut when the read it made failed', () => {
    // Opening anyway would show a copy the page could not verify, which is what the card refuses.
    assert.deepEqual(editOpening({ creating: false, readFailed: true }), { readFirst: true, open: false });
  });

  it('has nothing to re-read when creating a new automation', () => {
    // The positive control for the read: a page with no automation has no version to converge on.
    assert.deepEqual(editOpening({ creating: true }), { readFirst: false, open: true });
    assert.deepEqual(editOpening({ creating: true, readFailed: true }), { readFirst: false, open: true });
  });
});
