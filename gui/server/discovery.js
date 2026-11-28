// Discovery model: turn zigbee2mqtt's retained bridge payloads into the flat, automation-shaped
// lists the console offers in its pickers. Nothing here talks to the broker; it only normalises
// what the bridge already received, so it is pure and testable.

// The expose properties an automation can actually act on or trigger from. Everything else a
// device reports (linkquality, voltage, battery, update state) is noise in a picker.
const CAPABILITY_PROPERTIES = {
  state: ['state'],
  brightness: ['brightness'],
  color: ['color', 'color_hs', 'color_xy', 'color_hs_and_color_xy'],
  color_temp: ['color_temp'],
  contact: ['contact'],
  occupancy: ['occupancy'],
  temperature: ['temperature'],
  action: ['action'],
};

/**
 * Walk an expose tree and collect every `property` it exposes, including the features of a
 * composite, light, switch, cover or climate expose.
 *
 * @param {unknown} exposes one expose or an array of them
 * @param {Set<string>} found accumulator
 * @returns {Set<string>} every property name found
 */
function collectProperties(exposes, found = new Set()) {
  if (!Array.isArray(exposes)) return found;
  for (const expose of exposes) {
    if (!expose || typeof expose !== 'object') continue;
    if (typeof expose.property === 'string') found.add(expose.property);
    if (Array.isArray(expose.features)) collectProperties(expose.features, found);
  }
  return found;
}

/**
 * Reduce a device's exposes to the capabilities an automation cares about.
 *
 * @param {unknown} exposes the device definition's exposes
 * @returns {{capabilities: Record<string, boolean>, properties: string[]}} the derived model
 */
export function capabilitiesFromExposes(exposes) {
  const properties = [...collectProperties(exposes)].sort();
  const present = new Set(properties);
  const capabilities = {};
  for (const [name, aliases] of Object.entries(CAPABILITY_PROPERTIES)) {
    capabilities[name] = aliases.some((alias) => present.has(alias));
  }
  return { capabilities, properties };
}

/**
 * Normalise one `bridge/devices` entry.
 *
 * @param {any} raw one device from the retained payload
 * @returns {object} the device in the discovery shape
 */
export function normalizeDevice(raw) {
  const { capabilities, properties } = capabilitiesFromExposes(raw?.definition?.exposes);
  return {
    friendly_name: String(raw?.friendly_name ?? ''),
    ieee_address: String(raw?.ieee_address ?? ''),
    model: raw?.definition?.model ?? raw?.model_id ?? null,
    vendor: raw?.definition?.vendor ?? raw?.manufacturer ?? null,
    description: raw?.description ?? raw?.definition?.description ?? null,
    type: raw?.type ?? null,
    power_source: raw?.power_source ?? null,
    disabled: raw?.disabled === true,
    // z2m sets `supported: false` for a device it recognises but cannot drive. An automation saved
    // against one silently does nothing, so the picker must not offer it like a working device.
    supported: raw?.supported !== false,
    capabilities,
    properties,
  };
}

/**
 * Normalise one `bridge/groups` entry.
 *
 * @param {any} raw one group from the retained payload
 * @returns {object} the group in the discovery shape
 */
export function normalizeGroup(raw) {
  return {
    id: raw?.id ?? null,
    friendly_name: String(raw?.friendly_name ?? ''),
    description: raw?.description ?? null,
    members: Array.isArray(raw?.members) ? raw.members.map((member) => String(member?.ieee_address ?? '')) : [],
    scenes: normalizeScenes(raw?.scenes, { source: 'group', owner: raw?.friendly_name ?? null }),
  };
}

/**
 * Normalise a list of z2m scenes, which are `{id, name}` pairs owned by a device endpoint or a
 * group.
 *
 * @param {any} scenes raw scene list
 * @param {{source: string, owner: string|null}} owner who the scenes belong to
 * @returns {Array<{id: number|null, name: string, source: string, owner: string|null}>} scenes
 */
export function normalizeScenes(scenes, owner) {
  if (!Array.isArray(scenes)) return [];
  return scenes.map((scene) => ({
    id: scene?.id ?? null,
    name: String(scene?.name ?? ''),
    source: owner.source,
    owner: owner.owner,
  }));
}

/**
 * Every scene z2m knows about, from the device endpoints and the groups.
 *
 * @param {any[]} devicesRaw raw `bridge/devices`
 * @param {any[]} groupsRaw raw `bridge/groups`
 * @returns {Array<{id: number|null, name: string, source: string, owner: string|null}>} scenes
 */
export function collectScenes(devicesRaw, groupsRaw) {
  const scenes = [];
  for (const device of devicesRaw) {
    const endpoints = device?.endpoints ?? {};
    for (const endpoint of Object.values(endpoints)) {
      scenes.push(...normalizeScenes(endpoint?.scenes, { source: 'device', owner: device?.friendly_name ?? null }));
    }
  }
  for (const group of groupsRaw) {
    scenes.push(...normalizeScenes(group?.scenes, { source: 'group', owner: group?.friendly_name ?? null }));
  }
  return scenes;
}

