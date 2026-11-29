// What the console says about an automation must match what the engine published.
//
// One test per case the wave-5 critic raised (objections 7 and 8). Each asserts the exact rendered
// sentence, so a screen that goes back to explaining the wrong thing fails here by name.
process.env.TZ = 'Europe/Berlin';

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

import { describeEvent, eventTypeLabel } from '../src/describe.js';
import { readFileSync } from 'node:fs';

import { isStaleListState, nextFireView } from '../src/format.js';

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

/**
 * @param {import('vue').Component} component component to render
 * @param {Record<string, unknown>} props its props
 * @returns {Promise<string>} the rendered markup
 */
function render(component, props) {
  return renderToString(createSSRApp({ render: () => h(component, props) }));
}

/**
 * @param {string} html rendered markup
 * @returns {string} the text a person reads, tags removed and whitespace collapsed
 */
function text(html) {
  return html.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
}

// 12:00 Berlin on 17 November 2026.
const NOW = Date.parse('2026-11-17T11:00:00.000Z');
const LAMP = { entity: 'lamp', payload: 'turn_on' };
const TIME_DEFINITION = { trigger: [{ time: '07:30:00' }], action: [LAMP] };
// 07:30 Berlin this morning: the stamp the engine published before it stopped republishing.
const PAST_FIRE = '2026-11-17T06:30:00.000Z';
const ROW = { name: 'wake up', active: true, kind: 'time', next_fire: PAST_FIRE, entities: [] };

describe('a past next fire is not shown as upcoming (objection 7)', () => {
  it('reads "was 07:30" in the list cell, never "5 h ago"', async () => {
    const html = await render(components.AutomationList, { automations: [ROW], loaded: true, connected: true, now: NOW });
    assert.match(html, /<td class="fd-value"[^>]*><span class="fd-muted">was 7:30:00 AM<\/span><\/td>/);
    assert.doesNotMatch(html, /5 h ago/);
  });

  it('puts the whole sentence in the cell tooltip, with the zone', async () => {
    const html = await render(components.AutomationList, { automations: [ROW], loaded: true, connected: true, now: NOW });
    assert.match(
      html,
      /title="Next fire was 7:30:00 AM \(Europe\/Berlin\); that time has passed on this browser&#39;s clock and the extension has published no newer one\. A browser clock that runs ahead looks the same\."/,
    );
  });

  it('says the same on the detail page', async () => {
    const html = await render(components.AutomationDetail, { name: 'wake up', summary: ROW, definition: TIME_DEFINITION, now: NOW });
    assert.match(text(html), /next fire was 7:30:00 AM · times shown in Europe\/Berlin · that time has passed on this browser's clock and the extension has published no newer one/);
    assert.doesNotMatch(html, /· 5 h ago/);
  });

  it('invents no time: the view carries the published instant and nothing else', () => {
    const view = nextFireView({ active: true, kind: 'time', next_fire: PAST_FIRE }, NOW);
    assert.equal(view.at, PAST_FIRE);
    assert.equal(view.past, true);
  });
});

describe('a next fire from a state that went stale is shown as last known (objection 7)', () => {
  const FUTURE_ROW = { ...ROW, next_fire: '2026-11-17T11:47:00.000Z' };

  it('says "last known" in the list cell when the shell reports the state stale', async () => {
    const html = await render(components.AutomationList, {
      automations: [FUTURE_ROW],
      loaded: true,
      connected: true,
      listState: 'stale',
      now: NOW,
    });
    assert.match(html, /<td class="fd-value"[^>]*><span class="fd-muted">last known: in 47 min<\/span><\/td>/);
    assert.match(
      html,
      /title="Last known next fire: 12:47:00 PM \(Europe\/Berlin\); the console has not heard from the extension since the connection dropped\."/,
    );
  });

  it('says it on the detail page when the page is told the state is stale', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'wake up',
      summary: FUTURE_ROW,
      definition: TIME_DEFINITION,
      stale: true,
      now: NOW,
    });
    assert.match(text(html), /next fire last known: 12:47:00 PM · in 47 min · times shown in Europe\/Berlin · the console has not heard from the extension since the connection dropped/);
  });

  it('the list and the detail card agree on staleness from one list state', async () => {
    for (const [listState, marked] of [
      ['stale', true],
      ['ready', false],
    ]) {
      // One fixture: the shell's single list state, handed to both surfaces the way App.vue does.
      const list = text(await render(components.AutomationList, { automations: [FUTURE_ROW], loaded: true, connected: true, listState, now: NOW }));
      const detail = text(
        await render(components.AutomationDetail, {
          name: 'wake up',
          summary: FUTURE_ROW,
          definition: TIME_DEFINITION,
          stale: isStaleListState(listState),
          now: NOW,
        }),
      );
      assert.equal(/last known: in 47 min/.test(list), marked, `list for ${listState}: ${list}`);
      assert.equal(/next fire last known: 12:47:00 PM · in 47 min/.test(detail), marked, `detail for ${listState}: ${detail}`);
      assert.equal(/the console has not heard from the extension since the connection dropped/.test(detail), marked, `detail sentence for ${listState}`);
    }
  });

  it('the shell hands the detail page the same stale answer it hands the list', () => {
    // App.vue is mounted by a browser only (its work starts in onMounted), so the wiring is checked
    // at the source: both children take their answer from the shell's one `listState`.
    const shell = readFileSync(new URL('../src/App.vue', import.meta.url), 'utf8');
    const detailTag = shell.match(/<AutomationDetail[\s\S]*?\/>/)?.[0] ?? '';
    const listTag = shell.match(/<AutomationList[\s\S]*?\/>/)?.[0] ?? '';
    assert.match(detailTag, /:stale="isStaleListState\(listState\)"/, 'the detail page is told whether the state is stale');
    assert.match(listTag, /:list-state="listState"/, 'the list is handed the same list state');
  });

  it('keeps a live state unmarked', async () => {
    const html = await render(components.AutomationList, { automations: [FUTURE_ROW], loaded: true, connected: true, now: NOW });
    assert.match(html, /<td class="fd-value"[^>]*><span>in 47 min<\/span><\/td>/);
    assert.doesNotMatch(html, /last known/);
  });
});

