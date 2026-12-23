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
  const server = { items: [], sent: [], fault: null, serial: 0, gate: null, undo: true, kept: true };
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
      if (command === 'create') {
        const { undo_of, ...fields } = data;
        put(fields);
        result = { id: `id-${server.serial}`, ...(undo_of ? { restored: server.kept } : {}) };
      }
      if (command === 'update' || command === 'delete') {
        const index = server.items.findIndex(item => item.id === data.sentence_id);
        if (index < 0) result = { ok: false };
        else if (server.items[index].revision !== data.revision) throw { code: 'conflict', message: RAW };
        else if (command === 'delete') { server.items.splice(index, 1); if (server.undo) result = { ok: true, undo: true }; }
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
    [/cannot read the sentence file custom_sentences\/en\/ha_sentence_manager_A\.yaml.*permissions of this file.*Deleting the file also deletes its sentences/, /nie może odczytać pliku ze zdaniami custom_sentences\/en\/ha_sentence_manager_A\.yaml.*Sprawdź uprawnienia do tego pliku.*Usunięcie pliku usuwa też jego zdania/]],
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
    // The third entry waits for its reply while the interruption happens, however fast the machine is.
    let release, writes = 0;
    f.server.gate = { command: 'create' };
    Object.defineProperty(f.server.gate, 'promise', { get: () => ++writes < 3 ? null : new Promise(done => { release = done; }) });
    const run = f.card.importFromYaml(list(names));
    while (!release) await wait(2);
    INTERRUPTIONS[how](f);
    f.server.gate = null;
    release();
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
  assert.match(f.notices.at(-1)[0], [/no longer on the list.*To keep your text, copy it/, /nie ma już na liście.*Aby zachować swoją treść, skopiuj ją/][index]);
  await f.card._reloadFromApi({ preserveDrafts: true, background: true });
  await f.card.saveSentence();
  assert.match(f.notices.at(-1)[0], [/no longer on the list/, /nie ma już na liście/][index]);
  f.card.sentences = [{ id: 'id-1', revision: 'r1', trigger: 'one' }];
  await f.card.deleteSentence('id-1');
  assert.match(f.notices.at(-1)[0], [/no longer on the list/, /nie ma już na liście/][index]);
  assert.equal(f.card.sentences.length, 0, 'the row is gone from the screen');
});

test('a lost connection or the phone toolbar does not empty an open entry', async t => {
  const f = await setup(t, [OPEN]);
  f.card.editSentence('id-1');
  MINE.response(f);
  INTERRUPTIONS.offline(f);
  assert.equal(f.$('#response-input').value, 'mine');
  f.card.panel = { title: 'Sentence Manager' };
  f.card.narrow = true;
  assert.equal(f.$('#response-input').value, 'mine');
});

// ---- an unsaved draft: kind of draft × event
const form = f => ({ editing: f.card.editingId, trigger: f.$('#trigger-input').value, intent: f.$('#intent-input').value,
  response: f.$('#response-input').value, slots: [...f.card.shadowRoot.querySelectorAll('.slot-input')].map(input => [input.dataset.slotName, input.value]) });
const EMPTY = { editing: null, trigger: '', intent: '', response: '', slots: [] };
const DRAFTS = {
  new: { open: f => {
    f.tab('editor');
    f.window.prompt = () => 'room';
    f.$('#add-slot-btn').click();
    f.$('#trigger-input').value = 'draft';
    f.$('#intent-input').value = 'A';
    f.$('#response-input').value = 'r';
    f.$('.slot-input').value = 'area';
  }, form: { editing: null, trigger: 'draft', intent: 'A', response: 'r', slots: [['room', 'area']] } },
  edit: { open: f => { f.card.editSentence('id-1'); MINE.response(f); f.card.shadowRoot.querySelectorAll('.remove-slot-btn')[1].click(); },
    form: { editing: 'id-1', trigger: 'one', intent: 'A', response: 'mine', slots: [['a', '1']] } },
  empty: { open: f => f.tab('editor'), form: EMPTY },
};
const OTHER = entry({ sentences: ['other'], response: 'x' });
const refresh = f => f.card._reloadFromApi({ preserveDrafts: true, background: true });
// Each runs with the Editor open and with another tab open.
const KEEPS = {
  'nothing else': () => {},
  'a refresh of the list': async f => { f.put(entry({ sentences: ['later'] })); await refresh(f); },
  'a change of this entry elsewhere': async f => { Object.assign(f.server.items[0], { slots: { a: 'theirs', b: '2' }, revision: 'other' }); await refresh(f); },
  'a deletion elsewhere': async f => { f.server.items.shift(); await refresh(f); },
  'an import': f => f.card.importFromYaml(list(names)),
  'another interface language': f => { f.card.hass = { ...f.hass, language: 'pl' }; },
  'a lost connection': f => INTERRUPTIONS.offline(f),
  'a click on the same tab': f => f.$('.tab-btn.active').click(),
};
for (const [kind, draft] of Object.entries(DRAFTS)) for (const [event, run] of Object.entries(KEEPS)) for (const away of [false, true]) {
  test(`the ${kind} draft stays: ${event}, ${away ? 'another tab open' : 'Editor open'}`, async t => {
    const f = await setup(t, [OPEN, OTHER]);
    draft.open(f);
    if (away) f.tab('list');
    await run(f);
    if (away) f.tab('editor');
    assert.deepEqual(form(f), draft.form);
    if (event === 'another interface language' && kind !== 'empty') assert.equal(f.$('.remove-slot-btn').textContent, 'Usuń');
  });
}

