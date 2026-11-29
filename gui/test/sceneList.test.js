import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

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
    SceneList: (await server.ssrLoadModule('/src/components/SceneList.vue')).default,
    describeEntry: (await server.ssrLoadModule('/src/components/SceneList.vue')).describeEntry,
    sceneEntryPayload: (await server.ssrLoadModule('/src/components/SceneList.vue')).sceneEntryPayload,
    sceneButtonLabel: (await server.ssrLoadModule('/src/components/SceneList.vue')).sceneButtonLabel,
    sceneRemoveRequest: (await server.ssrLoadModule('/src/components/SceneList.vue')).sceneRemoveRequest,
    sceneWriteErrorSentence: (await server.ssrLoadModule('/src/components/SceneList.vue')).sceneWriteErrorSentence,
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

/**
 * The markup of a scene's Run row, so an assertion is scoped to what is announced rather than the
 * whole page.
 *
 * @param {string} html rendered page markup
 * @returns {string} the row's markup, or an empty string when no row was rendered
 */
function runRow(html) {
  const start = html.indexOf('data-testid="scene-run"');
  if (start === -1) return '';
  const open = html.lastIndexOf('<', start);
  // The run row holds spans only, so its first closing div is its own; the card's evidence lines
  // below it are a different element and must not be read as part of the announcement.
  const end = html.indexOf('</div>', start);
  return html.slice(open, end === -1 ? undefined : end);
}

