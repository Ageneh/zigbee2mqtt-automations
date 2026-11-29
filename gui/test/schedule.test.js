// What the schedule screen says: every rule at the next fire the extension published, in order and
// grouped by day, and every device more than one rule names.
//
// The facts come from the state the extension publishes, so these tests use the same summary shape
// the retained state carries and no definitions at all. A rule with no next fire must be listed
// with the reason the console already has, never dropped, and a passed instant must keep its place
// in the day rather than disappear.
process.env.TZ = 'Europe/Berlin';

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

import { dayHeading, dayKey, scheduleView } from '../src/scheduleView.js';

// A Friday morning in Berlin. Everything below is relative to it, so the day headings are fixed.
const NOW = Date.parse('2026-11-27T06:00:00.000Z');

const HALL = { ieee_address: '0x00158d0001', friendly_name: 'Hall light' };
const PORCH = { ieee_address: '0x00158d0002', friendly_name: 'Porch lamp' };

const MORNING = {
  name: 'morning heat',
  active: true,
  kind: 'time',
  entities: ['thermostat'],
  next_fire: '2026-11-27T06:30:00.000Z',
};
const SUNSET = {
  name: 'porch at dusk',
  active: true,
  kind: 'suncalc',
  entities: ['0x00158d0002'],
  next_fire: '2026-11-27T15:20:00.000Z',
};
const EVENING = {
  name: 'hall evening',
  active: true,
  kind: 'time',
  entities: ['0x00158d0001'],
  next_fire: '2026-11-27T18:00:00.000Z',
};
const TOMORROW = {
  name: 'hall early',
  active: true,
  kind: 'time',
  entities: ['0x00158d0001', '0x00158d0002'],
  next_fire: '2026-11-28T05:15:00.000Z',
};
const ON_EVENT = {
  name: 'hall on motion',
  active: true,
  kind: 'event',
  entities: ['0x00158d0001'],
  last_run: { at: '2026-11-26T20:00:00.000Z', outcome: 'ran' },
};
const DISABLED = { name: 'old rule', active: false, kind: 'time', entities: [] };
const SPENT = {
  name: 'one shot',
  active: true,
  kind: 'time',
  entities: [],
  spent_at: '2026-11-26T07:00:00.000Z',
};
const PASSED = {
  name: 'late one',
  active: true,
  kind: 'time',
  entities: [],
  next_fire: '2026-11-27T05:00:00.000Z',
};

let server;
let SchedulePanel;

before(async () => {
  globalThis.document = { baseURI: 'http://localhost/' };
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  SchedulePanel = (await server.ssrLoadModule('/src/components/SchedulePanel.vue')).default;
});

after(async () => {
  await server?.close();
});

/**
 * @param {Record<string, unknown>} props the panel's props
 * @returns {Promise<string>} the rendered markup
 */
function render(props) {
  return renderToString(createSSRApp({ render: () => h(SchedulePanel, props) }));
}

describe('dayKey and dayHeading', () => {
  it('keys a day by its calendar date in the browser zone', () => {
    // 23:30 UTC on the 27th is already the 28th in Berlin, and the key must follow the zone the
    // rest of the console prints times in.
    assert.equal(dayKey('2026-11-27T23:30:00.000Z'), '2026-11-28');
    assert.equal(dayKey('not a time'), '');
  });

  it('names today and tomorrow, and the weekday after that', () => {
    assert.equal(dayHeading('2026-11-27T06:30:00.000Z', NOW), 'Today');
    assert.equal(dayHeading('2026-11-28T05:15:00.000Z', NOW), 'Tomorrow');
    assert.match(dayHeading('2026-11-30T05:15:00.000Z', NOW), /30/);
  });
});

