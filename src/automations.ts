/**
 * @description This file contains the class AutomationsExtension and its definitions.
 * @file automations.ts
 * @author Luca Liguori
 * @created 2023-10-15
 * @version 3.0.0
 * @license Apache-2.0
 *
 * Copyright 2023, 2024, 2025, 2026, 2027 Luca Liguori.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/* eslint-disable @typescript-eslint/no-non-null-assertion */
/* eslint-disable @typescript-eslint/no-dynamic-delete */
/* eslint-disable @typescript-eslint/no-empty-object-type */
/* eslint-disable @typescript-eslint/no-require-imports */
/* eslint-disable @typescript-eslint/ban-ts-comment */
/* eslint-disable no-console */
/* eslint-disable jsdoc/require-jsdoc */
/* eslint-disable jsdoc/require-param-type */
/* eslint-disable jsdoc/require-param-description */
/* eslint-disable jsdoc/require-returns */

import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { readFileSync, readlinkSync } from 'node:fs';

import type Zigbee from 'zigbee2mqtt/dist/zigbee.d.ts';
import type MQTT from 'zigbee2mqtt/dist/mqtt.d.ts';
import type State from 'zigbee2mqtt/dist/state.d.ts';
import type Device from 'zigbee2mqtt/dist/model/device.d.ts';
import type Group from 'zigbee2mqtt/dist/model/group.d.ts';
import type EventBus from 'zigbee2mqtt/dist/eventBus.d.ts';
import type Extension from 'zigbee2mqtt/dist/extension/extension.d.ts';
import type Settings from 'zigbee2mqtt/dist/util/settings.d.ts';
import type Logger from 'zigbee2mqtt/dist/util/logger.d.ts';

import { writePreservingYaml } from './yaml-writer.js';

// These packages are defined inside zigbee2mqtt and so they are not available here to import!
// The external extensions are now loaded from a temp directory, we use require to load them from where we know they are
const path = require('node:path');

const utilPath = path.join(require.main?.path, 'dist', 'util');
const joinPath = require(path.join(utilPath, 'data')).default.joinPath;
const readIfExists = require(path.join(utilPath, 'yaml')).default.readIfExists;
// Writing through z2m's own helper keeps the file format and the "only write when changed" rule
// the rest of z2m uses (util/yaml.js: writeIfChanged).
const writeIfChanged = require(path.join(utilPath, 'yaml')).default.writeIfChanged;

type StateChangeReason = 'publishDebounce' | 'groupOptimistic' | 'lastSeenChanged' | 'publishCached' | 'publishThrottle';

function toArray<T>(item: T | T[]): T[] {
  return Array.isArray(item) ? item : [item];
}

// Durations are seconds as a number. A string like "00:00:05" becomes NaN and Node runs the timer
// after 1 ms, so it has to be rejected at load time (T-42).
function isDurationInSeconds(value: unknown): boolean {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

// z2m answers for an entity that is not reporting with one of these words in place of a reading.
// Such a value is not a state a rule can compare against: a `not_equal` on it used to read as met
// and run a rule the person did not mean, and an absent attribute read the same way.
const UNAVAILABLE_VALUES = new Set(['unavailable', 'unknown']);

/**
 * Whether a value is z2m's word for "this entity is not reporting", rather than a reading.
 *
 * @param value the value read from an entity's state
 * @returns {boolean} true for `unavailable` or `unknown`
 */
function isUnavailableValue(value: unknown): boolean {
  return typeof value === 'string' && UNAVAILABLE_VALUES.has(value);
}

/**
 * Whether a trigger's inclusion comparator names this exact value. This is the one case where an
 * unavailable value may still fire a trigger: the owner asked for it by name.
 *
 * @param trigger the event trigger
 * @param value the value that arrived
 * @returns {boolean} true when `state`/`equal` lists the value
 */
function comparatorNamesValue(trigger: ConfigEventTrigger, value: unknown): boolean {
  const equalValue = trigger.state !== undefined ? trigger.state : trigger.equal;
  return equalValue !== undefined && toArray(equalValue).some((item) => item === value);
}

// How late the nightly reload may find a time trigger and still run it, in milliseconds. The reload
// is scheduled at 23:59:59 of the local day plus this window, so 00:00:00 and 00:00:01 are already
// past (FIX-16).
const MIDNIGHT_GRACE_MS = 2000;

// How often the engine checks whether the host's timezone or wall clock moved under the armed
// timers, in milliseconds, and how far the wall clock may stray from that cadence before it counts
// as a jump. A timer is a delay: nothing re-derives it when the zone changes.
const CLOCK_WATCH_MS = 30 * 1000;
const CLOCK_JUMP_MS = 60 * 1000;

// A webhook action is sent without waiting, so a host that accepts the connection and never answers
// must not leave the request pending forever. The value in the definition is in seconds.
const WEBHOOK_DEFAULT_TIMEOUT_S = 10;

// Why an in-flight webhook request was aborted: a timeout is a failure, unloading the extension is not.
const WEBHOOK_TIMEOUT_REASON = 'timeout';
const WEBHOOK_STOP_REASON = 'extension stopped';

// How much of a failed response body may reach a log line. The body is the remote's text, so it is
// bounded, collapsed to one line, and never written into last_error.
const WEBHOOK_BODY_PREFIX = 120;

// A time trigger the watch finds already past, because a suspend or a frozen process carried the
// clock beyond it, runs late when it is less than this overdue and is recorded as missed when it
// is more. A light switched on at 07:00 is still welcome at 07:09 and is not at 11:00.
const LATE_FIRE_MS = 10 * 60 * 1000;

// Where the host keeps its zone. A running Node process never notices this file change by itself:
// the zone is read once, and V8 caches the offset. The watch reads the link on every tick.
const LOCALTIME_PATH = '/etc/localtime';

// The key a sun automation sits under on a day its sun event does not happen: the sun never sets in
// midsummer north of the polar circle and never rises in midwinter. Not a clock time, so nothing is
// armed and no next fire is published, but the automation stays registered and the nightly reload
// looks the sun up again.
const NO_SUN_TODAY = 'no-sun-today';

// The plain name of each sun event, for the sentence that says the event does not happen on a date.
const SUN_EVENT_NAMES: Record<string, string> = {
  solarNoon: 'solar noon',
  nadir: 'nadir',
  sunrise: 'sunrise',
  sunset: 'sunset',
  sunriseEnd: 'end of sunrise',
  sunsetStart: 'start of sunset',
  dawn: 'dawn',
  dusk: 'dusk',
  nauticalDawn: 'nautical dawn',
  nauticalDusk: 'nautical dusk',
  nightEnd: 'end of astronomical night',
  night: 'astronomical night',
  goldenHourEnd: 'end of the golden hour',
  goldenHour: 'golden hour',
};

// Where an execute_once automation remembers that it ran: beside automations.yaml in the zigbee2mqtt
// data directory (`/data` in the add-on image), so the memory lives with the definitions and a
// restart, a reload or a new container with the same data directory keeps it.
const ONCE_FILE = 'automations-once.yaml';

// What the file holds for one automation: the hash of the definition the run belongs to, which of
// its triggers have run, and when. A definition that changed has another hash and starts fresh.
type SpentOnce = { hash: string; triggers: number[]; ran_at: string };

type TimeSpan = { start: number; end: number; legacy?: string };

/**
 * Parse HH:MM:SS into seconds after midnight. A clock time is a position on the wall clock, not an
 * instant: a Date built on a day that skips or repeats the hour moves it, this does not.
 *
 * @param timeString the text to parse
 * @returns {number | undefined} seconds of the day, or undefined when it is not a clock time
 */
function parseClockSeconds(timeString: unknown): number | undefined {
  if (typeof timeString !== 'string' || timeString.length !== 8) return undefined;
  const match = /^(\d{2}):(\d{2}):(\d{2})$/.exec(timeString);
  if (!match) return undefined;
  const [hours, minutes, seconds] = [parseInt(match[1], 10), parseInt(match[2], 10), parseInt(match[3], 10)];
  if (hours > 23 || minutes > 59 || seconds > 59) return undefined;
  return hours * 3600 + minutes * 60 + seconds;
}

/**
 * Parse a `between` value. One parser serves validation and run time, so a definition that
 * validates means the same thing on every day it runs.
 *
 * Two forms are refused when a definition is written but were accepted before the span rule was
 * tightened, so a file already on disk may hold them: equal ends (`00:00:00-00:00:00`, which meant
 * all day) and a third part (`08:00:00-20:00:00-23:00:00`, whose third part was ignored). `lenient`
 * reads them the way the old engine did and names what it found in `legacy`; without it they are
 * not a span. Saving stays strict, loading is lenient: a definition that loaded before must still
 * load.
 *
 * @param span text like 08:00:00-20:00:00
 * @param lenient accept the two legacy forms
 * @returns {TimeSpan | undefined} the two ends in seconds of the day, or undefined when it is not a span
 */
function parseTimeSpan(span: unknown, lenient = false): TimeSpan | undefined {
  if (typeof span !== 'string') return undefined;
  const parts = span.split('-');
  if (parts.length < 2 || (parts.length > 2 && !lenient)) return undefined;
  const start = parseClockSeconds(parts[0]);
  const end = parseClockSeconds(parts[1]);
  if (start === undefined || end === undefined) return undefined;
  if (start === end) return lenient ? { start, end, legacy: 'equal ends mean all day' } : undefined;
  return parts.length > 2 ? { start, end, legacy: `the third part ${parts[2]} is ignored` } : { start, end };
}

/**
 * @param date an instant
 * @returns {number} its local wall-clock position in seconds after midnight
 */
function localClockSeconds(date: Date): number {
  return date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
}

/**
 * Whether a clock time lies inside a span. The start belongs to the span and the end does not, so
 * `08:00:00-20:00:00` and `20:00:00-08:00:00` split the day with no second in both and none in
 * neither. A span whose start is after its end runs through midnight: 20:00:00-06:00:00.
 *
 * @param {TimeSpan} span the span from parseTimeSpan
 * @param seconds a clock time in seconds of the day
 * @returns {boolean} true when inside
 */
function spanContains(span: TimeSpan, seconds: number): boolean {
  if (span.start === span.end) return true; // legacy all-day span, only produced by a lenient parse
  if (span.start < span.end) return seconds >= span.start && seconds < span.end;
  return seconds >= span.start || seconds < span.end;
}

/**
 * The instant a wall-clock time falls on one calendar day, and whether the day moved it.
 *
 * `new Date(y, m, d, 2, 30)` answers 03:30 on the day the clock skips 02:00-03:00. A time that does
 * not exist that day is taken at the moment the clock jumps over it, 03:00: it fires once, as soon
 * as the skipped hour is over, and not half an hour into the next. On the day an hour repeats the
 * time exists twice and `Date` answers the first, so a trigger at 02:30 fires on the first 02:30
 * only.
 *
 * @param year local calendar year
 * @param month local calendar month, 0-11
 * @param day local day of the month
 * @param seconds the wall-clock time in seconds after midnight
 * @returns {{ at: Date; skipped: boolean }} the instant, and true when the clock skipped that time that day
 */
function clockInstant(year: number, month: number, day: number, seconds: number): { at: Date; skipped: boolean } {
  const at = new Date(year, month, day, Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), seconds % 60);
  if (localClockSeconds(at) === seconds) return { at, skipped: false };
  // `at` is past the gap. The gap ends at the first instant whose offset from UTC is the one `at`
  // has; the offset changes once inside the window, so bisect to it.
  const offset = at.getTimezoneOffset();
  let before = at.getTime() - 36 * 60 * 60 * 1000;
  let after = at.getTime();
  if (new Date(before).getTimezoneOffset() === offset) return { at, skipped: false };
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (new Date(middle).getTimezoneOffset() === offset) after = middle;
    else before = middle;
  }
  return { at: new Date(after), skipped: true };
}

/**
 * @param seconds seconds after midnight
 * @returns {string} `hh:mm:ss`
 */
function formatClockSeconds(seconds: number): string {
  const two = (value: number): string => String(value).padStart(2, '0');
  return `${two(Math.floor(seconds / 3600))}:${two(Math.floor((seconds % 3600) / 60))}:${two(seconds % 60)}`;
}

/**
 * @param zoneOf an instant
 * @returns {string} a key that changes when the host's timezone or its offset from UTC changes
 */
function zoneKey(zoneOf: Date): string {
  return `${Intl.DateTimeFormat().resolvedOptions().timeZone}|${zoneOf.getTimezoneOffset()}`;
}

enum ConfigSunCalc {
  SOLAR_NOON = 'solarNoon',
  NADIR = 'nadir',
  SUNRISE = 'sunrise',
  SUNSET = 'sunset',
  SUNRISE_END = 'sunriseEnd',
  SUNSET_START = 'sunsetStart',
  DAWN = 'dawn',
  DUSK = 'dusk',
  NAUTICAL_DAWN = 'nauticalDawn',
  NAUTICAL_DUSK = 'nauticalDusk',
  NIGHT_END = 'nightEnd',
  NIGHT = 'night',
  GOLDEN_HOUR_END = 'goldenHourEnd',
  GOLDEN_HOUR = 'goldenHour',
}

enum ConfigState {
  ON = 'ON',
  OFF = 'OFF',
  TOGGLE = 'TOGGLE',
}

enum ConfigPayload {
  TOGGLE = 'toggle',
  TURN_ON = 'turn_on',
  TURN_OFF = 'turn_off',
}

enum MessagePayload {
  EXECUTE = 'execute',
}

type ConfigStateType = string;
type ConfigPayloadType = string | number | boolean;
type ConfigActionType = string;
type ConfigAttributeType = string;
type ConfigAttributeValueType = string | number | boolean;

type StateChangeType = string | number | boolean;
type StateChangeUpdate = Record<string, StateChangeType>;
type StateChangeFrom = Record<string, StateChangeType>;
type StateChangeTo = Record<string, StateChangeType>;

type TriggerForType = number;
type TurnOffAfterType = number;
type ExecuteOnceType = boolean;
type ActiveType = boolean;
type TimeStringType = string; // e.g. "15:05:00"
type LoggerType = string;

interface ConfigTrigger {
  entity: EntityId | EntityId[];
  time: TimeStringType;
}

interface ConfigTimeTrigger extends ConfigTrigger {
  time: TimeStringType;
  latitude?: number;
  longitude?: number;
  elevation?: number;
}

interface ConfigEventTrigger extends ConfigTrigger {
  entity: EntityId | EntityId[];
  for?: TriggerForType;
  action?: ConfigActionType | ConfigActionType[];
  state?: ConfigStateType | ConfigStateType[];
  attribute?: ConfigAttributeType;
  equal?: ConfigAttributeValueType;
  not_equal?: ConfigAttributeValueType;
  above?: number;
  below?: number;
}

interface ConfigActionTrigger extends ConfigEventTrigger {
  action: ConfigActionType | ConfigActionType[];
}

interface ConfigStateTrigger extends ConfigEventTrigger {
  state: ConfigStateType | ConfigStateType[];
}

interface ConfigAttributeTrigger extends ConfigEventTrigger {
  attribute: ConfigAttributeType;
  equal?: ConfigAttributeValueType;
  not_equal?: ConfigAttributeValueType;
  above?: number;
  below?: number;
}

type ConfigActionPayload = Record<ConfigAttributeType, ConfigPayloadType>;

interface ConfigAction {
  // entity type action
  entity?: EntityId;
  payload?: ConfigActionPayload;
  payload_off?: ConfigActionPayload;
  turn_off_after?: TurnOffAfterType;
  logger?: LoggerType;
  // scene type action
  scene?: SceneId; // scene name
  // webhook type action: POST a JSON body to a URL. The URL's path is the credential and is never logged.
  webhook?: string;
  method?: string;
  timeout?: number; // seconds
}

interface ConfigCondition {}

interface ConfigEntityCondition extends ConfigCondition {
  entity: EntityId;
  state?: ConfigStateType;
  attribute?: ConfigAttributeType;
  equal?: ConfigAttributeValueType;
  not_equal?: ConfigAttributeValueType;
  above?: number;
  below?: number;
}

interface ConfigTimeCondition extends ConfigCondition {
  after?: TimeStringType;
  before?: TimeStringType;
  between?: TimeStringType;
  weekday?: string[];
}

/**
 * A condition on the sun. `after: sunset` (the default) is the dark half of the day and
 * `after: sunrise` the light half; `after: false` takes the other half of the named event. The
 * place is the condition's own coordinates when it has them, and otherwise the coordinates of a
 * sun trigger in the same definition.
 */
interface ConfigSunCondition extends ConfigCondition {
  sun: ConfigSunCalc | string;
  offset?: number;
  after?: boolean;
  latitude?: number;
  longitude?: number;
  elevation?: number;
}

/** The coordinates a sun lookup needs. */
type SunPlace = { latitude?: number; longitude?: number; elevation?: number };

interface ConfigSceneAction {
  // A scene entry names exactly one of entity, scene and webhook, so all three are optional here.
  entity?: EntityId;
  payload?: ConfigActionPayload;
  logger?: LoggerType;
  scene?: SceneId; // scene name
  turn_off_after?: TurnOffAfterType;
  webhook?: string;
  method?: string;
  timeout?: number; // seconds
}

// Yaml defined scenes
type ConfigScenes = {
  [key: string]: ConfigSceneAction | ConfigSceneAction[];
};

// Yaml defined automations
type ConfigAutomations = {
  [key: string]: {
    execute_once?: ExecuteOnceType;
    active?: ActiveType;
    trigger: ConfigTrigger | ConfigTrigger[];
    action: ConfigAction | ConfigAction[];
    condition?: ConfigCondition | ConfigCondition[];
  };
};

// Internal event based automations
type EventAutomation = {
  name: string;
  triggerIndex?: number; // position in the definition's trigger list, so a run can be remembered
  execute_once?: ExecuteOnceType;
  trigger: ConfigEventTrigger;
  condition: ConfigCondition[];
  action: ConfigAction[];
};

type EntityId = string;
type SceneId = string;

type EventAutomations = {
  [key: EntityId]: EventAutomation[];
};

// Internal time based automations
type TimeAutomation = {
  name: string;
  triggerIndex?: number;
  execute_once?: ExecuteOnceType;
  trigger: ConfigTimeTrigger;
  // The sentence for an automation registered under NO_SUN_TODAY, worked out once when the day's
  // sun times are looked up rather than on every state publication.
  noSunReason?: string;
  condition: ConfigCondition[];
  action: ConfigAction[];
};

type TimeId = string;

type TimeAutomations = {
  [key: TimeId]: TimeAutomation[];
};

type MQTTMessage = {
  topic: string;
  message: string;
};

// ---------------------------------------------------------------------------------------------
// Topic contract (T-09 criterion 4). The extension exposes everything a GUI needs under
// `<base_topic>/automations/`: a retained `state`, an unretained `event` stream, and one
// request/response topic pair per op. Request and response topics are distinct because z2m
// drops inbound messages on any topic it has published itself (T-08 verdict e), and no path
// segment is named `get` or `set` (publish.ts:16).
// ---------------------------------------------------------------------------------------------

const AUTOMATION_OPS = [
  'list',
  'read',
  'validate',
  'save',
  'remove',
  'enable',
  'disable',
  'test',
  'run',
  'history',
  'scenes',
  'scene_save',
  'scene_remove',
  'scene_run',
  'reload',
] as const;

type AutomationKind = 'event' | 'time' | 'suncalc';

type ValidationIssue = { path: string; message: string };

// What a `last_error` record is about. A late or missed trigger is the engine following its rules,
// not a failure, but it must stay visible: a trigger that misses every night is a real fault. The
// class is what lets the console state each case in its own words instead of matching the message.
type AutomationErrorKind = 'error' | 'late' | 'missed';

type AutomationError = {
  at: string;
  message: string;
  kind: AutomationErrorKind;
  // Set for a late or missed trigger: its written time, the instant it was due, and — when it ran —
  // how late. The console writes its own sentence from these; the message above is the log line.
  trigger?: { time: string; due_at: string; late_ms?: number };
};

type AutomationRuntime = {
  last_run?: { at: string; outcome: string };
  last_error?: AutomationError;
  // A trigger fired but a condition did not hold, so nothing ran. The engine records no run for it,
  // so without this the summary of a rule whose conditions keep failing reads exactly like one that
  // has never fired. A later run or record clears it.
  last_blocked?: AutomationBlocked;
};

// A trigger that fired and was stopped by a condition. The condition's position and, when the
// condition failed because its entity had no reading, a plain sentence saying which case it was
// (the entity is unavailable, or it does not report the attribute). The event stream keeps the
// engine's own detail for the history panel.
type AutomationBlocked = { at: string; condition_index?: number; reason?: string };

// One action a run did not send, and why. A run carries every skip the way it carries every action
// that ran: the single `last_error` record holds only the latest one, so a run with two removed
// devices would otherwise report the second and say nothing about the first.
type SkippedAction = { index: number; message: string };

type AutomationEventType = 'triggered' | 'conditions_failed' | 'ran' | 'error' | 'missed' | 'not_armed';

type AutomationEventRecord = {
  at: string;
  name: string;
  type: AutomationEventType;
  trigger?: Record<string, unknown>;
  // `detail` is the definition the engine stopped at; `reason` is the plain sentence saying why a
  // condition with no reading failed, so the history panel can name an unavailable entity or an
  // attribute the entity does not report instead of showing the definition alone.
  conditions?: Array<{ index: number; result: boolean; detail?: string; reason?: string }>;
  actions?: Array<Record<string, unknown>>;
  // Every action the run skipped, in definition order. Absent when the run skipped none, so a run
  // that sent everything it had keeps the shape it always published.
  skipped?: SkippedAction[];
  error?: string;
  // Why an automation is not armed today, in plain words. Only a `not_armed` record carries it: a
  // sun event that does not happen on today's date leaves nothing to arm, and this is the sentence
  // the console shows instead of a silent gap.
  reason?: string;
};

type AutomationSummary = {
  name: string;
  active: boolean;
  kind: AutomationKind;
  entities: string[];
  next_fire?: string;
  // Set only on the day the clock skips the written time: the written time, the time it fires and the zone both are in.
  next_fire_shift?: { written: string; resolved: string; zone: string };
  // Set when there is no next fire because a sun event does not happen on today's date: the plain
  // sentence naming the event, the place and the date. The console shows it where the next fire would
  // be, so an absent sun is explained rather than left as a blank.
  no_next_fire_reason?: string;
  // Set when an execute_once automation has run every trigger it has and will not run again.
  spent_at?: string;
  pending_for?: { started: string; fires_at: string };
  last_run?: { at: string; outcome: string };
  last_error?: AutomationError;
  // Set when a trigger fired and a condition stopped it before any action ran. Without it a rule
  // whose conditions keep failing publishes exactly what one that never fired publishes.
  last_blocked?: AutomationBlocked;
  // Set when the extension refused to register this automation at load: the first problem, in the
  // same shape the reload answer reports. Without it the console can only say an automation is
  // "inactive", which is also what a deliberately disabled one says.
  load_error?: ValidationIssue;
  // The hash of the definition the extension holds, which is what `next_fire` was computed from.
  // A page that read the definition earlier compares it with its own copy, so it never pairs one
  // version's trigger line with another version's next fire.
  definition_hash?: string;
};

