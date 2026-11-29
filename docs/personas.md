# z2auto personas

Five people, fifteen tasks, one console. Each task below is a concrete job in the console or in
`automations.yaml`, with the observable criterion that says whether the console finished it. The
`## Walk` section records what the built console actually did for every one of them.

The five are hypotheses, not interview data: the repository has no user research yet. They are
derived from what the product does today — the rules register, the detail page and its Test and Run
panels, the scenes, Schedule, Events, Migration and Discovery screens, the reload path, and the
access model (administrator, bare address, one-day run-only link) — and from the two halves the
README describes: the zigbee2mqtt extension that owns the YAML files, and the console that reads and
writes them over MQTT.

## 1. Nadia Osei — the homeowner

**Who.** Owns the house and pays for the install, has never opened a YAML file, and checks the
console over coffee on a laptop.

**Wants.** One screen that says whether the house did what it should last night, and one button to
add a bulb without calling the person who installed it.

1. Read the register for the rule whose latest record is red, then find the same failure in
   **Events**.
   **Pass:** the row carries the engine's own error in red without being opened, and **Events**
   carries the same failure with the same date and time.
2. Add a new bulb: open the pairing window in **Discovery**, see it open with its guidance, close it
   and see it closed.
   **Pass:** the panel reads open with the guidance line, Close flips it to closed, and the guidance
   is gone.
3. Ask whether the 07:00 rule ran after last night's restart.
   **Fail:** the row shows an empty last run, and nothing on the screen tells "never ran" from
   "history cleared by a restart" — the extension keeps that history in memory only.

## 2. Ilse Brandt — the config-file author

**Who.** Has run zigbee2mqtt on a home server since before the console existed, writes every rule by
hand, and reads YAML faster than a form.

**Wants.** A console that is a truthful witness to the file — every key shown, nothing refused
silently, and nothing written around the values she wrote.

4. Hand-edit `automations.yaml` to add one rule and break another, then press **Reload from disk**.
   **Pass:** with the retained state carrying one added rule and one refused definition, the new row
   appears and the refused one is named under **Migration** with the engine's reason.
5. Open a rule carrying keys the cards do not model in the **JSON view**, then press Save without
   changing anything.
   **Pass:** the JSON view carries every key the cards do not model, the Save reports ok, and the
   definition re-read after it still carries every key.
6. Change a rule from the console, then read the comment above its block in `automations.yaml`.
   **Pass:** the comment, the blank lines and the quoting survive byte for byte, and only the leaf
   the save changed is different.

## 3. Tobias Rehm — the console editor

**Who.** Moved off hand-editing after one too many late-night syntax errors and now expects the cards
to know what the chosen device can actually do.

**Wants.** Change a rule without learning the schema, and see what the engine would do before it
does it.

7. Duplicate a rule and change the copy's trigger to 06:30 in the cards.
   **Pass:** the editor opens pre-filled, Save reports ok, the new row appears with the trigger the
   editor saved, and the original is unchanged.
8. Choose the hallway light as an action target and look at the payload controls.
   **Fail:** the card offers no attribute suggestions for that device — it is a preset select and a
   free JSON box — and it accepts an attribute the device does not report.
9. Press **Test** on the hallway rule.
   **Pass:** the panel names whether the trigger matches and each condition's outcome, names a
   missing reading as missing rather than merely false, and adds no run to the history.

## 4. Jonas Keller — the phone glance

**Who.** Was woken at 03:00 by the hallway light and reaches for a phone in one hand, with no
interest in the product's vocabulary. He uses no other device.

**Wants.** Find the rule that fired, stop it in one tap, and see what else will fire tonight.

10. At 390 px, open **Schedule** and read what fires tonight.
    **Pass:** the fires are in order, every rule with none is under **No scheduled fire** with its
    reason, and the shared-device block names the hallway lamp with the number of rules it renders.
11. Disable the hallway rule from its row.
    **Pass:** one press flips it to inactive without opening the rule, the row stays in **Rules**,
    and the detail page agrees.
12. Press **Run now** on the rule.
    **Pass:** the run panel reports the outcome and names every action it skipped.

## 5. Priya Raman — the handed link

**Who.** Is house-sitting for a week with a one-day run-only link on a phone, no account, and no
interest in automations. She uses no other device.

**Wants.** Get the house into its away state and know what else the link lets her touch, without
breaking anything.

13. Open the link at 320×800.
    **Pass:** the view-only statement is up front, the pill reads **view only**, the first automation
    row sits in the top half, and the address bar no longer carries the grant.
14. Run the Away scene, then try to edit it.
    **Pass:** Run is live and the scene card's last run updates; Edit is off, and the console states
    up front that the link can only run automations and scenes.
