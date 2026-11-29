// View logic for the discovery panel, kept out of the component so it can be tested without a DOM.
// Everything here answers one question: what may the console honestly say about z2m right now.

/**
 * What the permit-join pill may claim.
 *
 * The pill carries two answers. `label` is what a person reads and what changes every second;
 * `state` is the same fact without the seconds, so a live region can announce the change of state
 * once instead of speaking the countdown on every tick.
 *
 * @param {any} discovery discovery model from the backend
 * @param {number} now current time in milliseconds
 * @returns {{known: boolean, active: boolean, end: number|null, label: string, state: string}} the pill state
 */
export function permitStatus(discovery, now = Date.now()) {
  const permit = discovery?.permit_join;
  if (!permit || permit.stale === true) {
    return { known: false, active: false, end: null, label: 'unknown', state: 'Pairing window state unknown.' };
  }
  if (permit.active !== true) {
    return { known: true, active: false, end: null, label: 'closed', state: 'Pairing window closed.' };
  }
  if (typeof permit.end !== 'number') {
    return { known: true, active: true, end: null, label: 'open', state: 'Pairing window open.' };
  }
  if (permit.end <= now) {
    // z2m has not republished `permit_join:false` yet, but the window it reported has ended, so it
    // can no longer accept a device. Saying "open" here also kept Close enabled and Open disabled
    // for a window that is behind the clock.
    return {
      known: true,
      active: false,
      end: permit.end,
      label: 'expired',
      state: "Pairing window's end has passed; Zigbee2MQTT has not confirmed it closed.",
    };
  }
  if (permit.requested === true) {
    // Asked for, not confirmed: the pill says so instead of counting down a window z2m never reported.
    return {
      known: true,
      active: true,
      end: permit.end,
      label: 'requested',
      state: 'Pairing window requested. Waiting for Zigbee2MQTT to confirm.',
    };
  }
  const seconds = Math.max(0, Math.ceil((permit.end - now) / 1000));
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return {
    known: true,
    active: true,
    end: permit.end,
    label: `${minutes}:${String(rest).padStart(2, '0')} left`,
    state: 'Pairing window open.',
  };
}

/**
 * How long the console shows a window it asked for but z2m has not confirmed. The HTTP answer and
 * z2m's `bridge/info` republish are separate messages, so the pill needs a moment of "requested";
 * past this the retained info is the only truth, so a forged or lost success cannot hold it open.
 */
export const PERMIT_REQUEST_GRACE_MS = 8000;

/**
 * The window the console just asked for, shown as "requested" until z2m's own `bridge/info`
 * republish arrives or the grace runs out. Without it the pill would still say "closed" right
 * after a successful open.
 *
 * @param {number} time seconds requested
 * @param {number} now current time in milliseconds
 * @returns {{active: boolean, end: number|null}} the optimistic window
 */
export function optimisticPermit(time, now = Date.now()) {
  return { active: time > 0, end: time > 0 ? now + time * 1000 : null, requestedAt: now };
}

/**
 * Drop the optimistic window once the model agrees with it, as soon as the model stops being
 * trustworthy, or when the grace has passed and the model still disagrees.
 *
 * @param {{active: boolean, end: number|null, requestedAt?: number}|undefined} optimistic the assumed window
 * @param {any} permit `permit_join` from the discovery model
 * @param {number} [now] current time in milliseconds
 * @returns {{active: boolean, end: number|null, requestedAt?: number}|undefined} what to keep
 */
export function reconcilePermit(optimistic, permit, now = Date.now()) {
  if (!optimistic) return undefined;
  if (!permit || permit.stale === true) return undefined;
  if (permit.active === optimistic.active) return undefined;
  const requestedAt = optimistic.requestedAt ?? now;
  return now - requestedAt >= PERMIT_REQUEST_GRACE_MS ? undefined : optimistic;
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

/**
 * The automations whose published `entities` name this device.
 *
 * The match is exact, never a prefix or a substring: a device called `Hall` must not be listed
 * against an automation that only reads `Hall motion`. The list is empty when no automation
 * references the device, which the panel says out loud rather than leaving the row blank.
 *
 * An automation the extension refused at load is left out: it never ran, so it reached no device.
 * A rule refused for a duplicated name would otherwise be listed as using both cards, telling a
 * person it runs on a bulb it never touched.
 *
 * @param {Array<{name?: string, entities?: unknown[], load_error?: unknown}>} automations the automation summaries the shell holds
 * @param {unknown} deviceName the device's friendly name
 * @returns {string[]} the names of the automations that reference it, in published order
 */
export function automationsUsing(automations, deviceName) {
  const target = typeof deviceName === 'string' ? deviceName : String(deviceName ?? '');
  if (target === '' || !Array.isArray(automations)) return [];
  const names = [];
  for (const automation of automations) {
    if (!automation || typeof automation.name !== 'string' || automation.name === '') continue;
    if (automation.load_error !== undefined) continue;
    if (!Array.isArray(automation.entities)) continue;
    if (automation.entities.some((entity) => String(entity) === target)) names.push(automation.name);
  }
  return names;
}

/**
 * How many members a group has, said in words a person reads: one lamp is `1 member`, none is
 * `0 members`. A raw count followed by a fixed plural reads like a machine wrote it.
 *
 * @param {number} count number of members
 * @returns {string} the count with its unit
 */
export function memberCount(count) {
  const total = Number.isFinite(count) ? count : 0;
  return `${total} member${total === 1 ? '' : 's'}`;
}

/**
 * The bridge topic a rejection came from, in words: `bridge/devices` is the devices payload. The
 * banner names what could not be read, never the raw MQTT topic twice.
 *
 * @param {string|undefined} topic the MQTT topic the payload arrived on
 * @returns {string} the payload name, or `data` when the topic says nothing
 */
export function rejectionSubject(topic) {
  const segment = String(topic ?? '')
    .split('/')
    .filter(Boolean)
    .pop();
  return segment || 'data';
}
