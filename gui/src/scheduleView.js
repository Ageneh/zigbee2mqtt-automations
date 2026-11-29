// The schedule screen's facts, kept out of the component so they can be tested without a browser.
//
// Both answers this screen gives come from the state the extension already publishes: each
// automation summary carries the one instant it will fire next (`next_fire`, computed by the engine
// in the engine's own zone), the kind of trigger that will fire it, and the entities its triggers
// and actions name. Nothing here derives a time — the console must not, because the engine
// schedules in its own zone — and nothing here reads a definition.
//
// The engine publishes one next fire per automation, so a rule with two clock times appears once,
// at the earlier of them. That is the one limit of this view, and the screen says so in its own
// words rather than hiding it.
import { clock, displayText, entityLabel, nextFireView, relative, shiftNote, zoneLabel } from './format.js';

/**
 * The calendar day an instant falls on, as a key that sorts and compares: a stamp the browser
 * cannot read starts no day.
 *
 * @param {string|undefined} iso ISO timestamp
 * @returns {string} a per-day key, or an empty string
 */
export function dayKey(iso) {
  const date = new Date(iso ?? '');
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * The heading a day's block carries: `Today`, `Tomorrow`, or the weekday and date.
 *
 * @param {string|undefined} iso ISO timestamp
 * @param {number} [now] the instant "today" is judged against, in epoch milliseconds
 * @returns {string} the day's heading
 */
export function dayHeading(iso, now = Date.now()) {
  const date = new Date(iso ?? '');
  if (Number.isNaN(date.getTime())) return '';
  const sameDay = (left, right) =>
    left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate();
  const today = new Date(now);
  if (sameDay(date, today)) return 'Today';
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  if (sameDay(date, tomorrow)) return 'Tomorrow';
  return date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' });
}

/**
 * One automation's place in the schedule, or the reason it has none.
 *
 * @param {Record<string, any>} automation one automation summary
 * @param {{now: number, stale: boolean, hasConnected: boolean}} context what the screen knows
 * @returns {{name: string, entities: Array<string>, at?: string, kind: string, time: string, relative: string, past: boolean, stale: boolean, shift?: object, short: string, reason: string}} the entry
 */
function entryOf(automation, { now, stale, hasConnected }) {
  const view = nextFireView(automation, now, { stale, hasConnected });
  const name = displayText(automation?.name ?? '');
  const base = {
    name,
    // The entities this rule names, carried on the entry so the conflict grouping never has to
    // match a rule back to its summary by its display name.
    entities: (automation?.entities ?? []).map(String),
    kind: automation?.kind ?? 'event',
    at: view.at,
    time: view.at ? clock(view.at) : '',
    relative: view.at ? relative(view.at, now) : '',
    past: view.past === true,
    stale: view.stale === true,
    short: view.short ?? '',
    reason: view.reason ?? '',
  };
  if (!view.at) return base;
  const shift = shiftNote(automation);
  return shift ? { ...base, shift } : base;
}

/**
 * The whole schedule, as the screen renders it.
 *
 * `fires` holds every automation with a published next fire, earliest first; `days` groups those
 * same entries by calendar day; `unscheduled` holds the rest, each with the short reason the
 * console already has for it (disabled, spent, on an event, not armed today).
 *
 * `shared` holds the devices more than one automation names — the conflicts. A device named once is
 * not a conflict and is left out, which is what keeps the block short enough to read.
 *
 * @param {Array<Record<string, any>>} automations the summaries the extension published
 * @param {{now?: number, stale?: boolean, hasConnected?: boolean, devices?: Array<Record<string, any>>}} [options] what the screen knows
 * @returns {{fires: Array<object>, days: Array<{key: string, heading: string, entries: Array<object>}>, unscheduled: Array<object>, shared: Array<{entity: string, label: string, rules: Array<{name: string, when: string, at?: string}>}>, zone: string}} the schedule
 */
export function scheduleView(automations = [], { now = Date.now(), stale = false, hasConnected = false, devices = [] } = {}) {
  const context = { now, stale, hasConnected };
  const entries = automations.map((automation) => entryOf(automation, context));

  const fires = entries
    .filter((entry) => typeof entry.at === 'string')
    .sort((left, right) => new Date(left.at).getTime() - new Date(right.at).getTime());
  const unscheduled = entries.filter((entry) => typeof entry.at !== 'string');

  const days = [];
  for (const entry of fires) {
    const key = dayKey(entry.at);
    const last = days[days.length - 1];
    if (last && last.key === key) last.entries.push(entry);
    else days.push({ key, heading: dayHeading(entry.at, now), entries: [entry] });
  }

  // Which automations name each entity. The summary's list is triggers first then actions, each
  // once, so a rule that both triggers on and switches a lamp is counted once for it.
  const byEntity = new Map();
  for (const entry of entries) {
    for (const id of entry.entities) {
      if (!byEntity.has(id)) byEntity.set(id, []);
      byEntity.get(id).push(entry);
    }
  }
  const shared = [...byEntity.entries()]
    .filter(([, rules]) => rules.length > 1)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([entity, rules]) => ({
      entity,
      label: entityLabel(entity, devices),
      rules: rules
        .slice()
        .sort((left, right) => left.name.localeCompare(right.name))
        .map((rule) => ({
          name: rule.name,
          when: typeof rule.at === 'string' ? `${rule.time} · ${rule.relative}` : rule.short,
          at: rule.at,
        })),
    }));

  return { fires, days, unscheduled, shared, zone: zoneLabel() };
}
