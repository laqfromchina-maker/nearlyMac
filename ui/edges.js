'use strict';
const post=value=>window.ipc.postMessage(JSON.stringify(value));
const dock=$('#dock'),zone=$('#dockZone');
const fixedPins=new Set(['finder','launchpad','trash','download']);
let size=58,dockBase=58,lastWall,taskbar=0,expanded=false,collapseDock;
let layout=0,taskbarPixels=null;
// This WebView may settle on a new monitor after the desktop. Each region
// belongs to one native layout and is measured at this view's own DPI.
const ratio=()=>window.devicePixelRatio||1;
const postDock=rect=>post({...rect,layout,dpr:ratio()});
let edgeReveal={immersive:false,dock:false},dropSlot=null,gesture=null,queuedPaint=null;
let suppressClick=false,lastDock,lastStatus,lastBackground,lastDim;
const nav=$('#bar nav');
nav.innerHTML=['apple','app','文件','编辑','显示','前往','窗口','帮助'].map(k=>
  `<button data-key="${k}"${k==='apple'?' aria-label="桌面菜单"':''}>${k==='apple'?icon('apple',20):k}</button>`).join('');
nav.onpointerover=e=>{
  const btn=e.target.closest('[data-key]');
  if(btn&&!btn.contains(e.relatedTarget))post({action:'hover',id:btn.dataset.key});
};

