<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="branding/m1-hex-bulb/export/logo-z2auto-dark@2x.png">
    <img src="branding/m1-hex-bulb/export/logo-z2auto@2x.png" alt="z2auto" width="347">
  </picture>
</p>

# z2auto

Automations and scenes for zigbee2mqtt (www.zigbee2mqtt.io), with a web console and a Home Assistant
add-on that installs it.

z2auto is a fork of [Luligu/zigbee2mqtt-automations](https://github.com/Luligu/zigbee2mqtt-automations), distributed under the Apache-2.0 license. All credit for the original extension goes to its author.

The Home Assistant add-on for the web console is reachable from the author's home network only, at `192.168.178.20`. The repository URL is `https://forgejo.bugglez.lan/Henock/zigbee2mqtt-automations.git`: a `.lan` address that resolves to `192.168.178.20` only inside that network, so installing the add-on from anywhere else is not supported. On that network, add it as a custom repository in the Home Assistant add-on store and install it from there. [ADDON.md](ADDON.md) records the exact steps, the options table and what `/data` holds.

# Features

## Automations

- Support multiple event based triggers;
- Support time automations (execution at specified time);
- Support suncalc automations like sunset, sunrise and others at a specified location and altitude;
- Provides comprehensive logging within the zigbee2mqtt logging system for triggers, conditions and actions;
- Performs thorough validation of the automation configuration file for errors (errors are logged at loading time and the erroneous automation is discarded);
- User can filter automation events in the frontend by entering [z2auto] in the 'Filter by text' field.
- An automations can be manually triggered by publishing a message to mqtt.

## Scenes

- Logs scene loading and validation under [Scenes]; running a scene logs under [z2auto].
- A scene can be executed by an automation.
- A scene can be manually executed by publishing a message to mqtt.

If you like this project and find it useful, please consider giving it a star on GitHub at https://github.com/Luligu/zigbee2mqtt-automations and sponsoring it.

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="bmc-button.svg" alt="Buy me a coffee" width="120">
</a>

Check also the https://github.com/Luligu/matterbridge-zigbee2mqtt matterbridge zigbee2mqtt plugin.

<a href="https://github.com/Luligu/matterbridge-zigbee2mqtt">
  <img src="matterbridge.svg" alt="Matterbridge Zigbee2MQTT Plugin" width="60">
</a>

# What is an automation

An automation typically consists of one or more triggers and executes one or more actions.
Optionally, it can also include one or more conditions.
Any trigger can start the automation while conditions must all be true for the automation to run.

# What is a scene

A scene consists of one or more actions (scenes can be nested).

# What z2auto does not do

- **The console does not switch devices.** It writes, tests and runs automations and scenes; it has no control that turns a light, a plug or a cover on or off. To switch something now, use the device's control in Home Assistant. The extension does switch devices, but only by publishing the payloads your automations define.
- **Nothing watches the configuration files.** `automations.yaml` and `scenes.yaml` are read at start and on reload. Editing one by hand while zigbee2mqtt runs has no effect until you reload ([see below](#how-to-reload-the-automations-when-the-file-automationsyaml-has-been-modified)).
- **No Home Assistant token is held anywhere.** The extension talks to MQTT, and to a Home Assistant webhook only when an automation carries a `webhook` action. It cannot read Home Assistant state, call its services or control its devices; Home Assistant owns all of that.

# How to install

### Method 1

Download `dist/automations.js` from this repository (open the file and save it raw) and place it in the `data/external_extensions` directory of your zigbee2mqtt installation (create the directory if it does not exist). Stop zigbee2mqtt, make sure it has completely stopped, then start it again. On restart the log shows `[z2auto] Loading automations.js` followed by `[z2auto] Automations.js loaded`. If zigbee2mqtt runs as a Home Assistant add-on you have no shell in its container: use Method 2, or place the file through the add-on's file editor.

### Method 2

In the frontend open **Settings → Extensions**, add an extension named `automations.js`, paste the entire content of `dist/automations.js` into the editor and save it.

# How to set the automations

Create an automations.yaml file in the zigbee2mqtt/data directory (alongside configuration.yaml) and write your first automation (copy from the examples).
Don't modify configuration.yaml.

# How to set the scenes

Create a scenes.yaml file in the zigbee2mqtt/data directory (alongside configuration.yaml) and write your first scene (copy from the examples).
Don't modify configuration.yaml.

# How to reload the automations when the file automations.yaml has been modified

The extension reads `automations.yaml` and `scenes.yaml` when it starts and when it is reloaded. It does not watch the files, so editing one by hand while zigbee2mqtt runs has no effect until you reload:

- In the web console, press **Reload from disk**. It re-reads both files without restarting the extension; definitions that no longer validate are dropped and listed.
- Or in the zigbee2mqtt frontend go to Extensions, select automations.js and save. The extension is reloaded and the automations.yaml and scenes.yaml are reloaded too.

# How to execute an automations publishing a command to mqtt

Publish topic: **"zigbee2mqtt-automations/Name"** and a raw message: **"execute"** where "Name" is the name of your automation in automations.yaml.

# How to execute a scene publishing a command to mqtt

Publish topic: **"zigbee2mqtt-scenes/Name"** and raw message: **"execute"** where "Name" is the name of your scene in scenes.yaml.

## MQTT topic names are historical and do not change

The MQTT topics keep their original names, `zigbee2mqtt-automations` and `zigbee2mqtt-scenes`, even though the product is now called z2auto. They are the wire contract that existing automations, scripts and dashboards publish to, so renaming them would silently break every existing setup. Treat them as fixed.

# Web console

A separate web console lives in `gui/`. It is a small Node service plus a Vue frontend; it never runs inside zigbee2mqtt and talks to the extension over MQTT. See [gui/README.md](gui/README.md) to run it and to configure it.

A console opened from a bare address is read-only: it can open, view and copy, and it cannot run a scene, run an automation or change anything. An administrator can create a run-only link from the console: it can run a scene or an automation, nothing else, and it expires after one day. [gui/README.md](gui/README.md#access-control) has the access model.

Switching a device is Home Assistant's job, not this console's. The console writes, tests and runs automations and scenes; it has no control that turns a light, a plug or a cover on or off. To switch something now, use the device's control in Home Assistant.

The extension exposes the console's topic contract under your `base_topic`:

| Topic                                    | Retained | Payload                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `<base_topic>/automations/state`         | yes      | every automation with its active flag, trigger kind, next fire (with `no_next_fire_reason` naming every sun event that does not happen today), or instead the reason the extension refused it at load (`load_error`), a fingerprint of the automation text that fire came from (`definition_hash`), pending `for` timer, last run and last record (an error, or a trigger the clock carried past, with its class), plus each scene with its name, last run and last record |
| `<base_topic>/automations/event`         | no       | one record per trigger, failed condition, run (with `skipped` naming every action it did not send), error and `not_armed` (one per sun event that does not happen today)                                                                                                                                                                                                                                                                     |
| `<base_topic>/automations/request/<op>`  | no       | a request body; every request carries a `transaction`                                                                                                                                                                                                                                                                                                                                                                                        |
| `<base_topic>/automations/response/<op>` | no       | `{status: "ok" \| "error", data, error?, transaction?}`                                                                                                                                                                                                                                                                                                                                                                                      |

Operations: `list`, `read`, `validate`, `save`, `remove`, `enable`, `disable`, `test`, `run`, `history`, `scenes`, `scene_save`, `scene_remove`, `scene_run`, `reload`. `save`, `remove`, `scene_save` and `scene_remove` persist to `automations.yaml` and `scenes.yaml` and apply in-process, so no zigbee2mqtt restart is needed. A write keeps the comments, blank lines and YAML anchors already in the file and changes only the lines it has to; a write that would change nothing leaves the file untouched. Renaming an automation is a new automation plus a removal of the old one, so the renamed rule starts without the comments its old block carried. `reload` re-reads both files without reconstructing the extension.

## Screenshots

Captures of the console running against a local broker carrying one fixture network: twelve automations and three scenes published by the extension, and eight devices and one group reported by zigbee2mqtt on its bridge topics.

![The rules screen: a lens bar of Rules, Scenes, Schedule, Events, Migration and Discovery above a register of twelve automations, each row carrying the entities it uses, its active state, trigger type, next fire, last run and latest error or note](docs/screenshots/01-automations-list.png)
_The rules screen. The console is one register read through the lens bar: Rules, Scenes, Schedule, Events, Migration and Discovery. Each row carries the entities it uses, its active state, the trigger type, the next fire the extension published, the last run and the latest record: a failed action in red, a trigger the clock carried past in amber. The strip along the bottom names the broker, the base topic, the device, automation and scene counts and whether the state is live._

![One automation opened under its own row: the definition read as prose with its trigger, condition and action, then the Test, Run and History panels](docs/screenshots/02-automation-detail.png)
_One automation in full. The rule opens where it sits in the register rather than on a page of its own: its definition is read as prose, and Test, Run now and History follow, so what the engine will do next and what it did last are on the same page._

![The scenes screen: three scenes, evening, morning and away, each with its last run and its entries named device by device](docs/screenshots/03-scenes.png)
_Scenes. Each card names its last run and lists its entries device by device, which is what a run sends and what a run reports skipping._

![The discovery screen: a pairing panel, then eight paired devices each with its capability pills and the automations that use it, then the network's one group and its Zigbee2MQTT scenes](docs/screenshots/04-discovery.png)
_Discovery. Each device reports the automations that reference it, so a light's users are visible before anything is changed; the pairing panel sits above the device list, and the group and Zigbee2MQTT scene lists follow it._

![The rules register at a phone's width, where each row folds its columns into lines of text](docs/screenshots/05-automations-narrow.png)
_The same register at 390 px. Each row folds its columns into lines: the entities, the next fire, the last run and the latest record sit in the row itself instead of being dropped, which is the width someone holds while standing in front of the light that did not come on._

# Config file automations.yaml:

```
<Your name for automation>:
  active?:                ## Values: true or false Default: true (true: the automation is active)
  execute_once?:          ## Values: true or false Default: false (true: the automation is executed only once, and a restart does not run it again, see below)
  trigger:
    ---------------------- time trigger ------------------------------
    time:                 ## Values: time string hh:mm:ss or any suncalc sunrise, sunset ...
    latitude?:            ## Numeric latitude (mandatory for suncalc triggers) Use https://www.latlong.net/ to get latidute and longitude based on your adress
    longitude?:           ## Numeric longitude (mandatory for suncalc triggers) Use https://www.latlong.net/ to get latidute and longitude based on your adress
    elevation?:           ## Numeric elevation in meters for precise suncalc results Default: 0
    ---------------------- event trigger ------------------------------
    entity:               ## Name of the entity (device or group friendly name) to evaluate
    for?:                 ## Number: duration in seconds for the specific attribute to remain in the triggered state
    state:                ## Values: ON OFF
    attribute:            ## Name of the attribute to evaluate (example: state, brightness, illuminance_lux, occupancy)
    equal?:               ## Value of the attribute to evaluate with =
    not_equal?:           ## Value of the attribute to evaluate with !=
    above?:               ## Numeric value of the attribute to evaluate with >
    below?:               ## Numeric value of the attribute to evaluate with <
    action:               ## Value of the action to evaluate e.g. single, double, hold ...
  condition?:
    ---------------------- event condition ------------------------------
    entity:               ## Name of the entity (device or group friendly name) to evaluate
    state?:               ## Values: ON OFF
    attribute?:           ## Name of the attribute (example: state, brightness, illuminance_lux, occupancy)
    equal?:               ## Value of the attribute to evaluate with =
    not_equal?:           ## Value of the attribute to evaluate with !=
    above?:               ## Numeric value of attribute to evaluate with >
    below?:               ## Numeric value of attribute to evaluate with <
    ---------------------- time condition ------------------------------
    after?:               ## Time string hh:mm:ss
    before?:              ## Time string hh:mm:ss
    between?:             ## Time range string hh:mm:ss-hh:mm:ss
    weekday?:             ## Day string or array of day strings: 'sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'
    ---------------------- sun condition ------------------------------
    sun:                  ## Values: sunset, sunrise
    offset?:              ## Number: signed minutes from the sun event; negative is before it. Default: 0
    after?:               ## Values: true or false. Default: true (true: from the sun event until the other event, so after sunset it stays true past midnight until sunrise; false: the other half)
    latitude?:            ## Numeric latitude for this condition's own sun lookup (otherwise the coordinates of a sun trigger in the same automation are used)
    longitude?:           ## Numeric longitude for this condition's own sun lookup
    elevation?:           ## Numeric elevation in meters. Default: 0
  action:
    entity:               ## Name of the entity (device or group friendly name) to send the payload to
    payload:              ## Values: turn_on, turn_off, toggle or any supported attributes in an object or indented on the next rows
                          (example: { state: OFF, brightness: 254, color: { r: 0, g: 255, b: 0 } })
    scene:                ## Name of the scene to run
    logger?:              ## Values: debug info warning error. Default: debug. The action will be logged on z2m logger with the specified logging level
    turn_off_after?:      ## Number: seconds to wait before turning off entity. Will send a turn_off to the entity.
    payload_off?:         ## Values: any supported attributes in an object. Will use payload_off instead of { state: "OFF" }.
    webhook:              ## URL to send the request to (http or https), e.g. http://<home-assistant-address>:8123/api/webhook/<your-webhook-id>. The URL is a capability; see 'Guest mode in Home Assistant' below.
    method?:              ## Value: POST. Default: POST. Used only with webhook.
    timeout?:             ## Number: seconds before the request is abandoned. Default: 10. Used only with webhook.
                          ## The run does not wait for the answer: a failure arrives later in the automation's last record and the error event.
                          ## With webhook, payload is sent as the JSON body, e.g. { mode: guest }.
```

# Trigger examples:

### The automation is run at the specified time

```yaml
Turn off at 23:
  trigger:
    time: 23:00:00
```

A clock time is a time on the wall clock of the machine zigbee2mqtt runs on, and two days a year the clock changes:

- The day the clock skips an hour (in Europe 02:00 jumps to 03:00), a trigger written `02:30:00` does not exist. It runs once at `03:00:00`, when the skipped hour ends, and not at 03:30. The console says so for that day, in the list and on the detail page.
- The day an hour repeats (in Europe 03:00 falls back to 02:00), a trigger written `02:30:00` runs once, on the first 02:30, and not again on the second.

### The automation is run once, and a restart does not run it again

```yaml
Welcome light:
  execute_once: true
  trigger:
    time: 18:00:00
```

A one-shot that ran is remembered in `automations-once.yaml`, next to `automations.yaml` in the zigbee2mqtt data directory (`/data` in the add-on image). A restart of zigbee2mqtt or a `reload` keeps it spent. Saving the automation from the console, removing it, or changing it in `automations.yaml` makes it a new one-shot that runs once more. A multi-trigger automation remembers each trigger on its own.

The spent state is the only thing that survives a restart. The console's last-run history does not: the last run time, its outcome and the last error or note are kept in memory, so after zigbee2mqtt restarts the list shows them empty until the automation runs again.

### The automation is run at sunset time at the coordinates and elevation specified

```yaml
Sunset:
  trigger:
    time: sunset
    latitude: 48.858372
    longitude: 2.294481
    elevation: 330
```

A sun trigger is refused when it is saved if the sun event happens on no day of the year at those coordinates, for example a sunrise at the North Pole: it could never run. A sun event that is missing today but comes back later in the year is accepted. A night in a Berlin June returns in the winter, and a sunrise in a Tromsø December returns in January. Until then nothing is armed for it and the log says so. An automation already on disk with such a trigger still loads and never runs, as before.

### The automation is run when contact change to false (the contact is opened) for the device Contact sensor

```yaml
Contact sensor OPENED:
  trigger:
    entity: Contact sensor
    attribute: contact
    equal: false
```

# Time condition examples:

### The automation is run only on monday, tuesday and friday and only after 08:30 and before 22:30

```yaml
condition:
  after: 08:30:00
  before: 22:30:00
  weekday: ["mon", "tue", "fri"]
```

The start of a `between` span is included and the end is not, so `08:00:00-20:00:00` and `20:00:00-08:00:00` below split the day: 20:00:00 belongs to the second one only, and 08:00:00 to the first one only. `after` and `before` still include their own time.

### The automation is run only between 08:00 and 20:00

```yaml
condition:
  between: 08:00:00-20:00:00
```

### The automation is run only after 20:00 and before 08:00

```yaml
condition:
  between: 20:00:00-08:00:00
```

# Sun condition examples:

### The automation is run only after sunset

```yaml
condition:
  sun: sunset
```

### The automation is run only from 30 minutes before sunset

```yaml
condition:
  sun: sunset
  offset: -30
```

A sun condition has no date, so it is judged against the most recent sun events: `after: true` (the default) holds from the sun event until the next occurrence of the other event — after sunset it stays true past midnight until sunrise — and `after: false` holds the other half. `offset` moves the moment earlier or later, in signed minutes, and `sun` is `sunset` or `sunrise`. A sun condition takes its own `latitude`, `longitude` and `elevation`; without them it uses the coordinates of a sun trigger in the same automation, and with neither it is refused when saved and when loaded, with a message saying it needs latitude and longitude.

# Event condition examples:

### The automation is run only if 'At home' is ON

```yaml
condition:
  entity: At home
  state: ON
```

### The automation is run only if the illuminance_lux attribute of 'Light sensor' is below 100.

```yaml
condition:
  entity: Light sensor
  attribute: illuminance_lux
  below: 100
```

### The automation is run only if 'At home' is ON and 'Is night' is OFF. For multiple entity conditions entity must be indented.

```yaml
condition:
  - entity: At home
    state: ON
  - entity: Is night
    state: OFF
```

An entity condition fails closed: an entity that is `unavailable` or `unknown`, or one that does not report the attribute in its current state, leaves nothing to compare and the condition is false. A `not_equal` on such a reading is false too, not met. The event record says which case it was, so a rule that stopped on a missing reading is not mistaken for one whose condition simply did not hold.

# Time and event condition examples:

### For multiple conditions after, before, weekday and entity must be indented

```yaml
condition:
  - after: 08:00:00
  - before: 22:30:00
  - weekday: ["mon", "tue", "thu", "fri"]
  - entity: Is night
    state: ON
  - entity: Is dark
    state: ON
```

# Action examples:

### What an action sends can be a word (turn_on, turn_off or toggle) or an object

```yaml
action:
  - entity: Miboxer RGB led controller
    payload: { brightness: 255, color: { r: 0, g: 0, b: 255 }, transition: 5 }
  - entity: Moes RGB CCT led controller
    payload: { brightness: 255, color_temp: 500, transition: 10 }
  - entity: Aqara switch T1
    payload: turn_on
    turn_off_after: 10
  - entity: Moes switch double
    payload: { state_l1: ON }
```

### Instead of specify an object it's possible to indent each attribute

```yaml
action:
  - entity: Moes switch double
    payload:
      state_l1: ON
```

# Guest mode in Home Assistant

z2auto can fire a Home Assistant webhook, and that is all it does for guest mode. Home Assistant owns the mode and the devices: it holds the guest-mode helper, decides what changes while guests are present, and runs those changes. z2auto sends one HTTP request when your automation runs. It does not know whether the house entered guest mode, and it never controls a device or reads a Home Assistant entity.

This recipe needs **Home Assistant 2024.10 or later**. Its YAML uses the plural `triggers:` and `actions:` keys, which older versions reject with `extra keys not allowed`.

The recipe has two halves: an automation in Home Assistant that sets the mode, and a z2auto automation that fires its webhook. The halves meet at one webhook id, and that id is a password.

## The webhook id is a password

Home Assistant's automation editor generates the id for you: the automation's name slugified, a dash, then 24 random URL-safe characters (144 random bits), for example `guest-mode-on-from-z2auto-<24 random characters>`. Obtain yours from the trigger in the editor and leave it as generated.

Never copy a webhook id from a README, a blueprint, a forum post or a screenshot, and never publish yours. Home Assistant accepts any string as a webhook id, so a published id works exactly like a private one, and anyone who has it can fire that automation as often as they like. Keep the URL out of screenshots, logs, chat and public repositories, and keep the webhook's automation harmless.

The id must be identical in both halves. Home Assistant answers `200 OK` for a webhook id that is not registered, so it cannot tell you that the two ids differ, and z2auto reports success either way. Copy the whole URL with **Copy URL** and paste it into the z2auto half; then there is one value to get right, not two.

## Home Assistant: the mode and the webhook

Create the mode as a toggle helper. In the UI: **Settings → Devices & services → Helpers → Add helper → Toggle**, name it `Guest mode`. This route needs no reload. The YAML equivalent is:

```yaml
input_boolean:
  guest_mode:
    name: Guest mode
    icon: mdi:account-multiple
```

If you put that in `configuration.yaml`, reload input booleans first: **Developer tools → Actions → `input_boolean.reload`**, or restart Home Assistant. Until then `input_boolean.guest_mode` does not exist, the automation below fails inside Home Assistant, and Home Assistant still answers `200`.

Create the automation. In the UI: **Settings → Automations & scenes → Create automation → Add trigger → Webhook**. Home Assistant fills in the generated id; leave it. Set the action to call `input_boolean.turn_on` on `input_boolean.guest_mode` and save. The editor registers and reloads the automation itself.

This is what the editor writes, shown so you can check your automation against it:

```yaml
- id: guest_mode_on
  alias: "Guest mode: on from z2auto"
  triggers:
    - trigger: webhook
      webhook_id: "<the id Home Assistant generated>"
  actions:
    - action: input_boolean.turn_on
      target:
        entity_id: input_boolean.guest_mode
```

Do not paste that block into Home Assistant. Create the automation in the UI so it carries a real generated id; the block is only a reference.

Editing `automations.yaml` by hand works too, but keep the id the editor generated: a hand-chosen id must be long and random, and it is still a password. Do not add this automation by hand *as well as* creating it in the UI. Home Assistant allows several triggers to share a webhook id, so two automations with the same id do not error; one request simply fires both. After editing the file by hand, choose **Developer tools → YAML → Reload automations** (or restart). If the automation does not appear under **Settings → Automations & scenes**, it did not load, and its webhook id is not registered.

To let the same button turn guest mode off again, create a second automation the same way, with its own generated id and `input_boolean.turn_off`.

What the mode then does is yours to write in Home Assistant: block the automations that must pause with a `condition: state` on `input_boolean.guest_mode`, set the guest room's climate, send a notification. Keep the webhook automation itself to setting the helper and nothing else.

## Check the Home Assistant half before wiring z2auto

Press **Copy URL** in the webhook trigger and send one request from a machine on the same network:

```sh
curl -X POST '<the URL you copied>'
```

Then open the automation and choose **Traces**. The run must be there, and its action must have turned the helper on; check `input_boolean.guest_mode` in the UI as well.

A `200 OK` from that request proves only that Home Assistant received it. Home Assistant answers `200` for an unknown id, for a request it refuses as non-local, and when the automation's own action fails, so the trace is the only proof that the id is right and the automation ran. If the trace is missing, open **Settings → System → Logs** and look for `Received message for unregistered webhook`: that line names an id no automation registered, which means the id is wrong or the automation did not load.

A request from another machine can be refused as non-local while still answering `200`. If that happens, either run z2auto where its request counts as local, or turn off **Only accessible from the local network** in the trigger's settings and accept that the URL is then reachable from outside your network.

## z2auto: the automation that fires the webhook

The `webhook` action sends an HTTP request when the automation runs. Paste the whole URL that **Copy URL** gave you. It already carries the host Home Assistant uses and the id, so there is nothing to retype, and do not substitute a host name of your own: `homeassistant.local` often does not resolve from inside the zigbee2mqtt container.

```yaml
Guest mode button:
  trigger:
    entity: <your button's device name>
    action: single
  action:
    - webhook: "<paste the URL Home Assistant copied>"
      payload: { mode: guest }
      method: POST
      timeout: 10
```

Replace `<your button's device name>` with the name zigbee2mqtt shows for your button. If no device has that name, the automation refuses to load and names the missing entity. The `webhook` placeholder is deliberate: left unchanged it is not a URL, so the automation refuses to load with `webhook is not an http or https URL` instead of silently doing nothing.

`payload` is sent as the JSON body; the Home Assistant automation above ignores it, which is fine. `method` defaults to `POST` and `timeout` to 10 seconds, and both are optional. `timeout` is how long the request may take before it is abandoned; the run does not wait for the answer, so a failure arrives later in the automation's last record and in the error event. A second automation, triggered by a double press, can fire the off webhook.

After editing `automations.yaml`, reload the extension as described in [How to reload the automations](#how-to-reload-the-automations-when-the-file-automationsyaml-has-been-modified). Without that reload, z2auto does not see the new automation at all.

## Check the z2auto half

In the console, open the automation and choose **Run now**, then check the Home Assistant automation's trace again. A run that shows `webhook: requested` means the request left z2auto; only the trace shows whether Home Assistant acted on it.

## What this product does not own

- **The mode and the devices.** Home Assistant owns both. z2auto fires the webhook; it cannot switch a light, set a temperature or read `input_boolean.guest_mode`.
- **The answer.** z2auto treats a non-2xx response, a refused connection, a DNS failure and a timeout as failures. But Home Assistant answers `200 OK` for a webhook id that does not exist and for a request it refuses as non-local, so a `200` from Home Assistant does not prove the automation ran. The trace is what proves it.
- **The latch.** z2auto has no read-then-restore, so it cannot put your brightness, setpoints or cover positions back when guests leave. That belongs in Home Assistant.

## When Home Assistant is unreachable

If Home Assistant is down, or the address is wrong, the request fails. The action is reported as failed: an error line in the zigbee2mqtt log and an error event, and the automation's last record names the action and the outcome (timeout, refused connection, DNS failure or the HTTP status). The house does not enter guest mode. The next run fires the request again; there is no retry.

## The webhook URL is a secret

A webhook id is a capability: anyone who has the URL can fire that one automation, as often as they like. They cannot read your Home Assistant state, call other services or control other devices through it, but they can keep setting guest mode on or off, and if the webhook automation ever did more than set the helper, they would get that too. The URL lives in your automation definition; anything that can read your automations over MQTT can read it, so treat broker access as access to the URL. Leave Home Assistant's **Only accessible from the local network** setting on unless you genuinely need remote access.

**Not verified in this change:** whether a webhook request from a sibling add-on container (zigbee2mqtt and Home Assistant installed as separate add-ons) counts as local under Home Assistant's default local-only setting. If it does not, Home Assistant refuses the request while still answering `200`, so the automation silently does not run. Test one request and check the automation's trace before relying on it. If it is refused, either run z2auto where its request is local, or turn the local-only setting off and accept that the secret URL is now reachable from the internet.

# Complete automation examples

### If there was a zigbee2mqtt installation in the top of the Eiffel Tower this would be the perfect automation.

```yaml
Sunrise:
  trigger:
    time: sunrise
    latitude: 48.858372
    longitude: 2.294481
    elevation: 330
  action:
    - entity: Moes RGB CCT led controller
      payload: { state: OFF }
    - entity: Is night
      payload: { state: OFF }
```

```yaml
Sunset:
  trigger:
    time: sunset
    latitude: 48.858372
    longitude: 2.294481
    elevation: 330
  action:
    - entity: Moes RGB CCT led controller
      payload: { state: ON }
    - entity: Is night
      payload: { state: ON }
```

### These automations turn on and off the group 'Is dark' based on the light mesured by a common light sensor for 60 secs (so there is not false reading)

```yaml
Light sensor below 50lux for 60s:
  trigger:
    entity: Light sensor
    attribute: illuminance_lux
    below: 50
    for: 60
  action:
    entity: Is dark
    payload: turn_on
```

```yaml
Light sensor above 60lux for 60s:
  trigger:
    entity: Light sensor
    attribute: illuminance_lux
    above: 60
    for: 60
  action:
    entity: Is dark
    payload: turn_off
```

### These automations turn on and off the device 'Aqara switch T1'

```yaml
Contact sensor OPENED:
  trigger:
    entity: Contact sensor
    attribute: contact
    equal: false
  condition:
    entity: At home
    state: ON
  action:
    entity: Aqara switch T1
    logger: info
    payload: turn_on
```

```yaml
Contact sensor CLOSED:
  trigger:
    entity: Contact sensor
    attribute: contact
    state: true
    for: 5
  action:
    entity: Aqara switch T1
    logger: info
    payload:
      state: OFF
```

### Turn on the light for 60 secs after occupancy is detected by 'Motion sensor'

```yaml
Motion in the hallway:
  active: true
  trigger:
    entity: Hallway motion sensor
    attribute: occupancy
    equal: true
  action:
    entity: Hallway light
    payload: turn_on
    turn_off_after: 60
    logger: info
```

### Turn on the light for 60 secs after occupancy is detected by 'Hallway motion sensor'. Set what to send when it turns off.

```yaml
Motion in the hallway, custom off message:
  active: true
  trigger:
    entity: Hallway motion sensor
    attribute: occupancy
    equal: true
  action:
    entity: Hallway light
    payload: turn_on
    turn_off_after: 60
    payload_off: { state: "OFF" }
    logger: info
```

### Creates a daily routine to configure any devices that sometimes loose the correct setting.

```yaml
Configure daily:
  active: true
  trigger:
    time: 20:00:00
  action:
    - entity: Bathroom Lights
      payload: { switch_type: "momentary" }
      logger: info
    - entity: Bathroom Leds
      payload: { switch_type: "momentary" }
      logger: info
```

# Config file scenes.yaml:

## Scene example

```yaml
Guest room off:
  - entity: Guest room Floor leds
    payload: { state: "OFF" }
  - entity: Guest room Lights
    payload: { state: "OFF" }
  - entity: Guest room Desk light strip
    payload: { state: "OFF" }
  - entity: Guest room Wardrobe light strip
    payload: { state: "OFF" }
```

## How to run it from an automation:

In the action section, add scene: Name

```yaml
Guest room Scenes 1_double:
  trigger:
    entity: Guest room Scenes switch
    action: 1_double
  action:
    - scene: Guest room off
```

# Sponsor

If you like the extension and want to sponsor it:

- https://www.paypal.com/paypalme/LuliguGitHub
- https://www.buymeacoffee.com/luligugithub

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="bmc-button.svg" alt="Buy me a coffee" width="120">
</a>

# Bug report and feature request

Open an issue in this repository's issue tracker. Bugs that also affect the original extension belong upstream at https://github.com/Luligu/zigbee2mqtt-automations/issues.

# Credits

Sun calculations are derived entirely from suncalc package https://www.npmjs.com/package/suncalc.
This extension was originally forked from https://github.com/Anonym-tsk/zigbee2mqtt-extensions.
