/**
 * @description Engine tests for the five time rules the owner decided:
 * 1. a clock trigger whose time the clock skips fires once, when the skip ends;
 * 2. a clock trigger whose time the clock repeats fires once, on the first pass;
 * 3. a span end is exclusive, so a span and its mirror partition the day;
 * 4. a sun event that no day of the year has is refused at save, one that returns is not;
 * 5. an execute_once automation that ran stays spent across a restart.
 * Each rule has a case that fails against the engine as it was before the change. The tests move
 * `process.env.TZ` and always put it back.
 * @file engine-time-rules.test.js
 */

const assert = require('node:assert/strict');
const { afterEach, describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, latestState, readConfig, removeConfigDir, request, writeConfig } = require('./helpers/harness');

const ENTITIES = [{ ID: '0x001', name: 'lamp' }];
const LAMP_ON = [{ entity: 'lamp', payload: 'turn_on' }];
const EVENT_TRIGGER = { entity: 'lamp', state: 'ON' };
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const ORIGINAL_TZ = process.env.TZ;

afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

/**
 * Put a host on a fake clock that stamps every send with the instant it happened.
 *
 * @param {FakeClock} clock the installed clock
 * @returns {{host: object, extension: object, firedAt: number[]}} the host, the extension on it and the send log
 */
function startHost(clock) {
  const host = createHost({ entities: ENTITIES });
  const firedAt = [];
  const emit = host.eventBus.emitMQTTMessage;
  host.eventBus.emitMQTTMessage = (message) => {
    firedAt.push(clock.now);
    emit(message);
  };
  return { host, extension: createExtension(host), firedAt };
}

/**
 * One isolated extension in a zone, on a fake clock, with the given automations on disk.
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
  return { clock, dir, ...startHost(clock) };
}

/**
 * @param {object} fixture fixture returned by setup
 */
function teardown(fixture) {
  fixture.clock.restore();
  removeConfigDir(fixture.dir);
}

/**
 * Advance the fake clock in watch-sized steps, the way a running process lives through them.
 *
 * @param {FakeClock} clock the fake clock
 * @param {number} millis how far to go
 */
function advance(clock, millis) {
  for (let elapsed = 0; elapsed < millis; elapsed += 30 * 1000) clock.tick(30 * 1000);
}

/**
 * @param {object} fixture fixture returned by setup
 * @param {string} name automation name
 * @returns {object} its published summary
 */
function summaryOf(fixture, name) {
  return latestState(fixture.host).automations.find((entry) => entry.name === name);
}

describe('rule 1: a time the clock skips fires once, when the skip ends', () => {
  const AUTOMATIONS = { early: { trigger: { time: '02:30:00' }, action: LAMP_ON } };

  it('fires 02:30 at 03:00 on the spring-forward day, once, and not at 03:30', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-03-29T00:10:00', automations: AUTOMATIONS });
    try {
      await fixture.extension.start();
      advance(fixture.clock, 4 * HOUR);
      const at = (iso) => new fixture.clock.RealDate(iso).getTime();
      assert.deepEqual(fixture.firedAt, [at('2026-03-29T01:00:00Z')], 'once, at 03:00 CEST, the moment the clock jumps over 02:30');
    } finally {
      teardown(fixture);
    }
  });

  it('publishes the resolved time for that day, and the written time again the day after', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-03-29T00:10:00', automations: AUTOMATIONS });
    try {
      await fixture.extension.start();
      const entry = summaryOf(fixture, 'early');
      assert.equal(entry.next_fire, '2026-03-29T01:00:00.000Z');
      assert.deepEqual(entry.next_fire_shift, { written: '02:30:00', resolved: '03:00:00', zone: 'Europe/Berlin' });
      advance(fixture.clock, 4 * HOUR);
      fixture.extension.publishState();
      const after = summaryOf(fixture, 'early');
      assert.equal(after.next_fire, '2026-03-30T00:30:00.000Z', 'the next day is 02:30 CEST again');
      assert.equal(after.next_fire_shift, undefined, 'and says nothing about a shift');
    } finally {
      teardown(fixture);
    }
  });

  it('a time the clock does not skip is unaffected on the same day', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-03-29T00:10:00', automations: { late: { trigger: { time: '03:30:00' }, action: LAMP_ON } } });
    try {
      await fixture.extension.start();
      advance(fixture.clock, 4 * HOUR);
      assert.deepEqual(fixture.firedAt, [new fixture.clock.RealDate('2026-03-29T01:30:00Z').getTime()]);
      assert.equal(summaryOf(fixture, 'late').next_fire_shift, undefined);
    } finally {
      teardown(fixture);
    }
  });
});

