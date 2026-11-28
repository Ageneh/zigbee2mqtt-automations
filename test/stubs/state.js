/**
 * @description Shared mutable state for the zigbee2mqtt util stubs. The extension resolves the
 * config directory once at load time, so the stubs read this holder at call time instead.
 * @file state.js
 */

module.exports = {
  configDir: '',
  reads: [],
  writes: [],
};
