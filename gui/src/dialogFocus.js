// A scrim keeps the pointer out of the page behind it, not the keyboard. A dialog that is merely
// marked `aria-modal` while focus stays on the button that opened it gets no Escape key: the event
// never travels through the dialog. Focus has to be moved in on open and put back on close.

const FOCUSABLE = 'button, input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Move focus to the first control inside a dialog, remembering what had it.
 *
 * @param {{querySelector?: (selector: string) => ({focus?: () => void}|null)}|undefined} dialog the dialog element
 * @param {{activeElement?: {focus?: () => void}}|undefined} [doc] the document; injected in tests
 * @returns {{restore: () => void}} handle that puts focus back where it came from
 */
export function takeFocus(dialog, doc = globalThis.document) {
  const previous = doc?.activeElement;
  const first = dialog?.querySelector?.(FOCUSABLE);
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
 * @param {{shiftKey?: boolean, preventDefault?: () => void}} event the Tab press
 * @param {{querySelectorAll?: (selector: string) => ArrayLike<{focus: () => void}>}|undefined} dialog the dialog element
 * @param {{activeElement?: unknown}|undefined} [doc] the document; injected in tests
 * @returns {boolean} whether focus was moved
 */
export function trapTab(event, dialog, doc = globalThis.document) {
  const focusables = dialog?.querySelectorAll?.(FOCUSABLE);
  if (!focusables || focusables.length === 0) return false;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (event.shiftKey && doc?.activeElement === first) {
    event.preventDefault?.();
    last.focus();
    return true;
  }
  if (!event.shiftKey && doc?.activeElement === last) {
    event.preventDefault?.();
    first.focus();
    return true;
  }
  return false;
}
