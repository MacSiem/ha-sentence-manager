'use strict';
// 5.4.2: one tap is one request for save, delete, import and Undo; Undo for
// 30 seconds restores a deleted entry exactly; household members see the
// administrator controls greyed with the reason; the main action stays
// reachable at 390 px; Test still executes nothing. Synthetic hass only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const ENTRY = resolve(__dirname, '..', 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js');
const source = readFileSync(ENTRY, 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const text = node => node?.textContent.replace(/\s+/g, ' ').trim();
const turn = () => new Promise(done => setImmediate(done));
const flush = async () => { for (let index = 0; index < 6; index++) await turn(); };

const STORED = [
  { id: 'en__SyntheticLights__a1', revision: 'r1', language: 'en', intent: 'SyntheticLights',
    sentences: ['turn on the synthetic lamp', 'lights [on|up] in {area}'], slots: { area: 'string', mode: 'bright' }, response: 'default' },
  { id: 'en__SyntheticBlinds__b2', revision: 'r2', language: 'en', intent: 'SyntheticBlinds', sentences: ['close the synthetic blinds'], slots: {}, response: '' },
];

function shell(t, { admin = true, language = 'en', hold = null } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  window.scrollTo = () => {};
  const confirms = [];
  window.confirm = question => { confirms.push(question); return true; };
  // Timers of 30 s are collected so the test can let them expire.
  const longTimers = [];
  const nativeTimeout = window.setTimeout.bind(window);
  window.setTimeout = (fn, ms, ...args) => {
    if (ms === 30000) { longTimers.push(fn); return -longTimers.length; }
    return nativeTimeout(fn, ms, ...args);
  };
  window.eval(source);
  t.after(() => window.close());
  let stored = plain(STORED);
  const calls = [];
  const hass = {
    user: { id: admin ? 'admin-a' : 'member-b', is_admin: admin, name: 'User' },
    language, locale: { language }, config: { language, components: ['ha_sentence_manager'] },
    themes: { darkMode: false, themes: {} }, entities: {}, states: {}, services: {},
    callWS: async message => {
      calls.push(plain(message));
      if (hold && hold.type === message.type) await hold.promise;
      switch (message.type) {
        case 'ha_sentence_manager/list': return plain(stored);
        case 'ha_sentence_manager/delete': stored = stored.filter(item => item.id !== message.sentence_id); return { ok: true };
        case 'ha_sentence_manager/create': {
          const { type, ...payload } = message;
          const id = `${payload.language}__${payload.intent}__n${calls.length}`;
          stored.push({ id, revision: `n${calls.length}`, ...payload });
          return { ok: true, id };
        }
        case 'ha_sentence_manager/reload': return { ok: true };
        case 'conversation/agent/homeassistant/debug': return { results: [null] };
        default: return [];
      }
    },
    callService: async (...args) => { calls.push({ service: plain(args) }); return {}; },
    connection: { subscribeEvents: async () => () => {}, socket: { readyState: 1 } },
  };
  const card = window.document.createElement('ha-sentence-manager');
  return { window, document: window.document, card, hass, calls, confirms, longTimers, stored: () => stored };
}

async function mount(env, tab) {
  env.card.setConfig({ type: 'custom:ha-sentence-manager', default_tab: tab });
  env.document.body.append(env.card);
  env.card.hass = env.hass;
  await flush();
}

const writes = calls => calls.filter(call => /\/(create|update|delete)$/.test(call.type || ''));
const deferred = () => { let release; const promise = new Promise(done => { release = done; }); return { promise, release }; };

test('save: a double tap sends one create and the button is busy meanwhile', async t => {
  const hold = deferred();
  const env = shell(t, { hold: { type: 'ha_sentence_manager/create', promise: hold.promise } });
  await mount(env, 'editor');
  const root = env.card.shadowRoot;
  root.querySelector('#trigger-input').value = 'synthetic new sentence';
  root.querySelector('#intent-input').value = 'SyntheticNew';
  const save = root.querySelector('#save-btn');
  save.click();
  save.click();
  await flush();
  assert.equal(save.disabled, true, 'busy while the request runs');
  assert.equal(save.getAttribute('aria-busy'), 'true');
  root.querySelector('#save-btn').click();
  hold.release();
  await flush();
  assert.equal(writes(env.calls).length, 1, 'one tap, one request');
  assert.equal(root.querySelector('#save-btn').disabled, false);
});

test('delete: a double tap asks once and sends one delete', async t => {
  const hold = deferred();
  const env = shell(t, { hold: { type: 'ha_sentence_manager/delete', promise: hold.promise } });
  await mount(env, 'list');
  const button = env.card.shadowRoot.querySelector('[data-delete]');
  button.click();
  button.click();
  await flush();
  hold.release();
  await flush();
  assert.equal(env.confirms.length, 1);
  assert.equal(writes(env.calls).filter(call => call.type.endsWith('/delete')).length, 1);
});

test('Undo within 30 seconds restores the deleted entry exactly, one tap one request', async t => {
  const env = shell(t);
  await mount(env, 'list');
  const target = STORED[0];
  const index = [...env.card.shadowRoot.querySelectorAll('[data-delete]')].findIndex(
    node => text(node.closest('.sentence-item').querySelector('.sentence-trigger')) === target.sentences[0]);
  env.card.shadowRoot.querySelectorAll('[data-delete]')[index].click();
  await flush();
  assert.ok(!env.stored().some(item => item.id === target.id), 'deleted');
  const bar = env.card.shadowRoot.querySelector('.sm-undo');
  assert.ok(bar, 'the Undo bar is shown');
  assert.equal(bar.getAttribute('role'), 'status');
  assert.equal(text(bar.querySelector('span')), 'Sentence deleted. You can undo this for 30 seconds.');
  assert.equal(text(bar.querySelector('button')), 'Undo');
  const undo = bar.querySelector('button');
  undo.click();
  undo.click();
  await flush();
  const creates = env.calls.filter(call => call.type === 'ha_sentence_manager/create');
  assert.equal(creates.length, 1, 'one tap, one request');
  const { type, ...payload } = creates[0];
  assert.deepEqual(payload, { language: target.language, intent: target.intent, sentences: target.sentences, slots: target.slots, response: target.response });
  assert.equal(env.card.shadowRoot.querySelector('.sm-undo'), null, 'the offer ends after Undo');
  const restored = env.stored().find(item => item.intent === target.intent);
  assert.deepEqual(plain([restored.sentences, restored.slots, restored.response]), [target.sentences, target.slots, target.response]);
  assert.match(text(env.card.shadowRoot.querySelector('.sentences-list')), /turn on the synthetic lamp/);
});

test('Undo ends after 30 seconds and on an account or role change', async t => {
  const env = shell(t, { language: 'pl' });
  await mount(env, 'list');
  env.card.shadowRoot.querySelector('[data-delete]').click();
  await flush();
  const bar = env.card.shadowRoot.querySelector('.sm-undo');
  assert.equal(text(bar.querySelector('span')), 'Zdanie usunięte. Możesz to cofnąć przez 30 sekund.');
  assert.equal(text(bar.querySelector('button')), 'Cofnij');
  assert.equal(env.longTimers.length, 1, 'one 30-second timer');
  env.longTimers[0]();
  assert.equal(env.card.shadowRoot.querySelector('.sm-undo'), null, 'gone after 30 seconds');

  env.card.shadowRoot.querySelector('[data-delete]').click();
  await flush();
  const late = env.card.shadowRoot.querySelector('.sm-undo button');
  assert.ok(late);
  env.card.hass = { ...env.hass, user: { id: 'admin-a', is_admin: false, name: 'User' } };
  await flush();
  assert.equal(env.card.shadowRoot.querySelector('.sm-undo'), null, 'a role change ends the offer');
  late.click();
  await flush();
  assert.equal(env.calls.filter(call => call.type === 'ha_sentence_manager/create').length, 0, 'nothing restored after the change');
});

test('import: a double tap imports every row once', async t => {
  const hold = deferred();
  const env = shell(t, { hold: { type: 'ha_sentence_manager/create', promise: hold.promise } });
  await mount(env, 'export');
  const root = env.card.shadowRoot;
  root.querySelector('#yaml-input').value = '- trigger: "synthetic one"\n  intent: "SyntheticOne"\n- trigger: "synthetic two"\n  intent: "SyntheticTwo"\n';
  const button = root.querySelector('#import-yaml-btn');
  button.click();
  button.click();
  await flush();
  assert.equal(root.querySelector('#import-yaml-btn').disabled, true, 'busy while importing');
  root.querySelector('#import-yaml-btn').click();
  hold.release();
  await flush();
  assert.equal(env.calls.filter(call => call.type === 'ha_sentence_manager/create').length, 2);
});

test('household member: Edit, Delete and Import are greyed with the reason and send nothing', async t => {
  for (const language of ['en', 'pl']) {
    const env = shell(t, { admin: false, language });
    await mount(env, 'list');
    const root = env.card.shadowRoot;
    const reason = root.querySelector('#sm-admin-reason-list');
    assert.match(text(reason), language === 'pl' ? /Tylko administrator może tworzyć, zmieniać i usuwać zdania/ : /Only an administrator can create, change or delete sentences/);
    const greyed = [...root.querySelectorAll('.sentence-actions button')];
    assert.equal(greyed.length, STORED.length * 2, 'Edit and Delete on every row');
    for (const button of greyed) {
      assert.equal(button.disabled, true);
      assert.equal(button.getAttribute('aria-describedby'), 'sm-admin-reason-list');
      assert.equal(button.hasAttribute('data-delete') || button.hasAttribute('data-edit'), false);
      button.click();
    }
    root.querySelector('.tab-btn[data-tab="export"]').click();
    await flush();
    const importButton = root.querySelector('[data-sm-admin-only] button[data-sm-admin-only]');
    assert.equal(importButton.disabled, true);
    assert.equal(text(importButton), language === 'pl' ? 'Importuj zdania' : 'Import Sentences');
    assert.ok(root.querySelector('#sm-admin-reason-import'));
    assert.equal(root.querySelector('#yaml-input'), null);
    importButton.click();
    await flush();
    assert.deepEqual(writes(env.calls), [], `${language}: no write request`);
    assert.equal(root.querySelector('.sm-undo'), null);
  }
});

test('390 px: Save is the first action, the actions wrap to full width and the Undo bar fits', async t => {
  const env = shell(t);
  await mount(env, 'editor');
  const root = env.card.shadowRoot;
  const actions = root.querySelector('.form-actions');
  assert.equal(actions.firstElementChild.id, 'save-btn', 'Save comes first');
  assert.equal(actions.closest('[hidden], [inert]'), null, 'not hidden');
  const css = [...root.querySelectorAll('style')].map(node => node.textContent).join('\n');
  assert.match(css, /@container \(max-width: 560px\) \{[^{}]*\{[^}]*\}\s*\.form-actions \{ flex-wrap: wrap; \}\s*\.form-actions \.btn \{ width: 100%;/,
    'below 560 px the actions wrap and take the full width');
  const undoRule = css.match(/\.sm-undo \{([^}]*)\}/)[1];
  assert.match(undoRule, /inset-inline:12px/);
  assert.match(undoRule, /max-width:480px/);
  assert.match(undoRule, /flex-wrap:wrap/);
  assert.doesNotMatch(undoRule, /(?:^|;)\s*(?:min-)?width:\s*\d/, 'no fixed width');
});

test('Test still only checks the match and executes nothing', async t => {
  const env = shell(t);
  await mount(env, 'test');
  const root = env.card.shadowRoot;
  const input = root.querySelector('#test-ha-input') || root.querySelector('.tryit-input, input[type="text"]');
  input.value = 'turn on the synthetic lamp';
  root.querySelector('#test-ha-btn').click();
  await flush();
  const types = env.calls.map(call => call.type || 'service');
  assert.ok(types.includes('conversation/agent/homeassistant/debug'));
  assert.equal(types.filter(type => type === 'service' || type === 'conversation/process').length, 0);
  assert.deepEqual(writes(env.calls), []);
});
