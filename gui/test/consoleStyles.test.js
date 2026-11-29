import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

// The stylesheet is the only place the console's presentation is written, so the rules a person can
// measure are worth asserting directly: every rule reads a token, the token file is the only colour
// source, the contrast claims hold, the shared control vocabulary exists, and the narrow-screen
// layout actually collapses the table.
//
// Two files, one contract: `styles/tokens.css` owns every value a theme can change, and
// `styles.css` owns the rules that read them. The split is what the token test in `tokens.test.js`
// guards; this file guards the rules.
const tokensCss = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles.css', import.meta.url), 'utf8');
// The table's accessible name and its column scopes are markup, not styles, but this file is the
// one place the console's presentation is asserted directly, and the two lines live beside the
// table class the stylesheet owns.
const listComponent = readFileSync(new URL('../src/components/AutomationList.vue', import.meta.url), 'utf8');

/**
 * @param {string} selector a selector to find
 * @returns {string} the rule body
 */
function rule(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `${selector} is not styled`);
  return css.slice(start, css.indexOf('}', start));
}

/**
 * @param {number} width the max-width of a media query in px
 * @returns {string} the media query body
 */
function mediaBlock(width) {
  const start = css.indexOf(`@media (max-width: ${width}px) {`);
  assert.notEqual(start, -1, `there is no ${width} px media query`);
  const next = css.indexOf('@media (', start + 1);
  return css.slice(start, next === -1 ? css.length : next);
}

/**
 * @param {number} width the min-width of a media query in px
 * @returns {string} the media query body
 */
function minMediaBlock(width) {
  const start = css.indexOf(`@media (min-width: ${width}px) {`);
  assert.notEqual(start, -1, `there is no min-width ${width} px media query`);
  const next = css.indexOf('@media (', start + 1);
  return css.slice(start, next === -1 ? css.length : next);
}

/**
 * The body of one theme block in the token file.
 *
 * @param {string} selector the block's selector, without the brace
 * @returns {string} the declarations between the braces
 */
function tokenBlock(selector) {
  const start = tokensCss.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `${selector} is not declared`);
  return tokensCss.slice(start + selector.length + 2, tokensCss.indexOf('\n}', start));
}

/**
 * @param {string} name a custom property name without the leading dashes
 * @param {string} [block] the theme block to read from; the dark default by default
 * @returns {string} its declared value
 */
function token(name, block = tokenBlock(':root')) {
  const match = block.match(new RegExp(`--${name}:\\s*([^;]+);`));
  assert.ok(match, `--${name} is not defined`);
  return match[1].trim();
}

/**
 * @param {string} hex a #rrggbb colour
 * @returns {number} its relative luminance
 */
function luminance(hex) {
  const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const [r, g, b] = channels.map((c) =>
    c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4),
  );
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * @param {string} foreground a #rrggbb colour
 * @param {string} background a #rrggbb colour
 * @returns {number} the WCAG contrast ratio between them
 */
function contrast(foreground, background) {
  const [light, dark] = [luminance(foreground), luminance(background)].sort((a, b) => b - a);
  return (light + 0.05) / (dark + 0.05);
}

describe('token discipline (FIX-33)', () => {
  it('imports the token file before every rule', () => {
    // CSS requires @import to precede every other rule, so this is also what keeps the import
    // working rather than silently dropped.
    assert.match(css, /^\/\*[\s\S]*?\*\/\n\n@import '\.\/styles\/tokens\.css';/);
    const importAt = css.indexOf("@import './styles/tokens.css';");
    assert.ok(importAt < css.indexOf('body {'), 'the import comes before the first rule');
  });

  it('holds every colour token in the token file, not in the rules', () => {
    assert.match(tokensCss, /--fd-ok-line:\s*rgba\(53, 199, 123, 0\.35\)/);
    assert.match(tokensCss, /--fd-warn-line:\s*rgba\(233, 161, 59, 0\.35\)/);
  });

  it('uses the tokens instead of repeating the literals in rules', () => {
    assert.doesNotMatch(css, /rgba\(53, 199, 123, 0\.35\)/);
    assert.doesNotMatch(css, /rgba\(233, 161, 59, 0\.35\)/);
    assert.match(rule('.fd-pill--ok'), /border-color: var\(--fd-ok-line\)/);
    assert.match(rule('.fd-pill--warn'), /border-color: var\(--fd-warn-line\)/);
  });

  it('has no colour literal in any rule', () => {
    // Every literal now lives in tokens.css, so the rules file must not name one at all. The
    // narrower rule this replaces only forbade hex outside the token block and let an `rgba()`
    // through; the token test next door does the same scan over every file in `src/`.
    assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/);
    assert.doesNotMatch(css, /\b(?:rgba?|hsla?)\s*\(/);
    assert.doesNotMatch(css, /%23[0-9a-fA-F]{3,8}/);
  });

  it('has no fallback value that could disagree with a token', () => {
    assert.doesNotMatch(css, /var\(--fd-[a-z0-9-]+,\s*[^)]+\)/);
  });
});

