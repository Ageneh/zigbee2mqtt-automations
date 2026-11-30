<script>
import { api } from '../api.js';
import { mutationRefusal } from '../authorization.js';
import { displayText, loadErrorSentence, STALE_WRITE_SENTENCE, staleWriteRefusal } from '../format.js';

/**
 * The words a row shows for its name. A name of only whitespace renders as nothing, which left a
 * row whose button had no visible box and could not be clicked; such a row says "Unnamed" instead.
 * The automation's real name stays the value the row opens, so the placeholder never reaches a save.
 *
 * @param {string} name the automation's name
 * @returns {string} the name, or a placeholder when it has no visible characters
 */
export function displayName(name) {
  const text = displayText(name);
  return text.trim() === '' ? 'Unnamed automation' : text;
}

/**
 * The row controls' behaviour, in one object a test can drive without a browser.
 *
 * The row's pill is never written here. The list re-renders from the state frame the extension
 * publishes, so a local copy of `active` could only disagree with it: the request goes out, and the
 * pill follows what comes back. `busy`, `errors` and `results` are the list's own handles, keyed by
 * automation name, so one row's request neither disables another row nor overwrites its sentence.
 * `errors` is a refusal or a failure and is announced as one; `results` is the success sentence the
 * row shows where the person pressed, so a write that works stops being silent.
 *
 * @param {{api: object, props: object, state: {busy: object, errors: object, results?: object}}} input
 *   the request layer, the list's props and its reactive handles
 * @returns {{toggle: (automation: Record<string, any>) => Promise<void>}} the action the row's
 *   control calls
 */
export function createListActions({ api, props, state }) {
  const { busy, errors, results = {} } = state;

  /**
   * Turn one automation on or off, from its own row.
   *
   * A caller who cannot change anything is told so where they pressed, and nothing is sent: the
   * server would refuse the request, and a round-trip to read a sentence the console already holds
   * is a refusal the person pays for.
   *
   * @param {Record<string, any>} automation the row's summary, as the extension published it
   * @returns {Promise<void>} settles when the request does, or at once on a refusal
   */
  async function toggle(automation) {
    const { name } = automation;
    const refusal = mutationRefusal({ canMutate: props.canMutate, refusal: props.refusal });
    if (refusal !== undefined) {
      delete results[name];
      errors[name] = { kind: 'refusal', message: refusal };
      return;
    }
    if (busy[name] === true) return;
    busy[name] = true;
    delete errors[name];
    delete results[name];
    try {
      // The sentence says what the press did, in the same verb as the control. It is not a claim
      // about the pill: that still follows the state the extension publishes.
      // The row's own hash goes with the request: if the definition moved since this row was drawn
      // (an edit saved from another tab), the extension refuses instead of writing a version the
      // person never saw.
      const hash = automation.definition_hash;
      if (automation.active) {
        await api.disable(name, hash);
        results[name] = { message: `Disabled “${displayName(name)}”.` };
      } else {
        await api.enable(name, hash);
        // A rule the extension refused at load cannot be armed: the write records the owner's wish,
        // and the next load arms it once the refusal is gone. Saying only "Enabled" would be the
        // silent success this console exists to remove, so the row says it will not fire yet and
        // repeats the extension's own reason.
        const loadError = loadErrorSentence(automation.load_error);
        results[name] = {
          message: loadError
            ? `Enabled “${displayName(name)}”, but it will not fire until the refusal is fixed. ${loadError}`
            : `Enabled “${displayName(name)}”.`,
        };
      }
    } catch (failure) {
      // The message, never the structured details: the server already puts what it wants said into
      // the message. A stale hash is the one refusal whose engine sentence is not a householder's,
      // so it is said in this console's words and names what to do. The pill is left as the
      // published state says, because it was never written here.
      errors[name] = {
        kind: 'failure',
        message: staleWriteRefusal(failure.message) ? STALE_WRITE_SENTENCE : failure.message,
      };
    } finally {
      delete busy[name];
    }
  }

  return { toggle };
}
</script>

