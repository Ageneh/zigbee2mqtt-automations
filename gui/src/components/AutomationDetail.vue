<script>
import { nextTick as nextTickForScroll } from 'vue';
import { beginEditing, duplicateName } from '../editorState.js';
import { mutationRefusal, removeRequest, runRefusal } from '../authorization.js';
import { definitionStaleness } from '../format.js';
import { rememberSaved, resolveConflict, saveDefinition, takeSaved } from '../saveFlow.js';
import {
  NO_ACTION_MESSAGE,
  actionTargetMessage,
  firstActionWithoutTarget,
  triggerCriterionMessage,
} from '../definitionModel.js';

// The two refusals the first save needs live here, next to the page rather than in the editor
// dialog: the dialog decides whether a row is empty, and these decide whether the row the person
// built can ever fire. Exported because a server render cannot press Save, so the tests call the
// decision itself. The sentences themselves live in `definitionModel.js`, so the dialog and this
// page refuse in the same words.

// What the trigger card says under it, and what the page refuses with when the trigger is still
// blank. One sentence, so the note and the refusal cannot drift apart.
export const TRIGGER_CRITERION_NOTE = 'A trigger needs something to watch: fill Action, Attribute or State.';

// The dialog's own wording for a list with no action at all, kept identical so the person reads one
// sentence whichever of the two places catches it.
export const ACTION_REQUIRED_MESSAGE = NO_ACTION_MESSAGE;

// The definition a new automation starts from: one empty trigger and one action seeded with the
// payload the scene editor already uses (`SceneList.vue`). A blank payload is a value the engine
// refuses, so an untouched first save would fail on it as well as on the trigger.
export const BLANK_DEFINITION = { trigger: [{}], action: [{ payload: 'turn_on' }] };

// The definition the list's "Start inactive" create opens with: the blank one, created inactive.
export const CREATE_INACTIVE_DEFINITION = { ...BLANK_DEFINITION, active: false };

// Re-exported for the tests, which drive the decisions from the component module.
export { actionTargetMessage, firstActionWithoutTarget, triggerCriterionMessage };

/**
 * The tab's own storage, when the browser offers one.
 *
 * A browser with storage disabled throws on the access itself, so the try is around the read and
 * not around a later use. A page without one simply has no note to leave or take.
 *
 * @returns {Storage|undefined} the storage, or undefined
 */
function storageOrUndefined() {
  try {
    return typeof sessionStorage === 'undefined' ? undefined : sessionStorage;
  } catch {
    return undefined;
  }
}

/**
 * The first trigger the engine would refuse for having no criterion: a time trigger always has
 * one, an event trigger needs one of `action`, `attribute` or `state` (`src/automations.ts:770`).
 *
 * @param {Record<string, unknown>|undefined} definition the definition the editor built
 * @returns {number} its position, or -1 when every trigger has one
 */
export function firstTriggerWithoutCriterion(definition) {
  const triggers = Array.isArray(definition?.trigger) ? definition.trigger : [];
  return triggers.findIndex(
    (trigger) =>
      trigger?.time === undefined &&
      trigger?.action === undefined &&
      trigger?.attribute === undefined &&
      trigger?.state === undefined,
  );
}

/**
 * Whether the definition holds no action that can run. A seeded payload is not an action: the
 * engine refuses one without an `entity` or a `scene` (`src/automations.ts:804`), so the guard
 * looks at the target rather than at how many keys the row has.
 *
 * @param {Record<string, unknown>|undefined} definition the definition the editor built
 * @returns {boolean} whether the save must be refused
 */
export function actionTargetMissing(definition) {
  const actions = Array.isArray(definition?.action) ? definition.action : [];
  return actions.length === 0 || firstActionWithoutTarget(definition) !== -1;
}

/**
 * One value or a list of them, as the definition may write either.
 *
 * @param {unknown} value a definition entry
 * @returns {Array<unknown>} the entries, empty when there are none
 */
