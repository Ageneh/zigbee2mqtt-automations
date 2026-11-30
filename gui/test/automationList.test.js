import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { createServer } from 'vite';
import { createSSRApp, h } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { filterAutomations, matchesAutomation } from '../src/automationFilter.js';

// The clock times a rendered stamp shows are the browser's zone, so the suite pins it: the settle
// lines state the time a trigger was due, and an assertion on them must not depend on the machine.
process.env.TZ = 'Europe/Berlin';

// The console's screens are rendered through Vite's own pipeline and Vue's server renderer, so
// these are the real components with their real templates — no jsdom, no second copy of the
// markup. What a server render cannot show is a click; the behaviour behind the clicks lives in
// definitionModel.js and is tested there.
let server;
let components;
// The component module itself, so the actions behind the row controls are the same functions the
// page calls — a server render cannot click.
let listModule;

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
  listModule = await server.ssrLoadModule('/src/components/AutomationList.vue');
  components = {
    AutomationList: listModule.default,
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

// A fixed clock: every relative time below is measured against this instant, so the assertions do
// not drift with the machine's own clock.
const NOW = Date.parse('2026-11-17T12:00:00.000Z');

const LONG_ERROR =
  'config validation error: action[0] payload_off is not a valid payload for #0x00158d0000000003#';

const DEVICES = [{ ieee_address: '0x00158d0000000003', friendly_name: 'Kitchen Plug' }];

const ROW = {
  name: 'evening lights',
  active: true,
  kind: 'event',
  next_fire: '2026-11-17T12:47:00.000Z',
  last_run: { at: '2026-11-17T11:48:00.000Z', outcome: 'ran' },
  last_error: { at: '2026-11-17T11:49:00.000Z', message: LONG_ERROR },
  entities: ['kitchen_plug'],
};

describe('AutomationList', () => {
  it('offers a way to create an automation (FIX-29)', async () => {
    const html = await render(components.AutomationList, { automations: [], loaded: true, listState: 'empty' });
    assert.match(html, />New automation</);
  });

  it('does not offer to create one before there is anything to automate (W2-09, O8)', async () => {
    // Disabled, and pointing at the shell's sentence rather than repeating it.
    const waiting = await render(components.AutomationList, { automations: [], listState: 'waiting' });
    assert.match(waiting, /<button[^>]*disabled[^>]*>New automation/);
    assert.match(waiting, /aria-describedby="list-state create-mode"/);
    assert.doesNotMatch(waiting, /Check that the extension is installed/);

    for (const listState of ['ready', 'empty']) {
      const html = await render(components.AutomationList, {
        automations: listState === 'ready' ? [{ name: 'evening lights', kind: 'event' }] : [],
        listState,
      });
      assert.doesNotMatch(html, /<button[^>]*disabled[^>]*>New automation/);
      // The shell has nothing to explain in these states, so the button points only at the
      // create page's own sentence.
      assert.match(html, /aria-describedby="create-mode"/);
      assert.doesNotMatch(html, /aria-describedby="[^"]*list-state/);
    }

    // The other states where the console cannot save either.
    for (const listState of ['offline', 'loading']) {
      const html = await render(components.AutomationList, { automations: [], listState });
      assert.match(html, /<button[^>]*disabled[^>]*>New automation/);
    }
  });

  it('shows no count until there is a number worth showing (W2-04)', async () => {
    const waiting = await render(components.AutomationList, { automations: [], listState: 'waiting' });
    assert.doesNotMatch(waiting, /class="fd-pill">0</);

    const empty = await render(components.AutomationList, { automations: [], listState: 'empty' });
    assert.match(empty, /class="fd-pill">0</);

    const ready = await render(components.AutomationList, {
      automations: [{ name: 'evening lights', kind: 'event' }],
      listState: 'ready',
    });
    assert.match(ready, /class="fd-pill">1</);
  });

  it('announces the list state in narrow live regions (W2-08)', async () => {
    const offline = await render(components.AutomationList, { automations: [], listState: 'offline' });
    assert.match(offline, /class="fd-empty" role="status"/);
    const loading = await render(components.AutomationList, { automations: [], listState: 'loading' });
    assert.match(loading, /class="fd-empty" role="status"/);
  });

  // W2-6: Clear empties the field and changes only the count, which a screen reader does not speak.
  // The region is mounted with the list so the first Clear is a change to an existing region.
  it('mounts a live region for a cleared filter', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ name: 'evening lights', active: true, kind: 'event' }],
      loaded: true,
      listState: 'ready',
      now: NOW,
    });
    assert.match(html, /<span class="fd-sr-only" role="status" data-testid="filter-announcement">/);
  });

  it('opens an automation from a real button (FIX-30)', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ name: 'evening lights', active: true, kind: 'event' }],
      loaded: true,
      listState: 'ready',
      now: NOW,
    });
    assert.match(html, /<button class="fd-linkish"[^>]*>evening lights<\/button>/);
  });

  it('gives a name of only whitespace a visible label so its row can be opened (W3 defect 9)', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ name: '   ', active: true, kind: 'event' }],
      loaded: true,
      listState: 'ready',
      now: NOW,
    });
    // The row still opens the automation's real name; only the words on screen are a placeholder.
    assert.match(html, /<button[^>]*>Unnamed automation<\/button>/);
    assert.match(html, /title="   "/);
  });

  it('renders each list state the shell hands it', async () => {
    const offline = await render(components.AutomationList, { automations: [], listState: 'offline' });
    assert.match(offline, /hasn&#39;t heard from Zigbee2MQTT yet/);
    assert.match(offline, /appears as soon as it publishes the automations/);

    const loading = await render(components.AutomationList, { automations: [], listState: 'loading' });
    assert.match(loading, /Loading automations/);

    const empty = await render(components.AutomationList, { automations: [], listState: 'empty' });
    assert.match(empty, /automations\.yaml has no automations yet/);
    assert.match(empty, /Press “New automation” to create one/);

    // The waiting and stale sentences belong to the shell, which knows the topic and the
    // connection; the list must not say them a second time.
    const waiting = await render(components.AutomationList, { automations: [], listState: 'waiting' });
    assert.doesNotMatch(waiting, /fd-empty/);

    const stale = await render(components.AutomationList, {
      automations: [ROW],
      listState: 'stale',
      devices: DEVICES,
      now: NOW,
    });
    assert.match(stale, /data-testid="automations"/);
  });

  it('measures relative times against the supplied clock, not the wall clock', async () => {
    const html = await render(components.AutomationList, {
      automations: [ROW],
      loaded: true,
      listState: 'ready',
      devices: DEVICES,
      now: NOW,
    });
    assert.match(html, /in 47 min/);
    assert.match(html, /12 min ago/);
    // Seconds are what wrapped the cell onto three lines; no cell shows a clock time any more.
    // The tooltips keep the full stamp, so they are stripped before the check.
    const cellText = html.replace(/\stitle="[^"]*"/g, '');
    assert.doesNotMatch(cellText, /\d{1,2}:\d{2}:\d{2}/);
    // The absolute stamp survives as the tooltip, so the row still answers "when exactly".
    assert.match(html, /title="[^"]*\d{1,2}:\d{2}/);
  });

  it('keeps the last error readable in the narrow layout (O6)', async () => {
    const html = await render(components.AutomationList, {
      automations: [ROW],
      loaded: true,
      listState: 'ready',
      devices: DEVICES,
      now: NOW,
    });
    // The sub-line is the element the ≤900 px stylesheet reveals; the columns it replaces are
    // hidden at that width, so this text is the only error the narrow screen has.
    const sub = html.match(/<div class="fd-row-sub"[^>]*>[\s\S]*?<\/div>/g) ?? [];
    assert.ok(sub.length >= 2, 'the row carries a sub-line for the times and one for the error');
    const errorLine = sub.find((block) => block.includes('Last error'));
    assert.ok(errorLine, 'the error sub-line is present');
    assert.match(
      errorLine,
      /Last error 11 min ago Action 1 payload off is not a valid payload for “Kitchen Plug”/,
    );
    assert.match(errorLine, /data-testid="last-error"/);
    // The narrow line repeats the times too, in the same order the hidden columns had them.
    const timeLine = sub.find((block) => block.includes('Next fire'));
    assert.match(timeLine, /Next fire<\/span><span>in 47 min/);
    assert.match(timeLine, /12 min ago<\/span><span>· ran/);
  });

  it('humanises the engine text and never prints its log syntax', async () => {
    const html = await render(components.AutomationList, {
      automations: [ROW],
      loaded: true,
      listState: 'ready',
      devices: DEVICES,
      now: NOW,
    });
    assert.match(html, /“Kitchen Plug”/);
    assert.doesNotMatch(html, /#0x00158d0000000003#/);
    assert.doesNotMatch(html, /payload_off/);
    assert.doesNotMatch(html, /config validation error/);
  });

  it('keeps a long error string inside its cell instead of widening the row', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ ...ROW, last_error: { at: ROW.last_error.at, message: `${LONG_ERROR} ${'x'.repeat(400)}` } }],
      loaded: true,
      listState: 'ready',
      devices: DEVICES,
      now: NOW,
    });
    // `.fd-truncate` caps the cell's width and ellipsises; the full text stays in the title.
    const cell = html.match(/<div class="fd-muted fd-truncate"[\s\S]*?<\/div>/);
    assert.ok(cell, 'the long message is rendered inside the truncating cell');
    assert.match(cell[0], /x{400}/);
    assert.match(cell[0], /title="Action 1 payload off/);
  });

  it('renders a name carrying bidi and control characters with a visible placeholder (F7)', async () => {
    const hostile = { ...ROW, name: 'In\u202evoice\u0000' };
    const html = await render(components.AutomationList, {
      automations: [hostile],
      loaded: true,
      listState: 'ready',
      devices: DEVICES,
      now: NOW,
    });
    assert.match(html, /In\uFFFDvoice\uFFFD/);
    assert.equal(html.includes('\u202e'), false);
    assert.equal(html.includes('\u0000'), false);
  });

  it('labels the kind column by what it is, not what it does', async () => {
    const html = await render(components.AutomationList, {
      automations: [ROW],
      loaded: true,
      listState: 'ready',
      devices: DEVICES,
      now: NOW,
    });
    assert.match(html, /<th scope="col">Type<\/th>/);
    assert.doesNotMatch(html, /<th[^>]*>Trigger<\/th>/);
  });
});

