'use strict';
(()=>{
  const clamp=(x,low,high)=>Math.max(low,Math.min(high,x));
  const readableError=e=>e?.message||String(e);
  const action=(key,label,extra='')=>'<button type="button" data-cn="'+key+'" '+extra+'>'+label+'</button>';
  const list=value=>Array.isArray(value)?value:[];
  const cleanTitle=s=>String(s||'').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,' ').trim().slice(0,250);
  const stem=name=>cleanTitle(name).replace(/\.[^.]+$/,'');
  const bytes=n=>n>=1073741824?(n/1073741824).toFixed(2)+' GB':(n/1048576).toFixed(1)+' MB';
  const dateText=n=>n?new Date(n).toLocaleDateString('zh-CN',{year:'numeric',month:'short',day:'numeric'}):'';
  const timeText=value=>{
    const s=Math.floor(Math.max(0,+value||0)),p=n=>String(n).padStart(2,'0');
    return (s>=3600?Math.floor(s/3600)+':':'')+p(Math.floor(s/60)%60)+':'+p(s%60);
  };
  function address(value,base){
    const text=String(value||'').trim();
    if(!text||text.length>4096||/[\u0000-\u001f\u007f\\]/.test(text))return '';
    try{
      const url=new URL(text,base||undefined);
      if(!['http:','https:'].includes(url.protocol)||!url.hostname||url.username||url.password)return '';
      return url.href;
    }catch{return '';}
  }
  function browse(value){
    const url=address(value);
    if(url)openApp('safari',url);else toast('这条记录没有可打开的网页地址。');
  }
  function decode(buffer){
    const bytes=new Uint8Array(buffer);
    if(bytes[0]===255&&bytes[1]===254)return new TextDecoder('utf-16le').decode(bytes);
    if(bytes[0]===254&&bytes[1]===255)return new TextDecoder('utf-16be').decode(bytes);
    if(bytes.includes(0))throw Error('请选择可读取的文本文件。');
    const coding=new TextDecoder().decode(bytes.subarray(0,200)).match(/<\?xml.+?encoding\s*=\s*['"]([^'"]+)/i)?.[1];
    if(coding&&/^(?:utf-8|big5|gbk|gb2312|gb18030|shift_jis|euc-kr|iso-8859-\d+|windows-125\d)$/i.test(coding))
      return new TextDecoder(coding).decode(bytes);
    try{return new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
    catch{return new TextDecoder('gb18030').decode(bytes);}
  }
  async function localText(file,limit=3145728){
    if(!file?.size||file.size>limit)throw Error('文本文件为空或超过 '+(limit/1048576)+' MiB。');
    return decode(await file.arrayBuffer());
  }
  function windowUI(root,id,tools,main){
    const el=document.createElement('section');
    el.className='cn-app cn-'+id;
    el.innerHTML='<header data-drag>'+traffic()+'<strong>'+window.channelApps[id].name+'</strong><nav>'+tools+'</nav></header><main>'+main+'</main><footer aria-live="polite"></footer>';
    root.replaceChildren(el);
    const q=s=>el.querySelector(s),b=key=>q('[data-cn="'+key+'"]'),events=Object.create(null),cleanup=[];
    const ui={el,q,b,events,cleanup,closed:false,info:text=>{if(!ui.closed)q('footer').textContent=String(text);}};
    el.addEventListener('click',async e=>{
      const btn=e.target.closest('button[data-cn]');
      if(ui.closed||!btn||btn.disabled)return;
      try{await events[btn.dataset.cn]?.(btn);}
      catch(error){ui.info(readableError(error));}
    });
    root.addEventListener('dispose',()=>{ui.closed=true;for(const done of cleanup)done();},{once:true});
    return ui;
  }
  function picker(ui,selector,accept,multiple,callback){
    const input=ui.q(selector);
    input.accept=accept;input.multiple=multiple;
    input.onchange=async()=>{
      const files=Array.from(input.files);input.value='';
      if(!files.length||ui.closed)return;
      try{await callback(files);}catch(e){ui.info(readableError(e));}
    };
    return ()=>input.click();
  }
  function blank(id,title,detail,cmd,label){
    return '<div class="cn-empty">'+channelIcon(id)+'<strong>'+esc(title)+'</strong><p>'+esc(detail)+'</p>'+(cmd?action(cmd,label,'class="cn-primary"'):'')+'</div>';
  }
  function toggle(ui,keys,selected){
    for(const k of keys)ui.b(k).setAttribute('aria-pressed',String(k===selected));
  }
  function confirmRemove(ui,fn,label='从资料库移除'){
    let key='',timer=0;
    ui.cleanup.push(()=>clearTimeout(timer));
    return async id=>{
      clearTimeout(timer);
      if(key===id){key='';await fn(id);return;}
      key=id;ui.info('再次点按“'+label+'”确认。原始文件将保留。');
      timer=setTimeout(()=>{key='';ui.info('已取消移除。');},4500);
    };
  }
  // Blob records are kept in the shell's local origin. Failed writes leave a
  // usable session copy but are never shown as successfully persisted.
  function library(ui,id){
    let db;
    const records=new Map(),session=new Set();
    function transact(mode,run){
      return new Promise((ok,fail)=>{
        const tx=db.transaction('items',mode),req=run(tx.objectStore('items'));
        tx.oncomplete=()=>ok(req?.result);tx.onabort=()=>fail(tx.error||Error('资料库事务被取消。'));
      });
    }
    const initialized=(async()=>{
      try{
        db=await new Promise((ok,fail)=>{
          const req=indexedDB.open('nearlyMac.channels.'+id,1);
          req.onupgradeneeded=()=>req.result.createObjectStore('items',{keyPath:'id'});
          req.onsuccess=()=>ok(req.result);req.onerror=()=>fail(req.error);req.onblocked=()=>fail(Error('资料库正忙。'));
        });
        if(ui.closed){db.close();return;}
        const rows=await transact('readonly',store=>store.getAll());
        for(const row of rows)records.set(row.id,row);
      }catch{db?.close();db=null;}
    })();
    ui.cleanup.push(()=>{db?.close();records.clear();session.clear();});
    async function put(rows){
      if(ui.closed||!rows.length)return;
      let persisted=false;
      if(db)try{
        await transact('readwrite',store=>{for(const row of rows)store.put(row);});
        persisted=true;
      }catch{}
      if(ui.closed)return;
      for(const row of rows){
        records.set(row.id,row);
        if(persisted)session.delete(row.id);else session.add(row.id);
      }
    }
    async function remove(id){
      if(db)await transact('readwrite',store=>store.delete(id));
      records.delete(id);session.delete(id);
    }
    return {records,initialized,put,remove,warn:()=>!db?'　本机存储不可用，改动仅在本次窗口保留。':session.size?'　有 '+session.size+' 项受存储限制，仅在本次窗口可用。':''};
  }

  // Parse only data, with no HTML document, network loader or DTD processing.
  const entities={lt:'<',gt:'>',amp:'&',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',hellip:'…',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',bull:'•',trade:'™',copy:'©',reg:'®',euro:'€',pound:'£',yen:'¥',laquo:'«',raquo:'»',middot:'·',times:'×',divide:'÷'};
  'Agrave Aacute Acirc Atilde Auml Aring AElig Ccedil Egrave Eacute Ecirc Euml Igrave Iacute Icirc Iuml ETH Ntilde Ograve Oacute Ocirc Otilde Ouml times Oslash Ugrave Uacute Ucirc Uuml Yacute THORN szlig agrave aacute acirc atilde auml aring aelig ccedil egrave eacute ecirc euml igrave iacute icirc iuml eth ntilde ograve oacute ocirc otilde ouml divide oslash ugrave uacute ucirc uuml yacute thorn yuml'.split(' ').forEach((key,i)=>entities[key]=String.fromCodePoint(i+192));
  function unescapeText(value){
    return String(value||'').replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[a-z][a-z0-9]{1,15});/gi,(raw,name)=>{
      if(name[0]!=='#')return Object.hasOwn(entities,name)?entities[name]:raw;
      const n=name[1].toLowerCase()==='x'?parseInt(name.slice(2),16):+name.slice(1);
      return n>0&&n<=0x10ffff&&!(n>=0xd800&&n<=0xdfff)?String.fromCodePoint(n):'�';
    });
  }
  function textOnly(text){
    return unescapeText(String(text||'').slice(0,80000)
      .replace(/<\s*(?:br|\/p|\/div|\/li)\b[^<>]{0,512}>/gi,'\n').replace(/<\/?[a-z][^<>]{0,2048}>/gi,''))
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'').replace(/[ \t]+/g,' ').replace(/[\r\n]{3,}/g,'\n\n').trim();
  }
  function xmlDocument(source){
    if(!source||source.length>4*1024*1024)throw Error('订阅文件为空或内容过长。');
    const fail=()=>{throw Error('不是有效的 RSS、Atom 或 OPML 文档。');};
    const root={name:'',children:[],text:''},stack=[root];
    const attr=/\s+([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
    let i=0,total=0;
    while(i<source.length){
      const parent=stack.at(-1);
      if(source[i]!=='<'){
        let end=source.indexOf('<',i);if(end<0)end=source.length;
        const chunk=source.slice(i,end);
        if(parent===root&&chunk.trim())fail();
        if(parent!==root)parent.parts.push(unescapeText(chunk));i=end;continue;
      }
      const special=source.startsWith('<!--',i)?'-->':source.startsWith('<![CDATA[',i)?']]>':source.startsWith('<?',i)?'?>':'';
      if(special){
        const end=source.indexOf(special,i+2);if(end<0)fail();
        if(special===']]>'){
          if(parent===root)fail();
          parent.parts.push(source.slice(i+9,end));
        }
        i=end+special.length;continue;
      }
      if(source[i+1]==='!')throw Error('不接受含 DTD 或实体声明的订阅文件。');
      let end=i+1,quote='';
      for(;end<source.length&&end-i<32768;end++){
        const c=source[end];
        if(quote){if(c===quote)quote='';}
        else if(c==='"'||c==="'")quote=c;
        else if(c==='>')break;
      }
      if(source[end]!=='>')fail();
      const raw=source.slice(i+1,end).trim();i=end+1;
      if(raw[0]==='/'){
        if(stack.length===1||raw.slice(1).trim().toLowerCase()!==parent.name)fail();
        stack.pop();continue;
      }
      if(++total>50000||stack.length>40)throw Error('订阅文件包含过多嵌套或条目。');
      const name=/^[\w:.-]+/.exec(raw)?.[0];if(!name)fail();
      const node={name:name.toLowerCase(),attrs:Object.create(null),parts:[],children:[]};
      attr.lastIndex=name.length;
      while(attr.lastIndex<raw.length){
        const index=attr.lastIndex,m=attr.exec(raw);
        if(!m){if(!/^\s*\/?$/.test(raw.slice(index)))fail();break;}
        node.attrs[m[1].toLowerCase()]=unescapeText(m[2]??m[3]);
      }
      parent.children.push(node);
      if(parent!==root)parent.parts.push(node);
      if(!raw.endsWith('/'))stack.push(node);
    }
    if(stack.length!==1||root.children.length!==1)fail();
    return root.children[0];
  }
  const isTag=(n,name)=>n.name===name||n.name==='atom:'+name;
  const kids=(n,name)=>n.children.filter(v=>isTag(v,name));
  const flat=n=>n.parts.map(p=>typeof p==='string'?p:
    (['br','p','li','div'].includes(p.name)?'\n':'')+flat(p)).join('');
  function field(n,...keys){
    for(const key of keys){
      const child=n.children.find(c=>isTag(c,key));
      if(child){const value=textOnly(flat(child));if(value)return value;}
    }
    return '';
  }
  function parseFeed(source,fallback='本机订阅'){
    const root=xmlDocument(source),rows=[];
    if(root.name==='opml'){
      const walk=node=>{
        if(node.name==='outline'){
          const a=node.attrs,url=address(a.xmlurl);
          if(url){
            const name=cleanTitle(a.title||a.text)||new URL(url).hostname;
            rows.push({kind:'subscription',source:name,title:name,key:url,url,site:address(a.htmlurl),body:'OPML 中的订阅地址。导入该来源的 RSS 或 Atom 文件以查看内容。'});
          }
        }
        for(const child of node.children)walk(child);
      };
      walk(root);
    }else{
      const channel=isTag(root,'feed')?root:kids(root,'channel')[0];
      if(!channel)throw Error('未找到 RSS 或 Atom 频道。');
      const name=cleanTitle(field(channel,'title')||fallback);
      const site=address(kids(channel,'link').find(v=>v.attrs.rel==='alternate')?.attrs.href||channel.attrs['xml:base']||field(channel,'link'));
      const items=root.name==='rdf:rdf'?kids(root,'item'):channel.children.filter(n=>isTag(n,'entry')||isTag(n,'item'));
      for(const item of items.slice(0,1000)){
        const links=kids(item,'link');
        const base=address(item.attrs['xml:base'],site)||site;
        const guid=field(item,'id','guid'),title=cleanTitle(field(item,'title')||'无标题');
        const url=address(links.find(v=>!v.attrs.rel||v.attrs.rel==='alternate')?.attrs.href||field(item,'link')||address(guid),base);
        const media=kids(item,'enclosure')[0]||links.find(v=>v.attrs.rel==='enclosure')||kids(item,'media:content')[0];
        const audio=address(media?.attrs.url||media?.attrs.href,base);
        const date=Date.parse(field(item,'pubdate','published','updated','dc:date'))||0;
        const body=field(item,'content:encoded','content','description','summary','itunes:summary').slice(0,50000);
        const duration=cleanTitle(field(item,'itunes:duration'));
        rows.push({kind:'item',source:name,title,key:(guid||url||audio||title+date).slice(0,4096),date,body,url,audio,duration});
      }
    }
    if(!rows.length)throw Error('文件中没有可用的条目。');
    return rows.slice(0,1000);
  }

  function playback(ui,media,id,next){
    let current=null,url='',start=0,stamp=0,rate=Number(read(id+'.rate',1))||1;
    const {events:a,b}=ui;
    const progressKey=key=>'channel.'+id+'.progress.'+key;
    const history=key=>read(progressKey(key),null);
    const callback=()=>{if(current)next?.(current);};
    function record(ended=false){
      if(!current||!Number.isFinite(media.duration)||media.duration<=0||(!media.currentTime&&!ended))return;
      stamp=Date.now();
      save(progressKey(current.id),{played:stamp,time:ended?0:media.currentTime,length:media.duration,ended});
    }
    function stop(){
      if(current&&!media.ended)record();
      current=null;media.onloadedmetadata=null;media.pause();media.removeAttribute('src');media.load();
      if(url){URL.revokeObjectURL(url);url='';}
    }
    function speed(value){
      rate=clamp(value,.5,2);media.playbackRate=rate;b('speed').textContent=rate+'×';
    }
    speed(rate);
    a.speed=()=>{speed([.5,.75,1,1.25,1.5,1.75,2].find(r=>r>rate)||.5);save(id+'.rate',rate);};
    function seek(seconds){
      if(current&&Number.isFinite(media.duration))media.currentTime=clamp(media.currentTime+seconds,0,media.duration);
    }
    a.forward=()=>seek(30);a.back=()=>seek(-15);
    media.ontimeupdate=()=>{if(!media.paused&&Date.now()-stamp>4000)record();};
    media.onpause=()=>{if(!media.ended)record();};
    media.onended=()=>{record(true);callback();};
    media.onerror=()=>{if(current)ui.info('WebView2 无法解码这个媒体文件，请选择兼容的格式。');};
    function play(item){
      if(!item?.file||ui.closed)return;
      stop();current=item;
      const previous=history(item.id);
      start=previous&&!previous.ended?Math.max(0,+previous.time||0):0;
      url=URL.createObjectURL(item.file);
      media.onloadedmetadata=()=>{
        if(current!==item)return;
        if(start&&start<media.duration-1)media.currentTime=start;
        speed(rate);
      };
      media.src=url;
      const promise=media.play();
      promise?.catch(e=>{
        if(!ui.closed&&current===item&&e.name!=='AbortError')ui.info(e.name==='NotAllowedError'?'请点按媒体控件上的播放。':'无法播放，请检查文件及编码兼容性。');
      });
    }
    ui.cleanup.push(stop);
    return {play,stop,history,get current(){return current;}};
  }
  const transport=()=>action('back','−15 秒')+action('speed','1×','title="切换播放速度"')+action('forward','+30 秒');
  const audioTypes='.mp3,.m4a,.aac,.wav,.ogg,.opus,.flac,.webm';
  const videoTypes='.mp4,.m4v,.mov,.webm,.mkv,.ogv,.avi,.mpg,.mpeg,.m2v,.ts,.vob';
  const accepts=(name,types)=>types.split(',').some(t=>name.toLowerCase().endsWith(t));
  const fileKey=f=>JSON.stringify([f.name,f.lastModified,f.size]);
  const feedKey=r=>JSON.stringify([r.kind,r.source,r.key]);

  function feeds(root,podcast){
    const id=podcast?'podcasts':'news';
    const tools=action('all',podcast?'节目':'全部')+action('saved',podcast?'待播队列':'稍后阅读')+action('stars','收藏')+
      (podcast?action('offline','离线')+action('audio','导入音频…'):'')+action('feed','导入订阅…');
    const ui=windowUI(root,id,tools,
      '<input type="file" hidden class="cn-feeds"><input type="file" hidden class="cn-audio">'+
      '<aside><div class="cn-filter"><input type="search" aria-label="搜索" placeholder="搜索标题或来源"><select aria-label="订阅来源"></select></div><div class="cn-index"></div></aside>'+
      '<section class="cn-story"><article></article>'+
      (podcast?'<div class="cn-player" hidden><div><strong></strong><div>'+transport()+action('skip','下一集')+'</div></div><audio controls preload="metadata"></audio></div>':'')+'</section>');
    const {q,events:a,info}=ui,db=library(ui,id),items=db.records,article=q('article'),index=q('.cn-index'),search=q('[type=search]'),source=q('select');
    let shown=[],selected='',mode='all',attaching='',busy=false;
    const queue=list(read(id+'.queue',[])),stars=new Set(list(read(id+'.stars',[]))),seen=new Set(list(read(id+'.seen',[])));
    const current=()=>items.get(selected);
    const player=podcast?playback(ui,q('audio'),id,item=>advance(item,true)):null;
    function consume(key){
      const pos=queue.indexOf(key);if(pos!==-1){queue.splice(pos,1);save(id+'.queue',queue);}
    }
    function advance(item,ended){
      if(!item)return;
      const at=queue.indexOf(item.id);
      if(ended)consume(item.id);
      const next=queue.slice(Math.max(0,at+(ended?0:1))).map(i=>items.get(i)).find(v=>v?.file&&v.id!==item.id);
      if(next){selected=next.id;play(next);}
      else info('队列中没有下一集可离线播放的音频。');
      filter();
    }
    function play(row){
      if(!row?.file)return;
      q('.cn-player').hidden=false;
      q('.cn-player strong').textContent=row.title;
      info('正在打开本机音频　'+row.file.name+db.warn());player.play(row);
    }
    function renderStory(){
      const row=current();
      if(!row){
        article.innerHTML=items.size?blank(id,'没有符合条件的内容','更换分类或搜索条件试试。'):
          blank(id,podcast?'你的播客资料库':'你的新闻订阅',podcast?'导入本地 RSS、Atom 或 OPML。添加离线音频后，即可在这里收听、调速和排队。':'导入本地 RSS、Atom 或 OPML，阅读文章、收藏内容并整理稍后阅读列表。','feed','选取订阅文件…');
        return;
      }
      const sub=row.kind==='subscription',saved=queue.includes(row.id),star=stars.has(row.id);
      const progress=player?.history(row.id);
      const buttons=[action('star',icon('star',16)+(star?'已收藏':'收藏'),'aria-pressed="'+star+'"')];
      if(!sub)buttons.push(action('later',saved?(podcast?'移出队列':'移出稍后阅读'):(podcast?'加入队列':'稍后阅读'),'aria-pressed="'+saved+'"'));
      if(podcast&&!sub){
        if(row.file)buttons.push(action('play',progress?.time?'继续播放':'播放','class="cn-primary"'));
        buttons.push(action('attach',row.file?'更换音频…':'关联本机音频…'));
        if(saved)buttons.push(action('up','提前','title="在队列中上移一位"'));
        if(row.audio)buttons.push(action('remote','在 Safari 中打开音频'));
      }
      if(row.url)buttons.push(action('web',sub?'在 Safari 中打开订阅':'在 Safari 中阅读原文'));
      if(row.site)buttons.push(action('site','访问主页'));
      const meta=[row.source,dateText(row.date),row.duration,progress?.ended?'已听完':progress?.time?'已播放 '+timeText(progress.time):'',row.file?bytes(row.file.size):''].filter(Boolean).join('　');
      article.innerHTML='<small>'+esc(meta)+'</small><h1>'+esc(row.title)+'</h1><nav>'+buttons.join('')+'</nav>'+
        '<div class="cn-prose">'+esc(row.body||(!podcast?'此条目没有正文，可访问文章来源。':''))+'</div>'+
        (row.file?'<p>'+esc(row.file.name)+'</p>':'')+
        (sub?'<p>'+esc(row.url)+'</p>':'')+
        '<div class="cn-end">'+action('remove','从资料库移除')+'</div>';
      article.scrollTop=0;
    }
    function filter(){
      const term=search.value.trim().toLowerCase(),chosen=source.value;
      const all=mode==='saved'?queue.map(k=>items.get(k)).filter(Boolean):[...items.values()].sort((a,b)=>(b.date||b.added)-(a.date||a.added));
      shown=all.filter(r=>(!chosen||chosen===r.source)&&(mode!=='stars'||stars.has(r.id))&&(mode!=='offline'||r.file)&&
        (!term||(r.title+' '+r.source+' '+r.body).toLowerCase().includes(term)));
      if(!shown.some(r=>r.id===selected))selected=shown[0]?.id||'';
      toggle(ui,podcast?['all','saved','stars','offline']:['all','saved','stars'],mode);
      index.innerHTML=shown.map((r,i)=>{
        const kind=r.kind==='subscription'?'订阅地址':r.file?'离线音频':dateText(r.date);
        return action('select','<small>'+esc(r.source)+'</small><bdi>'+esc(r.title)+'</bdi><span>'+
          (stars.has(r.id)?icon('star',12):'')+esc(kind)+'</span>',
          'data-i="'+i+'" aria-pressed="'+(selected===r.id)+'" class="'+(seen.has(r.id)?'seen':'')+'"');
      }).join('')||'<p>暂无内容</p>';
      renderStory();
    }
    function update(reset=false){
      const last=reset?'':source.value;
      const names=[...new Set([...items.values()].map(item=>item.source))].sort();
      source.innerHTML='<option value="">全部来源</option>'+names.map(name=>'<option value="'+esc(name)+'">'+esc(name)+'</option>').join('');
      source.value=names.includes(last)?last:'';
      if(reset){search.value='';mode='all';}
      filter();
    }
    function status(){info(items.size+' 项　仅在本机保存，重新导入订阅文件可更新内容。'+db.warn());}
    for(const key of ['all','saved','stars','offline'])a[key]=()=>{mode=key;filter();};
    search.oninput=filter;source.onchange=filter;
    a.select=el=>{
      const row=shown[+el.dataset.i];if(!row)return;
      selected=row.id;seen.add(selected);save(id+'.seen',[...seen]);filter();
    };
    a.star=()=>{
      if(!current())return;
      if(stars.has(selected))stars.delete(selected);else stars.add(selected);
      save(id+'.stars',[...stars]);filter();
    };
    a.later=()=>{
      if(!current())return;
      if(queue.includes(selected))consume(selected);else{queue.push(selected);save(id+'.queue',queue);}
      filter();
    };
    a.up=()=>{const i=queue.indexOf(selected);if(i>0){queue.splice(i,1);queue.splice(i-1,0,selected);save(id+'.queue',queue);filter();}};
    a.web=()=>browse(current()?.url);a.site=()=>browse(current()?.site);a.remote=()=>browse(current()?.audio);
    a.play=()=>play(current());a.skip=()=>advance(player.current,false);
    const remove=confirmRemove(ui,async key=>{
      if(player?.current?.id===key){player.stop();q('.cn-player').hidden=true;}
      await db.remove(key);consume(key);stars.delete(key);seen.delete(key);
      save(id+'.stars',[...stars]);save(id+'.seen',[...seen]);update();status();
    });
    a.remove=()=>remove(selected);
    async function importFiles(files,isAudio){
      if(busy)return;
      busy=true;info('正在导入本机文件…');
      try{
        await db.initialized;if(ui.closed)return;
        const original=attaching;attaching='';
        const existing=new Map([...items.values()].map(r=>[feedKey(r),r])),rows=new Map();
        const errors=[];
        for(const file of files.slice(0,80)){
          try{
            let added;
            if(isAudio){
              if(!file.size||!accepts(file.name,audioTypes))throw Error('不支持这种音频文件。');
              const prior=items.get(original);
              added=[prior?{...prior,file}:{kind:'local',key:fileKey(file),title:stem(file.name),body:'',source:'本机音频',date:Date.now(),file}];
            }else added=parseFeed(await localText(file),stem(file.name));
            if(ui.closed)return;
            for(const item of added){
              const key=feedKey(item),prior=existing.get(key);
              if(!prior&&existing.size>=3000)throw Error('单个资料库最多保存 3,000 项。');
              const row={...prior,...item,id:prior?.id||crypto.randomUUID(),added:prior?.added||Date.now()};
              rows.set(row.id,row);existing.set(key,row);
            }
          }catch(e){errors.push(readableError(e));}
        }
        await db.put([...rows.values()]);if(ui.closed)return;
        if(rows.size){selected=rows.keys().next().value;update(true);}
        info('导入或更新 '+rows.size+' 项。'+(files.length>80?'每次处理前 80 个文件。':'')+(errors[0]||'')+db.warn());
      }finally{busy=false;}
    }
    const chooseFeed=picker(ui,'.cn-feeds','.xml,.opml,.rss,.atom',true,files=>importFiles(files,false));
    a.feed=()=>{attaching='';chooseFeed();};
    if(podcast){
      const chooseAudio=picker(ui,'.cn-audio',audioTypes,true,files=>importFiles(files,true));
      a.audio=()=>{attaching='';q('.cn-audio').multiple=true;chooseAudio();};
      a.attach=()=>{attaching=selected;q('.cn-audio').multiple=false;chooseAudio();};
    }
    info('正在读取资料库…');
    db.initialized.then(()=>{if(!ui.closed){update();status();}});
  }

  function csvRows(source){
    const first=source.split(/\r?\n/,1)[0],sep=['\t',';',',','，'].find(v=>first.includes(v))||',';
    const rows=[];let field='',row=[],quoted=false;
    for(let i=0;i<source.length;i++){
      const c=source[i];
      if(c==='"'){
        if(quoted&&source[i+1]==='"'){field+='"';i++;}
        else quoted=!quoted;
      }else if(!quoted&&(c===sep||c==='\n'||c==='\r')){
        row.push(field.trim());field='';
        if(c!==sep){
          if(row.some(Boolean))rows.push(row);
          row=[];if(c==='\r'&&source[i+1]==='\n')i++;
        }
      }else field+=c;
      if(rows.length>50000||row.length>150||field.length>50000)throw Error('CSV 数据量过大。');
    }
    if(quoted)throw Error('CSV 引号不匹配。');
    row.push(field.trim());if(row.some(Boolean))rows.push(row);
    return rows;
  }
  function marketDay(value){
    const parts=/^(\d{4})[-/.年]?(\d{1,2})[-/.月]?(\d{1,2})日?(?:[\sT].*)?$/.exec(String(value||'').trim());
    if(!parts)return '';
    const [y,m,d]=parts.slice(1).map(Number),date=new Date(Date.UTC(y,m-1,d));
    if(date.getUTCFullYear()!==y||date.getUTCMonth()!==m-1||date.getUTCDate()!==d)return '';
    return date.toISOString().slice(0,10);
  }
  function amount(raw){
    const value=String(raw??'').trim().replace(/^[¥￥$]/,'');
    if(!/^[+-]?(?:\d+(?:\.\d+)?|\d{1,3}(?:,\d{3})+(?:\.\d+)?|\.\d+)$/.test(value))return null;
    const n=Number(value.replaceAll(',',''));
    return Number.isFinite(n)&&Math.abs(n)<1e16?n:null;
  }
  const symbolName=s=>cleanTitle(s).toUpperCase().slice(0,36);
  function parsePrices(text,defaultSymbol){
    const [fields,...rows]=csvRows(text);
    const headers=(fields||[]).map(k=>k.toLowerCase().replace(/[\s_-]+/g,''));
    const col=(...keys)=>headers.findIndex(h=>keys.includes(h));
    const date=col('date','time','tradedate','datetime','交易日期','时间','日期');
    const close=col('close','last','price','收盘','收盘价','最新价','价格');
    const open=col('open','开盘','开盘价'),high=col('high','最高','最高价'),low=col('low','最低','最低价');
    const volume=col('volume','vol','成交量','成交量(股)','成交量(手)');
    const symbol=col('ticker','symbol','code','代码','股票代码','证券代码');
    if(date<0||close<0)throw Error('行情表必须包含日期和收盘价列，如 Date,Open,High,Low,Close,Volume。');
    const groups=new Map();let skipped=0;
    for(const row of rows){
      const name=symbolName(row[symbol]||defaultSymbol),day=marketDay(row[date]),c=amount(row[close]);
      if(!name||!day||c===null||c<0){skipped++;continue;}
      const o=amount(row[open]),h=amount(row[high]),l=amount(row[low]),v=amount(row[volume]);
      const full=o!==null&&h!==null&&l!==null&&l>=0&&l<=Math.min(o,c)&&h>=Math.max(o,c);
      const item={day,c,o:full?o:null,h:full?h:null,l:full?l:null,v:v>=0?v:null};
      if(!groups.has(name))groups.set(name,new Map());
      groups.get(name).set(day,item);
    }
    if(!groups.size)throw Error('没有有效行情，请检查日期和数字格式。');
    return {groups,skipped};
  }
  const price=n=>Number.isFinite(n)?n.toLocaleString('zh-CN',{maximumFractionDigits:6}):'—';
  const signed=n=>(n>0?'+':'')+price(n);
  function chartSVG(rows,candles){
    if(!rows.length)return '';
    const min=Math.min(...rows.map(r=>candles?r.l:r.c)),max=Math.max(...rows.map(r=>candles?r.h:r.c));
    const span=max-min||Math.max(Math.abs(min)*.04,1),bottom=min-(max===min ? .5 : .05)*span,top=max+(max===min ? .5 : .05)*span;
    const volume=Math.max(0,...rows.map(r=>r.v||0)),step=570/rows.length,width=Math.max(.65,Math.min(14,step*.68));
    const x=i=>+(step*(.5+i)).toFixed(2),y=n=>+(14+(top-n)/(top-bottom)*203).toFixed(2);
    const color=(row,i)=>row.c>=(candles?row.o:(rows[i-1]?.c??row.c))?'#ef5158':'#18aa79';
    const line=rows.map((r,i)=>(i?'L':'M')+x(i)+' '+y(r.c)).join('');
    const grid=Array.from({length:5},(_,i)=>{
      const n=top-i*(top-bottom)/4;
      return '<path d="M0 '+y(n)+'H570"/><text x="579" y="'+(y(n)+4)+'">'+Number(n.toPrecision(5))+'</text>';
    }).join('');
    return '<svg viewBox="0 0 658 300" role="img" aria-label="本机导入的历史行情"><g class="cn-grid">'+grid+'</g>'+
      rows.map((r,i)=>{
        const shade=color(r,i),left=x(i)-width/2;
        const bar=volume&&r.v?'<rect x="'+left+'" y="'+(268-r.v*40/volume)+'" width="'+width+'" height="'+(r.v*40/volume)+'" opacity=".32"/>':'';
        const mark=candles?'<path stroke="'+shade+'" d="M'+x(i)+' '+y(r.h)+'V'+y(r.l)+'"/><rect x="'+left+'" y="'+y(Math.max(r.o,r.c))+'" width="'+width+'" height="'+Math.max(1,Math.abs(y(r.o)-y(r.c)))+'"/>':'';
        return '<g fill="'+shade+'">'+bar+mark+'</g>';
      }).join('')+(candles?'':'<path d="'+line+'V217H'+x(0)+'Z" fill="#3282fe1c"/><path d="'+line+'" stroke="#3282fe" stroke-width="2.5" stroke-linejoin="round" fill="none"/><circle cx="'+x(rows.length-1)+'" cy="'+y(rows.at(-1).c)+'" r="3" fill="#3282fe"/>')+
      '<text x="0" y="291">'+esc(rows[0].day)+'</text><text x="570" text-anchor="end" y="291">'+esc(rows.at(-1).day)+'</text>'+
      '<path class="cn-cross" d="M0 10V268" hidden stroke="currentColor" stroke-opacity=".5" stroke-dasharray="4 4"/></svg>';
  }
  function stocks(root){
    const ui=windowUI(root,'stocks',action('all','自选')+action('held','持仓')+action('import','导入行情 CSV…'),
      '<input class="cn-csv" type="file" hidden><aside><div class="cn-filter"><input type="search" aria-label="股票代码" placeholder="输入代码，回车添加" maxlength="36">'+action('add',icon('plus',15),'title="加入自选"')+'</div><div class="cn-index"></div></aside>'+
      '<article class="cn-market"></article>');
    const {q,events:a,info}=ui,db=library(ui,'stocks'),all=db.records,input=q('[type=search]'),market=q('.cn-market');
    let shown=[],rows=[],selected='',held=false,range=60,candles=true,busy=false;
    const current=()=>all.get(selected);
    function summary(row){
      const last=row.prices.at(-1)?.c,prev=row.prices.at(-2)?.c;
      return {last,change:prev?100*(last/prev-1):null};
    }
    function detail(i){
      const p=rows[i];if(!p)return;
      q('.cn-values').textContent=p.day+'　开 '+price(p.o)+'　高 '+price(p.h)+'　低 '+price(p.l)+'　收 '+price(p.c)+'　量 '+price(p.v);
    }
    function renderChart(){
      const item=current();if(!item)return;
      const {last,change}=summary(item);
      rows=item.prices.slice(-range);
      const supported=rows.length&&rows.every(r=>r.o!==null),bars=!!(candles&&supported);
      const qty=item.qty,cost=item.cost,held=qty>0;
      market.innerHTML='<div class="cn-market-title"><h1>'+esc(item.id)+'</h1><small>本机行情 · '+(item.prices.at(-1)?.day||'待导入')+'</small></div>'+
        '<div class="cn-price"><strong>'+price(last)+'</strong><span class="'+(change<0?'down':'up')+'">'+(change===null?'':signed(+change.toFixed(2))+'%')+'</span></div>'+
        '<nav>'+[[20,'20 日'],[60,'60 日'],[120,'120 日'],[250,'250 日']].map(([n,name])=>action('range',name,'data-n="'+n+'" aria-pressed="'+(range===n)+'"')).join('')+
        '<i></i>'+action('line','折线','aria-pressed="'+!bars+'"')+action('bars','蜡烛','aria-pressed="'+bars+'" '+(supported?'':'disabled title="须有完整开高低收"'))+'</nav>'+
        '<div class="cn-chart">'+(rows.length?chartSVG(rows,bars):'<p>导入该代码的行情数据以查看图表。</p>')+'</div><p class="cn-values"></p>'+
        '<section class="cn-hold"><strong>持仓记录</strong><label>数量<input class="cn-qty" inputmode="decimal" value="'+(qty||0)+'"></label><label>平均成本<input class="cn-cost" inputmode="decimal" value="'+(cost||0)+'"></label>'+action('position','保存')+
        '<p>'+(held?'持仓成本 '+price(qty*cost)+'　按末次收盘估值 '+price(qty*last)+'　浮动盈亏 '+signed(qty*(last-cost)):'输入持仓数量及单位成本，数量设为 0 可清空。')+'</p></section>'+
        '<div class="cn-end">'+action('remove','从自选移除')+'</div>';
      if(!rows.length)return;
      const chart=q('.cn-chart svg'),cross=q('.cn-cross');
      chart.onpointermove=e=>{
        const rect=chart.getBoundingClientRect();
        const i=clamp(Math.floor((e.clientX-rect.left)/rect.width*658/570*rows.length),0,rows.length-1);
        cross.removeAttribute('hidden');cross.setAttribute('transform','translate('+((i+.5)*570/rows.length)+' 0)');detail(i);
      };
      chart.onpointerleave=()=>{cross.setAttribute('hidden','');detail(rows.length-1);};
      detail(rows.length-1);
    }
    function update(){
      toggle(ui,['all','held'],held?'held':'all');
      const term=symbolName(input.value);
      shown=[...all.values()].filter(item=>(!held||item.qty>0)&&item.id.includes(term)).sort((a,b)=>a.id.localeCompare(b.id));
      if(!shown.some(r=>r.id===selected))selected=shown[0]?.id||'';
      q('.cn-index').innerHTML=shown.map((r,i)=>{
        const {last,change}=summary(r);
        return action('select','<bdi>'+esc(r.id)+'</bdi><span>'+price(last)+'</span><small>'+esc(r.prices.at(-1)?.day||'无行情')+'</small><small class="'+(change<0?'down':'up')+'">'+(change===null?'':signed(+change.toFixed(2))+'%')+'</small>',
          'data-i="'+i+'" aria-pressed="'+(r.id===selected)+'"');
      }).join('')||'<p>暂无匹配代码</p>';
      if(!selected){
        market.innerHTML=blank('stocks',held?'暂无持仓':'自选股与持仓','仅显示本机导入的数据。CSV 至少需要日期和收盘价，含开盘、最高及最低价时支持蜡烛图。未指定代码时使用左侧输入值或文件名。','import','导入行情 CSV…');return;
      }
      renderChart();
    }
    const empty=id=>({id,qty:0,cost:0,prices:[]});
    const note=()=>info('离线行情　仅展示导入的交易日，不提供实时数据。'+db.warn());
    a.all=()=>{held=false;update();};a.held=()=>{held=true;update();};input.oninput=update;
    a.add=async()=>{
      await db.initialized;const id=symbolName(input.value);
      if(!id){input.focus();return;}
      if(!all.has(id))await db.put([empty(id)]);
      selected=id;input.value='';held=false;update();note();
    };
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)a.add();};
    a.select=el=>{selected=shown[+el.dataset.i]?.id;update();};
    a.bars=()=>{candles=true;renderChart();};a.line=()=>{candles=false;renderChart();};
    a.range=el=>{range=+el.dataset.n;renderChart();};
    a.position=async()=>{
      const item=current(),qty=amount(q('.cn-qty').value),cost=amount(q('.cn-cost').value);
      if(qty===null||cost===null||qty<0||cost<0)throw Error('数量及成本应为非负数。');
      await db.put([{...item,qty,cost}]);update();info('已记录持仓。'+db.warn());
    };
    const remove=confirmRemove(ui,async key=>{await db.remove(key);update();note();},'从自选移除');
    a.remove=()=>remove(selected);
    a.import=picker(ui,'.cn-csv','.csv,.tsv,.txt',false,async([file])=>{
      if(busy)return;
      busy=true;
      try{
        await db.initialized;
        const {groups,skipped}=parsePrices(await localText(file,8*1048576),input.value.trim()||stem(file.name));
        if(groups.size>500)throw Error('每次最多导入 500 个代码。');
        const changes=[];
        for(const [id,prices] of groups){
          const old=all.get(id)||empty(id),values=new Map(old.prices.map(r=>[r.day,r]));
          for(const [day,row] of prices)values.set(day,row);
          changes.push({...old,prices:[...values.values()].sort((a,b)=>a.day.localeCompare(b.day))});
        }
        await db.put(changes);if(ui.closed)return;
        selected=changes[0].id;input.value='';held=false;update();
        info('已更新 '+changes.length+' 个代码的离线行情，跳过 '+skipped+' 行。'+db.warn());
      }finally{busy=false;}
    });
    db.initialized.then(()=>{if(!ui.closed){update();note();}});
  }

  function episodeName(filename){
    const title=stem(filename);
    const match=/^(.*?)[\s._–-]*(?:s(\d{1,3})[ ._-]*e(\d{1,4})|(?:第\s*(\d{1,3})\s*季[ ._-]*)?第\s*(\d{1,4})\s*[集话])(?:[ ._-]*(.*))?$/i.exec(title);
    if(!match||!match[1])return {title,series:'',season:0,episode:0};
    return {title,series:match[1],season:+(match[2]||match[4]||1),episode:+(match[3]||match[5])};
  }
  function subtitleTime(value){
    const m=/^(?:(\d{1,3}):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/.exec(value);
    if(!m||+m[2]>=60||+m[3]>=60)return NaN;
    return +(m[1]||0)*3600+(+m[2])*60+(+m[3])+Number('0.'+m[4]);
  }
  function subtitles(raw){
    const blocks=raw.replace(/\r\n?/g,'\n').split(/\n[ \t]*\n/);
    const out=[];
    for(const block of blocks){
      const parts=block.split('\n'),at=parts.findIndex(p=>p.includes('-->'));
      if(at<0||at>1)continue;
      const match=/^\s*(\S+)\s*-->\s*(\S+)/.exec(parts[at]);if(!match)continue;
      const start=subtitleTime(match[1]),end=subtitleTime(match[2]);
      if(!Number.isFinite(start)||!Number.isFinite(end)||start>=end)continue;
      const text=textOnly(parts.slice(at+1).join('\n')).slice(0,2000);
      if(text)out.push({start,end,text});
      if(out.length>25000)throw Error('字幕文件过长。');
    }
    if(!out.length)throw Error('没有读取到有效的 SRT 或 WebVTT 字幕。');
    return out;
  }
  function videoTools(ui,id,next){
    const {q,events:a,b,info}=ui,media=q('video'),player=playback(ui,media,id,next);
    const pip=!!(document.pictureInPictureEnabled&&media.requestPictureInPicture);
    b('pip').disabled=!pip;
    if(!pip)b('pip').title='当前 WebView2 未启用画中画';
    a.pip=async()=>{
      if(!media.videoWidth||!player.current)throw Error('请先打开可播放的视频文件。');
      if(document.pictureInPictureElement===media)await document.exitPictureInPicture();
      else await media.requestPictureInPicture();
    };
    let track=null;
    function clear(){
      if(!track)return;
      // Some engines expose null cues on disabled tracks.
      track.mode='hidden';
      for(const cue of Array.from(track.cues||[]))track.removeCue(cue);
      track.mode='disabled';
      b('toggle').hidden=true;
    }
    function load(cues){
      clear();if(!cues?.length)return;
      if(!window.VTTCue||!media.addTextTrack){info('此 WebView2 不支持本地字幕轨。');return;}
      if(!track)track=media.addTextTrack('subtitles','本机字幕','zh');
      track.mode='hidden';
      for(const cue of cues)track.addCue(new VTTCue(cue.start,cue.end,esc(cue.text)));
      track.mode='showing';b('toggle').hidden=false;b('toggle').textContent='关闭字幕';
    }
    a.toggle=()=>{
      if(!track)return;
      track.mode=track.mode==='showing'?'disabled':'showing';
      b('toggle').textContent=track.mode==='showing'?'关闭字幕':'显示字幕';
    };
    const choose=picker(ui,'.cn-caption','.vtt,.srt',false,async([file])=>{
      const item=player.current;if(!item)return;
      const cues=subtitles(await localText(file,4*1048576));
      if(ui.closed||item!==player.current)return;
      load(cues);if(!track)return;
      info('已载入 '+cues.length+' 条字幕，仅限本次播放。');
    });
    a.captions=()=>{if(!player.current)throw Error('请先打开影片。');choose();};
    function stop(){clear();player.stop();}
    function play(item){clear();player.play(item);q('.cn-film h2').textContent=item.title;}
    ui.cleanup.push(clear);
    return {play,stop,player};
  }
  const screen=(extra='')=>'<section class="cn-film" hidden><h2></h2><video controls playsinline preload="metadata"></video><nav>'+
    transport()+extra+action('captions','载入字幕…')+action('toggle','关闭字幕','hidden')+action('pip',icon('screen',15)+'画中画')+
    '</nav><input type="file" class="cn-caption" hidden></section>';
  function tv(root){
    const ui=windowUI(root,'tv',action('all','资料库')+action('series','剧集')+action('history','观看历史')+action('import','添加影片…'),
      '<input type="file" hidden class="cn-files"><section class="cn-library"><div class="cn-title"><h1></h1><input type="search" aria-label="搜索影片" placeholder="搜索影片"></div><div class="cn-gallery"></div></section>'+
      screen(action('next','下一集')) );
    const {q,b,events:a,info}=ui,db=library(ui,'tv'),items=db.records,gallery=q('.cn-gallery'),find=q('[type=search]');
    const video=videoTools(ui,'tv',()=>{info('播放结束。');});
    let mode='all',shown=[],pending=false;
    const seriesOrder=(a,b)=>a.series.localeCompare(b.series,'zh-CN')||a.season-b.season||a.episode-b.episode;
    const history=item=>video.player.history(item.id);
    function galleryPage(){
      toggle(ui,['all','series','history'],mode);
      q('h1').textContent={all:'影片资料库',series:'剧集',history:'观看历史'}[mode];
      const term=find.value.trim().toLowerCase();
      shown=[...items.values()].filter(item=>item.title.toLowerCase().includes(term)&&(mode!=='series'||item.series)&&(mode!=='history'||history(item)?.played));
      shown.sort(mode==='series'?seriesOrder:mode==='history'?(a,b)=>history(b).played-history(a).played:(a,b)=>b.added-a.added);
      let series='';
      gallery.innerHTML=shown.map((item,i)=>{
        const progress=history(item),played=progress?.ended?100:progress?.length?clamp(progress.time/progress.length*100,0,100):0;
        const label=item.series?'第 '+item.season+' 季 · 第 '+item.episode+' 集':bytes(item.file.size);
        const heading=mode==='series'&&series!==item.series?'<h3>'+esc(item.series)+'</h3>':'';
        series=item.series;
        return heading+'<div><button data-cn="open" data-i="'+i+'" title="'+esc(item.title)+'">'+
          '<div class="cn-cover" style="--hue:'+(item.title.charCodeAt(0)||0)%360+'"><span>'+esc(item.series||item.title)+'</span><i></i>'+
          (played?'<progress max="100" value="'+played+'"></progress>':'')+'</div><strong>'+esc(item.title)+'</strong><small>'+
          esc(label)+(progress?.ended?' · 已看完':played?' · '+timeText(progress.time):'')+'</small></button>'+
          action('remove','移除','data-i="'+i+'" title="从资料库移除"')+'</div>';
      }).join('')||blank('tv',items.size?'这里还没有影片':'添加本机影片','导入本地文件，按片名中的 S01E02 或“第 2 集”归类。实际可播放格式取决于系统解码器。','import','选取影片…');
    }
    function back(key){
      video.stop();q('.cn-film').hidden=true;q('.cn-library').hidden=false;
      mode=key;galleryPage();info(items.size+' 部本机影片　导入会在应用资料库保存副本。'+db.warn());
    }
    function next(item){
      if(!item?.series)return;
      const episodes=[...items.values()].filter(r=>r.series===item.series).sort(seriesOrder);
      return episodes[episodes.findIndex(v=>v.id===item.id)+1];
    }
    function show(item){
      if(!item)return;
      q('.cn-library').hidden=true;q('.cn-film').hidden=false;
      b('next').disabled=!next(item);video.play(item);
      info('本机影片　'+item.file.name+'　'+bytes(item.file.size)+db.warn());
    }
    for(const key of ['all','history','series'])a[key]=()=>back(key);
    a.open=el=>show(shown[+el.dataset.i]);a.next=()=>show(next(video.player.current));
    find.oninput=galleryPage;
    const remove=confirmRemove(ui,async key=>{await db.remove(key);galleryPage();info('已从资料库移除。');},'移除');
    a.remove=el=>remove(shown[+el.dataset.i]?.id);
    a.import=picker(ui,'.cn-files',videoTypes,true,async files=>{
      if(pending)return;
      pending=true;
      try{
        await db.initialized;if(ui.closed)return;
        let count=0;
        const known=new Set([...items.values()].map(item=>fileKey(item.file)));
        for(const [i,file] of files.entries()){
          if(ui.closed)return;
          if(!accepts(file.name,videoTypes)||!file.size||known.has(fileKey(file)))continue;
          info('正在导入第 '+(i+1)+' 部，共 '+files.length+' 部…');
          const item={id:crypto.randomUUID(),file,...episodeName(file.name),added:Date.now()};
          await db.put([item]);count++;known.add(fileKey(file));
        }
        if(ui.closed)return;
        find.value='';back('all');info('已添加 '+count+' 部影片，已跳过重复或不支持的文件。'+db.warn());
      }finally{pending=false;}
    });
    db.initialized.then(()=>{if(!ui.closed)back('all');});
  }
  function dvd(root){
    const ui=windowUI(root,'dvd',action('drives','光盘驱动器')+action('refresh',icon('refresh',15)+'刷新')+action('open','打开视频文件…'),
      '<input type="file" hidden class="cn-files"><section class="cn-drives"><div class="cn-disc">'+channelIcon('dvd')+
      '<h1>DVD 播放器</h1><p>可浏览 Windows 识别的光盘，并选择系统支持的本地视频文件。</p></div><div class="cn-results"></div>'+
      '<h3>此 WebView2 报告的解码支持</h3><div class="cn-codecs"></div><p>这里仅检测光驱入口与媒体类型。无法读取 DVD 菜单、解密受保护内容或保证 VOB、MPEG-2 能播放。</p></section>'+screen());
    const {q,b,info,events:a}=ui,media=q('video'),video=videoTools(ui,'dvd',()=>info('文件播放结束。'));
    const codecs=[['MP4 · H.264','video/mp4; codecs="avc1.42E01E"'],['WebM · VP9','video/webm; codecs="vp9"'],['MPEG-2','video/mpeg'],['VOB','video/dvd']];
    q('.cn-codecs').innerHTML=codecs.map(([title,mime])=>{
      const answer=media.canPlayType(mime);
      return '<div><span>'+title+'</span><b>'+({probably:'支持',maybe:'可能支持'}[answer]||'未报告支持')+'</b></div>';
    }).join('');
    let drives=[],serial=0;
    async function refresh(){
      const token=++serial;b('refresh').disabled=true;
      q('.cn-results').textContent='正在读取光驱信息…';
      try{
        const result=await rpc('utilities.disks');
        if(ui.closed||token!==serial)return;
        drives=list(result).filter(d=>d.kind==='光盘驱动器'&&/^[A-Z]:\\$/.test(d.path));
        q('.cn-results').innerHTML=drives.map((d,i)=>'<div><strong>'+esc(d.label||'光盘驱动器')+' ('+esc(d.path)+')</strong>'+
          action('finder','在访达中查看','data-i="'+i+'"')+'</div>').join('')||'<p>未检测到 Windows 分配了盘符的光驱。</p>';
      }catch(e){if(!ui.closed&&serial===token)q('.cn-results').textContent='读取光驱失败。'+readableError(e);}
      finally{if(!ui.closed&&serial===token)b('refresh').disabled=false;}
    }
    a.finder=el=>{const drive=drives[+el.dataset.i];if(drive)openApp('finder',drive.path);};
    a.drives=()=>{video.stop();q('.cn-film').hidden=true;q('.cn-drives').hidden=false;info('光驱列表不代表已插入可播放光盘。');};
    a.refresh=()=>{a.drives();return refresh();};
    a.open=picker(ui,'.cn-files',videoTypes,false,([file])=>{
      if(!file.size||!accepts(file.name,videoTypes))throw Error('请选择本机的视频文件。');
      q('.cn-drives').hidden=true;q('.cn-film').hidden=false;
      info('正在尝试打开 '+file.name);
      video.play({id:'local-'+fileKey(file),file,title:stem(file.name)});
    });
    media.onplaying=()=>{if(video.player.current)info('正在播放本机文件　'+video.player.current.file.name);};
    a.refresh();
  }

  let graphic=0;
  function channelIcon(id){
    const defs=[],prefix='channel-'+(++graphic)+'-';
    function paint(colors,type='linear'){
      const key=prefix+defs.length;
      const direction=type==='linear'?'x2="0%" y2="100%"':'cx="36%" cy="20%" r="80%"';
      const stops=colors.split(' ');
      defs.push('<'+type+'Gradient id="'+key+'" '+direction+'>'+stops.map((s,i)=>'<stop offset="'+i/(stops.length-1)+'" stop-color="#'+s+'"/>').join('')+'</'+type+'Gradient>');
      return 'url(#'+key+')';
    }
    const rect=(x,y,w,h,r,c)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+r+'" fill="'+c+'"/>';
    const path=(d,c)=>'<path d="'+d+'" fill="'+c+'"/>';
    const circle=(r,c)=>'<circle cx="50" cy="50" r="'+r+'" fill="'+c+'"/>';
    const plate=colors=>rect(5,6,90,90,21,paint(colors))+rect(6,7,88,87,20,paint(colors));
    let body;
    if(id==='news'){
      const red=paint('ff7b82 fa354a e9113a'),cherry=paint('e42d4a bc002d ad0841');
      body=plate('ffffff e8eaf0 d3d4d8')+rect(7,8,86,84,20,paint('ffffff fdfdfd f0f1f5'))+
        path('M21 23Q21 20 24 20H39L79 59V78Q79 80 77 80H62L21 40Z',cherry)+
        path('M21 23Q21 20 24 20H39V80H24Q21 80 21 77Z',red)+
        path('M61 20H76Q79 20 79 23V78L61 61Z',red)+
        path('M21 23L39 20L79 59V78L61 80L21 40Z',paint('fe96a5 ff405c f30c42'))+
        path('M21 40L39 58V65L21 46ZM61 41L79 59V53L61 35Z','#ad002945');
    }else if(id==='podcasts'){
      body=plate('fa8fff c03ee8 781fd5')+
        '<g fill="none" stroke="#fff9ff" stroke-width="4.3" stroke-linecap="round"><path d="M33 76A32 32 0 1 1 67 76"/><path d="M35 64A21.2 21.2 0 1 1 65 64"/></g>'+
        '<circle cx="50" cy="43" r="8" fill="#fffffe"/>'+
        path('M40 60Q40 54 50 54Q60 54 60 60L57 80Q56 85 50 85Q44 85 43 80Z',paint('ffffff f3e5ff'));
    }else if(id==='stocks'){
      const grid=Array.from({length:6},(_,i)=>'M'+(19+i*12)+' 15V86M13 '+(20+i*12)+'H87').join('');
      body=plate('454650 252630 101118')+'<path d="'+grid+'" stroke="#8f929d" stroke-width=".8" opacity=".37"/>'+
        path('M15 66L25 61L34 68L46 42L55 52L64 32L74 44L85 21V82H15Z','#2390ff45')+
        '<path d="M15 66L25 61L34 68L46 42L55 52L64 32L74 44L85 21" stroke="#f8fcff" stroke-width="3.1" fill="none" stroke-linecap="round" stroke-linejoin="round"/>'+
        rect(53.8,13,2.4,74,1,'#44baff')+'<circle cx="55" cy="52" r="6" fill="#1e96fc" stroke="white" stroke-width="2"/>';
    }else if(id==='tv'){
      body=plate('44454c 202127 050509')+rect(14,24,72,49,10,paint('575961 111219'))+
        rect(16,26,68,45,9,paint('445a9f 7643ad e85483 f99c6b'))+
        path('M16 57Q41 38 56 60Q67 70 84 47V62Q84 71 75 71H25Q16 71 16 62Z','#0b10447a')+
        path('M42 37Q42 35 45 36L64 47Q66 49 64 50L45 61Q42 62 42 59Z','#fff')+rect(34,78,32,2.4,1.2,'#9b9ba0');
    }else{
      const tones=['f6afff','a79cee','7af7fa','b6ebff','fff7bb','f9e1bc','ded7ef','e5fbff'];
      body=circle(46,'#7c7d82')+circle(45,paint('ffffff e4e7ed a5a8b1 f5f6ff','radial'));
      for(let i=0;i<32;i++)body+='<path d="M50 50L45.66 5.7L54.34 5.7Z" transform="rotate('+(i*11.25)+' 50 50)" fill="#'+tones[i%8]+'" opacity=".62"/>';
      body+='<g stroke="#64677a" opacity=".21" fill="none">'+[19,23,26,29,33,37,41,43].map(n=>'<circle cx="50" cy="50" r="'+n+'" stroke-width=".44"/>').join('')+'</g>'+
        circle(16,'#a4a4b9')+circle(15,paint('f6f7fc 9597a4'))+circle(10,'#f1f6fc')+circle(8,'#565c6a')+
        rect(45,64,49,24,7,paint('424752 181c23'))+'<text x="69.5" y="81" font-family="Segoe UI" text-anchor="middle" fill="#fff" font-weight="800" font-style="italic" font-size="15">DVD</text>';
    }
    return '<svg viewBox="0 0 100 100" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>'+defs.join('')+'</defs>'+body+'</svg>';
  }
  window.channelApps=Object.fromEntries([
    ['news','新闻',810,552,'News RSS Atom OPML 阅读 订阅 文章',root=>feeds(root,false)],
    ['podcasts','播客',835,585,'Podcasts 剧集 音频 节目 离线 队列',root=>feeds(root,true)],
    ['stocks','股市',849,600,'Stocks 股票 持仓 CSV 蜡烛 K 线',stocks],
    ['tv','视频',852,568,'TV 电影 影片 电视剧 字幕',tv],
    ['dvd','DVD 播放器',757,558,'DVD Player 光驱 光盘 视频',dvd],
  ].map(([id,name,width,height,keywords,mount])=>[id,{name,width,height,keywords,mount,icon:()=>channelIcon(id)}]));
  if(typeof module!=='undefined'&&module.exports){
    module.exports={address,decode,unescapeText,textOnly,xmlDocument,parseFeed,amount,marketDay,parsePrices,chartSVG,subtitles,episodeName,playback};
  }
})();
