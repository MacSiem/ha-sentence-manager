const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { JSDOM } = require('jsdom');

const source = readFileSync('custom_components/ha_sentence_manager/www/ha-sentence-manager.js', 'utf8');
const allTabs = ['ha-sentences', 'editor', 'list', 'test', 'export', 'actions'];
const turn = () => new Promise(resolve => setImmediate(resolve));

async function fixture(config, admin = true) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.eval(source);
  const card = window.document.createElement('ha-sentence-manager');
  const requests = [];
  const hass = {
    language: 'en', user: { id: 'qa', is_admin: admin }, states: {},
    callWS: async message => { requests.push(message.type); return []; },
  };
  card.setConfig(config);
  window.document.body.append(card);
  card.hass = hass;
  await turn();
  return { dom, window, card, hass, requests, root: card.shadowRoot };
}

function assertTabs(root, tabs, active) {
  assert.deepEqual([...root.querySelectorAll('.tabs [data-tab]')].map(button => button.dataset.tab), tabs);
  assert.equal(root.querySelector('.tabs [aria-pressed="true"]').dataset.tab, active);
  const picker = root.getElementById('ha-tools-tab-picker');
  assert.deepEqual([...picker.options].map(option => option.value), tabs);
  assert.equal(picker.value, active);
}

test('older cards and invalid tab lists keep the six tabs and the help panel', async () => {
  for (const config of [{}, { tabs: [] }, { tabs: ['constructor', 'unknown'] }, { tabs: 'editor', default_tab: '__proto__' }]) {
    const { dom, root } = await fixture(config);
    try {
      assertTabs(root, allTabs, 'ha-sentences');
      assert.ok(root.getElementById('tip-banner'));
      assert.ok(root.querySelector('[data-tab-content="ha-sentences"]'));
    } finally { dom.window.close(); }
  }
});

test('visible tabs use configured order, remove duplicates and fall back when the startup tab is hidden', async () => {
  const config = { tabs: ['test', 'editor', 'test', '<unknown>', 'list'], default_tab: 'export', show_help: false };
  const { dom, window, card, root, requests } = await fixture(config);
  try {
    assertTabs(root, ['test', 'editor', 'list'], 'test');
    assert.equal(root.getElementById('tip-banner'), null);
    assert.ok(root.getElementById('test-input'));
    const picker = root.getElementById('ha-tools-tab-picker');
    picker.value = 'list';
    picker.dispatchEvent(new window.Event('change', { bubbles: true }));
    assertTabs(root, ['test', 'editor', 'list'], 'list');
    const oldEditorButton = root.querySelector('[data-tab="editor"]');
    card.setConfig({ ...config, tabs: ['test', 'list'], show_help: true });
    assertTabs(root, ['test', 'list'], 'list');
    assert.ok(root.getElementById('tip-banner'));
    oldEditorButton.click();
    card.setActiveTab('editor');
    card.editSentence(0);
    assertTabs(root, ['test', 'list'], 'list');
    assert.equal(root.querySelector('[data-edit]'), null);
    assert.deepEqual(requests, ['ha_sentence_manager/list']);
  } finally { dom.window.close(); }
});

test('startup preferences and role changes retain existing editor and import authorization', async () => {
  const { dom, card, hass, root, requests } = await fixture({ tabs: ['editor', 'export'], default_tab: 'editor' }, false);
  try {
    // 5.4.1: a household member does not get the Editor tab, which only held
    // the read-only notice; the default Editor tab opens the next visible tab.
    assertTabs(root, ['export'], 'export');
    assert.equal(root.getElementById('save-btn'), null);
    assert.ok(root.getElementById('yaml-output'));
    assert.equal(root.getElementById('yaml-input'), null);
    card.setActiveTab('editor');
    assertTabs(root, ['export'], 'export');
    card.hass = { ...hass, user: { ...hass.user, is_admin: true } };
    assertTabs(root, ['editor', 'export'], 'editor');
    root.getElementById('trigger-input').value = 'private draft';
    card.hass = { ...hass, language: 'pl' };
    assertTabs(root, ['export'], 'export');
    assert.equal(root.getElementById('trigger-input'), null);
    assert.deepEqual(requests, ['ha_sentence_manager/list', 'ha_sentence_manager/list', 'ha_sentence_manager/list']);
  } finally { dom.window.close(); }
});