describe('a trigger the clock carried past is not an error', () => {
  // The engine publishes the class beside the record: a late fire and a missed one are its rules
  // working. Both must stay visible — a trigger that misses every night is a real fault — so the
  // row states what happened in the warning voice, and only a failure wears the critical pill.
  const MISSED = {
    ...ROW,
    last_run: { at: '2026-11-16T20:00:00.000Z', outcome: 'ran' },
    last_error: {
      at: '2026-11-17T11:30:00.000Z',
      kind: 'missed',
      message: 'time trigger 13:00:00 should have fired at 13:00:00, the clock passed it by 30 min; skipped as missed',
      trigger: { time: '13:00:00', due_at: '2026-11-17T11:00:00.000Z' },
    },
  };
  const LATE = {
    ...ROW,
    last_error: {
      at: '2026-11-17T11:35:00.000Z',
      kind: 'late',
      message: 'time trigger 13:30:00 should have fired at 13:30:00, the clock passed it by 300 s; running it late',
      trigger: { time: '13:30:00', due_at: '2026-11-17T11:30:00.000Z', late_ms: 300_000 },
    },
  };

  /**
   * @param {string} html rendered markup
   * @returns {string} the markup with tags stripped, whitespace collapsed
   */
  function text(html) {
    return html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  }

  it('says a missed trigger did not run, and warns rather than fails', async () => {
    const html = await render(components.AutomationList, { automations: [MISSED], loaded: true, listState: 'ready', now: NOW });
    assert.match(text(html), /Missed 30 min ago The 13:00:00 trigger did not run: it was skipped as missed\./);
    assert.doesNotMatch(text(html), /should have fired|Last error 30 min ago/);
    assert.doesNotMatch(html, /data-testid="last-error"/, 'it is not filed as an error');
    assert.match(html, /fd-pill--warn/, 'the lateness stays visible');
    assert.doesNotMatch(html, /fd-pill--crit/, 'a missed trigger must not wear the critical pill');
  });

  it('says a late trigger fired late and how late, and warns rather than fails', async () => {
    const html = await render(components.AutomationList, { automations: [LATE], loaded: true, listState: 'ready', now: NOW });
    assert.match(text(html), /Ran late 25 min ago The 13:30:00 trigger fired 5 min late\./);
    assert.doesNotMatch(text(html), /should have fired|Last error 25 min ago/);
    assert.doesNotMatch(html, /data-testid="last-error"/, 'it is not filed as an error');
    assert.match(html, /fd-pill--warn/);
    assert.doesNotMatch(html, /fd-pill--crit/);
  });

  it('calls the column what it now carries: a failure or a note', async () => {
    // The heading framed an intended behaviour as a fault, which is the framing the change exists to
    // remove. The pill colours still say which of the two a row is.
    const html = await render(components.AutomationList, { automations: [LATE], loaded: true, listState: 'ready', now: NOW });
    assert.match(html, /<th scope="col">Last error or note<\/th>/);
    assert.doesNotMatch(html, /<th scope="col">Last error<\/th>/);
    assert.match(text(html), /Ran late 25 min ago/);
  });

  it('still renders a genuine error as an error, in the critical pill', async () => {
    // The positive control: the class decides the rendering, so a save refusal reads exactly as it
    // did before the change.
    const html = await render(components.AutomationList, { automations: [ROW], loaded: true, listState: 'ready', devices: DEVICES, now: NOW });
    assert.match(text(html), /Last error 11 min ago Action 1 payload off is not a valid payload/);
    assert.match(html, /fd-pill--crit/);
    assert.match(html, /data-testid="last-error"/);
  });

  it('treats a record with no class as a failure, as an older extension publishes it', async () => {
    const legacy = { ...ROW, last_error: { at: ROW.last_error.at, message: LONG_ERROR } };
    const html = await render(components.AutomationList, { automations: [legacy], loaded: true, listState: 'ready', devices: DEVICES, now: NOW });
    assert.match(text(html), /Last error 11 min ago Action 1 payload off/);
    assert.match(html, /fd-pill--crit/);
  });
});

