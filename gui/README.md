# z2auto console

The web console of z2auto, the automations and scenes extension for zigbee2mqtt. It is a separate
service: it never runs inside zigbee2mqtt, so a bug in the console cannot take z2m down.

The branding comes from `branding/m1-hex-bulb/export/` at the repository root and is copied into
`gui/public/branding/`, because the built app cannot reach outside its own root. Every reference to
it is relative, so the console keeps its logo, wordmark and favicon when served under a prefix.

Versions: the extension carries upstream's version line (`3.0.1`); the console and the add-on carry
their own (`0.1.0`). They are released independently.

## How it fits together

```
browser ──REST + SSE──> this service ──MQTT──> z2m ──> automations extension
```

The service holds one MQTT connection and mirrors the extension's retained state. The browser only
ever talks to this service; it never speaks MQTT itself and never reaches the internet.

The extension exposes everything under `<base_topic>/automations/`:

| Topic | Kind | What it carries |
|---|---|---|
| `state` | retained | every automation with its active flag, trigger kind, next fire, pending `for` timer, last run and last error; plus the scene names |
| `event` | not retained | one record per trigger, failed condition, run and error |
| `request/<op>` → `response/<op>` | request/response | one pair per operation, every request carrying a `transaction` that the response echoes |

Operations: `list`, `read`, `validate`, `save`, `remove`, `enable`, `disable`, `test`, `run`,
`history`, `scenes`, `scene_save`, `scene_remove`, `scene_run`, `reload`.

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

```json
{
  "port": 8099,
  "bind": "127.0.0.1",
  "mqtt": { "url": "mqtt://127.0.0.1:1883", "baseTopic": "zigbee2mqtt" }
}
```

## Access control

zigbee2mqtt has no permission model, so this service has none either. It binds `127.0.0.1` by
default and offers no login: it is meant to be reached through a reverse proxy, a VPN or Home
Assistant ingress. Exposing it to a network you do not trust is the host's decision, and the host's
job to put authentication in front of it.

## Home Assistant add-on

The add-on is packaged at the repository root (`config.yaml`, `repository.yaml`, `run.sh`,
`Dockerfile`); `ADDON.md` covers installing it. The service was built so that packaging it needed no
rewrite:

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

- **Automations** — name, active state, trigger kind, next fire, last run and last error.
- **Automation detail** — the definition, a test panel (trigger match and every condition, running
  nothing), a run panel, the history for that automation, and enable, disable, edit and remove.
  Editing is structured and goes through `validate` then `save`; removal asks first.
- **Scenes** — list, run, create, edit, remove.
- **Discovery** — the devices and groups zigbee2mqtt reports, with their usable attributes, and a
  pairing panel that opens and closes zigbee2mqtt's permit-join window.
- **Event feed** — the live stream of triggers, failed conditions, runs and errors.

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
4. the transient feedback the console has is visible at 390 px, and the reload result covers none of
   the list's controls: the gate presses Reload and reads the reply, then opens an automation,
   opens its editor and presses Save so the refusal lands in the editor's error slot.

Fact 3 reports `PENDING` while the element it measures is not in the console yet, so the gate
starts enforcing it automatically once that package lands. Fact 4 drives the controls that produce
its elements, so it always has something to measure and can always fail: a gate fact that can never
fail is worse than three facts. Any `FAIL` makes the command exit non-zero. It is deliberately not
part of `npm test`: it opens a browser and is run by hand per wave.

No dependency is added for it. `playwright` is resolved from this package when present and
otherwise from the newest `~/.npm/_npx/*` cache entry, and the browser is the installed Google
Chrome (`channel: 'chrome'`), falling back to Playwright's bundled Chromium. It only ever talks to
loopback and to the broker it starts itself.
