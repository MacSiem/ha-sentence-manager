'use strict';
// 5.4.3: a card left open while the integration is unloaded says so in the
// user's language instead of showing the server text. Synthetic hass only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const source = readFileSync(resolve(__dirname, '..', 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js'), 'utf8');
const turn = () => new Promise(done => setImmediate(done));
const flush = async () => { for (let index = 0; index < 6; index++) await turn(); };
const WORDS = { en: 'Sentence Manager is not loaded.', pl: 'Sentence Manager nie jest załadowany.' };
const notLoaded = () => ({ code: 'not_loaded', translation_key: 'not_loaded', message: 'server text' });

function shell(t, language) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.scrollTo = () => {};
  window.confirm = () => true;
  window.console.warn = () => {};
  window.eval(source);
  t.after(() => window.close());
  const state = { loaded: true };
  const hass = {
    user: { id: 'admin-a', is_admin: true }, language, locale: { language },
    config: { language, components: ['ha_sentence_manager'] },
    themes: { darkMode: false, themes: {} }, entities: {}, states: {}, services: {},
    callWS: async message => {
      if (!message.type.startsWith('ha_sentence_manager/')) return {};
      if (!state.loaded) throw notLoaded();
      return message.type.endsWith('/list')
        ? [{ id: 'en:A:1', revision: 'r', language: 'en', intent: 'A', sentences: ['synthetic'], slots: {}, response: '' }]
        : { ok: true };
    },
    connection: { subscribeEvents: async () => () => {}, socket: { readyState: 1 } },
  };
  const card = window.document.createElement('ha-sentence-manager');
  const toasts = [];
  card.showNotification = message => toasts.push(message);
  const mount = async tab => {
    card.setConfig({ type: 'custom:ha-sentence-manager', default_tab: tab });
    window.document.body.append(card);
    card.hass = hass;
    await flush();
  };
  return { card, state, toasts, mount };
}

for (const language of ['en', 'pl']) {
  test(`not loaded (${language}): save, delete, import and list say what happened`, async t => {
    const env = shell(t, language);
    await env.mount('editor');
    env.state.loaded = false;
    const root = env.card.shadowRoot;
    root.querySelector('#trigger-input').value = 'synthetic new';
    root.querySelector('#intent-input').value = 'SyntheticNew';
    root.querySelector('#save-btn').click();
    await flush();
    assert.ok(env.toasts.at(-1).includes(WORDS[language]), env.toasts.at(-1));

    await env.card.deleteSentence('en:A:1');
    assert.ok(env.toasts.at(-1).includes(WORDS[language]), env.toasts.at(-1));
    assert.ok(env.card._importFailureReason('not_loaded').startsWith(WORDS[language]));

    await env.card._reloadFromApi();
    await flush();
    const alert = env.card.shadowRoot.querySelector('.sentence-read-error').textContent;
    assert.ok(alert.includes(WORDS[language]), alert);
    assert.ok(!alert.includes('server text'));
  });
}

for (const language of ['en', 'pl']) test(`small card: a failed reload shows one message with the reason (${language})`, async t => {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  t.after(() => dom.window.close());
  const { window } = dom;
  window.confirm = () => true;
  window.eval(source);
  const card = window.document.createElement('ha-sentence-manager');
  const toasts = [];
  window.addEventListener('hass-notification', event => toasts.push(event.detail.message));
  card.setConfig({ type: 'custom:ha-sentence-manager', variant: 'compact' });
  window.document.body.append(card);
  card.hass = {
    user: { id: 'admin-a', is_admin: true }, language, locale: { language }, config: { language, components: [] },
    themes: { darkMode: false, themes: {} }, states: { 'sensor.count': { state: 'unavailable', attributes: {} } },
    entities: { 'sensor.count': { entity_id: 'sensor.count', platform: 'ha_sentence_manager', translation_key: 'sentence_count' } },
    services: { ha_sentence_manager: { reload: {} } }, callWS: async () => ({}),
    // Like Home Assistant: its own message unless the caller turns it off.
    callService: async (domain, service, data, target, notifyOnError = true) => {
      if (notifyOnError) toasts.push('Home Assistant message');
      throw { code: 'service_validation_error', translation_key: 'not_loaded', message: 'server text' };
    },
  };
  await flush();
  card.shadowRoot.querySelector('[data-hat-action="reload"]').click();
  await flush();
  assert.equal(toasts.length, 1);
  assert.ok(toasts[0].includes(WORDS[language]), toasts[0]);
  assert.match(toasts[0], language === 'pl' ? /^Nie udało się przeładować zdań\./ : /^The sentences could not be reloaded\./);
});
