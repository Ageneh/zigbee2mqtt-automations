# Wave plan

## What z2auto is, and what these waves are for

z2auto is two halves of one product. The first is a zigbee2mqtt external extension, `dist/automations.js`
built from `src/automations.ts`, that loads `automations.yaml` and `scenes.yaml` from zigbee2mqtt's data
directory and runs them: time, suncalc and state-change triggers, time and entity conditions, device and
scene actions, one-shot persistence, and the retained state and event records it publishes under
`<base_topic>/automations/`. The second is the console in `gui/`: a separate Node service plus a Vue
frontend that never runs inside zigbee2mqtt, holds one MQTT connection, mirrors that retained state, and
offers the automations list, the automation detail page, the scenes, the discovery map and the live event
feed. The waves exist to make the console the product's centre of gravity without breaking the engine
underneath it, and to make every claim either half makes about itself true.

**Design source.** This plan works from this repository's own documentation and nothing else. `README.md`
carries the engine's vocabulary: trigger, condition, action, scene, and the `automations.yaml` schema.
`gui/README.md` carries the console's screens, shell, configuration and access model.
`gui/src/styles/tokens.css` carries the visual vocabulary; the file states that it is the only place under
`gui/src` a colour literal may live, and names the token set Flight Deck: a near-black ground, four
surface steps, hairlines instead of shadows, one accent that means "selected" or "press this", status
colours for machine state only, a 4 px space grid, dark as the default theme with an explicit light theme
chosen in the top bar. The Quarterdeck UI concept is a different product and is not an input here.

## Where the plan comes from

Four reports, all under `~/.tools/firstmate-secondmates/mate-z2m-automations/data/`:

| Report | Path | What it contributes |
|---|---|---|
| Prior art | `z2auto-ha-prior-art/report.md` | Ranked prior art for a Home Assistant guest mode, with an adopt/build/skip verdict. |
| HA contract | `z2auto-ha-contract/report.md` | What z2auto can express today, what HA exposes, the proposed call, payload, auth and failure behaviour. |
| Gap audit | `z2auto-gap-audit/report.md` | The doc-versus-product audit: four false doc lines, two stale facts, five thin places. |
| Critic | `z2auto-wave1-critic/report.md` | Verification of all three, and the ruling. |

**The critic's ruling supersedes the other two wherever they disagree.** Its surviving set of 22 items is
the only admitted input for gap-audit work: 22 survive and 10 are rejected, and both counts are carried
here in full. One merge happened before this plan: the gap audit's 1.2 and 1.4 share one root cause and
the critic merged them into D2, so four false doc lines become three tickets. The three-interface wave and
the guest-mode gate are the captain's, not the gap audit's, and are marked as such where they appear.

## Wave 1 - done: research and audit

The four reports above. No product change. Suites observed green at `daf15a3`: extension 134 pass, 0 fail;
console 899 pass, 0 fail after `gui/dist` is built.

## Wave 2 - next: the first tickets, then three console interfaces

### Stage A - documentation truth

These come first because they are the cheapest work in the plan and because every later wave would
otherwise describe a product whose own front page is wrong. The critic's order: doc truth, before either
wave.

- D1 - remove the frontend pop-up promise from README.md - done when README.md contains no sentence promising pop-up messages in the frontend
- D2 - correct the scene-logging claim in CHANGELOG.md and README.md - done when neither file says scene execution logs under `[Scenes]` or within the zigbee2mqtt logging system, and both say execution logs on the process output under `[z2auto]`
- D3 - make README.md's ADDON.md clause true - done when ADDON.md lists every file the add-on or console keeps in `/data` (`options.json`, `gui.json`, and that automations and scenes live in zigbee2mqtt's own data directory), and README.md's sentence points at that list
- D4 - correct the stale discovery description and screenshot filename - done when CHANGELOG.md's discovery entry says eight paired devices with their Used-by pills and no screenshot filename says `nothing-paired`
- D5 - document all eight visual-gate facts in gui/README.md - done when gui/README.md lists facts 1 to 8 with the same numbering `scripts/visual-gate.mjs` prints
- V1 - verify the add-on repository URL from outside the LAN - done when a fetch of `https://forgejo.bugglez.lan/Henock/zigbee2mqtt-automations.git` from a non-LAN network either succeeds, or the "public" and "anyone can install" claims are removed from README.md, ADDON.md and gui/README.md
- D6 - warn that a console write rewrites automations.yaml without comments - done when README.md's config-file section says the console re-serialises the file and comments do not survive a console write
- P1 - document the Home Assistant guest-mode recipe - done when the docs carry the recipe in the ruling below, with the YAML a reader can paste into HA and z2auto, and state that HA owns the mode and z2auto holds no HA token