describe('rule 2: a time the clock repeats fires once, on the first pass', () => {
  it('fires 02:30 once on the autumn day, at the first 02:30', async () => {
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-10-25T01:50:00',
      automations: { early: { trigger: { time: '02:30:00' }, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      advance(fixture.clock, 4 * HOUR);
      const at = (iso) => new fixture.clock.RealDate(iso).getTime();
      // 02:30 CEST is 00:30Z; the second 02:30, in CET, is 01:30Z and must not fire.
      assert.deepEqual(fixture.firedAt, [at('2026-10-25T00:30:00Z')], 'once, at the first 02:30');
      assert.equal(summaryOf(fixture, 'early') === undefined, false);
    } finally {
      teardown(fixture);
    }
  });

  it('still fires once when the process starts inside the repeated hour, after the first 02:30', async () => {
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-10-25T00:10:00Z',
      automations: { early: { trigger: { time: '02:30:00' }, action: LAMP_ON } },
    });
    try {
      fixture.clock.now = new fixture.clock.RealDate('2026-10-25T01:10:00Z').getTime(); // 02:10 CET, second pass
      await fixture.extension.start();
      advance(fixture.clock, 2 * HOUR);
      assert.deepEqual(fixture.firedAt, [], 'the first 02:30 is over; the second is not a new occurrence');
    } finally {
      teardown(fixture);
    }
  });
});

describe('rule 3: a span end is exclusive', () => {
  const DAY = '08:00:00-20:00:00';
  const NIGHT = '20:00:00-08:00:00';

  /**
   * @param {object} fixture fixture returned by setup
   * @param {string} localIso local instant
   * @param {string} between the span
   * @returns {boolean} the verdict
   */
  function holds(fixture, localIso, between) {
    fixture.clock.now = new fixture.clock.RealDate(localIso).getTime();
    return fixture.extension.evaluateTimeCondition({ between }).result;
  }

  it('puts the boundary second 20:00:00 in the night span and not in the day span', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00' });
    try {
      await fixture.extension.start();
      assert.equal(holds(fixture, '2026-06-15T20:00:00', DAY), false, '20:00:00 is not in 08:00:00-20:00:00');
      assert.equal(holds(fixture, '2026-06-15T20:00:00', NIGHT), true, '20:00:00 is in 20:00:00-08:00:00');
    } finally {
      teardown(fixture);
    }
  });

  it('puts the boundary second 08:00:00 in the day span and not in the night span', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00' });
    try {
      await fixture.extension.start();
      assert.equal(holds(fixture, '2026-06-15T08:00:00', DAY), true);
      assert.equal(holds(fixture, '2026-06-15T08:00:00', NIGHT), false);
    } finally {
      teardown(fixture);
    }
  });

  it('every second of the day is in exactly one of the two spans', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00' });
    try {
      await fixture.extension.start();
      for (const clock of ['00:00:00', '07:59:59', '08:00:00', '08:00:01', '19:59:59', '20:00:00', '20:00:01', '23:59:59']) {
        const inDay = holds(fixture, `2026-06-15T${clock}`, DAY);
        const inNight = holds(fixture, `2026-06-15T${clock}`, NIGHT);
        assert.equal(inDay !== inNight, true, `${clock}: day ${inDay}, night ${inNight}`);
      }
    } finally {
      teardown(fixture);
    }
  });
});

describe('rule 4: a sun event no day of the year has is refused at save', () => {
  const sunDefinition = (time, latitude, longitude = 0) => ({ trigger: { time, latitude, longitude }, action: LAMP_ON });
  const BERLIN = { latitude: 52.52, longitude: 13.405 };
  const TROMSO = { latitude: 69.65, longitude: 18.96 };

  it('refuses a sunrise at the North Pole, which has none on any day, with a plain sentence', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00' });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'save', { name: 'pole', definition: sunDefinition('sunrise', 90) });
      assert.equal(response.status, 'error');
      assert.equal(response.error.startsWith('validation failed'), true);
      const [issue] = response.data;
      assert.equal(issue.path, 'trigger[0]');
      assert.match(issue.message, /sun event sunrise never occurs at latitude 90, longitude 0 at any time of the year/);
      assert.equal(
        request(fixture.host, 'list').data.some((entry) => entry.name === 'pole'),
        false,
        'nothing was saved',
      );
      assert.equal(request(fixture.host, 'validate', { definition: sunDefinition('sunset', -90) }).data.valid, false, 'the South Pole has no sunset either');
    } finally {
      teardown(fixture);
    }
  });

  it('accepts a night in a Berlin June: the night that is missing now returns in the winter', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00' });
    try {
      await fixture.extension.start();
      for (const time of ['night', 'nightEnd']) {
        const response = request(fixture.host, 'save', { name: `berlin-${time}`, definition: sunDefinition(time, BERLIN.latitude, BERLIN.longitude) });
        assert.equal(response.status, 'ok', `${time} at Berlin: ${JSON.stringify(response)}`);
      }
    } finally {
      teardown(fixture);
    }
  });

  it('accepts a sunrise in the Tromso polar night: the sun comes back in January', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-12-15T12:00:00' });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'save', { name: 'tromso', definition: sunDefinition('sunrise', TROMSO.latitude, TROMSO.longitude) });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.equal(summaryOf(fixture, 'tromso').next_fire, undefined, 'it stays unarmed until the sun returns');
    } finally {
      teardown(fixture);
    }
  });

  it('keeps loading a definition that was on disk before the check, as it always did', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T12:00:00', automations: { pole: sunDefinition('sunrise', 90) } });
    try {
      await fixture.extension.start();
      assert.equal(summaryOf(fixture, 'pole').active, true, 'loading is lenient, only saving refuses');
    } finally {
      teardown(fixture);
    }
  });
});

