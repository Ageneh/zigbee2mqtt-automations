// A state change the person did not make on this screen — a schedule firing, another browser
// switching an automation, the extension republishing after a reload — is invisible to a screen
// reader: the row's text changes, but nothing is spoken. The shell owns one polite live region and
// every such change writes one sentence into it.
//
// Polite, never assertive: a toggle result is news, not an alarm. An assertive region interrupts
// whatever the person is reading, which is right for a failed write and wrong for a row flipping.
import { ref } from 'vue';
import { displayText, outcomeText, relative } from './format.js';

/**
 * The shell's live-region text. One region for the whole page: two would queue against each other
 * and a screen reader would read the older sentence last.
 */
export const announcement = ref('');

let ticket = 0;

/**
 * Say one sentence in the shell's live region.
 *
 * A live region speaks only when its text changes, so a sentence repeated verbatim — the same
 * automation switched off twice — would be silent the second time. Clearing the region and writing
 * on the next task makes the change observable again; the ticket keeps two calls in the same task
 * from both landing.
 *
 * @param {string} message the sentence to speak
 * @param {{schedule?: (callback: () => void, delay: number) => unknown}} [options] scheduler, injected in tests
 */
export function announce(message, { schedule = setTimeout } = {}) {
  const mine = ++ticket;
  announcement.value = '';
  schedule(() => {
    if (mine === ticket) announcement.value = message;
  }, 0);
}

/**
 * Which automations are on, keyed by name, for comparing one published state against the next.
 *
 * @param {Array<{name?: string, active?: boolean}>} automations the automations the console holds
 * @returns {Map<string, boolean>} name to whether it is active
 */
export function activeStates(automations = []) {
  const states = new Map();
  for (const automation of automations) {
    if (typeof automation?.name === 'string') states.set(automation.name, automation.active === true);
  }
  return states;
}

/**
 * The sentences for automations whose on/off state changed since the states given.
 *
 * An automation seen for the first time is not a change: the first state the console reads is what
 * the house already was, and announcing twelve rows on load would say nothing happened twelve times.
 *
 * @param {Map<string, boolean>} previous the states held before this publish
 * @param {Array<{name?: string, active?: boolean}>} automations the automations just published
 * @param {Map<string, boolean>} [localWrites] the state this console itself is writing, by name, so
 *   a change it made is answered where it was pressed rather than spoken again here
 * @returns {Array<string>} one sentence per automation that flipped
 */
export function activeChangeSentences(previous, automations = [], localWrites = new Map()) {
  const sentences = [];
  for (const automation of automations) {
    const name = automation?.name;
    if (typeof name !== 'string' || !previous.has(name)) continue;
    const active = automation.active === true;
    if (active === previous.get(name)) continue;
    // The row that pressed this already said what it did; the shell speaks only for a change
    // nobody made on this screen.
    if (localWrites.get(name) === active) continue;
    sentences.push(`${displayText(name)} is now ${active ? 'active' : 'inactive'}.`);
  }
  return sentences;
}

/**
 * The run a scene's published summary records, as a key two publishes can be compared on.
 *
 * @param {{name?: string, last_run?: {at?: string}}|undefined} summary one scene as the extension published it
 * @returns {string} the run's timestamp, or an empty string when it has never run
 */
export function sceneRunKey(summary) {
  return summary?.last_run?.at ?? '';
}

/**
 * The sentence for a scene run that just appeared in the published state.
 *
 * @param {{name?: string, last_run?: {at?: string, outcome?: string}}|undefined} summary one scene as the extension published it
 * @param {number} [now] current time in epoch milliseconds
 * @returns {string} the sentence, or an empty string when the run has no readable time
 */
export function sceneRunSentence(summary, now = Date.now()) {
  const at = summary?.last_run?.at;
  if (!at) return '';
  const when = relative(at, now);
  if (when === '—') return '';
  const outcome = outcomeText(summary.last_run.outcome);
  return `Scene “${displayText(summary.name)}” ran ${when}${outcome ? ` · ${outcome}` : ''}.`;
}
