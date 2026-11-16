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
// A new automation has no name yet, so an empty selection is a create, not an empty page.
const creating = ref(false);
const state = ref(undefined);
const discovery = ref(undefined);
const events = ref([]);
const connected = ref(false);
const error = ref(undefined);
const busy = ref(false);
const reloadNote = ref(undefined);
const reloadErrors = ref([]);
const reloadToken = ref(0);
let source;

const automations = computed(() => state.value?.automations ?? []);
const scenes = computed(() => state.value?.scenes ?? []);
const loaded = computed(() => state.value !== undefined);
const summary = computed(() => automations.value.find((automation) => automation.name === selected.value));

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
    // The reply carries what was reloaded and what failed validation: both are the answer to the
    // button, so neither is thrown away.
    const result = await api.reload();
    reloadNote.value = `${result?.automations ?? 0} automation(s), ${result?.scenes ?? 0} scene(s) reloaded`;
    reloadErrors.value = result?.errors ?? [];
    reloadToken.value += 1;
    await loadState();
    error.value = undefined;
  } catch (failure) {
    error.value = failure.message;
  } finally {
    busy.value = false;
  }
}

function open(name) {
  selected.value = name;
  creating.value = false;
}

function openCreate() {
  selected.value = '';
  creating.value = true;
}

function created(name) {
  selected.value = name;
  creating.value = false;
}

function back() {
  selected.value = undefined;
  creating.value = false;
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
      <button class="fd-nav" :aria-current="view === 'automations'" @click="(view = 'automations'), back()">
        Automations
      </button>
      <button class="fd-nav" :aria-current="view === 'scenes'" @click="(view = 'scenes'), back()">Scenes</button>
      <button class="fd-nav" :aria-current="view === 'discovery'" @click="(view = 'discovery'), back()">Discovery</button>
      <button class="fd-nav" :aria-current="view === 'events'" @click="(view = 'events'), back()">Event feed</button>
    </nav>

    <main class="fd-main">
      <div v-if="error" class="fd-error" role="alert" style="margin-bottom: var(--fd-4)">{{ error }}</div>

      <div v-if="reloadNote" class="fd-panel fd-stack" style="margin-bottom: var(--fd-4)" data-testid="reload-result">
        <div class="fd-row fd-row-wrap">
          <span class="fd-note">{{ reloadNote }}</span>
          <span class="fd-spacer" />
          <button class="fd-btn fd-btn--sm" @click="(reloadNote = undefined), (reloadErrors = [])">Dismiss</button>
        </div>
        <div v-if="reloadErrors.length" class="fd-stack">
          <div class="fd-label">{{ reloadErrors.length }} automation(s) did not validate</div>
          <div v-for="issue in reloadErrors" :key="`${issue.path}:${issue.message}`" class="fd-card fd-mono">
            {{ issue.path }}: {{ issue.message }}
          </div>
        </div>
      </div>

      <template v-if="view === 'automations'">
        <AutomationDetail
          v-if="selected !== undefined"
          :key="creating ? 'new' : selected"
          :name="selected"
          :discovery="discovery"
          :scene-names="scenes"
          :summary="summary"
          :reload-token="reloadToken"
          @back="back"
          @changed="loadState"
          @created="created"
        />
        <AutomationList v-else :automations="automations" :loaded="loaded" :connected="connected" @open="open" @create="openCreate" />
      </template>

      <SceneList v-else-if="view === 'scenes'" :scenes="scenes" :discovery="discovery" @changed="loadState" />
      <DiscoveryPanel v-else-if="view === 'discovery'" :discovery="discovery" @changed="loadDiscovery" />
      <EventFeed v-else :events="events" :automations="automations" aria-live="polite" />
    </main>
  </div>
</template>
