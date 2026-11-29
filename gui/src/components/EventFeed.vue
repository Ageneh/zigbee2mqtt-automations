<script setup>
import { computed, onBeforeUpdate, onUpdated, ref, watch } from 'vue';
import { announce } from '../announce.js';
import { clock, dayLabel, displayText, formatTime } from '../format.js';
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

// The select narrows the list without moving focus, so a screen reader gets no answer to the
// change. The shell's live region says which kind is now showing.
watch(typeFilter, (type) => {
  announce(type === '' ? 'Showing every event type.' : `Showing ${eventTypeLabel(type)} events.`);
});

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

/**
 * The calendar day a stamp falls on, as a grouping key. A row whose stamp cannot be read gets an
 * empty key and starts no block, so it never opens a divider with no date.
 *
 * @param {string|undefined} iso ISO timestamp
 * @returns {string} a per-day key, or an empty string
 */
function dayKey(iso) {
  const date = new Date(iso ?? '');
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

const rows = computed(() => {
  const tick = props.now;
  const list = visible.value.map((event) => ({
    event,
    // The row's identity is the record itself, not its content: two errors that share a millisecond
    // are two rows, and so are two that share every field, which the feed now keeps.
    key: eventRowKey(event),
    tick,
    time: clock(event.at),
    stamp: formatTime(event.at),
    // An event with no type is a record the extension did not fill in. `eventTypeLabel` falls back
    // to the raw type, which interpolates as the word "undefined" on screen and in the live region;
    // the feed says what it can instead.
    label: event.type ? eventTypeLabel(event.type) : 'event',
    line: describeEvent(event, { devices: props.devices }),
    day: dayKey(event.at),
    dayName: dayLabel(event.at, tick),
  }));
  // The feed is newest first, so the first row of each calendar day opens a block and the divider
  // above it places every clock time that follows. The time stays on each row; the divider only says
  // which day it belongs to.
  let previousDay;
  for (const row of list) {
    row.showDay = row.day !== '' && row.day !== previousDay;
    if (row.day !== '') previousDay = row.day;
  }
  return list;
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
    <div class="fd-row fd-row-wrap">
      <h1 class="fd-title">Event feed</h1>
      <span class="fd-spacer" />
      <select v-model="filter" class="fd-select" aria-label="Automation">
        <option value="">All automations</option>
        <option v-for="automation in automations" :key="automation.name" :value="automation.name">{{ displayText(automation.name) }}</option>
      </select>
      <select v-model="typeFilter" class="fd-select" aria-label="Event type" data-testid="event-type-filter">
        <option value="">All events</option>
        <option v-for="option in typeOptions" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
    </div>

    <!-- One live region for the feed, mounted whether or not there are rows: a region that is only
         inserted with its text is not a region yet, so the empty sentence could never be spoken. It
         carries the newest event's one sentence, or why the feed shows nothing, and nothing else. -->
    <span role="status" data-testid="event-announcement" class="fd-sr-only">{{ rows.length === 0 ? emptyText : announcement }}</span>

    <div v-if="rows.length === 0" class="fd-empty" data-testid="event-empty">{{ emptyText }}</div>
    <div v-else ref="feedEl" class="fd-feed" data-testid="event-feed">
      <template v-for="row in rows" :key="row.key">
        <!-- One divider per calendar day, on the first row of that day. Without it a feed spanning
             more than a day shows only `HH:MM`, which cannot be placed in time. -->
        <div v-if="row.showDay" class="fd-label fd-feed-day" data-testid="event-day">{{ row.dayName }}</div>
        <div class="fd-feed-item">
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
      </template>
    </div>
  </section>
</template>
