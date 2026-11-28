# Three console interfaces — the verdict

Wave 2, stage B, tickets I1–I4. Three ideas, not three themes: each is a different answer to
"what is this console for", and each renders the same four screens from the same fixture at
1280×900 and 390×844. The judge is 390 px, because that is where the current console was worst and
where a person stands in front of a light that did not come on.

All three keep the Flight Deck token set unchanged — `tokens.css` in each folder is a verbatim copy
of `gui/src/styles/tokens.css` and no idea introduces a colour literal. The difference between them
is structure, which is the only difference that counts here.

| Idea | Folder | Premise |
|---|---|---|
| A — Register | [`register/`](register/index.html) | The console is one register of rules; opening a rule expands it where it sits, and scenes and events are the same register under another lens. |
| B — House | [`house/`](house/index.html) | The console is the house's devices; an automation is a rule attached to the devices it touches, so you find a rule through the device that did not work. |
| C — Duty board | [`duty-board/`](duty-board/index.html) | The console is a board ordered by time; what fires next and what fired last are the surface, and a rule is a line on it. |

Shared content: [`content.md`](content.md). Captures: [`captures/`](captures).

## The verdict: A, Register, wins

The question a phone asks is "why did this light not come on". A puts that answer in the row itself:
tap the rule, and its next fire, last run and last error open where the rule sits, with the editor
directly beneath them. Nothing is pushed, nothing is popped, and the other eleven rules stay on
screen, so a second look costs no navigation.

B answers a different question well — "what does this device do?" — but its answer to the failure
question is behind the whole map. C answers "what happens next?" first and "what just happened?"
second, which is the right order for a schedule and the wrong order for a fault.

| Idea | 390 px capture | The one concrete defect |
|---|---|---|
| A | ![A at 390](captures/register-automations-390.png) | In the editor, Save sits 945 px below the first field with no sticky commit; the person scrolls the entire form to find it, and a scroll away loses the position. |
| B | ![B at 390](captures/house-automations-390.png) | The selected device's rules begin at 1,365 px, below all thirteen device cards; the primary action of the screen is a full-page scroll away from the choice that produced it. |
| C | ![C at 390](captures/duty-board-automations-390.png) | The "Next" lane leads with an inactive rule that cannot fire ("won't fire until enabled"), so the lane that claims to say what fires next opens with something that will not. |

A wins with a defect, not without one: it is the only idea whose defect is inside a task the person
chose to start, rather than in the way they reach it.

## Polish after the critic

The critic attacked A and filed ten findings; one structural risk is recorded separately. Each is
fixed in the winning prototype or rejected with a reason.

| # | Finding | Disposition |
|---|---|---|
| 1 | The row had no Enable/Disable, so the everyday gesture cost an expansion plus a second press. | Fixed: the row is a container with a name button that expands and a separate per-row switch; the expanded panel keeps its own control. |
| 2 | The detail opened in edit mode, so the diagnosis gesture landed in a live form. | Fixed: the detail opens read-only; `Edit` reveals the editor; `Cancel` closes it. Both states are captured. |
| 3 | An inactive rule showed a next fire it could not honour. | Fixed: inactive rows read `disabled` in that cell, as today's console does. |
| 4 | Remove had no confirmation and no undo. | Fixed: `Remove…` opens the console's confirmation dialog with the file and history consequences stated. |
| 5 | The discovery map has no screen. | Rejected: the wave specifies four screens and discovery is not one of them. The gate that presses Discovery runs against the unchanged production console, which passes 12/12; it does not run against these records. |
| 6 | No empty, loading, offline or stale state is drawn. | Fixed in the record: the register index now shows the four sentences the register must show instead of rows, in the console's own words. |
| 7 | The error pill carried no day, and the failed payload did not match the definition shown. | Day fixed (`Mon 18:31`). The payload mismatch is the fixture's own (the visual gate's error names `payload_off` while the scene's first action is `turn_on`); changing it would diverge from the content all three ideas share, so it is recorded, not invented away. |
| 8 | No screen showed changing a trigger time, the named edit task. | Fixed: the open rule is Evening scene, a time trigger, and the editor carries `At` and `Days`. |
| 9 | "No navigation between screens" is false in the artefact: each lens is a page load that drops the filter and the open rule. | Rejected: the artefact is static files so it can be viewed without a server; the design is one document with three lenses and one history entry per expansion, and wave 3 implements it as one. |
| 10 | Event rows cannot take you to the rule that failed. | Fixed: each event's automation name links back to the rules lens. |

The access review found and I fixed: a `role="switch"` with `aria-pressed` and no keyboard path
(duty board), `--fd-text-3` at 4.41:1 on `--fd-surface-2` for metadata, a 4.0:1 placeholder, the
register's desktop labels being `display:none` rather than screen-reader-only, a clipped focus ring,
a colour-only "current" chip, and skip links missing from three pages per idea.

### Open structural risk

A's vocabulary is "one register of rules", and a device is not a rule. The discovery map therefore
cannot be a lens over that register without the register coming to mean "any table". Either wave 3
gives the shell a second, device-shaped surface (which is a different idea) or discovery stays a
separate screen, and A's "no navigation" claim narrows to the three rule-shaped lenses. This is
filed as a decision for wave 3; it cannot be polished away here.

## What was rejected

- **A separate skin per idea.** Colour, type scale and spacing are identical across the three by
  design; the brief rejects a different colour as a different idea, and identical material makes the
  structural difference the only variable.
- **Predicting a fire time for event automations.** None of the three invents one; A and C say
  "fires on motion", B says "on motion · no instant".
- **A device map as the home screen for all three.** It is B's premise, and B's own defect shows why
  it cannot be the only structure: on a phone it puts the answer below the map.
- **The critic's findings are filed in the wave report** (`data/z2auto-ui-directions/report.md` in
  the supervisor's home), with each one fixed here or rejected with a reason.

## How the prototypes are built

Static HTML and CSS, one file per screen, one small index per idea, and a ten-line inline script
that toggles an expanded row so the record can be inspected. No build step, no framework, no
dependency, nothing the console imports. Open any `index.html` directly.
