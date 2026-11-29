import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { entityGroups, sceneGroups } from '../src/discoveryOptions.js';

// The pickers must never offer something as working when it is not. Each case here is a way the
// console could have looked confident and been wrong.

/**
 * @param {Array<{value: string}>} items option items
 * @returns {Array<{value: string, label: string, disabled: boolean, hint?: string}>} items by name
 */
function byValue(items) {
  return Object.fromEntries(items.map((item) => [item.value, item]));
}

/**
 * @param {string} value option value
 * @param {object} [overrides] device fields to override
 * @returns {object} a discovery model holding one device
 */
function withDevice(value, overrides = {}) {
  return {
    reachable: true,
    connected: true,
    devices: [{ friendly_name: value, model: 'M', supported: true, disabled: false, ...overrides }],
    groups: [],
    config_entities: [],
    scenes: [],
  };
}

describe('entityGroups', () => {
  it('offers a supported, enabled device as selectable', () => {
    const groups = entityGroups(withDevice('Lamp'));
    const option = byValue(groups[0].items).Lamp;
    assert.equal(groups[0].label, 'Devices');
    assert.equal(option.disabled, false);
    assert.equal(option.hint, undefined);
    assert.equal(option.label, 'Lamp — M');
  });

  // F9: the picker's escape for a duplicated name is to type the IEEE address, so the option a
  // person is asked to copy must carry that address next to the device it names.
  it('names the IEEE address beside the device, so the picker’s own escape can be copied', () => {
    const groups = entityGroups(withDevice('Lamp', { ieee_address: '0x00158d0000000003' }));
    const option = byValue(groups[0].items).Lamp;
    assert.equal(option.label, 'Lamp — M — 0x00158d0000000003');
  });

  // FIX-08: an unsupported device is offered with a marker and cannot be picked.
  it('marks an unsupported device and makes it unselectable', () => {
    const groups = entityGroups(withDevice('Mystery', { supported: false }));
    const option = byValue(groups[0].items).Mystery;
    assert.equal(option.disabled, true);
    assert.equal(option.hint, 'not supported by Zigbee2MQTT');
    assert.match(option.label, /\(not supported by Zigbee2MQTT\)$/);
  });

  it('marks a disabled device and makes it unselectable', () => {
    const groups = entityGroups(withDevice('Old lamp', { disabled: true }));
    const option = byValue(groups[0].items)['Old lamp'];
    assert.equal(option.disabled, true);
    assert.equal(option.hint, 'disabled');
    assert.match(option.label, /\(disabled\)$/);
  });

  // FIX-05/FIX-08: during an outage the last-known devices stay, but every one of them is stale.
  it('marks the whole live group stale and unselectable when the model is not reachable', () => {
    const model = withDevice('Lamp');
    model.reachable = false;
    const groups = entityGroups(model);
    assert.equal(groups[0].label, 'Devices (last known, not current)');
    const option = byValue(groups[0].items).Lamp;
    assert.equal(option.disabled, true);
    assert.equal(option.hint, 'not current');
    assert.match(option.label, /\(not current\)$/);
  });

  it('marks groups stale too, and leaves the config-file names selectable', () => {
    const model = withDevice('Lamp');
    model.reachable = false;
    model.groups = [{ friendly_name: 'Downstairs' }];
    model.config_entities = ['FromYaml'];
    const groups = entityGroups(model);
    const groupOptions = groups.find((group) => group.label.startsWith('Groups'));
    assert.equal(groupOptions.label, 'Groups (last known, not current)');
    assert.equal(byValue(groupOptions.items).Downstairs.disabled, true);

    const fallback = groups.find((group) => group.label.startsWith('From config file'));
    assert.equal(byValue(fallback.items).FromYaml.disabled, false);
  });
});

describe('entityGroups when the picker would be empty (M3)', () => {
  /**
   * @param {object} discovery discovery model
   * @returns {{label: string, items: Array<unknown>, notice: boolean}} the single notice group
   */
  function noticeGroup(discovery) {
    const groups = entityGroups(discovery);
    assert.equal(groups.length, 1, 'one group, so the picker is never blank');
    assert.equal(groups[0].notice, true);
    assert.deepEqual(groups[0].items, [], 'a notice is not an option');
    return groups[0];
  }

  it('says Zigbee2MQTT has not reported anything yet', () => {
    assert.match(noticeGroup(undefined).label, /^Zigbee2MQTT has not reported anything yet\./);
  });

  it('says the bridge is not answering when it is not reachable', () => {
    const label = noticeGroup({ reachable: false, devices: [], groups: [], config_entities: [] }).label;
    assert.match(label, /^Zigbee2MQTT isn't answering/);
    assert.match(label, /Discovery page/);
  });

  it('says a fresh Zigbee2MQTT is not reporting devices yet', () => {
    const label = noticeGroup({ reachable: true, devices: [], groups: [], config_entities: [] }).label;
    assert.match(label, /^Zigbee2MQTT is not reporting devices yet\./);
    assert.match(label, /pair the device on the Discovery page/);
  });

  it('counts the published devices that have no name yet', () => {
    const one = noticeGroup({ reachable: true, devices: [{ model: 'M' }], groups: [], config_entities: [] }).label;
    assert.match(one, /1 device without a name yet/);
    const two = noticeGroup({
      reachable: true,
      devices: [{ model: 'M' }, { model: 'M' }],
      groups: [],
      config_entities: [],
    }).label;
    assert.match(two, /2 devices without a name yet/);
  });

  it('keeps the vocabulary Zigbee2MQTT, never z2m', () => {
    for (const discovery of [undefined, { reachable: false }, { reachable: true, devices: [] }]) {
      assert.doesNotMatch(noticeGroup(discovery).label, /z2m/);
    }
  });

  it('adds no notice when there is something to pick', () => {
    const groups = entityGroups(withDevice('Lamp'));
    assert.equal(groups.some((group) => group.notice === true), false);
  });
});

describe('sceneGroups', () => {
  it('keeps one entry per scene name and labels its owner', () => {
    const groups = sceneGroups({
      scenes: [
        { id: 1, name: 'Reading', source: 'device', owner: 'Lamp' },
        { id: 2, name: 'Reading', source: 'device', owner: 'Other lamp' },
        { id: 3, name: 'Evening', source: 'group', owner: 'Downstairs' },
      ],
    });
    assert.equal(groups.length, 1);
    assert.deepEqual(
      groups[0].items.map((item) => item.value),
      ['Reading', 'Evening'],
    );
    assert.equal(groups[0].items[1].label, 'Evening — Downstairs');
  });

  it('returns no groups when there is nothing to offer', () => {
    assert.deepEqual(sceneGroups(undefined), []);
    assert.deepEqual(sceneGroups({ scenes: [] }), []);
  });
});
