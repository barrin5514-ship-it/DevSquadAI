import test from 'node:test';
import assert from 'node:assert/strict';
import {wiringProblems, moduleExports, mask} from '../../src/services/studio-wiring.js';
import {mergeBlueprint, blueprintProblems, builtBlueprint, governanceProblems} from '../../src/services/studio-blueprint.js';

const check = (files, options) => wiringProblems(new Map(Object.entries(files)), options);

// Promise: studio-wiring.js says a file whose exports cannot be read exactly is treated as providing everything, so a correct CommonJS project with a dynamic export must never be flagged.
test('F051 a CommonJS module whose exports are built dynamically is never accused', () => {
  const files = {
    'src/store.js': [
      'const handlers = {};',
      'function register(name, fn) { handlers[name] = fn; }',
      'register("load", () => 1);',
      'module.exports = handlers;',
    ].join('\n'),
    'src/server.js': [
      "const store = require('./store');",
      'function boot() { return store.load(); }',
      'module.exports = { boot };',
    ].join('\n'),
  };
  assert.deepEqual(check(files, {final: true}), []);
  // The same file read through moduleExports must be open, not a closed empty set.
  const info = moduleExports(files['src/store.js']);
  assert.equal(info.open, true);
  assert.equal(info.has('anythingAtAll'), true);
});

// Promise: studio-wiring.js treats a file whose exports cannot be read exactly as providing everything, so a correct ES module with a spread re-export must not raise an alarm.
test('F052 an ES module that re-exports with export * is never accused of missing names', () => {
  const files = {
    'src/features.mjs': "export * from './feature-a.mjs';\nexport * from './feature-b.mjs';",
    'src/feature-a.mjs': 'export const alpha = 1;',
    'src/feature-b.mjs': 'export const beta = 2;',
    'src/main.mjs': "import { alpha, beta, gamma } from './features.mjs';\nexport default alpha + beta + gamma;",
  };
  assert.deepEqual(check(files, {final: true}), []);
  const info = moduleExports(files['src/features.mjs']);
  assert.equal(info.kind, 'esm');
  assert.equal(info.open, true);
});

// Promise: studio-wiring.js only reports what it is sure of; a browser page that loads a script with no exports and a script that uses globals must not be flagged.
test('F053 a browser page and its plain scripts are never flagged for missing exports', () => {
  const files = {
    'public/index.html': '<!doctype html><script src="./app.js"></script>',
    'public/app.js': [
      'const form = document.querySelector("#booking");',
      'function submit() { return window.bookingApi.create(); }',
      'form.addEventListener("submit", submit);',
    ].join('\n'),
    'public/booking-api.js': 'window.bookingApi = { create() { return 1; } };',
  };
  assert.deepEqual(check(files, {final: true}), []);
  // A browser script with no exports keeps its promises on the page, not in exports.
  const plan = mergeBlueprint(null, [{file: 'public/app.js', step: 1, provides: ['submit']}], 1);
  const contents = new Map(Object.entries(files));
  assert.deepEqual(blueprintProblems(plan, contents, 1), []);
});

// Promise: studio-wiring.js ignores generated folders and non-code files, so a correct command line tool that reads its own package.json and a dist folder is never flagged.
test('F054 a command line tool with a package.json main and a dist folder is never flagged', () => {
  const files = {
    'package.json': '{"name":"tool","main":"lib/cli.js","bin":{"tool":"lib/cli.js"}}',
    'lib/cli.js': [
      "const pkg = require('../package.json');",
      "const { run } = require('./run');",
      'if (require.main === module) run(process.argv.slice(2), pkg);',
      'module.exports = { run };',
    ].join('\n'),
    'lib/run.js': 'exports.run = (args, pkg) => args.length + pkg.name.length;',
    'dist/bundle.js': "require('./missing-in-dist');",
    'node_modules/left-pad/index.js': "module.exports = require('./nope');",
    'README.md': "require('./does-not-exist');",
  };
  assert.deepEqual(check(files, {final: true}), []);
});

// Promise: studio-wiring.js masks comments, strings, templates and regexes so that a correct file mentioning a missing name only in text is never flagged.
test('F055 names that only appear in comments, strings, templates and regexes are never flagged', () => {
  const files = {
    'src/api.js': 'module.exports = { fetchUser: () => 1 };',
    'src/use.js': [
      "const api = require('./api');",
      '// api.deleteUser() is not implemented yet',
      '/* api.dropTable() */',
      "const note = 'api.resetAll()';",
      'const tpl = `api.wipe() ${api.fetchUser()}`;',
      'const re = /api.purge\\(/;',
      'function run(api) { return api.other(); }',
      'module.exports = { run, note, tpl, re };',
    ].join('\n'),
  };
  assert.deepEqual(check(files, {final: true}), []);
  // The mask keeps positions and blanks the inside of strings.
  const masked = mask(files['src/use.js']);
  assert.equal(masked.length, files['src/use.js'].length);
  assert.ok(!masked.includes('deleteUser'));
  assert.ok(masked.includes('fetchUser'));
});

