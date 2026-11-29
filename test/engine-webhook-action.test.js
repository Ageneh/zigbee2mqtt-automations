/**
 * @description Engine tests for the webhook action kind. Each test drives a run against the built
 * extension with a fake clock and a stubbed global fetch, and proves that a webhook is sent, that
 * every failure class reaches last_error and the error event, that a failure does not stop the
 * actions after it, and that the webhook id never reaches a log line or a published message.
 * No broker, no network.
 * @file engine-webhook-action.test.js
 */

const assert = require('node:assert/strict');
const { afterEach, describe, it } = require('node:test');

const { FakeClock, createConfigDir, createExtension, createHost, latestState, removeConfigDir, request, writeConfig } = require('./helpers/harness');

const ENTITIES = [
  { ID: '0x001', name: 'lamp' },
  { ID: '0x002', name: 'desk' },
];

// The last path segment is the credential. Every assertion about redaction looks for it.
const WEBHOOK_ID = '0123456789abcdef0123456789abcdef';
const WEBHOOK_URL = `http://homeassistant.local:8123/api/webhook/${WEBHOOK_ID}`;
const ORIGIN = 'http://homeassistant.local:8123';

const ORIGINAL_FETCH = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
});

/**
 * Set up one isolated extension with the given automations and a fetch stub.
 *
 * @param {object} options setup options
 * @param {Record<string, unknown>} options.automations automations.yaml content
 * @param {(url: unknown, options: object) => Promise<object>} options.fetch the fetch stub
 * @returns {object} the fixture, with the recorded fetch calls under `calls`
 */
function setup({ automations, fetch }) {
  const clock = new FakeClock('2026-06-15T10:00:00');
  clock.install();
  const dir = createConfigDir();
  writeConfig('automations.yaml', automations);
  writeConfig('scenes.yaml', {});
  const host = createHost({ entities: ENTITIES });
  const extension = createExtension(host);
  const calls = [];
  globalThis.fetch = (url, options) => {
    calls.push({ url: String(url), options });
    return fetch(url, options);
  };
  return { clock, dir, host, extension, calls };
}

/**
 * Tear one fixture down.
 *
 * @param {object} fixture fixture returned by setup
 */
function teardown(fixture) {
  fixture.clock.restore();
  removeConfigDir(fixture.dir);
}

/**
 * Let every already-settled promise continuation run.
 *
 * @returns {Promise<void>} resolved after the microtask queue drained
 */
async function settle() {
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
}

/**
 * @param {object} fixture fixture returned by setup
 * @param {string} name automation name
 * @returns {Record<string, any>} its summary from the latest retained state
 */
function summaryOf(fixture, name) {
  return latestState(fixture.host).automations.find((automation) => automation.name === name);
}

/**
 * The event records the engine published on the unretained event topic.
 *
 * @param {object} fixture fixture returned by setup
 * @returns {Array<Record<string, unknown>>} the parsed records
 */
function publishedEvents(fixture) {
  return fixture.host.published.filter((entry) => entry.topic === 'automations/event').map((entry) => JSON.parse(entry.payload));
}

/**
 * Every string the extension logged or published, joined, for the redaction assertions.
 *
 * @param {object} fixture fixture returned by setup
 * @returns {string} the haystack
 */
function everythingWritten(fixture) {
  return JSON.stringify({
    logs: fixture.host.logLines,
    published: fixture.host.published,
    sends: fixture.host.setMessages,
  });
}

/**
 * A fetch stub that answers with a status and a body.
 *
 * @param {number} status the HTTP status
 * @param {string} [body] the response body
 * @returns {(url: unknown, options: object) => Promise<object>} the stub
 */
function answers(status, body = '') {
  return () => Promise.resolve({ ok: status >= 200 && status < 300, status, text: () => Promise.resolve(body) });
}

/**
 * A fetch stub that rejects the way undici does, with a socket code under `cause`.
 *
 * @param {string} code the socket error code
 * @returns {(url: unknown, options: object) => Promise<object>} the stub
 */
function rejectsWith(code) {
  return () => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: { code } }));
}

const WEBHOOK_ONLY = { trigger: { entity: 'lamp', state: 'ON' }, action: [{ webhook: WEBHOOK_URL }] };

