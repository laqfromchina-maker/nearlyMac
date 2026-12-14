// Exercise the application queues while a monitor is unresponsive.
'use strict';
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('node:fs').readFileSync(require.resolve('../ui/preferences.js'),'utf8');
const requests=[],alerts=[],timers=new Map();
let sequence=0;
const context={
  rpc:(action,data)=>new Promise((resolve,reject)=>requests.push({action,data,resolve,reject})),
  toast:text=>alerts.push(text),
  setTimeout:fn=>{timers.set(++sequence,fn);return sequence;},
  clearTimeout:id=>timers.delete(id),
};
vm.runInNewContext(source.slice(source.indexOf('function brightnessChannel('),source.indexOf('function paintBrightness(')),context);
const tick=async()=>{
  const pending=[...timers.values()];timers.clear();
  pending.forEach(task=>task());
  await new Promise(resolve=>setImmediate(resolve));
};
(async()=>{
  let h,s;
  const hardware=context.brightnessChannel('brightness',120,state=>h=state);
  const software=context.brightnessChannel('dim',16,state=>s=state);
  hardware.refresh();software.refresh();hardware.refresh();
  assert.deepEqual(requests.map(r=>r.action),['brightness.get','dim.get']);
  requests[1].resolve({level:70});await tick();
  for(let n=70;n<90;n++)software.set(n);
  await tick();
  assert.equal(requests[2].action,'dim.set');assert.equal(requests[2].data.level,89);
  software.set(64);software.refresh();await tick();
  assert.equal(requests.length,3);
  requests[2].resolve({level:89});await tick();
  assert.equal(s.level,64);assert.equal(requests[3].data.level,64);
  requests[3].resolve({level:64});requests[0].reject(Error('DDC/CI unavailable'));await tick();
  assert.equal(h.level,null);assert.equal(s.level,64);assert.equal(s.busy,false);
  hardware.set(45);hardware.refresh();requests[4].resolve({level:50,devices:2});await tick();
  hardware.set(10);hardware.set(20);hardware.set(30);await tick();
  assert.equal(requests[5].action,'brightness.set');assert.equal(requests[5].data.level,30);
  software.set(100);await tick();
  requests[6].resolve({level:100});requests[5].resolve({level:31,failed:1});await tick();
  assert.equal(h.level,31);assert.equal(s.level,100);assert.equal(alerts.length,1);
  for(const value of [NaN,undefined,'25',101,-1,0.5])hardware.set(value);
  await tick();assert.equal(requests.length,7);
  console.log('Independent brightness channels, retries, coalescing and stale replies passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
