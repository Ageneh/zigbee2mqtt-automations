// The definition and scene model the editor dialogs work on. Kept out of the components so the
// round trip a save performs (definition object -> editable rows -> definition object) can be
// tested without a browser.

/** Fields an automation trigger can carry. `for` and the suncalc coordinates are numbers. */
export const TRIGGER_FIELDS = [
  { key: 'entity', label: 'entity (comma makes a list)', type: 'entity' },
  { key: 'time', label: 'time (hh:mm:ss or suncalc)', type: 'text' },
  { key: 'latitude', label: 'latitude', type: 'number' },
  { key: 'longitude', label: 'longitude', type: 'number' },
  { key: 'elevation', label: 'elevation', type: 'number' },
  { key: 'attribute', label: 'attribute', type: 'text' },
  { key: 'action', label: 'action', type: 'text' },
  { key: 'state', label: 'state', type: 'text' },
  { key: 'equal', label: 'equal', type: 'text' },
  { key: 'not_equal', label: 'not_equal', type: 'text' },
  { key: 'above', label: 'above', type: 'number' },
  { key: 'below', label: 'below', type: 'number' },
  { key: 'for', label: 'for (s)', type: 'number' },
];

export const CONDITION_FIELDS = [
  { key: 'entity', label: 'entity (comma makes a list)', type: 'entity' },
  { key: 'attribute', label: 'attribute', type: 'text' },
  { key: 'state', label: 'state', type: 'text' },
  { key: 'equal', label: 'equal', type: 'text' },
  { key: 'not_equal', label: 'not_equal', type: 'text' },
  { key: 'above', label: 'above', type: 'number' },
  { key: 'below', label: 'below', type: 'number' },
  { key: 'after', label: 'after', type: 'text' },
  { key: 'before', label: 'before', type: 'text' },
  { key: 'between', label: 'between', type: 'text' },
  { key: 'weekday', label: 'weekday (sun,mon,...)', type: 'text' },
];

export const ACTION_FIELDS = [
  { key: 'entity', label: 'entity (comma makes a list)', type: 'entity' },
  { key: 'scene', label: 'scene', type: 'scene' },
  { key: 'turn_off_after', label: 'turn_off_after (s)', type: 'number' },
];

export const NUMBER_KEYS = new Set(['above', 'below', 'for', 'turn_off_after', 'latitude', 'longitude', 'elevation']);

// A comma in one of these fields is a list, not part of a name. `entity` belongs here because the
// engine accepts `EntityId | EntityId[]`; without it a save joins the array into one bogus id.
export const LIST_KEYS = new Set(['entity', 'state', 'action', 'weekday']);

const TRIGGER_KEYS = TRIGGER_FIELDS.map((field) => field.key);
const CONDITION_KEYS = CONDITION_FIELDS.map((field) => field.key);
const ACTION_KEYS = ACTION_FIELDS.map((field) => field.key);

/**
 * @param {unknown} value one definition value
 * @returns {unknown[]} the value as a list
 */