// A scene is not a registered automation, so it has no triggers or next fire. What it does have is
// the run the console can ask for, and the record that run made, which is what the scene page needs
// to say why a run sent nothing.
type SceneSummary = {
  name: string;
  last_run?: { at: string; outcome: string };
  last_error?: AutomationError;
  // Set when the extension refused to load this scene because an entry names an ambiguous name:
  // the entry path and the refusal, in the same shape an automation's `load_error` uses.
  load_error?: ValidationIssue;
};

type RequestResponse = {
  status: 'ok' | 'error';
  data?: unknown;
  error?: string;
  transaction?: string;
};

// A request the extension refuses. Anything else thrown by an op is an internal fault and is
// reported with the same response shape, so a client never sees a bare disconnect.
class RequestError extends Error {
  readonly code: string;
  readonly details?: unknown;

  constructor(message: string, code = 'invalid_request', details?: unknown) {
    super(message);
    this.name = 'RequestError';
    this.code = code;
    this.details = details;
  }
}

// Deterministic JSON, so a definition hash does not change when key order does.
function stableJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .filter((key) => record[key] !== undefined)
      .map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

class InternalLogger {
  debug(message: string, ...args: unknown[]): void {
    console.log(`\x1b[46m\x1b[97m[z2auto]\x1b[0m \x1b[38;5;247m${message}\x1b[0m`, ...args);
  }

  warning(message: string, ...args: unknown[]): void {
    console.log(`\x1b[46m\x1b[97m[z2auto]\x1b[0m \x1b[38;5;220m${message}\x1b[0m`, ...args);
  }

  info(message: string, ...args: unknown[]): void {
    console.log(`\x1b[46m\x1b[97m[z2auto]\x1b[0m \x1b[38;5;255m${message}\x1b[0m`, ...args);
  }

  error(message: string, ...args: unknown[]): void {
    console.log(`\x1b[46m\x1b[97m[z2auto]\x1b[0m \x1b[38;5;9m${message}\x1b[0m`, ...args);
  }
}

class AutomationsExtension {
  private readonly mqttBaseTopic: string;
  private readonly automationsTopic: string;
  private readonly scenesTopic: string;
  private readonly automationsTopicRegex: RegExp;
  private readonly scenesTopicRegex: RegExp;
  private scenes: ConfigScenes = {};
  // The digest of scenes.yaml as this extension last read or wrote it. A scene write compares the
  // file with this first: a hand edit made since the load would otherwise be replaced by the copy in
  // memory, refused scenes and all. `undefined` means the file was absent or unreadable at that
  // moment, and the guard stays off rather than refusing every write.
  private scenesFileHash: string | undefined;
  // Scenes refused at load: on an inclusion cycle, or naming a friendly name two devices share.
  // They are not runnable, but they are still in scenes.yaml and every scene write must keep them
  // there: a refusal at load must never become a deletion at the next save (F-A, wave-4 critic).
  private refusedScenes: ConfigScenes = {};
  // Why each scene was refused for an ambiguous name, so the published summary can carry the
  // reason the console shows, the same way `loadErrors` does for an automation.
  private sceneLoadErrors = new Map<string, ValidationIssue>();
  private readonly eventAutomations: EventAutomations = {};
  private timeAutomations: TimeAutomations = {};
  // One handle per trigger instance: two `for` triggers of the same automation must not share a
  // slot, and a time trigger must not share a slot with an event trigger (T-44, T-15). The key is
  // the instance, not the trigger object: per-entity instances of one trigger, and automations
  // joined by a YAML anchor, would otherwise share the same slot (FIX-03).
  private readonly triggerForTimeouts = new Map<EventAutomation, NodeJS.Timeout>();
  private readonly timeTriggerTimeouts = new Map<TimeAutomation, NodeJS.Timeout>();
  private readonly turnOffAfterTimeouts: Record<string, NodeJS.Timeout>;
  private midnightTimeout: NodeJS.Timeout | undefined;
  private clockWatchTimeout: NodeJS.Timeout | undefined;
  // One controller per webhook request in flight, so unloading the extension can abort them instead
  // of letting a continuation run against a torn-down instance.
  private readonly webhookControllers = new Set<AbortController>();
  private watchedZone = '';
  // The zone /etc/localtime named when the watch last looked; undefined when the host has no such link.
  private watchedLocaltime: string | undefined;
  // The absolute instant each armed time trigger is due, so the watch can tell one the clock
  // jumped past from one that is still ahead.
  private readonly armedFires = new Map<TimeAutomation, { key: TimeId; dueAt: number }>();
  // The occurrence (local date and time key) each time trigger last ran or was settled as missed.
  // One occurrence has one outcome: a clock stepped back across a fired time must not fire it again.
  private readonly settledOccurrences = new Map<TimeAutomation, string>();
  // The automation and absent event pairs already told to the event feed. A polar night lasts weeks,
  // so the sentence is published once when the absence starts and again only after the event has
  // come back and gone again or a different event of the automation is the one absent; the retained
  // summary carries the reason every day.
  private readonly noSunAnnounced = new Set<string>();
  private watchedAt = 0;
  private readonly log: InternalLogger;

  // The definitions exactly as they are stored in automations.yaml. Kept so `read` can return what
  // is on disk rather than a re-serialised internal object, and so `save` can rewrite the file
  // without losing the entries it does not touch.
  private definitions: ConfigAutomations = {};
  private readonly failedRegistrations = new Set<string>();
  // Why each of those was refused, so the published summary can carry the reason the owner needs
  // instead of the bare word "inactive". Kept in step with `failedRegistrations`.
  private readonly loadErrors = new Map<string, ValidationIssue>();
  // execute_once automations that already ran, as the file ONCE_FILE holds them.
  private spentOnce: Record<string, SpentOnce> = {};
  private readonly runtime = new Map<string, AutomationRuntime>();
  private readonly pendingFor = new Map<EventAutomation, { started: string; fires_at: string }>();
  private readonly history: AutomationEventRecord[] = [];
  private readonly historyLimit = 200;
  private readonly loadedAt = new Date().toISOString();
  // The bytes last published on the retained state topic. Every event used to republish the whole
  // snapshot even when nothing in it had changed; a 40-automation house writes 4.5 kB for one line
  // of news (F6). An unchanged snapshot is skipped, except on start, reload and reconnect, where
  // the retained message may have been lost and must be written again.
  private lastStatePayload: string | undefined;

  // Topic names. `mqtt.publish` takes a topic relative to base_topic and prepends it; `subscribe`
  // and inbound message matching take the full topic.
  private readonly topicPrefix = 'automations';
  private readonly stateTopic = 'automations/state';
  private readonly eventTopic = 'automations/event';
  private readonly requestTopicRegex: RegExp;

  constructor(
    protected zigbee: Zigbee,
    protected mqtt: MQTT,
    protected state: State,
    protected publishEntityState: (entity: Device | Group, payload: Record<string, unknown>, stateChangeReason?: StateChangeReason) => Promise<void>,
    protected eventBus: EventBus,
    protected enableDisableExtension: (enable: boolean, name: string) => Promise<void>,
    protected restartCallback: () => Promise<void>,
    protected addExtension: (extension: Extension) => Promise<void>,
    protected settings: typeof Settings,
    protected logger: typeof Logger,
  ) {
    this.log = new InternalLogger();
    this.mqttBaseTopic = settings.get().mqtt.base_topic;
    this.turnOffAfterTimeouts = {};
    this.automationsTopic = 'zigbee2mqtt-automations';
    this.scenesTopic = 'zigbee2mqtt-scenes';
    // eslint-disable-next-line no-useless-escape
    this.automationsTopicRegex = new RegExp(`^${this.automationsTopic}\/(.*)`);
    // eslint-disable-next-line no-useless-escape
    this.scenesTopicRegex = new RegExp(`^${this.scenesTopic}\/(.*)`);
    this.requestTopicRegex = new RegExp(`^${this.mqttBaseTopic}/${this.topicPrefix}/request/([a-z_]+)$`);

    this.logger.info(`[z2auto] Loading automations.js`);

    if (!this.parseConfig()) return;

    /*
    this.log.info(`Event automation:`);
    Object.keys(this.eventAutomations).forEach(key => {
      const eventAutomationArray = this.eventAutomations[key];
      eventAutomationArray.forEach(eventAutomation => {
        this.log.info(`- key: #${key}# automation: ${this.stringify(eventAutomation, true)}`);
      });
    });
    */
    // this.log.info(`Time automation:`);
    this.armTimeTriggers();

    this.startMidnightTimeout();
    this.startClockWatch();

    this.logger.info(`[z2auto] Automations.js loaded`);
  }

  /**
   * Read both YAML files and register what they contain.
   * Returns false only when automations.yaml itself cannot be read: that is the one case in which
   * the extension has nothing to run.
   *
   * @returns {boolean} true when automations.yaml was read
   */
  private parseConfig(): boolean {
    this.loadScenes();
    return this.loadAutomations();
  }

  /**
   * Read scenes.yaml into a local, without touching the registered scenes.
   * An unreadable file keeps the scenes already in memory: a bad scene must never stop the
   * extension from loading (T-41), and a reload must not lose what is still running (FIX-02).
   *
   * @returns {ConfigScenes} the scenes on disk, or the current ones when the file cannot be read
   */
  private readScenes(): ConfigScenes {
    try {
      return (readIfExists(joinPath('scenes.yaml')) || {}) as ConfigScenes;
    } catch (_error) {
      this.logger.info(`[z2auto] Error loading file scenes.yaml: see stderr for explanation`);
      // Keep everything last known, refused scenes included, so the next write cannot drop them.
      return { ...this.scenes, ...this.refusedScenes };
    }
  }

  /**
   * Log the validation verdict of every scene. Scenes are validated by logging, exactly as before,
   * because a bad scene must never stop the extension from loading (T-41).
   *
   * @param configScenes the scenes to check
   */
  private validateScenes(configScenes: ConfigScenes): void {
    Object.entries(configScenes).forEach(([key, configScene]) => {
      const actions = toArray(configScene);
      this.logger.info(`[Scenes] Registering scene [${key}]`);
      // The documented shape is a list of entries. A scene written as `{ "Name": { "entries": [...] } }`
      // is read as one entry that wraps the list, so it loaded without a word and then rendered and
      // ran as an entry that names nothing. Say what is wrong instead.
      if (configScene && typeof configScene === 'object' && !Array.isArray(configScene) && (configScene as { entries?: unknown }).entries !== undefined) {
        this.logger.error(
          `[Scenes] Config validation error for [${key}]: the scene is written as an object with an entries list, but a scene is a list of entries; write the entries directly under the scene name`,
        );
        return;
      }
      for (const [index, action] of actions.entries()) {
        if (!action || typeof action !== 'object') {
          this.logger.error(`[Scenes] Config validation error for [${key}]: entry ${index + 1} is not an object`);
          continue;
        }
        // A webhook entry names no device. Scenes run through the same action loop, so it is checked
        // here by the same rule rather than refused: a scene may send a webhook.
        if (action.webhook !== undefined && action.webhook !== null) {
          if (action.entity || (action.scene !== undefined && action.scene !== null)) {
            this.logger.error(`[Scenes] Config validation error for [${key}]: entry ${index + 1} names more than one of entity, scene and webhook`);
          } else {
            const issue = this.webhookIssue(action, `entry ${index + 1}`);
            if (issue !== undefined) this.logger.error(`[Scenes] Config validation error for [${key}]: ${issue}`);
          }
          continue;
        }
        if (action.entity) {
          // An ambiguous entry is refused in installScenes, so a scene reaching here is unambiguous.
          if (!this.zigbee.resolveEntity(action.entity)) {
            this.logger.error(`[Scenes] Config validation error for [${key}]: entity #${action.entity}# not found`);
          }
          if (!action.payload) {
            this.logger.error(`[Scenes] Config validation error for [${key}]: entity #${action.entity}# payload not found`);
          }
        } else if (action.scene) {
          this.logger.info(`[Scenes] - scene #${action.scene}#`);
        } else {
          // An entry that names neither is not runnable and must not pass silently: it renders as
          // `ENTRY 1 — no detail` and, before this, ran as `Action 1 "undefined" not found`.
          this.logger.error(`[Scenes] Config validation error for [${key}]: entry ${index + 1} has neither an entity nor a scene`);
        }
        // A string duration becomes NaN and Node runs the turn-off after 1 ms (FIX-17).
        if (action.turn_off_after !== undefined && !isDurationInSeconds(action.turn_off_after)) {
          this.logger.error(`[Scenes] Config validation error for [${key}]: turn_off_after #${action.turn_off_after}# is not a number of seconds`);
        }
      }
    });
  }

  /**
   * The inclusion cycles in a scenes file, each as the path that closes it (`a -> b -> a`).
   * A scene that includes another runs that scene's actions by recursion, so a cycle is not a
   * wrong answer but a run that never ends: the stack overflows and the run is lost.
   *
   * @param configScenes the scenes to check
   * @returns {string[][]} one path per cycle, with the starting scene repeated at the end
   */
  private findSceneCycles(configScenes: ConfigScenes): string[][] {
    const cycles: string[][] = [];
    const phase = new Map<string, 'visiting' | 'done'>();
    const stack: string[] = [];
    const visit = (name: string): void => {
      const current = phase.get(name);
      if (current === 'done') return;
      if (current === 'visiting') {
        cycles.push([...stack.slice(stack.indexOf(name)), name]);
        return;
      }
      phase.set(name, 'visiting');
      stack.push(name);
      for (const entry of toArray(configScenes[name])) {
        if (entry && typeof entry === 'object' && entry.scene !== undefined && entry.scene !== null) {
          const target = String(entry.scene);
          if (configScenes[target] !== undefined) visit(target);
        }
      }
      stack.pop();
      phase.set(name, 'done');
    };
    for (const name of Object.keys(configScenes)) visit(name);
    return cycles;
  }

