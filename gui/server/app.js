import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { DEFAULT_INGRESS_PEERS, NOT_CONNECTED_CODE, normalizeBasePath, stripPrefix } from './config.js';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

// No origin but this one is ever allowed, so a page load cannot reach an external service even if
// a future component tried to.
const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'";

const MAX_BODY_BYTES = 1024 * 1024;

// Headers a reverse proxy adds to a request it forwards.
const PROXY_MARKERS = ['x-forwarded-host', 'x-forwarded-proto', 'x-real-ip', 'forwarded'];

// The one refusal sentence: what the console shows beside a control it will not offer, and what a
// refused request carries in its body. The console renders a refused request's body too, so both
// must read as one sentence for the person who pressed, in words they can act on. It names no HTTP
// header, no environment variable and no token, because none of those is something a person can
// reach from the page. A caller who reaches the API directly reads the same sentence. The two ways
// in — Home Assistant ingress as an administrator, and the bearer token in Z2M_GUI_TOKEN (see
// `mayMutate` below) — are developer facts and stay out of the sentence.
export const MUTATION_REFUSAL =
  'You cannot change anything from this console — open it from the Home Assistant sidebar as an administrator.';

// A handed-over link may run, and nothing else. An administrator creates the grant; it names one
// scope and an expiry, and the server enforces both on every route rather than trusting the page.
// The token is carried in the link and never logged, never rendered into a report, and never echoed
// in an error.
const GRANT_SCOPE_RUN = 'run';
const GRANT_HEADER = 'x-z2m-grant';
const GRANT_DEFAULT_TTL_SECONDS = 24 * 60 * 60;
const GRANT_MIN_TTL_SECONDS = 60;
const GRANT_MAX_TTL_SECONDS = 7 * 24 * 60 * 60;

// The two refusals a grant can meet. Each is one sentence in the reader's words, and neither names a
// header, an environment variable or a token.
export const RUN_ONLY_REFUSAL =
  'This link can only run automations and scenes — ask an administrator for a link that can edit.';
export const EXPIRED_GRANT_REFUSAL = 'This link has expired or is no longer valid — ask an administrator for a new one.';

// The machine code an expired-grant refusal carries, so the console can tell it from every other
// refusal by a stable string and re-ask what it may do. An English sentence is not a discriminator.
const GRANT_EXPIRED_CODE = 'grant_expired';

// The longest single path segment the console answers. A name it serves is a person's own, so the
// limit is generous; it exists so an unbounded segment is refused as the client mistake it is.
const MAX_SEGMENT_LENGTH = 512;

// How long a state or discovery body waits for a newer one before it is sent. The extension
// republishes its whole state on every event, so at 50 events a second a browser used to receive 50
// whole-state bodies a second to show a list that had not changed. One body per window is enough to
// keep the screen current, and the newest body always wins, so the final state is never dropped.
const COALESCE_MS = 100;

// The built bundle lives under /assets/ with its content hash in the file name, so a given name
// never means different bytes. Everything else, the app shell included, keeps the no-store set in
// setCommonHeaders.
const IMMUTABLE_ASSET_PREFIX = '/assets/';
const IMMUTABLE_ASSET_CACHE_CONTROL = 'public, max-age=31536000, immutable';

// A request the client got wrong. Distinct from a bridge failure so the status code is honest.
class BadRequestError extends Error {
  constructor(message) {
    super(message);
    this.name = 'BadRequestError';
    this.status = 400;
  }
}

/**
 * @typedef {object} AppOptions
 * @property {{basePath: string, requestTimeoutMs: number, token?: string, ingressPeers?: string[]}} config service configuration
 * @property {import('./bridge.js').AutomationsBridge} bridge the MQTT bridge
 * @property {string} distDir directory holding the built frontend
 * @property {() => number} [now] clock in epoch milliseconds, injectable so an expiry can be tested
 */

/**
 * Build the HTTP server: the REST surface, the event stream, and the built frontend.
 *
 * @param {AppOptions} options wiring
 * @returns {http.Server} the server, not yet listening
 */
