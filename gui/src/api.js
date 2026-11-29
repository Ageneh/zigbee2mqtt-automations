// Every request is relative to the page, so the console works behind any path prefix without a
// build-time base URL.
const base = new URL('./', document.baseURI);

// A handed-over link carries its run-only grant in the query string. It is read once and sent as a
// header on every API call, so the page never puts it in a URL the server logs and no error carries
// it. An event stream cannot carry a header, but every event it delivers is a read.
//
// The token is removed from the address bar and the history entry as soon as it is read: a link
// forwarded on, bookmarked or screenshotted must not carry the grant it was given. The path and the
// hash stay, so a reload opens the same page.
const grant = (() => {
  if (typeof window === 'undefined') return undefined;
  try {
    const address = new URL(window.location.href);
    const token = address.searchParams.get('grant');
    if (token === null) return undefined;
    address.searchParams.delete('grant');
    window.history?.replaceState?.(null, '', `${address.pathname}${address.search}${address.hash}`);
    return token;
  } catch {
    return undefined;
  }
})();

// A refusal can tell the console its grant died while the page was open. The shell registers one
// listener and re-asks what it may do, so the banner and the controls correct themselves at the
// first refused press instead of at the next reconnect.
let grantExpiredListener;
export function onGrantExpired(listener) {
  grantExpiredListener = listener;
}

/**
 * @param {string} path path below the app root
 * @param {RequestInit} [options] fetch options
 * @returns {Promise<unknown>} parsed JSON body
 */
async function call(path, options = {}) {
  const headers = { 'content-type': 'application/json' };
  if (grant) headers['x-z2m-grant'] = grant;
  const response = await fetch(new URL(path, base), {
    headers,
    ...options,
  });
  const text = await response.text();
  const body = text.length > 0 ? JSON.parse(text) : null;
  if (!response.ok) {
    const error = new Error(body?.error ?? `request failed with ${response.status}`);
    error.status = response.status;
    // The stable machine code a refusal carries, when it carries one. The shell clears a banner by
    // this code, never by the sentence, so a reconnect can only end the condition it names.
    error.code = body?.code;
    error.details = body?.details;
    if (error.code === 'grant_expired') grantExpiredListener?.();
    throw error;
  }
  return body;
}

const encode = encodeURIComponent;

export const api = {
  health: () => call('api/health'),
  state: () => call('api/state'),
  // What this browser may change. The console asks when it loads and again after every reconnect,
  // so a control that would be refused can say so where it sits rather than opening a dialog whose
  // only ending is the refusal. Nothing is remembered across a page load: a token can be set or
  // removed while the console is open, and the add-on can restart.
  capabilities: () => call('api/capabilities'),
  // A run-only grant to hand over. The answer carries the token once; the console builds the link
  // from it and never asks for it again.
  createGrant: () => call('api/grants', { method: 'POST', body: '{}' }),
  // Take a grant back before it expires. The id came with the creation answer; the token is never
  // needed here.
  revokeGrant: (id) => call(`api/grants/${encode(id)}`, { method: 'DELETE' }),
  list: () => call('api/automations'),
  read: (name) => call(`api/automations/${encode(name)}`),
  save: (name, definition, expectedHash) =>
    call('api/automations', { method: 'POST', body: JSON.stringify({ name, definition, expected_hash: expectedHash }) }),
  validate: (definition, name) => call('api/automations/validate', { method: 'POST', body: JSON.stringify({ name, definition }) }),
  remove: (name, expectedHash) =>
    call(`api/automations/${encode(name)}`, { method: 'DELETE', body: JSON.stringify({ expected_hash: expectedHash }) }),
  // The hash is the version the caller rendered from; the extension refuses a toggle under a hash
  // that no longer matches, the way Save and Remove already do. A caller with no hash sends none and
  // keeps the old behaviour.
  enable: (name, expectedHash) =>
    call(`api/automations/${encode(name)}/enable`, { method: 'POST', body: JSON.stringify({ expected_hash: expectedHash }) }),
  disable: (name, expectedHash) =>
    call(`api/automations/${encode(name)}/disable`, { method: 'POST', body: JSON.stringify({ expected_hash: expectedHash }) }),
  test: (name, entityState) =>
    call(`api/automations/${encode(name)}/test`, { method: 'POST', body: JSON.stringify({ entity_state: entityState }) }),
  run: (name, honourConditions) =>
    call(`api/automations/${encode(name)}/run`, { method: 'POST', body: JSON.stringify({ honour_conditions: honourConditions }) }),
  history: (name, limit = 50) => {
    const query = new URLSearchParams({ limit: String(limit) });
    if (name) query.set('name', name);
    return call(`api/history?${query.toString()}`);
  },
  scenes: () => call('api/scenes'),
  sceneSave: (name, entries) => call('api/scenes', { method: 'POST', body: JSON.stringify({ name, entries }) }),
  sceneRemove: (name) => call(`api/scenes/${encode(name)}`, { method: 'DELETE' }),
  sceneRun: (name) => call(`api/scenes/${encode(name)}/run`, { method: 'POST', body: '{}' }),
  reload: () => call('api/reload', { method: 'POST', body: '{}' }),
  discovery: () => call('api/discovery'),
  permitJoin: (time) => call('api/discovery/permit_join', { method: 'POST', body: JSON.stringify({ time }) }),
};

/**
 * Follow the backend's event stream.
 *
 * @param {{onState?: (state: unknown) => void, onEvent?: (event: unknown) => void, onDiscovery?: (model: unknown) => void, onConnection?: (status: {connected: boolean}) => void, onError?: (error: Event) => void, onOpen?: () => void}} handlers callbacks
 * @returns {EventSource} the stream, so the caller can close it
 */
export function subscribe({ onState, onEvent, onDiscovery, onConnection, onError, onOpen }) {
  const source = new EventSource(new URL('api/events', base));
  if (onState) source.addEventListener('state', (message) => onState(JSON.parse(message.data)));
  if (onEvent) source.addEventListener('event', (message) => onEvent(JSON.parse(message.data)));
  if (onDiscovery) source.addEventListener('discovery', (message) => onDiscovery(JSON.parse(message.data)));
  if (onConnection) source.addEventListener('connection', (message) => onConnection(JSON.parse(message.data)));
  if (onError) source.addEventListener('error', onError);
  // Fires on every successful open, including the ones this module's caller re-opened itself. It is
  // how the shell learns that a stream it lost is back, rather than guessing from a first frame.
  if (onOpen) source.addEventListener('open', onOpen);
  return source;
}
