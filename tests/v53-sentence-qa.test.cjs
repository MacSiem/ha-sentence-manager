const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { JSDOM } = require('jsdom');

const source = readFileSync('custom_components/ha_sentence_manager/www/ha-sentence-manager.js', 'utf8');
const turn = () => new Promise(resolve => setImmediate(resolve));

async function fixture({ language = 'en', callWS, before } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  if (before) before(dom.window);
  dom.window.eval(source);
  const card = dom.window.document.createElement('ha-sentence-manager');
  card.setConfig({});
  dom.window.document.body.append(card);
  card.hass = {
    language, user: { id: 'qa', is_admin: true }, states: {}, themes: { darkMode: false, themes: {} }, selectedTheme: null,
    config: { language }, callWS: callWS || (async () => []),
  };
  await turn();
  return { dom, card, root: card.shadowRoot };
}

const css = root => [...root.querySelectorAll('style')].map(style => style.textContent).join('\n').replace(/\/\*[\s\S]*?\*\//g, '');
const rulesFor = (text, selector) => text.split('}').filter(rule => rule.split('{')[0].split(',').map(part => part.trim()).includes(selector));

function rows(counts, languages = ['en']) {
  const items = [];
  Object.entries(counts).forEach(([intent, count], index) => {
    items.push({
      id: `${languages[index % languages.length]}:${intent}:v2_${index}`, revision: 'r', intent,
      language: languages[index % languages.length],
      sentences: Array.from({ length: count }, (_, n) => `${intent} phrase ${n}`),
    });
  });
  return items;
}

async function haTab(language, items) {
  const env = await fixture({ language, callWS: async message => message.type === 'ha_sentence_manager/list' ? items : [] });
  env.card.currentTab = 'ha-sentences';
  await env.card._reloadFromApi({ refreshGroup: true });
  return env;
}

test('S2: sentence text wraps between words; only overlong tokens may break', async () => {
  const { dom, root } = await fixture();
  try {
    const text = css(root);
    for (const selector of ['.ha-sentence-item code', '.sentence-trigger', '.intent-group code', '.sentence-item code', '.intent-name']) {
      const found = rulesFor(text, selector);
      assert.ok(found.length, selector);
      for (const rule of found) assert.doesNotMatch(rule, /word-break:\s*break-all|overflow-wrap:\s*anywhere/, selector);
    }
    assert.ok(rulesFor(text, '.ha-sentence-item code').some(rule => /overflow-wrap:\s*break-word/.test(rule)));
    assert.ok(rulesFor(text, '.intent-group code').some(rule => /overflow-wrap:\s*break-word/.test(rule)));
  } finally { dom.window.close(); }
});

test('S2: stat labels get columns wide enough for one word at 320-390 px', async () => {
  const { dom, root } = await fixture();
  try {
    const text = css(root);
    const grid = rulesFor(text, '.stats-row').map(rule => rule.match(/minmax\(min\(100%,\s*(\d+)px\)/)).filter(Boolean);
    assert.ok(grid.length, 'stats-row uses a bounded minimum column width');
    for (const match of grid) assert.ok(Number(match[1]) >= 120, match[0]);
    // The old 100px columns produced three columns at ~340px, leaving ~68px for "CATEGORIES".
    for (const rule of rulesFor(text, '.stats-row')) assert.doesNotMatch(rule, /minmax\(100px/);
    assert.ok(rulesFor(text, '.stats-row .stat-card').some(rule => /min-width:\s*0/.test(rule)));
    const label = rulesFor(text, '.stats-row .stat-label');
    assert.ok(label.some(rule => /letter-spacing:\s*0\.0[0-3]em/.test(rule)));
    for (const rule of label) assert.doesNotMatch(rule, /word-break:\s*break-all|overflow-wrap:\s*anywhere/);
  } finally { dom.window.close(); }
});

test('S3: Polish sentence and intent counts use correct plural forms', async () => {
  const counts = { QaOne: 1, QaTwo: 2, QaFive: 5, QaTwelve: 12, QaTwentyTwo: 22, QaFourteen: 14 };
  const { dom, root } = await haTab('pl', rows(counts));
  try {
    const badge = intent => root.querySelector(`[data-toggle-intent="${intent}"] .badge`).textContent.trim();
    assert.equal(badge('QaOne'), '1 zdanie');
    assert.equal(badge('QaTwo'), '2 zdania');
    assert.equal(badge('QaFive'), '5 zdań');
    assert.equal(badge('QaTwelve'), '12 zdań');
    assert.equal(badge('QaFourteen'), '14 zdań');
    assert.equal(badge('QaTwentyTwo'), '22 zdania');
    const intentCounts = [...root.querySelectorAll('.category-header span')].map(span => span.textContent.trim());
    assert.deepEqual(intentCounts, ['6 intentów']);
    assert.doesNotMatch(root.textContent, /1 zdań|2 intentów/);
  } finally { dom.window.close(); }
});

test('S3: English counts use singular for one', async () => {
  const one = await haTab('en', rows({ QaOne: 1 }));
  try {
    assert.equal(one.root.querySelector('[data-toggle-intent="QaOne"] .badge').textContent.trim(), '1 sentence');
    assert.equal(one.root.querySelector('.category-header span').textContent.trim(), '1 intent');
  } finally { one.dom.window.close(); }
  const two = await haTab('en', rows({ QaOne: 1, QaTwo: 2 }));
  try {
    assert.equal(two.root.querySelector('[data-toggle-intent="QaTwo"] .badge').textContent.trim(), '2 sentences');
    assert.equal(two.root.querySelector('.category-header span').textContent.trim(), '2 intents');
  } finally { two.dom.window.close(); }
});

test('S3: the language note names the languages actually listed', async () => {
  const mixed = await haTab('pl', rows({ QaOne: 1, QaTwo: 1 }, ['pl', 'en']));
  try {
    const note = mixed.root.querySelector('.ha-sentences-summary p').textContent;
    assert.match(note, /Języki: en, pl/);
    assert.doesNotMatch(note, /Język: pl/);
  } finally { mixed.dom.window.close(); }
  const single = await haTab('pl', rows({ QaOne: 1 }, ['en']));
  try {
    assert.match(single.root.querySelector('.ha-sentences-summary p').textContent, /Język: en/);
  } finally { single.dom.window.close(); }
  const english = await haTab('en', rows({ QaOne: 1, QaTwo: 1 }, ['pl', 'en']));
  try {
    assert.match(english.root.querySelector('.ha-sentences-summary p').textContent, /Languages: en, pl/);
  } finally { english.dom.window.close(); }
});

test('O2: the card avoids Object.hasOwn and still renders on engines without it', async () => {
  assert.equal(source.includes('Object.hasOwn('), false);
  const items = rows({ QaOne: 1 });
  const env = await fixture({ before: window => { delete window.Object.hasOwn; }, callWS: async () => items });
  try {
    assert.equal(typeof env.dom.window.Object.hasOwn, 'undefined');
    env.card.currentTab = 'ha-sentences';
    await env.card._reloadFromApi({ refreshGroup: true });
    assert.ok(env.root.querySelector('[data-toggle-intent="QaOne"]'));
  } finally { env.dom.window.close(); }
});

for (const [language, expected] of [
  ['en', /Save failed: “turn on \(qa lamp” is not a valid Assist sentence template/],
  ['pl', /Zapis nie powiódł się: „turn on \(qa lamp” nie jest poprawnym szablonem zdania Assist/],
]) {
  test(`S1: the editor shows the integration's template error (${language})`, async () => {
    const calls = [];
    const env = await fixture({
      language,
      callWS: async message => {
        calls.push(message.type);
        if (message.type === 'ha_sentence_manager/create') {
          throw { code: 'invalid_payload', message: 'x', translation_key: 'invalid_sentence_template',
            translation_domain: 'ha_sentence_manager', translation_placeholders: { sentence: 'turn on (qa lamp' } };
        }
        return [];
      },
    });
    try {
      const notices = [];
      env.card.showNotification = (message, type) => notices.push({ message, type });
      env.card.currentTab = 'editor';
      env.card.render();
      env.root.querySelector('#trigger-input').value = 'turn on (qa lamp';
      env.root.querySelector('#intent-input').value = 'HassTurnOn';
      await env.card.saveSentence();
      assert.ok(calls.includes('ha_sentence_manager/create'));
      assert.equal(calls.includes('ha_sentence_manager/reload'), false);
      assert.equal(notices.at(-1).type, 'error');
      assert.match(notices.at(-1).message, expected);
      // The draft stays so the user can fix the bracket.
      assert.equal(env.root.querySelector('#trigger-input').value, 'turn on (qa lamp');
    } finally { env.dom.window.close(); }
  });
}
