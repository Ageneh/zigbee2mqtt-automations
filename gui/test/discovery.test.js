import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  buildDiscovery,
  capabilitiesFromExposes,
  collectScenes,
  configEntities,
  normalizeDevice,
  normalizeGroup,
  normalizeScenes,
} from '../server/discovery.js';

// The expose trees below mirror what zigbee2mqtt 2.6.1 publishes in `bridge/devices` for a
// dimmable colour bulb, a contact sensor, an occupancy sensor and a button. They are trimmed to
// the features that matter, but the nesting (light.features, composite.features) is the real one.
const LIGHT_EXPOSES = [
  {
    type: 'light',
    features: [
      { type: 'binary', property: 'state' },
      { type: 'numeric', property: 'brightness' },
      { type: 'numeric', property: 'color_temp' },
      { type: 'composite', property: 'color', features: [{ type: 'enum', property: 'color_mode' }] },
    ],
  },
  { type: 'numeric', property: 'linkquality' },
];

const CONTACT_EXPOSES = [
  { type: 'binary', property: 'contact' },
  { type: 'numeric', property: 'battery' },
  { type: 'numeric', property: 'temperature' },
];

const BUTTON_EXPOSES = [{ type: 'enum', property: 'action' }];

describe('capabilitiesFromExposes', () => {
  it('walks nested features and maps them to automation capabilities', () => {
    const { capabilities, properties } = capabilitiesFromExposes(LIGHT_EXPOSES);
    assert.equal(capabilities.state, true);
    assert.equal(capabilities.brightness, true);
    assert.equal(capabilities.color_temp, true);
    assert.equal(capabilities.color, true);
    assert.equal(capabilities.contact, false);
    assert.equal(capabilities.action, false);
    assert.deepEqual(properties, ['brightness', 'color', 'color_mode', 'color_temp', 'linkquality', 'state']);
  });

  it('detects a contact sensor and a button', () => {
    const contact = capabilitiesFromExposes(CONTACT_EXPOSES);
    assert.equal(contact.capabilities.contact, true);
    assert.equal(contact.capabilities.temperature, true);
    assert.equal(contact.capabilities.brightness, false);

    const button = capabilitiesFromExposes(BUTTON_EXPOSES);
    assert.equal(button.capabilities.action, true);
  });

  it('treats a missing or malformed exposes list as no capability', () => {
    assert.deepEqual(capabilitiesFromExposes(undefined), { capabilities: expectAllFalse(), properties: [] });
    assert.deepEqual(capabilitiesFromExposes('nope'), { capabilities: expectAllFalse(), properties: [] });
  });
});

/**
 * @returns {Record<string, boolean>} every capability false
 */
function expectAllFalse() {
  return {
    state: false,
    brightness: false,
    color: false,
    color_temp: false,
    contact: false,
    occupancy: false,
    temperature: false,
    action: false,
  };
}

describe('normalizeDevice', () => {
  it('keeps the identity fields and derives capabilities', () => {
    const device = normalizeDevice({
      friendly_name: 'Lamp',
      ieee_address: '0x00158d0001a2b3c4',
      type: 'Router',
      power_source: 'Mains',
      definition: { model: 'LED1545G12', vendor: 'IKEA', description: 'TRADFRI bulb', exposes: LIGHT_EXPOSES },
    });
    assert.equal(device.friendly_name, 'Lamp');
    assert.equal(device.ieee_address, '0x00158d0001a2b3c4');
    assert.equal(device.model, 'LED1545G12');
    assert.equal(device.vendor, 'IKEA');
    assert.equal(device.capabilities.brightness, true);
  });

  it('falls back to the top-level model when the definition is absent', () => {
    const device = normalizeDevice({ friendly_name: 'X', ieee_address: '0x1', model_id: 'MODEL' });
    assert.equal(device.model, 'MODEL');
    assert.equal(device.vendor, null);
  });

  // FIX-08: `supported` used to be dropped, so an undriveable device looked like a working one.
  it('keeps the supported flag and the disabled flag', () => {
    assert.equal(normalizeDevice({ friendly_name: 'X', supported: false }).supported, false);
    assert.equal(normalizeDevice({ friendly_name: 'X', supported: true }).supported, true);
    // A payload without the field is a device z2m drives.
    assert.equal(normalizeDevice({ friendly_name: 'X' }).supported, true);
    assert.equal(normalizeDevice({ friendly_name: 'X', disabled: true }).disabled, true);
  });
});

describe('groups and scenes', () => {
  it('normalises a group and its members', () => {
    const group = normalizeGroup({ id: 1, friendly_name: 'Downstairs', members: [{ ieee_address: '0x1', endpoint: 1 }], scenes: [{ id: 3, name: 'Evening' }] });
    assert.equal(group.id, 1);
    assert.equal(group.friendly_name, 'Downstairs');
    assert.deepEqual(group.members, ['0x1']);
    assert.deepEqual(group.scenes, [{ id: 3, name: 'Evening', source: 'group', owner: 'Downstairs' }]);
  });

  it('collects scenes from device endpoints and groups', () => {
    const devices = [{ friendly_name: 'Lamp', endpoints: { 1: { scenes: [{ id: 1, name: 'Reading' }] } } }];
    const groups = [{ friendly_name: 'Downstairs', scenes: [{ id: 3, name: 'Evening' }] }];
    const scenes = collectScenes(devices, groups);
    assert.deepEqual(scenes, [
      { id: 1, name: 'Reading', source: 'device', owner: 'Lamp' },
      { id: 3, name: 'Evening', source: 'group', owner: 'Downstairs' },
    ]);
  });

  it('returns no scenes for a payload without any', () => {
    assert.deepEqual(normalizeScenes(undefined, { source: 'group', owner: 'x' }), []);
  });
});

