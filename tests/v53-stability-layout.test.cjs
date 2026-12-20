const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { JSDOM } = require('jsdom');

const source = readFileSync('custom_components/ha_sentence_manager/www/ha-sentence-manager.js', 'utf8');
const turn = () => new Promise(resolve => setImmediate(resolve));

function load(before) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  if (before) before(dom.window);
  dom.window.eval(source);
  return dom;
}

async function fixture({ callWS } = {}) {
  const dom = load();
  const { window } = dom;
  const card = window.document.createElement('ha-sentence-manager');
  const themes = { darkMode: false, themes: {} };
  const hass = {
    language: 'en', user: { id: 'qa', is_admin: true }, states: {}, themes, selectedTheme: null,
    callWS: callWS || (async () => []),
  };
  card.setConfig({});
  window.document.body.append(card);
  card.hass = hass;
  await turn();
  return { dom, window, card, hass, root: card.shadowRoot };
}

test('theme luminance is read only when the HA theme changes, not on every hass push', async () => {
  const { dom, window, card, hass } = await fixture();
  try {
    const original = window.getComputedStyle;
    let reads = 0;
    window.getComputedStyle = (element, ...rest) => {
      if (element === card) reads++;
      return original.call(window, element, ...rest);
    };
    for (let index = 0; index < 5; index++) {
      card.hass = { ...hass, states: { [`sensor.qa_${index}`]: { state: String(index) } } };
    }
    assert.equal(reads, 0);
    assert.equal(card.classList.contains('bento-dark'), false);

    card.hass = { ...hass, themes: { ...hass.themes, darkMode: true } };
    assert.ok(reads >= 1);
    assert.equal(card.classList.contains('bento-dark'), true);

    const afterTheme = reads;
    card.hass = { ...card.hass, selectedTheme: { theme: 'Light', dark: false } };
    assert.ok(reads > afterTheme);

    const afterSelected = reads;
    const host = window.document.createElement('div');
    window.document.body.append(host);
    host.append(card);
    assert.ok(reads > afterSelected, 'reconnection re-reads the theme');
  } finally { dom.window.close(); }
});

test('card picker registration is not duplicated when another copy already registered it', () => {
  const dom = load(window => {
    window.customCards = [{ type: 'ha-sentence-manager', name: 'Earlier copy' }, { type: 'other-card' }];
  });
  try {
    const entries = dom.window.customCards.filter(card => card && card.type === 'ha-sentence-manager');
    assert.equal(entries.length, 1);
    assert.equal(dom.window.customCards.length, 2);
  } finally { dom.window.close(); }
  const fresh = load();
  try {
    assert.equal(JSON.stringify(fresh.window.customCards.map(card => card.type)), '["ha-sentence-manager"]');
  } finally { fresh.window.close(); }
});

test('refreshing HA sentences keeps the loaded list instead of a spinner', async () => {
  let release;
  const { dom, card, root } = await fixture({
    callWS: message => message.type === 'ha_sentence_manager/list' && release === undefined
      ? Promise.resolve([])
      : new Promise(resolve => { release = resolve; }),
  });
  try {
    card._haSentences = { intents: { QaIntent: ['first'] }, lists: {} };
    card.currentTab = 'ha-sentences';
    card.render();
    release = null;
    const pending = card._loadHaSentences();
    assert.equal(root.querySelector('.loading-spinner'), null);
    assert.ok(root.querySelector('[data-toggle-intent="QaIntent"]'));
    release([{ id: 'en:QaIntent:v2_1', language: 'en', intent: 'QaIntent', sentences: ['first', 'second'] }]);
    await pending;
    assert.equal(root.querySelectorAll('.ha-sentence-item').length, 2);

    // With no data yet, the first load still shows the spinner.
    card._haSentences = null;
    release = null;
    const first = card._loadHaSentences();
    assert.ok(root.querySelector('.loading-spinner'));
    release([]);
    await first;
  } finally { dom.window.close(); }
});