export function createApp({ config, bridge, distDir, now = Date.now }) {
  // Live grants, keyed by the SHA-256 of their token so the plain token is never held in a map that
  // could be printed. Each holds its expiry and the id an administrator revokes it by; an entry is
  // dropped the first time it is met past its expiry.
  const grants = new Map();
  const server = http.createServer((request, response) => {
    handle(request, response).catch((error) => {
      // An uncaught error's own text is for the service log. The client gets a fixed sentence, so
      // an internal message never travels in a response.
      console.error(`[gui] request failed: ${error instanceof Error ? error.message : String(error)}`);
      if (!response.headersSent) sendJson(response, 500, { error: 'internal error' });
      else response.end();
    });
  });

  /**
   * @param {http.IncomingMessage} request incoming request
   * @param {http.ServerResponse} response outgoing response
   */
  async function handle(request, response) {
    // The common headers go on before anything can throw, so even a refusal carries them.
    setCommonHeaders(response, request);
    let url;
    try {
      url = new URL(request.url ?? '/', 'http://localhost');
    } catch {
      // A request target the client wrote wrongly — an unbalanced IPv6 literal, a bare `%` — is the
      // client's mistake, not a service fault, and the answer says so without an internal message.
      sendJson(response, 400, { error: 'malformed request target' });
      return;
    }
    // The raw target is checked before the URL parser normalises it: a `%2e%2e` segment is a client
    // mistake even though `new URL` would fold it away, and every malformed segment gets the same
    // sentence rather than the shell.
    if (malformedPath(request.url)) {
      sendJson(response, 400, { error: 'malformed path' });
      return;
    }
    const forwarded = trustedForwardedPrefix(request.headers, config.basePath);
    const { path: pathname, prefix } = stripPrefix(url.pathname, config.basePath, forwarded);

    // With a prefix configured, the console answers only below it. Everything else is not ours —
    // unless a proxy already announced the prefix and stripped it from the path: then the path is
    // relative to that prefix and the guard would refuse every request the proxy forwards.
    const announced = normalizeBasePath(forwarded);
    const configured = config.basePath ?? '';
    if (!announced && configured && url.pathname !== configured && !url.pathname.startsWith(`${configured}/`)) {
      sendJson(response, 404, { error: 'not found' });
      return;
    }
    if (prefix && url.pathname === prefix) {
      // A page loaded without its trailing slash resolves relative asset paths against the parent.
      response.writeHead(301, { location: `${prefix}/${url.search}` });
      response.end();
      return;
    }

    if (pathname === '/api/events') {
      openEventStream(request, response);
      return;
    }
    if (pathname.startsWith('/api/')) {
      await handleApi(request, response, pathname.slice('/api'.length), url);
      return;
    }
    serveStatic(response, pathname);
  }

  /**
   * Whether the caller may change anything. Two ways in, and nothing else:
   *
   * 1. Home Assistant ingress: the request came from the Supervisor's address and carries both
   *    `X-Remote-User-Name` (non-empty) and `X-Remote-User-Is-Admin: true`. The address check is
   *    what makes the headers evidence; a container on the add-on network can write them too.
   * 2. A configured token: `Authorization: Bearer <Z2M_GUI_TOKEN>`, for a plain container, a reverse
   *    proxy that authenticates its own users, or a script.
   *
   * @param {http.IncomingMessage} request incoming request
   * @returns {boolean} true when the request may mutate
   */
  function mayMutate(request) {
    if (config.token && bearerMatches(request.headers.authorization, config.token)) return true;
    const peers = config.ingressPeers ?? DEFAULT_INGRESS_PEERS;
    if (!peers.includes(peerAddress(request))) return false;
    const name = request.headers['x-remote-user-name'];
    const admin = request.headers['x-remote-user-is-admin'];
    return typeof name === 'string' && name.trim() !== '' && typeof admin === 'string' && admin.trim().toLowerCase() === 'true';
  }

  /**
   * Whether a request changes state, and if so whether this caller may make it. An administrator
   * may do anything. A run-only grant may call the two run routes and nothing else, and an expired
   * or unknown grant may do nothing — both with their own sentence, so the person knows whether to
   * ask for a different link or a new one.
   *
   * @param {http.IncomingMessage} request incoming request
   * @param {URL} url parsed request URL
   * @param {string} method HTTP method
   * @param {string[]} segments decoded path segments below /api
   * @returns {{allow: boolean, error?: string, code?: string}} the decision
   */
  function mutationDecision(request, url, method, segments) {
    if (!isMutation(method, segments)) return { allow: true };
    if (mayMutate(request)) return { allow: true };
    const grant = presentedGrant(request, url);
    if (grant === undefined) return { allow: false, error: MUTATION_REFUSAL };
    if (!grant.valid) return { allow: false, error: EXPIRED_GRANT_REFUSAL, code: GRANT_EXPIRED_CODE };
    if (isRunRoute(method, segments)) return { allow: true };
    return { allow: false, error: RUN_ONLY_REFUSAL };
  }

  /**
   * The grant this request presents, if any. The console sends it as a header on every API call;
   * a query parameter is accepted too, so a script can call a run route with the same link.
   *
   * @param {http.IncomingMessage} request incoming request
   * @param {URL} url parsed request URL
   * @returns {{valid: boolean}|undefined} the grant, or `undefined` when none was presented
   */
  function presentedGrant(request, url) {
    const header = request.headers[GRANT_HEADER];
    const token = typeof header === 'string' && header.trim() !== '' ? header.trim() : url.searchParams.get('grant');
    if (typeof token !== 'string' || token === '') return undefined;
    const key = createHash('sha256').update(token).digest('hex');
    const entry = grants.get(key);
    if (entry === undefined) return { valid: false };
    if (entry.expiresAt <= now()) {
      grants.delete(key);
      return { valid: false };
    }
    return { valid: true };
  }

  /**
   * Issue a run-only grant. The token is returned once, in the creation answer; only its hash is
   * kept, so a restart forgets it and the link refuses with the expiry sentence. The id is what an
   * administrator revokes the grant by, so a forwarded link can be taken back before it expires.
   *
   * @param {number} ttlSeconds lifetime in seconds
   * @returns {{token: string, id: string, scope: string, expires_at: string}} the grant to hand over
   */
  function issueGrant(ttlSeconds) {
    const token = randomBytes(32).toString('base64url');
    const id = randomBytes(9).toString('hex');
    const expiresAt = now() + ttlSeconds * 1000;
    grants.set(createHash('sha256').update(token).digest('hex'), { expiresAt, id });
    return { token, id, scope: GRANT_SCOPE_RUN, expires_at: new Date(expiresAt).toISOString() };
  }

  /**
   * @param {http.IncomingMessage} request incoming request
   * @param {http.ServerResponse} response outgoing response
   * @param {string} route path below /api
   * @param {URL} url parsed request URL
   */
  async function handleApi(request, response, route, url) {
    const method = request.method ?? 'GET';

    try {
      // Decoding is inside the try: a malformed percent-escape throws a URIError, which is the
      // client's mistake, not a service fault.
      const segments = route.split('/').filter((segment) => segment.length > 0).map((segment) => decodeURIComponent(segment));
      if (segments.length === 0) {
        sendJson(response, 404, { error: 'unknown endpoint' });
        return;
      }
      const decision = mutationDecision(request, url, method, segments);
      if (!decision.allow) {
        // Refused before the body is read, so a refused caller never reaches the bridge.
        request.resume();
        sendJson(response, 403, decision.code === undefined ? { error: decision.error } : { error: decision.error, code: decision.code });
        return;
      }
      if (segments[0] === 'health' && method === 'GET') {
        // Liveness only: the process is up and serving. The Supervisor polls this route through the
        // `watchdog` URL in config.yaml, so it must stay 200 while the process is alive even if the
        // broker or the extension is down. Neither comes back from a restart, so gating this route
        // on either would only become a restart loop. The body still reports both so an operator can
        // see them. Readiness, the route that does answer 503, is /api/ready.
        sendJson(response, 200, {
          ok: true,
          mqtt: { connected: bridge.connected === true },
          state_loaded: bridge.state !== undefined,
        });
        return;
      }
      if (segments[0] === 'ready' && method === 'GET') {
        // Readiness: can the console do its job. That needs both halves of the link: a broker
        // connection, and an extension on the other end that has published its state. With the
        // broker up but no extension the console lists nothing, saves nothing and runs nothing, so
        // it is not ready and answers 503. Operators and reverse proxies use this route to decide
        // whether to send traffic here. It is not the watchdog target: a restart cannot bring the
        // broker or the extension back.
        const ready = bridge.connected === true && bridge.state !== undefined;
        sendJson(response, ready ? 200 : 503, {
          ok: ready,
          mqtt: { connected: bridge.connected === true },
          state_loaded: bridge.state !== undefined,
        });
        return;
      }
      if (segments[0] === 'state' && method === 'GET') {
        if (!bridge.state) {
          sendJson(response, 503, { error: 'the extension has not published its state yet' });
          return;
        }
        sendJson(response, 200, bridge.state);
        return;
      }
      if (segments[0] === 'capabilities' && method === 'GET') {
        // What this caller may do, answered by the same predicate every mutating route applies, and
        // in the words the console shows. The console asks before it offers a control, so the
        // refusal lands where the person pressed instead of after they confirmed a dialog. It is a
        // read route: a caller who may not mutate must be able to ask.
        if (mayMutate(request)) {
          sendJson(response, 200, { canMutate: true, canRun: true });
          return;
        }
        const grant = presentedGrant(request, url);
        if (grant?.valid) {
          sendJson(response, 200, { canMutate: false, canRun: true, runOnly: true, refusal: RUN_ONLY_REFUSAL });
          return;
        }
        if (grant === undefined) {
          sendJson(response, 200, { canMutate: false, canRun: false, refusal: MUTATION_REFUSAL });
          return;
        }
        // The code lets the console tell an expired link from a bare address, so it can say so up
        // front after a mid-session expiry rather than only when a control is pressed.
        sendJson(response, 200, { canMutate: false, canRun: false, refusal: EXPIRED_GRANT_REFUSAL, code: GRANT_EXPIRED_CODE });
        return;
      }
      if (segments[0] === 'grants' && method === 'POST') {
        // Creating a link is itself a mutation, so only an administrator reaches this: the gate
        // above has already refused everyone else.
        const body = await readJsonBody(request, true);
        const ttl = body.ttl_seconds === undefined ? GRANT_DEFAULT_TTL_SECONDS : body.ttl_seconds;
        if (typeof ttl !== 'number' || !Number.isInteger(ttl) || ttl < GRANT_MIN_TTL_SECONDS || ttl > GRANT_MAX_TTL_SECONDS) {
          sendJson(response, 400, { error: `ttl_seconds must be a whole number between ${GRANT_MIN_TTL_SECONDS} and ${GRANT_MAX_TTL_SECONDS}` });
          return;
        }
        sendJson(response, 201, issueGrant(ttl));
        return;
      }
      if (segments[0] === 'grants' && segments.length === 2 && method === 'DELETE') {
        // Revoking is itself a mutation, so the gate above has already refused everyone but an
        // administrator. The token is never named here: the id is enough to find the grant.
        const revoked = [...grants.entries()].find(([, entry]) => entry.id === segments[1]);
        if (revoked === undefined) {
          sendJson(response, 404, { error: 'unknown grant' });
          return;
        }
        grants.delete(revoked[0]);
        sendJson(response, 200, { revoked: true });
        return;
      }
      if (segments[0] === 'history' && method === 'GET') {
        const name = url.searchParams.get('name') ?? undefined;
        const limit = url.searchParams.get('limit') ?? undefined;
        const data = await bridge.request('history', { name, limit: limit === undefined ? undefined : Number(limit) });
        sendJson(response, 200, data);
        return;
      }
      if (segments[0] === 'reload' && method === 'POST') {
        sendJson(response, 200, await bridge.request('reload', {}));
        return;
      }
      if (segments[0] === 'discovery') {
        await handleDiscovery(request, response, segments, method);
        return;
      }
      if (segments[0] === 'scenes') {
        await handleScenes(request, response, segments, method);
        return;
      }
      if (segments[0] === 'automations') {
        await handleAutomations(request, response, segments, method);
        return;
      }
      sendJson(response, 404, { error: 'unknown endpoint' });
    } catch (error) {
      if (error instanceof URIError) {
        sendJson(response, 400, { error: 'malformed path' });
        return;
      }
      sendBridgeError(response, error);
    }
  }

  /**
   * @param {http.IncomingMessage} request incoming request
   * @param {http.ServerResponse} response outgoing response
   * @param {string[]} segments path segments
   * @param {string} method HTTP method
   */
  async function handleAutomations(request, response, segments, method) {
    if (segments.length === 1 && method === 'GET') {
      sendJson(response, 200, bridge.state?.automations ?? []);
      return;
    }
    if (segments.length === 1 && method === 'POST') {
      const body = await readJsonBody(request);
      sendJson(response, 200, await bridge.request('save', { name: body.name, definition: body.definition, expected_hash: body.expected_hash }));
      return;
    }
    if (segments.length === 2 && segments[1] === 'validate' && method === 'POST') {
      const body = await readJsonBody(request);
      sendJson(response, 200, await bridge.request('validate', { name: body.name, definition: body.definition }));
      return;
    }
    if (segments.length === 2 && method === 'GET') {
      sendJson(response, 200, await bridge.request('read', { name: segments[1] }));
      return;
    }
    if (segments.length === 2 && method === 'DELETE') {
      const body = await readJsonBody(request, true);
      sendJson(response, 200, await bridge.request('remove', { name: segments[1], expected_hash: body.expected_hash }));
      return;
    }
    if (segments.length === 3 && method === 'POST') {
      const name = segments[1];
      const action = segments[2];
      const body = await readJsonBody(request, true);
      if (action === 'enable' || action === 'disable') {
        // The hash the page rendered the row from, so the extension refuses a toggle that would
        // replace a version written since. Dropping it here was why Enable and Disable had no
        // stale-edit guard while Save and Remove did.
        sendJson(response, 200, await bridge.request(action, { name, expected_hash: body.expected_hash }));
        return;
      }
      if (action === 'test') {
        sendJson(response, 200, await bridge.request('test', { name, entity_state: body.entity_state }));
        return;
      }
      if (action === 'run') {
        sendJson(response, 200, await bridge.request('run', { name, honour_conditions: body.honour_conditions === true }));
        return;
      }
    }
    sendJson(response, 404, { error: 'unknown endpoint' });
  }

  /**
   * @param {http.IncomingMessage} request incoming request
   * @param {http.ServerResponse} response outgoing response
   * @param {string[]} segments path segments
   * @param {string} method HTTP method
   */
  async function handleDiscovery(request, response, segments, method) {
    if (segments.length === 1 && method === 'GET') {
      sendJson(response, 200, bridge.discovery());
      return;
    }
    if (segments.length === 2 && segments[1] === 'permit_join' && method === 'POST') {
      if (!bridge.connected) {
        sendJson(response, 409, { error: "The console isn't connected to the broker, so pairing can't be opened.", code: NOT_CONNECTED_CODE });
        return;
      }
      const body = await readJsonBody(request);
      // An explicit `null` is not "use the default": it is a client that said nothing usable.
      const time = body.time === undefined ? 240 : body.time;
      if (typeof time !== 'number' || !Number.isInteger(time) || time < 0 || time > 254) {
        sendJson(response, 400, { error: 'time must be an integer between 0 and 254 seconds' });
        return;
      }
      sendJson(response, 200, await bridge.permitJoin(time));
      return;
    }
    sendJson(response, 404, { error: 'unknown endpoint' });
  }

  /**
   * @param {http.IncomingMessage} request incoming request
   * @param {http.ServerResponse} response outgoing response
   * @param {string[]} segments path segments
   * @param {string} method HTTP method
   */
  async function handleScenes(request, response, segments, method) {
    if (segments.length === 1 && method === 'GET') {
      sendJson(response, 200, await bridge.request('scenes', {}));
      return;
    }
    if (segments.length === 1 && method === 'POST') {
      const body = await readJsonBody(request);
      sendJson(response, 200, await bridge.request('scene_save', { name: body.name, entries: body.entries }));
      return;
    }
    if (segments.length === 2 && method === 'DELETE') {
      sendJson(response, 200, await bridge.request('scene_remove', { name: segments[1] }));
      return;
    }
    if (segments.length === 3 && segments[2] === 'run' && method === 'POST') {
      sendJson(response, 200, await bridge.request('scene_run', { name: segments[1] }));
      return;
    }
    sendJson(response, 404, { error: 'unknown endpoint' });
  }

  // Every open stream, and the newest state and discovery body waiting for the coalescing window.
  // Both bodies are identical for every client, so they are serialised once and written only to the
  // clients whose last copy differs — an unchanged state costs zero bytes on the wire.
  const clients = new Set();
  const waiting = new Map();
  let coalesceTimer = null;
  let hubStarted = false;

  const frame = (type, text) => `event: ${type}\ndata: ${text}\n\n`;
  const digestOf = (text) => createHash('sha1').update(text).digest('base64');

  /**
   * Serialise one body and write it to every client that does not already hold exactly those bytes.
   *
   * @param {'state'|'discovery'} type event name
   * @param {unknown} body payload
   */
  function deliver(type, body) {
    const text = JSON.stringify(body);
    const digest = digestOf(text);
    for (const client of clients) {
      if (client.seen[type] === digest) continue;
      client.seen[type] = digest;
      client.response.write(frame(type, text));
    }
  }

  /**
   * Write one body to a single client and remember it as that client's copy.
   *
   * @param {{response: http.ServerResponse, seen: Record<string, string>}} client one open stream
   * @param {string} type event name
   * @param {unknown} body payload
   */
  function writeNow(client, type, body) {
    const text = JSON.stringify(body);
    client.seen[type] = digestOf(text);
    client.response.write(frame(type, text));
  }

  function flush() {
    coalesceTimer = null;
    const batch = [...waiting];
    waiting.clear();
    for (const [type, body] of batch) deliver(type, body);
  }

  /**
   * Hold one body until the window closes. A newer body for the same type replaces the held one, so
   * a burst of publishes costs one send and carries the last state of the burst.
   *
   * @param {'state'|'discovery'} type event name
   * @param {unknown} body payload
   */
  function schedule(type, body) {
    waiting.set(type, body);
    if (coalesceTimer === null) {
      coalesceTimer = setTimeout(flush, COALESCE_MS);
      coalesceTimer.unref?.();
    }
  }

  // Events are small and are what a person watches for, so they stay immediate; only the two whole
  // bodies are coalesced.
  const onState = (state) => schedule('state', state);
  const onDiscovery = (model) => schedule('discovery', model);
  const onEvent = (event) => {
    const text = JSON.stringify(event);
    for (const client of clients) client.response.write(frame('event', text));
  };
  const onConnection = (status) => {
    const text = JSON.stringify(status);
    for (const client of clients) client.response.write(frame('connection', text));
  };

  function startHub() {
    if (hubStarted) return;
    hubStarted = true;
    bridge.on('state', onState);
    bridge.on('discovery', onDiscovery);
    bridge.on('event', onEvent);
    bridge.on('connection', onConnection);
  }

  function stopHub() {
    if (!hubStarted) return;
    hubStarted = false;
    bridge.off('state', onState);
    bridge.off('discovery', onDiscovery);
    bridge.off('event', onEvent);
    bridge.off('connection', onConnection);
    if (coalesceTimer !== null) {
      clearTimeout(coalesceTimer);
      coalesceTimer = null;
    }
    waiting.clear();
  }

  /**
   * Server-sent events: the retained state on connect, then every state and event message.
   *
   * The connection frame is written first. It is the smallest frame and the one the shell needs to
   * stop saying "broker offline": writing it last meant a slow link showed the console as offline
   * for as long as the state body took to cross it, even though the broker had already answered.
   *
   * @param {http.IncomingMessage} request incoming request
   * @param {http.ServerResponse} response outgoing response
   */
  function openEventStream(request, response) {
    response.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const client = { response, seen: {} };
    writeNow(client, 'connection', { connected: bridge.connected });
    if (bridge.state) writeNow(client, 'state', bridge.state);
    writeNow(client, 'discovery', bridge.discovery());
    clients.add(client);
    startHub();

    const keepAlive = setInterval(() => response.write(': keep-alive\n\n'), 25000);
    keepAlive.unref?.();
    request.on('close', () => {
      clearInterval(keepAlive);
      clients.delete(client);
      if (clients.size === 0) stopHub();
    });
  }

  /**
   * @param {http.ServerResponse} response outgoing response
   * @param {string} pathname request path
   */
  function serveStatic(response, pathname) {
    const indexFile = path.join(distDir, 'index.html');
    if (!fs.existsSync(indexFile)) {
      sendText(response, 503, 'The frontend is not built. Run "npm run build" in gui/ and restart the service.');
      return;
    }
    const requested = pathname === '/' ? '/index.html' : pathname;
    const candidate = path.normalize(path.join(distDir, requested));
    const inside = candidate === distDir || candidate.startsWith(`${distDir}${path.sep}`);
    if (inside && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      sendFile(response, candidate, requested.startsWith(IMMUTABLE_ASSET_PREFIX));
      return;
    }
    if (path.extname(requested) !== '') {
      sendText(response, 404, 'Not found');
      return;
    }
    // Single-page app: every unknown path without an extension is the app shell.
    sendFile(response, indexFile);
  }

  return server;
}

