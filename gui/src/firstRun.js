// The first visit to the console opens with one orientation paragraph above the register, and the
// paragraph stays gone once it has been dismissed. "Gone" is remembered per browser, so a second
// load does not re-teach someone what they just read.
//
// Where the flag is kept, and why that place is safe: the browser's own local storage, under a key
// of this console's own. It holds one word, never leaves the device, is never sent to the extension
// or the broker, and is the same store the theme choice already uses. A browser that refuses storage
// (a locked-down profile, a private window that throws) is not a broken console: the paragraph
// simply appears again on the next load, which costs one read and nothing else.
//
// The rule lives in this module rather than in the component so it can be tested without a DOM,
// which is how the rest of the console's behaviour is tested too.

/** Where the browser keeps "this person has already read the introduction". */
export const FIRST_RUN_STORAGE_KEY = 'z2auto.firstRunSeen';

/** The value that marks the introduction as read. */
const SEEN = 'seen';

/**
 * The browser's local storage, or undefined where reading the property itself throws — a browser
 * with storage blocked refuses at the getter, not at `getItem`.
 *
 * @returns {Storage|undefined} local storage, when it can be reached
 */
export function storageOrUndefined() {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Whether the introduction has already been dismissed in this browser.
 *
 * @param {{getItem: (key: string) => string|null}|undefined} storage local storage, when there is one
 * @returns {boolean} whether the introduction stays hidden
 */
export function readFirstRunSeen(storage) {
  if (!storage) return false;
  try {
    return storage.getItem(FIRST_RUN_STORAGE_KEY) === SEEN;
  } catch {
    // A refused read is the same as never having dismissed it: the paragraph shows again.
    return false;
  }
}

/**
 * Remember that the introduction was dismissed.
 *
 * @param {{setItem: (key: string, value: string) => void}|undefined} storage local storage, when there is one
 * @returns {void}
 */
export function storeFirstRunSeen(storage) {
  if (!storage) return;
  try {
    storage.setItem(FIRST_RUN_STORAGE_KEY, SEEN);
  } catch {
    // A refused write hides the paragraph for this page only; the next load shows it again.
  }
}
