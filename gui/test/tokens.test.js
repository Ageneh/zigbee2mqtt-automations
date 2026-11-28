import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

// The token file is the console's single colour source. This test holds that claim to its two
// consequences: no other file under `src` may name a colour, and the two themes must define the same
// colour roles with values that still meet the contrast they are chosen for.
const here = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(here, '..', 'src');
const tokensPath = path.join(srcRoot, 'styles', 'tokens.css');
const tokensCss = readFileSync(tokensPath, 'utf8');

const DARK = ':root';
const LIGHT = ":root[data-theme='light']";

/**
 * The declarations of one theme block.
 *
 * @param {string} selector the block's selector, without the brace
 * @returns {string} the declarations between the braces
 */
function block(selector) {
  const start = tokensCss.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `${selector} is not declared`);
  return tokensCss.slice(start + selector.length + 2, tokensCss.indexOf('\n}', start));
}

/**
 * Every custom property in a block.
 *
 * @param {string} text the block's declarations
 * @returns {Map<string, string>} name (without the dashes) to value
 */
function declarations(text) {
  const map = new Map();
  for (const match of text.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) map.set(match[1], match[2].trim());
  return map;
}

const dark = declarations(block(DARK));
const light = declarations(block(LIGHT));

/**
 * Whether a token's value is a colour, as opposed to a length, a font stack or a shadow.
 *
 * @param {string} value the declared value
 * @returns {boolean} true for a colour value
 */
function isColour(value) {
  return /^#[0-9a-fA-F]{3,8}$/.test(value) || /^(?:rgba?|hsla?)\s*\(/.test(value);
}

/**
 * @param {string} hex a #rrggbb colour
 * @returns {number} its relative luminance
 */
function luminance(hex) {
  const channels = [1, 3, 5].map((offset) => parseInt(hex.slice(offset, offset + 2), 16) / 255);
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * @param {string} foreground a #rrggbb colour
 * @param {string} background a #rrggbb colour
 * @returns {number} the WCAG contrast ratio between them
 */
function contrast(foreground, background) {
  const [a, b] = [luminance(foreground), luminance(background)].sort((x, y) => y - x);
  return (a + 0.05) / (b + 0.05);
}

/**
 * Every source file under `src` that may not name a colour.
 *
 * @param {string} directory directory to walk
 * @returns {string[]} absolute file paths
 */
function sourceFiles(directory) {
  return readdirSync(directory).flatMap((entry) => {
    const absolute = path.join(directory, entry);
    if (statSync(absolute).isDirectory()) return sourceFiles(absolute);
    if (!/\.(?:css|js|vue)$/.test(entry)) return [];
    return absolute === tokensPath ? [] : [absolute];
  });
}

/**
 * The text of a file with its comments removed, so a comment that explains a colour is not read as
 * one. Block comments are removed everywhere; line comments only where they start a line, which
 * leaves URLs such as `http://` alone.
 *
 * @param {string} text file contents
 * @returns {string} the same text without comments
 */
function withoutComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
}

describe('one colour source', () => {
  it('keeps every colour literal out of every other file under src', () => {
    const offenders = [];
    for (const file of sourceFiles(srcRoot)) {
      const text = withoutComments(readFileSync(file, 'utf8'));
      const found = [
        ...(text.match(/#[0-9a-fA-F]{3,8}\b/g) ?? []),
        ...(text.match(/\b(?:rgba?|hsla?)\s*\(/g) ?? []),
        ...(text.match(/%23[0-9a-fA-F]{3,8}/g) ?? []),
      ];
      if (found.length > 0) offenders.push(`${path.relative(srcRoot, file)}: ${found.join(', ')}`);
    }
    assert.deepEqual(offenders, [], `colour literals outside styles/tokens.css:\n${offenders.join('\n')}`);
  });

  it('names the token file as the owner in its own header', () => {
    assert.match(tokensCss, /the only file under `gui\/src` that may hold a literal colour/);
  });
});

describe('theme parity', () => {
  it('defines every colour role in both themes', () => {
    const missing = [...dark.entries()]
      .filter(([, value]) => isColour(value))
      .map(([name]) => name)
      .filter((name) => !light.has(name));
    assert.deepEqual(missing, [], `colour tokens missing from the light theme: ${missing.join(', ')}`);
  });

  it('defines nothing in the light theme that the dark theme does not have', () => {
    const unknown = [...light.keys()].filter((name) => !dark.has(name));
    assert.deepEqual(unknown, [], `light-only tokens: ${unknown.join(', ')}`);
  });

  it('gives every light colour role a colour value', () => {
    for (const [name, value] of light) {
      assert.ok(isColour(value) || !isColour(dark.get(name) ?? ''), `--${name} changed kind in the light theme`);
    }
  });

  it('selects the light theme by the attribute the console sets', () => {
    assert.match(tokensCss, /:root\[data-theme='light'\] \{/);
    assert.match(tokensCss, /:root \{\n  color-scheme: dark;/);
    assert.match(tokensCss, /:root\[data-theme='light'\] \{\n  color-scheme: light;/);
  });
});

describe('light theme contrast', () => {
  /**
   * @param {string} name a token name
   * @returns {string} its light value
   */
  const value = (name) => {
    const declared = light.get(name);
    assert.ok(declared, `--${name} is missing from the light theme`);
    return declared;
  };

  it('keeps secondary text above AA on every surface', () => {
    for (const surface of ['fd-surface-1', 'fd-surface-2', 'fd-surface-3']) {
      assert.ok(
        contrast(value('fd-text-2'), value(surface)) >= 4.5,
        `--fd-text-2 on --${surface} measures ${contrast(value('fd-text-2'), value(surface)).toFixed(2)}:1`,
      );
    }
  });

  it('keeps the white label above AA on the accent and its hover', () => {
    assert.ok(contrast(value('fd-text-on-accent'), value('fd-accent')) >= 4.5);
    assert.ok(contrast(value('fd-text-on-accent'), value('fd-accent-hover')) >= 4.5);
  });

  it('draws a focus ring and a control edge that clear 3:1', () => {
    assert.ok(contrast(value('fd-accent-line'), value('fd-surface-4')) >= 3);
    assert.ok(contrast(value('fd-accent-line'), value('fd-surface-3')) >= 3);
    for (const surface of ['fd-surface-1', 'fd-surface-2', 'fd-surface-3']) {
      assert.ok(contrast(value('fd-control-line'), value(surface)) >= 3);
    }
  });
});
