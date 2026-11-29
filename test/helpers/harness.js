/**
 * @description Load the built extension with stubbed zigbee2mqtt internals, a fake clock and a
 * minimal fake z2m host, so every engine defect can be reproduced without a broker or a real
 * zigbee2mqtt. Nothing here talks to the network.
 * @file harness.js
 */

const fs = require('node:fs');
const Module = require('node:module');
const os = require('node:os');
const path = require('node:path');

const { parse } = require('yaml');

const stubState = require('../stubs/state');

// The extension resolves two of z2m's own util modules from `require.main.path` at load time.
// Redirect those two requests to local stubs; every other require is untouched.
const STUB_PATHS = {
  data: path.join(__dirname, '..', 'stubs', 'data.js'),
  yaml: path.join(__dirname, '..', 'stubs', 'yaml.js'),
};
const originalResolveFilename = Module._resolveFilename;
Module._resolveFilename = function resolveZ2mUtil(request, parent, isMain, options) {
  const match = /(?:^|[\\/])dist[\\/]util[\\/](data|yaml)$/.exec(request);
  if (match) return STUB_PATHS[match[1]];
  return originalResolveFilename.call(this, request, parent, isMain, options);
};

const distPath = path.resolve(__dirname, '..', '..', 'dist', 'automations.js');

/**
 * Build the Date replacement a FakeClock installs.
 *
 * @param {Function} RealDate the Date that was in place before the clock
 * @param {object} clock the fake clock
 * @returns {Function} the Date stand-in
 */
function createFakeDate(RealDate, clock) {
  return class FakeDate extends RealDate {
    /**
     * @param {...unknown} args same arguments as Date
     */
    constructor(...args) {
      if (args.length === 0) super(clock.now);
      else super(...args);
    }

    /** @returns {number} the fake current time */
    static now() {
      return clock.now;
    }
  };
}

/**
 * A clock the test drives. Replaces `Date` and the timer functions, and hands out timer handles
 * with the `unref()` the extension calls.
 */
class FakeClock {
  /**
   * @param {string} startIso local time the clock starts at
   */
  constructor(startIso) {
    this.now = new Date(startIso).getTime();
    this.timers = new Map();
    this.nextId = 1;
    this.installed = false;
  }

  /** Replace the globals. */
  install() {
    if (this.installed) return;
    this.RealDate = global.Date;
    this.realSetTimeout = global.setTimeout;
    this.realClearTimeout = global.clearTimeout;
    global.Date = createFakeDate(this.RealDate, this);
    global.setTimeout = (callback, delay, ...args) => this.schedule(callback, delay, args);
    global.clearTimeout = (handle) => this.cancel(handle);
    this.installed = true;
  }

  /**
   * @param {() => void} callback the timer body
   * @param {number} delay milliseconds
   * @param {unknown[]} args extra arguments for the callback
   * @returns {{id: number, unref: () => object, ref: () => object, hasRef: () => boolean}} handle
   */
  schedule(callback, delay, args) {
    const handle = {
      id: this.nextId++,
      unref() {
        return handle;
      },
      ref() {
        return handle;
      },
      hasRef() {
        return true;
      },
    };
    const millis = Number(delay);
    this.timers.set(handle.id, {
      at: this.now + (Number.isFinite(millis) ? Math.max(0, millis) : 0),
      callback,
      args,
      handle,
    });
    return handle;
  }

  /**
   * @param {object} handle timer handle returned by schedule
   */
  cancel(handle) {
    if (handle && handle.id !== undefined) this.timers.delete(handle.id);
  }

  /** @returns {number} how many timers are still armed */
  pending() {
    return this.timers.size;
  }

  /**
   * Advance the clock, running every timer that falls due, in time order.
   *
   * @param {number} millis how far to advance
   */
  tick(millis) {
    const target = this.now + millis;
    for (;;) {
      let next;
      for (const entry of this.timers.values()) {
        if (entry.at <= target && (next === undefined || entry.at < next.at)) next = entry;
      }
      if (next === undefined) break;
      this.timers.delete(next.handle.id);
      this.now = Math.max(this.now, next.at);
      next.callback(...next.args);
    }
    this.now = target;
  }

  /** Run every timer that is due right now. */
  flush() {
    this.tick(0);
  }