describe('a stale state that never had a connection does not claim a dropped one', () => {
  const NEVER = 'the console has not heard from the extension yet';
  const DROPPED = 'the console has not heard from the extension since the connection dropped';

  it('says it for a last-known past stamp in the list tooltip', async () => {
    const html = await render(components.AutomationList, {
      automations: [ROW],
      loaded: true,
      connected: true,
      listState: 'stale',
      hasConnected: false,
      now: NOW,
    });
    assert.ok(html.includes(`title="Last known next fire was 7:30:00 AM (Europe/Berlin); that time has passed and ${NEVER}."`), 'the tooltip names a console that never connected');
    assert.doesNotMatch(html, /since the connection dropped/);
  });

  it('says it for a last-known future stamp in the list tooltip', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ ...ROW, next_fire: '2026-11-17T11:47:00.000Z' }],
      loaded: true,
      connected: true,
      listState: 'stale',
      hasConnected: false,
      now: NOW,
    });
    assert.ok(html.includes(`title="Last known next fire: 12:47:00 PM (Europe/Berlin); ${NEVER}."`), 'the tooltip names a console that never connected');
    assert.doesNotMatch(html, /since the connection dropped/);
  });

  it('says it on the detail page for a past stamp', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'wake up',
      summary: ROW,
      definition: TIME_DEFINITION,
      stale: true,
      hasConnected: false,
      now: NOW,
    });
    assert.match(text(html), /that time has passed and the console has not heard from the extension yet/);
    assert.doesNotMatch(text(html), /since the connection dropped/);
  });

  it('says it on the detail page for a future stamp', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'wake up',
      summary: { ...ROW, next_fire: '2026-11-17T11:47:00.000Z' },
      definition: TIME_DEFINITION,
      stale: true,
      hasConnected: false,
      now: NOW,
    });
    assert.match(
      text(html),
      /next fire last known: 12:47:00 PM · in 47 min · times shown in Europe\/Berlin · the console has not heard from the extension yet/,
    );
    assert.doesNotMatch(text(html), /since the connection dropped/);
  });

  it('keeps the dropped sentence once a connection was established', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'wake up',
      summary: ROW,
      definition: TIME_DEFINITION,
      stale: true,
      hasConnected: true,
      now: NOW,
    });
    assert.match(text(html), new RegExp(`that time has passed and ${DROPPED}`));
  });

  it('decides the wording once, in nextFireView, for every renderer', () => {
    assert.match(nextFireView(ROW, NOW, { stale: true, hasConnected: false }).reason, new RegExp(`${NEVER}\\.$`));
    assert.match(nextFireView(ROW, NOW, { stale: true, hasConnected: true }).reason, new RegExp(`${DROPPED}\\.$`));
  });
});

describe('a failed condition says which condition and that it was not met (objection 8)', () => {
  it('names the condition that failed, not the first one', () => {
    const event = {
      type: 'conditions_failed',
      conditions: [
        { index: 0, result: true, detail: "{ entity: 'door', state: 'CLOSED' }" },
        { index: 1, result: false, detail: "{ entity: 'lamp', attribute: 'state', not_equal: 'OFF' }" },
      ],
    };
    assert.equal(describeEvent(event), 'Condition 2 not met: lamp — attribute state, is not “OFF”');
  });

  it('keeps the engine prose for a detail that is not JSON', () => {
    const event = {
      type: 'conditions_failed',
      conditions: [{ index: 0, result: false, detail: 'event condition is false for entity #lamp#' }],
    };
    assert.equal(describeEvent(event), 'Condition 1 not met: event condition is false for entity “lamp”');
  });

  it('renders in the history of the detail page', async () => {
    const history = [
      {
        at: '2026-11-17T10:00:00.000Z',
        type: 'conditions_failed',
        conditions: [{ index: 0, result: false, detail: "{ entity: 'lamp', state: 'OFF' }" }],
      },
    ];
    const html = await render(components.AutomationDetail, { name: 'wake up', summary: ROW, definition: TIME_DEFINITION, history, now: NOW });
    assert.match(text(html), /conditions not met Condition 1 not met: lamp — is “OFF”/);
  });
});

