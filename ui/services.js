'use strict';

// Windows handoffs and user-initiated local media previews. Service sites
// always open outside the shell. No account credentials or tracking APIs.
window.serviceApps=(()=>{
  const catalog={
    screenshare:['屏幕共享',870,548,'Screen Sharing 屏幕预览 演示 Windows 快速助手'],
    mirroring:['iPhone 镜像',790,512,'iPhone Mirroring 手机连接 投屏 蓝牙'],
    phone:['电话',675,528,'Phone 电话 拨号 收藏 手机连接'],
    facetime:['视频通话',896,560,'FaceTime 通话 会议 链接 摄像头 视频测试'],
    findmy:['查找',805,520,'Find My 寻找设备 我的设备'],
    home:['家庭',838,546,'Home 家居 房间 设备 控制面板'],
    bootcamp:['启动转换助理',818,548,'Boot Camp 双系统 固件 安全启动 UEFI BIOS'],
  };
  let uid=0;
  const handset='<path fill="white" d="M29 17q-5-3-10 5C7 43 54 93 76 82q10-6 7-11L68 58q-4-3-9 2l-5 5Q41 58 34 45l5-6q4-5 1-9Z"/>';
  function art(id){
    const g='svc'+(++uid);
    const [top,bottom,body]={
      screenshare:['6ecbff','2063de','<rect x="14" y="23" width="56" height="41" rx="6" fill="#ffffff85"/><rect x="30" y="36" width="56" height="41" rx="6" fill="#fff"/><path d="M43 63l28-15m-14-2 15 1-6 14" stroke="#3678ec" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>'],
      mirroring:['302f47','161329','<rect x="28" y="13" width="44" height="74" rx="10" stroke="#fff" stroke-width="3" fill="#664cfd"/><path d="M31 51Q56 25 69 37V72Q64 85 51 84H38Q32 82 31 73Z" fill="#fd5e8d"/><path d="M31 72Q46 42 69 54V72Q69 84 57 84H42Q32 84 31 72" fill="#ffb562"/><path d="M43 21H57M45 79H55" stroke="#272439" stroke-width="5" stroke-linecap="round"/>'],
      phone:['72ed79','0bb746',handset],
      facetime:['6ff482','0bb447','<rect x="15" y="29" width="48" height="42" rx="10" fill="white"/><path d="M68 43L81 31Q86 28 86 33V67Q85 72 81 69L68 57Z" fill="white"/>'],
      findmy:['ffffff','e7eff6','<circle cx="50" cy="50" r="37" fill="#49ce78"/><circle cx="50" cy="50" r="26" fill="#5feb90" stroke="#37b36c" stroke-width="2"/><path d="M50 50L17 33A37 37 0 0 1 50 13Z" fill="#fff8"/><circle cx="50" cy="50" r="11" fill="#2784f4" stroke="white" stroke-width="4"/>'],
      home:['ffffff','f2f1e7','<path d="M18 45L50 17 82 45V81H59V57H41V81H18Z" fill="#ffb01d"/><path d="M14 47L50 15 86 47" fill="none" stroke="#ff8119" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M28 80V49L50 30 72 49V80" fill="none" stroke="#ffe075" stroke-width="5"/>'],
      bootcamp:['e9ebed','9ca1aa','<rect x="18" y="17" width="64" height="66" rx="9" fill="#fafafa"/><path d="M23 51h54v23q0 5-6 5H29q-6 0-6-5Z" fill="#34383e"/><circle cx="66" cy="66" r="4" fill="#5cd99f"/><path d="M40 41L50 30 60 41" fill="none" stroke="#515866" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>'],
    }[id];
    return `<svg width="100%" height="100%" viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="${g}" x2="0" y2="1"><stop stop-color="#${top}"/><stop offset="1" stop-color="#${bottom}"/></linearGradient></defs><rect x="3" y="3" width="94" height="94" rx="23" fill="url(#${g})" stroke="#0001"/>${body}</svg>`;
  }
  const check=(test,why)=>{if(!test)throw Error(why);};
  const btn=(name,text,symbol='',type='')=>`<button type="button" class="sv-btn ${type}" data-sv="${name}">${symbol?icon(symbol,16):''}${text}</button>`;
  const external=(target,text)=>btn(target,text,'right','sv-more');
  const launch=(target,data={})=>rpc('service.open',{target,confirmed:true,...data});
  const handoffs=['linkHelp','mirrorHelp','phoneLink','bluetooth','project','camera','faceHelp','find','findHelp','bootHelp','assistHelp'];
  const address=(raw,meeting=false)=>{
    const text=raw.trim();
    const message='请填写无用户名和密码的 HTTPS 地址';
    check(/^https:\/\//i.test(text)&&text.length<=4096&&!/[\s\\<>"\u0000-\u001f]/.test(text),message);
    let url;
    try{url=new URL(text);}catch{throw Error(message);}
    check(url.hostname&&url.hostname.replace(/\.+$/,'')!=='luma.localhost'&&!url.username&&!url.password,message);
    if(meeting){
      const sites=['facetime.apple.com','meet.google.com','meeting.tencent.com','teams.microsoft.com','teams.live.com','webex.com','zoom.us','zoom.com'];
      check(!url.port&&sites.some(site=>url.hostname===site||url.hostname.endsWith('.'+site)),'会议地址不在支持的服务范围内');
    }else check(!/[?#]/.test(text),'请移除查询参数、片段和访问令牌');
    return url;
  };
  function local(id){
    const key='nearlyMac.services.1.'+id;
    let items=[],error=false;
    try{
      items=JSON.parse(localStorage.getItem(key)||'[]');
      check(Array.isArray(items)&&items.length<=250&&items.every(o=>o&&typeof o.name==='string'),'');
    }catch{items=[];error=true;}
    return {
      get items(){return items;},get error(){return error;},
      update(index,data){
        check(!error,'本机资料无法读取，已暂停写入');
        const next=items.slice();
        if(index<0&&data)next.unshift(data);
        else if(data)next[index]=data;
        else next.splice(index,1);
        check(next.length<=250,'最多可保存 250 项');
        try{localStorage.setItem(key,JSON.stringify(next));}
        catch{throw Error('本机存储不可用，未能保存');}
        items=next;
      },
    };
  }
  function frame(root,id,toolbar,body) {
    root.innerHTML=`<section class="sv-app sv-${id}" data-no-preview>
      <header data-drag>${traffic()}<strong>${art(id)}${catalog[id][0]}</strong><nav>${toolbar}</nav></header>
      <main>${body}</main><footer aria-live="polite"></footer>
      <div class="sv-shade" hidden><section role="dialog" aria-modal="true">
        <h3></h3><p></p><div class="sv-fields"></div><small role="alert"></small>
        <div class="sv-actions">${btn('cancel','取消')}${btn('confirm','确认','','sv-primary')}</div>
      </section></div></section>`;
    const controller=new AbortController(),signal=controller.signal;
    const get=sel=>root.querySelector(sel),all=sel=>[...root.querySelectorAll(sel)];
    const on=(target,type,fn)=>target.addEventListener(type,fn,{signal});
    const button=k=>get('[data-sv="'+k+'"]');
    const page=get('.sv-app>main'),modal=get('.sv-shade'),fields=get('.sv-fields'),commands={};
    const status=msg=>{if(!signal.aborted)get('.sv-app>footer').textContent=msg;};
    const error=e=>{if(!signal.aborted&&pending)get('.sv-shade small').textContent=e.message;else status(e.message);};
    let pending=null,busy=false;
    function ask(title,body,ok,fn,html=''){
      if(signal.aborted||busy)return;
      get('.sv-shade h3').textContent=title;
      get('.sv-shade p').textContent=body;
      get('.sv-shade small').textContent='';
      fields.innerHTML=html;button('confirm').textContent=ok;
      page.inert=get('.sv-app>header').inert=true;
      pending=fn;modal.hidden=false;
      (fields.querySelector('input')||button('cancel')).focus();
    }
    function dismiss(){
      page.inert=get('.sv-app>header').inert=false;
      pending=null;fields.replaceChildren();modal.hidden=true;
    }
    async function confirm(){
      if(!pending||busy)return;
      button('confirm').disabled=busy=true;
      try{await pending();dismiss();}
      finally{button('confirm').disabled=busy=false;}
    }
    on(root,'keydown',e=>{
      if(!pending)return;
      e.stopPropagation();
      if(e.key==='Escape'){e.preventDefault();if(!busy)dismiss();}
    });
    on(root,'click',async e=>{
      const b=e.target.closest('[data-sv]');
      if(!b||b.disabled||busy)return;
      const key=b.dataset.sv;
      try{
        if(pending){
          if(key==='confirm')await confirm();
          if(key==='cancel')dismiss();
        }else if(Object.hasOwn(commands,key))await commands[key](b);
        else if(handoffs.includes(key)){
          await launch(key);status('已将请求交给 Windows');
        }
      }catch(e){error(e);}
    });
    on(root,'dispose',()=>{controller.abort();fields.replaceChildren();pending=null;});
    return {root,on,get,all,button,commands,ask,status,signal,error,page,fields,modal};
  }

  // Capture is only requested inside a click callback. Closing, minimizing,
  // switching desktops or ending from the system chooser releases all tracks.
  const stopTracks=stream=>stream?.getTracks().forEach(track=>track.stop());
  function media(root,camera){
    const id=camera?'facetime':'screenshare';
    const start=camera?'测试摄像头':'选择共享内容';
    const c=frame(root,id,btn('fit','填满','window')+btn('large','大屏演示','screen'),`
      <section class="sv-projection"><div class="sv-stage">
        <video playsinline muted autoplay disablepictureinpicture></video>
        <div class="sv-idle">${art(id)}<h2>${camera?'检查视频画面':'本机屏幕预览'}</h2>
          <p>${camera?'仅预览摄像头画面，不申请麦克风权限。':'选择屏幕或窗口后在本机展示，不录制或传输。'}</p>
          ${btn('start',start,'','sv-primary')}
        </div></div>
        <div class="sv-live" hidden><span></span>${camera?btn('flip','镜像','refresh'):''}${btn('stop','停止预览','x','sv-danger')}</div></section>
      <aside>${camera?`<h3>加入会议</h3>
        <p>粘贴主办方发送的 HTTPS 邀请链接，确认后使用默认浏览器打开。</p>
        <input type="url" aria-label="会议链接" placeholder="粘贴会议链接" maxlength="4096" autocomplete="off" spellcheck="false">
        ${btn('join','在浏览器中打开','right','sv-primary')}
        <p>支持 FaceTime、Teams、Zoom、腾讯会议、Google Meet 和 Webex 的常用域名。</p>
        <h4>FaceTime 网页版</h4>
        <p>使用新版 Edge 或 Chrome 加入别人创建的通话，等主持人允许进入。网页端无法发起 FaceTime 通话或共享屏幕。</p>
        ${external('faceHelp','Apple 加入指南')}${external('camera','摄像头隐私设置')}`:
        `<h3>演示选项</h3><p>从系统选择器挑选来源。若画面重复，请选择另一个窗口，避免捕获预览本身。</p>
        <h4>远程协助</h4><p>与可信任的人远程共享屏幕，请使用 Windows 快速助手。在系统应用中单独确认连接。</p>
        ${btn('assist','打开快速助手','screen','sv-primary')}
        <p>若快速助手未安装，可先查看 Microsoft 说明。也可在 Windows 按 Ctrl + Win + Q。</p>
        ${external('assistHelp','Microsoft 使用说明')}${external('project','投影到此电脑')}`}</aside>`);
    const video=c.get('video'),live=c.get('.sv-live'),idle=c.get('.sv-idle');
    let active=null,request=0,waiting=false,crop=false,flip=camera,large=false,ownedZoom=false;
    function reflect(){
      const on=!!active;
      idle.hidden=on;live.hidden=!on;
      c.button('start').disabled=waiting;
      c.button('fit').disabled=c.button('large').disabled=!on;
      c.button('fit').textContent=crop?'适应':'填满';
      c.button('large').textContent=large?'退出演示':'大屏演示';
      video.style.objectFit=crop?'cover':'contain';
      video.style.transform=flip?'scaleX(-1)':'';
      if(camera)c.button('flip').setAttribute('aria-pressed',String(flip));
      c.page.classList.toggle('sv-big',large);
    }
    function stop(msg='已停止预览'){
      request++;waiting=false;
      const old=active;active=null;
      stopTracks(old);video.srcObject=null;
      presentation(false);c.status(msg);
    }
    function presentation(on){
      large=on;
      if(on&&!root.classList.contains('zoomed')){
        ownedZoom=true;winAction(root,'fullscreen');
      }else if(!on&&ownedZoom){
        ownedZoom=false;
        if(!root.hidden&&!c.signal.aborted&&root.classList.contains('zoomed'))winAction(root,'zoom');
      }
      reflect();
    }
    async function begin(){
      if(active||waiting||root.hidden||c.signal.aborted)return;
      const api=navigator.mediaDevices;
      const method=camera?'getUserMedia':'getDisplayMedia';
      check(api?.[method],camera?'此 WebView2 环境不支持摄像头预览':'当前环境未提供屏幕选择器，可尝试 Windows 快速助手');
      waiting=true;
      const id=++request;
      reflect();c.status(camera?'等待摄像头授权…':'请在系统选择器中选择内容…');
      try{
        const stream=await api[method]({video:camera?{width:{ideal:1280},height:{ideal:720}}:true,audio:false});
        if(id!==request||root.hidden||root.classList.contains('stage-away')||document.hidden||c.signal.aborted){
          stopTracks(stream);if(id===request)stop();return;
        }
        active=stream;
        const track=stream.getVideoTracks()[0];
        check(track&&track.readyState!=='ended','视频源已停止');
        track.addEventListener('ended',()=>{if(active===stream)stop('共享源已停止');},{once:true});
        video.srcObject=stream;
        await video.play();
        if(id!==request)return;
        waiting=false;reflect();dimensions();
        c.status('仅在本机显示　·　关闭、最小化或切换桌面会停止预览');
      }catch(e){
        if(id!==request)return;
        const text={NotAllowedError:'已取消或未获授权',NotFoundError:'未找到可用的视频源',
          NotReadableError:'设备被占用或无法读取',NotSupportedError:'当前 WebView2 不支持此预览'};
        stop(text[e.name]||'未能开始预览，请检查权限及 WebView2 支持情况');
      }
    }
    function dimensions(){
      if(!active)return;
      const size=video.videoWidth?video.videoWidth+' × '+video.videoHeight:'';
      c.get('.sv-live span').textContent=(camera?'摄像头':'本机预览')+'　'+size;
    }
    c.on(video,'resize',dimensions);
    c.on(video,'error',()=>{if(active)stop('视频源无法播放');});
    c.on(document,'visibilitychange',()=>{if(document.hidden&&(waiting||active))stop();});
    c.on(root,'keydown',e=>{
      if(e.key==='Escape'&&large){e.preventDefault();e.stopPropagation();presentation(false);}
    });
    const observer=new MutationObserver(()=>{
      if((root.hidden||root.classList.contains("stage-away"))&&(waiting||active))stop();
      else if(large&&!root.classList.contains('zoomed'))presentation(false);
    });
    observer.observe(root,{attributes:true,attributeFilter:['hidden','class']});
    c.signal.addEventListener('abort',()=>{observer.disconnect();stop();});
    Object.assign(c.commands,{
      start:begin,stop:()=>stop(),fit:()=>{crop=!crop;reflect();},flip:()=>{flip=!flip;reflect();},
      large:()=>presentation(!large),
      assist:()=>c.ask('打开 Windows 快速助手？','请仅向认识并信任的人提供协助权限。此操作只打开系统应用。','打开',async()=>{
        stop();await launch('quickAssist');c.status('已请求打开快速助手');
      }),
      join(){
        const field=c.get('[type=url]'),url=address(field.value,true);
        c.ask('打开 '+url.hostname+'？','请核对域名和邀请来源。继续会关闭本地预览并将完整会议链接交给默认浏览器。','打开',async()=>{
          stop();await launch('meeting',{url:url.href});field.value='';c.status('会议链接已交给默认浏览器');
        });
      },
    });
    reflect();
    c.status(camera?'会议链接不会写入本应用的历史记录':'本机预览　·　不会自动开启远程会话');
  }

  function mirroring(root){
    const c=frame(root,'mirroring',btn('phoneLink','手机连接','window','sv-primary'),`
      <div class="sv-mirror">
        <svg viewBox="0 0 280 230" role="img" aria-label="电脑与手机的配对示意图">
          <defs><linearGradient id="sv-mirror-bg" x2="1" y2="1"><stop stop-color="#8856fc"/><stop offset="1" stop-color="#347fee"/></linearGradient></defs>
          <rect x="14" y="35" width="220" height="135" rx="11" fill="#222637"/>
          <rect x="21" y="42" width="206" height="120" rx="5" fill="url(#sv-mirror-bg)"/>
          <path d="M21 150Q85 46 227 116V162H21Z" fill="#fcb4e0" opacity=".8"/>
          <path d="M9 168H239L230 180H18Z" fill="#eef2ff"/>
          <rect x="178" y="57" width="85" height="157" rx="18" fill="#272639" stroke="#fff9" stroke-width="2"/>
          <rect x="183" y="62" width="75" height="147" rx="14" fill="#86aeff"/>
          <path d="M183 167Q213 98 258 115V195Q258 208 246 209H197Q183 209 183 196Z" fill="#f594b1"/>
          <rect x="205" y="67" width="30" height="7" rx="4" fill="#272639"/>
          <path d="M197 138q23-21 46 0m-37 10q14-13 28 0" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/>
          <circle cx="220" cy="158" r="4" fill="#fff"/>
        </svg><h2>连接你的手机</h2><p>此处为操作向导，未读取配对设备。</p></div>
      <section><nav>${btn('link','配对 iPhone')}${btn('projectHelp','投屏说明')}</nav><article></article></section>`);
    function show(link){
      c.button('link').setAttribute('aria-pressed',String(link));c.button('projectHelp').setAttribute('aria-pressed',String(!link));
      c.get('article').innerHTML=link?`<h2>使用 Windows 手机连接</h2>
        <ol><li>开启电脑和 iPhone 的蓝牙，保持两台设备在附近。</li>
        <li>点按“手机连接”。若系统应用提供 iPhone 选项，选择它并用手机扫描系统显示的二维码。</li>
        <li>核对配对码，按需授权通话、信息和通知。可用功能取决于系统版本和设备。</li></ol>
        <p>Apple 的“iPhone 镜像”需要受支持的 Mac。Windows 手机连接无法复现该功能。</p>
        ${external('bluetooth','打开蓝牙设置')}${external('linkHelp','Microsoft 配对说明')}`:
        `<h2>选择合适的接收设备</h2>
        <ol><li>使用 iPhone 时，先确认接收端支持 AirPlay，并确保两台设备位于同一无线网络。</li>
        <li>打开 iPhone 控制中心的“屏幕镜像”，在可用列表中选择接收设备。</li>
        <li>Windows 的“投影到此电脑”可用于兼容的无线显示设备。它不提供 AirPlay 接收功能。</li></ol>
        <p>nearlyMac 不会模拟接收端，也不会在后台扫描局域网。</p>
        ${external('project','投影到此电脑')}${external('mirrorHelp','Apple 镜像设备要求')}`;
      c.get('section article').scrollTop=0;
    }
    c.commands.link=()=>show(true);c.commands.projectHelp=()=>show(false);
    show(true);c.status('配对、设备权限及连接状态由 Windows 手机连接管理');
  }

  function phoneNumber(value){
    const tel=value.trim().replace(/[ ()-]/g,'');
    check(/^\+?[0-9]{3,20}$/.test(tel),'请输入 3 至 20 位数字，可在开头添加加号。暂不支持 * 或 #。');
    return tel;
  }
  function phone(root){
    const db=local('phone');
    const c=frame(root,'phone',btn('phoneLink','手机连接','window'),`
      <aside><h3>个人收藏</h3><div class="sv-list"></div></aside>
      <section class="sv-dial"><input type="tel" placeholder="输入号码" aria-label="电话号码" autocomplete="off" maxlength="30">
        <div class="sv-pad">${[...'123456789*0#'].map((k,i)=>`<button data-sv="digit" data-key="${k}">${k}<small>${['','ABC','DEF','GHI','JKL','MNO','PQRS','TUV','WXYZ','','+',''][i]}</small></button>`).join('')}
        <button data-sv="plus" title="添加国际区号前缀">+</button>
        <button data-sv="dial" title="交给系统拨号" aria-label="交给系统拨号"><svg viewBox="0 0 100 100">${handset}</svg></button>
        <button data-sv="back" title="退格">⌫</button></div>
        <div class="sv-actions">${btn('add','加入收藏','star')}${btn('clear','清空','x')}</div>
      </section>`);
    const field=c.get('[type=tel]');
    function render(){
      c.get('.sv-list').innerHTML=db.items.map(({name,tel},i)=>`<div>
        <button data-sv="pick" data-i="${i}"><i>${esc(Array.from(name)[0])}</i>
          <span>${esc(name)}<small>${esc(tel)}</small></span></button>
        <button data-sv="remove" data-i="${i}" aria-label="移除收藏">${icon('x',15)}</button></div>`).join('')||
        '<p>从右侧输入号码并添加收藏。只保存在本机，不会读取系统通讯录。</p>';
      c.status(db.error?'收藏资料暂时不可用':'号码交给 Windows 默认拨号应用　·　收藏未加密，通话记录不会保存在此处');
    }
    function insert(text){
      if(field.value.length<30)field.setRangeText(text,field.selectionStart,field.selectionEnd,'end');
      field.focus();
    }
    c.on(field,'keydown',e=>{if(e.key==='Enter'&&!e.isComposing&&!e.repeat)c.button('dial').click();});
    Object.assign(c.commands,{
      digit:b=>insert(b.dataset.key),
      plus:()=>{if(!field.value.startsWith('+')){field.value='+'+field.value;field.focus();}},
      clear:()=>{field.value='';field.focus();},
      back:()=>{
        const a=field.selectionStart,b=field.selectionEnd;
        field.setRangeText('',a===b?Math.max(0,a-1):a,b,'end');field.focus();
      },
      pick:b=>{field.value=db.items[b.dataset.i].tel;field.focus();},
      remove:b=>{
        const i=+b.dataset.i;
        c.ask('移除“'+db.items[i].name+'”？','仅移除本机收藏。','移除',()=>{db.update(i,null);render();});
      },
      add:()=>{
        const tel=phoneNumber(field.value);
        c.ask('加入个人收藏',tel,'存储',()=>{
          const name=c.get('[data-alias]').value.trim();
          check(name,'请先输入名称');
          check(!db.items.some(r=>r.tel===tel),'此号码已收藏');
          db.update(-1,{name,tel});render();
        },'<input data-alias maxlength="36" placeholder="显示名称" autocomplete="off">');
      },
      dial:()=>{
        const number=phoneNumber(field.value);
        c.ask('将 '+number+' 交给系统拨号？','请核对号码。Windows 默认拨号应用可能立即发起通话并产生费用。','继续拨号',async()=>{
          await launch('call',{number});c.status('已将号码交给 Windows　·　请在拨号应用中查看结果');
        });
      },
    });
    c.signal.addEventListener('abort',()=>{field.value='';});render();
  }

  // Local lists only. There are no synthetic devices, locations or states.
  function devices(root,home){
    const id=home?'home':'findmy',db=local(id);
    const kinds=home?['照明','温控','安防','影音','插座','其他']:['电脑','手机','平板','耳机','手表','其他'];
    const glyphs=home?['sun','controls','lock','sound','screen','home']:['screen','window','tabs','sound','time','layers'];
    const c=frame(root,id,(home?'':btn('find','Microsoft 设备','globe'))+btn('add','添加设备','plus','sv-primary'),`
      <aside><label class="sv-search">${icon('search',15)}<input type="search" placeholder="搜索设备"></label>
        <h4>${home?'按房间分组':'设备类别'}</h4><nav></nav>
        ${home?'':external('findHelp','查找功能说明')}</aside>
      <section class="sv-room"><div class="sv-banner">${art(id)}<div><h2></h2>
        <p>${home?'按房间整理 HTTPS 控制面板。设备状态和操作由面板提供。':'只保存手动添加的资料。查找受支持的 Windows 设备请前往 Microsoft 账户。'}</p></div></div>
        <div class="sv-cards"></div></section>`);
    let selected='';
    const search=c.get('aside input');
    const category=item=>home?item.room:kinds[item.type];
    function draw(){
      const groups=['',...new Set(db.items.map(category).filter(Boolean))];
      if(!groups.includes(selected))selected='';
      c.get('aside nav').innerHTML=groups.map(label=>{
        const count=label?db.items.filter(x=>category(x)===label).length:db.items.length;
        return `<button data-sv="group" data-name="${esc(label)}" aria-pressed="${label===selected}">
          ${icon(label&&home?'home':'layers',16)}<span>${esc(label||'所有设备')}</span><small>${count}</small></button>`;
      }).join('');
      const q=search.value.toLowerCase().trim();
      c.get('h2').textContent=selected||(home?'我的家庭':'我的设备');
      c.get('.sv-cards').innerHTML=db.items.map((item,i)=>{
        if(selected&&category(item)!==selected)return '';
        if(![item.name,item.room,item.note,kinds[item.type]].join(' ').toLowerCase().includes(q))return '';
        let domain='';
        if(home&&item.url)try{domain=address(item.url).host;}catch{domain='地址无效';}
        return `<section>
          <div class="sv-top"><i>${icon(glyphs[item.type]||'layers',21)}</i>
            <button data-sv="edit" data-i="${i}" title="编辑">${icon('edit',16)}</button>
            <button data-sv="remove" data-i="${i}" title="移除">${icon('x',15)}</button>
          </div><strong>${esc(item.name)}</strong>
          <small>${esc(home?item.room+' · '+kinds[item.type]:kinds[item.type])}</small>
          <p>${esc(item.note)}</p>
          ${home?(item.url?`<button data-sv="panel" data-i="${i}">${icon('globe',13)}<span>${esc(domain)}</span>${icon('right',13)}</button>`:'<small>未添加控制面板</small>'):''}
        </section>`;
      }).join('')||`<div class="sv-noitems"><h3>${db.items.length?'没有匹配的设备':'从一台设备开始'}</h3>
        <p>${db.items.length?'请更改搜索条件。':home?'输入设备名称与房间，可选填自己的 HTTPS 控制面板。':'添加设备名称、类别和备注。这里不会查询位置或跟踪设备。'}</p>${btn('add','添加设备','plus')}</div>`;
      c.status(db.error?'本机清单暂时无法读取':home?'仅本机存储　·　不会探测设备或自动操作设备':'本机资料未加密　·　实际查找功能须提前开启，取决于 Microsoft 账户和设备设置');
    }
    function edit(index){
      const item=db.items[index]||{};
      const room=home?`<label>房间<input data-prop="room" maxlength="28" placeholder="房间名称" list="sv-rooms"></label>
        <datalist id="sv-rooms">${[...new Set(db.items.map(i=>i.room))].map(r=>`<option value="${esc(r)}"></option>`).join('')}</datalist>
        <label>面板<input data-prop="url" type="url" maxlength="1024" placeholder="可选 · https://" autocomplete="off"></label>`:'';
      const html=`<label>名称<input data-prop="name" maxlength="48" autocomplete="off"></label>
        <label>类别<select data-prop="type">${kinds.map((k,i)=>`<option value="${i}">${k}</option>`).join('')}</select></label>
        ${room}<label>备注<input data-prop="note" maxlength="160" placeholder="可选" autocomplete="off"></label>`;
      const prop=name=>c.get('[data-prop="'+name+'"]');
      c.ask(index<0?'添加设备':'编辑设备','仅保存在本机。请勿填写密码、访问令牌等敏感资料。','存储',()=>{
        const name=prop('name').value.trim(),type=+prop('type').value,note=prop('note').value.trim();
        check(name,'请输入设备名称');
        const record={name,type,note};
        if(home){
          record.room=prop('room').value.trim();
          check(record.room,'请填写房间名称');
          const url=prop('url').value.trim();
          record.url=url?address(url).href:'';
          check(record.url.length<=1024,'控制面板地址过长');
        }
        db.update(index,record);selected=category(record);search.value='';draw();
      },html);
      prop('name').value=item.name||'';prop('type').value=String(item.type||0);
      prop('note').value=item.note||'';
      if(home){prop('room').value=item.room||selected;prop('url').value=item.url||'';}
    }
    c.on(search,'input',draw);
    Object.assign(c.commands,{
      add:()=>edit(-1),edit:b=>edit(+b.dataset.i),
      group:b=>{selected=b.dataset.name;draw();},
      remove:b=>{
        const i=+b.dataset.i;
        c.ask('移除“'+db.items[i].name+'”？','只从本机清单移除，不会更改设备或账户。','移除',()=>{db.update(i,null);draw();});
      },
      panel:b=>{
        const url=address(db.items[b.dataset.i].url);
        c.ask('打开 '+url.host+'？','请确认控制面板地址可信。网页将在默认浏览器打开。','打开',()=>launch('home',{url:url.href}));
      },
    });
    draw();
  }

  function bootcamp(root){
    const c=frame(root,'bootcamp',btn('refresh','重新检查','refresh'),`
      <aside>${art('bootcamp')}<h3>启动转换助理</h3>
        <p>Windows 只读检查</p>
        <nav>${btn('overview','本机启动信息','screen')}${btn('guide','双系统说明','layers')}</nav>
        ${external('bootHelp','Apple 机型列表')}</aside>
      <section><article class="sv-boot"><h2>启动环境</h2><p>正在读取系统信息…</p></article>
        <article class="sv-guide" hidden><h2>在两套系统之间切换</h2>
          <h3>在已安装双系统的电脑上</h3><p>启动时可能会出现系统选择菜单。可用项目取决于电脑上实际安装的系统与启动配置。若仅看到 Windows，请先查阅电脑制造商的说明。</p>
          <h3>在受支持的 Intel Mac 上</h3><p>Apple 的“启动转换助理”在 macOS 中提供。适用机型和 Windows 10 安装条件请查阅 Apple 官方列表。</p>
          <h3>此工具的范围</h3><p>只读取当前 Windows 的启动方式和硬件概况，不检测其他系统，不写入磁盘、分区、固件或引导配置。本页无法安装 macOS。</p>
          ${btn('disk','在磁盘工具中查看','layers','sv-primary')}</article>
      </section>`);
    function show(overview){
      c.get('.sv-boot').hidden=!overview;c.get('.sv-guide').hidden=overview;
      c.button('overview').setAttribute('aria-pressed',String(overview));
      c.button('guide').setAttribute('aria-pressed',String(!overview));
    }
    const size=v=>Number.isFinite(v)?(v/1073741824).toFixed(1)+' GiB':'未知';
    async function read(){
      if(c.button('refresh').disabled)return;
      c.button('refresh').disabled=true;show(true);
      c.status('正在检查启动环境…');
      try{
        const data=await rpc('service.boot');
        if(c.signal.aborted)return;
        const apple=/^apple\b/i.test(data.maker||'');
        const intel=data.cpuVendor==='GenuineIntel';
        const note=apple&&intel?'识别到 Intel 与 Apple 厂商信息。仍需对照官方列表核对具体机型和年份。':
          data.maker&&data.cpuVendor?'未识别为搭载 Intel 处理器的 Apple 电脑。Apple 启动转换助理仅适用于受支持的 Intel Mac。':
          '厂商或处理器信息不完整，无法判断机型条件。';
        const facts=[['硬件厂商',data.maker],['型号',data.model],['处理器架构',data.arch],
          ['Windows 启动状态',data.boot],['固件启动模式',data.firmware],
          ['安全启动',typeof data.secure==='boolean'?(data.secure?'开启':'关闭'):'未知'],
          ['物理内存',size(data.ram)],['当前 Windows 卷',data.drive&&data.drive.volume+'　可用 '+size(data.drive.free)+' / '+size(data.drive.total)]];
        c.get('.sv-boot').innerHTML=`<h2>本机启动信息</h2><dl>${facts.map(([k,v])=>`<div><dt>${k}</dt><dd>${esc(v||'未知')}</dd></div>`).join('')}</dl>
          <h3>机型初检</h3><p>${note}</p>${btn('guide','查看双系统说明','right')}`;
        c.status('只读结果　·　当前卷可用容量不代表可分区空间，未知项不表示功能已关闭');
      }catch(e){
        c.get('.sv-boot p').textContent='无法刷新启动信息，请稍后重试。';c.error(e);
      }finally{c.button('refresh').disabled=false;}
    }
    Object.assign(c.commands,{refresh:read,overview:()=>show(true),guide:()=>show(false),disk:()=>openApp('diskutility')});
    read();
  }
  const mounts={
    screenshare:r=>media(r,false),facetime:r=>media(r,true),mirroring,phone,
    home:r=>devices(r,true),findmy:r=>devices(r,false),bootcamp,
  };
  return Object.fromEntries(Object.entries(catalog).map(([id,[name,width,height,keywords]])=>[id,{
    name,width,height,keywords,mount:mounts[id],icon:()=>art(id),
  }]));
})();
