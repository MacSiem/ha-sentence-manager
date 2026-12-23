'use strict';
// 5.4.3: messages of the card stay long enough to be read, are announced by a screen
// reader, replace each other and never outlive the account. Synthetic data only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(resolve(__dirname, '..', 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js'), 'utf8');
const wait = (ms = 5) => new Promise(done => setTimeout(done, ms));

async function setup(t, language = 'en') {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/' });
  const { window } = dom;
  t.after(() => window.close());
  window.scrollTo = () => {};
  // Timers of the messages run only when the test says so.
  const timers = new Map();
  const { setTimeout: set, clearTimeout: clear } = window;
  let serial = -1;
  window.setTimeout = (run, ms, ...rest) => { if (!(ms >= 3000)) return set(run, ms, ...rest); timers.set(--serial, { run, ms }); return serial; };
  window.clearTimeout = id => { if (!timers.delete(id)) clear(id); };
  window.eval(source);
  const hass = {
    user: { id: 'admin', is_admin: true }, language, locale: { language }, config: { language: 'en' }, states: {}, entities: {}, services: {}, themes: {},
    connection: { connected: true, addEventListener() {}, removeEventListener() {} }, callWS: async () => [],
  };
  const card = window.document.createElement('ha-sentence-manager');
  card.setConfig({ type: 'custom:ha-sentence-manager', default_tab: 'list' });
  window.document.body.append(card);
  card.hass = hass;
  await wait();
  const shown = () => [...card.shadowRoot.querySelectorAll('.notification')];
  return { card, hass, timers, shown, window };
}

for (const [language, label] of [['en', 'Close message'], ['pl', 'Zamknij komunikat']]) test(`an error is an alert with a close button (${language})`, async t => {
  const f = await setup(t, language);
  f.card.showNotification('Broken', 'error');
  const [box] = f.shown();
  assert.equal(box.getAttribute('role'), 'alert');
  assert.equal(box.querySelector('span').textContent, 'Broken');
  assert.ok([...f.timers.values()][0].ms >= 12000);
  const close = box.querySelector('button');
  assert.equal(close.type, 'button');
  assert.equal(close.getAttribute('aria-label'), label);
  close.focus();
  close.click();
  assert.equal(f.shown().length, 0);
  assert.equal(f.timers.size, 0);
  assert.equal(f.card.shadowRoot.activeElement?.dataset.tab, 'list', 'the focus stays in the card');
});

test('a confirmation is a status and its time depends on its length', async t => {
  const f = await setup(t);
  for (const type of ['success', 'info']) {
    f.card.showNotification('Saved', type);
    assert.equal(f.shown()[0].getAttribute('role'), 'status');
    assert.equal(f.shown()[0].querySelector('button'), null);
    assert.equal([...f.timers.values()][0].ms, 4000);
    f.card.showNotification('x'.repeat(200), type);
    assert.ok([...f.timers.values()][0].ms >= 12000);
  }
  [...f.timers.values()][0].run();
  assert.equal(f.shown().length, 0);
});

test('a new message replaces the previous one together with its timer', async t => {
  const f = await setup(t);
  f.card.showNotification('one', 'error');
  f.card.showNotification('two', 'success');
  f.card.showNotification('three', 'error');
  assert.deepEqual(f.shown().map(box => box.querySelector('span').textContent), ['three']);
  assert.equal(f.timers.size, 1);
});

test('a refresh, another tab and another language keep an error on screen', async t => {
  const f = await setup(t);
  f.card.showNotification('one', 'error');
  const [box] = f.shown();
  f.card.hass = { ...f.hass, states: { 'light.a': { state: 'on', attributes: {} } } };
  f.card.shadowRoot.querySelector('[data-tab="export"]').click();
  f.card.hass = { ...f.hass, language: 'pl' };
  await wait();
  assert.deepEqual(f.shown(), [box]);
  assert.equal(f.timers.size, 1);
});

for (const [name, leave] of [['another account', f => { f.card.hass = { ...f.hass, user: { id: 'other', is_admin: true } }; }], ['leaving the dashboard', f => f.card.remove()]])
  test(`${name} ends the message and its timer`, async t => {
    const f = await setup(t);
    f.card.showNotification('one', 'error');
    leave(f);
    await wait();
    assert.equal(f.shown().length, 0);
    assert.equal(f.timers.size, 0);
  });

test('the text keeps 4.5:1 on its own fixed colours and a confirmation lets clicks through', () => {
  const luminance = hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((sum, v, index) => sum + v * [0.2126, 0.7152, 0.0722][index], 0);
  assert.match(source, /:host \.notification \{[^}]*color:#fff;/);
  for (const type of ['success', 'info', 'error']) {
    const rule = source.match(new RegExp(`:host \\.notification-${type} \\{([^}]*)\\}`))[1];
    const ratio = 1.05 / (luminance(rule.match(/background:(#[0-9a-f]{6})/)[1]) + 0.05);
    assert.ok(ratio >= 4.5, `${type} ${ratio.toFixed(2)}:1`);
    assert.equal(rule.includes('pointer-events:none'), type !== 'error');
  }
});
