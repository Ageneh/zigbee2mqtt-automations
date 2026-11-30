import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { CONFLICT_MESSAGE, duplicateMessage, takeSaved } from '../src/saveFlow.js';
import { buildDefinition } from '../src/definitionModel.js';
import { seedEditor } from '../src/editorState.js';

// The console's screens are rendered through Vite's own pipeline and Vue's server renderer, so
// these are the real components with their real templates — no jsdom, no second copy of the
// markup. What a server render cannot show is a click, so the actions behind the buttons are driven
// through `createDetailActions`, the factory exported beside the component, at the bottom of this
// file.
let server;
let components;
let firstSave;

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
  // The page's first-save decisions are exported from the component module, because a server
  // render cannot press Save: the module object carries them beside the component.
  firstSave = await server.ssrLoadModule('/src/components/AutomationDetail.vue');
  components = {
    AutomationDetail: firstSave.default,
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

/**
 * The markup of the Run panel's live region, from its opening tag to the History panel after it.
 *
 * @param {string} html rendered page markup
 * @returns {string} the region's markup, so an assertion is scoped to what is announced
 */
function runRegion(html) {
  return html.slice(html.indexOf('data-testid="run-result"'), html.indexOf('data-testid="history-panel"'));
}

describe('AutomationDetail', () => {
  // WP-06: the pending-for card is a countdown a person reads, so it says what is happening
  // ("waiting to fire", "runs at", "countdown started") rather than naming the engine's timer.
  it('renders the pending countdown the summary publishes (FIX-31)', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'x',
      summary: { pending_for: { started: '2026-11-16T10:00:00.000Z', fires_at: '2026-11-16T10:05:00.000Z' } },
    });
    assert.match(html, /waiting to fire/);
    assert.match(html, /runs at/);
    assert.match(html, /countdown started/);
    assert.doesNotMatch(html, /for timer/);
    assert.doesNotMatch(html, /fires at/);
  });

  it('opens straight into the editor when creating (FIX-29)', async () => {
    const html = await render(components.AutomationDetail, { name: '' });
    assert.match(html, /New automation/);
    assert.match(html, /role="dialog"/);
    assert.doesNotMatch(html, /Press Test to evaluate/);
  });

  // WP-06: the definition is the page that exists to explain what an automation does, so it reads
  // as labelled rows in words. The raw JSON is the escape hatch, not the answer.
  it('renders a time trigger and three actions as labelled rows, without JSON', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Morning',
      definition: {
        trigger: [{ kind: 'time', time: '07:00' }],
        action: [
          { entity: 'light.kitchen', payload: { state: 'ON', brightness: 180 } },
          { entity: 'light.hall', payload: { state: 'ON' } },
          { scene: 'Evening' },
        ],
      },
    });
    assert.match(html, /fd-entry-label">Time</);
    assert.match(html, /fd-entry-label">Action 1</);
    assert.match(html, /fd-entry-label">Action 2</);
    assert.match(html, /fd-entry-label">Action 3</);
    assert.match(html, /light\.kitchen/);
    assert.match(html, /state ON, brightness 180/);
    assert.match(html, /Evening/);
    assert.doesNotMatch(html, /\{/);
  });

  it('reads a suncalc trigger as a sun kind, not as its raw value', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Dusk',
      definition: { trigger: [{ kind: 'suncalc', time: 'sunset' }], action: [{ scene: 'Evening' }] },
    });
    assert.match(html, /fd-entry-label">Sun</);
    assert.match(html, /at sunset/);
    assert.doesNotMatch(html, /suncalc/);
  });

  // The definition the engine stores has no `kind` on its trigger; only an event summary does.
  // The page read `kind` anyway, so a real sunset automation showed `EVENT — no detail` while the
  // list beside it said `sun`.
  it('renders a stored sunset definition as a sun event with a readable preset action', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Porch light at dusk',
      definition: {
        trigger: [{ time: 'sunset', latitude: 52.52, longitude: 13.405 }],
        action: [
          { entity: 'Kitchen lamp', payload: { state: 'ON', brightness: 80 } },
          { entity: 'Downstairs', payload: 'turn_on' },
        ],
      },
    });
    assert.match(html, /fd-entry-label">Sun</);
    assert.match(html, /at sunset/);
    assert.doesNotMatch(html, /no detail/);
    assert.match(html, /Kitchen lamp/);
    assert.match(html, /state ON, brightness 80/);
    assert.match(html, /Downstairs<\/span>/);
    assert.match(html, /action turn on/);
    assert.doesNotMatch(html, /\{/);
  });

  it('labels a stored clock-time definition as a time trigger', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Morning',
      definition: { trigger: [{ time: '07:30:00' }], action: [{ scene: 'Evening' }] },
    });
    assert.match(html, /fd-entry-label">Time</);
    assert.match(html, /at 07:30:00/);
    assert.doesNotMatch(html, /no detail/);
  });

  // WP-14.3: the history panel on this page already said "Hall motion" while the definition rows
  // above it printed the IEEE address, because the page never handed the describer the device
  // list it holds. A device discovery knows now reads as its name; an id no device claims stays
  // exactly as the engine wrote it, so nothing is invented.
  it('names a known device on the definition rows and keeps an unknown id raw (WP-14.3)', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      discovery: { devices: [{ friendly_name: 'Hall motion', ieee_address: '0x00158d0002f19c44' }] },
      definition: {
        trigger: [{ entity: '0x00158d0002f19c44', action: 'occupancy' }],
        condition: [{ entity: '0xffffffffffffffff', state: 'ON' }],
        action: [{ scene: 'Evening' }],
      },
    });
    assert.match(html, /Hall motion/);
    assert.doesNotMatch(html, /0x00158d0002f19c44/);
    assert.match(html, /0xffffffffffffffff/);
  });

  it('still exposes the raw definition behind Show JSON', async () => {    const html = await render(components.AutomationDetail, {
      name: 'Morning',
      showJson: true,
      definition: { trigger: [{ kind: 'time', time: '07:00' }], action: [{ scene: 'Evening' }] },
    });
    assert.match(html, /Hide JSON/);
    assert.match(html, /&quot;kind&quot;: &quot;time&quot;/);
  });

  // WP-06: the test panel is where a person learns why an automation would or would not fire, so
  // it speaks the same words as the definition rows above it: a kind word, humanised engine text,
  // and met / not met — never `event`, `payload_off` or `pass` / `fail`.
  it('reads the test panel in words, with met and not met', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
      testResult: {
        trigger_match: true,
        triggers: [{ index: 0, kind: 'event', detail: 'payload_off state ON' }],
        conditions: [
          { index: 0, result: true, detail: 'entity state is ON' },
          { index: 1, result: false, detail: "entity state is 'OPEN' not 'CLOSE'" },
        ],
      },
    });
    assert.match(html, /\[Event\] payload off state ON/);
    assert.match(html, /fd-pill--ok[^>]*>\s*met\s*</);
    assert.match(html, /fd-pill--warn[^>]*>\s*not met\s*</);
    assert.doesNotMatch(html, /\[event\]/);
    assert.doesNotMatch(html, /payload_off/);
    assert.doesNotMatch(html, />\s*pass\s*</);
    assert.doesNotMatch(html, />\s*fail\s*</);
  });

  // WP-06: "nothing ran" is the answer to a question the person did not ask. The panel has to say
  // why nothing ran. The response's empty action list is the same for a condition stop and for every
  // action being skipped, so the note must name the cause the engine reported, not assume conditions.
  it('names conditions only when the engine reported a condition stop', async () => {
    const definition = { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] };
    const stopped = await render(components.AutomationDetail, {
      name: 'Hall',
      definition,
      runResult: { ran: false, actions: [], conditions_failed: true },
    });
    assert.match(stopped, /nothing ran/);
    assert.match(stopped, /The conditions did not pass, so nothing ran\./);

    // No conditions in the definition, and every action skipped: the run sent nothing, but the
    // conditions were never the reason, so the note must not blame them.
    const skipped = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ scene: 'Gone' }] },
      runResult: { ran: false, actions: [] },
    });
    assert.match(skipped, /nothing ran/);
    assert.match(skipped, /Nothing was sent: every action was skipped\./);
    assert.doesNotMatch(skipped, /See Last error for which/);
    assert.doesNotMatch(skipped, /conditions did not pass/);
  });

  // W12: the page had no last-record surface at all, so the reason a run skipped its every action
  // had nowhere to appear. The card reads the published summary in the list's words: the engine's
  // own text, humanised, under the label the list already uses.
  it('shows the published skip reason in the list words', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
      summary: {
        name: 'Hall',
        active: true,
        last_run: { at: '2026-11-18T10:00:00.000Z', outcome: 'nothing_to_do' },
        last_error: { at: '2026-11-18T10:00:00.000Z', kind: 'error', message: 'action[0] #lamp_hall# not found, so this action was skipped' },
      },
      now: Date.parse('2026-11-18T10:00:05.000Z'),
    });
    assert.match(html, /data-testid="last-error"/);
    assert.match(html, /Last error/);
    assert.match(html, /Action 1/);
    assert.match(html, /“lamp hall” not found, so this action was skipped/);
    assert.doesNotMatch(html, /#lamp_hall#/, 'the record is shown as words, not as the engine log line');
  });

  // W2-1: the engine's webhook failure quotes the URL it called, and that URL is the capability the
  // console promises never to print. The page's last-error line reads the one redacting sentence.
  it('never prints a webhook URL from a failed run', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Guest mode',
      definition: { trigger: [{ entity: 'button_guest' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] },
      summary: {
        name: 'Guest mode',
        active: true,
        last_run: { at: '2026-11-18T10:00:00.000Z', outcome: 'error' },
        last_error: {
          at: '2026-11-18T10:00:00.000Z',
          kind: 'error',
          message: 'action[1] webhook failed: HTTP 500 while calling http://homeassistant.local:8123/api/webhook/guest-mode-7f3a9c1e',
        },
      },
      now: Date.parse('2026-11-18T10:00:05.000Z'),
    });
    assert.match(html, /data-testid="last-error"/);
    assert.match(html, /the webhook did not answer \(HTTP 500\)/);
    assert.doesNotMatch(html, /guest-mode-7f3a9c1e/);
    assert.doesNotMatch(html, /homeassistant\.local/);
  });

  // The record's class decides its wording, exactly as in the list: a missed trigger is a note, not
  // a failure, and the console writes its own sentence rather than reprinting the engine's log line.
  it('shows a late or missed record in the console own sentence, not as a failure', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      summary: {
        name: 'Hall',
        active: true,
        last_error: {
          at: '2026-11-18T10:00:00.000Z',
          kind: 'missed',
          message: 'trigger #08:00:00# was missed',
          trigger: { time: '08:00:00', due_at: '2026-11-18T08:00:00.000Z' },
        },
      },
      now: Date.parse('2026-11-18T10:00:05.000Z'),
    });
    assert.match(html, /data-testid="last-settle"/);
    assert.match(html, /Missed/);
    assert.match(html, /The 08:00:00 trigger did not run: it was skipped as missed\./);
    assert.doesNotMatch(html, /was missed/, 'the engine log line is not reprinted');
  });

  // An error a later run has since followed is history, not the current state: the list says so with
  // its label and withholds the critical pill, and the page must not disagree with it.
  it('marks an error a later run superseded, as the list does', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      summary: {
        name: 'Hall',
        active: true,
        last_run: { at: '2026-11-18T10:05:00.000Z', outcome: 'ran' },
        last_error: { at: '2026-11-18T10:00:00.000Z', kind: 'error', message: 'action[0] #lamp_hall# not found, so this action was skipped' },
      },
      now: Date.parse('2026-11-18T10:06:00.000Z'),
    });
    assert.match(html, /Error before the last run/);
    assert.doesNotMatch(html, /fd-pill--crit/);
  });

  // The positive control: an automation the engine has published no record for shows no card, so
  // the page is unchanged for everything that never skipped an action.
  it('shows no record card when the engine published none', async () => {
    const html = await render(components.AutomationDetail, { name: 'Hall', summary: { name: 'Hall', active: true } });
    assert.doesNotMatch(html, /data-testid="last-error"/);
    assert.doesNotMatch(html, /data-testid="last-settle"/);
  });

  // F-B: the list says a trigger fired and a condition stopped it; this page read `last_error`
  // alone, so the same rule looked here like one that had never run. The record is the list's own
  // sentence, in a live region, so a screen reader hears the rule's state change.
  it('says a trigger was stopped by a condition, in the list words and in a live region', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'gate',
      summary: {
        name: 'gate',
        active: true,
        last_blocked: { at: '2026-11-17T11:40:00.000Z', condition_index: 1 },
      },
      now: Date.parse('2026-11-17T11:45:00.000Z'),
    });
    assert.match(html, /data-testid="last-blocked"/);
    assert.match(html, /Blocked/);
    assert.match(html, /Triggered, but condition 2 did not hold, so nothing ran\./);
    assert.match(html, /role="status"/);
    assert.doesNotMatch(html, /fd-pill--crit/, 'a block is not a failure');
  });

  // The same rule the list follows: a real error outranks a block, so a rule that both failed and
  // was stopped later still shows its error here.
  it('shows the error, not the block, when the engine published both', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'gate',
      summary: {
        name: 'gate',
        active: true,
        last_error: { at: '2026-11-17T11:00:00.000Z', kind: 'error', message: 'action[0] #lamp_hall# not found, so this action was skipped' },
        last_blocked: { at: '2026-11-17T11:40:00.000Z', condition_index: 0 },
      },
      now: Date.parse('2026-11-17T11:45:00.000Z'),
    });
    assert.match(html, /data-testid="last-error"/);
    assert.doesNotMatch(html, /data-testid="last-blocked"/);
  });

  // A rule that never ran keeps reading as one that never ran: nothing the engine has not published
  // is invented on its page.
  it('invents no block for a rule that never ran', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'gate',
      summary: { name: 'gate', active: true },
      now: Date.parse('2026-11-17T11:45:00.000Z'),
    });
    assert.doesNotMatch(html, /data-testid="last-blocked"/);
    assert.doesNotMatch(html, /did not hold/);
  });

  // The card is visible, but a screen reader only hears the live region, which said nothing was sent
  // and nothing about why. The run's own record is read back there, with the outcome it belongs to.
  it('announces a skipped run with its reason in the run live region', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
      runResult: { ran: false, actions: [] },
      summary: {
        name: 'Hall',
        active: true,
        last_run: { at: '2026-11-18T10:00:00.000Z', outcome: 'nothing_to_do' },
        last_error: { at: '2026-11-18T10:00:00.000Z', kind: 'error', message: 'action[0] #lamp_hall# not found, so this action was skipped' },
      },
      now: Date.parse('2026-11-18T10:00:05.000Z'),
    });
    const region = runRegion(html);
    assert.match(region, /Nothing was sent: every action was skipped\. Action 1 “lamp hall” not found, so this action was skipped/);
  });

  // W13: the run carries every skip, so a run with two removed devices names both rather than the
  // last one the single record kept.
  it('announces every skipped action, not only the last', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: {
        trigger: [{ entity: 'lamp_hall' }],
        action: [
          { entity: 'lamp_hall', payload: 'toggle' },
          { entity: 'desk', payload: 'toggle' },
        ],
      },
      runResult: {
        ran: false,
        actions: [],
        skipped: [
          { index: 0, message: 'action[0] #lamp_hall# not found, so this action was skipped' },
          { index: 1, message: 'action[1] #desk# not found, so this action was skipped' },
        ],
      },
      now: Date.parse('2026-11-18T10:00:05.000Z'),
    });
    const region = runRegion(html);
    assert.match(
      region,
      /Nothing was sent: every action was skipped\. Action 1 “lamp hall” not found, so this action was skipped\. Action 2 “desk” not found, so this action was skipped\./,
    );
  });

  // The positive control: a run that skipped one action reads exactly as it did before the list was
  // carried, sentence and all.
  it('still reads one skipped action exactly as it did', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_kitchen', payload: 'toggle' }] },
      runResult: {
        ran: false,
        actions: [],
        skipped: [{ index: 0, message: 'action[0] #lamp_kitchen# not found, so this action was skipped' }],
      },
      now: Date.parse('2026-11-18T10:00:05.000Z'),
    });
    const region = runRegion(html);
    assert.match(region, /Nothing was sent: every action was skipped\. Action 1 “lamp kitchen” not found, so this action was skipped\./);
  });

  // A scene action counts as run before its entries do, so a run whose only action is a scene that
  // skipped every entry answers ran:true while nothing was sent. The reason still belongs to this
  // run, and the region must announce it rather than leave it to the card outside the live region.
  it('announces the reason when a run reports ran but a scene entry was skipped', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Evening',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ scene: 'Evening' }] },
      runResult: { ran: true, actions: [{ scene: 'Evening' }] },
      summary: {
        name: 'Evening',
        active: true,
        last_run: { at: '2026-11-18T10:00:00.000Z', outcome: 'ran' },
        last_error: { at: '2026-11-18T10:00:00.000Z', kind: 'error', message: 'action[0] #desk# not found, so this action was skipped' },
      },
      now: Date.parse('2026-11-18T10:00:05.000Z'),
    });
    const region = runRegion(html);
    assert.match(region, />\s*ran\s*</);
    assert.match(region, /Action 1 “desk” not found, so this action was skipped/);
  });

  // A record older than the run is not that run's reason: the engine never clears last_error, so the
  // region must not read out history as the cause of a press that has just happened.
  it('does not announce an older error as the reason a run sent nothing', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
      runResult: { ran: false, actions: [] },
      summary: {
        name: 'Hall',
        active: true,
        last_run: { at: '2026-11-18T10:05:00.000Z', outcome: 'nothing_to_do' },
        last_error: { at: '2026-11-18T10:00:00.000Z', kind: 'error', message: 'action[0] #lamp_hall# not found, so this action was skipped' },
      },
      now: Date.parse('2026-11-18T10:06:00.000Z'),
    });
    const region = runRegion(html);
    assert.match(region, /Nothing was sent: every action was skipped\./);
    assert.doesNotMatch(region, /not found, so this action was skipped/);
  });

  // The state frame arrives after the run's own answer, so the summary on screen when the answer
  // lands is still the pre-run one. A record read from it was written by the earlier run, and
  // announcing it would name the previous run's reason for a press that has just happened.
  it('does not announce a reason from the summary the page held before the press', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
      runResult: { ran: false, actions: [] },
      summaryBeforeRun: { last_run: { at: '2026-11-18T10:00:00.000Z' }, last_error: { at: '2026-11-18T10:00:00.000Z' } },
      summary: {
        name: 'Hall',
        active: true,
        last_run: { at: '2026-11-18T10:00:00.000Z', outcome: 'nothing_to_do' },
        last_error: { at: '2026-11-18T10:00:00.000Z', kind: 'error', message: 'action[0] #lamp_hall# not found, so this action was skipped' },
      },
      now: Date.parse('2026-11-18T10:00:05.000Z'),
    });
    const region = runRegion(html);
    assert.match(region, /Nothing was sent: every action was skipped\./);
    assert.doesNotMatch(region, /not found, so this action was skipped/);
  });

  // A record can exist without any run: a fire that threw before the engine recorded one leaves the
  // stack in `last_error` and nothing in `last_run`. A press made after it must not announce that
  // stack as the reason for what the press itself just did.
  it('does not announce a record the page held when no run was ever recorded', async () => {
    const record = { at: '2026-11-18T09:00:00.000Z', kind: 'error', message: 'TypeError: cannot read properties of undefined' };
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
      runResult: { ran: true, actions: [{ entity: 'lamp_hall', payload: { state: 'ON' } }] },
      summaryBeforeRun: { last_error: { at: record.at } },
      summary: { name: 'Hall', active: true, last_error: record },
      now: Date.parse('2026-11-18T10:00:05.000Z'),
    });
    const region = runRegion(html);
    assert.match(region, />\s*ran\s*</);
    assert.doesNotMatch(region, /cannot read properties/);
  });

  // The positive control for the test above: once the summary has moved on since the press, its
  // record is this run's and is announced.
  it('announces the reason once the summary has moved on since the press', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
      runResult: { ran: false, actions: [] },
      summaryBeforeRun: { last_run: { at: '2026-11-18T09:59:00.000Z' } },
      summary: {
        name: 'Hall',
        active: true,
        last_run: { at: '2026-11-18T10:00:00.000Z', outcome: 'nothing_to_do' },
        last_error: { at: '2026-11-18T10:00:00.000Z', kind: 'error', message: 'action[0] #lamp_hall# not found, so this action was skipped' },
      },
      now: Date.parse('2026-11-18T10:00:05.000Z'),
    });
    const region = runRegion(html);
    assert.match(region, /Nothing was sent: every action was skipped\. Action 1 “lamp hall” not found, so this action was skipped/);
  });

  // The positive control: a run that executes announces its outcome exactly as it did before.
  it('still announces a run that executes exactly as before', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
      runResult: { ran: true, actions: [{ entity: 'lamp_hall', payload: { state: 'ON' } }] },
      summary: { name: 'Hall', active: true, last_run: { at: '2026-11-18T10:00:00.000Z', outcome: 'ran' } },
      now: Date.parse('2026-11-18T10:00:05.000Z'),
    });
    const region = runRegion(html);
    assert.match(region, />\s*ran\s*</);
    assert.match(region, /lamp_hall/);
    assert.doesNotMatch(region, /Nothing was sent/);
    assert.doesNotMatch(region, /was skipped/, 'a run with no skip record announces only its outcome');
  });

  // The run result lists the same actions the definition does, so a device named by its friendly
  // name in the definition must read the same way here rather than as its raw identifier.
  it('names a run action by its friendly name when discovery knows the device', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: '0x00158d0001a2b3c4' }], action: [{ entity: '0x00158d0001a2b3c4', payload: 'toggle' }] },
      discovery: { devices: [{ friendly_name: 'Hall Lamp', ieee_address: '0x00158d0001a2b3c4' }] },
      runResult: { ran: true, actions: [{ entity: '0x00158d0001a2b3c4', payload: { state: 'ON' } }] },
      summary: { name: 'Hall', active: true, last_run: { at: '2026-11-18T10:00:00.000Z', outcome: 'ran' } },
      now: Date.parse('2026-11-18T10:00:05.000Z'),
    });
    const region = runRegion(html);
    assert.match(region, /Hall Lamp/);
    assert.doesNotMatch(region, /0x00158d0001a2b3c4/);
  });

  // WP-06: the history sits two panels below a feed that colours the same four event types, so it
  // has to use the feed's pills: an error reads red and unmet conditions read amber.
  it('colours history rows with the event feed pill vocabulary', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
      history: [
        { at: '2026-11-16T10:00:00.000Z', type: 'error', error: 'lamp_hall did not answer' },
        { at: '2026-11-16T09:00:00.000Z', type: 'conditions_failed', conditions: [] },
      ],
    });
    assert.match(html, /fd-pill--crit[^>]*>\s*error\s*</);
    assert.match(html, /fd-pill--warn[^>]*>\s*conditions not met\s*</);
    assert.doesNotMatch(html, /fd-tag/);
  });

  // F6: the feed says "event" for a record with no type after the user test found "undefined"
  // there; the detail page's history pill was left unguarded and rendered a blank pill.
  it('names an event with no type on the history pill, as the feed does', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
      history: [{ at: '2026-11-16T10:00:00.000Z' }],
    });
    assert.match(html, /class="fd-pill[^"]*"[^>]*>\s*event\s*</);
    assert.doesNotMatch(html, /undefined/);
  });

  // WP-06: an inactive automation is not registered, so Run now used to answer "not registered" —
  // a dead end. The button is disabled instead, and still offered on an active automation.
  it('disables Run now on an inactive automation and only then', async () => {
    const definition = { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] };
    const inactive = await render(components.AutomationDetail, { name: 'Hall', definition: { ...definition, active: false } });
    const active = await render(components.AutomationDetail, { name: 'Hall', definition: { ...definition, active: true } });
    assert.match(inactive, /<button[^>]*disabled[^>]*>\s*Run now\s*<\/button>/);
    assert.doesNotMatch(active, /<button[^>]*disabled[^>]*>\s*Run now\s*<\/button>/);
  });

  // W2-08: a Test or Run answer is what the person pressed the button for, so each is its own small
  // live region. The section around it also holds a heading and an explanation, which a region on
  // the whole section would read out again on every result.
  it('announces the Test and Run results without announcing their sections', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
      testResult: { trigger_match: true, triggers: [], conditions: [] },
      runResult: { ran: true, actions: [] },
    });
    assert.match(html, /class="fd-stack" role="status" data-testid="test-result"/);
    assert.match(html, /class="fd-stack" role="status" data-testid="run-result"/);
    for (const panel of ['test-panel', 'run-panel']) {
      const at = html.indexOf(`data-testid="${panel}"`);
      assert.notEqual(at, -1, `${panel} is rendered`);
      const tag = html.slice(html.lastIndexOf('<', at), html.indexOf('>', at) + 1);
      assert.doesNotMatch(tag, /role="status"|aria-live/);
    }
  });

  // WP-06: Test, Run and History describe the same automation as the definition above them, so
  // they are sections of that panel, not panels of their own.
  it('nests Test, Run and History as sections of the Definition panel', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
    });
    for (const panel of ['test-panel', 'run-panel', 'history-panel']) {
      assert.match(html, new RegExp(`class="fd-section[^"]*" data-testid="${panel}"`));
      assert.doesNotMatch(html, new RegExp(`class="fd-panel[^"]*" data-testid="${panel}"`));
    }
  });

  // WP-03: the duplicate refusal has to be readable where the person pressed save, which is the
  // editor's own error slot — the page banner sits behind the scrim.
  it('shows the duplicate refusal in the editor error slot', async () => {
    const html = await render(components.DefinitionEditor, {
      name: '',
      definition: { trigger: [{}], action: [{}] },
      error: duplicateMessage('Kitchen light'),
    });
    assert.match(html, /role="alert"/);
    assert.match(html, /An automation called “Kitchen light” already exists\. Close this and open it to change it\./);
  });

  // WP-08 / O2: the conflict banner names two actions, so the second one has to be on screen with
  // it. Without the button the message would promise a choice the dialog does not offer.
  it('offers the load action next to a conflict, and only then', async () => {
    const conflicting = await render(components.DefinitionEditor, {
      name: 'Kitchen light',
      definition: { trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] },
      error: CONFLICT_MESSAGE,
      conflict: true,
    });
    assert.match(conflicting, /role="alert"/);
    assert.match(conflicting, /Save again to replace the saved version, or load the saved version to discard yours\./);
    assert.match(conflicting, /Load the saved version<\/button>/);

    const duplicate = await render(components.DefinitionEditor, {
      name: 'Kitchen light',
      definition: { trigger: [{ entity: 'lamp' }], action: [{ entity: 'lamp', payload: 'toggle' }] },
      error: duplicateMessage('Kitchen light'),
    });
    assert.doesNotMatch(duplicate, /Load the saved version/);
  });

  // W2-02, O1 and O3: the three things that decide whether a newcomer's first save lands. The page
  // exports its two refusals because a server render cannot press Save, so the tests drive the
  // decision the button calls and render the dialog for the seed.
  // A save that never reached the extension is reported in the same slot every other refusal uses,
  // and Save is usable again, so the person can press it once the extension is back instead of
  // escaping through Cancel → Discard.
  describe('a save that never reached the extension', () => {
    const TIMEOUT =
      'the z2auto extension did not answer within 5 seconds. Check that it is installed and that it publishes on zigbee2mqtt/automations.';

    it('shows the sentence in the editor’s error slot and leaves Save enabled', async () => {
      const html = await render(components.DefinitionEditor, {
        name: 'Kitchen light',
        definition: { trigger: [{ entity: 'lamp_hall', action: 'on' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] },
        hash: 'h1',
        error: TIMEOUT,
      });
      assert.match(html, /role="alert"/);
      assert.match(html, /the z2auto extension did not answer within 5 seconds/);
      // `saving` and `submitting` are both false, so the button carries no `disabled` attribute.
      const saveButton = html.match(/<button[^>]*class="[^"]*fd-btn--primary[^"]*"[^>]*>Save<\/button>/);
      assert.ok(saveButton, 'the Save button is rendered');
      assert.doesNotMatch(saveButton[0], /disabled/);
    });
  });

  describe('the first save', () => {
    /**
     * @returns {Record<string, unknown>} the definition the editor builds from the blank it is given
     */
    function blankAsSaved() {
      const rows = seedEditor(firstSave.BLANK_DEFINITION);
      return buildDefinition({ triggers: rows.triggers, conditions: rows.conditions, actions: rows.actions });
    }

    // W2-02: the blank action carries the payload the engine accepts, so the payload field is not
    // the second reason the untouched save is refused.
    it('seeds a new action with a payload the engine accepts (W2-02)', async () => {
      const html = await render(components.AutomationDetail, { name: '' });
      assert.match(html, /<option value="turn_on" selected>/);
      // The same seed survives the round trip the editor performs, so an untouched save sends it.
      assert.deepEqual(blankAsSaved(), firstSave.BLANK_DEFINITION);
    });

    // O1: the trigger half of the refusal, caught before the request goes out, in the sentence the
    // trigger card carries under it.
    it('refuses a blank trigger locally, in the note’s own sentence (O1)', () => {
      const next = blankAsSaved();
      const index = firstSave.firstTriggerWithoutCriterion(next);
      assert.equal(index, 0);
      const refusal = firstSave.triggerCriterionMessage(index);
      assert.equal(refusal, 'Trigger 1 needs something to watch: fill Action, Attribute or State.');
      const sentence = 'needs something to watch: fill Action, Attribute or State.';
      assert.ok(firstSave.TRIGGER_CRITERION_NOTE.endsWith(sentence));
      assert.ok(refusal.endsWith(sentence));

      // A trigger that does carry a criterion passes: the check refuses the blank one, not every one.
      const filled = buildDefinition({
        triggers: seedEditor({ trigger: [{ entity: 'lamp_hall', action: 'on' }] }).triggers,
        actions: seedEditor({ action: [{ entity: 'lamp_hall', payload: 'turn_on' }] }).actions,
      });
      assert.equal(firstSave.firstTriggerWithoutCriterion(filled), -1);
    });

    // O3: the seeded payload must not let an action with nothing to switch through the local guard.
    it('keeps the at-least-one-action guard effective (O3)', () => {
      assert.equal(firstSave.actionTargetMissing(blankAsSaved()), true);
      assert.equal(firstSave.ACTION_REQUIRED_MESSAGE, 'Add at least one action.');
      assert.equal(firstSave.actionTargetMissing({ action: [] }), true);
      assert.equal(firstSave.actionTargetMissing({ action: [{ entity: 'lamp_hall', payload: 'turn_on' }] }), false);
      assert.equal(firstSave.actionTargetMissing({ action: [{ scene: 'Evening' }] }), false);
    });
  });
});

