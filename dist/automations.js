/* Bundled with yaml@2.9.0 (ISC, zero dependencies, 34 KB gzipped): a console write must keep the file's comments. */
"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __commonJS = (cb, mod) => function __require() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e2) {
    throw mod = 0, e2;
  }
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// node_modules/yaml/dist/nodes/identity.js
var require_identity = __commonJS({
  "node_modules/yaml/dist/nodes/identity.js"(exports2) {
    "use strict";
    var ALIAS = /* @__PURE__ */ Symbol.for("yaml.alias");
    var DOC = /* @__PURE__ */ Symbol.for("yaml.document");
    var MAP = /* @__PURE__ */ Symbol.for("yaml.map");
    var PAIR = /* @__PURE__ */ Symbol.for("yaml.pair");
    var SCALAR = /* @__PURE__ */ Symbol.for("yaml.scalar");
    var SEQ = /* @__PURE__ */ Symbol.for("yaml.seq");
    var NODE_TYPE = /* @__PURE__ */ Symbol.for("yaml.node.type");
    var isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
    var isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
    var isMap = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
    var isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
    var isScalar = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
    var isSeq = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
    function isCollection(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case MAP:
          case SEQ:
            return true;
        }
      return false;
    }
    function isNode(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case ALIAS:
          case MAP:
          case SCALAR:
          case SEQ:
            return true;
        }
      return false;
    }
    var hasAnchor = (node) => (isScalar(node) || isCollection(node)) && !!node.anchor;
    exports2.ALIAS = ALIAS;
    exports2.DOC = DOC;
    exports2.MAP = MAP;
    exports2.NODE_TYPE = NODE_TYPE;
    exports2.PAIR = PAIR;
    exports2.SCALAR = SCALAR;
    exports2.SEQ = SEQ;
    exports2.hasAnchor = hasAnchor;
    exports2.isAlias = isAlias;
    exports2.isCollection = isCollection;
    exports2.isDocument = isDocument;
    exports2.isMap = isMap;
    exports2.isNode = isNode;
    exports2.isPair = isPair;
    exports2.isScalar = isScalar;
    exports2.isSeq = isSeq;
  }
});

// node_modules/yaml/dist/visit.js
var require_visit = __commonJS({
  "node_modules/yaml/dist/visit.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove node");
    function visit(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        visit_(null, node, visitor_, Object.freeze([]));
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    function visit_(key, node, visitor, path2) {
      const ctrl = callVisitor(key, node, visitor, path2);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path2, ctrl);
        return visit_(key, ctrl, visitor, path2);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path2 = Object.freeze(path2.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = visit_(i, node.items[i], visitor, path2);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path2 = Object.freeze(path2.concat(node));
          const ck = visit_("key", node.key, visitor, path2);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = visit_("value", node.value, visitor, path2);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    async function visitAsync(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        await visitAsync_(null, node, visitor_, Object.freeze([]));
    }
    visitAsync.BREAK = BREAK;
    visitAsync.SKIP = SKIP;
    visitAsync.REMOVE = REMOVE;
    async function visitAsync_(key, node, visitor, path2) {
      const ctrl = await callVisitor(key, node, visitor, path2);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path2, ctrl);
        return visitAsync_(key, ctrl, visitor, path2);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path2 = Object.freeze(path2.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = await visitAsync_(i, node.items[i], visitor, path2);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path2 = Object.freeze(path2.concat(node));
          const ck = await visitAsync_("key", node.key, visitor, path2);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = await visitAsync_("value", node.value, visitor, path2);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    function initVisitor(visitor) {
      if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
        return Object.assign({
          Alias: visitor.Node,
          Map: visitor.Node,
          Scalar: visitor.Node,
          Seq: visitor.Node
        }, visitor.Value && {
          Map: visitor.Value,
          Scalar: visitor.Value,
          Seq: visitor.Value
        }, visitor.Collection && {
          Map: visitor.Collection,
          Seq: visitor.Collection
        }, visitor);
      }
      return visitor;
    }
    function callVisitor(key, node, visitor, path2) {
      if (typeof visitor === "function")
        return visitor(key, node, path2);
      if (identity.isMap(node))
        return visitor.Map?.(key, node, path2);
      if (identity.isSeq(node))
        return visitor.Seq?.(key, node, path2);
      if (identity.isPair(node))
        return visitor.Pair?.(key, node, path2);
      if (identity.isScalar(node))
        return visitor.Scalar?.(key, node, path2);
      if (identity.isAlias(node))
        return visitor.Alias?.(key, node, path2);
      return void 0;
    }
    function replaceNode(key, path2, node) {
      const parent = path2[path2.length - 1];
      if (identity.isCollection(parent)) {
        parent.items[key] = node;
      } else if (identity.isPair(parent)) {
        if (key === "key")
          parent.key = node;
        else
          parent.value = node;
      } else if (identity.isDocument(parent)) {
        parent.contents = node;
      } else {
        const pt = identity.isAlias(parent) ? "alias" : "scalar";
        throw new Error(`Cannot replace node with ${pt} parent`);
      }
    }
    exports2.visit = visit;
    exports2.visitAsync = visitAsync;
  }
});

// node_modules/yaml/dist/doc/directives.js
var require_directives = __commonJS({
  "node_modules/yaml/dist/doc/directives.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    var escapeChars = {
      "!": "%21",
      ",": "%2C",
      "[": "%5B",
      "]": "%5D",
      "{": "%7B",
      "}": "%7D"
    };
    var escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
    var Directives = class _Directives {
      constructor(yaml, tags) {
        this.docStart = null;
        this.docEnd = false;
        this.yaml = Object.assign({}, _Directives.defaultYaml, yaml);
        this.tags = Object.assign({}, _Directives.defaultTags, tags);
      }
      clone() {
        const copy = new _Directives(this.yaml, this.tags);
        copy.docStart = this.docStart;
        return copy;
      }
      /**
       * During parsing, get a Directives instance for the current document and
       * update the stream state according to the current version's spec.
       */
      atDocument() {
        const res = new _Directives(this.yaml, this.tags);
        switch (this.yaml.version) {
          case "1.1":
            this.atNextDocument = true;
            break;
          case "1.2":
            this.atNextDocument = false;
            this.yaml = {
              explicit: _Directives.defaultYaml.explicit,
              version: "1.2"
            };
            this.tags = Object.assign({}, _Directives.defaultTags);
            break;
        }
        return res;
      }
      /**
       * @param onError - May be called even if the action was successful
       * @returns `true` on success
       */
      add(line, onError) {
        if (this.atNextDocument) {
          this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
          this.tags = Object.assign({}, _Directives.defaultTags);
          this.atNextDocument = false;
        }
        const parts = line.trim().split(/[ \t]+/);
        const name = parts.shift();
        switch (name) {
          case "%TAG": {
            if (parts.length !== 2) {
              onError(0, "%TAG directive should contain exactly two parts");
              if (parts.length < 2)
                return false;
            }
            const [handle, prefix] = parts;
            this.tags[handle] = prefix;
            return true;
          }
          case "%YAML": {
            this.yaml.explicit = true;
            if (parts.length !== 1) {
              onError(0, "%YAML directive should contain exactly one part");
              return false;
            }
            const [version] = parts;
            if (version === "1.1" || version === "1.2") {
              this.yaml.version = version;
              return true;
            } else {
              const isValid = /^\d+\.\d+$/.test(version);
              onError(6, `Unsupported YAML version ${version}`, isValid);
              return false;
            }
          }
          default:
            onError(0, `Unknown directive ${name}`, true);
            return false;
        }
      }
      /**
       * Resolves a tag, matching handles to those defined in %TAG directives.
       *
       * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
       *   `'!local'` tag, or `null` if unresolvable.
       */
      tagName(source, onError) {
        if (source === "!")
          return "!";
        if (source[0] !== "!") {
          onError(`Not a valid tag: ${source}`);
          return null;
        }
        if (source[1] === "<") {
          const verbatim = source.slice(2, -1);
          if (verbatim === "!" || verbatim === "!!") {
            onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
            return null;
          }
          if (source[source.length - 1] !== ">")
            onError("Verbatim tags must end with a >");
          return verbatim;
        }
        const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
        if (!suffix)
          onError(`The ${source} tag has no suffix`);
        const prefix = this.tags[handle];
        if (prefix) {
          try {
            return prefix + decodeURIComponent(suffix);
          } catch (error) {
            onError(String(error));
            return null;
          }
        }
        if (handle === "!")
          return source;
        onError(`Could not resolve tag: ${source}`);
        return null;
      }
      /**
       * Given a fully resolved tag, returns its printable string form,
       * taking into account current tag prefixes and defaults.
       */
      tagString(tag) {
        for (const [handle, prefix] of Object.entries(this.tags)) {
          if (tag.startsWith(prefix))
            return handle + escapeTagName(tag.substring(prefix.length));
        }
        return tag[0] === "!" ? tag : `!<${tag}>`;
      }
      toString(doc) {
        const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
        const tagEntries = Object.entries(this.tags);
        let tagNames;
        if (doc && tagEntries.length > 0 && identity.isNode(doc.contents)) {
          const tags = {};
          visit.visit(doc.contents, (_key, node) => {
            if (identity.isNode(node) && node.tag)
              tags[node.tag] = true;
          });
          tagNames = Object.keys(tags);
        } else
          tagNames = [];
        for (const [handle, prefix] of tagEntries) {
          if (handle === "!!" && prefix === "tag:yaml.org,2002:")
            continue;
          if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
            lines.push(`%TAG ${handle} ${prefix}`);
        }
        return lines.join("\n");
      }
    };
    Directives.defaultYaml = { explicit: false, version: "1.2" };
    Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };
    exports2.Directives = Directives;
  }
});

// node_modules/yaml/dist/doc/anchors.js
var require_anchors = __commonJS({
  "node_modules/yaml/dist/doc/anchors.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    function anchorIsValid(anchor) {
      if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
        const sa = JSON.stringify(anchor);
        const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
        throw new Error(msg);
      }
      return true;
    }
    function anchorNames(root) {
      const anchors = /* @__PURE__ */ new Set();
      visit.visit(root, {
        Value(_key, node) {
          if (node.anchor)
            anchors.add(node.anchor);
        }
      });
      return anchors;
    }
    function findNewAnchor(prefix, exclude) {
      for (let i = 1; true; ++i) {
        const name = `${prefix}${i}`;
        if (!exclude.has(name))
          return name;
      }
    }
    function createNodeAnchors(doc, prefix) {
      const aliasObjects = [];
      const sourceObjects = /* @__PURE__ */ new Map();
      let prevAnchors = null;
      return {
        onAnchor: (source) => {
          aliasObjects.push(source);
          prevAnchors ?? (prevAnchors = anchorNames(doc));
          const anchor = findNewAnchor(prefix, prevAnchors);
          prevAnchors.add(anchor);
          return anchor;
        },
        /**
         * With circular references, the source node is only resolved after all
         * of its child nodes are. This is why anchors are set only after all of
         * the nodes have been created.
         */
        setAnchors: () => {
          for (const source of aliasObjects) {
            const ref = sourceObjects.get(source);
            if (typeof ref === "object" && ref.anchor && (identity.isScalar(ref.node) || identity.isCollection(ref.node))) {
              ref.node.anchor = ref.anchor;
            } else {
              const error = new Error("Failed to resolve repeated object (this should not happen)");
              error.source = source;
              throw error;
            }
          }
        },
        sourceObjects
      };
    }
    exports2.anchorIsValid = anchorIsValid;
    exports2.anchorNames = anchorNames;
    exports2.createNodeAnchors = createNodeAnchors;
    exports2.findNewAnchor = findNewAnchor;
  }
});

// node_modules/yaml/dist/doc/applyReviver.js
var require_applyReviver = __commonJS({
  "node_modules/yaml/dist/doc/applyReviver.js"(exports2) {
    "use strict";
    function applyReviver(reviver, obj, key, val) {
      if (val && typeof val === "object") {
        if (Array.isArray(val)) {
          for (let i = 0, len = val.length; i < len; ++i) {
            const v0 = val[i];
            const v1 = applyReviver(reviver, val, String(i), v0);
            if (v1 === void 0)
              delete val[i];
            else if (v1 !== v0)
              val[i] = v1;
          }
        } else if (val instanceof Map) {
          for (const k of Array.from(val.keys())) {
            const v0 = val.get(k);
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              val.delete(k);
            else if (v1 !== v0)
              val.set(k, v1);
          }
        } else if (val instanceof Set) {
          for (const v0 of Array.from(val)) {
            const v1 = applyReviver(reviver, val, v0, v0);
            if (v1 === void 0)
              val.delete(v0);
            else if (v1 !== v0) {
              val.delete(v0);
              val.add(v1);
            }
          }
        } else {
          for (const [k, v0] of Object.entries(val)) {
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              delete val[k];
            else if (v1 !== v0)
              val[k] = v1;
          }
        }
      }
      return reviver.call(obj, key, val);
    }
    exports2.applyReviver = applyReviver;
  }
});

// node_modules/yaml/dist/nodes/toJS.js
var require_toJS = __commonJS({
  "node_modules/yaml/dist/nodes/toJS.js"(exports2) {
    "use strict";
    var identity = require_identity();
    function toJS(value, arg, ctx) {
      if (Array.isArray(value))
        return value.map((v, i) => toJS(v, String(i), ctx));
      if (value && typeof value.toJSON === "function") {
        if (!ctx || !identity.hasAnchor(value))
          return value.toJSON(arg, ctx);
        const data = { aliasCount: 0, count: 1, res: void 0 };
        ctx.anchors.set(value, data);
        ctx.onCreate = (res2) => {
          data.res = res2;
          delete ctx.onCreate;
        };
        const res = value.toJSON(arg, ctx);
        if (ctx.onCreate)
          ctx.onCreate(res);
        return res;
      }
      if (typeof value === "bigint" && !ctx?.keep)
        return Number(value);
      return value;
    }
    exports2.toJS = toJS;
  }
});

// node_modules/yaml/dist/nodes/Node.js
var require_Node = __commonJS({
  "node_modules/yaml/dist/nodes/Node.js"(exports2) {
    "use strict";
    var applyReviver = require_applyReviver();
    var identity = require_identity();
    var toJS = require_toJS();
    var NodeBase = class {
      constructor(type) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: type });
      }
      /** Create a copy of this node.  */
      clone() {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** A plain JavaScript representation of this node. */
      toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        if (!identity.isDocument(doc))
          throw new TypeError("A document argument is required");
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc,
          keep: true,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this, "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
    };
    exports2.NodeBase = NodeBase;
  }
});

// node_modules/yaml/dist/nodes/Alias.js
var require_Alias = __commonJS({
  "node_modules/yaml/dist/nodes/Alias.js"(exports2) {
    "use strict";
    var anchors = require_anchors();
    var visit = require_visit();
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var Alias = class extends Node.NodeBase {
      constructor(source) {
        super(identity.ALIAS);
        this.source = source;
        Object.defineProperty(this, "tag", {
          set() {
            throw new Error("Alias nodes cannot have tags");
          }
        });
      }
      /**
       * Resolve the value of this alias within `doc`, finding the last
       * instance of the `source` anchor before this node.
       */
      resolve(doc, ctx) {
        if (ctx?.maxAliasCount === 0)
          throw new ReferenceError("Alias resolution is disabled");
        let nodes;
        if (ctx?.aliasResolveCache) {
          nodes = ctx.aliasResolveCache;
        } else {
          nodes = [];
          visit.visit(doc, {
            Node: (_key, node) => {
              if (identity.isAlias(node) || identity.hasAnchor(node))
                nodes.push(node);
            }
          });
          if (ctx)
            ctx.aliasResolveCache = nodes;
        }
        let found = void 0;
        for (const node of nodes) {
          if (node === this)
            break;
          if (node.anchor === this.source)
            found = node;
        }
        return found;
      }
      toJSON(_arg, ctx) {
        if (!ctx)
          return { source: this.source };
        const { anchors: anchors2, doc, maxAliasCount } = ctx;
        const source = this.resolve(doc, ctx);
        if (!source) {
          const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
          throw new ReferenceError(msg);
        }
        let data = anchors2.get(source);
        if (!data) {
          toJS.toJS(source, null, ctx);
          data = anchors2.get(source);
        }
        if (data?.res === void 0) {
          const msg = "This should not happen: Alias anchor was not resolved?";
          throw new ReferenceError(msg);
        }
        if (maxAliasCount >= 0) {
          data.count += 1;
          if (data.aliasCount === 0)
            data.aliasCount = getAliasCount(doc, source, anchors2);
          if (data.count * data.aliasCount > maxAliasCount) {
            const msg = "Excessive alias count indicates a resource exhaustion attack";
            throw new ReferenceError(msg);
          }
        }
        return data.res;
      }
      toString(ctx, _onComment, _onChompKeep) {
        const src = `*${this.source}`;
        if (ctx) {
          anchors.anchorIsValid(this.source);
          if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
            const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
            throw new Error(msg);
          }
          if (ctx.implicitKey)
            return `${src} `;
        }
        return src;
      }
    };
    function getAliasCount(doc, node, anchors2) {
      if (identity.isAlias(node)) {
        const source = node.resolve(doc);
        const anchor = anchors2 && source && anchors2.get(source);
        return anchor ? anchor.count * anchor.aliasCount : 0;
      } else if (identity.isCollection(node)) {
        let count = 0;
        for (const item of node.items) {
          const c = getAliasCount(doc, item, anchors2);
          if (c > count)
            count = c;
        }
        return count;
      } else if (identity.isPair(node)) {
        const kc = getAliasCount(doc, node.key, anchors2);
        const vc = getAliasCount(doc, node.value, anchors2);
        return Math.max(kc, vc);
      }
      return 1;
    }
    exports2.Alias = Alias;
  }
});

// node_modules/yaml/dist/nodes/Scalar.js
var require_Scalar = __commonJS({
  "node_modules/yaml/dist/nodes/Scalar.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
    var Scalar = class extends Node.NodeBase {
      constructor(value) {
        super(identity.SCALAR);
        this.value = value;
      }
      toJSON(arg, ctx) {
        return ctx?.keep ? this.value : toJS.toJS(this.value, arg, ctx);
      }
      toString() {
        return String(this.value);
      }
    };
    Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
    Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
    Scalar.PLAIN = "PLAIN";
    Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
    Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";
    exports2.Scalar = Scalar;
    exports2.isScalarValue = isScalarValue;
  }
});

// node_modules/yaml/dist/doc/createNode.js
var require_createNode = __commonJS({
  "node_modules/yaml/dist/doc/createNode.js"(exports2) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var defaultTagPrefix = "tag:yaml.org,2002:";
    function findTagObject(value, tagName, tags) {
      if (tagName) {
        const match = tags.filter((t) => t.tag === tagName);
        const tagObj = match.find((t) => !t.format) ?? match[0];
        if (!tagObj)
          throw new Error(`Tag ${tagName} not found`);
        return tagObj;
      }
      return tags.find((t) => t.identify?.(value) && !t.format);
    }
    function createNode(value, tagName, ctx) {
      if (identity.isDocument(value))
        value = value.contents;
      if (identity.isNode(value))
        return value;
      if (identity.isPair(value)) {
        const map = ctx.schema[identity.MAP].createNode?.(ctx.schema, null, ctx);
        map.items.push(value);
        return map;
      }
      if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
        value = value.valueOf();
      }
      const { aliasDuplicateObjects, onAnchor, onTagObj, schema, sourceObjects } = ctx;
      let ref = void 0;
      if (aliasDuplicateObjects && value && typeof value === "object") {
        ref = sourceObjects.get(value);
        if (ref) {
          ref.anchor ?? (ref.anchor = onAnchor(value));
          return new Alias.Alias(ref.anchor);
        } else {
          ref = { anchor: null, node: null };
          sourceObjects.set(value, ref);
        }
      }
      if (tagName?.startsWith("!!"))
        tagName = defaultTagPrefix + tagName.slice(2);
      let tagObj = findTagObject(value, tagName, schema.tags);
      if (!tagObj) {
        if (value && typeof value.toJSON === "function") {
          value = value.toJSON();
        }
        if (!value || typeof value !== "object") {
          const node2 = new Scalar.Scalar(value);
          if (ref)
            ref.node = node2;
          return node2;
        }
        tagObj = value instanceof Map ? schema[identity.MAP] : Symbol.iterator in Object(value) ? schema[identity.SEQ] : schema[identity.MAP];
      }
      if (onTagObj) {
        onTagObj(tagObj);
        delete ctx.onTagObj;
      }
      const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar.Scalar(value);
      if (tagName)
        node.tag = tagName;
      else if (!tagObj.default)
        node.tag = tagObj.tag;
      if (ref)
        ref.node = node;
      return node;
    }
    exports2.createNode = createNode;
  }
});

// node_modules/yaml/dist/nodes/Collection.js
var require_Collection = __commonJS({
  "node_modules/yaml/dist/nodes/Collection.js"(exports2) {
    "use strict";
    var createNode = require_createNode();
    var identity = require_identity();
    var Node = require_Node();
    function collectionFromPath(schema, path2, value) {
      let v = value;
      for (let i = path2.length - 1; i >= 0; --i) {
        const k = path2[i];
        if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
          const a = [];
          a[k] = v;
          v = a;
        } else {
          v = /* @__PURE__ */ new Map([[k, v]]);
        }
      }
      return createNode.createNode(v, void 0, {
        aliasDuplicateObjects: false,
        keepUndefined: false,
        onAnchor: () => {
          throw new Error("This should not happen, please report a bug.");
        },
        schema,
        sourceObjects: /* @__PURE__ */ new Map()
      });
    }
    var isEmptyPath = (path2) => path2 == null || typeof path2 === "object" && !!path2[Symbol.iterator]().next().done;
    var Collection = class extends Node.NodeBase {
      constructor(type, schema) {
        super(type);
        Object.defineProperty(this, "schema", {
          value: schema,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }
      /**
       * Create a copy of this collection.
       *
       * @param schema - If defined, overwrites the original's schema
       */
      clone(schema) {
        const copy = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (schema)
          copy.schema = schema;
        copy.items = copy.items.map((it) => identity.isNode(it) || identity.isPair(it) ? it.clone(schema) : it);
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /**
       * Adds a value to the collection. For `!!map` and `!!omap` the value must
       * be a Pair instance or a `{ key, value }` object, which may not have a key
       * that already exists in the map.
       */
      addIn(path2, value) {
        if (isEmptyPath(path2))
          this.add(value);
        else {
          const [key, ...rest] = path2;
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.addIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
      /**
       * Removes a value from the collection.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path2) {
        const [key, ...rest] = path2;
        if (rest.length === 0)
          return this.delete(key);
        const node = this.get(key, true);
        if (identity.isCollection(node))
          return node.deleteIn(rest);
        else
          throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path2, keepScalar) {
        const [key, ...rest] = path2;
        const node = this.get(key, true);
        if (rest.length === 0)
          return !keepScalar && identity.isScalar(node) ? node.value : node;
        else
          return identity.isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
      }
      hasAllNullValues(allowScalar) {
        return this.items.every((node) => {
          if (!identity.isPair(node))
            return false;
          const n = node.value;
          return n == null || allowScalar && identity.isScalar(n) && n.value == null && !n.commentBefore && !n.comment && !n.tag;
        });
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       */
      hasIn(path2) {
        const [key, ...rest] = path2;
        if (rest.length === 0)
          return this.has(key);
        const node = this.get(key, true);
        return identity.isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path2, value) {
        const [key, ...rest] = path2;
        if (rest.length === 0) {
          this.set(key, value);
        } else {
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.setIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
    };
    exports2.Collection = Collection;
    exports2.collectionFromPath = collectionFromPath;
    exports2.isEmptyPath = isEmptyPath;
  }
});

// node_modules/yaml/dist/stringify/stringifyComment.js
var require_stringifyComment = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyComment.js"(exports2) {
    "use strict";
    var stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
    function indentComment(comment, indent) {
      if (/^\n+$/.test(comment))
        return comment.substring(1);
      return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
    }
    var lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;
    exports2.indentComment = indentComment;
    exports2.lineComment = lineComment;
    exports2.stringifyComment = stringifyComment;
  }
});

// node_modules/yaml/dist/stringify/foldFlowLines.js
var require_foldFlowLines = __commonJS({
  "node_modules/yaml/dist/stringify/foldFlowLines.js"(exports2) {
    "use strict";
    var FOLD_FLOW = "flow";
    var FOLD_BLOCK = "block";
    var FOLD_QUOTED = "quoted";
    function foldFlowLines(text, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
      if (!lineWidth || lineWidth < 0)
        return text;
      if (lineWidth < minContentWidth)
        minContentWidth = 0;
      const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
      if (text.length <= endStep)
        return text;
      const folds = [];
      const escapedFolds = {};
      let end = lineWidth - indent.length;
      if (typeof indentAtStart === "number") {
        if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
          folds.push(0);
        else
          end = lineWidth - indentAtStart;
      }
      let split = void 0;
      let prev = void 0;
      let overflow = false;
      let i = -1;
      let escStart = -1;
      let escEnd = -1;
      if (mode === FOLD_BLOCK) {
        i = consumeMoreIndentedLines(text, i, indent.length);
        if (i !== -1)
          end = i + endStep;
      }
      for (let ch; ch = text[i += 1]; ) {
        if (mode === FOLD_QUOTED && ch === "\\") {
          escStart = i;
          switch (text[i + 1]) {
            case "x":
              i += 3;
              break;
            case "u":
              i += 5;
              break;
            case "U":
              i += 9;
              break;
            default:
              i += 1;
          }
          escEnd = i;
        }
        if (ch === "\n") {
          if (mode === FOLD_BLOCK)
            i = consumeMoreIndentedLines(text, i, indent.length);
          end = i + indent.length + endStep;
          split = void 0;
        } else {
          if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
            const next = text[i + 1];
            if (next && next !== " " && next !== "\n" && next !== "	")
              split = i;
          }
          if (i >= end) {
            if (split) {
              folds.push(split);
              end = split + endStep;
              split = void 0;
            } else if (mode === FOLD_QUOTED) {
              while (prev === " " || prev === "	") {
                prev = ch;
                ch = text[i += 1];
                overflow = true;
              }
              const j = i > escEnd + 1 ? i - 2 : escStart - 1;
              if (escapedFolds[j])
                return text;
              folds.push(j);
              escapedFolds[j] = true;
              end = j + endStep;
              split = void 0;
            } else {
              overflow = true;
            }
          }
        }
        prev = ch;
      }
      if (overflow && onOverflow)
        onOverflow();
      if (folds.length === 0)
        return text;
      if (onFold)
        onFold();
      let res = text.slice(0, folds[0]);
      for (let i2 = 0; i2 < folds.length; ++i2) {
        const fold = folds[i2];
        const end2 = folds[i2 + 1] || text.length;
        if (fold === 0)
          res = `
${indent}${text.slice(0, end2)}`;
        else {
          if (mode === FOLD_QUOTED && escapedFolds[fold])
            res += `${text[fold]}\\`;
          res += `
${indent}${text.slice(fold + 1, end2)}`;
        }
      }
      return res;
    }
    function consumeMoreIndentedLines(text, i, indent) {
      let end = i;
      let start = i + 1;
      let ch = text[start];
      while (ch === " " || ch === "	") {
        if (i < start + indent) {
          ch = text[++i];
        } else {
          do {
            ch = text[++i];
          } while (ch && ch !== "\n");
          end = i;
          start = i + 1;
          ch = text[start];
        }
      }
      return end;
    }
    exports2.FOLD_BLOCK = FOLD_BLOCK;
    exports2.FOLD_FLOW = FOLD_FLOW;
    exports2.FOLD_QUOTED = FOLD_QUOTED;
    exports2.foldFlowLines = foldFlowLines;
  }
});

// node_modules/yaml/dist/stringify/stringifyString.js
var require_stringifyString = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyString.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var foldFlowLines = require_foldFlowLines();
    var getFoldOptions = (ctx, isBlock) => ({
      indentAtStart: isBlock ? ctx.indent.length : ctx.indentAtStart,
      lineWidth: ctx.options.lineWidth,
      minContentWidth: ctx.options.minContentWidth
    });
    var containsDocumentMarker = (str) => /^(%|---|\.\.\.)/m.test(str);
    function lineLengthOverLimit(str, lineWidth, indentLength) {
      if (!lineWidth || lineWidth < 0)
        return false;
      const limit = lineWidth - indentLength;
      const strLen = str.length;
      if (strLen <= limit)
        return false;
      for (let i = 0, start = 0; i < strLen; ++i) {
        if (str[i] === "\n") {
          if (i - start > limit)
            return true;
          start = i + 1;
          if (strLen - start <= limit)
            return false;
        }
      }
      return true;
    }
    function doubleQuotedString(value, ctx) {
      const json = JSON.stringify(value);
      if (ctx.options.doubleQuotedAsJSON)
        return json;
      const { implicitKey } = ctx;
      const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      let str = "";
      let start = 0;
      for (let i = 0, ch = json[i]; ch; ch = json[++i]) {
        if (ch === " " && json[i + 1] === "\\" && json[i + 2] === "n") {
          str += json.slice(start, i) + "\\ ";
          i += 1;
          start = i;
          ch = "\\";
        }
        if (ch === "\\")
          switch (json[i + 1]) {
            case "u":
              {
                str += json.slice(start, i);
                const code = json.substr(i + 2, 4);
                switch (code) {
                  case "0000":
                    str += "\\0";
                    break;
                  case "0007":
                    str += "\\a";
                    break;
                  case "000b":
                    str += "\\v";
                    break;
                  case "001b":
                    str += "\\e";
                    break;
                  case "0085":
                    str += "\\N";
                    break;
                  case "00a0":
                    str += "\\_";
                    break;
                  case "2028":
                    str += "\\L";
                    break;
                  case "2029":
                    str += "\\P";
                    break;
                  default:
                    if (code.substr(0, 2) === "00")
                      str += "\\x" + code.substr(2);
                    else
                      str += json.substr(i, 6);
                }
                i += 5;
                start = i + 1;
              }
              break;
            case "n":
              if (implicitKey || json[i + 2] === '"' || json.length < minMultiLineLength) {
                i += 1;
              } else {
                str += json.slice(start, i) + "\n\n";
                while (json[i + 2] === "\\" && json[i + 3] === "n" && json[i + 4] !== '"') {
                  str += "\n";
                  i += 2;
                }
                str += indent;
                if (json[i + 2] === " ")
                  str += "\\";
                i += 1;
                start = i + 1;
              }
              break;
            default:
              i += 1;
          }
      }
      str = start ? str + json.slice(start) : json;
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_QUOTED, getFoldOptions(ctx, false));
    }
    function singleQuotedString(value, ctx) {
      if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
        return doubleQuotedString(value, ctx);
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
      return ctx.implicitKey ? res : foldFlowLines.foldFlowLines(res, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function quotedString(value, ctx) {
      const { singleQuote } = ctx.options;
      let qs;
      if (singleQuote === false)
        qs = doubleQuotedString;
      else {
        const hasDouble = value.includes('"');
        const hasSingle = value.includes("'");
        if (hasDouble && !hasSingle)
          qs = singleQuotedString;
        else if (hasSingle && !hasDouble)
          qs = doubleQuotedString;
        else
          qs = singleQuote ? singleQuotedString : doubleQuotedString;
      }
      return qs(value, ctx);
    }
    var blockEndNewlines;
    try {
      blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
    } catch {
      blockEndNewlines = /\n+(?!\n|$)/g;
    }
    function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
      const { blockQuote, commentString, lineWidth } = ctx.options;
      if (!blockQuote || /\n[\t ]+$/.test(value)) {
        return quotedString(value, ctx);
      }
      const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
      const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.Scalar.BLOCK_FOLDED ? false : type === Scalar.Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
      if (!value)
        return literal ? "|\n" : ">\n";
      let chomp;
      let endStart;
      for (endStart = value.length; endStart > 0; --endStart) {
        const ch = value[endStart - 1];
        if (ch !== "\n" && ch !== "	" && ch !== " ")
          break;
      }
      let end = value.substring(endStart);
      const endNlPos = end.indexOf("\n");
      if (endNlPos === -1) {
        chomp = "-";
      } else if (value === end || endNlPos !== end.length - 1) {
        chomp = "+";
        if (onChompKeep)
          onChompKeep();
      } else {
        chomp = "";
      }
      if (end) {
        value = value.slice(0, -end.length);
        if (end[end.length - 1] === "\n")
          end = end.slice(0, -1);
        end = end.replace(blockEndNewlines, `$&${indent}`);
      }
      let startWithSpace = false;
      let startEnd;
      let startNlPos = -1;
      for (startEnd = 0; startEnd < value.length; ++startEnd) {
        const ch = value[startEnd];
        if (ch === " ")
          startWithSpace = true;
        else if (ch === "\n")
          startNlPos = startEnd;
        else
          break;
      }
      let start = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
      if (start) {
        value = value.substring(start.length);
        start = start.replace(/\n+/g, `$&${indent}`);
      }
      const indentSize = indent ? "2" : "1";
      let header = (startWithSpace ? indentSize : "") + chomp;
      if (comment) {
        header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
        if (onComment)
          onComment();
      }
      if (!literal) {
        const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
        let literalFallback = false;
        const foldOptions = getFoldOptions(ctx, true);
        if (blockQuote !== "folded" && type !== Scalar.Scalar.BLOCK_FOLDED) {
          foldOptions.onOverflow = () => {
            literalFallback = true;
          };
        }
        const body = foldFlowLines.foldFlowLines(`${start}${foldedValue}${end}`, indent, foldFlowLines.FOLD_BLOCK, foldOptions);
        if (!literalFallback)
          return `>${header}
${indent}${body}`;
      }
      value = value.replace(/\n+/g, `$&${indent}`);
      return `|${header}
${indent}${start}${value}${end}`;
    }
    function plainString(item, ctx, onComment, onChompKeep) {
      const { type, value } = item;
      const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
      if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) {
        return quotedString(value, ctx);
      }
      if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) {
        return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
      }
      if (!implicitKey && !inFlow && type !== Scalar.Scalar.PLAIN && value.includes("\n")) {
        return blockString(item, ctx, onComment, onChompKeep);
      }
      if (containsDocumentMarker(value)) {
        if (indent === "") {
          ctx.forceBlockIndent = true;
          return blockString(item, ctx, onComment, onChompKeep);
        } else if (implicitKey && indent === indentStep) {
          return quotedString(value, ctx);
        }
      }
      const str = value.replace(/\n+/g, `$&
${indent}`);
      if (actualString) {
        const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str);
        const { compat, tags } = ctx.doc.schema;
        if (tags.some(test) || compat?.some(test))
          return quotedString(value, ctx);
      }
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function stringifyString(item, ctx, onComment, onChompKeep) {
      const { implicitKey, inFlow } = ctx;
      const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
      let { type } = item;
      if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
        if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
          type = Scalar.Scalar.QUOTE_DOUBLE;
      }
      const _stringify = (_type) => {
        switch (_type) {
          case Scalar.Scalar.BLOCK_FOLDED:
          case Scalar.Scalar.BLOCK_LITERAL:
            return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
          case Scalar.Scalar.QUOTE_DOUBLE:
            return doubleQuotedString(ss.value, ctx);
          case Scalar.Scalar.QUOTE_SINGLE:
            return singleQuotedString(ss.value, ctx);
          case Scalar.Scalar.PLAIN:
            return plainString(ss, ctx, onComment, onChompKeep);
          default:
            return null;
        }
      };
      let res = _stringify(type);
      if (res === null) {
        const { defaultKeyType, defaultStringType } = ctx.options;
        const t = implicitKey && defaultKeyType || defaultStringType;
        res = _stringify(t);
        if (res === null)
          throw new Error(`Unsupported default string type ${t}`);
      }
      return res;
    }
    exports2.stringifyString = stringifyString;
  }
});

