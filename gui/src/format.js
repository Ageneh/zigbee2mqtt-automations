// One vocabulary for time and for engine text.
//
// The console shows the same moment in four places, and each one wants a different shape: a table
// cell wants a clock time, a tooltip wants the full absolute stamp, a feed row wants "12 min ago".
// The extension writes log syntax (`#entity#`, `action[0]`, `payload_off`) into messages that reach
// the screen; normalising it here means every screen says it the same way.

import { redactWebhookUrls, webhookFailureText } from './describe.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// A name or a log line comes from the engine, so it can carry anything. Only two kinds of character
// are dangerous to render: the C0/C1 controls (NUL and DEL included), which are invisible and can
// hide the rest of a name, and the bidi embeddings, overrides and isolates, which reorder what
// follows them so a name reads as a different one. Everything a person may legitimately type stays:
// the zero-width joiner and non-joiner, the left-to-right, right-to-left and Arabic letter marks,
// and the soft hyphen. Replacing those would rewrite an Arabic, Hebrew or emoji name instead of
// making it safe. What is replaced gets a visible placeholder; the raw value stays the one every
// request carries.
const UNSAFE_DISPLAY = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g;

export const DISPLAY_PLACEHOLDER = '\ufffd';

// The engine's full condition sentence, with or without its `event condition is false for` prefix.
// Group 3 is the value the engine read, and everything after it is the comparison it failed.
const CONDITION_SENTENCE = /^(?:event condition is (?:false|true) for )?entity #([^#]+)# attribute '([^']*)' is '([^']*)'/;

// The engine's newer condition sentences say why a value could not be read, instead of quoting it:
// `… for entity #lamp_hall#: it is unavailable, so attribute 'state' could not be read`, and
// `… for entity #kitchen#: it does not report attribute 'brightness' in its current state`. They
// are folded back into the quoted shape `CONDITION_SENTENCE` reads, so one set of rewrites covers
// both. Group 1 is the entity, group 2 the value (`undefined` for an absent attribute).
const UNREADABLE_CONDITION_SENTENCE = /^event condition is (?:false|true) for entity #([^#]+)#: it is (unavailable|unknown), so attribute '[^']*' could not be read$/;
const ABSENT_ATTRIBUTE_SENTENCE = /^event condition is (?:false|true) for entity #([^#]+)#: it does not report attribute '([^']*)' in its current state$/;

// A trigger detail: `<entity>.<attribute> = <json value> <comparator>`.
const TRIGGER_SENTENCE = /^([^;]+?)\.([A-Za-z0-9_]+) = (.*)$/;

/**
 * Text as a person should see it: engine-supplied strings with the control and bidi characters that
 * could hide or reorder it replaced by a visible placeholder.
 *
 * @param {unknown} text text as the engine wrote it
 * @returns {string} the same text, safe to render
 */
export function displayText(text) {
  if (text === undefined || text === null) return '';
  return String(text).replace(UNSAFE_DISPLAY, DISPLAY_PLACEHOLDER);
}

// What the engine's own `matchTimeString` accepts, and nothing else: exactly `HH:MM:SS`, every field
// two digits and in range. The engine refuses anything shorter at validation and never arms it, so a
// trigger written `07:30` cannot fire. The console reports that rather than guessing what was meant.
const ENGINE_CLOCK_TIME = /^([01]\d|2[0-3]):([0-5]\d):([0-5]\d)$/;

// The zone a time is shown in, when the browser can name it. Read once: the zone does not change
// while a page is open, and a render should not pay for the lookup.
let cachedZone;

/**
 * A timestamp the console shows: the clock time when it is today, otherwise the date and time.
 *
 * @param {string|undefined} iso ISO timestamp
 * @param {number} [at] the instant "today" is judged against, in epoch milliseconds
 * @returns {string} display text, or an em dash when there is nothing to show
 */
export function formatTime(iso, at = Date.now()) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  const sameDay = date.toDateString() === new Date(at).toDateString();
  return sameDay ? date.toLocaleTimeString() : date.toLocaleString();
}

/**
 * How long ago or how far ahead a timestamp is, in the coarsest unit that still reads.
 *
 * @param {string|undefined} iso ISO timestamp
 * @param {number} [now] current time in epoch milliseconds
 * @returns {string} display text, or an em dash when there is nothing to show
 */
