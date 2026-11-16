<script setup>
import { formatTime, kindLabel } from '../format.js';

defineProps({
  automations: { type: Array, default: () => [] },
  // Whether the console has received the extension's published state at all. Without it an empty
  // list would claim that nothing is published, which is a different fact from "not loaded yet".
  loaded: { type: Boolean, default: false },
  connected: { type: Boolean, default: false },
});

const emit = defineEmits(['open', 'create']);
</script>

<template>
  <section class="fd-stack">
    <div class="fd-row fd-row-wrap">
      <h1 class="fd-title">Automations</h1>
      <span class="fd-pill">{{ automations.length }}</span>
      <span class="fd-spacer" />
      <button class="fd-btn fd-btn--sm fd-btn--primary" @click="emit('create')">New automation</button>
    </div>

    <div v-if="!loaded && !connected" class="fd-empty">
      The console is not connected to the broker yet. The automation list appears once the extension
      has published its state.
    </div>
    <div v-else-if="!loaded" class="fd-empty">Loading automations…</div>
    <div v-else-if="automations.length === 0" class="fd-empty">
      automations.yaml has no automation yet. Press “New automation” to create one.
    </div>

    <div v-else class="fd-panel fd-table-scroll">
      <table class="fd-table" data-testid="automations">
        <thead>
          <tr>
            <th>Name</th>
            <th>Active</th>
            <th>Trigger</th>
            <th>Next fire</th>
            <th>Last run</th>
            <th>Last error</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="automation in automations" :key="automation.name">
            <td>
              <button class="fd-linkish" @click="emit('open', automation.name)">{{ automation.name }}</button>
              <div class="fd-muted fd-mono" v-if="automation.entities?.length">{{ automation.entities.join(', ') }}</div>
            </td>
            <td>
              <span class="fd-pill" :class="automation.active ? 'fd-pill--ok' : ''">
                {{ automation.active ? 'active' : 'inactive' }}
              </span>
            </td>
            <td><span class="fd-tag">{{ kindLabel(automation.kind) }}</span></td>
            <td class="fd-value">{{ formatTime(automation.next_fire) }}</td>
            <td class="fd-value">
              {{ formatTime(automation.last_run?.at) }}
              <span class="fd-muted" v-if="automation.last_run?.outcome">· {{ automation.last_run.outcome }}</span>
            </td>
            <td>
              <span v-if="automation.last_error" class="fd-pill fd-pill--crit" :title="automation.last_error.message">
                {{ formatTime(automation.last_error.at) }}
              </span>
              <span v-else class="fd-muted">—</span>
              <div v-if="automation.last_error?.message" class="fd-muted fd-truncate" :title="automation.last_error.message">
                {{ automation.last_error.message }}
              </div>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
