import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { TRIGGER_FIELDS, fieldsForRow, rowsChanged } from '../src/definitionModel.js';
import { seedEditor } from '../src/editorState.js';
import { escapeIntent } from '../src/dialogFocus.js';

// The console's screens are rendered through Vite's own pipeline and Vue's server renderer, so
// these are the real components with their real templates — no jsdom, no second copy of the
// markup. What a server render cannot show is a click; the behaviour behind the clicks lives in
// definitionModel.js and is tested there.
let server;
let components;

before(async () => {
  // api.js resolves its request base from the document at module load; a server render needs the
  // same anchor. Nothing fetches, because onMounted does not run during a server render.
  globalThis.document = { baseURI: 'http://localhost/' };
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  components = {
    DefinitionEditor: (await server.ssrLoadModule('/src/components/DefinitionEditor.vue')).default,
  };
});

after(async () => {
  await server?.close();
});

/**
 * @param {import('vue').Component} component component to render
 * @param {Record<string, unknown>} props its props
 * @returns {Promise<string>} the rendered markup
 */
function render(component, props) {
  return renderToString(createSSRApp({ render: () => h(component, props) }));
}

const DEFINITION = {
  trigger: [{ entity: ['lamp', 'strip'], for: 30 }],
  action: [{ entity: 'lamp', payload: 'toggle' }],
};

/**
 * @param {string} html rendered markup
 * @returns {{labels: number, controls: number}} accessible-name bookkeeping
 */
function labelCoverage(html) {
  return {
    labels: (html.match(/<label[\s>]/g) ?? []).length,
    controls: (html.match(/<(input|select|textarea)[\s>]/g) ?? []).length,
  };
}

describe('DefinitionEditor', () => {
  it('shows an entity array as one comma-separated list (FIX-03)', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: DEFINITION });
    assert.match(html, /value="lamp, strip"/);
  });

  it('offers latitude, longitude and elevation as number inputs (FIX-10)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ time: 'sunset', latitude: 52.5, longitude: 13.4 }], action: [{ entity: 'lamp', payload: 'toggle' }] },
    });
    assert.match(html, /type="number"[^>]*value="52\.5"|value="52\.5"[^>]*type="number"/);
    assert.match(html, /Latitude/);
    assert.match(html, /Elevation/);
  });

  it('offers the scenes.yaml names and not z2m scenes (FIX-04)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp' }], action: [{ scene: 'evening' }] },
      sceneNames: ['evening'],
      discovery: { scenes: [{ name: 'z2m-scene' }], devices: [] },
    });
    assert.match(html, /<option value="evening"/);
    assert.doesNotMatch(html, /z2m-scene/);
  });

  it('renders a refused save inside the dialog, as an alert (FIX-09)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: DEFINITION,
      error: 'validation failed: trigger.entity: entity not found',
    });
    const dialog = html.slice(html.indexOf('class="fd-dialog"'));
    assert.match(dialog, /role="alert"/);
    assert.match(dialog, /entity not found/);
  });

  it('disables the save button while a save is in flight (FIX-32)', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: DEFINITION, saving: true });
    assert.match(html, /<button[^>]*disabled[^>]*>Save<\/button>/);
  });

  it('is a modal dialog whose title it is labelled by (FIX-30)', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: DEFINITION });
    assert.match(html, /role="dialog"/);
    assert.match(html, /aria-modal="true"/);
    assert.match(html, /aria-labelledby="fd-editor-title"/);
    assert.match(html, /id="fd-editor-title"/);
  });

  // W2-6: Add trigger / Add condition / Add action grow the form and move nothing a screen reader
  // would hear. The region is mounted with the dialog, so the first Add changes an existing region.
  it('mounts a live region that says which row Add produced', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: DEFINITION });
    assert.match(html, /<span class="fd-sr-only" role="status" data-testid="editor-announcement">/);
  });

  it('gives every control an accessible name (FIX-30)', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: DEFINITION });
    const { labels, controls } = labelCoverage(html);
    assert.ok(controls > 0);
    assert.ok(labels >= controls, `${labels} labels for ${controls} controls`);
  });

  it('opens in create mode with an editable name (FIX-29)', async () => {
    const html = await render(components.DefinitionEditor, { name: '', definition: { trigger: [{}], action: [{}] } });
    assert.match(html, /New automation/);
    assert.doesNotMatch(html, /<input[^>]*value="[^"]+"[^>]*disabled/);
  });

  it('seeds the name field from the suggested copy name in create mode', async () => {
    const html = await render(components.DefinitionEditor, {
      name: '',
      initialName: 'Evening copy 2',
      definition: { trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] },
    });
    assert.match(html, /<input[^>]*value="Evening copy 2"/);
    assert.doesNotMatch(html, /value="Evening copy 2"[^>]*disabled/, 'the suggestion is editable');
  });

  it('ignores the suggestion in edit mode, where the name is read-only', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', initialName: 'suggested', definition: DEFINITION });
    assert.match(html, /<span class="fd-label">Name<\/span><input class="fd-input" value="x" disabled>/);
    assert.doesNotMatch(html, /value="suggested"/);
  });

  // A disabled field with no reason reads as a control that is broken. The note says why the name
  // cannot change here and names the path that does work, so the field is never a dead end.
  it('says why the name cannot change in edit mode, and what to do instead', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: DEFINITION });
    assert.match(html, /data-testid="automation-rename-note"/);
    assert.match(html, /name cannot change here: a rename is a new automation/);
    assert.match(html, /Duplicate it, name the copy, then remove this one\./);
  });

  it('leaves the note out in create mode, where the name is the field to fill', async () => {
    const html = await render(components.DefinitionEditor, { name: '', definition: { trigger: [{}], action: [{}] } });
    assert.doesNotMatch(html, /data-testid="automation-rename-note"/);
  });
});

