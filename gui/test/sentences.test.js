// The console's sentences must be true in every state the engine publishes (wave 6 critic,
// objections 4, 5, 6 and 8). One group per objection, each asserting the exact rendered text.
//
// Payloads are the engine's own. A `conditions_failed` detail is the engine's `stringify` output,
// byte for byte as the critic's probe recorded it and as `dist/automations.js` produces it; a
// summary is what `publishState` writes.
process.env.TZ = 'Europe/Berlin';

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

import * as describeModule from '../src/describe.js';
import { nextFireView } from '../src/format.js';

const { describeEvent } = describeModule;

let server;
let components;

before(async () => {
  globalThis.document = { baseURI: 'http://localhost/' };
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  components = {
    AutomationList: (await server.ssrLoadModule('/src/components/AutomationList.vue')).default,
    AutomationDetail: (await server.ssrLoadModule('/src/components/AutomationDetail.vue')).default,
  };
});

after(async () => {
  await server?.close();
});

function render(component, props) {
  return renderToString(createSSRApp({ render: () => h(component, props) }));
}

function text(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}

// 12:00 Berlin on 17 November 2026.
const NOW = Date.parse('2026-11-17T11:00:00.000Z');
const LAMP = { entity: 'lamp', payload: 'turn_on' };
const DEFINITION = { trigger: [{ time: '07:30:00' }], action: [LAMP] };

describe('execute_once says what the engine keeps (objection 4)', () => {
  // The engine drops the spent instance from memory and keeps the definition in the file, so a
  // restart or a reload arms it again. The summary after the run, as the critic recorded it:
  // `{"name":"once","active":true,"kind":"time","last_run":{…,"outcome":"ran"}}`.
  const SPENT = { name: 'once', active: true, kind: 'time', entities: ['lamp'], last_run: { at: '2026-11-17T06:00:00.000Z', outcome: 'ran' } };

  it('does not promise it will not fire again', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'once',
      summary: SPENT,
      definition: { execute_once: true, ...DEFINITION },
      now: NOW,
    });
    assert.match(
      text(html),
      /next fire Last ran at 7:00:00 AM\. The definition this page loaded is set to run once, then stop until re-armed\. If the extension still has it on, it dropped the trigger that ran and remembers that across a restart and a Reload, and it does not publish whether another trigger of this automation is still armed\. Saving it, or changing its definition, arms it again\./,
    );
    assert.doesNotMatch(html, /will not fire again/);
    // W2-2: the engine's key is not a word a householder reads; the editor's own wording is.
    assert.doesNotMatch(text(html), /execute_once/);
    assert.match(text(html), /run once, then stop until re-armed/);
  });

  it('is the same sentence from the view, with a cell word that does not claim it is over', () => {
    const view = nextFireView(SPENT, NOW, { executeOnce: true });
    assert.equal(
      view.reason,
      'Last ran at 7:00:00 AM. The definition this page loaded is set to run once, then stop until re-armed. If the extension still has it on, it dropped the trigger that ran and remembers that across a restart and a Reload, and it does not publish whether another trigger of this automation is still armed. Saving it, or changing its definition, arms it again.',
    );
    assert.equal(view.short, 'may be spent');
  });
});

describe('disabled and failed come from the published state, and a guess says so (objection 5)', () => {
  const FIRE = '2026-11-18T06:30:00.000Z';

  it('does not call an automation disabled while the engine publishes its next fire', async () => {
    // Enabled from another tab after this page loaded: the page still holds `active: false`.
    const html = await render(components.AutomationDetail, {
      name: 'c',
      summary: { name: 'c', active: true, kind: 'time', entities: [], next_fire: FIRE },
      definition: { active: false, ...DEFINITION },
      now: NOW,
    });
    assert.match(html, /fd-pill--ok[^>]*>\s*active\s*</);
    assert.match(text(html), /next fire 11\/18\/2026, 7:30:00 AM · in 20 h/);
    assert.doesNotMatch(html, /Disabled|disabled<|failed/);
  });

  it('names both causes for a definition that reads on while the engine publishes it inactive', async () => {
    // The page holds `active: true` and the engine publishes inactive: either the definition was
    // disabled after this copy was read, or the engine rejected it at load. The page cannot tell
    // them apart, so it says both and points at Edit rather than asserting a stale copy.
    const html = await render(components.AutomationDetail, {
      name: 'c',
      summary: { name: 'c', active: false, kind: 'time', entities: [] },
      definition: DEFINITION,
      now: NOW,
    });
    assert.doesNotMatch(html, />\s*failed\s*</);
    assert.match(html, /fd-pill--crit[^>]*>\s*not armed\s*</);
    assert.equal(
      text(html).match(/next fire (.*?) Definition/)?.[1],
      'Not armed: it is disabled in its definition, or the extension rejected it when it loaded it. Open Edit to see which.',
    );
    assert.doesNotMatch(html, /not the definition the extension holds/);
    assert.doesNotMatch(html, /Open it to see which/);
  });

  it('still says disabled when the published state and the definition agree', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'c',
      summary: { name: 'c', active: false, kind: 'time', entities: [] },
      definition: { active: false, ...DEFINITION },
      now: NOW,
    });
    assert.match(html, /<span class="fd-pill"[^>]*>\s*disabled\s*</);
    assert.match(text(html), /next fire Disabled: active is false in the definition this page loaded, and the extension publishes no next fire\./);
  });
});

