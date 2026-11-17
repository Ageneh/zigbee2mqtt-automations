<script setup>
import { computed, ref, watch } from 'vue';

// A picker over what z2m actually has, with a labelled manual escape hatch for a name that exists
// in the config file but not in the live state.
const props = defineProps({
  modelValue: { type: String, default: '' },
  options: { type: Array, default: () => [] },
  placeholder: { type: String, default: 'type a name' },
  disabled: { type: Boolean, default: false },
});

const emit = defineEmits(['update:modelValue']);

const MANUAL = '__manual__';
const manual = ref(false);

// M3: a group with no items is not an optgroup, it is the picker saying why it is empty. Without
// it the editor offers only the placeholder and looks like the console has nothing to show.
const notice = computed(() => props.options.find((group) => group.notice === true)?.label);
const pickableGroups = computed(() => props.options.filter((group) => group.notice !== true));

const known = computed(() => new Set(props.options.flatMap((group) => group.items.map((option) => option.value))));

// Keep the value visible when it is not in the list: that is exactly the manual case.
watch(
  () => [props.modelValue, props.options],
  () => {
    if (props.modelValue !== '' && !known.value.has(props.modelValue)) manual.value = true;
  },
  { immediate: true },
);

function onSelect(event) {
  const value = event.target.value;
  if (value === MANUAL) {
    manual.value = true;
    return;
  }
  manual.value = false;
  emit('update:modelValue', value);
}

function onManual(event) {
  emit('update:modelValue', event.target.value);
}
</script>

<template>
  <div class="fd-stack" style="gap: var(--fd-1)">
    <div v-if="notice" class="fd-note" data-testid="entity-picker-notice">{{ notice }}</div>
    <select
      v-if="!manual"
      class="fd-select"
      :value="modelValue"
      :disabled="disabled"
      data-testid="entity-picker"
      @change="onSelect"
    >
      <option value="">— pick one —</option>
      <optgroup v-for="group in pickableGroups" :key="group.label" :label="group.label">
        <option
          v-for="option in group.items"
          :key="option.value"
          :value="option.value"
          :disabled="option.disabled === true"
          :data-hint="option.hint"
        >{{ option.label }}</option>
      </optgroup>
      <option :value="MANUAL">Type a name…</option>
    </select>
    <template v-else>
      <input class="fd-input" :value="modelValue" :placeholder="placeholder" :disabled="disabled" data-testid="entity-manual" @input="onManual" />
      <button type="button" class="fd-btn fd-btn--sm" :disabled="disabled" @click="manual = false">Pick from the list</button>
    </template>
  </div>
</template>