15. Open **Discovery**.
    **Pass:** every device carries its capability pills and the automations that use it, **not used
    by any automation** where none does, and the page states in one line that it does not read or
    toggle device state.

## Walk

**How it was run.** The built console (`gui/dist`) served on loopback, an in-process `aedes` broker
carrying one household fixture — eight automations (one refused at load), four scenes, seven devices — and headless Chrome
driven through Playwright, the same way `gui/scripts/visual-gate.mjs` and the console tests drive the
stub. The administrator's browser presents the service's bearer token; without one the console
refuses every mutation, which would fail Save, Reload, Disable and Run for the wrong reason. The
run-only links are created through `POST /api/grants`, the way the console's **Share run-only link**
action creates them. No real zigbee2mqtt and no real Home Assistant are involved.

**What the walk scores.** Only what the console renders: text, state, the address bar. Task 6 is the
one exception — the file is not console-visible, so it is checked at the save path the console's Save
goes through: `opSave` → `writeAutomationsFile` → `writePreservingYaml` (`src/automations.ts:1838`).
The writer is bundled from that source and run on a commented file with one leaf changed, the way a
console save changes it. Fixture arithmetic (a next fire, a sunset time) is not scored; only what the
console shows about it.

| # | Persona | Task | Result | Evidence |
|---|---|---|---|---|
| 1 | Nadia | Read the red record and find it in Events | pass | the row reads "Last error 38 min ago event condition is false for entity “Front door contact”: it is unavailable…"; Events carries the same failure under its day |
| 2 | Nadia | Pair a new bulb | pass | "Pairing window open · 3:59 left" with "hold the device's pairing button…"; Close reads "Pairing window closed." |
| 3 | Nadia | Did the 07:00 rule run after the restart? | **fail** | the row reads "Last run —"; nothing distinguishes never-ran from a history cleared by a restart |
| 4 | Ilse | Reload after a hand edit | pass | "Reloaded 9 automations and 4 scenes"; the new row appears; Migration names the refused rule with the engine's reason |
| 5 | Ilse | JSON view and a no-change Save | pass | the JSON carries `description`, latitude, longitude and elevation; Save reports ok; the re-read definition still carries them |
| 6 | Ilse | The comment survives a console save | pass | both comments and the blank line survive; only `turn_off_after` changes (120 → 180) |
| 7 | Tobias | Duplicate and move the trigger to 06:30 | pass | the copy "Hall light on motion copy" is saved and listed; the original is unchanged |
| 8 | Tobias | Payload controls for the hallway light | **fail** | a preset select and a free JSON box; no attribute list derived from the lamp's exposes (state, brightness) |
| 9 | Tobias | Press Test | pass | "Trigger match matches"; the condition "is not met … it is unavailable, so attribute 'contact' could not be read"; history unchanged |
| 10 | Jonas | Schedule at 390 px | pass | six fire cards; "No scheduled fire" lists the rest with reasons; "Hallway lamp — 4 rules name this device"; the document is 390 px in a 390 px viewport |
| 11 | Jonas | Disable from the row | pass | the row flips to "inactive / Enable" and stays; the detail reads "Not armed: it is disabled in its definition…" |
| 12 | Jonas | Run now | pass | "nothing ran · Nothing was sent: every action was skipped. Hallway lamp: the device is unavailable." |
| 13 | Priya | Open the link at 320×800 | pass | pill "view only"; "View only. This link can run automations and scenes, and nothing else."; first row at y=397 of 800; the address dropped the grant |
| 14 | Priya | Run Away, then try to edit | pass | "ran · 1 action sent"; last run "just now · ran"; Edit is disabled and the view-only statement is shown |
| 15 | Priya | Discovery | pass | 10 "Used by" pills, one "not used by any automation" row, capability pills on every device; "it does not read or toggle device state" |

**Result: 13 pass, 2 fail.** The two failures are the findings this walk exists to produce:

- **The register has no memory across a restart.** A rule with no run since the last restart and a
  rule that has never run read the same: an empty last-run cell. The README says the history is kept
  in memory, so this is a deliberate limit, but the console does not say which case the reader is
  looking at, and a person asking "did it run last night?" cannot tell.
- **The action card does not narrow by device capability (U4).** With the hallway light chosen, the
  card offers a free JSON payload box and no attribute suggestions, so it accepts a payload the
  device cannot honour; the extension is the only thing that would refuse it, and only if it
  validates the attribute. The device's own exposes — `state`, `brightness` — are already known to
  the console, which uses them for trigger and condition hints but not for actions.

Both are recorded, not repaired: this walk is a baseline, and a product change belongs in its own
ticket.
