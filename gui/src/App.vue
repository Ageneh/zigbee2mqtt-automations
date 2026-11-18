<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { api, subscribe } from './api.js';
import { engineZone, isStaleListState } from './format.js';
import AutomationDetail from './components/AutomationDetail.vue';
import AutomationList from './components/AutomationList.vue';
import DiscoveryPanel from './components/DiscoveryPanel.vue';
import EventFeed from './components/EventFeed.vue';
import ReloadResult from './components/ReloadResult.vue';
import SceneList from './components/SceneList.vue';
import {
  listState as computeListState,
  listStateText,
  mergeHistory,
  reloadSummary,
  startShell,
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
// What this browser may change, asked when the console loads and after every reconnect. A control
// that would be refused says so where it sits instead of opening a dialog that can only end in the
// refusal. Left `undefined` when the answer never arrives, which keeps the controls as they were.
const capabilities = ref(undefined);
const events = ref([]);
// `undefined` until the broker has been heard from or something has failed: that first stretch is
// loading, not offline, and the first paint already says so.
const connected = ref(undefined);
// Whether a connection frame has ever arrived. A console that never heard one did not lose a
// connection, and must not say it did.
const hasConnected = ref(false);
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
let clockTimer;

const automations = computed(() => state.value?.automations ?? []);
// The extension publishes each scene with the run it last made and the record that run left. The
// name is all the pickers and the card list need; the summary is what the Run answer reads. An
// older extension publishes bare names, which carry no record but still name their scene.
const sceneSummaries = computed(() =>
  (state.value?.scenes ?? []).map((scene) => (typeof scene === 'string' ? { name: scene } : scene)),
);
const scenes = computed(() => sceneSummaries.value.map((scene) => scene.name));
const engineZoneName = computed(() => engineZone(state.value));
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
    heard: connected.value !== undefined,
    hasConnected: hasConnected.value,
  }),
);

// The mount sequence lives in shellState.js so its ordering can be tested without a browser. A
// request that arrives before the shell has started (a child asking for a refresh) is a no-op.
let shell;

function loadState() {
  return shell?.loadState();
}

function loadDiscovery() {
  return shell?.loadDiscovery();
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

onMounted(() => {
  clockTimer = setInterval(refreshClock, CLOCK_TICK_MS);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', refreshClockWhenVisible);
  // `startShell` opens the live stream before it awaits the initial bodies, so a slow link resolves
  // to the loading sentence instead of "broker offline" and then "has not published".
  shell = startShell({
    state,
    discovery,
    events,
    connected,
    hasConnected,
    error,
    liveError,
    capabilities,
    api,
    subscribe,
    mergeEvents: mergeHistory,
  });
});

onBeforeUnmount(() => {
  // The shell owns the stream and any pending reconnect, so one call ends both.
  shell?.dispose();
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
        :class="connected === true ? 'fd-pill--ok' : 'fd-pill--warn'"
        data-testid="connection"
        role="status"
      >
        {{ connected === true ? 'broker connected' : connected === undefined ? 'broker connecting' : 'broker offline' }}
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
          :engine-zone="engineZoneName"
          :stale="isStaleListState(listState)"
          :has-connected="hasConnected"
          :can-mutate="capabilities?.canMutate"
          :refusal="capabilities?.refusal"
          :reload-token="reloadToken"
          @back="back"
          @changed="loadState"
          @created="created"
        />
        <AutomationList
          v-else
          :automations="automations"
          :loaded="loaded"
          :connected="connected === true"
          :list-state="listState"
          :has-connected="hasConnected"
          :devices="devices"
          :now="now"
          @open="open"
          @create="openCreate"
        />
      </template>

      <SceneList
        v-else-if="view === 'scenes'"
        :scenes="scenes"
        :scene-summaries="sceneSummaries"
        :discovery="discovery"
        :list-state="listState"
        :has-connected="hasConnected"
        :can-mutate="capabilities?.canMutate"
        :refusal="capabilities?.refusal"
        @changed="loadState"
      />
      <DiscoveryPanel v-else-if="view === 'discovery'" :discovery="discovery" @changed="loadDiscovery" />
      <EventFeed v-else :events="events" :automations="automations" :devices="devices" :now="now" />
    </main>
  </div>
</template>
