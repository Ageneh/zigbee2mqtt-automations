import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { appendEvent, mergeHistory } from '../src/shellState.js';

// The feed renders through Vite's own pipeline and Vue's server renderer, so these are the real
// component and its real template. The select's own click behaviour is not exercised here; the
// filter is passed as a prop so both empty states can be rendered.
let server;
let EventFeed;

before(async () => {
  globalThis.document = { baseURI: 'http://localhost/' };
  server = await createServer({
    root: new URL('..', import.meta.url).pathname,
    server: { middlewareMode: true },
    appType: 'custom',
    logLevel: 'silent',
  });
  EventFeed = (await server.ssrLoadModule('/src/components/EventFeed.vue')).default;
});

after(async () => {
  await server?.close();
});

/**
 * @param {Record<string, unknown>} props component props
 * @returns {Promise<string>} the rendered markup
 */
function render(props) {
  return renderToString(createSSRApp({ render: () => h(EventFeed, props) }));
}

const AT = '2026-11-16T10:15:00.000Z';

const devices = [{ friendly_name: 'Kitchen Lamp', ieee_address: '0xabc' }];

describe('EventFeed', () => {
  it('describes each event type in words, with no JSON braces on screen', async () => {
    const html = await render({
      now: Date.parse(AT),
      events: [
        {
          type: 'triggered',
          name: 'evening lights',
          at: AT,
          trigger: { kind: 'event', entity: 'kitchen lamp', action: 'toggle' },
        },
        {
          type: 'ran',
          name: 'evening lights',
          at: AT,
          actions: [{ entity: 'kitchen lamp', payload: { state: 'ON' } }],
        },
        {
          type: 'conditions_failed',
          name: 'evening lights',
          at: AT,
          conditions: [{ detail: "{ entity: 'kitchen lamp', state: 'OFF' }" }],
        },
        {
          type: 'error',
          name: 'evening lights',
          at: AT,
          error: 'entity #kitchen lamp# not found',
        },
      ],
    });
    assert.doesNotMatch(html, /\{"/, 'a machine record reached the screen');
    assert.match(html, /kitchen lamp — action toggle/);
    assert.match(html, /kitchen lamp — state ON/);
    assert.match(html, /kitchen lamp — is “OFF”/);
    assert.doesNotMatch(html, /\{ entity/, 'the engine debug dump reached the screen');
    assert.match(html, /entity “kitchen lamp” not found/);
    assert.match(html, /conditions not met/);
  });

  it('holds the automation name off what it did with a separator, not a bare space', async () => {
    const html = await render({
      now: Date.parse(AT),
      events: [
        {
          type: 'ran',
          name: 'Hall light on motion',
          at: AT,
          actions: [{ entity: 'Living room lamp', payload: { state: 'ON' } }],
        },
      ],
    });
    assert.match(html, /<strong>Hall light on motion<\/strong><span class="fd-feed-sep" aria-hidden="true">·<\/span>/);
    assert.doesNotMatch(html, /<\/strong> Living room lamp/);
  });

  // G7: the separator exists only to hold the name apart from what happened. An event with nothing
  // to describe — an error whose message is empty is the case the engine publishes — used to render
  // a dangling "·" after the name.
  it('omits the separator and the line when there is nothing to describe', async () => {
    const html = await render({
      now: Date.parse(AT),
      events: [{ type: 'error', name: 'Evening scene', at: AT, error: '' }],
    });
    assert.doesNotMatch(html, /fd-feed-sep/, 'an empty description still rendered the separator');
    assert.match(html, /<strong>Evening scene<\/strong>/, 'the name is still shown');
  });

  it('resolves a device to its friendly name, and leaves one it does not know as written', async () => {
    const html = await render({
      now: Date.parse(AT),
      devices,
      events: [
        { type: 'error', name: 'evening lights', at: AT, error: 'entity #0xabc# did not answer' },
        { type: 'error', name: 'evening lights', at: AT, error: 'entity #0xdef# did not answer' },
      ],
    });
    assert.match(html, /entity “Kitchen Lamp” did not answer/);
    assert.match(html, /entity “0xdef” did not answer/);
    assert.doesNotMatch(html, /“0xabc”/);
  });

  it('says nothing has happened yet when no filter is chosen', async () => {
    const html = await render({ now: Date.parse(AT), events: [], automations: [{ name: 'evening lights' }] });
    assert.match(html, /Nothing yet\. Triggers, runs, failed conditions and errors appear here as they happen\./);
  });

  it('says the chosen automation has no events when a filter is chosen', async () => {
    const html = await render({
      now: Date.parse(AT),
      events: [],
      automations: [{ name: 'evening lights' }, { name: 'night light' }],
      filter: 'night light',
    });
    assert.match(html, /No events for “night light” yet\./);
    assert.doesNotMatch(html, /Nothing yet\./);
  });

  it('renders two errors that share a millisecond as two rows (W2-12)', async () => {
    const html = await render({
      now: Date.parse(AT),
      events: mergeHistory(
        [],
        [
          { type: 'error', name: 'evening lights', at: AT, error: 'device 1 did not answer' },
          { type: 'error', name: 'evening lights', at: AT, error: 'device 2 did not answer' },
        ],
      ),
    });
    assert.equal(html.match(/class="fd-feed-item"/g)?.length, 2);
    assert.match(html, /device 1 did not answer/);
    assert.match(html, /device 2 did not answer/);
  });

  // W10b: two genuine events identical in every field are two rows. They also need two list keys,
  // or Vue would collapse them into one row even though the feed kept both.
  it('renders two identical live events as two rows (W10b)', async () => {
    const event = { type: 'error', name: 'evening lights', at: AT, error: 'device did not answer' };
    const html = await render({
      now: Date.parse(AT),
      events: appendEvent(appendEvent([], event), { ...event }),
    });
    assert.equal(html.match(/class="fd-feed-item"/g)?.length, 2);
    // Two rows plus the one live-region sentence that announces the newest of them.
    assert.equal(html.match(/device did not answer/g)?.length, 3);
  });

  it('renders two identical history entries as two rows on load (W10b)', async () => {
    const event = { type: 'error', name: 'evening lights', at: AT, error: 'device did not answer' };
    const html = await render({ now: Date.parse(AT), events: mergeHistory([event, { ...event }], []) });
    assert.equal(html.match(/class="fd-feed-item"/g)?.length, 2);
  });

  it('renders two distinct events as two rows (positive control)', async () => {
    const html = await render({
      now: Date.parse(AT),
      events: [
        { type: 'error', name: 'evening lights', at: AT, error: 'device 1 did not answer' },
        { type: 'error', name: 'evening lights', at: AT, error: 'device 2 did not answer' },
      ],
    });
    assert.equal(html.match(/class="fd-feed-item"/g)?.length, 2);
    assert.match(html, /device 1 did not answer/);
    assert.match(html, /device 2 did not answer/);
  });

  it('announces the newest event in one narrow live region (W2-08)', async () => {
    const html = await render({
      now: Date.parse(AT),
      events: mergeHistory(
        [],
        [
          { type: 'ran', name: 'evening lights', at: '2026-11-16T10:10:00.000Z', actions: [] },
          { type: 'error', name: 'evening lights', at: AT, error: 'device did not answer' },
        ],
      ),
    });
    const region = html.match(/<span role="status" data-testid="event-announcement"[^>]*>([\s\S]*?)<\/span>/);
    assert.ok(region, 'the feed has its own live region');
    assert.match(region[1], /device did not answer/);
    // The whole section is no longer the live region.
    assert.doesNotMatch(html, /aria-live/);
  });

  it('keeps a bidi override out of the live region, as out of the visible text (F-5)', async () => {
    const html = await render({
      now: Date.parse(AT),
      events: [{ type: 'ran', name: 'safe \u202Eevil.exe\u202C tail', at: AT, actions: [] }],
    });
    const region = html.match(/<span role="status" data-testid="event-announcement"[^>]*>([\s\S]*?)<\/span>/);
    assert.ok(region, 'the feed has its own live region');
    assert.doesNotMatch(region[1], /[\u202A-\u202E\u2066-\u2069]/, 'a bidi control reached the announcement');
    assert.match(region[1], /evil\.exe/);
  });

  it('leaves only the rows of the chosen type (type filter)', async () => {
    const html = await render({
      now: Date.parse(AT),
      type: 'error',
      events: [
        { type: 'ran', name: 'evening lights', at: AT, actions: [] },
        { type: 'error', name: 'evening lights', at: AT, error: 'device did not answer' },
        { type: 'triggered', name: 'evening lights', at: AT, trigger: { entity: 'kitchen lamp', action: 'toggle' } },
      ],
    });
    assert.equal(html.match(/class="fd-feed-item"/g)?.length, 1);
    assert.match(html, /device did not answer/);
    assert.doesNotMatch(html, /action toggle/, 'a triggered row the type filter hides reached the feed');
    assert.doesNotMatch(html, /nothing to do/, 'a ran row the type filter hides reached the feed');
  });

  it('composes the type filter with the automation filter', async () => {
    const html = await render({
      now: Date.parse(AT),
      filter: 'evening lights',
      type: 'error',
      events: [
        { type: 'error', name: 'evening lights', at: AT, error: 'kitchen lamp did not answer' },
        { type: 'error', name: 'night light', at: AT, error: 'hall did not answer' },
        { type: 'ran', name: 'evening lights', at: AT, actions: [] },
      ],
    });
    assert.equal(html.match(/class="fd-feed-item"/g)?.length, 1);
    assert.match(html, /kitchen lamp did not answer/);
    assert.doesNotMatch(html, /hall did not answer/, 'an error for another automation reached the feed');
    assert.doesNotMatch(html, /nothing to do/, 'a run the type filter hides reached the feed');
  });

  it('names the type filter when it is what hides the rows', async () => {
    const html = await render({
      now: Date.parse(AT),
      type: 'error',
      events: [{ type: 'ran', name: 'evening lights', at: AT, actions: [] }],
    });
    assert.match(html, /No “error” events yet\./);
    assert.doesNotMatch(html, /Nothing yet\./, 'the feed claimed to be empty while rows were only hidden');
  });

  it('names the type, not only the automation, when both filters hide the rows', async () => {
    const html = await render({
      now: Date.parse(AT),
      filter: 'night light',
      type: 'error',
      events: [{ type: 'ran', name: 'night light', at: AT, actions: [] }],
    });
    assert.match(html, /No “error” events for “night light” yet\./);
    assert.doesNotMatch(html, /No events for “night light” yet\./, 'the automation was blamed for a type the filter hid');
  });

  it('announces the newest visible row, not one the type filter hides', async () => {
    const html = await render({
      now: Date.parse(AT),
      type: 'error',
      events: mergeHistory(
        [],
        [
          { type: 'error', name: 'evening lights', at: '2026-11-16T10:10:00.000Z', error: 'old device did not answer' },
          { type: 'ran', name: 'evening lights', at: AT, actions: [] },
        ],
      ),
    });
    const region = html.match(/<span role="status" data-testid="event-announcement"[^>]*>([\s\S]*?)<\/span>/);
    assert.ok(region, 'the feed has its own live region');
    assert.match(region[1], /old device did not answer/);
    assert.doesNotMatch(region[1], /nothing to do/, 'a hidden row was announced');
  });

  it('opens one date divider per calendar day and keeps each row’s clock time', async () => {
    const html = await render({
      now: Date.parse('2026-11-16T23:00:00.000Z'),
      events: [
        { type: 'error', name: 'evening lights', at: '2026-11-16T12:00:00.000Z', error: 'device did not answer' },
        { type: 'ran', name: 'evening lights', at: '2026-11-15T12:00:00.000Z', actions: [] },
      ],
    });
    const dividers = [...html.matchAll(/data-testid="event-day"[^>]*>([^<]*)</g)].map((match) => match[1]);
    assert.equal(dividers.length, 2, 'each day should open one divider');
    assert.ok(dividers.every((label) => label.trim() !== ''), 'a divider rendered with no date');
    // The divider places the rows; the rows are still there, one per event.
    assert.equal(html.match(/class="fd-feed-item"/g)?.length, 2);
  });

  it('opens a single divider when every row falls on the same day', async () => {
    const html = await render({
      now: Date.parse('2026-11-16T23:00:00.000Z'),
      events: [
        { type: 'error', name: 'evening lights', at: '2026-11-16T12:00:00.000Z', error: 'first' },
        { type: 'error', name: 'evening lights', at: '2026-11-16T11:00:00.000Z', error: 'second' },
      ],
    });
    assert.equal(html.match(/data-testid="event-day"/g)?.length, 1);
  });

  // A1: a bare select announces as "pop-up button" and the option text is the only clue. Both
  // filters carry a name a screen reader can read out.
  it('names both filter selects (A1)', async () => {
    const html = await render({ now: Date.parse(AT), events: [{ type: 'ran', name: 'evening lights', at: AT }] });
    assert.match(html, /<select[^>]*aria-label="Automation"/);
    assert.match(html, /<select[^>]*aria-label="Event type"/);
  });

  // A2: the region used to live inside the rows branch, so before the first event there was
  // nothing for a screen reader to watch.
  it('keeps its live region mounted over the empty feed (A2)', async () => {
    const html = await render({ now: Date.parse(AT), events: [] });
    const region = html.match(/<span role="status" data-testid="event-announcement"[^>]*>([\s\S]*?)<\/span>/);
    assert.ok(region, 'the empty feed has no live region');
    assert.match(region[1], /Nothing yet\. Triggers, runs, failed conditions and errors appear here as they happen\./);
  });

  it('says the filter that hides the rows in the same region (A2)', async () => {
    const html = await render({
      now: Date.parse(AT),
      events: [],
      automations: [{ name: 'night light' }],
      filter: 'night light',
    });
    const region = html.match(/<span role="status" data-testid="event-announcement"[^>]*>([\s\S]*?)<\/span>/);
    assert.ok(region, 'the empty feed has no live region');
    assert.match(region[1], /No events for “night light” yet\./);
  });

  // A4: an event the extension published without a type rendered the literal word "undefined" in
  // the pill and in the live region.
  it('shows a word instead of "undefined" for an event with no type (A4)', async () => {
    const html = await render({ now: Date.parse(AT), events: [{ name: 'Hall light on motion', at: AT }] });
    assert.doesNotMatch(html, /undefined/);
    assert.match(html, /<span class="fd-pill">event<\/span>/);
    const region = html.match(/<span role="status" data-testid="event-announcement"[^>]*>([\s\S]*?)<\/span>/);
    assert.ok(region, 'the feed has its own live region');
    assert.match(region[1], /^event: Hall light on motion/);
  });

  it('does not duplicate a live event that is already in the history it merged', () => {
    const event = { type: 'ran', name: 'evening lights', at: AT, actions: [] };
    const merged = mergeHistory([event], [event]);
    assert.equal(merged.length, 1);
    const later = { type: 'ran', name: 'evening lights', at: '2026-11-16T10:16:00.000Z', actions: [] };
    assert.equal(mergeHistory([event], [later, event]).length, 2);
  });
});
