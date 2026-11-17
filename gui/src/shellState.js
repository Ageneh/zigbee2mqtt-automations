// The shell has one question to answer and it answers it once: what can the console honestly say
// about the extension's automations right now? Every screen used to guess on its own — the list
// spun forever on a 503, the discovery panel called the extension unreachable while a cached copy
// was on screen, and nobody said "it has not published anything yet" at all. The answer is a single
// value, computed here, passed down as `list-state`.

const DEFAULT_BASE_TOPIC = 'zigbee2mqtt';

/**
 * Which of the six honest things the console can say about the automation list.
 *
 * The order is the order of certainty: a cached copy that has gone stale is the most specific
 * fact, a missing connection the next, and only then does the console distinguish "the extension
 * never published" (waiting) from "we have not received what it published yet" (loading).
 *
 * @param {{connected?: boolean, loaded?: boolean, stateLoaded?: boolean, stateStale?: boolean, count?: number}} input
 *   `connected` is the broker connection, `loaded` whether the console holds a state body,
 *   `stateLoaded` whether the extension has ever published one, `stateStale` whether that
 *   published copy predates a dropped connection, `count` how many automations the console holds
 * @returns {'offline'|'waiting'|'loading'|'stale'|'empty'|'ready'} the one state
 */
export function listState({ connected, loaded, stateLoaded, stateStale, count } = {}) {
  if (stateStale === true) return 'stale';
  if (connected !== true) return 'offline';
  if (loaded !== true) return stateLoaded === true ? 'loading' : 'waiting';
  if ((count ?? 0) > 0) return 'ready';
  return stateLoaded === true ? 'empty' : 'waiting';
}

/**
 * The sentence for a list state the screen has to say out loud, or undefined when the screen's own
 * content already says it.
 *
 * The waiting copy names the extension and the topic it publishes on. It deliberately says nothing
 * about brokers, connections or plumbing: the person reading it installed an extension and needs to
 * know whether that extension is talking.
 *
 * @param {string} state one of the values `listState` returns
 * @param {{baseTopic?: string}} [options] the topic the extension publishes on
 * @returns {string|undefined} display text
 */
export function listStateText(state, { baseTopic = DEFAULT_BASE_TOPIC } = {}) {
  if (state === 'waiting') {
    return (
      `${baseTopic} has not published the automations yet. It publishes on start and when its files change. ` +
      `Check that the extension is installed and that it publishes on ${baseTopic}.`
    );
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
 * @param {Array<Record<string, unknown>>} history events read back from the service
 * @param {Array<Record<string, unknown>>} live events that arrived over the stream
 * @param {number} [limit] how many to keep
 * @returns {Array<Record<string, unknown>>} merged, newest first
 */
export function mergeHistory(history, live, limit = 200) {
  const seen = new Set();
  const merged = [];
  for (const event of [...(history ?? []), ...(live ?? [])]) {
    if (!event || typeof event !== 'object') continue;
    const key = `${event.at}|${event.name}|${event.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    merged.push(event);
  }
  merged.sort((left, right) => stamp(right) - stamp(left));
  return merged.slice(0, Math.max(0, limit));
}

/**
 * @param {Record<string, unknown>} event one event record
 * @returns {number} epoch milliseconds, or 0 when the record carries no readable time
 */
function stamp(event) {
  const time = new Date(event.at).getTime();
  return Number.isNaN(time) ? 0 : time;
}