// node_modules/yaml/dist/stringify/stringify.js
var require_stringify = __commonJS({
  "node_modules/yaml/dist/stringify/stringify.js"(exports2) {
    "use strict";
    var anchors = require_anchors();
    var identity = require_identity();
    var stringifyComment = require_stringifyComment();
    var stringifyString = require_stringifyString();
    function createStringifyContext(doc, options) {
      const opt = Object.assign({
        blockQuote: true,
        commentString: stringifyComment.stringifyComment,
        defaultKeyType: null,
        defaultStringType: "PLAIN",
        directives: null,
        doubleQuotedAsJSON: false,
        doubleQuotedMinMultiLineLength: 40,
        falseStr: "false",
        flowCollectionPadding: true,
        indentSeq: true,
        lineWidth: 80,
        minContentWidth: 20,
        nullStr: "null",
        simpleKeys: false,
        singleQuote: null,
        trailingComma: false,
        trueStr: "true",
        verifyAliasOrder: true
      }, doc.schema.toStringOptions, options);
      let inFlow;
      switch (opt.collectionStyle) {
        case "block":
          inFlow = false;
          break;
        case "flow":
          inFlow = true;
          break;
        default:
          inFlow = null;
      }
      return {
        anchors: /* @__PURE__ */ new Set(),
        doc,
        flowCollectionPadding: opt.flowCollectionPadding ? " " : "",
        indent: "",
        indentStep: typeof opt.indent === "number" ? " ".repeat(opt.indent) : "  ",
        inFlow,
        options: opt
      };
    }
    function getTagObject(tags, item) {
      if (item.tag) {
        const match = tags.filter((t) => t.tag === item.tag);
        if (match.length > 0)
          return match.find((t) => t.format === item.format) ?? match[0];
      }
      let tagObj = void 0;
      let obj;
      if (identity.isScalar(item)) {
        obj = item.value;
        let match = tags.filter((t) => t.identify?.(obj));
        if (match.length > 1) {
          const testMatch = match.filter((t) => t.test);
          if (testMatch.length > 0)
            match = testMatch;
        }
        tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
      } else {
        obj = item;
        tagObj = tags.find((t) => t.nodeClass && obj instanceof t.nodeClass);
      }
      if (!tagObj) {
        const name = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
        throw new Error(`Tag not resolved for ${name} value`);
      }
      return tagObj;
    }
    function stringifyProps(node, tagObj, { anchors: anchors$1, doc }) {
      if (!doc.directives)
        return "";
      const props = [];
      const anchor = (identity.isScalar(node) || identity.isCollection(node)) && node.anchor;
      if (anchor && anchors.anchorIsValid(anchor)) {
        anchors$1.add(anchor);
        props.push(`&${anchor}`);
      }
      const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
      if (tag)
        props.push(doc.directives.tagString(tag));
      return props.join(" ");
    }
    function stringify(item, ctx, onComment, onChompKeep) {
      if (identity.isPair(item))
        return item.toString(ctx, onComment, onChompKeep);
      if (identity.isAlias(item)) {
        if (ctx.doc.directives)
          return item.toString(ctx);
        if (ctx.resolvedAliases?.has(item)) {
          throw new TypeError(`Cannot stringify circular structure without alias nodes`);
        } else {
          if (ctx.resolvedAliases)
            ctx.resolvedAliases.add(item);
          else
            ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
          item = item.resolve(ctx.doc);
        }
      }
      let tagObj = void 0;
      const node = identity.isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
      tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
      const props = stringifyProps(node, tagObj, ctx);
      if (props.length > 0)
        ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
      const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : identity.isScalar(node) ? stringifyString.stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
      if (!props)
        return str;
      return identity.isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}
${ctx.indent}${str}`;
    }
    exports2.createStringifyContext = createStringifyContext;
    exports2.stringify = stringify;
  }
});

// node_modules/yaml/dist/stringify/stringifyPair.js
var require_stringifyPair = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyPair.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
      const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
      let keyComment = identity.isNode(key) && key.comment || null;
      if (simpleKeys) {
        if (keyComment) {
          throw new Error("With simple keys, key nodes cannot have comments");
        }
        if (identity.isCollection(key) || !identity.isNode(key) && typeof key === "object") {
          const msg = "With simple keys, collection cannot be used as a key value";
          throw new Error(msg);
        }
      }
      let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || identity.isCollection(key) || (identity.isScalar(key) ? key.type === Scalar.Scalar.BLOCK_FOLDED || key.type === Scalar.Scalar.BLOCK_LITERAL : typeof key === "object"));
      ctx = Object.assign({}, ctx, {
        allNullValues: false,
        implicitKey: !explicitKey && (simpleKeys || !allNullValues),
        indent: indent + indentStep
      });
      let keyCommentDone = false;
      let chompKeep = false;
      let str = stringify.stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
      if (!explicitKey && !ctx.inFlow && str.length > 1024) {
        if (simpleKeys)
          throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
        explicitKey = true;
      }
      if (ctx.inFlow) {
        if (allNullValues || value == null) {
          if (keyCommentDone && onComment)
            onComment();
          return str === "" ? "?" : explicitKey ? `? ${str}` : str;
        }
      } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
        str = `? ${str}`;
        if (keyComment && !keyCommentDone) {
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        } else if (chompKeep && onChompKeep)
          onChompKeep();
        return str;
      }
      if (keyCommentDone)
        keyComment = null;
      if (explicitKey) {
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        str = `? ${str}
${indent}:`;
      } else {
        str = `${str}:`;
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
      }
      let vsb, vcb, valueComment;
      if (identity.isNode(value)) {
        vsb = !!value.spaceBefore;
        vcb = value.commentBefore;
        valueComment = value.comment;
      } else {
        vsb = false;
        vcb = null;
        valueComment = null;
        if (value && typeof value === "object")
          value = doc.createNode(value);
      }
      ctx.implicitKey = false;
      if (!explicitKey && !keyComment && identity.isScalar(value))
        ctx.indentAtStart = str.length + 1;
      chompKeep = false;
      if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && identity.isSeq(value) && !value.flow && !value.tag && !value.anchor) {
        ctx.indent = ctx.indent.substring(2);
      }
      let valueCommentDone = false;
      const valueStr = stringify.stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
      let ws = " ";
      if (keyComment || vsb || vcb) {
        ws = vsb ? "\n" : "";
        if (vcb) {
          const cs = commentString(vcb);
          ws += `
${stringifyComment.indentComment(cs, ctx.indent)}`;
        }
        if (valueStr === "" && !ctx.inFlow) {
          if (ws === "\n" && valueComment)
            ws = "\n\n";
        } else {
          ws += `
${ctx.indent}`;
        }
      } else if (!explicitKey && identity.isCollection(value)) {
        const vs0 = valueStr[0];
        const nl0 = valueStr.indexOf("\n");
        const hasNewline = nl0 !== -1;
        const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
        if (hasNewline || !flow) {
          let hasPropsLine = false;
          if (hasNewline && (vs0 === "&" || vs0 === "!")) {
            let sp0 = valueStr.indexOf(" ");
            if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
              sp0 = valueStr.indexOf(" ", sp0 + 1);
            }
            if (sp0 === -1 || nl0 < sp0)
              hasPropsLine = true;
          }
          if (!hasPropsLine)
            ws = `
${ctx.indent}`;
        }
      } else if (valueStr === "" || valueStr[0] === "\n") {
        ws = "";
      }
      str += ws + valueStr;
      if (ctx.inFlow) {
        if (valueCommentDone && onComment)
          onComment();
      } else if (valueComment && !valueCommentDone) {
        str += stringifyComment.lineComment(str, ctx.indent, commentString(valueComment));
      } else if (chompKeep && onChompKeep) {
        onChompKeep();
      }
      return str;
    }
    exports2.stringifyPair = stringifyPair;
  }
});

// node_modules/yaml/dist/log.js
var require_log = __commonJS({
  "node_modules/yaml/dist/log.js"(exports2) {
    "use strict";
    var node_process = require("process");
    function debug(logLevel, ...messages) {
      if (logLevel === "debug")
        console.log(...messages);
    }
    function warn(logLevel, warning) {
      if (logLevel === "debug" || logLevel === "warn") {
        if (typeof node_process.emitWarning === "function")
          node_process.emitWarning(warning);
        else
          console.warn(warning);
      }
    }
    exports2.debug = debug;
    exports2.warn = warn;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/merge.js
var require_merge = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/merge.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var MERGE_KEY = "<<";
    var merge = {
      identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
      default: "key",
      tag: "tag:yaml.org,2002:merge",
      test: /^<<$/,
      resolve: () => Object.assign(new Scalar.Scalar(Symbol(MERGE_KEY)), {
        addToJSMap: addMergeToJSMap
      }),
      stringify: () => MERGE_KEY
    };
    var isMergeKey = (ctx, key) => (merge.identify(key) || identity.isScalar(key) && (!key.type || key.type === Scalar.Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
    function addMergeToJSMap(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (identity.isSeq(source))
        for (const it of source.items)
          mergeValue(ctx, map, it);
      else if (Array.isArray(source))
        for (const it of source)
          mergeValue(ctx, map, it);
      else
        mergeValue(ctx, map, source);
    }
    function mergeValue(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (!identity.isMap(source))
        throw new Error("Merge sources must be maps or map aliases");
      const srcMap = source.toJSON(null, ctx, Map);
      for (const [key, value2] of srcMap) {
        if (map instanceof Map) {
          if (!map.has(key))
            map.set(key, value2);
        } else if (map instanceof Set) {
          map.add(key);
        } else if (!Object.prototype.hasOwnProperty.call(map, key)) {
          Object.defineProperty(map, key, {
            value: value2,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
      return map;
    }
    function resolveAliasValue(ctx, value) {
      return ctx && identity.isAlias(value) ? value.resolve(ctx.doc, ctx) : value;
    }
    exports2.addMergeToJSMap = addMergeToJSMap;
    exports2.isMergeKey = isMergeKey;
    exports2.merge = merge;
  }
});

// node_modules/yaml/dist/nodes/addPairToJSMap.js
var require_addPairToJSMap = __commonJS({
  "node_modules/yaml/dist/nodes/addPairToJSMap.js"(exports2) {
    "use strict";
    var log = require_log();
    var merge = require_merge();
    var stringify = require_stringify();
    var identity = require_identity();
    var toJS = require_toJS();
    function addPairToJSMap(ctx, map, { key, value }) {
      if (identity.isNode(key) && key.addToJSMap)
        key.addToJSMap(ctx, map, value);
      else if (merge.isMergeKey(ctx, key))
        merge.addMergeToJSMap(ctx, map, value);
      else {
        const jsKey = toJS.toJS(key, "", ctx);
        if (map instanceof Map) {
          map.set(jsKey, toJS.toJS(value, jsKey, ctx));
        } else if (map instanceof Set) {
          map.add(jsKey);
        } else {
          const stringKey = stringifyKey(key, jsKey, ctx);
          const jsValue = toJS.toJS(value, stringKey, ctx);
          if (stringKey in map)
            Object.defineProperty(map, stringKey, {
              value: jsValue,
              writable: true,
              enumerable: true,
              configurable: true
            });
          else
            map[stringKey] = jsValue;
        }
      }
      return map;
    }
    function stringifyKey(key, jsKey, ctx) {
      if (jsKey === null)
        return "";
      if (typeof jsKey !== "object")
        return String(jsKey);
      if (identity.isNode(key) && ctx?.doc) {
        const strCtx = stringify.createStringifyContext(ctx.doc, {});
        strCtx.anchors = /* @__PURE__ */ new Set();
        for (const node of ctx.anchors.keys())
          strCtx.anchors.add(node.anchor);
        strCtx.inFlow = true;
        strCtx.inStringifyKey = true;
        const strKey = key.toString(strCtx);
        if (!ctx.mapKeyWarned) {
          let jsonStr = JSON.stringify(strKey);
          if (jsonStr.length > 40)
            jsonStr = jsonStr.substring(0, 36) + '..."';
          log.warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
          ctx.mapKeyWarned = true;
        }
        return strKey;
      }
      return JSON.stringify(jsKey);
    }
    exports2.addPairToJSMap = addPairToJSMap;
  }
});

// node_modules/yaml/dist/nodes/Pair.js
var require_Pair = __commonJS({
  "node_modules/yaml/dist/nodes/Pair.js"(exports2) {
    "use strict";
    var createNode = require_createNode();
    var stringifyPair = require_stringifyPair();
    var addPairToJSMap = require_addPairToJSMap();
    var identity = require_identity();
    function createPair(key, value, ctx) {
      const k = createNode.createNode(key, void 0, ctx);
      const v = createNode.createNode(value, void 0, ctx);
      return new Pair(k, v);
    }
    var Pair = class _Pair {
      constructor(key, value = null) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.PAIR });
        this.key = key;
        this.value = value;
      }
      clone(schema) {
        let { key, value } = this;
        if (identity.isNode(key))
          key = key.clone(schema);
        if (identity.isNode(value))
          value = value.clone(schema);
        return new _Pair(key, value);
      }
      toJSON(_, ctx) {
        const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        return addPairToJSMap.addPairToJSMap(ctx, pair, this);
      }
      toString(ctx, onComment, onChompKeep) {
        return ctx?.doc ? stringifyPair.stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
      }
    };
    exports2.Pair = Pair;
    exports2.createPair = createPair;
  }
});

// node_modules/yaml/dist/stringify/stringifyCollection.js
var require_stringifyCollection = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyCollection.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyCollection(collection, ctx, options) {
      const flow = ctx.inFlow ?? collection.flow;
      const stringify2 = flow ? stringifyFlowCollection : stringifyBlockCollection;
      return stringify2(collection, ctx, options);
    }
    function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
      const { indent, options: { commentString } } = ctx;
      const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
      let chompKeep = false;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment2 = null;
        if (identity.isNode(item)) {
          if (!chompKeep && item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
          if (item.comment)
            comment2 = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (!chompKeep && ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
          }
        }
        chompKeep = false;
        let str2 = stringify.stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
        if (comment2)
          str2 += stringifyComment.lineComment(str2, itemIndent, commentString(comment2));
        if (chompKeep && comment2)
          chompKeep = false;
        lines.push(blockItemPrefix + str2);
      }
      let str;
      if (lines.length === 0) {
        str = flowChars.start + flowChars.end;
      } else {
        str = lines[0];
        for (let i = 1; i < lines.length; ++i) {
          const line = lines[i];
          str += line ? `
${indent}${line}` : "\n";
        }
      }
      if (comment) {
        str += "\n" + stringifyComment.indentComment(commentString(comment), indent);
        if (onComment)
          onComment();
      } else if (chompKeep && onChompKeep)
        onChompKeep();
      return str;
    }
    function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
      const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
      itemIndent += indentStep;
      const itemCtx = Object.assign({}, ctx, {
        indent: itemIndent,
        inFlow: true,
        type: null
      });
      let reqNewline = false;
      let linesAtValue = 0;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment = null;
        if (identity.isNode(item)) {
          if (item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, false);
          if (item.comment)
            comment = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, false);
            if (ik.comment)
              reqNewline = true;
          }
          const iv = identity.isNode(item.value) ? item.value : null;
          if (iv) {
            if (iv.comment)
              comment = iv.comment;
            if (iv.commentBefore)
              reqNewline = true;
          } else if (item.value == null && ik?.comment) {
            comment = ik.comment;
          }
        }
        if (comment)
          reqNewline = true;
        let str = stringify.stringify(item, itemCtx, () => comment = null);
        reqNewline || (reqNewline = lines.length > linesAtValue || str.includes("\n"));
        if (i < items.length - 1) {
          str += ",";
        } else if (ctx.options.trailingComma) {
          if (ctx.options.lineWidth > 0) {
            reqNewline || (reqNewline = lines.reduce((sum, line) => sum + line.length + 2, 2) + (str.length + 2) > ctx.options.lineWidth);
          }
          if (reqNewline) {
            str += ",";
          }
        }
        if (comment)
          str += stringifyComment.lineComment(str, itemIndent, commentString(comment));
        lines.push(str);
        linesAtValue = lines.length;
      }
      const { start, end } = flowChars;
      if (lines.length === 0) {
        return start + end;
      } else {
        if (!reqNewline) {
          const len = lines.reduce((sum, line) => sum + line.length + 2, 2);
          reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
        }
        if (reqNewline) {
          let str = start;
          for (const line of lines)
            str += line ? `
${indentStep}${indent}${line}` : "\n";
          return `${str}
${indent}${end}`;
        } else {
          return `${start}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
        }
      }
    }
    function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
      if (comment && chompKeep)
        comment = comment.replace(/^\n+/, "");
      if (comment) {
        const ic = stringifyComment.indentComment(commentString(comment), indent);
        lines.push(ic.trimStart());
      }
    }
    exports2.stringifyCollection = stringifyCollection;
  }
});

// node_modules/yaml/dist/nodes/YAMLMap.js
var require_YAMLMap = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLMap.js"(exports2) {
    "use strict";
    var stringifyCollection = require_stringifyCollection();
    var addPairToJSMap = require_addPairToJSMap();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    function findPair(items, key) {
      const k = identity.isScalar(key) ? key.value : key;
      for (const it of items) {
        if (identity.isPair(it)) {
          if (it.key === key || it.key === k)
            return it;
          if (identity.isScalar(it.key) && it.key.value === k)
            return it;
        }
      }
      return void 0;
    }
    var YAMLMap = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:map";
      }
      constructor(schema) {
        super(identity.MAP, schema);
        this.items = [];
      }
      /**
       * A generic collection parsing method that can be extended
       * to other node classes that inherit from YAMLMap
       */
      static from(schema, obj, ctx) {
        const { keepUndefined, replacer } = ctx;
        const map = new this(schema);
        const add = (key, value) => {
          if (typeof replacer === "function")
            value = replacer.call(obj, key, value);
          else if (Array.isArray(replacer) && !replacer.includes(key))
            return;
          if (value !== void 0 || keepUndefined)
            map.items.push(Pair.createPair(key, value, ctx));
        };
        if (obj instanceof Map) {
          for (const [key, value] of obj)
            add(key, value);
        } else if (obj && typeof obj === "object") {
          for (const key of Object.keys(obj))
            add(key, obj[key]);
        }
        if (typeof schema.sortMapEntries === "function") {
          map.items.sort(schema.sortMapEntries);
        }
        return map;
      }
      /**
       * Adds a value to the collection.
       *
       * @param overwrite - If not set `true`, using a key that is already in the
       *   collection will throw. Otherwise, overwrites the previous value.
       */
      add(pair, overwrite) {
        let _pair;
        if (identity.isPair(pair))
          _pair = pair;
        else if (!pair || typeof pair !== "object" || !("key" in pair)) {
          _pair = new Pair.Pair(pair, pair?.value);
        } else
          _pair = new Pair.Pair(pair.key, pair.value);
        const prev = findPair(this.items, _pair.key);
        const sortEntries = this.schema?.sortMapEntries;
        if (prev) {
          if (!overwrite)
            throw new Error(`Key ${_pair.key} already set`);
          if (identity.isScalar(prev.value) && Scalar.isScalarValue(_pair.value))
            prev.value.value = _pair.value;
          else
            prev.value = _pair.value;
        } else if (sortEntries) {
          const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
          if (i === -1)
            this.items.push(_pair);
          else
            this.items.splice(i, 0, _pair);
        } else {
          this.items.push(_pair);
        }
      }
      delete(key) {
        const it = findPair(this.items, key);
        if (!it)
          return false;
        const del = this.items.splice(this.items.indexOf(it), 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const it = findPair(this.items, key);
        const node = it?.value;
        return (!keepScalar && identity.isScalar(node) ? node.value : node) ?? void 0;
      }
      has(key) {
        return !!findPair(this.items, key);
      }
      set(key, value) {
        this.add(new Pair.Pair(key, value), true);
      }
      /**
       * @param ctx - Conversion context, originally set in Document#toJS()
       * @param {Class} Type - If set, forces the returned collection type
       * @returns Instance of Type, Map, or Object
       */
      toJSON(_, ctx, Type) {
        const map = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const item of this.items)
          addPairToJSMap.addPairToJSMap(ctx, map, item);
        return map;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        for (const item of this.items) {
          if (!identity.isPair(item))
            throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
        }
        if (!ctx.allNullValues && this.hasAllNullValues(false))
          ctx = Object.assign({}, ctx, { allNullValues: true });
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "",
          flowChars: { start: "{", end: "}" },
          itemIndent: ctx.indent || "",
          onChompKeep,
          onComment
        });
      }
    };
    exports2.YAMLMap = YAMLMap;
    exports2.findPair = findPair;
  }
});

// node_modules/yaml/dist/schema/common/map.js
var require_map = __commonJS({
  "node_modules/yaml/dist/schema/common/map.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var YAMLMap = require_YAMLMap();
    var map = {
      collection: "map",
      default: true,
      nodeClass: YAMLMap.YAMLMap,
      tag: "tag:yaml.org,2002:map",
      resolve(map2, onError) {
        if (!identity.isMap(map2))
          onError("Expected a mapping for this tag");
        return map2;
      },
      createNode: (schema, obj, ctx) => YAMLMap.YAMLMap.from(schema, obj, ctx)
    };
    exports2.map = map;
  }
});

// node_modules/yaml/dist/nodes/YAMLSeq.js
var require_YAMLSeq = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLSeq.js"(exports2) {
    "use strict";
    var createNode = require_createNode();
    var stringifyCollection = require_stringifyCollection();
    var Collection = require_Collection();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var toJS = require_toJS();
    var YAMLSeq = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:seq";
      }
      constructor(schema) {
        super(identity.SEQ, schema);
        this.items = [];
      }
      add(value) {
        this.items.push(value);
      }
      /**
       * Removes a value from the collection.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       *
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return false;
        const del = this.items.splice(idx, 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return void 0;
        const it = this.items[idx];
        return !keepScalar && identity.isScalar(it) ? it.value : it;
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       */
      has(key) {
        const idx = asItemIndex(key);
        return typeof idx === "number" && idx < this.items.length;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       *
       * If `key` does not contain a representation of an integer, this will throw.
       * It may be wrapped in a `Scalar`.
       */
      set(key, value) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          throw new Error(`Expected a valid index, not ${key}.`);
        const prev = this.items[idx];
        if (identity.isScalar(prev) && Scalar.isScalarValue(value))
          prev.value = value;
        else
          this.items[idx] = value;
      }
      toJSON(_, ctx) {
        const seq = [];
        if (ctx?.onCreate)
          ctx.onCreate(seq);
        let i = 0;
        for (const item of this.items)
          seq.push(toJS.toJS(item, String(i++), ctx));
        return seq;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "- ",
          flowChars: { start: "[", end: "]" },
          itemIndent: (ctx.indent || "") + "  ",
          onChompKeep,
          onComment
        });
      }
      static from(schema, obj, ctx) {
        const { replacer } = ctx;
        const seq = new this(schema);
        if (obj && Symbol.iterator in Object(obj)) {
          let i = 0;
          for (let it of obj) {
            if (typeof replacer === "function") {
              const key = obj instanceof Set ? it : String(i++);
              it = replacer.call(obj, key, it);
            }
            seq.items.push(createNode.createNode(it, void 0, ctx));
          }
        }
        return seq;
      }
    };
    function asItemIndex(key) {
      let idx = identity.isScalar(key) ? key.value : key;
      if (idx && typeof idx === "string")
        idx = Number(idx);
      return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
    }
    exports2.YAMLSeq = YAMLSeq;
  }
});

// node_modules/yaml/dist/schema/common/seq.js
var require_seq = __commonJS({
  "node_modules/yaml/dist/schema/common/seq.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var YAMLSeq = require_YAMLSeq();
    var seq = {
      collection: "seq",
      default: true,
      nodeClass: YAMLSeq.YAMLSeq,
      tag: "tag:yaml.org,2002:seq",
      resolve(seq2, onError) {
        if (!identity.isSeq(seq2))
          onError("Expected a sequence for this tag");
        return seq2;
      },
      createNode: (schema, obj, ctx) => YAMLSeq.YAMLSeq.from(schema, obj, ctx)
    };
    exports2.seq = seq;
  }
});

// node_modules/yaml/dist/schema/common/string.js
var require_string = __commonJS({
  "node_modules/yaml/dist/schema/common/string.js"(exports2) {
    "use strict";
    var stringifyString = require_stringifyString();
    var string = {
      identify: (value) => typeof value === "string",
      default: true,
      tag: "tag:yaml.org,2002:str",
      resolve: (str) => str,
      stringify(item, ctx, onComment, onChompKeep) {
        ctx = Object.assign({ actualString: true }, ctx);
        return stringifyString.stringifyString(item, ctx, onComment, onChompKeep);
      }
    };
    exports2.string = string;
  }
});

// node_modules/yaml/dist/schema/common/null.js
var require_null = __commonJS({
  "node_modules/yaml/dist/schema/common/null.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var nullTag = {
      identify: (value) => value == null,
      createNode: () => new Scalar.Scalar(null),
      default: true,
      tag: "tag:yaml.org,2002:null",
      test: /^(?:~|[Nn]ull|NULL)?$/,
      resolve: () => new Scalar.Scalar(null),
      stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
    };
    exports2.nullTag = nullTag;
  }
});

// node_modules/yaml/dist/schema/core/bool.js
var require_bool = __commonJS({
  "node_modules/yaml/dist/schema/core/bool.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var boolTag = {
      identify: (value) => typeof value === "boolean",
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
      resolve: (str) => new Scalar.Scalar(str[0] === "t" || str[0] === "T"),
      stringify({ source, value }, ctx) {
        if (source && boolTag.test.test(source)) {
          const sv = source[0] === "t" || source[0] === "T";
          if (value === sv)
            return source;
        }
        return value ? ctx.options.trueStr : ctx.options.falseStr;
      }
    };
    exports2.boolTag = boolTag;
  }
});

// node_modules/yaml/dist/stringify/stringifyNumber.js
var require_stringifyNumber = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyNumber.js"(exports2) {
    "use strict";
    function stringifyNumber({ format, minFractionDigits, tag, value }) {
      if (typeof value === "bigint")
        return String(value);
      const num = typeof value === "number" ? value : Number(value);
      if (!isFinite(num))
        return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
      let n = Object.is(value, -0) ? "-0" : JSON.stringify(value);
      if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^-?\d/.test(n) && !n.includes("e")) {
        let i = n.indexOf(".");
        if (i < 0) {
          i = n.length;
          n += ".";
        }
        let d = minFractionDigits - (n.length - i - 1);
        while (d-- > 0)
          n += "0";
      }
      return n;
    }
    exports2.stringifyNumber = stringifyNumber;
  }
});

// node_modules/yaml/dist/schema/core/float.js
var require_float = __commonJS({
  "node_modules/yaml/dist/schema/core/float.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str));
        const dot = str.indexOf(".");
        if (dot !== -1 && str[str.length - 1] === "0")
          node.minFractionDigits = str.length - dot - 1;
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports2.float = float;
    exports2.floatExp = floatExp;
    exports2.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/core/int.js
var require_int = __commonJS({
  "node_modules/yaml/dist/schema/core/int.js"(exports2) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    var intResolve = (str, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str.substring(offset), radix);
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value) && value >= 0)
        return prefix + value.toString(radix);
      return stringifyNumber.stringifyNumber(node);
    }
    var intOct = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^0o[0-7]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 8, opt),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports2.int = int;
    exports2.intHex = intHex;
    exports2.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/core/schema.js
var require_schema = __commonJS({
  "node_modules/yaml/dist/schema/core/schema.js"(exports2) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.boolTag,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float
    ];
    exports2.schema = schema;
  }
});

// node_modules/yaml/dist/schema/json/schema.js
var require_schema2 = __commonJS({
  "node_modules/yaml/dist/schema/json/schema.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var map = require_map();
    var seq = require_seq();
    function intIdentify(value) {
      return typeof value === "bigint" || Number.isInteger(value);
    }
    var stringifyJSON = ({ value }) => JSON.stringify(value);
    var jsonScalars = [
      {
        identify: (value) => typeof value === "string",
        default: true,
        tag: "tag:yaml.org,2002:str",
        resolve: (str) => str,
        stringify: stringifyJSON
      },
      {
        identify: (value) => value == null,
        createNode: () => new Scalar.Scalar(null),
        default: true,
        tag: "tag:yaml.org,2002:null",
        test: /^null$/,
        resolve: () => null,
        stringify: stringifyJSON
      },
      {
        identify: (value) => typeof value === "boolean",
        default: true,
        tag: "tag:yaml.org,2002:bool",
        test: /^true$|^false$/,
        resolve: (str) => str === "true",
        stringify: stringifyJSON
      },
      {
        identify: intIdentify,
        default: true,
        tag: "tag:yaml.org,2002:int",
        test: /^-?(?:0|[1-9][0-9]*)$/,
        resolve: (str, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str, 10),
        stringify: ({ value }) => intIdentify(value) ? value.toString() : JSON.stringify(value)
      },
      {
        identify: (value) => typeof value === "number",
        default: true,
        tag: "tag:yaml.org,2002:float",
        test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
        resolve: (str) => parseFloat(str),
        stringify: stringifyJSON
      }
    ];
    var jsonError = {
      default: true,
      tag: "",
      test: /^/,
      resolve(str, onError) {
        onError(`Unresolved plain scalar ${JSON.stringify(str)}`);
        return str;
      }
    };
    var schema = [map.map, seq.seq].concat(jsonScalars, jsonError);
    exports2.schema = schema;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/binary.js
var require_binary = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/binary.js"(exports2) {
    "use strict";
    var node_buffer = require("buffer");
    var Scalar = require_Scalar();
    var stringifyString = require_stringifyString();
    var binary = {
      identify: (value) => value instanceof Uint8Array,
      // Buffer inherits from Uint8Array
      default: false,
      tag: "tag:yaml.org,2002:binary",
      /**
       * Returns a Buffer in node and an Uint8Array in browsers
       *
       * To use the resulting buffer as an image, you'll want to do something like:
       *
       *   const blob = new Blob([buffer], { type: 'image/jpeg' })
       *   document.querySelector('#photo').src = URL.createObjectURL(blob)
       */
      resolve(src, onError) {
        if (typeof node_buffer.Buffer === "function") {
          return node_buffer.Buffer.from(src, "base64");
        } else if (typeof atob === "function") {
          const str = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str.length);
          for (let i = 0; i < str.length; ++i)
            buffer[i] = str.charCodeAt(i);
          return buffer;
        } else {
          onError("This environment does not support reading binary tags; either Buffer or atob is required");
          return src;
        }
      },
      stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
        if (!value)
          return "";
        const buf = value;
        let str;
        if (typeof node_buffer.Buffer === "function") {
          str = buf instanceof node_buffer.Buffer ? buf.toString("base64") : node_buffer.Buffer.from(buf.buffer).toString("base64");
        } else if (typeof btoa === "function") {
          let s = "";
          for (let i = 0; i < buf.length; ++i)
            s += String.fromCharCode(buf[i]);
          str = btoa(s);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.Scalar.BLOCK_LITERAL);
        if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n = Math.ceil(str.length / lineWidth);
          const lines = new Array(n);
          for (let i = 0, o = 0; i < n; ++i, o += lineWidth) {
            lines[i] = str.substr(o, lineWidth);
          }
          str = lines.join(type === Scalar.Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString.stringifyString({ comment, type, value: str }, ctx, onComment, onChompKeep);
      }
    };
    exports2.binary = binary;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/pairs.js
var require_pairs = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/pairs.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLSeq = require_YAMLSeq();
    function resolvePairs(seq, onError) {
      if (identity.isSeq(seq)) {
        for (let i = 0; i < seq.items.length; ++i) {
          let item = seq.items[i];
          if (identity.isPair(item))
            continue;
          else if (identity.isMap(item)) {
            if (item.items.length > 1)
              onError("Each pair must have its own sequence indicator");
            const pair = item.items[0] || new Pair.Pair(new Scalar.Scalar(null));
            if (item.commentBefore)
              pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
            if (item.comment) {
              const cn = pair.value ?? pair.key;
              cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
            }
            item = pair;
          }
          seq.items[i] = identity.isPair(item) ? item : new Pair.Pair(item);
        }
      } else
        onError("Expected a sequence for this tag");
      return seq;
    }
    function createPairs(schema, iterable, ctx) {
      const { replacer } = ctx;
      const pairs2 = new YAMLSeq.YAMLSeq(schema);
      pairs2.tag = "tag:yaml.org,2002:pairs";
      let i = 0;
      if (iterable && Symbol.iterator in Object(iterable))
        for (let it of iterable) {
          if (typeof replacer === "function")
            it = replacer.call(iterable, String(i++), it);
          let key, value;
          if (Array.isArray(it)) {
            if (it.length === 2) {
              key = it[0];
              value = it[1];
            } else
              throw new TypeError(`Expected [key, value] tuple: ${it}`);
          } else if (it && it instanceof Object) {
            const keys = Object.keys(it);
            if (keys.length === 1) {
              key = keys[0];
              value = it[key];
            } else {
              throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
            }
          } else {
            key = it;
          }
          pairs2.items.push(Pair.createPair(key, value, ctx));
        }
      return pairs2;
    }
    var pairs = {
      collection: "seq",
      default: false,
      tag: "tag:yaml.org,2002:pairs",
      resolve: resolvePairs,
      createNode: createPairs
    };
    exports2.createPairs = createPairs;
    exports2.pairs = pairs;
    exports2.resolvePairs = resolvePairs;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/omap.js
var require_omap = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/omap.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var toJS = require_toJS();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var pairs = require_pairs();
    var YAMLOMap = class _YAMLOMap extends YAMLSeq.YAMLSeq {
      constructor() {
        super();
        this.add = YAMLMap.YAMLMap.prototype.add.bind(this);
        this.delete = YAMLMap.YAMLMap.prototype.delete.bind(this);
        this.get = YAMLMap.YAMLMap.prototype.get.bind(this);
        this.has = YAMLMap.YAMLMap.prototype.has.bind(this);
        this.set = YAMLMap.YAMLMap.prototype.set.bind(this);
        this.tag = _YAMLOMap.tag;
      }
      /**
       * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
       * but TypeScript won't allow widening the signature of a child method.
       */
      toJSON(_, ctx) {
        if (!ctx)
          return super.toJSON(_);
        const map = /* @__PURE__ */ new Map();
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const pair of this.items) {
          let key, value;
          if (identity.isPair(pair)) {
            key = toJS.toJS(pair.key, "", ctx);
            value = toJS.toJS(pair.value, key, ctx);
          } else {
            key = toJS.toJS(pair, "", ctx);
          }
          if (map.has(key))
            throw new Error("Ordered maps must not include duplicate keys");
          map.set(key, value);
        }
        return map;
      }
      static from(schema, iterable, ctx) {
        const pairs$1 = pairs.createPairs(schema, iterable, ctx);
        const omap2 = new this();
        omap2.items = pairs$1.items;
        return omap2;
      }
    };
    YAMLOMap.tag = "tag:yaml.org,2002:omap";
    var omap = {
      collection: "seq",
      identify: (value) => value instanceof Map,
      nodeClass: YAMLOMap,
      default: false,
      tag: "tag:yaml.org,2002:omap",
      resolve(seq, onError) {
        const pairs$1 = pairs.resolvePairs(seq, onError);
        const seenKeys = [];
        for (const { key } of pairs$1.items) {
          if (identity.isScalar(key)) {
            if (seenKeys.includes(key.value)) {
              onError(`Ordered maps must not include duplicate keys: ${key.value}`);
            } else {
              seenKeys.push(key.value);
            }
          }
        }
        return Object.assign(new YAMLOMap(), pairs$1);
      },
      createNode: (schema, iterable, ctx) => YAMLOMap.from(schema, iterable, ctx)
    };
    exports2.YAMLOMap = YAMLOMap;
    exports2.omap = omap;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/bool.js
