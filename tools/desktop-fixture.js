'use strict';
(async()=>{
  const send=window.notifyTest;
  const log=(...a)=>send('log:'+a.join(' '));
  const assert=(cond,msg)=>{if(!cond)throw Error(msg);};
  const guard=()=>{if(errors.length)throw Error('script errors: '+errors.join('; ').slice(0,1300))};
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const until=async (check,message,timeout=2400)=>{
    const deadline=performance.now()+timeout;
    while(!check()){
      guard();
      assert(performance.now()<deadline,message);
      await wait(20);
    }
  };
  const capture=async name=>{
    await wait(140);
    await new Promise(resolve=>{window.nextCapture=resolve;send('capture:'+name);});
  };
  await until(()=>desktopReady&&indexReady,'desktop startup timeout',6000);
  guard();
  log('Catalog',Object.keys(builtin).length,'bundled',Object.keys(bundledApps).length,'dpr',devicePixelRatio);
  assert(desktopReady&&indexReady,'desktop did not start');
  assert(matchesApp('activity','资源监视器')&&matchesApp('activity','任务管理器'),'no activity search aliases');
  for(const id of Object.keys(builtin)){
    if(['trash','download'].includes(id))continue;
    assert(art(id).includes('<svg'),id+' missing icon');
  }
  for(const id of Object.keys(wallpaperNames)){
    const pic=new Image();
    pic.src='/wall/'+id+'.svg';
    await pic.decode();
    assert(pic.naturalWidth>0&&pic.naturalHeight>0,'unreadable wallpaper '+id);
    assert(pairedWallpaper(id,true).endsWith('-dark')&&!pairedWallpaper(id,false).endsWith('-dark'),'missing pair '+id);
  }
  await capture('desktop');
  // The fixture replaces rpc with mockRpc. Never dispatch a real session action.
  const sessionCalls=()=>calls.filter(([key])=>key==='desktop.session').map(([,data])=>data);
  const sessionMenu=async label=>{
    await window.edgeAction({action:'bar',id:'apple'});
    const row=$$('button',popup).find(b=>b.textContent===label);
    assert(row&&!popup.hidden,'missing session action '+label);
    row.click();
  };
  await sessionMenu('关机…');
  assert(!$('dialog[open]')&&!sessionCalls().length,'session action permitted in preview');
  hostConfig.preview=false;
  for(const [label,action] of [['重新启动…','restart'],['关机…','shutdown'],['注销…','signOut']]){
    const n=sessionCalls().length;
    await sessionMenu(label);
    const cancel=$('.session-dialog[open] button[value="cancel"]');
    assert(cancel&&document.activeElement===cancel,'cancel must be the default');
    await requestSession('lock');
    cancel.click();
    await until(()=>!sessionBusy,'cancel did not clear session action');
    assert(sessionCalls().length===n,'cancel or second click dispatched a session action');
    await sessionMenu(label);
    $('.session-dialog button[value="confirm"]').click();
    await until(()=>!sessionBusy,'session action did not finish');
    assert(sessionCalls().length===n+1&&sessionCalls()[n].action===action&&sessionCalls()[n].confirmed,'wrong session action');
  }
  await sessionMenu('睡眠');await sessionMenu('锁定屏幕');
  assert(sessionCalls().map(v=>v.action).join(',')==='restart,shutdown,signOut,sleep,lock','unexpected session action order');
  hostConfig.preview=true;
  assert(prefs.hideTaskbar&&prefs.pauseAnimations,'default Windows integration missing after upgrade');
  await until(()=>resident.length,'test tray did not load');
  const trayClick=()=>window.edgeAction({action:'tray',id:'test-tray'});
  groups.set('app-tray-test',[{id:'stale-window'}]);
  await Promise.all([trayClick(),trayClick()]);
  groups.delete('app-tray-test');
  const trayCalls=()=>calls.filter(([k])=>k==='tray.activate');
  assert(trayCalls().length===1&&trayCalls()[0][1].preferred==='stale-window','duplicate activation or stale Dock entry bypassed tray validation');
  await window.edgeAction({action:'trayOptions',id:'test-tray',x:800});
  assert(popup.textContent.includes('从开始菜单启动'),'tray options');
  $('button[data-index="1"]',popup).click();
  assert(trayCalls().length===2&&trayCalls()[1][1].nativeOnly,'native tray action');
  await wait(20);
  for(const name of ['tray','network','sound','center','date','notifications','power','spot','spaces']){
    const click=()=>window.edgeAction({action:'status',id:name});
    await click();
    assert(activeStatus()===name,'failed to open '+name+' current '+activeStatus());
    statusBar(); // timer or tray replaces the owning button
    await click();
    assert(!activeStatus()&&popup.hidden&&overlay.hidden,'failed to close '+name);
  }
  await window.edgeAction({action:'status',id:'sound'});
  await window.edgeAction({action:'status',id:'network'});
  assert(activeStatus()==='network'&&popup.className==='wifi-quick','entry switch');
  dismiss();
  setPref('quiet',true);
  notifyLocal('reminders','<script>仅测试 & 不执行</script>');
  notifyLocal('clock','计时器结束');
  await until(()=>notificationUnread()===2 && !!$('.nc-bell sup'),'unread badge');
  assert(notificationUnread()===2,'unread count');
  await window.edgeAction({action:'status',id:'notifications'});
  assert(notificationUnread()===0&&$$('.nc-list article').length===2,'read status');
  assert(!$('.nc-list script'),'notice text unescaped');
  const previous=$('.nc-remove');
  notifyLocal('clock','第二个计时器');
  previous.click();previous.click();
  await until(()=>$('.nc-list')?.textContent.includes('第二个计时器')&&
    !$('.nc-list').textContent.includes('计时器结束'),'remove subsequent notification instead of selected one');
  assert($$('.nc-list article').length===2,'double click removed a different notice');
  $('.nc-remove').click();
  await until(()=>$$('.nc-list article').length===1,'remove one notice');
  $('[data-nc=clear]').click();
  await until(()=>$('.nc-empty'),'clear notices');
  dismiss();setPref('quiet',false);
  setPref('notificationPreview',false);
  notifyLocal('store','仅测试的安装记录');
  assert($('#nc-banner')&&!$('#nc-banner').textContent.includes('仅测试'),'private preview exposed');
  setPref('notificationPreview',true);
  assert(!$('#nc-banner'),'outdated notification banner');
  notifyLocal('clock','计时器结束');
  $('#nc-banner [data-nb="close"]').click();
  assert(!$('#nc-banner')&&notificationUnread()===2,'dismiss changed unread state');
  notifyLocal('reminders','整理旅行照片');
  await capture('banner');
  await window.edgeAction({action:'status',id:'notifications'});
  assert(!$('#nc-banner')&&!notificationUnread(),'banner stayed above notification center');
  await capture('notifications');
  $('[data-nc=clear]').click();await until(()=>$('.nc-empty'),'clear private notices');dismiss();
  document.body.classList.add('floating-menu');
  notifyLocal('store','已完成更新');
  const firstBanner=calls.filter(([op,data])=>op==='switchBox'&&data.notice).at(-1)?.[1]?.notice;
  assert(firstBanner&&!$('#nc-banner'),'missing floating banner');
  notifyLocal('clock','计时器结束');
  await window.edgeAction({action:'banner',id:'open',token:firstBanner.token});
  assert(notificationUnread()===2,'stale banner click activated new notice');
  const token=calls.filter(([op,data])=>op==='switchBox'&&data.notice).at(-1)[1].notice.token;
  await window.edgeAction({action:'banner',id:'open',token});
  assert(notificationUnread()===1&&topPane?.dataset.app==='clock','banner activation');
  winAction(topPane,'close');
  document.body.classList.remove('floating-menu');
  await window.edgeAction({action:'status',id:'notifications'});
  $('[data-nc=clear]').click();await until(()=>$('.nc-empty'),'clear floating notices');dismiss();
  guard();
  log('All nine status buttons and notification actions passed');
  for(const scale of [36,58,86]){
    setPref('scale',scale);
    await wait(230);
    const rect=dock.getBoundingClientRect();
    const gap=innerHeight-rect.bottom;
    log('Dock',scale,'base',baseSize,'height',rect.height,'gap',gap);
    assert(Math.abs(gap-rect.height/3)<1,'one third dock clearance');
    magnifyDock(dock,rect.x+35,prefs,dockIconSize);
    await wait(230);
    assert(Math.abs(innerHeight-dock.getBoundingClientRect().bottom-gap)<1,'Dock baseline changed on hover');
    magnifyDock(dock,-1e5,prefs,dockIconSize);
  }
  setPref('scale',58);
  const restingDock=dock.getBoundingClientRect();
  for(const count of [10,48,0]){
    window.taskList=Array.from({length:count},(_,i)=>({
      id:String(i+1),group:'proc-test-'+i,name:'Test '+i,appName:'Test '+i,focus:i===0
    }));
    await scanWindows();
    await until(()=>groups.size===count,'simulated windows did not reach Dock');
    const current=dock.getBoundingClientRect();
    assert(Math.abs(current.top-restingDock.top)<1&&Math.abs(current.bottom-restingDock.bottom)<1,
      'running windows moved or resized the Dock');
    assert(current.left>=0&&current.right<=innerWidth,'Dock overflowed the viewport');
    assert($('.dockItem',dock).offsetWidth===dockIconSize,'Dock icon size did not apply');
    assert((dockMax>0)===(count===48),'unexpected pagination');
  }
  const a=openApp('settings','appearance');
  await wait(120);
  hostConfig.preview=false;
  a.isDirty=()=>true;
  await sessionMenu('关机…');
  assert(!$('dialog[open]')&&sessionCalls().length===5,'unsaved document bypassed');
  delete a.isDirty;
  hostConfig.preview=true;
  log('Session menu, preview, confirmations, cancellation and unsaved document guards OK');
  a.goto('dock');await wait(80);
  for(const key of ['hideTaskbar','pauseAnimations']){
    const option=$('[data-bind="'+key+'"]',a);
    assert(option?.checked&&option.disabled,'preview must not alter Windows preferences: '+key);
  }
  a.goto('appearance');await wait(80);
  const strength=$('[data-bind=glassStrength]',a);
  strength.value=100;strength.dispatchEvent(new Event('input',{bubbles:true}));
  await capture('glass');
  log('glass',getComputedStyle($('.settingsApp',a)).backgroundColor,getComputedStyle($('.setGroup',a)).backgroundColor);
  a.goto('about');await wait(80);
  $('[data-app-data="open"]',a).click();
  await until(()=>calls.some(([k])=>k==='desktop.openAppData'),'app data folder button');
  a.goto('wall');await wait(150);
  assert($$('[data-wall]',a).length>=20,'wallpaper tiles missing');
  assert(Object.keys(guangyuNames).length===8,'incomplete Guangyu series');
  for(const id of Object.keys(guangyuNames)){
    const tile=$('[data-wall="'+id+'"] > div',a);
    assert(tile.style.backgroundImage.includes(id+'.jpg'),'expected small tile '+id);
    const pic=new Image();
    pic.src='/wall/'+id+'.jpg';
    await pic.decode();
    assert(pic.naturalWidth===480&&pic.naturalHeight===270,'thumbnail dimensions '+id);
  }
  $('[data-wall="guangyu-01"]',a).click();
  assert($('#wall').style.backgroundImage.includes('guangyu-01.png'),'6K desktop route');
  const scene=new Image();
  scene.src='/wall/guangyu-01.png';
  await scene.decode();
  assert(scene.naturalWidth===6016&&scene.naturalHeight===3384,'6K original');
  await capture('wallpapers');
  setPref('pairedWall',true);
  setPref('theme','dark');
  assert($('#wall').style.backgroundImage.includes('guangyu-01.png'),'static wallpaper changed with theme');
  setPref('theme','light');
  setPref('pairedWall',false);
  $('[data-wall="prism"]',a).click();
  assert($('#wall').style.backgroundImage.includes('prism.svg'),'wallpaper preview');
  setPref('pairedWall', true);
  setPref('theme', 'dark');
  assert($('#wall').style.backgroundImage.includes('prism-dark.svg'),'dark pair missing');
  setPref('theme', 'light');
  assert($('#wall').style.backgroundImage.includes('prism.svg'),'light pair missing');
  setPref('pairedWall', false);
  $('[data-wall="islands"]',a).click();
  let rejectModes;
  mockLight.modes=new Promise((_,reject)=>{rejectModes=reject;});
  a.goto('display');await wait(80);
  const display=selector=>$(selector,a);
  const light=(kind,root=a)=>$('[data-light="'+kind+'"] input',root);
  const softwareSlider=light('software');
  assert(!display('[data-monitor]')&&softwareSlider&&!softwareSlider.disabled,'display query blocked software dimming');
  rejectModes(Error('模拟显示模式读取失败'));
  await until(()=>display('[data-reload]'),'missing mode retry');
  assert(softwareSlider===light('software')&&!softwareSlider.disabled,'display failure replaced brightness control');
  mockLight.modes=null;
  display('[data-reload]').click();
  await until(()=>display('[data-monitor]'),'mode reload');
  assert(softwareSlider===light('software'),'mode reload replaced brightness control');
  assert(!calls.some(([k])=>k==='brightness.set'||k==='dim.set'),'mount changed a light level');
  assert(light('hardware').value==='68'&&light('software').value==='82','simultaneous brightness levels');
  mockLight.available=false;
  await window.edgeAction({action:'status',id:'center'});
  await until(()=>light('hardware',popup)?.disabled&&!light('software',popup)?.disabled,'hardware failure disables only one control');
  assert(!light('software').disabled&&light('software').value==='82','software lost in settings');
  await capture('brightness');
  mockLight.available=true;
  $('[data-light=hardware] button',popup).click();
  await until(()=>!light('hardware').disabled&&!light('hardware',popup).disabled,'retry hardware brightness');
  light('hardware').scrollIntoView({block:'center'});
  await capture('dual-light');
  lights.hardware.set(48);lights.software.set(71);
  assert(light('hardware',popup).value==='48'&&light('software').value==='71','settings and center out of sync');
  dismiss();
  await until(()=>mockLight.hardware===48&&mockLight.software===71,'writes lost when popup closed');
  log('Dual brightness controls, hardware retry and independent software dimming passed');
  assert(display('[data-raise-hz]')?.textContent.includes('60 Hz'),'low refresh recommendation');
  assert(!calls.some(([k])=>k==='display.preview'),'selection applied without consent');
  await capture('display');
  display('[data-raise-hz]').click();await wait(80);
  const change=calls.find(([k])=>k==='display.preview')?.[1];
  assert(change?.id==='mock-display'&&change.width===3840&&change.height===2160&&change.hz===60,'unexpected preview');
  assert(!display('[data-raise-hz]')&&display('[data-revert]')&&display('[data-keep]'),'missing timer controls');
  display('[data-revert]').click();await wait(60);
  assert(calls.find(([k])=>k==='display.revert')?.[1].token===123,'display revert');
  assert(!smootherMode({width:1920,height:1080,hz:60},testModes),'do not warn for normal refresh');
  assert(!smootherMode({width:1080,height:1920,hz:17},testModes),'do not change orientation or resolution');
  a.goto('appearance');
  winAction(a,'zoom');
  const barShown=sel=>getComputedStyle($(sel)).visibility!=='hidden';
  const edgeMove=y=>window.dispatchEvent(new PointerEvent('pointermove',{clientX:innerWidth/2,clientY:y}));
  assert(a.offsetHeight===innerHeight&&a.offsetTop===0,'window failed to cover both bars');
  assert(!barShown('#bar')&&!barShown('#dockZone'),'maximized bars still visible');
  edgeMove(1);assert(barShown('#bar')&&!barShown('#dockZone'),'top edge must reveal only the menu');
  assert(a.offsetTop===29&&a.offsetTop+a.offsetHeight===innerHeight,'revealed menu covers the traffic lights');
  edgeMove(55);await wait(550);
  assert(barShown('#bar')&&a.offsetTop===29,'menu moved while approaching traffic lights');
  edgeMove(innerHeight/2);await wait(560);
  edgeMove(innerHeight-1);assert(!barShown('#bar')&&barShown('#dockZone'),'bottom edge must reveal only Dock');
  assert(a.offsetTop===0,'inactive menu leaves a gap');
  setCompanion(true,false,0,true);
  assert(a.offsetTop===29&&a.offsetTop+a.offsetHeight===innerHeight,'floating menu covers the traffic lights');
  setCompanion(true,false,0,false);
  assert(a.offsetTop===0,'floating menu inline offset was not restored');
  setCompanion(false,false,0,false);
  edgeMove(innerHeight/2);await wait(600);
  assert(!barShown('#bar')&&!barShown('#dockZone'),'auto-hide after leaving');
  winAction(a,'zoom');
  assert(barShown('#bar')&&barShown('#dockZone'),'normal bars did not return');
  // WebView2 ignores capture for synthetic events. Stub only that platform call.
  const dragHeader=$('[data-drag]',a), bounds=a.getBoundingClientRect();
  const begin=(owner,kind='')=>{
    owner.setPointerCapture=()=>{};
    beginWindowDrag(a,{pointerId:72,clientX:0,clientY:0,target:owner,preventDefault(){}},kind);
    delete owner.setPointerCapture;
  };
  const dragEvent=(type,x,y,id=72)=>window.dispatchEvent(new PointerEvent(type,{pointerId:id,clientX:x,clientY:y,isPrimary:true}));
  begin(dragHeader);
  const oldRaf=window.requestAnimationFrame;
  let frames=0;
  window.requestAnimationFrame=cb=>{frames++;return oldRaf.call(window,cb);};
  for(let i=0;i<1000;i++)dragEvent('pointermove',(i%2?-1:1)*65,(i%7)*10);
  dragEvent('pointermove',36.4,147.2);
  dragEvent('pointermove',-300,-300,13);
  window.requestAnimationFrame=oldRaf;
  assert(frames===1,'expected 1 animation frame for 1000 moves, got '+frames);
  await new Promise(resolve=>requestAnimationFrame(resolve));
  const r1=a.getBoundingClientRect();
  assert(r1.bottom>dock.getBoundingClientRect().top&&Math.abs(r1.x-bounds.x-36.4)<1,'under-Dock drag was constrained or incorrect');
  assert(a.style.transform.includes('translate3d'),'drag forced layout');
  dragEvent('pointerup',36.4,147.2);
  assert(!currentDrag&&!a.style.transform&&Math.abs(a.getBoundingClientRect().x-r1.x)<1,'drag release jumped');
  begin(dragHeader);dragEvent('pointermove',-36.4,-147.2);dragEvent('pointercancel',-36.4,-147.2);
  assert(!currentDrag&&!a.classList.contains('is-dragging'),'drag cancellation leaked');
  for(const direction of ['se','nw','ne','sw','n','e','s','w']){
    const g=$('.grip[data-resize="'+direction+'"]',a);
    const start=a.getBoundingClientRect();
    begin(g,direction);
    const x=direction.includes('e')?-13:13,y=direction.includes('s')?-9:9;
    dragEvent('pointermove',x,y);dragEvent('pointerup',x,y);
    assert(!currentDrag&&!a.classList.contains('is-sizing'),'resize cleanup');
    assert(a.offsetWidth<start.width-8||a.offsetHeight<start.height-5,'resize handle '+direction);
    Object.assign(a.style,{left:start.x+'px',top:start.y+'px',width:start.width+'px',height:start.height+'px'});
  }
  log('1001 moves coalesced, cancellation and all eight resize handles passed');
  const second=openApp('notes');
  await pressDock('settings',null,'desktop');
  assert(!a.hidden&&topPane===a,'bring covered app forward');
  await pressDock('settings',null,'desktop');
  assert(a.hidden&&topPane===second,'second click must minimize');
  await pressDock('settings',null,'desktop');
  assert(!a.hidden&&topPane===a,'third click must restore');
  setPref('stageManager',true);
  await wait(620);
  assert(second.classList.contains('stage-away')&&!a.classList.contains('stage-away'),'stage visibility');
  const tile=$('.nm-stage [data-id="notes"]');
  assert(tile,'missing stage item');
  log('thumbnail',tile.querySelector('img')?.src.slice(0,22));
  if(HTMLCanvasElement.prototype.requestPaint)assert(tile.querySelector('img'),'stage lost preview');
  await Stage.action({id:'notes',join:true});
  assert(Stage.grouped('settings')&&!a.classList.contains('stage-away'),'shift group');
  Stage.leave('settings');
  assert(a.classList.contains('stage-away'),'leave group');
  openApp('calculator');openApp('calendar');openApp('settings','dock');
  await wait(580);
  await capture('stage');
  assert($$('.nm-stage .st-cell').length===3,'visible stage count');
  setPref('stageManager',false);
  assert(![...panes.values()].some(w=>w.classList.contains('stage-away')),'stage did not release windows');
  for (const root of [...panes.values()])if(root!==a)winAction(root,'close');
  setPref('reduce',false);await wait(150);
  log('allow',allowFlight(),motionPreference.matches,document.hidden,a.hidden,a.className,a.offsetWidth,overlay.hidden);
  winAction(a,'min');log('has flight',flights.has(a));await wait(170);
  assert(flights.has(a),'flight missing');
  const first=flights.get(a).animation;
  log('renderer',first.texture?'webgl':'fallback');
  if(first.texture&&first.started){
    const contour=WindowMotion.outline(a);
    assert(contour?.length>=4&&contour.length<=96&&contour.flat().every(Number.isFinite),'missing GPU flight outline');
  }
  await pressDock('settings',null,'desktop');
  await wait(620);
  assert(!flights.size&&!a.hidden&&!a.inert&&!a.classList.contains('motion-hidden'),'reversed flight leaked');
  // Force the no-preview path, then pause WAAPI indefinitely. Neither a
  // missing finish callback nor a renderer that throws may strand a pane.
  const block=document.createElement('span');
  block.dataset.noPreview='';
  a.append(block);
  const animate=a.animate.bind(a);
  a.animate=(...args)=>{
    const effect=animate(...args);
    effect.pause();
    return effect;
  };
  winAction(a,'min');
  assert(flights.get(a)?.animation.effect,'expected WAAPI fallback');
  await until(()=>!flights.has(a),'paused minimize remained on screen');
  assert(a.hidden&&!a.inert&&!a.classList.contains('win-depart'),'paused pane still intercepts input');
  activate(a);
  await until(()=>!flights.has(a),'paused restore blocked the window');
  assert(!a.hidden&&!a.inert&&getComputedStyle(a).opacity==='1','paused restore left a transparent pane');
  delete a.animate;
  block.remove();
  const startMotion=WindowMotion.start;
  WindowMotion.start=root=>{
    root.classList.add('motion-hidden');
    return {cancel(){throw Error('lost context')},reverse(){throw Error('lost context')}};
  };
  try{winAction(a,'min');activate(a);}finally{WindowMotion.start=startMotion;}
  assert(!flights.size&&!a.hidden&&!a.inert&&getComputedStyle(a).opacity==='1','interrupted animation leaked');
  log('Stalled WAAPI, failed GPU cancellation and focus recovery passed');
  setPref('reduce',true);
  guard();
  log('Stage, Dock, glass and reversal passed');
  const vault=openApp('macapps');
  await wait(70);
  const vb=s=>$(s,vault);
  assert(vb('[data-mv=try]'),'scion offline UI');
  await capture('macapps');
  vb('[data-mv=try]').click();
  assert(!vb('.mv-confirm').hidden&&vb('.mv-confirm').textContent.includes('AppContainer'),'missing app consent');
  vb('[data-mv=cancel]').click();
  assert(!calls.some(([key])=>key==='mac.trial'),'unexpected application launch');
  vb('.mv-mode select').value='arm64';
  vb('[data-mv=try]').click();vb('[data-mv=remove]').click();await wait(40);
  assert(calls.some(([key,d])=>key==='mac.trial'&&d.confirm&&d.arch==='arm64'),'wrong architecture');
  assert(vb('.mv-report').textContent.includes('异常退出')&&!vb('.mv-report script'),'diagnostic UI');
  vb('[data-mv=diagnose]').click();
  assert(!calls.some(([key])=>key==='mac.selfcheck'),'started selftest before clicking');
  vb('[data-mv=selfcheck]').click();await wait(60);
  assert(calls.some(([key,d])=>key==='mac.selfcheck'&&d.confirm&&Object.keys(d).length===1),'user supplied program sent to selftest');
  assert($$('.mv-selftest .passed',vault).length===4&&vb('.mv-selftest').textContent.includes('四项检查通过'),'selftest result missing');
  await capture('selfcheck');
  winAction(vault,'close');
  for(const id of Object.keys(bundledApps)){
    try{
      const r=openApp(id);
      assert(r&&r.classList?.contains('win')&&r.offsetHeight>120,'app open failed');
      await wait(25);
      assert(r.querySelector('[data-drag]')&&r.querySelector('[data-win="close"]'),'title bar');
      assert(r.textContent.trim().length>0,'empty app');
      if(['store','maps','chess','sysinfo','quicktime','news','grapher'].includes(id))await capture(id);
      if(id==='store'){
        const b=s=>$(s,r);
        assert(b('.mc-app[data-arg="Obsidian.Obsidian"] .mc-own'),'missing installed badge in discovery');
        const discoverEntry=b('.mc-app[data-arg="Obsidian.Obsidian"]');
        assert(discoverEntry.querySelector('.mc-history-line')?.textContent.includes('仅当前用户'),'scope missing after late inventory');
        assert(discoverEntry.querySelector('.mc-caption').title.includes('Obsidian.Obsidian'),'card missing package tooltip');
        b('[data-arg="installed"]').click();await wait(60);
        assert($$('.mc-results .mc-app',r).length===4&&$$('.mc-results .mc-own',r).length===1,'receipt mismatch');
        assert($$('.mc-results .mc-tag',r).length===4,'platform tag');
        await capture('installed');
        b('.mc-own-only').click();await wait(50);
        assert($$('.mc-results .mc-app',r).length===1&&b('.mc-results').textContent.includes('Obsidian'),'managed filter');
        b('.mc-results .mc-app').click();await wait(50);
        for(const label of ['WinGet','Obsidian.Obsidian','经 nearlyMac 安装',' Windows','安装时间','记录范围'])assert(b('main').textContent.includes(label),'missing detail '+label);
        await capture('receipt');
          b('[data-arg="history"]').click();await wait(55);
          assert($$('.mc-entry',r).length===3,'missing install history');
          b('.mc-entry summary').click();await wait(55);
          assert(b('.mc-entry[open]').textContent.includes('c'.repeat(64)),'receipt hash missing');
          await capture('history');
          b('[data-market="back"]').click();await wait(55);
          b('[data-market="locate"]').click();await wait(55);
          assert(!$('.launchDrawer').hidden&&$('.launchDrawer input').value==='Obsidian','store launchpad search');
          closeOverlay();
          b('[data-market="back"]').click();await wait(60);
          assert(b('.mc-own-only').checked&&$$('.mc-results .mc-app',r).length===1,'store filter not retained on back');
      }
      winAction(r,'close');
      assert(!panes.has(id),'close failed');
      guard();
    }catch(error){throw new Error(id+' '+error.stack);}
  }
  log('All registered apps mounted and disposed');
  guard();
  send('ok');
})().catch(err=>window.notifyTest(err.stack||err));