for (const away of [false, true]) for (const [kind, draft] of Object.entries(DRAFTS)) {
  const where = away ? 'another tab opened meanwhile' : 'Editor open';
  test(`the ${kind} draft and saving: gone after success, kept after a failure (${where})`, async t => {
    const f = await setup(t, [OPEN, OTHER]);
    draft.open(f);
    if (away) { f.tab('list'); f.tab('editor'); }
    if (kind === 'empty') {
      await f.card.saveSentence();
      assert.match(f.notices.at(-1)[0], /are required/);
      assert.equal(f.count('create'), 0);
      return;
    }
    const command = kind === 'new' ? 'create' : 'update';
    const save = async () => {
      const run = f.card.saveSentence();
      if (away) f.tab('list');
      await run;
      if (away) f.tab('editor');
    };
    f.server.fault = { command, error: { code: `${command}_failed`, message: RAW } };
    await save();
    assert.deepEqual(form(f), draft.form);
    f.server.fault = null;
    await save();
    assert.deepEqual(form(f), EMPTY);
    assert.deepEqual(kind === 'new' ? f.content()[2] : f.content()[0], kind === 'new'
      ? entry({ sentences: ['draft'], slots: { room: 'area' }, response: 'r' }) : { ...OPEN, slots: { a: '1' }, response: 'mine' });
    assert.equal(f.content().length, kind === 'new' ? 3 : 2);
  });

  test(`the ${kind} draft ends with Clear, New and another entry (${where})`, async t => {
    const ends = {
      clear: f => f.$('#clear-btn').click(),
      new: f => f.$('#new-sentence-btn').click(),
    };
    for (const end of Object.values(ends)) {
      const f = await setup(t, [OPEN, OTHER]);
      draft.open(f);
      if (away) { f.tab('list'); f.tab('editor'); }
      end(f);
      assert.deepEqual(form(f), EMPTY);
      f.tab('list');
      f.tab('editor');
      assert.deepEqual(form(f), EMPTY);
    }
    const f = await setup(t, [OPEN, OTHER]);
    draft.open(f);
    if (away) f.tab('list');
    f.card.editSentence('id-2');
    const other = { editing: 'id-2', trigger: 'other', intent: 'A', response: 'x', slots: [] };
    assert.deepEqual(form(f), other);
    f.tab('list');
    f.tab('editor');
    assert.deepEqual(form(f), other);
  });

  for (const [change, user] of Object.entries({ account: { id: 'other', is_admin: true }, role: { id: 'admin', is_admin: false } })) {
    test(`the ${kind} draft is gone after another ${change} (${where})`, async t => {
      const f = await setup(t, [OPEN, OTHER]);
      draft.open(f);
      if (away) f.tab('list');
      f.card.hass = { ...f.hass, user };
      await wait(5);
      assert.doesNotMatch(f.card.shadowRoot.innerHTML, /draft/);
      f.card.hass = { ...f.hass, user: { ...user, is_admin: true } };
      await wait(5);
      f.tab('editor');
      assert.deepEqual(form(f), EMPTY);
      // The new session keeps its own draft.
      f.$('#trigger-input').value = 'second';
      f.tab('list');
      f.tab('editor');
      assert.equal(f.$('#trigger-input').value, 'second');
    });
  }
}

test('opening the same entry again keeps its draft; after a conflict it shows the current value', async t => {
  const f = await setup(t, [OPEN]);
  DRAFTS.edit.open(f);
  f.tab('list');
  f.card.editSentence('id-1');
  assert.deepEqual(form(f), DRAFTS.edit.form);
  Object.assign(f.server.items[0], { response: 'theirs', revision: 'other' });
  await refresh(f);
  await f.card.saveSentence();
  assert.match(f.notices.at(-1)[0], /Open the entry again/);
  f.tab('list');
  f.card.editSentence('id-1');
  assert.deepEqual(form(f), { ...DRAFTS.edit.form, response: 'theirs', slots: [['a', '1'], ['b', '2']] });
});

