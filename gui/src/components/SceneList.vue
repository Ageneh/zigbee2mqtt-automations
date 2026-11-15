<script setup>
import { computed, onMounted, ref } from 'vue';
import { api } from '../api.js';
import EntityPicker from './EntityPicker.vue';
import { entityGroups } from '../discoveryOptions.js';

const props = defineProps({
  scenes: { type: Array, default: () => [] },
  discovery: { type: Object, default: undefined },
});

const entityOptions = computed(() => entityGroups(props.discovery));

const emit = defineEmits(['changed']);

const entries = ref({});
const error = ref(undefined);
const busy = ref(undefined);
const confirming = ref(undefined);
const editor = ref(undefined);

async function load() {
  try {
    entries.value = await api.scenes();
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

function run(name) {
  act('run', () => api.sceneRun(name));
}

function askRemove(name) {
  confirming.value = { name };
}

async function confirmRemove() {
  const name = confirming.value.name;
  confirming.value = undefined;
  await act('remove', () => api.sceneRemove(name));
}

function startNew() {
  editor.value = { name: '', rows: [{ entity: '', payload: 'turn_on' }] };
}

function startEdit(name) {
  const list = Array.isArray(entries.value[name]) ? entries.value[name] : [entries.value[name]];
  editor.value = {
    name,
    rows: list.map((entry) => ({ entity: entry.entity ?? '', payload: entry.payload === undefined ? 'turn_on' : JSON.stringify(entry.payload) })),
  };
}

/**
 * @param {string} text a preset name or a JSON object
 * @returns {unknown} the payload the extension accepts
 */
function parsePayload(text) {
  const trimmed = text.trim();
  if (trimmed === 'turn_on' || trimmed === 'turn_off' || trimmed === 'toggle') return trimmed;
  return JSON.parse(trimmed);
}

async function saveEditor() {
  const name = editor.value.name.trim();
  if (name === '') {
    error.value = 'a scene needs a name';
    return;
  }
  let rows;
  try {
    rows = editor.value.rows.map((row) => ({ entity: row.entity.trim(), payload: parsePayload(row.payload) }));
  } catch (failure) {
    error.value = `payload is not valid JSON: ${failure.message}`;
    return;
  }
  if (rows.some((row) => row.entity === '')) {
    error.value = 'every scene entry needs an entity';
    return;
  }
  const target = name;
  editor.value = undefined;
  await act('save', () => api.sceneSave(target, rows));
}

onMounted(load);
</script>

<template>
  <section class="fd-stack">
    <div class="fd-row">
      <h1 class="fd-title">Scenes</h1>
      <span class="fd-pill">{{ scenes.length }}</span>
      <span class="fd-spacer" />
      <button class="fd-btn fd-btn--sm fd-btn--primary" :disabled="busy" @click="startNew">New scene</button>
    </div>

    <div v-if="error" class="fd-error">{{ error }}</div>
    <div v-if="scenes.length === 0" class="fd-empty">No scene in scenes.yaml yet.</div>

    <div v-for="name in scenes" :key="name" class="fd-panel fd-stack">
      <div class="fd-row">
        <h2 class="fd-subtitle">{{ name }}</h2>
        <span class="fd-spacer" />
        <button class="fd-btn fd-btn--sm" :disabled="busy" @click="run(name)">Run</button>
        <button class="fd-btn fd-btn--sm" :disabled="busy" @click="startEdit(name)">Edit</button>
        <button class="fd-btn fd-btn--sm fd-btn--danger" :disabled="busy" @click="askRemove(name)">Remove</button>
      </div>
      <div v-for="(entry, index) in Array.isArray(entries[name]) ? entries[name] : [entries[name]]" :key="index" class="fd-card fd-mono">
        {{ entry.entity }} → {{ JSON.stringify(entry.payload) }}
      </div>
    </div>

    <div v-if="confirming" class="fd-scrim">
      <div class="fd-dialog">
        <h2 class="fd-subtitle">Remove “{{ confirming.name }}”?</h2>
        <p class="fd-note">The scene is deleted from scenes.yaml.</p>
        <div class="fd-row">
          <span class="fd-spacer" />
          <button class="fd-btn" @click="confirming = undefined">Cancel</button>
          <button class="fd-btn fd-btn--danger" @click="confirmRemove">Remove</button>
        </div>
      </div>
    </div>

    <div v-if="editor" class="fd-scrim">
      <div class="fd-dialog">
        <h2 class="fd-subtitle">{{ editor.name === '' ? 'New scene' : `Edit “${editor.name}”` }}</h2>
        <label class="fd-field">
          <span class="fd-label">name</span>
          <input v-model="editor.name" class="fd-input" :disabled="editor.name !== ''" />
        </label>
        <div v-for="(row, index) in editor.rows" :key="index" class="fd-card fd-row fd-row-wrap">
          <div class="fd-field">
            <span class="fd-label">entity</span>
            <EntityPicker v-model="row.entity" :options="entityOptions" />
          </div>
          <label class="fd-field" style="flex: 1">
            <span class="fd-label">payload (turn_on, turn_off, toggle or JSON)</span>
            <input v-model="row.payload" class="fd-input fd-input--mono" />
          </label>
          <button class="fd-btn fd-btn--sm fd-btn--danger" @click="editor.rows.splice(index, 1)">Remove</button>
        </div>
        <button class="fd-btn fd-btn--sm" @click="editor.rows.push({ entity: '', payload: 'turn_on' })">Add entry</button>
        <div class="fd-row">
          <span class="fd-spacer" />
          <button class="fd-btn" @click="editor = undefined">Cancel</button>
          <button class="fd-btn fd-btn--primary" @click="saveEditor">Validate and save</button>
        </div>
      </div>
    </div>
  </section>
</template>