test('a collapsed intent stays collapsed after a background refresh re-renders the tab', async () => {
  let items = [{ id: 'en:QaIntent:v2_1', revision: 'r1', language: 'en', intent: 'QaIntent', sentences: ['first'] }];
  const { dom, card, root } = await fixture({ callWS: async () => items });
  try {
    card.currentTab = 'ha-sentences';
    await card._reloadFromApi({ refreshGroup: true });
    const header = root.querySelector('[data-toggle-intent="QaIntent"]');
    header.click();
    assert.equal(header.getAttribute('aria-expanded'), 'false');

    items = [...items, { id: 'en:QaIntent:v2_2', revision: 'r2', language: 'en', intent: 'QaIntent', sentences: ['second'] }];
    await card._reloadFromApi({ preserveDrafts: true, background: true });
    const current = root.querySelector('[data-toggle-intent="QaIntent"]');
    const body = root.querySelector('[data-intent-body="QaIntent"]');
    assert.equal(current.getAttribute('aria-expanded'), 'false');
    assert.equal(body.style.display, 'none');
    assert.equal(body.querySelectorAll('.ha-sentence-item').length, 2);

    current.click();
    await card._reloadFromApi({ preserveDrafts: true, background: true, refreshGroup: true });
    assert.equal(root.querySelector('[data-intent-body="QaIntent"]').style.display, '');
  } finally { dom.window.close(); }
});

test('moving the card editor keeps its fields and focus instead of rebuilding them', () => {
  const dom = load();
  try {
    const { document } = dom.window;
    const editor = document.createElement('ha-sentence-manager-editor');
    editor.setConfig({ title: 'QA' });
    document.body.append(editor);
    const form = editor.shadowRoot.querySelector('ha-form');
    const host = document.createElement('div');
    document.body.append(host);
    host.append(editor);
    assert.equal(editor.shadowRoot.querySelector('ha-form'), form);
    assert.equal(form.data.title, 'QA');
  } finally { dom.window.close(); }
});

test('narrow layout: prose breaks between words, pills stay on one line', async () => {
  const { dom, root } = await fixture();
  try {
    const css = [...root.querySelectorAll('style')].map(style => style.textContent).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = selector => css.split('}').filter(rule => rule.split('{')[0].split(',').map(part => part.trim()).includes(selector));
    for (const selector of ['.card', 'button', '.sentence-content', '.sentence-read-error']) {
      const found = rules(selector);
      assert.ok(found.length, selector);
      for (const rule of found) assert.doesNotMatch(rule, /overflow-wrap:\s*anywhere|word-break:\s*break-all/, selector);
    }
    assert.ok(rules('.card').some(rule => /overflow-wrap:\s*break-word/.test(rule)));
    for (const selector of ['.badge', '.status-badge', '.count-badge', '.header-badge', '.slot-badge']) {
      assert.ok(rules(selector).some(rule => /white-space:\s*nowrap/.test(rule) && /flex:\s*0 0 auto/.test(rule)), selector);
    }
    assert.ok(rules('.intent-name').some(rule => /min-width:\s*0/.test(rule)));
    assert.ok(rules('.intent-header').some(rule => /flex-wrap:\s*wrap/.test(rule)));
  } finally { dom.window.close(); }
});

test('editor form actions wrap and keep button labels intact (D1)', () => {
  const rule = (selector) => {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp('(?:^|\\n)\\s*' + escaped + '\\s*\\{([^}]*)\\}').exec(source.slice(source.indexOf('5.4.2 editor actions')));
    assert.ok(match, `missing rule ${selector}`);
    return match[1];
  };
  assert.match(rule('.form-actions'), /flex-wrap:\s*wrap/);
  assert.match(rule('.form-actions .btn'), /white-space:\s*nowrap/);
  assert.match(rule('.form-actions .btn-primary'), /width:\s*auto/);
  assert.match(rule('.form-actions .btn-primary'), /flex:\s*1 1 \d+px/);
});
