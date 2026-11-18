// The next fire the console shows is the one the extension published.
//
// The console used to compute the instant itself, in the browser's calendar, while the extension
// schedules in the host's. A viewer in another zone therefore read a different moment, and on the
// two days a year the clock moves it read a time the engine would not honour. These cases pin the
// rule that replaced it: render the published stamp, show none for an automation the engine does not
// arm, and say why when there is none.
//
// The process zone is fixed to Europe/Berlin so a reader can tell the published instant (UTC) from
// the words the viewer reads (local).
process.env.TZ = 'Europe/Berlin';

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

import { engineAcceptsTime, nextFireView, zoneLabel } from '../src/format.js';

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

describe('zoneLabel', () => {
  it('names the zone the console renders times in', () => {
    assert.equal(zoneLabel(), 'Europe/Berlin');
  });
});

describe('engineAcceptsTime', () => {
  // What `matchTimeString` accepts: exactly HH:MM:SS, each field two digits and in range.
  it('accepts the one shape the engine arms', () => {
    assert.equal(engineAcceptsTime('00:00:00'), true);
    assert.equal(engineAcceptsTime('23:59:59'), true);
    assert.equal(engineAcceptsTime('07:30:00'), true);
  });

  it('refuses every shape the engine refuses', () => {
    assert.equal(engineAcceptsTime('07:30'), false, 'the engine needs seconds');
    assert.equal(engineAcceptsTime('7:30:00'), false, 'single-digit hour');
    assert.equal(engineAcceptsTime('24:00:00'), false, 'hour out of range');
    assert.equal(engineAcceptsTime('07:60:00'), false, 'minute out of range');
    assert.equal(engineAcceptsTime('07:30:60'), false, 'second out of range');
    assert.equal(engineAcceptsTime('sunset'), false);
    assert.equal(engineAcceptsTime(undefined), false);
  });
});

describe('nextFireView', () => {
  const NOW = Date.parse('2026-11-17T12:00:00.000Z');

  it('returns the published instant, flagged when it has passed', () => {
    assert.deepEqual(nextFireView({ active: true, next_fire: '2026-11-17T12:47:00.000Z' }, NOW), {
      at: '2026-11-17T12:47:00.000Z',
      past: false,
    });
    const past = nextFireView({ active: true, next_fire: '2026-11-17T11:00:00.000Z' }, NOW);
    assert.equal(past.at, '2026-11-17T11:00:00.000Z');
    assert.equal(past.past, true);
    assert.match(past.short, /^was /);
  });

  it('shows none for an inactive automation even when a stamp is still in hand', () => {
    const view = nextFireView({ active: false, next_fire: '2026-11-17T12:47:00.000Z' }, NOW);
    assert.equal(view.at, undefined);
    assert.equal(view.short, 'inactive');
    assert.match(view.reason, /^Not armed: it is disabled in its definition or the extension rejected it/);
  });

  // W13: an automation the extension refused at load used to read as merely inactive, with the real
  // reason only in the reload answer. The summary now publishes it, and the sentence says it.
  it('says why the extension rejected an automation, in the words the detail card uses', () => {
    const view = nextFireView(
      { active: false, load_error: { path: 'trigger[0]', message: 'trigger has none of action, attribute or state' } },
      NOW,
    );
    assert.equal(view.at, undefined);
    assert.equal(view.short, 'rejected');
    assert.equal(view.reason, 'Not armed: the extension rejected it when it loaded it (Trigger 1): trigger has none of action, attribute or state.');
  });

  // The positive control: a definition whose own `active` is off is disabled for its own reason,
  // even when the summary also carried a rejection from an earlier load.
  it('still says disabled when the definition itself is switched off', () => {
    const view = nextFireView(
      { active: false, load_error: { path: 'trigger[0]', message: 'trigger has none of action, attribute or state' } },
      NOW,
      { definitionActive: false },
    );
    assert.equal(view.short, 'disabled');
    assert.match(view.reason, /^Disabled: active is false in the definition this page loaded/);
  });

  it('explains an event trigger and an unpublished fire differently', () => {
    assert.equal(nextFireView({ active: true, kind: 'event' }, NOW).short, 'when triggered');
    assert.equal(nextFireView({ active: true, kind: 'time' }, NOW).short, 'not published');
  });

  it('uses the reason the engine published for an absent sun event', () => {
    const reason = 'The sunrise does not occur at latitude 69.65, longitude 18.96 on 2026-12-15, so this trigger is not armed today; it comes back next year.';
    const view = nextFireView({ active: true, kind: 'suncalc', no_next_fire_reason: reason }, NOW);
    assert.equal(view.reason, reason);
    assert.equal(view.short, 'not armed today');
    assert.equal(view.unexplained, undefined);
  });
});