  /**
   * Refuse every scene that lies on an inclusion cycle or names an ambiguous entity, and say which
   * scenes are refused and why. A bad scene must never stop the extension from loading (T-41), so
   * the rest are installed and the refusal is reported instead of thrown. A scene that includes a
   * refused one then skips that entry at run time, the same way it skips a scene that was deleted.
   *
   * The refused scenes are returned separately rather than dropped: they stay in the file and the
   * write path keeps them, so a load-time refusal does not erase them on the next unrelated save.
   *
   * @param configScenes the scenes to install
   * @returns {{ scenes: ConfigScenes, refused: ConfigScenes, errors: Map<string, ValidationIssue> }}
   *   the scenes without the refused ones, the refused ones, and the reason each ambiguous one was refused
   */
  private installScenes(configScenes: ConfigScenes): { scenes: ConfigScenes; refused: ConfigScenes; errors: Map<string, ValidationIssue> } {
    const errors = new Map<string, ValidationIssue>();
    const refused = new Set<string>();
    for (const cycle of this.findSceneCycles(configScenes)) {
      for (const name of cycle) refused.add(name);
      this.logger.error(`[Scenes] Config validation error: scene inclusion cycle ${cycle.map((name) => `#${name}#`).join(' -> ')}; the scenes on this cycle were not loaded`);
    }
    // A scene runs the same action loop as an automation, so an entry naming a friendly name two
    // devices share is refused by the same rule: taking whichever duplicate resolves first switches
    // a device the person did not name.
    for (const [name, entries] of Object.entries(configScenes)) {
      if (refused.has(name)) continue;
      const issue = this.sceneAmbiguityIssue(entries);
      if (issue === undefined) continue;
      refused.add(name);
      errors.set(name, issue);
      this.logger.error(`[Scenes] Config validation error for [${name}]: ${issue.message}`);
    }
    if (refused.size === 0) return { scenes: configScenes, refused: {}, errors };
    const kept: ConfigScenes = {};
    const refusedScenes: ConfigScenes = {};
    for (const [name, entries] of Object.entries(configScenes)) {
      if (refused.has(name)) refusedScenes[name] = entries;
      else kept[name] = entries;
    }
    return { scenes: kept, refused: refusedScenes, errors };
  }

  /**
   * Read and install scenes.yaml.
   */
  private loadScenes(): void {
    const installed = this.installScenes(this.readScenes());
    this.scenes = installed.scenes;
    this.refusedScenes = installed.refused;
    this.sceneLoadErrors = installed.errors;
    this.validateScenes(this.scenes);
    this.scenesFileHash = this.scenesFileDigest();
  }

  /**
   * Read automations.yaml into a local, without touching the registered automations.
   *
   * @returns {ConfigAutomations | undefined} the definitions on disk, or undefined when the file cannot be read
   */
  private readAutomations(): ConfigAutomations | undefined {
    try {
      return (readIfExists(joinPath('automations.yaml')) || {}) as ConfigAutomations;
    } catch (error) {
      this.logger.error(`[z2auto] Error loading file automations.yaml: see stderr for explanation`);
      console.log(error);
      return undefined;
    }
  }

  /**
   * Keep the definitions and register each entry. A single bad automation is logged and skipped
   * (T-41).
   *
   * @param configAutomations the definitions to install
   */
  private installAutomations(configAutomations: ConfigAutomations): void {
    this.definitions = configAutomations;
    this.loadSpentOnce();
    Object.entries(configAutomations).forEach(([key, configAutomation]) => {
      try {
        this.registerAutomation(key, configAutomation);
      } catch (error) {
        // One bad automation must never take the extension, and with it z2m, down (T-41).
        this.logger.error(`[z2auto] Config validation error for [${key}]: ${error instanceof Error ? error.message : String(error)}; automation skipped`);
      }
    });
  }

  /**
   * Read and install automations.yaml.
   *
   * @returns {boolean} true when automations.yaml was read
   */
  private loadAutomations(): boolean {
    const configAutomations = this.readAutomations();
    if (configAutomations === undefined) return false;
    this.installAutomations(configAutomations);
    return true;
  }

  /**
   * Register one time automation and arm it immediately.
   * Registering without arming is what made a console-saved automation look scheduled and never
   * fire (FIX-01): the summary reads the registration, so only the timer decides whether it runs.
   *
   * @param key the time of day the automation runs at, `hh:mm:ss`
   * @param automation the registered instance
   */
  private addTimeAutomation(key: TimeId, automation: TimeAutomation): void {
    if (!this.timeAutomations[key]) this.timeAutomations[key] = [];
    this.timeAutomations[key].push(automation);
    this.startTimeTriggers(key, automation);
  }

  /**
   * Arm a timer for every registered time trigger.
   */
  private armTimeTriggers(): void {
    Object.keys(this.timeAutomations).forEach((key) => {
      const timeAutomationArray = this.timeAutomations[key];
      timeAutomationArray.forEach((timeAutomation) => {
        this.startTimeTriggers(key, timeAutomation);
      });
    });
  }

  /**
   * Validate and register one automation from automations.yaml.
   * Every config defect is logged and the automation skipped, so a bad entry cannot abort the
   * constructor (T-41) and cannot register an automation that never fires (T-42).
   *
   * @param key automation name
   * @param configAutomation the automation as written in automations.yaml
   */
  private registerAutomation(key: string, configAutomation: ConfigAutomations[string]): void {
    if (!configAutomation || typeof configAutomation !== 'object') {
      this.failedRegistrations.add(key);
      this.loadErrors.set(key, { path: '', message: 'automation body is empty' });
      this.logger.error(`[z2auto] Config validation error for [${key}]: automation body is empty`);
      return;
    }
    // An inactive automation is a valid definition that is deliberately not registered.
    if (configAutomation.active === false) {
      this.failedRegistrations.delete(key);
      this.loadErrors.delete(key);
      this.logger.info(`[z2auto] Automation [${key}] not registered since active is false`);
      return;
    }
    const issues = this.validateAutomation(configAutomation, true);
    if (issues.length > 0) {
      this.failedRegistrations.add(key);
      this.loadErrors.set(key, issues[0]);
      // Log the first issue, as load always did: one error line per automation.
      this.logger.error(`[z2auto] Config validation error for [${key}]: ${issues[0].message}`);
      return;
    }
    this.failedRegistrations.delete(key);
    this.loadErrors.delete(key);
    this.warnAboutLegacySpans(key, configAutomation);

    const actions = toArray(configAutomation.action);
    const conditions = configAutomation.condition ? toArray(configAutomation.condition) : [];
    const triggers = toArray(configAutomation.trigger);

    const spentTriggers = configAutomation.execute_once === true ? this.spentTriggersOf(key, configAutomation) : [];
    for (const [triggerIndex, trigger] of triggers.entries()) {
      if (spentTriggers.includes(triggerIndex)) {
        this.logger.info(`[z2auto] [${key}] trigger ${triggerIndex + 1} already ran and the automation is execute_once, so it is not armed (see ${ONCE_FILE})`);
        continue;
      }
      if (trigger.time !== undefined) {
        const timeTrigger = trigger as ConfigTimeTrigger;
        this.logger.info(`[z2auto] Registering time automation [${key}] trigger: ${timeTrigger.time}`);
        const suncalcs = Object.values(ConfigSunCalc);
        if (suncalcs.includes(timeTrigger.time as ConfigSunCalc)) {
          const time = this.sunKeyFor(key, timeTrigger);
          this.log.debug(`[z2auto] Registering time automation [${key}] trigger: ${time}`);
          this.addTimeAutomation(time, {
            name: key,
            triggerIndex,
            execute_once: configAutomation.execute_once,
            trigger: timeTrigger,
            noSunReason: time === NO_SUN_TODAY ? this.sunUnavailableSentence(timeTrigger) : undefined,
            action: actions,
            condition: conditions,
          });
        } else if (this.matchTimeString(timeTrigger.time)) {
          this.addTimeAutomation(timeTrigger.time, {
            name: key,
            triggerIndex,
            execute_once: configAutomation.execute_once,
            trigger: timeTrigger,
            action: actions,
            condition: conditions,
          });
        } else {
          this.logger.error(`[z2auto] Config validation error for [${key}]: time syntax error for ${trigger.time}`);
          return;
        }
      }
      if (trigger.entity !== undefined) {
        const eventTrigger = trigger as ConfigEventTrigger;
        // Validation already resolved every id; the loop below is the one that reports a miss.
        this.logger.info(`[z2auto] Registering event automation [${key}] trigger: entity #${eventTrigger.entity}#`);
        const entities = toArray(eventTrigger.entity);
        for (const entity of entities) {
          const resolvedEntity = this.zigbee.resolveEntity(entity);
          if (!resolvedEntity) {
            this.logger.error(`[z2auto] Config validation error for [${key}]: trigger entity #${entity}# not found`);
            return;
          }
          // Key on the device identity, not the YAML spelling: an IEEE address or a later rename
          // then matches the state change z2m reports (T-13).
          const entityKey = String(resolvedEntity.ID);
          if (!this.eventAutomations[entityKey]) {
            this.eventAutomations[entityKey] = [];
          }
          this.eventAutomations[entityKey].push({
            name: key,
            triggerIndex,
            execute_once: configAutomation.execute_once,
            trigger: eventTrigger,
            action: actions,
            condition: conditions,
          });
        }
      }
    } // for (const trigger of triggers)
  }

  /**
   * The clock key a sun trigger takes today: the time of the event that lands on today's local
   * calendar date. SunCalc answers for the solar day nearest the instant it is given. Asked at
   * 00:00:01 it answers for yesterday wherever solar noon falls after 12:00 local, which is every
   * zone on summer time and the western part of every zone all year, so the question is asked at
   * local noon of today: noon is at most half a day from today's solar noon and further from any
   * other.
   *
   * A solar day's event can still land on the next calendar date, for example a sunset after local
   * midnight in a long summer day. Today's solar day then gives tomorrow's date and the event
   * that falls on today belongs to yesterday's solar day (or to tomorrow's, when the event runs
   * early). The three neighbouring solar days are therefore tried, today's first, and the one whose
   * event lands on today's date wins. None does when the event does not happen on today's date.
   *
   * @param name automation name, for the log
   * @param trigger the sun trigger
   * @returns {TimeId} `hh:mm:ss`, or NO_SUN_TODAY when the event does not happen today
   */
  private sunKeyFor(name: string, trigger: ConfigTimeTrigger): TimeId {
    const at = this.sunEventOnDate(trigger, String(trigger.time), new Date());
    if (at === undefined) {
      this.logger.warning(`[z2auto] [${name}] ${trigger.time} does not occur today at latitude:${trigger.latitude} longitude:${trigger.longitude}, so it is not armed today`);
      return NO_SUN_TODAY;
    }
    this.logger.debug(`[z2auto] Sun at latitude:${trigger.latitude} longitude:${trigger.longitude} elevation:${trigger.elevation ?? 0}: ${trigger.time} is ${at.toLocaleString()}`);
    return at.toLocaleTimeString('en-GB', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  /**
   * The instant of one sun event that falls on a given local calendar date at a place. SunCalc
   * answers for the solar day nearest the instant it is given, and that day's event can land on the
   * next calendar date (a sunset after local midnight in a long summer day), so the three
   * neighbouring solar days are tried and the one whose event lands on the wanted date wins.
   *
   * The trigger arms on this answer and the sun condition asks this same question, so the two
   * cannot disagree about when the sun sets.
   *
   * @param place the coordinates to look the sun up at
   * @param event a `ConfigSunCalc` value
   * @param date the local calendar date the event must land on
   * @returns {Date|undefined} the instant, or undefined when the event does not happen on that date
   */
  private sunEventOnDate(place: SunPlace, event: string, date: Date): Date | undefined {
    const sunCalc = new SunCalc();
    const localDate = (candidate: Date): string => `${candidate.getFullYear()}-${candidate.getMonth()}-${candidate.getDate()}`;
    const wanted = localDate(date);
    for (const dayOffset of [0, -1, 1]) {
      const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayOffset, 12);
      const times = sunCalc.getTimes(noon, place.latitude, place.longitude, place.elevation ?? 0) as object;
      const candidate = times[event] as Date;
      if (candidate instanceof Date && !Number.isNaN(candidate.getTime()) && localDate(candidate) === wanted) {
        return candidate;
      }
    }
    return undefined;
  }

  /**
   * Where a sun condition looks the sun up: its own coordinates when it has them, otherwise those
   * of the trigger it belongs to, which is a sun or clock trigger that carries them.
   *
   * @param condition the sun condition
   * @param trigger the automation's trigger, for its coordinates
   * @returns {{latitude: number, longitude: number, elevation: number}|undefined} the place, or undefined when there is none
   */
  private sunConditionPlace(condition: ConfigSunCondition, trigger?: ConfigTimeTrigger): Required<SunPlace> | undefined {
    // Latitude 0 is the equator and longitude 0 the prime meridian, so both are tested for a type,
    // never for truth (FIX-20).
    if (condition.latitude !== undefined || condition.longitude !== undefined) {
      if (typeof condition.latitude !== 'number' || typeof condition.longitude !== 'number') return undefined;
      return { latitude: condition.latitude, longitude: condition.longitude, elevation: typeof condition.elevation === 'number' ? condition.elevation : 0 };
    }
    if (trigger !== undefined && typeof trigger.latitude === 'number' && typeof trigger.longitude === 'number') {
      return { latitude: trigger.latitude, longitude: trigger.longitude, elevation: typeof condition.elevation === 'number' ? condition.elevation : (trigger.elevation ?? 0) };
    }
    return undefined;
  }

  /**
   * The trigger a sun condition takes its coordinates from: the first one that carries a latitude
   * and a longitude.
   *
   * @param triggers the definition's triggers
   * @returns {ConfigTimeTrigger|undefined} the trigger, or undefined when none has coordinates
   */
  private placeTriggerOf(triggers: Array<ConfigTrigger | ConfigTimeTrigger>): ConfigTimeTrigger | undefined {
    return triggers.find(
      (trigger): trigger is ConfigTimeTrigger => typeof (trigger as ConfigTimeTrigger).latitude === 'number' && typeof (trigger as ConfigTimeTrigger).longitude === 'number',
    );
  }

  /**
   * Evaluate a sun condition. `after: sunset` asks whether the day's dark half has begun: the most
   * recent sunset, shifted by the offset, is later than the most recent sunrise. `after: sunrise` is
   * the mirror, and `after: false` is the other half of the same day, so the two flags split the
   * clock with no gap and no overlap. Comparing the two events rather than one event against the
   * calendar date is what keeps an evening rule working at 02:00: the last sunset was yesterday
   * evening, the last sunrise yesterday morning, so "after sunset" is still true.
   *
   * A day whose event does not happen (polar day or night) leaves nothing to compare and the
   * condition is false, the way an unreadable time condition is.
   *
   * @param condition the sun condition
   * @param trigger the automation's trigger, for the coordinates when the condition has none
   * @returns {{result: boolean, message: string}} the verdict and the sentence the log records
   */
  private evaluateSunCondition(condition: ConfigSunCondition, trigger?: ConfigTimeTrigger): { result: boolean; message: string } {
    const event = String(condition.sun);
    if (event !== ConfigSunCalc.SUNRISE && event !== ConfigSunCalc.SUNSET) {
      return { result: false, message: `config validation error: condition sun #${event}# is not sunrise or sunset, condition is false` };
    }
    const offset = condition.offset === undefined ? 0 : condition.offset;
    if (typeof offset !== 'number' || !Number.isFinite(offset)) {
      return { result: false, message: `config validation error: condition offset #${String(condition.offset)}# is not a number of minutes, condition is false` };
    }
    if (condition.after !== undefined && typeof condition.after !== 'boolean') {
      return { result: false, message: `config validation error: condition after #${String(condition.after)}# is not true or false, condition is false` };
    }
    const place = this.sunConditionPlace(condition, trigger);
    if (place === undefined) {
      return { result: false, message: `config validation error: condition sun #${event}# has no latitude and longitude, condition is false` };
    }
    const now = new Date();
    // The last occurrence whose shifted instant is at or before now: today's once it has passed,
    // otherwise yesterday's. The offset belongs in this choice, not only in the comparison, so a
    // negative offset reaches back before today's own sunset.
    const lastOf = (name: string, shiftMinutes: number): Date | undefined => {
      for (const offsetDays of [0, -1]) {
        const at = this.sunEventOnDate(place, name, new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays));
        if (at !== undefined && at.getTime() + shiftMinutes * 60_000 <= now.getTime()) return at;
      }
      return undefined;
    };
    const other = event === ConfigSunCalc.SUNRISE ? ConfigSunCalc.SUNSET : ConfigSunCalc.SUNRISE;
    const lastEvent = lastOf(event, offset);
    const lastOther = lastOf(other, 0);
    if (lastEvent === undefined || lastOther === undefined) {
      const missing = lastEvent === undefined ? event : other;
      return {
        result: false,
        message: `sun condition is false for ${event}: the ${missing} does not occur at latitude ${place.latitude}, longitude ${place.longitude} on ${now.toLocaleDateString()}`,
      };
    }
    const after = lastEvent.getTime() + offset * 60_000 > lastOther.getTime();
    const result = condition.after === false ? !after : after;
    const message = `sun condition is ${result ? 'true' : 'false'} for ${this.stringify(condition)}: the last ${event} was ${lastEvent.toLocaleString()} and the last ${other} was ${lastOther.toLocaleString()}`;
    return { result, message };
  }

  /**
   * The sentences that explain why a sun automation has no next fire today, one per absent trigger,
   * in the order the triggers appear in the definition. Only a trigger registered under
   * NO_SUN_TODAY has one: its sun event does not happen on today's date, so nothing was armed. Each
   * sentence names the trigger that is actually absent, not another sun trigger of the same
   * automation that happened today.
   *
   * @param name automation name
   * @returns {Array<{reason: string, event: string}>} the sentences and their events, empty when the sun happens today
   */
  private noSunDetailsFor(name: string): { reason: string; event: string }[] {
    return (this.timeAutomations[NO_SUN_TODAY] ?? [])
      .filter((automation) => automation.name === name && automation.noSunReason !== undefined)
      .map((automation) => ({ reason: automation.noSunReason as string, event: String(automation.trigger.time) }));
  }

  /**
   * The sentence for a sun event that does not happen on today's date. It names the event that is
   * absent and asserts no physical cause, because a missing sunrise is polar night and polar day
   * alike. Its closing clause says when the event returns, worked out from the actual recurrence.
   *
   * @param trigger the sun trigger, with numeric latitude and longitude
   * @returns {string} the sentence
   */
  private sunUnavailableSentence(trigger: ConfigTimeTrigger): string {
    const event = String(trigger.time);
    const now = new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    return `The ${SUN_EVENT_NAMES[event] ?? event} does not occur at latitude ${trigger.latitude}, longitude ${trigger.longitude} on ${date}, so this trigger is not armed today; ${this.sunRecurrenceClause(trigger, now)}.`;
  }

  /**
   * When an absent sun event next occurs at a trigger's place, as the closing clause of the reason.
   * A whole year is scanned because a polar night can hide the event for months and a polar day at
   * the pole hides it forever.
   *
   * @param trigger the sun trigger, with numeric latitude and longitude
   * @param now the instant the sentence is written for
   * @returns {string} the clause, without a trailing period
   */
  private sunRecurrenceClause(trigger: ConfigTimeTrigger, now: Date): string {
    const sunCalc = new SunCalc();
    const elevation = trigger.elevation ? trigger.elevation : 0;
    for (let offset = 0; offset <= 366; offset += 1) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12);
      const times = sunCalc.getTimes(day, trigger.latitude, trigger.longitude, elevation) as object;
      const at = times[String(trigger.time)] as Date | undefined;
      if (at === undefined || Number.isNaN(at.getTime()) || at.getTime() < now.getTime()) continue;
      return at.getFullYear() === now.getFullYear() ? 'it comes back later in the year' : 'it comes back next year';
    }
    return 'it never occurs at this location';
  }

  /**
   * Tell the event feed, once per absence, about every sun trigger that has no event today.
   * Every path that changes which automations are registered — start, the nightly reload, save,
   * remove, enable/disable, reload and the clock watch — runs this after the state is published, so
   * the feed never lags the retained reason. One absence is one trigger, so two absent triggers of
   * one automation get one row each and a changed absent event is announced again. On a day every
   * event happens, it publishes nothing.
   */
  private announceNoSunToday(): void {
    const current = new Set<string>();
    for (const automation of this.timeAutomations[NO_SUN_TODAY] ?? []) {
      if (automation.noSunReason === undefined) continue;
      const event = String(automation.trigger.time);
      const key = `${automation.name}\u0000${automation.triggerIndex ?? ''}\u0000${event}`;
      current.add(key);
      if (this.noSunAnnounced.has(key)) continue;
      this.noSunAnnounced.add(key);
      this.emitEvent({ at: new Date().toISOString(), name: automation.name, type: 'not_armed', trigger: { kind: 'suncalc', time: event }, reason: automation.noSunReason });
    }
    for (const key of [...this.noSunAnnounced]) {
      if (!current.has(key)) this.noSunAnnounced.delete(key);
    }
  }

  /**
   * Whether a sun event happens on at least one day of the year at a place. This is the whole save
   * rule: an event that is missing today (no night in a Berlin June, no sunrise in a Tromsø
   * December) comes back within the year and is accepted, and the engine leaves it unarmed until
   * then. Only an event that no day of the year has, such as a sunrise at the pole, is refused.
   *
   * The answer comes from the same SunCalc the engine arms with, so the check cannot disagree with
   * what would fire. Every day of the year is tried because an event can be missing for months.
   *
   * @param trigger the sun trigger, with numeric latitude and longitude
   * @returns {boolean} true when some day has the event
   */
  private sunEventOccursSometime(trigger: ConfigTimeTrigger): boolean {
    const sunCalc = new SunCalc();
    const elevation = trigger.elevation ? trigger.elevation : 0;
    const year = new Date().getFullYear();
    for (let day = 1; day <= 366; day += 1) {
      const times = sunCalc.getTimes(new Date(year, 0, day, 12), trigger.latitude, trigger.longitude, elevation) as object;
      const at = times[String(trigger.time)] as Date | undefined;
      if (at !== undefined && !Number.isNaN(at.getTime())) return true;
    }
    return false;
  }

  /**
   * Say once, at load, that a definition uses a `between` form that saving now refuses. The
   * definition keeps working; the warning is how its owner learns the form will not save again.
   *
   * @param key automation name
   * @param configAutomation the definition that just passed validation
   */
  private warnAboutLegacySpans(key: string, configAutomation: ConfigAutomations[string]): void {
    for (const condition of configAutomation.condition ? toArray(configAutomation.condition) : []) {
      const between = (condition as ConfigTimeCondition | undefined)?.between;
      const legacy = between === undefined ? undefined : parseTimeSpan(between, true)?.legacy;
      if (legacy !== undefined) {
        this.logger.warning(
          `[z2auto] [${key}] condition between ${between} is an old form that is no longer saved: ${legacy}. It still runs as before; write it as start-end to save it again`,
        );
      }
    }
  }

  /**
   * The first id of a trigger's entity list that z2m cannot resolve.
   *
   * @param entity one entity id or a list of them
   * @returns {EntityId | undefined} the missing id, or undefined when every id resolves
   */
  private firstUnresolvedEntity(entity: EntityId | EntityId[]): EntityId | undefined {
    return toArray(entity).find((id) => !this.zigbee.resolveEntity(id));
  }

  /**
   * The sentence refusing a name that more than one device or group carries, or undefined when the
   * name is unambiguous. z2m keeps friendly names unique, but a hand-edited database or a fixture
   * can hold two, and `resolveEntity` then silently takes the first: the rule, its row and its
   * "Used by" list all name one string, and nothing says which physical device it switches. Refusing
   * at load, naming every candidate, is the safe default; picking one silently is not.
   *
   * @param key the entity id or friendly name a definition names
   * @returns {string | undefined} the refusal, or undefined when at most one entity has the name
   */
  private ambiguousEntityIssue(key: string): string | undefined {
    const matches = this.entitiesNamed(key);
    if (matches.length < 2) return undefined;
    const candidates = matches.map((entity) => {
      const model = (entity as Device).zh?.modelID;
      return typeof model === 'string' && model.length > 0 ? `${entity.ID} (${model})` : String(entity.ID);
    });
    return `entity #${key}# is ambiguous: ${matches.length} devices share that name (${candidates.join(', ')}); rename one or use its IEEE address`;
  }

  /**
   * Every device and group whose friendly name is exactly `key`.
   *
   * @param key the entity id or friendly name a definition names
   * @returns {Array<Device | Group>} the entities that share that name; empty when none does
   */
  private entitiesNamed(key: string): Array<Device | Group> {
    const matches: Array<Device | Group> = [];
    for (const entity of this.zigbee.devicesAndGroupsIterator()) {
      if (entity.name === key) matches.push(entity);
    }
    return matches;
  }

  /**
   * The first entry of a scene that names a friendly name more than one device carries, or
   * undefined when every entity entry is unambiguous. The refusal names the entry, the duplicated
   * name, both candidates and the two ways out, the same sentence an automation gets.
   *
   * @param configScene the scene's entries as scenes.yaml holds them
   * @returns {ValidationIssue | undefined} the refusal, or undefined when the scene is unambiguous
   */
  private sceneAmbiguityIssue(configScene: unknown): ValidationIssue | undefined {
    for (const [index, entry] of toArray(configScene).entries()) {
      if (!entry || typeof entry !== 'object') continue;
      const action = entry as ConfigSceneAction;
      if (!action.entity) continue;
      const message = this.ambiguousEntityIssue(String(action.entity));
      if (message !== undefined) return { path: `entry[${index}]`, message };
    }
    return undefined;
  }

  /**
   * Check one automation definition without registering anything.
   * The same rules load applies, collected as a list so a caller can show every problem at once;
   * load still logs only the first one. `path` names the part of the definition that is wrong.
   *
   * @param configAutomation the definition to check
   * @param legacySpans accept the two `between` forms the old engine took (see parseTimeSpan); only load sets it
   * @returns {ValidationIssue[]} every problem found; an empty list means the definition is valid
   */
  private validateAutomation(configAutomation: ConfigAutomations[string], legacySpans = false): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const push = (path: string, message: string): void => {
      issues.push({ path, message });
    };

    if (!configAutomation || typeof configAutomation !== 'object') {
      push('', 'automation body is empty');
      return issues;
    }
    const actions = configAutomation.action ? toArray(configAutomation.action) : [];
    const conditions = configAutomation.condition ? toArray(configAutomation.condition) : [];
    const triggers = configAutomation.trigger ? toArray(configAutomation.trigger) : [];

    // Check automation
    if (!configAutomation.trigger) {
      push('trigger', 'no triggers defined');
    }
    if (!configAutomation.action) {
      push('action', 'no actions defined');
    }
    // Check triggers
    for (const [index, trigger] of triggers.entries()) {
      const path = `trigger[${index}]`;
      if (!trigger || typeof trigger !== 'object') {
        push(path, 'trigger is empty');
        continue;
      }
      const eventTrigger = trigger as ConfigEventTrigger;
      if (!trigger.time && !trigger.entity) {
        push(path, 'trigger entity not defined');
        continue;
      }
      // An entity may be one id or a list: check every id, and name the first that is missing.
      // Passing the list itself to resolveEntity made every array trigger "not found" (FIX-03).
      if (!trigger.time) {
        const missing = this.firstUnresolvedEntity(trigger.entity);
        if (missing !== undefined) {
          push(path, `trigger entity #${missing}# not found`);
          continue;
        }
      }
      if (trigger.time !== undefined) {
        const timeTrigger = trigger as ConfigTimeTrigger;
        if ((Object.values(ConfigSunCalc) as string[]).includes(String(timeTrigger.time))) {
          // A truthiness test treats latitude 0 as missing; the equator and the prime meridian are
          // real coordinates (FIX-20).
          if (typeof timeTrigger.latitude !== 'number' || typeof timeTrigger.longitude !== 'number') {
            push(path, `latitude and longitude are mandatory for ${trigger.time}`);
          } else if (!legacySpans && !this.sunEventOccursSometime(timeTrigger)) {
            // Saving is strict, loading is lenient: a definition that loaded before this check keeps
            // loading, it just never fires, as it never did.
            push(
              path,
              `The sun event ${trigger.time} never occurs at latitude ${timeTrigger.latitude}, longitude ${timeTrigger.longitude} at any time of the year, so this trigger could never fire; check the coordinates`,
            );
          }
        } else if (!this.matchTimeString(String(timeTrigger.time))) {
          push(path, `time syntax error for ${trigger.time}`);
        }
      }
      // A trigger without a criterion never fires: `atribute: occupancy` used to register silently (T-42).
      if (trigger.time === undefined && eventTrigger.action === undefined && eventTrigger.attribute === undefined && eventTrigger.state === undefined) {
        push(path, 'trigger has none of action, attribute or state');
      }
      // A range whose bounds are inverted can never be entered (T-42).
      if (eventTrigger.above !== undefined && eventTrigger.below !== undefined && eventTrigger.above >= eventTrigger.below) {
        push(path, `trigger above ${eventTrigger.above} is not below ${eventTrigger.below}`);
      }
      // A string duration becomes NaN and Node runs the timer after 1 ms (T-42).
      if (eventTrigger.for !== undefined && !isDurationInSeconds(eventTrigger.for)) {
        push(path, `trigger for #${eventTrigger.for}# is not a number of seconds`);
      }
      // Every entity of a multi-entity trigger must resolve, including a trigger that also has a time.
      if (trigger.entity !== undefined) {
        const missing = this.firstUnresolvedEntity(eventTrigger.entity);
        if (missing !== undefined) {
          push(path, `trigger entity #${missing}# not found`);
        }
        // A name two devices share is refused rather than resolved to the first one silently.
        for (const id of toArray(eventTrigger.entity)) {
          const ambiguous = this.ambiguousEntityIssue(String(id));
          if (ambiguous !== undefined) push(path, ambiguous);
        }
      }
    }
    // Check actions
    for (const [index, action] of actions.entries()) {
      const path = `action[${index}]`;
      if (!action || typeof action !== 'object') {
        push(path, 'action is empty');
        continue;
      }
      // A webhook entry names no device, so it must not reach the entity or scene checks below.
      if (action.webhook !== undefined && action.webhook !== null) {
        if (action.entity || (action.scene !== undefined && action.scene !== null)) {
          push(path, `${path} names more than one of entity, scene and webhook`);
        }
        const issue = this.webhookIssue(action, path);
        if (issue !== undefined) push(path, issue);
        continue;
      }
      if (!action.entity && (action.scene === undefined || action.scene === null)) {
        push(path, 'action entity or action scene not defined');
        continue;
      }
      if (action.entity && !this.zigbee.resolveEntity(action.entity)) {
        push(path, `action entity #${action.entity}# not found`);
        continue;
      }
      if (action.entity) {
        const ambiguous = this.ambiguousEntityIssue(String(action.entity));
        if (ambiguous !== undefined) push(path, ambiguous);
      }
      if (action.entity && !action.payload) {
        push(path, 'action payload not defined');
      }
      if (action.scene !== undefined && action.scene !== null && !this.scenes[String(action.scene)]) {
        push(path, `action scene #${action.scene}# not found`);
      }
      if (action.turn_off_after !== undefined && !isDurationInSeconds(action.turn_off_after)) {
        push(path, `turn_off_after #${action.turn_off_after}# is not a number of seconds`);
      }
    }
    // Check conditions
    for (const [index, condition] of conditions.entries()) {
      const path = `condition[${index}]`;
      if (!condition || typeof condition !== 'object') {
        push(path, 'condition is empty');
        continue;
      }
      if (
        !(condition as ConfigEntityCondition).entity &&
        (condition as ConfigSunCondition).sun === undefined &&
        !(condition as ConfigTimeCondition).after &&
        !(condition as ConfigTimeCondition).before &&
        !(condition as ConfigTimeCondition).between &&
        !(condition as ConfigTimeCondition).weekday
      ) {
        push(path, 'condition unknown');
        continue;
      }
      const sunCondition = condition as ConfigSunCondition;
      if (sunCondition.sun !== undefined) {
        if (String(sunCondition.sun) !== ConfigSunCalc.SUNRISE && String(sunCondition.sun) !== ConfigSunCalc.SUNSET) {
          push(path, `condition sun #${sunCondition.sun}# is not sunrise or sunset`);
        }
        if (sunCondition.offset !== undefined && (typeof sunCondition.offset !== 'number' || !Number.isFinite(sunCondition.offset))) {
          push(path, `condition offset #${String(sunCondition.offset)}# is not a number of minutes`);
        }
        if (sunCondition.after !== undefined && typeof sunCondition.after !== 'boolean') {
          push(path, `condition after #${String(sunCondition.after)}# is not true or false`);
        }
        // A sun condition is one question. Silently ignoring the clock fields beside it would run a
        // definition that says more than it does.
        if (
          (condition as ConfigTimeCondition).before !== undefined ||
          (condition as ConfigTimeCondition).between !== undefined ||
          (condition as ConfigTimeCondition).weekday !== undefined
        ) {
          push(path, 'condition sun cannot be combined with before, between or weekday');
        }
        if (
          (sunCondition.latitude !== undefined || sunCondition.longitude !== undefined) &&
          (typeof sunCondition.latitude !== 'number' || typeof sunCondition.longitude !== 'number')
        ) {
          push(path, `condition sun #${sunCondition.sun}# needs both latitude and longitude`);
        } else if (this.sunConditionPlace(sunCondition, this.placeTriggerOf(triggers)) === undefined) {
          push(path, `condition sun #${sunCondition.sun}# needs latitude and longitude: set them on the condition, or give the automation a sun trigger that has them`);
        }
        continue;
      }
      if ((condition as ConfigEntityCondition).entity && !this.zigbee.resolveEntity((condition as ConfigEntityCondition).entity)) {
        push(path, `condition entity #${(condition as ConfigEntityCondition).entity}# not found`);
      }
      if ((condition as ConfigEntityCondition).entity) {
        const ambiguous = this.ambiguousEntityIssue(String((condition as ConfigEntityCondition).entity));
        if (ambiguous !== undefined) push(path, ambiguous);
      }
      // Time conditions that cannot be parsed used to pass at run time (T-18): reject them here.
      const timeCondition = condition as ConfigTimeCondition;
      if (timeCondition.after !== undefined && !this.matchTimeString(timeCondition.after)) {
        push(path, `condition after #${timeCondition.after}# is not a time`);
      }
      if (timeCondition.before !== undefined && !this.matchTimeString(timeCondition.before)) {
        push(path, `condition before #${timeCondition.before}# is not a time`);
      }
      if (timeCondition.between !== undefined && parseTimeSpan(timeCondition.between, legacySpans) === undefined) {
        push(path, `condition between #${timeCondition.between}# is not a time span`);
      }
    }
    return issues;
  }

  // -------------------------------------------------------------------------------------------
  // Topic layer (T-09 criterion 4): retained state, event stream, request/response ops.
  // -------------------------------------------------------------------------------------------

  /**
   * Publish one message. A failure is logged, never thrown: the GUI must not be able to take the
   * extension down by being disconnected.
   *
   * @param topic topic relative to base_topic
   * @param payload serialised payload
   * @param retain whether the broker keeps the message for new subscribers
   */
  private publish(topic: string, payload: string, retain = false): void {
    try {
      const result = this.mqtt.publish(topic, payload, { clientOptions: { retain, qos: retain ? 1 : 0 } });
      Promise.resolve(result).catch((error: unknown) => {
        this.logger.error(`[z2auto] Publish to ${topic} failed: ${error instanceof Error ? error.message : String(error)}`);
      });
    } catch (error) {
      this.logger.error(`[z2auto] Publish to ${topic} failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * Publish the retained summary of every automation and scene.
   * Called on every change, at start, and whenever z2m announces `bridge/state` online, so
   * recovery after a broker restart is the extension's job (T-08 Q5, T-09/G13).
   * The payload stays one whole snapshot because the console and any other subscriber read the
   * retained topic as a snapshot, not as a delta stream; a change to that shape is not allowed.
   * Identical bytes are skipped, so an event that changes nothing writes nothing (F6).
   *
   * @param force publish even when the snapshot is unchanged, for the paths that restore a lost
   *   retained message
   */
  private publishState(force = false): void {
    const payload = {
      version: 1,
      loaded_at: this.loadedAt,
      // The IANA zone the schedule is written in: time triggers are local clock times in this zone.
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      automations: Object.keys(this.definitions)
        .sort()
        .map((name) => this.summaryFor(name)),
      // A scene refused for an ambiguous entry is published too, with the reason, so the console
      // can show it the way it shows a refused automation instead of hiding it.
      scenes: [...new Set([...Object.keys(this.scenes), ...this.sceneLoadErrors.keys()])]
        .sort()
        .map((name) => this.sceneSummaryFor(name)),
    };
    const serialised = JSON.stringify(payload);
    if (!force && serialised === this.lastStatePayload) return;
    this.lastStatePayload = serialised;
    this.publish(this.stateTopic, serialised, true);
  }

  /**
   * Record one structured event and publish it on the unretained event topic.
   *
   * @param event the event to record
   */
  private emitEvent(event: AutomationEventRecord): void {
    this.history.push(event);
    if (this.history.length > this.historyLimit) {
      this.history.splice(0, this.history.length - this.historyLimit);
    }
    this.publish(this.eventTopic, JSON.stringify(event));
    this.publishState();
  }

  private runtimeOf(name: string): AutomationRuntime {
    let runtime = this.runtime.get(name);
    if (!runtime) {
      runtime = {};
      this.runtime.set(name, runtime);
    }
    return runtime;
  }

  private recordRun(name: string, outcome: string, at = new Date().toISOString()): void {
    if (!name) return;
    const runtime = this.runtimeOf(name);
    runtime.last_run = { at, outcome };
    // A run is a later word on the automation than the block that stopped the one before it.
    delete runtime.last_blocked;
  }

  /**
   * Record a trigger that fired and was stopped by a condition. No run is recorded for it, so this
   * is the only thing that keeps it from publishing the same blank summary as a rule that never
   * fired at all.
   *
   * @param name the automation's name
   * @param conditionIndex the position of the condition that did not hold, in the definition
   * @param reason the plain sentence saying why, when the condition failed for want of a reading
   * @param at the instant of the block, shared with the event it publishes
   */
  private recordBlocked(name: string, conditionIndex: number, reason?: string, at = new Date().toISOString()): void {
    if (!name) return;
    const blocked: AutomationBlocked = { at };
    if (Number.isInteger(conditionIndex)) blocked.condition_index = conditionIndex;
    if (reason) blocked.reason = reason;
    this.runtimeOf(name).last_blocked = blocked;
  }

  /**
   * Record the latest thing that happened to an automation, with the class the console reads.
   *
   * @param name the automation's name
   * @param message the log line, which is what a genuine error is shown as
   * @param kind what this record is: a failure, a late fire, or a missed trigger
   * @param trigger for a late or missed trigger, the trigger and its times
   * @param at the instant to record, which a run shares with its `last_run` so the record it made is never older than that run
   */
  private recordError(name: string, message: string, kind: AutomationErrorKind = 'error', trigger?: AutomationError['trigger'], at = new Date().toISOString()): void {
    if (!name) return;
    const record: AutomationError = { at, message, kind };
    if (trigger) record.trigger = trigger;
    const runtime = this.runtimeOf(name);
    runtime.last_error = record;
    // An error, late fire or missed trigger is a later word than the block before it.
    delete runtime.last_blocked;
  }

  /**
   * Run a callback and contain anything it throws. Replaces the module-level runSafely helper so a
   * contained throw is also recorded as this automation's last error and published as an event.
   *
   * @param what short description used in the log line
   * @param name automation name, empty when the failure is not tied to one
   * @param callback the work to run
   */
  private guard(what: string, name: string, callback: () => void): void {
    try {
      callback();
    } catch (error) {
      const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
      this.logger.error(`[z2auto] ${what} failed: ${message}`);
      if (name) {
        this.recordError(name, message);
        this.emitEvent({ at: new Date().toISOString(), name, type: 'error', error: message });
      }
    }
  }

  private hashOf(definition: unknown): string {
    return createHash('sha256').update(stableJson(definition)).digest('hex').slice(0, 16);
  }

  private writeAutomationsFile(next: ConfigAutomations): void {
    try {
      writePreservingYaml(joinPath('automations.yaml'), next);
    } catch (error) {
      throw new RequestError(`could not write automations.yaml: ${error instanceof Error ? error.message : String(error)}`, 'write_failed');
    }
  }

  private writeScenesFile(next: ConfigScenes): void {
    try {
      writePreservingYaml(joinPath('scenes.yaml'), next);
    } catch (error) {
      throw new RequestError(`could not write scenes.yaml: ${error instanceof Error ? error.message : String(error)}`, 'write_failed');
    }
    this.scenesFileHash = this.scenesFileDigest();
  }

  /**
   * The digest of scenes.yaml as it is on disk right now, or undefined when the file is absent or
   * cannot be read.
   *
   * @returns {string | undefined} the digest, or undefined
   */
  private scenesFileDigest(): string | undefined {
    try {
      return createHash('sha256').update(readFileSync(joinPath('scenes.yaml'))).digest('hex').slice(0, 16);
    } catch (_error) {
      return undefined;
    }
  }

  /**
   * Refuse a scene write when scenes.yaml changed since this extension read it. The file is truth
   * only at load, so the copy in memory may be older than a hand edit; writing it would replace that
   * edit, refused scenes and all. Nothing is written on refusal, and Reload is the way to accept the
   * file's version.
   */
  private assertScenesFileUnchanged(): void {
    if (this.scenesFileHash === undefined) return;
    if (this.scenesFileDigest() !== this.scenesFileHash) {
      throw new RequestError('scenes.yaml changed since it was read; press Reload and try again', 'hash_mismatch');
    }
  }

  /**
   * Remove every registered instance of one automation and clear its timers.
   *
   * @param name automation name
   */
  private unregisterByName(name: string): void {
    // A pending turn_off_after belongs to this automation: leaving it armed kept turning the
    // entity off after the automation was disabled or removed (FIX-18).
    const definition = this.definitions[name];
    if (definition) {
      for (const action of toArray(definition.action ?? [])) {
        if (action && typeof action === 'object') this.stopActionTurnOffTimeout({ name } as EventAutomation, action);
      }
    }
    for (const entity of Object.keys(this.eventAutomations)) {
      const list = this.eventAutomations[entity];
      for (let index = list.length - 1; index >= 0; index -= 1) {
        if (list[index].name === name) {
          this.stopTriggerForTimeout(list[index]);
          this.stopTimeTriggerTimeout(list[index] as unknown as TimeAutomation);
          list.splice(index, 1);
        }
      }
      if (list.length === 0) delete this.eventAutomations[entity];
    }
    for (const key of Object.keys(this.timeAutomations)) {
      const list = this.timeAutomations[key];
      for (let index = list.length - 1; index >= 0; index -= 1) {
        if (list[index].name === name) {
          this.stopTimeTriggerTimeout(list[index]);
          this.stopTriggerForTimeout(list[index] as unknown as EventAutomation);
          list.splice(index, 1);
        }
      }
      if (list.length === 0) delete this.timeAutomations[key];
    }
    this.failedRegistrations.delete(name);
    this.loadErrors.delete(name);
  }

  /**
   * Stop every timer and forget every registration, keeping the loaded definitions.
   * Used by `reload`, which must re-read both files without reconstructing the extension.
   */
  private clearRegistrations(): void {
    for (const timeout of this.triggerForTimeouts.values()) clearTimeout(timeout);
    this.triggerForTimeouts.clear();
    for (const timeout of this.timeTriggerTimeouts.values()) clearTimeout(timeout);
    this.timeTriggerTimeouts.clear();
    this.armedFires.clear();
    this.settledOccurrences.clear();
    for (const key of Object.keys(this.turnOffAfterTimeouts)) {
      clearTimeout(this.turnOffAfterTimeouts[key]);
      delete this.turnOffAfterTimeouts[key];
    }
    clearTimeout(this.midnightTimeout);
    this.midnightTimeout = undefined;
    for (const entity of Object.keys(this.eventAutomations)) delete this.eventAutomations[entity];
    this.timeAutomations = {};
    this.pendingFor.clear();
    this.failedRegistrations.clear();
    this.loadErrors.clear();
  }

  private instancesOf(name: string): EventAutomation[] {
    const instances = new Set<EventAutomation>();
    for (const list of Object.values(this.eventAutomations)) {
      for (const automation of list) if (automation.name === name) instances.add(automation);
    }
    for (const list of Object.values(this.timeAutomations)) {
      for (const automation of list) if (automation.name === name) instances.add(automation as unknown as EventAutomation);
    }
    return [...instances];
  }

  private isActive(name: string): boolean {
    const definition = this.definitions[name];
    return !!definition && definition.active !== false && !this.failedRegistrations.has(name);
  }

  private kindOf(name: string): AutomationKind {
    const definition = this.definitions[name];
    if (!definition) return 'event';
    const suncalcs = Object.values(ConfigSunCalc) as string[];
    for (const trigger of toArray(definition.trigger ?? [])) {
      if (trigger && typeof trigger === 'object' && (trigger as ConfigTimeTrigger).time !== undefined) {
        return suncalcs.includes(String((trigger as ConfigTimeTrigger).time)) ? 'suncalc' : 'time';
      }
    }
    return 'event';
  }

  /**
   * The entities this automation uses: the ones its triggers name and the ones its actions switch.
   *
   * The list used to hold trigger entities only, so a rule that turns on a lamp it does not trigger
   * on published no mention of that lamp: the console's device line and the discovery panel's
   * Used-by count both said the lamp was unused while a rule switched it every evening. Conditions
   * are left out on purpose: a condition reads a device without watching or switching it, and the
   * console's line for this list says what the rule watches and switches.
   *
   * @param name the automation's name
   * @returns the entity ids, triggers first, each once
   */
  private entitiesOf(name: string): string[] {
    const definition = this.definitions[name];
    if (!definition) return [];
    const entities = new Set<string>();
    for (const trigger of toArray(definition.trigger ?? [])) {
      const entity = (trigger as ConfigEventTrigger)?.entity;
      if (entity === undefined) continue;
      for (const id of toArray(entity)) entities.add(String(id));
    }
    for (const action of toArray(definition.action ?? [])) {
      const entity = (action as ConfigAction)?.entity;
      if (entity === undefined || entity === null) continue;
      for (const id of toArray(entity)) entities.add(String(id));
    }
    return [...entities];
  }

  /**
   * The next time this automation's clock will fire, as an ISO timestamp, or undefined when it has
   * no time trigger. A time already passed today fires tomorrow. When the clock skips the written
   * time that day, the instant is the moment the clock jumps over it and `shift` names both times.
   *
   * @param name automation name
   * @returns {{ iso: string; shift?: { written: string; resolved: string } } | undefined} the next fire
   */
  private nextFireDetail(name: string): { iso: string; shift?: { written: string; resolved: string; zone: string } } | undefined {
    let best: { at: number; written: string; skipped: boolean } | undefined;
    for (const [key, list] of Object.entries(this.timeAutomations)) {
      for (const automation of list) {
        if (automation.name !== name) continue;
        const seconds = parseClockSeconds(key);
        if (seconds === undefined) continue;
        const now = new Date();
        // Tomorrow is built from the calendar date, not from today's instant plus 24 h: a day with a
        // clock change is 23 or 25 hours long.
        const today = clockInstant(now.getFullYear(), now.getMonth(), now.getDate(), seconds);
        const next = today.at.getTime() > now.getTime() ? today : clockInstant(now.getFullYear(), now.getMonth(), now.getDate() + 1, seconds);
        if (best === undefined || next.at.getTime() < best.at) best = { at: next.at.getTime(), written: key, skipped: next.skipped };
      }
    }
    if (best === undefined) return undefined;
    const detail: { iso: string; shift?: { written: string; resolved: string; zone: string } } = { iso: new Date(best.at).toISOString() };
    if (best.skipped)
      detail.shift = { written: best.written, resolved: formatClockSeconds(localClockSeconds(new Date(best.at))), zone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    return detail;
  }

  private pendingForOf(name: string): { started: string; fires_at: string } | undefined {
    for (const [automation, pending] of this.pendingFor) {
      if (automation.name === name) return pending;
    }
    return undefined;
  }

  private summaryFor(name: string): AutomationSummary {
    const summary: AutomationSummary = {
      name,
      active: this.isActive(name),
      kind: this.kindOf(name),
      entities: this.entitiesOf(name),
    };
    const runtime = this.runtime.get(name);
    if (runtime?.last_run) summary.last_run = runtime.last_run;
    if (runtime?.last_error) summary.last_error = runtime.last_error;
    if (runtime?.last_blocked) summary.last_blocked = runtime.last_blocked;
    // A refused automation is published with the reason it was refused, so the console can say why
    // instead of listing it as merely inactive beside one the owner switched off.
    const loadError = this.loadErrors.get(name);
    if (loadError) summary.load_error = loadError;
    // Published beside the next fire it was computed from, so a page can tell whether the trigger
    // line it read earlier still describes the definition behind that fire.
    if (this.definitions[name] !== undefined) summary.definition_hash = this.hashOf(this.definitions[name]);
    const nextFire = this.nextFireDetail(name);
    if (nextFire) {
      summary.next_fire = nextFire.iso;
      if (nextFire.shift) summary.next_fire_shift = nextFire.shift;
    } else {
      // No next fire: when the cause is a sun event that does not happen today, say so. The console
      // shows this instead of an unexplained blank. Every absent trigger is named, in definition
      // order, so an automation with two absent events reports both.
      const noSun = this.noSunDetailsFor(name);
      if (noSun.length > 0) summary.no_next_fire_reason = noSun.map((detail) => detail.reason).join(' ');
    }
    const spentAt = this.spentAtOf(name);
    if (spentAt) summary.spent_at = spentAt;
    const pending = this.pendingForOf(name);
    if (pending) summary.pending_for = pending;
    return summary;
  }

  /**
   * The published view of one scene: its name and the last run and record kept under it. A scene
   * run records in the same runtime map as an automation's, so a run that skipped every entry has
   * its reason here, and publishing it is what lets the scene page say why nothing was sent.
   *
   * @param name the scene's name
   */
  private sceneSummaryFor(name: string): SceneSummary {
    const summary: SceneSummary = { name };
    const runtime = this.runtime.get(name);
    if (runtime?.last_run) summary.last_run = runtime.last_run;
    if (runtime?.last_error) summary.last_error = runtime.last_error;
    const loadError = this.sceneLoadErrors.get(name);
    if (loadError) summary.load_error = loadError;
    return summary;
  }

  /**
   * The trigger as an event payload carries it: only the keys the definition set.
   *
   * @param trigger the trigger that matched
   */
  private triggerSummary(trigger: ConfigEventTrigger): Record<string, unknown> {
    const summary: Record<string, unknown> = {};
    for (const key of ['entity', 'action', 'attribute', 'state', 'equal', 'not_equal', 'above', 'below', 'for'] as const) {
      if (trigger[key] !== undefined) summary[key] = trigger[key];
    }
    return summary;
  }

  // --- request handling ----------------------------------------------------------------------

  /**
   * Answer one request. Never throws: a malformed payload, an unknown op and an internal fault all
   * become an error response on the matching response topic, so a bad request cannot end z2m.
   *
   * @param op operation name taken from the request topic
   * @param raw raw message body
   */
  private handleRequest(op: string, raw: string): void {
    let payload: Record<string, unknown> = {};
    let transaction: string | undefined;
    try {
      if (raw.trim().length > 0) {
        const parsed: unknown = JSON.parse(raw);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new RequestError('request payload must be a JSON object');
        }
        payload = parsed as Record<string, unknown>;
      }
      if (typeof payload.transaction === 'string') transaction = payload.transaction;
      if (!(AUTOMATION_OPS as readonly string[]).includes(op)) {
        throw new RequestError(`unknown op ${op}`, 'unknown_op');
      }
      const data = this.runOp(op, payload);
      this.publishResponse(op, { status: 'ok', data, transaction });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.debug(`[z2auto] Request ${op} failed: ${message}`);
      const response: RequestResponse = { status: 'error', error: message, transaction };
      if (error instanceof RequestError && error.details !== undefined) response.data = error.details;
      this.publishResponse(op, response);
    }
  }

  private publishResponse(op: string, response: RequestResponse): void {
    const clean: RequestResponse = { status: response.status };
    if (response.data !== undefined) clean.data = response.data;
    if (response.error !== undefined) clean.error = response.error;
    if (response.transaction !== undefined) clean.transaction = response.transaction;
    this.publish(`${this.topicPrefix}/response/${op}`, JSON.stringify(clean));
  }

  private runOp(op: string, payload: Record<string, unknown>): unknown {
    switch (op) {
      case 'list':
        return this.opList();
      case 'read':
        return this.opRead(payload);
      case 'validate':
        return this.opValidate(payload);
      case 'save':
        return this.opSave(payload);
      case 'remove':
        return this.opRemove(payload);
      case 'enable':
        return this.opSetActive(payload, true);
      case 'disable':
        return this.opSetActive(payload, false);
      case 'test':
        return this.opTest(payload);
      case 'run':
        return this.opRun(payload);
      case 'history':
        return this.opHistory(payload);
      case 'scenes':
        return this.opScenes();
      case 'scene_save':
        return this.opSceneSave(payload);
      case 'scene_remove':
        return this.opSceneRemove(payload);
      case 'scene_run':
        return this.opSceneRun(payload);
      case 'reload':
        return this.opReload();
      default:
        throw new RequestError(`unknown op ${op}`, 'unknown_op');
    }
  }

  private requireName(payload: Record<string, unknown>): string {
    const name = payload.name;
    if (typeof name !== 'string' || name.length === 0) throw new RequestError('name is required');
    return name;
  }

  private knownDefinition(name: string): ConfigAutomations[string] {
    const definition = this.definitions[name];
    if (!definition) throw new RequestError(`unknown automation ${name}`, 'not_found');
    return definition;
  }

  private opList(): unknown {
    return Object.keys(this.definitions)
      .sort()
      .map((name) => ({ name, active: this.isActive(name), kind: this.kindOf(name) }));
  }

  private opRead(payload: Record<string, unknown>): unknown {
    const name = this.requireName(payload);
    const definition = this.knownDefinition(name);
    return { name, definition, hash: this.hashOf(definition) };
  }

  private opValidate(payload: Record<string, unknown>): unknown {
    const name = typeof payload.name === 'string' ? payload.name : '';
    const definition = (payload.definition ?? (name.length > 0 ? this.definitions[name] : undefined)) as ConfigAutomations[string] | undefined;
    if (!definition || typeof definition !== 'object') throw new RequestError('definition or a known name is required');
    const errors = this.validateAutomation(definition);
    return { valid: errors.length === 0, errors };
  }

  private opSave(payload: Record<string, unknown>): unknown {
    const name = this.requireName(payload);
    const definition = payload.definition as ConfigAutomations[string];
    if (!definition || typeof definition !== 'object' || Array.isArray(definition)) {
      throw new RequestError('definition must be an object');
    }
    const expectedHash = payload.expected_hash;
    const current = this.definitions[name];
    // A non-empty hash means the client built this definition from a version it read. When the name
    // is gone that version was deleted, and writing would recreate the automation silently, so the
    // save is refused. A create carries an empty hash and is deliberately unaffected.
    if (typeof expectedHash === 'string' && expectedHash.length > 0) {
      if (!current) throw new RequestError('automation was deleted', 'not_found');
      if (this.hashOf(current) !== expectedHash) {
        throw new RequestError('definition changed since it was read', 'hash_mismatch');
      }
    }
    const errors = this.validateAutomation(definition);
    if (errors.length > 0) {
      throw new RequestError(`validation failed: ${errors.map((issue) => issue.message).join('; ')}`, 'invalid_definition', errors);
    }
    const next: ConfigAutomations = { ...this.definitions, [name]: definition };
    this.writeAutomationsFile(next);
    this.unregisterByName(name);
    this.definitions = next;
    // Saving is the owner's word that the one-shot may run again, even with the same text.
    this.clearSpent(name);
    this.registerAutomation(name, definition);
    this.publishState();
    this.announceNoSunToday();
    return { hash: this.hashOf(definition) };
  }

  private opRemove(payload: Record<string, unknown>): unknown {
    const name = this.requireName(payload);
    const current = this.knownDefinition(name);
    const expectedHash = payload.expected_hash;
    if (typeof expectedHash === 'string' && this.hashOf(current) !== expectedHash) {
      throw new RequestError('definition changed since it was read', 'hash_mismatch');
    }
    const next: ConfigAutomations = { ...this.definitions };
    delete next[name];
    this.writeAutomationsFile(next);
    this.unregisterByName(name);
    this.definitions = next;
    this.clearSpent(name);
    this.runtime.delete(name);
    this.publishState();
    this.announceNoSunToday();
    return {};
  }

  private opSetActive(payload: Record<string, unknown>, active: boolean): unknown {
    const name = this.requireName(payload);
    const definition = this.knownDefinition(name);
    // Enable and Disable write the whole definition back, so a console whose copy was read before
    // the definition moved would silently replace the newer version. Save and Remove already refuse
    // a stale hash; this is the same guard on the two most-used writes. A toggle carries the hash it
    // was rendered from, and an empty or absent hash is a caller that has not read it.
    const expectedHash = payload.expected_hash;
    if (typeof expectedHash === 'string' && expectedHash.length > 0 && this.hashOf(definition) !== expectedHash) {
      throw new RequestError('definition changed since it was read', 'hash_mismatch');
    }
    const nextDefinition: ConfigAutomations[string] = { ...definition, active };
    const next: ConfigAutomations = { ...this.definitions, [name]: nextDefinition };
    this.writeAutomationsFile(next);
    this.unregisterByName(name);
    this.definitions = next;
    if (active) {
      this.registerAutomation(name, nextDefinition);
    }
    this.publishState();
    this.announceNoSunToday();
    return { active };
  }

  private opTest(payload: Record<string, unknown>): unknown {
    const name = this.requireName(payload);
    const definition = this.knownDefinition(name);
    const overrides = this.stateOverrides(payload.entity_state);
    const triggers = toArray(definition.trigger);
    const conditions = definition.condition ? toArray(definition.condition) : [];
    const placeTrigger = this.placeTriggerOf(triggers);
    const triggerResults = triggers.map((trigger, index) => this.evaluateTrigger(name, trigger, overrides, index));
    return {
      trigger_match: triggerResults.some((result) => result.match),
      triggers: triggerResults,
      conditions: conditions.map((condition, index) => {
        // The test must answer what the run would answer, so it reads the same coordinates.
        const evaluation = this.evaluateCondition(condition, overrides, placeTrigger);
        return { index, result: evaluation.result, detail: evaluation.message };
      }),
    };
  }

  private opRun(payload: Record<string, unknown>): unknown {
    const name = this.requireName(payload);
    this.knownDefinition(name);
    const honourConditions = payload.honour_conditions === true;
    // One instance is enough: actions and conditions come from the definition, not the instance.
    // Running every instance sent each action once per trigger (FIX-14).
    const [instance] = this.instancesOf(name);
    if (instance === undefined) throw new RequestError(`automation ${name} is not registered`, 'not_active');
    const stoppedByCondition = honourConditions && instance.condition.some((condition) => !this.checkCondition(instance, condition));
    if (stoppedByCondition) {
      // `actions: []` alone cannot say a condition stopped the run: an automation whose every
      // action was skipped answers the same shape. The flag is what lets the console name the right
      // cause instead of blaming conditions that did not exist.
      return { ran: false, actions: [], conditions_failed: true };
    }
    const { executed, skipped } = this.runActions(instance, instance.action);
    // The skipped actions ride with the ones that ran, so the panel can name every action a run did
    // not send rather than the last one alone. Absent when nothing was skipped, which keeps the
    // answer's shape for a run that sent everything it had.
    return skipped.length > 0 ? { ran: executed.length > 0, actions: executed, skipped } : { ran: executed.length > 0, actions: executed };
  }

  private opHistory(payload: Record<string, unknown>): unknown {
    const requested = payload.limit;
    const limit = typeof requested === 'number' && Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : 50;
    const name = typeof payload.name === 'string' && payload.name.length > 0 ? payload.name : undefined;
    const filtered = name ? this.history.filter((event) => event.name === name) : this.history;
    return filtered.slice(-limit);
  }

  private opScenes(): unknown {
    // The refused scenes come too: a scene refused for an ambiguous entry is published in the
    // state, so its card must be able to read the entries it is refusing.
    const scenes: Record<string, unknown> = {};
    for (const [name, entries] of Object.entries({ ...this.scenes, ...this.refusedScenes })) scenes[name] = entries;
    return scenes;
  }

  private opSceneSave(payload: Record<string, unknown>): unknown {
    const name = this.requireName(payload);
    const entries = payload.entries;
    if (!Array.isArray(entries) || entries.length === 0) throw new RequestError('entries must be a non-empty array');
    for (const [index, entry] of entries.entries()) {
      const action = entry as ConfigSceneAction;
      if (!action || typeof action !== 'object') throw new RequestError(`entry ${index} is not an object`, 'invalid_definition');
      if (action.webhook !== undefined && action.webhook !== null) {
        if (action.entity || (action.scene !== undefined && action.scene !== null)) {
          throw new RequestError(`entry ${index} names more than one of entity, scene and webhook`, 'invalid_definition');
        }
        const issue = this.webhookIssue(action, `entry ${index}`);
        if (issue !== undefined) throw new RequestError(issue, 'invalid_definition');
        continue;
      }
      if (!action.entity && (action.scene === undefined || action.scene === null)) throw new RequestError(`entry ${index} has neither entity nor scene`, 'invalid_definition');
      if (action.entity && !this.zigbee.resolveEntity(action.entity)) {
        throw new RequestError(`entry ${index} entity #${action.entity}# not found`, 'invalid_definition');
      }
      // The automation path already refuses this, and a scene runs the same action loop: a save
      // must not install the ambiguous entry the load path would refuse.
      if (action.entity) {
        const ambiguous = this.ambiguousEntityIssue(String(action.entity));
        if (ambiguous !== undefined) throw new RequestError(`entry ${index} ${ambiguous}`, 'invalid_definition');
      }
      if (action.entity && !action.payload) throw new RequestError(`entry ${index} payload not defined`, 'invalid_definition');
      if (action.scene !== undefined && action.scene !== null && !this.scenes[String(action.scene)]) {
        throw new RequestError(`entry ${index} scene #${action.scene}# not found`, 'invalid_definition');
      }
      // The automation path already refuses this; a scene turned the entity off after ~1 ms (FIX-17).
      if (action.turn_off_after !== undefined && !isDurationInSeconds(action.turn_off_after)) {
        throw new RequestError(`entry ${index} turn_off_after #${action.turn_off_after}# is not a number of seconds`, 'invalid_definition');
      }
    }
    // A hand edit made since the load is the file's version, not this copy: refuse before anything
    // is written, so the refused scenes are not put back and the edit survives until Reload.
    this.assertScenesFileUnchanged();
    const next: ConfigScenes = { ...this.scenes, [name]: entries as ConfigScenes[string] };
    // A cycle is refused at load, so it must not be written either: a save that created one would
    // report success and then recurse until the stack overflows on the next run.
    const cycle = this.findSceneCycles(next).find((path) => path.includes(name));
    if (cycle) {
      throw new RequestError(`scene inclusion cycle ${cycle.map((scene) => `#${scene}#`).join(' -> ')}`, 'invalid_definition');
    }
    // Write the refused scenes back too, or this save would erase them from the file. A save under
    // a refused scene's name replaces it: the person fixed it, so it is no longer refused.
    this.writeScenesFile({ ...this.refusedScenes, ...next });
    if (this.refusedScenes[name] !== undefined) {
      const remaining = { ...this.refusedScenes };
      delete remaining[name];
      this.refusedScenes = remaining;
    }
    this.sceneLoadErrors.delete(name);
    this.scenes = next;
    this.publishState();
    return {};
  }

  private opSceneRemove(payload: Record<string, unknown>): unknown {
    const name = this.requireName(payload);
    if (!this.scenes[name]) throw new RequestError(`unknown scene ${name}`, 'not_found');
    // A remove writes the whole file back too, so it carries the same guard as a save.
    this.assertScenesFileUnchanged();
    const next: ConfigScenes = { ...this.scenes };
    delete next[name];
    // Keep the refused scenes in the file: a remove of an unrelated scene must not erase them.
    this.writeScenesFile({ ...this.refusedScenes, ...next });
    this.scenes = next;
    this.publishState();
    return {};
  }

  private opSceneRun(payload: Record<string, unknown>): unknown {
    const name = this.requireName(payload);
    if (!this.scenes[name]) {
      // A refused scene is not runnable; say why rather than calling a scene that exists "unknown".
      const refusal = this.sceneLoadErrors.get(name);
      if (refusal) throw new RequestError(`scene ${name} was refused at load: ${refusal.message}`, 'invalid_definition');
      throw new RequestError(`unknown scene ${name}`, 'not_found');
    }
    const { executed, skipped } = this.runActions({ name } as EventAutomation, toArray(this.scenes[name]) as ConfigAction[]);
    return skipped.length > 0 ? { ran: executed.length > 0, actions: executed, skipped } : { ran: executed.length > 0, actions: executed };
  }

  private opReload(): unknown {
    // No file watcher on purpose: a reload that fired on a half-written file, or while a run was in
    // flight, would be worse than the honest Reload button. The files are read only at start and here.
    // Read both files before dropping anything: a half-written automations.yaml used to stop the
    // whole engine while the retained state still called every automation active (FIX-02).
    let nextScenes: ConfigScenes;
    let nextAutomations: ConfigAutomations | undefined;
    try {
      nextScenes = this.readScenes();
      nextAutomations = this.readAutomations();
    } catch (error) {
      // Only reachable if a reader throws something other than a parse error: keep what runs.
      this.armTimeTriggers();
      throw error;
    } finally {
      // The clock keeps running whichever way the read went.
      this.startMidnightTimeout();
    }
    if (nextAutomations === undefined) {
      this.armTimeTriggers();
      throw new RequestError('automations.yaml could not be read', 'load_failed');
    }
    // The reload is the moment the file's version becomes the one this extension holds, so a write
    // after it is compared against these bytes.
    this.scenesFileHash = this.scenesFileDigest();

    this.clearRegistrations();
    const installed = this.installScenes(nextScenes);
    this.scenes = installed.scenes;
    this.refusedScenes = installed.refused;
    this.sceneLoadErrors = installed.errors;
    this.validateScenes(this.scenes);
    this.definitions = {};
    this.installAutomations(nextAutomations);
    const errors: ValidationIssue[] = [];
    for (const name of this.failedRegistrations) {
      for (const issue of this.validateAutomation(this.definitions[name], true)) {
        errors.push({ path: `${name}.${issue.path}`, message: issue.message });
      }
    }
    this.armTimeTriggers();
    this.startMidnightTimeout();
    this.publishState();
    this.announceNoSunToday();
    return { automations: Object.keys(this.definitions).length, scenes: Object.keys(this.scenes).length, errors };
  }

  // --- evaluation for `test` -----------------------------------------------------------------

  private stateOverrides(value: unknown): Record<string, Record<string, unknown>> | undefined {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
    const overrides: Record<string, Record<string, unknown>> = {};
    for (const [entity, state] of Object.entries(value as Record<string, unknown>)) {
      if (state && typeof state === 'object' && !Array.isArray(state)) overrides[entity] = state as Record<string, unknown>;
    }
    return Object.keys(overrides).length > 0 ? overrides : undefined;
  }

  private stateValueOf(entityId: string, attribute: string | undefined, overrides?: Record<string, Record<string, unknown>>): unknown {
    const attributeName = attribute ?? 'state';
    const resolved = this.zigbee.resolveEntity(entityId);
    const keys = [entityId, resolved ? String(resolved.ID) : '', resolved ? String(resolved.name) : ''].filter((key) => key.length > 0);
    if (overrides) {
      for (const key of keys) {
        const values = overrides[key];
        if (values && Object.prototype.hasOwnProperty.call(values, attributeName)) return values[attributeName];
      }
    }
    if (!resolved) return undefined;
    const entityState = this.state.get(resolved) as unknown as Record<string, unknown> | undefined;
    return entityState ? entityState[attributeName] : undefined;
  }

  private comparatorVerdict(trigger: ConfigEventTrigger, value: unknown): { matches: boolean; label: string } {
    if (trigger.action !== undefined) {
      return { matches: false, label: `fires on action ${JSON.stringify(toArray(trigger.action))}, which needs a state change` };
    }
    const comparators: Array<{ label: string; matches: (candidate: unknown) => boolean }> = [];
    const equalValue = trigger.state !== undefined ? trigger.state : trigger.equal;
    if (equalValue !== undefined) {
      const list = toArray(equalValue);
      comparators.push({ label: `= ${JSON.stringify(equalValue)}`, matches: (candidate) => list.some((item) => item === candidate) });
    }
    if (trigger.not_equal !== undefined) {
      const excluded = trigger.not_equal;
      comparators.push({ label: `!= ${excluded}`, matches: (candidate) => candidate !== excluded });
    }
    if (trigger.above !== undefined) {
      const above = trigger.above;
      comparators.push({ label: `> ${above}`, matches: (candidate) => (candidate as number) > above });
    }
    if (trigger.below !== undefined) {
      const below = trigger.below;
      comparators.push({ label: `< ${below}`, matches: (candidate) => (candidate as number) < below });
    }
    if (comparators.length === 0) return { matches: false, label: 'no comparator' };
    // An unavailable value is not a reading. Only a comparator that names it explicitly may match;
    // `not_equal` on it used to read as met and fire the trigger.
    if (isUnavailableValue(value) && !comparatorNamesValue(trigger, value)) {
      return { matches: false, label: `— the entity is ${value}, so this trigger does not fire` };
    }
    return { matches: comparators.every((comparator) => comparator.matches(value)), label: comparators.map((comparator) => comparator.label).join(' and ') };
  }

  private evaluateTrigger(
    name: string,
    trigger: ConfigTrigger,
    overrides: Record<string, Record<string, unknown>> | undefined,
    index: number,
  ): { index: number; kind: AutomationKind; match: boolean; detail: string } {
    const timeTrigger = trigger as ConfigTimeTrigger;
    if (timeTrigger.time !== undefined) {
      const time = String(timeTrigger.time);
      const isSuncalc = (Object.values(ConfigSunCalc) as string[]).includes(time);
      const nextFire = this.nextFireDetail(name);
      const shifted = nextFire?.shift ? `; the clock skips ${nextFire.shift.written} that day, so it fires at ${nextFire.shift.resolved}` : '';
      return {
        index,
        kind: isSuncalc ? 'suncalc' : 'time',
        match: nextFire !== undefined,
        detail: `${isSuncalc ? 'suncalc' : 'daily'} trigger ${time}; next fire ${nextFire?.iso ?? 'not scheduled'}${shifted}`,
      };
    }
    const eventTrigger = trigger as ConfigEventTrigger;
    const entityIds = toArray(eventTrigger.entity).map(String);
    const details: string[] = [];
    let match = entityIds.length > 0;
    for (const entityId of entityIds) {
      const value = this.stateValueOf(entityId, eventTrigger.attribute, overrides);
      const verdict = this.comparatorVerdict(eventTrigger, value);
      details.push(`${entityId}.${eventTrigger.attribute ?? 'state'} = ${JSON.stringify(value === undefined ? null : value)} ${verdict.label}`);
      if (!verdict.matches) match = false;
    }
    return { index, kind: 'event', match, detail: details.join('; ') };
  }

  private evaluateCondition(condition: ConfigCondition, overrides?: Record<string, Record<string, unknown>>, trigger?: ConfigTimeTrigger): { result: boolean; message: string } {
    const timeCondition = condition as ConfigTimeCondition;
    const sunCondition = condition as ConfigSunCondition;
    const entityCondition = condition as ConfigEntityCondition;
    let result = true;
    const messages: string[] = [];
    // A sun condition's `after` is a boolean, and reading it as a clock time made every sun
    // condition false, so the two kinds are told apart before either is read.
    if (sunCondition.sun !== undefined) {
      const evaluation = this.evaluateSunCondition(sunCondition, trigger);
      result = result && evaluation.result;
      messages.push(evaluation.message);
    } else if (timeCondition.after || timeCondition.before || timeCondition.between || timeCondition.weekday) {
      const evaluation = this.evaluateTimeCondition(timeCondition);
      result = result && evaluation.result;
      messages.push(evaluation.message);
    }
    if (entityCondition.entity) {
      const evaluation = this.evaluateEntityCondition(entityCondition, overrides);
      result = result && evaluation.result;
      messages.push(evaluation.message);
    }
    return { result, message: messages.join('; ') };
  }

  private evaluateTimeCondition(condition: ConfigTimeCondition): { result: boolean; message: string } {
    const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const now = new Date();
    const nowSeconds = localClockSeconds(now);
    if (condition.weekday) {
      // The weekday is the calendar day of the instant, as written: with `20:00:00-06:00:00` and
      // `mon`, Monday 00:00-06:00 and Monday 20:00-24:00 run. Every build before 167e3c3 read it this
      // way, and 167e3c3 moved the small hours to the previous day, which silently changed
      // when stored automations run. "The night that began on Monday" cannot be said with
      // conditions: they are a conjunction, so a `mon` condition and a `tue` condition are false at
      // every instant.
      const day = days[now.getDay()];
      if (!condition.weekday.includes(day)) {
        return { result: false, message: `time condition is false for weekday: ${this.stringify(condition.weekday)} since today is ${day}` };
      }
    }
    if (condition.before) {
      const time = parseClockSeconds(condition.before);
      if (time === undefined) {
        return { result: false, message: `config validation error: before #${condition.before}# is not a time, condition is false` };
      }
      if (nowSeconds > time) {
        return { result: false, message: `time condition is false for before: ${condition.before} since now is ${now.toLocaleTimeString()}` };
      }
    }
    if (condition.after) {
      const time = parseClockSeconds(condition.after);
      if (time === undefined) {
        return { result: false, message: `config validation error: after #${condition.after}# is not a time, condition is false` };
      }
      if (nowSeconds < time) {
        return { result: false, message: `time condition is false for after: ${condition.after} since now is ${now.toLocaleTimeString()}` };
      }
    }
    if (condition.between) {
      // Lenient: a definition that loaded with a legacy span runs it the way it always ran.
      const span = parseTimeSpan(condition.between, true);
      if (span === undefined) {
        return { result: false, message: `config validation error: between #${condition.between}# is not a time span, condition is false` };
      }
      if (!spanContains(span, nowSeconds)) {
        return { result: false, message: `time condition is false for between: ${condition.between} since now is ${now.toLocaleTimeString()}` };
      }
    }
    return { result: true, message: `time condition is true for ${this.stringify(condition)}` };
  }

  private evaluateEntityCondition(condition: ConfigEntityCondition, overrides?: Record<string, Record<string, unknown>>): { result: boolean; message: string } {
    if (!condition.entity) {
      return { result: false, message: 'config validation error: condition entity not specified' };
    }
    const entity = this.zigbee.resolveEntity(condition.entity);
    if (!entity) {
      return { result: false, message: `config validation error: entity #${condition.entity}# not found` };
    }
    const attribute = condition.attribute || 'state';
    const value = this.stateValueOf(condition.entity, attribute, overrides);
    // No reading, no satisfied condition. An entity that is offline, and one that does not carry
    // this attribute in its current state (a brightness a dark lamp does not publish), both leave
    // nothing to compare. Before this, `not_equal` on either read as met and ran the rule; the two
    // cases now fail closed and each says which it is, so the record can tell an unavailable entity
    // from an absent attribute from a missing entity.
    if (isUnavailableValue(value)) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}#: it is ${value}, so attribute '${attribute}' could not be read`,
      };
    }
    if (value === undefined) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}#: it does not report attribute '${attribute}' in its current state`,
      };
    }
    if (condition.state !== undefined && value !== condition.state) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' not '${condition.state}'`,
      };
    }
    if (condition.equal !== undefined && value !== condition.equal) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' not equal '${condition.equal}'`,
      };
    }
    if (condition.not_equal !== undefined && value === condition.not_equal) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' equal to the excluded '${condition.not_equal}'`,
      };
    }
    if (condition.below !== undefined && (value as number) >= condition.below) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' not below '${condition.below}'`,
      };
    }
    if (condition.above !== undefined && (value as number) <= condition.above) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' not above '${condition.above}'`,
      };
    }
    return { result: true, message: `event condition is true for entity #${condition.entity}# attribute '${attribute}' is '${value}'` };
  }

  /**
   * Check a time string and return a Date or undefined if error
   *
   * @param timeString
   */
  private matchTimeString(timeString: TimeStringType): Date | undefined {
    return this.clockToday(timeString)?.at;
  }

  /**
   * A clock time on today's local calendar day, resolved across a clock change (see clockInstant).
   *
   * @param timeString `hh:mm:ss`
   * @returns {{ at: Date; skipped: boolean } | undefined} the instant, or undefined when it is not a clock time
   */
  private clockToday(timeString: TimeStringType): { at: Date; skipped: boolean } | undefined {
    const seconds = parseClockSeconds(timeString);
    if (seconds === undefined) return undefined;
    const now = new Date();
    return clockInstant(now.getFullYear(), now.getMonth(), now.getDate(), seconds);
  }

  /**
   * Start a timeout in the first second of tomorrow date.
   * It also reload the suncalc times for the next day.
   * The timeout callback then will start the time triggers for tomorrow and start again a timeout for the next day.
   */
  private startMidnightTimeout(): void {
    // One clock only: reload re-arms it, and a second timer would double every daily reload.
    if (this.midnightTimeout) clearTimeout(this.midnightTimeout);
    const now = new Date();
    // The end of this local calendar day, built from the date and not from the current clock time:
    // when the clock goes back at midnight 23:00 happens twice, a `setHours(23, 59, 59)` on the
    // second pass resolves to the first and lies an hour in the past, and the timer re-armed
    // itself into that hour without ever waiting (objection 3). Local midnight of the next date
    // is one instant in every zone, so the reload runs once per calendar day.
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - 1000;
    this.logger.debug(`[z2auto] Set timeout to reload for time automations`);
    this.midnightTimeout = setTimeout(
      // A throw in the reload used to end the z2m process at midnight (T-40); the guard is inside.
      () => this.nightlyReload(),
      endOfDay - now.getTime() + MIDNIGHT_GRACE_MS,
    );
    this.midnightTimeout.unref();
  }

  /**
   * Watch the host's timezone and wall clock. Every armed timer is a delay worked out against the
   * zone and the clock at the moment it was armed, so a zone change leaves it firing at the old
   * absolute instant and the nightly reload then arms the same local day again. The check is
   * periodic because Node offers no event for either change.
   *
   * What the watch can see, honestly:
   * - A wall clock that jumped (suspend, NTP step, manual set): yes, by comparing the elapsed
   *   wall time with the tick cadence.
   * - A host zone change: only through `/etc/localtime` (read on every tick) or through
   *   `process.env.TZ` changing inside this process. A running Node process does not observe the
   *   host's zone otherwise, and `Intl` and `getTimezoneOffset()` are fixed at start. When the
   *   link changes the watch assigns it to `process.env.TZ`, which is what makes Node and V8 drop
   *   their cached zone. A host that changes its zone some other way (an environment variable of
   *   another process, a copied zoneinfo file instead of a link) needs a restart of zigbee2mqtt.
   */
  private startClockWatch(): void {
    const now = new Date();
    this.watchedLocaltime = this.readLocaltimeZone();
    this.watchedZone = zoneKey(now);
    this.watchedAt = now.getTime();
    this.scheduleClockWatch();
  }

  /**
   * @returns {string | undefined} the IANA zone /etc/localtime points at, or undefined when the host has no such link
   */
  private readLocaltimeZone(): string | undefined {
    try {
      const target = readlinkSync(LOCALTIME_PATH);
      const match = /zoneinfo\/(.+)$/.exec(target);
      return match ? match[1] : undefined;
    } catch {
      return undefined;
    }
  }

  private scheduleClockWatch(): void {
    if (this.clockWatchTimeout) clearTimeout(this.clockWatchTimeout);
    this.clockWatchTimeout = setTimeout(() => {
      // Schedule first: a throw in the check must not end the watch.
      this.scheduleClockWatch();
      this.guard('Clock watch', '', () => this.checkClock());
    }, CLOCK_WATCH_MS);
    this.clockWatchTimeout.unref();
  }

  private checkClock(): void {
    const now = new Date();
    // Make the process adopt a zone change the host made to /etc/localtime; without this Node keeps
    // its cached zone and zoneKey below would never differ.
    const localtime = this.readLocaltimeZone();
    if (localtime !== undefined && localtime !== this.watchedLocaltime) {
      if (this.watchedLocaltime !== undefined) process.env.TZ = localtime;
      this.watchedLocaltime = localtime;
    }
    const zone = zoneKey(now);
    const zoneMoved = zone !== this.watchedZone;
    const jumped = Math.abs(now.getTime() - this.watchedAt - CLOCK_WATCH_MS) > CLOCK_JUMP_MS;
    const previousZone = this.watchedZone;
    const lastSeenAt = this.watchedAt;
    this.watchedZone = zone;
    this.watchedAt = now.getTime();
    if (!zoneMoved && !jumped) return;
    this.logger.info(`[z2auto] Host ${zoneMoved ? `timezone changed (${previousZone} -> ${zone})` : 'clock jumped'}, re-arming time triggers`);
    // A trigger the clock jumped past has no timer that will ever run it: settle it before re-arming.
    this.settleOverdueTriggers(now.getTime());
    // Grace 0: from here only a trigger whose local time is still ahead is armed, and a trigger
    // whose occurrence was already settled is never armed again, so nothing runs twice. A clock
    // carried past midnight also skipped the nightly reload, so today's triggers were never armed:
    // the re-derivation settles those of today that fell between the last tick and now.
    this.reloadTimeAutomations(0, { sinceMs: lastSeenAt, nowMs: now.getTime() });
    this.startMidnightTimeout();
    this.publishState();
    this.announceNoSunToday();
  }

  /**
   * Settle every armed trigger whose time passed while its timer did not run: fire it once, late,
   * when it is less than LATE_FIRE_MS overdue, otherwise record it as missed. Both outcomes are
   * logged at warning level and leave an event, so a skipped trigger is never silent.
   *
   * @param nowMs the instant the watch noticed, in epoch milliseconds
   */
  private settleOverdueTriggers(nowMs: number): void {
    for (const [automation, armed] of [...this.armedFires]) {
      if (armed.dueAt > nowMs) continue;
      const timeout = this.timeTriggerTimeouts.get(automation);
      if (timeout) clearTimeout(timeout);
      this.timeTriggerTimeouts.delete(automation);
      this.armedFires.delete(automation);
      this.settleOccurrence(automation, armed.key, armed.dueAt, nowMs);
    }
  }

  /**
   * Settle one occurrence the clock passed: run it late or record it as missed, and remember that
   * the occurrence has its one outcome.
   *
   * @param automation the automation the trigger belongs to
   * @param key the trigger's time key
   * @param dueAt the instant it was due, in epoch milliseconds
   * @param nowMs the instant the watch noticed, in epoch milliseconds
   */
  private settleOccurrence(automation: TimeAutomation, key: TimeId, dueAt: number, nowMs: number): void {
    const overdueMs = nowMs - dueAt;
    const should = new Date(dueAt).toISOString();
    // The log line names the due time on the engine's own clock. An ISO instant here would be read
    // beside screens that render the host zone, and it is the one sentence a person would use to
    // work out what went wrong.
    const dueClock = formatClockSeconds(localClockSeconds(new Date(dueAt)));
    this.guard(`Overdue time trigger [${automation.name}]`, automation.name, () => {
      this.markSettled(automation, dueAt, key);
      if (overdueMs < LATE_FIRE_MS) {
        const message = `time trigger ${key} should have fired at ${dueClock}, the clock passed it by ${Math.round(overdueMs / 1000)} s; running it late`;
        this.logger.warning(`[z2auto] [${automation.name}] ${message}`);
        this.recordError(automation.name, message, 'late', { time: key, due_at: should, late_ms: overdueMs });
        this.fireTimeTrigger(automation, key, overdueMs);
      } else {
        const message = `time trigger ${key} should have fired at ${dueClock}, the clock passed it by ${Math.round(overdueMs / 60000)} min; skipped as missed`;
        this.logger.warning(`[z2auto] [${automation.name}] ${message}`);
        this.recordError(automation.name, message, 'missed', { time: key, due_at: should });
        this.emitEvent({ at: new Date().toISOString(), name: automation.name, type: 'missed', trigger: { kind: 'time', time: key, due_at: should }, error: message });
      }
    });
  }

  /**
   * Recompute the time automations for the new day and re-arm every time trigger.
   *
   * @param graceMs how far past its time a trigger may be and still fire now, in milliseconds
   * @param settle when set, a trigger of today that fell after `sinceMs` and up to `nowMs` and has no outcome yet is settled (run late or recorded missed)
   * @param settle.sinceMs the last instant the clock was observed before it jumped
   * @param settle.nowMs the instant the watch noticed
   */
  private reloadTimeAutomations(graceMs = MIDNIGHT_GRACE_MS, settle?: { sinceMs: number; nowMs: number }): void {
    this.logger.info(`[z2auto] Run timeout to reload time automations`);

    const newTimeAutomations = {};
    const suncalcs = Object.values(ConfigSunCalc);
    Object.keys(this.timeAutomations).forEach((key) => {
      const timeAutomationArray = this.timeAutomations[key];
      timeAutomationArray.forEach((timeAutomation) => {
        if (suncalcs.includes(timeAutomation.trigger.time as ConfigSunCalc)) {
          // 0 is a real latitude and longitude, not a missing one (FIX-20).
          if (typeof timeAutomation.trigger.latitude !== 'number' || typeof timeAutomation.trigger.longitude !== 'number') return;
          const time = this.sunKeyFor(timeAutomation.name, timeAutomation.trigger as ConfigTimeTrigger);
          timeAutomation.noSunReason = time === NO_SUN_TODAY ? this.sunUnavailableSentence(timeAutomation.trigger as ConfigTimeTrigger) : undefined;
          // this.log.info(`Registering suncalc time automation at time [${time}] for:`, timeAutomation);
          this.logger.info(`[z2auto] Registering suncalc time automation at time [${time}] for: ${this.stringify(timeAutomation)}`);
          if (!newTimeAutomations[time]) newTimeAutomations[time] = [];
          newTimeAutomations[time].push(timeAutomation);
          this.startTimeTriggers(time, timeAutomation, graceMs, settle);
        } else {
          // this.log.info(`Registering normal time automation at time [${key}] for:`, timeAutomation);
          this.logger.info(`[z2auto] Registering normal time automation at time [${key}] for: ${this.stringify(timeAutomation)}`);
          if (!newTimeAutomations[key]) newTimeAutomations[key] = [];
          newTimeAutomations[key].push(timeAutomation);
          this.startTimeTriggers(key, timeAutomation, graceMs, settle);
        }
      });
    });
    this.timeAutomations = newTimeAutomations;
  }

  /**
   * The nightly reload: re-arm every time trigger for the new day, re-arm the clock itself, then
   * publish the retained state once. The sun keys move a little every day, and the state carries
   * the next fire worked out from them, so a state published before the re-arm shows yesterday's.
   */
  private nightlyReload(): void {
    this.guard('Reload of time automations', '', () => this.reloadTimeAutomations());
    // A new day can start or end a polar night, so the feed is told once when the absence begins.
    this.guard('Sun events without a time today', '', () => this.announceNoSunToday());
    this.startMidnightTimeout();
    this.guard('State publication after the reload', '', () => this.publishState(true));
  }

  private occurrenceOf(at: Date, key: TimeId): string {
    return `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()} ${key}`;
  }

  private markSettled(automation: TimeAutomation, dueAt: number, key: TimeId): void {
    this.settledOccurrences.set(automation, this.occurrenceOf(new Date(dueAt), key));
  }

  private fireTimeTrigger(automation: TimeAutomation, key: TimeId, lateMs?: number): void {
    const trigger: Record<string, unknown> = { kind: 'time', time: key };
    if (lateMs !== undefined) trigger.late_ms = lateMs;
    this.emitEvent({ at: new Date().toISOString(), name: automation.name, type: 'triggered', trigger });
    this.runActionsWithConditions(automation, automation.condition, automation.action);
  }

  /**
   * Take the key of TimeAutomations that is a string like hh:mm:ss, convert it in a Date object of today
   * and set the timer if not already passed for today.
   * The timeout callback then will run the automations
   *
   * @param key
   * @param automation
   * @param graceMs how far past its time a trigger may be and still fire now, in milliseconds
   * @param settle see reloadTimeAutomations
   * @param settle.sinceMs the last instant the clock was observed before it jumped
   * @param settle.nowMs the instant the watch noticed
   */
  private startTimeTriggers(key: TimeId, automation: TimeAutomation, graceMs = 0, settle?: { sinceMs: number; nowMs: number }): void {
    const now = new Date();

    // One handle per instance. Registration arms the instance and the constructor and the nightly
    // reload arm it again, so a stale handle must never survive a re-arm (FIX-01).
    const previous = this.timeTriggerTimeouts.get(automation);
    if (previous) clearTimeout(previous);

    this.armedFires.delete(automation);

    if (key === NO_SUN_TODAY) {
      this.logger.debug(`[z2auto] [${automation.name}] has no sun time today, nothing armed`);
      return;
    }
    const timeEvent = this.clockToday(key)?.at;
    if (timeEvent !== undefined) {
      const delta = timeEvent.getTime() - now.getTime();
      // The nightly reload runs just after 00:00:01, so the two earliest times of the day are
      // already a moment past. Inside the grace window they fire now instead of never (FIX-16).
      const due = delta > 0 || (graceMs > 0 && delta >= -graceMs);
      // A clock stepped back lands before a time that already ran today. The occurrence is the
      // local date plus the time key, so it has one outcome and is not armed a second time.
      if (due && this.settledOccurrences.get(automation) === this.occurrenceOf(timeEvent, key)) {
        this.logger.debug(`[z2auto] Timeout at ${timeEvent.toLocaleString()} already ran for [${automation.name}], not armed again`);
        return;
      }
      if (due) {
        this.logger.debug(`[z2auto] Set timeout at ${timeEvent.toLocaleString()} for [${automation.name}]`);
        const dueAt = timeEvent.getTime();
        const timeout = setTimeout(
          () => {
            this.timeTriggerTimeouts.delete(automation);
            this.armedFires.delete(automation);
            this.guard(`Time trigger [${automation.name}]`, automation.name, () => {
              this.logger.debug(`[z2auto] Timeout for [${automation.name}]`);
              this.markSettled(automation, dueAt, key);
              this.fireTimeTrigger(automation, key);
            });
          },
          delta > 0 ? delta : 0,
        );
        timeout.unref();
        // One handle per time trigger: two time triggers of one automation used to share a slot (T-15).
        this.timeTriggerTimeouts.set(automation, timeout);
        this.armedFires.set(automation, { key, dueAt });
      } else if (
        settle &&
        timeEvent.getTime() > settle.sinceMs &&
        timeEvent.getTime() <= settle.nowMs &&
        this.settledOccurrences.get(automation) !== this.occurrenceOf(timeEvent, key)
      ) {
        // Past, never armed, not run: the clock carried us over the time (a suspend across midnight).
        this.settleOccurrence(automation, key, timeEvent.getTime(), settle.nowMs);
      } else {
        this.logger.debug(`[z2auto] Timeout at ${timeEvent.toLocaleString()} is passed for [${automation.name}]`);
      }
    } else {
      this.logger.error(`[z2auto] Timeout config error at ${key} for [${automation.name}]`);
    }
  }

  /**
   * null - return
   * false - return and stop timer
   * true - start the automation
   *
   * @param automation
   * @param configTrigger
   * @param update
   * @param from
   * @param to
   */
  private checkTrigger(automation: EventAutomation, configTrigger: ConfigEventTrigger, update: StateChangeUpdate, from: StateChangeFrom, to: StateChangeTo): boolean | null {
    let trigger;
    let attribute;
    let result;
    let actions;

    // this.log.warning(`[z2auto] Trigger check [${automation.name}] update: ${this.stringify(update)} from: ${this.stringify(from)} to: ${this.stringify(to)}`);

    if (configTrigger.action !== undefined) {
      if (!Object.prototype.hasOwnProperty.call(update, 'action')) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] no 'action' in update for #${configTrigger.entity}#`);
        return null;
      }
      trigger = configTrigger as ConfigActionTrigger;
      actions = toArray(trigger.action);
      result = actions.includes(update.action as ConfigActionType);
      this.logger.debug(`[z2auto] Trigger check [${automation.name}] trigger is ${result} for #${configTrigger.entity}# action(s): ${this.stringify(actions)}`);
      return result;
    } else if (configTrigger.attribute !== undefined) {
      trigger = configTrigger as ConfigAttributeTrigger;
      attribute = trigger.attribute;
      if (!Object.prototype.hasOwnProperty.call(update, attribute) || !Object.prototype.hasOwnProperty.call(to, attribute)) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] no '${attribute}' published for #${configTrigger.entity}#`);
        return null;
      }
      if (from[attribute] === to[attribute]) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] no '${attribute}' change for #${configTrigger.entity}#`);
        return null;
      }
      // An unavailable value is not a reading. Only a trigger that names it explicitly may fire on
      // it: `not_equal` on `unavailable` used to read as met and start the automation. Returning
      // false also cancels a pending `for` timer, since the state is no longer the one it held.
      if (isUnavailableValue(to[attribute]) && !comparatorNamesValue(trigger, to[attribute])) {
        this.logger.debug(
          `[z2auto] Trigger check [${automation.name}] '${attribute}' is ${to[attribute]} for #${configTrigger.entity}#, which is not a reading, so the trigger does not fire`,
        );
        return false;
      }

      // The comparators form one conjunction: the trigger fires when the value enters the set they
      // describe. `above` and `below` on one trigger used to cancel each other out (T-43).
      const comparators: Array<{ label: string; matches: (value: StateChangeType) => boolean }> = [];
      const equalValue = trigger.state !== undefined ? trigger.state : trigger.equal;
      if (equalValue !== undefined) comparators.push({ label: `= ${equalValue}`, matches: (value) => value === equalValue });
      if (trigger.not_equal !== undefined) comparators.push({ label: `!= ${trigger.not_equal}`, matches: (value) => value !== trigger.not_equal });
      if (trigger.above !== undefined) comparators.push({ label: `> ${trigger.above}`, matches: (value) => value > trigger.above });
      if (trigger.below !== undefined) comparators.push({ label: `< ${trigger.below}`, matches: (value) => value < trigger.below });
      if (comparators.length === 0) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] no comparator for #${configTrigger.entity}#`);
        return false;
      }
      const comparatorLabels = comparators.map((comparator) => comparator.label).join(' and ');
      if (!comparators.every((comparator) => comparator.matches(to[attribute]))) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] '${attribute}' does not match ${comparatorLabels} for #${configTrigger.entity}#`);
        return false;
      }
      if (comparators.every((comparator) => comparator.matches(from[attribute]))) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] '${attribute}' already matched ${comparatorLabels} for #${configTrigger.entity}#`);
        return null;
      }
      this.logger.debug(`[z2auto] Trigger check [${automation.name}] trigger ${comparatorLabels} is true for #${configTrigger.entity}# ${attribute} is ${to[attribute]}`);
      return true;
    } else if (configTrigger.state !== undefined) {
      trigger = configTrigger as ConfigStateTrigger;
      attribute = 'state';
      if (!Object.prototype.hasOwnProperty.call(update, attribute) || !Object.prototype.hasOwnProperty.call(to, attribute)) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] no '${attribute}' published for #${configTrigger.entity}#`);
        return null;
      }
      if (from[attribute] === to[attribute]) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] no '${attribute}' change for #${configTrigger.entity}#`);
        return null;
      }
      // Compare the declared list by value, so every listed state fires, and report false when the
      // state moves away so a pending `for` timer is cancelled (T-17).
      const states = toArray(trigger.state as ConfigStateType | ConfigStateType[]);
      if (!states.includes(to[attribute] as ConfigStateType)) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] '${attribute}' is not one of ${this.stringify(states)} for #${configTrigger.entity}#`);
        return false;
      }
      this.logger.debug(`[z2auto] Trigger check [${automation.name}] trigger state ${this.stringify(states)} is true for #${configTrigger.entity}# state is ${to[attribute]}`);
      return true;
    }
    return false;
  }

  private checkCondition(automation: EventAutomation, condition: ConfigCondition): boolean {
    return this.evaluateConditionForRun(automation, condition).result;
  }

  /**
   * Evaluate a condition for a run and keep the sentence saying why it failed, so a run stopped by
   * a condition can record that the entity was unavailable or the attribute was not there.
   *
   * @param automation the automation being run
   * @param condition the condition to evaluate
   * @returns {{result: boolean, message: string}} the verdict and the log line it produced
   */
  private evaluateConditionForRun(automation: EventAutomation, condition: ConfigCondition): { result: boolean; message: string } {
    let timeResult = true;
    let eventResult = true;
    const messages: string[] = [];

    if ((condition as ConfigSunCondition).sun !== undefined) {
      const evaluation = this.evaluateSunCondition(condition as ConfigSunCondition, automation.trigger);
      timeResult = evaluation.result;
      messages.push(evaluation.message);
    } else if (
      (condition as ConfigTimeCondition).after ||
      (condition as ConfigTimeCondition).before ||
      (condition as ConfigTimeCondition).between ||
      (condition as ConfigTimeCondition).weekday
    ) {
      // An unparsable value used to be ignored, so the condition passed (T-18). It fails closed here.
      const evaluation = this.evaluateTimeCondition(condition as ConfigTimeCondition);
      timeResult = evaluation.result;
      messages.push(evaluation.message);
    }
    if ((condition as ConfigEntityCondition).entity) {
      const evaluation = this.evaluateEntityCondition(condition as ConfigEntityCondition);
      eventResult = evaluation.result;
      messages.push(evaluation.message);
    }
    const message = messages.join('; ');
    if (message.length > 0) {
      const level = message.startsWith('config validation error') ? 'error' : 'debug';
      this.logger[level](`[z2auto] Condition check [${automation.name}] ${message}`);
    }
    return { result: timeResult && eventResult, message };
  }

  private runActions(
    automation: EventAutomation,
    actions: ConfigAction[],
    ownerName = automation.name,
    at = new Date().toISOString(),
  ): { executed: Array<Record<string, unknown>>; skipped: SkippedAction[] } {
    const executed: Array<Record<string, unknown>> = [];
    const skipped: SkippedAction[] = [];
    for (const [index, action] of actions.entries()) {
      // A blank list item parses to null, and reading a field off it threw out of the whole run.
      if (!action || typeof action !== 'object') {
        const message = `action[${index}] is not an object, so this action was skipped`;
        this.logger.error(`[z2auto] ${message}`);
        this.recordError(ownerName, message, 'error', undefined, at);
        skipped.push({ index, message });
        continue;
      }
      // Check if action is a webhook and send it. The request is not awaited, so a slow or dead host
      // cannot hold the rest of the run; its failure is reported by the continuation instead, on the
      // same three paths a skipped action uses.
      if (action.webhook !== undefined && action.webhook !== null) {
        const problem = this.startWebhookAction(action, index, ownerName, at);
        if (problem !== undefined) {
          this.logger.error(`[z2auto] ${problem}`);
          this.recordError(ownerName, problem, 'error', undefined, at);
          skipped.push({ index, message: problem });
          continue;
        }
        // The URL and body stay out of the event feed: the webhook id is the credential.
        executed.push({ webhook: 'requested' });
        continue;
      }

      // Check if action is scene and run it. A numeric scene name is a valid YAML scalar and must
      // not fall through to the entity path, where resolveEntity(undefined) throws (T-40). A blank
      // `scene:` key is null and names no scene, so it belongs to the same path as a missing one.
      if (action.scene !== undefined && action.scene !== null) {
        const sceneName = String(action.scene);
        const sceneActions = this.scenes[sceneName];
        // A scene deleted after the definition was written must skip this action, not throw:
        // toArray(undefined) is [undefined], and reading it ended the rest of the action list
        // (FIX-15).
        if (sceneActions === undefined) {
          // The reason names the action the same way the other two skip paths do, so one card in the
          // console can read all three without a second vocabulary.
          const message = `action[${index}] scene #${sceneName}# not found, so this action was skipped`;
          this.logger.error(`[z2auto] ${message}`);
          this.recordError(ownerName, message, 'error', undefined, at);
          skipped.push({ index, message });
          continue;
        }
        this.log.warning(`Executing scene: ${sceneName}`);
        executed.push({ scene: sceneName });
        // A skip inside the scene belongs to the run that asked for it, so the entries it could not
        // send are carried up and listed with the actions of the definition that named the scene.
        skipped.push(...this.runActions({ name: sceneName } as EventAutomation, toArray(sceneActions) as ConfigAction[], ownerName, at).skipped);
        continue;
      }

      // An entry with neither an entity nor a scene names nothing to send. The old path reached
      // resolveEntity(undefined) and printed `#undefined#` into a user-facing sentence, so this one
      // describes the entry as what it is instead.
      if (action.entity === undefined || action.entity === null) {
        const message = `action[${index}] has neither an entity nor a scene, so this action was skipped`;
        this.logger.error(`[z2auto] ${message}`);
        this.recordError(ownerName, message, 'error', undefined, at);
        skipped.push({ index, message });
        continue;
      }

      // Check if action is entity and run it
      const entity = this.zigbee.resolveEntity(action.entity);
      if (!entity) {
        // A device that left zigbee2mqtt after the definition was written is skipped, and the run
        // records which action and why: a manual run that sent nothing is otherwise an unexplained
        // blank, because this path only logged before.
        const message = `action[${index}] #${action.entity}# not found, so this action was skipped`;
        this.logger.error(`[z2auto] ${message}`);
        this.recordError(ownerName, message, 'error', undefined, at);
        skipped.push({ index, message });
        continue;
      }
      // A scene entry reaches here without a payload: scenes.yaml is only logged at load, never
      // refused. `String(undefined)` printed the word `undefined` into the reason, and a blank key
      // was sent to the device as the word `null`.
      if (action.payload === undefined || action.payload === null) {
        const message = `action[${index}] #${action.entity}# has no payload, so this action was skipped`;
        this.logger.error(`[z2auto] Run automation [${automation.name}] ${message}`);
        this.recordError(ownerName, message, 'error', undefined, at);
        skipped.push({ index, message });
        continue;
      }
      let data: ConfigActionPayload;
      // this.log.warn('Payload:', typeof action.payload, action.payload)
      if (typeof action.payload === 'string') {
        if (action.payload === ConfigPayload.TURN_ON) {
          data = { state: ConfigState.ON };
        } else if (action.payload === ConfigPayload.TURN_OFF) {
          data = { state: ConfigState.OFF };
        } else if (action.payload === ConfigPayload.TOGGLE) {
          data = { state: ConfigState.TOGGLE };
        } else {
          // Skip this action only: a `return` here used to drop every later action and the
          // execute_once removal as well (T-19). The reason is recorded so the run can say why it
          // sent nothing.
          const message = `action[${index}] #${action.entity}# has payload #${String(action.payload)}#, which is not turn_on, turn_off, toggle or an object, so this action was skipped`;
          this.logger.error(`[z2auto] Run automation [${automation.name}] ${message}`);
          this.recordError(ownerName, message, 'error', undefined, at);
          skipped.push({ index, message });
          continue;
        }
      } else if (typeof action.payload === 'object') {
        data = action.payload;
      } else {
        const message = `action[${index}] #${action.entity}# has payload #${String(action.payload)}#, which is not turn_on, turn_off, toggle or an object, so this action was skipped`;
        this.logger.error(`[z2auto] Run automation [${automation.name}] ${message}`);
        this.recordError(ownerName, message, 'error', undefined, at);
        skipped.push({ index, message });
        continue;
      }
      if (action.logger === 'info') this.logger.info(`[z2auto] Run automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}#`);
      else if (action.logger === 'warning') this.logger.warning(`[z2auto] Run automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}#`);
      else if (action.logger === 'error') this.logger.error(`[z2auto] Run automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}#`);
      else this.logger.debug(`[z2auto] Run automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}#`);
      // this.mqtt.onMessage(`${this.mqttBaseTopic}/${entity.name}/set`, Buffer.from(this.payloadStringify(data)));
      // This is even faster cause we skip one passage.
      this.eventBus.emitMQTTMessage({
        topic: `${this.mqttBaseTopic}/${entity.name}/set`,
        message: this.payloadStringify(data),
      });
      // A non-numeric value is NaN seconds and Node runs the timer after ~1 ms, so it never
      // schedules: the action runs and only the delayed off is dropped (FIX-17). A scene read from
      // scenes.yaml reaches this path without the save-time check that refuses the value.
      if (action.turn_off_after) {
        if (isDurationInSeconds(action.turn_off_after)) this.startActionTurnOffTimeout(automation, action);
        else this.logger.error(`[z2auto] Turn_off_after #${action.turn_off_after}# for automation [${automation.name}] is not a number of seconds so not scheduling it`);
      }
      executed.push({ entity: action.entity, payload: data });
    } // End for (const action of actions)
    if (automation.execute_once === true) {
      this.removeAutomation(automation);
      this.recordSpent(automation);
    }
    if (automation.name) {
      this.recordRun(automation.name, executed.length > 0 ? 'ran' : 'nothing_to_do', at);
      // Every action the run skipped is carried beside the ones that ran, so the panel can list each
      // of them instead of the one record `last_error` still holds.
      const event: AutomationEventRecord = { at: new Date().toISOString(), name: automation.name, type: 'ran', actions: executed };
      if (skipped.length > 0) event.skipped = skipped;
      this.emitEvent(event);
    }
    return { executed, skipped };
  }

  /**
   * The problem with one webhook action, or undefined when it can be sent.
   * The URL is never echoed: a validation issue is returned over MQTT and kept in the retained load
   * error, so a webhook id in one of these sentences would be a capability leak.
   *
   * @param action the action entry to check
   * @param path how this caller names the entry, e.g. `action[2]` or `entry 2`
   * @returns {string | undefined} the reason it cannot run, or undefined when it can
   */
  private webhookIssue(action: ConfigAction, path: string): string | undefined {
    if (typeof action.webhook !== 'string') return `${path} webhook must be a string URL`;
    let url: URL;
    try {
      url = new URL(action.webhook);
    } catch (_error) {
      return `${path} webhook is not an http or https URL`;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return `${path} webhook is not an http or https URL`;
    if (action.method !== undefined && typeof action.method !== 'string') return `${path} webhook method must be a string`;
    // Zero and negative are not a timeout: the request would abort before it was sent.
    if (action.timeout !== undefined && !(typeof action.timeout === 'number' && Number.isFinite(action.timeout) && action.timeout > 0)) {
      return `${path} webhook timeout #${String(action.timeout)}# is not a positive number of seconds`;
    }
    return undefined;
  }

  /**
   * Send one webhook action and return at once; the run does not wait for the answer.
   * A failure reaches the same three paths a skipped action uses — the log line, this automation's
   * last_error and the error event — because a webhook that fails silently is the defect this action
   * exists to prevent. Only the URL's origin is ever logged: the path carries the webhook id, which
   * is the credential.
   *
   * @param action the action entry, checked by webhookIssue before anything is sent
   * @param index its position in the action list
   * @param ownerName the name the run is recorded under, which a scene run borrows
   * @param at the instant the run started, shared with its other records
   * @returns {string | undefined} why the action was skipped when it could not start, undefined when the request is away
   */
  private startWebhookAction(action: ConfigAction, index: number, ownerName: string, at: string): string | undefined {
    const path = `action[${index}]`;
    const issue = this.webhookIssue(action, path);
    if (issue !== undefined) return `${issue}, so this action was skipped`;
    const url = new URL(action.webhook as string);
    // url.host never contains the userinfo, so a password in the URL cannot reach a log line either.
    const origin = `${url.protocol}//${url.host}`;
    const method = (action.method ?? 'POST').toUpperCase();
    const timeoutSeconds = action.timeout ?? WEBHOOK_DEFAULT_TIMEOUT_S;
    const body = JSON.stringify(action.payload ?? {});
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(WEBHOOK_TIMEOUT_REASON), timeoutSeconds * 1000);
    this.webhookControllers.add(controller);
    // Node's fetch is stable from Node 18 and z2m 2.6.1 declares engines ^20 || ^22 || ^24; the
    // lint rule's default range is what flags it, not the runtime this extension loads in.
    // eslint-disable-next-line n/no-unsupported-features/node-builtins
    let pending: Promise<Response>;
    try {
      // eslint-disable-next-line n/no-unsupported-features/node-builtins
      pending = fetch(url, { method, headers: { 'content-type': 'application/json' }, body, signal: controller.signal });
    } catch (error) {
      // fetch rejects a method that cannot carry a body before it opens a socket.
      clearTimeout(timer);
      this.webhookControllers.delete(controller);
      return `${path} webhook to ${origin} failed: ${this.describeWebhookFailure(error, controller.signal, timeoutSeconds)}, so this action was skipped`;
    }
    pending
      .then(async (response) => {
        if (response.ok) {
          this.logger.debug(`[z2auto] Run automation [${ownerName}] ${path} webhook to ${origin} answered HTTP ${response.status}`);
          return undefined;
        }
        let excerpt = '';
        try {
          // A failing server may echo the request path in its error page, and that path carries the
          // webhook id. Redact before the excerpt is assembled, not only before it is logged.
          excerpt = this.redactWebhookText((await response.text()).replace(/\s+/g, ' ').trim(), url).slice(0, WEBHOOK_BODY_PREFIX);
        } catch (_error) {
          excerpt = '';
        }
        const message = `${path} webhook to ${origin} failed: HTTP ${response.status}${excerpt ? `: ${excerpt}` : ''}`;
        this.reportWebhookFailure(ownerName, this.redactWebhookText(message, url), at);
        return undefined;
      })
      .finally(() => {
        clearTimeout(timer);
        this.webhookControllers.delete(controller);
      })
      .catch((error: unknown) => {
        // Unloading the extension is not a failure of the automation.
        if (controller.signal.reason === WEBHOOK_STOP_REASON) return undefined;
        const message = `${path} webhook to ${origin} failed: ${this.describeWebhookFailure(error, controller.signal, timeoutSeconds)}`;
        this.reportWebhookFailure(ownerName, this.redactWebhookText(message, url), at);
        return undefined;
      });
    return undefined;
  }

  /**
   * Name a webhook failure without quoting anything the remote or the URL wrote.
   *
   * @param error what fetch rejected with
   * @param signal the request's abort signal, which says whether the timeout fired
   * @param timeoutSeconds the timeout this request was given
   * @returns {string} a short failure class for a log line and last_error
   */
  private describeWebhookFailure(error: unknown, signal: AbortSignal, timeoutSeconds: number): string {
    if (signal.reason === WEBHOOK_TIMEOUT_REASON) return `the request timed out after ${timeoutSeconds}s`;
    const cause = error instanceof Error ? (error as { cause?: unknown }).cause : undefined;
    const code = cause && typeof cause === 'object' && typeof (cause as { code?: unknown }).code === 'string' ? (cause as { code: string }).code : '';
    switch (code) {
      case 'ECONNREFUSED':
        return 'the connection was refused';
      case 'ENOTFOUND':
      case 'EAI_AGAIN':
        return 'the host name could not be resolved';
      case 'ETIMEDOUT':
        return 'the request timed out';
      case 'ECONNRESET':
        return 'the connection was reset';
      default:
        return code ? `the request could not be completed (${code})` : 'the request could not be completed';
    }
  }

  /**
   * Take the webhook id out of text a remote server wrote.
   *
   * A failing server may echo the request path in its error page — a 404 page, a proxy error, a
   * framework debug page — and the last path segment is the credential. The path is cut to its
   * first two segments, any absolute URL to this host is replaced by the origin the log already
   * names, and the id itself is replaced wherever it appears alone.
   *
   * @param text the text to redact, as the remote wrote it or as the message assembled it
   * @param url the webhook URL that was called
   * @returns {string} the text with the webhook id removed
   */
  private redactWebhookText(text: string, url: URL): string {
    if (!text) return text;
    const segments = url.pathname.split('/').filter(Boolean);
    const id = segments.length > 0 ? segments[segments.length - 1] : '';
    const shown = segments.slice(0, 2).join('/');
    const cut = shown === '' ? '' : `/${shown}${segments.length > 2 ? '/…' : ''}`;
    const origin = `${url.protocol}//${url.host}`;
    let redacted = text.replace(/https?:\/\/[^\s"'<>]+/gi, (match) => {
      try {
        const parsed = new URL(match);
        // The origin alone is what the log already names; only a URL that carries the webhook path
        // or the id is rewritten, so a message that says `... to http://host:8123 failed` keeps
        // saying exactly that.
        const carriesSecret = match.includes(url.pathname) || (id.length >= 8 && match.includes(id));
        return parsed.host === url.host && carriesSecret ? `${origin}${cut}` : match;
      } catch (_error) {
        return match;
      }
    });
    if (url.pathname.length > 1) redacted = redacted.split(url.pathname).join(cut);
    // A body that names the id without its path still names the credential. Real webhook ids are
    // long random strings, so a short value is left alone rather than mangling ordinary words.
    if (id.length >= 8) redacted = redacted.split(id).join('…');
    return redacted;
  }

  /**
   * Record a webhook failure where every other action failure is recorded: the z2m log, this
   * automation's last_error and the error event.
   *
   * @param ownerName the name the run is recorded under
   * @param message the sentence to log and publish, already free of the URL's path and the body
   * @param at the instant the run started
   */
  private reportWebhookFailure(ownerName: string, message: string, at: string): void {
    this.logger.error(`[z2auto] ${message}`);
    this.recordError(ownerName, message, 'error', undefined, at);
    if (ownerName) this.emitEvent({ at: new Date().toISOString(), name: ownerName, type: 'error', error: message });
  }

  /**
   * Read the file of one-shots that already ran. A file that cannot be read keeps what is in memory:
   * dropping it would arm every spent one-shot again.
   */
  private loadSpentOnce(): void {
    try {
      const stored = readIfExists(joinPath(ONCE_FILE)) as Record<string, SpentOnce> | null;
      this.spentOnce = stored && typeof stored === 'object' ? stored : {};
    } catch (_error) {
      this.logger.error(`[z2auto] Error loading file ${ONCE_FILE}: see stderr for explanation`);
    }
  }

  private writeSpentOnce(): void {
    // A name that is no longer defined, or whose definition changed, holds nothing worth keeping.
    for (const [name, entry] of Object.entries(this.spentOnce)) {
      const definition = this.definitions[name];
      if (!definition || entry.hash !== this.hashOf(definition)) delete this.spentOnce[name];
    }
    writeIfChanged(joinPath(ONCE_FILE), this.spentOnce);
  }

  /**
   * @param name automation name
   * @param definition the definition about to be registered
   * @returns {number[]} the positions of the triggers that already ran, empty when the definition changed since
   */
  private spentTriggersOf(name: string, definition: ConfigAutomations[string]): number[] {
    const entry = this.spentOnce[name];
    return entry && entry.hash === this.hashOf(definition) && Array.isArray(entry.triggers) ? entry.triggers : [];
  }

  /**
   * Remember that one trigger of an execute_once automation ran, so a restart does not run it again.
   * A failed write is reported, never thrown: the actions already ran and the one-shot is spent for
   * this process either way.
   *
   * @param automation the instance that just ran
   */
  private recordSpent(automation: EventAutomation): void {
    const definition = this.definitions[automation.name];
    if (!definition || automation.triggerIndex === undefined) return;
    const hash = this.hashOf(definition);
    const previous = this.spentOnce[automation.name];
    const triggers = previous && previous.hash === hash ? previous.triggers : [];
    if (!triggers.includes(automation.triggerIndex)) triggers.push(automation.triggerIndex);
    this.spentOnce[automation.name] = { hash, triggers, ran_at: new Date().toISOString() };
    try {
      this.writeSpentOnce();
    } catch (error) {
      const message = `could not write ${ONCE_FILE}: ${error instanceof Error ? error.message : String(error)}; this one-shot may run again after a restart`;
      this.logger.error(`[z2auto] [${automation.name}] ${message}`);
      this.recordError(automation.name, message);
    }
  }

  /**
   * Forget that an automation ran, so saving or removing it starts it fresh.
   *
   * @param name automation name
   */
  private clearSpent(name: string): void {
    if (!(name in this.spentOnce)) return;
    delete this.spentOnce[name];
    try {
      this.writeSpentOnce();
    } catch (error) {
      this.logger.error(`[z2auto] could not write ${ONCE_FILE}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * @param name automation name
   * @returns {string | undefined} when the automation ran, when every trigger it has has run and it is execute_once
   */
  private spentAtOf(name: string): string | undefined {
    const definition = this.definitions[name];
    if (!definition || definition.execute_once !== true) return undefined;
    const spent = this.spentTriggersOf(name, definition);
    const count = toArray(definition.trigger ?? []).length;
    return count > 0 && spent.length >= count ? this.spentOnce[name].ran_at : undefined;
  }

  // Remove the automation entry that has execute_once: true. Identity, not name: the caller
  // hands over the very entry it just ran, and removing every entry with that name would also
  // remove the other trigger of a multi-trigger automation (T-47).
  private removeAutomation(automation: EventAutomation): void {
    this.logger.debug(`[z2auto] Uregistering automation [${automation.name}]`);
    Object.keys(this.eventAutomations).forEach((entity) => {
      const index = this.eventAutomations[entity].indexOf(automation);
      if (index !== -1) {
        this.eventAutomations[entity].splice(index, 1);
      }
    });
    Object.keys(this.timeAutomations).forEach((now) => {
      const index = (this.timeAutomations[now] as EventAutomation[]).indexOf(automation);
      if (index !== -1) {
        this.timeAutomations[now].splice(index, 1);
      }
    });
    this.stopTriggerForTimeout(automation);
    this.stopTimeTriggerTimeout(automation as unknown as TimeAutomation);
  }

  // Stop the pending time-trigger timeout of this automation instance
  private stopTimeTriggerTimeout(automation: TimeAutomation): void {
    const timeout = this.timeTriggerTimeouts.get(automation);
    if (timeout) {
      clearTimeout(timeout);
      this.timeTriggerTimeouts.delete(automation);
    }
    this.armedFires.delete(automation);
  }

  // Stop the turn_off_after timeout
  private stopActionTurnOffTimeout(automation: EventAutomation, action: ConfigAction): void {
    const timeout = this.turnOffAfterTimeouts[automation.name + action.entity];
    if (timeout) {
      this.logger.debug(`[z2auto] Stop turn_off_after timeout for automation [${automation.name}]`);
      clearTimeout(timeout);
      delete this.turnOffAfterTimeouts[automation.name + action.entity];
    }
  }

  // Start the turn_off_after timeout
  private startActionTurnOffTimeout(automation: EventAutomation, action: ConfigAction): void {
    this.stopActionTurnOffTimeout(automation, action);
    this.logger.debug(`[z2auto] Start ${action.turn_off_after} seconds turn_off_after timeout for automation [${automation.name}]`);
    const timeout = setTimeout(() => {
      delete this.turnOffAfterTimeouts[automation.name + action.entity];
      // A throw in this timer callback would end the z2m process (T-40).
      this.guard(`Turn_off_after timeout for automation [${automation.name}]`, automation.name, () => {
        const entity = this.zigbee.resolveEntity(action.entity);
        if (!entity) {
          this.logger.error(`[z2auto] Entity #${action.entity}# not found so ignoring this action`);
          this.stopActionTurnOffTimeout(automation, action);
          return;
        }
        const data = action.payload_off ?? { state: ConfigState.OFF };
        if (action.logger === 'info')
          this.logger.info(`[z2auto] Turn_off_after timeout for automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}# `);
        else if (action.logger === 'warning')
          this.logger.warning(`[z2auto] Turn_off_after timeout for automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}# `);
        else if (action.logger === 'error')
          this.logger.error(`[z2auto] Turn_off_after timeout for automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}# `);
        else this.logger.debug(`[z2auto] Turn_off_after timeout for automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}# `);
        this.mqtt.onMessage(`${this.mqttBaseTopic}/${entity.name}/set`, Buffer.from(this.payloadStringify(data)));
      });
    }, action.turn_off_after! * 1000);
    timeout.unref();
    this.turnOffAfterTimeouts[automation.name + action.entity] = timeout;
  }

  private runActionsWithConditions(automation: EventAutomation, conditions: ConfigCondition[], actions: ConfigAction[]): void {
    for (const [index, condition] of conditions.entries()) {
      const evaluation = this.evaluateConditionForRun(automation, condition);
      if (!evaluation.result) {
        // One instant for both records, so the summary the console reads and the event the history
        // panel reads agree on when the trigger was stopped. The reason rides with both, so an
        // unavailable entity or an absent attribute is named rather than left as a bare block.
        const at = new Date().toISOString();
        this.recordBlocked(automation.name, index, evaluation.message, at);
        this.emitEvent({
          at,
          name: automation.name,
          type: 'conditions_failed',
          conditions: [{ index, result: false, detail: this.stringify(condition), reason: evaluation.message }],
        });
        return;
      }
    }
    this.runActions(automation, actions);
  }

  // Stop the trigger_for timeout of this trigger instance
  private stopTriggerForTimeout(automation: EventAutomation): void {
    const timeout = this.triggerForTimeouts.get(automation);
    if (timeout) {
      this.logger.debug(`[z2auto] Stop trigger-for timeout for automation [${automation.name}]`);
      clearTimeout(timeout);
      this.triggerForTimeouts.delete(automation);
      this.pendingFor.delete(automation);
      this.publishState();
    }
  }

  // Start the trigger_for timeout of this trigger instance
  private startTriggerForTimeout(automation: EventAutomation): void {
    if (automation.trigger.for === undefined || automation.trigger.for === 0) {
      this.logger.error(`[z2auto] Start ${automation.trigger.for} seconds trigger-for timeout error for automation [${automation.name}]`);
      return;
    }
    this.logger.debug(`[z2auto] Start ${automation.trigger.for} seconds trigger-for timeout for automation [${automation.name}]`);
    const timeout = setTimeout(() => {
      this.triggerForTimeouts.delete(automation);
      this.pendingFor.delete(automation);
      // A throw in this timer callback would end the z2m process (T-40).
      this.guard(`Trigger-for timeout for automation [${automation.name}]`, automation.name, () => {
        this.logger.debug(`[z2auto] Trigger-for timeout for automation [${automation.name}]`);
        this.runActionsWithConditions(automation, automation.condition, automation.action);
      });
    }, automation.trigger.for * 1000);
    timeout.unref();
    // One handle per trigger: two `for` triggers of one automation used to share a slot (T-44).
    this.triggerForTimeouts.set(automation, timeout);
    // The GUI shows how long a `for` trigger has been holding and when it will fire (T-09/G7).
    const started = new Date();
    this.pendingFor.set(automation, {
      started: started.toISOString(),
      fires_at: new Date(started.getTime() + automation.trigger.for * 1000).toISOString(),
    });
    this.publishState();
  }

  private runAutomationIfMatches(automation: EventAutomation, update: StateChangeUpdate, from: StateChangeFrom, to: StateChangeTo): void {
    const triggerResult = this.checkTrigger(automation, automation.trigger, update, from, to);
    if (triggerResult === false) {
      this.stopTriggerForTimeout(automation);
      return;
    }
    if (triggerResult === null) {
      return;
    }
    const timeout = this.triggerForTimeouts.get(automation);
    if (timeout) {
      this.logger.debug(`[z2auto] Waiting trigger-for timeout for automation [${automation.name}]`);
      return;
    } else {
      this.logger.debug(`[z2auto] Start automation [${automation.name}]`);
    }
    this.emitEvent({ at: new Date().toISOString(), name: automation.name, type: 'triggered', trigger: this.triggerSummary(automation.trigger) });
    if (automation.trigger.for) {
      this.startTriggerForTimeout(automation);
      return;
    }
    this.runActionsWithConditions(automation, automation.condition, automation.action);
  }

  private findAndRun(entityId: EntityId, update: StateChangeUpdate, from: StateChangeFrom, to: StateChangeTo): void {
    const automations = this.eventAutomations[entityId];
    if (!automations) {
      return;
    }
    // Iterate a copy: an execute_once automation removes itself from this array (T-47). One
    // automation that throws must not keep its siblings from seeing the event (T-40).
    for (const automation of [...automations]) {
      this.guard(`Automation [${automation.name}]`, automation.name, () => this.runAutomationIfMatches(automation, update, from, to));
    }
  }

  // Process MQTT messages private message for automations.
  // Publish: topic "zigbee2mqtt-automations/<automation_name>" with raw message "execute"
  // Publish: topic "zigbee2mqtt-scenes/<scene_name>" with raw message "execute"
  private processMessage(message: MQTTMessage) {
    // Requests under <base>/automations/request/<op>. Handled before the execute topics: they are
    // a different namespace and must never be confused with an automation name.
    const requestMatch = message.topic.match(this.requestTopicRegex);
    if (requestMatch) {
      this.handleRequest(requestMatch[1], message.message);
      return;
    }

    const automationsMatch = message.topic.match(this.automationsTopicRegex);
    if (automationsMatch) {
      // README documents this topic for every automation in automations.yaml, so a time or suncalc
      // automation answers here as well: scanning only the event registrations dropped the message
      // without a log or an error (FIX-19).
      const [automation] = this.instancesOf(automationsMatch[1]);
      if (automation) {
        this.logger.info(`[z2auto] MQTT message for [${automationsMatch[1]}]: "${message.message}"`);

        switch (message.message.trim()) {
          case MessagePayload.EXECUTE:
            this.log.warning(`Executing automation "${automation.name}": ${this.stringify(automation.action, true)}`);
            this.guard(`Executing automation [${automation.name}]`, automation.name, () => this.runActions(automation, automation.action));
            break;
        }

        return;
      }
    }

    const scenesMatch = message.topic.match(this.scenesTopicRegex);
    if (scenesMatch) {
      Object.entries(this.scenes).forEach(([key]) => {
        if (key == scenesMatch[1]) {
          this.logger.info(`[Scenes] MQTT message for [${scenesMatch[1]}]: "${message.message}"`);

          switch (message.message.trim()) {
            case MessagePayload.EXECUTE:
              this.log.warning(`Executing scene "${key}": ${this.stringify(this.scenes[key], true)}`);
              this.guard(`Executing scene [${key}]`, key, () => this.runActions({ name: key } as EventAutomation, toArray(this.scenes[key]) as ConfigAction[]));
              break;
          }
        }
      });
    }
  }

  async start() {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    this.eventBus.onStateChange(this, (data: any) => {
      // Look the automation up by device identity: the YAML may spell it as a friendly name or an
      // IEEE address, and a rename must not stop it from matching (T-13).
      this.guard('State change handling', '', () => this.findAndRun(String(data.entity.ID), data.update, data.from, data.to));
    });

    // z2m's subscribe is async. An unawaited rejection ends the process under Node's default
    // unhandled-rejection behaviour, which takes z2m down with it (FIX-22).
    await Promise.all([
      this.mqtt.subscribe(`${this.automationsTopic}/+`),
      this.mqtt.subscribe(`${this.scenesTopic}/+`),
      this.mqtt.subscribe(`${this.mqttBaseTopic}/${this.topicPrefix}/request/+`),
    ]).catch((error: unknown) => {
      this.logger.error(`[z2auto] Could not subscribe to the automation topics: ${error instanceof Error ? error.message : String(error)}`);
    });

    this.eventBus.onMQTTMessage(this, (data: MQTTMessage) => {
      this.guard('MQTT message handling', '', () => this.processMessage(data));
    });

    // z2m republishes `bridge/state` online on every (re)connect. Republishing our retained state
    // there is what makes a broker restart recoverable without a z2m restart (T-08 Q5, T-09/G13).
    // The event is observed rather than subscribed to: z2m drops inbound messages on topics it
    // has published itself (T-08 verdict e).
    this.eventBus.onMQTTMessagePublished(this, (data: { topic: string; payload: string }) => {
      if (data.topic !== `${this.mqttBaseTopic}/bridge/state`) return;
      this.guard('State republish', '', () => {
        if (data.payload.includes('"online"')) this.publishState(true);
      });
    });

    // Publish once now so a GUI that connects before the first change sees the current state.
    this.publishState(true);
    // A sun event that does not happen today leaves the summary without a next fire; say why once,
    // after the first state, so the feed explains it rather than the console showing a blank.
    this.guard('Sun events without a time today', '', () => this.announceNoSunToday());
  }

  async stop() {
    this.logger.debug(`[z2auto] Extension unloading`);
    this.logger.debug(`[z2auto] Clearing ${this.triggerForTimeouts.size + this.timeTriggerTimeouts.size} trigger timeouts`);
    for (const timeout of this.triggerForTimeouts.values()) {
      clearTimeout(timeout);
    }
    this.triggerForTimeouts.clear();
    for (const timeout of this.timeTriggerTimeouts.values()) {
      clearTimeout(timeout);
    }
    this.timeTriggerTimeouts.clear();
    this.armedFires.clear();
    for (const key of Object.keys(this.turnOffAfterTimeouts)) {
      this.logger.debug(`[z2auto] Clearing timeout ${key}`);
      clearTimeout(this.turnOffAfterTimeouts[key]);
      delete this.turnOffAfterTimeouts[key];
    }
    // A webhook request still in flight must not outlive the instance: its continuation would call
    // recordError and emitEvent on a torn-down extension.
    for (const controller of this.webhookControllers) controller.abort(WEBHOOK_STOP_REASON);
    this.webhookControllers.clear();
    clearTimeout(this.midnightTimeout);
    clearTimeout(this.clockWatchTimeout);
    this.clockWatchTimeout = undefined;

    this.logger.debug(`[z2auto] Removing listeners`);
    this.eventBus.removeListeners(this);
    this.logger.debug(`[z2auto] Extension unloaded`);
  }

  private payloadStringify(payload: object): string {
    return this.stringify(payload, false, 255, 255, 35, 220, 159, 1, '"', '"');
  }

  private stringify(
    payload: object,
    enableColors = false,
    colorPayload = 255,
    colorKey = 255,
    colorString = 35,
    colorNumber = 220,
    colorBoolean = 159,
    colorUndefined = 1,
    keyQuote = '',
    stringQuote = "'",
  ): string {
    const clr = (color: number) => {
      return enableColors ? `\x1b[38;5;${color}m` : '';
    };
    const reset = () => {
      return enableColors ? `\x1b[0m` : '';
    };
    if (payload === null || payload === undefined) {
      return `${clr(colorUndefined)}${payload === null ? 'null' : 'undefined'}${reset()}`;
    }
    const isArray = Array.isArray(payload);
    let string = `${reset()}${clr(colorPayload)}` + (isArray ? '[ ' : '{ ');
    Object.entries(payload).forEach(([key, value], index) => {
      if (index > 0) {
        string += ', ';
      }
      let newValue = '';
      newValue = value;
      if (typeof newValue === 'string') {
        newValue = `${clr(colorString)}${stringQuote}${newValue}${stringQuote}${reset()}`;
      }
      if (typeof newValue === 'number') {
        newValue = `${clr(colorNumber)}${newValue}${reset()}`;
      }
      if (typeof newValue === 'boolean') {
        newValue = `${clr(colorBoolean)}${newValue}${reset()}`;
      }
      if (typeof newValue === 'undefined') {
        newValue = `${clr(colorUndefined)}undefined${reset()}`;
      }
      // A YAML key left empty becomes null; recursing into it used to throw in a timer callback (T-40).
      if (newValue === null) {
        newValue = `${clr(colorUndefined)}null${reset()}`;
      }
      if (typeof newValue === 'object') {
        newValue = this.stringify(newValue, enableColors, colorPayload, colorKey, colorString, colorNumber, colorBoolean, colorUndefined, keyQuote, stringQuote);
      }
      // new
      if (isArray) string += `${newValue}`;
      else string += `${clr(colorKey)}${keyQuote}${key}${keyQuote}${reset()}: ${newValue}`;
    });
    return (string += ` ${clr(colorPayload)}` + (isArray ? ']' : '}') + `${reset()}`);
  }
}

