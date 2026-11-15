import { EventEmitter } from 'node:events';
import mqtt from 'mqtt';

/**
 * The only thing in the service that speaks MQTT.
 *
 * It holds the connection to the broker, mirrors the extension's retained state, forwards its
 * event stream, and turns a request/response topic pair into one promise.
 */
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
    this.connected = false;
    this.pending = new Map();
    this.client = undefined;
    this.nextTransaction = 0;
  }

  /**
   * Connect and subscribe. Reconnects are handled by the MQTT client itself; a subscription is
   * re-issued on every reconnect because a clean session drops it.
   */
  start() {
    const { url, username, password } = this.config.mqtt;
    const options = { reconnectPeriod: 2000, connectTimeout: 10000 };
    if (username !== undefined) options.username = username;
    if (password !== undefined) options.password = password;
    this.client = mqtt.connect(url, options);

    this.client.on('connect', () => {
      this.connected = true;
      this.client.subscribe(
        [`${this.prefix}/state`, `${this.prefix}/event`, `${this.prefix}/response/+`],
        { qos: 1 },
        (error) => {
          if (error) this.emit('error', error);
          this.emit('connection', { connected: true });
        },
      );
    });
    this.client.on('close', () => {
      this.connected = false;
      this.emit('connection', { connected: false });
    });
    this.client.on('error', (error) => this.emit('error', error));
    this.client.on('message', (topic, payload) => this.onMessage(topic, payload));
    return this;
  }

  onMessage(topic, payload) {
    const text = payload.toString('utf8');
    if (topic === `${this.prefix}/state`) {
      try {
        this.state = JSON.parse(text);
      } catch (error) {
        this.emit('error', new Error(`state topic carried invalid JSON: ${error.message}`));
        return;
      }
      this.emit('state', this.state);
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
    }
  }

  /**
   * Send one request and wait for its response.
   *
   * @param {string} op operation name, used as the topic segment
   * @param {Record<string, unknown>} payload request body
   * @param {number} [timeoutMs] how long to wait
   * @returns {Promise<unknown>} the response `data`
   */
  request(op, payload = {}, timeoutMs = this.config.requestTimeoutMs) {
    if (!this.client || !this.connected) {
      return Promise.reject(new Error('not connected to the MQTT broker'));
    }
    this.nextTransaction += 1;
    const transaction = `gui-${process.pid}-${this.nextTransaction}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(transaction);
        const error = new Error(`no response to ${op} within ${timeoutMs} ms`);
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
   * Close the connection and fail everything still waiting.
   */
  async stop() {
    for (const [transaction, waiting] of this.pending) {
      clearTimeout(waiting.timer);
      waiting.reject(new Error('service stopped'));
      this.pending.delete(transaction);
    }
    if (!this.client) return;
    await new Promise((resolve) => this.client.end(false, {}, resolve));
    this.client = undefined;
    this.connected = false;
  }
}
