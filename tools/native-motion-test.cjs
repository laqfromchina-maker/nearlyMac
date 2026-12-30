// Deterministic WinEvent + Dock regression checks. No system window is touched.
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
let time=0,scans=0,slow=null;
const calls=[],timers=new Map();
const env={
  hostConfig:{edges:true},prefs:{shellBars:true,windowsMotion:true,reduce:false},
  performance:{now:()=>time},desktopReady:true,currentDrag:false,
  setTimeout(fn,delay){const id=timers.size+100+(++time);timers.set(id,fn);return id;},
  clearTimeout:id=>timers.delete(id),scanWindows:()=>scans++,
  reducedMotion:()=>env.prefs.reduce,
  dockAnchor:group=>({x:10,y:720,size:50,group}),
  rpc:async(op,data={})=>{
    calls.push({op,...data});
    if(op==='windowMotion'&&slow!==null)return slow;
    return true;
  },
};
env.window=env;
vm.runInNewContext(fs.readFileSync(require.resolve('../ui/native-motion.js'),'utf8')+'\nwindow.api=NativeMotion;',env);
const api=env.api,log=()=>calls.splice(0),win=(id,focus=false,minimized=false)=>({id,focus,minimized,primary:true,group:'test'+id});
const incoming={x:111,y:555,size:47};
(async()=>{
  api.observed([win('first',true),win('second')]);
  api.observed([win('second',true),win('first')]);
  assert.equal(log().length,0,'startup and Alt+Tab should not open every window');
  api.launch('testthird',incoming);
  api.observed([win('second'),win('first'),win('third')]);
  assert.deepEqual(log(),[{op:'windowMotion',id:'third',open:true,before:false,anchor:incoming}]);
  api.observed([win('third',true)]);
  api.observed([win('third',true),win('late')]);
  time+=210;
  api.observed([win('third'),win('late',true)]);
  assert.deepEqual(log().map(x=>[x.id,x.open]),[['late',true]]);
  api.observed([win('late',true),win('delayed')]);
  time+=601;
  api.observed([win('late'),win('delayed',true)]);
  assert.equal(log().length,0);
  api.observed([win('late',false,true),win('delayed',true)]);
  assert.deepEqual(log().map(x=>[x.id,x.open]),[['late',false]],'title bar minimize');
  api.observed([win('late',true)]);
  assert.deepEqual(log().map(x=>[x.id,x.open]),[['late',true]],'direct restore');
  await api.toggle(win('late'),incoming,'late');
  assert.deepEqual(log().map(x=>x.op),['windowMotion','toggleWindow']);
  api.observed([win('late',false,true)]);
  assert.equal(log().length,0,'do not replay a handled minimize');
  await api.toggle(win('late',false,true),incoming,'desktop');
  assert.deepEqual(log().map(x=>[x.op,x.before]),[['windowMotion',true],['focus',undefined]]);
  api.observed([win('late',true)]);
  assert.equal(log().length,0,'do not replay a handled restore');
  api.observed([win('late'),win('many1'),win('many2')]);
  api.observed([win('late',false,true),win('many1',false,true),win('many2',false,true)]);
  assert.equal(log().length,0,'switching spaces must not start a storm');
  let done;
  slow=new Promise(resolve=>{done=resolve;});
  const wait=api.toggle(win('late',false,true),incoming,'desktop');
  await api.toggle(win('late',false,true),incoming,'desktop');
  done(true);await wait;
  assert.deepEqual(log().map(x=>x.op),['windowMotion','stopMotion'],'a cancelled restore took focus');
  slow=new Promise(resolve=>{done=resolve;});
  const stalled=api.toggle(win('stalled',false,true),incoming,'desktop');
  assert.equal(timers.size,1);
  for(const fn of [...timers.values()])fn();
  await stalled;
  assert.deepEqual(log().map(x=>x.op),['windowMotion','stopMotion','focus'],'stalled effect blocked a real restore');
  api.observed([win('stalled',true)]);
  done(true);await Promise.resolve();
  assert.equal(log().length,0,'stale completion or observer replayed the stalled restore');
  slow=new Promise(resolve=>{done=resolve;});
  const away=api.toggle(win('old',false,true),incoming,'desktop');
  api.interrupt();await away;
  done(true);await Promise.resolve();
  assert.deepEqual(log().map(x=>x.op),['windowMotion','stopMotion'],'old restore stole focus');
  assert.equal(timers.size,0);
  slow=null;
  env.prefs.reduce=true;
  api.observed([win('disabled',true)]);
  await api.toggle(win('disabled',true),incoming,'disabled');
  env.prefs.reduce=false;
  api.observed([{...win('aux',true),primary:false}]);
  assert.deepEqual(log().map(x=>x.op),['toggleWindow']);
  for(let i=0;i<100;i++)api.changed();
  assert.equal(timers.size,2);
  for(const fn of timers.values())fn();
  assert.equal(scans,2);timers.clear();
  env.currentDrag=true;api.changed();assert.equal(timers.size,0);
  console.log('Native motions passed: foreground lag, Dock, titlebar, focus, cancellation, reduced motion, bulk changes, event coalescing.');
})().catch(error=>{console.error(error);process.exitCode=1;});
