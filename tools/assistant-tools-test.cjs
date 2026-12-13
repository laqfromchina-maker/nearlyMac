// node tools/assistant-tools-test.cjs
// A synthetic DOM, clipboard event, image, voices and RPCs. No system devices.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

class Element {
  constructor() {
    this.children = new Map();
    this.listeners = new Map();
    this.classList = new Set();
    this.classList.contains = name => this.classList.has(name);
    this.innerHTML = this.value = this.textContent = '';
    this.style = {};
    this.selectedIndex = 0;
    this.clientHeight = this.clientWidth = 100;
    this.nextElementSibling = {};
  }
  querySelector(sel) {
    if (!this.children.has(sel)) this.children.set(sel, new Element());
    return this.children.get(sel);
  }
  querySelectorAll() { return []; }
  addEventListener(name,fn) { this.listeners.set(name,fn); }
  removeEventListener(name,fn) { if (fn===this.listeners.get(name)) this.listeners.delete(name); }
  setAttribute(name,value) { this[name]=value; }
  dispatch(name,data={}) { this.listeners.get(name)?.(data); }
  action(at,arg='') {
    this.dispatch('click',{target:{closest:()=>({dataset:{at,arg}})}});
  }
  edit(sel,value,event='input') {
    const node=this.querySelector(sel);
    node.value=value;
    node.dispatch(event);
  }
  html(sel='main') { return this.querySelector(sel).innerHTML; }
  getContext() { return {drawImage:()=>{}}; }
  toDataURL() { return 'data:image/png;base64,base64mock'; }
}

