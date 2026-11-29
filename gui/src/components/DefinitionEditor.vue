<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import EntityPicker from './EntityPicker.vue';
import { deviceProperties, entityGroups, propertyValueType } from '../discoveryOptions.js';
import {
  ACTION_KIND_FIELDS,
  CONDITION_KIND_FIELDS,
  NO_ACTION_MESSAGE,
  NO_TRIGGER_MESSAGE,
  SUN_CALC_VALUES,
  SUN_CONDITION_EVENTS,
  SUN_CONDITION_HELP,
  SUN_CONDITION_LABEL,
  TRIGGER_KIND_FIELDS,
  actionTargetMessage,
  buildDefinition,
  definitionRows,
  fieldsForRow,
  firstActionWithoutTarget,
  rowsChanged,
  sunCalcLabel,
  topLevelUnknownKeys,
  triggerCriterionMessage,
  unknownKeys,
  webhookUrlMessage,
} from '../definitionModel.js';
import { seedEditor } from '../editorState.js';
import { displayText } from '../format.js';
import { nameChanged } from '../saveFlow.js';
import { enterDialog, escapeIntent, trapTab as trapTabIn } from '../dialogFocus.js';

// A structured editor: every field the extension understands can be set, but a card shows only the
// fields the kind the person chose actually carries. Nothing becomes unreachable: each card has a
// "Show all fields" control that reveals the union, so a definition the schema allows is always
// reachable even when the kind detector would not have chosen that kind.
const props = defineProps({
  name: { type: String, default: '' },
  // The name a create starts with. A duplicate opens this dialog on the source's definition, so the
  // person begins from a suggestion that does not collide rather than an empty field. Edit mode
  // never reads it: its name is fixed and shown read-only.
  initialName: { type: String, default: '' },
  definition: { type: Object, required: true },
  // The hash of the definition above. It changes exactly when the content on disk changed, which is
  // what tells the editor its rows are stale and must be re-derived.
  hash: { type: String, default: undefined },
  discovery: { type: Object, default: undefined },
  // The names the engine validates against, i.e. scenes.yaml. z2m's own scenes are not offered:
  // a scene picked from them is refused on save.
  sceneNames: { type: Array, default: () => [] },
  error: { type: String, default: undefined },
  // Whether that error is a conflict: the rows are stale against the version on disk, so the
  // dialog also offers the reload that would replace them with it.
  conflict: { type: Boolean, default: false },
  // Bumped by the page when the rows must be re-derived from `definition` — a deliberate reload.
  // A plain `hash` change is not that: after a conflict the page adopts the disk hash so the next
  // save replaces it, and reseeding then would discard the edit the person chose to keep.
  reseedToken: { type: Number, default: 0 },
  saving: { type: Boolean, default: false },
  // The control that opened this dialog, remembered by the page before entering edit mode disabled
  // it. A disabled button cannot hold focus, so by the time the dialog mounts the document's active
  // element is `<body>`; restoring to that would put the keyboard nowhere.
  opener: { type: Object, default: undefined },
});

const entityOptions = computed(() => entityGroups(props.discovery));
const sceneOptions = computed(() =>
  props.sceneNames.length === 0
    ? []
    : [{ label: 'Scenes (scenes.yaml)', items: props.sceneNames.map((name) => ({ value: name, label: name })) }],
);

const emit = defineEmits(['cancel', 'reload', 'save']);

const seed = seedEditor(props.definition);
const seededHash = ref(props.hash);
// In edit mode the field is read-only and bound to `name`; in create mode this is what the person
// can change, seeded from the suggestion a duplicate carries.
const nameValue = ref(props.name !== '' ? props.name : props.initialName);
const creating = computed(() => props.name === '');
// A name of only whitespace has nothing to show and nothing the extension will save: `save()` trims
// the target to '' and `requireName` refuses it. The editor refuses first, with the one sentence
// that can fix it, instead of opening a form whose Save cannot succeed.
const unnameable = computed(() => !creating.value && String(props.name ?? '').trim() === '');
// Keys the automation carries that the editor has no field for, so the person can see that a save
// keeps them.
const definitionKeys = computed(() => topLevelUnknownKeys(props.definition));
const triggers = ref(seed.triggers);
const conditions = ref(seed.conditions);
const actions = ref(seed.actions);
const executeOnce = ref(seed.executeOnce);
// Read-only here on purpose: the detail page's Enable/Disable button is the only writer of `active`,
// and a checkbox in the editor would rewrite it from a field nobody touched.
const active = computed(() => props.definition?.active !== false);
const ERROR = ref(undefined);
const submitting = ref(false);
const confirmingCancel = ref(false);
const dialogRef = ref(undefined);
const nameInputRef = ref(undefined);
const errorRef = ref(undefined);
const confirmRef = ref(undefined);
let focusHandle;

