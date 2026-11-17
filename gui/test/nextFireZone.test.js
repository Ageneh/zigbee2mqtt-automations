// A viewer in a zone other than the extension host's reads the same moment.
//
// This file runs in its own process with the browser zone fixed to America/New_York, while the
// extension schedules in Europe/Berlin. The console used to derive the next fire from the trigger's
// clock text in this zone, so a fire 24 h away read "in 6 h" here. It now renders the instant the
// extension published, and only the words — the zone label, the clock time — are the viewer's.
process.env.TZ = 'America/New_York';

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

import { engineZone, formatTime, nextFireView, zoneLabel } from '../src/format.js';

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

const NOW = Date.parse('2026-11-17T12:00:00.000Z');

// The extension host fires at 13:47 Berlin time; the published instant is 12:47 UTC, which is 07:47
// in New York. The instant is the same moment in every zone.
const ROW = {
  name: 'evening lights',
  active: true,
  kind: 'time',
  next_fire: '2026-11-17T12:47:00.000Z',
  last_run: null,
  last_error: null,
  entities: [],
};

describe('a viewer in another zone from the host', () => {
  it('names the viewer zone, not the host zone', () => {
    assert.equal(zoneLabel(), 'America/New_York');
  });

  it('reads the countdown from the published instant, not from a local recomputation', async () => {
    const html = await render(components.AutomationList, {
      automations: [ROW],
      loaded: true,
      connected: true,
      now: NOW,
    });
    // The published fire is 47 minutes away. A recomputation in this zone would have read a
    // different distance.
    assert.match(html, /<span>in 47 min<\/span>/);
    assert.match(html, /title="[^"]*7:47:00 AM \(America\/New_York\)"/, 'the stamp is the viewer clock of the published instant');
  });

  it('shows the same instant on the detail page, labelled with the viewer zone', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'evening lights',
      summary: ROW,
      definition: { trigger: [{ time: '13:47:00' }], action: [{ entity: 'lamp', payload: 'turn_on' }] },
      now: NOW,
    });
    assert.match(html, /7:47:00 AM/);
    assert.match(html, /times shown in America\/New_York/);
    assert.match(html, /in 47 min/);
  });

  it('names the zone the schedule is written in when it is not the viewer zone', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'evening lights',
      summary: ROW,
      engineZone: 'Europe/Berlin',
      definition: { trigger: [{ time: '13:47:00' }], action: [{ entity: 'lamp', payload: 'turn_on' }] },
      now: NOW,
    });
    assert.match(html, /the schedule is written in Europe\/Berlin/);
  });

  it('says nothing extra when the engine zone matches the viewer or is unpublished', async () => {
    for (const zone of ['America/New_York', '']) {
      const html = await render(components.AutomationDetail, {
        name: 'evening lights',
        summary: ROW,
        engineZone: zone,
        definition: { trigger: [{ time: '13:47:00' }], action: [{ entity: 'lamp', payload: 'turn_on' }] },
        now: NOW,
      });
      assert.doesNotMatch(html, /the schedule is written in/, JSON.stringify(zone));
    }
  });

  it('reads the engine zone from the retained state', () => {
    assert.equal(engineZone({ timezone: 'Europe/Berlin' }), 'Europe/Berlin');
    assert.equal(engineZone({}), '');
    assert.equal(engineZone(undefined), '');
    assert.equal(engineZone({ timezone: 5 }), '');
  });

  it('never renders the host-zone reading of the trigger text', async () => {
    const html = await render(components.AutomationList, {
      automations: [ROW],
      loaded: true,
      connected: true,
      now: NOW,
    });
    // 13:47 Berlin is 08:47 New York: the old recomputation would have shown that clock instead.
    assert.doesNotMatch(html, /8:47:00 AM/);
  });
});

describe('the published instant survives a clock change', () => {
  it('renders a published autumn-day fire at the moment the engine will fire it', () => {
    // 02:30 Europe/Berlin on the day the clock falls back, published as the first (summer-time) 02:30.
    const view = nextFireView({ active: true, next_fire: '2026-10-25T00:30:00.000Z' }, Date.parse('2026-10-24T12:00:00Z'));
    assert.equal(view.at, '2026-10-25T00:30:00.000Z');
    // In New York that instant is 20:30 the evening before; the instant itself is untouched.
    assert.equal(formatTime(view.at), '10/24/2026, 8:30:00 PM');
  });
});
