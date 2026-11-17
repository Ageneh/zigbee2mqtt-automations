// Describe an automation entry in words, so no screen has to print JSON.
//
// Each entry becomes an identifier (the entity or scene, which the caller renders in mono) plus
// ordered parts in the reader's vocabulary: `brightness 180`, `is not “OFF”`, `for at least 30 s`.
// The caller decides how to lay the parts out; this module decides what they say.

import { SUN_CALC_VALUES, sunCalcLabel } from './definitionModel.js';
import { displayText, formatTime, humanise } from './format.js';

/**
 * The ids a device list knows, and the names it knows them by.
 *
 * The same lookup `humanise` does: a discovery device answers to its friendly name and to its IEEE
 * address, both case-insensitively, so an entry that names `0x00158d0002f19c44` and an entry that
 * names the lamp agree. An id no device claims is absent from the map rather than mapped to a
 * guess.
 *
 * @param {Array<{friendly_name?: string, ieee_address?: string}>} devices discovery devices
 * @returns {Map<string, string>} lower-cased id to friendly name
 */
function namesByDevice(devices) {
  const names = new Map();
  for (const device of devices ?? []) {
    if (!device || typeof device.friendly_name !== 'string') continue;
    names.set(device.friendly_name.toLowerCase(), device.friendly_name);
    if (typeof device.ieee_address === 'string') {
      names.set(device.ieee_address.toLowerCase(), device.friendly_name);
    }
  }
  return names;
}

/**
 * The entity or scene an entry is about, named where a device is known.
 *
 * @param {unknown} entity one id or a list of ids
 * @param {Map<string, string>} [names] lower-cased id to friendly name; absent means no names known
 * @returns {string} the identifier, or an empty string when the entry names none
 */
function identifierOf(entity, names = new Map()) {
  const one = (id) => {
    const raw = String(id);
    return displayText(names.get(raw.trim().toLowerCase()) ?? raw);
  };
  if (Array.isArray(entity)) return entity.map(one).join(', ');
  if (entity === undefined || entity === null) return '';
  return one(entity);
}

/**
 * The words for a trigger's action.
 *
 * `on`, `off` and `turn_on`/`turn_off` are turn actions and read as such; `toggle` is its own
 * verb; anything else — a motion sensor reporting `occupancy` — is a value, not a turn, and is
 * printed as it is rather than forced into a sentence that does not fit it.
 *
 * @param {string} action the action as the definition has it
 * @returns {string} the phrase a person reads
 */
function actionPhrase(action) {
  if (action === 'on' || action === 'off') return `turn ${action}`;
  if (action.startsWith('turn_')) return `turn ${action.slice('turn_'.length)}`;
  return action;
}

/**
 * @param {unknown} value a payload value
 * @returns {string} the value as a person reads it
 */
function valueText(value) {
  if (typeof value === 'string') return displayText(value);
  if (value === null) return 'null';
  return displayText(String(value));
}

/**
 * @param {unknown} payload an action payload
 * @param {string} [prefix] prepended to each key, for the payload sent when the action turns off
 * @returns {Array<{key: string, value: string}>} parts in payload order
 */
function payloadParts(payload, prefix = '') {
  // A preset payload is a bare string (`turn_on`, `turn_off`, `toggle`), not an object: it names
  // what the action does, so it reads as the same verb a trigger's action does.
  if (typeof payload === 'string') {
    const value = actionPhrase(payload);
    return value ? [{ key: `${prefix}action`, value }] : [];
  }
  if (!payload || typeof payload !== 'object') return [];
  return Object.entries(payload).map(([key, value]) => ({ key: `${prefix}${key}`, value: valueText(value) }));
}

/**
 * The kind a trigger listens for, from the trigger's own fields.
 *
 * A definition's trigger never carries `kind`; it carries `time`, and the fourteen suncalc values
 * are the ones the engine reads as sun events. An event summary from the extension does carry
 * `kind`, so that wins when it is there.
 *
 * @param {Record<string, any>} trigger trigger as the extension or a definition has it
 * @returns {'event'|'time'|'suncalc'} the kind the trigger listens for
 */
function triggerKind(trigger) {
  if (trigger.kind === 'time' || trigger.kind === 'suncalc') return trigger.kind;
  const time = trigger.time;
  if (time === undefined || time === null || String(time).trim() === '') return 'event';
  return SUN_CALC_VALUES.includes(String(time).trim()) ? 'suncalc' : 'time';
}

/**
 * A sun event in the reader's words: `sunset` stays `sunset`, `sunriseEnd` reads `sunrise end`.
 *
 * @param {unknown} time the trigger's `time`
 * @returns {string} the event, in the words the editor lists it under
 */
function sunEventText(time) {
  const label = sunCalcLabel(String(time).trim());
  return label.charAt(0).toLowerCase() + label.slice(1);
}

