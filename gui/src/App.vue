<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { api, subscribe } from './api.js';
import AutomationDetail from './components/AutomationDetail.vue';
import AutomationList from './components/AutomationList.vue';
import DiscoveryPanel from './components/DiscoveryPanel.vue';
import EventFeed from './components/EventFeed.vue';
import ReloadResult from './components/ReloadResult.vue';
import SceneList from './components/SceneList.vue';
import {
  FEED_LIMIT,
  listState as computeListState,
  listStateText,
  mergeHistory,
  reloadSummary,
  viewChangeClears,
} from './shellState.js';

// Bound rather than written into the template: a literal `src="./..."` is treated by the Vue
// compiler as an asset import, while a runtime string stays a plain relative URL, which is what
// keeps the logo reachable when the console is mounted under a path prefix.
//
// The console is dark-only, so the dark asset is the one and only logo. Serving the light asset to
// a light-mode machine through a `prefers-color-scheme` picture painted an invisible wordmark on
// the one theme the console does not have.
const logoDarkSrc = './branding/logo-z2auto-dark@2x.png';

// How often the shell refreshes the clock the screens read relative times from. A page left open
// overnight would otherwise keep saying "12 min ago" about a run from yesterday.
const CLOCK_TICK_MS = 30_000;

const view = ref('automations');
const selected = ref(undefined);
// A new automation has no name yet, so an empty selection is a create, not an empty page.
const creating = ref(false);
const state = ref(undefined);
const discovery = ref(undefined);
const events = ref([]);
const connected = ref(false);
// Two kinds of bad news, kept apart because they end differently. A request failure belongs to the
// view that asked for it and must not follow the person to the next one; a stopped live stream is a
// condition of the page and stays until it clears.
const error = ref(undefined);
const liveError = ref(undefined);
const busy = ref(false);
const reloadNote = ref(undefined);
const reloadErrors = ref([]);
const reloadToken = ref(0);
const now = ref(Date.now());
let source;
let clockTimer;

const automations = computed(() => state.value?.automations ?? []);
const scenes = computed(() => state.value?.scenes ?? []);
const loaded = computed(() => state.value !== undefined);
const devices = computed(() => discovery.value?.devices ?? []);
const summary = computed(() => automations.value.find((automation) => automation.name === selected.value));

// One answer, computed once, handed to every screen: each of them used to guess at it separately
// and they disagreed.
const listState = computed(() =>
  computeListState({
    connected: connected.value,
    loaded: loaded.value,
    // Left as `undefined` until discovery answers: `false` is the extension's own "I have never
    // published", and a slow link must not be mistaken for that verdict.
    stateLoaded: discovery.value?.state_loaded,
    stateStale: discovery.value?.state_stale === true,
    count: automations.value.length,
  }),
);
const listStateMessage = computed(() =>
  listStateText(listState.value, {
    baseTopic: discovery.value?.base_topic,
    reachable: discovery.value?.reachable,
    deviceCount: devices.value.length,
  }),
);

function onEvent(event) {
  events.value = mergeHistory(events.value, [event], FEED_LIMIT);
}

async function loadState() {
  try {
    state.value = await api.state();
    error.value = undefined;
  } catch (failure) {
    // 503 means the extension has not published yet: not an error worth a red banner. The list
    // state says so in words instead.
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

async function loadHistory() {
  try {
    // The extension keeps a history; the console used to start empty on every load and lose it.
    // An extension that has none is not an error, so a failure here is deliberately silent.
    // The feed keeps what the extension keeps: asking for fifty of the two hundred it holds left a
    // whole error burst unreachable. `mergeHistory` caps at the same number.
    events.value = mergeHistory(await api.history(undefined, FEED_LIMIT), events.value, FEED_LIMIT);
  } catch {
    // nothing to show, nothing to report
  }
}

async function reload() {
  busy.value = true;
  try {
    // The reply carries what was reloaded and what failed validation: both are the answer to the
    // button, so neither is thrown away.
    const result = await api.reload();
    reloadNote.value = reloadSummary(result?.automations, result?.scenes);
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

function dismissReload() {
  reloadNote.value = undefined;
  reloadErrors.value = [];
}

// A reload result and a request failure belong to the view they were asked for; the live-stream
// notice does not. The rule itself lives in shellState.js so it can be tested without a browser.
function clearTransientOnViewChange() {
  const clears = viewChangeClears({ reloadErrors: reloadErrors.value });
  if (clears.dismissReload) dismissReload();
  if (clears.clearRequestError) error.value = undefined;
  if (clears.clearLiveError) liveError.value = undefined;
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

function refreshClock() {
  now.value = Date.now();
}

function refreshClockWhenVisible() {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') refreshClock();
}

watch(view, clearTransientOnViewChange);

onMounted(async () => {
  clockTimer = setInterval(refreshClock, CLOCK_TICK_MS);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', refreshClockWhenVisible);
  await Promise.all([loadState(), loadDiscovery(), loadHistory()]);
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
      // The banners state a condition, so they go away when the condition does.
      if (status.connected) {
        error.value = undefined;
        liveError.value = undefined;
      }
    },
    onError: () => {
      // EventSource retries on its own; only surface a first failure.
      if (!connected.value) liveError.value = 'Live updates stopped. The console still works. Reload the page to reconnect.';
    },
  });
});

onBeforeUnmount(() => {
  source?.close();
  clearInterval(clockTimer);
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', refreshClockWhenVisible);
});
</script>

<template>
  <div class="fd-shell">
    <header class="fd-topbar">
      <div class="fd-brand">
        <img class="fd-brand-logo" :src="logoDarkSrc" alt="z2auto" />
        <span>console</span>
      </div>
      <div class="fd-topbar-spacer" />
      <span
        class="fd-pill"
        :class="connected ? 'fd-pill--ok' : 'fd-pill--warn'"
        data-testid="connection"
        role="status"
      >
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
      <div v-if="liveError" class="fd-error" role="alert" style="margin-bottom: var(--fd-4)">{{ liveError }}</div>

      <ReloadResult
        v-if="reloadNote"
        :note="reloadNote"
        :errors="reloadErrors"
        :token="reloadToken"
        :devices="devices"
        @dismiss="dismissReload"
      />

      <template v-if="view === 'automations'">
        <div v-if="listStateMessage" id="list-state" class="fd-empty" data-testid="list-state">{{ listStateMessage }}</div>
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
        <AutomationList
          v-else
          :automations="automations"
          :loaded="loaded"
          :connected="connected"
          :list-state="listState"
          :devices="devices"
          :now="now"
          @open="open"
          @create="openCreate"
        />
      </template>

      <SceneList
        v-else-if="view === 'scenes'"
        :scenes="scenes"
        :discovery="discovery"
        :list-state="listState"
        @changed="loadState"
      />
      <DiscoveryPanel v-else-if="view === 'discovery'" :discovery="discovery" @changed="loadDiscovery" />
      <EventFeed v-else :events="events" :automations="automations" :devices="devices" :now="now" />
    </main>
  </div>
</template>
