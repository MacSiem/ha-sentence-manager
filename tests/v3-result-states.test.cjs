'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { JSDOM, VirtualConsole } = require('jsdom');
const source = fs.readFileSync('custom_components/ha_sentence_manager/www/ha-sentence-manager.js', 'utf8');
const DEBUG = 'conversation/agent/homeassistant/debug';
const validMatch = (extra = {}) => ({ results: [{ intent: { name: 'SyntheticIntent' }, slots: { name: 'Synthetic target' }, details: {}, targets: { 'light.synthetic': { matched: true } }, match: true, sentence_template: 'synthetic {name}', unmatched_slots: {}, source: 'builtin', ...extra }] });
function fixture(callWS) {
  const dom = new JSDOM('', { runScripts: 'dangerously', url: 'http://localhost/', virtualConsole: new VirtualConsole() });
  dom.window.eval(source);
  const card = dom.window.document.createElement('ha-sentence-manager');
  card._hass = { user: { id: 'synthetic-admin', is_admin: true }, config: { language: 'en' }, callWS };
  card._lang = 'en'; card.currentTab = 'test';
  return { dom, card };
}
for (const [label, response] of [
  ['null', null], ['empty object', {}], ['missing results', { conversation_id: 'synthetic' }],
  ['empty results', { results: [] }], ['two results for one sentence', { results: [null, null] }],
  ['entry without match flag', { results: [{ intent: { name: 'SyntheticIntent' } }] }],
  ['intent entry without intent name', { results: [{ match: true, source: 'builtin' }] }],
]) {
  test(`Assist debug ${label} is visibly unconfirmed, never a successful match`, async () => {
    let calls = 0; const { dom, card } = fixture(async () => { calls++; return response; });
    try {
      await card._testSentenceHA('synthetic command');
      assert.equal(card._testResultHA.success, false);
      assert.equal(card._testResultHA.status, 'unconfirmed');
      assert.match(card.renderTest(), /Unconfirmed/);
      assert.doesNotMatch(card.renderTest(), /badge-success/);
      assert.equal(card.shadowRoot.querySelector('#test-input').value, 'synthetic command');
      assert.equal(calls, 1, 'no automatic retry');
    } finally { dom.window.close(); }
  });
}
for (const source of ['builtin', 'custom']) {
  test(`a ${source} intent match is success`, async () => {
    const { dom, card } = fixture(async () => validMatch({ source }));
    try { await card._testSentenceHA('synthetic command'); assert.equal(card._testResultHA.status, 'success'); assert.equal(card._testResultHA.success, true); assert.equal(card._testResultHA.source, source); }
    finally { dom.window.close(); }
  });
}
test('no match is error, with the command preserved', async () => {
  const { dom, card } = fixture(async () => ({ results: [null] }));
  try { await card._testSentenceHA('synthetic command'); assert.equal(card._testResultHA.status, 'error'); assert.equal(card._testResultHA.success, false); assert.match(card.renderTest(), /Error/); assert.equal(card.shadowRoot.querySelector('#test-input').value, 'synthetic command'); }
  finally { dom.window.close(); }
});
test('closest intent with unmatched slots is partial, not complete success', async () => {
  const { dom, card } = fixture(async () => validMatch({ match: false, targets: {}, unmatched_slots: { name: 'synthetic missing' } }));
  try { await card._testSentenceHA('synthetic command'); assert.equal(card._testResultHA.status, 'partial'); assert.equal(card._testResultHA.success, false); assert.match(card.renderTest(), /Partial/); }
  finally { dom.window.close(); }
});
test('a retry of an unreadable result re-checks the match without confirmation and never executes', async () => {
  const types = []; const { dom, card } = fixture(async request => { types.push(request.type); return null; });
  try {
    await card._testSentenceHA('synthetic command');
    dom.window.confirm = () => { throw new Error('no confirmation expected'); };
    assert.equal(typeof card.retryTestSentenceHA, 'function');
    await card.retryTestSentenceHA();
    assert.deepEqual(types, [DEBUG, DEBUG]);
  } finally { dom.window.close(); }
});
test('a definite no-match result is not retried', async () => {
  let calls = 0; const { dom, card } = fixture(async () => { calls++; return { results: [null] }; });
  try { await card._testSentenceHA('synthetic command'); await card.retryTestSentenceHA(); assert.equal(calls, 1); }
  finally { dom.window.close(); }
});
test('partial YAML import lists failed row and retries it without duplicating successful rows', async () => {
  const stored=[];let failedOnce=false;
  const {dom,card}=fixture(async msg=>{
    if(msg.type==='ha_sentence_manager/list')return stored;
    if(msg.type==='ha_sentence_manager/reload')return {ok:true};
    assert.equal(msg.type,'ha_sentence_manager/create');
    if(msg.sentences[0]==='synthetic two'&&!failedOnce){failedOnce=true;const error=new Error('private raw payload');error.code='invalid_payload';throw error;}
    stored.push({id:'synthetic-'+stored.length,...msg});return stored.at(-1);
  });
  try {
    card.currentTab='export';
    await card.importFromYaml('custom_sentences:\n  - trigger: "synthetic one"\n    intent: Synthetic\n  - trigger: "synthetic two"\n    intent: Synthetic\n  - trigger: "synthetic three"\n    intent: Synthetic\n');
    assert.equal(stored.length,2);assert.equal(card._importResult?.status,'partial');
    assert.equal(card._importResult.created,2);assert.equal(card._importResult.failed.length,1);
    assert.equal(card._importResult.failed[0].row,2);assert.match(card.renderExport(),/Partial/);
    assert.doesNotMatch(card.renderExport(),/private raw payload/);
    await card.retryImportFailed();assert.equal(stored.length,3);
    assert.equal(new Set(stored.map(r=>r.sentences[0])).size,3);
    assert.equal(card._importResult.status,'success');assert.equal(card._importResult.failed.length,0);
  } finally {dom.window.close();}
});
test('role loss drops the import retry queue before any further write', async () => {
  let writes=0;const {dom,card}=fixture(async msg=>{
    if(msg.type==='ha_sentence_manager/create'){writes++;const e=new Error('bad payload');e.code='invalid_payload';throw e;}
    if(msg.type==='ha_sentence_manager/list')return [];return {};
  });
  try {
    await card.importFromYaml('- trigger: "synthetic one"\n  intent: Synthetic');
    assert.equal(card._importResult?.status,'error');
    card._hass.user.is_admin=false;card._invalidateSession(true);
    await card.retryImportFailed();assert.equal(writes,1);assert.equal(card._importResult,null);
  } finally {dom.window.close();}
});
