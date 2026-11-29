import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import mqtt from 'mqtt';
import { NOT_CONNECTED_CODE } from './config.js';
import { buildDiscovery, configEntities } from './discovery.js';

/**
 * The only thing in the service that speaks MQTT.
 *
 * It holds the connection to the broker, mirrors the extension's retained state, reads z2m's own
 * retained bridge topics for discovery, forwards its event stream, and turns a request/response
 * topic pair into one promise.
 */
const NOT_CONNECTED_MESSAGE = "The console isn't connected to the broker, so nothing was sent. Check the connection indicator, then try again.";

/**
 * The refusal for a request made with no broker link, carrying the code the console recognises.
 *
 * @returns {Error} the refusal
 */
function notConnectedError() {
  const error = new Error(NOT_CONNECTED_MESSAGE);
  error.code = NOT_CONNECTED_CODE;
  return error;
}

/**
 * A timeout budget in seconds, for a sentence a person reads. Whole seconds stay whole; a fractional
 * budget keeps one decimal.
 *
 * @param {number} timeoutMs budget in milliseconds
 * @returns {string} seconds, e.g. `5` or `1.5`
 */
function secondsOf(timeoutMs) {
  const value = Math.round(timeoutMs / 100) / 10;
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

/**
 * Whether a message on a response topic is shaped like an answer at all.
 *
 * A request is settled only by a reply that says what happened: a known status, and for a success
 * the data every operation returns. Anything else leaves the request pending, so a stray or
 * half-formed message cannot consume the pending entry and stop the real answer from arriving.
 *
 * This is a shape check, not authentication. Nothing on the wire proves the sender is the
 * extension: the transaction is published in the request, so a peer with publish access to the
 * response topic can read it and answer first. That cannot be told apart from the extension's own
 * reply, and the console does not claim otherwise — see `request()`.
 *
 * @param {unknown} body parsed reply body
 * @returns {boolean} true when the body is a usable reply
 */
function isReply(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return false;
  if (body.status === 'error') return typeof body.error === 'string';
  if (body.status === 'ok') return body.data !== undefined;
  return false;
}

export class AutomationsBridge extends EventEmitter {
  /**
   * @param {{mqtt: {url: string, baseTopic: string, username?: string, password?: string}, requestTimeoutMs: number}} config service configuration
   */
  constructor(config) {
    super();
    this.config = config;
    this.baseTopic = config.mqtt.baseTopic;
    this.prefix = `${this.baseTopic}/automations`;
    this.state = undefined;
    // A cached state outlives the connection that delivered it. Until the current connection has
    // re-read the state topic, what we hold is the last known picture, not the current one.
    this.stateStale = false;
    this.connected = false;
    this.connectedAt = null;
    this.connectionFailure = undefined;
    this.pending = new Map();
    this.permitPending = new Map();
    this.permitInFlight = undefined;
    this.permitTarget = undefined;
    this.client = undefined;
    this.discoveryCache = undefined;

    // Raw z2m bridge payloads, kept exactly as received so the discovery model is rebuilt from
    // source every time one of them changes. `reads` records when each topic last arrived on the
    // current connection; `rejections` records the payloads that were refused.
    this.bridge = {
      devices: undefined,
      groups: undefined,
      info: undefined,
      state: undefined,
      reads: { devices: null, groups: null, info: null },
      rejections: {},
    };
  }

  /**
   * The topics this bridge reads from z2m itself. They are all retained, so a subscriber that
   * connects late still gets the current picture without asking anyone.
   *
   * @returns {string[]} bridge topic list
   */
  bridgeTopics() {
    return [`${this.baseTopic}/bridge/devices`, `${this.baseTopic}/bridge/groups`, `${this.baseTopic}/bridge/info`, `${this.baseTopic}/bridge/state`];
  }

  /**
   * Connect and subscribe. Reconnects are handled by the MQTT client itself; subscriptions are
   * re-issued on every reconnect because a clean session drops them.
   */
  start() {
    const { url, username, password } = this.config.mqtt;
    const options = { reconnectPeriod: 2000, connectTimeout: 10000 };
    if (username !== undefined) options.username = username;
    if (password !== undefined) options.password = password;
    this.client = mqtt.connect(url, options);

    this.client.on('connect', () => {
      this.connected = true;
      this.connectedAt = new Date().toISOString();
      // Nothing has been re-read yet on this connection, so the retained payloads in memory are
      // only a cache. They become live again as each topic arrives below.
      this.bridge.reads = { devices: null, groups: null, info: null };
      this.bridge.rejections = {};
      // The same holds for the extension's own state: it is a cache from the previous connection
      // until this one re-reads it.
      if (this.state !== undefined) this.stateStale = true;
      // A window this service asked for does not survive z2m or the broker going away.
      this.permitTarget = undefined;
      this.permitInFlight = undefined;
      if (this.connectionFailure !== undefined) {
        this.connectionFailure = undefined;
        this.emit('recovered');
      }
      this.client.subscribe(
        [`${this.prefix}/state`, `${this.prefix}/event`, `${this.prefix}/response/+`, ...this.bridgeTopics(), `${this.baseTopic}/bridge/response/+`],
        { qos: 1 },
        (error) => {
          if (error) this.emit('error', error);
          this.emit('connection', { connected: true });
          this.emit('discovery', this.discovery());
        },
      );
    });
    this.client.on('close', () => {
      this.connected = false;
      // Nothing arrives while the socket is down, so a held state is no longer current.
      if (this.state !== undefined) this.stateStale = true;
      this.emit('connection', { connected: false });
      this.emit('discovery', this.discovery());
    });
    // One line per outage, not one per two-second retry. Payload problems keep using `error`.
    this.client.on('error', (error) => {
      if (this.connectionFailure !== undefined) return;
      this.connectionFailure = error;
      this.emit('connection-error', error);
    });
    this.client.on('message', (topic, payload) => this.onMessage(topic, payload));
    return this;
  }

  onMessage(topic, payload) {
    const text = payload.toString('utf8');
    if (topic === `${this.prefix}/state`) {
      let parsed;
      try {
        parsed = JSON.parse(text);
      } catch (error) {
        this.emit('error', new Error(`state topic carried invalid JSON: ${error.message}`));
        return;
      }
      const before = this.discovery();
      this.state = parsed;
      this.stateStale = false;
      this.emit('state', this.state);
      // Most republishes carry the same automations and the same entity names, so the model they
      // would produce is the one already on every screen. Sending it again is 55 KB of nothing.
      const after = this.discovery();
      if (after !== before) this.emit('discovery', after);
      return;
    }
    if (topic === `${this.prefix}/event`) {
      try {
        this.emit('event', JSON.parse(text));
      } catch (error) {
        this.emit('error', new Error(`event topic carried invalid JSON: ${error.message}`));
      }
      return;
    }
    if (topic.startsWith(`${this.prefix}/response/`)) {
      const op = topic.slice(`${this.prefix}/response/`.length);
      let body;
      try {
        body = JSON.parse(text);
      } catch (error) {
        this.emit('error', new Error(`response for ${op} carried invalid JSON: ${error.message}`));
        return;
      }
      const transaction = body.transaction;
      const waiting = transaction === undefined ? undefined : this.pending.get(transaction);
      if (!waiting) {
        // A response nobody is waiting for (a timed-out request that answered late): drop it.
        return;
      }
      // A reply answers the operation that asked for it, and nothing else. The pending entry records
      // its own op, so a reply published on another operation's response topic is not this request's
      // answer: leave the request pending and let it time out rather than accept foreign data.
      if (waiting.op !== op) return;
      // The entry is not consumed until the reply is one. A message that carries the transaction but
      // is not a reply — no status, or a success with no data — leaves the request waiting for the
      // answer that can still arrive.
      if (!isReply(body)) return;
      this.pending.delete(transaction);
      clearTimeout(waiting.timer);
      if (body.status === 'error') {
        const error = new Error(body.error ?? `request ${op} failed`);
        error.status = body.status;
        error.data = body.data;
        error.op = op;
        waiting.reject(error);
      } else {
        waiting.resolve(body.data);
      }
      return;
    }
    if (topic.startsWith(`${this.baseTopic}/bridge/response/`)) {
      this.onBridgeResponse(topic.slice(`${this.baseTopic}/bridge/response/`.length), text);
      return;
    }
    if (topic.startsWith(`${this.baseTopic}/bridge/`)) {
      this.onBridgeTopic(topic.slice(`${this.baseTopic}/bridge/`.length), text);
    }
  }

  /**
   * Store one retained z2m bridge payload and re-emit the derived discovery model.
   *
   * @param {string} name topic below `bridge/` (devices, groups, info, state)
   * @param {string} text raw payload
   */
  onBridgeTopic(name, text) {
    // A refused payload is recorded rather than swallowed: the last good picture stays on screen,
    // but it is no longer presented as current, and the console can say why.
    const reject = (message) => {
      this.bridge.rejections[name] = { topic: `bridge/${name}`, at: new Date().toISOString(), message };
      this.emit('error', new Error(message));
      this.emit('discovery', this.discovery());
    };
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      reject(`bridge/${name} carried invalid JSON: ${error.message}`);
      return;
    }
    if (name === 'state') {
      // z2m publishes a JSON string such as `"online"` or `"offline"`.
      this.bridge.state = typeof parsed === 'string' ? parsed : parsed?.state ?? null;
    } else if (name === 'devices' || name === 'groups') {
      if (!Array.isArray(parsed)) {
        reject(`bridge/${name} was not an array`);
        return;
      }
      this.bridge[name] = parsed;
      this.bridge.reads[name] = new Date().toISOString();
    } else if (name === 'info') {
      // Anything but a JSON object is not a bridge info payload; a string would otherwise make the
      // bridge look reachable with no devices behind it.
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        reject(`bridge/${name} was not a JSON object`);
        return;
      }
      this.bridge.info = parsed;
      this.bridge.reads.info = new Date().toISOString();
    } else {
      return;
    }
    delete this.bridge.rejections[name];
    this.emit('discovery', this.discovery());
  }

  /**
   * Resolve a pending `bridge/request/*` promise from z2m's own response topic.
   *
   * @param {string} op operation name, e.g. `permit_join`
   * @param {string} text raw response payload
   */
  onBridgeResponse(op, text) {
    let body;
    try {
      body = JSON.parse(text);
    } catch (error) {
      this.emit('error', new Error(`bridge/response/${op} carried invalid JSON: ${error.message}`));
      return;
    }
    const transaction = body.transaction;
    const waiting = transaction === undefined ? undefined : this.permitPending.get(transaction);
    if (!waiting) return;
    // The pairing write is bound to its own operation exactly as a console request is: z2m answers
    // `permit_join` on `bridge/response/permit_join`, and a reply on any other bridge response topic
    // is not this request's answer. Leave it pending rather than settle on a foreign topic.
    if (waiting.op !== op) return;
    if (!isReply(body)) return;
    this.permitPending.delete(transaction);
    clearTimeout(waiting.timer);
    if (body.status === 'error') {
      const error = new Error(body.error ?? `bridge request ${op} failed`);
      error.status = body.status;
      error.data = body.data;
      error.op = op;
      waiting.reject(error);
    } else {
      waiting.resolve(body.data);
    }
  }

  /**
   * The current discovery model, rebuilt from whatever bridge payloads have arrived.
   *
   * Building it normalises every device and group, which is real work at 300 devices. A state
   * republish — one per event, 50 a second under a busy feed — changes nothing in the model unless
   * the automation names it contributes changed, so the model is rebuilt only when one of its inputs
   * does. The retained payloads are compared by identity (they are replaced, never mutated), the
   * read stamps and rejections by value, and the state through the entity names it contributes.
   *
   * @returns {object} discovery model
   */
  discovery() {
    const entities = configEntities(this.state).join('\u0000');
    const key = [
      this.bridge.devices,
      this.bridge.groups,
      this.bridge.info,
      this.bridge.state,
      this.connected,
      this.connectedAt,
      JSON.stringify(this.bridge.reads),
      JSON.stringify(this.bridge.rejections),
      entities,
      this.state !== undefined,
      this.stateStale,
      this.baseTopic,
    ];
    const cached = this.discoveryCache;
    if (cached !== undefined && cached.key.every((value, index) => value === key[index])) return cached.model;
    const model = buildDiscovery({
      devices: this.bridge.devices,
      groups: this.bridge.groups,
      info: this.bridge.info,
      bridgeState: this.bridge.state,
      connected: this.connected,
      reads: this.bridge.reads,
      connectedAt: this.connectedAt,
      rejections: this.bridge.rejections,
      state: this.state,
      stateStale: this.stateStale,
      baseTopic: this.baseTopic,
    });
    this.discoveryCache = { key, model };
    return model;
  }

  /**
   * Send one request to the extension and wait for its response.
   *
   * What binds a reply to its request: the random transaction, the operation named in the response
   * topic, and the reply's own shape. What does not: the transaction is published in the request so
   * the extension can echo it, which means a broker peer that can publish on the response topic can
   * read it and answer first. Such a reply is indistinguishable from the extension's own, and this
   * class does not pretend otherwise — publish access to the broker is control of the console.
   *
   * @param {string} op operation name, used as the topic segment
   * @param {Record<string, unknown>} payload request body
   * @param {number} [timeoutMs] how long to wait
   * @returns {Promise<unknown>} the response `data`
   */
  request(op, payload = {}, timeoutMs = this.config.requestTimeoutMs) {
    if (!this.client || !this.connected) {
      return Promise.reject(notConnectedError());
    }
    // The transaction id is the only thing binding a reply to this request, so it must not be
    // guessable from the outside: a counter visible to anyone subscribed to the request topic would
    // let a third party answer on the request's behalf.
    const transaction = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(transaction);
        const error = new Error(`the z2auto extension did not answer within ${secondsOf(timeoutMs)} seconds. Check that it is installed and that it publishes on ${this.prefix}.`);
        error.op = op;
        error.timeout = true;
        reject(error);
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(transaction, { resolve, reject, timer, op });
      this.client.publish(`${this.prefix}/request/${op}`, JSON.stringify({ ...payload, transaction }), { qos: 1 }, (error) => {
        if (error) {
          clearTimeout(timer);
          this.pending.delete(transaction);
          reject(error);
        }
      });
    });
  }

  /**
   * Open or close z2m's permit-join window. This is the one write the console can make, and it is
   * only ever called from an explicit user action in `app.js`.
   *
   * The request shape is z2m's own: `{time}` in seconds, `0` to disable
   * (zigbee2mqtt/dist/extension/bridge.js `permitJoin`, types/api.d.ts `bridge/request/permit_join`).
   *
   * @param {number} time seconds to stay open, 0 to close
   * @param {number} [timeoutMs] how long to wait for z2m's answer
   * @returns {Promise<unknown>} z2m's response data
   */
  permitJoin(time, timeoutMs = this.config.requestTimeoutMs) {
    if (!this.client || !this.connected) {
      return Promise.reject(notConnectedError());
    }
    // One request at a time: an open racing a close would otherwise leave whichever publish reached
    // z2m last, which is not necessarily the one the person clicked last. Two clicks for the same
    // window while the first is still in flight are one request, not two racing publishes.
    const inFlight = this.permitInFlight;
    if (inFlight) {
      if (inFlight.time === time) return inFlight.promise;
      return inFlight.promise.catch(() => {}).then(() => this.permitJoin(time, timeoutMs));
    }
    // The same window is already open only when z2m's own retained state says so. A reply the
    // console cannot authenticate must never suppress a real request: a forged success that set
    // the local target would otherwise swallow the next click and send nothing to z2m.
    const confirmed = this.confirmedPermitTarget();
    if (confirmed !== null && confirmed === time) {
      return Promise.resolve({ time, noop: true });
    }
    const run = this.sendPermitJoin(time, timeoutMs);
    const settled = run.then(
      () => {
        this.permitTarget = { time, at: Date.now() };
      },
      () => {},
    );
    const entry = { time, promise: run, settled };
    this.permitInFlight = entry;
    settled.finally(() => {
      if (this.permitInFlight === entry) this.permitInFlight = undefined;
    });
    return run;
  }

  /**
   * The window this service asked for, but only once z2m's own retained `bridge/info` corroborates
   * it.
   *
   * `permitTarget` is set from a response, and a response is not authenticated. A peer that answers
   * a pairing request first would otherwise make the console believe a window is open and skip the
   * next real request. The retained info topic is z2m's own state, so it is the only thing allowed
   * to suppress a request.
   *
   * @returns {number|null} the requested length in seconds, or null when z2m has not confirmed it
   */
  confirmedPermitTarget() {
    const target = this.permitTarget;
    if (!target) return null;
    const info = this.bridge.info;
    const infoRead = this.bridge.reads.info;
    if (!info || info.permit_join !== true) return null;
    if (!infoRead || Date.parse(infoRead) < target.at) return null;
    return target.time;
  }

  /**
   * The window z2m is holding right now, in seconds, or 0 when none is open.
   *
   * Read from z2m's retained `bridge/info`, corroborated by the window this service asked for once
   * that payload has been re-read. A request that has just succeeded shows as open only after z2m
   * says so, which is the same rule the no-op check uses.
   *
   * @returns {number|null} seconds remaining, 0 for closed, null when the length is unknown
   */
  currentPermitWindow() {
    // The window this service asked for counts only once z2m's retained state confirms it, so a
    // reply the console cannot authenticate never makes the panel say a window is open.
    const confirmed = this.confirmedPermitTarget();
    if (confirmed !== null) return confirmed;
    const info = this.bridge.info;
    if (info?.permit_join !== true) return 0;
    if (typeof info.permit_join_end !== 'number') return null;
    return Math.max(0, Math.round((info.permit_join_end - Date.now()) / 1000));
  }

  /**
   * Publish one permit-join request and wait for z2m's answer.
   *
   * @param {number} time seconds to stay open, 0 to close
   * @param {number} timeoutMs how long to wait for z2m's answer
   * @returns {Promise<unknown>} z2m's response data
   */
  sendPermitJoin(time, timeoutMs) {
    const transaction = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.permitPending.delete(transaction);
        const error = new Error(`zigbee2mqtt did not answer the pairing request within ${secondsOf(timeoutMs)} seconds. Try again once it is reachable.`);
        error.op = 'permit_join';
        error.timeout = true;
        reject(error);
      }, timeoutMs);
      timer.unref?.();
      this.permitPending.set(transaction, { resolve, reject, timer, op: 'permit_join' });
      this.client.publish(`${this.baseTopic}/bridge/request/permit_join`, JSON.stringify({ time, transaction }), { qos: 1 }, (error) => {
        if (error) {
          clearTimeout(timer);
          this.permitPending.delete(transaction);
          reject(error);
        }
      });
    });
  }

  /**
   * Close the connection and fail everything still waiting.
   */
  async stop() {
    this.permitTarget = undefined;
    this.permitInFlight = undefined;
    for (const [transaction, waiting] of this.pending) {
      clearTimeout(waiting.timer);
      waiting.reject(new Error('service stopped'));
      this.pending.delete(transaction);
    }
    for (const [transaction, waiting] of this.permitPending) {
      clearTimeout(waiting.timer);
      waiting.reject(new Error('service stopped'));
      this.permitPending.delete(transaction);
    }
    if (!this.client) return;
    await new Promise((resolve) => this.client.end(false, {}, resolve));
    this.client = undefined;
    this.connected = false;
  }
}