describe('AutomationDetail — one card describes one version', () => {
  // The next fire is published live and computed from the definition the extension holds; the
  // trigger lines are a copy this page read once. After a change made outside the console the two
  // describe different versions, and a card that showed both would describe two automations at
  // once. The rule is convergence: they appear together only when they are the same version.
  const NOW = Date.parse('2026-11-17T21:00:00.000Z');
  const DEFINITION = { trigger: [{ time: '21:30:00' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] };
  const FRESH = { name: 'evening', active: true, kind: 'time', entities: [], next_fire: '2026-11-17T20:15:00.000Z', definition_hash: 'v2' };
  const TRIGGER_LINE = 'at 21:30:00';

  it('withholds the stale trigger line rather than pairing it with a fresh next fire', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'evening',
      summary: FRESH,
      definition: DEFINITION,
      definitionHash: 'v1',
      now: NOW,
    });
    assert.doesNotMatch(html, new RegExp(TRIGGER_LINE), 'the old version’s trigger line is not shown');
    assert.match(html, /data-testid="next-fire"/, 'the published next fire still shows');
    assert.match(html, /data-testid="definition-stale"/, 'and the card says which half it withheld');
    assert.match(html, /this page and the extension hold different versions of this automation/);
    assert.match(html, /may differ in any part/, 'the hash covers the whole definition, so no part is named');
    // The hash says the two disagree, not which of them moved, so the note must not name a culprit,
    // must not enumerate what changed, and must not call the next fire current: when the page holds
    // the newer copy it is the older.
    assert.doesNotMatch(html, /not the ones the extension holds/);
    assert.doesNotMatch(html, /The extension holds a different version/);
    assert.doesNotMatch(html, /is the current one/);
  });

  it('says the same thing when the page holds the newer copy and the summary lags', async () => {
    // The reverse direction: the definition was re-read after the change, so the page is newer than
    // the published next fire. An equality check cannot tell the two apart, so the note names the
    // disagreement rather than the culprit in both directions.
    const html = await render(components.AutomationDetail, {
      name: 'evening',
      summary: { ...FRESH, definition_hash: 'v1' },
      definition: DEFINITION,
      definitionHash: 'v2',
      now: NOW,
    });
    assert.match(html, /data-testid="definition-stale"/);
    assert.match(html, /this page and the extension hold different versions of this automation/);
    assert.match(html, /may differ in any part/);
    assert.doesNotMatch(html, /is the current one/);
    assert.doesNotMatch(html, /The extension holds a different version/);
  });

  it('shows both halves when they are the same version', async () => {
    // The positive control: a card that renders neither would pass the test above.
    const html = await render(components.AutomationDetail, {
      name: 'evening',
      summary: { ...FRESH, definition_hash: 'v1' },
      definition: DEFINITION,
      definitionHash: 'v1',
      now: NOW,
    });
    assert.match(html, new RegExp(TRIGGER_LINE));
    assert.match(html, /data-testid="next-fire"/);
    assert.doesNotMatch(html, /data-testid="definition-stale"/);
  });

  it('treats an absent hash as unknown, never as current, and shows the card as it was', async () => {
    // An older extension publishes no hash. The page cannot tell whether the halves agree, so it
    // makes no claim and keeps showing what it has.
    const html = await render(components.AutomationDetail, {
      name: 'evening',
      summary: { ...FRESH, definition_hash: undefined },
      definition: DEFINITION,
      definitionHash: 'v1',
      now: NOW,
    });
    assert.match(html, new RegExp(TRIGGER_LINE));
    assert.match(html, /data-testid="next-fire"/);
    assert.doesNotMatch(html, /data-testid="definition-stale"/);
  });

  it('makes no claim when the page never read a hash', async () => {
    const html = await render(components.AutomationDetail, { name: 'evening', summary: FRESH, definition: DEFINITION, now: NOW });
    assert.match(html, new RegExp(TRIGGER_LINE));
    assert.doesNotMatch(html, /data-testid="definition-stale"/);
  });

  it('does not explain the live next fire with the stale copy’s sun trigger', async () => {
    // The card withholds the stale trigger rows, so it must not explain the missing fire with a
    // trigger from that same stale copy: the extension may no longer hold it at all.
    const html = await render(components.AutomationDetail, {
      name: 'evening',
      summary: { ...FRESH, next_fire: undefined },
      definition: { trigger: [{ time: 'sunset' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] },
      definitionHash: 'v1',
      now: NOW,
    });
    assert.doesNotMatch(html, /published no next fire for the “sunset” trigger/);
    assert.match(html, /The extension has not published a next fire for it/);
  });

  it('does not quote the stale copy’s refused clock time beside the live next fire', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'evening',
      summary: { ...FRESH, next_fire: undefined },
      definition: { trigger: [{ time: '07:30' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] },
      definitionHash: 'v1',
      now: NOW,
    });
    assert.doesNotMatch(html, /refuses the time/);
    assert.match(html, /The extension has not published a next fire for it/);
  });

  it('does not claim a rejection or offer Disable from a stale copy', async () => {
    // The owner disabled it from another device: the summary is the current state, the page's copy
    // still says active. The pill and the toolbar must speak about the live state, not the copy.
    const html = await render(components.AutomationDetail, {
      name: 'evening',
      summary: { name: 'evening', active: false, kind: 'time', definition_hash: 'v2' },
      definition: { active: true, trigger: [{ time: '21:30:00' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] },
      definitionHash: 'v1',
      now: NOW,
    });
    assert.match(html, />\s*disabled\s*</, 'the pill says disabled, not that the extension rejected it');
    assert.doesNotMatch(html, /not armed/);
    assert.match(html, />\s*Enable\s*</, 'the toggle offers the action that is actually next');
    assert.doesNotMatch(html, />\s*Disable\s*</);
    const runButton = html.match(/<button[^>]*>[\s\S]*?Run now/)?.[0] ?? '';
    assert.match(runButton, /disabled/, 'Run now is not offered for an automation the extension has not registered');
  });

  it('still calls a rejected automation not armed when the copy is the current version', async () => {
    // The positive control: the same render with matching hashes keeps the rejection reading.
    const html = await render(components.AutomationDetail, {
      name: 'evening',
      summary: { name: 'evening', active: false, kind: 'time', definition_hash: 'v1' },
      definition: { active: true, trigger: [{ time: '21:30:00' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] },
      definitionHash: 'v1',
      now: NOW,
    });
    assert.match(html, /not armed/);
    assert.match(html, />\s*Disable\s*</);
  });

  it('still explains an unexplained next fire from the copy when it is the current version', async () => {
    // The positive control for both tests above: the same definition, same hash, so the sentence
    // the card withholds only when the copy is stale still shows.
    const html = await render(components.AutomationDetail, {
      name: 'evening',
      summary: { ...FRESH, next_fire: undefined, definition_hash: 'v1' },
      definition: { trigger: [{ time: 'sunset' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] },
      definitionHash: 'v1',
      now: NOW,
    });
    assert.match(html, /published no next fire for the “sunset” trigger/);
  });
});

describe('AutomationDetail — a caller who cannot remove is refused where they pressed', () => {
  it('shows the refusal beside the button and offers no confirmation', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'evening',
      canMutate: false,
      refusedRemoval: 'You cannot change anything from this console.',
    });
    assert.match(html, />Remove</, 'the positive control: the control is there to be refused');
    assert.match(html, /data-testid="remove-refusal"/);
    assert.match(html, /You cannot change anything from this console\./);
    assert.doesNotMatch(html, /role="dialog"/, 'no destructive confirm is offered');
    assert.doesNotMatch(html, /cannot be undone/);
  });

  it('keeps the refusal when the capabilities answer is lost, not only when it says no', async () => {
    // The console re-asks after every reconnect. A read that fails during an add-on restart is not
    // an answer, and must not reopen the dialog that was already refused.
    const html = await render(components.AutomationDetail, {
      name: 'evening',
      refusedRemoval: 'You cannot change anything from this console.',
    });
    assert.match(html, /data-testid="remove-refusal"/);
  });

  it('takes the refusal away once capabilities answer that this caller may change', async () => {
    // The console re-asks after every reconnect. An answer that allows the change makes the sentence
    // on screen false, so it must not stay there until the person presses Remove again.
    const html = await render(components.AutomationDetail, {
      name: 'evening',
      canMutate: true,
      refusedRemoval: 'You cannot change anything from this console.',
    });
    assert.doesNotMatch(html, /data-testid="remove-refusal"/);
  });
});

