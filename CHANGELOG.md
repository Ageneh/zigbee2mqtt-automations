# <img src="matterbridge.svg" alt="Matterbridge Logo" width="64px" height="64px">&nbsp;&nbsp;&nbsp;z2auto changelog

All notable changes to this project will be documented in this file.

This file tracks the project version, `4.0.0` in `package.json`. The extension and the Home Assistant
add-on (`config.yaml`) carry that version, so the Supervisor shows the same version the extension
does. The console package (`gui/package.json`) is not deployed on its own and still carries its own
`0.1.0`. Each section names the component it belongs to.

## [4.0.0] - 2026-11-29

A major version, because one change in this release stops rules that work today, and one narrows a
time span at its end. Every other change is additive or a fix.

### Read this before you upgrade

**An automation that names a device whose friendly name two devices share is refused when it loads.**
Zigbee2MQTT lets two devices share a name, and an automation stores the name alone, so such a rule
used to drive whichever device Zigbee2MQTT resolved first: the wrong bulb could switch, with nothing
saying so. The refusal names both candidates by IEEE address and model, and the rule does not run
until it is fixed. A measured house had 46 names shared by 102 entities, so this can stop many rules
at once. Two ways out:

1. Rename one of the two devices in Zigbee2MQTT, or
2. Reference the device by its IEEE address (`0x…`) instead of its friendly name.

The console lists a refused automation with the reason and does not claim it uses either device.

### The release in a minute

- **There is a web console.** A separate service, with a Home Assistant add-on, that lists your
  automations, scenes and devices as registers, opens a rule in place, edits every trigger, condition
  and action the engine runs, and shows a live event feed. It writes, tests and runs automations; it
  does not switch devices — Home Assistant does that.
- **A `webhook` action.** An automation can call a Home Assistant webhook with an optional JSON
  payload, method and timeout. The README carries a guest-mode recipe for both halves.
- **Sun conditions are authored and read in the householder's words.** "From 30 minutes before
  sunset", with the day boundary stated rather than hidden. A sun event that no day of the year has
  is refused at save.
- **An `execute_once` automation that ran stays spent across a restart**, written to
  `automations-once.yaml` with the hash of the definition it belongs to.
- **A `between` span now excludes its end.** `08:00:00-20:00:00` and `20:00:00-08:00:00` no longer
  share the boundary second, so a day and a night automation split the day with nothing in both.
- **A trigger the clock carried past says which case it is.** `last_error` carries a `kind` —
  `error`, `late` or `missed` — so a late fire is no longer read as a failure.
- **Discovery says which automations read each device**, and a device nothing reads says so.

The sections below are the full detail, one line per change.

### Upgrading from before wave 1

These five waves changed behaviour in ways an existing install can notice. Read this list before you
upgrade.

- **An automation that names a duplicated device name is refused at load and stops running.** If two
  devices or groups share a friendly name, every automation that references that name is rejected
  until it is fixed, because the name alone cannot say which device to switch. The refusal names both
  candidates (IEEE address and model). Fix it by renaming one device, or by referencing the device by
  its IEEE address (`0x…`) instead of its name. This is the change that stops rules: one measured
  house had 46 names shared by 102 entities. Scenes that name a duplicated name are refused the same
  way.
- **The end of a `between` span is now excluded.** `08:00:00-20:00:00` and `20:00:00-08:00:00` used
  to share the boundary second; each now holds its start and not its end, so a day/night pair splits
  the day with nothing in both. A pair written on the boundary second runs in one rule only.
- **An `execute_once` automation that ran stays spent across a restart.** Before, a restart re-armed
  it and it ran again. The spent state is written to `automations-once.yaml`; saving, removing or
  changing the definition makes it a new one-shot that runs once more.
- **A sun event that no day of the year has is refused at save.** A `sunrise` at the North Pole used
  to validate and never fire; it is now refused when saved. An event that is missing today but
  returns later in the year is still accepted and stays unarmed until then.
- **An entity condition fails closed on a missing reading.** An `unavailable` or `unknown` entity, or
  one that does not report the attribute, makes the condition false — including `not_equal`, which
  used to read as met and run the rule. A rule that now stops on a missing reading is not broken; the
  reading was never there to compare.

