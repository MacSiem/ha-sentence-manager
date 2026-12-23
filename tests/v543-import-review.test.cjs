'use strict';
// 5.4.3: nothing is lost without a word on import, nothing changes in untouched fields
// on edit, and imported text is never markup. Synthetic data only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(resolve(__dirname, '..', 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const entry = (fields = {}) => ({ language: 'en', intent: 'A', sentences: ['one'], slots: {}, response: '', ...fields });

function setup(t, stored = [], { language = 'en', haLanguage = 'en' } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  t.after(() => dom.window.close());
  dom.window.console.warn = () => {};
  dom.window.scrollTo = () => {};
  dom.window.eval(source);
  const card = dom.window.document.createElement('ha-sentence-manager');
  const store = { items: [], created: [], updated: [], fail: () => null };
  const add = item => {
    const slots = item.slots || {};
    store.items.push({ id: `id-${store.items.length + 1}`, revision: 'r', response: '', ...item,
      slots: Object.fromEntries(Object.entries(slots).map(([key, value]) => [key, typeof value === 'string' ? value : `text ${JSON.stringify(value)}`])),
      ...(Object.values(slots).some(value => typeof value !== 'string') ? { slot_values: slots } : {}) });
  };
  stored.forEach(add);
  card._hass = { user: { id: 'admin', is_admin: true }, config: { language: haLanguage }, callWS: async ({ type, ...message }) => {
    message = plain(message);
    await new Promise(done => setTimeout(done, 1));
    if (type.endsWith('/list')) return plain(store.items);
    if (type.endsWith('/update')) store.updated.push(message.patch);
    if (type.endsWith('/create')) {
      const error = store.fail(message);
      if (error) throw error;
      store.created.push(message);
      add(message);
    }
    return { ok: true };
  } };
  card._lang = language;
  const notices = [];
  card.showNotification = (...args) => notices.push(args);
  const show = tab => { card.currentTab = tab; card.render(); return card.shadowRoot; };
  const paste = yaml => { card._haSentences = card._parseCustomSentencesYaml(yaml); card._haSentences._sourceFile = 'x.yaml'; };
  const result = () => show('export').querySelector('.sm-import-result').textContent.replace(/\s+/g, ' ');
  return { card, store, notices, show, paste, result, dom, importHa: async yaml => { paste(yaml); await card._importHaSentencesToEditor(); return notices.at(-1)[0]; } };
}
const haFile = block => `language: en\nintents:\n${block}`;

for (const [name, block, phrases] of [
  ['sentences right under the intent', '  A:\n    sentences:\n      - "one"\n    slots:\n      level: 5\n', ['one']],
  ['in braces', '  A: {sentences: [one, two]}\n', ['one', 'two']],
  ['data without the list', '  A:\n    data:\n      sentences: [one]\n', ['one']],
  ['entries right under the intent', '  A:\n    - sentences: [one]\n', ['one']],
]) test(`a pasted intent whose shape is still clear is read: ${name}`, async t => {
  const f = setup(t);
  assert.match(await f.importHa(haFile(block)), /^Imported \d sentences? from HA\. HA reload request completed\.$/);
  assert.deepEqual(f.store.created.map(item => item.sentences), [phrases]);
  if (block.includes('level')) assert.deepEqual(f.store.created[0].slots, { level: 5 });
});

for (const [name, block] of [
  ['a list of texts', '  A: [one, two]\n'],
  ['data as a map without sentences', '  A:\n    data:\n      phrase: one\n'],
  ['data as text', '  A:\n    data: one\n'],
  ['nothing', '  A:\n'],
  ['empty data', '  A:\n    data:\n'],
  ['text', '  A: one\n'],
]) for (const language of ['en', 'pl']) test(`a pasted intent that cannot be read counts as an error: ${name} (${language})`, async t => {
  const f = setup(t, [], { language });
  const message = await f.importHa(haFile(`${block}  B:\n    data:\n      - sentences: [good]\n`));
  assert.deepEqual(f.store.created.map(item => item.sentences), [['good']]);
  assert.match(message, language === 'pl' ? /Zaimportowano 1 zdanie z HA\..*Wpisy z błędem: 1\./ : /Imported 1 sentence from HA\..*Entries with an error: 1\./);
  assert.match(await f.importHa(haFile(block)), language === 'pl' ? /Wpisy z błędem: 1\./ : /Entries with an error: 1\./);
});

