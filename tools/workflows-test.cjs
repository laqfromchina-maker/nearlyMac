// Run with node tools/workflows-test.cjs. No files are created and no real
// applications are started. All input, storage, app launch and RPC are mocks.
'use strict';
const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {webcrypto}=require('node:crypto');
const source=fs.readFileSync(require.resolve('../ui/workflows.js'),'utf8');
const testExports='window.test={catalog,compile,parseStep,templates,perform,saveRecipe,targets,transform,copies,decodeText,generate,assess};';
class Element{
  constructor(){
    this.style={setProperty(){}};
    this.classList={contains:()=>true};
    this.hidden=false;
    this.value=this.textContent='';
    this.dataset={};
    this.nodes=new Map();
    this.handlers={};
  }
  querySelector(sel){
    if(!this.nodes.has(sel)){
      const n=new Element();
      if(sel==='[data-kind]')n.value='打开';
      if(sel==='[type=range]')n.value='22';
      if(sel.startsWith('[type=checkbox]'))n.checked=true;
      if(sel==='[data-target]')n.value='notes';
      this.nodes.set(sel,n);
    }
    return this.nodes.get(sel);
  }
  querySelectorAll(sel){
    if(sel==='[data-opt]'){
      const suffix=this.querySelector('suffix');suffix.dataset.opt='suffix';suffix.value=' 副本';
      return [suffix];
    }
    return Array.from({length:({'article p':2,'[type=checkbox]':5,'.wf-score i':5})[sel]||0},(_,i)=>this.querySelector(sel+i));
  }
  setAttribute(k,v){this[k]=v;}
  insertAdjacentHTML(){}
  addEventListener(type,fn,opts){
    const wrapper=(e)=>{if(!opts?.signal.aborted)return fn(e);};
    (this.handlers[type]??=[]).push(wrapper);
  }
  async emit(type,e={}){
    for(const fn of this.handlers[type]||[])await fn({target:this,stopPropagation(){},preventDefault(){},...e});
  }
  async action(wf,extra={}){await this.emit('click',{target:{closest:()=>({dataset:{wf,...extra}})}});}
  dispatchEvent(e){return this.emit(e.type);}
  focus(){}
}
const window=new Element(),document=new Element(),local=new Map(),calls=[],alerts=[],saves=[];
const env={
  window,document,TextEncoder,TextDecoder,AbortController,Event,atob,crypto:webcrypto,
  MutationObserver:class{observe(){}disconnect(){}},
  icon:()=>'',traffic:()=>'',esc:s=>String(s).replaceAll('<','&lt;').replaceAll('>','&gt;'),
  openApp:(...args)=>{calls.push(args);},builtin:{},
  localStorage:{getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v)},
  toast:text=>alerts.push(text),
  rpc:async(cmd,data)=>{saves.push({cmd,data});return {names:['demo.txt'],errors:[]};},
  setTimeout:(fn,delay)=>setTimeout(fn,delay>=120000?delay:0),clearTimeout,
};
vm.runInNewContext(source.replace('  const mounts=',testExports+'\n  const mounts='),env);
const {workflowApps:apps,test:t}=window;
const json=v=>JSON.parse(JSON.stringify(v));
const mount=(app,initial)=>{const root=new Element();apps[app].mount(root,initial);return root;};
Object.assign(env.builtin,t.targets.打开,{finder:'访达',settings:'设置'});
assert.deepEqual(Object.keys(apps),['shortcuts','automator','scripteditor','tips','passwords']);
for(const app of Object.values(apps))assert.match(app.icon(),/^<svg/);
for(const def of t.templates)assert.equal(t.compile(def.steps.join('\n')).length,def.steps.length);
for(const invalid of ['打开 terminal','打开 task:1','打开 app-aab1','设置 toString','打开 __proto__',
  '打开 ../demo','设置 "power"','前往 \\\\server','等待 0','等待 5001','提示 '+'x'.repeat(121),
  '运行 X','打开 notes; shell','shell powershell','javascript:alert()','等待 5000\n'.repeat(5),'打开 notes\n'.repeat(25)]){
  assert.throws(()=>t.compile(invalid));
}
const f=t.compile('# 我的脚本\n\n打开 notes\n前往 documents\n设置 dock\n提示 测试完成');
assert.equal(f[0].line,3);
assert.throws(()=>t.compile('打开 notes\nunknown'),/第 2 行/);
t.saveRecipe('测试',f);
assert.throws(()=>t.saveRecipe('测试',f),/名称/);
assert.equal(t.compile('运行 测试',t.catalog()).length,4);
assert.throws(()=>t.compile('运行 循环',[{name:'循环',steps:['运行 循环']}]));
const config={find:'abc',replace:'$&',trim:true,blanks:true,unique:true,sort:true,number:true,eol:'crlf',txt:true,suffix:' 副本'};
assert.equal(t.transform(' abc\r\nabc\r\n\n',config),'1. $&\r\n');
assert.equal(t.transform('b\na\na',{unique:true,sort:true,casing:'upper'}),'A\nB');
assert.equal(t.transform('abc\rXYZ\n',{casing:'lower'}),'abc\nxyz\n');
assert.throws(()=>t.transform('x'.repeat(20000),{find:'x',replace:'x'.repeat(140)}),/过大/);
assert.throws(()=>t.transform('\n'.repeat(50000),{sort:true}),/50000/);
assert.equal(t.decodeText(Uint8Array.from([255,254,65,0,66,0])),'AB');
assert.throws(()=>t.decodeText(Uint8Array.from([0])),/二进制/);
assert.deepEqual(json(t.copies([{name:'演示.MD',text:'abc'}],config)),[{name:'演示 副本.txt',text:'1. $&'}]);
assert.throws(()=>t.copies([{name:'文件.exe',text:''}],config));
assert.throws(()=>t.copies(Array(33).fill({name:'x.txt',text:''}),config));
assert.throws(()=>t.copies([{name:'x.txt',text:''}],{...config,suffix:'../x'}));
for(const length of [12,25,64]){
  const generated=t.generate(length,[true,true,true,true],true);
  assert.equal(generated.length,length);
  for(const re of [/[A-Z]/,/[a-z]/,/[0-9]/,/[^a-zA-Z0-9]/])assert.match(generated,re);
  assert.doesNotMatch(generated,/[Il1O0o|]/);
}
assert.match(t.generate(20,[false,false,true,false],false),/^[0-9]{20}$/);
assert.throws(()=>t.generate(10,[true]));
assert.throws(()=>t.generate(20,[]));
assert.equal(t.assess('测试').len,2);
assert.ok(t.assess('aaaaaaaAAAAAA1111111111!').score<2);
assert.ok(t.assess('password12345').score<2);
async function run(){
  await t.perform(f,new AbortController().signal,()=>{});
  assert.deepEqual(calls,[['notes',undefined],['finder','documents'],['settings','dock']]);
  assert.match(alerts[0],/测试完成/);
  const scope=new AbortController();scope.abort();
  await t.perform(f,scope.signal,()=>{});
  await assert.rejects(t.perform([{op:'打开',value:'terminal'}],new AbortController().signal,()=>{}));
  assert.equal(calls.length,3);
  const a=mount('shortcuts');
  await a.action('new');await a.action('append');
  const name=a.querySelector('.wf-title input');name.value='写下想法';await name.emit('input');
  assert.equal(a.isDirty(),true);await a.action('save');
  assert.equal(a.isDirty(),false);await a.action('run');assert.equal(calls.at(-1)[0],'notes');
  await a.action('remove');await a.action('cancel');assert.equal(t.catalog().length,2);
  await a.emit('dispose');
  const s=mount('scripteditor',{source:'运行 写下想法\n设置 dock',name:'写作环境'});
  await s.action('check');assert.match(s.querySelector('.wf-report pre').textContent,/检查通过/);
  await s.action('make');assert.equal(t.catalog().length,3);
  await s.action('run');assert.deepEqual(calls.at(-1),['settings','dock']);
  const before=calls.length;
  s.querySelector('textarea').value='打开 activity\n打开 terminal';
  await s.action('run');assert.equal(calls.length,before);
  await s.emit('dispose');
  const p=mount('passwords'),snapshot=JSON.stringify([...local]);
  const secret=p.querySelector('.wf-secret input');
  assert.equal(secret.value.length,22);
  await p.action('check');secret.value='12345';await secret.emit('input');
  await window.emit('blur');assert.equal(secret.value,'');
  await p.emit('dispose');assert.equal(JSON.stringify([...local]),snapshot);
  const automator=mount('automator'),picker=automator.querySelector('[type=file]');
  picker.files=['a.txt','b.md'].map(name=>({name,size:4,arrayBuffer:async()=>new TextEncoder().encode('test').buffer}));
  await picker.emit('change');
  await automator.action('save');assert.equal(saves.length,0);
  await automator.action('cancel');assert.equal(saves.length,0);
  await automator.action('save');await automator.action('ok');
  assert.equal(saves[0].cmd,'workflow.copies');
  assert.deepEqual(json(saves[0].data.files.map(f=>f.name)),['a 副本.txt','b 副本.md']);
  await automator.emit('dispose');
  const tips=mount('tips');
  await tips.action('next');await tips.action('try');assert.equal(calls.at(-1)[0],'activity');
  await tips.action('mark');assert.match(tips.querySelector('.wf-app>footer').textContent,/1 \/ 8/);
  await tips.emit('dispose');
  console.log('workflows: safe scripts, editor + shortcut round trip, validation, conversion, offline generator, blur cleanup and tips passed');
}
run().catch(e=>{console.error(e);process.exitCode=1;});
