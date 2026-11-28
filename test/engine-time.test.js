/**
 * @description Engine tests for time handling: the `between` span across clock-change days, a host
 * timezone change while timers are armed, and the published `next_fire` across a DST boundary.
 * Each case fails against the engine as it was before the time-engine fix. The tests move
 * `process.env.TZ`, which Node honours for later local-time conversions, and always put it back.
 * @file engine-time.test.js
 */

const assert = require('node:assert/strict');
const { afterEach, describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, latestState, removeConfigDir, request, writeConfig } = require('./helpers/harness');

const ENTITIES = [{ ID: '0x001', name: 'lamp' }];
const LAMP_ON = [{ entity: 'lamp', payload: 'turn_on' }];
const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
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
  // Stamp every send with the instant it happened, so a test can say when an automation fired.
  const firedAt = [];
  const emit = host.eventBus.emitMQTTMessage;
  host.eventBus.emitMQTTMessage = (message) => {
    firedAt.push(clock.now);
    emit(message);
  };
  const extension = createExtension(host);
  return { clock, dir, host, extension, firedAt };
}

/**
 * Tear one fixture down.
 *
 * @param {object} fixture fixture returned by setup
 */
function teardown(fixture) {
  fixture.clock.restore();
  removeConfigDir(fixture.dir);
}

/**
 * Evaluate one time condition at a local wall-clock instant by moving the fake clock there.
 *
 * @param {object} fixture fixture returned by setup
 * @param {string} localIso the local instant, ISO without offset
 * @param {object} condition the time condition
 * @returns {boolean} the verdict
 */
function evaluateAt(fixture, localIso, condition) {
  fixture.clock.now = new fixture.clock.RealDate(localIso).getTime();
  return fixture.extension.evaluateTimeCondition(condition).result;
}

/**
 * Ask the extension whether a definition with one `between` condition validates.
 *
 * @param {object} fixture fixture returned by setup
 * @param {string} between the span
 * @returns {boolean} whether it validates
 */
function validates(fixture, between) {
  const definition = { trigger: { entity: 'lamp', state: 'ON' }, condition: [{ between }], action: LAMP_ON };
  return request(fixture.host, 'validate', { definition }).data.valid;
}

describe('between compares clock times, not Dates built on a day that may lack the hour', async () => {
  const SPAN = '02:00:00-03:00:00';
  const NIGHT_SPAN = '22:00:00-02:00:00';

  it('on the spring-forward day the span validates and holds no moment, its end being exclusive', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-03-29T12:00:00' });
    try {
      await fixture.extension.start();
      assert.equal(validates(fixture, SPAN), true, 'a span that validates on an ordinary day validates today too');
      // 02:xx does not exist today and the end 03:00:00 is exclusive, so no moment of today is inside.
      assert.equal(evaluateAt(fixture, '2026-03-29T01:00:00', { between: SPAN }), false, '01:00 is before the span');
      assert.equal(evaluateAt(fixture, '2026-03-29T03:00:00', { between: SPAN }), false, '03:00:00 is the span end, exclusive');
      assert.equal(evaluateAt(fixture, '2026-03-29T03:30:00', { between: SPAN }), false, '03:30 is after the span');
      assert.equal(evaluateAt(fixture, '2026-03-29T12:00:00', { between: SPAN }), false, 'noon is outside the span');
    } finally {
      teardown(fixture);
    }
  });

  it('on the autumn repeated-hour day both 02:30 occurrences are inside the span', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-10-25T12:00:00' });
    try {
      await fixture.extension.start();
      assert.equal(validates(fixture, SPAN), true);
      const firstOccurrence = new fixture.clock.RealDate('2026-10-25T00:30:00Z').getTime(); // 02:30 CEST
      const secondOccurrence = firstOccurrence + HOUR; // 02:30 CET
      for (const instant of [firstOccurrence, secondOccurrence]) {
        fixture.clock.now = instant;
        assert.equal(fixture.extension.evaluateTimeCondition({ between: SPAN }).result, true, new fixture.clock.RealDate(instant).toISOString());
      }
      assert.equal(evaluateAt(fixture, '2026-10-25T01:00:00', { between: SPAN }), false, '01:00 is before the span');
      assert.equal(evaluateAt(fixture, '2026-10-25T03:30:00', { between: SPAN }), false, '03:30 is after the span');
    } finally {
      teardown(fixture);
    }
  });

  it('on an ordinary day the span is the same span', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00' });
    try {
      await fixture.extension.start();
      assert.equal(validates(fixture, SPAN), true);
      assert.equal(evaluateAt(fixture, '2026-06-15T01:59:59', { between: SPAN }), false);
      assert.equal(evaluateAt(fixture, '2026-06-15T02:00:00', { between: SPAN }), true);
      assert.equal(evaluateAt(fixture, '2026-06-15T02:30:00', { between: SPAN }), true);
      assert.equal(evaluateAt(fixture, '2026-06-15T02:59:59', { between: SPAN }), true);
      assert.equal(evaluateAt(fixture, '2026-06-15T03:00:00', { between: SPAN }), false, 'the end second is outside');
      assert.equal(evaluateAt(fixture, '2026-06-15T03:00:01', { between: SPAN }), false);
    } finally {
      teardown(fixture);
    }
  });

  it('an overnight span keeps its meaning on both clock-change days', async () => {
    for (const day of ['2026-03-29', '2026-10-25', '2026-06-15']) {
      const fixture = setup({ zone: 'Europe/Berlin', start: `${day}T12:00:00` });
      try {
        await fixture.extension.start();
        assert.equal(validates(fixture, NIGHT_SPAN), true, day);
        assert.equal(evaluateAt(fixture, `${day}T23:00:00`, { between: NIGHT_SPAN }), true, `${day} 23:00`);
        assert.equal(evaluateAt(fixture, `${day}T01:00:00`, { between: NIGHT_SPAN }), true, `${day} 01:00`);
        assert.equal(evaluateAt(fixture, `${day}T12:00:00`, { between: NIGHT_SPAN }), false, `${day} 12:00`);
        assert.equal(evaluateAt(fixture, `${day}T03:30:00`, { between: NIGHT_SPAN }), false, `${day} 03:30`);
      } finally {
        teardown(fixture);
      }
    }
  });

  it('a zero-length span stays refused at save, and a malformed one is false everywhere', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-03-29T12:00:00' });
    try {
      await fixture.extension.start();
      assert.equal(validates(fixture, '02:00:00-02:00:00'), false);
      assert.equal(validates(fixture, '02:00:00'), false);
      assert.equal(validates(fixture, '25:00:00-03:00:00'), false);
      // Equal ends are the one form that is refused at save yet still runs: a definition that loaded
      // before the rule tightened means "all day", see engine-sun-span.test.js. Malformed text never does.
      for (const bad of ['02:00:00', '25:00:00-03:00:00']) {
        assert.equal(evaluateAt(fixture, '2026-03-29T12:00:00', { between: bad }), false, `${bad} is false at run time, never always-true`);
      }
    } finally {
      teardown(fixture);
    }
  });
});

