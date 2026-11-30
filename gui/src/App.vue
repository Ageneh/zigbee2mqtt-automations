<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { activeChangeSentences, activeStates, announce, announcement, sceneRunKey, sceneRunSentence } from './announce.js';
import { api, onGrantExpired, subscribe } from './api.js';
import { viewOnlyNotice } from './authorization.js';
import { keepFocusAcrossBusy } from './dialogFocus.js';
import { displayText, engineZone, formatTime, isStaleListState } from './format.js';
import AutomationDetail, { CREATE_INACTIVE_DEFINITION } from './components/AutomationDetail.vue';
import AutomationList from './components/AutomationList.vue';
import DiscoveryPanel from './components/DiscoveryPanel.vue';
import EventFeed from './components/EventFeed.vue';
import MigrationPanel from './components/MigrationPanel.vue';
import ReloadResult from './components/ReloadResult.vue';
import SceneList from './components/SceneList.vue';
import SchedulePanel from './components/SchedulePanel.vue';
import {
  listState as computeListState,
  listStateText,
  mergeHistory,
  reloadSummary,
  startShell,
  viewChangeClears,
} from './shellState.js';
import { migrationView } from './migrationView.js';
import { scheduleView } from './scheduleView.js';
import { applyTheme, nextTheme, readStoredTheme, storeTheme } from './theme.js';
import { BASE_TITLE, viewTitle } from './titles.js';

// Bound rather than written into the template: a literal `src="./..."` is treated by the Vue
// compiler as an asset import, while a runtime string stays a plain relative URL, which is what
// keeps the logo reachable when the console is mounted under a path prefix.
//
// Each theme has its own lockup. The dark asset draws a light wordmark for the near-black ground;
// the light asset draws a dark one. Serving either to the other theme paints an invisible wordmark,
// which is why the choice follows the theme rather than the system preference.
const logoDarkSrc = './branding/logo-z2auto-dark@2x.png';
const logoLightSrc = './branding/logo-z2auto@2x.png';

// How often the shell refreshes the clock the screens read relative times from. A page left open
// overnight would otherwise keep saying "12 min ago" about a run from yesterday.
const CLOCK_TICK_MS = 30_000;

// What the console says about itself. The only product name a cold landing used to carry was the
// wordmark's alt text, so a first-time reader met a dense table and had to infer the rest.
const SHELL_INTRO =
  'Automations and scenes for Zigbee2MQTT. An automation fires on a trigger; a scene sets a group of devices at once.';

// "Reload" reads as "refresh the page" to most people and as a re-read of the YAML files to the ones
// who know the engine, so the sentence states both halves, including what a bad definition costs.
// It is the button's tooltip and the line beside it, so it is written once.
const RELOAD_HINT = 'Reloads automations.yaml and scenes.yaml. Definitions that no longer validate are dropped.';