test('HA config echoes, ordinary state updates, and translation preserve the active draft', async () => {
  const config = { tabs: ['editor', 'export'], default_tab: 'editor' };
  const { dom, card, hass, root, requests } = await fixture(config);
  try {
    root.querySelector('[data-tab="export"]').click();
    const draft = root.getElementById('yaml-input');
    draft.value = 'draft YAML for import';
    draft.focus();
    draft.setSelectionRange(1, 8, 'backward');
    draft.scrollTop = 42;
    draft.scrollLeft = 13;
    root.querySelector('.tabs').scrollLeft = 24;
    card.hass = { ...hass, states: { 'sensor.qa': { state: 'changed' } } };
    assert.equal(root.getElementById('yaml-input'), draft);
    card.setConfig({ ...config, show_help: false });
    card.hass = { ...hass, language: 'pl' };
    assertTabs(root, ['editor', 'export'], 'export');
    const input = root.getElementById('yaml-input');
    assert.equal(input.value, 'draft YAML for import');
    assert.equal(root.activeElement, input);
    assert.deepEqual([input.selectionStart, input.selectionEnd, input.selectionDirection], [1, 8, 'backward']);
    assert.equal(input.scrollTop, 42);
    assert.equal(input.scrollLeft, 13);
    assert.equal(root.querySelector('.tabs').scrollLeft, 24);
    assert.match(root.querySelector('[data-tab="export"]').textContent, /Import\/Eksport/);
    assert.deepEqual(requests, ['ha_sentence_manager/list']);
  } finally { dom.window.close(); }
});

test('visual editor round-trips options to HA and the live preview without replacing localized controls', async () => {
  const config = { type: 'custom:ha-sentence-manager', title: 'Voice', tabs: ['test', 'editor', 'list'],
    default_tab: 'test', show_help: true, unknown: { keep: true } };
  const { dom, window, card, root } = await fixture(config);
  try {
    const editor = window.customElements.get('ha-sentence-manager').getConfigElement();
    editor.setConfig(config);
    window.document.body.append(editor);
    const form = editor.shadowRoot.querySelector('ha-form');
    const events = [];
    editor.addEventListener('config-changed', event => {
      const updated = JSON.parse(JSON.stringify(event.detail.config));
      events.push(updated);
      editor.setConfig(updated);
      card.setConfig(updated);
    });
    const emit = value => form.dispatchEvent(new window.CustomEvent('value-changed', { detail: { value } }));
    const content = () => form.schema.find(item => item.name === 'content_group').schema;

    editor.hass = { language: 'pl-PL' };
    assert.equal(editor.shadowRoot.querySelector('ha-form'), form);
    assert.equal(form.computeLabel({ name: 'default_tab' }), 'Pierwsza zakładka');
    assert.equal(form.computeLabel({ name: 'tabs' }), 'Widoczne zakładki');
    assert.equal(form.computeLabel({ name: 'show_help' }), 'Pokaż pomoc');
    assert.deepEqual([...form.data.tabs], ['test', 'editor', 'list']);
    assert.equal(form.data.default_tab, 'test');
    assert.deepEqual([...content().find(item => item.name === 'default_tab').selector.select.options.map(option => option.value)].sort(), ['editor', 'list', 'test']);
    emit({ ...form.data, default_tab: 'editor' });
    assertTabs(root, ['test', 'editor', 'list'], 'editor');
    emit({ ...form.data, show_help: false });
    assert.equal(root.getElementById('tip-banner'), null);

    emit({ ...form.data, tabs: ['test', 'list'] });
    assertTabs(root, ['test', 'list'], 'test');
    assert.equal(form.data.default_tab, 'test');
    assert.deepEqual([...content().find(item => item.name === 'default_tab').selector.select.options.map(option => option.value)].sort(), ['list', 'test']);
    assert.deepEqual(events[2], {
      type: 'custom:ha-sentence-manager', title: 'Voice', tabs: ['test', 'list'],
      show_help: false, unknown: { keep: true },
    });
    editor.hass = { language: 'en' };
    assert.equal(editor.shadowRoot.querySelector('ha-form'), form);
    assert.equal(form.computeLabel({ name: 'default_tab' }), 'First tab');
    assert.equal(form.computeLabel({ name: 'show_help' }), 'Show help');
    assert.deepEqual(config.tabs, ['test', 'editor', 'list']);
    assert.equal(config.show_help, true);

    emit({ ...form.data, tabs: ['list'] });
    assertTabs(root, ['list'], 'list');
    // Clearing every tab means "all tabs", as the card has always read an empty list.
    emit({ ...form.data, tabs: [] });
    assertTabs(root, allTabs, 'list');
    assert.equal(Object.hasOwn(events.at(-1), 'tabs'), false);
  } finally { dom.window.close(); }
});