describe('rule 5: an execute_once automation that ran stays spent across a restart', () => {
  const ONCE = { morning: { execute_once: true, trigger: { time: '08:00:00' }, action: LAMP_ON } };
  const at = (fixture, iso) => new fixture.clock.RealDate(iso).getTime();

  /**
   * Stop the running extension and bring a new one up on the same data directory and clock.
   *
   * @param {object} fixture fixture returned by setup
   * @returns {Promise<object>} the new host, extension and send log
   */
  async function restart(fixture) {
    await fixture.extension.stop();
    const next = startHost(fixture.clock);
    await next.extension.start();
    return next;
  }

  it('does not run the one-shot again after a restart, and says where it remembered', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T07:59:00', automations: ONCE });
    try {
      await fixture.extension.start();
      advance(fixture.clock, 2 * MINUTE);
      assert.equal(fixture.firedAt.length, 1, 'ran once at 08:00');
      const stored = readConfig('automations-once.yaml');
      assert.deepEqual(stored.morning.triggers, [0]);
      assert.equal(stored.morning.ran_at, new fixture.clock.RealDate(at(fixture, '2026-06-15T08:00:00')).toISOString());

      const next = await restart(fixture);
      fixture.clock.now = at(fixture, '2026-06-16T07:59:00');
      advance(fixture.clock, 2 * MINUTE);
      assert.equal(next.firedAt.length, 0, 'the restarted engine does not run a spent one-shot');
      assert.equal(summaryOf({ host: next.host }, 'morning').spent_at, stored.morning.ran_at, 'and publishes that it is spent');
      assert.equal(summaryOf({ host: next.host }, 'morning').next_fire, undefined);
    } finally {
      teardown(fixture);
    }
  });

  it('survives a reload, which re-reads the files', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T07:59:00', automations: ONCE });
    try {
      await fixture.extension.start();
      advance(fixture.clock, 2 * MINUTE);
      assert.equal(request(fixture.host, 'reload').status, 'ok');
      fixture.clock.now = at(fixture, '2026-06-16T07:59:00');
      advance(fixture.clock, 2 * MINUTE);
      assert.equal(fixture.firedAt.length, 1, 'still the one run of the day before');
    } finally {
      teardown(fixture);
    }
  });

  it('saving the automation arms it again, and so does editing its definition', async () => {
    const fixture = setup({ zone: 'Europe/Berlin', start: '2026-06-15T07:59:00', automations: ONCE });
    try {
      await fixture.extension.start();
      advance(fixture.clock, 2 * MINUTE);
      assert.equal(fixture.firedAt.length, 1);
      const saved = request(fixture.host, 'save', { name: 'morning', definition: ONCE.morning });
      assert.equal(saved.status, 'ok');
      fixture.clock.now = at(fixture, '2026-06-16T07:59:00');
      advance(fixture.clock, 2 * MINUTE);
      assert.equal(fixture.firedAt.length, 2, 'a save is the owner saying it may run again');

      // A hand edit of automations.yaml has another hash, so the old run no longer applies.
      writeConfig('automations.yaml', { morning: { ...ONCE.morning, trigger: { time: '09:00:00' } } });
      const next = await restart(fixture);
      fixture.clock.now = at(fixture, '2026-06-17T08:59:00');
      advance(fixture.clock, 2 * MINUTE);
      assert.equal(next.firedAt.length, 1, 'the edited one-shot is a new one-shot');
    } finally {
      teardown(fixture);
    }
  });

  it('an automation that is not execute_once leaves no memory and runs every day', async () => {
    const fixture = setup({
      zone: 'Europe/Berlin',
      start: '2026-06-15T07:59:00',
      automations: { daily: { trigger: { time: '08:00:00' }, action: LAMP_ON }, event: { trigger: EVENT_TRIGGER, action: LAMP_ON } },
    });
    try {
      await fixture.extension.start();
      advance(fixture.clock, 2 * MINUTE);
      const next = await restart(fixture);
      fixture.clock.now = at(fixture, '2026-06-16T07:59:00');
      advance(fixture.clock, 2 * MINUTE);
      assert.equal(next.firedAt.length, 1);
      assert.throws(() => readConfig('automations-once.yaml'), /ENOENT/);
    } finally {
      teardown(fixture);
    }
  });
});
