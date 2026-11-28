/**
 * @description Engine tests for three defects the wave-5 critic found: a sun trigger computed for
 * the previous day wherever solar noon falls after 12:00 local (objection 6), a definition that
 * loaded before the span rule was tightened and is then discarded (objection 9), and a weekday
 * condition combined with a span that crosses midnight (objection 11). Each case fails against the
 * engine as it was before this change. The tests move `process.env.TZ` and always put it back.
 * @file engine-sun-span.test.js
 */

const assert = require('node:assert/strict');
const { afterEach, describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, latestState, removeConfigDir, request, writeConfig } = require('./helpers/harness');

const ENTITIES = [{ ID: '0x001', name: 'lamp' }];
const LAMP_ON = [{ entity: 'lamp', payload: 'turn_on' }];
const EVENT_TRIGGER = { entity: 'lamp', state: 'ON' };
const ORIGINAL_TZ = process.env.TZ;

afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

/**
 * Set up one isolated extension in a given zone at a given local start time.
 *
 * @param {object} options setup options
 * @param {string} options.zone IANA zone the host runs in
 * @param {string} options.start local start time, ISO without offset
 * @param {Record<string, unknown>} [options.automations] automations.yaml content
 * @returns {object} the fixture
 */
function setup({ zone, start, automations = {} }) {
  process.env.TZ = zone;
  const clock = new FakeClock(start);
  clock.install();
  const dir = createConfigDir();
  writeConfig('automations.yaml', automations);
  writeConfig('scenes.yaml', {});
  const host = createHost({ entities: ENTITIES });
  const extension = createExtension(host);
  return { clock, dir, host, extension };
}

/**
 * @param {object} fixture fixture returned by setup
 */
function teardown(fixture) {
  fixture.clock.restore();
  removeConfigDir(fixture.dir);
}

/**
 * The clock keys the engine has armed for one automation.
 *
 * @param {object} fixture fixture returned by setup
 * @param {string} name automation name
 * @returns {string[]} the `hh:mm:ss` keys
 */
function armedKeys(fixture, name) {
  return Object.entries(fixture.extension.timeAutomations)
    .filter(([, list]) => list.some((automation) => automation.name === name))
    .map(([key]) => key);
}

/**
 * @param {string} key an `hh:mm:ss` clock key
 * @returns {number} minutes after midnight
 */
function minutesOf(key) {
  const [hours, minutes, seconds] = key.split(':').map(Number);
  return hours * 60 + minutes + seconds / 60;
}

/**
 * The key the engine registers for a sun trigger when it starts at a local instant.
 *
 * @param {object} place where the sun is looked up
 * @param {string} place.zone IANA zone the host runs in
 * @param {number} place.latitude degrees north
 * @param {number} place.longitude degrees east
 * @param {string} event `sunrise` or `sunset`
 * @param {string} start local start instant
 * @returns {Promise<string>} the clock key
 */
async function sunKeyAt({ zone, latitude, longitude }, event, start) {
  const fixture = setup({ zone, start, automations: { sun: { trigger: { time: event, latitude, longitude }, action: LAMP_ON } } });
  try {
    await fixture.extension.start();
    const keys = armedKeys(fixture, 'sun');
    assert.equal(keys.length, 1, `one key armed, got ${JSON.stringify(keys)}`);
    return keys[0];
  } finally {
    teardown(fixture);
  }
}

// Solar noon on the wall clock, in March: A Coruña on CET about 13:33, San Francisco on PDT about
// 13:17, Kashgar-side China on UTC+8 about 15:04. Warsaw is the control: its noon is before 12:00, so the old engine was right there.
const PLACES = [
  { label: 'A Coruña, Europe/Madrid', zone: 'Europe/Madrid', latitude: 43.37, longitude: -8.4 },
  { label: 'San Francisco, America/Los_Angeles', zone: 'America/Los_Angeles', latitude: 37.77, longitude: -122.42 },
  { label: 'Kashgar longitude, Asia/Shanghai', zone: 'Asia/Shanghai', latitude: 39.9, longitude: 75 },
  { label: 'Oslo-latitude west edge, Europe/Lisbon', zone: 'Europe/Lisbon', latitude: 60, longitude: -9 },
  { label: 'Berlin, Europe/Berlin (March noon 12:06)', zone: 'Europe/Berlin', latitude: 52.5, longitude: 13.4 },
  { label: 'Warsaw, Europe/Warsaw (noon before 12:00, control)', zone: 'Europe/Warsaw', latitude: 52.2, longitude: 21 },
];
const DAY = '2026-03-20';
const PREVIOUS_DAY = '2026-03-19';

