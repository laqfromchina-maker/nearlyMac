'use strict';

let utilitySerial = 0;
function utilityIcon(id) {
  if (id !== 'activity' && id !== 'diskutility') return '';
  const ns = 'utility-'+(++utilitySerial)+'-';
  const gradients = [];
  function gradient(name, colors, direction='y') {
    const tag = direction==='r' ? 'radialGradient' : 'linearGradient';
    const attrs = {x:'x2="1" y2="0"',y:'x2="0" y2="1"',d:'x2="1" y2="1"',r:'cx=".43" cy=".35" r=".65"'}[direction];
    const stops = colors.split(' ').map((color,i,all)=>
      `<stop offset="${i/(all.length-1)}" stop-color="#${color}"/>`).join('');
    gradients.push(`<${tag} id="${ns+name}" ${attrs}>${stops}</${tag}>`);
    return 'url(#'+ns+name+')';
  }
  const plate=gradient('plate','777f89 e5e9ec ffffff a8b0bc 737985 f6f9fc 858e9a','d');
  const steel=gradient('steel','555f6a dfe5ef 9ba6b3 6d7480 414752','y');
  let art;
  if (id==='activity') {
    const trace='M10 55H22L26 48 30 55H36L43 25 52 75 58 47 62 55H69L74 43 79 55H90';
    const glass=gradient('glass','213039 101b20 070e13 090d14','r');
    const lines=Array.from({length:19},(_,i)=>{
      const x=14+i*4;
      return `<path d="M${x} 9V91M9 ${x}H91" stroke-width="${i%2?.45:.76}" opacity="${i%2?.18:.34}"/>`;
    }).join('');
    const pulse=gradient('pulse','bbffbb 55ff79 2eef5d 72ff8d');
    art=`<rect x="4" y="5" width="92" height="92" rx="22.8" fill="#404856"/>
      <rect x="4" y="3" width="92" height="92" rx="22.8" fill="${plate}" stroke="#737986" stroke-width=".7"/>
      <rect x="6" y="5" width="88" height="88" rx="21" fill="${steel}"/>
      <rect x="8" y="7" width="84" height="84" rx="19" fill="#020409" stroke="#181c20"/>
      <defs><clipPath id="${ns}screen"><rect x="10" y="9" width="80" height="80" rx="17"/></clipPath></defs>
      <g clip-path="url(#${ns}screen)">
        <rect x="10" y="9" width="80" height="80" fill="${glass}"/>
        <g stroke="#86c8aa">${lines}</g>
        <path d="M10 55H90M50 9V89" stroke="#8ad4c4" opacity=".23"/>
        <g fill="none" stroke-linecap="round" stroke-linejoin="round">
          <path d="${trace}" stroke="#31ff67" stroke-width="11" opacity=".065"/>
          <path d="${trace}" stroke="#31ff67" stroke-width="7" opacity=".16"/>
          <path d="${trace}" stroke="${pulse}" stroke-width="3.6"/>
          <path d="${trace}" stroke="#baffcc" stroke-width=".9" opacity=".66"/>
        </g>
        <path d="M9 10H90V25Q63 43 9 44Z" fill="#d5faff" opacity=".045"/>
      </g>
      <path d="M17 11Q21 7 28 7H71Q83 7 88 15" fill="none" stroke="white" opacity=".42"/>`;
  } else {
    const face=gradient('face','f7f9fd e6ebf0 c0c7d0 e3e6e9 b4bdc8','d');
    const bevel=gradient('bevel','777f88 ffffff bac3cd 747c87 eff4f8 9ca7b4','x');
    const ring=gradient('bell','ffffff e2e7ec c0c7cd 818e9e 495567','r');
    const tubing=gradient('tube','4c5462 232939 101724 3b465b 172131','d');
    const screws=[[18,15],[73,15],[14,75],[77,75]].map(([x,y])=>
      `<circle cx="${x}" cy="${y}" r="2.55" fill="${ring}" stroke="#737f8c" stroke-width=".6"/><path d="M${x-1.1} ${y+.9}l2.2 -1.8" stroke="#465061" stroke-width=".9"/>`).join('');
    const hose='M72 51C74 65 93 64 92 79C91 96 53 99 47 81L41 63';
    const forks='M57 16Q46 12 48 25C50 40 56 50 71 50Q89 50 92 23Q94 11 84 16';
    art=`<path d="M7 79L12 16Q12 8 20 8H71Q79 8 79 16L84 79V87Q84 94 77 94H14Q7 94 7 87Z" fill="${steel}" stroke="#5d6877"/>
      <path d="M7 76L12 14Q13 6 20 6H71Q78 6 79 14L84 76Q84 83 77 83H14Q7 83 7 76Z" fill="${bevel}" stroke="#9ba0a7"/>
      <path d="M10 75L15 14Q15 9 21 9H70Q75 9 76 14L81 75Q81 80 76 80H15Q10 80 10 75Z" fill="${face}"/>
      <path d="M22 18Q44 10 67 18L71 66Q45 74 18 66Z" stroke="#909aa8" fill="none" opacity=".49"/>
      <circle cx="43" cy="40" r="20" fill="none" stroke="#9aa5b1" stroke-width="2" opacity=".55"/>
      <circle cx="43" cy="40" r="18" fill="none" stroke="white" opacity=".6"/>${screws}
      <rect x="14" y="86" width="20" height="3" rx="1.5" fill="#333d4b"/>
      <rect x="15" y="87" width="8" height="1" rx=".5" fill="#a2ffe6"/>
      <g fill="none" stroke-linejoin="round" stroke-linecap="round">
        <path d="${forks}" stroke="#1b2537" stroke-width="7" opacity=".18" transform="translate(0 2)"/>
        <path d="${forks}" stroke="#515b67" stroke-width="5"/><path d="${forks}" stroke="${plate}" stroke-width="3.9"/>
        <path d="${forks}" stroke="white" opacity=".64" stroke-width="1" transform="translate(-.6 -.7)"/>
        <path d="M53 15L59 18M82 18L88 15" stroke="#252934" stroke-width="7"/>
        <path d="M53 14L59 17M82 17L88 14" stroke="#58626e" stroke-width="2"/>
        <path d="${hose}" stroke="#253249" stroke-width="9.5" opacity=".18" transform="translate(-.6 1.7)"/>
        <path d="${hose} M55 41Q68 60 86 41" stroke="${tubing}" stroke-width="7"/>
        <path d="${hose} M55 41Q68 60 86 41" stroke="#818d9e" stroke-width="1.25" opacity=".55" transform="translate(-1 -1.5)"/>
        <path d="M45 73L42 65" stroke="${plate}" stroke-width="7"/>
      </g>
      <circle cx="35" cy="55" r="18" fill="#273447" opacity=".25"/>
      <circle cx="35" cy="52" r="17" fill="#273040" stroke="#131a24" stroke-width="1"/>
      <circle cx="35" cy="51" r="15" fill="${plate}"/>
      <circle cx="35" cy="51" r="12" fill="${ring}" stroke="#475465" stroke-width="1.3"/>
      <circle cx="35" cy="51" r="7" fill="${steel}"/><circle cx="35" cy="50" r="5.2" fill="${ring}"/>`;
  }
  return `<svg width="100%" height="100%" viewBox="0 0 100 100" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs>${gradients.join('')}</defs>${art}</svg>`;
}