const view = ref('automations');
const selected = ref(undefined);
// The rule the register opens on arrival — the one just created — so the new automation is on
// screen after a save rather than a collapsed list the person has to find it in. The list clears
// this once it has opened the row.
const expandName = ref(undefined);
// A new automation has no name yet, so an empty selection is a create, not an empty page.
const creating = ref(false);
// The definition and name a duplicate opens its create page with. Any other way into or out of
// create mode clears it, so the list's own "new automation" still starts blank.
const createSeed = ref(undefined);
const state = ref(undefined);
const discovery = ref(undefined);
// What this browser may change, asked when the console loads and after every reconnect. A control
// that would be refused says so where it sits instead of opening a dialog that can only end in the
// refusal. Left `undefined` when the answer never arrives, which keeps the controls as they were.
const capabilities = ref(undefined);
// The run-only statement, computed from the same answer, so the reason is on screen before any
// control is pressed. `undefined` for an administrator and for the bare address, which keeps its
// press-time refusal.
const viewOnly = computed(() => viewOnlyNotice(capabilities.value) !== undefined);
const viewOnlyText = computed(() => viewOnlyNotice(capabilities.value));
// The sentence a link that expired while the page was open shows, before anything is pressed.
const expiredText = computed(() => (capabilities.value?.code === 'grant_expired' ? capabilities.value.refusal : undefined));
// The up-front statement takes the intro's own slot rather than a panel above the list: it is the
// first thing in the content column either way, and a phone's first row must stay in the top half.
const noticeText = computed(() => viewOnlyText.value ?? expiredText.value);
const noticeTestId = computed(() => (viewOnly.value ? 'run-only-banner' : expiredText.value ? 'grant-expired-banner' : undefined));
// The run-only link an administrator just created. The token lives in this value and nowhere else:
// it is shown once for handing over, never written to a report or a log.
const shareLink = ref(undefined);
const shareBusy = ref(false);
const shareError = ref(undefined);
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
// The code that came with the failure, so the shell can tell the one banner a reconnect ends (the
// not-connected refusal) from a banner it cannot fix.
const errorCode = ref(undefined);
const liveError = ref(undefined);
const busy = ref(false);
// Dark is the default, and it is what a server render shows. The stored choice is applied on mount,
// where there is a document to carry the attribute.
const theme = ref('dark');
const reloadNote = ref(undefined);
const reloadErrors = ref([]);
const reloadToken = ref(0);
const now = ref(Date.now());
let clockTimer;

const automations = computed(() => state.value?.automations ?? []);
// The names a duplicate checks a suggested copy name against, so it offers one nothing holds.
const automationNames = computed(() => automations.value.map((automation) => automation.name));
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

// The status bar's cells. Each is the same fact a screen reads, stated once for the whole shell, and
// each says it has no answer yet rather than showing a zero that would read as "there are none".
const brokerState = computed(() => (connected.value === true ? 'connected' : connected.value === undefined ? 'connecting' : 'offline'));
const brokerTone = computed(() => (connected.value === true ? 'ok' : connected.value === undefined ? 'warn' : 'crit'));
const baseTopicText = computed(() => discovery.value?.base_topic ?? 'not published');
const deviceCountText = computed(() => (discovery.value === undefined ? '—' : String(devices.value.length)));
const automationCountText = computed(() => (loaded.value ? String(automations.value.length) : '—'));
// What the Schedule lens counts: the rules that screen puts on its timeline, read from the same
// function that builds it. A rule that waits for an event, or one the extension is not arming, has
// no next fire there, so counting automations here would promise rows the screen does not have.
const scheduledCountText = computed(() =>
  loaded.value ? String(scheduleView(automations.value, { now: now.value }).fires.length) : '—',
);
const sceneCountText = computed(() => (loaded.value ? String(scenes.value.length) : '—'));
// What the Migration lens counts: every automation and scene the extension refused at load, read
// from the same function that builds the screen, so the badge and the list cannot disagree.
const migrationCountText = computed(() =>
  loaded.value ? String(migrationView(automations.value, sceneSummaries.value).total) : '—',
);
const stateText = computed(() => {
  if (!loaded.value) return 'not published';
  return discovery.value?.state_stale === true ? 'last known' : 'live';
});
const stateTone = computed(() => {
  if (!loaded.value) return 'warn';
  return discovery.value?.state_stale === true ? 'warn' : 'ok';
});
const themeLabel = computed(() => (theme.value === 'light' ? 'Switch to the dark theme' : 'Switch to the light theme'));
const logoSrc = computed(() => (theme.value === 'light' ? logoLightSrc : logoDarkSrc));

/**
 * The browser's local storage, or undefined where reading the property itself throws — a browser
 * with storage blocked refuses at the getter, not at `getItem`. The console then runs on the
 * default theme and simply cannot remember the choice.
 *
 * @returns {Storage|undefined} local storage, when it can be reached
 */
