'use strict';

// Each editor owns one library and receives only its current document.
// Import always creates a new draft. Native exports always use Save As.
window.studioApps = (() => {
  const clean = value => String(value ?? '');
  const clamp = (n,low,high) => Math.max(low,Math.min(high,n));
  const clone = obj => JSON.parse(JSON.stringify(obj));
  const glyph = {
    trash:'M3 6h18M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7',
    undo:'M9 5 3 11l6 6M4 11h10q7 0 7 8',
    redo:'M15 5l6 6-6 6m5-6H10q-7 0-7 8',
    minus:'M5 12h14', play:'M6 4v16l14-8z',
    pointer:'M4 3l15 10-7 1-4 6z', note:'M4 4h16v10l-6 6H4zM14 20v-6h6',
    text:'M4 8V5h16v3M12 5v15M8 20h8', rect:'M4 4h16v16H4z',
    oval:'M3 12a9 8 0 1 1 18 0 9 8 0 1 1-18 0',
    pen:'M3 21l5-2L20 7q2-2 0-4t-4 0L4 15zM13 6l5 5',
    open:'M3 18V5h7l2 3h8v3M3 19l3-8h16l-3 8z',
    target:'M5 10V5h5m4 0h5v5M5 14v5h5m9-5v5h-5M10 12h4',
  };
  const pict = id => glyph[id] ? `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${glyph[id]}"/></svg>` : icon(id,17);
  const tool = (id,label,symbol=id,show=false) => `<button type="button" data-st="${id}" title="${label}" aria-label="${label}">${symbol ? pict(symbol):''}${show?label:''}</button>`;
  const titleOf = d => d.title.trim() || '未命名';
  const dateKey = () => {
    const d = new Date();
    return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
  };
  const required = (condition,reason='文件内容或格式不受支持') => {
    if (!condition) throw new Error(reason);
  };
  const readText = file => {
    const max=/\.json$/i.test(file.name)?12:2;
    required(file.data.length <= Math.ceil(max*1024*1024/3)*4,'请选择不超过 '+max+' MB 的文件');
    const data = Uint8Array.from(atob(file.data),c=>c.charCodeAt(0));
    const utf = data[0]===255 && data[1]===254 ? 'utf-16le' : data[0]===254 && data[1]===255 ? 'utf-16be':'utf-8';
    let body;
    try { body = new TextDecoder(utf,{fatal:true}).decode(data); }
    catch { body = new TextDecoder('gb18030',{fatal:true}).decode(data); }
    required(!body.includes('\0'),'请选择纯文本文件');
    return body;
  };

  let artId = 0;
  function appArt(id) {
    const tint = {
      board:['ffffff','e7ecfa'], journal:['ff8d97','994dec'], pages:['ffbd48','ff7314'],
      numbers:['78ed83','0ab251'], keynote:['6aceff','146ce9'], playground:['443cad','2e104f'],
    }[id];
    const g = 'studio-'+(++artId);
    const art = {
      board:`<rect x="17" y="23" width="43" height="40" rx="8" fill="#ffcb31" transform="rotate(-13 39 43)"/>
        <circle cx="62" cy="58" r="24" fill="#009dff" opacity=".9"/>
        <path d="M19 76Q25 37 39 54T62 45L79 25" stroke="#f95d7d" stroke-width="8" fill="none" stroke-linecap="round"/>`,
      journal:`<g fill="#fff"><path d="M49 32Q39 19 17 26V72Q38 66 49 79Z"/><path d="M53 32Q63 19 84 26V72Q64 66 53 79Z"/></g>
        <path d="M26 40l6 2 3 7 3-7 7-2-7-3-3-8-3 8Z" fill="#ff7f98"/><path d="M61 44l15-3m-15 12 15-3m-15 12 15-3" stroke="#b361dd" stroke-width="3.5" stroke-linecap="round"/>`,
      pages:`<path d="M23 77h53" stroke="white" stroke-width="5" stroke-linecap="round"/><g transform="rotate(42 50 46)" fill="white">
        <rect x="42" y="11" width="16" height="47" rx="4"/><path d="M42 61h16l-8 17Z"/></g>`,
      numbers:`<path d="M22 75h56" stroke="white" stroke-width="4" stroke-linecap="round"/>
        <path d="M29 64V51M43 64V34M57 64V43M71 64V23" stroke="white" stroke-width="10" stroke-linecap="round"/>`,
      keynote:`<path d="M50 56v24M34 80h32" stroke="#eaf4ff" stroke-width="6" stroke-linecap="round"/>
        <rect x="19" y="22" width="62" height="42" rx="6" fill="white"/><path d="M24 59h52" stroke="#d3eaff" stroke-width="7"/>
        <path d="M45 31v21l17-10Z" fill="#278cf3"/>`,
      playground:`<g transform="translate(50 50)">${Array.from({length:10},(_,i)=>
        `<ellipse rx="11" ry="21" cy="-16" fill="hsl(${i*36} 92% 70%)" opacity=".83" transform="rotate(${i*36})"/>`).join('')}
        <path d="M0-20Q2 0 20 0Q0 3 0 20Q-2 0-20 0Q0-3 0-20" fill="white"/></g>`,
    }[id];
    return `<svg viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="${g}" x2="0" y2="1"><stop stop-color="#${tint[0]}"/><stop offset="1" stop-color="#${tint[1]}"/></linearGradient></defs>
      <rect x="3" y="3" width="94" height="94" rx="23" fill="url(#${g})" stroke="#0001"/><rect x="4" y="4" width="92" height="92" rx="22" stroke="#ffffff52" fill="none"/>${art}</svg>`;
  }

  function workspace(root,id,definition) {
    const key = 'nearlyMac.studio.1.'+id;
    const init = (title='',data=definition.blank()) => ({title,data,updated:Date.now()});
    const empty = () => ({index:0,docs:[init()]});
    let library, unreadable=false;
    try {
      library = JSON.parse(localStorage.getItem(key) || 'null') || empty();
      required(Array.isArray(library.docs) && library.docs[library.index]?.data);
    } catch { library=empty();unreadable=true; }
    root.innerHTML = `<section class="st-shell st-${id}">
      <header class="st-header" data-drag>${traffic()}
        <label class="st-switch" title="切换作品">${appArt(id)}<span>${definition.name}</span>⌄<select aria-label="全部作品"></select></label>
        <input aria-label="作品名称" placeholder="未命名" maxlength="96" spellcheck="false">
        <div>${tool('new','新建（Ctrl + N）','plus')}${definition.import?tool('open','导入为新作品（Ctrl + O）'):''}
        ${tool('save','导出','share',true)}${tool('trash','删除当前作品')}</div>
      </header>
      <main class="st-main"></main>
      <footer class="st-foot"><span></span><small></small></footer>
      <div class="st-ask" hidden><div role="alertdialog" aria-modal="true"><strong></strong><p></p><div>
        <button data-st="back">取消</button><button data-st="confirm">删除</button></div></div></div>
    </section>`;
    const find = sel=>root.querySelector(sel);
    const shell=find('.st-shell'), area=find('.st-main'), title=find('.st-header input');
    const chooser=find('.st-switch select'), note=find('.st-foot small'), ask=find('.st-ask');
    const current=()=>library.docs[library.index];
    let dirty=false, busy=false, timer=0, editor, callbacks, disposed=false, pending=null;
    const status = text => { find('.st-foot span').textContent=text; };
    function persist() {
      clearTimeout(timer);
      if (!dirty) return true;
      try {
        if (unreadable) throw Error();
        localStorage.setItem(key,JSON.stringify(library));
        dirty=false;
        note.textContent='已存储于本机';
        note.classList.remove('st-fail');
        return true;
      } catch {
        note.textContent='未能保存，请导出';
        note.classList.add('st-fail');
        return false;
      }
    }
    function changed() {
      dirty=true;
      current().updated=Date.now();
      note.textContent='正在存储…';
      clearTimeout(timer);
      timer=setTimeout(persist,350);
    }
    function prompt(title,explanation,yes,fn) {
      pending=fn;
      find('.st-ask strong').textContent=title;
      find('.st-ask p').textContent=explanation;
      find('[data-st="confirm"]').textContent=yes;
      area.inert=find('.st-header').inert=true;
      ask.hidden=false;
      find('[data-st="back"]').focus();
    }
    function dismiss(yes) {
      const action=pending;
      pending=null;
      ask.hidden=true;
      area.inert=find('.st-header').inert=false;
      if (yes) action?.();
    }
    function list() {
      chooser.innerHTML=library.docs.map((d,i)=>`<option value="${i}">${esc(titleOf(d))} · ${new Date(d.updated).toLocaleDateString('zh-CN')}</option>`).join('');
      chooser.value=String(library.index);
    }
    function show() {
      editor?.dispose?.();
      callbacks?.abort();
      callbacks=new AbortController();
      const doc=current();
      title.value=doc.title;
      area.replaceChildren();
      list();
      const on=(node,event,handler,options={})=>node.addEventListener(event,handler,{...options,signal:callbacks.signal});
      const get=sel=>area.querySelector(sel);
      const button=id=>get('[data-op="'+id+'"]');
      const session={
        area,doc,data:doc.data,docs:library.docs,get,button,changed,status,on,
        prompt,select,create,exportFile:save,
        active:()=>!disposed&&doc===current(),
      };
      editor=definition.mount(session) || {};
    }
    function select(index) {
      editor?.flush?.();
      if (!library.docs[index] || !persist()) { chooser.value=String(library.index);return; }
      library.index=index;dirty=true;persist();show();
    }
    function create(name='',data) {
      editor?.flush?.();
      if (!persist()) return toast('请先导出未保存的作品');
      library.docs.unshift(init(name.slice(0,96),data));
      library.index=0;changed();show();
    }
    function remove() {
      if (library.docs.length===1) library.docs=[init()];
      else library.docs.splice(library.index,1);
      library.index=0;changed();show();
    }
    async function save(suffix,text) {
      if (busy) return;
      const name=titleOf(current()).replace(/[\\\\/:*?"<>|]/g,'-')+'.'+suffix;
      busy=true;
      try {
        const file=await rpc('document.save',{name,text});
        if (file&&!disposed) toast('已导出“'+file.name+'”');
      } catch(e) { if(!disposed) toast(e.message); }
      finally { busy=false; }
    }
    async function importFile() {
      if (busy || !definition.import) return;
      busy=true;
      try {
        const file=await rpc('document.open');
        if (file&&!disposed) create(file.name.replace(/\.[^.]+$/,''),definition.import(readText(file)));
      } catch(e) { if(!disposed) toast(e.message); }
      finally { busy=false; }
    }
    function run(action) {
      if (!ask.hidden) return dismiss(action==='confirm');
      if (busy) return;
      if (action==='new') create();
      else if (action==='open') importFile();
      else if (action==='save') { editor?.flush?.();persist(); editor.export?.(); }
      else if (action==='trash') prompt('删除“'+titleOf(current())+'”？','当前作品的本地记录将被移除，已导出的文件保留。','删除',remove);
    }
    title.addEventListener('input',()=>{
      current().title=title.value;
      changed();editor.rename?.();
    });
    title.addEventListener('change',list);
    chooser.addEventListener('change',()=>select(+chooser.value));
    root.addEventListener('click',e=>{
      const key=e.target.closest('[data-st]')?.dataset.st;
      if (key) run(key);
    });
    root.addEventListener('keydown',e=>{
      if (e.isComposing || e.defaultPrevented) return;
      if (!ask.hidden) {
        if (e.key==='Escape') dismiss(false);
        e.stopPropagation();
        return;
      }
      if (editor.key?.(e)) { e.stopPropagation();e.preventDefault();return; }
      const cmd=e.ctrlKey&&!e.altKey&&{n:'new',o:'open',s:'save'}[e.key.toLowerCase()];
      if (cmd) { e.preventDefault();e.stopPropagation();if (!e.repeat) run(cmd); }
    });
    root.isDirty=()=>{editor?.flush?.();return !persist();};
    root.beforeClose=()=>{
      if (busy) return false;
      editor?.flush?.();
      if (persist()) return true;
      prompt('本地存储不可用','请取消后导出作品。放弃更改会丢失本次尚未存储的内容。','放弃更改',()=>{
        dirty=false;winAction(root,'close');
      });
      return false;
    };
    root.addEventListener('dispose',()=>{
      disposed=true;editor.flush?.();editor.dispose?.();callbacks.abort();persist();
    },{once:true});
    note.textContent=unreadable?'资料库不可用，请导出':'存储于本机';
    show();
  }

  const op=(id,label,symbol='',show=true) => tool(id,label,symbol,show).replace('data-st=','data-op=');
  const bar=html=>`<nav class="st-tools">${html}</nav>`;
  const clickOps = (s,fn) => s.on(s.area,'click',e=>{
    const button=e.target.closest('[data-op]');
    if (button && !button.disabled) fn(button.dataset.op,button);
  });
  const saveDesign=(s,type)=>s.exportFile('json',JSON.stringify({type,version:1,data:s.data}));
  function design(raw,type) {
    const value=JSON.parse(raw);
    required(value?.type===type && value.version===1 && value.data,'请选择此应用导出的 JSON 文件');
    return value.data;
  }

  // ---- Journal ----------------------------------------------------------
  const moods=['平静','愉快','期待','低落','疲倦','感激'];
  const prompts=['今天哪一刻最值得留住？','最近一次开怀大笑是因为什么？','给一个月后的自己写几句话。','今天看到了怎样的光和颜色？'];
  const journal = {
    blank:()=>({date:dateKey(),mood:0,body:'',star:false,tags:''}),
    import:text=>({...journal.blank(),body:text}),
    mount(s) {
      const {area,data,get,on,changed}=s;
      area.innerHTML=`<aside><label>${icon('search',15)}<input type="search" placeholder="搜索手记"></label>
        <div><strong>手记</strong>${op('favorites','仅看收藏','star',false)}${op('new','新建手记','plus',false)}</div>
        <section></section></aside>
        <article class="sj-entry"><div><input type="date" aria-label="记录日期">${op('star','收藏此篇','star',false)}</div>
        <div class="sj-moods">${moods.map((m,i)=>`<button data-op="mood" data-index="${i}">${m}</button>`).join('')}</div>
        <h2></h2><textarea aria-label="手记内容" spellcheck="false"></textarea>
        <div><input class="sj-tags" aria-label="标签" maxlength="160" placeholder="# 添加标签">${op('prompt','换个灵感','refresh')}</div></article>`;
      const date=get('[type=date]'), body=get('textarea'), search=get('[type=search]'), tags=get('.sj-tags');
      let only=false, index=new Date().getDate()%prompts.length;
      date.value=data.date;body.value=data.body;tags.value=data.tags;body.placeholder=prompts[index];
      function render() {
        const q=search.value.toLowerCase().trim();
        const matches=s.docs.map((d,i)=>({d,i})).filter(({d})=>
          (!only||d.data.star)&&[d.data.body,d.data.date,d.title,d.data.tags,moods[d.data.mood]].some(v=>v.toLowerCase().includes(q)));
        matches.sort((a,b)=>b.d.data.date.localeCompare(a.d.data.date) || b.d.updated-a.d.updated);
        get('aside section').innerHTML=matches.map(({d,i})=>`<button data-op="entry" data-index="${i}" aria-pressed="${d===s.doc}">
          <small>${esc(d.data.date)}　${moods[d.data.mood]} ${d.data.star?'★':''}</small>
          <strong>${esc(d.title || d.data.body.trim().split('\n')[0].slice(0,40) || '新的手记')}</strong>
          <span>${esc(d.data.body.trim().slice(0,68) || '开始记录…')}</span></button>`).join('') || '<p>没有匹配的手记</p>';
        get('h2').textContent=s.doc.title || new Date(data.date+'T12:00').toLocaleDateString('zh-CN',{month:'long',day:'numeric',weekday:'long'});
        for(const b of area.querySelectorAll('.sj-moods button')) b.setAttribute('aria-pressed',String(+b.dataset.index===data.mood));
        s.button('star').setAttribute('aria-pressed',String(data.star));
        s.button('favorites').setAttribute('aria-pressed',String(only));
        s.status(s.docs.length+' 篇手记　·　'+data.body.length+' 字　·　仅保存在本机');
      }
      on(body,'input',()=>{data.body=body.value;changed();render();});
      on(tags,'input',()=>{data.tags=tags.value;changed();render();});
      on(date,'change',()=>{data.date=date.value||dateKey();date.value=data.date;changed();render();});
      on(search,'input',render);
      clickOps(s,(key,b)=>{
        if (key==='new') return s.create();
        if (key==='entry') return s.select(+b.dataset.index);
        if (key==='favorites') only=!only;
        if (key==='star') {data.star=!data.star;changed();}
        if (key==='mood') {data.mood=+b.dataset.index;changed();}
        if (key==='prompt') {
          const next=prompts[++index%prompts.length];
          if (data.body) {body.setRangeText('\n'+next+'\n',body.selectionStart,body.selectionStart,'end');data.body=body.value;changed();}
          body.placeholder=next;body.focus();
        }
        render();
      });
      render();
      return {rename:render,export:()=>s.exportFile('md',`# ${titleOf(s.doc)}\n\n${data.date} · ${moods[data.mood]}\n\n${data.body}\n\n${data.tags}`)};
    },
  };

  // ---- Pages ------------------------------------------------------------
  // Persist only text, structural tags and alignment. No markup supplied by
  // a file, clipboard or saved record is passed through to the document.
  const allowedTags=new Set(['p','br','div','h1','h2','h3','b','strong','i','em','u','s','strike','ul','ol','li','blockquote']);
  const alignments=['left','center','right','justify'];
  function tree(node) {
    if (node.nodeType===3) return node.nodeValue;
    const tag=node.tagName?.toLowerCase();
    const children=Array.from(node.childNodes,tree);
    return {tag:allowedTags.has(tag)?tag:'span',align:node.style?.textAlign,children};
  }
  function rich(node,markdown=false) {
    if (typeof node==='string') return markdown?node:esc(node);
    const tag=allowedTags.has(node.tag)?node.tag:'span';
    const align=alignments.includes(node.align)?` style="text-align:${node.align}"`:'';
    const children=node.children.map(child=>rich(child,markdown)).join('');
    if (!markdown) return tag==='br'?'<br>':`<${tag}${align}>${children}</${tag}>`;
    const mark={b:'**',strong:'**',i:'*',em:'*',s:'~~',strike:'~~'}[tag];
    if (mark) return mark+children+mark;
    if (['p','div','br','h1','h2','h3','li','blockquote'].includes(tag)) {
      return ({h1:'# ',h2:'## ',h3:'### ',li:'- ',blockquote:'> '}[tag]||'')+children+'\n';
    }
    return children;
  }
  const pages = {
    blank:()=>({nodes:[],size:16,face:0,line:1.75}),
    import:raw=>({...pages.blank(),nodes:raw.split(/\r\n?|\n/).map(line=>{
      const match=line.match(/^(#{1,3}) (.*)$/);
      return {tag:match?'h'+match[1].length:'p',children:[match?match[2]:line||{tag:'br',children:[]}]};
    })}),
    mount(s) {
      const {area,data,get,on}=s;
      const faces=['Microsoft YaHei UI','SimSun','Georgia','Consolas'];
      const formats=[['bold','B','粗体'],['italic','I','斜体'],['underline','U','下划线'],['insertUnorderedList','• ≡','项目符号']];
      area.innerHTML=bar(`<select data-name="format" aria-label="段落样式"><option value="p">正文</option><option value="h1">标题</option><option value="h2">副标题</option><option value="blockquote">引用</option></select>
        <select data-name="font" aria-label="字体">${['微软雅黑','宋体','Georgia','Consolas'].map((f,i)=>`<option value="${i}">${f}</option>`).join('')}</select>
        <select data-name="size" aria-label="字号">${[12,14,16,18,20,24,28,32].map(n=>`<option>${n}</option>`).join('')}</select><i></i>
        ${formats.map(([key,label,tip])=>`<button data-format="${key}" title="${tip}">${label}</button>`).join('')}<i></i>
        ${['Left','Center','Right'].map((dir,i)=>`<button title="${['左对齐','居中','右对齐'][i]}" data-format="justify${dir}"><svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.5"><path d="M1 3h14M${1+i*3} 7h8M1 11h14M${1+i*3} 15h8"/></svg></button>`).join('')}
        <select data-name="line" aria-label="行距">${[1.25,1.5,1.75,2].map(n=>`<option value="${n}">${n} 倍</option>`).join('')}</select>`)+
        '<div class="sp-gutter"><article contenteditable="true" spellcheck="true" role="textbox" aria-multiline="true" aria-label="文稿内容"></article></div>';
      const paper=get('article'), field=id=>get('[data-name="'+id+'"]');
      paper.innerHTML=data.nodes.map(n=>rich(n)).join('');
      field('font').value=String(data.face);
      field('size').value=String(data.size);
      field('line').value=String(data.line);
      function layout() {
        Object.assign(paper.style,{fontFamily:faces[data.face],fontSize:data.size+'px',lineHeight:data.line});
      }
      function status() {
        const text=paper.innerText;
        s.status(text.replace(/\s/g,'').length+' 个字符　·　'+text.split('\n').length+' 行　·　导出 Markdown');
        for (const b of area.querySelectorAll('[data-format]')) {
          b.setAttribute('aria-pressed',String(document.queryCommandState(b.dataset.format)));
        }
      }
      function update() {
        data.nodes=Array.from(paper.childNodes,tree);s.changed();status();
      }
      let caret;
      function remember() {
        const sel=document.getSelection();
        if (sel?.rangeCount && paper.contains(sel.anchorNode) && paper.contains(sel.focusNode)) caret=sel.getRangeAt(0).cloneRange();
        status();
      }
      function apply(command,value=null) {
        paper.focus();
        if (caret && paper.contains(caret.commonAncestorContainer)) {
          const sel=document.getSelection();sel.removeAllRanges();sel.addRange(caret);
        }
        document.execCommand(command,false,value);
        remember();update();
      }
      on(paper,'input',update);
      on(paper,'keyup',remember);on(paper,'mouseup',remember);on(paper,'blur',remember);
      on(paper,'paste',e=>{e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));});
      on(paper,'drop',e=>e.preventDefault());
      on(get('nav'),'mousedown',e=>{if (e.target.closest('button')) e.preventDefault();});
      on(get('nav'),'click',e=>{
        const cmd=e.target.closest('button')?.dataset.format;
        if (formats.some(row=>row[0]===cmd) || ['justifyLeft','justifyCenter','justifyRight'].includes(cmd)) apply(cmd);
      });
      on(field('format'),'change',e=>apply('formatBlock',e.target.value));
      for (const id of ['font','size','line']) on(field(id),'change',e=>{
        data[id==='font'?'face':id]=+e.target.value;layout();s.changed();
      });
      layout();status();
      return {export:()=>s.exportFile('md',data.nodes.map(n=>rich(n,true)).join(''))};
    },
  };

  // ---- Numbers ----------------------------------------------------------
  // One-letter column references, bounded recursive descent and memoized
  // dependencies. Formulas cannot access names, properties or external data.
  const MAX_R=100, MAX_C=26;
  const col=c=>String.fromCharCode(65+c);
  const ref=(r,c)=>col(c)+(r+1);
  function csvRows(text,sep=',') {
    const result=[];
    let quoted=false, value='', row=[];
    function cell() {
      required(value.length<=4096,'单元格最多 4096 个字符');
      required(row.length<MAX_C,'最多支持 26 列');
      row.push(value);value='';
    }
    function line() {
      cell();
      required(result.length<MAX_R,'最多支持 100 行');
      result.push(row);row=[];
    }
    for (let i=0;i<text.length;i++) {
      const c=text[i];
      if (c==='"'&&quoted&&text[i+1]==='"') {value+='"';i++;}
      else if (c==='"'&&(quoted||!value)) quoted=!quoted;
      else if (quoted) value+=c;
      else if (c===sep) cell();
      else if (c==='\r'||c==='\n') {line();if(c==='\r'&&text[i+1]==='\n')i++;}
      else value+=c;
    }
    required(!quoted,'CSV 引号未闭合');
    if (row.length||value||!result.length||!text.endsWith('\n')&&!text.endsWith('\r')) line();
    return result;
  }
  const decimal=/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
  function csvValue(v) {
    let text=clean(v);
    // Export computed values. Keep untrusted text inert in external spreadsheets.
    if (/^\s*[=+@-]|^[\t\r\n]/.test(text) && !decimal.test(text)) text="'"+text;
    return '"'+text.replaceAll('"','""')+'"';
  }
  function calculate(sheet) {
    const cache=new Map(), active=new Set();
    let remaining=120000;
    const fail=msg=>{throw new Error(msg);};
    function position(id) {
      const r=Number(id.slice(1))-1,c=id.charCodeAt(0)-65;
      if (r<0||r>=sheet.rows||c<0||c>=sheet.cols) fail('#REF!');
      return [r,c];
    }
    function read(id) {
      if (cache.has(id)) return cache.get(id);
      if (active.has(id)) fail('#CYCLE!');
      if (active.size>80) fail('#LIMIT!');
      active.add(id);
      const raw=sheet.cells[id] || '';
      let result;
      try {
        result = raw.startsWith('=') ? parse(raw.slice(1))
          : raw.startsWith("'") ? raw.slice(1)
          : decimal.test(raw.trim()) ? Number(raw) : raw;
        if (typeof result==='number'&&!Number.isFinite(result)) fail('#NUM!');
      } catch(e) {result=e.message.startsWith('#')?e.message:'#ERROR!';}
      active.delete(id);cache.set(id,result);
      return result;
    }
    function parse(input) {
      if (input.length>512) fail('#LIMIT!');
      const tokens=input.toUpperCase().match(/[A-Z][1-9]\d*|[A-Z]+|(?:\d+\.?\d*|\.\d+)(?:E[+-]?\d+)?|\S/g)||[];
      let i=0, depth=0;
      const isCell=v=>/^[A-Z][1-9]\d*$/.test(v);
      const take=t=>tokens[i]===t && ++i;
      function referenced(id) {
        if (--remaining<0) fail('#LIMIT!');
        position(id);
        const v=read(id);
        if (typeof v==='string' && v.startsWith('#')) fail(v);
        return v;
      }
      function argList(name) {
        const values=[];
        if (!take('(')) fail('#NAME?');
        do {
          if (isCell(tokens[i]) && tokens[i+1]===':') {
            const [r1,c1]=position(tokens[i]);i+=2;
            if (!isCell(tokens[i])) fail('#REF!');
            const [r2,c2]=position(tokens[i++]);
            for(let r=Math.min(r1,r2);r<=Math.max(r1,r2);r++)
              for(let c=Math.min(c1,c2);c<=Math.max(c1,c2);c++) {
                const v=referenced(ref(r,c));if (typeof v==='number') values.push(v);
              }
          } else values.push(expression());
        } while (take(','));
        if (!take(')')) fail('#ERROR!');
        const sum=values.reduce((a,b)=>a+b,0);
        if(name==='COUNT') return values.length;
        if(name==='SUM') return sum;
        if(!values.length) fail('#DIV/0!');
        if(name==='AVERAGE') return sum/values.length;
        if(name==='MIN') return Math.min(...values);
        return Math.max(...values);
      }
      function factor() {
        if (++depth>48 || --remaining<0) fail('#LIMIT!');
        let value;
        const t=tokens[i++];
        if(t==='(') {value=expression();if(!take(')')) fail('#ERROR!');}
        else if(t==='+'||t==='-') value=factor()*(t==='-'?-1:1);
        else if(decimal.test(t)) value=Number(t);
        else if(isCell(t)) {
          value=referenced(t);
          if(value==='') value=0;
          if(typeof value!=='number') fail('#VALUE!');
        }
        else if(['SUM','AVERAGE','COUNT','MIN','MAX'].includes(t)) value=argList(t);
        else fail('#ERROR!');
        depth--;
        return take('%')?value/100:value;
      }
      function term() {
        let v=factor();
        while (tokens[i]==='*'||tokens[i]==='/') {
          const op=tokens[i++], right=factor();
          if(op==='/'&&right===0) fail('#DIV/0!');
          v=op==='*'?v*right:v/right;
        }
        return v;
      }
      function expression() {
        let v=term();
        while(tokens[i]==='+'||tokens[i]==='-') v+=termWithSign();
        return v;
      }
      function termWithSign() { const sign=tokens[i++]; return (sign==='+'?1:-1)*term(); }
      const result=expression();
      if(i!==tokens.length) fail('#ERROR!');
      return result;
    }
    return read;
  }
  function sheetFrom(text) {
    const table=csvRows(text);
    const cells={};
    table.forEach((row,r)=>row.forEach((value,c)=>{if(value) cells[ref(r,c)]=value;}));
    return {rows:Math.max(20,table.length),cols:Math.max(8,...table.map(r=>r.length)),cells};
  }
  const numbers = {
    blank:()=>({rows:20,cols:8,cells:{}}),import:sheetFrom,
    mount(s) {
      const {area,data,get,on}=s;
      let r=0,c=0, cells={}, read, before=[], after=[];
      area.innerHTML=bar(`${op('undo','撤销','undo',false)}${op('redo','重做','redo',false)}<i></i>
        ${op('row','添加行','plus')}${op('col','添加列','plus')}${op('sum','Σ 合计')}<i></i>
        <span class="sn-address"></span><em>ƒx</em><input aria-label="单元格内容或公式" placeholder="输入数值或 =SUM(A1:A5)" maxlength="4096" spellcheck="false">`)+
        '<div class="sn-sheet" tabindex="0" role="grid" aria-label="工作表"><table></table></div>';
      const formula=get('input'),grid=get('.sn-sheet'),table=get('table');
      function layout() {
        const cell=(content,tag='th')=>`<${tag}>${content}</${tag}>`;
        const cols=Array.from({length:data.cols},(_,i)=>i);
        table.innerHTML=`<thead><tr>${cell('')}${cols.map(i=>cell(col(i))).join('')}</tr></thead><tbody>${
          Array.from({length:data.rows},(_,i)=>`<tr>${cell(i+1)}${cols.map(j=>`<td data-cell="${ref(i,j)}"></td>`).join('')}</tr>`).join('')}</tbody>`;
        cells=Object.fromEntries([...table.querySelectorAll('td')].map(td=>[td.dataset.cell,td]));
        s.button('row').disabled=data.rows>=MAX_R;s.button('col').disabled=data.cols>=MAX_C;
        draw();choose(r,c);
      }
      const show=v=>typeof v==='number'?String(+v.toPrecision(12)):v;
      function draw() {
        read=calculate(data);
        for (const [id,td] of Object.entries(cells)) {
          const v=read(id), text=show(v);
          if(td.textContent!==text) td.textContent=text;
          td.classList.toggle('num',typeof v==='number');
          td.classList.toggle('error',data.cells[id]?.startsWith('=') && String(v).startsWith('#'));
        }
        s.button('undo').disabled=!before.length;s.button('redo').disabled=!after.length;
        stats();
      }
      function stats() {
        const values=Array.from({length:data.rows},(_,i)=>read(ref(i,c))).filter(Number.isFinite);
        const sum=values.reduce((a,b)=>a+b,0);
        s.status(`${col(c)} 列　·　计数 ${values.length}　·　合计 ${show(sum)}　·　平均 ${values.length?show(sum/values.length):'—'}`);
      }
      function choose(row,column) {
        cells[ref(r,c)]?.classList.remove('selected');
        r=clamp(row,0,data.rows-1);c=clamp(column,0,data.cols-1);
        const id=ref(r,c);
        const td=cells[id];td.classList.add('selected');
        td.scrollIntoView({block:'nearest',inline:'nearest'});
        get('.sn-address').textContent=id;
        formula.value=data.cells[id]||'';
        stats();
      }
      function checkpoint() {
        before.push(clone(data));if (before.length>16) before.shift();
        after=[];
      }
      function restore(source,target) {
        if (!source.length) return;
        target.push(clone(data));Object.assign(data,source.pop());layout();s.changed();grid.focus();
      }
      function assign(id,value) { if (value) data.cells[id]=value;else delete data.cells[id]; }
      function write(value) {
        const id=ref(r,c);
        if(value===(data.cells[id]||'')) return;
        checkpoint();assign(id,value);formula.value=value;s.changed();draw();
      }
      function move(key,e) {
        const step=e.shiftKey?-1:1;
        const next={ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0],Tab:[0,step],Enter:[step,0]}[key];
        if (!next) return;
        e.preventDefault();choose(r+next[0],c+next[1]);grid.focus({preventScroll:true});
      }
      on(grid,'click',e=>{
        const td=e.target.closest('td');if (!td) return;
        const id=td.dataset.cell;
        choose(Number(id.slice(1))-1,id.charCodeAt(0)-65);
        grid.focus({preventScroll:true});
        if(e.detail===2) {formula.focus();formula.select();}
      });
      on(formula,'blur',()=>write(formula.value));
      on(formula,'keydown',e=>{
        if(e.isComposing)return;
        if (e.key==='Escape') { e.preventDefault();e.stopPropagation();formula.value=data.cells[ref(r,c)]||'';grid.focus(); }
        if(['Tab','Enter'].includes(e.key)) {write(formula.value);move(e.key,e);}
      });
      on(grid,'keydown',e=>{
        if(e.isComposing||e.altKey||e.ctrlKey)return;
        if(['Backspace','Delete'].includes(e.key)) { e.preventDefault();write(''); }
        else if(e.key==='F2'||e.key.length===1) {
          e.preventDefault();formula.focus();
          if(e.key!=='F2') formula.value=e.key;else formula.select();
        } else move(e.key,e);
      });
      on(grid,'copy',e=>{e.preventDefault();e.clipboardData.setData('text/plain',show(read(ref(r,c))));});
      on(grid,'paste',e=>{
        e.preventDefault();
        try {
          const rows=csvRows(e.clipboardData.getData('text/plain'),'\t');
          const h=r+rows.length,w=c+Math.max(...rows.map(x=>x.length));
          required(h<=MAX_R&&w<=MAX_C,'粘贴区域超出工作表上限');
          checkpoint();
          rows.forEach((row,i)=>row.forEach((v,j)=>assign(ref(r+i,c+j),v)));
          data.rows=Math.max(h,data.rows);data.cols=Math.max(w,data.cols);
          layout();s.changed();
        } catch(error) {toast(error.message);}
      });
      clickOps(s,key=>{
        if (key==='undo') return restore(before,after);
        if (key==='redo') return restore(after,before);
        if (key==='sum') {
          let target=r;
          while(target<data.rows && data.cells[ref(target,c)]) target++;
          if(!target||target>=MAX_R) return toast('请在数据下方选择空白单元格');
          checkpoint();data.rows=Math.max(data.rows,target+1);
          assign(ref(target,c),`=SUM(${col(c)}1:${col(c)}${target})`);
          layout();choose(target,c);
        } else {
          checkpoint();
          if(key==='row') data.rows++;else data.cols++;
          layout();choose(key==='row'?data.rows-1:r,key==='col'?data.cols-1:c);
        }
        s.changed();grid.focus({preventScroll:true});
      });
      layout();
      return {
        flush(){if(document.activeElement===formula)write(formula.value);},
        key(e) {
          if(document.activeElement!==grid||!e.ctrlKey)return;
          if(e.key.toLowerCase()==='z') {restore(before,after);return true;}
          if(e.key.toLowerCase()==='y') {restore(after,before);return true;}
        },
        export() {
          const names=Object.keys(data.cells);
          const height=Math.max(1,...names.map(id=>+id.slice(1)));
          const width=Math.max(1,...names.map(id=>id.charCodeAt(0)-64));
          const lines=Array.from({length:height},(_,i)=>
            Array.from({length:width},(_,j)=>csvValue(show(read(ref(i,j))))).join(','));
          s.exportFile('csv','\ufeff'+lines.join('\r\n'));
        },
      };
    },
  };

  // ---- Shared local PNG output ------------------------------------------
  async function savePNG(s,canvas) {
    if (s.saving) return;
    s.saving=true;
    try {
      const name=(titleOf(s.doc).replace(/[\\/:*?"<>|]/g,'-').replace(/^\.+/,'').trim()||'图片')+'.png';
      const data=canvas.toDataURL('image/png').split(',')[1];
      const result=await rpc('creative.image',{name,data});
      if (s.active()) toast('已存入“图片” · '+result.name);
    } catch (error) {if(s.active())toast(error.message);}
    finally {s.saving=false;}
  }

  // ---- Freeform board ---------------------------------------------------
  const fills=['#ffdf76','#ffaca8','#c5b5ff','#8acfff','#a1e7bf','#f5f6fb'];
  const inks=['#ae6a04','#e84754','#865ee9','#197bee','#0e9770','#222733'];
  function wrapped(ctx,text,x,y,w,h,size) {
    const lines=[];let line='';
    for (const ch of text) {
      if(ch==='\n'||ctx.measureText(line+ch).width>w) {
        lines.push(line);line='';if(ch==='\n')continue;
      }
      line+=ch;
      if(lines.length*size*1.35>h)break;
    }
    lines.push(line);
    lines.slice(0,Math.floor(h/(size*1.35))).forEach((value,i)=>ctx.fillText(value,x,y+i*size*1.35));
  }
  function drawNode(ctx,o,selected,zoom) {
    const {x,y,w,h,type,color}=o;
    ctx.save();ctx.translate(x,y);
    ctx.lineJoin='round';ctx.lineCap='round';
    if(type==='pen') {
      ctx.strokeStyle=inks[color];ctx.lineWidth=3;
      ctx.beginPath();ctx.moveTo(0,0);
      for(const [a,b] of o.points) ctx.lineTo(a,b);
      ctx.stroke();
    } else {
      ctx.beginPath();
      if(type==='oval') ctx.ellipse(w/2,h/2,w/2,h/2,0,0,Math.PI*2);
      else ctx.roundRect(0,0,w,h,type==='note'?3:10);
      if(type!=='text') {
        ctx.fillStyle=fills[color];
        if(type==='note') {
          ctx.shadowColor='#17273430';ctx.shadowBlur=9*zoom;ctx.shadowOffsetY=3*zoom;
        }
        ctx.fill();ctx.shadowColor='transparent';
      }
      ctx.fillStyle=type==='text'?inks[color]:'#25232c';
      const size=type==='text'?23:16;
      const inset=type==='oval'?Math.max(14,w*.15):12;
      ctx.font=(type==='text'?'600 ':'')+size+'px "Segoe UI","Microsoft YaHei UI",sans-serif';
      ctx.textBaseline='top';
      ctx.save();ctx.clip();
      wrapped(ctx,o.text,inset,type==='oval'?h*.28:12,w-2*inset,h-16,size);
      ctx.restore();
    }
    if(selected) {
      const d=4/zoom;
      ctx.strokeStyle='#167aff';ctx.lineWidth=1.5/zoom;
      if(type==='pen') {ctx.setLineDash([3/zoom,3/zoom]);ctx.stroke();}
      else {
        ctx.strokeRect(-d,-d,w+2*d,h+2*d);
        ctx.fillStyle='#fff';ctx.fillRect(w,h,d*2,d*2);ctx.strokeRect(w,h,d*2,d*2);
      }
    }
    ctx.restore();
  }
  function decodeBoard(text) {
    const {items}=design(text,'board');
    required(Array.isArray(items)&&items.length<=500);
    const valid=v=>Number.isFinite(v)&&Math.abs(v)<1e7;
    return {items:items.map(o=>{
      const {x,y,w,h,color,type}=o;
      required([x,y,w,h].every(valid)&&Number.isInteger(color)&&color>=0&&color<fills.length);
      required(['note','pen','text','rect','oval'].includes(type));
      if (type==='pen') {
        required(Array.isArray(o.points)&&o.points.length<=2000&&o.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(valid)));
        return {x,y,w,h,color,type,points:o.points};
      }
      required(w>=75&&w<=1200&&h>=50&&h<=900&&typeof o.text==='string'&&o.text.length<=2000);
      return {x,y,w,h,color,type,text:o.text};
    })};
  }
  const board = {
    blank:()=>({items:[]}),import:decodeBoard,
    mount(s) {
      const {area,data,get,on}=s;
      area.innerHTML=bar(`${op('undo','撤销','undo',false)}${op('redo','重做','redo',false)}<i></i>
        ${['pointer','pen','note','text','rect','oval'].map((k,i)=>op(k,['选择和移动','自由画笔','便签','文本','矩形','椭圆'][i],k,false)).join('')}<i></i>
        <div class="sb-palette">${fills.map((f,i)=>`<button data-op="color" data-index="${i}" style="background:${f}" aria-label="颜色 ${i+1}"></button>`).join('')}</div>
        <i></i>${op('trash','移除所选对象','trash',false)}${op('png','存入图片','picture')}`)+
        `<div class="sb-frame"><canvas tabindex="0" aria-label="自由画板"></canvas><textarea hidden maxlength="2000" aria-label="编辑文本"></textarea>
          <div class="sb-zoom">${op('minus','缩小','minus',false)}<span></span>${op('plus','放大','plus',false)}${op('origin','回到原点','target',false)}</div></div>`;
      const canvas=get('canvas'),editor=get('textarea');
      let zx=0,zy=0,zoom=1,selected=null,mode='pointer',color=0,drag=null,frame=0;
      const before=[],after=[];
      const point=(x,y)=>[(x-zx)/zoom,(y-zy)/zoom];
      const pos=e=>{const r=canvas.getBoundingClientRect();return point(e.clientX-r.left,e.clientY-r.top);};
      function repaint() {
        frame=0;
        if(!s.active()||!canvas.clientWidth)return;
        const ratio=Math.min(2,window.devicePixelRatio || 1);
        const w=Math.round(canvas.clientWidth*ratio),h=Math.round(canvas.clientHeight*ratio);
        if(canvas.width!==w||canvas.height!==h) {canvas.width=w;canvas.height=h;}
        const ctx=canvas.getContext('2d');
        ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,w,h);
        ctx.setTransform(zoom*ratio,0,0,zoom*ratio,zx*ratio,zy*ratio);
        for (const o of data.items) drawNode(ctx,o,o===selected,zoom);
        canvas.style.backgroundSize=24*zoom+'px '+24*zoom+'px';
        canvas.style.backgroundPosition=zx+'px '+zy+'px';
        get('.sb-zoom span').textContent=Math.round(zoom*100)+'%';
      }
      function paint() { if (!frame) frame=requestAnimationFrame(repaint); }
      function sync() {
        s.button('undo').disabled=!before.length;s.button('redo').disabled=!after.length;
        s.button('trash').disabled=!selected;
        s.button('pen').setAttribute('aria-pressed',mode==='pen');
        s.button('pointer').setAttribute('aria-pressed',mode==='pointer');
        canvas.style.cursor=mode==='pen'?'crosshair':'grab';
        for(const b of area.querySelectorAll('.sb-palette button')) {
          b.style.background=(mode==='pen'||selected?.type==='pen'||selected?.type==='text'?inks:fills)[b.dataset.index];
          b.setAttribute('aria-pressed',String(+b.dataset.index===color));
        }
        s.status(`${data.items.length} 个对象　·　拖动空白处平移，滚轮缩放，双击编辑　·　导出 JSON`);
        paint();
      }
      function begin() {
        before.push(clone(data.items));
        if(before.length>15)before.shift();
        after.length=0;
      }
      function restore(a,b) {
        if(!a.length)return;
        b.push(data.items);data.items=a.pop();selected=null;s.changed();sync();
      }
      function edit(o) {
        if (!o || o.type==='pen') return;
        editor.hidden=false;
        Object.assign(editor.style,{left:(zx+o.x*zoom)+'px',top:(zy+o.y*zoom)+'px',width:o.w*zoom+'px',height:o.h*zoom+'px',
          fontSize:(o.type==='text'?23:16)*zoom+'px',padding:12*zoom+'px'});
        editor.value=o.text;editor.focus();editor.select();
      }
      function commit() {
        if(editor.hidden)return;
        editor.hidden=true;
        if(selected && selected.text!==editor.value) {
          begin();selected.text=editor.value;s.changed();sync();
        }
      }
      function hit(x,y) {
        return data.items.findLast(o=>o.type==='pen'?
          o.points.some(([a,b])=>Math.hypot(x-o.x-a,y-o.y-b)<7/zoom):
          x>=o.x&&y>=o.y&&x<=o.x+o.w&&y<=o.y+o.h);
      }
      function add(type,x,y) {
        if(data.items.length>=500) {toast('单个画板最多 500 个对象');return;}
        begin();
        selected={type,x,y,w:type==='text'?220:162,h:type==='text'?70:type==='note'?150:106,color,text:''};
        if(type==='pen') selected.points=[[.1,.1]];
        data.items.push(selected);s.changed();sync();
        return selected;
      }
      function resize(x,y,factor) {
        commit();const [a,b]=point(x,y);
        zoom=clamp(zoom*factor,.3,3.5);
        zx=x-a*zoom;zy=y-b*zoom;paint();
      }
      on(editor,'blur',commit);
      on(editor,'keydown',e=>{
        if(e.isComposing)return;
        if(e.key==='Escape'||(e.key==='Enter'&&e.ctrlKey)){
          e.stopPropagation();e.preventDefault();
          if(e.key==='Escape')editor.hidden=true;else commit();
          canvas.focus();
        }
      });
      on(canvas,'wheel',e=>{
        e.preventDefault();resize(e.offsetX,e.offsetY,e.deltaY>0?.9:1/.9);
      },{passive:false});
      on(canvas,'pointerdown',e=>{
        if(e.button!==0||drag)return;
        commit();
        const [x,y]=pos(e);
        const handle=selected&&selected.type!=='pen'&&
          Math.hypot((selected.x+selected.w-x)*zoom+4,(selected.y+selected.h-y)*zoom+4)<9;
        if(mode==='pen') {
          if(!add('pen',x,y))return;
        } else if(!handle) selected=hit(x,y)||null;
        if (selected) color=selected.color;
        drag={id:e.pointerId,x,y,zx,zy,cx:e.clientX,cy:e.clientY,node:selected,handle,
          start:selected&&{x:selected.x,y:selected.y,w:selected.w,h:selected.h}};
        canvas.setPointerCapture(e.pointerId);
        sync();
      });
      on(canvas,'pointermove',e=>{
        if(drag?.id!==e.pointerId)return;
        const {node,start,handle}=drag;
        if(!node) {zx=drag.zx+e.clientX-drag.cx;zy=drag.zy+e.clientY-drag.cy;paint();return;}
        const [x,y]=pos(e),dx=x-drag.x,dy=y-drag.y;
        if(!drag.changed) {
          if(Math.hypot(dx,dy)*zoom<2)return;
          if(mode!=='pen') begin();
          drag.changed=true;
        }
        if(mode==='pen') {
          if(node.points.length<2000) node.points.push([Math.round(dx*10)/10,Math.round(dy*10)/10]);
        } else if(handle) {
          node.w=clamp(start.w+dx,75,1200);node.h=clamp(start.h+dy,50,900);
        } else {node.x=start.x+dx;node.y=start.y+dy;}
        paint();
      });
      function end(e) {
        if(drag?.id!==e.pointerId)return;
        if(drag.changed)s.changed();
        drag=null;sync();
      }
      for(const type of ['pointerup','pointercancel','lostpointercapture'])on(canvas,type,end);
      on(canvas,'dblclick',e=>{if(mode!=='pen')edit(hit(...pos(e)));});
      function remove() {
        if(!selected)return;
        begin();data.items.splice(data.items.indexOf(selected),1);selected=null;s.changed();sync();
      }
      clickOps(s,(key,b)=>{
        commit();
        const x=canvas.clientWidth/2,y=canvas.clientHeight/2;
        if(key==='undo')return restore(before,after);
        if(key==='redo')return restore(after,before);
        if(key==='trash')return remove();
        if(key==='origin'){zx=zy=0;zoom=1;return paint();}
        if(key==='plus'||key==='minus')return resize(x,y,key==='plus'?1.2:1/1.2);
        if(key==='png'){
          cancelAnimationFrame(frame);
          const saved=selected;selected=null;repaint();selected=saved;
          const copy=document.createElement('canvas');copy.width=canvas.width;copy.height=canvas.height;
          const ctx=copy.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,copy.width,copy.height);ctx.drawImage(canvas,0,0);
          paint();return savePNG(s,copy);
        }
        if(key==='color') {
          color=+b.dataset.index;
          if(selected){begin();selected.color=color;s.changed();}
        } else if(key==='pointer'||key==='pen') {mode=key;selected=null;}
        else {
          mode='pointer';
          const [a,b]=point(x,y),offset=data.items.length%6*12;
          const node=add(key,a-80+offset,b-65+offset);
          if(node&&['text','note'].includes(key))edit(node);
        }
        sync();
      });
      const observer=new ResizeObserver(paint);observer.observe(canvas);sync();
      return {
        flush:commit,export(){saveDesign(s,'board');},
        dispose(){observer.disconnect();cancelAnimationFrame(frame);},
        key(e) {
          if(e.target.closest('input,textarea'))return;
          if(e.key==='Delete'&&selected){remove();return true;}
          if(e.ctrlKey&&e.key.toLowerCase()==='z'){restore(before,after);return true;}
          if(e.ctrlKey&&e.key.toLowerCase()==='y'){restore(after,before);return true;}
        },
      };
    },
  };

  // ---- Keynote ----------------------------------------------------------
  const layouts=['封面','要点','引言'];
  const themes=['海港','桃花','深林','夜空','极简'];
  const slide=()=>({title:'',body:'',notes:'',theme:0,layout:0});
  function deckFrom(text) {
    const {slides}=design(text,'keynote');
    required(Array.isArray(slides)&&slides.length>0&&slides.length<=100);
    return {slides:slides.map(({title,body,notes,theme,layout})=>{
      required([title,body,notes].every(t=>typeof t==='string'&&t.length<=5000));
      required(Number.isInteger(theme)&&themes[theme]&&Number.isInteger(layout)&&layouts[layout]);
      return {title,body,notes,theme,layout};
    })};
  }
  const keynote={
    blank:()=>({slides:[slide()]}),import:deckFrom,
    mount(s) {
      const {area,get,data,on}=s;
      let index=0, playing=false;
      area.innerHTML=bar(`${op('add','新建幻灯片','plus')}${op('duplicate','制作副本','tabs',false)}
        ${op('remove','删除幻灯片','trash',false)}<i></i>
        ${op('previous','向前移','left',false)}${op('next','向后移','right',false)}
        <select aria-label="布局">${layouts.map((v,i)=>`<option value="${i}">${v}</option>`).join('')}</select>
        ${themes.map((name,i)=>`<button data-theme="${i}" class="sk-theme" data-op="theme" title="${name}"></button>`).join('')}
        <i></i>${op('play','播放','play')}`)+
        `<div class="sk-layout"><aside></aside><div class="sk-pane">
          <div class="sk-stage"><div class="sk-view"><div class="sk-text"><textarea maxlength="120" placeholder="输入标题" aria-label="幻灯片标题"></textarea>
            <textarea maxlength="1400" placeholder="输入副标题" aria-label="幻灯片内容"></textarea></div></div></div>
          <textarea class="sk-notes" maxlength="5000" placeholder="演讲者备注" aria-label="演讲者备注"></textarea>
        </div></div><div class="sk-show" hidden tabindex="0"><div class="sk-stage"></div>
        <div>${op('back','上一张','left',false)}<span></span>${op('forward','下一张','right',false)}${op('stop','结束放映','x')}</div></div>`;
      const aside=get('aside'), pane=get('.sk-pane'), show=get('.sk-show');
      const [title,body,notes]=pane.querySelectorAll('textarea');
      const current=()=>data.slides[index];
      function picture(o) {
        return `<div class="sk-view" data-theme="${o.theme}" data-layout="${o.layout}">
          <div class="sk-text"><strong>${esc(o.title)}</strong><span>${esc(o.body)}</span></div></div>`;
      }
      function miniatures() {
        aside.innerHTML=data.slides.map((o,i)=>`<button data-op="go" data-index="${i}" aria-pressed="${i===index}">
          <small>${i+1}</small>${picture(o)}</button>`).join('');
        aside.children[index].scrollIntoView({block:'nearest'});
      }
      function draw() {
        const o=current();
        if (playing) {
          show.querySelector('.sk-stage').innerHTML=picture(o);
          get('.sk-show > div:last-child > span').textContent=(index+1)+' / '+data.slides.length;
          s.button('back').disabled=index===0;
          s.button('forward').disabled=index===data.slides.length-1;
          return;
        }
        title.value=o.title;body.value=o.body;notes.value=o.notes;
        body.placeholder=o.layout===1?'输入要点':'输入副标题';
        get('select').value=String(o.layout);
        const paper=get('.sk-pane .sk-view');
        paper.dataset.theme=o.theme;paper.dataset.layout=o.layout;
        for(const b of area.querySelectorAll('.sk-theme')) b.setAttribute('aria-pressed',String(+b.dataset.theme===o.theme));
        s.button('remove').disabled=data.slides.length===1;
        s.button('previous').disabled=index===0;
        s.button('next').disabled=index===data.slides.length-1;
        s.status(`第 ${index+1} 张，共 ${data.slides.length} 张　·　播放时按 ← → 翻页，Esc 退出`);
        miniatures();
      }
      function present(on) {
        area.classList.toggle('sk-playing',on);playing=on;
        show.hidden=!on;
        if(on) show.focus();else s.button('play').focus();
        draw();
      }
      function go(i) { index=clamp(i,0,data.slides.length-1);draw(); }
      function advance() {if(index===data.slides.length-1)present(false);else go(index+1);}
      on(title,'input',update);on(body,'input',update);on(notes,'input',update);
      function update() {
        Object.assign(current(),{title:title.value,body:body.value,notes:notes.value});
        const thumb=aside.children[index];
        thumb.querySelector('strong').textContent=title.value;
        thumb.querySelector('span').textContent=body.value;
        s.changed();
      }
      on(get('select'),'change',e=>{current().layout=+e.target.value;s.changed();draw();});
      on(get('.sk-show .sk-stage'),'click',advance);
      clickOps(s,(key,b)=>{
        const slides=data.slides;
        if (key==='play')return present(true);
        if (key==='stop')return present(false);
        if (key==='back')return go(index-1);
        if (key==='forward')return go(index+1);
        if (key==='go')return go(+b.dataset.index);
        if (key==='add'||key==='duplicate') {
          if(slides.length>=100)return toast('最多支持 100 张幻灯片');
          slides.splice(index+1,0,key==='duplicate'?clone(current()):{...slide(),theme:current().theme,layout:1});index++;
        } else if (key==='previous'||key==='next') {
          const next=index+(key==='previous'?-1:1);
          [slides[next],slides[index]]=[slides[index],slides[next]];index=next;
        } else if (key==='theme') current().theme=+b.dataset.theme;
        else if (key==='remove') return s.prompt('删除第 '+(index+1)+' 张幻灯片？','此页的演讲者备注也会删除。','删除',()=>{
          slides.splice(index,1);go(index);s.changed();
        });
        s.changed();draw();
      });
      draw();
      return {
        export:()=>saveDesign(s,'keynote'),
        key(e) {
          if(e.key==='F5'){present(true);return true;}
          if(!playing)return;
          if(e.key==='Escape')present(false);
          else if(['ArrowRight','ArrowDown',' ','PageDown'].includes(e.key))advance();
          else if(['ArrowLeft','ArrowUp','PageUp'].includes(e.key))go(index-1);
          else if(e.key==='Home')go(0);
          else if(e.key==='End')go(data.slides.length-1);
          else return;
          return true;
        },
      };
    },
  };

  // ---- Image Playground -------------------------------------------------
  // Deterministic local canvas illustrations. The seed fully describes the
  // random choices. No model, prompts, uploads, downloads or remote service.
  const palettes=[
    ['#152254','#263f94','#5389e6','#96d6ff','#f2d3ff','#f99dbb'],
    ['#35152c','#8f294b','#ec656b','#ff974f','#ffe58c','#fff0e4'],
    ['#0f303b','#1d6668','#2b9b8c','#76ceb1','#c4eca9','#fcf5c2'],
    ['#241851','#5a2abc','#965dea','#ef97e3','#ffcaae','#ffffdb'],
    ['#1e2c34','#3f5264','#6b7b82','#94a1ae','#d0d6df','#f3efe9'],
  ];
  const scenes=['暮色山谷','流动绸带','星环','万花镜'];
  function pattern(canvas,config) {
    const ctx=canvas.getContext('2d');
    const {scene,palette,density,angle}=config, colors=palettes[palette];
    let seed=config.seed;
    const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
    const tau=Math.PI*2;
    const disc=(x,y,r,fill)=>{ctx.beginPath();ctx.arc(x,y,r,0,tau);ctx.fillStyle=fill;ctx.fill();};
    function gradient(x,y,x2,y2,stops) {
      const g=ctx.createLinearGradient(x,y,x2,y2);
      stops.forEach((value,i)=>g.addColorStop(i/(stops.length-1),value));return g;
    }
    ctx.save();ctx.scale(canvas.width/1000,canvas.height/1000);
    ctx.fillStyle=gradient(0,0,180,960,[colors[1],colors[3],colors[5]]);ctx.fillRect(0,0,1000,1000);
    if(scene===0) {
      const x=170+angle/360*660,y=180+random()*245;
      const glow=ctx.createRadialGradient(x,y,0,x,y,400);
      glow.addColorStop(0,colors[5]+'bb');glow.addColorStop(1,colors[5]+'00');
      disc(x,y,400,glow);disc(x,y,52+random()*72,colors[5]);
      for(let j=0;j<90;j++)disc(random()*1000,random()*470,random()*2,colors[5]+'b0');
      const layers=Math.round(4+density*.12);
      for(let i=0;i<layers;i++) {
        const t=i/layers,base=355+t*650,offset=random()*tau;
        ctx.beginPath();ctx.moveTo(-2,1004);
        for(let x=0;x<=1002;x+=3) {
          const y=base+Math.cos(.006*x+offset)*80+Math.sin(.016*x+offset)*21+random()*8+Math.cos(.044*x+offset)*8;
          ctx.lineTo(x,y);
        }
        ctx.lineTo(1002,1004);ctx.closePath();
        const c=colors[Math.max(0,3-Math.floor(t*4))];
        ctx.fillStyle=gradient(0,base-85,0,base+160,[c,c+'cf',colors[0]]);ctx.fill();
      }
    } else {
      ctx.translate(500,500);ctx.rotate(angle/360*tau);
      ctx.fillStyle=gradient(-600,-600,510,490,[colors[0],colors[1],colors[0]]);ctx.fillRect(-800,-800,1600,1600);
      if(scene===1) {
        const bend=200+random()*670;
        for(let i=0;i<density*3;i++) {
          const t=i/(density*3);
          ctx.beginPath();ctx.moveTo(-840,-600+1000*t);
          ctx.bezierCurveTo(-250,-bend+1450*t,310,bend-1350*t,800,680-t*1100);
          ctx.strokeStyle=gradient(-600,-300,680,360,[colors[2],colors[4],colors[5],colors[3]]);
          ctx.globalAlpha=.4+Math.sin(t*Math.PI)*.52;ctx.lineWidth=1+450/(density*3);ctx.stroke();
        }
      } else if(scene===2) {
        for(let i=0;i<density*4;i++)disc(random()*1500-750,random()*1500-750,random()*2,colors[5]+'bb');
        for(let i=0;i<density;i++) {
          const r=80+random()*600;
          ctx.beginPath();ctx.ellipse(0,0,r,r*.44,0,0,tau);
          ctx.strokeStyle=colors[4]+'77';ctx.lineWidth=.85;ctx.stroke();
          const a=random()*tau;
          disc(Math.cos(a)*r,Math.sin(a)*r*.44,random()*6+2,colors[i%4+2]);
        }
        disc(0,0,160,gradient(-45,-140,90,160,[colors[5],colors[3],colors[2],colors[0]]));
        ctx.beginPath();ctx.ellipse(0,0,342,105,0,0,Math.PI);
        ctx.strokeStyle=colors[5]+'dd';ctx.lineWidth=11;ctx.stroke();
      } else {
        const n=Math.round(5+density*.3);
        ctx.globalCompositeOperation='screen';
        for(let j=0;j<7;j++) {
          const curve=random()*120+35;
          ctx.rotate(random()*tau);
          for(let i=0;i<n;i++) {
            ctx.rotate(tau/n);ctx.beginPath();
            ctx.ellipse(120+j*43,0,120+j*34,curve/2,j*.055,0,tau);
            ctx.strokeStyle=colors[j%4+2]+'99';ctx.lineWidth=2;ctx.stroke();
            ctx.fillStyle=colors[j%4+2]+'0c';ctx.fill();
          }
        }
        disc(0,0,42,colors[5]);
      }
    }
    ctx.restore();
  }
  const playground={
    blank:()=>({scene:0,palette:3,density:42,angle:214,seed:42}),
    import(text) {
      const {scene,palette,density,angle,seed}=design(text,'playground');
      required([scene,palette,density,angle,seed].every(Number.isInteger)&&scenes[scene]&&palettes[palette]&&
        density>=5&&density<=90&&angle>=0&&angle<=360&&seed>=0&&seed<=999999);
      return {scene,palette,density,angle,seed};
    },
    mount(s) {
      const {area,data,get,on}=s;
      area.innerHTML=`<div class="sg-art"><canvas width="720" height="720"></canvas></div>
        <aside><h3>图乐园</h3><small>本地程序绘图 · 非 AI</small>
          <h4>图案</h4><div class="sg-scenes">${scenes.map((label,i)=>`<button data-op="scene" data-index="${i}"><canvas width="100" height="62"></canvas>${label}</button>`).join('')}</div>
          <h4>色板</h4><div class="sg-palettes">${palettes.map((p,i)=>`<button aria-label="色板 ${i+1}" data-op="palette" data-index="${i}" style="background:linear-gradient(125deg,${p.join(',')})"></button>`).join('')}</div>
          <label>密度<input type="range" min="5" max="90" value="${esc(data.density)}"></label>
          <label>角度<input type="range" min="0" max="360" value="${esc(data.angle)}"></label>
          <label>种子<input type="number" min="0" max="999999" value="${esc(data.seed)}">${op('random','随机变化','refresh',false)}</label>
          ${op('png','存入图片 · PNG','picture')}</aside>`;
      const [density,angle,seed]=area.querySelectorAll('input');
      let frame=0;
      function draw() {
        frame=0;pattern(get('canvas'),data);
        for(const b of area.querySelectorAll('[data-index]')) {
          b.setAttribute('aria-pressed',String(data[b.dataset.op]===+b.dataset.index));
        }
        s.status(scenes[data.scene]+'　·　PNG 2048 × 2048　·　导出 JSON 项目');
      }
      function templates() {
        [...area.querySelectorAll('aside canvas')].forEach((el,i)=>pattern(el,{...data,scene:i,density:22}));
      }
      function refresh() {s.changed();if(!frame)frame=requestAnimationFrame(draw);}
      on(density,'input',()=>{data.density=+density.value;refresh();});
      on(angle,'input',()=>{data.angle=+angle.value;refresh();});
      on(seed,'change',()=>{data.seed=clamp(Math.round(+seed.value||0),0,999999);seed.value=data.seed;refresh();});
      clickOps(s,(key,b)=>{
        if(key==='png'){
          const canvas=document.createElement('canvas');canvas.width=canvas.height=2048;
          pattern(canvas,data);return savePNG(s,canvas);
        }
        if(key==='random') {data.seed=Math.floor(Math.random()*1000000);seed.value=data.seed;}
        else if(key==='scene'||key==='palette') data[key]=+b.dataset.index;
        templates();refresh();
      });
      templates();draw();
      return {export:()=>saveDesign(s,'playground'),dispose:()=>cancelAnimationFrame(frame)};
    },
  };

  const editors={board,journal,pages,numbers,keynote,playground};
  const descriptions={
    board:['无边记','Freeform 白板 便签 画笔 绘图',910,580],
    journal:['手记','Journal 日记 随笔 心情',810,545],
    pages:['Pages 文稿','文字处理 Pages Markdown 写作',880,620],
    numbers:['Numbers 表格','电子表格 Numbers CSV 函数 公式',940,570],
    keynote:['Keynote 讲演','演示文稿 Keynote 幻灯片 放映',940,590],
    playground:['图乐园','Image Playground 图案 生成 绘图 非AI',835,570],
  };
  return Object.fromEntries(Object.entries(editors).map(([id,editor])=>{
    const [name,keywords,width,height]=descriptions[id];
    return [id,{name,keywords,width,height,icon:()=>appArt(id),mount:root=>workspace(root,id,{...editor,name})}];
  }));
})();