### Added

- [extension]: **A `webhook` action fires a Home Assistant webhook.** An action can now carry a
  `webhook` URL, an optional `payload` sent as the JSON body, an optional `method` (default `POST`)
  and an optional `timeout` (default 10 seconds). It is how a zigbee2mqtt automation puts a Home
  Assistant house into guest mode: Home Assistant owns the mode and the devices, and z2auto sends
  one request and nothing more. A non-2xx answer, a refused connection, a DNS failure and a timeout
  are failures and reach the existing error path: the log line and the published error event, with
  the automation's last record naming the action and the outcome. The URL is a capability; it is
  logged with its host only, never its path. The README carries the recipe for both halves and
  states what z2auto does not own.

### Changed

- [extension]: **An automation that names a duplicated device name is refused at load.** Zigbee2MQTT
  allows two devices to share a friendly name, and an automation stores the name alone, so it used
  to run against whichever device Zigbee2MQTT resolved first: the wrong bulb could switch, with
  nothing saying so. Such an automation is now rejected when it loads, with both candidates named
  (their IEEE addresses and models) in the refusal, and it does not run until it is fixed. This is
  disruptive at house scale: one measured house had 46 names shared by 102 entities, so every
  automation referencing one of those names stops on upgrade. There are two ways out: rename one of
  the two devices in Zigbee2MQTT, or reference the device by its IEEE address (`0x…`) instead of its
  friendly name. The console lists a refused automation with the reason and does not claim it uses
  either device.
- [extension]: **A trigger the clock carried past says which case it is.** The summary's `last_error`
  record now carries a `kind` — `error`, `late` or `missed` — and, for the two trigger cases, the
  trigger's `time`, the instant it was `due_at` and, when it ran, its `late_ms`. Before, the record
  was a message with no class, so the only way to tell a late fire from a failure was to match the
  engine's English. A record published without a class is read as a failure, as it always was.
- [extension]: **The late and missed log lines name the due time on the host clock.** They printed a
  UTC instant (`2026-11-17T14:00:00.000Z`) beside screens that render the host zone, so a 15:00
  Berlin trigger read as a time the owner could not match to their clock.
- [extension]: **The summary names the definition its next fire came from.** Each automation's
  summary carries `definition_hash`, the hash the `read` op returns. A page that read the definition
  earlier compares it with its own copy, so it never pairs one version's trigger line with another
  version's next fire.
- [add-on]: **The add-on installs from the Home Assistant add-on store on the author's home
  network.** The repository is published at
  `https://forgejo.bugglez.lan/Henock/zigbee2mqtt-automations.git`, and `repository.yaml` declares
  that URL, so a Home Assistant host on that network can add it as a custom repository (Settings →
  Add-ons → Add-on store → ⋮ → Repositories) and install the add-on from the store. `ADDON.md` gives
  the steps and states that a live Supervisor has not run them yet. The add-on version follows the
  project: `config.yaml` carries the project version from `package.json` instead of its own `0.1.0`,
  so the Supervisor shows the same version the extension does. A test keeps the two equal.
- [extension]: **The end of a `between` span is excluded.** `08:00:00-20:00:00` and
  `20:00:00-08:00:00` used to share the second 20:00:00 and the second 08:00:00, so a pair of
  automations written as day and night both ran on the boundary second. Each span now holds its start
  and not its end, and the pair splits the day with nothing in both and nothing in neither. A span
  that crosses midnight follows the same rule (`20:00:00-06:00:00` ends before 06:00:00). `after` and
  `before` are unchanged. The README pair says so, and the tests that asserted the old inclusive end
  assert the new one.
- [extension]: **An `execute_once` automation that ran stays spent across a restart.** Before, the
  one-shot was only dropped from memory, so a restart of zigbee2mqtt armed and ran it again. The run
  is now written to `automations-once.yaml`, beside `automations.yaml` in the zigbee2mqtt data
  directory (`/data` in the add-on image), with the hash of the definition it belongs to and the
  triggers that ran. A restart and `reload` keep it spent; saving the automation, removing it or
  changing its definition makes it a new one-shot. The state publishes `spent_at` for a one-shot
  whose triggers all ran, and the console says "ran once, spent" instead of guessing. A write that
  fails is logged and recorded as the automation's `last_error`: the one-shot is spent for that
  process, and may run again after a restart.