/*
FROM HERE IS THE COPY IN TS OF SUNCALC PACKAGE https://www.npmjs.com/package/suncalc
*/

//
// Use https://www.latlong.net/ to get latidute and longitude based on your adress
//

// sun calculations are based on http://aa.quae.nl/en/reken/zonpositie.html formulas

// shortcuts for easier to read formulas
const PI = Math.PI,
  sin = Math.sin,
  cos = Math.cos,
  tan = Math.tan,
  asin = Math.asin,
  atan = Math.atan2,
  acos = Math.acos,
  rad = PI / 180;

// date/time constants and conversions
const dayMs = 1000 * 60 * 60 * 24,
  J1970 = 2440588,
  J2000 = 2451545;
function toJulian(date) {
  return date.valueOf() / dayMs - 0.5 + J1970;
}
function fromJulian(j) {
  return new Date((j + 0.5 - J1970) * dayMs);
}
function toDays(date) {
  return toJulian(date) - J2000;
}

// general calculations for position
const e = rad * 23.4397; // obliquity of the Earth
function rightAscension(l, b) {
  return atan(sin(l) * cos(e) - tan(b) * sin(e), cos(l));
}
function declination(l, b) {
  return asin(sin(b) * cos(e) + cos(b) * sin(e) * sin(l));
}
function azimuth(H, phi, dec) {
  return atan(sin(H), cos(H) * sin(phi) - tan(dec) * cos(phi));
}
function altitude(H, phi, dec) {
  return asin(sin(phi) * sin(dec) + cos(phi) * cos(dec) * cos(H));
}
function siderealTime(d, lw) {
  return rad * (280.16 + 360.9856235 * d) - lw;
}
function astroRefraction(h) {
  if (h < 0)
    // the following formula works for positive altitudes only.
    h = 0; // if h = -0.08901179 a div/0 would occur.
  // formula 16.4 of "Astronomical Algorithms" 2nd edition by Jean Meeus (Willmann-Bell, Richmond) 1998.
  // 1.02 / tan(h + 10.26 / (h + 5.10)) h in degrees, result in arc minutes -> converted to rad:
  return 0.0002967 / Math.tan(h + 0.00312536 / (h + 0.08901179));
}