// A card repeats its controls ("Kind", "Remove", "Show all fields"), so the visible label alone does
// not say which card a control belongs to. The suffix is part of the accessible name, not of the
// layout: read out, never seen.
// A refusal from the parent lands in this dialog's own error slot; the page's banner sits behind
// the scrim, where nobody can read it.
const errorText = computed(() => ERROR.value ?? props.error);

/**
 * Re-derive every row from the definition the page now holds, and adopt the hash that came with it.
 * Only a deliberate reload gets here: the person asked for the version on disk, so the rows they
 * had are replaced on purpose.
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
  seededHash.value = hashValue;
}

// A new hash means the content on disk moved. The rows stay as they are and adopt it: that is what
// makes the next save replace the version on disk instead of being refused under a stale hash.
// Re-deriving them here would throw away the edit this path exists to keep.
watch(
  () => props.hash,
  (value) => {
    seededHash.value = value;
  },
);

watch(
  () => props.reseedToken,
  () => reseed(props.definition, props.hash),
);

/**
 * Whether a revealed field can be edited. The reveal is a look at what else the schema holds, not a
 * second way in: a field outside the card's kind is never sent, so letting it be typed would save
 * a change that silently disappears.
 *
 * @param {{kind: string}} row the card
 * @param {Array<{key: string}>} kindFields the fields of the card's kind
 * @param {string} key the field being rendered
 * @returns {boolean} whether it may be edited
 */
function editable(row, kindFields, key) {
  return kindFields.some((field) => field.key === key);
}

/**
 * Switch a card to another kind.
 *
 * Nothing is cleared: a trigger may carry a time and an entity at once, and the engine registers
 * both, so switching the select must not delete what the person cannot see. The save writes only
 * the kind's fields (plus whatever the entry already had), which is what keeps a stale value from
 * reaching the file. Picking `Sun` seeds a sun value so the card has one to show; picking `Time`
 * leaves a sun word in the field for the person to replace.
 *
 * @param {{fields: Record<string, unknown>, kind: string}} row the card being changed
 * @param {'trigger'|'condition'|'action'} scope which list it belongs to
 * @param {string} kind the kind now selected
 */
function onKindChange(row, scope, kind) {
  row.kind = kind;
  if (scope === 'trigger' && kind === 'suncalc') {
    const time = String(row.fields.time ?? '').trim();
    if (!SUN_CALC_VALUES.includes(time)) row.fields.time = 'sunset';
  }
  if (scope === 'action' && kind === 'webhook') {
    // The engine accepts POST only, and a preset payload (`turn_on`) is not a body a webhook can
    // send, so the card starts from the two values it can actually write.
    if (String(row.fields.method ?? '').trim() === '') row.fields.method = 'POST';
    if (row.payload.preset !== '' && row.payload.preset !== 'object') row.payload = { preset: '', json: '' };
  }
  if (scope === 'condition') {
    // A condition is one kind, unlike a trigger: the engine refuses a sun condition combined with
    // before, between or weekday, and it reads `after` as true/false on a sun condition and as a
    // clock time on a time condition. So the fields of the kind being left go, rather than being
    // saved into a rule the engine would refuse.
    if (kind === 'sun') {
      for (const key of ['before', 'between', 'weekday']) row.fields[key] = '';
      if (row.fields.after !== 'true' && row.fields.after !== 'false') row.fields.after = '';
      if (!SUN_CONDITION_EVENTS.some((event) => event.value === String(row.fields.sun ?? '').trim())) {
        row.fields.sun = 'sunset';
      }
    } else {
      row.fields.sun = '';
      row.fields.offset = '';
      if (row.fields.after === 'true' || row.fields.after === 'false') row.fields.after = '';
    }
  }
}

