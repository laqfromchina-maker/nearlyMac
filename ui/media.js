'use strict';

// Local File objects stay in the window that imported them. No upload or
// filesystem writes. Blob URLs are released on removal and window close.
(() => {
  const shapes = {
    note:'M9 17V6L20 3v12M9 10l11-3M9 17.5c0 3.7-6.5 4.7-6.5 1 0-3.1 6.5-4.1 6.5-1ZM20 15c0 3.7-6.5 4.7-6.5 1 0-3.1 6.5-4.1 6.5-1Z',
    heart:'M12 21 3.2 12.2a5.8 5.8 0 0 1 8.2-8.1l.6.7.6-.7a5.8 5.8 0 0 1 8.2 8.1Z',
    loop:'M19 6H7a5 5 0 0 0-5 5v2m14-10 4 3-4 3M5 18h12a5 5 0 0 0 5-5v-2m-14 4-4 3 4 3',
    play:'M6 4Q6 2 8 3L21 11Q23 12 21 13L8 21Q6 22 6 20Z',
    pause:'M5 3h5v18H5zM14 3h5v18h-5z',
    prev:'M3 4h3v16H3zM20 5V19Q20 21 18 20L6 13Q5 12 6 11L18 4Q20 3 20 5Z',
    next:'M18 4h3v16h-3zM4 5V19Q4 21 6 20L18 13Q19 12 18 11L6 4Q4 3 4 5Z',
    minus:'M5 12h14',
  };
  function glyph(id,size=18) {
    if (!shapes[id]) return icon(id,size);
    const paint = ['play','pause','next','prev'].includes(id) ? 'fill="currentColor"' :
      'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
    return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" ${paint} aria-hidden="true"><path d="${shapes[id]}"/></svg>`;
  }
  const action = (key,title,id,size) => `<button type="button" class="md-action" data-md="${key}" title="${title}" aria-label="${title}">${glyph(id || key,size)}</button>`;
  const ellipsis = s => `<span class="md-cut" title="${esc(s)}">${esc(s)}</span>`;
  function panel(root,type,tools,content) {
    const music = type === 'music', label = music ? '歌曲' : '照片';
    const files = music ? 'audio/*,.mp3,.wav,.aac,.m4a,.flac,.ogg,.opus' : 'image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp';
    root.innerHTML = `<section class="md-shell md-${type}">
      <aside class="md-side">
        <header data-drag>${traffic()}${action('fold','切换边栏','window',19)}</header>
        <label>${icon('search',15)}<input type="search" placeholder="搜索" aria-label="在资料库中搜索"></label>
        <small>资料库</small>
        <button data-md="browse">${icon('layers')}${music ? 'Music' : 'Pictures'}</button>
        <button data-md="all" aria-pressed="true">${glyph(music ? 'note' : 'picture')}全部${label}</button>
        <button data-md="likes">${glyph('heart')}个人收藏</button>
        <small>本地文件</small>
        <button data-md="add">${icon('plus')}添加${label}…</button>
        <input type="file" accept="${files}" multiple hidden>
        <div class="md-count"></div>
      </aside>
      <main class="md-main">
        <header data-drag>${tools}</header>
        <div class="md-directory" hidden></div>
        <div class="md-content" hidden>${content}</div>
        <div class="md-empty"></div>
      </main>
    </section>`;
    const find = sel => root.querySelector(sel);
    const part = name => find('.md-' + name);
    const button = name => find('[data-md="' + name + '"]');
    const picker = find('[type=file]'), search = find('[type=search]');
    const state = {items:[], shown:[], current:null, likes:false, disposed:false,find,part,button};

    const directory = part('directory'), rootKey = music ? 'music' : 'pictures';
    let dir = null, parents = [], browseToken = 0, visible = [], loading = false;
    function listDirectory() {
      if (!dir || directory.hidden) return;
      const term = search.value.toLowerCase().trim();
      const media = music ? /\.(mp3|wav|aac|m4a|flac|ogg|opus)$/i : /\.(jpe?g|jfif|png|webp|gif|avif|bmp|ico)$/i;
      visible = dir.entries.filter(row => (row.dir || media.test(row.name)) && row.name.toLowerCase().includes(term));
      visible.sort((a,b) => Number(b.dir)-Number(a.dir) || a.name.localeCompare(b.name,'zh-CN',{numeric:true}));
      const rows = visible.map((file,i) => `<button data-index="${i}" data-md="local" class="md-local-row">
        ${glyph(file.dir ? 'layers' : music ? 'note' : 'picture',20)}
        ${ellipsis(file.name)}
        <small>${file.dir ? '文件夹' : (file.size/1048576).toFixed(1)+' MB'}</small>
        ${icon(file.dir ? 'right' : 'plus',15)}</button>`).join('');
      directory.innerHTML = `<div class="md-dirhead">${action('up','上一级','left')}
        <strong class="md-cut" title="${esc(dir.path)}">${esc(dir.path.split('\\').pop())}</strong>
        ${action('refresh','刷新文件夹')}<button data-md="finder">在访达中打开</button></div>
        <div class="md-local-list">${rows || `<div class="md-empty"><div class="md-badge">${appIcon(type)}</div>
          <strong>${term ? '没有匹配的文件' : '还没有' + label}</strong>
          <p>${term ? '试试其他文件名' : '可在这个文件夹中放入' + label + '，也可从电脑添加。'}</p>
          <button data-md="add">选择${label}…</button></div>`}</div>
        <div class="md-local-path" title="${esc(dir.path)}">${esc(dir.path)}</div>`;
      button('up').disabled = !parents.length;
    }
    state.browse = async (path = rootKey, stack = []) => {
      const token = ++browseToken;
      state.library?.();
      search.value = '';
      for (const id of ['all','likes','browse']) button(id).setAttribute('aria-pressed',String(id === 'browse'));
      part('empty').hidden = part('content').hidden = true;
      if (!music) {
        button('back').hidden = button('like').hidden = true;
        button('play').disabled = button('more').disabled = button('less').disabled = find('.md-zoom input').disabled = true;
        part('photo-title').textContent = '照片';
      }
      directory.hidden = false;
      directory.textContent = '正在读取文件夹…';
      try {
        const result = await rpc('finder.list',{path,hidden:false});
        if (state.disposed || token !== browseToken) return;
        dir = result;
        parents = stack;
        listDirectory();
      } catch (e) {
        if (state.disposed || token !== browseToken) return;
        dir = null;
        directory.innerHTML = `<div class="md-empty"><strong>无法打开文件夹</strong>
          <p>${esc(e.message || e)}</p><button data-md="browse">返回资料库</button></div>`;
      }
    };
    async function addFromDirectory(index) {
      const entry = visible[index];
      if (!entry || loading) return;
      const path = dir.path.replace(/\\+$/g,'') + '\\' + entry.name;
      if (entry.dir) return state.browse(path,parents.concat(dir.path));
      const token = browseToken;
      let item = state.items.find(i => i.path === path && i.modified === entry.modified && i.size === entry.size);
      try {
        loading = true;
        directory.setAttribute('aria-busy','true');
        if (!item) {
          const result = await rpc('finder.preview',{path});
          if (state.disposed || token !== browseToken) return;
          if (result.kind !== (music ? 'audio' : 'image')) throw new Error('暂时无法读取这个文件。');
          const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(result.data) :
            Uint8Array.from(atob(result.data), c => c.charCodeAt(0));
          const url = URL.createObjectURL(new Blob([bytes],{type:result.mime}));
          item = {...entry, title:entry.name.replace(/\.[^.]+$/,''), path, url, like:false};
          state.items.push(item);
        }
        library(false);
        state.action(music ? 'track' : 'photo',state.shown.indexOf(item));
      } catch (e) {
        if (!state.disposed) toast((e.message || e) + ' 可通过“添加' + label + '”直接选择本地文件。');
      } finally {
        loading = false;
        directory.removeAttribute('aria-busy');
      }
    }
    function filter() {
      const term = search.value.toLowerCase().trim();
      state.shown = state.items.filter(x => (!state.likes || x.like) && x.name.toLowerCase().includes(term));
      button('all').setAttribute('aria-pressed',String(!state.likes));
      button('likes').setAttribute('aria-pressed',String(state.likes));
      part('count').textContent = state.items.length + (music ? ' 首歌曲' : ' 张照片');
      const empty = !state.shown.length;
      part('content').hidden = empty;
      part('empty').hidden = !empty;
      if (empty) {
        const heading = term ? '没有匹配的' + label : state.likes ? '还没有收藏' : music ? '添加你的音乐' : '浏览你的照片';
        const detail = term ? '试试其他文件名' : state.likes ? '点按心形图标，即可在这里快速找到它。' :
          music ? '选择一首或多首本地歌曲，创建播放队列。' : '添加本地照片，按顺序浏览或播放幻灯片。';
        part('empty').innerHTML = `<div class="md-badge">${appIcon(type)}</div><strong>${heading}</strong><p>${detail}</p>
          <button data-md="${term || state.likes ? 'all' : 'add'}">${term || state.likes ? '显示全部' : '选择' + label + '…'}</button>`;
      }
      state.draw();
    }
    state.filter = filter;
    function library(likes) {
      browseToken++;
      directory.hidden = true;
      button('browse').setAttribute('aria-pressed','false');
      state.likes = likes;
      search.value = '';
      state.library?.();
      filter();
    }
    picker.onchange = () => {
      if (state.disposed) return;
      const selected = Array.from(picker.files);
      picker.value = '';
      const valid = selected.filter(f => music ? f.type.startsWith('audio/') || /\.(mp3|wav|aac|m4a|flac|ogg|opus)$/i.test(f.name) :
        /\.(jpe?g|jfif|png|webp|gif|avif|bmp)$/i.test(f.name));
      if (selected.length > valid.length) toast('已跳过不支持的文件');
      if (!valid.length) return;
      state.items.push(...valid.map(file => ({
        name:file.name, title:file.name.replace(/\.[^.]+$/,''), url:URL.createObjectURL(file),
        size:file.size, like:false,
      })));
      library(false);
      state.added?.();
    };
    search.oninput = () => {
      if (!directory.hidden) return listDirectory();
      state.library?.(); filter();
    };
    state.command = (cmd, index) => {
      switch (cmd) {
        case 'browse': return state.browse();
        case 'refresh': return state.browse(dir?.path,parents);
        case 'finder': return openApp('finder',dir?.path || rootKey);
        case 'up': if (parents.length) return state.browse(parents[parents.length-1],parents.slice(0,-1)); return;
        case 'local': return addFromDirectory(index);
        case 'fold': return part('shell').classList.toggle('md-folded');
        case 'all': case 'likes': return library(cmd === 'likes');
        case 'add': return picker.click();
        case 'like': {
          const item = index == null ? state.current : state.shown[index];
          if (item) { item.like = !item.like; filter(); }
          return;
        }
        default: return state.action(cmd,index);
      }
    };
    root.mediaCommand = state.command;
    part('shell').addEventListener('click',e => {
      const b = e.target.closest('[data-md]');
      if (b) state.command(b.dataset.md,b.closest('[data-index]')?.dataset.index);
    });
    root.addEventListener('keydown',e => {
      if (e.isComposing || e.altKey) return;
      let cmd;
      if (e.ctrlKey && e.key.toLowerCase() === 'o') cmd = 'add';
      else if (e.ctrlKey && e.key.toLowerCase() === 'f') {
        part('shell').classList.remove('md-folded');
        search.focus();
        search.select();
      } else if (e.ctrlKey || e.target.closest('input')) return;
      else if (e.key === ' ' && !e.target.closest('button')) cmd = 'play';
      else if (e.key === 'ArrowLeft') cmd = 'prev';
      else if (e.key === 'ArrowRight') cmd = 'next';
      else if (e.key === 'Escape' && !music && state.current) cmd = 'back';
      else return;
      e.stopPropagation();
      e.preventDefault();
      if (cmd) state.command(cmd);
    });
    root.addEventListener('dispose',() => {
      state.disposed = true;
      state.stop();
      for (const item of state.items) URL.revokeObjectURL(item.url);
    },{once:true});
    return state;
  }

  window.mountMusic = root => {
    const state = panel(root,'music',`<div class="md-controls">
      ${action('prev','上一首')}${action('play','播放','play',22)}${action('next','下一首')}${action('loop','循环播放队列')}
      </div>
      <div class="md-player">
        <strong class="md-track md-cut">音乐</strong>
        <div><time>0:00</time><input type="range" min="0" max="1000" value="0" aria-label="播放进度"/><time>0:00</time></div>
      </div>
      <div class="md-volume">${action('mute','静音','sound',16)}<input type="range" min="0" max="100" value="70" aria-label="音量"/></div>
      <audio preload="metadata"></audio>`,
      `<div class="md-queuehead"><h2>播放队列</h2><button class="md-add" data-md="add">${icon('plus',15)} 添加音乐</button></div>
        <div class="md-queue"></div>`);
    const {part,find,button} = state;
    const audio = find('audio'), seek = find('.md-player input'), volume = find('.md-volume input');
    let loop = false;
    const time = n => !Number.isFinite(n) ? '—' : Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2,'0');
    function progress() {
      const duration = audio.duration;
      seek.disabled = !Number.isFinite(duration) || !duration;
      seek.value = seek.disabled ? 0 : Math.round(audio.currentTime * 1000 / duration);
      find('.md-player time:first-of-type').textContent = time(audio.currentTime);
      find('.md-player time:last-of-type').textContent = time(duration);
    }
    function playback() {
      const b = button('play');
      b.innerHTML = glyph(audio.paused ? 'play' : 'pause',22);
      b.title = audio.paused ? '播放' : '暂停';
      b.setAttribute('aria-label',b.title);
      part('shell').classList.toggle('md-playing',!audio.paused);
    }
    function play() {
      audio.play().catch(e => {
        if (!state.disposed && e.name !== 'AbortError' && !audio.error) toast('暂时无法播放这首歌曲');
      });
    }
    function select(track, start) {
      state.current = track;
      if (track) audio.src = track.url;
      else { audio.removeAttribute('src'); audio.load(); }
      progress();
      state.draw();
      if (track && start) play();
    }
    function step(n,auto = false) {
      const items = state.items;
      const i = items.indexOf(state.current);
      if (i < 0 || auto && !loop && i === items.length - 1) return;
      select(items[(i+n+items.length)%items.length],true);
    }
    audio.volume = .7;
    volume.oninput = () => { audio.muted = false; audio.volume = Number(volume.value) / 100; };
    audio.onvolumechange = () => {
      const muted = audio.muted || audio.volume === 0;
      button('mute').innerHTML = icon(muted ? 'muted' : 'sound',16);
      button('mute').title = muted ? '取消静音' : '静音';
      volume.value = muted ? 0 : Math.round(audio.volume * 100);
    };
    seek.oninput = () => { if (!seek.disabled) audio.currentTime = Number(seek.value) * audio.duration / 1000; };
    audio.ontimeupdate = audio.ondurationchange = progress;
    audio.onplay = audio.onpause = playback;
    audio.onended = () => step(1,true);
    audio.onerror = () => { if (!state.disposed && state.current) toast('当前系统无法解码这首歌曲，请尝试其他文件'); };
    state.draw = () => {
      for (const key of ['prev','play','next','loop']) button(key).disabled = !state.current;
      part('track').textContent = state.current?.title || '音乐';
      part('track').title = state.current?.name || '';
      find('.md-queuehead h2').textContent = state.likes ? '个人收藏' : '播放队列';
      const offset = part('queue').scrollTop;
      part('queue').innerHTML = state.shown.map((item,i) => `<div class="md-song" data-index="${i}" aria-current="${item === state.current}">
        <button data-md="track" title="播放 ${esc(item.name)}"><i>${glyph('note')}</i>${ellipsis(item.title)}
          <small>${esc(item.name.split('.').pop().toUpperCase().slice(0,6))} · ${(item.size / 1048576).toFixed(1)} MB</small></button>
        <button class="md-action" data-md="like" aria-pressed="${item.like}" title="收藏">${glyph('heart',16)}</button>
        ${action('remove','从队列移除','x',15)}</div>`).join('');
      part('queue').scrollTop = offset;
      playback();
    };
    state.added = () => { if (!state.current) select(state.items[0],false); };
    state.action = (cmd,index) => {
      const track = state.shown[index];
      switch (cmd) {
        case 'play': if (state.current) audio.paused ? play() : audio.pause(); break;
        case 'track': if (track) select(track,true); break;
        case 'next': case 'prev': step(cmd === 'next' ? 1 : -1); break;
        case 'loop': loop = !loop; button('loop').setAttribute('aria-pressed',String(loop)); break;
        case 'mute': if (!audio.volume) {audio.volume = .7; audio.muted = false;} else audio.muted = !audio.muted; break;
        case 'remove': {
          if (!track) return;
          const i = state.items.indexOf(track);
          state.items.splice(i,1);
          if (state.current === track) select(state.items[i] || state.items[0] || null,!audio.paused);
          URL.revokeObjectURL(track.url);
          state.filter();
          break;
        }
      }
    };
    state.stop = () => {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    };
    progress();
    state.filter();
    state.browse();
  };

  window.mountPhotos = root => {
    const state = panel(root,'photos',`${action('back','返回照片图库','left')}
      <strong class="md-photo-title md-cut">照片</strong>
      ${action('like','收藏','heart')}${action('play','播放幻灯片','play',16)}
      <div class="md-zoom">${action('less','缩小','minus',14)}<input type="range" min="0" max="100" aria-label="缩放"/>${action('more','放大','plus',14)}</div>
      ${action('add','添加照片','plus',19)}`,
      `<div class="md-gallery"></div>
        <div class="md-viewer" hidden>
          <div class="md-stage"></div>
          ${action('prev','上一张','left',23)}${action('next','下一张','right',23)}
          <div class="md-film"></div>
        </div>`);
    const {part,button,find} = state;
    const gallery=part('gallery'), viewer=part('viewer'), stage=part('stage'), slider=find('.md-zoom input');
    let timer = 0, thumb = 40, zoom = 0, scrollY = 0;
    function stop() {
      clearInterval(timer);
      timer = 0;
      button('play').innerHTML = glyph('play',16);
      button('play').title = '播放幻灯片';
      button('play').setAttribute('aria-label',button('play').title);
    }
    function resize() {
      if (!state.current) {
        gallery.style.setProperty('--thumb',(65 + thumb * 1.65) + 'px');
        return;
      }
      const img = stage.querySelector('img');
      if (!img?.naturalWidth) return;
      const ratio = Math.min(stage.clientWidth/img.naturalWidth,stage.clientHeight/img.naturalHeight) * (1 + zoom/25);
      img.style.width = img.naturalWidth * ratio + 'px';
      img.style.height = img.naturalHeight * ratio + 'px';
      stage.scrollLeft = (stage.scrollWidth - stage.clientWidth)/2;
      stage.scrollTop = (stage.scrollHeight - stage.clientHeight)/2;
      stage.classList.toggle('md-pan',zoom > 0);
    }
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    function show(item) {
      if (!item) return;
      if (!state.current) scrollY = gallery.scrollTop;
      state.current = item;
      zoom = 0;
      state.draw();
    }
    function step(dir) {
      const index = state.shown.indexOf(state.current), count = state.shown.length;
      if (count) show(state.shown[(index+dir+count)%count]);
    }
    function start() {
      if (timer) return stop();
      if (!state.shown.length) return;
      if (!state.current) show(state.shown[0]);
      timer = setInterval(() => { if (!root.hidden) step(1); },4000);
      button('play').innerHTML = glyph('pause',16);
      button('play').title = '暂停幻灯片';
      button('play').setAttribute('aria-label',button('play').title);
    }
    state.library = () => { stop(); state.current = null; scrollY = 0; };
    state.draw = () => {
      if (state.current && !state.shown.includes(state.current)) state.library();
      const photo = state.current;
      button('back').hidden = button('like').hidden = !photo;
      button('like').setAttribute('aria-pressed', String(!!photo?.like));
      button('play').disabled = slider.disabled = button('less').disabled = button('more').disabled = !state.shown.length;
      gallery.hidden = !!photo;
      viewer.hidden = !photo;
      slider.value = photo ? zoom : thumb;
      part('photo-title').textContent = photo ? photo.name : state.likes ? '个人收藏' : '照片';
      part('photo-title').title = part('photo-title').textContent;
      if (!photo) {
        stage.replaceChildren();
        part('film').replaceChildren();
        gallery.innerHTML = state.shown.map((item,i) => `<button data-index="${i}" data-md="photo" title="${esc(item.name)}">
          <img loading="lazy" src="${item.url}" alt="${esc(item.name)}">${item.like ? glyph('heart',16) : ''}</button>`).join('');
        resize();
        gallery.scrollTop = scrollY;
        return;
      }
      gallery.replaceChildren();
      const img = new Image();
      img.alt = photo.name;
      img.onload = resize;
      img.onerror = () => { if (img.parentNode === stage) stage.textContent = '此图片格式无法显示'; };
      stage.replaceChildren(img);
      img.src = photo.url;
      const index = state.shown.indexOf(photo), from = Math.max(0,index-5);
      part('film').innerHTML = state.shown.slice(from,index+6).map((item,i) =>
        `<button data-index="${i + from}" data-md="photo" aria-current="${item === photo}" title="${esc(item.name)}"><img src="${item.url}" alt="${esc(item.name)}"></button>`).join('');
      part('film').querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest',inline:'center'});
    };
    slider.oninput = () => {
      if (state.current) zoom = Number(slider.value); else thumb = Number(slider.value);
      resize();
    };
    stage.ondblclick = () => { slider.value = zoom ? 0 : 35; slider.oninput(); };
    stage.onpointerdown = e => {
      if (!zoom || e.button !== 0) return;
      stage.setPointerCapture(e.pointerId);
      const x = e.clientX + stage.scrollLeft, y = e.clientY + stage.scrollTop;
      stage.onpointermove = move => { stage.scrollLeft = x - move.clientX; stage.scrollTop = y - move.clientY; };
    };
    stage.onlostpointercapture = () => { stage.onpointermove = null; };
    state.action = (cmd,index) => {
      switch (cmd) {
        case 'play': start(); break;
        case 'back': stop(); state.current=null; state.draw(); break;
        case 'photo': show(state.shown[index]); break;
        case 'prev': case 'next': if (state.current) step(cmd === 'next' ? 1 : -1); break;
        case 'more': case 'less': slider.value = Number(slider.value) + (cmd === 'more' ? 10 : -10); slider.oninput(); break;
      }
    };
    state.stop = () => { stop(); observer.disconnect(); stage.replaceChildren(); };
    state.filter();
    state.browse();
  };
})();
