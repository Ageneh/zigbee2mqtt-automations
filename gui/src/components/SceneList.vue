<script>
import { describeAction } from '../describe.js';
import { displayText, errorIsCurrent, errorKind, humanise, recordFollowsPress, SCENE_STALE_WRITE_SENTENCE, staleWriteRefusal } from '../format.js';
import { decideRemove, mutationRefusal, REMOVE_REFUSAL, runRefusal } from '../authorization.js';
import { parsePayload } from '../definitionModel.js';

/**
 * The payload a scene entry saves, read from the editor's select and its JSON box.
 *
 * The select names a preset; only `object` carries JSON, and `parsePayload` is the one place that
 * knows both shapes, so the editor and the automation editor agree on what the extension accepts.
 *
 * @param {{preset: string, json: string}} payload the row's payload editor state
 * @returns {unknown} the preset name, or the object the JSON describes
 */
export function sceneEntryPayload(payload) {
  return parsePayload(payload.preset === 'object' ? payload.json : payload.preset);
}

/**
 * The accessible name of a scene's Run / Edit / Remove button. The scene name is engine-supplied,
 * so it passes through `displayText` like the visible heading: a bidi override must not reach a
 * screen reader through an `aria-label`.
 *
 * @param {string} verb the button's action
 * @param {unknown} name the scene's name as the extension wrote it
 * @returns {string} the label
 */
export function sceneButtonLabel(verb, name) {
  return `${verb} ${displayText(name)}`;
}

/**
 * Describe one scene entry the way the rest of the console reads an action.
 *
 * A scene entry is an entity action, a nested scene or a webhook, so `describeAction` supplies the
 * identifier and the payload parts, and those parts already say what the entry sends: an object
 * payload reads as its own `state ON · brightness 140`, a preset as `action turn off`, a nested
 * scene as its name, a webhook as its redacted address. The result never repeats the instruction
 * and never shows JSON.
 *
 * @param {Record<string, unknown>|undefined} entry one scene entry as the extension returns it
 * @returns {{identifier: string, parts: Array<{key: string, value: string}>}} the described entry
 */
export function describeEntry(entry, { devices = [] } = {}) {
  // An entry that names none of the three things a scene entry can be is not runnable, and it used
  // to render as `no detail`: describe it as what it is, in the same words the extension's own
  // reason uses. A blank YAML value arrives as null, and a blank list item as no entry at all.
  const namesNothing =
    !entry ||
    typeof entry !== 'object' ||
    ((entry.entity === undefined || entry.entity === null) &&
      (entry.scene === undefined || entry.scene === null) &&
      (entry.webhook === undefined || entry.webhook === null));
  if (namesNothing) {
    return { identifier: '', parts: [{ key: '', value: 'neither an entity, a scene nor a webhook' }] };
  }
  const described = describeAction(entry, { devices });
  // A log level is the one thing a scene entry can carry that `describeAction` does not say, and
  // the editor can set it, so the card says it too rather than leaving it invisible.
  const logger = entry.logger;
  if (logger !== undefined && logger !== null && String(logger).trim() !== '') {
    described.parts.push({ key: 'log level', value: String(logger).trim() });
  }
  return described;
}

/** What a scene card says when the read failed. It never claims the scene has no entries. */
export const ENTRIES_FAILED_TEXT =
  'The entries could not be read, so this card cannot say what the scene holds. The error above says why.';

/** What a scene card says when the read is still in flight after the console's own patience. */
export const ENTRIES_SLOW_TEXT = 'Still reading the entries: the z2auto extension has not answered yet.';

/**
 * The sentence a scene card owes its entries block, or undefined when the entries themselves are
 * what the block should show.
 *
 * The read has three outcomes and only one of them is "this scene is empty". A card that prints the
 * empty sentence for the other two tells a person their scenes lost their contents when nothing was
 * read at all.
 *
 * @param {'loading'|'loaded'|'failed'} state what the entries read settled on
 * @param {boolean} [slow] whether the read has outlasted the console's patience
 * @returns {string|undefined} display text
 */
export function entriesNote(state, slow = false) {
  if (state === 'failed') return ENTRIES_FAILED_TEXT;
  if (state !== 'loading') return undefined;
  return slow ? ENTRIES_SLOW_TEXT : 'Loading entries…';
}

/**
 * The sentence a failed scene save or remove shows. A stale-file refusal is the engine's own phrase
 * and names the file; the console says what happened and which control accepts the file's version,
 * in the same words the automation rows use. Anything else is the engine's sentence as it is.
 *
 * @param {unknown} message the failure's message, as the request layer reported it
 * @returns {string} the sentence to show
 */
export function sceneWriteErrorSentence(message) {
  return staleWriteRefusal(message) ? SCENE_STALE_WRITE_SENTENCE : message;
}

