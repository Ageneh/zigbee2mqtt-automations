import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { takeFocus, trapTab } from '../src/dialogFocus.js';

// A dialog is modal only if focus moves into it. A `keydown` handler bound on the dialog never sees
// Escape while focus still sits on the button that opened it, so these are the assertions the
// confirmation dialogs were missing.

/**
 * @param {string} name label for the fake control
 * @param {{activeElement?: unknown}} doc the fake document this control focuses itself in
 * @returns {{name: string, focus: () => void}} a control that records that it took focus
 */
function control(name, doc) {
  return {
    name,
    focus() {
      doc.activeElement = this;
    },
  };
}

/**
 * @param {Array<{name: string, focus: () => void}>} controls the dialog's focusable elements
 * @returns {object} a dialog element with the two queries the module uses
 */
function fakeDialog(controls) {
  return {
    querySelector: () => controls[0] ?? null,
    querySelectorAll: () => controls,
  };
}

describe('takeFocus', () => {
  it('moves focus from the opening button into the dialog', () => {
    const doc = {};
    const opener = control('opener', doc);
    const cancel = control('cancel', doc);
    doc.activeElement = opener;

    takeFocus(fakeDialog([cancel]), doc);

    assert.equal(doc.activeElement, cancel);
  });

  it('puts focus back on the button that opened the dialog when it closes', () => {
    const doc = {};
    const opener = control('opener', doc);
    const cancel = control('cancel', doc);
    doc.activeElement = opener;

    const handle = takeFocus(fakeDialog([cancel]), doc);
    handle.restore();

    assert.equal(doc.activeElement, opener);
  });

  it('does nothing when the dialog holds no control', () => {
    const doc = {};
    const opener = control('opener', doc);
    doc.activeElement = opener;

    takeFocus(fakeDialog([]), doc);

    assert.equal(doc.activeElement, opener);
  });
});

describe('trapTab', () => {
  it('wraps Tab from the last control back to the first', () => {
    const doc = {};
    const first = control('cancel', doc);
    const last = control('remove', doc);
    doc.activeElement = last;
    let prevented = false;

    const moved = trapTab({ shiftKey: false, preventDefault: () => (prevented = true) }, fakeDialog([first, last]), doc);

    assert.equal(moved, true);
    assert.equal(prevented, true);
    assert.equal(doc.activeElement, first);
  });

  it('wraps Shift+Tab from the first control to the last', () => {
    const doc = {};
    const first = control('cancel', doc);
    const last = control('remove', doc);
    doc.activeElement = first;

    trapTab({ shiftKey: true, preventDefault: () => {} }, fakeDialog([first, last]), doc);

    assert.equal(doc.activeElement, last);
  });

  it('leaves focus alone in the middle of the dialog', () => {
    const doc = {};
    const first = control('cancel', doc);
    const middle = control('middle', doc);
    const last = control('remove', doc);
    doc.activeElement = middle;

    const moved = trapTab({ shiftKey: false, preventDefault: () => {} }, fakeDialog([first, middle, last]), doc);

    assert.equal(moved, false);
    assert.equal(doc.activeElement, middle);
  });
});
