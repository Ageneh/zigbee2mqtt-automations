// The definition and scene model the editor dialogs work on. Kept out of the components so the
// round trip a save performs (definition object -> editable rows -> definition object) can be
// tested without a browser.

// Labels are the words a person reads, not the YAML key: the schema key is what the extension
// stores, and printing it in the form made the editor read as documentation. The engine's own
// `#entity#` / `not_equal` / `for (s)` never reach the screen.

/**
 * Fields an automation trigger can carry. `for` and the suncalc coordinates are numbers.
 *
 * The three coordinates carry `step: 'any'`. A number input's implicit step is 1, so Chrome reads a
 * perfectly good coordinate as invalid — "the two nearest valid values are 52 and 53" — and paints
 * it with the field's own validity state. `step: 'any'` accepts every value the engine accepts.
 */
export const TRIGGER_FIELDS = [
  { key: 'entity', label: 'Entity', type: 'entity' },
  { key: 'time', label: 'Time', type: 'text' },
  { key: 'latitude', label: 'Latitude', type: 'number', step: 'any' },
  { key: 'longitude', label: 'Longitude', type: 'number', step: 'any' },
  { key: 'elevation', label: 'Elevation', type: 'number', step: 'any' },
  { key: 'attribute', label: 'Attribute', type: 'text' },
  { key: 'action', label: 'Action', type: 'text' },
  { key: 'state', label: 'State', type: 'text' },
  { key: 'equal', label: 'Is', type: 'text' },
  { key: 'not_equal', label: 'Is not', type: 'text' },
  { key: 'above', label: 'Above', type: 'number' },
  { key: 'below', label: 'Below', type: 'number' },
  { key: 'for', label: 'For at least (seconds)', type: 'number' },
];

export const CONDITION_FIELDS = [
  { key: 'entity', label: 'Entity', type: 'entity' },
  { key: 'attribute', label: 'Attribute', type: 'text' },
  { key: 'state', label: 'State', type: 'text' },
  { key: 'equal', label: 'Is', type: 'text' },
  { key: 'not_equal', label: 'Is not', type: 'text' },
  { key: 'above', label: 'Above', type: 'number' },
  { key: 'below', label: 'Below', type: 'number' },
  { key: 'after', label: 'After', type: 'text' },
  { key: 'before', label: 'Before', type: 'text' },
  { key: 'between', label: 'Between', type: 'text' },
  { key: 'weekday', label: 'On these days', type: 'text' },
];

/**
 * The condition a person picks to say "after sunset": its label, the help sentence beside it, the
 * sun events the editor offers, and the two field labels it shows.
 *
 * The engine's keys are fixed (`sun`, `offset`, `after`); these are the words the console puts on
 * them. The help states the day boundary rather than hiding it: a sun condition carries no date, so
 * "after" holds from the event until midnight and "before" holds from midnight until the event. It
 * also says where the place comes from, so a householder is not asked for coordinates they have no
 * way to know: the automation's own sun trigger supplies them.
 */
export const SUN_CONDITION_LABEL = 'Sun';
export const SUN_CONDITION_HELP =
  'Sunset and sunrise happen once a day, and a day runs from midnight to midnight. “After” holds from the sun event until midnight, and “before” holds from midnight until the sun event. A negative offset moves the moment earlier. The place comes from a sun trigger in the same automation, so an automation that already runs at sunrise or sunset needs no coordinates here.';
export const SUN_CONDITION_EVENTS = [
  { value: 'sunrise', label: 'Sunrise' },
  { value: 'sunset', label: 'Sunset' },
];
export const SUN_CONDITION_OFFSET_LABEL = 'Minutes before or after';
export const SUN_CONDITION_AFTER_LABEL = 'After or before it';

/**
 * The fields a sun condition carries. It is a kind of its own because `after` means something else
 * here: a sun condition's `after` is a true/false flag, while a time condition's `after` is a clock
 * time, so the two kinds cannot share one field descriptor.
 */
export const SUN_CONDITION_FIELDS = [
  { key: 'sun', label: 'Sun event', type: 'text' },
  { key: 'offset', label: SUN_CONDITION_OFFSET_LABEL, type: 'number', step: 'any' },
  { key: 'after', label: SUN_CONDITION_AFTER_LABEL, type: 'text' },
  { key: 'latitude', label: 'Latitude', type: 'number', step: 'any' },
  { key: 'longitude', label: 'Longitude', type: 'number', step: 'any' },
  { key: 'elevation', label: 'Elevation', type: 'number', step: 'any' },
];