describe('contrast (WP-05)', () => {
  it('keeps --fd-text-2 above AA on every surface it is used on', () => {
    // Measured: 7.05:1 on surface-1, 6.39:1 on surface-2, 5.51:1 on surface-3.
    assert.ok(contrast(token('fd-text-2'), token('fd-surface-1')) >= 4.5);
    assert.ok(contrast(token('fd-text-2'), token('fd-surface-2')) >= 4.5);
    assert.ok(contrast(token('fd-text-2'), token('fd-surface-3')) >= 4.5);
  });

  it('keeps the checked mark legible on the accent fill', () => {
    // Measured: 4.85:1 for --fd-text-on-accent on --fd-accent.
    assert.ok(contrast(token('fd-text-on-accent'), token('fd-accent')) >= 4.5);
  });

  it('keeps the primary hover above AA for its white label', () => {
    // Measured: 4.80:1, against 4.13:1 for the #3878ee it replaces.
    assert.ok(contrast(token('fd-text-on-accent'), token('fd-accent-hover')) >= 4.5);
  });

  it('draws a focus ring that clears 3:1 on the darkest surface', () => {
    // 1.4.11 asks 3:1 of non-text information. The ring sits on whichever surface holds the
    // focused control, so --fd-surface-4 is the worst case.
    assert.ok(contrast(token('fd-accent-line'), token('fd-surface-4')) >= 3);
    assert.ok(contrast(token('fd-accent-line'), token('fd-surface-3')) >= 3);
  });

  it('draws a control edge that clears 3:1 on every surface a control sits on', () => {
    // Inputs sit on surface-2 over surface-1; buttons are surface-3. The old 14 % white measured
    // 1.50:1 on surface-1 and 1.55:1 on surface-2.
    assert.ok(contrast(token('fd-control-line'), token('fd-surface-1')) >= 3);
    assert.ok(contrast(token('fd-control-line'), token('fd-surface-2')) >= 3);
    assert.ok(contrast(token('fd-control-line'), token('fd-surface-3')) >= 3);
  });
});

