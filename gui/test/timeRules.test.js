// What the console says about the owner's time rules: a clock time the host skips that day, a
// one-shot that is spent, and a sun trigger the extension refuses at save.
//
// The engine decides each rule and publishes the facts; these tests hold that the console states the
// time a trigger fires rather than the time it was written with, says a spent one-shot is spent,
// and carries the refusal sentence to the person who pressed Save.
process.env.TZ = 'Europe/Berlin';

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

import { nextFireView, shiftNote } from '../src/format.js';
import { saveDefinition } from '../src/saveFlow.js';

let server;
let components;

before(async () => {
  globalThis.document = { baseURI: 'http://localhost/' };
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  components = {
    AutomationList: (await server.ssrLoadModule('/src/components/AutomationList.vue')).default,
    AutomationDetail: (await server.ssrLoadModule('/src/components/AutomationDetail.vue')).default,
  };
});

after(async () => {
  await server?.close();
});

/**
 * @param {import('vue').Component} component component to render
 * @param {Record<string, unknown>} props its props
 * @returns {Promise<string>} the rendered markup
 */
function render(component, props) {
  return renderToString(createSSRApp({ render: () => h(component, props) }));
}

// The morning of the spring-forward day in Berlin: 02:30 does not exist, the engine fires at 03:00.
const NOW = Date.parse('2026-03-29T00:10:00.000Z');
const SKIPPED = {
  name: 'early',
  active: true,
  kind: 'time',
  next_fire: '2026-03-29T01:00:00.000Z',
  next_fire_shift: { written: '02:30:00', resolved: '03:00:00', zone: 'Europe/Berlin' },
  last_run: null,
  last_error: null,
  entities: [],
};
const ORDINARY = { ...SKIPPED, next_fire: '2026-03-30T00:30:00.000Z', next_fire_shift: undefined };
const DEFINITION = { trigger: [{ time: '02:30:00' }], action: [{ entity: 'lamp', payload: 'turn_on' }] };

/**
 * Strip tags so a test reads what a person reads.
 *
 * @param {string} html markup
 * @returns {string} the text
 */
function text(html) {
  return html.replace(/<!--.*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
}

describe('a clock time the host skips that day', () => {
  it('states the time it fires, and why, instead of the written one', () => {
    const note = shiftNote(SKIPPED);
    assert.equal(note.short, '03:00:00, not 02:30:00');
    assert.equal(
      note.sentence,
      'The clock in Europe/Berlin skips 02:30:00 that day. The trigger fires once, at 03:00:00, when the skipped hour ends, and not at the time it was written with.',
    );
  });

  it('says nothing on an ordinary day or about a summary that carries no shift', () => {
    assert.equal(shiftNote(ORDINARY, 'Europe/Berlin'), undefined);
    assert.equal(shiftNote({ active: true }, ''), undefined);
    assert.equal(shiftNote(undefined), undefined);
  });

  it('puts the resolved time in the list row and its tooltip', async () => {
    const html = await render(components.AutomationList, {
      automations: [SKIPPED],
      loaded: true,
      connected: true,
      now: NOW,
    });
    const read = text(html);
    assert.match(read, /03:00:00, not 02:30:00/, 'the cell and the small-screen line say it');
    assert.match(html, /title="[^"]*The clock in Europe\/Berlin skips 02:30:00 that day/, 'the tooltip carries the sentence');
  });

  it('puts the resolved time on the detail page', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'early',
      summary: SKIPPED,
      definition: DEFINITION,
      now: NOW,
    });
    assert.match(text(html), /The clock in Europe\/Berlin skips 02:30:00 that day\. The trigger fires once, at 03:00:00/);
  });

  it('leaves an ordinary day alone, on both screens', async () => {
    const list = await render(components.AutomationList, { automations: [ORDINARY], loaded: true, connected: true, now: NOW });
    const detail = await render(components.AutomationDetail, { name: 'early', summary: ORDINARY, definition: DEFINITION, now: NOW });
    for (const html of [list, detail]) assert.doesNotMatch(text(html), /skips|not 02:30:00/);
  });
});

describe('an execute_once automation the engine says is spent', () => {
  const SPENT = { name: 'morning', active: true, kind: 'time', spent_at: '2026-06-15T06:00:00.000Z', last_run: null, last_error: null, entities: [] };

  it('says it ran, that a restart does not run it again, and what arms it', () => {
    const view = nextFireView(SPENT, Date.parse('2026-06-16T06:00:00Z'));
    assert.equal(view.short, 'ran once, spent');
    assert.match(view.reason, /^Already ran at .+ and will not run again: it is set to run once, then stop until re-armed, and the extension remembers that across a restart and a Reload\. Saving it, or changing its definition, arms it again\.$/);
    assert.equal(view.at, undefined, 'and invents no next fire');
  });

  it('reads the same on the detail page', async () => {
    const html = await render(components.AutomationDetail, {
      name: 'morning',
      summary: SPENT,
      definition: { execute_once: true, trigger: [{ time: '08:00:00' }], action: [{ entity: 'lamp', payload: 'turn_on' }] },
      now: Date.parse('2026-06-16T06:00:00Z'),
    });
    assert.match(text(html), /Already ran at .+ and will not run again/);
  });
});

describe('a sun trigger the extension refuses at save', () => {
  it('carries the extension sentence to the person who pressed Save, and saves nothing', async () => {
    const refusal = {
      path: 'trigger[0]',
      message:
        'The sun event sunrise never occurs at latitude 90, longitude 0 at any time of the year, so this trigger could never fire; check the coordinates',
    };
    const saved = [];
    const api = {
      validate: async () => ({ valid: false, errors: [refusal] }),
      save: async (...args) => saved.push(args),
    };
    const result = await saveDefinition({
      api,
      creating: true,
      target: 'pole',
      next: { trigger: { time: 'sunrise', latitude: 90, longitude: 0 }, action: [{ entity: 'lamp', payload: 'turn_on' }] },
      names: [],
    });
    assert.equal(result.ok, false);
    assert.equal(
      result.error,
      'Could not save: Trigger 1 The sun event sunrise never occurs at latitude 90, longitude 0 at any time of the year, so this trigger could never fire; check the coordinates.',
      'the sentence reaches the console whole',
    );
    assert.deepEqual(saved, [], 'a refused definition is never sent to save');
  });
});
