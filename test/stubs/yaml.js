/**
 * @description Stand-in for zigbee2mqtt's dist/util/yaml.js. The test files are JSON, which is
 * valid YAML, so a read of a corrupt file throws exactly as a real YAML parse error would.
 * @file yaml.js
 */

const fs = require('node:fs');

const { parse } = require('yaml');

const state = require('./state');

module.exports = {
  default: {
    /**
     * Read and parse one config file.
     *
     * @param {string} file absolute path
     * @returns {unknown} the parsed document, or null when the file does not exist
     */
    readIfExists(file) {
      state.reads.push(file);
      if (!fs.existsSync(file)) return null;
      // merge: true is what z2m's js-yaml does with `<<`, so a fixture can share defaults.
      return parse(fs.readFileSync(file, 'utf8'), { merge: true });
    },

    /**
     * Write one config file, keeping the extension's "only write when changed" contract.
     *
     * @param {string} file absolute path
     * @param {unknown} document the document to write
     * @returns {boolean} true when the file changed
     */
    writeIfChanged(file, document) {
      const text = `${JSON.stringify(document, null, 2)}\n`;
      const previous = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
      state.writes.push({ file, document });
      if (previous === text) return false;
      fs.writeFileSync(file, text);
      return true;
    },
  },
};