var require_bool2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/bool.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    function boolStringify({ value, source }, ctx) {
      const boolObj = value ? trueTag : falseTag;
      if (source && boolObj.test.test(source))
        return source;
      return value ? ctx.options.trueStr : ctx.options.falseStr;
    }
    var trueTag = {
      identify: (value) => value === true,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
      resolve: () => new Scalar.Scalar(true),
      stringify: boolStringify
    };
    var falseTag = {
      identify: (value) => value === false,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
      resolve: () => new Scalar.Scalar(false),
      stringify: boolStringify
    };
    exports2.falseTag = falseTag;
    exports2.trueTag = trueTag;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/float.js
var require_float2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/float.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str.replace(/_/g, "")),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str.replace(/_/g, "")));
        const dot = str.indexOf(".");
        if (dot !== -1) {
          const f = str.substring(dot + 1).replace(/_/g, "");
          if (f[f.length - 1] === "0")
            node.minFractionDigits = f.length;
        }
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports2.float = float;
    exports2.floatExp = floatExp;
    exports2.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/int.js
var require_int2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/int.js"(exports2) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    function intResolve(str, offset, radix, { intAsBigInt }) {
      const sign = str[0];
      if (sign === "-" || sign === "+")
        offset += 1;
      str = str.substring(offset).replace(/_/g, "");
      if (intAsBigInt) {
        switch (radix) {
          case 2:
            str = `0b${str}`;
            break;
          case 8:
            str = `0o${str}`;
            break;
          case 16:
            str = `0x${str}`;
            break;
        }
        const n2 = BigInt(str);
        return sign === "-" ? BigInt(-1) * n2 : n2;
      }
      const n = parseInt(str, radix);
      return sign === "-" ? -1 * n : n;
    }
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value)) {
        const str = value.toString(radix);
        return value < 0 ? "-" + prefix + str.substr(1) : prefix + str;
      }
      return stringifyNumber.stringifyNumber(node);
    }
    var intBin = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 2, opt),
      stringify: (node) => intStringify(node, 2, "0b")
    };
    var intOct = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 1, 8, opt),
      stringify: (node) => intStringify(node, 8, "0")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports2.int = int;
    exports2.intBin = intBin;
    exports2.intHex = intHex;
    exports2.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/set.js
var require_set = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/set.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSet = class _YAMLSet extends YAMLMap.YAMLMap {
      constructor(schema) {
        super(schema);
        this.tag = _YAMLSet.tag;
      }
      add(key) {
        let pair;
        if (identity.isPair(key))
          pair = key;
        else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
          pair = new Pair.Pair(key.key, null);
        else
          pair = new Pair.Pair(key, null);
        const prev = YAMLMap.findPair(this.items, pair.key);
        if (!prev)
          this.items.push(pair);
      }
      /**
       * If `keepPair` is `true`, returns the Pair matching `key`.
       * Otherwise, returns the value of that Pair's key.
       */
      get(key, keepPair) {
        const pair = YAMLMap.findPair(this.items, key);
        return !keepPair && identity.isPair(pair) ? identity.isScalar(pair.key) ? pair.key.value : pair.key : pair;
      }
      set(key, value) {
        if (typeof value !== "boolean")
          throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
        const prev = YAMLMap.findPair(this.items, key);
        if (prev && !value) {
          this.items.splice(this.items.indexOf(prev), 1);
        } else if (!prev && value) {
          this.items.push(new Pair.Pair(key));
        }
      }
      toJSON(_, ctx) {
        return super.toJSON(_, ctx, Set);
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        if (this.hasAllNullValues(true))
          return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
        else
          throw new Error("Set items must all have null values");
      }
      static from(schema, iterable, ctx) {
        const { replacer } = ctx;
        const set2 = new this(schema);
        if (iterable && Symbol.iterator in Object(iterable))
          for (let value of iterable) {
            if (typeof replacer === "function")
              value = replacer.call(iterable, value, value);
            set2.items.push(Pair.createPair(value, null, ctx));
          }
        return set2;
      }
    };
    YAMLSet.tag = "tag:yaml.org,2002:set";
    var set = {
      collection: "map",
      identify: (value) => value instanceof Set,
      nodeClass: YAMLSet,
      default: false,
      tag: "tag:yaml.org,2002:set",
      createNode: (schema, iterable, ctx) => YAMLSet.from(schema, iterable, ctx),
      resolve(map, onError) {
        if (identity.isMap(map)) {
          if (map.hasAllNullValues(true))
            return Object.assign(new YAMLSet(), map);
          else
            onError("Set items must all have null values");
        } else
          onError("Expected a mapping for this tag");
        return map;
      }
    };
    exports2.YAMLSet = YAMLSet;
    exports2.set = set;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/timestamp.js
var require_timestamp = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/timestamp.js"(exports2) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    function parseSexagesimal(str, asBigInt) {
      const sign = str[0];
      const parts = sign === "-" || sign === "+" ? str.substring(1) : str;
      const num = (n) => asBigInt ? BigInt(n) : Number(n);
      const res = parts.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
      return sign === "-" ? num(-1) * res : res;
    }
    function stringifySexagesimal(node) {
      let { value } = node;
      let num = (n) => n;
      if (typeof value === "bigint")
        num = (n) => BigInt(n);
      else if (isNaN(value) || !isFinite(value))
        return stringifyNumber.stringifyNumber(node);
      let sign = "";
      if (value < 0) {
        sign = "-";
        value *= num(-1);
      }
      const _60 = num(60);
      const parts = [value % _60];
      if (value < 60) {
        parts.unshift(0);
      } else {
        value = (value - parts[0]) / _60;
        parts.unshift(value % _60);
        if (value >= 60) {
          value = (value - parts[0]) / _60;
          parts.unshift(value);
        }
      }
      return sign + parts.map((n) => String(n).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
    }
    var intTime = {
      identify: (value) => typeof value === "bigint" || Number.isInteger(value),
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
      resolve: (str, _onError, { intAsBigInt }) => parseSexagesimal(str, intAsBigInt),
      stringify: stringifySexagesimal
    };
    var floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str) => parseSexagesimal(str, false),
      stringify: stringifySexagesimal
    };
    var timestamp = {
      identify: (value) => value instanceof Date,
      default: true,
      tag: "tag:yaml.org,2002:timestamp",
      // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
      // may be omitted altogether, resulting in a date format. In such a case, the time part is
      // assumed to be 00:00:00Z (start of day, UTC).
      test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
      resolve(str) {
        const match = str.match(timestamp.test);
        if (!match)
          throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
        const [, year, month, day, hour, minute, second] = match.map(Number);
        const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
        let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
        const tz = match[8];
        if (tz && tz !== "Z") {
          let d = parseSexagesimal(tz, false);
          if (Math.abs(d) < 30)
            d *= 60;
          date -= 6e4 * d;
        }
        return new Date(date);
      },
      stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
    };
    exports2.floatTime = floatTime;
    exports2.intTime = intTime;
    exports2.timestamp = timestamp;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/schema.js
var require_schema3 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/schema.js"(exports2) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var binary = require_binary();
    var bool = require_bool2();
    var float = require_float2();
    var int = require_int2();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var set = require_set();
    var timestamp = require_timestamp();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.trueTag,
      bool.falseTag,
      int.intBin,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float,
      binary.binary,
      merge.merge,
      omap.omap,
      pairs.pairs,
      set.set,
      timestamp.intTime,
      timestamp.floatTime,
      timestamp.timestamp
    ];
    exports2.schema = schema;
  }
});

// node_modules/yaml/dist/schema/tags.js
var require_tags = __commonJS({
  "node_modules/yaml/dist/schema/tags.js"(exports2) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = require_schema();
    var schema$1 = require_schema2();
    var binary = require_binary();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var schema$2 = require_schema3();
    var set = require_set();
    var timestamp = require_timestamp();
    var schemas = /* @__PURE__ */ new Map([
      ["core", schema.schema],
      ["failsafe", [map.map, seq.seq, string.string]],
      ["json", schema$1.schema],
      ["yaml11", schema$2.schema],
      ["yaml-1.1", schema$2.schema]
    ]);
    var tagsByName = {
      binary: binary.binary,
      bool: bool.boolTag,
      float: float.float,
      floatExp: float.floatExp,
      floatNaN: float.floatNaN,
      floatTime: timestamp.floatTime,
      int: int.int,
      intHex: int.intHex,
      intOct: int.intOct,
      intTime: timestamp.intTime,
      map: map.map,
      merge: merge.merge,
      null: _null.nullTag,
      omap: omap.omap,
      pairs: pairs.pairs,
      seq: seq.seq,
      set: set.set,
      timestamp: timestamp.timestamp
    };
    var coreKnownTags = {
      "tag:yaml.org,2002:binary": binary.binary,
      "tag:yaml.org,2002:merge": merge.merge,
      "tag:yaml.org,2002:omap": omap.omap,
      "tag:yaml.org,2002:pairs": pairs.pairs,
      "tag:yaml.org,2002:set": set.set,
      "tag:yaml.org,2002:timestamp": timestamp.timestamp
    };
    function getTags(customTags, schemaName, addMergeTag) {
      const schemaTags = schemas.get(schemaName);
      if (schemaTags && !customTags) {
        return addMergeTag && !schemaTags.includes(merge.merge) ? schemaTags.concat(merge.merge) : schemaTags.slice();
      }
      let tags = schemaTags;
      if (!tags) {
        if (Array.isArray(customTags))
          tags = [];
        else {
          const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
        }
      }
      if (Array.isArray(customTags)) {
        for (const tag of customTags)
          tags = tags.concat(tag);
      } else if (typeof customTags === "function") {
        tags = customTags(tags.slice());
      }
      if (addMergeTag)
        tags = tags.concat(merge.merge);
      return tags.reduce((tags2, tag) => {
        const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
        if (!tagObj) {
          const tagName = JSON.stringify(tag);
          const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
        }
        if (!tags2.includes(tagObj))
          tags2.push(tagObj);
        return tags2;
      }, []);
    }
    exports2.coreKnownTags = coreKnownTags;
    exports2.getTags = getTags;
  }
});

// node_modules/yaml/dist/schema/Schema.js
var require_Schema = __commonJS({
  "node_modules/yaml/dist/schema/Schema.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var map = require_map();
    var seq = require_seq();
    var string = require_string();
    var tags = require_tags();
    var sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    var Schema = class _Schema {
      constructor({ compat, customTags, merge, resolveKnownTags, schema, sortMapEntries, toStringDefaults }) {
        this.compat = Array.isArray(compat) ? tags.getTags(compat, "compat") : compat ? tags.getTags(null, compat) : null;
        this.name = typeof schema === "string" && schema || "core";
        this.knownTags = resolveKnownTags ? tags.coreKnownTags : {};
        this.tags = tags.getTags(customTags, this.name, merge);
        this.toStringOptions = toStringDefaults ?? null;
        Object.defineProperty(this, identity.MAP, { value: map.map });
        Object.defineProperty(this, identity.SCALAR, { value: string.string });
        Object.defineProperty(this, identity.SEQ, { value: seq.seq });
        this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
      }
      clone() {
        const copy = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
        copy.tags = this.tags.slice();
        return copy;
      }
    };
    exports2.Schema = Schema;
  }
});

// node_modules/yaml/dist/stringify/stringifyDocument.js
var require_stringifyDocument = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyDocument.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var stringify = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyDocument(doc, options) {
      const lines = [];
      let hasDirectives = options.directives === true;
      if (options.directives !== false && doc.directives) {
        const dir = doc.directives.toString(doc);
        if (dir) {
          lines.push(dir);
          hasDirectives = true;
        } else if (doc.directives.docStart)
          hasDirectives = true;
      }
      if (hasDirectives)
        lines.push("---");
      const ctx = stringify.createStringifyContext(doc, options);
      const { commentString } = ctx.options;
      if (doc.commentBefore) {
        if (lines.length !== 1)
          lines.unshift("");
        const cs = commentString(doc.commentBefore);
        lines.unshift(stringifyComment.indentComment(cs, ""));
      }
      let chompKeep = false;
      let contentComment = null;
      if (doc.contents) {
        if (identity.isNode(doc.contents)) {
          if (doc.contents.spaceBefore && hasDirectives)
            lines.push("");
          if (doc.contents.commentBefore) {
            const cs = commentString(doc.contents.commentBefore);
            lines.push(stringifyComment.indentComment(cs, ""));
          }
          ctx.forceBlockIndent = !!doc.comment;
          contentComment = doc.contents.comment;
        }
        const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
        let body = stringify.stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
        if (contentComment)
          body += stringifyComment.lineComment(body, "", commentString(contentComment));
        if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
          lines[lines.length - 1] = `--- ${body}`;
        } else
          lines.push(body);
      } else {
        lines.push(stringify.stringify(doc.contents, ctx));
      }
      if (doc.directives?.docEnd) {
        if (doc.comment) {
          const cs = commentString(doc.comment);
          if (cs.includes("\n")) {
            lines.push("...");
            lines.push(stringifyComment.indentComment(cs, ""));
          } else {
            lines.push(`... ${cs}`);
          }
        } else {
          lines.push("...");
        }
      } else {
        let dc = doc.comment;
        if (dc && chompKeep)
          dc = dc.replace(/^\n+/, "");
        if (dc) {
          if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
            lines.push("");
          lines.push(stringifyComment.indentComment(commentString(dc), ""));
        }
      }
      return lines.join("\n") + "\n";
    }
    exports2.stringifyDocument = stringifyDocument;
  }
});

// node_modules/yaml/dist/doc/Document.js
var require_Document = __commonJS({
  "node_modules/yaml/dist/doc/Document.js"(exports2) {
    "use strict";
    var Alias = require_Alias();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var toJS = require_toJS();
    var Schema = require_Schema();
    var stringifyDocument = require_stringifyDocument();
    var anchors = require_anchors();
    var applyReviver = require_applyReviver();
    var createNode = require_createNode();
    var directives = require_directives();
    var Document2 = class _Document {
      constructor(value, replacer, options) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const opt = Object.assign({
          intAsBigInt: false,
          keepSourceTokens: false,
          logLevel: "warn",
          prettyErrors: true,
          strict: true,
          stringKeys: false,
          uniqueKeys: true,
          version: "1.2"
        }, options);
        this.options = opt;
        let { version } = opt;
        if (options?._directives) {
          this.directives = options._directives.atDocument();
          if (this.directives.yaml.explicit)
            version = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version });
        this.setSchema(version, options);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options);
      }
      /**
       * Create a deep copy of this Document and its contents.
       *
       * Custom Node values that inherit from `Object` still refer to their original instances.
       */
      clone() {
        const copy = Object.create(_Document.prototype, {
          [identity.NODE_TYPE]: { value: identity.DOC }
        });
        copy.commentBefore = this.commentBefore;
        copy.comment = this.comment;
        copy.errors = this.errors.slice();
        copy.warnings = this.warnings.slice();
        copy.options = Object.assign({}, this.options);
        if (this.directives)
          copy.directives = this.directives.clone();
        copy.schema = this.schema.clone();
        copy.contents = identity.isNode(this.contents) ? this.contents.clone(copy.schema) : this.contents;
        if (this.range)
          copy.range = this.range.slice();
        return copy;
      }
      /** Adds a value to the document. */
      add(value) {
        if (assertCollection(this.contents))
          this.contents.add(value);
      }
      /** Adds a value to the document. */
      addIn(path2, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path2, value);
      }
      /**
       * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
       *
       * If `node` already has an anchor, `name` is ignored.
       * Otherwise, the `node.anchor` value will be set to `name`,
       * or if an anchor with that name is already present in the document,
       * `name` will be used as a prefix for a new unique anchor.
       * If `name` is undefined, the generated anchor will use 'a' as a prefix.
       */
      createAlias(node, name) {
        if (!node.anchor) {
          const prev = anchors.anchorNames(this);
          node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          !name || prev.has(name) ? anchors.findNewAnchor(name || "a", prev) : name;
        }
        return new Alias.Alias(node.anchor);
      }
      createNode(value, replacer, options) {
        let _replacer = void 0;
        if (typeof replacer === "function") {
          value = replacer.call({ "": value }, "", value);
          _replacer = replacer;
        } else if (Array.isArray(replacer)) {
          const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
          const asStr = replacer.filter(keyToStr).map(String);
          if (asStr.length > 0)
            replacer = replacer.concat(asStr);
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options ?? {};
        const { onAnchor, setAnchors, sourceObjects } = anchors.createNodeAnchors(
          this,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          anchorPrefix || "a"
        );
        const ctx = {
          aliasDuplicateObjects: aliasDuplicateObjects ?? true,
          keepUndefined: keepUndefined ?? false,
          onAnchor,
          onTagObj,
          replacer: _replacer,
          schema: this.schema,
          sourceObjects
        };
        const node = createNode.createNode(value, tag, ctx);
        if (flow && identity.isCollection(node))
          node.flow = true;
        setAnchors();
        return node;
      }
      /**
       * Convert a key and a value into a `Pair` using the current schema,
       * recursively wrapping all values as `Scalar` or `Collection` nodes.
       */
      createPair(key, value, options = {}) {
        const k = this.createNode(key, null, options);
        const v = this.createNode(value, null, options);
        return new Pair.Pair(k, v);
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        return assertCollection(this.contents) ? this.contents.delete(key) : false;
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path2) {
        if (Collection.isEmptyPath(path2)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path2) : false;
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      get(key, keepScalar) {
        return identity.isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
      }
      /**
       * Returns item at `path`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path2, keepScalar) {
        if (Collection.isEmptyPath(path2))
          return !keepScalar && identity.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity.isCollection(this.contents) ? this.contents.getIn(path2, keepScalar) : void 0;
      }
      /**
       * Checks if the document includes a value with the key `key`.
       */
      has(key) {
        return identity.isCollection(this.contents) ? this.contents.has(key) : false;
      }
      /**
       * Checks if the document includes a value at `path`.
       */
      hasIn(path2) {
        if (Collection.isEmptyPath(path2))
          return this.contents !== void 0;
        return identity.isCollection(this.contents) ? this.contents.hasIn(path2) : false;
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      set(key, value) {
        if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, [key], value);
        } else if (assertCollection(this.contents)) {
          this.contents.set(key, value);
        }
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path2, value) {
        if (Collection.isEmptyPath(path2)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path2), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path2, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version, options = {}) {
        if (typeof version === "number")
          version = String(version);
        let opt;
        switch (version) {
          case "1.1":
            if (this.directives)
              this.directives.yaml.version = "1.1";
            else
              this.directives = new directives.Directives({ version: "1.1" });
            opt = { resolveKnownTags: false, schema: "yaml-1.1" };
            break;
          case "1.2":
          case "next":
            if (this.directives)
              this.directives.yaml.version = version;
            else
              this.directives = new directives.Directives({ version });
            opt = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt = null;
            break;
          default: {
            const sv = JSON.stringify(version);
            throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
          }
        }
        if (options.schema instanceof Object)
          this.schema = options.schema;
        else if (opt)
          this.schema = new Schema.Schema(Object.assign(opt, options));
        else
          throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
      }
      // json & jsonArg are only used from toJSON()
      toJS({ json, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc: this,
          keep: !json,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this.contents, jsonArg ?? "", ctx);
        if (typeof onAnchor === "function")
          for (const { count, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
      /**
       * A JSON representation of the document `contents`.
       *
       * @param jsonArg Used by `JSON.stringify` to indicate the array index or
       *   property name.
       */
      toJSON(jsonArg, onAnchor) {
        return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
      }
      /** A YAML representation of the document. */
      toString(options = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options && (!Number.isInteger(options.indent) || Number(options.indent) <= 0)) {
          const s = JSON.stringify(options.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s}`);
        }
        return stringifyDocument.stringifyDocument(this, options);
      }
    };
    function assertCollection(contents) {
      if (identity.isCollection(contents))
        return true;
      throw new Error("Expected a YAML collection as document contents");
    }
    exports2.Document = Document2;
  }
});

// node_modules/yaml/dist/errors.js
var require_errors = __commonJS({
  "node_modules/yaml/dist/errors.js"(exports2) {
    "use strict";
    var YAMLError = class extends Error {
      constructor(name, pos, code, message) {
        super();
        this.name = name;
        this.code = code;
        this.message = message;
        this.pos = pos;
      }
    };
    var YAMLParseError = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLParseError", pos, code, message);
      }
    };
    var YAMLWarning = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLWarning", pos, code, message);
      }
    };
    var prettifyError = (src, lc) => (error) => {
      if (error.pos[0] === -1)
        return;
      error.linePos = error.pos.map((pos) => lc.linePos(pos));
      const { line, col } = error.linePos[0];
      error.message += ` at line ${line}, column ${col}`;
      let ci = col - 1;
      let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
      if (ci >= 60 && lineStr.length > 80) {
        const trimStart = Math.min(ci - 39, lineStr.length - 79);
        lineStr = "\u2026" + lineStr.substring(trimStart);
        ci -= trimStart - 1;
      }
      if (lineStr.length > 80)
        lineStr = lineStr.substring(0, 79) + "\u2026";
      if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
        let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
        if (prev.length > 80)
          prev = prev.substring(0, 79) + "\u2026\n";
        lineStr = prev + lineStr;
      }
      if (/[^ ]/.test(lineStr)) {
        let count = 1;
        const end = error.linePos[1];
        if (end?.line === line && end.col > col) {
          count = Math.max(1, Math.min(end.col - col, 80 - ci));
        }
        const pointer = " ".repeat(ci) + "^".repeat(count);
        error.message += `:

${lineStr}
${pointer}
`;
      }
    };
    exports2.YAMLError = YAMLError;
    exports2.YAMLParseError = YAMLParseError;
    exports2.YAMLWarning = YAMLWarning;
    exports2.prettifyError = prettifyError;
  }
});

// node_modules/yaml/dist/compose/resolve-props.js
var require_resolve_props = __commonJS({
  "node_modules/yaml/dist/compose/resolve-props.js"(exports2) {
    "use strict";
    function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
      let spaceBefore = false;
      let atNewline = startOnNewline;
      let hasSpace = startOnNewline;
      let comment = "";
      let commentSep = "";
      let hasNewline = false;
      let reqSpace = false;
      let tab = null;
      let anchor = null;
      let tag = null;
      let newlineAfterProp = null;
      let comma = null;
      let found = null;
      let start = null;
      for (const token of tokens) {
        if (reqSpace) {
          if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
            onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
          reqSpace = false;
        }
        if (tab) {
          if (atNewline && token.type !== "comment" && token.type !== "newline") {
            onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
          }
          tab = null;
        }
        switch (token.type) {
          case "space":
            if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
              tab = token;
            }
            hasSpace = true;
            break;
          case "comment": {
            if (!hasSpace)
              onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
            const cb = token.source.substring(1) || " ";
            if (!comment)
              comment = cb;
            else
              comment += commentSep + cb;
            commentSep = "";
            atNewline = false;
            break;
          }
          case "newline":
            if (atNewline) {
              if (comment)
                comment += token.source;
              else if (!found || indicator !== "seq-item-ind")
                spaceBefore = true;
            } else
              commentSep += token.source;
            atNewline = true;
            hasNewline = true;
            if (anchor || tag)
              newlineAfterProp = token;
            hasSpace = true;
            break;
          case "anchor":
            if (anchor)
              onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
            if (token.source.endsWith(":"))
              onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
            anchor = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          case "tag": {
            if (tag)
              onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
            tag = token;
            start ?? (start = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          }
          case indicator:
            if (anchor || tag)
              onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
            if (found)
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
            found = token;
            atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
            hasSpace = false;
            break;
          case "comma":
            if (flow) {
              if (comma)
                onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
              comma = token;
              atNewline = false;
              hasSpace = false;
              break;
            }
          // else fallthrough
          default:
            onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
            atNewline = false;
            hasSpace = false;
        }
      }
      const last = tokens[tokens.length - 1];
      const end = last ? last.offset + last.source.length : offset;
      if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
        onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      }
      if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      return {
        comma,
        found,
        spaceBefore,
        comment,
        hasNewline,
        anchor,
        tag,
        newlineAfterProp,
        end,
        start: start ?? end
      };
    }
    exports2.resolveProps = resolveProps;
  }
});

// node_modules/yaml/dist/compose/util-contains-newline.js
var require_util_contains_newline = __commonJS({
  "node_modules/yaml/dist/compose/util-contains-newline.js"(exports2) {
    "use strict";
    function containsNewline(key) {
      if (!key)
        return null;
      switch (key.type) {
        case "alias":
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          if (key.source.includes("\n"))
            return true;
          if (key.end) {
            for (const st of key.end)
              if (st.type === "newline")
                return true;
          }
          return false;
        case "flow-collection":
          for (const it of key.items) {
            for (const st of it.start)
              if (st.type === "newline")
                return true;
            if (it.sep) {
              for (const st of it.sep)
                if (st.type === "newline")
                  return true;
            }
            if (containsNewline(it.key) || containsNewline(it.value))
              return true;
          }
          return false;
        default:
          return true;
      }
    }
    exports2.containsNewline = containsNewline;
  }
});

// node_modules/yaml/dist/compose/util-flow-indent-check.js
var require_util_flow_indent_check = __commonJS({
  "node_modules/yaml/dist/compose/util-flow-indent-check.js"(exports2) {
    "use strict";
    var utilContainsNewline = require_util_contains_newline();
    function flowIndentCheck(indent, fc, onError) {
      if (fc?.type === "flow-collection") {
        const end = fc.end[0];
        if (end.indent === indent && (end.source === "]" || end.source === "}") && utilContainsNewline.containsNewline(fc)) {
          const msg = "Flow end indicator should be more indented than parent";
          onError(end, "BAD_INDENT", msg, true);
        }
      }
    }
    exports2.flowIndentCheck = flowIndentCheck;
  }
});

// node_modules/yaml/dist/compose/util-map-includes.js
var require_util_map_includes = __commonJS({
  "node_modules/yaml/dist/compose/util-map-includes.js"(exports2) {
    "use strict";
    var identity = require_identity();
    function mapIncludes(ctx, items, search) {
      const { uniqueKeys } = ctx.options;
      if (uniqueKeys === false)
        return false;
      const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || identity.isScalar(a) && identity.isScalar(b) && a.value === b.value;
      return items.some((pair) => isEqual(pair.key, search));
    }
    exports2.mapIncludes = mapIncludes;
  }
});

// node_modules/yaml/dist/compose/resolve-block-map.js
var require_resolve_block_map = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-map.js"(exports2) {
    "use strict";
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    var utilMapIncludes = require_util_map_includes();
    var startColMsg = "All mapping items must start at the same column";
    function resolveBlockMap({ composeNode, composeEmptyNode }, ctx, bm, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLMap.YAMLMap;
      const map = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      let offset = bm.offset;
      let commentEnd = null;
      for (const collItem of bm.items) {
        const { start, key, sep, value } = collItem;
        const keyProps = resolveProps.resolveProps(start, {
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: bm.indent,
          startOnNewline: true
        });
        const implicitKey = !keyProps.found;
        if (implicitKey) {
          if (key) {
            if (key.type === "block-seq")
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
            else if ("indent" in key && key.indent !== bm.indent)
              onError(offset, "BAD_INDENT", startColMsg);
          }
          if (!keyProps.anchor && !keyProps.tag && !sep) {
            commentEnd = keyProps.end;
            if (keyProps.comment) {
              if (map.comment)
                map.comment += "\n" + keyProps.comment;
              else
                map.comment = keyProps.comment;
            }
            continue;
          }
          if (keyProps.newlineAfterProp || utilContainsNewline.containsNewline(key)) {
            onError(key ?? start[start.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
          }
        } else if (keyProps.found?.indent !== bm.indent) {
          onError(offset, "BAD_INDENT", startColMsg);
        }
        ctx.atKey = true;
        const keyStart = keyProps.end;
        const keyNode = key ? composeNode(ctx, key, keyProps, onError) : composeEmptyNode(ctx, keyStart, start, null, keyProps, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bm.indent, key, onError);
        ctx.atKey = false;
        if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        const valueProps = resolveProps.resolveProps(sep ?? [], {
          indicator: "map-value-ind",
          next: value,
          offset: keyNode.range[2],
          onError,
          parentIndent: bm.indent,
          startOnNewline: !key || key.type === "block-scalar"
        });
        offset = valueProps.end;
        if (valueProps.found) {
          if (implicitKey) {
            if (value?.type === "block-map" && !valueProps.hasNewline)
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
            if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
              onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep, null, valueProps, onError);
          if (ctx.schema.compat)
            utilFlowIndentCheck.flowIndentCheck(bm.indent, value, onError);
          offset = valueNode.range[2];
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        } else {
          if (implicitKey)
            onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
          if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        }
      }
      if (commentEnd && commentEnd < offset)
        onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
      map.range = [bm.offset, offset, commentEnd ?? offset];
      return map;
    }
    exports2.resolveBlockMap = resolveBlockMap;
  }
});

// node_modules/yaml/dist/compose/resolve-block-seq.js
var require_resolve_block_seq = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-seq.js"(exports2) {
    "use strict";
    var YAMLSeq = require_YAMLSeq();
    var resolveProps = require_resolve_props();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    function resolveBlockSeq({ composeNode, composeEmptyNode }, ctx, bs, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLSeq.YAMLSeq;
      const seq = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = bs.offset;
      let commentEnd = null;
      for (const { start, value } of bs.items) {
        const props = resolveProps.resolveProps(start, {
          indicator: "seq-item-ind",
          next: value,
          offset,
          onError,
          parentIndent: bs.indent,
          startOnNewline: true
        });
        if (!props.found) {
          if (props.anchor || props.tag || value) {
            if (value?.type === "block-seq")
              onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
            else
              onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
          } else {
            commentEnd = props.end;
            if (props.comment)
              seq.comment = props.comment;
            continue;
          }
        }
        const node = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start, null, props, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bs.indent, value, onError);
        offset = node.range[2];
        seq.items.push(node);
      }
      seq.range = [bs.offset, offset, commentEnd ?? offset];
      return seq;
    }
    exports2.resolveBlockSeq = resolveBlockSeq;
  }
});

// node_modules/yaml/dist/compose/resolve-end.js
var require_resolve_end = __commonJS({
  "node_modules/yaml/dist/compose/resolve-end.js"(exports2) {
    "use strict";
    function resolveEnd(end, offset, reqSpace, onError) {
      let comment = "";
      if (end) {
        let hasSpace = false;
        let sep = "";
        for (const token of end) {
          const { source, type } = token;
          switch (type) {
            case "space":
              hasSpace = true;
              break;
            case "comment": {
              if (reqSpace && !hasSpace)
                onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
              const cb = source.substring(1) || " ";
              if (!comment)
                comment = cb;
              else
                comment += sep + cb;
              sep = "";
              break;
            }
            case "newline":
              if (comment)
                sep += source;
              hasSpace = true;
              break;
            default:
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
          }
          offset += source.length;
        }
      }
      return { comment, offset };
    }
    exports2.resolveEnd = resolveEnd;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-collection.js
var require_resolve_flow_collection = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-collection.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilMapIncludes = require_util_map_includes();
    var blockMsg = "Block collections are not allowed within flow collections";
    var isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
    function resolveFlowCollection({ composeNode, composeEmptyNode }, ctx, fc, onError, tag) {
      const isMap = fc.start.source === "{";
      const fcName = isMap ? "flow map" : "flow sequence";
      const NodeClass = tag?.nodeClass ?? (isMap ? YAMLMap.YAMLMap : YAMLSeq.YAMLSeq);
      const coll = new NodeClass(ctx.schema);
      coll.flow = true;
      const atRoot = ctx.atRoot;
      if (atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = fc.offset + fc.start.source.length;
      for (let i = 0; i < fc.items.length; ++i) {
        const collItem = fc.items[i];
        const { start, key, sep, value } = collItem;
        const props = resolveProps.resolveProps(start, {
          flow: fcName,
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: fc.indent,
          startOnNewline: false
        });
        if (!props.found) {
          if (!props.anchor && !props.tag && !sep && !value) {
            if (i === 0 && props.comma)
              onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
            else if (i < fc.items.length - 1)
              onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
            if (props.comment) {
              if (coll.comment)
                coll.comment += "\n" + props.comment;
              else
                coll.comment = props.comment;
            }
            offset = props.end;
            continue;
          }
          if (!isMap && ctx.options.strict && utilContainsNewline.containsNewline(key))
            onError(
              key,
              // checked by containsNewline()
              "MULTILINE_IMPLICIT_KEY",
              "Implicit keys of flow sequence pairs need to be on a single line"
            );
        }
        if (i === 0) {
          if (props.comma)
            onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        } else {
          if (!props.comma)
            onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
          if (props.comment) {
            let prevItemComment = "";
            loop: for (const st of start) {
              switch (st.type) {
                case "comma":
                case "space":
                  break;
                case "comment":
                  prevItemComment = st.source.substring(1);
                  break loop;
                default:
                  break loop;
              }
            }
            if (prevItemComment) {
              let prev = coll.items[coll.items.length - 1];
              if (identity.isPair(prev))
                prev = prev.value ?? prev.key;
              if (prev.comment)
                prev.comment += "\n" + prevItemComment;
              else
                prev.comment = prevItemComment;
              props.comment = props.comment.substring(prevItemComment.length + 1);
            }
          }
        }
        if (!isMap && !sep && !props.found) {
          const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep, null, props, onError);
          coll.items.push(valueNode);
          offset = valueNode.range[2];
          if (isBlock(value))
            onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
        } else {
          ctx.atKey = true;
          const keyStart = props.end;
          const keyNode = key ? composeNode(ctx, key, props, onError) : composeEmptyNode(ctx, keyStart, start, null, props, onError);
          if (isBlock(key))
            onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
          ctx.atKey = false;
          const valueProps = resolveProps.resolveProps(sep ?? [], {
            flow: fcName,
            indicator: "map-value-ind",
            next: value,
            offset: keyNode.range[2],
            onError,
            parentIndent: fc.indent,
            startOnNewline: false
          });
          if (valueProps.found) {
            if (!isMap && !props.found && ctx.options.strict) {
              if (sep)
                for (const st of sep) {
                  if (st === valueProps.found)
                    break;
                  if (st.type === "newline") {
                    onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                    break;
                  }
                }
              if (props.start < valueProps.found.offset - 1024)
                onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
            }
          } else if (value) {
            if ("source" in value && value.source?.[0] === ":")
              onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
            else
              onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep, null, valueProps, onError) : null;
          if (valueNode) {
            if (isBlock(value))
              onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
          } else if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          if (isMap) {
            const map = coll;
            if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
              onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
            map.items.push(pair);
          } else {
            const map = new YAMLMap.YAMLMap(ctx.schema);
            map.flow = true;
            map.items.push(pair);
            const endRange = (valueNode ?? keyNode).range;
            map.range = [keyNode.range[0], endRange[1], endRange[2]];
            coll.items.push(map);
          }
          offset = valueNode ? valueNode.range[2] : valueProps.end;
        }
      }
      const expectedEnd = isMap ? "}" : "]";
      const [ce, ...ee] = fc.end;
      let cePos = offset;
      if (ce?.source === expectedEnd)
        cePos = ce.offset + ce.source.length;
      else {
        const name = fcName[0].toUpperCase() + fcName.substring(1);
        const msg = atRoot ? `${name} must end with a ${expectedEnd}` : `${name} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
        onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
        if (ce && ce.source.length !== 1)
          ee.unshift(ce);
      }
      if (ee.length > 0) {
        const end = resolveEnd.resolveEnd(ee, cePos, ctx.options.strict, onError);
        if (end.comment) {
          if (coll.comment)
            coll.comment += "\n" + end.comment;
          else
            coll.comment = end.comment;
        }
        coll.range = [fc.offset, cePos, end.offset];
      } else {
        coll.range = [fc.offset, cePos, cePos];
      }
      return coll;
    }
    exports2.resolveFlowCollection = resolveFlowCollection;
  }
});

