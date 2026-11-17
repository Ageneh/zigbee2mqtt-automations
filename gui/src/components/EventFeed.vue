<script setup>
import { computed, ref } from 'vue';
import { clock, formatTime } from '../format.js';
import { describeEvent, eventTypeLabel } from '../describe.js';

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
});

const filter = ref(props.filter);

const visible = computed(() => (filter.value === '' ? props.events : props.events.filter((event) => event.name === filter.value)));

const rows = computed(() => {
  const tick = props.now;
  return visible.value.map((event) => ({
    event,
    tick,
    time: clock(event.at),
    stamp: formatTime(event.at),
    label: eventTypeLabel(event.type),
    line: describeEvent(event, { devices: props.devices }),
  }));
});

/**
 * @param {string} type event type
 * @returns {string} pill modifier
 */
function pill(type) {
  if (type === 'error') return 'fd-pill--crit';
  if (type === 'conditions_failed') return 'fd-pill--warn';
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
        <option v-for="automation in automations" :key="automation.name" :value="automation.name">{{ automation.name }}</option>
      </select>
    </div>

    <div v-if="rows.length === 0 && filter !== ''" class="fd-empty" data-testid="event-empty">No events for “{{ filter }}” yet.</div>
    <div v-else-if="rows.length === 0" class="fd-empty" data-testid="event-empty">Nothing yet. Triggers, runs, failed conditions and errors appear here as they happen.</div>
    <div v-else class="fd-feed" data-testid="event-feed">
      <div v-for="row in rows" :key="`${row.event.at}|${row.event.name}|${row.event.type}`" class="fd-feed-item">
        <span class="fd-muted fd-value" :title="row.stamp">{{ row.time }}</span>
        <span class="fd-pill" :class="pill(row.event.type)">{{ row.label }}</span>
        <span class="fd-value"
          ><strong>{{ row.event.name }}</strong
          ><span class="fd-feed-sep" aria-hidden="true">·</span>{{ row.line }}</span
        >
      </div>
    </div>
  </section>
</template>
