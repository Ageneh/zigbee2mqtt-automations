/**
 * @description Engine tests for the sun condition: "run only after sunset". The condition reads the
 * same SunCalc the sun trigger arms on, so the tests derive the expected sunset from the engine's
 * own armed clock key rather than from a hard-coded astronomy table. The day boundary is pinned on
 * purpose: at 02:00 the most recent sunset is yesterday's, so "after sunset" is true, which is what
 * makes an evening rule keep working past midnight.
 * @file engine-sun-condition.test.js
 */

const assert = require('node:assert/strict');
const { afterEach, describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, removeConfigDir, request, writeConfig } = require('./helpers/harness');

const ENTITIES = [{ ID: '0x001', name: 'lamp' }];
const LAMP_ON = [{ entity: 'lamp', payload: 'turn_on' }];
const MOTION = { entity: 'lamp', state: 'ON' };
const BERLIN = { zone: 'Europe/Berlin', latitude: 52.52, longitude: 13.405 };
const TROMSO = { zone: 'Europe/Oslo', latitude: 69.65, longitude: 18.96 };
const DAY = '2026-03-20';
const NEXT_DAY = '2026-03-21';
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
 * The clock key the engine armed for one automation's sun trigger.
 *
 * @param {object} fixture fixture returned by setup
 * @param {string} name automation name
 * @returns {string} the `hh:mm:ss` key
 */
function armedKey(fixture, name) {
  const entry = Object.entries(fixture.extension.timeAutomations).find(([, list]) => list.some((automation) => automation.name === name));
  assert.ok(entry, `${name} armed a clock key`);
  return entry[0];
}

/**
 * The conditions block of a test request.
 *
 * @param {object} fixture fixture returned by setup
 * @param {string} name automation name
 * @returns {Array<{index: number, result: boolean, detail: string}>} one entry per condition
 */
function conditionsOf(fixture, name) {
  return request(fixture.host, 'test', { name }).data.conditions;
}

/**
 * Move the fake clock to a local instant on the fixture's own day.
 *
 * @param {object} fixture fixture returned by setup
 * @param {string} date local date, `YYYY-MM-DD`
 * @param {string} clockTime local time, `hh:mm:ss`
 */
function tickTo(fixture, date, clockTime) {
  const target = new fixture.clock.RealDate(`${date}T${clockTime}`).getTime();
  fixture.clock.tick(target - fixture.clock.now);
}

/**
 * Minutes to add to a `hh:mm:ss` clock time.
 *
 * @param {string} key the clock time
 * @param {number} minutes signed minutes
 * @returns {string} the shifted clock time
 */
function shiftClock(key, minutes) {
  const [hours, mins, seconds] = key.split(':').map(Number);
  const total = (hours * 60 + mins + minutes) * 60 + seconds;
  const two = (value) => String(value).padStart(2, '0');
  return `${two(Math.floor(total / 3600))}:${two(Math.floor((total % 3600) / 60))}:${two(total % 60)}`;
}