describe('a sun trigger uses the sun of the day it is armed for', () => {
  for (const place of PLACES) {
    for (const event of ['sunrise', 'sunset']) {
      it(`${event} at ${place.label} is the same just after midnight as at noon`, async () => {
        // At noon the nearest solar noon is that day's own, so the noon registration is the reference.
        const atNoon = await sunKeyAt(place, event, `${DAY}T12:00:00`);
        const justAfterMidnight = await sunKeyAt(place, event, `${DAY}T00:00:05`);
        const yesterday = await sunKeyAt(place, event, `${PREVIOUS_DAY}T12:00:00`);
        const errorMinutes = minutesOf(justAfterMidnight) - minutesOf(atNoon);
        assert.equal(
          justAfterMidnight,
          atNoon,
          `${event} registered at 00:00:05 is ${justAfterMidnight}, noon says ${atNoon}: ${errorMinutes.toFixed(2)} min off (the previous day is ${yesterday})`,
        );
      });
    }
  }

  it('the nightly reload re-arms a late-noon sunset for the new day, not the one that ended', async () => {
    const place = PLACES[0];
    const expected = await sunKeyAt(place, 'sunset', `${DAY}T12:00:00`);
    const fixture = setup({
      zone: place.zone,
      start: `${PREVIOUS_DAY}T12:00:00`,
      automations: { sun: { trigger: { time: 'sunset', latitude: place.latitude, longitude: place.longitude }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      const dayOne = armedKeys(fixture, 'sun')[0];
      assert.notEqual(dayOne, expected, 'the two days differ, or the test proves nothing');
      fixture.clock.tick(new fixture.clock.RealDate(`${DAY}T00:00:30`).getTime() - fixture.clock.now);
      const afterReload = armedKeys(fixture, 'sun');
      assert.deepEqual(afterReload, [expected], `after the midnight reload the key is ${afterReload} but ${DAY}'s sunset is ${expected}`);
    } finally {
      teardown(fixture);
    }
  });

  it('a day without a sunset keeps the automation and arms it again when the sun returns', async () => {
    // Tromsø in the midnight-sun weeks: the sun does not set, so there is no sunset to arm.
    const fixture = setup({
      zone: 'Europe/Oslo',
      start: '2026-06-15T12:00:00',
      automations: { sun: { trigger: { time: 'sunset', latitude: 69.65, longitude: 18.96 }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      const keys = armedKeys(fixture, 'sun');
      assert.equal(
        keys.some((key) => /^\d{2}:\d{2}:\d{2}$/.test(key)),
        false,
        `no clock time is armed for a sunset that does not happen: ${JSON.stringify(keys)}`,
      );
      assert.equal(fixture.extension.timeTriggerTimeouts.size, 0, 'no timer is armed');
      assert.equal(
        fixture.host.logLines.some((line) => line.level === 'error'),
        false,
        `no error line: ${JSON.stringify(fixture.host.logLines.filter((line) => line.level === 'error').map((line) => line.message))}`,
      );
      assert.ok(
        fixture.host.logLines.some((line) => /sunset/.test(line.message) && /does not (occur|happen)/.test(line.message)),
        'a log line says there is no sunset today',
      );
      assert.equal(latestState(fixture.host).automations[0].active, true, 'the automation is still active');
      // Weeks later the sun sets again; the nightly reload must find the automation and arm it.
      fixture.clock.tick(new fixture.clock.RealDate('2026-09-01T00:00:30').getTime() - fixture.clock.now);
      assert.equal(
        armedKeys(fixture, 'sun').some((key) => /^\d{2}:\d{2}:\d{2}$/.test(key)),
        true,
        `a real sunset time is armed once the sun sets again: ${JSON.stringify(armedKeys(fixture, 'sun'))}`,
      );
    } finally {
      teardown(fixture);
    }
  });
});

describe('a sun event after local midnight is armed on the date it lands on', () => {
  // Reykjavik, solar noon about 13:27 UTC: around 16 June the sunset crosses midnight. Solar day
  // 15 sets on 15 June 23:59, solar day 16 on 17 June 00:01, so 16 June has no sunset at all.
  const REYKJAVIK = { zone: 'Atlantic/Reykjavik', latitude: 64.13, longitude: -21.9 };
  const sunset = { trigger: { time: 'sunset', latitude: REYKJAVIK.latitude, longitude: REYKJAVIK.longitude }, action: LAMP_ON };
  const timeKeys = (fixture) => armedKeys(fixture, 'sun').filter((key) => /^\d{2}:\d{2}:\d{2}$/.test(key));

  it('arms the sunset that lands after midnight on the date it lands on, not the day before', async () => {
    const key = await sunKeyAt(REYKJAVIK, 'sunset', '2026-06-17T00:00:05');
    assert.match(key, /^00:0\d:\d{2}$/, `17 June's sunset is just after midnight, got ${key}`);
  });

  it('arms nothing on the day whose solar-day sunset falls on the next date', async () => {
    const fixture = setup({ ...REYKJAVIK, start: '2026-06-16T00:00:05', automations: { sun: sunset } });
    try {
      await fixture.extension.start();
      assert.deepEqual(timeKeys(fixture), [], `16 June has no sunset, but ${JSON.stringify(timeKeys(fixture))} is armed`);
      assert.ok(
        fixture.host.logLines.some((line) => /sunset/.test(line.message) && /does not occur today/.test(line.message)),
        'a log line says there is no sunset today',
      );
    } finally {
      teardown(fixture);
    }
  });

  it('fires once per physical sunset across the crossover, never 24 hours early', async () => {
    const fixture = setup({ ...REYKJAVIK, start: '2026-06-15T12:00:00', automations: { sun: sunset } });
    try {
      await fixture.extension.start();
      const fired = [];
      const end = new fixture.clock.RealDate('2026-06-19T12:00:00').getTime();
      while (fixture.clock.now < end) {
        const before = fixture.host.setMessages.length;
        fixture.clock.tick(1000);
        if (fixture.host.setMessages.length > before) fired.push(new fixture.clock.RealDate(fixture.clock.now).toISOString());
      }
      assert.deepEqual(
        fired.map((iso) => iso.slice(0, 13)),
        ['2026-06-15T23', '2026-06-17T00', '2026-06-18T00', '2026-06-19T00'],
        `a sunset fires at 15 Jun 23:59, 17 Jun 00:01, 18 Jun 00:02 and 19 Jun 00:03 and nowhere else (16 Jun has none), got ${JSON.stringify(fired)}`,
      );
    } finally {
      teardown(fixture);
    }
  });

  it('the first sunset after the midnight sun is not armed a day early (Tromsø, 26 July)', async () => {
    const fixture = setup({
      zone: 'Europe/Oslo',
      start: '2026-07-26T00:00:05',
      automations: { sun: { trigger: { time: 'sunset', latitude: 69.65, longitude: 18.96 }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      assert.deepEqual(timeKeys(fixture), [], `26 July has no sunset, the first is 27 July 00:37: ${JSON.stringify(timeKeys(fixture))}`);
    } finally {
      teardown(fixture);
    }
  });
});

describe('a definition that loaded before the span rule tightened still loads', () => {
  const LEGACY = {
    all_day: { trigger: EVENT_TRIGGER, condition: [{ between: '00:00:00-00:00:00' }], action: LAMP_ON },
    three_part: { trigger: EVENT_TRIGGER, condition: [{ between: '08:00:00-20:00:00-23:00:00' }], action: LAMP_ON },
  };

  it('registers both legacy automations from disk and warns about each', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00', automations: LEGACY });
    try {
      await fixture.extension.start();
      assert.deepEqual([...fixture.extension.failedRegistrations].sort(), [], 'nothing was discarded at load');
      const published = latestState(fixture.host).automations;
      for (const name of Object.keys(LEGACY)) {
        const row = published.find((entry) => entry.name === name);
        assert.ok(row, `${name} is listed`);
        assert.equal(row.active, true, `${name} is active`);
        assert.equal(row.invalid, undefined, `${name} is not marked invalid`);
        const warned = fixture.host.logLines.filter((line) => line.level === 'warning' && line.message.includes(`[${name}]`) && line.message.includes('between'));
        assert.equal(warned.length, 1, `${name} gets one warning that names the between value`);
      }
      assert.equal(
        fixture.host.logLines.some((line) => line.level === 'error'),
        false,
        'no error line',
      );
    } finally {
      teardown(fixture);
    }
  });

  it('interprets equal ends as all day and a third part as ignored, as before', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00', automations: LEGACY });
    try {
      await fixture.extension.start();
      const at = (iso, between) => {
        fixture.clock.now = new fixture.clock.RealDate(iso).getTime();
        return fixture.extension.evaluateTimeCondition({ between }).result;
      };
      for (const hour of ['00:00:00', '03:15:00', '12:00:00', '23:59:59']) {
        assert.equal(at(`2026-06-15T${hour}`, '00:00:00-00:00:00'), true, `all day at ${hour}`);
      }
      assert.equal(at('2026-06-15T12:00:00', '08:00:00-20:00:00-23:00:00'), true, 'inside the first two parts');
      assert.equal(at('2026-06-15T22:00:00', '08:00:00-20:00:00-23:00:00'), false, 'the third part is ignored, as the old engine did');
    } finally {
      teardown(fixture);
    }
  });

  it('a legacy automation fires when its trigger arrives', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00', automations: { all_day: LEGACY.all_day } });
    try {
      await fixture.extension.start();
      assert.equal(fixture.extension.eventAutomations['0x001'].length, 1, 'registered for the lamp');
      const row = request(fixture.host, 'test', { name: 'all_day', entity_state: { lamp: { state: 'ON' } } });
      assert.equal(row.status, 'ok', JSON.stringify(row));
    } finally {
      teardown(fixture);
    }
  });

  it('saving the same forms is still refused, with a message that says why', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00' });
    try {
      await fixture.extension.start();
      for (const between of ['00:00:00-00:00:00', '08:00:00-20:00:00-23:00:00']) {
        const definition = { trigger: EVENT_TRIGGER, condition: [{ between }], action: LAMP_ON };
        const saved = request(fixture.host, 'save', { name: 'fresh', definition });
        assert.equal(saved.status, 'error', `${between} is refused at save`);
        assert.match(JSON.stringify(saved), /not a time span/);
      }
    } finally {
      teardown(fixture);
    }
  });

  it('disabling and enabling a legacy automation keeps it loadable', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00', automations: { all_day: LEGACY.all_day } });
    try {
      await fixture.extension.start();
      assert.equal(request(fixture.host, 'disable', { name: 'all_day' }).status, 'ok');
      assert.equal(request(fixture.host, 'enable', { name: 'all_day' }).status, 'ok');
      assert.equal(fixture.extension.failedRegistrations.has('all_day'), false);
      assert.equal(fixture.extension.eventAutomations['0x001'].length, 1);
    } finally {
      teardown(fixture);
    }
  });
});

describe('weekday with a span that crosses midnight applies to the clock time as written', () => {
  const NIGHT = { weekday: ['mon'], between: '20:00:00-06:00:00' };
  const DAY_NAMES = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  // 2026-06-14 is a Sunday; the week below runs Sunday 00:00 to Saturday 23:59.
  const WEEK_START = Date.UTC(2026, 5, 14);

  /**
   * @param {object} fixture fixture returned by setup
   * @param {string} localIso local instant
   * @param {object} condition the time condition
   * @returns {boolean} the verdict
   */
  function at(fixture, localIso, condition) {
    fixture.clock.now = new fixture.clock.RealDate(localIso).getTime();
    return fixture.extension.evaluateTimeCondition(condition).result;
  }

  /**
   * @param {number} dayIndex 0 for the Sunday that opens the week
   * @param {number} minute minute of that day
   * @returns {string} local ISO instant
   */
  function localIso(dayIndex, minute) {
    const date = new Date(WEEK_START + dayIndex * 86400000);
    const hh = String(Math.floor(minute / 60)).padStart(2, '0');
    const mm = String(minute % 60).padStart(2, '0');
    return `${date.toISOString().slice(0, 10)}T${hh}:${mm}:00`;
  }

  it('truth table: one week, every minute, weekday mon + 20:00:00-06:00:00 is the clock time as written', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-14T12:00:00' });
    try {
      await fixture.extension.start();
      let trueMinutes = 0;
      const windows = [];
      for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
        for (let minute = 0; minute < 1440; minute += 1) {
          const expected = DAY_NAMES[dayIndex] === 'mon' && (minute < 6 * 60 || minute >= 20 * 60);
          const actual = at(fixture, localIso(dayIndex, minute), NIGHT);
          if (actual) trueMinutes += 1;
          if (actual !== expected) windows.push(`${DAY_NAMES[dayIndex]} ${localIso(dayIndex, minute).slice(11, 16)} expected ${expected} got ${actual}`);
        }
      }
      assert.deepEqual(windows.slice(0, 5), [], `${windows.length} minutes differ from the pre-167e3c3 meaning`);
      // The end is exclusive: Monday 00:00-05:59 is 360 minutes, Monday 20:00-23:59 is 240.
      assert.equal(trueMinutes, 360 + 240, 'Monday only: 00:00-06:00 and 20:00-24:00');
    } finally {
      teardown(fixture);
    }
  });

  it('Monday 00:00-06:00 belongs to Monday again; Tuesday small hours, which 167e3c3 ran, do not', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00' });
    try {
      await fixture.extension.start();
      assert.equal(at(fixture, '2026-06-15T01:00:00', NIGHT), true, 'Monday 01:00 runs');
      assert.equal(at(fixture, '2026-06-15T21:00:00', NIGHT), true, 'Monday 21:00 runs');
      assert.equal(at(fixture, '2026-06-16T01:00:00', NIGHT), false, 'Tuesday 01:00 does not run');
      assert.equal(at(fixture, '2026-06-22T01:00:00', NIGHT), true, 'the next Monday 01:00 runs');
      assert.equal(at(fixture, '2026-06-23T05:59:00', NIGHT), false, 'Tuesday 05:59, inside the night 167e3c3 drew, does not run');
      assert.equal(at(fixture, '2026-06-15T12:00:00', NIGHT), false, 'Monday noon is outside the span');
    } finally {
      teardown(fixture);
    }
  });

  it('a span inside one day and a weekday alone keep the calendar day', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00' });
    try {
      await fixture.extension.start();
      assert.equal(at(fixture, '2026-06-15T01:00:00', { weekday: ['mon'], between: '00:00:00-06:00:00' }), true);
      assert.equal(at(fixture, '2026-06-15T01:00:00', { weekday: ['mon'] }), true);
      assert.equal(at(fixture, '2026-06-16T01:00:00', { weekday: ['mon'] }), false);
    } finally {
      teardown(fixture);
    }
  });

  it('holds on the day the clocks change', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-03-29T12:00:00' });
    try {
      await fixture.extension.start();
      // 2026-03-29 is a Sunday.
      assert.equal(at(fixture, '2026-03-29T05:00:00', { weekday: ['sun'], between: '20:00:00-06:00:00' }), true);
      assert.equal(at(fixture, '2026-03-29T05:00:00', { weekday: ['sat'], between: '20:00:00-06:00:00' }), false);
    } finally {
      teardown(fixture);
    }
  });

  it('no warning at load: the meaning did not change, so there is nothing to say', async () => {
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-06-15T12:00:00',
      automations: { weeknight: { trigger: EVENT_TRIGGER, condition: [NIGHT], action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      const warned = fixture.host.logLines.filter((line) => line.level === 'warning' && line.message.includes('[weeknight]'));
      assert.deepEqual(warned, [], 'a plain weekday + midnight-crossing span loads silently');
    } finally {
      teardown(fixture);
    }
  });

  it('a legacy three-part span with a weekday warns about the form, and "runs as before" is true', async () => {
    const legacy = { weekday: ['mon'], between: '20:00:00-06:00:00-23:00:00' };
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-06-15T12:00:00',
      automations: { old_night: { trigger: EVENT_TRIGGER, condition: [legacy], action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      const warned = fixture.host.logLines.filter((line) => line.level === 'warning' && line.message.includes('[old_night]'));
      assert.equal(warned.length, 1);
      assert.match(warned[0].message, /It still runs as before/);
      // "As before" is the pre-167e3c3 meaning: Monday clock time, third part ignored.
      assert.equal(at(fixture, '2026-06-15T01:00:00', legacy), true, 'Monday 01:00 runs');
      assert.equal(at(fixture, '2026-06-15T21:00:00', legacy), true, 'Monday 21:00 runs');
      assert.equal(at(fixture, '2026-06-16T01:00:00', legacy), false, 'Tuesday 01:00 does not run');
    } finally {
      teardown(fixture);
    }
  });
});
