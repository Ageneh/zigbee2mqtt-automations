# z2auto console as a Home Assistant add-on

**This repository is reachable from the author's home network only, at `192.168.178.20`, and
installing the add-on from outside that network is not supported.** The repository URL is
`https://forgejo.bugglez.lan/Henock/zigbee2mqtt-automations.git`, and `repository.yaml` at its root
declares it to the Home Assistant Supervisor. `bugglez.lan` is a `.lan` name that resolves to
`192.168.178.20` only inside that network, so the Supervisor reaches this repository only from
there. On that network no credentials are needed: the repository and its raw files are readable
anonymously over HTTPS.

This repository is a single-add-on Home Assistant repository: `repository.yaml`, `config.yaml`,
`run.sh` and `Dockerfile` live at the root, so the Supervisor can build the console image with the
repository root as its Docker context.

## Installing it

These steps work from a Home Assistant host on the same home network, the network where the forge is
at `192.168.178.20`; the `.lan` address does not resolve from anywhere else, so step 3 fails from
outside it.

1. In Home Assistant, open **Settings → Add-ons → Add-on store**.
2. Open the ⋮ menu (top right) and choose **Repositories**.
3. Paste `https://forgejo.bugglez.lan/Henock/zigbee2mqtt-automations.git` and choose **Add**.
4. Close the dialog. The store now lists the **z2auto console** add-on; open it and choose
   **Install**.

The add-on is ingress-only: it appears in the sidebar and publishes no host port. This install path
has not been exercised against a live Home Assistant Supervisor; see the note at the end of this
file.

## Who can change things

Only Home Assistant administrators can change anything, and the console enforces that twice.

- **The panel.** `panel_admin: true` in `config.yaml` shows the sidebar entry to administrators
  only. A non-administrator account does not see it.
- **The API.** Hiding the panel is not a guard, because any container on the add-on network can call
  port 8099 directly. So every route that changes something refuses a caller that is not an
  administrator, or a run-only grant for the two run routes: create, overwrite, delete, enable,
  disable, test and run on automations; create, run and delete on scenes; open the pairing window
  (`permit_join`); `reload`; and creating a run-only grant. The read routes (`health`, `ready`,
  `state`, `history`, `capabilities`, the lists, discovery) and `automations/validate`, which only
  checks a definition and writes nothing, stay open.
  `capabilities` is a read route on purpose: it answers what this caller may change, and the console
  asks it before it offers a destructive control, so the person who would be refused reads that
  where they pressed instead of after confirming a removal.

A request may change something in exactly one of three ways.

1. **Home Assistant ingress.** It arrives from the Supervisor's ingress gateway (`172.30.32.2`) and
   carries `X-Remote-User-Name: <non-empty user name>` and `X-Remote-User-Is-Admin: true`. Home
   Assistant adds both headers to every ingress request. The address is checked as well because a
   container can write those headers itself; only the Supervisor's own address makes them evidence.
   Set `Z2M_GUI_INGRESS_PEERS` (comma-separated) if your gateway address differs.
2. **A bearer token.** `Authorization: Bearer <token>`, where the token is the value of
   `Z2M_GUI_TOKEN` (at least 16 characters; `openssl rand -hex 24` makes one). This is how a plain
   `docker run`, a local development server, a script, or a reverse proxy that authenticates its own
   users reaches the mutating routes. With no `Z2M_GUI_TOKEN` set, nothing but ingress can mutate:
   the default is to refuse.

3. **A run-only grant.** An administrator creates one from the console ("Share run-only link"). The
   grant is a token in the link, its scope is `run`, and it expires after one day. It may call
   `POST /api/automations/<name>/run` and `POST /api/scenes/<name>/run` and nothing else: every other
   mutating route answers `403` with _This link can only run automations and scenes — ask an
   administrator for a link that can edit._, and an expired or unknown grant answers `403` with _This
   link has expired or is no longer valid — ask an administrator for a new one._ Grants live in
   memory, so restarting the add-on forgets them, and an administrator can revoke a forwarded link
   before then (`DELETE /api/grants/:id`).

Anything else gets `403` with this sentence: _This request is not allowed to change anything. Open
the console from the Home Assistant sidebar as an administrator, or send "Authorization: Bearer
<token>" with the token set in Z2M_GUI_TOKEN._ The add-on itself sets no token, so inside Home
Assistant ingress is the only way in.