<script setup>
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { filterAutomations, normaliseQuery } from '../automationFilter.js';
import { keepFocusAcrossBusy } from '../dialogFocus.js';
import { readFirstRunSeen, storageOrUndefined, storeFirstRunSeen } from '../firstRun.js';
import { blockedSentence, displayText, errorKind, errorLabel, errorPill, formatTime, isStaleListState, kindLabel, lastErrorSentence, loadErrorSentence, nextFireView, outcomeText, passedNextFireSentence, relative, shiftNote, staleConnectionClause, zoneLabel } from '../format.js';
import AutomationDetail from './AutomationDetail.vue';

const props = defineProps({
  automations: { type: Array, default: () => [] },
  // Whether the console has received the extension's published state at all. Without it an empty
  // list would claim that nothing is published, which is a different fact from "not loaded yet".
  loaded: { type: Boolean, default: false },
  connected: { type: Boolean, default: false },
  // The shell's one answer to "what is this list showing", so the list does not have to guess it
  // from `loaded` and `connected` and disagree with the rest of the console.
  listState: { type: String, default: undefined },
  // Whether the console's stream ever reported a connection. A console that never heard one did
  // not lose a connection, and its last-known rows must not say it did.
  hasConnected: { type: Boolean, default: undefined },
  // The devices discovery knows, so an error naming `#lamp_hall#` can say the friendly name.
  devices: { type: Array, default: () => [] },
  // The clock relative times are measured against. The shell refreshes it; reading `Date.now()`
  // here would let a page left open keep saying "in 47 min" an hour after it was true.
  now: { type: Number, default: () => Date.now() },
  // The filter the list opens with. The input below changes it from the page itself; the shell
  // passes a value so a render can start already narrowed.
  filter: { type: String, default: '' },
  // What this caller may change, as the console asked the server when it loaded and after every
  // reconnect. `undefined` means the question has not been answered, and a row behaves as it always
  // has rather than refusing someone who may well be an administrator.
  canMutate: { type: Boolean, default: undefined },
  // Whether this caller may run an automation. A handed-over link may run and nothing else.
  canRun: { type: Boolean, default: undefined },
  // A run-only console turns its edit controls off; the shell states the reason once.
  viewOnly: { type: Boolean, default: false },
  // The server's own sentence for that refusal, so a caller who cannot change anything reads it
  // where they pressed instead of paying a round-trip to be refused.
  refusal: { type: String, default: undefined },
  // The row feedback a server render is given: a refusal, a failure or a success per automation
  // name. Pressing a control needs a browser, so this is how the three states can be inspected
  // without one, the way the scene page takes a seeded `runResult`.
  toggleFeedback: { type: Object, default: undefined },
  // The automation whose detail was just left, so the row that opened it takes focus back. The
  // shell sets it on open and clears it here once the row has focus, so a plain mount steals nothing.
  returnFocusName: { type: String, default: undefined },
  // The names a duplicate checks a suggested copy name against, so it offers one nothing holds.
  names: { type: Array, default: () => [] },
  // Everything the expanded rule needs to render its detail page: the devices an error names, the
  // scenes a definition may run, the engine zone its next fire is written in, and the write
  // capabilities the shell asked for. Passed straight through to `AutomationDetail`.
  discovery: { type: Object, default: undefined },
  sceneNames: { type: Array, default: () => [] },
  engineZone: { type: String, default: '' },
  stale: { type: Boolean, default: false },
  reloadToken: { type: Number, default: 0 },
  // A rule the register should open on arrival — the one just created — so the save lands on the
  // row that now holds it rather than a collapsed list.
  expand: { type: String, default: undefined },
  // The instant the extension started, as it publishes it. A rule with no run since then says so
  // instead of showing an em dash; absent, the dash is the only honest reading.
  loadedAt: { type: String, default: undefined },
});

const emit = defineEmits(['open', 'create', 'focus-restored', 'changed', 'created', 'duplicate', 'expanded', 'toggle-requested']);

// The shell supplies the state; the fallback keeps the component usable on its own and reads the
// only two facts it has.
const state = computed(() => {
  if (props.listState !== undefined) return props.listState;
  if (!props.connected) return 'offline';
  if (!props.loaded) return 'loading';
  return props.automations.length > 0 ? 'ready' : 'empty';
});

// Creating an automation before the extension has published one leads to a dead end: the entity
// pickers have nothing to offer and the save cannot reach the extension. The shell already says why
// one line above, so the button points at that sentence instead of repeating it.
const canCreate = computed(() => state.value === 'ready' || state.value === 'empty');
const shellExplains = computed(() => state.value === 'waiting' || state.value === 'stale');

