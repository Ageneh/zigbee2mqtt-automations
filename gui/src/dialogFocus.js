// A scrim keeps the pointer out of the page behind it, not the keyboard. A dialog that is merely
// marked `aria-modal` while focus stays on the button that opened it gets no Escape key: the event
// never travels through the dialog. Focus has to be moved in on open and put back on close.

import { nextTick, watch } from 'vue';

const FOCUSABLE = 'button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Whether an element can take focus right now.
 *
 * A dialog's first control is often disabled (the editor's name is read-only in edit mode), so
 * deriving the first and last stop from markup order leaves the trap stuck on the Save button and
 * lets Shift+Tab out into the page. Anything that cannot take focus is not a stop.
 *
 * @param {object|undefined} element a candidate control
 * @returns {boolean} whether Tab can land on it
 */
function focusable(element) {
  if (!element) return false;
  if (element.disabled === true) return false;
  if (element.hidden === true) return false;
  if (element.getAttribute?.('aria-hidden') === 'true') return false;
  // A zero-size node is laid out but invisible; Tab would still stop on it.
  if (typeof element.getClientRects === 'function' && element.getClientRects().length === 0) return false;
  return typeof element.focus === 'function';
}

/**
 * @param {object|undefined} dialog the dialog element
 * @returns {Array<object>} the controls Tab may stop on, in document order
 */
function focusablesIn(dialog) {
  const found = dialog?.querySelectorAll?.(FOCUSABLE);
  return found ? Array.from(found).filter(focusable) : [];
}

/**
 * Move focus to the first control inside a dialog, remembering what had it.
 *
 * `previous` is the opener, read from the document by default. A caller passes one explicitly when
 * the control that opened the dialog can no longer hold focus by the time the dialog mounts — a
 * button disabled while the open runs has already lost it, and the browser has dropped focus to
 * `<body>`, so the document's answer would restore the keyboard to nowhere.
 *
 * @param {{querySelectorAll?: (selector: string) => ArrayLike<object>}|undefined} dialog the dialog element
 * @param {{activeElement?: {focus?: () => void}}|undefined} [doc] the document; injected in tests
 * @param {{focus?: () => void}|undefined} [previous] the opener, when the document no longer holds it
 * @returns {{restore: () => void}} handle that puts focus back where it came from
 */
export function takeFocus(dialog, doc = globalThis.document, previous = doc?.activeElement) {
  const [first] = focusablesIn(dialog);
  if (typeof first?.focus === 'function') first.focus();
  return {
    restore() {
      if (previous && typeof previous.focus === 'function') previous.focus();
    },
  };
}

/**
 * Keep Tab inside the dialog: a scrim is not a boundary for the keyboard on its own.
 *
 * Tab from the dialog itself (or from anywhere outside its controls) goes to the first control;
 * Shift+Tab from there or from the first control goes to the last.
 *
 * @param {{shiftKey?: boolean, preventDefault?: () => void}} event the Tab press
 * @param {{querySelectorAll?: (selector: string) => ArrayLike<object>}|undefined} dialog the dialog element
 * @param {{activeElement?: unknown}|undefined} [doc] the document; injected in tests
 * @returns {boolean} whether focus was moved
 */
export function trapTab(event, dialog, doc = globalThis.document) {
  const focusables = focusablesIn(dialog);
  if (focusables.length === 0) return false;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  // -1 covers both the dialog container holding focus and focus that has somehow left the dialog.
  const at = focusables.indexOf(doc?.activeElement);
  if (event.shiftKey) {
    if (at <= 0) {
      event.preventDefault?.();
      last.focus();
      return true;
    }
    return false;
  }
  if (at === -1 || at === focusables.length - 1) {
    event.preventDefault?.();
    first.focus();
    return true;
  }
  return false;
}

/**
 * Take the rest of the document out of reach while a dialog is open.
 *
 * Walks from the dialog up to `<body>`, marking every sibling of every ancestor `inert`. The
 * dialog's own subtree is left alone, and an ancestor's siblings include the page the person was
 * reading, so a screen reader cannot walk into controls the scrim hides.
 *
 * @param {object|undefined} dialog the dialog element
 * @param {{body?: object}|undefined} [doc] the document; injected in tests
 * @returns {{restore: () => void}} handle that clears every `inert` this call set
 */
export function setBackgroundInert(dialog, doc = globalThis.document) {
  const touched = [];
  const body = doc?.body;
  let node = dialog;
  while (node && node !== body) {
    const parent = node.parentElement ?? node.parentNode ?? null;
    if (!parent) break;
    for (const sibling of Array.from(parent.children ?? [])) {
      if (sibling === node) continue;
      // Already inert for its own reason: leave it, and do not claim it on restore.
      if (sibling.inert === true) continue;
      sibling.inert = true;
      touched.push(sibling);
    }
    node = parent;
  }
  return {
    restore() {
      for (const element of touched) element.inert = false;
      touched.length = 0;
    },
  };
}

/**
 * Enter a dialog: make the page behind it unreachable, then move focus inside.
 *
 * The order matters in both directions. `inert` makes a node unfocusable, so the background has to
 * be cleared before focus is handed back to the opener on close — otherwise `focus()` is a no-op
 * and the keyboard position falls to `<body>`.
 *
 * @param {object|undefined} dialog the dialog element
 * @param {object|undefined} [doc] the document; injected in tests
 * @param {{focus?: () => void}|undefined} [previous] the opener, when the document no longer holds it
 * @returns {{restore: () => void}} handle that clears `inert` first, then restores focus
 */
export function enterDialog(dialog, doc = globalThis.document, previous) {
  const background = setBackgroundInert(dialog, doc);
  const focus = takeFocus(dialog, doc, previous);
  return {
    restore() {
      background.restore();
      focus.restore();
    },
  };
}

/**
 * What Escape means in a dialog that may hold unsaved work.
 *
 * @param {boolean} dirty whether the dialog's content differs from what was opened
 * @returns {'confirm'|'close'} ask before discarding, or close straight away
 */
export function escapeIntent(dirty) {
  return dirty ? 'confirm' : 'close';
}

/**
 * Keep the keyboard where the person put it while a control disables itself.
 *
 * A `disabled` element cannot hold focus, so the browser drops focus to `<body>`: for a keyboard
 * user the page silently rewinds, and the next Tab starts at the top. This watches a component's
 * own busy flag, remembers the control that had focus on the way in and puts focus back on it once
 * the flag clears — after the render that re-enables it, because focusing a still-disabled control
 * is a no-op and the keyboard would land nowhere.
 *
 * @param {object} busy a Vue ref holding the in-flight flag
 * @param {object} [doc] the document; injected in tests
 * @returns {() => void} the watcher's stop handle
 */
export function keepFocusAcrossBusy(busy, doc = globalThis.document) {
  let held;
  return watch(busy, async (value, previous) => {
    if (value && !previous) {
      held = doc?.activeElement;
      return;
    }
    if (!value && previous) {
      const target = held;
      held = undefined;
      // Someone who moved on while the request ran keeps their new place; only a keyboard the
      // disable dropped on `<body>` is put back.
      const current = doc?.activeElement;
      if (!target || (current && current !== doc?.body)) return;
      await nextTick();
      if (target.isConnected === false) return;
      target.focus?.();
    }
  });
}
