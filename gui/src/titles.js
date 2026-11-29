// What the document says it is. The console is one page, so the browser tab is the only place a
// view names itself: with a single title, every open tab reads the same and neither a tab strip nor
// a screen reader's tab list can tell two screens apart.
//
// The product word is the one `index.html` already carries, so the title a view sets and the title
// the console restores on unmount are the same name.
export const BASE_TITLE = 'z2auto';

const VIEW_LABELS = {
  automations: 'Rules',
  scenes: 'Scenes',
  schedule: 'Schedule',
  events: 'Events',
  discovery: 'Discovery',
};

/**
 * The document title for the view on screen.
 *
 * @param {string} view the screen the shell is showing
 * @param {boolean} [creating] whether the automation page is a create rather than the register
 * @returns {string} the title, naming the view and the product
 */
export function viewTitle(view, creating = false) {
  if (view === 'automations' && creating) return `New automation · ${BASE_TITLE}`;
  const label = VIEW_LABELS[view];
  return label === undefined ? BASE_TITLE : `${label} · ${BASE_TITLE}`;
}
