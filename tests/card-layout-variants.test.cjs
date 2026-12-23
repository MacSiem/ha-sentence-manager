'use strict';
// Card sizes (5.4.0) for Sentence Manager: grids, the legacy full card,
// summary from the integration's entities, household read-only, the
// administrator reload action, editor, XSS, the full-card dialog and
// registration. Synthetic hass only; no live HA.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const installDialogHarness = require('./helpers/native-dialog.cjs');
const { renderAll } = require('./helpers/legacy-render.cjs');

const ROOT = resolve(__dirname, '..');
const ENTRY = 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js';
const source = readFileSync(resolve(ROOT, ENTRY), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const text = node => node?.textContent.replace(/\s+/g, ' ').trim();
const turn = () => new Promise(done => setImmediate(done));
const flush = async () => { for (let index = 0; index < 4; index++) await turn(); };

function shell(t) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(String(error?.message || error)));
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole });
  const { window } = dom;
  window.scrollTo = () => {};
  // The summary adds a date when the last change is more than 20 hours old;
  // pin the clock to the fixture's day so the expected texts do not depend on
  // the day the tests run.
  window.Date.now = () => Date.parse('2026-12-07T12:00:00.000Z');
  window.addEventListener('error', event => errors.push(String(event.message)));
  installDialogHarness(window);
  window.eval(source);
  t.after(() => window.close());
  const mount = (hass, config) => {
    const card = window.document.createElement('ha-sentence-manager');
    card.setConfig({ type: 'custom:ha-sentence-manager', ...config });
    window.document.body.append(card);
    if (hass) card.hass = hass;
    return card;
  };
  return { dom, window, document: window.document, mount, errors };
}

// Contract entities (platform ha_sentence_manager, found by translation_key;
// entity IDs follow the user's language, as on a Polish home).
function contract({ count = '12', errors = '0', problem = 'off', changed = '2026-12-07T10:55:00.000Z', omit = [] } = {}) {
  const entities = {}, states = {};
  const add = (key, entity_id, translation_key, state) => {
    if (omit.includes(key)) return;
    entities[entity_id] = { entity_id, platform: 'ha_sentence_manager', translation_key };
    if (state !== undefined) states[entity_id] = { entity_id, state, attributes: {} };
  };
  add('count', 'sensor.ha_sentence_manager_wlasne_wpisy_zdan', 'sentence_count', count);
  add('errors', 'sensor.ha_sentence_manager_bledy_walidacji_zdan', 'validation_errors', errors);
  add('problem', 'binary_sensor.ha_sentence_manager_problem_walidacji_zdan', 'validation_problem', problem);
  add('changed', 'sensor.ha_sentence_manager_ostatnia_zmiana_zdan', 'last_change', changed);
  add('reload', 'button.ha_sentence_manager_przeladuj_zdania', 'reload', 'unknown');
  entities['sensor.unrelated'] = { entity_id: 'sensor.unrelated', platform: 'other', translation_key: 'sentence_count' };
  states['sensor.unrelated'] = { entity_id: 'sensor.unrelated', state: '99', attributes: {} };
  return { entities, states };
}

function smallHass({ admin = false, language = 'en', entities = {}, states = {}, services = {} } = {}) {
  const calls = { ws: [], services: [] };
  const hass = {
    user: { id: admin ? 'admin-a' : 'member-b', is_admin: admin, name: 'User' },
    language, locale: { language, time_format: '24', time_zone: 'server' },
    config: { time_zone: 'Europe/Warsaw', language: 'en', components: ['ha_sentence_manager'] },
    themes: { darkMode: false, themes: {} }, entities, states, services,
    callWS: async message => { calls.ws.push(plain(message)); return []; },
    callService: async (...args) => { calls.services.push(plain(args)); return {}; },
    connection: { subscribeEvents: async () => () => {}, socket: { readyState: 1 } },
  };
  return { hass, calls };
}

const small = card => card.shadowRoot.querySelector('.hat-l');
const parts = node => [...(node?.querySelectorAll('.sm-part') || [])].map(text);
const label = root => root.querySelector('[data-hat-open]').getAttribute('aria-label');

