// The shell has one question to answer and it answers it once: what can the console honestly say
// about the extension's automations right now? Every screen used to guess on its own — the list
// spun forever on a 503, the discovery panel called the extension unreachable while a cached copy
// was on screen, and nobody said "it has not published anything yet" at all. The answer is a single
// value, computed here, passed down as `list-state`.

const DEFAULT_BASE_TOPIC = 'zigbee2mqtt';

/**
 * How long the console waits for its first connection frame before it calls the broker offline when
 * nothing has actually failed. "I have not heard back yet" is not "the broker is down": on a slow
 * link the first round trip alone can take seconds, so silence is loading until this grace passes.
 */
export const CONNECT_GRACE_MS = 10_000;

/**
 * How long the console waits before it re-opens a stream that stopped, and how long that wait may
 * grow. `EventSource` retries on its own only while a failure looks transient: an add-on update
 * that answers 502 through the ingress, or a response with the wrong content type, makes the
 * browser close the stream for good, and then the tab sits on a dead connection with no way back.
 * The console therefore re-opens the stream itself, doubling the wait from the first value to the
 * cap so a console that stays down does not take a request every second.
 */
export const RECONNECT_BASE_MS = 1_000;
export const RECONNECT_MAX_MS = 15_000;

/**
 * What the banner says while the console is between streams. The old wording told the reader to
 * reload the page, which stopped being true the moment the console took the reconnect over.
 */
export const RECONNECTING_TEXT = 'Live updates stopped. The console is reconnecting.';

/**
 * How many events the console keeps, and therefore how many it asks the extension for. The
 * extension holds up to 200 and serves any positive limit; asking for fewer than it keeps left a
 * whole error burst unreachable behind a fifty-row window.
 */
export const FEED_LIMIT = 200;

/**
 * The code the service attaches to a refusal that says the console has no broker link. A banner
 * carrying it states a condition the connection's return ends, so it is the one request failure the
 * shell clears on recovery. Any other failure is left for the person: a reconnect cannot fix it.
 *
 * It is repeated from the service's `gui/server/config.js`, because the console is a browser bundle
 * and cannot import the server module.
 */
export const NOT_CONNECTED_CODE = 'not_connected';

/**
 * Which of the six honest things the console can say about the automation list.
 *
 * The order is the order of certainty: a cached copy that has gone stale is the most specific
 * fact, a missing connection the next, and only then does the console distinguish "the extension
 * never published" (waiting) from "we have not received what it published yet" (loading).
 *
 * The distinction between waiting and loading rests on `stateLoaded`, and "we do not know yet" is
 * not "never published". On a throttled link the connection frame arrives long before the body that
 * says whether the extension has published, so an unknown `stateLoaded` while the console is
 * connected is loading — the console has not received its own service's answer — never waiting. A
 * console that accused the extension on every slow link would be wrong exactly when it is slowest.
 *
 * `connected` is three-valued: `undefined` means the console has not heard from the broker yet and
 * nothing has failed, which is loading; only a `false` that something reported is offline.
 *
 * A lost connection is only "offline" for a console that holds nothing. Once a state body has
 * arrived, losing the link makes the console a holder of the last known truth, not a console that
 * has never heard from the extension: that distinction is what kept a tab blank after a console
 * restart, blaming Zigbee2MQTT for a state the console had held a second earlier.
 *
 * @param {{connected?: boolean, loaded?: boolean, stateLoaded?: boolean, stateStale?: boolean, count?: number}} input
 *   `connected` is the broker connection, `loaded` whether the console holds a state body,
 *   `stateLoaded` whether the extension has ever published one, or undefined when the console has
 *   not been told yet, `stateStale` whether that published copy predates a dropped connection,
 *   `count` how many automations the console holds
 * @returns {'offline'|'waiting'|'loading'|'stale'|'empty'|'ready'} the one state
 */
