/**
 * @description Stand-in for zigbee2mqtt's dist/util/data.js. Only `joinPath` is used by the
 * extension, and it must resolve against the directory a test chose.
 * @file data.js
 */

const path = require('node:path');

const state = require('./state');

module.exports = {
  default: {
    /**
     * Join the configured test directory with the requested parts.
     *
     * @param {...string} parts path segments
     * @returns {string} the resolved path
     */
    joinPath: (...parts) => path.join(state.configDir, ...parts),
  },
};
