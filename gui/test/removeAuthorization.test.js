import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { REMOVE_REFUSAL, removeRefusalFor } from '../src/authorization.js';

// Removing an automation or a scene is a destructive action the server refuses to anyone who is not
// a Home Assistant administrator. The console asks the server what this caller may do, and a Remove
// button reads that answer before it opens its confirmation: offering the dialog first and refusing
// after the confirmation spends the person's trust in the dialog.

describe('a caller who may not remove is refused before any confirmation', () => {
  it('returns the refusal sentence instead of opening the dialog', () => {
    assert.equal(removeRefusalFor({ canMutate: false }), REMOVE_REFUSAL);
  });

  it('names both ways in, so the person reading it knows what to do', () => {
    assert.match(REMOVE_REFUSAL, /Home Assistant sidebar as an administrator/);
    assert.match(REMOVE_REFUSAL, /token the console was configured with/);
  });
});

describe('an answered or unanswered yes still offers the dialog', () => {
  it('opens the dialog for a caller who may remove', () => {
    assert.equal(removeRefusalFor({ canMutate: true }), undefined);
  });

  it('opens it when the console never got an answer', () => {
    // An unanswered question is not a refusal: a console that could not read its own rights must
    // not take the control away from an administrator. The server refuses the request as it always
    // did.
    assert.equal(removeRefusalFor({ canMutate: undefined }), undefined);
    assert.equal(removeRefusalFor(), undefined);
  });
});
