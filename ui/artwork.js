// Standalone SVGs work at the different sizes used by Spotlight, Dock and Launchpad.
// Raw shell images are always untrusted. Never put an application name or ID into an
// attribute, selector, or URL, and never fetch anything from outside the application.
(() => {
  'use strict';
  const records = new Map();
  let next = 0;
  const tile = 'M35 3H65C77 3 84 5 90 11S97 24 97 35V65C97 77 95 84 89 90S76 97 65 97H35C23 97 16 95 10 89S3 76 3 65V35C3 23 5 16 11 10S24 3 35 3Z';
  const pearl = ['#ffffff', '#f9fafc', '#dce1ea'];
  const charcoal = ['#484952', '#23252a', '#111216'];
  const valid = src => typeof src === 'string' && src.length < 524288 &&
    /^data:image\/(?:x-icon|png|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/]+={0,2}$/.test(src);
  const path = (d, fill, extra = '') => `<path fill="${fill}" d="${d}" ${extra}/>`;
  const disc = (x,y,r,fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
  const rect = (x,y,w,h,r,fill) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
  const line = (d,c,w) => path(d,'none',`stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"`);
  const group = (t,s) => `<g transform="${t}">${s}</g>`;
  const repeat = (n,fn) => Array.from({length:n},(_,i)=>fn(i)).join('');
  const letter = (s,size,fill,x=50,y=50,weight=650) =>
    `<text x="${x}" y="${y + size*.354}" text-anchor="middle" fill="${fill}" font-family="Segoe UI,Microsoft YaHei UI,sans-serif" font-weight="${weight}" font-size="${size}" style="letter-spacing:normal">${esc(s)}</text>`;

  const adobe = [
    [/photoshop|^ps(?:\s*\d+)?$/i, 'Ps','#001e36','#31a8ff'], [/illustrator/i,'Ai','#330000','#ff9a00'],
    [/after effects/i,'Ae','#00005b','#9999ff'], [/premiere pro/i,'Pr','#00005b','#9999ff'],
    [/lightroom/i,'Lr','#001e36','#31a8ff'], [/indesign/i,'Id','#49021f','#ff3366'],
    [/audition/i,'Au','#00005b','#9999ff'], [/adobe media encoder/i,'Me','#00005b','#9999ff'],
    [/dreamweaver/i,'Dw','#470137','#ff61f6'], [/adobe xd/i,'Xd','#470137','#ff61f6'],
  ];
  const office = [
    [/\bword\b/i,'W',['#52adff','#226bd7','#153e91','#0d2f73']],
    [/\bexcel\b/i,'X',['#48c38a','#199866','#137347','#0d4c30']],
    [/\bpowerpoint\b/i,'P',['#ff996a','#fa734d','#de4c2b','#a63019']],
    [/\boutlook\b/i,'O',['#40bcff','#0098ed','#0072c6','#014891']],
    [/\bonenote\b/i,'N',['#c17cfb','#a546d6','#8525ba','#61198d']],
    [/\baccess\b/i,'A',['#f98b93','#df5261','#b92f43','#92172d']],
    [/\bpublisher\b/i,'P',['#4bd8ca','#139589','#027f77','#064d4b']],
  ];
  const brands = [
    [/^(?:网易云音乐|网易云|netease cloud music|cloudmusic)/i,'netease'],
    [/^(?:qq音乐|qqmusic|qq music)/i,'qqmusic'],
    [/^(?:腾讯\s*)?qq(?:nt|频道)?(?:$|[ .(\d])/i,'qq'],
    [/^(?:企业微信|wecom)/i,'wecom'],[/^(?:钉钉|dingtalk)/i,'dingtalk'],
    [/^(?:腾讯会议|voov meeting|zoom(?: workplace)?\b)/i,'zoom'],
    [/^(?:mozilla )?firefox|火狐浏览器/i,'firefox'],
    [/^opera(?:\s|$)/i,'opera'],[/^brave(?:\s|$)/i,'brave'],
    [/^chromium/i,'chromium'],[/^(?:微软|microsoft )?edge(?:\.exe| webview2)/i,'edge'],
    [/^wps|金山文档/i,'wps'], [/^(?:microsoft )?teams\b/i,'teams'],
    [/^(?:microsoft )?onedrive\b/i,'onedrive'],
    [/^(?:windows )?powershell|^pwsh\b/i,'powershell'],
    [/^(?:windows )?(?:安全中心|defender|security)|^防火墙/i,'security'],
    [/^(?:windows )?(?:任务管理器|task manager|taskmgr)\b|^任务管理器/i,'taskmgr'],
    [/^(?:截图工具|截图和草图|snipping tool|snip & sketch)/i,'snip'],
    [/^(?:文件资源管理器|资源管理器|windows explorer|file explorer|explorer$)/i,'explorer'],
    [/^(?:控制面板|control panel|设备管理器|device manager)/i,'controls'],
    [/^(?:注册表编辑器|registry editor|regedit)/i,'registry'],
    [/^(?:microsoft|windows) (?:store|应用商店)|^微软商店/i,'mstore'],
    [/^(?:microsoft )?(?:photos|照片|相册)$/i,'photos'],
    [/^(?:microsoft )?(?:sticky notes|便笺|便签)$/i,'notes'],
    [/^(?:windows )?(?:media player|媒体播放器)$/i,'media'],
    [/^(?:spotify|声破天)/i,'spotify'],[/^steam(?:\s|$)/i,'steam'],
    [/^discord\b/i,'discord'],[/^vlc\b/i,'vlc'],
    [/^visual studio(?! code)/i,'visualstudio'],
    [/^(?:winrar|7-zip|bandizip|好压|360压缩)/i,'archive'],
    [/^(?:windows )?(?:remote desktop|远程桌面)/i,'remote'],
    [/^(?:microsoft )?to do\b/i,'todo'],
    [/\bchatgpt\b/i,'chatgpt'], [/\bgithub(?: desktop)?\b/i,'github'],
    [/^(?:微信|wechat|weixin)(?:\s|$|\()/i,'wechat'],
    [/(?:^| - )(?:microsoft )?edge(?:$| (?:dev|beta|canary)|浏览器)/i,'edge'],
    [/\b(?:google )?chrome\b|谷歌浏览器/i,'chrome'],
    [/visual studio code|\bvs ?code\b/i,'vscode'],
    [/\b(?:acrobat|adobe reader)\b/i,'acrobat'],
    [/^adobe(?: creative cloud)?$/i,'adobe'],
    [/^(?:microsoft )?(?:365|office)\b/i,'office'],
    [/^telegram\b/i,'telegram'], [/^notion$/i,'notion'],
    [/^(?:windows )?(?:终端|terminal|命令提示符|cmd)(?:\b|\s|$)/i,'terminal'],
    [/^(?:windows )?(?:记事本|notepad)$/i,'text'],
    [/^(?:windows )?(?:计算器|calculator)$/i,'calculator'],
    [/^(?:windows )?(?:时钟|clock)$/i,'clock'],
    [/^(?:windows )?(?:设置|settings)$/i,'settings'],
    [/^(?:windows )?(?:画图|paint)$/i,'paint'],
    [/^(?:windows )?(?:相机|camera)$/i,'camera'],
  ];
  function brand(name) {
    name=name.replace(/\.exe$/i,'');
    const process={winword:'Word',msaccess:'Access',powerpnt:'PowerPoint',wt:'Windows Terminal',msedge:'Edge',
      mspaint:'Paint',snippingtool:'Snipping Tool',applicationframehost:'Windows',code:'Visual Studio Code'};
    if(Object.hasOwn(process,name.toLowerCase()))name=process[name.toLowerCase()];
    const product = adobe.find(row=>row[0].test(name));
    if (product) return {type:'adobeProduct',product};
    if (/^(?:(?:microsoft|office|365)\s+)*(word|excel|powerpoint|outlook|onenote|access|publisher)(\s|$|\()/i.test(name)) {
      const suite = office.find(row=>row[0].test(name));
      if (suite) return {type:'msProduct',product:suite};
    }
    const match = brands.find(row=>row[0].test(name));
    return match && {type:match[1]};
  }
  function initials(name) {
    const cleaned = name.replace(/^(?:(?:Microsoft|Adobe|Windows|Google|Intel|NVIDIA|AMD|官方版|启动)\s+)+/i,'');
    const words = cleaned.match(/[\p{L}\d]+/gu) || ['App'];
    const first = Array.from(words[0])[0];
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(first))return first;
    const second = words[1] && /^[a-z]/i.test(words[1]) ? words[1][0].toUpperCase() :
      words[0].slice(1).match(/[A-Z]/)?.[0] || '';
    return Array.from(first.toUpperCase()+second).slice(0,2).join('');
  }
  function palette(name) {
    const pairs = [
      ['#68c4ff','#2580ed','#1d4ab8'], ['#b490ff','#7a50e7','#5634b5'],
      ['#ffb070','#f77432','#dc4820'], ['#57dfe1','#13afa9','#09757d'],
      ['#ff8fa8','#f63c69','#c81547'], ['#66de91','#16b669','#08754b'],
      ['#88acfe','#536bea','#3241ac'], ['#ed98ef','#c456c4','#862da8']
    ];
    let hash=0;
    for(const c of name)hash=(Math.imul(hash,31)+c.codePointAt(0))>>>0;
    return pairs[hash%pairs.length];
  }
  // Unknown software in the vector theme gets a name mark. The small pictogram
  // distinguishes, for example, a program from its updater or manual.
  function badge(name) {
    let drawing='';
    if(/卸载|移除|uninstall|remove\b/i.test(name))
      drawing=line('M44 74L56 86M56 74L44 86','#fff',3.3);
    else if(/更新|升级|update|upgrade/i.test(name))
      drawing=line('M58 78a8 8 0 1 0-1 7M51 78H58V71','#fff',2.8);
    else if(/帮助|文档|说明|手册|help|readme|manual|\.pdf\b/i.test(name))
      drawing=line('M38 74Q44 72 50 76Q56 72 62 74V86Q56 84 50 87Q44 84 38 86ZM50 76V87','#fff',2.3);
    else if(/安装|setup|install/i.test(name))
      drawing=line('M50 71V82M44 77L50 83L56 77M40 87H60','#fff',2.5);
    else if(/设置|配置|管理|工具|config|manager|utility|tools?/i.test(name))
      drawing=line('M39 76H61M39 84H61M45 73V79M55 81V87','#fff',2.5);
    return drawing;
  }

  function draw(name, known, source, pending) {
    const key='la'+(++next), defs=[];
    function gradient(colors,diagonal=false) {
      const id=key+'g'+defs.length;
      const stops=colors.map((c,i)=>`<stop offset="${i/(colors.length-1)}" stop-color="${c}"/>`).join('');
      defs.push(`<linearGradient id="${id}" x2="${diagonal?.55:0}" y2="1">${stops}</linearGradient>`);
      return 'url(#'+id+')';
    }
    let bg=pearl, art='';
    switch(known?.type) {
      case 'qq': {
        const oval=(x,y,w,h,fill)=>`<ellipse cx="${x}" cy="${y}" rx="${w}" ry="${h}" fill="${fill}"/>`;
        const gold=gradient(['#ffe35d','#ffa613']),ink=gradient(['#323142','#09090e','#040508']);
        art=oval(35,81,18,6,gold)+oval(65,81,18,6,gold)+
          path('M25 42C24 23 34 12 50 12S76 23 75 42L78 53C88 64 87 80 81 74L75 68C66 89 34 89 25 68L19 74C13 80 12 64 22 53Z',ink)+
          oval(50,60,21,21,'#fff')+oval(43,32,5,8,'#fff')+oval(57,32,5,8,'#fff')+
          oval(45,34,2,3,'#15141c')+oval(55,34,2,3,'#15141c')+
          path('M33 44Q50 34 67 44Q50 55 33 44Z',gold)+
          path('M23 45Q50 54 77 45L79 54Q68 59 42 58L40 72L29 69L32 57L21 54Z',gradient(['#ff4a42','#df0d2b','#be0322']));
        break;
      }
      case 'netease':
        bg=['#ff5b56','#f42b35','#d40526'];
        art=line('M47 22C26 23 13 44 20 64C27 86 55 91 73 75C89 62 86 38 71 32C59 26 45 38 41 47C35 59 45 68 55 64C67 59 59 47 54 39C48 27 52 16 62 15','#fff',6.3);
        break;
      case 'qqmusic':
        art=disc(48,53,35,gradient(['#ffe842','#ffb900']))+
          path('M37 67Q34 61 39 56Q43 51 51 50L58 17Q59 12 64 15L86 31L82 43L65 32L59 60Q57 73 46 75Q39 75 37 67Z',gradient(['#40e592','#00bc62','#00ac59']))+
          line('M24 50Q26 34 43 31','#fff9',4);
        break;
      case 'wecom':
        bg=['#50b0ff','#1878ff','#1251cc'];
        art=path('M18 45Q50 65 84 44Q75 69 44 69L27 80L29 65Q17 59 18 45Z','#fff')+
          path('M16 40Q26 14 65 19L57 34Q38 32 16 40Z','#ffcf36')+
          path('M39 42Q58 47 84 25Q81 42 61 48Z','#fff');
        break;
      case 'dingtalk':
        bg=['#3bbaff','#168dff','#0068dc'];
        art=path('M14 19L81 35L65 61H72L43 90L48 67H35L44 56L30 51Q25 49 24 43L49 48L24 40Q19 37 19 32L48 38L21 30Q17 28 14 19Z','#fff');
        break;
      case 'zoom':
        bg=['#589fff','#297bff','#0958de'];
        art=path('M15 33H50Q60 33 60 43V68H25Q15 68 15 58ZM64 45L84 32V69L64 56Z','#fff');
        break;
      case 'firefox':
        art=disc(50,52,37,gradient(['#822dff','#5921ef','#3917b5']))+
          path('M43 13C62 20 64 35 64 40C76 34 77 26 72 17C96 33 99 68 72 84C47 98 18 85 12 62C6 42 18 27 21 24Q22 32 28 35L39 26L38 35L49 41L36 45C29 47 28 55 36 61Q47 67 57 59C65 74 75 36 43 13Z',gradient(['#ffce17','#ff702c','#fc174d','#a91bdf']))+
          path('M65 53C81 36 52 23 58 9Q93 27 85 59Q78 81 51 87Q75 74 65 53Z',gradient(['#fff03d','#ffae00','#ff5f18','#f02c5a']))+
          path('M13 44Q12 72 42 74Q57 75 62 63Q44 72 31 58Q23 50 35 44Q17 46 21 31Z',gradient(['#fff252','#ff9623','#ff572c']));
        break;
      case 'opera':
        art=path('M50 10A38 40 0 1 1 49.9 10ZM49 21A19 29 0 1 0 49.1 21Z',gradient(['#ff4855','#ef103c','#bd0034']),'fill-rule="evenodd"')+
          path('M52 11C82 15 85 79 53 89C97 84 105 18 52 11Z',gradient(['#e20128','#ff3156','#b90826']));
        break;
      case 'brave': {
        const half=path('M50 13L67 14L75 12L84 25L81 32L87 41L77 74L50 90Z',gradient(['#ff7925','#ff4a11','#e72e11']))+
          path('M50 23L67 20L76 30L66 48L74 57L72 66L61 70L50 62L59 56L57 42L69 36L55 38L50 43Z','#fff')+
          path('M50 66L60 73L50 80Z','#fff');
        art=half+group('translate(100 0) scale(-1 1)',half);break;
      }
      case 'chromium':
        art=group('translate(50 50)',repeat(3,i=>group('rotate('+(i*120)+')',
          path('M-34.64 -20A40 40 0 0 1 34.64 -20H0L-17.32 10Z',['#6099d6','#a2cdfb','#4482c5'][i]))))+
          disc(50,50,21,'#fff')+disc(50,50,17,gradient(['#4d8aca','#2864a4']));
        break;
      case 'wps':
        bg=['#ff6756','#ff3834','#d41227'];
        art=path('M14 27Q16 22 22 22H78Q84 22 86 27L72 72Q69 78 63 78H59Q55 78 53 72L50 58L47 72Q45 78 41 78H37Q31 78 29 72ZM28 34L38 62L45 40H55L62 62L72 34Z','#fff','fill-rule="evenodd"');
        break;
      case 'teams':
        art=disc(71,32,10,'#5059c9')+rect(60,45,28,30,12,'#5059c9')+
          disc(49,27,13,'#8585ec')+rect(29,43,39,39,15,gradient(['#9599f5','#6569d5']))+
          rect(13,32,38,38,6,'#16165345')+rect(11,30,38,38,6,gradient(['#636bde','#373ba3']))+
          path('M20 38H40V43H33V60H27V43H20Z','#fff');
        break;
      case 'onedrive':
        art=disc(55,43,24,gradient(['#0b63b9','#004893']))+disc(34,50,20,'#0179d4')+
          path('M34 38L79 54L81 72H23C7 72 6 46 22 41Z',gradient(['#009aee','#00b9ff']))+
          path('M19 71L61 49C81 38 94 55 86 66Q82 72 75 72H25Z',gradient(['#13aeff','#0572cc'],true));
        break;
      case 'powershell':
        bg=['#559efa','#246ec9','#103f87'];
        art=line('M28 25L53 44L23 66M48 69H71','#163875',10)+line('M28 24L53 43L23 65M48 68H71','#fff',7);
        break;
      case 'security':
        art=path('M50 11L83 23V45Q83 74 50 90Q17 74 17 45V23Z',gradient(['#42bcff','#0985ee','#1453b7']))+
          path('M50 11L83 23V48H50ZM17 48H50V90Q19 75 17 48Z',gradient(['#086ad7','#1b419a']))+
          line('M23 26L50 17L77 26','#fff5',2);
        break;
      case 'taskmgr':
        art=rect(12,18,76,64,7,gradient(['#1f9bf5','#0759cc']))+
          repeat(5,i=>line('M16 '+(28+i*11)+'H84M'+(22+i*14)+' 21V79','#ffffff3d',1))+
          line('M15 60H25L32 42L40 68L55 29L62 51L72 43L84 51','#fff',4);
        break;
      case 'snip':
        art=rect(17,18,66,50,5,'#c7e9fd')+
          path('M44 52L24 16Q21 11 19 17Q20 36 42 60ZM56 52L76 16Q79 11 81 17Q80 36 58 60Z',gradient(['#6a7e92','#2e455c']))+
          line('M34 69L63 37M66 69L37 37','#455977',6)+
          disc(50,51,3,'#fff')+disc(29,73,14,'#028fe5')+disc(71,73,14,'#1070d5')+
          disc(29,73,7,'#f3f5fc')+disc(71,73,7,'#f3f5fc');
        break;
      case 'explorer':
        art=group('translate(7 5) scale(.86)',appIcon('explorer'));break;
      case 'controls':
        art=repeat(3,i=>group('translate(0 '+(i*22)+')',
          rect(17,24,66,8,4,gradient(['#9ca8bd','#c7cad5']))+
          rect(17,24,[22,49,32][i],8,4,gradient(['#70caff','#197afd']))+
          disc([39,66,49][i],29,10.5,'#28354838')+disc([39,66,49][i],27,9.5,gradient(['#fff','#e6e9ef']))));
        break;
      case 'registry':
        art=repeat(4,i=>group('translate('+[27,10,44,27][i]+' '+[31,43,43,15][i]+')',
          path('M0 10L18 0L36 10L18 20Z','#61cbff')+path('M0 10L18 20V40L0 30Z','#1b91f3')+path('M18 20L36 10V30L18 40Z','#0b54b1')));
        break;
      case 'mstore':
        art=line('M35 37V27Q35 13 50 13T65 27V37','#135ebf',5)+rect(16,28,68,57,7,gradient(['#23a1fa','#0754be']))+
          repeat(4,i=>rect(31+(i%2*20),37+Math.floor(i/2)*20,18,18,0,['#f25022','#7fba00','#00b7fe','#ffb900'][i]));
        break;
      case 'spotify':
        bg=charcoal;
        art=disc(50,50,39,gradient(['#47ee82','#1dd85c']))+line('M24 39Q50 30 77 43','#16191a',7.4)+
          line('M26 51Q50 44 72 55','#16191a',6)+line('M30 63Q50 57 68 66','#16191a',5);
        break;
      case 'media':
        bg=['#ffa437','#f0386b','#743fff'];
        art=disc(50,50,34,'#17152a')+path('M42 31L70 50L42 69Z','#fff','stroke="white" stroke-width="3" stroke-linejoin="round"');
        break;
      case 'steam':
        bg=['#192039','#162547','#126fa1'];
        art=line('M9 55L35 68L65 34','#fff',9)+path('M39 55L47 31L69 53L46 66Z','#fff')+
          disc(65,35,20,'#fff')+disc(65,35,15,'#142d53')+disc(65,35,10,'#fff')+
          disc(36,68,13,'#fff')+disc(36,68,10,'#1a4977')+line('M13 58L36 68','#fff',11);
        break;
      case 'discord':
        bg=['#788bff','#5865f2','#4a45d4'];
        art=path('M33 26L39 25L42 30H58L61 25L67 26L78 31Q87 44 87 65Q78 73 68 75L63 68L70 63Q50 73 30 63L37 68L32 75Q22 73 13 65Q13 44 22 31Z','#fff')+
          disc(38,51,6.6,'#5865f2')+disc(62,51,6.6,'#5865f2');
        break;
      case 'vlc':
        art=path('M44 18Q50 11 56 18L76 71L87 79L50 90L13 79L24 71Z',gradient(['#ffba3d','#ff8a06','#e76906']))+
          path('M40 28Q50 34 60 28L64 39Q50 44 36 39ZM31 52Q50 59 69 52L74 65Q50 74 26 65Z','#fff')+
          path('M48 18L35 72L43 73L51 18Z','#fff5');
        break;
      case 'visualstudio':
        art=path('M14 35L25 29L65 62V13L85 21V80L65 88L25 47L14 56Z','#623194')+
          path('M14 35L25 48L65 13V36L25 71L14 66Z','#924cc0')+path('M65 13L85 21V80L65 88Z',gradient(['#c48af1','#7c38a8']));
        break;
      case 'archive':
        art=repeat(3,i=>rect(16,18+i*21,68,19,4,['#b4429b','#2587de','#36ac79'][i]))+
          rect(41,15,18,69,2,gradient(['#da9a53','#945f31']))+rect(38,41,24,17,3,'#ffde84')+rect(42,45,16,9,1,'#754621');
        break;
      case 'remote':
        art=rect(12,18,76,52,6,gradient(['#58c2ff','#126ee8']))+line('M50 70V80M33 81H67','#9da7b7',6)+
          line('M28 37H68L59 28M72 51H32L41 60','#fff',4);
        break;
      case 'todo':
        art=line('M21 51L42 72L80 30','#1f67cb',16)+line('M21 50L42 71','#41bffd',15);
        break;
      case 'chatgpt':
        art=group('translate(4 4) scale(3.83)',repeat(6,i=>group('rotate('+(i*60)+' 12 12)',
          line('M9.3 13.56V6.49L14.1 3.72A5.1 5.1 0 0 1 21.20 10.45','#101113',1.57))));
        break;
      case 'github':
        bg=/desktop/i.test(name)?['#ac7ae4','#7535a6','#482071']:charcoal;
        art=path('M28 34Q25 25 29 18Q35 18 44 24Q52 22 60 24Q67 18 74 18Q78 25 75 34C80 39 81 49 78 57C75 65 68 68 58 69C63 72 62 81 62 89H39V81C28 85 25 79 21 73Q20 71 16 69Q19 66 25 70Q31 78 39 75Q40 71 43 69C26 67 21 59 22 45Q23 38 28 34Z','#fff');
        break;
      case 'wechat': {
        bg=['#76f260','#22ce55','#0db53b'];
        const bubble = (ink) => path('M7 43C7 29 21 18 38 18S69 29 69 43S55 68 38 68Q32 68 27 66L16 72L19 63Q7 56 7 43Z',ink)+
          disc(27,36,3.8,'#2ea247')+disc(49,36,3.8,'#2ea247');
        art=bubble('#fff')+group('translate(98 22) scale(-.84 .84)',path('M7 43C7 29 21 18 38 18S69 29 69 43S55 68 38 68Q32 68 27 66L16 72L19 63Q7 56 7 43Z','none','stroke="#13983266" stroke-width="4"')+bubble('#f2fff3'));
        break;
      }
      case 'edge':
        art=group('translate(10 10) scale(.8)',appIcon('edge'));
        break;
      case 'chrome':
        art=group('translate(50 50)',repeat(3,i=>group('rotate('+(i*120)+')',
          path('M-34.64 -20A40 40 0 0 1 34.64 -20H0Q-16 -20 -19.2 -5.6L-17.32 10Z',
            gradient([['#ff675d','#dc241b'],['#ffda48','#ee9d00'],['#72cb71','#12943c']][i])))))+
          disc(50,50,20,'#fff')+disc(50,50,16.3,gradient(['#62aaff','#146ef4']));
        break;
      case 'vscode':
        art=path('M64 13L84 21V79L64 87L29 58L17 68L10 64V36L17 32L29 42Z','#0972bf')+
          path('M17 32L65 63V87L10 40Z','#1689dd')+
          path('M17 68L65 37V13L10 60Z','#009dee')+
          path('M65 13L84 21V79L65 87Z',gradient(['#51c6ff','#1984cf']));
        break;
      case 'adobeProduct': {
        const [,s,base,fg]=known.product;
        bg=[base,base];
        art=s==='Ps' ?
          path('M20 27H35C47 27 53 33 53 43C53 54 46 60 35 60H29V74H20ZM29 35V52H35C41 52 44 49 44 43C44 38 41 35 35 35Z',fg,'fill-rule="evenodd"')+
          path('M79 42V50Q75 47 69 47Q64 47 64 50C64 54 81 54 81 65Q81 76 67 76Q60 76 56 73V65Q62 69 68 69Q73 69 73 66C73 62 56 62 56 51Q56 40 70 40Q76 40 79 42Z',fg):
          letter(s,51,fg);
        art+=path('M0 0H100V8Q40 8 0 65Z','#ffffff08');
        break;
      }
      case 'acrobat':
        bg=['#ff5854','#ed1e22','#bd0917'];
        art=line('M47 22C32 26 58 67 77 61C90 56 66 46 36 61C11 73 20 91 35 69C49 48 59 19 47 22Z','#fff',4.7);
        break;
      case 'adobe':
        bg=['#ff5048','#f12d1c','#cf0719'];
        art=path('M13 78L41 21H59L87 78H69L50 38L39 62H50L57 78Z','#fff');
        break;
      case 'msProduct': {
        const [,s,c]=known.product;
        if(s==='P' && c[0]==='#ff996a'){
          art=disc(58,48,32,c[2])+path('M58 16A32 32 0 0 1 90 48H58Z',c[1])+path('M26 48A32 32 0 0 1 58 16V48Z',c[0]);
        } else {
          art=rect(31,15,54,70,6,c[1])+path('M31 21Q31 15 37 15H79Q85 15 85 21V32H31Z',c[0])+
            rect(31,50,54,17,0,c[2])+path('M31 67H85V79Q85 85 79 85H37Q31 85 31 79Z',c[3]);
          if(s==='X')art+=rect(58,15,27,70,5,'#001c1133');
          if(s==='O')art+=path('M30 48L58 65L90 48V80Q90 85 85 85H37Q30 85 30 80Z',gradient([c[0],c[2]]));
        }
        art+=rect(12,32,45,46,5,'#0003')+rect(11,29,44,44,5,gradient([c[1],c[3]],true))+letter(s,s==='W'?31:33,'#fff',33,50,700);
        break;
      }
      case 'office':
        art=path('M18 29L53 12L80 20V80L53 88L18 72H55V26L31 32V65L18 72Z',gradient(['#ff8a15','#ee4412','#bd0724'],true));
        break;
      case 'telegram':
        bg=['#5fceff','#28a9ef','#1289ce'];
        art=path('M16 45L80 20Q85 19 83 26L73 76Q72 82 66 78L42 61Q39 59 44 54L68 33L33 55L16 50Q10 48 16 45Z','#fff');
        break;
      case 'notion':
        art=path('M17 22L67 16L84 28V81L31 85L17 73Z','#fff','stroke="#181818" stroke-linejoin="round" stroke-width="4"')+
          path('M17 22L32 32V85L17 73Z','#181818')+line('M32 32L84 28','#181818',4)+letter('N',42,'#171717',57,55,700);
        break;
      case 'terminal':case 'settings':case 'calculator':case 'clock':case 'paint':case 'camera':case 'photos':case 'notes':
        return appIcon(known.type);
      case 'text':
        art=group('translate(10 9) scale(.8)',appIcon('text'));
        break;
      default:
        if(source) {
          bg=source.bg||palette(name);
          return `<i class="la-raster" aria-hidden="true" style="--la-tint:linear-gradient(155deg,${bg.join(',')});--la-mark:${source.side/0.94}%"><img alt="" class="la-bitmap" src="${source.src}"></i>`;
        }else{
          bg=palette(name);
          const s=initials(name), detail=badge(name);
          art=path('M0 77Q35 26 100 19V0H0Z','#ffffff12')+path('M0 96Q80 97 100 39V100H0Z','#0000000e')+
            letter(s,s.length>1?39:51,'#fff',50,detail?42:49)+detail;
        }
    }
    const fill=gradient(bg,true);
    return `<svg class="la-art" ${pending?'data-la-wait="'+pending+'"':''} width="100%" height="100%" viewBox="0 0 100 100" focusable="false" aria-hidden="true" xmlns="http://www.w3.org/2000/svg"><defs>${defs.join('')}<clipPath id="${key}">${path(tile,'white')}</clipPath></defs>
      ${path(tile,fill)}<g clip-path="url(#${key})">${art}</g>
      ${path(tile,'none','stroke="#00000021" stroke-width=".8"')}
      ${group('translate(.7 1) scale(.986 .98)',path(tile,'none','stroke="#ffffff40" stroke-width="1.3"'))}
    </svg>`;
  }

  function mix(a,b,t) {return a.map((v,i)=>Math.round(v+(b[i]-v)*t));}
  const rgb = a=>'rgb('+a.join(',')+')';
  const delta = (p,i,c) => Math.max(Math.abs(p[i]-c[0]),Math.abs(p[i+1]-c[1]),Math.abs(p[i+2]-c[2]));
  const white=[255,255,255], black=[0,0,0];

  // Work at native resolution. Upsampling first would turn a one-pixel shell
  // outline into a substantial part of a 32px icon.
  async function normalize(url) {
    const img=new Image();
    img.src=url;
    await img.decode();
    const w=img.naturalWidth,h=img.naturalHeight;
    if(Math.min(w,h)<20 || Math.max(w,h)>256)return null;
    const canvas=document.createElement('canvas');
    canvas.width=w; canvas.height=h;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.drawImage(img,0,0);
    const bitmap=ctx.getImageData(0,0,w,h), p=bitmap.data;
    const index=(x,y)=>(y*w+x)*4;
    function bounds() {
      let x0=w,x1=0,y0=h,y1=0,count=0;
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        if(p[index(x,y)+3]<75)continue;
        x0=Math.min(x,x0);x1=Math.max(x,x1);
        y0=Math.min(y,y0);y1=Math.max(y,y1);count++;
      }
      const width=x1-x0+1,height=y1-y0+1;
      if(Math.min(width,height)<8 || Math.max(width,height)<15 || count<48)return null;
      return {x0,y0,x1,y1,width,height,count};
    }
    function edgeColor(box) {
      const {x0,y0,x1,y1,width,height,count}=box;
      const side=Math.min(width,height);
      if(side/Math.max(width,height)<.8 || count/(width*height)<.81)return null;
      // Look just inside the frame. Only remove a matte if all four sides agree,
      // including points near the corners. A round or irregular mark stays intact.
      for(const inset of new Set([1,Math.round(side*.045),Math.round(side*.085)])) {
        const sample=[];
        for(let j=1;j<=9;j++) {
          const x=x0+Math.round((width-1)*j/10),y=y0+Math.round((height-1)*j/10);
          sample.push(index(x,y0+inset),index(x,y1-inset),index(x0+inset,y),index(x1-inset,y));
        }
        const color=[0,1,2].map(c=>sample.map(i=>p[i+c]).sort((a,b)=>a-b)[18]);
        let hits=0;
        for(const i of sample)if(p[i+3]>=207 && delta(p,i,color)<24)hits++;
        if(hits>=32)return {color,inset};
      }
      return null;
    }
    let box=bounds();
    if(!box)return null;
    // The generic Windows page has a white centre and a thin folded outline.
    // Check before peeling its paper away, so the outline cannot become the icon.
    if(box.width<box.height*.92 && box.count>box.width*box.height*.78) {
      let paper=0,ink=0;
      for(let i=0;i<p.length;i+=4) {
        if(p[i+3]<75)continue;
        if(delta(p,i,white)<31)paper++;
        if(Math.max(p[i],p[i+1],p[i+2])-Math.min(p[i],p[i+1],p[i+2])>52 ||
            Math.max(p[i],p[i+1],p[i+2])<110)ink++;
      }
      if(paper/box.count>.6 && ink/box.count<.045)return null;
    }
    let matte=null;
    for(let pass=0;pass<2;pass++){
      const frame=edgeColor(box);
      if(!frame)break;
      const {x0,y0,x1,y1}=box, {color,inset}=frame;
      const previous=p.slice();
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const i=index(x,y);
        if(x<x0+inset||y<y0+inset||x>x1-inset||y>y1-inset) {
          p[i+3]=0;continue;
        }
        // Unmatte anti-aliased pixels without a bright halo around the mark.
        const d=delta(p,i,color);
        if(d<=22){p[i+3]=0;continue;}
        if(d<80){
          const a=(d-22)/58;
          for(let c=0;c<3;c++)p[i+c]=color[c]+(p[i+c]-color[c])/a;
          p[i+3]*=a;
        }
      }
      const cropped=bounds();
      if(!cropped) {
        if(!pass)return null;
        p.set(previous);break;
      }
      box=cropped;matte=color;
      if(Math.max(...color)-Math.min(...color)>48)break;
    }
    const {x0,y0,width,height,count}=box;
    let vivid=0,dark=0,light=0,luma=0;
    for(let i=0;i<p.length;i+=4) {
      if(p[i+3]<75)continue;
      const r=p[i],g=p[i+1],b=p[i+2], brightness=.25*r+.62*g+.13*b;
      if(Math.max(r,g,b)-Math.min(r,g,b)>41)vivid++;
      if(brightness<105)dark++;
      if(brightness>220)light++;
      luma+=brightness;
    }
    const filled=count/(width*height);
    const gray=vivid/count<.025;
    // Blank Explorer document, generic page, or a featureless tile.
    if(!matte && gray && light/count>.55 && dark/count<.045 && filled>.78)return null;
    if(gray && filled>.9 && (light/count>.89 || dark/count>.94))return null;
    if(Math.max(width,height)<18 && count<95)return null;

    let bg=pearl;
    if(matte && Math.max(...matte)-Math.min(...matte)>42) {
      bg=[rgb(mix(matte,white,.24)),rgb(matte),rgb(mix(matte,black,.19))];
    }else if(gray && luma/count>165) {
      bg=matte && Math.max(...matte)<85 ? charcoal : null;
    }else if(luma/count>190 || light/count>.5)bg=charcoal;
    const full=filled>.92 && Math.min(width,height)/Math.max(width,height)>.92;
    // Crop the visible content only. For opaque square artwork, let the macOS
    // outline itself clip the bitmap instead of adding a second rectangular tile.
    const dest=document.createElement('canvas');
    dest.width=width;dest.height=height;
    dest.getContext('2d').putImageData(bitmap,-x0,-y0);
    const side=full?Math.ceil(96*Math.max(width,height)/Math.min(width,height)):filled>.82?73:78;
    return {src:dest.toDataURL('image/png'),bg,side};
  }

  function record(id,name,url) {
    const cached=records.get(id);
    if(cached?.url===url)return cached;
    const entry={url,token:++next,source:null};
    records.set(id,entry);
    if(records.size>384)records.delete(records.keys().next().value);
    entry.ready=normalize(url).catch(()=>null).then(source=>{
      entry.source=source;
      const token=entry.token;
      entry.token=0;
      if(records.get(id)!==entry)return;
      for(const el of document.querySelectorAll('[data-la-wait="'+token+'"]')) {
        el.outerHTML=externalArt(id,name,url);
      }
    });
    return entry;
  }
  const clean = name => String(name || '').normalize('NFKC').trim().slice(0,256);
  globalThis.prepareArt=async function prepareArt(id,name,url) {
    if(prefs.iconStyle==='original'||prefs.iconStyle==='vector'||!valid(url))return;
    const title=clean(name);
    if(!brand(title))await record(id,title,url).ready;
  };
  globalThis.externalArt=function externalArt(id,name,url) {
    if(prefs.iconStyle==='original' && valid(url))return `<img class="la-original" src="${url}" alt="">`;
    const title=clean(name),known=brand(title);
    if(known || prefs.iconStyle==='vector'||!valid(url))return draw(title,known,null,0);
    const item=record(id,title,url);
    return draw(title,null,item.source,item.token);
  };
})();
