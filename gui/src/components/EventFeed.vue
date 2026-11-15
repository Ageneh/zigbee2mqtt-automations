<script setup>
import { computed, ref } from 'vue';
import { formatTime } from '../format.js';

const props = defineProps({
  events: { type: Array, default: () => [] },
  automations: { type: Array, default: () => [] },
});

const filter = ref('');

const visible = computed(() => (filter.value === '' ? props.events : props.events.filter((event) => event.name === filter.value)));

/**
 * @param {Record<string, unknown>} event one event record
 * @returns {string} the most useful single line of it
 */
function describe(event) {
  if (event.type === 'error') return event.error ?? '';
  if (event.type === 'ran') return JSON.stringify(event.actions ?? []);
  if (event.type === 'conditions_failed') return JSON.stringify(event.conditions ?? []);
  if (event.type === 'triggered') return JSON.stringify(event.trigger ?? {});
  return '';
}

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

    <div v-if="visible.length === 0" class="fd-empty">Nothing yet. Every trigger, failed condition, run and error shows up here.</div>
    <div v-else class="fd-feed" data-testid="event-feed">
      <div v-for="(event, index) in visible" :key="index" class="fd-feed-item">
        <span class="fd-muted fd-value">{{ formatTime(event.at) }}</span>
        <span class="fd-pill" :class="pill(event.type)">{{ event.type }}</span>
        <span class="fd-mono"><strong>{{ event.name }}</strong> {{ describe(event) }}</span>
      </div>
    </div>
  </section>
</template>
