// One vocabulary for time and for engine text.
//
// The console shows the same moment in four places, and each one wants a different shape: a table
// cell wants a clock time, a tooltip wants the full absolute stamp, a feed row wants "12 min ago".
// The extension writes log syntax (`#entity#`, `action[0]`, `payload_off`) into messages that reach
// the screen; normalising it here means every screen says it the same way.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// A name or a log line comes from the engine, so it can carry anything. Only two kinds of character
// are dangerous to render: the C0/C1 controls (NUL and DEL included), which are invisible and can
// hide the rest of a name, and the bidi embeddings, overrides and isolates, which reorder what
// follows them so a name reads as a different one. Everything a person may legitimately type stays:
// the zero-width joiner and non-joiner, the left-to-right, right-to-left and Arabic letter marks,
// and the soft hyphen. Replacing those would rewrite an Arabic, Hebrew or emoji name instead of
// making it safe. What is replaced gets a visible placeholder; the raw value stays the one every
// request carries.
const UNSAFE_DISPLAY = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;

export const DISPLAY_PLACEHOLDER = '\ufffd';

/**
 * Text as a person should see it: engine-supplied strings with the control and bidi characters that
 * could hide or reorder it replaced by a visible placeholder.
 *
 * @param {unknown} text text as the engine wrote it
 * @returns {string} the same text, safe to render
 */
export function displayText(text) {
  if (text === undefined || text === null) return '';
  return String(text).replace(UNSAFE_DISPLAY, DISPLAY_PLACEHOLDER);
}

// The shape a clock trigger is written in: `HH:MM`, with seconds when the engine's own key has
// them (`07:30:00`).
const CLOCK_TIME = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/;

// The zone a time is shown in, when the browser can name it. Read once: the zone does not change
// while a page is open, and a render should not pay for the lookup.
let cachedZone;

/**
 * A timestamp the console shows: the clock time when it is today, otherwise the date and time.
 *
 * @param {string|undefined} iso ISO timestamp
 * @returns {string} display text, or an em dash when there is nothing to show
 */
export function formatTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay ? date.toLocaleTimeString() : date.toLocaleString();
}

/**
 * How long ago or how far ahead a timestamp is, in the coarsest unit that still reads.
 *
 * @param {string|undefined} iso ISO timestamp
 * @param {number} [now] current time in epoch milliseconds
 * @returns {string} display text, or an em dash when there is nothing to show
 */
export function relative(iso, now = Date.now()) {
  if (!iso) return '—';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '—';
  const delta = then - now;
  const distance = Math.abs(delta);
  const future = delta > 0;
  if (distance < MINUTE) return 'just now';
  if (distance < HOUR) {
    const minutes = Math.round(distance / MINUTE);
    return future ? `in ${minutes} min` : `${minutes} min ago`;
  }
  if (distance < 22 * HOUR) {
    const hours = Math.round(distance / HOUR);
    return future ? `in ${hours} h` : `${hours} h ago`;
  }
  if (distance < 48 * HOUR) return future ? 'tomorrow' : 'yesterday';
  return new Date(then).toLocaleDateString();
}

/**
 * The time of day, for a log line where the date is implied by the surrounding list.
 *
 * @param {string|undefined} iso ISO timestamp
 * @returns {string} `HH:MM`, or an em dash when there is nothing to show
 */