// The sentence a rule with no run since the extension started shows, in the list's own words.
const NOT_RUN_SINCE_START = 'not run since the extension started';

// Whether the create opens the editor seeded inactive. The console unmounts this list when the
// create page opens (App renders the detail instead), so the mode returns to off on every return;
// there is nothing to reset with a watcher.
const startInactive = ref(false);

/**
 * Ask the shell to open a create page, inactive when the modifier is ticked.
 *
 * @returns {void}
 */
function requestCreate() {
  emit('create', startInactive.value ? { inactive: true } : undefined);
}

// The count is a fact about a list the console holds. Before the extension has published there is
// no number to show, and a `0` beside "has not published yet" reads as "there are none".
const showCount = computed(() => props.automations.length > 0 || state.value === 'empty');

// The filter is the list's own state: what the person typed narrows the rows, and nothing above
// the table (the shell's waiting, stale and offline sentences) is filtered.
const filter = ref(props.filter);
const query = computed(() => normaliseQuery(filter.value));
const filtering = computed(() => query.value !== '');
const visible = computed(() => filterAutomations(props.automations, filter.value));

// A count beside a filtered table that still says 29 is a lie about what the person can see, so a
// filter says how many of the whole it is showing. Unfiltered, it is the one number it always was.
const countLabel = computed(() =>
  filtering.value ? `${visible.value.length} of ${props.automations.length}` : String(props.automations.length),
);

// The readout strip's counts. They follow the filter and say so (the note above the table), so the
// strip can never disagree with the rows below it — nor the count beside the heading.
const activeCount = computed(() => visible.value.filter((automation) => automation.active === true).length);

const filterEl = ref(null);
// The heading, so the introduction's dismiss can hand the reader on to the page it was hiding.
const titleEl = ref(null);

// The introduction above the register, shown until this browser says it was dismissed. Read once at
// setup: a reload is what re-reads it. Where the flag lives, and why that place is safe for it, is
// documented in `firstRun.js`.
const firstRunSeen = ref(readFirstRunSeen(storageOrUndefined()));

/**
 * Hide the introduction for good in this browser and put focus where the reading continues.
 *
 * The pressed button unmounts with the introduction, and a browser whose focused element disappears
 * drops focus to `<body>`: the heading takes it instead, which is where the eye lands next.
 *
 * @returns {void}
 */
function dismissFirstRun() {
  firstRunSeen.value = true;
  storeFirstRunSeen(storageOrUndefined());
  nextTick(() => {
    if (typeof titleEl.value?.focus === 'function') titleEl.value.focus();
  });
}

// Each row's name button, keyed by the automation's real name. A map rather than a data attribute:
// a name is the engine's own text and may carry bidi or control characters, which the markup must
// not publish — the row's visible text is sanitised for exactly that reason.
const rowButtons = new Map();

/**
 * Record or forget one row's name button.
 *
 * @param {string} name the automation's real name
 * @param {object|null} element the row's button, or null when it is unmounted
 * @returns {void}
 */
function setRowButton(name, element) {
  if (element) rowButtons.set(name, element);
  else rowButtons.delete(name);
}

/**
 * Put focus back on the row whose link opened the detail.
 *
 * Going back re-mounts this list, so the row link the person pressed is a new element and the browser
 * has no reason to focus it. The shell names the automation; that row's button takes focus, and the
 * shell is told so it can forget the name — otherwise the next plain mount would steal focus.
 *
 * @returns {void}
 */
function restoreRowFocus() {
  const name = props.returnFocusName;
  if (name === undefined) return;
  const row = rowButtons.get(name);
  if (typeof row?.focus === 'function') row.focus();
  // Told even when no row matched: an automation removed meanwhile must not leave a name behind that
  // a later mount would act on.
  emit('focus-restored');
}

onMounted(restoreRowFocus);
watch(() => props.returnFocusName, restoreRowFocus);

// The rule open in the register. One at a time, as the design is: opening a rule expands it where
// it sits, and the other eleven stay on screen so a second look costs no navigation.
const expanded = ref(undefined);

/**
 * Open one rule where it sits, or close it when it is already open.
 *
 * The row's name button is the toggle, so the same press that opened a rule closes it. The detail
 * takes focus when it mounts (it is a page opening in place), and the name button takes it back on
 * close, so the keyboard never falls to `<body>`.
 *
 * @param {string} name the automation to open or close
 * @returns {void}
 */