// Every field a condition can carry across its kinds. The union is what "Show all fields" reveals
// and what a save may read back, so a sun key is not mistaken for a hand-written unknown key.
const ALL_CONDITION_FIELDS = [
  ...CONDITION_FIELDS,
  ...SUN_CONDITION_FIELDS.filter((field) => !CONDITION_FIELDS.some((existing) => existing.key === field.key)),
];

export const ACTION_FIELDS = [
  { key: 'entity', label: 'Entity', type: 'entity' },
  { key: 'scene', label: 'Scene', type: 'scene' },
  // A webhook action names the URL it calls and how long it waits. The URL is the credential, so
  // only this field ever holds it whole; every other surface shows its host and a cut path.
  { key: 'webhook', label: 'Webhook URL', type: 'text' },
  { key: 'method', label: 'Method', type: 'text' },
  { key: 'timeout', label: 'Wait for an answer (seconds)', type: 'number' },
  { key: 'turn_off_after', label: 'Turn off after (seconds)', type: 'number' },
];

// The values the engine accepts for a `time` trigger, copied from its ConfigSunCalc enum. A trigger
// whose `time` is one of these is a sun event, not a clock time; the engine's own `kindOf` splits
// the same way, so an automation opened for edit shows the kind the file actually has.
export const SUN_CALC_VALUES = [
  'solarNoon',
  'nadir',
  'sunrise',
  'sunset',
  'sunriseEnd',
  'sunsetStart',
  'dawn',
  'dusk',
  'nauticalDawn',
  'nauticalDusk',
  'nightEnd',
  'night',
  'goldenHourEnd',
  'goldenHour',
];

/**
 * @param {string} value a ConfigSunCalc value
 * @returns {string} its words form, e.g. `sunriseEnd` -> `Sunrise end`
 */