describe('pairing panel (FIX-33)', () => {
  it('draws its border from the warn line token, with no literal fallback', () => {
    assert.match(rule('.fd-panel--warn'), /border: var\(--fd-bw\) solid var\(--fd-warn-line\)/);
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

describe('control vocabulary (WP-05)', () => {
  it('styles the checkbox from the tokens and draws its own check', () => {
    const check = rule('.fd-check');
    assert.match(check, /appearance: none/);
    assert.match(check, /width: 16px/);
    assert.match(check, /height: 16px/);
    assert.match(check, /border-radius: var\(--fd-r-seg\)/);
    assert.match(check, /background: var\(--fd-surface-3\)/);
    assert.match(check, /border: var\(--fd-bw\) solid var\(--fd-control-line\)/);
    assert.match(rule('.fd-check:checked'), /background: var\(--fd-accent\)/);
    // The tick is a mask token: the data URI is a literal, so it lives in tokens.css and the rule
    // reads it like any other token.
    assert.match(rule('.fd-check::after'), /mask-image: var\(--fd-check-mask\)/);
    assert.match(rule('.fd-check::after'), /background-color: var\(--fd-text-on-accent\)/);
    assert.match(tokensCss, /--fd-check-mask: url\("data:image\/svg\+xml/);
    assert.match(rule('.fd-check:focus-visible'), /box-shadow: var\(--fd-focus-ring\)/);
  });

  it('offers a quiet button with no fill and no border', () => {
    const quiet = rule('.fd-btn--quiet');
    assert.match(quiet, /background: none/);
    assert.match(quiet, /border-color: transparent/);
    assert.match(quiet, /color: var\(--fd-text-2\)/);
  });

  it('lays out a definition entry as a labelled row', () => {
    assert.match(rule('.fd-row--entry'), /grid-template-columns: 96px 1fr/);
    const label = rule('.fd-entry-label');
    assert.match(label, /font-size: var\(--fd-size-meta\)/);
    assert.match(label, /color: var\(--fd-text-2\)/);
    assert.match(rule('.fd-row--entry > :not(.fd-entry-label)'), /font-size: var\(--fd-size-body\)/);
  });

  it('separates a section with a rule instead of a box', () => {
    const section = rule('.fd-section');
    assert.match(section, /padding-top: var\(--fd-4\)/);
    assert.match(section, /border-top: var\(--fd-bw\) solid var\(--fd-line\)/);
  });

  it('keeps dialog actions visible while the body scrolls', () => {
    const actions = rule('.fd-dialog-actions');
    assert.match(actions, /position: sticky/);
    assert.match(actions, /bottom: calc\(-1 \* var\(--fd-5\)\)/);
    assert.match(actions, /background: var\(--fd-surface-1\)/);
    assert.match(actions, /border-top: var\(--fd-bw\) solid var\(--fd-line\)/);
    assert.match(actions, /padding: var\(--fd-3\) var\(--fd-5\) var\(--fd-5\)/);
  });

  it('floats a result as a toast instead of pushing the page', () => {
    const toast = rule('.fd-toast');
    assert.match(toast, /position: fixed/);
    assert.match(toast, /right: var\(--fd-6\)/);
    assert.match(toast, /bottom: calc\(var\(--fd-6\) \+ var\(--fd-statusbar-h\)\)/);
    assert.match(toast, /z-index: 40/);
    assert.match(toast, /max-width: 420px/);
    assert.match(toast, /box-shadow: var\(--fd-shadow-pop\)/);
  });

  it('renders a tag as text, not as an input', () => {
    const tag = rule('.fd-tag');
    assert.match(tag, /border: 0/);
    assert.match(tag, /background: none/);
    assert.match(tag, /padding: 0/);
    assert.match(tag, /color: var\(--fd-text-2\)/);
  });

  it('renders the empty state as one line of text', () => {
    const empty = rule('.fd-empty');
    assert.match(empty, /padding: var\(--fd-8\) 0 0/);
    assert.match(empty, /color: var\(--fd-text-2\)/);
    assert.match(empty, /border: 0/);
    assert.doesNotMatch(empty, /dashed/);
  });

  it('gives the nav a control height and a focus ring', () => {
    assert.match(rule('.fd-nav'), /height: var\(--fd-ctl-h\)/);
    assert.match(rule('.fd-nav:focus-visible'), /box-shadow: var\(--fd-focus-ring\)/);
  });

  it('gives the table header the label treatment', () => {
    const th = rule('.fd-table th');
    assert.match(th, /font-size: var\(--fd-size-meta\)/);
    assert.match(th, /color: var\(--fd-text-2\)/);
    assert.match(th, /text-transform: uppercase/);
    assert.match(th, /letter-spacing: var\(--fd-track-micro\)/);
  });
});

describe('status surface (flight deck shell)', () => {
  it('pins the status bar to the shell and gives its cells a hairline', () => {
    const bar = rule('.fd-statusbar');
    assert.match(bar, /grid-column: 1 \/ -1/);
    assert.match(bar, /flex-wrap: nowrap/);
    assert.match(bar, /overflow-x: auto/);
    assert.match(bar, /min-height: var\(--fd-statusbar-h\)/);
    assert.match(bar, /border-top: var\(--fd-bw\) solid var\(--fd-line\)/);
    assert.match(bar, /font-family: var\(--fd-font-mono\)/);
    assert.match(rule('.fd-statusbar__cell'), /border-right: var\(--fd-bw\) solid var\(--fd-line\)/);
  });

  it('keeps the broker dot a separate element from the words', () => {
    const dot = rule('.fd-statusbar__dot');
    assert.match(dot, /width: 5px/);
    assert.match(dot, /height: 5px/);
    assert.match(dot, /background: currentColor/);
    assert.match(rule('.fd-statusbar__dot--ok'), /color: var\(--fd-ok\)/);
    assert.match(rule('.fd-statusbar__dot--warn'), /color: var\(--fd-warn\)/);
    assert.match(rule('.fd-statusbar__dot--crit'), /color: var\(--fd-crit\)/);
  });

  it('drops the long-form cells below 720 px instead of wrapping the strip', () => {
    const narrow = mediaBlock(720);
    assert.match(narrow, /\.fd-statusbar__cell--wide\s*\{[^}]*display: none/);
  });
});

describe('narrow screens (FIX-33)', () => {
  it('collapses the shell below 720 px', () => {
    const narrow = mediaBlock(720);
    assert.match(narrow, /\.fd-shell\s*\{[^}]*grid-template-columns: 1fr/);
    assert.match(narrow, /\.fd-side\s*\{[^}]*flex-direction: row/);
  });

  // W2-5: four 44 px lenses measure wider than a 390 px phone, and a clipped "Discovery" is a
  // screen the person may never find. The strip wraps inside the lens rather than scrolling.
  it('wraps the lens at phone width instead of clipping the last screen', () => {
    const narrow = mediaBlock(720);
    assert.match(narrow, /\.fd-lens\s*\{[^}]*flex-wrap: wrap/);
    assert.match(narrow, /\.fd-lens \.fd-nav\s*\{[^}]*flex: 1 1 auto/);
    assert.doesNotMatch(narrow, /\.fd-side\s*\{[^}]*flex-wrap: nowrap/);
  });

  it('scrolls a wide table inside its own panel', () => {
    assert.match(rule('.fd-table-scroll'), /overflow: auto/);
  });

  it('drops the next-fire and last-error columns below 900 px', () => {
    const wide = mediaBlock(900);
    assert.match(wide, /\.fd-table th:nth-child\(4\),/);
    assert.match(wide, /\.fd-table td:nth-child\(4\),/);
    assert.match(wide, /\.fd-table th:nth-child\(6\),/);
    assert.match(wide, /\.fd-table td:nth-child\(6\)\s*\{[^}]*display: none/);
    assert.match(wide, /\.fd-row-sub\s*\{[^}]*display: flex/);
  });

  it('separates the parts of the sub-line so no two spans touch', () => {
    const wide = mediaBlock(900);
    const sub = wide.slice(wide.indexOf('.fd-row-sub {'));
    assert.match(sub, /display: flex/);
    assert.match(sub, /gap:\s*0 var\(--fd-2\)/);
    assert.match(sub, /flex-wrap: wrap/);
    assert.doesNotMatch(sub, /display: block/);
  });

  it('holds a separator glyph off the text on both sides', () => {
    const sep = rule('.fd-feed-sep');
    assert.match(sep, /margin:\s*0 var\(--fd-2\)/);
    assert.match(sep, /display: inline-block/);
  });

  it('turns a table row into a card below 720 px', () => {
    const narrow = mediaBlock(720);
    assert.match(narrow, /\.fd-table th:nth-child\(5\),/);
    assert.match(narrow, /\.fd-table td:nth-child\(5\)\s*\{[^}]*display: none/);
    assert.match(narrow, /\.fd-table thead\s*\{[^}]*position: absolute/);
    assert.match(
      narrow,
      /\.fd-table,\s*\.fd-table tbody,\s*\.fd-table tr,\s*\.fd-table td\s*\{\s*display: block/,
    );
    assert.match(narrow, /\.fd-table td\s*\{[^}]*display: flex/);
    assert.match(narrow, /\.fd-table td:first-child\s*\{[^}]*display: block/);
  });

  // The type tag had a line of its own under the status pill, 40 px of card height for one word.
  // It sits on the card's title line now, and the status line keeps the full width.
  it('keeps the type tag on the card title line at phone width', () => {
    const narrow = mediaBlock(720);
    const row = narrow.slice(narrow.indexOf('.fd-table tbody tr:not(.fd-rule-detail-row) {'));
    assert.match(row, /display: grid/);
    assert.match(row, /grid-template-columns: 1fr auto/);
    assert.match(
      row,
      /tbody tr:not\(\.fd-rule-detail-row\) > td:nth-child\(3\)\s*\{[^}]*grid-area: 1 \/ 2/,
    );
  });

  it('pins the toast and the dialog actions at narrow widths', () => {
    const narrow = mediaBlock(720);
    assert.match(narrow, /\.fd-toast\s*\{[^}]*left: var\(--fd-4\)[^}]*right: var\(--fd-4\)/);
    assert.match(narrow, /\.fd-dialog-actions\s*\{[^}]*padding: var\(--fd-3\) var\(--fd-4\)/);
    assert.match(narrow, /\.fd-feed-item > \.fd-pill,[\s\S]*justify-self: start/);
  });
});

describe('reflow at 320 px (W2-13)', () => {
  it('lets the main grid cell shrink below its content', () => {
    // Without this the cell's automatic minimum is the table's min-content, which set the whole
    // document's width and scrolled the page sideways.
    assert.match(rule('.fd-main'), /min-width: 0/);
  });

  it('lets the topbar take a second line instead of setting a width floor', () => {
    assert.match(rule('.fd-topbar'), /flex-wrap: wrap/);
  });

  it('lets the shell rows grow with a wrapped topbar', () => {
    // Four auto rows since the lens bar became its own row: the top bar, the lens bar, the 1fr
    // content and the status strip. Every row still sizes to its content rather than a fixed height,
    // so a wrapped top bar grows instead of clipping.
    const shell = rule('.fd-shell');
    assert.match(shell, /grid-template-rows: auto auto 1fr auto/);
    assert.match(rule('.fd-topbar'), /min-height: var\(--fd-topbar-h\)/);
    assert.match(mediaBlock(720), /\.fd-shell\s*\{[^}]*grid-template-rows: auto auto 1fr auto/);
  });
});

describe('wrapping unclamp above 900 px (W2-13, O2)', () => {
  it('keeps the single line below 900 px, where the column is hidden', () => {
    const base = rule('.fd-truncate');
    assert.match(base, /white-space: nowrap/);
    assert.match(base, /max-width: 220px/);
  });

  it('wraps the cell above 900 px instead of only losing the cap', () => {
    // Dropping the cap alone left `nowrap`, which sized the column to one unbreakable line and made
    // the table 84 % wider than its panel.
    const wide = minMediaBlock(900);
    const truncate = wide.slice(wide.indexOf('.fd-truncate {'));
    assert.match(truncate, /white-space: normal/);
    assert.match(truncate, /overflow-wrap: anywhere/);
    assert.match(truncate, /max-width: 40ch/);
    assert.doesNotMatch(truncate, /white-space: nowrap/);
  });
});

describe('row link target (W2-13)', () => {
  it('gives the row name at least 24 px of height', () => {
    assert.match(rule('.fd-linkish'), /min-height: 24px/);
  });
});

// A5: on a tablet or a phone every control a finger presses is 44 by 44 px. The rule lives in the
// 900 px block, so the desktop keeps its 34 px density and only the touch widths change.
describe('touch targets (A5)', () => {
  const narrow = mediaBlock(900);

  it('raises every button, select and field to 44 px', () => {
    for (const selector of ['.fd-btn,', '.fd-btn--sm,', '.fd-select,', '.fd-input,', '.fd-nav {']) {
      assert.ok(narrow.includes(selector), `${selector} is not in the 900 px block`);
    }
    const controls = narrow.slice(narrow.indexOf('.fd-btn,'), narrow.indexOf('.fd-iconbtn {'));
    assert.match(controls, /height: 44px/);
  });

  it('makes the round icon button 44 by 44', () => {
    const icon = narrow.slice(narrow.indexOf('.fd-iconbtn {'));
    assert.match(icon, /width: 44px/);
    assert.match(icon, /height: 44px/);
  });

  it('gives the row name a 44 px target', () => {
    const link = narrow.slice(narrow.indexOf('.fd-linkish {'));
    assert.match(link, /min-height: 44px/);
  });

  it('makes the tick box a 44 px target while drawing a 16 px box inside it', () => {
    const check = narrow.slice(narrow.indexOf('.fd-check {'));
    assert.match(check, /width: 44px/);
    assert.match(check, /height: 44px/);
    const drawn = narrow.slice(narrow.indexOf('.fd-check::before {'));
    assert.match(drawn, /width: 16px/);
    assert.match(drawn, /height: 16px/);
  });

  it('sizes a native tick box the console has not styled', () => {
    assert.match(narrow, /input\[type='checkbox'\]:not\(\.fd-check\)/);
    assert.match(narrow, /input\[type='radio'\]:not\(\.fd-check\)/);
  });
});

describe('table semantics (W2-13, O7)', () => {
  it('names the table with a caption that is hidden on screen', () => {
    assert.match(listComponent, /<caption class="fd-sr-only">Automations<\/caption>/);
    const hidden = rule('.fd-sr-only');
    assert.match(hidden, /position: absolute/);
    assert.match(hidden, /clip-path: inset\(50%\)/);
    assert.match(hidden, /width: 1px/);
  });

  it('scopes every column header to its column', () => {
    const headers = listComponent.match(/<th\b[^>]*>/g) ?? [];
    assert.equal(headers.length, 6);
    for (const header of headers) assert.match(header, /scope="col"/);
  });
});