function toggleExpanded(name) {
  expanded.value = expanded.value === name ? undefined : name;
}

/**
 * Close the open rule and put focus back on the row that held it.
 *
 * The detail's own "back" gesture calls this: the row link it came from is still on screen, so the
 * person returns to the place they opened rather than to `<body>`.
 *
 * @returns {void}
 */
function collapse() {
  const name = expanded.value;
  expanded.value = undefined;
  nextTick(() => {
    const row = rowButtons.get(name);
    if (typeof row?.focus === 'function') row.focus();
  });
}

// A rule the shell asks to open (the one just created) is opened once and the request cleared, so a
// later re-render does not keep forcing it open over a person who closed it.
watch(
  () => props.expand,
  (name) => {
    if (name === undefined) return;
    expanded.value = name;
    emit('expanded');
  },
  { immediate: true },
);

// The row controls' own handles, keyed by automation name so one row's request is independent of
// another's. `active` is deliberately not among them: the pill follows the published state, and a
// second copy here could only disagree with it.
const busy = reactive({});
const errors = reactive({ ...props.toggleFeedback?.errors });
const results = reactive({ ...props.toggleFeedback?.results });
const { toggle } = createListActions({ api, props, state: { busy, errors, results } });

// The row toggle disables its own button while the request runs, which drops the keyboard to
// `<body>`; the watcher puts focus back on the row that pressed once the button is enabled again.
keepFocusAcrossBusy(computed(() => Object.keys(busy).length > 0));

/**
 * Press the row's control: tell the shell which automation this console is about to write, so the
 * state publish that follows is answered by the row and not repeated by the shell's live region.
 *
 * @param {Record<string, any>} automation the row's summary, as the extension published it
 * @returns {void}
 */
function pressToggle(automation) {
  emit('toggle-requested', { name: automation.name, active: automation.active !== true });
  toggle(automation);
}

// The answer to Clear, which changes the count text and nothing a screen reader would announce on
// its own. Cleared on the next keystroke so a later Clear speaks again.
const filterNote = ref('');

/**
 * The word the row's control offers: the opposite of what the automation is now.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {string} the action the control performs
 */
function toggleVerb(automation) {
  return automation.active ? 'Disable' : 'Enable';
}

/**
 * The control's accessible name, naming the automation it acts on, the way the scenes screen labels
 * its per-row buttons, so a screen reader hears which row it is on.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {string} the verb and the automation's visible name
 */
function toggleLabel(automation) {
  return `${toggleVerb(automation)} ${displayName(automation.name)}`;
}

/**
 * Empty the filter and put the cursor back where the person was typing, so clearing is one gesture
 * rather than a press and then a click.
 *
 * @returns {void}
 */
function clearFilter() {
  filter.value = '';
  filterNote.value = 'Filter cleared.';
  filterEl.value?.focus();
}

/**
 * The record's sentence, by class: a failure in the engine's own words, a late or missed trigger in
 * the console's. Shared with the scene cards through `lastErrorSentence`.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {string} the sentence the row shows
 */
function errorSentence(automation) {
  return lastErrorSentence(automation, { devices: props.devices });
}

/**
 * The sentence for a rule the extension refused at load, when it published one.
 *
 * A refusal can name two devices a friendly name picks out, or a definition key that cannot be
 * armed. It used to reach the owner only through the Next fire tooltip, which a phone never opens.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {string|undefined} the sentence, or undefined when the extension refused nothing
 */
function loadErrorOf(automation) {
  return loadErrorSentence(automation.load_error);
}

/**
 * The sentence a blocked rule shows, with the reason the extension published when it gave one.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {string} the sentence
 */
function blockedSentenceOf(automation) {
  return blockedSentence(automation.last_blocked, { devices: props.devices });
}

/**
 * The row's next fire as the extension published it. The list never derives one: the engine
 * schedules in its own zone, so an instant computed in the viewer's would be a different moment.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {{at?: string, past?: boolean, reason?: string, short?: string}} the published instant, or why there is none
 */
function nextFireOf(automation) {
  return nextFireView(automation, props.now, {
    stale: isStaleListState(state.value),
    hasConnected: props.hasConnected,
  });
}