// Promise: studio-wiring.js reads object exports with nested braces, methods, getters and shorthand completely, so a correct consumer of such a module is never flagged.
test('F056 a consumer of a module with nested object exports and methods is never flagged', () => {
  const files = {
    'src/config.js': [
      'module.exports = {',
      '  db: { host: "x", port: 1 },',
      '  async connect() { return { ready: true }; },',
      '  get version() { return 1; },',
      '  retry,',
      '};',
      'function retry() {}',
    ].join('\n'),
    'src/boot.js': [
      "const config = require('./config');",
      "const { db, connect, version, retry } = require('./config');",
      'config.connect();',
      'config.retry();',
      'module.exports = { db, connect, version, retry };',
    ].join('\n'),
  };
  assert.deepEqual(check(files, {final: true}), []);
  const info = moduleExports(files['src/config.js']);
  for (const name of ['db', 'connect', 'version', 'retry']) assert.ok(info.names.has(name), name);
  assert.ok(!info.names.has('host'));
});

// Promise: studio-blueprint.js only reports a missing file at the end, and studio-wiring.js lets a later blueprint step supply it, so a correct multi-step build is never flagged early.
test('F057 a file a later step will add is not reported before the end', () => {
  const files = {
    'src/server.js': "const pages = require('./pages');\nmodule.exports = { pages };",
  };
  const plan = mergeBlueprint(null, [
    {file: 'src/server.js', step: 1, provides: ['pages']},
    {file: 'src/pages.js', step: 2, provides: ['home']},
  ], 2);
  const contents = new Map(Object.entries(files));
  // Step 1 is done: pages.js is still to come, so nothing is wrong yet.
  assert.deepEqual(governanceProblems(plan, contents, {stepsDone: 1}), []);
  // At the end, the missing file is reported: once as a broken import and once as a missing planned file.
  const end = governanceProblems(plan, contents, {stepsDone: 2, final: true});
  assert.ok(end.length >= 1, 'the missing file must be reported at the end');
  for (const problem of end) assert.match(problem, /src\/pages/, problem);
  // Once the file exists with the promised export, nothing is reported.
  contents.set('src/pages.js', 'exports.home = () => 1;');
  assert.deepEqual(governanceProblems(plan, contents, {stepsDone: 2, final: true}), []);
});

// Promise: studio-blueprint.js cleans and merges the blueprint by file, so a correct project with Windows paths, capitals and backslashes is never flagged and its plan is kept inside the project.
test('F058 a blueprint with Windows paths and capitals is cleaned and never falsely flags correct code', () => {
  const plan = mergeBlueprint(null, [
    {file: 'SRC\\Auth\\Login.js', step: 1, provides: ['signIn()', 'signIn']},
    {file: './src/auth/login.js', step: 1, provides: ['signIn']},
    {file: '..\\outside.js', provides: ['x']},
    {file: 'C:\\temp\\x.js', provides: ['y']},
  ], 1);
  assert.deepEqual(plan.files.map(f => f.file), ['SRC/Auth/Login.js']);
  assert.deepEqual(plan.files[0].provides, ['signIn']);
  const contents = new Map([['SRC/Auth/Login.js', 'exports.signIn = () => 1;']]);
  assert.deepEqual(blueprintProblems(plan, contents, 1), []);
  // A consumer using the same capitalised path is not flagged either.
  const files = {
    'SRC/Auth/Login.js': 'exports.signIn = () => 1;',
    'SRC/App.js': "const { signIn } = require('./Auth/Login');\nmodule.exports = { signIn };",
  };
  assert.deepEqual(check(files, {final: true}), []);
});

// Promise: studio-wiring.js reads every import style (default, namespace, named, dynamic import, re-export) so a correct ES module project is never flagged.
test('F059 a correct ES module project using every import style is never flagged', () => {
  const files = {
    'src/math.mjs': [
      'export const add = (a, b) => a + b;',
      'export const sub = (a, b) => a - b;',
      'export default function mul(a, b) { return a * b; }',
    ].join('\n'),
    'src/use.mjs': [
      "import mul, { add, sub as minus } from './math.mjs';",
      "import * as math from './math.mjs';",
      "export { add } from './math.mjs';",
      'export const total = mul(add(1, 2), minus(3, 1)) + math.add(1, 1);',
    ].join('\n'),
    'src/dyn.mjs': "const m = await import('./math.mjs');\nexport const v = m.add(1, 1);",
  };
  assert.deepEqual(check(files, {final: true}), []);
  const info = moduleExports(files['src/math.mjs']);
  assert.ok(info.names.has('add') && info.names.has('sub') && info.names.has('default'));
});

// Promise: studio-blueprint.js adds files the Builder saved without listing them, so a correct project built without a blueprint is never flagged for its own files.
test('F060 files saved without a blueprint are added as built and never flagged', () => {
  const contents = new Map([
    ['src/a.js', 'exports.one = 1;'],
    ['src/b.js', "const { one } = require('./a');\nexports.two = one + 1;"],
    ['src/a.test.js', "require('./a');"],
    ['notes.md', 'require("./missing");'],
  ]);
  const plan = builtBlueprint(null, contents);
  assert.equal(plan.source, 'saved files');
  assert.deepEqual(plan.files.map(f => f.file).sort(), ['src/a.js', 'src/b.js']);
  assert.deepEqual(governanceProblems(plan, contents, {final: true}), []);
  // A real missing name in a saved file is still found.
  contents.set('src/c.js', "require('./a').three();");
  const found = governanceProblems(plan, contents, {final: true});
  assert.equal(found.length, 1);
  assert.match(found[0], /src\/c\.js.*three.*src\/a\.js/);
});