D6 is one item with two halves: the doc sentence is this stage, the code that preserves comments is H4 in
wave 4. It is admitted once and split, not duplicated.

### Stage B - three console interfaces

The captain's wave: three ideas, not three themes. Each is a different structure for the console, not a
different skin; each is rendered at desktop and phone width and judged at the smallest size; the critic
attacks the winner and the polish fixes are checked in the running app.

- I1 - draw three console ideas that differ in structure, not styling - done when three named ideas each render the four screens at 1280 px and 390 px, and each carries a one-sentence premise that is not a colour or type choice
- I2 - judge the three at 390 px - done when one written verdict names the winner, gives one concrete defect per idea, and attaches a 390 px capture of each
- I3 - attack the winner - done when the critic's findings are filed and each is fixed or rejected with a one-line reason
- I4 - verify the polish in the running app - done when every accepted fix is visible in the running console at 390 px and `node scripts/visual-gate.mjs` prints 8/8

The three ideas work from the design source named above. The existing Flight Deck tokens are the material
they are built from, not a constraint on the structure: an idea may keep the token set and change the
layout, or propose a different layout and say which tokens it needs.

## Wave 3 - implement the chosen interface, close the UI items it does not already fix

- W3-01 - implement the chosen interface across the shell and the four screens - done when the running console shows the chosen idea on every screen at 1280 px and 390 px, the visual gate prints 8/8, and both suites stay green
- U1 - stop calling a triggered automation's next fire "not scheduled" - done when an event automation that has run shows a next-fire line that does not read as a missing schedule
- U2 - point the empty-card error at filling the card - done when saving an automation whose trigger or action card is empty shows a sentence telling the user to fill the card already on screen
- U3 - show a scene's last run and last error on its card - done when a scene card shows its last run time and its last error after a run, as an automation card does
- U5 - separate the Active word from the run-once checkbox - done when the editor shows the automation's active state and the run-once checkbox as two distinct controls, each with its own label
- U6 - orient a cold landing in one paragraph - done when a first page load states what the product is and what an automation and a scene are, above the list
- U8 - explain "Reload from disk" - done when the Reload control carries a visible explanation of what it re-reads and what it can drop
- U4 - narrow the editor by the selected device's capabilities - done when the editor offers only the actions and attributes that device reports, and a definition built only from those controls validates, saves and runs
- U7 - lift the first automation row above the fold at 390 px - done when at 390 px the first automation row starts above half the viewport height
- U9 - fit or signal the phone status strip - done when at 390 px the status strip's last cell is fully visible, or the strip shows that it can scroll
- U10 - put the Test and Run instructions beside their buttons - done when the Test and Run panels say what they do without naming a control in another part of the page
- U11 - date the event feed rows - done when a feed row older than today shows its date as well as its time

### Already closed by delivered branches

Ten of these eleven are already fixed on branches that have not landed yet. The tickets stay in place as
the record of what was wrong; this table says which branch closes each.

| Ticket | Closed by |
|---|---|
| U1 next-fire wording | `fm/z2auto-ux-d-evidence` at `37c3a56` |
| U3 scene last run and last error | `fm/z2auto-ux-d-evidence` at `37c3a56` |
| U11 event feed dates | `fm/z2auto-ux-d-evidence` at `37c3a56` |
| U2 empty-card error | `fm/z2auto-ux-a-editor`, https://forgejo.bugglez.lan/Henock/zigbee2mqtt-automations/pulls/2 |
| U5 Active versus run-once | `fm/z2auto-ux-a-editor`, https://forgejo.bugglez.lan/Henock/zigbee2mqtt-automations/pulls/2 |
| U10 Test and Run instructions | `fm/z2auto-ux-a-editor`, https://forgejo.bugglez.lan/Henock/zigbee2mqtt-automations/pulls/2 |
| U6 cold-landing orientation | `fm/z2auto-ux-b-shell` at `a0fa58e` |
| U8 Reload from disk | `fm/z2auto-ux-b-shell` at `a0fa58e` |
| U7 phone first row | `fm/z2auto-ux-c-phone`, https://forgejo.bugglez.lan/Henock/zigbee2mqtt-automations/pulls/1 |
| U9 phone status strip | `fm/z2auto-ux-c-phone`, https://forgejo.bugglez.lan/Henock/zigbee2mqtt-automations/pulls/1 |