/**
 * Whether the cell shows a published instant as still ahead and current. A stamp that has passed, or
 * one from a state the console has stopped hearing, is shown in the muted voice instead.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {boolean} whether the cell reads as a live countdown
 */
function nextFireIsCurrent(automation) {
  const view = nextFireOf(automation);
  return Boolean(view.at) && !view.past && !view.stale;
}

/**
 * What the next-fire cell says: the published instant when it is ahead, `was 07:30` when it has
 * passed, `last known: in 47 min` when the state has stopped being republished, otherwise the short
 * reason a row can carry in a table cell — `disabled`, `when triggered`, `not published`. On the day the
 * clock skips the written time it adds the time it fires: `in 50 min · 03:00:00, not 02:30:00`.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {string} the cell's text
 */
function nextFireText(automation) {
  const view = nextFireOf(automation);
  if (view.past) return view.short;
  if (!view.at) return view.short;
  const countdown = relative(view.at, props.now);
  if (view.stale) return `last known: ${countdown}`;
  // On the one day a year the clock skips the written time, the cell says the time it fires.
  const shift = shiftNote(automation);
  return shift ? `${countdown} · ${shift.short}` : countdown;
}

/**
 * The cell's tooltip: the absolute published stamp in the viewer's zone, or the full sentence saying
 * why there is none. The instant is the extension's; the words are the viewer's clock, so the
 * tooltip says which clock that is.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {string} the stamp and its zone, or the reason
 */
function nextFireTitle(automation) {
  const view = nextFireOf(automation);
  if (!view.at) return view.reason;
  const zone = zoneLabel();
  const stamp = formatTime(view.at, props.now);
  const shown = zone ? `${stamp} (${zone})` : stamp;
  if (view.past && view.stale) return `Last known next fire was ${shown}; that time has passed and ${staleConnectionClause(props.hasConnected)}.`;
  if (view.past) return passedNextFireSentence(shown);
  if (view.stale) return `Last known next fire: ${shown}; ${staleConnectionClause(props.hasConnected)}.`;
  const shift = shiftNote(automation);
  return shift ? `${shown}. ${shift.sentence}` : shown;
}
</script>

