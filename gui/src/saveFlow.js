import { redactWebhookUrls } from './describe.js';
import { createConflicts, saveAllowed } from './editorState.js';
import { humanise } from './format.js';

// The save path is the only place a person can lose an automation they built months ago, so it is
// kept out of the component and written as one decision function: it either refuses before writing,
// or it writes exactly once. Every branch returns the same four keys, so the caller maps one shape.

// Both recovery paths below are real, so the message may name both: `keep` adopts the disk hash and
// the next save replaces that version, `load` reads it and reseeds the editor. A message that
// promised either without the matching state change would send the person at a dead button.
export const CONFLICT_MESSAGE =
  'This automation changed on disk. Your changes are still here. Save again to replace the saved version, or load the saved version to discard yours.';

/**
 * @param {string} name the name the create wanted
 * @returns {string} the refusal shown in the editor's error slot
 */
export function duplicateMessage(name) {
  return `An automation called “${name}” already exists. Close this and open it to change it.`;
}

/**
 * The refusal for an edit whose automation no longer exists. The extension refuses a save that
 * carries a hash for a name it no longer holds (`src/automations.ts:1249`), so the delete is not
 * undone by a stale tab; this is the sentence that refusal becomes.
 *
 * @param {string} name the name the editor holds
 * @returns {string} the refusal shown in the editor's error slot
 */
export function deletedMessage(name) {
  return `The automation “${name}” was deleted elsewhere. Your changes are still here; close this and create it again to save them.`;
}

/**
 * Whether the name typed into a create is work the person would lose.
 *
 * The editor's dirty flag used to read only the definition rows, so a create with a name and no
 * row yet counted as untouched: the reload guard stayed silent and the name went with the reload.
 * A typed name is the first thing a create holds, so it is work like any other field.
 *
 * @param {{creating: boolean, typed: string, seeded: string}} input the mode, the field's text and
 *   the suggestion it started from
 * @returns {boolean} whether the field holds a name the person chose
 */
export function nameChanged({ creating, typed, seeded }) {
  if (!creating) return false;
  return String(typed ?? '').trim() !== String(seeded ?? '').trim();
}

// Where a create's success is left for the page that replaces it. The dialog closes on a successful
// create and the console opens the new automation, so the page that could say "Saved" is gone
// before it can speak; this one-shot record is how the next page learns a save just happened. It is
// read once and removed, and it names the automation, so a stale record can never announce a save
// on the wrong page.
const SAVED_KEY = 'z2m-automations:saved';
// Long enough for the page to mount, short enough that a record left by a closed tab cannot speak.
const SAVED_WINDOW_MS = 30_000;

/**
 * Leave a note that a create just saved, for the page that opens in its place.
 *
 * @param {{storage?: Storage, name: string, at: number}} input the storage to write to, the name
 *   that was saved and when
 * @returns {void}
 */
export function rememberSaved({ storage, name, at }) {
  try {
    storage?.setItem(SAVED_KEY, JSON.stringify({ name, at }));
  } catch {
    // A browser that refuses storage only costs the confirmation, never the save.
  }
}

/**
 * Take the note a create left, when it belongs to this automation and is fresh.
 *
 * @param {{storage?: Storage, name: string, at: number, windowMs?: number}} input the storage to
 *   read, the automation the page shows, the current time and how old a note may be
 * @returns {boolean} whether a save for this automation just happened
 */
export function takeSaved({ storage, name, at, windowMs = SAVED_WINDOW_MS }) {
  try {
    const raw = storage?.getItem(SAVED_KEY);
    if (!raw) return false;
    storage.removeItem(SAVED_KEY);
    const saved = JSON.parse(raw);
    const age = at - Number(saved?.at);
    return saved?.name === name && Number.isFinite(age) && age >= 0 && age <= windowMs;
  } catch {
    return false;
  }
}

/**
 * @param {{ok: boolean, conflict: boolean, duplicate: boolean, error: string|undefined}} result
 * @returns {object} the result shape every branch returns
 */
function refused({ conflict = false, duplicate = false, error }) {
  return { ok: false, conflict, duplicate, error };
}

/**
 * @param {Error & {details?: unknown}} failure the rejected request
 * @returns {string} its message, with the extension's structured detail when it has one
 */
function failureText(failure) {
  // A transport failure is not always an Error: a rejected fetch or a thrown string must still
  // reach the error slot as a sentence rather than as `undefined`. A message that quotes a webhook
  // URL is redacted first: the URL is the capability, and an error slot is not where it is shown.
  const message = failure?.message ?? String(failure);
  return redactWebhookUrls(failure?.details ? `${message}: ${JSON.stringify(failure.details)}` : message);
}

/**
 * One validation issue as the sentence the editor's form uses.
 *
 * The extension writes `trigger[0]: trigger has none of action, attribute or state`; the dialog
 * shows that row as "Trigger 1" and never shows `[0]`. `humanise` already knows that vocabulary
 * and drops the engine's `config validation error:` prefix, so the path is humanised rather than
 * echoed. The engine's message usually repeats the path's own word, which reads as a stutter once
 * the path is humanised, so that repeat is dropped for a numbered row. A whole-collection issue
 * (`trigger: no triggers defined`) keeps the colon, because there the path is the subject.
 *
 * @param {{path?: string, message: string}} issue one entry of the extension's error list
 * @returns {string} one sentence, e.g. `Trigger 1 has none of action, attribute or state`
 */
