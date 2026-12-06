'use strict';
// The Test tab must only ask Home Assistant what a sentence matches. It must
// never send the sentence through `conversation/process`, which runs the
// matched intent (lights, locks, covers...) in the real home.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const source = fs.readFileSync('custom_components/ha_sentence_manager/www/ha-sentence-manager.js', 'utf8');
const DEBUG = 'conversation/agent/homeassistant/debug';
const flush = () => new Promise(resolve => setImmediate(resolve));

function fixture(respond, { language = 'en', admin = true } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/', virtualConsole: new VirtualConsole() });
  dom.window.scrollTo = () => {};
  dom.window.eval(source);
  const requests = [];
  const card = dom.window.document.createElement('ha-sentence-manager');
  card.config = {}; card._sentencesLoaded = true; card._firstHassRender = true;
  card._sentenceAdmin = admin; card._lang = language;
  card._hass = { user: { id: 'synthetic-user', is_admin: admin }, language, config: { language: 'en' }, states: {}, themes: {},
    callWS: async request => { requests.push(request); return respond(request); } };
  card.currentTab = 'test'; card.render();
  const typeAndClick = async text => {
    card.shadowRoot.querySelector('#test-input').value = text;
    card.shadowRoot.querySelector('#test-ha-btn').click();
    await flush(); await flush();
  };
  return { dom, card, requests, typeAndClick };
}
const intentMatch = (extra = {}) => ({ results: [{
  intent: { name: 'HassTurnOn' }, slots: { name: 'Synthetic lamp', domain: 'light' },
  details: { name: { name: 'name', value: 'Synthetic lamp', text: 'synthetic lamp' } },
  targets: { 'light.synthetic_lamp': { matched: true }, 'light.synthetic_other': { matched: false } },
  match: true, sentence_template: 'turn on [the] {name}', unmatched_slots: {}, source: 'builtin', ...extra,
}] });

test('Test button never calls conversation/process and uses the match-only debug command', async () => {
  const { dom, card, requests, typeAndClick } = fixture(() => intentMatch());
  try {
    await typeAndClick('  turn on the synthetic lamp ');
    assert.deepEqual(requests.map(r => r.type), [DEBUG]);
    assert.deepEqual([...requests[0].sentences], ['turn on the synthetic lamp']); // cross-realm array
    assert.equal(requests[0].language, 'en');
    assert.equal('text' in requests[0] || 'agent_id' in requests[0], false);
  } finally { dom.window.close(); }
});

test('quick test phrases never call conversation/process', async () => {
  const { dom, card, requests } = fixture(() => intentMatch());
  try {
    for (const button of card.shadowRoot.querySelectorAll('.quick-test-btn')) {
      card.shadowRoot.querySelector(`.quick-test-btn[data-phrase="${button.dataset.phrase}"]`).click();
      await flush(); await flush();
    }
    assert.ok(requests.length >= 1);
    assert.ok(requests.every(r => r.type === DEBUG), JSON.stringify(requests.map(r => r.type)));
  } finally { dom.window.close(); }
});

test('a matched intent shows intent, slots, targets, template and that nothing was executed', async () => {
  const { dom, card, typeAndClick } = fixture(() => intentMatch());
  try {
    await typeAndClick('turn on the synthetic lamp');
    const card$ = card.shadowRoot.querySelector('.tryit-result-card');
    const text = card$.textContent;
    assert.equal(card._testResultHA.status, 'success');
    assert.match(card$.querySelector('[data-result-state]').dataset.resultState, /success/);
    assert.match(text, /HassTurnOn/);
    assert.match(text, /Synthetic lamp/);
    assert.match(text, /light\.synthetic_lamp/);
    assert.doesNotMatch(text, /light\.synthetic_other/);
    assert.match(text, /turn on \[the\] \{name\}/);
    assert.match(text, /Built-in/);
    assert.match(card$.querySelector('.tryit-no-exec').textContent, /Nothing was executed/);
  } finally { dom.window.close(); }
});

test('a custom sentence match names the custom sentence file', async () => {
  const { dom, card, typeAndClick } = fixture(() => intentMatch({ intent: { name: 'SyntheticCustom' }, source: 'custom', file: 'en/ha_sentence_manager_synthetic.yaml', sentence_template: 'synthetic custom phrase' }));
  try {
    await typeAndClick('synthetic custom phrase');
    const text = card.shadowRoot.querySelector('.tryit-result-card').textContent;
    assert.match(text, /SyntheticCustom/);
    assert.match(text, /Custom sentence/);
    assert.match(text, /en\/ha_sentence_manager_synthetic\.yaml/);
  } finally { dom.window.close(); }
});