test('several entries that cannot be read are all counted', async t => {
  const f = setup(t);
  const message = await f.importHa(haFile('  A:\n    data:\n      - sentences: [good]\n      - just text\n      - slots: {a: 1}\n      - sentences: [x]\n        slots: text\n    sentences: text\n'));
  assert.match(message, /Entries with an error: 4\./);
  assert.deepEqual(f.store.created.map(item => item.sentences), [['good']]);
});

const EDITED = entry({ sentences: [' one\ntwo ', 'other'], slots: { empty: '', level: 50, none: null, lines: 'a\nb', list: ['x', 1.5] }, response: 'line 1\nline 2 ' });
async function edit(t, change) {
  const f = setup(t, [EDITED]);
  await f.card._reloadFromApi({ refreshGroup: true });
  f.card.editSentence('id-1');
  f.card._renderPreservingDrafts(); // As a refresh in the background does.
  const root = f.card.shadowRoot;
  change(root, name => [...root.querySelectorAll('.slot-input')].find(input => input.dataset.slotName === name), f);
  await f.card.saveSentence();
  assert.equal(f.store.updated.length, 1);
  return f.store.updated[0];
}
const { slots } = plain(EDITED);
test('saving an entry without changes sends nothing and says so', async t => {
  const f = setup(t, [EDITED]);
  await f.card._reloadFromApi({ refreshGroup: true });
  f.card.editSentence('id-1');
  await f.card.saveSentence();
  assert.deepEqual(f.store.updated, []);
  assert.match(f.notices.at(-1)[0], /Nothing was changed/);
});
test('changing one field sends only that field', async t => {
  assert.deepEqual(await edit(t, (root, slot) => { slot('level').value = '60'; }), { slots: { ...slots, level: '60' } });
  assert.deepEqual(await edit(t, root => { root.querySelector('#response-input').value = ''; }), { response: '' });
  assert.deepEqual(await edit(t, root => { root.querySelector('#trigger-input').value = ' new '; }), { sentences: ['new', 'other'] });
});
test('a cleared or added empty slot of a saved entry stays empty; a new entry still gets a type', async t => {
  assert.deepEqual((await edit(t, (root, slot, f) => {
    slot('lines').value = '';
    f.dom.window.prompt = () => 'added';
    f.card.addSlotToForm();
  })).slots, { ...slots, lines: '', added: '' });
  const f = setup(t);
  const root = f.show('editor');
  root.querySelector('#trigger-input').value = 'new';
  root.querySelector('#intent-input').value = 'A';
  f.dom.window.prompt = () => 'area';
  f.card.addSlotToForm();
  await f.card.saveSentence();
  assert.deepEqual(f.store.created[0].slots, { area: 'string' });
});

const TWINS = [entry({ slots: { area: 'a' } }), entry({ slots: { area: 'b' } })];
const twinFile = async t => {
  const f = setup(t, TWINS);
  await f.card._reloadFromApi({ refreshGroup: true });
  return f.card.exportAsYaml();
};
const HA_TWINS = haFile('  A:\n    data:\n      - sentences: [one]\n        slots: {area: a}\n      - sentences: [one]\n        slots: {area: b}\n');
for (const index of [0, 1]) test(`only the missing one of two entries with the same phrase is added (saved: ${index + 1})`, async t => {
  const yaml = await twinFile(t);
  const f = setup(t, [TWINS[index]]);
  await f.card.importFromYaml(yaml);
  assert.deepEqual(f.store.created, [TWINS[1 - index]]);
  assert.match(f.result(), /Saved 1 of 2 entries\. ?Skipped 1: already saved\./);
  const g = setup(t, [TWINS[index]]);
  assert.match(await g.importHa(HA_TWINS), /Entries already saved and skipped: 1\.$/);
  assert.deepEqual(g.store.created, [TWINS[1 - index]]);
});
test('the missing twin is also added by a retry, and from an export without a language', async t => {
  const f = setup(t, [TWINS[0]], { haLanguage: 'pl' });
  f.store.fail = () => ({ code: 'create_failed' });
  await f.card.importFromYaml(await twinFile(t));
  f.store.fail = () => null;
  await f.card.retryImportFailed();
  assert.deepEqual(f.store.created, [TWINS[1]]);
  const g = setup(t, [TWINS[0]], { haLanguage: 'pl' });
  await g.card.importFromYaml((await twinFile(t)).replace(/ +language: "en"\n/g, ''));
  assert.deepEqual(g.store.created, [{ ...TWINS[1], language: 'pl' }]);
});
test('a saved entry the user changed is kept and named, also next to a twin', async t => {
  const changed = entry({ slots: { area: 'mine' } });
  const f = setup(t, [TWINS[0], changed]);
  await f.card.importFromYaml(await twinFile(t));
  assert.deepEqual(f.store.created, []);
  assert.match(f.result(), /Entry 2 “one”: kept the saved entry/);
  const g = setup(t, [TWINS[0], changed]);
  assert.match(await g.importHa(HA_TWINS), /it was not changed\): 1\./);
  assert.deepEqual(g.store.created, []);
});

