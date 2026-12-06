const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {JSDOM}=require('jsdom');
// 5.4.0: the editor is Home Assistant's own ha-form (an unknown element in JSDOM,
// so its properties are read directly and value-changed is dispatched by hand).
function load(){
 const dom=new JSDOM('',{runScripts:'dangerously'});
 dom.window.eval(readFileSync('custom_components/ha_sentence_manager/www/ha-sentence-manager.js','utf8'));
 return dom;
}
const plain=value=>JSON.parse(JSON.stringify(value));
const emit=(dom,form,value)=>form.dispatchEvent(new dom.window.CustomEvent('value-changed',{detail:{value}}));
const labelsOf=form=>{const names=[];const walk=list=>list.forEach(item=>item.schema?walk(item.schema):names.push(item.name));walk(form.schema);return Object.fromEntries(names.map(name=>[name,form.computeLabel({name})]));};

test('native config editor emits immutable complete config and accepts subsequent HA config',()=>{
 const dom=load();
 try {
  const editor=dom.window.document.createElement('ha-sentence-manager-editor');
  const original={type:'custom:ha-sentence-manager',title:'Before',language:'pl',show_support:false};
  editor.setConfig(original);dom.window.document.body.append(editor);
  const events=[];editor.addEventListener('config-changed',e=>events.push(e));
  const form=editor.shadowRoot.querySelector('ha-form');
  assert.equal(form.data.title,'Before');assert.equal(form.data.language,'pl');assert.equal(form.data.show_support,false);
  emit(dom,form,{...form.data,title:'<title> & "quoted"'});
  editor.setConfig(events[0].detail.config);
  assert.equal(editor.shadowRoot.querySelector('ha-form'),form,'an HA echo keeps the same form (focus and typing stay)');
  assert.equal(events.length,1);assert.equal(events[0].detail.config.title,'<title> & "quoted"');
  assert.equal(events[0].detail.config.show_support,false);assert.equal(events[0].bubbles,true);assert.equal(events[0].composed,true);assert.equal(original.title,'Before');
  emit(dom,form,{...form.data,language:'en'});
  assert.equal(events[1].detail.config.language,'en');assert.equal(events[1].detail.config.title,'<title> & "quoted"');
  editor.setConfig({...original,title:'From HA',language:'en'});
  assert.equal(form.data.title,'From HA');assert.equal(form.data.language,'en');
  assert.equal(editor.shadowRoot.querySelectorAll('img,script').length,0);
 } finally {dom.window.close();}
});

// Catch hardcoded editor copy: labels follow the HA UI locale, not the Assist language option.
test('editor follows HA UI language independently of the Assist language',()=>{
 const dom=load();
 try {
  const editor=dom.window.document.createElement('ha-sentence-manager-editor');
  const config={type:'custom:ha-sentence-manager',title:'Voice',language:'en',show_support:false};
  editor.setConfig(config);editor.hass={language:'pl-PL'};dom.window.document.body.append(editor);
  const form=editor.shadowRoot.querySelector('ha-form');
  let labels=labelsOf(form);
  assert.equal(labels.title,'Tytuł');assert.match(labels.language,/Język Assist/);assert.equal(labels.variant,'Rozmiar karty');
  const tabs=form.schema.find(item=>item.name==='content_group').schema.find(item=>item.name==='tabs');
  assert.deepEqual(plain(tabs.selector.select.options.map(option=>option.label)),['Zdania HA','Edytor','Zdania','Test','Import/Eksport','Własne akcje']);
  assert.equal(form.data.language,'en');assert.equal(form.data.title,'Voice');
  editor.hass={language:'en'};
  labels=labelsOf(form);
  assert.equal(labels.title,'Title');assert.match(labels.language,/Assist language/);
  editor.setConfig({...config,language:'pl'});
  assert.equal(labelsOf(form).title,'Title');assert.equal(form.data.language,'pl');
  editor.hass={language:'de'};
  assert.equal(labelsOf(form).title,'Title');
 } finally {dom.window.close();}
});

test('late editor locale updates keep the form, unknown keys and complete config echoes',()=>{
 const dom=load();
 try {
  const editor=dom.window.document.createElement('ha-sentence-manager-editor');
  const config={type:'custom:ha-sentence-manager',title:'Original',language:'en',show_support:false,unknown:{keep:true}};
  editor.setConfig(config);dom.window.document.body.append(editor);
  const form=editor.shadowRoot.querySelector('ha-form');
  const events=[];editor.addEventListener('config-changed',e=>events.push(plain(e.detail.config)));
  emit(dom,form,{...form.data,title:'Draft title'});
  editor.hass={language:'pl'};
  editor.setConfig(events[0]);editor.hass={language:'pl'};
  assert.equal(editor.shadowRoot.querySelector('ha-form'),form);
  assert.equal(form.data.title,'Draft title');assert.equal(events.length,1);
  assert.equal(events[0].unknown.keep,true);assert.equal(events[0].show_support,false);assert.equal(config.title,'Original');
  assert.deepEqual(events[0],{type:'custom:ha-sentence-manager',title:'Draft title',language:'en',show_support:false,unknown:{keep:true}});
 } finally {dom.window.close();}
});
