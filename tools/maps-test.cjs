'use strict';
// No WebView, external services, geolocation or real user data.
const assert=require('node:assert/strict');
global.window={};
global.esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
global.icon=global.traffic=()=>'<svg/>';
require('../ui/icons.js');
const f=require('../ui/maps.js'),app=window.mapApps.maps;
assert.equal(app.name,'地图');assert.match(app.icon(),/^<svg/);
assert.match(f.mapWindow(),/© OpenStreetMap contributors/);
assert.match(f.mapWindow(),/修正地图/);assert.match(f.mapWindow(),/OSRM \/ FOSSGIS/);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,a+' != '+b);
for(const [lon,lat] of [[0,0],[45,45],[116.401,39.904],[-179.995,-82.56],[179.27,85]]){
  const n=f.project({lon,lat}),p=f.unproject(n.x,n.y);
  close(lon,p.lon);close(lat,p.lat);
}
assert.equal(f.project({lon:0,lat:90}).y,0);
const w=648,h=495,view={lon:177,lat:-10,z:3.3};
const start={x:580,y:214},end={x:344,y:77};
const geo=f.pointAt(view,w,h,start.x,start.y);
const next=f.transform(view,w,h,start,end,5.27);
const screen=f.screenPoint(next,w,h,geo);
close(screen.x,end.x);close(screen.y,end.y);
assert.equal(f.transform(view,w,h,start,start,30).z,19);
assert.equal(f.transform(view,w,h,start,start,-10).z,0);
const crossing=f.fit([{lon:179.9,lat:35},{lon:-179.9,lat:35}],w,h);
assert.ok(Math.abs(crossing.lon)>179.99&&crossing.z>9);
const one=f.visibleTiles({lon:0,lat:0,z:0},256,256);
assert.equal(one.length,1);assert.equal(one[0].key,'0/0/0');
for(const z of [0,.5,3.8,11,19]){
  for(const lat of [-85,0,85]){
    const tiles=f.visibleTiles({lon:-179.99,lat,z},w,h);
    assert.ok(tiles.length);
    for(const t of tiles){
      assert.ok(t.z<=19&&t.x>=0&&t.x<2**t.z&&t.y>=0&&t.y<2**t.z);
      assert.ok(t.left<w&&t.left+t.span>0&&t.top<h&&t.top+t.span>0);
    }
  }
}
assert.deepEqual(f.parseCoordinates('31.25°， -120.55°'),{name:'经纬度标记',lat:31.25,lon:-120.55});
for(const invalid of ['91,20','45,181','1e6,100','x 2','<script>','1,2,3'])assert.equal(f.parseCoordinates(invalid),null);
assert.equal(f.localFind('上海市',[],true)[0].name,'上海');
assert.equal(f.localFind('New York',[],true)[0].name,'纽约');
assert.equal(f.localFind('不存在的城市').length,0);
assert.ok(f.cities.length>60);
const delta=f.metres({lon:179,lat:0},{lon:-179,lat:0});
assert.ok(delta>222000&&delta<223000);
assert.equal(f.metres(view,view),0);
const route={distance:2400,duration:800,points:[[119.4,32.1],[119.41,32.11]],steps:[{text:'<img src=x>',distance:500}]};
assert.deepEqual(f.checkedRoute(route).points[0],{lon:119.4,lat:32.1});
for(const bad of [{},{...route,duration:-1},{...route,points:[[2,1],[0,92]]}])assert.throws(()=>f.checkedRoute(bad));

