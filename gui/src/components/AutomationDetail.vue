<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../api.js';
import { formatTime, kindLabel } from '../format.js';
import DefinitionEditor from './DefinitionEditor.vue';

const props = defineProps({
  name: { type: String, required: true },
  discovery: { type: Object, default: undefined },
});

const emit = defineEmits(['back', 'changed']);

const definition = ref(undefined);
const hash = ref(undefined);
const testResult = ref(undefined);
const runResult = ref(undefined);
const history = ref([]);
const error = ref(undefined);
const busy = ref(undefined);
const editing = ref(false);
const confirming = ref(undefined);
const honourConditions = ref(false);
const showJson = ref(false);

const triggers = computed(() => toList(definition.value?.trigger));
const conditions = computed(() => toList(definition.value?.condition));
const actions = computed(() => toList(definition.value?.action));
const active = computed(() => definition.value?.active !== false);

function toList(value) {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

async function load() {
  try {
    const body = await api.read(props.name);
    definition.value = body.definition;
    hash.value = body.hash;
    history.value = await api.history(props.name, 40);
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

async function saveDefinition(next) {
  // Validate first, so a bad definition is refused with its problems listed rather than saved.
  const validation = await api.validate(next, props.name);
  if (!validation.valid) {
    throw new Error(`validation failed: ${validation.errors.map((issue) => `${issue.path || 'definition'}: ${issue.message}`).join('; ')}`);
  }
  await api.save(props.name, next, hash.value);
  editing.value = false;
  await load();
  emit('changed');
}

onMounted(load);
</script>

<template>
  <section class="fd-stack">
    <div class="fd-row fd-row-wrap">
      <button class="fd-btn fd-btn--sm" @click="emit('back')">← All automations</button>
      <div class="fd-spacer" />
      <button class="fd-btn fd-btn--sm" :disabled="busy" @click="toggleActive">
        {{ active ? 'Disable' : 'Enable' }}
      </button>
      <button class="fd-btn fd-btn--sm" :disabled="busy" @click="test">Test</button>
      <button class="fd-btn fd-btn--sm" :disabled="busy" @click="run">Run now</button>
      <button class="fd-btn fd-btn--sm" :disabled="busy" @click="editing = true">Edit</button>
      <button class="fd-btn fd-btn--sm fd-btn--danger" :disabled="busy" @click="askRemove">Remove</button>
    </div>

    <div class="fd-row fd-row-wrap">
      <h1 class="fd-title">{{ name }}</h1>
      <span class="fd-pill" :class="active ? 'fd-pill--ok' : ''">{{ active ? 'active' : 'inactive' }}</span>
    </div>

    <div v-if="error" class="fd-error">{{ error }}</div>

    <div v-if="definition" class="fd-panel fd-stack">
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

    <div v-if="confirming" class="fd-scrim">
      <div class="fd-dialog">
        <h2 class="fd-subtitle">{{ confirming.title }}</h2>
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
      :discovery="discovery"
      @cancel="editing = false"
      @save="
        (next) => {
          saveDefinition(next).catch((failure) => (error = failure.message));
        }
      "
    />
  </section>
</template>
