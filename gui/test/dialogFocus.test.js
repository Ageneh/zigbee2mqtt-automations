import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { nextTick, ref } from 'vue';
import { enterDialog, escapeIntent, keepFocusAcrossBusy, setBackgroundInert, takeFocus, trapTab } from '../src/dialogFocus.js';

// A dialog is modal only if focus moves into it. A `keydown` handler bound on the dialog never sees
// Escape while focus still sits on the button that opened it, so these are the assertions the
// confirmation dialogs were missing.

/**
 * @param {string} name label for the fake control
 * @param {{activeElement?: unknown}} doc the fake document this control focuses itself in
 * @param {Record<string, unknown>} [traits] extra element shape: disabled, hidden, rects
 * @returns {object} a control that records that it took focus
 */
function control(name, doc, traits = {}) {
  const element = {
    name,
    focus() {
      // `inert` makes a node unfocusable in a browser; the fake has to refuse it too, or the
      // restore-order test would pass whatever the order.
      if (this.inert === true) return;
      doc.activeElement = this;
    },
    ...traits,
  };
  return element;
}

/**
 * @param {Array<object>} controls the dialog's focusable elements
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

  it('skips a disabled first control, which is the editor in edit mode', () => {
    const doc = {};
    const opener = control('opener', doc);
    const name = control('name', doc, { disabled: true });
    const save = control('save', doc);
    doc.activeElement = opener;

    takeFocus(fakeDialog([name, save]), doc);

    assert.equal(doc.activeElement, save);
  });

  it('does nothing when the dialog holds no control', () => {
    const doc = {};
    const opener = control('opener', doc);
    doc.activeElement = opener;

    takeFocus(fakeDialog([]), doc);

    assert.equal(doc.activeElement, opener);
  });

  it('restores to an opener the document no longer holds, when one is passed', () => {
    // The editor's Edit button is disabled while its read runs, and a disabled control cannot hold
    // focus: by the time the dialog mounts, the document's active element is `<body>`. The page
    // remembers the button before that happens and hands it over.
    const doc = {};
    const editButton = control('edit', doc);
    const body = control('body', doc);
    const cancel = control('cancel', doc);
    doc.activeElement = body;

    const handle = takeFocus(fakeDialog([cancel]), doc, editButton);
    assert.equal(doc.activeElement, cancel);
    handle.restore();

    assert.equal(doc.activeElement, editButton);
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

  it('wraps both ways when the first control is disabled', () => {
    const doc = {};
    const name = control('name', doc, { disabled: true });
    const first = control('run once', doc);
    const last = control('save', doc);
    const dialog = fakeDialog([name, first, last]);

    doc.activeElement = last;
    trapTab({ shiftKey: false, preventDefault: () => {} }, dialog, doc);
    assert.equal(doc.activeElement, first);

    doc.activeElement = first;
    trapTab({ shiftKey: true, preventDefault: () => {} }, dialog, doc);
    assert.equal(doc.activeElement, last);
  });

  it('skips hidden and zero-size controls', () => {
    const doc = {};
    const hidden = control('hidden', doc, { hidden: true });
    const collapsed = control('collapsed', doc, { getClientRects: () => [] });
    const only = control('only', doc);
    doc.activeElement = only;

    // One real stop: both directions wrap onto it rather than onto a node Tab cannot reach.
    trapTab({ shiftKey: false, preventDefault: () => {} }, fakeDialog([hidden, collapsed, only]), doc);
    assert.equal(doc.activeElement, only);
  });

  it('sends Tab from the dialog container to the first enabled control', () => {
    const doc = {};
    const dialog = fakeDialog([control('name', doc, { disabled: true }), control('run once', doc), control('save', doc)]);
    doc.activeElement = dialog;

    const moved = trapTab({ shiftKey: false, preventDefault: () => {} }, dialog, doc);

    assert.equal(moved, true);
    assert.equal(doc.activeElement.name, 'run once');
  });

  it('sends Shift+Tab from the dialog container to the last control', () => {
    const doc = {};
    const dialog = fakeDialog([control('run once', doc), control('save', doc)]);
    doc.activeElement = dialog;

    trapTab({ shiftKey: true, preventDefault: () => {} }, dialog, doc);

    assert.equal(doc.activeElement.name, 'save');
  });
});

describe('setBackgroundInert', () => {
  /**
   * A document shaped like the console: the page content and the scrim are siblings inside a
   * section, and that section sits beside a header inside body.
   *
   * @returns {{doc: object, page: object, scrim: object, dialog: object, header: object}} the tree
   */
  function tree() {
    const doc = {};
    const page = control('page', doc);
    const dialog = control('dialog', doc);
    const scrim = { children: [dialog] };
    dialog.parentElement = scrim;
    const section = { children: [page, scrim] };
    page.parentElement = section;
    scrim.parentElement = section;
    const header = control('header', doc);
    const body = { children: [header, section] };
    header.parentElement = body;
    section.parentElement = body;
    doc.body = body;
    return { doc, page, scrim, dialog, header };
  }

  it('marks every sibling of the ancestor chain, and nothing on the dialog path', () => {
    const { doc, page, dialog, header } = tree();

    setBackgroundInert(dialog, doc);

    assert.equal(page.inert, true);
    assert.equal(header.inert, true);
    assert.equal(dialog.inert, undefined);
  });

  it('clears exactly what it set, and leaves pre-existing inert alone', () => {
    const { doc, page, dialog, header } = tree();
    header.inert = true;

    const handle = setBackgroundInert(dialog, doc);
    assert.equal(page.inert, true);
    assert.equal(header.inert, true);

    handle.restore();
    assert.equal(page.inert, false);
    assert.equal(header.inert, true, 'an inert node the helper did not set must stay inert');
  });
});