describe('a sun condition asks whether the sun event has passed', () => {
  const automations = {
    sun: { trigger: { time: 'sunset', latitude: BERLIN.latitude, longitude: BERLIN.longitude }, action: LAMP_ON },
    motion: { trigger: MOTION, condition: { sun: 'sunset', latitude: BERLIN.latitude, longitude: BERLIN.longitude }, action: LAMP_ON },
    beforeSunset: { trigger: MOTION, condition: { sun: 'sunset', after: false, latitude: BERLIN.latitude, longitude: BERLIN.longitude }, action: LAMP_ON },
    early: { trigger: MOTION, condition: { sun: 'sunset', offset: -30, latitude: BERLIN.latitude, longitude: BERLIN.longitude }, action: LAMP_ON },
  };

  /**
   * Start the fixture at noon and hand back the sunset clock key of the day.
   *
   * @returns {object} the fixture and the day's sunset key
   */
  async function noonFixture() {
    const fixture = setup({ zone: BERLIN.zone, start: `${DAY}T12:00:00`, automations });
    await fixture.extension.start();
    return { fixture, sunset: armedKey(fixture, 'sun') };
  }

  it('is false in the afternoon and true once the sunset has passed', async () => {
    const { fixture, sunset } = await noonFixture();
    try {
      tickTo(fixture, DAY, shiftClock(sunset, -20));
      assert.equal(conditionsOf(fixture, 'motion')[0].result, false, `20 min before ${sunset} it is not after sunset`);
      tickTo(fixture, DAY, shiftClock(sunset, 1));
      assert.equal(conditionsOf(fixture, 'motion')[0].result, true, `1 min after ${sunset} it is after sunset`);
    } finally {
      teardown(fixture);
    }
  });

  it('the offset moves the event: -30 is satisfied half an hour early, and an absent offset means 0', async () => {
    const { fixture, sunset } = await noonFixture();
    try {
      tickTo(fixture, DAY, shiftClock(sunset, -20));
      assert.equal(conditionsOf(fixture, 'early')[0].result, true, `-30 offset is satisfied 20 min before ${sunset}`);
      assert.equal(conditionsOf(fixture, 'motion')[0].result, false, 'no offset is not satisfied 20 min before the sunset');
    } finally {
      teardown(fixture);
    }
  });

  it('after: false asks the opposite question and answers it about the next sunset', async () => {
    const { fixture, sunset } = await noonFixture();
    try {
      tickTo(fixture, DAY, shiftClock(sunset, -20));
      assert.equal(conditionsOf(fixture, 'beforeSunset')[0].result, true, 'the next sunset is still ahead');
      tickTo(fixture, DAY, shiftClock(sunset, 1));
      assert.equal(conditionsOf(fixture, 'beforeSunset')[0].result, false, 'the sunset has passed');
    } finally {
      teardown(fixture);
    }
  });

  it('at 02:00 "after sunset" is true, because the last sunset is yesterday evening and the last sunrise yesterday morning', async () => {
    const { fixture } = await noonFixture();
    try {
      tickTo(fixture, NEXT_DAY, '02:00:00');
      const after = conditionsOf(fixture, 'motion')[0];
      assert.equal(after.result, true, `02:00 is after yesterday's sunset: ${after.detail}`);
      // The two flags split the clock, so at 02:00 "before sunset" is false: the night rule keeps
      // working past midnight instead of silently switching off.
      const before = conditionsOf(fixture, 'beforeSunset')[0];
      assert.equal(before.result, false, `02:00 is not before the last sunset: ${before.detail}`);
    } finally {
      teardown(fixture);
    }
  });

  it('the test panel and a real run agree about the condition', async () => {
    const { fixture, sunset } = await noonFixture();
    try {
      tickTo(fixture, DAY, shiftClock(sunset, -20));
      assert.equal(conditionsOf(fixture, 'motion')[0].result, false, 'the test says the condition fails');
      const run = request(fixture.host, 'run', { name: 'motion', honour_conditions: true });
      assert.equal(run.data.conditions_failed, true, `the run is stopped by the same condition: ${JSON.stringify(run)}`);
    } finally {
      teardown(fixture);
    }
  });
});

