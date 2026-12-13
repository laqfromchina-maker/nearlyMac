'use strict';
// A synthetic document only. No WebView, device access, disk imports or audio output.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../ui/creative.js'),'utf8');
const frames=[],requests=[],devices=[];
const flush=()=>new Promise(resolve=>setImmediate(resolve));
function element(){
  const nodes=new Map();
  return {
    value:'',children:[],nextElementSibling:{},classList:{add(){},remove(){},toggle(){},contains(){return false;}},style:{setProperty(){}},dataset:{},
    append(){},focus(){},play:async()=>{},pause(){},load(){},setAttribute(){},removeAttribute(){},
    getContext(){return {};},querySelectorAll(){return [];},
    addEventListener(type,fn){this['on'+type]=fn;},replaceChildren(child){this.first=child;},
    querySelector(selector){
      if(!nodes.has(selector))nodes.set(selector,element());
      return nodes.get(selector);
    },
  };
}
class Observer{observe(){} disconnect(){}}
class FileMock{}
const window={MediaRecorder:class {}};
const body={
  window,document:{...element(),createElement:()=>element(),removeEventListener(){}},
  console,performance,Blob,setInterval:()=>1,clearInterval(){},cancelAnimationFrame(){},File:FileMock,MutationObserver:Observer,ResizeObserver:Observer,
  navigator:{mediaDevices:{getUserMedia:arg=>{
    devices.push(arg);return Promise.reject(new Error('mock permission denied'));
  }}},MediaRecorder:window.MediaRecorder,URL:{createObjectURL:()=> 'blob:test',revokeObjectURL(){}},
  icon:()=>'<svg/>',traffic:()=>'',esc:s=>s,read:(_,fallback)=>fallback,save:()=>true,
  rpc:async (...args)=>{requests.push(args);throw Error('unexpected IPC');},
};
vm.runInNewContext(source,body);
const apps=window.creativeApps;
function launch(id){
  const root=element();
  apps[id].mount(root);
  frames.push(root);
  root.click=key=>{
    const button={dataset:{cr:key}};
    root.first.onclick({target:{closest:()=>button}});
  };
  return root;
}
async function test(){
  const ids=['preview','quicktime','movie','band','voicememos','photobooth','imagecapture'];
  assert.deepEqual(Object.keys(apps).sort(),ids.slice().sort());
  const svg=ids.map(id=>{
    const app=apps[id];
    assert(app.width>0&&app.height>0&&app.name&&app.keywords);
    const icon=app.icon();
    assert.match(icon,/^<svg /);
    assert.doesNotMatch(icon,/undefined|NaN|<image|<script/);
    launch(id);
    return icon+app.icon();
  }).join('');
  const defs=[...svg.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(defs.length,new Set(defs).size);
  for(const [,ref] of svg.matchAll(/url\(#([^)]+)\)/g))assert(defs.includes(ref));
  await flush();
  assert.equal(devices.length,0);
  assert.equal(requests.length,0);
  const movie=frames[ids.indexOf('movie')],video=movie.first.querySelector('video');
  Object.assign(video,{duration:120,videoWidth:1920,videoHeight:1080});
  video.onloadedmetadata();
  const start=movie.first.querySelector('[data-start]'),end=movie.first.querySelector('[data-end]');
  start.oninput({target:{value:'16.50'}});
  end.oninput({target:{value:'12'}});
  assert(+end.value>+start.value,'Trim markers must not cross');
  movie.click('reset');assert.equal(start.value,0);assert.equal(end.value,120);
  const player=frames[ids.indexOf('quicktime')],movieFile=new FileMock();
  movieFile.name='sample.webm';player.goto(movieFile);
  player.click('speed');assert.equal(player.first.querySelector('video').playbackRate,1.25);
  const voice=frames[ids.indexOf('voicememos')],camera=frames[ids.indexOf('photobooth')];
  camera.click('power');voice.click('record');await flush();
  assert.equal(devices.length,2);
  assert.equal(devices[0].audio,false);assert.equal(devices[1].video,false);
  for(const app of [camera,voice])assert.match(app.first.querySelector('footer').textContent,/mock permission denied/);
  let stop=0,resolve;
  const stream={getTracks:()=>[{stop(){stop++;}}]};
  body.navigator.mediaDevices.getUserMedia=()=>new Promise(done=>{resolve=done;});
  camera.click('power');camera.ondispose();resolve(stream);await flush();
  assert.equal(stop,1,'Late permission response must release the camera');
  const reopened=launch('photobooth');
  reopened.click('power');resolve(stream);await flush();
  reopened.click('power');await flush();
  assert.equal(stop,2,'Stop releases the active camera');
  body.MediaRecorder=window.MediaRecorder=class {
    static isTypeSupported(){return true;}
    start(){this.state='recording';}
    pause(){this.state='paused';}
    resume(){this.state='recording';}
    stop(){
      this.state='inactive';
      this.ondataavailable({data:new Blob(['mock audio'])});
      queueMicrotask(()=>this.onstop());
    }
  };
  voice.click('record');resolve(stream);await flush();
  voice.click('pause');voice.click('pause');
  assert.equal(voice.beforeClose(),false);
  await flush();
  assert.equal(stop,3,'Closing while recording must release the microphone');
  assert.equal(voice.beforeClose(),true);
  assert.match(voice.first.querySelector('footer').textContent,/暂存/);
  for(const root of frames)if(root!==camera)root.ondispose();
  assert.equal(requests.length,0);
  console.log('Creative apps, icons, clip controls, permissions, recording and device cleanup passed');
}
test().catch(error=>{console.error(error);process.exitCode=1;});
