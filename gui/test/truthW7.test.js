// Five rendered sentences the wave 7 critic found untrue in states the engine publishes today
// (objections 4, 5, 9, 10 and 11 of data/z2auto-w7-critic/report.md). One group per objection, each
// asserting the exact rendered text from a payload the engine really emits.
//
// Payloads are the summaries `publishState` writes (`src/automations.ts`: name, active, kind,
// entities, next_fire, last_run, last_error, pending_for), copied from the critic's probes. The
// engine publishes no reason for a missing next fire and no count of registered triggers, so where
// the console cannot know, the expected sentence says so.
process.env.TZ = 'Europe/Berlin';

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

import { nextFireView } from '../src/format.js';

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

const LAMP = { entity: 'lamp', payload: 'turn_on' };
// 22:00 Berlin on 15 June 2026, a few hours after the critic's spent sunset one-shot ran.
const SUMMER = Date.parse('2026-06-15T20:00:00.000Z');
// 12:00 Berlin on 17 November 2026.
const NOW = Date.parse('2026-11-17T11:00:00.000Z');

const SPENT_SUN_ONCE = {
  name: 'once_sun',
  active: true,
  kind: 'suncalc',
  entities: [],
  last_run: { at: '2026-06-15T19:32:01.000Z', outcome: 'ran' },
};
const SUN_DEFINITION = { execute_once: true, trigger: [{ time: 'sunset', latitude: 52.5, longitude: 13.4 }], action: [LAMP] };

const ONE_SHOT_SENTENCE =
  'Last ran at 9:32:01 PM. The definition this page loaded is set to run once, then stop until re-armed. If the extension still has it on, it dropped the trigger that ran and remembers that across a restart and a Reload, and it does not publish whether another trigger of this automation is still armed. Saving it, or changing its definition, arms it again.';

describe('objection 4: a spent one-shot is not a sun event that does not occur', () => {
  it('says the automation already ran, not that the sun does not reach sunset', async () => {
    const html = await render(components.AutomationDetail, { name: 'once_sun', summary: SPENT_SUN_ONCE, definition: SUN_DEFINITION, now: SUMMER });
    assert.equal(text(html).match(/next fire (.*?) Definition/)?.[1], ONE_SHOT_SENTENCE);
    assert.doesNotMatch(html, /does not reach/);
  });

  it('makes no claim about a season or an event that does not occur when it cannot know', async () => {
    // London nadir on 21 December: nadir happens every 24 h, and the old sentence said "in winter".
    const winter = Date.parse('2026-12-21T12:00:00.000Z');
    const london = { time: 'nadir', latitude: 51.5, longitude: -0.12 };
    const html = await render(components.AutomationDetail, {
      name: 'night_light',
      summary: { name: 'night_light', active: true, kind: 'suncalc', entities: [] },
      definition: { trigger: [london], action: [LAMP] },
      now: winter,
    });
    assert.equal(
      text(html).match(/next fire (.*?) Definition/)?.[1],
      'The extension published no next fire for the “nadir” trigger at 51.5, -0.12 and no reason for it; the sun event may not occur there today.',
    );
  });

  it('does not name a northern season for a southern place', async () => {
    // Ushuaia in December: the old sentence said "in winter" for the southern summer.
    const html = await render(components.AutomationDetail, {
      name: 'dusk',
      summary: { name: 'dusk', active: true, kind: 'suncalc', entities: [] },
      definition: { trigger: [{ time: 'night', latitude: -54.8, longitude: -68.3 }], action: [LAMP] },
      now: Date.parse('2026-12-15T12:00:00.000Z'),
    });
    assert.doesNotMatch(html, /winter|summer|spring|autumn/);
    assert.match(text(html), /next fire The extension published no next fire for the “night” trigger at -54\.8, -68\.3 and no reason for it;/);
  });
});

