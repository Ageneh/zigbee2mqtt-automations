<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { api } from '../api.js';
import { announce } from '../announce.js';
import { keepFocusAcrossBusy } from '../dialogFocus.js';
import { clock, displayText, formatTime } from '../format.js';
import {
  automationsUsing,
  memberCount,
  namedScenes,
  optimisticPermit,
  permitStatus,
  reconcilePermit,
  rejectionSubject,
} from '../discoveryView.js';

// What z2m actually has, plus the one explicit write the console makes: opening the permit-join
// window. The countdown is derived from the broker's absolute end time, never from a local timer
// that could drift out of sync with z2m.
const props = defineProps({
  discovery: { type: Object, default: undefined },
  // The automation summaries the shell already holds. The panel derives each device's users from
  // their published `entities`, so nothing new is requested and a save, removal or enable that
  // changes those entities re-renders the mapping with no reload.
  automations: { type: Array, default: undefined },
  // A run-only console cannot pair: opening the pairing window is a change, and the shell has
  // already said so above the page.
  viewOnly: { type: Boolean, default: false },
});

const emit = defineEmits(['changed']);

const now = ref(Date.now());
const busy = ref(false);
// A pairing button disables itself while the request runs, which drops the keyboard to `<body>`;
// the watcher puts focus back on the button that pressed once it is enabled again.
keepFocusAcrossBusy(computed(() => Boolean(busy.value)));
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
// Re-read against the clock so a request z2m never confirms drops out on its own after the grace.
const shownAssumed = computed(() => reconcilePermit(assumed.value, props.discovery?.permit_join, now.value));
const permit = computed(() =>
  shownAssumed.value
    ? permitStatus({ permit_join: { ...shownAssumed.value, stale: false, requested: shownAssumed.value.active } }, now.value)
    : permitStatus(props.discovery, now.value),
);
const permitActive = computed(() => permit.value.active);
const permitKnown = computed(() => permit.value.known);
const scenes = computed(() => namedScenes(props.discovery));

