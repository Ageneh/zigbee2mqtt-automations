// Turn the discovery model into the grouped options a picker renders. Grouped by origin so a
// config-file name is never mistaken for a live device.

/**
 * @param {any} discovery discovery model from the backend
 * @returns {Array<{label: string, items: Array<{value: string, label: string}>}>} option groups
 */
export function entityGroups(discovery) {
  if (!discovery) return [];
  const groups = [];
  const seen = new Set();

  const live = (discovery.devices ?? []).filter((device) => device.friendly_name);
  if (live.length > 0) {
    groups.push({
      label: 'Devices',
      items: live.map((device) => {
        seen.add(device.friendly_name);
        const model = device.model ? ` — ${device.model}` : '';
        return { value: device.friendly_name, label: `${device.friendly_name}${model}` };
      }),
    });
  }

  const groupList = (discovery.groups ?? []).filter((group) => group.friendly_name);
  if (groupList.length > 0) {
    groups.push({
      label: 'Groups',
      items: groupList.map((group) => {
        seen.add(group.friendly_name);
        return { value: group.friendly_name, label: `${group.friendly_name} (group)` };
      }),
    });
  }

  // The config fallback: names the extension knows from automations.yaml that z2m did not report
  // live, either because the bridge is stale or because the entity no longer exists.
  const fallback = (discovery.config_entities ?? []).filter((name) => !seen.has(name));
  if (fallback.length > 0) {
    groups.push({
      label: discovery.reachable ? 'From config file (not in live state)' : 'From config file (z2m not reachable)',
      items: fallback.map((name) => ({ value: name, label: name })),
    });
  }

  return groups;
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