describe('SceneList', () => {
  it('never shows a loading line above scenes the shell already supplies (M1)', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'], listState: 'loading' });
    assert.doesNotMatch(html, /Loading scenes/);
    assert.match(html, /evening/);
  });

  it('holds a scene card in a loading shape until its entries arrive (M2)', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'], listState: 'ready' });
    assert.match(html, /Loading entries/);
    assert.doesNotMatch(html, />Run</);
    assert.doesNotMatch(html, />Edit</);
    assert.doesNotMatch(html, />Remove</);
  });

  it('reads a scene entry in words, never as JSON', () => {
    const described = components.describeEntry({ entity: 'living_floor_lamp', payload: { brightness: 180 } });
    assert.equal(described.identifier, 'living_floor_lamp');
    assert.equal(described.parts.map((part) => `${part.key} ${part.value}`.trim()).join(' · '), 'brightness 180');
  });

  it('names a preset payload instead of dropping it', () => {
    const described = components.describeEntry({ entity: 'living_floor_lamp', payload: 'turn_on' });
    assert.equal(described.parts[0].value, 'turn on');
  });

  // W15: a preset payload is itself a sentence about the action, and the preset prefix said it a
  // second time — `kitchen_strip · turn off · action turn off`. The action form stays, because it
  // is what tells a command entry apart from one that sends a state.
  it('says a preset payload once, never `turn off · action turn off`', () => {
    const described = components.describeEntry({ entity: 'kitchen_strip', payload: 'turn_off' });
    const entryLine = [described.identifier, ...described.parts.map((part) => `${part.key} ${part.value}`.trim())].join(' · ');
    assert.equal(entryLine, 'kitchen_strip · action turn off');
    assert.doesNotMatch(entryLine, /turn off · action turn off/);
  });

  it('still reads a state payload exactly as before (positive control)', () => {
    const described = components.describeEntry({ entity: 'kitchen_strip', payload: { state: 'ON', brightness: 140 } });
    const entryLine = [described.identifier, ...described.parts.map((part) => `${part.key} ${part.value}`.trim())].join(' · ');
    assert.equal(entryLine, 'kitchen_strip · state ON · brightness 140');
  });

  it('describes a scene entry with no payload as the entity alone', () => {
    const described = components.describeEntry({ entity: 'living_floor_lamp' });
    assert.equal(described.identifier, 'living_floor_lamp');
    assert.equal(described.parts.length, 0);
  });

  // W13: an entry that names nothing a scene entry can be used to render `no detail`. It is
  // described as what it is, in the same words the extension's own reason uses.
  it('describes an entry that names no entity, scene or webhook', () => {
    const described = components.describeEntry({ entries: [{ entity: 'lamp', payload: 'turn_on' }] });
    assert.equal(described.identifier, '');
    assert.equal(described.parts[0].value, 'neither an entity, a scene nor a webhook');
  });

  // W13: a blank `entity:` or `scene:` key is null, and a blank list item is no entry at all. Each
  // names nothing and must read that way instead of as a payload with no name.
  it('describes a blank entity, a blank scene and a blank entry as naming nothing', () => {
    for (const entry of [{ entity: null }, { scene: null }, { webhook: null }, null]) {
      const described = components.describeEntry(entry);
      assert.equal(described.identifier, '');
      assert.equal(described.parts[0].value, 'neither an entity, a scene nor a webhook');
    }
  });

  // F2: the editor can set a log level on a device entry, so the card says it too; otherwise a
  // person could not see the fourth kind of entry a scene holds.
  it('names a device entry’s log level and delayed turn-off (F2)', () => {
    const described = components.describeEntry({ entity: 'lamp_hall', payload: 'turn_on', turn_off_after: 30, logger: 'warning' });
    assert.equal(described.identifier, 'lamp_hall');
    assert.deepEqual(
      described.parts.filter((part) => part.key === 'turn off after' || part.key === 'log level'),
      [
        { key: 'turn off after', value: '30 s' },
        { key: 'log level', value: 'warning' },
      ],
    );
  });

  // A webhook entry names no device, but it is a runnable scene entry, so the card must describe
  // it as one instead of calling it a blank.
  it('describes a webhook scene entry as a webhook', () => {
    const described = components.describeEntry({ webhook: 'http://homeassistant.local:8123/api/webhook/abc123' });
    assert.equal(described.identifier, 'homeassistant.local:8123/api/webhook/…');
    assert.equal(described.parts.some((part) => part.value === 'neither an entity, a scene nor a webhook'), false);
  });

  it('says the extension has not published anything yet (list-state waiting)', async () => {
    const html = await render(components.SceneList, { scenes: [], listState: 'waiting' });
    assert.match(html, /The automations extension has not published on zigbee2mqtt\/automations yet\./);
    assert.doesNotMatch(html, /No scene in scenes\.yaml yet/);
  });

  it('shows a stale copy as last known, and still shows it (list-state stale)', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'], listState: 'stale' });
    assert.match(html, /The console has not heard from zigbee2mqtt\/automations since its connection dropped\. Last known\./);
    assert.match(html, /evening/);
  });

  it('says it is loading only while there is nothing to show (list-state loading)', async () => {
    const html = await render(components.SceneList, { scenes: [], listState: 'loading' });
    assert.match(html, /Loading scenes/);
    assert.doesNotMatch(html, /No scene in scenes\.yaml yet/);
  });

  it('says the console is not connected (list-state offline)', async () => {
    const html = await render(components.SceneList, { scenes: [], listState: 'offline' });
    assert.match(html, /not connected to the broker/);
  });

  it('says scenes.yaml has no scene yet (list-state empty)', async () => {
    const html = await render(components.SceneList, { scenes: [], listState: 'empty' });
    assert.match(html, /No scene in scenes\.yaml yet/);
  });

  it('renders the scenes without a page-level message (list-state ready)', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'], listState: 'ready' });
    assert.doesNotMatch(html, /data-testid="scene-list-state"/);
    assert.match(html, /evening/);
  });

  it('names both dialogs it can open (FIX-30)', async () => {
    const html = await render(components.SceneList, { scenes: [] });
    assert.match(html, />New scene</);
  });

  // WP-10 section 4.2: the scene editor asked a person to type a payload as free text while the
  // automation editor offered a select. One product, one control.
  it('offers the payload as a select of the three presets and an object (WP-10)', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      draft: { name: 'evening', original: 'evening', rows: [{ entity: 'lamp_hall', payload: { preset: 'turn_on', json: '' } }] },
    });
    assert.match(html, /<select[^>]*class="fd-select"/);
    for (const preset of ['turn_on', 'turn_off', 'toggle', 'object']) {
      assert.match(html, new RegExp(`<option value="${preset}"`));
    }
    assert.doesNotMatch(html, /<textarea/);
  });

  it('shows a JSON textarea only for the object payload (WP-10)', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      draft: {
        name: 'evening',
        original: 'evening',
        rows: [{ entity: 'lamp_hall', payload: { preset: 'object', json: '{\n  "brightness": 180\n}' } }],
      },
    });
    assert.match(html, /<textarea[^>]*fd-input--mono/);
    assert.match(html, /brightness/);
  });

  // F2: the engine accepts three shapes of scene entry, and a device entry can also carry a delayed
  // turn-off and a log level. The editor can author all of them, so no entry is dropped on a save
  // and there is no "this editor cannot do that" sentence left to mislead anyone.
  it('offers every kind of entry the engine accepts (F2)', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening', 'Movie night'],
      draft: { name: 'evening', original: 'evening', rows: [{ entity: 'lamp_hall', payload: { preset: 'turn_on', json: '' } }] },
    });
    for (const kind of ['Device', 'Scene', 'Webhook']) {
      assert.match(html, new RegExp(`>${kind}</option>`));
    }
    assert.match(html, /turn off after \(s\)/);
    assert.match(html, /log level/);
    assert.doesNotMatch(html, /data-testid="scene-editor-limits"/);
  });

  it('opens a nested scene and a webhook on their own shape (F2)', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening', 'Movie night'],
      draft: {
        name: 'evening',
        original: 'evening',
        rows: [
          { kind: 'scene', scene: 'Movie night', entity: '', payload: { preset: 'turn_on', json: '' } },
          { kind: 'webhook', webhook: 'https://example.test/hook', method: 'POST', timeout: '', entity: '', payload: { preset: 'turn_on', json: '' } },
        ],
      },
    });
    assert.match(html, /<option value="Movie night" selected>Movie night<\/option>/);
    assert.match(html, /value="https:\/\/example\.test\/hook"/);
    assert.doesNotMatch(html, /data-testid="entity-manual" value="lamp_hall"/);
  });

  it('says why a scene cannot be renamed instead of only disabling the field (WP-10)', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      draft: { name: 'evening', original: 'evening', rows: [{ entity: 'lamp_hall', payload: { preset: 'turn_on', json: '' } }] },
    });
    assert.match(html, /<input[^>]*disabled/);
    assert.match(html, /renaming means creating a new scene and repointing every/);
  });

  it('leaves the name editable, with no rename note, on a new scene (WP-10)', async () => {
    const html = await render(components.SceneList, {
      scenes: [],
      draft: { name: '', original: '', rows: [{ entity: '', payload: { preset: 'turn_on', json: '' } }] },
    });
    assert.doesNotMatch(html, /renaming means creating a new scene/);
    assert.doesNotMatch(html, /<input[^>]*disabled/);
  });

  // F5: entries run in the order shown and there is no reorder control, so the editor says so
  // rather than leaving a person hunting for a button that does not exist.
  it('says entries run in the order shown and cannot be reordered (F5)', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      draft: {
        name: 'evening',
        original: 'evening',
        rows: [
          { entity: 'lamp_hall', payload: { preset: 'turn_on', json: '' } },
          { entity: 'lamp_kitchen', payload: { preset: 'turn_on', json: '' } },
        ],
      },
    });
    assert.match(html, /Entries run in the order shown; this editor cannot reorder them\./);
  });

  it('does not show the reorder note for a scene with a single entry (F5)', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      draft: { name: 'evening', original: 'evening', rows: [{ entity: 'lamp_hall', payload: { preset: 'turn_on', json: '' } }] },
    });
    assert.doesNotMatch(html, /cannot reorder/);
  });

  // W10b: a removed scene does not make the automations that run it fail. The action is skipped,
  // an error is recorded, and the rest of each automation still runs — so the dialog says that.
  it('says a removed scene skips one action and leaves the rest of the automation running (W10b)', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'], confirmName: 'evening' });
    assert.match(html, /This removes the scene from scenes\.yaml\. Automations that run it will skip that action and record an error; the rest of each automation still runs\./);
    assert.doesNotMatch(html, /Automations that run it will then fail\./);
  });

  it('still names the file the removal writes, and offers both buttons (positive control)', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'], confirmName: 'evening' });
    assert.match(html, /Remove “evening”\?/);
    assert.match(html, /scenes\.yaml/);
    assert.match(html, />Cancel<\/button>/);
    assert.match(html, />Remove<\/button>/);
  });

  it('saves a preset as its name and an object as the JSON the box holds (WP-10)', () => {
    assert.equal(components.sceneEntryPayload({ preset: 'toggle', json: '' }), 'toggle');
    assert.deepEqual(components.sceneEntryPayload({ preset: 'object', json: '{"brightness": 180}' }), { brightness: 180 });
    assert.throws(() => components.sceneEntryPayload({ preset: 'object', json: '{' }), SyntaxError);
  });

  it('labels the editor button Save, the same verb as the automation editor (WP-10)', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      draft: { name: 'evening', original: 'evening', rows: [{ entity: 'lamp_hall', payload: { preset: 'turn_on', json: '' } }] },
    });
    assert.match(html, />Save</);
    assert.doesNotMatch(html, /Validate and save/);
  });
});