test('no variant keeps the 5.3.1 grid, card size and tolerant legacy keys', t => {
  const { document } = shell(t);
  const card = document.createElement('ha-sentence-manager');
  card.setConfig({ type: 'custom:ha-sentence-manager' });
  assert.deepEqual(plain(card.getGridOptions()), { columns: 12, min_rows: 3, min_columns: 6 });
  assert.equal(card.getCardSize(), 6);
  const legacy = { type: 'custom:ha-sentence-manager', compact: true, tabs: ['test', 'nope', 'test'], default_tab: '__proto__', show_help: 'yes', show_support: 0, title: 7 };
  assert.doesNotThrow(() => card.setConfig(legacy));
  assert.deepEqual(plain(card.getGridOptions()), { columns: 12, min_rows: 3, min_columns: 6 });
  assert.equal(card.getCardSize(), 6);
  assert.equal(card._isSmall(), false);
  assert.equal(card.config, legacy, 'the full card keeps reading the YAML as given');
  assert.doesNotThrow(() => card.setConfig(['not', 'an', 'object']));
  assert.doesNotThrow(() => card.setConfig(null));
  // The sidebar panel never calls setConfig.
  const panel = document.createElement('ha-sentence-manager');
  assert.deepEqual(plain(panel.getGridOptions()), { columns: 12, min_rows: 3, min_columns: 6 });
  assert.equal(panel.getCardSize(), 6);
});

test('button, tile, compact and full grids come from the layout module', t => {
  const { document } = shell(t);
  const card = document.createElement('ha-sentence-manager');
  const grid = variant => { card.setConfig({ variant }); return [plain(card.getGridOptions()), card.getCardSize()]; };
  assert.deepEqual(grid('button'), [{ columns: 6, rows: 1, min_columns: 3, min_rows: 1, max_rows: 1 }, 1]);
  assert.deepEqual(grid('tile'), [{ columns: 6, rows: 1, min_columns: 3, min_rows: 1, max_rows: 2 }, 1]);
  assert.deepEqual(grid('compact'), [{ columns: 12, rows: 'auto', min_rows: 2, min_columns: 6 }, 3]);
  assert.deepEqual(grid('full'), [{ columns: 12, min_rows: 3, min_columns: 6 }, 6]);
  assert.throws(() => card.setConfig({ variant: 'huge' }), /variant/);
  assert.throws(() => card.setConfig({ appearance: 'neon' }), /appearance/);
  assert.throws(() => card.setConfig({ quick_actions: ['delete_everything'] }), /quick_actions/);
});

// Golden render of 5.3.1 (bffa895). CI checks out without history, so the
// baseline is a fixture written by scripts/write-legacy-golden.cjs.
// Named 5.4.1 exceptions, everything else stays byte for byte:
//  1. the "5.4.1 tab rows" stylesheet block appended at the end of the card
//     style: tabs wrap into even rows instead of being cut off at the edge on
//     a phone, the collapsed help banner is one 44 px row, and the tab
//     content starts 16 px below the tabs at the card's own padding (the tab
//     panel and unboxed sections no longer pad it twice, ~70 px above and
//     36-40 px at the sides);
//  2. a household member's Editor tab (the tab only held the read-only notice)
//     is left out: its button and its option in the narrow-card tab picker.
// Named 5.4.2 exceptions:
//  3. the "5.4.2 actions" stylesheet block right after the tab rows block
//     (greyed administrator controls and the Undo bar after a deletion);
//  4. a household member's Import from YAML shows its heading, the reason and
//     the greyed Import button in place of the plain read-only notice.
// Named 5.4.3 exceptions, Import/Export only:
//  5. the YAML text itself (every phrase and the language of each entry), the
//     sentence above it and the sentence that says what an import does.
//     Their content is covered by tests/v543-import-roundtrip.test.cjs.
const YAML_OUTPUT = /(<textarea id="yaml-output"[^>]*>)[\s\S]*?(<\/textarea>)/;
const EXPORT_NOTE_543 = '<p>Copy this YAML to import the same entries later. It contains the language, all phrases, intent, slots and response of every entry.</p>';
const EXPORT_NOTE_531 = '<p>Local YAML for re-import contains the complete sentence content. Copying to the clipboard preserves configuration.</p>';
const IMPORT_NOTE_543 = /\n\s*<p>Import only adds new entries\.[^<]*<\/p>/;
const LEGACY_GOLDEN = resolve(__dirname, 'fixtures/sm-5.3.1-full.json');
const TAB_ROWS_541 = /\n\/\* 5\.4\.1 tab rows \*\/[\s\S]*?\/\* end 5\.4\.1 tab rows \*\//g;
const ACTIONS_542 = /\n\/\* 5\.4\.2 actions \*\/[\s\S]*?\/\* end 5\.4\.2 actions \*\//g;
const EDITOR_ACTIONS_542 = /\n\/\* 5\.4\.2 editor actions \*\/[\s\S]*?\/\* end 5\.4\.2 editor actions \*\//g;
const MEMBER_IMPORT_542 = /<div class="import-container" data-sm-admin-only="">[\s\S]*?<\/button>\s*<\/div>/;
const MEMBER_NOTICE_531 = '<div role="status" style="padding:16px;line-height:1.6;color:var(--bento-text-secondary,#64748b);">Only an administrator can create, change or delete sentences. You can view and export saved sentences.</div>';
const MEMBER_EDITOR_TAB = ['<button class="tab-btn " aria-pressed="false" data-tab="editor" data-sentence-tab-bound="1">✏️ Editor</button>',
  '<option value="editor">✏️ Editor</option>'];
