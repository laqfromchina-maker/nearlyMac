// Run with node tools/wifi-test.cjs. The VM has only an in-memory popup and IPC.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const home = {ssid:'Home', profile:'Home', active:true, available:true, secure:true, signal:92};
const office = {ssid:'<img onerror="bad">', profile:'A&B 1', available:true, secure:true, signal:53};
const adapter = {
  id:'wlan1', connected:true, profiles:['A&B 1','Home','Away'],
  networks:[home, office,
    {ssid:'Cafe', profile:'', available:true, secure:false, signal:16},
    {ssid:'Visitor', profile:'unknown', available:true, secure:true, signal:75},
    {ssid:'Away', profile:'Away', saved:true, available:false, signal:0}],
};
const radio = {kind:'wifi', name:'Card <1>', enabled:true, canChange:true};
const mutations = [], errors = {};
let devices = [adapter], acceptOnly = false, reads = 0;

function postMessage(raw) {
  const [id, action, data] = JSON.parse(raw);
  const reply = (value, ok=true) => window.reply(id,ok,JSON.parse(JSON.stringify(value)));
  if (!['network.wifi','network.radios'].includes(action)) mutations.push([action,data]);
  if (errors[action]) return reply(errors[action],false);
  if (action === 'network.wifi') { reads++; return reply(devices); }
  if (action === 'network.radios') return reply([radio,{kind:'bluetooth',enabled:true}]);
  if (!acceptOnly) {
    if (action === 'network.setRadio') radio.enabled=data.enabled;
    else if (['network.connect','network.disconnect'].includes(action)) {
      adapter.connected = action === 'network.connect';
      for (const n of adapter.networks) n.active = adapter.connected && n.profile === data.profile;
    } else throw Error('Unexpected IPC '+action);
  }
  reply(null);
}

const owner = {getBoundingClientRect:()=>({x:720})}, bar = {};
const window = {ipc:{postMessage},addEventListener(){}};
let panel, returned, opened;
const context = {
  matchMedia:()=>({matches:false,addEventListener(){}}),
  window, navigator:{onLine:true}, localStorage:{getItem:()=>null,setItem(){}},
  innerWidth:960, setTimeout:fn=>queueMicrotask(fn),
  popup:{querySelector:()=>panel}, document:{querySelector:()=>bar},
  pop() {
    if (panel) panel.isConnected=false;
    panel = {
      innerHTML:'', isConnected:true, children:[],
      querySelector:()=>({scrollTop:0,focus(){}}),
      addEventListener(name,fn){this[name]=fn;},
    };
  },
  dismiss(){panel.isConnected=false;},
  controls(btn){returned=btn;},
  openApp(...args){opened=args;},
};
for (const file of ['wallpapers','common','wifi']) {
  const path = require.resolve('../ui/'+file+'.js');
  vm.runInNewContext(fs.readFileSync(path,'utf8'),context,{filename:path});
}
const flush = () => new Promise(resolve=>setImmediate(resolve));
function click(name, text='') {
  const button = panel.innerHTML.match(/<button\b[^>]*>[\s\S]*?<\/button>/g)
    .find(html=>html.includes('data-'+name) && html.includes(text));
  assert(button,'Missing '+name+' button '+text);
  assert.doesNotMatch(button,/^<button[^>]*\bdisabled\b/);
  const dataset = {[name]:button.match(/data-command="(\d+)"/)?.[1] || ''};
  panel.click({target:{closest:()=>({dataset})}});
}
async function confirm(text) {
  const count = mutations.length;
  click('command',text);
  assert.match(panel.innerHTML,/role="alertdialog"/);
  assert.equal(mutations.length,count,'No change before confirmation');
  click('apply');
  await flush();
  assert.equal(mutations.length,count+1,'One request per confirmation');
}

async function test() {
  const {showWifi,wifiSignal} = context;
  assert.equal(new Set([0,10,50,95].map(n=>wifiSignal(n))).size,4);
  showWifi(owner,true);
  await flush();
  assert.equal(bar.innerHTML,wifiSignal(92));
  assert.match(panel.innerHTML,/已连接 · 92%/);
  assert.match(panel.innerHTML,/开放网络/);
  assert.match(panel.innerHTML,/wf-lock/);
  assert.match(panel.innerHTML,/&lt;img/);
  assert.doesNotMatch(panel.innerHTML,/<img|Card <1>|A&B 1/);
  // Only the radio, the current network and the saved, available profile.
  assert.equal(panel.innerHTML.match(/data-command=/g).length,3);
  click('command','&lt;img');
  click('cancel');
  assert.equal(mutations.length,0);

  await confirm('&lt;img');
  assert.deepEqual(mutations.pop(),['network.connect',{id:'wlan1',profile:'A&B 1'}]);
  assert.match(panel.innerHTML,/已连接 · 53%/);
  await confirm('断开');
  assert.deepEqual(mutations.pop(),['network.disconnect',{id:'wlan1'}]);
  assert.doesNotMatch(panel.innerHTML,/已连接/);

  const before = reads;
  acceptOnly=true;
  await confirm('Home');
  assert.deepEqual(mutations.pop(),['network.connect',{id:'wlan1',profile:'Home'}]);
  assert(reads>before+1);
  assert.match(panel.innerHTML,/尚未确认/);
  acceptOnly=false;
  errors['network.connect']='failed <test>';
  await confirm('Home');
  assert.equal(mutations.pop()[0],'network.connect');
  assert.match(panel.innerHTML,/failed &lt;test&gt;/);
  delete errors['network.connect'];

  await confirm('wf-switch');
  assert.deepEqual(mutations.pop(),['network.setRadio',{kind:'wifi',name:radio.name,enabled:false}]);
  assert.match(panel.innerHTML,/Wi-Fi 已关闭/);
  click('back');
  assert.equal(returned,owner);

  devices=[]; radio.enabled=true;
  showWifi(owner);
  await flush();
  assert.match(panel.innerHTML,/未检测到无线网卡/);
  assert.doesNotMatch(panel.innerHTML,/data-back/);
  errors['network.wifi']='位置权限 <denied>';
  click('refresh'); await flush();
  assert.match(panel.innerHTML,/位置权限 &lt;denied&gt;/);
  delete errors['network.wifi'];
  devices=[adapter]; errors['network.radios']='policy';
  click('refresh'); await flush();
  assert.match(panel.innerHTML,/policy/);
  assert.match(panel.innerHTML,/Home/);
  click('settings');
  assert.deepEqual(opened,['settings','network']);

  showWifi(owner);
  const initial=panel.innerHTML;
  context.dismiss();
  await flush();
  assert.equal(panel.innerHTML,initial,'Ignored a late reply after dismissal');
  assert.equal(mutations.length,0,'No unexpected network changes');
  console.log('Wi-Fi popup tests passed (mock IPC only)');
}
test().catch(error=>{console.error(error);process.exitCode=1;});