describe('a sun condition where the sun event does not happen', () => {
  it('is false on a day without a sunset, and says so instead of throwing', async () => {
    const fixture = setup({
      zone: TROMSO.zone,
      start: '2026-06-15T12:00:00',
      automations: { motion: { trigger: MOTION, condition: { sun: 'sunset', latitude: TROMSO.latitude, longitude: TROMSO.longitude }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      const [condition] = conditionsOf(fixture, 'motion');
      assert.equal(condition.result, false, `no sunset means the condition cannot be true: ${condition.detail}`);
      assert.match(condition.detail, /does not occur/, `the sentence names the absent event: ${condition.detail}`);
    } finally {
      teardown(fixture);
    }
  });
});

describe('a sun condition is validated like the rest of the definition', () => {
  /**
   * Ask the engine to validate one definition.
   *
   * @param {object} fixture fixture returned by setup
   * @param {object} definition the definition to check
   * @returns {Array<{path: string, message: string}>} the errors
   */
  function errorsOf(fixture, definition) {
    return request(fixture.host, 'validate', { definition }).data.errors;
  }

  it('accepts sunrise and sunset, and refuses every other value, including the trigger events', async () => {
    const fixture = setup({ zone: BERLIN.zone, start: `${DAY}T12:00:00` });
    try {
      await fixture.extension.start();
      for (const sun of ['sunrise', 'sunset']) {
        const good = { trigger: MOTION, condition: { sun, latitude: BERLIN.latitude, longitude: BERLIN.longitude }, action: LAMP_ON };
        assert.deepEqual(errorsOf(fixture, good), [], `${sun} with coordinates is valid`);
      }
      for (const sun of ['midnight', 'dusk', 'solarNoon']) {
        const unknown = { trigger: MOTION, condition: { sun, latitude: BERLIN.latitude, longitude: BERLIN.longitude }, action: LAMP_ON };
        assert.ok(
          errorsOf(fixture, unknown).some((error) => /is not sunrise or sunset/.test(error.message)),
          `#${sun}# is refused: ${JSON.stringify(errorsOf(fixture, unknown))}`,
        );
      }
    } finally {
      teardown(fixture);
    }
  });

  it('refuses a sun condition with no coordinates and no sun trigger to borrow them from', async () => {
    const fixture = setup({ zone: BERLIN.zone, start: `${DAY}T12:00:00` });
    try {
      await fixture.extension.start();
      const errors = errorsOf(fixture, { trigger: MOTION, condition: { sun: 'sunset' }, action: LAMP_ON });
      assert.ok(
        errors.some((error) => /needs latitude and longitude/.test(error.message)),
        `a place is required: ${JSON.stringify(errors)}`,
      );
    } finally {
      teardown(fixture);
    }
  });

  it('takes the coordinates from a sun trigger of the same definition when the condition has none', async () => {
    // An automation that both fires on a sun event and on the motion sensor: the condition borrows
    // the place from the sun trigger instead of repeating the coordinates.
    const triggers = [{ time: 'sunset', latitude: BERLIN.latitude, longitude: BERLIN.longitude }, MOTION];
    const fixture = setup({
      zone: BERLIN.zone,
      start: `${DAY}T12:00:00`,
      automations: { borrowed: { trigger: triggers, condition: { sun: 'sunset' }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      const noon = conditionsOf(fixture, 'borrowed')[0];
      assert.equal(noon.result, false, `a noon check answers instead of failing on a missing place: ${noon.detail}`);
      const sunset = armedKey(fixture, 'borrowed');
      tickTo(fixture, DAY, shiftClock(sunset, 1));
      const after = conditionsOf(fixture, 'borrowed')[0];
      assert.equal(after.result, true, `the borrowed coordinates are the trigger's: ${after.detail}`);
    } finally {
      teardown(fixture);
    }
  });

  it('refuses an offset that is not a number and an after that is not true or false', async () => {
    const fixture = setup({ zone: BERLIN.zone, start: `${DAY}T12:00:00` });
    try {
      await fixture.extension.start();
      const badOffset = { trigger: MOTION, condition: { sun: 'sunset', offset: '30', latitude: BERLIN.latitude, longitude: BERLIN.longitude }, action: LAMP_ON };
      assert.ok(
        errorsOf(fixture, badOffset).some((error) => /not a number of minutes/.test(error.message)),
        `a string offset is refused: ${JSON.stringify(errorsOf(fixture, badOffset))}`,
      );
      const badAfter = { trigger: MOTION, condition: { sun: 'sunset', after: 'yes', latitude: BERLIN.latitude, longitude: BERLIN.longitude }, action: LAMP_ON };
      assert.ok(
        errorsOf(fixture, badAfter).some((error) => /not true or false/.test(error.message)),
        `a non-boolean after is refused: ${JSON.stringify(errorsOf(fixture, badAfter))}`,
      );
    } finally {
      teardown(fixture);
    }
  });
});
