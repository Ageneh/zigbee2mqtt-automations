import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { CONFLICT_MESSAGE, duplicateMessage } from '../src/saveFlow.js';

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
    AutomationDetail: (await server.ssrLoadModule('/src/components/AutomationDetail.vue')).default,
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
  // why nothing ran, which is that the conditions were not met.
  it('explains that nothing ran because the conditions did not pass', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'Hall',
      definition: { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] },
      runResult: { ran: false, actions: [] },
    });
    assert.match(html, /nothing ran/);
    assert.match(html, /The conditions did not pass, so nothing ran\./);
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

  // WP-06: an inactive automation is not registered, so Run now used to answer "not registered" —
  // a dead end. The button is disabled instead, and still offered on an active automation.
  it('disables Run now on an inactive automation and only then', async () => {
    const definition = { trigger: [{ entity: 'lamp_hall' }], action: [{ entity: 'lamp_hall', payload: 'toggle' }] };
    const inactive = await render(components.AutomationDetail, { name: 'Hall', definition: { ...definition, active: false } });
    const active = await render(components.AutomationDetail, { name: 'Hall', definition: { ...definition, active: true } });
    assert.match(inactive, /<button[^>]*disabled[^>]*>\s*Run now\s*<\/button>/);
    assert.doesNotMatch(active, /<button[^>]*disabled[^>]*>\s*Run now\s*<\/button>/);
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
});
