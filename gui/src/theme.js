// The console has two themes. Dark is the default and is what `:root` in tokens.css declares; light
// is chosen explicitly and is what `data-theme="light"` on the root element selects. The choice is
// remembered per browser, and nothing here consults the system preference: a machine set to light
// must not restyle a console whose default is dark.
//
// The rules live in this module rather than in the component so they can be tested without a DOM,
// which is how the rest of the console's behaviour is tested too.

/** Where the browser keeps the person's choice. */
export const THEME_STORAGE_KEY = 'z2auto.theme';

/**
 * The theme a stored value names, defaulting to dark for anything else. A value written by an older
 * build, a hand edit, or a storage that refuses reads all land on the default rather than a blank
 * console.
 *
 * @param {unknown} value whatever the storage returned
 * @returns {'dark'|'light'} the theme to use
 */
export function normalizeTheme(value) {
  return value === 'light' ? 'light' : 'dark';
}

/**
 * The other theme.
 *
 * @param {'dark'|'light'} theme the current theme
 * @returns {'dark'|'light'} the theme the control switches to
 */
export function nextTheme(theme) {
  return normalizeTheme(theme) === 'light' ? 'dark' : 'light';
}

/**
 * The value the root element's `data-theme` attribute should hold, or undefined for the default.
 * Dark is the absence of the attribute, so there is one source of truth: the `:root` block.
 *
 * @param {'dark'|'light'} theme the current theme
 * @returns {'light'|undefined} the attribute value
 */
export function themeAttribute(theme) {
  return normalizeTheme(theme) === 'light' ? 'light' : undefined;
}

/**
 * The theme stored in a browser's local storage, or dark when nothing usable is there.
 *
 * @param {{getItem: (key: string) => string|null}|undefined} storage local storage, when there is one
 * @returns {'dark'|'light'} the stored theme
 */
export function readStoredTheme(storage) {
  if (!storage) return 'dark';
  try {
    return normalizeTheme(storage.getItem(THEME_STORAGE_KEY));
  } catch {
    // A storage that refuses reads (a locked-down browser, a private window that throws) is a
    // console that cannot remember the choice. It still runs, on the default.
    return 'dark';
  }
}

/**
 * Remember the person's choice.
 *
 * @param {{setItem: (key: string, value: string) => void}|undefined} storage local storage, when there is one
 * @param {'dark'|'light'} theme the theme to store
 */
export function storeTheme(storage, theme) {
  if (!storage) return;
  try {
    storage.setItem(THEME_STORAGE_KEY, normalizeTheme(theme));
  } catch {
    // Same rule as a refused read: the choice applies for this page and is forgotten on reload.
  }
}

/**
 * Apply a theme to the document root.
 *
 * @param {{dataset: Record<string, string>}|undefined} root the root element
 * @param {'dark'|'light'} theme the theme to apply
 */
export function applyTheme(root, theme) {
  if (!root) return;
  const attribute = themeAttribute(theme);
  if (attribute === undefined) delete root.dataset.theme;
  else root.dataset.theme = attribute;
}