/**
 * Whether an API call changes state: every non-GET route except `validate`, which only checks a
 * definition and writes nothing. The read routes (`state`, `history`, `health`, `ready`,
 * `automations`, `scenes`, `discovery`) are GET. Deciding on the method rather than a list of
 * names means a route added later is gated unless someone deliberately exempts it.
 *
 * @param {string} method HTTP method
 * @param {string[]} segments decoded path segments below /api
 * @returns {boolean} true when the call needs authorization
 */
function isMutation(method, segments) {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return false;
  return !(method === 'POST' && segments.length === 2 && segments[0] === 'automations' && segments[1] === 'validate');
}

/**
 * Whether a call is the one thing a run-only grant authorises: starting an automation or a scene.
 * Every other route, the two run routes aside, stays an administrator's.
 *
 * @param {string} method HTTP method
 * @param {string[]} segments decoded path segments below /api
 * @returns {boolean} true for `POST /api/automations/:name/run` and `POST /api/scenes/:name/run`
 */
function isRunRoute(method, segments) {
  if (method !== 'POST' || segments.length !== 3 || segments[2] !== 'run') return false;
  return segments[0] === 'automations' || segments[0] === 'scenes';
}

/**
 * @param {http.IncomingMessage} request incoming request
 * @returns {string} the peer's IP, with an IPv4-mapped IPv6 prefix removed
 */