// node_modules/yaml/dist/compose/compose-collection.js
var require_compose_collection = __commonJS({
  "node_modules/yaml/dist/compose/compose-collection.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveBlockMap = require_resolve_block_map();
    var resolveBlockSeq = require_resolve_block_seq();
    var resolveFlowCollection = require_resolve_flow_collection();
    function resolveCollection(CN, ctx, token, onError, tagName, tag) {
      const coll = token.type === "block-map" ? resolveBlockMap.resolveBlockMap(CN, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq.resolveBlockSeq(CN, ctx, token, onError, tag) : resolveFlowCollection.resolveFlowCollection(CN, ctx, token, onError, tag);
      const Coll = coll.constructor;
      if (tagName === "!" || tagName === Coll.tagName) {
        coll.tag = Coll.tagName;
        return coll;
      }
      if (tagName)
        coll.tag = tagName;
      return coll;
    }
    function composeCollection(CN, ctx, token, props, onError) {
      const tagToken = props.tag;
      const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
      if (token.type === "block-seq") {
        const { anchor, newlineAfterProp: nl } = props;
        const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
        if (lastProp && (!nl || nl.offset < lastProp.offset)) {
          const message = "Missing newline after block sequence props";
          onError(lastProp, "MISSING_CHAR", message);
        }
      }
      const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
      if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap.YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.YAMLSeq.tagName && expType === "seq") {
        return resolveCollection(CN, ctx, token, onError, tagName);
      }
      let tag = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
      if (!tag) {
        const kt = ctx.schema.knownTags[tagName];
        if (kt?.collection === expType) {
          ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
          tag = kt;
        } else {
          if (kt) {
            onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
          } else {
            onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
          }
          return resolveCollection(CN, ctx, token, onError, tagName);
        }
      }
      const coll = resolveCollection(CN, ctx, token, onError, tagName, tag);
      const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
      const node = identity.isNode(res) ? res : new Scalar.Scalar(res);
      node.range = coll.range;
      node.tag = tagName;
      if (tag?.format)
        node.format = tag.format;
      return node;
    }
    exports2.composeCollection = composeCollection;
  }
});

// node_modules/yaml/dist/compose/resolve-block-scalar.js
var require_resolve_block_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-scalar.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    function resolveBlockScalar(ctx, scalar, onError) {
      const start = scalar.offset;
      const header = parseBlockScalarHeader(scalar, ctx.options.strict, onError);
      if (!header)
        return { value: "", type: null, comment: "", range: [start, start, start] };
      const type = header.mode === ">" ? Scalar.Scalar.BLOCK_FOLDED : Scalar.Scalar.BLOCK_LITERAL;
      const lines = scalar.source ? splitLines(scalar.source) : [];
      let chompStart = lines.length;
      for (let i = lines.length - 1; i >= 0; --i) {
        const content = lines[i][1];
        if (content === "" || content === "\r")
          chompStart = i;
        else
          break;
      }
      if (chompStart === 0) {
        const value2 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
        let end2 = start + header.length;
        if (scalar.source)
          end2 += scalar.source.length;
        return { value: value2, type, comment: header.comment, range: [start, end2, end2] };
      }
      let trimIndent = scalar.indent + header.indent;
      let offset = scalar.offset + header.length;
      let contentStart = 0;
      for (let i = 0; i < chompStart; ++i) {
        const [indent, content] = lines[i];
        if (content === "" || content === "\r") {
          if (header.indent === 0 && indent.length > trimIndent)
            trimIndent = indent.length;
        } else {
          if (indent.length < trimIndent) {
            const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
            onError(offset + indent.length, "MISSING_CHAR", message);
          }
          if (header.indent === 0)
            trimIndent = indent.length;
          contentStart = i;
          if (trimIndent === 0 && !ctx.atRoot) {
            const message = "Block scalar values in collections must be indented";
            onError(offset, "BAD_INDENT", message);
          }
          break;
        }
        offset += indent.length + content.length + 1;
      }
      for (let i = lines.length - 1; i >= chompStart; --i) {
        if (lines[i][0].length > trimIndent)
          chompStart = i + 1;
      }
      let value = "";
      let sep = "";
      let prevMoreIndented = false;
      for (let i = 0; i < contentStart; ++i)
        value += lines[i][0].slice(trimIndent) + "\n";
      for (let i = contentStart; i < chompStart; ++i) {
        let [indent, content] = lines[i];
        offset += indent.length + content.length + 1;
        const crlf = content[content.length - 1] === "\r";
        if (crlf)
          content = content.slice(0, -1);
        if (content && indent.length < trimIndent) {
          const src = header.indent ? "explicit indentation indicator" : "first line";
          const message = `Block scalar lines must not be less indented than their ${src}`;
          onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
          indent = "";
        }
        if (type === Scalar.Scalar.BLOCK_LITERAL) {
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
        } else if (indent.length > trimIndent || content[0] === "	") {
          if (sep === " ")
            sep = "\n";
          else if (!prevMoreIndented && sep === "\n")
            sep = "\n\n";
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
          prevMoreIndented = true;
        } else if (content === "") {
          if (sep === "\n")
            value += "\n";
          else
            sep = "\n";
        } else {
          value += sep + content;
          sep = " ";
          prevMoreIndented = false;
        }
      }
      switch (header.chomp) {
        case "-":
          break;
        case "+":
          for (let i = chompStart; i < lines.length; ++i)
            value += "\n" + lines[i][0].slice(trimIndent);
          if (value[value.length - 1] !== "\n")
            value += "\n";
          break;
        default:
          value += "\n";
      }
      const end = start + header.length + scalar.source.length;
      return { value, type, comment: header.comment, range: [start, end, end] };
    }
    function parseBlockScalarHeader({ offset, props }, strict, onError) {
      if (props[0].type !== "block-scalar-header") {
        onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
        return null;
      }
      const { source } = props[0];
      const mode = source[0];
      let indent = 0;
      let chomp = "";
      let error = -1;
      for (let i = 1; i < source.length; ++i) {
        const ch = source[i];
        if (!chomp && (ch === "-" || ch === "+"))
          chomp = ch;
        else {
          const n = Number(ch);
          if (!indent && n)
            indent = n;
          else if (error === -1)
            error = offset + i;
        }
      }
      if (error !== -1)
        onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
      let hasSpace = false;
      let comment = "";
      let length = source.length;
      for (let i = 1; i < props.length; ++i) {
        const token = props[i];
        switch (token.type) {
          case "space":
            hasSpace = true;
          // fallthrough
          case "newline":
            length += token.source.length;
            break;
          case "comment":
            if (strict && !hasSpace) {
              const message = "Comments must be separated from other tokens by white space characters";
              onError(token, "MISSING_CHAR", message);
            }
            length += token.source.length;
            comment = token.source.substring(1);
            break;
          case "error":
            onError(token, "UNEXPECTED_TOKEN", token.message);
            length += token.source.length;
            break;
          /* istanbul ignore next should not happen */
          default: {
            const message = `Unexpected token in block scalar header: ${token.type}`;
            onError(token, "UNEXPECTED_TOKEN", message);
            const ts = token.source;
            if (ts && typeof ts === "string")
              length += ts.length;
          }
        }
      }
      return { mode, indent, chomp, comment, length };
    }
    function splitLines(source) {
      const split = source.split(/\n( *)/);
      const first = split[0];
      const m = first.match(/^( *)/);
      const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
      const lines = [line0];
      for (let i = 1; i < split.length; i += 2)
        lines.push([split[i], split[i + 1]]);
      return lines;
    }
    exports2.resolveBlockScalar = resolveBlockScalar;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-scalar.js
var require_resolve_flow_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-scalar.js"(exports2) {
    "use strict";
    var Scalar = require_Scalar();
    var resolveEnd = require_resolve_end();
    function resolveFlowScalar(scalar, strict, onError) {
      const { offset, type, source, end } = scalar;
      let _type;
      let value;
      const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
      switch (type) {
        case "scalar":
          _type = Scalar.Scalar.PLAIN;
          value = plainValue(source, _onError);
          break;
        case "single-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_SINGLE;
          value = singleQuotedValue(source, _onError);
          break;
        case "double-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_DOUBLE;
          value = doubleQuotedValue(source, _onError);
          break;
        /* istanbul ignore next should not happen */
        default:
          onError(scalar, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
          return {
            value: "",
            type: null,
            comment: "",
            range: [offset, offset + source.length, offset + source.length]
          };
      }
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, strict, onError);
      return {
        value,
        type: _type,
        comment: re.comment,
        range: [offset, valueEnd, re.offset]
      };
    }
    function plainValue(source, onError) {
      let badChar = "";
      switch (source[0]) {
        /* istanbul ignore next should not happen */
        case "	":
          badChar = "a tab character";
          break;
        case ",":
          badChar = "flow indicator character ,";
          break;
        case "%":
          badChar = "directive indicator character %";
          break;
        case "|":
        case ">": {
          badChar = `block scalar indicator ${source[0]}`;
          break;
        }
        case "@":
        case "`": {
          badChar = `reserved character ${source[0]}`;
          break;
        }
      }
      if (badChar)
        onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
      return foldLines(source);
    }
    function singleQuotedValue(source, onError) {
      if (source[source.length - 1] !== "'" || source.length === 1)
        onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
      return foldLines(source.slice(1, -1)).replace(/''/g, "'");
    }
    function foldLines(source) {
      let first, line;
      try {
        first = new RegExp("(.*?)(?<![ 	])[ 	]*\r?\n", "sy");
        line = new RegExp("[ 	]*(.*?)(?:(?<![ 	])[ 	]*)?\r?\n", "sy");
      } catch {
        first = /(.*?)[ \t]*\r?\n/sy;
        line = /[ \t]*(.*?)[ \t]*\r?\n/sy;
      }
      let match = first.exec(source);
      if (!match)
        return source;
      let res = match[1];
      let sep = " ";
      let pos = first.lastIndex;
      line.lastIndex = pos;
      while (match = line.exec(source)) {
        if (match[1] === "") {
          if (sep === "\n")
            res += sep;
          else
            sep = "\n";
        } else {
          res += sep + match[1];
          sep = " ";
        }
        pos = line.lastIndex;
      }
      const last = /[ \t]*(.*)/sy;
      last.lastIndex = pos;
      match = last.exec(source);
      return res + sep + (match?.[1] ?? "");
    }
    function doubleQuotedValue(source, onError) {
      let res = "";
      for (let i = 1; i < source.length - 1; ++i) {
        const ch = source[i];
        if (ch === "\r" && source[i + 1] === "\n")
          continue;
        if (ch === "\n") {
          const { fold, offset } = foldNewline(source, i);
          res += fold;
          i = offset;
        } else if (ch === "\\") {
          let next = source[++i];
          const cc = escapeCodes[next];
          if (cc)
            res += cc;
          else if (next === "\n") {
            next = source[i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "\r" && source[i + 1] === "\n") {
            next = source[++i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "x" || next === "u" || next === "U") {
            const length = next === "x" ? 2 : next === "u" ? 4 : 8;
            res += parseCharCode(source, i + 1, length, onError);
            i += length;
          } else {
            const raw = source.substr(i - 1, 2);
            onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
            res += raw;
          }
        } else if (ch === " " || ch === "	") {
          const wsStart = i;
          let next = source[i + 1];
          while (next === " " || next === "	")
            next = source[++i + 1];
          if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n"))
            res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
        } else {
          res += ch;
        }
      }
      if (source[source.length - 1] !== '"' || source.length === 1)
        onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
      return res;
    }
    function foldNewline(source, offset) {
      let fold = "";
      let ch = source[offset + 1];
      while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[offset + 2] !== "\n")
          break;
        if (ch === "\n")
          fold += "\n";
        offset += 1;
        ch = source[offset + 1];
      }
      if (!fold)
        fold = " ";
      return { fold, offset };
    }
    var escapeCodes = {
      "0": "\0",
      // null character
      a: "\x07",
      // bell character
      b: "\b",
      // backspace
      e: "\x1B",
      // escape character
      f: "\f",
      // form feed
      n: "\n",
      // line feed
      r: "\r",
      // carriage return
      t: "	",
      // horizontal tab
      v: "\v",
      // vertical tab
      N: "\x85",
      // Unicode next line
      _: "\xA0",
      // Unicode non-breaking space
      L: "\u2028",
      // Unicode line separator
      P: "\u2029",
      // Unicode paragraph separator
      " ": " ",
      '"': '"',
      "/": "/",
      "\\": "\\",
      "	": "	"
    };
    function parseCharCode(source, offset, length, onError) {
      const cc = source.substr(offset, length);
      const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
      const code = ok ? parseInt(cc, 16) : NaN;
      try {
        return String.fromCodePoint(code);
      } catch {
        const raw = source.substr(offset - 2, length + 2);
        onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        return raw;
      }
    }
    exports2.resolveFlowScalar = resolveFlowScalar;
  }
});

// node_modules/yaml/dist/compose/compose-scalar.js
var require_compose_scalar = __commonJS({
  "node_modules/yaml/dist/compose/compose-scalar.js"(exports2) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    function composeScalar(ctx, token, tagToken, onError) {
      const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar.resolveBlockScalar(ctx, token, onError) : resolveFlowScalar.resolveFlowScalar(token, ctx.options.strict, onError);
      const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
      let tag;
      if (ctx.options.stringKeys && ctx.atKey) {
        tag = ctx.schema[identity.SCALAR];
      } else if (tagName)
        tag = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
      else if (token.type === "scalar")
        tag = findScalarTagByTest(ctx, value, token, onError);
      else
        tag = ctx.schema[identity.SCALAR];
      let scalar;
      try {
        const res = tag.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
        scalar = identity.isScalar(res) ? res : new Scalar.Scalar(res);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
        scalar = new Scalar.Scalar(value);
      }
      scalar.range = range;
      scalar.source = value;
      if (type)
        scalar.type = type;
      if (tagName)
        scalar.tag = tagName;
      if (tag.format)
        scalar.format = tag.format;
      if (comment)
        scalar.comment = comment;
      return scalar;
    }
    function findScalarTagByName(schema, value, tagName, tagToken, onError) {
      if (tagName === "!")
        return schema[identity.SCALAR];
      const matchWithTest = [];
      for (const tag of schema.tags) {
        if (!tag.collection && tag.tag === tagName) {
          if (tag.default && tag.test)
            matchWithTest.push(tag);
          else
            return tag;
        }
      }
      for (const tag of matchWithTest)
        if (tag.test?.test(value))
          return tag;
      const kt = schema.knownTags[tagName];
      if (kt && !kt.collection) {
        schema.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
        return kt;
      }
      onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
      return schema[identity.SCALAR];
    }
    function findScalarTagByTest({ atKey, directives, schema }, value, token, onError) {
      const tag = schema.tags.find((tag2) => (tag2.default === true || atKey && tag2.default === "key") && tag2.test?.test(value)) || schema[identity.SCALAR];
      if (schema.compat) {
        const compat = schema.compat.find((tag2) => tag2.default && tag2.test?.test(value)) ?? schema[identity.SCALAR];
        if (tag.tag !== compat.tag) {
          const ts = directives.tagString(tag.tag);
          const cs = directives.tagString(compat.tag);
          const msg = `Value may be parsed as either ${ts} or ${cs}`;
          onError(token, "TAG_RESOLVE_FAILED", msg, true);
        }
      }
      return tag;
    }
    exports2.composeScalar = composeScalar;
  }
});

// node_modules/yaml/dist/compose/util-empty-scalar-position.js
var require_util_empty_scalar_position = __commonJS({
  "node_modules/yaml/dist/compose/util-empty-scalar-position.js"(exports2) {
    "use strict";
    function emptyScalarPosition(offset, before, pos) {
      if (before) {
        pos ?? (pos = before.length);
        for (let i = pos - 1; i >= 0; --i) {
          let st = before[i];
          switch (st.type) {
            case "space":
            case "comment":
            case "newline":
              offset -= st.source.length;
              continue;
          }
          st = before[++i];
          while (st?.type === "space") {
            offset += st.source.length;
            st = before[++i];
          }
          break;
        }
      }
      return offset;
    }
    exports2.emptyScalarPosition = emptyScalarPosition;
  }
});

// node_modules/yaml/dist/compose/compose-node.js
var require_compose_node = __commonJS({
  "node_modules/yaml/dist/compose/compose-node.js"(exports2) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var composeCollection = require_compose_collection();
    var composeScalar = require_compose_scalar();
    var resolveEnd = require_resolve_end();
    var utilEmptyScalarPosition = require_util_empty_scalar_position();
    var CN = { composeNode, composeEmptyNode };
    function composeNode(ctx, token, props, onError) {
      const atKey = ctx.atKey;
      const { spaceBefore, comment, anchor, tag } = props;
      let node;
      let isSrcToken = true;
      switch (token.type) {
        case "alias":
          node = composeAlias(ctx, token, onError);
          if (anchor || tag)
            onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
          break;
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "block-scalar":
          node = composeScalar.composeScalar(ctx, token, tag, onError);
          if (anchor)
            node.anchor = anchor.source.substring(1);
          break;
        case "block-map":
        case "block-seq":
        case "flow-collection":
          try {
            node = composeCollection.composeCollection(CN, ctx, token, props, onError);
            if (anchor)
              node.anchor = anchor.source.substring(1);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onError(token, "RESOURCE_EXHAUSTION", message);
          }
          break;
        default: {
          const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
          onError(token, "UNEXPECTED_TOKEN", message);
          isSrcToken = false;
        }
      }
      node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
      if (anchor && node.anchor === "")
        onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      if (atKey && ctx.options.stringKeys && (!identity.isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
        const msg = "With stringKeys, all keys must be strings";
        onError(tag ?? token, "NON_STRING_KEY", msg);
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        if (token.type === "scalar" && token.source === "")
          node.comment = comment;
        else
          node.commentBefore = comment;
      }
      if (ctx.options.keepSourceTokens && isSrcToken)
        node.srcToken = token;
      return node;
    }
    function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
      const token = {
        type: "scalar",
        offset: utilEmptyScalarPosition.emptyScalarPosition(offset, before, pos),
        indent: -1,
        source: ""
      };
      const node = composeScalar.composeScalar(ctx, token, tag, onError);
      if (anchor) {
        node.anchor = anchor.source.substring(1);
        if (node.anchor === "")
          onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        node.comment = comment;
        node.range[2] = end;
      }
      return node;
    }
    function composeAlias({ options }, { offset, source, end }, onError) {
      const alias = new Alias.Alias(source.substring(1));
      if (alias.source === "")
        onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
      if (alias.source.endsWith(":"))
        onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, options.strict, onError);
      alias.range = [offset, valueEnd, re.offset];
      if (re.comment)
        alias.comment = re.comment;
      return alias;
    }
    exports2.composeEmptyNode = composeEmptyNode;
    exports2.composeNode = composeNode;
  }
});

// node_modules/yaml/dist/compose/compose-doc.js
var require_compose_doc = __commonJS({
  "node_modules/yaml/dist/compose/compose-doc.js"(exports2) {
    "use strict";
    var Document2 = require_Document();
    var composeNode = require_compose_node();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    function composeDoc(options, directives, { offset, start, value, end }, onError) {
      const opts = Object.assign({ _directives: directives }, options);
      const doc = new Document2.Document(void 0, opts);
      const ctx = {
        atKey: false,
        atRoot: true,
        directives: doc.directives,
        options: doc.options,
        schema: doc.schema
      };
      const props = resolveProps.resolveProps(start, {
        indicator: "doc-start",
        next: value ?? end?.[0],
        offset,
        onError,
        parentIndent: 0,
        startOnNewline: true
      });
      if (props.found) {
        doc.directives.docStart = true;
        if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline)
          onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
      }
      doc.contents = value ? composeNode.composeNode(ctx, value, props, onError) : composeNode.composeEmptyNode(ctx, props.end, start, null, props, onError);
      const contentEnd = doc.contents.range[2];
      const re = resolveEnd.resolveEnd(end, contentEnd, false, onError);
      if (re.comment)
        doc.comment = re.comment;
      doc.range = [offset, contentEnd, re.offset];
      return doc;
    }
    exports2.composeDoc = composeDoc;
  }
});