describe('the automations list filter', () => {
  // A house that outgrew one screen: 29 automations is what the scout measured, and 18 of them sat
  // below the fold. Three stand in for them here, one matching by name, one by an entity id only.
  const MANY = [
    { name: 'evening lights', active: true, kind: 'time', entities: ['kitchen_plug'] },
    { name: 'night light', active: false, kind: 'event', entities: ['motion_hall'] },
    { name: 'terrace shade', active: true, kind: 'event', entities: ['contact_terrace'] },
  ];

  /**
   * @param {Record<string, unknown>} props overrides on the ready list of three automations
   * @returns {Promise<string>} the rendered markup
   */
  function renderMany(props = {}) {
    return render(components.AutomationList, { automations: MANY, loaded: true, listState: 'ready', now: NOW, ...props });
  }

  it('narrows the rows a keystroke at a time', async () => {
    // The matching is driven by the string a person types, one key at a time, which a server
    // render cannot do through the input itself.
    const typed = ['', 'n', 'ni', 'nig', 'nigh', 'night'];
    const names = typed.map((query) => filterAutomations(MANY, query).map((automation) => automation.name));
    assert.deepEqual(names, [
      ['evening lights', 'night light', 'terrace shade'],
      // `n` still keeps `terrace shade`: its entity id is `contact_terrace`.
      ['evening lights', 'night light', 'terrace shade'],
      ['evening lights', 'night light'],
      ['night light'],
      ['night light'],
      ['night light'],
    ]);

    const html = await renderMany({ filter: 'night' });
    assert.match(html, /<button[^>]*>night light<\/button>/);
    assert.doesNotMatch(html, />evening lights<\/button>/);
    assert.doesNotMatch(html, />terrace shade<\/button>/);
  });

  it('matches case-insensitively and covers entity ids', () => {
    assert.deepEqual(
      filterAutomations(MANY, 'EVENING').map((automation) => automation.name),
      ['evening lights'],
    );
    // `Motion_Hall` is only an entity id: the row still has to be found by it.
    assert.deepEqual(
      filterAutomations(MANY, 'Motion_Hall').map((automation) => automation.name),
      ['night light'],
    );
    assert.deepEqual(
      filterAutomations(MANY, 'kitchen').map((automation) => automation.name),
      ['evening lights'],
    );
    // A row the extension published without entities is matched by name, not crashed on.
    assert.equal(matchesAutomation({ name: 'plain' }, 'PLAIN'), true);
    assert.equal(matchesAutomation({ name: 'plain' }, 'kitchen'), false);
  });

  it('clearing restores the whole list', async () => {
    // The same array, so clearing cannot reorder or copy the rows.
    assert.equal(filterAutomations(MANY, ''), MANY);
    assert.equal(filterAutomations(MANY, '   '), MANY);

    const cleared = await renderMany({ filter: '' });
    for (const automation of MANY) assert.match(cleared, new RegExp(`>${automation.name}</button>`));
    assert.match(cleared, /class="fd-pill">3</);
    assert.doesNotMatch(cleared, /automation-stats-note/);
  });

  it('says nothing matches, and offers the way back, instead of an empty table', async () => {
    const html = await renderMany({ filter: 'zzz' });
    assert.match(html, /data-testid="automation-empty"/);
    assert.match(html, /No automation matches “zzz”/);
    assert.match(html, /<button[^>]*aria-label="Clear the filter"[^>]*>Clear the filter<\/button>/);
    // Not an empty table frame and not three zeroes that read as "you have none".
    assert.doesNotMatch(html, /data-testid="automations"/);
    assert.doesNotMatch(html, /data-testid="automation-stats"/);
  });

  it('counts what the filter left, and says so', async () => {
    const html = await renderMany({ filter: 'night' });
    assert.match(html, /data-testid="automation-stats"/);
    assert.match(html, /<span class="fd-stat__label">automations<\/span>\s*<span class="fd-stat__value">1<\/span>/);
    assert.match(html, /<span class="fd-stat__label">active<\/span>\s*<span class="fd-stat__value">0<\/span>/);
    assert.match(html, /<span class="fd-stat__label">inactive<\/span>\s*<span class="fd-stat__value">1<\/span>/);
    assert.match(html, /data-testid="automation-stats-note"/);
    assert.match(html, /Counting the 1\s+automation that matches\s+“night”/);
    // The count beside the heading agrees with the strip rather than claiming the whole list.
    assert.match(html, /class="fd-pill">1 of 3</);
  });

  it('counts the whole list, without a note, when nothing is filtered', async () => {
    const html = await renderMany();
    assert.match(html, /<span class="fd-stat__label">automations<\/span>\s*<span class="fd-stat__value">3<\/span>/);
    assert.match(html, /<span class="fd-stat__label">active<\/span>\s*<span class="fd-stat__value">2<\/span>/);
    assert.doesNotMatch(html, /automation-stats-note/);
  });

  it('leaves the state sentences to the shell, filter or not', async () => {
    // The filter applies to rows. A console that has heard nothing still says so, and offers no
    // input that could only narrow an empty list.
    const offline = await render(components.AutomationList, { automations: [], listState: 'offline', filter: 'night' });
    assert.match(offline, /hasn&#39;t heard from Zigbee2MQTT yet/);
    assert.doesNotMatch(offline, /automation-empty/);
    assert.doesNotMatch(offline, /data-testid="automation-filter"/);

    const stale = await renderMany({ listState: 'stale', filter: 'night' });
    assert.match(stale, /data-testid="automations"/);
    assert.doesNotMatch(stale, /automation-empty/);
  });

  it('keeps a filtered row opening the automation it names', async () => {
    const html = await renderMany({ filter: 'terrace' });
    assert.match(html, /<button class="fd-linkish"[^>]*aria-label="terrace shade"[^>]*>terrace shade<\/button>/);
  });

  it('offers the filter only where there are rows to narrow', async () => {
    const ready = await renderMany();
    assert.match(ready, /data-testid="automation-filter"/);
    assert.match(ready, /placeholder="Filter by name or entity"/);
    // The clear affordance appears with a filter, not before one.
    assert.doesNotMatch(ready, /Clear the filter/);

    const filtered = await renderMany({ filter: 'night' });
    assert.match(filtered, /aria-label="Clear the filter"/);

    for (const listState of ['empty', 'loading', 'waiting']) {
      const html = await render(components.AutomationList, { automations: [], listState });
      assert.doesNotMatch(html, /automation-filter/);
    }
  });
});

describe('turning an automation on or off from its row', () => {
  const ACTIVE = { name: 'evening lights', active: true, kind: 'event' };
  const INACTIVE = { name: 'night light', active: false, kind: 'event' };
  const SERVER_REFUSAL = 'Only an administrator can change automations.';

  /**
   * The row actions, with plain handles standing in for the page's refs.
   *
   * @param {Record<string, any>} api the request layer the actions call
   * @param {Record<string, any>} [props] the list's props, so the capability answer can be pinned
   * @returns {{toggle: Function, busy: Record<string, any>, errors: Record<string, any>,
   *   results: Record<string, any>}} the action and the handles it writes
   */
  function actions(api, props = {}) {
    const busy = {};
    const errors = {};
    const results = {};
    const { toggle } = listModule.createListActions({ api, props, state: { busy, errors, results } });
    return { toggle, busy, errors, results };
  }

  /**
   * A request layer that records what it was asked and answers at once.
   *
   * @returns {{api: object, calls: Array<[string, string]>}} the layer and its record
   */
  function recordingApi() {
    const calls = [];
    return {
      calls,
      api: {
        enable: async (name) => { calls.push(['enable', name]); },
        disable: async (name) => { calls.push(['disable', name]); },
      },
    };
  }

  it('offers Disable on an active row, naming the automation, and calls disable with it', async () => {
    const html = await render(components.AutomationList, {
      automations: [ACTIVE],
      loaded: true,
      listState: 'ready',
      now: NOW,
    });
    assert.match(html, /<button[^>]*aria-label="Disable evening lights"[^>]*>Disable<\/button>/);

    const { api, calls } = recordingApi();
    const { toggle, errors } = actions(api);
    await toggle(ACTIVE);
    assert.deepEqual(calls, [['disable', 'evening lights']]);
    assert.deepEqual(errors, {});
  });

  it('offers Enable on an inactive row and calls enable with it', async () => {
    const html = await render(components.AutomationList, {
      automations: [INACTIVE],
      loaded: true,
      listState: 'ready',
      now: NOW,
    });
    assert.match(html, /<button[^>]*aria-label="Enable night light"[^>]*>Enable<\/button>/);

    const { api, calls } = recordingApi();
    const { toggle } = actions(api);
    await toggle(INACTIVE);
    assert.deepEqual(calls, [['enable', 'night light']]);
  });

  it('refuses a caller without mutation rights beside the row, and sends nothing', async () => {
    const { api, calls } = recordingApi();
    const { toggle, errors } = actions(api, { canMutate: false, refusal: SERVER_REFUSAL });
    await toggle(ACTIVE);
    assert.deepEqual(calls, [], 'no request goes out for a caller the server would refuse');
    assert.deepEqual(errors['evening lights'], { kind: 'refusal', message: SERVER_REFUSAL });

    // A server that answered without a sentence of its own still leaves a person something to read.
    const bare = actions(api, { canMutate: false });
    await bare.toggle(INACTIVE);
    assert.match(bare.errors['night light'].message, /cannot change anything from this console/);
    assert.deepEqual(calls, []);
  });

  it('leaves the pill as published and shows the failure when the request is refused', async () => {
    const api = {
      enable: async () => {},
      disable: async () => { throw new Error('The extension refused the write: unknown automation.'); },
    };
    const { toggle, busy, errors } = actions(api);
    await toggle(ACTIVE);
    assert.deepEqual(errors['evening lights'], {
      kind: 'failure',
      message: 'The extension refused the write: unknown automation.',
    });
    assert.deepEqual(busy, {}, 'the row is usable again after the failure');

    // The list never wrote `active`, so the row still says what the extension published.
    const html = await render(components.AutomationList, {
      automations: [ACTIVE],
      loaded: true,
      listState: 'ready',
      now: NOW,
    });
    assert.match(html, /fd-pill--ok[^>]*>\s*active\s*</);
  });

  it('keeps two rows in flight independently', async () => {
    const release = {};
    const calls = [];
    const api = {
      enable: (name) => new Promise((resolve) => { calls.push(['enable', name]); release[name] = resolve; }),
      disable: (name) => new Promise((resolve) => { calls.push(['disable', name]); release[name] = resolve; }),
    };
    const { toggle, busy } = actions(api);

    const first = toggle(ACTIVE);
    const second = toggle(INACTIVE);
    assert.deepEqual(calls, [['disable', 'evening lights'], ['enable', 'night light']]);
    assert.equal(busy['evening lights'], true);
    assert.equal(busy['night light'], true);

    // A second press on a row already in flight sends nothing more.
    await toggle(ACTIVE);
    assert.equal(calls.length, 2);

    release['evening lights']();
    await first;
    assert.equal(busy['evening lights'], undefined, 'the finished row is usable again');
    assert.equal(busy['night light'], true, 'the other row is still in flight');

    release['night light']();
    await second;
    assert.deepEqual(busy, {});
  });

  it('shows the refusal without navigating away or opening the automation', async () => {
    // The control lives in the row's own cell, and the row is opened by its name button only, so a
    // press on the control cannot reach the open handler. The markup is the evidence: the two are
    // separate buttons.
    const html = await render(components.AutomationList, {
      automations: [ACTIVE],
      loaded: true,
      listState: 'ready',
      canMutate: false,
      now: NOW,
    });
    assert.match(html, /<button class="fd-linkish"[^>]*aria-label="evening lights"[^>]*>evening lights<\/button>/);
    assert.match(html, /<button[^>]*aria-label="Disable evening lights"[^>]*>Disable<\/button>/);
  });

  // T1: a write that works used to say nothing. The result is shown where the person pressed, in
  // the verb the control carries, and inside its own live region so a screen reader hears it.
  it('says what the press did, at the row, when the write succeeds', async () => {
    const { api } = recordingApi();
    const { toggle, errors, results } = actions(api);
    await toggle(ACTIVE);
    assert.deepEqual(results, { 'evening lights': { message: 'Disabled “evening lights”.' } });
    assert.deepEqual(errors, {}, 'a success is not filed as an error');

    const html = await render(components.AutomationList, {
      automations: [ACTIVE],
      loaded: true,
      listState: 'ready',
      now: NOW,
      toggleFeedback: { results },
    });
    assert.match(html, /role="status"[^>]*data-testid="automation-toggle-result"/);
    assert.match(html, /Disabled “evening lights”\./);
  });

  it('says Enable in the past tense for an inactive row', async () => {
    const { api } = recordingApi();
    const { toggle, results } = actions(api);
    await toggle(INACTIVE);
    assert.deepEqual(results, { 'night light': { message: 'Enabled “night light”.' } });
  });

  // F10: the extension refuses this rule at load, so it stays unarmed whatever the file says. The
  // press still records the owner's wish, and the row says plainly that nothing will fire yet.
  it('says a refused rule will not fire, and repeats the reason, when it is enabled', async () => {
    const refused = {
      name: 'hall light',
      active: false,
      kind: 'event',
      load_error: { path: 'trigger[0]', message: 'entity #lamp_hall# is ambiguous: 2 devices share that name' },
    };
    const { api, calls } = recordingApi();
    const { toggle, errors, results } = actions(api);
    await toggle(refused);
    assert.deepEqual(calls, [['enable', 'hall light']]);
    assert.deepEqual(errors, {}, 'the press is not filed as an error');
    const { message } = results['hall light'];
    assert.match(message, /^Enabled “hall light”, but it will not fire until the refusal is fixed\./);
    assert.match(message, /Trigger 1/, 'the reason is in the console’s words');
    assert.match(message, /lamp hall/, 'the refused name is named');

    // It reaches the person in the row's live region, like every other press result.
    const html = await render(components.AutomationList, {
      automations: [refused],
      loaded: true,
      listState: 'ready',
      now: NOW,
      toggleFeedback: { results },
    });
    assert.match(html, /role="status"[^>]*data-testid="automation-toggle-result"/);
    assert.match(html, /will not fire until the refusal is fixed/);
  });

  it('keeps the refusal and the failure at the row inside a live region', async () => {
    for (const feedback of [
      { errors: { 'evening lights': { kind: 'refusal', message: SERVER_REFUSAL } }, results: {} },
      { errors: { 'evening lights': { kind: 'failure', message: 'The extension refused the write.' } }, results: {} },
    ]) {
      const html = await render(components.AutomationList, {
        automations: [ACTIVE],
        loaded: true,
        listState: 'ready',
        now: NOW,
        toggleFeedback: feedback,
      });
      assert.match(html, /role="alert"[^>]*data-testid="automation-toggle-(refusal|error)"/);
      assert.doesNotMatch(html, /automation-toggle-result/);
    }
  });

  it('drops a standing result when the next press is refused or fails', async () => {
    const { api } = recordingApi();
    const state = { busy: {}, errors: {}, results: {} };
    const { toggle } = listModule.createListActions({ api, props: {}, state });
    await toggle(INACTIVE);
    assert.ok(state.results['night light'], 'the first press said what it did');

    const refused = listModule.createListActions({ api, props: { canMutate: false }, state });
    await refused.toggle(INACTIVE);
    assert.equal(state.results['night light'], undefined, 'the stale success is gone');
    assert.equal(state.errors['night light'].kind, 'refusal');

    const failing = {
      enable: async () => { throw new Error('The extension refused the write.'); },
      disable: async () => {},
    };
    const state2 = { busy: {}, errors: {}, results: { 'night light': { message: 'Enabled “night light”.' } } };
    const { toggle: toggle2 } = listModule.createListActions({ api: failing, props: {}, state: state2 });
    await toggle2(INACTIVE);
    assert.equal(state2.results['night light'], undefined);
    assert.equal(state2.errors['night light'].kind, 'failure');
  });
});

// T5: the boundary is deliberate, and the silence about it was the defect. One sentence, on the
// surface, above the rows, on every state of the page.
describe('the list says where devices are switched (T5)', () => {
  const SENTENCE = 'Devices are switched in Home Assistant, not in this console; this page only sets up automations.';

  it('carries the sentence in every list state, not behind a disclosure', async () => {
    for (const props of [
      { automations: [], listState: 'offline' },
      { automations: [], listState: 'waiting' },
      { automations: [], listState: 'empty' },
      { automations: [{ name: 'evening lights', active: true, kind: 'event' }], loaded: true, listState: 'ready', now: NOW },
    ]) {
      const html = await render(components.AutomationList, props);
      assert.match(html, /data-testid="console-boundary"/);
      assert.match(html, new RegExp(SENTENCE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
      assert.doesNotMatch(html, /<details/);
    }
  });

  it('places it above the rows, so it is read before the table', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ name: 'evening lights', active: true, kind: 'event' }],
      loaded: true,
      listState: 'ready',
      now: NOW,
    });
    assert.ok(html.indexOf('console-boundary') < html.indexOf('data-testid="automations"'));
  });
});