function peerAddress(request) {
  return String(request.socket?.remoteAddress ?? '').replace(/^::ffff:/i, '');
}

/**
 * Compare an Authorization header with the token without leaking where they differ.
 *
 * @param {string|undefined} header the Authorization header
 * @param {string} token the configured token
 * @returns {boolean} true when the header is `Bearer <token>`
 */
function bearerMatches(header, token) {
  const match = typeof header === 'string' ? /^Bearer +(.+)$/i.exec(header.trim()) : null;
  if (!match) return false;
  const given = createHash('sha256').update(match[1]).digest();
  const expected = createHash('sha256').update(token).digest();
  return timingSafeEqual(given, expected);
}

/**
 * Whether a request target carries a segment the console cannot serve: a dot segment (also when it
 * arrives percent-encoded, which `new URL` would fold away), a control character, an unparseable
 * escape, or a run longer than any name.
 *
 * @param {string|undefined} target raw request target
 * @returns {boolean} true when the target is malformed
 */
function malformedPath(target) {
  const pathPart = String(target ?? '/').split('?')[0];
  for (const raw of pathPart.split('/')) {
    if (raw === '') continue;
    let segment;
    try {
      segment = decodeURIComponent(raw);
    } catch {
      return true;
    }
    if (segment === '.' || segment === '..') return true;
    if (segment.length > MAX_SEGMENT_LENGTH) return true;
    if (/[\u0000-\u001f\u007f]/.test(segment)) return true;
  }
  return false;
}

