'use strict';
// 5.4.1: card layout module 1.0.3 (the full-card window shows the title once,
// traps focus, keeps the page inert, returns focus) and Home Assistant's
// toolbar on the sidebar panel on narrow screens. Synthetic hass only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM, VirtualConsole } = require('jsdom');
const installDialogHarness = require('./helpers/native-dialog.cjs');

const ROOT = resolve(__dirname, '..');
const ENTRY = 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js';
const source = readFileSync(resolve(ROOT, ENTRY), 'utf8');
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
  installDialogHarness(window);
  window.eval(source);
  t.after(() => window.close());
  return { window, document: window.document, errors };
}

function hassFor({ admin = true, language = 'en', dockedSidebar = 'docked' } = {}) {
  return {
    user: { id: admin ? 'admin-a' : 'member-b', is_admin: admin, name: 'User' },
    language, locale: { language }, dockedSidebar,
    config: { components: ['ha_sentence_manager'] },
    themes: { darkMode: false, themes: {} }, entities: {}, states: {},
    services: { ha_sentence_manager: { reload: {} } },
    callWS: async () => [], callService: async () => ({}),
    connection: { subscribeEvents: async () => () => {}, socket: { readyState: 1 } },
  };
}

const PANEL = { component_name: 'custom', title: 'Sentence Manager', url_path: 'ha-sentence-manager',
  config: { _panel_custom: { name: 'ha-sentence-manager', embed_iframe: false } } };

// Home Assistant's panel_custom sets hass, narrow, route and panel on the
// element (never setConfig), and sets them before connecting it.
function panel(document, { hass = hassFor(), narrow = true, title = PANEL.title, connectFirst = false } = {}) {
  const el = document.createElement('ha-sentence-manager');
  if (connectFirst) document.body.append(el);
  el.hass = hass;
  el.narrow = narrow;
  el.route = { prefix: '/ha-sentence-manager', path: '' };
  el.panel = { ...PANEL, title };
  if (!connectFirst) document.body.append(el);
  return el;
}

const toolbar = el => el.shadowRoot.querySelector('.hat-panel-toolbar');
const cardStyled = el => [...el.shadowRoot.children].some(node => node.localName === 'style');

test('narrow sidebar panel: Home Assistant toolbar with the menu button and the title once', async t => {
  for (const connectFirst of [false, true]) {
    const { document } = shell(t);
    const el = panel(document, { connectFirst });
    await flush();
    const bar = toolbar(el);
    assert.ok(bar, `toolbar (connectFirst=${connectFirst})`);
    assert.equal(el.shadowRoot.firstElementChild, bar, 'toolbar first');
    assert.ok(bar.querySelector('ha-menu-button'));
    assert.equal(bar.querySelector('ha-menu-button').narrow, true);
    assert.equal(text(bar.querySelector('.hat-panel-title')), 'Sentence Manager');
    assert.equal(el.shadowRoot.querySelector('.card-header'), null, 'the card title is not repeated under the toolbar');
    assert.ok(el.shadowRoot.querySelector('.tabs'), 'the card itself renders');
    assert.ok(cardStyled(el), 'the card styles are applied with the toolbar in place');
  }
});

test('wide panel has no toolbar and keeps the card title; the toolbar follows narrow and a hidden sidebar', async t => {
  const { document } = shell(t);
  const el = panel(document, { narrow: false });
  await flush();
  assert.equal(toolbar(el), null);
  assert.equal(text(el.shadowRoot.querySelector('.card-title')), 'Sentence Manager');
  el.narrow = true;
  await flush();
  assert.ok(toolbar(el));
  assert.equal(el.shadowRoot.querySelector('.card-header'), null);
  el.narrow = false;
  await flush();
  assert.equal(toolbar(el), null);
  assert.equal(text(el.shadowRoot.querySelector('.card-title')), 'Sentence Manager');
  el.hass = { ...el.hass, dockedSidebar: 'always_hidden' };
  await flush();
  assert.ok(toolbar(el), 'sidebar hidden in the profile');
  assert.equal(el.shadowRoot.querySelectorAll('.hat-panel-toolbar').length, 1, 'one toolbar');
  assert.equal(el.shadowRoot.querySelector('.card-header'), null);
});

test('the panel toolbar keeps a sidebar title of your own; a card never gets a toolbar', async t => {
  const { document } = shell(t);
  const own = panel(document, { title: 'Zdania głosowe' });
  await flush();
  assert.equal(text(toolbar(own).querySelector('.hat-panel-title')), 'Zdania głosowe');
  const card = document.createElement('ha-sentence-manager');
  card.setConfig({ type: 'custom:ha-sentence-manager', title: 'Voice' });
  document.body.append(card);
  card.hass = hassFor();
  card.narrow = true;
  await flush();
  assert.equal(toolbar(card), null);
  assert.equal(text(card.shadowRoot.querySelector('.card-title')), 'Voice');
});

