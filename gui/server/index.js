import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { AutomationsBridge } from './bridge.js';
import { loadConfig } from './config.js';
import { describeMqttError, describeMqttUrl } from './mqttLog.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const distDir = path.resolve(here, '..', 'dist');

const config = loadConfig();
const bridge = new AutomationsBridge(config).start();
bridge.on('error', (error) => console.error(`[gui] mqtt: ${describeMqttError(error)}`));
// One line when the broker becomes unreachable, one when it comes back, instead of one per retry.
bridge.on('connection-error', (error) => console.error(`[gui] mqtt: ${describeMqttError(error)}`));
bridge.on('recovered', () => console.log('[gui] mqtt: reconnected'));

const server = createApp({ config, bridge, distDir });

server.listen(config.port, config.bind, () => {
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : config.port;
  console.log(`[gui] listening on http://${config.bind}:${port}${config.basePath}/`);
  console.log(`[gui] mqtt ${describeMqttUrl(config.mqtt.url)}, base topic ${config.mqtt.baseTopic}`);
});

// How long a shutdown waits for the requests already on the wire.
const DRAIN_TIMEOUT_MS = 5000;

/**
 * Stop accepting connections, let the in-flight requests finish, close the MQTT client, then exit.
 *
 * @param {string} signal the signal that asked for the stop
 */
async function shutdown(signal) {
  console.log(`[gui] ${signal}: stopping`);
  const drained = new Promise((resolve) => server.close(resolve));
  const capped = new Promise((resolve) => {
    const timer = setTimeout(resolve, DRAIN_TIMEOUT_MS);
    timer.unref?.();
  });
  await Promise.race([drained, capped]);
  await bridge.stop();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