test('a card configured without the Editor drops the draft', async t => {
  const f = await setup(t, [OPEN]);
  DRAFTS.edit.open(f);
  f.card.setConfig({ type: 'custom:ha-sentence-manager', tabs: ['list'] });
  f.card.setConfig({ type: 'custom:ha-sentence-manager', tabs: ['list', 'editor'] });
  f.tab('editor');
  assert.deepEqual(form(f), EMPTY);
});

// ---- leaving the dashboard, or another session, while an import runs
for (const first of ['import', 'import to editor']) for (const [language, text] of [['en', /interrupted\. Confirmed as saved: (\d) of 6\. Import again/], ['pl', /Import przerwano\. Potwierdzono zapis (\d) z 6\. Zaimportuj ponownie/]])
  for (const back of ['before', 'after']) test(`${first}: the dashboard left and opened again ${back} the last reply (${language})`, async t => {
    const f = await setup(t, [], { language });
    f.tab(first === 'import' ? 'export' : 'ha-sentences');
    let release;
    f.server.gate = { command: 'create', promise: null };
    let writes = 0;
    Object.defineProperty(f.server.gate, 'promise', { get: () => ++writes < 3 ? null : new Promise(done => { release = done; }) });
    if (first !== 'import') f.paste(haFile(names));
    const run = first === 'import' ? f.card.importFromYaml(list(names)) : f.card._importHaSentencesToEditor();
    while (!release) await wait(2);
    f.card.remove();
    await wait(5);
    const open = async () => {
      f.window.document.body.append(f.card);
      f.card.hass = { ...f.hass };
      await wait(5);
      f.tab('export');
    };
    if (back === 'before') await open();
    f.server.gate = null;
    release();
    await run;
    if (back === 'after') { assert.equal(f.notices.length, 0); await open(); }
    await wait(30);
    f.card.hass = { ...f.hass };
    await wait(10);
    assert.equal(f.$('#import-yaml-btn').disabled, false);
    assert.equal(f.notices.length, 1, 'said once');
    assert.equal(Number(text.exec(f.notices[0][0])[1]), 3);
    assert.equal(f.content().length, 3);
    assert.equal(f.card.sentences.length, 3);
    assert.equal(f.count('reload'), 1);
  });

for (const [language, text] of [['en', /^The import is complete\. Confirmed as saved: 6 of 6\.$/], ['pl', /^Import zakończony\. Potwierdzono zapis 6 z 6\.$/]])
  test(`an import interrupted after its last entry was saved does not ask to import again (${language})`, async t => {
    const f = await setup(t, [], { language });
    f.card._stoppedImport = { user: f.card._hass.user.id, connection: f.card._hass.connection, result: { created: 6, total: 6, lost: false } };
    await f.card._showStoppedImport();
    assert.equal(f.notices.length, 1);
    assert.match(f.notices[0][0], text);
    assert.equal(f.notices[0][1], 'success');
  });

for (const first of ['import', 'import to editor']) for (const who of ['account', 'role']) test(`${first}: another ${who} while it runs`, async t => {
  const f = await setup(t);
  f.tab('export');
  if (first !== 'import') f.paste(haFile(names));
  const run = first === 'import' ? f.card.importFromYaml(list(names)) : f.card._importHaSentencesToEditor();
  await wait(6);
  f.card.hass = { ...f.hass, user: who === 'account' ? { id: 'other', is_admin: true } : { id: 'admin', is_admin: false } };
  await run;
  await wait(20);
  assert.equal(f.count('reload'), 0);
  if (who === 'account') {
    assert.deepEqual(f.notices, []);
    assert.equal(f.$('#import-yaml-btn').disabled, false);
    f.card.hass = { ...f.hass };
    await wait(20);
    assert.deepEqual(f.notices, [], 'not later either');
  } else {
    assert.equal(f.notices.length, 1);
    assert.match(f.notices[0][0], /Confirmed as saved: \d of 6\. Only an administrator can finish it\./);
  }
});

