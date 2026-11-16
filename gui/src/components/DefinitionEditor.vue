<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import EntityPicker from './EntityPicker.vue';
import { entityGroups } from '../discoveryOptions.js';
import {
  ACTION_FIELDS,
  CONDITION_FIELDS,
  TRIGGER_FIELDS,
  buildDefinition,
  definitionRows,
  definitionsEqual,
} from '../definitionModel.js';
import { seedEditor } from '../editorState.js';
import { takeFocus, trapTab as trapTabIn } from '../dialogFocus.js';

// A structured editor: every field the extension understands gets an input. There is deliberately
// no free-form YAML box, so a definition can only be saved in a shape the extension validates.
const props = defineProps({
  name: { type: String, default: '' },
  definition: { type: Object, required: true },
  // The hash of the definition above. It changes exactly when the content on disk changed, which is
  // what tells the editor its rows are stale and must be re-derived.
  hash: { type: String, default: undefined },
  discovery: { type: Object, default: undefined },
  // The names the engine validates against, i.e. scenes.yaml. z2m's own scenes are not offered:
  // a scene picked from them is refused on save.
  sceneNames: { type: Array, default: () => [] },
  error: { type: String, default: undefined },
  saving: { type: Boolean, default: false },
});

const entityOptions = computed(() => entityGroups(props.discovery));
const sceneOptions = computed(() =>
  props.sceneNames.length === 0
    ? []
    : [{ label: 'Scenes (scenes.yaml)', items: props.sceneNames.map((name) => ({ value: name, label: name })) }],
);

const emit = defineEmits(['cancel', 'save']);

const seed = seedEditor(props.definition);
const seededHash = ref(props.hash);
const nameValue = ref(props.name);
const creating = computed(() => props.name === '');
const triggers = ref(seed.triggers);
const conditions = ref(seed.conditions);
const actions = ref(seed.actions);
const executeOnce = ref(seed.executeOnce);
const active = ref(seed.active);
const ERROR = ref(undefined);
const submitting = ref(false);
const confirmingCancel = ref(false);
const dialogRef = ref(undefined);
let focusHandle;

// A refusal from the parent lands in this dialog's own error slot; the page's banner sits behind
// the scrim, where nobody can read it.
const errorText = computed(() => ERROR.value ?? props.error);

/**
 * Re-derive every row from the definition the page now holds, and adopt the hash that came with it.
 * A hash change means the content on disk changed, so an in-progress edit is replaced on purpose:
 * the person is told to review the version that is actually there.
 *
 * @param {Record<string, unknown>} definition the definition as just read
 * @param {string|undefined} hashValue its hash
 */
function reseed(definition, hashValue) {
  const rows = seedEditor(definition);
  triggers.value = rows.triggers;
  conditions.value = rows.conditions;
  actions.value = rows.actions;
  executeOnce.value = rows.executeOnce;
  active.value = rows.active;
  seededHash.value = hashValue;
}

watch(
  () => props.hash,
  () => reseed(props.definition, props.hash),
);

/**
 * @returns {Record<string, unknown>} the definition as edited; throws while the payload JSON does
 * not parse
 */
function currentDefinition() {
  return buildDefinition({
    triggers: triggers.value,
    conditions: conditions.value,
    actions: actions.value,
    executeOnce: executeOnce.value,
    active: active.value,
  });
}

const dirty = computed(() => {
  try {
    return !definitionsEqual(currentDefinition(), props.definition);
  } catch (_error) {
    return true;
  }
});

watch(
  () => props.error,
  (message) => {
    // The parent reports back through this prop: a refusal means the save is over.
    if (message) submitting.value = false;
  },
);

function onBeforeUnload(event) {
  if (!dirty.value) return;
  event.preventDefault();
  event.returnValue = '';
}

onMounted(() => {
  if (typeof document === 'undefined') return;
  focusHandle = takeFocus(dialogRef.value);
  if (typeof window !== 'undefined') window.addEventListener('beforeunload', onBeforeUnload);
});

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('beforeunload', onBeforeUnload);
  focusHandle?.restore();
});

function addTrigger() {
  triggers.value.push(...definitionRows({ trigger: [{}] }).triggers);
}
function addCondition() {
  conditions.value.push(...definitionRows({ condition: [{}] }).conditions);
}
function addAction() {
  const [action] = definitionRows({ action: [{ payload: 'turn_on' }] }).actions;
  actions.value.push(action);
}

/**
 * Keep Tab inside the dialog: a scrim is not a boundary for the keyboard on its own.
 *
 * @param {KeyboardEvent} event the Tab press
 */
function trapTab(event) {
  trapTabIn(event, dialogRef.value);
}

function requestCancel() {
  if (dirty.value) {
    confirmingCancel.value = true;
    return;
  }
  emit('cancel');
}

function save() {
  if (submitting.value || props.saving) return;
  ERROR.value = undefined;
  const target = nameValue.value.trim();
  if (creating.value && target === '') {
    ERROR.value = 'an automation needs a name';
    return;
  }
  let next;
  try {
    next = currentDefinition();
  } catch (error) {
    ERROR.value = `could not build the automation from these fields: ${error.message}`;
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
  submitting.value = true;
  // The hash the rows were seeded from travels with them: the parent refuses a save whose rows do
  // not belong to the version it holds, rather than writing them over it.
  emit('save', next, target, seededHash.value);
}
</script>

<template>
  <div class="fd-scrim">
    <div
      ref="dialogRef"
      class="fd-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fd-editor-title"
      @keydown.esc="requestCancel"
      @keydown.tab="trapTab"
    >
      <h2 id="fd-editor-title" class="fd-subtitle">
        {{ creating ? 'New automation' : `Edit “${name}”` }}
      </h2>
      <div v-if="errorText" class="fd-error" role="alert">{{ errorText }}</div>

      <label v-if="creating" class="fd-field">
        <span class="fd-label">name</span>
        <input v-model="nameValue" class="fd-input" autocomplete="off" />
      </label>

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
            <label v-for="field in TRIGGER_FIELDS" :key="field.key" class="fd-field">
              <span class="fd-label">{{ field.label }}</span>
              <EntityPicker v-if="field.type === 'entity'" v-model="trigger.fields[field.key]" :options="entityOptions" />
              <input v-else v-model="trigger.fields[field.key]" class="fd-input" :type="field.type === 'number' ? 'number' : 'text'" />
            </label>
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
            <label v-for="field in CONDITION_FIELDS" :key="field.key" class="fd-field">
              <span class="fd-label">{{ field.label }}</span>
              <EntityPicker v-if="field.type === 'entity'" v-model="condition.fields[field.key]" :options="entityOptions" />
              <input v-else v-model="condition.fields[field.key]" class="fd-input" :type="field.type === 'number' ? 'number' : 'text'" />
            </label>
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
            <label v-for="field in ACTION_FIELDS" :key="field.key" class="fd-field">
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
            </label>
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

      <div v-if="confirmingCancel" class="fd-card fd-stack">
        <div class="fd-note">You have unsaved changes. Close the editor and lose them?</div>
        <div class="fd-row">
          <span class="fd-spacer" />
          <button class="fd-btn" @click="confirmingCancel = false">Keep editing</button>
          <button class="fd-btn fd-btn--danger" @click="emit('cancel')">Discard changes</button>
        </div>
      </div>

      <div class="fd-row">
        <span class="fd-spacer" />
        <button class="fd-btn" @click="requestCancel">Cancel</button>
        <button class="fd-btn fd-btn--primary" :disabled="saving || submitting" @click="save">Validate and save</button>
      </div>
    </div>
  </div>
</template>