/**
 * What pressing a scene's Remove does for this caller: the refusal to show on the card, or the
 * confirmation to open. The decision lives here, beside the component and in the same exported
 * shape `createDetailActions` gives the automation page, so a test drives the same call the button
 * makes rather than a pre-supplied prop.
 *
 * @param {{canMutate?: boolean, refusal?: string, name?: string}} [target] what the console learned
 *   about this caller, the server's refusal sentence, and the scene's name
 * @returns {{refusal?: string, confirmation?: {name: string}}} one or the other
 */
export function sceneRemoveRequest({ canMutate, refusal, name } = {}) {
  const decision = decideRemove({ canMutate, refusal });
  if (decision.refuse) return { refusal: decision.sentence };
  return { confirmation: { name } };
}
</script>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { api } from '../api.js';
import EntityPicker from './EntityPicker.vue';
import { errorLabel, errorPill, lastErrorSentence, outcomeText, relative } from '../format.js';
import { entityGroups } from '../discoveryOptions.js';
import { buildSceneEntry, parsePayload, sceneNameTaken, sceneRows, toPayload } from '../definitionModel.js';
import { enterDialog, keepFocusAcrossBusy, trapTab as trapTabIn } from '../dialogFocus.js';
import { listStateText, plural } from '../shellState.js';

const props = defineProps({
  scenes: { type: Array, default: () => [] },
  // Each scene as the extension publishes it: its name and the last run and record kept under it.
  // Same seam as `runResult`: a server render cannot press Run, so this is how the reason a run sent
  // nothing can be inspected without a browser.
  sceneSummaries: { type: Array, default: () => [] },
  // The clock the last-run and last-error lines are measured against. A caller may pin it; left
  // unset, the page keeps its own tick so "3 h ago" does not freeze at mount time.
  now: { type: Number, default: () => Date.now() },
  discovery: { type: Object, default: undefined },
  // The shell's one answer about the extension's published state. The page renders it instead of
  // guessing from its own request: a "loading" line above a populated list was the console saying
  // two contradictory things at once.
  listState: { type: String, default: 'ready' },
  // Whether the console's stream ever reported a connection. The shell's stale sentence differs
  // for a console that never heard one, and this page renders that sentence too.
  hasConnected: { type: Boolean, default: undefined },
  // The editor state the caller already holds. Given one, the editor opens on it; a server render
  // has no mounted hook, so this is also how the rendered editor can be inspected without a browser.
  draft: { type: Object, default: undefined },
  // The scene whose removal dialog is open. Same reason as `draft`: a server render cannot click.
  confirmName: { type: String, default: '' },
  // The last Run answer. Same reason again: pressing Run needs a click, so a server render is given
  // the result it would have shown.
  runResult: { type: Object, default: undefined },
  // The last refused or failed Run, as `{ name, kind, message }`. Same reason as `runResult`: the
  // card's own answer to a press that did not run is only reachable by pressing, so a server render
  // is given the one it would have shown.
  runFailure: { type: Object, default: undefined },
  // What the entries read settled on. Same reason as `draft`: the read happens in `onMounted`, which
  // a server render never runs, so this is how the failed and the in-flight cards can be inspected.
  entriesState: { type: String, default: undefined },
  // What this caller may change, as the console asked the server when it loaded and after every
  // reconnect. `undefined` means the question has not been answered, and the page behaves as it
  // always has.
  canMutate: { type: Boolean, default: undefined },
  // Whether this caller may run a scene. A handed-over link may run and nothing else.
  canRun: { type: Boolean, default: undefined },
  // A run-only console turns its edit controls off; the shell states the reason once.
  viewOnly: { type: Boolean, default: false },
  // The sentence the server refuses a change with, as the capabilities answer carried it, so the
  // refusal shown before the dialog and the one a refused request would send are one wording.
  refusal: { type: String, default: '' },
  // The scene whose card is already showing a refusal, as `{ name, message }`. Same reason as
  // `confirmName`: a server render cannot press Remove, so this is how the refusal it would have
  // shown can be inspected. It seeds the flag and the sentence; a live refusal takes the sentence
  // from the server's `refusal`, falling back to the fixed wording.
  refusedRemoval: { type: Object, default: undefined },
});

const entityOptions = computed(() => entityGroups(props.discovery));

const emit = defineEmits(['changed']);

/**
 * The page-level sentence the shell's list state asks for, or undefined when the page's own
 * content already says it. `waiting` and `stale` reuse the shell's wording so the Scenes page and
 * the Automations page never describe the same extension differently.
 */