describe('a webhook action that answers 2xx', () => {
  it('sends a POST with a JSON body and records the action as requested', async () => {
    const fixture = setup({ automations: { guest: WEBHOOK_ONLY }, fetch: answers(200) });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'run', { name: 'guest' });
      assert.equal(response.status, 'ok', JSON.stringify(response));
      assert.deepEqual(response.data.actions, [{ webhook: 'requested' }], 'the run reports the request, not the URL');
      assert.equal(fixture.calls.length, 1);
      assert.equal(fixture.calls[0].url, WEBHOOK_URL);
      assert.equal(fixture.calls[0].options.method, 'POST');
      assert.equal(fixture.calls[0].options.headers['content-type'], 'application/json');
      assert.equal(fixture.calls[0].options.body, '{}', 'an action without payload sends an empty object');
      await settle();
      assert.equal(summaryOf(fixture, 'guest').last_error, undefined, 'a 2xx records no error');
    } finally {
      teardown(fixture);
    }
  });

  it('sends the payload as the body and takes the method from the action', async () => {
    const fixture = setup({
      automations: { guest: { trigger: { entity: 'lamp', state: 'ON' }, action: [{ webhook: WEBHOOK_URL, payload: { mode: 'guest' }, method: 'put' }] } },
      fetch: answers(204),
    });
    try {
      await fixture.extension.start();
      request(fixture.host, 'run', { name: 'guest' });
      assert.equal(fixture.calls[0].options.method, 'PUT');
      assert.equal(fixture.calls[0].options.body, JSON.stringify({ mode: 'guest' }));
      await settle();
    } finally {
      teardown(fixture);
    }
  });
});

describe('a webhook action that fails', () => {
  it('records an HTTP error answer as last_error and as an error event', async () => {
    const fixture = setup({ automations: { guest: WEBHOOK_ONLY }, fetch: answers(500, 'Internal Server Error') });
    try {
      await fixture.extension.start();
      request(fixture.host, 'run', { name: 'guest' });
      await settle();
      const expected = `action[0] webhook to ${ORIGIN} failed: HTTP 500: Internal Server Error`;
      assert.equal(summaryOf(fixture, 'guest').last_error.message, expected);
      const errors = publishedEvents(fixture).filter((event) => event.type === 'error');
      assert.equal(errors.length, 1, `one error event, got ${JSON.stringify(errors)}`);
      assert.equal(errors[0].name, 'guest');
      assert.equal(errors[0].error, expected);
    } finally {
      teardown(fixture);
    }
  });

  it('records a refused connection as last_error', async () => {
    const fixture = setup({ automations: { guest: WEBHOOK_ONLY }, fetch: rejectsWith('ECONNREFUSED') });
    try {
      await fixture.extension.start();
      request(fixture.host, 'run', { name: 'guest' });
      await settle();
      assert.equal(summaryOf(fixture, 'guest').last_error.message, `action[0] webhook to ${ORIGIN} failed: the connection was refused`);
    } finally {
      teardown(fixture);
    }
  });

  it('records a DNS failure as last_error', async () => {
    const fixture = setup({ automations: { guest: WEBHOOK_ONLY }, fetch: rejectsWith('ENOTFOUND') });
    try {
      await fixture.extension.start();
      request(fixture.host, 'run', { name: 'guest' });
      await settle();
      assert.equal(summaryOf(fixture, 'guest').last_error.message, `action[0] webhook to ${ORIGIN} failed: the host name could not be resolved`);
    } finally {
      teardown(fixture);
    }
  });

  it('aborts a request that never answers and records the timeout', async () => {
    const fixture = setup({
      automations: { guest: WEBHOOK_ONLY },
      fetch: (url, options) =>
        new Promise((resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
        }),
    });
    try {
      await fixture.extension.start();
      request(fixture.host, 'run', { name: 'guest' });
      fixture.clock.tick(10 * 1000);
      await settle();
      assert.equal(summaryOf(fixture, 'guest').last_error.message, `action[0] webhook to ${ORIGIN} failed: the request timed out after 10s`);
    } finally {
      teardown(fixture);
    }
  });

  it('does not hold the run: a failing webhook leaves the actions after it to run', async () => {
    const fixture = setup({
      automations: { guest: { trigger: { entity: 'lamp', state: 'ON' }, action: [{ webhook: WEBHOOK_URL }, { entity: 'desk', payload: 'turn_on' }] } },
      fetch: rejectsWith('ECONNREFUSED'),
    });
    try {
      await fixture.extension.start();
      const response = request(fixture.host, 'run', { name: 'guest' });
      assert.equal(response.data.actions.length, 2, JSON.stringify(response));
      assert.deepEqual(
        fixture.host.setMessages.map((message) => message.topic),
        ['zigbee2mqtt/desk/set'],
        'the device action after the webhook still ran',
      );
      await settle();
    } finally {
      teardown(fixture);
    }
  });

  it('records nothing when the extension unloads with the request in flight', async () => {
    const fixture = setup({
      automations: { guest: WEBHOOK_ONLY },
      fetch: (url, options) =>
        new Promise((resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
        }),
    });
    try {
      await fixture.extension.start();
      request(fixture.host, 'run', { name: 'guest' });
      await fixture.extension.stop();
      await settle();
      assert.equal(summaryOf(fixture, 'guest').last_error, undefined, 'an unload is not an automation failure');
      assert.deepEqual(
        publishedEvents(fixture).filter((event) => event.type === 'error'),
        [],
      );
    } finally {
      teardown(fixture);
    }
  });
});