const flush=()=>new Promise(resolve=>setImmediate(resolve));
const png='data:image/png;base64,QUJD';
async function loaderTest(){
  let requests=[],inflight=[],visible=true,peak=0,notices=0;
  const loader=f.tileLoader(req=>new Promise((resolve,reject)=>{
    requests.push(req);
    inflight.push({resolve,reject});peak=Math.max(peak,inflight.length);
  }),()=>visible,()=>notices++);
  const items=Array.from({length:12},(_,x)=>({z:5,x,y:3,key:'5/'+x+'/3'}));
  loader.update([...items,...items]);
  assert.equal(requests.length,4);assert.equal(peak,4);
  loader.update(items.slice(1));assert.equal(requests.length,4);
  inflight.shift().resolve(png);await flush();
  assert.equal(requests.length,5);assert.equal(loader.get(items[0].key),png);
  loader.pause();while(inflight.length)inflight.shift().resolve(png);
  await flush();assert.equal(requests.length,5);
  loader.update(items);assert.equal(requests.length,9);
  visible=false;while(inflight.length)inflight.shift().reject(Error('mock'));
  await flush();assert.equal(requests.length,9);
  assert.ok(loader.failed(items[5].key));
  visible=true;loader.update(items);assert.equal(requests.length,12);
  while(inflight.length)inflight.shift().resolve('https://bad.invalid/tile.png');
  await flush();assert.equal(loader.get(items[11].key),undefined);
  assert.ok(loader.failed(items[11].key));assert.equal(peak,4);
  loader.retry();loader.update(items);assert.equal(requests.length,16);
  const old=notices;loader.close();while(inflight.length)inflight.shift().resolve(png);
  await flush();assert.equal(notices,old);
}
const prefs=new Map(),calls=[],opened=[],frames=new Map();
global.read=(key,fallback)=>prefs.has(key)?structuredClone(prefs.get(key)):fallback;
global.save=(key,value)=>{prefs.set(key,structuredClone(value));return true;};
global.openApp=(...args)=>opened.push(args);
global.rpc=async(name,args)=>{
  calls.push([name,args]);
  if(name==='maps.tile')return png;
  if(name==='maps.route')return route;
  if(name==='maps.search')return [{name:'<img src=bad>',lat:12,lon:24},{name:'invalid',lat:92,lon:1}];
  throw Error('Unexpected request '+name);
};
class Mock{
  constructor(){
    this.nodes=new Map();this.classList={contains:()=>false,toggle(){},add(){},remove(){}};
    this.value='';this.dataset={};this.style={};this.clientWidth=w;this.clientHeight=h;
    this.isConnected=true;this.textContent='';this.hidden=false;
  }
  querySelector(key){if(!this.nodes.has(key))this.nodes.set(key,new Mock());return this.nodes.get(key);}
  addEventListener(type,fn){this['on'+type]=fn;}
  setAttribute(name,value){this[name]=value;}
  replaceChildren(owner){this.owner=owner;}
  getBoundingClientRect(){return {left:0,top:0,width:w,height:h};}
  append(){} remove(){} focus(){} select(){} setPointerCapture(){}
}
let frameId=0;
global.requestAnimationFrame=fn=>{frames.set(++frameId,fn);return frameId;};
global.cancelAnimationFrame=id=>frames.delete(id);
global.document={createElement:()=>new Mock(),addEventListener(){},removeEventListener(){}};
global.ResizeObserver=global.MutationObserver=class{observe(){} disconnect(){}};
async function interactionTest(){
  const root=new Mock();
  app.mount(root);
  const q=key=>root.owner.querySelector(key);
  const click=(map,props={})=>root.owner.onclick({target:{closest:()=>({dataset:{map,...props}})}});
  assert.equal(calls.length,0);
  const input=q('.mp-search input');
  input.value='sample';input.oninput();assert.equal(calls.length,0);
  await click('search');
  assert.deepEqual(calls,[['maps.search',{q:'sample'}]]);
  assert.doesNotMatch(q('.mp-groups').innerHTML,/<img|invalid/);
  assert.match(q('.mp-groups').innerHTML,/&lt;img/);
  await click('place',{i:0});await click('favorite');
  assert.equal(read('maps.favorites',[]).length,1);assert.equal(read('maps.recent',[]).length,1);
  await click('rename');q('.mp-card').querySelector('input').value='<测试名称>';await click('saveName');
  assert.equal(read('maps.favorites',[])[0].name,'<测试名称>');
  assert.match(q('.mp-card').innerHTML,/&lt;测试名称&gt;/);
  await click('route');
  const from=q('[data-endpoint=from]'),to=q('[data-endpoint=to]');
  from.value='32.1,119.4';from.oninput();to.value='32.11,119.41';to.oninput();
  await click('bike');assert.equal(calls.length,1);
  await click('plan');
  assert.deepEqual(calls[1],['maps.route',{mode:'bike',from:[119.4,32.1],to:[119.41,32.11]}]);
  assert.match(q('.mp-instructions').innerHTML,/&lt;img/);
  await click('online');await click('swap');await click('foot');await click('plan');
  assert.equal(calls.length,2);assert.match(q('.mp-between').textContent,/直线距离/);
  await click('back');
  const plane=q('.mp-plane');
  const ptr=(pointerId,clientX,clientY)=>({pointerId,clientX,clientY,target:{closest:()=>null},button:0,preventDefault(){},stopPropagation(){}});
  plane.onpointerdown(ptr(1,110,210));plane.onpointerdown(ptr(2,180,210));
  plane.onpointermove(ptr(1,50,210));plane.onpointerup(ptr(1,50,210));plane.onpointerup(ptr(2,180,210));
  plane.oncontextmenu(ptr(4,233,200));
  assert.equal(read('maps.recent').length,2);
  input.value='上海';input.oninput();await click('search');assert.equal(calls.length,2);
  for(const key of ['credit','repair','service'])await click(key);
  assert.deepEqual(opened,Object.values(f.providers).map(url=>['safari',url]));
  await click('online');root.ondispose();
  assert.equal(frames.size,0);
  assert.equal(calls.filter(([kind])=>kind==='maps.tile').length,0);
  const second=new Mock();
  app.mount(second);
  await new Promise(resolve=>setTimeout(resolve,300));
  const requests=calls.filter(([kind])=>kind==='maps.tile').map(([,v])=>[v.z,v.x,v.y].join('/'));
  const expected=f.visibleTiles({lat:31.2304,lon:121.4737,z:11},w,h).map(t=>t.key);
  assert.deepEqual(requests.sort(),expected.sort());
  second.hidden=true;
  second.owner.querySelector('.mp-plane').onkeydown({target:second.owner.querySelector('.mp-plane'),key:'+',preventDefault(){},stopPropagation(){}});
  await new Promise(resolve=>setTimeout(resolve,270));
  assert.equal(calls.filter(([kind])=>kind==='maps.tile').length,requests.length);
  second.ondispose();
}
(async()=>{
  await loaderTest();await interactionTest();
  console.log('Maps: projection, gestures, antimeridian, route validation, offline tools, tile scheduling and attribution passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