export function listState({ connected, loaded, stateLoaded, stateStale, count } = {}) {
  if (stateStale === true) return 'stale';
  if (connected === undefined) return 'loading';
  if (connected !== true) return loaded === true ? 'stale' : 'offline';
  if (loaded !== true) return stateLoaded === false ? 'waiting' : 'loading';
  if ((count ?? 0) > 0) return 'ready';
  return stateLoaded === false ? 'waiting' : 'empty';
}

/**
 * The sentence for a list state the screen has to say out loud, or undefined when the screen's own
 * content already says it.
 *
 * One component per sentence. The extension is the actor of the first sentence and zigbee2mqtt is
 * the actor of the second, so a person never reads the same word as both the software that is
 * missing and the software that is answering. The topic is the extension's own, not the z2m root:
 * `zigbee2mqtt/automations`, which is where the bridge publishes and subscribes.
 *
 * @param {string} state one of the values `listState` returns
 * @param {{baseTopic?: string, reachable?: boolean, deviceCount?: number, heard?: boolean, hasConnected?: boolean}} [options]
 *   `baseTopic` is z2m's root topic, `reachable` whether z2m itself answered, `deviceCount` how many
 *   devices discovery holds, `heard` false while neither the stream nor a failure has answered yet,
 *   `hasConnected` whether a connection frame has ever arrived
 * @returns {string|undefined} display text
 */
export function listStateText(state, { baseTopic = DEFAULT_BASE_TOPIC, reachable, deviceCount, heard, hasConnected } = {}) {
  if (state === 'waiting') {
    const topic = `${baseTopic}/automations`;
    const first = `The automations extension has not published on ${topic} yet.`;
    if (reachable === true) {
      const devices = plural(deviceCount ?? 0, 'device', 'devices');
      return `${first} Zigbee2MQTT is answering (${devices}), so check that the extension is installed.`;
    }
    if (reachable === false) {
      return `${first} Zigbee2MQTT is not answering either, so check that it is running and that the extension is installed.`;
    }
    // The extension reads its files at start and on a reload; it does not watch them, so a hand
    // edit is only picked up by pressing Reload from disk (or restarting zigbee2mqtt).
    return `${first} It publishes on start and after a reload from disk. Check that the extension is installed.`;
  }
  if (state === 'loading' && heard === false) {
    // Nothing has answered yet and nothing has failed: the console cannot say the broker is
    // connected, and must not say it is offline.
    return 'The console is waiting for its first answer from Zigbee2MQTT.';
  }
  if (state === 'loading') {
    // The console is connected and the extension has either published or not been heard from yet:
    // what is missing is the state body, and it is missing on this side of the link. The sentence
    // names the console as the one still waiting, so a slow link never reads as an accusation.
    const topic = `${baseTopic}/automations`;
    return `The console is connected and has not received the automations state from ${topic} yet.`;
  }
  // The console holds a state body it cannot refresh. A connection that was never established did
  // not drop: claiming it did describes an event that never happened.
  if (state === 'stale') {
    const topic = `${baseTopic}/automations`;
    if (hasConnected === false) return `The console has not heard from ${topic} yet. Last known.`;
    return `The console has not heard from ${topic} since its connection dropped. Last known.`;
  }
  return undefined;
}

