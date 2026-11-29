// What the console shows for rules and scenes the extension refused at load, grouped by the
// friendly name that caused the refusal.
//
// The extension refuses a rule or scene whose entity entry names a friendly name more than one
// device carries, and publishes the refusal as `load_error: { path, message }` on the summary. The
// message is the engine's own sentence and it carries everything this view needs: the duplicated
// name, every candidate's address and model, and the two ways out. Nothing else is published, so
// this module parses that sentence rather than inventing a second shape.
//
// A refusal for any other reason carries no candidates, so it is listed with the engine's sentence
// and no fix is invented for it.

// The engine's ambiguity sentence, as `ambiguousEntityIssue` in src/automations.ts writes it:
//   entity #lamp_hall# is ambiguous: 2 devices share that name (0x… (LED1545G12), 0x… (TRADFRI…)); rename one or use its IEEE address
// The name is lazy so a name carrying a `#` still leaves the rest of the sentence to match, and the
// candidate list is greedy so a model in parentheses does not end it early.
const AMBIGUOUS = /entity #(.+?)# is ambiguous: \d+ (?:devices|entities) share that name \((.+)\); rename one or use its IEEE address/;

/**
 * The duplicated name and its candidates, when the engine's message is an ambiguity refusal.
 *
 * @param {string} message the refusal sentence the extension published
 * @returns {{name: string, candidates: Array<{address: string, model: string}>}|undefined} the parsed
 *   refusal, or undefined when the message is about something else
 */
export function parseAmbiguousName(message) {
  if (typeof message !== 'string') return undefined;
  const match = AMBIGUOUS.exec(message);
  if (!match) return undefined;
  const candidates = match[2].split(', ').map((part) => {
    const named = /^(\S+) \((.+)\)$/.exec(part);
    return named ? { address: named[1], model: named[2] } : { address: part, model: '' };
  });
  return { name: match[1], candidates };
}

/**
 * The refused items of one kind, each with the duplicated name it was refused for.
 *
 * @param {'automation'|'scene'} kind which summary list this is
 * @param {Array<Record<string, any>>} summaries published summaries
 * @returns {Array<{kind: string, name: string, path: string, message: string, duplicated?: string,
 *   candidates?: Array<{address: string, model: string}>}>} every refusal in that list
 */
function refusals(kind, summaries) {
  return summaries.flatMap((summary) => {
    const loadError = summary?.load_error;
    if (!loadError || typeof loadError !== 'object') return [];
    const message = typeof loadError.message === 'string' ? loadError.message : '';
    if (message === '') return [];
    const ambiguous = parseAmbiguousName(message);
    return [{
      kind,
      name: String(summary.name ?? ''),
      path: typeof loadError.path === 'string' ? loadError.path : '',
      message,
      ...(ambiguous ? { duplicated: ambiguous.name, candidates: ambiguous.candidates } : {}),
    }];
  });
}

/**
 * The migration list: every refused rule and scene, grouped by the duplicated name that refused it.
 *
 * Grouping by the name is what makes the work finite: one rename in Zigbee2MQTT releases every rule
 * under it, so the person fixes names, not rules. A refusal for another reason cannot be grouped
 * this way and is listed on its own with the engine's sentence.
 *
 * @param {Array<Record<string, any>>} automations published automation summaries
 * @param {Array<Record<string, any>>} scenes published scene summaries
 * @returns {{total: number, ambiguousCount: number, names: number,
 *   groups: Array<{name: string, candidates: Array<{address: string, model: string}>,
 *   items: Array<Record<string, any>>}>, other: Array<Record<string, any>>, summary: string}} the view
 */
export function migrationView(automations = [], scenes = []) {
  const items = [...refusals('automation', automations), ...refusals('scene', scenes)];
  const groups = [];
  const byName = new Map();
  const other = [];
  for (const item of items) {
    if (item.duplicated === undefined) {
      other.push(item);
      continue;
    }
    let group = byName.get(item.duplicated);
    if (group === undefined) {
      group = { name: item.duplicated, candidates: item.candidates ?? [], items: [] };
      byName.set(item.duplicated, group);
      groups.push(group);
    }
    group.items.push(item);
  }
  const ambiguousCount = groups.reduce((count, group) => count + group.items.length, 0);
  return {
    total: items.length,
    ambiguousCount,
    names: groups.length,
    groups,
    other,
    summary: summarySentence({ total: items.length, ambiguousCount, names: groups.length, other: other.length }),
  };
}

/**
 * The one line above the list. It says what is wrong, how much of it there is, and where the work
 * is: the names, not the rules. An empty house gets one plain sentence rather than a broken panel.
 *
 * @param {{total: number, ambiguousCount: number, names: number, other: number}} counts the view's counts
 * @returns {string} the sentence
 */
function summarySentence({ total, ambiguousCount, names, other }) {
  if (total === 0) return 'Nothing is refused. Every automation and scene the extension holds loaded.';
  const parts = [];
  if (ambiguousCount > 0) {
    parts.push(
      `${count(ambiguousCount, 'rule')} ${ambiguousCount === 1 ? 'is' : 'are'} refused because ` +
        `${count(names, 'friendly name')} ${names === 1 ? 'matches' : 'match'} more than one device. ` +
        'Renaming one device per name releases every rule under it.',
    );
  }
  if (other > 0) parts.push(`${count(other, 'rule')} ${other === 1 ? 'was' : 'were'} refused for another reason.`);
  return parts.join(' ');
}

/**
 * `1 rule`, `3 rules`: a count with the noun it counts.
 *
 * @param {number} value the count
 * @param {string} noun the singular noun
 * @returns {string} the phrase
 */
function count(value, noun) {
  return `${value} ${noun}${value === 1 ? '' : 's'}`;
}
