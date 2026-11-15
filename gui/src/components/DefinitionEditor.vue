<script setup>
import { computed, ref } from 'vue';
import EntityPicker from './EntityPicker.vue';
import { entityGroups, sceneGroups } from '../discoveryOptions.js';

// A structured editor: every field the extension understands gets an input. There is deliberately
// no free-form YAML box, so a definition can only be saved in a shape the extension validates.
const props = defineProps({
  name: { type: String, required: true },
  definition: { type: Object, required: true },
  discovery: { type: Object, default: undefined },
});

const entityOptions = computed(() => entityGroups(props.discovery));
const sceneOptions = computed(() => sceneGroups(props.discovery));

const emit = defineEmits(['cancel', 'save']);

const TRIGGER_FIELDS = [
  { key: 'entity', label: 'entity', type: 'entity' },
  { key: 'time', label: 'time (hh:mm:ss or suncalc)', type: 'text' },
  { key: 'attribute', label: 'attribute', type: 'text' },
  { key: 'action', label: 'action', type: 'text' },
  { key: 'state', label: 'state', type: 'text' },
  { key: 'equal', label: 'equal', type: 'text' },
  { key: 'not_equal', label: 'not_equal', type: 'text' },
  { key: 'above', label: 'above', type: 'number' },
  { key: 'below', label: 'below', type: 'number' },
  { key: 'for', label: 'for (s)', type: 'number' },
];