const pageMessage = computed(() => {
  if (props.listState === 'waiting' || props.listState === 'stale') {
    return listStateText(props.listState, {
      baseTopic: props.discovery?.base_topic,
      hasConnected: props.hasConnected,
    });
  }
  if (props.listState === 'offline') {
    return 'The console is not connected to the broker yet. The scene list appears once the connection is back.';
  }
  return undefined;
});

// Scenes come from the extension's published state, so the shell's state decides whether they can
// be shown at all. A stale copy is still shown: it is the last known truth, and the message above
// says so.
const showScenes = computed(
  () => props.scenes.length > 0 && props.listState !== 'waiting' && props.listState !== 'offline',
);

// A loading line only ever appears over an empty page. With scenes on screen the shell has already
// answered, and the per-card shape below reports the entries still in flight.
const showLoadingLine = computed(() => props.scenes.length === 0 && props.listState === 'loading');

const showEmptyLine = computed(
  () => props.scenes.length === 0 && (props.listState === 'empty' || props.listState === 'ready'),
);

// Why the scene's run sent nothing: every entry the run carried as skipped, in entry order, so a
// scene with two removed devices names both rather than the last one the single record kept. The
// reasons are announced whatever the run's own `ran` flag says: a scene whose every entry was
// skipped answers `ran: false`, and a scene that sent some entries still has one to explain.
const runReasons = computed(() => {
  if (!runResult.value) return [];
  const carried = Array.isArray(runResult.value.result?.skipped)
    ? runResult.value.result.skipped.map((entry) => humanise(entry?.message, { devices: props.discovery?.devices })).filter((text) => text !== '')
    : [];
  if (carried.length > 0) return carried;
  // An extension that predates the carried list publishes only the one record, read from the
  // summary it republished after the run.
  const summary = sceneSummary(runResult.value.name);
  if (!summary || !recordFollowsPress(summary, runResult.value.before)) return [];
  // The engine never clears a record, so one older than the last run was followed by a run that
  // did not write it; it is history, not this run's reason.
  const record = summary.last_error;
  if (!record || errorKind(record) !== 'error' || !errorIsCurrent(summary)) return [];
  return [humanise(record.message, { devices: props.discovery?.devices })];
});

/**
 * @param {string} name one scene's name
 * @returns {Array<{identifier: string, parts: Array<{key: string, value: string}>}>} its entries
 */
function describedEntries(name) {
  const list = entries.value[name];
  const items = Array.isArray(list) ? list : list && typeof list === 'object' ? [list] : [];
  return items.map((entry) => describeEntry(entry, { devices: props.discovery?.devices }));
}

/**
 * @param {{parts: Array<{key: string, value: string}>}} described a described entry
 * @returns {string} the parts as one readable line
 */
function partsText(described) {
  return described.parts.map((part) => `${part.key} ${part.value}`.trim()).join(' · ');
}

const entries = ref({});
// Three answers, because two of them are not "no entries". A read that failed says nothing about
// what a scene holds; a read still in flight says even less. Collapsing both into an empty list made
// the card state that a scene was empty while the extension was simply not answering.
const readState = ref('loading');
// What the card renders. The prop wins when a caller supplies it, which is how a server render
// reaches the failed and in-flight cards without a mounted hook to run the read.
const entriesState = computed(() => props.entriesState ?? readState.value);
// A read that has not answered by now is reported as slow rather than left on a spinner forever:
// the console says which side it is waiting on instead of implying there is nothing to show.
const entriesSlow = ref(false);
const ENTRIES_TIMEOUT_MS = 10_000;
let entriesTimer;
const error = ref(undefined);
const editorError = ref(undefined);
const busy = ref(undefined);
// A card's Run and the editor's Save disable their own button while the request runs, which drops
// the keyboard to `<body>`; the watcher puts focus back on the control that pressed once it is
// enabled again, the same way Reload is kept.
keepFocusAcrossBusy(computed(() => busy.value !== undefined));
const confirming = ref(props.confirmName === '' ? undefined : { name: props.confirmName });
// Which scene's removal was refused. The refusal stands until an answer allows the change; an
// unanswered re-check is not an answer, so a capabilities read that fails while the add-on restarts
// must not reopen the dialog that was already refused.
const removalRefused = ref(props.refusedRemoval?.name);
const refusalSentence = ref(props.refusedRemoval?.message);
const refusedToChange = computed(() => removalRefused.value !== undefined && props.canMutate !== true);
const removeRefusal = computed(() =>
  refusedToChange.value
    ? { name: removalRefused.value, message: refusalSentence.value || props.refusal || REMOVE_REFUSAL }
    : undefined,
);
const editor = ref(props.draft);
const runResult = ref(props.runResult);
// The card's answer to a Run that did not go through, kept apart from `runResult` so a refusal or a
// failure never wears the "ran / nothing ran" outcome shape the success path renders.
const runProblem = ref(props.runFailure);
// The clock the last-run and last-error lines read, refreshed on a tick so a page left open does not
// keep saying "2 min ago" an hour later. Seeded from the prop so a caller can pin it.
const now = ref(props.now);
const CLOCK_TICK_MS = 30_000;
let clockTimer;
const editorRef = ref(undefined);
const editorErrorRef = ref(undefined);
const confirmRef = ref(undefined);
let editorFocus;
let confirmFocus;

