// The two days a year the clock moves, and the one day it does not.
//
// A day is 23 or 25 hours long on those days, so a next fire computed by adding 24 hours of
// milliseconds lands an hour out — and the console showed a time the engine would not honour. Every
// case below pins the moment the engine actually fires, with the process zone fixed to Europe/Berlin
// so the local calendar the console reads is the one the extension schedules in.
process.env.TZ = 'Europe/Berlin';

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

import { nextFireOf, nextOccurrence, zoneLabel } from '../src/format.js';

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

/**
 * The local wall clock of a stamp, as the person reads it: `YYYY-MM-DD HH:MM`.
 *
 * @param {Date|undefined} date the instant
 * @returns {string} the local calendar reading
 */
function wall(date) {
  const pad = (value) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

describe('nextOccurrence', () => {
  // 2026-03-29: 02:00 jumps to 03:00, so local 02:30 does not exist and JavaScript normalises it to
  // 03:30 — which is exactly when the engine fires.
  it('shows 02:30 firing at 03:30 on the spring-forward day', () => {
    const now = Date.parse('2026-03-29T00:00:00+01:00');
    assert.equal(wall(nextOccurrence('02:30', now)), '2026-03-29 03:30');
  });

  it('shows the next day at 02:30 once the spring-forward fire has passed', () => {
    const now = Date.parse('2026-03-29T03:31:00+02:00');
    assert.equal(wall(nextOccurrence('02:30', now)), '2026-03-30 02:30');
  });

  // 2026-10-25: 03:00 falls back to 02:00, so local 02:30 happens twice. The engine fires at the
  // first one, and the next fire after it is tomorrow's 02:30, not today's 01:30.
  it('shows the first 02:30 on the autumn day', () => {
    const now = Date.parse('2026-10-25T00:00:00+02:00');
    const next = nextOccurrence('02:30', now);
    assert.equal(wall(next), '2026-10-25 02:30');
    assert.equal(next.toISOString(), '2026-10-25T00:30:00.000Z', 'the first 02:30 is the summer-time one');
  });

  it('shows tomorrow at 02:30 once the first autumn fire has passed', () => {
    const now = Date.parse('2026-10-25T02:31:00+02:00');
    assert.equal(wall(nextOccurrence('02:30', now)), '2026-10-26 02:30');
    assert.equal(nextOccurrence('02:30', now).toISOString(), '2026-10-26T01:30:00.000Z');
  });

  it('keeps the same answer once the repeated hour has run out', () => {
    const now = Date.parse('2026-10-25T02:31:00+01:00');
    assert.equal(wall(nextOccurrence('02:30', now)), '2026-10-26 02:30');
  });

  it('fires later today when the time is still ahead', () => {
    const now = Date.parse('2026-11-17T12:00:00+01:00');
    assert.equal(wall(nextOccurrence('18:30', now)), '2026-11-17 18:30');
  });

  it('fires tomorrow when the time has passed', () => {
    const now = Date.parse('2026-11-17T12:00:00+01:00');
    assert.equal(wall(nextOccurrence('07:00', now)), '2026-11-18 07:00');
  });

  it('crosses a month end and a leap day like any other day', () => {
    assert.equal(wall(nextOccurrence('02:30', Date.parse('2026-01-31T23:00:00+01:00'))), '2026-02-01 02:30');
    assert.equal(wall(nextOccurrence('02:30', Date.parse('2028-02-28T23:00:00+01:00'))), '2028-02-29 02:30');
  });

  it('reads the engine key that carries seconds', () => {
    const now = Date.parse('2026-11-17T12:00:00+01:00');
    assert.equal(wall(nextOccurrence('18:30:15', now)), '2026-11-17 18:30');
    assert.equal(nextOccurrence('18:30:15', now).getSeconds(), 15);
  });

  it('says nothing for text that is not a clock time', () => {
    assert.equal(nextOccurrence('sunset'), undefined);
    assert.equal(nextOccurrence('25:00'), undefined);
    assert.equal(nextOccurrence('07:60'), undefined);
    assert.equal(nextOccurrence(undefined), undefined);
  });
});

describe('nextFireOf', () => {
  it('computes a clock trigger and declines a sun event', () => {
    const now = Date.parse('2026-03-29T03:31:00+02:00');
    assert.equal(wall(nextFireOf({ time: '02:30' }, now)), '2026-03-30 02:30');
    assert.equal(nextFireOf({ time: 'sunset', latitude: 52.52, longitude: 13.405 }, now), undefined);
    assert.equal(nextFireOf(undefined, now), undefined);
  });
});

describe('zoneLabel', () => {
  it('names the zone the console renders times in', () => {
    assert.equal(zoneLabel(), 'Europe/Berlin');
  });
});

describe('the list shows the next fire the engine will honour', () => {
  const NOW = Date.parse('2026-03-29T03:31:00+02:00');

  const ROW = {
    name: 'wake up',
    active: true,
    kind: 'time',
    // What the extension publishes: 03:30 tomorrow, because it added 24 hours of milliseconds to
    // the normalised 03:30 fire. The engine fires 02:30 tomorrow.
    next_fire: '2026-03-30T01:30:00.000Z',
    last_run: null,
    last_error: null,
    entities: [],
  };

  const DEFINITION = {
    trigger: [{ time: '02:30' }],
    action: [{ entity: 'lamp_hall', payload: { state: 'ON' } }],
  };

  it('computes the row from the trigger rather than reading the published stamp', async () => {
    const html = await render(components.AutomationList, {
      automations: [ROW],
      loaded: true,
      connected: true,
      now: NOW,
      definitions: { 'wake up': DEFINITION },
    });
    assert.match(html, /title="3\/30\/2026, 2:30:00 AM \(Europe\/Berlin\)"/, 'the tooltip reads the computed 02:30');
    assert.doesNotMatch(html, /title="[^"]*3:30:00 AM/, 'the published 03:30 stamp is not what the row shows');
  });

  it('falls back to the published stamp for a row whose definition it does not hold', async () => {
    const html = await render(components.AutomationList, {
      automations: [ROW],
      loaded: true,
      connected: true,
      now: NOW,
    });
    assert.match(html, /title="[^"]*3:30:00 AM/);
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

  it('recomputes the next fire from the definition', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'wake up',
      summary: SUMMARY,
      definition: { trigger: [{ time: '02:30' }], action: [{ entity: 'lamp', payload: 'turn_on' }] },
    });
    assert.match(html, /data-testid="next-fire"/);
    assert.match(html, /02:30/);
    assert.match(html, /times shown in Europe\/Berlin/);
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
    assert.match(html, /The sun does not reach “night” at 52\.52, 13\.405 in (winter|spring|summer|autumn)/);
    assert.match(html, /cannot fire until it occurs again/);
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
    assert.match(html, /inactive, so nothing is scheduled/);
  });

  it('says the pending countdown is elapsed time, which a clock change does not move', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'wake up',
      summary: {
        ...SUMMARY,
        pending_for: { started: '2026-03-29T03:30:00+02:00', fires_at: '2026-03-29T03:31:00+02:00' },
      },
      definition: { trigger: [{ time: '02:30' }], action: [{ entity: 'lamp', payload: 'turn_on' }] },
    });
    assert.match(html, /waiting to fire/);
    assert.match(html, /the extension counts elapsed time, so a clock change does not move it/);
  });
});
