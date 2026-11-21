<script setup>
import { computed, ref } from 'vue';
import { filterAutomations, normaliseQuery } from '../automationFilter.js';
import { displayText, errorKind, errorLabel, errorPill, formatTime, humanise, isStaleListState, kindLabel, nextFireView, outcomeText, passedNextFireSentence, relative, settleText, shiftNote, staleConnectionClause, zoneLabel } from '../format.js';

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
});

const emit = defineEmits(['open', 'create']);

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

/**
 * Empty the filter and put the cursor back where the person was typing, so clearing is one gesture
 * rather than a press and then a click.
 *
 * @returns {void}
 */
function clearFilter() {
  filter.value = '';
  filterEl.value?.focus();
}

/**
 * The words a row shows for its name. A name of only whitespace renders as nothing, which left a
 * row whose button had no visible box and could not be clicked; such a row says "Unnamed" instead.
 * The automation's real name stays the value the row opens, so the placeholder never reaches a save.
 *
 * @param {string} name the automation's name
 * @returns {string} the name, or a placeholder when it has no visible characters
 */
function displayName(name) {
  const text = displayText(name);
  return text.trim() === '' ? 'Unnamed automation' : text;
}

/**
 * The engine's own log text, rewritten for a person.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {string} the last error as a reader should see it, or an empty string
 */
function errorText(automation) {
  return humanise(automation.last_error?.message, { devices: props.devices });
}

/**
 * What the record says, by class: a failure in the engine's own words, a late or missed trigger in
 * the console's. The class comes from the engine, so no sentence is recognised by its wording.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {string} the sentence the row shows
 */
function errorSentence(automation) {
  return errorKind(automation.last_error) === 'error' ? errorText(automation) : settleText(automation.last_error);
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
      <h1 class="fd-title">Automations</h1>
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
      />
      <button
        v-if="automations.length > 0 && filter !== ''"
        class="fd-btn fd-btn--sm"
        aria-label="Clear the filter"
        @click="clearFilter"
      >Clear</button>
      <button
        class="fd-btn fd-btn--sm fd-btn--primary"
        :disabled="!canCreate"
        :aria-describedby="shellExplains ? 'list-state' : undefined"
        @click="emit('create')"
      >New automation</button>
    </div>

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

        <div class="fd-panel fd-table-scroll">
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
            <tr v-for="automation in visible" :key="automation.name">
              <td>
                <button
                  class="fd-linkish"
                  :title="displayText(automation.name)"
                  :aria-label="displayName(automation.name)"
                  @click="emit('open', automation.name)"
                >{{ displayName(automation.name) }}</button>
                <div class="fd-muted fd-mono" v-if="automation.entities?.length">{{ automation.entities.join(', ') }}</div>
                <!-- Below 900 px the next fire, last run and last record columns are hidden; this
                     line is where their information stays readable, which is the width a person
                     holds while standing in front of the light that did not come on. -->
                <div class="fd-row-sub">
                  <span>Next fire</span>
                  <span>{{ nextFireText(automation) }}</span>
                  <span v-if="zoneLabel()" class="fd-muted">{{ zoneLabel() }}</span>
                  <span>· Last run</span>
                  <span>{{ relative(automation.last_run?.at, now) }}</span>
                  <span v-if="automation.last_run?.outcome">· {{ outcomeText(automation.last_run.outcome) }}</span>
                </div>
                <!-- The record's class decides its wording: a failure reads as an error, a late or
                     missed trigger reads as what happened. Below 900 px this line is the only place
                     either of them stays readable. -->
                <div v-if="automation.last_error" class="fd-row-sub" :data-testid="errorKind(automation.last_error) === 'error' ? 'last-error' : 'last-settle'">
                  <span>{{ errorLabel(automation) }} {{ relative(automation.last_error.at, now) }} {{ errorSentence(automation) }}</span>
                </div>
              </td>
              <td>
                <span class="fd-pill" :class="automation.active ? 'fd-pill--ok' : ''">
                  {{ automation.active ? 'active' : 'inactive' }}
                </span>
              </td>
              <td><span class="fd-tag">{{ kindLabel(automation.kind) }}</span></td>
              <td class="fd-value" :title="nextFireTitle(automation)">
                <span v-if="nextFireIsCurrent(automation)">{{ nextFireText(automation) }}</span>
                <span v-else class="fd-muted">{{ nextFireText(automation) }}</span>
              </td>
              <td class="fd-value" :title="formatTime(automation.last_run?.at, props.now)">
                {{ relative(automation.last_run?.at, now) }}
                <span class="fd-muted" v-if="automation.last_run?.outcome">· {{ outcomeText(automation.last_run.outcome) }}</span>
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
          </tbody>
        </table>
        </div>
      </template>
    </template>
  </section>
</template>
