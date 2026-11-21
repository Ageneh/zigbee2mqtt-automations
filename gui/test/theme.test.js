import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyTheme,
  nextTheme,
  normalizeTheme,
  readStoredTheme,
  storeTheme,
  THEME_STORAGE_KEY,
  themeAttribute,
} from '../src/theme.js';

// The theme rules are plain functions so they can be tested without a browser. What the tests hold
// to: dark is the default, light is the one alternative, the attribute is the only switch, and a
// storage that refuses reads or writes never takes the console down with it.

/**
 * @param {string|null} stored the value the storage will return
 * @returns {{getItem: (key: string) => string|null, setItem: (key: string, value: string) => void, writes: Array<[string, string]>}} a storage stand-in
 */
function storageWith(stored) {
  const writes = [];
  return {
    writes,
    getItem: (key) => (key === THEME_STORAGE_KEY ? stored : null),
    setItem: (key, value) => writes.push([key, value]),
  };
}

describe('theme choice', () => {
  it('treats dark as the default for anything that is not light', () => {
    assert.equal(normalizeTheme('light'), 'light');
    assert.equal(normalizeTheme('dark'), 'dark');
    assert.equal(normalizeTheme(undefined), 'dark');
    assert.equal(normalizeTheme(null), 'dark');
    assert.equal(normalizeTheme(''), 'dark');
    assert.equal(normalizeTheme('LIGHT'), 'dark');
  });

  it('switches to the other theme', () => {
    assert.equal(nextTheme('dark'), 'light');
    assert.equal(nextTheme('light'), 'dark');
    assert.equal(nextTheme(undefined), 'light');
  });

  it('uses the attribute only for light, so dark stays the :root block', () => {
    assert.equal(themeAttribute('light'), 'light');
    assert.equal(themeAttribute('dark'), undefined);
  });
});

describe('theme storage', () => {
  it('reads the stored choice', () => {
    assert.equal(readStoredTheme(storageWith('light')), 'light');
    assert.equal(readStoredTheme(storageWith('dark')), 'dark');
  });

  it('falls back to dark when the storage is absent, empty or refuses the read', () => {
    assert.equal(readStoredTheme(undefined), 'dark');
    assert.equal(readStoredTheme(storageWith(null)), 'dark');
    assert.equal(
      readStoredTheme({
        getItem() {
          throw new Error('storage is locked');
        },
      }),
      'dark',
    );
  });

  it('writes the choice, and survives a storage that refuses the write', () => {
    const storage = storageWith(null);
    storeTheme(storage, 'light');
    assert.deepEqual(storage.writes, [[THEME_STORAGE_KEY, 'light']]);
    storeTheme(undefined, 'light');
    storeTheme(
      {
        setItem() {
          throw new Error('quota exceeded');
        },
      },
      'light',
    );
  });
});

describe('applying the theme', () => {
  it('sets the attribute for light and removes it for dark', () => {
    const root = { dataset: {} };
    applyTheme(root, 'light');
    assert.equal(root.dataset.theme, 'light');
    applyTheme(root, 'dark');
    assert.equal('theme' in root.dataset, false);
  });

  it('does nothing without a root, as in a server render', () => {
    assert.doesNotThrow(() => applyTheme(undefined, 'light'));
  });
});
