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

// A source name longer than this is cut before the copy marker is appended. The editor's name field
// holds roughly this much at phone width, so a suggestion built from the whole of a very long name
// would be typed into a field that cannot show it, and the person would be asked to fix a name they
// cannot read. 40 leaves room for " (copy)" or " (copy 12)" inside a phone-width input.
const MAX_SUGGESTED_STEM_LENGTH = 40;

/**
 * Cut a long source name to a stem that fits the name field, ending on a word rather than mid-word
 * where a space allows it, and never on a separator that would read as dangling punctuation.
 *
 * @param {string} stem the trimmed source name
 * @returns {string} a shortened stem, or the same stem when it already fits
 */
function shortenStem(stem) {
  if (stem.length <= MAX_SUGGESTED_STEM_LENGTH) return stem;
  const cut = stem.slice(0, MAX_SUGGESTED_STEM_LENGTH);
  const lastSpace = cut.lastIndexOf(' ');
  // Only break on the space when it keeps most of the budget; otherwise a single long word loses
  // too much and the cut point itself is the better stem.
  const atWord = lastSpace > MAX_SUGGESTED_STEM_LENGTH / 2 ? cut.slice(0, lastSpace) : cut;
  return atWord.replace(/[\s,;:·—–-]+$/u, '');
}

/**
 * The first free name for a copy of an automation.
 *
 * The copy is offered as `<source> copy`, then `<source> copy 2`, `<source> copy 3` and so on, and
 * the first one no listed automation already holds is returned. The comparison is the one a create
 * uses (`createConflicts`), so a suggestion this function calls free is one the save will accept:
 * two names that read the same are one name, and the engine keeps them apart only on bytes.
 *
 * A source name too long for the field is shortened first and marked as a copy, so the suggestion
 * reads `<shortened> (copy)` rather than copying a 107-character name whole; the numbered fallback
 * becomes `(copy 2)` and so on, still checked against the names already taken.
 *
 * @param {{source?: string, names?: Array<string|{name: string}>}} [state] the automation being
 *   copied and the automations the console already lists
 * @returns {string} a name no listed automation holds
 */
export function duplicateName({ source, names } = {}) {
  const stem = String(source ?? '').trim();
  const taken = new Set((names ?? []).map((entry) => comparableName(typeof entry === 'string' ? entry : entry?.name)));
  const shortened = shortenStem(stem);
  // The marker differs so a reader can tell a cut name from one that was already short enough.
  const cut = shortened !== stem;
  const suggestion = (count) => {
    if (shortened === '') return count === 1 ? 'copy' : `copy ${count}`;
    if (cut) return count === 1 ? `${shortened} (copy)` : `${shortened} (copy ${count})`;
    return count === 1 ? `${shortened} copy` : `${shortened} copy ${count}`;
  };
  const first = suggestion(1);
  if (!taken.has(comparableName(first))) return first;
  // A finite list of taken names means one of the numbered candidates is free, so this terminates.
  for (let count = 2; ; count += 1) {
    const candidate = suggestion(count);
    if (!taken.has(comparableName(candidate))) return candidate;
  }
}

/**
 * What pressing Edit must do before the editor appears.
 *
 * The rows are seeded from the definition the page holds. When the extension has moved on, the card
 * says the two copies differ and withholds its own, so opening the editor on that copy would show the
 * version the card just called out of date, and a save from it would carry that copy's hash and land
 * in a conflict. The editor therefore re-reads first, and a read that failed keeps it shut: opening
 * on a copy the page could not verify is the defect this replaces. A page that is already creating a
 * new automation has nothing to re-read.
 *
 * @param {{creating?: boolean, readFailed?: boolean}} state whether this page creates a new
 *   automation, and whether the read it just made failed
 * @returns {{readFirst: boolean, open: boolean}} whether to re-read, and whether to open the editor
 */
export function editOpening({ creating, readFailed } = {}) {
  if (creating) return { readFirst: false, open: true };
  return { readFirst: true, open: !readFailed };
}

/**
 * Open the editor on the version the extension holds.
 *
 * The read happens before the editor opens, and the rows are seeded from what it returned. A read
 * that failed keeps the editor shut: opening on a copy the page could not verify is the defect
 * `editOpening` exists to prevent.
 *
 * @param {{creating?: boolean, read?: () => Promise<{ok: boolean, definition?: object}>}} [state]
 *   whether this page creates a new automation, and the read that fetches the extension's copy
 * @returns {Promise<{open: boolean, definition?: object}>} whether to open, and the copy to seed from
 */
export async function beginEditing({ creating, read } = {}) {
  if (!editOpening({ creating }).readFirst) return { open: true };
  const outcome = await read();
  if (!outcome?.ok) return { open: false };
  return { open: true, definition: outcome.definition };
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
