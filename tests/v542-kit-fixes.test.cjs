'use strict';
// 5.4.2 kit fixes (classes found in Device Health 5.4.3 and Energy Optimizer 4.1.2 QA): each test fails on 3ad6e88.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const { createCardLayoutV1 } = require('../shared/ha-tools-card-layout.js');

const ENTRY = resolve(__dirname, '..', 'custom_components/ha_sentence_manager/www/ha-sentence-manager.js');
const source = readFileSync(ENTRY, 'utf8');
const turn = () => new Promise(done => setImmediate(done));
const flush = async () => { for (let index = 0; index < 8; index++) await turn(); };
// smClock is a plain function inside the card closure; evaluate it on its own.
const smClock = new Function(`${source.match(/^function smClock\(hass, stamp, now = Date\.now\(\)\) \{[\s\S]*?^\}$/m)[0]}; return smClock;`)();

test('K1: the Test result says "No data" where it said a raw "Unknown"', () => {
  assert.match(source, /unknown: pl \? 'Brak danych' : 'No data',\n\s*\}\[haResult\.source\] \|\| \(pl \? 'Brak danych' : 'No data'\);/);
  assert.match(source, /const intent = item\.intent \|\| \(this\._lang === 'pl' \? 'Brak danych' : 'No data'\);/);
  assert.doesNotMatch(source, /'Unknown'|'Nieznane'/);
});

test('K2: a 12-hour clock shows the hour like Home Assistant, a 24-hour clock keeps two digits', () => {
  const stamp = Date.parse('2026-01-01T21:00:00Z'), now = stamp + 3600000, morning = Date.parse('2026-01-01T09:05:00Z');
  const hass = (time_format, language = 'en') => ({ locale: { language, time_format, time_zone: 'server' }, config: { time_zone: 'UTC' } });
  assert.match(smClock(hass('12'), stamp, now), /^9:00\sPM$/u);
  assert.match(smClock(hass('language'), stamp, now), /^9:00\sPM$/u);
  assert.equal(smClock(hass('24'), morning, morning), '09:05');
  assert.equal(smClock(hass('language', 'pl'), morning, morning), '09:05');
});

for (const language of ['en', 'pl']) test(`K3: without the loaded integration the card says it is not set up and where to add it (${language})`, async t => {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom; window.scrollTo = () => {}; window.eval(source); t.after(() => window.close());
  const hass = { user: { id: 'admin-a', is_admin: true, name: 'User' }, language, locale: { language }, config: { language, components: [] },
    themes: { darkMode: false, themes: {} }, entities: {}, states: {}, services: {},
    callWS: async () => { throw { code: 'unknown_command', message: 'Unknown command.' }; }, callService: async () => ({}),
    connection: { subscribeEvents: async () => () => {}, socket: { readyState: 1 } } };
  const card = window.document.createElement('ha-sentence-manager');
  card.setConfig({ type: 'custom:ha-sentence-manager' }); window.document.body.append(card); card.hass = hass; await flush();
  const text = card.shadowRoot.textContent.replace(/\s+/g, ' ');
  assert.match(text, language === 'pl'
    ? /Integracja HA Sentence Manager nie jest skonfigurowana\..*Ustawienia → Urządzenia oraz usługi → Dodaj integrację → HA Sentence Manager/
    : /The HA Sentence Manager integration is not set up\..*Settings → Devices & services → Add integration → HA Sentence Manager/);
  assert.doesNotMatch(text, /Unknown command|ha_sentence_manager/);
});

test('K4: a greyed secondary, small or delete button looks unavailable', () => {
  assert.match(source, /:host \.btn-secondary:disabled, :host \.btn-small:disabled, :host \.btn-danger:disabled \{ opacity:\.5; cursor:not-allowed; \}/);
});

test('K5: a button or tile name that is cut off has the full name in its title', () => {
  const layout = createCardLayoutV1();
  const esc = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  for (const variant of ['button', 'tile']) {
    const html = layout.renderSummary({ variant }, { icon: 'mdi:text-box-outline', name: 'Zdania "Dom"', value: '3', state: 'idle', actions: [] }, esc);
    assert.match(html, /<span class="hat-l-name" title="Zdania &quot;Dom&quot;">/, variant);
  }
  assert.ok(source.includes('<span class="hat-l-name" title="${esc(name)}">'));
});