// F7: the row's entity line names what the rule uses — the entities its trigger names and the ones
// its actions switch — and says so, so a switched lamp does not read as a trigger.
describe('the row names every entity the rule uses (F7)', () => {
  it('lists trigger and action entities under one word, without claiming a trigger', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ name: 'evening lights', active: true, kind: 'event', entities: ['motion_hall', 'lamp_hall'] }],
      loaded: true,
      listState: 'ready',
      now: NOW,
    });
    assert.match(html, /Uses motion_hall, lamp_hall/);
  });
});

// F8: a rule whose conditions keep failing used to publish the same row as one that never fired.
describe('a rule blocked by a condition does not look idle (F8)', () => {
  const BLOCKED_AT = '2026-11-17T11:40:00.000Z';

  it('says the trigger fired and a condition stopped it, where a never-fired row shows an em dash', async () => {
    const blocked = await render(components.AutomationList, {
      automations: [
        { name: 'gate', active: true, kind: 'event', last_blocked: { at: BLOCKED_AT, condition_index: 1 } },
      ],
      loaded: true,
      listState: 'ready',
      now: NOW,
    });
    assert.match(blocked, /Triggered, but condition 2 did not hold, so nothing ran\./);
    assert.match(blocked, /data-testid="last-blocked"/);

    const idle = await render(components.AutomationList, {
      automations: [{ name: 'gate', active: true, kind: 'event' }],
      loaded: true,
      listState: 'ready',
      now: NOW,
    });
    assert.doesNotMatch(idle, /last-blocked|did not hold/);
  });
});

