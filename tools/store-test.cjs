// node tools/store-test.cjs
// No child_process, browser, network, filesystem writes, installers or devices.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
class Element {
  constructor(){
    this.children=new Map();
    this.listeners=new Map();
    this.value=this.textContent=this.innerHTML='';
    this.dataset={};
    this.scrollTop=0;
  }
  querySelector(sel){
    if(!this.children.has(sel))this.children.set(sel,new Element());
    return this.children.get(sel);
  }
  querySelectorAll(){return [];}
  insertAdjacentHTML(where,html){assert.equal(where,'beforeend');this.innerHTML+=html;}
  remove(){}
  setAttribute(name,value){this[name]=value;}
  addEventListener(name,fn){this.listeners.set(name,fn);}
  dispatch(name,arg={}){this.listeners.get(name)?.(arg);}
  click(market,arg=''){
    const b=this.querySelector('[data-market="'+market+'"]');
    b.dataset={market,arg};
    this.dispatch('click',{target:{closest:()=>b}});
  }
  type(q){
    const search=this.querySelector('.mc-search input');
    search.value=q;search.dispatch('keydown',{key:'Enter',preventDefault(){},stopPropagation(){}});
  }
  html(sel='main'){return this.querySelector(sel).innerHTML;}
  focus(){}
}
const calls=[],timers=new Set(),flush=()=>new Promise(resolve=>setImmediate(resolve));
const runTimers=async()=>{for(const t of [...timers]){timers.delete(t);await t();}await flush();};
const pkg={id:'Vendor.App',name:'<App>',version:'2.0',publisher:'<Vendor>',description:'<img onerror=alert()>',source:'winget'};
const history={managed:true,scope:'user',time:100000,installedAt:100000,version:'1.0',matched:true,operation:'install'};
const local=[{...pkg,installed:true,version:'1.0',available:'2.0',history},
  {...pkg,id:'Vendor.B',name:'Existing',installed:true,available:''},
  {...pkg,id:'Vendor.C',name:'Replaced',installed:true,history:{...history,matched:false}},
  {...pkg,id:'Vendor.D',name:'Upgraded',installed:true,history:{...history,managed:false}}];