test('legacy full card renders byte for byte like 5.3.1 without variant', async () => {
  const golden = JSON.parse(readFileSync(LEGACY_GOLDEN, 'utf8'));
  const current = await renderAll(source);
  assert.deepEqual(Object.keys(current), Object.keys(golden.cases));
  for (const [name, html] of Object.entries(current)) {
    assert.equal((html.match(TAB_ROWS_541) || []).length, 1, `${name}: one 5.4.1 tab rows block`);
    let expected = golden.style + golden.cases[name];
    if (name.startsWith('member-')) {
      for (const part of MEMBER_EDITOR_TAB) {
        assert.equal(expected.split(part).length, 2, `${name}: the 5.3.1 member Editor tab`);
        expected = expected.replace(part, '');
      }
    }
    assert.equal((html.match(ACTIONS_542) || []).length, 1, `${name}: one 5.4.2 actions block`);
    assert.equal((html.match(EDITOR_ACTIONS_542) || []).length, 1, `${name}: one 5.4.2 editor actions block`);
    let actual = html.replace(TAB_ROWS_541, '').replace(ACTIONS_542, '').replace(EDITOR_ACTIONS_542, '');
    if (name === 'member-export') {
      assert.match(actual, MEMBER_IMPORT_542, 'the greyed member import');
      actual = actual.replace(MEMBER_IMPORT_542, MEMBER_NOTICE_531);
    }
    if (name.endsWith('-export')) {
      assert.ok(actual.includes(EXPORT_NOTE_543), `${name}: the 5.4.3 export note`);
      actual = actual.replace(EXPORT_NOTE_543, EXPORT_NOTE_531).replace(IMPORT_NOTE_543, '').replace(YAML_OUTPUT, '$1$2');
      expected = expected.replace(YAML_OUTPUT, '$1$2');
    }
    assert.equal(actual, expected, name);
  }
  assert.match(golden.cases['admin-list'], /SyntheticLights/, 'the golden list shows the loaded sentences');
  assert.match(golden.cases['member-export'], /SyntheticBlinds/);
});

test('household member: entity summary, separate meanings, spoken breakdown, no action and zero WS calls', async t => {
  const { mount, errors } = shell(t);
  const { entities, states } = contract({ count: '12', errors: '2', problem: 'on' });
  const { hass, calls } = smallHass({ entities, states, services: { ha_sentence_manager: { reload: {} } } });
  const card = mount(hass, { variant: 'tile' });
  await flush();
  const root = small(card);
  assert.equal(root.dataset.state, 'error');
  assert.equal(text(root.querySelector('.hat-l-name')), 'Sentences');
  assert.equal(text(root.querySelector('.hat-l-value')), '12 sentences', 'the value is the sentence count, never added to errors');
  assert.deepEqual(parts(root.querySelector('.hat-l-secondary')), ['2 validation errors', 'changed 11:55']);
  assert.equal(root.querySelector('.sm-part').dataset.kind, 'error');
  const spoken = 'Sentences: 12 sentences, 2 validation errors, changed 11:55';
  assert.equal(label(root), spoken);
  assert.equal(root.querySelector('[data-hat-open]').getAttribute('title'), spoken);
  assert.equal(text(root.querySelector('.sm-v-short')), '12');
  assert.equal(root.querySelector('.sm-v-short').getAttribute('aria-hidden'), 'true');
  assert.equal(root.querySelector('.sm-v-short ha-icon').getAttribute('icon'), 'mdi:text-box-remove-outline', 'the narrow value keeps the tool icon');
  assert.equal(root.querySelector('ha-icon').getAttribute('icon'), 'mdi:text-box-remove-outline');
  assert.equal(root.querySelectorAll('[data-hat-action]').length, 0, 'no administrator action for a household member');
  card.hass = { ...hass, states: { ...hass.states } };
  await flush();
  assert.equal(small(card), root, 'an unchanged summary is not re-rendered');
  assert.deepEqual(calls, { ws: [], services: [] });
  assert.equal(card.shadowRoot.querySelector('.tab-content, .card'), null, 'no full card markup');
  assert.deepEqual(errors, []);
});