// W5: the two facts the list used to hide — a rule the extension refused at load, and a rule blocked
// because a device is offline — are on the row, not only in a tooltip a phone never opens.
describe('the row says what the extension refused and why a block did not hold', () => {
  it('shows a load refusal in the row, with both devices an ambiguous name picked out', async () => {
    const html = await render(components.AutomationList, {
      automations: [
        {
          name: 'hall light',
          active: false,
          kind: 'event',
          load_error: { path: 'trigger[0].entity', message: 'entity #lamp_hall# names 0x00158d0000000001 and 0x00158d0000000003' },
        },
      ],
      loaded: true,
      listState: 'ready',
      now: NOW,
    });
    assert.match(html, /data-testid="load-error"/);
    assert.match(html, /Not armed: the extension rejected it when it loaded it/);
    assert.match(html, /names 0x00158d0000000001 and 0x00158d0000000003/);
  });

  it('shows why a blocked rule did not hold, in the engine’s own words', async () => {
    const html = await render(components.AutomationList, {
      automations: [
        {
          name: 'hall light',
          active: true,
          kind: 'event',
          last_blocked: {
            at: '2026-11-17T11:40:00.000Z',
            condition_index: 0,
            reason: "entity #Kitchen Plug# attribute 'state' is 'unavailable'",
          },
        },
      ],
      devices: DEVICES,
      loaded: true,
      listState: 'ready',
      now: NOW,
    });
    assert.match(html, /data-testid="last-blocked"/);
    assert.match(html, /condition 1 did not hold/);
    assert.match(html, /Entity “Kitchen Plug” attribute/);
    assert.match(html, /unavailable/);
  });
});