// general sun calculations
function solarMeanAnomaly(d) {
  return rad * (357.5291 + 0.98560028 * d);
}
function eclipticLongitude(M) {
  const C = rad * (1.9148 * sin(M) + 0.02 * sin(2 * M) + 0.0003 * sin(3 * M)), // equation of center
    P = rad * 102.9372; // perihelion of the Earth
  return M + C + P + PI;
}

function sunCoords(d) {
  const M = solarMeanAnomaly(d),
    L = eclipticLongitude(M);
  return {
    dec: declination(L, 0),
    ra: rightAscension(L, 0),
  };
}

// calculations for sun times
const J0 = 0.0009;
function julianCycle(d, lw) {
  return Math.round(d - J0 - lw / (2 * PI));
}
function approxTransit(Ht, lw, n) {
  return J0 + (Ht + lw) / (2 * PI) + n;
}
function solarTransitJ(ds, M, L) {
  return J2000 + ds + 0.0053 * sin(M) - 0.0069 * sin(2 * L);
}
function hourAngle(h, phi, d) {
  return acos((sin(h) - sin(phi) * sin(d)) / (cos(phi) * cos(d)));
}
function observerAngle(height) {
  return (-2.076 * Math.sqrt(height)) / 60;
}
// returns set time for the given sun altitude
function getSetJ(h, lw, phi, dec, n, M, L) {
  const w = hourAngle(h, phi, dec),
    a = approxTransit(w, lw, n);
  return solarTransitJ(a, M, L);
}