// An entry repeats its controls ("entity", "payload", "Remove"), so the visible label alone does not
// say which entry a control belongs to. The suffix is read out, never shown.
async function load() {
  // Every read starts the clock again: a card that says "still reading" must stop saying it the
  // moment a fresh answer arrives.
  clearTimeout(entriesTimer);
  entriesSlow.value = false;
  // A refresh after a mutation re-reads the list, but a card that already holds its entries must
  // not drop them for the length of the read. Only a card that has never been read says it is
  // loading; the timer restarts either way, so a slow refresh is still reported.
  if (readState.value !== 'loaded') readState.value = 'loading';
  entriesTimer = setTimeout(() => {
    if (readState.value === 'loading') entriesSlow.value = true;
  }, ENTRIES_TIMEOUT_MS);
  entriesTimer.unref?.();
  try {
    entries.value = await api.scenes();
    error.value = undefined;
    readState.value = 'loaded';
  } catch (failure) {
    // The list is unknown, not empty: the card says the entries could not be read and points at
    // the error above, instead of claiming the scene has none.
    error.value = failure.message;
    readState.value = 'failed';
  } finally {
    clearTimeout(entriesTimer);
    entriesTimer = undefined;
  }
}

async function act(label, work) {
  busy.value = label;
  try {
    await work();
    await load();
    emit('changed');
    error.value = undefined;
  } catch (failure) {
    // The engine's sentence is the whole message: its structured detail is an engine key, and
    // printing it after the sentence reads like a stack trace on the screen. A stale-file refusal
    // is the one whose engine wording names a file instead of what to press, so it is said here.
    error.value = sceneWriteErrorSentence(failure.message);
  } finally {
    busy.value = undefined;
  }
}

/**
 * The scene summary the extension published, for one scene.
 *
 * @param {string} name the scene's name
 * @returns {Record<string, any>|undefined} the summary, or undefined when the extension published none
 */
function sceneSummary(name) {
  return props.sceneSummaries.find((summary) => summary?.name === name);
}

/**
 * A scene's last run in the words the automation rows use: how long ago, with the engine's outcome
 * beside it, or `never run` when the extension has recorded none. The evidence outlives the Run
 * toast, which only says what the press just did.
 *
 * @param {Record<string, any>|undefined} summary the scene as the extension published it
 * @returns {string} the line's text
 */
function lastRunText(summary) {
  const at = summary?.last_run?.at;
  if (!at) return 'never run';
  const outcome = outcomeText(summary.last_run.outcome);
  return outcome ? `${relative(at, now.value)} · ${outcome}` : relative(at, now.value);
}

async function run(name) {
  // A caller who cannot change anything is told so on the card they pressed, and nothing is sent:
  // the page-level banner can sit far above the card and says nothing about this press.
  const refusal = runRefusal({ canRun: props.canRun, canMutate: props.canMutate, refusal: props.refusal });
  if (refusal !== undefined) {
    runResult.value = undefined;
    runProblem.value = { name, kind: 'refusal', message: `Nothing ran. ${refusal}` };
    return;
  }
  busy.value = 'run';
  runProblem.value = undefined;
  // The engine republishes the run's state after its own answer arrives, so the summary on screen
  // now is still the pre-run one; the reason is read only from the frame that follows.
  const published = sceneSummary(name);
  const before = { last_run: { at: published?.last_run?.at }, last_error: { at: published?.last_error?.at } };
  try {
    runResult.value = { name, result: await api.sceneRun(name), before };
    error.value = undefined;
  } catch (failure) {
    // The card answers where the person pressed; the page-level banner stays for the reads the page
    // itself makes, so the same press is not reported twice in two places.
    runResult.value = undefined;
    runProblem.value = { name, kind: 'failure', message: `The run did not go through: ${failure.message}` };
    error.value = undefined;
  } finally {
    busy.value = undefined;
  }
}

function askRemove(name) {
  // The server would refuse this caller's removal after they confirmed it. The console already
  // asked what this caller may do, so the refusal lands on the scene's own card instead. A refusal
  // already standing keeps the dialog shut even when a later capabilities read failed: an
  // unanswered question is not a licence to reopen the dialog the refusal closed.
  const request = sceneRemoveRequest({ canMutate: props.canMutate, refusal: props.refusal, name });
  if (request.refusal) {
    removalRefused.value = name;
    refusalSentence.value = request.refusal;
    return;
  }
  if (refusedToChange.value) return;
  confirming.value = request.confirmation;
}