function syncClock(){
  const el=$('#date'),d=new Date();
  const time=(prefs.dateVisible?`${d.getMonth()+1}月${d.getDate()}日 周${days[d.getDay()]}  `:'')+clockText(d);
  if(el&&el.textContent!==time)el.textContent=time;
}
const baseline=()=>innerHeight-(edgeReveal.immersive?0:taskbar);
const forced=()=>!!gesture?.ghost || dropSlot!==null || (edgeReveal.immersive&&edgeReveal.dock);
function passthroughGap(){
  // Leave the bottom edge reachable during an auto-hide reveal or a drag.
  // Otherwise the transparent floor below the actual Dock belongs to apps.
  if(document.body.classList.contains('hiding')||forced())return 0;
  return Math.max(0,Math.floor(baseline()-dock.getBoundingClientRect().bottom-8));
}
function reportDock(){
  const {left,width,height}=zone.getBoundingClientRect();
  const base=baseline();
  const collapsed=document.body.classList.contains('hiding')&&!zone.matches(':hover')&&!forced();
  const h=collapsed?5:height;
  postDock({dockRect:{x:left+7,y:base-h,w:Math.max(1,width-14),h:Math.max(1,h-passthroughGap())}});
}
function revealDock(){
  clearTimeout(collapseDock);
  expanded=true;
  const {left,right,height}=zone.getBoundingClientRect();
  const growth=prefs.grow&&!prefs.reduce?prefs.growAmount/100:0;
  // Match the native surface's maximum hit region. It includes the enlarged
  // icon, shadow, label and drag ghost, never the reserved Windows taskbar.
  const h=gesture?.ghost?350:Math.min(350,Math.ceil(Math.max(height,(dockBase+size)/2+size*growth+108)));
  const x=gesture?.ghost?0:Math.max(0,left-220);
  const end=gesture?.ghost?innerWidth:Math.min(innerWidth,right+220);
  postDock({expanded:true,x,y:baseline()-h,w:end-x,h:Math.max(1,h-passthroughGap())});
}
function updateRegion(){
  if(taskbarPixels!==null)taskbar=taskbarPixels/ratio();
  zone.style.bottom=(edgeReveal.immersive?0:taskbar)+'px';
  document.body.style.setProperty('--dock-baseline',zone.style.bottom);
  document.body.classList.toggle('strip-force-dock',forced());
  reportDock();
  if(gesture?.ghost||zone.matches(':hover'))revealDock();
  else{
    // A mirrored Launchpad drag or immersive reveal only needs the Dock's
    // normal bounds until this surface's own pointer actually enters it.
    clearTimeout(collapseDock);
    if(expanded)postDock({expanded:false});
    expanded=false;
  }
}
function slotFeedback(slot){
  const on=Number.isFinite(slot);
  dock.classList.toggle('drop-active',on);
  if(on)dock.style.setProperty('--slot',Math.max(1,Math.min(dock.clientWidth-4,slot))+'px');
  else dock.style.removeProperty('--slot');
  for(const item of $$('.dockItem:not([hidden])',dock)){
    item.style.transform=on?'translateX('+((item.offsetLeft>=slot?1:-1)*Math.min(11,size*.15))+'px)':'';
  }
}
function paint(state){
  const iconSize=state.iconSize??state.size;
  const resize=dockBase!==state.size;
  const layoutChanged=resize||size!==iconSize||prefs.grow!==state.display.grow||prefs.growAmount!==state.display.growAmount||
    prefs.reduce!==state.display.reduce||document.body.classList.contains('hiding')!==!!state.hide;
  Object.assign(prefs,state.display);
  document.body.classList.toggle('opaque',!!prefs.opaque);
  // Icon sizes change immediately. Only the magnification lens should ease
  // between heights, or the first crop can be up to 54 CSS pixels too short.
  if(resize)dock.classList.toggle('resizing-base',true);
  dockBase=state.size;
  size=iconSize;
  document.body.style.setProperty('--dock-size',dockBase+'px');
  document.body.style.setProperty('--dock-icon-size',size+'px');
  document.body.style.setProperty('--dock-alpha',prefs.dockOpacity+'%');
  for(const [cls,yes] of Object.entries({dark:state.dark,hiding:state.hide,reduce:prefs.reduce,'no-dots':!prefs.indicators}))document.body.classList.toggle(cls,!!yes);
  applyGlass();
  // The blurred reflections need the palette, not another 6K decode per overlay.
  const background=wallCSS(prefs.wall,Object.hasOwn(guangyuNames,prefs.wall));
  if(lastBackground!==background){
    $('#wall').style.backgroundImage=lastBackground=background;
    document.body.style.setProperty('--lg-wall',background);
  }
  document.body.classList.toggle('over-app', !!state.covered);
  if(lastDim!==prefs.dim){lastDim=prefs.dim;$('#wall').style.filter=`brightness(${100-prefs.dim}%)`;}
  if(prefs.wall==='custom'&&lastWall!=='custom')loadWallpaper();
  lastWall=prefs.wall;
  // Keep the bar mounted across minimize/restore. Time is local to this view.
  const title=$('[data-key="app"]',nav);
  if(title.textContent!==state.title)title.textContent=state.title;
  const status=state.status.replace(/(id="date"[^>]*>)[^<]*/,'$1').replaceAll(' aria-expanded="true"','');
  if(status!==lastStatus)$('#bar aside').innerHTML=lastStatus=status;
  for(const btn of $$('#bar button')){
    const active=!!(state.menuKey&&btn.dataset.key===state.menuKey||state.openStatus&&btn.dataset.s===state.openStatus);
    if(active!==btn.hasAttribute('aria-expanded')){
      if(active)btn.setAttribute('aria-expanded','true');else btn.removeAttribute('aria-expanded');
    }
  }
  syncClock();
  if(state.dock===lastDock&&!layoutChanged)return;
  if(state.dock!==lastDock){
    dock.innerHTML=lastDock=state.dock;
    for(const b of $$('.dockItem',dock)){
      b.removeAttribute('style');b.firstElementChild.removeAttribute('style');b.classList.remove('moving');
    }
  }
  magnifyDock(dock,-1e5,prefs,size);
  if(dropSlot!==null)slotFeedback(dropSlot);
  updateRegion();
  if(resize)dock.classList.toggle('resizing-base',false);
}
window.receive=state=>{
  if('notice' in state){
    const host=paintBanner(edgeReveal.immersive?null:state.notice,post);
    // Measure the settled border box, unaffected by the entrance transform.
    post({noticeRect:host?{x:host.offsetLeft,y:host.offsetTop,w:host.offsetWidth,h:host.offsetHeight}:null});
    return;
  }
  if('stage' in state){
    Stage.display(state.stage,post);
    return;
  }
  if('shakePointer' in state){
    document.body.classList.toggle('shake-pointer',!!state.shakePointer);return;
  }
  // Incremental geometry messages can arrive between full menu / Dock paints.
  // Never let an unrelated repaint reset the current reveal or drag state.
  if(Number.isFinite(state.layout)){
    if(state.layout<layout)return;
    layout=state.layout;
    taskbarPixels=Math.max(0,state.taskbarPixels);
  }
  if('edgeReveal' in state){
    edgeReveal=state.edgeReveal||{immersive:false,dock:false};
    if(edgeReveal.immersive)paintBanner(null);
    if(typeof Stage!=='undefined')Stage.show(!edgeReveal.immersive);
    if(Number.isFinite(state.taskbar))taskbar=Math.max(0,state.taskbar);
    updateRegion();return;
  }
  if(Number.isFinite(state.taskbar)){
    taskbar=Math.max(0,state.taskbar);
    updateRegion();return;
  }
  if('dropSlot' in state){
    dropSlot=Number.isFinite(state.dropSlot)?state.dropSlot:null;
    if(!gesture?.ghost){
      if(dropSlot!==null)magnifyDock(dock,-1e5,prefs,size);
      slotFeedback(dropSlot);updateRegion();
    }
    return;
  }
  if('switchHtml' in state){
    $('#appSwitch')?.remove();
    if(!state.switchHtml){post({switch:null});return;}
    document.body.insertAdjacentHTML('beforeend',state.switchHtml);
    const {x,y,width:w,height:h}=$('#appSwitch').getBoundingClientRect();
    post({switch:{x,y,w,h}});return;
  }
  // Replacing a pressed button revokes pointer capture and loses its click.
  if(gesture){queuedPaint=state;return;}
  queuedPaint=null;paint(state);
};
window.onresize=()=>{
  if($('#nc-banner')){paintBanner(null);post({noticeRect:null});}
  updateRegion();
};
// Re-measure if a delayed layout, stylesheet or DPI change resized the
// strip after paint(). Hover has its own larger region until pointerleave.
new ResizeObserver(()=>{
  if(!expanded&&lastDock!==undefined)reportDock();
}).observe(zone,{box:'border-box'});
function watchDpi(){
  const query=matchMedia('(resolution: '+ratio()+'dppx)');
  query.addEventListener('change',()=>{watchDpi();updateRegion();},{once:true});
}
watchDpi();
zone.onpointerenter=()=>{reportDock();revealDock();};
zone.onpointerleave=()=>{
  if(gesture?.ghost||dropSlot!==null)return;
  magnifyDock(dock,-1e5,prefs,size);
  clearTimeout(collapseDock);
  collapseDock=setTimeout(()=>{
    if(!zone.matches(':hover')&&!gesture?.ghost&&dropSlot===null){
      if(expanded)postDock({expanded:false});
      expanded=false;reportDock();
    }
  },prefs.reduce||document.body.classList.contains('hiding')?0:180);
};