U4, the device-capability editor, is the only one of the eleven that nothing closes; it stays wave 3 work.

These ten close when their branches land, and a wave must not re-implement them: each is verified in the
running console after landing, not trusted from this list.

An interface idea that already fixes one of these closes it in I4 or W3-01, and the wave report names which
ticket was closed that way. That is a merge, not a drop: a U item may only disappear from wave 3 by being
observed fixed in the running app.

## Wave 4 - hardening

- H1 - skip a scene already on the run stack - done when a scene that runs itself, directly or through another scene, records a skipped action instead of recursing, and the run still completes
- H2 - guard Enable and Disable with the definition hash - done when Enable or Disable from a stale console tab is refused with the same sentence Save uses
- H3 - publish state only when a summary field changes - done when one trigger produces one event record and no full-state publish unless a summary field the console reads has changed
- H4 - preserve comments through a console write - done when a console Enable leaves the comments and key order in automations.yaml intact (the code half of D6)

## Wave 5 - guest mode, gated

- G1 - build the MQTT condition source only on the evidence in the ruling - done when either a recorded real-user request exists and the condition is implemented with its schema field, validation and tests, or the evidence is absent and no code exists

## The Home Assistant ruling

**Decision.** Guest mode needs one MQTT-backed condition source and nothing else. Home Assistant keeps
ownership of the mode. The extension gets no Home Assistant token, in either deployment. Nothing is built
now.

**Why one primitive and not two.** The contract report proposed an MQTT trigger and an MQTT action. The
critic refuted that as a minimum on two grounds. The read side already exists: HA can publish
`{"name": "..."}` to `<base_topic>/automations/request/run` today and run a named automation, so a trigger
is optional. And the suppression rule both reports want is an entity condition on the flag, while
`evaluateEntityCondition` resolves only zigbee2mqtt entities; a topic trigger plus a topic publish cannot
create a condition value. The smallest primitive that delivers the design is therefore a condition, and an
arbitrary-publish action would add a new safety surface — any topic, with z2m's broker credentials — for
nothing.

**Consequence.** The only deliverable is the recipe below, carried as documentation (P1). The extension's
bundle, its schema and its upstream diff stay untouched for this feature. No `homeassistant_api` is added
to the add-on. The fail-closed latch and the 24 h TTL are not built and are not backlog: they specify a
feature the ruling does not build.

### The recipe, wireable today with stock Home Assistant and stock z2auto

1. In Home Assistant, create the mode. `input_boolean.guest_mode` is the whole state.

   ```yaml
   input_boolean:
     guest_mode:
       name: Guest mode
       icon: mdi:account-multiple
   ```

2. Choose one zigbee2mqtt entity to carry the flag. z2auto can only read zigbee2mqtt state, so the flag
   must be a device or group z2m already publishes — a spare smart plug, or a group whose members you can
   afford to switch. Name it, for example, `Guest mode flag`. There is no virtual entity today; this
   limitation is exactly why the condition primitive would exist.

3. In Home Assistant, one automation carries the helper into zigbee2mqtt:

   ```yaml
   automation:
     - alias: Carry guest mode into zigbee2mqtt
       trigger:
         - platform: state
           entity_id: input_boolean.guest_mode
       action:
         - service: mqtt.publish
           data:
             topic: zigbee2mqtt/Guest mode flag/set
             payload: >-
               {"state": "{{ 'ON' if is_state('input_boolean.guest_mode', 'on') else 'OFF' }}"}
   ```