describe('AutomationDetail — the remove dialog makes the page behind it unreachable (F3)', () => {
  // The dialog says `aria-modal="true"`, which claims the rest of the page is out of reach. The
  // editor and scene dialogs enforce that with `enterDialog` (it sets every background sibling
  // inert); the remove dialog used `takeFocus` alone, so a screen reader could walk out of a dialog
  // that said it was modal. The fix is the same `enterDialog` call the other dialogs make.
  it('enters the confirm dialog through enterDialog, which sets the background inert', async () => {
    const source = await (await import('node:fs/promises')).readFile(
      new URL('../src/components/AutomationDetail.vue', import.meta.url),
      'utf8',
    );
    assert.match(source, /enterDialog\(confirmRef\.value\)/, 'the confirm dialog clears the background');
    assert.doesNotMatch(source, /takeFocus\(confirmRef\.value\)/, 'a modal that leaves the page reachable is not modal');
  });
});

describe('AutomationDetail — the actions the buttons call', () => {
  // The page's buttons cannot be pressed in a server render, so the actions behind them are driven
  // here through the same factory the page instantiates over its own refs. These are the real
  // functions the buttons call, over a stubbed request layer.
  const SERVER_SENTENCE = 'You cannot change anything from this console. Open it from the Home Assistant sidebar as an administrator, and try again.';
  const DEFINITION = { trigger: [{ time: '21:30:00' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] };

  /**
   * @param {{canMutate?: boolean, name?: string, names?: Array<string>, api?: object, creating?: boolean, definition?: object, removalRefused?: boolean, summary?: object, testOverrides?: object}} [options]
   *   the capabilities answer, the automation's name and the names the console lists, the request
   *   layer, whether the page creates a new automation, the definition the page holds, whether a
   *   refusal stands, the summary the extension published, and the text typed into the Test panel's
   *   override rows
   * @returns {{actions: object, state: object, emitted: Array<Array<unknown>>}} the actions, the state
   *   they act on, and the events they emitted
   */
  function harness({ canMutate, name = 'evening', names = [], api = {}, creating = false, definition = DEFINITION, removalRefused = false, summary, testOverrides = {}, storage } = {}) {
    const emitted = [];
    const state = {
      busy: { value: undefined },
      confirming: { value: undefined },
      creating: { value: creating },
      definition: { value: definition },
      duplicateRefusal: { value: undefined },
      editorConflict: { value: false },
      editorError: { value: undefined },
      editorOpener: { value: undefined },
      editing: { value: false },
      emit: (...args) => emitted.push(args),
      error: { value: undefined },
      hash: { value: 'v1' },
      history: { value: [] },
      honourConditions: { value: false },
      loadedHash: { value: 'v1' },
      refusalSentence: { value: removalRefused ? SERVER_SENTENCE : undefined },
      removalRefused: { value: removalRefused },
      reseedToken: { value: 0 },
      result: { value: undefined },
      runResult: { value: undefined },
      savingEditor: { value: false },
      storage,
      summaryBeforeRun: { value: undefined },
      testOverrides: { value: { ...testOverrides } },
      testResult: { value: undefined },
      testRows: { value: firstSave.stateRows(definition) },
      testedOverrides: { value: undefined },
    };
    // The real page's `active` is computed from the definition it holds, and the re-read replaces
    // that definition. Reading it the same way here is what lets a test see the sentence name the
    // state the extension published rather than the one the press was made against.
    state.active = { get value() { return state.definition.value?.active !== false; } };
    state.refusedToChange = { get value() { return state.removalRefused.value && canMutate !== true; } };
    const actions = firstSave.createDetailActions({ api, props: { name, names, canMutate, refusal: SERVER_SENTENCE, summary }, state });
    return { actions, state, emitted };
  }

  it('refuses Remove beside the button, and offers no dialog, to a caller who may not remove', () => {
    const calls = [];
    const { actions, state } = harness({ canMutate: false, api: { remove: () => calls.push('remove') } });
    actions.askRemove();
    assert.equal(state.confirming.value, undefined, 'no destructive dialog opens');
    assert.equal(state.removalRefused.value, true);
    assert.equal(state.refusalSentence.value, SERVER_SENTENCE);
    assert.deepEqual(calls, [], 'nothing destructive was called');
  });

  it('keeps the dialog shut while a refusal stands, even when the capabilities answer was lost', () => {
    // The console re-asks after every reconnect. A read that fails during an add-on restart is not
    // an answer, and the sentence on screen still says the change is refused.
    const calls = [];
    const { actions, state } = harness({ canMutate: undefined, removalRefused: true, api: { remove: () => calls.push('remove') } });
    actions.askRemove();
    assert.equal(state.confirming.value, undefined);
    assert.deepEqual(calls, []);
  });

  it('offers the dialog unchanged to a caller who may remove', () => {
    // The positive control: the same press for a caller the answer allows.
    const { actions, state } = harness({ canMutate: true });
    actions.askRemove();
    assert.equal(state.confirming.value.title, 'Remove “evening”?');
    assert.match(state.confirming.value.body, /cannot be undone/);
  });

  it('re-reads the extension’s copy before Edit opens, and seeds the editor from it', async () => {
    const disk = { definition: { trigger: [{ time: '22:00:00' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] }, hash: 'v2' };
    const order = [];
    const api = {
      read: async () => {
        order.push('read');
        return disk;
      },
      history: async () => [],
    };
    const { actions, state } = harness({ api });
    await actions.startEditing();
    assert.deepEqual(order, ['read'], 'the read ran before the editor opened');
    assert.equal(state.editing.value, true);
    assert.equal(state.definition.value, disk.definition, 'the rows are seeded from the copy just read');
  });

  it('remembers the control that opened the editor before the read disables it', async () => {
    // Entering edit mode disables the Edit button, and a disabled control cannot hold focus: the
    // document's active element is `<body>` by the time the dialog mounts. The opener is remembered
    // here, so the dialog has a live node to hand focus back to on close.
    const editButton = { name: 'edit', focus() {} };
    const original = globalThis.document;
    globalThis.document = { ...original, activeElement: editButton };
    try {
      const api = {
        read: async () => ({ definition: DEFINITION, hash: 'v2' }),
        history: async () => [],
      };
      const { actions, state } = harness({ api });
      await actions.startEditing();
      assert.equal(state.editorOpener.value, editButton);
    } finally {
      globalThis.document = original;
    }
  });

  it('keeps the editor shut when the read it makes fails', async () => {
    const api = {
      read: async () => {
        throw new Error('the console is restarting');
      },
      history: async () => [],
    };
    const { actions, state } = harness({ api });
    await actions.startEditing();
    assert.equal(state.editing.value, false);
    assert.equal(state.error.value, 'the console is restarting');
  });

  it('covers its re-read while saving, so a save made here is never a disagreement', async () => {
    // The extension publishes the new hash before the page's re-read returns. The save flag is what
    // keeps that window from reading as a change made out of band.
    const savingDuringRead = [];
    const api = {
      validate: async () => ({ valid: true }),
      save: async () => {},
      read: async () => {
        savingDuringRead.push(state.savingEditor.value);
        return { definition: DEFINITION, hash: 'v2' };
      },
      history: async () => [],
    };
    const { actions, state } = harness({ api });
    await actions.save(DEFINITION, 'evening', 'v1');
    assert.deepEqual(savingDuringRead, [true], 'the save is still in flight while its re-read runs');
    assert.equal(state.savingEditor.value, false, 'and it is cleared once the save settles');
    assert.equal(state.editing.value, false);
  });

  it('compares the version on screen, never the save token a conflict adopted', () => {
    // A conflict moves the token to the version on disk while the copy on screen stays the one the
    // person read. Comparing the token would call that copy current and pair it with a fresh fire.
    const { actions, state } = harness({ summary: { definition_hash: 'v2' } });
    state.loadedHash.value = 'v1';
    state.hash.value = 'v2';
    const result = actions.staleness();
    assert.equal(result.stale, true, 'the copy on screen is the older one');
    assert.equal(result.withheld, true);
    assert.match(result.note, /hold different versions of this automation/);
  });

  it('covers its own save and toggle in the staleness comparison, but not Test or Run', () => {
    // The extension publishes the new hash before the page's own re-read returns. A save or a toggle
    // is the page's own change; Test and Run change nothing and must not hide the note.
    const { actions, state } = harness({ summary: { definition_hash: 'v2' } });
    state.loadedHash.value = 'v1';

    state.savingEditor.value = true;
    assert.deepEqual(actions.staleness(), { stale: true, withheld: false, note: undefined });

    state.savingEditor.value = false;
    state.busy.value = 'toggle';
    assert.equal(actions.staleness().withheld, false);

    for (const operation of ['test', 'run']) {
      state.busy.value = operation;
      assert.equal(actions.staleness().withheld, true, `${operation} is not a change`);
      assert.match(actions.staleness().note, /hold different versions of this automation/);
    }
  });

  it('marks its own toggle as pending from the press through the re-read', async () => {
    // The card reads the operation to decide whether the copies disagree. Test and Run are not
    // changes; a toggle is, and its re-read is part of the change.
    const busyDuring = [];
    const api = {
      disable: async () => busyDuring.push(state.busy.value),
      read: async () => {
        busyDuring.push(state.busy.value);
        return { definition: DEFINITION, hash: 'v1' };
      },
      history: async () => [],
    };
    const { actions, state } = harness({ api });
    await actions.toggle();
    assert.deepEqual(busyDuring, ['toggle', 'toggle'], 'the write and its re-read are both covered');
    assert.equal(state.busy.value, undefined, 'and the page is free again afterwards');
  });

  // The engine already takes `entity_state` for a test; the panel is where the person supplies it.
  // These drive the press through the same action the button calls, so what is asserted is the
  // request the console really sends, not a copy of it.
  const READING = {
    trigger: [{ entity: 'contact_terrace', attribute: 'contact', state: true }],
    condition: [{ entity: 'motion_hall', attribute: 'occupancy', equal: true }],
    action: [{ entity: 'lamp_hall', payload: 'turn_on' }],
  };

  it('sends entity_state for the rows that were edited, and renders the answer', async () => {
    const calls = [];
    const answer = { trigger_match: true, triggers: [{ index: 0, kind: 'event', detail: 'contact_terrace.contact = true = true' }], conditions: [] };
    const { actions, state } = harness({
      definition: READING,
      api: {
        test: (...args) => {
          calls.push(args);
          return Promise.resolve(answer);
        },
      },
      testOverrides: { 'contact_terrace.contact': 'true', 'motion_hall.occupancy': 'ON' },
    });
    await actions.test();
    // `true` is read as JSON, so the engine compares it with a boolean; `ON` is not JSON, so it is
    // the text the person typed.
    assert.deepEqual(calls, [['evening', { contact_terrace: { contact: true }, motion_hall: { occupancy: 'ON' } }]]);
    assert.equal(state.testResult.value, answer);
    assert.deepEqual(state.testedOverrides.value, { contact_terrace: { contact: true }, motion_hall: { occupancy: 'ON' } });

    const html = await render(components.AutomationDetail, {
      name: 'evening',
      definition: READING,
      testResult: state.testResult.value,
      testedOverrides: state.testedOverrides.value,
    });
    assert.match(html, /Tested with contact_terrace\.contact = true; motion_hall\.occupancy = &quot;ON&quot;/);
    assert.match(html, /\[Event\] contact terrace\.contact = true = true/);
  });

  it('sends no entity_state when no row was edited', async () => {
    const calls = [];
    const { actions } = harness({
      definition: READING,
      api: {
        test: (...args) => {
          calls.push(args);
          return Promise.resolve({ trigger_match: false, triggers: [], conditions: [] });
        },
      },
    });
    await actions.test();
    assert.deepEqual(calls, [['evening']], 'one argument, exactly the request the button always sent');
  });

  it('clears an override back to the request it sends today', async () => {
    const calls = [];
    const { actions, state } = harness({
      definition: READING,
      api: {
        test: (...args) => {
          calls.push(args);
          return Promise.resolve({ trigger_match: true, triggers: [], conditions: [] });
        },
      },
      testOverrides: { 'contact_terrace.contact': 'true' },
    });
    await actions.test();
    state.testOverrides.value = {};
    await actions.test();
    assert.deepEqual(calls[1], ['evening'], 'the cleared panel is the untouched panel');
    assert.equal(state.testedOverrides.value, undefined, 'and the answer names no override');
  });

  // Duplicating reads the source the way Edit does, then opens a create page on what it read.
  const SOURCE = {
    trigger: [{ entity: 'lamp_hall', action: 'occupancy' }],
    condition: [{ entity: 'lamp_hall', state: 'ON' }],
    action: [{ entity: 'lamp_hall', payload: 'turn_on' }],
    description: 'hand-written, kept',
  };

  it('reads the source the way Edit does, and hands the create page a free name', async () => {
    const order = [];
    const api = {
      read: async (target) => {
        order.push(`read ${target}`);
        return { definition: SOURCE, hash: 'v9' };
      },
      history: async () => [],
    };
    const { actions, emitted, state } = harness({ api, names: ['evening', 'Evening copy'] });
    await actions.duplicate();
    assert.deepEqual(order, ['read evening'], 'the read runs before anything opens');
    assert.deepEqual(emitted, [['duplicate', { definition: SOURCE, name: 'evening copy 2' }]]);
    assert.equal(state.duplicateRefusal.value, undefined);
    assert.equal(state.busy.value, undefined, 'the page is free again afterwards');
  });

  it('stays on the page, with the reason, when the read fails', async () => {
    const api = {
      read: async () => {
        throw new Error('the console is restarting');
      },
      history: async () => [],
    };
    const { actions, emitted, state } = harness({ api });
    await actions.duplicate();
    assert.deepEqual(emitted, [], 'no editor is opened on a copy it could not read');
    assert.equal(state.error.value, 'the console is restarting');
  });

  it('refuses a caller who cannot change anything, without reading or opening', async () => {
    const calls = [];
    const { actions, emitted, state } = harness({
      canMutate: false,
      api: { read: () => calls.push('read'), history: () => calls.push('history') },
    });
    await actions.duplicate();
    assert.deepEqual(calls, [], 'no read was made');
    assert.deepEqual(emitted, [], 'no editor was opened');
    assert.equal(state.duplicateRefusal.value, SERVER_SENTENCE);
  });

  it('saves the copy through the create path, leaving the source untouched', async () => {
    const summary = { name: 'evening', active: true, definition_hash: 'v1' };
    const saved = [];
    const removed = [];
    const api = {
      read: async () => ({ definition: SOURCE, hash: 'v1' }),
      history: async () => [],
      list: async () => ['evening'],
      validate: async () => ({ valid: true }),
      save: async (...args) => saved.push(args),
      remove: async (...args) => removed.push(args),
    };
    const { actions, emitted } = harness({ api, creating: true, summary });
    await actions.duplicate();
    const [, seed] = emitted[0];
    await actions.save(SOURCE, seed.name, undefined);
    assert.deepEqual(saved, [[seed.name, SOURCE, '']], 'a create carries no expected hash');
    assert.equal(saved[0][0], 'evening copy');
    assert.deepEqual(removed, [], 'nothing was removed');
    assert.deepEqual(summary, { name: 'evening', active: true, definition_hash: 'v1' }, 'the source summary is unchanged');
    assert.ok(
      emitted.some(([event, name]) => event === 'created' && name === 'evening copy'),
      'the console moves to the copy it created',
    );
  });

  // Every write used to end with nothing where the person pressed: a save closed the dialog, and a
  // toggle, a test or a run that failed put its reason in a banner at the top of a page the person
  // had scrolled away from. These drive the press and assert on the sentence left at the button.
  describe('every write says its result where the person pressed', () => {
    /**
     * @returns {Storage} an in-memory storage, the shape the browser offers
     */
    function fakeStorage() {
      const items = new Map();
      return {
        getItem: (key) => (items.has(key) ? items.get(key) : null),
        setItem: (key, value) => items.set(key, String(value)),
        removeItem: (key) => items.delete(key),
      };
    }

    it('says the automation was disabled, in the direction the press went', async () => {
      const calls = [];
      const api = {
        disable: async () => calls.push('disable'),
        enable: async () => calls.push('enable'),
        // The re-read lands before the extension republishes, so its `active` is the pre-press one.
        read: async () => ({ definition: { ...DEFINITION, active: true }, hash: 'v2' }),
        history: async () => [],
      };
      const { actions, state } = harness({ api });
      await actions.toggle();
      assert.deepEqual(calls, ['disable']);
      assert.deepEqual(state.result.value, {
        control: 'toggle',
        place: 'header',
        kind: 'ok',
        text: '“evening” is now disabled.',
      });
    });

    it('says the automation was enabled', async () => {
      const calls = [];
      const api = {
        disable: async () => calls.push('disable'),
        enable: async () => calls.push('enable'),
        read: async () => ({ definition: { ...DEFINITION, active: false }, hash: 'v2' }),
        history: async () => [],
      };
      const { actions, state } = harness({ api, definition: { ...DEFINITION, active: false } });
      await actions.toggle();
      assert.deepEqual(calls, ['enable']);
      assert.equal(state.result.value.text, '“evening” is now active.');
    });

    // W2-3: the page's own live region answers the press; the shell must not speak it again. The
    // press announces the state it is writing before the request goes out.
    it('tells the shell which state it is writing, before the request', async () => {
      const api = {
        disable: async () => {},
        read: async () => ({ definition: { ...DEFINITION, active: false }, hash: 'v2' }),
        history: async () => [],
      };
      const { actions, emitted } = harness({ api });
      await actions.toggle();
      assert.deepEqual(emitted[0], ['toggle-requested', { name: 'evening', active: false }]);
    });

    it('refuses a toggle beside the button, before any request, for a caller who may not change', async () => {
      const calls = [];
      const { actions, state } = harness({ canMutate: false, api: { disable: () => calls.push('disable'), enable: () => calls.push('enable') } });
      await actions.toggle();
      assert.deepEqual(calls, [], 'nothing was sent');
      assert.deepEqual(state.result.value, { control: 'toggle', place: 'header', kind: 'refused', text: SERVER_SENTENCE });
    });

    it('says a toggle failed, with the reason, at the button', async () => {
      const api = {
        disable: async () => {
          throw new Error('the console is restarting');
        },
      };
      const { actions, state } = harness({ api });
      await actions.toggle();
      assert.equal(state.result.value.kind, 'failed');
      assert.equal(state.result.value.text, 'Could not change “evening”: the console is restarting');
      assert.equal(state.error.value, undefined, 'the page banner is not used for a write');
    });

    it('says the test matched, at the panel button that was pressed', async () => {
      const api = { test: async () => ({ trigger_match: true, triggers: [], conditions: [] }) };
      const { actions, state } = harness({ api });
      await actions.test('panel');
      assert.deepEqual(state.result.value, {
        control: 'test',
        place: 'panel',
        kind: 'ok',
        text: 'Test finished: the trigger matches.',
      });
    });

    it('says the test did not match, at the header button that was pressed', async () => {
      const api = { test: async () => ({ trigger_match: false, triggers: [], conditions: [] }) };
      const { actions, state } = harness({ api });
      await actions.test('header');
      assert.equal(state.result.value.place, 'header');
      assert.equal(state.result.value.text, 'Test finished: the trigger does not match.');
    });

    it('refuses a test beside the button, before any request', async () => {
      const calls = [];
      const { actions, state } = harness({ canMutate: false, api: { test: () => calls.push('test') } });
      actions.test('panel');
      assert.deepEqual(calls, [], 'nothing was sent');
      assert.deepEqual(state.result.value, { control: 'test', place: 'panel', kind: 'refused', text: SERVER_SENTENCE });
    });

    it('says a test could not run, at the button', async () => {
      const api = {
        test: async () => {
          throw new Error('the extension timed out');
        },
      };
      const { actions, state } = harness({ api });
      await actions.test('panel');
      assert.equal(state.result.value.kind, 'failed');
      assert.equal(state.result.value.text, 'Test did not run: the extension timed out');
    });

    it('says a run finished and the actions ran', async () => {
      const api = { run: async () => ({ ran: true, actions: [] }), history: async () => [] };
      const { actions, state } = harness({ api });
      await actions.run('panel');
      assert.deepEqual(state.result.value, {
        control: 'run',
        place: 'panel',
        kind: 'ok',
        text: 'Run finished: the actions ran.',
      });
    });

    it('says a run sent nothing because its conditions were not met', async () => {
      const api = { run: async () => ({ ran: false, conditions_failed: true, actions: [] }), history: async () => [] };
      const { actions, state } = harness({ api });
      await actions.run('header');
      assert.equal(state.result.value.text, 'Run finished: its conditions were not met, so nothing ran.');
    });

    it('says a run sent nothing because every action was skipped', async () => {
      const api = { run: async () => ({ ran: false, actions: [] }), history: async () => [] };
      const { actions, state } = harness({ api });
      await actions.run('header');
      assert.equal(state.result.value.text, 'Run finished: nothing was sent.');
    });

    it('refuses a run beside the button, before any request', async () => {
      const calls = [];
      const { actions, state } = harness({ canMutate: false, api: { run: () => calls.push('run') } });
      actions.run('panel');
      assert.deepEqual(calls, [], 'nothing was sent');
      assert.deepEqual(state.result.value, { control: 'run', place: 'panel', kind: 'refused', text: SERVER_SENTENCE });
    });

    it('says a run did not go through, at the button rather than in the page banner', async () => {
      const api = {
        run: async () => {
          throw new Error('the extension timed out');
        },
      };
      const { actions, state } = harness({ api });
      await actions.run('panel');
      assert.equal(state.result.value.kind, 'failed');
      assert.equal(state.result.value.text, 'Run did not go through: the extension timed out');
      assert.equal(state.error.value, undefined, 'the page banner is not used for a write');
    });

    // W2-1: the same rule as the last-error line. The engine's webhook failure quotes the URL it
    // called; the Run button's own message must not become a copy of that capability.
    it('never prints the webhook URL in the Run button message', async () => {
      const api = {
        run: async () => {
          throw new Error(
            'action[1] webhook failed: HTTP 500 while calling http://homeassistant.local:8123/api/webhook/guest-mode-7f3a9c1e',
          );
        },
      };
      const { actions, state } = harness({ api });
      await actions.run('panel');
      assert.equal(state.result.value.text, 'Run did not go through: Action 2: the webhook did not answer (HTTP 500)');
      assert.doesNotMatch(state.result.value.text, /guest-mode-7f3a9c1e|homeassistant\.local/);
    });

    it('says an edit was saved, with the state it was saved in', async () => {
      const api = {
        validate: async () => ({ valid: true }),
        save: async () => {},
        read: async () => ({ definition: { ...DEFINITION, active: false }, hash: 'v2' }),
        history: async () => [],
      };
      const { actions, state } = harness({ api });
      await actions.save(DEFINITION, 'evening', 'v1');
      assert.deepEqual(state.result.value, {
        control: 'save',
        place: 'header',
        kind: 'ok',
        text: 'Saved “evening”. It is inactive.',
      });
    });

    it('leaves a note for the page a create opens, so that page can say the save happened', async () => {
      const storage = fakeStorage();
      const api = {
        list: async () => [],
        validate: async () => ({ valid: true }),
        save: async () => {},
      };
      const { actions } = harness({ api, creating: true, name: '', definition: DEFINITION, storage });
      await actions.save(DEFINITION, 'Landing light', undefined);
      assert.equal(takeSaved({ storage, name: 'Landing light', at: Date.now() }), true);
    });
  });
});

describe('AutomationDetail — Duplicate opens the editor in create mode on the source', () => {
  // Duplicating is starting a second automation from an existing one's definition. The source is
  // only read: the editor opens in create mode, so a save is the ordinary create request and cannot
  // write to the automation it came from.
  const SOURCE = {
    trigger: [{ entity: 'lamp_hall', action: 'occupancy' }],
    condition: [{ entity: 'lamp_hall', state: 'ON' }],
    action: [{ entity: 'lamp_hall', payload: 'turn_on' }],
    description: 'hand-written, kept',
  };

  it('renders a create page seeded with the source definition and a free name', async () => {
    const html = await render(components.AutomationDetail, {
      name: '',
      seedDefinition: SOURCE,
      seedName: 'Evening copy 2',
    });
    assert.match(html, /New automation/, 'it is a create, not an edit of the source');
    assert.match(html, /<input[^>]*value="Evening copy 2"/, 'the name field is prefilled');
    assert.doesNotMatch(html, /value="Evening copy 2"[^>]*disabled/, 'and the person can change it');
    // The source's own rows, not the blank starting definition.
    assert.match(html, /lamp_hall/);
    assert.match(html, /data-testid="kept-keys-automation"/);
    assert.match(html, /Kept as written: description/);
  });

  it('starts blank when nothing is seeded', async () => {
    const html = await render(components.AutomationDetail, { name: '' });
    assert.match(html, /New automation/);
    assert.doesNotMatch(html, /value="Evening copy/);
  });
});

describe('AutomationDetail — the Test panel lists the state it can be given', () => {
  // The definition's own rows say which entities it reads; the panel has to offer exactly those,
  // because an override for anything else is a value the engine never compares.
  const READING = {
    trigger: [{ entity: 'contact_terrace', attribute: 'contact', state: true }],
    condition: [{ entity: 'motion_hall', attribute: 'occupancy', equal: true }],
    action: [{ entity: 'lamp_hall', payload: 'turn_on' }],
  };

  it('offers one row per entity attribute the definition reads, and none for a clock trigger', async () => {
    const html = await render(components.AutomationDetail, { name: 'Hall', definition: READING });
    assert.match(html, /data-testid="test-state"/);
    assert.equal((html.match(/data-testid="test-state-row"/g) ?? []).length, 2);
    assert.match(html, /contact_terrace\.contact/);
    assert.match(html, /motion_hall\.occupancy/);
    assert.match(html, /not read yet/);
    assert.match(html, /what the last Test read, not a live device reading/);

    const clock = await render(components.AutomationDetail, {
      name: 'Evening',
      definition: { trigger: [{ time: '21:30:00' }], action: [{ entity: 'lamp_hall', payload: 'turn_on' }] },
    });
    assert.doesNotMatch(clock, /data-testid="test-state"/, 'a clock trigger reads no entity, so there is nothing to override');
  });

  it('shows the value the last answer read beside its row', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: READING,
      testResult: {
        trigger_match: true,
        triggers: [{ index: 0, kind: 'event', detail: 'contact_terrace.contact = true = true' }],
        conditions: [{ index: 0, result: true, detail: "event condition is true for entity #motion_hall# attribute 'occupancy' is 'true'" }],
      },
    });
    assert.match(html, /saw true/);
    assert.doesNotMatch(html, /not read yet/);
  });

  // W5 F5: the engine's newer condition sentence quotes no value, and the row must still say what
  // was seen — including that nothing was read.
  it('shows an unreadable value the last answer saw', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: READING,
      testResult: {
        trigger_match: true,
        triggers: [{ index: 0, kind: 'event', detail: 'contact_terrace.contact = true = true' }],
        conditions: [
          {
            index: 0,
            result: false,
            detail: "event condition is false for entity #motion_hall#: it is unavailable, so attribute 'occupancy' could not be read",
          },
        ],
      },
    });
    assert.match(html, /saw unavailable/);
  });

  it('says nothing was read for an absent attribute', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: READING,
      testResult: {
        trigger_match: true,
        triggers: [],
        conditions: [
          {
            index: 0,
            result: false,
            detail: "event condition is false for entity #motion_hall#: it does not report attribute 'occupancy' in its current state",
          },
        ],
      },
    });
    assert.match(html, /saw nothing: the device does not report it in its current state/);
  });

  it('withholds the rows with the definition rows when the copy is not the live version', async () => {
    // An override for an entity the extension no longer reads would be ignored, so the panel must
    // not offer one from a copy the card has already called out of date.
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: READING,
      definitionHash: 'v1',
      summary: { name: 'Hall', active: true, kind: 'event', definition_hash: 'v2' },
    });
    assert.doesNotMatch(html, /data-testid="test-state"/);
  });

  it('seeds an override from the seam a server render can drive', async () => {
    // Same seam as `testResult`: the rendered panel shows the typed value, which a real page would
    // hold in its own ref.
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: READING,
      testOverrides: { 'contact_terrace.contact': 'true' },
    });
    assert.match(html, /data-testid="test-state-input"[^>]*value="true"|value="true"[^>]*data-testid="test-state-input"/);
  });
});