describe('DefinitionEditor — only the fields that matter (WP-07)', () => {
  const LAMP = [{ entity: 'lamp', payload: 'toggle' }];

  it('shows an event trigger its own fields and not the sun coordinates', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp', state: 'ON' }], action: LAMP },
    });
    assert.match(html, /<span class="fd-label">Entity/);
    assert.match(html, /<span class="fd-label">Is/);
    assert.doesNotMatch(html, /<span class="fd-label">Latitude/);
    assert.doesNotMatch(html, /<span class="fd-label">Time/);
  });

  it('shows a time trigger its time fields and not the event ones', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ time: '07:30' }], action: LAMP },
    });
    // The action card legitimately shows Entity, so the trigger card is what is inspected.
    const triggerCard = html.slice(html.indexOf('Trigger 1'), html.indexOf('Conditions'));
    assert.match(triggerCard, /<span class="fd-label">Time/);
    assert.doesNotMatch(triggerCard, /<span class="fd-label">Attribute/);
    assert.doesNotMatch(triggerCard, /<span class="fd-label">Entity/);
  });

  it('states the accepted clock format in the Time field (W3 defect 1)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ time: '07:30' }], action: LAMP },
    });
    assert.match(html, /placeholder="07:30 or 07:30:00"/);
  });

  it('states the accepted clock format in the condition clock fields too (W3 fix 2)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp' }], condition: [{ after: '20:00', before: '23:00' }], action: LAMP },
    });
    const conditionCard = html.slice(html.indexOf('Condition 1'), html.indexOf('Actions'));
    assert.equal((conditionCard.match(/placeholder="07:30 or 07:30:00"/g) ?? []).length, 2);
  });

  it('names both halves of a between field', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp' }], condition: [{ between: '20:00-08:00' }], action: LAMP },
    });
    assert.match(html, /placeholder="20:00-08:00 or 20:00:00-08:00:00"/);
  });

  // F1: the engine has accepted a sun condition since wave 1, and the editor had no shape for it.
  it('offers Sun as a condition kind (F1)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp' }], condition: [{ entity: 'lamp', state: 'ON' }], action: LAMP },
    });
    const conditionCard = html.slice(html.indexOf('Condition 1'), html.indexOf('Actions'));
    assert.match(conditionCard, /<option value="sun">Sun<\/option>/);
  });

  it('renders a sun condition as sun controls, not as a Device or Time card (F1)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: {
        trigger: [{ time: 'sunset', latitude: 52.5, longitude: 13.4 }],
        condition: [{ sun: 'sunset', offset: -30, after: false }],
        action: LAMP,
      },
    });
    const conditionCard = html.slice(html.indexOf('Condition 1'), html.indexOf('Actions'));
    // A server render puts the chosen value on the <select>, not on an <option>.
    assert.match(conditionCard, /<select class="fd-select" value="sun">/);
    // The sun event is a select of the two values the engine accepts, with the stored one chosen.
    assert.match(conditionCard, /<select class="fd-select" value="sunset">/);
    assert.match(conditionCard, /<option value="sunrise">Sunrise<\/option>/);
    // `after: false` reads as Before, and the offset keeps its sign.
    assert.match(conditionCard, /<select class="fd-select" value="false">/);
    assert.match(conditionCard, /value="-30"/);
    assert.match(conditionCard, /data-testid="sun-condition-help"/);
    // The sun keys are fields now, so the card no longer calls them keys kept as written.
    assert.doesNotMatch(conditionCard, /Kept as written/);
  });

  it('keeps a time condition’s After as a clock field (F1)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp' }], condition: [{ after: '20:00' }], action: LAMP },
    });
    const conditionCard = html.slice(html.indexOf('Condition 1'), html.indexOf('Actions'));
    assert.match(conditionCard, /placeholder="07:30 or 07:30:00"/);
    assert.doesNotMatch(conditionCard, /data-testid="sun-condition-help"/);
  });

  it('says the automation itself keeps keys with no field (W3 fix 2)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp' }], action: LAMP, description: 'why this exists' },
    });
    assert.match(html, /data-testid="kept-keys-automation"/);
    assert.match(html, /Kept as written: description/);
  });

  it('refuses to open a form it cannot save for a name of only whitespace (W3 fix 2)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: '   ',
      definition: { trigger: [{ entity: 'lamp' }], action: LAMP },
    });
    assert.match(html, /data-testid="unnameable"/);
    assert.match(html, /automations\.yaml/);
    // No Save button, and no form behind it.
    assert.doesNotMatch(html, /fd-btn--primary/);
    assert.doesNotMatch(html, /Add trigger/);
  });

  it('still offers the form for a name that has visible characters', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'Hallway',
      definition: { trigger: [{ entity: 'lamp' }], action: LAMP },
    });
    assert.doesNotMatch(html, /data-testid="unnameable"/);
    assert.match(html, /Add trigger/);
    assert.match(html, /fd-btn--primary/);
  });

  it('says which keys the editor keeps without a field of their own (W3 defect 4)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp', description: 'kept', foo: { bar: 1 } }], action: LAMP },
    });
    assert.match(html, /Kept as written: description, foo/);
  });

  it('gives a sun trigger a select of the sun values, not a text box', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ time: 'dusk', latitude: 52.5, longitude: 13.4 }], action: LAMP },
    });
    assert.match(html, /<option value="dusk">Dusk<\/option>/);
    assert.match(html, /<option value="goldenHour">Golden hour<\/option>/);
    assert.match(html, /<select class="fd-select" value="dusk"/);
    assert.match(html, /<span class="fd-label">Time<span[^>]*> for trigger 1<\/span><\/span><select/);
  });

  it('offers a reveal control on every card', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp' }], condition: [{ entity: 'lamp', state: 'ON' }], action: LAMP },
    });
    const reveals = html.match(/Show all fields/g) ?? [];
    assert.equal(reveals.length, 3);
  });

  it('renders the union when the reveal is on', async () => {
    // The reveal is component state, so it is exercised through the model the template reads.
    const keys = fieldsForRow({ fields: {}, kind: 'event', showAll: true }, 'trigger').map((field) => field.key);
    assert.deepEqual(keys, TRIGGER_FIELDS.map((field) => field.key));
    assert.ok(keys.includes('latitude'));
  });

  it('saves with the plain word, not the schema sentence', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: { trigger: [{ entity: 'lamp' }], action: LAMP } });
    assert.match(html, />Save<\/button>/);
    assert.doesNotMatch(html, /Validate and save/);
  });

  // W10b: the engine never removes a one-shot definition. It unregisters the triggers and writes
  // automations-once.yaml; the definition stays in automations.yaml, shown as spent. The label said
  // the opposite, so it promises the behaviour the engine actually has.
  it('promises a stop, not a removal, on the execute-once checkbox (W10b)', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp' }], action: LAMP, execute_once: true },
    });
    assert.match(html, /Run once, then stop until re-armed/);
    assert.doesNotMatch(html, /remove itself/);
  });

  it('keeps the execute-once checkbox working, and unchecked when the definition is not one-shot (positive control)', async () => {
    const off = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp' }], action: LAMP },
    });
    assert.match(off, /<input[^>]*class="fd-check"[^>]*> Run once, then stop until re-armed/);
    assert.doesNotMatch(off, /<input[^>]*checked[^>]*> Run once/);
    const on = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp' }], action: LAMP, execute_once: true },
    });
    assert.match(on, /<input[^>]*checked[^>]*class="fd-check"[^>]*> Run once, then stop until re-armed/);
  });

  it('uses the shared checkbox class for its checkboxes', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: { trigger: [{ entity: 'lamp' }], action: LAMP } });
    assert.match(html, /class="fd-check"/);
  });

  it('does not write active: the detail page owns it', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: { trigger: [{ entity: 'lamp' }], action: LAMP } });
    // One checkbox for the execute-once behaviour, one per card for the reveal, and none for
    // active — the state is stated in prose, not offered as a control.
    const boxes = html.match(/class="fd-check"/g) ?? [];
    assert.equal(boxes.length, 3);
    assert.match(html, /This automation will be active when saved\./);
    assert.doesNotMatch(html, /<span class="fd-note">Active<\/span>/, 'no bare status word sits beside the checkbox');
  });

  it('shows an existing name read-only, because a rename is not offered', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: { trigger: [{ entity: 'lamp' }], action: LAMP } });
    assert.match(html, /<span class="fd-label">Name<\/span><input class="fd-input" value="x" disabled>/);
  });

  it('keeps every control labelled', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: DEFINITION });
    const { labels, controls } = labelCoverage(html);
    assert.ok(controls > 0);
    assert.ok(labels >= controls, `${labels} labels for ${controls} controls`);
  });
});

