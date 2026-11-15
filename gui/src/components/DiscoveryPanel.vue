<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { api } from '../api.js';

// What z2m actually has, plus the one explicit write the console makes: opening the permit-join
// window. The countdown is derived from the broker's absolute end time, never from a local timer
// that could drift out of sync with z2m.
const props = defineProps({
  discovery: { type: Object, default: undefined },
});

const emit = defineEmits(['changed']);

const now = ref(Date.now());
const busy = ref(false);
const error = ref(undefined);
let ticker;

function startTicker() {
  if (ticker) return;
  ticker = setInterval(() => {
    now.value = Date.now();
  }, 1000);
  ticker.unref?.();
}

onBeforeUnmount(() => clearInterval(ticker));

const reachable = computed(() => props.discovery?.reachable === true);
const connected = computed(() => props.discovery?.connected === true);
const permitActive = computed(() => props.discovery?.permit_join?.active === true);
const permitEnd = computed(() => props.discovery?.permit_join?.end ?? null);

const remaining = computed(() => {
  if (!permitActive.value) return 0;
  if (permitEnd.value === null) return null;
  return Math.max(0, Math.ceil((permitEnd.value - now.value) / 1000));
});

const remainingLabel = computed(() => {
  if (!permitActive.value) return 'closed';
  if (remaining.value === null) return 'open';
  const seconds = remaining.value;
  const minutes = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return `${minutes}:${String(rest).padStart(2, '0')} left`;
});

watch(
  () => props.discovery?.permit_join?.active,
  (active) => {
    if (active) startTicker();
  },
  { immediate: true },
);

async function act(label, work) {
  busy.value = label;
  error.value = undefined;
  try {
    await work();
    emit('changed');
  } catch (failure) {
    error.value = failure.message;
  } finally {
    busy.value = undefined;
  }
}

function openPairing() {
  act('open', () => api.permitJoin(240));
}

function closePairing() {
  act('close', () => api.permitJoin(0));
}

function capabilityList(device) {
  const capabilities = device?.capabilities ?? {};
  return Object.keys(capabilities).filter((name) => capabilities[name] === true);
}
</script>

<template>
  <section class="fd-stack">
    <div class="fd-row fd-row-wrap">
      <h1 class="fd-title">Discovery</h1>
      <span class="fd-pill" :class="reachable ? 'fd-pill--ok' : 'fd-pill--warn'">
        {{ reachable ? 'z2m reachable' : 'z2m not reachable' }}
      </span>
      <span class="fd-spacer" />
      <button class="fd-btn fd-btn--sm" :disabled="busy" @click="emit('changed')">Refresh</button>
    </div>

    <div v-if="error" class="fd-error">{{ error }}</div>

    <div v-if="!reachable" class="fd-error" data-testid="discovery-banner">
      z2m is not reachable or its bridge state is stale.
      <template v-if="discovery?.last_read">Last successful read: {{ discovery.last_read }}.</template>
      <template v-else>No bridge read has succeeded yet.</template>
      Picking from the config file's own entities instead.
    </div>

    <!-- Pairing: visually separate from everything else, and never fired on load. -->
    <div class="fd-panel fd-stack" data-testid="pairing-panel" style="border: 1px solid var(--fd-warn, #b26b00)">
      <div class="fd-row fd-row-wrap">
        <h2 class="fd-subtitle">Pair a new device</h2>
        <span class="fd-pill" :class="permitActive ? 'fd-pill--ok' : 'fd-pill--warn'" data-testid="pairing-state">
          {{ permitActive ? remainingLabel : 'closed' }}
        </span>
        <span class="fd-spacer" />
        <button
          class="fd-btn fd-btn--sm fd-btn--primary"
          data-testid="pairing-open"
          :disabled="busy || !connected || permitActive"
          :title="!connected ? 'the broker is not connected' : ''"
          @click="openPairing"
        >
          Open pairing (4 min)
        </button>
        <button
          class="fd-btn fd-btn--sm fd-btn--danger"
          data-testid="pairing-close"
          :disabled="busy || !connected || !permitActive"
          @click="closePairing"
        >
          Close now
        </button>
      </div>
      <div v-if="!connected" class="fd-note" data-testid="pairing-disabled-reason">
        The MQTT broker is not connected, so pairing is disabled.
      </div>
      <div v-else class="fd-note">Opens z2m's permit-join window for four minutes. Only ever on this click.</div>
    </div>

    <div class="fd-panel fd-stack">
      <h2 class="fd-subtitle">Devices <span class="fd-pill">{{ discovery?.devices?.length ?? 0 }}</span></h2>
      <div v-if="!discovery?.devices?.length" class="fd-note">
        {{ reachable ? 'z2m reports no devices.' : 'No live devices; see the config-file names below.' }}
      </div>
      <div v-for="device in discovery?.devices ?? []" :key="device.ieee_address" class="fd-card fd-stack">
        <div class="fd-row fd-row-wrap">
          <strong>{{ device.friendly_name }}</strong>
          <span class="fd-mono fd-muted">{{ device.ieee_address }}</span>
          <span v-if="device.model" class="fd-tag">{{ device.model }}</span>
        </div>
        <div class="fd-row fd-row-wrap">
          <span v-for="capability in capabilityList(device)" :key="capability" class="fd-pill">{{ capability }}</span>
        </div>
      </div>
      <div v-if="!reachable && discovery?.config_devices?.length" class="fd-stack">
        <div class="fd-label">From the config file (not live)</div>
        <div v-for="entry in discovery.config_devices" :key="entry.friendly_name" class="fd-card fd-mono">{{ entry.friendly_name }}</div>
      </div>
    </div>

    <div class="fd-panel fd-stack">
      <h2 class="fd-subtitle">Groups <span class="fd-pill">{{ discovery?.groups?.length ?? 0 }}</span></h2>
      <div v-if="!discovery?.groups?.length" class="fd-note">No group reported.</div>
      <div v-for="group in discovery?.groups ?? []" :key="group.id" class="fd-card fd-stack">
        <div class="fd-row fd-row-wrap">
          <strong>{{ group.friendly_name }}</strong>
          <span class="fd-mono fd-muted">id {{ group.id }}</span>
          <span class="fd-pill">{{ group.members.length }} members</span>
        </div>
      </div>
    </div>

    <div class="fd-panel fd-stack">
      <h2 class="fd-subtitle">Scenes <span class="fd-pill">{{ discovery?.scenes?.length ?? 0 }}</span></h2>
      <div v-if="!discovery?.scenes?.length" class="fd-note">No scene reported.</div>
      <div v-for="(scene, index) in discovery?.scenes ?? []" :key="`${scene.name}-${index}`" class="fd-card fd-row fd-row-wrap">
        <strong>{{ scene.name }}</strong>
        <span class="fd-pill">{{ scene.source }}</span>
        <span v-if="scene.owner" class="fd-muted">{{ scene.owner }}</span>
      </div>
    </div>
  </section>
</template>
