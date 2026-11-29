import fs from 'node:fs';
import path from 'node:path';

/**
 * Normalise a path prefix to either an empty string or `/something` with no trailing slash.
 *
 * @param {unknown} value raw prefix
 * @returns {string} normalised prefix
 */
export function normalizeBasePath(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim().replace(/\/+$/, '');
  if (trimmed === '' || trimmed === '/') return '';
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

// The address Home Assistant's Supervisor forwards ingress requests from. Only a request that
// arrives from here may vouch for a Home Assistant user, because any other container on the add-on
// network can write the same headers itself.
export const DEFAULT_INGRESS_PEERS = ['172.30.32.2'];

// A bearer token shorter than this is a guess waiting to happen, so it is refused at start-up.
export const MIN_TOKEN_LENGTH = 16;

/**
 * The machine code a refusal carries when the console has no broker link. The console clears a
 * banner carrying it once the connection returns, and a banner for any other failure stays: an
 * English sentence is not a discriminator, and a reconnect cannot fix an unrelated failure. The
 * string is repeated in the browser bundle's `shellState.js`, which cannot import this module.
 */
export const NOT_CONNECTED_CODE = 'not_connected';

/**
 * Split a comma-separated peer list into trimmed, non-empty addresses.
 *
 * @param {unknown} value raw list: a string, an array, or nothing
 * @returns {string[]|undefined} the addresses, or `undefined` when nothing usable was given
 */
function parsePeers(value) {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  const peers = raw.map((peer) => String(peer).trim()).filter((peer) => peer !== '');
  return peers.length > 0 ? peers : undefined;
}

/**
 * Read the service configuration.
 *
 * Every value comes from an environment variable first and `<configDir>/gui.json` second, so a
 * Home Assistant add-on can mount the directory and set nothing else. No absolute host path is
 * baked in and nothing depends on the working directory beyond the documented default.
 *
 * @param {NodeJS.ProcessEnv} env process environment
 * @returns {{port: number, bind: string, basePath: string, configDir: string, requestTimeoutMs: number, token?: string, ingressPeers: string[], mqtt: {url: string, baseTopic: string, username?: string, password?: string}}}
 */
export function loadConfig(env = process.env) {
  const configDir = path.resolve(env.Z2M_GUI_CONFIG_DIR ?? './data');
  const file = path.join(configDir, 'gui.json');
  let fileConfig = {};
  if (fs.existsSync(file)) {
    try {
      fileConfig = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (error) {
      throw new Error(`could not read ${file}: ${error.message}`);
    }
  }
  const fileMqtt = fileConfig.mqtt ?? {};
  const token = env.Z2M_GUI_TOKEN ?? fileConfig.token;
  if (token !== undefined && token !== '' && (typeof token !== 'string' || token.length < MIN_TOKEN_LENGTH)) {
    throw new Error(`Z2M_GUI_TOKEN must be at least ${MIN_TOKEN_LENGTH} characters; generate one with: openssl rand -hex 24`);
  }
  return {
    port: Number(env.Z2M_GUI_PORT ?? fileConfig.port ?? 8099),
    bind: env.Z2M_GUI_BIND ?? fileConfig.bind ?? '127.0.0.1',
    basePath: normalizeBasePath(env.Z2M_GUI_BASE_PATH ?? fileConfig.basePath ?? ''),
    configDir,
    requestTimeoutMs: Number(env.Z2M_GUI_REQUEST_TIMEOUT_MS ?? fileConfig.requestTimeoutMs ?? 5000),
    token: token === '' ? undefined : token,
    ingressPeers: parsePeers(env.Z2M_GUI_INGRESS_PEERS ?? fileConfig.ingressPeers) ?? DEFAULT_INGRESS_PEERS,
    mqtt: {
      url: env.Z2M_GUI_MQTT_URL ?? fileMqtt.url ?? 'mqtt://127.0.0.1:1883',
      baseTopic: env.Z2M_GUI_MQTT_BASE_TOPIC ?? fileMqtt.baseTopic ?? 'zigbee2mqtt',
      username: env.Z2M_GUI_MQTT_USERNAME ?? fileMqtt.username,
      password: env.Z2M_GUI_MQTT_PASSWORD ?? fileMqtt.password,
    },
  };
}

/**
 * Strip the prefix a reverse proxy or Home Assistant ingress added to the request path.
 * A proxy that already removed it leaves the path alone, so both setups work.
 *
 * @param {string} pathname request path
 * @param {string} configBasePath prefix from configuration
 * @param {string|undefined} forwardedPrefix prefix announced by the proxy
 * @returns {{path: string, prefix: string}}
 */
export function stripPrefix(pathname, configBasePath, forwardedPrefix) {
  const announced = normalizeBasePath(forwardedPrefix);
  const prefix = announced || configBasePath;
  if (prefix && (pathname === prefix || pathname.startsWith(`${prefix}/`))) {
    return { path: pathname.slice(prefix.length) || '/', prefix };
  }
  return { path: pathname, prefix };
}
