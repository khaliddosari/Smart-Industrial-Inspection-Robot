'use strict';
/**
 * Runs the real function-node source files the way the Node-RED runtime does: a function body with the sandbox
 * variables msg / node / context / flow / global / env, where `return msg`, `return [a, b]` and `return null` mean what
 * they mean in Node-RED. Context stores clone on every get/set, which is stricter than Node-RED's in-memory store and
 * proves the code never relies on shared object references.
 */
const path = require('node:path');
const { loadFunctionSource } = require('../../src/lib/includes');

const FN_DIR = path.join(__dirname, '..', '..', 'src', 'functions');
const compiled = new Map();

function compile(name) {
  if (!compiled.has(name)) {
    const source = loadFunctionSource(path.join(FN_DIR, `${name}.js`));
    // eslint-disable-next-line no-new-func
    compiled.set(name, new Function('msg', 'node', 'context', 'flow', 'global', 'env', source));
  }
  return compiled.get(name);
}

class Store {
  constructor() { this.data = new Map(); }
  get(key) { return this.data.has(key) ? JSON.parse(this.data.get(key)) : undefined; }
  set(key, value) { this.data.set(key, JSON.stringify(value === undefined ? null : value)); }
  keys() { return [...this.data.keys()]; }
}

/** Normalise a function node return value into an array of outputs, each an array of messages. */
function normalise(ret) {
  if (ret === null || ret === undefined) return [];
  const outs = Array.isArray(ret) ? ret : [ret];
  return outs.map((o) => (o === null || o === undefined ? [] : Array.isArray(o) ? o.filter((m) => m != null) : [o]));
}

class FunctionHost {
  /** @param {Store} globalStore shared by every tab; @param {Store} flowStore belongs to one tab */
  constructor(globalStore, flowStore) {
    this.globalStore = globalStore;
    this.flowStore = flowStore;
    this.nodeContext = new Map();
    this.warnings = [];
    this.statuses = [];
  }

  run(name, msg) {
    const fn = compile(name);
    if (!this.nodeContext.has(name)) this.nodeContext.set(name, new Store());
    const host = this;
    const node = {
      status: (s) => host.statuses.push({ name, status: s }),
      warn: (w) => host.warnings.push({ name, warning: String(w) }),
      error: (e) => host.warnings.push({ name, error: String(e) }),
      log: () => {},
      send: () => { throw new Error('node.send() is not used by this project'); }
    };
    const ret = fn(msg, node, this.nodeContext.get(name), this.flowStore, this.globalStore, { get: () => undefined });
    return normalise(ret);
  }
}

module.exports = { FunctionHost, Store, FN_DIR };
