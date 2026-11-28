/**
 * @description A sun trigger whose event does not happen on a given date (polar night, midnight sun)
 * must arm nothing and must publish why. This proves the runtime case against the built engine: the
 * retained summary carries `no_next_fire_reason` and the event feed carries a `not_armed` row, and a
 * normal day publishes neither. Fake clock, no broker, no network.
 * @file engine-sun-absent.test.js
 */

const assert = require('node:assert/strict');
const { afterEach, describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, latestState, removeConfigDir, request, writeConfig } = require('./helpers/harness');

const ENTITIES = [{ ID: '0x001', name: 'lamp' }];
const LAMP_ON = [{ entity: 'lamp', payload: 'turn_on' }];
const ORIGINAL_TZ = process.env.TZ;

afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

/**
 * Set up one isolated extension with one sun automation.
 *
 * @param {{zone: string, start: string, trigger: object}} options setup options
 * @returns {object} the fixture
 */
function setup({ zone, start, trigger }) {
  process.env.TZ = zone;
  const clock = new FakeClock(start);
  clock.install();
  const dir = createConfigDir();
  writeConfig('automations.yaml', { sun: { trigger, action: LAMP_ON } });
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
 * The event records the engine published on the unretained event topic.
 *
 * @param {object} fixture fixture returned by setup
 * @returns {Array<Record<string, unknown>>} the parsed records
 */
function publishedEvents(fixture) {
  return fixture.host.published.filter((entry) => entry.topic === 'automations/event').map((entry) => JSON.parse(entry.payload));
}

/**
 * @param {object} fixture fixture returned by setup
 * @returns {Record<string, any>} the `sun` automation summary from the latest retained state
 */
function sunSummary(fixture) {
  return latestState(fixture.host).automations.find((automation) => automation.name === 'sun');
}

describe('a sun event that does not happen today', () => {
  // Tromsø, 15 December 2026: the sun stays below the horizon all day, so sunrise never comes.
  const POLAR_NIGHT = { zone: 'Europe/Oslo', start: '2026-12-15T12:00:00', trigger: { time: 'sunrise', latitude: 69.65, longitude: 18.96 } };

  it('arms nothing and publishes the reason in the summary', async () => {
    const fixture = setup(POLAR_NIGHT);
    try {
      await fixture.extension.start();
      const summary = sunSummary(fixture);
      assert.equal(summary.next_fire, undefined, 'nothing is armed on a day the sun does not rise');
      assert.equal(
        summary.no_next_fire_reason,
        'The sunrise does not occur at latitude 69.65, longitude 18.96 on 2026-12-15, so this trigger is not armed today; it comes back next year.',
      );
    } finally {
      teardown(fixture);
    }
  });

  it('publishes one not_armed event naming the reason, and only one for the absence', async () => {
    const fixture = setup(POLAR_NIGHT);
    try {
      await fixture.extension.start();
      const events = publishedEvents(fixture).filter((event) => event.type === 'not_armed');
      assert.equal(events.length, 1, `one not_armed event, got ${JSON.stringify(events)}`);
      assert.equal(events[0].name, 'sun');
      assert.match(String(events[0].reason), /The sunrise does not occur at latitude 69\.65, longitude 18\.96/);
      assert.deepEqual(events[0].trigger, { kind: 'suncalc', time: 'sunrise' });
    } finally {
      teardown(fixture);
    }
  });
});

describe('a sun event that happens today', () => {
  // Berlin, 15 June 2026: an ordinary day with a sunrise.
  const NORMAL_DAY = { zone: 'Europe/Berlin', start: '2026-06-15T00:00:05', trigger: { time: 'sunrise', latitude: 52.5, longitude: 13.4 } };

  it('publishes no reason and no not_armed event', async () => {
    const fixture = setup(NORMAL_DAY);
    try {
      await fixture.extension.start();
      const summary = sunSummary(fixture);
      assert.equal(typeof summary.next_fire, 'string', 'a normal day publishes a next fire');
      assert.equal(summary.no_next_fire_reason, undefined, 'a normal day publishes no reason');
      assert.deepEqual(
        publishedEvents(fixture).filter((event) => event.type === 'not_armed'),
        [],
        'a normal day publishes no not_armed event',
      );
    } finally {
      teardown(fixture);
    }
  });
});

describe('a midnight sun is the same case as a polar night', () => {
  // Tromsø, 15 June 2026: the sun does not set, so a sunset trigger has nothing to arm.
  it('names the sunset that does not set', async () => {
    const fixture = setup({ zone: 'Europe/Oslo', start: '2026-06-15T12:00:00', trigger: { time: 'sunset', latitude: 69.65, longitude: 18.96 } });
    try {
      await fixture.extension.start();
      const summary = sunSummary(fixture);
      assert.equal(summary.next_fire, undefined);
      assert.match(String(summary.no_next_fire_reason), /^The sunset does not occur at latitude 69\.65, longitude 18\.96 on 2026-06-15/);
    } finally {
      teardown(fixture);
    }
  });
});

describe('a multi-trigger automation names the trigger that is absent', () => {
  // Berlin, 15 June 2026: the sunset happens, the astronomical night never falls. The reason must
  // name the night, not the sunset that is armed today.
  it('names the night, not the sunset that happens', async () => {
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-06-15T00:00:05',
      trigger: [
        { time: 'sunset', latitude: 52.5, longitude: 13.4 },
        { time: 'night', latitude: 52.5, longitude: 13.4 },
      ],
    });
    try {
      await fixture.extension.start();
      const events = publishedEvents(fixture).filter((event) => event.type === 'not_armed');
      assert.equal(events.length, 1, `one not_armed event, got ${JSON.stringify(events)}`);
      assert.deepEqual(events[0].trigger, { kind: 'suncalc', time: 'night' });
      assert.match(String(events[0].reason), /^The astronomical night does not occur at latitude 52\.5, longitude 13\.4 on 2026-06-15/);
      assert.equal(typeof sunSummary(fixture).next_fire, 'string', 'the sunset is still armed today');
    } finally {
      teardown(fixture);
    }
  });
});

