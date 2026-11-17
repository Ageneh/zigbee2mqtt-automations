<script setup>
import { onBeforeUnmount, watch } from 'vue';
import { humanise } from '../format.js';
import { autoDismisses, reloadFailureText } from '../shellState.js';

// A reload is a reply to a button, not a change to the page: it belongs in a corner that disappears,
// not in a panel that pushes the table down and then follows the reader to every other view.
//
// The one exception is a reload that dropped something. The list of definitions that failed to
// validate is the only record that the reload lost them, so a result carrying errors never
// auto-dismisses and ignores the caller's clear-on-view-change; only the Dismiss button ends it.

const props = defineProps({
  note: { type: String, default: '' },
  errors: { type: Array, default: () => [] },
  // Bumped by the caller for every reload, so a second reload restarts the six seconds even when
  // its text is identical.
  token: { type: Number, default: 0 },
  // The devices discovery knows, so a message naming `#lamp_hall#` can say the friendly name.
  devices: { type: Array, default: () => [] },
});

const emit = defineEmits(['dismiss']);

/**
 * One failed definition, in the console's vocabulary rather than the engine's.
 *
 * A person who hand-edits `automations.yaml` and presses Reload is the one reader of this toast, and
 * `trigger[0]: trigger has none of …` is the engine's log line, not the console's. The same
 * humaniser the save refusal and the list use rewrites both halves.
 *
 * @param {Record<string, any>} issue one validation issue from the reload reply
 * @returns {string} display text
 */
function issueText(issue) {
  const path = humanise(issue.path, { devices: props.devices });
  const message = humanise(issue.message, { devices: props.devices });
  return path ? `${path}: ${message}` : message;
}

const DISMISS_AFTER_MS = 6000;
let timer;

function clearTimer() {
  if (timer !== undefined) clearTimeout(timer);
  timer = undefined;
}

watch(
  () => [props.token, props.errors.length],
  () => {
    clearTimer();
    // A server render has no timer to arm: the six seconds are a browser behaviour, and the error
    // rule that decides them is tested on its own.
    if (typeof window === 'undefined') return;
    if (!autoDismisses(props.errors)) return;
    timer = setTimeout(() => emit('dismiss'), DISMISS_AFTER_MS);
  },
  { immediate: true },
);

onBeforeUnmount(clearTimer);
</script>

<template>
  <div class="fd-toast" role="status" data-testid="reload-result">
    <div class="fd-stack" style="flex: 1; min-width: 0">
      <span class="fd-note">{{ note }}</span>
      <template v-if="errors.length">
        <span class="fd-label">{{ reloadFailureText(errors.length) }}</span>
        <!-- The lines wrap inside the toast rather than clipping: a few short sentences are worth
             more than a tooltip nobody can reach on a phone. -->
        <span v-for="issue in errors" :key="`${issue.path}:${issue.message}`" class="fd-mono">
          {{ issueText(issue) }}
        </span>
      </template>
    </div>
    <button class="fd-btn fd-btn--sm fd-btn--quiet" @click="emit('dismiss')">Dismiss</button>
  </div>
</template>
