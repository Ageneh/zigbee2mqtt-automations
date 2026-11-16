<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { api } from '../api.js';
import { formatTime, kindLabel } from '../format.js';
import { saveAllowed } from '../editorState.js';
import { takeFocus, trapTab as trapTabIn } from '../dialogFocus.js';
import DefinitionEditor from './DefinitionEditor.vue';

const props = defineProps({
  name: { type: String, default: '' },
  discovery: { type: Object, default: undefined },
  // The names the engine validates against, so the scene picker offers the ones a save accepts.
  sceneNames: { type: Array, default: () => [] },
  summary: { type: Object, default: undefined },
  // Bumped by the console after a reload from disk: the open automation is then re-read, so the
  // page never shows a definition that is no longer on disk.
  reloadToken: { type: Number, default: 0 },
});

const emit = defineEmits(['back', 'changed', 'created']);

// The definition a new automation starts from: one empty trigger and one empty action.
const BLANK = { trigger: [{}], action: [{}] };

const creating = computed(() => props.name === '');
const definition = ref(creating.value ? BLANK : undefined);
const hash = ref(undefined);
const testResult = ref(undefined);
const runResult = ref(undefined);
const history = ref([]);
const error = ref(undefined);
const editorError = ref(undefined);
const busy = ref(undefined);
const savingEditor = ref(false);
const editing = ref(creating.value);
const confirming = ref(undefined);
const honourConditions = ref(false);
const showJson = ref(false);
const confirmRef = ref(undefined);
let confirmFocus;

const triggers = computed(() => toList(definition.value?.trigger));
const conditions = computed(() => toList(definition.value?.condition));
const actions = computed(() => toList(definition.value?.action));
const active = computed(() => definition.value?.active !== false);
const pendingFor = computed(() => props.summary?.pending_for);