- [extension]: **A sun event that no day of the year has is refused at save.** A `sunrise` at the
  North Pole validates and never fires; it is now refused with a plain sentence naming the event and
  the coordinates. The rule is the narrowest honest one: the event is looked up for every day of the
  year with the same sun library the engine arms with, and refused only when no day has it. An event
  that is missing today and returns later (a `night` in a Berlin June, a `sunrise` in a Tromsø
  December) is accepted and stays unarmed until then. Definitions already on disk still load.
- [console]: **The console can say "after sunset", and in the householder's words.** The engine's sun
  condition shape (`sun: sunset|sunrise`, a signed `offset` in minutes, `after` true or false) now has
  its label, its help sentence and its two events in `gui/src/describe.js`, and a condition described
  by that module reads "from 30 minutes before sunset" or "until sunset". The help states the day
  boundary instead of hiding it: a sun condition carries no date, so "after" holds from the sun
  event until the next occurrence of the other event — after sunset, through the night until
  sunrise — and "before" holds the other half. The README documents the shape.
- [console]: **No line the console's describing module writes carries an engine word.** A test fails
  when a line from `gui/src/describe.js` contains `execute_once`, `payload`, `trigger_match`,
  `scene_save`, `canMutate`, `hash`, `definition`, `payload_off` or `automations.yaml`. The READMEs
  speak in the reader's words where they explain behaviour, and keep the literal YAML keys, filenames
  and operation names where those are the interface.
- [docs]: **Both READMEs say where switching lives.** They state that switching a light, a plug or a
  cover happens in Home Assistant, and that the console manages automations and scenes, without
  promising device control it does not have.

### Fixed

- [docs]: **The guest-mode recipe no longer ships a working webhook id.** `README.md` used
  `REPLACE_WITH_WEBHOOK_ID`, which Home Assistant accepts as an ordinary id, so a reader could paste
  both halves unchanged and get a guest mode whose password was published in a public README. A
  one-sided replacement was worse: Home Assistant answers `200` for an id it does not know, so
  z2auto reported success while nothing happened. The recipe now states the generated id's format and
  length, tells the reader to copy the whole URL with **Copy URL** into the z2auto half, says that a
  `200` proves nothing, and adds the checks that do prove it: the `curl` request, the Home Assistant
  trace, the unregistered-webhook log line and the console's **Run now**. It also names the reload
  each edit needs, the 2024.10 minimum, the button name to replace, and that the two halves are one
  automation rather than two. The `timeout` line now says the run does not wait for the answer, which
  is what the code does.
- [console]: **An automation written the way the README documents no longer opens claiming unsaved
  changes.** `trigger:`, `condition:` and `action:` may each be a single object or a list, and the
  README writes them as objects; the editor rebuilds every definition in the list form, and its
  comparison had no single-object-to-list-of-one rule, so every such automation opened dirty.
  Cancel asked "You have unsaved changes" on a file nobody touched, the same flag raised the
  browser's leave-site prompt, and the confirm card sat at the end of the scrolling body, below the
  fold, so Cancel read as broken. A single entry and a list of one now compare equal in both
  directions, recursively and in all three lists; a list of two still never equals a single entry,
  and list order is still compared. A save writes each list in the shape the file used: an untouched
  object-form automation is written back as the object it was, and a list that gains a second row is
  written as a list. The confirm card scrolls into view when it appears, the way the error slot
  already does.
- [console]: **A trigger that fired late or was missed is no longer reported as an error.** The list
  showed it in the Last error column, in the critical pill, which told an owner their automation was
  broken when the engine had done exactly what its rules say. It now reads
  `Ran late … The 15:00:00 trigger fired 5 min late.` or
  `Missed … The 17:00:00 trigger did not run: it was skipped as missed.` in the warning voice. It
  stays visible: a trigger that misses every night is a real fault. Genuine errors are unchanged, and
  the event feed now names how late a late fire ran. The column is headed **Last error or note**,
  because it carries both and a failure heading made an intended behaviour read as a fault.