/**
 * The prefix a proxy announced, but only when the request looks like a proxy forwarded it.
 *
 * The header is honoured on its own in the two cases the README documents: no base path is
 * configured, so the header only affects routing; or the header names the base path the operator
 * configured, so it is the operator's own value rather than one a caller chose. A bare header that
 * names any other prefix is not evidence of anything and cannot skip the base-path guard — that
 * marker is what keeps F5 closed while the documented proxy keeps working.
 *
 * @param {http.IncomingHttpHeaders} headers request headers
 * @param {string} [configuredBasePath] the operator's configured prefix
 * @returns {string|undefined} the announced prefix, or `undefined` when the header is not trusted
 */
function trustedForwardedPrefix(headers, configuredBasePath = '') {
  const announced = headers['x-forwarded-prefix'];
  if (typeof announced !== 'string' || announced.trim() === '') return undefined;
  const forwarded = PROXY_MARKERS.some((name) => {
    const value = headers[name];
    if (typeof value === 'string') return value.trim() !== '';
    return Array.isArray(value) && value.length > 0;
  });
  if (forwarded) return announced;
  const configured = normalizeBasePath(configuredBasePath);
  if (configured === '') return announced;
  return normalizeBasePath(announced) === configured ? announced : undefined;
}

/**
 * @param {http.ServerResponse} response outgoing response
 * @param {http.IncomingMessage} request incoming request
 */