async function confirmRemove() {
  const name = confirming.value.name;
  confirming.value = undefined;
  await act('remove', () => api.sceneRemove(name));
}

/**
 * @param {Array<{entity: string, payload: unknown}>|Record<string, unknown>} sceneEntries one scene's entries
 * @returns {Array<Record<string, any>>} editable rows
 */
function editorRows(sceneEntries) {
  // `sceneRows` normalises the stored shape; the payload select then needs that text split into a
  // preset and its JSON, which is what `toPayload` does for an action.
  return sceneRows(sceneEntries).map((row) => ({
    ...row,
    payload: toPayload({ payload: parsePayload(row.payload) }),
  }));
}

/** One empty device row, the shape every new entry starts from. */
function blankRow() {
  return {
    kind: 'entity',
    entity: '',
    payload: { preset: 'turn_on', json: '' },
    scene: '',
    webhook: '',
    method: 'POST',
    timeout: '',
    turnOffAfter: '',
    logger: '',
  };
}

// A scene may include another scene, but not itself: the engine refuses that cycle at load, so the
// editor does not offer it.
const nestableScenes = computed(() => props.scenes.filter((name) => name !== editor.value?.original));

// The values each select offers. An entry that arrived with something else keeps it as an option of
// its own, so a value the editor does not list is never silently replaced by the first one.
const WEBHOOK_METHODS = ['POST', 'GET', 'PUT', 'DELETE'];
const LOG_LEVELS = ['info', 'warning', 'error'];

/**
 * The shape a row is being edited as. A row supplied by a caller (a server render has no mounted
 * hook to seed one) may carry no kind, and the device shape is what such a row always meant.
 *
 * @param {Record<string, any>} row one editor row
 * @returns {string} its kind
 */
function rowKindOf(row) {
  return row?.kind ?? 'entity';
}

function startNew() {
  editorError.value = undefined;
  editor.value = { name: '', original: '', rows: [blankRow()] };
}

function startEdit(name) {
  editorError.value = undefined;
  editor.value = { name, original: name, rows: editorRows(entries.value[name]) };
}

async function saveEditor() {
  const name = editor.value.name.trim();
  editorError.value = undefined;
  if (name === '') {
    editorError.value = 'a scene needs a name';
    return;
  }
  if (sceneNameTaken(props.scenes, name, editor.value.original)) {
    editorError.value = `a scene named “${name}” already exists; open it with Edit to change it`;
    return;
  }
  let rows;
  try {
    rows = editor.value.rows.map((row) => buildSceneEntry(row, sceneEntryPayload(row.payload)));
  } catch (failure) {
    editorError.value = `payload is not valid JSON: ${failure.message}`;
    return;
  }
  const emptyIndex = rows.findIndex((entry) => !entry.entity && !entry.scene && !entry.webhook);
  if (emptyIndex !== -1) {
    const kind = editor.value.rows[emptyIndex].kind;
    editorError.value =
      kind === 'scene'
        ? `entry ${emptyIndex + 1} needs the scene it runs`
        : kind === 'webhook'
          ? `entry ${emptyIndex + 1} needs the webhook URL`
          : 'every scene entry needs an entity';
    return;
  }
  busy.value = 'save';
  try {
    await api.sceneSave(name, rows);
    editor.value = undefined;
    await load();
    emit('changed');
    error.value = undefined;
  } catch (failure) {
    // The engine's own sentence, without its structured detail: the detail is an engine key and
    // reads like a stack trace on a screen. A stale-file refusal is restated in the console's words.
    editorError.value = sceneWriteErrorSentence(failure.message);
  } finally {
    busy.value = undefined;
  }
}

/**
 * Keep Tab inside the scene editor: a scrim is not a boundary for the keyboard on its own.
 *
 * @param {KeyboardEvent} event the Tab press
 */
function trapTab(event) {
  trapTabIn(event, editorRef.value);
}

/**
 * Keep Tab inside the remove-confirmation dialog.
 *
 * @param {KeyboardEvent} event the Tab press
 */
function trapConfirmTab(event) {
  trapTabIn(event, confirmRef.value);
}

// A refusal is rendered at the top of a dialog that can be scrolled far down, so without this the
// person presses Save and sees nothing. Bring the alert into view when it appears.
watch(editorError, async (message) => {
  if (!message || typeof document === 'undefined') return;
  await nextTick();
  editorErrorRef.value?.scrollIntoView?.({ block: 'nearest' });
});