test('state colours: red only for validation errors, neutral without validation data', async t => {
  const { mount } = shell(t);
  const cases = [
    [{}, 'ok', '12 sentences', ['no validation errors', 'changed 11:55'], 'mdi:text-box-check-outline', '12', 'mdi:text-box-check-outline'],
    [{ count: '1' }, 'ok', '1 sentence', ['no validation errors', 'changed 11:55'], 'mdi:text-box-check-outline', '1', 'mdi:text-box-check-outline'],
    [{ errors: '1', problem: 'on' }, 'error', '12 sentences', ['1 validation error', 'changed 11:55'], 'mdi:text-box-remove-outline', '12', 'mdi:text-box-remove-outline'],
    // An unreadable file: the count is unavailable, the error is not.
    [{ count: 'unavailable', errors: '1', problem: 'on' }, 'error', 'No data', ['1 validation error', 'changed 11:55'], 'mdi:text-box-remove-outline', '—', 'mdi:text-box-remove-outline'],
    // The error counter disabled by the user: the problem sensor still says it.
    [{ errors: undefined, problem: 'on', omit: ['errors'] }, 'error', '12 sentences', ['validation problem', 'changed 11:55'], 'mdi:text-box-remove-outline', '12', 'mdi:text-box-remove-outline'],
    // A 5.3 integration has no validation entities: nothing is claimed.
    [{ omit: ['errors', 'problem'] }, 'idle', '12 sentences', ['changed 11:55'], 'mdi:text-box-outline', '12', 'mdi:text-box-outline'],
    // Household read access switched off: every counter is unavailable.
    [{ count: 'unavailable', errors: 'unavailable', problem: 'unavailable', changed: 'unknown' }, 'idle', 'No data', [], 'mdi:text-box-outline', '—', 'mdi:text-box-outline'],
    [{ changed: '2026-12-04T07:00:00.000Z' }, 'ok', '12 sentences', ['no validation errors', /^changed (4 Dec|Dec 4),? 08:00$/], 'mdi:text-box-check-outline', '12', 'mdi:text-box-check-outline'],
  ];
  for (const [values, state, value, secondary, icon, short, shortIcon] of cases) {
    const { entities, states } = contract(values);
    const card = mount(smallHass({ entities, states }).hass, { variant: 'tile' });
    await flush();
    const root = small(card);
    assert.equal(root.dataset.state, state, JSON.stringify(values));
    assert.equal(text(root.querySelector('.hat-l-value')), value);
    const got = parts(root.querySelector('.hat-l-secondary'));
    assert.equal(got.length, secondary.length, JSON.stringify(got));
    secondary.forEach((expected, index) => expected instanceof RegExp ? assert.match(got[index], expected) : assert.equal(got[index], expected));
    assert.equal(root.querySelector('ha-icon').getAttribute('icon'), icon);
    assert.equal(text(root.querySelector('.sm-v-short')), short);
    assert.equal(root.querySelector('.sm-v-short ha-icon')?.getAttribute('icon') ?? null, shortIcon);
    card.remove();
  }
  const neutral = mount(smallHass(contract({ omit: ['errors', 'problem'] })).hass, { variant: 'button' });
  await flush();
  assert.equal(label(small(neutral)), 'Sentences: 12 sentences, validation not available, changed 11:55');
  const missing = mount(smallHass({ entities: {}, states: {} }).hass, { variant: 'button' });
  await flush();
  assert.equal(small(missing).dataset.state, 'idle');
  assert.equal(text(small(missing).querySelector('.hat-l-value')), 'Not set up');
  // Two short words: one long word was cut off on a 170 px card and could not wrap.
  assert.match(source, /notSetUp: 'Nie ustawiono'/);
  assert.equal(small(missing).querySelector('.sm-v-short ha-icon').getAttribute('icon'), 'mdi:text-box-outline', 'not set up: the tool icon next to the dash');
  assert.equal(label(small(missing)), 'Sentences: the Sentence Manager integration is not set up');
});

test('Polish summary wording, plural forms and spoken breakdown', async t => {
  const { mount } = shell(t);
  const cases = [
    [{ count: '1' }, '1 zdanie', ['bez błędów walidacji', 'zmieniono 11:55'], 'Zdania: 1 zdanie, bez błędów walidacji, zmieniono 11:55'],
    [{ count: '3', errors: '2', problem: 'on' }, '3 zdania', ['2 błędy walidacji', 'zmieniono 11:55'], 'Zdania: 3 zdania, 2 błędy walidacji, zmieniono 11:55'],
    [{ count: '12', errors: '5', problem: 'on' }, '12 zdań', ['5 błędów walidacji', 'zmieniono 11:55'], null],
    [{ count: '22', errors: '1', problem: 'on' }, '22 zdania', ['1 błąd walidacji', 'zmieniono 11:55'], null],
    [{ count: '0' }, '0 zdań', ['bez błędów walidacji', 'zmieniono 11:55'], null],
    [{ omit: ['errors', 'problem'] }, '12 zdań', ['zmieniono 11:55'], 'Zdania: 12 zdań, walidacja niedostępna, zmieniono 11:55'],
  ];
  for (const [values, value, secondary, spoken] of cases) {
    const { entities, states } = contract(values);
    const card = mount(smallHass({ language: 'pl', entities, states }).hass, { variant: 'tile' });
    await flush();
    assert.equal(text(small(card).querySelector('.hat-l-name')), 'Zdania');
    assert.equal(text(small(card).querySelector('.hat-l-value')), value);
    assert.deepEqual(parts(small(card).querySelector('.hat-l-secondary')), secondary);
    if (spoken) assert.equal(label(small(card)), spoken);
    card.remove();
  }
});