describe('a passed stamp does not blame the extension for the console\'s outage (objection 6)', () => {
  const PASSED = { name: 'wake up', active: true, kind: 'time', entities: [], next_fire: '2026-11-17T06:30:00.000Z' };

  it('says in the list that the console stopped hearing', async () => {
    const html = await render(components.AutomationList, { automations: [PASSED], loaded: true, connected: true, listState: 'stale', now: NOW });
    assert.match(html, /<span class="fd-muted">last known: was 7:30:00 AM<\/span>/);
    assert.match(
      html,
      /title="Last known next fire was 7:30:00 AM \(Europe\/Berlin\); that time has passed and the console has not heard from the extension since the connection dropped\."/,
    );
    assert.doesNotMatch(html, /extension has not published a newer one/);
  });

  it('says it on the detail page', async () => {
    const html = await render(components.AutomationDetail, { name: 'wake up', summary: PASSED, definition: DEFINITION, stale: true, now: NOW });
    assert.match(
      text(html),
      /next fire last known: was 7:30:00 AM · times shown in Europe\/Berlin · that time has passed and the console has not heard from the extension since the connection dropped/,
    );
    assert.doesNotMatch(html, /extension has not published a newer one/);
  });

  it('keeps the extension as the actor while the console is listening', async () => {
    const html = await render(components.AutomationDetail, { name: 'wake up', summary: PASSED, definition: DEFINITION, now: NOW });
    assert.match(text(html), /next fire was 7:30:00 AM · times shown in Europe\/Berlin · that time has passed on this browser's clock and the extension has published no newer one/);
  });
});

describe('a failed condition is worded, from the text the engine really records (objection 8)', () => {
  // Recorded by the critic's probe and reproduced from `dist/automations.js`: the event carries
  // `stringify(condition)`, a JS-literal-like string, never JSON.
  const failed = (detail, index = 0) => ({ type: 'conditions_failed', conditions: [{ index, result: false, detail }] });

  it('words a weekday condition', () => {
    assert.equal(describeEvent(failed("{ weekday: [ 'fri' ] }")), 'Condition 1 not met: on fri');
  });

  it('words a weekday and a span, as the critic recorded them', () => {
    assert.equal(
      describeEvent(failed("{ weekday: [ 'mon' ], between: '20:00:00-06:00:00' }")),
      'Condition 1 not met: between 20:00:00-06:00:00, on mon',
    );
  });

  it('words an entity condition and names the device', () => {
    const devices = [{ friendly_name: 'Hall lamp', ieee_address: '0x00158d0001a2b3c4' }];
    assert.equal(
      describeEvent(failed("{ entity: '0x00158d0001a2b3c4', attribute: 'state', not_equal: 'OFF' }", 1), { devices }),
      'Condition 2 not met: Hall lamp — attribute state, is not “OFF”',
    );
  });

  it('never prints the engine debug dump', () => {
    for (const detail of ["{ weekday: [ 'fri' ] }", "{ entity: 'door', state: 'CLOSED' }", "{ after: '08:00:00', before: '22:00:00' }"]) {
      assert.doesNotMatch(describeEvent(failed(detail)), /[{}[\]]/, detail);
    }
  });

  it('renders on the detail page history', async () => {
    const history = [{ at: '2026-11-17T10:00:00.000Z', type: 'conditions_failed', name: 'wake up', conditions: [{ index: 0, result: false, detail: "{ weekday: [ 'fri' ] }" }] }];
    const html = await render(components.AutomationDetail, { name: 'wake up', summary: { name: 'wake up', active: true, kind: 'time', entities: [] }, definition: DEFINITION, history, now: NOW });
    assert.match(text(html), /conditions not met Condition 1 not met: on fri/);
  });

  it('reads only the engine\'s object shape, and leaves prose to the prose path', () => {
    assert.deepEqual(describeModule.parseEngineObject("{ weekday: [ 'mon', 'tue' ], above: 20.5, flag: true }"), { weekday: ['mon', 'tue'], above: 20.5, flag: true });
    assert.equal(describeModule.parseEngineObject('time condition is false for weekday: { x }'), undefined);
    assert.equal(describeModule.parseEngineObject("{ weekday: [ 'fri' ] } trailing"), undefined);
    assert.equal(
      describeEvent(failed('event condition is false for entity #lamp#')),
      'Condition 1 not met: event condition is false for entity “lamp”',
    );
  });
});
