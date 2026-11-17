import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { fromRow, toRow } from '../src/definitionModel.js';

// A number input's implicit step is 1, so Chrome reads a coordinate like 52.52 as invalid — "the
// two nearest valid values are 52 and 53" — and a future `checkValidity()` or `reportValidity()`
// would refuse to save a perfectly good automation. The report found both coordinate fields and
// elevation in that state, and the field painting `52,52` while the DOM held `52.52`.
//
// Two facts are checked here: the rendered inputs carry `step="any"`, and a decimal comma typed
// into one is saved as the number the field shows.

let server;
let DefinitionEditor;

before(async () => {
  // api.js resolves its request base from the document at module load; a server render needs the
  // same anchor. Nothing fetches, because onMounted does not run during a server render.
  globalThis.document = { baseURI: 'http://localhost/' };
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  DefinitionEditor = (await server.ssrLoadModule('/src/components/DefinitionEditor.vue')).default;
});

after(async () => {
  await server?.close();
});

const SUNSET = {
  trigger: [{ time: 'sunset', latitude: 52.52, longitude: 13.405, elevation: 34 }],
  action: [{ entity: 'lamp_hall', payload: 'turn_on' }],
};

describe('the coordinate fields accept the values the engine accepts', () => {
  it('marks latitude, longitude and elevation with step="any"', async () => {
    const html = await renderToString(
      createSSRApp({ render: () => h(DefinitionEditor, { name: 'Sunset lights', definition: SUNSET }) }),
    );
    const steps = (html.match(/step="any"/g) ?? []).length;
    assert.equal(steps, 3, 'one for latitude, one for longitude, one for elevation');
  });

  it('does not add a step to fields where an integer is what is wanted', async () => {
    const html = await renderToString(
      createSSRApp({
        render: () =>
          h(DefinitionEditor, {
            name: 'Hall light on motion',
            definition: { trigger: [{ entity: 'lamp', for: 30 }], action: [{ entity: 'lamp', payload: 'toggle' }] },
          }),
      }),
    );
    assert.doesNotMatch(html, /step="any"/);
  });

  it('shows a coordinate as the plain decimal the engine stores', async () => {
    const html = await renderToString(
      createSSRApp({ render: () => h(DefinitionEditor, { name: 'Sunset lights', definition: SUNSET }) }),
    );
    assert.match(html, /value="52\.52"/);
    assert.match(html, /value="13\.405"/);
  });
});

describe('a decimal comma is the same number', () => {
  it('saves a comma-separated latitude as its decimal value', () => {
    assert.deepEqual(fromRow({ latitude: '52,52', longitude: '13,405' }, ['latitude', 'longitude']), {
      latitude: 52.52,
      longitude: 13.405,
    });
  });

  it('saves a comma-separated elevation as its decimal value', () => {
    assert.deepEqual(fromRow({ elevation: '34,5' }, ['elevation']), { elevation: 34.5 });
  });

  it('round-trips an unchanged coordinate untouched', () => {
    const source = { latitude: 52.52 };
    const row = toRow(source, ['latitude']);
    assert.equal(row.latitude, '52.52');
    assert.deepEqual(fromRow(row, ['latitude'], source), { latitude: 52.52 });
  });

  it('leaves a comma in a count alone, where it is a typo and not a decimal separator', () => {
    assert.deepEqual(fromRow({ for: '3,0' }, ['for']), { for: Number.NaN });
  });
});