function storageOrUndefined() {
  if (typeof window === 'undefined') return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

function toggleTheme() {
  theme.value = nextTheme(theme.value);
  if (typeof document !== 'undefined') applyTheme(document.documentElement, theme.value);
  storeTheme(storageOrUndefined(), theme.value);
  // `aria-pressed` flips, but a flip is not a sentence: say which theme is now on.
  announce(theme.value === 'light' ? 'Light theme.' : 'Dark theme.');
}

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
    errorCode.value = undefined;
  } catch (failure) {
    error.value = failure.message;
    errorCode.value = failure.code;
  } finally {
    busy.value = false;
  }
}

/**
 * Create a run-only link and show it with the expiry the server chose, so the person handing it over
 * knows how long it will work.
 *
 * @returns {Promise<void>} settles when the grant is on screen or the failure is
 */
async function shareRunOnly() {
  shareBusy.value = true;
  shareError.value = undefined;
  try {
    const grant = await api.createGrant();
    shareLink.value = {
      id: grant.id,
      url: new URL(`?grant=${encodeURIComponent(grant.token)}`, document.baseURI).href,
      expiresAt: grant.expires_at,
    };
  } catch (failure) {
    shareError.value = failure.message;
  } finally {
    shareBusy.value = false;
  }
}

/**
 * Take back the run-only link this console just created, so a forwarded copy stops working before
 * its expiry.
 *
 * @returns {Promise<void>} settles when the grant is gone or the failure is shown
 */
