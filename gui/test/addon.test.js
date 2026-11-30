import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { createApp } from '../server/app.js';
import { BROKER_ERROR_FALLBACK, describeMqttError } from '../server/mqttLog.js';

// The add-on is the deployment an operator actually runs, and its failure modes are quiet ones: a
// health check that answers ok behind a dead broker, a bundle re-downloaded on every page load, a
// corrupt options file that turns into a boot loop. These are the contract checks for the image.

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..');

/**
 * A bridge stand-in: only the members the static surface and `/api/health` read.
 *
 * @param {boolean} connected whether the broker connection is up
 * @param {object} [state] the state the extension has published, or undefined before it has
 * @returns {object} bridge stub
 */
function stubBridge(connected, state) {
  return {
    connected,
    state,
    on() {},
    off() {},
    request() {
      throw new Error('the stub bridge answers no requests');
    },
  };
}

/**
 * Serve a built frontend from a temporary directory.
 *
 * @param {{index: string, assets: Record<string, string>}} files files to write under distDir
 * @returns {Promise<{origin: string, distDir: string, close: () => Promise<void>}>} harness
 */
async function serveDist(files) {
  const distDir = await fs.mkdtemp(path.join(os.tmpdir(), 'z2auto-dist-'));
  await fs.writeFile(path.join(distDir, 'index.html'), files.index);
  await fs.mkdir(path.join(distDir, 'assets'));
  for (const [name, body] of Object.entries(files.assets)) {
    await fs.writeFile(path.join(distDir, 'assets', name), body);
  }
  const server = createApp({ config: { basePath: '', requestTimeoutMs: 500 }, bridge: stubBridge(false), distDir });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    distDir,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      await fs.rm(distDir, { recursive: true, force: true });
    },
  };
}

/**
 * Run the add-on entrypoint against an options file.
 *
 * @param {string | null} optionsBody options.json content, or null for no file
 * @returns {Promise<{code: number, stdout: string, stderr: string}>} result
 */
async function runEntrypoint(optionsBody) {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'z2auto-run-'));
  const dataDir = path.join(work, 'data');
  await fs.mkdir(dataDir);
  if (optionsBody !== null) await fs.writeFile(path.join(dataDir, 'options.json'), optionsBody);

  // The entrypoint ends in `exec node /app/server/index.js`, which does not exist outside the
  // image. A `node` shim runs the real interpreter for the inline option script and answers the
  // final exec with success, so the test observes the script's own behaviour only.
  const shimDir = path.join(work, 'bin');
  await fs.mkdir(shimDir);
  const shim = path.join(shimDir, 'node');
  await fs.writeFile(shim, `#!/bin/sh\nif [ "$1" = "-e" ]; then exec "${process.execPath}" "$@"; fi\nexit 0\n`);
  await fs.chmod(shim, 0o755);

  const result = await new Promise((resolve) => {
    execFile(
      'sh',
      [path.join(repoRoot, 'run.sh')],
      {
        cwd: repoRoot,
        env: { ...process.env, PATH: `${shimDir}:${process.env.PATH}`, OPTIONS: path.join(dataDir, 'options.json') },
        timeout: 20000,
      },
      (error, stdout, stderr) => resolve({ code: error ? (error.code ?? 1) : 0, stdout, stderr }),
    );
  });
  await fs.rm(work, { recursive: true, force: true });
  return result;
}