// moon calculations, based on http://aa.quae.nl/en/reken/hemelpositie.html formulas
function moonCoords(d) {
  // geocentric ecliptic coordinates of the moon
  const L = rad * (218.316 + 13.176396 * d), // ecliptic longitude
    M = rad * (134.963 + 13.064993 * d), // mean anomaly
    F = rad * (93.272 + 13.22935 * d), // mean distance
    l = L + rad * 6.289 * sin(M), // longitude
    b = rad * 5.128 * sin(F), // latitude
    dt = 385001 - 20905 * cos(M); // distance to the moon in km

  return {
    ra: rightAscension(l, b),
    dec: declination(l, b),
    dist: dt,
  };
}

function hoursLater(date, h) {
  return new Date(date.valueOf() + (h * dayMs) / 24);
}

class SunCalc {
  // calculates sun position for a given date and latitude/longitude
  // @ts-ignore: Unused method
  private getPosition(date, lat, lng) {
    const lw = rad * -lng,
      phi = rad * lat,
      d = toDays(date),
      c = sunCoords(d),
      H = siderealTime(d, lw) - c.ra;

    return {
      azimuth: azimuth(H, phi, c.dec),
      altitude: altitude(H, phi, c.dec),
    };
  }

  // sun times configuration (angle, morning name, evening name)
  private times = [
    [-0.833, 'sunrise', 'sunset'],
    [-0.3, 'sunriseEnd', 'sunsetStart'],
    [-6, 'dawn', 'dusk'],
    [-12, 'nauticalDawn', 'nauticalDusk'],
    [-18, 'nightEnd', 'night'],
    [6, 'goldenHourEnd', 'goldenHour'],
  ];

