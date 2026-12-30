'use strict';
const desktop = $('#desktop'),
  dock = $('#dock'),
  overlay = $('#overlay'),
  popup = $('#popup');
const panes = new Map(),
  assets = new Map();
const baseDock = [
  'finder',
  'launchpad',
  'spaces',
  'safari',
  'mail',
  'photos',
  'calendar',
  'notes',
  'music',
  'weather',
  'terminal',
  'settings',
];
let topPane = null,
  z = 1,
  menuKey = '',
  baseSize = 58,
  dockIconSize = 58,
  popupOwner = null,
  popupKey = '',
  popupEpoch = 0,
  currentDrag = false;
const startOfDay = (d) => d.toLocaleDateString();
const appearance = matchMedia('(prefers-color-scheme: dark)');
function setPref(key, value) {
  prefs[key] = value;
  if(['quiet','notificationPreview','shellBars'].includes(key))noticeCenter.hide();
  save('preferences', prefs);
  applyPrefs(key);
}
let nativeStyle = '';
function applyPrefs(changed) {
  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && appearance.matches);
  for (const [cls, yes] of Object.entries({
    dark,
    hiding: prefs.autoHide,
    reduce: reducedMotion(),
    opaque: prefs.opaque,
  })) {
    document.body.classList.toggle(cls, !!yes);
  }
  document.body.style.setProperty('--accent', prefs.accent);
  if (!changed || ['wall','theme','pairedWall'].includes(changed)) {
    $('#wall').style.backgroundImage = wallCSS(prefs.wall);
  }
  $('#wall').style.filter = `brightness(${100 - prefs.dim}%)`;
  $('#widgets').hidden = !prefs.widgets;
  $('#shortcuts').hidden = !prefs.icons;
  applyDesktopPrefs(changed);
  if(reducedMotion())finishFlights();
  if(changed&&(reducedMotion()||!prefs.shellBars||!prefs.windowsMotion))NativeMotion.stop();
  const mode = prefs.styleWindows ? (dark ? 'dark' : 'light') : 'off';
  if (mode !== nativeStyle) {
    nativeStyle = mode;
    rpc('styleWindows', { mode }).catch(toast);
  }
  tick();
}
appearance.onchange = () => applyPrefs('theme');
// Window geometry stays final throughout a transition. Only the presentation
// layer moves, so Spaces, resize handles and native WebView bounds stay coherent.
const flights=new Map();
const allowFlight=()=>!reducedMotion()&&!document.hidden;
if(window.requestIdleCallback)requestIdleCallback(()=>{if(allowFlight()) WindowMotion.init();},{timeout:2000});
function finishFlight(root, update=true) {
  const flight=flights.get(root);
  if(!flight)return;
  flights.delete(root);
  clearTimeout(flight.timer);
  flight.animation.onfinish=flight.animation.oncancel=null;
  try{flight.animation.cancel();}catch{}
  // The element, its hit testing and its final native region must recover
  // together, even if the graphics context disappeared during cancellation.
  root.classList.remove('win-flight','win-depart','motion-hidden');
  root.inert=flight.inert;
  if(flight.mode==='close')root.remove();
  WindowLayers.settled();
  if(update)syncWeb();
}
function watchFlight(root,flight){
  clearTimeout(flight.timer);
  // A WebView may stop delivering compositor frames and WAAPI callbacks
  // while occluded. The user action has already set the desired hidden flag.
  flight.timer=setTimeout(()=>{
    if(flights.get(root)===flight)finishFlight(root);
  },950);
}
function finishFlights(){
  if(!flights.size)return;
  for(const root of flights.keys())finishFlight(root,false);
  syncWeb();
}
window.addEventListener('resize',finishFlights);
document.addEventListener('visibilitychange',()=>{if(document.hidden)finishFlights();});
motionPreference.addEventListener('change',()=>{if(prefs.followMotion)applyPrefs('followMotion');});

function dockAnchor(id){
  // Read before rebuilding the Dock so the click's live magnification, bounce
  // and scrolling offset are included. Off-page items use their scroll arrow.
  const buttons=$$('.dockItem',dock);
  const item=buttons.find(b=>b.dataset.id===id);
  if(!item)return null;
  let icon=item.firstElementChild;
  if(item.hidden){
    const tiles=buttons.slice(2,-2);
    const side=tiles.indexOf(item)<tiles.findIndex(b=>!b.hidden)?'-1':'1';
    icon=$('[data-scroll="'+side+'"]',dock);
  }
  return dockTarget(icon);
}

