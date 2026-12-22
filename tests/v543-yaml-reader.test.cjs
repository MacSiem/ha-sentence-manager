'use strict';
// 5.4.3: the card reads pasted YAML like Home Assistant (PyYAML, YAML 1.1) or refuses
// it with a line number. It never saves something else without saying so.
// Expected values come from PyYAML's safe_load.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(resolve(__dirname, '..', 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js'), 'utf8');

async function importYaml(t, yaml, language = 'en') {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  t.after(() => dom.window.close());
  dom.window.console.warn = () => {};
  dom.window.eval(source);
  const card = dom.window.document.createElement('ha-sentence-manager');
  const created = [];
  card._hass = { user: { id: 'admin', is_admin: true }, config: { language: 'en' }, callWS: async ({ type, ...message }) => {
    if (type.endsWith('/list')) return [];
    if (type.endsWith('/create')) created.push(JSON.parse(JSON.stringify(message)));
    return { ok: true };
  } };
  card._lang = language;
  card.showNotification = () => {};
  await card.importFromYaml(yaml);
  const div = dom.window.document.createElement('div');
  div.innerHTML = card._renderImportResult();
  return { created, text: div.textContent.replace(/\s+/g, ' ') };
}
const withSlots = slots => `- trigger: x\n  intent: A\n  slots:\n${slots}`;

const READ = [
  ['numbers with a point and a signed exponent', '    a: 1.5e+3\n    b: .5\n    c: 1.\n    d: -1.50\n', { a: 1500, b: 0.5, c: 1, d: -1.5 }],
  ['an exponent without point or sign is text', '    a: 1e3\n    b: 1.5e3\n    c: 1e+3\n    d: -.5\n', { a: '1e3', b: '1.5e3', c: '1e+3', d: '-.5' }],
  ['octal, hexadecimal, binary, separators and sixties', '    a: 012\n    b: 0x1F\n    c: 0b11\n    d: 1_000\n    e: 12:30\n    f: -12:30\n    g: 12:30.5\n', { a: 10, b: 31, c: 3, d: 1000, e: 750, f: -750, g: 750.5 }],
  ['look like numbers but are text', '    a: 08\n    b: 0o7\n    c: 1:60\n    d: _1\n    e: 01:30\n', { a: '08', b: '0o7', c: '1:60', d: '_1', e: '01:30' }],
  ['dates, infinity and numbers beyond 2^53 stay text', '    a: 2026-12-22\n    b: .inf\n    c: 12345678901234567890\n', { a: '2026-12-22', b: '.inf', c: '12345678901234567890' }],
  ['the same numbers inside brackets', '    a: [1e3, .5, 012, "012"]\n    b: {c: 0x1F}\n', { a: ['1e3', 0.5, 10, '012'], b: { c: 31 } }],
  ['a folded block that starts with blank lines', '    a: >2-\n\n      *b.inf\n    b: >-\n\n\n      one\n      two\n\n      three\n', { a: '\n*b.inf', b: '\n\none two\nthree' }],
  ['a folded block with more indented lines', '    a: >\n      one\n        two\n\n      three\n', { a: 'one\n  two\n\nthree\n' }],
  ['a long key in braces', '    a: {? "long: key" : 1, ? plain : [x]}\n', { a: { 'long: key': 1, plain: ['x'] } }],
  ['an escaped line break followed by a blank line', '    a: "one\\\n\n      two"\n', { a: 'one\ntwo' }],
  ['a comment right after a closing bracket', '    a: [x]# note\n', { a: ['x'] }],
];
for (const [name, slots, expected] of READ) test(`read like Home Assistant: ${name}`, async t => {
  const { created, text } = await importYaml(t, withSlots(slots));
  assert.deepEqual(created.map(item => item.slots), [expected], text);
});

const REFUSED = [
  ['a type tag in a one-line file', '{"custom_sentences": [{"trigger": "x", "intent": "A", "slots": {"k": !!int "5"}}]}\n', 1],
  ['a type tag in a list', withSlots('    a: [1, !!float "5"]\n'), 4],
  ['a type tag on its own', withSlots('    a: !!int "5"\n'), 4],
  ['an unquoted name that Home Assistant reads as something else', withSlots('    yes: x\n'), 4],
  ['such a name in braces', withSlots('    a: {012: x}\n'), 4],
  ['merged maps', withSlots('    a: {<<: {b: 1}}\n'), 4],
  ['a long key outside braces', withSlots('    ? long\n    : 1\n'), 4],
  ['a bracket that is never closed', '- trigger: x\n  intent: A\n  slots: {a: 1\n', 3],
];
for (const [name, yaml, line] of REFUSED) for (const language of ['en', 'pl']) test(`refused with the line: ${name} (${language})`, async t => {
  const { created, text } = await importYaml(t, yaml, language);
  assert.deepEqual(created, []);
  assert.match(text, language === 'pl' ? new RegExp(`Sprawdź linię ${line}\\. Nic nie zapisano\\.`) : new RegExp(`Check line ${line}\\. Nothing was saved\\.`));
});

test('an unquoted sentence that starts with a bracket is still a sentence', async t => {
  const { created } = await importYaml(t, '- trigger: [in {area}] turn (on|off) the lights\n  intent: A\n- trigger: [it\'s] movie time\n  intent: B\n');
  assert.deepEqual(created.map(item => item.sentences), [['[in {area}] turn (on|off) the lights'], ["[it's] movie time"]]);
});
