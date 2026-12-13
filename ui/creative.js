'use strict';
// Definitions are lazy: registering an app never starts audio or requests a device.
(()=>{
  const imageTypes='.png,.jpg,.jpeg,.jfif,.webp,.bmp,.gif,.avif';
  const picture=/\.(png|jpe?g|jfif|webp|bmp|gif|avif)$/i;
  const videos='.mp4,.webm,.mov,.m4v,.ogv,.mkv';
  const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
  const pad2=n=>String(Math.floor(n)).padStart(2,'0');
  function duration(n){
    n=Number.isFinite(n)?Math.max(0,n):0;
    return (n>=3600?Math.floor(n/3600)+':':'')+pad2(n/60%60)+':'+pad2(n%60);
  }
  function clipBounds(length,start,end,movingEnd=false){
    const gap=Math.min(.1,length);
    return movingEnd?[start,clamp(end,start+gap,length)]:[clamp(start,0,end-gap),end];
  }
  const glyphs={
    play:'M6 4Q6 2 8 3L21 11Q23 12 21 13L8 21Q6 22 6 20Z',
    pause:'M5 4H10V20H5ZM14 4H19V20H14Z',
    stop:'M5 5H19V19H5Z',
    camera:'M3 7H7L9 4H15L17 7H21Q22 7 22 9V18Q22 20 20 20H4Q2 20 2 18V9Q2 7 3 7ZM16 13A4 4 0 1 1 8 13A4 4 0 1 1 16 13Z',
    folder:'M2 7V5Q2 4 3 4H9L12 7H21Q22 7 22 8V18Q22 20 20 20H4Q2 20 2 18ZM2 9H22',
    rotate:'M4 10Q5 4 12 4A8 8 0 1 1 5 16M3 4L4 10L10 9',
    minus:'M5 12H19',undo:'M9 5L3 11L9 17M3 11H15Q21 11 21 16V19',
    fit:'M8 4H4V8M16 4H20V8M8 20H4V16M16 20H20V16',
    bin:'M3 5H21M9 5V3H15V5M5 5L6 21H18L19 5M10 9V17M14 9V17',
    loop:'M19 6H7A5 5 0 0 0 3 14M15 2L19 6L15 10M5 18H17A5 5 0 0 0 21 10M9 14L5 18L9 22',
  };
  function glyph(id,size=18){
    const path=glyphs[id];
    if(!path)return icon(id,size);
    const paint=['play','pause','stop'].includes(id)?'fill="currentColor"':'stroke="currentColor" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round"';
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" ${paint}><path d="${path}"/></svg>`;
  }
  const btn=(key,label,symbol='',text=!symbol)=>`<button data-cr="${key}" aria-label="${label}" title="${label}">${symbol?glyph(symbol):''}${text?'<span>'+label+'</span>':''}</button>`;
  const stopTracks=stream=>stream?.getTracks().forEach(track=>track.stop());
  const releaseMedia=media=>{media.pause();media.srcObject=null;media.removeAttribute('src');media.load();};
  function permissionError(error,kind){
    const reason={
      NotAllowedError:'访问被拒绝，请检查 Windows 隐私设置和应用权限。',
      NotFoundError:'没有找到此设备。',
      NotReadableError:'设备可能正在被其他应用使用。',
      OverconstrainedError:'当前设备不支持所需的采集参数。',
      SecurityError:'当前宿主不允许访问此设备。',
    }[error.name]||error.message||String(error);
    return kind+'不可用。'+reason;
  }
  function frame(root,id,tools,content,hint=''){
    const shell=document.createElement('section');
    shell.className='cr-app cr-'+id;
    shell.innerHTML=`<header data-drag>${traffic()}<strong>${window.creativeApps[id].name}</strong><div class="cr-tools">${tools}</div></header>
      <main>${content}</main><footer role="status">${esc(hint)}</footer>`;
    root.replaceChildren(shell);
    const q=s=>shell.querySelector(s), b=key=>q('[data-cr="'+key+'"]');
    const actions=Object.create(null),urls=new Set(),cleanup=[];
    const state={
      shell,q,b,actions,cleanup,disposed:false,
      note(message,bad=false){if(!state.disposed){q('footer').classList.toggle('cr-error',bad);q('footer').textContent=String(message?.message||message);}},
      title(name){q('header strong').textContent=name;q('header strong').title=name;},
      busy(keys,on){for(const key of keys.split(' ')){const el=b(key);if(el)el.disabled=on;}},
      url(blob){const url=URL.createObjectURL(blob);urls.add(url);return url;},
      revoke(url){if(urls.delete(url))URL.revokeObjectURL(url);},
      input(accept,multiple,callback,folder=false){
        const el=document.createElement('input');
        el.type='file';el.accept=accept;el.hidden=true;el.multiple=multiple;
        if(folder)el.webkitdirectory=true;
        el.addEventListener('change',()=>{
          const files=Array.from(el.files);el.value='';
          if(files.length&&!state.disposed)run(()=>callback(multiple?files:files[0]));
        });
        shell.append(el);return ()=>el.click();
      },
      whileVisible(stop){
        const check=()=>{if(root.hidden||root.classList.contains('stage-away')||document.hidden)stop();};
        const observer=new MutationObserver(check);observer.observe(root,{attributes:true,attributeFilter:['class','hidden']});
        document.addEventListener('visibilitychange',check);
        cleanup.push(()=>{observer.disconnect();document.removeEventListener('visibilitychange',check);stop();});
      },
    };
    async function run(fn){
      try{await fn();}catch(e){if(e.name!=='AbortError')state.note(e,true);}
    }
    shell.addEventListener('click',e=>{
      const button=e.target.closest('button[data-cr]');
      if(!button||button.disabled||state.disposed)return;
      const fn=actions[button.dataset.cr];if(fn)run(()=>fn(button));
    });
    root.addEventListener('dispose',()=>{
      state.disposed=true;
      for(const finish of cleanup)try{finish();}catch{}
      for(const url of urls)URL.revokeObjectURL(url);
      urls.clear();
    },{once:true});
    return state;
  }
  function empty(id,heading,detail,action){
    return `<div class="cr-empty"><i>${creativeIcon(id)}</i><strong>${heading}</strong><span>${detail}</span>${action}</div>`;
  }
  function base64(blob){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);reader.onerror=()=>reject(reader.error);
      reader.readAsDataURL(blob);
    });
  }
  function asBlob({data,mime}){
    const bytes=Uint8Array.fromBase64?Uint8Array.fromBase64(data):Uint8Array.from(atob(data),c=>c.charCodeAt(0));
    return new Blob([bytes],{type:mime||'image/png'});
  }
  const png=canvas=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('无法生成图片。')),'image/png'));
  const stamp=()=>new Date().toISOString().replace(/[:.]/g,'-');
  async function saveAs(blob,name,app){
    if(!blob?.size)throw Error('没有可导出的数据。');
    const suggestedName=name.replace(/[\\/:*?"<>|\x00-\x1f]/g,'-');
    if(window.showSaveFilePicker){
      let handle;
      try{handle=await window.showSaveFilePicker({suggestedName});}
      catch(e){if(e.name==='AbortError')return;if(!['NotSupportedError','SecurityError'].includes(e.name))throw e;}
      if(handle){
        const out=await handle.createWritable();
        try{await out.write(blob);await out.close();}
        catch(e){await out.abort().catch(()=>{});throw e;}
        app.note('已存储“'+handle.name+'”');return;
      }
    }
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=suggestedName;
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
    app.note('已请求下载“'+suggestedName+'”。若没有出现存储提示，当前宿主可能不支持下载。');
  }
  function sourceName(file){return typeof file==='string'?file.split(/[\\/]/).pop():file.name;}
  function openInitial(root,initial,app,open){
    root.goto=arg=>{
      const src=arg?.file||arg?.path||arg;
      if(src instanceof File || (typeof src==='string'&&/^[a-z]:[\\/]/i.test(src)))
        Promise.resolve(open(src)).catch(e=>app.note(e,true));
    };
    if(initial)root.goto(initial);
  }

  function preview(root,initial){
    const app=frame(root,'preview',btn('open','打开','folder',true)+btn('less','缩小','minus')+btn('more','放大','plus')+
      btn('fit','适合窗口','fit')+btn('rotate','向右旋转','rotate')+btn('mark','标记','edit')+btn('export','导出 PNG','share'),
      `<div class="cr-preview-tools" hidden><label>画笔 <input type="color" value="#f2473f"></label><input aria-label="线宽" type="range" min="1" max="22" value="4">${btn('undo','撤销','undo',true)}${btn('clean','清除本页')}</div>
      <div class="cr-paper" hidden><canvas></canvas></div>
      <div class="cr-pages" hidden>${btn('prev','上一页','left')}<label>第 <input type="number" min="1" aria-label="页码"> 页，共 <span></span> 页</label>${btn('next','下一页','right')}</div>
      ${empty('preview','预览','打开本机图片或 PDF，标注后可将当前页导出为图片。',btn('open','选取文件…'))}`,
      '图片和 PDF 均在本机处理。标注不会写回原件。');
    const {q,b,actions:a}=app,stage=q('.cr-paper'),canvas=q('canvas'),ctx=canvas.getContext('2d');
    const nav=q('.cr-pages'),tools=q('.cr-preview-tools'),controls='less more fit rotate mark export';
    let doc,image,edit,index=0,pages=1,token=0,drawing=null,zoom=0,ratio=1,busy=false;
    app.busy(controls,true);
    function size(){
      if(!image)return;
      ratio=zoom || Math.max(.01,Math.min(1,(stage.clientWidth-36)/canvas.width,(stage.clientHeight-36)/canvas.height));
      canvas.style.width=canvas.width*ratio+'px';canvas.style.height=canvas.height*ratio+'px';
      app.note(image.naturalWidth+' × '+image.naturalHeight+' 像素　'+Math.round(100*ratio)+'%'+(edit.lines.length?'　标注仅保留在当前窗口':''));
    }
    const observer=new ResizeObserver(size);
    observer.observe(stage);app.cleanup.push(()=>{observer.disconnect();++token;});
    function render(){
      const w=image.naturalWidth,h=image.naturalHeight,s=Math.min(1,8192/w,8192/h,Math.sqrt(16e6/(w*h)));
      const width=Math.max(1,Math.round(w*s)),height=Math.max(1,Math.round(h*s));
      canvas.width=edit.turn%2?height:width;canvas.height=edit.turn%2?width:height;
      ctx.save();ctx.translate(canvas.width/2,canvas.height/2);ctx.rotate(edit.turn*Math.PI/2);
      ctx.drawImage(image,-width/2,-height/2,width,height);ctx.restore();
      for(const line of edit.lines){
        ctx.beginPath();ctx.strokeStyle=line.color;ctx.lineWidth=line.width;ctx.lineCap=ctx.lineJoin='round';
        for(const [x,y] of line.points)ctx.lineTo(x,y);
        ctx.stroke();
      }
      b('undo').disabled=b('clean').disabled=!edit.lines.length;
      size();
    }
    async function readPage(file,number){
      const epoch=++token;
      busy=true;app.busy(controls+' prev next',true);app.note('正在读取文件…');
      try{
        let blob=file.source,count=1;
        if(typeof blob==='string'||file.pdf){
          const result=typeof blob==='string'?await rpc('finder.preview',{path:blob,page:number}):
            await rpc('creative.pdf',{data:file.pdf,page:number});
          if(result.kind&&!['image','pdf'].includes(result.kind))throw Error('不支持这个文件。');
          blob=asBlob(result);count=result.pages||1;
        }
        if(epoch!==token)return;
        const img=new Image(),url=app.url(blob);
        try{img.src=url;await img.decode();}catch{throw Error('无法解码这张图片。');}finally{app.revoke(url);}
        if(epoch!==token)return;
        if(!file.pages.has(number))file.pages.set(number,{turn:0,lines:[]});
        doc=file;index=number;image=img;edit=file.pages.get(number);drawing=null;pages=count;zoom=0;
        q('.cr-empty').hidden=true;stage.hidden=false;nav.hidden=count<2;
        q('.cr-pages span').textContent=count;q('.cr-pages input').max=count;
        app.title(sourceName(doc.source));render();
      }finally{
        if(epoch===token){
          busy=false;app.busy(controls,!image);
          b('prev').disabled=index<=0;b('next').disabled=index>=pages-1;
          q('.cr-pages input').value=index+1;
        }
      }
    }
    async function open(source){
      if(busy)return;
      const name=sourceName(source);
      if(!picture.test(name)&&!/\.pdf$/i.test(name))throw Error('请选择图片或 PDF。');
      const request=++token,file={source,pages:new Map()};
      if(typeof source!=='string'&&/\.pdf$/i.test(name)){
        if(source.size>16*1048576)throw Error('PDF 不能超过 16 MiB。');
        file.pdf=await base64(source);
      }
      if(!app.disposed&&request===token)await readPage(file,0);
    }
    const turn=n=>{if(!busy&&doc)readPage(doc,clamp(n,0,pages-1)).catch(e=>app.note(e,true));};
    a.open=app.input(imageTypes+',.pdf',false,open);
    a.prev=()=>turn(index-1);a.next=()=>turn(index+1);
    q('.cr-pages input').onchange=e=>turn(Math.trunc(+e.target.value||1)-1);
    a.less=()=>{zoom=clamp(ratio/1.25,.01,8);size();};
    a.more=()=>{zoom=clamp(ratio*1.25,.01,8);size();};a.fit=()=>{zoom=0;size();};
    a.rotate=()=>{
      for(const line of edit.lines)line.points=line.points.map(([x,y])=>[canvas.height-y,x]);
      edit.turn=(edit.turn+1)%4;render();
    };
    a.mark=()=>{tools.hidden=!tools.hidden;b('mark').setAttribute('aria-pressed',String(!tools.hidden));canvas.classList.toggle('cr-pen',!tools.hidden);};
    a.undo=()=>{edit.lines.pop();render();};a.clean=()=>{edit.lines=[];render();};
    function draw(e){
      if(!drawing||drawing.pointer!==e.pointerId)return;
      const r=canvas.getBoundingClientRect();
      const p=[(e.clientX-r.left)*canvas.width/r.width,(e.clientY-r.top)*canvas.height/r.height];
      const prev=drawing.points.at(-1)||[p[0]-.01,p[1]];
      if(!drawing.points.length)drawing.points.push(prev);
      drawing.points.push(p);
      ctx.beginPath();ctx.lineCap='round';ctx.strokeStyle=drawing.color;ctx.lineWidth=drawing.width;
      ctx.moveTo(...prev);ctx.lineTo(...p);ctx.stroke();
    }
    canvas.onpointerdown=e=>{
      if(tools.hidden||busy||drawing||e.button!==0)return;
      canvas.setPointerCapture(e.pointerId);
      drawing={pointer:e.pointerId,color:q('[type=color]').value,width:+q('[type=range]').value/ratio,points:[]};
      edit.lines.push(drawing);draw(e);b('undo').disabled=b('clean').disabled=false;
    };
    canvas.onpointermove=draw;
    canvas.onlostpointercapture=()=>{drawing=null;size();};
    a.export=async()=>{
      const name=sourceName(doc.source).replace(/\.[^.]*$/,'')+(pages>1?' 第'+(index+1)+'页':'')+' 副本.png';
      await saveAs(await png(canvas),name,app);
    };
    openInitial(root,initial,app,open);
  }

  function playback(root,initial,movie){
    const id=movie?'movie':'quicktime';
    const tools=btn('open','打开文件','folder',true)+(movie?btn('export','导出片段','share',true):btn('full','全屏','fit'));
    const app=frame(root,id,tools,`
      <div class="cr-player-stage"><video playsinline preload="metadata"></video>
        <div class="cr-audio-cover" hidden>${creativeIcon(id)}<strong></strong></div>
        ${empty(id,movie?'开始剪辑':'QuickTime 播放器',movie?'选择本机视频，设置片段的入点和出点。':'打开本机音频或视频文件。',btn('open','选择文件…'))}
      </div>
      <section class="cr-transport" hidden>
        <div class="cr-scrubber"><time>00:00</time><input type="range" min="0" max="1" value="0" step=".01" aria-label="播放位置"><time>00:00</time></div>
        <div class="cr-playrow">
          ${btn('mute','静音','sound')}<input type="range" min="0" max="1" step=".01" value=".8" aria-label="音量">
          <div>${btn('rewind','−10 秒')}${btn('play','播放','play')}${btn('skip','+10 秒')}</div>
          ${btn('loop','循环','loop')}${btn('speed','1×')}
        </div>
      </section>
      ${movie?`<section class="cr-cut" hidden>
        <div class="cr-film"><i></i><strong></strong></div>
        <label><span>入点</span><input type="range" data-start min="0" step=".01" aria-label="入点"><time></time>${btn('in','设为当前位置')}</label>
        <label><span>出点</span><input type="range" data-end min="0" step=".01" aria-label="出点"><time></time>${btn('out','设为当前位置')}</label>
        <div>${btn('reset','重置')}${btn('sample','预览片段','play',true)}${btn('cancel','停止导出','stop',true)}${btn('save','保存 WebM…','download',true)}</div>
      </section>`:''}`,movie?'导出会以原速重新录制选定片段，原文件保持不变。':'支持本机 WebView2 能解码的媒体格式。');
    const {q,b,actions:a}=app,media=q('video'),scrub=q('.cr-scrubber input'),vol=q('.cr-playrow input');
    let url='',title='',length=0,start=0,end=0,repeat=false,trimmed=false,raf=0,job=null,output=null,version=0;
    media.volume=+vol.value;
    const seek=n=>{if(length&&Number.isFinite(n))media.currentTime=clamp(n,0,length);};
    const speed=n=>{
      media.playbackRate=n;b('speed').textContent=n+'×';
      b('speed').title='播放速度 '+n+'×';b('speed').setAttribute('aria-label',b('speed').title);
    };
    const setPlay=()=>{
      const label=media.paused?'播放':'暂停';
      b('play').innerHTML=glyph(media.paused?'play':'pause',21);
      b('play').title=label;b('play').setAttribute('aria-label',label);
    };
    function state(){
      const now=media.currentTime||0;
      q('.cr-scrubber time').textContent=duration(now);scrub.value=now;
      if(movie&&length)q('.cr-film i').style.left=clamp(now/length*100,0,100)+'%';
      if(trimmed&&!media.paused&&now>=end-.015){
        if(job)finish(true);
        else if(repeat){seek(start);}
        else{media.pause();trimmed=false;}
      }
    }
    function step(){state();if(!media.paused&&!app.disposed)raf=requestAnimationFrame(step);}
    media.onplay=()=>{setPlay();cancelAnimationFrame(raf);step();};
    media.onpause=()=>{setPlay();cancelAnimationFrame(raf);};
    media.ontimeupdate=state;
    media.onended=()=>{
      if(job){finish(true);return;}
      if(repeat&&!app.disposed){seek(trimmed?start:0);media.play().catch(e=>app.note(e,true));}
      else trimmed=false;
    };
    function change(first,last,adjustEnd=false,reset=false){
      [start,end]=clipBounds(length,first,last,adjustEnd);
      const left=q('[data-start]'),right=q('[data-end]');
      left.max=right.max=length;left.value=start;right.value=end;
      left.nextElementSibling.textContent=start.toFixed(2)+' s';
      right.nextElementSibling.textContent=end.toFixed(2)+' s';
      q('.cr-film').style.setProperty('--from',100*start/length+'%');
      q('.cr-film').style.setProperty('--to',100*end/length+'%');
      q('.cr-film strong').textContent='片段时长 '+(end-start).toFixed(2)+' 秒';
      output=null;b('save').hidden=true;
      if(!reset){media.pause();trimmed=false;seek(adjustEnd?Math.max(start,end-.04):start);}
    }
    function loaded(){
      const hasVideo=media.videoWidth>0;
      if(movie&&!hasVideo){app.note('请选择带画面的视频文件。',true);return;}
      length=Number.isFinite(media.duration)?media.duration:0;
      scrub.max=length||1;scrub.disabled=!length;
      q('.cr-scrubber time:last-child').textContent=length?duration(length):'—';
      q('.cr-transport').hidden=false;
      q('.cr-empty').hidden=true;
      q('.cr-audio-cover').hidden=hasVideo;
      q('.cr-audio-cover strong').textContent=title;
      if(movie){
        q('.cr-cut').hidden=!length;b('export').disabled=!length;
        if(length)change(0,length,false,true);
      }
      app.note((hasVideo?media.videoWidth+' × '+media.videoHeight+'　':'音频　')+
        (length?duration(length):'文件没有可用的时长信息')+(movie?'　选择起止位置后可预览或实时导出。':''));
      state();
    }
    media.onloadedmetadata=loaded;
    media.ondurationchange=()=>{if(media.readyState>=1&&!length&&Number.isFinite(media.duration)&&media.duration>0)loaded();};
    media.onerror=()=>{
      if(app.disposed)return;
      if(job)finish(false);
      q('.cr-empty').hidden=false;q('.cr-transport').hidden=true;q('.cr-audio-cover').hidden=true;
      if(movie){q('.cr-cut').hidden=true;b('export').disabled=true;}
      app.note('无法播放该媒体，文件可能损坏或 WebView2 缺少所需的解码器。',true);
    };
    async function open(source){
      if(job)return;
      const ticket=++version;
      let file=source;
      if(typeof source==='string'){
        const result=await rpc('finder.preview',{path:source});
        if(!['video','audio'].includes(result.kind))throw Error('请选择媒体文件。');
        file=asBlob(result);
      }
      if(app.disposed||ticket!==version||job)return;
      media.pause();trimmed=false;length=0;title=sourceName(source);output=null;
      q('.cr-transport').hidden=true;q('.cr-audio-cover').hidden=true;
      if(movie){q('.cr-cut').hidden=true;b('export').disabled=true;}
      app.revoke(url);media.src=url=app.url(file);app.title(title);app.note('正在读取媒体…');speed(1);
    }
    a.open=app.input(videos+(movie?'':',audio/*,.mp3,.flac,.wav,.m4a,.aac,.ogg'),false,open);
    a.full=()=>winAction(root,'fullscreen');
    a.play=async()=>{if(media.paused)await media.play();else media.pause();};
    a.speed=()=>{const choices=[.5,.75,1,1.25,1.5,2];speed(choices[(choices.indexOf(media.playbackRate)+1)%choices.length]);};
    a.loop=()=>{repeat=!repeat;b('loop').setAttribute('aria-pressed',String(repeat));};
    a.mute=()=>{media.muted=!media.muted;b('mute').innerHTML=glyph(media.muted?'muted':'sound');};
    a.rewind=()=>{trimmed=false;seek(media.currentTime-10);};a.skip=()=>{trimmed=false;seek(media.currentTime+10);};
    scrub.oninput=()=>{trimmed=false;seek(+scrub.value);};vol.oninput=()=>{media.volume=+vol.value;if(media.muted)a.mute();};
    root.addEventListener('keydown',e=>{
      if(!length||job||e.target.closest('input,button'))return;
      if(e.key===' '){e.preventDefault();b('play').click();}
      if(e.key==='ArrowRight')a.skip();if(e.key==='ArrowLeft')a.rewind();
    });
    function exporting(on){
      for(const node of app.shell.querySelectorAll('main input, main button, .cr-tools button'))node.disabled=on;
      b('cancel').disabled=false;b('cancel').hidden=!on;
      b('save').hidden=on||!output;
    }
    function finish(complete){
      const task=job;if(!task)return;
      job=null;trimmed=false;media.pause();
      task.complete=complete&&!app.disposed;
      if(task.rec.state!=='inactive')task.rec.stop();
      stopTracks(task.stream);
      if(!app.disposed){
        exporting(false);
        app.note(complete?'正在生成片段…':'已停止导出。');
      }
    }
    if(movie){
      b('export').disabled=true;b('cancel').hidden=b('save').hidden=true;
      q('[data-start]').oninput=e=>change(+e.target.value,end);
      q('[data-end]').oninput=e=>change(start,+e.target.value,true);
      a.in=()=>change(media.currentTime,end);a.out=()=>change(start,media.currentTime,true);
      a.reset=()=>change(0,length);
      a.sample=async()=>{seek(start);trimmed=true;await media.play();};
      a.cancel=()=>finish(false);
      a.export=async()=>{
        if(job||!length)return;
        if(!media.captureStream||!window.MediaRecorder)throw Error('此 WebView2 不支持录制视频片段，仍可使用预览。');
        if(end-start>600)throw Error('请将单次导出的片段缩短到 10 分钟以内。');
        media.pause();speed(1);seek(start);
        const stream=media.captureStream();
        try{
          if(!stream.getVideoTracks().length)throw Error('无法取得视频画面。请先播放片段再重试。');
          const mimeType=['video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t));
          if(!mimeType)throw Error('当前宿主不支持 WebM 编码。');
          const rec=new MediaRecorder(stream,{mimeType});
          const task={rec,stream,complete:false,parts:[],bytes:0,version,start,end};
          job=task;output=null;exporting(true);trimmed=true;
          rec.ondataavailable=e=>{
            task.parts.push(e.data);task.bytes+=e.data.size;
            if(task.bytes>256*1048576&&job===task){finish(false);app.note('片段超过 256 MiB，请缩短范围。',true);}
          };
          rec.onerror=()=>{task.complete=false;if(job===task)finish(false);app.note('片段录制失败，请重试。',true);};
          rec.onstop=()=>{
            if(job===task)finish(false);
            if(!task.complete||app.disposed||job||version!==task.version||start!==task.start||end!==task.end)return;
            output=new Blob(task.parts,{type:mimeType});b('save').hidden=!output.size;
            app.note(output.size?'导出完成。点按“保存 WebM…”存储片段。':'没有录制到画面。',!output.size);
          };
          rec.start(500);
          app.note('● 正在实时导出片段，请保持此窗口可见。'+(stream.getAudioTracks().length?'':'未检测到音轨。'));
          await media.play();
        }catch(e){if(job)finish(false);stopTracks(stream);throw e;}
      };
      a.save=()=>saveAs(output,title.replace(/\.[^.]+$/,'')+' 片段.webm',app);
      app.whileVisible(()=>{if(job)finish(false);});
    }
    app.cleanup.push(()=>{version++;cancelAnimationFrame(raf);releaseMedia(media);});
    openInitial(root,initial,app,open);
  }

  async function importImage(blob,name){
    if(blob.size>24*1048576)throw Error('单张图片不能超过 24 MiB。');
    return rpc('creative.image',{name,data:await base64(blob)});
  }
  function capture(root){
    const app=frame(root,'imagecapture',btn('open','选择图片','plus',true)+btn('folder','选择文件夹','folder',true)+btn('show','打开图库','picture',true),
      `<div class="cr-import-head"><strong>本机图片</strong>${btn('select','全选')}${btn('remove','从列表移除')}</div>
      <div class="cr-images"></div>
      ${empty('imagecapture','图像捕捉','从电脑或已挂载的相机存储卡选择图片。',btn('open','选择图片…'))}
      <div class="cr-import-foot"><span>导入到　nearlyMacfile\\Pictures</span>${btn('cancel','停止导入')}${btn('import','导入所选')}${btn('all','全部导入')}</div>`,
      '导入会复制原文件，重名图片会自动编号。');
    const {q,b,actions:a}=app,grid=q('.cr-images');
    let items=[],running=false,cancel=false;
    const pending=()=>items.filter(i=>!i.done);
    function summary(){
      const left=pending(),count=left.filter(i=>i.selected).length;
      b('select').textContent=count&&count===left.length?'取消全选':'全选';
      b('cancel').hidden=!running;
      app.busy('open folder remove select all import',running);
      b('all').disabled=running||!left.length;b('select').disabled=b('all').disabled;
      b('import').disabled=running||!count;b('remove').disabled=running||!items.length;
      b('remove').textContent=count?'移除所选':'清空列表';
      if(items.length)app.note(items.length+' 张图片　已选择 '+count+' 张　已导入 '+(items.length-left.length)+' 张');
    }
    function render(){
      q('.cr-empty').hidden=!!items.length;grid.hidden=!items.length;
      grid.innerHTML=items.map((item,i)=>`<button data-cr="item" data-i="${i}" aria-pressed="${item.selected}" ${item.done||running?'disabled':''} title="${esc(item.file.webkitRelativePath||item.file.name)}">
        <img loading="lazy" decoding="async" src="${item.url}" alt=""><span>${esc(item.file.name)}</span><small>${item.done?'已导入':item.error?'导入失败':(item.file.size/1048576).toFixed(2)+' MB'}</small>
        ${item.selected||item.done?glyph('check',15):''}</button>`).join('');
      summary();
    }
    function add(files){
      if(running)return;
      const keys=new Set(items.map(i=>i.key));
      let skipped=0;
      for(const file of files){
        const key=JSON.stringify([file.webkitRelativePath||file.name,file.size,file.lastModified]);
        if(keys.has(key)||!picture.test(file.name)||file.size>24*1048576||items.length>=1000){skipped++;continue;}
        keys.add(key);items.push({file,key,url:app.url(file),selected:true});
      }
      render();
      if(skipped)app.note('跳过 '+skipped+' 个重复、不受支持或超限的文件。每批最多 1,000 张，每张 24 MiB。');
    }
    a.open=app.input(imageTypes,true,add);a.folder=app.input(imageTypes,true,add,true);
    a.show=()=>openApp('finder','pictures');
    a.item=el=>{const item=items[+el.dataset.i];item.selected=!item.selected;render();};
    a.select=()=>{const left=pending(),choose=left.some(i=>!i.selected);for(const i of left)i.selected=choose;render();};
    a.remove=()=>{
      const some=items.some(i=>i.selected);
      items=items.filter(i=>{if(some&&!i.selected)return true;app.revoke(i.url);return false;});render();
      if(!items.length)app.note('列表已清空，原文件没有删除。');
    };
    async function run(all){
      if(running)return;
      running=true;cancel=false;render();
      const list=pending().filter(i=>all||i.selected);
      let done=0,failed=0,last='';
      for(const i of list){
        if(cancel||app.disposed)break;
        app.note('正在导入 '+(done+failed+1)+' / '+list.length+'　'+i.file.name);
        try{i.done=await importImage(i.file,i.file.name);i.selected=false;done++;}
        catch(e){last=e.message;i.error=true;failed++;}
      }
      running=false;
      if(app.disposed)return;
      render();app.note((cancel?'已停止。':'')+'已导入 '+done+' 张。'+(failed?'失败 '+failed+' 张。'+last:''),!!failed);
    }
    a.all=()=>run(true);a.import=()=>run(false);a.cancel=()=>{cancel=true;};render();
  }

  function booth(root){
    const effects=[['原片','none'],['黑白','grayscale(1) contrast(1.13)'],['复古','sepia(.84) contrast(1.1)'],['冷色','hue-rotate(27deg) saturate(1.4)'],['鲜艳','saturate(2) contrast(1.2)'],['底片','invert(1)']];
    const app=frame(root,'photobooth',btn('power','开启摄像头','camera',true)+btn('mirror','镜像')+btn('delay','倒计时 3 秒'),
      `<div class="cr-live"><video muted playsinline></video><span class="cr-live-dot" hidden>● 摄像头已开启</span>
      ${empty('photobooth','Photo Booth','仅在点按开启后使用摄像头，不采集声音。',btn('power','开启摄像头'))}
      <output hidden></output></div>
      <div class="cr-effects">${effects.map(([name],i)=>`<button data-cr="effect" data-i="${i}" aria-pressed="${!i}">${name}</button>`).join('')}</div>
      <div class="cr-shutter"><div></div>${btn('take','拍照','camera')}<div>${btn('store','存入图库','download',true)}</div></div>
      <div class="cr-strip"></div>`,'关闭或最小化窗口会停止摄像头。照片存入图库前只在此窗口内保留。');
    const {q,b,actions:a}=app,video=q('video'),strip=q('.cr-strip'),photos=[];
    let stream,request=0,timer=0,current=null,mirror=true,delay=false,effect=0;
    function update(){
      q('.cr-empty').hidden=!!stream;q('.cr-live-dot').hidden=!stream;
      b('power').querySelector('span').textContent=stream?'关闭摄像头':'开启摄像头';
      b('power').title=stream?'关闭摄像头':'开启摄像头';
      b('power').setAttribute('aria-label',b('power').title);
      b('take').disabled=!stream||!!timer;b('store').disabled=!current||!!current.saved||!!current.saving;
      b('mirror').setAttribute('aria-pressed',String(mirror));b('delay').setAttribute('aria-pressed',String(delay));
      video.style.transform=mirror?'scaleX(-1)':'';video.style.filter=effects[effect][1];
    }
    function stop(){
      request++;clearInterval(timer);timer=0;q('output').hidden=true;
      const old=stream;stream=null;stopTracks(old);video.srcObject=null;
      b('power').disabled=false;update();
      if(old)app.note('摄像头已关闭。');
    }
    a.power=async()=>{
      if(stream)return stop();
      if(b('power').disabled)return;
      if(!navigator.mediaDevices?.getUserMedia)throw Error('当前宿主不支持摄像头访问。');
      const key=++request;b('power').disabled=true;app.note('正在请求摄像头权限…');
      try{
        const s=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280},height:{ideal:720}},audio:false});
        if(key!==request||app.disposed||root.hidden||root.classList.contains('stage-away')||document.hidden){stopTracks(s);return;}
        stream=s;video.srcObject=s;
        for(const track of s.getTracks())track.onended=()=>{if(stream===s)stop();};
        update();await video.play();
        if(stream===s)app.note('摄像头已开启。点按快门拍照。');
      }catch(e){if(key===request){stop();app.note(permissionError(e,'摄像头'),true);}}
      finally{if(key===request)b('power').disabled=false;}
    };
    a.mirror=()=>{mirror=!mirror;update();};a.delay=()=>{delay=!delay;update();};
    a.effect=el=>{effect=+el.dataset.i;for(const e of q('.cr-effects').children)e.setAttribute('aria-pressed',String(e===el));update();};
    function drawStrip(){
      strip.innerHTML=photos.map((p,i)=>`<button data-cr="choose" data-i="${i}" aria-pressed="${p===current}" title="${p.saved?'已存储':'选择照片'}"><img src="${p.url}" alt="照片 ${i+1}">${p.saved?glyph('check',14):''}</button>`).join('');
      update();
    }
    a.choose=el=>{current=photos[+el.dataset.i];drawStrip();};
    async function shoot(){
      if(!stream||!video.videoWidth)throw Error('摄像头尚未准备好。');
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
      canvas.width=video.videoWidth;canvas.height=video.videoHeight;
      if(mirror){ctx.translate(canvas.width,0);ctx.scale(-1,1);}
      ctx.filter=effects[effect][1];ctx.drawImage(video,0,0);
      const blob=await png(canvas);
      if(app.disposed)return;
      current={blob,url:app.url(blob),name:'Photo Booth '+stamp()+'.png'};photos.unshift(current);
      drawStrip();strip.scrollLeft=0;app.note('照片已拍摄。选中缩略图后可存入独立图库。');
    }
    a.take=()=>{
      if(!delay)return shoot();
      let n=3;const text=q('output');text.hidden=false;text.textContent=n;
      timer=setInterval(()=>{
        if(--n){text.textContent=n;return;}
        clearInterval(timer);timer=0;text.hidden=true;update();shoot().catch(e=>app.note(e,true));
      },1000);update();
    };
    a.store=async()=>{
      const photo=current;photo.saving=true;update();
      try{photo.saved=await importImage(photo.blob,photo.name);app.note('已存储到 '+photo.saved.path);}
      finally{photo.saving=false;if(!app.disposed)drawStrip();}
    };
    app.whileVisible(stop);update();
  }

  function recordings(){
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open('nearlyMacVoiceMemos',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('audio',{keyPath:'id'});
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
      request.onblocked=()=>reject(Error('录音资料库正忙。'));
    });
  }
  function memoRequest(db,method,value){
    if(!db)return Promise.reject(Error('当前会话无法使用录音资料库。'));
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('audio',method==='getAll'?'readonly':'readwrite');
      const store=tx.objectStore('audio'),request=method==='getAll'?store.getAll():store[method](value);
      tx.oncomplete=()=>resolve(request.result);tx.onabort=()=>reject(tx.error||Error('录音保存失败。'));
    });
  }
  function voice(root){
    const app=frame(root,'voicememos',btn('export','导出录音','share',true)+btn('delete','删除','bin'),
      `<aside><strong>所有录音</strong><input type="search" placeholder="搜索录音" aria-label="搜索录音"><div></div></aside>
      <section class="cr-memo">
        <input aria-label="录音名称" maxlength="96" placeholder="新录音"><small></small>
        <div class="cr-wave"><svg preserveAspectRatio="none" viewBox="0 0 640 120" aria-label="录音波形"></svg></div>
        <time>00:00</time><audio controls hidden></audio>
        <div class="cr-record">${btn('pause','暂停','pause',true)}${btn('record','开始录音')}${btn('stop','停止并存储','stop',true)}</div>
      </section>
      <div class="cr-confirm" hidden><div><strong>删除这条录音？</strong><span>删除后无法恢复。</span><div>${btn('cancel','取消')}${btn('remove','删除')}</div></div></div>`,
      '点按红色按钮开始录音。录音保存在本机，最小化时会自动结束。');
    const {q,b,actions:a}=app,search=q('aside input'),list=q('aside div'),audio=q('audio'),name=q('.cr-memo input');
    let db,items=[],item=null,job=null,src,waiting=false,saving=false,serial=0;
    const date=n=>new Date(n).toLocaleString('zh-CN',{hour12:false});
    function wave(values,live=false){
      const samples=live?values.slice(-158):values,step=Math.max(1,Math.ceil(samples.length/158));
      const bars=[];
      for(let i=0;i<samples.length;i+=step)bars.push(Math.max(...samples.slice(i,i+step)));
      const gap=640/Math.max(1,bars.length);
      const path=bars.map((v,i)=>'M'+((i+.5)*gap).toFixed(2)+' '+(60-v*55).toFixed(2)+'v'+Math.max(1,v*110).toFixed(2)).join('');
      q('.cr-wave svg').innerHTML=path?'<path stroke="currentColor" stroke-width="2.8" stroke-linecap="round" d="'+path+'"/>':'';
    }
    function renderList(){
      const term=search.value.trim().toLowerCase();
      list.innerHTML=items.map((m,i)=>m.name.toLowerCase().includes(term)?
        `<button data-cr="item" data-i="${i}" aria-pressed="${item===m}"><strong>${esc(m.name)}</strong><small>${date(m.id)}<time>${duration(m.duration)}</time></small></button>`:'').join('')||
        '<p>'+(items.length?'没有匹配的录音':'还没有录音')+'</p>';
    }
    function flags(){
      const paused=job?.rec.state==='paused',busy=!!job||waiting||saving;
      b('pause').hidden=b('stop').hidden=!job;b('record').hidden=!!job;
      b('pause').querySelector('span').textContent=paused?'继续':'暂停';
      b('pause').querySelector('svg').outerHTML=glyph(paused?'play':'pause');
      b('record').disabled=busy;b('stop').disabled=b('pause').disabled=saving;
      app.busy('export delete',busy||!item);name.disabled=busy||!item;
      audio.hidden=busy||!item;list.inert=busy;
      app.shell.classList.toggle('cr-recording',!!job);
    }
    function select(m){
      if(job||waiting||saving)return;
      item=m;releaseMedia(audio);app.revoke(src);
      if(m)audio.src=src=app.url(m.blob);
      name.value=m?.name||'';q('.cr-memo small').textContent=m?date(m.id)+(m.unsaved?'　仅本次会话':''):'语音备忘录';
      q('.cr-memo time').textContent=duration(m?.duration);wave(m?.peaks||[]);flags();renderList();
    }
    async function persist(m){
      try{await memoRequest(db,'put',{...m,unsaved:false});m.unsaved=false;app.note('录音已保存在本机。');}
      catch{m.unsaved=true;app.note('无法写入本机资料库。录音暂存于当前窗口，请在关闭前导出。',true);}
    }
    name.onchange=async()=>{
      if(!item||saving)return;
      const title=name.value.trim();if(!title){name.value=item.name;return;}
      saving=true;flags();item.name=title;await persist(item);saving=false;
      if(!app.disposed){renderList();flags();}
    };
    search.oninput=renderList;
    a.item=el=>select(items[+el.dataset.i]);
    a.export=()=>saveAs(item.blob,item.name+(/mp4/i.test(item.blob.type)?'.m4a':/ogg/i.test(item.blob.type)?'.ogg':'.webm'),app);
    a.delete=()=>{q('.cr-confirm').hidden=false;b('cancel').focus();};
    a.cancel=()=>{q('.cr-confirm').hidden=true;};
    a.remove=async()=>{
      const entry=item;a.cancel();saving=true;flags();
      try{
        if(db)await memoRequest(db,'delete',entry.id);
        items=items.filter(m=>m!==entry);item=items[0];app.note('录音已删除。');
      }finally{saving=false;if(!app.disposed)select(item);}
    };
    function release(j){
      if(j.released)return;
      j.released=true;
      clearInterval(j.timer);stopTracks(j.stream);j.ctx?.close().catch(()=>{});j.ctx=null;
    }
    function stop(){
      serial++;waiting=false;
      if(!job){flags();return;}
      if(job.rec.state!=='inactive')job.rec.stop();
      saving=true;release(job);flags();
    }
    a.stop=stop;
    a.pause=()=>{
      if(!job)return;
      const paused=job.rec.state==='paused';
      if(paused){job.start=performance.now();job.rec.resume();}
      else{job.elapsed+=performance.now()-job.start;job.rec.pause();}
      for(const track of job.stream.getTracks())track.enabled=paused;
      name.value=paused?'录音中':'已暂停';
      q('.cr-memo small').textContent=paused?'● 麦克风已开启':'● 录音已暂停';
      flags();app.note(paused?'正在录音。':'已暂停录音。');
    };
    a.record=async()=>{
      if(job||waiting||saving)return;
      if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder)throw Error('当前宿主不支持麦克风录音。');
      const ticket=++serial;
      waiting=true;audio.pause();flags();app.note('正在请求麦克风权限…');
      let stream,ctx;
      try{
        stream=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
        if(ticket!==serial||app.disposed||root.hidden||root.classList.contains('stage-away')||document.hidden){stopTracks(stream);return;}
        const mimeType=['audio/webm;codecs=opus','audio/webm','audio/mp4','audio/ogg'].find(t=>MediaRecorder.isTypeSupported(t));
        const rec=new MediaRecorder(stream,mimeType?{mimeType}:undefined);
        let analyser,buffer;
        try{
          ctx=new AudioContext();analyser=ctx.createAnalyser();analyser.fftSize=1024;
          ctx.createMediaStreamSource(stream).connect(analyser);buffer=new Uint8Array(analyser.fftSize);ctx.resume().catch(()=>{});
        }catch{analyser=null;}
        const j={stream,rec,ctx,start:performance.now(),elapsed:0,parts:[],peaks:[],size:0};
        const elapsed=()=>j.elapsed+(rec.state==='recording'?performance.now()-j.start:0);
        rec.ondataavailable=e=>{
          if(e.data.size)j.parts.push(e.data);j.size+=e.data.size;
          if(j.size>=128*1048576&&job===j)stop();
        };
        rec.onerror=()=>{j.error=true;if(job===j)stop();};
        rec.onstop=async()=>{
          release(j);if(job!==j)return;
          job=null;saving=true;flags();
          const blob=new Blob(j.parts,{type:rec.mimeType||mimeType||'audio/webm'});
          if(blob.size){
            const entry={id:Date.now(),name:'新录音 '+date(Date.now()),duration:j.seconds||0,blob,peaks:j.peaks};
            items.unshift(entry);item=entry;await persist(entry);
          }else app.note('没有采集到音频。请检查麦克风和录音权限。',true);
          if(j.error)app.note('录音中断，请检查麦克风。',true);
          saving=false;if(!app.disposed){search.value='';select(item);}
        };
        rec.start(500);job=j;waiting=false;
        for(const track of stream.getTracks())track.onended=()=>{if(job===j)stop();};
        name.value='录音中';q('.cr-memo small').textContent='● 麦克风已开启';wave([]);flags();
        app.note('正在录音。点按停止按钮结束并存储。');
        j.timer=setInterval(()=>{
          if(rec.state!=='recording')return;
          j.seconds=elapsed()/1000;q('.cr-memo time').textContent=duration(j.seconds);
          if(analyser){
            analyser.getByteTimeDomainData(buffer);let peak=0;
            for(const sample of buffer)peak=Math.max(peak,Math.abs(sample-128)/128);
            j.peaks.push(peak);wave(j.peaks,true);
          }
          if(j.seconds>=3600)stop();
        },80);
      }catch(e){
        stopTracks(stream);ctx?.close().catch(()=>{});
        if(ticket===serial){waiting=false;flags();app.note(permissionError(e,'麦克风'),true);}
      }
    };
    app.whileVisible(stop);
    root.beforeClose=()=>{
      if(job||saving){if(job)stop();app.note('正在保存录音，完成后请再关闭窗口。');return false;}
      return true;
    };
    app.cleanup.push(()=>{releaseMedia(audio);if(!saving)db?.close();});
    flags();b('record').disabled=true;
    (async()=>{
      try{
        db=await recordings();
        if(app.disposed){db.close();return;}
        items=(await memoRequest(db,'getAll')).sort((a,b)=>b.id-a.id);
      }catch{app.note('本机录音资料库不可用，请在关闭窗口前手动导出录音。',true);}
      if(!app.disposed)select(items[0]);
    })();
  }

  function encodeWave(buffer){
    const n=buffer.length,data=new ArrayBuffer(44+n*2),view=new DataView(data);
    const text=(at,s)=>{for(let i=0;i<s.length;i++)view.setUint8(at+i,s.charCodeAt(i));};
    const u32=(i,v)=>view.setUint32(i,v,true),u16=(i,v)=>view.setUint16(i,v,true);
    text(0,'RIFF');u32(4,36+n*2);text(8,'WAVEfmt ');u32(16,16);u16(20,1);u16(22,1);
    u32(24,buffer.sampleRate);u32(28,buffer.sampleRate*2);u16(32,2);u16(34,16);
    text(36,'data');u32(40,n*2);
    const samples=buffer.getChannelData(0);
    for(let i=0;i<n;i++)view.setInt16(44+i*2,Math.round(clamp(samples[i],-1,1)*32767),true);
    return new Blob([data],{type:'audio/wav'});
  }
  const pitch=n=>261.625565*2**(n/12);
  function tone(ctx,bus,t,frequency,type,amp,length){
    const osc=ctx.createOscillator(),gain=ctx.createGain();
    osc.type=type;osc.frequency.setValueAtTime(frequency,t);
    gain.gain.setValueAtTime(0,t);gain.gain.linearRampToValueAtTime(amp,t+.008);
    gain.gain.exponentialRampToValueAtTime(.0001,t+length);
    osc.connect(gain);gain.connect(bus);osc.start(t);osc.stop(t+length+.02);return osc;
  }
  function instrument(ctx,bus,t,n,voice){
    const f=pitch(n);
    tone(ctx,bus,t,f,['sine','triangle','sine'][voice],.27,[1.2,.7,1.65][voice]);
    tone(ctx,bus,t,f*[2,1.005,3.01][voice],'sine',.105,[.38,.54,.88][voice]);
  }
  function percussion(ctx,bus,t,row){
    if(row===0){
      const kick=tone(ctx,bus,t,142,'sine',.62,.39);kick.frequency.exponentialRampToValueAtTime(44,t+.15);
    }else if(row===1||row===2){
      const snare=row===1,len=snare ? .15 : .06;
      const buffer=ctx.createBuffer(1,Math.floor(ctx.sampleRate*len),ctx.sampleRate);
      const samples=buffer.getChannelData(0);
      for(let i=0;i<samples.length;i++)samples[i]=(Math.random()*2-1)*(1-i/samples.length)**3*(snare ? .42 : .24);
      const src=ctx.createBufferSource(),filter=ctx.createBiquadFilter();filter.type='highpass';
      filter.frequency.value=snare?1400:6800;src.buffer=buffer;src.connect(filter);filter.connect(bus);src.start(t);
      if(snare)tone(ctx,bus,t,188,'triangle',.17,.16);
    }else tone(ctx,bus,t,pitch([0,5,7][row-3])/4,'triangle',.33,.36);
  }
  function band(root){
    const tracks=['底鼓','军鼓','踩镲','贝斯 C','贝斯 F','贝斯 G'];
    const notes=[0,2,4,5,7,9,11,12,14,16,17,19],letters='ASDFGHJKL;\'\\';
    const defaultRows=[0x1111,0x1010,0x4444,0x0009,0x0110,0x1000];
    const saved=read('creative.band',null);
    let rows=Array.isArray(saved?.rows)&&saved.rows.length===6?saved.rows.map(n=>n&65535):defaultRows.slice();
    let bpm=clamp(Number(saved?.bpm)||106,60,180),voice=[0,1,2].includes(saved?.voice)?saved.voice:0;
    let melody=Array.isArray(saved?.melody)&&saved.melody.length===16?saved.melody.map(n=>Number.isInteger(n)&&n>=0&&n<=19?n:null):Array(16).fill(null);
    const app=frame(root,'band',btn('demo','示例')+btn('clear','清空')+btn('export','导出 WAV','share',true),
      `<div class="cr-mixer">${btn('play','播放','play')}${btn('arm','录入旋律')}
        <strong>01 / 16</strong><label><input type="range" min="60" max="180" value="${bpm}" aria-label="速度"><output>${bpm} BPM</output></label>
        ${glyph('sound',16)}<input type="range" min="0" max="100" value="60" aria-label="音量"></div>
      <div class="cr-sequencer"><div></div></div>
      <div class="cr-voices">${['电钢琴','合成器','钟琴'].map((v,i)=>`<button data-cr="voice" data-i="${i}" aria-pressed="${voice===i}">${v}</button>`).join('')}</div>
      <div class="cr-keys">${notes.map((n,i)=>`<div><button data-cr="key" data-n="${n}" aria-label="琴键 ${n}">${esc(letters[i])}</button>${notes[i+1]-n===2?`<button data-cr="key" data-n="${n+1}" aria-label="升半音"></button>`:''}</div>`).join('')}</div>`,
      '点亮节拍格编排伴奏。开启“录入旋律”后弹奏琴键，每步可写入一个音符。');
    const {q,b,actions:a}=app,grid=q('.cr-sequencer div'),level=q('.cr-mixer>input');
    const store=()=>save('creative.band',{rows,bpm,voice,melody});
    let ctx,bus,timer=0,step=0,visible=0,next=0,armed=false,undo=null;
    const steps=()=>15/bpm;
    function draw(){
      grid.innerHTML=['',...tracks,'旋律'].map((name,row)=>
        `<strong>${name}</strong>`+Array.from({length:16},(_,i)=>{
          const on=row===7?melody[i]!==null:row>0&&!!(rows[row-1]&(1<<i));
          const label=row===7&&on?['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][melody[i]%12]:'';
          return row?`<button data-cr="toggle" data-r="${row-1}" data-i="${i}" aria-label="${name} 第 ${i+1} 步" aria-pressed="${on}">${label}</button>`:`<small data-i="${i}">${i+1}</small>`;
        }).join('')).join('');
      highlight(visible);
    }
    function highlight(i){
      visible=i;
      for(const cell of grid.querySelectorAll('[data-i]'))cell.classList.toggle('cr-column',+cell.dataset.i===i);
      q('.cr-mixer strong').textContent=pad2(i+1)+' / 16';
    }
    async function audio(){
      if(!window.AudioContext)throw Error('当前宿主不支持 Web Audio。');
      if(!ctx){ctx=new AudioContext();bus=ctx.createGain();bus.gain.value=+level.value/100;bus.connect(ctx.destination);}
      if(ctx.state==='suspended')await ctx.resume();
      return !app.disposed;
    }
    function beat(context,dest,t,i){
      rows.forEach((mask,r)=>{if(mask&(1<<i))percussion(context,dest,t,r);});
      if(melody[i]!==null)instrument(context,dest,t,melody[i],voice);
    }
    function tick(){
      if(next<ctx.currentTime-.2)next=ctx.currentTime;
      while(next<ctx.currentTime+.035){
        beat(ctx,bus,next,step);highlight(step);step=(step+1)%16;next+=steps();
      }
    }
    function stop(){
      clearInterval(timer);timer=0;step=0;
      b('play').innerHTML=glyph('play');b('play').title='播放';b('play').setAttribute('aria-label','播放');
    }
    a.play=async()=>{
      if(timer)return stop();
      if(!await audio()||timer)return;
      b('play').innerHTML=glyph('stop');b('play').title='停止';b('play').setAttribute('aria-label','停止');
      next=ctx.currentTime+.025;tick();timer=setInterval(tick,20);
    };
    a.arm=()=>{armed=!armed;b('arm').setAttribute('aria-pressed',String(armed));app.note(armed?'旋律录入已开启。点按旋律格可删除音符。':'旋律录入已关闭。');};
    a.toggle=async el=>{
      const row=+el.dataset.r,i=+el.dataset.i;
      if(row===6){melody[i]=melody[i]===null?0:null;if(!timer)highlight(i);}
      else rows[row]^=1<<i;
      store();draw();
      if(row!==6&&!timer&&(rows[row]&(1<<i))&&await audio())percussion(ctx,bus,ctx.currentTime,row);
    };
    a.key=async el=>{
      if(!await audio())return;
      const n=+el.dataset.n;instrument(ctx,bus,ctx.currentTime,n,voice);
      el.classList.add('cr-struck');setTimeout(()=>el.classList.remove('cr-struck'),160);
      if(armed){melody[visible]=n;store();if(!timer)visible=(visible+1)%16;draw();}
    };
    a.voice=el=>{voice=+el.dataset.i;for(const e of el.parentNode.children)e.setAttribute('aria-pressed',String(e===el));store();};
    a.demo=()=>{rows=defaultRows.slice();melody=[0,null,4,null,7,null,12,null,9,7,null,4,2,null,7,null];undo=null;b('clear').textContent='清空';store();draw();};
    a.clear=()=>{
      if(undo){({rows,melody}=undo);undo=null;}
      else {undo={rows:rows.slice(),melody:melody.slice()};rows=rows.map(()=>0);melody=melody.map(()=>null);}
      b('clear').textContent=undo?'撤销清空':'清空';store();draw();
    };
    q('.cr-mixer label input').oninput=e=>{bpm=+e.target.value;q('output').textContent=bpm+' BPM';store();};
    level.oninput=()=>{if(bus)bus.gain.value=+level.value/100;};
    a.export=async()=>{
      if(!window.OfflineAudioContext)throw Error('当前宿主不支持离线混音。');
      const rate=44100,dt=steps();
      const offline=new OfflineAudioContext(1,Math.ceil((64*dt+1.5)*rate),rate);
      const master=offline.createGain();master.gain.value=+level.value/100;master.connect(offline.destination);
      for(let i=0;i<64;i++)beat(offline,master,i*dt,i%16);
      b('export').disabled=true;
      try{const buffer=await offline.startRendering();if(!app.disposed)await saveAs(encodeWave(buffer),'库乐队 '+stamp()+'.wav',app);}
      finally{b('export').disabled=false;}
    };
    root.addEventListener('keydown',e=>{
      if(e.isComposing||e.repeat||e.ctrlKey||e.altKey||e.metaKey||e.target.closest('input'))return;
      const i=letters.indexOf(e.key.toUpperCase());
      if(i>=0){e.preventDefault();q('[data-n="'+notes[i]+'"]').click();}
      else if(e.key===' '){e.preventDefault();b('play').click();}
    });
    app.cleanup.push(()=>{stop();ctx?.close().catch(()=>{});});draw();
  }

  let graphic=0;
  function creativeIcon(id){
    const uid='creative-'+(++graphic)+'-';
    const defs=[];
    function grad(colors,radial=false){
      const name=uid+defs.length,tag=radial?'radialGradient':'linearGradient';
      const stops=colors.split(' ').map((color,i,all)=>`<stop offset="${i/(all.length-1)}" stop-color="#${color}"/>`).join('');
      defs.push(`<${tag} id="${name}" ${radial?'cx=".42" cy=".35" r=".7"':'x2=".15" y2="1"'}>${stops}</${tag}>`);
      return 'url(#'+name+')';
    }
    const steel=grad('fefeff ccd4dd 7b8390 414955 ccd3da'),black=grad('51555d 292a31 101017');
    const lens=grad('c2eaff 2e83ba 293950 111c31 4465a2 09101f',true);
    const rect=(x,y,w,h,r,c)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`;
    const dot=(x,y,r,c)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
    const plate=c=>rect(5,5,90,90,22,grad(c))+ '<path d="M12 12Q18 6 30 6H69Q83 6 89 14" stroke="white" opacity=".58" fill="none"/>';
    const landscape=rect(9,15,68,65,4,'#fff')+rect(13,19,60,54,1,grad('2464c7 6dc6ee f0fbff'))+
      dot(54,34,7,'#fff5cd')+'<path d="M13 57L29 37L43 50L55 43L73 59V73H13Z" fill="#5a8baf"/><path d="M13 64L34 50L49 61L60 57L73 65V73H13Z" fill="#1d5e83"/>';
    const camera=rect(7,25,86,57,11,black)+rect(7,25,86,20,7,steel)+rect(18,19,17,7,3,steel)+rect(69,30,15,8,2,'#303438')+
      dot(51,53,28,steel)+dot(51,53,25,black)+dot(51,53,19,lens)+dot(44,46,4,'#ffffff8a');
    let body;
    switch(id){
      case 'preview':
        body='<g transform="rotate(-12 44 43)">'+landscape+'</g><g transform="translate(6 6) rotate(6 44 43)">'+landscape+'</g>'+
          '<path d="M64 63L87 87" stroke="#283342" stroke-width="13" stroke-linecap="round"/>'+
          '<path d="M63 63L85 85" stroke="#586475" stroke-width="5" stroke-linecap="round"/>'+
          dot(53,51,24,steel)+dot(53,51,21,'#2b485b')+dot(53,51,19,grad('b2f6ff 4db3e7 27629a',true))+
          '<path d="M39 46Q45 33 60 39" stroke="white" opacity=".8" fill="none" stroke-width="3"/>';break;
      case 'quicktime':
        body=dot(48,48,44,steel)+dot(48,48,41,black)+dot(48,48,32,grad('92edff 2fc5ff 1e74ea 195bbb'))+dot(48,48,23,black)+
          '<path d="M48 54L70 56L95 92L72 88Z" fill="'+black+'"/><path d="M40 34L61 48L40 61Z" fill="#fafbff"/>';break;
      case 'voicememos':
        body=plate('363538 141317 09090c')+'<path d="M9 49H91" stroke="#777" stroke-width=".7"/>'+
          Array.from({length:29},(_,i)=>{const a=[3,6,9,15,11,6,12,17,26,19,9,13,6,10,26,34,24,16,10,5,16,22,17,10,7,11,6,5,2][i];
            return rect(10+i*2.8,49-a,1.9,2*a,.95,i<15?'#fff':'#ff443b');}).join('')+dot(51,14,2,'#37a2ff')+rect(50,14,2,70,1,'#37a2ff');break;
      case 'photobooth':
        body=plate('ef4748 d31e29 8b0d1b')+Array.from({length:8},(_,i)=>rect(12+i*10,12,4,74,2,'#80001938')).join('')+
          '<g transform="rotate(-8 50 50) translate(5 4) scale(.9)">'+camera+'</g>';break;
      case 'imagecapture':
        body='<g transform="translate(0 -8) rotate(-8 45 45)">'+landscape+'</g><g transform="translate(6 15) scale(.91)">'+camera+'</g>'+
          dot(77,77,18,grad('79deff 1683ef 075bc3'))+'<path d="M77 67V84M70 77L77 84L84 77" stroke="white" stroke-width="4" fill="none" stroke-linecap="round"/>';break;
      case 'movie':
        body='<path d="M50 4L64 32L96 37L73 60L79 93L50 77L20 93L26 60L3 37L35 32Z" stroke="#975ee1" stroke-width="2" stroke-linejoin="round" fill="'+grad('d898ff 994de0 5725b2')+'"/>'+
          rect(31,40,28,21,4,'white')+'<path fill="white" d="M61 46L72 40V61L61 55Z"/>';break;
      case 'band':
        body=plate('ffbe62 ff7817 d4480a')+`<g transform="rotate(42 50 50)">
          <path d="M39 48Q24 43 29 60C32 69 21 70 28 84Q48 100 70 85C78 71 65 65 69 54Q72 44 60 48Z" fill="${grad('f2b251 ae411c 602310')}" stroke="#ffdfae" stroke-width="2"/>
          ${rect(45,12,10,50,2,'#382423')}${rect(43,6,14,15,3,'#f8c071')}${rect(38,71,24,5,2,'#f8ebdb')}${dot(50,61,8,'#2c1719')}
          <path d="M48 10V73M52 10V73M44 28H56M44 36H56M44 44H56M44 52H56" stroke="white" stroke-width=".9"/></g>`;break;
    }
    return `<svg width="100%" height="100%" viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>${defs.join('')}</defs>${body}</svg>`;
  }
  window.creativeApps=Object.fromEntries([
    ['preview','预览',810,565,'Preview PDF 图片 标记 旋转 缩放',preview],
    ['quicktime','QuickTime 播放器',795,515,'QuickTime Player 视频 音频 播放器 倍速',(r,i)=>playback(r,i,false)],
    ['voicememos','语音备忘录',728,460,'Voice Memos 录音 麦克风 声音',voice],
    ['photobooth','Photo Booth',736,568,'拍照 相机 摄像头 特效 大头贴',booth],
    ['imagecapture','图像捕捉',760,510,'Image Capture 图库 照片 导入 相机',capture],
    ['movie','iMovie',842,620,'iMovie 影片 剪辑 裁切 视频 导出',(r,i)=>playback(r,i,true)],
    ['band','库乐队',850,557,'GarageBand 钢琴 节拍 编曲 乐器',band],
  ].map(([id,name,width,height,keywords,mount])=>[id,{name,width,height,keywords,mount,icon:()=>creativeIcon(id)}]));
})();