## Options

| Option            | Default                      | Meaning                                                                                                     |
| ----------------- | ---------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `mqtt_url`        | `mqtt://core-mosquitto:1883` | Broker URL. `core-mosquitto` is the Mosquitto add-on's host name; change it when the broker runs elsewhere. |
| `mqtt_base_topic` | `zigbee2mqtt`                | Base topic of the zigbee2mqtt instance whose automations the console manages.                               |
| `mqtt_username`   | empty                        | Broker user name, when the broker requires one.                                                             |
| `mqtt_password`   | empty                        | Broker password, when the broker requires one.                                                              |

`run.sh` maps each option to the environment variable the console already reads, and sets the three
container defaults: `Z2M_GUI_BIND=0.0.0.0`, `Z2M_GUI_PORT=8099`, `Z2M_GUI_CONFIG_DIR=/data`. An
empty optional value leaves the service's own default in place.

## What `/data` holds

The console's configuration directory is `/data` in the add-on. Two files can live there:

| File           | Written by    | Holds                                                                                                                                  |
| -------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `options.json` | Supervisor    | The add-on options above, in the JSON shape the Supervisor writes.                                                                     |
| `gui.json`     | you, optional | The same settings as the environment variables (`port`, `bind`, `basePath`, `mqtt`, …); the console reads it when a variable is unset. |

That is the whole of the console's own state. **`automations.yaml`, `scenes.yaml` and
`automations-once.yaml` are not here.** They live in zigbee2mqtt's own data directory, because the
console only sends MQTT operations and the extension writes the files. Back those up from
zigbee2mqtt, not from the console's `/data`.

## Health and readiness

The console answers two status routes, and they mean different things.

| Route         | Answers 200 when                                                                                                          | Used by                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `/api/health` | The process is running and serving. It stays 200 with the broker down and with no extension connected.                    | The Supervisor watchdog, through `watchdog: http://[HOST]:[PORT:8099]/api/health` in `config.yaml`. |
| `/api/ready`  | The console can do its job: the broker is connected **and** the extension has published its state. Answers 503 otherwise. | You, and a reverse proxy that decides whether to send traffic here.                                 |

The watchdog uses `/api/health`, not `/api/ready`, on purpose. A dead broker or a missing extension
does not come back from a restart, so pointing the watchdog at readiness would only restart the
add-on in a loop. Both routes report the broker connection and whether state has loaded in their
bodies, so either one tells you what is wrong.

## Build and run without Home Assistant

```sh
docker build -t z2auto-console .
docker run --rm -p 8099:8099 -v "$PWD/data:/data" z2auto-console
```

A plain container has no ingress, so its mutating routes are refused until you set a token: add
`-e Z2M_GUI_TOKEN=<token>` and send it as a bearer token (see "Who can change things"). The page
itself cannot attach a token, so for the browser UI put a reverse proxy in front that authenticates
your users and adds the `Authorization` header.

With no `/data/options.json` the console falls back to its development defaults, including
`mqtt://127.0.0.1:1883`. To point a plain container at a broker, write `/data/options.json` containing
the same JSON the Supervisor writes:

```json
{"mqtt_url": "mqtt://broker.local:1883", "mqtt_base_topic": "zigbee2mqtt"}
```

## What is verified

On the home network, at `192.168.178.20`, `repository.yaml` is served anonymously at
`https://forgejo.bugglez.lan/Henock/zigbee2mqtt-automations/raw/branch/master/repository.yaml`, and
the repository clones over HTTPS with no token and no SSH key. That is the whole of what was
checked; it was not checked from outside that network, where the name does not resolve.

An actual Home Assistant Supervisor adding this repository and installing the add-on has **not** been
exercised. The steps above are the documented path, not a tested one: treat the install as
**UNVERIFIED-LIVE** until a Supervisor has run it.

## Licensing

The image carries `LICENSE` (Apache-2.0) and `README.md`, which records that z2auto is a fork of
[Luligu/zigbee2mqtt-automations](https://github.com/Luligu/zigbee2mqtt-automations) and that all
credit for the original extension goes to its author. The `Dockerfile` sets the image labels that
repeat the licence and the source URL.