describe('two absent sun triggers of one automation are both named', () => {
  // Tromsø, 15 December 2026: polar night. Neither the sunrise nor the sunset happens, so both
  // triggers are unarmed and both must reach the feed and the retained reason.
  it('publishes one not_armed row per absent trigger and names both in the summary', async () => {
    const fixture = setup({
      zone: 'Europe/Oslo',
      start: '2026-12-15T12:00:00',
      trigger: [
        { time: 'sunrise', latitude: 69.65, longitude: 18.96 },
        { time: 'sunset', latitude: 69.65, longitude: 18.96 },
      ],
    });
    try {
      await fixture.extension.start();
      const events = publishedEvents(fixture).filter((event) => event.type === 'not_armed');
      assert.deepEqual(
        events.map((event) => event.trigger.time),
        ['sunrise', 'sunset'],
        `one not_armed row per absent trigger, in trigger order, got ${JSON.stringify(events)}`,
      );
      assert.match(String(events[0].reason), /^The sunrise does not occur at latitude 69\.65, longitude 18\.96/);
      assert.match(String(events[1].reason), /^The sunset does not occur at latitude 69\.65, longitude 18\.96/);
      assert.equal(
        sunSummary(fixture).no_next_fire_reason,
        'The sunrise does not occur at latitude 69.65, longitude 18.96 on 2026-12-15, so this trigger is not armed today; it comes back next year. ' +
          'The sunset does not occur at latitude 69.65, longitude 18.96 on 2026-12-15, so this trigger is not armed today; it comes back next year.',
      );
    } finally {
      teardown(fixture);
    }
  });

  // Tromsø, 15 June 2026: polar day. The astronomical night and its end never come, so both are
  // unarmed and both must be named.
  it('names both absent night triggers in a polar summer', async () => {
    const fixture = setup({
      zone: 'Europe/Oslo',
      start: '2026-06-15T12:00:00',
      trigger: [
        { time: 'night', latitude: 69.65, longitude: 18.96 },
        { time: 'nightEnd', latitude: 69.65, longitude: 18.96 },
      ],
    });
    try {
      await fixture.extension.start();
      const events = publishedEvents(fixture).filter((event) => event.type === 'not_armed');
      assert.deepEqual(
        events.map((event) => event.trigger.time),
        ['night', 'nightEnd'],
        `one not_armed row per absent trigger, in trigger order, got ${JSON.stringify(events)}`,
      );
      assert.match(
        String(sunSummary(fixture).no_next_fire_reason),
        /^The astronomical night does not occur at latitude 69\.65, longitude 18\.96 on 2026-06-15.* The end of astronomical night does not occur at latitude 69\.65, longitude 18\.96 on 2026-06-15/,
      );
    } finally {
      teardown(fixture);
    }
  });
});

