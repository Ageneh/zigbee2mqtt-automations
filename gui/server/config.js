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

/**
 * Read the service configuration.
 *
 * Every value comes from an environment variable first and `<configDir>/gui.json` second, so a
 * Home Assistant add-on can mount the directory and set nothing else. No absolute host path is
 * baked in and nothing depends on the working directory beyond the documented default.
 *
 * @param {NodeJS.ProcessEnv} env process environment
 * @returns {{port: number, bind: string, basePath: string, configDir: string, requestTimeoutMs: number, mqtt: {url: string, baseTopic: string, username?: string, password?: string}}}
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
  return {
    port: Number(env.Z2M_GUI_PORT ?? fileConfig.port ?? 8099),
    bind: env.Z2M_GUI_BIND ?? fileConfig.bind ?? '127.0.0.1',
    basePath: normalizeBasePath(env.Z2M_GUI_BASE_PATH ?? fileConfig.basePath ?? ''),
    configDir,
    requestTimeoutMs: Number(env.Z2M_GUI_REQUEST_TIMEOUT_MS ?? fileConfig.requestTimeoutMs ?? 5000),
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