describe('enterDialog', () => {
  it('clears the background before restoring focus, so the opener can take it', () => {
    const doc = {};
    const opener = control('opener', doc);
    const cancel = control('cancel', doc);
    const scrim = { children: [fakeDialog([cancel])] };
    const dialog = scrim.children[0];
    dialog.parentElement = scrim;
    const page = { children: [opener, scrim] };
    opener.parentElement = page;
    scrim.parentElement = page;
    doc.body = { children: [page] };
    page.parentElement = doc.body;
    doc.activeElement = opener;

    const handle = enterDialog(dialog, doc);
    assert.equal(opener.inert, true);
    assert.equal(doc.activeElement, cancel);

    handle.restore();
    assert.equal(opener.inert, false);
    assert.equal(doc.activeElement, opener, 'focus must come back to the opener, not to <body>');
  });
});

describe('keepFocusAcrossBusy', () => {
  /**
   * A document whose focus is where the test puts it, and a body to fall back to.
   *
   * @returns {object} the fake document
   */
  function fakeDoc() {
    const doc = { body: { name: 'body' } };
    doc.activeElement = doc.body;
    return doc;
  }

  it('puts focus back on the control that disabled itself', async () => {
    const doc = fakeDoc();
    const disable = control('disable', doc);
    doc.activeElement = disable;
    const busy = ref(false);
    keepFocusAcrossBusy(busy, doc);

    busy.value = true;
    await nextTick();
    // A disabled element cannot hold focus: the browser drops it on the body.
    doc.activeElement = doc.body;
    busy.value = false;
    await nextTick();
    await nextTick();

    assert.equal(doc.activeElement, disable, 'the keyboard was left at the top of the page');
  });

  it('leaves the keyboard alone when the person moved on while the request ran', async () => {
    const doc = fakeDoc();
    const disable = control('disable', doc);
    const elsewhere = control('elsewhere', doc);
    doc.activeElement = disable;
    const busy = ref(false);
    keepFocusAcrossBusy(busy, doc);

    busy.value = true;
    await nextTick();
    elsewhere.focus();
    busy.value = false;
    await nextTick();
    await nextTick();

    assert.equal(doc.activeElement, elsewhere, 'focus was pulled back off the control the person chose');
  });

  it('restores nothing when it never saw the control that started the request', async () => {
    const doc = fakeDoc();
    const button = control('button', doc);
    const busy = ref(true);
    keepFocusAcrossBusy(busy, doc);

    busy.value = false;
    await nextTick();
    await nextTick();

    assert.equal(doc.activeElement, doc.body, 'a control was focused without ever having been held');
    assert.notEqual(doc.activeElement, button);
  });
});

describe('escapeIntent', () => {
  it('closes a clean dialog straight away', () => {
    assert.equal(escapeIntent(false), 'close');
  });

  it('asks before discarding unsaved work', () => {
    assert.equal(escapeIntent(true), 'confirm');
  });
});

// W2-4: the helper only works where a component calls it. The shell already did for Reload; the
// row toggle and the detail page's Test and Run disabled their own buttons without it, so focus
// fell to `<body>`. These read the two components the way the stylesheet tests read styles.css.
describe('busy controls keep the keyboard', () => {
  const list = readFileSync(new URL('../src/components/AutomationList.vue', import.meta.url), 'utf8');
  const detail = readFileSync(new URL('../src/components/AutomationDetail.vue', import.meta.url), 'utf8');

  it('watches the row toggle busy flag in the list', () => {
    assert.match(list, /keepFocusAcrossBusy\(computed\(\(\) => Object\.keys\(busy\)\.length > 0\)\)/);
  });

  it('watches the detail page busy flag, which Test, Run and Duplicate share', () => {
    assert.match(detail, /keepFocusAcrossBusy\(busy\)/);
  });
});