test('tile tap opens the full card in a window with the title once; the card is not enlarged in place', async t => {
  const { window, document } = shell(t);
  for (const variant of ['button', 'tile', 'compact']) {
    const card = document.createElement('ha-sentence-manager');
    card.setConfig({ type: 'custom:ha-sentence-manager', variant, title: 'Voice' });
    document.body.append(card);
    card.hass = hassFor();
    await flush();
    const open = card.shadowRoot.querySelector('[data-hat-open]');
    open.focus();
    open.click();
    await flush();
    const dialog = document.querySelector('ha-tools-full-card-dialog-v1');
    assert.ok(dialog, variant);
    assert.equal(dialog.shadowRoot.querySelector('dialog').getAttribute('aria-modal'), 'true');
    assert.equal(text(dialog.shadowRoot.querySelector('#t')), 'Voice', 'the window header carries the title');
    const inner = dialog.card;
    assert.equal(inner._raw.show_title, false);
    assert.equal(inner.shadowRoot.querySelector('.card-header'), null, 'the full card inside does not repeat it');
    assert.ok(inner.shadowRoot.querySelector('.tabs'));
    assert.equal(card._layout.variant, variant, 'the small card keeps its size');
    assert.ok(card.shadowRoot.querySelector('.hat-l'), 'the small card keeps its summary');
    assert.equal(card.shadowRoot.querySelector('.tabs'), null, 'no full card in place');
    assert.equal(card.inert, true, 'the page behind the window is inert');
    dialog.shadowRoot.querySelector('[data-close]').click();
    await flush();
    assert.equal(document.querySelector('ha-tools-full-card-dialog-v1'), null);
    assert.equal(card.inert, false);
    assert.equal(card.shadowRoot.activeElement, card.shadowRoot.querySelector('[data-hat-open]'), 'focus returns to the card');
    card.remove();
    window.history.replaceState(null, '', window.location.href);
  }
});

test('the full card shows its title unless show_title is false', async t => {
  const { document } = shell(t);
  const card = document.createElement('ha-sentence-manager');
  card.setConfig({ type: 'custom:ha-sentence-manager', title: 'Voice' });
  document.body.append(card);
  card.hass = hassFor();
  await flush();
  assert.equal(text(card.shadowRoot.querySelector('.card-title')), 'Voice');
  card.setConfig({ type: 'custom:ha-sentence-manager', title: 'Voice', show_title: false });
  await flush();
  assert.equal(card.shadowRoot.querySelector('.card-header'), null);
  assert.ok(card.shadowRoot.querySelector('.tabs'));
});

test('household member: administrator actions are greyed with the reason and do nothing; Test stays match-only', async t => {
  const { document } = shell(t);
  const tile = document.createElement('ha-sentence-manager');
  tile.setConfig({ type: 'custom:ha-sentence-manager', variant: 'compact' });
  document.body.append(tile);
  tile.hass = hassFor({ admin: false });
  await flush();
  assert.equal(tile.shadowRoot.querySelector('[data-hat-action]'), null, 'no reload action on the small card');
  const card = document.createElement('ha-sentence-manager');
  card.setConfig({ type: 'custom:ha-sentence-manager' });
  document.body.append(card);
  const hass = hassFor({ admin: false });
  card.hass = hass;
  await flush();
  // The Editor tab only held the read-only notice and is left out (5.4.1).
  assert.deepEqual([...card.shadowRoot.querySelectorAll('.tab-btn')].map(button => button.dataset.tab), ['ha-sentences', 'list', 'test', 'export', 'actions']);
  const seen = [];
  for (const tab of ['ha-sentences', 'list', 'test', 'export']) {
    card.shadowRoot.querySelector(`.tab-btn[data-tab="${tab}"]`).click();
    await flush();
    const content = card.shadowRoot.querySelector('.tab-content');
    for (const id of ['import-ha-btn', 'save-btn', 'new-sentence-btn', 'import-yaml-btn', 'yaml-input', 'trigger-input']) {
      assert.equal(content.querySelector('#' + id), null, `${tab}: ${id} left out`);
    }
    assert.equal(content.querySelector('[data-edit], [data-delete]'), null, `${tab}: no working edit or delete`);
    for (const button of content.querySelectorAll('button[data-sm-admin-only]')) {
      assert.equal(button.disabled, true, `${tab}: greyed`);
      const reason = content.querySelector('#' + button.getAttribute('aria-describedby'));
      assert.ok(reason && !reason.hidden, `${tab}: the reason is visible`);
      assert.match(text(reason), /Only an administrator can create, change or delete sentences/);
      button.click();
    }
    seen.push(...[...content.querySelectorAll('button')].filter(button => button.disabled && !button.hasAttribute('data-sm-admin-only')).map(button => `${tab}:${button.id}`));
  }
  // The report download waits for data; it is not an administrator action.
  assert.deepEqual(seen.filter(entry => !entry.endsWith(':download-sentence-report-btn')), []);
  card.shadowRoot.querySelector('.tab-btn[data-tab="test"]').click();
  await flush();
  assert.match(text(card.shadowRoot.querySelector('.tab-content')), /Nothing is executed/);
});