function setCommonHeaders(response, request) {
  response.setHeader('content-security-policy', CONTENT_SECURITY_POLICY);
  response.setHeader('x-content-type-options', 'nosniff');
  response.setHeader('referrer-policy', 'no-referrer');
  response.setHeader('x-frame-options', 'SAMEORIGIN');
  response.setHeader('cache-control', 'no-store');
  void request;
}

/**
 * @param {http.ServerResponse} response outgoing response
 * @param {number} status HTTP status
 * @param {unknown} body JSON body
 */
function sendJson(response, status, body) {
  const payload = JSON.stringify(body ?? null);
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(payload) });
  response.end(payload);
}

/**
 * @param {http.ServerResponse} response outgoing response
 * @param {number} status HTTP status
 * @param {string} text body
 */
function sendText(response, status, text) {
  response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
  response.end(text);
}

/**
 * @param {http.ServerResponse} response outgoing response
 * @param {string} file absolute path inside the build directory
 * @param {boolean} [immutable] whether the file is a content-hashed asset
 */
function sendFile(response, file, immutable = false) {
  const type = CONTENT_TYPES[path.extname(file)] ?? 'application/octet-stream';
  const body = fs.readFileSync(file);
  const headers = { 'content-type': type, 'content-length': body.length };
  if (immutable) headers['cache-control'] = IMMUTABLE_ASSET_CACHE_CONTROL;
  response.writeHead(200, headers);
  response.end(body);
}

