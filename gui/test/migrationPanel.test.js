import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';

// The Migration screen rendered through Vite's own pipeline and Vue's server renderer: the real
// component with its real template, so an assertion quotes the copy a person reads.
let server;
let MigrationPanel;

before(async () => {
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  MigrationPanel = (await server.ssrLoadModule('/src/components/MigrationPanel.vue')).default;
});

after(async () => {
  await server?.close();
});

/**
 * @param {Record<string, unknown>} props the panel's props
 * @returns {Promise<string>} the rendered markup
 */
function render(props) {
  return renderToString(createSSRApp({ render: () => h(MigrationPanel, props) }));
}

/**
 * The rendered markup with the entities Vue escapes turned back into the characters a person sees.
 *
 * @param {string} html rendered markup
 * @returns {string} the same markup with text entities decoded
 */
function text(html) {
  return html.replaceAll('&#39;', "'").replaceAll('&quot;', '"').replaceAll('&amp;', '&').replaceAll('&#x27;', "'");
}

const AMBIGUOUS =
  'entity #lamp_hall# is ambiguous: 2 devices share that name (0x00158d0000000001 (LED1545G12), 0x00158d0000000003 (TRADFRI bulb E27 WS)); rename one or use its IEEE address';

const REFUSED_AUTOMATION = { name: 'Hall light on motion', active: false, kind: 'event', entities: [], load_error: { path: 'action[0].entity', message: AMBIGUOUS } };
const REFUSED_SCENE = { name: 'Evening', load_error: { path: 'entry[1]', message: AMBIGUOUS } };

/**
 * The engine's ambiguity sentence for a given duplicated name.
 *
 * @param {string} name the duplicated friendly name
 * @returns {string} the message
 */
function ambiguousFor(name) {
  return `entity #${name}# is ambiguous: 2 devices share that name (0x00158d0000000001 (LED1545G12), 0x00158d0000000003 (TRADFRI bulb E27 WS)); rename one or use its IEEE address`;
}

/**
 * Every `aria-labelledby` value in rendered markup, resolved against the ids it names.
 *
 * @param {string} html rendered markup
 * @returns {Array<{value: string, resolves: boolean}>} one entry per attribute
 */
function labelledby(html) {
  const ids = new Set([...html.matchAll(/\sid="([^"]*)"/g)].map((match) => match[1]));
  return [...html.matchAll(/aria-labelledby="([^"]*)"/g)].map((match) => ({
    value: match[1],
    resolves: match[1].split(/\s+/).every((token) => ids.has(token)),
  }));
}

describe('MigrationPanel', () => {
  it('says it has not read the state yet rather than that nothing is refused', async () => {
    const html = text(await render({ loaded: false }));
    assert.match(html, /has not read the automations and scenes yet/);
    assert.doesNotMatch(html, /Nothing is refused/);
  });

  it('says nothing is refused in one line when the house is clean', async () => {
    const html = text(await render({ loaded: true, automations: [{ name: 'Hall light', active: true }], scenes: [] }));
    assert.match(html, /Nothing is refused\. Every automation and scene the extension holds loaded\./);
    assert.doesNotMatch(html, /data-testid="migration-group"/);
    assert.doesNotMatch(html, /data-testid="migration-count"/);
  });

  it('lists the refused rule and scene under the name that refused them, with a count', async () => {
    const html = text(await render({ loaded: true, automations: [REFUSED_AUTOMATION], scenes: [REFUSED_SCENE] }));
    assert.match(html, /data-testid="migration-count"[^>]*>2 refused</);
    assert.match(html, /Hall light on motion/);
    assert.match(html, /Evening/);
    assert.equal(html.match(/data-testid="migration-group"/g).length, 1);
    assert.match(html, /“lamp_hall”/);
    assert.match(html, /2 devices share this name/);
  });

  it('shows both addresses so the person can pick one', async () => {
    const html = text(await render({ loaded: true, automations: [REFUSED_AUTOMATION], scenes: [] }));
    assert.match(html, /0x00158d0000000001/);
    assert.match(html, /0x00158d0000000003/);
    assert.match(html, /LED1545G12/);
  });

  it('states the fix in the householder’s words', async () => {
    const html = text(await render({ loaded: true, automations: [REFUSED_AUTOMATION], scenes: [] }));
    assert.match(html, /Rename one of these devices in Zigbee2MQTT/);
    assert.match(html, /by its address instead/);
  });

  it('shows where in the rule the name sits, in the console’s own wording', async () => {
    const html = text(await render({ loaded: true, automations: [REFUSED_AUTOMATION], scenes: [] }));
    // `humanise` is what every other surface uses for a path, so the screen reads `Action 1.entity`
    // rather than the engine's `action[0].entity`.
    assert.match(html, /Action 1\.entity/);
  });

  it('gives a name with a space and one with punctuation an id the section can be named by', async () => {
    const spaced = { name: 'Kitchen light', load_error: { path: 'action[0].entity', message: ambiguousFor('Küche & Flur (Licht)') } };
    const punctuated = { name: 'Hall light', load_error: { path: 'action[0].entity', message: ambiguousFor('Flur & Diele / Licht') } };
    const html = text(await render({ loaded: true, automations: [spaced, punctuated], scenes: [] }));

    assert.match(html, /Küche & Flur \(Licht\)/);
    const labelled = labelledby(html);
    assert.equal(labelled.length, 2); // one per duplicated name, both groups on screen
    for (const entry of labelled) {
      assert.doesNotMatch(entry.value, /\s/, `aria-labelledby "${entry.value}" must be a single id`);
      assert.ok(entry.resolves, `aria-labelledby "${entry.value}" must name an id that exists`);
    }
  });

  it('lists a refusal for another reason without a fix it does not have', async () => {
    const bad = { name: 'Bad cron', active: false, kind: 'time', entities: [], load_error: { path: 'trigger[0]', message: 'invalid cron expression "0 25 * * *"' } };
    const html = text(await render({ loaded: true, automations: [bad], scenes: [] }));
    assert.match(html, /Refused for another reason/);
    assert.match(html, /invalid cron expression/);
    assert.doesNotMatch(html, /Rename one of these devices/);
  });
});
