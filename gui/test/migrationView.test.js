import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { migrationView, parseAmbiguousName } from '../src/migrationView.js';

// The engine's own sentence, copied from `ambiguousEntityIssue` in src/automations.ts rather than
// paraphrased: a fixture that invents the wording cannot catch the engine changing it.
const AMBIGUOUS =
  'entity #lamp_hall# is ambiguous: 2 devices share that name (0x00158d0000000001 (LED1545G12), 0x00158d0000000003 (TRADFRI bulb E27 WS)); rename one or use its IEEE address';

/**
 * An automation summary the extension refused at load.
 *
 * @param {string} name the automation's name
 * @param {string} message the refusal the extension published
 * @param {string} [path] where in the definition the refusal sits
 * @returns {object} a published summary
 */
function refusedAutomation(name, message, path = 'action[0].entity') {
  return { name, active: false, kind: 'event', entities: [], load_error: { path, message } };
}

/**
 * A scene summary the extension refused at load.
 *
 * @param {string} name the scene's name
 * @param {string} message the refusal the extension published
 * @param {string} [path] where in the scene the refusal sits
 * @returns {object} a published summary
 */
function refusedScene(name, message, path = 'entry[0]') {
  return { name, load_error: { path, message } };
}

describe('parseAmbiguousName', () => {
  it('reads the duplicated name and both candidates out of the engine sentence', () => {
    assert.deepEqual(parseAmbiguousName(AMBIGUOUS), {
      name: 'lamp_hall',
      candidates: [
        { address: '0x00158d0000000001', model: 'LED1545G12' },
        { address: '0x00158d0000000003', model: 'TRADFRI bulb E27 WS' },
      ],
    });
  });

  it('keeps a candidate the engine named without a model', () => {
    // A group has no modelID, so `ambiguousEntityIssue` writes the address alone.
    const parsed = parseAmbiguousName(
      'entity #Flur# is ambiguous: 2 devices share that name (0x00158d0000000001, 0x0000000000000002); rename one or use its IEEE address',
    );
    assert.deepEqual(parsed.candidates, [
      { address: '0x00158d0000000001', model: '' },
      { address: '0x0000000000000002', model: '' },
    ]);
  });

  it('reads every candidate when three devices share the name', () => {
    const parsed = parseAmbiguousName(
      'entity #lamp_hall# is ambiguous: 3 devices share that name (0x1 (A), 0x2 (B), 0x3 (C)); rename one or use its IEEE address',
    );
    assert.equal(parsed.candidates.length, 3);
  });

  it('leaves a refusal about anything else unparsed', () => {
    assert.equal(parseAmbiguousName('invalid cron expression "0 25 * * *"'), undefined);
    assert.equal(parseAmbiguousName(''), undefined);
    assert.equal(parseAmbiguousName(undefined), undefined);
  });
});

describe('migrationView', () => {
  it('says nothing is refused, in one sentence, for a clean house', () => {
    const view = migrationView([{ name: 'Hall light', active: true }], [{ name: 'Evening' }]);
    assert.equal(view.total, 0);
    assert.deepEqual(view.groups, []);
    assert.deepEqual(view.other, []);
    assert.equal(view.summary, 'Nothing is refused. Every automation and scene the extension holds loaded.');
  });

  it('groups every rule refused for one name under that name', () => {
    const view = migrationView(
      [refusedAutomation('Hall light', AMBIGUOUS), refusedAutomation('Porch', AMBIGUOUS)],
      [refusedScene('Evening', AMBIGUOUS)],
    );
    assert.equal(view.total, 3);
    assert.equal(view.ambiguousCount, 3);
    assert.equal(view.names, 1);
    assert.equal(view.groups.length, 1);
    assert.equal(view.groups[0].name, 'lamp_hall');
    assert.equal(view.groups[0].items.length, 3);
    // The addresses the person picks between, shown once per name rather than per rule.
    assert.equal(view.groups[0].candidates[0].address, '0x00158d0000000001');
  });

  it('keeps each refused rule’s path so the person knows where the name sits', () => {
    const view = migrationView([refusedAutomation('Hall light', AMBIGUOUS, 'action[1].entity')], []);
    assert.equal(view.groups[0].items[0].path, 'action[1].entity');
  });

  it('separates two different duplicated names', () => {
    const other = AMBIGUOUS.replaceAll('lamp_hall', 'motion_hall');
    const view = migrationView([refusedAutomation('Hall light', AMBIGUOUS), refusedAutomation('Hall motion', other)], []);
    assert.equal(view.names, 2);
    assert.deepEqual(view.groups.map((group) => group.name), ['lamp_hall', 'motion_hall']);
  });

  it('lists a refusal for another reason without inventing a fix for it', () => {
    const view = migrationView([refusedAutomation('Bad cron', 'invalid cron expression "0 25 * * *"', 'trigger[0]')], []);
    assert.equal(view.total, 1);
    assert.equal(view.ambiguousCount, 0);
    assert.deepEqual(view.groups, []);
    assert.equal(view.other.length, 1);
    assert.match(view.summary, /1 rule was refused for another reason/);
  });

  it('counts rules and names apart in the summary', () => {
    const other = AMBIGUOUS.replaceAll('lamp_hall', 'motion_hall');
    const view = migrationView(
      [refusedAutomation('A', AMBIGUOUS), refusedAutomation('B', AMBIGUOUS), refusedAutomation('C', other)],
      [],
    );
    assert.equal(view.summary, '3 rules are refused because 2 friendly names match more than one device. Renaming one device per name releases every rule under it.');
  });

  it('ignores a summary the extension did not refuse', () => {
    const view = migrationView([{ name: 'Hall light', active: true, load_error: undefined }], [{ name: 'Evening' }]);
    assert.equal(view.total, 0);
  });
});
