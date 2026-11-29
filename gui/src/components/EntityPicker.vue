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

// A friendly name can pick out two devices: Zigbee2MQTT allows it, and the rule stores the name
// alone, so nothing in the definition says which physical device it means. Two options with the
// same value also collapse in a `<select>`: the second is not a second choice. Both are shown, and
// neither can be chosen, until one is renamed in Zigbee2MQTT.
const duplicated = computed(() => {
  const counts = new Map();
  for (const group of pickableGroups.value) {
    for (const option of group.items) counts.set(option.value, (counts.get(option.value) ?? 0) + 1);
  }
  return new Set([...counts].filter(([, count]) => count > 1).map(([value]) => value));
});

const ambiguousNotice = computed(() => {
  if (duplicated.value.size === 0) return '';
  const names = [...duplicated.value].map((name) => `“${name}”`).join(', ');
  const verb = duplicated.value.size === 1 ? 'matches' : 'match';
  return `${names} ${verb} more than one device. A rule stores the name only, so it cannot say which device it means; rename one in Zigbee2MQTT, or type the address below.`;
});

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
  <div class="fd-stack fd-stack--tight">
    <div v-if="notice" class="fd-note" data-testid="entity-picker-notice">{{ notice }}</div>
    <div v-if="ambiguousNotice" class="fd-note" data-testid="entity-picker-ambiguous">{{ ambiguousNotice }}</div>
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
          v-for="(option, index) in group.items"
          :key="`${group.label}:${option.value}:${index}`"
          :value="option.value"
          :disabled="option.disabled === true || duplicated.has(option.value)"
          :data-hint="option.hint"
        >{{ option.label }}{{ duplicated.has(option.value) ? ' (name matches more than one device)' : '' }}</option>
      </optgroup>
      <option :value="MANUAL">Type a name…</option>
    </select>
    <template v-else>
      <input class="fd-input" :value="modelValue" :placeholder="placeholder" :disabled="disabled" data-testid="entity-manual" @input="onManual" />
      <button type="button" class="fd-btn fd-btn--sm" :disabled="disabled" @click="manual = false">Pick from the list</button>
    </template>
  </div>
</template>
