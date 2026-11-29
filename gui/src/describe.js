// Describe an automation entry in words, so no screen has to print JSON.
//
// Each entry becomes an identifier (the entity or scene, which the caller renders in mono) plus
// ordered parts in the reader's vocabulary: `brightness 180`, `is not “OFF”`, `for at least 30 s`.
// The caller decides how to lay the parts out; this module decides what they say.

import { SUN_CALC_VALUES, sunCalcLabel } from './definitionModel.js';
import { displayText, durationText, engineSentence, formatTime, humanise } from './format.js';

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
 * What to say when a sun trigger has no published next fire and the summary gives no reason.
 *
 * The engine explains the common case itself: a sun event that does not happen on today's date
 * publishes `no_next_fire_reason`, and the next-fire view shows that sentence. This fallback is for a
 * payload that carries no reason (an older engine, or a state that lost the field). It names what it
 * knows: the event, the place, and that no reason came with the summary. It no longer claims the
 * extension never says why, and it no longer names a cause, a season or "does not reach", which was
 * untrue for a spent one-shot, for an event such as `nadir` that occurs every day, and for a southern
 * place where the season is the other one.
 *
 * @param {Record<string, any>|undefined} trigger the trigger as the definition has it
 * @returns {string|undefined} the sentence, or undefined when the trigger is not a sun event
 */