describe('the reason never claims a cause the engine has not checked', () => {
  // Berlin, 15 June 2026: the sun rises, but the astronomical night never reaches -18°, so nightEnd
  // is absent. The sentence must not say the sun does not rise.
  it('names the absent event instead of saying the sun does not rise', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T00:00:05', trigger: { time: 'nightEnd', latitude: 52.5, longitude: 13.4 } });
    try {
      await fixture.extension.start();
      const summary = sunSummary(fixture);
      assert.equal(summary.next_fire, undefined);
      assert.match(
        String(summary.no_next_fire_reason),
        /^The end of astronomical night does not occur at latitude 52\.5, longitude 13\.4 on 2026-06-15, so this trigger is not armed today; it comes back later in the year\.$/,
      );
    } finally {
      teardown(fixture);
    }
  });
});

describe('the sentence names the absent event and claims no cause', () => {
  // Tromsø, 15 June 2026: polar day. The sentence must not say the sun does not rise, because it
  // stays above the horizon all day.
  it('names the sunrise in polar day without saying it does not rise', async () => {
    const fixture = setup({ zone: 'Europe/Oslo', start: '2026-06-15T12:00:00', trigger: { time: 'sunrise', latitude: 69.65, longitude: 18.96 } });
    try {
      await fixture.extension.start();
      assert.equal(
        sunSummary(fixture).no_next_fire_reason,
        'The sunrise does not occur at latitude 69.65, longitude 18.96 on 2026-06-15, so this trigger is not armed today; it comes back later in the year.',
      );
    } finally {
      teardown(fixture);
    }
  });

  // The North Pole: the sun never crosses the horizon at any time of the year, so the sentence must
  // promise no return. A definition like this loads leniently and never fires.
  it('promises no return for an event that never occurs at the coordinates', async () => {
    const fixture = setup({ zone: 'UTC', start: '2026-06-15T12:00:00', trigger: { time: 'sunrise', latitude: 90, longitude: 0 } });
    try {
      await fixture.extension.start();
      assert.equal(
        sunSummary(fixture).no_next_fire_reason,
        'The sunrise does not occur at latitude 90, longitude 0 on 2026-06-15, so this trigger is not armed today; it never occurs at this location.',
      );
    } finally {
      teardown(fixture);
    }
  });

  // Tromsø, 15 December 2026: polar night. The sentence must not say the sun does not set, because it
  // never comes up at all.
  it('names the sunset in polar night without saying it does not set', async () => {
    const fixture = setup({ zone: 'Europe/Oslo', start: '2026-12-15T12:00:00', trigger: { time: 'sunset', latitude: 69.65, longitude: 18.96 } });
    try {
      await fixture.extension.start();
      assert.equal(
        sunSummary(fixture).no_next_fire_reason,
        'The sunset does not occur at latitude 69.65, longitude 18.96 on 2026-12-15, so this trigger is not armed today; it comes back next year.',
      );
    } finally {
      teardown(fixture);
    }
  });
});

