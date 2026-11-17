/**
 * @description Engine tests for the nightly reload: it runs once per local calendar day, also on the
 * night a clock change repeats 23:00 (objection 3), and it publishes the retained state once after
 * it re-armed the time triggers, so the console's next fire is never a day behind (objection 7).
 * Each case fails against the engine as it was before this change. The tests move `process.env.TZ`
 * and always put it back.
 * @file engine-nightly-reload.test.js
 */

const assert = require('node:assert/strict');
const { afterEach, describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, latestState, removeConfigDir, writeConfig } = require('./helpers/harness');

const ENTITIES = [{ ID: '0x001', name: 'lamp' }];
const LAMP_ON = [{ entity: 'lamp', payload: 'turn_on' }];
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const ORIGINAL_TZ = process.env.TZ;
// A reload count this high means the timer is spinning; the test stops the clock instead of hanging.
const SPIN_LIMIT = 100;

afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

/**
 * Set up one isolated extension in a given zone at a given instant.
 *
 * @param {object} options setup options
 * @param {string} options.zone IANA zone the host runs in
 * @param {string} options.start start instant, ISO with an offset when the local time is ambiguous
 * @param {Record<string, unknown>} options.automations automations.yaml content
 * @returns {object} the fixture
 */
function setup({ zone, start, automations }) {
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
 * Count the nightly reloads, the calls the midnight timer makes without a grace argument. The
 * clock watch calls the same method with grace 0 and is not counted. A spinning timer would never
 * let `tick` return, so past SPIN_LIMIT the midnight timer stops re-arming itself.
 *
 * @param {object} fixture fixture returned by setup
 * @returns {{instants: number[]}} the instants the nightly reload ran at
 */
function countNightlyReloads(fixture) {
  const instants = [];
  const original = fixture.extension.reloadTimeAutomations.bind(fixture.extension);
  const originalArm = fixture.extension.startMidnightTimeout.bind(fixture.extension);
  fixture.extension.reloadTimeAutomations = (...args) => {
    if (args.length === 0) instants.push(fixture.clock.now);
    original(...args);
  };
  // Past the limit the midnight timer is not armed again, which ends a spin.
  fixture.extension.startMidnightTimeout = () => {
    if (instants.length < SPIN_LIMIT) originalArm();
  };
  return { instants };
}

// Zones whose clock goes back at midnight, so 23:00 happens twice: Beirut on the last Saturday of
// October (24:00 EEST becomes 23:00 EET), Santiago on the first Saturday of April.
const REPEATED_HOUR_NIGHTS = [
  {
    label: 'Asia/Beirut, 24 October 2026',
    zone: 'Asia/Beirut',
    start: '2026-10-24T20:00:00Z',
    midnight: '2026-10-24T22:00:00Z',
    end: '2026-10-25T01:00:00Z',
  },
  {
    label: 'America/Santiago, 4 April 2026',
    zone: 'America/Santiago',
    start: '2026-04-05T02:00:00Z',
    midnight: '2026-04-05T04:00:00Z',
    end: '2026-04-05T07:00:00Z',
  },
];

describe('the nightly reload runs once on the night 23:00 repeats', () => {
  for (const night of REPEATED_HOUR_NIGHTS) {
    it(`${night.label}: one reload, at the next local midnight`, async () => {
      const fixture = setup({
        zone: night.zone,
        start: night.start,
        automations: { morning: { trigger: { time: '08:00:00' }, action: LAMP_ON } },
      });
      try {
        await fixture.extension.start();
        const reloads = countNightlyReloads(fixture);
        // Every minute, from the evening through the repeated hour to well after the second midnight.
        const stop = new fixture.clock.RealDate(night.end).getTime();
        while (fixture.clock.now < stop && fixture.clock.pending() > 0) fixture.clock.tick(MINUTE);
        assert.equal(reloads.instants.length, 1, `the nightly reload ran ${reloads.instants.length} times, not once`);
        const midnight = new fixture.clock.RealDate(night.midnight).getTime();
        const at = reloads.instants[0];
        assert.ok(at > midnight && at <= midnight + 2 * MINUTE, `it ran at ${new Date(at).toISOString()}, not just after local midnight ${night.midnight}`);
        // The day after: the reload is armed again and runs once more, one local day later.
        fixture.clock.tick(24 * HOUR);
        assert.equal(reloads.instants.length, 2, 'the reload keeps running once a day');
      } finally {
        teardown(fixture);
      }
    });
  }

  it('a plain night still reloads once, just after local midnight', async () => {
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-06-15T23:00:00',
      automations: { morning: { trigger: { time: '08:00:00' }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      const reloads = countNightlyReloads(fixture);
      fixture.clock.tick(3 * HOUR);
      assert.equal(reloads.instants.length, 1);
      const expected = new fixture.clock.RealDate('2026-06-16T00:00:01+02:00').getTime();
      assert.equal(reloads.instants[0], expected, 'at 00:00:01 local, as before');
    } finally {
      teardown(fixture);
    }
  });
});

describe('the nightly reload publishes the retained state once, with a fresh next fire', () => {
  // The sun key moves a little every day, so the next fire published before the reload is the old
  // day's. Berlin, 15 to 16 June: the previous state is the one a stale console would still show.
  const SUNRISE = { time: 'sunrise', latitude: 52.5, longitude: 13.4 };

  /**
   * The state published for the sunrise automation, after one extension ran through midnight.
   *
   * @param {object} fixture fixture returned by setup
   * @param {string} name automation name
   * @returns {object} the automation summary
   */
  function summaryOf(fixture, name) {
    return latestState(fixture.host).automations.find((automation) => automation.name === name);
  }

  it('publishes exactly one state, and its next fire is the new day’s sunrise', async () => {
    const automations = { dawn: { trigger: SUNRISE, action: LAMP_ON } };
    // The oracle: an extension started on the new day computes its own next fire from scratch.
    const oracle = setup({ zone: 'Europe/Berlin', start: '2026-06-16T00:10:00', automations });
    let expected;
    try {
      await oracle.extension.start();
      expected = summaryOf(oracle, 'dawn').next_fire;
    } finally {
      teardown(oracle);
    }

    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T23:50:00', automations });
    try {
      await fixture.extension.start();
      const before = summaryOf(fixture, 'dawn').next_fire;
      assert.notEqual(before, expected, 'the two days must differ or the test proves nothing');
      const publishedBefore = fixture.host.published.filter((entry) => entry.topic === 'automations/state').length;
      fixture.clock.tick(15 * MINUTE);
      const published = fixture.host.published.filter((entry) => entry.topic === 'automations/state');
      assert.equal(published.length - publishedBefore, 1, `the reload published ${published.length - publishedBefore} states, not one`);
      assert.equal(JSON.parse(published.at(-1).payload).automations[0].next_fire, expected, 'the next fire was recomputed for the new day');
      assert.equal(published.at(-1).options.clientOptions.retain, true, 'the state is retained');
    } finally {
      teardown(fixture);
    }
  });
});
