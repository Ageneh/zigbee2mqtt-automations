import { definitionRows } from './definitionModel.js';

// The editor's row state is derived from the definition it was handed, never carried over from an
// older one. A stale save is the failure this guards: rows seeded from the version the page had
// before a re-read, sent with the hash of the version now on disk, would overwrite that version.

/**
 * @param {Record<string, unknown>|undefined} definition the definition as read from disk
 * @returns {{triggers: object[], conditions: object[], actions: object[], executeOnce: boolean, active: boolean}}
 *   the row state an editor starts from
 */
export function seedEditor(definition) {
  const rows = definitionRows(definition);
  return {
    triggers: rows.triggers,
    conditions: rows.conditions,
    actions: rows.actions,
    executeOnce: definition?.execute_once === true,
    active: definition?.active !== false,
  };
}

/**
 * Whether the rows in the editor may be written under the hash the page holds. Rows seeded from an
 * older version must not be sent with a newer hash: the extension's guard accepts that, and the
 * change on disk is lost.
 *
 * @param {{creating: boolean, seededHash: string|undefined, currentHash: string|undefined}} state
 *   the editor's state and the hash the page holds
 * @returns {boolean} whether the save may go out
 */
export function saveAllowed({ creating, seededHash, currentHash }) {
  if (creating) return true;
  return seededHash !== undefined && seededHash === currentHash;
}

/**
 * Whether a create would land on a name that already exists. The engine replaces the automation
 * under a name without a word, so the check happens here, against the list the console already
 * holds, before anything is written.
 *
 * @param {{creating: boolean, target: string, names: Array<string|{name: string}>}} state
 *   the editor's mode, the name it wants and the automations the console lists
 * @returns {boolean} whether the name is taken
 */
export function createConflicts({ creating, target, names }) {
  if (!creating) return false;
  const wanted = comparableName(target);
  // A blank name is refused before this runs, and an entry with no name is not a name.
  if (wanted === '') return false;
  return names.some((entry) => {
    const held = comparableName(typeof entry === 'string' ? entry : entry?.name);
    return held !== '' && held === wanted;
  });
}

/**
 * A name as a person reads it, for comparing two names on screen.
 *
 * The names are keys, so the engine keeps them apart, but two rows that read identically are a
 * trap. Four differences are invisible on screen and all four are folded away here, for the
 * comparison only — the name the person typed is what gets saved:
 *
 * - Unicode normalisation: NFC and NFD spell the same word differently (the original defect).
 * - Unicode `Cf` format characters: a zero-width space, a soft hyphen or a bidi mark renders as
 *   nothing at all, so it cannot distinguish two names a reader sees as the same.
 * - Whitespace: leading, trailing and a run inside the name (including a newline or a tab) all
 *   render as one gap or none, so `Kitchen  light` and `Kitchen light` read the same.
 * - Case: `Kitchen light` and `kitchen light` are two rows that read as the same name.
 *
 * Deliberately not folded: diacritics (`Küche` and `Kuce` stay distinct), punctuation, and a
 * trailing digit, which is how a person tells two otherwise identical automations apart. Case
 * folding is `toLowerCase`, which is not full Unicode case folding: `ß`/`ss` and the Greek final
 * sigma are left as distinct.
 *
 * @param {string|undefined} name the name as held
 * @returns {string} the name as it reads
 */
function comparableName(name) {
  if (typeof name !== 'string') return '';
  return name
    .normalize('NFC')
    .replace(/\p{Cf}/gu, '')
    .replace(/\s+/gu, ' ')
    .trim()
    .toLowerCase();
}
