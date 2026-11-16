// One vocabulary for time and for engine text.
//
// The console shows the same moment in four places, and each one wants a different shape: a table
// cell wants a clock time, a tooltip wants the full absolute stamp, a feed row wants "12 min ago".
// The extension writes log syntax (`#entity#`, `action[0]`, `payload_off`) into messages that reach
// the screen; normalising it here means every screen says it the same way.

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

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
  return unSnaked.replace(/^config validation error:\s*/, '');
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