/**
 * The first webhook card the engine would refuse, in the card's own words.
 *
 * The URL is the whole action: without one it can never fire, and a value that is not http(s) is a
 * URL the engine will not call. Both are refused here, before a request, so the person reads the
 * sentence beside the field rather than a schema path.
 *
 * @returns {string|undefined} the refusal, or undefined when every webhook card is callable
 */
function webhookProblem() {
  for (const [index, row] of actions.value.entries()) {
    if (row.kind !== 'webhook') continue;
    const url = String(row.fields.webhook ?? '').trim();
    if (url === '') return webhookUrlMessage(index);
    if (!/^https?:\/\//i.test(url)) return webhookUrlMessage(index, 'scheme');
  }
  return undefined;
}

/**
 * Keep the payload editor's preset in step with the webhook card's JSON field.
 *
 * The payload select is hidden for a webhook: its presets are device commands, and the engine sends
 * whatever JSON the field holds as the request body. An empty field means no body at all.
 *
 * @param {{payload: {preset: string, json: string}}} row the action card
 * @param {string} value the JSON text now in the field
 */
function onWebhookPayload(row, value) {
  row.payload.json = value;
  row.payload.preset = value.trim() === '' ? '' : 'object';
}

/**
 * Whether a trigger card has anything to watch. The engine refuses a trigger carrying none of
 * action, attribute and state, and its refusal names the schema path rather than the dialog's
 * words, so the card says it first.
 *
 * @param {{fields: Record<string, unknown>}} row the trigger card
 * @returns {boolean} whether a criterion is filled in
 */
function triggerHasCriterion(row) {
  return ['action', 'attribute', 'state'].some((key) => String(row.fields?.[key] ?? '').trim() !== '');
}

// The comparisons whose value type the Discovery model can name. `Above` and `Below` are number
// inputs already, so their type is not in question.
const TYPED_COMPARISONS = new Set(['equal', 'not_equal']);

/**
 * The properties the card's picked device exposes, for the datalist beside its Attribute field.
 * Empty when the Discovery model holds no entry for the entity, which leaves the field exactly as
 * it was: the datalist is help, never a list the field is limited to.
 *
 * @param {{fields: Record<string, unknown>}} row the card
 * @returns {string[]} the property names
 */
function propertiesFor(row) {
  return deviceProperties(props.discovery, row?.fields?.entity);
}

/**
 * The value type a comparison on this card expects, in words, when the Discovery model says. The
 * property read is `attribute`, or `state` when the card names no attribute; a property the picked
 * device does not expose says nothing.
 *
 * @param {{fields: Record<string, unknown>}} row the card
 * @returns {string|undefined} e.g. `a number`, or undefined when the model does not know
 */
function comparisonType(row) {
  const attribute = String(row?.fields?.attribute ?? '').trim();
  const property = attribute !== '' ? attribute : 'state';
  if (!propertiesFor(row).includes(property)) return undefined;
  return propertyValueType(property);
}

/**
 * The type words a comparison field's label carries, e.g. ` (a number)`. Empty for a field that is
 * not a comparison, and for one the Discovery model cannot type.
 *
 * @param {string} key the field's key
 * @param {{fields: Record<string, unknown>}} row the card
 * @returns {string} the label suffix, or the empty string
 */
function comparisonSuffix(key, row) {
  if (!TYPED_COMPARISONS.has(key)) return '';
  const type = comparisonType(row);
  return type ? ` (${type})` : '';
}

/**
 * @returns {Record<string, unknown>} the definition as edited; throws while the payload JSON does
 * not parse
 */
function currentDefinition() {
  return buildDefinition(editorState());
}

// Every clock field takes the `HH:MM` a person writes and writes the `HH:MM:SS` the engine requires,
// so every clock field says so. A span field names both halves.
const CLOCK_HINTS = {
  time: '07:30 or 07:30:00',
  after: '07:30 or 07:30:00',
  before: '07:30 or 07:30:00',
  between: '20:00-08:00 or 20:00:00-08:00:00',
};

/**
 * @param {string} key a field key
 * @returns {string|undefined} the format hint that field carries, if it is a clock field
 */
function clockHint(key) {
  return CLOCK_HINTS[key];
}

/**
 * The state `buildDefinition` reads: the rows as they stand now, and the definition they came from.
 *
 * @returns {object} the editor state a save or a comparison is built from
 */
function editorState() {
  return {
    triggers: triggers.value,
    conditions: conditions.value,
    actions: actions.value,
    executeOnce: executeOnce.value,
    active: active.value,
    // The automation as it arrived, so keys the editor has no field for survive the save and an
    // untouched editor compares equal to the file it read.
    source: props.definition,
  };
}

const dirty = computed(() => {
  // A typed name is work too. A create holds nothing else until a row is touched, so a dirty flag
  // that read only the rows let a reload throw the name away without asking.
  if (nameChanged({ creating: creating.value, typed: nameValue.value, seeded: props.initialName })) return true;
  try {
    return rowsChanged(editorState());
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

// A refusal is rendered at the top of a dialog that can be scrolled far down, so without this the
// person presses Save and sees nothing. Bring the alert into view when it appears.
watch(errorText, async (message) => {
  if (!message || typeof document === 'undefined') return;
  await nextTick();
  errorRef.value?.scrollIntoView?.({ block: 'nearest' });
});

// The confirm card sits at the end of a body that scrolls, above the fixed actions row, so a press
// of Cancel on a long definition asked the question below the fold: the editor looked unchanged and
// the button looked broken. Bring the card into view when it appears, the way the error slot is.
watch(confirmingCancel, async (shown) => {
  if (!shown || typeof document === 'undefined') return;
  await nextTick();
  confirmRef.value?.scrollIntoView?.({ block: 'nearest' });
});

function onBeforeUnload(event) {
  if (!dirty.value) return;
  event.preventDefault();
  event.returnValue = '';
}

onMounted(() => {
  if (typeof document === 'undefined') return;
  const dialog = dialogRef.value;
  // The dialog keeps its scroll position across an open: a second automation would otherwise start
  // wherever the last one was left, with the title scrolled away.
  if (dialog) dialog.scrollTop = 0;
  // The page behind the scrim leaves the accessibility tree, and focus moves in. The handle clears
  // `inert` before handing focus back, which is the order a browser needs. The opener is passed in
  // rather than read here: edit mode disables the Edit button before this dialog mounts, and a
  // disabled button has already lost focus.
  focusHandle = enterDialog(dialog, undefined, props.opener);
  // Create mode starts at the name, which is the first thing the person has to decide. Edit mode
  // starts on the dialog itself, so the title stays in view and nothing is prefilled over.
  const target = creating.value ? nameInputRef.value : dialog;
  if (typeof target?.focus === 'function') target.focus();
  if (typeof window !== 'undefined') window.addEventListener('beforeunload', onBeforeUnload);
});

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') window.removeEventListener('beforeunload', onBeforeUnload);
  focusHandle?.restore();
});

const rowNote = ref('');

function addTrigger() {
  triggers.value.push(...definitionRows({ trigger: [{}] }).triggers);
  rowNote.value = `Trigger ${triggers.value.length} added.`;
}
function addCondition() {
  conditions.value.push(...definitionRows({ condition: [{}] }).conditions);
  rowNote.value = `Condition ${conditions.value.length} added.`;
}
function addAction() {
  const [action] = definitionRows({ action: [{ payload: 'turn_on' }] }).actions;
  actions.value.push(action);
  rowNote.value = `Action ${actions.value.length} added.`;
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
  if (escapeIntent(dirty.value) === 'confirm') {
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
    ERROR.value = 'Give the automation a name before saving.';
    return;
  }
  let next;
  try {
    next = currentDefinition();
  } catch (_error) {
    ERROR.value = "One of the payload fields isn't valid JSON. Check the payload fields and save again.";
    return;
  }
  // A card on screen is filled, not added: only a list with no row at all is "add". The empty card
  // already carries a note saying what it needs, so the refusal names that card rather than telling
  // the person to create one they can see.
  if (next.trigger.length === 0) {
    ERROR.value = NO_TRIGGER_MESSAGE;
    return;
  }
  const blankTrigger = next.trigger.findIndex((trigger) => Object.keys(trigger).length === 0);
  if (blankTrigger !== -1) {
    ERROR.value = triggerCriterionMessage(blankTrigger);
    return;
  }
  if (next.action.length === 0) {
    ERROR.value = NO_ACTION_MESSAGE;
    return;
  }
  const webhook = webhookProblem();
  if (webhook !== undefined) {
    ERROR.value = webhook;
    return;
  }
  const withoutTarget = firstActionWithoutTarget(next);
  if (withoutTarget !== -1) {
    ERROR.value = actionTargetMessage(withoutTarget);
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
      tabindex="-1"
      @keydown.esc="requestCancel"
      @keydown.tab="trapTab"
    >
      <h2 id="fd-editor-title" class="fd-subtitle">
        {{ creating ? 'New automation' : `Edit “${displayText(name)}”` }}
      </h2>
      <div v-if="errorText" ref="errorRef" class="fd-error" role="alert">{{ errorText }}</div>
      <!-- Adding a row grows the form and moves nothing the person can hear; this says which row
           arrived. Mounted with the dialog, so the first Add is a change to an existing region. -->
      <span class="fd-sr-only" role="status" data-testid="editor-announcement">{{ rowNote }}</span>
      <div v-if="conflict" class="fd-row" data-testid="conflict-actions">
        <span class="fd-spacer" />
        <button class="fd-btn fd-btn--sm" @click="emit('reload')">Load the saved version</button>
      </div>

      <!-- A name of only whitespace cannot be saved from here, so the form is not offered. The
           sentence names the only place the name can be fixed. -->
      <div v-if="unnameable" class="fd-error" data-testid="unnameable" role="alert">
        This automation's name has no visible characters, and the extension will not save it. Fix
        its name in automations.yaml, then reload this page.
      </div>

      <template v-else>
      <label v-if="creating" class="fd-field">
        <span class="fd-label">Name</span>
        <input ref="nameInputRef" v-model="nameValue" class="fd-input" autocomplete="off" />
      </label>
      <label v-else class="fd-field">
        <span class="fd-label">Name</span>
        <input class="fd-input" :value="name" disabled />
      </label>
      <!-- The field is read-only, so it says why and names the path that does work. A rename is two
           writes (create under the new name, remove the old one), and a failure between them leaves
           two automations; the extension refuses a save whose hash belongs to another name. -->
      <p v-if="!creating" class="fd-note" data-testid="automation-rename-note">
        An automation's name cannot change here: a rename is a new automation plus a removal of the
        old one, and the two writes can fail apart. Duplicate it, name the copy, then remove this
        one.
      </p>

      <div class="fd-section fd-stack">
        <div class="fd-label">Behaviour</div>
        <!-- The status is prose, not a bare word beside the checkbox: "Active" next to a control reads
             as that control's label, and this checkbox never turns the automation on or off. -->
        <div class="fd-note">
          {{ active ? 'This automation will be active when saved.' : 'This automation is inactive; saving keeps it inactive.' }}
        </div>
        <label class="fd-note">
          <input v-model="executeOnce" type="checkbox" class="fd-check" /> Run once, then stop until re-armed
        </label>
      </div>
      <!-- Keys the automation carries that no field here shows, such as a hand-written
           `description`. A save keeps them, and the dialog says so. -->
      <div v-if="definitionKeys.length" class="fd-note" data-testid="kept-keys-automation">
        Kept as written: {{ definitionKeys.join(', ') }}
      </div>

      <section class="fd-stack">
        <div class="fd-row">
          <div class="fd-label">Triggers</div>
          <span class="fd-spacer" />
          <button class="fd-btn fd-btn--sm" @click="addTrigger">Add trigger</button>
        </div>
        <div v-for="(trigger, index) in triggers" :key="`t${index}`" class="fd-card fd-stack">
          <div class="fd-row">
            <span class="fd-label">Trigger {{ index + 1 }}</span>
            <span class="fd-spacer" />
            <label class="fd-note">
              <input v-model="trigger.showAll" type="checkbox" class="fd-check" /> Show all fields<span class="fd-sr-only"> for trigger {{ index + 1 }}</span>
            </label>
            <button class="fd-btn fd-btn--sm fd-btn--quiet" :aria-label="`Remove trigger ${index + 1}`" @click="triggers.splice(index, 1)">Remove</button>
          </div>
          <div class="fd-row fd-row-wrap">
            <label class="fd-field">
              <span class="fd-label">Kind<span class="fd-sr-only"> for trigger {{ index + 1 }}</span></span>
              <select class="fd-select" :value="trigger.kind" @change="onKindChange(trigger, 'trigger', $event.target.value)">
                <option value="event">Event</option>
                <option value="time">Time</option>
                <option value="suncalc">Sun</option>
              </select>
            </label>
            <label v-for="field in fieldsForRow(trigger, 'trigger')" :key="field.key" class="fd-field">
              <span class="fd-label">{{ field.label }}{{ comparisonSuffix(field.key, trigger) }}<span class="fd-sr-only"> for trigger {{ index + 1 }}</span></span>
              <EntityPicker
                v-if="field.type === 'entity'"
                v-model="trigger.fields[field.key]"
                :options="entityOptions"
                :disabled="!editable(trigger, TRIGGER_KIND_FIELDS[trigger.kind], field.key)"
              />
              <select
                v-else-if="field.key === 'time' && trigger.kind === 'suncalc'"
                class="fd-select"
                :value="trigger.fields.time"
                :disabled="!editable(trigger, TRIGGER_KIND_FIELDS[trigger.kind], field.key)"
                @change="trigger.fields.time = $event.target.value"
              >
                <option v-for="value in SUN_CALC_VALUES" :key="value" :value="value">{{ sunCalcLabel(value) }}</option>
              </select>
              <input
                v-else
                v-model="trigger.fields[field.key]"
                class="fd-input"
                :type="field.type === 'number' ? 'number' : 'text'"
                :step="field.step"
                :placeholder="clockHint(field.key)"
                :list="field.key === 'attribute' && propertiesFor(trigger).length ? `trigger-properties-${index}` : undefined"
                :disabled="!editable(trigger, TRIGGER_KIND_FIELDS[trigger.kind], field.key)"
              />
            </label>
            <datalist :id="`trigger-properties-${index}`">
              <option v-for="property in propertiesFor(trigger)" :key="property" :value="property" />
            </datalist>
          </div>
          <!-- The vocabulary the card asks for, from the Discovery model: a person does not know that
               Attribute is an expose property or what an Action value looks like. The field stays free
               text; this only names what the picked device reports. -->
          <div v-if="propertiesFor(trigger).length" class="fd-note" data-testid="trigger-properties">
            This device reports: {{ propertiesFor(trigger).join(', ') }}. Attribute takes one of these. Action matches the
            device's action value (such as on or off), and State matches its state.
          </div>
          <!-- Keys the editor has no field for are kept as written, not dropped on save. The card
               says so rather than hiding the fact that the file carries more than it shows. -->
          <div v-if="unknownKeys(trigger, 'trigger').length" class="fd-note" data-testid="kept-keys">
            Kept as written: {{ unknownKeys(trigger, 'trigger').join(', ') }}
          </div>
          <!-- The engine refuses a trigger with no criterion and names a schema path nobody can act
               on. The card says it in the dialog's own words while the card is still empty. -->
          <div
            v-if="trigger.kind === 'event' && !triggerHasCriterion(trigger)"
            class="fd-note"
            data-testid="trigger-criterion-note"
          >
            Fill Action, Attribute or State so the trigger has something to watch.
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
            <span class="fd-label">Condition {{ index + 1 }}</span>
            <span class="fd-spacer" />
            <label class="fd-note">
              <input v-model="condition.showAll" type="checkbox" class="fd-check" /> Show all fields<span class="fd-sr-only"> for condition {{ index + 1 }}</span>
            </label>
            <button class="fd-btn fd-btn--sm fd-btn--quiet" :aria-label="`Remove condition ${index + 1}`" @click="conditions.splice(index, 1)">Remove</button>
          </div>
          <div class="fd-row fd-row-wrap">
            <label class="fd-field">
              <span class="fd-label">Kind<span class="fd-sr-only"> for condition {{ index + 1 }}</span></span>
              <select class="fd-select" :value="condition.kind" @change="onKindChange(condition, 'condition', $event.target.value)">
                <option value="entity">Device</option>
                <option value="time">Time</option>
                <option value="sun">{{ SUN_CONDITION_LABEL }}</option>
              </select>
            </label>
            <label v-for="field in fieldsForRow(condition, 'condition')" :key="field.key" class="fd-field">
              <span class="fd-label">{{ field.label }}{{ comparisonSuffix(field.key, condition) }}<span class="fd-sr-only"> for condition {{ index + 1 }}</span></span>
              <EntityPicker
                v-if="field.type === 'entity'"
                v-model="condition.fields[field.key]"
                :options="entityOptions"
                :disabled="!editable(condition, CONDITION_KIND_FIELDS[condition.kind], field.key)"
              />
              <!-- The engine accepts sunrise and sunset only, so the field offers the two values it
                   may carry rather than a text box that invites a third. -->
              <select
                v-else-if="condition.kind === 'sun' && field.key === 'sun'"
                class="fd-select"
                :value="condition.fields.sun"
                :disabled="!editable(condition, CONDITION_KIND_FIELDS[condition.kind], field.key)"
                @change="condition.fields.sun = $event.target.value"
              >
                <option v-for="event in SUN_CONDITION_EVENTS" :key="event.value" :value="event.value">{{ event.label }}</option>
              </select>
              <!-- `after` is a true/false flag on a sun condition. An untouched card keeps the empty
                   row value so an unchanged save writes the file it read; the engine's own default is
                   "after". -->
              <select
                v-else-if="condition.kind === 'sun' && field.key === 'after'"
                class="fd-select"
                :value="condition.fields.after === 'false' ? 'false' : 'true'"
                :disabled="!editable(condition, CONDITION_KIND_FIELDS[condition.kind], field.key)"
                @change="condition.fields.after = $event.target.value"
              >
                <option value="true">After</option>
                <option value="false">Before</option>
              </select>
              <input
                v-else
                v-model="condition.fields[field.key]"
                class="fd-input"
                :type="field.type === 'number' ? 'number' : 'text'"
                :step="field.step"
                :placeholder="clockHint(field.key)"
                :list="field.key === 'attribute' && propertiesFor(condition).length ? `condition-properties-${index}` : undefined"
                :disabled="!editable(condition, CONDITION_KIND_FIELDS[condition.kind], field.key)"
              />
            </label>
            <datalist :id="`condition-properties-${index}`">
              <option v-for="property in propertiesFor(condition)" :key="property" :value="property" />
            </datalist>
          </div>
          <!-- The day boundary and the place the engine needs, in one sentence beside the controls
               that set them. -->
          <div v-if="condition.kind === 'sun'" class="fd-note" data-testid="sun-condition-help">
            {{ SUN_CONDITION_HELP }}
          </div>
          <div v-if="unknownKeys(condition, 'condition').length" class="fd-note" data-testid="kept-keys">
            Kept as written: {{ unknownKeys(condition, 'condition').join(', ') }}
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
            <span class="fd-label">Action {{ index + 1 }}</span>
            <span class="fd-spacer" />
            <label class="fd-note">
              <input v-model="action.showAll" type="checkbox" class="fd-check" /> Show all fields<span class="fd-sr-only"> for action {{ index + 1 }}</span>
            </label>
            <button class="fd-btn fd-btn--sm fd-btn--quiet" :aria-label="`Remove action ${index + 1}`" @click="actions.splice(index, 1)">Remove</button>
          </div>
          <div class="fd-row fd-row-wrap">
            <label class="fd-field">
              <span class="fd-label">Kind<span class="fd-sr-only"> for action {{ index + 1 }}</span></span>
              <select class="fd-select" :value="action.kind" @change="onKindChange(action, 'action', $event.target.value)">
                <option value="entity">Device</option>
                <option value="scene">Scene</option>
                <option value="webhook">Home Assistant webhook</option>
              </select>
            </label>
            <label v-for="field in fieldsForRow(action, 'action')" :key="field.key" class="fd-field">
              <span class="fd-label">{{ field.label }}<span class="fd-sr-only"> for action {{ index + 1 }}</span></span>
              <EntityPicker
                v-if="field.type === 'entity'"
                v-model="action.fields[field.key]"
                :options="entityOptions"
                :disabled="!editable(action, ACTION_KIND_FIELDS[action.kind], field.key)"
              />
              <EntityPicker
                v-else-if="field.type === 'scene'"
                v-model="action.fields[field.key]"
                :options="sceneOptions"
                placeholder="scene name"
                :disabled="!editable(action, ACTION_KIND_FIELDS[action.kind], field.key)"
              />
              <!-- A webhook sends POST only, so the field offers the one value it may carry rather
                   than a text box that invites one the engine would refuse. -->
              <select
                v-else-if="field.key === 'method' && action.kind === 'webhook'"
                class="fd-select"
                :value="action.fields.method"
                :disabled="!editable(action, ACTION_KIND_FIELDS[action.kind], field.key)"
                @change="action.fields.method = $event.target.value"
              >
                <option value="POST">POST</option>
              </select>
              <input
                v-else
                v-model="action.fields[field.key]"
                class="fd-input"
                :type="field.type === 'number' ? 'number' : 'text'"
                :step="field.step"
                :placeholder="field.key === 'timeout' ? '10' : undefined"
                :disabled="!editable(action, ACTION_KIND_FIELDS[action.kind], field.key)"
              />
            </label>
            <label v-if="action.kind !== 'webhook'" class="fd-field">
              <span class="fd-label">Payload<span class="fd-sr-only"> for action {{ index + 1 }}</span></span>
              <select v-model="action.payload.preset" class="fd-select">
                <option value="">none</option>
                <option value="turn_on">turn_on</option>
                <option value="turn_off">turn_off</option>
                <option value="toggle">toggle</option>
                <option value="object">object</option>
              </select>
            </label>
          </div>
          <!-- A webhook carries its request body as JSON and nothing else: the device payload
               presets do not apply, and there is no inverse payload to send later. -->
          <label v-if="action.kind === 'webhook'" class="fd-field">
            <span class="fd-label">Message sent with the request (JSON, optional)<span class="fd-sr-only"> for action {{ index + 1 }}</span></span>
            <textarea
              :value="action.payload.json"
              class="fd-input fd-input--mono"
              rows="3"
              @input="onWebhookPayload(action, $event.target.value)"
            />
          </label>
          <label v-else-if="action.payload.preset === 'object'" class="fd-field">
            <span class="fd-label">Payload JSON<span class="fd-sr-only"> for action {{ index + 1 }}</span></span>
            <textarea v-model="action.payload.json" class="fd-input fd-input--mono" rows="3" />
          </label>
          <label v-if="action.kind !== 'webhook'" class="fd-field">
            <span class="fd-label">Payload when turning off (JSON, optional)<span class="fd-sr-only"> for action {{ index + 1 }}</span></span>
            <textarea v-model="action.payloadOff" class="fd-input fd-input--mono" rows="2" />
          </label>
          <!-- The URL is the Home Assistant webhook, and Home Assistant owns whatever it switches on.
               The sentence says both, and says that the console cannot see the outcome, so nobody
               reads "requested" as "the house is in guest mode". -->
          <div v-if="action.kind === 'webhook'" class="fd-note" data-testid="webhook-note">
            The URL is a Home Assistant webhook. Home Assistant runs whatever that webhook switches on,
            and this console cannot see whether it did; a run only reports that the request was sent.
            The address is a secret: anyone who has it can fire it, so it is shown in full only here.
          </div>
          <div v-if="unknownKeys(action, 'action').length" class="fd-note" data-testid="kept-keys">
            Kept as written: {{ unknownKeys(action, 'action').join(', ') }}
          </div>
        </div>
      </section>

      <div v-if="confirmingCancel" ref="confirmRef" class="fd-card fd-stack">
        <div class="fd-note">You have unsaved changes. Close the editor and lose them?</div>
        <div class="fd-row">
          <span class="fd-spacer" />
          <button class="fd-btn" @click="confirmingCancel = false">Keep editing</button>
          <button class="fd-btn fd-btn--danger" @click="emit('cancel')">Discard changes</button>
        </div>
      </div>
      </template>

      <div class="fd-row fd-dialog-actions">
        <span class="fd-spacer" />
        <button class="fd-btn" @click="requestCancel">{{ unnameable ? 'Close' : 'Cancel' }}</button>
        <button v-if="!unnameable" class="fd-btn fd-btn--primary" :disabled="saving || submitting" @click="save">Save</button>
      </div>
    </div>
  </div>
</template>
