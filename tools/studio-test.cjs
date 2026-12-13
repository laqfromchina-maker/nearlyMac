// node tools/studio-test.cjs — simulated storage, canvases, UI and RPC only.
'use strict';
const fs=require('node:fs');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../ui/studio.js'),'utf8');
const expose='window.test={csvRows,csvValue,calculate,sheetFrom,design,rich,pattern,editors,readText};';
const writes=[],storage=new Map(),reports=[],timers=new Map();
let readOnly=false, tick=0;
function canvasContext(log=[]) {
  return new Proxy({}, {get:(_,key)=>(...args)=>{
    log.push([key,...args]);
    if(key==='createLinearGradient'||key==='createRadialGradient')return {addColorStop(...params){log.push(params);}};
    if(key==='measureText')return {width:8*args[0].length};
  }});
}
class Node {
  constructor() {
    this.selectors=new Map();
    this.handlers={};
    this.value=this.innerText=this.textContent='';
    this.style={};
    this.classList={toggle(){},add(){},remove(){}};
    this.children=[];
    this.childNodes=[];
    this.width=this.height=720;
    this.clientWidth=540;
    this.clientHeight=320;
    this.dataset={};
    this.hidden=true;
    this._html='';
  }
  get innerHTML(){return this._html;}
  set innerHTML(html) {
    this._html=html;
    if(html.includes('data-op="go"')) this.children=Array.from(html.matchAll(/data-op="go"/g),()=>new Node());
  }
  querySelector(sel) {
    if(!this.selectors.has(sel)) this.selectors.set(sel,new Node());
    return this.selectors.get(sel);
  }
  querySelectorAll(sel) {
    if(sel==='td') return Array.from(this.innerHTML.matchAll(/data-cell="([^"]+)"/g),m=>{
      const td=this.querySelector(m[1]);td.dataset.cell=m[1];return td;
    });
    const length={input:3,textarea:3,'aside canvas':4}[sel]||0;
    return Array.from({length},(_,i)=>this.querySelector(sel+i));
  }
  replaceChildren(){this.selectors.clear();}
  scrollIntoView(){}
  setAttribute(){}
  addEventListener(type,cb){this.handlers[type]=cb;}
  emit(type,e={}){return this.handlers[type]?.({target:this,stopPropagation(){},preventDefault(){},...e});}
  action(key,extra={},type='op') {
    const button={dataset:{[type]:key,...extra}};
    this.emit('click',{target:{closest:()=>button}});
  }
  focus(){document.activeElement=this;}
  select(){}
  getContext(){return canvasContext();}
  toDataURL(){return 'data:image/png;base64,UE5H';}
}
const document={createElement:()=>new Node(),queryCommandState:()=>false};
const env={
  document,window:{},AbortController,atob,TextDecoder,
  esc:text=>String(text).replaceAll('<','&lt;').replaceAll('>','&gt;'),traffic:()=>'',icon:()=>'',
  toast:msg=>reports.push(msg),
  localStorage:{getItem:key=>storage.get(key),setItem(key,v){if(readOnly)throw Error('quota');storage.set(key,v);}},
  rpc:(cmd,payload)=>{writes.push({cmd,payload});return Promise.resolve({name:'测试'});},
  ResizeObserver:class{observe(){}disconnect(){}},
  setTimeout:fn=>{timers.set(++tick,fn);return tick;},clearTimeout:id=>timers.delete(id),
  requestAnimationFrame:fn=>{timers.set(++tick,fn);return tick;},cancelAnimationFrame:id=>timers.delete(id),
};
vm.runInNewContext(source.replace('  const descriptions=',expose+'\n  const descriptions='),env);
const {studioApps:apps,test:t}=env.window;
const json=obj=>JSON.parse(JSON.stringify(obj));
assert.deepEqual(Object.keys(apps),['board','journal','pages','numbers','keynote','playground']);
assert.deepEqual(json(t.csvRows('a,"b,b","c""d"\r\n\n"one\ntwo",2,3\r\n')),[['a','b,b','c"d'],[''],['one\ntwo','2','3']]);
assert.throws(()=>t.csvRows('"bad quote'),/引号/);
assert.throws(()=>t.csvRows('x,'.repeat(26)+'y'),/26/);
assert.throws(()=>t.csvRows('x\n'.repeat(101)),/100/);
assert.throws(()=>t.csvRows('x'.repeat(4097)),/4096/);
assert.equal(t.csvValue('=1+1'),'"\'=1+1"');
assert.equal(t.csvValue(' -prompt'),'"\' -prompt"');
assert.equal(t.csvValue(-14),'"-14"');
assert.equal(t.csvValue('x"y'),'"x""y"');
const table=t.sheetFrom('2,4\n6,8\n');
Object.assign(table.cells,{
  C1:'=SUM(A1:B2)',C2:'=average(A1:B2)',C3:'=MIN(A1:B2)',C4:'=MAX(B2:A1)',
  C5:'=COUNT(B1:A2)',C6:'=A1*(B2-3)',C7:'=-12+5*3',C8:'=B1*25%',
  D1:'=D2',D2:'=D1',D3:'=1/0',D4:'=Z101',D5:'=window.alert()',D6:"'=x",D7:'='+ '('.repeat(49)+'1'+')'.repeat(49),
});
const read=t.calculate(table);
assert.deepEqual([1,2,3,4,5,6,7,8].map(n=>read('C'+n)),[20,5,2,8,4,10,3,1]);
assert.deepEqual([1,2,3,4,5,6,7].map(n=>read('D'+n)),['#CYCLE!','#CYCLE!','#DIV/0!','#REF!','#ERROR!','=x','#LIMIT!']);
assert.equal(t.rich({tag:'script',children:['<img onerror=alert()>']}),'<span>&lt;img onerror=alert()&gt;</span>');
assert.equal(t.rich(t.editors.pages.import('# 测试').nodes[0],true),'# 测试\n');
assert.equal(t.readText({name:'abc.txt',data:Buffer.from('你好').toString('base64')}),'你好');
for(const id of ['board','keynote','playground']) {
  const d=t.editors[id],data=d.blank(),file=JSON.stringify({version:1,type:id,data});
  assert.deepEqual(json(d.import(file)),json(data));
  assert.throws(()=>d.import(file.replace(id,'other')));
  assert.throws(()=>d.import(JSON.stringify({version:1,type:id,data:{items:[{}],slides:[{}],seed:NaN}})));
}
const drawing=(scene,seed)=>{
  const log=[];
  t.pattern({width:540,height:540,getContext:()=>canvasContext(log)},{...t.editors.playground.blank(),scene,seed});
  return JSON.stringify(log);
};
for(let i=0;i<4;i++) {
  const sample=drawing(i,12);
  assert.equal(sample,drawing(i,12));
  assert.ok(sample.length>500&&!sample.includes('null'));
}
assert.notEqual(drawing(0,12),drawing(0,13));
const library=id=>JSON.parse(storage.get('nearlyMac.studio.1.'+id));
const mount=id=>{const root=new Node();apps[id].mount(root);return root;};
async function smoke() {
  for(const [id,app] of Object.entries(apps)) {
    assert.match(app.icon(),/^<svg/);
    const root=mount(id),main=root.querySelector('.st-main'),get=sel=>main.querySelector(sel);
    const title=root.querySelector('.st-header input');
    title.value='测试-'+id;title.emit('input');
    if(id==='board') {
      main.action('note');get('textarea').value='便签';get('textarea').emit('blur');main.action('png');
      assert.equal(writes.at(-1).cmd,'creative.image');
      assert.equal(writes.at(-1).payload.data,'UE5H');
    }
    if(id==='journal') {
      get('textarea').value='手记文字';get('textarea').emit('input');main.action('star');
    }
    if(id==='numbers') {
      const field=get('input');field.value='=2+2';field.emit('blur');main.action('sum');
    }
    if(id==='keynote') {
      main.action('add');
      const heading=get('.sk-pane').querySelectorAll('textarea')[0];
      heading.value='第二页';heading.emit('input');
      main.action('play');assert.equal(get('.sk-show').hidden,false);
      root.emit('keydown',{key:'Escape'});assert.equal(get('.sk-show').hidden,true);
    }
    if(id==='pages') {
      get('article').childNodes=[{nodeType:3,nodeValue:'文稿内容'}];get('article').emit('input');
    }
    if(id==='playground') {
      main.action('scene',{index:2});main.action('png');
      assert.equal(writes.at(-1).cmd,'creative.image');
    }
    root.action('save',{},'st');await new Promise(resolve=>setImmediate(resolve));
    assert.equal(writes.at(-1).cmd,'document.save');
    assert.equal(root.beforeClose(),true);root.emit('dispose');
    const {data}=library(id).docs[0];
    if(id==='board') assert.equal(data.items[0].text,'便签');
    if(id==='pages') assert.equal(data.nodes[0],'文稿内容');
    if(id==='numbers') {
      assert.equal(data.cells.A2,'=SUM(A1:A1)');
      assert.equal(writes.at(-1).payload.text,'\ufeff"4"\r\n"4"');
    }
    if(id==='journal') assert.ok(data.star&&data.body==='手记文字');
    if(id==='keynote') assert.equal(data.slides[1].title,'第二页');
    if(id==='playground') assert.equal(data.scene,2);
    const again=mount(id);
    assert.equal(again.querySelector('.st-header input').value,title.value);
    again.action('new',{},'st');again.isDirty();assert.equal(library(id).docs.length,2);
    again.action('trash',{},'st');again.action('back',{},'st');again.isDirty();
    assert.equal(library(id).docs.length,2);
    again.action('trash',{},'st');again.action('confirm',{},'st');again.emit('dispose');
    assert.equal(library(id).docs.length,1);
  }
  const bad=mount('journal');readOnly=true;
  const title=bad.querySelector('.st-header input');title.value='无法存储';title.emit('input');
  assert.equal(bad.isDirty(),true);assert.equal(bad.beforeClose(),false);
  assert.match(bad.querySelector('.st-foot small').textContent,/未能保存/);
  assert.equal(library('journal').docs[0].title,'测试-journal');
  readOnly=false;bad.emit('dispose');
  assert.equal(timers.size,0);
  console.log('studio: 6 simulated editors passed, CSV, formulas, projects, deterministic drawing, persistence and quota recovery');
}
smoke().catch(err=>{console.error(err);process.exitCode=1;});
