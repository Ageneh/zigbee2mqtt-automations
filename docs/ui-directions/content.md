# Shared fixture content

All three ideas render the same content, so they are compared on one story rather than three.
The content is the console's own test fixture (`gui/scripts/visual-gate.mjs`, `STATE` and
`DEVICES`), extended with the discovery map and scene entries the Discovery and Scenes screens
need. Nothing here is invented behaviour: every field is one the extension publishes.

The prototypes are static. Times are written as a person sees them at **Tue 17 Nov 2026, 12:04**
local time; the console's engine zone is `Europe/Berlin`.

## Automations (12 rows: 9 active, 3 inactive)

| # | Name | Active | Type | Next fire | Last run | Last error or note |
|---|---|---|---|---|---|---|
| 1 | Hall light on motion | active | event | — (fires on motion) | today 07:12 · ran | — |
| 2 | Evening scene | active | time | today 18:30 · in 6 h | yesterday 18:30 · ran | yesterday 18:31 · `Action 1 payload off is not a valid payload for “Hall lamp”` |
| 3 | Bedroom ceiling light on motion after sunset, only while the hallway lamp is off and the house is empty | inactive | suncalc | today 16:05 · in 4 h | — | — |
| 4 | Hallway night light | active | event | — (fires on motion) | today 02:41 · ran | — |
| 5 | Morning blinds | active | time | tomorrow 06:45 | today 06:45 · ran | — |
| 6 | Away mode | inactive | event | — (fires on motion) | Sun 15 Nov 09:00 · skipped | — |
| 7 | Kitchen ceiling off at midnight | active | time | tomorrow 00:00 | today 00:00 · ran | — |
| 8 | Porch light dusk to dawn | active | suncalc | today 16:20 · in 4 h 16 m | yesterday 16:22 · ran | — |
| 9 | Bathroom fan timer | active | event | — (fires on motion) | today 07:02 · ran | — |
| 10 | Guest room lamp | inactive | event | — (fires on motion) | — | — |
| 11 | Weekend wake-up | active | time | Sun 22 Nov 08:30 | today 08:30 · ran | — |
| 12 | Hall lamp off when nobody home | active | event | — (fires on motion) | today 11:14 · ran | — |

The humanised error is the console's own `humanise()` output for
`config validation error: action[0] payload_off is not a valid payload for #lamp_hall#` with the
device list below.

## Devices (13 cards in the discovery map)

| Device | Room | Model | Capability pills | Used by |
|---|---|---|---|---|
| Hall lamp | Hall | IKEA LED1545G12 | state · brightness | 9 automations |
| Hall motion | Hall | Xiaomi RTCGQ11LM | occupancy · illuminance · battery | 4 automations |
| Kitchen ceiling | Kitchen | Philips 9290022166 | state · brightness | none |
| Kitchen plug | Kitchen | Nous A1Z | state · power | none |
| Living room lamp | Living room | IKEA LED1836G9 | state · brightness · colour temp | none |
| Living room plug | Living room | Nous A1Z | state · power | none |
| TV plug | Living room | Nous A1Z | state · power | none |
| Bedroom ceiling | Bedroom | Philips 9290012573A | state · brightness | none |
| Bedroom blinds | Bedroom | Aqara ZNCLDJ11LM | position · battery | none |
| Bathroom fan | Bathroom | Aqara QBKG04LM | state | none |
| Bathroom motion | Bathroom | Aqara RTCGQ11LM | occupancy · battery | none |
| Porch light | Porch | IKEA LED1649C5 | state | none |
| Guest room lamp | Guest room | IKEA LED1545G12 | state · brightness | none |

The map has **13 device cards** ("pills"). Its published "Used by" pills are the fixture's own:
`lamp_hall` × 9 (rows 1, 2, 3, 4, 7, 8, 10, 11, 12) and `motion_hall` × 4 (rows 1, 4, 6, 12), which
is the 13-pill count the visual gate asserts. The long name is row 3 and is the one that used to
overflow a 390 px row.

The visual gate knows only those two devices, so for the automations that act on the rest its
`entities` field is a placeholder. Idea B groups rules by the device in the **definition**, not by
that published field, and the two disagree for rows 5, 7, 8, 9 and 11. The definition-level
references used by idea B are:

| Automation | Devices in its definition |
|---|---|
| 1 Hall light on motion | Hall motion, Hall lamp |
| 2 Evening scene | Hall lamp, Living room lamp, TV plug |
| 3 Bedroom ceiling light on motion … | Bedroom ceiling, Hall lamp, Hall motion |
| 4 Hallway night light | Hall motion, Hall lamp |
| 5 Morning blinds | Bedroom blinds |
| 6 Away mode | Hall motion, Hall lamp |
| 7 Kitchen ceiling off at midnight | Kitchen ceiling |
| 8 Porch light dusk to dawn | Porch light |
| 9 Bathroom fan timer | Bathroom motion, Bathroom fan |
| 10 Guest room lamp | Guest room lamp |
| 11 Weekend wake-up | Bedroom blinds, Kitchen ceiling |
| 12 Hall lamp off when nobody home | Hall motion, Hall lamp |

## Scenes (3)

| Scene | Entries | Last run | Last error |
|---|---|---|---|
| Evening | Hall lamp `turn_on` · Living room lamp `turn_on` · TV plug `turn_off` | yesterday 18:30 · 3 actions sent | yesterday 18:31 · `Action 1 payload off is not a valid payload for “Hall lamp”` |
| Movie | Living room lamp `{ "brightness": 102 }` · TV plug `turn_on` | Sun 15 Nov 20:10 · 2 actions sent | — |
| Away | Hall lamp `turn_off` · Kitchen ceiling `turn_off` · Living room lamp `turn_off` · Porch light `turn_off` | Sat 14 Nov 17:02 · 4 actions sent | — |

## Event feed (14 rows, two days, newest first)

| Time | Type | Automation | Line |
|---|---|---|---|
| today 11:14 | ran | Hall lamp off when nobody home | Hall lamp turn off |
| today 07:12 | ran | Hall light on motion | Hall lamp turn on |
| today 07:12 | triggered | Hall light on motion | Hall motion occupancy true |
| today 07:02 | ran | Bathroom fan timer | Bathroom fan turn off |
| today 06:45 | ran | Morning blinds | Bedroom blinds open |
| today 02:41 | ran | Hallway night light | Hall lamp turn on at 20 % |
| today 00:00 | ran | Kitchen ceiling off at midnight | Kitchen ceiling turn off |
| yesterday 18:31 | error | Evening scene | Action 1 payload off is not a valid payload for “Hall lamp” |
| yesterday 18:30 | ran | Evening scene | Hall lamp turn on; Living room lamp turn on; TV plug turn off |
| yesterday 16:22 | ran | Porch light dusk to dawn | Porch light turn on |
| yesterday 08:30 | ran | Weekend wake-up | Bedroom blinds open; Kitchen ceiling turn on |
| yesterday 07:14 | conditions not met | Away mode | Condition 1 not met: Hall motion occupancy is true |
| yesterday 06:50 | missed | Morning blinds | time 06:45:00 was due at 06:45 and was skipped as missed; the action did not run |
| yesterday 02:41 | not armed | Porch light dusk to dawn | sunset is not armed today |

## Shell facts

Broker connected · base topic `zigbee2mqtt` · 13 devices · 12 automations · 3 scenes · state live.
The orientation line is the console's own: "Automations and scenes for Zigbee2MQTT. An automation
fires on a trigger; a scene sets a group of devices at once."