const calls=[], timers=new Map(),storage=new Map(),document=new Element();
const flush=()=>new Promise(resolve=>setImmediate(resolve));
let now=0;
const advance=async ms=>{
  now+=ms;
  for (const [k,v] of [...timers]) {
    timers.delete(k);
    v();
  }
  await flush();
};
const mock={
  'assist.fonts':()=>[{name:'<Demo>',kind:'轮廓字体',scripts:['Latin']},{name:'Second',kind:'轮廓字体',scripts:[]}],
  'assist.styles':()=>[{name:'Regular',weight:400,italic:false},{name:'Italic',weight:400,italic:true}],
  'assist.choose':()=>({id:42,files:[{name:'<one>.jpg',size:1024},{name:'two.png',size:512}]}),
  'assist.clear':()=>null,
  'assist.migrate':()=>({names:['two (1).png'],failed:1,errors:['Failed <one>.jpg']}),
  'assist.directory':()=>({user:'<Visitor>',computer:'sample',membership:'工作组',group:'test'}),
  'assist.open':()=>null, 'assist.pixel':()=>[0,255,255],
  'assist.save':()=>({name:'sample.png'}),
  'network.wifi':()=>[{id:'fake',name:'Adapter',connected:true,networks:[
    {ssid:'<Home>',active:true,secure:true,saved:true,signal:78,available:true},
    {ssid:'Park',active:false,secure:false,saved:false,signal:26,available:true}]}],
  'network.adapters':()=>[{description:'Adapter',kind:'Wi-Fi',up:true,speed:144e6,mtu:1500}],
};
const context={
  window:{},document,icon:()=>'',traffic:()=>'',toast:error=>assert.fail(String(error)),
  esc:v=>String(v??'').replaceAll('<','&lt;').replaceAll('>','&gt;'),
  localStorage:{getItem:key=>storage.get(key),setItem:(key,val)=>storage.set(key,val)},
  Date:{now:()=>now},setTimeout:f=>{timers.set(f,f);return f;},clearTimeout:f=>timers.delete(f),
  createImageBitmap:async()=>({width:64,height:32,close(){}}),
  rpc:async (name,data={})=>{
    calls.push({name,data});
    assert.ok(Object.hasOwn(mock,name),name);
    if (/^assist\.(open|choose|migrate|pixel|save)$/.test(name)) assert.equal(data.confirmed,true);
    return mock[name](data);
  },
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../ui/assistant-tools.js'),'utf8'),context);
const apps=context.window.assistantApps;
assert.deepEqual(Object.keys(apps).sort(),[
  'airport','colorpicker','directory','fontbook','magnifier','migration','screenshot','voiceover',
]);
assert.equal(calls.length,0);
const open=async id=>{
  const root=new Element(),app=apps[id];
  assert.match(app.icon(),/^<svg.*<defs>/s);
  assert.ok(app.name && app.keywords && app.width>500 && app.height>300);
  app.mount(root);
  await flush();
  return root;
};

(async()=>{
  const magnifier=await open('magnifier');
  magnifier.dispatch('dispose');
  assert.equal(document.listeners.has('paste'),false);
  const image=await open('screenshot'),color=await open('colorpicker');
  const voice=await open('voiceover'),files=await open('migration');
  assert.equal(voice.querySelector('[data-at="speak"]').disabled,true);
  assert.equal(image.querySelector('[data-at="save"]').disabled,true);
  files.action('copy');
  image.action('save');
  color.edit('.at-hex input','#ff0000','change');
  assert.match(color.html('.at-values'),/rgb\(255, 0, 0\)/);
  assert.match(color.html('.at-values'),/hsl\(0, 100%, 50%\)/);
  color.edit('.at-hex input','ffffff','change');
  assert.match(color.html('.at-values'),/21\.00 : 1/);
  color.action('timed');
  await advance(1000);
  color.action('pick'); // cancel
  await advance(4000);
  assert.equal(calls.length,0);
  color.action('timed');
  await advance(3000);
  assert.equal(calls.at(-1).name,'assist.pixel');
  assert.match(color.html('.at-values'),/#00FFFF/);
  assert.match(color.html('footer div'),/#FF0000/);

  image.querySelector('select').value='5';
  image.action('snip');
  await advance(1000);
  assert.equal(calls.length,1);
  await advance(4000);
  assert.equal(calls.at(-1).data.target,'snip');
  const paste={preventDefault(){},clipboardData:{files:[{type:'image/png',size:128}]}};
  document.dispatch('paste',paste);
  await flush();
  assert.equal(image.querySelector('[data-at="save"]').disabled,true);
  image.classList.add('front');
  document.dispatch('paste',paste);
  await flush();
  image.action('in');
  assert.equal(image.querySelector('output').textContent,'135%');
  image.action('save');
  await flush();
  assert.equal(calls.at(-1).data.bytes,'base64mock');
  assert.match(image.querySelector('footer span').textContent,/sample\.png/);
  image.action('snip');
  image.dispatch('dispose');
  await advance(8000);
  assert.equal(calls.at(-1).name,'assist.save');
  assert.equal(timers.size,0);

  files.action('choose');
  await flush();
  assert.equal(calls.at(-1).name,'assist.choose');
  assert.match(files.html(),/&lt;one&gt;\.jpg/);
  files.edit('select','pictures','change');
  files.action('copy');
  files.action('copy'); // must not submit twice
  await flush();
  assert.equal(calls.filter(c=>c.name==='assist.migrate').length,1);
  assert.deepEqual({...calls.at(-1).data},{id:42,target:'pictures',confirmed:true});
  assert.match(files.html(),/two \(1\)\.png/);
  assert.match(files.html(),/失败 1 个/);
  files.action('choose');
  await flush();
  files.dispatch('dispose');
  assert.equal(calls.at(-1).name,'assist.clear');

  const fonts=await open('fontbook');
  assert.match(fonts.html('.at-list'),/&lt;Demo&gt;/);
  fonts.action('favorite');
  fonts.edit('aside select','favorite','change');
  assert.doesNotMatch(fonts.html('.at-list'),/Second/);
  fonts.querySelector('.at-style select').selectedIndex=1;
  fonts.querySelector('.at-style select').dispatch('change');
  assert.equal(fonts.querySelector('textarea').style.fontStyle,'italic');
  const directory=await open('directory');
  assert.match(directory.html(),/&lt;Visitor&gt;/);
  directory.edit('.at-search input','工作组');
  assert.doesNotMatch(directory.html(),/Visitor/);
  const airport=await open('airport');
  assert.match(airport.html('.at-air section'),/78%/);
  assert.match(airport.html('.at-air section'),/144 Mbps/);
  assert.match(airport.html('.at-list'),/&lt;Home&gt;/);
  airport.action('network','1');
  assert.match(airport.html('.at-air section'),/开放式网络/);
  airport.edit('.at-search input','Park');
  assert.doesNotMatch(airport.html('.at-list'),/Home/);
  assert.equal(calls.filter(c=>c.name==='assist.open').length,1);
  console.log('Assistant tools passed: eight apps, consent, image paste, cancellation, colors, migration, filtering.');
})().catch(err=>{console.error(err);process.exitCode=1;});
