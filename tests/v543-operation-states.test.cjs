'use strict';
// 5.4.3: every operation of the card against every interruption. The reason is a sentence
// in the card language, never the server's text or a bare number; nothing is saved twice
// or lost without a word; the buttons work again. Synthetic data only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(resolve(__dirname, '..', 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js'), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const wait = (ms = 1) => new Promise(done => setTimeout(done, ms));
const entry = (fields = {}) => ({ language: 'en', intent: 'A', sentences: ['one'], slots: {}, response: '', ...fields });
const RAW = 'raw server text 4711';

// A small Home Assistant: rows with revisions, and faults before or after the write.
async function setup(t, stored = [], { language = 'en' } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  const { window } = dom;
  t.after(() => window.close());
  const logged = [];
  window.console.warn = (...args) => logged.push(args);
  window.scrollTo = () => {};
  window.confirm = () => true;
  window.eval(source);
  const server = { items: [], sent: [], fault: null, serial: 0, gate: null };
  const put = item => { server.serial++; server.items.push({ ...plain(item), id: `id-${server.serial}`, revision: `r${server.serial}` }); };
  stored.forEach(put);
  const connection = { connected: true, addEventListener() {}, removeEventListener() {} };
  const hass = {
    user: { id: 'admin', is_admin: true }, language, locale: { language }, config: { language: 'en' }, connection,
    states: {}, entities: {}, services: {}, themes: {},
    callWS: async message => {
      const { type, ...data } = plain(message);
      const command = type.split('/').pop();
      server.sent.push({ command, ...data });
      await wait();
      if (server.gate && command === server.gate.command) await server.gate.promise;
      const fault = server.fault?.command === command && (!server.fault.match || server.fault.match(data)) ? server.fault : null;
      if (fault && !fault.saved) throw fault.error;
      let result = { ok: true };
      if (command === 'list') result = plain(server.items);
      if (command === 'create') put(data);
      if (command === 'update' || command === 'delete') {
        const index = server.items.findIndex(item => item.id === data.sentence_id);
        if (index < 0) result = { ok: false };
        else if (server.items[index].revision !== data.revision) throw { code: 'conflict', message: RAW };
        else if (command === 'delete') server.items.splice(index, 1);
        else Object.assign(server.items[index], data.patch, { revision: `r${++server.serial}x` });
      }
      if (fault) throw fault.error;
      return result;
    },
  };
  const card = window.document.createElement('ha-sentence-manager');
  const notices = [];
  card.showNotification = (...args) => notices.push(args);
  card.setConfig({ type: 'custom:ha-sentence-manager', default_tab: 'list' });
  window.document.body.append(card);
  card.hass = hass;
  await wait(10);
  const $ = selector => card.shadowRoot.querySelector(selector);
  const tab = name => $(`.tab-btn[data-tab="${name}"]`).click();
  const paste = text => {
    card._haSentences = card._parseCustomSentencesYaml(text);
    card._haSentences._sourceFile = 'x.yaml';
  };
  const count = command => server.sent.filter(item => item.command === command).length;
  const content = () => server.items.map(({ id, revision, ...item }) => item);
  return { card, hass, server, put, notices, logged, $, tab, paste, count, content, window };
}

const list = names => names.map(name => `- trigger: "${name}"\n  language: en\n  intent: A\n`).join('');
const haFile = names => `language: en\nintents:\n  A:\n    data:\n${names.map(name => `      - sentences: [${name}]\n`).join('')}`;
const importText = f => f.card.shadowRoot.querySelector('.sm-import-result')?.textContent ?? '';