// The published stamp for 02:30 Europe/Berlin the day the clock falls back: the first 02:30 is the
// summer-time one, and the engine publishes that instant.
const AUTUMN_FIRE = '2026-10-25T00:30:00.000Z';

describe('the list shows the published next fire', () => {
  const NOW = Date.parse('2026-03-29T03:31:00+02:00');

  const ROW = {
    name: 'wake up',
    active: true,
    kind: 'time',
    // 03:30 local tomorrow, as the extension published it.
    next_fire: '2026-03-30T01:30:00.000Z',
    last_run: null,
    last_error: null,
    entities: [],
  };

  it('renders the published instant rather than deriving one from the definition', async () => {
    const html = await render(components.AutomationList, {
      automations: [ROW],
      loaded: true,
      connected: true,
      now: NOW,
    });
    assert.match(html, /title="3\/30\/2026, 3:30:00 AM \(Europe\/Berlin\)"/, 'the tooltip is the published 03:30');
  });

  it('renders a published instant on the autumn day as the engine will fire it', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ ...ROW, next_fire: AUTUMN_FIRE }],
      loaded: true,
      connected: true,
      now: Date.parse('2026-10-24T12:00:00+02:00'),
    });
    assert.match(html, /title="10\/25\/2026, 2:30:00 AM \(Europe\/Berlin\)"/);
  });

  it('shows none for an inactive row and says why', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ ...ROW, active: false }],
      loaded: true,
      connected: true,
      now: NOW,
    });
    assert.doesNotMatch(html, /title="[^"]*3:30:00 AM/, 'no published fire is shown for an inactive row');
    assert.match(html, /<td class="fd-value"[^>]*title="Not armed: it is disabled in its definition or the extension rejected it when it loaded it\. Open it to see which\."/);
    assert.match(html, /<span class="fd-muted">inactive<\/span>/);
  });

  // W13: a rejected automation must not read as merely inactive. The cell says rejected and its
  // tooltip carries the reason, the same sentence the detail card shows.
  it('says why a rejected row is not armed', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ ...ROW, active: false, load_error: { path: 'trigger[0]', message: 'trigger has none of action, attribute or state' } }],
      loaded: true,
      connected: true,
      now: NOW,
    });
    assert.match(html, /<span class="fd-muted">rejected<\/span>/);
    assert.match(html, /title="Not armed: the extension rejected it when it loaded it \(Trigger 1\): trigger has none of action, attribute or state\."/);
  });

  it('shows a past published fire honestly', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ ...ROW, next_fire: '2026-03-29T00:30:00.000Z' }],
      loaded: true,
      connected: true,
      now: NOW,
    });
    assert.match(html, /<span class="fd-muted">was 1:30:00 AM<\/span>/, 'the cell reads the stamp as one that has passed');
    assert.doesNotMatch(html, /1 h ago/);
    assert.match(html, /title="Next fire was 1:30:00 AM \(Europe\/Berlin\); that time has passed on this browser&#39;s clock and the extension has published no newer one\. A browser clock that runs ahead looks the same\."/);
  });
});

