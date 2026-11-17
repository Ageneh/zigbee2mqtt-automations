// Whether a control that changes something may be offered at all.
//
// The server refuses every mutation that is not an administrator's. The console asks it once, when
// it loads, what this browser may do (`GET /api/session`), and the answer carries the server's own
// refusal sentence. A destructive control reads that answer before it opens its dialog, so a caller
// who cannot complete the action reads the refusal where they pressed instead of confirming a
// removal that was never going to happen.

/**
 * What a control says to a caller who may not change anything. It names both ways in, so the person
 * reading it knows what to do rather than only that they were refused.
 */
export const REMOVE_REFUSAL =
  'You cannot change anything from this console. Open it from the Home Assistant sidebar as an administrator, or with the token the console was configured with, and try again.';

/**
 * The refusal to show in place of a confirmation dialog, or `undefined` when the dialog should open.
 *
 * `canMutate` is `undefined` when the console never got an answer, and an unanswered question is
 * not a refusal: it must not take a working control away from an administrator.
 *
 * @param {{canMutate?: boolean}} [capabilities] what the console learned about this caller
 * @returns {string|undefined} the sentence to show where the person pressed
 */
export function removeRefusalFor({ canMutate } = {}) {
  return canMutate === false ? REMOVE_REFUSAL : undefined;
}
