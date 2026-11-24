<script setup>
import { computed, onBeforeUpdate, onUpdated, ref } from 'vue';
import { clock, displayText, formatTime } from '../format.js';
import { describeEvent, EVENT_TYPES, eventTypeLabel } from '../describe.js';
import { anchorScrollTop, eventRowKey } from '../shellState.js';

const props = defineProps({
  events: { type: Array, default: () => [] },
  automations: { type: Array, default: () => [] },
  devices: { type: Array, default: () => [] },
  // The shell refreshes this every 30 seconds, so a row's time text is re-derived on that tick
  // rather than frozen at the moment the page loaded.
  now: { type: Number, default: () => Date.now() },
  // The selected automation, when the shell wants to open the feed already narrowed. The select
  // below changes it from the page itself.
  filter: { type: String, default: '' },
  // The selected event type, when the shell wants to open the feed already narrowed to one kind.
  // The second select below changes it from the page itself.
  type: { type: String, default: '' },
});

const filter = ref(props.filter);
const typeFilter = ref(props.type);
const feedEl = ref(null);

// The type options carry the same label a row's pill shows, so the select and the rows speak one
// vocabulary rather than two.
const typeOptions = EVENT_TYPES.map((type) => ({ value: type, label: eventTypeLabel(type) }));

// Both filters narrow the same list: a row shows only when it matches the chosen automation (or none
// is chosen) and the chosen type (or none is chosen).
const visible = computed(() =>
  props.events.filter(
    (event) => (filter.value === '' || event.name === filter.value) && (typeFilter.value === '' || event.type === typeFilter.value),
  ),
);

// What to say when no rows show. It names the filter that is hiding rows instead of claiming the
// feed is empty, and it never blames the automation when the type is what hides them.
const emptyText = computed(() => {
  const typeLabel = typeFilter.value === '' ? '' : eventTypeLabel(typeFilter.value);
  const automation = filter.value;
  if (typeLabel !== '' && automation !== '') return `No “${typeLabel}” events for “${displayText(automation)}” yet.`;
  if (typeLabel !== '') return `No “${typeLabel}” events yet.`;
  if (automation !== '') return `No events for “${displayText(automation)}” yet.`;
  return 'Nothing yet. Triggers, runs, failed conditions and errors appear here as they happen.';
});

const rows = computed(() => {
  const tick = props.now;
  return visible.value.map((event) => ({
    event,
    // The row's identity is the record itself, not its content: two errors that share a millisecond
    // are two rows, and so are two that share every field, which the feed now keeps.
    key: eventRowKey(event),
    tick,
    time: clock(event.at),
    stamp: formatTime(event.at),
    label: eventTypeLabel(event.type),
    line: describeEvent(event, { devices: props.devices }),
  }));
});

// The newest row, as one sentence, for the feed's own narrow live region. The whole section used to
// be the live region, which made every arrival re-announce the list; this announces only what is new.
const announcement = computed(() => {
  const newest = rows.value[0];
  if (!newest) return '';
  return `${newest.label}: ${displayText(newest.event.name)} ${displayText(newest.line)}`;
});

// A person reading an old error keeps their place. New rows are prepended, and a fixed scrollTop
// would push the line they are reading further down by one row per arrival; growing the offset by
// exactly the height that was added above holds the first visible row where it was.
let scrollBefore = 0;
let heightBefore = 0;

onBeforeUpdate(() => {
  const element = feedEl.value;
  if (!element) return;
  scrollBefore = element.scrollTop;
  heightBefore = element.scrollHeight;
});

onUpdated(() => {
  const element = feedEl.value;
  if (!element) return;
  const next = anchorScrollTop({ scrollTop: scrollBefore, addedAbove: element.scrollHeight - heightBefore });
  if (next !== element.scrollTop) element.scrollTop = next;
});

/**
 * @param {string} type event type
 * @returns {string} pill modifier
 */
function pill(type) {
  if (type === 'error') return 'fd-pill--crit';
  if (type === 'conditions_failed' || type === 'not_armed') return 'fd-pill--warn';
  if (type === 'ran') return 'fd-pill--ok';
  return '';
}
</script>

<template>
  <section class="fd-stack">
    <div class="fd-row">
      <h1 class="fd-title">Event feed</h1>
      <span class="fd-spacer" />
      <select v-model="filter" class="fd-select">
        <option value="">All automations</option>
        <option v-for="automation in automations" :key="automation.name" :value="automation.name">{{ displayText(automation.name) }}</option>
      </select>
      <select v-model="typeFilter" class="fd-select" data-testid="event-type-filter">
        <option value="">All events</option>
        <option v-for="option in typeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
    </div>

    <div v-if="rows.length === 0" class="fd-empty" data-testid="event-empty">{{ emptyText }}</div>
    <div v-else ref="feedEl" class="fd-feed" data-testid="event-feed">
      <!-- The feed's live region is this one sentence, not the list: a screen reader hears the new
           event and nothing it already read. -->
      <span role="status" data-testid="event-announcement" class="fd-sr-only">{{ announcement }}</span>
      <div v-for="row in rows" :key="row.key" class="fd-feed-item">
        <span class="fd-muted fd-value" :title="row.stamp">{{ row.time }}</span>
        <span class="fd-pill" :class="pill(row.event.type)">{{ row.label }}</span>
        <!-- The separator only exists to hold the name apart from what happened, so an event with
             nothing to describe (`describeEvent` returns an empty string) shows no dot. The line
             itself already renders nothing when it is empty. An error with an empty message is the
             case that reaches here. -->
        <span class="fd-value"
          ><strong>{{ displayText(row.event.name) }}</strong
          ><span v-if="row.line" class="fd-feed-sep" aria-hidden="true">·</span>{{ row.line }}</span
        >
      </div>
    </div>
  </section>
</template>
