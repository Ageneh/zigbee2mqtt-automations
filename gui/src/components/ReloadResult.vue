<script setup>
import { onBeforeUnmount, watch } from 'vue';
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
});

const emit = defineEmits(['dismiss']);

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
        <span v-for="issue in errors" :key="`${issue.path}:${issue.message}`" class="fd-mono fd-truncate" :title="issue.message">
          {{ issue.path }}: {{ issue.message }}
        </span>
      </template>
    </div>
    <button class="fd-btn fd-btn--sm fd-btn--quiet" @click="emit('dismiss')">Dismiss</button>
  </div>
</template>
