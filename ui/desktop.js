'use strict';
// Stable catalog keys back pins. HWND-derived task ids are never saved in preferences.
let dockOffset=0,dockMax=0,dockReveal=null;
const groups = new Map(), macCatalog=new Map(), taskArtwork=new Map(),lastDockWindow=new Map();
let resident=[], dragging=null, pendingBars=0, scanning=false, desktopReady=false, scanPending=false;
let activeExternal='',dockSignature='',suppressedClick=null,previousGroup='',edgeSignature='';
let dockBaseline=0,externalTitle=false;
window.setCompanion=function(active,external,offset,titleBelow=false){
  if(active)hideDockTip();
  // The hidden layout stays measured so app animations land on the native Dock.
  document.body.classList.toggle('floating-dock',active);
  document.body.classList.toggle('floating-menu',active);
  document.body.classList.toggle('title-below-menu',active&&titleBelow);
  externalTitle=active&&external;
  if(desktopReady)syncWeb();
  scheduleBars();
  const next=active?offset:0;
  if(next!==dockBaseline){
    dockBaseline=next;
    document.body.style.setProperty('--dock-baseline',next+'px');
    $('#dockZone').style.bottom=next+'px';
    fit();
  }
};
function applyDesktopPrefs(k) {
  applyGlass();
  if(!k||k==='macPointer'||k==='shakePointer')rpc('cursor',{enabled:!!prefs.macPointer,shake:!!prefs.shakePointer}).catch(toast);
  const toggles={ 'no-dots':!prefs.indicators,'mac-art':prefs.iconStyle!=='original' };
  for(const [name,value] of Object.entries(toggles))document.body.classList.toggle(name,value);
  document.body.style.setProperty('--icon-width',prefs.desktopSize+'px');
  document.body.style.setProperty('--dock-alpha',prefs.dockOpacity+'%');
  $('#widgets').style.setProperty('--w',prefs.widgetSize+'px');
  if(!k || k.startsWith('widget'))syncWidgets();
  if(!k||['extras','hide','order','showRunning','iconStyle','scale','grow','growAmount','reduce','shellBars','autoHide'].includes(k)){
    renderDock(); fit();
    if(k==='iconStyle')overlay.refresh?.();
  }
  if(k==='hotDesktop'||k==='hotSwitch')configureKeys();
  if(k==='trayIcons')scanTray();
  if(k?.startsWith('stage')||k==='shellBars'||k==='iconStyle')Stage.refresh();
  if(k)statusBar();
  scheduleBars();
}
function syncWidgets(){
  const place=$('#widgets');
  if(!$('.clock',place))return;
  $('.clock',place).hidden=!prefs.widgetClock;
  $('.month',place).hidden=!prefs.widgetMonth;
  for(const [id,pref,build] of [['weather','widgetWeather',mountWeatherWidget],['reminders','widgetReminders',mountReminderWidget],['sticky','widgetSticky',mountStickyWidget]]){
    let el=$('[data-widget="'+id+'"]',place);
    if(!prefs[pref]||!prefs.widgets){
      if(el){el.dispatchEvent(new Event('dispose'));el.remove();}
    }else if(!el){
      el=document.createElement('div');el.className='widget';el.dataset.widget=id;place.append(el);build(el);
    }
  }
}
function art(id){
  if(typeof bundledApps!=='undefined'&&Object.hasOwn(bundledApps,id))return bundledApps[id].icon();
  if(id==='activity'||id==='diskutility')return utilityIcon(id);
  if(id==='weather')return weatherIcon();
  if(id==='spaces')return spacesIcon();
  if(id==='macapps')return macAppsIcon();
  if(id.startsWith('mac-')){
    if(prefs.iconStyle==='vector')return externalArt(id,names[id],'');
    const ico=macCatalog.get(id)?.icon;
    return /^data:image\/png;base64,[\w+/=]+$/.test(ico)?`<img src="${ico}" alt="">`:macAppsIcon();
  }
  if(['reminders','stickies','contacts','text'].includes(id))return suiteIcon(id);
  if(id.startsWith('task:')){
    const t=running.find(w=>'task:'+w.id===id);
    if(t)id=t.group;
  }
  if(/^(app-|proc-|task:|tray-)/.test(id))return externalArt(id,names[id],assets.get(id)||taskArtwork.get(id)||'');
  return appIcon(id);
}
function pinned(includeMissing=false){
  const valid=id=>typeof id==='string'&&(Object.hasOwn(builtin,id)||/^app-[0-9a-f]{16}$|^mac-[0-9a-f]{64}$/.test(id));
  const order=prefs.order.length?prefs.order:baseDock.concat(prefs.extras).filter(id=>!prefs.hide.includes(id));
  return [...new Set(['finder','launchpad',...order])].filter(id=>valid(id)&&(includeMissing||names[id]));
}
const fixedItems=['finder','launchpad','trash','download'];
function savePins(order) { setPref('order',order); }
function canPin(id){return !fixedItems.includes(id)&&!id.startsWith('task:')&&!id.startsWith('proc-');}
function pinAt(id,before){
  if(!canPin(id))return;
  const ids=pinned(true).filter(k=>k!==id);
  dockReveal=id;
  const index=before?ids.indexOf(before):-1;
  ids.splice(index<0?ids.length:Math.max(2,index),0,id);
  savePins(ids);
}
function togglePin(id){
  if(!canPin(id))return;
  if(pinned().includes(id))savePins(pinned(true).filter(k=>k!==id));
  else pinAt(id);
}
function renderDock(){
  if(dragging)return;
  const apps=pinned();
  const extra=[...panes.keys()].filter(k=>!apps.includes(k));
  if(prefs.showRunning)for(const id of groups.keys())if(!apps.includes(id)&&!extra.includes(id))extra.push(id);
  const items=ids=>ids.map(id=>{
    const count=groups.get(id)?.length||0;
    const on=id==='finder'||panes.has(id)||count;
    return `<button class="dockItem ${on?'on':''}" data-id="${esc(id)}" aria-label="${esc(names[id]||id)}"><div>${art(id)}</div>${count>1?`<small>${count}</small>`:''}</button>`;
  }).join('');
  const arrow=(direction,label)=>'<button class="dockArrow" aria-label="'+label+'" data-scroll="'+direction+'">'+icon(direction<0?'left':'right',16)+'</button>';
  dock.innerHTML=items(apps.slice(0,2))+arrow(-1,'向左滚动程序坞')+items(apps.slice(2))+
    (extra.length?'<hr data-running>'+items(extra):'')+arrow(1,'向右滚动程序坞')+'<hr>'+items(['download','trash']);
  const prev=baseSize;sizeDock();
  if(prev!==baseSize){panes.forEach(constrain);syncWeb();}
  scheduleBars();
}
function focusGroup(id){
  const win=groups.get(id)?.[0];
  if(!win)return scanWindows();
  revealSpace('task:'+win.id);
  return rpc('focus',{id:win.id}).catch(toast);
}
// Only a Dock click toggles visibility. Launchpad, search, Alt+Tab, the
// switcher and menu commands must always bring a window to the front.
async function pressDock(id,anchor,foreground){
  if(!groups.get(id)?.length)NativeMotion.interrupt();
  if(id==='launchpad'&&overlay.className==='launch')return closeOverlay();
  const group=groups.get(id);
  if(group?.length){
    const member=group.find(w=>w.id===foreground)||group.find(w=>w.id===lastDockWindow.get(id))||group[0];
    lastDockWindow.set(id,member.id);
    dismiss();closeOverlay();
    revealSpace('task:'+member.id);
    try {await NativeMotion.toggle(member,anchor,foreground);}
    catch(error){toast(error);}
    setTimeout(scanWindows,95);
    return;
  }
  const front=foreground==='desktop';
  const root=panes.get(id);
  if(front&&root&&root===topPane&&!root.hidden&&overlay.hidden&&!document.querySelector('dialog[open]')){
    dismiss();
    winAction(root,'min',anchor);
    return;
  }
  if(!front&&!id.startsWith('app-')&&!id.startsWith('proc-'))await rpc('raise');
  if(!root)NativeMotion.launch(id,anchor);
  return openApp(id,undefined,anchor);
}
function appMenu(e,id){
  e.preventDefault?.();e.stopPropagation?.();
  if(id==='download')return menu([['在访达中打开下载',command('finder','downloads')],['最近下载',openDownloads]],e.clientX,e.clientY);
  const wins=groups.get(id)||[];
  const items=wins.map(w=>[w.name.slice(0,40),()=>openApp('task:'+w.id),w.minimized?'最小化':w.focus?'✓':'']);
  if(wins.length){
    items.push('-',[wins[0].minimized?'还原窗口':'最小化窗口',()=>rpc(wins[0].minimized?'focus':'minimizeWindow',{id:wins[0].id}).then(scanWindows).catch(toast)],'-');
  }
  if(!id.startsWith('proc-'))items.push([wins.length?'打开新窗口':'打开“'+(names[id]||'').slice(0,24)+'”',()=>openApp(id,wins.length?'new':undefined)]);
  if(canPin(id))items.push([pinned().includes(id)?'从程序坞移除':'保留在程序坞中',()=>togglePin(id)]);
  if(canShortcut(id))items.push(['在桌面创建快捷方式',()=>desktopShortcut(id)]);
  if(panes.has(id)){
    const root=panes.get(id);
    if(prefs.stageManager&&Stage.grouped(id))items.push(['从台前调度组中移出',()=>Stage.leave(id)]);
    if(!root.hidden)items.push(['最小化窗口',()=>winAction(root,'min')]);
    items.push(['关闭窗口',()=>winAction(root,'close')]);
  }
  if(items.length){
    menu(items,e.clientX,e.clientY);
    const upper=innerHeight-Math.max(dockBaseline,(baseSize+22)/3)-baseSize-33;
    if(e.clientY>upper)popup.style.top=Math.max(32,upper-popup.offsetHeight)+'px';
  }
}
function canShortcut(id){
  return id!=='launchpad'&&(Object.hasOwn(builtin,id)||/^app-[0-9a-f]{16}$/.test(id));
}
async function desktopShortcut(id){
  if(!canShortcut(id))return;
  try{
    const item=await rpc('desktop.shortcut',{id,name:names[id]});
    if(!prefs.icons)setPref('icons',true);
    document.dispatchEvent(new Event('refresh-desktop'));
    toast('已在桌面创建 '+item.name.replace(/\.lnk$/i,''));
  }catch(err){toast(err);}
}
function scrollDock(delta){
  if(!dockMax||dragging)return;
  dockOffset=Math.max(0,Math.min(dockMax,dockOffset+Math.sign(delta)*Math.max(1,Math.floor($$('.dockItem:not([hidden])',dock).length/3))));
  sizeDock();sendBars(true);
}
function installDockEvents(){
  dock.addEventListener('wheel',e=>{if(dockMax){e.preventDefault();scrollDock(e.deltaY||e.deltaX);}},{passive:false});
  dock.onpointermove=e=>{if(!dragging)magnifyDock(dock,e.clientX,prefs,dockIconSize);};
  dock.onpointerleave=()=>magnifyDock(dock,-1e5,prefs,dockIconSize);
  dock.onclick=e=>{
    const arrow=e.target.closest('[data-scroll]');
    if(arrow)return scrollDock(+arrow.dataset.scroll);
    const b=e.target.closest('[data-id]'); if(!b)return;
    const id=b.dataset.id;
    const anchor=dockTarget(b.firstElementChild);
    if(!b.classList.contains('on')&&allowFlight())b.animate([{translate:'0'},{translate:'0 -13px'},{translate:'0'}],{duration:320});
    pressDock(id,anchor,'desktop').catch(toast);
  };
  dock.oncontextmenu=e=>{const btn=e.target.closest('[data-id]');if(btn)appMenu(e,btn.dataset.id);};
  document.addEventListener('pointerdown',beginDockDrag,true);
  document.addEventListener('click',e=>{
    if(suppressedClick&&performance.now()<suppressedClick.until&&Math.hypot(e.clientX-suppressedClick.x,e.clientY-suppressedClick.y)<9){
      e.preventDefault();e.stopImmediatePropagation();
    }
    suppressedClick=null;
  },true);
}
function beginDockDrag(e){
  const source=e.target.closest('.dockItem,.appTile,.result button[data-id]');
  if(e.button!==0||!source||!e.isPrimary||dragging)return;
  const id=source.dataset.id;
  if(!id||id==='web'||!canPin(id))return;
  const fromDock=dock.contains(source), wasPinned=pinned().includes(id);
  let ghost=null, before='',over=false,out=false,toDesktop=false,lastSlot=null;
  const cleanup=()=>{
    window.removeEventListener('pointerup',end,true);window.removeEventListener('pointercancel',cancel,true);
    window.removeEventListener('pointermove',move,true);window.removeEventListener('blur',cancel);
    window.removeEventListener('keydown',escape,true);
    if(!ghost)return;
    ghost.remove();source.classList.remove('moving');
    if(lastSlot!==null)rpc('switchBox',{dropSlot:null});
    document.body.classList.remove('offer-shortcut');
    document.body.classList.remove('dock-dragging'); dock.classList.remove('drop-active');
    dragging=null;renderDock();
  };
  const cancel=()=>cleanup(),escape=ev=>{if(ev.key==='Escape'){ev.stopPropagation();cleanup();}};
  const end=ev=>{
    if(ev.pointerId!==e.pointerId)return;
    if(ghost){
      suppressedClick={until:performance.now()+400,x:ev.clientX,y:ev.clientY};
      if(over)pinAt(id,before);
      else if(toDesktop){closeOverlay();closeAll();desktopShortcut(id);}
      else if(out&&wasPinned&&fromDock)togglePin(id);
      ev.preventDefault();ev.stopPropagation();
    }
    cleanup();
  };
  const move=ev=>{
    if(ev.pointerId!==e.pointerId)return;
    if(!ghost){
      if(Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)<7)return;
      dragging={id};document.body.classList.add('dock-dragging');
      source.classList.add('moving');if(source.isConnected)source.setPointerCapture?.(e.pointerId);
      magnifyDock(dock,-1e5,prefs,dockIconSize);
      ghost=document.createElement('div');ghost.id='dockGhost';
      ghost.innerHTML=`<div>${art(id)}</div><span></span>`;document.body.append(ghost);
    }
    const r=dock.getBoundingClientRect(),x=ev.clientX,y=ev.clientY;
    over=x>r.left-26&&x<r.right+26&&y>r.top-22&&y<r.bottom+20;
    out=!over&&y<r.top-55;
    const start=source.closest('.appTile,.result button');
    const bounds=source.getBoundingClientRect();
    const away=x<bounds.left-9||x>bounds.right+9||y<bounds.top-9||y>bounds.bottom+9;
    toDesktop=!fromDock&&!!start&&canShortcut(id)&&away&&!over&&y>29&&x>0&&x<innerWidth&&y<innerHeight;
    document.body.classList.toggle('offer-shortcut',toDesktop);
    dock.classList.toggle('drop-active',over);
    const list=$$('.dockItem:not([hidden])',dock).filter(b=>b.dataset.id!==id&&pinned().includes(b.dataset.id)&&!fixedItems.includes(b.dataset.id));
    const a=list.find(b=>r.left+b.offsetLeft+b.offsetWidth*.5>x);
    before=a?.dataset.id||'';
    const end=$('hr:not([hidden])',dock);
    const slot=(a||end).offsetLeft;
    const feedback=over?slot:null;
    if(feedback!==lastSlot&&hostConfig.edges){lastSlot=feedback;rpc('switchBox',{dropSlot:lastSlot});}
    dock.style.setProperty('--slot',slot-5+'px');
    for(const b of $$('.dockItem',dock)){
      b.style.transform=over?`translateX(${(b.offsetLeft>=slot?1:-1)*Math.min(11,dockIconSize*.15)}px)`:'';
    }
    ghost.style.transform=`translate3d(${x}px,${y}px,0)`;
    $('span',ghost).textContent=over?(wasPinned?'移动位置':'固定到程序坞'):toDesktop?'在桌面创建快捷方式':out&&fromDock&&wasPinned?'从程序坞移除':names[id];
    ev.preventDefault();
  };
  window.addEventListener('pointermove',move,true);window.addEventListener('pointerup',end,true);
  window.addEventListener('pointercancel',cancel,true);window.addEventListener('blur',cancel);
  window.addEventListener('keydown',escape,true);
}
async function scanWindows(){
  if(currentDrag)return;
  if(scanning){scanPending=true;return;}
  scanning=true;
  try{
    const list=await rpc('windows');
    running=list;
    for(const k of Object.keys(names))if(k.startsWith('task:')||k.startsWith('proc-'))delete names[k];
    const byId=new Map();
    taskArtwork.clear();
    activeExternal='';
    for(const w of list){
      names['task:'+w.id]=w.name;
      if(!byId.has(w.group))byId.set(w.group,[]);
      if(w.focus){activeExternal=w.group;lastDockWindow.set(w.group,w.id);byId.get(w.group).unshift(w);}
      else byId.get(w.group).push(w);
      if(!names[w.group])names[w.group]=w.appName;
      if(w.icon&&!taskArtwork.has(w.group))taskArtwork.set(w.group,w.icon);
    }
    for(const k of groups.keys())if(!byId.has(k)){groups.delete(k);lastDockWindow.delete(k);}
    for(const [k,v] of byId)groups.set(k,v);
    if(activeExternal)previousGroup=activeExternal;
    const next=[...groups].map(([k,a])=>k+':'+a.length).join('/');
    if(dockSignature!==next){dockSignature=next;renderDock();}
    NativeMotion.observed(list);
    Stage.sync();
    scheduleBars();
  }finally{scanning=false;if(scanPending){scanPending=false;setTimeout(scanWindows,160);}}
}
let trayScanning=false,trayPending=false;
const trayActivating=new Set();
async function scanTray(){
  if(!prefs.trayIcons){resident=[];statusBar();return;}
  if(currentDrag)return;
  if(trayScanning||trayActivating.size){trayPending=true;return;}
  trayScanning=true;
  try{
    const a=await rpc('tray');
    if(prefs.trayIcons&&JSON.stringify(a)!==JSON.stringify(resident)){
      resident=a;statusBar();
      if(activeStatus()==='tray')trayMenu($('#bar [data-s=tray]'));
    }
  }catch{ /* Explorer might be restarting */ }
  finally{
    trayScanning=false;
    if(trayPending&&!trayActivating.size){trayPending=false;setTimeout(scanTray,180);}
  }
}
function trayArt(entry){
  if(entry.appId&&names[entry.appId])return art(entry.appId);
  return externalArt('tray-'+entry.id,entry.name,entry.icon);
}
function trayHtml(){
  const mission=`<button data-s="spaces" title="调度中心" aria-label="调度中心">${icon('layers',17)}</button>`;
  if(!prefs.trayIcons)return mission;
  const limit=Math.min(prefs.trayCount,Math.max(0,Math.floor((innerWidth-810)/32)));
  return mission+resident.slice(0,limit).map(r=>`<button class="resident" data-tray="${esc(r.id)}" title="${esc(r.name)}${r.native?'':' · 后台应用'}" aria-label="${esc(r.name)}">${trayArt(r)}</button>`).join('')+
    `<button data-s="tray" title="通知区域" aria-label="通知区域">${icon('more',18)}</button>`;
}
function trayMenu(btn){
  menu([...resident.map(r=>[r.name,()=>activateTray(r.id),r.native?'托盘':'后台应用']),resident.length&&'-',
    ['显示 Windows 任务栏',()=>rpc('minimize')],['状态栏设置…',command('settings','center')]],btn.getBoundingClientRect().x-72,31,btn);
  const items=resident;
  popup.oncontextmenu=e=>{
    const item=items[e.target.closest('button')?.dataset.index];
    if(item)trayOptions(item.id,e.clientX,e.clientY);
  };
}
function trayOptions(id,x,y=31){
  const entry=resident.find(r=>r.id===id);
  if(!entry)return scanTray();
  menu([
    ['打开“'+entry.name+'”',()=>activateTray(id)],
    entry.native&&['执行托盘默认操作',()=>activateTray(id,true)],
    entry.appId&&['从开始菜单启动',()=>openApp(entry.appId,'new')],
    '-', ['显示 Windows 任务栏',()=>rpc('minimize')],
  ],x,y);
}
async function activateTray(id,nativeOnly=false){
  dismiss();
  closeOverlay();
  if(trayActivating.has(id))return;
  const r=resident.find(r=>r.id===id);
  if(!r){toast('托盘项目已变化，正在刷新');return scanTray();}
  trayActivating.add(id);
  try{
    const wins=groups.get(r.appId);
    const front=wins?.find(w=>w.focus)||wins?.find(w=>w.id===lastDockWindow.get(r.appId))||wins?.[0];
    if(front&&!nativeOnly)revealSpace('task:'+front.id);
    // Native activation rechecks the live window list and the tray. A stale
    // Dock snapshot must not swallow a click after "close to tray".
    await rpc('tray.activate',{id,preferred:front?.id,nativeOnly});
  }catch(err){
    toast(err);trayPending=true;
  }finally{
    trayActivating.delete(id);
    setTimeout(scanWindows,160);
    if(!trayActivating.size&&trayPending){trayPending=false;setTimeout(scanTray,180);}
  }
}
async function loadMacCatalog(){
  const apps=await rpc('mac.list');
  for(const id of macCatalog.keys())delete names[id];
  macCatalog.clear();
  for(const row of apps){const id='mac-'+row.id;names[id]=row.name+' · Mac 安装包';macCatalog.set(id,row);}
  renderDock();overlay.refresh?.();
}
document.addEventListener('mac-changed',loadMacCatalog);