describe('the detail page shows the next fire and why one is missing', () => {
  const NOW = Date.parse('2026-03-29T03:31:00+02:00');

  const SUMMARY = {
    name: 'wake up',
    active: true,
    kind: 'time',
    next_fire: '2026-03-30T01:30:00.000Z',
  };

  it('renders the published instant and the zone it is shown in', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'wake up',
      summary: SUMMARY,
      definition: { trigger: [{ time: '02:30:00' }], action: [{ entity: 'lamp', payload: 'turn_on' }] },
      now: NOW,
    });
    assert.match(html, /data-testid="next-fire"/);
    assert.match(html, /3\/30\/2026, 3:30:00 AM/);
    assert.match(html, /times shown in Europe\/Berlin/);
  });

  it('shows none for an inactive automation, even with a stale published stamp', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'wake up',
      summary: { ...SUMMARY, active: false },
      definition: { active: false, trigger: [{ time: '02:30:00' }], action: [{ entity: 'lamp', payload: 'turn_on' }] },
      now: NOW,
    });
    assert.match(html, /Disabled: active is false in the definition this page loaded, and the extension publishes no next fire\./);
    assert.doesNotMatch(html, /3\/30\/2026, 3:30:00 AM/);
  });

  it('shows a past published fire with the fact that it has passed', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'wake up',
      summary: { ...SUMMARY, next_fire: '2026-03-29T00:30:00.000Z' },
      definition: { trigger: [{ time: '02:30:00' }], action: [{ entity: 'lamp', payload: 'turn_on' }] },
      now: NOW,
    });
    assert.match(html, /was 1:30:00 AM/);
    assert.match(html, /that time has passed on this browser&#39;s clock and the extension has published no newer one/);
  });

  it('says why an active sun trigger has no next fire', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'night light',
      summary: { name: 'night light', active: true, kind: 'suncalc' },
      definition: {
        trigger: [{ time: 'night', latitude: 52.52, longitude: 13.405 }],
        action: [{ entity: 'lamp', payload: 'turn_on' }],
      },
    });
    assert.match(html, /The extension published no next fire for the “night” trigger at 52\.52, 13\.405 and no reason for it;/);
    assert.doesNotMatch(html, /does not reach|winter|spring|summer|autumn/);
  });

  it('shows the reason the engine published for an absent sun event', async () => {
    // The engine now says why itself: the summary carries `no_next_fire_reason` and the page must show
    // that sentence instead of the "no reason for it" fallback.
    const reason =
      'The sunrise does not occur at latitude 69.65, longitude 18.96 on 2026-12-15, so this trigger is not armed today; it comes back next year.';
    const html = await render(components.AutomationDetail, {
      name: 'winter sun',
      summary: { name: 'winter sun', active: true, kind: 'suncalc', no_next_fire_reason: reason },
      definition: { trigger: [{ time: 'sunrise', latitude: 69.65, longitude: 18.96 }], action: [{ entity: 'lamp', payload: 'turn_on' }] },
      now: NOW,
    });
    assert.match(html, /The sunrise does not occur at latitude 69\.65, longitude 18\.96 on 2026-12-15, so this trigger is not armed today; it comes back next year\./);
    assert.doesNotMatch(html, /no reason for it/);
  });

  it('says why a clock time the engine refuses never fires', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'wake up',
      summary: { name: 'wake up', active: true, kind: 'time' },
      definition: { trigger: [{ time: '07:30' }], action: [{ entity: 'lamp', payload: 'turn_on' }] },
      now: NOW,
    });
    assert.match(html, /The extension refuses the time “07:30”: a clock time must be written HH:MM:SS/);
  });

  it('says nothing about the sun when the automation is inactive', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'night light',
      summary: { name: 'night light', active: false, kind: 'suncalc' },
      definition: {
        active: false,
        trigger: [{ time: 'night', latitude: 52.52, longitude: 13.405 }],
        action: [{ entity: 'lamp', payload: 'turn_on' }],
      },
    });
    assert.doesNotMatch(html, /cannot fire until it occurs again/);
    assert.match(html, /Disabled: active is false in the definition this page loaded/);
  });

  it('says the pending countdown is elapsed time, which a clock change does not move', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'wake up',
      summary: {
        ...SUMMARY,
        pending_for: { started: '2026-03-29T03:30:00+02:00', fires_at: '2026-03-29T03:31:00+02:00' },
      },
      definition: { trigger: [{ time: '02:30:00' }], action: [{ entity: 'lamp', payload: 'turn_on' }] },
      now: NOW,
    });
    assert.match(html, /waiting to fire/);
    assert.match(html, /the extension counts elapsed time, so a clock change does not move it/);
  });
});