/**
 * Collect every entity name referenced by the automations the extension has already published.
 * This is the config-file fallback: it is available from the retained state even when z2m and its
 * bridge topics are gone, so the picker is never silently empty.
 *
 * @param {any} state the extension's retained state
 * @returns {string[]} sorted, unique entity names
 */
export function configEntities(state) {
  const names = new Set();
  for (const automation of state?.automations ?? []) {
    for (const entity of automation?.entities ?? []) {
      if (entity !== undefined && entity !== null && String(entity).trim() !== '') names.add(String(entity));
    }
  }
  return [...names].sort();
}

// The three retained topics that together describe z2m. Reachability is only ever claimed when all
// three have been read on the current connection, so a cache from before an outage is never shown
// as live.
const BRIDGE_READS = ['devices', 'groups', 'info'];

// The topic root the extension publishes below, used when the caller does not say.
const DEFAULT_BASE_TOPIC = 'zigbee2mqtt';

/**
 * The oldest of the per-topic read timestamps, which is the honest answer to "when was this model
 * last actually refreshed by z2m".
 *
 * @param {Record<string, string|null|undefined>} reads per-topic ISO timestamps
 * @returns {string|null} the oldest timestamp, or null when any topic has not been read
 */
export function oldestRead(reads) {
  const times = BRIDGE_READS.map((name) => reads?.[name]);
  if (times.some((time) => typeof time !== 'string')) return null;
  return times.reduce((oldest, time) => (time < oldest ? time : oldest));
}

/**
 * Build the one discovery model the frontend reads.
 *
 * @param {object} input everything the bridge has collected
 * @param {any[]} [input.devices] raw `bridge/devices`
 * @param {any[]} [input.groups] raw `bridge/groups`
 * @param {any} [input.info] raw `bridge/info`
 * @param {string|null} [input.bridgeState] last `bridge/state` value
 * @param {boolean} [input.connected] whether the broker connection is up
 * @param {Record<string, string|null>} [input.reads] when each bridge topic was last read
 * @param {string|null} [input.connectedAt] when the current connection was established
 * @param {Record<string, {topic: string, at: string, message: string}>} [input.rejections] payloads refused per topic
 * @param {any} [input.state] the extension's retained state, for the config fallback
 * @param {boolean} [input.stateStale] whether that state predates the current connection
 * @param {string} [input.baseTopic] the configured MQTT base topic
 * @returns {object} the discovery model
 */
export function buildDiscovery(input = {}) {
  const devicesRaw = Array.isArray(input.devices) ? input.devices : [];
  const groupsRaw = Array.isArray(input.groups) ? input.groups : [];
  const state = input.state;
  const baseTopic = typeof input.baseTopic === 'string' && input.baseTopic.trim() !== '' ? input.baseTopic : DEFAULT_BASE_TOPIC;
  const reads = input.reads ?? {};
  const connectedAt = typeof input.connectedAt === 'string' ? input.connectedAt : null;
  const rejections = Object.values(input.rejections ?? {}).filter(Boolean);

  const readOnThisConnection = (name) => {
    const at = reads[name];
    if (typeof at !== 'string') return false;
    return connectedAt === null || at >= connectedAt;
  };
  const bridgeOnline = input.bridgeState === 'online';
  const allTopicsRead = BRIDGE_READS.every(readOnThisConnection);
  const reachable = Boolean(input.connected) && bridgeOnline && allTopicsRead;

  // Why the model cannot be trusted right now, so the console can say it rather than guess.
  let staleReason = null;
  if (!input.connected) staleReason = 'disconnected';
  else if (!bridgeOnline) staleReason = 'bridge-offline';
  else if (!allTopicsRead) staleReason = 'awaiting-bridge-data';
  else if (rejections.length > 0) staleReason = 'rejected-payload';

  const entities = configEntities(state);

  const devices = devicesRaw.map(normalizeDevice);
  const groups = groupsRaw.map(normalizeGroup);
  const scenes = collectScenes(devicesRaw, groupsRaw);

  // The fallback is deliberately a separate list, labelled by the frontend, rather than being
  // mixed into `devices`: a config name is not a live device and must not look like one.
  const configDevices = entities.map((name) => ({
    friendly_name: name,
    ieee_address: null,
    model: null,
    vendor: null,
    description: null,
    source: 'config',
  }));

  return {
    reachable,
    connected: Boolean(input.connected),
    bridge_state: input.bridgeState ?? null,
    last_read: oldestRead(reads),
    stale: staleReason !== null,
    stale_reason: staleReason,
    rejections,
    // The extension's own state, separate from z2m's bridge topics: whether anything was ever
    // published, whether what we hold is current, and the topic root the waiting copy names.
    state_loaded: state !== undefined,
    state_stale: input.stateStale === true,
    base_topic: baseTopic,
    // A window is only reported when z2m's own `bridge/info` was read on this connection. A stopped
    // z2m keeps its last retained `permit_join` value, which is nobody's window any more.
    permit_join: reachable
      ? {
          active: input.info?.permit_join === true,
          end: typeof input.info?.permit_join_end === 'number' ? input.info.permit_join_end : null,
          stale: false,
        }
      : { active: false, end: null, stale: true },
    devices,
    groups,
    scenes,
    config_devices: reachable ? [] : configDevices,
    config_entities: entities,
  };
}
