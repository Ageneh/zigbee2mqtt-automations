<script setup>
import { computed } from 'vue';
import { displayText, humanise, loadErrorSentence } from '../format.js';
import { migrationView } from '../migrationView.js';

// The console's one place where a refused rule is not a row among hundreds: every automation and
// scene the extension refused at load, grouped by the friendly name that caused it, with the exact
// way out. The extension publishes the refusal on the summary (`load_error`) and nothing else, so
// this screen reads that and never a definition.
const props = defineProps({
  automations: { type: Array, default: () => [] },
  scenes: { type: Array, default: () => [] },
  // `false` until the console has read the published state: that stretch is "not read yet", not
  // "nothing refused", and the screen must not say the house is clean before it has looked.
  loaded: { type: Boolean, default: false },
});

const view = computed(() => migrationView(props.automations, props.scenes));

const countLabel = computed(() => (view.value.total === 1 ? '1 refused' : `${view.value.total} refused`));

const KIND_LABELS = { automation: 'automation', scene: 'scene' };

/**
 * One refused item's own line: what it is called, and where in it the name sits. The path is the
 * part the person has to change, so it is shown rather than described.
 *
 * @param {Record<string, any>} item one refusal from `migrationView`
 * @returns {string} the path, or an empty string when the engine published none
 */
function itemPath(item) {
  return typeof item.path === 'string' && item.path !== '' ? humanise(item.path) : '';
}

/**
 * What one refused item is called, with the name the person sees rather than an engine marker.
 *
 * @param {Record<string, any>} item one refusal from `migrationView`
 * @returns {string} the name
 */
function itemName(item) {
  return displayText(item.name);
}

/**
 * The engine's sentence for a refusal that is not about a duplicated name: a bad trigger, an
 * unwritable definition. Nothing here invents a fix the engine did not name.
 *
 * @param {Record<string, any>} item one refusal from `migrationView`
 * @returns {string} the sentence
 */
function otherSentence(item) {
  const sentence = loadErrorSentence({ path: item.path, message: item.message });
  return sentence ?? `The extension refused it when it loaded it: ${humanise(item.message)}.`;
}
</script>

<template>
  <section class="fd-stack" data-testid="migration">
    <div class="fd-row fd-row-wrap">
      <h1 class="fd-title" tabindex="-1">Migration</h1>
      <span v-if="loaded && view.total > 0" class="fd-pill fd-pill--warn" data-testid="migration-count">{{ countLabel }}</span>
    </div>

    <p class="fd-panel__sub">
      The extension refuses an automation or a scene that names a friendly name two devices carry: the name
      alone cannot say which device it means, and firing the wrong light at night is worse than firing none.
      Everything refused is listed here, grouped by the name that caused it.
    </p>

    <div v-if="!loaded" class="fd-empty" data-testid="migration-state">
      The console has not read the automations and scenes yet. This screen lists every refusal once it has.
    </div>

    <template v-else>
      <div
        v-if="view.total === 0"
        class="fd-empty"
        data-testid="migration-empty"
      >{{ view.summary }}</div>

      <template v-else>
        <p class="fd-note" data-testid="migration-summary">{{ view.summary }}</p>

        <!-- The id is the group's position, never the duplicated name: `aria-labelledby` is a
             space-separated list of ids, so a name with a space ("Küche & Flur (Licht)") would
             split into several ids that do not exist and leave the section unnamed. -->
        <section
          v-for="(group, index) in view.groups"
          :key="group.name"
          class="fd-card fd-stack fd-stack--tight"
          :aria-labelledby="`migration-name-${index}`"
          data-testid="migration-group"
        >
          <div class="fd-row fd-row-wrap">
            <h2 :id="`migration-name-${index}`" class="fd-subtitle">“{{ displayText(group.name) }}”</h2>
            <span class="fd-pill fd-pill--warn">{{ group.candidates.length }} devices share this name</span>
          </div>

          <!-- The two devices the name picks out. The address is the alternative the fix names, so
               it is shown beside the model rather than left for the person to look up. -->
          <ul class="fd-stack fd-stack--tight fd-migration-list" role="list" data-testid="migration-candidates">
            <li v-for="candidate in group.candidates" :key="candidate.address" class="fd-row fd-row-wrap">
              <span class="fd-mono fd-migration-address">{{ displayText(candidate.address) }}</span>
              <span v-if="candidate.model" class="fd-muted">{{ displayText(candidate.model) }}</span>
            </li>
          </ul>

          <p class="fd-note">
            Rename one of these devices in Zigbee2MQTT so the name is unique again, or change the rule to
            name one of them by its address instead. A rename releases every rule under this name at once.
          </p>

          <ul class="fd-stack fd-migration-list fd-migration-items" role="list">
            <li v-for="item in group.items" :key="`${item.kind}:${item.name}`" class="fd-stack fd-stack--tight" data-testid="migration-item">
              <div class="fd-row fd-row-wrap">
                <span class="fd-tag">{{ KIND_LABELS[item.kind] }}</span>
                <span class="fd-migration-name">{{ itemName(item) }}</span>
              </div>
              <!-- The path sits on its own line: at 390 px it used to wrap away from its own name
                   and read as part of the row above. -->
              <span v-if="itemPath(item)" class="fd-mono fd-muted">in {{ itemPath(item) }}</span>
            </li>
          </ul>
        </section>

        <section v-if="view.other.length > 0" class="fd-panel" aria-labelledby="migration-other-title">
          <div class="fd-panel__head">
            <div>
              <h2 id="migration-other-title" class="fd-panel__title">Refused for another reason</h2>
              <p class="fd-panel__sub">
                These were refused for something other than a shared name. The extension’s own sentence says what,
                and no fix is invented here.
              </p>
            </div>
          </div>
          <ul class="fd-stack fd-stack--tight fd-migration-list" role="list">
            <li v-for="item in view.other" :key="`${item.kind}:${item.name}`" class="fd-card fd-stack fd-stack--tight" data-testid="migration-other">
              <div class="fd-row fd-row-wrap">
                <span class="fd-tag">{{ KIND_LABELS[item.kind] }}</span>
                <span class="fd-migration-name">{{ itemName(item) }}</span>
              </div>
              <p class="fd-note">{{ otherSentence(item) }}</p>
            </li>
          </ul>
        </section>
      </template>
    </template>
  </section>
</template>

<style>
/* A name and an address are the two long things on this screen, and both wrap rather than widening
   the card: a 390 px phone shows the whole address, not its first half. */
.fd-migration-list {
  list-style: none;
  margin: 0;
  padding: 0;
}

/* One refused rule per block, separated by a rule rather than by gap alone: at phone width the
   shell collapses a stack's gap, and two refusals with only whitespace between them read as one. */
.fd-migration-items > li + li {
  border-top: var(--fd-bw) solid var(--fd-line);
  padding-top: var(--fd-3);
}

.fd-migration-address,
.fd-migration-name {
  overflow-wrap: anywhere;
}

.fd-migration-name {
  font-weight: 600;
}
</style>
