'use strict';
// 5.4.3: export and import keep every field of every entry; a repeated import
// adds nothing and never changes a saved entry. Synthetic data only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const { parse: parseYaml } = require('yaml');

const source = readFileSync(resolve(__dirname, '..', 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));

// A stand-in for the integration: slots are shown as text, other types in slot_values.
function setup(t, stored = [], { language = 'en', haLanguage = 'pl' } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  t.after(() => dom.window.close());
  dom.window.console.warn = () => {};
  dom.window.eval(source);
  const card = dom.window.document.createElement('ha-sentence-manager');
  const calls = { create: [], reload: 0, list: 0 };
  const store = { items: [], fail: () => null, listError: null };
  let id = 0;
  const add = entry => {
    const slots = entry.slots || {};
    const item = { id: `id-${++id}`, revision: 'r', response: '', ...entry,
      slots: Object.fromEntries(Object.entries(slots).map(([key, value]) => [key, typeof value === 'string' ? value : `text ${JSON.stringify(value)}`])) };
    if (Object.values(slots).some(value => typeof value !== 'string')) item.slot_values = slots;
    store.items.push(item);
  };
  stored.forEach(add);
  card._hass = {
    user: { id: 'admin', is_admin: true }, config: { language: haLanguage },
    callWS: async ({ type, ...message }) => {
      message = plain(message);
      if (type.endsWith('/list')) { calls.list++; if (store.listError) throw store.listError; return plain(store.items); }
      if (type.endsWith('/reload')) { calls.reload++; return { ok: true }; }
      if (type.endsWith('/create')) {
        calls.create.push(message);
        const error = store.fail(message);
        if (error) throw error;
        add(message);
        return { id: 'x' };
      }
      throw new Error(`unexpected ${type}`);
    },
  };
  card._lang = language;
  card.currentTab = 'export';
  const notices = [];
  card.showNotification = (...args) => notices.push(args);
  const content = () => store.items.map(({ language, intent, sentences, slots, slot_values, response }) => plain({ language, intent, sentences, slots: slot_values || slots, response }));
  const result = () => {
    const div = dom.window.document.createElement('div');
    div.innerHTML = card._renderImportResult();
    return div.textContent.replace(/\s+/g, ' ');
  };
  return { card, store, calls, notices, content, result, load: () => card._reloadFromApi({ refreshGroup: true }) };
}
const entry = (fields = {}) => ({ language: 'en', intent: 'Synthetic', sentences: ['synthetic one'], slots: {}, response: '', ...fields });

const HARD = [
  entry({ sentences: ['good night [house]', 'time for bed'], response: 'default' }),
  entry({ language: 'pl', intent: 'HassTurnOn', sentences: ['włącz lampę', 'zapal [tę] lampę'], slots: { name: 'Lampa: salon', domain: 'light' } }),
  entry({ language: 'de-CH', sentences: ['say "hi": now # not a comment', "it's 'quoted' \\ back\\nslash", '- dash', '{area} [an|aus]', ' leading and trailing '] }),
  entry({ intent: 'Emoji', sentences: ['👩‍👩‍👧 lamp 💡', 'zażółć\u00a0gęślą \u2028 \u0085 \u007f'], response: 'line one\nline two\n\n  indented: # four\n' }),
  entry({ intent: 'Typed', sentences: ['typed'], slots: { number: 50, float: 1.5, tiny: 1e-7, small: -2.5e-9, large: 2.5e20, huge: 1e+30, yes: true, nothing: null, text: '50', word: 'yes', empty: '',
    list: ['light', 'switch', 3], nested: { a: { b: ['x: y', '# z', { c: false }] }, 'odd key: "#"': '}' }, 'slot key: #1': 'v' } }),
  entry({ intent: '123', sentences: ['numeric intent'] }),
  // The same phrase twice with other slots is allowed and stays two entries.
  entry({ intent: 'Twice', sentences: ['twice'], slots: { area: 'a' } }),
  entry({ intent: 'Twice', sentences: ['twice'], slots: { area: 'b' } }),
];

test('export and import into an empty installation returns every field of every entry', async t => {
  const from = setup(t, HARD);
  await from.load();
  const yaml = from.card.exportAsYaml();
  const to = setup(t);
  await to.card.importFromYaml(yaml);
  assert.deepEqual(to.content(), plain(HARD));
  assert.equal(to.card._importResult.status, 'success');
  await to.load();
  assert.equal(to.card.exportAsYaml(), yaml, 'a second export is identical');
});

