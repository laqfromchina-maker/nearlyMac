'use strict';
// Store the original wallpaper blob in the shell profile. No path or image is sent over the network.
let wallObject;
async function wallStore(file) {
  const db = await new Promise((resolve, reject) => {
    const req = indexedDB.open('LumaWallpapers', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('pictures');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('pictures', file ? 'readwrite' : 'readonly');
      const bucket = tx.objectStore('pictures');
      const req = file ? bucket.put(file, 'custom') : bucket.get('custom');
      tx.oncomplete = () => resolve(file || req.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
async function loadWallpaper(file) {
  try {
    if (file) {
      if (
        !['image/jpeg', 'image/webp', 'image/png', 'image/avif'].includes(file.type) ||
        file.size > 40 * 1024 * 1024
      )
        throw Error('请选择不超过 40 MB 的 JPG、PNG、WebP 或 AVIF 图片');
      const test = await createImageBitmap(file);
      test.close();
    }
    const saved = await wallStore(file);
    if (!saved) return;
    if (wallObject) URL.revokeObjectURL(wallObject);
    wallObject = URL.createObjectURL(saved);
    document.body.style.setProperty('--custom', `url("${wallObject}")`);
    if (file) setPref('wall', 'custom');
  } catch (err) {
    toast(err);
  }
}
function mountSettings(root, initial = 'appearance') {
  const sections = {
    account: ['Microsoft 账户', 'home', '#1685ff', '微软 账号 个人资料 OneDrive 同步 云盘'],
    network: ['网络与蓝牙', 'wifi', '#007aff', 'Wi-Fi WiFi 无线 蓝牙 VPN Internet'],
    notifications: ['通知与专注模式', 'moon', '#8756ed', '免打扰 消息'],
    general: ['通用', 'layers', '#818591', '语言 地区 默认应用 登录 自启 开机'],
    appearance: ['外观', 'sun', '#373b4b', '主题 颜色 毛玻璃 深色'],
    wall: ['墙纸', 'picture', '#13a8d7', '壁纸 背景'],
    dock: ['桌面与程序坞', 'dock', '#1585fe', 'Dock 任务栏 置顶 边栏 台前调度 最近使用的应用 Stage Manager'],
    widgets: ['小组件', 'tabs', '#2168ed', '桌面 卡片 widgets'],
    launch: ['启动台', 'layers', '#a16ae3', '启动器 launchpad 图标'],
    finder: ['访达', 'window', '#199ee8', 'Finder 文件夹 文件资源管理器'],
    center: ['控制中心', 'center', '#636675', '菜单栏 状态栏 托盘 时间'],
    display: ['显示器', 'screen', '#5370f5', '屏幕 分辨率 刷新率 显示与声音'],
    audio: ['声音','sound','#ed4257','扬声器 音量 麦克风 输入 输出 设备 静音'],
    power: ['电池与电源','sun','#42bc56','节能 计划 睡眠 熄屏 休眠'],
    storage: ['储存空间','layers','#9b9ba0','存储 磁盘 空间 容量'],
    devices: ['键盘与鼠标', 'key', '#888992', '快捷键 热键 Alt Tab Win 键盘 触控板'],
    privacy: ['隐私与安全性', 'lock', '#2188e4', '权限 安全中心 保护'],
    advanced: ['Windows 管理','window','#738194','系统权限 外部 备份 语言 安全 更新'],
    about: ['关于本机', 'info', '#78808f', '版本 系统信息 nearlyMac'],
  };
  const walls = { ...wallpaperNames, ...guangyuNames, coast: '海岸暮色', wave: '晚潮', dusk: '霞光', mist: '青岚', custom: '自选图片' };
  const accents = ['#007aff', '#af52de', '#ff2d55', '#ff3b30', '#ff9500', '#eabc15', '#34c759', '#86878a'];
  let account = null, accountError = false, disposed = false;
  const username = () => account?.user || statusInfo.user || 'Windows';
  const avatar = () => esc(Array.from(username())[0]?.toUpperCase() || 'L');
  const profile = () => `<i>${avatar()}</i><span>${esc(username())}<small>Microsoft 账户</small></span>`;
  const panes = Object.entries(sections).filter(([id]) => id !== 'account');
  root.innerHTML = `<div class="settingsApp">
    <aside><div data-drag>${traffic()}</div>
      <label class="setSearch">${icon('search',15)}<input type="search" aria-label="搜索设置" placeholder="搜索"></label>
      <div class="setChooser">
        <button data-tab="account" class="profile">${profile()}</button>
        ${panes.map(([id,[label,ic,bg]])=>`<button class="setTab" data-tab="${id}"><i style="background:${bg}">${icon(ic,16)}</i>${label}</button>`).join('')}
      </div>
    </aside>
    <section><header data-drag><button data-history="-1" title="返回">${icon('left')}</button>
      <button data-history="1" title="前进">${icon('right')}</button><b></b></header>
      <div class="setPage"></div></section></div>`;
  const page = $('.setPage',root), search = $('.setSearch input',root), history = [];
  let index = -1, active;
  const heading = label => `<h3>${label}</h3>`;
  const switcher = (label,key,hint='',disabled=false,value=prefs[key]) =>
    `<label class="setRow"><span>${label}${hint?`<small>${hint}</small>`:''}</span>
      <input type="checkbox" role="switch" data-bind="${key}" ${value?'checked':''} ${disabled?'disabled':''}></label>`;
  const range = (label,key,min,max,unit='') => {
    const value = Math.max(min,Math.min(max,Number(prefs[key]??defaults[key]??min)));
    return `<label class="setRow"><span>${label}</span>
      <span class="setSlider"><input type="range" min="${min}" max="${max}" data-bind="${key}" value="${value}">
      <output data-unit="${unit}">${value}${unit}</output></span></label>`;
  };
  const group = (...rows) => `<div class="setGroup">${rows.join('')}</div>`;
  const link = (attr,id,title) => `<button class="setRow" data-${attr}="${id}">${title}${icon('right',14)}</button>`;
  const links = (...items) => group(...items.map(([id,n])=>link('os',id,n)));
  const controls = (...items) => group(...items.map(([id,n])=>link('pref',id,n)));
  const navigate = key => link('go',key,sections[key][0]);
  const iconStyle = () => `<label class="setRow"><span>应用图标样式<small>在程序坞、启动台和搜索结果中使用</small></span>
    <select data-bind="iconStyle"><option value="vector">纯矢量 SVG</option><option value="mac" ${prefs.iconStyle==='mac'?'selected':''}>混合图标</option>
    <option value="original" ${prefs.iconStyle==='original'?'selected':''}>原始图标</option></select></label>`;
  const login = () =>
    switcher(
      '登录时启动 nearlyMac',
      'startup',
      hostConfig.preview
        ? '预览模式不修改登录项。首次正常启动时默认开启。'
        : esc(hostConfig.startupError || '为当前 Windows 用户自动启动美化层'),
      hostConfig.preview,
      hostConfig.startup,
    );
  const externalWindows = () =>
    switcher(
      '美化其他应用的标题栏',
      'styleWindows',
      statusInfo.build >= 22000
        ? '为支持的系统标题栏调整配色和圆角，退出时还原'
        : '此功能需要 Windows 11。内置窗口已使用三色按钮。',
      statusInfo.build < 22000,
    );
  const sectionsUI = {
    account: () => {
      const folders = account?.clouds || [];
      return `<div class="setAccount"><i>${avatar()}</i><h2>${esc(username())}</h2><small>Windows 用户</small></div>` +
        group(
          `<button class="setRow setMicrosoft" data-pref="microsoft"><i></i><span>管理 Microsoft 账户<small>在浏览器中打开账户主页</small></span>${icon('right',14)}</button>`,
          navigate('privacy'), navigate('advanced')
        ) + heading('OneDrive') +
        group(
          ...folders.map(({name,path},i)=>`<button class="setRow setCloud" data-cloud="${i}">${icon('home',18)}
            <span>${esc(name||'OneDrive')}<small>${esc(path)}</small></span>${icon('right',14)}</button>`),
          folders.length ? '' : `<div class="setRow"><small>${accountError?'未能读取本机 OneDrive 目录。':account?'未检测到本机 OneDrive 目录。':'正在读取本机目录…'}</small></div>`,
          link('pref','onedrive','在浏览器中打开 OneDrive')
        );
    },
    appearance: () =>
      group(
        `<div class="themeChoice">${[
          ['light', '浅色'],
          ['dark', '深色'],
          ['auto', '自动'],
        ]
          .map(
            ([id, label]) =>
              `<button data-theme="${id}" class="${prefs.theme === id ? 'active' : ''}"><div><i></i><i></i></div>${label}</button>`,
          )
          .join('')}</div>`,
      ) +
      group(
        `<div class="setRow"><span>强调色</span><div class="swatches">${accents.map((c) => `<button aria-label="强调色 ${c}" data-accent="${c}" style="background:${c}">${prefs.accent === c ? icon('check', 14) : ''}</button>`).join('')}</div></div>`,
        range('液态玻璃强度','glassStrength',0,100,'%'),
        switcher('Mac 风格鼠标指针','macPointer',hostConfig.preview?'预览时只在 nearlyMac 窗口内显示':'运行时临时替换 Windows 普通箭头，最小化或退出时恢复'),
        switcher('摇动鼠标指针以定位','shakePointer','快速来回晃动鼠标时，将 Mac 风格箭头临时放大到 3 倍'),
        switcher('降低透明度', 'opaque','优先使用实色背景，提高文字对比度'),
        switcher('跟随 Windows 透明效果','followTransparency','系统关闭透明效果时，自动为 nearlyMac 使用实色背景'),
        switcher('减弱动态效果', 'reduce'),
        switcher('跟随 Windows 减弱动态效果','followMotion',systemReducedMotion()?'Windows 已关闭动画。开启此项会暂停窗口过渡。':'按 Windows 原有偏好判断，忽略程序坞临时关闭的动画。'),
      ) +
      group(iconStyle(), externalWindows()) +
      group(login()),
    wall: () => {
      const tiles=ids=>ids.map(id=>`<button data-wall="${id}" class="${id===prefs.wall?'active':''}"><div style="background-image:${esc(wallCSS(id,true))}"></div>${esc(walls[id])}</button>`).join('');
      return `<div class="wallView" style="background-image:${esc(wallCSS(prefs.wall))}"><div>${esc(walls[prefs.wall]||walls.coast)}</div></div>`+
        group(range('墙纸暗度','dim',0,85,'%'),switcher('跟随深浅外观','pairedWall','仅明暗配对系列随外观切换，光屿系列保持原色'))+
        '<h3>光屿 · 6K</h3><div class="wallGrid">'+tiles(Object.keys(guangyuNames))+'</div>'+
        '<h3>nearlyMac · 明暗配对</h3><div class="wallGrid">'+tiles(Object.keys(wallpaperNames))+'</div>'+
        '<h3>更多墙纸与自选照片</h3><div class="wallGrid">'+tiles(['coast','wave','dusk','mist',...(wallObject?['custom']:[])])+
        '<button data-custom><div>'+icon('plus',26)+'</div>添加照片…</button></div><input hidden type="file" accept="image/jpeg,image/png,image/webp,image/avif">';
    },
    dock: () =>
      heading('台前调度')+group(
        switcher('台前调度','stageManager','在左侧点按最近的窗口即可切换。按住 Shift 点按内置窗口可加入当前组。'),
        switcher('显示最近使用的应用','stageRecent','关闭后，将指针移动到屏幕左边缘即可显示。',!prefs.stageManager),
        switcher('包括 Windows 窗口','stageWindows','显示主屏幕上的应用缩略图，保留 Windows 自身的窗口状态。',!prefs.stageManager)
      )+
      heading('程序坞') + group(
        range('图标大小','scale',36,86,' px'),
        switcher('放大','grow'),
        range('放大幅度','growAmount',15,85,'%'),
        range('背景不透明度','dockOpacity',15,95,'%'),
        switcher('自动隐藏和显示程序坞','autoHide'),
        switcher('显示已打开应用的指示灯','indicators'),
        switcher('显示正在运行的 Windows 窗口','showRunning'),
        switcher('Windows 窗口使用程序坞动画','windowsMotion','在主屏幕上打开、最小化或还原窗口时显示过渡。减弱动态效果优先。'),
        switcher('在其他窗口前显示程序坞','shellBars','菜单栏留在桌面层。最大化或全屏时两栏自动隐藏，可从屏幕上下边缘唤出。'),
        switcher('临时关闭 Windows 动画','pauseAnimations',hostConfig.preview?'预览模式保留 Windows 原设置':'避免系统动画与程序坞重叠。最小化美化层或退出时恢复。',!!hostConfig.preview||!prefs.shellBars),
        switcher('临时隐藏 Windows 任务栏','hideTaskbar',hostConfig.preview?'预览模式保留 Windows 原设置':'隐藏各屏幕任务栏。可从通知区域的「…」切回 Windows。',!!hostConfig.preview||!prefs.shellBars),
      ) + heading('桌面') + group(
        switcher('显示桌面图标','icons'),
        range('图标大小','desktopSize',48,94,' px'),
        switcher('单击打开桌面项目','singleClick'),
        switcher('显示小组件','widgets'), navigate('widgets'), navigate('launch')
      ) + group(`<button class="setRow" data-reset>还原默认程序坞布局 ${icon('refresh',15)}</button>`) +
      '<p>在启动台中右键点按应用可将它保留在程序坞中。右键点按程序坞图标可以移除固定项目。</p>',
    widgets: () =>
      group(switcher('在桌面上显示小组件','widgets'),range('组件大小','widgetSize',130,190,' px')) +
      heading('桌面小组件') + group(
        switcher('时钟','widgetClock'), switcher('日历','widgetMonth'),
        switcher('天气','widgetWeather'), switcher('提醒事项','widgetReminders'), switcher('便签','widgetSticky')
      ) + '<p>点按桌面小组件可打开相应的应用。</p>',
    launch: () =>
      group(iconStyle(),range('每行应用数量','launchCols',5,9,' 列')) +
      heading('应用列表') + '<p>Windows 应用、帮助文档和工具都在“windows开始菜单”抽屉中。打开抽屉后，可以把常用应用直接拖到程序坞。</p>',
    finder: () =>
      `<div class="setFinderHead">${appIcon('finder')}<div><b>访达</b><small>浏览本机文件、磁盘和 OneDrive 目录</small></div></div>`+
      group(switcher('显示隐藏的文件和文件夹','showHidden'),switcher('默认以列表显示','finderList'))+
      heading('nearlyMac 个人文件夹')+group('<button class="setRow" data-library><span>在访达中查看<small>'+esc(hostConfig.library || hostConfig.libraryError)+'</small></span>'+icon('right',15)+'</button>')+
      group(navigate('account'),navigate('storage')),
    center: () =>
      heading('菜单栏') + group(
        switcher('显示声音','statusSound'), switcher('显示网络','statusNetwork'), switcher('显示通知中心','statusNotifications'),
        switcher('显示 Windows 托盘图标','trayIcons'), range('托盘图标数量','trayCount',1,10,' 个')
      ) + heading('时钟') + group(
        switcher('显示日期','dateVisible'),switcher('使用 24 小时制','clock24'),switcher('显示秒数','seconds')
      ) + group(navigate('dock'),navigate('audio'),navigate('network')),
    general: () =>
      group(navigate('about'),navigate('account'),navigate('storage'),navigate('launch'))+
      heading('登录项')+group(login())+
      heading('语言与地区')+group('<div class="setRow">当前语言<span>'+esc(navigator.language)+'</span></div>',
        '<div class="setRow">时区<span>'+esc(Intl.DateTimeFormat().resolvedOptions().timeZone)+'</span></div>')+
      group(navigate('privacy'),navigate('advanced')),
    notifications: () =>
      group(switcher('专注模式','quiet','静音 nearlyMac 通知横幅。通知中心仍会保留记录。'),
        switcher('在菜单栏中显示通知中心','statusNotifications'),
        switcher('显示通知预览','notificationPreview','关闭后，横幅只显示应用名称。'),
        navigate('center'),navigate('widgets')),
    display: () => '<div data-native="display"></div>'+group(navigate('wall')),
    audio: () => '<div data-native="audio"></div>',
    power: () => '<div data-native="power"></div>',
    storage: () => '<div data-native="storage"></div>'+group(navigate('finder')),
    network: () => '<div data-native="network"></div>',
    devices: () =>
      heading('快捷键')+group(
        switcher('显示桌面　Win + D','hotDesktop','切换到 nearlyMac 桌面',!!hostConfig.preview),
        switcher('切换应用　Alt + Tab','hotSwitch','需开启外部菜单栏和程序坞。最小化后使用 Windows 切换器。',!!hostConfig.preview)
      )+(hostConfig.preview?'<p>预览模式下全局快捷键不生效。请正常启动 nearlyMac 后进行设置。</p>':'')+
      '<div data-native="input"></div>',
    privacy: () =>
      group(switcher('显示后台应用图标','trayIcons'),switcher('桌面天气联网更新','widgetWeather','从 Open-Meteo 请求所选城市的天气'))+
      heading('本机数据')+group(navigate('finder'),navigate('storage'),navigate('account'))+
      '<p>设备权限、Windows 登录和系统安全由 Windows 管理。可从“Windows 管理”选择需要的外部控制项。</p>',
    advanced: () =>
      '<p>下列项目由 Windows 单独管理。点按只会显示说明，选择“打开 Windows 设置”后才会离开 nearlyMac。</p>'+
      heading('系统和应用')+group(link('os','windowsupdate','软件更新'),link('os','apps','卸载应用'),link('pref','startup','其他启动项'),link('pref','defaultApps','系统默认应用'),link('os','accessibility','辅助功能'),link('os','time','系统日期与时间'),link('pref','language','系统语言'),link('pref','region','地区格式'))+
      heading('账户与安全')+controls(['account','Windows 账户信息'],['signIn','登录选项'],['sync','同步设置'],['backup','备份'],['security','安全中心'],['camera','相机权限'],['microphone','麦克风权限'],['location','位置权限'])+
      heading('硬件与网络')+group(link('os','printers','打印机'),link('pref','touchpad','触控板'),link('pref','proxy','系统代理'),link('pref','vpn','VPN'),link('os','taskbar','系统任务栏'))+
      heading('其他')+controls(['clipboard','剪贴板历史'],['focus','Windows 免打扰'],['lock','锁屏界面'],['multitask','系统多任务处理']),
    about: () =>
      `<div class="aboutLogo">${appIcon('computer')}<h2>nearlyMac 桌面</h2><p>版本 0.3.5</p></div>` +
      group(
        `<div class="setRow">操作系统<span>${esc(statusInfo.os || 'Windows')} · ${Number(statusInfo.build)}</span></div>
        <div class="setRow">显示分辨率<span>${Math.round(screen.width * devicePixelRatio)} × ${Math.round(screen.height * devicePixelRatio)}</span></div>`,
        navigate('display'),navigate('storage'),
        link('app-data','open','打开应用资料文件夹')
      ) +
      '<p>从启动台退出美化层即可返回 Windows。你可以在“通用”中设置登录时是否自动启动 nearlyMac。</p>'+
      '<p>Safari 风格浏览器使用 Microsoft Edge WebView2。备忘录、日历和个性化设置保存在本机。</p>',
  };

  function render() {
    $('.settingsApp header b',root).textContent=sections[active][0];
    $$('[data-tab]',root).forEach(b=>b.classList.toggle('chosen',b.dataset.tab===active));
    $$('[data-history]',root).forEach(b=>b.disabled=!history[index+Number(b.dataset.history)]);
    page.innerHTML=sectionsUI[active]();
    const host=$('[data-native]',page);
    if(host){
      const mode=host.dataset.native;
      if(mode==='display')mountDisplay(host);
      else if(mode==='network')mountNetwork(host);
      else if(mode==='storage')mountStorage(host);
      else mountDevices(host,mode);
    }
    const term=search.value.trim().toLowerCase();
    if(term){
      const row=$$('.setRow, h3',page).find(el=>el.textContent.toLowerCase().includes(term));
      if(row){
        row.classList.add('setFound');
        row.scrollIntoView({block:'nearest'});
      }
    }
  }
  function visit(key,push=true,keepFilter=false){
    if(!Object.hasOwn(sections,key))key='appearance';
    if(!keepFilter){
      search.value='';
      for(const b of $$('[data-tab]',root))b.hidden=false;
    }
    if(push&&active!==key){
      history.splice(++index);history.push(key);
    }
    active=key;
    page.scrollTop=0;render();
    if(!keepFilter)$('.setChooser .chosen',root)?.scrollIntoView({block:'nearest'});
  }
  root.addEventListener('click',e=>{if(e.target.closest('[data-library]'))openApp('finder','home');});
  root.goto=key=>visit(key);
  visit(initial);
  root.addEventListener('dispose',()=>{disposed=true;},{once:true});
  async function fetchAccount(){
    try{account=await rpc('account');}
    catch{accountError=true;}
    if(disposed)return;
    $('.profile',root).innerHTML=profile();
    if(active==='account')render();
  }
  fetchAccount();
  search.addEventListener('input',()=>{
    const term=search.value.trim().toLowerCase();
    const matches=$$('[data-tab]',root).filter(b=>{
      const key=b.dataset.tab;
      const title=sections[key][0]+' '+sections[key][3]+' '+sectionsUI[key]().replace(/<[^>]*>/g,' ');
      b.hidden=!!term&&!title.toLowerCase().includes(term);
      return !b.hidden;
    });
    if(!matches.length){
      page.innerHTML='<div class="setNoMatch">'+icon('search',30)+'<h3>没有匹配的设置</h3></div>';
      $('.settingsApp header b',root).textContent='搜索结果';
    }else if(term)visit(matches[0].dataset.tab,true,true);
    else visit(active);
  });
  root.addEventListener('keydown',e=>{
    if(e.isComposing)return;
    if(e.ctrlKey&&e.key==='f'){e.preventDefault();search.focus();search.select();}
    if(e.key==='Escape'&&search.value){e.stopPropagation();visit(active);}
  });
  root.addEventListener('click',e=>{
    const b=e.target.closest('button');
    if(!b)return;
    const d=b.dataset;
    if(d.tab)visit(d.tab,true,true);
    if(d.go)visit(d.go);
    if(d.appData==='open')rpc('desktop.openAppData').catch(toast);
    if(d.history)visit(history[(index+=Number(d.history))],false);
    if(d.os||d.pref){
      const run=()=>d.os?systemOpen(d.os):rpc('preferences',{id:d.pref}).catch(toast);
      if(active==='advanced'){
        const rect=b.getBoundingClientRect();
        menu([[b.textContent.trim(),()=>{},'由 Windows 管理'],'-',['打开 Windows 设置',run],['取消',()=>{}]],rect.left+22,rect.bottom,b);
      }else if(['onedrive','microsoft'].includes(d.pref))run();
    }
    if(d.cloud!=null){
      const folder=account?.clouds?.[Number(d.cloud)];
      if(folder?.path)openApp('finder',folder.path);
    }
    if('custom' in d)$('input[type=file]',root).click();
    for(const k of ['wall','accent','theme']){
      if(d[k]){setPref(k,d[k]);render();}
    }
    if('reset' in d){
      for(const k of ['hide','extras','scale','grow','growAmount','dockOpacity','autoHide','showRunning','indicators']){
        setPref(k,defaults[k]);
      }
      setPref('order',[]);
      render();
    }
  });
  page.addEventListener('input',async e=>{
    const el=e.target,k=el.dataset.bind;
    if(el.type==='file'&&el.files[0]){
      await loadWallpaper(el.files[0]);
      if(!disposed)render();
    }
    if(!k)return;
    if(k==='startup'){
      el.disabled=true;
      try{
        hostConfig.startup=await rpc('startup',{enabled:el.checked});
        hostConfig.startupError=null;
      }catch(err){toast(err);}
      if(!disposed)render();
    }else if(el.type==='range'){
      const output=el.nextElementSibling;
      output.textContent=el.value+output.dataset.unit;
      setPref(k,+el.value);
    }else {
      setPref(k,el.type==='checkbox'?el.checked:el.value);
      if(k==='pairedWall'||k==='stageManager'||k==='shellBars')render();
    }
  });
}

let tabSequence = 0;
function mountSafari(root, initial) {
  const tabs = new Map();
  let current,
    visible = false,
    lastLayout = '';
  let favorites = read('favorites', [
    { title: 'Apple', url: 'https://www.apple.com.cn/', color: '#292929' },
    { title: 'Bing', url: 'https://www.bing.com/', color: '#079b9a' },
    { title: '百度', url: 'https://www.baidu.com/', color: '#3054ed' },
    { title: '知乎', url: 'https://www.zhihu.com/', color: '#197bff' },
    { title: '哔哩哔哩', url: 'https://www.bilibili.com/', color: '#fb7299' },
    { title: 'GitHub', url: 'https://github.com/', color: '#262832' },
    { title: '微软', url: 'https://www.microsoft.com/zh-cn/', color: '#028ddb' },
    { title: 'Rust', url: 'https://www.rust-lang.org/', color: '#b8542e' },
  ]);
  const button = (act, ic, label) =>
    `<button data-web="${act}" title="${label}" aria-label="${label}">${icon(ic)}</button>`;
  root.innerHTML = `<div class="safariApp"><header data-drag>${traffic()}
     ${button('back', 'left', '后退')}${button('forward', 'right', '前进')}${button('home', 'home', '起始页')}
     <div class="address">${icon('search', 15)}<input placeholder="搜索或输入网站名称" spellcheck="false" aria-label="网页地址">${button('reload', 'refresh', '重新载入')}</div>
     ${button('downloads', 'download', '在访达中查看下载')}${button('star', 'star', '添加或移除个人收藏')}${button('plus', 'plus', '新建标签页')}${button('tabs', 'tabs', '显示所有标签页')}</header>
     <nav class="tabs"></nav><main class="website"></main></div>`;
  const addr = $('.address input', root),
    bar = $('.tabs', root),
    site = $('.website', root);
  const control = (key) => $(`[data-web="${key}"]`, root);
  const bounds = () => {
    const { x, y, width: w, height: h } = site.getBoundingClientRect();
    // The native child WebView sits above HTML. Leave a small pointer target
    // and make space for the Dock while it is actually raised in a preview.
    const cls=document.body.classList;
    const gap=cls.contains('local-full')?(cls.contains('local-dock')?(baseSize+22)*4/3+9:4):0;
    return { x, y, w, h:Math.max(1,Math.min(h,innerHeight-y-gap)) };
  };
  root.placeWeb = (show) => {
    visible = show;
    const id = visible && current?.url ? current.id : 0;
    const data = id ? { id, ...bounds() } : { id };
    const layout = JSON.stringify(data);
    if (lastLayout !== layout) {
      rpc('web.layout', data);
      lastLayout = layout;
    }
  };
  const ro = new ResizeObserver(() => syncWeb());
  ro.observe(site);
  root.addEventListener('dispose', () => {
    ro.disconnect();
    window.webUpdate = undefined;
    rpc('web.clear');
  });
  function renderBar() {
    bar.innerHTML = [...tabs.values()]
      .map(
        (t) =>
          `<button data-tab="${t.id}" class="${t === current ? 'chosen' : ''}" title="${esc(t.title)}"><i data-close="${t.id}">${icon('x', 13)}</i>${icon(t.url ? 'globe' : 'home', 14)}<span>${esc(t.title)}</span></button>`,
      )
      .join('');
    for (const key of ['back', 'forward']) control(key).disabled = !current[key];
    control('reload').disabled = control('star').disabled = !current.url;
    $('.tabs .chosen', root)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    control('star').classList.toggle(
      'marked',
      favorites.some((f) => f.url === current.url),
    );
    if (document.activeElement !== addr) addr.value = current.url;
    $('.address', root).classList.toggle('busy', !!current.loading);
    $('.address>svg', root).outerHTML = icon(current.url ? 'globe' : 'search', 15);
  }
  function display(t) {
    current = t;
    addr.value = t.url;
    renderBar();
    site.classList.toggle('start', !t.url);
    if (!t.url) {
      site.innerHTML = `<article><h2>个人收藏</h2><div class="favorites">${favorites.map((f, i) => `<button data-fav="${i}" title="${esc(f.url)}"><i style="background:${f.color}">${f.title === 'Apple' ? icon('apple', 38) : esc(f.title.slice(0, 1).toUpperCase())}</i><span>${esc(f.title)}</span></button>`).join('')}</div>
      <h2>常用页面</h2><div class="webLinks"><button data-local="download">${appIcon('download')}下载项目</button><button data-local="finder">${appIcon('finder')}个人文件夹</button><button data-local="notes">${appIcon('notes')}备忘录</button></div></article>`;
    } else {
      site.innerHTML = `<div class="webWait">${appIcon('safari')}<strong>${esc(t.title)}</strong></div>`;
    }
    if (!t.url) addr.focus();
    syncWeb();
  }
  async function navigate(query) {
    const value = query.trim();
    if (!value) return;
    let url;
    try {
      const input = /^https?:\/\//i.test(value)
        ? value
        : /^(?:localhost|[\w\u0080-\uFFFF-]+(?:\.[\w\u0080-\uFFFF-]+)+)(?::\d+)?(?:[/?#]|$)/i.test(value)
          ? 'https://' + value
          : 'https://www.bing.com/search?q=' + encodeURIComponent(value);
      url = new URL(input);
    } catch {
      return toast('无效网址');
    }
    const t = current,
      prev = t.url;
    t.url = url.href;
    t.title = url.hostname;
    t.loading = true;
    addr.blur();
    display(t);
    try {
      await rpc('web.navigate', { id: t.id, url: t.url, show: visible, ...bounds() });
    } catch (err) {
      t.url = prev;
      t.title = '起始页';
      t.loading = false;
      if (t === current) display(t);
      toast(err);
    }
  }
  function newTab(q = '') {
    if (tabs.size >= 12) return toast('最多打开 12 个标签页');
    const t = { id: ++tabSequence, url: '', title: '起始页' };
    tabs.set(t.id, t);
    display(t);
    if (q) navigate(q);
    else addr.focus();
  }
  root.goto = newTab;
  function closeTab(id) {
    const all = [...tabs.keys()],
      pos = all.indexOf(id);
    tabs.delete(id);
    rpc('web.close', { id });
    if (!tabs.size) return winAction(root, 'close');
    if (id === current.id) display(tabs.get(all[pos + 1] || all[pos - 1]));
    else renderBar();
  }
  window.webUpdate = (update) => {
    const tab = tabs.get(update.id);
    if (!tab) return;
    if (update.download) {
      const downloads = control('downloads');
      downloads.title = update.download + ' · 在访达中查看';
      downloads.classList.add('marked');
      notifyLocal('safari',update.download);
      return;
    }
    if (update.newTab) {
      if (tab === current && visible) newTab(update.newTab);
      return;
    }
    Object.assign(tab, update);
    if (!tab.title) tab.title = tab.url;
    if (tab === current && $('.webWait strong', root)) $('.webWait strong', root).textContent = tab.title;
    renderBar();
  };
  addr.onfocus = () => addr.select();
  addr.onblur = () => (addr.value = current.url);
  addr.onkeydown = (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') navigate(addr.value);
    if (e.key === 'Escape') addr.blur();
  };
  root.addEventListener('click', (e) => {
    const el = e.target.closest('button');
    if (!el) return;
    const d = el.dataset,
      close = e.target.closest('[data-close]');
    if (close) return closeTab(+close.dataset.close);
    if (d.tab) return display(tabs.get(+d.tab));
    if (d.local) return openApp(d.local);
    if (d.fav) return navigate(favorites[+d.fav].url);
    switch (d.web) {
      case 'downloads':
        el.classList.remove('marked');
        el.title = '在访达中查看下载';
        return openApp('finder', 'downloads');
      case 'plus':
        return newTab();
      case 'home':
        rpc('web.close', { id: current.id });
        Object.assign(current, { url: '', title: '起始页', back: false, forward: false, loading: false });
        return display(current);
      case 'tabs': {
        const r = el.getBoundingClientRect();
        return menu(
          [...tabs.values()].map((t) => [t.title.slice(0, 31), () => display(t), t === current ? '✓' : '']),
          r.x - 150,
          r.bottom + 4,
        );
      }
      case 'star': {
        const found = favorites.findIndex((f) => f.url === current.url);
        if (found < 0)
          favorites.push({ title: current.title.slice(0, 40), url: current.url, color: prefs.accent });
        else favorites.splice(found, 1);
        save('favorites', favorites);
        renderBar();
        return;
      }
      case 'reload':
      case 'back':
      case 'forward':
        return rpc('web.' + d.web, { id: current.id });
    }
  });
  newTab(initial);
}
