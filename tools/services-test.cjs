// node tools/services-test.cjs. Mock UI, local profiles, screen, camera,
// Windows service handoffs and boot information. No native calls or network.
'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const src=fs.readFileSync(require.resolve('../ui/services.js'),'utf8');
class Element{
  constructor(){
    const tokens=new Set();
    this.classList={contains:k=>tokens.has(k),toggle:(k,on)=>on?tokens.add(k):tokens.delete(k)};
    this.style={setProperty(){}};
    this.value=this.textContent='';
    this.dataset={};
    this.nodes=new Map();
    this.handlers={};
    this.hidden=false;
    this.selectionStart=this.selectionEnd=0;
  }
  querySelector(sel){
    if(!this.nodes.has(sel))this.nodes.set(sel,new Element());
    return this.nodes.get(sel);
  }
  querySelectorAll(){return [];}
  addEventListener(type,fn,opts){
    (this.handlers[type]??=[]).push(e=>{if(!opts?.signal.aborted)return fn(e);});
  }
  async emit(type,e={}){
    for(const fn of this.handlers[type]||[])await fn({target:this,stopPropagation(){},preventDefault(){},...e});
  }
  async action(sv,data={}){
    await this.emit('click',{target:{closest:()=>({dataset:{sv,...data}})}});
  }
  setRangeText(value,a,b){
    this.value=this.value.slice(0,a)+value+this.value.slice(b);
    this.selectionStart=this.selectionEnd=a+value.length;
  }
  setAttribute(){}
  replaceChildren(){}
  focus(){}
  async play(){}
}
const window=new Element(),document=new Element(),requests=[],storage=new Map(),captures=[];
let stops=0,resolveCapture=null;
function stream(){
  const track=new Element();
  track.stop=()=>{stops++;};
  return {getTracks:()=>[track],getVideoTracks:()=>[track]};
}
const env={
  window,document,URL,AbortController,Event,icon:()=>'',traffic:()=>'',
  esc:v=>String(v||'').replaceAll('<','&lt;').replaceAll('>','&gt;'),
  MutationObserver:class{
    constructor(fn){this.fn=fn;}
    observe(node){node.notify=this.fn;}
    disconnect(){}
  },
  winAction:(root,type)=>root.classList.toggle('zoomed',type==='fullscreen'),
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
  rpc:async(cmd,data)=>{
    requests.push({cmd,data});
    if(cmd==='service.boot')return {boot:'正常启动',firmware:'UEFI',maker:'Example',arch:'x64',cpuVendor:'Demo',secure:false};
    assert.equal(cmd,'service.open');assert.equal(data.confirmed,true);
  },
  navigator:{mediaDevices:{
    getDisplayMedia:async opts=>{captures.push('screen');assert.equal(opts.audio,false);return stream();},
    getUserMedia:opts=>{captures.push('camera');assert.equal(opts.audio,false);return new Promise(done=>{resolveCapture=done;});},
  }},
};
vm.runInNewContext(src.replace('  const mounts=', '  window.test={address,phoneNumber};const mounts='),env);
const {serviceApps:apps,test:t}=window;
const mount=id=>{const root=new Element();apps[id].mount(root);return root;};
assert.deepEqual(Object.keys(apps),['screenshare','mirroring','phone','facetime','findmy','home','bootcamp']);
for(const app of Object.values(apps))assert.match(app.icon(),/^<svg/);
assert.equal(t.phoneNumber('+1 (123) 456-7890'),'+11234567890');
for(const num of ['##123','+123+','x11','12','*121#'])assert.throws(()=>t.phoneNumber(num));
for(const bad of ['http://fake.test','javascript:alert(1)','https://a@panel.local','https://panel.local/?token=0','https://luma.localhost'])assert.throws(()=>t.address(bad));
for(const bad of ['https://facetime.apple.com.host.invalid/','https://notzoom.us/','https://zoom.us:88/'])assert.throws(()=>t.address(bad,true));
assert.equal(t.address('https://facetime.apple.com/join#v=2',true).hostname,'facetime.apple.com');
assert.equal(t.address('https://panel.local:8443/site').port,'8443');
async function run(){
  const display=mount('screenshare'),camera=mount('facetime'),mirror=mount('mirroring');
  const phone=mount('phone'),home=mount('home'),find=mount('findmy');
  assert.equal(captures.length,0);assert.equal(requests.length,0);
  await display.action('start');
  assert.equal(display.querySelector('video').srcObject.getTracks().length,1);
  await display.action('large');assert.equal(display.classList.contains('zoomed'),true);
  await display.emit('keydown',{key:'Escape'});assert.equal(display.classList.contains('zoomed'),false);
  display.hidden=true;display.notify();assert.equal(stops,1);
  assert.equal(display.querySelector('video').srcObject,null);
  display.hidden=false;await display.action('start');await display.emit('dispose');assert.equal(stops,2);
  const pending=camera.action('start');
  await camera.emit('dispose');resolveCapture(stream());await pending;
  assert.equal(stops,3);assert.equal(camera.querySelector('video').srcObject,null);
  assert.deepEqual(captures,['screen','screen','camera']);
  const meeting=mount('facetime');
  meeting.querySelector('[type=url]').value='https://meet.google.com/abc';
  await meeting.action('join');await meeting.action('cancel');assert.equal(requests.length,0);
  await meeting.action('join');await meeting.action('confirm');
  assert.equal(requests.pop().data.target,'meeting');assert.equal(storage.size,0);
  await mirror.action('projectHelp');assert.match(mirror.querySelector('article').innerHTML,/AirPlay/);
  for(const key of '123456')await phone.action('digit',{key});
  await phone.action('dial');await phone.action('cancel');assert.equal(requests.length,0);
  await phone.action('dial');await phone.action('confirm');assert.equal(requests.pop().data.number,'123456');
  await phone.action('add');phone.querySelector('[data-alias]').value='示例';await phone.action('confirm');
  assert.match(phone.querySelector('.sv-list').innerHTML,/示例/);
  await phone.action('remove',{i:'0'});await phone.action('confirm');
  assert.equal(storage.get('nearlyMac.services.1.phone'),'[]');
  await home.action('add');
  const field=(root,name)=>root.querySelector('[data-prop="'+name+'"]');
  field(home,'name').value='<img>';field(home,'room').value='测试';field(home,'url').value='https://panel.local';
  await home.action('confirm');
  assert.match(home.querySelector('.sv-cards').innerHTML,/&lt;img&gt;/);
  assert.equal(requests.length,0);
  await home.action('panel',{i:'0'});await home.action('confirm');
  assert.equal(requests.pop().data.url,'https://panel.local/');
  await find.action('add');field(find,'name').value='Test';await find.action('confirm');
  assert.equal(requests.length,0);
  const boot=mount('bootcamp');await new Promise(r=>setImmediate(r));
  assert.deepEqual(requests.map(r=>r.cmd),['service.boot']);
  assert.match(boot.querySelector('.sv-boot').innerHTML,/UEFI/);
  for(const root of [boot,find,home,phone,meeting,mirror])await root.emit('dispose');
  console.log('services: seven simulated apps, explicit handoff, capture release, pairing guide, offline lists and read-only boot summary passed');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
