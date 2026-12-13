// node tools/activity-test.cjs. All samples and app windows are simulated.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

class Element {
  constructor() {
    this.dataset = {};
    this.style = {setProperty(){}};
    this.classList = {toggle(){},contains:key=>key==='stage-away'&&this.away};
    this.listeners = new Map();
    this.attributes = new Map();
    this.children = [];
    this.selectors = new Map();
    this.clientHeight = 351;
    this.offsetHeight = 27;
    this.isConnected = true;
    this.scrollTop = 0;
    this.value = this.textContent = '';
  }
  querySelector(sel) {
    if (!this.selectors.has(sel)) this.selectors.set(sel,new Element());
    return this.selectors.get(sel);
  }
  querySelectorAll(sel) {
    const size = {path:4,span:5,'[data-am-tab]':4}[sel] || 0;
    return Array.from({length:size},(_,i)=>this.querySelector(sel+i));
  }
  append(node) { this.children.push(node); }
  setAttribute(name,value) { this.attributes.set(name,value); }
  getAttribute(name) { return this.attributes.get(name); }
  matches(selector) { return this.moving||(this.away&&selector.includes('.stage-away')); }
  addEventListener(name,fn) { this.listeners.set(name,fn); }
  removeEventListener(name) { this.listeners.delete(name); }
  emit(name,event={}) { this.listeners.get(name)?.(event); }
  focus() { document.activeElement = this; }
  select() {}
}
const document = new Element(), window = new Element(), root = new Element();
document.createElement = () => new Element();
const find = sel => root.querySelector(sel);
const part = name => find('.am-' + name);
const button = name => find('[data-am="'+name+'"]');
for (const name of ['values','summary']) {
  for (let i=0;i<3;i++) part(name).append({firstElementChild:new Element(),lastElementChild:new Element()});
}
part('shade').hidden = true;
const system = {
  cpu:33,user:22,kernel:11,idle:67,cores:8,memoryTotal:8000000,memoryUsed:4000000,
  memoryAvailable:4000000,threads:3000,processes:1000,networkIn:2048,networkOut:0,
  diskRead:null,diskWrite:null,
};
const proc = (pid,cpu) => ({pid,id:'pid-'+pid,name:'worker-'+pid,cpu,memory:4096,private:4096});
const first = {...proc(1,99),name:'<test>.exe',isApp:true,canQuit:true};
const limited = {...proc(2,null),id:null};
let rows = [first,limited,...Array.from({length:998},(_,i)=>proc(i+3,5))];
let reads = 0, pending, failure = '', disposed = 0, delayed = false;
const quits = [], details = [], timers = new Map();
let sequence = 0;
class Observer {
  observe() {}
  disconnect(){disposed++;}
}
const env = {
  window,document,icon:()=>'',traffic:()=>'',toast(){},esc:String,
  currentDrag:false,flights:new Map(),overlay:{hidden:true},
  ResizeObserver:Observer, MutationObserver:Observer,
  setTimeout(fn){const id=++sequence;timers.set(id,fn);return id;},
  clearTimeout(id){timers.delete(id);},
  async rpc(method,data) {
    if (method==='activity.sample') {
      reads++;
      if (failure) throw Error(failure);
      if (delayed) return new Promise(resolve=>{pending=resolve;});
      return {system,processes:rows};
    }
    if (method==='activity.details') {
      details.push(data.id);
      return {id:data.id,parentPid:300,handles:256};
    }
    assert.equal(method,'activity.quit');
    assert.equal(data.confirmed,true);
    quits.push(data.id);
    return {requested:1};
  },
};
const flush = () => new Promise(resolve=>setImmediate(resolve));
function tick() {
  assert.equal(timers.size,1,'one polling loop');
  const [id,fn] = [...timers][0];
  timers.delete(id);
  return fn();
}
function click(action) {
  const b = typeof action==='string' ? button(action) : action;
  if (typeof action==='string') b.dataset.am=action;
  root.emit('click',{target:{closest:sel=>sel==='button'?b:null}});
}
function choose(index) {
  const row = part('body').children[index];
  root.emit('click',{target:{closest:s=>s==='.am-row'?row:null}});
}
function filter(query) {find('input').value=query;find('input').emit('input');}
async function test() {
  vm.runInNewContext(fs.readFileSync(require.resolve('../ui/activity.js'),'utf8'),env);
  env.mountActivity(root);
  for (const [object,key,value] of [[env,'currentDrag',true],[root,'moving',true],[env.flights,'unused',true]]) {
    object[key]=value;
    if (object===env.flights) object.set('test',true);
    await tick();
    object[key]=false;
    if (object===env.flights) object.clear();
  }
  assert.equal(reads,0);
  await tick();
  const pool = part('body').children, row = pool[0];
  assert(pool.length>10 && pool.length<30);
  assert.equal(row.querySelector('bdi').textContent,first.name);
  assert(!row.innerHTML.includes('<test>'));
  choose(0);
  click('detail');await flush();
  assert.deepEqual(details,[first.id]);
  assert.match(part('card').querySelector('dl').innerHTML,/256/);
  click('request');click('cancel');
  assert.equal(quits.length,0);
  click('quit');assert.equal(quits.length,0);
  click('request');click('request');await flush();
  assert.deepEqual(quits,[first.id]);
  first.cpu = 2;
  await tick();
  assert.equal(row,pool[0]);
  assert.notEqual(row.dataset.key,'id:'+first.id);
  assert(!button('quit').disabled);
  click('quit');
  rows[0] = {...first,id:'pid-reused'};
  await tick();
  click('request');
  assert.equal(quits.length,1,'No close after PID reuse');
  click('cancel');
  filter('worker-2');
  click({dataset:{amSort:'pid'}});
  choose(0);click('detail');
  assert.match(part('card').querySelector('p').textContent,/受限/);
  assert(button('quit').disabled);
  assert.equal(details.length,1);
  click('cancel');
  filter('');
  for (const tab of ['memory','disk','network','cpu']) {
    click({dataset:{amTab:tab}});
    assert.equal(part('content').dataset.tab,tab);
    if (tab==='disk') assert.match(part('graph').querySelector('small').textContent,/不可用/);
    if (tab==='network') assert.match(part('values').children[0].lastElementChild.textContent,/KB\/s/);
  }
  click('pause');assert.equal(timers.size,0);
  click('pause');
  failure='权限受限';await tick();assert.match(part('status').textContent,/权限受限/);
  failure='';await tick();
  assert.equal(row,pool[0]);
  assert.match(part('graph').querySelector('path2').getAttribute('d'),/^M/);
  root.hidden = true;
  const before = reads;
  await tick();assert.equal(reads,before);
  root.hidden=false;document.hidden=true;click('refresh');
  assert.equal(reads,before);
  document.hidden=false;root.away=true;click('refresh');
  assert.equal(reads,before,'Stage Manager should suspend sampling');
  root.away=false;delayed=true;click('refresh');
  const previous = row.dataset.key;
  root.emit('dispose');
  pending({system,processes:[proc(123,1)]});await flush();
  assert.equal(row.dataset.key,previous);
  assert.equal(disposed,2);assert.equal(window.listeners.size,0);assert.equal(timers.size,0);
  console.log('Activity Monitor checks passed (mock IPC, 1000 processes, '+pool.length+' reusable rows)');
}
test().catch(error=>{console.error(error);process.exitCode=1;});