describe('DefinitionEditor — a control says which card it belongs to (W2-03)', () => {
  // Two cards of the same kind repeat "Kind", "Remove" and "Show all fields", and two actions also
  // repeat "Payload". The visible label is the same, so the card has to be part of the name.
  const TWO_TRIGGERS = {
    trigger: [{ entity: 'lamp' }, { entity: 'strip' }],
    action: [
      { entity: 'lamp', payload: 'toggle' },
      { entity: 'strip', payload: 'toggle' },
    ],
  };

  it('names each remove button after its card', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: TWO_TRIGGERS });
    assert.match(html, /aria-label="Remove trigger 1"/);
    assert.match(html, /aria-label="Remove trigger 2"/);
    assert.match(html, /aria-label="Remove action 1"/);
    assert.match(html, /aria-label="Remove action 2"/);
  });

  it('gives every repeated field the card suffix as part of its label', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: TWO_TRIGGERS });
    assert.match(html, /<span class="fd-label">Kind<span[^>]*> for trigger 2<\/span>/);
    assert.match(html, /<span class="fd-label">Entity<span[^>]*> for action 2<\/span>/);
    assert.match(html, /<span class="fd-label">Payload<span[^>]*> for action 2<\/span>/);
    assert.match(html, /Show all fields<span[^>]*> for action 2<\/span>/);
  });
});

