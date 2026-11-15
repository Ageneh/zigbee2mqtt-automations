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
 * @param {string} kind trigger kind as the extension reports it
 * @returns {string} human label
 */
export function kindLabel(kind) {
  if (kind === 'suncalc') return 'sun';
  if (kind === 'time') return 'time';
  return 'event';
}

/**
 * @param {unknown} value anything a definition holds
 * @returns {string} compact JSON
 */
export function compact(value) {
  return JSON.stringify(value);
}
