import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computed, reactive } from 'vue';
import {
  automationsUsing,
  memberCount,
  namedScenes,
  optimisticPermit,
  permitStatus,
  reconcilePermit,
  PERMIT_REQUEST_GRACE_MS,
  rejectionSubject,
} from '../src/discoveryView.js';

// What the pairing panel may claim, kept out of the component so it can be checked directly.

const NOW = 1_800_000_000_000;

describe('permitStatus', () => {
  it('counts down from z2m\'s absolute end time', () => {
    const status = permitStatus({ permit_join: { active: true, end: NOW + 65_000, stale: false } }, NOW);
    assert.deepEqual(status, {
      known: true,
      active: true,
      end: NOW + 65_000,
      label: '1:05 left',
      state: 'Pairing window open.',
    });
  });

  // W2-08: the pill's label advances every second, so a live region built on it would speak the
  // countdown on every tick. `state` is the same fact without the seconds: it holds still while the
  // label counts down, and changes exactly when the window opens or closes.
  it('keeps the spoken state still while the label counts down', () => {
    const permit = { permit_join: { active: true, end: NOW + 240_000, stale: false } };
    const first = permitStatus(permit, NOW);
    const later = permitStatus(permit, NOW + 1000);
    assert.notEqual(first.label, later.label);
    assert.equal(first.state, later.state);
    assert.doesNotMatch(first.state, /\d/);
    const closed = permitStatus({ permit_join: { active: false, end: null, stale: false } }, NOW);
    assert.notEqual(first.state, closed.state);
  });

  it('says closed when z2m holds no window', () => {
    const status = permitStatus({ permit_join: { active: false, end: null, stale: false } }, NOW);
    assert.equal(status.active, false);
    assert.equal(status.label, 'closed');
  });

  // FIX-05: an unknown window is not "open". It is unknown, and the pill says so.
  it('says the window is unknown when the model is stale', () => {
    const status = permitStatus({ permit_join: { active: false, end: null, stale: true } }, NOW);
    assert.deepEqual(status, {
      known: false,
      active: false,
      end: null,
      label: 'unknown',
      state: 'Pairing window state unknown.',
    });
  });

  it('says the window is unknown when there is no model at all', () => {
    assert.equal(permitStatus(undefined, NOW).known, false);
  });

  // W10b: z2m does not always republish `permit_join:false` when the window ends — a restart
  // replaying stale retained info, a dropped `bridge/info`, or a z2m that stops republishing while
  // `bridge/state` still reads online. The countdown clamped at zero and kept claiming the window
  // was open, which also kept Close enabled and Open disabled.
  it('stops saying open once the end has passed, even without a republish (W10b)', () => {
    const status = permitStatus({ permit_join: { active: true, end: NOW - 5_000, stale: false } }, NOW);
    assert.equal(status.known, true);
    assert.equal(status.active, false, 'the ticker and the Close button must stop');
    assert.equal(status.label, 'expired');
    assert.doesNotMatch(status.label, /left/);
    assert.doesNotMatch(status.state, /Pairing window open/);
    assert.match(status.state, /end has passed/);
  });

  it('treats the exact end instant as passed (W10b)', () => {
    const status = permitStatus({ permit_join: { active: true, end: NOW, stale: false } }, NOW);
    assert.equal(status.active, false);
    assert.equal(status.label, 'expired');
  });

  it('still counts down and offers Close on a window whose end is ahead (positive control)', () => {
    const status = permitStatus({ permit_join: { active: true, end: NOW + 5_000, stale: false } }, NOW);
    assert.equal(status.active, true);
    assert.equal(status.label, '0:05 left');
    assert.equal(status.state, 'Pairing window open.');
  });

  // FIX-28: the ticker runs while `active` is true and stops when it is not.
  it('reports active only when there is something to count down', () => {
    assert.equal(permitStatus({ permit_join: { active: true, end: NOW + 1000, stale: false } }, NOW).active, true);
    assert.equal(permitStatus({ permit_join: { active: true, end: null, stale: false } }, NOW).active, true);
    assert.equal(permitStatus({ permit_join: { active: false, end: null, stale: false } }, NOW).active, false);
    assert.equal(permitStatus({ permit_join: { active: false, end: null, stale: true } }, NOW).active, false);
  });
});