function flyWindow(root, mode, anchor=null){
  const old=flights.get(root);
  const usable=allowFlight()&&overlay.hidden&&!root.hidden&&!root.classList.contains('stage-away')&&root.isConnected&&root.offsetWidth&&root.offsetHeight;
  if(!usable){finishFlight(root,false);return false;}
  const leaving=mode==='min'||mode==='close';
  if(old&&((mode==='open'&&old.mode==='min')||(mode==='min'&&old.mode==='open'))){
    // Reverse the running timeline at the current frame instead of jumping to
    // either endpoint during a quick minimize / restore cycle.
    old.mode=mode;
    root.inert=leaving||old.inert;
    root.classList.toggle('win-depart',leaving);
    try{old.animation.reverse();watchFlight(root,old);}
    catch{finishFlight(root);return false;}
    return true;
  }
  finishFlight(root,false);
  let frames, duration, easing='linear';
  if(mode==='close'){
    frames=[{transform:'none',opacity:1},{transform:'translate(4%,4%) scale(.92)',opacity:0}];
    duration=155;easing='cubic-bezier(.36,0,.68,.4)';
  }else if(mode==='zoom'){
    const dx=anchor.left-root.offsetLeft,dy=anchor.top-root.offsetTop;
    const sx=anchor.width/root.offsetWidth,sy=anchor.height/root.offsetHeight;
    frames=[{transform:`translate(${dx}px,${dy}px) scale(${sx},${sy})`},{transform:'none'}];
    duration=255;easing='cubic-bezier(.22,.85,.25,1)';
  }else{
    anchor=anchor||dockAnchor(root.dataset.app);
  }
  const inert=root.inert;
  root.classList.add('win-flight');
  root.classList.toggle('win-depart',leaving);
  if(leaving)root.inert=true;
  let animation;
  try{
    animation=frames?root.animate(frames,{duration,easing,fill:'both'}):WindowMotion.start(root,mode==='open',anchor);
  }catch{
    root.classList.remove('win-flight','win-depart','motion-hidden');
    root.inert=inert;
    WindowLayers.settled();
    return false;
  }
  const flight={animation,mode,inert};
  flights.set(root,flight);
  watchFlight(root,flight);
  animation.onfinish=animation.oncancel=()=>{
    if(flights.get(root)?.animation===animation)finishFlight(root);
  };
  syncWeb();
  return true;
}
// A windowed preview or a desktop without the companion still needs its own
// edge triggers. Keep the hidden layout measured for the Genie landing point.
const embeddedEdges=(()=>{
  let active=null,menu=false,bottom=false,mt,bt;
  const paint=()=>{
    document.body.classList.toggle('local-full',!!active);
    document.body.classList.toggle('local-menu',!!active&&menu);
    document.body.classList.toggle('local-dock',!!active&&bottom);
  };
  function sync(){
    const now=topPane&&!topPane.hidden&&topPane.classList.contains('immersive')&&overlay.hidden&&
      !document.body.classList.contains('floating-dock')?topPane:null;
    if(active===now)return;
    clearTimeout(mt);clearTimeout(bt);mt=bt=0;
    active=now;menu=bottom=false;paint();
  }
  function leaveTop(){
    if(!mt)mt=setTimeout(()=>{mt=0;if(!active)return;if(!popup.hidden){leaveTop();return;}menu=false;paint();syncWeb();},480);
  }
  function leaveBottom(){
    if(!bt)bt=setTimeout(()=>{bt=0;if(!active)return;bottom=false;hideDockTip();paint();syncWeb();},520);
  }
  function move(e){
    if(!active)return;
    const y=e.clientY;
    if(y<=3||menu&&(y<89||!popup.hidden)){
      clearTimeout(mt);mt=0;
      if(!menu){menu=true;paint();syncWeb();}
    }else if(menu)leaveTop();
    if(y>=innerHeight-4||bottom&&(y>=innerHeight-Math.max((baseSize+22)*1.6,110)||e.target?.closest?.('#dockZone'))){
      clearTimeout(bt);bt=0;
      if(!bottom){bottom=true;paint();syncWeb();}
    }else if(bottom)leaveBottom();
  }
  window.addEventListener('pointermove',move,{passive:true,capture:true});
  const leave=()=>{if(menu)leaveTop();if(bottom)leaveBottom();};
  document.addEventListener('pointerleave',leave);
  window.addEventListener('blur',leave);
  return {sync};
})();
function syncWeb() {
  embeddedEdges.sync();
  if(!currentDrag)Stage.sync();
  WindowLayers.sync();
  scheduleBars();
  const root = panes.get('safari');
  root?.placeWeb?.(
    root === (topPane || lastVisible()) && popup.hidden && overlay.hidden && !currentDrag &&
      !root.hidden && !root.mounting && !flights.size && !$('dialog[open]') &&
      getComputedStyle(root).visibility==='visible'&&!root.getAnimations().some(a=>a.playState==='running'),
  );
}
function activate(root,anchor=null,{raise=true}={}) {
  // A native app may now be above the same local front pane. A click still
  // raises it, while a fallback after hiding a pane keeps the previous order.
  if(root&&raise)WindowLayers.raise(root);
  const restoring=!!root?.hidden;
  if (topPane !== root || restoring) {
    topPane?.classList.remove('front');
    topPane = root;
    if (root) {
      if(raise)root.style.zIndex = ++z;
      root.hidden = false;
      root.classList.add('front');
      if(restoring){
        constrain(root);
        flyWindow(root,'open',anchor);
      }
    }
    renderMenu();
    syncWeb();
  }
}
function lastVisible() {
  return (
    [...panes.values()].filter((w) => !w.hidden).sort((a, b) => +b.style.zIndex - +a.style.zIndex)[0] ||
    null
  );
}
function winAction(root, action,anchor=null) {
  if(currentDrag?.root===root)currentDrag.stop();
  if (!root || panes.get(root.dataset.app)!==root) return;
  if (action === 'zoom'||action==='fullscreen') {
    if(root.hidden)return;
    finishFlight(root,false);
    const formerRect=root.getBoundingClientRect();
    root.classList.toggle('immersive',!root.classList.contains('zoomed'));
    if (root.classList.toggle('zoomed')) {
      root.former = ['top', 'left', 'width', 'height'].map((k) => root.style[k]);
    } else {
      ['top', 'left', 'width', 'height'].forEach((k, i) => (root.style[k] = root.former[i]));
    }
    constrain(root);
    flyWindow(root,'zoom',formerRect);
    syncWeb();
    return;
  }
  if(action==='close'&&root.beforeClose?.()===false)return;
  if(root.hidden&&action!=='close')return;
  WindowLayers.retire(root);
  const moving=flyWindow(root,action==='close'?'close':'min',anchor);
  root.hidden = true;
  if (action === 'close') {
    unassignSpace(root);
    root.dispatchEvent(new Event('dispose'));
    panes.delete(root.dataset.app);
    if(!moving)root.remove();
  }
  activate(lastVisible(),null,{raise:false});
  renderDock();
  syncWeb();
}
function area() {
  // The floating Dock overlays windows. Use it only for initial placement
  // and to keep a reachable title bar when dragging down past the screen.
  const y=innerHeight-dockBaseline, h=baseSize+22;
  const clear=prefs.autoHide?y-5:innerHeight-Math.max(dockBaseline,h/3)-h-6;
  return {x:innerWidth,y,top:29,clear,maxTop:Math.max(29,clear-54)};
}
function constrain(root) {
  if (root.hidden) return;
  const { x, y, top, maxTop } = area();
  if(root.classList.contains('immersive')){
    Object.assign(root.style,{left:'0',top:'0',width:x+'px',height:innerHeight+'px'});
    return;
  }
  if (root.classList.contains('zoomed')) {
    Object.assign(root.style, { left: '0', top: top + 'px', width: x + 'px', height: y - top + 'px' });
    return;
  }
  const w = Math.min(root.offsetWidth, x),
    h = Math.min(root.offsetHeight, y - top);
  Object.assign(root.style, {
    width: w + 'px',
    height: h + 'px',
    left: Math.max(0, Math.min(x - w, root.offsetLeft)) + 'px',
    top: Math.max(top, Math.min(maxTop, root.offsetTop)) + 'px',
  });
}
// Read the initial bounds once. Coalesce high-rate pointer input at vsync and
// let the compositor translate the already-painted layer until release.
function beginWindowDrag(root,e,resize) {
  if(currentDrag||e.isPrimary===false)return;
  const {pointerId,clientX:startX,clientY:startY}=e;
  const rect=root.getBoundingClientRect(),a=area(),id=root.dataset.app;
  const minWidth=Math.min(rect.width,id==='stickies'?290:id==='calculator'?236:540);
  const minHeight=Math.min(rect.height,320),dpr=window.devicePixelRatio||1;
  const round=n=>Math.round(n*dpr)/dpr;
  const limit=(v,min,max)=>Math.max(min,Math.min(max,v));
  const owner=e.target.closest('.grip,[data-drag]');
  const session=new AbortController(), options={signal:session.signal};
  let x=startX,y=startY,dx=0,dy=0,frame=0,started=false;
  const moving=resize?'is-sizing':'is-dragging';
  function paint() {
    frame=0;
    const rx=x-startX,ry=y-startY;
    if(resize){
      const right=resize.includes('e')?limit(rect.right+rx,rect.left+minWidth,a.x):rect.right;
      const bottom=resize.includes('s')?limit(rect.bottom+ry,rect.top+minHeight,a.y):rect.bottom;
      const left=resize.includes('w')?limit(rect.left+rx,0,rect.right-minWidth):rect.left;
      const top=resize.includes('n')?limit(rect.top+ry,a.top,Math.min(a.maxTop,rect.bottom-minHeight)):rect.top;
      Object.assign(root.style,{left:left+'px',top:top+'px',width:right-left+'px',height:bottom-top+'px'});
    }else{
      const px=round(limit(rect.x+rx,0,a.x-rect.width)-rect.x);
      const py=round(limit(rect.y+ry,a.top,a.maxTop)-rect.y);
      if(dx===px&&dy===py)return;
      dx=px;dy=py;
      root.style.transform='translate3d('+dx+'px,'+dy+'px,0)';
    }
    WindowLayers.sync();
  }
  function drag(ev){
    if(ev.pointerId!==pointerId)return;
    x=ev.clientX;y=ev.clientY;
    if(!started){
      if(x===startX&&y===startY)return;
      started=true;
      root.classList.add(moving);
      syncWeb();
    }
    if(!frame)frame=requestAnimationFrame(paint);
  }
  function stop(ev){
    if(session.signal.aborted||(ev?.pointerId!=null&&ev.pointerId!==pointerId))return;
    if(ev?.type==='pointerup'&&(ev.clientX!==x||ev.clientY!==y))drag(ev);
    session.abort();
    if(frame){cancelAnimationFrame(frame);paint();}
    if(owner.hasPointerCapture(pointerId))owner.releasePointerCapture(pointerId);
    currentDrag=false;
    if(!started)return;
    if(!resize)Object.assign(root.style,{transform:'',left:(rect.x+dx)+'px',top:(rect.y+dy)+'px'});
    root.classList.remove(moving);
    syncWeb();
  }
  e.preventDefault();
  owner.setPointerCapture(pointerId);
  currentDrag={root,stop};
  window.addEventListener('pointermove',drag,options);
  for(const name of ['pointerup','pointercancel','blur','resize'])window.addEventListener(name,stop,options);
  owner.addEventListener('lostpointercapture',stop,options);
}
function initWindow(id, w, h, attach, anchor=null) {
  for(const [old,flight] of flights){
    if(flight.mode==='close'&&old.dataset.app===id)finishFlight(old,false);
  }
  const origin=allowFlight()?(anchor||dockAnchor(id)):null;
  const root = document.createElement('div'),
    offset = (panes.size % 4) * 24;
  const layout=area();
  // Keep the entire first presentation above the Dock. User movement and
  // manual resizing still have the full monitor available underneath it.
  h=Math.min(h,Math.max(330,layout.clear-layout.top-11));
  const initialY=Math.max(layout.top,Math.min(layout.clear-h,(layout.clear-h+layout.top)/2+offset));
  root.className = 'win';
  root.tabIndex = -1;
  root.dataset.app = id;
  Object.assign(root.style, {
    width: w + 'px',
    height: h + 'px',
    left: Math.max(0, (innerWidth - w) / 2 + offset) + 'px',
    top: initialY+'px',
  });
  $('#windows').append(root);
  panes.set(id, root);
  assignSpace(root);
  constrain(root);
  root.addEventListener(
    'pointerdown',
    (e) => {
      finishFlight(root);
      activate(root);
      const resize=e.target.closest('.grip')?.dataset.resize;
      if (
        e.button ||
        root.classList.contains('zoomed') ||
        (!resize &&
          (!e.target.closest('[data-drag]') ||
            e.target.closest('button,input,textarea,select,[contenteditable]')))
      )
        return;
      beginWindowDrag(root,e,resize);
    },
    true,
  );
  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-win]');
    if (btn) winAction(root,btn.dataset.win==='zoom'&&!e.altKey?'fullscreen':btn.dataset.win);
  });
  root.addEventListener('dblclick', (e) => {
    if (e.target.closest('[data-drag]') && !e.target.closest('button,input,textarea'))
      winAction(root, 'zoom');
  });
  root.mounting=true;
  activate(root);
  root.focus();
  attach(root);
  for(const direction of ['n','s','e','w','ne','nw','se','sw']) {
    const handle=document.createElement('div');
    handle.className='grip';handle.dataset.resize=direction;handle.style.cursor=direction+'-resize';
    root.append(handle);
  }
  renderDock();
  root.mounting=false;
  flyWindow(root,'open',origin);
  syncWeb();
  return root;
}
function openApp(id, initial,anchor=null) {
  dismiss();
  closeOverlay();
  if (id === 'launchpad') return launchpad();
  if (id === 'download') return initial==='folder'?openApp('finder','downloads'):openDownloads();
  if (id === 'exit') return requestExit();
  if (id === 'spaces') return showSpaces();
  if(id.startsWith('mac-'))return openApp('macapps',id.slice(4));
  revealSpace(id);
  if(id.startsWith('proc-'))return focusGroup(id);
  if(id.startsWith('app-')&&groups.has(id)&&initial!=='new')return focusGroup(id);
  if (id === 'spot') return spotlight();
  if (id.startsWith('app-')) return rpc('launch',{id}).then(()=>{setTimeout(scanWindows,110);setTimeout(scanWindows,460);}).catch(toast);
  if (id.startsWith('task:')) return rpc('focus', { id: id.slice(5) }).catch(toast);
  const old = panes.get(id);
  if (old) {
    activate(old,anchor);
    constrain(old);
    old.focus();
    if(initial&&id==='macapps')old.showPackage?.(initial);
    if (initial) old.goto?.(initial);
    if (id === 'safari') syncWeb();
    if (id === 'finder' && initial) old.finderCommand('go', initial);
    return old;
  }
  const launch=(...args)=>initWindow(...args,anchor);
  if(Object.hasOwn(bundledApps,id)){
    const app=bundledApps[id];
    return launch(id,app.width,app.height,r=>app.mount(r,initial));
  }
  switch (id) {
    case 'activity':return launch(id,905,568,mountActivity);
    case 'diskutility':return launch(id,820,510,mountDiskUtility);
    case 'finder':
      return launch(id, 820, 510, (r) => mountFinder(r, initial));
    case 'settings':
      return launch(id, 850, 635, (r) => mountSettings(r, initial));
    case 'safari':
      return launch(id, 980, 635, (r) => mountSafari(r, initial));
    case 'clock':return launch(id,680,445,r=>mountClock(r,initial));
    case 'weather':return launch(id,860,545,r=>mountWeather(r,initial));
    case 'reminders':return launch(id,740,490,r=>mountReminders(r,initial));
    case 'stickies':return launch(id,375,348,r=>mountStickies(r,initial));
    case 'text':return launch(id,725,490,mountText);
    case 'contacts':return launch(id,725,490,mountContacts);
    case 'music':return launch(id,850,535,mountMusic);
    case 'photos':return launch(id,850,535,mountPhotos);
    case 'mail':return launch(id,940,585,r=>mountMail(r,initial));
    case 'macapps':return launch(id,820,550,r=>mountMacApps(r,initial));
    case 'calendar':
      return launch(id, 780, 530, mountCalendar);
    case 'notes':
      return launch(id, 760, 480, mountNotes);
    case 'calculator':
      return launch(id, 278, 414, mountCalculator);
    default:
      return systemOpen(id);
  }
}
function finderCommand(cmd, value) {
  openApp('finder').finderCommand(cmd, value);
}
function sizeDock() {
  const tiles=$$('.dockItem',dock);
  // Downloads and Trash are always appended after the running apps.
  const pinCount=pinned().length+2;
  const {base,size,slots,scroll}=dockMetrics(innerWidth,tiles.length,prefs.scale,
    prefs.grow&&!prefs.reduce?prefs.growAmount/100:0,pinCount);
  baseSize=base;
  dockIconSize=size;
  document.body.style.setProperty('--dock-size',base+'px');
  document.body.style.setProperty('--dock-icon-size',size+'px');
  const fluid=tiles.slice(2,-2), free=slots-4;
  dockMax=Math.max(0,fluid.length-free);
  const focus=fluid.findIndex(b=>b.dataset.id===dockReveal);
  if(focus>=0){dockOffset=Math.min(focus, Math.max(dockOffset,focus-free+1));dockReveal=null;}
  dockOffset=Math.min(dockMax,Math.max(0,dockOffset));
  for(const [i,tile] of fluid.entries())tile.hidden=scroll&&(i<dockOffset||i>=dockOffset+free);
  for(const arrow of $$('[data-scroll]',dock)){
    arrow.hidden=!scroll;
    arrow.disabled=arrow.dataset.scroll==='-1'?dockOffset===0:dockOffset===dockMax;
  }
  const divider=$('[data-running]',dock);
  if(divider)divider.hidden=!fluid.some(b=>!b.hidden&&b.compareDocumentPosition(divider)&Node.DOCUMENT_POSITION_PRECEDING);
  hideDockTip();
}
function fit() {
  sizeDock();
  panes.forEach(constrain);
  syncWeb();
  scheduleBars();
}
let indexing = false;
async function indexApps() {
  if (indexing) return;
  indexing = true;
  try {
    external = await rpc('apps');
    for (const a of external) names[a.id] = a.name;
    indexReady = true;
    document.dispatchEvent(new Event('refresh-desktop'));
    scanWindows();scanTray();
    renderDock();
    overlay.refresh?.();
    const remaining = external
      .filter((a) => !assets.has(a.id))
      .sort((a, b) => Number(prefs.extras.includes(b.id)) - Number(prefs.extras.includes(a.id)));
    while (remaining.length) {
      const ids = remaining.splice(0, 20).map((a) => a.id);
      const data = await rpc('appIcons', { ids });
      for (const [id, url] of Object.entries(data))
        if (url) {
          assets.set(id,url);await prepareArt(id,names[id],url);
          for (const target of $$(`[data-id="${id}"] > div`)) target.innerHTML = art(id);
        }
    }
  } catch (err) {
    toast(err);
  } finally {
    indexing = false;
    rpc('desktop.ready');
    renderDock(); statusBar();scheduleBars();
  }
}
function closeOverlay() {
  if (overlay.hidden) return;
  overlay.dispatchEvent(new Event('cleanup'));
  overlay.hidden = true;
  overlay.innerHTML = '';
  overlay.className = '';
  syncStatusOwner();
  overlay.refresh = overlay.onwheel = overlay.onkeydown = null;
  syncWeb();
}
function newOverlay(cls, html) {
  dismiss();
  closeOverlay();
  overlay.hidden = false;
  overlay.className = cls;
  syncStatusOwner();
  overlay.innerHTML = html;
  syncWeb();
  overlay.onclick = (e) => {
    if (e.target === overlay) closeOverlay();
  };
  const edit = $('input', overlay);
  edit?.focus();
  return edit;
}
function launchpad(startSearch) {
  if (!indexReady) indexApps();
  const folderName = 'windows开始菜单';
  const search = label => `<label>${icon('search',15)}<input type="search" placeholder="${label}" aria-label="${label}" spellcheck="false"></label>`;
  const grid = '<div class="applist"></div><div class="appPages"></div>';
  newOverlay('launch', `
    <div class="launchMain">
      <div class="launchTop">${search('搜索')}<button>${icon('x',15)}退出美化层</button></div>
      ${grid}
    </div>
    <section class="launchDrawer" role="dialog" aria-modal="true" aria-label="${folderName}" hidden>
      <header>
        <button data-back>${icon('left',16)}启动台</button>
        <strong>${folderName}</strong>
        ${search('搜索应用和文档')}
      </header>
      ${grid}
    </section>`);
  const channel = selector => {
    const root = $(selector, overlay);
    return {root, input:$('input',root), grid:$('.applist',root), pages:$('.appPages',root), page:0, results:[]};
  };
  const main = channel('.launchMain'), drawer = channel('.launchDrawer');
  const fold = Symbol('start-menu');
  let view = main, last = -Infinity, animation;
  const normalize = s => String(s).normalize('NFKC').toLowerCase().trim();
  const folderTile = () => {
    const preview = external.filter(a=>a.kind==='app'&&assets.has(a.id)).slice(0,8).map(a=>a.id);
    const defaults = ['edge','terminal','explorer','text','clock','paint','calculator','camera'];
    const tiles = preview.concat(defaults.slice(preview.length));
    tiles.splice(4,0,null);
    return `<button class="appTile" data-drawer aria-haspopup="dialog" title="${folderName}">
      <div class="launchFolder">${tiles.map(id=>id?`<i>${art(id)}</i>`:'<i class="lpWindows"><em></em></i>').join('')}</div>
      <span>${folderName}</span></button>`;
  };
  function render(v = view) {
    const q = normalize(v.input.value), inside = v===drawer;
    const cols = Math.max(3,Math.min(prefs.launchCols,Math.floor(v.grid.clientWidth/98)));
    const rows = Math.max(2,Math.min(5,Math.floor(v.grid.clientHeight/101)));
    const size = Math.max(28,Math.floor(Math.min(94,v.grid.clientWidth/cols*.71,v.grid.clientHeight/rows-37)));
    v.grid.style.cssText = `grid-template-columns:repeat(${cols},minmax(0,1fr));grid-template-rows:repeat(${rows},minmax(0,1fr));--tile:${size}px`;
    v.limit = cols*rows;
    if(inside) {
      // The drawer deliberately includes every shell entry, including maintenance
      // tools and documents. Do not apply a launchpad filter to this list.
      v.results = external.filter(a=>!q || normalize(a.name).includes(q)).map(a=>a.id);
    }else{
      const ids = Object.keys(builtin).filter(id=>!['trash','download','launchpad'].includes(id));
      ids.splice(cols-1,0,fold);
      v.results = ids.filter(id=>!q || (id===fold ? folderName.includes(q) :
        matchesApp(id,q)));
    }
    v.total = Math.ceil(v.results.length/v.limit);
    v.page = Math.max(0,Math.min(v.page,v.total-1));
    const offset = v.page*v.limit;
    v.grid.innerHTML = v.results.slice(offset,offset+v.limit).map(id=>id===fold?folderTile():
      `<button class="appTile" data-id="${esc(id)}" title="${esc(names[id])}"><div>${art(id)}</div><span>${esc(names[id])}</span></button>`).join('') ||
      `<div class="launchEmpty">${inside?(!indexReady?'正在读取开始菜单…':'没有匹配的项目'):
        `<button data-forward>${icon('search',18)} 在${folderName}中搜索</button>`}</div>`;
    let pages = '';
    if(v.total>1) {
      const first = Math.max(0,Math.min(v.total-9,v.page-4));
      for(let i=first;i<Math.min(v.total,first+9);i++){
        pages+=`<button aria-label="第 ${i+1} 页" data-p="${i}" class="${i===v.page?'current':''}"></button>`;
      }
      if(v.total>9)pages+=`<small>${v.page+1} / ${v.total}</small>`;
    }
    v.pages.innerHTML = pages;
  }
  function toggle(open, query='') {
    if(open===(view===drawer))return;
    view = open?drawer:main;
    animation?.cancel();
    drawer.root.hidden=false;
    drawer.root.inert=!open;
    main.root.inert=open;
    main.root.classList.toggle('drawerOpen',open);
    if(open){
      drawer.input.value=query;
      drawer.page=0;
    }
    render();
    const tile = $('[data-drawer]',main.root)?.getBoundingClientRect();
    const box = drawer.root.getBoundingClientRect();
    const x = tile ? tile.left + tile.width/2 - box.left - box.width/2 : 0;
    const y = tile ? tile.top + tile.height/2 - box.top - box.height/2 : 0;
    view.input.focus({preventScroll:true});
    if(prefs.reduce){drawer.root.hidden=!open;return;}
    const frames = [
      {transform:`translate(${x}px,${y}px) scale(.14)`,opacity:0},
      {transform:'translate(0,0) scale(1)',opacity:1},
    ];
    animation = drawer.root.animate(open?frames:frames.reverse(),{
      duration:open?270:170,easing:open?'cubic-bezier(.16,.88,.25,1)':'ease-in',fill:'both',
    });
    animation.onfinish=()=>{drawer.root.hidden=view!==drawer; animation.cancel();};
  }
  function turn(delta) {
    if(dragging || view.page+delta<0 || view.page+delta>=view.total)return;
    view.page+=delta;
    render();
    if(!prefs.reduce)view.grid.animate([{opacity:.55,transform:`translateX(${Math.sign(delta)*33}px)`},
      {opacity:1,transform:'none'}],{duration:170,easing:'ease-out'});
  }
  $('.launchTop button',main.root).onclick=()=>openApp('exit');
  $('[data-back]',drawer.root).onclick=()=>toggle(false);
  for(const v of [main,drawer]){
    v.input.oninput=()=>{v.page=0;render(v);};
    v.grid.onclick=e=>{
      if(e.target.closest('[data-drawer]'))return toggle(true);
      if(e.target.closest('[data-forward]'))return toggle(true,main.input.value);
      const btn=e.target.closest('[data-id]');
      if(btn)openApp(btn.dataset.id);
      else if(v===main)closeOverlay();
    };
    v.grid.oncontextmenu=e=>{
      const btn=e.target.closest('[data-id]');
      if(btn)appMenu(e,btn.dataset.id);
      else e.preventDefault();
    };
    v.pages.onclick=e=>{
      const btn=e.target.closest('[data-p]');
      if(btn){turn(Number(btn.dataset.p)-v.page);v.input.focus();}
    };
  }
  overlay.onclick=e=>{
    if(e.target===overlay||e.target===main.root) {
      if(view===drawer)toggle(false);else closeOverlay();
    }
  };
  overlay.onwheel=e=>{
    if(dragging || performance.now()-last<260)return;
    const delta=Math.abs(e.deltaY)>Math.abs(e.deltaX)?e.deltaY:e.deltaX;
    if(Math.abs(delta)>1){turn(Math.sign(delta));last=performance.now();}
  };
  const onKey=e=>{
    if(e.isComposing || dragging || !popup.hidden)return;
    if(e.key==='Escape'&&view===drawer){
      e.preventDefault();e.stopPropagation();toggle(false);return;
    }
    if(!overlay.contains(e.target))return;
    if(e.key==='Enter'&&e.target===view.input){
      const choice=view.results[view.page*view.limit];
      if(choice===fold)toggle(true);
      else if(choice)openApp(choice);
      else if(view===main)toggle(true,main.input.value);
    }
    if(e.key==='Backspace'&&view===drawer&&!view.input.value){e.preventDefault();toggle(false);}
    if(e.key==='PageUp'||(e.key==='ArrowLeft'&&!view.input.value))turn(-1);
    if(e.key==='PageDown'||(e.key==='ArrowRight'&&!view.input.value))turn(1);
  };
  const refreshGrid=()=>{if(!dragging)render();};
  document.addEventListener('keydown',onKey,true);
  window.addEventListener('resize',refreshGrid);
  overlay.addEventListener('cleanup',()=>{
    document.removeEventListener('keydown',onKey,true);
    window.removeEventListener('resize',refreshGrid);
    animation?.cancel();
  },{once:true});
  overlay.refresh=refreshGrid;
  render();
  if(typeof startSearch==='string'&&startSearch.trim()){
    const query=startSearch.trim();
    const app=external.find(a=>a.kind==='app'&&normalize(a.name)===normalize(query));
    toggle(true,app?.name||query);
    drawer.input.select();
  }
}
function spotlight() {
  const edit = newOverlay(
    'search',
    `<div class="searchBox"><label>${icon('search', 29)}<input placeholder="聚焦搜索" spellcheck="false"></label><div class="result"></div></div>`,
  );
  let sel = 0,
    hits = [];
  const select = () => {
    $$('.result button').forEach((b, i) => b.classList.toggle('active', i === sel));
    $('.result .active')?.scrollIntoView({ block: 'nearest' });
  };
  const show = () => {
    const q = edit.value.trim().toLowerCase();
    hits = Object.keys(builtin).concat([...macCatalog.keys()])
      .concat(external.map((a) => a.id))
      .filter((id) => matchesApp(id,q))
      .slice(0, 8);
    if (q) hits.push('web');
    sel = 0;
    $('.result').innerHTML = hits
      .map(
        (id, i) =>
          `<button data-index="${i}" data-id="${id}"><div>${art(id === 'web' ? 'safari' : id)}</div>${esc(id === 'web' ? '在 Safari 中搜索 “' + q + '”' : names[id])}<small>${id === 'web' ? '网页' : '应用程序'}</small></button>`,
      )
      .join('');
    select();
  };
  function choose(i) {
    const id = hits[i];
    if (id === 'web') openApp('safari', edit.value);
    else if (id) openApp(id);
  }
  edit.oninput = show;
  overlay.refresh = show;
  show();
  $('.result').onclick = (e) => choose(+e.target.closest('button')?.dataset.index);
  edit.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') choose(sel);
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault();
      sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length;
      select();
    }
  };
}