test('a household card removes revoked sentences and exports, and skips unchanged background renders', async () => {
  const { dom, card, hass, root } = await fixture({ default_tab: 'export' }, false);
  try {
    const item = { id: 'one', language: 'en', intent: 'Example', sentences: ['Private phrase'] };
    hass.callWS = async () => [item];
    const refresh = () => card._reloadFromApi({ preserveDrafts: true, background: true });
    await refresh();
    const yaml = root.getElementById('yaml-output');
    assert.match(yaml.value, /Private phrase/);
    await refresh();
    assert.equal(root.getElementById('yaml-output'), yaml);
    hass.callWS = async () => { throw Object.assign(new Error('Denied'), { code: 'unauthorized' }); };
    await refresh();
    const notice = root.querySelector('.tab-content [role="status"]');
    assert.equal(root.getElementById('yaml-output'), null);
    assert.match(notice.textContent, /restricted access/);
    assert.doesNotMatch(card.exportAsYaml(), /Private phrase/);
    await refresh();
    assert.equal(root.querySelector('.tab-content [role="status"]'), notice);
    hass.callWS = async () => [{ ...item, sentences: ['Updated phrase'] }];
    await refresh();
    assert.match(root.getElementById('yaml-output').value, /Updated phrase/);
    assert.doesNotMatch(root.getElementById('yaml-output').value, /Private phrase/);
  } finally { dom.window.close(); }
});

const deferred = () => { let resolve, reject; const promise = new Promise((ok, no) => { resolve = ok; reject = no; }); return { promise, resolve, reject }; };
const savedItem = { id: 'one', revision: 'r1', language: 'en', intent: 'Example', sentences: ['Private phrase'] };

test('delete fences older list and grouped responses and refreshes both views', async () => {
  const { dom, window, card, hass } = await fixture({ default_tab: 'ha-sentences' });
  try {
    hass.callWS = async () => [savedItem];
    await card._reloadFromApi({ background: true });
    const old = deferred();
    hass.callWS = async msg => msg.type === 'ha_sentence_manager/list' ? old.promise : { ok: true };
    const pending = card._reloadFromApi({ background: true });
    window.confirm = () => true;
    hass.callWS = async msg => msg.type === 'ha_sentence_manager/list' ? [] : { ok: true };
    await card.deleteSentence('one');
    old.resolve([savedItem]);
    await pending;
    assert.equal(card.sentences.length, 0);
    assert.equal(card._haSentences, null);
  } finally { dom.window.close(); }
});

test('in-flight refresh preserves locally parsed YAML with and without a filename', async () => {
  for (const filename of ['', 'local.yaml']) {
    const { dom, card, hass, root } = await fixture({ default_tab: 'ha-sentences' });
    try {
      const old = deferred(); hass.callWS = async () => old.promise;
      const pending = card._reloadFromApi({ background: true });
      root.getElementById('ha-yaml-paste').value = 'language: en\nintents:\n  LocalIntent:\n    data:\n      - sentences:\n          - local phrase';
      root.getElementById('ha-new-file-name').value = filename;
      root.getElementById('parse-ha-yaml-btn').click();
      assert.ok(card._haSentences?.intents.LocalIntent);
      old.resolve([savedItem]); await pending;
      assert.ok(card._haSentences?.intents.LocalIntent);
    } finally { dom.window.close(); }
  }
});

