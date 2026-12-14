'use strict';
// Group exact driver modes without synthesizing resolution / frequency pairs.
function displaySizes(modes) {
  const groups = new Map();
  for (const mode of modes) {
    const id = mode.width+'x'+mode.height;
    if (!groups.has(id)) groups.set(id,{width:mode.width,height:mode.height,modes:[]});
    const rates = groups.get(id).modes;
    if (!rates.some(m=>m.hz===mode.hz)) rates.push(mode);
  }
  for (const size of groups.values()) size.modes.sort((a,b)=>a.hz-b.hz);
  return [...groups.values()].sort((a,b)=>a.width*a.height-b.width*b.height || a.width-b.width);
}

function displayShortlist(sizes,current,chosen,limit=5) {
  if (sizes.length<=limit) return sizes;
  const ratio = current.width/current.height;
  const sameAspect = sizes.filter(s=>Math.abs(s.width/s.height/ratio-1)<.035);
  const preferred = new Set([current,chosen,sameAspect.at(-1)]);
  const common = [1080,720,1440,900,2160,768,1200,1600];
  const rank = s=>{
    const i=common.indexOf(Math.min(s.width,s.height));
    return i===-1 ? common.length : i;
  };
  for (const s of [...sameAspect.sort((a,b)=>rank(a)-rank(b)),...sizes.slice().reverse()]) {
    if (preferred.size>=limit) break;
    preferred.add(s);
  }
  return sizes.filter(s=>preferred.has(s));
}

// Illustrate the relative workspace size using one desktop at different scales.
function resolutionPreview(index,count) {
  const scale = 1-.39*index/Math.max(1,count-1);
  return `<svg class="modeScreen" aria-hidden="true" viewBox="0 0 112 77">
    <path d="M47 58h18l2 13H45z" fill="#96999f"/><path d="M46 64h20l1 7H45z" fill="#c6c8cf"/>
    <rect x="36" y="71" width="40" height="3" rx="1.5" fill="#a0a4af"/>
    <rect x="3" y="3" width="106" height="60" rx="5.5" fill="#22252c"/>
    <rect x="6" y="6" width="100" height="54" rx="3" fill="#96dfff"/>
    <path d="M6 22Q29 36 58 16T106 12V56Q106 60 102 60H10Q6 60 6 56Z" fill="#498bf5"/>
    <path d="M6 46C34 31 51 59 106 21V56Q106 60 102 60H10Q6 60 6 56Z" fill="#3856bf"/>
    <path d="M39 60Q59 40 77 44T106 36V56Q106 60 102 60Z" fill="#9388ed"/>
    <rect x="8" y="6" width="96" height="3" rx="1.4" fill="white" opacity=".55"/>
    <g transform="translate(56 32) scale(${scale})">
      <rect x="-32" y="-18" width="64" height="40" rx="4" fill="#173167" opacity=".25"/>
      <rect x="-32" y="-20" width="64" height="40" rx="4" fill="#fff"/>
      <path d="M-32 -11H32" stroke="#dedee3"/>
      <circle cx="-27" cy="-15.5" r="1.8" fill="#ff655d"/><circle cx="-21" cy="-15.5" r="1.8" fill="#ffc143"/>
      <circle cx="-15" cy="-15.5" r="1.8" fill="#42cd61"/>
      <text x="0" y="12" font-family="Segoe UI" text-anchor="middle" font-weight="500" font-size="24" fill="#32343c">Aa</text>
      <rect x="-24" y="${22/scale}" width="48" height="4" rx="2" fill="white" opacity=".68"/>
    </g>
  </svg>`;
}

function smootherMode(current,modes) {
  if(!(current.hz>1&&current.hz<48))return;
  const choices=modes.filter(m=>m.width===current.width&&m.height===current.height&&m.hz>=48);
  return choices.find(m=>m.hz===60)||choices.find(m=>m.hz===59)||
    choices.sort((a,b)=>Math.abs(a.hz-60)-Math.abs(b.hz-60))[0];
}