// The ticker exists only while there is a countdown to advance.
watch(
  () => permit.value.active || assumed.value !== undefined,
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

// Once the grace has passed the pill is back on the model; forget the request so it cannot return.
watch(shownAssumed, (next) => {
  if (next === undefined) assumed.value = undefined;
});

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

/**
 * Ask the shell for a fresh device list, and say so in the live region: the button's own label does
 * not change, so a press would otherwise be silent until the list arrives.
 *
 * @returns {void}
 */
function refresh() {
  announce('Refreshing the device list.');
  emit('changed');
}

function openPairing() {
  act('open', async () => {
    await api.permitJoin(240);
    now.value = Date.now();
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

// Which automations read this device, from the summaries the shell already holds. An empty answer
// is a fact the row states, not a gap in the render.
function usersOf(device) {
  return automationsUsing(props.automations, device?.friendly_name);
}
</script>

<template>
  <section class="fd-stack">
    <div class="fd-row fd-row-wrap">
      <h1 class="fd-title">Discovery</h1>
      <span class="fd-pill" :class="reachable ? 'fd-pill--ok' : 'fd-pill--warn'">
        {{ reachable ? 'Zigbee2MQTT answering' : 'Zigbee2MQTT not answering' }}
      </span>
      <span class="fd-mono fd-muted" data-testid="bridge-state">Zigbee2MQTT: {{ discovery?.bridge_state ?? 'unknown' }}</span>
      <span class="fd-spacer" />
      <button class="fd-btn fd-btn--sm" :disabled="busy" @click="refresh">Refresh</button>
    </div>

    <p class="fd-note" data-testid="discovery-scope">
      This console manages automations and scenes; it does not read or toggle device state — change a device in Home Assistant or Zigbee2MQTT.
    </p>

    <div v-if="error" class="fd-error" role="alert">{{ error }}</div>

    <div v-if="discovery?.rejections?.length" class="fd-panel fd-panel--warn" data-testid="discovery-rejections" role="alert">
      <div v-for="rejection in discovery.rejections" :key="rejection.topic">
        Zigbee2MQTT sent data the console couldn't read
        ({{ rejectionSubject(rejection.topic) }}, {{ clock(rejection.at) }}). The list below is the last
        version that arrived intact, so it may be out of date.
      </div>
    </div>

    <div v-if="!reachable" class="fd-panel fd-panel--warn" data-testid="discovery-banner">
      Zigbee2MQTT isn't answering, so this is not the live network. The lists below come from
      automations.yaml.
      <template v-if="discovery?.last_read">Last successful read: {{ formatTime(discovery.last_read) }}.</template>
      <template v-else>No bridge read has succeeded yet.</template>
    </div>

    <!-- Pairing: visually separate from everything else, and never fired on load. -->
    <div class="fd-panel fd-stack fd-panel--warn" data-testid="pairing-panel">
      <div class="fd-row fd-row-wrap">
        <h2 class="fd-subtitle">Pair a new device</h2>
        <!-- The countdown changes every second, so it must not be the text of a live region: the
             seconds are hidden from the accessibility tree and the region speaks the state only,
             which changes when the window opens or closes and at no other moment. -->
        <span
          class="fd-pill"
          :class="permitKnown ? (permitActive ? 'fd-pill--ok' : 'fd-pill--warn') : 'fd-pill--warn'"
          data-testid="pairing-state"
          role="status"
        >
          <span aria-hidden="true">{{ permit.label }}</span>
          <span class="fd-sr-only">{{ permit.state }}</span>
        </span>
        <span class="fd-spacer" />
        <button
          class="fd-btn fd-btn--sm fd-btn--primary"
          data-testid="pairing-open"
          :disabled="busy || viewOnly || !reachable || permitActive"
          :title="!connected ? 'The broker is not connected' : !reachable ? 'Zigbee2MQTT is not answering' : ''"
          @click="openPairing"
        >
          Open pairing (4 min)
        </button>
        <button
          class="fd-btn fd-btn--sm fd-btn--danger"
          data-testid="pairing-close"
          :disabled="busy || viewOnly || !reachable || !permitActive"
          @click="closePairing"
        >
          Close now
        </button>
      </div>
      <div v-if="!connected" class="fd-note" data-testid="pairing-disabled-reason">
        Not connected to the broker, so pairing is off.
      </div>
      <div v-else-if="!reachable" class="fd-note" data-testid="pairing-disabled-reason">
        Zigbee2MQTT isn't answering, so the pairing window is unknown and can't be changed.
      </div>
      <!-- W2-14: while the window is open the person is holding the device, so the note is the
           procedure, not a description of the button that started it. -->
      <div v-else-if="permitActive" class="fd-note" data-testid="pairing-guidance">
        Now hold the device's pairing button until it blinks. New devices appear under Devices
        below, usually within a minute. The window closes on its own when the countdown ends, or
        now if you press Close now.
      </div>
      <div v-else class="fd-note" data-testid="pairing-guidance">
        Opens Zigbee2MQTT's pairing window for four minutes. Nothing happens until you press this.
      </div>
    </div>

    <!-- The devices are the register under another lens: one sheet of rows, each device a row with
         its name and facts on the head line and what uses it on a labelled line beneath. -->
    <div class="fd-stack">
      <div class="fd-panel__head">
        <div>
          <h2 class="fd-panel__title">
            Devices <span class="fd-pill">{{ discovery?.devices?.length ?? 0 }}</span>
            <span v-if="!reachable" class="fd-pill fd-pill--warn" data-testid="devices-stale">last known — not current</span>
          </h2>
          <div class="fd-panel__sub">What Zigbee2MQTT reports, and what each device can do.</div>
        </div>
      </div>
      <div v-if="!discovery?.devices?.length" class="fd-note">
        {{ reachable ? 'Zigbee2MQTT reports no devices.' : 'No live devices; see the config-file names below.' }}
      </div>
      <div v-else class="fd-register">
        <div v-for="device in discovery.devices" :key="device.ieee_address" class="fd-reg-item">
          <div class="fd-reg-item__head">
            <strong class="fd-reg-item__name">{{ displayText(device.friendly_name) }}</strong>
            <span class="fd-mono fd-muted">{{ displayText(device.ieee_address) }}</span>
            <span v-if="device.model" class="fd-tag">{{ displayText(device.model) }}</span>
            <span v-if="device.supported === false" class="fd-pill fd-pill--warn" data-testid="device-unsupported">
              not supported by Zigbee2MQTT
            </span>
            <span v-if="device.disabled === true" class="fd-pill" data-testid="device-disabled">disabled</span>
          </div>
          <div v-if="capabilityList(device).length" class="fd-reg-row fd-reg-value">
            <span v-for="capability in capabilityList(device)" :key="capability" class="fd-pill">{{ capability }}</span>
          </div>
          <!-- What depends on this device, from the automations' own published entities. An empty
               answer is stated, so "nothing references it" is a fact and not a rendering gap. -->
          <div class="fd-reg-line" data-testid="device-automations">
            <span class="fd-entry-label">Used by</span>
            <div class="fd-reg-value">
              <template v-if="usersOf(device).length">
                <span
                  v-for="name in usersOf(device)"
                  :key="name"
                  class="fd-pill fd-pill--truncate"
                  data-testid="device-automation"
                  :title="displayText(name)"
                >
                  {{ displayText(name) }}
                </span>
              </template>
              <span v-else class="fd-muted" data-testid="device-unused">not used by any automation</span>
            </div>
          </div>
        </div>
      </div>
      <div v-if="!reachable && discovery?.config_devices?.length" class="fd-stack">
        <div class="fd-label">From the config file (not live)</div>
        <div class="fd-register">
          <div v-for="entry in discovery.config_devices" :key="entry.friendly_name" class="fd-reg-item">
            <div class="fd-reg-item__head">
              <strong class="fd-reg-item__name fd-mono">{{ displayText(entry.friendly_name) }}</strong>
            </div>
            <div class="fd-reg-line" data-testid="device-automations">
              <span class="fd-entry-label">Used by</span>
              <div class="fd-reg-value">
                <template v-if="usersOf(entry).length">
                  <span
                    v-for="name in usersOf(entry)"
                    :key="name"
                    class="fd-pill fd-pill--truncate"
                    data-testid="device-automation"
                    :title="displayText(name)"
                  >
                    {{ displayText(name) }}
                  </span>
                </template>
                <span v-else class="fd-muted" data-testid="device-unused">not used by any automation</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="fd-stack">
      <div class="fd-panel__head">
        <div>
          <h2 class="fd-panel__title">Groups <span class="fd-pill">{{ discovery?.groups?.length ?? 0 }}</span></h2>
          <div class="fd-panel__sub">The groups the network holds.</div>
        </div>
      </div>
      <div v-if="!discovery?.groups?.length" class="fd-note">
        {{ reachable ? 'No groups reported.' : 'No groups read from Zigbee2MQTT yet.' }}
      </div>
      <div v-else class="fd-register">
        <div v-for="group in discovery.groups" :key="group.id" class="fd-reg-item">
          <div class="fd-reg-item__head">
            <strong class="fd-reg-item__name">{{ displayText(group.friendly_name) }}</strong>
            <span class="fd-mono fd-muted">id {{ displayText(group.id) }}</span>
            <span class="fd-pill">{{ memberCount(group.members.length) }}</span>
          </div>
        </div>
      </div>
    </div>

    <div class="fd-stack">
      <!-- M3: these are zigbee2mqtt's own device and group scenes, not the scenes.yaml entries the
           Scenes page lists and the engine validates. Same word, different list; the title says so. -->
      <div class="fd-panel__head">
        <div>
          <h2 class="fd-panel__title" data-testid="discovery-scenes-title">
            Scenes in Zigbee2MQTT (not usable in automations)
            <span class="fd-pill">{{ scenes.length }}</span>
          </h2>
          <div class="fd-panel__sub">Zigbee2MQTT's own scenes; automations cannot run these.</div>
        </div>
      </div>
      <div v-if="!scenes.length" class="fd-note">
        {{ reachable ? 'No scenes reported by Zigbee2MQTT.' : 'No scenes read from Zigbee2MQTT yet.' }}
      </div>
      <div v-else class="fd-register">
        <div v-for="(scene, index) in scenes" :key="`${scene.name}-${index}`" class="fd-reg-item">
          <div class="fd-reg-item__head">
            <strong class="fd-reg-item__name">{{ displayText(scene.name) }}</strong>
            <span class="fd-pill">{{ displayText(scene.source) }}</span>
            <span v-if="scene.owner" class="fd-muted">{{ displayText(scene.owner) }}</span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