// Owner review 5.4.1: tab rows, a one-row collapsed help banner, and no
// Editor tab for a household member. JSDOM has no layout; the widths are
// checked on the live fit (390 and 1280 px).
const fullCard = async (document, config, hass) => {
  const card = document.createElement('ha-sentence-manager');
  card.setConfig({ type: 'custom:ha-sentence-manager', ...config });
  document.body.append(card);
  card.hass = hass;
  await flush();
  return card;
};
const tabsOf = card => [...card.shadowRoot.querySelectorAll('.tabs .tab-btn')].map(button => button.dataset.tab);
const activeOf = card => card.shadowRoot.querySelector('.tabs [aria-pressed="true"]')?.dataset.tab;

test('narrow cards wrap the tabs into even rows without scrolling; the collapsed help banner is one row', async t => {
  const { document } = shell(t);
  const card = await fullCard(document, {}, hassFor());
  const css = [...card.shadowRoot.children].find(node => node.localName === 'style').textContent;
  const block = css.match(/\/\* 5\.4\.1 tab rows \*\/([\s\S]*?)\/\* end 5\.4\.1 tab rows \*\//)[1];
  assert.match(block, /@container ha-tools-card \(280px <= width < 700px\)/);
  assert.match(block, /grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/, 'six tabs as 3 + 3, five as 3 + 2');
  assert.match(block, /nth-child\(4\):last-child[^{]*\{ grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/, 'four tabs as 2 + 2');
  assert.match(block, /overflow-x:visible !important/, 'no horizontal scroll');
  assert.match(block, /white-space:normal !important/, 'a long label wraps inside its cell instead of being cut off');
  assert.ok(css.lastIndexOf('5.4.1 tab rows') > css.lastIndexOf('.tabs { flex-wrap:nowrap'), 'after the one-line rule it overrides');
  assert.match(block, /\.tip-banner \{ padding-block:0 !important; \}/);
  assert.match(block, /\.tip-banner\[open\] \{ padding-bottom:14px !important; \}/);
  assert.match(block, /\.tip-banner > \.tip-banner-title \{ box-sizing:border-box; min-height:44px; margin:0; padding-block:11px; line-height:22px;/);
  assert.equal(card.shadowRoot.getElementById('tip-banner').open, false);
  // Tab content 16 px below the tabs, at the card's padding, on every tab.
  assert.match(block, /:host \.tabs:not\(\[hidden\]\) \{ margin-bottom:16px !important; \}/);
  assert.match(block, /:host \.tab-panel \{ padding:0 !important; \}/);
  assert.match(block, /:host \.tab-panel > \.ha-sentences-section, :host \.tab-panel > \.test-section \{ padding:0 !important; \}/);
  assert.match(block, /> h2:first-child \{ margin-top:0 !important; \}/);
});

test('household member: no Editor tab; a default or remembered Editor tab opens the next tab and comes back with the role', async t => {
  const { document } = shell(t);
  const member = hassFor({ admin: false }), admin = hassFor({ admin: true });
  const byDefault = await fullCard(document, { default_tab: 'editor' }, member);
  assert.deepEqual(tabsOf(byDefault), ['ha-sentences', 'list', 'test', 'export', 'actions']);
  assert.equal(activeOf(byDefault), 'ha-sentences');
  assert.equal(byDefault.shadowRoot.querySelector('.ht-tab-picker select, #ha-tools-tab-picker')?.querySelector('option[value="editor"]') ?? null, null);
  byDefault.hass = admin;
  await flush();
  assert.equal(activeOf(byDefault), 'editor', 'the configured default comes back for an administrator');

  const remembered = await fullCard(document, {}, admin);
  remembered.shadowRoot.querySelector('.tab-btn[data-tab="editor"]').click();
  await flush();
  remembered.hass = member;
  await flush();
  assert.equal(activeOf(remembered), 'ha-sentences');
  assert.equal(remembered.shadowRoot.querySelector('#trigger-input'), null);
  remembered.hass = admin;
  await flush();
  assert.equal(activeOf(remembered), 'editor', 'the remembered Editor tab returns with the role');

  remembered.hass = member;
  await flush();
  remembered.shadowRoot.querySelector('.tab-btn[data-tab="list"]').click();
  await flush();
  remembered.hass = admin;
  await flush();
  assert.equal(activeOf(remembered), 'list', 'a tab the member chose is kept');

  const only = await fullCard(document, { tabs: ['editor'] }, member);
  assert.deepEqual(tabsOf(only), ['editor'], 'an Editor-only card keeps its tab with the read-only notice');
  assert.match(text(only.shadowRoot.querySelector('.tab-content')), /administrator/i);
});