export function toList(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * @param {string} text raw input
 * @returns {string|number|boolean} the value the YAML would carry
 */
export function parseScalar(text) {
  const trimmed = text.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed !== '' && !Number.isNaN(Number(trimmed)) && /^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return trimmed;
}

/**
 * Turn a definition object into editable rows: every scalar becomes its text form.
 *
 * @param {Record<string, unknown>} source one trigger, condition or action
 * @param {string[]} keys the fields the editor shows
 * @returns {Record<string, string>} one row
 */
export function toRow(source, keys) {
  const row = {};
  for (const key of keys) {
    const value = source?.[key];
    if (value === undefined) {
      row[key] = '';
    } else if (Array.isArray(value)) {
      row[key] = value.map((item) => String(item)).join(', ');
    } else {
      row[key] = String(value);
    }
  }
  return row;
}

/**
 * @param {Record<string, string|number|null>} row editable row
 * @param {string[]} keys the fields the editor shows
 * @returns {Record<string, unknown>} the definition entry, empty fields dropped
 */
export function fromRow(row, keys) {
  const result = {};
  for (const key of keys) {
    const raw = row[key];
    // Vue's v-model casts an <input type="number"> value to a Number before it reaches the row, so
    // a row value is not always a string. String() gives the empty test and the list split one
    // shape to work on whatever the input type was.
    if (raw === undefined || raw === null) continue;
    const text = String(raw);
    if (text.trim() === '') continue;
    if (NUMBER_KEYS.has(key)) {
      result[key] = Number(text);
    } else if (LIST_KEYS.has(key) && text.includes(',')) {
      result[key] = text.split(',').map((item) => parseScalar(item.trim()));
    } else {
      result[key] = parseScalar(text);
    }
  }
  return result;
}

/**
 * @param {Record<string, unknown>} source an action
 * @returns {{preset: string, json: string}} payload editor state
 */
export function toPayload(source) {
  const payload = source?.payload;
  if (payload === undefined) return { preset: '', json: '' };
  if (typeof payload === 'string') return { preset: payload, json: '' };
  return { preset: 'object', json: JSON.stringify(payload, null, 2) };
}

/**
 * @param {string} text a preset name or a JSON object
 * @returns {unknown} the payload the extension accepts
 */
export function parsePayload(text) {
  const trimmed = text.trim();
  if (trimmed === 'turn_on' || trimmed === 'turn_off' || trimmed === 'toggle') return trimmed;
  return JSON.parse(trimmed);
}

/**
 * @param {Record<string, unknown>} entry one definition entry
 * @returns {string} the entry's payload as the editor shows it
 */
function payloadText(entry) {
  const payload = toPayload(entry);
  return payload.preset === 'object' ? payload.json : payload.preset;
}

/**
 * Rebuild the definition the editor would save from its editable rows.
 *
 * @param {{triggers: Array<{fields: Record<string, string|number|null>}>, conditions?: Array<{fields: Record<string, string|number|null>}>, actions: Array<{fields: Record<string, string|number|null>, payload: {preset: string, json: string}, payloadOff: string}>, executeOnce?: boolean, active?: boolean}} state editor state
 * @returns {Record<string, unknown>} the definition
 */
export function buildDefinition({ triggers, conditions = [], actions, executeOnce = false, active = true }) {
  const next = {
    trigger: triggers.map((trigger) => fromRow(trigger.fields, TRIGGER_KEYS)),
    action: actions.map((action) => {
      const entry = fromRow(action.fields, ACTION_KEYS);
      if (action.payload.preset === 'object') {
        if (action.payload.json.trim() !== '') entry.payload = JSON.parse(action.payload.json);
      } else if (action.payload.preset !== '') {
        entry.payload = action.payload.preset;
      }
      if (action.payloadOff.trim() !== '') entry.payload_off = JSON.parse(action.payloadOff);
      return entry;
    }),
  };
  const conditionList = conditions.map((condition) => fromRow(condition.fields, CONDITION_KEYS));
  if (conditionList.length > 0) next.condition = conditionList;
  if (executeOnce) next.execute_once = true;
  if (!active) next.active = false;
  return next;
}

/**
 * Rows for a definition, one per trigger, condition and action.
 *
 * @param {Record<string, unknown>} definition the definition being edited
 * @returns {{triggers: Array<{fields: Record<string, string>}>, conditions: Array<{fields: Record<string, string>}>, actions: Array<{fields: Record<string, string>, payload: {preset: string, json: string}, payloadOff: string}>}} editor rows
 */
export function definitionRows(definition) {
  return {
    triggers: toList(definition?.trigger).map((trigger) => ({ fields: toRow(trigger, TRIGGER_KEYS) })),
    conditions: toList(definition?.condition).map((condition) => ({ fields: toRow(condition, CONDITION_KEYS) })),
    actions: toList(definition?.action).map((action) => ({
      fields: toRow(action, ACTION_KEYS),
      payload: toPayload(action),
      payloadOff: action?.payload_off === undefined ? '' : JSON.stringify(action.payload_off, null, 2),
    })),
  };
}

/**
 * A key-ordered JSON form, so two equal definitions compare equal whatever order their keys arrived in.
 *
 * @param {unknown} value any JSON value
 * @returns {string} canonical JSON
 */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const keys = Object.keys(value).sort();
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value ?? null);
}

/**
 * @param {unknown} left one definition
 * @param {unknown} right another definition
 * @returns {boolean} whether they are the same definition
 */
export function definitionsEqual(left, right) {
  return canonical(left) === canonical(right);
}

/**
 * @param {Record<string, unknown>} entries one scene's entries, as the extension returns them
 * @returns {Array<{entity: string, payload: string}>} editor rows; an absent scene yields no rows
 */
export function sceneRows(entries) {
  // A scene's entries are an array or a single object; anything else means the scene's entries
  // never arrived, and one empty row is not a scene.
  const list = Array.isArray(entries) ? entries : entries && typeof entries === 'object' && Object.keys(entries).length > 0 ? [entries] : [];
  return list.map((entry) => ({
    entity: entry?.entity ?? '',
    payload: payloadText(entry) === '' ? 'turn_on' : payloadText(entry),
  }));
}

/**
 * @param {string[]} names the scene names that already exist
 * @param {string} name the name about to be saved
 * @param {string} original the name the editor was opened on, or '' for a new scene
 * @returns {boolean} whether the save would overwrite a scene the editor did not open
 */
export function sceneNameTaken(names, name, original) {
  return name !== original && names.includes(name);
}