function issueText(issue) {
  const path = humanise(issue.path);
  const message = humanise(issue.message);
  if (!path) return redactWebhookUrls(message);
  const label = `${path[0].toUpperCase()}${path.slice(1)}`;
  if (!/ \d+$/.test(label)) return redactWebhookUrls(`${label}: ${message}`);
  const word = label.split(' ')[0].toLowerCase();
  const rest = message.toLowerCase().startsWith(`${word} `) ? message.slice(word.length + 1) : message;
  return redactWebhookUrls(`${label} ${rest}`);
}

/**
 * Save a definition, refusing rather than overwriting.
 *
 * A create whose name is already taken is refused before any write. The write then carries the hash
 * the rows were built from, and a create carries an empty one: the extension only checks a hash when
 * a non-empty string is supplied, so a name that appears between the check and the write makes it
 * refuse, and that refusal is reported as the duplicate it is. A create for an unused name is
 * unaffected, because the extension skips the check when there is no current definition.
 *
 * An edit needs no read of its own: the hash it carries is enough for the extension to refuse both a
 * version that moved and a name that was deleted, and the two refusals carry different sentences.
 * No branch throws: a request that fails is a sentence in `error`, so the dialog can stay open with
 * the edit in it.
 *
 * @param {object} input the save to perform
 * @param {object} input.api the console's request layer
 * @param {boolean} input.creating whether this save creates an automation or replaces one
 * @param {string} input.target the name to save under
 * @param {Record<string, unknown>} input.next the definition the editor built
 * @param {string|undefined} input.seededHash the hash the editor's rows were built from
 * @param {string|undefined} input.currentHash the hash the page holds
 * @param {Array<string|{name: string}>} [input.names] the automations the console already lists;
 *   read from `api.list()` when absent
 * @returns {Promise<{ok: boolean, conflict: boolean, duplicate: boolean, error: string|undefined}>}
 *   `ok` when the write went through, `conflict` when the rows are stale, `duplicate` when the name
 *   is taken, and `error` the message to show
 */
export async function saveDefinition({ api, creating, target, next, seededHash, currentHash, names }) {
  if (!saveAllowed({ creating, seededHash, currentHash })) return refused({ conflict: true, error: CONFLICT_MESSAGE });

  if (creating) {
    let known = names;
    if (known === undefined) {
      try {
        known = await api.list();
      } catch (failure) {
        // Without the list the name cannot be checked, and an unchecked create is the overwrite this
        // function exists to prevent.
        return refused({ error: failureText(failure) });
      }
    }
    if (createConflicts({ creating, target, names: known })) {
      return refused({ duplicate: true, error: duplicateMessage(target) });
    }
  }

  // The check is a request of its own, and it fails like any other: a timeout, a 5xx or a dropped
  // connection used to reject straight out of this function, past the dialog's `try … finally`,
  // leaving the person with Save disabled and nothing on screen.
  let validation;
  try {
    validation = await api.validate(next, target);
  } catch (failure) {
    return refused({ error: failureText(failure) });
  }
  if (!validation?.valid) {
    // A verdict with no readable issues still has to be a sentence, not an empty "Could not save: .".
    const issues = Array.isArray(validation?.errors) ? validation.errors : [];
    const detail = issues.map(issueText).join('; ');
    return refused({ error: detail ? `Could not save: ${detail}.` : 'Could not save: the extension refused the definition without saying why.' });
  }

  try {
    await api.save(target, next, creating ? '' : currentHash);
  } catch (failure) {
    // The extension answers a stale hash with this message and no error code. On a create that means
    // the name was taken while the editor was open; on an edit it means the definition moved.
    if (/changed since it was read/.test(failure.message ?? '')) {
      return creating
        ? refused({ duplicate: true, error: duplicateMessage(target) })
        : refused({ conflict: true, error: CONFLICT_MESSAGE });
    }
    // An edit whose name is gone is refused rather than recreated, so the delete stands.
    if (/automation was deleted/.test(failure.message ?? '')) return refused({ error: deletedMessage(target) });
    return refused({ error: failureText(failure) });
  }

  return { ok: true, conflict: false, duplicate: false, error: undefined };
}

/**
 * Recover from a conflict along the choice the person made.
 *
 * Both choices re-read the automation, because the hash on disk is the one thing neither can do
 * without: the page holds a stale hash, so a second save under it is refused by the extension
 * whatever the person intended. They differ in what comes back.
 *
 * `keep` returns the hash alone. The editor's rows stay exactly as they are, adopt that hash, and
 * the next save carries it, which replaces the version on disk. Returning the definition too would
 * invite a caller to reseed from it and lose the edit it just promised to keep, so it is left out.
 *
 * `load` returns the definition as well, and the caller reseeds from it: the disk version is what
 * the person asked to see, and their edit goes away on purpose.
 *
 * @param {'keep'|'load'} choice which of the two honest choices the person made
 * @param {{api: object, target: string}} input the console's request layer and the automation name
 * @returns {Promise<{hash: string, definition: Record<string, unknown>|undefined, reseed: boolean}>}
 *   the hash now on disk, the definition only for `load`, and whether the caller must reseed
 */
export async function resolveConflict(choice, { api, target }) {
  if (choice !== 'keep' && choice !== 'load') throw new Error(`unknown conflict choice: ${choice}`);
  const body = await api.read(target);
  if (choice === 'load') return { hash: body.hash, definition: body.definition, reseed: true };
  return { hash: body.hash, definition: undefined, reseed: false };
}