describe('AutomationDetail — the action lives in its own section', () => {
  // Test and Run used to say "Press Test" / "Press Run now" while both buttons lived in the header,
  // two screens up on a phone. Each section now carries its own press, and the header keeps its
  // buttons working as before.
  const DEFINITION = { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] };

  /**
   * @param {string} html rendered markup
   * @param {string} panel a section's data-testid
   * @returns {string} that section's markup, up to the next panel
   */
  function section(html, panel) {
    const start = html.indexOf(`data-testid="${panel}"`);
    assert.notEqual(start, -1, `${panel} is rendered`);
    const next = html.indexOf('data-testid="', start + 1);
    return html.slice(start, next === -1 ? html.length : next);
  }

  it('offers Test inside the Test section', async () => {
    const html = await render(components.AutomationDetail, { name: 'Hall', definition: DEFINITION });
    assert.match(section(html, 'test-panel'), /<button[^>]*>Test<\/button>/);
    assert.doesNotMatch(html, /Press Test to evaluate/);
  });

  it('offers Run now inside the Run section', async () => {
    const html = await render(components.AutomationDetail, { name: 'Hall', definition: DEFINITION });
    assert.match(section(html, 'run-panel'), /<button[^>]*>Run now<\/button>/);
    assert.doesNotMatch(html, /Press Run now to execute/);
  });

  it('keeps the header buttons as they were', async () => {
    const html = await render(components.AutomationDetail, { name: 'Hall', definition: DEFINITION });
    const header = html.slice(0, html.indexOf('data-testid="test-panel"'));
    assert.match(header, /<button[^>]*>Test<\/button>/);
    assert.match(header, /<button[^>]*>\s*Run now\s*<\/button>/);
  });
});