function measureDesktopFrames(button,result) {
  button.disabled=true;
  result.textContent='正在测量窗口刷新间隔…';
  const samples=[];
  let prev=0;
  const started=performance.now();
  function sample(t){
    if(!button.isConnected)return;
    if(document.hidden||button.closest('.win')?.matches('[hidden],.stage-away')){
      result.textContent='请保持显示器设置窗口可见，再试一次。';button.disabled=false;return;
    }
    if(prev&&t>prev)samples.push(t-prev);
    prev=t;
    if(samples.length<50&&performance.now()-started<2600){requestAnimationFrame(sample);return;}
    button.disabled=false;
    if(samples.length<5){result.textContent='样本不足，请重新测量。';return;}
    samples.sort((a,b)=>a-b);
    const median=samples[Math.floor(samples.length/2)];
    result.textContent='约 '+Math.round(1000/median)+' 帧/秒 · 帧间隔中位数 '+median.toFixed(1)+' 毫秒。测量的是当前窗口，结果会受节能模式和远程连接影响。';
  }
  requestAnimationFrame(sample);
}
function mountDisplay(container){
  // Keep the sliders mounted even while the monitor mode driver is busy.
  // Replacing a range input mid-gesture can lose the final pointer event.
  container.innerHTML='<div data-display-picker><p>正在读取显示器信息…</p></div>'+
    '<div class="setGroup" data-brightness></div><div data-display-tools></div>';
  let selected='', data, ticker=0, busy=false;
  const hz=n=>n<=1?'默认':n+' Hz';
  const resolution=m=>m.width+' × '+m.height;
  const get=selector=>$(selector,container);
  const picker=get('[data-display-picker]'), tools=get('[data-display-tools]');
  mountBrightness(get('[data-brightness]'));
  function reload(){
    lights.hardware.refresh();
    lights.software.refresh();
    load();
  }
  async function load(action='list',payload={}){
    if(busy||!container.isConnected)return;
    busy=true;
    clearInterval(ticker);
    for(const n of $$('[data-display-picker] button, [data-display-tools] button',container))n.disabled=true;
    try{
      data=await rpc('display.'+action,payload);
      if(!container.isConnected)return;
      if(action==='keep'&&!data.pending)toast('已保留显示设置');
      render();
    }catch(error){
      if(!container.isConnected)return;
      if(action!=='list'){
        toast(error);busy=false;return await load();
      }
      tools.replaceChildren();
      picker.innerHTML=`<div class="setGroup"><div class="setRow">${esc(error.message)}<button data-reload>重试</button></div></div>`;
      get('[data-reload]').onclick=reload;
    }finally{busy=false;}
  }
  function render(){
    clearInterval(ticker);
    const {displays,pending}=data;
    const owner=displays.find(d=>d.id===(pending?.id||selected))||displays.find(d=>d.primary)||displays[0];
    if(!owner){
      tools.replaceChildren();
      picker.innerHTML='<p>没有可用的显示设备。</p><button class="refreshDisplays" data-reload>重新检测显示器</button>';
      get('[data-reload]').onclick=reload;return;
    }
    selected=owner.id;
    const current=owner.current, sizes=displaySizes(owner.modes);
    const active=sizes.find(s=>resolution(s)===resolution(current));
    if(!active)throw Error('无法匹配当前显示模式，请重新检测显示器。');
    let choice=active, mode=active.modes.find(m=>m.hz===current.hz), wantedHz=current.hz, expanded=false;
    const disabled=pending?'disabled':'';
    const higher=!pending&&smootherMode(current,owner.modes);
    picker.innerHTML=`
      ${pending?`<div class="displayConfirm" role="alert"><strong>要保留这些显示设置吗？</strong>
        <span data-count></span><div><button data-revert>恢复原设置</button>
        <button class="primary" data-keep ${pending.error?'disabled':''}>保留更改</button></div></div>`:''}
      <div class="monitorGrid" role="group" aria-label="显示器">${displays.map((d,i)=>`<button data-monitor="${i}" aria-pressed="${d===owner}" ${disabled}>
        <div style="aspect-ratio:${d.current.width}/${d.current.height};background-image:${esc(wallCSS(prefs.wall,true))}"><span>${i+1}</span></div>
        <strong>${esc(d.name || '显示器 '+(i+1))}</strong><small>${d.primary?'主显示器 · ':''}${resolution(d.current)}</small></button>`).join('')}</div>
      ${higher?`<div class="displayLowRate" role="note">${icon('info',17)}<div>
        <strong>当前刷新率为 ${hz(current.hz)}</strong>
        <small>窗口移动时可能不够流畅。可在相同分辨率下试用更高刷新率，15 秒内未确认会自动还原。</small></div>
        <button data-raise-hz>试用 ${hz(higher.hz)}</button></div>`:''}
      <div class="setGroup displayModes">
        <div class="modeHeading"><strong>分辨率</strong><button data-all aria-expanded="false">显示所有分辨率</button></div>
        <div data-sizes role="group" aria-label="分辨率"></div>
        <div class="modeScale"><span>较大文字</span><span>更多空间</span></div>
        <div class="modeRefresh"><strong>刷新率</strong><div data-rates role="group" aria-label="刷新率"></div></div>
        <div class="modeApply"><div aria-live="polite">
          <span>当前　${resolution(current)} · ${hz(current.hz)}</span>
          <strong data-selection></strong>
        </div><button class="primary" data-apply disabled>试用 15 秒</button></div>
      </div>
      <p>仅列出该显示器支持的组合。更改会影响 Windows 桌面。15 秒内没有确认，nearlyMac 会尝试恢复原来的显示模式。</p>`;
    tools.innerHTML=`
      <div class="setGroup"><div class="setRow measureFrame">
        <div>桌面刷新检测<small data-measured aria-live="polite">测量 nearlyMac 当前窗口的实际刷新间隔。</small></div>
        <button data-measure ${disabled}>开始测量</button></div></div>
      <button class="refreshDisplays" data-reload>${icon('refresh',14)} 重新检测显示器</button>`;
    const all=get('[data-all]'), options=get('[data-sizes]'), rates=get('[data-rates]'), apply=get('[data-apply]');
    function update(){
      for(const b of $$('[data-size]',options)) b.setAttribute('aria-pressed',String(sizes[+b.dataset.size]===choice));
      for(const b of $$('[data-hz]',rates)) b.setAttribute('aria-pressed',String(choice.modes[+b.dataset.hz]===mode));
      const changed=mode && (choice!==active || mode.hz!==current.hz);
      get('[data-selection]').textContent=changed?'已选　'+resolution(mode)+' · '+hz(mode.hz):'';
      apply.disabled=!!pending||!changed;
    }
    function renderRates(){
      rates.innerHTML=choice.modes.map((m,i)=>`<button data-hz="${i}" ${disabled}>${hz(m.hz)}</button>`).join('');
      for(const b of $$('[data-hz]',rates))b.onclick=()=>{
        if(busy||pending)return;
        mode=choice.modes[+b.dataset.hz];wantedHz=mode.hz;update();
      };
      update();
    }
    function renderSizes(){
      all.textContent=expanded?'显示常用分辨率':'显示所有分辨率';
      all.setAttribute('aria-expanded',String(expanded));
      const visible=expanded?sizes.slice().reverse():displayShortlist(sizes,active,choice,container.clientWidth<476?3:5);
      options.className=expanded?'modeList':'modeCards';
      get('.modeScale').hidden=expanded||visible.length<2;
      options.innerHTML=visible.map((s,i)=>`<button data-size="${sizes.indexOf(s)}" ${disabled} aria-pressed="${s===choice}">
        ${expanded?'':resolutionPreview(i,visible.length)}
        <span>${resolution(s)}</span>
        ${s===active?'<small>当前</small>':''}
        <i>${icon('check',13)}</i>
      </button>`).join('');
      for(const b of $$('[data-size]',options)) b.onclick=()=>{
        if(busy||pending)return;
        const size=sizes[+b.dataset.size];
        if(size===choice)return;
        choice=size;
        const at=rate=>choice.modes.find(m=>m.hz===rate);
        mode=at(wantedHz)||at(current.hz)||at(60)||choice.modes.at(-1);
        renderRates();
      };
      const target=$('[aria-pressed=true]',options);
      if(expanded&&target)options.scrollTop=target.offsetTop-(options.clientHeight-target.offsetHeight)/2;
    }
    all.onclick=()=>{expanded=!expanded;renderSizes();};
    renderSizes();renderRates();
    get('[data-measure]').onclick=()=>measureDesktopFrames(get('[data-measure]'),get('[data-measured]'));
    if(higher)get('[data-raise-hz]').onclick=()=>{
      if(!busy&&!pending&&owner.modes.includes(higher))
        load('preview',{id:owner.id,width:current.width,height:current.height,hz:higher.hz});
    };
    // Merely changing the selection never edits the Windows desktop.
    apply.onclick=()=>{
      if(!busy&&!pending&&!apply.disabled&&owner.modes.includes(mode))
        load('preview',{id:owner.id,width:mode.width,height:mode.height,hz:mode.hz});
    };
    get('[data-reload]').onclick=reload;
    for(const b of $$('[data-monitor]',container))b.onclick=()=>{
      if(pending||busy)return;
      const id=displays[+b.dataset.monitor].id;
      if(id!==selected){selected=id;render();}
    };
    if(pending){
      get('[data-keep]').onclick=()=>load('keep',{token:pending.token});
      get('[data-revert]').onclick=()=>load('revert',{token:pending.token});
      const deadline=performance.now()+pending.seconds*1000;
      const count=()=>{
        if(!container.isConnected){clearInterval(ticker);return;}
        const left=Math.max(0,Math.ceil((deadline-performance.now())/1000));
        get('[data-count]').textContent=pending.error||left+' 秒后自动恢复';
        if(!left&&!pending.error&&!busy){clearInterval(ticker);setTimeout(()=>load(),350);}
      };
      ticker=setInterval(count,250);count();
      if(pending.error)clearInterval(ticker);
    }
  }
  load();
}
async function mountStorage(container){
  try{
    const {entries}=await rpc('finder.list',{path:'computer'});
    const gb=n=>(n/1073741824).toFixed(1)+' GB';
    container.innerHTML=entries.filter(d=>d.size).map((d,i)=>`<div class="setGroup">
      <button data-drive="${esc(d.path)}" class="setRow"><span>${esc(d.name)}<small>${gb(d.free)} 可用，共 ${gb(d.size)}</small></span>${icon('right',15)}</button>
      <progress max="${d.size}" value="${d.size-d.free}"></progress></div>`).join('') || '<p>没有可用的本地卷。</p>';
    container.onclick=e=>{const b=e.target.closest('[data-drive]');if(b)openApp('finder',b.dataset.drive);};
  }catch(e){container.textContent=e.message;}
}
async function openDownloads(){
  const anchor=$('#dock [data-id=download]'),r=anchor.getBoundingClientRect();
  try{
    const d=await rpc('finder.list',{path:'downloads'});
    const list=d.entries.sort((a,b)=>b.modified-a.modified).slice(0,10);
    const html='<h3>下载</h3>'+(list.map((f,i)=>`<button data-download="${i}">${appIcon(f.dir?'folder':'file')}<span>${esc(f.name)}</span></button>`).join('')||'<p>下载文件夹为空</p>')+
      '<hr><button data-folder>'+appIcon('folder')+'在访达中打开</button>';
    pop(html,r.x-129,31,'stack',anchor);
    popup.style.top=Math.max(34,r.top-popup.offsetHeight-25)+'px';
    popup.onclick=e=>{
      const b=e.target.closest('button');if(!b)return;
      dismiss();
      if('folder' in b.dataset)return openApp('finder','downloads');
      const f=list[+b.dataset.download],path=d.path+'\\'+f.name;
      if(f.dir)return openApp('finder',path);
      rpc('finder.open',{path}).catch(toast);
    };
  }catch(err){toast(err);}
}

