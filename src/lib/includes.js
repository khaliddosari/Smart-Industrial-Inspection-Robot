'use strict';
/**
 * Expands `/* @include name *\/` lines in a function-node source file with the contents of src/lib/<name>.js.
 * The build script and the unit-test harness both use this, so the code that is tested is byte-for-byte the code
 * that is shipped inside the Node-RED flow.
 */
const fs = require('fs');
const path = require('path');

const INCLUDE_RE = /^[ \t]*\/\*\s*@include\s+([\w-]+)\s*\*\/[ \t]*$/gm;

function expandIncludes(source) {
  return source
    .replace(/\r\n/g, '\n')
    .replace(INCLUDE_RE, (_m, name) => fs.readFileSync(path.join(__dirname, `${name}.js`), 'utf8').replace(/\r\n/g, '\n').trimEnd());
}

function loadFunctionSource(file) {
  return expandIncludes(fs.readFileSync(file, 'utf8')).trimEnd() + '\n';
}

module.exports = { expandIncludes, loadFunctionSource };
