// Whether a control that changes something may be offered at all.
//
// The server refuses every mutation that is not an administrator's. The console asks it what this
// browser may do (`GET /api/capabilities`) when it loads and again after every reconnect, and the
// answer carries both the verdict and the sentence to show. A destructive control reads that answer
// before it opens its dialog, so a caller who cannot complete the action reads the refusal where
// they pressed instead of confirming a removal that was never going to happen.
//
// The sentence is the server's, so the refusal a person reads before pressing and the one a refused
// request would send are written in one place. `REMOVE_REFUSAL` is only the fallback for a server
// that answered without one, which an older build does.

/** What a control says when the server answered without a refusal sentence of its own. */
export const REMOVE_REFUSAL = 'You cannot change anything from this console.';

/**
 * What pressing Remove does for this caller.
 *
 * `canMutate` is `undefined` when the console never got an answer, and an unanswered question is
 * not a refusal: it must not take a working control away from an administrator. Only an explicit
 * `false` refuses.
 *
 * @param {{canMutate?: boolean, refusal?: string}} [capabilities] what the console learned about this caller
 * @returns {{refuse: boolean, sentence?: string}} whether to refuse the dialog, and what to say
 */
export function decideRemove({ canMutate, refusal } = {}) {
  if (canMutate !== false) return { refuse: false };
  const sentence = typeof refusal === 'string' && refusal.trim() !== '' ? refusal : REMOVE_REFUSAL;
  return { refuse: true, sentence };
}