// node_modules/yaml/dist/compose/composer.js
var require_composer = __commonJS({
  "node_modules/yaml/dist/compose/composer.js"(exports2) {
    "use strict";
    var node_process = require("process");
    var directives = require_directives();
    var Document2 = require_Document();
    var errors = require_errors();
    var identity = require_identity();
    var composeDoc = require_compose_doc();
    var resolveEnd = require_resolve_end();
    function getErrorPos(src) {
      if (typeof src === "number")
        return [src, src + 1];
      if (Array.isArray(src))
        return src.length === 2 ? src : [src[0], src[1]];
      const { offset, source } = src;
      return [offset, offset + (typeof source === "string" ? source.length : 1)];
    }
    function parsePrelude(prelude) {
      let comment = "";
      let atComment = false;
      let afterEmptyLine = false;
      for (let i = 0; i < prelude.length; ++i) {
        const source = prelude[i];
        switch (source[0]) {
          case "#":
            comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
            atComment = true;
            afterEmptyLine = false;
            break;
          case "%":
            if (prelude[i + 1]?.[0] !== "#")
              i += 1;
            atComment = false;
            break;
          default:
            if (!atComment)
              afterEmptyLine = true;
            atComment = false;
        }
      }
      return { comment, afterEmptyLine };
    }
    var Composer = class {
      constructor(options = {}) {
        this.doc = null;
        this.atDirectives = false;
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
        this.onError = (source, code, message, warning) => {
          const pos = getErrorPos(source);
          if (warning)
            this.warnings.push(new errors.YAMLWarning(pos, code, message));
          else
            this.errors.push(new errors.YAMLParseError(pos, code, message));
        };
        this.directives = new directives.Directives({ version: options.version || "1.2" });
        this.options = options;
      }
      decorate(doc, afterDoc) {
        const { comment, afterEmptyLine } = parsePrelude(this.prelude);
        if (comment) {
          const dc = doc.contents;
          if (afterDoc) {
            doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
          } else if (afterEmptyLine || doc.directives.docStart || !dc) {
            doc.commentBefore = comment;
          } else if (identity.isCollection(dc) && !dc.flow && dc.items.length > 0) {
            let it = dc.items[0];
            if (identity.isPair(it))
              it = it.key;
            const cb = it.commentBefore;
            it.commentBefore = cb ? `${comment}
${cb}` : comment;
          } else {
            const cb = dc.commentBefore;
            dc.commentBefore = cb ? `${comment}
${cb}` : comment;
          }
        }
        if (afterDoc) {
          for (let i = 0; i < this.errors.length; ++i)
            doc.errors.push(this.errors[i]);
          for (let i = 0; i < this.warnings.length; ++i)
            doc.warnings.push(this.warnings[i]);
        } else {
          doc.errors = this.errors;
          doc.warnings = this.warnings;
        }
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
      }
      /**
       * Current stream status information.
       *
       * Mostly useful at the end of input for an empty stream.
       */
      streamInfo() {
        return {
          comment: parsePrelude(this.prelude).comment,
          directives: this.directives,
          errors: this.errors,
          warnings: this.warnings
        };
      }
      /**
       * Compose tokens into documents.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *compose(tokens, forceDoc = false, endOffset = -1) {
        for (const token of tokens)
          yield* this.next(token);
        yield* this.end(forceDoc, endOffset);
      }
      /** Advance the composer by one CST token. */
      *next(token) {
        if (node_process.env.LOG_STREAM)
          console.dir(token, { depth: null });
        switch (token.type) {
          case "directive":
            this.directives.add(token.source, (offset, message, warning) => {
              const pos = getErrorPos(token);
              pos[0] += offset;
              this.onError(pos, "BAD_DIRECTIVE", message, warning);
            });
            this.prelude.push(token.source);
            this.atDirectives = true;
            break;
          case "document": {
            const doc = composeDoc.composeDoc(this.options, this.directives, token, this.onError);
            if (this.atDirectives && !doc.directives.docStart)
              this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
            this.decorate(doc, false);
            if (this.doc)
              yield this.doc;
            this.doc = doc;
            this.atDirectives = false;
            break;
          }
          case "byte-order-mark":
          case "space":
            break;
          case "comment":
          case "newline":
            this.prelude.push(token.source);
            break;
          case "error": {
            const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
            const error = new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
            if (this.atDirectives || !this.doc)
              this.errors.push(error);
            else
              this.doc.errors.push(error);
            break;
          }
          case "doc-end": {
            if (!this.doc) {
              const msg = "Unexpected doc-end without preceding document";
              this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
              break;
            }
            this.doc.directives.docEnd = true;
            const end = resolveEnd.resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
            this.decorate(this.doc, true);
            if (end.comment) {
              const dc = this.doc.comment;
              this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
            }
            this.doc.range[2] = end.offset;
            break;
          }
          default:
            this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
        }
      }
      /**
       * Call at end of input to yield any remaining document.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *end(forceDoc = false, endOffset = -1) {
        if (this.doc) {
          this.decorate(this.doc, true);
          yield this.doc;
          this.doc = null;
        } else if (forceDoc) {
          const opts = Object.assign({ _directives: this.directives }, this.options);
          const doc = new Document2.Document(void 0, opts);
          if (this.atDirectives)
            this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
          doc.range = [0, endOffset, endOffset];
          this.decorate(doc, false);
          yield doc;
        }
      }
    };
    exports2.Composer = Composer;
  }
});

// node_modules/yaml/dist/parse/cst-scalar.js
var require_cst_scalar = __commonJS({
  "node_modules/yaml/dist/parse/cst-scalar.js"(exports2) {
    "use strict";
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    var errors = require_errors();
    var stringifyString = require_stringifyString();
    function resolveAsScalar(token, strict = true, onError) {
      if (token) {
        const _onError = (pos, code, message) => {
          const offset = typeof pos === "number" ? pos : Array.isArray(pos) ? pos[0] : pos.offset;
          if (onError)
            onError(offset, code, message);
          else
            throw new errors.YAMLParseError([offset, offset + 1], code, message);
        };
        switch (token.type) {
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return resolveFlowScalar.resolveFlowScalar(token, strict, _onError);
          case "block-scalar":
            return resolveBlockScalar.resolveBlockScalar({ options: { strict } }, token, _onError);
        }
      }
      return null;
    }
    function createScalarToken(value, context) {
      const { implicitKey = false, indent, inFlow = false, offset = -1, type = "PLAIN" } = context;
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey,
        indent: indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      const end = context.end ?? [
        { type: "newline", offset: -1, indent, source: "\n" }
      ];
      switch (source[0]) {
        case "|":
        case ">": {
          const he = source.indexOf("\n");
          const head = source.substring(0, he);
          const body = source.substring(he + 1) + "\n";
          const props = [
            { type: "block-scalar-header", offset, indent, source: head }
          ];
          if (!addEndtoBlockProps(props, end))
            props.push({ type: "newline", offset: -1, indent, source: "\n" });
          return { type: "block-scalar", offset, indent, props, source: body };
        }
        case '"':
          return { type: "double-quoted-scalar", offset, indent, source, end };
        case "'":
          return { type: "single-quoted-scalar", offset, indent, source, end };
        default:
          return { type: "scalar", offset, indent, source, end };
      }
    }
    function setScalarValue(token, value, context = {}) {
      let { afterKey = false, implicitKey = false, inFlow = false, type } = context;
      let indent = "indent" in token ? token.indent : null;
      if (afterKey && typeof indent === "number")
        indent += 2;
      if (!type)
        switch (token.type) {
          case "single-quoted-scalar":
            type = "QUOTE_SINGLE";
            break;
          case "double-quoted-scalar":
            type = "QUOTE_DOUBLE";
            break;
          case "block-scalar": {
            const header = token.props[0];
            if (header.type !== "block-scalar-header")
              throw new Error("Invalid block scalar header");
            type = header.source[0] === ">" ? "BLOCK_FOLDED" : "BLOCK_LITERAL";
            break;
          }
          default:
            type = "PLAIN";
        }
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey: implicitKey || indent === null,
        indent: indent !== null && indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      switch (source[0]) {
        case "|":
        case ">":
          setBlockScalarValue(token, source);
          break;
        case '"':
          setFlowScalarValue(token, source, "double-quoted-scalar");
          break;
        case "'":
          setFlowScalarValue(token, source, "single-quoted-scalar");
          break;
        default:
          setFlowScalarValue(token, source, "scalar");
      }
    }
    function setBlockScalarValue(token, source) {
      const he = source.indexOf("\n");
      const head = source.substring(0, he);
      const body = source.substring(he + 1) + "\n";
      if (token.type === "block-scalar") {
        const header = token.props[0];
        if (header.type !== "block-scalar-header")
          throw new Error("Invalid block scalar header");
        header.source = head;
        token.source = body;
      } else {
        const { offset } = token;
        const indent = "indent" in token ? token.indent : -1;
        const props = [
          { type: "block-scalar-header", offset, indent, source: head }
        ];
        if (!addEndtoBlockProps(props, "end" in token ? token.end : void 0))
          props.push({ type: "newline", offset: -1, indent, source: "\n" });
        for (const key of Object.keys(token))
          if (key !== "type" && key !== "offset")
            delete token[key];
        Object.assign(token, { type: "block-scalar", indent, props, source: body });
      }
    }
    function addEndtoBlockProps(props, end) {
      if (end)
        for (const st of end)
          switch (st.type) {
            case "space":
            case "comment":
              props.push(st);
              break;
            case "newline":
              props.push(st);
              return true;
          }
      return false;
    }
    function setFlowScalarValue(token, source, type) {
      switch (token.type) {
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          token.type = type;
          token.source = source;
          break;
        case "block-scalar": {
          const end = token.props.slice(1);
          let oa = source.length;
          if (token.props[0].type === "block-scalar-header")
            oa -= token.props[0].source.length;
          for (const tok of end)
            tok.offset += oa;
          delete token.props;
          Object.assign(token, { type, source, end });
          break;
        }
        case "block-map":
        case "block-seq": {
          const offset = token.offset + source.length;
          const nl = { type: "newline", offset, indent: token.indent, source: "\n" };
          delete token.items;
          Object.assign(token, { type, source, end: [nl] });
          break;
        }
        default: {
          const indent = "indent" in token ? token.indent : -1;
          const end = "end" in token && Array.isArray(token.end) ? token.end.filter((st) => st.type === "space" || st.type === "comment" || st.type === "newline") : [];
          for (const key of Object.keys(token))
            if (key !== "type" && key !== "offset")
              delete token[key];
          Object.assign(token, { type, indent, source, end });
        }
      }
    }
    exports2.createScalarToken = createScalarToken;
    exports2.resolveAsScalar = resolveAsScalar;
    exports2.setScalarValue = setScalarValue;
  }
});

// node_modules/yaml/dist/parse/cst-stringify.js
var require_cst_stringify = __commonJS({
  "node_modules/yaml/dist/parse/cst-stringify.js"(exports2) {
    "use strict";
    var stringify = (cst) => "type" in cst ? stringifyToken(cst) : stringifyItem(cst);
    function stringifyToken(token) {
      switch (token.type) {
        case "block-scalar": {
          let res = "";
          for (const tok of token.props)
            res += stringifyToken(tok);
          return res + token.source;
        }
        case "block-map":
        case "block-seq": {
          let res = "";
          for (const item of token.items)
            res += stringifyItem(item);
          return res;
        }
        case "flow-collection": {
          let res = token.start.source;
          for (const item of token.items)
            res += stringifyItem(item);
          for (const st of token.end)
            res += st.source;
          return res;
        }
        case "document": {
          let res = stringifyItem(token);
          if (token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
        default: {
          let res = token.source;
          if ("end" in token && token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
      }
    }
    function stringifyItem({ start, key, sep, value }) {
      let res = "";
      for (const st of start)
        res += st.source;
      if (key)
        res += stringifyToken(key);
      if (sep)
        for (const st of sep)
          res += st.source;
      if (value)
        res += stringifyToken(value);
      return res;
    }
    exports2.stringify = stringify;
  }
});

// node_modules/yaml/dist/parse/cst-visit.js
var require_cst_visit = __commonJS({
  "node_modules/yaml/dist/parse/cst-visit.js"(exports2) {
    "use strict";
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove item");
    function visit(cst, visitor) {
      if ("type" in cst && cst.type === "document")
        cst = { start: cst.start, value: cst.value };
      _visit(Object.freeze([]), cst, visitor);
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP;
    visit.REMOVE = REMOVE;
    visit.itemAtPath = (cst, path2) => {
      let item = cst;
      for (const [field, index] of path2) {
        const tok = item?.[field];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit.parentCollection = (cst, path2) => {
      const parent = visit.itemAtPath(cst, path2.slice(0, -1));
      const field = path2[path2.length - 1][0];
      const coll = parent?.[field];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
    function _visit(path2, item, visitor) {
      let ctrl = visitor(item, path2);
      if (typeof ctrl === "symbol")
        return ctrl;
      for (const field of ["key", "value"]) {
        const token = item[field];
        if (token && "items" in token) {
          for (let i = 0; i < token.items.length; ++i) {
            const ci = _visit(Object.freeze(path2.concat([[field, i]])), token.items[i], visitor);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              token.items.splice(i, 1);
              i -= 1;
            }
          }
          if (typeof ctrl === "function" && field === "key")
            ctrl = ctrl(item, path2);
        }
      }
      return typeof ctrl === "function" ? ctrl(item, path2) : ctrl;
    }
    exports2.visit = visit;
  }
});

// node_modules/yaml/dist/parse/cst.js
var require_cst = __commonJS({
  "node_modules/yaml/dist/parse/cst.js"(exports2) {
    "use strict";
    var cstScalar = require_cst_scalar();
    var cstStringify = require_cst_stringify();
    var cstVisit = require_cst_visit();
    var BOM = "\uFEFF";
    var DOCUMENT = "";
    var FLOW_END = "";
    var SCALAR = "";
    var isCollection = (token) => !!token && "items" in token;
    var isScalar = (token) => !!token && (token.type === "scalar" || token.type === "single-quoted-scalar" || token.type === "double-quoted-scalar" || token.type === "block-scalar");
    function prettyToken(token) {
      switch (token) {
        case BOM:
          return "<BOM>";
        case DOCUMENT:
          return "<DOC>";
        case FLOW_END:
          return "<FLOW_END>";
        case SCALAR:
          return "<SCALAR>";
        default:
          return JSON.stringify(token);
      }
    }
    function tokenType(source) {
      switch (source) {
        case BOM:
          return "byte-order-mark";
        case DOCUMENT:
          return "doc-mode";
        case FLOW_END:
          return "flow-error-end";
        case SCALAR:
          return "scalar";
        case "---":
          return "doc-start";
        case "...":
          return "doc-end";
        case "":
        case "\n":
        case "\r\n":
          return "newline";
        case "-":
          return "seq-item-ind";
        case "?":
          return "explicit-key-ind";
        case ":":
          return "map-value-ind";
        case "{":
          return "flow-map-start";
        case "}":
          return "flow-map-end";
        case "[":
          return "flow-seq-start";
        case "]":
          return "flow-seq-end";
        case ",":
          return "comma";
      }
      switch (source[0]) {
        case " ":
        case "	":
          return "space";
        case "#":
          return "comment";
        case "%":
          return "directive-line";
        case "*":
          return "alias";
        case "&":
          return "anchor";
        case "!":
          return "tag";
        case "'":
          return "single-quoted-scalar";
        case '"':
          return "double-quoted-scalar";
        case "|":
        case ">":
          return "block-scalar-header";
      }
      return null;
    }
    exports2.createScalarToken = cstScalar.createScalarToken;
    exports2.resolveAsScalar = cstScalar.resolveAsScalar;
    exports2.setScalarValue = cstScalar.setScalarValue;
    exports2.stringify = cstStringify.stringify;
    exports2.visit = cstVisit.visit;
    exports2.BOM = BOM;
    exports2.DOCUMENT = DOCUMENT;
    exports2.FLOW_END = FLOW_END;
    exports2.SCALAR = SCALAR;
    exports2.isCollection = isCollection;
    exports2.isScalar = isScalar;
    exports2.prettyToken = prettyToken;
    exports2.tokenType = tokenType;
  }
});

// node_modules/yaml/dist/parse/lexer.js
var require_lexer = __commonJS({
  "node_modules/yaml/dist/parse/lexer.js"(exports2) {
    "use strict";
    var cst = require_cst();
    function isEmpty(ch) {
      switch (ch) {
        case void 0:
        case " ":
        case "\n":
        case "\r":
        case "	":
          return true;
        default:
          return false;
      }
    }
    var hexDigits = new Set("0123456789ABCDEFabcdef");
    var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
    var flowIndicatorChars = new Set(",[]{}");
    var invalidAnchorChars = new Set(" ,[]{}\n\r	");
    var isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
    var Lexer = class {
      constructor() {
        this.atEnd = false;
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        this.buffer = "";
        this.flowKey = false;
        this.flowLevel = 0;
        this.indentNext = 0;
        this.indentValue = 0;
        this.lineEndPos = null;
        this.next = null;
        this.pos = 0;
      }
      /**
       * Generate YAML tokens from the `source` string. If `incomplete`,
       * a part of the last line may be left as a buffer for the next call.
       *
       * @returns A generator of lexical tokens
       */
      *lex(source, incomplete = false) {
        if (source) {
          if (typeof source !== "string")
            throw TypeError("source is not a string");
          this.buffer = this.buffer ? this.buffer + source : source;
          this.lineEndPos = null;
        }
        this.atEnd = !incomplete;
        let next = this.next ?? "stream";
        while (next && (incomplete || this.hasChars(1)))
          next = yield* this.parseNext(next);
      }
      atLineEnd() {
        let i = this.pos;
        let ch = this.buffer[i];
        while (ch === " " || ch === "	")
          ch = this.buffer[++i];
        if (!ch || ch === "#" || ch === "\n")
          return true;
        if (ch === "\r")
          return this.buffer[i + 1] === "\n";
        return false;
      }
      charAt(n) {
        return this.buffer[this.pos + n];
      }
      continueScalar(offset) {
        let ch = this.buffer[offset];
        if (this.indentNext > 0) {
          let indent = 0;
          while (ch === " ")
            ch = this.buffer[++indent + offset];
          if (ch === "\r") {
            const next = this.buffer[indent + offset + 1];
            if (next === "\n" || !next && !this.atEnd)
              return offset + indent + 1;
          }
          return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
        }
        if (ch === "-" || ch === ".") {
          const dt = this.buffer.substr(offset, 3);
          if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
            return -1;
        }
        return offset;
      }
      getLine() {
        let end = this.lineEndPos;
        if (typeof end !== "number" || end !== -1 && end < this.pos) {
          end = this.buffer.indexOf("\n", this.pos);
          this.lineEndPos = end;
        }
        if (end === -1)
          return this.atEnd ? this.buffer.substring(this.pos) : null;
        if (this.buffer[end - 1] === "\r")
          end -= 1;
        return this.buffer.substring(this.pos, end);
      }
      hasChars(n) {
        return this.pos + n <= this.buffer.length;
      }
      setNext(state) {
        this.buffer = this.buffer.substring(this.pos);
        this.pos = 0;
        this.lineEndPos = null;
        this.next = state;
        return null;
      }
      peek(n) {
        return this.buffer.substr(this.pos, n);
      }
      *parseNext(next) {
        switch (next) {
          case "stream":
            return yield* this.parseStream();
          case "line-start":
            return yield* this.parseLineStart();
          case "block-start":
            return yield* this.parseBlockStart();
          case "doc":
            return yield* this.parseDocument();
          case "flow":
            return yield* this.parseFlowCollection();
          case "quoted-scalar":
            return yield* this.parseQuotedScalar();
          case "block-scalar":
            return yield* this.parseBlockScalar();
          case "plain-scalar":
            return yield* this.parsePlainScalar();
        }
      }
      *parseStream() {
        let line = this.getLine();
        if (line === null)
          return this.setNext("stream");
        if (line[0] === cst.BOM) {
          yield* this.pushCount(1);
          line = line.substring(1);
        }
        if (line[0] === "%") {
          let dirEnd = line.length;
          let cs = line.indexOf("#");
          while (cs !== -1) {
            const ch = line[cs - 1];
            if (ch === " " || ch === "	") {
              dirEnd = cs - 1;
              break;
            } else {
              cs = line.indexOf("#", cs + 1);
            }
          }
          while (true) {
            const ch = line[dirEnd - 1];
            if (ch === " " || ch === "	")
              dirEnd -= 1;
            else
              break;
          }
          const n = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
          yield* this.pushCount(line.length - n);
          this.pushNewline();
          return "stream";
        }
        if (this.atLineEnd()) {
          const sp = yield* this.pushSpaces(true);
          yield* this.pushCount(line.length - sp);
          yield* this.pushNewline();
          return "stream";
        }
        yield cst.DOCUMENT;
        return yield* this.parseLineStart();
      }
      *parseLineStart() {
        const ch = this.charAt(0);
        if (!ch && !this.atEnd)
          return this.setNext("line-start");
        if (ch === "-" || ch === ".") {
          if (!this.atEnd && !this.hasChars(4))
            return this.setNext("line-start");
          const s = this.peek(3);
          if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
            yield* this.pushCount(3);
            this.indentValue = 0;
            this.indentNext = 0;
            return s === "---" ? "doc" : "stream";
          }
        }
        this.indentValue = yield* this.pushSpaces(false);
        if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
          this.indentNext = this.indentValue;
        return yield* this.parseBlockStart();
      }
      *parseBlockStart() {
        const [ch0, ch1] = this.peek(2);
        if (!ch1 && !this.atEnd)
          return this.setNext("block-start");
        if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
          const n = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
          this.indentNext = this.indentValue + 1;
          this.indentValue += n;
          return "block-start";
        }
        return "doc";
      }
      *parseDocument() {
        yield* this.pushSpaces(true);
        const line = this.getLine();
        if (line === null)
          return this.setNext("doc");
        let n = yield* this.pushIndicators();
        switch (line[n]) {
          case "#":
            yield* this.pushCount(line.length - n);
          // fallthrough
          case void 0:
            yield* this.pushNewline();
            return yield* this.parseLineStart();
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel = 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            return "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "doc";
          case '"':
          case "'":
            return yield* this.parseQuotedScalar();
          case "|":
          case ">":
            n += yield* this.parseBlockScalarHeader();
            n += yield* this.pushSpaces(true);
            yield* this.pushCount(line.length - n);
            yield* this.pushNewline();
            return yield* this.parseBlockScalar();
          default:
            return yield* this.parsePlainScalar();
        }
      }
      *parseFlowCollection() {
        let nl, sp;
        let indent = -1;
        do {
          nl = yield* this.pushNewline();
          if (nl > 0) {
            sp = yield* this.pushSpaces(false);
            this.indentValue = indent = sp;
          } else {
            sp = 0;
          }
          sp += yield* this.pushSpaces(true);
        } while (nl + sp > 0);
        const line = this.getLine();
        if (line === null)
          return this.setNext("flow");
        if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
          const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
          if (!atFlowEndMarker) {
            this.flowLevel = 0;
            yield cst.FLOW_END;
            return yield* this.parseLineStart();
          }
        }
        let n = 0;
        while (line[n] === ",") {
          n += yield* this.pushCount(1);
          n += yield* this.pushSpaces(true);
          this.flowKey = false;
        }
        n += yield* this.pushIndicators();
        switch (line[n]) {
          case void 0:
            return "flow";
          case "#":
            yield* this.pushCount(line.length - n);
            return "flow";
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel += 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            this.flowKey = true;
            this.flowLevel -= 1;
            return this.flowLevel ? "flow" : "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "flow";
          case '"':
          case "'":
            this.flowKey = true;
            return yield* this.parseQuotedScalar();
          case ":": {
            const next = this.charAt(1);
            if (this.flowKey || isEmpty(next) || next === ",") {
              this.flowKey = false;
              yield* this.pushCount(1);
              yield* this.pushSpaces(true);
              return "flow";
            }
          }
          // fallthrough
          default:
            this.flowKey = false;
            return yield* this.parsePlainScalar();
        }
      }
      *parseQuotedScalar() {
        const quote = this.charAt(0);
        let end = this.buffer.indexOf(quote, this.pos + 1);
        if (quote === "'") {
          while (end !== -1 && this.buffer[end + 1] === "'")
            end = this.buffer.indexOf("'", end + 2);
        } else {
          while (end !== -1) {
            let n = 0;
            while (this.buffer[end - 1 - n] === "\\")
              n += 1;
            if (n % 2 === 0)
              break;
            end = this.buffer.indexOf('"', end + 1);
          }
        }
        const qb = this.buffer.substring(0, end);
        let nl = qb.indexOf("\n", this.pos);
        if (nl !== -1) {
          while (nl !== -1) {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = qb.indexOf("\n", cs);
          }
          if (nl !== -1) {
            end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
          }
        }
        if (end === -1) {
          if (!this.atEnd)
            return this.setNext("quoted-scalar");
          end = this.buffer.length;
        }
        yield* this.pushToIndex(end + 1, false);
        return this.flowLevel ? "flow" : "doc";
      }
      *parseBlockScalarHeader() {
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        let i = this.pos;
        while (true) {
          const ch = this.buffer[++i];
          if (ch === "+")
            this.blockScalarKeep = true;
          else if (ch > "0" && ch <= "9")
            this.blockScalarIndent = Number(ch) - 1;
          else if (ch !== "-")
            break;
        }
        return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
      }
      *parseBlockScalar() {
        let nl = this.pos - 1;
        let indent = 0;
        let ch;
        loop: for (let i2 = this.pos; ch = this.buffer[i2]; ++i2) {
          switch (ch) {
            case " ":
              indent += 1;
              break;
            case "\n":
              nl = i2;
              indent = 0;
              break;
            case "\r": {
              const next = this.buffer[i2 + 1];
              if (!next && !this.atEnd)
                return this.setNext("block-scalar");
              if (next === "\n")
                break;
            }
            // fallthrough
            default:
              break loop;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("block-scalar");
        if (indent >= this.indentNext) {
          if (this.blockScalarIndent === -1)
            this.indentNext = indent;
          else {
            this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
          }
          do {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = this.buffer.indexOf("\n", cs);
          } while (nl !== -1);
          if (nl === -1) {
            if (!this.atEnd)
              return this.setNext("block-scalar");
            nl = this.buffer.length;
          }
        }
        let i = nl + 1;
        ch = this.buffer[i];
        while (ch === " ")
          ch = this.buffer[++i];
        if (ch === "	") {
          while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
            ch = this.buffer[++i];
          nl = i - 1;
        } else if (!this.blockScalarKeep) {
          do {
            let i2 = nl - 1;
            let ch2 = this.buffer[i2];
            if (ch2 === "\r")
              ch2 = this.buffer[--i2];
            const lastChar = i2;
            while (ch2 === " ")
              ch2 = this.buffer[--i2];
            if (ch2 === "\n" && i2 >= this.pos && i2 + 1 + indent > lastChar)
              nl = i2;
            else
              break;
          } while (true);
        }
        yield cst.SCALAR;
        yield* this.pushToIndex(nl + 1, true);
        return yield* this.parseLineStart();
      }
      *parsePlainScalar() {
        const inFlow = this.flowLevel > 0;
        let end = this.pos - 1;
        let i = this.pos - 1;
        let ch;
        while (ch = this.buffer[++i]) {
          if (ch === ":") {
            const next = this.buffer[i + 1];
            if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
              break;
            end = i;
          } else if (isEmpty(ch)) {
            let next = this.buffer[i + 1];
            if (ch === "\r") {
              if (next === "\n") {
                i += 1;
                ch = "\n";
                next = this.buffer[i + 1];
              } else
                end = i;
            }
            if (next === "#" || inFlow && flowIndicatorChars.has(next))
              break;
            if (ch === "\n") {
              const cs = this.continueScalar(i + 1);
              if (cs === -1)
                break;
              i = Math.max(i, cs - 2);
            }
          } else {
            if (inFlow && flowIndicatorChars.has(ch))
              break;
            end = i;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("plain-scalar");
        yield cst.SCALAR;
        yield* this.pushToIndex(end + 1, true);
        return inFlow ? "flow" : "doc";
      }
      *pushCount(n) {
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos += n;
          return n;
        }
        return 0;
      }
      *pushToIndex(i, allowEmpty) {
        const s = this.buffer.slice(this.pos, i);
        if (s) {
          yield s;
          this.pos += s.length;
          return s.length;
        } else if (allowEmpty)
          yield "";
        return 0;
      }
      *pushIndicators() {
        let n = 0;
        loop: while (true) {
          switch (this.charAt(0)) {
            case "!":
              n += yield* this.pushTag();
              n += yield* this.pushSpaces(true);
              continue loop;
            case "&":
              n += yield* this.pushUntil(isNotAnchorChar);
              n += yield* this.pushSpaces(true);
              continue loop;
            case "-":
            // this is an error
            case "?":
            // this is an error outside flow collections
            case ":": {
              const inFlow = this.flowLevel > 0;
              const ch1 = this.charAt(1);
              if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
                if (!inFlow)
                  this.indentNext = this.indentValue + 1;
                else if (this.flowKey)
                  this.flowKey = false;
                n += yield* this.pushCount(1);
                n += yield* this.pushSpaces(true);
                continue loop;
              }
            }
          }
          break loop;
        }
        return n;
      }
      *pushTag() {
        if (this.charAt(1) === "<") {
          let i = this.pos + 2;
          let ch = this.buffer[i];
          while (!isEmpty(ch) && ch !== ">")
            ch = this.buffer[++i];
          return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
        } else {
          let i = this.pos + 1;
          let ch = this.buffer[i];
          while (ch) {
            if (tagChars.has(ch))
              ch = this.buffer[++i];
            else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) {
              ch = this.buffer[i += 3];
            } else
              break;
          }
          return yield* this.pushToIndex(i, false);
        }
      }
      *pushNewline() {
        const ch = this.buffer[this.pos];
        if (ch === "\n")
          return yield* this.pushCount(1);
        else if (ch === "\r" && this.charAt(1) === "\n")
          return yield* this.pushCount(2);
        else
          return 0;
      }
      *pushSpaces(allowTabs) {
        let i = this.pos - 1;
        let ch;
        do {
          ch = this.buffer[++i];
        } while (ch === " " || allowTabs && ch === "	");
        const n = i - this.pos;
        if (n > 0) {
          yield this.buffer.substr(this.pos, n);
          this.pos = i;
        }
        return n;
      }
      *pushUntil(test) {
        let i = this.pos;
        let ch = this.buffer[i];
        while (!test(ch))
          ch = this.buffer[++i];
        return yield* this.pushToIndex(i, false);
      }
    };
    exports2.Lexer = Lexer;
  }
});

// node_modules/yaml/dist/parse/line-counter.js
var require_line_counter = __commonJS({
  "node_modules/yaml/dist/parse/line-counter.js"(exports2) {
    "use strict";
    var LineCounter = class {
      constructor() {
        this.lineStarts = [];
        this.addNewLine = (offset) => this.lineStarts.push(offset);
        this.linePos = (offset) => {
          let low = 0;
          let high = this.lineStarts.length;
          while (low < high) {
            const mid = low + high >> 1;
            if (this.lineStarts[mid] < offset)
              low = mid + 1;
            else
              high = mid;
          }
          if (this.lineStarts[low] === offset)
            return { line: low + 1, col: 1 };
          if (low === 0)
            return { line: 0, col: offset };
          const start = this.lineStarts[low - 1];
          return { line: low, col: offset - start + 1 };
        };
      }
    };
    exports2.LineCounter = LineCounter;
  }
});

// node_modules/yaml/dist/parse/parser.js
var require_parser = __commonJS({
  "node_modules/yaml/dist/parse/parser.js"(exports2) {
    "use strict";
    var node_process = require("process");
    var cst = require_cst();
    var lexer = require_lexer();
    function includesToken(list, type) {
      for (let i = 0; i < list.length; ++i)
        if (list[i].type === type)
          return true;
      return false;
    }
    function findNonEmptyIndex(list) {
      for (let i = 0; i < list.length; ++i) {
        switch (list[i].type) {
          case "space":
          case "comment":
          case "newline":
            break;
          default:
            return i;
        }
      }
      return -1;
    }
    function isFlowToken(token) {
      switch (token?.type) {
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "flow-collection":
          return true;
        default:
          return false;
      }
    }
    function getPrevProps(parent) {
      switch (parent.type) {
        case "document":
          return parent.start;
        case "block-map": {
          const it = parent.items[parent.items.length - 1];
          return it.sep ?? it.start;
        }
        case "block-seq":
          return parent.items[parent.items.length - 1].start;
        /* istanbul ignore next should not happen */
        default:
          return [];
      }
    }
    function getFirstKeyStartProps(prev) {
      if (prev.length === 0)
        return [];
      let i = prev.length;
      loop: while (--i >= 0) {
        switch (prev[i].type) {
          case "doc-start":
          case "explicit-key-ind":
          case "map-value-ind":
          case "seq-item-ind":
          case "newline":
            break loop;
        }
      }
      while (prev[++i]?.type === "space") {
      }
      return prev.splice(i, prev.length);
    }
    function arrayPushArray(target, source) {
      if (source.length < 1e5)
        Array.prototype.push.apply(target, source);
      else
        for (let i = 0; i < source.length; ++i)
          target.push(source[i]);
    }
    function fixFlowSeqItems(fc) {
      if (fc.start.type === "flow-seq-start") {
        for (const it of fc.items) {
          if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
            if (it.key)
              it.value = it.key;
            delete it.key;
            if (isFlowToken(it.value)) {
              if (it.value.end)
                arrayPushArray(it.value.end, it.sep);
              else
                it.value.end = it.sep;
            } else
              arrayPushArray(it.start, it.sep);
            delete it.sep;
          }
        }
      }
    }
    var Parser = class {
      /**
       * @param onNewLine - If defined, called separately with the start position of
       *   each new line (in `parse()`, including the start of input).
       */
      constructor(onNewLine) {
        this.atNewLine = true;
        this.atScalar = false;
        this.indent = 0;
        this.offset = 0;
        this.onKeyLine = false;
        this.stack = [];
        this.source = "";
        this.type = "";
        this.lexer = new lexer.Lexer();
        this.onNewLine = onNewLine;
      }
      /**
       * Parse `source` as a YAML stream.
       * If `incomplete`, a part of the last line may be left as a buffer for the next call.
       *
       * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
       *
       * @returns A generator of tokens representing each directive, document, and other structure.
       */
      *parse(source, incomplete = false) {
        if (this.onNewLine && this.offset === 0)
          this.onNewLine(0);
        for (const lexeme of this.lexer.lex(source, incomplete))
          yield* this.next(lexeme);
        if (!incomplete)
          yield* this.end();
      }
      /**
       * Advance the parser by the `source` of one lexical token.
       */
      *next(source) {
        this.source = source;
        if (node_process.env.LOG_TOKENS)
          console.log("|", cst.prettyToken(source));
        if (this.atScalar) {
          this.atScalar = false;
          yield* this.step();
          this.offset += source.length;
          return;
        }
        const type = cst.tokenType(source);
        if (!type) {
          const message = `Not a YAML token: ${source}`;
          yield* this.pop({ type: "error", offset: this.offset, message, source });
          this.offset += source.length;
        } else if (type === "scalar") {
          this.atNewLine = false;
          this.atScalar = true;
          this.type = "scalar";
        } else {
          this.type = type;
          yield* this.step();
          switch (type) {
            case "newline":
              this.atNewLine = true;
              this.indent = 0;
              if (this.onNewLine)
                this.onNewLine(this.offset + source.length);
              break;
            case "space":
              if (this.atNewLine && source[0] === " ")
                this.indent += source.length;
              break;
            case "explicit-key-ind":
            case "map-value-ind":
            case "seq-item-ind":
              if (this.atNewLine)
                this.indent += source.length;
              break;
            case "doc-mode":
            case "flow-error-end":
              return;
            default:
              this.atNewLine = false;
          }
          this.offset += source.length;
        }
      }
      /** Call at end of input to push out any remaining constructions */
      *end() {
        while (this.stack.length > 0)
          yield* this.pop();
      }
      get sourceToken() {
        const st = {
          type: this.type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
        return st;
      }
      *step() {
        const top = this.peek(1);
        if (this.type === "doc-end" && top?.type !== "doc-end") {
          while (this.stack.length > 0)
            yield* this.pop();
          this.stack.push({
            type: "doc-end",
            offset: this.offset,
            source: this.source
          });
          return;
        }
        if (!top)
          return yield* this.stream();
        switch (top.type) {
          case "document":
            return yield* this.document(top);
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return yield* this.scalar(top);
          case "block-scalar":
            return yield* this.blockScalar(top);
          case "block-map":
            return yield* this.blockMap(top);
          case "block-seq":
            return yield* this.blockSequence(top);
          case "flow-collection":
            return yield* this.flowCollection(top);
          case "doc-end":
            return yield* this.documentEnd(top);
        }
        yield* this.pop();
      }
      peek(n) {
        return this.stack[this.stack.length - n];
      }
      *pop(error) {
        const token = error ?? this.stack.pop();
        if (!token) {
          const message = "Tried to pop an empty stack";
          yield { type: "error", offset: this.offset, source: "", message };
        } else if (this.stack.length === 0) {
          yield token;
        } else {
          const top = this.peek(1);
          if (token.type === "block-scalar") {
            token.indent = "indent" in top ? top.indent : 0;
          } else if (token.type === "flow-collection" && top.type === "document") {
            token.indent = 0;
          }
          if (token.type === "flow-collection")
            fixFlowSeqItems(token);
          switch (top.type) {
            case "document":
              top.value = token;
              break;
            case "block-scalar":
              top.props.push(token);
              break;
            case "block-map": {
              const it = top.items[top.items.length - 1];
              if (it.value) {
                top.items.push({ start: [], key: token, sep: [] });
                this.onKeyLine = true;
                return;
              } else if (it.sep) {
                it.value = token;
              } else {
                Object.assign(it, { key: token, sep: [] });
                this.onKeyLine = !it.explicitKey;
                return;
              }
              break;
            }
            case "block-seq": {
              const it = top.items[top.items.length - 1];
              if (it.value)
                top.items.push({ start: [], value: token });
              else
                it.value = token;
              break;
            }
            case "flow-collection": {
              const it = top.items[top.items.length - 1];
              if (!it || it.value)
                top.items.push({ start: [], key: token, sep: [] });
              else if (it.sep)
                it.value = token;
              else
                Object.assign(it, { key: token, sep: [] });
              return;
            }
            /* istanbul ignore next should not happen */
            default:
              yield* this.pop();
              yield* this.pop(token);
          }
          if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
            const last = token.items[token.items.length - 1];
            if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
              if (top.type === "document")
                top.end = last.start;
              else
                top.items.push({ start: last.start });
              token.items.splice(-1, 1);
            }
          }
        }
      }
      *stream() {
        switch (this.type) {
          case "directive-line":
            yield { type: "directive", offset: this.offset, source: this.source };
            return;
          case "byte-order-mark":
          case "space":
          case "comment":
          case "newline":
            yield this.sourceToken;
            return;
          case "doc-mode":
          case "doc-start": {
            const doc = {
              type: "document",
              offset: this.offset,
              start: []
            };
            if (this.type === "doc-start")
              doc.start.push(this.sourceToken);
            this.stack.push(doc);
            return;
          }
        }
        yield {
          type: "error",
          offset: this.offset,
          message: `Unexpected ${this.type} token in YAML stream`,
          source: this.source
        };
      }
      *document(doc) {
        if (doc.value)
          return yield* this.lineEnd(doc);
        switch (this.type) {
          case "doc-start": {
            if (findNonEmptyIndex(doc.start) !== -1) {
              yield* this.pop();
              yield* this.step();
            } else
              doc.start.push(this.sourceToken);
            return;
          }
          case "anchor":
          case "tag":
          case "space":
          case "comment":
          case "newline":
            doc.start.push(this.sourceToken);
            return;
        }
        const bv = this.startBlockValue(doc);
        if (bv)
          this.stack.push(bv);
        else {
          yield {
            type: "error",
            offset: this.offset,
            message: `Unexpected ${this.type} token in YAML document`,
            source: this.source
          };
        }
      }
      *scalar(scalar) {
        if (this.type === "map-value-ind") {
          const prev = getPrevProps(this.peek(2));
          const start = getFirstKeyStartProps(prev);
          let sep;
          if (scalar.end) {
            sep = scalar.end;
            sep.push(this.sourceToken);
            delete scalar.end;
          } else
            sep = [this.sourceToken];
          const map = {
            type: "block-map",
            offset: scalar.offset,
            indent: scalar.indent,
            items: [{ start, key: scalar, sep }]
          };
          this.onKeyLine = true;
          this.stack[this.stack.length - 1] = map;
        } else
          yield* this.lineEnd(scalar);
      }
      *blockScalar(scalar) {
        switch (this.type) {
          case "space":
          case "comment":
          case "newline":
            scalar.props.push(this.sourceToken);
            return;
          case "scalar":
            scalar.source = this.source;
            this.atNewLine = true;
            this.indent = 0;
            if (this.onNewLine) {
              let nl = this.source.indexOf("\n") + 1;
              while (nl !== 0) {
                this.onNewLine(this.offset + nl);
                nl = this.source.indexOf("\n", nl) + 1;
              }
            }
            yield* this.pop();
            break;
          /* istanbul ignore next should not happen */
          default:
            yield* this.pop();
            yield* this.step();
        }
      }
      *blockMap(map) {
        const it = map.items[map.items.length - 1];
        switch (this.type) {
          case "newline":
            this.onKeyLine = false;
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              it.start.push(this.sourceToken);
            }
            return;
          case "space":
          case "comment":
            if (it.value) {
              map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              if (this.atIndentedComment(it.start, map.indent)) {
                const prev = map.items[map.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  map.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
        }
        if (this.indent >= map.indent) {
          const atMapIndent = !this.onKeyLine && this.indent === map.indent;
          const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
          let start = [];
          if (atNextItem && it.sep && !it.value) {
            const nl = [];
            for (let i = 0; i < it.sep.length; ++i) {
              const st = it.sep[i];
              switch (st.type) {
                case "newline":
                  nl.push(i);
                  break;
                case "space":
                  break;
                case "comment":
                  if (st.indent > map.indent)
                    nl.length = 0;
                  break;
                default:
                  nl.length = 0;
              }
            }
            if (nl.length >= 2)
              start = it.sep.splice(nl[1]);
          }
          switch (this.type) {
            case "anchor":
            case "tag":
              if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start });
                this.onKeyLine = true;
              } else if (it.sep) {
                it.sep.push(this.sourceToken);
              } else {
                it.start.push(this.sourceToken);
              }
              return;
            case "explicit-key-ind":
              if (!it.sep && !it.explicitKey) {
                it.start.push(this.sourceToken);
                it.explicitKey = true;
              } else if (atNextItem || it.value) {
                start.push(this.sourceToken);
                map.items.push({ start, explicitKey: true });
              } else {
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: [this.sourceToken], explicitKey: true }]
                });
              }
              this.onKeyLine = true;
              return;
            case "map-value-ind":
              if (it.explicitKey) {
                if (!it.sep) {
                  if (includesToken(it.start, "newline")) {
                    Object.assign(it, { key: null, sep: [this.sourceToken] });
                  } else {
                    const start2 = getFirstKeyStartProps(it.start);
                    this.stack.push({
                      type: "block-map",
                      offset: this.offset,
                      indent: this.indent,
                      items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                    });
                  }
                } else if (it.value) {
                  map.items.push({ start: [], key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start, key: null, sep: [this.sourceToken] }]
                  });
                } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
                  const start2 = getFirstKeyStartProps(it.start);
                  const key = it.key;
                  const sep = it.sep;
                  sep.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key, sep }]
                  });
                } else if (start.length > 0) {
                  it.sep = it.sep.concat(start, this.sourceToken);
                } else {
                  it.sep.push(this.sourceToken);
                }
              } else {
                if (!it.sep) {
                  Object.assign(it, { key: null, sep: [this.sourceToken] });
                } else if (it.value || atNextItem) {
                  map.items.push({ start, key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: [], key: null, sep: [this.sourceToken] }]
                  });
                } else {
                  it.sep.push(this.sourceToken);
                }
              }
              this.onKeyLine = true;
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start, key: fs, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs);
              } else {
                Object.assign(it, { key: fs, sep: [] });
                this.onKeyLine = true;
              }
              return;
            }
            default: {
              const bv = this.startBlockValue(map);
              if (bv) {
                if (bv.type === "block-seq") {
                  if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                    yield* this.pop({
                      type: "error",
                      offset: this.offset,
                      message: "Unexpected block-seq-ind on same line with key",
                      source: this.source
                    });
                    return;
                  }
                } else if (atMapIndent) {
                  map.items.push({ start });
                }
                this.stack.push(bv);
                return;
              }
            }
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *blockSequence(seq) {
        const it = seq.items[seq.items.length - 1];
        switch (this.type) {
          case "newline":
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                seq.items.push({ start: [this.sourceToken] });
            } else
              it.start.push(this.sourceToken);
            return;
          case "space":
          case "comment":
            if (it.value)
              seq.items.push({ start: [this.sourceToken] });
            else {
              if (this.atIndentedComment(it.start, seq.indent)) {
                const prev = seq.items[seq.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  seq.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
          case "anchor":
          case "tag":
            if (it.value || this.indent <= seq.indent)
              break;
            it.start.push(this.sourceToken);
            return;
          case "seq-item-ind":
            if (this.indent !== seq.indent)
              break;
            if (it.value || includesToken(it.start, "seq-item-ind"))
              seq.items.push({ start: [this.sourceToken] });
            else
              it.start.push(this.sourceToken);
            return;
        }
        if (this.indent > seq.indent) {
          const bv = this.startBlockValue(seq);
          if (bv) {
            this.stack.push(bv);
            return;
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *flowCollection(fc) {
        const it = fc.items[fc.items.length - 1];
        if (this.type === "flow-error-end") {
          let top;
          do {
            yield* this.pop();
            top = this.peek(1);
          } while (top?.type === "flow-collection");
        } else if (fc.end.length === 0) {
          switch (this.type) {
            case "comma":
            case "explicit-key-ind":
              if (!it || it.sep)
                fc.items.push({ start: [this.sourceToken] });
              else
                it.start.push(this.sourceToken);
              return;
            case "map-value-ind":
              if (!it || it.value)
                fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              return;
            case "space":
            case "comment":
            case "newline":
            case "anchor":
            case "tag":
              if (!it || it.value)
                fc.items.push({ start: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                it.start.push(this.sourceToken);
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs, sep: [] });
              else if (it.sep)
                this.stack.push(fs);
              else
                Object.assign(it, { key: fs, sep: [] });
              return;
            }
            case "flow-map-end":
            case "flow-seq-end":
              fc.end.push(this.sourceToken);
              return;
          }
          const bv = this.startBlockValue(fc);
          if (bv)
            this.stack.push(bv);
          else {
            yield* this.pop();
            yield* this.step();
          }
        } else {
          const parent = this.peek(2);
          if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
            yield* this.pop();
            yield* this.step();
          } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            fixFlowSeqItems(fc);
            const sep = fc.end.splice(1, fc.end.length);
            sep.push(this.sourceToken);
            const map = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start, key: fc, sep }]
            };
            this.onKeyLine = true;
            this.stack[this.stack.length - 1] = map;
          } else {
            yield* this.lineEnd(fc);
          }
        }
      }
      flowScalar(type) {
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        return {
          type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
      }
      startBlockValue(parent) {
        switch (this.type) {
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return this.flowScalar(this.type);
          case "block-scalar-header":
            return {
              type: "block-scalar",
              offset: this.offset,
              indent: this.indent,
              props: [this.sourceToken],
              source: ""
            };
          case "flow-map-start":
          case "flow-seq-start":
            return {
              type: "flow-collection",
              offset: this.offset,
              indent: this.indent,
              start: this.sourceToken,
              items: [],
              end: []
            };
          case "seq-item-ind":
            return {
              type: "block-seq",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken] }]
            };
          case "explicit-key-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            start.push(this.sourceToken);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, explicitKey: true }]
            };
          }
          case "map-value-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start = getFirstKeyStartProps(prev);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start, key: null, sep: [this.sourceToken] }]
            };
          }
        }
        return null;
      }
      atIndentedComment(start, indent) {
        if (this.type !== "comment")
          return false;
        if (this.indent <= indent)
          return false;
        return start.every((st) => st.type === "newline" || st.type === "space");
      }
      *documentEnd(docEnd) {
        if (this.type !== "doc-mode") {
          if (docEnd.end)
            docEnd.end.push(this.sourceToken);
          else
            docEnd.end = [this.sourceToken];
          if (this.type === "newline")
            yield* this.pop();
        }
      }
      *lineEnd(token) {
        switch (this.type) {
          case "comma":
          case "doc-start":
          case "doc-end":
          case "flow-seq-end":
          case "flow-map-end":
          case "map-value-ind":
            yield* this.pop();
            yield* this.step();
            break;
          case "newline":
            this.onKeyLine = false;
          // fallthrough
          case "space":
          case "comment":
          default:
            if (token.end)
              token.end.push(this.sourceToken);
            else
              token.end = [this.sourceToken];
            if (this.type === "newline")
              yield* this.pop();
        }
      }
    };
    exports2.Parser = Parser;
  }
});