- [console]: **The detail card no longer describes two versions of one automation.** After a change
  made outside the console, the card paired a trigger line from the definition it had read with a
  next fire computed from the newer one. It compares the published `definition_hash` with its own
  copy and, when they differ, withholds the trigger, conditions and actions and says the two
  hold different versions, and that the extension's copy may differ in any part. It does not say
  which of them moved or which part changed: the hash covers the whole definition, so it cannot
  tell, and naming the wrong half would present the older next fire as the current one. A change
  made from this page is not reported as a disagreement while its own re-read is in flight. An
  extension that publishes no hash is treated as unknown, never as current. **Edit** re-reads the
  definition before it opens, so the note's "Reload from disk, or open Edit" names two actions that
  both show the extension's copy rather than the one the card withheld.
- [console]: **Remove asks before it opens the confirmation.** The console reads what this caller may
  change from the new `GET /api/capabilities` route, which answers from the same predicate the
  mutating routes apply, and carries the sentence to show. A caller who cannot remove reads the
  refusal beside the button they pressed, with no destructive dialog; a caller who can remove sees
  the dialog unchanged. The answer is read on load and after every reconnect, and nothing is
  remembered across a page load. Only Remove asks first: it is the one control whose confirmation
  exists to prevent an irreversible action, so a refusal after the confirmation costs the person
  their trust in the dialog. Save, Disable, Run, Reload and pairing still refuse after the press,
  where the refusal is a sentence about the request rather than a dialog the person already agreed
  to.
- [extension]: A clock trigger whose time the clock skips fires once, at the end of the skipped hour.
  A `02:30:00` trigger on the day Europe moves from 02:00 to 03:00 ran at 03:30; it now runs at
  03:00:00. The published summary carries `next_fire_shift` (the written time, the time it fires and
  the zone) for that day, and the console states the resolved time in the list and on the detail page
  instead of the written one. On the day an hour repeats the trigger runs once, on the first 02:30; the
  engine already did this and a test now holds it.

- [extension]: A `weekday` condition combined with a `between` span that crosses midnight means the
  clock time as written again, as in every build before 167e3c3. That build moved the small hours of
  such a span to the previous day, so `weekday: [mon]` with `20:00:00-06:00:00` ran Monday 20:00 to
  Tuesday 06:00: Tuesday 00:00-06:00 ran, and Monday 00:00-06:00 stopped running, with no warning.
  It runs Monday 00:00-06:00 and Monday 20:00-24:00 again, and Tuesday small hours do not run.
  Nothing changed in meaning against the builds before 167e3c3, so load prints no warning. One
  condition cannot say "the night that began on Monday": conditions are a conjunction, so a `mon`
  condition and a `tue` condition together are false at every instant. The legacy-span warning's "It
  still runs as before" is true again for a three-part span with a weekday.
- [extension]: A time trigger that a suspend or a frozen process carried past its time is no longer
  dropped silently. The clock watch settles it: under 10 minutes overdue it runs once, late; later
  than that it is skipped and recorded as a `missed` event. Both leave a warning in the log and the
  automation's `last_error`. One occurrence has one outcome, so a clock stepped backward across a
  time that already ran does not run it a second time. This holds when the suspend crosses midnight:
  the watch re-derives the new day's triggers on resume, so an `08:00:00` trigger of a machine that
  slept from 23:00 to 08:05 runs late, and one resumed at 11:00 is recorded as missed.
