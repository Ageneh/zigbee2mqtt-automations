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

/**
 * The window the console just asked for, shown until z2m's own `bridge/info` republish arrives. The
 * HTTP answer and that republish are separate messages, so without this the pill would still say
 * "closed" right after a successful open.
 *
 * @param {number} time seconds requested
 * @param {number} now current time in milliseconds
 * @returns {{active: boolean, end: number|null}} the optimistic window
 */
export function optimisticPermit(time, now = Date.now()) {
  return { active: time > 0, end: time > 0 ? now + time * 1000 : null };
}

/**
 * Drop the optimistic window once the model agrees with it, or as soon as the model stops being
 * trustworthy.
 *
 * @param {{active: boolean, end: number|null}|undefined} optimistic the assumed window
 * @param {any} permit `permit_join` from the discovery model
 * @returns {{active: boolean, end: number|null}|undefined} what to keep
 */
export function reconcilePermit(optimistic, permit) {
  if (!optimistic) return undefined;
  if (!permit || permit.stale === true) return undefined;
  return permit.active === optimistic.active ? undefined : optimistic;
}

/**
 * The scenes the panel may count and list: a scene without a name cannot be shown as a row.
 *
 * @param {any} discovery discovery model from the backend
 * @returns {Array<{id: number|null, name: string, source: string, owner: string|null}>} named scenes
 */
export function namedScenes(discovery) {
  return (discovery?.scenes ?? []).filter((scene) => typeof scene?.name === 'string' && scene.name.trim() !== '');
}
