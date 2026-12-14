'use strict';
// The same shelf is used in the floating companion and in a windowed desktop.
// Only opaque tile islands are sent to the native hit-test region.
const Stage=(()=>{
  let shelf, timer, folded=false, disabled=false, report=()=>{}, signature='',foldOnLeave=false;
  let items=[];
  function layout(){
    // The companion WebView has its own clipping path and no WindowLayers.
    if(typeof WindowLayers!=='undefined')WindowLayers.sync();
    if(!shelf||disabled||!items.length){
      report({stageRects:[]});return;
    }
    const rects=[];
    if(folded){
      const r=shelf.getBoundingClientRect();
      rects.push({x:0,y:r.y,w:4,h:r.height});
    }else{
      for(const node of shelf.querySelectorAll('button')){
        const box=node.getBoundingClientRect(), image=node.querySelector('.st-page').getBoundingClientRect();
        rects.push({x:0,y:box.y-3,w:box.right+5,h:box.height+6,
          id:node.dataset.task||'',thumb:{x:image.x,y:image.y,w:image.width,h:image.height}});
      }
    }
    report({stageRects:rects});
  }
  function fold(on){
    clearTimeout(timer);
    if(folded===on)return;
    folded=on;
    shelf?.classList.toggle('st-folded',on);
    layout();
  }
  function show(visible){
    disabled=!visible;
    if(shelf)shelf.hidden=disabled||!items.length;
    layout();
  }
  function display(payload,send){
    report=send;
    items=payload.items;
    if(!shelf){
      shelf=document.createElement('aside');
      shelf.className='nm-stage';
      shelf.setAttribute('aria-label','台前调度');
      document.body.append(shelf);
      shelf.addEventListener('pointerenter',()=>fold(false));
      shelf.addEventListener('pointerleave',()=>{
        if(foldOnLeave)timer=setTimeout(()=>fold(true),440);
      });
      const choose=(e,menu)=>{
        const btn=e.target.closest('button');
        if(!btn)return;
        e.preventDefault();e.stopPropagation();
        send({action:'stage',id:btn.dataset.id,join:e.shiftKey,menu,x:e.clientX,y:e.clientY});
      };
      shelf.onclick=e=>choose(e,false);
      shelf.oncontextmenu=e=>choose(e,true);
      window.addEventListener('resize',()=>requestAnimationFrame(layout));
    }
    if(foldOnLeave!==payload.auto||shelf.hidden)folded=payload.auto;
    foldOnLeave=payload.auto;
    shelf.classList.toggle('st-folded',folded);
    shelf.hidden=disabled||!items.length;
    shelf.innerHTML=items.map((item,i)=>{
      const {id,task,icon,title,count,preview,ratio}=item;
      const tilt=(i-(items.length-1)/2)*-3.6;
      const label=title+(count>1?' · '+count+' 个窗口':'');
      return `<button type="button" class="st-cell ${task?'st-native':''}" data-id="${esc(id)}" data-task="${esc(task)}"
        title="${esc(label)}" aria-label="切换到${esc(label)}" style="--tilt:${tilt}deg;--st-ratio:${Math.max(.55,Math.min(ratio||1.42,2.4))}">
        <span class="st-fan">
          ${count>1?'<span class="st-back"></span>':''}
          <span class="st-page">${preview?`<img draggable="false" alt="" src="${preview}">`:`<span class="st-fallback"><b></b><small>${esc(title)}</small></span>`}</span>
        </span>
        <span class="st-icon">${icon}</span>${count>1?`<em>${count}</em>`:''}
      </button>`;
    }).join('');
    layout();
  }

  // Local groups never minimize or relocate another process. Workspace
  // ownership and explicit minimization continue to live in spaces.js.
  const groups=new Map(),previews=new Map(),capturing=new Set(),recent=new Map();
  let nextGroup=0,stamp=0,front='',lastActive='',pending=0,wasEnabled=false;
  const key=id=>groups.get(id)||id;
  function changed(){
    if(!pending)pending=requestAnimationFrame(()=>{pending=0;update();});
  }
  function sourceIcon(id){
    if(id.startsWith('task:')){
      const row=running.find(w=>'task:'+w.id===id);
      return row?art(row.group):appIcon('computer');
    }
    return art(id);
  }
  function capture(id,root){
    if(previews.has(id)||capturing.has(root)||currentDrag)return;
    previews.set(id,{root,url:''});
    if(!HTMLCanvasElement.prototype.requestPaint||root.getElementsByTagName('*').length>2400)return;
    // Keep an inactive application's thumbnail only in memory. An active
    // surface is sampled on the next change of foreground, never every frame.
    capturing.add(root);
    let canvas,finishTimer;
    const finish=()=>{
      clearTimeout(finishTimer);capturing.delete(root);canvas?.remove();
    };
    try{
      const width=root.offsetWidth,height=root.offsetHeight;
      if(!width||!height)return finish();
      const mirror=WindowMotion.copy(root,width,height);
      if(!mirror)return finish();
      canvas=document.createElement('canvas');
      canvas.setAttribute('content','drawable');
      canvas.setAttribute('aria-hidden','true');
      canvas.style.cssText='position:absolute;left:0;top:0;opacity:0;pointer-events:none';
      const ratio=Math.min(300/width,230/height);
      canvas.width=Math.round(width*ratio);canvas.height=Math.round(height*ratio);
      const ctx=canvas.getContext('2d');
      if(!ctx?.drawElementImage)return finish();
      const record=previews.get(id);
      canvas.addEventListener('paint',()=>{
        try{
          if(previews.get(id)!==record||!root.isConnected||!prefs.stageManager)return;
          ctx.drawElementImage(mirror.clone,0,0,canvas.width,canvas.height);
          record.url=canvas.toDataURL('image/webp',.81);
          changed();
        }catch{}finally{finish();}
      },{once:true});
      canvas.append(mirror.clone);
      document.getElementById('windows').append(canvas);
      mirror.restore();canvas.requestPaint();
      finishTimer=setTimeout(finish,420);
    }catch{finish();}
  }
  function sync(){
    if(!prefs.stageManager&&!wasEnabled)return;
    wasEnabled=!!prefs.stageManager;
    const local=topPane&&!topPane.hidden?topPane.dataset.app:'';
    const native=externalTitle&&running.find(w=>w.focus&&!w.minimized);
    const active=native?'task:'+native.id:local;
    if(active!==lastActive){
      if(active)recent.set(active,++stamp);
      lastActive=active;
    }
    front=local;
    for(const [id,root] of panes){
      const away=wasEnabled&&!!local&&!root.hidden&&key(id)!==key(local);
      const previous=root.classList.contains('stage-away');
      root.classList.toggle('stage-away',away);
      if(!away&&(!native||!wasEnabled))previews.delete(id);
      if(previous&&!away&&wasEnabled&&root===topPane&&!root.hidden&&!flights.has(root)&&allowFlight()){
        const {left,top,width,height}=root.getBoundingClientRect();
        const y=innerHeight/2-top-height/2;
        const animation=root.animate([{transform:`translate3d(${58-left-width/2}px,${y}px,0) scale(.23)`,opacity:.35},
          {transform:'none',opacity:1}],{duration:285,easing:'cubic-bezier(.17,.78,.22,1)'});
        const cancel=()=>animation.cancel();
        root.addEventListener('pointerdown',cancel,{once:true,capture:true});
        const done=()=>{
          root.removeEventListener('pointerdown',cancel,true);
          // A native child cannot follow a CSS transform. Position it only
          // after the stage transition has reached its final bounds.
          if(id==='safari')syncWeb();
        };
        animation.onfinish=done;animation.oncancel=done;
      }
    }
    for(const id of groups.keys())if(!panes.has(id))groups.delete(id);
    for(const id of previews.keys())if(!panes.has(id))previews.delete(id);
    if(!wasEnabled){groups.clear();previews.clear();recent.clear();lastActive='';}
    // Joining or leaving a group can change visibility without a focus change.
    WindowLayers.sync();
    changed();
  }
  function update(){
    if(currentDrag)return;
    const candidates=new Map(), nativeIds=new Set();
    if(prefs.stageManager&&overlay.hidden){
      const externalFront=externalTitle&&running.some(w=>w.focus&&!w.minimized);
      for(const [id,root] of panes){
        if(root.hidden||!onCurrentSpace(id)||(!externalFront&&key(id)===key(front)))continue;
        const k=key(id),order=recent.get(id)||0;
        const old=candidates.get(k),count=(old?.count||0)+1;
        if(!old||order>old.order){
          candidates.set(k,{id,root,count,title:titles[id],order,ratio:root.offsetWidth/Math.max(1,root.offsetHeight)});
        }else old.count=count;
      }
      if(prefs.stageWindows){
        for(const row of running){
          const id='task:'+row.id;
          nativeIds.add(id);
          if(row.primary===false||(externalTitle&&row.focus&&!row.minimized)||!onCurrentSpace(id))continue;
          candidates.set(id,{id,task:row.id,title:row.name||row.appName,count:1,
            ratio:row.ratio||1.55,order:recent.get(id)||0});
        }
      }
      for(const id of recent.keys()){
        if(!panes.has(id)&&!nativeIds.has(id))recent.delete(id);
      }
    }
    const rows=[...candidates.values()].sort((a,b)=>b.order-a.order)
      .slice(0,Math.min(4,Math.max(1,Math.floor((innerHeight-148)/89))));
    for(const row of rows)if(row.root)capture(row.id,row.root);
    const auto=!prefs.stageRecent;
    const token=[hostConfig.edges,prefs.shellBars,auto,prefs.iconStyle,
      ...rows.map(r=>[r.id,r.title,r.count,Math.round(r.ratio*100),previews.get(r.id)?.url.length||0])];
    const next=JSON.stringify(token);
    if(next===signature)return;
    signature=next;
    const state={auto,items:rows.map(({id,task,title,count,ratio})=>({
      id,task,title,count,ratio,preview:previews.get(id)?.url||'',icon:sourceIcon(id)
    }))};
    if(hostConfig.edges)rpc('switchBox',{stage:prefs.shellBars?state:{auto:false,items:[]}}).catch(()=>{signature='';});
    if(!hostConfig.edges||!prefs.shellBars)display(state,msg=>{if(msg.action)action(msg);});
    else if(shelf)display({items:[],auto:false},()=>{});
  }
  function join(id){
    if(!front||front===id||!panes.has(id)||!panes.has(front))return;
    const a=key(front),b=key(id),group='set-'+(++nextGroup);
    for(const k of panes.keys())if(key(k)===a||key(k)===b)groups.set(k,group);
    sync();
  }
  function leave(id){
    groups.delete(id);
    sync();
  }
  function grouped(id){return groups.has(id)&&[...panes.keys()].some(k=>k!==id&&key(k)===key(id));}
  async function action(v){
    if(!prefs.stageManager)return;
    const id=v.id;
    if(id.startsWith('task:')){
      if(!running.some(r=>'task:'+r.id===id))return;
      dismiss();closeOverlay();return openApp(id);
    }
    const root=panes.get(id);
    if(!root||root.hidden||!onCurrentSpace(id))return;
    if(hostConfig.edges&&prefs.shellBars)await rpc('raise');
    if(v.menu){
      const entries=[['切换到'+names[id],()=>openApp(id)]];
      if(front&&key(id)!==key(front))entries.push(['加入当前组',()=>{join(id);openApp(id);},'Shift']);
      if(grouped(id))entries.push(['从组中移出',()=>leave(id)]);
      entries.push('-',['最小化',()=>winAction(root,'min')],['关闭窗口',()=>winAction(root,'close')]);
      return menu(entries,v.x+5,v.y);
    }
    if(v.join)join(id);
    openApp(id);
  }
  function refresh(){signature='';sync();}
  return {sync,display,show,action,leave,grouped,refresh,layout};
})();