describe('configEntities', () => {
  it('unions the entity names the extension published, sorted and unique', () => {
    const state = { automations: [{ entities: ['Lamp', 'Motion'] }, { entities: ['Motion', 'Door'] }] };
    assert.deepEqual(configEntities(state), ['Door', 'Lamp', 'Motion']);
  });

  it('returns an empty list when there is no state', () => {
    assert.deepEqual(configEntities(undefined), []);
  });
});

describe('buildDiscovery', () => {
  const devices = [
    {
      friendly_name: 'Lamp',
      ieee_address: '0x1',
      definition: { model: 'M', vendor: 'V', exposes: LIGHT_EXPOSES },
      endpoints: { 1: { scenes: [{ id: 1, name: 'Reading' }] } },
    },
  ];
  const groups = [{ id: 1, friendly_name: 'Downstairs', members: [{ ieee_address: '0x1' }], scenes: [{ id: 3, name: 'Evening' }] }];

  const READS = {
    devices: '2026-11-15T14:00:00.000Z',
    groups: '2026-11-15T14:00:01.000Z',
    info: '2026-11-15T14:00:02.000Z',
  };
  const CONNECTED_AT = '2026-11-15T13:59:00.000Z';

  it('is reachable when all three bridge topics were read on this connection', () => {
    const model = buildDiscovery({
      devices,
      groups,
      info: { permit_join: true, permit_join_end: 1794755000000 },
      bridgeState: 'online',
      connected: true,
      reads: READS,
      connectedAt: CONNECTED_AT,
      state: { automations: [{ entities: ['Lamp'] }] },
    });
    assert.equal(model.reachable, true);
    assert.equal(model.stale, false);
    assert.equal(model.bridge_state, 'online');
    // The oldest of the three topics, not the last one to arrive.
    assert.equal(model.last_read, READS.devices);
    assert.equal(model.devices.length, 1);
    assert.equal(model.groups.length, 1);
    assert.equal(model.scenes.length, 2);
    assert.deepEqual(model.permit_join, { active: true, end: 1794755000000, stale: false });
    assert.deepEqual(model.config_devices, []);
  });

  it('degrades to the config-file entities when the bridge is unreachable', () => {
    const model = buildDiscovery({
      connected: true,
      state: { automations: [{ entities: ['Lamp', 'Motion'] }] },
    });
    assert.equal(model.reachable, false);
    assert.equal(model.devices.length, 0);
    assert.deepEqual(model.config_entities, ['Lamp', 'Motion']);
    assert.deepEqual(
      model.config_devices.map((entry) => entry.friendly_name),
      ['Lamp', 'Motion'],
    );
    assert.equal(model.config_devices[0].source, 'config');
  });

  it('is not reachable when the broker connection is down even if payloads are cached', () => {
    const model = buildDiscovery({ devices, connected: false, state: { automations: [] } });
    assert.equal(model.reachable, false);
    assert.equal(model.connected, false);
  });

  // FIX-05: a stopped z2m keeps its retained `bridge/info`, so a window it published before the
  // stop is still in the payload. The model must not present it as a live window.
  it('is not reachable and reports no pairing window when z2m says it is offline', () => {
    const model = buildDiscovery({
      devices,
      groups,
      info: { permit_join: true, permit_join_end: 1794755000000 },
      bridgeState: 'offline',
      connected: true,
      reads: READS,
      connectedAt: CONNECTED_AT,
      state: { automations: [] },
    });
    assert.equal(model.reachable, false);
    assert.equal(model.stale, true);
    assert.equal(model.stale_reason, 'bridge-offline');
    assert.deepEqual(model.permit_join, { active: false, end: null, stale: true });
    // The last-known devices stay: they are marked stale, not hidden.
    assert.equal(model.devices.length, 1);
    assert.equal(model.devices[0].friendly_name, 'Lamp');
  });

  // FIX-06: after a reconnect the cache predates the connection, so it is not evidence of anything.
  it('is not reachable while the only reads predate the current connection', () => {
    const model = buildDiscovery({
      devices,
      groups,
      info: { permit_join: false },
      bridgeState: 'online',
      connected: true,
      reads: READS,
      connectedAt: '2026-11-15T14:05:00.000Z',
      state: { automations: [] },
    });
    assert.equal(model.reachable, false);
    assert.equal(model.stale_reason, 'awaiting-bridge-data');
    assert.deepEqual(model.permit_join, { active: false, end: null, stale: true });
  });

  it('is not reachable until every one of the three topics has been read', () => {
    const model = buildDiscovery({
      devices,
      groups,
      info: { permit_join: false },
      bridgeState: 'online',
      connected: true,
      reads: { ...READS, groups: null },
      connectedAt: CONNECTED_AT,
      state: { automations: [] },
    });
    assert.equal(model.reachable, false);
    assert.equal(model.last_read, null);
  });
});