describe('SceneList — the Run answer is spoken (W2-08)', () => {
  // The Run answer is what the person pressed the button for, so the row is its own live region;
  // the card around it also holds the name and the entry list, which must not be read out again.
  it('announces the scene Run result', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      runResult: { name: 'evening', result: { ran: true, actions: [{ entity: 'lamp_hall', payload: 'toggle' }] } },
    });
    const at = html.indexOf('data-testid="scene-run"');
    assert.notEqual(at, -1, 'the run row is rendered');
    const tag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
    assert.match(tag, /role="status"/);
    assert.match(html, /ran[\s\S]*?1 action sent/);
  });

  it('says nothing ran when the conditions did not pass', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      runResult: { name: 'evening', result: { ran: false, actions: [] } },
    });
    assert.match(html, /nothing ran[\s\S]*?0 actions sent/);
  });

  // W12: a scene whose every entry was skipped sent nothing and used to say only that. The reason
  // the extension records for the scene is announced with the outcome, from the summary it
  // republished after the run.
  it('announces the reason a scene run sent nothing', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      runResult: { name: 'evening', result: { ran: false, actions: [] }, before: { last_run: { at: '2026-11-18T09:59:00.000Z' } } },
      sceneSummaries: [
        {
          name: 'evening',
          last_run: { at: '2026-11-18T10:00:00.000Z', outcome: 'nothing_to_do' },
          last_error: { at: '2026-11-18T10:00:00.000Z', kind: 'error', message: 'action[0] #desk# not found, so this action was skipped' },
        },
      ],
    });
    const row = runRow(html);
    assert.match(row, /nothing ran/);
    assert.match(row, /Action 1 “desk” not found, so this action was skipped/);
  });

  // W13: the run carries every entry it skipped, so a scene with two removed devices names both
  // rather than the last one the single record kept.
  it('announces every skipped entry, not only the last', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      runResult: {
        name: 'evening',
        result: {
          ran: false,
          actions: [],
          skipped: [
            { index: 0, message: 'action[0] #lamp_hall# not found, so this action was skipped' },
            { index: 1, message: 'action[1] #desk# not found, so this action was skipped' },
          ],
        },
      },
    });
    const row = runRow(html);
    assert.match(row, /Action 1 “lamp hall” not found, so this action was skipped/);
    assert.match(row, /Action 2 “desk” not found, so this action was skipped/);
  });

  // The positive control: a scene run that executes announces only its outcome, even with an older
  // record still published. The engine never clears a record, so the one on screen belongs to a run
  // this one has since followed and must not be read out as its reason.
  it('announces only the outcome of a scene run that executed', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      runResult: {
        name: 'evening',
        result: { ran: true, actions: [{ entity: 'lamp_hall', payload: 'toggle' }] },
        before: { last_run: { at: '2026-11-18T09:00:00.000Z' }, last_error: { at: '2026-11-18T09:00:00.000Z' } },
      },
      sceneSummaries: [
        {
          name: 'evening',
          last_run: { at: '2026-11-18T10:00:00.000Z', outcome: 'ran' },
          last_error: { at: '2026-11-18T09:00:00.000Z', kind: 'error', message: 'action[0] #desk# not found, so this action was skipped' },
        },
      ],
    });
    const row = runRow(html);
    assert.match(row, /ran/);
    assert.match(row, /1 action sent/);
    assert.doesNotMatch(row, /not found/);
  });

  // The state frame arrives after the run's own answer, so a summary that has not moved on since
  // the press is the pre-run one and its record belongs to the earlier run.
  it('does not announce a reason from the summary the page held before the press', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      runResult: {
        name: 'evening',
        result: { ran: false, actions: [] },
        before: { last_run: { at: '2026-11-18T10:00:00.000Z' }, last_error: { at: '2026-11-18T10:00:00.000Z' } },
      },
      sceneSummaries: [
        {
          name: 'evening',
          last_run: { at: '2026-11-18T10:00:00.000Z', outcome: 'nothing_to_do' },
          last_error: { at: '2026-11-18T10:00:00.000Z', kind: 'error', message: 'action[0] #desk# not found, so this action was skipped' },
        },
      ],
    });
    const row = runRow(html);
    assert.match(row, /nothing ran/);
    assert.doesNotMatch(row, /not found, so this action was skipped/);
  });

  // The same rule when the page holds a record but no run: a fire that threw before the engine
  // recorded one leaves `last_error` alone, and that record is not this press's reason.
  it('does not announce a record the page held when no run was ever recorded', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      runResult: { name: 'evening', result: { ran: true, actions: [{ entity: 'lamp_hall', payload: 'toggle' }] }, before: { last_error: { at: '2026-11-18T09:00:00.000Z' } } },
      sceneSummaries: [
        { name: 'evening', last_error: { at: '2026-11-18T09:00:00.000Z', kind: 'error', message: 'TypeError: cannot read properties of undefined' } },
      ],
    });
    const row = runRow(html);
    assert.match(row, /ran/);
    assert.doesNotMatch(row, /cannot read properties/);
  });
});