describe('scheduleView', () => {
  const automations = [EVENING, ON_EVENT, MORNING, DISABLED, SUNSET, TOMORROW, SPENT, PASSED];

  it('orders the fires by instant and groups them by day', () => {
    const view = scheduleView(automations, { now: NOW, devices: [HALL, PORCH] });
    assert.deepEqual(
      view.fires.map((entry) => entry.name),
      ['late one', 'morning heat', 'porch at dusk', 'hall evening', 'hall early'],
    );
    assert.deepEqual(
      view.days.map((day) => day.heading),
      ['Today', 'Tomorrow'],
    );
    assert.equal(view.days[0].entries.length, 4);
    assert.equal(view.days[1].entries.length, 1);
  });

  it('keeps a passed instant in its day, marked as passed', () => {
    const view = scheduleView([PASSED], { now: NOW });
    const [entry] = view.fires;
    assert.equal(entry.past, true);
    assert.equal(entry.time, '06:00');
  });

  it('lists every rule with no next fire, with the reason the console already has', () => {
    const view = scheduleView(automations, { now: NOW });
    const byName = Object.fromEntries(view.unscheduled.map((entry) => [entry.name, entry.short]));
    assert.equal(byName['hall on motion'], 'on event');
    assert.equal(byName['old rule'], 'inactive');
    assert.equal(byName['one shot'], 'ran once, spent');
    assert.equal(view.unscheduled.length, 3);
  });

  it('marks the times as last known when the state is stale', () => {
    const view = scheduleView([MORNING], { now: NOW, stale: true, hasConnected: true });
    assert.equal(view.fires[0].stale, true);
  });

  it('groups the devices more than one rule names, and leaves the rest out', () => {
    const view = scheduleView(automations, { now: NOW, devices: [HALL, PORCH] });
    // The hall is named by four rules, the porch by two, and the thermostat by one.
    assert.deepEqual(
      view.shared.map((group) => group.label),
      ['Hall light', 'Porch lamp'],
    );
    const hall = view.shared[0];
    assert.equal(hall.rules.length, 3);
    assert.deepEqual(
      hall.rules.map((rule) => rule.name),
      ['hall early', 'hall evening', 'hall on motion'],
    );
    // A rule with no instant says why instead of a blank where its time would be.
    const motion = hall.rules.find((rule) => rule.name === 'hall on motion');
    assert.equal(motion.when, 'on event');
  });

  it('says no device is shared when every device is named once', () => {
    const view = scheduleView([MORNING], { now: NOW });
    assert.deepEqual(view.shared, []);
  });
});

describe('SchedulePanel', () => {
  it('says it has no data before the automations are read', async () => {
    const html = await render({ automations: [], loaded: false, now: NOW });
    assert.match(html, /data-testid="schedule-state"/);
    assert.match(html, /has not read the automations yet/);
  });

  it('renders one row per fire with its clock time, name and kind', async () => {
    const html = await render({ automations: [MORNING, SUNSET], loaded: true, now: NOW, devices: [PORCH] });
    assert.equal(html.match(/data-testid="schedule-fire"/g)?.length, 2);
    assert.match(html, /07:30/);
    assert.match(html, /morning heat/);
    assert.match(html, /sun/);
    assert.match(html, /What fires next/);
  });

  it('states the one-next-fire limit where the times are read', async () => {
    const html = await render({ automations: [MORNING], loaded: true, now: NOW });
    assert.match(html, /publishes one next fire per rule/);
  });

  it('shows the shared-device groups and the sentence that explains them', async () => {
    const html = await render({ automations: [EVENING, TOMORROW, SUNSET], loaded: true, now: NOW, devices: [HALL, PORCH] });
    assert.match(html, /Rules that share a device/);
    assert.match(html, /Hall light/);
    assert.match(html, /Porch lamp/);
    assert.match(html, /2 rules name this device/);
  });

  it('says the shared list holds rules that name a device, not only ones that switch it', async () => {
    const html = await render({ automations: [EVENING, TOMORROW], loaded: true, now: NOW, devices: [HALL] });
    // A sensor four rules only read is grouped here too, so the subtitle must not claim a switch
    // conflict the list does not restrict itself to.
    assert.match(html, /Two rules that name the same device can undo each other/);
    assert.doesNotMatch(html, /Two rules that switch the same device/);
  });

  it('says plainly when nothing shares a device', async () => {
    const html = await render({ automations: [MORNING], loaded: true, now: NOW });
    assert.match(html, /data-testid="schedule-shared-empty"/);
    assert.match(html, /No device is named by more than one rule/);
  });

  it('lists the rules with no scheduled fire and their reason', async () => {
    const html = await render({ automations: [ON_EVENT, DISABLED], loaded: true, now: NOW });
    assert.match(html, /No scheduled fire/);
    assert.match(html, /hall on motion/);
    assert.match(html, /old rule/);
    assert.match(html, /on event/);
    assert.match(html, /inactive/);
  });

  it('says the times are the last known ones when the state is stale', async () => {
    const html = await render({ automations: [MORNING], loaded: true, now: NOW, stale: true, hasConnected: true });
    assert.match(html, /data-testid="schedule-stale"/);
    assert.match(html, /last the console heard/);
  });
});