// node_modules/yaml/dist/public-api.js
var require_public_api = __commonJS({
  "node_modules/yaml/dist/public-api.js"(exports2) {
    "use strict";
    var composer = require_composer();
    var Document2 = require_Document();
    var errors = require_errors();
    var log = require_log();
    var identity = require_identity();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    function parseOptions(options) {
      const prettyErrors = options.prettyErrors !== false;
      const lineCounter$1 = options.lineCounter || prettyErrors && new lineCounter.LineCounter() || null;
      return { lineCounter: lineCounter$1, prettyErrors };
    }
    function parseAllDocuments(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      const docs = Array.from(composer$1.compose(parser$1.parse(source)));
      if (prettyErrors && lineCounter2)
        for (const doc of docs) {
          doc.errors.forEach(errors.prettifyError(source, lineCounter2));
          doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
        }
      if (docs.length > 0)
        return docs;
      return Object.assign([], { empty: true }, composer$1.streamInfo());
    }
    function parseDocument2(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      let doc = null;
      for (const _doc of composer$1.compose(parser$1.parse(source), true, source.length)) {
        if (!doc)
          doc = _doc;
        else if (doc.options.logLevel !== "silent") {
          doc.errors.push(new errors.YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
          break;
        }
      }
      if (prettyErrors && lineCounter2) {
        doc.errors.forEach(errors.prettifyError(source, lineCounter2));
        doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
      }
      return doc;
    }
    function parse(src, reviver, options) {
      let _reviver = void 0;
      if (typeof reviver === "function") {
        _reviver = reviver;
      } else if (options === void 0 && reviver && typeof reviver === "object") {
        options = reviver;
      }
      const doc = parseDocument2(src, options);
      if (!doc)
        return null;
      doc.warnings.forEach((warning) => log.warn(doc.options.logLevel, warning));
      if (doc.errors.length > 0) {
        if (doc.options.logLevel !== "silent")
          throw doc.errors[0];
        else
          doc.errors = [];
      }
      return doc.toJS(Object.assign({ reviver: _reviver }, options));
    }
    function stringify(value, replacer, options) {
      let _replacer = null;
      if (typeof replacer === "function" || Array.isArray(replacer)) {
        _replacer = replacer;
      } else if (options === void 0 && replacer) {
        options = replacer;
      }
      if (typeof options === "string")
        options = options.length;
      if (typeof options === "number") {
        const indent = Math.round(options);
        options = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
      }
      if (value === void 0) {
        const { keepUndefined } = options ?? replacer ?? {};
        if (!keepUndefined)
          return void 0;
      }
      if (identity.isDocument(value) && !_replacer)
        return value.toString(options);
      return new Document2.Document(value, _replacer, options).toString(options);
    }
    exports2.parse = parse;
    exports2.parseAllDocuments = parseAllDocuments;
    exports2.parseDocument = parseDocument2;
    exports2.stringify = stringify;
  }
});

// node_modules/yaml/dist/index.js
var require_dist = __commonJS({
  "node_modules/yaml/dist/index.js"(exports2) {
    "use strict";
    var composer = require_composer();
    var Document2 = require_Document();
    var Schema = require_Schema();
    var errors = require_errors();
    var Alias = require_Alias();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var cst = require_cst();
    var lexer = require_lexer();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    var publicApi = require_public_api();
    var visit = require_visit();
    exports2.Composer = composer.Composer;
    exports2.Document = Document2.Document;
    exports2.Schema = Schema.Schema;
    exports2.YAMLError = errors.YAMLError;
    exports2.YAMLParseError = errors.YAMLParseError;
    exports2.YAMLWarning = errors.YAMLWarning;
    exports2.Alias = Alias.Alias;
    exports2.isAlias = identity.isAlias;
    exports2.isCollection = identity.isCollection;
    exports2.isDocument = identity.isDocument;
    exports2.isMap = identity.isMap;
    exports2.isNode = identity.isNode;
    exports2.isPair = identity.isPair;
    exports2.isScalar = identity.isScalar;
    exports2.isSeq = identity.isSeq;
    exports2.Pair = Pair.Pair;
    exports2.Scalar = Scalar.Scalar;
    exports2.YAMLMap = YAMLMap.YAMLMap;
    exports2.YAMLSeq = YAMLSeq.YAMLSeq;
    exports2.CST = cst;
    exports2.Lexer = lexer.Lexer;
    exports2.LineCounter = lineCounter.LineCounter;
    exports2.Parser = parser.Parser;
    exports2.parse = publicApi.parse;
    exports2.parseAllDocuments = publicApi.parseAllDocuments;
    exports2.parseDocument = publicApi.parseDocument;
    exports2.stringify = publicApi.stringify;
    exports2.visit = visit.visit;
    exports2.visitAsync = visit.visitAsync;
  }
});

// src/automations.ts
var import_node_buffer = require("node:buffer");
var import_node_crypto = require("node:crypto");
var import_node_fs2 = require("node:fs");

// src/yaml-writer.ts
var import_node_fs = require("node:fs");
var import_node_util = require("node:util");
var import_yaml = __toESM(require_dist());
function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function applyDiff(doc, path2, before, after) {
  if ((0, import_node_util.isDeepStrictEqual)(before, after)) return;
  if (isPlainObject(before) && isPlainObject(after)) {
    for (const key of Object.keys(before)) {
      if (!Object.prototype.hasOwnProperty.call(after, key)) doc.deleteIn([...path2, key]);
    }
    for (const key of Object.keys(after)) {
      applyDiff(doc, [...path2, key], before[key], after[key]);
    }
    return;
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    const common = Math.min(before.length, after.length);
    for (let index = 0; index < common; index++) applyDiff(doc, [...path2, index], before[index], after[index]);
    for (let index = before.length - 1; index >= after.length; index--) doc.deleteIn([...path2, index]);
    for (let index = common; index < after.length; index++) doc.addIn(path2, after[index]);
    return;
  }
  doc.setIn(path2, after);
}
function writePreservingYaml(file, next) {
  const text = (0, import_node_fs.existsSync)(file) ? (0, import_node_fs.readFileSync)(file, "utf8") : "";
  const doc = text.trim() ? (0, import_yaml.parseDocument)(text, { merge: true }) : new import_yaml.Document();
  if (doc.errors.length > 0) throw doc.errors[0];
  const before = doc.toJS() ?? {};
  if ((0, import_node_util.isDeepStrictEqual)(before, next)) return false;
  applyDiff(doc, [], before, next);
  (0, import_node_fs.writeFileSync)(file, doc.toString());
  return true;
}

// src/automations.ts
var path = require("node:path");
var utilPath = path.join(require.main?.path, "dist", "util");
var joinPath = require(path.join(utilPath, "data")).default.joinPath;
var readIfExists = require(path.join(utilPath, "yaml")).default.readIfExists;
var writeIfChanged = require(path.join(utilPath, "yaml")).default.writeIfChanged;
function toArray(item) {
  return Array.isArray(item) ? item : [item];
}
function isDurationInSeconds(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}
var UNAVAILABLE_VALUES = /* @__PURE__ */ new Set(["unavailable", "unknown"]);
function isUnavailableValue(value) {
  return typeof value === "string" && UNAVAILABLE_VALUES.has(value);
}
function comparatorNamesValue(trigger, value) {
  const equalValue = trigger.state !== void 0 ? trigger.state : trigger.equal;
  return equalValue !== void 0 && toArray(equalValue).some((item) => item === value);
}
var MIDNIGHT_GRACE_MS = 2e3;
var CLOCK_WATCH_MS = 30 * 1e3;
var CLOCK_JUMP_MS = 60 * 1e3;
var WEBHOOK_DEFAULT_TIMEOUT_S = 10;
var WEBHOOK_TIMEOUT_REASON = "timeout";
var WEBHOOK_STOP_REASON = "extension stopped";
var WEBHOOK_BODY_PREFIX = 120;
var LATE_FIRE_MS = 10 * 60 * 1e3;
var LOCALTIME_PATH = "/etc/localtime";
var NO_SUN_TODAY = "no-sun-today";
var SUN_EVENT_NAMES = {
  solarNoon: "solar noon",
  nadir: "nadir",
  sunrise: "sunrise",
  sunset: "sunset",
  sunriseEnd: "end of sunrise",
  sunsetStart: "start of sunset",
  dawn: "dawn",
  dusk: "dusk",
  nauticalDawn: "nautical dawn",
  nauticalDusk: "nautical dusk",
  nightEnd: "end of astronomical night",
  night: "astronomical night",
  goldenHourEnd: "end of the golden hour",
  goldenHour: "golden hour"
};
var ONCE_FILE = "automations-once.yaml";
function parseClockSeconds(timeString) {
  if (typeof timeString !== "string" || timeString.length !== 8) return void 0;
  const match = /^(\d{2}):(\d{2}):(\d{2})$/.exec(timeString);
  if (!match) return void 0;
  const [hours, minutes, seconds] = [parseInt(match[1], 10), parseInt(match[2], 10), parseInt(match[3], 10)];
  if (hours > 23 || minutes > 59 || seconds > 59) return void 0;
  return hours * 3600 + minutes * 60 + seconds;
}
function parseTimeSpan(span, lenient = false) {
  if (typeof span !== "string") return void 0;
  const parts = span.split("-");
  if (parts.length < 2 || parts.length > 2 && !lenient) return void 0;
  const start = parseClockSeconds(parts[0]);
  const end = parseClockSeconds(parts[1]);
  if (start === void 0 || end === void 0) return void 0;
  if (start === end) return lenient ? { start, end, legacy: "equal ends mean all day" } : void 0;
  return parts.length > 2 ? { start, end, legacy: `the third part ${parts[2]} is ignored` } : { start, end };
}
function localClockSeconds(date) {
  return date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
}
function spanContains(span, seconds) {
  if (span.start === span.end) return true;
  if (span.start < span.end) return seconds >= span.start && seconds < span.end;
  return seconds >= span.start || seconds < span.end;
}
function clockInstant(year, month, day, seconds) {
  const at = new Date(year, month, day, Math.floor(seconds / 3600), Math.floor(seconds % 3600 / 60), seconds % 60);
  if (localClockSeconds(at) === seconds) return { at, skipped: false };
  const offset = at.getTimezoneOffset();
  let before = at.getTime() - 36 * 60 * 60 * 1e3;
  let after = at.getTime();
  if (new Date(before).getTimezoneOffset() === offset) return { at, skipped: false };
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (new Date(middle).getTimezoneOffset() === offset) after = middle;
    else before = middle;
  }
  return { at: new Date(after), skipped: true };
}
function formatClockSeconds(seconds) {
  const two = (value) => String(value).padStart(2, "0");
  return `${two(Math.floor(seconds / 3600))}:${two(Math.floor(seconds % 3600 / 60))}:${two(seconds % 60)}`;
}
function zoneKey(zoneOf) {
  return `${Intl.DateTimeFormat().resolvedOptions().timeZone}|${zoneOf.getTimezoneOffset()}`;
}
var ConfigSunCalc = /* @__PURE__ */ ((ConfigSunCalc2) => {
  ConfigSunCalc2["SOLAR_NOON"] = "solarNoon";
  ConfigSunCalc2["NADIR"] = "nadir";
  ConfigSunCalc2["SUNRISE"] = "sunrise";
  ConfigSunCalc2["SUNSET"] = "sunset";
  ConfigSunCalc2["SUNRISE_END"] = "sunriseEnd";
  ConfigSunCalc2["SUNSET_START"] = "sunsetStart";
  ConfigSunCalc2["DAWN"] = "dawn";
  ConfigSunCalc2["DUSK"] = "dusk";
  ConfigSunCalc2["NAUTICAL_DAWN"] = "nauticalDawn";
  ConfigSunCalc2["NAUTICAL_DUSK"] = "nauticalDusk";
  ConfigSunCalc2["NIGHT_END"] = "nightEnd";
  ConfigSunCalc2["NIGHT"] = "night";
  ConfigSunCalc2["GOLDEN_HOUR_END"] = "goldenHourEnd";
  ConfigSunCalc2["GOLDEN_HOUR"] = "goldenHour";
  return ConfigSunCalc2;
})(ConfigSunCalc || {});
var AUTOMATION_OPS = [
  "list",
  "read",
  "validate",
  "save",
  "remove",
  "enable",
  "disable",
  "test",
  "run",
  "history",
  "scenes",
  "scene_save",
  "scene_remove",
  "scene_run",
  "reload"
];
var RequestError = class extends Error {
  code;
  details;
  constructor(message, code = "invalid_request", details) {
    super(message);
    this.name = "RequestError";
    this.code = code;
    this.details = details;
  }
};
function stableJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableJson(item)).join(",")}]`;
  }
  if (value !== null && typeof value === "object") {
    const record = value;
    return `{${Object.keys(record).sort().filter((key) => record[key] !== void 0).map((key) => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
var InternalLogger = class {
  debug(message, ...args) {
    console.log(`\x1B[46m\x1B[97m[z2auto]\x1B[0m \x1B[38;5;247m${message}\x1B[0m`, ...args);
  }
  warning(message, ...args) {
    console.log(`\x1B[46m\x1B[97m[z2auto]\x1B[0m \x1B[38;5;220m${message}\x1B[0m`, ...args);
  }
  info(message, ...args) {
    console.log(`\x1B[46m\x1B[97m[z2auto]\x1B[0m \x1B[38;5;255m${message}\x1B[0m`, ...args);
  }
  error(message, ...args) {
    console.log(`\x1B[46m\x1B[97m[z2auto]\x1B[0m \x1B[38;5;9m${message}\x1B[0m`, ...args);
  }
};
var AutomationsExtension = class {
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
    this.automationsTopic = "zigbee2mqtt-automations";
    this.scenesTopic = "zigbee2mqtt-scenes";
    this.automationsTopicRegex = new RegExp(`^${this.automationsTopic}/(.*)`);
    this.scenesTopicRegex = new RegExp(`^${this.scenesTopic}/(.*)`);
    this.requestTopicRegex = new RegExp(`^${this.mqttBaseTopic}/${this.topicPrefix}/request/([a-z_]+)$`);
    this.logger.info(`[z2auto] Loading automations.js`);
    if (!this.parseConfig()) return;
    this.armTimeTriggers();
    this.startMidnightTimeout();
    this.startClockWatch();
    this.logger.info(`[z2auto] Automations.js loaded`);
  }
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
  // The digest of scenes.yaml as this extension last read or wrote it. A scene write compares the
  // file with this first: a hand edit made since the load would otherwise be replaced by the copy in
  // memory, refused scenes and all. `undefined` means the file was absent or unreadable at that
  // moment, and the guard stays off rather than refusing every write.
  scenesFileHash;
  // Scenes refused at load: on an inclusion cycle, or naming a friendly name two devices share.
  // They are not runnable, but they are still in scenes.yaml and every scene write must keep them
  // there: a refusal at load must never become a deletion at the next save (F-A, wave-4 critic).
  refusedScenes = {};
  // Why each scene was refused for an ambiguous name, so the published summary can carry the
  // reason the console shows, the same way `loadErrors` does for an automation.
  sceneLoadErrors = /* @__PURE__ */ new Map();
  eventAutomations = {};
  timeAutomations = {};
  // One handle per trigger instance: two `for` triggers of the same automation must not share a
  // slot, and a time trigger must not share a slot with an event trigger (T-44, T-15). The key is
  // the instance, not the trigger object: per-entity instances of one trigger, and automations
  // joined by a YAML anchor, would otherwise share the same slot (FIX-03).
  triggerForTimeouts = /* @__PURE__ */ new Map();
  timeTriggerTimeouts = /* @__PURE__ */ new Map();
  turnOffAfterTimeouts;
  midnightTimeout;
  clockWatchTimeout;
  // One controller per webhook request in flight, so unloading the extension can abort them instead
  // of letting a continuation run against a torn-down instance.
  webhookControllers = /* @__PURE__ */ new Set();
  watchedZone = "";
  // The zone /etc/localtime named when the watch last looked; undefined when the host has no such link.
  watchedLocaltime;
  // The absolute instant each armed time trigger is due, so the watch can tell one the clock
  // jumped past from one that is still ahead.
  armedFires = /* @__PURE__ */ new Map();
  // The occurrence (local date and time key) each time trigger last ran or was settled as missed.
  // One occurrence has one outcome: a clock stepped back across a fired time must not fire it again.
  settledOccurrences = /* @__PURE__ */ new Map();
  // The automation and absent event pairs already told to the event feed. A polar night lasts weeks,
  // so the sentence is published once when the absence starts and again only after the event has
  // come back and gone again or a different event of the automation is the one absent; the retained
  // summary carries the reason every day.
  noSunAnnounced = /* @__PURE__ */ new Set();
  watchedAt = 0;
  log;
  // The definitions exactly as they are stored in automations.yaml. Kept so `read` can return what
  // is on disk rather than a re-serialised internal object, and so `save` can rewrite the file
  // without losing the entries it does not touch.
  definitions = {};
  failedRegistrations = /* @__PURE__ */ new Set();
  // Why each of those was refused, so the published summary can carry the reason the owner needs
  // instead of the bare word "inactive". Kept in step with `failedRegistrations`.
  loadErrors = /* @__PURE__ */ new Map();
  // execute_once automations that already ran, as the file ONCE_FILE holds them.
  spentOnce = {};
  runtime = /* @__PURE__ */ new Map();
  pendingFor = /* @__PURE__ */ new Map();
  history = [];
  historyLimit = 200;
  loadedAt = (/* @__PURE__ */ new Date()).toISOString();
  // The bytes last published on the retained state topic. Every event used to republish the whole
  // snapshot even when nothing in it had changed; a 40-automation house writes 4.5 kB for one line
  // of news (F6). An unchanged snapshot is skipped, except on start, reload and reconnect, where
  // the retained message may have been lost and must be written again.
  lastStatePayload;
  // Topic names. `mqtt.publish` takes a topic relative to base_topic and prepends it; `subscribe`
  // and inbound message matching take the full topic.
  topicPrefix = "automations";
  stateTopic = "automations/state";
  eventTopic = "automations/event";
  requestTopicRegex;
  /**
   * Read both YAML files and register what they contain.
   * Returns false only when automations.yaml itself cannot be read: that is the one case in which
   * the extension has nothing to run.
   *
   * @returns {boolean} true when automations.yaml was read
   */
  parseConfig() {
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
  readScenes() {
    try {
      return readIfExists(joinPath("scenes.yaml")) || {};
    } catch (_error) {
      this.logger.info(`[z2auto] Error loading file scenes.yaml: see stderr for explanation`);
      return { ...this.scenes, ...this.refusedScenes };
    }
  }
  /**
   * Log the validation verdict of every scene. Scenes are validated by logging, exactly as before,
   * because a bad scene must never stop the extension from loading (T-41).
   *
   * @param configScenes the scenes to check
   */
  validateScenes(configScenes) {
    Object.entries(configScenes).forEach(([key, configScene]) => {
      const actions = toArray(configScene);
      this.logger.info(`[Scenes] Registering scene [${key}]`);
      if (configScene && typeof configScene === "object" && !Array.isArray(configScene) && configScene.entries !== void 0) {
        this.logger.error(
          `[Scenes] Config validation error for [${key}]: the scene is written as an object with an entries list, but a scene is a list of entries; write the entries directly under the scene name`
        );
        return;
      }
      for (const [index, action] of actions.entries()) {
        if (!action || typeof action !== "object") {
          this.logger.error(`[Scenes] Config validation error for [${key}]: entry ${index + 1} is not an object`);
          continue;
        }
        if (action.webhook !== void 0 && action.webhook !== null) {
          if (action.entity || action.scene !== void 0 && action.scene !== null) {
            this.logger.error(`[Scenes] Config validation error for [${key}]: entry ${index + 1} names more than one of entity, scene and webhook`);
          } else {
            const issue = this.webhookIssue(action, `entry ${index + 1}`);
            if (issue !== void 0) this.logger.error(`[Scenes] Config validation error for [${key}]: ${issue}`);
          }
          continue;
        }
        if (action.entity) {
          if (!this.zigbee.resolveEntity(action.entity)) {
            this.logger.error(`[Scenes] Config validation error for [${key}]: entity #${action.entity}# not found`);
          }
          if (!action.payload) {
            this.logger.error(`[Scenes] Config validation error for [${key}]: entity #${action.entity}# payload not found`);
          }
        } else if (action.scene) {
          this.logger.info(`[Scenes] - scene #${action.scene}#`);
        } else {
          this.logger.error(`[Scenes] Config validation error for [${key}]: entry ${index + 1} has neither an entity nor a scene`);
        }
        if (action.turn_off_after !== void 0 && !isDurationInSeconds(action.turn_off_after)) {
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
  findSceneCycles(configScenes) {
    const cycles = [];
    const phase = /* @__PURE__ */ new Map();
    const stack = [];
    const visit = (name) => {
      const current = phase.get(name);
      if (current === "done") return;
      if (current === "visiting") {
        cycles.push([...stack.slice(stack.indexOf(name)), name]);
        return;
      }
      phase.set(name, "visiting");
      stack.push(name);
      for (const entry of toArray(configScenes[name])) {
        if (entry && typeof entry === "object" && entry.scene !== void 0 && entry.scene !== null) {
          const target = String(entry.scene);
          if (configScenes[target] !== void 0) visit(target);
        }
      }
      stack.pop();
      phase.set(name, "done");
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
  installScenes(configScenes) {
    const errors = /* @__PURE__ */ new Map();
    const refused = /* @__PURE__ */ new Set();
    for (const cycle of this.findSceneCycles(configScenes)) {
      for (const name of cycle) refused.add(name);
      this.logger.error(`[Scenes] Config validation error: scene inclusion cycle ${cycle.map((name) => `#${name}#`).join(" -> ")}; the scenes on this cycle were not loaded`);
    }
    for (const [name, entries] of Object.entries(configScenes)) {
      if (refused.has(name)) continue;
      const issue = this.sceneAmbiguityIssue(entries);
      if (issue === void 0) continue;
      refused.add(name);
      errors.set(name, issue);
      this.logger.error(`[Scenes] Config validation error for [${name}]: ${issue.message}`);
    }
    if (refused.size === 0) return { scenes: configScenes, refused: {}, errors };
    const kept = {};
    const refusedScenes = {};
    for (const [name, entries] of Object.entries(configScenes)) {
      if (refused.has(name)) refusedScenes[name] = entries;
      else kept[name] = entries;
    }
    return { scenes: kept, refused: refusedScenes, errors };
  }
  /**
   * Read and install scenes.yaml.
   */
  loadScenes() {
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
  readAutomations() {
    try {
      return readIfExists(joinPath("automations.yaml")) || {};
    } catch (error) {
      this.logger.error(`[z2auto] Error loading file automations.yaml: see stderr for explanation`);
      console.log(error);
      return void 0;
    }
  }
  /**
   * Keep the definitions and register each entry. A single bad automation is logged and skipped
   * (T-41).
   *
   * @param configAutomations the definitions to install
   */
  installAutomations(configAutomations) {
    this.definitions = configAutomations;
    this.loadSpentOnce();
    Object.entries(configAutomations).forEach(([key, configAutomation]) => {
      try {
        this.registerAutomation(key, configAutomation);
      } catch (error) {
        this.logger.error(`[z2auto] Config validation error for [${key}]: ${error instanceof Error ? error.message : String(error)}; automation skipped`);
      }
    });
  }
  /**
   * Read and install automations.yaml.
   *
   * @returns {boolean} true when automations.yaml was read
   */
  loadAutomations() {
    const configAutomations = this.readAutomations();
    if (configAutomations === void 0) return false;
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
  addTimeAutomation(key, automation) {
    if (!this.timeAutomations[key]) this.timeAutomations[key] = [];
    this.timeAutomations[key].push(automation);
    this.startTimeTriggers(key, automation);
  }
  /**
   * Arm a timer for every registered time trigger.
   */
  armTimeTriggers() {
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
  registerAutomation(key, configAutomation) {
    if (!configAutomation || typeof configAutomation !== "object") {
      this.failedRegistrations.add(key);
      this.loadErrors.set(key, { path: "", message: "automation body is empty" });
      this.logger.error(`[z2auto] Config validation error for [${key}]: automation body is empty`);
      return;
    }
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
      if (trigger.time !== void 0) {
        const timeTrigger = trigger;
        this.logger.info(`[z2auto] Registering time automation [${key}] trigger: ${timeTrigger.time}`);
        const suncalcs = Object.values(ConfigSunCalc);
        if (suncalcs.includes(timeTrigger.time)) {
          const time = this.sunKeyFor(key, timeTrigger);
          this.log.debug(`[z2auto] Registering time automation [${key}] trigger: ${time}`);
          this.addTimeAutomation(time, {
            name: key,
            triggerIndex,
            execute_once: configAutomation.execute_once,
            trigger: timeTrigger,
            noSunReason: time === NO_SUN_TODAY ? this.sunUnavailableSentence(timeTrigger) : void 0,
            action: actions,
            condition: conditions
          });
        } else if (this.matchTimeString(timeTrigger.time)) {
          this.addTimeAutomation(timeTrigger.time, {
            name: key,
            triggerIndex,
            execute_once: configAutomation.execute_once,
            trigger: timeTrigger,
            action: actions,
            condition: conditions
          });
        } else {
          this.logger.error(`[z2auto] Config validation error for [${key}]: time syntax error for ${trigger.time}`);
          return;
        }
      }
      if (trigger.entity !== void 0) {
        const eventTrigger = trigger;
        this.logger.info(`[z2auto] Registering event automation [${key}] trigger: entity #${eventTrigger.entity}#`);
        const entities = toArray(eventTrigger.entity);
        for (const entity of entities) {
          const resolvedEntity = this.zigbee.resolveEntity(entity);
          if (!resolvedEntity) {
            this.logger.error(`[z2auto] Config validation error for [${key}]: trigger entity #${entity}# not found`);
            return;
          }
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
            condition: conditions
          });
        }
      }
    }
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
  sunKeyFor(name, trigger) {
    const at = this.sunEventOnDate(trigger, String(trigger.time), /* @__PURE__ */ new Date());
    if (at === void 0) {
      this.logger.warning(`[z2auto] [${name}] ${trigger.time} does not occur today at latitude:${trigger.latitude} longitude:${trigger.longitude}, so it is not armed today`);
      return NO_SUN_TODAY;
    }
    this.logger.debug(`[z2auto] Sun at latitude:${trigger.latitude} longitude:${trigger.longitude} elevation:${trigger.elevation ?? 0}: ${trigger.time} is ${at.toLocaleString()}`);
    return at.toLocaleTimeString("en-GB", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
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
  sunEventOnDate(place, event, date) {
    const sunCalc = new SunCalc();
    const localDate = (candidate) => `${candidate.getFullYear()}-${candidate.getMonth()}-${candidate.getDate()}`;
    const wanted = localDate(date);
    for (const dayOffset of [0, -1, 1]) {
      const noon = new Date(date.getFullYear(), date.getMonth(), date.getDate() + dayOffset, 12);
      const times = sunCalc.getTimes(noon, place.latitude, place.longitude, place.elevation ?? 0);
      const candidate = times[event];
      if (candidate instanceof Date && !Number.isNaN(candidate.getTime()) && localDate(candidate) === wanted) {
        return candidate;
      }
    }
    return void 0;
  }
  /**
   * Where a sun condition looks the sun up: its own coordinates when it has them, otherwise those
   * of the trigger it belongs to, which is a sun or clock trigger that carries them.
   *
   * @param condition the sun condition
   * @param trigger the automation's trigger, for its coordinates
   * @returns {{latitude: number, longitude: number, elevation: number}|undefined} the place, or undefined when there is none
   */
  sunConditionPlace(condition, trigger) {
    if (condition.latitude !== void 0 || condition.longitude !== void 0) {
      if (typeof condition.latitude !== "number" || typeof condition.longitude !== "number") return void 0;
      return { latitude: condition.latitude, longitude: condition.longitude, elevation: typeof condition.elevation === "number" ? condition.elevation : 0 };
    }
    if (trigger !== void 0 && typeof trigger.latitude === "number" && typeof trigger.longitude === "number") {
      return { latitude: trigger.latitude, longitude: trigger.longitude, elevation: typeof condition.elevation === "number" ? condition.elevation : trigger.elevation ?? 0 };
    }
    return void 0;
  }
  /**
   * The trigger a sun condition takes its coordinates from: the first one that carries a latitude
   * and a longitude.
   *
   * @param triggers the definition's triggers
   * @returns {ConfigTimeTrigger|undefined} the trigger, or undefined when none has coordinates
   */
  placeTriggerOf(triggers) {
    return triggers.find(
      (trigger) => typeof trigger.latitude === "number" && typeof trigger.longitude === "number"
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
  evaluateSunCondition(condition, trigger) {
    const event = String(condition.sun);
    if (event !== "sunrise" /* SUNRISE */ && event !== "sunset" /* SUNSET */) {
      return { result: false, message: `config validation error: condition sun #${event}# is not sunrise or sunset, condition is false` };
    }
    const offset = condition.offset === void 0 ? 0 : condition.offset;
    if (typeof offset !== "number" || !Number.isFinite(offset)) {
      return { result: false, message: `config validation error: condition offset #${String(condition.offset)}# is not a number of minutes, condition is false` };
    }
    if (condition.after !== void 0 && typeof condition.after !== "boolean") {
      return { result: false, message: `config validation error: condition after #${String(condition.after)}# is not true or false, condition is false` };
    }
    const place = this.sunConditionPlace(condition, trigger);
    if (place === void 0) {
      return { result: false, message: `config validation error: condition sun #${event}# has no latitude and longitude, condition is false` };
    }
    const now = /* @__PURE__ */ new Date();
    const lastOf = (name, shiftMinutes) => {
      for (const offsetDays of [0, -1]) {
        const at = this.sunEventOnDate(place, name, new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays));
        if (at !== void 0 && at.getTime() + shiftMinutes * 6e4 <= now.getTime()) return at;
      }
      return void 0;
    };
    const other = event === "sunrise" /* SUNRISE */ ? "sunset" /* SUNSET */ : "sunrise" /* SUNRISE */;
    const lastEvent = lastOf(event, offset);
    const lastOther = lastOf(other, 0);
    if (lastEvent === void 0 || lastOther === void 0) {
      const missing = lastEvent === void 0 ? event : other;
      return {
        result: false,
        message: `sun condition is false for ${event}: the ${missing} does not occur at latitude ${place.latitude}, longitude ${place.longitude} on ${now.toLocaleDateString()}`
      };
    }
    const after = lastEvent.getTime() + offset * 6e4 > lastOther.getTime();
    const result = condition.after === false ? !after : after;
    const message = `sun condition is ${result ? "true" : "false"} for ${this.stringify(condition)}: the last ${event} was ${lastEvent.toLocaleString()} and the last ${other} was ${lastOther.toLocaleString()}`;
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
  noSunDetailsFor(name) {
    return (this.timeAutomations[NO_SUN_TODAY] ?? []).filter((automation) => automation.name === name && automation.noSunReason !== void 0).map((automation) => ({ reason: automation.noSunReason, event: String(automation.trigger.time) }));
  }
  /**
   * The sentence for a sun event that does not happen on today's date. It names the event that is
   * absent and asserts no physical cause, because a missing sunrise is polar night and polar day
   * alike. Its closing clause says when the event returns, worked out from the actual recurrence.
   *
   * @param trigger the sun trigger, with numeric latitude and longitude
   * @returns {string} the sentence
   */
  sunUnavailableSentence(trigger) {
    const event = String(trigger.time);
    const now = /* @__PURE__ */ new Date();
    const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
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
  sunRecurrenceClause(trigger, now) {
    const sunCalc = new SunCalc();
    const elevation = trigger.elevation ? trigger.elevation : 0;
    for (let offset = 0; offset <= 366; offset += 1) {
      const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, 12);
      const times = sunCalc.getTimes(day, trigger.latitude, trigger.longitude, elevation);
      const at = times[String(trigger.time)];
      if (at === void 0 || Number.isNaN(at.getTime()) || at.getTime() < now.getTime()) continue;
      return at.getFullYear() === now.getFullYear() ? "it comes back later in the year" : "it comes back next year";
    }
    return "it never occurs at this location";
  }
  /**
   * Tell the event feed, once per absence, about every sun trigger that has no event today.
   * Every path that changes which automations are registered — start, the nightly reload, save,
   * remove, enable/disable, reload and the clock watch — runs this after the state is published, so
   * the feed never lags the retained reason. One absence is one trigger, so two absent triggers of
   * one automation get one row each and a changed absent event is announced again. On a day every
   * event happens, it publishes nothing.
   */
  announceNoSunToday() {
    const current = /* @__PURE__ */ new Set();
    for (const automation of this.timeAutomations[NO_SUN_TODAY] ?? []) {
      if (automation.noSunReason === void 0) continue;
      const event = String(automation.trigger.time);
      const key = `${automation.name}\0${automation.triggerIndex ?? ""}\0${event}`;
      current.add(key);
      if (this.noSunAnnounced.has(key)) continue;
      this.noSunAnnounced.add(key);
      this.emitEvent({ at: (/* @__PURE__ */ new Date()).toISOString(), name: automation.name, type: "not_armed", trigger: { kind: "suncalc", time: event }, reason: automation.noSunReason });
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
  sunEventOccursSometime(trigger) {
    const sunCalc = new SunCalc();
    const elevation = trigger.elevation ? trigger.elevation : 0;
    const year = (/* @__PURE__ */ new Date()).getFullYear();
    for (let day = 1; day <= 366; day += 1) {
      const times = sunCalc.getTimes(new Date(year, 0, day, 12), trigger.latitude, trigger.longitude, elevation);
      const at = times[String(trigger.time)];
      if (at !== void 0 && !Number.isNaN(at.getTime())) return true;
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
  warnAboutLegacySpans(key, configAutomation) {
    for (const condition of configAutomation.condition ? toArray(configAutomation.condition) : []) {
      const between = condition?.between;
      const legacy = between === void 0 ? void 0 : parseTimeSpan(between, true)?.legacy;
      if (legacy !== void 0) {
        this.logger.warning(
          `[z2auto] [${key}] condition between ${between} is an old form that is no longer saved: ${legacy}. It still runs as before; write it as start-end to save it again`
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
  firstUnresolvedEntity(entity) {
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
  ambiguousEntityIssue(key) {
    const matches = this.entitiesNamed(key);
    if (matches.length < 2) return void 0;
    const candidates = matches.map((entity) => {
      const model = entity.zh?.modelID;
      return typeof model === "string" && model.length > 0 ? `${entity.ID} (${model})` : String(entity.ID);
    });
    return `entity #${key}# is ambiguous: ${matches.length} devices share that name (${candidates.join(", ")}); rename one or use its IEEE address`;
  }
  /**
   * Every device and group whose friendly name is exactly `key`.
   *
   * @param key the entity id or friendly name a definition names
   * @returns {Array<Device | Group>} the entities that share that name; empty when none does
   */
  entitiesNamed(key) {
    const matches = [];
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
  sceneAmbiguityIssue(configScene) {
    for (const [index, entry] of toArray(configScene).entries()) {
      if (!entry || typeof entry !== "object") continue;
      const action = entry;
      if (!action.entity) continue;
      const message = this.ambiguousEntityIssue(String(action.entity));
      if (message !== void 0) return { path: `entry[${index}]`, message };
    }
    return void 0;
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
  validateAutomation(configAutomation, legacySpans = false) {
    const issues = [];
    const push = (path2, message) => {
      issues.push({ path: path2, message });
    };
    if (!configAutomation || typeof configAutomation !== "object") {
      push("", "automation body is empty");
      return issues;
    }
    const actions = configAutomation.action ? toArray(configAutomation.action) : [];
    const conditions = configAutomation.condition ? toArray(configAutomation.condition) : [];
    const triggers = configAutomation.trigger ? toArray(configAutomation.trigger) : [];
    if (!configAutomation.trigger) {
      push("trigger", "no triggers defined");
    }
    if (!configAutomation.action) {
      push("action", "no actions defined");
    }
    for (const [index, trigger] of triggers.entries()) {
      const path2 = `trigger[${index}]`;
      if (!trigger || typeof trigger !== "object") {
        push(path2, "trigger is empty");
        continue;
      }
      const eventTrigger = trigger;
      if (!trigger.time && !trigger.entity) {
        push(path2, "trigger entity not defined");
        continue;
      }
      if (!trigger.time) {
        const missing = this.firstUnresolvedEntity(trigger.entity);
        if (missing !== void 0) {
          push(path2, `trigger entity #${missing}# not found`);
          continue;
        }
      }
      if (trigger.time !== void 0) {
        const timeTrigger = trigger;
        if (Object.values(ConfigSunCalc).includes(String(timeTrigger.time))) {
          if (typeof timeTrigger.latitude !== "number" || typeof timeTrigger.longitude !== "number") {
            push(path2, `latitude and longitude are mandatory for ${trigger.time}`);
          } else if (!legacySpans && !this.sunEventOccursSometime(timeTrigger)) {
            push(
              path2,
              `The sun event ${trigger.time} never occurs at latitude ${timeTrigger.latitude}, longitude ${timeTrigger.longitude} at any time of the year, so this trigger could never fire; check the coordinates`
            );
          }
        } else if (!this.matchTimeString(String(timeTrigger.time))) {
          push(path2, `time syntax error for ${trigger.time}`);
        }
      }
      if (trigger.time === void 0 && eventTrigger.action === void 0 && eventTrigger.attribute === void 0 && eventTrigger.state === void 0) {
        push(path2, "trigger has none of action, attribute or state");
      }
      if (eventTrigger.above !== void 0 && eventTrigger.below !== void 0 && eventTrigger.above >= eventTrigger.below) {
        push(path2, `trigger above ${eventTrigger.above} is not below ${eventTrigger.below}`);
      }
      if (eventTrigger.for !== void 0 && !isDurationInSeconds(eventTrigger.for)) {
        push(path2, `trigger for #${eventTrigger.for}# is not a number of seconds`);
      }
      if (trigger.entity !== void 0) {
        const missing = this.firstUnresolvedEntity(eventTrigger.entity);
        if (missing !== void 0) {
          push(path2, `trigger entity #${missing}# not found`);
        }
        for (const id of toArray(eventTrigger.entity)) {
          const ambiguous = this.ambiguousEntityIssue(String(id));
          if (ambiguous !== void 0) push(path2, ambiguous);
        }
      }
    }
    for (const [index, action] of actions.entries()) {
      const path2 = `action[${index}]`;
      if (!action || typeof action !== "object") {
        push(path2, "action is empty");
        continue;
      }
      if (action.webhook !== void 0 && action.webhook !== null) {
        if (action.entity || action.scene !== void 0 && action.scene !== null) {
          push(path2, `${path2} names more than one of entity, scene and webhook`);
        }
        const issue = this.webhookIssue(action, path2);
        if (issue !== void 0) push(path2, issue);
        continue;
      }
      if (!action.entity && (action.scene === void 0 || action.scene === null)) {
        push(path2, "action entity or action scene not defined");
        continue;
      }
      if (action.entity && !this.zigbee.resolveEntity(action.entity)) {
        push(path2, `action entity #${action.entity}# not found`);
        continue;
      }
      if (action.entity) {
        const ambiguous = this.ambiguousEntityIssue(String(action.entity));
        if (ambiguous !== void 0) push(path2, ambiguous);
      }
      if (action.entity && !action.payload) {
        push(path2, "action payload not defined");
      }
      if (action.scene !== void 0 && action.scene !== null && !this.scenes[String(action.scene)]) {
        push(path2, `action scene #${action.scene}# not found`);
      }
      if (action.turn_off_after !== void 0 && !isDurationInSeconds(action.turn_off_after)) {
        push(path2, `turn_off_after #${action.turn_off_after}# is not a number of seconds`);
      }
    }
    for (const [index, condition] of conditions.entries()) {
      const path2 = `condition[${index}]`;
      if (!condition || typeof condition !== "object") {
        push(path2, "condition is empty");
        continue;
      }
      if (!condition.entity && condition.sun === void 0 && !condition.after && !condition.before && !condition.between && !condition.weekday) {
        push(path2, "condition unknown");
        continue;
      }
      const sunCondition = condition;
      if (sunCondition.sun !== void 0) {
        if (String(sunCondition.sun) !== "sunrise" /* SUNRISE */ && String(sunCondition.sun) !== "sunset" /* SUNSET */) {
          push(path2, `condition sun #${sunCondition.sun}# is not sunrise or sunset`);
        }
        if (sunCondition.offset !== void 0 && (typeof sunCondition.offset !== "number" || !Number.isFinite(sunCondition.offset))) {
          push(path2, `condition offset #${String(sunCondition.offset)}# is not a number of minutes`);
        }
        if (sunCondition.after !== void 0 && typeof sunCondition.after !== "boolean") {
          push(path2, `condition after #${String(sunCondition.after)}# is not true or false`);
        }
        if (condition.before !== void 0 || condition.between !== void 0 || condition.weekday !== void 0) {
          push(path2, "condition sun cannot be combined with before, between or weekday");
        }
        if ((sunCondition.latitude !== void 0 || sunCondition.longitude !== void 0) && (typeof sunCondition.latitude !== "number" || typeof sunCondition.longitude !== "number")) {
          push(path2, `condition sun #${sunCondition.sun}# needs both latitude and longitude`);
        } else if (this.sunConditionPlace(sunCondition, this.placeTriggerOf(triggers)) === void 0) {
          push(path2, `condition sun #${sunCondition.sun}# needs latitude and longitude: set them on the condition, or give the automation a sun trigger that has them`);
        }
        continue;
      }
      if (condition.entity && !this.zigbee.resolveEntity(condition.entity)) {
        push(path2, `condition entity #${condition.entity}# not found`);
      }
      if (condition.entity) {
        const ambiguous = this.ambiguousEntityIssue(String(condition.entity));
        if (ambiguous !== void 0) push(path2, ambiguous);
      }
      const timeCondition = condition;
      if (timeCondition.after !== void 0 && !this.matchTimeString(timeCondition.after)) {
        push(path2, `condition after #${timeCondition.after}# is not a time`);
      }
      if (timeCondition.before !== void 0 && !this.matchTimeString(timeCondition.before)) {
        push(path2, `condition before #${timeCondition.before}# is not a time`);
      }
      if (timeCondition.between !== void 0 && parseTimeSpan(timeCondition.between, legacySpans) === void 0) {
        push(path2, `condition between #${timeCondition.between}# is not a time span`);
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
  publish(topic, payload, retain = false) {
    try {
      const result = this.mqtt.publish(topic, payload, { clientOptions: { retain, qos: retain ? 1 : 0 } });
      Promise.resolve(result).catch((error) => {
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
  publishState(force = false) {
    const payload = {
      version: 1,
      loaded_at: this.loadedAt,
      // The IANA zone the schedule is written in: time triggers are local clock times in this zone.
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      automations: Object.keys(this.definitions).sort().map((name) => this.summaryFor(name)),
      // A scene refused for an ambiguous entry is published too, with the reason, so the console
      // can show it the way it shows a refused automation instead of hiding it.
      scenes: [.../* @__PURE__ */ new Set([...Object.keys(this.scenes), ...this.sceneLoadErrors.keys()])].sort().map((name) => this.sceneSummaryFor(name))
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
  emitEvent(event) {
    this.history.push(event);
    if (this.history.length > this.historyLimit) {
      this.history.splice(0, this.history.length - this.historyLimit);
    }
    this.publish(this.eventTopic, JSON.stringify(event));
    this.publishState();
  }
  runtimeOf(name) {
    let runtime = this.runtime.get(name);
    if (!runtime) {
      runtime = {};
      this.runtime.set(name, runtime);
    }
    return runtime;
  }
  recordRun(name, outcome, at = (/* @__PURE__ */ new Date()).toISOString()) {
    if (!name) return;
    const runtime = this.runtimeOf(name);
    runtime.last_run = { at, outcome };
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
  recordBlocked(name, conditionIndex, reason, at = (/* @__PURE__ */ new Date()).toISOString()) {
    if (!name) return;
    const blocked = { at };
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
  recordError(name, message, kind = "error", trigger, at = (/* @__PURE__ */ new Date()).toISOString()) {
    if (!name) return;
    const record = { at, message, kind };
    if (trigger) record.trigger = trigger;
    const runtime = this.runtimeOf(name);
    runtime.last_error = record;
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
  guard(what, name, callback) {
    try {
      callback();
    } catch (error) {
      const message = error instanceof Error ? error.stack ?? error.message : String(error);
      this.logger.error(`[z2auto] ${what} failed: ${message}`);
      if (name) {
        this.recordError(name, message);
        this.emitEvent({ at: (/* @__PURE__ */ new Date()).toISOString(), name, type: "error", error: message });
      }
    }
  }
  hashOf(definition) {
    return (0, import_node_crypto.createHash)("sha256").update(stableJson(definition)).digest("hex").slice(0, 16);
  }
  writeAutomationsFile(next) {
    try {
      writePreservingYaml(joinPath("automations.yaml"), next);
    } catch (error) {
      throw new RequestError(`could not write automations.yaml: ${error instanceof Error ? error.message : String(error)}`, "write_failed");
    }
  }
  writeScenesFile(next) {
    try {
      writePreservingYaml(joinPath("scenes.yaml"), next);
    } catch (error) {
      throw new RequestError(`could not write scenes.yaml: ${error instanceof Error ? error.message : String(error)}`, "write_failed");
    }
    this.scenesFileHash = this.scenesFileDigest();
  }
  /**
   * The digest of scenes.yaml as it is on disk right now, or undefined when the file is absent or
   * cannot be read.
   *
   * @returns {string | undefined} the digest, or undefined
   */
  scenesFileDigest() {
    try {
      return (0, import_node_crypto.createHash)("sha256").update((0, import_node_fs2.readFileSync)(joinPath("scenes.yaml"))).digest("hex").slice(0, 16);
    } catch (_error) {
      return void 0;
    }
  }
  /**
   * Refuse a scene write when scenes.yaml changed since this extension read it. The file is truth
   * only at load, so the copy in memory may be older than a hand edit; writing it would replace that
   * edit, refused scenes and all. Nothing is written on refusal, and Reload is the way to accept the
   * file's version.
   */
  assertScenesFileUnchanged() {
    if (this.scenesFileHash === void 0) return;
    if (this.scenesFileDigest() !== this.scenesFileHash) {
      throw new RequestError("scenes.yaml changed since it was read; press Reload and try again", "hash_mismatch");
    }
  }
  /**
   * Remove every registered instance of one automation and clear its timers.
   *
   * @param name automation name
   */
  unregisterByName(name) {
    const definition = this.definitions[name];
    if (definition) {
      for (const action of toArray(definition.action ?? [])) {
        if (action && typeof action === "object") this.stopActionTurnOffTimeout({ name }, action);
      }
    }
    for (const entity of Object.keys(this.eventAutomations)) {
      const list = this.eventAutomations[entity];
      for (let index = list.length - 1; index >= 0; index -= 1) {
        if (list[index].name === name) {
          this.stopTriggerForTimeout(list[index]);
          this.stopTimeTriggerTimeout(list[index]);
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
          this.stopTriggerForTimeout(list[index]);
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
  clearRegistrations() {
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
    this.midnightTimeout = void 0;
    for (const entity of Object.keys(this.eventAutomations)) delete this.eventAutomations[entity];
    this.timeAutomations = {};
    this.pendingFor.clear();
    this.failedRegistrations.clear();
    this.loadErrors.clear();
  }
  instancesOf(name) {
    const instances = /* @__PURE__ */ new Set();
    for (const list of Object.values(this.eventAutomations)) {
      for (const automation of list) if (automation.name === name) instances.add(automation);
    }
    for (const list of Object.values(this.timeAutomations)) {
      for (const automation of list) if (automation.name === name) instances.add(automation);
    }
    return [...instances];
  }
  isActive(name) {
    const definition = this.definitions[name];
    return !!definition && definition.active !== false && !this.failedRegistrations.has(name);
  }
  kindOf(name) {
    const definition = this.definitions[name];
    if (!definition) return "event";
    const suncalcs = Object.values(ConfigSunCalc);
    for (const trigger of toArray(definition.trigger ?? [])) {
      if (trigger && typeof trigger === "object" && trigger.time !== void 0) {
        return suncalcs.includes(String(trigger.time)) ? "suncalc" : "time";
      }
    }
    return "event";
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
  entitiesOf(name) {
    const definition = this.definitions[name];
    if (!definition) return [];
    const entities = /* @__PURE__ */ new Set();
    for (const trigger of toArray(definition.trigger ?? [])) {
      const entity = trigger?.entity;
      if (entity === void 0) continue;
      for (const id of toArray(entity)) entities.add(String(id));
    }
    for (const action of toArray(definition.action ?? [])) {
      const entity = action?.entity;
      if (entity === void 0 || entity === null) continue;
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
  nextFireDetail(name) {
    let best;
    for (const [key, list] of Object.entries(this.timeAutomations)) {
      for (const automation of list) {
        if (automation.name !== name) continue;
        const seconds = parseClockSeconds(key);
        if (seconds === void 0) continue;
        const now = /* @__PURE__ */ new Date();
        const today = clockInstant(now.getFullYear(), now.getMonth(), now.getDate(), seconds);
        const next = today.at.getTime() > now.getTime() ? today : clockInstant(now.getFullYear(), now.getMonth(), now.getDate() + 1, seconds);
        if (best === void 0 || next.at.getTime() < best.at) best = { at: next.at.getTime(), written: key, skipped: next.skipped };
      }
    }
    if (best === void 0) return void 0;
    const detail = { iso: new Date(best.at).toISOString() };
    if (best.skipped)
      detail.shift = { written: best.written, resolved: formatClockSeconds(localClockSeconds(new Date(best.at))), zone: Intl.DateTimeFormat().resolvedOptions().timeZone };
    return detail;
  }
  pendingForOf(name) {
    for (const [automation, pending] of this.pendingFor) {
      if (automation.name === name) return pending;
    }
    return void 0;
  }
  summaryFor(name) {
    const summary = {
      name,
      active: this.isActive(name),
      kind: this.kindOf(name),
      entities: this.entitiesOf(name)
    };
    const runtime = this.runtime.get(name);
    if (runtime?.last_run) summary.last_run = runtime.last_run;
    if (runtime?.last_error) summary.last_error = runtime.last_error;
    if (runtime?.last_blocked) summary.last_blocked = runtime.last_blocked;
    const loadError = this.loadErrors.get(name);
    if (loadError) summary.load_error = loadError;
    if (this.definitions[name] !== void 0) summary.definition_hash = this.hashOf(this.definitions[name]);
    const nextFire = this.nextFireDetail(name);
    if (nextFire) {
      summary.next_fire = nextFire.iso;
      if (nextFire.shift) summary.next_fire_shift = nextFire.shift;
    } else {
      const noSun = this.noSunDetailsFor(name);
      if (noSun.length > 0) summary.no_next_fire_reason = noSun.map((detail) => detail.reason).join(" ");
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
  sceneSummaryFor(name) {
    const summary = { name };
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
  triggerSummary(trigger) {
    const summary = {};
    for (const key of ["entity", "action", "attribute", "state", "equal", "not_equal", "above", "below", "for"]) {
      if (trigger[key] !== void 0) summary[key] = trigger[key];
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
  handleRequest(op, raw) {
    let payload = {};
    let transaction;
    try {
      if (raw.trim().length > 0) {
        const parsed = JSON.parse(raw);
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
          throw new RequestError("request payload must be a JSON object");
        }
        payload = parsed;
      }
      if (typeof payload.transaction === "string") transaction = payload.transaction;
      if (!AUTOMATION_OPS.includes(op)) {
        throw new RequestError(`unknown op ${op}`, "unknown_op");
      }
      const data = this.runOp(op, payload);
      this.publishResponse(op, { status: "ok", data, transaction });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.debug(`[z2auto] Request ${op} failed: ${message}`);
      const response = { status: "error", error: message, transaction };
      if (error instanceof RequestError && error.details !== void 0) response.data = error.details;
      this.publishResponse(op, response);
    }
  }
  publishResponse(op, response) {
    const clean = { status: response.status };
    if (response.data !== void 0) clean.data = response.data;
    if (response.error !== void 0) clean.error = response.error;
    if (response.transaction !== void 0) clean.transaction = response.transaction;
    this.publish(`${this.topicPrefix}/response/${op}`, JSON.stringify(clean));
  }
  runOp(op, payload) {
    switch (op) {
      case "list":
        return this.opList();
      case "read":
        return this.opRead(payload);
      case "validate":
        return this.opValidate(payload);
      case "save":
        return this.opSave(payload);
      case "remove":
        return this.opRemove(payload);
      case "enable":
        return this.opSetActive(payload, true);
      case "disable":
        return this.opSetActive(payload, false);
      case "test":
        return this.opTest(payload);
      case "run":
        return this.opRun(payload);
      case "history":
        return this.opHistory(payload);
      case "scenes":
        return this.opScenes();
      case "scene_save":
        return this.opSceneSave(payload);
      case "scene_remove":
        return this.opSceneRemove(payload);
      case "scene_run":
        return this.opSceneRun(payload);
      case "reload":
        return this.opReload();
      default:
        throw new RequestError(`unknown op ${op}`, "unknown_op");
    }
  }
  requireName(payload) {
    const name = payload.name;
    if (typeof name !== "string" || name.length === 0) throw new RequestError("name is required");
    return name;
  }
  knownDefinition(name) {
    const definition = this.definitions[name];
    if (!definition) throw new RequestError(`unknown automation ${name}`, "not_found");
    return definition;
  }
  opList() {
    return Object.keys(this.definitions).sort().map((name) => ({ name, active: this.isActive(name), kind: this.kindOf(name) }));
  }
  opRead(payload) {
    const name = this.requireName(payload);
    const definition = this.knownDefinition(name);
    return { name, definition, hash: this.hashOf(definition) };
  }
  opValidate(payload) {
    const name = typeof payload.name === "string" ? payload.name : "";
    const definition = payload.definition ?? (name.length > 0 ? this.definitions[name] : void 0);
    if (!definition || typeof definition !== "object") throw new RequestError("definition or a known name is required");
    const errors = this.validateAutomation(definition);
    return { valid: errors.length === 0, errors };
  }
  opSave(payload) {
    const name = this.requireName(payload);
    const definition = payload.definition;
    if (!definition || typeof definition !== "object" || Array.isArray(definition)) {
      throw new RequestError("definition must be an object");
    }
    const expectedHash = payload.expected_hash;
    const current = this.definitions[name];
    if (typeof expectedHash === "string" && expectedHash.length > 0) {
      if (!current) throw new RequestError("automation was deleted", "not_found");
      if (this.hashOf(current) !== expectedHash) {
        throw new RequestError("definition changed since it was read", "hash_mismatch");
      }
    }
    const errors = this.validateAutomation(definition);
    if (errors.length > 0) {
      throw new RequestError(`validation failed: ${errors.map((issue) => issue.message).join("; ")}`, "invalid_definition", errors);
    }
    const next = { ...this.definitions, [name]: definition };
    this.writeAutomationsFile(next);
    this.unregisterByName(name);
    this.definitions = next;
    this.clearSpent(name);
    this.registerAutomation(name, definition);
    this.publishState();
    this.announceNoSunToday();
    return { hash: this.hashOf(definition) };
  }
  opRemove(payload) {
    const name = this.requireName(payload);
    const current = this.knownDefinition(name);
    const expectedHash = payload.expected_hash;
    if (typeof expectedHash === "string" && this.hashOf(current) !== expectedHash) {
      throw new RequestError("definition changed since it was read", "hash_mismatch");
    }
    const next = { ...this.definitions };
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
  opSetActive(payload, active) {
    const name = this.requireName(payload);
    const definition = this.knownDefinition(name);
    const expectedHash = payload.expected_hash;
    if (typeof expectedHash === "string" && expectedHash.length > 0 && this.hashOf(definition) !== expectedHash) {
      throw new RequestError("definition changed since it was read", "hash_mismatch");
    }
    const nextDefinition = { ...definition, active };
    const next = { ...this.definitions, [name]: nextDefinition };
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
  opTest(payload) {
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
        const evaluation = this.evaluateCondition(condition, overrides, placeTrigger);
        return { index, result: evaluation.result, detail: evaluation.message };
      })
    };
  }
  opRun(payload) {
    const name = this.requireName(payload);
    this.knownDefinition(name);
    const honourConditions = payload.honour_conditions === true;
    const [instance] = this.instancesOf(name);
    if (instance === void 0) throw new RequestError(`automation ${name} is not registered`, "not_active");
    const stoppedByCondition = honourConditions && instance.condition.some((condition) => !this.checkCondition(instance, condition));
    if (stoppedByCondition) {
      return { ran: false, actions: [], conditions_failed: true };
    }
    const { executed, skipped } = this.runActions(instance, instance.action);
    return skipped.length > 0 ? { ran: executed.length > 0, actions: executed, skipped } : { ran: executed.length > 0, actions: executed };
  }
  opHistory(payload) {
    const requested = payload.limit;
    const limit = typeof requested === "number" && Number.isFinite(requested) && requested > 0 ? Math.floor(requested) : 50;
    const name = typeof payload.name === "string" && payload.name.length > 0 ? payload.name : void 0;
    const filtered = name ? this.history.filter((event) => event.name === name) : this.history;
    return filtered.slice(-limit);
  }
  opScenes() {
    const scenes = {};
    for (const [name, entries] of Object.entries({ ...this.scenes, ...this.refusedScenes })) scenes[name] = entries;
    return scenes;
  }
  opSceneSave(payload) {
    const name = this.requireName(payload);
    const entries = payload.entries;
    if (!Array.isArray(entries) || entries.length === 0) throw new RequestError("entries must be a non-empty array");
    for (const [index, entry] of entries.entries()) {
      const action = entry;
      if (!action || typeof action !== "object") throw new RequestError(`entry ${index} is not an object`, "invalid_definition");
      if (action.webhook !== void 0 && action.webhook !== null) {
        if (action.entity || action.scene !== void 0 && action.scene !== null) {
          throw new RequestError(`entry ${index} names more than one of entity, scene and webhook`, "invalid_definition");
        }
        const issue = this.webhookIssue(action, `entry ${index}`);
        if (issue !== void 0) throw new RequestError(issue, "invalid_definition");
        continue;
      }
      if (!action.entity && (action.scene === void 0 || action.scene === null)) throw new RequestError(`entry ${index} has neither entity nor scene`, "invalid_definition");
      if (action.entity && !this.zigbee.resolveEntity(action.entity)) {
        throw new RequestError(`entry ${index} entity #${action.entity}# not found`, "invalid_definition");
      }
      if (action.entity) {
        const ambiguous = this.ambiguousEntityIssue(String(action.entity));
        if (ambiguous !== void 0) throw new RequestError(`entry ${index} ${ambiguous}`, "invalid_definition");
      }
      if (action.entity && !action.payload) throw new RequestError(`entry ${index} payload not defined`, "invalid_definition");
      if (action.scene !== void 0 && action.scene !== null && !this.scenes[String(action.scene)]) {
        throw new RequestError(`entry ${index} scene #${action.scene}# not found`, "invalid_definition");
      }
      if (action.turn_off_after !== void 0 && !isDurationInSeconds(action.turn_off_after)) {
        throw new RequestError(`entry ${index} turn_off_after #${action.turn_off_after}# is not a number of seconds`, "invalid_definition");
      }
    }
    this.assertScenesFileUnchanged();
    const next = { ...this.scenes, [name]: entries };
    const cycle = this.findSceneCycles(next).find((path2) => path2.includes(name));
    if (cycle) {
      throw new RequestError(`scene inclusion cycle ${cycle.map((scene) => `#${scene}#`).join(" -> ")}`, "invalid_definition");
    }
    this.writeScenesFile({ ...this.refusedScenes, ...next });
    if (this.refusedScenes[name] !== void 0) {
      const remaining = { ...this.refusedScenes };
      delete remaining[name];
      this.refusedScenes = remaining;
    }
    this.sceneLoadErrors.delete(name);
    this.scenes = next;
    this.publishState();
    return {};
  }
  opSceneRemove(payload) {
    const name = this.requireName(payload);
    if (!this.scenes[name]) throw new RequestError(`unknown scene ${name}`, "not_found");
    this.assertScenesFileUnchanged();
    const next = { ...this.scenes };
    delete next[name];
    this.writeScenesFile({ ...this.refusedScenes, ...next });
    this.scenes = next;
    this.publishState();
    return {};
  }
  opSceneRun(payload) {
    const name = this.requireName(payload);
    if (!this.scenes[name]) {
      const refusal = this.sceneLoadErrors.get(name);
      if (refusal) throw new RequestError(`scene ${name} was refused at load: ${refusal.message}`, "invalid_definition");
      throw new RequestError(`unknown scene ${name}`, "not_found");
    }
    const { executed, skipped } = this.runActions({ name }, toArray(this.scenes[name]));
    return skipped.length > 0 ? { ran: executed.length > 0, actions: executed, skipped } : { ran: executed.length > 0, actions: executed };
  }
  opReload() {
    let nextScenes;
    let nextAutomations;
    try {
      nextScenes = this.readScenes();
      nextAutomations = this.readAutomations();
    } catch (error) {
      this.armTimeTriggers();
      throw error;
    } finally {
      this.startMidnightTimeout();
    }
    if (nextAutomations === void 0) {
      this.armTimeTriggers();
      throw new RequestError("automations.yaml could not be read", "load_failed");
    }
    this.scenesFileHash = this.scenesFileDigest();
    this.clearRegistrations();
    const installed = this.installScenes(nextScenes);
    this.scenes = installed.scenes;
    this.refusedScenes = installed.refused;
    this.sceneLoadErrors = installed.errors;
    this.validateScenes(this.scenes);
    this.definitions = {};
    this.installAutomations(nextAutomations);
    const errors = [];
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
  stateOverrides(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return void 0;
    const overrides = {};
    for (const [entity, state] of Object.entries(value)) {
      if (state && typeof state === "object" && !Array.isArray(state)) overrides[entity] = state;
    }
    return Object.keys(overrides).length > 0 ? overrides : void 0;
  }
  stateValueOf(entityId, attribute, overrides) {
    const attributeName = attribute ?? "state";
    const resolved = this.zigbee.resolveEntity(entityId);
    const keys = [entityId, resolved ? String(resolved.ID) : "", resolved ? String(resolved.name) : ""].filter((key) => key.length > 0);
    if (overrides) {
      for (const key of keys) {
        const values = overrides[key];
        if (values && Object.prototype.hasOwnProperty.call(values, attributeName)) return values[attributeName];
      }
    }
    if (!resolved) return void 0;
    const entityState = this.state.get(resolved);
    return entityState ? entityState[attributeName] : void 0;
  }
  comparatorVerdict(trigger, value) {
    if (trigger.action !== void 0) {
      return { matches: false, label: `fires on action ${JSON.stringify(toArray(trigger.action))}, which needs a state change` };
    }
    const comparators = [];
    const equalValue = trigger.state !== void 0 ? trigger.state : trigger.equal;
    if (equalValue !== void 0) {
      const list = toArray(equalValue);
      comparators.push({ label: `= ${JSON.stringify(equalValue)}`, matches: (candidate) => list.some((item) => item === candidate) });
    }
    if (trigger.not_equal !== void 0) {
      const excluded = trigger.not_equal;
      comparators.push({ label: `!= ${excluded}`, matches: (candidate) => candidate !== excluded });
    }
    if (trigger.above !== void 0) {
      const above = trigger.above;
      comparators.push({ label: `> ${above}`, matches: (candidate) => candidate > above });
    }
    if (trigger.below !== void 0) {
      const below = trigger.below;
      comparators.push({ label: `< ${below}`, matches: (candidate) => candidate < below });
    }
    if (comparators.length === 0) return { matches: false, label: "no comparator" };
    if (isUnavailableValue(value) && !comparatorNamesValue(trigger, value)) {
      return { matches: false, label: `\u2014 the entity is ${value}, so this trigger does not fire` };
    }
    return { matches: comparators.every((comparator) => comparator.matches(value)), label: comparators.map((comparator) => comparator.label).join(" and ") };
  }
  evaluateTrigger(name, trigger, overrides, index) {
    const timeTrigger = trigger;
    if (timeTrigger.time !== void 0) {
      const time = String(timeTrigger.time);
      const isSuncalc = Object.values(ConfigSunCalc).includes(time);
      const nextFire = this.nextFireDetail(name);
      const shifted = nextFire?.shift ? `; the clock skips ${nextFire.shift.written} that day, so it fires at ${nextFire.shift.resolved}` : "";
      return {
        index,
        kind: isSuncalc ? "suncalc" : "time",
        match: nextFire !== void 0,
        detail: `${isSuncalc ? "suncalc" : "daily"} trigger ${time}; next fire ${nextFire?.iso ?? "not scheduled"}${shifted}`
      };
    }
    const eventTrigger = trigger;
    const entityIds = toArray(eventTrigger.entity).map(String);
    const details = [];
    let match = entityIds.length > 0;
    for (const entityId of entityIds) {
      const value = this.stateValueOf(entityId, eventTrigger.attribute, overrides);
      const verdict = this.comparatorVerdict(eventTrigger, value);
      details.push(`${entityId}.${eventTrigger.attribute ?? "state"} = ${JSON.stringify(value === void 0 ? null : value)} ${verdict.label}`);
      if (!verdict.matches) match = false;
    }
    return { index, kind: "event", match, detail: details.join("; ") };
  }
  evaluateCondition(condition, overrides, trigger) {
    const timeCondition = condition;
    const sunCondition = condition;
    const entityCondition = condition;
    let result = true;
    const messages = [];
    if (sunCondition.sun !== void 0) {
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
    return { result, message: messages.join("; ") };
  }
  evaluateTimeCondition(condition) {
    const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    const now = /* @__PURE__ */ new Date();
    const nowSeconds = localClockSeconds(now);
    if (condition.weekday) {
      const day = days[now.getDay()];
      if (!condition.weekday.includes(day)) {
        return { result: false, message: `time condition is false for weekday: ${this.stringify(condition.weekday)} since today is ${day}` };
      }
    }
    if (condition.before) {
      const time = parseClockSeconds(condition.before);
      if (time === void 0) {
        return { result: false, message: `config validation error: before #${condition.before}# is not a time, condition is false` };
      }
      if (nowSeconds > time) {
        return { result: false, message: `time condition is false for before: ${condition.before} since now is ${now.toLocaleTimeString()}` };
      }
    }
    if (condition.after) {
      const time = parseClockSeconds(condition.after);
      if (time === void 0) {
        return { result: false, message: `config validation error: after #${condition.after}# is not a time, condition is false` };
      }
      if (nowSeconds < time) {
        return { result: false, message: `time condition is false for after: ${condition.after} since now is ${now.toLocaleTimeString()}` };
      }
    }
    if (condition.between) {
      const span = parseTimeSpan(condition.between, true);
      if (span === void 0) {
        return { result: false, message: `config validation error: between #${condition.between}# is not a time span, condition is false` };
      }
      if (!spanContains(span, nowSeconds)) {
        return { result: false, message: `time condition is false for between: ${condition.between} since now is ${now.toLocaleTimeString()}` };
      }
    }
    return { result: true, message: `time condition is true for ${this.stringify(condition)}` };
  }
  evaluateEntityCondition(condition, overrides) {
    if (!condition.entity) {
      return { result: false, message: "config validation error: condition entity not specified" };
    }
    const entity = this.zigbee.resolveEntity(condition.entity);
    if (!entity) {
      return { result: false, message: `config validation error: entity #${condition.entity}# not found` };
    }
    const attribute = condition.attribute || "state";
    const value = this.stateValueOf(condition.entity, attribute, overrides);
    if (isUnavailableValue(value)) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}#: it is ${value}, so attribute '${attribute}' could not be read`
      };
    }
    if (value === void 0) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}#: it does not report attribute '${attribute}' in its current state`
      };
    }
    if (condition.state !== void 0 && value !== condition.state) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' not '${condition.state}'`
      };
    }
    if (condition.equal !== void 0 && value !== condition.equal) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' not equal '${condition.equal}'`
      };
    }
    if (condition.not_equal !== void 0 && value === condition.not_equal) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' equal to the excluded '${condition.not_equal}'`
      };
    }
    if (condition.below !== void 0 && value >= condition.below) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' not below '${condition.below}'`
      };
    }
    if (condition.above !== void 0 && value <= condition.above) {
      return {
        result: false,
        message: `event condition is false for entity #${condition.entity}# attribute '${attribute}' is '${value}' not above '${condition.above}'`
      };
    }
    return { result: true, message: `event condition is true for entity #${condition.entity}# attribute '${attribute}' is '${value}'` };
  }
  /**
   * Check a time string and return a Date or undefined if error
   *
   * @param timeString
   */
  matchTimeString(timeString) {
    return this.clockToday(timeString)?.at;
  }
  /**
   * A clock time on today's local calendar day, resolved across a clock change (see clockInstant).
   *
   * @param timeString `hh:mm:ss`
   * @returns {{ at: Date; skipped: boolean } | undefined} the instant, or undefined when it is not a clock time
   */
  clockToday(timeString) {
    const seconds = parseClockSeconds(timeString);
    if (seconds === void 0) return void 0;
    const now = /* @__PURE__ */ new Date();
    return clockInstant(now.getFullYear(), now.getMonth(), now.getDate(), seconds);
  }
  /**
   * Start a timeout in the first second of tomorrow date.
   * It also reload the suncalc times for the next day.
   * The timeout callback then will start the time triggers for tomorrow and start again a timeout for the next day.
   */
  startMidnightTimeout() {
    if (this.midnightTimeout) clearTimeout(this.midnightTimeout);
    const now = /* @__PURE__ */ new Date();
    const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - 1e3;
    this.logger.debug(`[z2auto] Set timeout to reload for time automations`);
    this.midnightTimeout = setTimeout(
      // A throw in the reload used to end the z2m process at midnight (T-40); the guard is inside.
      () => this.nightlyReload(),
      endOfDay - now.getTime() + MIDNIGHT_GRACE_MS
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
  startClockWatch() {
    const now = /* @__PURE__ */ new Date();
    this.watchedLocaltime = this.readLocaltimeZone();
    this.watchedZone = zoneKey(now);
    this.watchedAt = now.getTime();
    this.scheduleClockWatch();
  }
  /**
   * @returns {string | undefined} the IANA zone /etc/localtime points at, or undefined when the host has no such link
   */
  readLocaltimeZone() {
    try {
      const target = (0, import_node_fs2.readlinkSync)(LOCALTIME_PATH);
      const match = /zoneinfo\/(.+)$/.exec(target);
      return match ? match[1] : void 0;
    } catch {
      return void 0;
    }
  }
  scheduleClockWatch() {
    if (this.clockWatchTimeout) clearTimeout(this.clockWatchTimeout);
    this.clockWatchTimeout = setTimeout(() => {
      this.scheduleClockWatch();
      this.guard("Clock watch", "", () => this.checkClock());
    }, CLOCK_WATCH_MS);
    this.clockWatchTimeout.unref();
  }
  checkClock() {
    const now = /* @__PURE__ */ new Date();
    const localtime = this.readLocaltimeZone();
    if (localtime !== void 0 && localtime !== this.watchedLocaltime) {
      if (this.watchedLocaltime !== void 0) process.env.TZ = localtime;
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
    this.logger.info(`[z2auto] Host ${zoneMoved ? `timezone changed (${previousZone} -> ${zone})` : "clock jumped"}, re-arming time triggers`);
    this.settleOverdueTriggers(now.getTime());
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
  settleOverdueTriggers(nowMs) {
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
  settleOccurrence(automation, key, dueAt, nowMs) {
    const overdueMs = nowMs - dueAt;
    const should = new Date(dueAt).toISOString();
    const dueClock = formatClockSeconds(localClockSeconds(new Date(dueAt)));
    this.guard(`Overdue time trigger [${automation.name}]`, automation.name, () => {
      this.markSettled(automation, dueAt, key);
      if (overdueMs < LATE_FIRE_MS) {
        const message = `time trigger ${key} should have fired at ${dueClock}, the clock passed it by ${Math.round(overdueMs / 1e3)} s; running it late`;
        this.logger.warning(`[z2auto] [${automation.name}] ${message}`);
        this.recordError(automation.name, message, "late", { time: key, due_at: should, late_ms: overdueMs });
        this.fireTimeTrigger(automation, key, overdueMs);
      } else {
        const message = `time trigger ${key} should have fired at ${dueClock}, the clock passed it by ${Math.round(overdueMs / 6e4)} min; skipped as missed`;
        this.logger.warning(`[z2auto] [${automation.name}] ${message}`);
        this.recordError(automation.name, message, "missed", { time: key, due_at: should });
        this.emitEvent({ at: (/* @__PURE__ */ new Date()).toISOString(), name: automation.name, type: "missed", trigger: { kind: "time", time: key, due_at: should }, error: message });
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
  reloadTimeAutomations(graceMs = MIDNIGHT_GRACE_MS, settle) {
    this.logger.info(`[z2auto] Run timeout to reload time automations`);
    const newTimeAutomations = {};
    const suncalcs = Object.values(ConfigSunCalc);
    Object.keys(this.timeAutomations).forEach((key) => {
      const timeAutomationArray = this.timeAutomations[key];
      timeAutomationArray.forEach((timeAutomation) => {
        if (suncalcs.includes(timeAutomation.trigger.time)) {
          if (typeof timeAutomation.trigger.latitude !== "number" || typeof timeAutomation.trigger.longitude !== "number") return;
          const time = this.sunKeyFor(timeAutomation.name, timeAutomation.trigger);
          timeAutomation.noSunReason = time === NO_SUN_TODAY ? this.sunUnavailableSentence(timeAutomation.trigger) : void 0;
          this.logger.info(`[z2auto] Registering suncalc time automation at time [${time}] for: ${this.stringify(timeAutomation)}`);
          if (!newTimeAutomations[time]) newTimeAutomations[time] = [];
          newTimeAutomations[time].push(timeAutomation);
          this.startTimeTriggers(time, timeAutomation, graceMs, settle);
        } else {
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
  nightlyReload() {
    this.guard("Reload of time automations", "", () => this.reloadTimeAutomations());
    this.guard("Sun events without a time today", "", () => this.announceNoSunToday());
    this.startMidnightTimeout();
    this.guard("State publication after the reload", "", () => this.publishState(true));
  }
  occurrenceOf(at, key) {
    return `${at.getFullYear()}-${at.getMonth() + 1}-${at.getDate()} ${key}`;
  }
  markSettled(automation, dueAt, key) {
    this.settledOccurrences.set(automation, this.occurrenceOf(new Date(dueAt), key));
  }
  fireTimeTrigger(automation, key, lateMs) {
    const trigger = { kind: "time", time: key };
    if (lateMs !== void 0) trigger.late_ms = lateMs;
    this.emitEvent({ at: (/* @__PURE__ */ new Date()).toISOString(), name: automation.name, type: "triggered", trigger });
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
  startTimeTriggers(key, automation, graceMs = 0, settle) {
    const now = /* @__PURE__ */ new Date();
    const previous = this.timeTriggerTimeouts.get(automation);
    if (previous) clearTimeout(previous);
    this.armedFires.delete(automation);
    if (key === NO_SUN_TODAY) {
      this.logger.debug(`[z2auto] [${automation.name}] has no sun time today, nothing armed`);
      return;
    }
    const timeEvent = this.clockToday(key)?.at;
    if (timeEvent !== void 0) {
      const delta = timeEvent.getTime() - now.getTime();
      const due = delta > 0 || graceMs > 0 && delta >= -graceMs;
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
          delta > 0 ? delta : 0
        );
        timeout.unref();
        this.timeTriggerTimeouts.set(automation, timeout);
        this.armedFires.set(automation, { key, dueAt });
      } else if (settle && timeEvent.getTime() > settle.sinceMs && timeEvent.getTime() <= settle.nowMs && this.settledOccurrences.get(automation) !== this.occurrenceOf(timeEvent, key)) {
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
  checkTrigger(automation, configTrigger, update, from, to) {
    let trigger;
    let attribute;
    let result;
    let actions;
    if (configTrigger.action !== void 0) {
      if (!Object.prototype.hasOwnProperty.call(update, "action")) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] no 'action' in update for #${configTrigger.entity}#`);
        return null;
      }
      trigger = configTrigger;
      actions = toArray(trigger.action);
      result = actions.includes(update.action);
      this.logger.debug(`[z2auto] Trigger check [${automation.name}] trigger is ${result} for #${configTrigger.entity}# action(s): ${this.stringify(actions)}`);
      return result;
    } else if (configTrigger.attribute !== void 0) {
      trigger = configTrigger;
      attribute = trigger.attribute;
      if (!Object.prototype.hasOwnProperty.call(update, attribute) || !Object.prototype.hasOwnProperty.call(to, attribute)) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] no '${attribute}' published for #${configTrigger.entity}#`);
        return null;
      }
      if (from[attribute] === to[attribute]) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] no '${attribute}' change for #${configTrigger.entity}#`);
        return null;
      }
      if (isUnavailableValue(to[attribute]) && !comparatorNamesValue(trigger, to[attribute])) {
        this.logger.debug(
          `[z2auto] Trigger check [${automation.name}] '${attribute}' is ${to[attribute]} for #${configTrigger.entity}#, which is not a reading, so the trigger does not fire`
        );
        return false;
      }
      const comparators = [];
      const equalValue = trigger.state !== void 0 ? trigger.state : trigger.equal;
      if (equalValue !== void 0) comparators.push({ label: `= ${equalValue}`, matches: (value) => value === equalValue });
      if (trigger.not_equal !== void 0) comparators.push({ label: `!= ${trigger.not_equal}`, matches: (value) => value !== trigger.not_equal });
      if (trigger.above !== void 0) comparators.push({ label: `> ${trigger.above}`, matches: (value) => value > trigger.above });
      if (trigger.below !== void 0) comparators.push({ label: `< ${trigger.below}`, matches: (value) => value < trigger.below });
      if (comparators.length === 0) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] no comparator for #${configTrigger.entity}#`);
        return false;
      }
      const comparatorLabels = comparators.map((comparator) => comparator.label).join(" and ");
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
    } else if (configTrigger.state !== void 0) {
      trigger = configTrigger;
      attribute = "state";
      if (!Object.prototype.hasOwnProperty.call(update, attribute) || !Object.prototype.hasOwnProperty.call(to, attribute)) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] no '${attribute}' published for #${configTrigger.entity}#`);
        return null;
      }
      if (from[attribute] === to[attribute]) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] no '${attribute}' change for #${configTrigger.entity}#`);
        return null;
      }
      const states = toArray(trigger.state);
      if (!states.includes(to[attribute])) {
        this.logger.debug(`[z2auto] Trigger check [${automation.name}] '${attribute}' is not one of ${this.stringify(states)} for #${configTrigger.entity}#`);
        return false;
      }
      this.logger.debug(`[z2auto] Trigger check [${automation.name}] trigger state ${this.stringify(states)} is true for #${configTrigger.entity}# state is ${to[attribute]}`);
      return true;
    }
    return false;
  }
  checkCondition(automation, condition) {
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
  evaluateConditionForRun(automation, condition) {
    let timeResult = true;
    let eventResult = true;
    const messages = [];
    if (condition.sun !== void 0) {
      const evaluation = this.evaluateSunCondition(condition, automation.trigger);
      timeResult = evaluation.result;
      messages.push(evaluation.message);
    } else if (condition.after || condition.before || condition.between || condition.weekday) {
      const evaluation = this.evaluateTimeCondition(condition);
      timeResult = evaluation.result;
      messages.push(evaluation.message);
    }
    if (condition.entity) {
      const evaluation = this.evaluateEntityCondition(condition);
      eventResult = evaluation.result;
      messages.push(evaluation.message);
    }
    const message = messages.join("; ");
    if (message.length > 0) {
      const level = message.startsWith("config validation error") ? "error" : "debug";
      this.logger[level](`[z2auto] Condition check [${automation.name}] ${message}`);
    }
    return { result: timeResult && eventResult, message };
  }
  runActions(automation, actions, ownerName = automation.name, at = (/* @__PURE__ */ new Date()).toISOString()) {
    const executed = [];
    const skipped = [];
    for (const [index, action] of actions.entries()) {
      if (!action || typeof action !== "object") {
        const message = `action[${index}] is not an object, so this action was skipped`;
        this.logger.error(`[z2auto] ${message}`);
        this.recordError(ownerName, message, "error", void 0, at);
        skipped.push({ index, message });
        continue;
      }
      if (action.webhook !== void 0 && action.webhook !== null) {
        const problem = this.startWebhookAction(action, index, ownerName, at);
        if (problem !== void 0) {
          this.logger.error(`[z2auto] ${problem}`);
          this.recordError(ownerName, problem, "error", void 0, at);
          skipped.push({ index, message: problem });
          continue;
        }
        executed.push({ webhook: "requested" });
        continue;
      }
      if (action.scene !== void 0 && action.scene !== null) {
        const sceneName = String(action.scene);
        const sceneActions = this.scenes[sceneName];
        if (sceneActions === void 0) {
          const message = `action[${index}] scene #${sceneName}# not found, so this action was skipped`;
          this.logger.error(`[z2auto] ${message}`);
          this.recordError(ownerName, message, "error", void 0, at);
          skipped.push({ index, message });
          continue;
        }
        this.log.warning(`Executing scene: ${sceneName}`);
        executed.push({ scene: sceneName });
        skipped.push(...this.runActions({ name: sceneName }, toArray(sceneActions), ownerName, at).skipped);
        continue;
      }
      if (action.entity === void 0 || action.entity === null) {
        const message = `action[${index}] has neither an entity nor a scene, so this action was skipped`;
        this.logger.error(`[z2auto] ${message}`);
        this.recordError(ownerName, message, "error", void 0, at);
        skipped.push({ index, message });
        continue;
      }
      const entity = this.zigbee.resolveEntity(action.entity);
      if (!entity) {
        const message = `action[${index}] #${action.entity}# not found, so this action was skipped`;
        this.logger.error(`[z2auto] ${message}`);
        this.recordError(ownerName, message, "error", void 0, at);
        skipped.push({ index, message });
        continue;
      }
      if (action.payload === void 0 || action.payload === null) {
        const message = `action[${index}] #${action.entity}# has no payload, so this action was skipped`;
        this.logger.error(`[z2auto] Run automation [${automation.name}] ${message}`);
        this.recordError(ownerName, message, "error", void 0, at);
        skipped.push({ index, message });
        continue;
      }
      let data;
      if (typeof action.payload === "string") {
        if (action.payload === "turn_on" /* TURN_ON */) {
          data = { state: "ON" /* ON */ };
        } else if (action.payload === "turn_off" /* TURN_OFF */) {
          data = { state: "OFF" /* OFF */ };
        } else if (action.payload === "toggle" /* TOGGLE */) {
          data = { state: "TOGGLE" /* TOGGLE */ };
        } else {
          const message = `action[${index}] #${action.entity}# has payload #${String(action.payload)}#, which is not turn_on, turn_off, toggle or an object, so this action was skipped`;
          this.logger.error(`[z2auto] Run automation [${automation.name}] ${message}`);
          this.recordError(ownerName, message, "error", void 0, at);
          skipped.push({ index, message });
          continue;
        }
      } else if (typeof action.payload === "object") {
        data = action.payload;
      } else {
        const message = `action[${index}] #${action.entity}# has payload #${String(action.payload)}#, which is not turn_on, turn_off, toggle or an object, so this action was skipped`;
        this.logger.error(`[z2auto] Run automation [${automation.name}] ${message}`);
        this.recordError(ownerName, message, "error", void 0, at);
        skipped.push({ index, message });
        continue;
      }
      if (action.logger === "info") this.logger.info(`[z2auto] Run automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}#`);
      else if (action.logger === "warning") this.logger.warning(`[z2auto] Run automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}#`);
      else if (action.logger === "error") this.logger.error(`[z2auto] Run automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}#`);
      else this.logger.debug(`[z2auto] Run automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}#`);
      this.eventBus.emitMQTTMessage({
        topic: `${this.mqttBaseTopic}/${entity.name}/set`,
        message: this.payloadStringify(data)
      });
      if (action.turn_off_after) {
        if (isDurationInSeconds(action.turn_off_after)) this.startActionTurnOffTimeout(automation, action);
        else this.logger.error(`[z2auto] Turn_off_after #${action.turn_off_after}# for automation [${automation.name}] is not a number of seconds so not scheduling it`);
      }
      executed.push({ entity: action.entity, payload: data });
    }
    if (automation.execute_once === true) {
      this.removeAutomation(automation);
      this.recordSpent(automation);
    }
    if (automation.name) {
      this.recordRun(automation.name, executed.length > 0 ? "ran" : "nothing_to_do", at);
      const event = { at: (/* @__PURE__ */ new Date()).toISOString(), name: automation.name, type: "ran", actions: executed };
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
  webhookIssue(action, path2) {
    if (typeof action.webhook !== "string") return `${path2} webhook must be a string URL`;
    let url;
    try {
      url = new URL(action.webhook);
    } catch (_error) {
      return `${path2} webhook is not an http or https URL`;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return `${path2} webhook is not an http or https URL`;
    if (action.method !== void 0 && typeof action.method !== "string") return `${path2} webhook method must be a string`;
    if (action.timeout !== void 0 && !(typeof action.timeout === "number" && Number.isFinite(action.timeout) && action.timeout > 0)) {
      return `${path2} webhook timeout #${String(action.timeout)}# is not a positive number of seconds`;
    }
    return void 0;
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
  startWebhookAction(action, index, ownerName, at) {
    const path2 = `action[${index}]`;
    const issue = this.webhookIssue(action, path2);
    if (issue !== void 0) return `${issue}, so this action was skipped`;
    const url = new URL(action.webhook);
    const origin = `${url.protocol}//${url.host}`;
    const method = (action.method ?? "POST").toUpperCase();
    const timeoutSeconds = action.timeout ?? WEBHOOK_DEFAULT_TIMEOUT_S;
    const body = JSON.stringify(action.payload ?? {});
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(WEBHOOK_TIMEOUT_REASON), timeoutSeconds * 1e3);
    this.webhookControllers.add(controller);
    let pending;
    try {
      pending = fetch(url, { method, headers: { "content-type": "application/json" }, body, signal: controller.signal });
    } catch (error) {
      clearTimeout(timer);
      this.webhookControllers.delete(controller);
      return `${path2} webhook to ${origin} failed: ${this.describeWebhookFailure(error, controller.signal, timeoutSeconds)}, so this action was skipped`;
    }
    pending.then(async (response) => {
      if (response.ok) {
        this.logger.debug(`[z2auto] Run automation [${ownerName}] ${path2} webhook to ${origin} answered HTTP ${response.status}`);
        return void 0;
      }
      let excerpt = "";
      try {
        excerpt = this.redactWebhookText((await response.text()).replace(/\s+/g, " ").trim(), url).slice(0, WEBHOOK_BODY_PREFIX);
      } catch (_error) {
        excerpt = "";
      }
      const message = `${path2} webhook to ${origin} failed: HTTP ${response.status}${excerpt ? `: ${excerpt}` : ""}`;
      this.reportWebhookFailure(ownerName, this.redactWebhookText(message, url), at);
      return void 0;
    }).finally(() => {
      clearTimeout(timer);
      this.webhookControllers.delete(controller);
    }).catch((error) => {
      if (controller.signal.reason === WEBHOOK_STOP_REASON) return void 0;
      const message = `${path2} webhook to ${origin} failed: ${this.describeWebhookFailure(error, controller.signal, timeoutSeconds)}`;
      this.reportWebhookFailure(ownerName, this.redactWebhookText(message, url), at);
      return void 0;
    });
    return void 0;
  }
  /**
   * Name a webhook failure without quoting anything the remote or the URL wrote.
   *
   * @param error what fetch rejected with
   * @param signal the request's abort signal, which says whether the timeout fired
   * @param timeoutSeconds the timeout this request was given
   * @returns {string} a short failure class for a log line and last_error
   */
  describeWebhookFailure(error, signal, timeoutSeconds) {
    if (signal.reason === WEBHOOK_TIMEOUT_REASON) return `the request timed out after ${timeoutSeconds}s`;
    const cause = error instanceof Error ? error.cause : void 0;
    const code = cause && typeof cause === "object" && typeof cause.code === "string" ? cause.code : "";
    switch (code) {
      case "ECONNREFUSED":
        return "the connection was refused";
      case "ENOTFOUND":
      case "EAI_AGAIN":
        return "the host name could not be resolved";
      case "ETIMEDOUT":
        return "the request timed out";
      case "ECONNRESET":
        return "the connection was reset";
      default:
        return code ? `the request could not be completed (${code})` : "the request could not be completed";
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
  redactWebhookText(text, url) {
    if (!text) return text;
    const segments = url.pathname.split("/").filter(Boolean);
    const id = segments.length > 0 ? segments[segments.length - 1] : "";
    const shown = segments.slice(0, 2).join("/");
    const cut = shown === "" ? "" : `/${shown}${segments.length > 2 ? "/\u2026" : ""}`;
    const origin = `${url.protocol}//${url.host}`;
    let redacted = text.replace(/https?:\/\/[^\s"'<>]+/gi, (match) => {
      try {
        const parsed = new URL(match);
        const carriesSecret = match.includes(url.pathname) || id.length >= 8 && match.includes(id);
        return parsed.host === url.host && carriesSecret ? `${origin}${cut}` : match;
      } catch (_error) {
        return match;
      }
    });
    if (url.pathname.length > 1) redacted = redacted.split(url.pathname).join(cut);
    if (id.length >= 8) redacted = redacted.split(id).join("\u2026");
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
  reportWebhookFailure(ownerName, message, at) {
    this.logger.error(`[z2auto] ${message}`);
    this.recordError(ownerName, message, "error", void 0, at);
    if (ownerName) this.emitEvent({ at: (/* @__PURE__ */ new Date()).toISOString(), name: ownerName, type: "error", error: message });
  }
  /**
   * Read the file of one-shots that already ran. A file that cannot be read keeps what is in memory:
   * dropping it would arm every spent one-shot again.
   */
  loadSpentOnce() {
    try {
      const stored = readIfExists(joinPath(ONCE_FILE));
      this.spentOnce = stored && typeof stored === "object" ? stored : {};
    } catch (_error) {
      this.logger.error(`[z2auto] Error loading file ${ONCE_FILE}: see stderr for explanation`);
    }
  }
  writeSpentOnce() {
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
  spentTriggersOf(name, definition) {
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
  recordSpent(automation) {
    const definition = this.definitions[automation.name];
    if (!definition || automation.triggerIndex === void 0) return;
    const hash = this.hashOf(definition);
    const previous = this.spentOnce[automation.name];
    const triggers = previous && previous.hash === hash ? previous.triggers : [];
    if (!triggers.includes(automation.triggerIndex)) triggers.push(automation.triggerIndex);
    this.spentOnce[automation.name] = { hash, triggers, ran_at: (/* @__PURE__ */ new Date()).toISOString() };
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
  clearSpent(name) {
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
  spentAtOf(name) {
    const definition = this.definitions[name];
    if (!definition || definition.execute_once !== true) return void 0;
    const spent = this.spentTriggersOf(name, definition);
    const count = toArray(definition.trigger ?? []).length;
    return count > 0 && spent.length >= count ? this.spentOnce[name].ran_at : void 0;
  }
  // Remove the automation entry that has execute_once: true. Identity, not name: the caller
  // hands over the very entry it just ran, and removing every entry with that name would also
  // remove the other trigger of a multi-trigger automation (T-47).
  removeAutomation(automation) {
    this.logger.debug(`[z2auto] Uregistering automation [${automation.name}]`);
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
    this.armedFires.delete(automation);
  }
  // Stop the turn_off_after timeout
  stopActionTurnOffTimeout(automation, action) {
    const timeout = this.turnOffAfterTimeouts[automation.name + action.entity];
    if (timeout) {
      this.logger.debug(`[z2auto] Stop turn_off_after timeout for automation [${automation.name}]`);
      clearTimeout(timeout);
      delete this.turnOffAfterTimeouts[automation.name + action.entity];
    }
  }
  // Start the turn_off_after timeout
  startActionTurnOffTimeout(automation, action) {
    this.stopActionTurnOffTimeout(automation, action);
    this.logger.debug(`[z2auto] Start ${action.turn_off_after} seconds turn_off_after timeout for automation [${automation.name}]`);
    const timeout = setTimeout(() => {
      delete this.turnOffAfterTimeouts[automation.name + action.entity];
      this.guard(`Turn_off_after timeout for automation [${automation.name}]`, automation.name, () => {
        const entity = this.zigbee.resolveEntity(action.entity);
        if (!entity) {
          this.logger.error(`[z2auto] Entity #${action.entity}# not found so ignoring this action`);
          this.stopActionTurnOffTimeout(automation, action);
          return;
        }
        const data = action.payload_off ?? { state: "OFF" /* OFF */ };
        if (action.logger === "info")
          this.logger.info(`[z2auto] Turn_off_after timeout for automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}# `);
        else if (action.logger === "warning")
          this.logger.warning(`[z2auto] Turn_off_after timeout for automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}# `);
        else if (action.logger === "error")
          this.logger.error(`[z2auto] Turn_off_after timeout for automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}# `);
        else this.logger.debug(`[z2auto] Turn_off_after timeout for automation [${automation.name}] send ${this.payloadStringify(data)} to entity #${action.entity}# `);
        this.mqtt.onMessage(`${this.mqttBaseTopic}/${entity.name}/set`, import_node_buffer.Buffer.from(this.payloadStringify(data)));
      });
    }, action.turn_off_after * 1e3);
    timeout.unref();
    this.turnOffAfterTimeouts[automation.name + action.entity] = timeout;
  }
  runActionsWithConditions(automation, conditions, actions) {
    for (const [index, condition] of conditions.entries()) {
      const evaluation = this.evaluateConditionForRun(automation, condition);
      if (!evaluation.result) {
        const at = (/* @__PURE__ */ new Date()).toISOString();
        this.recordBlocked(automation.name, index, evaluation.message, at);
        this.emitEvent({
          at,
          name: automation.name,
          type: "conditions_failed",
          conditions: [{ index, result: false, detail: this.stringify(condition), reason: evaluation.message }]
        });
        return;
      }
    }
    this.runActions(automation, actions);
  }
  // Stop the trigger_for timeout of this trigger instance
  stopTriggerForTimeout(automation) {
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
  startTriggerForTimeout(automation) {
    if (automation.trigger.for === void 0 || automation.trigger.for === 0) {
      this.logger.error(`[z2auto] Start ${automation.trigger.for} seconds trigger-for timeout error for automation [${automation.name}]`);
      return;
    }
    this.logger.debug(`[z2auto] Start ${automation.trigger.for} seconds trigger-for timeout for automation [${automation.name}]`);
    const timeout = setTimeout(() => {
      this.triggerForTimeouts.delete(automation);
      this.pendingFor.delete(automation);
      this.guard(`Trigger-for timeout for automation [${automation.name}]`, automation.name, () => {
        this.logger.debug(`[z2auto] Trigger-for timeout for automation [${automation.name}]`);
        this.runActionsWithConditions(automation, automation.condition, automation.action);
      });
    }, automation.trigger.for * 1e3);
    timeout.unref();
    this.triggerForTimeouts.set(automation, timeout);
    const started = /* @__PURE__ */ new Date();
    this.pendingFor.set(automation, {
      started: started.toISOString(),
      fires_at: new Date(started.getTime() + automation.trigger.for * 1e3).toISOString()
    });
    this.publishState();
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
    const timeout = this.triggerForTimeouts.get(automation);
    if (timeout) {
      this.logger.debug(`[z2auto] Waiting trigger-for timeout for automation [${automation.name}]`);
      return;
    } else {
      this.logger.debug(`[z2auto] Start automation [${automation.name}]`);
    }
    this.emitEvent({ at: (/* @__PURE__ */ new Date()).toISOString(), name: automation.name, type: "triggered", trigger: this.triggerSummary(automation.trigger) });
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
    for (const automation of [...automations]) {
      this.guard(`Automation [${automation.name}]`, automation.name, () => this.runAutomationIfMatches(automation, update, from, to));
    }
  }
  // Process MQTT messages private message for automations.
  // Publish: topic "zigbee2mqtt-automations/<automation_name>" with raw message "execute"
  // Publish: topic "zigbee2mqtt-scenes/<scene_name>" with raw message "execute"
  processMessage(message) {
    const requestMatch = message.topic.match(this.requestTopicRegex);
    if (requestMatch) {
      this.handleRequest(requestMatch[1], message.message);
      return;
    }
    const automationsMatch = message.topic.match(this.automationsTopicRegex);
    if (automationsMatch) {
      const [automation] = this.instancesOf(automationsMatch[1]);
      if (automation) {
        this.logger.info(`[z2auto] MQTT message for [${automationsMatch[1]}]: "${message.message}"`);
        switch (message.message.trim()) {
          case "execute" /* EXECUTE */:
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
            case "execute" /* EXECUTE */:
              this.log.warning(`Executing scene "${key}": ${this.stringify(this.scenes[key], true)}`);
              this.guard(`Executing scene [${key}]`, key, () => this.runActions({ name: key }, toArray(this.scenes[key])));
              break;
          }
        }
      });
    }
  }
  async start() {
    this.eventBus.onStateChange(this, (data) => {
      this.guard("State change handling", "", () => this.findAndRun(String(data.entity.ID), data.update, data.from, data.to));
    });
    await Promise.all([
      this.mqtt.subscribe(`${this.automationsTopic}/+`),
      this.mqtt.subscribe(`${this.scenesTopic}/+`),
      this.mqtt.subscribe(`${this.mqttBaseTopic}/${this.topicPrefix}/request/+`)
    ]).catch((error) => {
      this.logger.error(`[z2auto] Could not subscribe to the automation topics: ${error instanceof Error ? error.message : String(error)}`);
    });
    this.eventBus.onMQTTMessage(this, (data) => {
      this.guard("MQTT message handling", "", () => this.processMessage(data));
    });
    this.eventBus.onMQTTMessagePublished(this, (data) => {
      if (data.topic !== `${this.mqttBaseTopic}/bridge/state`) return;
      this.guard("State republish", "", () => {
        if (data.payload.includes('"online"')) this.publishState(true);
      });
    });
    this.publishState(true);
    this.guard("Sun events without a time today", "", () => this.announceNoSunToday());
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
    for (const controller of this.webhookControllers) controller.abort(WEBHOOK_STOP_REASON);
    this.webhookControllers.clear();
    clearTimeout(this.midnightTimeout);
    clearTimeout(this.clockWatchTimeout);
    this.clockWatchTimeout = void 0;
    this.logger.debug(`[z2auto] Removing listeners`);
    this.eventBus.removeListeners(this);
    this.logger.debug(`[z2auto] Extension unloaded`);
  }
  payloadStringify(payload) {
    return this.stringify(payload, false, 255, 255, 35, 220, 159, 1, '"', '"');
  }
  stringify(payload, enableColors = false, colorPayload = 255, colorKey = 255, colorString = 35, colorNumber = 220, colorBoolean = 159, colorUndefined = 1, keyQuote = "", stringQuote = "'") {
    const clr = (color) => {
      return enableColors ? `\x1B[38;5;${color}m` : "";
    };
    const reset = () => {
      return enableColors ? `\x1B[0m` : "";
    };
    if (payload === null || payload === void 0) {
      return `${clr(colorUndefined)}${payload === null ? "null" : "undefined"}${reset()}`;
    }
    const isArray = Array.isArray(payload);
    let string = `${reset()}${clr(colorPayload)}` + (isArray ? "[ " : "{ ");
    Object.entries(payload).forEach(([key, value], index) => {
      if (index > 0) {
        string += ", ";
      }
      let newValue = "";
      newValue = value;
      if (typeof newValue === "string") {
        newValue = `${clr(colorString)}${stringQuote}${newValue}${stringQuote}${reset()}`;
      }
      if (typeof newValue === "number") {
        newValue = `${clr(colorNumber)}${newValue}${reset()}`;
      }
      if (typeof newValue === "boolean") {
        newValue = `${clr(colorBoolean)}${newValue}${reset()}`;
      }
      if (typeof newValue === "undefined") {
        newValue = `${clr(colorUndefined)}undefined${reset()}`;
      }
      if (newValue === null) {
        newValue = `${clr(colorUndefined)}null${reset()}`;
      }
      if (typeof newValue === "object") {
        newValue = this.stringify(newValue, enableColors, colorPayload, colorKey, colorString, colorNumber, colorBoolean, colorUndefined, keyQuote, stringQuote);
      }
      if (isArray) string += `${newValue}`;
      else string += `${clr(colorKey)}${keyQuote}${key}${keyQuote}${reset()}: ${newValue}`;
    });
    return string += ` ${clr(colorPayload)}` + (isArray ? "]" : "}") + `${reset()}`;
  }
};
var PI = Math.PI;
var sin = Math.sin;
var cos = Math.cos;
var tan = Math.tan;
var asin = Math.asin;
var atan = Math.atan2;
var acos = Math.acos;
var rad = PI / 180;
var dayMs = 1e3 * 60 * 60 * 24;
var J1970 = 2440588;
var J2000 = 2451545;
function toJulian(date) {
  return date.valueOf() / dayMs - 0.5 + J1970;
}
function fromJulian(j) {
  return new Date((j + 0.5 - J1970) * dayMs);
}
function toDays(date) {
  return toJulian(date) - J2000;
}
var e = rad * 23.4397;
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
    h = 0;
  return 2967e-7 / Math.tan(h + 312536e-8 / (h + 0.08901179));
}
function solarMeanAnomaly(d) {
  return rad * (357.5291 + 0.98560028 * d);
}
function eclipticLongitude(M) {
  const C = rad * (1.9148 * sin(M) + 0.02 * sin(2 * M) + 3e-4 * sin(3 * M)), P = rad * 102.9372;
  return M + C + P + PI;
}
function sunCoords(d) {
  const M = solarMeanAnomaly(d), L = eclipticLongitude(M);
  return {
    dec: declination(L, 0),
    ra: rightAscension(L, 0)
  };
}
var J0 = 9e-4;
function julianCycle(d, lw) {
  return Math.round(d - J0 - lw / (2 * PI));
}
function approxTransit(Ht, lw, n) {
  return J0 + (Ht + lw) / (2 * PI) + n;
}
function solarTransitJ(ds, M, L) {
  return J2000 + ds + 53e-4 * sin(M) - 69e-4 * sin(2 * L);
}
function hourAngle(h, phi, d) {
  return acos((sin(h) - sin(phi) * sin(d)) / (cos(phi) * cos(d)));
}
function observerAngle(height) {
  return -2.076 * Math.sqrt(height) / 60;
}
function getSetJ(h, lw, phi, dec, n, M, L) {
  const w = hourAngle(h, phi, dec), a = approxTransit(w, lw, n);
  return solarTransitJ(a, M, L);
}
function moonCoords(d) {
  const L = rad * (218.316 + 13.176396 * d), M = rad * (134.963 + 13.064993 * d), F = rad * (93.272 + 13.22935 * d), l = L + rad * 6.289 * sin(M), b = rad * 5.128 * sin(F), dt = 385001 - 20905 * cos(M);
  return {
    ra: rightAscension(l, b),
    dec: declination(l, b),
    dist: dt
  };
}
function hoursLater(date, h) {
  return new Date(date.valueOf() + h * dayMs / 24);
}
var SunCalc = class {
  // calculates sun position for a given date and latitude/longitude
  // @ts-ignore: Unused method
  getPosition(date, lat, lng) {
    const lw = rad * -lng, phi = rad * lat, d = toDays(date), c = sunCoords(d), H = siderealTime(d, lw) - c.ra;
    return {
      azimuth: azimuth(H, phi, c.dec),
      altitude: altitude(H, phi, c.dec)
    };
  }
  // sun times configuration (angle, morning name, evening name)
  times = [
    [-0.833, "sunrise", "sunset"],
    [-0.3, "sunriseEnd", "sunsetStart"],
    [-6, "dawn", "dusk"],
    [-12, "nauticalDawn", "nauticalDusk"],
    [-18, "nightEnd", "night"],
    [6, "goldenHourEnd", "goldenHour"]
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
      nadir: fromJulian(Jnoon - 0.5)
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
    const pa = atan(sin(H), tan(phi) * cos(c.dec) - sin(c.dec) * cos(H));
    h = h + astroRefraction(h);
    return {
      azimuth: azimuth(H, phi, c.dec),
      altitude: h,
      distance: c.dist,
      parallacticAngle: pa
    };
  }
  // calculations for illumination parameters of the moon,
  // based on http://idlastro.gsfc.nasa.gov/ftp/pro/astro/mphase.pro formulas and
  // Chapter 48 of "Astronomical Algorithms" 2nd edition by Jean Meeus (Willmann-Bell, Richmond) 1998.
  // @ts-ignore: Unused method
  getMoonIllumination(date) {
    const d = toDays(date || /* @__PURE__ */ new Date()), s = sunCoords(d), m = moonCoords(d), sdist = 149598e3, phi = acos(sin(s.dec) * sin(m.dec) + cos(s.dec) * cos(m.dec) * cos(s.ra - m.ra)), inc = atan(sdist * sin(phi), m.dist - sdist * cos(phi)), angle = atan(cos(s.dec) * sin(s.ra - m.ra), sin(s.dec) * cos(m.dec) - cos(s.dec) * sin(m.dec) * cos(s.ra - m.ra));
    return {
      fraction: (1 + cos(inc)) / 2,
      phase: 0.5 + 0.5 * inc * (angle < 0 ? -1 : 1) / Math.PI,
      angle
    };
  }
  // calculations for moon rise/set times are based on http://www.stargazing.net/kepler/moonrise.html article
  // @ts-ignore: Unused method
  getMoonTimes(date, lat, lng, inUTC) {
    const t = new Date(date);
    if (inUTC) t.setUTCHours(0, 0, 0, 0);
    else t.setHours(0, 0, 0, 0);
    const hc = 0.133 * rad;
    let h0 = this.getMoonPosition(t, lat, lng).altitude - hc;
    let h1, h2, rise, set, a, b, xe, ye, d, roots, x1, x2, dx;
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
    if (!rise && !set) result[ye > 0 ? "alwaysUp" : "alwaysDown"] = true;
    return result;
  }
};
module.exports = AutomationsExtension;
/**
 * @description Write a config file back without destroying what the person wrote around the
 * values. z2m's own writeIfChanged parses with js-yaml and dumps the plain object, so every
 * comment, blank line, quoting choice and YAML anchor is gone after one save. This writer keeps
 * the file as text, parses it with the yaml Document API and changes only the leaves that differ,
 * so the rest of the file comes back byte for byte.
 * @file yaml-writer.ts
 * @license Apache-2.0
 */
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