async function revokeShared() {
  if (!shareLink.value) return;
  shareBusy.value = true;
  shareError.value = undefined;
  try {
    await api.revokeGrant(shareLink.value.id);
    shareLink.value = undefined;
    announce('Run-only link revoked.');
  } catch (failure) {
    shareError.value = failure.message;
  } finally {
    shareBusy.value = false;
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
  if (clears.clearRequestError) {
    error.value = undefined;
    errorCode.value = undefined;
  }
  if (clears.clearLiveError) liveError.value = undefined;
}

function openCreate(request) {
  selected.value = '';
  creating.value = true;
  // A create asked for inactive opens the blank definition seeded with `active: false`; every
  // other way in starts blank.
  createSeed.value = request?.inactive === true ? { name: '', definition: CREATE_INACTIVE_DEFINITION } : undefined;
  expandName.value = undefined;
}

/**
 * Open a create page from an existing automation's definition.
 *
 * The page handed the read copy here never writes to its source: it is the editor's ordinary create
 * mode, so a save is the same create request a blank new automation makes.
 *
 * @param {{definition: Record<string, unknown>, name: string}} seed the definition and suggested name
 */
function duplicate(seed) {
  selected.value = '';
  creating.value = true;
  createSeed.value = seed;
  expandName.value = undefined;
  // The create page replaces the rule the person was reading, seeded with a copy; say so, because
  // the new heading alone is not a live change.
  announce(`Copy opened for editing${seed?.name ? ` as “${displayText(seed.name)}”` : ''}.`);
}

function created(name) {
  // The new automation is opened in the register rather than a page of its own, so the save lands
  // on the row that now holds it.
  selected.value = undefined;
  creating.value = false;
  createSeed.value = undefined;
  expandName.value = name;
}

function back() {
  selected.value = undefined;
  creating.value = false;
  createSeed.value = undefined;
}

function refreshClock() {
  now.value = Date.now();
}

function refreshClockWhenVisible() {
  if (typeof document !== 'undefined' && document.visibilityState === 'visible') refreshClock();
}

watch(view, clearTransientOnViewChange);

// A screen switch replaces the whole page under the person's finger; the new heading is not a live
// change, so the shell says which screen arrived.
const SCREEN_LABELS = { automations: 'Rules', scenes: 'Scenes', schedule: 'Schedule', events: 'Events', migration: 'Migration', discovery: 'Discovery' };
watch(view, (next) => {
  if (SCREEN_LABELS[next]) announce(`${SCREEN_LABELS[next]} screen.`);
});

// The browser tab names the view, so several open consoles — and a screen reader's tab list — can
// be told apart. The title follows the view and the create page, and the base title comes back when
// the console unmounts so it does not outlive the screen that set it.
function applyTitle() {
  if (typeof document === 'undefined') return;
  document.title = viewTitle(view.value, creating.value);
  // `titles.js` names every screen the lens bar had; the Migration screen is newer than that map,
  // so its title is set here rather than left as the bare product name.
  if (view.value === 'migration') document.title = `Migration · ${BASE_TITLE}`;
}
watch([view, creating], applyTitle);

// Reload disables its own button while the request runs, which drops the keyboard to `<body>`; the
// watcher in `dialogFocus.js` puts it back when the button is enabled again.
keepFocusAcrossBusy(busy);

// What the extension published last time, so a change nobody made on this screen — a schedule
// firing, another browser toggling, the extension republishing after a reload — can be told from
// the first state the console reads. Bookkeeping, not rendering, so both are plain Maps.
const seenActive = new Map();
let seenRuns = new Map();
// The state this console itself is writing, by automation name, so the publish that carries its own
// toggle is not announced twice: the row already answered where the person pressed.
const localActiveWrites = new Map();

/**
 * Record a toggle this console just sent, so the shell's watcher can skip its own change.
 *
 * @param {{name?: string, active?: boolean}} write the automation and the state it was set to
 * @returns {void}
 */
function noteLocalToggle(write) {
  if (typeof write?.name === 'string') localActiveWrites.set(write.name, write.active === true);
}

// One publish carries both kinds of change, so both are read from one watch and said in one
// sentence: two `announce` calls in one task would leave only the second spoken.
watch(state, (next) => {
  const list = next?.automations ?? [];
  const summaries = (next?.scenes ?? []).map((scene) => (typeof scene === 'string' ? { name: scene } : scene));
  const sentences = activeChangeSentences(seenActive, list, localActiveWrites);
  // One publish answers a write once; a write that failed never appears in a publish, so the entry
  // is dropped here rather than left to suppress a later change nobody here made.
  localActiveWrites.clear();

  const runs = new Map();
  for (const summary of summaries) {
    const key = sceneRunKey(summary);
    const before = seenRuns.get(summary?.name);
    // A scene seen for the first time carries the run the house already had; only a key that moved
    // is a run that just finished.
    if (before !== undefined && key !== '' && key !== before) sentences.push(sceneRunSentence(summary, now.value));
    runs.set(summary?.name, key);
  }
  seenRuns = runs;

  seenActive.clear();
  for (const [name, active] of activeStates(list)) seenActive.set(name, active);

  const spoken = sentences.filter(Boolean);
  if (spoken.length > 0) announce(spoken.join(' '));
});

onMounted(() => {
  theme.value = readStoredTheme(storageOrUndefined());
  applyTheme(document.documentElement, theme.value);
  applyTitle();
  clockTimer = setInterval(refreshClock, CLOCK_TICK_MS);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', refreshClockWhenVisible);
  // `startShell` opens the live stream before it awaits the initial bodies, so a slow link resolves
  // to the loading sentence instead of "broker offline" and then "has not published".
  // A run refused because the grant died re-asks what this page may do, so the banner and the
  // controls correct themselves at the first refused press rather than at the next reconnect.
  onGrantExpired(() => void shell?.loadCapabilities());
  shell = startShell({
    state,
    discovery,
    events,
    connected,
    hasConnected,
    error,
    errorCode,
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
  onGrantExpired(undefined);
  clearInterval(clockTimer);
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', refreshClockWhenVisible);
  // The view title belongs to this screen; a tab that outlives the unmount must not keep it.
  if (typeof document !== 'undefined') document.title = BASE_TITLE;
});
</script>

<template>
  <div class="fd-shell">
    <!-- First in the document and invisible until focused: a keyboard user reaches the content
         without tabbing through the lens bar on every screen. It is the one link that skips the
         navigation, so it sits ahead of the top bar rather than after it. -->
    <a class="fd-skip" href="#main-content" data-testid="skip-link">Skip to content</a>
    <!-- The shell's own live region: a state change that arrives from the extension is spoken here,
         because the row that changed is not where the keyboard necessarily is. Polite, so it waits
         for whatever the person is reading instead of interrupting it. -->
    <span class="fd-sr-only" role="status" data-testid="shell-announcement">{{ announcement }}</span>
    <header class="fd-topbar">
      <div class="fd-brand">
        <img class="fd-brand-logo" :src="logoSrc" alt="z2auto" />
        <span>console</span>
      </div>
      <div class="fd-topbar-spacer" />
      <span class="fd-state" :class="`fd-state--${brokerTone}`" data-testid="connection" role="status">
        {{ brokerState === 'connected' ? 'broker connected' : brokerState === 'connecting' ? 'broker connecting' : 'broker offline' }}
      </span>
      <button
        class="fd-iconbtn"
        type="button"
        :aria-label="themeLabel"
        :aria-pressed="theme === 'light'"
        :title="themeLabel"
        data-testid="theme-toggle"
        @click="toggleTheme"
      >
        <!-- The icon shows the theme the press switches to: a sun while dark is active. -->
        <svg v-if="theme === 'light'" class="fd-nav__icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M13.5 9.5A6 6 0 0 1 6.5 2.5a6 6 0 1 0 7 7Z" />
        </svg>
        <svg v-else class="fd-nav__icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="8" cy="8" r="3.2" />
          <path d="M8 1.5v1.8M8 12.7v1.8M1.5 8h1.8M12.7 8h1.8M3.4 3.4l1.3 1.3M11.3 11.3l1.3 1.3M12.6 3.4l-1.3 1.3M4.7 11.3l-1.3 1.3" />
        </svg>
      </button>
      <!-- A run-only or expired console cannot reload, so the dead button gives its slot to the
           statement: at phone width the intro line is hidden by the layout, and this is the one
           persistent place that can say what the console is before a control is pressed. -->
      <span
        v-if="noticeText"
        class="fd-state fd-state--warn fd-notice-pill"
        :title="noticeText"
        :aria-label="noticeText"
        :data-testid="viewOnly ? 'run-only-pill' : 'grant-expired-pill'"
        role="status"
      >
        {{ viewOnly ? 'view only' : 'link expired' }}
      </span>
      <button v-else class="fd-btn fd-btn--sm" :disabled="busy" :title="RELOAD_HINT" @click="reload">Reload from disk</button>
      <!-- A link handed to someone else is created here, by the one caller who may change anything,
           and its expiry is stated where the link appears. -->
      <button
        v-if="capabilities?.canMutate === true"
        class="fd-btn fd-btn--sm fd-share"
        :disabled="shareBusy"
        data-testid="share-run-only"
        title="Creates a link that can run automations and scenes, and nothing else, for one day."
        @click="shareRunOnly"
      >
        Share run-only link
      </button>
      <!-- The same sentence as the tooltip, in the bar: a tooltip is unreachable on touch and
           invisible to someone who never hovers, and this is the one top-bar action that can lose
           definitions. -->
      <span class="fd-note fd-topbar-help">{{ RELOAD_HINT }}</span>
    </header>

    <!-- The lens bar: the register's one navigation. A lens changes what the same page is ordered
         by, and never leaves the page — Rules, Scenes, Schedule and Events are four readings of one
         register. Discovery is the device-shaped surface beside it. -->
    <nav class="fd-side" aria-label="Screens">
      <div class="fd-lens">
        <button class="fd-nav" :aria-current="view === 'automations'" @click="(view = 'automations'), back()">
          Rules <span class="fd-count">{{ automationCountText }}</span>
        </button>
        <button class="fd-nav" :aria-current="view === 'scenes'" @click="(view = 'scenes'), back()">
          Scenes <span class="fd-count">{{ sceneCountText }}</span>
        </button>
        <button class="fd-nav" :aria-current="view === 'schedule'" @click="(view = 'schedule'), back()">
          Schedule <span class="fd-count">{{ scheduledCountText }}</span>
        </button>
        <button class="fd-nav" :aria-current="view === 'events'" @click="(view = 'events'), back()">
          Events <span class="fd-count">{{ events.length }}</span>
        </button>
        <!-- The one screen that answers "how much is broken": every rule and scene the extension
             refused, grouped by the name that refused it. It sits beside the register readings
             rather than inside them, because it is the screen a person comes to when something
             they wrote does not run. -->
        <button class="fd-nav" :aria-current="view === 'migration'" @click="(view = 'migration'), back()">
          Migration <span class="fd-count">{{ migrationCountText }}</span>
        </button>
        <button class="fd-nav" :aria-current="view === 'discovery'" @click="(view = 'discovery'), back()">
          Discovery <span class="fd-count">{{ deviceCountText }}</span>
        </button>
      </div>
    </nav>

    <main class="fd-main">
      <p class="fd-intro" :class="{ 'fd-intro--notice': noticeText !== undefined }" :data-testid="noticeTestId" :role="noticeTestId ? 'status' : undefined">
        {{ noticeText ?? SHELL_INTRO }}
      </p>
      <div v-if="shareError" class="fd-error" role="alert">{{ shareError }}</div>
      <div v-if="shareLink" class="fd-panel" data-testid="run-only-link">
        <div class="fd-note">Anyone with this link can run automations and scenes until {{ formatTime(shareLink.expiresAt) }}. It cannot change anything else.</div>
        <div class="fd-row">
          <input class="fd-input fd-input--mono" readonly :value="shareLink.url" data-testid="run-only-link-url" aria-label="Run-only link" />
          <button class="fd-btn fd-btn--sm fd-btn--danger" :disabled="shareBusy" data-testid="revoke-run-only" @click="revokeShared">Revoke</button>
        </div>
      </div>
      <!-- Where the skip link lands. It sits inside `<main>` rather than on it because the shell's
           `<main>` markup is asserted verbatim elsewhere; `tabindex="-1"` takes the focus without
           putting the target in the tab order a second time. -->
      <div id="main-content" class="fd-skip-target" tabindex="-1"></div>
      <div v-if="error" class="fd-error fd-error--spaced" role="alert">{{ error }}</div>
      <div v-if="liveError" class="fd-error fd-error--spaced" role="alert">{{ liveError }}</div>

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
        <!-- A create opens the editor as a page of its own: it has no rule to expand into yet.
             Everything else is the register, and a rule opens where it sits. -->
        <AutomationDetail
          v-if="creating"
          :key="createSeed ? `new-${createSeed.name}` : 'new'"
          :name="''"
          :names="automationNames"
          :seed-definition="createSeed?.definition"
          :seed-name="createSeed?.name ?? ''"
          :discovery="discovery"
          :scene-names="scenes"
          :engine-zone="engineZoneName"
          :loaded-at="state?.loaded_at"
          :stale="isStaleListState(listState)"
          :has-connected="hasConnected"
          :can-mutate="capabilities?.canMutate"
          :can-run="capabilities?.canRun"
          :view-only="viewOnly"
          :refusal="capabilities?.refusal"
          :reload-token="reloadToken"
          @back="back"
          @changed="loadState"
          @created="created"
          @duplicate="duplicate"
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
          :can-mutate="capabilities?.canMutate"
          :can-run="capabilities?.canRun"
          :view-only="viewOnly"
          :refusal="capabilities?.refusal"
          :names="automationNames"
          :discovery="discovery"
          :scene-names="scenes"
          :engine-zone="engineZoneName"
          :loaded-at="state?.loaded_at"
          :stale="isStaleListState(listState)"
          :reload-token="reloadToken"
          :expand="expandName"
          @create="openCreate"
          @changed="loadState"
          @created="created"
          @duplicate="duplicate"
          @toggle-requested="noteLocalToggle"
          @expanded="expandName = undefined"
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
        :can-run="capabilities?.canRun"
        :view-only="viewOnly"
        :refusal="capabilities?.refusal"
        @changed="loadState"
      />
      <!-- The schedule is a reading of the same register, so it takes the same state the list
           does and nothing else: no definitions are read, and no time is derived here. -->
      <SchedulePanel
        v-else-if="view === 'schedule'"
        :automations="automations"
        :devices="devices"
        :now="now"
        :loaded="loaded"
        :stale="isStaleListState(listState)"
        :has-connected="hasConnected"
      />
      <!-- The refused register: one list, grouped by the name that refused each rule, so a person
           can tell whether ten rules need fixing or a hundred, and fix a name instead of a rule. -->
      <MigrationPanel
        v-else-if="view === 'migration'"
        :automations="automations"
        :scenes="sceneSummaries"
        :loaded="loaded"
      />
      <DiscoveryPanel
        v-else-if="view === 'discovery'"
        :discovery="discovery"
        :automations="automations"
        :view-only="viewOnly"
        @changed="loadDiscovery"
      />
      <EventFeed v-else :events="events" :automations="automations" :devices="devices" :now="now" />
    </main>

    <!-- The status surface: what this console is attached to, in mono cells, always on screen. The
         top bar carries the state a person acts on; this strip carries the facts behind it. -->
    <footer class="fd-statusbar" aria-label="Connection status">
      <span class="fd-statusbar__cell">
        <span class="fd-statusbar__dot" :class="`fd-statusbar__dot--${brokerTone}`" aria-hidden="true" />
        <span class="fd-statusbar__label">broker</span>
        <span class="fd-statusbar__value">{{ brokerState }}</span>
      </span>
      <span class="fd-statusbar__cell fd-statusbar__cell--wide">
        <span class="fd-statusbar__label">base topic</span>
        <span class="fd-statusbar__value">{{ baseTopicText }}</span>
      </span>
      <span class="fd-statusbar__cell">
        <span class="fd-statusbar__label">devices</span>
        <span class="fd-statusbar__value">{{ deviceCountText }}</span>
      </span>
      <span class="fd-statusbar__cell">
        <span class="fd-statusbar__label">automations</span>
        <span class="fd-statusbar__value">{{ automationCountText }}</span>
      </span>
      <span class="fd-statusbar__cell">
        <span class="fd-statusbar__label">scenes</span>
        <span class="fd-statusbar__value">{{ sceneCountText }}</span>
      </span>
      <span class="fd-statusbar__cell fd-statusbar__cell--wide">
        <span class="fd-statusbar__dot" :class="`fd-statusbar__dot--${stateTone}`" aria-hidden="true" />
        <span class="fd-statusbar__label">state</span>
        <span class="fd-statusbar__value">{{ stateText }}</span>
      </span>
    </footer>
  </div>
</template>

<style>
/* The skip link and its landing point. They live with the shell markup they belong to; the rest of
   the console's styles are in styles.css. */
.fd-skip {
  position: fixed;
  top: var(--fd-2);
  left: var(--fd-2);
  z-index: 40;
  padding: var(--fd-2) var(--fd-4);
  border: var(--fd-bw) solid var(--fd-control-line);
  border-radius: var(--fd-r-control);
  background: var(--fd-surface-3);
  color: var(--fd-text);
  /* Out of the viewport until a keyboard reaches it, and fixed rather than in-flow so the shell's
     four-row grid keeps its rows. */
  transform: translateY(-200%);
}

.fd-skip:focus {
  transform: none;
  box-shadow: var(--fd-focus-ring);
}

/* The landing point is a position, not a control: a focus ring around an empty box would read as a
   mystery rather than as the place the skip moved to. */
.fd-skip-target:focus {
  outline: none;
}
</style>
