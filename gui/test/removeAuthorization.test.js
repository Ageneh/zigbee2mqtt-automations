import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decideRemove, removeRequest, REMOVE_REFUSAL } from '../src/authorization.js';

// Removing an automation or a scene is a destructive action the server refuses to anyone who is not
// a Home Assistant administrator. The console asks the server what this caller may do, and a Remove
// button reads that answer before it opens its confirmation: offering the dialog first and refusing
// after the confirmation spends the person's trust in the dialog.

const SERVER_SENTENCE = 'You cannot change anything from this console. Open it from the Home Assistant sidebar as an administrator, and try again.';

describe('a caller who may not remove is refused before any confirmation', () => {
  it('decides to refuse, and says so in the server’s own words', () => {
    assert.deepEqual(decideRemove({ canMutate: false, refusal: SERVER_SENTENCE }), { refuse: true, sentence: SERVER_SENTENCE });
  });

  it('falls back to a sentence of its own when the server sent none', () => {
    // An older console build, or a route that answered without the sentence: the refusal must still
    // be a sentence rather than an empty box.
    assert.deepEqual(decideRemove({ canMutate: false }), { refuse: true, sentence: REMOVE_REFUSAL });
    assert.deepEqual(decideRemove({ canMutate: false, refusal: '   ' }), { refuse: true, sentence: REMOVE_REFUSAL });
  });
});

describe('an answered or unanswered yes still offers the dialog', () => {
  it('offers it to a caller who may remove', () => {
    assert.deepEqual(decideRemove({ canMutate: true, refusal: SERVER_SENTENCE }), { refuse: false });
  });

  it('offers it when the console never got an answer', () => {
    // An unanswered question is not a refusal: a console that could not read its own rights must
    // not take the control away from an administrator. The server refuses the request as it always
    // did.
    assert.deepEqual(decideRemove({ canMutate: undefined }), { refuse: false });
    assert.deepEqual(decideRemove(), { refuse: false });
  });
});

describe('pressing Remove offers the refusal in place of the confirmation', () => {
  it('refuses a caller who may not remove, and offers no dialog at all', () => {
    const request = removeRequest({ canMutate: false, refusal: SERVER_SENTENCE, name: 'evening' });
    assert.equal(request.refusal, SERVER_SENTENCE);
    assert.equal(request.confirmation, undefined, 'nothing destructive is offered');
  });

  it('falls back to its own sentence when the server sent none', () => {
    assert.equal(removeRequest({ canMutate: false, name: 'evening' }).refusal, REMOVE_REFUSAL);
  });

  it('offers the dialog, unchanged, to a caller who may remove', () => {
    // The positive control: the dialog a caller who may mutate already saw must not move.
    const request = removeRequest({ canMutate: true, refusal: SERVER_SENTENCE, name: 'evening' });
    assert.equal(request.refusal, undefined);
    assert.equal(request.confirmation.title, 'Remove “evening”?');
    assert.match(request.confirmation.body, /cannot be undone/);
  });

  it('offers the dialog when the console never got an answer', () => {
    assert.match(removeRequest({ name: 'evening' }).confirmation.title, /Remove “evening”\?/);
  });
});