  // adds a custom time to the times config
  // @ts-ignore: Unused method
  private addTime(angle, riseName, setName) {
    this.times.push([angle, riseName, setName]);
  }

  // calculates sun times for a given date, latitude/longitude, and, optionally,
  // the observer height (in meters) relative to the horizon
  public getTimes(date, lat, lng, height) {
    height = height || 0;

    const lw = rad * -lng,
      phi = rad * lat,
      dh = observerAngle(height),
      d = toDays(date),
      n = julianCycle(d, lw),
      ds = approxTransit(0, lw, n),
      M = solarMeanAnomaly(ds),
      L = eclipticLongitude(M),
      dec = declination(L, 0),
      Jnoon = solarTransitJ(ds, M, L);
    let i, len, time, h0, Jset, Jrise;
    const result = {
      solarNoon: fromJulian(Jnoon),
      nadir: fromJulian(Jnoon - 0.5),
    };

    for (i = 0, len = this.times.length; i < len; i += 1) {
      time = this.times[i];
      h0 = (time[0] + dh) * rad;
      Jset = getSetJ(h0, lw, phi, dec, n, M, L);
      Jrise = Jnoon - (Jset - Jnoon);
      result[time[1]] = fromJulian(Jrise);
      result[time[2]] = fromJulian(Jset);
    }

    return result;
  }