<template>
  <section class="fd-stack">
    <div class="fd-row fd-row-wrap">
      <h1 ref="titleEl" class="fd-title" tabindex="-1">Automations</h1>
      <span v-if="showCount" class="fd-pill">{{ countLabel }}</span>
      <span class="fd-spacer" />
      <!-- The filter narrows the rows and nothing else: the shell's sentences above stay as they
           are. It appears only when there are rows to narrow, so the offline, loading and empty
           screens read exactly as they did before. -->
      <input
        v-if="automations.length > 0"
        ref="filterEl"
        v-model="filter"
        class="fd-input fd-list-filter"
        type="search"
        placeholder="Filter by name or entity"
        aria-label="Filter automations by name or entity"
        data-testid="automation-filter"
        @input="filterNote = ''"
      />
      <!-- Clear empties the field and changes only the count, which is not announced on its own. -->
      <span class="fd-sr-only" role="status" data-testid="filter-announcement">{{ filterNote }}</span>
      <button
        v-if="automations.length > 0 && filter !== ''"
        class="fd-btn fd-btn--sm"
        aria-label="Clear the filter"
        @click="clearFilter"
      >Clear</button>
      <!-- The mode is part of the action: ticking the box renames the button to what it will do,
           and the press carries the choice into the create page. Both are disabled together,
           because they are one action. -->
      <label class="fd-create-modifier fd-note">
        <input v-model="startInactive" class="fd-check" type="checkbox" :disabled="!canCreate || viewOnly" />
        Start inactive
      </label>
      <button
        class="fd-btn fd-btn--sm fd-btn--primary"
        :disabled="!canCreate || viewOnly"
        :aria-describedby="shellExplains ? 'list-state create-mode' : 'create-mode'"
        @click="requestCreate"
      >{{ startInactive ? 'New inactive automation' : 'New automation' }}</button>
      <!-- Nothing is written until Save, so the control never claims an automation exists. -->
      <span id="create-mode" class="fd-sr-only">Nothing is saved until you press Save on the create page.</span>
    </div>

    <!-- The first visit's orientation, above the register. A register with nothing in it gets a
         paragraph: a person meeting an empty table has no row to learn from. A person who already
         has automations gets one line, because they came to work, not to be taught. Dismissed for
         good in this browser; the flag and why local storage is the safe place for it are in
         `firstRun.js`. -->
    <div v-if="!firstRunSeen" class="fd-panel" data-testid="first-run">
      <p v-if="automations.length === 0" class="fd-note" data-testid="first-run-paragraph">
        Zigbee2MQTT keeps its rules as automations. A rule listens for one thing, such as a time of
        day, a button press or a sensor reading, and then runs its actions. A scene sets several
        devices at once, for a room or a moment. To switch something right now, use Home Assistant:
        this page writes the rules that switch it for you.
      </p>
      <p v-else class="fd-note" data-testid="first-run-line">
        A rule reacts to one thing and runs its actions; a scene sets several devices at once.
        Switching a device itself happens in Home Assistant.
      </p>
      <button
        class="fd-btn fd-btn--sm fd-btn--quiet"
        aria-label="Dismiss the introduction"
        data-testid="first-run-dismiss"
        @click="dismissFirstRun"
      >Got it</button>
    </div>

    <!-- The boundary the product owes a person before they hunt for a light switch: this console
         manages automations, and switching a device lives in Home Assistant. One sentence, on the
         surface, above everything else on the page. -->
    <p class="fd-note" data-testid="console-boundary">
      Devices are switched in Home Assistant, not in this console; this page only sets up automations.
    </p>

    <!-- The shell speaks for `waiting` and `stale` (it knows the topic and the connection); these
         are the two sentences only the list can say. Each is a narrow live region of its own, so a
         change of state is announced without re-reading the table. -->
    <div v-if="state === 'offline'" class="fd-empty" role="status">
      The console hasn't heard from Zigbee2MQTT yet. The list appears as soon as it publishes the
      automations.
    </div>
    <div v-else-if="state === 'loading'" class="fd-empty" role="status">Loading automations…</div>
    <div v-else-if="state === 'empty'" class="fd-empty">
      automations.yaml has no automations yet. Press “New automation” to create one.
    </div>

    <template v-else-if="automations.length > 0">
      <!-- Nothing matched: the table would be an empty frame, so the list says so and offers the
           way back in the same sentence. -->
      <div v-if="visible.length === 0" class="fd-empty" role="status" data-testid="automation-empty">
        No automation matches “{{ displayText(filter) }}”.
        <button class="fd-btn fd-btn--sm" aria-label="Clear the filter" @click="clearFilter">Clear the filter</button>
      </div>

      <template v-else>
        <!-- The telemetry strip: three facts about the rows below it, in the same words the rows
             use. It is drawn from the visible rows, so with a filter on it counts what the filter
             left; the note says so, because three small numbers alone would claim the whole list. -->
        <div class="fd-panel fd-stats" data-testid="automation-stats">
          <div class="fd-stat">
            <span class="fd-stat__label">automations</span>
            <span class="fd-stat__value">{{ visible.length }}</span>
          </div>
          <div class="fd-stat">
            <span class="fd-stat__label">active</span>
            <span class="fd-stat__value">{{ activeCount }}</span>
          </div>
          <div class="fd-stat">
            <span class="fd-stat__label">inactive</span>
            <span class="fd-stat__value">{{ visible.length - activeCount }}</span>
          </div>
        </div>
        <div v-if="filtering" class="fd-note" data-testid="automation-stats-note">
          Counting the {{ visible.length }}
          {{ visible.length === 1 ? 'automation that matches' : 'automations that match' }} “{{ displayText(filter) }}”.
        </div>

        <div class="fd-register fd-table-scroll">
        <table class="fd-table" data-testid="automations">
          <!-- The heading above says "Automations" on screen, but a table announced on its own has
               no name without this: a screen reader reads "table, 6 columns" otherwise. -->
          <caption class="fd-sr-only">Automations</caption>
          <thead>
            <tr>
              <th scope="col">Name</th>
              <th scope="col">Active</th>
              <th scope="col">Type</th>
              <th scope="col">Next fire</th>
              <th scope="col">Last run</th>
              <!-- The column carries a failure and, beside it, the note that a trigger fired late or was
                   skipped. Calling the whole column "Last error" framed an intended behaviour as a
                   fault, which is what this change exists to stop. -->
              <th scope="col">Last error or note</th>
            </tr>
          </thead>
          <tbody>
            <template v-for="(automation, index) in visible" :key="automation.name">
            <tr :class="{ 'fd-rule-open': expanded === automation.name }">
              <td>
                <button
                  class="fd-linkish"
                  :title="displayText(automation.name)"
                  :aria-label="displayName(automation.name)"
                  :aria-expanded="expanded === automation.name"
                  :aria-controls="`rule-detail-${index}`"
                  :ref="(element) => setRowButton(automation.name, element)"
                  @click="toggleExpanded(automation.name)"
                >{{ displayName(automation.name) }}</button>
                <!-- The entities the rule uses: the ones its trigger names and the ones its actions
                     switch. The word says so, so a list that includes a switched lamp does not read
                     as a trigger list. -->
                <div class="fd-muted fd-mono" v-if="automation.entities?.length">Uses {{ automation.entities.join(', ') }}</div>
                <!-- Below 900 px the next fire, last run and last record columns are hidden; this
                     line is where their information stays readable, which is the width a person
                     holds while standing in front of the light that did not come on. -->
                <div class="fd-row-sub">
                  <span>Next fire</span>
                  <span>{{ nextFireText(automation) }}</span>
                  <span v-if="zoneLabel()" class="fd-muted">{{ zoneLabel() }}</span>
                  <!-- One span so the label and the sentence reach the DOM text and the
                       accessibility tree together; the other states keep the label and value apart. -->
                  <span v-if="!automation.last_run?.at && loadedAt">· Last run: {{ NOT_RUN_SINCE_START }}</span>
                  <template v-else>
                    <span>· Last run</span>
                    <span>{{ relative(automation.last_run?.at, now) }}</span>
                    <span v-if="automation.last_run?.outcome">· {{ outcomeText(automation.last_run.outcome) }}</span>
                  </template>
                </div>
                <!-- The record's class decides its wording: a failure reads as an error, a late or
                     missed trigger reads as what happened. Below 900 px this line is the only place
                     either of them stays readable. -->
                <div v-if="automation.last_error" class="fd-row-sub" :data-testid="errorKind(automation.last_error) === 'error' ? 'last-error' : 'last-settle'">
                  <span>{{ errorLabel(automation) }} {{ relative(automation.last_error.at, now) }} {{ errorSentence(automation) }}</span>
                </div>
                <!-- A trigger that fired and was stopped by a condition is not an idle rule and not
                     a failure: it says so here, where the columns above collapse on a phone. -->
                <div v-else-if="automation.last_blocked" class="fd-row-sub" data-testid="last-blocked">
                  <span>Blocked {{ relative(automation.last_blocked.at, now) }}</span>
                  <span>· {{ blockedSentenceOf(automation) }}</span>
                </div>
                <!-- The extension refused to arm the rule and said why. An ambiguous friendly name is
                     refused this way, and the reason names both devices, which the Next fire tooltip
                     is the only other place to read. -->
                <div v-if="loadErrorOf(automation)" class="fd-note" data-testid="load-error">
                  {{ loadErrorOf(automation) }}
                </div>
              </td>
              <td>
                <span class="fd-pill" :class="automation.active ? 'fd-pill--ok' : ''">
                  {{ automation.active ? 'active' : 'inactive' }}
                </span>
                <!-- The everyday gesture: turn one automation off from the list, without opening
                     its page first. The label names the automation, so a screen reader hears which
                     row it is on. The control is disabled for its own row only, so one request
                     never blocks another row. -->
                <button
                  class="fd-btn fd-btn--sm fd-row-toggle"
                  :aria-label="toggleLabel(automation)"
                  :disabled="busy[automation.name] === true || viewOnly"
                  @click="pressToggle(automation)"
                >{{ toggleVerb(automation) }}</button>
                <!-- Where the person pressed: a refusal from the console's capabilities answer, or
                     the request's own failure. Either way the pill above stays as published. -->
                <div
                  v-if="errors[automation.name]"
                  class="fd-error fd-row-toggle-error"
                  role="alert"
                  :data-testid="errors[automation.name].kind === 'refusal' ? 'automation-toggle-refusal' : 'automation-toggle-error'"
                >{{ errors[automation.name].message }}</div>
                <!-- The same place for a write that worked: a live region of its own, so a screen
                     reader hears the result instead of silence after the press. -->
                <div
                  v-else-if="results[automation.name]"
                  class="fd-note"
                  role="status"
                  data-testid="automation-toggle-result"
                >{{ results[automation.name].message }}</div>
              </td>
              <td><span class="fd-tag">{{ kindLabel(automation.kind) }}</span></td>
              <td class="fd-value" :title="nextFireTitle(automation)">
                <span v-if="nextFireIsCurrent(automation)">{{ nextFireText(automation) }}</span>
                <span v-else class="fd-muted">{{ nextFireText(automation) }}</span>
              </td>
              <td class="fd-value" :title="formatTime(automation.last_run?.at, props.now)">
                <span v-if="!automation.last_run?.at && loadedAt" class="fd-muted">{{ NOT_RUN_SINCE_START }}</span>
                <template v-else>
                  {{ relative(automation.last_run?.at, now) }}
                  <span class="fd-muted" v-if="automation.last_run?.outcome">· {{ outcomeText(automation.last_run.outcome) }}</span>
                </template>
              </td>
              <td>
                <span
                  v-if="automation.last_error"
                  class="fd-pill"
                  :class="errorPill(automation)"
                  :title="formatTime(automation.last_error.at, props.now)"
                >
                  {{ relative(automation.last_error.at, now) }}
                </span>
                <!-- A rule whose conditions keep failing used to be indistinguishable here from one
                     that never fired. It is not an error — the condition did its job — so the pill
                     is the neutral one and the sentence says what happened. -->
                <template v-else-if="automation.last_blocked">
                  <span class="fd-pill" :title="formatTime(automation.last_blocked.at, props.now)">
                    {{ relative(automation.last_blocked.at, now) }}
                  </span>
                  <div class="fd-muted fd-truncate" :title="blockedSentenceOf(automation)">
                    {{ ' ' + blockedSentenceOf(automation) }}
                  </div>
                </template>
                <span v-else class="fd-muted">—</span>
                <div
                  v-if="automation.last_error?.message"
                  class="fd-muted fd-truncate"
                  :title="errorSentence(automation)"
                >
                  <!-- The leading space keeps the pill's time and the message apart in the cell's
                       text, which is what a screen reader and a copy-paste read. -->
                  {{ ' ' + errorSentence(automation) }}
                </div>
              </td>
            </tr>
            <!-- The rule opens where it sits: its whole page — definition, next fire, history,
                 and the editor — appears in a full-width cell under its own row, and the other
                 rules stay on screen. `AutomationDetail` is the same page the console always
                 rendered; only where it renders changed. -->
            <tr v-if="expanded === automation.name" :key="`${automation.name}-detail`" class="fd-rule-detail-row">
              <td :id="`rule-detail-${index}`" colspan="6" class="fd-rule-detail-cell">
                <AutomationDetail
                  :name="automation.name"
                  :names="names"
                  :discovery="discovery"
                  :scene-names="sceneNames"
                  :summary="automation"
                  :engine-zone="engineZone"
                  :stale="stale"
                  :loaded-at="loadedAt"
                  :has-connected="hasConnected"
                  :can-mutate="canMutate"
                  :can-run="canRun"
                  :view-only="viewOnly"
                  :refusal="refusal"
                  :reload-token="reloadToken"
                  @back="collapse"
                  @changed="emit('changed')"
                  @created="(name) => emit('created', name)"
                  @duplicate="(seed) => emit('duplicate', seed)"
                  @toggle-requested="(write) => emit('toggle-requested', write)"
                />
              </td>
            </tr>
            </template>
          </tbody>
        </table>
        </div>
      </template>
    </template>
  </section>
</template>

<style>
/* The tick and its label are one pointer target; at phone width it grows to 44 px so the target
   meets the touch rule without changing the control's look. */
.fd-create-modifier {
  display: inline-flex;
  align-items: center;
  gap: var(--fd-2);
  min-height: var(--fd-ctl-h-sm);
  cursor: pointer;
}

/* A custom checkbox does not dim on its own, so the pair reads as one unavailable action when the
   caller may not create. */
.fd-create-modifier:has(input:disabled) {
  opacity: 0.45;
  cursor: not-allowed;
}

@media (max-width: 900px) {
  .fd-create-modifier {
    min-height: 44px;
  }
}
</style>
