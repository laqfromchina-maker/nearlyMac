// Local utility apps. Only persisted deadlines and their alert are shell-wide.
// All high-frequency display work is tied to a live Clock window.
(() => {
  'use strict';
  let serial=0;
  function suiteIcon(id) {
    if(id==='text')return appIcon('text');
    if(id==='contacts'){
      const key='suiteIcon'+(++serial);
      return `<svg width="100%" height="100%" viewBox="0 0 100 100" aria-hidden="true">
        <defs><linearGradient id="${key}" x2="0" y2="1"><stop stop-color="#dda978"/><stop offset="1" stop-color="#b77543"/></linearGradient></defs>
        <rect x="3" y="3" width="94" height="94" rx="23" fill="url(#${key})"/>
        <path d="M17 7V93" stroke="#76422166" stroke-width="1.5" stroke-dasharray="3 2"/>
        <path d="M85 17H96V37H85Z" fill="#ff544c"/><path d="M85 37H97V57H85Z" fill="#53be65"/>
        <path d="M85 57H97V77H85Z" fill="#59a9ff"/>
        <circle cx="49" cy="50" r="29" fill="#f2ece4"/><circle cx="49" cy="42" r="11" fill="#b89577"/>
        <path d="M29 70Q33 55 49 55T69 70Q49 88 29 70Z" fill="#b89577"/>
      </svg>`;
    }
    if(id!=='stickies'&&id!=='reminders')return appIcon(id);
    const key='suiteIcon'+(++serial),note=id==='stickies';
    const art=note?`<path d="M22 18L86 25L80 89L15 82Z" fill="#db8526"/>
      <path d="M23 14L85 28L72 88L10 75Z" fill="#f2bc38"/>
      <path d="M15 20L80 12L86 64L69 81L23 86Z" fill="url(#${key}paper)"/>
      <path d="M69 81L68 66L86 64Z" fill="#fccd44"/>
      <path d="M15 20L80 12L81 23L16 31Z" fill="#ffc63266"/>`:
      ['#168aff','#ff4545','#ff9c00'].map((c,i)=>`<g transform="translate(0 ${24*i})">
        <circle cx="23" cy="26" r="9" stroke="${c}" stroke-width="1.6" fill="none"/>
        <circle cx="23" cy="26" r="5.6" fill="${c}"/>
        <path d="M40 26H84" stroke="#babac0" stroke-width="2.8" stroke-linecap="round"/></g>`).join('');
    return `<svg width="100%" height="100%" viewBox="0 0 100 100" aria-hidden="true">
      <defs><linearGradient id="${key}" x2="0" y2="1"><stop stop-color="${note?'#fff5ac':'#ffffff'}"/><stop offset="1" stop-color="${note?'#ffc93b':'#eceef2'}"/></linearGradient>
      <linearGradient id="${key}paper" x2="0" y2="1"><stop stop-color="#fffcdc"/><stop offset="1" stop-color="#ffec6e"/></linearGradient></defs>
      <path d="M34 3H66Q97 3 97 34V66Q97 97 66 97H34Q3 97 3 66V34Q3 3 34 3Z" fill="url(#${key})" stroke="#0001"/>${art}</svg>`;
  }

  const reminders=read('suite-reminders',{lists:['提醒事项','工作','生活'],items:[],view:'0'});
  const blank=()=>({body:'',color:0,stamp:Date.now()});
  const notes=read('suite-stickies',{index:0,items:[blank()]});
  const colors=['#ffec8b','#bdf0ac','#a8e8ff','#ffc6d1','#dac6ff','#f4f4ef'];
  const dateKey=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  const dueOrder=(a,b)=>(a.due||'z').localeCompare(b.due||'z');
  const shortDue=due=>due?((due.slice(0,10)===dateKey(new Date())?'今天':due.slice(5,10).replace('-','/'))+' '+due.slice(11,16)):'';
  function drawStickyWidget(root) {
    const n=notes.items[notes.index];
    const [head,...rest]=n.body.trim().split('\n');
    root.style.background=colors[n.color];
    root.innerHTML=`<b>${esc(head?.slice(0,80)||'便签')}</b><p>${esc(rest.join('\n').slice(0,130)||(!head?'点按写点什么…':''))}</p><small>${new Date(n.stamp).toLocaleDateString('zh-CN')}</small>`;
  }
  function drawReminderWidget(root) {
    const list=reminders.items.filter(t=>!t.done).sort(dueOrder);
    root.innerHTML=`<header><strong>${list.length}</strong><i>${icon('check',16)}</i></header>
      <b>提醒事项</b>${list.slice(0,3).map(item=>`<div><i></i>${esc(item.title)}</div>`).join('')||'<p>没有待办事项</p>'}`;
  }
  function mountWidget(root,id,draw) {
    root.classList.add('su-widget','su-w-'+id);
    root.innerHTML='';
    const b=document.createElement('button');
    b.type='button';
    b.setAttribute('aria-label',id==='stickies'?'打开便签':'打开提醒事项');
    b.addEventListener('click',()=>openApp(id));
    root.append(b);draw(b);
  }
  const mountReminderWidget=root=>mountWidget(root,'reminders',drawReminderWidget);
  const mountStickyWidget=root=>mountWidget(root,'stickies',drawStickyWidget);
  function saveNotes(){
    const ok=save('suite-stickies',notes);
    $$('.su-w-stickies>button').forEach(drawStickyWidget);
    return ok;
  }

  let alertHandle=0;
  function scheduleAlert(){
    clearTimeout(alertHandle);
    const now=Date.now();
    const due=[];
    let next=Infinity;
    for(const item of reminders.items){
      if(item.done||!item.due||item.alerted)continue;
      const at=new Date(item.due).getTime();
      if(at<=now){item.alerted=true;due.push(item.title);}
      else if(Number.isFinite(at))next=Math.min(next,at);
    }
    if(due.length) {
      save('suite-reminders',reminders);
      for (const item of due) notifyLocal('reminders', item);
    }
    if(next!==Infinity)alertHandle=setTimeout(scheduleAlert,Math.min(next-now+50,2147483000));
  }
  function saveTasks(){
    const ok=save('suite-reminders',reminders);
    $$('.su-w-reminders>button').forEach(drawReminderWidget);
    scheduleAlert();
    return ok;
  }
  scheduleAlert();

  function mountStickies(root,initial) {
    const el=s=>$(s,root);
    root.innerHTML=`<section class="su-sticky">
      <header data-drag>${traffic()}<button data-prev title="上一张">${icon('left',16)}</button><span></span><button data-next title="下一张">${icon('right',16)}</button><button data-add title="新建便签">${icon('plus',18)}</button></header>
      <textarea placeholder="写点什么…" aria-label="便签内容" spellcheck="false"></textarea>
      <footer>${['黄色','绿色','蓝色','粉色','紫色','白色'].map((c,i)=>`<button data-color="${i}" style="background:${colors[i]}" title="${c}"></button>`).join('')}
        <button data-delete>删除</button><button data-cancel hidden>取消</button></footer>
    </section>`;
    const field=el('textarea'), remove=el('[data-delete]'), cancel=el('[data-cancel]');
    const active=()=>notes.items[notes.index];
    function confirm(on){
      cancel.hidden=!on;
      remove.textContent=on?'确认删除':'删除';
    }
    function color(){
      el('.su-sticky').style.background=colors[active().color];
      for(const b of $$('[data-color]',root))b.setAttribute('aria-pressed',String(+b.dataset.color===active().color));
    }
    function change(next){
      notes.index=(next+notes.items.length)%notes.items.length;
      el('header span').textContent=(notes.index+1)+' / '+notes.items.length;
      el('[data-next]').disabled=el('[data-prev]').disabled=notes.items.length===1;
      field.value=active().body;field.scrollTop=0;
      color();confirm(false);saveNotes();field.focus();
    }
    function add(){notes.items.push(blank());change(notes.items.length-1);}
    el('[data-prev]').addEventListener('click',()=>change(notes.index-1));
    el('[data-next]').addEventListener('click',()=>change(notes.index+1));
    el('[data-add]').addEventListener('click',add);
    field.addEventListener('input',()=>{
      active().body=field.value;active().stamp=Date.now();
      confirm(false);saveNotes();
    });
    for(const b of $$('[data-color]',root))b.addEventListener('click',()=>{
      active().color=+b.dataset.color;color();confirm(false);saveNotes();
    });
    remove.addEventListener('click',()=>{
      if(cancel.hidden&&active().body){confirm(true);return;}
      notes.items.splice(notes.index,1);
      if(!notes.items.length)notes.items.push(blank());
      change(Math.min(notes.index,notes.items.length-1));
    });
    cancel.addEventListener('click',()=>confirm(false));
    root.goto=to=>to==='new'?add():change(notes.index);
    root.goto(initial);
  }

  function mountReminders(root,initial) {
    root.innerHTML=`<section class="su-tasks"><aside><header data-drag>${traffic()}</header>
      <label>${icon('search',15)}<input type="search" placeholder="搜索" aria-label="搜索提醒事项"></label>
      <div class="su-lists"></div>
      <form class="su-new-list"><button title="添加列表">${icon('plus',17)}</button><input maxlength="32" aria-label="添加列表" placeholder="添加列表"></form>
    </aside>
    <main><header data-drag><button class="su-plus" title="新建提醒事项">${icon('plus',22)}</button></header>
      <h2></h2>
      <div class="su-items"></div>
      <form class="su-add-item"><button title="添加提醒事项">${icon('plus',20)}</button>
        <input type="text" maxlength="160" placeholder="新建提醒事项" aria-label="新建提醒事项">
        <input type="datetime-local" aria-label="提醒时间" title="提醒时间"></form>
    </main></section>`;
    const el=s=>$(s,root), lists=el('.su-lists'), items=el('.su-items'), add=el('.su-add-item');
    const query=el('[type=search]'), text=$('[type=text]',add), due=$('[type=datetime-local]',add);
    const views={today:'今天',scheduled:'计划',all:'全部',done:'已完成'};
    const active=()=>[...reminders.items].filter(t=>!t.done);
    function filtered(k) {
      if(k==='done')return reminders.items.filter(t=>t.done);
      if(k==='all')return active();
      if(k==='today')return active().filter(t=>t.due&&t.due.slice(0,10)<=dateKey(new Date()));
      if(k==='scheduled')return active().filter(t=>t.due);
      return active().filter(t=>t.list===Number(k));
    }
    function listButton(k,label,mark){
      return `<button type="button" data-list="${k}" aria-pressed="${reminders.view===k&&!query.value}"><i>${mark}</i><span>${esc(label)}</span><b>${filtered(k).length}</b></button>`;
    }
    function refresh(){
      const k=reminders.view;
      const term=query.value.trim().toLowerCase();
      const shown=(term? reminders.items.filter(t=>t.title.toLowerCase().includes(term)):filtered(k)).sort(dueOrder);
      lists.innerHTML=`<div>${Object.entries(views).map(([v,label],i)=>listButton(v,label,[new Date().getDate(),icon('time',15),icon('layers',15),icon('check',15)][i])).join('')}</div>
        <h4>我的列表</h4>${reminders.lists.map((s,i)=>listButton(String(i),s,'≡')).join('')}`;
      el('h2').innerHTML=`<span>${esc(term?'搜索结果':views[k]||reminders.lists[Number(k)])}</span><b>${shown.length}</b>`;
      items.innerHTML=shown.map(t=>`<div class="su-row ${t.done?'su-finished':''}" data-row="${reminders.items.indexOf(t)}">
        <button class="su-check" aria-pressed="${t.done}" title="${t.done?'标记为未完成':'完成'}">${t.done?icon('check',14):''}</button>
        <div><input value="${esc(t.title)}" type="text" maxlength="160" aria-label="编辑提醒事项">
        <label><small>${esc(reminders.lists[t.list])}</small>
        <input type="datetime-local" aria-label="提醒时间" value="${esc(t.due)}" class="${!t.done&&new Date(t.due)<new Date()?'su-late':''}"></label></div>
        <button class="su-remove" title="删除">${icon('x',15)}</button></div>`).join('')||`<p>${term?'没有匹配的提醒事项':k==='done'?'没有已完成的提醒事项':'没有待办事项'}</p>`;
    }
    function select(k){
      if(!Object.hasOwn(views,k)&&!reminders.lists[Number(k)])k='0';
      reminders.view=String(k);query.value='';
      due.value=k==='today'?dateKey(new Date())+'T23:59':'';
      saveTasks();refresh();
    }
    lists.addEventListener('click',e=>{const b=e.target.closest('[data-list]');if(b)select(b.dataset.list);});
    query.addEventListener('input',refresh);
    el('.su-new-list').addEventListener('submit',e=>{
      e.preventDefault();
      const input=$('input',e.currentTarget), title=input.value.trim();
      if(!title){input.focus();return;}
      if(!reminders.lists.includes(title))reminders.lists.push(title);
      select(String(reminders.lists.indexOf(title)));input.value='';
    });
    el('.su-plus').addEventListener('click',()=>text.focus());
    add.addEventListener('submit',e=>{
      e.preventDefault();
      if(!text.value.trim()){text.focus();return;}
      const k=reminders.view, list=Number.isInteger(Number(k))?Number(k):0;
      reminders.items.push({list,title:text.value.trim(),due:due.value,done:false,alerted:false});
      text.value='';
      select(query.value||k==='done'||(k==='scheduled'&&!due.value)||(k==='today'&&due.value.slice(0,10)!==dateKey(new Date()))?String(list):k);
      text.focus();
    });
    const fromRow=target=>reminders.items[Number(target.closest('[data-row]')?.dataset.row)];
    items.addEventListener('click',e=>{
      const task=fromRow(e.target);
      if(!task)return;
      if(e.target.closest('.su-check'))task.done=!task.done;
      else if(e.target.closest('.su-remove')){
        const b=e.target.closest('.su-remove');
        if(b.textContent!=='确认删除'){b.textContent='确认删除';return;}
        reminders.items.splice(reminders.items.indexOf(task),1);
      }else return;
      saveTasks(); refresh();
    });
    items.addEventListener('input',e=>{
      const t=fromRow(e.target);
      if(t&&e.target.type==='text'&&e.target.value.trim()){t.title=e.target.value.trim();saveTasks();}
    });
    items.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing)e.target.blur();});
    items.addEventListener('change',e=>{
      const t=fromRow(e.target);if(!t)return;
      if(e.target.type==='text')e.target.value=t.title;
      else if(e.target.type==='datetime-local'){
        t.due=e.target.value;t.alerted=false;saveTasks();
        e.target.classList.toggle('su-late',new Date(t.due)<new Date());
      }
    });
    root.goto=to=>{if(to==='new')text.focus();else select(to||reminders.view);};
    select(initial==='new'?reminders.view:initial||reminders.view);
    if(initial==='new')text.focus();
  }

  const cities=[
    ['北京','Asia/Shanghai'],['上海','Asia/Shanghai'],['香港','Asia/Hong_Kong'],['台北','Asia/Taipei'],
    ['东京','Asia/Tokyo'],['首尔','Asia/Seoul'],['新加坡','Asia/Singapore'],['曼谷','Asia/Bangkok'],
    ['迪拜','Asia/Dubai'],['新德里','Asia/Kolkata'],['悉尼','Australia/Sydney'],['奥克兰','Pacific/Auckland'],
    ['莫斯科','Europe/Moscow'],['伦敦','Europe/London'],['巴黎','Europe/Paris'],['柏林','Europe/Berlin'],
    ['开罗','Africa/Cairo'],['纽约','America/New_York'],['多伦多','America/Toronto'],
    ['芝加哥','America/Chicago'],['洛杉矶','America/Los_Angeles'],['旧金山','America/Los_Angeles'],
    ['温哥华','America/Vancouver'],['圣保罗','America/Sao_Paulo']
  ];
  const zones=read('suite-zones',[0,4,13,17]);
  const timer=read('suite-timer',{deadline:0,total:300,remaining:300,started:false});
  let timerHandle=0;
  function scheduleTimer() {
    clearTimeout(timerHandle);save('suite-timer',timer);
    if(!timer.deadline)return;
    const remaining=timer.deadline-Date.now();
    if(remaining>0){timerHandle=setTimeout(scheduleTimer,remaining+10);return;}
    timer.deadline=0;timer.remaining=0;timer.started=false;
    save('suite-timer',timer);
    notifyLocal('clock','计时器结束');
  }
  if(timer.deadline)scheduleTimer();
  const elapsedText=ms=>pad(Math.floor(ms/60000))+':'+pad(Math.floor(ms/1000)%60)+'.'+pad(Math.floor(ms/10)%100);
  const hms=n=>[Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(pad);
  function face(){
    const ring=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
    return `<svg viewBox="0 0 120 120" aria-hidden="true">
      ${ring(60,i=>`<path d="M60 4v${i%5?2.5:5}" stroke="currentColor" opacity="${i%5?.4:1}" stroke-width="${i%5?.85:1.55}" transform="rotate(${6*i} 60 60)"/>`)}
      ${ring(12,i=>`<text x="${60+42*Math.sin(Math.PI*i/6)}" y="${60-42*Math.cos(Math.PI*i/6)}" dy=".35em" font-size="15" fill="currentColor" text-anchor="middle" font-weight="550">${i||12}</text>`)}
      <g stroke="currentColor" stroke-linecap="round"><path d="M60 61V32" stroke-width="4"/><path d="M60 61V19" stroke-width="3"/><path d="M60 72V7" stroke-width="1.25" stroke="#ff9200"/></g><circle cx="60" cy="60" r="2" fill="#ff9200"/></svg>`;
  }
  function mountClock(root,initial) {
    const tabs={world:'世界时钟',stopwatch:'秒表',timer:'计时器'};
    const el=s=>$(s,root);
    root.innerHTML=`<section class="su-clock"><header data-drag>${traffic()}
      <nav>${Object.entries(tabs).map(([v,label])=>`<button data-clock="${v}">${label}</button>`).join('')}</nav>
      <select aria-label="添加城市"></select></header><main></main></section>`;
    const area=el('main'), select=el('select');
    let tab='', heartbeat=0, clocks=[], running=false, since=0,base=0,laps=[],lastTimer=-1;
    const elapsed=()=>base+(running?performance.now()-since:0);
    function tick(){
      if(root.hidden)return;
      if(tab==='world'){
        const d=new Date();
        for(const c of clocks){
          const [h,m,s]=c.fmt.format(d).split(':').map(Number);
          const angle=[h*30+m*.5,m*6+s*.1,s*6];
          c.hands.forEach((v,i)=>v.setAttribute('transform','rotate('+angle[i]+' 60 60)'));
          c.face.classList.toggle('su-night',h<6||h>=18);
          c.time.textContent=pad(h)+':'+pad(m);
          c.day.textContent=c.date.format(d);
        }
      }else if(tab==='stopwatch'){
        el('output').textContent=elapsedText(elapsed());
      }else {
        if(lastTimer!==timer.deadline){showTimer();return;}
        if(!timer.started)return;
        const seconds=timer.deadline?Math.max(0,(timer.deadline-Date.now())/1000):timer.remaining;
        el('output').textContent=hms(Math.ceil(seconds)).join(':');
        el('.su-ring').style.setProperty('--sweep',360*seconds/timer.total+'deg');
      }
    }
    function world(){
      select.innerHTML='<option value="">＋ 城市</option>'+cities.map(([name],i)=>zones.includes(i)?'':`<option value="${i}">${name}</option>`).join('');
      area.innerHTML=`<div class="su-cities">${zones.map((v,i)=>`<section><button data-drop="${i}" title="移除城市" ${zones.length===1?'disabled':''}>${icon('x',14)}</button>
        <b>${cities[v][0]}</b><small></small>${face()}<time></time></section>`).join('')}</div>`;
      clocks=$$('.su-cities section',area).map((node,i)=>{
        const timeZone=cities[zones[i]][1];
        return {hands:$$('svg g path',node),face:$(':scope > svg',node),
          time:$('time',node),day:$('small',node),
          fmt:new Intl.DateTimeFormat('en-GB',{timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'}),
          date:new Intl.DateTimeFormat('zh-CN',{timeZone,month:'numeric',day:'numeric',weekday:'short'})};
      });
      tick();
    }
    function stopwatch(){
      area.innerHTML=`<div class="su-watch">
        <output></output>
        <div class="su-controls">
          <button data-lap ${running||base?'':'disabled'}>${running?'计次':'复位'}</button>
          <button data-run class="${running?'su-stop':'su-start'}">${running?'停止':base?'继续':'开始'}</button>
        </div><div class="su-laps">${laps.map((total,i)=>`<div>计次 ${i+1}<span>${elapsedText(total-(laps[i-1]||0))}</span><b>${elapsedText(total)}</b></div>`).reverse().join('')}</div>
      </div>`;
      tick();
    }
    function showTimer(){
      lastTimer=timer.deadline;
      const fields=hms(timer.total).map((n,i)=>`<input aria-label="${['小时','分钟','秒'][i]}" type="number" min="0" max="${i?59:99}" value="${n}">`).join(':');
      area.innerHTML=`<div class="su-countdown">
        <div class="su-ring"><div>${timer.started?'<output></output>':`<div class="su-timeedit">${fields}</div><small>小时　 分钟　 秒</small>`}</div></div>
        <div class="su-controls"><button data-stop>取消</button><button data-count class="${timer.deadline?'su-pause':'su-start'}">${timer.deadline?'暂停':timer.started?'继续':'开始'}</button></div>
        <div class="su-presets">${timer.started?'':[1,3,5,10,15].map(n=>`<button data-min="${n}">${n} 分钟</button>`).join('')}</div>
      </div>`;
      tick();
    }
    function open(view){
      clearInterval(heartbeat);clocks=[];
      tab=Object.hasOwn(tabs,view)?view:'world';
      for(const b of $$('[data-clock]',root))b.setAttribute('aria-pressed',String(b.dataset.clock===tab));
      select.hidden=tab!=='world';
      ({world,stopwatch,timer:showTimer})[tab]();
      heartbeat=setInterval(tick,tab==='world'?1000:tab==='stopwatch'?35:180);
    }
    select.addEventListener('change',()=>{
      if(select.value!==''){zones.push(+select.value);save('suite-zones',zones);world();}
    });
    el('nav').addEventListener('click',e=>{if(e.target.dataset.clock)open(e.target.dataset.clock);});
    area.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b)return;
      const k=b.dataset;
      if('drop' in k&&zones.length>1){zones.splice(+k.drop,1);save('suite-zones',zones);world();}
      if('run' in k){
        if(running)base=elapsed();else since=performance.now();
        running=!running;stopwatch();
      }
      if('lap' in k){if(running)laps.push(elapsed());else{base=0;laps=[];}stopwatch();}
      if('min' in k||'stop' in k){
        if('min' in k)timer.total=Number(k.min)*60;
        timer.started=false;timer.deadline=0;timer.remaining=timer.total;
        scheduleTimer();showTimer();
      }
      if('count' in k){
        if(timer.deadline){
          timer.remaining=Math.max(0,(timer.deadline-Date.now())/1000);
          timer.deadline=0;
        }else{
          if(!timer.started){
            const values=$$('.su-timeedit input',area);
            if(!values.every(input=>input.checkValidity())){toast('小时可设为 0 至 99，分钟和秒可设为 0 至 59');return;}
            const seconds=values.reduce((sum,input)=>sum*60+Number(input.value),0);
            if(!seconds){toast('请设置计时时长');return;}
            timer.total=timer.remaining=seconds;timer.started=true;
          }
          timer.deadline=Date.now()+timer.remaining*1000;
        }
        scheduleTimer();showTimer();
      }
    });
    root.goto=open;
    root.addEventListener('dispose',()=>clearInterval(heartbeat),{once:true});
    open(initial);
  }


  function mountText(root) {
    const el=s=>$(s,root);
    root.innerHTML=`<section class="su-text">
      <header data-drag>${traffic()}<strong></strong><button data-new title="新建 (Ctrl + N)">${icon('plus',18)}</button>
        <button data-open title="打开文稿 (Ctrl + O)">打开…</button><button data-save title="另存为 UTF-8 文稿 (Ctrl + S)">另存为…</button></header>
      <nav><select aria-label="显示字体"><option value="Microsoft YaHei UI">微软雅黑</option><option value="SimSun">宋体</option><option value="Consolas">等宽字体</option></select>
        <select aria-label="显示字号">${[12,14,16,18,20,24,28,32].map(s=>`<option ${s===16?'selected':''}>${s}</option>`).join('')}</select>
        <button aria-pressed="true" data-wrap>自动换行</button><span>纯文本</span></nav>
      <textarea aria-label="文稿内容" spellcheck="false"></textarea><footer></footer>
      <div class="su-ask" hidden><div role="dialog" aria-modal="true"><strong></strong><p></p><div>
        <button data-discard>不存储</button><button data-back>取消</button><button data-confirm>存储…</button>
      </div></div></div>
    </section>`;
    const field=el('textarea'), ask=el('.su-ask'), title=el('header strong');
    const [font,size]=$$('nav select',root);
    let source='', name='未命名.txt', encoding='UTF-8', newline='\r\n', busy=false, disposed=false, pending=null;
    const dirty=()=>field.value!==source;
    root.isDirty=dirty;
    function status(){
      title.textContent=name+(dirty()?' — 已编辑':'');
      const value=field.value;
      el('footer').textContent=encoding+'　'+(newline==='\n'?'LF':'CRLF')+'　'+value.split('\n').length+' 行　'+value.length+' 个字符';
    }
    function load(fileName,body,codec){
      newline=body.includes('\r\n')||!body?'\r\n':'\n';
      field.value=body;source=field.value;
      field.setSelectionRange(0,0);field.scrollTop=0;name=fileName;encoding=codec;
      status();field.focus();
    }
    function dismissAsk(){
      const cb=pending;
      pending=null;ask.hidden=true;
      for(const node of $$('header, nav, textarea',root))node.inert=false;
      return cb;
    }
    function confirm(next){
      if(busy||!ask.hidden)return;
      if(!dirty()){next();return;}
      pending=next;
      ask.hidden=false;
      $('strong',ask).textContent='要存储对“'+name+'”所做的更改吗？';
      $('p',ask).textContent='如果不存储，你的更改将丢失。';
      for(const node of $$('header, nav, textarea',root))node.inert=true;
      el('[data-confirm]').focus();
    }
    root.beforeClose=()=>{
      if(busy||!ask.hidden)return false;
      if(!dirty())return true;
      confirm(()=>{source=field.value;winAction(root,'close');});
      return false;
    };
    root.addEventListener('dispose',()=>{disposed=true;},{once:true});
    async function write(after) {
      if(busy)return;
      busy=true;
      const snapshot=field.value, content=snapshot.replaceAll('\n',newline);
      try{
        const file=await rpc('document.save',{name,text:content});
        if(!file||disposed)return;
        name=file.name;encoding='UTF-8';source=snapshot;status();
        toast('已存储“'+name+'”');
      }catch(error){toast('文稿存储失败，'+error.message);return;}
      finally{busy=false;}
      if(!dirty())after?.();
    }
    async function openDocument(){
      if(busy)return;
      busy=true;field.readOnly=true;
      try{
        const file=await rpc('document.open');
        if(!file||disposed)return;
        const data=Uint8Array.fromBase64?Uint8Array.fromBase64(file.data):Uint8Array.from(atob(file.data),c=>c.charCodeAt(0));
        let codec=data[0]===255&&data[1]===254?'UTF-16LE':data[0]===254&&data[1]===255?'UTF-16BE':'UTF-8';
        let body;
        try{body=new TextDecoder(codec,{fatal:true}).decode(data);}
        catch{codec='GB18030';body=new TextDecoder(codec,{fatal:true}).decode(data);}
        if(body.includes('\0'))throw new Error('请选择纯文本文件');
        if(!disposed)load(file.name,body,codec);
      }catch(error){toast('无法打开文稿，'+error.message);}
      finally{busy=false;field.readOnly=false;}
    }
    el('[data-open]').addEventListener('click',()=>confirm(openDocument));
    el('[data-new]').addEventListener('click',()=>confirm(()=>load('未命名.txt','','UTF-8')));
    el('[data-save]').addEventListener('click',()=>write());
    el('[data-confirm]').addEventListener('click',()=>write(dismissAsk()));
    el('[data-back]').addEventListener('click',()=>{dismissAsk();field.focus();});
    el('[data-discard]').addEventListener('click',()=>dismissAsk()?.());
    el('[data-wrap]').addEventListener('click',e=>{
      const wrap=field.wrap!=='off';
      field.wrap=wrap?'off':'soft';
      e.currentTarget.setAttribute('aria-pressed',String(!wrap));
    });
    font.addEventListener('change',()=>field.style.fontFamily=font.value);
    size.addEventListener('change',()=>field.style.fontSize=size.value+'px');
    field.addEventListener('input',status);
    root.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      if(!ask.hidden){if(e.key==='Escape'){e.stopPropagation();dismissAsk();field.focus();}return;}
      if(e.ctrlKey&&!e.altKey){
        const cmd={o:'open',n:'new',s:'save'}[e.key.toLowerCase()];
        if(cmd){e.preventDefault();el('[data-'+cmd+']').click();}
      }
    });
    status();field.focus();
  }

  function mountContacts(root){
    root.innerHTML=`<section class="su-contacts">
      <aside><header data-drag>${traffic()}<button title="添加联系人">${icon('plus',19)}</button></header>
        <label>${icon('search',15)}<input type="search" placeholder="搜索" aria-label="搜索通讯录"></label>
        <div class="su-people"></div><footer></footer></aside>
      <main><header data-drag><strong>通讯录</strong></header><article></article></main>
    </section>`;
    const el=s=>$(s,root), query=el('[type=search]'), list=el('.su-people'), article=el('article');
    const people=read('suite-contacts',[]);
    const rows=[['name','姓名'],['org','公司'],['phone','电话'],['mail','电子邮件'],['address','地址'],['note','备注']];
    let selected=people[0]||null, editing=false;
    const compare=new Intl.Collator('zh-CN',{sensitivity:'base',numeric:true});
    function renderList(){
      const q=query.value.trim().toLowerCase();
      const shown=people.filter(p=>rows.some(([k])=>p[k]?.toLowerCase().includes(q))).sort((a,b)=>compare.compare(a.name,b.name));
      list.innerHTML=shown.map(p=>`<button data-person="${people.indexOf(p)}" aria-pressed="${p===selected}"><i>${esc(Array.from(p.name)[0])}</i><b>${esc(p.name)}</b></button>`).join('');
      el('footer').textContent=shown.length+' 位联系人';
      return shown;
    }
    function show(person){
      selected=person;editing=false;
      query.disabled=el('aside header button[title="添加联系人"]').disabled=false;
      list.inert=false;renderList();
      if(!person){
        article.innerHTML=`<div class="su-no-person">${icon('plus',26)}<button data-new>添加联系人</button></div>`;
        return;
      }
      article.innerHTML=`<div class="su-person"><i>${esc(Array.from(person.name)[0])}</i><div><h2>${esc(person.name)}</h2>${esc(person.org)}</div></div>
        <div class="su-person-actions"><button data-phone ${person.phone?'':'disabled'}>拨打电话</button>
        <button data-mail ${person.mail?'':'disabled'}>发送邮件</button><button data-edit>${icon('edit',14)}编辑</button></div>
        <dl>${rows.slice(2).filter(([k])=>person[k]).map(([k,label])=>`<dt>${label}</dt><dd>${esc(person[k])}</dd>`).join('')}</dl>`;
      article.scrollTop=0;
    }
    function edit(isNew){
      if(editing)return;
      editing=true;
      const old=isNew?null:selected;
      query.disabled=el('aside header button[title="添加联系人"]').disabled=true;
      list.inert=true;
      article.innerHTML=`<form><h3>${old?'编辑联系人':'新建联系人'}</h3>
        ${rows.map(([k,label])=>`<label>${label}${k==='note'?`<textarea name="note" rows="2">${esc(old?.note||'')}</textarea>`:
        `<input name="${k}" type="${k==='mail'?'email':k==='phone'?'tel':'text'}" maxlength="160" value="${esc(old?.[k]||'')}" ${k==='name'?'required':''}>`}</label>`).join('')}
        <footer>${old?'<button type="button" data-delete>删除</button>':''}<button type="button" data-back>取消</button><button type="submit">完成</button></footer>
      </form>`;
      const form=$('form',article);
      form.addEventListener('submit',e=>{
        e.preventDefault();
        const person=Object.fromEntries(rows.map(([k])=>[k,form.elements.namedItem(k).value.trim()]));
        if(!person.name){form.elements.namedItem('name').focus();return;}
        const next=old?people.map(p=>p===old?person:p):[...people,person];
        if(!save('suite-contacts',next))return;
        if(old)people[people.indexOf(old)]=person;else people.push(person);
        query.value='';show(person);
      });
      $('input',article).focus();
    }
    el('aside header button[title="添加联系人"]').addEventListener('click',()=>edit(true));
    query.addEventListener('input',()=>show(renderList()[0]));
    list.addEventListener('click',e=>{
      const b=e.target.closest('[data-person]');if(b)show(people[Number(b.dataset.person)]);
    });
    article.addEventListener('click',e=>{
      const b=e.target.closest('button');if(!b)return;
      const action=b.dataset;
      if('new' in action)edit(true);
      if('edit' in action)edit(false);
      if('back' in action)show(selected);
      if('delete' in action){
        if(b.textContent!=='确认删除'){b.textContent='确认删除';return;}
        if(!save('suite-contacts',people.filter(p=>p!==selected)))return;
        people.splice(people.indexOf(selected),1);query.value='';show(people[0]);
      }
      if('phone' in action)rpc('contact',{type:'tel',value:selected.phone}).catch(toast);
      if('mail' in action)rpc('contact',{type:'mailto',value:selected.mail}).catch(toast);
    });
    show(selected);
  }
  Object.assign(globalThis,{suiteIcon,mountClock,mountReminders,mountStickies,mountReminderWidget,mountStickyWidget,mountText,mountContacts});
})();
