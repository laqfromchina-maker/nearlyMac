// Exercise the real edge message handlers without touching a Windows desktop.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ui=name=>fs.readFileSync(require.resolve('../ui/'+name),'utf8');
for(const doc of ['index.html','edges.html']){
  const scripts=[...ui(doc).matchAll(/<script defer src="([^"]+)"/g)].map(m=>ui(m[1]));
  assert(scripts.length);
  new vm.Script(scripts.join('\n;\n'),{filename:doc});
}
const nodes=new Map();
function element(selector){
  if(nodes.has(selector))return nodes.get(selector);
  const classes=new Set();
  const el={
    writes:0,textContent:'',style:{setProperty(k,v){this[k]=v;}},
    set innerHTML(val){this.content=val;this.writes++;},
    get innerHTML(){return this.content;},
    classList:{
      contains:k=>classes.has(k),toggle:(k,on)=>on?classes.add(k):classes.delete(k),
    },
    addEventListener(){},matches:()=>false,
    getBoundingClientRect:()=>({left:200,right:1000,width:800,height:96,bottom:1053})
  };
  nodes.set(selector,el);
  return el;
}
const messages=[];
let remeasure,dpiChange;
const env={
  ResizeObserver:class{constructor(cb){remeasure=cb}observe(node){assert.equal(node,element('#dockZone'))}},
  matchMedia:()=>({addEventListener:(_,cb)=>{dpiChange=cb}}),
  document:{body:element('body'),addEventListener(){}},
  ipc:{postMessage:v=>messages.push(JSON.parse(v))},addEventListener(){},
  setInterval(){},clearTimeout(){},prefs:{},innerWidth:1920,innerHeight:1080,dockBaseline:40,
  baseSize:58,hostConfig:{edges:true},$:element,$$:()=>[],applyGlass(){},
  paintBanner:data=>data?{offsetLeft:1552,offsetTop:42,offsetWidth:352,offsetHeight:81}:null,
  magnifyDock(){},clockText:()=>'12:00',days:'日一二三四五六',icon:()=>'',wallCSS:()=>'/wall'
};
env.window=env;
vm.createContext(env);
vm.runInContext(ui('wallpapers.js'),env);
vm.runInContext(ui('edges.js'),env);
assert.deepEqual(messages.shift(),{ready:true});
const state={title:'访达',display:{wall:'coast',dim:0,grow:true,reduce:false},size:58,
  dock:'<button>访达</button>',status:'<button id="date">10:00</button>',hide:false};