test('the two imports share one lock and grey out both buttons', async t => {
  const card = '- trigger: one\n  language: en\n  intent: A\n';
  const ha = haFile('  A:\n    data:\n      - sentences: [one]\n');
  for (const haFirst of [true, false]) {
    const f = setup(t);
    f.paste(ha);
    const button = (tab, id) => f.show(tab).querySelector(id).disabled;
    const start = [() => f.card.importFromYaml(card), () => f.card._importHaSentencesToEditor()];
    if (haFirst) start.reverse();
    const runs = start.map(run => run());
    assert.equal(button('ha-sentences', '#import-ha-btn'), true);
    assert.equal(button('export', '#import-yaml-btn'), true);
    await Promise.all(runs);
    assert.equal(f.store.created.length, 1);
    assert.equal(f.card.shadowRoot.querySelector('#import-yaml-btn').disabled, false, 'shown again without another render');
    assert.equal(button('ha-sentences', '#import-ha-btn'), false);
  }
});
test('an import that an account change stopped keeps the lock until its last request ends', async t => {
  const f = setup(t);
  f.paste(haFile('  A:\n    data:\n      - sentences: [one]\n'));
  const old = f.card._importHaSentencesToEditor();
  f.card._invalidateSession();
  assert.equal(f.card._importBusy, true);
  assert.equal(f.card._lockImport(), null);
  f.card._unlockImport({});
  assert.equal(f.card._importBusy, true, 'only the owner releases the lock');
  await old;
  assert.equal(f.card._importBusy, false);
});

for (const language of ['en', 'pl']) test(`an entry Home Assistant refuses as invalid or too long says so (${language})`, async t => {
  const f = setup(t, [], { language });
  f.store.fail = () => ({ code: 'invalid_format', message: "a sentence can be at most 2000 characters long. Got 'private'" });
  await f.card.importFromYaml('- trigger: one\n  intent: A\n');
  assert.match(f.result(), language === 'pl' ? /nieprawidłowy albo za długi.*2000 znaków/ : /not valid or is too long.*2000 characters/);
  assert.doesNotMatch(f.result(), /private|could not be confirmed|Nie potwierdzono/);
  assert.deepEqual(plain(f.card._sentenceReportModel().import.failed), [{ row: 1, reason: 'invalid_format' }]);
});

const X = '<img src=x onerror="window.__xss=1">';
const Q = JSON.stringify(X);
for (const language of ['en', 'pl']) test(`HTML in imported text is shown as text (${language})`, async t => {
  const f = setup(t, [entry({ language: X, intent: X, sentences: [X], response: 'mine' })], { language, haLanguage: X });
  f.store.fail = message => message.sentences[0] === `${X}2` ? { code: 'invalid_payload', translation_key: 'invalid_sentence_template', translation_placeholders: { sentence: X } } : null;
  const safe = (root, shown) => {
    assert.equal(root.querySelectorAll('img').length, 0);
    assert.equal(f.dom.window.__xss, undefined);
    for (const text of shown) assert.ok(root.textContent.includes(text), text);
  };
  const row = suffix => `- trigger: ${JSON.stringify(X + suffix)}\n  intent: ${Q}\n`;
  await f.card.importFromYaml(`${row('')}  language: ${Q}\n  ${Q}: 1\n${row('2')}${row('3')}`);
  f.result();
  // Kept, refused and saved entries, the language and the unknown field.
  safe(f.card.shadowRoot, [`„${X}”`, `${X}2`, `${X}3`, `: ${X}.`].map(text => language === 'en' ? text.replace('„', '“') : text));
  await f.card._reloadFromApi({ refreshGroup: true });
  safe(f.show('list'), [X]);
  await f.importHa(`language: ${Q}\n${Q}: 1\nintents:\n  ${Q}:\n    data:\n      - sentences: [${Q}]\nlists:\n  ${Q}:\n    values: [${Q}, {in: ${Q}, out: ${Q}}]\n`);
  safe(f.show('ha-sentences'), [X]);
  assert.ok(f.card.shadowRoot.querySelector('#ha-import-status').textContent.includes(X), 'the unknown field is named');
});