describe('objection 5: the one-shot sentence says what the console knows, not what it infers', () => {
  it('words a spent one-shot as the page\'s copy of the definition, with the real ways to re-arm it', () => {
    const view = nextFireView(SPENT_SUN_ONCE, SUMMER, { executeOnce: true });
    assert.equal(view.reason, ONE_SHOT_SENTENCE);
    assert.equal(view.short, 'may be spent');
  });

  it('is the same sentence for a two-entity one-shot where one entity fired and the other is still armed', async () => {
    // The engine publishes the same summary whether or not another trigger instance is registered.
    const html = await render(components.AutomationDetail, {
      name: 'either_button',
      summary: { name: 'either_button', active: true, kind: 'event', entities: ['button_a', 'button_b'], last_run: { at: '2026-06-15T19:32:01.000Z', outcome: 'ran' } },
      definition: { execute_once: true, trigger: [{ entity: ['button_a', 'button_b'], action: 'single' }], action: [LAMP] },
      now: SUMMER,
    });
    assert.equal(text(html).match(/next fire (.*?) Definition/)?.[1], ONE_SHOT_SENTENCE);
  });

  it('does not promise a spent one-shot will fire: the row says "on event", not "when triggered"', async () => {
    // The list holds no definition, so it cannot tell a spent one-shot from an ordinary event
    // automation that has run before: both publish `{kind: 'event', last_run}` and no `next_fire`.
    const spent = { name: 'doorbell', active: true, kind: 'event', entities: ['bell'], last_run: { at: '2026-11-17T06:00:00.000Z', outcome: 'ran' } };
    const html = await render(components.AutomationList, { automations: [spent], loaded: true, connected: true, listState: 'live', now: NOW });
    assert.match(html, /<span class="fd-muted">on event<\/span>/);
    assert.match(
      html,
      /title="It has no scheduled time\. It runs when its event happens, unless it is set to run once, then stop until re-armed, and already ran; the extension does not publish whether it is spent\."/,
    );
    assert.doesNotMatch(html, /when triggered|It fires when its event happens/);
  });

  it('uses the same phrase for an event automation that has never run', () => {
    const view = nextFireView({ name: 'doorbell', active: true, kind: 'event', entities: ['bell'] }, NOW);
    assert.equal(view.short, 'on event');
    assert.equal(view.reason, 'It fires when its event happens, so it has no scheduled time.');
  });

  // The defect this change exists to fix: an event automation that had never run read "when
  // triggered" and the same automation after one run read "not scheduled", because it had fired
  // once. The phrase describes the trigger kind, not the run history, so both states agree.
  it('says one phrase for an event automation whether or not it has run', () => {
    const neverRun = nextFireView({ name: 'doorbell', active: true, kind: 'event' }, NOW);
    const hasRun = nextFireView({ name: 'doorbell', active: true, kind: 'event', last_run: { at: '2026-11-17T06:00:00.000Z', outcome: 'ran' } }, NOW);
    assert.equal(neverRun.short, 'on event');
    assert.equal(hasRun.short, 'on event');
    assert.equal(neverRun.short, hasRun.short);
  });
});

describe('objection 9: the record’s class decides how it reads, its age only whether it is current', () => {
  // The critic's S6: a late run recorded a record although the action ran, and three clean runs
  // later `last_error` is still published. The engine now says which class it is, so a late fire is
  // stated as a late fire whatever its age; the age decides only which of two failures is current.
  const LATE_THREE_RUNS_AGO = {
    name: 'morning',
    active: true,
    kind: 'time',
    entities: ['lamp'],
    next_fire: '2026-11-18T06:00:00.000Z',
    last_run: { at: '2026-11-17T06:00:00.000Z', outcome: 'ran' },
    last_error: {
      at: '2026-11-14T06:04:30.000Z',
      kind: 'late',
      message: 'time trigger 08:00:00 should have fired at 08:00:00, the clock passed it by 270 s; running it late',
      trigger: { time: '08:00:00', due_at: '2026-11-14T06:00:00.000Z', late_ms: 270_000 },
    },
  };

  it('states a late fire as a late fire, and keeps it out of the critical pill', async () => {
    const html = await render(components.AutomationList, { automations: [LATE_THREE_RUNS_AGO], loaded: true, connected: true, listState: 'live', now: NOW });
    assert.doesNotMatch(html, /fd-pill--crit/);
    assert.match(text(html), /Ran late 11\/14\/2026 The 08:00:00 trigger fired 5 min late\./);
    assert.doesNotMatch(text(html), /Last error 11\/14\/2026|Error before the last run/);
  });

  const FAILED = {
    ...LATE_THREE_RUNS_AGO,
    last_error: { at: '2026-11-14T06:04:30.000Z', kind: 'error', message: 'Action 1 payload off is not a valid payload for #0x00158d0000000003#' },
  };

  it('labels a failure older than the last run as before it, and keeps it out of the critical pill', async () => {
    const html = await render(components.AutomationList, { automations: [FAILED], loaded: true, connected: true, listState: 'live', now: NOW });
    assert.doesNotMatch(html, /fd-pill--crit/);
    assert.match(text(html), /Error before the last run 11\/14\/2026 Action 1 payload off/);
    assert.doesNotMatch(text(html), /Last error 11\/14\/2026/);
  });

  it('still shows a failure newer than the last run as the last error, in the critical pill', async () => {
    const failing = { ...FAILED, last_error: { ...FAILED.last_error, at: '2026-11-17T09:00:00.000Z' } };
    const html = await render(components.AutomationList, { automations: [failing], loaded: true, connected: true, listState: 'live', now: NOW });
    assert.match(html, /<span class="fd-pill--crit fd-pill" title="10:00:00 AM">2 h ago<\/span>/);
    assert.match(text(html), /Last error 2 h ago Action 1 payload off/);
  });
});

