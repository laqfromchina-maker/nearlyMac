'use strict';
const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => Array.from(root.querySelectorAll(s));
function esc(text) {
  return String(text ?? '').replace(
    /[<>"'&]/g,
    (c) => ({ '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '&': '&amp;' })[c],
  );
}
let seq = 0,
  toastTid;
const waiting = new Map();
function rpc(action, data = {}) {
  return new Promise((ok, fail) => {
    const id = ++seq;
    waiting.set(id, { ok, fail });
    window.ipc.postMessage(JSON.stringify([id, action, data]));
  });
}
window.reply = (id, ok, result) => {
  const w = waiting.get(id);
  if (!w) return;
  waiting.delete(id);
  if (ok) w.ok(result);
  else w.fail(new Error(result));
};
function toast(text) {
  const box = $('#toast');
  box.textContent = String(text?.message || text);
  box.hidden = false;
  clearTimeout(toastTid);
  toastTid = setTimeout(() => (box.hidden = true), 3200);
}
// Shared by the desktop and its clipped companion. Only first-party vector
// artwork is markup. The app title and the complete notice are plain text.
function paintBanner(data,dispatch) {
  $('#nc-banner')?.remove();
  if(!data)return null;
  const host=document.createElement('section');
  host.id='nc-banner';
  host.setAttribute('role','status');
  host.innerHTML='<button data-nb="open"><i></i><div><header><strong></strong><time>现在</time></header><span></span></div></button>'+
    '<button data-nb="close" aria-label="关闭横幅">'+icon('close',13)+'</button>';
  $('i',host).innerHTML=data.art;
  $('strong',host).textContent=data.title;
  $('span',host).textContent=data.text;
  const send=id=>dispatch({action:'banner',id,token:data.token});
  host.onclick=e=>{
    e.stopPropagation();
    const b=e.target.closest('button');
    if(b)send(b.dataset.nb);
  };
  host.onpointerenter=()=>send('hold');
  host.onpointerleave=()=>send('resume');
  host.onfocusin=()=>send('hold');
  host.onfocusout=()=>send('resume');
  host.onkeydown=e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();send('close');}
  };
  document.body.append(host);
  return host;
}
window.addEventListener('unhandledrejection', (e) => toast(e.reason));
const paths = {
  close: 'M6 6l12 12M18 6L6 18',
  bell: 'M6 9a6 6 0 0 1 12 0c0 3.8 1.5 5.2 2.2 6.5a1.2 1.2 0 0 1-1 1.9H4.8a1.2 1.2 0 0 1-1-1.9C4.5 14.2 6 12.8 6 9ZM9.7 20a2.6 2.6 0 0 0 4.6 0M12 2v1',
  search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5.5 5.5',
  wifi: 'M2 8a16 16 0 0 1 20 0M5.5 12a11 11 0 0 1 13 0M9 16a5 5 0 0 1 6 0M12 19h0',
  off: 'M3 3l18 18M2 8a16 16 0 0 1 3-2m4.5-1.6A16 16 0 0 1 22 8M5.5 12a10 10 0 0 1 4-2m5.5 0 3.5 2M9 16a5 5 0 0 1 6 0M12 19h0',
  sound: 'M3 9h4l5-4v14l-5-4H3zM15 8a6 6 0 0 1 0 8M18 5a10 10 0 0 1 0 14',
  muted: 'M3 9h4l5-4v14l-5-4H3zM16 10l5 5m0-5-5 5',
  bluetooth: 'M6 6l12 12-6 4V2l6 4L6 18',
  moon: 'M20 14A9 9 0 0 1 10 3a9.3 9.3 0 1 0 10 11Z',
  sun: 'M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1',
  screen: 'M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2Zm8 14v3m-4 0h8',
  check: 'M5 12l5 5 10-11',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  x: 'M6 6l12 12M6 18 18 6',
  plus: 'M4 12h16M12 4v16',
  refresh: 'M19 11a7.5 7.5 0 1 0-.8 5m-4-6h5V5',
  tabs: 'M8 16V4q0-1 1-1h11q1 0 1 1v11q0 1-1 1zM16 16v4q0 1-1 1H4q-1 0-1-1V9q0-1 1-1h4',
  home: 'M2 11l10-8 10 8M5 10v10h5v-6h4v6h5V10',
  more: 'M5 12h.2M12 12h.2M19 12h.2',
  share: 'M8 9H5v12h14V9h-3M12 15V2m-4 4 4-4 4 4',
  star: 'm12 2 3.2 6.5 7.2 1-5.2 5.1 1.2 7.1L12 18.3l-6.4 3.4 1.2-7.1-5.2-5.1 7.2-1Z',
  lock: 'M6 10h12v10H6ZM8 10V7a4 4 0 0 1 8 0v3',
  time: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 6v6l4 2',
  layers: 'm2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  globe: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM3 12h18M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z',
  window: 'M3 4h18v16H3ZM3 9h18M6 6.5h.3M9 6.5h.3',
  edit: 'M13 4H4v16h16V11M10 15l1-4L20 2l2 2-9 10z',
  dock: 'M3 5h18v14H3ZM6 15h.5m3.5 0h.5m3.5 0h.5m3.5 0h.5',
  picture: 'M3 4h18v16H3zM3 17l6-6 4 4 2-2 6 5M17 8h.1',
  controls:
    'M2 7h3m5 0h12M2 17h12m5 0h3M10 7a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0ZM19 17a2.5 2.5 0 1 0-5 0 2.5 2.5 0 0 0 5 0Z',
  info: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v6M12 7v.5',
  key: 'M2 5h20v14H2zM6 9h.1M10 9h.1M14 9h.1M18 9h.1M8 15h8',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
};
function icon(name, size = 18) {
  const inner =
    name === 'apple'
      ? '<path stroke="none" fill="currentColor" d="M2 7.5C7 1 11 5.3 14.8 6.7Q19 8.4 22 5V9C17 14 12 9.5 9 8.6Q5 7.5 2 11.4ZM2 14.6C6 10.1 10 12.5 14 14Q18 15.6 22 12V16.2Q17.8 20 12.7 17.8C7.2 15.4 5.6 15.8 2 19Z"/>'
      : name === 'center'
        ? '<g fill="currentColor" stroke="none"><path fill-rule="evenodd" d="M6 2h12a4.5 4.5 0 0 1 0 9H6a4.5 4.5 0 0 1 0-9M6 4a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5M6 13h12a4.5 4.5 0 0 1 0 9H6a4.5 4.5 0 0 1 0-9M18 15a2.5 2.5 0 1 0 0 5 2.5 2.5 0 1 0 0-5"/></g>'
        : `<path d="${paths[name] || paths.info}"/>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === 'wifi' ? 2.8 : 1.9}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
}
function traffic() {
  return '<div class="traffic"><button data-win="close" title="关闭"></button><button data-win="min" title="最小化"></button><button data-win="zoom" title="进入或退出全屏 · Alt 点按缩放"></button></div>';
}
const defaults = {
  macPointer:true,shakePointer:true,
  theme: 'light', glassStrength:65,hideTaskbar:true,pauseAnimations:true,pairedWall:false,quiet:false,followTransparency:false,
  accent: '#007aff',
  wall: 'islands',
  scale: 58,
  grow: true,
  autoHide: false,
  widgets: true,
  icons: true,
  seconds: false,
  clock24: true,
  reduce: false,
  followMotion:false,
  opaque: false,
  styleWindows: false,
  dim: 0,
  extras: [],
  hide: [],
  order: [], showRunning: true, shellBars:true, indicators:true, growAmount:46,
  dockOpacity:31,iconStyle:'vector',launchCols:7,
  trayIcons:true,trayCount:6,dateVisible:true,statusSound:true,statusNetwork:true,statusNotifications:true,
  notificationPreview:true,stageManager:false,stageRecent:true,stageWindows:true,windowsMotion:true,
  hotDesktop:true,hotSwitch:true,widgetClock:true,widgetMonth:true,widgetWeather:true,
  widgetReminders:false,widgetSticky:false,widgetSize:156,desktopSize:66,singleClick:false,
  showHidden:false,finderList:false,
};
const read = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};
function save(key, v) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
    return true;
  } catch {
    toast('本地存储空间不足，未能保存');
    return false;
  }
}
const prefs = { ...defaults, ...read('preferences', {}) };
// Restore an available scene for profiles saved by a pre-public build.
if(!Object.hasOwn(wallpaperNames,prefs.wall)&&!Object.hasOwn(guangyuNames,prefs.wall)&&!['coast','wave','mist','dusk','custom'].includes(prefs.wall)){
  prefs.wall=defaults.wall;
}
const motionPreference=matchMedia('(prefers-reduced-motion: reduce)');
// Our temporary Windows setting also changes the WebView media query. Keep
// honoring the user's original accessibility choice while we own that change.
let motionBeforePause;
const systemReducedMotion=()=>motionBeforePause??motionPreference.matches;
const reducedMotion=()=>prefs.reduce||!!(prefs.followMotion&&systemReducedMotion());
if(!prefs.revision||prefs.revision<2){
  // v1 serialized the old, disabled-by-default five-window option with every change.
  prefs.showRunning=true; prefs.revision=2; save('preferences',prefs);
}
if(prefs.revision<3){
  if(prefs.iconStyle==='mac')prefs.iconStyle='vector';
  prefs.revision=3;save('preferences',prefs);
}
if(prefs.revision<4){
  // Earlier builds serialized hideTaskbar:false even on an untouched profile.
  prefs.hideTaskbar=true;
  prefs.revision=4;save('preferences',prefs);
}
let statusInfo = { online: navigator.onLine, user: '', battery: null, build: 0 },
  hostConfig = { startup: false },
  volume = { level: 0, mute: false },
  external = [],
  running = [],
  indexReady = false;
const builtin = {
  finder: '访达',
  activity:'活动监视器',diskutility:'磁盘工具',
  spaces:'调度中心',
  launchpad: '启动台',
  safari: 'Safari 浏览器',
  messages: '信息',
  mail: '邮件',
  maps: '地图',
  photos: '照片',
  calendar: '日历',
  notes: '备忘录',
  music: '音乐',
  store: 'App Store',
  settings: '系统设置',
  weather:'天气', reminders:'提醒事项',stickies:'便笺',text:'文本编辑',contacts:'通讯录',
  terminal: '终端 · PowerShell 7',
  macapps:'Mac 应用资料库',
  calculator: '计算器',
  clock: '时钟',
  camera: '相机',
  paint: '画图',
  explorer: '文件资源管理器',
  download: '下载',
  trash: '废纸篓',
};
const names = { ...builtin };
const titles = { ...names, safari: 'Safari' };
const systemOpen = (id) => rpc('open', { id }).catch(toast);
const pad = (n) => String(n).padStart(2, '0');
const days = '日一二三四五六';
function clockText(d) {
  return (
    (prefs.clock24 ? '' : d.getHours() >= 12 ? '下午 ' : '上午 ') +
    pad(prefs.clock24 ? d.getHours() : d.getHours() % 12 || 12) +
    ':' +
    pad(d.getMinutes()) +
    (prefs.seconds ? ':' + pad(d.getSeconds()) : '')
  );
}
function monthGrid(d, large = false) {
  const y = d.getFullYear(),
    m = d.getMonth(),
    n = new Date(),
    start = new Date(y, m, 1).getDay();
  let grid = Array.from(days, (c) => `<b>${c}</b>`).join('');
  for (let i = 1 - start; i <= 42 - start; i++) {
    const cur = new Date(y, m, i),
      today = cur.toDateString() === n.toDateString();
    grid += `<span class="${today ? 'today' : cur.getMonth() !== m ? 'other' : ''}">${cur.getMonth() === m || large ? cur.getDate() : ''}</span>`;
  }
  return `<div class="monthGrid">${grid}</div>`;
}


let tipFrame=0;
function hideDockTip(){
  cancelAnimationFrame(tipFrame);
  $('#dockTip')?.remove();
}
// The floating and embedded Docks share CSS coordinates. Read the actual
// magnified tile before the click changes its position or the running list.
function dockTarget(tile){
  const r=tile?.getBoundingClientRect();
  if(!(r?.width>0&&r.height>0))return null;
  return {x:r.left+r.width/2,y:Math.min(innerHeight-2,r.top+r.height/2),size:Math.min(r.width,r.height)};
}
function wallCSS(name,thumb=false){
  if(Object.hasOwn(guangyuNames,name))return 'url("/wall/'+name+(thumb?'.jpg':'.png')+'")';
  if(Object.hasOwn(wallpaperNames,name)){
    if(!thumb&&prefs.pairedWall)name=pairedWallpaper(name,document.body.classList.contains('dark'));
    return 'url("/wall/'+name+'.svg")';
  }
  return 'var(--'+(['coast','dusk','mist','wave','custom'].includes(name)?name:'coast')+',var(--coast))';
}
function magnifyDock(dock,x,prefs,size){
  const buttons=$$('.dockItem:not([hidden])',dock);
  if(!buttons.length)return hideDockTip();
  const left=dock.getBoundingClientRect().left;
  const items=buttons.map(b=>({center:left+b.offsetLeft+b.offsetWidth/2,b}));
  const amount=prefs.grow&&!prefs.reduce?prefs.growAmount/100:0;
  const geometry=dockPositions(items.map(i=>i.center),x,size,amount,innerWidth);
  const expansion=dockExpansion(geometry,size);
  // Keep the unzoomed centres stationary. The housing grows asymmetrically
  // from its two outside edges while icons expand around the pointer.
  for(const [side,value] of Object.entries(expansion))dock.style.setProperty('--lens-'+side,value+'px');
  let index=0;
  for(const child of dock.children){
    if(child.hidden)continue;
    if(child.classList.contains('dockItem'))index++;
    else if(index>0){
      const g=geometry[index-1];
      child.style.transform='translateX('+(g.shift+g.gain*size/2)+'px)';
    }
  }
  for(const [i,{b}] of items.entries()){
    const {shift,gain}=geometry[i];
    b.style.transform='translateX('+shift+'px)';
    b.firstElementChild.style.transform='scale('+(1+gain)+')';
    b.style.setProperty('--raise',gain*size+'px');
    b.style.zIndex=String(1+Math.round(gain*100));
  }
  cancelAnimationFrame(tipFrame);
  if(x<0)return hideDockTip();
  const until=performance.now()+185;
  const update=()=>{
    const hovered=$('.dockItem:hover:not([hidden])',dock);
    if(!hovered||!dock.isConnected)return hideDockTip();
    const box=hovered.firstElementChild.getBoundingClientRect();
    let tip=$('#dockTip');
    if(!tip){tip=document.createElement('div');tip.id='dockTip';tip.setAttribute('aria-hidden','true'); document.body.append(tip);}
    const label=hovered.getAttribute('aria-label');
    if(tip.textContent!==label)tip.textContent=label;
    tip.style.left=Math.max(9,Math.min(innerWidth-tip.offsetWidth-9,box.left+box.width/2-tip.offsetWidth/2))+'px';
    tip.style.top=Math.floor(Math.max(8,box.top-13-tip.offsetHeight))+'px';
    if(performance.now()<until)tipFrame=requestAnimationFrame(update);
  };
  tipFrame=requestAnimationFrame(update);
}