export function sunEventUnavailable(trigger) {
  if (!trigger || typeof trigger !== 'object' || triggerKind(trigger) !== 'suncalc') return undefined;
  return `The extension published no next fire for the “${sunEventText(trigger.time)}” trigger at ${placeText(trigger)} and no reason for it; the sun event may not occur there today.`;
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
    const parts = [{ key: 'at', value: valueText(trigger.time) }];
    // The engine says how late a trigger the clock carried past actually ran. Without this the
    // event feed renders a late fire as an ordinary one, and the only place the lateness showed was
    // the error column, which reads as a failure.
    const lateMs = Number(trigger.late_ms);
    const late = lateMs > 0 ? durationText(lateMs) : '';
    if (late !== '') parts.push({ key: '', value: `${late} late` });
    return { identifier: '', parts };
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

// The sun condition's words live with its field descriptors in `definitionModel.js`, because the
// editor builds its card from them. They are re-exported here so the module that describes a
// condition is still the one place a caller reads them from.
export {
  SUN_CONDITION_AFTER_LABEL,
  SUN_CONDITION_EVENTS,
  SUN_CONDITION_HELP,
  SUN_CONDITION_LABEL,
  SUN_CONDITION_OFFSET_LABEL,
} from './definitionModel.js';

/**
 * The moment a sun condition points at, in words.
 *
 * @param {unknown} sun the sun event the condition names
 * @param {unknown} offset signed minutes; negative is before the event
 * @returns {string} `sunset`, `30 minutes before sunset`
 */
function sunMomentText(sun, offset) {
  const event = sunEventText(sun);
  const minutes = Math.trunc(Number(offset));
  if (!Number.isFinite(minutes) || minutes === 0) return event;
  const count = Math.abs(minutes);
  return `${count} minute${count === 1 ? '' : 's'} ${minutes < 0 ? 'before' : 'after'} ${event}`;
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
  // A sun condition is described first: it also carries `after`, but as a true/false flag, and the
  // time branch below would read that flag as a clock time.
  if (condition.sun !== undefined && condition.sun !== null && String(condition.sun).trim() !== '') {
    const moment = sunMomentText(condition.sun, condition.offset);
    return { identifier: '', parts: [{ key: '', value: `${condition.after === false ? 'until' : 'from'} ${moment}` }] };
  }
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
 * A webhook URL as a screen may show it: the host and the first two path segments, then an ellipsis.
 *
 * A webhook id is a capability — anyone who reads it can fire that automation — so the console never
 * prints a full URL outside the editor field the person typed it in. Home Assistant's own address is
 * `http://<host>:8123/api/webhook/<id>`, so this keeps `homeassistant.local:8123/api/webhook/…`:
 * enough to tell two webhooks apart, and not enough to call either. Credentials in the URL, the query
 * string and the fragment are dropped with the rest of the path. A value that is not a URL becomes a
 * phrase, never the raw text.
 *
 * @param {unknown} url the webhook URL as the definition holds it
 * @returns {string} the redacted address
 */
export function webhookTarget(url) {
  let parsed;
  try {
    parsed = new URL(String(url).trim());
  } catch {
    return 'the webhook URL';
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return 'the webhook URL';
  const segments = parsed.pathname.split('/').filter(Boolean);
  const shown = segments.slice(0, 2).join('/');
  const path = shown === '' ? '' : `/${shown}${segments.length > 2 ? '/…' : ''}`;
  return `${parsed.host}${path}`;
}

// Any http(s) URL in text the engine wrote. The console redacts each one it is about to print, so a
// webhook URL the engine echoed back in a refusal never reaches a screen whole.
const URL_IN_TEXT = /https?:\/\/[^\s"'<>]+/gi;

/**
 * Redact every http(s) URL in a sentence the engine wrote.
 *
 * Used on validation and transport messages, where the engine may quote the value the person typed.
 * A webhook URL quoted whole would turn a refusal into a copy of the capability.
 *
 * @param {unknown} text text as the engine wrote it
 * @returns {string} the same text with each URL shown by its host and a cut path
 */
export function redactWebhookUrls(text) {
  if (typeof text !== 'string' || text === '') return '';
  return text.replace(URL_IN_TEXT, (match) => webhookTarget(match));
}

/**
 * Describe an automation's action.
 *
 * A scene action names a scene and has nothing else to say. An entity action carries its payload,
 * the payload it sends when it turns off, and how long it waits first. A webhook action names where
 * it calls, never the whole URL, and a run record says the request was sent without waiting.
 *
 * @param {Record<string, any>|undefined} action action as the definition or a run record has it
 * @param {{devices?: Array<{friendly_name?: string, ieee_address?: string}>}} [options] known devices
 * @returns {{identifier: string, parts: Array<{key: string, value: string}>}} the described action
 */
export function describeAction(action, { devices = [] } = {}) {
  if (!action || typeof action !== 'object') return { identifier: '', parts: [] };
  if (action.webhook !== undefined) return describeWebhookAction(action);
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
  return { identifier: identifierOf(action.entity ?? action.scene, namesByDevice(devices)), parts };
}

/**
 * A webhook action in the reader's words.
 *
 * The engine records a run entry as `{ webhook: 'requested' }` because the request is sent without
 * waiting for an answer; the definition carries the URL itself. Both shapes are described here, and
 * the URL is redacted before it becomes text.
 *
 * @param {Record<string, any>} action a webhook action, from a definition or a run record
 * @returns {{identifier: string, parts: Array<{key: string, value: string}>}} the described action
 */
function describeWebhookAction(action) {
  const raw = action.webhook;
  if (typeof raw !== 'string' || raw.trim() === '') {
    return { identifier: '', parts: [{ key: '', value: 'Home Assistant webhook' }] };
  }
  if (raw.trim() === 'requested') {
    // Fire-and-forget: the run reports the request was sent, not that Home Assistant acted on it.
    return { identifier: '', parts: [{ key: '', value: 'Home Assistant webhook requested; the run does not wait for an answer' }] };
  }
  const parts = payloadParts(action.payload);
  if (action.timeout !== undefined) parts.push({ key: 'waits up to', value: `${valueText(action.timeout)} s` });
  return { identifier: webhookTarget(raw), parts };
}

/**
 * The engine's own sentence for a webhook that did not answer, in the reader's words.
 *
 * The engine records `action[i]` and the outcome class; it never records the URL. This rewrites the
 * record into one householder sentence, so the wording does not depend on the engine's phrasing and
 * no URL the engine might have quoted survives it. `undefined` means the message is not a webhook
 * failure and must be shown as the engine wrote it.
 *
 * @param {string} message the message the engine recorded
 * @returns {string|undefined} the sentence, or undefined when the message is not a webhook failure
 */
export function webhookFailureText(message) {
  if (typeof message !== 'string' || !/webhook/i.test(message)) return undefined;
  const index = /action\[(\d+)\]/i.exec(message);
  const who = index === null ? '' : `Action ${Number(index[1]) + 1}: `;
  const status = /HTTP\s+(\d{3})/i.exec(message);
  const outcome = /timeout/i.test(message)
    ? ' (timeout)'
    : status !== null
      ? ` (HTTP ${status[1]})`
      : /refused|ECONNREFUSED|fetch failed/i.test(message)
        ? ' (refused)'
        : '';
  return `${who}the webhook did not answer${outcome}`;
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
 * Read the engine's own text format for an object: `{ weekday: [ 'fri' ], between: '20:00:00-06:00:00' }`.
 *
 * The engine logs a condition with its `stringify`, which is neither JSON nor a JavaScript literal
 * that `JSON.parse` takes: keys are bare, strings are single-quoted without escaping, and every
 * bracket has a space inside it. That string is what a `conditions_failed` event carries as
 * `detail`. The reader accepts exactly that shape and refuses anything else, so a prose message
 * never gets read as a condition.
 *
 * @param {string} text the engine's text for an object
 * @returns {Record<string, unknown>|undefined} the object, or undefined when the text is not that shape
 */
export function parseEngineObject(text) {
  let position = 0;
  const fail = () => {
    throw new SyntaxError('not an engine object');
  };
  const skipSpace = () => {
    while (position < text.length && /\s/.test(text[position])) position += 1;
  };
  const expect = (char) => {
    skipSpace();
    if (text[position] !== char) fail();
    position += 1;
  };
  const parseString = () => {
    // The engine does not escape a quote inside a string, so the string ends at the first quote
    // that is followed by what can follow a value.
    position += 1;
    const rest = text.slice(position);
    const close = rest.match(/'(?=\s*(?:,|\}|\]|$))/);
    if (!close) fail();
    const value = rest.slice(0, close.index);
    position += close.index + 1;
    return value;
  };
  const parseValue = () => {
    skipSpace();
    const char = text[position];
    if (char === "'") return parseString();
    if (char === '{') return parseObject();
    if (char === '[') return parseArray();
    const word = text.slice(position).match(/^[^\s,}\]]+/)?.[0];
    if (word === undefined) return fail();
    position += word.length;
    if (word === 'true') return true;
    if (word === 'false') return false;
    if (word === 'null') return null;
    if (word === 'undefined') return undefined;
    if (/^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(word)) return Number(word);
    return fail();
  };
  const parseArray = () => {
    expect('[');
    const items = [];
    skipSpace();
    if (text[position] === ']') {
      position += 1;
      return items;
    }
    for (;;) {
      items.push(parseValue());
      skipSpace();
      if (text[position] === ',') {
        position += 1;
        continue;
      }
      expect(']');
      return items;
    }
  };
  const parseObject = () => {
    expect('{');
    const result = {};
    skipSpace();
    if (text[position] === '}') {
      position += 1;
      return result;
    }
    for (;;) {
      skipSpace();
      const key = text.slice(position).match(/^[A-Za-z_$][\w$.-]*/)?.[0];
      if (key === undefined) fail();
      position += key.length;
      expect(':');
      result[key] = parseValue();
      skipSpace();
      if (text[position] === ',') {
        position += 1;
        continue;
      }
      expect('}');
      return result;
    }
  };
  try {
    skipSpace();
    if (text[position] !== '{') return undefined;
    const parsed = parseObject();
    skipSpace();
    return position === text.length ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/**
 * One evaluated condition of a `conditions_failed` event, in words.
 *
 * The engine records the condition it stopped at as its own text format (`parseEngineObject`), and
 * a message from the `test` op as prose. The first is described like any condition, the second is
 * normalised like any other engine text.
 *
 * @param {{detail?: unknown}|undefined} condition the condition as the engine recorded it
 * @param {Array<{friendly_name?: string, ieee_address?: string}>} devices known devices
 * @returns {string} the condition described, or an empty string when the engine recorded no detail
 */
function conditionText(condition, devices) {
  // The engine publishes its own sentence saying why the condition failed, and that is the fact the
  // feed owes the reader: it names an offline device, an absent attribute, or the value that did not
  // match. An older record carries only the definition, and the console describes that instead.
  const reason = condition?.reason;
  if (typeof reason === 'string' && reason.trim() !== '') return engineSentence(reason, { devices });
  const detail = condition?.detail;
  if (typeof detail !== 'string') return '';
  const parsed = parseEngineObject(detail);
  if (parsed) {
    const said = line(describeCondition(parsed, { devices }));
    if (said) return said;
  }
  // A prose detail is the engine's own sentence about the value it read.
  return engineSentence(detail, { devices });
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
  if (event.type === 'error') {
    // A webhook failure is rewritten into one householder sentence: the engine's record names the
    // action and an outcome class, and a URL it might have quoted never reaches the screen. Every
    // surface that shows an event also shows the automation's name beside this line.
    const message = typeof event.error === 'string' ? event.error : '';
    return humanise(webhookFailureText(message) ?? message, { devices });
  }
  if (event.type === 'ran') {
    const actions = Array.isArray(event.actions) ? event.actions : [];
    if (actions.length === 0) return 'nothing to do';
    return actions.map((action) => line(describeAction(action, { devices }))).join('; ');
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
  if (event.type === 'not_armed') {
    // The engine publishes this when a sun event does not happen today, with its own plain sentence.
    return typeof event.reason === 'string' && event.reason ? event.reason : 'it is not armed today';
  }
  if (event.type === 'triggered') return line(describeTrigger(event.trigger, { devices }));
  return '';
}

/**
 * Every event type the feed can receive, in the order a run tends to produce them.
 *
 * The console already owns this vocabulary: `eventTypeLabel` words each type and the feed's own
 * `pill` colours it. This list is the single place that names them all, so a type filter offers
 * exactly what a row can show and nothing invented.
 *
 * @type {ReadonlyArray<string>}
 */
export const EVENT_TYPES = ['triggered', 'ran', 'conditions_failed', 'missed', 'not_armed', 'error'];

/**
 * @param {string} type event type as the extension records it
 * @returns {string} the label a person reads
 */
export function eventTypeLabel(type) {
  if (type === 'triggered') return 'triggered';
  if (type === 'ran') return 'ran';
  if (type === 'conditions_failed') return 'conditions not met';
  if (type === 'error') return 'error';
  if (type === 'not_armed') return 'not armed';
  return type;
}
