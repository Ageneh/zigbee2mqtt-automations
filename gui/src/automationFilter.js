// The automations list's own filter: a house with 29 automations does not fit one screen, and the
// person standing in front of the light that did not come on wants the one row now. The matching
// lives here rather than inside the component so it can be driven a keystroke at a time, which is
// what the console's server-render tests cannot do through an input.

/**
 * The query as the matching compares it: trimmed, so a stray space does not filter everything out,
 * and lowercased, because a person typing `LAMP` means the lamp.
 *
 * @param {unknown} query the raw input value
 * @returns {string} the query to match with, or an empty string when nothing was typed
 */
export function normaliseQuery(query) {
  return typeof query === 'string' ? query.trim().toLowerCase() : '';
}

/**
 * Whether an automation is one the person is looking for: its name or any of its entity ids
 * contains the query. An entity id is what a row shows under its name, so a person who remembers
 * `kitchen_plug` but not the automation's name finds it the same way.
 *
 * @param {Record<string, any>} automation one automation summary
 * @param {string} query what was typed
 * @returns {boolean} whether the row stays
 */
export function matchesAutomation(automation, query) {
  const needle = normaliseQuery(query);
  if (needle === '') return true;
  const name = typeof automation?.name === 'string' ? automation.name.toLowerCase() : '';
  if (name.includes(needle)) return true;
  const entities = Array.isArray(automation?.entities) ? automation.entities : [];
  return entities.some((entity) => typeof entity === 'string' && entity.toLowerCase().includes(needle));
}

/**
 * The rows the table shows. With nothing typed this is the same array, so the list is unchanged
 * when nobody is filtering.
 *
 * @param {Array<Record<string, any>>} automations every automation the extension published
 * @param {string} query what was typed
 * @returns {Array<Record<string, any>>} the rows that match, in their published order
 */
export function filterAutomations(automations, query) {
  const needle = normaliseQuery(query);
  if (needle === '') return automations;
  return automations.filter((automation) => matchesAutomation(automation, needle));
}