let status=true,task=null,mode='install',cancel=false,delay,badPlan=false;
const completed=[];let reindexed=0;
const mock={
  'store.status':()=>{if(!status)throw Error('Missing WinGet');return {version:'v1.30'};},
  'store.search':({query})=>query==='stale'?new Promise(resolve=>{delay=resolve;}):query==='none'?[]:[pkg],
  'store.list':()=>local,
  'store.history':()=>[{...history,id:pkg.id,name:pkg.name,publisher:pkg.publisher,source:'winget',installer:'msi',hash:'d'.repeat(64),previous:'0.3'}],
  'store.detail':({id})=>({...pkg,id,ticket:11,operation:mode,...(mode==='upgrade'?{installedVersion:'1.0',history}:{})}),
  'store.review':({ticket,scope})=>{
    assert.equal(ticket,11);
    return {...pkg,scope,ticket:12,operation:mode,url:'https://example.test/installer.exe',hash:'a'.repeat(64),version:badPlan?'3.0':'2.0'};
  },
  'store.dismiss':()=>null,
  'store.begin':data=>{
    assert.deepEqual({...data},{id:pkg.id,source:'winget',version:'2.0',ticket:12,scope:mode==='upgrade'?'machine':'user',operation:mode,confirmed:true});
    return task={...pkg,job:mode==='upgrade'?14:12,operation:mode,scope:data.scope,done:false,message:'Checking',canCancel:true};
  },
  'store.task':()=>task,
  'store.cancel':({job})=>{
    assert.equal(job,12);
    return task={...task,canCancel:false,stopping:true};
  },
};
const ctx={
  notifyLocal:(id,text)=>completed.push([id,text]),indexApps:()=>{reindexed++;},
  window:{confirm:()=>cancel},traffic:()=>'',setTimeout:f=>{timers.add(f);return f;},clearTimeout:f=>timers.delete(f),
  esc:v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),
  rpc:async(name,v={})=>{
    calls.push({name,v});
    assert.ok(Object.hasOwn(mock,name),name);
    return mock[name](v);
  },
};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../ui/store.js'),'utf8'),ctx);
const app=ctx.window.storeApps.store;
assert.equal(calls.length,0);
assert.match(app.icon(),/^<svg.*linearGradient/s);
const count=name=>calls.filter(c=>c.name===name).length;
(async()=>{
  const root=new Element(),get=s=>root.querySelector(s);
  app.mount(root);
  await flush();
  assert.deepEqual(calls.map(c=>c.name),['store.status','store.task','store.list']);
  assert.match(root.html(),/发现/);
  assert.match(root.html(),/Windows 应用/);
  root.click('feature','1');assert.match(root.html(),/Obsidian/);
  root.click('page','categories');assert.match(root.html(),/创意/);
  root.click('group','3');assert.match(root.html(),/Tencent\.QQ\.NT/);
  root.type('微信');await flush();
  assert.equal(calls.at(-1).v.query,'微信');
  assert.match(root.html('.mc-remote'),/&lt;App&gt;/);
  assert.match(root.html('.mc-remote'),/经 nearlyMac 安装/);
  assert.match(root.html('.mc-remote'),/mc-history-line.*仅当前用户/);
  assert.match(root.html('.mc-remote'),/本机版本 1\.0 → 2\.0/);
  assert.equal(count('store.list'),1);
  root.type('stale');await flush();
  root.type('none');await flush();
  delay([pkg]);await flush();
  assert.match(root.html('.mc-remote'),/没有找到/);
  root.click('detail',pkg.id);await flush();
  assert.doesNotMatch(root.html(),/<img/);
  assert.match(root.html(),/Windows/);assert.match(root.html(),/仅当前用户/);
  get('.mc-scope').value='user';
  root.click('confirm');await flush();
  assert.equal(count('store.begin'),0);
  badPlan=true;root.click('review');await flush();
  assert.equal(get('.mc-sheet').hidden,true);
  badPlan=false;root.click('review');await flush();
  assert.equal(get('.mc-sheet').hidden,false);
  const sheet=root.html('.mc-sheet');
  for(const term of ['Vendor.App','2.0','winget','仅当前用户','SHA-256'])assert.ok(sheet.includes(term));
  root.click('confirm');await flush();
  assert.equal(count('store.begin'),0);
  root.click('dismiss');await flush();
  assert.equal(count('store.dismiss'),1);
  root.click('review');await flush();
  get('.mc-ack').checked=true;get('.mc-ack').dispatch('change');
  root.click('confirm');root.click('confirm');await flush();
  assert.equal(count('store.begin'),1);
  task.percent=46;await runTimers();assert.match(root.html('.mc-job'),/46%/);
  root.click('stop');await flush();assert.equal(count('store.cancel'),0);
  cancel=true;root.click('stop');await flush();assert.equal(count('store.cancel'),1);
  task={...task,done:true,ok:false,message:'Stopped'};await runTimers();
  assert.equal(completed.length,1);assert.equal(reindexed,0);
  root.click('page','history');await flush();
  assert.match(root.html('.mc-journal'),/0\.3 → 1\.0/);
  assert.match(root.html('.mc-journal'),/&lt;Vendor&gt;/);
  assert.match(root.html('.mc-journal'),/d{64}/);
  get('.mc-find').value='missing';get('.mc-find').dispatch('input');
  assert.match(root.html('.mc-journal'),/没有匹配的记录/);
  root.click('page','installed');await flush();
  const rows=root.html('.mc-results');
  for(const term of ['经 nearlyMac 安装','Windows 已有','商店记录与本机版本或范围未匹配','经 nearlyMac 更新'])assert.ok(rows.includes(term));
  get('.mc-own-only').checked=true;get('.mc-own-only').dispatch('change');
  assert.doesNotMatch(root.html('.mc-results'),/Existing|Replaced|Upgraded/);
  get('.mc-own-only').checked=false;
  root.click('page','updates');await flush();
  assert.match(root.html('.mc-results'),/1\.0 → 2\.0/);
  assert.equal(count('store.begin'),1);
  mode='upgrade';root.click('detail',pkg.id);await flush();
  assert.match(root.html(),/商店操作记录/);
  get('.mc-scope').value='machine';root.click('review');await flush();
  assert.match(root.html('.mc-sheet'),/所有用户/);
  get('.mc-ack').checked=true;get('.mc-ack').dispatch('change');
  root.click('confirm');await flush();assert.equal(count('store.begin'),2);
  const views=count('store.detail');
  task={...task,done:true,ok:true,message:'Updated'};
  mock['store.detail']=()=>({...pkg,installedVersion:'2.0',blocked:'最新版本',history:{...history,scope:'machine',version:'2.0',previous:'1.0',operation:'upgrade'}});
  await runTimers();assert.equal(count('store.detail'),views+1);
  assert.match(root.html(),/最新版本/);assert.match(root.html(),/记录范围/);
  assert.doesNotMatch(root.html(),/data-market="review"/);
  root.click('records',pkg.id);await flush();
  assert.equal(get('.mc-find').value,pkg.id);
  assert.match(root.html('.mc-journal'),/0\.3 → 1\.0/);
  mock['store.detail']=()=>({...pkg,history:{...history,absent:true,matched:false}});
  root.click('detail',pkg.id);await flush();
  assert.match(root.html(),/仅有历史记录 · 本机未检测到/);
  assert.doesNotMatch(root.html(),/在启动台中查找|经 nearlyMac 安装/);
  assert.equal(completed.length,2);assert.equal(reindexed,1);
  assert.equal(completed[1][0],'store');assert.match(completed[1][1],/更新已完成/);
  status=false;root.click('status');await flush();
  assert.match(get('.mc-notice').textContent,/Missing WinGet/);
  root.goto({package:'Tencent.QQ.NT'});await flush();
  assert.equal(calls.at(-1).name,'store.detail');
  assert.equal(calls.at(-1).v.id,'Tencent.QQ.NT');
  const totalCalls=calls.length;
  root.goto({package:'Unknown.Example'});await flush();
  assert.equal(calls.length,totalCalls);
  assert.equal(count('store.begin'),2);
  root.dispatch('dispose');assert.equal(timers.size,0);
  console.log('Store mock passed: navigation, search, stale results, escrowed offers, consent, cancellation, receipts and updates.');
})().catch(err=>{console.error(err);process.exitCode=1;});