4. In z2auto, every automation that must pause while guests are present carries the flag as a condition.
   Conditions are AND-ed and compare equality, so "guest mode is off" is one condition:

   ```yaml
   Hallway motion:
     trigger:
       entity: Hallway motion sensor
       attribute: occupancy
       equal: true
     condition:
       entity: Guest mode flag
       state: OFF
     action:
       entity: Hallway light
       payload: turn_on
   ```

   A guest-only automation carries `state: ON` instead.

5. Keep the mode's lifetime and its feedback in Home Assistant: an auto-off timer, a `schedule` helper, or
   a calendar event polled every 15 minutes; notifications through `notify`. z2auto cannot notify anyone.

6. The latch is free with this recipe. The flag is a real device state, so if Home Assistant is down the
   flag keeps its last value and guest suppressions stay in force; the mode freezes rather than clearing.

What this recipe cannot do, and does not pretend to: restore previous brightness, setpoints or cover
positions (z2auto has no read-then-restore), notify, or read any Home Assistant entity. Those belong to HA,
which already has helpers for them.

### What would have to be true for the primitive to be built

1. A real user asks to gate an automation on a flag that is not a zigbee2mqtt entity. This is the gate; the
   other three are context.
2. Install-base data shows the Home Assistant share is high enough to justify the work. No report has that
   number, and the condition shape would still be a condition, not a trigger/action pair.
3. zigbee2mqtt gains a supported virtual-device mechanism that exposes an HA helper as a z2m entity. That
   would make even one primitive unnecessary and restore "skip entirely".
4. Home Assistant gains a way to set a zigbee2mqtt entity's state without a device. It cannot today.

If the gate opens, the primitive is one configurable MQTT-backed condition source: subscribe to one
retained topic, expose its value as a condition value for `evaluateEntityCondition`, read-only so it cannot
publish anywhere. It costs one schema field, its validation and its tests; no token, no dependency, no HA
coupling, and a small upstream diff.

## Rejected: the critic's ten

This section is a requirement of the plan, not an appendix. Nothing here is backlog.

| Item | Why it is rejected |
|---|---|
| Gap 2.3 - the console package name `z2m-automations-gui` differs from the product name | Taste, not a defect: the package is private, the version is correct, and no user sees it. |
| UX critic taste bullets - per-row Enable/Disable, Duplicate beside Remove, double counts, the H1 focus ring | Taste by the critic's own labelling; preferences, not defects. Wave 2 may change them freely. |
| HA contract - "exactly two primitives" | The evidence did not hold: the read side already exists via `request/run`, and the suppression design needs a condition the two primitives cannot provide. |
| HA contract - fail-closed latch and 24 h TTL | Out of scope: it specifies a feature the ruling does not build, and keeping it would smuggle a build decision into the backlog. |
| HA contract - `homeassistant_api: true` on the add-on | Out of scope: no HA REST access is needed for the sanctioned primitive. |
| HA contract - the notification design via the action primitive | A duplicate of the action primitive, which the ruling rejects. |
| Prior art - "skip entirely" as the final verdict | Refuted in part: a read-only condition is cheap, generic and HA-agnostic, so the ceiling is one primitive, not zero. Its timing argument is adopted. |
| Gap audit non-finding - README.md's "ON OFF" versus the `state: true` example | Not a defect: both forms work, an equality comparator over any attribute. |
| UX critic - "redesign the editor into a guided builder" as a separate item | Not rejected as a finding, but it is the fix shape for U4, not a separate defect; it is carried inside U4. |
| UX critic's "what works" list | Not findings. No action; it is regression guidance for the interface waves. |

## What green means at every wave close

- Extension: `npm test` prints 134 pass, 0 fail. `npm install` is a prerequisite on a fresh checkout,
  because the suite runs `tsc` first.
- Console: `cd gui && npm run build && npm test` prints 899 pass, 0 fail. Without the build, three
  frontend-serving tests fail; the baseline is 899/0 only after a build. One unidentified console flake was
  observed once in four critic runs; a single failure that does not recur is recorded, not ignored.
- Visual gate, by hand: `node scripts/visual-gate.mjs` prints 8/8, and `node scripts/restart-recovery.mjs`
  passes, whenever a wave changes the interface.
- Every wave ends with a critic pass and one report in the report hub that names every decision taken and
  everything the critic rejected. A wave with a red suite or an unlinked report is not closed.

This file is this fork's own planning record. It stays out of any path upstream owns, and the fork pushes
only to `origin`.