// One independent queue per device, shared by Settings and Control Center.
// Coalesce intermediate writes without losing the last drag on popup close.
function brightnessChannel(action, delay, paint) {
  let level=null, status='检测中', detail='', pending=null, busy=false, timer=0;
  const render=()=>paint({level,status,detail,busy});
  async function run(value){
    busy=true;
    const write=value!==null;
    if(!write){status='检测中';detail='';render();}
    try{
      const result=await rpc(action+(write?'.set':'.get'),write?{level:value}:{});
      if(!Number.isFinite(result.level)||result.level<0||result.level>100)throw Error('没有可用的亮度读数');
      if(pending===null)level=result.level;
      status=result.failed?'部分可用':result.devices>1?result.devices+' 台':'';
      detail=result.failed?'有 '+result.failed+' 台显示器无法调节':'';
      if(result.failed&&write&&pending===null)toast(detail);
    }catch(err){
      if(pending===null){
        level=null;
        status=write?'调节失败':'不可用';
        detail=String(err.message||err);
        if(write)toast(detail);
      }
    }finally{
      busy=false;
      render();
      if(!timer&&pending!==null)flush();
    }
  }
  function flush(){
    timer=0;
    if(busy||pending===null)return;
    const value=pending;
    pending=null;
    run(value);
  }
  return {
    refresh(){
      render();
      if(!busy&&pending===null)run(null);
    },
    set(value){
      if(level===null||!Number.isInteger(value)||value<0||value>100)return;
      pending=level=value;
      render();
      if(action==='brightness'){clearTimeout(timer);timer=0;}
      if(!timer)timer=setTimeout(flush,delay);
    }
  };
}
function paintBrightness(kind,{level,status,detail,busy}){
  for(const row of $$('[data-light="'+kind+'"]')){
    const input=$('input',row), retry=$('button',row);
    input.disabled=level===null;
    input.value=level??0;
    $('output',row).textContent=level===null?status:[status,level+'%'].filter(Boolean).join(' · ');
    retry.disabled=busy;
    retry.hidden=level!==null&&!detail;
    row.title=detail||row.dataset.hint;
  }
}
const lights={
  hardware:brightnessChannel('brightness',120,state=>paintBrightness('hardware',state)),
  software:brightnessChannel('dim',16,state=>paintBrightness('software',state)),
};
function mountBrightness(container){
  const row=(kind,glyph,title,hint)=>`
    <div class="lightRow" data-light="${kind}" data-hint="${hint}">
      <div class="lightHeading">${icon(glyph,16)}<strong>${title}</strong>
        <output aria-live="polite">检测中</output>
        <button type="button" aria-label="重新检测${title}" title="重新检测${title}" hidden>${icon('refresh',14)}</button>
      </div>
      <input type="range" min="0" max="100" disabled aria-label="${title}" aria-description="${hint}">
      <small>${hint}</small>
    </div>`;
  container.innerHTML=row('hardware','sun','硬件调光','同步调整支持调光的显示器，退出后保留。')+
    row('software','screen','软件调光','叠加到整个桌面，调至 100% 或退出即可关闭。');
  for(const el of $$('[data-light]',container)){
    const channel=lights[el.dataset.light];
    $('button',el).onclick=()=>channel.refresh();
    $('input',el).oninput=e=>{if(e.isTrusted)channel.set(+e.target.value);};
    channel.refresh();
  }
}
window.askImport=({id,name,count})=>{
  dismiss();closeOverlay();
  const heading=count===1?'将“'+name+'”复制到桌面？':'将 '+count+' 个项目复制到桌面？';
  pop(`<h3>${esc(heading)}</h3><p>仅复制到 nearlyMacfile\\Desktop，保留原件。同名文件自动编号。</p>
    <div><button data-back>取消</button><button data-copy>复制到桌面</button></div>`,
    (innerWidth-360)/2,Math.max(52,innerHeight/2-110),'dropPrompt');
  popup.onclick=async e=>{
    if(!e.target.closest('button'))return;
    dismiss();if(!e.target.closest('[data-copy]'))return;
    toast('正在复制到桌面…');
    try{
      const data=await rpc('desktop.import',{id});
      if(!prefs.icons)setPref('icons',true);
      document.dispatchEvent(new Event('refresh-desktop'));
      toast(data.failed?'已复制 '+data.files+' 个文件。'+(data.errors?.[0]||'部分项目未能复制'):'已复制 '+data.copied+' 个项目到桌面');
    }catch(error){toast(error);}
  };
};