// F4: Enable and Disable carry the hash the row was drawn from, so a toggle cannot silently write
// over a version saved since, and the refusal is said in the console's words.
describe('a toggle carries the row hash and refuses a stale one (F4)', () => {
  it('sends the definition hash the row was rendered from', async () => {
    const calls = [];
    const api = {
      enable: async (name, hash) => { calls.push(['enable', name, hash]); },
      disable: async (name, hash) => { calls.push(['disable', name, hash]); },
    };
    const state = { busy: {}, errors: {}, results: {} };
    const { toggle } = listModule.createListActions({ api, props: {}, state });
    await toggle({ name: 'evening lights', active: true, definition_hash: 'abc123' });
    assert.deepEqual(calls, [['disable', 'evening lights', 'abc123']]);
  });

  it('says the file changed, not the engine sentence, when the hash is stale', async () => {
    const api = {
      enable: async () => { throw new Error('definition changed since it was read'); },
      disable: async () => {},
    };
    const state = { busy: {}, errors: {}, results: {} };
    const { toggle } = listModule.createListActions({ api, props: {}, state });
    await toggle({ name: 'night light', active: false, definition_hash: 'stale' });
    assert.deepEqual(state.errors['night light'], {
      kind: 'failure',
      message: 'Not changed: the rule was edited elsewhere since this page loaded it. Reload, then try again.',
    });
  });
});

