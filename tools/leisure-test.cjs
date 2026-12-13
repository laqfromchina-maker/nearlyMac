'use strict';
// Pure Node checks, with no browser, network, OS calls or external packages.
const assert=require('node:assert/strict');
global.window={};
global.esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const f=require('../ui/leisure.js');

function fen(value){
  const [rows,turn='w',flags='-',ep='-']=value.split(' ');
  const board=[...rows.replaceAll('/','').replace(/\d/g,d=>' '.repeat(+d))].map(s=>s.trim());
  assert.equal(board.length,64);
  return {board,turn,ep:board.findIndex((_,i)=>f.nameOf(i)===ep),rights:flags.replace('-',''),half:0};
}
function perft(s,depth){
  const moves=f.legal(s);
  return depth===1?moves.length:moves.reduce((n,m)=>n+perft(f.advance(s,m),depth-1),0);
}
function pick(s,code){
  const m=f.legal(s).find(m=>f.nameOf(m.from)+f.nameOf(m.to)+(m.promote||'')===code);
  assert.ok(m,'Missing legal move '+code);
  return f.advance(s,m);
}
const start=f.chessStart();
assert.deepEqual([1,2,3,4].map(d=>perft(start,d)),[20,400,8902,197281]);
const kiwipete=fen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -');
assert.deepEqual([1,2,3].map(d=>perft(kiwipete,d)),[48,2039,97862]);
const castles=fen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq');
assert.equal(f.legal(castles).filter(m=>m.castle).length,2);
assert.equal(pick(castles,'e1c1').board[59],'R');
assert.equal(pick(castles,'e1g1').rights,'kq');
assert.equal(pick(castles,'a1a8').rights,'Kk');
const pinned=fen('k3r3/8/8/3pP3/8/8/8/4K3 w - d6');
assert.ok(!f.legal(pinned).some(m=>m.ep));
assert.equal(pick(fen('k7/8/8/3pP3/8/8/8/4K3 w - d6'),'e5d6').board[27],'');
assert.equal(f.legal(fen('7k/P7/8/8/8/8/8/7K')).filter(m=>m.promote).length,4);
assert.equal(pick(fen('7k/P7/8/8/8/8/8/7K'),'a7a8N').board[0],'N');
const attack=['f2f3','e7e5','g2g4'].reduce(pick,start);
const mate=pick(attack,'d8h4');
assert.match(f.result(mate,f.legal(mate),[]),/黑方将死白方/);
assert.deepEqual(f.advance(attack,f.opponent(attack,f.legal(attack))),mate);
assert.match(f.result(fen('7k/5Q2/6K1/8/8/8/8/8 b'),[],[]),/无子可动/);
assert.ok(f.insufficient(fen('7k/8/8/8/8/8/8/K7')));
const first=f.position(start,f.legal(start));
assert.match(f.result(start,f.legal(start),[first,first,first]),/三次/);
assert.match(f.result({...start,half:100},f.legal(start),[]),/五十/);
assert.deepEqual(start,f.chessStart());

const dark=Array(25).fill(0);
for(const square of [0,2,12]){
  const lit=f.lights(dark,square);
  assert.equal(lit.filter(Boolean).length,square===0?3:square===2?4:5);
  assert.deepEqual(f.lights(lit,square),dark);
}
assert.deepEqual(f.shuffle([0,1,1,2,2,3]).sort(),[0,1,1,2,2,3]);

for(const [formula,x,want] of [
  ['-2^2',0,-4],['2^-3',0,0.125],['2^3^2',0,512],['2x+3(x+1)',2,13],
  ['y=sin(π/2)',0,1],['1e-3',0,0.001],['sqrt(abs(x))',-9,3],['log(100)',0,2],
  ['x(x+1)(x-1)',3,24],['1÷4×x',8,2],['2^-x+cos(0)',2,1.25],
])assert.ok(Math.abs(f.parseExpression(formula)(x)-want)<1e-10,formula);
for(const invalid of ['alert(1)','constructor(0)','x=>2','x.y','sin(x','Math.random()','a','x=2','3+','2 3','1'.repeat(181)]){
  assert.throws(()=>f.parseExpression(invalid),undefined,invalid);
}
for(const scale of [.5,2,30,5000])assert.ok(f.tickSize(scale)>0);

const story=('abcd𠮷汉字\n保留换行\n'+'e'.repeat(27)).repeat(160);
for(const size of [0,2,5,1200]){
  const pages=f.textPages(story,size);
  assert.equal(pages.join(''),story);
  for(const page of pages)assert.doesNotMatch(page,/[\uD800-\uDBFF]$/);
}
assert.equal(f.decodeText(Buffer.from(story)),story);
assert.equal(f.decodeText(Buffer.from('\ufeff'+story,'utf16le')),story);
assert.throws(()=>f.decodeText(new Uint8Array([0,8,2])));
assert.equal(f.highlight('<script>TeSt & text</script>','test'),'&lt;script&gt;<mark>TeSt</mark> &amp; text&lt;/script&gt;');
assert.ok(f.glossary.split('|').length>=300);
assert.deepEqual([...f.importWords('cat\t猫\nDOG,狗\nfoo，示例')],[['cat',['cat','猫']],['dog',['DOG','狗']],['foo',['foo','示例']]]);
assert.deepEqual([...f.importWords('[{"word":"Cat","definition":"猫"},null,["Dog","犬"]]')],[['cat',['Cat','猫']],['dog',['Dog','犬']]]);
assert.equal(f.importWords('{"a":"foo","b":1}').size,1);
assert.throws(()=>f.importWords('[not valid JSON]'));