// A refusal the extension sends because the request was wrong, not because the gateway failed. The
// wire carries the sentence and no code, so the sentence is what the status is decided on. Each
// pattern is anchored so a message that merely mentions one of these words is not misread.
const CLIENT_MISTAKES = [
  { pattern: /^name is required$/, status: 400 },
  { pattern: /^definition must be an object$/, status: 400 },
  { pattern: /^definition or a known name is required$/, status: 400 },
  { pattern: /^request payload must be a JSON object$/, status: 400 },
  { pattern: /^validation failed: /, status: 400 },
  { pattern: /^unknown op /, status: 400 },
  // The rest of the engine's `invalid_definition` sentences. The wire carries the sentence and no
  // code, so the shapes the engine can use are named here: a scene or entry the caller wrote and the
  // engine refused is the caller's mistake, not a bad gateway.
  { pattern: /^entries must be a non-empty array$/, status: 400 },
  { pattern: /^entry \d+ /, status: 400 },
  { pattern: /^scene inclusion cycle /, status: 400 },
  // The definition moved between the read and the write: the caller's copy is stale, not the
  // gateway broken. The console's own conflict path reads this sentence and offers both recoveries.
  { pattern: /^definition changed since it was read$/, status: 409 },
  // A name the console asked about is not there. A missing automation is a 404, not a 502.
  { pattern: /^unknown automation /, status: 404 },
];