function scheduleBars(){
  if(!desktopReady||pendingBars||currentDrag)return;
  pendingBars=setTimeout(()=>{pendingBars=0;sendBars();},60);
}
window.sendBars=function(force=false){
  if(!hostConfig.edges)return;
  const foreground=groups.get(activeExternal)?.[0];
  const insideFull=!!topPane?.classList.contains('immersive')&&!topPane.hidden&&overlay.hidden;
  const pauseAnimations=!!(prefs.shellBars&&prefs.pauseAnimations&&!hostConfig.preview);
  if(pauseAnimations)motionBeforePause??=motionPreference.matches;
  else motionBeforePause=undefined;
  const state={insideFull,taskbar:!!prefs.hideTaskbar,pauseAnimations,size:baseSize,iconSize:dockIconSize,enabled:prefs.shellBars,hide:prefs.autoHide};
  const title=!externalTitle||insideFull?(titles[topPane?.dataset.app||'finder']||'访达'):foreground?.appName||names[previousGroup]||'nearlyMac';
  state.menuKey=menuKey;
  state.openStatus=activeStatus();
  state.unread=notificationUnread();
  state.covered=externalTitle||!overlay.hidden||!!(topPane&&!topPane.hidden&&topPane.offsetTop+topPane.offsetHeight>area().clear);
  const wifi=$('#bar [data-s="network"]')?.innerHTML;
  const stamp=JSON.stringify([title,state,prefs,dockSignature,dockOffset,dockMax,resident,assets.size,statusInfo.battery,statusInfo.charging,statusInfo.online,volume.mute,volume.level===0,wifi,
    [...panes.keys()],macCatalog.size,startOfDay(new Date()),document.body.className]);
  if(!force&&stamp===edgeSignature)return;
  edgeSignature=stamp;
  rpc('bars',{...state,title,display:{theme:prefs.theme,macPointer:prefs.macPointer,opaque:prefs.opaque,followTransparency:prefs.followTransparency,glassStrength:prefs.glassStrength,reduce:reducedMotion(),grow:prefs.grow,growAmount:prefs.growAmount,
    wall:prefs.wall,pairedWall:prefs.pairedWall,dim:prefs.dim,dockOpacity:prefs.dockOpacity,indicators:prefs.indicators,seconds:prefs.seconds,
    dateVisible:prefs.dateVisible,clock24:prefs.clock24},
    dark:document.body.classList.contains('dark'),dock:dock.innerHTML,status:$('#bar aside').innerHTML}).catch(toast);
};
window.edgeAction=async function(v){
  if(v.action==='banner')return noticeCenter.action(v);
  if(v.action==='stage')return Stage.action(v).catch(toast);
  if(v.action==='hover'){
    const btn=$('#bar [data-key="'+v.id+'"]');
    if(menuKey&&btn&&menuKey!==v.id)barMenu(btn);
    return;
  }
  if(v.action==='movePin'){
    if(!names[v.id]||!canPin(v.id))return;
    if(v.remove){if(pinned().includes(v.id))togglePin(v.id);}
    else pinAt(v.id,v.before);
    return;
  }
  if(v.action==='scroll')return scrollDock(v.delta);
  if(v.action==='tray')return activateTray(v.id);
  if(v.action==='dock')return pressDock(v.id,v.anchor,v.foreground).catch(toast);
  if(v.action==='desk')return rpc('raise');
  // Dispatch synchronously in IPC order. Waiting for the focus round trip
  // allowed the menu to reopen after a second click.
  if(!(v.action==='status'&&activeStatus()===v.id||v.action==='bar'&&menuKey===v.id))
    rpc('raise').catch(toast);
  if(v.action==='context')appMenu({clientX:v.x,clientY:v.y},v.id);
  else if(v.action==='trayOptions')trayOptions(v.id,v.x);
  else if(v.action==='bar')$('#bar [data-key="'+v.id+'"]')?.click();
  else if(v.action==='status')$('#bar [data-s="'+v.id+'"]')?.click();
};
async function configureKeys(){
  if(!desktopReady||hostConfig.preview)return;
  try{await rpc('shortcuts',{desktop:prefs.hotDesktop,switcher:prefs.hotSwitch});}
  catch(err){prefs.hotDesktop=prefs.hotSwitch=false;save('preferences',prefs);toast(err);}
}

