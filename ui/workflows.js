'use strict';

// Workflows run only the fixed actions in this file. No strings are passed
// to shell launchers. All file input and storage remain on this computer.
window.workflowApps=(()=>{
  const definitions={
    shortcuts:['快捷指令',835,545,'Shortcuts 快捷指令 模板 组合 启动'],
    automator:['自动操作',916,580,'Automator 文本 批处理 文件转换'],
    scripteditor:['脚本编辑器',838,548,'Script Editor 本地指令 脚本'],
    tips:['提示',825,545,'Tips 使用指南 帮助 教程'],
    passwords:['密码',789,527,'Passwords 密码生成器 强度 离线保管箱'],
  };
  let uid=0;
  function artwork(id){
    const g='wf-art-'+(++uid);
    const [top,bottom,body]={
      shortcuts:['36325b','161635','<path fill="#59d3ff" d="M12 61Q7 57 13 53L45 33Q50 30 55 33L87 53Q93 57 88 61L55 82Q50 85 45 82Z"/><path fill="#fb537e" d="M12 47Q7 43 13 39L45 18Q50 15 55 18L87 39Q93 43 88 47L55 68Q50 71 45 68Z"/><path fill="#b446ed" d="M20 52L45 36Q50 33 55 36L80 52 55 68Q50 71 45 68Z"/>'],
      automator:['e5edf5','95b7d5','<g stroke="#4c6981" stroke-width="4" fill="none" stroke-linecap="round"><path d="M50 30V17M27 58L14 71M73 58L86 71"/><rect x="34" y="52" width="32" height="27" rx="8" fill="#6ba6de"/><rect x="22" y="27" width="56" height="33" rx="13" fill="#f3faff"/></g><circle cx="50" cy="17" r="6" fill="#ff954a"/><path stroke="#294563" stroke-width="8" stroke-linecap="round" d="M37 42v4M63 42v4"/>'],
      scripteditor:['858aa4','333548','<rect x="20" y="13" width="60" height="74" rx="8" fill="#fff"/><path d="M32 29h32M32 71h18" stroke="#92abc5" stroke-width="4" stroke-linecap="round"/><path d="M39 42L30 50 39 58M61 42L70 50 61 58M55 38L45 62" fill="none" stroke="#458df3" stroke-width="4.3" stroke-linecap="round"/>'],
      tips:['ffdf54','ffa00a','<g fill="white" stroke="white" stroke-linecap="round"><path d="M42 67C42 58 26 52 26 39A24 24 0 0 1 74 39C74 52 58 58 58 67Z"/><path d="M42 74H58M46 81H54" stroke-width="5"/></g><path d="M50 64V47L42 39M50 47L58 39" stroke="#ffc23d" stroke-width="3" fill="none" stroke-linecap="round"/>'],
      passwords:['ffffff','e4e6f4','<g fill="none" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"><g stroke="#218efa" transform="rotate(43 50 50)"><circle cx="39" cy="30" r="12"/><path d="M39 42V78M39 65H50M39 76H47"/></g><g stroke="#38c67d" transform="rotate(-43 50 50)"><circle cx="61" cy="30" r="12"/><path d="M61 42V78M61 65H50M61 76H53"/></g><g stroke="#fa9a17"><circle cx="50" cy="25" r="11"/><path d="M50 36V81M50 66H60M50 78H59"/></g></g>'],
    }[id];
    return `<svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true"><defs><linearGradient id="${g}" x2="0" y2="1"><stop stop-color="#${top}"/><stop offset="1" stop-color="#${bottom}"/></linearGradient></defs><rect x="3" y="3" width="94" height="94" rx="23" fill="url(#${g})" stroke="#0001"/>${body}</svg>`;
  }
  const check=(v,why)=>{if(!v)throw Error(why);};
  const action=(id,label,pic='',primary=false)=>`<button type="button" class="wf-btn${primary?' primary':''}" data-wf="${id}">${pic?icon(pic,16):''}${label}</button>`;
  const option=(value,text)=>`<option value="${esc(value)}">${esc(text)}</option>`;
  const options=o=>Object.entries(o).map(([v,t])=>option(v,t)).join('');
  const key=id=>'nearlyMac.flow.1.'+id;
  function load(id,fallback) {
    try{return JSON.parse(localStorage.getItem(key(id))||'null')??fallback;}
    catch{return fallback;}
  }
  function store(id,v){
    try{localStorage.setItem(key(id),JSON.stringify(v));}
    catch{throw Error('本地存储不可用，未能保存');}
  }
  function frame(root,id,toolbar,body){
    root.innerHTML=`<section class="wf-app wf-${id}"><header data-drag>${traffic()}<strong>${artwork(id)}${definitions[id][0]}</strong><nav>${toolbar}</nav></header>
      <main>${body}</main><footer aria-live="polite"></footer>
      <div class="wf-ask" hidden><div role="alertdialog" aria-modal="true"><strong></strong><p></p><div>${action('cancel','取消')}${action('ok','确定','',true)}</div></div></div></section>`;
    const controller=new AbortController();
    const get=sel=>root.querySelector(sel),all=sel=>[...root.querySelectorAll(sel)];
    const on=(node,type,handler)=>node.addEventListener(type,handler,{signal:controller.signal});
    const button=id=>get('[data-wf="'+id+'"]');
    const status=msg=>{get('.wf-app>footer').textContent=msg;};
    const ask=get('.wf-ask');
    const page=get('.wf-app>main');
    let pending;
    const commands={};
    function dismiss(accepted){
      const fn=pending;pending=null;
      ask.hidden=true;page.inert=get('.wf-app>header').inert=false;
      if(accepted)return fn?.();
    }
    function confirm(title,msg,yes,fn) {
      get('.wf-ask strong').textContent=title;
      get('.wf-ask p').textContent=msg;
      button('ok').textContent=yes;
      page.inert=get('.wf-app>header').inert=true;
      ask.hidden=false;pending=fn;button('cancel').focus();
    }
    const error=e=>{if(!controller.signal.aborted)status(e?.message||'未能完成此操作');};
    const safe=fn=>async(...args)=>{try{await fn(...args);}catch(e){error(e);}};
    on(root,'click',safe(async e=>{
      const b=e.target.closest('[data-wf]');
      if(!b||b.disabled)return;
      if(pending)return dismiss(b.dataset.wf==='ok');
      const cmd=b.dataset.wf;
      if(Object.hasOwn(commands,cmd))return commands[cmd](b);
    }));
    on(root,'keydown',e=>{if(pending&&e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss(false);}});
    on(root,'dispose',()=>controller.abort());
    return {get,all,on,button,status,page,confirm,commands,safe,error,root,signal:controller.signal};
  }

  // The visual and text editors use the same normalized procedure.
  const targets={
    '打开':{
      finder:'访达',calendar:'日历',reminders:'提醒事项',notes:'备忘录',clock:'时钟',weather:'天气',
      mail:'邮件',stickies:'便笺',text:'文本编辑',calculator:'计算器',photos:'照片',music:'音乐',
      activity:'活动监视器',diskutility:'磁盘工具',journal:'手记',board:'无边记',pages:'Pages 文稿',
      numbers:'Numbers 表格',keynote:'Keynote 讲演',playground:'图乐园',automator:'自动操作',tips:'提示',
    },
    '设置':{appearance:'外观',wall:'墙纸',dock:'桌面与程序坞',widgets:'小组件',launch:'启动台',finder:'访达',
      center:'控制中心',notifications:'通知与专注模式',audio:'声音',display:'显示器',devices:'键盘与鼠标',power:'电池与电源',network:'网络与蓝牙'},
    '前往':{home:'主目录',desktop:'桌面',documents:'文稿',downloads:'下载',pictures:'图片',music:'音乐',movies:'影片'},
  };
  const labels={打开:'打开应用',设置:'显示设置',前往:'前往文件夹',等待:'等待毫秒',提示:'显示提示'};
  const templates=[
    {name:'安排今天',steps:['打开 calendar','打开 reminders','打开 notes']},
    {name:'写作时间',steps:['打开 music','前往 documents','打开 pages']},
    {name:'检查电脑状态',steps:['设置 power','打开 diskutility','打开 activity']},
    {name:'装扮桌面',steps:['设置 appearance','等待 1000','设置 wall']},
    {name:'整理下载',steps:['前往 downloads','打开 automator']},
  ];
  function parseStep(line){
    const [,op,value]=line.trim().match(/^(\S+)\s+(.+)$/)||[];
    check(op&&Object.hasOwn(labels,op)&&!/[^\S ]/.test(value),'请输入指令和参数');
    if(op==='等待')check(/^\d{1,4}$/.test(value)&&+value>=50&&+value<=5000,'等待范围为 50 至 5000 毫秒');
    else if(op==='提示')check(value.length<=120&&!/[\u0000-\u001f]/.test(value),'提示最多 120 个字符');
    else check(Object.hasOwn(targets[op],value),'不支持的目标 '+value.slice(0,40));
    return {op,value};
  }
  const showStep=({op,value})=>labels[op]+'　'+(targets[op]?.[value]??value);
  function compile(text,recipes=[]) {
    check(typeof text==='string'&&text.length<=10000,'脚本最多 10000 个字符');
    const steps=[];
    let waits=0;
    for(const [index,line] of text.split(/\r\n?|\n/).entries()){
      const raw=line.trim();
      if(!raw||raw.startsWith('#'))continue;
      try{
        const ref=raw.match(/^运行\s+(.+)$/);
        const recipe=ref&&recipes.find(r=>r.name===ref[1]);
        check(!ref||recipe,'找不到这个已存储的快捷指令');
        for(const row of recipe?recipe.steps:[raw]){
          const step=parseStep(row);
          if(step.op==='等待')waits+=+step.value;
          check(steps.length<24&&waits<=20000,'每次最多 24 步，等待总计不超过 20 秒');
          steps.push({...step,line:index+1});
        }
      }catch(e){throw Error('第 '+(index+1)+' 行 · '+e.message);}
    }
    check(steps.length,'请至少添加一个操作');
    return steps;
  }
  function catalog(){
    const items=load('shortcuts',[]);
    check(Array.isArray(items)&&items.length<=120,'快捷指令库暂时不可用');
    for(const r of items){
      check(typeof r?.name==='string'&&Array.isArray(r.steps),'快捷指令格式不可用');
      for(const row of r.steps)parseStep(row);
    }
    return items;
  }
  function saveRecipe(name,steps,oldName=''){
    const recipes=catalog();
    const i=recipes.findIndex(r=>r.name===oldName);
    check(name&&name.length<=42&&!/[\r\n]/.test(name),'请输入 1 至 42 个字符的名称');
    check(!recipes.some((r,j)=>r.name===name&&i!==j),'名称已存在，请更换名称');
    check(i>=0||recipes.length<120,'最多可存储 120 条快捷指令');
    const next={name,steps:steps.map(s=>s.op+' '+s.value)};
    if(i===-1)recipes.unshift(next);else recipes[i]=next;
    store('shortcuts',recipes);
    window.dispatchEvent(new Event('workflow-catalog'));
  }
  const pickStep=()=>`<select data-kind aria-label="操作">${options(labels)}</select><select data-target aria-label="目标"></select><input data-arg hidden aria-label="指令参数" maxlength="120">${action('append','添加','plus')}`;
  function chooser(c,append,script=false) {
    const kind=c.get('[data-kind]'),target=c.get('[data-target]'),arg=c.get('[data-arg]');
    if(script)kind.insertAdjacentHTML('beforeend',option('运行','调用快捷指令'));
    function update(){
      target.hidden=['等待','提示'].includes(kind.value);
      arg.hidden=!target.hidden;
      if(kind.value==='运行'){
        const all=catalog();
        target.innerHTML=all.map(r=>option(r.name,r.name)).join('')||option('','先存储一条快捷指令');
      }else if(!target.hidden)target.innerHTML=options(targets[kind.value]);
      else{
        arg.value=kind.value==='等待'?'750':'';
        arg.placeholder=kind.value==='等待'?'毫秒':'提示内容';
      }
    }
    c.on(kind,'change',c.safe(update));
    c.on(window,'workflow-catalog',c.safe(()=>{if(kind.value==='运行')update();}));
    c.commands.append=()=>{
      const text=kind.value+' '+(target.hidden?arg.value.trim():target.value);
      compile(text,catalog());append(text);
    };
    update();
  }
  // Validate the entire sequence before opening any app. Revalidate each
  // target at the dispatch boundary so it can never fall through to Windows.
  async function perform(steps,signal,report) {
    for(const [i,s] of steps.entries()){
      if(signal.aborted)return;
      const {op,value}=parseStep(s.op+' '+s.value);
      report((i+1)+' / '+steps.length+'　'+showStep(s));
      if(op==='提示')toast('快捷指令 · '+value);
      else if(op!=='等待'){
        const app=op==='打开'?value:op==='前往'?'finder':'settings';
        check(Object.hasOwn(builtin,app),'当前版本尚未提供此应用');
        openApp(app,op==='打开'?undefined:value);
      }
      if(op==='等待'||i+1<steps.length)await new Promise(resolve=>{
        const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve();};
        const timer=setTimeout(finish,op==='等待'?+value:210);
        signal.addEventListener('abort',finish,{once:true});
      });
    }
  }
  const runButton=()=>action('run','运行','right',true)+action('stop','停止','x');
  function runner(c,source,log,reset=()=>{}) {
    let running;
    c.button('stop').disabled=true;
    c.commands.stop=()=>running?.abort();
    c.signal.addEventListener('abort',()=>running?.abort());
    c.commands.run=async()=>{
      if(running)return;
      reset();
      try{
        const steps=compile(source(),catalog());
        running=new AbortController();
        c.button('run').disabled=true;c.button('stop').disabled=false;
        await perform(steps,running.signal,log);
        if(!c.signal.aborted)log(running.signal.aborted?'已停止':'已完成 '+steps.length+' 个操作');
      }catch(e){log(e.message);}
      finally{running=null;c.button('run').disabled=false;c.button('stop').disabled=true;}
    };
  }

  function shortcuts(root) {
    const c=frame(root,'shortcuts',action('new','新建','plus')+runButton(),`
      <aside><label class="wf-search">${icon('search',15)}<input type="search" placeholder="搜索快捷指令"></label>
        <h4>我的快捷指令</h4><div class="wf-user"></div><h4>快捷指令中心</h4><div class="wf-presets"></div></aside>
      <section class="wf-recipe">
        <div class="wf-title"><input aria-label="指令名称" maxlength="42" placeholder="指令名称">${action('save','存储','check')}</div>
        <div class="wf-form">${pickStep()}</div><ol></ol>
        <div class="wf-line">${action('script','在脚本编辑器中打开','edit')}${action('remove','删除指令')}</div>
      </section>`);
    const name=c.get('.wf-title input'),search=c.get('aside input'),list=c.get('ol');
    let original='',steps=[],modified=false,selected=0;
    function library(){
      const query=search.value.toLowerCase();
      function rows(items,preset){
        return items.map((item,i)=>item.name.toLowerCase().includes(query)?
          `<button data-wf="${preset?'template':'mine'}" data-index="${i}" aria-pressed="${preset?selected===i:original===item.name}">
            <i style="--h:${[231,280,161,19,342,192][i%6]}">${icon(['layers','edit','time','picture','download','sun'][i%6])}</i>
            <span>${esc(item.name)}<small>${item.steps.length} 个操作</small></span></button>`:'').join('')||'<p>暂无项目</p>';
      }
      c.get('.wf-user').innerHTML=rows(catalog(),false);
      c.get('.wf-presets').innerHTML=rows(templates,true);
    }
    function render(){
      list.innerHTML=steps.map((text,i)=>{
        const {op,value}=parseStep(text);
        return `<li data-index="${i}"><i>${i+1}</i><span>${labels[op]}</span>
          ${Object.hasOwn(targets,op)?`<select aria-label="目标">${options(targets[op])}</select>`:`<input aria-label="参数" maxlength="120" value="${esc(value)}">`}
          <button data-wf="up" title="上移" ${i?'':'disabled'}>↑</button><button data-wf="down" title="下移" ${i===steps.length-1?'disabled':''}>↓</button>
          <button data-wf="erase" title="删除操作">${icon('x',15)}</button></li>`;
      }).join('')||'<p>从上方选择一项操作，然后点按“添加”。</p>';
      for(const select of c.all('ol select'))select.value=parseStep(steps[+select.closest('li').dataset.index]).value;
      c.button('remove').disabled=!original;
    }
    function edit(item,source='',slot=-1){
      name.value=item.name;steps=item.steps.slice();original=source;selected=slot;modified=false;
      library();render();
      c.status(source?'已存储于本机':'按列表顺序运行　·　编辑后点按“存储”添加到我的快捷指令');
    }
    const before=fn=>modified?c.confirm('尚有未存储的更改','继续会放弃此处的更改。','继续',fn):fn();
    const dirty=()=>{modified=true;c.status('已修改　·　点按“存储”保留更改');};
    const source=()=>steps.join('\n');
    chooser(c,text=>{compile([...steps,text].join('\n'));steps.push(text);render();dirty();list.scrollTop=list.scrollHeight;});
    c.on(name,'input',dirty);
    c.on(search,'input',library);
    c.on(window,'workflow-catalog',c.safe(library));
    c.on(list,'change',e=>{
      const i=+e.target.closest('li').dataset.index;
      const text=parseStep(steps[i]).op+' '+e.target.value.trim();
      try{parseStep(text);steps[i]=text;dirty();}
      catch(err){render();c.error(err);}
    });
    for(const action of ['up','down','erase'])c.commands[action]=b=>{
      const i=+b.closest('li').dataset.index,j=i+(action==='up'?-1:1);
      if(action==='erase')steps.splice(i,1);
      else if(steps[j])[steps[i],steps[j]]=[steps[j],steps[i]];
      render();dirty();
    };
    Object.assign(c.commands,{
      new:()=>before(()=>{edit({name:'',steps:[]});name.focus();}),
      template:b=>before(()=>edit(templates[b.dataset.index],'',+b.dataset.index)),
      mine:b=>before(()=>{const item=catalog()[b.dataset.index];edit(item,item.name);}),
      save(){
        const label=name.value.trim();saveRecipe(label,compile(source()),original);
        edit({name:label,steps},label);
      },
      remove:()=>c.confirm('删除“'+original+'”？','这条快捷指令的本地记录将被移除。','删除',()=>{
        store('shortcuts',catalog().filter(r=>r.name!==original));
        window.dispatchEvent(new Event('workflow-catalog'));edit(templates[0],'',0);
      }),
      script(){compile(source());openApp('scripteditor',{source:source(),name:name.value});},
    });
    runner(c,source,c.status);
    root.isDirty=()=>modified;
    root.beforeClose=()=>{
      if(!modified)return true;
      before(()=>{modified=false;winAction(root,'close');});return false;
    };
    const first=catalog()[0];if(first)edit(first,first.name);else edit(templates[0],'',0);
  }

  function scripteditor(root,initial){
    const c=frame(root,'scripteditor',action('open','导入','download')+action('save','导出','share')+runButton(),`
      <section class="wf-code"><div class="wf-title"><input maxlength="42" aria-label="脚本名称" placeholder="脚本名称">
        ${action('check','检查','check')}${action('make','存为快捷指令','plus')}</div>
        <div class="wf-editor"><pre></pre><textarea aria-label="脚本源代码" spellcheck="false" wrap="off" maxlength="10000"></textarea></div>
        <div class="wf-report"><b>结果</b><pre aria-live="polite"></pre></div></section>
      <aside><h3>操作库</h3>${pickStep()}<h4>语法</h4>
        <p>每行一个操作。空行与 # 开头的行会跳过。</p>
        <code>打开 notes<br>前往 documents<br>设置 dock<br>等待 500<br>提示 你好</code>
        <p>用“运行 名称”调用已存储的快捷指令。存为快捷指令时会展开这些步骤。</p>
        <p>仅支持此处列出的操作，不能运行系统命令。</p></aside>`);
    const code=c.get('textarea'),title=c.get('.wf-title input'),output=c.get('.wf-report pre');
    let dirty=false;
    const source=()=>code.value;
    const reset=()=>{output.textContent='';};
    function log(text){output.textContent+=text+'\n';output.scrollTop=output.scrollHeight;}
    function update(){
      c.get('.wf-editor pre').textContent=code.value.split('\n').map((_,i)=>i+1).join('\n');
      try{store('script',{name:title.value,source:source()});dirty=false;c.status('草稿已存储于本机　·　Ctrl + Enter 运行');}
      catch(e){dirty=true;c.error(e);}
    }
    function replace(item,ask=true){
      if(!item||typeof item.source!=='string'||item.source.length>10000)return;
      const fill=()=>{title.value=String(item.name||'').slice(0,42);code.value=item.source;reset();update();};
      if(ask&&source().trim()&&source()!==item.source)c.confirm('替换当前草稿？','可取消后先导出当前脚本。','替换',fill);
      else fill();
    }
    chooser(c,line=>{
      const pos=code.selectionEnd;
      const prefix=pos&&code.value[pos-1]!=='\n'?'\n':'';
      check(code.value.length+line.length+2<=10000,'脚本内容过长');
      code.setRangeText(prefix+line+'\n',code.selectionStart,pos,'end');code.focus();update();
    },true);
    c.on(code,'input',update);c.on(title,'input',update);
    c.on(code,'scroll',()=>{c.get('.wf-editor pre').scrollTop=code.scrollTop;});
    c.on(code,'keydown',e=>{if(e.ctrlKey&&e.key==='Enter'&&!e.isComposing){e.preventDefault();if(!e.repeat)c.commands.run();}});
    runner(c,source,log,reset);
    Object.assign(c.commands,{
      check(){
        reset();try{const steps=compile(source(),catalog());steps.forEach(s=>log('第 '+s.line+' 行 · '+showStep(s)));log('检查通过');}
        catch(e){log(e.message);}
      },
      make(){
        const name=title.value.trim();saveRecipe(name,compile(source(),catalog()));
        c.status('已添加“'+name+'”到快捷指令');
      },
      async save(){
        const name=(title.value.trim().replace(/[\\/:?*"<>|]/g,'-')||'脚本')+'.txt';
        const out=await rpc('document.save',{name,text:source()});
        if(out)c.status('已导出 '+out.name);
      },
      async open(){
        const file=await rpc('document.open');
        if(!file||c.signal.aborted)return;
        check(file.data.length<64000,'请选择不超过 10000 个字符的脚本');
        const text=decodeText(Uint8Array.from(atob(file.data),ch=>ch.charCodeAt(0)));
        check(text.length<=10000,'脚本内容过长');
        replace({name:file.name.replace(/\.[^.]+$/,''),source:text});
      },
    });
    root.goto=replace;
    root.isDirty=()=>dirty;
    root.beforeClose=()=>{
      if(!dirty)return true;
      c.confirm('草稿尚未存储','请取消后导出草稿，或放弃更改。','放弃更改',()=>{dirty=false;winAction(root,'close');});
      return false;
    };
    const saved=load('script',null);
    replace(saved||initial||{name:'我的脚本',source:'# 从操作库添加步骤\n'},false);
    if(saved&&initial)replace(initial);
  }

  // Automator. Text is read into a bounded temporary working set. Raw
  // source paths never cross IPC and all output names are rechecked in Rust.
  const textExt=/\.(txt|md|log|csv|tsv|json)$/i;
  const maxFile=2097152,maxTotal=4*maxFile;
  const encoder=new TextEncoder();
  function decodeText(bytes){
    let text;
    const fmt=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
    try{text=new TextDecoder(fmt,{fatal:true}).decode(bytes);}
    catch{text=new TextDecoder('gb18030',{fatal:true}).decode(bytes);}
    check(!text.includes('\0'),'所选文件包含二进制内容');
    return text;
  }
  function transform(text,config){
    let value=text.replace(/\r\n?/g,'\n');
    if(config.find){
      const size=config.replace.length-config.find.length;
      if(size>0){
        let index=0,limit=value.length;
        while((index=value.indexOf(config.find,index))>=0){
          index+=config.find.length;limit+=size;
          check(limit<=maxFile,'替换后的文件过大');
        }
      }
      value=value.replaceAll(config.find,()=>config.replace);
    }
    if(config.casing==='lower')value=value.toLowerCase();
    if(config.casing==='upper')value=value.toUpperCase();
    if(config.trim||config.blanks||config.unique||config.sort||config.number){
      let count=0;
      for(let i=0;i<value.length;i++)if(value[i]==='\n')count++;
      check(count<50000,'启用行操作时每个文件限 50000 行');
      const final=value.endsWith('\n');
      let lines=(final?value.slice(0,-1):value).split('\n');
      if(config.trim)lines=lines.map(row=>row.trim());
      if(config.blanks)lines=lines.filter(row=>row.trim());
      if(config.unique)lines=[...new Set(lines)];
      if(config.sort)lines.sort(new Intl.Collator('zh-CN',{numeric:true}).compare);
      if(config.number)lines=lines.map((row,i)=>(i+1)+'. '+row);
      value=lines.join('\n')+(final&&lines.length?'\n':'');
    }
    if(config.eol==='crlf')value=value.replaceAll('\n','\r\n');
    check(value.length<=maxFile&&encoder.encode(value).length<=maxFile,'转换后的文件超过 2 MiB');
    return value;
  }
  function copies(files,config){
    check(files.length>0&&files.length<=32,'请选择 1 至 32 个文件');
    check(!/[<>:"/\\|?*\u0000-\u001f]/.test(config.suffix),'后缀不能包含路径符号');
    let total=0;
    return files.map(file=>{
      check(textExt.test(file.name),'只支持 TXT、MD、LOG、CSV、TSV、JSON');
      const stem=file.name.slice(0,file.name.lastIndexOf('.')).replace(/^\.+/,'').trim()||'文本';
      const ext=config.txt?'txt':file.name.split('.').pop();
      const name=stem+(config.suffix.trimEnd()||' 副本')+'.'+ext;
      check(name.length<=160,'文件名过长，请缩短后缀');
      const text=transform(file.text,config);
      total+=encoder.encode(text).length;
      check(total<=maxTotal,'全部副本合计超过 8 MiB');
      return {name,text};
    });
  }
  function automator(root){
    const checks={trim:'去除行首尾空格',blanks:'删除空白行',unique:'按行去重',sort:'按行排序',number:'添加行号',txt:'统一导出为 .txt'};
    const c=frame(root,'automator',action('open','选择文件','download')+action('folder','文稿','home')+action('save','导出副本','share',true),`
      <input type="file" hidden multiple accept=".txt,.md,.csv,.log,.tsv,.json">
      <aside><h3>工作流程</h3>
        <h4>1　查找与替换</h4>
        <input data-opt="find" maxlength="160" placeholder="查找纯文本">
        <input data-opt="replace" maxlength="160" placeholder="替换为">
        <h4>2　转换文字</h4>
        <select data-opt="casing" aria-label="大小写"><option value="">保留大小写</option><option value="upper">转为大写</option><option value="lower">转为小写</option></select>
        ${Object.entries(checks).slice(0,5).map(([id,label])=>`<label><input type="checkbox" data-opt="${id}">${label}</label>`).join('')}
        <h4>3　输出 UTF-8</h4>
        <select data-opt="eol" aria-label="换行"><option value="crlf">Windows 换行</option><option value="lf">Unix 换行</option></select>
        <input data-opt="suffix" aria-label="文件名后缀" maxlength="28" value=" 副本" placeholder="文件名后缀">
        <label><input type="checkbox" data-opt="txt" checked>${checks.txt}</label></aside>
      <section class="wf-batch">
        <div class="wf-line"><strong>输入文件</strong><select aria-label="预览文件"></select>${action('remove','移除','x')}</div>
        <div class="wf-preview">
          <div class="wf-before"><b>原文</b><pre></pre></div><div class="wf-after"><b>转换后</b><pre></pre></div>
          <div class="wf-empty">${artwork('automator')}<h3>一次处理多个文本文件</h3>
            <p>选择 TXT、MD、LOG、CSV、TSV 或 JSON。<br>全部按纯文本处理，副本存入独立文稿目录。</p>
            ${action('choose','选择文件','plus',true)}</div>
        </div><small>仅预览前 12,000 个字符。转换会改变内容，建议保留默认的 .txt 输出。</small>
      </section>`);
    const picker=c.get('[type=file]'),select=c.get('.wf-batch select');
    const config=()=>Object.fromEntries(c.all('[data-opt]').map(el=>[el.dataset.opt,el.type==='checkbox'?el.checked:el.value]));
    let files=[],busy=false,timer;
    function preview(){
      const file=files[+select.value];
      c.get('.wf-empty').hidden=!!file;
      c.button('save').disabled=!files.length||busy;
      c.button('remove').disabled=select.disabled=!file;
      c.get('.wf-before pre').textContent=file?.text.slice(0,12000)||'';
      const out=c.get('.wf-after pre');out.textContent='';
      try{
        if(file){
          const data=copies([file],config())[0];
          out.textContent=data.text.slice(0,12000);
          c.get('.wf-after b').textContent='转换后 · '+data.name;
        }else c.get('.wf-after b').textContent='转换后';
        c.status(files.length?files.length+' 个文件　·　导出时创建新副本，原文件保持不变':'最多 32 个文件　·　每个 2 MiB　·　合计 8 MiB');
      }catch(e){c.button('save').disabled=true;c.error(e);}
    }
    function refresh(){
      select.innerHTML=files.map((f,i)=>option(i,f.name)).join('')||option('','尚未选择');
      preview();
    }
    const busyState=state=>{busy=state;c.page.inert=state;c.button('open').disabled=state;c.button('save').disabled=state||!files.length;};
    c.on(picker,'change',c.safe(async()=>{
      const inputs=[...picker.files];picker.value='';
      if(!inputs.length||busy)return;
      check(inputs.length<=32&&inputs.every(f=>textExt.test(f.name)),'请选择 1 至 32 个支持的文本文件');
      check(inputs.every(f=>f.size<=maxFile)&&inputs.reduce((a,f)=>a+f.size,0)<=maxTotal,'每个文件限 2 MiB，合计限 8 MiB');
      busyState(true);
      try{
        const next=[];
        for(const f of inputs){
          if(c.signal.aborted)return;
          c.status('正在读取 '+f.name);
          next.push({name:f.name,text:decodeText(new Uint8Array(await f.arrayBuffer()))});
        }
        files=next;refresh();
      }finally{busyState(false);}
    }));
    c.on(select,'change',preview);
    c.on(c.get('aside'),'input',()=>{clearTimeout(timer);timer=setTimeout(preview,170);});
    c.signal.addEventListener('abort',()=>{clearTimeout(timer);files=[];});
    c.commands.open=c.commands.choose=()=>picker.click();
    c.commands.folder=()=>openApp('finder','documents');
    c.commands.remove=()=>{files.splice(+select.value,1);refresh();};
    c.commands.save=()=>{
      if(busy)return;
      const output=copies(files,config());
      c.confirm('导出 '+output.length+' 个副本？','将写入 nearlyMac 文稿目录。遇到同名文件会自动编号。','导出',async()=>{
        busyState(true);
        try{
          c.status('正在写入副本…');
          const result=await rpc('workflow.copies',{files:output});
          c.status('已存入文稿 '+result.names.length+' 项'+(result.errors.length?'　·　'+result.errors[0]:''));
        }finally{busyState(false);}
      });
    };
    root.beforeClose=()=>!busy;
    refresh();
  }

  // Tips. These are illustrated walkthroughs. The cards are deliberately
  // separate from the shell's notification and system sampling APIs.
  const guides=[
    ['台前调度','让正在处理的窗口留在中央','在“系统设置”中的“桌面与程序坞”开启台前调度。','点按左侧缩略图，切换到另一个窗口。处理多个内置窗口时，按住 Shift 点按缩略图即可组合。','打开桌面设置','settings','dock','layers'],
    ['资源监视','查看哪个进程正忙','在启动台搜索“活动监视器”或“任务管理器”。','在 CPU、内存、磁盘和网络之间切换。点按表头排序，选中进程查看详情。部分数据需要等待下一次采样。','打开活动监视器','activity',null,'screen'],
    ['通知中心','集中查看提醒和完成通知','点按菜单栏上的铃铛。开启专注模式时图标会变成月亮。','点按通知返回相关应用，或单独清除某条通知。通知中心记录 nearlyMac 内部通知，另有打开 Windows 通知中心的入口。','打开通知设置','settings','notifications','bell'],
    ['全屏与触边','把屏幕留给当前任务','启用独立菜单栏与程序坞时，点按内置窗口的绿色按钮进入全屏。','把指针移到屏幕顶部唤出菜单栏，移到底部唤出程序坞。移开后它们会再次收起。按 Esc 退出内置全屏。','打开桌面设置','settings','dock','dock'],
    ['文件拖放','将 Windows 文件带到桌面','从 Windows 文件资源管理器拖入文件，检查确认框中的文件名称和数量。','点按“复制到桌面”后，文件副本会出现在 nearlyMacfile 的 Desktop 中。原文件保留，同名文件会自动编号。','打开桌面文件夹','finder','desktop','download'],
    ['快速查看','用空格键预览文件','在访达中选中一个文件，按空格键打开预览。','用左右方向键浏览相邻项目，再按空格键或 Esc 收起。格式不支持时可以查看文件基本信息。','打开访达','finder','home','picture'],
    ['快捷指令','把常用操作串起来','在快捷指令中心选择一个模板，或点按“新建”添加操作。','调整顺序，输入名称并存储。点按“运行”即可依次打开应用和设置。脚本编辑器可按名称调用已存储的指令。','打开快捷指令','shortcuts',null,'layers'],
    ['自动操作','一次转换多份文稿','在自动操作中选择多个纯文本文件，自定义查找替换、大小写与行操作。','先从文件列表抽查转换结果，再点按“导出副本”。应用只向独立文稿目录添加新文件。','打开自动操作','automator',null,'edit'],
  ];
  function illustration(i){
    const cards=[
      '<rect x="30" y="46" width="57" height="33" rx="5"/><rect x="30" y="88" width="57" height="33" rx="5"/><rect x="30" y="130" width="57" height="33" rx="5"/><rect x="120" y="40" width="160" height="95" rx="8"/><rect x="167" y="69" width="150" height="86" rx="8" fill="#abe0ff"/>',
      '<rect x="71" y="36" width="218" height="125" rx="9"/><path d="M92 59h163m-163 12h145m-145 12h163" stroke="#9eafca" stroke-width="5"/><path d="M93 134l16-9 13 3 16-28 15 38 18-21 25 8 11-27 21 29 33-15" stroke="#17bd85" stroke-width="4" fill="none"/>',
      '<rect x="150" y="32" width="180" height="128" rx="11"/><path stroke="#bcc8e7" stroke-width="9" d="M194 64h116m-116 32h94m-94 32h110"/><circle fill="#fa775b" cx="173" cy="64" r="10"/><circle fill="#5794ff" cx="173" cy="96" r="10"/><circle fill="#fbad21" cx="173" cy="128" r="10"/>',
      '<rect x="15" y="23" width="330" height="160" rx="8" opacity=".21"/><path stroke="#fff" stroke-width="4" d="M180 64V16m-12 13 12-13 12 13m-12 88v43m-12-13 12 13 12-13" fill="none"/>',
      '<path d="M67 56h54l15 15h65v76H67z" fill="#63c7ff"/><path d="M68 79h141l-9 68H60z" fill="#abe9ff"/><path d="M242 44h30l18 18v48h-48z"/><path d="M246 87q-23 32-87 30" stroke="#fff" stroke-dasharray="6 6" stroke-width="4" fill="none"/>',
      '<rect x="86" y="38" width="188" height="121" rx="8"/><rect x="102" y="54" width="156" height="89" rx="3" fill="#92d9fa"/><circle cx="216" cy="78" r="15" fill="#ffef9b"/><path d="M102 143L157 95 190 126 222 105 258 143z" fill="#4aaf93"/>',
      '<path d="M105 110L180 63 255 110 180 157Z" fill="#72deff"/><path d="M105 78L180 31 255 78 180 125Z" fill="#fa669f"/>',
      '<rect x="52" y="51" width="79" height="96" rx="5"/><rect x="229" y="51" width="79" height="96" rx="5"/><path d="M69 70h43M69 85h35M69 112h41M245 70h47M245 85h47M245 100h47" stroke="#9bb6d5" stroke-width="6"/><path d="M148 96h62m-14-14 14 14-14 14" stroke="white" stroke-width="5" fill="none"/>',
    ];
    return `<svg viewBox="0 0 360 200" role="img" aria-label="${guides[i][0]}示意图">
      <g fill="#fff" opacity=".92"><rect x="10" y="9" width="340" height="8" rx="4" opacity=".6"/>${cards[i]}
        <rect x="115" y="172" width="130" height="20" rx="6" opacity=".7"/>
        ${['28a7ff','fc7987','a15df1','ffac35','3ebd91','7b83f6','6587a0'].map((color,j)=>`<rect x="${123+j*17}" y="175" width="13" height="13" fill="#${color}" rx="4"/>`).join('')}</g></svg>`;
  }
  function tips(root,initial){
    const c=frame(root,'tips',action('prev','上一条','left')+action('next','下一条','right'),`
      <aside><label class="wf-search">${icon('search',15)}<input type="search" placeholder="搜索提示"></label>
      <h4>探索 nearlyMac</h4><div></div></aside>
      <article><div class="wf-poster"></div><section>
        <small></small><h2></h2><p></p><p></p>
        <div class="wf-line">${action('try','试一试','',true)}${action('mark','已了解','check')}</div>
      </section></article>`);
    const search=c.get('aside input'),article=c.get('article');
    const saved=load('tips',[]);
    const known=new Set(Array.isArray(saved)?saved.filter(k=>guides.some(r=>r[0]===k)):[]);
    let index=Math.max(0,guides.findIndex(g=>g[0]===initial));
    function list(){
      const q=search.value.toLowerCase().trim();
      c.get('aside div').innerHTML=guides.map((g,i)=>g.join(' ').toLowerCase().includes(q)?
        `<button data-index="${i}" data-wf="goto" aria-pressed="${i===index}">${icon(g[7],17)}${g[0]}${known.has(g[0])?icon('check',14):''}</button>`:'').join('')||'<p>没有匹配的提示</p>';
    }
    function show(i){
      index=i;list();
      const [topic,title,first,second,go]=guides[i];
      c.get('.wf-poster').innerHTML=illustration(i);
      article.style.setProperty('--h',[221,162,278,213,218,191,295,187][i]);
      c.get('article small').textContent=topic+'　'+(i+1)+' / '+guides.length;
      c.get('article h2').textContent=title;
      const [a,b]=c.all('article p');a.textContent=first;b.textContent=second;
      c.button('try').textContent=go;
      c.button('mark').setAttribute('aria-pressed',String(known.has(topic)));
      c.button('prev').disabled=i===0;c.button('next').disabled=i===guides.length-1;
      article.scrollTop=0;c.status('已了解 '+known.size+' / '+guides.length+' 条提示');
    }
    c.on(search,'input',list);
    Object.assign(c.commands,{
      prev:()=>show(index-1),next:()=>show(index+1),goto:b=>show(+b.dataset.index),
      try:()=>openApp(guides[index][5],guides[index][6]),
      mark(){
        const topic=guides[index][0];
        if(known.has(topic))known.delete(topic);else known.add(topic);
        store('tips',[...known]);show(index);
      },
    });
    show(index);
  }

  // Local generator and pattern checks only. The output and the user's
  // optional test string never enter preferences, script logs, RPC or URLs.
  const groups=['abcdefghijklmnopqrstuvwxyz','ABCDEFGHIJKLMNOPQRSTUVWXYZ','0123456789','!#$%&()*+,-./:;=?@[]^_{}~'];
  function generate(length,enabled,simple){
    check(Number.isInteger(length)&&length>=12&&length<=64,'长度应为 12 至 64');
    const selected=groups.filter((_,i)=>enabled[i]).map(g=>simple?g.replace(/[Il1O0o|]/g,''):g);
    check(selected.length,'请至少选中一类字符');
    const all=selected.join('');
    const bytes=new Uint8Array(128);
    let pos=bytes.length;
    const at=max=>{
      const end=256-256%max;
      for(;;){
        if(pos===bytes.length){crypto.getRandomValues(bytes);pos=0;}
        const n=bytes[pos++];if(n<end)return n%max;
      }
    };
    const chars=selected.map(set=>set[at(set.length)]);
    while(chars.length<length)chars.push(all[at(all.length)]);
    for(let i=chars.length-1;i>0;i--){
      const j=at(i+1);[chars[i],chars[j]]=[chars[j],chars[i]];
    }
    bytes.fill(0);return chars.join('');
  }
  function assess(input){
    const chars=Array.from(input),len=chars.length,unique=new Set(chars).size;
    const categories=[/[a-z]/,/[A-Z]/,/[0-9]/,/[^a-zA-Z0-9]/].filter(re=>re.test(input)).length;
    const typical=/(password|12345|54321|qwerty|admin|abcdef|letmein|iloveyou|asdfgh|000000)/i.test(input);
    const repeated=/(.)\1{3}/u.test(input)||unique<Math.min(7,len*.48)||/^(.{1,12})\1+$/u.test(input);
    let score=len>=20?4:len>=15?3:len>=12?2:len>=8?1:0;
    if(len>=12&&categories>=3)score++;
    if(categories===1&&len<18)score=Math.min(score,1);
    if(typical||repeated)score=Math.min(1,score);
    const message=!len?'输入后查看本机规则评估':typical?'检测到常见的单词或序列':repeated?'检测到较多重复字符':len<15?'可以再增加一些长度':categories<3?'可以混合更多字符类型':'未检测到内置规则中的常见模式';
    return {len,categories,score:Math.min(4,score),message};
  }
  function passwords(root){
    const c=frame(root,'passwords',action('clear','清空','x'),`
      <aside>${artwork('passwords')}<h3>密码工具</h3>
        <button data-wf="generator">${icon('key')}生成密码</button>
        <button data-wf="check">${icon('lock')}检查强度</button>
        <p>仅在本机处理。不会读取系统已保存的凭据。</p></aside>
      <section><h2></h2>
      <form autocomplete="off"><input type="password" hidden disabled aria-hidden="true">
        <div class="wf-secret"><input type="password" autocomplete="new-password" spellcheck="false" maxlength="256" aria-label="密码" placeholder="输入要检查的文本">
          ${action('reveal','显示')}${action('copy','复制')}</div>
        <div class="wf-score"><i></i><i></i><i></i><i></i><i></i><b></b></div>
        <p class="wf-analysis"></p>
        <div class="wf-options">
          <label>长度<input type="range" min="12" max="64" value="22"><b>22</b></label>
          ${['小写字母','大写字母','数字','符号','排除相似字符'].map((t,i)=>`<label><input type="checkbox" ${i<4?'checked':''}>${t}</label>`).join('')}
          ${action('generate','重新生成','refresh',true)}
        </div></form>
        <small>强度只按长度、字符种类和常见模式估计，未查询泄露数据库。复制会写入 Windows 剪贴板，剪贴板历史可能保留副本。</small>
      </section>`);
    const field=c.get('.wf-secret input'),range=c.get('[type=range]'),checks=c.all('[type=checkbox]');
    let generator=true,timeout;
    const hide=()=>{field.type='password';c.button('reveal').textContent='显示';};
    function score(){
      const r=assess(field.value),color=['#df4243','#e77534','#eaab2e','#5fa440','#1ba969'][r.score];
      c.get('.wf-analysis').textContent=r.message;
      c.get('.wf-score b').textContent=r.len?['弱','偏弱','中等','较强','强'][r.score]+' · '+r.len+' 字符':'';
      c.all('.wf-score i').forEach((el,i)=>el.style.background=r.len&&i<=r.score?color:'');
      c.button('copy').disabled=c.button('reveal').disabled=!r.len;
      clearTimeout(timeout);
      c.status(r.len?'2 分钟未操作会清空输入框　·　切换窗口也会清空':'未保存任何密码');
      if(r.len)timeout=setTimeout(clear,120000);
    }
    function clear(){hide();field.value='';score();}
    function create(){
      clear();c.get('.wf-options b').textContent=range.value;
      field.value=generate(+range.value,checks.map(b=>b.checked),checks[4].checked);
      score();
    }
    function mode(gen){
      generator=gen;clear();field.readOnly=gen;
      c.get('h2').textContent=gen?'生成随机密码':'检查密码强度';
      c.get('.wf-options').hidden=!gen;c.button('copy').hidden=!gen;
      c.button('generator').setAttribute('aria-pressed',String(gen));
      c.button('check').setAttribute('aria-pressed',String(!gen));
      if(gen)create();else field.focus();
    }
    Object.assign(c.commands,{
      generator:()=>mode(true),check:()=>mode(false),generate:create,clear,
      reveal(){if(field.type==='password'){field.type='text';c.button('reveal').textContent='隐藏';}else hide();score();},
      async copy(){
        if(!generator||!field.value)return;
        try{
          await navigator.clipboard.writeText(field.value);
          c.status('已复制到 Windows 剪贴板　·　请留意剪贴板历史');
        }catch{field.focus();field.select();c.status('请按 Ctrl + C 手动复制');}
      },
    });
    c.on(c.get('form'),'submit',e=>e.preventDefault());
    c.on(field,'input',score);
    c.on(c.get('.wf-options'),'input',c.safe(create));
    c.on(window,'blur',clear);
    c.on(document,'visibilitychange',()=>{if(document.hidden)clear();});
    const observer=new MutationObserver(()=>{if(root.hidden||!root.classList.contains('front'))clear();});
    observer.observe(root,{attributes:true,attributeFilter:['class','hidden']});
    c.signal.addEventListener('abort',()=>{observer.disconnect();clear();});
    try{mode(true);}catch(e){c.error(e);}
  }

  const mounts={shortcuts,automator,scripteditor,tips,passwords};
  return Object.fromEntries(Object.entries(definitions).map(([id,[name,width,height,keywords]])=>[id,{
    name,width,height,keywords,mount:mounts[id],icon:()=>artwork(id),
  }]));
})();