describe('add-on health signal', () => {
  /**
   * Serve the API against a bridge in a fixed connection state.
   *
   * @param {boolean} connected whether the broker connection is up
   * @param {object} [state] the state the extension has published, or undefined before it has
   * @returns {Promise<{origin: string, close: () => Promise<void>}>} harness
   */
  async function serveApi(connected, state) {
    const distDir = await fs.mkdtemp(path.join(os.tmpdir(), 'z2auto-health-'));
    const server = createApp({ config: { basePath: '', requestTimeoutMs: 500 }, bridge: stubBridge(connected, state), distDir });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return {
      origin: `http://127.0.0.1:${server.address().port}`,
      close: async () => {
        await new Promise((resolve) => server.close(resolve));
        await fs.rm(distDir, { recursive: true, force: true });
      },
    };
  }

  it('keeps /api/health at 200 while the process serves, even with the broker down', async () => {
    // The Supervisor watchdog restarts the add-on when health stops answering 2xx. A dead broker is
    // not fixed by a restart, so health must not gate on the connection or it becomes a restart loop.
    const service = await serveApi(false);
    try {
      const response = await fetch(`${service.origin}/api/health`);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.ok, true);
      assert.equal(body.mqtt.connected, false);
    } finally {
      await service.close();
    }
  });

  it('reports the broker connection in the /api/health body', async () => {
    const service = await serveApi(true);
    try {
      const response = await fetch(`${service.origin}/api/health`);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.mqtt.connected, true);
    } finally {
      await service.close();
    }
  });

  it('answers 503 from /api/ready while the broker is unreachable', async () => {
    const service = await serveApi(false, { automations: [] });
    try {
      const response = await fetch(`${service.origin}/api/ready`);
      assert.equal(response.status, 503);
      const body = await response.json();
      assert.equal(body.ok, false);
      assert.equal(body.mqtt.connected, false);
    } finally {
      await service.close();
    }
  });

  it('answers 503 from /api/ready when the broker is up but the extension has not published state', async () => {
    // A broker connection alone is not a working console: with no extension on the other end there
    // are no automations to list, no scenes to run and nothing to save. Readiness means the console
    // can serve its job, so the missing extension has to show up as not ready.
    const service = await serveApi(true, undefined);
    try {
      const response = await fetch(`${service.origin}/api/ready`);
      assert.equal(response.status, 503);
      const body = await response.json();
      assert.equal(body.ok, false);
      assert.equal(body.mqtt.connected, true);
      assert.equal(body.state_loaded, false);
    } finally {
      await service.close();
    }
  });

  it('answers 200 from /api/ready only when the broker is up and the extension has published state', async () => {
    const service = await serveApi(true, { automations: [] });
    try {
      const response = await fetch(`${service.origin}/api/ready`);
      assert.equal(response.status, 200);
      const body = await response.json();
      assert.equal(body.ok, true);
      assert.equal(body.mqtt.connected, true);
      assert.equal(body.state_loaded, true);
    } finally {
      await service.close();
    }
  });

  it('points the Supervisor watchdog at an accepted URL for /api/health', async () => {
    // The Supervisor validates `watchdog` against this expression and skips an add-on whose config
    // does not match, so a mismatch removes the add-on from the store entirely.
    const supervisorWatchdog = /^(?:https?|\[PROTO:\w+\]|tcp):\/\/\[HOST\]:(\[PORT:\d+\]|\d+).*$/;
    const config = await fs.readFile(path.join(repoRoot, 'config.yaml'), 'utf8');
    const line = config.match(/^watchdog:\s*(.+)$/m);
    assert.ok(line, 'config.yaml has no watchdog line');
    const value = line[1].trim();
    assert.match(value, supervisorWatchdog);
    assert.match(value, /\/api\/health$/);
    assert.doesNotMatch(value, /^GET\s/);
  });
});

describe('add-on version', () => {
  it('follows the project version in package.json instead of carrying its own line', async () => {
    // The Supervisor shows the add-on version, and it must be the version the extension reports, so
    // a reader can tell which build the console is running. One project version, not two lines.
    const pkg = JSON.parse(await fs.readFile(path.join(repoRoot, 'package.json'), 'utf8'));
    const config = yaml.load(await fs.readFile(path.join(repoRoot, 'config.yaml'), 'utf8'));
    assert.equal(config.version, pkg.version, `config.yaml version must follow package.json (${pkg.version})`);
  });
});

describe('add-on caching', () => {
  it('caches content-hashed assets for a year and keeps the shell uncached', async () => {
    const service = await serveDist({
      index: '<!doctype html><title>z2auto</title>',
      assets: { 'index-abc123.js': 'export {};' },
    });
    try {
      const asset = await fetch(`${service.origin}/assets/index-abc123.js`);
      assert.equal(asset.status, 200);
      assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');

      const shell = await fetch(`${service.origin}/`);
      assert.equal(shell.status, 200);
      assert.equal(shell.headers.get('cache-control'), 'no-store');

      const api = await fetch(`${service.origin}/api/health`);
      assert.equal(api.headers.get('cache-control'), 'no-store');
    } finally {
      await service.close();
    }
  });
});

