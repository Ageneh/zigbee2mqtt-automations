/**
 * @description Pin the weekday rule on the real engine: a weekday condition means the calendar day of
 * the instant, the way Home Assistant reads it and every build before 167e3c3 read it. This file
 * proves that behaviour rather than trusting the comment in `evaluateTimeCondition`; a failure here
 * is a defect, not a preference. It runs through the built `dist/automations.js` with a fake clock and
 * touches no network.
 * @file engine-weekday-calendar.test.js
 */

const assert = require('node:assert/strict');
const { afterEach, describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, removeConfigDir, writeConfig } = require('./helpers/harness');

const ENTITIES = [{ ID: '0x001', name: 'lamp' }];
const ORIGINAL_TZ = process.env.TZ;

afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

/**
 * Set up one isolated extension in a given zone at a given local start time.
 *
 * @param {{zone: string, start: string}} options setup options
 * @returns {object} the fixture
 */
function setup({ zone, start }) {
  process.env.TZ = zone;
  const clock = new FakeClock(start);
  clock.install();
  const dir = createConfigDir();
  writeConfig('automations.yaml', {});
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
 * Evaluate one time condition with the clock set to a local instant.
 *
 * @param {object} fixture fixture returned by setup
 * @param {string} localIso local instant, ISO without offset
 * @param {object} condition the time condition
 * @returns {boolean} the verdict
 */
function at(fixture, localIso, condition) {
  fixture.clock.now = new fixture.clock.RealDate(localIso).getTime();
  return fixture.extension.evaluateTimeCondition(condition).result;
}

// 2026-06-15 is a Monday and 2026-06-16 a Tuesday, so the three instants below sit on the calendar
// day the condition names or on the next one.
const MONDAY_LATE = '2026-06-15T23:00:00';
const MONDAY_EARLY = '2026-06-15T05:00:00';
const TUESDAY_EARLY = '2026-06-16T05:00:00';

describe('a weekday condition means the calendar day of the instant', () => {
  it('a weekday with a span across midnight keeps the small hours on the day they fall', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00' });
    try {
      await fixture.extension.start();
      const night = { weekday: ['mon'], between: '20:00:00-06:00:00' };
      assert.equal(at(fixture, MONDAY_LATE, night), true, 'Monday 23:00 is inside Monday 20:00-24:00');
      assert.equal(at(fixture, MONDAY_EARLY, night), true, 'Monday 05:00 is inside Monday 00:00-06:00');
      assert.equal(at(fixture, TUESDAY_EARLY, night), false, 'Tuesday 05:00 belongs to Tuesday, not Monday');
    } finally {
      teardown(fixture);
    }
  });

  it('a weekday with an after/before pair keeps the same calendar day', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00' });
    try {
      await fixture.extension.start();
      const window = { weekday: ['mon'], after: '04:00:00', before: '23:30:00' };
      assert.equal(at(fixture, MONDAY_LATE, window), true, 'Monday 23:00 is after 04:00 and before 23:30');
      assert.equal(at(fixture, MONDAY_EARLY, window), true, 'Monday 05:00 is after 04:00 and before 23:30');
      assert.equal(at(fixture, TUESDAY_EARLY, window), false, 'Tuesday 05:00 belongs to Tuesday, not Monday');
      assert.equal(at(fixture, '2026-06-15T03:00:00', window), false, 'Monday 03:00 is before the window opens');
    } finally {
      teardown(fixture);
    }
  });

  it('the runtime path that runs a trigger uses the same calendar day', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00' });
    try {
      await fixture.extension.start();
      // checkCondition is the path an event trigger runs through; it must agree with the public
      // evaluator rather than carry a second copy of the rule.
      const condition = { weekday: ['mon'], between: '20:00:00-06:00:00' };
      fixture.clock.now = new fixture.clock.RealDate(MONDAY_EARLY).getTime();
      assert.equal(fixture.extension.checkCondition({ name: 'probe' }, condition), true, 'Monday 05:00 runs');
      fixture.clock.now = new fixture.clock.RealDate(TUESDAY_EARLY).getTime();
      assert.equal(fixture.extension.checkCondition({ name: 'probe' }, condition), false, 'Tuesday 05:00 does not run');
    } finally {
      teardown(fixture);
    }
  });
});