function pinCandidates(){
  const divider=$('hr[data-running]',dock);
  return $$('.dockItem',dock).filter(b=>!fixedPins.has(b.dataset.id)&&
    (!divider||!!(b.compareDocumentPosition(divider)&Node.DOCUMENT_POSITION_FOLLOWING)));
}
function begin(e){
  suppressClick=false;
  const source=e.target.closest('.dockItem');
  if(!source||e.button!==0||!e.isPrimary||gesture||dropSlot!==null)return;
  const id=source.dataset.id;
  if(!id||fixedPins.has(id)||/^(task:|proc-)/.test(id))return;
  gesture={source,id,pointer:e.pointerId,x:e.clientX,y:e.clientY,
    pinned:pinCandidates().includes(source),name:source.getAttribute('aria-label')||id};
  source.setPointerCapture(e.pointerId);
}
function move(e){
  const g=gesture;
  if(!g||e.pointerId!==g.pointer)return;
  if(!g.ghost){
    if(Math.hypot(e.clientX-g.x,e.clientY-g.y)<7)return;
    const ghost=document.createElement('div');
    ghost.id='dockGhost';
    const clone=g.source.firstElementChild.cloneNode(true);
    clone.removeAttribute('style');
    // Keep references to the original SVG gradients while this drag owns the Dock.
    for(const node of $$('[id]',clone))node.removeAttribute('id');
    ghost.append(clone,document.createElement('span'));
    document.body.append(ghost);g.ghost=ghost;
    document.body.classList.add('dock-dragging');
    g.source.classList.add('moving');
    magnifyDock(dock,-1e5,prefs,size);
    updateRegion();
  }
  const r=dock.getBoundingClientRect(),x=e.clientX,y=e.clientY;
  g.over=x>r.left-26&&x<r.right+26&&y>r.top-22&&y<=baseline()+2;
  g.remove=g.pinned&&!g.over&&(y<r.top-55||x<r.left-62||x>r.right+62);
  const candidates=pinCandidates().filter(b=>b!==g.source);
  const visible=candidates.filter(b=>!b.hidden);
  const next=visible.find(b=>r.left+b.offsetLeft+b.offsetWidth/2>x);
  const last=visible.at(-1);
  // Dropping at the end of a scrolled page inserts before the following
  // off-screen pin, not after every item in the desktop's saved order.
  const afterPage=last?candidates[candidates.indexOf(last)+1]:null;
  g.before=(next||afterPage)?.dataset.id||'';
  const end=$('hr[data-running]:not([hidden])',dock)||$('[data-scroll="1"]:not([hidden])',dock)||$('hr:not([hidden])',dock);
  slotFeedback(g.over?(next||end).offsetLeft-5:null);
  $('span',g.ghost).textContent=g.remove?'从程序坞移除':g.over?(g.pinned?'移动位置':'固定到程序坞'):g.name;
  // Pointer capture continues outside the clipped strip. Keep the ghost and
  // its caption in the visible lower region until release.
  const tx=Math.max(36,Math.min(innerWidth-36,x));
  const ty=Math.max(baseline()-272,Math.min(baseline()-36,y));
  g.ghost.style.transform=`translate3d(${tx}px,${ty}px,0)`;
  e.preventDefault();
}
function finish(e,commit){
  const g=gesture;
  if(!g||(e?.pointerId!=null&&e.pointerId!==g.pointer))return;
  gesture=null;
  if(g.source.hasPointerCapture(g.pointer))g.source.releasePointerCapture(g.pointer);
  if(g.ghost){
    suppressClick=true;
    g.ghost.remove();g.source.classList.remove('moving');
    document.body.classList.remove('dock-dragging');
    slotFeedback(dropSlot);updateRegion();
    if(commit&&(g.over||g.remove)){
      post({action:'movePin',id:g.id,before:g.before,remove:!!g.remove});
    }
    e?.preventDefault();
  }
  if(queuedPaint)requestAnimationFrame(()=>{
    if(!gesture&&queuedPaint){const state=queuedPaint;queuedPaint=null;paint(state);}
  });
}
dock.addEventListener('pointerdown',begin);
window.addEventListener('pointermove',move,true);
window.addEventListener('pointerup',e=>finish(e,true),true);
window.addEventListener('pointercancel',e=>finish(e,false),true);
dock.addEventListener('lostpointercapture',e=>finish(e,false));
window.addEventListener('blur',()=>finish(null,false));
window.addEventListener('keydown',e=>{if(e.key==='Escape')finish(e,false);});
document.addEventListener('pointerdown',()=>{suppressClick=false;},true);
dock.onpointermove=e=>{if(!gesture?.ghost&&dropSlot===null)magnifyDock(dock,e.clientX,prefs,size);};
dock.addEventListener('wheel',e=>{
  if(gesture?.ghost||dropSlot!==null)return;
  const delta=e.deltaY||e.deltaX;
  if(delta&&$('[data-scroll]:not([hidden])',dock)){
    e.preventDefault();post({action:'scroll',delta});
  }
},{passive:false});
document.onclick=e=>{
  if(suppressClick){suppressClick=false;e.preventDefault();return;}
  const btn=e.target.closest('button');
  if(!btn)return post({action:'desk'});
  const d=btn.dataset;
  if(d.scroll)return post({action:'scroll',delta:+d.scroll});
  if(d.tray)return post({action:'tray',id:d.tray});
  if(d.s)return post({action:'status',id:d.s});
  if(d.key)return post({action:'bar',id:d.key});
  if(d.id){
    const anchor=dockTarget(btn.firstElementChild);
    if(!btn.classList.contains('on')&&!prefs.reduce)
      btn.animate([{translate:'0'},{translate:'0 -12px'},{translate:'0'}],{duration:310});
    post({action:'dock',id:d.id,anchor});
  }
};
document.oncontextmenu=e=>{
  e.preventDefault();
  const tray=e.target.closest('[data-tray]')?.dataset.tray;
  if(tray)return post({action:'trayOptions',id:tray,x:e.clientX});
  const id=e.target.closest('.dockItem')?.dataset.id;
  if(id&&!gesture?.ghost)post({action:'context',id,x:e.clientX,y:e.clientY});
};
setInterval(syncClock,1000);post({ready:true});