/**
 * The shell's mount sequence: open the live stream first, then fetch the initial bodies.
 *
 * The order is the whole point. A slow link delivers the connection frame in milliseconds while the
 * state, discovery and history bodies can take seconds, so a shell that awaits the bodies before
 * subscribing sits at `connected:false` for the whole slow window and tells the operator the broker
 * is offline — then, once the bodies land, that the extension has not published. Opening the stream
 * first makes the slow window resolve to `loading`: connected, no state body yet, and nothing said
 * yet about whether the extension published.
 *
 * A body that was in flight when a live frame arrived must not overwrite that frame. The stream is
 * the fresher source, so each live frame bumps a counter and a body only lands when its counter is
 * unchanged. History is merged rather than assigned, so a live event that arrived first survives
 * the initial history landing.
 *
 * @param {object} shell the shell's writable state and its two side-effectful dependencies
 * @param {{value: unknown}} shell.state the automations state body
 * @param {{value: unknown}} shell.discovery the discovery model
 * @param {{value: Array<unknown>}} shell.events the event feed
 * @param {{value: boolean|undefined}} shell.connected whether the live stream is connected, `undefined` until heard
 * @param {{value: boolean}} shell.hasConnected whether a connection frame has ever reported a connection
 * @param {{value: string|undefined}} shell.error the current request failure
 * @param {{value: string|undefined}} [shell.errorCode] the refusal code that came with it
 * @param {{value: string|undefined}} shell.liveError a stopped live stream
 * @param {{value: {canMutate?: boolean}|undefined}} shell.capabilities what this browser may change
 * @param {{state: () => Promise<unknown>, discovery: () => Promise<unknown>, history: (name: string|undefined, limit: number) => Promise<Array<unknown>>, capabilities?: () => Promise<{canMutate?: boolean}>}} shell.api the console's requests
 * @param {(handlers: object) => {close: () => void}} shell.subscribe opens the live stream
 * @param {(history: Array<unknown>, live: Array<unknown>, limit: number) => Array<unknown>} shell.mergeEvents folds history into the feed
 * @param {number} [limit] how many events to keep
 * @param {number} [graceMs] how long silence counts as loading before it counts as offline
 * @param {number} [reconnectBaseMs] the first wait before a stopped stream is re-opened
 * @param {number} [reconnectMaxMs] the longest that wait may grow to
 * @returns {{ready: Promise<unknown>, loadState: () => Promise<void>, loadDiscovery: () => Promise<void>, loadCapabilities: () => Promise<void>, dispose: () => void}} the first load, the refresh entry points, and the teardown
 */