test('an automation sentence trigger is reported as matched without being run', async () => {
  const { dom, card, typeAndClick } = fixture(() => ({ results: [{ match: true, source: 'trigger', sentence_template: 'synthetic trigger phrase' }] }));
  try {
    await typeAndClick('synthetic trigger phrase');
    const text = card.shadowRoot.querySelector('.tryit-result-card').textContent;
    assert.equal(card._testResultHA.status, 'success');
    assert.match(text, /automation sentence trigger/i);
    assert.match(text, /synthetic trigger phrase/);
    assert.match(text, /Nothing was executed/);
  } finally { dom.window.close(); }
});

test('closest intent with unmatched slots is partial and lists the unmatched slot', async () => {
  const { dom, card, typeAndClick } = fixture(() => intentMatch({ match: false, targets: {}, unmatched_slots: { name: 'synthetic ghost' } }));
  try {
    await typeAndClick('turn on the synthetic ghost');
    const text = card.shadowRoot.querySelector('.tryit-result-card').textContent;
    assert.equal(card._testResultHA.status, 'partial');
    assert.match(text, /synthetic ghost/);
    assert.match(text, /Nothing was executed/);
  } finally { dom.window.close(); }
});

test('no match is shown as no match, never as success', async () => {
  const { dom, card, typeAndClick } = fixture(() => ({ results: [null] }));
  try {
    await typeAndClick('synthetic gibberish');
    const text = card.shadowRoot.querySelector('.tryit-result-card').textContent;
    assert.equal(card._testResultHA.status, 'error');
    assert.match(text, /No match/);
    assert.match(text, /Nothing was executed/);
    assert.equal(card.shadowRoot.querySelector('#retry-test-ha-btn'), null, 'a definite answer needs no retry');
  } finally { dom.window.close(); }
});

test('malformed debug results are unconfirmed and can be retried without executing', async () => {
  for (const response of [null, {}, { results: [] }, { results: [{ match: true }] }, { results: 'x' }]) {
    const { dom, card, requests, typeAndClick } = fixture(() => response);
    try {
      await typeAndClick('synthetic command');
      assert.equal(card._testResultHA.status, 'unconfirmed', JSON.stringify(response));
      assert.doesNotMatch(card.renderTest(), /badge-success|data-result-state="success"/);
      assert.equal(card.shadowRoot.querySelector('#test-input').value, 'synthetic command');
      dom.window.confirm = () => { throw new Error('a match-only retry needs no confirmation'); };
      await card.retryTestSentenceHA();
      assert.deepEqual(requests.map(r => r.type), [DEBUG, DEBUG]);
    } finally { dom.window.close(); }
  }
});

test('a Home Assistant without the debug command refuses the test instead of executing it', async () => {
  const { dom, card, requests, typeAndClick } = fixture(request => {
    if (request.type === DEBUG) { const error = new Error('Unknown command.'); error.code = 'unknown_command'; throw error; }
    return { response: { response_type: 'action_done', data: { success: [], failed: [] } } };
  });
  try {
    await typeAndClick('turn on the synthetic lamp');
    assert.deepEqual(requests.map(r => r.type), [DEBUG]);
    assert.equal(card._testResultHA.status, 'error');
    const text = card.shadowRoot.querySelector('.tryit-result-card').textContent;
    assert.match(text, /does not support/);
    assert.match(text, /Nothing was executed/);
  } finally { dom.window.close(); }
});

test('Polish UI says nothing was executed', async () => {
  const { dom, card, typeAndClick } = fixture(() => intentMatch(), { language: 'pl' });
  try {
    await typeAndClick('włącz lampę');
    const text = card.shadowRoot.querySelector('.tryit-result-card').textContent;
    assert.match(text, /Nic nie zostało wykonane/);
    assert.match(text, /Wbudowane zdanie HA/);
  } finally { dom.window.close(); }
});

test('the served card contains no conversation/process call', () => {
  assert.doesNotMatch(source, /type:\s*['"]conversation\/process['"]/);
});
