'use strict';
(() => {
  const names={
    screenshot:['截图',804,480,'截屏 屏幕截图 screenshot capture'],
    magnifier:['放大器',798,507,'放大镜 图像检查 辅助功能 magnifier zoom'],
    colorpicker:['数码测色计',700,453,'取色器 吸管 颜色 RGB HEX HSL digital color meter'],
    voiceover:['旁白实用工具',742,476,'朗读 讲述人 语音 辅助功能 voiceover narrator'],
    fontbook:['字体册',860,534,'字体管理 字形 样式 字体预览 font book'],
    migration:['迁移助理',752,494,'文件 资料库 拷贝 导入 migration assistant'],
    directory:['目录实用工具',702,451,'账户 计算机名 域 工作组 directory utility'],
    airport:['AirPort 实用工具',838,525,'Wi-Fi 无线网络 信号 局域网 网卡 无线局域网'],
  };
  let uid=0;
  function art(id) {
    const prefix='assist'+(++uid);
    const gradient=(key,first,last)=>`<linearGradient id="${prefix+key}" x1=".15" y1="0" x2=".8" y2="1"><stop stop-color="${first}"/><stop offset="1" stop-color="${last}"/></linearGradient>`;
    const g=key=>`url(#${prefix+key})`;
    const blue=g('b'),metal=g('m'),sky=g('s'),black=g('d');
    const plate=fill=>`<rect x="6" y="6" width="88" height="88" rx="20" fill="${fill}" stroke="#162d412b"/>`;
    const screen=(x,y,color)=>`<g transform="translate(${x} ${y})"><path d="M24 33h12l2 9H22zM16 43h28" fill="${metal}" stroke="#a3aebd" stroke-width="2"/><rect width="59" height="37" rx="5" fill="#222b37"/><rect x="3" y="3" width="53" height="28" rx="2" fill="${color}"/><path fill="#ffffff49" d="M3 19Q21 8 34 19T56 12v19H3Z"/><rect y="32" width="59" height="5" rx="2" fill="${metal}"/></g>`;
    const bodies={
      screenshot:()=>`${plate(metal)}<rect x="11" y="15" width="78" height="61" rx="9" fill="${sky}"/><path d="M11 52q20-27 46-9t32-10v36q0 7-7 7H18q-7 0-7-7z" fill="#602de4"/><rect x="20" y="25" width="52" height="37" rx="3" stroke="white" fill="#12396a38" stroke-width="2.6" stroke-dasharray="5 3"/>
      <path d="M49 60h7l4-6h14l4 6h7q6 0 6 6v17q0 6-6 6H49q-6 0-6-6V66q0-6 6-6" fill="${black}" stroke="white" stroke-width="2"/><circle cx="67" cy="73" r="11" fill="${blue}" stroke="#cfd9ec" stroke-width="3"/><circle cx="64" cy="70" r="3" fill="white"/>`,
      magnifier:()=>`${plate(blue)}<path d="m58 57 24 24" stroke="${black}" stroke-width="14" stroke-linecap="round"/><path d="m58 57 23 23" stroke="${metal}" stroke-width="7" stroke-linecap="round"/><circle cx="42" cy="41" r="28" fill="#163c7970" stroke="#15488b" stroke-width="8"/><circle cx="42" cy="41" r="28" fill="#f1ffff6b" stroke="${metal}" stroke-width="6"/><path d="M29 41h26M42 28v26" fill="none" stroke="white" stroke-width="5.6" stroke-linecap="round"/><path d="M24 30q4-8 16-10" fill="none" stroke="#ffffffc0" stroke-width="3" stroke-linecap="round"/>`,
      colorpicker:()=>`${plate(metal)}<circle cx="35" cy="37" r="20" fill="#ff544c"/><circle cx="35" cy="64" r="20" fill="#36c478" opacity=".91"/><circle cx="58" cy="55" r="21" fill="#1e78ff" opacity=".95"/><path d="M25 79 31 65 65 31l9 9-35 34z" fill="#ffffffc9" stroke="#2b344b" stroke-width="2"/><path d="m25 79 7-13 12-11 5 5-11 11z" fill="#1068e9"/><path d="m56 35 19-17q9-6 13 3t-5 15L69 48z" fill="${black}"/><path d="M52 32 75 55" stroke="#303949" stroke-width="8" stroke-linecap="round"/>`,
      voiceover:()=>`${plate(blue)}<circle cx="33" cy="29" r="12" fill="white"/><path d="M14 69q1-22 19-22t20 22v8H14z" fill="white"/><path d="M59 39q12 11 0 22m9-31q21 21 0 41m9-50q32 29 0 58" stroke="white" stroke-width="4.3" stroke-linecap="round" fill="none"/>`,
      fontbook:()=>`<rect x="14" y="8" width="73" height="85" rx="9" fill="#173579"/><rect x="16" y="78" width="68" height="12" rx="5" fill="${metal}"/><rect x="14" y="5" width="73" height="79" rx="8" fill="${blue}"/><path d="M22 6v77" stroke="#103b8266" stroke-width="3"/><text x="27" y="62" font-family="Georgia,serif" font-size="47" fill="white">Aa</text><path d="M62 81h12v15l-6-5-6 5z" fill="#f49038"/>`,
      migration:()=>`${screen(5,9,sky)}${screen(36,47,blue)}<path d="M12 61v14h16m-7-8 8 8-8 8M88 37V22H72m8-8-8 8 8 8" stroke="#41bd77" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`,
      directory:()=>`${plate(black)}<path d="M50 32v19M23 67V49h54v18M50 49v18" stroke="#f4fbff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" fill="none"/><rect x="36" y="17" width="28" height="20" rx="5" fill="${metal}"/>${[13,40,67].map(x=>`<rect x="${x}" y="62" width="20" height="18" rx="4" fill="${sky}" stroke="#ecf8ff"/>`).join('')}`,
      airport:()=>`${plate(sky)}<path d="M17 29q33-28 66 0M26 39q24-20 48 0M35 49q15-12 30 0" fill="none" stroke="white" stroke-width="6.5" stroke-linecap="round"/><circle cx="50" cy="57" r="5" fill="white"/><rect x="16" y="67" width="68" height="18" rx="8" fill="${metal}"/><rect x="17" y="66" width="66" height="11" rx="6" fill="white"/><circle cx="50" cy="78" r="3.2" fill="#1abc62"/>`,
    };
    return `<svg xmlns="http://www.w3.org/2000/svg" aria-hidden="true" viewBox="0 0 100 100"><defs>${gradient('b','#54bcff','#1044c8')}${gradient('m','#fff','#acbacb')}${gradient('s','#51dbdf','#216be9')}${gradient('d','#54657e','#101624')}</defs>${bodies[id]()}</svg>`;
  }
  const button=(name,label,arg='',primary=false)=>`<button class="at-button${primary?' at-primary':''}" data-at="${name}" data-arg="${esc(arg)}">${esc(label)}</button>`;
  const launch=(id,label,p=false)=>button('launch',label,id,p);
  const title=(label,note='')=>`<div class="at-title"><h2>${esc(label)}</h2><p>${esc(note)}</p></div>`;
  const empty=(app,name,note)=>`<div class="at-empty">${art(app)}${title(name,note)}</div>`;
  const opts=entries=>entries.map(([value,name])=>`<option value="${esc(value)}">${esc(name)}</option>`).join('');
  const info=rows=>`<dl class="at-pairs">${rows.map(([k,v])=>`<div><dt>${esc(k)}</dt><dd>${esc(v==null||v===''?'—':v)}</dd></div>`).join('')}</dl>`;
  const query=()=>`<label class="at-search">${icon('search',15)}<input type="search" placeholder="搜索" aria-label="搜索" spellcheck="false"></label>`;
  const size=n=>{
    const power=Math.max(0,Math.min(4,Math.floor(Math.log(Math.max(1,n))/Math.log(1024))));
    return (n/1024**power).toLocaleString('zh-CN',{maximumFractionDigits:2})+' '+['B','KB','MB','GB','TB'][power];
  };
  const errorText=e=>String(e?.message||e);
  function frame(root,id){
    root.innerHTML=`<section class="at-shell" data-assistant="${id}"><header data-drag>${traffic()}<strong>${names[id][0]}</strong><div class="at-actions"></div></header>
      <main></main><footer><span role="status"></span><div></div></footer></section>`;
    const get=s=>root.querySelector(s);
    const status=get('footer span'),shell=get('.at-shell');
    let gone=false,token=0;
    const dispose=[];
    const c={root,id,get,shell,tools:get('.at-actions'),main:get('main'),more:get('footer div'),
      status:msg=>{status.textContent=msg;},gone:()=>gone,dispose:fn=>dispose.push(fn),
      async run(task,commit,message='正在读取…'){
        const request=++token;
        shell.setAttribute('aria-busy','true');c.status(message);
        try{
          const answer=await task();
          if(!gone&&request===token){c.status('');commit(answer);}
        }catch(e){if(!gone&&request===token){c.status(errorText(e));toast(errorText(e));}}
        finally{if(request===token)shell.setAttribute('aria-busy','false');}
      },
      actions:{
        launch:async target=>{
          try{await rpc('assist.open',{target,confirmed:true});}
          catch(e){if(!gone)toast(errorText(e));}
        },
        finder:key=>openApp('finder',key),
      },
    };
    root.addEventListener('click',e=>{
      const b=e.target.closest('[data-at]');
      if(b&&!b.disabled)c.actions[b.dataset.at]?.(b.dataset.arg,b);
    });
    root.addEventListener('dispose',()=>{gone=true;token++;dispose.forEach(fn=>fn());},{once:true});
    root.addEventListener('keydown',e=>{
      if(e.key==='F5'&&c.actions.reload){e.preventDefault();e.stopPropagation();c.actions.reload();}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'&&get('.at-search input')){
        e.preventDefault();e.stopPropagation();get('.at-search input').focus();
      }
    });
    return c;
  }

  // Countdown is created only by an explicit click. Leaving the window stops it.
  function countdown(c,seconds,action,update){
    const until=Date.now()+seconds*1000;
    let timer;
    function cancel(){
      clearTimeout(timer);
      update(0);
    }
    function tick(){
      if(c.gone()||c.root.hidden){cancel();return;}
      const remain=Math.ceil((until-Date.now())/1000);
      if(remain<=0){cancel();action();return;}
      update(remain);timer=setTimeout(tick,200);
    }
    tick();return cancel;
  }

  // Screenshot and image magnification share a user-provided canvas. Browser
  // clipboard contents are read only as part of the user's own paste event.
  function imageTool(c){
    const shot=c.id==='screenshot';
    let scale=1,loaded=false,counting=false,cancel=null,revision=0;
    c.tools.innerHTML=shot?`<select aria-label="截屏延时">${opts([[0,'无延时'],[3,'3 秒'],[5,'5 秒'],[10,'10 秒']])}</select>
      ${button('snip','选取屏幕区域','',true)}${button('save','保存 PNG')}`:
      `${launch('magnifierSettings','放大镜设置…')}${launch('magnify','启动系统放大镜',true)}`;
    c.main.innerHTML=`<div class="at-image">
      <div class="at-image-controls">${button('file','打开图片…')}<input type="file" accept="image/png,image/jpeg,image/webp,image/bmp" hidden>
      <div class="at-zoom">${button('out','−')}<output>适合窗口</output>${button('in','＋')}${button('fit','适合')}${button('actual','100%')}</div></div>
      <div class="at-stage" tabindex="0" aria-label="图片预览">
        ${empty(c.id,shot?'截取屏幕，或粘贴图片':'放大图片中的细节',shot?'启动系统框选，完成后回来按 Ctrl + V。保存时会在独立图片文件夹中新建 PNG。':'打开本地图片或按 Ctrl + V 粘贴，可滚轮缩放、拖动查看。要放大整个桌面，请使用系统放大镜。')}
        <canvas hidden></canvas></div></div>`;
    c.more.innerHTML=shot?button('finder','打开图片文件夹','pictures')+launch('snippingTool','截图工具…'):'<small>Windows + 加号放大 · Windows + Esc 退出</small>';
    const stage=c.get('.at-stage'),canvas=c.get('canvas'),file=c.get('input[type="file"]'),output=c.get('output');
    const capture=shot?c.get('[data-at="snip"]'):null,save=shot?c.get('[data-at="save"]'):null;
    const update=()=>{
      if(save)save.disabled=!loaded;
      c.get('.at-zoom').hidden=!loaded;
    };
    update();c.status('未打开图片');
    const zoom=(to,px=stage.clientWidth/2,py=stage.clientHeight/2)=>{
      if(!loaded)return;
      const before=scale;
      scale=Math.min(16,Math.max(.025,to));
      canvas.style.width=canvas.width*scale+'px';
      canvas.style.height=canvas.height*scale+'px';
      canvas.style.imageRendering=scale>2?'pixelated':'auto';
      stage.scrollLeft=(stage.scrollLeft+px)*scale/before-px;
      stage.scrollTop=(stage.scrollTop+py)*scale/before-py;
      output.textContent=Math.round(scale*100)+'%';
    };
    c.actions.fit=()=>zoom(Math.min(1,Math.max(1,stage.clientWidth-16)/canvas.width,Math.max(1,stage.clientHeight-16)/canvas.height));
    c.actions.actual=()=>zoom(1);c.actions.in=()=>zoom(scale*1.35);c.actions.out=()=>zoom(scale/1.35);
    const show=async blob=>{
      if(!blob)return;
      if(!/^image\/(png|jpeg|webp|bmp)$/i.test(blob.type)||blob.size>32*1024*1024){toast('请选择 32 MB 以内的 PNG、JPEG、WebP 或 BMP 图片');return;}
      const current=++revision;
      try{
        const bitmap=await createImageBitmap(blob);
        try{
          if(c.gone()||current!==revision)return;
          if(bitmap.width*bitmap.height>40000000||Math.max(bitmap.width,bitmap.height)>32768)throw Error('这张图片的像素尺寸过大。');
          canvas.width=bitmap.width;canvas.height=bitmap.height;
          canvas.getContext('2d').drawImage(bitmap,0,0);
          c.get('.at-empty').hidden=true;canvas.hidden=false;loaded=true;update();c.actions.fit();
          c.status(`${canvas.width} × ${canvas.height} 像素 · ${size(blob.size)}`);
        }finally{bitmap.close();}
      }catch(e){if(!c.gone())toast(errorText(e));}
    };
    c.actions.file=()=>file.click();
    file.addEventListener('change',()=>{show(file.files?.[0]);file.value='';});
    const paste=e=>{
      if(c.root.hidden||!c.root.classList.contains('front'))return;
      const image=Array.from(e.clipboardData?.files||[]).find(b=>b.type.startsWith('image/'));
      if(image){e.preventDefault();show(image);}
    };
    document.addEventListener('paste',paste);
    stage.addEventListener('wheel',e=>{
      if(!loaded)return;
      e.preventDefault();e.stopPropagation();
      const bounds=stage.getBoundingClientRect();
      zoom(scale*(e.deltaY<0?1.18:1/1.18),e.clientX-bounds.left,e.clientY-bounds.top);
    },{passive:false});
    let drag;
    stage.addEventListener('pointerdown',e=>{
      if(loaded&&e.button===0){drag=[e.clientX+stage.scrollLeft,e.clientY+stage.scrollTop];stage.setPointerCapture(e.pointerId);}
    });
    stage.addEventListener('pointermove',e=>{if(drag){stage.scrollLeft=drag[0]-e.clientX;stage.scrollTop=drag[1]-e.clientY;}});
    stage.addEventListener('lostpointercapture',()=>{drag=null;});
    if(shot){
      c.actions.snip=()=>{
        if(counting){cancel();return;}
        cancel=countdown(c,Number(c.get('select').value),()=>{
          c.status('完成截图后，返回此窗口按 Ctrl + V。');
          c.actions.launch('snip');
        },n=>{counting=n>0;capture.textContent=counting?'取消 · '+n+' 秒':'选取屏幕区域';});
      };
      c.actions.save=async()=>{
        if(!loaded||save.disabled)return;
        save.disabled=true;
        try{
          const encoded=canvas.toDataURL('image/png').split(',')[1];
          if(!encoded||encoded.length>44739244)throw Error('图片超过 32 MB，无法保存。');
          const result=await rpc('assist.save',{bytes:encoded,confirmed:true});
          if(!c.gone())c.status('已保存到图片 · '+result.name);
        }catch(e){if(!c.gone())toast(errorText(e));}
        finally{save.disabled=false;}
      };
    }
    c.dispose(()=>{cancel?.();document.removeEventListener('paste',paste);canvas.width=canvas.height=0;});
  }

  function colorValues(hex){
    const int=parseInt(hex.slice(1),16);
    const rgb=[int>>16,(int>>8)&255,int&255],v=rgb.map(x=>x/255);
    const [r,g,b]=v,max=Math.max(...v),min=Math.min(...v),d=max-min,l=(max+min)/2;
    const h=d===0?0:max===r?((g-b)/d+6)%6:max===g?(b-r)/d+2:(r-g)/d+4;
    const s=d===0?0:d/(1-Math.abs(2*l-1));
    const linear=v.map(ch=>ch<=.04045?ch/12.92:((ch+.055)/1.055)**2.4);
    const luminance=.2126*linear[0]+.7152*linear[1]+.0722*linear[2];
    return {HEX:hex,RGB:'rgb('+rgb.join(', ')+')',HSL:`hsl(${Math.round(h*60)%360}, ${Math.round(s*100)}%, ${Math.round(l*100)}%)`,
      '与白色对比度':(1.05/(luminance+.05)).toFixed(2)+' : 1','与黑色对比度':((luminance+.05)/.05).toFixed(2)+' : 1'};
  }
  function colors(c){
    let hex='',controller,cancel,active=false;
    const history=[];
    c.tools.innerHTML=button('pick','从屏幕取色','',true);
    c.main.innerHTML=`<div class="at-color"><div><div class="at-chip">${art('colorpicker')}</div>
      <label class="at-hex">HEX<input type="text" spellcheck="false" maxlength="7" placeholder="#RRGGBB"></label></div>
      <div class="at-values"></div></div>`;
    const text=c.get('.at-hex input'),chip=c.get('.at-chip'),values=c.get('.at-values'),picker=c.get('[data-at="pick"]');
    c.more.classList.add('at-history');
    const render=value=>{
      if(!/^#[a-f0-9]{6}$/i.test(value)){toast('请输入六位十六进制颜色值');text.value=hex;return;}
      hex=value.toUpperCase();text.value=hex;
      chip.style.background=hex;chip.innerHTML='';
      const data=colorValues(hex);
      values.innerHTML=title('颜色值','按 sRGB 计算')+info(Object.entries(data))+`<div class="at-row">${['HEX','RGB','HSL'].map(k=>button('copy','复制 '+k,k)).join('')}</div>`;
      if(history.includes(hex))history.splice(history.indexOf(hex),1);
      history.unshift(hex);history.splice(10);
      c.more.innerHTML=history.map(h=>`<button data-at="history" data-arg="${h}" style="background:${h}" title="${h}" aria-label="${h}"></button>`).join('');
      c.status('最近取色仅保留在此窗口');
    };
    c.actions.history=render;
    c.actions.copy=async key=>{
      if(!hex)return;
      try{await navigator.clipboard.writeText(colorValues(hex)[key]);c.status('已复制 '+key);}
      catch{toast('剪贴板不可用，请选中颜色值手动复制');}
    };
    text.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();text.blur();}});
    text.addEventListener('change',()=>render('#'+text.value.trim().replace(/^#/,'')));
    const timed=()=>{
      if(active){cancel?.();return;}
      cancel=countdown(c,3,()=>c.run(()=>rpc('assist.pixel',{confirmed:true}),rgb=>{
        render('#'+rgb.map(v=>v.toString(16).padStart(2,'0')).join(''));
      },'正在读取指针下的一个像素…'),n=>{
        active=n>0;picker.textContent=active?'取消 · '+n+' 秒':'从屏幕取色';
        c.status(active?'将指针移到目标像素上。':'');
      });
    };
    c.actions.pick=async()=>{
      if(active){cancel?.();return;}
      if(!window.EyeDropper){timed();return;}
      controller=new AbortController();
      try{
        const answer=await new window.EyeDropper().open({signal:controller.signal});
        if(!c.gone())render(answer.sRGBHex);
      }catch(e){if(!c.gone()&&e.name!=='AbortError')toast('屏幕取色不可用，请使用定时取色。');}
    };
    c.actions.timed=timed;
    if(window.EyeDropper)c.tools.insertAdjacentHTML('afterbegin',button('timed','定时取色'));
    values.innerHTML=title('选取一个颜色','选择屏幕上的像素，或在左侧输入六位 HEX 色值。');
    c.status('定时取色会在 3 秒后读取指针下的一个像素');
    c.dispose(()=>{controller?.abort();cancel?.();});
  }

  function voice(c){
    const synth=window.speechSynthesis;
    c.tools.innerHTML=launch('narratorSettings','讲述人设置…')+launch('narrate','启动讲述人',true);
    c.main.innerHTML=`<div class="at-pad at-voice">
      <div class="at-banner">${art('voiceover')}${title('语音试听','使用本机语音朗读选定文本。试听参数不会更改 Windows 讲述人设置。')}</div>
      <label class="at-choice">语音<select aria-label="本地语音"></select></label>
      <div class="at-sliders">${[['rate','语速',50,200,100],['pitch','音调',50,150,100],['volume','音量',0,100,75]].map(([key,label,min,max,value])=>`<label>${label}<input type="range" min="${min}" max="${max}" value="${value}" data-speech="${key}"><output>${value}%</output></label>`).join('')}</div>
      <textarea maxlength="1200" aria-label="试听文本" spellcheck="false">你好，欢迎使用旁白实用工具。选择一种本地语音，试试适合自己的朗读速度。</textarea>
      <div class="at-row">${button('speak','朗读','',true)}${button('stop','停止')}</div></div>`;
    const list=c.get('.at-choice select'),play=c.get('[data-at="speak"]'),stop=c.get('[data-at="stop"]');
    let voices=[],reading=null;
    const load=()=>{
      const previous=voices[list.selectedIndex]?.voiceURI;
      voices=(synth?.getVoices()||[]).filter(v=>v.localService===true);
      list.innerHTML=voices.length?opts(voices.map((v,i)=>[i,v.name+' · '+v.lang])):'<option>没有可用的本地语音</option>';
      const index=voices.findIndex(v=>previous?v.voiceURI===previous:/^zh/i.test(v.lang));
      list.selectedIndex=Math.max(index,0);
      list.disabled=!voices.length;play.disabled=!voices.length||!!reading;stop.disabled=!reading;
      c.status(voices.length?voices.length+' 种本地语音':'可在 Windows 讲述人设置中添加语音。');
    };
    const slider=k=>c.get('[data-speech="'+k+'"]');
    ['rate','pitch','volume'].forEach(k=>slider(k).addEventListener('input',()=>{
      slider(k).nextElementSibling.textContent=slider(k).value+'%';
    }));
    c.actions.stop=()=>{if(reading){reading=null;synth.cancel();load();}};
    c.actions.speak=()=>{
      const input=c.get('textarea'),sample=(input.value.slice(input.selectionStart,input.selectionEnd)||input.value).trim();
      const selected=voices[list.selectedIndex];
      if(!sample||!selected||reading)return;
      const task=new SpeechSynthesisUtterance(sample);
      task.voice=selected;task.lang=selected.lang;
      task.rate=slider('rate').value/100;task.pitch=slider('pitch').value/100;task.volume=slider('volume').value/100;
      task.onend=task.onerror=e=>{
        if(reading!==task||c.gone())return;
        reading=null;load();
        if(e.type==='error')c.status('此语音暂时不可用，可尝试其他本地语音。');
      };
      reading=task;play.disabled=true;stop.disabled=false;c.status('正在朗读…');synth.speak(task);
    };
    load();synth?.addEventListener('voiceschanged',load);
    c.dispose(()=>{synth?.removeEventListener('voiceschanged',load);c.actions.stop();});
  }

  function fontBook(c){
    let fonts=[],current=null,filter='all',styles=[];
    const favorite=new Set();
    try{for(const n of JSON.parse(localStorage.getItem('nearlyMac.fonts.favorites')||'[]'))favorite.add(n);}catch{}
    c.tools.innerHTML=query()+launch('fonts','管理字体…');
    c.main.innerHTML=`<div class="at-split at-font">
      <aside><select aria-label="字体范围">${opts([['all','所有字体'],['favorite','个人收藏']])}</select><div class="at-list"></div></aside>
      <section><div class="at-font-head"></div><div class="at-style">
        <select aria-label="字形样式"></select><input type="range" min="12" max="120" value="44" aria-label="预览字号"><output>44 px</output></div>
        <textarea spellcheck="false" aria-label="字体预览文本">山高水长，日月星辰。\nThe quick brown fox jumps over the lazy dog.\n0123456789</textarea>
        <small>点按上方文字可编辑。字体缺少字符时，Windows 会使用替代字体。</small>
      </section></div>`;
    const list=c.get('.at-list'),search=c.get('.at-search input'),scope=c.get('aside select'),header=c.get('.at-font-head');
    const selector=c.get('.at-style select'),sample=c.get('textarea'),slider=c.get('input[type="range"]');
    const preview=()=>{
      const style=styles[selector.selectedIndex];
      sample.style.fontStyle=style?.italic?'italic':'normal';
      sample.style.fontWeight=String(style?.weight||400);
      sample.style.fontSize=slider.value+'px';
      c.get('output').textContent=slider.value+' px';
    };
    slider.addEventListener('input',preview);selector.addEventListener('change',preview);
    const render=()=>{
      const q=search.value.trim().toLowerCase(),prev=list.scrollTop;
      let count=0;
      list.innerHTML=fonts.map((font,i)=>{
        if((filter==='favorite'&&!favorite.has(font.name))||![font.name,...font.scripts].join(' ').toLowerCase().includes(q))return '';
        count++;
        return `<button data-at="font" data-arg="${i}" aria-pressed="${font===current}" title="${esc(font.name)}"><span>${esc(font.name)}</span>${favorite.has(font.name)?'★':''}</button>`;
      }).join('')||'<p class="at-note">没有匹配的字体</p>';
      list.scrollTop=prev;c.status(count+' 个字体系列');
    };
    const heading=()=>{
      header.innerHTML=title(current.name,[current.kind,...current.scripts].join(' · '))+button('favorite',favorite.has(current.name)?'★ 已收藏':'☆ 收藏');
    };
    c.actions.favorite=()=>{
      if(!current)return;
      if(favorite.has(current.name))favorite.delete(current.name);else favorite.add(current.name);
      try{localStorage.setItem('nearlyMac.fonts.favorites',JSON.stringify([...favorite]));}catch{toast('无法保存收藏，本次窗口内仍可使用');}
      heading();render();
    };
    c.actions.font=i=>{
      current=fonts[i];if(!current)return;
      heading();render();
      sample.style.fontFamily=JSON.stringify(current.name)+',sans-serif';
      styles=[];selector.innerHTML='<option>常规</option>';preview();
      c.run(()=>rpc('assist.styles',{name:current.name}),rows=>{
        styles=rows;
        selector.innerHTML=opts(styles.map((s,i)=>[i,s.name||s.weight+(s.italic?' 斜体':'')]))||'<option>默认</option>';
        selector.selectedIndex=Math.max(0,styles.findIndex(s=>s.weight===400&&!s.italic));
        preview();render();
      });
    };
    c.actions.reload=()=>c.run(()=>rpc('assist.fonts'),all=>{
      fonts=all;render();
      const active=fonts.findIndex(f=>f.name===(current?.name||'Microsoft YaHei UI'));
      if(fonts.length)c.actions.font(Math.max(0,active));else header.innerHTML=title('未读取到字体');
    });
    scope.addEventListener('change',()=>{filter=scope.value;render();});
    search.addEventListener('input',render);
    c.more.innerHTML=button('reload','刷新');
    c.actions.reload();
  }

  const folders=[['documents','文稿'],['pictures','图片'],['music','音乐'],['videos','影片'],['downloads','下载'],['desktop','桌面']];
  function migration(c){
    let chosen=null,busy=false,target='documents',last=null;
    const render=()=>{
      const files=chosen?.files,total=files?.reduce((a,b)=>a+b.size,0)||0;
      const view=files?`<div class="at-files">${files.map(f=>`<div><span>${esc(f.name)}</span><small>${size(f.size)}</small></div>`).join('')}</div>`:
        last?`<div class="at-results"><strong>已复制 ${last.names.length} 个文件${last.failed?'，失败 '+last.failed+' 个':''}</strong>
          <div class="at-files">${[...last.errors,...last.names].map(name=>`<div>${esc(name)}</div>`).join('')}</div></div>`:
        `<div class="at-picker">${button('choose','选择要复制的文件…','',true)}<span>可同时选择多个本机文件，单次最多 1,024 个。</span></div>`;
      c.main.innerHTML=`<div class="at-pad at-migrate">
        <div class="at-banner">${art('migration')}${title('把文件复制到独立资料库','原文件保留在原处。遇到同名文件时，新副本会自动编号。')}</div>
        ${view}
        <div class="at-row"><label>复制到 <select aria-label="独立资料库目标文件夹">${opts(folders)}</select></label>
        ${(files||last)?button('choose','重新选择…'):''}${files?button('copy','确认复制 '+files.length+' 个文件','',true):''}
        ${last?.names.length?button('finder','查看副本',last.folder,true):''}</div></div>`;
      const select=c.get('select');select.value=target;
      select.addEventListener('change',()=>{target=select.value;});
      c.status(files?files.length+' 个文件 · '+size(total):'只复制文件，不迁移帐户或系统设置');
    };
    const reset=()=>{
      if(chosen)rpc('assist.clear',{id:chosen.id}).catch(()=>{});
      chosen=null;
    };
    c.actions.choose=async()=>{
      if(busy)return;
      busy=true;
      try{
        const picked=await rpc('assist.choose',{confirmed:true});
        if(!picked)return;
        chosen=picked;last=null;
        if(c.gone())reset();else render();
      }catch(e){if(!c.gone())toast(errorText(e));}
      finally{busy=false;}
    };
    c.actions.copy=async()=>{
      if(busy||!chosen)return;
      busy=true;
      const destination=target;
      c.main.querySelectorAll('button,select').forEach(el=>{el.disabled=true;});
      c.status('正在复制到独立资料库，请稍候…');
      try{
        const result=await rpc('assist.migrate',{id:chosen.id,target:destination,confirmed:true});
        last={...result,folder:destination};
      }catch(e){if(!c.gone())toast(errorText(e));}
      finally{busy=false;chosen=null;if(!c.gone())render();}
    };
    c.dispose(reset);render();
  }

  function directory(c){
    let details=null;
    c.tools.innerHTML=query()+button('reload','刷新');
    const input=c.get('.at-search input');
    input.placeholder='查找属性或值';
    const render=()=>{
      if(!details)return;
      const d=details;
      const groups=[['本机身份',[['计算机名',d.computer],['DNS 主机名',d.host],['当前用户名',d.user]]],
        ['目录成员身份',[['加入类型',d.membership],['域或工作组名',d.group],['DNS 后缀',d.domain]]]];
      const q=input.value.trim().toLowerCase();
      const cards=groups.map(([name,rows])=>{
        const filtered=rows.filter(pair=>(name+' '+pair.join(' ')).toLowerCase().includes(q));
        return filtered.length?`<article class="at-card"><h3>${esc(name)}</h3>${info(filtered)}</article>`:'';
      }).join('');
      c.main.innerHTML=`<div class="at-pad"><div class="at-banner">${art('directory')}${title(d.computer||'此电脑','本机目录信息 · 只读')}</div>
        ${cards||'<p class="at-note">没有符合条件的属性。</p>'}</div>`;
      c.status('仅查询本机身份和域加入状态，不连接远程目录。');
    };
    c.actions.reload=()=>c.run(()=>rpc('assist.directory'),value=>{details=value;render();});
    input.addEventListener('input',render);c.actions.reload();
  }
  function airport(c){
    let radios=[],adapters=[],current=0,selected=-1,notice='';
    c.tools.innerHTML=query()+button('reload','刷新');
    c.more.innerHTML=launch('wifi','Wi-Fi 设置…');
    c.main.innerHTML=`<div class="at-split at-air"><aside><select aria-label="无线适配器"></select><div class="at-list"></div></aside><section></section></div>`;
    const list=c.get('.at-list'),panel=c.get('.at-air section'),search=c.get('.at-search input'),selector=c.get('aside select');
    search.placeholder='搜索无线网络';
    const bars=signal=>`<span class="at-bars" aria-hidden="true">${[1,2,3,4,5].map(i=>`<i style="height:${3*i}px;opacity:${signal>(i-1)*20?1:.2}"></i>`).join('')}</span>`;
    const render=()=>{
      const radio=radios[current],networks=radio?.networks||[];
      const q=search.value.trim().toLowerCase();
      const adapter=adapters.find(item=>item.description===radio?.name)||(adapters.length===1&&radios.length<=1?adapters[0]:null);
      const n=networks[selected];
      selector.hidden=radios.length<2;
      list.innerHTML=networks.map((x,i)=>String(x.ssid).toLowerCase().includes(q)?
        `<button data-at="network" data-arg="${i}" aria-pressed="${selected===i}">${bars(x.signal)}<span><bdi>${esc(x.ssid||'隐藏的网络')}</bdi></span>${x.active?'✓':''}</button>`:'').join('')||
        '<p class="at-note">没有可见网络</p>';
      const active=networks.find(x=>x.active);
      const label=active?.ssid||(radio?.connected?'Wi-Fi 已连接':radio?'Wi-Fi 未连接':'无线网络');
      const sig=Number.isFinite(n?.signal)?n.signal+'%':'—';
      const row=n?`<article class="at-card">${title(n.ssid||'隐藏的网络',n.active?'当前连接':'附近网络')}
        <div class="at-signal"><progress max="100" value="${n.signal}"></progress><span>${sig}</span></div>
        ${info([['安全性',n.secure?'启用了安全保护':'开放式网络'],['已存储配置',n.saved?'是':'否'],['Windows 报告可连接',n.available?'是':'否']])}</article>`:'';
      const details=adapter?`<article class="at-card"><h3>本机无线接口</h3>${info([
        ['名称',adapter.name],['连接状态',adapter.up?'已连接':'未连接'],
        ['接收链路速率',adapter.speed>0?(adapter.speed/1e6).toLocaleString('zh-CN',{maximumFractionDigits:2})+' Mbps':'—'],
        ['地址',(adapter.addresses||[]).join('、')],['网关',(adapter.gateways||[]).join('、')],['DNS',(adapter.dns||[]).join('、')],['MTU',adapter.mtu],
      ])}</article>`:'';
      panel.innerHTML=`<div class="at-banner">${art('airport')}${title(label,radio?.name||adapter?.description||'未检测到无线适配器')}</div>
        ${radio?.error||notice?`<p class="at-note">${esc(radio?.error||notice)}</p>`:''}${row}${details}`;
      c.status('本机 Wi-Fi · '+networks.length+' 个可见网络 · 只读');
    };
    const select=()=>{
      const i=radios[current]?.networks.findIndex(n=>n.active)??-1;
      selected=i>=0?i:0;render();
    };
    c.actions.network=i=>{selected=Number(i);render();};
    c.actions.reload=()=>c.run(()=>Promise.allSettled([rpc('network.wifi'),rpc('network.adapters')]),([wl,ifaces])=>{
      const previous=radios[current]?.id;
      radios=wl.value||[];adapters=(ifaces.value||[]).filter(x=>x.kind==='Wi-Fi');
      notice=[wl.reason?.message,ifaces.reason?.message].filter(Boolean).join(' · ');
      current=Math.max(0,radios.findIndex(r=>r.id===previous));
      selector.innerHTML=opts(radios.map((r,i)=>[i,r.name]));selector.value=String(current);
      select();
    });
    selector.addEventListener('change',()=>{current=Number(selector.value);select();});
    search.addEventListener('input',render);
    c.actions.reload();
  }

  const mounts={screenshot:imageTool,magnifier:imageTool,colorpicker:colors,voiceover:voice,fontbook:fontBook,migration,directory,airport};
  window.assistantApps=Object.fromEntries(Object.entries(names).map(([id,[name,width,height,keywords]])=>[id,{
    name,width,height,keywords,icon:()=>art(id),mount(root,initial){mounts[id](frame(root,id),initial);}
  }]));
})();
