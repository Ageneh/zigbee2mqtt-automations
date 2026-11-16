// View logic for the discovery panel, kept out of the component so it can be tested without a DOM.
// Everything here answers one question: what may the console honestly say about z2m right now.

/**
 * What the permit-join pill may claim.
 *
 * @param {any} discovery discovery model from the backend
 * @param {number} now current time in milliseconds
 * @returns {{known: boolean, active: boolean, end: number|null, label: string}} the pill state
 */
export function permitStatus(discovery, now = Date.now()) {
  const permit = discovery?.permit_join;
  if (!permit || permit.stale === true) {
    return { known: false, active: false, end: null, label: 'unknown — z2m offline' };
  }
  if (permit.active !== true) {
    return { known: true, active: false, end: null, label: 'closed' };
  }
  if (typeof permit.end !== 'number') {
    return { known: true, active: true, end: null, label: 'open' };
  }
  const seconds = Math.max(0, Math.ceil((permit.end - now) / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return { known: true, active: true, end: permit.end, label: `${minutes}:${String(rest).padStart(2, '0')} left` };
}