export function sunCalcLabel(value) {
  const spaced = value.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

// The refusals the editor dialog and the detail page share, so a person reads one sentence whichever
// of the two catches the row. A card that is on screen is "filled", never "added": the add wording
// belongs to a list that holds no row at all.
export const NO_TRIGGER_MESSAGE = 'Add at least one trigger.';
export const NO_ACTION_MESSAGE = 'Add at least one action.';

/**
 * The refusal for a trigger card that exists but has nothing to watch.
 *
 * @param {number} index the card's position in the list
 * @returns {string} the sentence
 */
export function triggerCriterionMessage(index) {
  return `Trigger ${index + 1} needs something to watch: fill Action, Attribute or State.`;
}

/**
 * The refusal for an action card that exists but names nothing to switch.
 *
 * @param {number} index the card's position in the list
 * @returns {string} the sentence
 */
export function actionTargetMessage(index) {
  return `Action ${index + 1} needs a device or a scene.`;
}

/**
 * The first action that names neither a device, a scene nor a webhook. The engine refuses one, and
 * the card is already on screen, so the guard names the card instead of telling a person to add a
 * row.
 *
 * @param {Record<string, unknown>|undefined} definition the definition the editor built
 * @returns {number} its position, or -1 when every action names a target
 */
export function firstActionWithoutTarget(definition) {
  const actions = Array.isArray(definition?.action) ? definition.action : [];
  return actions.findIndex((action) => {
    const webhook = action?.webhook;
    const namesWebhook = webhook !== undefined && webhook !== null && String(webhook).trim() !== '';
    return action?.entity === undefined && action?.scene === undefined && !namesWebhook;
  });
}

/**
 * The refusal for a webhook card that has no URL, or one the engine will not call.
 *
 * The URL is the whole action: a card without one can never fire, and the engine's own refusal names
 * a schema path rather than the card the person is looking at. The sentence is shared so the dialog
 * and the detail page refuse in the same words.
 *
 * @param {number} index the card's position in the list
 * @param {'missing'|'scheme'} problem which part of the URL is wrong
 * @returns {string} the sentence
 */
export function webhookUrlMessage(index, problem = 'missing') {
  return problem === 'scheme'
    ? `Action ${index + 1}: the webhook URL must start with http:// or https://.`
    : `Action ${index + 1} needs the Home Assistant webhook URL.`;
}

/**
 * @param {Array<{key: string}>} fields the full field list for one list (trigger/condition/action)
 * @param {string[]} keys the keys this kind carries, in the order they should render
 * @returns {Array<{key: string}>} those field descriptors
 */
function fieldsFor(fields, keys) {
  return keys.map((key) => fields.find((field) => field.key === key));
}

/** The fields each trigger kind carries. `event` is everything a device event can match. */
export const TRIGGER_KIND_FIELDS = {
  event: fieldsFor(TRIGGER_FIELDS, ['entity', 'attribute', 'action', 'state', 'equal', 'not_equal', 'above', 'below', 'for']),
  time: fieldsFor(TRIGGER_FIELDS, ['time', 'latitude', 'longitude', 'elevation']),
  suncalc: fieldsFor(TRIGGER_FIELDS, ['time', 'latitude', 'longitude', 'elevation']),
};

export const CONDITION_KIND_FIELDS = {
  entity: fieldsFor(CONDITION_FIELDS, ['entity', 'attribute', 'state', 'equal', 'not_equal', 'above', 'below']),
  time: fieldsFor(CONDITION_FIELDS, ['after', 'before', 'between', 'weekday']),
  sun: SUN_CONDITION_FIELDS,
};

export const ACTION_KIND_FIELDS = {
  entity: fieldsFor(ACTION_FIELDS, ['entity', 'turn_off_after']),
  scene: fieldsFor(ACTION_FIELDS, ['scene']),
  webhook: fieldsFor(ACTION_FIELDS, ['webhook', 'method', 'timeout']),
};

/**
 * @param {Record<string, unknown>|undefined} row a trigger row's fields
 * @returns {'event'|'time'|'suncalc'} the kind the engine would report for it
 */
export function triggerKindOf(row) {
  const time = row?.time;
  if (time === undefined || time === null || String(time).trim() === '') return 'event';
  return SUN_CALC_VALUES.includes(String(time).trim()) ? 'suncalc' : 'time';
}

/**
 * @param {Record<string, unknown>|undefined} row a condition row's fields
 * @returns {'entity'|'time'|'sun'} the kind the engine would report for it
 */
export function conditionKindOf(row) {
  // `sun` is checked first: a sun condition also carries `after`, but as a true/false flag, and the
  // time test below would read that flag as a clock time.
  const sun = row?.sun;
  if (sun !== undefined && sun !== null && String(sun).trim() !== '') return 'sun';
  return ['after', 'before', 'between', 'weekday'].some((key) => {
    const value = row?.[key];
    return value !== undefined && value !== null && String(value).trim() !== '';
  })
    ? 'time'
    : 'entity';
}

/**
 * @param {Record<string, unknown>|undefined} row an action row's fields
 * @returns {'entity'|'scene'|'webhook'} the kind the engine would report for it
 */
export function actionKindOf(row) {
  // The webhook URL is checked first: an entry that names both is one the engine refuses, and a card
  // that showed it as a device action would hide the URL the person has to fix.
  const webhook = row?.webhook;
  if (webhook !== undefined && webhook !== null && String(webhook).trim() !== '') return 'webhook';
  const scene = row?.scene;
  return scene !== undefined && scene !== null && String(scene).trim() !== '' ? 'scene' : 'entity';
}

const KIND_FIELDS = {
  trigger: TRIGGER_KIND_FIELDS,
  condition: CONDITION_KIND_FIELDS,
  action: ACTION_KIND_FIELDS,
};

const ALL_KEYS = {
  trigger: TRIGGER_FIELDS.map((field) => field.key),
  condition: ALL_CONDITION_FIELDS.map((field) => field.key),
  action: ACTION_FIELDS.map((field) => field.key),
};

/**
 * @param {{fields: Record<string, unknown>, kind?: string}} row a card's row
 * @param {'trigger'|'condition'|'action'} scope which list it belongs to
 * @returns {string} the kind that row is being edited as
 */
export function rowKind(row, scope) {
  if (row?.kind) return row.kind;
  if (scope === 'condition') return conditionKindOf(row?.fields);
  if (scope === 'action') return actionKindOf(row?.fields);
  return triggerKindOf(row?.fields);
}

const ALL_FIELDS = {
  trigger: TRIGGER_FIELDS,
  condition: ALL_CONDITION_FIELDS,
  action: ACTION_FIELDS,
};

/**
 * The fields a card renders: its kind's fields, or the whole schema when the person asked to see
 * everything.
 *
 * @param {{fields: Record<string, unknown>, kind?: string, showAll?: boolean}} row a card's row
 * @param {'trigger'|'condition'|'action'} scope which list it belongs to
 * @returns {Array<{key: string, label: string, type: string}>} the fields to render
 */
export function fieldsForRow(row, scope) {
  if (row?.showAll) return ALL_FIELDS[scope];
  return KIND_FIELDS[scope][rowKind(row, scope)] ?? [];
}

/**
 * The fields a row is allowed to write.
 *
 * A save sends the fields of the row's kind, never the ones a previous kind left behind — a
 * trigger switched from `Event` to `Time` still holds the `entity` it matched on, and sending it
 * would put a field the person cannot see back into the file. Fields the entry already had on disk
 * are kept: the engine registers a trigger that carries both a time and an entity as two triggers,
 * and that is a supported automation, so filtering must not delete it.
 *
 * @param {{fields: Record<string, unknown>, kind?: string, sourceKeys?: string[]}} row a card's row
 * @param {'trigger'|'condition'|'action'} scope which list it belongs to
 * @returns {string[]} the keys to read out of the row
 */
export function rowKeys(row, scope) {
  const kind = rowKind(row, scope);
  const fields = KIND_FIELDS[scope][kind] ?? [];
  const carried = (row?.sourceKeys ?? []).filter((key) => ALL_KEYS[scope].includes(key));
  return [...new Set([...fields.map((field) => field.key), ...carried])];
}

export const NUMBER_KEYS = new Set(['above', 'below', 'for', 'turn_off_after', 'timeout', 'offset', 'latitude', 'longitude', 'elevation']);

// A comparison value is matched by identity against what the device publishes (`src/automations.ts`
// compares with `===`), and zigbee2mqtt publishes a numeric attribute as a JSON number. So a value
// the person typed that reads as a number has to be stored as one: `state: 100` written as the
// string `"100"` never fires, with no validation error to say so. `above` and `below` are always
// numbers and live in NUMBER_KEYS; these three are the ones that may legitimately be either.
export const COMPARE_KEYS = new Set(['state', 'equal', 'not_equal']);

// Only text a number prints back identically is a number. That keeps `100` and `-5.5` numeric while
// `007` (a code), `1.50` (a fixed-point spelling) and `1e3` stay the text they were typed as.
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * @param {string} text a value the person typed
 * @returns {string|number} the number it spells, or the text unchanged
 */
export function typedScalar(text) {
  if (!PLAIN_NUMBER.test(text)) return text;
  const value = Number(text);
  return String(value) === text ? value : text;
}

// The engine wants a clock time as `HH:MM:SS` (`src/automations.ts` rejects `07:30`), but the field
// is free text and `07:30` is how a person writes half past seven. Accept it on the way in and give
// the engine its full form on the way out. The same contract applies to a condition's `after`,
// `before` and both halves of `between`, so every clock field is normalised, not only a trigger's.
const CLOCK_MINUTE = /^(\d{1,2}):(\d{2})$/;
const CLOCK_SECOND = /^(\d{1,2}):(\d{2}):(\d{2})$/;

/**
 * @param {number} value one clock part
 * @returns {string} the part as two digits
 */
function padClockPart(value) {
  return String(value).padStart(2, '0');
}

/**
 * @param {string} text one clock value, already trimmed
 * @returns {string|undefined} its `HH:MM:SS` form, or undefined when it is not a valid clock time
 */
function clockOrUndefined(text) {
  const minutes = CLOCK_MINUTE.exec(text);
  if (minutes) {
    const hours = Number(minutes[1]);
    const mins = Number(minutes[2]);
    // Out-of-range values are left as typed so the engine's own refusal names the real problem.
    if (hours > 23 || mins > 59) return undefined;
    return `${padClockPart(hours)}:${minutes[2]}:00`;
  }
  const seconds = CLOCK_SECOND.exec(text);
  if (seconds) {
    const hours = Number(seconds[1]);
    const mins = Number(seconds[2]);
    const secs = Number(seconds[3]);
    if (hours > 23 || mins > 59 || secs > 59) return undefined;
    return `${padClockPart(hours)}:${padClockPart(mins)}:${padClockPart(secs)}`;
  }
  return undefined;
}

/**
 * @param {unknown} value a clock field's value
 * @returns {unknown} `07:30` as `07:30:00`, surrounding spaces removed, anything else unchanged
 */
export function normaliseClockTime(value) {
  if (typeof value !== 'string') return value;
  return clockOrUndefined(value.trim()) ?? value;
}

/**
 * @param {unknown} value a condition's `between`
 * @returns {unknown} `20:00-08:00` as `20:00:00-08:00:00`, anything else unchanged
 */
export function normaliseClockSpan(value) {
  if (typeof value !== 'string') return value;
  const parts = value.split('-');
  if (parts.length !== 2) return value;
  const start = clockOrUndefined(parts[0].trim());
  const end = clockOrUndefined(parts[1].trim());
  if (start === undefined || end === undefined) return value;
  return `${start}-${end}`;
}

/**
 * The keys an entry carries that the schema does not describe. They are kept as written: a person
 * who added `description` to `automations.yaml` must not lose it the first time the editor saves.
 *
 * @param {{source?: Record<string, unknown>}} row a card's row
 * @param {'trigger'|'condition'|'action'} scope which list it belongs to
 * @returns {string[]} the keys the editor has no field for
 */
export function unknownKeys(row, scope) {
  const source = row?.source;
  if (source === null || typeof source !== 'object') return [];
  return Object.keys(source).filter((key) => {
    if (ALL_KEYS[scope].includes(key)) return false;
    // An action's payload has its own control; it is not an unknown key.
    return !(scope === 'action' && (key === 'payload' || key === 'payload_off'));
  });
}

// A comma in one of these fields is a list, not part of a name. `entity` belongs here because the
// engine accepts `EntityId | EntityId[]`; without it a save joins the array into one bogus id.
export const LIST_KEYS = new Set(['entity', 'state', 'action', 'weekday']);

const TRIGGER_KEYS = TRIGGER_FIELDS.map((field) => field.key);
const CONDITION_KEYS = ALL_CONDITION_FIELDS.map((field) => field.key);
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
 * @param {unknown} value one definition value
 * @returns {string} the text the editor shows for it
 */
function shownText(value) {
  if (value === undefined || value === null) return '';
  if (Array.isArray(value)) return value.map((item) => String(item)).join(', ');
  return String(value);
}

/**
 * Turn a definition object into editable rows: every scalar becomes its text form. A null shows as
 * an empty field; `fromRow` restores it from the row's source, so an unchanged save keeps the null.
 *
 * @param {Record<string, unknown>} source one trigger, condition or action
 * @param {string[]} keys the fields the editor shows
 * @returns {Record<string, string>} one row
 */
export function toRow(source, keys) {
  const row = {};
  for (const key of keys) {
    row[key] = shownText(source?.[key]);
  }
  return row;
}

/**
 * @param {Record<string, string|number|null>} row editable row
 * @param {string[]} keys the fields the editor shows
 * @param {Record<string, unknown>} [source] the entry the row was seeded from, if any
 * @returns {Record<string, unknown>} the definition entry, empty fields dropped
 */
export function fromRow(row, keys, source = undefined) {
  const result = {};
  const fromSource = source !== null && typeof source === 'object';
  for (const key of keys) {
    const raw = row[key];
    // Vue's v-model casts an <input type="number"> value to a Number before it reaches the row, so
    // a row value is not always a string. String() gives the empty test and the list split one
    // shape to work on whatever the input type was.
    if (raw === undefined || raw === null) continue;
    const text = String(raw);
    // A value the person did not touch goes back exactly as it came in: `007` stays `007`, `1.50`
    // stays `1.50`, `" on "` keeps its spaces, `null` stays null, and a boolean stays a boolean.
    // This is what makes an unchanged open-and-save rewrite nothing.
    if (fromSource && Object.prototype.hasOwnProperty.call(source, key) && shownText(source[key]) === text) {
      result[key] = source[key];
      continue;
    }
    if (NUMBER_KEYS.has(key)) {
      if (typeof raw === 'number') {
        result[key] = raw;
      } else if (text.trim() !== '') {
        result[key] = Number(text);
      }
      continue;
    }
    if (text === '') continue;
    if (typeof raw === 'number' || typeof raw === 'boolean') {
      result[key] = raw;
    } else if (LIST_KEYS.has(key) && text.includes(',')) {
      result[key] = text.split(',').map((item) => {
        const trimmed = item.trim();
        // A list of states or values is compared item by item, so each numeric item becomes a
        // number for the same reason a single one does.
        return COMPARE_KEYS.has(key) ? typedScalar(trimmed) : trimmed;
      });
    } else if (text === 'true' || text === 'false') {
      result[key] = text === 'true';
    } else if (COMPARE_KEYS.has(key)) {
      // A comparison value: store the type the text honestly spells. Everything else stays the text
      // the person typed, byte for byte.
      result[key] = typedScalar(text);
    } else {
      result[key] = text;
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
 * Copy the entry's unknown keys onto what the editor is about to write, so a hand-written
 * `description` or a nested `foo` survives a save it was never shown in.
 *
 * @param {Record<string, unknown>} entry the entry the editor built
 * @param {Record<string, unknown>|undefined} source the entry as it arrived
 * @param {'trigger'|'condition'|'action'} scope which list it belongs to
 * @returns {Record<string, unknown>} the entry, now carrying its unknown keys
 */
function carryUnknown(entry, source, scope) {
  if (source === null || typeof source !== 'object') return entry;
  for (const key of Object.keys(source)) {
    if (ALL_KEYS[scope].includes(key)) continue;
    entry[key] = source[key];
  }
  return entry;
}

// The keys `buildDefinition` itself writes. Anything else on the automation object is a key the
// editor has no field for and must carry as written.
const DEFINITION_KEYS = ['trigger', 'condition', 'action', 'execute_once', 'active'];

/**
 * The automation's own keys that the editor has no field for, such as a hand-written `description`.
 *
 * @param {Record<string, unknown>|undefined} definition the automation as it arrived
 * @returns {string[]} those keys
 */
export function topLevelUnknownKeys(definition) {
  if (definition === null || typeof definition !== 'object' || Array.isArray(definition)) return [];
  return Object.keys(definition).filter((key) => !DEFINITION_KEYS.includes(key));
}

/**
 * Write one list in the shape it arrived in.
 *
 * The schema lets `trigger`, `condition` and `action` each be a single object or a list, and the
 * README documents the single-object form. A save writes the file it read: when the source held a
 * single object and the editor still has exactly one row, that row is written as the object again.
 * Two or more rows, or a source that was already a list, keep the list form.
 *
 * @param {Array<object>} list the rows the editor built
 * @param {unknown} sourceValue that list as it arrived, if it did
 * @returns {object|Array<object>} the list in the source's shape
 */
function inSourceShape(list, sourceValue) {
  if (list.length === 1 && sourceValue !== null && typeof sourceValue === 'object' && !Array.isArray(sourceValue)) {
    return list[0];
  }
  return list;
}

/**
 * Rebuild the definition the editor would save from its editable rows.
 *
 * Each row writes only the fields its kind carries, plus the fields the entry already had on disk
 * (see `rowKeys`). `active` is carried through unchanged: the detail page's Enable/Disable button
 * is the only writer, so an editor that also wrote it would flip the state of an automation the
 * person never meant to touch. A list the source wrote as one object stays one object (see
 * `inSourceShape`), so an untouched save rewrites no shape either.
 *
 * @param {{triggers: Array<object>, conditions?: Array<object>, actions: Array<object>, executeOnce?: boolean, active?: boolean, source?: Record<string, unknown>}} state editor state
 * @returns {Record<string, unknown>} the definition
 */
export function buildDefinition({ triggers, conditions = [], actions, executeOnce = false, active = true, source = undefined }) {
  const triggerList = triggers.map((trigger) => {
    const entry = fromRow(trigger.fields, rowKeys(trigger, 'trigger'), trigger.source);
    carryUnknown(entry, trigger.source, 'trigger');
    if (typeof entry.time === 'string') entry.time = normaliseClockTime(entry.time);
    return entry;
  });
  const actionList = actions.map((action) => {
    const entry = fromRow(action.fields, rowKeys(action, 'action'), action.source);
    carryUnknown(entry, action.source, 'action');
    if (action.payload.preset === 'object') {
      if (action.payload.json.trim() !== '') entry.payload = JSON.parse(action.payload.json);
    } else if (action.payload.preset !== '') {
      entry.payload = action.payload.preset;
    } else {
      // The person chose "none": the payload goes, even when the entry arrived carrying one.
      delete entry.payload;
    }
    if (action.payloadOff.trim() !== '') entry.payload_off = JSON.parse(action.payloadOff);
    else delete entry.payload_off;
    return entry;
  });
  const next = {
    trigger: inSourceShape(triggerList, source?.trigger),
    action: inSourceShape(actionList, source?.action),
  };
  const conditionList = conditions.map((condition) => {
    const entry = fromRow(condition.fields, rowKeys(condition, 'condition'), condition.source);
    carryUnknown(entry, condition.source, 'condition');
    // The engine requires `HH:MM:SS` for a condition's clock fields too, and the same person types
    // the same `20:00` in both places. Normalise every clock field, not just a trigger's `time`.
    for (const key of ['after', 'before']) {
      if (typeof entry[key] === 'string') entry[key] = normaliseClockTime(entry[key]);
    }
    if (typeof entry.between === 'string') entry.between = normaliseClockSpan(entry.between);
    return entry;
  });
  if (conditionList.length > 0) next.condition = inSourceShape(conditionList, source?.condition);
  if (executeOnce) next.execute_once = true;
  if (!active) next.active = false;
  // A hand-written top-level key (`description`) belongs to the automation, not to a field the
  // editor can show, so it is carried as written. `condition` and `execute_once` are the schema's
  // own keys: when the file spelled them out, the save spells them out too, so an untouched editor
  // writes the file it read instead of dropping keys the person never saw.
  if (source !== null && typeof source === 'object') {
    for (const key of topLevelUnknownKeys(source)) next[key] = source[key];
    if (Object.prototype.hasOwnProperty.call(source, 'condition') && conditionList.length === 0) next.condition = [];
    if (Object.prototype.hasOwnProperty.call(source, 'execute_once') && !executeOnce) next.execute_once = false;
  }
  return next;
}

/**
 * Rows for a definition, one per trigger, condition and action.
 *
 * `kind` is the card's kind select and `sourceKeys` the fields the entry arrived with; `showAll` is
 * whether the person asked to see every field. None of the three is part of the definition, and
 * `buildDefinition` never writes them back.
 *
 * @param {Record<string, unknown>} definition the definition being edited
 * @returns {{triggers: Array<object>, conditions: Array<object>, actions: Array<object>}} editor rows
 */
export function definitionRows(definition) {
  return {
    triggers: toList(definition?.trigger).map((trigger) => ({
      fields: toRow(trigger, TRIGGER_KEYS),
      kind: triggerKindOf(trigger),
      sourceKeys: Object.keys(trigger ?? {}),
      source: trigger ?? {},
      showAll: false,
    })),
    conditions: toList(definition?.condition).map((condition) => ({
      fields: toRow(condition, CONDITION_KEYS),
      kind: conditionKindOf(condition),
      sourceKeys: Object.keys(condition ?? {}),
      source: condition ?? {},
      showAll: false,
    })),
    actions: toList(definition?.action).map((action) => ({
      fields: toRow(action, ACTION_KEYS),
      kind: actionKindOf(action),
      sourceKeys: Object.keys(action ?? {}),
      source: action ?? {},
      payload: toPayload(action),
      payloadOff: action?.payload_off === undefined ? '' : JSON.stringify(action.payload_off, null, 2),
      showAll: false,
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
 * Drop an `active: true` marker from a definition.
 *
 * The engine writes `active: true` when an automation is enabled, but the editor never edits
 * `active` — the detail page's Enable/Disable button owns it, and `buildDefinition` only ever
 * writes `active: false`. Comparing the rebuilt definition against the stored one without this
 * step reports a change the person never made, so an untouched editor opens claiming unsaved work.
 * `active: false` is kept: a disabled automation differs from an enabled one.
 *
 * @param {unknown} definition a definition
 * @returns {unknown} the definition without an `active: true` marker
 */
function withoutActiveTrue(definition) {
  if (definition === null || typeof definition !== 'object' || Array.isArray(definition)) return definition;
  if (definition.active !== true) return definition;
  const { active, ...rest } = definition;
  return rest;
}

/**
 * Write every one-element list as the value it holds.
 *
 * The schema lets a list be spelled as a single entry: `trigger:` may be an object or a list of one,
 * and `condition:` and `action:` the same, and a nested value such as `entity:` may be a name or a
 * list of one name. `buildDefinition` always writes the list form, so comparing its result with a
 * file written in the object form reported a change the person never made — the README documents
 * the object form, so that was every automation the documentation teaches. Unwrapping a one-element
 * list on both sides makes the two spellings equal, and nothing looser: a list of two entries stays
 * a list and never equals a single entry, and the order of a list is still compared.
 *
 * @param {unknown} value a definition or any value inside it
 * @returns {unknown} the value with every one-element list unwrapped
 */
function withoutSingleItemLists(value) {
  if (Array.isArray(value)) {
    const list = value.map(withoutSingleItemLists);
    return list.length === 1 ? list[0] : list;
  }
  if (value !== null && typeof value === 'object') {
    const result = {};
    for (const key of Object.keys(value)) result[key] = withoutSingleItemLists(value[key]);
    return result;
  }
  return value;
}

/**
 * @param {unknown} left one definition
 * @param {unknown} right another definition
 * @returns {boolean} whether they are the same definition
 */
export function definitionsEqual(left, right) {
  return (
    canonical(withoutSingleItemLists(withoutActiveTrue(left))) ===
    canonical(withoutSingleItemLists(withoutActiveTrue(right)))
  );
}

/**
 * Whether an editor's rows hold work the person has not saved.
 *
 * `source` is the definition the rows were seeded from, and the comparison is the one an untouched
 * editor needs: a row that came from the file and was not touched rebuilds to the same content, so
 * this stays false until something is edited — whatever shape the file was written in.
 *
 * @param {{triggers: Array<object>, conditions?: Array<object>, actions: Array<object>, executeOnce?: boolean, active?: boolean, source?: Record<string, unknown>}} state editor state
 * @returns {boolean} whether the rows differ from the definition they came from
 */
export function rowsChanged({ triggers, conditions = [], actions, executeOnce = false, active = true, source = undefined }) {
  return !definitionsEqual(buildDefinition({ triggers, conditions, actions, executeOnce, active, source }), source);
}

/**
 * The keys the scene editor owns. Everything else an entry carries is copied back as written, so a
 * hand-authored `description` (or any key this editor has no control for) survives a save.
 */
const SCENE_ROW_KEYS = new Set(['entity', 'scene', 'webhook', 'payload', 'method', 'timeout', 'turn_off_after', 'logger']);

/**
 * The shape one scene entry takes.
 *
 * The engine accepts exactly three shapes — a device action, a nested scene and a webhook — and
 * refuses an entry that names more than one of them. A webhook is read first, as the engine does,
 * so an entry that names two is opened as the one the person has to fix.
 *
 * @param {Record<string, unknown>|undefined} entry one scene entry as the extension returns it
 * @returns {'entity'|'scene'|'webhook'|undefined} its shape, or undefined when it names nothing
 */
export function sceneEntryKind(entry) {
  if (entry === null || typeof entry !== 'object') return undefined;
  const named = (value) => value !== undefined && value !== null && String(value).trim() !== '';
  if (named(entry.webhook)) return 'webhook';
  if (named(entry.scene)) return 'scene';
  if (named(entry.entity)) return 'entity';
  return undefined;
}

/**
 * @param {Record<string, unknown>} entries one scene's entries, as the extension returns them
 * @returns {Array<Record<string, any>>} editor rows, one per entry; an absent scene yields no rows
 */
export function sceneRows(entries) {
  // A scene's entries are an array or a single object; anything else means the scene's entries
  // never arrived, and one empty row is not a scene.
  const list = Array.isArray(entries) ? entries : entries && typeof entries === 'object' && Object.keys(entries).length > 0 ? [entries] : [];
  return list.map((entry) => {
    const source = entry !== null && typeof entry === 'object' ? entry : {};
    const payload = payloadText(source);
    return {
      // An entry that names nothing has no shape of its own. It opens as a device entry with an
      // empty entity, so the save refuses it by name instead of writing it back unchanged.
      kind: sceneEntryKind(source) ?? 'entity',
      entity: shownText(source.entity),
      payload: payload === '' ? 'turn_on' : payload,
      scene: shownText(source.scene),
      webhook: shownText(source.webhook),
      method: shownText(source.method) || 'POST',
      timeout: shownText(source.timeout),
      turnOffAfter: shownText(source.turn_off_after),
      logger: shownText(source.logger),
      // The entry the row was opened from, so a save can carry the keys this editor never showed.
      source,
    };
  });
}

/**
 * The entry a scene row saves.
 *
 * Each shape writes only what the engine accepts for it, so switching a row's kind cannot leave a
 * second naming key behind. Keys the editor owns are written from the row and nowhere else, which
 * is what makes a cleared field really clear; every other key the entry arrived with is copied as
 * written, so an entry a person did not author survives the save unchanged.
 *
 * @param {Record<string, any>} row one editor row
 * @param {unknown} payload the row's payload, already parsed (see `parsePayload`)
 * @returns {Record<string, unknown>} the scene entry
 */
export function buildSceneEntry(row, payload) {
  const kind = row?.kind ?? 'entity';
  const entry = {};
  if (kind === 'scene') {
    entry.scene = String(row.scene ?? '').trim();
  } else if (kind === 'webhook') {
    entry.webhook = String(row.webhook ?? '').trim();
    const method = String(row.method ?? '').trim();
    // The engine calls `POST` when no method is given, so that default is not written back.
    if (method !== '' && method !== 'POST') entry.method = method;
    const timeout = String(row.timeout ?? '').trim();
    if (timeout !== '') entry.timeout = Number(timeout);
  } else {
    entry.entity = String(row.entity ?? '').trim();
    if (payload !== undefined) entry.payload = payload;
    const turnOffAfter = String(row.turnOffAfter ?? '').trim();
    if (turnOffAfter !== '') entry.turn_off_after = Number(turnOffAfter);
    const logger = String(row.logger ?? '').trim();
    if (logger !== '') entry.logger = logger;
  }
  const source = row?.source;
  if (source !== null && typeof source === 'object') {
    for (const key of Object.keys(source)) {
      if (SCENE_ROW_KEYS.has(key)) continue;
      entry[key] = source[key];
    }
  }
  return entry;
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