test('counts are worded for one and for more', async t => {
  const row = (phrase, more = '') => `- trigger: ${phrase}\n  language: en\n  intent: A\n${more}`;
  for (const [language, one, more] of [
    ['en', /Saved 0 of 1 entry\. ?Skipped 1: already saved\./, /Saved 0 of 2 entries\. ?Skipped 2: saved entries have the same phrases.*were not changed/],
    ['pl', /Zapisano 0 z 1 wpisu\. ?Pominięto 1, bo jest już zapisany\./, /Zapisano 0 z 2 wpisów\. ?Pominięto 2, bo zapisane wpisy mają te same frazy.*zostały bez zmian/],
  ]) {
    const f = setup(t, [entry(), entry({ sentences: ['two'] })], { language });
    await f.card.importFromYaml(row('one'));
    assert.match(f.result(), one);
    await f.card.importFromYaml(row('one', '  response: x\n') + row('two', '  response: x\n'));
    assert.match(f.result(), more);
  }
});

test('slot names without quotes in the export of 5.4.2 are names', async t => {
  const names = ['on', 'no', 'y', '012', 'null', 'name'];
  const f = setup(t);
  await f.card.importFromYaml(`custom_sentences:\n  - trigger: "one"\n    intents:\n      - intent: A\n        slots:\n${names.map(name => `          ${name}: "v"\n`).join('')}    response: "default"\n`);
  assert.deepEqual(f.store.created, [entry({ slots: Object.fromEntries(names.map(name => [name, 'v'])), response: 'default' })]);
  // Inside a slot value, and in a Home Assistant file, the name still has to be quoted.
  await f.card.importFromYaml('custom_sentences:\n  - trigger: two\n    intent: A\n    slots:\n      a:\n        on: 1\n');
  assert.match(f.result(), /Check line 6\./);
  assert.throws(() => f.paste(haFile('  A:\n    data:\n      - sentences: [x]\n        slots:\n          on: 1\n')));
});

test('spaces around the intent and the language do not make a new entry', async t => {
  const f = setup(t, [entry()]);
  await f.card.importFromYaml('- trigger: one\n  language: " en "\n  intent: "A "\n');
  assert.match(await f.importHa('language: "en "\nintents:\n  "A ":\n    data:\n      - sentences: [one]\n'), /already in the editor/);
  assert.deepEqual(f.store.created, []);
});

test('Save names the reason in the card language for every code the server sends', async t => {
  const codes = { invalid_format: [/up to 1000 phrases/, /do 1000 fraz/], invalid_payload: [/is not valid\. Check/, /jest nieprawidłowy\. Sprawdź/], conflict: [/Reload the list/, /Odśwież listę/], create_failed: [/Nothing was changed/, /Nic nie zmieniono/] };
  for (const [index, language] of ['en', 'pl'].entries()) for (const [code, texts] of Object.entries(codes)) {
    const env = setup(t, [], { language });
    env.store.fail = () => ({ code, message: 'raw server text' });
    const shown = [];
    env.card.showNotification = message => shown.push(message);
    env.show('editor');
    env.card.shadowRoot.querySelector('#trigger-input').value = 'one';
    env.card.shadowRoot.querySelector('#intent-input').value = 'A';
    await env.card._saveSentenceOnce();
    assert.equal(shown.length, 1);
    assert.match(shown[0], texts[index]);
    assert.doesNotMatch(shown[0], /raw server text/);
  }
});
