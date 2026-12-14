// Run the real shell's window actions and layer protocol without a desktop.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const ui=name=>fs.readFileSync(require.resolve('../ui/'+name),'utf8');
const messages=[],frames=[],jobs=[],events={};
const panes=new Map(),flights=new Map();
const nop=()=>{};
let mutation;
function node(id){
  const classes=new Set();
  return {
    id,dataset:{app:id},style:{},offsetWidth:300,offsetHeight:200,offsetTop:60,offsetLeft:80,
    classList:{add:k=>classes.add(k),remove:k=>classes.delete(k),contains:k=>classes.has(k)},
    matches(selector){return selector.split(',').includes('#'+id)||(selector==='dialog[open]'&&this.open);},
    getBoundingClientRect(){
      if(this.rect)return this.rect;
      const [,dx,dy]=this.style.transform?.match(/translate3d\(([-.\d]+)px,([-.\d]+)px/)||[];
      const x=parseFloat(this.style.left??this.offsetLeft)+(+dx||0);
      const y=parseFloat(this.style.top??this.offsetTop)+(+dy||0);
      return {x,y,left:x,top:y,width:this.offsetWidth,height:this.offsetHeight};
    },
    getAnimations:()=>[],remove:nop,dispatchEvent:nop
  };
}
const popup=node('popup'),overlay=node('overlay'),dock=node('dockZone'),toast=node('toast');
popup.hidden=overlay.hidden=dock.hidden=toast.hidden=true;
const children=[popup,overlay,dock,toast];
const env={
  document:{body:{children},addEventListener:nop},
  $:selector=>children.find(el=>el.matches(selector)),
  getComputedStyle:el=>({
    display:el.hidden&&!el.classList.contains('win-depart')?'none':'block',
    visibility:el.classList.contains('stage-away')?'hidden':'visible',borderTopLeftRadius:'13px'
  }),
  hostConfig:{layers:false},desktopReady:true,innerWidth:1440,innerHeight:900,devicePixelRatio:2,
  currentDrag:false,topPane:null,z:1,prefs:{},baseSize:58,dockBaseline:0,
  panes,flights,overlay,popup,embeddedEdges:{sync:nop},Stage:{sync:nop},
  WindowMotion:{outline:root=>root.polygon},
  renderMenu:nop,renderDock:nop,scheduleBars:nop,flyWindow:()=>false,unassignSpace:nop,
  Event,AbortController,addEventListener:(type,fn)=>events[type]=fn,
  MutationObserver:class{constructor(fn){mutation=fn;} observe(){}},
  ResizeObserver:class{observe(){} unobserve(){}},
  requestAnimationFrame:fn=>frames.push(fn),queueMicrotask:fn=>jobs.push(fn),
  ipc:{postMessage:text=>{
    const [id,action,data]=JSON.parse(text);
    assert.equal(id,0);assert.equal(action,'layers');messages.push(data);
  }}
};
env.window=env;
const shell=ui('shell.js');
vm.runInNewContext([
  ui('layers.js'),
  shell.slice(shell.indexOf('function syncWeb()'),shell.indexOf('function initWindow(')),
  shell.slice(shell.indexOf('const closeAll ='),shell.indexOf('const appleMenu =')),
  'window.api=WindowLayers;window.closeAll=closeAll;'
].join('\n'),env);
const api=env.api;
function read(count=1){
  while(jobs.length)jobs.shift()();
  assert.equal(messages.length,count);
  return messages.shift();
}
const ids=state=>state.panes.map(p=>p.id);
api.start();api.sync();api.peek();read(0);
env.hostConfig.layers=true;env.desktopReady=false;
api.start();api.sync();read(0);
env.desktopReady=true;api.start();
assert.deepEqual(read(),{panes:[],alive:[],overlays:[],cover:false});
events.resize();assert.equal(read().resize,true);

const a=node('finder'),b=node('notes');
panes.set('finder',a);env.activate(a);
assert.equal(read().raise,'finder');
panes.set('notes',b);env.activate(b);
assert.deepEqual(ids(read()),['finder','notes']);
env.activate(a);const front=read();
assert.deepEqual(ids(front),['notes','finder']);
env.activate(a);assert.deepEqual(read(),front,'same local pane must rise over a native app');
api.sync();api.sync();read(0);
const oldZ=b.style.zIndex;
env.winAction(a,'min');
const minimized=read();
assert.equal(minimized.retire,'finder');
assert.equal(minimized.raise,undefined);
assert.deepEqual(ids(minimized),['notes']);
assert.deepEqual(minimized.alive,['finder','notes']);
assert.equal(b.style.zIndex,oldZ);
env.activate(a);assert.equal(read().raise,'finder');
b.classList.add('stage-away');api.sync();assert.deepEqual(ids(read()),['finder']);
b.classList.remove('stage-away');api.sync();read();

// Sample the transformed position in the original drag paint. CSS pixels
// must not be converted a second time on a high-DPI monitor.
const owner={setPointerCapture:nop,hasPointerCapture:()=>false,addEventListener:nop};
env.beginWindowDrag(a,{pointerId:7,clientX:0,clientY:0,target:{closest:()=>owner},preventDefault:nop});
for(let i=0;i<100;i++)events.pointermove({pointerId:7,clientX:i,clientY:34.5});
assert.equal(frames.length,1);frames.shift()();
assert.deepEqual(read().panes.at(-1),{id:'finder',x:179,y:94.5,w:300,h:200,radius:13});
events.pointerup({type:'pointerup',pointerId:7,clientX:99,clientY:34.5});read(0);

// No final-size rectangle during texture upload. A closing pane is no longer
// alive but still needs a region until the flight has completed.
a.classList.add('motion-hidden');flights.set(a,{});api.sync();
assert.deepEqual(ids(read()),['notes']);
a.hidden=true;panes.delete('finder');
a.polygon=[[50,60],[350,60],[185,870],[165,870]];frames.shift()();
const flying=read();
assert.deepEqual(flying.alive,['notes']);
assert.deepEqual(flying.panes.at(-1),{id:'finder',x:50,y:60,w:300,h:810,radius:0,polygon:a.polygon});
a.polygon=null;a.classList.remove('motion-hidden');a.classList.add('win-depart');
a.rect={x:72,y:85,width:150,height:100};frames.shift()();
assert.deepEqual(read().panes.at(-1),{id:'finder',x:72,y:85,w:150,h:100,radius:6.5});
flights.delete(a);frames.shift()();assert.deepEqual(ids(read()),['notes']);
assert.equal(frames.length,0);

const safari=node('safari');
safari.placeWeb=shown=>safari.shown=shown;
panes.set('safari',safari);env.activate(safari);read();
api.activateBrowser();assert.equal(read().raise,'safari');
safari.getAnimations=()=>[{playState:'running'}];
env.syncWeb();read(0);assert.equal(safari.shown,false);
safari.getAnimations=()=>[];frames.shift()();env.syncWeb();read(0);
assert.equal(safari.shown,true);
popup.hidden=false;env.syncWeb();api.activateBrowser();
const menu=read();assert.equal(menu.cover,false);assert.equal(menu.raise,undefined);
assert.deepEqual(menu.overlays,[{x:80,y:60,w:300,h:200,radius:13}]);
popup.hidden=true;overlay.hidden=false;env.syncWeb();assert.equal(read().cover,true);
overlay.hidden=true;env.syncWeb();assert.equal(read().cover,false);
const modal=node('finder-dialog');
modal.open=true;
children.push(modal);mutation();
const prompt=read();
assert.equal(prompt.cover,false);assert.equal(prompt.overlays.length,1);assert.equal(safari.shown,false);
children.pop();mutation();assert.equal(read().cover,false);assert.equal(safari.shown,true);
overlay.className='search';overlay.hidden=false;overlay.firstElementChild=node('search');
api.sync();const searchBox=read();
assert.equal(searchBox.cover,false);assert.equal(searchBox.overlays.length,1);
overlay.hidden=true;api.sync();read();
env.activate(null);read(0);
env.closeAll();const desk=read();
assert.equal(desk.peek,true);assert.deepEqual(desk.panes,[]);
env.activate(b);const restored=read();
assert.equal(restored.raise,'notes');assert.equal(restored.peek,undefined);
env.winAction(b,'close');const closed=read();
assert.deepEqual(closed.alive,['safari']);assert.equal(closed.raise,undefined);
const desktop=ui('desktop.js');
vm.runInContext(desktop.slice(desktop.indexOf('function switchOrder('),desktop.indexOf('window.shortcut=')),env);
const list=env.switchOrder(['settings','win-1','finder','win-2','win-3','gone'],'settings',
  [{id:'win-1',group:'edge'},{id:'win-3',group:'edge'},{id:'win-2',group:'chat'}],
  ['settings','finder','hidden']);
assert.deepEqual([...list],['settings','edge','finder','chat','hidden','desk']);
console.log('Layer tests passed for activation, passive fallback, drag, flights, overlays, browser, switcher and desktop.');