describe('SceneList — a control says which card it belongs to (W2-05)', () => {
  const TWO_ENTRIES = {
    name: 'evening',
    original: 'evening',
    rows: [
      { entity: 'lamp_hall', payload: { preset: 'turn_on', json: '' } },
      { entity: 'lamp_kitchen', payload: { preset: 'object', json: '{"brightness":40}' } },
    ],
  };

  it('names each editor control after its entry', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'], draft: TWO_ENTRIES });
    assert.match(html, /<span class="fd-label">entity<span[^>]*> for entry 2<\/span>/);
    assert.match(html, /<span class="fd-label">payload<span[^>]*> for entry 2<\/span>/);
    assert.match(html, /<span class="fd-label">payload JSON<span[^>]*> for entry 2<\/span>/);
    assert.match(html, /aria-label="Remove entry 2"/);
  });

  it('is a modal dialog whose title it is labelled by', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'], confirmName: 'evening' });
    assert.match(html, /role="dialog"/);
    assert.match(html, /aria-modal="true"/);
    assert.match(html, /aria-labelledby="fd-scene-remove-title"/);
  });
});

describe('SceneList — a caller who cannot remove is never shown the confirmation', () => {
  it('refuses the press itself, with the server’s own sentence, to a caller who may not remove', () => {
    // The decision, not a pre-supplied prop: the same call `askRemove` makes when the card's
    // Remove button is pressed. Replacing that call with a bare `{ refuse: false }` leaves the
    // dialog to open for a caller the server would refuse.
    const SERVER_SENTENCE = 'You cannot change anything from this console.';
    assert.deepEqual(
      components.sceneRemoveRequest({ canMutate: false, refusal: SERVER_SENTENCE, name: 'evening' }),
      { refusal: SERVER_SENTENCE },
    );
  });

  it('falls back to the console’s own sentence when the server sent none', () => {
    const request = components.sceneRemoveRequest({ canMutate: false, name: 'evening' });
    assert.match(request.refusal, /You cannot change anything from this console/);
    assert.equal(request.confirmation, undefined);
  });

  it('opens the confirmation, naming the scene, to a caller who may remove', () => {
    assert.deepEqual(
      components.sceneRemoveRequest({ canMutate: true, refusal: 'server sentence', name: 'evening' }),
      { confirmation: { name: 'evening' } },
    );
  });

  it('offers the confirmation while the capabilities answer is still unknown', () => {
    // An unanswered question is not a refusal: only an explicit `false` takes the control away.
    assert.deepEqual(components.sceneRemoveRequest({ name: 'evening' }), { confirmation: { name: 'evening' } });
  });

  it('withholds the dialog from a caller the server will refuse', async () => {
    // The console asked the server what this caller may do and was told no. Offering the destructive
    // confirm anyway would end in the refusal after the person had already said yes to it.
    const html = await render(components.SceneList, { scenes: ['evening'], confirmName: 'evening', canMutate: false });
    assert.doesNotMatch(html, /role="dialog"/);
    assert.doesNotMatch(html, /This removes the scene from scenes\.yaml/);
  });

  it('puts the refusal on the scene’s own card, where the person pressed', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      entriesState: 'loaded',
      canMutate: false,
      refusedRemoval: { name: 'evening', message: 'You cannot change anything from this console.' },
    });
    assert.match(html, /data-testid="remove-refusal"/);
    assert.match(html, /You cannot change anything from this console\./);
    assert.doesNotMatch(html, /role="dialog"/);
  });

  it('keeps the refusal when the capabilities answer is lost, not only when it says no', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      entriesState: 'loaded',
      refusedRemoval: { name: 'evening' },
    });
    assert.match(html, /data-testid="remove-refusal"/);
  });

  it('keeps the dialog shut while a refusal stands, even when the capabilities answer was lost', async () => {
    // The banner says the change is refused. A dialog opening beside it would be the same bug seen
    // twice: a read that failed during a restart is not an answer that allows the removal.
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      entriesState: 'loaded',
      confirmName: 'evening',
      refusedRemoval: { name: 'evening', message: 'You cannot change anything from this console.' },
    });
    assert.match(html, /data-testid="remove-refusal"/);
    assert.doesNotMatch(html, /role="dialog"/);
    assert.doesNotMatch(html, /This removes the scene from scenes\.yaml/);
  });

  it('takes the refusal away once capabilities answer that this caller may change', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      entriesState: 'loaded',
      canMutate: true,
      refusedRemoval: { name: 'evening', message: 'You cannot change anything from this console.' },
    });
    assert.doesNotMatch(html, /data-testid="remove-refusal"/);
  });

  it('shows it unchanged to a caller who may remove', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'], confirmName: 'evening', canMutate: true });
    assert.match(html, /role="dialog"/);
    assert.match(html, /This removes the scene from scenes\.yaml/);
  });

  it('shows it while the console has no answer yet, rather than taking the control away', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'], confirmName: 'evening' });
    assert.match(html, /role="dialog"/);
  });
});

