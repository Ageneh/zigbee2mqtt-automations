// Turn the discovery model into the grouped options a picker renders. Grouped by origin so a
// config-file name is never mistaken for a live device.
//
// An option carries `disabled` and `hint` so the picker can say why an entry cannot be chosen. The
// rules come from the captain's answered requirement: a device that z2m cannot drive, a device the
// user switched off, and the whole live list during an outage all stay visible but unselectable.

/**
 * The marker an option's label carries, if any.
 *
 * @param {string|undefined} hint why the option cannot be chosen
 * @returns {string} label suffix
 */
function marker(hint) {
  return hint ? ` (${hint})` : '';
}

/**
 * Why a picker has nothing to offer, in words a person reads. An empty list looks like the console
 * is broken or like the house has no devices; it is neither, so it says which state it is in.
 *
 * @param {any} discovery discovery model from the backend
 * @returns {string} one sentence naming the reason and the escape hatch
 */
export function entityGroupsNotice(discovery) {
  if (!discovery) return 'Zigbee2MQTT has not reported anything yet. You can type a name.';
  if (discovery.reachable !== true) {
    return "Zigbee2MQTT isn't answering, so there is no live list. You can type a name, or pair the device on the Discovery page.";
  }
  const unnamed = (discovery.devices ?? []).filter((device) => !device?.friendly_name).length;
  if (unnamed > 0) {
    return `Zigbee2MQTT reports ${unnamed} device${unnamed === 1 ? '' : 's'} without a name yet, so nothing can be picked. You can type a name.`;
  }
  return 'Zigbee2MQTT is not reporting devices yet. You can type a name, or pair the device on the Discovery page.';
}

/**
 * @param {any} discovery discovery model from the backend
 * @returns {Array<{label: string, items: Array<{value: string, label: string, disabled: boolean, hint?: string}>, notice?: boolean}>} option groups
 */
export function entityGroups(discovery) {
  const groups = [];
  if (!discovery) return [{ label: entityGroupsNotice(discovery), items: [], notice: true }];
  const seen = new Set();
  const stale = discovery.reachable !== true;

  const live = (discovery.devices ?? []).filter((device) => device.friendly_name);
  if (live.length > 0) {
    groups.push({
      label: stale ? 'Devices (last known, not current)' : 'Devices',
      items: live.map((device) => {
        seen.add(device.friendly_name);
        const model = device.model ? ` — ${device.model}` : '';
        // The picker's escape for a duplicated name is to type the IEEE address, so the option a
        // person is asked to copy must carry it: the model alone cannot be typed anywhere.
        const address = device.ieee_address ? ` — ${device.ieee_address}` : '';
        let hint;
        if (stale) hint = 'not current';
        else if (device.supported === false) hint = 'not supported by Zigbee2MQTT';
        else if (device.disabled === true) hint = 'disabled';
        return {
          value: device.friendly_name,
          label: `${device.friendly_name}${model}${address}${marker(hint)}`,
          disabled: hint !== undefined,
          ...(hint === undefined ? {} : { hint }),
        };
      }),
    });
  }

  const groupList = (discovery.groups ?? []).filter((group) => group.friendly_name);
  if (groupList.length > 0) {
    groups.push({
      label: stale ? 'Groups (last known, not current)' : 'Groups',
      items: groupList.map((group) => {
        seen.add(group.friendly_name);
        const hint = stale ? 'not current' : undefined;
        return {
          value: group.friendly_name,
          label: `${group.friendly_name} (group)${marker(hint)}`,
          disabled: hint !== undefined,
          ...(hint === undefined ? {} : { hint }),
        };
      }),
    });
  }

  // The config fallback: names the extension knows from automations.yaml that z2m did not report
  // live, either because the bridge is stale or because the entity no longer exists.
  const fallback = (discovery.config_entities ?? []).filter((name) => !seen.has(name));
  if (fallback.length > 0) {
    groups.push({
      label: discovery.reachable ? 'From config file (not in live state)' : 'From config file (Zigbee2MQTT not reachable)',
      items: fallback.map((name) => ({ value: name, label: name, disabled: false })),
    });
  }

  // M3: an empty picker is a dead end unless it says why. The notice group is not an optgroup; the
  // picker renders its label as a note above the select.
  if (groups.length === 0) groups.push({ label: entityGroupsNotice(discovery), items: [], notice: true });
  return groups;
}

// The expose properties whose value type the model can name, for the comparison labels. A property
// not listed here says nothing: the field keeps the words it has today.
const BOOLEAN_PROPERTIES = new Set(['contact', 'occupancy']);
const NUMBER_PROPERTIES = new Set([
  'battery',
  'brightness',
  'color_temp',
  'current',
  'energy',
  'humidity',
  'illuminance',
  'linkquality',
  'power',
  'pressure',
  'temperature',
  'voltage',
]);

/**
 * The properties the picked entities expose, for the datalist an Attribute field offers.
 *
 * The entity field holds one name or several comma-separated names. A device the model does not
 * know contributes nothing, so the field behaves exactly as it did before: this is help, never a
 * list the field is limited to.
 *
 * @param {any} discovery discovery model from the backend
 * @param {unknown} value the entity field's text
 * @returns {string[]} sorted, unique property names; empty when the model has none for these devices
 */
export function deviceProperties(discovery, value) {
  const names = String(value ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');
  if (names.length === 0) return [];
  const found = new Set();
  for (const device of discovery?.devices ?? []) {
    if (!names.includes(device?.friendly_name)) continue;
    for (const property of device?.properties ?? []) found.add(property);
  }
  return [...found].sort();
}

/**
 * The value type a comparison expects for a property, in words a person reads.
 *
 * @param {unknown} property an expose property name
 * @returns {string|undefined} the type, or undefined when the model does not say
 */
export function propertyValueType(property) {
  const name = String(property ?? '').trim();
  if (BOOLEAN_PROPERTIES.has(name)) return 'true or false';
  if (NUMBER_PROPERTIES.has(name)) return 'a number';
  return undefined;
}

/**
 * @param {any} discovery discovery model from the backend
 * @returns {Array<{label: string, items: Array<{value: string, label: string}>}>} scene option groups
 */
export function sceneGroups(discovery) {

  if (!discovery) return [];
  const seen = new Set();
  const items = [];
  for (const scene of discovery.scenes ?? []) {
    if (!scene.name || seen.has(scene.name)) continue;
    seen.add(scene.name);
    const owner = scene.owner ? ` — ${scene.owner}` : '';
    items.push({ value: scene.name, label: `${scene.name}${owner}` });
  }
  if (items.length === 0) return [];
  return [{ label: 'Scenes', items }];
}