describe('a completed run says what it did (objection 8)', () => {
  it('says "nothing to do" for a run whose outcome is nothing_to_do, in the list', async () => {
    const row = { ...ROW, next_fire: '2026-11-17T11:47:00.000Z', last_run: { at: '2026-11-17T10:00:00.000Z', outcome: 'nothing_to_do' } };
    const html = await render(components.AutomationList, { automations: [row], loaded: true, connected: true, now: NOW });
    assert.match(html, /<span class="fd-muted">· nothing to do<\/span>/);
    assert.doesNotMatch(html, /nothing_to_do/);
  });

  it('says a finished execute_once automation is done, not that nothing was published', async () => {
    const summary = { name: 'once', active: true, kind: 'time', last_run: { at: '2026-11-17T06:30:00.000Z', outcome: 'ran' } };
    const html = await render(components.AutomationDetail, {
      name: 'once',
      summary,
      definition: { execute_once: true, trigger: [{ time: '07:30:00' }], action: [LAMP] },
      now: NOW,
    });
    assert.match(text(html), /next fire Last ran at 7:30:00 AM\. The definition this page loaded is set to run once, then stop until re-armed\. If the extension still has it on, it dropped the trigger that ran and remembers that across a restart and a Reload, and it does not publish whether another trigger of this automation is still armed\. Saving it, or changing its definition, arms it again\./);
    assert.doesNotMatch(html, /has not published a next fire/);
  });
});

describe('a missed trigger says it was missed (objection 8)', () => {
  const MISSED = {
    at: '2026-11-17T09:00:00.000Z',
    name: 'wake up',
    type: 'missed',
    trigger: { kind: 'time', time: '07:30:00', due_at: '2026-11-17T06:30:00.000Z' },
    error: 'time trigger 07:30:00 should have fired at 2026-11-17T06:30:00.000Z, the clock passed it by 150 min; skipped as missed',
  };

  it('describes the event with the trigger time and the due instant', () => {
    assert.equal(describeEvent(MISSED, { now: NOW }), 'time 07:30:00 was due at 7:30:00 AM and was skipped as missed; the action did not run');
  });

  it('labels the event "missed"', () => {
    assert.equal(eventTypeLabel('missed'), 'missed');
  });

  it('renders in the history of the detail page, with the warning pill', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'wake up',
      summary: ROW,
      definition: TIME_DEFINITION,
      history: [MISSED],
      now: NOW,
    });
    assert.match(html, /fd-pill--warn[^>]*>\s*missed\s*</);
    assert.match(text(html), /missed time 07:30:00 was due at 7:30:00 AM and was skipped as missed; the action did not run/);
  });
});

describe('a disabled automation and a rejected one are told apart (objection 8)', () => {
  const DISABLED_DEFINITION = { active: false, trigger: [{ time: '07:30:00' }], action: [LAMP] };
  const INACTIVE_SUMMARY = { name: 'wake up', active: false, kind: 'time' };

  it('says "Disabled" on the detail page when the definition turns it off', async () => {
    const html = await render(components.AutomationDetail, { name: 'wake up', summary: INACTIVE_SUMMARY, definition: DISABLED_DEFINITION, now: NOW });
    assert.match(text(html), /next fire Disabled: active is false in the definition this page loaded, and the extension publishes no next fire\./);
  });

  it('names both causes on the detail page when the definition is on but the engine published it inactive', async () => {
    const html = await render(components.AutomationDetail, { name: 'wake up', summary: INACTIVE_SUMMARY, definition: TIME_DEFINITION, now: NOW });
    assert.match(
      text(html),
      /next fire Not armed: it is disabled in its definition, or the extension rejected it when it loaded it\. Open Edit to see which\./,
    );
    assert.doesNotMatch(html, /not the definition the extension holds/);
    assert.doesNotMatch(html, /Open it to see which/);
    assert.match(html, /fd-pill--crit[^>]*>\s*not armed\s*</);
    assert.doesNotMatch(html, />\s*active\s*</);
  });

  it('does not claim either in the list, which holds only the summary', async () => {
    const html = await render(components.AutomationList, { automations: [INACTIVE_SUMMARY], loaded: true, connected: true, now: NOW });
    assert.match(
      html,
      /title="Not armed: it is disabled in its definition or the extension rejected it when it loaded it\. Open it to see which\."/,
    );
    assert.doesNotMatch(html, /Open Edit to see which/);
  });
});
