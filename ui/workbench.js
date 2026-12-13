'use strict';
(() => {
  const definitions = {
    sysinfo:['系统信息',810,525,'硬件 电脑 配置 内存 显卡 处理器 BIOS 系统报告 system information'],
    console:['控制台',880,550,'Windows 事件 日志 错误 警告 console logs'],
    printers:['打印中心',790,470,'打印机 打印队列 任务 打印服务 printers'],
    midisetup:['音频 MIDI 设置',815,520,'麦克风 扬声器 录音 输入 输出 MIDI 音量 audio'],
    colorsync:['色彩同步实用工具',835,545,'色彩管理 颜色配置 描述文件 ICC ICM ColorSync'],
    btshare:['蓝牙文件交换',760,478,'蓝牙 发送文件 接收文件 Bluetooth transfer'],
  };
  let uid=0;
  function art(id) {
    const prefix='wbicon'+(++uid);
    const metal=`url(#${prefix}m)`, sheet=`url(#${prefix}s)`, blue=`url(#${prefix}b)`, ink=`url(#${prefix}i)`;
    const seq=(n,draw)=>Array.from({length:n},(_,i)=>draw(i)).join('');
    const image={
      sysinfo:`<path fill="${metal}" stroke="#727884" d="M37 67h26l2 15 11 4v3H24v-3l11-4z"/>
        <rect x="4" y="12" width="92" height="62" rx="8" fill="${metal}" stroke="#666f7c"/>
        <rect x="7" y="15" width="86" height="53" rx="5" fill="#162233"/>
        <rect x="10" y="18" width="80" height="47" rx="2" fill="${blue}"/>
        <path d="M10 55Q24 29 44 43T90 27v38H10" fill="#98eefc"/><path d="M10 52q24-18 40-6t40-9v28H10" fill="#1e67d8"/>
        <path d="M10 55q30 10 54-3t26-2v15H10" fill="#182da6"/>
        <circle cx="71" cy="69" r="23" fill="${blue}" stroke="white" stroke-width="2.5"/><path d="M66 66h5v15m-5 0h10" stroke="white" stroke-width="5" stroke-linecap="round" fill="none"/><circle cx="71" cy="57" r="3.1" fill="white"/>`,
      console:`<rect x="5" y="9" width="90" height="82" rx="17" fill="${metal}" stroke="#7d8188"/>
        <rect x="9" y="13" width="82" height="74" rx="13" fill="${ink}"/>
        <g stroke-width="3.8" stroke-linecap="round">${seq(6,i=>`<path stroke="${['#a8b5c8','#5dd5ff','#ffbf46','#ff7769','#60d6ad','#acbdcd'][i]}" d="M18 ${25+i*9}h7m6 0h${[35,46,22,32,28,18][i]}"/>`)}</g>
        <circle cx="66" cy="60" r="17.5" stroke="#1b2128" stroke-width="8" fill="#83d8ff44"/>
        <path d="m79 74 13 14" stroke="#6b7587" stroke-width="10" stroke-linecap="round"/>
        <path d="m79 74 13 14" stroke="${sheet}" stroke-width="6" stroke-linecap="round"/>
        <circle cx="66" cy="60" r="18" stroke="${sheet}" stroke-width="5" fill="none"/><path d="M55 57q3-10 14-9" stroke="#fff9" stroke-width="2" stroke-linecap="round" fill="none"/>`,
      printers:`<rect x="18" y="15" width="64" height="35" rx="5" fill="#354354"/><path d="M23 7h54v32H23z" fill="${sheet}" stroke="#adb3c2"/>
        <rect x="5" y="31" width="90" height="47" rx="12" fill="${metal}" stroke="#767e8c"/>
        <rect x="6" y="35" width="88" height="22" rx="9" fill="#ecf1f8"/><circle cx="82" cy="45" r="4" fill="#0ecb77" stroke="#5d7781"/>
        <rect x="15" y="53" width="70" height="18" rx="4" fill="${ink}"/><path fill="${sheet}" stroke="#9ba0b1" d="M23 61h54l6 30H17z"/>
        <path d="M28 66h26m-26 5h20m-21 6h28m-29 5h22" stroke="#6a7b94" stroke-width="2.5"/>
        <path d="M61 67h11l3 15H61z" fill="${blue}"/>`,
      midisetup:`<rect x="6" y="6" width="88" height="88" rx="19" fill="${ink}" stroke="#777b82"/>
        ${seq(4,i=>`<g transform="translate(${17+i*13} 17)"><rect x="-2" width="5" height="42" rx="2.5" fill="#101214"/><rect x="-4.5" y="${[15,5,21,10][i]}" width="10" height="14" rx="2" fill="${sheet}"/><path stroke="#5b626f" stroke-width="1.5" d="M-3 ${[22,12,28,17][i]}h7"/></g>`)}
        ${seq(2,j=>seq(10,i=>`<rect x="${68+j*9}" y="${16+i*4.4}" width="7" height="3" rx=".7" fill="${i<j+1?'#151d24':i<2?'#f75b4b':i<4?'#ffcd48':'#51e796'}"/>`))}
        ${seq(8,i=>`<rect x="${14+i*9.1}" y="65" width="8.3" height="20" rx="1.5" fill="${sheet}"/>`)}
        ${[1,2,4,5,6].map(i=>`<rect x="${11.3+i*9.1}" y="65" width="5.6" height="12" rx="1.2" fill="#13171e"/>`).join('')}`,
      colorsync:`<rect x="6" y="6" width="88" height="88" rx="20" fill="${sheet}" stroke="#bac1ce"/>
        <g transform="translate(50 50)">${seq(36,i=>`<path fill="hsl(${i*10},89%,55%)" transform="rotate(${i*10})" d="M0-38A38 38 0 0 1 7-37.35L3.5-18.6A19 19 0 0 0 0-19Z"/>`)}
        <circle r="19" stroke="#fff" stroke-width="3" fill="${sheet}"/><circle cx="-5" cy="4" r="9" fill="#0cc2ef"/><circle cx="5" cy="4" r="9" fill="#ed247e" opacity=".8"/><circle cy="-5" r="9" fill="#ffdb24" opacity=".9"/></g>`,
      btshare:`<rect x="6" y="6" width="88" height="88" rx="21" fill="${blue}" stroke="#1167ce"/><path d="M35 26 63 51 49 64V15l14 13-28 25M25 71h45l-6-6m11 15H30l6 6" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`
    }[id];
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" aria-hidden="true"><defs>${[
      ['m','#edf2fb','#aeb6c5','#737b88'],['s','#fff','#f8fbff','#d7dde7'],['i','#535b68','#29313b','#0e1016'],['b','#5bcaff','#0987fc','#1545ce']
    ].map(([key,a,b,c])=>`<linearGradient id="${prefix+key}" x2="0" y2="1"><stop stop-color="${a}"/><stop offset=".58" stop-color="${b}"/><stop offset="1" stop-color="${c}"/></linearGradient>`).join('')}</defs>${image}</svg>`;
  }

  const symbols={
    sync:'M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-14-4M4 13a8 8 0 0 0 14 4',
    box:'M4 4h16v16H4zM8 1v3m8-3v3M8 20v3m8-3v3M1 8h3m-3 8h3m16-8h3m-3 8h3M8 8h8v8H8z',
    monitor:'M3 4h18v13H3zM12 17v4M8 21h8',
    disk:'M6 4h12l3 11v5H3v-5zM3 15h18M16 17.5h2',
    file:'M5 2h9l5 5v15H5zM14 2v6h5M8 12h7m-7 4h7',
    sound:'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14',
    mic:'M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0ZM5 11a7 7 0 0 0 14 0M12 18v4m-4 0h8',
    midi:'M2 5h20v14H2zM7 5v14m5-14v14m5-14v14M6 5h2v7H6zm10 0h2v7h-2z',
    print:'M6 8V3h12v5M6 17H2V8h20v9h-4M6 14h12v7H6zM17 11h2',
    bt:'m6 6 11 11-5 5V2l5 5L6 18',
    log:'M4 3h16v18H4zM8 7h8m-8 5h8m-8 5h5',
    color:'M12 2a10 10 0 1 0 .1 0M12 2v20M3 7l18 10M3 17 21 7',
    send:'M4 14v6h16v-6M12 15V3m-6 6 6-6 6 6',
    left:'M14 6 8 12l6 6', right:'m10 6 6 6-6 6',
  };
  const glyph=(key,n=17)=>`<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${symbols[key]}"/></svg>`;
  const btn=(action,text,arg='',style='')=>`<button type="button" class="wb-btn ${style}" data-wb="${action}" data-arg="${esc(arg)}">${esc(text)}</button>`;
  const settings=(target,title='打开系统设置')=>btn('launch',title,target);
  const title=(name,caption='')=>`<div class="wb-title"><h2>${esc(name)}</h2>${caption?`<span>${esc(caption)}</span>`:''}</div>`;
  const blank=(heading,note='',symbol='file')=>`<div class="wb-empty">${glyph(symbol,38)}<strong>${esc(heading)}</strong><span>${esc(note)}</span></div>`;
  const pairs=rows=>`<dl class="wb-pairs">${rows.map(([key,value])=>`<div><dt>${esc(key)}</dt><dd>${esc(value??'—')}</dd></div>`).join('')}</dl>`;
  const group=text=>`<div class="wb-group">${esc(text)}</div>`;
  const opt=(items,current)=>items.map(([id,text])=>`<option value="${esc(id)}" ${id===current?'selected':''}>${esc(text)}</option>`).join('');
  const side=(id,text,symbol,selected,detail='')=>`<button data-wb="select" data-arg="${esc(id)}" class="wb-side-item" title="${esc(text)}" aria-pressed="${selected?'true':'false'}">${glyph(symbol)}<span>${esc(text)}</span>${detail?`<small>${esc(detail)}</small>`:''}</button>`;
  const stamp=ms=>Number.isFinite(ms)?new Date(ms).toLocaleString('zh-CN',{hour12:false}):'—';
  const size=number=>{
    const v=Number(number);
    if(!Number.isFinite(v)||v<0)return '—';
    const i=Math.max(0,Math.min(4,Math.floor(Math.log(Math.max(1,v))/Math.log(1024))));
    return (v/1024**i).toLocaleString('zh-CN',{maximumFractionDigits:i===0?0:2})+' '+['B','KB','MB','GB','TB'][i];
  };
  const mask=(flags,labels,empty)=>flags==null?'未知':labels.filter(([n])=>flags&n).map(([,s])=>s).join('、')||empty;
  const table=(headers,rows)=>`<table class="wb-table"><thead><tr>${headers.map(x=>`<th>${esc(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(r=>`<tr>${r.map(v=>`<td>${esc(v??'—')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const contains=(s,q)=>String(s).toLowerCase().includes(q);
  function frame(root,app){
    root.innerHTML=`<section class="wb-shell" data-tool="${app}">
      <header class="wb-header" data-drag>${traffic()}<strong>${definitions[app][0]}</strong><div class="wb-actions"></div>
        <label class="wb-search">${icon('search',15)}<input type="search" placeholder="搜索" aria-label="搜索项目" spellcheck="false"></label>
        <button data-wb="reload" aria-label="刷新" title="刷新（F5）" class="wb-reload">${glyph('sync',18)}</button>
      </header>
      <div class="wb-main"><aside class="wb-sidebar"></aside><div class="wb-body"></div></div>
      <footer class="wb-footer"><span role="status"></span><div></div></footer>
    </section>`;
    const find=selector=>root.querySelector(selector);
    const shell=find('.wb-shell'),input=find('.wb-search input'),body=find('.wb-body');
    const status=find('.wb-footer span'), sidebar=find('.wb-sidebar');
    let disposed=false,request=0;
    const c={
      shell,root,find,input,body,sidebar,actions:find('.wb-actions'),footer:find('.wb-footer div'),
      query:()=>input.value.trim().toLowerCase(),
      status:s=>{status.textContent=s;},
      busy:()=>shell.getAttribute('aria-busy')==='true',
      done:()=>disposed,
      async fetch(task,commit,message='正在读取…'){
        const id=++request;
        shell.setAttribute('aria-busy','true'); c.status(message);
        try{
          const value=await task();
          if(!disposed&&request===id){c.status('');commit(value);}
        }catch(error){
          if(!disposed&&request===id){body.innerHTML=blank('未能完成操作',error.message||error);c.status('点击刷新重试');}
        }finally{
          if(request===id)shell.setAttribute('aria-busy','false');
        }
      },
      commands:{
        launch:async target=>{
          try{await rpc('bench.launch',{target,confirmed:true});}
          catch(e){if(!disposed)toast(e.message||e);}
        },
        reload:()=>c.load?.(),
      },
    };
    root.addEventListener('dispose',()=>{disposed=true;request++;},{once:true});
    root.addEventListener('click',e=>{
      const b=e.target.closest('[data-wb]');
      if(b&&!b.disabled)c.commands[b.dataset.wb]?.(b.dataset.arg,b);
    });
    input.addEventListener('input',()=>c.filter?.());
    root.addEventListener('keydown',e=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();e.stopPropagation();input.focus();input.select();}
      if(e.key==='F5'){e.preventDefault();e.stopPropagation();c.load?.();}
    });
    return c;
  }

  const parts={
    overview:['硬件概览','monitor'],cpu:['处理器','box'],memory:['内存','box'],video:['图形与显示器','monitor'],
    storage:['存储设备','disk'],board:['主板','box'],bios:['固件','box'],os:['操作系统','file'],
  };
  const labels={
    Manufacturer:'制造商',Model:'型号',SystemType:'系统类型',TotalPhysicalMemory:'物理内存',NumberOfProcessors:'处理器数量',
    NumberOfLogicalProcessors:'逻辑处理器',Uptime:'运行时间',Caption:'系统名称',Version:'版本',BuildNumber:'内部版本',
    OSArchitecture:'体系结构',TotalVisibleMemorySize:'可见内存',FreePhysicalMemory:'可用内存',LastBootUpTime:'上次启动',
    Name:'名称',NumberOfCores:'核心数',MaxClockSpeed:'最高时钟频率',L2CacheSize:'二级缓存',L3CacheSize:'三级缓存',AddressWidth:'地址宽度',
    BankLabel:'内存组',DeviceLocator:'插槽',Capacity:'容量',Speed:'标称速率',ConfiguredClockSpeed:'配置速率',
    SMBIOSMemoryType:'内存类型',FormFactor:'规格',VideoProcessor:'图形处理器',DriverVersion:'驱动程序版本',DriverDate:'驱动日期',
    CurrentHorizontalResolution:'水平分辨率',CurrentVerticalResolution:'垂直分辨率',CurrentRefreshRate:'刷新率',
    MediaType:'介质',InterfaceType:'接口类型',Size:'容量',Partitions:'分区数',Status:'状态',Product:'产品',
    SMBIOSBIOSVersion:'固件版本',ReleaseDate:'发布日期',
  };
  function format(key,v){
    if(['Capacity','Size','TotalPhysicalMemory'].includes(key))return size(v);
    if(['TotalVisibleMemorySize','FreePhysicalMemory','L2CacheSize','L3CacheSize'].includes(key))return size(v*1024);
    if(['LastBootUpTime','DriverDate','ReleaseDate'].includes(key)&&/^\d{14}/.test(v)){
      return v.slice(0,4)+'-'+v.slice(4,6)+'-'+v.slice(6,8)+(key==='LastBootUpTime'?' '+v.slice(8,10)+':'+v.slice(10,12):'');
    }
    if(key==='Uptime')return `${Math.floor(v/86400)} 天 ${Math.floor(v/3600)%24} 小时 ${Math.floor(v/60)%60} 分钟`;
    if(key==='SMBIOSMemoryType')return ({20:'DDR',21:'DDR2',24:'DDR3',26:'DDR4',30:'LPDDR4',34:'DDR5',35:'LPDDR5'})[v]||'代码 '+v;
    if(key==='FormFactor')return ({8:'DIMM',12:'SO-DIMM'})[v]||'代码 '+v;
    if(key==='CurrentRefreshRate'&&Number(v)<2)return '默认';
    return v+({MaxClockSpeed:' MHz',CurrentRefreshRate:' Hz',CurrentHorizontalResolution:' px',CurrentVerticalResolution:' px',Speed:' MT/s',ConfiguredClockSpeed:' MT/s',AddressWidth:' 位'}[key]||'');
  }
  function systemInfo(c){
    let current='overview',records=[];
    const render=()=>{
      const q=c.query();
      const cards=records.map((item,i)=>{
        const heading=item.Name||item.Model||item.Product||item.DeviceLocator||item.Caption||parts[current][0];
        const rows=Object.keys(labels).filter(k=>item[k]!=null).map(k=>[labels[k],format(k,item[k])])
          .filter(row=>contains(row.join(' '),q)||contains(heading,q));
        if(!rows.length)return '';
        return `<article class="wb-card">${title(heading, records.length>1?'设备 '+(i+1):'')}${pairs(rows)}</article>`;
      }).filter(Boolean);
      c.body.innerHTML=cards.length?`<div class="wb-padding">${cards.join('')}</div>`:blank(q?'未找到匹配信息':'Windows 未提供此类信息','','monitor');
      c.status(parts[current][0]+' · '+cards.length+' 项');
    };
    c.footer.innerHTML='<small>Windows 管理规范 · WMI</small>';
    c.commands.select=id=>{current=id;c.input.value='';c.load();};
    c.load=()=>{
      c.sidebar.innerHTML=group('硬件')+Object.entries(parts).map(([id,[label,symbol]])=>
        (id==='os'?group('软件'):'')+side(id,label,symbol,current===id)).join('');
      c.fetch(()=>rpc('bench.system',{section:current}),v=>{records=v;render();});
    };
    c.filter=render;c.load();
  }

  const levelName=n=>({0:'日志',1:'严重',2:'错误',3:'警告',4:'信息',5:'详细'})[n]||'其他';
  function consoleLog(c){
    let channel='Application',level='all',range='all',page=0,rows=[],next=null,selected=null;
    const cursors=[null];
    c.actions.innerHTML=`<select aria-label="日志级别">${opt([['all','所有级别'],['error','错误与严重'],['warning','警告'],['info','信息与详细']],'all')}</select><select aria-label="时间范围">${opt([['all','所有时间'],['hour','最近一小时'],['day','最近一天'],['week','最近七天']],'all')}</select>`;
    const [severity,interval]=c.actions.querySelectorAll('select');
    c.input.placeholder='搜索本页事件';
    const showDetail=()=>{
      const item=rows.find(x=>x.record===selected);
      c.find('.wb-log-info').innerHTML=item?`<strong>${esc(item.source)}</strong><span>事件 ID ${item.id}　·　记录 ${item.record}　·　任务 ${item.task??'—'}　·　操作码 ${item.opcode??'—'}</span><small>仅显示事件元数据，已排除安全日志与消息正文。</small>`:'<span>选择一条事件查看详情</span>';
      c.body.querySelectorAll('[data-wb="event"]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.arg)===selected)));
    };
    const render=()=>{
      const q=c.query();
      const entries=rows.filter(x=>contains([x.id,x.record,levelName(x.level),x.source,stamp(x.time)].join(' '),q));
      if(!entries.some(x=>x.record===selected))selected=entries[0]?.record;
      c.body.innerHTML=`<div class="wb-console">
        <div class="wb-event-head"><span>级别</span><span>时间</span><span>来源</span><span>事件 ID</span></div>
        <div class="wb-event-list">${entries.map(x=>`<button data-wb="event" data-arg="${x.record}"><span><i data-level="${x.level}"></i>${levelName(x.level)}</span><time>${esc(stamp(x.time))}</time><span title="${esc(x.source)}">${esc(x.source)}</span><span>${x.id}</span></button>`).join('')||blank('此页没有匹配事件','可更改筛选条件或切换页面','log')}</div>
        <div class="wb-log-info"></div></div>`;
      c.status('第 '+(page+1)+' 页 · '+entries.length+' 条事件');
      c.footer.innerHTML=`<button class="wb-btn" data-wb="newer" ${page?'':'disabled'}>较新</button><button class="wb-btn" data-wb="older" ${next?'':'disabled'}>较早</button>`;
      showDetail();
    };
    const loadPage=n=>{
      c.sidebar.innerHTML=group('本机日志')+side('Application','应用程序','log',channel==='Application')+side('System','系统','monitor',channel==='System');
      c.fetch(()=>rpc('bench.events',{channel,range,level,before:cursors[n]}),data=>{
        page=n;rows=data.events;next=data.next;render();
      },'正在读取事件日志…');
    };
    c.commands.event=id=>{selected=Number(id);showDetail();};
    c.commands.newer=()=>{if(page)loadPage(page-1);};
    c.commands.older=()=>{if(next){cursors[page+1]=next;loadPage(page+1);}};
    c.commands.select=id=>{channel=id;c.load();};
    c.load=()=>{selected=null;rows=[];page=0;next=null;c.footer.innerHTML='';loadPage(0);};
    severity.addEventListener('change',()=>{level=severity.value;c.load();});
    interval.addEventListener('change',()=>{range=interval.value;c.load();});
    c.filter=render;c.load();
  }

  const jobNames=[[1,'暂停'],[2,'错误'],[4,'正在删除'],[8,'后台处理'],[16,'正在打印'],[32,'脱机'],[64,'缺纸'],[128,'已打印'],[256,'已删除'],[512,'已阻塞'],[1024,'需要处理'],[2048,'重启中'],[4096,'完成'],[8192,'保留']];
  const printerNames=[[1,'暂停'],[2,'错误'],[8,'卡纸'],[16,'缺纸'],[64,'纸张问题'],[128,'脱机'],[256,'正在处理'],[512,'忙碌'],[1024,'正在打印'],[2048,'托盘已满'],[4096,'不可用'],[16384,'初始化'],[32768,'预热'],[65536,'墨粉低'],[131072,'缺墨粉'],[1048576,'需要处理'],[4194304,'盖板打开']];
  function printers(c){
    let devices=[],chosen='';
    const nav=()=>{
      const q=c.query();
      c.sidebar.innerHTML=group('打印机')+devices.map((d,i)=>contains(d.name,q)?side(i,d.name,'print',chosen===d.name,d.default?'默认':''):'').join('');
    };
    c.footer.innerHTML=settings('printers','管理打印机…');
    c.input.placeholder='搜索打印机';
    c.commands.select=index=>{
      const d=devices[index]; if(!d)return;
      chosen=d.name;nav();
      c.fetch(()=>rpc('bench.queue',{name:chosen}),({printer,jobs})=>{
        const state=mask(printer?.status,printerNames,'就绪');
        c.body.innerHTML=`<div class="wb-padding"><div class="wb-banner">${art('printers')}<div>${title(d.name,state+' · '+(d.network?'网络打印机':'本机打印机')+(d.default?' · 默认':''))}<small>${esc(printer?.driver||'')}</small></div></div>
        ${jobs.length?table(['序号','文稿','状态','已打印 / 总页数'],jobs.map(j=>[j.position||j.id,j.name||'任务 '+j.id,mask(j.status,jobNames,'排队中'),j.printed+' / '+(j.pages||'—')])):blank('打印队列为空','当前没有等待打印的文稿','print')}</div>`;
        c.status('队列中有 '+(printer?.jobs??jobs.length)+' 项'+(jobs.length>=128?' · 仅显示前 128 项':''));
      },'正在连接打印队列…');
    };
    c.load=()=>c.fetch(()=>rpc('bench.printers'),list=>{
      devices=list; nav();
      const last=devices.findIndex(d=>d.name===chosen);
      if(last>=0){c.commands.select(last);return;}
      chosen='';
      c.body.innerHTML=devices.length?blank('选择一台打印机','点按左侧打印机查看队列和设备状态。','print'):blank('尚未添加打印机','可在 Windows 设置中添加打印机。','print');
      c.status(devices.length+' 台打印机');
    });
    c.filter=nav;c.load();
  }

  const technologies={1:'硬件 MIDI 端口',2:'合成器',3:'方波合成器',4:'FM 合成器',5:'MIDI 映射器',6:'波表合成器',7:'软件合成器'};
  function audioMidi(c){
    let audio={},midi=[],devices=[],current=0,problems=[];
    c.input.placeholder='搜索设备';
    c.footer.innerHTML=settings('sound','声音设置…');
    const render=()=>{
      devices=[...(audio.output||[]).map(d=>({...d,flow:'output'})),...(audio.input||[]).map(d=>({...d,flow:'input'})),...midi.map(d=>({...d,midi:true}))];
      if(current>=devices.length)current=0;
      const d=devices[current];
      const q=c.query();
      const section=(label,m)=>group(label)+devices.map((item,i)=>!!item.midi===m&&contains(item.name,q)?
        side(i,item.name,m?'midi':item.flow==='output'?'sound':'mic',i===current,item.default?'默认':item.flow==='input'?'输入':'输出'):'').join('');
      c.sidebar.innerHTML=section('音频设备',false)+section('MIDI 端点',true);
      c.status(problems.join(' · ')||`${devices.length-midi.length} 个音频设备 · ${midi.length} 个 MIDI 端点`);
      if(!d){c.body.innerHTML=blank('未检测到可用设备','请检查音频服务或设备连接。','midi');return;}
      const input=d.flow==='input', kind=(d.midi?'MIDI':'音频')+(input?'输入':'输出');
      const heading=`<div class="wb-banner">${art('midisetup')}${title(d.name,kind+(d.default?' · 默认设备':''))}</div>`;
      if(d.midi){
        const version=Number(d.version);
        const channels=Array.from({length:16},(_,i)=>(d.channels&(1<<i))?i+1:null).filter(Boolean);
        const fields=[['方向',kind],['制造商编号',d.vendor],['产品编号',d.product],['驱动版本',((version>>8)&255)+'.'+(version&255)]];
        if(!input)fields.push(['类型',technologies[d.technology]||'代码 '+d.technology],['复音数',d.voices||'—'],['通道',channels.join('、')||'—']);
        c.body.innerHTML=`<div class="wb-padding">${heading}${pairs(fields)}<p class="wb-hint">显示 WinMM 报告的 MIDI 端点。此视图不打开端口或发送 MIDI 消息。</p></div>`;
      }else{
        const level=Number.isFinite(d.level);
        const control=level?`<input type="range" min="0" max="100" step="1" value="${d.level}" aria-label="${kind}音量"><output>${d.level}%</output>`:'<span>此端点不支持音量调节</span>';
        c.body.innerHTML=`<div class="wb-padding">${heading}<article class="wb-card">
          ${title(input?'输入音量':'输出音量')}
          <div class="wb-level">${glyph(input?'mic':'sound',21)}${control}</div>
          ${typeof d.mute==='boolean'?`<label class="wb-mute"><input type="checkbox" ${d.mute?'checked':''}> 静音</label>`:''}
          </article><p class="wb-hint">拖动滑块可调整此设备的系统音量。要选择默认输入或输出，请打开声音设置。</p></div>`;
        const slider=c.body.querySelector('input[type="range"]'),mute=c.body.querySelector('input[type="checkbox"]');
        const set=(key,value)=>c.fetch(()=>rpc('devices.audio.set',{id:d.id,flow:d.flow,key,value}),a=>{
          audio=a;render();
        },'正在更新设备…');
        if(level){
          slider.addEventListener('input',()=>{c.body.querySelector('output').textContent=slider.value+'%';});
          slider.addEventListener('change',()=>set('level',Number(slider.value)));
        }
        if(typeof d.mute==='boolean')mute.addEventListener('change',()=>set('mute',mute.checked));
      }
    };
    c.commands.select=i=>{current=Number(i);render();};
    c.load=()=>c.fetch(()=>Promise.allSettled([rpc('devices.audio'),rpc('bench.midi')]),([a,m])=>{
      audio=a.value||{};midi=m.value||[];problems=[];
      if(!audio.output||!audio.input)problems.push('部分音频设备不可用');
      if(!m.value)problems.push('MIDI 读取失败');
      render();
    });
    c.filter=render;c.load();
  }

  function bluetooth(c){
    let paired=[],radios=[],error='';
    c.input.placeholder='搜索配对设备';
    c.footer.innerHTML=settings('bluetooth','蓝牙设置…');
    const nav=()=>{
      const list=paired.filter(d=>contains(d.name,c.query()));
      c.sidebar.innerHTML=group('已配对设备')+(list.map(d=>`<div class="wb-peer">${glyph('bt')}<span>${esc(d.name||'蓝牙设备')}<small>${d.connected==null?'已配对':d.connected?'已连接':'未连接'}</small></span></div>`).join('')||
        `<p class="wb-hint">${error?'暂时无法读取配对设备':c.query()?'没有匹配项':'没有已配对设备'}</p>`);
    };
    c.filter=nav;
    c.load=()=>c.fetch(()=>Promise.allSettled([rpc('network.radios'),rpc('network.bluetooth')]),([r,b])=>{
      radios=(r.value||[]).filter(d=>d.kind==='bluetooth');
      paired=b.value||[];error=b.reason?.message||'';
      const state=radios.length?(radios.some(d=>d.enabled)?'蓝牙已打开':'蓝牙已关闭'):'无法确认蓝牙状态';
      nav();
      c.body.innerHTML=`<div class="wb-padding wb-transfer">
        ${art('btshare')}${title('蓝牙文件交换',state)}
        <p>在 Windows 蓝牙文件传送向导中选择发送或接收文件。传送前，请确认两台设备已打开蓝牙并允许文件交换。</p>
        ${btn('launch','打开文件传送向导','btshare','wb-primary')}
        <div class="wb-tips"><div><strong>发送文件</strong><span>在向导中选择接收设备和文件，再由对方确认接收。</span></div>
          <div><strong>接收文件</strong><span>先在向导中选择接收，再从另一台设备发送文件。</span></div></div></div>`;
      c.status(error||'已配对 '+paired.length+' 个设备');
    });
    c.load();
  }

  const profileClass={scnr:'输入设备',mntr:'显示器',prtr:'输出设备',link:'设备链接',spac:'色彩空间',abst:'抽象描述文件',nmcl:'命名颜色'};
  const intents=['感知','相对比色','饱和度','绝对比色'];
  function colors(c){
    let names=[],selected='',current=null,external='';
    c.input.placeholder='搜索描述文件';
    c.actions.innerHTML=`${btn('file','打开…')}<input type="file" accept=".icc,.icm" hidden>`;
    c.footer.innerHTML=settings('color','颜色管理…');
    const file=c.actions.querySelector('input');
    const nav=()=>{
      const q=c.query();
      c.sidebar.innerHTML=(external?group('本次打开')+side('external',external,'color',selected==='external'):'')+group('Windows 描述文件')+
        names.map((name,i)=>contains(name,q)?side(i,name,'color',selected===i):'').join('');
    };
    const show=(profile,name)=>{
      const m=profile.meta||{};
      const data=[['文件',name],['ICC 版本',profile.version],['类别',profileClass[profile.class]||profile.class],
        ['颜色空间',profile.space],['连接空间',profile.pcs],['渲染意图',intents[profile.intent]||'—'],['创建日期',profile.date],['文件大小',size(profile.size)],
        ['平台',profile.platform],['创建者',profile.creator],['制造商',m.dmnd],['设备',m.dmdd],['版权',m.cprt]];
      const xyz=[['rXYZ','红'],['gXYZ','绿'],['bXYZ','蓝'],['wtpt','白点']].filter(([key])=>Array.isArray(m[key]));
      c.body.innerHTML=`<div class="wb-padding">
        <div class="wb-banner">${art('colorsync')}${title(m.desc||name,profile.space+' · ICC '+profile.version)}</div>
        ${pairs(data.filter(([key,v])=>v))}
        ${xyz.length?`<h3>连接空间坐标</h3>${table(['颜色','X','Y','Z'],xyz.map(([key,label])=>[label,...m[key].map(v=>v.toFixed(5))]))}`:''}
        <details><summary>标签目录 · ${profile.tags.length} 项</summary>${table(['签名','类型','大小'],profile.tags.map(t=>[t.key,t.type,size(t.size)]))}</details>
        </div>`;
      c.status('只读查看 · '+names.length+' 个系统描述文件');
    };
    c.commands.select=arg=>{
      if(arg==='external'&&current){selected='external';nav();show(current,external);return;}
      const i=Number(arg),name=names[i];if(!name)return;
      selected=i;nav();
      c.fetch(()=>rpc('bench.profile',{name}),p=>show(p,name));
    };
    c.commands.file=()=>file.click();
    file.addEventListener('change',()=>{
      const picked=file.files?.[0];file.value='';if(!picked)return;
      if(!/\.(?:icc|icm)$/i.test(picked.name)||picked.size>16*1024*1024){toast('请选择不超过 16 MB 的 ICC 或 ICM 文件');return;}
      c.fetch(async()=>{
        const bytes=await new Promise((resolve,reject)=>{
          const reader=new FileReader();
          reader.onerror=()=>reject(new Error('无法读取此文件'));
          reader.onload=()=>resolve(String(reader.result).split(',')[1]||'');
          reader.readAsDataURL(picked);
        });
        return rpc('bench.profile',{bytes});
      },profile=>{current=profile;external=picked.name;selected='external';nav();show(profile,external);});
    });
    c.filter=nav;
    c.load=()=>c.fetch(()=>rpc('bench.profiles'),list=>{
      const previous=names[selected];
      names=list;nav();
      if(selected==='external'){c.commands.select('external');return;}
      if(names.length)c.commands.select(Math.max(0,names.indexOf(previous)));
      else{c.body.innerHTML=blank('没有系统描述文件','可使用“打开”查看本地 ICC 文件。','color');c.status('只读查看');}
    });
    c.load();
  }

  const mounts={sysinfo:systemInfo,console:consoleLog,printers,midisetup:audioMidi,colorsync:colors,btshare:bluetooth};
  window.workbenchApps=Object.fromEntries(Object.entries(definitions).map(([id,[name,width,height,keywords]])=>[id,{
    name,width,height,keywords,icon:()=>art(id),mount(root,initial){mounts[id](frame(root,id),initial);}
  }]));
})();
