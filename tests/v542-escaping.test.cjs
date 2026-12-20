const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {resolve}=require('node:path');
const repo=resolve(__dirname,'..');
const {JSDOM}=require(resolve(repo,'node_modules/jsdom'));
// Hostile text and the characters that break attributes.
const bad='<img src=x onerror="window.__xss=1"> "q" \'a\' & </textarea>';
function fixture(admin){
 const dom=new JSDOM('',{runScripts:'dangerously',pretendToBeVisual:true,url:'http://localhost/'});
 dom.window.scrollTo=()=>{};
 dom.window.eval(readFileSync(resolve(repo,'custom_components/ha_sentence_manager/www/ha-sentence-manager.js'),'utf8'));
 const card=dom.window.document.createElement('ha-sentence-manager');
 card.config={title:bad};card._sentencesLoaded=true;card._firstHassRender=true;card._lang='en';
 card._hass={user:{id:'u',is_admin:admin},language:'en',states:{},themes:{},callWS:async()=>[]};
 card.sentences=[{id:'en:x:1',language:'en',intent:bad,trigger:bad+' {'+bad+'}',sentences:[bad],slots:{[bad]:bad},response:bad,revision:'r'}];
 return {dom,card};
}
function safe(dom,card){
 const root=card.shadowRoot;
 assert.equal(root.querySelectorAll('img,script,iframe,svg,object').length,0);
 for(const el of root.querySelectorAll('*'))for(const a of el.attributes)assert.ok(!/^on/i.test(a.name),`handler ${a.name}`);
 assert.equal(dom.window.__xss,undefined);
}
for(const admin of [true,false]){
 test(`hostile data stays text in every tab (admin=${admin})`,()=>{
  const {dom,card}=fixture(admin);try{
   for(const tab of ['list','editor','test','export','ha-sentences']){
    card.currentTab=tab;card._apiError=bad;card._haSentencesError=bad;card.render();safe(dom,card);
   }
   card.currentTab='list';card._apiError=null;card.render();
   assert.ok(card.shadowRoot.textContent.includes('onerror="window.__xss=1"'));
   if(!admin){
    const b=card.shadowRoot.querySelector('button[data-sm-admin-only]');
    assert.ok(b&&b.disabled);assert.ok(card.shadowRoot.querySelector('.sm-admin-reason').textContent.length>10);
   }
  }finally{dom.window.close();}
 });
}
test('test tab shows a stored sentence with special characters once, not double escaped',()=>{
 const {dom,card}=fixture(true);try{
  card.sentences=[{id:'a',intent:'I',trigger:`"'&`,slots:{},response:`"'&`}];
  const r=card.testSentenceMatching(`"'&`);assert.equal(r.length,1);
  card.currentTab='test';card.render();card.displayTestResults(r,`"'&`);
  const shown=card.shadowRoot.querySelector('.match-trigger').textContent;assert.ok(shown.includes(`"'&`),shown);
  card.sentences=[{id:'b',intent:bad,trigger:bad,slots:{},response:bad}];
  card.displayTestResults(card.testSentenceMatching(bad),bad);safe(dom,card);
  card._testResultHA={status:'success',success:true,outcome:'match',source:'custom',input:bad,intent:bad,slots:{[bad]:bad},response:bad};
  card.render();safe(dom,card);
 }finally{dom.window.close();}
});
test('undo bar, notifications and small card take text only',()=>{
 const {dom,card}=fixture(true);try{
  card.render();
  card._offerSentenceUndo(async()=>{},card._dataEpoch);
  card.showNotification(bad,'error');
  safe(dom,card);
  const bar=card.shadowRoot.querySelector('.sm-undo');assert.ok(bar);assert.equal(bar.querySelectorAll('*').length,2);
  card._sentenceAdminButton(bad,bad,bad);
  const html=card._sentenceAdminButton(bad,bad,bad);assert.ok(!html.includes('<img'));assert.ok(!html.includes('"q"'));
  card._dropSentenceUndo();
 }finally{dom.window.close();}
});