test('the export is valid YAML for other readers too', async t => {
  const f = setup(t, HARD);
  await f.load();
  const rows = parseYaml(f.card.exportAsYaml()).custom_sentences;
  assert.deepEqual(rows.map(row => ({ language: row.language, intent: row.intents[0].intent, sentences: row.sentences || [row.trigger],
    slots: row.intents[0].slots || {}, response: row.response || '' })), plain(HARD));
});

for (const language of ['en', 'pl']) test(`importing the same file again adds nothing and says so (${language})`, async t => {
  const f = setup(t, HARD, { language });
  await f.load();
  await f.card.importFromYaml(f.card.exportAsYaml());
  assert.deepEqual(f.calls.create, []);
  assert.equal(f.calls.reload, 0, 'nothing changed, nothing to reload');
  assert.equal(f.card._importResult.status, 'success');
  assert.match(f.result(), language === 'pl' ? /Zapisano 0 z 8 wpisów\. ?Pominięto 8, bo są już zapisane\./ : /Saved 0 of 8 entries\. ?Skipped 8: already saved\./);
  const report = f.card._sentenceReportModel().import;
  assert.deepEqual([report.status, report.attempted, report.created, report.skipped_same, report.skipped_different], ['success', 8, 0, 8, 0]);
});

for (const language of ['en', 'pl']) test(`an entry the user changed is left alone and named (${language})`, async t => {
  const f = setup(t, [entry({ sentences: ['one', 'two'], response: 'exported' })], { language });
  await f.load();
  const yaml = f.card.exportAsYaml();
  f.store.items[0].response = 'my own answer';
  await f.card.importFromYaml(`${yaml}  - trigger: "brand new"\n    language: "en"\n    intents:\n      - intent: Synthetic\n`);
  assert.deepEqual(f.content().map(item => [item.sentences, item.response]), [[['one', 'two'], 'my own answer'], [['brand new'], '']]);
  assert.equal(f.card._importResult.status, 'partial');
  assert.match(f.result(), language === 'pl'
    ? /Zapisano 1 z 2 wpisów\. ?Pominięto 1, bo zapisany wpis ma tę samą frazę.*został bez zmian.*Wpis 1 „one”: zostawiono zapisany wpis/
    : /Saved 1 of 2 entries\. ?Skipped 1: a saved entry has the same phrase.*was not changed.*Entry 1 “one”: kept the saved entry/);
});

// Written by 5.4.2 and earlier: only the first phrase, no language, plain intent.
const OLD = 'custom_sentences:\n  - trigger: "good night [house]"\n    intents:\n      - intent: HtkGoodNight\n        slots:\n          area: "living:room # 1"\n    response: "default"\n';

test('the export of older versions still imports, and names the language used', async t => {
  const f = setup(t);
  await f.card.importFromYaml(OLD);
  assert.deepEqual(f.content(), [entry({ language: 'pl', intent: 'HtkGoodNight', sentences: ['good night [house]'], slots: { area: 'living:room # 1' }, response: 'default' })]);
  assert.match(f.result(), /Entries without a language were saved as: pl\./);
});

test('an older export of an entry that is still saved adds no copy in another language', async t => {
  const f = setup(t, [entry({ intent: 'HtkGoodNight', sentences: ['good night [house]', 'time for bed'], slots: { area: 'living:room # 1' }, response: 'default' })]);
  await f.card.importFromYaml(OLD);
  assert.deepEqual(f.calls.create, []);
  assert.match(f.result(), /Skipped 1: already saved\./);
});

for (const language of ['en', 'pl']) test(`a failure halfway shows what was saved and what was not (${language})`, async t => {
  const f = setup(t, [], { language });
  f.store.fail = message => message.sentences[0] === 'second' ? Object.assign(new Error('x'), { code: 'create_failed' }) : null;
  const rows = ['first', 'second', 'third'].map(phrase => `- trigger: "${phrase}"\n  language: "en"\n  intent: Synthetic\n`).join('');
  await f.card.importFromYaml(rows);
  assert.equal(f.card._importResult.status, 'partial');
  assert.match(f.result(), language === 'pl'
    ? /Zapisano 2 z 3 wpisów\. ?Nie zapisano 1: ?Wpis 2 „second”: .*Zapisane w tym imporcie: ?Wpis 1 „first” ?Wpis 3 „third”/
    : /Saved 2 of 3 entries\. ?Not saved 1: ?Entry 2 “second”: .*Saved in this import: ?Entry 1 “first” ?Entry 3 “third”/);
  f.store.fail = () => null;
  await f.card.retryImportFailed();
  assert.deepEqual(f.content().map(item => item.sentences[0]), ['first', 'third', 'second']);
  assert.equal(f.card._importResult.status, 'success');
});