export function startShell({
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
  mergeEvents,
  limit = FEED_LIMIT,
  graceMs = CONNECT_GRACE_MS,
  reconnectBaseMs = RECONNECT_BASE_MS,
  reconnectMaxMs = RECONNECT_MAX_MS,
}) {
  // How many live frames of each kind have arrived. A body captured a count when it started; if the
  // count has moved by the time it lands, a live frame is newer and the body is stale.
  let stateFrames = 0;
  let discoveryFrames = 0;

  // Nothing is offline until something failed or the grace passed: `connected` stays `undefined`
  // (loading) until the stream says otherwise, and this is the one place that turns silence into
  // a verdict.
  function settleOffline() {
    if (connected.value === undefined) connected.value = false;
  }

  // A banner is its sentence and the code that came with it. They are written together, because a
  // banner cleared by its code while the code still said otherwise would be a lie the next failure
  // inherits.
  function recordFailure(failure) {
    error.value = failure.message;
    if (errorCode) errorCode.value = failure.code;
  }

  function clearRequestError() {
    error.value = undefined;
    if (errorCode) errorCode.value = undefined;
  }
  const graceTimer = setTimeout(settleOffline, graceMs);
  graceTimer.unref?.();

  async function loadState() {
    const frames = stateFrames;
    try {
      const next = await api.state();
      if (frames === stateFrames) state.value = next;
      clearRequestError();
    } catch (failure) {
      // 503 means the extension has not published yet: not an error worth a red banner. The list
      // state says so in words instead.
      if (failure.status !== 503) recordFailure(failure);
      // A request that never reached the console's own service is a real failure; an answer, even a
      // 503, shows the service is there and the stream frame is only late.
      if (failure.status === undefined) settleOffline();
    }
  }

  async function loadDiscovery() {
    const frames = discoveryFrames;
    try {
      const next = await api.discovery();
      if (frames === discoveryFrames) discovery.value = next;
    } catch (failure) {
      // The discovery endpoint degrades to a config-file model, so a failure here is only a note.
      recordFailure(failure);
      if (failure.status === undefined) settleOffline();
    }
  }

  /**
   * Ask what this browser may change.
   *
   * It is read when the console loads and again after every reconnect, and never remembered across
   * a page load: a token can be set or removed while the page is open, and the add-on restarts. A
   * read that fails is not an answer, so the last one stands: a caller who was already refused must
   * not become allowed because a re-check could not be heard.
   */
  async function loadCapabilities() {
    if (!capabilities || typeof api.capabilities !== 'function') return;
    try {
      capabilities.value = await api.capabilities();
    } catch {
      // the last known answer stands
    }
  }

  async function loadHistory() {
    try {
      // An extension that keeps no history is not an error, so a failure here is deliberately silent.
      events.value = mergeEvents(await api.history(undefined, limit), events.value, limit);
    } catch {
      // nothing to show, nothing to report
    }
  }

  // The stream the console is listening on, and the machinery that puts a new one back. The console
  // owns the reconnect rather than trusting `EventSource`'s own retry, which gives up for good on a
  // failure that is not a plain network error — a 502 from the ingress while the add-on restarts is
  // exactly that — and which, when it does retry, does so without telling the shell it succeeded.
  let source;
  let reconnectTimer;
  let attempts = 0;
  // Set when a stream stops and cleared when one comes back: a reconnect has to re-read the bodies,
  // because the frames it missed are gone, and a first connection has nothing to re-read.
  let streamLost = false;
  let disposed = false;

  function scheduleReconnect() {
    if (disposed) return;
    source?.close();
    source = undefined;
    // One pending attempt at a time. Two timers would open two streams, and the abandoned one
    // reports its own failure later — after the page has already recovered.
    clearTimeout(reconnectTimer);
    const wait = Math.min(reconnectBaseMs * 2 ** attempts, reconnectMaxMs);
    attempts += 1;
    reconnectTimer = setTimeout(openStream, wait);
    reconnectTimer.unref?.();
  }

  function openStream() {
    clearTimeout(reconnectTimer);
    reconnectTimer = undefined;
    if (disposed) return;
    source = subscribe(handlers);
  }

  const handlers = {
    onState: (next) => {
      stateFrames += 1;
      state.value = next;
    },
    onDiscovery: (next) => {
      discoveryFrames += 1;
      discovery.value = next;
    },
    onEvent: (event) => {
      // An arrival is never folded through the history merge: two live events identical in every
      // field are two rows, and the newer of two arrivals in one millisecond goes above the older.
      events.value = appendEvent(events.value, event, limit);
    },
    onConnection: (status) => {
      connected.value = status.connected;
      // Remembered across a later drop: the stale sentence may only say "since its connection
      // dropped" when a connection was actually established.
      if (status.connected === true) hasConnected.value = true;
      // The banners state a condition, so they go away when the condition does. A request failure
      // only goes away for the one condition a connection ends: the not-connected refusal. A banner
      // for an unrelated failure — a definition that changed under the person, a service fault —
      // stays, because reconnecting fixed nothing about it.
      if (status.connected) {
        if (errorCode?.value === NOT_CONNECTED_CODE) clearRequestError();
        liveError.value = undefined;
      }
    },
    onOpen: () => {
      attempts = 0;
      // An attempt that was already scheduled is moot now, and letting it fire would open a second
      // stream beside this one.
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
      // The stream is back, so the reconnect banner is no longer true.
      liveError.value = undefined;
      // A live frame that arrives after a reconnect carries only what changed since it was opened,
      // and a console that restarted published its whole state to nobody. Re-read the bodies the
      // stream cannot replay, or the page stays on the state it held before the restart.
      if (streamLost) {
        streamLost = false;
        loadState();
        loadDiscovery();
        loadHistory();
        // A capability can change while the stream was down, so the answer is re-read rather than
        // carried across the gap.
        loadCapabilities();
      }
    },
    onError: () => {
      if (disposed) return;
      // Nothing is known to be down: the console holds a state body and is only missing the stream,
      // so the list keeps its rows under the last-known sentence and this banner says what is
      // happening. Only a console that never heard anything becomes "offline".
      if (connected.value === undefined) settleOffline();
      liveError.value = RECONNECTING_TEXT;
      streamLost = true;
      scheduleReconnect();
    },
  };

  // Before any body is awaited: the connection frame must be able to arrive first.
  openStream();

  const ready = Promise.all([loadState(), loadDiscovery(), loadHistory(), loadCapabilities()]);
  // Cancels the grace and any pending reconnect, and closes the stream the shell unmounts with.
  const dispose = () => {
    disposed = true;
    clearTimeout(graceTimer);
    clearTimeout(reconnectTimer);
    source?.close();
  };
  return { ready, loadState, loadDiscovery, loadCapabilities, dispose };
}

