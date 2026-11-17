<script setup>
import { computed, onMounted, ref, watch } from 'vue';
import { api } from '../api.js';
import { triggerKindOf } from '../definitionModel.js';
import { displayText, formatTime, humanise, kindLabel, nextFireOf, relative, zoneLabel } from '../format.js';

const props = defineProps({
  automations: { type: Array, default: () => [] },
  // Whether the console has received the extension's published state at all. Without it an empty
  // list would claim that nothing is published, which is a different fact from "not loaded yet".
  loaded: { type: Boolean, default: false },
  connected: { type: Boolean, default: false },
  // The shell's one answer to "what is this list showing", so the list does not have to guess it
  // from `loaded` and `connected` and disagree with the rest of the console.
  listState: { type: String, default: undefined },
  // The devices discovery knows, so an error naming `#lamp_hall#` can say the friendly name.
  devices: { type: Array, default: () => [] },
  // The clock relative times are measured against. The shell refreshes it; reading `Date.now()`
  // here would let a page left open keep saying "in 47 min" an hour after it was true.
  now: { type: Number, default: () => Date.now() },
  // Definitions the caller already holds, by name. A clock trigger's next fire is computed from
  // its own time rather than read from the published stamp, which is an hour out on the two days
  // the clock moves. The list fetches what it is missing itself; this is the seam a render without
  // a network uses.
  definitions: { type: Object, default: () => ({}) },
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

// The definitions the list fetched for itself, and the summary each one was fetched for. A summary
// that changes means the definition may have changed too, so it is fetched again.
const fetched = ref({});
const fetchedFor = new Map();

/**
 * The facts of a summary that a definition fetch depends on. A republish that changes none of them
 * — the common case, since the state topic is republished on every event — does not refetch.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {string} the summary's key facts
 */
function summaryKey(automation) {
  return `${automation.kind ?? ''}|${automation.active ?? ''}|${automation.next_fire ?? ''}`;
}

/**
 * Whether a row's next fire is computed rather than published: a clock trigger from its own time, a
 * sun event from the extension's calculation. An event trigger has no next fire at all.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {boolean} whether the list needs the definition
 */
function needsDefinition(automation) {
  return automation.kind === 'time' || automation.kind === 'suncalc';
}

/**
 * Read the definitions the rows need, for the rows whose summary changed since the last read.
 *
 * A failed read leaves the published stamp in place: an automation the extension refuses to serve
 * still has a row, and a blank next fire would be a worse answer than the extension's own.
 */
async function refreshDefinitions() {
  const next = { ...fetched.value };
  let changed = false;
  for (const automation of props.automations ?? []) {
    if (!needsDefinition(automation)) continue;
    const name = automation.name;
    const key = summaryKey(automation);
    if (fetchedFor.get(name) === key) continue;
    fetchedFor.set(name, key);
    try {
      const read = await api.read(name);
      if (read?.definition) {
        next[name] = read.definition;
        changed = true;
      }
    } catch {
      // Keep whatever was known before; the published stamp is the fallback.
    }
  }
  if (changed) fetched.value = next;
}

/**
 * The next fire of a row, as a stamp the time formatters accept.
 *
 * A clock trigger is computed in the local calendar as the shell's clock ticks, so a page left open
 * past midnight recomputes it. A sun event's time comes from the extension, and its published stamp
 * is the only value the console has.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {string|undefined} ISO timestamp, or undefined when the row has no next fire
 */
function nextFireAt(automation) {
  const definition = props.definitions[automation.name] ?? fetched.value[automation.name];
  const triggers = Array.isArray(definition?.trigger) ? definition.trigger : [definition?.trigger];
  const occurrences = triggers
    .filter((trigger) => trigger && triggerKindOf(trigger) === 'time')
    .map((trigger) => nextFireOf(trigger, props.now))
    .filter((occurrence) => occurrence !== undefined)
    .sort((left, right) => left.getTime() - right.getTime());
  if (occurrences.length > 0) return occurrences[0].toISOString();
  return automation.next_fire;
}

/**
 * A next fire with the zone it is rendered in, for a tooltip. The instant is the extension's; the
 * words are the viewer's clock, so the tooltip says which clock that is.
 *
 * @param {Record<string, any>} automation one automation summary
 * @returns {string} the absolute stamp, and the zone when the browser names one
 */
function nextFireTitle(automation) {
  const zone = zoneLabel();
  const stamp = formatTime(nextFireAt(automation));
  return zone ? `${stamp} (${zone})` : stamp;
}

onMounted(refreshDefinitions);
watch(() => props.automations, refreshDefinitions);
</script>

<template>
  <section class="fd-stack">
    <div class="fd-row fd-row-wrap">
      <h1 class="fd-title">Automations</h1>
      <span v-if="showCount" class="fd-pill">{{ automations.length }}</span>
      <span class="fd-spacer" />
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

    <div v-else-if="automations.length > 0" class="fd-panel fd-table-scroll">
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
            <th scope="col">Last error</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="automation in automations" :key="automation.name">
            <td>
              <button
                class="fd-linkish"
                :title="displayText(automation.name)"
                :aria-label="displayName(automation.name)"
                @click="emit('open', automation.name)"
              >{{ displayName(automation.name) }}</button>
              <div class="fd-muted fd-mono" v-if="automation.entities?.length">{{ automation.entities.join(', ') }}</div>
              <!-- Below 900 px the next fire, last run and last error columns are hidden; this
                   line is where their information stays readable, which is the width a person
                   holds while standing in front of the light that did not come on. -->
              <div class="fd-row-sub">
                <span>Next fire</span>
                <span>{{ relative(nextFireAt(automation), now) }}</span>
                <span v-if="zoneLabel()" class="fd-muted">{{ zoneLabel() }}</span>
                <span>· Last run</span>
                <span>{{ relative(automation.last_run?.at, now) }}</span>
                <span v-if="automation.last_run?.outcome">· {{ automation.last_run.outcome }}</span>
              </div>
              <div v-if="automation.last_error" class="fd-row-sub" data-testid="last-error">
                <span>Last error {{ relative(automation.last_error.at, now) }} {{ errorText(automation) }}</span>
              </div>
            </td>
            <td>
              <span class="fd-pill" :class="automation.active ? 'fd-pill--ok' : ''">
                {{ automation.active ? 'active' : 'inactive' }}
              </span>
            </td>
            <td><span class="fd-tag">{{ kindLabel(automation.kind) }}</span></td>
            <td class="fd-value" :title="nextFireTitle(automation)">
              {{ relative(nextFireAt(automation), now) }}
            </td>
            <td class="fd-value" :title="formatTime(automation.last_run?.at)">
              {{ relative(automation.last_run?.at, now) }}
              <span class="fd-muted" v-if="automation.last_run?.outcome">· {{ automation.last_run.outcome }}</span>
            </td>
            <td>
              <span
                v-if="automation.last_error"
                class="fd-pill fd-pill--crit"
                :title="formatTime(automation.last_error.at)"
              >
                {{ relative(automation.last_error.at, now) }}
              </span>
              <span v-else class="fd-muted">—</span>
              <div
                v-if="automation.last_error?.message"
                class="fd-muted fd-truncate"
                :title="errorText(automation)"
              >
                <!-- The leading space keeps the pill's time and the message apart in the cell's
                     text, which is what a screen reader and a copy-paste read. -->
                {{ ' ' + errorText(automation) }}
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