// ---- everything saved, but the account may no longer reload Assist
for (const [language, text] of [
  ['en', 'The import is complete. Confirmed as saved: 6 of 6. Ask an administrator to reload the sentences in Assist.'],
  ['pl', 'Import zakończony. Potwierdzono zapis 6 z 6. Poproś administratora o przeładowanie zdań w Assist.']])
  test(`a household member is not told to reload Assist after a complete import (${language})`, async t => {
    const f = await setup(t, [], { language });
    f.card.hass = { ...f.hass, user: { id: 'admin', is_admin: false } };
    await wait(5);
    f.card._stoppedImport = { user: 'admin', connection: f.hass.connection, result: { created: 6, total: 6, lost: false } };
    await f.card._showStoppedImport();
    assert.equal(f.notices.length, 1);
    assert.equal(f.notices[0][0], text);
    assert.equal(f.count('reload'), 0);
  });

// ---- Undo says when it could not bring back the fields added to the file by hand
for (const [index, language] of ['en', 'pl'].entries()) for (const [name, server, whole] of [
  ['the integration kept the entry', { undo: true, kept: true }, true],
  ['the integration was reloaded meanwhile', { undo: true, kept: false }, false],
  ['an integration that does not keep it', { undo: false }, false]])
  test(`Undo, ${name} (${language})`, async t => {
    const f = await setup(t, [entry()], { language });
    Object.assign(f.server, server);
    await f.card.deleteSentence('id-1');
    await f.card.undoSentenceDelete();
    assert.equal(f.server.sent.find(item => item.command === 'create').undo_of, server.undo ? 'id-1' : undefined);
    const [text, type] = f.notices.at(-1);
    assert.match(text, [/^Sentence restored\./, /^Zdanie przywrócone\./][index]);
    assert.equal(/added to the file by hand, have to be added again|dopisane ręcznie w pliku, trzeba dodać ponownie/.test(text), !whole);
    assert.equal(type, 'success');
    assert.deepEqual(f.content(), [entry()]);
  });

// ---- a lost reply with other entries in the same file: their revision changes too
for (const [index, language] of ['en', 'pl'].entries()) for (const answer of ['conflict', 'not found']) test(`a deletion whose reply got lost, then ${answer} (${language})`, async t => {
  const f = await setup(t, [entry(), OTHER], { language });
  f.server.fault = { command: 'delete', error: 3, saved: true };
  await f.card.deleteSentence('id-1');
  assert.equal(f.count('reload'), 0);
  f.server.fault = answer === 'conflict' ? { command: 'delete', error: { code: 'conflict', message: RAW } } : null;
  await f.card.deleteSentence('id-1');
  assert.equal(f.count('reload'), 1);
  assert.match(f.notices.at(-1)[0], [/^Sentence deleted\./, /^Zdanie usunięte\./][index]);
  assert.equal(f.notices.length, 2);
  assert.deepEqual(f.card.sentences.map(item => item.id), ['id-2']);
});

for (const [index, language] of ['en', 'pl'].entries()) test(`a refused change says that the list is already refreshed (${language})`, async t => {
  const f = await setup(t, [OPEN, OTHER], { language });
  const text = [/list has already been refreshed, so just try again/, /Lista została już odświeżona, wystarczy spróbować ponownie/][index];
  f.card.editSentence('id-1');
  MINE.response(f);
  f.server.fault = { command: 'update', error: 3, saved: true };
  await f.card.saveSentence();
  f.server.fault = null;
  await f.card.saveSentence();
  assert.match(f.notices.at(-1)[0], text);
  await f.card.saveSentence();
  assert.match(f.notices.at(-1)[0], [/^Sentence saved/, /^Zdanie zapisane/][index]);
  // Not when the list could not be read.
  f.server.items[1].revision = 'other';
  const call = f.hass.callWS;
  f.card.hass = { ...f.hass, callWS: message => message.type.endsWith('/list') ? Promise.reject(3) : call(message) };
  await f.card.deleteSentence('id-2');
  assert.match(f.notices.at(-1)[0], [/Reload the list and try again/, /Odśwież listę i spróbuj ponownie/][index]);
});

for (const [index, language] of ['en', 'pl'].entries()) test(`the small tile after a lost connection speaks about Assist (${language})`, async t => {
  const f = await setup(t, [], { language });
  f.card.setConfig({ type: 'custom:ha-sentence-manager', variant: 'tile' });
  f.card.hass = { ...f.hass, services: { ha_sentence_manager: { reload: {} } }, callService: () => Promise.reject(3) };
  const shown = [];
  f.card.addEventListener('hass-notification', event => shown.push(event.detail.message));
  await f.card._smallReload();
  assert.deepEqual(shown, [['The sentences could not be reloaded. The connection to Home Assistant was lost. When it is back, reload the sentences in Assist again.',
    'Nie udało się przeładować zdań. Połączenie z Home Assistant zostało przerwane. Gdy wróci, przeładuj zdania w Assist ponownie.'][index]]);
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