test('visibility return hides cached data until an immediate authorization read', async () => {
  const { dom, window, card, hass, root } = await fixture({ default_tab: 'export' }, false);
  try {
    hass.callWS = async () => [savedItem];
    await card._reloadFromApi({ background: true });
    let hidden = true; Object.defineProperty(window.document, 'hidden', { configurable: true, get: () => hidden });
    window.document.dispatchEvent(new window.Event('visibilitychange'));
    const pending = deferred(); let calls = 0;
    hass.callWS = async () => { calls++; return pending.promise; };
    hidden = false; window.document.dispatchEvent(new window.Event('visibilitychange'));
    assert.equal(calls, 1);
    assert.ok(root.getElementById('yaml-output').closest('[data-sentence-private]').hidden);
    pending.reject(Object.assign(new Error('Denied'), { code: 'unauthorized' }));
    await turn();
    assert.equal(root.getElementById('yaml-output'), null);
    assert.doesNotMatch(card.exportAsYaml(), /Private phrase/);
  } finally { dom.window.close(); }
});

test('role change immediately revalidates and keeps cached content hidden on network failure', async () => {
  const { dom, card, hass, root } = await fixture({ default_tab: 'export' }, true);
  try {
    hass.callWS = async () => [savedItem]; await card._reloadFromApi({ background: true });
    const waiting = deferred(); let calls = 0;
    hass.callWS = async () => { calls++; return waiting.promise; };
    card.hass = { ...hass, user: { ...hass.user, is_admin: false } };
    assert.equal(calls, 1);
    assert.equal(root.getElementById('yaml-output').closest('[data-sentence-private]').hidden, true);
    assert.match(root.querySelector('[role="status"]').textContent, /Checking access/);
    waiting.reject(new Error('offline')); await turn();
    assert.equal(root.getElementById('yaml-output').closest('[data-sentence-private]').hidden, true);
    card.hass.callWS = async () => []; await card._retrySentenceReads();
    assert.equal(root.getElementById('yaml-output').closest('[data-sentence-private]').hidden, false);
    assert.doesNotMatch(card.exportAsYaml(), /Private phrase/);
  } finally { dom.window.close(); }
});

test('a language change during a filtered read discards the old language response', async () => {
  const { dom, card, hass } = await fixture({ default_tab: 'list' });
  try {
    const old = deferred(); card._currentLanguage = 'en';
    let calls = 0;
    hass.callWS = async () => ++calls === 1 ? old.promise : [{ ...savedItem, language: 'pl', sentences: ['Polish phrase'] }];
    const read = card._reloadFromApi(); card._currentLanguage = 'pl'; old.resolve([savedItem]);
    await read; await turn();
    assert.equal(calls, 2);
    assert.equal(card.sentences[0].trigger, 'Polish phrase');
  } finally { dom.window.close(); }
});

test('visibility revalidation keeps the independent Test controls and focused draft visible', async () => {
  const { dom, window, card, hass, root } = await fixture({ default_tab: 'test' }, false);
  try {
    const input = root.getElementById('test-input'); input.value = 'my draft'; input.focus(); input.setSelectionRange(2, 5);
    const waiting = deferred(); hass.callWS = async () => waiting.promise;
    Object.defineProperty(window.document, 'hidden', { configurable: true, value: false });
    window.document.dispatchEvent(new window.Event('visibilitychange'));
    const current = root.getElementById('test-input');
    assert.equal(root.querySelector('.tab-content').style.visibility, '');
    assert.equal(current.value, 'my draft'); assert.equal(root.activeElement, current);
    assert.deepEqual([current.selectionStart, current.selectionEnd], [2, 5]);
    assert.ok(root.getElementById('test-ha-btn'));
    waiting.resolve([]); await turn();
  } finally { dom.window.close(); }
});

test('physical Retry after visibility read failure preserves editor draft and focus', async () => {
  const { dom, window, card, hass, root } = await fixture({ default_tab: 'editor' });
  try {
    let input = root.getElementById('trigger-input'); input.value = 'unsaved draft'; input.focus(); input.setSelectionRange(2, 7);
    hass.callWS = async () => { throw new Error('offline'); };
    Object.defineProperty(window.document, 'hidden', { configurable: true, value: false });
    window.document.dispatchEvent(new window.Event('visibilitychange')); await turn();
    hass.callWS = async () => [];
    root.getElementById('retry-sentences-btn').click(); await turn(); await turn();
    input = root.getElementById('trigger-input');
    assert.equal(input.value, 'unsaved draft'); assert.equal(root.activeElement, input);
    assert.deepEqual([input.selectionStart, input.selectionEnd], [2, 7]);
  } finally { dom.window.close(); }
});