describe('SceneList — accessible names never carry a bidi override (F-4)', () => {
  const HOSTILE = 'safe \u202Eevil.exe\u202C tail';

  it('passes the scene name through displayText for Run, Edit and Remove alike', () => {
    for (const verb of ['Run', 'Edit', 'Remove']) {
      const label = components.sceneButtonLabel(verb, HOSTILE);
      assert.doesNotMatch(label, /[\u202A-\u202E\u2066-\u2069]/, `${verb} label carries a bidi control`);
      assert.match(label, new RegExp(`^${verb} safe .*evil\\.exe.* tail$`));
    }
  });

  it('binds all three buttons through the helper, not a raw template string', async () => {
    const source = await (await import('node:fs/promises')).readFile(new URL('../src/components/SceneList.vue', import.meta.url), 'utf8');
    assert.doesNotMatch(source, /aria-label="`(Run|Edit|Remove) \$\{name\}`"/);
    for (const verb of ['Run', 'Edit', 'Remove']) assert.match(source, new RegExp(`sceneButtonLabel\\('${verb}', name\\)`));
  });
});

describe('SceneList — a Run is answered where the person pressed (T1)', () => {
  const RUN = { name: 'evening', result: { ran: true, actions: [{ entity: 'lamp_hall', payload: 'toggle' }] } };

  it('renders the run answer directly under the card controls, above the evidence lines', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'], entriesState: 'loaded', runResult: RUN });
    const runAt = html.indexOf('data-testid="scene-run"');
    assert.notEqual(runAt, -1, 'the answer is rendered');
    assert.ok(runAt < html.indexOf('data-testid="scene-last-run"'), 'the answer sits above the last-run line');
    assert.ok(runAt < html.indexOf('This scene has no entries.'), 'the answer sits above the entries block');
  });

  it('shows a refusal on the card, as an alert, instead of only in the page banner', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      entriesState: 'loaded',
      runFailure: { name: 'evening', kind: 'refusal', message: 'Nothing ran. You cannot change anything from this console.' },
    });
    const at = html.indexOf('data-testid="scene-run-failure"');
    assert.notEqual(at, -1, 'the refusal is rendered on the card');
    const tag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
    assert.match(tag, /role="alert"/);
    assert.match(html, /Nothing ran\. You cannot change anything from this console\./);
    assert.doesNotMatch(html, /data-testid="scene-run"/, 'a refused run never claims an outcome');
  });

  it('shows a failed run on the card, as an alert', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      entriesState: 'loaded',
      runFailure: { name: 'evening', kind: 'failure', message: 'The run did not go through: the extension did not answer.' },
    });
    const at = html.indexOf('data-testid="scene-run-failure"');
    assert.notEqual(at, -1);
    const tag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
    assert.match(tag, /role="alert"/);
    assert.match(html, /The run did not go through: the extension did not answer\./);
  });

  it('shows the refusal on the scene it belongs to only', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening', 'morning'],
      entriesState: 'loaded',
      runFailure: { name: 'morning', kind: 'refusal', message: 'Nothing ran.' },
    });
    const cards = html.split('data-testid="scene-card"').slice(1);
    assert.equal(cards.length, 2);
    assert.doesNotMatch(cards[0], /scene-run-failure/);
    assert.match(cards[1], /scene-run-failure/);
  });
});

