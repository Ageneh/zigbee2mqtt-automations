<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { api } from '../api.js';
import { namedScenes, optimisticPermit, permitStatus, reconcilePermit } from '../discoveryView.js';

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

function stopTicker() {
  if (!ticker) return;
  clearInterval(ticker);
  ticker = undefined;
}

onBeforeUnmount(stopTicker);

const reachable = computed(() => props.discovery?.reachable === true);
const connected = computed(() => props.discovery?.connected === true);

// The window the console just asked for, until z2m's own `bridge/info` republish confirms it.
const assumed = ref(undefined);
const permit = computed(() =>
  assumed.value
    ? permitStatus({ permit_join: { ...assumed.value, stale: false } }, now.value)
    : permitStatus(props.discovery, now.value),
);
const permitActive = computed(() => permit.value.active);
const permitKnown = computed(() => permit.value.known);
const scenes = computed(() => namedScenes(props.discovery));

// The ticker exists only while there is a countdown to advance.
watch(
  () => permit.value.active,
  (active) => {
    if (active) startTicker();
    else stopTicker();
  },
  { immediate: true },
);

// Reconcile the assumed window with what z2m reports, and drop it the moment the model is stale.
watch(
  () => props.discovery?.permit_join,
  (next) => {
    assumed.value = reconcilePermit(assumed.value, next);
  },
  { deep: true },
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
  act('open', async () => {
    await api.permitJoin(240);
    // Show the window at once; the model catches up on z2m's next `bridge/info`.
    assumed.value = optimisticPermit(240);
  });
}

function closePairing() {
  act('close', async () => {
    await api.permitJoin(0);
    assumed.value = optimisticPermit(0);
  });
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
      <span class="fd-mono fd-muted" data-testid="bridge-state">bridge state: {{ discovery?.bridge_state ?? 'unknown' }}</span>
      <span class="fd-spacer" />
      <button class="fd-btn fd-btn--sm" :disabled="busy" @click="emit('changed')">Reload view</button>
    </div>

    <div v-if="error" class="fd-error">{{ error }}</div>

    <div v-if="discovery?.rejections?.length" class="fd-error" data-testid="discovery-rejections">
      <div v-for="rejection in discovery.rejections" :key="rejection.topic">
        z2m's {{ rejection.topic }} payload was rejected at {{ rejection.at }}: {{ rejection.message }}. What is
        shown below is the last accepted picture, not the current one.
      </div>
    </div>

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
        <span class="fd-pill" :class="permitKnown ? (permitActive ? 'fd-pill--ok' : 'fd-pill--warn') : 'fd-pill--warn'" data-testid="pairing-state">
          {{ permit.label }}
        </span>
        <span class="fd-spacer" />
        <button
          class="fd-btn fd-btn--sm fd-btn--primary"
          data-testid="pairing-open"
          :disabled="busy || !reachable || permitActive"
          :title="!connected ? 'the broker is not connected' : !reachable ? 'z2m is not reachable' : ''"
          @click="openPairing"
        >
          Open pairing (4 min)
        </button>
        <button
          class="fd-btn fd-btn--sm fd-btn--danger"
          data-testid="pairing-close"
          :disabled="busy || !reachable || !permitActive"
          @click="closePairing"
        >
          Close now
        </button>
      </div>
      <div v-if="!connected" class="fd-note" data-testid="pairing-disabled-reason">
        The MQTT broker is not connected, so pairing is disabled.
      </div>
      <div v-else-if="!reachable" class="fd-note" data-testid="pairing-disabled-reason">
        z2m is not reachable, so its pairing window is unknown and cannot be changed.
      </div>
      <div v-else class="fd-note">Opens z2m's permit-join window for four minutes. Only ever on this click.</div>
    </div>

    <div class="fd-panel fd-stack">
      <h2 class="fd-subtitle">
        Devices <span class="fd-pill">{{ discovery?.devices?.length ?? 0 }}</span>
        <span v-if="!reachable" class="fd-pill fd-pill--warn" data-testid="devices-stale">last known — stale</span>
      </h2>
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
      <h2 class="fd-subtitle">Scenes <span class="fd-pill">{{ scenes.length }}</span></h2>
      <div v-if="!scenes.length" class="fd-note">No named scene reported.</div>
      <div v-for="(scene, index) in scenes" :key="`${scene.name}-${index}`" class="fd-card fd-row fd-row-wrap">
        <strong>{{ scene.name }}</strong>
        <span class="fd-pill">{{ scene.source }}</span>
        <span v-if="scene.owner" class="fd-muted">{{ scene.owner }}</span>
      </div>
    </div>
  </section>
</template>