for (const language of ['en', 'pl']) test(`a refused phrase is named, and a kept entry is not listed as not saved (${language})`, async t => {
  const f = setup(t, [entry({ response: 'mine' })], { language });
  f.store.fail = message => message.sentences.includes('good (night') ? { code: 'invalid_payload', translation_key: 'invalid_sentence_template', translation_placeholders: { sentence: 'good (night' } } : null;
  await f.card.importFromYaml('- sentences: [fine, "good (night"]\n  language: en\n  intent: Synthetic\n- trigger: synthetic one\n  language: en\n  intent: Synthetic\n');
  assert.match(f.result(), language === 'pl'
    ? /Wpis 2 „synthetic one”: zostawiono zapisany wpis ?Nie zapisano 1: ?Wpis 1 „fine”: „good \(night” nie jest poprawnym szablonem/
    : /Entry 2 “synthetic one”: kept the saved entry ?Not saved 1: ?Entry 1 “fine”: “good \(night” is not a valid Assist sentence template/);
  assert.doesNotMatch(JSON.stringify(f.card._sentenceReportModel()), /good \(night|fine/, 'the report holds no sentences');
});

test('nothing is written while the saved entries cannot be read; a retry then compares first', async t => {
  const f = setup(t, [entry()]);
  f.store.listError = Object.assign(new Error('x'), { code: 'not_loaded' });
  await f.card.importFromYaml('- trigger: "synthetic one"\n  language: en\n  intent: Synthetic\n');
  assert.deepEqual(f.calls.create, []);
  assert.match(f.result(), /Not saved 1:.*Sentence Manager is not loaded\./);
  f.store.listError = null;
  await f.card.retryImportFailed();
  assert.deepEqual(f.calls.create, []);
  assert.match(f.result(), /Skipped 1: already saved\./);
});

test('YAML that cannot be read exactly stops with the line and writes nothing', async t => {
  for (const [yaml, line] of [
    ['- trigger: "one"\n  intent: "broken\n', 2],
    ['- trigger: one\n  intent: A\n- trigger: *alias\n', 3],
    ['- trigger: one\n  intent: A\n  intent: B\n', 3],
    ['custom_sentences: [broken\n', 1],
    ['- trigger: one\n     intent: A\n', 2],
    ['- trigger: "bad \\q escape"\n', 1],
  ]) {
    const f = setup(t);
    await f.card.importFromYaml(yaml);
    assert.deepEqual(f.calls.create, [], yaml);
    assert.equal(f.card._importResult.status, 'error', yaml);
    assert.match(f.result(), new RegExp(`Check line ${line}\\. Nothing was saved\\.`), yaml);
  }
});

test('YAML rewritten by another tool: folded, block and plain styles, unknown fields', async t => {
  const f = setup(t);
  await f.card.importFromYaml(`# comment
custom_sentences:
- sentences:
  - turn on the light   # comment
  - 'it''s time
    for bed'
  - [turn|switch] on {area}
  - [on|off]
  - "emoji \\U0001F4A1"
  - {area} lights
  language: en
  intent: Synthetic
  slots: {name: Lamp a:b, level: 50, enabled: yes}
  requires_context: {area: x}
  response: |-
    one: 1
      two # 2

    three
- trigger: >
    folded
    text
  intent: Synthetic
  response: a very long plain
    answer that continues
`);
  assert.deepEqual(f.content(), [
    entry({ sentences: ['turn on the light', "it's time for bed", '[turn|switch] on {area}', '[on|off]', 'emoji 💡', '{area} lights'],
      slots: { name: 'Lamp a:b', level: 50, enabled: true }, response: 'one: 1\n  two # 2\n\nthree' }),
    entry({ language: 'pl', sentences: ['folded text\n'], response: 'a very long plain answer that continues' }),
  ]);
  assert.match(f.result(), /does not save these fields: requires_context\./);
});

test('styles PyYAML writes: long lists folded inside brackets, non-breaking spaces, escaped breaks', async t => {
  const f = setup(t);
  await f.card.importFromYaml(`custom_sentences:
- sentences: [turn on the light
      in the kitchen, 'say

      now', "tab\\t
      end"]
  intent: Synthetic
  slots: {# comment
    name: Lamp}
  response: \u00a0ok\u00a0
`);
  assert.deepEqual(f.content(), [entry({ language: 'pl', sentences: ['turn on the light in the kitchen', 'say\nnow', 'tab\t end'], slots: { name: 'Lamp' }, response: '\u00a0ok\u00a0' })]);
});

test('an entry with the wrong shape is reported, the others are saved', async t => {
  const f = setup(t);
  await f.card.importFromYaml('- trigger: ok\n  intent: A\n- just text\n- trigger: x\n  intents:\n    - intent: A\n    - intent: B\n- intent: no phrase\n- trigger: y\n  slots: text\n');
  assert.deepEqual(f.content().map(item => item.sentences), [['ok']]);
  assert.deepEqual(plain(f.card._importResult.failed.map(row => [row.row, row.code])), [[2, 'invalid_payload'], [3, 'invalid_payload'], [4, 'invalid_payload'], [5, 'invalid_payload']]);
});

test('Import to editor from the saved entries adds nothing', async t => {
  const f = setup(t, HARD);
  await f.load();
  await f.card._importHaSentencesToEditor();
  assert.deepEqual(f.calls.create, []);
  assert.deepEqual(f.notices.at(-1), ['All sentences are already in the editor. Nothing was added.', 'info']);
});

const HA_FILE = `language: "en"
intents:
  HassTurnOn:
    data:
      - sentences:
          - "switch on {area}"
          - "lights on in {area}"
        slots:
          domain: "light"
          level: 50
        response: "ok"
      - sentences: ["second entry"]
  Good_Night-2:
    data:
      - sentences:
          - "good night"
lists:
  area:
    values:
      - in: "kitchen"
        out: "Kitchen"
      - "garden"
`;
test('Import to editor from a pasted Home Assistant file keeps entries whole and in their language', async t => {
  const f = setup(t, [entry({ intent: 'Good_Night-2', sentences: ['good night'], response: 'mine' })]);
  f.card._haSentences = f.card._parseCustomSentencesYaml(HA_FILE);
  assert.deepEqual(plain(f.card._haSentences.lists), { area: [{ in: 'kitchen', out: 'Kitchen' }, { value: 'garden' }] });
  assert.deepEqual(plain(f.card._haSentences.intents.HassTurnOn), ['switch on {area}', 'lights on in {area}', 'second entry']);
  f.card._haSentences._sourceFile = 'x.yaml';
  await Promise.all([f.card._importHaSentencesToEditor(), f.card._importHaSentencesToEditor()]);
  const expected = [
    entry({ intent: 'Good_Night-2', sentences: ['good night'], response: 'mine' }),
    entry({ intent: 'HassTurnOn', sentences: ['switch on {area}', 'lights on in {area}'], slots: { domain: 'light', level: 50 }, response: 'ok' }),
    entry({ intent: 'HassTurnOn', sentences: ['second entry'] }),
  ];
  assert.deepEqual(f.content(), expected);
  assert.match(f.notices.at(-1)[0], /^Imported 3 sentences from HA\..*it was not changed\): 1\. .*does not save these parts of the file: lists\.$/);
  assert.match(f.card._renderHaSentencesTab(), /id="ha-import-status">Imported 3 sentences/, 'the result stays on the card');
  await f.card._importHaSentencesToEditor();
  assert.deepEqual(f.content(), expected, 'a second click adds nothing');
});

test('Undo after a deletion restores all phrases and typed slots', async t => {
  const f = setup(t, [HARD[4]]);
  await f.load();
  f.card.shadowRoot.ownerDocument.defaultView.confirm = () => true;
  f.card._apiDelete = async () => { f.store.items = []; return { ok: true }; };
  await f.card.deleteSentence(f.card.sentences[0].id);
  await f.card.undoSentenceDelete();
  assert.deepEqual(f.content(), [plain(HARD[4])]);
});
