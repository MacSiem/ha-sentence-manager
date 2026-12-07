'use strict';
// Every method the full card calls on itself must exist. A call to a missing
// method only fails when its handler runs, so it slips past render tests: the
// old pagination helpers called this._render(), which the card never had.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const source = fs.readFileSync('custom_components/ha_sentence_manager/www/ha-sentence-manager.js', 'utf8');

function classBody(name, end) {
  const start = source.indexOf(`class ${name} extends HTMLElement`);
  const stop = source.indexOf(end, start);
  assert.ok(start >= 0 && stop > start, `${name} source found`);
  return source.slice(start, stop);
}

test('the full card and its editor only call methods they define', () => {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: new VirtualConsole() });
  dom.window.scrollTo = () => {};
  dom.window.eval(source);
  const classes = [
    ['ha-sentence-manager', classBody('HASentenceManager', "registerCardOnce(window, 'ha-sentence-manager',")],
    ['ha-sentence-manager-editor', classBody('HASentenceManagerEditor', "registerCardOnce(window, 'ha-sentence-manager-editor',")],
  ];
  for (const [tag, body] of classes) {
    const element = dom.window.document.createElement(tag);
    const called = new Set([...body.matchAll(/\bthis\.([A-Za-z_$][\w$]*)\(/g)].map(match => match[1]));
    assert.ok(called.size > 5, `${tag}: calls found`);
    assert.deepEqual([...called].filter(name => typeof element[name] !== 'function'), [], `${tag}: calls to missing methods`);
  }
  dom.window.close();
});