/**
 * A count with its noun in the right number: "1 automation", "2 automations".
 *
 * @param {number} count how many
 * @param {string} one singular noun
 * @param {string} many plural noun
 * @returns {string} display text
 */
export function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * Whether a reload result may disappear on its own. A result that dropped definitions may not: its
 * error list is the only record of what the reload lost, so it waits for a person to dismiss it.
 *
 * @param {Array<unknown>} errors the definitions that failed validation
 * @returns {boolean} true when the result carries no error list
 */
export function autoDismisses(errors) {
  return (errors ?? []).length === 0;
}

/**
 * What the reload button answers: both halves of the reply, in one sentence.
 *
 * @param {number} automations how many definitions were reloaded
 * @param {number} scenes how many scenes were reloaded
 * @returns {string} display text
 */
export function reloadSummary(automations, scenes) {
  return `Reloaded ${plural(automations ?? 0, 'automation', 'automations')} and ${plural(scenes ?? 0, 'scene', 'scenes')}.`;
}

/**
 * What a view change ends, so a stale banner does not follow a person to the next screen.
 *
 * A request failure belongs to the view that asked for it. A reload result belongs there too,
 * unless it dropped definitions: its error list is the only record of the loss, so it waits for a
 * person to dismiss it. A stopped live stream is a condition of the page, not of a view, so it
 * stays until the stream comes back.
 *
 * @param {{reloadErrors?: Array<unknown>}} [state] the shell's reload error list
 * @returns {{dismissReload: boolean, clearRequestError: boolean, clearLiveError: boolean}} what ends
 */
export function viewChangeClears({ reloadErrors } = {}) {
  return {
    dismissReload: autoDismisses(reloadErrors),
    clearRequestError: true,
    clearLiveError: false,
  };
}

/**
 * How many definitions the reload dropped because they did not validate.
 *
 * @param {number} count how many failed
 * @returns {string} display text
 */
export function reloadFailureText(count) {
  return `${plural(count, 'automation', 'automations')} could not be loaded`;
}

/**
 * The console's event list: what the extension kept from before this page loaded, plus what has
 * arrived since, newest first, without the overlap counted twice.
 *
 * A replay of the history is folded into the feed that is already showing: an event the live feed
 * already holds is dropped, so a reconnect never lists it twice. Nothing else is deduplicated. Two
 * live arrivals are never matched against each other, and two history entries are never matched
 * against each other either, because two events identical in every field can be two things that
 * really happened — a retry storm, or the same error fired twice inside one millisecond.
 *
 * The live feed is the newer one, so it goes first; a stable sort by `at` alone then keeps the
 * newer arrival above the older one inside the same millisecond, where `at` cannot tell them apart.
 * The service serves the history oldest-first, so it is walked backwards to put the newer history
 * arrival above the older one inside a millisecond as well.
 *
 * @param {Array<Record<string, unknown>>} history events read back from the service, oldest first
 * @param {Array<Record<string, unknown>>} live events that arrived over the stream, newest first
 * @param {number} [limit] how many to keep
 * @returns {Array<Record<string, unknown>>} merged, newest first
 */