function toList(value) {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

async function load() {
  if (creating.value) return;
  try {
    const body = await api.read(props.name);
    definition.value = body.definition;
    hash.value = body.hash;
    history.value = await api.history(props.name, 40);
    // A result computed against the previous definition says nothing about this one.
    testResult.value = undefined;
    runResult.value = undefined;
    error.value = undefined;
  } catch (failure) {
    error.value = failure.message;
  }
}

async function act(label, work) {
  busy.value = label;
  try {
    await work();
    await load();
    emit('changed');
    error.value = undefined;
  } catch (failure) {
    error.value = failure.details ? `${failure.message}: ${JSON.stringify(failure.details)}` : failure.message;
  } finally {
    busy.value = undefined;
  }
}

function toggleActive() {
  act('toggle', () => (active.value ? api.disable(props.name) : api.enable(props.name)));
}

function test() {
  busy.value = 'test';
  api
    .test(props.name)
    .then((result) => {
      testResult.value = result;
      error.value = undefined;
    })
    .catch((failure) => {
      error.value = failure.message;
    })
    .finally(() => {
      busy.value = undefined;
    });
}

function run() {
  busy.value = 'run';
  api
    .run(props.name, honourConditions.value)
    .then(async (result) => {
      runResult.value = result;
      history.value = await api.history(props.name, 40);
      error.value = undefined;
    })
    .catch((failure) => {
      error.value = failure.message;
    })
    .finally(() => {
      busy.value = undefined;
    });
}

function askRemove() {
  confirming.value = { title: `Remove “${props.name}”?`, body: 'The automation is deleted from automations.yaml and unregistered now.' };
}

async function confirmRemove() {
  confirming.value = undefined;
  await act('remove', async () => {
    await api.remove(props.name, hash.value);
    emit('back');
  });
}

/**
 * Save the definition the editor built. Every refusal lands in the editor's own error slot: the
 * page banner is behind the dialog scrim, where the person cannot read it.
 *
 * @param {Record<string, unknown>} next the definition to save
 * @param {string} target the name to save it under
 * @param {string|undefined} seededHash the hash the editor's rows were built from
 */
async function saveDefinition(next, target, seededHash) {
  editorError.value = undefined;
  savingEditor.value = true;
  try {
    // Rows built from a version the page no longer holds are never sent: the extension would accept
    // them under the newer hash and overwrite what is on disk. Re-read and let the person review.
    if (!saveAllowed({ creating: creating.value, seededHash, currentHash: hash.value })) {
      await load();
      editorError.value = 'the definition changed on disk; review it and save again';
      return;
    }
    const validation = await api.validate(next, target);
    if (!validation.valid) {
      editorError.value = `validation failed: ${validation.errors.map((issue) => `${issue.path || 'definition'}: ${issue.message}`).join('; ')}`;
      return;
    }
    try {
      await api.save(target, next, creating.value ? undefined : hash.value);
    } catch (failure) {
      // The extension answers a stale hash with this message and no error code, so the message is
      // what identifies it: re-read, keep the editor open, and let the person save again.
      if (/changed since it was read/.test(failure.message ?? '')) {
        await load();
        editorError.value = 'the definition changed on disk; review it and save again';
        return;
      }
      throw failure;
    }
    editing.value = false;
    if (creating.value) {
      emit('created', target);
      emit('changed');
      return;
    }
    await load();
    emit('changed');
  } catch (failure) {
    editorError.value = failure.details ? `${failure.message}: ${JSON.stringify(failure.details)}` : failure.message;
  } finally {
    savingEditor.value = false;
  }
}

function closeEditor() {
  editing.value = false;
  editorError.value = undefined;
  if (creating.value) emit('back');
}

/**
 * Keep Tab inside the remove-confirmation dialog.
 *
 * @param {KeyboardEvent} event the Tab press
 */
function trapConfirmTab(event) {
  trapTabIn(event, confirmRef.value);
}

// Focus belongs inside the dialog while it is open, so Escape reaches it, and back on the button
// that opened it once it closes.
watch(confirming, async (value) => {
  if (typeof document === 'undefined') return;
  if (value) {
    await nextTick();
    confirmFocus = takeFocus(confirmRef.value);
  } else {
    confirmFocus?.restore();
    confirmFocus = undefined;
  }
});

watch(
  () => props.reloadToken,
  () => load(),
);

onMounted(load);
</script>

<template>
  <section class="fd-stack">
    <div class="fd-row fd-row-wrap">
      <button class="fd-btn fd-btn--sm" @click="emit('back')">← All automations</button>
      <div class="fd-spacer" />
      <template v-if="!creating">
        <button class="fd-btn fd-btn--sm" :disabled="busy" @click="toggleActive">
          {{ active ? 'Disable' : 'Enable' }}
        </button>
        <button class="fd-btn fd-btn--sm" :disabled="busy" @click="test">Test</button>
        <button class="fd-btn fd-btn--sm" :disabled="busy" @click="run">Run now</button>
        <button class="fd-btn fd-btn--sm" :disabled="busy" @click="editing = true">Edit</button>
        <button class="fd-btn fd-btn--sm fd-btn--danger" :disabled="busy" @click="askRemove">Remove</button>
      </template>
    </div>

    <div class="fd-row fd-row-wrap">
      <h1 class="fd-title">{{ creating ? 'New automation' : name }}</h1>
      <span v-if="!creating" class="fd-pill" :class="active ? 'fd-pill--ok' : ''">{{ active ? 'active' : 'inactive' }}</span>
    </div>

    <div v-if="error" class="fd-error" role="alert">{{ error }}</div>

    <div v-if="pendingFor" class="fd-card fd-row fd-row-wrap" data-testid="pending-for">
      <span class="fd-label">for timer</span>
      <span class="fd-mono">fires at {{ formatTime(pendingFor.fires_at) }}</span>
      <span class="fd-muted">started {{ formatTime(pendingFor.started) }}</span>
    </div>

    <div v-if="definition && !creating" class="fd-panel fd-stack">
      <div class="fd-row">
        <h2 class="fd-subtitle">Definition</h2>
        <span class="fd-spacer" />
        <button class="fd-btn fd-btn--sm" @click="showJson = !showJson">{{ showJson ? 'Hide JSON' : 'Show JSON' }}</button>
      </div>

      <div class="fd-stack">
        <div>
          <div class="fd-label">Triggers</div>
          <div v-for="(trigger, index) in triggers" :key="`t${index}`" class="fd-card fd-mono" style="margin-top: var(--fd-2)">
            {{ JSON.stringify(trigger) }}
          </div>
        </div>
        <div v-if="conditions.length">
          <div class="fd-label">Conditions</div>
          <div v-for="(condition, index) in conditions" :key="`c${index}`" class="fd-card fd-mono" style="margin-top: var(--fd-2)">
            {{ JSON.stringify(condition) }}
          </div>
        </div>
        <div>
          <div class="fd-label">Actions</div>
          <div v-for="(action, index) in actions" :key="`a${index}`" class="fd-card fd-mono" style="margin-top: var(--fd-2)">
            {{ JSON.stringify(action) }}
          </div>
        </div>
      </div>

      <pre v-if="showJson" class="fd-card fd-mono" style="overflow: auto; margin: 0">{{ JSON.stringify(definition, null, 2) }}</pre>
    </div>

    <template v-if="!creating">
      <div class="fd-panel fd-stack" data-testid="test-panel">
        <div class="fd-row">
          <h2 class="fd-subtitle">Test</h2>
          <span class="fd-spacer" />
          <span class="fd-note">Evaluates the trigger and every condition against current state. Runs nothing.</span>
        </div>
        <div v-if="!testResult" class="fd-note">Press Test to evaluate this automation without running it.</div>
        <template v-else>
          <div class="fd-row fd-row-wrap">
            <span class="fd-label">Trigger match</span>
            <span class="fd-pill" :class="testResult.trigger_match ? 'fd-pill--ok' : 'fd-pill--warn'">
              {{ testResult.trigger_match ? 'matches' : 'no match' }}
            </span>
          </div>
          <div v-for="trigger in testResult.triggers" :key="`tt${trigger.index}`" class="fd-card fd-mono">
            [{{ trigger.kind }}] {{ trigger.detail }}
          </div>
          <div v-for="condition in testResult.conditions" :key="`tc${condition.index}`" class="fd-card fd-mono">
            <span class="fd-pill" :class="condition.result ? 'fd-pill--ok' : 'fd-pill--crit'" style="margin-right: var(--fd-2)">
              {{ condition.result ? 'pass' : 'fail' }}
            </span>
            {{ condition.detail }}
          </div>
        </template>
      </div>

      <div class="fd-panel fd-stack" data-testid="run-panel">
        <div class="fd-row">
          <h2 class="fd-subtitle">Run</h2>
          <span class="fd-spacer" />
          <label class="fd-note"><input v-model="honourConditions" type="checkbox" /> honour conditions</label>
        </div>
        <div v-if="!runResult" class="fd-note">Press Run now to execute this automation immediately.</div>
        <template v-else>
          <div class="fd-row">
            <span class="fd-pill" :class="runResult.ran ? 'fd-pill--ok' : 'fd-pill--warn'">{{ runResult.ran ? 'ran' : 'nothing ran' }}</span>
          </div>
          <div v-for="(action, index) in runResult.actions" :key="`ra${index}`" class="fd-card fd-mono">{{ JSON.stringify(action) }}</div>
        </template>
      </div>

      <div class="fd-panel fd-stack">
        <h2 class="fd-subtitle">History</h2>
        <div v-if="history.length === 0" class="fd-note">No event recorded for this automation yet.</div>
        <div v-else class="fd-feed">
          <div v-for="(event, index) in history.slice().reverse()" :key="`h${index}`" class="fd-feed-item">
            <span class="fd-muted">{{ formatTime(event.at) }}</span>
            <span class="fd-tag">{{ event.type }}</span>
            <span class="fd-mono">{{ event.detail ?? event.error ?? JSON.stringify(event.actions ?? event.conditions ?? event.trigger ?? '') }}</span>
          </div>
        </div>
      </div>
    </template>

    <div v-if="confirming" class="fd-scrim">
      <div
        ref="confirmRef"
        class="fd-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="fd-remove-title"
        @keydown.esc="confirming = undefined"
        @keydown.tab="trapConfirmTab"
      >
        <h2 id="fd-remove-title" class="fd-subtitle">{{ confirming.title }}</h2>
        <p class="fd-note">{{ confirming.body }}</p>
        <div class="fd-row">
          <span class="fd-spacer" />
          <button class="fd-btn" @click="confirming = undefined">Cancel</button>
          <button class="fd-btn fd-btn--danger" @click="confirmRemove">Remove</button>
        </div>
      </div>
    </div>

    <DefinitionEditor
      v-if="editing"
      :name="name"
      :definition="definition"
      :hash="hash"
      :discovery="discovery"
      :scene-names="sceneNames"
      :error="editorError"
      :saving="savingEditor"
      @cancel="closeEditor"
      @save="saveDefinition"
    />
  </section>
</template>