/**
 * @param {unknown} error error thrown while answering
 * @returns {number|undefined} the status a refusal names, or `undefined` for a bridge fault
 */
function refusalStatus(error) {
  if (!error || typeof error !== 'object' || !('op' in error) || error.op === undefined) return undefined;
  const message = error instanceof Error ? error.message : String(error);
  return CLIENT_MISTAKES.find(({ pattern }) => pattern.test(message))?.status;
}

/**
 * @param {unknown} error error thrown while answering
 * @param {http.ServerResponse} response outgoing response
 */
function sendBridgeError(response, error) {
  const message = error instanceof Error ? error.message : String(error);
  const body = { error: message };
  // Only the code this service owns is forwarded: an MQTT error carries a `code` of its own (an
  // `ECONNREFUSED`, say), and that is not a code the console is meant to read.
  if (error && typeof error === 'object' && error.code === NOT_CONNECTED_CODE) body.code = NOT_CONNECTED_CODE;
  if (error && typeof error === 'object' && 'data' in error && error.data !== undefined) body.details = error.data;
  let status = 502;
  if (error && typeof error === 'object' && 'timeout' in error && error.timeout) status = 504;
  if (error instanceof BadRequestError) status = 400;
  else status = refusalStatus(error) ?? status;
  sendJson(response, status, body);
}

/**
 * Read and parse a JSON body. An empty body is allowed and yields `{}`.
 *
 * @param {http.IncomingMessage} request incoming request
 * @param {boolean} [allowEmpty] whether an empty body is acceptable
 * @returns {Promise<Record<string, unknown>>} parsed body
 */
function readJsonBody(request, allowEmpty = false) {
  return new Promise((resolve, reject) => {
    // A body is only ever JSON here. A form-encoded or plain-text post is a client mistake, and
    // refusing it early keeps a stray browser form from reaching the bridge at all.
    const type = String(request.headers['content-type'] ?? '')
      .split(';')[0]
      .trim()
      .toLowerCase();
    if (type !== '' && type !== 'application/json') {
      request.resume();
      reject(new BadRequestError('content-type must be application/json'));
      return;
    }
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new BadRequestError('request body too large'));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8').trim();
      if (text.length === 0) {
        if (allowEmpty) resolve({});
        else reject(new BadRequestError('request body is required'));
        return;
      }
      if (type !== 'application/json') {
        reject(new BadRequestError('content-type must be application/json'));
        return;
      }
      try {
        const parsed = JSON.parse(text);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new BadRequestError('request body must be a JSON object'));
          return;
        }
        resolve(parsed);
      } catch (error) {
        reject(new BadRequestError(`request body is not valid JSON: ${error.message}`));
      }
    });
    request.on('error', reject);
  });
}