// The four seasons, by the month that starts them. Only used to say which part of the year a sun
// event is missing in, so the northern-hemisphere reading is the one worth having: the console
// cannot know the hemisphere from a definition, and the two places that matter in practice are the
// ordinary home and a holiday house, both north.
const SEASON_BY_MONTH = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer', 'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

/**
 * Where a sun trigger is pointed, as a person reads coordinates.
 *
 * @param {Record<string, any>} trigger a suncalc trigger
 * @returns {string} `latitude, longitude`, or a phrase when the definition names none
 */
function placeText(trigger) {
  const latitude = trigger.latitude;
  const longitude = trigger.longitude;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return 'this place';
  return `${latitude}, ${longitude}`;
}

/**
 * Why a sun trigger has no next fire: the event does not happen at that place in that season.
 *
 * A sun event that does not occur — `night` in a Berlin summer, `sunset` in a polar summer —
 * comes back from the extension as `Invalid Date`, the trigger never arms, and the console showed
 * an active automation with a blank next fire and no reason. This names the event, the place and
 * the season, so a person can tell a broken automation from one waiting for the sun to come back.
 *
 * @param {Record<string, any>|undefined} trigger the trigger as the definition has it
 * @param {number} [now] the instant the season is read from, in epoch milliseconds
 * @returns {string|undefined} the sentence, or undefined when the trigger is not a sun event
 */
export function sunEventUnavailable(trigger, now = Date.now()) {
  if (!trigger || typeof trigger !== 'object' || triggerKind(trigger) !== 'suncalc') return undefined;
  const season = SEASON_BY_MONTH[new Date(now).getMonth()];
  return `The sun does not reach “${sunEventText(trigger.time)}” at ${placeText(trigger)} in ${season}, so this trigger cannot fire until it occurs again.`;
}

/**
 * Describe an automation's trigger.
 *
 * Accepts both shapes the console holds: the definition's own trigger (entity plus the event
 * fields) and the summary the extension records on a `triggered` event (`{kind, time}`).
 *
 * @param {Record<string, any>|undefined} trigger trigger as the extension or a definition has it
 * @param {{devices?: Array<{friendly_name?: string, ieee_address?: string}>}} [options] known devices
 * @returns {{identifier: string, parts: Array<{key: string, value: string}>}} the described trigger
 */
export function describeTrigger(trigger, { devices = [] } = {}) {
  if (!trigger || typeof trigger !== 'object') return { identifier: '', parts: [] };
  const kind = triggerKind(trigger);
  if (kind === 'suncalc') {
    return { identifier: '', parts: [{ key: 'at', value: sunEventText(trigger.time) }] };
  }
  if (kind === 'time') {
    return { identifier: '', parts: [{ key: 'at', value: valueText(trigger.time) }] };
  }
  const parts = [];
  if (trigger.action !== undefined) {
    parts.push({ key: 'action', value: actionPhrase(valueText(trigger.action)) });
  }
  if (trigger.state !== undefined) parts.push({ key: 'state', value: `“${valueText(trigger.state)}”` });
  if (trigger.attribute !== undefined) parts.push({ key: 'attribute', value: valueText(trigger.attribute) });
  if (trigger.equal !== undefined) parts.push({ key: 'is', value: `“${valueText(trigger.equal)}”` });
  if (trigger.not_equal !== undefined) parts.push({ key: 'is not', value: `“${valueText(trigger.not_equal)}”` });
  if (trigger.above !== undefined) parts.push({ key: 'above', value: valueText(trigger.above) });
  if (trigger.below !== undefined) parts.push({ key: 'below', value: valueText(trigger.below) });
  if (trigger.for !== undefined) parts.push({ key: 'for', value: `at least ${valueText(trigger.for)} s` });
  return { identifier: identifierOf(trigger.entity, namesByDevice(devices)), parts };
}

/**
 * Describe an automation's condition.
 *
 * @param {Record<string, any>|undefined} condition condition as the definition has it
 * @param {{devices?: Array<{friendly_name?: string, ieee_address?: string}>}} [options] known devices
 * @returns {{identifier: string, parts: Array<{key: string, value: string}>}} the described condition
 */
export function describeCondition(condition, { devices = [] } = {}) {
  if (!condition || typeof condition !== 'object') return { identifier: '', parts: [] };
  const parts = [];
  if (condition.attribute !== undefined) parts.push({ key: 'attribute', value: valueText(condition.attribute) });
  if (condition.state !== undefined) parts.push({ key: 'is', value: `“${valueText(condition.state)}”` });
  if (condition.equal !== undefined) parts.push({ key: 'equals', value: `“${valueText(condition.equal)}”` });
  if (condition.not_equal !== undefined) parts.push({ key: 'is not', value: `“${valueText(condition.not_equal)}”` });
  if (condition.above !== undefined) parts.push({ key: 'above', value: valueText(condition.above) });
  if (condition.below !== undefined) parts.push({ key: 'below', value: valueText(condition.below) });
  if (condition.after !== undefined) parts.push({ key: 'after', value: valueText(condition.after) });
  if (condition.before !== undefined) parts.push({ key: 'before', value: valueText(condition.before) });
  if (condition.between !== undefined) parts.push({ key: 'between', value: valueText(condition.between) });
  if (Array.isArray(condition.weekday) && condition.weekday.length > 0) {
    parts.push({ key: 'on', value: condition.weekday.map(String).join(', ') });
  }
  return { identifier: identifierOf(condition.entity, namesByDevice(devices)), parts };
}