export function relative(iso, now = Date.now()) {
  if (!iso) return '—';
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return '—';
  const delta = then - now;
  const distance = Math.abs(delta);
  const future = delta > 0;
  if (distance < MINUTE) return 'just now';
  if (distance < HOUR) {
    const minutes = Math.round(distance / MINUTE);
    return future ? `in ${minutes} min` : `${minutes} min ago`;
  }
  if (distance < 22 * HOUR) {
    const hours = Math.round(distance / HOUR);
    return future ? `in ${hours} h` : `${hours} h ago`;
  }
  if (distance < 48 * HOUR) return future ? 'tomorrow' : 'yesterday';
  return new Date(then).toLocaleDateString();
}

/**
 * The time of day, for a log line where the date is implied by the surrounding list.
 *
 * @param {string|undefined} iso ISO timestamp
 * @returns {string} `HH:MM`, or an em dash when there is nothing to show
 */
export function clock(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

/**
 * The calendar day a timestamp falls on, as a reader names it: `Today`, `Yesterday`, or the date.
 * A feed that shows only the clock time cannot place a row older than the current day, so it
 * groups rows by this label. An unreadable stamp returns an empty string, which callers treat as
 * "no divider".
 *
 * @param {string|undefined} iso ISO timestamp
 * @param {number} [at] the instant "today" is judged against, in epoch milliseconds
 * @returns {string} the day's label
 */
export function dayLabel(iso, at = Date.now()) {
  const date = new Date(iso ?? '');
  if (Number.isNaN(date.getTime())) return '';
  const sameDay = (left, right) =>
    left.getFullYear() === right.getFullYear() && left.getMonth() === right.getMonth() && left.getDate() === right.getDate();
  const today = new Date(at);
  if (sameDay(date, today)) return 'Today';
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (sameDay(date, yesterday)) return 'Yesterday';
  return date.toLocaleDateString();
}

/**
 * Whether the engine would accept a trigger's clock time.
 *
 * @param {unknown} text the trigger's `time`, as the definition has it
 * @returns {boolean} whether the engine's `matchTimeString` would arm it
 */
export function engineAcceptsTime(text) {
  return typeof text === 'string' && ENGINE_CLOCK_TIME.test(text);
}

/**
 * The words a run's outcome is shown in. The engine records `ran` or `nothing_to_do`; the second is
 * a key, not a sentence.
 *
 * @param {string|undefined} outcome the outcome as the extension recorded it
 * @returns {string} the outcome as a person reads it
 */
export function outcomeText(outcome) {
  return typeof outcome === 'string' ? displayText(outcome.replace(/_/g, ' ')) : '';
}

/**
 * Whether a list state means the published next fires are the last ones heard rather than current.
 * The list and the detail card both ask this one question of the shell's one `listState`, so they
 * cannot disagree about it.
 *
 * @param {string|undefined} listState the shell's list state
 * @returns {boolean} true when the state is stale
 */
export function isStaleListState(listState) {
  return listState === 'stale';
}

/**
 * The sentence for a next fire whose instant is behind the clock the console reads. The console
 * judges it by the browser's clock, which is not the extension's, so a browser clock that runs ahead
 * gives the same sight as an extension that published nothing newer; the sentence names both.
 *
 * @param {string} shown the passed instant as the caller renders it
 * @returns {string} the sentence
 */
export function passedNextFireSentence(shown) {
  return `Next fire was ${shown}; that time has passed on this browser's clock and the extension has published no newer one. A browser clock that runs ahead looks the same.`;
}

/**
 * Whether an automation's last error is still the latest word on it. The engine never clears
 * `last_error`, so an error older than the last recorded run belongs to something that has since
 * been followed by a run; it is history, not the current state.
 *
 * @param {{last_run?: {at?: string}, last_error?: {at?: string}}} automation one automation summary
 * @returns {boolean} whether the error is at least as new as the last run, or the two cannot be compared
 */
export function errorIsCurrent(automation) {
  const errorAt = Date.parse(automation?.last_error?.at ?? '');
  const runAt = Date.parse(automation?.last_run?.at ?? '');
  if (Number.isNaN(errorAt) || Number.isNaN(runAt)) return true;
  return errorAt >= runAt;
}

/**
 * A span of time as a reader says it: `45 s` under a minute, `5 min` from there on.
 *
 * @param {number} ms the span in milliseconds
 * @returns {string} the span in words
 */
export function durationText(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  if (ms < MINUTE) return `${Math.round(ms / 1000)} s`;
  return `${Math.round(ms / MINUTE)} min`;
}

/**
 * Whether a write was refused because the definition moved since this page read it. The extension
 * answers every such refusal with one sentence, and Save already turns it into a conflict; Enable
 * and Disable have no dialog to reopen, so they say it here instead.
 *
 * @param {unknown} message the failure's message, as the request layer reported it
 * @returns {boolean} whether the definition changed under the page
 */
export function staleWriteRefusal(message) {
  return typeof message === 'string' && /changed since it was read/.test(message);
}

/**
 * The sentence a refused toggle shows when the definition moved under the page. It names the rule
 * being edited elsewhere and the control that re-reads it, in the householder's words rather than
 * the file name, and it says nothing was applied.
 */
export const STALE_WRITE_SENTENCE =
  'Not changed: the rule was edited elsewhere since this page loaded it. Reload, then try again.';

/**
 * The sentence for a rule whose trigger fired and was stopped by a condition, so no action ran. The
 * engine publishes only the condition's position; the words are the console's, because the engine's
 * own detail is a log line with definition keys in it.
 *
 * @param {{at?: string, condition_index?: number, reason?: string}|undefined} lastBlocked one summary's block record
 * @param {{devices?: Array<{friendly_name?: string, ieee_address?: string}>}} [options] known devices, so a
 *   reason naming `#entity#` reads as its friendly name
 * @returns {string} the sentence, or an empty string when the summary carries no block
 */
export function blockedSentence(lastBlocked, { devices = [] } = {}) {
  if (!lastBlocked || typeof lastBlocked.at !== 'string') return '';
  const index = Number(lastBlocked.condition_index);
  const which = Number.isInteger(index) && index >= 0 ? `condition ${index + 1}` : 'a condition';
  // A block can name why it did not hold: a device that is offline is a different fact from a value
  // that simply did not match, and the row must not hide it behind "condition did not hold".
  const reason = typeof lastBlocked.reason === 'string' ? engineDetailText(lastBlocked.reason, { devices }) : '';
  const because = reason === '' ? '' : ` ${reason.replace(/[.!?]$/, '')}.`;
  return `Triggered, but ${which} did not hold, so nothing ran.${because}`;
}

/**
 * What class a `last_error` record belongs to: a failure, a late fire, or a missed trigger.
 *
 * The engine publishes the class, so the console never has to match the engine's English. An older
 * extension sends the record without one, and that is a failure, exactly as it always was.
 *
 * @param {{kind?: string}|undefined} lastError one automation's `last_error` record
 * @returns {'error'|'late'|'missed'} the class the record is shown as
 */
export function errorKind(lastError) {
  const kind = lastError?.kind;
  return kind === 'late' || kind === 'missed' ? kind : 'error';
}

/**
 * The label a record is shown under. A late or missed trigger says what happened; a failure keeps
 * the wording it always had, including the distinction between the current error and one an older
 * run has since superseded.
 *
 * @param {{last_run?: {at?: string}, last_error?: {at?: string, kind?: string}}} automation one automation summary
 * @returns {string} the label
 */
export function errorLabel(automation) {
  const kind = errorKind(automation?.last_error);
  if (kind === 'late') return 'Ran late';
  if (kind === 'missed') return 'Missed';
  return errorIsCurrent(automation) ? 'Last error' : 'Error before the last run';
}

/**
 * The pill a record wears. A late or missed trigger is a warning the owner should see, never the
 * critical pill a failure wears; a failure keeps the distinction between a current one and one a
 * later run has superseded. The list and the detail page both read this one rule, so the two never
 * disagree about the same record.
 *
 * @param {{last_run?: {at?: string}, last_error?: {at?: string, kind?: string}}} automation one automation summary
 * @returns {string} the pill modifier
 */
export function errorPill(automation) {
  if (errorKind(automation?.last_error) !== 'error') return 'fd-pill--warn';
  return errorIsCurrent(automation) ? 'fd-pill--crit' : '';
}

/**
 * Whether a record is one the page did not already hold when Run was pressed: the record this run
 * made, not the one it was asked about. Two facts make the press-time summary the right thing to
 * compare against. The engine's state frame reaches the console after the run's own answer, so the
 * summary on screen at that moment is still the pre-run one. And a record can exist without any run
 * at all, when a fire threw before the engine recorded one, so comparing only the last run would
 * accept that record as a run's reason.
 *
 * @param {{last_run?: {at?: string}, last_error?: {at?: string, kind?: string}}|undefined} automation the summary the console holds
 * @param {{last_run?: {at?: string}, last_error?: {at?: string}}|undefined} before the summary it held when Run was pressed
 * @returns {boolean} whether the record is newer than anything the press-time summary carried
 */
export function recordFollowsPress(automation, before) {
  const recordAt = Date.parse(automation?.last_error?.at ?? '');
  if (Number.isNaN(recordAt)) return false;
  for (const held of [before?.last_run?.at, before?.last_error?.at]) {
    const heldAt = Date.parse(held ?? '');
    if (!Number.isNaN(heldAt) && recordAt <= heldAt) return false;
  }
  return true;
}

/**
 * What happened to a trigger the clock carried past, in the reader's words.
 *
 * The console writes this from the published class and its structured times rather than reprinting
 * the engine's log line, which carries a due instant for a log reader. The lateness stays stated:
 * a trigger that fires late or is skipped every night is a real fault, not a neutral note.
 *
 * @param {{kind?: string, trigger?: {time?: string, late_ms?: number}}|undefined} lastError the record
 * @returns {string} the sentence, or an empty string for a record that is not a late or missed fire
 */
export function settleText(lastError) {
  const kind = errorKind(lastError);
  if (kind === 'error') return '';
  const time = lastError?.trigger?.time;
  const what = typeof time === 'string' && time !== '' ? `The ${displayText(time)} trigger` : 'The trigger';
  if (kind === 'missed') return `${what} did not run: it was skipped as missed.`;
  const late = durationText(Number(lastError?.trigger?.late_ms));
  return `${what} fired${late ? ` ${late} late` : ' late'}.`;
}

/**
 * A summary's last record as a reader should see it: a failure in the engine's own words, a late or
 * missed trigger in the console's. The class comes from the engine, so no sentence is recognised by
 * its wording. The automation rows and the scene cards read this one rule, so the two never word the
 * same record differently.
 *
 * @param {{last_error?: {kind?: string, message?: string}}|undefined} summary one summary, as the extension publishes it
 * @param {{devices?: Array<unknown>}} [context] the device list, so a `#entity#` reads as its friendly name
 * @returns {string} the sentence the row shows
 */
export function lastErrorSentence(summary, { devices = [] } = {}) {
  if (errorKind(summary?.last_error) === 'error') return failureText(summary?.last_error?.message, { devices });
  return settleText(summary?.last_error);
}

/**
 * A failure as the reader should see it, from any surface that prints one.
 *
 * The engine's message can quote a webhook URL — the capability the console promises to keep off
 * the screen — so every failure goes through the same two steps: a webhook failure becomes the
 * console's own sentence, and any URL left in the text is cut to its host and a short path. The
 * event feed already did this; the rows, the scene cards and the detail page read it here, so no
 * surface can print a capability the others redact.
 *
 * @param {unknown} message the engine's message, or the rejection's own
 * @param {{devices?: Array<unknown>}} [context] the device list, so a `#entity#` reads as its name
 * @returns {string} the sentence to print
 */
export function failureText(message, { devices = [] } = {}) {
  return redactWebhookUrls(engineDetailText(webhookFailureText(message) ?? message, { devices }));
}

/**
 * The clause a last-known next fire owes the reader about why the console stopped refreshing it.
 *
 * A console that never established a connection did not lose one: claiming its connection dropped
 * describes an event that never happened. Every renderer of this sentence reads the one fact, so
 * the wording is decided here.
 *
 * @param {boolean|undefined} hasConnected whether a connection frame ever reported a connection
 * @returns {string} the clause, without a separator
 */
export function staleConnectionClause(hasConnected) {
  return hasConnected === false
    ? 'the console has not heard from the extension yet'
    : 'the console has not heard from the extension since the connection dropped';
}

/**
 * The note a card shows when its copy of a definition is not the extension's version.
 *
 * The published hash covers the whole definition, `active` included, so an inequality says only that
 * the two copies differ: not which part moved, and not which side is newer. The note therefore names
 * the disagreement and stops, and the card withholds the copy rather than pairing it with a live next
 * fire the copy cannot explain.
 *
 * It is withheld while the page's own change is in flight. The extension publishes the new hash
 * before the page's re-read returns, so the page's own mutation would otherwise read as a
 * disagreement made out of band, and the card would accuse the extension of a change the person just
 * made here.
 *
 * @param {{stale?: boolean, pending?: boolean}} state whether the copies differ, and whether this page is mid-change
 * @returns {string|undefined} the note, or undefined when there is nothing to say
 */
export function definitionStaleNote({ stale, pending } = {}) {
  if (pending || !stale) return undefined;
  return (
    'The trigger, conditions and actions this page read are not shown: this page and the extension hold ' +
    'different versions of this automation, and the extension’s copy may differ in any part. ' +
    'Reload from disk, or open Edit, to read the extension’s copy.'
  );
}

/**
 * Whether a card withholds its copy of a definition, and what it says when it does.
 *
 * `pending` is a change this page itself is making: a toggle or an edit, or a save whose re-read is
 * still in flight. Those are not disagreements, so the note waits for the re-read to land. Test and
 * Run are not changes: they must not suppress the note on a card that has already said the copies
 * differ.
 *
 * `withheld` is derived from the note rather than compared again, so a card that hides its rows
 * always says why. Comparing the versions here, once, also keeps the page from pairing a withheld
 * copy with a fresh next fire by accident.
 *
 * @param {{published?: string, loadedHash?: string, operation?: string, saving?: boolean}} [state]
 *   the hash the summary publishes, the version of the copy on screen, the operation in flight, and
 *   whether a save is in flight
 * @returns {{stale: boolean, withheld: boolean, note: string|undefined}} the comparison and what the card owes the reader
 */
export function definitionStaleness({ published, loadedHash, operation, saving } = {}) {
  const pending = operation === 'toggle' || operation === 'edit' || saving === true;
  const stale = typeof published === 'string' && typeof loadedHash === 'string' && published !== loadedHash;
  const note = definitionStaleNote({ stale, pending });
  return { stale, withheld: note !== undefined, note };
}

/**
 * The sentence for an automation the extension refused to register at load, from the record the
 * summary publishes. The path names the part of the definition that is wrong, in the same words the
 * console uses for every other engine path, so the reason reads as `Trigger 1` rather than
 * `trigger[0]`.
 *
 * @param {{path?: string, message?: string}|undefined} loadError the published rejection, if any
 * @returns {string|undefined} the sentence, or undefined when the extension published no rejection
 */
export function loadErrorSentence(loadError) {
  if (!loadError || typeof loadError !== 'object') return undefined;
  const message = humanise(loadError.message);
  if (message === '') return undefined;
  const where = typeof loadError.path === 'string' && loadError.path !== '' ? ` (${humanise(loadError.path)})` : '';
  const sentence = message.replace(/[.!?]$/, '');
  return `Not armed: the extension rejected it when it loaded it${where}: ${sentence}.`;
}

/**
 * What a summary says about its next fire, and why it says nothing when it says nothing.
 *
 * The console used to compute this instant itself, in the viewer's browser calendar, while the
 * extension schedules in the host's. A viewer in New York therefore read "in 6 h" for a fire 24 h
 * away, and on the two days a year the clock moves it read a time the engine would not honour. The
 * engine publishes the instant it will fire, so the console renders that and never derives one.
 *
 * An inactive automation publishes none — the engine arms only active ones. `inactive` covers two
 * different facts, and the summary alone cannot tell them apart. A caller that holds a definition
 * whose `active` is off names that copy through `context.definitionActive`, so the sentence reads as
 * that copy's word; a copy that reads on cannot tell a definition disabled since it was read from one
 * the engine rejected at load, so the sentence names both. Where the reader is already on the
 * automation's page (`context.inPlace`) it sends them to Edit; the list sends them to the automation.
 * A summary that carries `load_error` settles it: the extension refused it and said why, so the
 * sentence says why instead of offering both causes.
 *
 * A stamp is shown as current only when it is ahead of `now` and the state it came with is live. A
 * stamp that has passed reads as what it was, and a stamp from a state the console has stopped
 * hearing is marked last known. Neither invents a time: `at` is always the published instant.
 *
 * @param {Record<string, any>|undefined} summary one automation summary as the extension publishes it
 * @param {number} [now] the instant "in the past" is judged against, in epoch milliseconds
 * @param {{definitionActive?: boolean, executeOnce?: boolean, stale?: boolean, hasConnected?: boolean, inPlace?: boolean}} [context] what the
 *   caller knows beyond the summary: the definition's `active`, its `execute_once`, whether the
 *   state the summary came with has stopped being republished, whether a connection was ever
 *   established, and whether the reader is already on the automation's own page
 * @returns {{at?: string, past?: boolean, stale?: boolean, reason?: string, short?: string, unexplained?: boolean}} the published
 *   instant, or why there is none; `unexplained` marks a missing next fire the summary gives no reason for
 */
export function nextFireView(summary, now = Date.now(), context = {}) {
  if (!summary || typeof summary !== 'object') {
    return { reason: 'The console has no summary for this automation.', short: 'unknown' };
  }
  // The published `active` decides whether the automation is armed. The definition is a copy the
  // page loaded once, so it can only say why the extension is not arming it, and only as it was
  // when it was loaded: it never overrides a summary that says the extension armed it.
  if (summary.active === false) {
    if (context.definitionActive === false) {
      return {
        reason: 'Disabled: active is false in the definition this page loaded, and the extension publishes no next fire.',
        short: 'disabled',
      };
    }
    // The extension says why it refused this automation, so the page can say it too: an owner who
    // mistyped a trigger otherwise reads the bare word "inactive" and thinks it was switched off.
    const rejected = loadErrorSentence(summary.load_error);
    if (rejected !== undefined) return { reason: rejected, short: 'rejected' };
    // A definition that reads active while the extension publishes inactive is two facts the page
    // cannot tell apart: disabled since this copy was read, or rejected when the extension loaded
    // it. The copy is the one the extension holds in the second case, so the sentence names both
    // causes. On the automation's own page the reader opens Edit to see which; in the list they
    // open the automation first.
    return {
      reason: context.inPlace === true
        ? 'Not armed: it is disabled in its definition, or the extension rejected it when it loaded it. Open Edit to see which.'
        : 'Not armed: it is disabled in its definition or the extension rejected it when it loaded it. Open it to see which.',
      short: 'inactive',
    };
  }
  const stamp = summary.next_fire;
  if (typeof stamp === 'string') {
    const time = new Date(stamp).getTime();
    if (!Number.isNaN(time)) {
      const shown = formatTime(stamp, now);
      if (time <= now) {
        // A stamp that passed while the console was listening means the extension published no
        // newer one. A stamp that passed while the console was not listening says nothing about the
        // extension: the console is the one that stopped hearing.
        if (context.stale === true) {
          return {
            at: stamp,
            past: true,
            stale: true,
            short: `last known: was ${shown}`,
            reason: `Last known next fire was ${shown}; that time has passed and ${staleConnectionClause(context.hasConnected)}.`,
          };
        }
        return {
          at: stamp,
          past: true,
          short: `was ${shown}`,
          reason: passedNextFireSentence(shown),
        };
      }
      if (context.stale === true) return { at: stamp, past: false, stale: true };
      return { at: stamp, past: false };
    }
  }
  if (typeof summary.spent_at === 'string' && !Number.isNaN(Date.parse(summary.spent_at))) {
    // The engine says so itself: an execute_once automation that ran every trigger it has, remembered
    // in the data directory, so a restart or a reload does not run it again.
    return {
      reason: `Already ran at ${formatTime(summary.spent_at, now)} and will not run again: it is set to run once, then stop until re-armed, and the extension remembers that across a restart and a Reload. Saving it, or changing its definition, arms it again.`,
      short: 'ran once, spent',
    };
  }
  if (context.executeOnce === true && summary.last_run?.at) {
    // The engine publishes `active: true` for a spent one-shot and nothing about which trigger
    // instances are still registered, so the console knows only its page's copy of the definition
    // and the last run. A restart, a reload, disabling and enabling, and a save each register the
    // trigger again; a second entity in the trigger may still be armed. It claims neither.
    return {
      reason: `Last ran at ${formatTime(summary.last_run.at, now)}. The definition this page loaded is set to run once, then stop until re-armed. If the extension still has it on, it dropped the trigger that ran and remembers that across a restart and a Reload, and it does not publish whether another trigger of this automation is still armed. Saving it, or changing its definition, arms it again.`,
      short: 'may be spent',
    };
  }
  if (summary.kind === 'event') {
    // One phrase for both states. The cell says what kind of trigger this is, not whether it has
    // fired: "on event" is true of an automation that has never run and of one that has, so a row
    // does not change its word after its first run. The long sentence still carries the difference,
    // in the tooltip.
    if (summary.last_run?.at) {
      // A spent execute_once publishes exactly what an ordinary event automation that has run
      // publishes. Without the definition the console cannot tell them apart, so it says so.
      return {
        reason:
          'It has no scheduled time. It runs when its event happens, unless it is set to run once, then stop until re-armed, and already ran; the extension does not publish whether it is spent.',
        short: 'on event',
      };
    }
    return { reason: 'It fires when its event happens, so it has no scheduled time.', short: 'on event' };
  }
  // The engine explains a missing next fire with a sentence that names the absent event and asserts
  // no physical cause. Show its own sentence rather than the unexplained blank.
  if (typeof summary.no_next_fire_reason === 'string' && summary.no_next_fire_reason.trim() !== '') {
    return { reason: summary.no_next_fire_reason, short: 'not armed today' };
  }
  return { reason: 'The extension has not published a next fire for it.', short: 'not published', unexplained: true };
}

/**
 * What the extension says about a clock time its host zone skips that day. A trigger written
 * `02:30:00` does not exist on the day the clock jumps from 02:00 to 03:00; the engine fires it once,
 * when the skipped hour ends, and publishes both times. The console states the time it fires, not
 * the one that was written, and says why. The times are on the engine's clock, which is not
 * necessarily the one the console renders in.
 *
 * @param {Record<string, any>|undefined} summary one automation summary as the extension publishes it
 * @param {string} [zone] the IANA zone the engine's clock times are in, used when the summary names none
 * @returns {{short: string, sentence: string}|undefined} the cell's text and the full sentence, or undefined when nothing was shifted
 */
export function shiftNote(summary, zone = '') {
  const shift = summary?.next_fire_shift;
  if (!shift || typeof shift.written !== 'string' || typeof shift.resolved !== 'string') return undefined;
  const named = typeof shift.zone === 'string' && shift.zone ? shift.zone : zone;
  const where = named ? ` in ${named}` : '';
  return {
    short: `${shift.resolved}, not ${shift.written}`,
    sentence: `The clock${where} skips ${shift.written} that day. The trigger fires once, at ${shift.resolved}, when the skipped hour ends, and not at the time it was written with.`,
  };
}

/**
 * The name of the zone times are rendered in, so a screen can say which clock it is reading. The
 * console renders in the browser's zone; the instant is the extension's, the words are the
 * viewer's.
 *
 * @returns {string} an IANA zone name such as `Europe/Berlin`, or an empty string when unknown
 */
export function zoneLabel() {
  if (cachedZone === undefined) {
    try {
      cachedZone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
    } catch {
      cachedZone = '';
    }
  }
  return cachedZone;
}

/**
 * The IANA zone the engine's schedule is written in, as the extension publishes it in its retained
 * state. A time trigger such as `08:00:00` is a clock time in this zone, which is not necessarily
 * the zone the console renders times in.
 *
 * @param {Record<string, any>|undefined} state the retained state the extension published
 * @returns {string} the zone name, or an empty string when the extension did not publish one
 */
export function engineZone(state) {
  const zone = state?.timezone;
  return typeof zone === 'string' ? zone.trim() : '';
}

/**
 * Resolve the ids a device list knows to friendly names.
 *
 * @param {Array<{friendly_name?: string, ieee_address?: string}>} devices discovery devices
 * @returns {Map<string, string>} lower-cased id to friendly name
 */
function deviceNames(devices) {
  const names = new Map();
  for (const device of devices ?? []) {
    if (!device || typeof device.friendly_name !== 'string') continue;
    names.set(device.friendly_name.toLowerCase(), device.friendly_name);
    if (typeof device.ieee_address === 'string') names.set(device.ieee_address.toLowerCase(), device.friendly_name);
  }
  return names;
}

/**
 * Rewrite extension text for a person: `#entity#` becomes a quoted name, `action[0]` becomes
 * "Action 1", and the engine's snake-case keys become words.
 *
 * @param {string|undefined} text text as the extension wrote it
 * @param {{devices?: Array<{friendly_name?: string, ieee_address?: string}>}} [options] known devices
 * @returns {string} the same text, readable
 */
export function humanise(text, { devices = [] } = {}) {
  if (typeof text !== 'string' || text.length === 0) return '';
  const names = deviceNames(devices);
  const quoted = text.replace(/#([^#]+)#/g, (_, inner) => {
    const name = names.get(inner.trim().toLowerCase());
    if (name !== undefined) return `“${name}”`;
    // A marker can wrap something that is not a name at all — a duration, a time, a scene — and a
    // blank YAML value reaches here as `#null#`. Neither `undefined` nor `null` belongs in a
    // sentence a person reads, and neither is a name, so describe it as the empty value it is.
    const raw = inner.trim();
    if (raw === 'undefined' || raw === 'null') return 'an empty value';
    return `“${raw}”`;
  });
  const numbered = quoted.replace(/\b(trigger|condition|action)\[(\d+)\]/g, (_, word, index) => {
    return `${word[0].toUpperCase()}${word.slice(1)} ${Number(index) + 1}`;
  });
  const unSnaked = numbered.replace(/\b([a-z][a-z0-9]*)_([a-z0-9_]+)\b/g, (_, head, tail) => `${head} ${tail.replace(/_/g, ' ')}`);
  return displayText(unSnaked.replace(/^config validation error:\s*/, ''));
}