describe('AutomationDetail — an action card that exists but names nothing', () => {
  // The card is on screen with its payload preset, so "Add at least one action" told a person to add
  // what they were looking at. The refusal names the card and what it needs instead.
  it('names the action card and what it needs', () => {
    const definition = { trigger: [{ entity: 'lamp_hall' }], action: [{ payload: 'turn_on' }] };
    assert.equal(firstSave.actionTargetMissing(definition), true);
    const index = firstSave.firstActionWithoutTarget(definition);
    assert.equal(index, 0);
    assert.equal(firstSave.actionTargetMessage(index), 'Action 1 needs a device or a scene.');
    // Only a list with no row at all keeps the add wording.
    assert.equal(firstSave.firstActionWithoutTarget({ action: [] }), -1);
    assert.equal(firstSave.ACTION_REQUIRED_MESSAGE, 'Add at least one action.');
  });
});

describe('AutomationDetail — the result region sits where the person pressed', () => {
  const DEFINITION = { trigger: [{ time: '07:30:00' }], action: [{ entity: 'lamp', payload: 'turn_on' }] };

  /**
   * @param {string} html rendered markup
   * @param {string} from the data-testid that opens the slice
   * @param {string} to the data-testid that ends it
   * @returns {string} the markup between the two, which is one section
   */
  function between(html, from, to) {
    const start = html.indexOf(`data-testid="${from}"`);
    assert.notEqual(start, -1, `${from} is rendered`);
    const end = html.indexOf(`data-testid="${to}"`, start + 1);
    assert.notEqual(end, -1, `${to} is rendered`);
    return html.slice(start, end);
  }

  it('renders a save result at the header, inside a polite live region', async () => {
    const writeResult = { control: 'save', place: 'header', kind: 'ok', text: 'Saved “Hall”. It is active.' };
    const html = await render(components.AutomationDetail, { name: 'Hall', definition: DEFINITION, writeResult });
    assert.match(html, /<div class="fd-note" role="status" data-testid="write-result">/);
    assert.match(html, /Saved “Hall”\. It is active\./);
  });

  it('renders a refusal as an alert, so it interrupts rather than waits', async () => {
    const writeResult = { control: 'toggle', place: 'header', kind: 'refused', text: 'You cannot change anything.' };
    const html = await render(components.AutomationDetail, { name: 'Hall', definition: DEFINITION, writeResult });
    assert.match(html, /<div class="fd-error" role="alert" data-testid="write-result">/);
    assert.match(html, /You cannot change anything\./);
  });

  it('keeps a panel Test result in the Test section, not at the header', async () => {
    const writeResult = { control: 'test', place: 'panel', kind: 'ok', text: 'Test finished: the trigger matches.' };
    const html = await render(components.AutomationDetail, { name: 'Hall', definition: DEFINITION, writeResult });
    assert.doesNotMatch(html, /data-testid="write-result"/, 'nothing is claimed at the header');
    const panel = between(html, 'test-panel', 'run-panel');
    assert.match(panel, /data-testid="test-write-result"/);
    assert.match(panel, /Test finished: the trigger matches\./);
  });

  it('keeps a panel Run result in the Run section', async () => {
    const writeResult = { control: 'run', place: 'panel', kind: 'ok', text: 'Run finished: the actions ran.' };
    const html = await render(components.AutomationDetail, { name: 'Hall', definition: DEFINITION, writeResult });
    const panel = between(html, 'run-panel', 'history-panel');
    assert.match(panel, /data-testid="run-write-result"/);
    assert.match(panel, /Run finished: the actions ran\./);
    assert.doesNotMatch(between(html, 'test-panel', 'run-panel'), /run-write-result/, 'the other panel stays silent');
  });

  it('says nothing anywhere before a press', async () => {
    const html = await render(components.AutomationDetail, { name: 'Hall', definition: DEFINITION });
    assert.doesNotMatch(html, /data-testid="write-result"/);
    assert.doesNotMatch(html, /data-testid="test-write-result"/);
    assert.doesNotMatch(html, /data-testid="run-write-result"/);
  });
});

