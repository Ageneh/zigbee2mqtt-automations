import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { beginEditing, createConflicts, duplicateName, editOpening, saveAllowed, seedEditor } from '../src/editorState.js';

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

describe('duplicateName', () => {
  // A duplicate starts from a name the save will accept, so the first press of Save is not a
  // duplicate refusal. It takes " copy", then " copy 2", then " copy 3", whichever is free.
  it('offers the source name plus “ copy” when nothing holds it', () => {
    assert.equal(duplicateName({ source: 'Evening', names: [] }), 'Evening copy');
  });

  it('steps to “ copy 2”, then “ copy 3”, as those are taken', () => {
    assert.equal(duplicateName({ source: 'Evening', names: ['Evening copy'] }), 'Evening copy 2');
    assert.equal(duplicateName({ source: 'Evening', names: ['Evening copy', 'Evening copy 2'] }), 'Evening copy 3');
  });

  it('accepts the list entries the console keeps, which are objects', () => {
    assert.equal(duplicateName({ source: 'Evening', names: [{ name: 'Evening copy' }] }), 'Evening copy 2');
  });

  it('treats the source’s own name as no obstacle', () => {
    assert.equal(duplicateName({ source: 'Evening', names: ['Evening'] }), 'Evening copy');
  });

  it('counts a near-identical name as taken, the way the save does', () => {
    // `createConflicts` folds case and whitespace, so a suggestion this function calls free is one
    // the save accepts; a name that reads the same is taken even when its bytes differ.
    assert.equal(duplicateName({ source: 'Evening', names: ['evening COPY'] }), 'Evening copy 2');
    assert.equal(duplicateName({ source: 'Evening', names: ['Evening  copy'] }), 'Evening copy 2');
  });

  it('returns a name a create accepts', () => {
    const names = ['Evening', 'Evening copy', 'Evening copy 2'];
    const offered = duplicateName({ source: 'Evening', names });
    assert.equal(createConflicts({ creating: true, target: offered, names }), false);
  });

  // G9b: the console used to seed a duplicate with the whole source name plus " copy", so the
  // audit's 107-character automation produced a suggestion that could not be read inside the
  // editor's own name field. A long source is cut to a readable stem and marked "(copy)".
  describe('when the source name is too long for the name field', () => {
    const LONG_SOURCE =
      'Kitchen ceiling light on motion override while the hallway sensor is armed and the evening sun has set today';

    it('shortens the stem and marks it as a copy instead of copying the whole name', () => {
      assert.ok(LONG_SOURCE.length > 100, 'the fixture stands in for the audit’s 107-character name');
      const offered = duplicateName({ source: LONG_SOURCE, names: [] });
      assert.notEqual(offered, `${LONG_SOURCE} copy`);
      assert.match(offered, / \(copy\)$/);
      assert.ok(offered.length <= 47, `the suggestion fits a phone-width name field (was ${offered.length} characters)`);
      assert.ok(LONG_SOURCE.startsWith(offered.replace(/ \(copy\)$/, '')), 'the stem is the source name’s own opening');
    });

    it('still steps past names already taken, numbered inside the marker', () => {
      const first = duplicateName({ source: LONG_SOURCE, names: [] });
      assert.equal(duplicateName({ source: LONG_SOURCE, names: [first] }), first.replace(/ \(copy\)$/, ' (copy 2)'));
    });

    it('returns a shortened name a create accepts', () => {
      const names = [LONG_SOURCE, 'Evening'];
      const offered = duplicateName({ source: LONG_SOURCE, names });
      assert.equal(createConflicts({ creating: true, target: offered, names }), false);
    });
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

describe('beginEditing', () => {
  // What pressing Edit does: read the extension's copy, then open on it. The read must land first,
  // because the rows are seeded from it, and a read that failed must leave the editor shut.
  it('reads before it opens, and opens on what the read returned', async () => {
    const definition = { trigger: [{ time: '21:30:00' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] };
    const calls = [];
    const result = await beginEditing({
      creating: false,
      read: async () => {
        calls.push('read');
        return { ok: true, definition };
      },
    });
    assert.deepEqual(calls, ['read'], 'the read ran');
    assert.equal(result.open, true);
    assert.equal(result.definition, definition, 'the editor is seeded from the copy just read');
  });

  it('keeps the editor shut when the read failed', async () => {
    const result = await beginEditing({ creating: false, read: async () => ({ ok: false }) });
    assert.equal(result.open, false);
    assert.equal(result.definition, undefined, 'nothing is seeded from a read that failed');
  });

  it('does not read at all when creating a new automation', async () => {
    // The positive control for the read: a page with no automation has nothing to converge on, and
    // its editor opens straight away.
    let read = false;
    const result = await beginEditing({
      creating: true,
      read: async () => {
        read = true;
        return { ok: true, definition: {} };
      },
    });
    assert.equal(read, false);
    assert.deepEqual(result, { open: true });
  });
});
