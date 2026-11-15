<script setup>
import { formatTime, kindLabel } from '../format.js';

defineProps({
  automations: { type: Array, default: () => [] },
});

const emit = defineEmits(['open']);
</script>

<template>
  <section class="fd-stack">
    <div class="fd-row">
      <h1 class="fd-title">Automations</h1>
      <span class="fd-pill">{{ automations.length }}</span>
    </div>

    <div v-if="automations.length === 0" class="fd-empty">
      No automation is published yet. The extension publishes its list once it has loaded automations.yaml.
    </div>

    <div v-else class="fd-panel" style="padding: 0; overflow: hidden">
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
          <tr v-for="automation in automations" :key="automation.name" @click="emit('open', automation.name)">
            <td>
              <div>{{ automation.name }}</div>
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
              <span class="fd-pill fd-pill--crit" v-if="automation.last_error">{{ formatTime(automation.last_error.at) }}</span>
              <span class="fd-muted" v-else>—</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>