/**
 * Describe an automation's action.
 *
 * A scene action names a scene and has nothing else to say. An entity action carries its payload,
 * the payload it sends when it turns off, and how long it waits first.
 *
 * @param {Record<string, any>|undefined} action action as the definition or a run record has it
 * @returns {{identifier: string, parts: Array<{key: string, value: string}>}} the described action
 */
export function describeAction(action) {
  if (!action || typeof action !== 'object') return { identifier: '', parts: [] };
  if (action.entity === undefined && action.payload === undefined && action.scene !== undefined) {
    return { identifier: valueText(action.scene), parts: [] };
  }
  const parts = [
    ...payloadParts(action.payload),
    ...payloadParts(action.payload_off, 'off '),
  ];
  if (action.turn_off_after !== undefined) {
    parts.push({ key: 'turn off after', value: `${valueText(action.turn_off_after)} s` });
  }
  return { identifier: identifierOf(action.entity ?? action.scene), parts };
}

/**
 * Render a described entry as one line.
 *
 * @param {{identifier: string, parts: Array<{key: string, value: string}>}} described a described entry
 * @returns {string} identifier, then the parts, joined for reading
 */
function line(described) {
  const parts = described.parts.map((part) => `${part.key} ${part.value}`.trim()).join(', ');
  if (described.identifier && parts) return `${described.identifier} — ${parts}`;
  return described.identifier || parts;
}

/**
 * One evaluated condition of a `conditions_failed` event, in words.
 *
 * @param {{detail?: unknown}|undefined} condition the condition as the engine recorded it
 * @param {Array<{friendly_name?: string, ieee_address?: string}>} devices known devices
 * @returns {string} the condition described, or an empty string when the engine recorded no detail
 */
function conditionText(condition, devices) {
  const detail = condition?.detail;
  if (typeof detail !== 'string') return '';
  try {
    const parsed = JSON.parse(detail);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return line(describeCondition(parsed, { devices }));
    }
  } catch {
    // Not JSON: the detail is prose, so normalise it like any other engine text.
  }
  return humanise(detail, { devices });
}

/**
 * The most useful single line of an event record.
 *
 * @param {Record<string, any>|undefined} event one event as the extension records it
 * @param {{devices?: Array<{friendly_name?: string, ieee_address?: string}>, now?: number}} [options] known
 *   devices, and the instant "today" is judged against when the line names a time
 * @returns {string} one line, or an empty string when there is nothing to say
 */
export function describeEvent(event, { devices = [], now = Date.now() } = {}) {
  if (!event || typeof event !== 'object') return '';
  if (event.type === 'error') return humanise(event.error ?? '', { devices });
  if (event.type === 'ran') {
    const actions = Array.isArray(event.actions) ? event.actions : [];
    if (actions.length === 0) return 'nothing to do';
    return actions.map((action) => line(describeAction(action))).join('; ');
  }
  if (event.type === 'conditions_failed') {
    // The engine lists every condition it evaluated with its own `result`; the ones that said
    // false are why nothing ran. Naming the first listed one would blame a condition that held.
    const conditions = Array.isArray(event.conditions) ? event.conditions : [];
    const failed = conditions.filter((condition) => condition?.result === false);
    const blamed = failed.length > 0 ? failed : conditions.slice(0, 1);
    return blamed
      .map((condition) => {
        const said = conditionText(condition, devices);
        if (!said) return '';
        const number = Number.isInteger(condition.index) ? condition.index + 1 : conditions.indexOf(condition) + 1;
        return `Condition ${number} not met: ${said}`;
      })
      .filter(Boolean)
      .join('; ');
  }
  if (event.type === 'missed') {
    // The engine's `missed` event carries the trigger it skipped and the instant it was due.
    const trigger = event.trigger && typeof event.trigger === 'object' ? event.trigger : {};
    const due = typeof trigger.due_at === 'string' ? formatTime(trigger.due_at, now) : '';
    const what = trigger.time !== undefined ? `${trigger.kind ?? 'time'} ${valueText(trigger.time)}` : 'trigger';
    return `${what} was due${due ? ` at ${due}` : ''} and was skipped as missed; the action did not run`;
  }
  if (event.type === 'triggered') return line(describeTrigger(event.trigger, { devices }));
  return '';
}

/**
 * @param {string} type event type as the extension records it
 * @returns {string} the label a person reads
 */
export function eventTypeLabel(type) {
  if (type === 'triggered') return 'triggered';
  if (type === 'ran') return 'ran';
  if (type === 'conditions_failed') return 'conditions not met';
  if (type === 'error') return 'error';
  return type;
}