watch(editor, async (value) => {
  if (typeof document === 'undefined') return;
  if (value) {
    await nextTick();
    // The page behind the scrim leaves the accessibility tree, and focus moves in.
    editorFocus = enterDialog(editorRef.value);
  } else {
    editorFocus?.restore();
    editorFocus = undefined;
  }
});

// The confirmation dialog is a modal too: without focus inside it, Escape never reaches its handler.
watch(confirming, async (value) => {
  if (typeof document === 'undefined') return;
  if (value) {
    await nextTick();
    confirmFocus = enterDialog(confirmRef.value);
  } else {
    confirmFocus?.restore();
    confirmFocus = undefined;
  }
});

// An answer that allows the change retires the refusal, so a later unanswered re-check cannot bring
// the old sentence back and the dialog stays available to a caller who may now use it.
watch(
  () => props.canMutate,
  (value) => {
    if (value !== true) return;
    removalRefused.value = undefined;
    refusalSentence.value = undefined;
  },
);

onMounted(() => {
  load();
  clockTimer = setInterval(() => {
    now.value = Date.now();
  }, CLOCK_TICK_MS);
  clockTimer.unref?.();
});

onBeforeUnmount(() => {
  clearTimeout(entriesTimer);
  clearInterval(clockTimer);
});
</script>

