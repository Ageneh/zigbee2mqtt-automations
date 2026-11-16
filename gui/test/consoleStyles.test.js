import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// The stylesheet is the only colour source, so its two rules that a person can measure are worth
// asserting directly: the token set has no loose literals and there is a narrow-screen layout.
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');

/**
 * @param {string} selector a selector to find
 * @returns {string} the rule body
 */
function rule(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `${selector} is not styled`);
  return css.slice(start, css.indexOf('}', start));
}

describe('Flight Deck tokens (FIX-33)', () => {
  it('defines the status line tokens the pills use', () => {
    assert.match(css, /--fd-ok-line:\s*rgba\(53, 199, 123, 0\.35\)/);
    assert.match(css, /--fd-warn-line:\s*rgba\(233, 161, 59, 0\.35\)/);
  });

  it('uses the tokens instead of repeating the literals in rules', () => {
    const body = css.slice(css.indexOf('--fd-crit-deep'));
    assert.doesNotMatch(body, /rgba\(53, 199, 123, 0\.35\)/);
    assert.doesNotMatch(body, /rgba\(233, 161, 59, 0\.35\)/);
    assert.match(rule('.fd-pill--ok'), /border-color: var\(--fd-ok-line\)/);
    assert.match(rule('.fd-pill--warn'), /border-color: var\(--fd-warn-line\)/);
  });
});

describe('pairing panel (FIX-33)', () => {
  it('draws its border from the warn token, with no literal fallback', () => {
    assert.match(rule('.fd-panel--warn'), /border: var\(--fd-bw\) solid var\(--fd-warn\)/);
    assert.doesNotMatch(css, /#b26b00/);
  });
});

describe('card labels (FIX-33)', () => {
  it('keeps the label at a size and colour that clear AA on a card', () => {
    const label = rule('.fd-label');
    assert.match(label, /font-size: var\(--fd-size-meta\)/);
    assert.match(label, /color: var\(--fd-text-2\)/);
    assert.doesNotMatch(label, /--fd-text-3/);
  });
});

describe('narrow screens (FIX-33)', () => {
  it('collapses the shell and the table below 720 px', () => {
    assert.match(css, /@media \(max-width: 720px\)/);
    const narrow = css.slice(css.indexOf('@media (max-width: 720px)'));
    assert.match(narrow, /\.fd-shell\s*\{[^}]*grid-template-columns: 1fr/);
    assert.match(narrow, /\.fd-side\s*\{[^}]*flex-direction: row/);
  });

  it('scrolls a wide table inside its own panel', () => {
    assert.match(rule('.fd-table-scroll'), /overflow: auto/);
  });
});