describe('optimisticPermit', () => {
  // FIX-25: the 200 and z2m's `bridge/info` republish are separate messages.
  it('assumes the window the request asked for', () => {
    assert.deepEqual(optimisticPermit(240, NOW), { active: true, end: NOW + 240_000, requestedAt: NOW });
    assert.deepEqual(optimisticPermit(0, NOW), { active: false, end: null, requestedAt: NOW });
  });

  it('is shown immediately as an active countdown', () => {
    const assumed = optimisticPermit(240, NOW);
    const status = permitStatus({ permit_join: { ...assumed, stale: false } }, NOW);
    assert.equal(status.active, true);
    assert.equal(status.label, '4:00 left');
  });
});

describe('reconcilePermit', () => {
  it('keeps the assumed window while the model still disagrees', () => {
    const assumed = { active: true, end: NOW + 240_000 };
    assert.equal(reconcilePermit(assumed, { active: false, end: null, stale: false }), assumed);
  });

  it('drops the assumed window once the model agrees', () => {
    const assumed = { active: true, end: NOW + 240_000 };
    assert.equal(reconcilePermit(assumed, { active: true, end: NOW + 239_000, stale: false }), undefined);
  });

  it('drops the assumed window when the model stops being trustworthy', () => {
    const assumed = { active: true, end: NOW + 240_000 };
    assert.equal(reconcilePermit(assumed, { active: false, end: null, stale: true }), undefined);
    assert.equal(reconcilePermit(assumed, undefined), undefined);
  });
});

describe('a forged pairing success clears on its own (F-3)', () => {
  const CLOSED = { active: false, end: null, stale: false };

  it('shows the pill as requested, not as a countdown, until z2m confirms', () => {
    const assumed = optimisticPermit(240, NOW);
    const status = permitStatus({ permit_join: { ...assumed, stale: false, requested: true } }, NOW + 1000);
    assert.equal(status.label, 'requested');
    assert.equal(status.active, true, 'the Close button must stay available');
    assert.match(status.state, /requested/);
  });

  it('keeps the request while the grace runs and the model disagrees', () => {
    const assumed = optimisticPermit(240, NOW);
    assert.equal(reconcilePermit(assumed, CLOSED, NOW + PERMIT_REQUEST_GRACE_MS - 1), assumed);
  });

  it('drops the request once the grace passed and the retained info still says closed', () => {
    const assumed = optimisticPermit(240, NOW);
    assert.equal(reconcilePermit(assumed, CLOSED, NOW + PERMIT_REQUEST_GRACE_MS), undefined);
    assert.equal(reconcilePermit(assumed, CLOSED, NOW + 65 * 60_000), undefined);
  });
});