  /** Put the real globals back. */
  restore() {
    if (!this.installed) return;
    global.Date = this.RealDate;
    global.setTimeout = this.realSetTimeout;
    global.clearTimeout = this.realClearTimeout;
    this.timers.clear();
    this.installed = false;
  }
}

/**
 * Build a fake z2m host. Entities resolve by IEEE address or friendly name, exactly as z2m does,
 * and anything that is not a string resolves to nothing — which is how z2m answers an array.
 *
 * @param {object} [options] host options
 * @param {Array<object>} [options.entities] entity records with `ID` and `name`
 * @param {Record<string, object>} [options.states] per-entity state, keyed by `ID`
 * @param {boolean} [options.subscribeRejects] make `mqtt.subscribe` reject
 * @returns {object} the host plus its recorded calls
 */
function createHost({ entities = [], states = {}, subscribeRejects = false } = {}) {
  const host = {
    published: [],
    setMessages: [],
    mqttMessages: [],
    subscribed: [],
    logLines: [],
    stateChangeHandlers: [],
    mqttMessageHandlers: [],
    publishedHandlers: [],
    byId: new Map(),
    states: new Map(Object.entries(states)),
  };
  for (const entity of entities) host.byId.set(entity.ID, entity);

  host.zigbee = {
    /**
     * @param {unknown} key entity id or friendly name
     * @returns {object | undefined} the resolved entity
     */
    resolveEntity(key) {
      if (typeof key !== 'string') return undefined;
      if (host.byId.has(key)) return host.byId.get(key);
      for (const entity of host.byId.values()) if (entity.name === key) return entity;
      return undefined;
    },

    /**
     * Every device and group, as z2m's own iterator answers. Two entities may share a name here,
     * which is how the duplicate-name refusal is exercised.
     *
     * @yields {object} one device or group
     */
    *devicesAndGroupsIterator() {
      yield* host.byId.values();
    },
  };

  host.mqtt = {
    /**
     * @param {string} topic topic relative to base_topic
     * @param {string} payload serialised payload
     * @param {object} options publish options
     * @returns {Promise<void>} resolved publish
     */
    publish(topic, payload, options) {
      host.published.push({ topic, payload, options });
      return Promise.resolve();
    },

    /**
     * @param {string} topic topic to subscribe
     * @returns {Promise<void>} resolved when subscribed
     */
    subscribe(topic) {
      host.subscribed.push(topic);
      return subscribeRejects ? Promise.reject(new Error(`cannot subscribe to ${topic}`)) : Promise.resolve();
    },

    /**
     * @param {string} topic topic to publish to
     * @param {Buffer} message payload
     */
    onMessage(topic, message) {
      host.mqttMessages.push({ topic, message: message.toString() });
    },
  };

  host.state = {
    /**
     * @param {object} entity the resolved entity
     * @returns {object | undefined} its current state
     */
    get(entity) {
      return host.states.get(entity.ID);
    },
  };

  host.eventBus = {
    /**
     * @param {object} owner listener owner
     * @param {(data: object) => void} callback state change handler
     */
    onStateChange(owner, callback) {
      host.stateChangeHandlers.push(callback);
    },

    /**
     * @param {object} owner listener owner
     * @param {(data: object) => void} callback mqtt message handler
     */
    onMQTTMessage(owner, callback) {
      host.mqttMessageHandlers.push(callback);
    },

    /**
     * @param {object} owner listener owner
     * @param {(data: object) => void} callback published message handler
     */
    onMQTTMessagePublished(owner, callback) {
      host.publishedHandlers.push(callback);
    },

    /**
     * @param {object} message the message the extension wants sent
     */
    emitMQTTMessage(message) {
      host.setMessages.push(message);
    },

    /** Drop every listener, as z2m does when the extension unloads. */
    removeListeners() {
      host.stateChangeHandlers.length = 0;
      host.mqttMessageHandlers.length = 0;
      host.publishedHandlers.length = 0;
    },
  };

  const log = (level) => {
    return (message, ...args) => {
      host.logLines.push({ level, message: String(message), args });
    };
  };
  host.logger = {
    debug: log('debug'),
    info: log('info'),
    warning: log('warning'),
    error: log('error'),
  };

  host.settings = {
    get() {
      return { mqtt: { base_topic: 'zigbee2mqtt' } };
    },
  };

  /**
   * Deliver a state change to the extension's listener.
   *
   * @param {string} entityId the entity that changed
   * @param {object} update the changed attributes
   * @param {object} from previous values
   * @param {object} to new values
   */
  host.emitStateChange = (entityId, update, from, to) => {
    for (const handler of host.stateChangeHandlers) handler({ entity: { ID: entityId }, update, from, to });
  };

  /**
   * Deliver an MQTT message to the extension's listener.
   *
   * @param {string} topic full topic
   * @param {string} message raw message
   */
  host.emitMQTTMessage = (topic, message) => {
    for (const handler of host.mqttMessageHandlers) handler({ topic, message });
  };

  return host;
}