// T5: the boundary is deliberate, and the silence about it was the defect. One sentence, on the
// surface, above the cards, on every state of the page.
describe('the scenes page says where devices are switched (T5)', () => {
  const SENTENCE = 'Devices are switched in Home Assistant, not in this console; this page only sets up scenes.';

  it('carries the sentence in every list state, not behind a disclosure', async () => {
    for (const props of [
      { scenes: [], listState: 'offline' },
      { scenes: [], listState: 'waiting' },
      { scenes: [], listState: 'empty' },
      { scenes: ['evening'], listState: 'ready' },
    ]) {
      const html = await render(components.SceneList, props);
      assert.match(html, /data-testid="console-boundary"/);
      assert.match(html, new RegExp(SENTENCE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.doesNotMatch(html, /<details/);
    }
  });

  it('places it above the scene cards', async () => {
    const html = await render(components.SceneList, { scenes: ['evening'], listState: 'ready' });
    assert.ok(html.indexOf('console-boundary') < html.indexOf('data-testid="scene-card"'));
  });
});

describe('SceneList — the card keeps the run evidence the toast cannot', () => {
  const NOW = Date.parse('2026-11-17T12:00:00.000Z');

  it('renders the published last run and last error on the card, after the toast is gone', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      now: NOW,
      entriesState: 'loaded',
      sceneSummaries: [
        {
          name: 'evening',
          last_run: { at: '2026-11-17T11:00:00.000Z', outcome: 'ran' },
          last_error: { at: '2026-11-17T11:30:00.000Z', message: 'device #lamp# did not answer' },
        },
      ],
    });
    // The run line uses the same relative wording as the automation rows.
    assert.match(html, /data-testid="scene-last-run"/);
    assert.match(html, /1 h ago · ran/);
    // The record is rendered with its class and sentence, not dropped when the toast cleared.
    assert.match(html, /data-testid="scene-last-error"/);
    assert.match(html, /Last error/);
    assert.match(html, /did not answer/);
  });

  it('says "never run" for a scene the extension has no run for, rather than an em dash', async () => {
    const html = await render(components.SceneList, {
      scenes: ['evening'],
      now: NOW,
      entriesState: 'loaded',
      sceneSummaries: [{ name: 'evening' }],
    });
    assert.match(html, /data-testid="scene-last-run"/);
    assert.match(html, /never run/);
    assert.doesNotMatch(html, /data-testid="scene-last-error"/);
  });
});

// F8: a hand edit in scenes.yaml is the file's version. A write refused because the file moved must
// reach the person as a sentence saying so, not as the engine's file-and-button wording.
describe('SceneList — a write refused because the file moved', () => {
  it('says scenes.yaml changed underneath the console and that nothing was written', () => {
    const sentence = components.sceneWriteErrorSentence('scenes.yaml changed since it was read; press Reload and try again');
    assert.match(sentence, /scenes\.yaml changed underneath this console/);
    assert.match(sentence, /Reload/);
    assert.match(sentence, /nothing was written/);
  });

  it('leaves every other refusal in the engine’s own words', () => {
    const message = 'entry 1 entity #lamp# not found';
    assert.equal(components.sceneWriteErrorSentence(message), message);
  });
});