export function clock(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * The next moment a clock trigger fires, computed in the local calendar rather than by adding
 * milliseconds to a stamp.
 *
 * A day is not always 24 hours: on the two days a year the clock moves it is 23 or 25. Adding
 * `86_400_000` to today's 02:30 therefore lands at 03:30 or 01:30 tomorrow, and the console showed
 * a time the engine would not honour. The engine re-derives the wall time every midnight, so the
 * console has to do the same: set the clock on today's date, and when that has passed, advance the
 * calendar date and set the clock again.
 *
 * Setting the clock on a date the hour is missing or repeated is also how the engine resolves it —
 * `02:30` on the spring-forward day normalises to `03:30`, and on the autumn day it is the first
 * `02:30` — so the two agree on the day the clock moves as well as on every other.
 *
 * @param {string|undefined} time the trigger's clock time, `HH:MM` or `HH:MM:SS`
 * @param {number} [now] the instant to compute from, in epoch milliseconds
 * @returns {Date|undefined} the next occurrence, or undefined when the text is not a clock time
 */
export function nextOccurrence(time, now = Date.now()) {
  const match = CLOCK_TIME.exec(String(time ?? '').trim());
  if (!match) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const seconds = Number(match[3] ?? 0);
  if (hours > 23 || minutes > 59 || seconds > 59) return undefined;
  const today = new Date(now);
  today.setHours(hours, minutes, seconds, 0);
  if (today.getTime() > now) return today;
  // Advance the date first, then set the clock: the offset of the target day is what the setter
  // resolves against, so 02:30 tomorrow is 02:30 tomorrow whatever the offset.
  const next = new Date(now);
  next.setDate(next.getDate() + 1);
  next.setHours(hours, minutes, seconds, 0);
  return next;
}

/**
 * The next fire of a trigger the console holds the definition for, or undefined when it cannot
 * say: a sun event's time comes from the extension, and an event trigger has none at all.
 *
 * @param {Record<string, any>|undefined} trigger the trigger as the definition has it
 * @param {number} [now] the instant to compute from, in epoch milliseconds
 * @returns {Date|undefined} the next occurrence, when the trigger is a clock time
 */
export function nextFireOf(trigger, now = Date.now()) {
  if (!trigger || typeof trigger !== 'object') return undefined;
  return nextOccurrence(trigger.time, now);
}

/**
 * The name of the zone times are rendered in, so a screen can say which clock it is reading. The
 * console renders in the browser's zone; the instant is the extension's, the words are the
 * viewer's.
 *
 * @returns {string} an IANA zone name such as `Europe/Berlin`, or an empty string when unknown
 */
export function zoneLabel() {
  if (cachedZone === undefined) {
    try {
      cachedZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
    } catch {
      cachedZone = '';
    }
  }
  return cachedZone;
}

/**
 * Resolve the ids a device list knows to friendly names.
 *
 * @param {Array<{friendly_name?: string, ieee_address?: string}>} devices discovery devices
 * @returns {Map<string, string>} lower-cased id to friendly name
 */
function deviceNames(devices) {
  const names = new Map();
  for (const device of devices ?? []) {
    if (!device || typeof device.friendly_name !== 'string') continue;
    names.set(device.friendly_name.toLowerCase(), device.friendly_name);
    if (typeof device.ieee_address === 'string') names.set(device.ieee_address.toLowerCase(), device.friendly_name);
  }
  return names;
}

/**
 * Rewrite extension text for a person: `#entity#` becomes a quoted name, `action[0]` becomes
 * "Action 1", and the engine's snake-case keys become words.
 *
 * @param {string|undefined} text text as the extension wrote it
 * @param {{devices?: Array<{friendly_name?: string, ieee_address?: string}>}} [options] known devices
 * @returns {string} the same text, readable
 */
export function humanise(text, { devices = [] } = {}) {
  if (typeof text !== 'string' || text.length === 0) return '';
  const names = deviceNames(devices);
  const quoted = text.replace(/#([^#]+)#/g, (_, inner) => {
    const name = names.get(inner.trim().toLowerCase());
    return `“${name ?? inner}”`;
  });
  const numbered = quoted.replace(/\b(trigger|condition|action)\[(\d+)\]/g, (_, word, index) => {
    return `${word[0].toUpperCase()}${word.slice(1)} ${Number(index) + 1}`;
  });
  const unSnaked = numbered.replace(/\b([a-z][a-z0-9]*)_([a-z0-9_]+)\b/g, (_, head, tail) => `${head} ${tail.replace(/_/g, ' ')}`);
  return displayText(unSnaked.replace(/^config validation error:\s*/, ''));
}

/**
 * @param {string} kind trigger kind as the extension reports it
 * @returns {string} human label
 */
export function kindLabel(kind) {
  if (kind === 'suncalc') return 'sun';
  if (kind === 'time') return 'time';
  return 'event';
}