describe('the webhook id never reaches a log line or a published message', () => {
  it('keeps the path out of the success and the failure paths', async () => {
    for (const fetch of [answers(200), answers(500, 'no'), rejectsWith('ECONNREFUSED')]) {
      const fixture = setup({ automations: { guest: WEBHOOK_ONLY }, fetch });
      try {
        await fixture.extension.start();
        request(fixture.host, 'run', { name: 'guest' });
        await settle();
        const written = everythingWritten(fixture);
        assert.ok(!written.includes(WEBHOOK_ID), `the webhook id reached a log line or a message: ${written}`);
        assert.ok(written.includes(ORIGIN), 'the origin is logged, so the failure still names its target');
      } finally {
        teardown(fixture);
      }
    }
  });

  // The 120-character body excerpt is the leak the existing "no" body could not reach: a 404 page,
  // a proxy error or a framework debug page echoes the request path, and that path is the id.
  it('redacts a webhook id a failing server echoes back in its error page', async () => {
    const echo = `Not Found: unknown webhook ${WEBHOOK_ID} at ${WEBHOOK_URL} (path /api/webhook/${WEBHOOK_ID} has no handler)`;
    const fixture = setup({ automations: { guest: WEBHOOK_ONLY }, fetch: answers(404, echo) });
    try {
      await fixture.extension.start();
      request(fixture.host, 'run', { name: 'guest' });
      await settle();
      const lastError = summaryOf(fixture, 'guest').last_error;
      assert.ok(lastError, 'the failure is recorded');
      assert.ok(!JSON.stringify(lastError).includes(WEBHOOK_ID), `the id reached last_error: ${JSON.stringify(lastError)}`);
      assert.match(lastError.message, /HTTP 404/, 'the status is still reported');
      assert.ok(lastError.message.includes(ORIGIN), 'the origin is still named, so the failure says where it went');
      const errorEvents = publishedEvents(fixture).filter((event) => event.type === 'error');
      assert.equal(errorEvents.length, 1, 'the failure is published as one error event');
      assert.ok(!JSON.stringify(errorEvents).includes(WEBHOOK_ID), 'the id reached the published event');
      assert.ok(!everythingWritten(fixture).includes(WEBHOOK_ID), `the id reached a log line: ${everythingWritten(fixture)}`);
    } finally {
      teardown(fixture);
    }
  });
});

describe('a webhook action is refused at load time', () => {
  const cases = [
    { name: 'a non-http scheme', action: { webhook: 'ftp://homeassistant.local/api/webhook/x' }, message: 'action[0] webhook is not an http or https URL' },
    { name: 'a value that is not a URL', action: { webhook: 'not a url' }, message: 'action[0] webhook is not an http or https URL' },
    { name: 'a non-string value', action: { webhook: 8123 }, message: 'action[0] webhook must be a string URL' },
    { name: 'a zero timeout', action: { webhook: WEBHOOK_URL, timeout: 0 }, message: 'action[0] webhook timeout #0# is not a positive number of seconds' },
    { name: 'a string timeout', action: { webhook: WEBHOOK_URL, timeout: '10' }, message: 'action[0] webhook timeout #10# is not a positive number of seconds' },
    {
      name: 'a second target kind',
      action: { entity: 'lamp', payload: 'turn_on', webhook: WEBHOOK_URL },
      message: 'action[0] names more than one of entity, scene and webhook',
    },
  ];

  for (const { name, action, message } of cases) {
    it(`refuses ${name} and names the action`, async () => {
      const fixture = setup({ automations: { guest: { trigger: { entity: 'lamp', state: 'ON' }, action: [action] } }, fetch: answers(200) });
      try {
        await fixture.extension.start();
        const summary = summaryOf(fixture, 'guest');
        assert.equal(summary.load_error.message, message, JSON.stringify(summary));
        assert.equal(summary.load_error.path, 'action[0]');
        assert.equal(fixture.calls.length, 0, 'nothing was sent');
        assert.ok(!JSON.stringify(summary).includes(WEBHOOK_ID), 'a refused URL is not echoed back');
      } finally {
        teardown(fixture);
      }
    });
  }
});

describe('a scene entry may send a webhook too', () => {
  it('runs the shared action loop for a scene', async () => {
    const fixture = setup({ automations: {}, fetch: answers(200) });
    try {
      await fixture.extension.start();
      assert.equal(request(fixture.host, 'scene_save', { name: 'arrive', entries: [{ webhook: WEBHOOK_URL }] }).status, 'ok');
      assert.equal(request(fixture.host, 'scene_run', { name: 'arrive' }).status, 'ok');
      assert.equal(fixture.calls.length, 1);
      await settle();
      assert.equal(fixture.calls[0].options.method, 'POST');
    } finally {
      teardown(fixture);
    }
  });
});
