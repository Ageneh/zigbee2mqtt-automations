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

/**
 * What a control says when the server answered without a refusal sentence of its own.
 *
 * It is the server's own sentence, verbatim, so a person who meets the fallback and a person who
 * meets the server's refusal read the same words. `authorization.test.js` asserts the two never
 * drift apart.
 */
export const REMOVE_REFUSAL =
  'You cannot change anything from this console — open it from the Home Assistant sidebar as an administrator.';

/**
 * The sentence a control that changes something shows instead of acting, for this caller.
 *
 * `canMutate` is `undefined` when the console never got an answer, and an unanswered question is
 * not a refusal: it must not take a working control away from an administrator. Only an explicit
 * `false` refuses.
 *
 * @param {{canMutate?: boolean, refusal?: string}} [capabilities] what the console learned about this caller
 * @returns {string|undefined} the refusal to show, or `undefined` when the caller may act
 */
export function mutationRefusal({ canMutate, refusal } = {}) {
  if (canMutate !== false) return undefined;
  return typeof refusal === 'string' && refusal.trim() !== '' ? refusal : REMOVE_REFUSAL;
}

/**
 * The sentence a Run control shows instead of acting, for this caller.
 *
 * Run is the one change a handed-over link may make, so it is gated on `canRun` rather than on
 * `canMutate`. A server that predates `canRun` answered without it, and the mutation gate is then
 * the only answer there is.
 *
 * @param {{canRun?: boolean, canMutate?: boolean, refusal?: string}} [capabilities] what the console learned about this caller
 * @returns {string|undefined} the refusal to show, or `undefined` when the caller may run
 */
export function runRefusal({ canRun, canMutate, refusal } = {}) {
  if (canRun === true) return undefined;
  if (canRun === false) return typeof refusal === 'string' && refusal.trim() !== '' ? refusal : REMOVE_REFUSAL;
  return mutationRefusal({ canMutate, refusal });
}

/**
 * The statement a run-only console shows before any control is pressed.
 *
 * A link that can only run says so up front, so nobody presses Edit or Remove to learn that. The
 * bare address gets no statement: it keeps its press-time refusal, exactly as before.
 *
 * @param {{runOnly?: boolean}} [capabilities] what the console learned about this caller
 * @returns {string|undefined} the up-front sentence, or `undefined` when the console is not run-only
 */
export function viewOnlyNotice(capabilities = {}) {
  if (capabilities?.runOnly !== true) return undefined;
  return 'View only. This link can run automations and scenes; it cannot edit, create, delete, enable, disable, pair or save.';
}

/**
 * What pressing Remove does for this caller.
 *
 * @param {{canMutate?: boolean, refusal?: string}} [capabilities] what the console learned about this caller
 * @returns {{refuse: boolean, sentence?: string}} whether to refuse the dialog, and what to say
 */
export function decideRemove({ canMutate, refusal } = {}) {
  const sentence = mutationRefusal({ canMutate, refusal });
  return sentence === undefined ? { refuse: false } : { refuse: true, sentence };
}

/**
 * What pressing Remove offers: the confirmation dialog, or the refusal in its place.
 *
 * The refusal is what the page shows beside the button, so no dialog opens and nothing destructive
 * is offered. A caller who may mutate gets the dialog, unchanged.
 *
 * @param {{canMutate?: boolean, refusal?: string, name?: string}} [target] what the console learned
 *   about this caller, the server's refusal sentence, and the automation's name
 * @returns {{refusal?: string, confirmation?: {title: string, body: string}}} one or the other
 */
export function removeRequest({ canMutate, refusal, name } = {}) {
  const decision = decideRemove({ canMutate, refusal });
  if (decision.refuse) return { refusal: decision.sentence };
  return {
    confirmation: {
      title: `Remove “${name}”?`,
      body: 'This removes the automation from automations.yaml. It stops running immediately and cannot be undone.',
    },
  };
}