describe('add-on broker log line', () => {
  it('names a broker error that carries no message instead of logging a blank line', () => {
    assert.equal(describeMqttError(new Error('')), BROKER_ERROR_FALLBACK);
    assert.equal(describeMqttError(new Error('   ')), BROKER_ERROR_FALLBACK);
    assert.equal(describeMqttError(undefined), BROKER_ERROR_FALLBACK);
  });

  it('keeps the broker message when there is one', () => {
    assert.equal(describeMqttError(new Error('connect ECONNREFUSED 127.0.0.1:1883')), 'connect ECONNREFUSED 127.0.0.1:1883');
    assert.equal(describeMqttError('connection reset'), 'connection reset');
  });
});

describe('add-on options file', () => {
  it('reports a malformed options.json on stderr and starts on the service defaults', async () => {
    const result = await runEntrypoint('{ "mqtt_url": ');
    assert.equal(result.code, 0, `entrypoint exited ${result.code}: ${result.stderr}`);
    assert.match(result.stderr, /options\.json is unreadable or not a JSON object/);
    assert.doesNotMatch(result.stderr, /SyntaxError/);
  });

  it('starts without an options file at all', async () => {
    const result = await runEntrypoint(null);
    assert.equal(result.code, 0, `entrypoint exited ${result.code}: ${result.stderr}`);
    assert.equal(result.stderr.trim(), '');
  });
});

describe('add-on install claim is honest about reachability (F1)', () => {
  // The add-on's only address is a `.lan` name that resolves only on the author's home network, at
  // 192.168.178.20. Four docs and two configs used to call it public and installable by anyone,
  // which a person outside that network would follow and find broken. The record now says where it
  // is reachable and that installing from outside that network is not supported. The changelog names
  // the network but not the address, so the address assertions apply to the install docs only.
  const docs = ['ADDON.md', 'README.md', 'gui/README.md', 'CHANGELOG.md'];
  const installDocs = ['ADDON.md', 'README.md', 'gui/README.md'];

  it('never calls the add-on public or installable by anyone', async () => {
    for (const file of docs) {
      const text = await fs.readFile(path.join(repoRoot, file), 'utf8');
      assert.doesNotMatch(text, /is public, and anyone can install/i, `${file} still claims anyone can install`);
      assert.doesNotMatch(text, /add-on is public/i, `${file} still calls the add-on public`);
    }
  });

  it('says the address resolves only on the home network and outside install is unsupported', async () => {
    for (const file of installDocs) {
      const text = await fs.readFile(path.join(repoRoot, file), 'utf8');
      assert.match(text, /\.lan/, `${file} names the .lan address`);
      assert.match(text, /(only inside that network|only there|only on the author's home network|from anywhere else is not supported|outside that network is not supported)/i, `${file} states the reachability limit`);
    }
  });

  it('states the home network address 192.168.178.20 in every place that says where it comes from', async () => {
    for (const file of [...installDocs, 'config.yaml', 'repository.yaml']) {
      const text = await fs.readFile(path.join(repoRoot, file), 'utf8');
      assert.match(text, /192\.168\.178\.20/, `${file} names the home network address`);
    }
  });

  it('keeps the LAN install instructions rather than removing them', async () => {
    const text = await fs.readFile(path.join(repoRoot, 'ADDON.md'), 'utf8');
    assert.match(text, /forgejo\.bugglez\.lan\/Henock\/zigbee2mqtt-automations\.git/);
    assert.match(text, /Add-on store/);
  });

  it('marks the config URL fields as LAN-only in their own comments', async () => {
    for (const file of ['config.yaml', 'repository.yaml']) {
      const text = await fs.readFile(path.join(repoRoot, file), 'utf8');
      assert.match(text, /\.lan/i, `${file} names the .lan address`);
      assert.match(text, /resolves only/i, `${file} comment states where the name resolves`);
      assert.match(text, /not supported|no public installation path/i, `${file} comment states the limit`);
    }
  });
});
