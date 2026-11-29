<script setup>
import { computed } from 'vue';
import { formatTime, kindLabel, staleConnectionClause, zoneLabel } from '../format.js';
import { scheduleView } from '../scheduleView.js';

// The two questions a register cannot answer: what fires next, and which rules name the same
// device. Both come from the state the extension publishes, so this screen never derives a time
// and never reads a definition. The one thing it cannot show is a second clock time on a rule that
// has two: the engine publishes one next fire per rule, and the panel's own sentence says so.
const props = defineProps({
  automations: { type: Array, default: () => [] },
  devices: { type: Array, default: () => [] },
  // The shell refreshes this on its clock tick, so "in 20 min" does not freeze at load.
  now: { type: Number, default: () => Date.now() },
  loaded: { type: Boolean, default: false },
  // The state the extension last published is no longer being republished: every time on this
  // screen is then the last known one, and the screen says so instead of implying it is live.
  stale: { type: Boolean, default: false },
  hasConnected: { type: Boolean, default: true },
});

const view = computed(() =>
  scheduleView(props.automations, {
    now: props.now,
    stale: props.stale,
    hasConnected: props.hasConnected,
    devices: props.devices,
  }),
);

const zone = computed(() => zoneLabel());
const countLabel = computed(() => {
  const count = view.value.fires.length;
  return count === 1 ? '1 scheduled' : `${count} scheduled`;
});
const staleSentence = computed(() =>
  props.stale
    ? `Every time here is the last the console heard, and ${staleConnectionClause(props.hasConnected)}.`
    : '',
);

/**
 * The tooltip on one fire: the full stamp in the browser's zone, the clock the engine's written
 * time is read in when it was shifted, or the reason the entry is muted.
 *
 * @param {Record<string, any>} entry one entry from `scheduleView`
 * @returns {string} the tooltip
 */
function entryTitle(entry) {
  if (typeof entry.at !== 'string') return entry.reason || entry.short;
  const stamp = formatTime(entry.at, props.now);
  const named = zone.value ? `${stamp} (${zone.value})` : stamp;
  if (entry.shift) return `${named}. ${entry.shift.sentence}`;
  return named;
}

/**
 * What one fire reads as on the line: its clock time, `was 07:30` once the published instant has
 * passed, and the shifted time when the host clock skipped the written one that day.
 *
 * @param {Record<string, any>} entry one entry from `scheduleView`
 * @returns {string} the time text
 */
function entryTime(entry) {
  if (typeof entry.at !== 'string') return '';
  return entry.past ? `was ${entry.time}` : entry.time;
}
</script>