<template>
  <section class="fd-stack">
    <div class="fd-row fd-row-wrap">
      <h1 class="fd-title">Scenes</h1>
      <span class="fd-pill">{{ scenes.length }}</span>
      <span class="fd-spacer" />
      <button class="fd-btn fd-btn--sm fd-btn--primary" :disabled="busy || viewOnly" @click="startNew">New scene</button>
    </div>

    <!-- The boundary the product owes a person before they hunt for a light switch: this console
         manages scenes, and switching a device lives in Home Assistant. One sentence, on the
         surface, above everything else on the page. -->
    <p class="fd-note" data-testid="console-boundary">
      Devices are switched in Home Assistant, not in this console; this page only sets up scenes.
    </p>

    <div v-if="error" class="fd-error" role="alert">{{ error }}</div>
    <div v-if="pageMessage" class="fd-empty" data-testid="scene-list-state">{{ pageMessage }}</div>
    <div v-else-if="showLoadingLine" class="fd-empty" data-testid="scene-list-state">Loading scenes…</div>
    <div v-else-if="showEmptyLine" class="fd-empty" data-testid="scene-list-state">No scene in scenes.yaml yet. Press “New scene” to create one.</div>

    <!-- The scenes are the same register under another lens: one sheet of rows, each scene a row
         with its name and actions on the head line and its facts and entries beneath, separated by
         the sheet's hairline rather than boxed in a card of its own. -->
    <div v-if="showScenes" class="fd-register" data-testid="scene-register">
      <div v-for="name in scenes" :key="name" class="fd-reg-item" data-testid="scene-card">
        <div class="fd-reg-item__head">
          <h2 class="fd-reg-item__name">{{ displayText(name) }}</h2>
          <span class="fd-spacer" />
          <!-- Run acts on the scene as the extension holds it, not on the entries this console
               could read, so a failed read does not take it away: the engine would still run it.
               Edit and Remove act on the contents, so they wait until the entries are known. -->
          <button
            v-if="entriesState !== 'loading'"
            class="fd-btn fd-btn--sm"
            :disabled="busy"
            :aria-label="sceneButtonLabel('Run', name)"
            @click="run(name)"
          >Run</button>
          <template v-if="entriesState === 'loaded'">
            <button class="fd-btn fd-btn--sm" :disabled="busy || viewOnly" :aria-label="sceneButtonLabel('Edit', name)" @click="startEdit(name)">Edit</button>
            <button class="fd-btn fd-btn--sm fd-btn--danger" :disabled="busy || viewOnly" :aria-label="sceneButtonLabel('Remove', name)" @click="askRemove(name)">Remove</button>
          </template>
        </div>
        <!-- Where the person pressed: the answer sits directly under the row's controls, not at the
             foot of a long entry list, so a press on Run is answered in the same view. A refusal or
             a failure is announced as an alert; a run that went through as the outcome it reports. -->
        <div
          v-if="runProblem && runProblem.name === name"
          class="fd-error"
          role="alert"
          data-testid="scene-run-failure"
        >{{ runProblem.message }}</div>
        <!-- The Run answer is what the person pressed the button for, so the row itself is the
             live region: the row around it also holds the name and the entry list. -->
        <div v-else-if="runResult && runResult.name === name" class="fd-reg-row fd-reg-value" data-testid="scene-run" role="status">
          <span class="fd-pill" :class="runResult.result?.ran ? 'fd-pill--ok' : 'fd-pill--warn'">
            {{ runResult.result?.ran ? 'ran' : 'nothing ran' }}
          </span>
          <span class="fd-muted"> {{ plural(runResult.result?.actions?.length ?? 0, 'action', 'actions') }} sent </span>
          <span v-for="(reason, index) in runReasons" :key="`sk${index}`" class="fd-muted">· {{ reason }}</span>
        </div>
        <!-- The evidence the Run toast cannot keep: the extension publishes each scene's last run
             and last record, and the row shows them the way the automation rows do, so "did it
             run?" is answerable after the page is reopened, not only in the moment. -->
        <div class="fd-reg-row fd-reg-value" data-testid="scene-last-run">
          <span class="fd-entry-label">Last run</span>
          <span>{{ lastRunText(sceneSummary(name)) }}</span>
        </div>
        <div v-if="sceneSummary(name)?.last_error" class="fd-reg-row fd-reg-value" data-testid="scene-last-error">
          <span class="fd-pill" :class="errorPill(sceneSummary(name))">{{ errorLabel(sceneSummary(name)) }}</span>
          <span class="fd-muted">{{ relative(sceneSummary(name).last_error.at, now) }}</span>
          <span class="fd-muted fd-truncate" :title="lastErrorSentence(sceneSummary(name), { devices: discovery?.devices })">
            {{ lastErrorSentence(sceneSummary(name), { devices: discovery?.devices }) }}
          </span>
        </div>
        <!-- Where the person pressed: a caller who cannot remove anything is told so on this row,
             without the destructive dialog opening first. -->
        <div v-if="removeRefusal && removeRefusal.name === name" class="fd-error" role="alert" data-testid="remove-refusal">
          {{ removeRefusal.message }}
        </div>
        <!-- A failed read is not an empty scene. The row says which of the two it is, because a
             person who reads "no entries" re-creates scenes that were never missing. -->
        <div
          v-if="entriesNote(entriesState, entriesSlow)"
          class="fd-empty"
          :data-testid="entriesState === 'failed' ? 'scene-entries-failed' : 'scene-entries-loading'"
        >
          {{ entriesNote(entriesState, entriesSlow) }}
        </div>
        <template v-else>
          <div v-for="(described, index) in describedEntries(name)" :key="index" class="fd-row--entry fd-reg-row" data-testid="scene-entry">
            <span class="fd-entry-label">Entry {{ index + 1 }}</span>
            <div>
              <span v-if="described.identifier" class="fd-mono">{{ described.identifier }}</span>
              <span v-if="described.identifier && partsText(described)" class="fd-muted"> · </span>
              <span>{{ partsText(described) }}</span>
              <span v-if="!described.identifier && !described.parts.length" class="fd-muted">no detail</span>
            </div>
          </div>
          <div v-if="describedEntries(name).length === 0" class="fd-muted">This scene has no entries.</div>
        </template>
      </div>
    </div>

    <div v-if="confirming && canMutate !== false && !refusedToChange" class="fd-scrim">
      <div
        ref="confirmRef"
        class="fd-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fd-scene-remove-title"
        @keydown.esc="confirming = undefined"
        @keydown.tab="trapConfirmTab"
      >
        <h2 id="fd-scene-remove-title" class="fd-subtitle">Remove “{{ displayText(confirming.name) }}”?</h2>
        <p class="fd-note">This removes the scene from scenes.yaml. Automations that run it will skip that action and record an error; the rest of each automation still runs.</p>
        <div class="fd-row">
          <span class="fd-spacer" />
          <button class="fd-btn" @click="confirming = undefined">Cancel</button>
          <button class="fd-btn fd-btn--danger" @click="confirmRemove">Remove</button>
        </div>
      </div>
    </div>

    <div v-if="editor" class="fd-scrim">
      <div ref="editorRef" class="fd-dialog" role="dialog" aria-modal="true" aria-labelledby="fd-scene-editor-title" @keydown.esc="editor = undefined" @keydown.tab="trapTab">
        <h2 id="fd-scene-editor-title" class="fd-subtitle">
          {{ editor.original === '' ? 'New scene' : `Edit “${displayText(editor.original)}”` }}
        </h2>
        <div v-if="editorError" ref="editorErrorRef" class="fd-error" role="alert">{{ editorError }}</div>
        <label class="fd-field">
          <span class="fd-label">name</span>
          <input v-model="editor.name" class="fd-input" :disabled="editor.original !== ''" />
        </label>
        <p v-if="editor.original !== ''" class="fd-note" data-testid="scene-rename-note">
          A scene's name cannot change: renaming means creating a new scene and repointing every
          automation that uses it.
        </p>
        <p v-if="editor.rows.length > 1" class="fd-note" data-testid="scene-reorder-note">
          Entries run in the order shown; this editor cannot reorder them.
        </p>
        <!-- Every shape the engine accepts is editable here: a device action, a nested scene, a
             webhook, and a device entry's delayed turn-off and log level. An entry this editor did
             not author opens on the shape it has and is saved back with every key it arrived with,
             so opening a scene never drops one. -->
        <div v-for="(row, index) in editor.rows" :key="index" class="fd-card fd-stack">
          <div class="fd-row fd-row-wrap">
            <label class="fd-field">
              <span class="fd-label">kind<span class="fd-sr-only"> for entry {{ index + 1 }}</span></span>
              <select v-model="row.kind" class="fd-select">
                <option value="entity">Device</option>
                <option value="scene">Scene</option>
                <option value="webhook">Webhook</option>
              </select>
            </label>
            <template v-if="rowKindOf(row) === 'scene'">
              <label class="fd-field fd-grow">
                <span class="fd-label">scene<span class="fd-sr-only"> for entry {{ index + 1 }}</span></span>
                <select v-model="row.scene" class="fd-select">
                  <option value="">choose a scene</option>
                  <option v-for="name in nestableScenes" :key="name" :value="name">{{ displayText(name) }}</option>
                  <option v-if="row.scene && !nestableScenes.includes(row.scene)" :value="row.scene">{{ displayText(row.scene) }} (not found)</option>
                </select>
              </label>
            </template>
            <template v-else-if="rowKindOf(row) === 'webhook'">
              <label class="fd-field fd-grow">
                <span class="fd-label">webhook URL<span class="fd-sr-only"> for entry {{ index + 1 }}</span></span>
                <input v-model="row.webhook" class="fd-input fd-input--mono" />
              </label>
              <label class="fd-field">
                <span class="fd-label">method<span class="fd-sr-only"> for entry {{ index + 1 }}</span></span>
                <select v-model="row.method" class="fd-select">
                  <option v-for="verb in WEBHOOK_METHODS" :key="verb" :value="verb">{{ verb }}</option>
                  <option v-if="row.method && !WEBHOOK_METHODS.includes(row.method)" :value="row.method">{{ row.method }}</option>
                </select>
              </label>
              <label class="fd-field">
                <span class="fd-label">wait (s)<span class="fd-sr-only"> for entry {{ index + 1 }}</span></span>
                <input v-model="row.timeout" type="number" min="0" class="fd-input" />
              </label>
            </template>
            <template v-else>
              <label class="fd-field">
                <span class="fd-label">entity<span class="fd-sr-only"> for entry {{ index + 1 }}</span></span>
                <EntityPicker v-model="row.entity" :options="entityOptions" />
              </label>
              <label class="fd-field fd-grow">
                <span class="fd-label">payload<span class="fd-sr-only"> for entry {{ index + 1 }}</span></span>
                <select v-model="row.payload.preset" class="fd-select">
                  <option value="turn_on">turn_on</option>
                  <option value="turn_off">turn_off</option>
                  <option value="toggle">toggle</option>
                  <option value="object">object</option>
                </select>
              </label>
            </template>
            <button class="fd-btn fd-btn--sm fd-btn--danger" :aria-label="`Remove entry ${index + 1}`" @click="editor.rows.splice(index, 1)">Remove</button>
          </div>
          <template v-if="rowKindOf(row) === 'entity'">
            <label v-if="row.payload.preset === 'object'" class="fd-field">
              <span class="fd-label">payload JSON<span class="fd-sr-only"> for entry {{ index + 1 }}</span></span>
              <textarea v-model="row.payload.json" class="fd-input fd-input--mono" rows="3" />
            </label>
            <div class="fd-row fd-row-wrap">
              <label class="fd-field">
                <span class="fd-label">turn off after (s)<span class="fd-sr-only"> for entry {{ index + 1 }}</span></span>
                <input v-model="row.turnOffAfter" type="number" min="0" class="fd-input" />
              </label>
              <label class="fd-field">
                <span class="fd-label">log level<span class="fd-sr-only"> for entry {{ index + 1 }}</span></span>
                <select v-model="row.logger" class="fd-select">
                  <option value="">default</option>
                  <option v-for="level in LOG_LEVELS" :key="level" :value="level">{{ level }}</option>
                  <option v-if="row.logger && !LOG_LEVELS.includes(row.logger)" :value="row.logger">{{ row.logger }}</option>
                </select>
              </label>
            </div>
          </template>
        </div>
        <button class="fd-btn fd-btn--sm fd-add-entry" @click="editor.rows.push(blankRow())">Add entry</button>
        <div class="fd-row">
          <span class="fd-spacer" />
          <button class="fd-btn" @click="editor = undefined">Cancel</button>
          <button class="fd-btn fd-btn--primary" :disabled="busy" @click="saveEditor">Save</button>
        </div>
      </div>
    </div>
  </section>
</template>