- [extension]: The zone watch now reads `/etc/localtime` on every tick and makes the process adopt a
  change. A running Node process cannot observe the host zone otherwise: a zone changed any other
  way (a copied zoneinfo file, another process's `TZ`) needs a restart of zigbee2mqtt.

- [extension]: A sun trigger (`sunrise`, `sunset` and the others) is computed for the day it is armed
  for. It used to ask for the sun at 00:00:01, which answers for the previous day wherever solar noon
  falls after 12:00 local: every zone on summer time and the west of every zone all year. In March
  the sunset trigger was 1.2 to 1.8 minutes off at A Coruña and Berlin, the sunrise 1.8 to 2.4
  minutes; the gap grows with latitude. On a day the sun does not set or rise (midsummer or midwinter
  inside the polar circle) nothing is armed, a warning says so, and the nightly reload tries again.
- [extension]: A definition on disk that used `between: 00:00:00-00:00:00` or a three-part span such
  as `08:00:00-20:00:00-23:00:00` is loaded again. Both forms are still refused when saved, but a
  file written before the span rule tightened lost those automations at load. Load now reads them as
  the old engine did (equal ends mean all day, a third part is ignored) and logs one warning per
  automation. Write them as `start-end` to save them again.
- [console]: **A console restarted under an open tab recovers on its own.** The browser's
  `EventSource` gives up for good on a 502 from the ingress, so the page sat on a dead stream and
  replaced its rows with "The console hasn't heard from Zigbee2MQTT yet" — false, with the broker
  healthy. The console now re-opens the stream itself, waiting from 1 s up to 15 s, re-reads the
  state, discovery and history once it is back, and keeps a state it already holds under the
  last-known sentence instead of the never-received one. A state that went stale before any
  connection was ever established says it has not heard from the extension yet, not that a
  connection dropped. `scripts/restart-recovery.mjs` proves it end to end.
- [console]: Latitude, longitude and elevation accept any decimal. The number input's implicit step
  of 1 marked a coordinate such as 52.52 invalid and painted it as 52,52; the fields now carry
  `step="any"`, so the field accepts and shows every value the engine accepts.
- [console]: A scene card no longer calls a scene empty when its entries could not be read. A failed
  read says the entries could not be read and points at the error above; a read still in flight says
  it is still reading after ten seconds and names the extension as the side it waits on.
- [console]: **A scene entry states its action once.** A command entry read
  `kitchen_strip · turn off · action turn off`, the same instruction twice: the preset was humanised
  and then the described action said it again. It now reads `kitchen_strip · action turn off`, while
  a state payload still reads `state ON · brightness 140`, so a command entry is still told apart
  from one that sends a state. The README's scenes capture was retaken from the fixed console.
- [console]: **Five console sentences now state what the engine actually does.** The execute-once
  checkbox said "Run once, then remove itself", but the engine keeps the definition in
  `automations.yaml`, unregisters its triggers and shows it spent; the label says "Run once, then stop
  until re-armed". The scene Remove dialog said automations that run the scene will then fail; the
  action is skipped, an error is recorded and the rest of each automation still runs, and the dialog
  says that. The pairing pill kept claiming the window was open at 0:00 left for a window whose end
  was behind the clock, with Close enabled and Open disabled; that window now reads `expired`, offers
  no Close and allows Open. The Discovery panel said "No groups reported" and "No scenes reported by
  Zigbee2MQTT" while zigbee2mqtt was not answering; both say nothing was read from it yet, as the
  Devices section already did.
- [console]: **The event feed keeps two genuine events identical in every field.** Deduplication ran
  over the whole feed by content, so a retry storm or the same error fired twice inside one
  millisecond collapsed to one row. A history replay is now deduplicated against the live feed only,
  never live against live and never history against history, and rows are keyed by the record rather
  than its content so both render.
- [console]: **The feed lists the newer arrival first inside one millisecond.** The list is
  newest-first but sorted by timestamp alone, so a tie left the older arrival above the newer one. A
  live arrival now goes above an older one that shares its stamp, and the history, which the service
  serves oldest-first, is walked backwards so its ties order the same way.
- [extension]: **A manual run says when a condition stopped it.** The `run` response answered
  `{ran: false, actions: []}` both for a condition that did not pass and for a run whose every action
  was skipped, so the console could not tell them apart and blamed conditions that never existed. A
  condition stop now adds `conditions_failed: true`; a run that skipped every action answers the
  shape it always did, with no flag.
- [console]: **The detail page names the cause of an empty run, and both causes of an unarmed
  automation.** A run that sent nothing because every action was skipped read "The conditions did
  not pass, so nothing ran." It now reads "Nothing was sent: every action was skipped."; the
  condition sentence stays for the run the engine reported as stopped by a condition. A definition
  that reads active while the extension publishes inactive no longer claims the page holds a stale
  copy: the page says the definition is disabled, or the extension rejected it when it loaded it, and
  points at Edit. The list keeps its own sentence, "Open it to see which", because its reader is
  somewhere else.
- [extension]: **A skipped action records why, in the summary the console reads.** Three paths in
  `runActions` skipped an action and only wrote a log line: an entity that no longer resolves, a
  payload the target will not accept, and a scene that is gone. All three now write the automation's
  `last_error` in the shape the other errors use, naming the action by position (`action[0]`, shown
  as "Action 1") and the reason, so the list column and the detail card can say why a run sent
  nothing. A manual run also publishes the summary it changed, so the outcome and the reason appear
  without a reload; the `run` response is unchanged.
- [console]: **The detail page shows the last record the engine published.** The page had no
  last-error surface at all, so a run that skipped every action said "Nothing was sent: every action
  was skipped." and nothing about which action or why. A card under the next-fire block now shows
  the record in the list's words: the engine's own text for a failure, the console's sentence for a
  late or missed trigger, under the list's labels and pill colours. The Run panel's live region
  announces the outcome and then the reason whenever this run recorded one, including a run that
  reports it ran because a scene action counts as run before its entries do. A skip inside a scene
  is recorded on the automation that ran it, not on the scene. The reason is read only from the
  state frame that follows the press, so a record the page already held is never announced as this
  run's reason. The Scenes page gets the same treatment: `automations/state` now publishes each
  scene with its name, last run and last record, and a scene's Run row announces why nothing was
  sent. The scene Run response is unchanged.

- [extension]: **A run names every action it skipped, not only the last.** One `last_error` record
  is overwritten per skipped action, so an owner with two removed devices read only about the
  second. The `run` and `scene_run` responses and the `ran` event now carry a `skipped` list — each
  entry's `index` and the same message the record holds — beside the `actions` that ran, and a skip
  inside a scene is carried up to the run that named the scene. The single `last_error` record is
  unchanged, so a genuine error reads exactly as it did. `skipped` is absent when nothing was
  skipped, which keeps the old shape for a run that sent everything it had.
- [console]: **The run panel lists every skipped action.** The detail page and the Scenes page read
  the carried list and name each skipped action in order; a run that skipped one action still reads
  exactly as before, and an extension that publishes only the one record is read the old way.
- [extension]: **A scene written in the wrong shape says so at load.** A `scenes.yaml` written as
  `{ "Name": { "entries": [...] } }` instead of `{ "Name": [...] }` loaded without a word and ran as
  `Action 1 "undefined" not found`. The loader now logs an error naming the wrong shape, and an
  entry that has neither an entity nor a scene is reported as such. Such an entry also runs as
  `has neither an entity nor a scene, so this action was skipped` instead of naming `undefined`.
  A blank list item, and a blank `entity:` or `scene:` key, are named and skipped the same way at
  run time, so one bad entry no longer throws out of the run and drops the entries after it.
- [extension]: **An automation the extension rejected at load publishes why.** The summary carries
  `load_error`, the first validation issue in the shape the `reload` answer reports (`path` and
  `message`), so the console can say what is wrong instead of listing the automation as merely
  inactive beside one the owner switched off.
- [console]: **The list and the detail page say why an automation was rejected.** Both read the
  published reason through the one next-fire rule: the list's next-fire cell reads `rejected` with
  the reason in its tooltip, and the detail card shows the same sentence where the next fire would
  be. An automation the owner disabled still reads `disabled`/`inactive`, and one rejected by an
  older extension that publishes no reason still names both possible causes.
- [docs]: **The README says last-run history does not survive a restart.** Next to the one-shot's
  persistence promise: only the spent state is persisted, while the last run time, its outcome and
  the last error or note live in memory and start empty after zigbee2mqtt restarts.

### Added

- [console]: **Each device in Discovery says which automations read it.** Someone about to unpair a
  sensor, or wondering why a light still switches, had to open every automation to find out whether
  any of them depended on that device. Every device row now lists the automations whose published
  `entities` name it, and a device nothing reads says “not used by any automation”, so the absence is
  a fact rather than a blank row. The match is exact, so a device called `Hall` is not listed against
  an automation that only reads `Hall motion`. The mapping is derived from the summaries the console
  already holds, so a save, a removal or an enable that changes `entities` re-renders it with no
  reload and no new request. The devices, groups and scenes sections keep their headings, counts and
  empty states.
- [console]: **An automation can be switched on or off from its row in the list.** Turning one off is
  the everyday gesture, and it cost a page open, a wait for the definition read, a press and a walk
  back. Each row's Active cell now carries Enable or Disable, naming the automation it acts on so a
  screen reader hears which row it is on. The pill beside it stays what the extension published: the
  list keeps no copy of `active`, so the row follows the state frame rather than disagreeing with it.
  A request in flight disables that row's control only. A caller who cannot change anything reads
  the console's own refusal beside the control and no request is sent, and a failed request shows its
  message there without opening the automation. No wire change: the row calls the existing
  `enable`/`disable` operations.
- [console]: **The automations list can be filtered while you type.** A house with 29 automations
  does not fit one screen, and finding one meant scrolling and reading. The list now has an input
  that narrows the table on every keystroke, matching the automation's name or any of its entity
  ids, case-insensitively, with a visible Clear beside it. The three counts above the table follow
  the filter and say so in a sentence, and the count beside the heading reads `3 of 29` rather than
  the whole list. A query that matches nothing says so and offers the way back instead of an empty
  table. The shell's own sentences — waiting, stale, offline — are untouched: the filter applies to
  rows, never to what the console says about the extension. No wire change; the summary already
  carries `name` and `entities`.
- [console]: **The Test panel can be given a state to test against.** Test used to answer only
  "would this automation match what the house is doing right now?". The engine has taken
  `entity_state` all along, so the panel now lists every entity attribute the definition's trigger
  and conditions read, shows the value the last answer read for it, and takes an override. Only an
  edited row is sent, so an untouched panel sends exactly the request it always sent, and a row
  cleared again stops being an override. The verdict names the state that was tested beside the
  engine's own detail, so a match is never bare, and the panel says the value shown is what the last
  Test read, not a live device reading. A value the engine cannot compare is still answered in the
  engine's words rather than promised as a run.
- [extension]: **A sun trigger whose event does not happen on a given day says so.** When a
  `sunrise` or `sunset` (or another sun event) does not occur on today's date — a polar night, a
  midnight sun, or the day a long sunset lands on the next date — nothing is armed, as before, and
  the engine now publishes the reason: the automation's summary carries `no_next_fire_reason` naming
  every absent event in definition order, and the engine records one `not_armed` event per absent
  trigger, naming the event, the place and the date. The console shows the sentence where the next
  fire would be, and the event feed shows one row per absent event, instead of a silent gap. On a day
  the event happens, nothing extra is published.
- [extension]: The retained state carries `timezone`, the IANA zone the schedule is written in.
- [console]: The automation page names that zone when it differs from the browser's.
- [docs]: **The README shows the console.** Five captures of a running console sit under the Web
  console chapter: the automations list, one automation in full, the scenes page, a discovery view
  of eight paired devices with the automations that use them, and the list at a phone's width. The
  PNGs live in `docs/screenshots/`, and the section says which state each one was taken in.

## [0.1.0] - 2026-11-16

### Added

- [console]: First release of the web console. It runs as a separate service, holds one MQTT
  connection and mirrors the extension's retained state, and offers automation and scene management,
  a live event feed, and a discovery and pairing view.
- [add-on]: First release of the Home Assistant add-on packaging (`config.yaml`, `repository.yaml`,
  `run.sh`, `Dockerfile`), ingress-only and built from the repository root.

## [3.0.1] - 2026-11-15

### Changed

- The project is renamed to **z2auto**. It remains a fork of [Luligu/zigbee2mqtt-automations](https://github.com/Luligu/zigbee2mqtt-automations) under the Apache-2.0 license.
- The npm package name is `z2auto` and the extension logs under the `[z2auto]` prefix, except scene loading, scene validation and the scene MQTT trigger, which log under `[Scenes]`. Scene execution logs under `[z2auto]`: the run's header line goes to the process output, and each entry it sends goes through the zigbee2mqtt logger. In the zigbee2mqtt frontend's 'Filter by text' field, `[z2auto]` matches automation lines and the entries a scene sends; `[Scenes]` matches scene load, validation and trigger lines.
- README and install instructions name the extension file `automations.js` consistently.

### Unchanged, on purpose

- The extension file name `automations.js` and the exported class `AutomationsExtension` stay, because zigbee2mqtt loads the built `dist/automations.js` by file name and existing installs point at it.
- The MQTT topics `zigbee2mqtt-automations` and `zigbee2mqtt-scenes` stay. They are the wire contract existing automations publish to.
- The upstream credit assets `bmc-button.svg` and `matterbridge.svg` stay.

If you like this project and find it useful, please consider giving it a star on GitHub at https://github.com/Luligu/matterbridge-zigbee2mqtt and sponsoring it.

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="bmc-button.svg" alt="Buy me a coffee" width="120">
</a>

## [3.0.0] - 2025-09-11

### Added

- [scenes]: Added support for scenes. See the [readme](README.md).
- [readme]: Added docs for triggering an automation and executing a scene with mqtt.
- [package]: Added eslint with the usual plugins.
- [package]: Added prettier.
- [workflow]: Added Node CJ workflow.
- [DevContainer]: Added the Matterbridge Dev Container.

### Changed

- [package]: Updated dependencies.
- [package]: Updated package.json.
- [package]: Updated tsconfig.json.

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="bmc-button.svg" alt="Buy me a coffee" width="80">
</a>

## [2.0.5] - 2025-06-06

### Fixed

- [extension]: In the release 2.4.0 commit: bdb94da46e0461337f4a61b4f2a6bfa5172f608f of zigbee2mqtt, the code changed again. This fix again using a different approach. Thanks https://github.com/robvanoostenrijk for your contribute.

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="bmc-button.svg" alt="Buy me a coffee" width="80">
</a>

## [2.0.4] - 2025-06-04

### Fixed

- [extension]: In the release 2.4.0 commit: bdb94da46e0461337f4a61b4f2a6bfa5172f608f of zigbee2mqtt, the code changed again. This fix again.

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="bmc-button.svg" alt="Buy me a coffee" width="80">
</a>

## [2.0.3] - 2025-06-03

### Fixed

- [extension]: In the new release on zigbee2mqtt, the external extensions are now loaded from a temp directory. We use require to load the needed packages (yaml and data) from where we know they are.

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="bmc-button.svg" alt="Buy me a coffee" width="80">
</a>

## [2.0.2] - 2025-04-19

### Fixed

- [suncalc]: Fixed the daily reloading of suncalc times.

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="bmc-button.svg" alt="Buy me a coffee" width="80">
</a>

## [2.0.1] - 2025-03-19

### Added

- [typo]: Added the possibility to use turn_off_after with a specific payload_off. https://github.com/Luligu/zigbee2mqtt-automations/issues/16.
- [examples]: Added the example "Motion in the hallway with custom payload_off" to use turn_off_after with a specific payload_off.
- [examples]: Added the example "Configure daily".

### Fixed

- [logger]: The logger warning level is now warning and not warn.
- [typo]: Fixed a typo: https://github.com/Luligu/zigbee2mqtt-automations/pull/15. Thanks https://github.com/robvanoostenrijk.

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="bmc-button.svg" alt="Buy me a coffee" width="80">
</a>

## [2.0.0] - 2025-01-04

### Added

- [extension]: The extension signature has been updated in zigbee2MQTT 2.0.0. The PR https://github.com/Luligu/zigbee2mqtt-automations/pull/8 addressing the update has been merged. Many thanks to https://github.com/robvanoostenrijk for his contribution.

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="bmc-button.svg" alt="Buy me a coffee" width="80">
</a>

## [1.0.10] - 2024-11-29

### Added

- [mqtt trigger]: Merged PR https://github.com/Luligu/zigbee2mqtt-automations/pull/7 (thanks https://github.com/robvanoostenrijk)

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="bmc-button.svg" alt="Buy me a coffee" width="80">
</a>

## [1.0.9] - 2024-11-29

### Fixed

- [suncalc automations]: Fix conversion in toLocaleTimeString().

<a href="https://www.buymeacoffee.com/luligugithub">
  <img src="bmc-button.svg" alt="Buy me a coffee" width="80">
</a>