<template>
  <section class="fd-stack" data-testid="schedule">
    <div class="fd-row fd-row-wrap">
      <h1 class="fd-title" tabindex="-1">Schedule</h1>
      <span v-if="loaded && automations.length > 0" class="fd-pill">{{ countLabel }}</span>
    </div>

    <div v-if="!loaded" class="fd-empty" data-testid="schedule-state">
      The console has not read the automations yet. This screen lists each rule at its next fire once it has.
    </div>
    <div v-else-if="automations.length === 0" class="fd-empty" data-testid="schedule-state">
      No automations yet. A rule appears here at its next fire once it is saved and armed.
    </div>

    <template v-else>
      <p v-if="staleSentence" class="fd-note" data-testid="schedule-stale">{{ staleSentence }}</p>

      <section class="fd-panel" aria-labelledby="schedule-fires-title">
        <div class="fd-panel__head">
          <div>
            <h2 id="schedule-fires-title" class="fd-panel__title">What fires next</h2>
            <!-- The limit is stated where the times are read, not only in the report: a person who
                 sees one rule at one time must know the engine publishes one next fire per rule. -->
            <p class="fd-panel__sub">
              Every rule once, at the next fire the extension published, on this browser’s clock<template v-if="zone"> ({{ zone }})</template>.
              A rule with more than one time shows only its next fire, because the extension publishes one next fire per rule.
            </p>
          </div>
        </div>

        <div v-if="view.days.length === 0" class="fd-empty" data-testid="schedule-empty">
          No rule has a scheduled fire right now. Rules that wait for a device to change, and rules that are
          disabled, spent or not armed today, are listed below with the reason.
        </div>

        <div v-else class="fd-stack">
          <div v-for="day in view.days" :key="day.key" class="fd-stack fd-stack--tight">
            <h3 class="fd-label">{{ day.heading }}</h3>
            <ul class="fd-stack fd-stack--tight fd-schedule-list" role="list">
              <li
                v-for="entry in day.entries"
                :key="entry.name"
                class="fd-card fd-schedule-fire"
                :class="{ 'fd-schedule-fire--past': entry.past || entry.stale }"
                :title="entryTitle(entry)"
                data-testid="schedule-fire"
              >
                <span class="fd-mono fd-schedule-fire__time">{{ entryTime(entry) }}</span>
                <span class="fd-schedule-fire__name">{{ entry.name }}</span>
                <span class="fd-tag">{{ kindLabel(entry.kind) }}</span>
                <!-- The distance sits at the end of the row on a wide screen and wraps under the
                     name on a phone, where the row has no spare width to push it into. -->
                <span class="fd-spacer" />
                <span class="fd-muted fd-schedule-fire__when">{{ entry.relative }}</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section class="fd-panel" aria-labelledby="schedule-shared-title">
        <div class="fd-panel__head">
          <div>
            <h2 id="schedule-shared-title" class="fd-panel__title">Rules that share a device</h2>
            <p class="fd-panel__sub">
              Two rules that switch the same device can undo each other: whichever fires later wins. A device
              one rule names is not listed, because it cannot conflict with anything.
            </p>
          </div>
        </div>

        <p v-if="view.shared.length === 0" class="fd-note" data-testid="schedule-shared-empty">
          No device is named by more than one rule. Nothing here fights over a device.
        </p>

        <div v-else class="fd-stack">
          <div v-for="group in view.shared" :key="group.entity" class="fd-card fd-stack fd-stack--tight" data-testid="schedule-shared">
            <div class="fd-row fd-row-wrap">
              <h3 class="fd-subtitle">{{ group.label }}</h3>
              <span class="fd-muted">{{ group.rules.length }} rules name this device</span>
            </div>
            <ul class="fd-stack fd-stack--tight fd-schedule-list" role="list">
              <li v-for="rule in group.rules" :key="rule.name" class="fd-row fd-row-wrap">
                <span class="fd-schedule-fire__name">{{ rule.name }}</span>
                <span class="fd-spacer" />
                <span class="fd-muted">{{ rule.when }}</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section v-if="view.unscheduled.length > 0" class="fd-panel" aria-labelledby="schedule-rest-title">
        <div class="fd-panel__head">
          <div>
            <h2 id="schedule-rest-title" class="fd-panel__title">No scheduled fire</h2>
            <p class="fd-panel__sub">
              These rules are not waiting on a clock. Each says why, in the extension’s own answer where it gives one.
            </p>
          </div>
        </div>
        <ul class="fd-stack fd-stack--tight fd-schedule-list" role="list">
          <li v-for="entry in view.unscheduled" :key="entry.name" class="fd-row fd-row-wrap" :title="entry.reason">
            <span class="fd-schedule-fire__name">{{ entry.name }}</span>
            <span class="fd-spacer" />
            <span class="fd-muted">{{ entry.short }}</span>
          </li>
        </ul>
      </section>
    </template>
  </section>
</template>

<style>
/* The schedule's own two shapes. The list is the screen's spine: a marker, a name, the kind of
   trigger and how far away it is, on one line that wraps rather than widening the panel. */
.fd-schedule-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

.fd-schedule-fire {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--fd-1) var(--fd-3);
}

/* The clock time is the thing the eye scans for, so it is the one value in the row that is
   tabular and heavier than the name beside it. */
.fd-schedule-fire__time {
  font-family: var(--fd-font-mono);
  font-size: var(--fd-size-value);
  font-weight: 650;
  font-variant-numeric: tabular-nums;
  line-height: var(--fd-leading-tight);
}

.fd-schedule-fire__name {
  font-weight: 600;
}

.fd-schedule-fire__when {
  font-size: var(--fd-size-sm);
}

/* A fire that has already passed, or one read from a state the console stopped hearing, is the
   last thing that happened rather than the next: it keeps its place in the day and loses its
   emphasis. */
.fd-schedule-fire--past .fd-schedule-fire__time {
  color: var(--fd-text-2);
  font-weight: 500;
}
</style>
