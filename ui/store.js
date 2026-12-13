'use strict';
(() => {
  // A local editorial index, never used as evidence of availability, package
  // versions, installations or prices. All package actions resolve via WinGet.
  const groups=[
    ['效率','笔记、文档与日程','6359e9','M6 3h12v18H6zM9 8h6m-6 4h6m-6 4h3'],
    ['创意','绘画、摄影与设计','e05e84','M4 20c4-5 5 1 8-5l-3-3c-6 1-2 5-5 8Zm6-9L20 3l1 1-8 10'],
    ['影音','音乐、视频与录音','f05949','M9 17V5l11-2v12M9 17a3 2 0 1 1-6 0 3 2 0 1 1 6 0Zm11-2a3 2 0 1 1-6 0 3 2 0 1 1 6 0Z'],
    ['社交','聊天与协作','16ac7b','M21 11a9 8 0 1 1-17 4l-2 5 6-2a9 8 0 0 0 13-7ZM8 10h8m-8 3h4'],
    ['开发','代码、终端与版本控制','1479dc','m8 6-6 6 6 6m8-12 6 6-6 6M14 4l-4 16'],
    ['实用工具','浏览、解压与系统增强','788ba4','M12 3v18M3 8h18M3 16h18M6 5v6m12 2v6']
  ];
  const picks=[
    ['Obsidian.Obsidian','Obsidian','让笔记彼此连接',0,'7756ec','gem'],
    ['Notion.Notion','Notion','一处梳理项目与文档',0,'343743','n'],
    ['TheDocumentFoundation.LibreOffice','LibreOffice','处理文稿与表格',0,'269a66','paper'],
    ['Joplin.Joplin','Joplin','跨平台笔记本',0,'317fd3','j'],
    ['BlenderFoundation.Blender','Blender','从建模到动画渲染',1,'ef7726','orbit'],
    ['KDE.Krita','Krita','为画笔和灵感留白',1,'dc539a','brush'],
    ['Inkscape.Inkscape','Inkscape','制作矢量图形',1,'2c3542','mountain'],
    ['GIMP.GIMP','GIMP','照片编辑与合成',1,'967354','brush'],
    ['VideoLAN.VLC','VLC','本地影音播放器',2,'fa8229','cone'],
    ['NetEase.CloudMusic','网易云音乐','听歌与歌单',2,'e43446','disc'],
    ['OBSProject.OBSStudio','OBS Studio','录制与直播',2,'33374a','orbit'],
    ['Audacity.Audacity','Audacity','录音、剪辑与混音',2,'246fe2','wave'],
    ['Tencent.WeChat.Universal','微信','聊天与文件传输',3,'17ba58','bubble'],
    ['Tencent.QQ.NT','QQ','即时聊天与群组',3,'2089ec','q'],
    ['Telegram.TelegramDesktop','Telegram','跨设备消息',3,'159cd5','paperplane'],
    ['Tencent.WeCom','企业微信','团队沟通与办公',3,'2b70e2','bubble'],
    ['Microsoft.VisualStudioCode','Visual Studio Code','轻量代码编辑器',4,'0a8fed','code'],
    ['Git.Git','Git','分布式版本控制',4,'ec523d','git'],
    ['Microsoft.PowerShell','PowerShell','命令行与自动化',4,'2758ba','terminal'],
    ['GitHub.GitHubDesktop','GitHub Desktop','图形化管理仓库',4,'7535c6','git'],
    ['Mozilla.Firefox','Firefox','开放的网页浏览体验',5,'ef5b38','orbit'],
    ['7zip.7zip','7-Zip','压缩与解压文件',5,'282c35','zip'],
    ['Microsoft.PowerToys','PowerToys','扩展桌面工作流',5,'6678df','tools'],
    ['voidtools.Everything','Everything','快速定位本机文件',5,'f28d2e','search'],
  ].map(([id,name,note,group,tint,mark])=>({id,name,note,group,tint,mark}));
  const index=new Map(picks.map(p=>[p.id.toLowerCase(),p]));
  const curated=id=>index.get(String(id).toLowerCase());
  const paths={
    discover:'M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z',
    categories:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
    installed:'M4 4h16v16H4zM8 12l3 3 5-6',
    updates:'M21 10a9 9 0 1 0-3 9M21 4v6h-6M12 16V8m-3 3 3-3 3 3',
    history:'M4 10a8.3 8.3 0 1 1 1 7M4 4v6h5M12 7v5l3 2',
    win:'M3 5 11 4v7H3zM13 3.8 21 3v8h-8zM3 13h8v7l-8-1zM13 13h8v8l-8-.8z',
    reload:'M20 6v5h-5m5 0a8 8 0 1 0-2 7',
    search:'M18 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 5 5',
    left:'m15 6-6 6 6 6',right:'m9 6 6 6-6 6',close:'M6 6l12 12M6 18 18 6',
    orbit:'M20 12a8 7 0 1 1-16 0c0-5 7-5 10-4L7 4m9 5-1-5M4 12H2m13 1a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    paper:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6m-6 4h5',gem:'M4 12 13 3l6 3 1 12-10 3-6-4zM4 12l8-2 7-4M12 10l-2 11',
    code:groups[4][3],brush:groups[1][3],mountain:'M3 16 12 4l9 12-2 3H5zM7 11l3 2 3-3 4 2',
    cone:'M4 19h16L13 4h-2zM9 10h6m-8 4h10M3 21h18',
    disc:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-7 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm-2 0 2-6',
    wave:'M4 11v3m4-8v13m4-16v18m4-14v10m4-7v4',
    bubble:'M4 15a9 7 0 1 1 5 3l-5 2 1-4M9 11h.2M15 11h.2',
    paperplane:'M2 11 22 3l-5 18-6-6-4 3v-5L2 11Zm5 2 15-10',
    terminal:'m5 6 6 6-6 6m7 0h7',git:'M7 6v12m10-12v3q0 5-10 5m2-10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm10 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM9 20a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
    tools:groups[5][3],zip:'M6 4h12L9 20m2-10h5',
  };
  const glyph=(key,n=20)=>`<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]||groups[key]?.[3]||paths.win}"/></svg>`;
  let iconNo=0;
  function appIcon(){
    const uid='stblue'+(++iconNo);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" aria-hidden="true"><defs><linearGradient id="${uid}" x1=".2" x2=".8" y1="0" y2="1"><stop stop-color="#35c0ff"/><stop offset="1" stop-color="#1257e9"/></linearGradient></defs>
      <rect x="5" y="5" width="86" height="86" rx="21" fill="url(#${uid})" stroke="#154fb320"/><path d="M56 23 32 65M20 58H56M43 23l4 7M54 42l18 31M67 58h9M27 72l1-2" stroke="white" fill="none" stroke-width="7.5" stroke-linecap="round"/></svg>`;
  }
  function mark(item){
    const p=curated(item.id),first=Array.from(item.name||'?')[0];
    const colors=['178dda','7158dc','479d8d','4586bd','bc5c98','6b7595'];
    const color=p?.tint||colors[(item.id||'').length%colors.length];
    const drawing=paths[p?.mark]?glyph(p.mark,32):esc((p?.mark||first).toUpperCase());
    return `<span class="mc-mark" style="--mc-tint:#${color}" aria-hidden="true">${drawing}</span>`;
  }
  const pages={discover:'发现',categories:'分类',installed:'已安装',updates:'更新',history:'安装记录',search:'搜索',detail:'应用详情'};
  const operation=v=>v.operation==='upgrade'?'更新':'安装';
  const scope=s=>s==='user'?'仅当前用户':'所有用户';
  const date=t=>Number.isSafeInteger(t)&&t>0&&t<=8640000000000?new Date(t*1000).toLocaleString('zh-CN',{hour12:false}):'未记录';
  const platform=`<span class="mc-tag">${glyph('win',12)}Windows 应用</span>`;
  const btn=(key,text,arg='',cls='')=>`<button data-market="${key}" data-arg="${esc(arg)}" class="mc-button ${cls}">${esc(text)}</button>`;
  const round=(key,label,name)=>`<button class="mc-round" data-market="${key}" aria-label="${label}" title="${label}">${glyph(name,18)}</button>`;
  const title=(s,note='')=>`<div class="mc-title"><h1>${esc(s)}</h1>${note?`<p>${esc(note)}</p>`:''}</div>`;
  const pairs=rows=>`<dl class="mc-pairs">${rows.filter(([,v])=>v!=null&&v!=='').map(([k,v])=>`<div><dt>${esc(k)}</dt><dd><bdi>${esc(v)}</bdi></dd></div>`).join('')}</dl>`;
  const origin=h=>!h?'Windows 已有':h.absent?'仅有历史记录 · 本机未检测到':h.ambiguous?'同一包有多条本机记录，来源待核实':!h.matched?'商店记录与本机版本或范围未匹配':h.managed?'经 nearlyMac 安装':'Windows 已有 · 经 nearlyMac 更新';
  const originated=h=>h.managed?'经 nearlyMac 安装':'Windows 已有 · 经 nearlyMac 更新';
  const versionPath=h=>h.previous?h.previous+' → '+h.version:h.version;
  const historicalFields=h=>[
    ['来源','nearlyMac App Store · WinGet / winget'],['包 ID',h.id],['发布者',h.publisher],
    ['记录版本',versionPath(h)],['记录范围',scope(h.scope)],['安装时间',h.installedAt&&date(h.installedAt)],
    ['操作时间',date(h.time)],['安装程序',h.installer],['安装程序 SHA-256',h.hash]
  ];
  function journal(rows){
    if(!rows.length)return empty('暂无商店安装记录','经此商店安装或更新并核实成功的 Windows 应用会显示在这里。');
    return rows.map(h=>{
      const name=h.name||curated(h.id)?.name||h.id;
      return `<details class="mc-entry">
        <summary>${mark({name,id:h.id})}<span class="mc-caption"><strong><bdi>${esc(name)}</bdi></strong>
          <small>${operation(h)} · ${esc(versionPath(h))} · ${scope(h.scope)}</small>
          <em>${esc(originated(h))}</em></span>
          <span class="mc-card-end">${platform}<small>${date(h.time)}</small></span>${glyph('right',15)}</summary>
        <div>${pairs(historicalFields(h))}${btn('detail','核实本机版本…',h.id,'mc-link')}</div>
      </details>`;
    }).join('');
  }
  const empty=(header,detail='',action='')=>`<section class="mc-empty">${glyph('search',37)}<h2>${esc(header)}</h2><p>${esc(detail)}</p>${action}</section>`;
  function cardBody(item,compact){
    const installed=item.installed,update=installed&&item.available;
    const label=update?'更新…':installed?'详情':'查看';
    const note=installed?item.version+(update?' → '+item.available:''):item.note||item.version;
    const history=item.history;
    const recordTime=installed&&history?((history.matched?operation(history):'记录')+' · '+date(history.time)+' · '+scope(history.scope)):'';
    const tip=[item.name,item.id,'Windows 应用 · WinGet / winget',
      installed?'本机版本 '+note:note,installed&&origin(history),recordTime,history?.publisher].filter(Boolean).join('\n');
    return `${mark(item)}<span class="mc-caption" title="${esc(tip)}"><strong><bdi>${esc(item.name)}</bdi></strong>
      <small><bdi>${esc(note)}</bdi></small>${!compact?`<small><bdi>${esc(item.id)}</bdi></small>`:''}
      ${installed?`<em class="${history?.managed&&history?.matched?'mc-own':''}">${esc(origin(history))}</em>`:''}
      ${recordTime?`<small class="mc-history-line">${esc(recordTime)}</small>`:''}</span>
      <span class="mc-card-end"><b>${item.usable===false?'ID 不全':label}</b>${platform}</span>`;
  }
  function card(item,compact,live){
    const content=live&&!item.installed?{...item,...live,name:item.name}:item;
    return `<button data-market="detail" data-arg="${esc(item.id)}" class="mc-app" ${item.usable===false?'disabled title="ID 被 WinGet 截断，请重新搜索"':''}
      data-name="${esc(item.name)}" data-note="${esc(item.note||item.version||'')}">${cardBody(content,compact)}</button>`;
  }
  function categories(){
    return `<div class="mc-grid">${groups.map(([name,desc,tint],i)=>`<button style="--mc-tint:#${tint}" data-market="group" data-arg="${i}">${glyph(i,27)}<strong>${name}</strong><small>${desc}</small></button>`).join('')}</div>`;
  }
  const features=[
    [16,'让每个想法都有起点','在 Visual Studio Code 中编写与调试代码。','code'],
    [0,'把灵感连成一张网','用 Obsidian 整理本地笔记与双向链接。','notes'],
    [4,'从一个立方体开始','在 Blender 里探索建模、材质与光影。','3d'],
  ];
  function hero(n){
    const [position,heading,sub,kind]=features[n],app=picks[position];
    return `<div class="mc-feature" data-theme="${kind}">
      <button class="mc-story" data-market="detail" data-arg="${app.id}"><span class="mc-beam" aria-hidden="true">
        <i></i><i></i><i></i>${mark(app)}</span>
        <span class="mc-story-copy"><small>精选应用　/　${groups[app.group][0]}</small><strong>${heading}</strong><span>${sub}</span>
        <b>${app.name}　›</b></span></button>
      <div class="mc-dots">${features.map((f,i)=>`<button data-market="feature" data-arg="${i}" aria-label="精选 ${i+1}" aria-pressed="${n===i}"></button>`).join('')}</div>
    </div>`;
  }

  function detail(v){
    const history=v.history;
    const records=history?`<h2>商店操作记录</h2>${pairs([
      ['核对结果',origin(history)],['最近操作',operation(history)],...historicalFields(history)
    ])}${btn('records','查看此应用的安装记录',v.id,'mc-link')}`:'';
    return `<article class="mc-detail">
      <div class="mc-detail-head">${mark(v)}<div>${platform}<h1><bdi>${esc(v.name)}</bdi></h1>
      <p>${esc(v.publisher||v.id)}</p>${(v.installedVersion||history)?`<strong>${esc(origin(history))}</strong>`:''}</div></div>
      <div class="mc-install">
        ${v.ticket?`<label>安装范围 <select aria-label="安装范围" class="mc-scope"><option value="user">仅当前用户</option><option value="machine"${history?.matched&&history.scope==='machine'?' selected':''}>所有用户</option></select></label>
        ${btn('review','核对'+operation(v)+'信息…','','mc-primary')}`:`<span>${esc(v.blocked)}</span>`}
        ${v.installedVersion?btn('locate','在启动台中查找',v.name,'mc-link'):''}
        <p>此应用直接安装到 Windows，会影响系统，可能请求管理员权限。退出 nearlyMac 后仍可使用。</p>
        <span class="mc-review-error" role="status"></span>
      </div>
      ${v.description?`<h2>简介</h2><p class="mc-description">${esc(v.description)}</p>`:''}
      <h2>应用信息</h2>${pairs([
        ['平台','Windows'],['来源','WinGet · winget'],['包 ID',v.id],['发布者',v.publisher],
        ['本机版本',v.installedVersion],['可用版本',v.version],['发布日期',v.date],['许可协议',v.license],
        ['许可网址',v.licenseUrl],['应用主页',v.homepage],
      ])}${records}
    </article>`;
  }
  function review(v){
    const what=operation(v);
    return `<section class="mc-review" role="dialog" aria-modal="true" aria-labelledby="mc-review-label">
      <header>${mark(v)}<div><h2 id="mc-review-label">确认${what}此 Windows 应用？</h2><p><bdi>${esc(v.name)}</bdi></p></div></header>
      <div class="mc-review-body">${pairs([
        ['包 ID',v.id],['来源','WinGet · winget / cdn.winget.microsoft.com'],['版本',v.installedVersion?v.installedVersion+' → '+v.version:v.version],
        ['范围',scope(v.scope)],['发布者',v.publisher||'未提供'],['许可',v.license||'未提供'],
        ['许可网址',v.licenseUrl],['安装程序',v.type],['下载地址',v.url],['SHA-256',v.hash]
      ])}
      <p>程序由第三方安装器在 Windows 中运行，可能包含依赖项或请求管理员权限。实际影响范围由安装器决定，不提供隔离或自动回滚。商店不会代为接受许可协议。</p></div>
      <footer><label><input class="mc-ack" type="checkbox">我已核对来源、包 ID、版本和范围</label>
      <div>${btn('dismiss','取消')}<button class="mc-button mc-primary" data-market="confirm" disabled>确认${what}</button></div></footer>
    </section>`;
  }

  // Closing the window must not lose completion feedback or start an install twice.
  let background=0,lastCompleted=0;
  function report(t){
    if(!t?.job||t.job<=lastCompleted)return;
    if(t.done){
      lastCompleted=t.job;
      if(t.ok&&typeof indexApps==='function')indexApps();
      if(typeof notifyLocal==='function')notifyLocal('store',t.name+' · Windows '+operation(t)+(t.ok?'已完成':'未能确认完成')+' · '+t.version);
    }
  }
  function follow(){
    clearTimeout(background);
    background=setTimeout(async()=>{
      try{
        const t=await rpc('store.task');
        if(t?.done)report(t);else if(t)follow();
      }catch{ /* The application may already be exiting. */ }
    },1800);
  }
  function mount(root,initial){
    clearTimeout(background);
    root.innerHTML=`<div class="mc-shop">
      <aside><div data-drag>${traffic()}</div>
      <label class="mc-search">${glyph('search',15)}<input type="search" aria-label="搜索应用或包 ID" placeholder="搜索应用或包 ID" maxlength="96" spellcheck="false"></label>
      <nav>${['discover','categories','installed','updates','history'].map(key=>`<button data-market="page" data-arg="${key}">${glyph(key,18)}${pages[key]}</button>`).join('')}</nav>
      <div class="mc-platform">${platform}<span>安装到本机 Windows</span></div>
      <button class="mc-provider" data-market="status" title="重新检测 WinGet">${appIcon()}<span><b>WinGet</b><small>正在检查…</small></span></button>
      </aside>
      <section class="mc-content">
        <header data-drag>${round('back','后退','left')}${round('forward','前进','right')}<strong>App Store</strong>
        <span>WinGet · winget</span>${round('reload','刷新','reload')}</header>
        <div class="mc-notice" hidden></div>
        <main></main><div class="mc-job" aria-live="polite" hidden></div>
      </section>
      <div class="mc-sheet" hidden></div>
    </div>`;
    const get=s=>root.querySelector(s),main=get('main'),sheet=get('.mc-sheet'),search=get('.mc-search input');
    const area=get('.mc-content'),side=get('aside'),notice=get('.mc-notice'),progress=get('.mc-job');
    let gone=false,route={key:'discover'},seq=0,checking=0,feature=0,selection=null,approved=null;
    let cache=null,rows=[],task=null,pollTimer,submitting=false,displayed=0,lastDone=lastCompleted;
    const before=[],after=[];
    function warn(e){
      if(gone)return;
      notice.hidden=!e;notice.textContent=String(e?.message||e||'');
    }
    let pendingList=null,listVersion=0,installedById=new Map();
    function invalidate(){
      listVersion++;cache=null;pendingList=null;installedById=new Map();
    }
    function cards(items,compact=false){
      return `<div class="mc-cards${compact?' mc-compact':''}">${items.map(row=>
        card(row,compact,installedById.get(row.id.toLowerCase()))).join('')}</div>`;
    }
    function refreshBadges(){
      if(gone||!['discover','categories','search','group'].includes(route.key))return;
      // Preserve button focus, scroll and pending searches while refreshing the complete entry.
      main.querySelectorAll('.mc-app[data-arg]').forEach(node=>{
        if(node.disabled)return;
        const {arg:id,name,note}=node.dataset;
        const live=installedById.get(id.toLowerCase());
        const item=live?{...live,name}:{id,name,note};
        node.innerHTML=cardBody(item,node.parentElement.classList.contains('mc-compact'));
      });
    }
    function inventory(){
      if(cache)return Promise.resolve(cache);
      if(pendingList)return pendingList;
      const version=listVersion;
      pendingList=rpc('store.list').then(data=>{
        if(!Array.isArray(data))throw Error('无法读取 WinGet 应用列表');
        if(gone||version!==listVersion)return data;
        cache=data;
        installedById=new Map(data.filter(r=>r.usable!==false&&r.installed).map(r=>[r.id.toLowerCase(),r]));
        refreshBadges();
        return data;
      }).finally(()=>{if(version===listVersion)pendingList=null;});
      return pendingList;
    }
    function status(){
      const rid=++checking;
      const label=get('.mc-provider small');
      label.textContent='正在检查…';
      rpc('store.status').then(info=>{
        if(gone||rid!==checking)return;
        label.textContent=info.version;warn(null);
        if(!task||task.done)inventory().catch(()=>{});
      }).catch(e=>{
        if(gone||rid!==checking)return;
        label.textContent='不可用 · 重试';warn(e);
      });
    }
    function updateTask(t){
      if(gone)return;
      task=t;clearTimeout(pollTimer);
      if(!t){progress.hidden=true;return;}
      if(t.done&&t.job===lastDone){progress.hidden=true;return;}
      progress.hidden=false;
      const number=Number.isFinite(t.percent)?Math.min(100,Math.max(0,t.percent)):null;
      const message=t.stopping&&!t.done?'正在请求停止 WinGet…':t.message;
      progress.innerHTML=`${mark(t)}<div><strong><bdi>${esc(t.name)}</bdi> · ${esc(t.version)} · ${scope(t.scope)}</strong>
        <span>${esc(message)}${number!==null?' '+number+'%':''}</span>
        ${!t.done?`<progress max="100" ${number!==null?`value="${number}"`:''}></progress>`:''}</div>
        ${t.done?btn('results','查看已安装')+round('hide','关闭','close'):t.canCancel?btn('stop','取消'):''}`;
      if(t.done){
        report(t);
        invalidate();
        if(['installed','updates','history'].includes(route.key)||
            (route.key==='detail'&&route.arg===t.id&&sheet.hidden)) {
          save();render();
        }else inventory().catch(()=>{});
      }else pollTimer=setTimeout(poll,650);
    }
    async function poll(){
      const generation=displayed;
      try{
        const t=await rpc('store.task');
        if(!gone&&generation===displayed)updateTask(t);
      }catch(e){if(!gone&&generation===displayed){warn(e);pollTimer=setTimeout(poll,2400);}}
    }
    function library(){
      const filter=get('.mc-find'),q=(filter?.value||'').trim().toLowerCase();
      const own=get('.mc-own-only')?.checked;
      route.filter=filter?.value||'';route.own=!!own;
      const shown=rows.filter(i=>(!own||i.history?.matched&&i.history?.managed)&&
        (i.name+' '+i.id+' '+origin(i.history)).toLowerCase().includes(q));
      const total=get('.mc-installed-count');
      if(total)total.textContent='显示 '+shown.length+' / '+rows.length+' 个应用';
      get('.mc-results').innerHTML=shown.length?cards(shown):empty(q||own?'没有符合条件的应用':route.key==='updates'?'WinGet 暂未列出可用更新':'尚未识别到已安装应用',
        '仅显示可与 winget 来源匹配的 Windows 应用。');
    }
    async function render(){
      const ticket=++seq;selection=null;
      const {key,arg}=route;
      search.value=key==='search'?arg:'';
      get('[data-market="back"]').disabled=!before.length;
      get('[data-market="forward"]').disabled=!after.length;
      root.querySelectorAll('nav button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.arg===(key==='group'?'categories':key))));
      main.scrollTop=0;
      const busy=text=>{main.innerHTML=`<div class="mc-loading" role="status"><progress></progress>${esc(text)}</div>`;};
      try{
        switch(key){
          case 'discover':
            main.innerHTML=title('发现')+hero(feature)+
              `<div class="mc-subhead"><h2>值得一试</h2>${btn('page','看全部分类','categories','mc-link')}</div>`+
              cards([12,9,16,5,21,0].map(i=>picks[i]),true)+
              `<div class="mc-subhead"><h2>按类别浏览</h2></div>`+categories()+
              '<p class="mc-fine">精选条目来自本地推荐目录。打开详情时，WinGet 会核实来源、版本与可用性。</p>';
            break;
          case 'categories':
            main.innerHTML=title('分类','按用途浏览精选 Windows 应用')+categories()+groups.map(([name],i)=>
              `<div class="mc-subhead"><h2>${name}</h2>${btn('group','查看全部',''+i,'mc-link')}</div>`+
              cards(picks.filter(x=>x.group===i).slice(0,2),true)).join('');
            break;
          case 'group':
            main.innerHTML=title(groups[arg][0],groups[arg][1])+cards(picks.filter(x=>x.group===Number(arg)))+
              '<p class="mc-fine">可在左栏继续搜索 WinGet 上的其他应用。</p>';
            break;
          case 'search':{
            const query=arg.toLowerCase(),local=picks.filter(p=>(p.id+' '+p.name+' '+p.note).toLowerCase().includes(query));
            main.innerHTML=title('搜索“'+arg+'”')+(local.length?'<h2>匹配的精选应用</h2>'+cards(local,true):'')+
              '<div class="mc-remote"><div class="mc-loading"><progress></progress>正在搜索 WinGet…</div></div>';
            try{
              const found=await rpc('store.search',{query:arg});
              if(gone||ticket!==seq)return;
              found.sort((a,b)=>Number(b.id.toLowerCase()===query)-Number(a.id.toLowerCase()===query));
              get('.mc-remote').innerHTML=found.length?`<div class="mc-subhead"><h2>WinGet 搜索结果</h2><span>${found.length} 项${found.length===75?' · 已达显示上限':''}</span></div>`+cards(found):
                empty('WinGet 没有找到匹配项','可尝试完整包 ID，例如 Microsoft.VisualStudioCode。');
            }catch(e){if(!gone&&ticket===seq)get('.mc-remote').innerHTML=empty('无法搜索 WinGet',e.message||e,btn('reload','重试'));}
            break;
          }
          case 'installed':case 'updates':{
            busy('正在核对本机已安装的 Windows 应用…');
            const installed=await inventory();
            if(gone||ticket!==seq)return;
            rows=installed.filter(r=>key==='installed'||!!r.available);
            rows.sort((a,b)=>Number(!!b.history?.managed&&b.history?.matched)-Number(!!a.history?.managed&&a.history?.matched)||a.name.localeCompare(b.name,'zh-Hans-CN'));
            main.innerHTML=title(pages[key],rows.length+' 个由 WinGet 识别的 Windows 应用。安装标记依据商店记录与本机版本、范围。')+
              `<div class="mc-filters"><input class="mc-find" type="search" placeholder="筛选名称或包 ID" aria-label="筛选本机应用"><small class="mc-installed-count" aria-live="polite"></small><label><input type="checkbox" class="mc-own-only">仅看经 nearlyMac 安装</label></div>
              <div class="mc-results"></div>`;
            get('.mc-find').value=route.filter||'';get('.mc-own-only').checked=!!route.own;
            get('.mc-find').addEventListener('input',library);get('.mc-own-only').addEventListener('change',library);library();break;
          }
          case 'history':{
            busy('正在读取本地安装记录…');
            const past=await rpc('store.history');
            if(gone||ticket!==seq)return;
            main.innerHTML=title('安装记录','按操作时间排列。卸载后仍保留历史记录，当前状态请查看“已安装”。')+
              `<div class="mc-filters"><input class="mc-find" type="search" aria-label="搜索安装记录" placeholder="名称、发布者或包 ID"><small class="mc-past-count" aria-live="polite"></small></div>
              <div class="mc-journal"></div>`;
            const input=get('.mc-find'),list=get('.mc-journal');
            input.value=route.filter||'';
            const display=()=>{
              route.filter=input.value;
              const term=input.value.trim().toLowerCase();
              const found=past.filter(h=>[h.id,h.name,h.version,h.publisher,curated(h.id)?.name].join(' ').toLowerCase().includes(term));
              get('.mc-past-count').textContent=found.length+' 条记录';
              let n=0;list.innerHTML='';
              const more=()=>{
                list.querySelector('.mc-load')?.remove();
                if(term&&!found.length){list.innerHTML=empty('没有匹配的记录');return;}
                list.insertAdjacentHTML('beforeend',journal(found.slice(n,n+=50)));
                if(n<found.length){
                  list.insertAdjacentHTML('beforeend',btn('more','显示更多','','mc-load'));
                  list.querySelector('.mc-load').onclick=more;
                }
              };
              more();
            };
            input.addEventListener('input',display);display();break;
          }
          case 'detail':{
            busy('正在核实包 ID、可用版本和本机安装状态…');
            const data=await rpc('store.detail',{id:arg});
            if(gone||ticket!==seq)return;
            selection=data;main.innerHTML=detail(data);break;
          }
        }
        if(!gone&&ticket===seq)main.scrollTop=route.scroll||0;
      }catch(e){if(!gone&&ticket===seq)main.innerHTML=empty('无法获取应用信息',e.message||e,btn('reload','重试'));}
    }
    function save(){route.scroll=main.scrollTop||0;return route;}
    function go(key,arg='',filter=''){
      if(!sheet.hidden)return;
      before.push(save());if(before.length>40)before.shift();
      after.length=0;route={key,arg,filter};render();
    }

    function closeSheet(){
      sheet.hidden=true;sheet.innerHTML='';side.inert=area.inert=false;
      get('[data-market="review"]')?.focus();
    }
    function dismiss(){
      if(approved&&!submitting)rpc('store.dismiss',{ticket:approved.ticket}).catch(()=>{});
      approved=null;closeSheet();
    }
    const actions={
      status,back(){if(before.length){after.push(save());route=before.pop();render();}},
      forward(){if(after.length){before.push(save());route=after.pop();render();}},
      reload(){invalidate();status();render();},
      page(key){go(key);},records(id){go('history','',id);},group(i){go('group',i);},
      locate(name){launchpad(name);},
      feature(i){feature=Number(i);save();render();},detail(id){go('detail',id);},
      hide(){lastDone=task?.job;progress.hidden=true;},
      results(){invalidate();actions.hide();go('installed');},
      async stop(){
        if(!task?.canCancel||task.done)return;
        if(!window.confirm('停止当前 WinGet 任务？已启动的独立安装器可能继续运行，停止任务不会回滚已经完成的更改。'))return;
        displayed++;
        try{updateTask(await rpc('store.cancel',{job:task.job}));}
        catch(e){warn(e);poll();}
      },
      async review(_,button){
        if(!selection?.ticket||submitting)return;
        if(task&&!task.done){warn('请先等待当前 WinGet 任务结束。');return;}
        const active=seq,range=get('.mc-scope'),message=get('.mc-review-error');
        message.textContent='正在检查安装范围和安装程序…';
        button.disabled=range.disabled=true;
        try{
          const plan=await rpc('store.review',{ticket:selection.ticket,scope:range.value});
          if(gone||active!==seq){rpc('store.dismiss',{ticket:plan.ticket}).catch(()=>{});return;}
          if(plan.source!=='winget'||plan.id!==selection.id||plan.version!==selection.version||
              plan.operation!==selection.operation||plan.scope!==range.value)throw Error('包信息已发生变化，请刷新后重试。');
          approved=plan;message.textContent='';
          sheet.innerHTML=review(plan);sheet.hidden=false;side.inert=area.inert=true;
          const ack=get('.mc-ack');
          get('[data-market="confirm"]').disabled=true;
          ack.checked=false;
          ack.addEventListener('change',()=>{get('[data-market="confirm"]').disabled=!ack.checked;});
          get('[data-market="dismiss"]').focus();
        }catch(e){if(!gone&&active===seq)message.textContent=e.message||String(e);}
        finally{button.disabled=range.disabled=false;}
      },
      dismiss,
      async confirm(){
        if(!approved||sheet.hidden||submitting||!get('.mc-ack').checked)return;
        const {ticket,id,version,source,scope,operation}=approved;
        submitting=true;approved=null;displayed++;closeSheet();
        try{
          const result=await rpc('store.begin',{ticket,id,version,source,scope,operation,confirmed:true});
          if(gone){follow();return;}
          updateTask(result);
        }catch(e){warn(e);poll();}
        finally{submitting=false;}
      },
    };
    root.addEventListener('click',e=>{
      const b=e.target.closest('[data-market]');
      if(!b||b.disabled)return;
      if(!sheet.hidden&&!['confirm','dismiss'].includes(b.dataset.market))return;
      actions[b.dataset.market]?.(b.dataset.arg,b);
    });
    root.addEventListener('keydown',e=>{
      if(!sheet.hidden&&e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss();return;}
      if(!sheet.hidden)return;
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();e.stopPropagation();search.focus();search.select();}
      if(e.key==='F5'){e.preventDefault();e.stopPropagation();actions.reload();}
    });
    search.addEventListener('keydown',e=>{
      if(e.isComposing||e.key!=='Enter')return;
      e.preventDefault();e.stopPropagation();
      const q=search.value.trim();
      if(q)go('search',q);
    });
    root.addEventListener('dispose',()=>{
      gone=true;seq++;checking++;displayed++;clearTimeout(pollTimer);
      if(task&&!task.done)follow();
      if(approved)rpc('store.dismiss',{ticket:approved.ticket}).catch(()=>{});
    },{once:true});
    sheet.hidden=true;status();poll();
    const destination=input=>input?.package&&curated(input.package)
      ?{key:'detail',arg:curated(input.package).id}
      :typeof input==='string'&&input.trim()?{key:'search',arg:input.trim().slice(0,96)}:null;
    root.goto=input=>{
      const target=destination(input);
      if(target&&!gone)go(target.key,target.arg);
    };
    route=destination(initial)||route;
    render();
  }

  window.storeApps={
    store:{name:'App Store',width:1030,height:690,keywords:'商店 应用商店 软件商店 下载 软件安装 更新 WinGet Windows 应用市场',icon:appIcon,mount}
  };
})();
