'use strict';
// Local only. No listener for the contents of other applications' notifications.
const noticeCenter = (() => {
  const sources = ['reminders','clock','safari','finder','mail','calendar','store'];
  const key = 'nearlymac-notices-1';
  const stored = read(key, []);
  let list = (Array.isArray(stored)?stored:[]).filter(row => row && sources.includes(row.app)
    && typeof row.text==='string' && Number.isFinite(row.time) && row.time>0 && row.time<=8640000000000000)
    .slice(0,64);
  let pending=false, rendered=null;
  let banner=null,bannerTimer=0,ticket=0;
  function hide(){
    if(!banner)return;
    const active=banner;
    banner=null;clearTimeout(bannerTimer);
    if(active.floating)rpc('switchBox',{notice:null}).catch(()=>{});
    else paintBanner(null);
  }
  function openSource(app){
    if(!sources.includes(app))return;
    if(app==='safari')return openApp('finder','downloads');
    return openApp(app,app==='clock'?'timer':undefined);
  }
  function action(v){
    if(!banner||banner.token!==v.token)return;
    if(v.id==='hold'){clearTimeout(bannerTimer);bannerTimer=setTimeout(hide,60000);return;}
    if(v.id==='resume'){clearTimeout(bannerTimer);bannerTimer=setTimeout(hide,2200);return;}
    const {row,floating}=banner;
    hide();
    if(v.id==='open'){
      row.read=true;update();
      if(floating)rpc('raise').catch(()=>{});
      return openSource(row.app);
    }
  }
  function show(row){
    hide();
    if(prefs.quiet||!popup.hidden||!overlay.hidden||topPane?.classList.contains('immersive'))return;
    const floating=document.body.classList.contains('floating-menu');
    const data={token:++ticket,title:titles[row.app],text:prefs.notificationPreview?row.text:'新通知',art:art(row.app)};
    banner={row,token:data.token,floating};
    if(floating)rpc('switchBox',{notice:data}).catch(()=>{});
    else paintBanner(data,action);
    bannerTimer=setTimeout(hide,5200);
  }
  const count = () => list.reduce((n,row)=> n + Number(!row.read), 0);
  function bell() {
    const n=count(), label='通知中心'+(n?'，'+n+' 条未读':'')+(prefs.quiet?'，已开启专注模式':'');
    return `<button data-s="notifications" class="nc-bell" title="${label}" aria-label="${label}" aria-haspopup="dialog">
      ${icon(prefs.quiet?'moon':'bell',17)}${n?`<sup>${n>9?'9+':n}</sup>`:''}</button>`;
  }
  function update() {
    // Unread state and persistence must also advance on a background desktop
    // where Chromium may pause animation frames. Batch changes in this turn.
    if(pending)return;
    pending=true;
    queueMicrotask(()=>{
      pending=false;
      save(key,list);
      if(typeof statusBar==='function')statusBar();
      if(rendered?.isConnected)rendered.redraw();
      else rendered=null;
    });
  }
  function push(app,text) {
    if(!sources.includes(app)||!String(text||'').trim())return;
    const visible=!!rendered?.isConnected;
    const row={app,text:String(text).slice(0,512),time:Date.now(),read:visible};
    list.unshift(row);
    list.length=Math.min(64,list.length);
    update();
    if(!visible)show(row);
  }
  function open(owner) {
    pop('<section role="dialog" aria-label="通知中心" class="nc-body"></section>',innerWidth,35,'notices',owner);
    const host=rendered=$('.nc-body',popup);
    const readCount=count();
    if(readCount){ for (const row of list)row.read=true;update(); }
    const icons=new Map();
    let displayed=[];
    const format = t=>{
      const d=new Date(t);
      const time=pad(d.getHours())+':'+pad(d.getMinutes());
      return (startOfDay(d)===startOfDay(new Date())?'':(d.getMonth()+1)+'月'+d.getDate()+'日 ')+time;
    };
    host.redraw=()=>{
      const scroll=$('.nc-list',host)?.scrollTop||0;
      displayed=list.slice();
      const groups=new Map();
      for(const row of list){
        if(!groups.has(row.app))groups.set(row.app,[]);
        groups.get(row.app).push(row);
      }
      host.innerHTML=`<header><strong>通知中心</strong>
        <button data-nc="quiet" class="nc-focus" aria-pressed="${!!prefs.quiet}" title="专注模式">${icon('moon',14)}${prefs.quiet?'专注模式已开启':'专注模式'}</button>
        ${list.length?'<button data-nc="clear" title="清除全部通知">全部清除</button>':''}</header>
        <div class="nc-list">${list.length?[...groups].map(([app,rows])=>{
          if(!icons.has(app))icons.set(app,art(app));
          return `<section><h4><i>${icons.get(app)}</i>${esc(titles[app])}<span>${rows.length}</span></h4>
          ${rows.map(row=>`<article>
            <button data-nc="open" data-nc-app="${app}"><span>${esc(row.text)}</span><time>${format(row.time)}</time></button>
            <button class="nc-remove" data-nc="remove" data-index="${list.indexOf(row)}" title="清除此通知" aria-label="清除此通知">${icon('close',13)}</button></article>`).join('')}</section>`;
        }).join(''):`<div class="nc-empty">${icon('bell',35)}<strong>没有新通知</strong><small>提醒事项、计时器和下载通知会显示在这里。</small></div>`}</div>
        <footer><button data-nc="windows">${icon('screen',15)} Windows 通知中心</button>
        <button data-nc="settings">${icon('controls',15)} 通知设置</button></footer>`;
      $('.nc-list',host).scrollTop=scroll;
    };
    host.redraw();
    host.onclick=e=>{
      const d=e.target.closest('button')?.dataset;
      if(!d)return;
      if(d.nc==='quiet')setPref('quiet',!prefs.quiet);
      else if(d.nc==='clear')list=[];
      else if(d.nc==='remove'){
        // The list can receive a new item before its buttons are refreshed.
        // Resolve the clicked row against the snapshot that produced this UI.
        const index=list.indexOf(displayed[Number(d.index)]);
        if(index<0)return;
        list.splice(index,1);
      }
      else if(d.nc==='settings')return openApp('settings','notifications');
      else if(d.nc==='windows'){dismiss();return systemOpen('actioncenter');}
      else if(d.nc==='open'){
        const app=d.ncApp;
        if(!sources.includes(app))return;
        return openSource(app);
      }else return;
      update();
    };
  }
  return {push,open,bell,count,hide,action};
})();
const notifyLocal=noticeCenter.push,showNotifications=noticeCenter.open,
  notificationBell=noticeCenter.bell,notificationUnread=noticeCenter.count;