function dismiss() {
  if (popup.hidden) return;
  popupEpoch++;
  popupKey = '';
  menuKey = '';
  popupOwner?.removeAttribute('aria-expanded');
  popupOwner = null;
  popup.hidden = true;
  popup.innerHTML = '';
  popup.onclick = null;
  popup.oncontextmenu = null;
  syncWeb();
}
function pop(content, x, y, cls, owner) {
  noticeCenter.hide();
  dismiss();
  popup.className = cls;
  popup.innerHTML = content;
  popup.hidden = false;
  popupKey = owner?.dataset.s || '';
  popupOwner = popupKey ? $('#bar [data-s="'+popupKey+'"]') : owner;
  popupOwner?.setAttribute('aria-expanded', 'true');
  popup.style.left = Math.max(6, Math.min(innerWidth - popup.offsetWidth - 7, x)) + 'px';
  popup.style.top = Math.max(30, Math.min(innerHeight - popup.offsetHeight - 7, y)) + 'px';
  syncWeb();
}
function menu(list, x, y, owner) {
  const items = list.filter(Boolean);
  pop(
    items
      .map((entry, i) =>
        entry === '-'
          ? '<hr>'
          : `<button data-index="${i}">${esc(entry[0])}<small>${esc(entry[2] || '')}</small></button>`,
      )
      .join(''),
    x,
    y,
    'menu',
    owner,
  );
  popup.onclick = (e) => {
    const row = e.target.closest('button');
    if (!row) return;
    const fn = items[+row.dataset.index][1];
    dismiss();
    fn();
  };
}
const command = (id, initial) => () => openApp(id, initial);
const toggle = (k) => () => setPref(k, !prefs[k]);
const closeAll = () => {
  if(currentDrag)currentDrag.stop();
  for (const w of panes.values()) {
    if(w.hidden)continue;
    flyWindow(w,'min');
    w.hidden=true;
  }
  activate(null);
  WindowLayers.peek();
  syncWeb();
};
const sessionPrompts = {
  restart: ['重新启动', '要重新启动这台电脑吗？'],
  shutdown: ['关机', '要关闭这台电脑吗？'],
  signOut: ['注销', '要注销当前 Windows 账户吗？'],
};
function confirmSession([label, question]) {
  const dialog = document.createElement('dialog');
  dialog.className = 'fd-file-dialog session-dialog';
  dialog.setAttribute('aria-label', question);
  dialog.innerHTML = `<form method="dialog">
    <div class="fd-dialog-art">${appIcon('computer')}</div>
    <strong>${question}</strong>
    <p>此操作将结束当前 Windows 会话。请先保存所有应用中的工作。</p>
    <footer><button value="cancel" autofocus>取消</button>
      <button value="confirm" class="danger">${label}</button></footer>
  </form>`;
  document.body.append(dialog);
  return new Promise(resolve => {
    dialog.addEventListener('keydown', e => e.stopPropagation());
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'confirm');
    }, {once:true});
    dialog.showModal();
  });
}
let sessionBusy = false;
async function requestSession(action) {
  if (sessionBusy || $('dialog[open]')) return;
  if (hostConfig.preview) return toast('预览模式下无法执行系统操作，请正常启动 nearlyMac');
  sessionBusy = true;
  try {
    const prompt = sessionPrompts[action];
    if (prompt) {
      const unsaved = () => {
        const pane = [...panes.values()].find(r => r.isDirty?.());
        if (!pane) return false;
        openApp(pane.dataset.app);
        toast('请先保存未完成的文稿，再' + prompt[0]);
        return true;
      };
      if (unsaved() || !await confirmSession(prompt) || unsaved()) return;
    }
    await rpc('desktop.session', {action, confirmed:!!prompt});
  } catch (e) {
    toast(e);
  } finally {
    sessionBusy = false;
  }
}
const appleMenu = () => [
  ['关于本机', command('settings', 'about')],
  '-',
  ['系统设置…', command('settings')],
  ['App Store…', command('store')],
  '-',
  ['启动台', command('launchpad')],['调度中心',showSpaces],['Mac 应用资料库',command('macapps')],
  ['聚焦搜索', spotlight],
  ['活动监视器',command('activity')],
  ['Windows 任务管理器', () => systemOpen('taskmgr')],
  '-',
  ['睡眠', () => requestSession('sleep')],
  ['重新启动…', () => requestSession('restart')],
  ['关机…', () => requestSession('shutdown')],
  '-',
  ['锁定屏幕', () => requestSession('lock')],
  ['注销…', () => requestSession('signOut')],
  '-',
  ['最小化美化层', () => rpc('minimize')],
  ['退出美化层', command('exit')],
];
function menuList(key) {
  const front = topPane?.dataset.app || 'finder',
    safari = front === 'safari',
    name = titles[front];
  const options = {
    apple: appleMenu(),
    app: [
      ['关于 ' + name, command('settings', 'about')],
      ['系统设置…', command('settings')],
      '-',
      ['显示桌面', closeAll],
      topPane && ['关闭 ' + name, () => winAction(topPane, 'close')],
    ],
    文件: [
      safari && ['新建标签页', () => topPane.goto('')],
      ['打开访达', command('finder')],['快速查看',()=>finderCommand('preview'),'空格'],['新建文稿',command('text')],['写邮件',command('mail','compose')],
      ['新建文件夹…', () => finderCommand('newFolder')],
      ['搜索应用…', spotlight],
      topPane && '-',
      topPane && ['关闭窗口', () => winAction(topPane, 'close')],
    ],
    编辑: [
      ...(front==='finder' ? [
        ['剪切',()=>fileEdit('cut'),'Ctrl X'],['复制',()=>fileEdit('copy'),'Ctrl C'],
        ['粘贴',()=>fileEdit('paste'),'Ctrl V'],['复制路径',()=>fileEdit('copyPath'),'Ctrl ⇧ C'],
        ['全选',()=>fileEdit('selectAll'),'Ctrl A'],'-',
      ]:[]),
      ['在访达中查找', () => finderCommand('search')],
      ['前往文件夹…', () => finderCommand('address')],
      '-',
      ['新建备忘录', () => $('.nt-add', openApp('notes')).click()],
      ['新建日程', () => $('.cal-add', openApp('calendar')).click()],
    ],
    显示: [
      ['以图标显示', () => finderCommand('grid')],
      ['以列表显示', () => finderCommand('list')],
      ['刷新访达', () => finderCommand('refresh')],
      ['刷新启动台', indexApps],
      '-',
      [prefs.widgets ? '隐藏小组件' : '显示小组件', toggle('widgets')],
      [prefs.icons ? '隐藏桌面图标' : '显示桌面图标', toggle('icons')],
      ['更改壁纸…', command('settings', 'wall')],
    ],
    前往: [
      ['后退', () => finderCommand('back')],
      ['前进', () => finderCommand('forward')],
      ['上层文件夹', () => finderCommand('up')],
      '-',
      ...[
        ['个人', 'home'],
        ['此电脑', 'computer'],
        ['桌面', 'desktop'],
        ['文稿', 'documents'],
        ['下载', 'downloads'],
        ['图片', 'pictures'],
      ].map(([n, k]) => [n, command('finder', k)]),
    ],
    窗口: [
      ['调度中心',showSpaces],
      topPane && ['最小化', () => winAction(topPane, 'min')],
      topPane && ['缩放', () => winAction(topPane, 'zoom')],
      ['显示桌面', closeAll],
      ['切换至 Windows', () => rpc('minimize')],
      '-',
      ...[...panes.keys()].map((id) => [titles[id], command(id), front === id ? '✓' : '']),
      running.length && '-',
      ...running.map((a) => [a.name.slice(0, 32), command('task:' + a.id)]),
    ],
    帮助: [
      ['使用帮助', command('settings', 'about')],
      ['程序坞设置…', command('settings', 'dock')],
      ['退出美化层', command('exit')],
    ],
  };
  return options[key];
}
function renderMenu() {
  const name = titles[topPane?.dataset.app || 'finder'];
  $('#bar nav').innerHTML = ['apple', 'app', '文件', '编辑', '显示', '前往', '窗口', '帮助']
    .map(
      (k) =>
        `<button data-key="${k}" aria-label="${k === 'apple' ? '桌面菜单' : k === 'app' ? name : k}">${k === 'apple' ? icon('apple', 20) : k === 'app' ? name : k}</button>`,
    )
    .join('');
}
function barMenu(btn) {
  closeOverlay();
  const key = btn.dataset.key;
  if (menuKey === key) {
    dismiss();
    return;
  }
  const rect = btn.getBoundingClientRect();
  if (key === '窗口')
    scanWindows().then(() => {
      if (menuKey === '窗口') {
        menu(menuList(key), rect.x, 31, btn);
        menuKey = key;
      }
    });
  menu(menuList(key), rect.x, 31, btn);
  menuKey = key;
}
$('#bar nav').onclick = (e) => {
  const btn = e.target.closest('[data-key]');
  if (btn) barMenu(btn);
};
$('#bar nav').onpointerover = (e) => {
  const btn = e.target.closest('[data-key]');
  if (menuKey && btn && menuKey !== btn.dataset.key) barMenu(btn);
};
function activeStatus() {
  if (!popup.hidden) return popupKey;
  if (overlay.hidden) return '';
  if (overlay.classList.contains('search')) return 'spot';
  return overlay.classList.contains('spaces') ? 'spaces' : '';
}
function syncStatusOwner() {
  const key = activeStatus();
  for (const btn of $$('#bar aside [data-s]')) {
    const active = btn.dataset.s === key;
    if (active && popupKey) popupOwner = btn;
    if(active) btn.setAttribute('aria-expanded','true');
    else btn.removeAttribute('aria-expanded');
  }
}
function statusBar() {
  const battery = statusInfo.battery;
  $('#bar aside').innerHTML =
    `<button class="secondary" data-s="sound" title="声音">${icon(volume.mute || volume.level === 0 ? 'muted' : 'sound', 18)}</button>
   ${battery == null ? '' : `<button data-s="power" title="电池 ${battery}%"><div class="battery"><i style="width:${battery}%;${statusInfo.charging ? 'background:#60ff8a' : ''}"></i></div></button>`}
   <button data-s="network" title="Wi-Fi" aria-label="Wi-Fi" aria-haspopup="dialog">${wifiBarIcon()}</button>
   <button data-s="spot" title="聚焦搜索">${icon('search', 17)}</button>
   <button data-s="center" title="控制中心">${icon('center', 17)}</button>
   ${prefs.statusNotifications ? notificationBell() : ''}
   <button data-s="date" id="date"></button>`;
  const aside=$('#bar aside');
  if(!prefs.statusSound)$('[data-s=sound]',aside)?.remove();
  if(!prefs.statusNetwork)$('[data-s=network]',aside)?.remove();
  aside.insertAdjacentHTML('afterbegin',trayHtml());
  syncStatusOwner();
  tick();scheduleBars();
}
function controls(btn) {
  const dark = document.body.classList.contains('dark');
  const tile = (key, label, glyph, on, sub = '') =>
    `<button data-action="${key}"><i class="${on ? 'enabled' : ''}">${icon(glyph, 18)}</i><div>${label}<small>${sub}</small></div></button>`;
  pop(
    `<section>${tile('wifi', 'Wi-Fi', 'wifi', false, '查看网络')}${tile('bluetooth', '蓝牙', 'bluetooth', false, '设备设置')}</section>
    <section>${tile('dark', '深色模式', 'moon', dark, dark ? '已开启' : '已关闭')}${tile('display', '显示器', 'screen', false, '显示设置')}</section>
    <section class="wide" data-brightness></section>
    <section class="wide"><button data-action="mute">${icon(volume.mute ? 'muted' : 'sound')}声音 ${volume.mute ? ' · 已静音' : ''}</button><input id="level" aria-label="系统音量" type="range" value="${volume.level}" ${volume.error ? 'disabled' : ''}></section>
    <section class="wide"><button data-action="settings">${icon('controls')}系统设置…</button></section>`,
    innerWidth,
    34,
    'control',
    btn,
  );
  mountBrightness($('[data-brightness]',popup));
  mountWifiTile($('[data-action="wifi"]',popup));
  const epoch=popupEpoch;
  $('#level').oninput = async (e) => {
    volume = await rpc('volume', { level: +e.target.value });
  };
  popup.onclick = async (e) => {
    const id = e.target.closest('button')?.dataset.action;
    if (!id) return;
    if (id === 'wifi') return showWifi(btn, true);
    if (id === 'dark') {
      setPref('theme', dark ? 'light' : 'dark');
      controls(btn);
    } else if (id === 'mute') {
      volume = await rpc('volume', { mute: !volume.mute });
      if(epoch===popupEpoch)controls(btn);
    } else if (id === 'settings') openApp('settings');
    else {
      dismiss();
      openApp('settings',id==='display'?'display':'network');
    }
  };
}
$('#bar aside').oncontextmenu = e => {
  const id=e.target.closest('[data-tray]')?.dataset.tray;
  if(id)trayOptions(id,e.clientX);
};
$('#bar aside').onclick = (e) => {
  const btn = e.target.closest('button');
  if (!btn) return;
  const id = btn.dataset.s,
    rect = btn.getBoundingClientRect();
  const wasOpen = id && activeStatus() === id;
  dismiss();
  closeOverlay();
  if (wasOpen) return;
  if(btn.dataset.tray)return activateTray(btn.dataset.tray);
  if(id==='tray')return trayMenu(btn);
  if(id==='notifications')return showNotifications(btn);
  if(id==='spaces')return openApp('spaces');
  if (id === 'date') {
    const d = new Date();
    pop(
      `<strong>${d.getFullYear()}年${d.getMonth() + 1}月</strong>${monthGrid(d, true)}`,
      innerWidth,
      33,
      'date',
      btn,
    );
    popup.onclick = command('calendar');
  } else if (id === 'network') showWifi(btn);
  else if (id === 'spot') spotlight();
  else if (id === 'center' || id === 'sound') {
    controls(btn);
    const epoch=popupEpoch,slider=$('#level',popup);
    let edited=false;
    slider.addEventListener('pointerdown',()=>edited=true,{once:true});
    slider.addEventListener('input',()=>edited=true,{once:true});
    rpc('volume').then(v=>{
      if(epoch!==popupEpoch||edited||!slider.isConnected)return;
      volume=v;
      slider.value=v.level;
      slider.disabled=!!v.error;
      const mute=$('[data-action=mute]',popup);
      mute.innerHTML=icon(v.mute?'muted':'sound')+'声音'+(v.mute?' · 已静音':'');
    }).catch(()=>{if(slider.isConnected)slider.disabled=true;});
  } else if (id === 'power')
    menu(
      [
        [
          '电池 ' + statusInfo.battery + '%' + (statusInfo.charging ? ' · 充电中' : ''),
          command('settings','power'),
        ],
        ['电源设置…', command('settings','power')],
      ],
      rect.x,
      31,
      btn,
    );
};
let lastDay = '';
function widgets(d) {
  const array = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join('');
  $('#widgets').innerHTML = `<button class="widget clock" title="时钟"><svg viewBox="0 0 160 160">
   <circle cx="80" cy="80" r="73" fill="white"/>
   ${array(60, (i) => `<path d="M80 10v${i % 5 ? 3 : 6}" transform="rotate(${6 * i} 80 80)" stroke="${i % 5 ? '#999' : '#181819'}" stroke-width="${i % 5 ? 1 : 1.75}"/>`)}
   ${array(12, (i) => `<text x="${80 + 51 * Math.sin((i * Math.PI) / 6)}" y="${80 - 51 * Math.cos((i * Math.PI) / 6)}" text-anchor="middle" dy=".35em" font-family="Segoe UI" font-size="18" font-weight="600">${i || 12}</text>`)}
   <g stroke-linecap="round" stroke="#151515"><path id="hour" d="M80 80V46" stroke-width="5"/><path id="minute" d="M80 80V24" stroke-width="3.6"/></g><circle cx="80" cy="80" r="4.3"/>
   <path id="second" d="M80 94V12" stroke="#f38204" stroke-width="1.5"/><circle cx="80" cy="80" r="2.3" fill="#ff8b00"/></svg></button>
   <button class="widget month"><strong>${d.getMonth() + 1}月</strong>${monthGrid(d)}</button>`;
  $('.clock').onclick = command('clock');
  syncWidgets();
  $('.month').onclick = command('calendar');
}
function tick() {
  const d = new Date();
  if (startOfDay(d) !== lastDay) {
    lastDay = startOfDay(d);
    widgets(d);
    const cal = $('#dock [data-id=calendar]>div');
    if (cal) cal.innerHTML = appIcon('calendar');
  }
  if ($('#date'))
    $('#date').textContent = prefs.dateVisible ? `${d.getMonth() + 1}月${d.getDate()}日 周${days[d.getDay()]}  ${clockText(d)}` : clockText(d);
  if (!prefs.widgets) return;
  const s = d.getSeconds(),
    m = d.getMinutes() + s / 60,
    h = d.getHours() + m / 60;
  for (const [k, v] of [
    ['hour', h * 30],
    ['minute', m * 6],
    ['second', s * 6],
  ])
    $('#' + k).setAttribute('transform', `rotate(${v} 80 80)`);
}
// Render the Desktop library itself. Only attached removable volumes are virtual.
// Keep raw paths in memory, never in CSS selectors, executable URLs or HTML attributes.
function fileEdit(action){
  if(topPane?.dataset.app==='finder')return topPane.finderCommand(action);
  if(!topPane)return desktop.fileCommand(action);
}
function mountDesktopItems() {
  const box = $('#shortcuts'), widgets = $('#widgets');
  let volumes=[],desktopPath='';
  const byName = new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
  let rows=[], rendered=0, signature='', reading=false, followUp=false, lastError='';
  const itemOf = node=>rows[Number(node.closest('.shortcut')?.dataset.desktopIndex)];
  function thumbnail(row) {
    if(row.app)return art(row.app)+'<svg class="alias-arrow" viewBox="0 0 24 24"><circle cx="12" cy="12" r="11" fill="white"/><path d="M5 18Q6 10 14 9V5L21 11L14 17V13Q8 13 5 18" fill="#262b37"/></svg>';
    if(row.drive)return appIcon('drive');
    if(row.art||row.dir)return appIcon(row.art||'folder');
    const ext=row.name.match(/\.([a-z0-9]{1,10})$/i)?.[1]?.toUpperCase();
    if(!ext)return appIcon('file');
    const color=/^(PDF|PPTX?|MP4|MOV|MKV)$/.test(ext)?'#e65341':
      /^(XLSX?|CSV|ODS)$/.test(ext)?'#22a467':
      /^(MP3|M4A|WAV|FLAC)$/.test(ext)?'#ed4779':
      /^(JPG|PNG|HEIC|GIF|JPEG|SVG|WEBP)$/.test(ext)?'#8053d8':
      /^(ZIP|RAR|7Z|GZ)$/.test(ext)?'#a27449':'#2979d6';
    return appIcon('file')+`<em style="background:${color}">${esc(ext.slice(0,4))}</em>`;
  }
  function append(minimum=0) {
    if(rendered>=rows.length)return;
    const capacity=Math.ceil(box.clientHeight/(prefs.desktopSize+45))*Math.ceil(box.clientWidth/(prefs.desktopSize+25));
    const end=Math.min(rows.length,Math.max(minimum,rendered+96,capacity*2));
    let html='';
    for(;rendered<end;rendered++){
      const row=rows[rendered];
      html+=`<button class="shortcut" data-desktop-index="${rendered}" ${row.place?`data-place="${row.place}"`:''} title="${esc(row.name)}">
        <div>${thumbnail(row)}</div><span dir="auto">${esc(row.app?row.name.replace(/\.lnk$/i,''):row.name)}</span></button>`;
    }
    box.insertAdjacentHTML('beforeend',html);
  }
  function fill(){
    if(Math.abs(box.scrollLeft)+box.clientWidth>=box.scrollWidth-240)append();
  }
  function arrange(){
    // A wrapping widget cluster changes width when a widget is turned on or off.
    widgets.classList.toggle('needs-scroll',widgets.scrollHeight>widgets.clientHeight+1);
    const edge=widgets.hidden||!widgets.offsetHeight?12:widgets.getBoundingClientRect().right+10;
    box.style.left=Math.ceil(edge)+'px';
    fill();
  }
  const relayout=new ResizeObserver(arrange);
  relayout.observe(widgets);relayout.observe(desktop);relayout.observe(box);
  box.addEventListener('scroll',fill);
  box.addEventListener('wheel',e=>{
    if(!e.deltaY||Math.abs(e.deltaX)>Math.abs(e.deltaY)||box.scrollWidth<=box.clientWidth)return;
    e.preventDefault();
    box.scrollLeft-=e.deltaY*(e.deltaMode===1?32:1);
  },{passive:false});

  async function refreshDesktop(){
    if(reading){followUp=true;return;}
    reading=true;
    try{
      const data=await rpc('finder.list',{path:'desktop',hidden:!!prefs.showHidden});
      desktopPath=data.path;
      const links=data.entries.some(f=>/\.lnk$/i.test(f.name))?await rpc('desktop.links'):{};
      lastError='';
      const entries=data.entries.slice().sort((a,b)=>Number(b.dir)-Number(a.dir)||byName.compare(a.name,b.name));
      const key=JSON.stringify([data.path,volumes.map(v=>[v.path,v.name]),prefs.iconStyle,indexReady,links,entries.map(r=>[r.name,r.dir])]);
      if(key===signature)return;
      signature=key;
      const old=new Set(selectedRows().map(r=>r.path)),left=box.scrollLeft,keep=rendered;
      const base=data.path.replace(/[\\/]+$/,'');
      rows=volumes.concat(entries.map(entry=>({...entry,app:Object.hasOwn(links,entry.name)?links[entry.name]:null,path:base+'\\'+entry.name})));
      rendered=0;
      box.replaceChildren();append(keep);box.scrollLeft=left;
      if(old.size)for(const item of box.children)item.classList.toggle('selected',old.has(itemOf(item).path));
    }catch(error){
      const msg=String(error.message||error);
      if(lastError!==msg)toast('无法读取桌面，'+msg);
      lastError=msg;
    }finally{
      reading=false;
      if(followUp){followUp=false;refreshDesktop();}
    }
  }
  function open(row){
    if(row.app)return openApp(row.app);
    if(row.place||row.dir)openApp('finder',row.place||row.path);
    else rpc('finder.open',{path:row.path}).catch(toast);
  }
  async function finderDesktop(){
    const win=openApp('finder','desktop');
    const pending=win.ready;
    await pending;
    if(!win.isConnected||win.ready!==pending||!$('.fd-aside [data-place="desktop"][aria-current="true"]',win))return;
    if(!$('.fd-sheet',win)?.hidden)return;
    return win;
  }
  async function reveal(row,preview=false){
    if(row.place||row.drive)return open(row);
    const win=await finderDesktop();
    if(!win)return;
    if(await win.finderCommand('selectPath',row.path)&&preview)win.finderCommand('preview');
  }
  async function newFolder(){
    const win=await finderDesktop();
    if(win)win.finderCommand('newFolder');
  }
  // Also catch folders created directly in Finder. Its existing dialog only
  // hides once mkdir succeeds or the user cancels.
  document.addEventListener('submit',e=>{
    const sheet=e.target.closest('.fd-sheet');
    if(!sheet||!$('.fd-aside [data-place="desktop"][aria-current="true"]',sheet.closest('.win')))return;
    const observer=new MutationObserver(()=>{
      observer.disconnect();
      refreshDesktop();
    });
    observer.observe(sheet,{attributes:true,attributeFilter:['hidden']});
  },true);
  function selectedRows(){return $$('.shortcut.selected',box).map(itemOf).filter(Boolean);}
  desktop.fileCommand=(action,list=selectedRows())=>{
    if(action==='selectAll'){
      append(rows.length);
      for(const item of box.children)item.classList.toggle('selected',!itemOf(item).drive);
      return;
    }
    if(action==='paste')return finderFileAction('paste',[],desktopPath);
    if(!list.length||list.some(r=>r.drive))return;
    if(action==='preview')return reveal(list[0],true);
    return finderFileAction(action,list.map(r=>r.path));
  };
  desktop.onpointerdown=e=>{
    activate(null);
    const item=e.target.closest('.shortcut');
    if(e.button===2&&item?.classList.contains('selected'))return;
    if(item&&e.button===0&&(e.ctrlKey||e.shiftKey)&&!itemOf(item).drive){
      for(const el of $$('.shortcut.selected',box))if(itemOf(el).drive)el.classList.remove('selected');
      item.classList.toggle('selected');
      return;
    }
    for(const el of $$('.shortcut.selected',box))el.classList.remove('selected');
    item?.classList.add('selected');
  };
  box.onclick=e=>{
    const row=itemOf(e.target);
    if(row&&!e.ctrlKey&&!e.shiftKey&&(e.detail===0||(prefs.singleClick&&e.detail===1)))open(row);
  };
  box.ondblclick=e=>{
    const row=itemOf(e.target);
    if(row&&!prefs.singleClick)open(row);
  };
  desktop.oncontextmenu=e=>{
    const row=itemOf(e.target),list=selectedRows(),single=list.length===1;
    const run=action=>()=>desktop.fileCommand(action,list);
    const count=single?'':' '+list.length+' 项';
    const destination=row?.dir?row.path:desktopPath;
    const paste=()=>finderFileAction('paste',[],destination);
    const items=row?.drive?[
      ['打开',()=>open(row)],['查看储存空间',command('settings','storage')],['刷新桌面',refreshDesktop],
    ]:row?[
      single&&['打开',()=>open(row),'Enter'],
      single&&!row.dir&&finderCanOpenWith(row.path)&&['打开方式…',run('openWith')],
      single&&['在访达中查看',()=>reveal(row)],
      single&&['快速查看',run('preview'),'空格'],
      single&&['显示简介（属性）',run('properties'),'Ctrl I'],
      single&&'-',single&&['重新命名…',run('rename'),'F2'],
      ['制作副本',run('duplicate'),'Ctrl D'],['移到废纸篓…',run('trash'),'Del'],
      '-',['剪切'+count,run('cut'),'Ctrl X'],['复制'+count,run('copy'),'Ctrl C'],
      ['复制路径',run('copyPath'),'Ctrl ⇧ C'],single&&row.dir&&['粘贴到此文件夹',paste],
    ]:[
      ['打开访达',command('finder')],['在访达中查看桌面',command('finder','desktop')],
      ['新建文件夹…',newFolder,'Ctrl ⇧ N'],['粘贴项目',paste,'Ctrl V'],['刷新桌面',refreshDesktop,'F5'],
      '-',
      ['更改壁纸…',command('settings','wall')],
      [prefs.widgets?'隐藏小组件':'显示小组件',toggle('widgets')],
      [prefs.icons?'隐藏桌面图标':'显示桌面图标',toggle('icons')],
      '-',
      ['程序坞设置…',command('settings','dock')],
      ['系统设置…',command('settings')],
    ];
    const actions=items.filter(Boolean);
    menu(actions,e.clientX,e.clientY);
    const pasteIndex=actions.findIndex(a=>a[1]===paste);
    if(pasteIndex>=0){
      const btn=$('[data-index="'+pasteIndex+'"]',popup);
      btn.disabled=true;
      rpc('finder.clipboard').then(state=>{
        if(!btn.isConnected||!state.hasFiles)return;
        btn.disabled=false;
        btn.firstChild.textContent=(state.cut?'移动':'粘贴')+' '+state.count+' 项'+(row?'至此文件夹':'');
      }).catch(()=>{});
    }
  };
  document.addEventListener('keydown',e=>{
    if(e.isComposing||e.defaultPrevented||topPane||!overlay.hidden||!popup.hidden||$('dialog[open]')||
      e.target.isContentEditable||e.target.closest('input,textarea,select,dialog')||e.altKey||e.metaKey)return;
    if(e.key==='Enter'&&selectedRows().length===1&&!e.target.closest('button')){
      e.preventDefault();if(!e.repeat)open(selectedRows()[0]);return;
    }
    if(e.key==='F5'){e.preventDefault();refreshDesktop();}
    if(e.ctrlKey&&e.shiftKey&&e.key.toLowerCase()==='n'){e.preventDefault();newFolder();}
    const action=e.ctrlKey?({x:'cut',c:e.shiftKey?'copyPath':'copy',v:'paste',d:'duplicate',a:'selectAll',i:'properties'})[e.key.toLowerCase()]:
      (!e.shiftKey&&({F2:'rename',Delete:'trash',' ':'preview'})[e.key]);
    if(action&&(action==='paste'||action==='selectAll'||selectedRows().length)){
      e.preventDefault();
      if(!e.repeat)desktop.fileCommand(action);
    }
  });
  document.addEventListener('change',e=>{
    if(e.target.matches('[data-bind="showHidden"],[data-bind="icons"]'))refreshDesktop();
  });
  document.addEventListener('refresh-desktop',refreshDesktop);
  watchFinderVolumes(list=>{
    volumes=list.filter(v=>v.removable).map(v=>({...v,dir:true,drive:true}));
    refreshDesktop();
  });
  append();arrange();refreshDesktop();
  window.addEventListener('focus',refreshDesktop);
  setInterval(()=>{if(!document.hidden&&!box.hidden)refreshDesktop();},8000);
}
mountDesktopItems();
document.addEventListener('contextmenu', (e) => e.preventDefault());
document.addEventListener(
  'pointerdown',
  (e) => {
    if (!popup.contains(e.target) && !e.target.closest('#bar')) dismiss();
  },
  true,
);
document.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'Escape' && !e.defaultPrevented) {
    if (!popup.hidden) dismiss();
    else if(!overlay.hidden)closeOverlay();
    else if(topPane?.classList.contains('immersive'))winAction(topPane,'zoom');
  }
});
window.onresize = () => {
  dismiss();
  fit();
};
async function refresh() {
  [statusInfo, volume] = await Promise.all([
    rpc('status'),
    rpc('volume').catch(() => ({ level: 0, error: true })),
  ]);
  if (popup.hidden) statusBar();
}
renderMenu();
statusBar();
applyPrefs();
loadWallpaper();
refresh();
indexApps();
rpc('config').then((cfg) => {
  hostConfig = cfg;
  if (cfg.startupError) toast(cfg.startupError);
  startDesktop();
  WindowLayers.start();
});
setInterval(tick, 1000);
setInterval(refresh, 20000);