const CONDITION_FIELDS = [
  { key: 'entity', label: 'entity', type: 'entity' },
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

const ACTION_FIELDS = [
  { key: 'entity', label: 'entity', type: 'entity' },
  { key: 'scene', label: 'scene', type: 'scene' },
  { key: 'turn_off_after', label: 'turn_off_after (s)', type: 'number' },
];

const NUMBER_KEYS = new Set(['above', 'below', 'for', 'turn_off_after']);
const LIST_KEYS = new Set(['state', 'action', 'weekday']);
const ERROR = ref(undefined);
const executeOnce = ref(props.definition.execute_once === true);
const active = ref(props.definition.active !== false);

function toList(value) {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * Turn a definition object into editable rows: every scalar becomes its text form.
 *
 * @param {Record<string, unknown>} source one trigger, condition or action
 * @param {string[]} keys the fields the editor shows
 * @returns {Record<string, string>} one row
 */
function toRow(source, keys) {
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
 * @param {Record<string, unknown>} source an action
 * @returns {{preset: string, json: string}} payload editor state
 */
function toPayload(source) {
  const payload = source?.payload;
  if (payload === undefined) return { preset: '', json: '' };
  if (typeof payload === 'string') return { preset: payload, json: '' };
  return { preset: 'object', json: JSON.stringify(payload, null, 2) };
}

const triggers = ref(toList(props.definition.trigger).map((trigger) => ({ fields: toRow(trigger, TRIGGER_FIELDS.map((f) => f.key)) })));
const conditions = ref(toList(props.definition.condition).map((condition) => ({ fields: toRow(condition, CONDITION_FIELDS.map((f) => f.key)) })));
const actions = ref(
  toList(props.definition.action).map((action) => ({
    fields: toRow(action, ACTION_FIELDS.map((f) => f.key)),
    payload: toPayload(action),
    payloadOff: action?.payload_off === undefined ? '' : JSON.stringify(action.payload_off, null, 2),
  })),
);

function addTrigger() {
  triggers.value.push({ fields: toRow({}, TRIGGER_FIELDS.map((f) => f.key)) });
}
function addCondition() {
  conditions.value.push({ fields: toRow({}, CONDITION_FIELDS.map((f) => f.key)) });
}
function addAction() {
  actions.value.push({ fields: toRow({}, ACTION_FIELDS.map((f) => f.key)), payload: { preset: 'turn_on', json: '' }, payloadOff: '' });
}

/**
 * @param {string} text raw input
 * @returns {string|number|boolean} the value the YAML would carry
 */
function parseScalar(text) {
  const trimmed = text.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed !== '' && !Number.isNaN(Number(trimmed)) && /^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  return trimmed;
}

/**
 * @param {Record<string, string>} row editable row
 * @param {string[]} keys the fields the editor shows
 * @returns {Record<string, unknown>} the definition entry, empty fields dropped
 */
function fromRow(row, keys) {
  const result = {};
  for (const key of keys) {
    const raw = row[key];
    if (raw === undefined || raw.trim() === '') continue;
    if (NUMBER_KEYS.has(key)) {
      result[key] = Number(raw);
    } else if (LIST_KEYS.has(key) && raw.includes(',')) {
      result[key] = raw.split(',').map((item) => parseScalar(item));
    } else {
      result[key] = parseScalar(raw);
    }
  }
  return result;
}

function buildDefinition() {
  const next = {
    trigger: triggers.value.map((trigger) => fromRow(trigger.fields, TRIGGER_FIELDS.map((f) => f.key))),
    action: actions.value.map((action) => {
      const entry = fromRow(action.fields, ACTION_FIELDS.map((f) => f.key));
      if (action.payload.preset === 'object') {
        if (action.payload.json.trim() !== '') entry.payload = JSON.parse(action.payload.json);
      } else if (action.payload.preset !== '') {
        entry.payload = action.payload.preset;
      }
      if (action.payloadOff.trim() !== '') entry.payload_off = JSON.parse(action.payloadOff);
      return entry;
    }),
  };
  const conditionList = conditions.value.map((condition) => fromRow(condition.fields, CONDITION_FIELDS.map((f) => f.key)));
  if (conditionList.length > 0) next.condition = conditionList;
  if (executeOnce.value) next.execute_once = true;
  if (!active.value) next.active = false;
  return next;
}

function save() {
  ERROR.value = undefined;
  let next;
  try {
    next = buildDefinition();
  } catch (error) {
    ERROR.value = `payload is not valid JSON: ${error.message}`;
    return;
  }
  if (next.trigger.length === 0 || next.trigger.every((trigger) => Object.keys(trigger).length === 0)) {
    ERROR.value = 'at least one trigger is required';
    return;
  }
  if (next.action.length === 0 || next.action.every((action) => Object.keys(action).length === 0)) {
    ERROR.value = 'at least one action is required';
    return;
  }
  emit('save', next);
}
</script>

<template>
  <div class="fd-scrim">
    <div class="fd-dialog">
      <h2 class="fd-subtitle">Edit “{{ name }}”</h2>
      <div v-if="ERROR" class="fd-error">{{ ERROR }}</div>

      <div class="fd-row fd-row-wrap">
        <label class="fd-note"><input v-model="active" type="checkbox" /> active</label>
        <label class="fd-note"><input v-model="executeOnce" type="checkbox" /> execute once</label>
      </div>

      <section class="fd-stack">
        <div class="fd-row">
          <div class="fd-label">Triggers</div>
          <span class="fd-spacer" />
          <button class="fd-btn fd-btn--sm" @click="addTrigger">Add trigger</button>
        </div>
        <div v-for="(trigger, index) in triggers" :key="`t${index}`" class="fd-card fd-stack">
          <div class="fd-row">
            <span class="fd-label">trigger {{ index + 1 }}</span>
            <span class="fd-spacer" />
            <button class="fd-btn fd-btn--sm fd-btn--danger" @click="triggers.splice(index, 1)">Remove</button>
          </div>
          <div class="fd-row fd-row-wrap">
            <div v-for="field in TRIGGER_FIELDS" :key="field.key" class="fd-field">
              <span class="fd-label">{{ field.label }}</span>
              <EntityPicker v-if="field.type === 'entity'" v-model="trigger.fields[field.key]" :options="entityOptions" />
              <input v-else v-model="trigger.fields[field.key]" class="fd-input" :type="field.type === 'number' ? 'number' : 'text'" />
            </div>
          </div>
        </div>
      </section>

      <section class="fd-stack">
        <div class="fd-row">
          <div class="fd-label">Conditions</div>
          <span class="fd-spacer" />
          <button class="fd-btn fd-btn--sm" @click="addCondition">Add condition</button>
        </div>
        <div v-for="(condition, index) in conditions" :key="`c${index}`" class="fd-card fd-stack">
          <div class="fd-row">
            <span class="fd-label">condition {{ index + 1 }}</span>
            <span class="fd-spacer" />
            <button class="fd-btn fd-btn--sm fd-btn--danger" @click="conditions.splice(index, 1)">Remove</button>
          </div>
          <div class="fd-row fd-row-wrap">
            <div v-for="field in CONDITION_FIELDS" :key="field.key" class="fd-field">
              <span class="fd-label">{{ field.label }}</span>
              <EntityPicker v-if="field.type === 'entity'" v-model="condition.fields[field.key]" :options="entityOptions" />
              <input v-else v-model="condition.fields[field.key]" class="fd-input" :type="field.type === 'number' ? 'number' : 'text'" />
            </div>
          </div>
        </div>
      </section>

      <section class="fd-stack">
        <div class="fd-row">
          <div class="fd-label">Actions</div>
          <span class="fd-spacer" />
          <button class="fd-btn fd-btn--sm" @click="addAction">Add action</button>
        </div>
        <div v-for="(action, index) in actions" :key="`a${index}`" class="fd-card fd-stack">
          <div class="fd-row">
            <span class="fd-label">action {{ index + 1 }}</span>
            <span class="fd-spacer" />
            <button class="fd-btn fd-btn--sm fd-btn--danger" @click="actions.splice(index, 1)">Remove</button>
          </div>
          <div class="fd-row fd-row-wrap">
            <div v-for="field in ACTION_FIELDS" :key="field.key" class="fd-field">
              <span class="fd-label">{{ field.label }}</span>
              <EntityPicker
                v-if="field.type === 'entity'"
                v-model="action.fields[field.key]"
                :options="entityOptions"
              />
              <EntityPicker
                v-else-if="field.type === 'scene'"
                v-model="action.fields[field.key]"
                :options="sceneOptions"
                placeholder="scene name"
              />
              <input v-else v-model="action.fields[field.key]" class="fd-input" :type="field.type === 'number' ? 'number' : 'text'" />
            </div>
            <label class="fd-field">
              <span class="fd-label">payload</span>
              <select v-model="action.payload.preset" class="fd-select">
                <option value="">none</option>
                <option value="turn_on">turn_on</option>
                <option value="turn_off">turn_off</option>
                <option value="toggle">toggle</option>
                <option value="object">object</option>
              </select>
            </label>
          </div>
          <label v-if="action.payload.preset === 'object'" class="fd-field">
            <span class="fd-label">payload JSON</span>
            <textarea v-model="action.payload.json" class="fd-input fd-input--mono" rows="3" />
          </label>
          <label class="fd-field">
            <span class="fd-label">payload_off JSON (optional)</span>
            <textarea v-model="action.payloadOff" class="fd-input fd-input--mono" rows="2" />
          </label>
        </div>
      </section>

      <div class="fd-row">
        <span class="fd-spacer" />
        <button class="fd-btn" @click="emit('cancel')">Cancel</button>
        <button class="fd-btn fd-btn--primary" @click="save">Validate and save</button>
      </div>
    </div>
  </div>
</template>