describe('automationsUsing', () => {
  // The device list now says what depends on each device, so the mapping is exact: the published
  // `entities` of an automation are what count, and nothing else.
  it('names every automation whose entities include the device', () => {
    const automations = [
      { name: 'Hall light on motion', entities: ['motion_hall', 'lamp_hall'] },
      { name: 'Evening scene', entities: ['lamp_hall'] },
      { name: 'Porch at dusk', entities: ['porch_lamp'] },
    ];
    assert.deepEqual(automationsUsing(automations, 'lamp_hall'), ['Hall light on motion', 'Evening scene']);
  });

  it('says none when no automation references the device', () => {
    const automations = [{ name: 'Evening scene', entities: ['lamp_hall'] }];
    assert.deepEqual(automationsUsing(automations, 'spare_sensor'), []);
  });

  // W5 F6: a rule the extension refused at load never ran, so it reached no device. Listing it as
  // "used by" would tell a person it switches a bulb it never touched.
  it('leaves out an automation the extension refused at load', () => {
    const automations = [
      { name: 'Hall light on motion', entities: ['lamp_hall'] },
      {
        name: 'Duplicated name',
        entities: ['lamp_hall'],
        load_error: { path: 'trigger[0]', message: 'entity #lamp_hall# is ambiguous' },
      },
    ];
    assert.deepEqual(automationsUsing(automations, 'lamp_hall'), ['Hall light on motion']);
  });

  // A device whose name is a prefix of another's must not be matched by the shorter one: `Hall`
  // is not `Hall motion`, and an automation reading the latter does not depend on the former.
  it('matches exactly, never by prefix or substring', () => {
    const automations = [{ name: 'Motion', entities: ['Hall motion'] }];
    assert.deepEqual(automationsUsing(automations, 'Hall'), []);
    assert.deepEqual(automationsUsing(automations, 'Hall motion'), ['Motion']);
    const shorter = [{ name: 'Short', entities: ['Hall'] }];
    assert.deepEqual(automationsUsing(shorter, 'Hall motion'), []);
  });

  // The mapping is derived from the summaries on every read, so a save, a removal or an enable that
  // changes `entities` moves it with no reload. A reactive source proves the derivation re-runs.
  it('follows a changed entities list without a reload', () => {
    const automations = reactive([
      { name: 'Hall light', entities: ['lamp_hall'] },
      { name: 'Night watch', entities: [] },
    ]);
    const users = computed(() => automationsUsing(automations, 'lamp_hall'));
    assert.deepEqual(users.value, ['Hall light']);
    automations[0].entities = ['motion_hall'];
    assert.deepEqual(users.value, []);
    automations[1].entities = ['lamp_hall'];
    assert.deepEqual(users.value, ['Night watch']);
  });

  it('tolerates summaries with no name and no entities', () => {
    assert.deepEqual(automationsUsing([{ entities: ['lamp_hall'] }, { name: 'Bare' }, null], 'lamp_hall'), []);
    assert.deepEqual(automationsUsing(undefined, 'lamp_hall'), []);
    assert.deepEqual(automationsUsing([], ''), []);
  });
});

describe('namedScenes', () => {
  // FIX-27: the panel counted scenes it could not render a row for.
  it('drops scenes without a name and keeps the rest', () => {
    const scenes = namedScenes({
      scenes: [
        { id: 1, name: 'Reading', source: 'device', owner: 'Lamp' },
        { id: 2, name: '', source: 'group', owner: 'Downstairs' },
        { id: 3, name: '   ', source: 'group', owner: 'Downstairs' },
        { id: 4, name: 'Evening', source: 'group', owner: 'Downstairs' },
      ],
    });
    assert.deepEqual(
      scenes.map((scene) => scene.name),
      ['Reading', 'Evening'],
    );
  });

  it('returns an empty list without a model', () => {
    assert.deepEqual(namedScenes(undefined), []);
  });
});

describe('memberCount', () => {
  // WP-11: a template writes `1 members`; a person reads `1 member`.
  it('agrees in number at 0, 1 and 2', () => {
    assert.equal(memberCount(0), '0 members');
    assert.equal(memberCount(1), '1 member');
    assert.equal(memberCount(2), '2 members');
  });

  it('falls back to a count of none when the number is missing', () => {
    assert.equal(memberCount(undefined), '0 members');
  });
});

describe('rejectionSubject', () => {
  // WP-11: the banner names what could not be read, never the raw topic.
  it('names the payload a rejected topic carried', () => {
    assert.equal(rejectionSubject('bridge/devices'), 'devices');
    assert.equal(rejectionSubject('zigbee2mqtt/bridge/groups'), 'groups');
  });

  it('says data when the topic names nothing', () => {
    assert.equal(rejectionSubject(undefined), 'data');
    assert.equal(rejectionSubject(''), 'data');
  });
});