describe('a saved sun automation announces its absence immediately', () => {
  it('publishes the not_armed row on save, without waiting for the nightly reload', async () => {
    const fixture = setup({ zone: 'Europe/Oslo', start: '2026-12-15T12:00:00', trigger: { time: 'solarNoon', latitude: 69.65, longitude: 18.96 } });
    try {
      await fixture.extension.start();
      assert.deepEqual(
        publishedEvents(fixture).filter((event) => event.type === 'not_armed'),
        [],
        'nothing absent before the save',
      );
      const response = request(fixture.host, 'save', {
        name: 'winter sun',
        definition: { trigger: { time: 'sunrise', latitude: 69.65, longitude: 18.96 }, action: LAMP_ON },
      });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      const events = publishedEvents(fixture).filter((event) => event.type === 'not_armed' && event.name === 'winter sun');
      assert.equal(events.length, 1, `one not_armed row after the save, got ${JSON.stringify(events)}`);
      assert.deepEqual(events[0].trigger, { kind: 'suncalc', time: 'sunrise' });
    } finally {
      teardown(fixture);
    }
  });

  it('announces the new absent event when a save replaces one absent event with another', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T00:00:05', trigger: { time: 'night', latitude: 52.5, longitude: 13.4 } });
    try {
      await fixture.extension.start();
      const before = publishedEvents(fixture).filter((event) => event.type === 'not_armed');
      assert.deepEqual(
        before.map((event) => event.trigger.time),
        ['night'],
        'the night is announced first',
      );
      const response = request(fixture.host, 'save', {
        name: 'sun',
        definition: { trigger: { time: 'nightEnd', latitude: 52.5, longitude: 13.4 }, action: LAMP_ON },
      });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      const after = publishedEvents(fixture).filter((event) => event.type === 'not_armed');
      assert.deepEqual(
        after.map((event) => event.trigger.time),
        ['night', 'nightEnd'],
        'the replaced event is announced, not suppressed by the old one',
      );
      assert.match(String(after[1].reason), /^The end of astronomical night does not occur at latitude 52\.5/);
    } finally {
      teardown(fixture);
    }
  });
});

const WATCH_MS = 30 * 1000;

/**
 * Carry the wall clock forward the way a suspend does: the instant moves, the pending timers keep
 * the delay they had left.
 *
 * @param {object} clock the fake clock
 * @param {number} millis how far the wall clock jumps
 */
function suspend(clock, millis) {
  clock.now += millis;
  for (const entry of clock.timers.values()) entry.at += millis;
}

describe('a clock carried across the first absent day announces it', () => {
  // Berlin, 1 May 2026: the astronomical night still falls. Suspended across to 15 June, when it no
  // longer does, so the resumed clock finds an absence the nightly reload never got to announce.
  it('publishes the not_armed row when the clock watch re-derives the day', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-05-01T12:00:00', trigger: { time: 'night', latitude: 52.5, longitude: 13.4 } });
    try {
      await fixture.extension.start();
      assert.deepEqual(
        publishedEvents(fixture).filter((event) => event.type === 'not_armed'),
        [],
        'the night still falls on 1 May',
      );
      const target = new fixture.clock.RealDate('2026-06-15T12:00:00').getTime();
      suspend(fixture.clock, target - fixture.clock.now);
      fixture.clock.tick(WATCH_MS);
      const events = publishedEvents(fixture).filter((event) => event.type === 'not_armed');
      assert.equal(events.length, 1, `one not_armed row after the jump, got ${JSON.stringify(events)}`);
      assert.deepEqual(events[0].trigger, { kind: 'suncalc', time: 'night' });
      assert.match(String(sunSummary(fixture).no_next_fire_reason), /^The astronomical night does not occur at latitude 52\.5/);
    } finally {
      teardown(fixture);
    }
  });
});