  private getMoonPosition(date, lat, lng) {
    const lw = rad * -lng,
      phi = rad * lat,
      d = toDays(date),
      c = moonCoords(d),
      H = siderealTime(d, lw) - c.ra;
    let h = altitude(H, phi, c.dec);
    // formula 14.1 of "Astronomical Algorithms" 2nd edition by Jean Meeus (Willmann-Bell, Richmond) 1998.
    const pa = atan(sin(H), tan(phi) * cos(c.dec) - sin(c.dec) * cos(H));
    h = h + astroRefraction(h); // altitude correction for refraction

    return {
      azimuth: azimuth(H, phi, c.dec),
      altitude: h,
      distance: c.dist,
      parallacticAngle: pa,
    };
  }

  // calculations for illumination parameters of the moon,
  // based on http://idlastro.gsfc.nasa.gov/ftp/pro/astro/mphase.pro formulas and
  // Chapter 48 of "Astronomical Algorithms" 2nd edition by Jean Meeus (Willmann-Bell, Richmond) 1998.
  // @ts-ignore: Unused method
  private getMoonIllumination(date) {
    const d = toDays(date || new Date()),
      s = sunCoords(d),
      m = moonCoords(d),
      sdist = 149598000, // distance from Earth to Sun in km
      phi = acos(sin(s.dec) * sin(m.dec) + cos(s.dec) * cos(m.dec) * cos(s.ra - m.ra)),
      inc = atan(sdist * sin(phi), m.dist - sdist * cos(phi)),
      angle = atan(cos(s.dec) * sin(s.ra - m.ra), sin(s.dec) * cos(m.dec) - cos(s.dec) * sin(m.dec) * cos(s.ra - m.ra));

    return {
      fraction: (1 + cos(inc)) / 2,
      phase: 0.5 + (0.5 * inc * (angle < 0 ? -1 : 1)) / Math.PI,
      angle: angle,
    };
  }

  // calculations for moon rise/set times are based on http://www.stargazing.net/kepler/moonrise.html article
  // @ts-ignore: Unused method
  private getMoonTimes(date, lat, lng, inUTC) {
    const t = new Date(date);
    if (inUTC) t.setUTCHours(0, 0, 0, 0);
    else t.setHours(0, 0, 0, 0);
    const hc = 0.133 * rad;
    let h0 = this.getMoonPosition(t, lat, lng).altitude - hc;
    let h1, h2, rise, set, a, b, xe, ye, d, roots, x1, x2, dx;
    // go in 2-hour chunks, each time seeing if a 3-point quadratic curve crosses zero (which means rise or set)
    for (let i = 1; i <= 24; i += 2) {
      h1 = this.getMoonPosition(hoursLater(t, i), lat, lng).altitude - hc;
      h2 = this.getMoonPosition(hoursLater(t, i + 1), lat, lng).altitude - hc;
      a = (h0 + h2) / 2 - h1;
      b = (h2 - h0) / 2;
      xe = -b / (2 * a);
      ye = (a * xe + b) * xe + h1;
      d = b * b - 4 * a * h1;
      roots = 0;

      if (d >= 0) {
        dx = Math.sqrt(d) / (Math.abs(a) * 2);
        x1 = xe - dx;
        x2 = xe + dx;
        if (Math.abs(x1) <= 1) roots++;
        if (Math.abs(x2) <= 1) roots++;
        if (x1 < -1) x1 = x2;
      }

      if (roots === 1) {
        if (h0 < 0) rise = i + x1;
        else set = i + x1;
      } else if (roots === 2) {
        rise = i + (ye < 0 ? x2 : x1);
        set = i + (ye < 0 ? x1 : x2);
      }

      if (rise && set) break;

      h0 = h2;
    }

    const result = {};

    if (rise) result[rise] = hoursLater(t, rise);
    if (set) result[set] = hoursLater(t, set);

    if (!rise && !set) result[ye > 0 ? 'alwaysUp' : 'alwaysDown'] = true;

    return result;
  }
}

export = AutomationsExtension;