describe('objection 10: a passed stamp does not blame the extension for the browser\'s clock', () => {
  // The browser clock is two minutes fast, one minute before a healthy fire at 07:30 Berlin.
  const HEALTHY = { name: 'wake up', active: true, kind: 'time', entities: [], next_fire: '2026-11-17T06:30:00.000Z' };
  const BROWSER_AHEAD = Date.parse('2026-11-17T06:31:00.000Z');
  const SENTENCE = 'that time has passed on this browser\'s clock and the extension has published no newer one';

  it('says whose clock judged it, on the detail page', async () => {
    const html = await render(components.AutomationDetail, { name: 'wake up', summary: HEALTHY, definition: { trigger: [{ time: '07:30:00' }], action: [LAMP] }, now: BROWSER_AHEAD });
    assert.match(text(html), new RegExp(`next fire was 7:30:00 AM · times shown in Europe/Berlin · ${SENTENCE} · a browser clock that runs ahead looks the same`));
  });

  it('says it in the list tooltip', async () => {
    const html = await render(components.AutomationList, { automations: [HEALTHY], loaded: true, connected: true, listState: 'live', now: BROWSER_AHEAD });
    assert.match(
      text(html.replace(/ title="/g, ' > ').replace(/"/g, ' ')),
      new RegExp(`Next fire was 7:30:00 AM \\(Europe/Berlin\\); ${SENTENCE}\\. A browser clock that runs ahead looks the same\\.`),
    );
  });

  it('puts the same sentence in the view', () => {
    assert.equal(
      nextFireView(HEALTHY, BROWSER_AHEAD).reason,
      `Next fire was 7:30:00 AM; ${SENTENCE}. A browser clock that runs ahead looks the same.`,
    );
  });
});

describe('objection 11: Run now does not promise nothing is spent', () => {
  const ACTIVE = { name: 'once', active: true, kind: 'time', entities: [], next_fire: '2026-11-18T06:00:00.000Z' };

  it('says a run spends an execute_once automation', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'once',
      summary: ACTIVE,
      definition: { execute_once: true, trigger: [{ time: '07:00:00' }], action: [LAMP] },
      now: NOW,
    });
    assert.match(
      text(html),
      /Runs the actions now, without waiting for the trigger\. It is set to run once, then stop until re-armed, so a run spends it until zigbee2mqtt restarts or it is reloaded, disabled and enabled, or saved\./,
    );
  });

  it('keeps the plain sentence for an automation that is not execute_once', async () => {
    const html = await render(components.AutomationDetail, { name: 'once', summary: ACTIVE, definition: { trigger: [{ time: '07:00:00' }], action: [LAMP] }, now: NOW });
    assert.match(text(html), /Runs the actions now, without waiting for the trigger\./);
    assert.doesNotMatch(text(html), /execute_once|spends it/);
  });
});