// How each operation starts, which command it sends, its button and where the result is shown.
const OPERATIONS = {
  save: { command: 'create', button: '#save-btn', start: async f => {
    f.tab('editor');
    f.$('#trigger-input').value = 'new';
    f.$('#intent-input').value = 'A';
    return f.card.saveSentence();
  } },
  edit: { command: 'update', button: '#save-btn', stored: [entry()], start: async f => {
    if (f.card.editingId === null) f.card.editSentence('id-1');
    f.$('#response-input').value = 'mine';
    return f.card.saveSentence();
  } },
  delete: { command: 'delete', stored: [entry()], start: f => f.card.deleteSentence('id-1') },
  undo: { command: 'create', button: '.sm-undo button', stored: [entry()], start: async f => {
    if (!f.card._sentenceUndo) { await f.card.deleteSentence('id-1'); }
    return f.card.undoSentenceDelete();
  } },
  import: { command: 'create', button: '#import-yaml-btn', text: importText, start: async f => {
    f.tab('export');
    return f.card.importFromYaml(list(['a']));
  } },
  retry: { command: 'create', button: '#retry-import-failed-btn', text: importText, start: async f => {
    f.tab('export');
    if (!f.card._importResult) await f.card.importFromYaml(list(['a']));
    return f.card.retryImportFailed();
  } },
  'import to editor': { command: 'create', button: '#import-ha-btn', start: async f => {
    f.tab('ha-sentences');
    f.paste(haFile(['a']));
    f.card.render();
    return f.card._importHaSentencesToEditor();
  } },
};

const LOST = [/connection to Home Assistant was lost|could not be confirmed/, /Połączenie z Home Assistant zostało przerwane|Nie potwierdzono zapisu/];
const UNKNOWN = [/did not confirm the change|could not be confirmed/, /nie potwierdził zmiany|Nie potwierdzono zapisu/];
const FILE = [/could not read or write the sentence file|could not save the sentence/, /nie mógł odczytać lub zapisać pliku|nie mógł zapisać zdania/];
const FAULTS = {
  unauthorized: [{ code: 'unauthorized', message: 'Unauthorized' }, [/administrator/i, /administrator/i]],
  unknown_command: [{ code: 'unknown_command', message: 'Unknown command.' }, [/integration is not set up/, /nie jest skonfigurowana/]],
  unknown_error: [{ code: 'unknown_error', message: 'Unknown error' }, UNKNOWN],
  invalid_format: [{ code: 'invalid_format', message: RAW }, [/2000 characters/, /2000 znaków/]],
  invalid_payload: [{ code: 'invalid_payload', message: RAW }, [/is not valid/, /jest nieprawidłowy/]],
  conflict: [{ code: 'conflict', message: RAW }, [/changed/, /zmieniło/]],
  file_unreadable: [{ code: 'file_unreadable', translation_key: 'sentence_file_unreadable', translation_placeholders: { file: 'custom_sentences/en/ha_sentence_manager_A.yaml' }, message: RAW },
    [/cannot read the sentence file custom_sentences\/en\/ha_sentence_manager_A\.yaml.*Correct or delete/, /nie może odczytać pliku ze zdaniami custom_sentences\/en\/ha_sentence_manager_A\.yaml.*Popraw ten plik lub usuń/]],
  not_loaded: [{ code: 'not_loaded', translation_key: 'not_loaded', message: RAW }, [/is not loaded/, /nie jest załadowany/]],
  failed: [null, FILE],
  'lost, number': [3, LOST],
  'lost, number as the code': [{ code: 3, message: 'Connection lost' }, LOST],
  'no message': [{}, UNKNOWN],
  'nothing at all': [undefined, UNKNOWN],
  'plain error': [new Error(RAW), UNKNOWN],
};