describe('AutomationDetail — the last run it shows', () => {
  const NOW = Date.parse('2026-11-17T12:00:00.000Z');
  const START = '2026-11-17T06:00:00.000Z';

  /**
   * The last-run row's markup, cut before the next record row.
   *
   * @param {string} html rendered page markup
   * @returns {string} the row, from its test id to the next row's
   */
  function lastRunRow(html) {
    const start = html.indexOf('data-testid="last-run"');
    assert.notEqual(start, -1, 'the last-run row is rendered');
    const ends = ['last-error', 'last-blocked', 'last-settle', 'definition']
      .map((id) => html.indexOf(`data-testid="${id}"`, start + 1))
      .filter((index) => index !== -1);
    return html.slice(start, Math.min(...ends));
  }

  it('says a rule has not run since the extension started when the state carries the start instant', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      summary: { name: 'Hall', active: true },
      loadedAt: START,
      now: NOW,
    });
    assert.match(html, /<span class="fd-entry-label">last run<\/span>/);
    assert.match(lastRunRow(html), /not run since the extension started/);
  });

  it('reads a run as the list does: the relative stamp and the outcome', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      summary: { name: 'Hall', active: true, last_run: { at: '2026-11-17T11:48:00.000Z', outcome: 'ran' } },
      loadedAt: START,
      now: NOW,
    });
    assert.match(lastRunRow(html), /12 min ago/);
    assert.match(lastRunRow(html), /· ran/);
    assert.doesNotMatch(html, /not run since the extension started/);
  });

  it('keeps the em dash without a start instant', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      summary: { name: 'Hall', active: true },
      now: NOW,
    });
    assert.match(lastRunRow(html), /—/);
    assert.doesNotMatch(html, /not run since the extension started/);
  });

  it('keeps a blocked rule’s own record, and keeps the sentence out of it', async () => {
    const summary = { name: 'gate', active: true, last_blocked: { at: '2026-11-17T11:40:00.000Z', condition_index: 0 } };
    const withStart = await render(components.AutomationDetail, {
      name: 'gate',
      summary,
      loadedAt: START,
      now: NOW,
    });
    assert.match(withStart, /data-testid="last-blocked"/);
    // The block keeps its own row; the sentence lives only in the last-run row above it.
    const blockedRow = withStart.slice(
      withStart.indexOf('data-testid="last-blocked"'),
      withStart.indexOf('data-testid="definition"'),
    );
    assert.match(blockedRow, /Blocked/);
    assert.doesNotMatch(blockedRow, /not run since the extension started/);
    assert.match(lastRunRow(withStart), /not run since the extension started/);
  });
});

describe('AutomationDetail — a create opened inactive', () => {
  it('seeds the create page inactive and the save keeps it inactive', async () => {
    assert.equal(firstSave.CREATE_INACTIVE_DEFINITION.active, false);
    const built = buildDefinition(seedEditor(firstSave.CREATE_INACTIVE_DEFINITION));
    assert.equal(built.active, false);

    const html = await render(components.AutomationDetail, {
      name: '',
      seedDefinition: firstSave.CREATE_INACTIVE_DEFINITION,
    });
    assert.match(html, /New automation/);
    assert.match(html, /This automation is inactive; saving keeps it inactive\./);
  });
});