export function mergeHistory(history, live, limit = FEED_LIMIT) {
  const merged = (live ?? []).filter(isEvent);
  const seen = new Set(merged.map(eventKey));
  const replayed = history ?? [];
  for (let index = replayed.length - 1; index >= 0; index -= 1) {
    const event = replayed[index];
    if (!isEvent(event)) continue;
    if (seen.has(eventKey(event))) continue;
    merged.push(event);
  }
  merged.sort((left, right) => stamp(right) - stamp(left));
  return merged.slice(0, Math.max(0, limit));
}

/**
 * One live arrival into the feed. Nothing is deduplicated: two identical events are two rows, and
 * the new arrival goes above an older one that shares its millisecond, because it is the newer of
 * the two and the feed reads newest first.
 *
 * @param {Array<Record<string, unknown>>} events the feed as it stands, newest first
 * @param {Record<string, unknown>} event the event that just arrived
 * @param {number} [limit] how many to keep
 * @returns {Array<Record<string, unknown>>} the feed with the arrival at its place
 */
export function appendEvent(events, event, limit = FEED_LIMIT) {
  const merged = [event, ...(events ?? [])].filter(isEvent);
  merged.sort((left, right) => stamp(right) - stamp(left));
  return merged.slice(0, Math.max(0, limit));
}

/**
 * @param {unknown} value one feed entry
 * @returns {boolean} whether it is an event record the feed can render
 */
function isEvent(value) {
  return Boolean(value) && typeof value === 'object';
}

/**
 * Where the feed's scroll position belongs after rows were added above the reader (M4).
 *
 * The feed renders newest first in a scroll box, so every arrival inserts a row at the top and
 * pushes whatever the person is reading further down. Growing the offset by exactly the height that
 * was added above holds the first visible row where it was. A reader already at the top wants the
 * newest event, which is where they already are, so their position does not move.
 *
 * @param {{scrollTop: number, addedAbove: number}} input the offset before the update and how much
 *   the content grew above it
 * @returns {number} the offset to set
 */
export function anchorScrollTop({ scrollTop, addedAbove }) {
  if (scrollTop <= 0) return 0;
  return scrollTop + Math.max(0, addedAbove);
}

/**
 * One event's identity: its full content with the keys in a fixed order, so two records that differ
 * only in field order are still the same event.
 *
 * It identifies an event for deduplication only. It is not a `v-for` key: two genuine rows can
 * share it, so the feed keys rows with `eventRowKey`.
 *
 * @param {Record<string, unknown>} event one event record
 * @returns {string} the content key
 */
export function eventKey(event) {
  return canonicalJson(event);
}

// One identity per event record, so two rows that are identical in every field are still two rows.
const rowIds = new WeakMap();
let nextRowId = 0;

/**
 * A `v-for` key for one feed row. The content key cannot serve here: the feed keeps two genuine
 * events that are identical in every field, and a list keyed by content would give both rows the
 * same key. This one is stable for the record and different for the copy.
 *
 * @param {Record<string, unknown>} event one event record
 * @returns {string} a key unique to this record
 */
export function eventRowKey(event) {
  if (!event || typeof event !== 'object') return `row-${eventKey(event)}`;
  let id = rowIds.get(event);
  if (id === undefined) {
    id = (nextRowId += 1);
    rowIds.set(event, id);
  }
  return `row-${id}`;
}

/**
 * JSON with object keys sorted, so equal content produces an equal string.
 *
 * @param {unknown} value anything an event record can hold
 * @returns {string} canonical JSON
 */
function canonicalJson(value) {
  if (value === undefined) return 'null';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value)
    .filter((key) => value[key] !== undefined)
    .sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
}

/**
 * @param {Record<string, unknown>} event one event record
 * @returns {number} epoch milliseconds, or 0 when the record carries no readable time
 */
function stamp(event) {
  const time = new Date(event.at).getTime();
  return Number.isNaN(time) ? 0 : time;
}