/**
 * Create a fresh config directory and point the stubs at it.
 *
 * @returns {string} the directory
 */
function createConfigDir() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'z2auto-test-'));
  stubState.configDir = dir;
  stubState.reads.length = 0;
  stubState.writes.length = 0;
  return dir;
}

/**
 * Write one config file the extension will read.
 *
 * @param {string} name file name, e.g. `automations.yaml`
 * @param {unknown} document the document to store
 */
function writeConfig(name, document) {
  fs.writeFileSync(path.join(stubState.configDir, name), `${JSON.stringify(document, null, 2)}\n`);
}

/**
 * Replace one config file with text that cannot be parsed, the way a half-written YAML file looks.
 *
 * @param {string} name file name
 */
function corruptConfig(name) {
  fs.writeFileSync(path.join(stubState.configDir, name), 'broken: [unclosed\n  - and: bad\n');
}

/**
 * Write one config file as raw text, the way a person's hand-edited YAML looks: comments, blank
 * lines and anchors survive the seed, so a test can assert on what a write leaves behind.
 *
 * @param {string} name file name, e.g. `automations.yaml`
 * @param {string} text the file's exact contents
 */
function writeRawConfig(name, text) {
  fs.writeFileSync(path.join(stubState.configDir, name), text);
}

/**
 * Read one config file back. The writer emits YAML, which is also what a hand edit looks like, so
 * the parse has to be YAML rather than JSON.
 *
 * @param {string} name file name
 * @returns {unknown} the parsed document
 */
function readConfig(name) {
  return parse(fs.readFileSync(path.join(stubState.configDir, name), 'utf8'));
}

/**
 * Remove the config directory of a test.
 *
 * @param {string} dir the directory
 */
function removeConfigDir(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * Load the extension class from the built output.
 *
 * @returns {typeof import('../../dist/automations.js')} the class
 */
function loadExtension() {
  return require(distPath);
}

/**
 * Construct an extension against a fake host.
 *
 * @param {object} host host built by createHost
 * @returns {object} the extension instance
 */
function createExtension(host) {
  const AutomationsExtension = loadExtension();
  return new AutomationsExtension(
    host.zigbee,
    host.mqtt,
    host.state,
    () => Promise.resolve(),
    host.eventBus,
    () => Promise.resolve(),
    () => Promise.resolve(),
    () => Promise.resolve(),
    host.settings,
    host.logger,
  );
}

/**
 * Send one request op through the extension's MQTT entry point and return the response.
 *
 * @param {object} host host built by createHost
 * @param {string} op operation name
 * @param {object} [payload] request payload
 * @returns {object} the parsed response
 */
function request(host, op, payload = {}) {
  const before = host.published.length;
  host.emitMQTTMessage(`zigbee2mqtt/automations/request/${op}`, JSON.stringify(payload));
  const response = host.published
    .slice(before)
    .filter((message) => message.topic === `automations/response/${op}`)
    .pop();
  if (!response) throw new Error(`no response published for ${op}`);
  return JSON.parse(response.payload);
}

/**
 * The most recent retained state payload the extension published.
 *
 * @param {object} host host built by createHost
 * @returns {object} the parsed state
 */
function latestState(host) {
  const message = host.published.filter((entry) => entry.topic === 'automations/state').pop();
  if (!message) throw new Error('no state published');
  return JSON.parse(message.payload);
}

module.exports = {
  FakeClock,
  createConfigDir,
  createExtension,
  createHost,
  corruptConfig,
  latestState,
  loadExtension,
  readConfig,
  removeConfigDir,
  request,
  writeConfig,
  writeRawConfig,
};
