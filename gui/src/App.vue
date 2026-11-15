<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { api, subscribe } from './api.js';
import AutomationDetail from './components/AutomationDetail.vue';
import AutomationList from './components/AutomationList.vue';
import DiscoveryPanel from './components/DiscoveryPanel.vue';
import EventFeed from './components/EventFeed.vue';
import SceneList from './components/SceneList.vue';

// Bound rather than written into the template: a literal `src="./..."` is treated by the Vue
// compiler as an asset import, while a runtime string stays a plain relative URL, which is what
// keeps the logo reachable when the console is mounted under a path prefix.
const logoSrc = './branding/logo-z2auto@2x.png';
const logoDarkSrc = './branding/logo-z2auto-dark@2x.png';

const view = ref('automations');
const selected = ref(undefined);
const state = ref(undefined);
const discovery = ref(undefined);
const events = ref([]);
const connected = ref(false);
const error = ref(undefined);
const busy = ref(false);
let source;

const automations = computed(() => state.value?.automations ?? []);
const scenes = computed(() => state.value?.scenes ?? []);

function onEvent(event) {
  events.value = [event, ...events.value].slice(0, 200);
}

async function loadState() {
  try {
    state.value = await api.state();
    error.value = undefined;
  } catch (failure) {
    // 503 means the extension has not published yet: not an error worth a red banner.
    if (failure.status !== 503) error.value = failure.message;
  }
}

async function loadDiscovery() {
  try {
    discovery.value = await api.discovery();
  } catch (failure) {
    // The discovery endpoint degrades to a config-file model, so a failure here is only a note.
    error.value = failure.message;
  }
}

async function reload() {
  busy.value = true;
  try {
    await api.reload();
    await loadState();
  } catch (failure) {
    error.value = failure.message;
  } finally {
    busy.value = false;
  }
}

function open(name) {
  selected.value = name;
}

function back() {
  selected.value = undefined;
}

onMounted(async () => {
  await Promise.all([loadState(), loadDiscovery()]);
  source = subscribe({
    onState: (next) => {
      state.value = next;
    },
    onDiscovery: (next) => {
      discovery.value = next;
    },
    onEvent,
    onConnection: (status) => {
      connected.value = status.connected;
    },
    onError: () => {
      // EventSource retries on its own; only surface a first failure.
      if (!connected.value) error.value = 'the event stream is not reachable';
    },
  });
});

onBeforeUnmount(() => source?.close());
</script>

<template>
  <div class="fd-shell">
    <header class="fd-topbar">
      <div class="fd-brand">
        <picture>
          <source media="(prefers-color-scheme: dark)" :srcset="logoDarkSrc" />
          <img class="fd-brand-logo" :src="logoSrc" alt="z2auto" />
        </picture>
        <span>console</span>
      </div>
      <div class="fd-topbar-spacer" />
      <span class="fd-pill" :class="connected ? 'fd-pill--ok' : 'fd-pill--warn'" data-testid="connection">
        {{ connected ? 'broker connected' : 'broker offline' }}
      </span>
      <button class="fd-btn fd-btn--sm" :disabled="busy" @click="reload">Reload from disk</button>
    </header>

    <nav class="fd-side">
      <button class="fd-nav" :aria-current="view === 'automations'" @click="(view = 'automations'), (selected = undefined)">
        Automations
      </button>
      <button class="fd-nav" :aria-current="view === 'scenes'" @click="(view = 'scenes'), (selected = undefined)">Scenes</button>
      <button class="fd-nav" :aria-current="view === 'discovery'" @click="(view = 'discovery'), (selected = undefined)">Discovery</button>
      <button class="fd-nav" :aria-current="view === 'events'" @click="(view = 'events'), (selected = undefined)">Event feed</button>
    </nav>

    <main class="fd-main">
      <div v-if="error" class="fd-error" style="margin-bottom: var(--fd-4)">{{ error }}</div>

      <template v-if="view === 'automations'">
        <AutomationDetail v-if="selected" :name="selected" :discovery="discovery" @back="back" @changed="loadState" />
        <AutomationList v-else :automations="automations" @open="open" />
      </template>

      <SceneList v-else-if="view === 'scenes'" :scenes="scenes" :discovery="discovery" @changed="loadState" />
      <DiscoveryPanel v-else-if="view === 'discovery'" :discovery="discovery" @changed="loadDiscovery" />
      <EventFeed v-else :events="events" :automations="automations" />
    </main>
  </div>
</template>
