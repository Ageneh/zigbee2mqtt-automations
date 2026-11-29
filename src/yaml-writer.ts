/**
 * @description Write a config file back without destroying what the person wrote around the
 * values. z2m's own writeIfChanged parses with js-yaml and dumps the plain object, so every
 * comment, blank line, quoting choice and YAML anchor is gone after one save. This writer keeps
 * the file as text, parses it with the yaml Document API and changes only the leaves that differ,
 * so the rest of the file comes back byte for byte.
 * @file yaml-writer.ts
 * @license Apache-2.0
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import { Document, parseDocument } from 'yaml';

/**
 * @param {unknown} value any parsed value
 * @returns {boolean} true for a mapping-like plain object, false for arrays and scalars
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Apply `after` onto the document node at `path`, touching only the leaves that differ. A node
 * whose shape changes (a mapping becoming a list, a scalar becoming a mapping) is replaced whole,
 * because there is no leaf-by-leaf way to express that.
 *
 * @param {Document} doc the document being edited
 * @param {(string | number)[]} path path of the node inside the document
 * @param {unknown} before the value the node holds now
 * @param {unknown} after the value it must hold
 */
function applyDiff(doc: Document, path: (string | number)[], before: unknown, after: unknown): void {
  if (isDeepStrictEqual(before, after)) return;
  if (isPlainObject(before) && isPlainObject(after)) {
    for (const key of Object.keys(before)) {
      if (!Object.prototype.hasOwnProperty.call(after, key)) doc.deleteIn([...path, key]);
    }
    for (const key of Object.keys(after)) {
      applyDiff(doc, [...path, key], before[key], after[key]);
    }
    return;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const common = Math.min(before.length, after.length);
    for (let index = 0; index < common; index++) applyDiff(doc, [...path, index], before[index], after[index]);
    for (let index = before.length - 1; index >= after.length; index--) doc.deleteIn([...path, index]);
    for (let index = common; index < after.length; index++) doc.addIn(path, after[index]);
    return;
  }
  doc.setIn(path, after);
}

/**
 * Write `next` to `file`, keeping the file's comments, blank lines, quoting and anchors, and
 * writing nothing when the document is already what the file holds.
 *
 * @param {string} file absolute path of the config file
 * @param {Record<string, unknown>} next the whole document the caller wants on disk
 * @returns {boolean} true when the file was written, false when it already matched
 */
export function writePreservingYaml(file: string, next: Record<string, unknown>): boolean {
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  // merge: true resolves `<<` the way z2m's js-yaml does, so a shared-defaults block compares
  // equal to the definition the extension holds instead of reading as a literal `<<` key.
  const doc = text.trim() ? parseDocument(text, { merge: true }) : new Document();
  if (doc.errors.length > 0) throw doc.errors[0];
  const before = (doc.toJS() ?? {}) as Record<string, unknown>;
  if (isDeepStrictEqual(before, next)) return false;
  applyDiff(doc, [], before, next);
  writeFileSync(file, doc.toString());
  return true;
}