// The README's own shape: `trigger:` and `action:` as single objects, not lists of one. Before the
// comparison normalised the two spellings, opening such an automation and pressing Cancel without
// touching anything asked "You have unsaved changes" — and the confirm card it revealed sat below
// the fold, so Cancel read as broken.
describe('DefinitionEditor — a README-shaped definition is not dirty (W16)', () => {
  const README_SHAPE = {
    trigger: { time: '18:30:00' },
    action: { entity: 'lamp_hall', payload: 'turn_on' },
  };

  it('makes Cancel close immediately, with no confirm, on an untouched editor', () => {
    // A server render cannot click, so this asserts the decision `requestCancel` makes, from the
    // rows the editor seeds: no confirm is asked for, so the click emits `cancel` straight away.
    const rows = seedEditor(README_SHAPE);
    const changed = rowsChanged({ ...rows, source: README_SHAPE });
    assert.equal(changed, false);
    assert.equal(escapeIntent(changed), 'close');
  });

  it('renders the object form exactly as the array form', async () => {
    const objectForm = await render(components.DefinitionEditor, { name: 'x', definition: README_SHAPE });
    const listForm = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ time: '18:30:00' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] },
    });
    assert.equal(objectForm, listForm);
  });

  it('still asks before discarding a real edit to an object-form definition', () => {
    const rows = seedEditor(README_SHAPE);
    rows.actions[0].fields.entity = 'lamp_kitchen';
    assert.equal(escapeIntent(rowsChanged({ ...rows, source: README_SHAPE })), 'confirm');
  });
});

