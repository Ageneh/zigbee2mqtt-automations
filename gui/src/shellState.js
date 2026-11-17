// The shell has one question to answer and it answers it once: what can the console honestly say
// about the extension's automations right now? Every screen used to guess on its own — the list
// spun forever on a 503, the discovery panel called the extension unreachable while a cached copy
// was on screen, and nobody said "it has not published anything yet" at all. The answer is a single
// value, computed here, passed down as `list-state`.

const DEFAULT_BASE_TOPIC = 'zigbee2mqtt';

/**
 * How many events the console keeps, and therefore how many it asks the extension for. The
 * extension holds up to 200 and serves any positive limit; asking for fewer than it keeps left a
 * whole error burst unreachable behind a fifty-row window.
 */
export const FEED_LIMIT = 200;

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
 * @param {{connected?: boolean, loaded?: boolean, stateLoaded?: boolean, stateStale?: boolean, count?: number}} input
 *   `connected` is the broker connection, `loaded` whether the console holds a state body,
 *   `stateLoaded` whether the extension has ever published one, or undefined when the console has
 *   not been told yet, `stateStale` whether that published copy predates a dropped connection,
 *   `count` how many automations the console holds
 * @returns {'offline'|'waiting'|'loading'|'stale'|'empty'|'ready'} the one state
 */
export function listState({ connected, loaded, stateLoaded, stateStale, count } = {}) {
  if (stateStale === true) return 'stale';
  if (connected !== true) return 'offline';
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
 * @param {{baseTopic?: string, reachable?: boolean, deviceCount?: number}} [options]
 *   `baseTopic` is z2m's root topic, `reachable` whether z2m itself answered, `deviceCount` how many
 *   devices discovery holds
 * @returns {string|undefined} display text
 */
export function listStateText(state, { baseTopic = DEFAULT_BASE_TOPIC, reachable, deviceCount } = {}) {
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
    return `${first} It publishes on start and when its files change. Check that the extension is installed.`;
  }
  if (state === 'loading') {
    // The console is connected and the extension has either published or not been heard from yet:
    // what is missing is the state body, and it is missing on this side of the link. The sentence
    // names the console as the one still waiting, so a slow link never reads as an accusation.
    const topic = `${baseTopic}/automations`;
    return `The console is connected and has not received the automations state from ${topic} yet.`;
  }
  if (state === 'stale') return `${baseTopic} has not republished since the connection dropped. Last known.`;
  return undefined;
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
 * Two events are the same event when their content is the same, not when they arrived in the same
 * pass. An arrival sequence would keep a re-read of the history and lose nothing else; keying on
 * `at|name|type` loses an error burst, where several failures share one millisecond and differ only
 * in their message. The content key keeps both guarantees: five distinct errors stay five, and a
 * replayed history still collapses to one copy of each.
 *
 * @param {Array<Record<string, unknown>>} history events read back from the service
 * @param {Array<Record<string, unknown>>} live events that arrived over the stream
 * @param {number} [limit] how many to keep
 * @returns {Array<Record<string, unknown>>} merged, newest first
 */
export function mergeHistory(history, live, limit = FEED_LIMIT) {
  const seen = new Set();
  const merged = [];
  for (const event of [...(history ?? []), ...(live ?? [])]) {
    if (!event || typeof event !== 'object') continue;
    const key = eventKey(event);
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(event);
  }
  merged.sort((left, right) => stamp(right) - stamp(left));
  return merged.slice(0, Math.max(0, limit));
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
 * @param {Record<string, unknown>} event one event record
 * @returns {string} the content key, also usable as a `v-for` key
 */
export function eventKey(event) {
  return canonicalJson(event);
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