describe('a host timezone change re-derives the armed timers', () => {
  it('fires a clock trigger once, at the new local time, after Berlin -> New York', async () => {
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-06-15T10:00:00',
      automations: { evening: { trigger: { time: '20:00:00' }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      assert.equal(fixture.extension.timeTriggerTimeouts.size, 1, 'one timer armed before the change');
      process.env.TZ = 'America/New_York';
      // Let the process notice: one minute is more than any periodic check may wait.
      fixture.clock.tick(2 * MINUTE);
      assert.equal(fixture.extension.timeTriggerTimeouts.size, 1, 'still exactly one live timer, the old one is gone');
      fixture.clock.tick(26 * HOUR);
      assert.equal(fixture.firedAt.length, 1, `fired ${fixture.firedAt.length} times: ${fixture.firedAt.map((at) => new Date(at).toISOString()).join(', ')}`);
      const localHour = new Date(fixture.firedAt[0]).toLocaleTimeString('en-GB', { timeZone: 'America/New_York', hour12: false });
      assert.equal(localHour, '20:00:00', 'it fired at 20:00 New York, not at the old absolute instant');
    } finally {
      teardown(fixture);
    }
  });

  it('does not fire at the old absolute instant and does not leave the midnight reload on the old zone', async () => {
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-06-15T10:00:00',
      automations: { evening: { trigger: { time: '20:00:00' }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      const oldInstant = new fixture.clock.RealDate('2026-06-15T20:00:00+02:00').getTime();
      process.env.TZ = 'America/New_York';
      fixture.clock.tick(2 * MINUTE);
      fixture.clock.tick(oldInstant - fixture.clock.now + 5 * MINUTE);
      assert.equal(fixture.firedAt.length, 0, 'the stale timer must not fire at 18:00Z');
      // The reload timer was armed against Berlin 23:59:59; it has to sit on New York 23:59:59.
      const midnightNewYork = new fixture.clock.RealDate('2026-06-15T23:59:59-04:00').getTime();
      fixture.clock.tick(midnightNewYork - fixture.clock.now - 30 * 1000);
      assert.equal(fixture.firedAt.length, 1, 'the evening trigger fired once on the new local day');
      fixture.clock.tick(HOUR);
      assert.equal(fixture.firedAt.length, 1, 'the reload at New York midnight did not fire it again');
    } finally {
      teardown(fixture);
    }
  });

  it('stop leaves no timer behind', async () => {
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-06-15T10:00:00',
      automations: { evening: { trigger: { time: '20:00:00' }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      await fixture.extension.stop();
      assert.equal(fixture.clock.pending(), 0, 'every timer, the zone watch included, is cleared');
    } finally {
      teardown(fixture);
    }
  });
});

describe('the published next_fire is the next local occurrence, not now plus 24 hours', () => {
  /**
   * The next_fire the extension publishes for the one automation of a fixture.
   *
   * @param {object} fixture fixture returned by setup
   * @returns {string} the ISO timestamp
   */
  function publishedNextFire(fixture) {
    return latestState(fixture.host).automations[0].next_fire;
  }

  it('keeps 12:00 across the spring-forward boundary', async () => {
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-03-28T13:00:00',
      automations: { noon: { trigger: { time: '12:00:00' }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      // Tomorrow is the 29th, noon CEST = 10:00Z. Adding 24 h to today's 11:00Z noon gave 11:00Z.
      assert.equal(publishedNextFire(fixture), '2026-03-29T10:00:00.000Z');
    } finally {
      teardown(fixture);
    }
  });

  it('keeps 12:00 across the autumn boundary', async () => {
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-10-24T13:00:00',
      automations: { noon: { trigger: { time: '12:00:00' }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      // Tomorrow is the 25th, noon CET = 11:00Z. Adding 24 h to today's 10:00Z noon gave 10:00Z.
      assert.equal(publishedNextFire(fixture), '2026-10-25T11:00:00.000Z');
    } finally {
      teardown(fixture);
    }
  });

  it('still reports a time later today as today', async () => {
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-03-28T10:00:00',
      automations: { noon: { trigger: { time: '12:00:00' }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      assert.equal(publishedNextFire(fixture), '2026-03-28T11:00:00.000Z');
    } finally {
      teardown(fixture);
    }
  });
});
