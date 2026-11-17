// A broker outage can arrive as an Error whose message is empty, and an empty log line tells an
// operator nothing. This is the one place that turns such an error into a sentence.

export const BROKER_ERROR_FALLBACK = 'the broker closed or refused the connection without a message';

/**
 * @param {unknown} error error the bridge reported
 * @returns {string} a line an operator can act on
 */
export function describeMqttError(error) {
  const message = error instanceof Error ? error.message : String(error ?? '');
  return message.trim() === '' ? BROKER_ERROR_FALLBACK : message;
}

/**
 * Describe the configured broker URL for a log line. The URL may carry a password in its userinfo
 * (`mqtt://user:pass@host`), and the service log is kept by the Supervisor, so the credential never
 * reaches it: only the protocol and host, plus whether a username is present.
 *
 * @param {unknown} url configured broker URL
 * @returns {string} a line an operator can read, with no credential in it
 */
export function describeMqttUrl(url) {
  const raw = String(url ?? '');
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    // The raw string is not echoed: it may be the very thing carrying the password.
    return 'an unparseable broker URL';
  }
  const user = parsed.username === '' ? 'no username' : 'a username';
  return `${parsed.protocol}//${parsed.host}, ${user}`;
}