describe('DefinitionEditor — a blank trigger says what it needs (W2-01 note)', () => {
  it('tells the person to fill a criterion under the empty trigger card', async () => {
    const html = await render(components.DefinitionEditor, { name: '', definition: { trigger: [{}], action: [{}] } });
    assert.match(html, /Fill Action, Attribute or State so the trigger has something to watch\./);
  });

  it('drops the note once the trigger watches something', async () => {
    const html = await render(components.DefinitionEditor, {
      name: '',
      definition: { trigger: [{ entity: 'lamp_hall', state: 'ON' }], action: [{}] },
    });
    assert.doesNotMatch(html, /Fill Action, Attribute or State/);
  });

  it('does not ask a time or sun trigger for a criterion', async () => {
    const html = await render(components.DefinitionEditor, {
      name: '',
      definition: { trigger: [{ time: '07:30' }], action: [{}] },
    });
    assert.doesNotMatch(html, /Fill Action, Attribute or State/);
  });
});

describe('DefinitionEditor — the Behaviour block reads as prose, not as a switch', () => {
  // The only checkbox in the block is execute_once. A bare "Active" beside it read as that
  // checkbox's label, so a person assumed it turns the automation on or off.
  it('states the active status in a sentence and labels the execute-once checkbox', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] },
    });
    assert.match(html, /This automation will be active when saved\./);
    assert.doesNotMatch(html, /<span class="fd-note">Active<\/span>/);
    // The checkbox's accessible name is the run-once sentence, not the status word.
    assert.match(html, /<label class="fd-note">\s*<input[^>]*class="fd-check"[^>]*> Run once, then stop until re-armed/);
  });

  it('says an inactive automation stays inactive when saved', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { active: false, trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] },
    });
    assert.match(html, /This automation is inactive; saving keeps it inactive\./);
    assert.doesNotMatch(html, /This automation will be active when saved\./);
  });
});