test('compact shows the parts on their own line; narrow sizes show the number with the state icon, no ellipsis', async t => {
  const { mount } = shell(t);
  const card = mount(smallHass(contract({ errors: '2', problem: 'on' })).hass, { variant: 'compact', name: 'Voice' });
  await flush();
  assert.deepEqual(parts(card.shadowRoot.querySelector('.hat-l-summary')), ['2 validation errors', 'changed 11:55']);
  assert.equal(label(small(card)), 'Voice: 12 sentences, 2 validation errors, changed 11:55', 'the custom name leads the spoken label');
  const css = card.shadowRoot.querySelector('style').textContent;
  assert.match(css, /@container \(max-width:212px\)\{\.hat-l\[data-variant=compact\] \.sm-name-extra\{display:none\}\.sm-name-extra\+\.hat-l-line\{grid-column:1\/-1\}\}/);
  assert.match(css, /@container \(max-width:212px\)\{\.hat-l\[data-variant=compact\] \.hat-l-line\{white-space:normal;/, 'a text value wraps instead of being cut off');
  const extra = config => small(mount(smallHass(contract({ errors: '0', problem: 'off' })).hass, config)).querySelector('.sm-name-extra');
  assert.equal(extra({ variant: 'compact', name: 'Voice' }), null, 'a name the user chose stays');
  assert.equal(text(extra({ variant: 'compact' })), 'Sentences', '"12 sentences" is enough on a narrow compact card');
  for (const language of ['en', 'pl']) for (const [state, values, expected] of [
    ['files with errors and no count', contract({ errors: '2', problem: 'on', count: 'unavailable' }), { en: 'No data', pl: 'Brak danych' }],
    ['not set up', { states: {}, entities: {} }, { en: 'Not set up', pl: 'Nie ustawiono' }]]) {
    const at = config => small(mount({ ...smallHass(values).hass, language, locale: { language } }, config));
    const card = at({ variant: 'compact' });
    assert.equal(text(card.querySelector('.hat-l-value')), expected[language], `${state}, ${language}`);
    assert.ok(card.querySelector('.hat-l-name.sm-name-extra'), `${state}, ${language}: the default name gives way`);
    assert.equal(at({ variant: 'compact', name: 'Voice' }).querySelector('.sm-name-extra'), null, 'a name the user chose stays');
  }
  assert.match(css, /@container \(max-width:140px\)\{\.hat-l-line \.hat-l-value\{display:none\}\.sm-v-short\{display:inline-flex\}\}/);
  assert.match(css, /@container \(max-width:90px\)\{\.sm-v-short ha-icon\{display:inline-flex\}\}/);
  // Narrow value like Automation Analyzer: icon and number in the state colour;
  // neutral keeps the number in the text colour and the icon in the neutral colour.
  assert.match(css, /\.sm-v-short\{display:none;align-items:center;gap:2px;font-weight:600;color:color-mix\(in srgb,var\(--hat-l-state\) 50%,/);
  assert.match(css, /\.hat-l\[data-state=idle\] \.sm-v-short\{color:var\(--primary-text-color\)\}/);
  assert.match(css, /\.sm-v-short ha-icon\{display:none;color:var\(--hat-l-state\)\}/);
  assert.match(css, /\.sm-v-short\{display:none;[^}]*\}/);
  assert.doesNotMatch(css.match(/\.sm-v-short\{[^}]*\}/)[0], /ellipsis/, 'the narrow value never ends in an ellipsis');
  assert.match(css, /\.hat-l-line \.sm-parts\{flex:1 1 0;block-size:16px\}/, 'a part that does not fit wraps out of the one-line box');
  // No fixed full-card heights in the small sizes and only theme colours.
  assert.doesNotMatch(css, /min-height\s*:\s*(300|400)px/);
  const own = css.slice(css.indexOf(':host{display:block;block-size:100%'));
  assert.doesNotMatch(own, /#[0-9a-f]{3,8}\b|rgba?\(/i, 'small-size CSS uses theme variables only');
});

test('reload: administrator only, only with ha_sentence_manager.reload, asks first, busy while running, never another service', async t => {
  const { window, mount } = shell(t);
  const { entities, states } = contract();
  const member = smallHass({ entities, states, services: { ha_sentence_manager: { reload: {} } } });
  assert.equal(mount(member.hass, { variant: 'compact' }).shadowRoot.querySelectorAll('[data-hat-action]').length, 0);
  const old = smallHass({ admin: true, entities, states, services: { conversation: { reload: {} } } });
  assert.equal(mount(old.hass, { variant: 'compact' }).shadowRoot.querySelectorAll('[data-hat-action]').length, 0, 'no reload service, no action');

  const admin = smallHass({ admin: true, entities, states, services: { ha_sentence_manager: { reload: {} } } });
  let release;
  admin.hass.callService = (...args) => { admin.calls.services.push(plain(args)); return new Promise(done => { release = done; }); };
  const questions = [];
  let answer = false;
  window.confirm = question => { questions.push(question); return answer; };
  const card = mount(admin.hass, { variant: 'compact' });
  await flush();
  const toasts = [];
  window.addEventListener('hass-notification', event => toasts.push(event.detail.message));
  const action = card.shadowRoot.querySelector('[data-hat-action="reload"]');
  assert.ok(action && !action.disabled);
  assert.equal(text(action), 'Reload sentences');
  action.click();
  await flush();
  assert.equal(questions.length, 1);
  assert.match(questions[0], /Reload custom sentences in Assist now\?/);
  assert.deepEqual(admin.calls.services, [], 'cancelled: nothing is called');
  answer = true;
  action.focus();
  action.click();
  await flush();
  assert.equal(card.shadowRoot.querySelector('[data-hat-action="reload"]').disabled, true, 'busy while the service runs');
  card.shadowRoot.querySelector('[data-hat-action="reload"]').click();
  release({});
  await flush();
  assert.deepEqual(admin.calls.services, [['ha_sentence_manager', 'reload', {}, null, false]], 'Home Assistant adds no second message');
  assert.deepEqual(toasts, ['Sentences reloaded.']);
  const enabled = card.shadowRoot.querySelector('[data-hat-action="reload"]');
  assert.equal(enabled.disabled, false);
  assert.equal(card.shadowRoot.activeElement, enabled, 'focus returns to the action');
  admin.hass.callService = async () => { throw new Error('denied'); };
  enabled.click();
  await flush();
  assert.equal(toasts.at(-1), 'The sentences could not be reloaded. Home Assistant reported an error. Check the Home Assistant log and try again.');
  assert.equal(toasts.length, 2, 'one message for one failure');
  assert.deepEqual(admin.calls.ws, [], 'the summary never reads over WebSocket');
  const tile = mount(admin.hass, { variant: 'tile', quick_actions: [] });
  await flush();
  assert.equal(tile.shadowRoot.querySelectorAll('[data-hat-action]').length, 0, 'quick_actions: [] hides the action');
});

test('reload: not offered while the card says the integration is not set up, although the service exists', async t => {
  const { mount } = shell(t);
  const { hass } = smallHass({ admin: true, services: { ha_sentence_manager: { reload: {} } } });
  const card = mount(hass, { variant: 'compact' });
  await flush();
  assert.equal(text(card.shadowRoot.querySelector('.hat-l-value')), 'Not set up');
  assert.equal(card.shadowRoot.querySelectorAll('[data-hat-action]').length, 0);
});

test('XSS: name, title and values are escaped on every small size', async t => {
  const { mount } = shell(t);
  const { entities, states } = contract();
  states['sensor.ha_sentence_manager_wlasne_wpisy_zdan'].state = '<img src=x onerror=alert(1)>';
  for (const variant of ['button', 'tile', 'compact']) {
    const card = mount(smallHass({ entities, states }).hass, { variant, name: '<img src=x onerror=alert(1)>', title: '"><script>x</script>' });
    await flush();
    assert.equal(card.shadowRoot.querySelector('img, script'), null, variant);
    assert.equal(text(small(card).querySelector('.hat-l-name')), '<img src=x onerror=alert(1)>');
    assert.equal(text(small(card).querySelector('.hat-l-value')), 'No data', 'a non-numeric state is never shown');
    for (const element of card.shadowRoot.querySelectorAll('*')) for (const attribute of element.attributes) assert.ok(!/^on/i.test(attribute.name), attribute.name);
  }
  assert.throws(() => mount(smallHass().hass, { variant: 'tile', icon: '"><b>' }), /icon/);
});

test('tap opens the full card in the module dialog; Esc closes it and hass is forwarded', async t => {
  const { window, document, mount } = shell(t);
  const { entities, states } = contract();
  const { hass, calls } = smallHass({ entities, states });
  const card = mount(hass, { variant: 'button', title: 'Voice <i>', tabs: ['test', 'list'], appearance: 'pill', show_help: false });
  await flush();
  assert.deepEqual(calls.ws, []);
  card.shadowRoot.querySelector('[data-hat-open]').click();
  await flush();
  const dialog = document.querySelector('ha-tools-full-card-dialog-v1');
  assert.ok(dialog);
  assert.equal(dialog.shadowRoot.querySelector('#t').textContent, 'Voice <i>');
  const inner = dialog.card;
  assert.equal(inner.localName, 'ha-sentence-manager');
  assert.equal(inner._layout.variant, 'full');
  assert.equal(inner._raw.appearance, undefined, 'small-card keys are not passed to the full card');
  assert.deepEqual([...inner.shadowRoot.querySelectorAll('.tabs [data-tab]')].map(button => button.dataset.tab), ['test', 'list']);
  assert.equal(inner.shadowRoot.getElementById('tip-banner'), null);
  assert.ok(inner.shadowRoot.getElementById('test-input'), 'the Test tab opens in the dialog');
  assert.deepEqual(calls.ws.map(message => message.type), ['ha_sentence_manager/list'], 'only the full card reads sentences');
  const next = { ...hass, states: { ...hass.states } };
  card.hass = next;
  assert.equal(inner._hass, next);
  dialog.shadowRoot.querySelector('dialog').dispatchEvent(new window.Event('cancel', { cancelable: true }));
  await flush();
  assert.equal(document.querySelector('ha-tools-full-card-dialog-v1'), null);
  card.shadowRoot.querySelector('[data-hat-open]').dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter' }));
  await flush();
  assert.ok(document.querySelector('ha-tools-full-card-dialog-v1'), 'Enter opens it too');
});

test('show_header: false hides only the title row of the full card', async t => {
  const { mount } = shell(t);
  const { hass } = smallHass({ admin: true });
  const card = mount(hass, { variant: 'full', title: 'Voice' });
  await flush();
  assert.equal(text(card.shadowRoot.querySelector('.card-title')), 'Voice');
  card.setConfig({ variant: 'full', title: 'Voice', show_header: false });
  await flush();
  assert.equal(card.shadowRoot.querySelector('.card-header'), null);
  assert.ok(card.shadowRoot.querySelector('.tabs'));
});

test('switching between a small size and the full card reads sentences only for the full card', async t => {
  const { mount, errors } = shell(t);
  const { entities, states } = contract();
  const { hass, calls } = smallHass({ admin: true, entities, states });
  const card = mount(hass, { variant: 'tile' });
  await flush();
  assert.ok(small(card));
  assert.equal(calls.ws.length, 0, 'the small summary makes no call');
  card.setConfig({ type: 'custom:ha-sentence-manager' });
  await flush();
  assert.equal(small(card), null);
  assert.ok(card.shadowRoot.querySelector('.card .tabs'));
  assert.deepEqual(calls.ws.map(message => message.type), ['ha_sentence_manager/list']);
  card.setConfig({ type: 'custom:ha-sentence-manager', variant: 'button' });
  await flush();
  assert.ok(small(card));
  assert.equal(card.shadowRoot.querySelector('.card'), null);
  assert.equal(card._sentenceRefreshTimer, null, 'the background refresh stops');
  const before = calls.ws.length;
  card.hass = { ...hass, states: { ...hass.states } };
  card.ownerDocument.dispatchEvent(new card.ownerDocument.defaultView.Event('visibilitychange'));
  await flush();
  assert.equal(calls.ws.length, before, 'no reads while small');
  card.setConfig({ type: 'custom:ha-sentence-manager', default_tab: 'list' });
  await flush();
  assert.match(text(card.shadowRoot.querySelector('.tab-content')), /Sentences|SyntheticLights|No sentences|sentences/i);
  assert.equal(calls.ws.length, before + 1, 'the full card reads once again');
  assert.deepEqual(errors, []);
});

test('setConfig keeps the raw YAML, including unknown keys, for the full card and its dialog', t => {
  const { document } = shell(t);
  const card = document.createElement('ha-sentence-manager');
  const config = { type: 'custom:ha-sentence-manager', variant: 'tile', tabs: ['test'], appearance: 'flat', double_tap_action: 'none', private_option: 'PRIVATE' };
  card.setConfig(config);
  assert.equal(card._raw, config);
  assert.equal(card._layout.variant, 'tile');
  assert.deepEqual(plain(card._layout.tabs), ['test']);
  assert.equal(card._layout.default_tab, 'test');
  assert.equal(card._raw.private_option, 'PRIVATE');
});

const formNames = form => { const names = []; const walk = list => list.forEach(item => item.schema ? walk(item.schema) : names.push(item.name)); walk(form.schema); return names; };

test('editor: ha-form schema with size, title, Assist language, tabs, appearance and actions; minimal YAML', t => {
  const { window, document } = shell(t);
  const editor = window.customElements.get('ha-sentence-manager').getConfigElement();
  assert.equal(editor.localName, 'ha-sentence-manager-editor');
  const events = [];
  document.body.addEventListener('config-changed', event => events.push(plain(event.detail.config)));
  const original = { type: 'custom:ha-sentence-manager', title: 'Sentence Manager', language: 'pl', default_tab: 'ha-sentences', show_help: true };
  editor.setConfig(original);
  editor.hass = { language: 'pl', locale: { language: 'pl' } };
  document.body.append(editor);
  const form = editor.shadowRoot.querySelector('ha-form');
  const names = formNames(form);
  for (const name of ['variant', 'title', 'language', 'tabs', 'default_tab', 'quick_actions', 'show_header', 'show_help', 'show_support', 'appearance', 'accent', 'icon', 'name', 'tap_target', 'hold_action', 'double_tap_action']) assert.ok(names.includes(name), name);
  assert.equal(form.computeLabel({ name: 'variant' }), 'Rozmiar karty');
  assert.equal(form.computeLabel({ name: 'quick_actions' }), 'Szybkie akcje (maks. 3)');
  const quick = form.schema.find(item => item.name === 'content_group').schema.find(item => item.name === 'quick_actions');
  assert.deepEqual(plain(quick.selector.select.options), [{ value: 'reload', label: 'Przeładuj zdania' }]);
  assert.equal(form.data.show_support, true, 'show_support starts in its real state');
  // Choosing a size, then clearing it, restores the original YAML exactly.
  const emit = value => form.dispatchEvent(new window.CustomEvent('value-changed', { detail: { value } }));
  emit({ ...form.data, variant: 'button' });
  assert.deepEqual(events.at(-1), { ...original, variant: 'button' });
  emit({ ...form.data, variant: undefined });
  assert.deepEqual(events.at(-1), original);
  emit({ ...form.data, show_support: false, appearance: 'pill', variant: 'tile' });
  assert.deepEqual(events.at(-1), { ...original, show_support: false, appearance: 'pill', variant: 'tile' });
  emit({ ...form.data, language: '' });
  assert.equal(Object.hasOwn(events.at(-1), 'language'), false, 'an empty Assist language is removed');
});

test('editor: a minimal YAML stays minimal and legacy compact and tolerant keys survive choosing and clearing a size', t => {
  const { window, document } = shell(t);
  const editor = window.customElements.get('ha-sentence-manager').getConfigElement();
  const events = [];
  document.body.addEventListener('config-changed', event => events.push(plain(event.detail.config)));
  editor.setConfig({ type: 'custom:ha-sentence-manager' });
  document.body.append(editor);
  const form = editor.shadowRoot.querySelector('ha-form');
  const emit = value => form.dispatchEvent(new window.CustomEvent('value-changed', { detail: { value } }));
  emit({ ...form.data, variant: 'tile' });
  assert.deepEqual(events.at(-1), { type: 'custom:ha-sentence-manager', variant: 'tile' });
  emit({ ...form.data, variant: '' });
  assert.deepEqual(events.at(-1), { type: 'custom:ha-sentence-manager' });
  const legacy = { type: 'custom:ha-sentence-manager', compact: true, tabs: ['test', 'nope', 'test'], default_tab: '__proto__', show_help: 'yes' };
  editor.setConfig(legacy);
  assert.deepEqual(plain(form.data.tabs), ['test'], 'the form shows the tabs the card shows');
  emit({ ...form.data, variant: 'compact' });
  assert.deepEqual(events.at(-1), { ...legacy, variant: 'compact' });
  emit({ ...form.data, variant: '' });
  assert.deepEqual(events.at(-1), legacy);
});

test('registration: one picker entry named as in hacs.json with documentation, no window global, loading twice does not throw', t => {
  const { window } = shell(t);
  const entries = window.customCards.filter(card => card.type === 'ha-sentence-manager');
  assert.deepEqual(plain(entries), [{
    type: 'ha-sentence-manager', name: 'HA Sentence Manager', description: 'Manage voice assistant sentences and intents',
    preview: false, documentationURL: 'https://github.com/MacSiem/ha-sentence-manager',
  }]);
  assert.equal(JSON.parse(readFileSync(resolve(ROOT, 'hacs.json'), 'utf8')).name, entries[0].name, 'picker name matches hacs.json');
  assert.equal(typeof window.createCardLayoutV1, 'undefined');
  assert.equal(typeof window.smSummary, 'undefined');
  assert.doesNotThrow(() => window.eval(source));
  assert.equal(window.customCards.filter(card => card.type === 'ha-sentence-manager').length, 1);
  assert.ok(window.customElements.get('ha-sentence-manager-editor'));
});

test('the version is the same in the banner, manifest, const and package metadata', () => {
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'custom_components/ha_sentence_manager/manifest.json'), 'utf8'));
  const constants = readFileSync(resolve(ROOT, 'custom_components/ha_sentence_manager/const.py'), 'utf8');
  assert.match(source.split('\n')[0], new RegExp(`ha-sentence-manager v${manifest.version.replace(/\./g, '\\.')} `));
  assert.match(constants, new RegExp(`^VERSION = "${manifest.version.replace(/\./g, '\\.')}"$`, 'm'));
  assert.equal(manifest.version, '5.4.3');
});