assert.deepEqual(Object.keys(window.leisureApps),['chess','games','grapher','books','dictionary']);
const seen=new Set();
for(const entry of Object.values(window.leisureApps)){
  assert.equal(typeof entry.mount,'function');
  assert.ok(entry.width>500&&entry.height>300&&entry.name&&entry.keywords);
  for(let i=0;i<2;i++){
    const svg=entry.icon(),own=new Set();
    assert.match(svg,/^<svg/);
    for(const [,name] of svg.matchAll(/id="([^"]+)"/g)){
      assert.ok(!seen.has(name),'Duplicate SVG definition '+name);
      own.add(name);seen.add(name);
    }
    for(const [,name] of svg.matchAll(/url\(#([^)]+)\)/g))assert.ok(own.has(name),name);
  }
}
// Exercise the actual command dispatch and storage lifecycle with an in-memory
// document. User data is never read, and a real IndexedDB is never opened.
const store=new Map();
global.read=(key,fallback)=>store.has(key)?structuredClone(store.get(key)):fallback;
global.save=(key,value)=>{store.set(key,structuredClone(value));return true;};
global.traffic=global.icon=()=>'<svg/>';
global.toast=e=>{throw e;};
class NodeMock{
  constructor(){this.nodes=new Map();this.children=[];this.value='';this.dataset={};this.style={setProperty(){}};}
  set innerHTML(html){
    this.html=html;
    const rows=[...html.matchAll(/<div style="--curve:|data-ls="word"/g)];
    this.children=rows.map((_,i)=>Object.assign(new NodeMock(),{dataset:{i}}));
  }
  get innerHTML(){return this.html;}
  addEventListener(type,fn){this['on'+type]=fn;}
  replaceChildren(owner){this.owner=owner;}
  querySelector(key){
    if(!this.nodes.has(key))this.nodes.set(key,new NodeMock());
    return this.nodes.get(key);
  }
  querySelectorAll(){return [];}
  getContext(){return {};}
  focus(){} scrollIntoView(){}
  setAttribute(name,value){this[name]=value;}
  click(ls,data={}){return this.owner.onclick({target:{closest:()=>({dataset:{ls,...data}})}});}
}
global.document={createElement:()=>new NodeMock(),body:{}};
global.MutationObserver=global.ResizeObserver=class{observe(){} disconnect(){}};
global.requestAnimationFrame=()=>1;
global.cancelAnimationFrame=()=>{};
global.indexedDB={open(){
  const req={result:{
    close(){},
    transaction(){
      const tx={objectStore:()=>({getAll:()=>({result:[{id:'one',title:'<book>',file:{arrayBuffer:()=>Buffer.from('a'.repeat(2400)+'final')},kind:'txt',color:'#123'}]})})};
      queueMicrotask(()=>tx.oncomplete());
      return tx;
    },
  }};
  queueMicrotask(()=>req.onsuccess());return req;
}};
async function interactions(){
  const launch=id=>{
    const root=new NodeMock();window.leisureApps[id].mount(root);
    root.q=s=>root.owner.querySelector(s);return root;
  };
  const chess=launch('chess');
  await chess.click('local');
  await chess.click('at',{n:52});await chess.click('at',{n:36});
  assert.equal(read('leisure.chess').moves.length,1);
  await chess.click('undo');assert.equal(read('leisure.chess').moves.length,0);
  const games=launch('games');games.goto('glow');
  await games.click('play',{i:0});assert.match(games.q('.ls-counter').textContent,/1 步/);
  games.goto('pairs');assert.deepEqual(read('games.recent'),['pairs','glow','chess']);
  const graph=launch('grapher');
  await graph.click('add');
  assert.equal(read('leisure.formulas').length,3);
  const dictionary=launch('dictionary');dictionary.goto('apple');
  await dictionary.click('star');assert.deepEqual(read('dictionary.stars'),['apple']);
  await dictionary.click('favorite');assert.match(dictionary.q('.ls-dict-search span').textContent,/1 个/);
  const books=launch('books');await new Promise(resolve=>setImmediate(resolve));
  assert.doesNotMatch(books.q('.ls-library').innerHTML,/<book>/);
  await books.click('read',{id:'one'});await books.click('next');await books.click('mark');
  assert.deepEqual(read('books.progress.one').marks,[1]);
  await books.click('shelf');await books.click('read',{id:'one'});
  assert.equal(books.q('.ls-pages input').value,2);
  books.q('.ls-find input').value='final';await books.click('match');
  assert.equal(books.q('.ls-pages input').value,3);
  for(const root of [chess,games,graph,dictionary,books])root.ondispose();
  console.log('Leisure: chess perft, UI actions, puzzles, parser, reading, dictionary and 5 app registrations passed.');
}
interactions().catch(e=>{console.error(e);process.exitCode=1;});
