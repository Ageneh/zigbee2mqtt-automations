# z2auto console as a Home Assistant add-on

**This repository is private, and this install path is the owner's, not a public one.** Nothing here
is published to a public URL, there is no public add-on store entry, and no one else can add this
repository to their Home Assistant. The owner deploys the add-on by hand on their own Home Assistant.
If you are not the owner, the installation below is not for you; to run the console yourself, use
"Build and run without Home Assistant" further down, which needs only the console sources.

This repository is a single-add-on Home Assistant repository: `repository.yaml`, `config.yaml`,
`run.sh` and `Dockerfile` live at the root, so the Supervisor can build the console image with the
repository root as its Docker context.

## Installing it

The owner installs this add-on by hand. `repository.yaml` holds an SSH URL on the owner's home
network (`ssh://git@192.168.178.59/Henock/zigbee2mqtt-automations.git`), and the Supervisor can read
that URL only with network reachability to that host and an SSH key it accepts. The add-on is
ingress-only. It publishes no host port.

## Who can change things

Only Home Assistant administrators can change anything, and the console enforces that twice.

- **The panel.** `panel_admin: true` in `config.yaml` shows the sidebar entry to administrators
  only. A non-administrator account does not see it.
- **The API.** Hiding the panel is not a guard, because any container on the add-on network can call
  port 8099 directly. So every route that changes something refuses a caller that is not an
  administrator: create, overwrite, delete, enable, disable, run and test on automations; create,
  run and delete on scenes; open the pairing window (`permit_join`); and `reload`. The read routes
  (`health`, `ready`, `state`, `history`, `capabilities`, the lists, discovery) and
  `automations/validate`, which only checks a definition and writes nothing, stay open.
  `capabilities` is a read route on purpose: it answers what this caller may change, and the console
  asks it before it offers a destructive control, so the person who would be refused reads that
  where they pressed instead of after confirming a removal.

A request may change something in exactly one of two ways.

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

## Licensing

The image carries `LICENSE` (Apache-2.0) and `README.md`, which records that z2auto is a fork of
[Luligu/zigbee2mqtt-automations](https://github.com/Luligu/zigbee2mqtt-automations) and that all
credit for the original extension goes to its author. The `Dockerfile` sets the image labels that
repeat the licence and the source URL.
