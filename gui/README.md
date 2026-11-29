# z2auto console

The web console of z2auto, the automations and scenes extension for zigbee2mqtt. It is a separate
service: it never runs inside zigbee2mqtt, so a bug in the console cannot take z2m down.

It manages automations and scenes, and nothing else. Switching a light, a plug or a cover happens in
Home Assistant, and the console has no control that switches one.

The branding comes from `branding/m1-hex-bulb/export/` at the repository root and is copied into
`gui/public/branding/`, because the built app cannot reach outside its own root. Every reference to
it is relative, so the console keeps its logo, wordmark and favicon when served under a prefix.

Versions: the add-on follows the project version (`4.0.0`) rather than a line of its own, so the
Supervisor shows the same version the extension does. The console package keeps its own (`0.1.0`).

## How it fits together

```
browser ──REST + SSE──> this service ──MQTT──> z2m ──> automations extension
```

The service holds one MQTT connection and mirrors the extension's retained state. The browser only
ever talks to this service; it never speaks MQTT itself and never reaches the internet.

The extension exposes everything under `<base_topic>/automations/`. The **Web console** section of
the root [README.md](../README.md#web-console) owns that contract: the topic table, the payload of
each one, and the operations a request can name. This service mirrors it and adds nothing to the
wire, and the console reaches each of those operations through its REST routes.

The service also reads zigbee2mqtt's own retained bridge topics, `<base_topic>/bridge/devices`,
`/groups`, `/info` and `/state`, to build the device and group pickers, and it makes exactly one write
to zigbee2mqtt: `<base_topic>/bridge/request/permit_join`, sent only from the pairing button.

## Running it

```sh
cd gui
npm install
npm run build      # builds the frontend into gui/dist
npm start          # serves API + frontend on the configured port
```

`npm run dev` starts the same service as `npm start` without rebuilding the frontend. It serves
whatever is in `gui/dist`, so run `npm run build` first on a fresh checkout; without it the service
answers 503 "The frontend is not built".

## Configuration

Environment first, then `<configDir>/gui.json`, then the defaults. Nothing is required.

| Setting | Environment | Config file | Default |
|---|---|---|---|
| HTTP port | `Z2M_GUI_PORT` | `port` | `8099` |
| Bind address | `Z2M_GUI_BIND` | `bind` | `127.0.0.1` |
| Path prefix | `Z2M_GUI_BASE_PATH` | `basePath` | none |
| Config directory | `Z2M_GUI_CONFIG_DIR` | — | `./data` |
| MQTT URL | `Z2M_GUI_MQTT_URL` | `mqtt.url` | `mqtt://127.0.0.1:1883` |
| MQTT base topic | `Z2M_GUI_MQTT_BASE_TOPIC` | `mqtt.baseTopic` | `zigbee2mqtt` |
| MQTT username | `Z2M_GUI_MQTT_USERNAME` | `mqtt.username` | none |
| MQTT password | `Z2M_GUI_MQTT_PASSWORD` | `mqtt.password` | none |
| Request timeout | `Z2M_GUI_REQUEST_TIMEOUT_MS` | `requestTimeoutMs` | `5000` |
| Bearer token for changes | `Z2M_GUI_TOKEN` | `token` | none (changes refused) |
| Ingress gateway addresses | `Z2M_GUI_INGRESS_PEERS` | `ingressPeers` | `172.30.32.2` |

```json
{
  "port": 8099,
  "bind": "127.0.0.1",
  "mqtt": { "url": "mqtt://127.0.0.1:1883", "baseTopic": "zigbee2mqtt" }
}
```

## Access control

Reading is open; changing is not. Every route that changes something — create, overwrite, delete,
enable, disable, run and test on automations; create, run and delete on scenes;
`POST /api/discovery/permit_join`; `POST /api/reload`; `POST /api/grants` and
`DELETE /api/grants/:id` — answers `403` unless the request is authorized. `POST /api/automations/validate` writes nothing and stays open.

A console opened from a bare address is read-only: it can open, view and copy, and it cannot run a
scene, run an automation or change anything. It says so where a control is pressed: "You cannot
change anything from this console — open it from the Home Assistant sidebar as an administrator."

**A handed-over link can run, and nothing else.** An administrator creates a grant from the console
("Share run-only link"); the grant is a token carried in the link, its scope is `run` and nothing
else, and it expires after one day. The console removes the token from the address bar and the
history entry as soon as it reads it, and the administrator can revoke a forwarded link before it
expires: the creation answer carries an id, and `DELETE /api/grants/:id` drops the grant. A console opened with one states up front that it is view-only
apart from running, keeps Run live, and turns off edit, create, delete, enable/disable, test, pairing,
save and reload. The server enforces the same scope: a run-only grant may call
`POST /api/automations/:name/run` and `POST /api/scenes/:name/run`, every other mutating route answers
`403` with "This link can only run automations and scenes — ask an administrator for a link that can
edit.", and an expired or unknown grant answers `403` with "This link has expired or is no longer
valid — ask an administrator for a new one." Grants live in memory: restarting the service forgets
them, and their links then refuse with the expiry sentence. A grant is never logged, never rendered
into a report, and never echoed in an error. A run-only link still reads everything a view does,
including every automation definition and any webhook URL it holds; it only cannot change them.

`GET /api/capabilities` answers `{canMutate, canRun}`, or `{canMutate: false, canRun: false, refusal}`
with the sentence to show, from the same predicate the mutating routes apply, and it is a read route:
a caller who may not mutate must be able to ask. A valid run-only grant answers
`{canMutate: false, canRun: true, runOnly: true, refusal}`. The console reads it when the page loads
and after every reconnect, so a control can refuse where the person pressed instead of opening a
dialog that ends in a `403`. Nothing is remembered across a page load, and a read that fails keeps the
last answer: an unanswered re-check is not permission.

Two things authorize a change to anything, and a run-only grant authorizes the two run routes;
nothing else does:

1. **Home Assistant ingress.** The request comes from an address in `Z2M_GUI_INGRESS_PEERS` (default
   `172.30.32.2`, the Supervisor) and carries `X-Remote-User-Name: <user>` and
   `X-Remote-User-Is-Admin: true`. The address matters: any container can write those headers.
2. **A bearer token.** `Authorization: Bearer <value of Z2M_GUI_TOKEN>`. The token is at least 16
   characters; the service refuses to start with a shorter one.

**Deployment outside Home Assistant.** With no `Z2M_GUI_TOKEN` the default is to refuse: a plain
`npm start` or `docker run` serves the read routes and nothing else. For development run
`Z2M_GUI_TOKEN=$(openssl rand -hex 24) npm start` and call with
`curl -H "Authorization: Bearer $Z2M_GUI_TOKEN" -X POST localhost:8099/api/reload`. The browser page
cannot attach a token, so to use the UI put a reverse proxy in front that authenticates your users
and adds that header. There is no loopback opt-out: a switch that turns the check off is one
misconfiguration away from an open console.

A refused request gets `403` and: "You cannot change anything from this console — open it from the
Home Assistant sidebar as an administrator."

## Home Assistant add-on

The add-on is packaged at the repository root (`config.yaml`, `repository.yaml`, `run.sh`,
`Dockerfile`). The add-on is reachable from the author's home network only, at `192.168.178.20`;
the repository URL is `https://forgejo.bugglez.lan/Henock/zigbee2mqtt-automations.git`, a `.lan`
address that resolves to `192.168.178.20` only inside that network, so installing from anywhere else
is not supported. On that network, add it as a custom repository in the Home Assistant add-on store
and install it from there. `ADDON.md`
records the steps. The console itself, documented above, runs without it. The service was built so
that packaging it needed no rewrite:

- The port is configuration, default `8099`, never `80`.
- Every asset reference is relative (`vite base: './'`), so the app can be mounted at any path.
- A path prefix is tolerated from the configured `basePath`, or from the `X-Forwarded-Prefix` header a
  reverse proxy sends. Both a proxy that strips the prefix and one that does not are handled. Home
  Assistant ingress is different: it announces its prefix in `X-Ingress-Path`, which this service does
  not read yet, so ingress depends on the Supervisor stripping the prefix before forwarding.
- The configuration directory comes from `Z2M_GUI_CONFIG_DIR`, so an add-on can mount it.
- No absolute host path is baked in and nothing depends on the working directory beyond the
  documented default.
- The served page carries a `Content-Security-Policy` that allows only same-origin resources, so a
  page load cannot reach an external service.

## Screens

- **Automations** — name, active state, trigger kind, next fire (or the engine's reason when a sun
  event does not happen today, or the reason the extension refused the automation at load), last run
  and the latest record: a failure, or a trigger that ran late or was missed, each in its own words
  and colour. A filter above the table narrows the rows as you type, by name or entity id; the three
  counts follow it and say so, a query that matches nothing offers the way back, and the console's
  own waiting, stale and offline sentences stay above it untouched. Each row's Active cell carries
  Enable or Disable, so one automation is switched without opening its page; a caller who may not
  change anything reads the refusal there and nothing is sent.
- **Automation detail** — the automation itself, the last record the engine published (a failure in
  the engine's own text, a late or missed trigger in the console's), a test panel (whether the
  trigger matches and every condition holds, running nothing, against the house's state or a value
  you supply for any entity the automation reads), a run panel, the history for that automation, and
  enable, disable, edit and remove. A run that sent nothing says why: the run panel announces the
  outcome and then every action the engine skipped, in order and including the skips it carried up
  from a scene.
  Editing is structured and goes through `validate` then `save`; **Edit** re-reads the automation
  before the editor opens, and a failed read keeps it shut. The trigger, conditions and actions are
  withheld, and the card says so, when the automation this page read is not the version the
  extension holds. Removal checks what the caller may change before it opens its confirmation.
  The action editor offers a webhook action: the URL, an optional JSON payload, the method and a
  timeout. It labels the URL as a Home Assistant webhook and says that Home Assistant owns whatever
  the webhook switches on. A failed webhook names the action and says the webhook did not answer,
  with the outcome, and never prints the URL.
- **Scenes** — list, run, create, edit, remove. A scene's run names every entry it skipped, in the
  same words as the automation page.
- **Discovery** — the devices and groups zigbee2mqtt reports, with their usable attributes, the
  automations that read each device (and “not used by any automation” when none does), and a
  pairing panel that opens and closes zigbee2mqtt's permit-join window. The page states in one line
  that this console manages automations and scenes and does not read or toggle device state; a
  device is switched in Home Assistant or Zigbee2MQTT.
- **Event feed** — the live stream of triggers, failed conditions, runs, errors and a not-armed row
  for each sun event that does not happen today.
- **Reload from disk** — re-reads `automations.yaml` and `scenes.yaml` in the extension. The
  extension does not watch the files, so a hand edit is only picked up by pressing this button (or
  restarting zigbee2mqtt). A definition that no longer validates is dropped and listed in the
  result, which stays until you dismiss it.

The shell is the same on every screen: a top bar carrying the wordmark, the broker connection and
the theme switch; a lens bar of six screens — Rules, Scenes, Schedule, Events, Migration and
Discovery — above the page; and a status bar naming the broker, the base topic, the device,
automation and scene counts, and whether the state on screen is live. Dark
is the default theme; the switch in the top bar selects light, and the choice is remembered in the
browser. Every colour lives in `src/styles/tokens.css`, and `npm test` fails when another file names
one.

## Tests

```sh
cd gui
npm test
```

The suite starts an in-process broker (`aedes`, a dev dependency of this package only) and a stub
that answers the topic contract, then exercises every REST route, the error and timeout mapping,
the event stream, static serving, the path prefix, and the security policy.

## Visual gate

`npm test` checks that the source says the right thing; it cannot see whether the page looks right.
`scripts/visual-gate.mjs` renders the built console in a real browser and measures facts instead.

```sh
cd gui
npm run build
node scripts/visual-gate.mjs
```

It starts a stub broker on loopback carrying plausible retained topics, serves `gui/dist` on
loopback, drives it at 390 px and prints one line per fact:

1. a checked `.fd-check` paints a non-zero area (checked and unchecked screenshots of the same
   region are compared pixel by pixel; when the page has no such element yet, the gate injects a
   probe carrying the class and says so in its output);
2. no table column is clipped or hidden at 390 px without its information appearing somewhere
   visible in the row;
3. the humanised last error is present on the list at 390 px;
4. a keyboard open, an editor close and a back each land focus on a real element;
5. the Test and Run presses sit inside their own sections at 390 px, each with a painted area;
6. the transient feedback the console has is visible at 390 px, and the reload result covers none of
   the list's controls: the gate presses Reload and reads the reply, then opens an automation,
   opens its editor and presses Save so the refusal lands in the editor's error slot;
7. with a twelve-row list the status strip is inside the viewport at 1280, 390 and 320 px, at the
   top of the list and with it scrolled to the end;
8. every Discovery "Used by" pill stays inside its container at 390 px and a long automation name is
   still reachable (wrapped, or carried in `title`);
9. the reload toast enters on the arrival token, and `prefers-reduced-motion: reduce` collapses that
   entrance;
10. at 390×844 and 320×800 the first automation row is inside the top half of the viewport;
11. the status strip fits its viewport at 390 and 320 px with no horizontal overflow;
12. every event automation reads one Next fire phrase, whether or not it has run;
13. the Schedule screen fits 390 px: neither the document nor the section scrolls sideways, and no
   element inside the section reaches past the viewport edge;
14. a rule with no scheduled fire is listed under "No scheduled fire" with the reason it has none,
   and no fire card plots it at an hour;
15. the shared-device block states the number of rules it renders, for every device more than one
   rule names, and that number matches the rules the card shows and the fixture's own count, with
   no card for a device only one rule names;
16. the Migration screen fits 390 px the same way, with nothing scrolling sideways or reaching past
   the viewport edge;
17. a refused-name group whose name carries a space or punctuation carries an accessible name:
   every id in its `aria-labelledby` resolves to a real element, and the text that comes back is
   the group's own heading;
18. with nothing refused, the Migration screen says so in one plain line — "Nothing is refused.
   Every automation and scene the extension holds loaded." — and renders no group beside it;
19. every interactive control on the Schedule and Migration screens is at least 44 by 44 px at
   390 px;
20. a run-only link states it is view-only without costing the list its first row: the gate asks
   the server for a grant the way the Share action does, opens that link at 320×800, and requires
   the pill to read "view only" with the full sentence in its `title`, the first automation row to
   sit in the top half of the viewport, and the address bar to have dropped the grant.

Fact 3 reports `PENDING` while the element it measures is not in the console yet, so the gate
starts enforcing it automatically once that package lands. The others produce their own elements,
by pressing the controls or by asking the server for the grant a link carries, so they always have
something to measure and can always fail: a gate fact that can never fail is worse than a missing
one. Any `FAIL` makes the command exit non-zero. It is deliberately not part of `npm test`: it
opens a browser and is run by hand per wave.

No dependency is added for it. `playwright` is resolved from this package when present and
otherwise from the newest `~/.npm/_npx/*` cache entry, and the browser is the installed Google
Chrome (`channel: 'chrome'`), falling back to Playwright's bundled Chromium. It only ever talks to
loopback and to the broker it starts itself.

## Restart recovery

`scripts/restart-recovery.mjs` proves the defect a browser-only failure hides: a console restarted
under an open tab used to leave that tab blank and blaming zigbee2mqtt until someone reloaded it.

```sh
cd gui
npm run build
node scripts/restart-recovery.mjs
```

It starts a stub broker and the built console on loopback, opens the page in Chrome, then kills the
console and answers 502 on its port — the ingress an add-on restart sits behind, which makes the
browser's own `EventSource` give up for good rather than retry. It restarts the console and asserts,
without touching the page, that a row published only after the restart reaches it, that the console
asked for `api/state` again, and that the page never claims zigbee2mqtt has not been heard from. Any
failed fact makes the command exit non-zero. Like the visual gate it is run by hand and is not part
of `npm test`, and it resolves `playwright` the same way.