describe('AutomationList — creating inactive, and a rule that has not run since start', () => {
  // The fixed clock and the two rows these checks read. A rule with no run and a state that carries
  // the extension's start instant reads the sentence; without that instant it keeps the em dash.
  const NOW = Date.parse('2026-11-17T12:00:00.000Z');
  const START = '2026-11-17T06:00:00.000Z';
  const NO_RUN = { name: 'desk lamp', active: true, kind: 'time', next_fire: '2026-11-17T12:47:00.000Z', last_run: null, entities: [] };

  /**
   * The row's first sub-line, which carries next fire and last run.
   *
   * @param {string} html rendered markup
   * @returns {string} the sub-line's markup
   */
  function timeSubLine(html) {
    const lines = html.match(/<div class="fd-row-sub"[^>]*>[\s\S]*?<\/div>/g) ?? [];
    return lines.find((line) => line.includes('Next fire')) ?? '';
  }

  it('renders the Start inactive modifier before the primary button', async () => {
    const html = await render(components.AutomationList, {
      automations: [{ name: 'evening lights', active: true, kind: 'event' }],
      listState: 'ready',
    });
    const label = html.match(/<label class="fd-create-modifier fd-note">[\s\S]*?<\/label>/);
    assert.ok(label, 'the modifier is a label around the checkbox');
    assert.match(label[0], /<input[^>]*class="fd-check"[^>]*type="checkbox"/);
    assert.match(label[0], />\s*Start inactive\s*</);
    assert.match(html, /id="create-mode"[^>]*>Nothing is saved until you press Save on the create page\./);
    assert.match(html, /<button[^>]*fd-btn--primary[^>]*>New automation</);
  });

  it('disables the modifier and the primary button together when the caller may not create', async () => {
    for (const props of [{ viewOnly: true }, { listState: 'offline' }]) {
      const html = await render(components.AutomationList, {
        automations: [{ name: 'evening lights', active: true, kind: 'event' }],
        listState: 'ready',
        ...props,
      });
      const label = html.match(/<label class="fd-create-modifier fd-note">[\s\S]*?<\/label>/);
      assert.ok(label, 'the modifier is rendered');
      assert.match(label[0], /<input[^>]*disabled/, 'the checkbox is disabled with the button');
      assert.match(html, /<button[^>]*disabled[^>]*>New automation/, 'the button is disabled with the checkbox');
    }
  });

  it('says a rule has not run since the extension started, in the cell and in the sub-line', async () => {
    const html = await render(components.AutomationList, {
      automations: [NO_RUN],
      listState: 'ready',
      now: NOW,
      loadedAt: START,
    });
    // The sentence appears twice: the Last run cell and the phone sub-line.
    assert.equal((html.match(/not run since the extension started/g) ?? []).length, 2);
    assert.match(html, /<span class="fd-muted">not run since the extension started<\/span>/);
    assert.match(timeSubLine(html), /<span>· Last run: not run since the extension started<\/span>/);
  });

  it('keeps the em dash when the state carries no start instant', async () => {
    const html = await render(components.AutomationList, {
      automations: [NO_RUN],
      listState: 'ready',
      now: NOW,
    });
    assert.doesNotMatch(html, /not run since the extension started/);
    // The Last run cell is the second value cell and reads the dash; its title is the dash too.
    assert.match(html, /<td class="fd-value" title="—">/);
    assert.match(timeSubLine(html), /<span>· Last run<\/span><span>—<\/span>/);
  });

  it('keeps a run’s relative stamp and outcome, and a blocked row’s reading', async () => {
    const ran = await render(components.AutomationList, {
      automations: [{ name: 'evening lights', active: true, kind: 'event', next_fire: null, last_run: { at: '2026-11-17T11:48:00.000Z', outcome: 'ran' } }],
      listState: 'ready',
      now: NOW,
      loadedAt: START,
    });
    assert.match(ran, /12 min ago\s*<span class="fd-muted">· ran<\/span>/);
    assert.doesNotMatch(ran, /not run since the extension started/);

    const blocked = await render(components.AutomationList, {
      automations: [{ name: 'gate', active: true, kind: 'event', next_fire: null, last_run: null, last_blocked: { at: '2026-11-17T11:40:00.000Z', condition_index: 0 } }],
      listState: 'ready',
      now: NOW,
      loadedAt: START,
    });
    assert.match(blocked, /data-testid="last-blocked"/);
    assert.match(blocked, /Blocked/);
  });
});