function mountDiskUtility(root) {
  const ui = document.createElement('div');
  ui.className = 'du-shell';
  const get = selector => $(selector,ui);
  const groups = {internal:'内置', external:'外接', other:'其他卷'};
  const glyph = {
    sidebar:'M3 4H21V20H3ZM9 4V20M5.5 8H6.5M5.5 11H6.5',
    folder:'M2 7V5Q2 4 3 4H9L12 7H21Q22 7 22 8V18Q22 20 20 20H4Q2 20 2 18ZM2 9H22',
    copy:'M9 8H19Q21 8 21 10V20Q21 22 19 22H9Q7 22 7 20V10Q7 8 9 8ZM16 5V4Q16 2 14 2H5Q3 2 3 4V15Q3 17 5 17',
    refresh:'M20 11a8 8 0 1 0-1 5M14.5 10H20V4.5',
  };
  const button = (key,label,title=label) => `<button data-du="${key}" aria-label="${title}" title="${title}">
    <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${glyph[key]}"/></svg>${label?'<span>'+label+'</span>':''}</button>`;
  ui.innerHTML=`
    <div class="du-lights" data-drag>${traffic()}${button('sidebar','','显示或隐藏边栏')}</div>
    <div class="du-toolbar" data-drag><strong>磁盘工具</strong>
      ${button('folder','在访达中打开')}${button('copy','复制路径')}${button('refresh','刷新','刷新卷信息 (F5)')}
    </div>
    <aside aria-label="磁盘卷"></aside><div class="du-main"></div>
    <footer><span role="status"></span><span>${icon('lock',12)}只读查看</span></footer>`;
  root.replaceChildren(ui);
  const sidebar=get('aside'), main=get('.du-main'), status=get('[role=status]');
  const refresh=get('[data-du=refresh]'), open=get('[data-du=folder]'), copy=get('[data-du=copy]');
  let rows=[], selected=null, disposed=false, busy=false, again=false, lastDevices;
  const stamp = () => new Date().toLocaleTimeString('zh-CN',{hour12:false});
  const amount = n => {
    const unit=Math.min(5,Math.floor(Math.log10(Math.max(1,n))/3));
    return (n/1000**unit).toLocaleString('zh-CN',{maximumFractionDigits:2})+' '+['B','KB','MB','GB','TB','PB'][unit];
  };
  const bytes = n => n.toLocaleString('zh-CN')+' 字节';
  const drive = d => `<i class="du-drive ${d.group==='external'?'du-usb':''}">${d.kind==='光盘驱动器'?'<i class="du-disc"></i>':appIcon('drive')}</i>`;
  const name = d => d.label || d.name || d.path;
  const ready = d => d?.mounted===true;
  function usage(d) {
    if (!Number.isFinite(d.size) || d.size<=0 || !Number.isFinite(d.free) || d.free<0 || d.free>d.size) return '';
    const used=d.size-d.free;
    const percent=used/d.size*100;
    return `<div class="du-space">
      <div class="du-bar" role="meter" aria-label="已使用空间" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${percent.toFixed(2)}">
        <div style="width:${percent}%"></div>
      </div>
      <div class="du-legend">
        <span title="${bytes(used)}"><i></i>已使用 <b>${amount(used)}</b></span>
        <span title="${bytes(d.free)}"><i></i>可用 <b>${amount(d.free)}</b></span>
      </div>
    </div>`;
  }
  function showDrive(d) {
    selected=d;
    open.disabled=copy.disabled=busy||!ready(d);
    for(const b of $$('[data-volume]',sidebar)) b.setAttribute('aria-pressed',String(rows[+b.dataset.volume]===d));
    if(!d) {
      main.innerHTML='<div class="du-empty">'+utilityIcon('diskutility')+'<strong>找不到本地卷</strong><span>连接磁盘后，请刷新卷信息。</span></div>';
      return;
    }
    const field=(title,value)=>value==null||value===''?'':`<div><dt>${title}</dt><dd>${esc(value)}</dd></div>`;
    const info=[
      field(ready(d)?'挂载点':'驱动器',d.path),
      field('文件系统',d.fileSystem),
      field('接口',d.interface),
      field('只读卷',typeof d.readOnly==='boolean'?(d.readOnly?'是':'否'):null),
      field('逻辑扇区',d.sectorSize?bytes(d.sectorSize):null),
      field('分配单元',d.clusterSize?bytes(d.clusterSize):null),
    ].join('');
    const available=Number.isFinite(d.size)&&d.size>0;
    main.innerHTML=`
      <div class="du-hero">
        ${drive(d)}
        <div class="du-title"><h2><bdi>${esc(name(d))}</bdi></h2>
          <div>${esc([d.kind,d.fileSystem].filter(Boolean).join(' · '))}</div>
          <div class="du-badges">${ready(d)?'<span>已挂载</span>':''}${d.system?'<span>系统卷</span>':''}</div>
        </div>
        ${available?`<div class="du-total" title="${bytes(d.size)}"><strong>${amount(d.size)}</strong>容量</div>`:''}
      </div>
      ${usage(d)}
      ${!ready(d)?`<p class="du-notice">${d.kind==='光盘驱动器'?'仅显示光盘驱动器，不扫描光盘内容。':'当前无法读取该卷的容量和挂载信息。'}</p>`:''}
      <dl>${info}</dl>
      ${d.features?.length?`<div class="du-features">文件系统支持${d.features.map(f=>'<span>'+esc(f)+'</span>').join('')}</div>`:''}`;
    main.scrollTop=0;
  }
  function render() {
    sidebar.innerHTML=Object.entries(groups).map(([group,label])=>{
      const list=rows.map((d,i)=>d.group===group?
        `<button data-volume="${i}" title="${esc(d.name || d.path)}">
          ${drive(d)}<bdi>${esc(name(d))}</bdi>${d.label?`<small>${esc(d.path.slice(0,2))}</small>`:''}
        </button>`:'').join('');
      return list?`<section><h3>${label}</h3>${list}</section>`:'';
    }).join('');
    showDrive(rows.find(d=>d.path===selected?.path)||rows.find(d=>d.system)||rows.find(ready)||rows[0]);
    $('[aria-pressed=true]',sidebar)?.scrollIntoView({block:'nearest'});
  }
  async function load() {
    if(disposed)return;
    if(busy){again=true;return;}
    busy=true;
    refresh.disabled=open.disabled=copy.disabled=true;
    ui.setAttribute('aria-busy','true');
    status.textContent='正在读取卷信息…';
    try {
      const result=await rpc('utilities.disks');
      if(disposed)return;
      rows=result.filter(d=>/^[A-Z]:\\$/.test(d.path)).map(d=>({
        ...d,group:Object.hasOwn(groups,d.group)?d.group:d.removable?'external':'other',
      }));
      status.textContent=rows.length+' 个卷　更新于 '+stamp();
      render();
    } catch (error) {
      if(disposed)return;
      rows=[];selected=null;sidebar.innerHTML='';
      status.textContent='读取失败';
      main.innerHTML=`<div class="du-empty">${utilityIcon('diskutility')}<strong>无法读取卷信息</strong><span>${esc(error.message || error)}</span><button data-du="refresh">重试</button></div>`;
    } finally {
      busy=false;
      if(!disposed){
        ui.setAttribute('aria-busy','false');
        refresh.disabled=false;open.disabled=copy.disabled=!ready(selected);
        if(again){again=false;load();}
      }
    }
  }
  function command(key) {
    if(disposed)return;
    if(key==='sidebar') {
      ui.classList.toggle('du-toggle');
      return;
    }
    if(key==='refresh')return load();
    if(busy||!ready(selected))return;
    if(key==='folder')openApp('finder',selected.path);
    if(key==='copy')finderFileAction('copyPath',[selected.path]);
  }
  ui.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if(!button||button.disabled)return;
    if('volume' in button.dataset){
      showDrive(rows[+button.dataset.volume]);
      if(ui.clientWidth<565)ui.classList.remove('du-toggle');
    }else if(button.dataset.du)command(button.dataset.du);
  });
  root.addEventListener('keydown',e=>{
    if(disposed||e.isComposing||e.altKey)return;
    const key=e.key.toLowerCase();
    if(key==='f5'||(e.ctrlKey&&key==='r')){e.preventDefault();command('refresh');}
    else if(e.ctrlKey&&e.shiftKey&&key==='c'){e.preventDefault();command('copy');}
    else if(sidebar.contains(e.target)&&['arrowup','arrowdown'].includes(key)){
      e.preventDefault();
      const buttons=$$('[data-volume]',sidebar);
      const next=buttons[buttons.indexOf(e.target)+(key==='arrowdown'?1:-1)];
      if(next){next.focus();showDrive(rows[+next.dataset.volume]);}
    }
  });
  // Reuse Finder's shared watcher. Ignore changes in free bytes, since only
  // a device arriving or leaving needs an automatic refresh of this view.
  const unwatch=window.watchFinderVolumes?.(volumes=>{
    const signature=JSON.stringify(volumes.map(v=>[v.path,v.name]));
    if(lastDevices!==undefined&&lastDevices!==signature)load();
    lastDevices=signature;
  });
  root.addEventListener('dispose',()=>{disposed=true;unwatch?.();},{once:true});
  load();
}
