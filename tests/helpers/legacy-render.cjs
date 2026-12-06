'use strict';
// Renders the full card exactly as a dashboard without `variant` would, for
// the golden comparison with the last release. Synthetic data only.
const { JSDOM } = require('jsdom');

const TABS = ['ha-sentences', 'editor', 'list', 'test', 'export', 'actions'];
const SENTENCES = [
  { id: 'en__SyntheticLights__a1', revision: 'r1', language: 'en', intent: 'SyntheticLights', sentences: ['turn on the <b>lamp</b>', 'lights [on|up] in {area}'], slots: { area: 'string' }, response: 'Done & "ok"' },
  { id: 'pl__SyntheticBlinds__b2', revision: 'r2', language: 'pl', intent: 'SyntheticBlinds', sentences: ['zasłoń rolety w {room}'], slots: {}, response: '' },
];
const turn = () => new Promise(resolve => setImmediate(resolve));

async function renderLegacy(source, config, { admin = true, language = 'en' } = {}) {
  const dom = new JSDOM('', { runScripts: 'dangerously', pretendToBeVisual: true, url: 'http://localhost/' });
  const { window } = dom;
  try {
    window.scrollTo = () => {};
    window.eval(source);
    const card = window.document.createElement('ha-sentence-manager');
    const hass = {
      language, user: { id: 'golden', is_admin: admin, name: 'Golden' }, states: {}, entities: {},
      themes: { darkMode: false, themes: {} }, selectedTheme: null, config: { language: 'en', components: ['ha_sentence_manager'] },
      callWS: async message => message.type === 'ha_sentence_manager/list' ? SENTENCES.map(item => JSON.parse(JSON.stringify(item))) : [],
    };
    card.setConfig(config);
    window.document.body.append(card);
    card.hass = hass;
    for (let index = 0; index < 6; index++) await turn();
    return card.shadowRoot.innerHTML;
  } finally { window.close(); }
}

// Every tab, for an administrator and for a household member, plus the
// title / tabs / help options that existed before 5.4.
const CASES = [
  ...TABS.map(tab => ({ name: `admin-${tab}`, config: { type: 'custom:ha-sentence-manager', title: 'Golden <i>', default_tab: tab } })),
  { name: 'member-export', config: { type: 'custom:ha-sentence-manager', default_tab: 'export' }, options: { admin: false } },
  { name: 'pl-options', config: { type: 'custom:ha-sentence-manager', tabs: ['test', 'list'], show_help: false, show_support: false }, options: { language: 'pl' } },
  { name: 'legacy-compact', config: { type: 'custom:ha-sentence-manager', compact: true } },
];

async function renderAll(source) {
  const out = {};
  for (const item of CASES) out[item.name] = await renderLegacy(source, item.config, item.options);
  return out;
}

// The stylesheet is the same in every case and is stored once.
function toGolden(renders) {
  const styles = new Set(Object.values(renders).map(html => html.slice(0, html.indexOf('</style>') + 8)));
  if (styles.size !== 1) throw new Error('expected one stylesheet for every case');
  const [style] = styles;
  return { style, cases: Object.fromEntries(Object.entries(renders).map(([name, html]) => [name, html.slice(style.length)])) };
}

module.exports = { renderAll, toGolden, CASES };