for (const [name, operation] of Object.entries(OPERATIONS)) for (const [fault, [error, texts]] of Object.entries(FAULTS)) {
  test(`${name}: ${fault}`, async t => {
    for (const [index, language] of ['en', 'pl'].entries()) {
      const f = await setup(t, operation.stored, { language });
      f.server.fault = { command: operation.command, error: fault === 'failed' ? { code: `${operation.command}_failed`, message: RAW } : error };
      await operation.start(f);
      const shown = operation.text ? operation.text(f) : f.notices.at(-1)[0];
      assert.match(shown, texts[index]);
      if (texts === LOST && !operation.text) assert.match(shown, [/reload the sentences in Assist/, /przeładuj zdania w Assist/][index]);
      assert.doesNotMatch(shown, /raw server|4711|Unknown error|Unknown command\.|Connection lost|\[object|undefined|null|: 3\b/);
      assert.doesNotMatch(JSON.stringify(f.logged), /4711/, 'the console gets the code only');
      if (operation.button) {
        const button = f.$(operation.button);
        assert.ok(button, 'the button is there');
        assert.equal(button.disabled, false, 'the button works again');
      }
      assert.equal(f.card._importBusy, false);
      // The cause is gone: the same action works and leaves exactly one entry.
      f.server.fault = null;
      await operation.start(f);
      assert.equal(f.content().length, name === 'delete' ? 0 : 1);
      if (name === 'edit') assert.equal(f.content()[0].response, 'mine');
    }
  });
}

for (const [name, operation] of Object.entries(OPERATIONS)) for (const error of [3, { code: 3 }, { code: 'unknown_error' }]) {
  test(`${name}: the change was saved but the reply got lost (${JSON.stringify(error)}); again is not twice`, async t => {
    const f = await setup(t, operation.stored);
    f.server.fault = { command: operation.command, error, saved: true };
    await operation.start(f);
    assert.doesNotMatch(f.notices.map(notice => notice[0]).join(' '), /Nothing was changed|No sentences were saved/);
    f.server.fault = null;
    await operation.start(f);
    assert.equal(f.content().length, name === 'delete' ? 0 : 1);
    if (name === 'edit') { await operation.start(f); assert.equal(f.content()[0].response, 'mine'); }
    // Assist learns about the change that was saved without a reply.
    const last = command => f.server.sent.findLastIndex(item => item.command === command);
    assert.ok(last('reload') > last(operation.command), 'Assist is reloaded');
  });
}

test('a deliberate second copy can still be saved', async t => {
  const f = await setup(t, [entry({ sentences: ['new'] })]);
  await OPERATIONS.save.start(f);
  assert.equal(f.content().length, 2);
  // The lost request did not arrive: the copy saved before does not count as it.
  f.server.fault = { command: 'create', error: 3 };
  await OPERATIONS.save.start(f);
  f.server.fault = null;
  await OPERATIONS.save.start(f);
  assert.equal(f.content().length, 3);
});

const names = ['a', 'b', 'c', 'd', 'e', 'f'];
const INTERRUPTIONS = {
  offline: f => { f.window.dispatchEvent(new f.window.Event('offline')); f.window.dispatchEvent(new f.window.Event('online')); },
  'command language': f => { f.card.hass = { ...f.hass, config: { language: 'de' } }; },
  connection: f => { f.card.hass = { ...f.hass, connection: { ...f.hass.connection } }; },
  'interface language': f => { f.card.hass = { ...f.hass, language: 'pl' }; },
  role: f => { f.card.hass = { ...f.hass, user: { id: 'admin', is_admin: false } }; f.card.hass = { ...f.hass }; },
  account: f => { f.card.hass = { ...f.hass, user: { id: 'other', is_admin: true } }; },
};
for (const [how, interrupt] of Object.entries(INTERRUPTIONS)) for (const first of ['import', 'import to editor']) {
  test(`${first}, ${how} in the middle and another import at once: no copies and no lost lock`, async t => {
    const f = await setup(t);
    const run = { import: () => f.card.importFromYaml(list(names)), 'import to editor': () => { f.paste(haFile(names)); return f.card._importHaSentencesToEditor(); } };
    const one = run[first]();
    await wait(6);
    interrupt(f);
    assert.equal(f.card._importBusy, true, 'the running import still has the lock');
    await Promise.all([one, run.import(), run['import to editor']()]);
    assert.equal(f.card._importBusy, false);
    let saved = f.content().map(item => item.sentences[0]);
    assert.equal(new Set(saved).size, saved.length, saved.join());
    // Importing again completes it.
    await run.import();
    saved = f.content().map(item => item.sentences[0]);
    assert.deepEqual(saved.sort(), names);
  });
}

for (const how of ['offline', 'command language', 'connection']) for (const [language, text] of [['en', /interrupted. Confirmed as saved: \d of 6/], ['pl', /Import przerwano. Potwierdzono zapis \d z 6/]]) {
  test(`an import stopped by ${how} says how much was saved (${language})`, async t => {
    const f = await setup(t, [], { language });
    const run = f.card.importFromYaml(list(names));
    await wait(6);
    INTERRUPTIONS[how](f);
    await run;
    assert.match(f.notices.at(-1)[0], text);
    assert.equal(Number(/\d/.exec(f.notices.at(-1)[0])[0]), f.content().length);
    assert.equal(f.card.sentences.length, f.content().length, 'the list shows them');
    // Not on another connection: it may be another Home Assistant.
    assert.equal(f.count('reload'), how === 'connection' ? 0 : 1);
    assert.equal(/przeładuj|reload/.test(f.notices.at(-1)[0]), how === 'connection');
  });
}

test('a language change while it runs: the result, the errors and Undo use the new language', async t => {
  const polish = f => { f.card.hass = { ...f.hass, language: 'pl' }; };
  let f = await setup(t);
  f.tab('ha-sentences');
  f.paste(haFile(names));
  let run = f.card._importHaSentencesToEditor();
  await wait(3);
  polish(f);
  await run;
  assert.match(f.notices.at(-1)[0], /^Zaimportowano/);
  f.card.hass = { ...f.hass, language: 'en' };
  assert.match(f.$('#ha-import-status').textContent, /^Imported 6/);

  f = await setup(t, [entry()]);
  await f.card.deleteSentence('id-1');
  polish(f);
  assert.equal(f.$('.sm-undo button').textContent, 'Cofnij');
  run = f.card.undoSentenceDelete();
  f.card.hass = { ...f.hass, language: 'en' };
  await run;
  assert.equal(f.notices.at(-1)[0], 'Sentence restored.');

  f = await setup(t);
  f.server.fault = { command: 'list', error: { code: 'list_failed', message: RAW } };
  await f.card._reloadFromApi();
  await f.card._loadHaSentences();
  polish(f);
  assert.equal(f.card._apiError, 'Home Assistant nie mógł odczytać zapisanych zdań.');
  assert.equal(f.card._haSentencesError, f.card._apiError);
  assert.match(f.$('.sentence-read-error').textContent, /nie mógł odczytać/);
});

const READING = {
  list_failed: [{ code: 'list_failed', message: RAW }, [/could not read the saved sentences/, /nie mógł odczytać/]],
  unauthorized: [{ code: 'unauthorized', message: 'Unauthorized' }, [/restricted access/, /ograniczył dostęp/]],
  unknown_command: FAULTS.unknown_command, not_loaded: FAULTS.not_loaded,
  unknown_error: [{ code: 'unknown_error', message: 'Unknown error' }, [/reported an error/, /zgłosił błąd/]],
  number: [3, [/no connection to Home Assistant/, /Brak połączenia/]],
  'number as the code': [{ code: 3, message: 'Connection lost' }, [/no connection to Home Assistant/, /Brak połączenia/]],
  nothing: [undefined, [/reported an error/, /zgłosił błąd/]],
};
for (const [name, [error, texts]] of Object.entries(READING)) test(`reading the list and the HA tab: ${name}`, async t => {
  for (const [index, language] of ['en', 'pl'].entries()) {
    const f = await setup(t, [entry()], { language });
    f.server.fault = { command: 'list', error };
    for (const read of ['_loadHaSentences', '_reloadFromApi']) {
      await f.card[read]();
      for (const shown of [f.card._apiError, f.$('.sentence-read-error').textContent, ...(read === '_loadHaSentences' ? [f.card._haSentencesError] : [])]) {
        assert.match(shown, texts[index]);
        assert.doesNotMatch(shown, /4711|Unknown error|Unknown command\.|Connection lost|: 3\b|undefined|saved, so check/);
      }
    }
    // An import that cannot read the list saves nothing and says why.
    f.paste(haFile(['x']));
    await f.card._importHaSentencesToEditor();
    await f.card.importFromYaml(list(['y']));
    assert.equal(f.count('create'), 0);
    if (['unknown_command', 'not_loaded'].includes(name)) {
      assert.match(f.notices.at(-1)[0], texts[index]);
      f.tab('export');
      assert.match(importText(f), texts[index]);
    }
    f.server.fault = null;
    await f.card._loadHaSentences();
    assert.equal(f.card._apiError, null);
    assert.equal(f.card._haSentencesError, null);
  }
});

// ---- an entry changed elsewhere while it is open for editing
const OPEN = entry({ sentences: ['one', 'two'], slots: { a: '1', b: '2' }, response: 'old' });
const MINE = {
  sentences: f => { f.$('#trigger-input').value = 'mine'; },
  slots: f => { f.$('.slot-input').value = 'mine'; },
  response: f => { f.$('#response-input').value = 'mine'; },
};
const MINE_SAVED = { sentences: ['mine', 'two'], slots: { a: 'mine', b: '2' }, response: 'mine' };
const THEIRS = { sentences: ['one', 'theirs'], slots: { a: '1', b: 'theirs' }, response: 'theirs' };
for (const mine of Object.keys(MINE)) for (const theirs of Object.keys(THEIRS)) for (const refreshed of [true, false]) {
  test(`edit ${mine} while ${theirs} changes elsewhere, ${refreshed ? 'seen' : 'not seen'} by a refresh`, async t => {
    const f = await setup(t, [OPEN]);
    f.card.editSentence('id-1');
    MINE[mine](f);
    Object.assign(f.server.items[0], plain({ [theirs]: THEIRS[theirs] }), { revision: 'other' });
    const before = f.content()[0];
    if (refreshed) await f.card._reloadFromApi({ preserveDrafts: true, background: true });
    await f.card.saveSentence();
    if (!refreshed) {
      // The first try finds out; the draft stays and the second one decides.
      assert.match(f.notices.at(-1)[0], /changed in the meantime/);
      assert.deepEqual(f.content()[0], before);
      await f.card.saveSentence();
    }
    if (mine === theirs) {
      assert.match(f.notices.at(-1)[0], /same field.*Nothing was overwritten/);
      assert.deepEqual(f.content()[0], before);
      assert.equal(f.card.editingId, 'id-1', 'the draft stays');
    } else {
      assert.deepEqual(f.content()[0], { ...before, [mine]: MINE_SAVED[mine] });
      assert.deepEqual(Object.keys(f.server.sent.findLast(item => item.command === 'update').patch), [mine]);
      assert.equal(f.card.editingId, null);
    }
  });
}

test('the same new value in both places is not a conflict', async t => {
  const f = await setup(t, [OPEN]);
  f.card.editSentence('id-1');
  MINE.response(f);
  Object.assign(f.server.items[0], { response: 'mine', revision: 'other' });
  await f.card._reloadFromApi({ preserveDrafts: true, background: true });
  await f.card.saveSentence();
  assert.match(f.notices.at(-1)[0], /^Sentence saved/);
});

test('a draft typed while the save runs is compared with what was saved', async t => {
  const f = await setup(t, [OPEN]);
  f.card.editSentence('id-1');
  MINE.response(f);
  MINE.slots(f);
  const run = f.card.saveSentence();
  f.$('#response-input').value = 'later';
  await run;
  assert.equal(f.card.editingId, 'id-1');
  await f.card.saveSentence();
  assert.deepEqual(f.content()[0], { ...OPEN, slots: MINE_SAVED.slots, response: 'later' });
  assert.deepEqual(Object.keys(f.server.sent.findLast(item => item.command === 'update').patch), ['response']);
});

for (const [index, language] of ['en', 'pl'].entries()) test(`an entry deleted elsewhere and an edited intent are explained (${language})`, async t => {
  const f = await setup(t, [OPEN], { language });
  f.card.editSentence('id-1');
  f.$('#intent-input').value = 'Other';
  await f.card.saveSentence();
  assert.match(f.notices.at(-1)[0], [/intent of a saved entry cannot be changed/, /Intentu zapisanego wpisu nie można zmienić/][index]);
  assert.equal(f.count('update'), 0);
  f.$('#intent-input').value = 'A';
  MINE.response(f);
  f.server.items.length = 0;
  await f.card.saveSentence();
  assert.match(f.notices.at(-1)[0], [/no longer on the list/, /nie ma już na liście/][index]);
  await f.card._reloadFromApi({ preserveDrafts: true, background: true });
  await f.card.saveSentence();
  assert.match(f.notices.at(-1)[0], [/no longer on the list/, /nie ma już na liście/][index]);
  f.card.sentences = [{ id: 'id-1', revision: 'r1', trigger: 'one' }];
  await f.card.deleteSentence('id-1');
  assert.match(f.notices.at(-1)[0], [/no longer on the list/, /nie ma już na liście/][index]);
  assert.equal(f.card.sentences.length, 0, 'the row is gone from the screen');
});

test('a lost connection or another tab does not empty an open entry', async t => {
  const f = await setup(t, [OPEN]);
  f.tab('editor');
  f.card.editSentence('id-1');
  MINE.response(f);
  f.tab('editor');
  assert.equal(f.$('#response-input').value, 'old', 'read again');
  MINE.response(f);
  INTERRUPTIONS.offline(f);
  assert.equal(f.$('#response-input').value, 'mine');
  f.card.panel = { title: 'Sentence Manager' };
  f.card.narrow = true;
  assert.ok(f.$('#response-input'));
  assert.equal(f.$('#response-input').value, 'mine', 'also when the phone toolbar appears');
  f.tab('list');
  f.tab('editor');
  assert.equal(f.$('#trigger-input').value, 'one');
  assert.equal(f.card.shadowRoot.querySelectorAll('.slot-input').length, 2);
  MINE.sentences(f);
  await f.card.saveSentence();
  assert.deepEqual(f.content()[0], { ...OPEN, sentences: MINE_SAVED.sentences });
});

test('a sentence typed in the editor survives the end of an import', async t => {
  const f = await setup(t);
  f.tab('export');
  f.server.fault = { command: 'list', error: 3 };
  const run = f.card.importFromYaml(list(names));
  f.tab('editor');
  f.$('#trigger-input').value = 'typed';
  await run;
  assert.equal(f.$('#trigger-input').value, 'typed');
});

test('Save stays disabled when the card is drawn again while it saves', async t => {
  const f = await setup(t);
  let release;
  f.server.gate = { command: 'create', promise: new Promise(done => { release = done; }) };
  const run = OPERATIONS.save.start(f);
  await wait(3);
  f.card.hass = { ...f.hass, language: 'pl' };
  assert.equal(f.$('#save-btn').disabled, true);
  release();
  await run;
  assert.equal(f.$('#save-btn').disabled, false);
  assert.equal(f.content().length, 1);
});

test('Undo does not run out while its request is on the way, and can be tried again', async t => {
  const f = await setup(t, [entry()]);
  const timers = new Map();
  const { setTimeout: set, clearTimeout: clear } = f.window;
  f.window.setTimeout = (run, ms, ...rest) => { const id = set(run, ms, ...rest); if (ms === 30000) timers.set(id, run); return id; };
  f.window.clearTimeout = id => { timers.delete(id); clear(id); };
  await f.card.deleteSentence('id-1');
  assert.equal(timers.size, 1);
  f.server.fault = { command: 'create', error: 3 };
  const run = f.card.undoSentenceDelete();
  assert.equal(timers.size, 0);
  await run;
  assert.equal(timers.size, 1, 'another 30 seconds');
  assert.equal(f.$('.sm-undo button').disabled, false);
  f.server.fault = null;
  await f.card.undoSentenceDelete();
  assert.equal(f.content().length, 1);
  assert.equal(timers.size, 0);
});
