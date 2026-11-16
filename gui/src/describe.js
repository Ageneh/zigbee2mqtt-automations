// Describe an automation entry in words, so no screen has to print JSON.
//
// Each entry becomes an identifier (the entity or scene, which the caller renders in mono) plus
// ordered parts in the reader's vocabulary: `brightness 180`, `is not “OFF”`, `for at least 30 s`.
// The caller decides how to lay the parts out; this module decides what they say.

import { humanise } from './format.js';

/**
 * The entity or scene an entry is about.
 *
 * @param {unknown} entity one id or a list of ids
 * @returns {string} the identifier, or an empty string when the entry names none
 */
function identifierOf(entity) {
  if (Array.isArray(entity)) return entity.map(String).join(', ');
  if (entity === undefined || entity === null) return '';
  return String(entity);
}

/**
 * @param {unknown} value a payload value
 * @returns {string} the value as a person reads it
 */
function valueText(value) {
  if (typeof value === 'string') return value;
  if (value === null) return 'null';
  return String(value);
}

/**
 * @param {Record<string, unknown>} payload an action payload
 * @param {string} [prefix] prepended to each key, for the payload sent when the action turns off
 * @returns {Array<{key: string, value: string}>} parts in payload order
 */
function payloadParts(payload, prefix = '') {
  if (!payload || typeof payload !== 'object') return [];
  return Object.entries(payload).map(([key, value]) => ({ key: `${prefix}${key}`, value: valueText(value) }));
}

/**
 * Describe an automation's trigger.
 *
 * Accepts both shapes the console holds: the definition's own trigger (entity plus the event
 * fields) and the summary the extension records on a `triggered` event (`{kind, time}`).
 *
 * @param {Record<string, any>|undefined} trigger trigger as the extension or a definition has it
 * @returns {{identifier: string, parts: Array<{key: string, value: string}>}} the described trigger
 */
export function describeTrigger(trigger) {
  if (!trigger || typeof trigger !== 'object') return { identifier: '', parts: [] };
  if (trigger.kind === 'time' || trigger.kind === 'suncalc') {
    return { identifier: '', parts: [{ key: 'at', value: valueText(trigger.time) }] };
  }
  const parts = [];
  if (trigger.action !== undefined) {
    const action = valueText(trigger.action);
    parts.push({ key: 'action', value: action === 'toggle' ? 'toggle' : `turn ${action}` });
  }
  if (trigger.state !== undefined) parts.push({ key: 'state', value: `“${valueText(trigger.state)}”` });
  if (trigger.attribute !== undefined) parts.push({ key: 'attribute', value: valueText(trigger.attribute) });
  if (trigger.equal !== undefined) parts.push({ key: 'is', value: `“${valueText(trigger.equal)}”` });
  if (trigger.not_equal !== undefined) parts.push({ key: 'is not', value: `“${valueText(trigger.not_equal)}”` });
  if (trigger.above !== undefined) parts.push({ key: 'above', value: valueText(trigger.above) });
  if (trigger.below !== undefined) parts.push({ key: 'below', value: valueText(trigger.below) });
  if (trigger.for !== undefined) parts.push({ key: 'for', value: `at least ${valueText(trigger.for)} s` });
  return { identifier: identifierOf(trigger.entity), parts };
}

/**
 * Describe an automation's condition.
 *
 * @param {Record<string, any>|undefined} condition condition as the definition has it
 * @returns {{identifier: string, parts: Array<{key: string, value: string}>}} the described condition
 */
export function describeCondition(condition) {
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
  return { identifier: identifierOf(condition.entity), parts };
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
 * The most useful single line of an event record.
 *
 * @param {Record<string, any>|undefined} event one event as the extension records it
 * @param {{devices?: Array<{friendly_name?: string, ieee_address?: string}>}} [options] known devices
 * @returns {string} one line, or an empty string when there is nothing to say
 */
export function describeEvent(event, { devices = [] } = {}) {
  if (!event || typeof event !== 'object') return '';
  if (event.type === 'error') return humanise(event.error ?? '', { devices });
  if (event.type === 'ran') {
    const actions = Array.isArray(event.actions) ? event.actions : [];
    if (actions.length === 0) return 'nothing to do';
    return actions.map((action) => line(describeAction(action))).join('; ');
  }
  if (event.type === 'conditions_failed') {
    const condition = Array.isArray(event.conditions) ? event.conditions[0] : undefined;
    const detail = condition?.detail;
    if (typeof detail === 'string') {
      try {
        const parsed = JSON.parse(detail);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          return line(describeCondition(parsed));
        }
      } catch {
        // Not JSON: the detail is prose, so normalise it like any other engine text.
      }
      return humanise(detail, { devices });
    }
    return '';
  }
  if (event.type === 'triggered') return line(describeTrigger(event.trigger));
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
