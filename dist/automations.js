"use strict";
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
/* eslint-disable import/no-duplicates */
const node_buffer_1 = require("node:buffer");
// These packages are defined inside zigbee2mqtt and so they are not available here to import!
// The external extensions are now loaded from a temp directory, we use require to load them from where we know they are
const path = require('node:path');
const utilPath = path.join(require.main?.path, 'dist', 'util');
const joinPath = require(path.join(utilPath, 'data')).default.joinPath;
const readIfExists = require(path.join(utilPath, 'yaml')).default.readIfExists;
function toArray(item) {
    return Array.isArray(item) ? item : [item];
}
// Durations are seconds as a number. A string like "00:00:05" becomes NaN and Node runs the timer
// after 1 ms, so it has to be rejected at load time (T-42).
function isDurationInSeconds(value) {
    return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}
// Run a callback from a timer or a bus listener without letting its throw escape: an uncaught
// exception in a timer callback ends the z2m process (T-40).
function runSafely(logger, what, callback) {
    try {
        callback();
    }
    catch (error) {
        logger.error(`[Automations] ${what} failed: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`);
    }
}
var ConfigSunCalc;
(function (ConfigSunCalc) {
    ConfigSunCalc["SOLAR_NOON"] = "solarNoon";
    ConfigSunCalc["NADIR"] = "nadir";
    ConfigSunCalc["SUNRISE"] = "sunrise";
    ConfigSunCalc["SUNSET"] = "sunset";
    ConfigSunCalc["SUNRISE_END"] = "sunriseEnd";
    ConfigSunCalc["SUNSET_START"] = "sunsetStart";
    ConfigSunCalc["DAWN"] = "dawn";
    ConfigSunCalc["DUSK"] = "dusk";
    ConfigSunCalc["NAUTICAL_DAWN"] = "nauticalDawn";
    ConfigSunCalc["NAUTICAL_DUSK"] = "nauticalDusk";
    ConfigSunCalc["NIGHT_END"] = "nightEnd";
    ConfigSunCalc["NIGHT"] = "night";
    ConfigSunCalc["GOLDEN_HOUR_END"] = "goldenHourEnd";
    ConfigSunCalc["GOLDEN_HOUR"] = "goldenHour";
})(ConfigSunCalc || (ConfigSunCalc = {}));
var ConfigState;
(function (ConfigState) {
    ConfigState["ON"] = "ON";
    ConfigState["OFF"] = "OFF";
    ConfigState["TOGGLE"] = "TOGGLE";
})(ConfigState || (ConfigState = {}));
var ConfigPayload;
(function (ConfigPayload) {
    ConfigPayload["TOGGLE"] = "toggle";
    ConfigPayload["TURN_ON"] = "turn_on";
    ConfigPayload["TURN_OFF"] = "turn_off";
})(ConfigPayload || (ConfigPayload = {}));
var MessagePayload;
(function (MessagePayload) {
    MessagePayload["EXECUTE"] = "execute";
})(MessagePayload || (MessagePayload = {}));
class InternalLogger {
    debug(message, ...args) {
        console.log(`\x1b[46m\x1b[97m[Automations]\x1b[0m \x1b[38;5;247m${message}\x1b[0m`, ...args);
    }
    warning(message, ...args) {
        console.log(`\x1b[46m\x1b[97m[Automations]\x1b[0m \x1b[38;5;220m${message}\x1b[0m`, ...args);
    }
    info(message, ...args) {
        console.log(`\x1b[46m\x1b[97m[Automations]\x1b[0m \x1b[38;5;255m${message}\x1b[0m`, ...args);
    }
    error(message, ...args) {
        console.log(`\x1b[46m\x1b[97m[Automations]\x1b[0m \x1b[38;5;9m${message}\x1b[0m`, ...args);
    }
}
class AutomationsExtension {
    zigbee;
    mqtt;
    state;
    publishEntityState;
    eventBus;
    enableDisableExtension;
    restartCallback;
    addExtension;
    settings;
    logger;
    mqttBaseTopic;
    automationsTopic;
    scenesTopic;
    automationsTopicRegex;
    scenesTopicRegex;
    scenes = {};
    eventAutomations = {};
    timeAutomations = {};
    // One handle per trigger instance: two `for` triggers of the same automation must not share a
    // slot, and a time trigger must not share a slot with an event trigger (T-44, T-15).
    triggerForTimeouts = new Map();
    timeTriggerTimeouts = new Map();
    turnOffAfterTimeouts;
    midnightTimeout;
    log;
    constructor(zigbee, mqtt, state, publishEntityState, eventBus, enableDisableExtension, restartCallback, addExtension, settings, logger) {
        this.zigbee = zigbee;
        this.mqtt = mqtt;
        this.state = state;
        this.publishEntityState = publishEntityState;
        this.eventBus = eventBus;
        this.enableDisableExtension = enableDisableExtension;
        this.restartCallback = restartCallback;
        this.addExtension = addExtension;
        this.settings = settings;
        this.logger = logger;
        this.log = new InternalLogger();
        this.mqttBaseTopic = settings.get().mqtt.base_topic;
        this.turnOffAfterTimeouts = {};
        this.automationsTopic = 'zigbee2mqtt-automations';
        this.scenesTopic = 'zigbee2mqtt-scenes';
        // eslint-disable-next-line no-useless-escape
        this.automationsTopicRegex = new RegExp(`^${this.automationsTopic}\/(.*)`);
        // eslint-disable-next-line no-useless-escape
        this.scenesTopicRegex = new RegExp(`^${this.scenesTopic}\/(.*)`);
        this.logger.info(`[Automations] Loading automation.js`);
        if (!this.parseConfig())
            return;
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
        Object.keys(this.timeAutomations).forEach((key) => {
            const timeAutomationArray = this.timeAutomations[key];
            timeAutomationArray.forEach((timeAutomation) => {
                // this.log.info(`- key: #${key}# automation: ${this.stringify(timeAutomation, true)}`);
                this.startTimeTriggers(key, timeAutomation);
            });
        });
        this.startMidnightTimeout();
        this.logger.info(`[Automations] Automation.js loaded`);
    }
    parseConfig() {
        let configScenes = {};
        try {
            configScenes = readIfExists(joinPath('scenes.yaml')) || {};
            this.scenes = configScenes;
            Object.entries(this.scenes).forEach(([key, configScene]) => {
                const actions = toArray(configScene);
                this.logger.info(`[Scenes] Registering scene [${key}]`);
                for (const action of actions) {
                    if (action.entity) {
                        if (!this.zigbee.resolveEntity(action.entity)) {
                            this.logger.error(`[Scenes] Config validation error for [${key}]: entity #${action.entity}# not found`);
                        }
                        if (!action.payload) {
                            this.logger.error(`[Scenes] Config validation error for [${key}]: entity #${action.entity}# payload not found`);
                        }
                    }
                    else if (action.scene) {
                        this.logger.info(`[Scenes] - scene #${action.scene}#`);
                    }
                }
            });
        }
        catch (_error) {
            this.logger.info(`[Automations] Error loading file scenes.yaml: see stderr for explanation`);
        }
        let configAutomations = {};
        try {
            // configAutomations = (yaml.readIfExists(data.joinPath('automations.yaml')) || {}) as ConfigAutomations;
            configAutomations = (readIfExists(joinPath('automations.yaml')) || {});
        }
        catch (error) {
            this.logger.error(`[Automations] Error loading file automations.yaml: see stderr for explanation`);
            console.log(error);
            return false;
        }
        Object.entries(configAutomations).forEach(([key, configAutomation]) => {
            try {
                this.registerAutomation(key, configAutomation);
            }
            catch (error) {
                // One bad automation must never take the extension, and with it z2m, down (T-41).
                this.logger.error(`[Automations] Config validation error for [${key}]: ${error instanceof Error ? error.message : String(error)}; automation skipped`);
            }
        });
        return true;
    }
    /**
     * Validate and register one automation from automations.yaml.
     * Every config defect is logged and the automation skipped, so a bad entry cannot abort the
     * constructor (T-41) and cannot register an automation that never fires (T-42).
     *
     * @param key automation name
     * @param configAutomation the automation as written in automations.yaml
     */
    registerAutomation(key, configAutomation) {
        if (!configAutomation || typeof configAutomation !== 'object') {
            this.logger.error(`[Automations] Config validation error for [${key}]: automation body is empty`);
            return;
        }
        const actions = toArray(configAutomation.action);
        const conditions = configAutomation.condition ? toArray(configAutomation.condition) : [];
        const triggers = toArray(configAutomation.trigger);
        // Check automation
        if (configAutomation.active === false) {
            this.logger.info(`[Automations] Automation [${key}] not registered since active is false`);
            return;
        }
        if (!configAutomation.trigger) {
            this.logger.error(`[Automations] Config validation error for [${key}]: no triggers defined`);
            return;
        }
        if (!configAutomation.action) {
            this.logger.error(`[Automations] Config validation error for [${key}]: no actions defined`);
            return;
        }
        // Check triggers
        for (const trigger of triggers) {
            if (!trigger || typeof trigger !== 'object') {
                this.logger.error(`[Automations] Config validation error for [${key}]: trigger is empty`);
                return;
            }
            const eventTrigger = trigger;
            if (!trigger.time && !trigger.entity) {
                this.logger.error(`[Automations] Config validation error for [${key}]: trigger entity not defined`);
                return;
            }
            if (!trigger.time && !this.zigbee.resolveEntity(trigger.entity)) {
                this.logger.error(`[Automations] Config validation error for [${key}]: trigger entity #${trigger.entity}# not found`);
                return;
            }
            // A trigger without a criterion never fires: `atribute: occupancy` used to register silently (T-42).
            if (trigger.time === undefined && eventTrigger.action === undefined && eventTrigger.attribute === undefined && eventTrigger.state === undefined) {
                this.logger.error(`[Automations] Config validation error for [${key}]: trigger has none of action, attribute or state`);
                return;
            }
            // A range whose bounds are inverted can never be entered (T-42).
            if (eventTrigger.above !== undefined && eventTrigger.below !== undefined && eventTrigger.above >= eventTrigger.below) {
                this.logger.error(`[Automations] Config validation error for [${key}]: trigger above ${eventTrigger.above} is not below ${eventTrigger.below}`);
                return;
            }
            // A string duration becomes NaN and Node runs the timer after 1 ms (T-42).
            if (eventTrigger.for !== undefined && !isDurationInSeconds(eventTrigger.for)) {
                this.logger.error(`[Automations] Config validation error for [${key}]: trigger for #${eventTrigger.for}# is not a number of seconds`);
                return;
            }
        }
        // Check actions
        for (const action of actions) {
            if (!action || typeof action !== 'object') {
                this.logger.error(`[Automations] Config validation error for [${key}]: action is empty`);
                return;
            }
            if (!action.entity && action.scene === undefined) {
                this.logger.error(`[Automations] Config validation error for [${key}]: action entity or action scene not defined`);
                return;
            }
            if (action.entity && !this.zigbee.resolveEntity(action.entity)) {
                this.logger.error(`[Automations] Config validation error for [${key}]: action entity #${action.entity}# not found`);
                return;
            }
            if (action.entity && !action.payload) {
                this.logger.error(`[Automations] Config validation error for [${key}]: action payload not defined`);
                return;
            }
            if (action.scene !== undefined && !this.scenes[String(action.scene)]) {
                this.logger.error(`[Automations] Config validation error for [${key}]: action scene #${action.scene}# not found`);
                return;
            }
            if (action.turn_off_after !== undefined && !isDurationInSeconds(action.turn_off_after)) {
                this.logger.error(`[Automations] Config validation error for [${key}]: turn_off_after #${action.turn_off_after}# is not a number of seconds`);
                return;
            }
        }
        // Check conditions
        for (const condition of conditions) {
            if (!condition || typeof condition !== 'object') {
                this.logger.error(`[Automations] Config validation error for [${key}]: condition is empty`);
                return;
            }
            if (!condition.entity &&
                !condition.after &&
                !condition.before &&
                !condition.between &&
                !condition.weekday) {
                this.logger.error(`[Automations] Config validation error for [${key}]: condition unknown`);
                return;
            }
            if (condition.entity && !this.zigbee.resolveEntity(condition.entity)) {
                this.logger.error(`[Automations] Config validation error for [${key}]: condition entity #${condition.entity}# not found`);
                return;
            }
            // Time conditions that cannot be parsed used to pass at run time (T-18): reject them here.
            const timeCondition = condition;
            if (timeCondition.after !== undefined && !this.matchTimeString(timeCondition.after)) {
                this.logger.error(`[Automations] Config validation error for [${key}]: condition after #${timeCondition.after}# is not a time`);
                return;
            }
            if (timeCondition.before !== undefined && !this.matchTimeString(timeCondition.before)) {
                this.logger.error(`[Automations] Config validation error for [${key}]: condition before #${timeCondition.before}# is not a time`);
                return;
            }
            if (timeCondition.between !== undefined) {
                if (typeof timeCondition.between !== 'string') {
                    this.logger.error(`[Automations] Config validation error for [${key}]: condition between #${timeCondition.between}# is not a time span`);
                    return;
                }
                const [startTimeStr, endTimeStr] = timeCondition.between.split('-');
                if (!this.matchTimeString(startTimeStr) || !this.matchTimeString(endTimeStr)) {
                    this.logger.error(`[Automations] Config validation error for [${key}]: condition between #${timeCondition.between}# is not a time span`);
                    return;
                }
            }
        }
        for (const trigger of triggers) {
            if (trigger.time !== undefined) {
                const timeTrigger = trigger;
                this.logger.info(`[Automations] Registering time automation [${key}] trigger: ${timeTrigger.time}`);
                const suncalcs = Object.values(ConfigSunCalc);
                if (suncalcs.includes(timeTrigger.time)) {
                    if (!timeTrigger.latitude || !timeTrigger.longitude) {
                        this.logger.error(`[Automations] Config validation error for [${key}]: latitude and longitude are mandatory for ${trigger.time}`);
                        return;
                    }
                    const suncalc = new SunCalc();
                    const times = suncalc.getTimes(new Date(), timeTrigger.latitude, timeTrigger.longitude, timeTrigger.elevation ? timeTrigger.elevation : 0);
                    this.logger.debug(`[Automations] Sunrise at ${times[ConfigSunCalc.SUNRISE].toLocaleTimeString()} sunset at ${times[ConfigSunCalc.SUNSET].toLocaleTimeString()} for latitude:${timeTrigger.latitude} longitude:${timeTrigger.longitude} elevation:${timeTrigger.elevation ? timeTrigger.elevation : 0}`);
                    this.log.debug(`[Automations] For latitude:${timeTrigger.latitude} longitude:${timeTrigger.longitude} elevation:${timeTrigger.elevation ? timeTrigger.elevation : 0} suncalc are:\n`, times);
                    const options = {
                        hour12: false,
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                    };
                    const time = times[trigger.time].toLocaleTimeString('en-GB', options);
                    this.log.debug(`[Automations] Registering time automation [${key}] trigger: ${time}`);
                    if (!this.timeAutomations[time])
                        this.timeAutomations[time] = [];
                    this.timeAutomations[time].push({
                        name: key,
                        execute_once: configAutomation.execute_once,
                        trigger: timeTrigger,
                        action: actions,
                        condition: conditions,
                    });
                }
                else if (this.matchTimeString(timeTrigger.time)) {
                    if (!this.timeAutomations[timeTrigger.time])
                        this.timeAutomations[timeTrigger.time] = [];
                    this.timeAutomations[timeTrigger.time].push({
                        name: key,
                        execute_once: configAutomation.execute_once,
                        trigger: timeTrigger,
                        action: actions,
                        condition: conditions,
                    });
                }
                else {
                    this.logger.error(`[Automations] Config validation error for [${key}]: time syntax error for ${trigger.time}`);
                    return;
                }
            }
            if (trigger.entity !== undefined) {
                const eventTrigger = trigger;
                if (!this.zigbee.resolveEntity(eventTrigger.entity)) {
                    this.logger.error(`[Automations] Config validation error for [${key}]: trigger entity #${eventTrigger.entity}# not found`);
                    return;
                }
                this.logger.info(`[Automations] Registering event automation [${key}] trigger: entity #${eventTrigger.entity}#`);
                const entities = toArray(eventTrigger.entity);
                for (const entity of entities) {
                    const resolvedEntity = this.zigbee.resolveEntity(entity);
                    if (!resolvedEntity) {
                        this.logger.error(`[Automations] Config validation error for [${key}]: trigger entity #${entity}# not found`);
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
     * Check a time string and return a Date or undefined if error
     *
     * @param timeString
     */
    matchTimeString(timeString) {
        if (timeString.length !== 8)
            return undefined;
        const match = timeString.match(/(\d{2}):(\d{2}):(\d{2})/);
        if (match && parseInt(match[1], 10) <= 23 && parseInt(match[2], 10) <= 59 && parseInt(match[3], 10) <= 59) {
            const time = new Date();
            time.setHours(parseInt(match[1], 10));
            time.setMinutes(parseInt(match[2], 10));
            time.setSeconds(parseInt(match[3], 10));
            return time;
        }
        return undefined;
    }
    /**
     * Start a timeout in the first second of tomorrow date.
     * It also reload the suncalc times for the next day.
     * The timeout callback then will start the time triggers for tomorrow and start again a timeout for the next day.
     */
    startMidnightTimeout() {
        const now = new Date();
        const timeEvent = new Date();
        timeEvent.setHours(23);
        timeEvent.setMinutes(59);
        timeEvent.setSeconds(59);
        this.logger.debug(`[Automations] Set timeout to reload for time automations`);
        this.midnightTimeout = setTimeout(() => {
            // A throw here used to end the z2m process at midnight (T-40).
            runSafely(this.logger, 'Reload of time automations', () => this.reloadTimeAutomations());
            this.startMidnightTimeout();
        }, timeEvent.getTime() - now.getTime() + 2000);
        this.midnightTimeout.unref();
    }
    /**
     * Recompute the time automations for the new day and re-arm every time trigger.
     */
    reloadTimeAutomations() {
        this.logger.info(`[Automations] Run timeout to reload time automations`);
        const newTimeAutomations = {};
        const suncalcs = Object.values(ConfigSunCalc);
        Object.keys(this.timeAutomations).forEach((key) => {
            const timeAutomationArray = this.timeAutomations[key];
            timeAutomationArray.forEach((timeAutomation) => {
                if (suncalcs.includes(timeAutomation.trigger.time)) {
                    if (!timeAutomation.trigger.latitude || !timeAutomation.trigger.longitude)
                        return;
                    const suncalc = new SunCalc();
                    const times = suncalc.getTimes(new Date(), timeAutomation.trigger.latitude, timeAutomation.trigger.longitude, timeAutomation.trigger.elevation ?? 0);
                    // this.log.info(`Key:[${key}] For latitude:${timeAutomation.trigger.latitude} longitude:${timeAutomation.trigger.longitude} elevation:${timeAutomation.trigger.elevation ?? 0} suncalcs are:\n`, times);
                    const options = {
                        hour12: false,
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                    };
                    const time = times[timeAutomation.trigger.time].toLocaleTimeString('en-GB', options);
                    // this.log.info(`Registering suncalc time automation at time [${time}] for:`, timeAutomation);
                    this.logger.info(`[Automations] Registering suncalc time automation at time [${time}] for: ${this.stringify(timeAutomation)}`);
                    if (!newTimeAutomations[time])
                        newTimeAutomations[time] = [];
                    newTimeAutomations[time].push(timeAutomation);
                    this.startTimeTriggers(time, timeAutomation);
                }
                else {
                    // this.log.info(`Registering normal time automation at time [${key}] for:`, timeAutomation);
                    this.logger.info(`[Automations] Registering normal time automation at time [${key}] for: ${this.stringify(timeAutomation)}`);
                    if (!newTimeAutomations[key])
                        newTimeAutomations[key] = [];
                    newTimeAutomations[key].push(timeAutomation);
                    this.startTimeTriggers(key, timeAutomation);
                }
            });
        });
        this.timeAutomations = newTimeAutomations;
    }
    /**
     * Take the key of TimeAutomations that is a string like hh:mm:ss, convert it in a Date object of today
     * and set the timer if not already passed for today.
     * The timeout callback then will run the automations
     *
     * @param key
     * @param automation
     */
    startTimeTriggers(key, automation) {
        const now = new Date();
        const timeEvent = this.matchTimeString(key);
        if (timeEvent !== undefined) {
            if (timeEvent.getTime() > now.getTime()) {
                this.logger.debug(`[Automations] Set timeout at ${timeEvent.toLocaleString()} for [${automation.name}]`);
                const timeout = setTimeout(() => {
                    this.timeTriggerTimeouts.delete(automation);
                    runSafely(this.logger, `Time trigger [${automation.name}]`, () => {
                        this.logger.debug(`[Automations] Timeout for [${automation.name}]`);
                        this.runActionsWithConditions(automation, automation.condition, automation.action);
                    });
                }, timeEvent.getTime() - now.getTime());
                timeout.unref();
                // One handle per time trigger: two time triggers of one automation used to share a slot (T-15).
                this.timeTriggerTimeouts.set(automation, timeout);
            }
            else {
                this.logger.debug(`[Automations] Timeout at ${timeEvent.toLocaleString()} is passed for [${automation.name}]`);
            }
        }
        else {
            this.logger.error(`[Automations] Timeout config error at ${key} for [${automation.name}]`);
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
    checkTrigger(automation, configTrigger, update, from, to) {
        let trigger;
        let attribute;
        let result;
        let actions;
        // this.log.warning(`[Automations] Trigger check [${automation.name}] update: ${this.stringify(update)} from: ${this.stringify(from)} to: ${this.stringify(to)}`);
        if (configTrigger.action !== undefined) {
            if (!Object.prototype.hasOwnProperty.call(update, 'action')) {
                this.logger.debug(`[Automations] Trigger check [${automation.name}] no 'action' in update for #${configTrigger.entity}#`);
                return null;
            }
            trigger = configTrigger;
            actions = toArray(trigger.action);
            result = actions.includes(update.action);
            this.logger.debug(`[Automations] Trigger check [${automation.name}] trigger is ${result} for #${configTrigger.entity}# action(s): ${this.stringify(actions)}`);
            return result;
        }
        else if (configTrigger.attribute !== undefined) {
            trigger = configTrigger;
            attribute = trigger.attribute;
            if (!Object.prototype.hasOwnProperty.call(update, attribute) || !Object.prototype.hasOwnProperty.call(to, attribute)) {
                this.logger.debug(`[Automations] Trigger check [${automation.name}] no '${attribute}' published for #${configTrigger.entity}#`);
                return null;
            }
            if (from[attribute] === to[attribute]) {
                this.logger.debug(`[Automations] Trigger check [${automation.name}] no '${attribute}' change for #${configTrigger.entity}#`);
                return null;
            }
            // The comparators form one conjunction: the trigger fires when the value enters the set they
            // describe. `above` and `below` on one trigger used to cancel each other out (T-43).
            const comparators = [];
            const equalValue = trigger.state !== undefined ? trigger.state : trigger.equal;
            if (equalValue !== undefined)
                comparators.push({ label: `= ${equalValue}`, matches: (value) => value === equalValue });
            if (trigger.not_equal !== undefined)
                comparators.push({ label: `!= ${trigger.not_equal}`, matches: (value) => value !== trigger.not_equal });
            if (trigger.above !== undefined)
                comparators.push({ label: `> ${trigger.above}`, matches: (value) => value > trigger.above });
            if (trigger.below !== undefined)
                comparators.push({ label: `< ${trigger.below}`, matches: (value) => value < trigger.below });
            if (comparators.length === 0) {
                this.logger.debug(`[Automations] Trigger check [${automation.name}] no comparator for #${configTrigger.entity}#`);
                return false;
            }
            const comparatorLabels = comparators.map((comparator) => comparator.label).join(' and ');
            if (!comparators.every((comparator) => comparator.matches(to[attribute]))) {
                this.logger.debug(`[Automations] Trigger check [${automation.name}] '${attribute}' does not match ${comparatorLabels} for #${configTrigger.entity}#`);
                return false;
            }
            if (comparators.every((comparator) => comparator.matches(from[attribute]))) {
                this.logger.debug(`[Automations] Trigger check [${automation.name}] '${attribute}' already matched ${comparatorLabels} for #${configTrigger.entity}#`);
                return null;
            }
            this.logger.debug(`[Automations] Trigger check [${automation.name}] trigger ${comparatorLabels} is true for #${configTrigger.entity}# ${attribute} is ${to[attribute]}`);
            return true;
        }
        else if (configTrigger.state !== undefined) {
            trigger = configTrigger;
            attribute = 'state';
            if (!Object.prototype.hasOwnProperty.call(update, attribute) || !Object.prototype.hasOwnProperty.call(to, attribute)) {
                this.logger.debug(`[Automations] Trigger check [${automation.name}] no '${attribute}' published for #${configTrigger.entity}#`);
                return null;
            }
            if (from[attribute] === to[attribute]) {
                this.logger.debug(`[Automations] Trigger check [${automation.name}] no '${attribute}' change for #${configTrigger.entity}#`);
                return null;
            }
            // Compare the declared list by value, so every listed state fires, and report false when the
            // state moves away so a pending `for` timer is cancelled (T-17).
            const states = toArray(trigger.state);
            if (!states.includes(to[attribute])) {
                this.logger.debug(`[Automations] Trigger check [${automation.name}] '${attribute}' is not one of ${this.stringify(states)} for #${configTrigger.entity}#`);
                return false;
            }
            this.logger.debug(`[Automations] Trigger check [${automation.name}] trigger state ${this.stringify(states)} is true for #${configTrigger.entity}# state is ${to[attribute]}`);
            return true;
        }
        return false;
    }
    checkCondition(automation, condition) {
        let timeResult = true;
        let eventResult = true;
        if (condition.after ||
            condition.before ||
            condition.between ||
            condition.weekday) {
            timeResult = this.checkTimeCondition(automation, condition);
        }
        if (condition.entity) {
            eventResult = this.checkEntityCondition(automation, condition);
        }
        return timeResult && eventResult;
    }
    // Return false if condition is false
    checkTimeCondition(automation, condition) {
        // this.logger.info(`[Automations] checkTimeCondition [${automation.name}]: ${this.stringify(condition)}`);
        const days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
        const now = new Date();
        if (condition.weekday && !condition.weekday.includes(days[now.getDay()])) {
            this.logger.debug(`[Automations] Condition check [${automation.name}] time condition is false for weekday: ${this.stringify(condition.weekday)} since today is ${days[now.getDay()]}`);
            return false;
        }
        if (condition.before) {
            const time = this.matchTimeString(condition.before);
            if (time !== undefined) {
                if (now.getTime() > time.getTime()) {
                    this.logger.debug(`[Automations] Condition check [${automation.name}] time condition is false for before: ${condition.before} since now is ${now.toLocaleTimeString()}`);
                    return false;
                }
            }
            else {
                // An unparsable value used to be ignored, so the condition passed (T-18). Fail closed.
                this.logger.error(`[Automations] Condition check [${automation.name}] config validation error: before #${condition.before}# is not a time, condition is false`);
                return false;
            }
        }
        if (condition.after) {
            const time = this.matchTimeString(condition.after);
            if (time !== undefined) {
                if (now.getTime() < time.getTime()) {
                    this.logger.debug(`[Automations] Condition check [${automation.name}] time condition is false for after: ${condition.after} since now is ${now.toLocaleTimeString()}`);
                    return false;
                }
            }
            else {
                this.logger.error(`[Automations] Condition check [${automation.name}] config validation error: after #${condition.after}# is not a time, condition is false`);
                return false;
            }
        }
        if (condition.between) {
            if (typeof condition.between !== 'string') {
                this.logger.error(`[Automations] Condition check [${automation.name}] config validation error: between #${condition.between}# is not a time span, condition is false`);
                return false;
            }
            const [startTimeStr, endTimeStr] = condition.between.split('-');
            const startTime = this.matchTimeString(startTimeStr);
            const endTime = this.matchTimeString(endTimeStr);
            if (startTime !== undefined && endTime !== undefined) {
                // Internal time span: between: 08:00:00-20:00:00
                if (startTime.getTime() < endTime.getTime()) {
                    if (now.getTime() < startTime.getTime() || now.getTime() > endTime.getTime()) {
                        this.logger.debug(`[Automations] Condition check [${automation.name}] time condition is false for between: ${condition.between} since now is ${now.toLocaleTimeString()}`);
                        return false;
                    }
                }
                // External time span: between: 20:00:00-06:00:00
                else if (startTime.getTime() > endTime.getTime()) {
                    if (now.getTime() < startTime.getTime() && now.getTime() > endTime.getTime()) {
                        this.logger.debug(`[Automations] Condition check [${automation.name}] time condition is false for between: ${condition.between} since now is ${now.toLocaleTimeString()}`);
                        return false;
                    }
                }
            }
            else {
                this.logger.error(`[Automations] Condition check [${automation.name}] config validation error: between #${condition.between}# is not a time span, condition is false`);
                return false;
            }
        }
        this.logger.debug(`[Automations] Condition check [${automation.name}] time condition is true for ${this.stringify(condition)}`);
        return true;
    }
    // Return false if condition is false
    checkEntityCondition(automation, condition) {
        if (!condition.entity) {
            this.logger.error(`[Automations] Condition check [${automation.name}] config validation error: condition entity not specified`);
            return false;
        }
        const entity = this.zigbee.resolveEntity(condition.entity);
        if (!entity) {
            this.logger.error(`[Automations] Condition check [${automation.name}] config validation error: entity #${condition.entity}# not found`);
            return false;
        }
        const attribute = condition.attribute || 'state';
        const value = this.state.get(entity)[attribute];
        if (condition.state !== undefined && value !== condition.state) {
            this.logger.debug(`[Automations] Condition check [${automation.name}] event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' not '${condition.state}'`);
            return false;
        }
        // A comparator without `attribute` used to be skipped entirely, so the condition always
        // passed; compare against the default state attribute instead (T-42).
        if (condition.equal !== undefined && value !== condition.equal) {
            this.logger.debug(`[Automations] Condition check [${automation.name}] event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' not equal '${condition.equal}'`);
            return false;
        }
        if (condition.not_equal !== undefined && value === condition.not_equal) {
            this.logger.debug(`[Automations] Condition check [${automation.name}] event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' equal to the excluded '${condition.not_equal}'`);
            return false;
        }
        if (condition.below !== undefined && value >= condition.below) {
            this.logger.debug(`[Automations] Condition check [${automation.name}] event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' not below '${condition.below}'`);
            return false;
        }
        if (condition.above !== undefined && value <= condition.above) {
            this.logger.debug(`[Automations] Condition check [${automation.name}] event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' not above '${condition.above}'`);
            return false;
        }
        this.logger.debug(`[Automations] Condition check [${automation.name}] event condition is true for entity #${condition.entity}# attribute '${attribute}' is '${value}'`);
        return true;
    }
    runActions(automation, actions) {
        for (const action of actions) {
            // Check if action is scene and run it. A numeric scene name is a valid YAML scalar and must
            // not fall through to the entity path, where resolveEntity(undefined) throws (T-40).
            if (action.scene !== undefined) {
                const sceneName = String(action.scene);
                this.log.warning(`Executing scene: ${sceneName}`);
                this.runActions({ name: sceneName }, toArray(this.scenes[sceneName]));
                continue;
            }
            // Check if action is entity and run it
            const entity = this.zigbee.resolveEntity(action.entity);
            if (!entity) {
                this.logger.error(`[Automations] Entity #${action.entity}# not found so ignoring this action`);
                continue;
            }
            let data;
            // this.log.warn('Payload:', typeof action.payload, action.payload)
            if (typeof action.payload === 'string') {
                if (action.payload === ConfigPayload.TURN_ON) {
                    data = { state: ConfigState.ON };
                }
                else if (action.payload === ConfigPayload.TURN_OFF) {
                    data = { state: ConfigState.OFF };
                }
                else if (action.payload === ConfigPayload.TOGGLE) {
                    data = { state: ConfigState.TOGGLE };
                }
                else {
                    // Skip this action only: a `return` here used to drop every later action and the
                    // execute_once removal as well (T-19).
                    this.logger.error(`[Automations] Run automation [${automation.name}] for entity #${action.entity}# error: payload can be turn_on turn_off toggle or an object`);
                    continue;
                }
            }
            else if (typeof action.payload === 'object') {
                data = action.payload;
            }
            else {
                this.logger.error(`[Automations] Run automation [${automation.name}] for entity #${action.entity}# error: payload can be turn_on turn_off toggle or an object`);
                continue;
            }
            if (action.logger === 'info')
                this.logger.info(`[Automations] Run automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}#`);
            else if (action.logger === 'warning')
                this.logger.warning(`[Automations] Run automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}#`);
            else if (action.logger === 'error')
                this.logger.error(`[Automations] Run automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}#`);
            else
                this.logger.debug(`[Automations] Run automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}#`);
            // this.mqtt.onMessage(`${this.mqttBaseTopic}/${entity.name}/set`, Buffer.from(this.payloadStringify(data)));
            // This is even faster cause we skip one passage.
            this.eventBus.emitMQTTMessage({
                topic: `${this.mqttBaseTopic}/${entity.name}/set`,
                message: this.payloadStringify(data),
            });
            if (action.turn_off_after) {
                this.startActionTurnOffTimeout(automation, action);
            }
        } // End for (const action of actions)
        if (automation.execute_once === true) {
            this.removeAutomation(automation);
        }
    }
    // Remove the automation entry that has execute_once: true. Identity, not name: the caller
    // hands over the very entry it just ran, and removing every entry with that name would also
    // remove the other trigger of a multi-trigger automation (T-47).
    removeAutomation(automation) {
        this.logger.debug(`[Automations] Uregistering automation [${automation.name}]`);
        Object.keys(this.eventAutomations).forEach((entity) => {
            const index = this.eventAutomations[entity].indexOf(automation);
            if (index !== -1) {
                this.eventAutomations[entity].splice(index, 1);
            }
        });
        Object.keys(this.timeAutomations).forEach((now) => {
            const index = this.timeAutomations[now].indexOf(automation);
            if (index !== -1) {
                this.timeAutomations[now].splice(index, 1);
            }
        });
        this.stopTriggerForTimeout(automation);
        this.stopTimeTriggerTimeout(automation);
    }
    // Stop the pending time-trigger timeout of this automation instance
    stopTimeTriggerTimeout(automation) {
        const timeout = this.timeTriggerTimeouts.get(automation);
        if (timeout) {
            clearTimeout(timeout);
            this.timeTriggerTimeouts.delete(automation);
        }
    }
    // Stop the turn_off_after timeout
    stopActionTurnOffTimeout(automation, action) {
        const timeout = this.turnOffAfterTimeouts[automation.name + action.entity];
        if (timeout) {
            this.logger.debug(`[Automations] Stop turn_off_after timeout for automation [${automation.name}]`);
            clearTimeout(timeout);
            delete this.turnOffAfterTimeouts[automation.name + action.entity];
        }
    }
    // Start the turn_off_after timeout
    startActionTurnOffTimeout(automation, action) {
        this.stopActionTurnOffTimeout(automation, action);
        this.logger.debug(`[Automations] Start ${action.turn_off_after} seconds turn_off_after timeout for automation [${automation.name}]`);
        const timeout = setTimeout(() => {
            delete this.turnOffAfterTimeouts[automation.name + action.entity];
            // A throw in this timer callback would end the z2m process (T-40).
            runSafely(this.logger, `Turn_off_after timeout for automation [${automation.name}]`, () => {
                const entity = this.zigbee.resolveEntity(action.entity);
                if (!entity) {
                    this.logger.error(`[Automations] Entity #${action.entity}# not found so ignoring this action`);
                    this.stopActionTurnOffTimeout(automation, action);
                    return;
                }
                const data = action.payload_off ?? { state: ConfigState.OFF };
                if (action.logger === 'info')
                    this.logger.info(`[Automations] Turn_off_after timeout for automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}# `);
                else if (action.logger === 'warning')
                    this.logger.warning(`[Automations] Turn_off_after timeout for automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}# `);
                else if (action.logger === 'error')
                    this.logger.error(`[Automations] Turn_off_after timeout for automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}# `);
                else
                    this.logger.debug(`[Automations] Turn_off_after timeout for automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}# `);
                this.mqtt.onMessage(`${this.mqttBaseTopic}/${entity.name}/set`, node_buffer_1.Buffer.from(this.payloadStringify(data)));
            });
        }, action.turn_off_after * 1000);
        timeout.unref();
        this.turnOffAfterTimeouts[automation.name + action.entity] = timeout;
    }
    runActionsWithConditions(automation, conditions, actions) {
        for (const condition of conditions) {
            // this.log.warning(`runActionsWithConditions: conditon: ${this.stringify(condition)}`);
            if (!this.checkCondition(automation, condition)) {
                return;
            }
        }
        this.runActions(automation, actions);
    }
    // Stop the trigger_for timeout of this trigger instance
    stopTriggerForTimeout(automation) {
        const timeout = this.triggerForTimeouts.get(automation.trigger);
        if (timeout) {
            this.logger.debug(`[Automations] Stop trigger-for timeout for automation [${automation.name}]`);
            clearTimeout(timeout);
            this.triggerForTimeouts.delete(automation.trigger);
        }
    }
    // Start the trigger_for timeout of this trigger instance
    startTriggerForTimeout(automation) {
        if (automation.trigger.for === undefined || automation.trigger.for === 0) {
            this.logger.error(`[Automations] Start ${automation.trigger.for} seconds trigger-for timeout error for automation [${automation.name}]`);
            return;
        }
        this.logger.debug(`[Automations] Start ${automation.trigger.for} seconds trigger-for timeout for automation [${automation.name}]`);
        const timeout = setTimeout(() => {
            this.triggerForTimeouts.delete(automation.trigger);
            // A throw in this timer callback would end the z2m process (T-40).
            runSafely(this.logger, `Trigger-for timeout for automation [${automation.name}]`, () => {
                this.logger.debug(`[Automations] Trigger-for timeout for automation [${automation.name}]`);
                this.runActionsWithConditions(automation, automation.condition, automation.action);
            });
        }, automation.trigger.for * 1000);
        timeout.unref();
        // One handle per trigger: two `for` triggers of one automation used to share a slot (T-44).
        this.triggerForTimeouts.set(automation.trigger, timeout);
    }
    runAutomationIfMatches(automation, update, from, to) {
        const triggerResult = this.checkTrigger(automation, automation.trigger, update, from, to);
        if (triggerResult === false) {
            this.stopTriggerForTimeout(automation);
            return;
        }
        if (triggerResult === null) {
            return;
        }
        const timeout = this.triggerForTimeouts.get(automation.trigger);
        if (timeout) {
            this.logger.debug(`[Automations] Waiting trigger-for timeout for automation [${automation.name}]`);
            return;
        }
        else {
            this.logger.debug(`[Automations] Start automation [${automation.name}]`);
        }
        if (automation.trigger.for) {
            this.startTriggerForTimeout(automation);
            return;
        }
        this.runActionsWithConditions(automation, automation.condition, automation.action);
    }
    findAndRun(entityId, update, from, to) {
        const automations = this.eventAutomations[entityId];
        if (!automations) {
            return;
        }
        // Iterate a copy: an execute_once automation removes itself from this array (T-47). One
        // automation that throws must not keep its siblings from seeing the event (T-40).
        for (const automation of [...automations]) {
            runSafely(this.logger, `Automation [${automation.name}]`, () => this.runAutomationIfMatches(automation, update, from, to));
        }
    }
    // Process MQTT messages private message for automations.
    // Publish: topic "zigbee2mqtt-automations/<automation_name>" with raw message "execute"
    // Publish: topic "zigbee2mqtt-scenes/<scene_name>" with raw message "execute"
    processMessage(message) {
        const automationsMatch = message.topic.match(this.automationsTopicRegex);
        if (automationsMatch) {
            for (const automations of Object.values(this.eventAutomations)) {
                for (const automation of automations) {
                    if (automation.name == automationsMatch[1]) {
                        this.logger.info(`[Automations] MQTT message for [${automationsMatch[1]}]: "${message.message}"`);
                        switch (message.message.trim()) {
                            case MessagePayload.EXECUTE:
                                this.log.warning(`Executing automation "${automation.name}": ${this.stringify(automation.action, true)}`);
                                runSafely(this.logger, `Executing automation [${automation.name}]`, () => this.runActions(automation, automation.action));
                                break;
                        }
                        return;
                    }
                }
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
                            runSafely(this.logger, `Executing scene [${key}]`, () => this.runActions({ name: key }, toArray(this.scenes[key])));
                            break;
                    }
                }
            });
        }
    }
    async start() {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        this.eventBus.onStateChange(this, (data) => {
            // Look the automation up by device identity: the YAML may spell it as a friendly name or an
            // IEEE address, and a rename must not stop it from matching (T-13).
            runSafely(this.logger, 'State change handling', () => this.findAndRun(String(data.entity.ID), data.update, data.from, data.to));
        });
        this.mqtt.subscribe(`${this.automationsTopic}/+`);
        this.mqtt.subscribe(`${this.scenesTopic}/+`);
        this.eventBus.onMQTTMessage(this, (data) => {
            runSafely(this.logger, 'MQTT message handling', () => this.processMessage(data));
        });
    }
    async stop() {
        this.logger.debug(`[Automations] Extension unloading`);
        this.logger.debug(`[Automations] Clearing ${this.triggerForTimeouts.size + this.timeTriggerTimeouts.size} trigger timeouts`);
        for (const timeout of this.triggerForTimeouts.values()) {
            clearTimeout(timeout);
        }
        this.triggerForTimeouts.clear();
        for (const timeout of this.timeTriggerTimeouts.values()) {
            clearTimeout(timeout);
        }
        this.timeTriggerTimeouts.clear();
        for (const key of Object.keys(this.turnOffAfterTimeouts)) {
            this.logger.debug(`[Automations] Clearing timeout ${key}`);
            clearTimeout(this.turnOffAfterTimeouts[key]);
            delete this.turnOffAfterTimeouts[key];
        }
        clearTimeout(this.midnightTimeout);
        this.logger.debug(`[Automations] Removing listeners`);
        this.eventBus.removeListeners(this);
        this.logger.debug(`[Automations] Extension unloaded`);
    }
    payloadStringify(payload) {
        return this.stringify(payload, false, 255, 255, 35, 220, 159, 1, '"', '"');
    }
    stringify(payload, enableColors = false, colorPayload = 255, colorKey = 255, colorString = 35, colorNumber = 220, colorBoolean = 159, colorUndefined = 1, keyQuote = '', stringQuote = "'") {
        const clr = (color) => {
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
            if (isArray)
                string += `${newValue}`;
            else
                string += `${clr(colorKey)}${keyQuote}${key}${keyQuote}${reset()}: ${newValue}`;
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
const PI = Math.PI, sin = Math.sin, cos = Math.cos, tan = Math.tan, asin = Math.asin, atan = Math.atan2, acos = Math.acos, rad = PI / 180;
// date/time constants and conversions
const dayMs = 1000 * 60 * 60 * 24, J1970 = 2440588, J2000 = 2451545;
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
    const M = solarMeanAnomaly(d), L = eclipticLongitude(M);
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
    const w = hourAngle(h, phi, dec), a = approxTransit(w, lw, n);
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
    getPosition(date, lat, lng) {
        const lw = rad * -lng, phi = rad * lat, d = toDays(date), c = sunCoords(d), H = siderealTime(d, lw) - c.ra;
        return {
            azimuth: azimuth(H, phi, c.dec),
            altitude: altitude(H, phi, c.dec),
        };
    }
    // sun times configuration (angle, morning name, evening name)
    times = [
        [-0.833, 'sunrise', 'sunset'],
        [-0.3, 'sunriseEnd', 'sunsetStart'],
        [-6, 'dawn', 'dusk'],
        [-12, 'nauticalDawn', 'nauticalDusk'],
        [-18, 'nightEnd', 'night'],
        [6, 'goldenHourEnd', 'goldenHour'],
    ];
    // adds a custom time to the times config
    // @ts-ignore: Unused method
    addTime(angle, riseName, setName) {
        this.times.push([angle, riseName, setName]);
    }
    // calculates sun times for a given date, latitude/longitude, and, optionally,
    // the observer height (in meters) relative to the horizon
    getTimes(date, lat, lng, height) {
        height = height || 0;
        const lw = rad * -lng, phi = rad * lat, dh = observerAngle(height), d = toDays(date), n = julianCycle(d, lw), ds = approxTransit(0, lw, n), M = solarMeanAnomaly(ds), L = eclipticLongitude(M), dec = declination(L, 0), Jnoon = solarTransitJ(ds, M, L);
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
    getMoonPosition(date, lat, lng) {
        const lw = rad * -lng, phi = rad * lat, d = toDays(date), c = moonCoords(d), H = siderealTime(d, lw) - c.ra;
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
    getMoonIllumination(date) {
        const d = toDays(date || new Date()), s = sunCoords(d), m = moonCoords(d), sdist = 149598000, // distance from Earth to Sun in km
        phi = acos(sin(s.dec) * sin(m.dec) + cos(s.dec) * cos(m.dec) * cos(s.ra - m.ra)), inc = atan(sdist * sin(phi), m.dist - sdist * cos(phi)), angle = atan(cos(s.dec) * sin(s.ra - m.ra), sin(s.dec) * cos(m.dec) - cos(s.dec) * sin(m.dec) * cos(s.ra - m.ra));
        return {
            fraction: (1 + cos(inc)) / 2,
            phase: 0.5 + (0.5 * inc * (angle < 0 ? -1 : 1)) / Math.PI,
            angle: angle,
        };
    }
    // calculations for moon rise/set times are based on http://www.stargazing.net/kepler/moonrise.html article
    // @ts-ignore: Unused method
    getMoonTimes(date, lat, lng, inUTC) {
        const t = new Date(date);
        if (inUTC)
            t.setUTCHours(0, 0, 0, 0);
        else
            t.setHours(0, 0, 0, 0);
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
                if (Math.abs(x1) <= 1)
                    roots++;
                if (Math.abs(x2) <= 1)
                    roots++;
                if (x1 < -1)
                    x1 = x2;
            }
            if (roots === 1) {
                if (h0 < 0)
                    rise = i + x1;
                else
                    set = i + x1;
            }
            else if (roots === 2) {
                rise = i + (ye < 0 ? x2 : x1);
                set = i + (ye < 0 ? x1 : x2);
            }
            if (rise && set)
                break;
            h0 = h2;
        }
        const result = {};
        if (rise)
            result[rise] = hoursLater(t, rise);
        if (set)
            result[set] = hoursLater(t, set);
        if (!rise && !set)
            result[ye > 0 ? 'alwaysUp' : 'alwaysDown'] = true;
        return result;
    }
}
module.exports = AutomationsExtension;
