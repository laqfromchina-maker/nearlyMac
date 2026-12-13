// node tools/workbench-test.cjs. Synthetic DOM and RPCs only.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

class Element {
  constructor() {
    this.children = new Map();
    this.listeners = new Map();
    this.value = this.innerHTML = this.textContent = '';
  }
  querySelector(selector) {
    if (!this.children.has(selector)) this.children.set(selector, new Element());
    return this.children.get(selector);
  }
  querySelectorAll(selector) {
    return selector === 'select' ? [this.querySelector('first'), this.querySelector('second')] : [];
  }
  setAttribute(name,value) { this[name]=value; }
  getAttribute(name) { return this[name]; }
  addEventListener(name,fn) { this.listeners.set(name,fn); }
  dispatch(name,data={}) { this.listeners.get(name)?.(data); }
  action(wb,arg='') {
    this.dispatch('click',{target:{closest:()=>({dataset:{wb,arg}})}});
  }
  body() { return this.querySelector('.wb-body'); }
}

const calls=[];
const flush=()=>new Promise(resolve=>setImmediate(resolve));
let finish;
const audio={input:[],output:[{name:'<Output>',id:'fake',level:42,mute:false,default:true}]};
const mock={
  'bench.system':({section})=>section==='cpu'?[{Name:'DemoCPU',NumberOfCores:8}]
    :section==='os'?new Promise(resolve=>{finish=resolve;}):[{Model:'<Computer>',TotalPhysicalMemory:4294967296}],
  'bench.events':({channel,before})=>({events:[{record:before?12:14,id:99,time:123000,source:'<'+channel+'>',level:3}],next:before?null:14}),
  'bench.printers':()=>[{name:'Demo',default:true}],
  'bench.queue':()=>({printer:{jobs:1,driver:'A'},jobs:[{name:'<Document>',position:1,status:16,pages:8,printed:1}]}),
  'bench.profiles':()=>['Example.icc'],
  'bench.profile':()=>({meta:{desc:'<Profile>',rXYZ:[0.6,0.3,0.1]},size:1234,tags:[{key:'rXYZ',type:'XYZ',size:20}],space:'RGB',version:'4.3',intent:1}),
  'bench.midi':()=>[{flow:'output',name:'Piano',channels:3,technology:1,version:256}],
  'devices.audio':()=>audio,
  'devices.audio.set':()=>audio,
  'network.radios':()=>[{kind:'bluetooth',enabled:true}],
  'network.bluetooth':()=>[{name:'<Peer>',connected:true}],
  'bench.launch':()=>null,
};
const context={
  window:{},icon:()=>'',traffic:()=>'',toast:error=>assert.fail(String(error)),
  esc:v=>String(v??'').replaceAll('<','&lt;').replaceAll('>','&gt;'),
  rpc:async (name,data={})=>{
    calls.push({name,data});
    assert.ok(Object.hasOwn(mock,name),name);
    return mock[name](data);
  },
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../ui/workbench.js'),'utf8'),context);
const apps=context.window.workbenchApps;
assert.deepEqual(Object.keys(apps).sort(),['btshare','colorsync','console','midisetup','printers','sysinfo']);
assert.equal(calls.length,0);
const open=async id=>{
  const root=new Element();
  const app=apps[id];
  assert.match(app.icon(),/^<svg.*<defs>/s);
  assert.ok(app.name && app.keywords && app.width>500 && app.height>300);
  app.mount(root);
  await flush();
  return root;
};

(async()=>{
  const info=await open('sysinfo');
  assert.match(info.body().innerHTML,/&lt;Computer&gt;/);
  assert.match(info.body().innerHTML,/4 GB/);
  info.action('select','os');
  info.action('select','cpu');
  await flush();
  finish([{Caption:'STALE'}]);
  await flush();
  assert.match(info.body().innerHTML,/DemoCPU/);
  assert.doesNotMatch(info.body().innerHTML,/STALE/);
  const log=await open('console');
  assert.match(log.body().innerHTML,/&lt;Application&gt;/);
  log.action('older');
  await flush();
  assert.equal(calls.at(-1).data.before,14);
  log.action('select','System');
  await flush();
  assert.match(log.body().innerHTML,/&lt;System&gt;/);
  assert.equal(calls.at(-1).data.before,null);
  const print=await open('printers');
  assert.equal(calls.at(-1).name,'bench.printers');
  print.action('select','0');
  await flush();
  assert.match(print.body().innerHTML,/&lt;Document&gt;/);
  assert.match(print.body().innerHTML,/正在打印/);
  const profiles=await open('colorsync');
  assert.match(profiles.body().innerHTML,/&lt;Profile&gt;/);
  assert.match(profiles.body().innerHTML,/0\.60000/);
  const midi=await open('midisetup');
  assert.match(midi.body().innerHTML,/&lt;Output&gt;/);
  assert.ok(calls.every(c=>c.name!=='devices.audio.set'));
  const slider=midi.body().querySelector('input[type="range"]');
  slider.value='55';
  slider.dispatch('change');
  await flush();
  assert.equal(calls.at(-1).name,'devices.audio.set');
  assert.equal(calls.at(-1).data.value,55);
  midi.action('select','1');
  assert.match(midi.body().innerHTML,/硬件 MIDI 端口/);
  const bluetooth=await open('btshare');
  assert.match(bluetooth.querySelector('.wb-sidebar').innerHTML,/&lt;Peer&gt;/);
  assert.ok(calls.every(c=>c.name!=='bench.launch'));
  bluetooth.action('launch','btshare');
  await flush();
  assert.equal(calls.at(-1).data.target,'btshare');
  assert.equal(calls.at(-1).data.confirmed,true);
  console.log('Six utility windows passed isolated UI checks.');
})().catch(error=>{console.error(error);process.exitCode=1;});