function toList(value) {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

/**
 * The entity attributes a definition's trigger and conditions read, one row each.
 *
 * These are the values Test can be given: an override for one of them is what the engine compares
 * with the definition's own operator, so a row has to name the attribute the definition reads
 * (`state` when it names none). A clock or sun trigger reads no entity, so it makes no row.
 *
 * @param {Record<string, unknown>|undefined} definition the definition as the page holds it
 * @returns {Array<{key: string, entity: string, attribute: string}>} the rows, in definition order
 */
export function stateRows(definition) {
  const rows = [];
  const seen = new Set();
  const add = (entity, attribute) => {
    const id = String(entity ?? '').trim();
    if (id === '') return;
    const name = String(attribute ?? '').trim() || 'state';
    const key = `${id}.${name}`;
    if (seen.has(key)) return;
    seen.add(key);
    rows.push({ key, entity: id, attribute: name });
  };
  for (const trigger of toList(definition?.trigger)) {
    if (trigger?.time !== undefined) continue;
    for (const entity of toList(trigger?.entity)) add(entity, trigger?.attribute);
  }
  for (const condition of toList(definition?.condition)) {
    for (const entity of toList(condition?.entity)) add(entity, condition?.attribute);
  }
  return rows;
}

/**
 * The `entity_state` a Test press sends, from the rows and the text typed into them.
 *
 * Only a row with text in it becomes an override; an empty row leaves the entity out entirely, so
 * an untouched panel sends the same request it always sent and the engine reads the house's state.
 *
 * @param {Array<{entity: string, attribute: string}>} rows the attributes the definition reads
 * @param {Record<string, string>|undefined} values the typed text, keyed like a row
 * @returns {Record<string, Record<string, unknown>>|undefined} the override map, or undefined when no row was edited
 */
export function overrideState(rows, values) {
  const overrides = {};
  for (const row of rows ?? []) {
    const text = String(values?.[`${row.entity}.${row.attribute}`] ?? '').trim();
    if (text === '') continue;
    const entity = overrides[row.entity] ?? (overrides[row.entity] = {});
    entity[row.attribute] = typedValue(text);
  }
  return Object.keys(overrides).length > 0 ? overrides : undefined;
}

/**
 * A typed value as the engine compares it: JSON where it parses (`true`, `21`, `"ON"`), text otherwise.
 *
 * The engine compares with `===`, so a state the definition writes as a boolean or a number has to
 * arrive as one; anything a person types that is not JSON is the string they typed.
 *
 * @param {string} text what the person typed
 * @returns {unknown} the value to send
 */
function typedValue(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * The value the last Test answer read for each entity attribute, as the engine printed it.
 *
 * The answer carries no map of what it read, only its sentences: a trigger reports
 * `<entity>.<attribute> = <json> <comparator>` and a condition reports
 * `entity #<entity># attribute '<attribute>' is '<value>'`. A condition with no reading says so in
 * words instead — the entity is `unavailable`, or it does not report the attribute — and those
 * sentences fill the row too, because "nothing was read" is exactly what the person needs to see.
 * Reading them back is what lets the panel show, beside each override input, the value the console
 * last saw. A value the console has not read stays absent rather than being guessed.
 *
 * @param {{triggers?: unknown, conditions?: unknown}|undefined} result a Test answer
 * @returns {Map<string, string>} `<entity>.<attribute>` to the value text the engine printed
 */
export function seenStates(result) {
  const seen = new Map();
  const triggerPart = /(?:^|; )(.+?)\.([A-Za-z0-9_]+) = /g;
  for (const trigger of toList(result?.triggers)) {
    const detail = trigger?.detail;
    if (typeof detail !== 'string') continue;
    for (const match of detail.matchAll(triggerPart)) {
      const value = jsonPrefix(detail.slice(match.index + match[0].length));
      if (value !== undefined) seen.set(`${match[1]}.${match[2]}`, value);
    }
  }
  const conditionPart = /entity #([^#]+)# attribute '([^']+)' is '([^']*)'/g;
  // The engine's newer condition sentence quotes no value: it says the entity is unavailable or
  // that the attribute is absent. Both are what the test read, so both fill the row instead of
  // leaving it blank beside a `not met` pill.
  const unreadablePart = /entity #([^#]+)#: it is (unavailable|unknown), so attribute '([^']+)' could not be read/g;
  const absentPart = /entity #([^#]+)#: it does not report attribute '([^']+)' in its current state/g;
  for (const condition of toList(result?.conditions)) {
    const detail = condition?.detail;
    if (typeof detail !== 'string') continue;
    for (const match of detail.matchAll(conditionPart)) {
      const key = `${match[1]}.${match[2]}`;
      if (!seen.has(key)) seen.set(key, match[3]);
    }
    for (const match of detail.matchAll(unreadablePart)) {
      const key = `${match[1]}.${match[3]}`;
      if (!seen.has(key)) seen.set(key, match[2]);
    }
    for (const match of detail.matchAll(absentPart)) {
      const key = `${match[1]}.${match[2]}`;
      if (!seen.has(key)) seen.set(key, 'nothing: the device does not report it in its current state');
    }
  }
  return seen;
}

/**
 * The JSON text at the start of an engine detail, so a value keeps the type it was printed with.
 *
 * @param {string} text the detail from the value onward
 * @returns {string|undefined} the value text, or undefined when the detail holds none
 */
function jsonPrefix(text) {
  for (let end = text.length; end > 0; end -= 1) {
    const candidate = text.slice(0, end);
    try {
      JSON.parse(candidate);
      return candidate.trimEnd();
    } catch {
      // A shorter prefix is the only remaining candidate.
    }
  }
  return undefined;
}

/**
 * The page's actions, in one object a test can drive without a browser.
 *
 * Every button that changes something goes through here, so the component holds no second copy of
 * the logic and a test exercises the same functions the page calls. `state` is the page's own
 * reactive handles; a test passes plain objects with a `value`, and the real page passes its refs.
 *
 * @param {{api: object, props: object, state: object}} input the request layer, the page's props and
 *   its reactive handles
 * @returns {object} the actions the buttons and the page's own lifecycle call
 */
export function createDetailActions({ api, props, state }) {
  const {
    active,
    busy,
    confirming,
    creating,
    definition,
    duplicateRefusal,
    editorConflict,
    editorError,
    editorOpener,
    editing,
    emit,
    error,
    hash,
    history,
    honourConditions,
    loadedHash,
    refusalSentence,
    refusedToChange,
    removalRefused,
    reseedToken,
    result,
    runResult,
    savingEditor,
    storage,
    summaryBeforeRun,
    testOverrides,
    testResult,
    testRows,
    testedOverrides,
  } = state;

  /**
   * Put a refusal in the editor's error slot and bring it into view.
   *
   * The slot sits at the top of the dialog and Save at the bottom of a body that scrolls, so a
   * person who scrolled down to review their action presses a button that re-enables and nothing
   * else. The scroll is a DOM step rather than a component one because the slot belongs to the
   * dialog: the page only knows the message it hands over.
   *
   * @param {string|undefined} message the sentence to show, or `undefined` to clear the slot
   * @param {{conflict?: boolean}} [options] whether the slot also offers the reload
   */
  function setEditorError(message, { conflict = false } = {}) {
    editorError.value = message;
    editorConflict.value = conflict;
    if (!message) return;
    revealEditorError();
  }

  async function revealEditorError() {
    if (typeof document === 'undefined') return;
    await nextTickForScroll();
    const alert = document.querySelector('.fd-scrim .fd-error');
    if (typeof alert?.scrollIntoView === 'function') alert.scrollIntoView({ block: 'nearest' });
  }

  async function load() {
    if (creating.value) return;
    try {
      const disk = await resolveConflict('load', { api, target: props.name });
      definition.value = disk.definition;
      loadedHash.value = disk.hash;
      hash.value = disk.hash;
      history.value = await api.history(props.name, 40);
      // A result computed against the previous definition says nothing about this one, and neither
      // does an override typed for an entity the new version may not read.
      testResult.value = undefined;
      testOverrides.value = {};
      testedOverrides.value = undefined;
      runResult.value = undefined;
      error.value = undefined;
    } catch (failure) {
      error.value = failure.message;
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
      // The message, never the structured details: a person cannot read a JSON dump, and the
      // server already puts what it wants said into the message.
      error.value = failure.message;
    } finally {
      busy.value = undefined;
    }
  }

  /**
   * Turn the automation on or off, and say what happened where the button is.
   *
   * The result is announced here rather than through the page banner: the banner sits at the top of
   * the page, and a person who scrolled to the definition pressed a button whose outcome they could
   * not see. A caller who cannot change anything is refused before the request, with the server's
   * own sentence, the way Remove and Duplicate already are.
   *
   * @returns {Promise<void>} resolves once the result is on screen
   */
  async function toggle() {
    const refusal = mutationRefusal({ canMutate: props.canMutate, refusal: props.refusal });
    if (refusal !== undefined) {
      result.value = { control: 'toggle', place: 'header', kind: 'refused', text: refusal };
      return;
    }
    busy.value = 'toggle';
    // Which way the press went, decided before the write: the re-read lands while the extension is
    // still republishing, so reading `active` afterwards can describe the state from before the
    // press. A resolved request is the extension's acceptance of this direction.
    const turningOff = active.value;
    // The page's own live region answers this press; tell the shell so its watcher does not speak
    // the same change a second time.
    emit('toggle-requested', { name: props.name, active: !turningOff });
    try {
      // The version of the copy this page read: if the definition moved since, the extension
      // refuses rather than writing a definition this page never saw.
      await (turningOff ? api.disable(props.name, loadedHash.value) : api.enable(props.name, loadedHash.value));
      await load();
      emit('changed');
      error.value = undefined;
      result.value = {
        control: 'toggle',
        place: 'header',
        kind: 'ok',
        text: turningOff ? `“${props.name}” is now disabled.` : `“${props.name}” is now active.`,
      };
    } catch (failure) {
      // A stale hash gets the console's own sentence and the way out; every other failure keeps the
      // engine's message after the verb, as it always has.
      const stale = staleWriteRefusal(failure.message);
      result.value = {
        control: 'toggle',
        place: 'header',
        kind: 'failed',
        text: stale ? STALE_WRITE_SENTENCE : `Could not change “${props.name}”: ${failure.message}`,
      };
    } finally {
      busy.value = undefined;
    }
  }

  /**
   * Evaluate the definition, against the house's state or against the values typed in the panel.
   *
   * An untouched panel sends exactly what the button always sent: one argument, so the request body
   * carries no `entity_state` and the engine reads the house's own state. Only a row with text in
   * it becomes an override, and a cleared row stops being one again. The set actually sent is kept
   * beside the answer, so the panel can name the state it tested rather than imply a bare match.
   */
  function test(place = 'header') {
    const refusal = mutationRefusal({ canMutate: props.canMutate, refusal: props.refusal });
    if (refusal !== undefined) {
      result.value = { control: 'test', place, kind: 'refused', text: refusal };
      return undefined;
    }
    busy.value = 'test';
    const overrides = overrideState(testRows.value, testOverrides.value);
    return (overrides === undefined ? api.test(props.name) : api.test(props.name, overrides))
      .then((answer) => {
        testResult.value = answer;
        testedOverrides.value = overrides;
        error.value = undefined;
        result.value = {
          control: 'test',
          place,
          kind: 'ok',
          text: answer?.trigger_match ? 'Test finished: the trigger matches.' : 'Test finished: the trigger does not match.',
        };
      })
      .catch((failure) => {
        result.value = { control: 'test', place, kind: 'failed', text: `Test did not run: ${failure.message}` };
      })
      .finally(() => {
        busy.value = undefined;
      });
  }

  /**
   * The sentence a run's own answer becomes at the button: what it did, in one clause.
   *
   * @param {{ran?: boolean, conditions_failed?: boolean}|undefined} answer the extension's reply
   * @returns {string} one sentence
   */
  function runSentence(answer) {
    if (answer?.conditions_failed === true) return 'Run finished: its conditions were not met, so nothing ran.';
    if (answer?.ran === true) return 'Run finished: the actions ran.';
    return 'Run finished: nothing was sent.';
  }

  /**
   * Run the actions now, and say what happened where the button is.
   *
   * The per-action detail stays in the Run section's own live region; this is the headline beside the
   * button, and the place a refusal or a transport failure lands. A caller who cannot change anything
   * is refused before the request, as Remove and Duplicate already are.
   *
   * @param {'header'|'panel'} place which of the two Run buttons was pressed
   * @returns {Promise<void>|undefined} the request, or undefined when the caller was refused
   */
  function run(place = 'header') {
    const refusal = runRefusal({ canRun: props.canRun, canMutate: props.canMutate, refusal: props.refusal });
    if (refusal !== undefined) {
      result.value = { control: 'run', place, kind: 'refused', text: refusal };
      return undefined;
    }
    busy.value = 'run';
    const summaryBefore = {
      last_run: { at: props.summary?.last_run?.at },
      last_error: { at: props.summary?.last_error?.at },
    };
    return api
      .run(props.name, honourConditions.value)
      .then(async (answer) => {
        // Recorded before the answer so the reason is read only from the state frame that follows it.
        summaryBeforeRun.value = summaryBefore;
        runResult.value = answer;
        history.value = await api.history(props.name, 40);
        error.value = undefined;
        result.value = { control: 'run', place, kind: 'ok', text: runSentence(answer) };
      })
      .catch((failure) => {
        // At the button rather than in the page banner: the Run section sits a screen below the top.
        // A failure the engine wrote can quote the webhook URL it called; `failureText` turns a
        // webhook failure into the console's own sentence and redacts any URL still in the text.
        // The engine's sentence alone: its structured detail is an engine key, and printing it after
        // the sentence reads like a stack trace on a screen.
        const detail = failure?.message ?? String(failure);
        result.value = { control: 'run', place, kind: 'failed', text: `Run did not go through: ${failureText(detail, { devices: props.discovery?.devices })}` };
      })
      .finally(() => {
        busy.value = undefined;
      });
  }

  function askRemove() {
    // A caller who cannot change anything would be refused by the server after confirming a removal
    // that was never going to happen. The console already asked what this caller may do, so the
    // refusal lands here, beside the button, and no destructive dialog opens. A refusal already
    // standing keeps it shut even when a later capabilities read failed: an unanswered question is
    // not a licence to reopen the dialog the refusal closed.
    const request = removeRequest({ canMutate: props.canMutate, refusal: props.refusal, name: props.name });
    if (request.refusal) {
      removalRefused.value = true;
      refusalSentence.value = request.refusal;
      return;
    }
    if (refusedToChange.value) return;
    confirming.value = request.confirmation;
  }

  async function confirmRemove() {
    confirming.value = undefined;
    await act('remove', async () => {
      await api.remove(props.name, hash.value);
      emit('back');
    });
  }

  /**
   * Save the definition the editor built. Every refusal lands in the editor's own error slot: the
   * page banner is behind the dialog scrim, where the person cannot read it. The decision itself
   * lives in saveFlow.js, which refuses a duplicate name before writing anything.
   *
   * @param {Record<string, unknown>} next the definition to save
   * @param {string} target the name to save it under
   * @param {string|undefined} seededHash the hash the editor's rows were built from
   */
  async function save(next, target, seededHash) {
    setEditorError(undefined);
    // Both of these are refused before the request, because the request would refuse them too and
    // the person would pay a round-trip to read the same sentence. A trigger with no criterion never
    // fires; an action with a payload but no entity or scene has nothing to switch.
    const withoutCriterion = firstTriggerWithoutCriterion(next);
    if (withoutCriterion !== -1) {
      setEditorError(triggerCriterionMessage(withoutCriterion));
      return;
    }
    if (actionTargetMissing(next)) {
      const withoutTarget = firstActionWithoutTarget(next);
      setEditorError(withoutTarget === -1 ? ACTION_REQUIRED_MESSAGE : actionTargetMessage(withoutTarget));
      return;
    }
    savingEditor.value = true;
    try {
      const outcome = await saveDefinition({
        api,
        creating: creating.value,
        target,
        next,
        seededHash,
        currentHash: hash.value,
      });
      if (!outcome.ok) {
        // A conflict keeps the rows the person typed and takes only the hash now on disk, so the
        // next save really replaces that version. Re-reading the whole definition here would reseed
        // the editor and throw the edit away — the defect this path exists to remove. A duplicate
        // leaves the dialog exactly as it is, with the name the person typed still in it.
        if (outcome.conflict) {
          try {
            const disk = await resolveConflict('keep', { api, target });
            hash.value = disk.hash;
          } catch (failure) {
            // The hash could not be adopted, so a second save would be refused again. Say why
            // rather than leave the person pressing a button whose refusal they cannot act on.
            setEditorError(failure.message);
            return;
          }
          setEditorError(outcome.error, { conflict: true });
          return;
        }
        setEditorError(outcome.error);
        return;
      }
      editing.value = false;
      if (creating.value) {
        // The dialog closes and the console opens the new automation, so this page cannot say the
        // write happened. The note is read by the page that replaces it, once.
        rememberSaved({ storage, name: target, at: Date.now() });
        emit('created', target);
        emit('changed');
        return;
      }
      await load();
      emit('changed');
      // A save that worked used to look exactly like a save that closed for any other reason: the
      // dialog shut and the page sat unchanged. The sentence names the automation and its state.
      result.value = {
        control: 'save',
        place: 'header',
        kind: 'ok',
        text: definition.value?.active === false ? `Saved “${target}”. It is inactive.` : `Saved “${target}”. It is active.`,
      };
    } catch (failure) {
      // `saveDefinition` turns every transport failure into a sentence, so reaching here means
      // something outside it failed. The dialog still must not be left silent: a person who cannot
      // read why a save did not happen has only Cancel → Discard, which throws the edit away.
      setEditorError(failure?.message ?? 'The save did not go through. Your changes are still here; try again.');
    } finally {
      savingEditor.value = false;
    }
  }

  /**
   * The person chose the version on disk over their own: read it, adopt it, and reseed the editor
   * from it. This is the only place the rows are re-derived while the editor is open, which is why
   * it is the only place the reseed token is bumped.
   */
  async function reloadSaved() {
    setEditorError(undefined);
    await load();
    if (error.value) {
      setEditorError(error.value);
      return;
    }
    reseedToken.value += 1;
  }

  async function readForEdit() {
    await load();
    return { ok: !error.value, definition: definition.value };
  }

  /**
   * Open the editor on the version the extension holds.
   *
   * The rows are seeded from `definition`, which is the copy this page read. When the extension
   * holds a different version the card says so and withholds it, so opening the editor on that copy
   * would show the very version the card just called out of date, and a save from it would carry
   * the stale hash and land in a conflict. Re-reading first is what makes the card's promise true;
   * a read that fails keeps the editor shut and leaves its reason on screen rather than opening a
   * copy it could not verify.
   */
  async function startEditing() {
    // One read at a time: a second press while the first is still in flight would open the editor on
    // whichever read lands last, and the button is disabled only once this one has set the state.
    if (busy.value) return;
    // Remember what opened the editor before the read disables the button: a disabled control cannot
    // hold focus, so the browser drops it to `<body>` and the dialog's own capture finds nothing to
    // give back on close.
    if (typeof document !== 'undefined') editorOpener.value = document.activeElement ?? undefined;
    busy.value = 'edit';
    try {
      const opening = await beginEditing({ creating: creating.value, read: readForEdit });
      if (!opening.open) return;
      definition.value = opening.definition;
      editing.value = true;
    } finally {
      busy.value = undefined;
    }
  }

  /**
   * Start a new automation from this one's definition.
   *
   * The source is only read: the copy is opened in the editor's create mode, so nothing this
   * gesture does can write to the automation it came from. The read is the same one Edit makes and
   * fails the same way — a failure stays on this page with its reason, rather than opening an empty
   * editor — and the name offered is the first free one, so a save under it is accepted. A caller
   * who cannot change anything is refused where they pressed, before any read.
   */
  async function duplicate() {
    const refusal = mutationRefusal({ canMutate: props.canMutate, refusal: props.refusal });
    if (refusal !== undefined) {
      duplicateRefusal.value = refusal;
      return;
    }
    if (busy.value) return;
    duplicateRefusal.value = undefined;
    busy.value = 'duplicate';
    try {
      const outcome = await readForEdit();
      // `load` has already left the reason on screen, and the editor must not open on a copy the
      // page could not verify.
      if (!outcome.ok) return;
      emit('duplicate', {
        definition: outcome.definition,
        name: duplicateName({ source: props.name, names: props.names }),
      });
    } finally {
      busy.value = undefined;
    }
  }

  /**
   * Whether this page's copy of the definition is the extension's current version.
   *
   * It compares the version of the copy on screen, never the save token: a conflict moves the token
   * to the version on disk while the copy the person read stays where it was.
   *
   * @returns {{stale: boolean, withheld: boolean, note: string|undefined}} the comparison and what
   *   the card owes the reader
   */
  function staleness() {
    return definitionStaleness({
      published: props.summary?.definition_hash,
      loadedHash: loadedHash.value,
      operation: busy.value,
      saving: savingEditor.value,
    });
  }

  return { askRemove, confirmRemove, duplicate, load, reloadSaved, run, save, setEditorError, staleness, startEditing, test, toggle };
}
</script>

<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { api } from '../api.js';
import {
  describeAction,
  describeCondition,
  describeEvent,
  describeTrigger,
  eventTypeLabel,
  redactWebhookUrls,
  sunEventUnavailable,
} from '../describe.js';
import { triggerKindOf } from '../definitionModel.js';
import { blockedSentence, displayText, engineAcceptsTime, entityLabel, errorIsCurrent, errorKind, errorLabel, errorPill, failureText, formatTime, kindLabel, nextFireView, outcomeText, recordFollowsPress, relative, settleText, shiftNote, staleConnectionClause, staleWriteRefusal, STALE_WRITE_SENTENCE, zoneLabel } from '../format.js';
import { REMOVE_REFUSAL } from '../authorization.js';
import { CONFLICT_MESSAGE } from '../saveFlow.js';
import { enterDialog, keepFocusAcrossBusy, trapTab as trapTabIn } from '../dialogFocus.js';
import DefinitionEditor from './DefinitionEditor.vue';

// The sentence a rule with no run since the extension started shows, in the page's own words.
const NOT_RUN_SINCE_START = 'not run since the extension started';

const props = defineProps({
  name: { type: String, default: '' },
  // The automations the console lists, so a duplicate can offer a name nothing already holds.
  names: { type: Array, default: () => [] },
  // The definition and name a duplicate opens its new automation with. Given, the page starts in
  // create mode on the source's own definition instead of the blank one; absent, it is a plain
  // create.
  seedDefinition: { type: Object, default: undefined },
  seedName: { type: String, default: '' },
  discovery: { type: Object, default: undefined },
  // The names the engine validates against, so the scene picker offers the ones a save accepts.
  sceneNames: { type: Array, default: () => [] },
  summary: { type: Object, default: undefined },
  // The zone the engine's schedule is written in, from the retained state. Empty when the extension
  // has not published one (an older extension).
  engineZone: { type: String, default: '' },
  // The instant the extension started, as it publishes it. A rule with no run since then says so
  // instead of showing an em dash; absent, the dash is the only honest reading.
  loadedAt: { type: String, default: undefined },
  // Bumped by the console after a reload from disk: the open automation is then re-read, so the
  // page never shows a definition that is no longer on disk.
  reloadToken: { type: Number, default: 0 },
  // A definition the caller already holds. Given one, the page shows it instead of reading the
  // automation again; a server render has no mounted hook, so this is also how the rendered rows
  // can be inspected without a browser.
  definition: { type: Object, default: undefined },
  // The hash of the definition the caller already holds, beside `definition`. The page reads its
  // own hash on mount; a server render cannot, so this is the seam a test uses to say which version
  // the trigger lines came from.
  definitionHash: { type: String, default: undefined },
  // Whether the raw JSON starts open. The escape hatch exists for the person who wants the
  // definition exactly as the engine holds it.
  showJson: { type: Boolean, default: false },
  // The three results the page shows, given by a caller that already holds them. Same seam as
  // `definition`: a server render never clicks Test or Run, so this is how the rendered result
  // rows can be inspected without a browser. Left out, the page fills them itself.
  testResult: { type: Object, default: undefined },
  // The values typed into the Test panel's override rows, keyed `<entity>.<attribute>`. Same seam as
  // `testResult`: a server render cannot type, so a test seeds the panel through this.
  testOverrides: { type: Object, default: undefined },
  // The override set the last press actually sent, keyed like a definition: entity to attribute to
  // value. A server render cannot press Test, so this is how the tested-state line is inspected.
  testedOverrides: { type: Object, default: undefined },
  runResult: { type: Object, default: undefined },
  // The result of the last write, as the page would hold it after a press: `{control, place, kind,
  // text}`. Same seam as `testResult`: a server render cannot press a button, so this is how the
  // rendered result region can be inspected without a browser.
  writeResult: { type: Object, default: undefined },
  // The summary the page held when Run was pressed. The engine republishes the run's state after the
  // run's own answer arrives, so the summary on screen at that moment is still the pre-run one. A
  // server render cannot press Run, so this is the seam that says which summary the run began
  // against; a live run records it itself.
  summaryBeforeRun: { type: Object, default: undefined },
  history: { type: Array, default: undefined },
  // The instant relative times and "has this fire passed" are measured against. The page keeps its
  // own ticking clock; this is the seam a server render and a test use to pin it, the same way
  // `definition` and `summary` are.
  now: { type: Number, default: undefined },
  // Whether the state the summary came with has stopped being republished, so the next fire is the
  // last one known rather than the current one. The shell knows; the page only says it.
  stale: { type: Boolean, default: false },
  // Whether the console's stream ever reported a connection, so a state that went stale before any
  // connection existed is not described as one that dropped.
  hasConnected: { type: Boolean, default: undefined },
  // What this caller may change, as the console asked the server when it loaded and after every
  // reconnect. `undefined` means the question has not been answered, and the page behaves as it
  // always has rather than refusing someone who may well be an administrator.
  canMutate: { type: Boolean, default: undefined },
  // Whether this caller may start the automation. A handed-over link may run and nothing else, so
  // Run is gated on this rather than on `canMutate`. `undefined` keeps the old mutation gate.
  canRun: { type: Boolean, default: undefined },
  // A run-only console turns its edit controls off instead of refusing them one by one; the shell
  // states the reason once, above the page.
  viewOnly: { type: Boolean, default: false },
  // The sentence the server refuses a change with, as the capabilities answer carried it, so the
  // refusal shown before the dialog and the one a refused request would send are one wording.
  refusal: { type: String, default: '' },
  // Whether the page is already showing a refusal. Same seam as `definition` and `runResult`: a
  // server render cannot press Remove, so this is how the refusal it would have shown can be
  // inspected. It seeds the flag and the sentence; a live refusal takes the sentence from the
  // server's `refusal`, falling back to the fixed wording.
  refusedRemoval: { type: String, default: undefined },
});

const emit = defineEmits(['back', 'changed', 'created', 'duplicate', 'toggle-requested']);

const creating = computed(() => props.name === '');
const definition = ref(
  props.definition ?? (creating.value ? (props.seedDefinition ?? BLANK_DEFINITION) : undefined),
);
// The version of `definition`, set only where `definition` is assigned. `hash` is a different fact:
// it is the concurrency token a save or a removal sends, and a conflict deliberately moves it to the
// version on disk while the copy on screen stays the one the person read. Comparing the published
// hash against this one is what keeps a conflict from reading as a fresh page.
const loadedHash = ref(props.definitionHash);
const hash = ref(props.definitionHash);
const testResult = ref(props.testResult);
const testOverrides = ref({ ...props.testOverrides });
const testedOverrides = ref(props.testedOverrides);
const runResult = ref(props.runResult);
// The result of the last write, shown at the control that was pressed, inside a live region. One
// value for the page: a press replaces the previous sentence, so a reader hears the newest result
// and never a queue of stale ones. `place` says which of the two Test/Run buttons was pressed, so
// the sentence appears where the person's finger was rather than at the other copy of the button.
const result = ref(props.writeResult);
const summaryBeforeRun = ref(props.summaryBeforeRun);
const history = ref(props.history ?? []);
const error = ref(undefined);
const editorError = ref(undefined);
// The control that opened the editor, remembered before entering edit mode disabled it. The dialog
// hands focus back to it on close; without it the keyboard falls to `<body>`.
const editorOpener = ref(undefined);
// The detail's own heading. It takes focus when the page opens, so a keyboard user lands on the
// detail rather than on `<body>` after the row link they pressed is gone.
const headingRef = ref(undefined);
// The refusal a caller who cannot change anything reads where they pressed Duplicate, before any
// read or editor opens. It is its own slot rather than the page banner so it sits beside the button.
const duplicateRefusal = ref(undefined);
const busy = ref(undefined);
// Test, Run and Duplicate disable their own button while the request runs, which drops the keyboard
// to `<body>`; the watcher puts it back on the control that pressed.
keepFocusAcrossBusy(busy);
const savingEditor = ref(false);
const editing = ref(creating.value);
const confirming = ref(undefined);
// Whether the removal the person asked for was refused, and what was said. The refusal stands until
// an answer allows the change: an unanswered re-check is not an answer, so a capabilities read that
// fails while the add-on restarts cannot reopen the dialog that was already refused.
const removalRefused = ref(Boolean(props.refusedRemoval));
const refusalSentence = ref(props.refusedRemoval);
const refusedToChange = computed(() => removalRefused.value && props.canMutate !== true);
const removeRefusal = computed(() => (refusedToChange.value ? refusalSentence.value || props.refusal || REMOVE_REFUSAL : undefined));
// Run honours the automation's own conditions unless the person running it says otherwise: a rule
// written to water only when the soil is dry must not water because someone pressed Run. Unchecking
// the box below is the deliberate "run anyway", and a run-only console is not offered that choice.
const honourConditions = ref(true);
const showJson = ref(props.showJson);
// The dump is the one screen that would print a webhook URL whole, id included. Every other surface
// redacts it through `webhookTarget`, so the text of the dump is redacted the same way before it is
// shown: the JSON stays honest about its shape, and the capability does not leave the editor field.
const definitionJson = computed(() => redactWebhookUrls(JSON.stringify(definition.value, null, 2)));

/**
 * Show or hide the definition's JSON.
 *
 * @returns {void}
 */
function toggleJson() {
  showJson.value = !showJson.value;
}
const confirmRef = ref(undefined);
// Bumped only when the editor's rows must be re-derived from the definition the page holds. The
// editor watches this instead of `hash`, so adopting a new hash after a conflict leaves the rows
// the person typed exactly where they are.
const reseedToken = ref(0);
// Whether the editor's error slot is the conflict banner, i.e. whether it offers the reload.
const editorConflict = ref(false);
let confirmFocus;

const triggers = computed(() => toList(definition.value?.trigger));
const conditions = computed(() => toList(definition.value?.condition));
const actions = computed(() => toList(definition.value?.action));

// The entities the definition reads, one Test row each. A clock trigger reads none, so an
// automation that fires at a time has no rows and the panel is the one it always was.
const testRows = computed(() =>
  stateRows(definition.value).map((row) => ({ ...row, label: entityLabel(row.entity, props.discovery?.devices) })),
);
// What the last answer read, so a row can show the value it is overriding rather than leaving the
// person to infer it from the sentence below. Absent until a press: the console holds no live state.
const lastSeen = computed(() => seenStates(testResult.value));
// The override set the last press sent, named beside the verdict so a match is never bare.
const testedStateText = computed(() => {
  const overrides = testedOverrides.value;
  if (!overrides) return '';
  return Object.entries(overrides)
    .flatMap(([entity, values]) =>
      Object.entries(values ?? {}).map(([attribute, value]) => `${entityLabel(entity, props.discovery?.devices)}.${attribute} = ${JSON.stringify(value)}`),
    )
    .join('; ');
});

// Whether the extension arms this automation. The definition on disk is the current answer, unless
// the extension publishes a different version: then the copy says nothing about the live state and
// the published summary is the only answer. A page whose definition has not loaded yet falls back to
// the summary too, so an inactive automation never shows a next fire while the read is in flight.
const active = computed(() => {
  const fromDefinition = definitionIsStale.value ? undefined : definition.value?.active;
  if (fromDefinition !== undefined) return fromDefinition !== false;
  return props.summary?.active !== false;
});

// Why Run now is not offered, shown on both of its buttons: an inactive automation is not
// registered, so a run would answer "not registered" — a dead end rather than a result.
const runBlocked = computed(() =>
  active.value ? undefined : 'Enable this automation first: an inactive one is not registered, so there is nothing to run.',
);

const pageActions = createDetailActions({
  api,
  props,
  state: {
    active,
    busy,
    confirming,
    creating,
    definition,
    duplicateRefusal,
    editorConflict,
    editorError,
    editorOpener,
    editing,
    emit,
    error,
    hash,
    history,
    honourConditions,
    loadedHash,
    refusalSentence,
    refusedToChange,
    removalRefused,
    reseedToken,
    result,
    runResult,
    savingEditor,
    storage: storageOrUndefined(),
    summaryBeforeRun,
    testOverrides,
    testResult,
    testRows,
    testedOverrides,
  },
});
const { askRemove, confirmRemove, duplicate, load, reloadSaved, run, save, setEditorError, staleness, startEditing, test, toggle } = pageActions;

/**
 * Whether the extension holds a different version of this automation than the one the page loaded.
 *
 * The next fire is published live and is computed from the definition the extension holds; the
 * trigger lines are a copy the page read once. After an out-of-band change the two describe
 * different versions, and pairing them would show a trigger beside a fire it cannot produce. The
 * summary publishes the hash of the definition behind its next fire, so the card compares the two
 * and withholds the copy instead of presenting both as one automation.
 *
 * It compares `loadedHash`, the version of the copy on screen, never `hash`: a save conflict moves
 * `hash` to the version on disk while the copy the person read stays where it was, and comparing
 * against the adopted token would call that copy current.
 *
 * @returns {boolean} true when the page's copy is known not to be the extension's current version
 */
const definitionIsStale = computed(() => staleness().stale);
// The note and the withholding come from one comparison, so a card that hides its rows always says
// why. A change this page is making right now is not a disagreement with the extension, so the note
// waits for the re-read to land.
const definitionWithheld = computed(() => staleness().withheld);
const staleNote = computed(() => staleness().note);
const pendingFor = computed(() => props.summary?.pending_for);
// What the definition on disk says about `active`, once it has loaded. Beside the engine's published
// `active` it names a definition whose own `active` is off; a copy that reads on cannot tell a
// definition disabled since it was read from one the engine refused to arm, so the sentence names both.
const definitionActive = computed(() => (definition.value ? definition.value.active !== false : undefined));
// Whether the definition this page read is a one-shot, once it has loaded. A stale copy says nothing
// about the version the extension holds, so nothing the card states about a run's cost may read it.
const executeOnce = computed(() => (definitionIsStale.value ? undefined : definition.value?.execute_once === true));
// Whether the extension arms it, as far as the page can say. The published summary is live and the
// definition is a copy read once, so the summary wins whenever there is one; the definition answers
// only while nothing has been published.
const armed = computed(() => (props.summary ? props.summary.active !== false : active.value));
// What the header pill says. `disabled` needs both sources to agree. A published-inactive summary
// beside a definition that is on cannot say which cause it is, so the pill says only "not armed" and
// the card names both. A stale copy cannot say either: it describes a version the extension no
// longer holds.
const statusLabel = computed(() => {
  if (armed.value) return 'active';
  return props.summary && !definitionIsStale.value && definitionActive.value === true ? 'not armed' : 'disabled';
});

// The clock the page measures against. It ticks, so a page left open across midnight recomputes
// the next fire instead of keeping the one it computed yesterday.
const now = ref(props.now ?? Date.now());
let clockTimer;

/**
 * The next moment this automation fires, exactly as the extension published it.
 *
 * The console used to derive this instant from the trigger's clock text in the browser's calendar,
 * while the extension schedules in the host's: a viewer in another zone read a different moment, and
 * on the two days a year the clock moves it read a time the engine would not honour. The engine now
 * publishes the instant it will fire, so the page renders that and never recomputes one. An inactive
 * automation publishes none, and the page shows none for it.
 *
 * @returns {{at?: string, past?: boolean, reason?: string, short?: string}} the published instant, or why there is none
 */
// What the engine says about a time the clock skips that day; shown instead of the written time.
const shift = computed(() => shiftNote(props.summary, props.engineZone));

const nextFire = computed(() =>
  nextFireView(props.summary ?? { active: active.value }, now.value, {
    definitionActive: definitionIsStale.value ? undefined : definitionActive.value,
    executeOnce: executeOnce.value,
    stale: props.stale,
    hasConnected: props.hasConnected,
    inPlace: true,
  }),
);

/**
 * Why an active automation has no next fire, when the reason is a sun event that does not happen
 * at that place in this season. Without this the page showed an active automation with a blank
 * next fire and no explanation.
 *
 * @returns {string|undefined} the sentence, or undefined when there is nothing to explain
 */
const sunUnavailable = computed(() => {
  // A reason the summary or the definition already gives (a spent one-shot, an event automation)
  // is the answer; the sun sentence is only for a next fire nothing else explains. A stale copy
  // cannot explain a live next fire: it names a trigger the extension may no longer hold.
  if (definitionIsStale.value || !armed.value || nextFire.value.at || !nextFire.value.unexplained) return undefined;
  const sunTrigger = triggers.value.find((trigger) => triggerKindOf(trigger) === 'suncalc');
  return sunTrigger ? sunEventUnavailable(sunTrigger) : undefined;
});

/**
 * Why an active clock automation has no next fire, when the definition holds a time the engine
 * refuses. `matchTimeString` accepts only `HH:MM:SS`, so a trigger written `07:30` fails validation
 * and is never armed; the page says that rather than showing a fire that cannot happen.
 *
 * @returns {string|undefined} the sentence, or undefined when no clock time is at fault
 */
const timeRefused = computed(() => {
  // The clock time it would quote is from the copy this page read, which is not the version the
  // extension holds when the card has said so; the published reason speaks instead.
  if (definitionIsStale.value || !armed.value || nextFire.value.at) return undefined;
  const timeTrigger = triggers.value.find((trigger) => triggerKindOf(trigger) === 'time');
  if (!timeTrigger || engineAcceptsTime(timeTrigger.time)) return undefined;
  return `The extension refuses the time “${displayText(String(timeTrigger.time))}”: a clock time must be written HH:MM:SS, so this automation never fires.`;
});

// Every entry of the definition in the reader's words. The identifier stays separate so the
// template can print it in the mono face while the payload reads as prose.
const describedTriggers = computed(() =>
  triggers.value.map((trigger) => describeTrigger(trigger, { devices: props.discovery?.devices })),
);
const describedConditions = computed(() =>
  conditions.value.map((condition) => describeCondition(condition, { devices: props.discovery?.devices })),
);
const describedActions = computed(() =>
  actions.value.map((action) => describeAction(action, { devices: props.discovery?.devices })),
);
const describedRun = computed(() =>
  toList(runResult.value?.actions).map((action) => describeAction(action, { devices: props.discovery?.devices })),
);

/**
 * The last record the engine published about this automation, in the words the list already uses:
 * a failure in the engine's own text, a late or missed trigger in the console's, and a trigger its
 * conditions stopped in the sentence the list shows. The page had no surface for any of them, so a
 * run that skipped every action, or one a condition stopped, said nothing was sent and nothing
 * about why. The record is read from the published summary, so a manual run shows here as soon as
 * the engine republishes the state.
 *
 * @returns {{label: string, at: string, text: string, kind: string}|undefined} the record, or undefined when the engine has published none
 */
const lastRecord = computed(() => {
  // The list gives `last_error` precedence, so an error a later run followed still reads as the
  // error; the block is the record only when no error was published at all.
  const record = props.summary?.last_error;
  if (!record) {
    const blocked = blockedSentence(props.summary?.last_blocked, { devices: props.discovery?.devices });
    if (blocked === '') return undefined;
    return { label: 'Blocked', at: props.summary.last_blocked.at, text: blocked, kind: 'blocked' };
  }
  const kind = errorKind(record);
  return {
    label: errorLabel(props.summary),
    at: record.at,
    text: kind === 'error' ? readable(record.message) : settleText(record),
    kind,
  };
});

// The pill the record wears, by the one rule the list also reads. A block is not a failure — the
// condition did its job — so it wears the neutral pill the list gives it.
const lastRecordPill = computed(() => {
  if (!lastRecord.value || lastRecord.value.kind === 'blocked') return '';
  return errorPill(props.summary);
});

// Every action this run skipped, in the order the definition holds them. The run carries them beside
// the ones that ran, so a run that skipped two actions names both rather than the last one the single
// `last_error` record kept. A run can skip and still report actions: a scene action counts as run
// before its entries do, so the response's `ran` flag cannot decide whether there is a reason.
const runSkipReasons = computed(() => {
  if (!runResult.value || runResult.value.conditions_failed === true) return [];
  const carried = toList(runResult.value.skipped)
    .map((entry) => readable(entry?.message))
    .filter((text) => text !== '');
  if (carried.length > 0) return carried;
  // An extension that predates the carried list publishes only the one record. Its reason is still
  // this run's when the record is newer than the summary the page held at the press and at least as
  // new as the last run, so the sentence it always gave survives.
  if (!recordFollowsPress(props.summary, summaryBeforeRun.value)) return [];
  const record = lastRecord.value;
  if (!record || record.kind !== 'error' || !errorIsCurrent(props.summary)) return [];
  return [record.text];
});

// A run that sent nothing has two unrelated causes, and the response's `actions: []` is the same
// for both: a condition stopped it, or every action was skipped. Only the engine's own flag tells
// them apart, so the note names the cause that happened rather than guessing conditions. The note
// is the live region's text, so a skipped run's reasons are announced with the outcome, one after
// another, and a run that skipped one action still reads exactly as it always did.
const runStopText = computed(() => {
  if (runResult.value?.conditions_failed === true) return 'The conditions did not pass, so nothing ran.';
  const reasons = runSkipReasons.value.map((reason) => reason.replace(/[.]$/, ''));
  const tail = reasons.length > 0 ? ` ${reasons.join('. ')}.` : '';
  if (runResult.value?.ran === true) return tail.trim();
  return `Nothing was sent: every action was skipped.${tail}`;
});

/**
 * The payload of a described entry as one line of `key value` pairs.
 *
 * @param {{parts: Array<{key: string, value: string}>}} described a described entry
 * @returns {string} the pairs, comma separated, or an empty string when the entry carries none
 */
function partsText(described) {
  return described.parts.map((part) => `${part.key} ${part.value}`.trim()).join(', ');
}

/**
 * What a trigger row is called: the kind it listens for, which is the word a person uses, and its
 * position when the definition holds more than one.
 *
 * @param {Record<string, any>} trigger the trigger as the definition holds it
 * @param {number} index its position in the definition
 * @param {number} total how many triggers the definition holds
 * @returns {string} the row label
 */
function triggerLabel(trigger, index, total) {
  // A definition's trigger has no `kind`; the fields it carries are what say whether it is a clock
  // time, a sun event or a device event. Reading `kind` alone labelled every definition `Event`.
  const kind = kindWord(triggerKindOf(trigger));
  return total > 1 ? `${kind} ${index + 1}` : kind;
}

/**
 * The trigger kind as a capitalised word: `event`, `time` or `sun`, never the engine's spelling.
 *
 * @param {string|undefined} kind trigger kind as the extension reports it
 * @returns {string} the word a person reads
 */
function kindWord(kind) {
  return kindLabel(kind).replace(/^./, (first) => first.toUpperCase());
}

/**
 * Engine text as a person reads it, with the known devices resolved.
 *
 * @param {string|undefined} text detail as the engine wrote it
 * @returns {string} the same text, readable
 */
function readable(text) {
  // Every engine message the page prints goes through the one failure sentence, so a webhook URL in
  // a run's refusal or a skipped action's reason is redacted here rather than on each surface.
  return failureText(text, { devices: props.discovery?.devices });
}

/**
 * The pill colour for an event type, matching the event feed's vocabulary so the history below a
 * feed reads in the same colours.
 *
 * @param {string} type event type as the extension records it
 * @returns {string} pill modifier
 */
function pill(type) {
  if (type === 'error') return 'fd-pill--crit';
  if (type === 'conditions_failed' || type === 'missed') return 'fd-pill--warn';
  if (type === 'ran') return 'fd-pill--ok';
  return '';
}

/**
 * @param {number} index the action's position in the definition
 * @returns {string} the row label, numbered so a run's order stays readable
 */
function actionLabel(index) {
  return `Action ${index + 1}`;
}



function closeEditor() {
  editing.value = false;
  editorError.value = undefined;
  editorConflict.value = false;
  if (creating.value) emit('back');
}

/**
 * Keep Tab inside the remove-confirmation dialog.
 *
 * @param {KeyboardEvent} event the Tab press
 */
function trapConfirmTab(event) {
  trapTabIn(event, confirmRef.value);
}

// Focus belongs inside the dialog while it is open, so Escape reaches it, and back on the button
// that opened it once it closes.
watch(confirming, async (value) => {
  if (typeof document === 'undefined') return;
  if (value) {
    await nextTick();
    // The dialog says `aria-modal="true"`, so the page behind it must actually leave reach: the
    // editor and scene dialogs use `enterDialog` for the same reason, and this one now matches them.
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
    removalRefused.value = false;
    refusalSentence.value = undefined;
    duplicateRefusal.value = undefined;
  },
);

// A reload from disk while the editor is open replaces the version the rows were built from. The
// rows stay (that is the point of the conflict path), but the person is told the disk moved, so
// the next save is a choice they made rather than an overwrite they never saw.
watch(
  () => props.reloadToken,
  async () => {
    const before = loadedHash.value;
    await load();
    if (!editing.value || creating.value || loadedHash.value === before) return;
    setEditorError(CONFLICT_MESSAGE, { conflict: true });
  },
);

// The page's clock: the next fire and the countdown both read it, and a page left open has to move
// past midnight on its own rather than keep yesterday's answer.
const CLOCK_TICK_MS = 30_000;

onMounted(() => {
  clockTimer = setInterval(() => {
    now.value = Date.now();
  }, CLOCK_TICK_MS);
  clockTimer.unref?.();
});

onUnmounted(() => {
  clearInterval(clockTimer);
});

// Opening a detail replaces the list, so the row link that had focus no longer exists and the browser
// drops the keyboard to `<body>`. The heading names the page the person just opened and takes focus
// instead; the list puts focus back on the originating row when they go back. A create page skips
// this: its editor is already open and owns focus.
onMounted(() => {
  if (creating.value) return;
  if (typeof headingRef.value?.focus === 'function') headingRef.value.focus();
});

// A create's save leaves a one-shot note for the page that replaces it: the dialog closes on the
// write, so this page is the first surface that can say the save happened. The note names the
// automation and is taken once, so a stale one can never announce a save on the wrong page.
onMounted(() => {
  if (creating.value) return;
  if (!takeSaved({ storage: storageOrUndefined(), name: props.name, at: Date.now() })) return;
  result.value = { control: 'save', place: 'header', kind: 'ok', text: `Saved “${props.name}”.` };
});

onMounted(load);
</script>

<template>
  <section class="fd-stack">
    <div class="fd-row fd-row-wrap">
      <button class="fd-btn fd-btn--sm" @click="emit('back')">← All automations</button>
      <div class="fd-spacer" />
      <template v-if="!creating">
        <button class="fd-btn fd-btn--sm" :disabled="busy || viewOnly" @click="toggle">
          {{ active ? 'Disable' : 'Enable' }}
        </button>
        <button class="fd-btn fd-btn--sm" :disabled="busy || viewOnly" @click="test('header')">Test</button>
        <button class="fd-btn fd-btn--sm" :disabled="busy || !active" :title="runBlocked" @click="run('header')">
          Run now
        </button>
        <button class="fd-btn fd-btn--sm" :disabled="busy || viewOnly" @click="startEditing">Edit</button>
        <button class="fd-btn fd-btn--sm" :disabled="busy || viewOnly" @click="duplicate">Duplicate</button>
        <button class="fd-btn fd-btn--sm fd-btn--danger" :disabled="busy || viewOnly" @click="askRemove">Remove</button>
      </template>
    </div>

    <!-- What the last write did, where the person pressed it. Save arrives here too: the dialog
         closes on success, so this page is the only surface left that can say the write happened.
         Success is polite (`status`); a refusal or a failure interrupts (`alert`). -->
    <div
      v-if="result && result.place === 'header'"
      :class="result.kind === 'ok' ? 'fd-note' : 'fd-error'"
      :role="result.kind === 'ok' ? 'status' : 'alert'"
      data-testid="write-result"
    >
      {{ result.text }}
    </div>

    <!-- Where the person pressed: a caller who cannot remove anything is told so here, without the
         destructive dialog opening first. -->
    <div v-if="removeRefusal" class="fd-error" role="alert" data-testid="remove-refusal">{{ removeRefusal }}</div>
    <!-- The same rule for Duplicate: a caller who cannot change anything reads the refusal where
         they pressed, and neither the read nor the editor opens. -->
    <div v-if="duplicateRefusal" class="fd-error" role="alert" data-testid="duplicate-refusal">{{ duplicateRefusal }}</div>

    <div class="fd-row fd-row-wrap">
      <!-- tabindex="-1" so the page can take focus on open: a heading is not a tab stop, and this one
           is focused only by the page itself. -->
      <h1 ref="headingRef" class="fd-title" tabindex="-1">{{ creating ? 'New automation' : displayText(name) }}</h1>
      <span v-if="!creating" class="fd-pill" :class="statusLabel === 'not armed' ? 'fd-pill--crit' : armed ? 'fd-pill--ok' : ''">{{ statusLabel }}</span>
    </div>

    <div v-if="error" class="fd-error" role="alert">{{ error }}</div>

    <!-- The rule's facts, opened where the rule sits: rows of the register's own sheet, the same
         labelled structure as the list above, rather than a stack of cards of their own. What the
         engine will do next is as the extension published it. The console never derives the instant
         itself: the engine schedules in its own zone, so a fire computed in the viewer's would be a
         different moment. When there is no published instant the page says why. -->
    <div v-if="!creating" class="fd-reg-sheet" data-testid="rule-facts">
      <div class="fd-row--entry fd-reg-row" data-testid="next-fire">
        <span class="fd-entry-label">next fire</span>
        <div class="fd-reg-value">
          <template v-if="nextFire.at && nextFire.past">
            <span class="fd-muted">{{ nextFire.stale ? 'last known: was' : 'was' }} {{ formatTime(nextFire.at, now) }}</span>
            <span v-if="zoneLabel()" class="fd-muted">· times shown in {{ zoneLabel() }}</span>
            <span v-if="nextFire.stale" class="fd-muted">· that time has passed and {{ staleConnectionClause(hasConnected) }}</span>
            <template v-else>
              <span class="fd-muted">· that time has passed on this browser's clock and the extension has published no newer one</span>
              <span class="fd-muted">· a browser clock that runs ahead looks the same</span>
            </template>
          </template>
          <template v-else-if="nextFire.at">
            <span v-if="nextFire.stale" class="fd-muted">last known:</span>
            <span class="fd-mono">{{ formatTime(nextFire.at, now) }}</span>
            <span class="fd-muted">· {{ relative(nextFire.at, now) }}</span>
            <span v-if="zoneLabel()" class="fd-muted">· times shown in {{ zoneLabel() }}</span>
            <span v-if="engineZone && engineZone !== zoneLabel()" class="fd-muted" data-testid="engine-zone">· the schedule is written in {{ engineZone }}</span>
            <span v-if="shift" class="fd-muted" data-testid="shift-note">· {{ shift.sentence }}</span>
            <span v-if="nextFire.stale" class="fd-muted">· {{ staleConnectionClause(hasConnected) }}</span>
          </template>
          <span v-else-if="sunUnavailable" class="fd-muted">{{ sunUnavailable }}</span>
          <span v-else-if="timeRefused" class="fd-muted">{{ timeRefused }}</span>
          <span v-else class="fd-muted">{{ nextFire.reason }}</span>
        </div>
      </div>

      <div v-if="pendingFor" class="fd-row--entry fd-reg-row" data-testid="pending-for">
        <span class="fd-entry-label">waiting to fire</span>
        <div class="fd-reg-value">
          <span class="fd-mono">runs at {{ formatTime(pendingFor.fires_at) }}</span>
          <span class="fd-muted">countdown started {{ formatTime(pendingFor.started) }}</span>
          <span class="fd-muted">
            · about {{ relative(pendingFor.fires_at, now) }}; the extension counts elapsed time, so a clock change does not move it
          </span>
        </div>
      </div>

      <!-- When the rule last ran, in the list's words. A rule the extension has not seen run since
           it started says that; one whose state carries no start instant keeps the em dash. -->
      <div class="fd-row--entry fd-reg-row" data-testid="last-run">
        <span class="fd-entry-label">last run</span>
        <div class="fd-reg-value">
          <template v-if="summary?.last_run?.at">
            <span>{{ relative(summary.last_run.at, now) }}</span>
            <span v-if="summary.last_run.outcome">· {{ outcomeText(summary.last_run.outcome) }}</span>
          </template>
          <span v-else-if="loadedAt" class="fd-muted">{{ NOT_RUN_SINCE_START }}</span>
          <span v-else class="fd-muted">—</span>
        </div>
      </div>

      <!-- The last record the engine published, in the list's words. A run that skipped every action
           records why, and this is where the owner reads it: the Run panel says only that nothing was
           sent, so without this row the reason had nowhere to appear. A rule its conditions stopped
           used to read here as one that never ran, so that record is the row's too, in a live region
           so a screen reader hears the rule's state change without hunting for it. -->
      <div
        v-if="lastRecord"
        class="fd-row--entry fd-reg-row"
        :data-testid="lastRecord.kind === 'error' ? 'last-error' : lastRecord.kind === 'blocked' ? 'last-blocked' : 'last-settle'"
        :role="lastRecord.kind === 'blocked' ? 'status' : undefined"
      >
        <span class="fd-entry-label">{{ lastRecord.label }}</span>
        <div class="fd-reg-value">
          <span class="fd-pill" :class="lastRecordPill" :title="formatTime(lastRecord.at, now)">{{ relative(lastRecord.at, now) }}</span>
          <span>{{ lastRecord.text }}</span>
        </div>
      </div>
    </div>

    <div v-if="definition && !creating" class="fd-stack" data-testid="definition">
      <div class="fd-row">
        <h2 class="fd-subtitle">Definition</h2>
        <span class="fd-spacer" />
        <button v-if="!definitionWithheld" class="fd-btn fd-btn--sm fd-btn--quiet" @click="toggleJson">{{ showJson ? 'Hide JSON' : 'Show JSON' }}</button>
      </div>

      <!-- The page's copy of the definition is not the extension's current version, so its trigger
           line is not the trigger behind the next fire above. Showing both would be one card
           describing two versions at once, so the copy is withheld and the card says why. The
           sentence names only the disagreement: the hash covers the whole definition, so it cannot
           say which part moved or which side is newer, and the note must not pretend otherwise. -->
      <div v-if="staleNote" class="fd-note" role="status" data-testid="definition-stale">{{ staleNote }}</div>

      <div v-if="!definitionWithheld" class="fd-stack">
        <div class="fd-section">
          <div class="fd-label">Triggers</div>
          <div v-for="(described, index) in describedTriggers" :key="`t${index}`" class="fd-row--entry">
            <span class="fd-entry-label">{{ triggerLabel(triggers[index], index, triggers.length) }}</span>
            <div>
              <span v-if="described.identifier" class="fd-mono">{{ described.identifier }}</span>
              <span v-if="described.identifier && partsText(described)" class="fd-muted"> — </span>
              <span>{{ partsText(described) }}</span>
              <span v-if="!described.identifier && !described.parts.length" class="fd-muted">no detail</span>
            </div>
          </div>
        </div>
        <div v-if="conditions.length" class="fd-section">
          <div class="fd-label">Conditions</div>
          <div v-for="(described, index) in describedConditions" :key="`c${index}`" class="fd-row--entry">
            <span class="fd-entry-label">Condition {{ index + 1 }}</span>
            <div>
              <span v-if="described.identifier" class="fd-mono">{{ described.identifier }}</span>
              <span v-if="described.identifier && partsText(described)" class="fd-muted"> — </span>
              <span>{{ partsText(described) }}</span>
              <span v-if="!described.identifier && !described.parts.length" class="fd-muted">no detail</span>
            </div>
          </div>
        </div>
        <div class="fd-section">
          <div class="fd-label">Actions</div>
          <div v-for="(described, index) in describedActions" :key="`a${index}`" class="fd-row--entry">
            <span class="fd-entry-label">{{ actionLabel(index) }}</span>
            <div>
              <span v-if="described.identifier" class="fd-mono">{{ described.identifier }}</span>
              <span v-if="described.identifier && partsText(described)" class="fd-muted"> — </span>
              <span>{{ partsText(described) }}</span>
              <span v-if="!described.identifier && !described.parts.length" class="fd-muted">no detail</span>
            </div>
          </div>
        </div>
      </div>

      <pre v-if="showJson && !definitionWithheld" class="fd-card fd-mono fd-json" data-testid="definition-json">{{ definitionJson }}</pre>

      <!-- Test, Run and History are the same automation seen three ways, so they are sections of
           the Definition panel rather than panels of their own: one subject, one box. -->
      <div class="fd-section fd-stack" data-testid="test-panel">
        <div class="fd-row">
          <h3 class="fd-subtitle">Test</h3>
          <span class="fd-spacer" />
          <span class="fd-note">Evaluates the trigger and every condition. Runs nothing.</span>
          <button class="fd-btn fd-btn--sm" :disabled="busy || viewOnly" @click="test('panel')">Test</button>
        </div>
        <!-- The answer to this button, beside it. The header's Test sits two screens up, so its own
             press is answered there and never here. -->
        <div
          v-if="result && result.place === 'panel' && result.control === 'test'"
          :class="result.kind === 'ok' ? 'fd-note' : 'fd-error'"
          :role="result.kind === 'ok' ? 'status' : 'alert'"
          data-testid="test-write-result"
        >
          {{ result.text }}
        </div>
        <!-- The engine already takes a state to test against; these rows are where the person gives
             it one. A row left empty is the house's own state, so an untouched panel sends exactly
             the request the button always sent. The rows come from the copy this page read, so they
             are withheld with the definition rows when that copy is not the version the extension
             holds: an override for an entity the live definition does not read would be ignored. -->
        <div v-if="testRows.length && !definitionWithheld" class="fd-section fd-stack" data-testid="test-state">
          <div class="fd-label">Test against a state</div>
          <div v-for="row in testRows" :key="row.key" class="fd-row fd-row-wrap" data-testid="test-state-row">
            <span class="fd-mono">{{ row.label }}.{{ row.attribute }}</span>
            <span class="fd-muted" data-testid="test-state-seen">{{ lastSeen.get(row.key) === undefined ? 'not read yet' : `saw ${lastSeen.get(row.key)}` }}</span>
            <span class="fd-spacer" />
            <input
              v-model="testOverrides[row.key]"
              class="fd-input fd-input--mono"
              :placeholder="`the house's ${row.attribute}`"
              :aria-label="`Test value for ${row.label}.${row.attribute}`"
              data-testid="test-state-input"
            />
          </div>
          <div class="fd-note">
            The value beside each entity is what the last Test read, not a live device reading. Type a value to test that branch: true, false and numbers are read as
            JSON, anything else as text. Leave a row empty to test the house's own state.
          </div>
        </div>
        <!-- The answer to a press of Test is a result the person is waiting for, so it is its own
             small live region: the section around it also holds the heading and the explanation. -->
        <div v-if="testResult" class="fd-stack" role="status" data-testid="test-result">
          <div class="fd-row fd-row-wrap">
            <span class="fd-label">Trigger match</span>
            <span class="fd-pill" :class="testResult.trigger_match ? 'fd-pill--ok' : 'fd-pill--warn'">
              {{ testResult.trigger_match ? 'matches' : 'no match' }}
            </span>
          </div>
          <!-- Which state was tested, so a match is never bare: the engine's detail below names the
               value it compared, and this names the override the person supplied for it. -->
          <div v-if="testedStateText" class="fd-note" data-testid="tested-state">Tested with {{ testedStateText }}.</div>
          <div v-for="trigger in testResult.triggers" :key="`tt${trigger.index}`" class="fd-reg-row fd-mono">
            [{{ kindWord(trigger.kind) }}] {{ readable(trigger.detail) }}
          </div>
          <div v-for="condition in testResult.conditions" :key="`tc${condition.index}`" class="fd-reg-row fd-reg-value">
            <span class="fd-pill" :class="condition.result ? 'fd-pill--ok' : 'fd-pill--warn'">
              {{ condition.result ? 'met' : 'not met' }}
            </span>
            <span class="fd-mono">{{ readable(condition.detail) }}</span>
          </div>
        </div>
      </div>

      <div class="fd-section fd-stack" data-testid="run-panel">
        <div class="fd-row">
          <h3 class="fd-subtitle">Run</h3>
          <span class="fd-spacer" />
          <label v-if="!viewOnly" class="fd-note"><input v-model="honourConditions" type="checkbox" /> honour conditions</label>
          <button class="fd-btn fd-btn--sm" :disabled="busy || !active" :title="runBlocked" @click="run('panel')">Run now</button>
        </div>
        <!-- The answer to this button, beside it. A refused run, or one the console could not send,
             used to land in the page banner above the definition, off screen from here. -->
        <div
          v-if="result && result.place === 'panel' && result.control === 'run'"
          :class="result.kind === 'ok' ? 'fd-note' : 'fd-error'"
          :role="result.kind === 'ok' ? 'status' : 'alert'"
          data-testid="run-write-result"
        >
          {{ result.text }}
        </div>
        <div v-if="!runResult" class="fd-note">
          Runs the actions now, without waiting for the trigger.
          <template v-if="executeOnce">
            It is set to run once, then stop until re-armed, so a run spends it until zigbee2mqtt restarts or it is reloaded, disabled and enabled, or saved.
          </template>
        </div>
        <!-- Same rule as Test: the run's answer is the surface a person is waiting on. -->
        <div v-else class="fd-stack" role="status" data-testid="run-result">
          <div class="fd-row">
            <span class="fd-pill" :class="runResult.ran ? 'fd-pill--ok' : 'fd-pill--warn'">{{ runResult.ran ? 'ran' : 'nothing ran' }}</span>
          </div>
          <div v-if="runStopText" class="fd-note">{{ runStopText }}</div>
          <div v-for="(described, index) in describedRun" :key="`ra${index}`" class="fd-row--entry">
            <span class="fd-entry-label">{{ actionLabel(index) }}</span>
            <div>
              <span v-if="described.identifier" class="fd-mono">{{ described.identifier }}</span>
              <span v-if="described.identifier && partsText(described)" class="fd-muted"> — </span>
              <span>{{ partsText(described) }}</span>
            </div>
          </div>
        </div>
      </div>

      <div class="fd-section fd-stack" data-testid="history-panel">
        <h3 class="fd-subtitle">History</h3>
        <div v-if="history.length === 0" class="fd-note">No event recorded for this automation yet.</div>
        <div v-else class="fd-feed">
          <div v-for="(event, index) in history.slice().reverse()" :key="`h${index}`" class="fd-feed-item">
            <span class="fd-muted">{{ formatTime(event.at) }}</span>
            <span class="fd-pill" :class="pill(event.type)">{{ event.type ? eventTypeLabel(event.type) : 'event' }}</span>
            <span class="fd-mono">{{ describeEvent(event, { devices: discovery?.devices, now }) }}</span>
          </div>
        </div>
      </div>
    </div>

    <div v-if="confirming && canMutate !== false && !refusedToChange" class="fd-scrim">
      <div
        ref="confirmRef"
        class="fd-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fd-remove-title"
        @keydown.esc="confirming = undefined"
        @keydown.tab="trapConfirmTab"
      >
        <h2 id="fd-remove-title" class="fd-subtitle">{{ confirming.title }}</h2>
        <p class="fd-note">{{ confirming.body }}</p>
        <div class="fd-row">
          <span class="fd-spacer" />
          <button class="fd-btn" @click="confirming = undefined">Cancel</button>
          <button class="fd-btn fd-btn--danger" @click="confirmRemove">Remove</button>
        </div>
      </div>
    </div>

    <DefinitionEditor
      v-if="editing"
      :name="name"
      :initial-name="seedName"
      :definition="definition"
      :hash="hash"
      :discovery="discovery"
      :scene-names="sceneNames"
      :error="editorError"
      :conflict="editorConflict"
      :reseed-token="reseedToken"
      :saving="savingEditor"
      :opener="editorOpener"
      @cancel="closeEditor"
      @reload="reloadSaved"
      @save="save"
    />
  </section>
</template>