/**
 * The engine's evaluation text as a person reads it, including what a state the device cannot report
 * means.
 *
 * The engine prints a condition as `entity #lamp_hall# attribute 'state' is 'unavailable'` and a
 * trigger as `lamp_hall.state = "unavailable" <comparator>`. Read plainly, both say the same thing a
 * wrong value says: `not met`. But `unavailable` and `unknown` are not values from the room, they are
 * Zigbee2MQTT saying it cannot reach the device, and an attribute missing from the state (`''` or
 * `undefined`) is not the same as an entity the extension cannot find. This rewrites exactly those
 * two shapes into the householder's words and leaves every other engine message to `humanise`.
 *
 * @param {string|undefined} text engine text, as a Test answer or a run record carries it
 * @param {{devices?: Array<{friendly_name?: string, ieee_address?: string}>}} [options] known devices
 * @returns {string} the same text, readable
 */
export function engineDetailText(text, { devices = [] } = {}) {
  if (typeof text !== 'string' || text.length === 0) return '';
  const names = deviceNames(devices);
  const nameOf = (inner) => names.get(String(inner).trim().toLowerCase()) ?? String(inner).trim();
  const segments = text.split('; ').map((segment) => {
    // Fold the engine's "could not be read" sentences into the quoted shape the rewrites below
    // already handle, so both engine generations read as one householder sentence.
    const unreadable = UNREADABLE_CONDITION_SENTENCE.exec(segment);
    const absent = ABSENT_ATTRIBUTE_SENTENCE.exec(segment);
    const normalised = unreadable
      ? `entity #${unreadable[1]}# attribute 'state' is '${unreadable[2]}'`
      : absent
        ? `entity #${absent[1]}# attribute '${absent[2]}' is 'undefined'`
        : segment;
    const condition = CONDITION_SENTENCE.exec(normalised);
    if (condition) {
      const [, entity, attribute, value] = condition;
      const name = `“${nameOf(entity)}”`;
      if (value === 'unavailable') {
        return `${name} is offline (Zigbee2MQTT reports it as unavailable), so this condition cannot hold while it stays offline`;
      }
      if (value === 'unknown') {
        return `${name} is not reporting a value (Zigbee2MQTT reports unknown), so this condition cannot hold right now`;
      }
      if (value === '' || value === 'undefined' || value === 'null') {
        return `${name} has no ${attribute} right now: the device is not reporting that attribute, which is not the same as the device being missing`;
      }
      return humanise(segment, { devices });
    }
    const trigger = TRIGGER_SENTENCE.exec(segment);
    if (trigger) {
      const [, entity, , rest] = trigger;
      const quoted = /^"(unavailable|unknown)"/.exec(rest);
      if (quoted) {
        const name = `“${nameOf(entity)}”`;
        return quoted[1] === 'unavailable'
          ? `${name} is offline (Zigbee2MQTT reports it as unavailable), so its state cannot be compared`
          : `${name} is not reporting a value (Zigbee2MQTT reports unknown), so its state cannot be compared`;
      }
    }
    return humanise(segment, { devices });
  });
  // Each rewritten sentence already names the device, so it skips the un-snaking `humanise` applies:
  // a friendly name may carry an underscore, and rewriting it into two words would invent a name.
  return displayText(segments.join('; '));
}

/**
 * The name a device list knows an entity by, or the id it was given.
 *
 * The definition rows print a known device by its friendly name; the Test panel names the same
 * entity, so it must read the same way rather than putting an IEEE address in front of someone who
 * knows the light as "Hall motion". An id no device claims stays raw, as it does above.
 *
 * @param {unknown} entity an id or name as the definition writes it
 * @param {Array<{friendly_name?: string, ieee_address?: string}>} devices discovery devices
 * @returns {string} the friendly name when one is known, the id otherwise
 */
export function entityLabel(entity, devices = []) {
  const raw = String(entity ?? '');
  return deviceNames(devices).get(raw.trim().toLowerCase()) ?? raw;
}

/**
 * @param {string} kind trigger kind as the extension reports it
 * @returns {string} human label
 */
export function kindLabel(kind) {
  if (kind === 'suncalc') return 'sun';
  if (kind === 'time') return 'time';
  return 'event';
}
