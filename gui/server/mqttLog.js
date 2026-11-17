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
