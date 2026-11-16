import { createConflicts, saveAllowed } from './editorState.js';

// The save path is the only place a person can lose an automation they built months ago, so it is
// kept out of the component and written as one decision function: it either refuses before writing,
// or it writes exactly once. Every branch returns the same four keys, so the caller maps one shape.

const CONFLICT = 'the definition changed on disk; review it and save again';

/**
 * @param {string} name the name the create wanted
 * @returns {string} the refusal shown in the editor's error slot
 */
export function duplicateMessage(name) {
  return `An automation called “${name}” already exists. Close this and open it to change it.`;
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
  return failure.details ? `${failure.message}: ${JSON.stringify(failure.details)}` : failure.message;
}

/**
 * Save a definition, refusing rather than overwriting.
 *
 * A create whose name is already taken is refused before any write. The write then carries the hash
 * the rows were built from, and a create carries an empty one: the extension only checks a hash when
 * a string is supplied, so a name that appears between the check and the write makes it refuse, and
 * that refusal is reported as the duplicate it is. A create for an unused name is unaffected,
 * because the extension skips the check when there is no current definition.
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
  if (!saveAllowed({ creating, seededHash, currentHash })) return refused({ conflict: true, error: CONFLICT });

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

  const validation = await api.validate(next, target);
  if (!validation.valid) {
    return refused({
      error: `validation failed: ${validation.errors.map((issue) => `${issue.path || 'definition'}: ${issue.message}`).join('; ')}`,
    });
  }

  try {
    await api.save(target, next, creating ? '' : currentHash);
  } catch (failure) {
    // The extension answers a stale hash with this message and no error code. On a create that means
    // the name was taken while the editor was open; on an edit it means the definition moved.
    if (/changed since it was read/.test(failure.message ?? '')) {
      return creating
        ? refused({ duplicate: true, error: duplicateMessage(target) })
        : refused({ conflict: true, error: CONFLICT });
    }
    return refused({ error: failureText(failure) });
  }

  return { ok: true, conflict: false, duplicate: false, error: undefined };
}