env.receive(state);
for(let i=0;i<100;i++){
  env.receive({...state,title:i%2?'访达':'天气',status:'<button id="date">'+i+'</button>'});
}
assert.equal(element('#bar nav').writes,1);
assert.equal(element('#bar aside').writes,1);
assert.equal(element('#dock').writes,1);
assert.equal(messages.at(-1).dockRect.h,77,'transparent bottom gap must pass through');
const zone=element('#dockZone'),originalBounds=zone.getBoundingClientRect;
zone.getBoundingClientRect=()=>({...originalBounds(),height:146});
remeasure();
assert.equal(messages.at(-1).dockRect.y,1080-146,'a late resize must refresh the native crop');
zone.getBoundingClientRect=originalBounds;
remeasure();
assert.equal(element('[data-key="app"]').textContent,'访达');
env.receive({shakePointer:true});
assert(element('body').classList.contains('shake-pointer'));
env.receive({shakePointer:false});
assert(!element('body').classList.contains('shake-pointer'));
env.receive({edgeReveal:{immersive:true,dock:false}});
assert.equal(messages.at(-1).dockRect.y,1080-96);
env.receive({notice:{token:1}});
assert.equal(messages.at(-1).noticeRect,null);
env.receive({edgeReveal:{immersive:false,dock:true},taskbar:40});
assert.equal(messages.at(-1).dockRect.y,1080-96-40);
const resting=messages.at(-1).dockRect;
for(const covered of [true,false]){
  env.receive({...state,covered,iconSize:covered?42:58});
  assert.equal(element('body').style['--dock-size'],'58px');
  assert.equal(element('body').style['--dock-icon-size'],covered?'42px':'58px');
  assert.equal(element('#dockZone').style.bottom,'40px');
  assert.deepEqual(messages.at(-1).dockRect,resting);
}
env.receive({notice:{token:2}});
assert.deepEqual(messages.at(-1).noticeRect,{x:1552,y:42,w:352,h:81});
env.receive({notice:null});
assert.equal(messages.at(-1).noticeRect,null);
env.document.onclick({target:{closest:()=>({dataset:{s:'network'}})}});
assert.deepEqual(messages.at(-1),{action:'status',id:'network'});
env.document.oncontextmenu({target:{closest:()=>({dataset:{tray:'tray-known-4'}})},clientX:920,preventDefault(){}});
assert.deepEqual(messages.at(-1),{action:'trayOptions',id:'tray-known-4',x:920});
env.devicePixelRatio=1.25;
env.receive({layout:5,taskbarPixels:60,edgeReveal:{immersive:false,dock:true}});
assert.equal(messages.at(-1).dockRect.y,1080-96-48);
assert.equal(messages.at(-1).layout,5);
env.devicePixelRatio=1.5;
dpiChange();
assert.equal(messages.at(-1).dpr,1.5);
assert.equal(messages.at(-1).dockRect.y,1080-96-40);
env.receive({layout:6,taskbarPixels:0,edgeReveal:{immersive:false,dock:true}});
env.receive({layout:5,taskbarPixels:60,edgeReveal:{immersive:false,dock:true}});
assert.equal(messages.at(-1).layout,6);
assert.equal(messages.at(-1).dockRect.y,1080-96,'old taskbar baseline returned');

const prefScript=ui('common.js').split('const defaults = ')[1].split('let statusInfo')[0];
const profile={wall:'islands',revision:3,hideTaskbar:false,followMotion:true};
const context={
  wallpaperNames:{islands:'test'},guangyuNames:{},matchMedia:()=>({matches:false}),
  localStorage:{getItem:()=>JSON.stringify(profile),setItem:(_,s)=>Object.assign(profile,JSON.parse(s))},
};
vm.runInNewContext('const defaults = '+prefScript+
  'motionBeforePause=motionPreference.matches;motionPreference.matches=true;this.paused=reducedMotion();'+
  'motionBeforePause=undefined;this.resumed=reducedMotion()',context);
assert(profile.pauseAnimations&&profile.hideTaskbar&&profile.followMotion);
assert(!context.paused&&context.resumed,'our own Windows animation change must not suppress the Dock');
profile.hideTaskbar=profile.pauseAnimations=false;
vm.runInNewContext('const defaults = '+prefScript+'this.loaded=prefs',{...context});
assert(!profile.pauseAnimations&&!profile.hideTaskbar,'explicit opt out after upgrade');

// Restore, resize and Dock reflow may happen after a drag. None should raise
// an ordinary window back to the old Dock limit or hide the title bar.
const shell=ui('shell.js');
vm.runInContext(shell.slice(shell.indexOf('function area()'),shell.indexOf('function initWindow(')),env);
for(const h of [600,720,864,1080,1440,2160]){
  env.innerHeight=h;
  for(const reserved of [0,40,64]){
    env.dockBaseline=reserved;
    for(const size of [32,58,86]){
      env.baseSize=size;
      const pane=element('pane');
      Object.assign(pane,{offsetTop:h-380,offsetLeft:80,offsetWidth:800,offsetHeight:380});
      env.constrain(pane);
      assert(parseInt(pane.style.top)+parseInt(pane.style.height)>env.area().clear);
      pane.offsetTop=h+200;
      env.constrain(pane);
      assert(parseInt(pane.style.top)+54<=env.area().clear);
      pane.classList.toggle('zoomed',true);
      env.constrain(pane);
      assert.equal(parseInt(pane.style.top)+parseInt(pane.style.height),h-reserved);
      pane.classList.toggle('zoomed',false);
    }
  }
}
console.log('Shell tests passed (100 bar transitions, 54 window layouts)');