let switching=null,switchTimer;
function endSwitch(){
  clearTimeout(switchTimer);switching=null;
  $('#appSwitch')?.remove();rpc('switchBox',{switchHtml:''});
}
function switchOrder(order,here,tasks,inside){
  const byId=new Map(tasks.map(w=>[w.id,w.group]));
  const visible=order.map(key=>byId.get(key)||(inside.includes(key)?key:null)).filter(Boolean);
  return [...new Set([here,...visible,...tasks.map(w=>w.group),...inside,'desk'])];
}
window.shortcut=function(kind,order=[]){
  if(kind==='desktop'){endSwitch();dismiss();closeOverlay();closeAll();return;}
  if(kind==='cancel'){endSwitch();return;}
  if(kind==='commit'){
    const item=switching?.items[switching.sel];endSwitch();
    if(!item)return;
    if(groups.has(item))focusGroup(item);
    else rpc('raise').then(()=>{if(item==='desk'){closeOverlay();closeAll();}else openApp(item);});
    return;
  }
  if(!switching){
    const inside=[...panes.values()].sort((a,b)=>+b.style.zIndex- +a.style.zIndex).map(w=>w.dataset.app);
    const here=document.hasFocus()?(topPane?.dataset.app||'desk'):(activeExternal||running[0]?.group||'desk');
    const items=switchOrder(order,here,running,inside);
    switching={items,sel:0};
  }
  const a=switching,n=a.items.length;
  a.sel=(a.sel+(kind==='prev'?-1:1)+n)%n;
  const max=Math.min(n,Math.max(4,Math.floor((innerWidth-100)/92)));
  const start=Math.min(n-max,Math.max(0,a.sel-Math.floor(max/2)));
  const html=`<div id="appSwitch"><section>${a.items.slice(start,start+max).map((id,i)=>`<div class="${i+start===a.sel?'chosen':''}">${id==='desk'?appIcon('computer'):art(id)}</div>`).join('')}</section><strong>${esc(a.items[a.sel]==='desk'?'nearlyMac 桌面':names[a.items[a.sel]])}</strong></div>`;
  $('#appSwitch')?.remove();document.body.insertAdjacentHTML('beforeend',html);
  rpc('switchBox',{switchHtml:html});
  clearTimeout(switchTimer);switchTimer=setTimeout(endSwitch,12000);
};
let quitting=false;
window.requestExit=async function(){
  if(quitting)return;
  const dirty=[...panes.values()].filter(r=>r.isDirty?.());
  if(dirty.length){
    const r=dirty[0];openApp(r.dataset.app);
    if(r.beforeClose?.()===false)return;
    if(r.isDirty?.()){toast('请先保存未完成的文稿');return;}
  }
  quitting=true;
  try{await Promise.race([restoreSpaces(),new Promise(resolve=>setTimeout(resolve,2400))]);}finally{rpc('quit');}
};
function startDesktop(){
  desktopReady=true;
  if(hostConfig.libraryError)toast(hostConfig.libraryError);
  installDockEvents();configureKeys();scanWindows();loadMacCatalog();
  sendBars(true);
  if(!hostConfig.windowed&&!hostConfig.edges)toast('独立菜单栏未能加载，已保留桌面内的程序坞');
  window.addEventListener('focus',()=>{scanWindows();scanTray();refresh();});
  setInterval(scanWindows,1250);
  setInterval(scanTray,8500);
}