describe('DefinitionEditor — a Home Assistant webhook action', () => {
  const WEBHOOK = {
    trigger: [{ time: '20:00:00' }],
    action: [
      {
        webhook: 'http://homeassistant.local:8123/api/webhook/6f1c9a2b4d8e',
        method: 'POST',
        payload: { mode: 'guest' },
        timeout: 10,
      },
    ],
  };

  it('offers the webhook kind and shows the URL the person typed', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: WEBHOOK });
    assert.match(html, /<option value="webhook">Home Assistant webhook<\/option>/);
    assert.match(html, /<span class="fd-label">Webhook URL/);
    assert.match(html, /value="http:\/\/homeassistant\.local:8123\/api\/webhook\/6f1c9a2b4d8e"/);
  });

  it('says Home Assistant owns what the webhook switches on, and that the URL is a secret', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: WEBHOOK });
    const note = html.slice(html.indexOf('data-testid="webhook-note"'));
    assert.match(note, /Home Assistant runs whatever that webhook switches on/);
    assert.match(note, /cannot see whether it did/);
    assert.match(note, /shown in full only here/);
  });

  it('offers no inverse payload and no device payload presets on a webhook card', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: WEBHOOK });
    const card = html.slice(html.indexOf('Action 1'), html.indexOf('</section>', html.indexOf('Action 1')));
    assert.doesNotMatch(card, /Payload when turning off/);
    assert.doesNotMatch(card, /<option value="turn_on">/);
    assert.match(card, /Message sent with the request \(JSON, optional\)/);
  });

  it('keeps every webhook control labelled', async () => {
    const html = await render(components.DefinitionEditor, { name: 'x', definition: WEBHOOK });
    const { labels, controls } = labelCoverage(html);
    assert.ok(controls > 0);
    assert.ok(labels >= controls, `${labels} labels for ${controls} controls`);
  });
});

describe('DefinitionEditor — the Discovery model explains the vocabulary', () => {
  // The card asks for Kind, Attribute, Action, State, Is, Above without saying that Attribute and
  // State are expose properties. The model already holds each device's properties, so the field
  // offers them and the comparison names the type it expects. Help only: the field stays free text.
  const ACTION = [{ entity: 'lamp_hall', payload: 'toggle' }];
  const DISCOVERY = {
    reachable: true,
    devices: [
      {
        friendly_name: 'motion_hall',
        supported: true,
        disabled: false,
        capabilities: { occupancy: true, temperature: true },
        properties: ['battery', 'linkquality', 'occupancy', 'temperature'],
      },
      { friendly_name: 'lamp_hall', supported: true, disabled: false, capabilities: { state: true }, properties: ['brightness', 'state'] },
    ],
    groups: [],
  };

  it('offers the picked device’s properties on the Attribute field as a datalist', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'motion_hall', attribute: 'occupancy' }], action: ACTION },
      discovery: DISCOVERY,
    });
    assert.match(html, /<datalist id="trigger-properties-0">/);
    assert.match(html, /<option value="occupancy"><\/option>/);
    assert.match(html, /list="trigger-properties-0"/);
    assert.match(html, /This device reports: battery, linkquality, occupancy, temperature\./);
  });

  it('offers the same help on a condition’s Attribute field', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'motion_hall', attribute: 'occupancy' }], condition: [{ entity: 'motion_hall', attribute: 'temperature' }], action: ACTION },
      discovery: DISCOVERY,
    });
    assert.match(html, /<datalist id="condition-properties-0">/);
    assert.match(html, /<option value="temperature"><\/option>/);
    assert.match(html, /list="condition-properties-0"/);
  });

  it('names the value type the comparison expects when the model knows it', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'motion_hall', attribute: 'occupancy', equal: true }], action: ACTION },
      discovery: DISCOVERY,
    });
    assert.match(html, /Is \(true or false\)<span class="fd-sr-only">/);
    const numeric = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'motion_hall', attribute: 'temperature', above: 21 }], action: ACTION },
      discovery: DISCOVERY,
    });
    assert.match(numeric, /Is \(a number\)<span class="fd-sr-only">/);
  });

  it('leaves the field exactly as it was when the model has no entry for the device', async () => {
    const html = await render(components.DefinitionEditor, {
      name: 'x',
      definition: { trigger: [{ entity: 'mystery', attribute: 'occupancy', equal: true }], action: ACTION },
      discovery: { reachable: true, devices: [], groups: [] },
    });
    assert.doesNotMatch(html, /<option value="occupancy"/);
    assert.doesNotMatch(html, /list="trigger-properties-0"/);
    assert.doesNotMatch(html, /This device reports:/);
    assert.doesNotMatch(html, /\(true or false\)/);
    // The typed value is still there: help is additive, never a narrowing.
    assert.match(html, /value="occupancy"/);
  });
});
