/**
 * @description Engine tests for the clock watch: a trigger a suspend carried past its time, a
 * backward clock step, and the zone the engine publishes. A suspend is reproduced with the fake
 * clock: the wall clock jumps forward while every pending timer keeps its remaining delay, which
 * is what the monotonic timers of a suspended process do, so no timer ever runs the trigger.
 * @file engine-clock-watch.test.js
 */

const assert = require('node:assert/strict');
const { afterEach, describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, latestState, removeConfigDir, writeConfig } = require('./helpers/harness');

const ENTITIES = [{ ID: '0x001', name: 'lamp' }];
const LAMP_ON = [{ entity: 'lamp', payload: 'turn_on' }];
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const WATCH_MS = 30 * 1000;
const ORIGINAL_TZ = process.env.TZ;

afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

/**
 * One isolated extension on a fake clock, with an 08:00 daily trigger.
 *
 * @param {string} start local start time, ISO without offset
 * @returns {object} the fixture
 */
function setup(start) {
  process.env.TZ = 'Europe/Berlin';
  const clock = new FakeClock(start);
  clock.install();
  const dir = createConfigDir();
  writeConfig('automations.yaml', { morning: { trigger: { time: '08:00:00' }, action: LAMP_ON } });
  writeConfig('scenes.yaml', {});
  const host = createHost({ entities: ENTITIES });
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
 * @param {object} fixture fixture returned by setup
 */
function teardown(fixture) {
  fixture.clock.restore();
  removeConfigDir(fixture.dir);
}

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

/**
 * @param {object} host the fake host
 * @returns {Array<object>} every event the extension published, oldest first
 */
function events(host) {
  return host.published.filter((entry) => entry.topic === 'automations/event').map((entry) => JSON.parse(entry.payload));
}

describe('a trigger the clock was carried past', () => {
  it('fires once, late, with a warning, when the suspend ends less than 10 minutes after the time', async () => {
    const fixture = setup('2026-06-15T07:00:00');
    try {
      await fixture.extension.start();
      const due = new fixture.clock.RealDate('2026-06-15T08:00:00').getTime();
      // Suspended at 07:00, resumed at 08:04: the 08:00 timer still has an hour of monotonic delay.
      suspend(fixture.clock, due + 4 * MINUTE - fixture.clock.now);
      assert.equal(fixture.firedAt.length, 0, 'nothing ran during the suspend');
      fixture.clock.tick(WATCH_MS);
      assert.equal(fixture.firedAt.length, 1, 'the watch ran the skipped trigger');
      // The log line names the due time on the host clock, never a UTC instant: an ISO stamp beside
      // screens that render the host zone is a claim about a time in another zone.
      const late = fixture.host.logLines.filter((line) => line.level === 'warning' && /should have fired at 08:00:00/.test(line.message));
      assert.equal(late.length, 1, `a warning names the due time: ${JSON.stringify(fixture.host.logLines.map((l) => l.message).slice(-4))}`);
      assert.doesNotMatch(late[0].message, /\d{4}-\d{2}-\d{2}T/, 'no ISO instant in the sentence');
      const triggered = events(fixture.host).filter((event) => event.type === 'triggered');
      assert.equal(triggered.length, 1);
      assert.ok(triggered[0].trigger.late_ms >= 4 * MINUTE, 'the event says how late it ran');
      // A late fire is the engine following its rules, not a failure. It is still recorded — a
      // trigger that fires late every night is a fault the owner must see — but with the class that
      // says so, so the console states it as a late fire rather than as an error.
      const summary = latestState(fixture.host).automations[0];
      assert.equal(summary.last_error?.kind, 'late', JSON.stringify(summary));
      assert.equal(summary.last_error.trigger.time, '08:00:00');
      assert.equal(summary.last_error.trigger.due_at, '2026-06-15T06:00:00.000Z');
      assert.ok(summary.last_error.trigger.late_ms >= 4 * MINUTE, 'the record says how late it ran');
      assert.doesNotMatch(summary.last_error.message, /\d{4}-\d{2}-\d{2}T/, 'the message carries no ISO instant');
      // The same occurrence never runs again, and tomorrow's is armed.
      fixture.clock.tick(HOUR);
      assert.equal(fixture.firedAt.length, 1, 'still once');
      fixture.clock.tick(24 * HOUR);
      assert.equal(fixture.firedAt.length, 2, 'tomorrow runs on time');
    } finally {
      teardown(fixture);
    }
  });

  it('is skipped with a missed event and a warning when the suspend ends 10 minutes or more after the time', async () => {
    const fixture = setup('2026-06-15T07:00:00');
    try {
      await fixture.extension.start();
      const due = new fixture.clock.RealDate('2026-06-15T08:00:00').getTime();
      suspend(fixture.clock, due + 3 * HOUR - fixture.clock.now);
      fixture.clock.tick(WATCH_MS);
      assert.equal(fixture.firedAt.length, 0, 'a trigger three hours late does not run');
      const missed = events(fixture.host).filter((event) => event.type === 'missed');
      assert.equal(missed.length, 1);
      assert.equal(missed[0].trigger.due_at, '2026-06-15T06:00:00.000Z');
      const warning = fixture.host.logLines.filter((line) => line.level === 'warning' && /should have fired at 08:00:00/.test(line.message) && /missed/.test(line.message));
      assert.equal(warning.length, 1, 'a visible log line names the time it should have fired');
      fixture.clock.tick(2 * HOUR);
      assert.equal(fixture.firedAt.length, 0, 'it is not run later either');
      fixture.clock.tick(24 * HOUR);
      assert.equal(fixture.firedAt.length, 1, 'tomorrow runs on time');
    } finally {
      teardown(fixture);
    }
  });

  it('a trigger whose timer already ran is not run a second time by the watch', async () => {
    const fixture = setup('2026-06-15T07:59:00');
    try {
      await fixture.extension.start();
      fixture.clock.tick(2 * MINUTE);
      assert.equal(fixture.firedAt.length, 1, 'the timer ran it on time');
      suspend(fixture.clock, 5 * MINUTE);
      fixture.clock.tick(WATCH_MS);
      assert.equal(fixture.firedAt.length, 1, 'the clock jump did not run it again');
    } finally {
      teardown(fixture);
    }
  });
});

describe('a clock stepped backward', () => {
  it('does not run a trigger twice for one occurrence', async () => {
    const fixture = setup('2026-06-15T07:30:00');
    try {
      await fixture.extension.start();
      fixture.clock.tick(31 * MINUTE);
      assert.equal(fixture.firedAt.length, 1, 'ran at 08:00');
      // The clock is stepped back to 07:00; 08:00 is ahead again.
      fixture.clock.now -= HOUR + 31 * MINUTE;
      fixture.clock.tick(WATCH_MS);
      fixture.clock.tick(3 * HOUR);
      assert.equal(fixture.firedAt.length, 1, `fired ${fixture.firedAt.length} times for one occurrence`);
      fixture.clock.tick(24 * HOUR);
      assert.equal(fixture.firedAt.length, 2, 'the next day runs');
    } finally {
      teardown(fixture);
    }
  });

  it('fires once when the step lands before a time that never ran', async () => {
    const fixture = setup('2026-06-15T07:30:00');
    try {
      await fixture.extension.start();
      // Stepped back an hour before 08:00 was reached: it runs once, at the new 08:00.
      fixture.clock.now -= HOUR;
      fixture.clock.tick(WATCH_MS);
      fixture.clock.tick(3 * HOUR);
      assert.equal(fixture.firedAt.length, 1);
    } finally {
      teardown(fixture);
    }
  });
});

describe('the host zone', () => {
  it('publishes the engine zone in the retained state, additively', async () => {
    const fixture = setup('2026-06-15T07:00:00');
    try {
      await fixture.extension.start();
      const state = latestState(fixture.host);
      assert.equal(state.timezone, 'Europe/Berlin');
      assert.equal(state.version, 1, 'the payload keeps its shape');
      assert.ok(Array.isArray(state.automations) && Array.isArray(state.scenes));
    } finally {
      teardown(fixture);
    }
  });

  it('follows a change of /etc/localtime that the process could not see by itself', async () => {
    const fixture = setup('2026-06-15T07:00:00');
    try {
      let link = 'Europe/Berlin';
      fixture.extension.readLocaltimeZone = () => link;
      await fixture.extension.start();
      link = 'America/New_York';
      fixture.clock.tick(WATCH_MS);
      assert.equal(process.env.TZ, 'America/New_York', 'the watch made the process adopt the new zone');
      assert.equal(latestState(fixture.host).timezone, 'America/New_York');
      assert.ok(
        fixture.host.logLines.some((line) => line.level === 'info' && /timezone changed/.test(line.message)),
        'the change is logged',
      );
    } finally {
      teardown(fixture);
    }
  });

  it('leaves the zone alone when the host has no /etc/localtime link', async () => {
    const fixture = setup('2026-06-15T07:00:00');
    try {
      fixture.extension.readLocaltimeZone = () => undefined;
      await fixture.extension.start();
      fixture.clock.tick(WATCH_MS);
      assert.equal(process.env.TZ, 'Europe/Berlin');
      assert.equal(latestState(fixture.host).timezone, 'Europe/Berlin');
    } finally {
      teardown(fixture);
    }
  });
});

describe('a suspend that crosses midnight', () => {
  /**
   * The critic's scenario: Berlin, one 08:00:00 automation, process started at 22:00, suspended at
   * 23:00. The 08:00 of the new day was never armed, because the nightly reload only runs at
   * midnight and a suspended process does not reach it.
   *
   * @param {string} resumeLocal local resume instant
   * @returns {Promise<object>} the fixture, resumed and ticked once
   */
  async function overnight(resumeLocal) {
    const fixture = setup('2026-06-15T22:00:00');
    await fixture.extension.start();
    fixture.clock.tick(HOUR); // 23:00, still the old day
    suspend(fixture.clock, new fixture.clock.RealDate(resumeLocal).getTime() - fixture.clock.now);
    assert.equal(fixture.firedAt.length, 0, 'nothing ran during the suspend');
    fixture.clock.tick(WATCH_MS);
    return fixture;
  }

  it('runs the new day trigger late when the resume is under 10 minutes after it', async () => {
    const fixture = await overnight('2026-06-16T08:05:00');
    try {
      assert.equal(fixture.firedAt.length, 1, 'the watch ran the new day trigger');
      const triggered = events(fixture.host).filter((event) => event.type === 'triggered');
      assert.equal(triggered.length, 1);
      assert.ok(triggered[0].trigger.late_ms >= 5 * MINUTE, 'the event says how late it ran');
      const summary = latestState(fixture.host).automations[0];
      assert.equal(summary.last_error?.kind, 'late', JSON.stringify(summary));
      assert.equal(summary.last_error.trigger.due_at, '2026-06-16T06:00:00.000Z');
      fixture.clock.tick(HOUR);
      assert.equal(fixture.firedAt.length, 1, 'still once');
      fixture.clock.tick(24 * HOUR);
      assert.equal(fixture.firedAt.length, 2, 'the next day runs on time');
    } finally {
      teardown(fixture);
    }
  });

  it('records the new day trigger as missed when the resume is 10 minutes or more after it', async () => {
    const fixture = await overnight('2026-06-16T11:00:00');
    try {
      assert.equal(fixture.firedAt.length, 0, 'a trigger three hours late does not run');
      const missed = events(fixture.host).filter((event) => event.type === 'missed');
      assert.equal(missed.length, 1, 'one missed event');
      assert.equal(missed[0].trigger.due_at, '2026-06-16T06:00:00.000Z');
      const summary = latestState(fixture.host).automations[0];
      assert.equal(summary.last_error?.kind, 'missed', JSON.stringify(summary));
      assert.equal(summary.last_error.trigger.time, '08:00:00');
      assert.equal(summary.last_error.trigger.due_at, '2026-06-16T06:00:00.000Z');
      assert.doesNotMatch(summary.last_error.message, /\d{4}-\d{2}-\d{2}T/, 'the message carries no ISO instant');
      fixture.clock.tick(2 * HOUR);
      assert.equal(fixture.firedAt.length, 0, 'it is not run later either');
      fixture.clock.tick(24 * HOUR);
      assert.equal(fixture.firedAt.length, 1, 'the next day runs on time');
    } finally {
      teardown(fixture);
    }
  });

  it('settles a 00:10:00 trigger after a short hop from 23:50 to 00:20', async () => {
    process.env.TZ = 'Europe/Berlin';
    const clock = new FakeClock('2026-06-15T23:40:00');
    clock.install();
    const dir = createConfigDir();
    writeConfig('automations.yaml', { early: { trigger: { time: '00:10:00' }, action: LAMP_ON } });
    writeConfig('scenes.yaml', {});
    const host = createHost({ entities: ENTITIES });
    const extension = createExtension(host);
    const fixture = { clock, dir, host, extension };
    try {
      await extension.start();
      clock.tick(10 * MINUTE); // 23:50
      suspend(clock, 30 * MINUTE); // 00:20
      clock.tick(WATCH_MS);
      const settled = events(host).filter((event) => event.type === 'triggered' || event.type === 'missed');
      assert.equal(settled.length, 1, `one outcome: ${JSON.stringify(settled)}`);
      assert.equal(settled[0].type, 'missed', 'ten minutes late is a missed event');
    } finally {
      teardown(fixture);
    }
  });

  it('does not settle a trigger that was already past when the process started', async () => {
    const fixture = setup('2026-06-15T09:00:00');
    try {
      await fixture.extension.start();
      suspend(fixture.clock, 2 * HOUR);
      fixture.clock.tick(WATCH_MS);
      assert.deepEqual(
        events(fixture.host).filter((event) => event.type === 'missed'),
        [],
        '08:00 passed before the process ran',
      );
      assert.equal(fixture.firedAt.length, 0);
    } finally {
      teardown(fixture);
    }
  });
});
