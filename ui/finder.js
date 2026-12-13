// Share one read-only poll between the desktop and all open Finder windows.
// Wait for each RPC to finish so a slow reader never queues more scans.
const watchFinderVolumes = (() => {
  const listeners = new Set();
  let latest = null, signature = '', timer = 0, pending = false;
  const notify = (callback) => {
    try { callback(latest); } catch (error) { console.error(error); }
  };
  async function poll() {
    if (pending || !listeners.size) return;
    pending = true;
    try {
      const volumes = await rpc('finder.volumes');
      if (!listeners.size || !Array.isArray(volumes)) return;
      const rows = volumes.filter(d => d.removable && d.drive && d.path);
      const next = JSON.stringify(rows);
      if (next === signature) return;
      signature = next;
      latest = rows;
      listeners.forEach(notify);
    } catch {
      // Keep the last snapshot on transient errors. Only a successful scan
      // can tell us that a volume has been removed.
    } finally {
      pending = false;
      if (listeners.size) timer = setTimeout(poll, 2000);
    }
  }
  return callback => {
    listeners.add(callback);
    if (latest) notify(callback);
    if (listeners.size === 1) poll();
    return () => {
      listeners.delete(callback);
      if (listeners.size) return;
      clearTimeout(timer);
      latest = null;
      signature = '';
    };
  };
})();
window.watchFinderVolumes = watchFinderVolumes;

// Mirrors the restricted document and media extensions in src/finder.rs.
function finderCanOpenWith(path) {
  return /\.(?:txt|md|rtf|log|csv|pdf|docx?|xlsx?|pptx?|odt|ods|odp|epub|json|xml|html?|png|jpe?g|gif|bmp|webp|tiff?|ico|svg|heic|mp[34]|m4a|mov|flac|wav|ogg|wma|wmv|mkv|webm|avi|aac|zip|rar|7z)$/i.test(path);
}

// Shared by Finder and desktop icons. Always keep absolute paths out of markup.
function finderFilePrompt(action, paths) {
  const trash = action === 'trash';
  const name = paths[0].split('\\').pop();
  const dialog = document.createElement('dialog');
  dialog.className = 'fd-file-dialog';
  dialog.innerHTML = `<form method="dialog">
    <div class="fd-dialog-art">${appIcon(trash ? 'trash' : 'finder')}</div>
    <strong></strong><p></p>
    ${trash ? '' : '<input type="text" maxlength="255" spellcheck="false" aria-label="新名称" required>'}
    <footer><button value="cancel" formnovalidate>取消</button>
      <button value="ok" class="${trash ? 'danger' : 'primary'}">${trash ? '移到废纸篓' : '重命名'}</button>
    </footer></form>`;
  const caption = trash ? `要将${paths.length === 1 ? '“' + name + '”' : '这 ' + paths.length + ' 项'}移到废纸篓吗？` : '重新命名';
  dialog.setAttribute('aria-label',caption);
  dialog.querySelector('strong').textContent = caption;
  dialog.querySelector('p').textContent = trash
    ? '项目将移至 Windows 回收站。若 Windows 提示永久删除，请取消该操作。'
    : name;
  const input = dialog.querySelector('input');
  document.body.append(dialog);
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      dialog.remove();
      resolve(dialog.returnValue === 'ok' ? input?.value ?? true : null);
    }, {once:true});
    dialog.addEventListener('keydown', e => {
      e.stopPropagation();
      if (input && e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        if (input.value.trim()) dialog.close('ok');
      }
    });
    dialog.showModal();
    if (input) {
      input.value = name;
      input.focus();
      input.setSelectionRange(0, name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length);
    } else dialog.querySelector('button').focus();
  });
}
let finderFilesBusy = false;
async function finderFileAction(action, paths = [], destination = '', name = '') {
  if (finderFilesBusy) { toast('请等待当前文件操作完成'); return null; }
  const changes = ['paste','duplicate','rename','trash'];
  if (![...changes,'copy','cut','copyPath','openWith','properties'].includes(action)) return null;
  if (action === 'paste' ? !destination : !paths.length) return null;
  if (['rename','openWith','properties'].includes(action) && paths.length !== 1) return null;
  const notifyChanges = result => {
    document.dispatchEvent(new CustomEvent('finder-files-changed',{detail:{action, result}}));
    document.dispatchEvent(new Event('refresh-desktop'));
  };
  finderFilesBusy = true;
  try {
    let data = {paths};
    if (action === 'trash') {
      if (!await finderFilePrompt(action, paths)) return null;
      data.confirmed = true;
    } else if (action === 'rename') {
      const next = name || await finderFilePrompt(action, paths);
      if (!next?.trim() || next === paths[0].split('\\').pop()) return null;
      data = {path: paths[0], name: next};
    } else if (action === 'paste') data = {path:destination};
    else if (action === 'openWith') data = {path:paths[0]};
    const result = await rpc('finder.' + action, data) || {};
    if (changes.includes(action)) notifyChanges(result);
    const count = result.count ?? paths.length;
    if (result.failed) {
      toast(`完成 ${count} 项，${result.failed} 项未完成。${result.errors?.[0] || ''}`);
    } else if (action === 'cut') toast(`已剪切 ${count} 项，粘贴后移动`);
    else if (action === 'copy') toast(`已复制 ${count} 项`);
    else if (action === 'copyPath') toast('已复制路径');
    return result;
  } catch (error) {
    if (['paste','duplicate','trash'].includes(action)) notifyChanges({});
    toast(String(error.message || error));
    return null;
  } finally { finderFilesBusy = false; }
}
window.finderFileAction = finderFileAction;

/* Finder windows keep their own history, selection, filtering and view state. */
function mountFinder(root, initial = 'home') {
  const paths = {
    home: 'M2.5 10 12 2.5l9.5 7.5M5 8v12q0 1 1 1h4v-7h4v7h4q1 0 1-1V8',
    desktop: 'M4 4h16q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM2 9h20M6 6.5h.1m3 0h.1',
    documents: 'M7 2.5q-2 0-2 2v15q0 2 2 2h10q2 0 2-2V9l-6-6.5H7ZM13 3v5q0 1 1 1h5M9 13h6m-6 3.5h6',
    downloads: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M12 6.5V17m-4.5-4.5L12 17l4.5-4.5',
    pictures:
      'M4 4h16q2 0 2 2v12q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM2 16l5-4 4 3 6-7 5 6M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
    music:
      'M9 17V6L20 3v12M9 10l11-3M9 17.5c0 3.7-6.5 4.7-6.5 1 0-3.1 6.5-4.1 6.5-1ZM20 15c0 3.7-6.5 4.7-6.5 1 0-3.1 6.5-4.1 6.5-1Z',
    videos:
      'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM7 4v16M17 4v16M7 12h10M3 9h4m-4 6h4m10-6h4m-4 6h4',
    computer: 'M3 5q0-2 2-2h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2ZM12 17v4m-4 0h8M3 13.5h18',
    drive: 'M2 14l3-9q.3-1 2-1h10q1.7 0 2 1l3 9v4q0 2-2 2H4q-2 0-2-2v-4h20m-16 3h.1m3 0h.1',
    back: 'm15 4-8 8 8 8',
    forward: 'm9 4 8 8-8 8',
    up: 'm5 14 7-7 7 7',
    grid: 'M4 3h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1V4q0-1 1-1Zm11 0h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1V4q0-1 1-1ZM4 14h5q1 0 1 1v5q0 1-1 1H4q-1 0-1-1v-5q0-1 1-1Zm11 0h5q1 0 1 1v5q0 1-1 1h-5q-1 0-1-1v-5q0-1 1-1Z',
    list: 'M4 5h.5m4 0H21M4 12h.5m4 0H21M4 19h.5m4 0H21',
    sort: 'M8 5h13M8 10h10M8 15h7M8 20h4M3 5v15m-2-2 2 2 2-2',
    search: 'M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0ZM16 16l5.5 5.5',
    more: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12h.5m4.3 0h.5m4.3 0h.5',
    sidebar: 'M5 4h14q3 0 3 3v10q0 3-3 3H5q-3 0-3-3V7q0-3 3-3ZM9 4v16M5 8h1m-1 3h1m-1 3h1',
    folder: 'M2 6q0-2 2-2h5l2 2h9q2 0 2 2v10q0 2-2 2H4q-2 0-2-2ZM2 9h20',
    check: 'M4 13l5 5L20 6',
    preview: 'M1.5 12Q12 -4 22.5 12Q12 28 1.5 12ZM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
    close: 'M6 6l12 12M6 18 18 6',
    cloud: 'M6.5 19a4.5 4.5 0 1 1-.4-9A6.2 6.2 0 0 1 18.5 11a4 4 0 1 1 0 8Z',
  };
  const glyph = (key, size = 18) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${key === 'back' || key === 'forward' ? 2.1 : 1.75}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[key]}"/></svg>`;
  const labels = {
    home: 'nearlyMacfile',
    desktop: '桌面',
    documents: '文稿',
    downloads: '下载',
    pictures: '图片',
    music: '音乐',
    videos: '影片',
    computer: '此电脑',
    windows: 'Windows 用户目录',
  };
  const winKeys = ['desktop','documents','downloads','pictures','music','videos'];
  for (const key of winKeys) labels['win.' + key] = 'Windows ' + labels[key];
  const iconFor = key => key === 'windows' ? 'home' : key.replace(/^win\./, '');
  const button = (cmd, label, size) =>
    `<button type="button" class="fd-tool" data-fd="${cmd}" title="${label}" aria-label="${label}">${glyph(cmd, size)}</button>`;
  const asideItem = (key) =>
    `<button type="button" data-place="${key}" title="${labels[key]}">${glyph(iconFor(key))}<span>${labels[key]}</span></button>`;
  const criteria = { name: '名称', modified: '修改日期', size: '大小', kind: '种类' };
  root.innerHTML = `<div class="fd-shell">
    <div class="fd-lights" data-drag>${traffic()}${button('sidebar', '显示或隐藏边栏', 19)}</div>
    <aside class="fd-aside">
      <div>nearlyMac</div>
      ${['home', 'desktop', 'documents', 'downloads', 'pictures', 'music', 'videos'].map(asideItem).join('')}
      <div>位置</div><section class="fd-clouds"></section>${asideItem('computer')}<section class="fd-drives"></section>
      <details class="fd-windows"><summary>Windows</summary>
        ${asideItem('windows')}${winKeys.map(k => asideItem('win.' + k)).join('')}
      </details>
    </aside>
    <header class="fd-bar" data-drag>
      ${button('back', '后退 (Alt + ←)', 20)}${button('forward', '前进 (Alt + →)', 20)}
      <strong class="fd-title" title="点击输入路径 (Ctrl + L)"></strong>
      <input class="fd-path" hidden spellcheck="false" aria-label="前往文件夹" placeholder="输入本地磁盘路径"/>
      <div class="fd-group">${button('grid', '为图标 (Ctrl + 1)')}${button('list', '为列表 (Ctrl + 2)')}</div>
      <i></i>${button('sort', '排序方式', 19)}${button('preview', '快速查看（空格）', 21)}${button('more', '更多操作', 20)}
      ${button('search', '搜索当前文件夹 (Ctrl + F)', 20)}
      <label class="fd-search" hidden>${glyph('search', 15)}<input type="search" placeholder="搜索" aria-label="搜索当前文件夹"/></label>
    </header>
    <main class="fd-main">
      <div class="fd-columns" hidden></div>
      <div class="fd-scroller" tabindex="0" role="listbox" aria-multiselectable="true" aria-label="文件和文件夹">
        <div class="fd-items"></div>
        <div class="fd-empty" hidden></div>
      </div>
      <footer class="fd-footer"><span aria-live="polite"></span><input type="range" min="38" max="110" value="65" title="图标大小" aria-label="图标大小"/></footer>
    </main>
    <div class="fd-menu" role="menu" tabindex="-1" hidden></div>
    <div class="fd-menu fd-submenu" role="menu" tabindex="-1" hidden></div>
    <div class="fd-look" hidden>
      <section role="dialog" aria-modal="true" aria-label="快速查看" tabindex="-1">
        <header data-drag>
          <button data-ql="close" title="关闭预览（空格或 Esc）">${glyph('close',16)}</button>
          <button data-ql="prev" title="上一项（←）">${glyph('back',16)}</button>
          <button data-ql="next" title="下一项（→）">${glyph('forward',16)}</button>
          <strong></strong><button data-ql="open">打开</button>
        </header>
        <div class="fd-look-body"></div>
        <footer>
          <span class="fd-look-details"></span>
          <div class="fd-pages" hidden>
            <button data-ql="pagePrev" title="上一页（Page Up）">${glyph('back',15)}</button>
            <span></span>
            <button data-ql="pageNext" title="下一页（Page Down）">${glyph('forward',15)}</button>
          </div>
        </footer>
      </section>
    </div>
    <div class="fd-sheet" hidden>
      <form role="dialog" aria-modal="true" aria-label="新建文件夹">
        <strong>新建文件夹</strong>
        <input type="text" aria-label="文件夹名称" maxlength="255" required/>
        <small role="alert"></small>
        <div><button type="button" data-fd="cancel">取消</button><button type="submit">创建</button></div>
      </form>
    </div>
  </div>`;
  const $ = (sel) => root.querySelector(sel);
  const el = (key) => $('.fd-' + key);
  const tool = (key) => $('[data-fd="' + key + '"]');
  const shell = el('shell'),
    items = el('items'),
    scroller = el('scroller'),
    menu = el('menu'),
    submenu = el('submenu');
  const search = $('.fd-search input'),
    address = el('path'),
    sheet = el('sheet');
  const folderInput = sheet.querySelector('input');
  const collator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });
  const when = new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  let info = null,
    place = null,
    entries = [],
    drives = [],
    liveVolumes = null,
    current = [],
    selected = null,
    picked = new Set(),
    anchor = null,
    editing = null,
    menuVersion = 0,
    hidden = !!prefs.showHidden,
    disposed = false;
  let mode = prefs.finderList ? 'list' : 'grid',
    order = 'name',
    direction = 1,
    pageEnd = 0,
    serial = 0;
  let timeline = [],
    cursor = -1;
  const bytes = (n) => {
    if (!Number.isFinite(n)) return '—';
    const unit = Math.min(5, Math.max(0, Math.floor(Math.log(n || 1) / Math.log(1024))));
    return (
      (n / 1024 ** unit).toLocaleString('zh-CN', { maximumFractionDigits: unit > 0 ? 1 : 0 }) +
      ' ' +
      ['字节', 'KB', 'MB', 'GB', 'TB', 'PB'][unit]
    );
  };
  const normalize = (s) => (s || '').replace(/\//g, '\\').replace(/\\+$/g, '').toLowerCase();
  const leaf = (s) => s.replace(/\\+$/g, '').split('\\').pop();
  const placeOf = (path) =>
    path === 'computer'
      ? 'computer'
      : Object.keys(info?.places || {}).find((k) => normalize(info.places[k]) === normalize(path));
  const fileKind = (ext) => {
    if (/^(png|jpg|jpeg|gif|webp|svg|bmp|tiff?|ico|heic)$/.test(ext)) return ['图像', '#3d9bce'];
    if (/^(mp3|wav|flac|aac|ogg|m4a|wma)$/.test(ext)) return ['音频', '#ed4668'];
    if (/^(mp4|mov|avi|mkv|wmv|webm)$/.test(ext)) return ['影片', '#8462cc'];
    if (/^(zip|rar|7z|gz|tar)$/.test(ext)) return ['压缩文件', '#bf9553'];
    if (/^(exe|msi)$/.test(ext)) return ['应用程序', '#4184df'];
    if (ext === 'lnk') return ['快捷方式', '#748694'];
    if (ext === 'pdf') return ['PDF 文稿', '#ea4b41'];
    if (/^(docx?|rtf|odt)$/.test(ext)) return ['文稿', '#3073cf'];
    if (/^(xlsx?|csv|ods)$/.test(ext)) return ['电子表格', '#309563'];
    if (/^(pptx?|odp)$/.test(ext)) return ['演示文稿', '#ea7140'];
    return [ext ? ext.toUpperCase() + ' 文件' : '文件', '#798aa1'];
  };
  function decorate(entry) {
    const path = entry.path || normalizeJoin(info.path, entry.name);
    const place = entry.dir && placeOf(path);
    const label = labels[place] || entry.name;
    const ext = entry.dir ? '' : (entry.name.match(/\.([a-z0-9]{1,10})$/i)?.[1] || '').toLowerCase();
    const [kind, color] = entry.dir ? [entry.removable ? '可移动磁盘' : entry.drive ? '磁盘' : '文件夹'] : fileKind(ext);
    return { ...entry, path, place, label, kind, color, ext };
  }
  function normalizeJoin(base, name) {
    return base.replace(/\\+$/g, '') + '\\' + name;
  }
  function fileIcon(entry) {
    if (entry.drive) return appIcon('drive');
    if (entry.dir) {
      return (
        appIcon('folder') + (entry.place ? `<i class="fd-emboss">${glyph(iconFor(entry.place), '100%')}</i>` : '')
      );
    }
    const badge = entry.ext
      ? `<b style="background:${entry.color}">${entry.ext.slice(0, 4).toUpperCase()}</b>`
      : '';
    return appIcon('file') + badge;
  }
  function row(entry, index) {
    const selectedAttr = picked.has(entry) ? 'true' : 'false';
    const columns =
      mode === 'list'
        ? `<span>${entry.modified ? when.format(entry.modified) : '—'}</span>
      <span>${entry.dir && !entry.drive ? '—' : bytes(entry.size)}</span><span>${esc(entry.kind)}</span>`
        : '';
    const drive = entry.drive && entry.size > 0 && mode === 'grid'
      ? `<small>${bytes(entry.free)} 可用</small><small>共 ${bytes(entry.size)}</small>` : '';
    const tip = entry.drive ? driveTip(entry) : entry.path;
    return `<div role="option" class="fd-item" title="${esc(tip)}" data-index="${index}" aria-selected="${selectedAttr}">
      <div class="fd-name"><div class="fd-art">${fileIcon(entry)}</div>
      <span>${esc(entry.label)}</span>${drive}</div>${columns}</div>`;
  }
  // Limit SVG work for large directories. Scrolling and keyboard focus grow the rendered prefix.
  function appendRows(minimum = 0) {
    if (pageEnd >= current.length) return;
    let html = '';
    const end = Math.min(current.length, Math.max(minimum, pageEnd + 96));
    for (; pageEnd < end; pageEnd++) html += row(current[pageEnd], pageEnd);
    items.insertAdjacentHTML('beforeend', html);
  }
  function status() {
    tool('preview').disabled = !selected;
    let count = picked.size ? `已选择 ${picked.size} 项（共 ${current.length} 项）` : `${current.length} 项`;
    if (picked.size === 1 && !selected.dir) count += '，' + bytes(selected.size);
    else if (info?.free != null) count += '，' + bytes(info.free) + ' 可用';
    if (info?.skipped) count += `，跳过 ${info.skipped} 项`;
    $('.fd-footer span').textContent = count;
  }
  function paintSelection(scroll = false) {
    const index = scroll && selected ? current.indexOf(selected) : -1;
    if (index >= pageEnd) appendRows(index + 1);
    for (let i=0; i<pageEnd; ++i) {
      items.children[i]?.setAttribute('aria-selected', String(picked.has(current[i])));
    }
    if (index >= 0) items.children[index]?.scrollIntoView({block:'nearest'});
    status();
  }
  function choose(index, scroll = false, event = {}) {
    const entry = current[index];
    if (entry && event.shiftKey && anchor && current.includes(anchor)) {
      if (!event.ctrlKey) picked.clear();
      const start = current.indexOf(anchor);
      for (let i=Math.min(start,index); i<=Math.max(start,index); ++i) picked.add(current[i]);
      selected = entry;
    } else {
      if (!entry || !event.ctrlKey) picked.clear();
      if (entry && picked.has(entry)) {
        picked.delete(entry);
        selected = picked.values().next().value || null;
      } else {
        if (entry) picked.add(entry);
        selected = entry || null;
      }
      anchor = selected;
    }
    paintSelection(scroll);
  }
  function selectAll() {
    picked = new Set(current);
    selected = anchor = current[0] || null;
    paintSelection();
  }
  function selectPath(path) {
    const target = normalize(path);
    if (!entries.some(e => normalize(e.path) === target)) return false;
    if (search.value) { hideSearch(); draw(); }
    choose(current.findIndex(e => normalize(e.path) === target), true);
    scroller.focus({preventScroll:true});
    return !!selected;
  }
  function compare(a, b) {
    if (a.dir !== b.dir) return a.dir ? -1 : 1;
    let diff = 0;
    if (order === 'name') {
      // Give standard folders priority in the user profile.
      if (place === 'home' && !!a.place !== !!b.place) return a.place ? -1 : 1;
    } else if (order === 'kind') diff = collator.compare(a.kind, b.kind);
    else diff = (a[order] || 0) - (b[order] || 0);
    return (diff || collator.compare(a.label, b.label)) * direction;
  }
  function draw() {
    const query = search.value.toLowerCase().trim();
    current = entries.filter(
      (e) => !query || e.name.toLowerCase().includes(query) || e.label.toLowerCase().includes(query),
    );
    current.sort(compare);
    picked = new Set(current.filter(e => picked.has(e)));
    if (!picked.has(selected)) selected = picked.values().next().value || null;
    if (!picked.has(anchor)) anchor = selected;
    el('columns').hidden = mode !== 'list';
    $('.fd-footer input').hidden = mode !== 'grid';
    el('columns').innerHTML = Object.entries(criteria)
      .map(
        ([key, title]) =>
          `<button data-sort="${key}">${title}${key === order ? `<i class="${direction < 0 ? 'fd-reverse' : ''}">${glyph('up', 13)}</i>` : ''}</button>`,
      )
      .join('');
    for (const id of ['grid', 'list']) tool(id).setAttribute('aria-pressed', String(mode === id));
    items.dataset.mode = mode;
    items.replaceChildren();
    scroller.scrollTop = pageEnd = 0;
    appendRows();
    if (selected) paintSelection(true);
    el('empty').hidden = current.length > 0;
    if (!current.length) {
      el('empty').innerHTML =
        glyph(query ? 'search' : 'folder', 42) +
        `<span>${query ? '未找到匹配的项目' : '文件夹为空'}</span>`;
    }
    status();
  }
  function hideSearch() {
    search.value = '';
    el('search').hidden = true;
    tool('search').hidden = false;
    el('bar').classList.remove('fd-filtering');
  }
  function hideAddress() {
    address.hidden = true;
    el('title').hidden = false;
    el('bar').classList.remove('fd-addressing');
  }
  function activateInput(field) {
    if (field === address) {
      if (!el('search').hidden) {
        hideSearch();
        draw();
      }
      address.value = info?.path === 'computer' ? '' : info?.path || '';
      address.hidden = false;
      el('title').hidden = true;
      el('bar').classList.add('fd-addressing');
    } else {
      hideAddress();
      el('search').hidden = false;
      tool('search').hidden = true;
      el('bar').classList.add('fd-filtering');
    }
    field.focus();
    field.select();
  }
  function driveTip(drive) {
    return drive.name + (drive.size ? `　${bytes(drive.free)} 可用，共 ${bytes(drive.size)}` : '');
  }
  function showDrives(rows) {
    drives = [...rows].sort((a,b) => Number(!!b.removable) - Number(!!a.removable));
    el('drives').replaceChildren();
    for (const drive of drives) {
      const button = document.createElement('button');
      button.dataset.place = drive.path;
      if (drive.removable) button.classList.add('fd-removable');
      button.innerHTML = glyph('drive') + '<span>' + esc(drive.name) +
        (drive.removable && drive.size ? `<small>${bytes(drive.free)} 可用</small>` : '') + '</span>';
      button.title = driveTip(drive);
      button.setAttribute('aria-current', String(normalize(info?.path) === normalize(drive.path)));
      el('drives').append(button);
    }
    if (info) updateTitle();
  }
  function updateTitle() {
    const volume = drives.find(d => normalize(info.path) === normalize(d.path));
    el('title').textContent = labels[place] || volume?.name || leaf(info.path);
  }
  function withLiveVolumes(rows) {
    if (!liveVolumes) return rows;
    const now = new Set(liveVolumes.map(d => normalize(d.path)));
    return [...liveVolumes, ...rows.filter(d => !d.removable && !now.has(normalize(d.path)))];
  }
  function syncVolumes(volumes) {
    if (disposed) return;
    liveVolumes = volumes;
    const now = new Set(volumes.map(d => normalize(d.path)));
    const gone = drives.filter(d => d.removable && !now.has(normalize(d.path)));
    showDrives(withLiveVolumes(drives));
    if (!info) return;
    // Drop stale entries and previews without ever opening the newly inserted drive.
    if (gone.some(d => normalize(info.path).split('\\')[0] === normalize(d.path))) {
      sheet.hidden = menu.hidden = true;
      timeline[cursor] = 'computer';
      go('computer', cursor);
      return;
    }
    if (place !== 'computer') return;
    const previous = selected?.path;
    const scroll = scroller.scrollTop;
    info.entries = drives;
    entries = drives.map(decorate);
    selected = entries.find(d => d.path === previous) || null;
    picked = new Set(selected ? [selected] : []);
    draw();
    scroller.scrollTop = scroll;
    if (!look.hidden) selected ? preview() : closeLook();
  }
  function refreshBar() {
    updateTitle();
    el('title').title = info.path === 'computer' ? '前往文件夹 (Ctrl + L)' : info.path + ' (Ctrl + L)';
    if (place === 'windows' || place?.startsWith('win.')) el('windows').open = true;
    root.querySelectorAll('[data-place]').forEach((node) => {
      node.setAttribute(
        'aria-current',
        String(node.dataset.place === place || normalize(node.dataset.place) === normalize(info.path)),
      );
    });
    tool('back').disabled = cursor <= 0;
    tool('forward').disabled = cursor >= timeline.length - 1;
  }
  function go(path, revisit = null, highlight = null) {
    if (!path || disposed) return root.ready;
    finishRename(false);
    hideMenu();
    if (!look.hidden) closeLook();
    root.ready = readDirectory(path, revisit, highlight);
    return root.ready;
  }
  async function readDirectory(path, revisit = null, highlight = null) {
    const tick = ++serial;
    scroller.setAttribute('aria-busy', 'true');
    try {
      const result = await rpc('finder.list', { path, hidden });
      if (disposed || tick !== serial) return;
      if (revisit !== null) cursor = revisit;
      else if (normalize(timeline[cursor]) !== normalize(result.path)) {
        timeline.splice(++cursor, timeline.length, result.path);
      }
      info = result;
      place = placeOf(info.path);
      if (place === 'computer') {
        result.entries = withLiveVolumes(result.entries);
        showDrives(result.entries);
      }
      entries = result.entries.map(decorate);
      if (Array.isArray(highlight)) {
        const targets = new Set(highlight.map(normalize));
        picked = new Set(entries.filter(e => targets.has(normalize(e.path))));
        selected = picked.values().next().value || null;
      } else {
        selected = highlight ? entries.find((e) => e.name === highlight) : null;
        picked = new Set(selected ? [selected] : []);
        hideSearch();
        hideAddress();
      }
      anchor = selected;
      refreshBar();
      draw();
    } catch (error) {
      if (disposed || tick !== serial) return;
      toast(String(error.message || error));
      if (!info && path !== 'computer') return readDirectory('computer');
      else if (!info) el('empty').textContent = '无法读取磁盘';
    } finally {
      if (tick === serial) scroller.removeAttribute('aria-busy');
    }
  }
  function filesChanged(e) {
    if (!info || disposed || place === 'computer' || editing || !look.hidden || !sheet.hidden ||
        scroller.hasAttribute('aria-busy')) return;
    const {result} = e.detail;
    const updated = (result.paths || []).filter(path =>
      normalize(path.substring(0,path.lastIndexOf('\\'))) === normalize(info.path));
    go(info.path, cursor, updated.length ? updated : [...picked].map(e => e.path));
  }
  async function open(path) {
    try {
      await rpc('finder.open', { path });
    } catch (error) {
      toast(String(error.message || error));
    }
  }
  function openSelected() {
    if (!selected) return;
    if (selected.dir) go(selected.path);
    else open(selected.path);
  }

  const look = el('look'), stage = el('look-body'), pages = el('pages');
  const lookButton = name => $('[data-ql="' + name + '"]');
  let lookVersion = 0, pageIndex = 0, pageCount = 1, objectURL = '', lookItems = [];
  let rendering = Promise.resolve();
  function clearLook() {
    const media = stage.querySelector('audio,video');
    if (media) {
      media.pause();
      media.removeAttribute('src');
      media.load();
    }
    stage.replaceChildren();
    stage.scrollTop = 0;
    pages.hidden = true;
    if (objectURL) URL.revokeObjectURL(objectURL);
    objectURL = '';
  }
  function closeLook() {
    lookVersion++;
    lookItems = [];
    clearLook();
    look.hidden = true;
    for (const n of shell.children) n.inert = false;
    if (!disposed) scroller.focus({preventScroll:true});
  }
  function lookInfo(entry, message = '') {
    clearLook();
    stage.innerHTML = `<div class="fd-summary"><div class="fd-art">${fileIcon(entry)}</div>
      <strong>${esc(entry.label)}</strong><span>${esc(entry.path)}</span>
      ${message ? `<small>${esc(message)}</small>` : ''}</div>`;
  }
  function lookData(result, entry, tick) {
    if (result.kind === 'info') return lookInfo(entry);
    if (result.kind === 'text') {
      const pre = document.createElement('pre');
      pre.textContent = result.text || '空文件';
      stage.replaceChildren(pre);
      if (result.truncated) el('look-details').textContent += '　仅显示前 256 KiB';
      return;
    }
    const tag = {image:'img',pdf:'img',audio:'audio',video:'video'}[result.kind];
    if (!tag) return lookInfo(entry);
    const raw = Uint8Array.fromBase64 ? Uint8Array.fromBase64(result.data) :
      Uint8Array.from(atob(result.data), c => c.charCodeAt(0));
    objectURL = URL.createObjectURL(new Blob([raw],{type:result.mime}));
    const media = document.createElement(tag);
    if (tag === 'img') media.alt = entry.name;
    else {
      media.controls = true;
      media.preload = 'metadata';
      media.disablePictureInPicture = true;
      media.setAttribute('controlsList','nodownload noremoteplayback');
    }
    if (result.kind === 'pdf') {
      pageCount = result.pages;
      pages.hidden = false;
      pages.querySelector('span').textContent = `第 ${pageIndex + 1} 页 / 共 ${pageCount} 页`;
      lookButton('pagePrev').disabled = pageIndex <= 0;
      lookButton('pageNext').disabled = pageIndex >= pageCount - 1;
    }
    media.onerror = () => {
      if (lookVersion === tick && media.isConnected) lookInfo(entry,'此文件格式无法在当前环境中显示。');
    };
    stage.replaceChildren(media);
    media.src = objectURL;
  }
  function preview(page = 0) {
    if (!selected) return toast('请先选中要预览的项目');
    if (look.hidden || !lookItems.includes(selected)) {
      lookItems = picked.size > 1 ? current.filter(item => picked.has(item)) : current;
    }
    const entry = selected, index = lookItems.indexOf(entry), tick = ++lookVersion;
    pageIndex = page;
    pageCount = 1;
    clearLook();
    if (look.hidden) {
      look.hidden = false;
      for (const n of shell.children) n.inert = n !== look;
    }
    look.querySelector('section').focus({preventScroll:true});
    look.querySelector('strong').textContent = entry.label;
    lookButton('prev').disabled = index <= 0;
    lookButton('next').disabled = index >= lookItems.length - 1;
    const details = [entry.kind];
    if (!entry.dir || entry.drive) details.push(bytes(entry.size));
    if (entry.drive && entry.free != null) details.push(bytes(entry.free) + ' 可用');
    if (entry.modified) details.push('修改于 ' + when.format(entry.modified));
    el('look-details').textContent = details.join('　');
    if (entry.dir) return lookInfo(entry);
    stage.textContent = '正在载入…';
    // Serialize work and skip superseded requests when the user holds an arrow key.
    rendering = rendering.then(async () => {
      if (tick !== lookVersion) return;
      try {
        const result = await rpc('finder.preview',{path:entry.path,page});
        if (tick === lookVersion) lookData(result,entry,tick);
      } catch (e) {
        if (tick === lookVersion) lookInfo(entry,e.message || String(e));
      }
    });
    return rendering;
  }
  function lookAction(action) {
    if (action === 'close') return closeLook();
    if (action === 'open') { closeLook(); return openSelected(); }
    if (action === 'pagePrev' || action === 'pageNext') {
      const p = pageIndex + (action === 'pageNext' ? 1 : -1);
      if (!pages.hidden && p >= 0 && p < pageCount) return preview(p);
      return;
    }
    if (action === 'next' || action === 'prev') {
      const i = lookItems.indexOf(selected) + (action === 'next' ? 1 : -1);
      if (lookItems[i]) {
        if (picked.size > 1) { selected = lookItems[i]; paintSelection(true); }
        else choose(current.indexOf(lookItems[i]),true);
        return preview();
      }
    }
  }
  look.addEventListener('click', e => {
    e.stopPropagation();
    if (e.target === look) closeLook();
    else lookAction(e.target.closest('[data-ql]')?.dataset.ql);
  });
  function newFolder() {
    if (!info || info.path === 'computer') return toast('请先打开一个本地文件夹');
    let base = '未命名文件夹',
      n = 2;
    const names = new Set(entries.map((e) => e.name));
    while (names.has(base)) base = '未命名文件夹 ' + n++;
    sheet.hidden = false;
    sheet.querySelector('small').textContent = '';
    folderInput.value = base;
    folderInput.focus();
    folderInput.select();
  }
  sheet.querySelector('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = folderInput.value.trim();
    const submit = sheet.querySelector('[type=submit]');
    if (!name || submit.disabled) return;
    submit.disabled = true;
    try {
      await rpc('finder.mkdir', { path: info.path, name });
      if (disposed) return;
      sheet.hidden = true;
      scroller.focus();
      if (name.startsWith('.')) hidden = true;
      await go(info.path, cursor, name);
    } catch (error) {
      sheet.querySelector('small').textContent = String(error.message || error);
      folderInput.focus();
    } finally {
      submit.disabled = false;
    }
  });
  function protect(entry) {
    return entry.drive || !!entry.place;
  }
  function canOpenWith(entry) {
    return !!entry && !entry.dir && finderCanOpenWith(entry.path);
  }
  function beginRename() {
    if (picked.size !== 1 || protect(selected)) return;
    paintSelection(true);
    const row = items.children[current.indexOf(selected)];
    const label = row.querySelector('.fd-name > span');
    const field = document.createElement('input');
    field.className = 'fd-rename';
    field.maxLength = 255;
    field.spellcheck = false;
    field.value = selected.name;
    field.setAttribute('aria-label','重新命名');
    editing = {entry:selected,label,field};
    label.hidden = true;
    label.after(field);
    field.addEventListener('keydown', e => {
      e.stopPropagation();
      if (e.isComposing || !['Escape','Enter'].includes(e.key)) return;
      e.preventDefault();
      finishRename(e.key === 'Enter');
      scroller.focus({preventScroll:true});
    });
    field.addEventListener('blur', () => finishRename(true), {once:true});
    field.focus();
    const dot = field.value.lastIndexOf('.');
    field.setSelectionRange(0, !selected.dir && dot > 0 ? dot : field.value.length);
  }
  function finishRename(save) {
    if (!editing) return;
    const {entry,label,field} = editing;
    editing = null;
    const name = field.value;
    label.hidden = false;
    field.remove();
    if (save && !disposed && name !== entry.name) {
      if (!name.trim()) return toast('名称不能为空');
      return finderFileAction('rename', [entry.path], '', name);
    }
  }
  function fileCommand(cmd) {
    if (!info || scroller.hasAttribute('aria-busy')) return;
    const single = picked.size === 1;
    const local = place !== 'computer';
    if (cmd === 'paste' || cmd === 'pasteInto') {
      const into = cmd === 'pasteInto' && single && selected.dir;
      const path = into ? selected.path : local ? info.path : '';
      if (path) return finderFileAction('paste', [], path);
      return;
    }
    if (!selected) {
      if (local && ['properties','copyPath'].includes(cmd)) return finderFileAction(cmd,[info.path]);
      return;
    }
    if (cmd === 'rename') return beginRename();
    if (cmd === 'openWith' && (!single || !canOpenWith(selected))) return;
    if (cmd === 'properties' && !single) return;
    if (picked.size > 4096) return toast('一次最多操作 4096 项，请减少所选项目');
    if (!local && !['copyPath','properties'].includes(cmd)) return;
    if (['cut','trash'].includes(cmd) && [...picked].some(protect)) return toast('所选项目中包含受保护的目录');
    const paths = current.filter(e => picked.has(e)).map(e => e.path);
    return finderFileAction(cmd, paths);
  }
  function hideMenu(restore = false) {
    ++menuVersion;
    menu.hidden = submenu.hidden = true;
    if (restore) scroller.focus({preventScroll:true});
  }
  const menuSections = {
    views: () => [
      ['grid','为图标',mode === 'grid','Ctrl 1'],
      ['list','为列表',mode === 'list','Ctrl 2'],
      null, ['hidden','显示隐藏项目',hidden,'Ctrl .'],
    ],
    sorts: () => [
      ...Object.entries(criteria).map(([key,label]) => ['sort.' + key,label,key === order]),
      null, ['ascending','升序',direction > 0], ['descending','降序',direction < 0],
    ],
  };
  function showMenu(panel, options, x, y) {
    panel.innerHTML = options.map(option => {
      if (!option) return '<hr role="separator">';
      const [cmd,label,mark,hint,disabled] = option;
      const sub = Object.hasOwn(menuSections,cmd);
      return `<button role="menuitem" type="button" tabindex="-1" data-fd="${cmd}" ${sub ? 'aria-haspopup="menu"' : ''} ${disabled?'disabled':''}>
        <i>${mark?glyph('check',14):''}</i><b>${esc(label)}</b><span>${sub?glyph('forward',13):esc(hint || '')}</span></button>`;
    }).join('');
    panel.hidden = false;
    panel.scrollTop = 0;
    panel.style.left = Math.max(4,Math.min(shell.clientWidth - panel.offsetWidth - 4,x)) + 'px';
    panel.style.top = Math.max(4,Math.min(shell.clientHeight - panel.offsetHeight - 4,y)) + 'px';
  }
  function openSection(button, focus = false) {
    const section = button?.dataset.fd;
    if (!Object.hasOwn(menuSections,section)) {
      submenu.hidden = true;
      return;
    }
    const bounds = shell.getBoundingClientRect(), box = button.getBoundingClientRect();
    const x = box.right - bounds.left;
    submenu.dataset.owner = section;
    showMenu(submenu,menuSections[section](),x,box.top - bounds.top - 5);
    if (x + submenu.offsetWidth > shell.clientWidth - 4) {
      submenu.style.left = Math.max(4,box.left - bounds.left - submenu.offsetWidth) + 'px';
    }
    if (focus) submenu.querySelector('button').focus();
  }
  menu.addEventListener('pointerover',e => openSection(e.target.closest('button')));
  menu.addEventListener('scroll',() => {submenu.hidden=true;});
  function popup(cmd, point) {
    hideMenu();
    const stamp = menuVersion;
    const bounds = shell.getBoundingClientRect(), box = tool(cmd).getBoundingClientRect();
    const x = point ? point.clientX - bounds.left : box.left - bounds.left - 100;
    const y = point ? point.clientY - bounds.top : box.bottom - bounds.top + 4;
    if (cmd === 'sort') {
      showMenu(menu,menuSections.sorts(),x,y);
      return menu.focus({preventScroll:true});
    }
    const local = info && place !== 'computer';
    const single = picked.size === 1;
    const locked = [...picked].some(protect);
    const suffix = picked.size > 1 ? ' ' + picked.size + ' 项' : '';
    const options = [];
    if (selected) {
      if (single) options.push(['open','打开',false,'Enter']);
      if (single && canOpenWith(selected)) options.push(['openWith','打开方式…']);
      options.push(['preview','快速查看' + suffix,false,'空格']);
      if (single) options.push(['properties','显示简介（属性）',false,'Ctrl I']);
      if (local) {
        options.push(null);
        if (single) options.push(['rename','重新命名',false,'F2',locked]);
        options.push(['duplicate','制作副本',false,'Ctrl D'],['trash','移到废纸篓…',false,'Del',locked]);
        options.push(null,['cut','剪切' + suffix,false,'Ctrl X',locked],['copy','复制' + suffix,false,'Ctrl C']);
      }
      options.push(['copyPath','复制路径',false,'Ctrl ⇧ C']);
      if (single && selected.dir) options.push(['pasteInto','粘贴到此文件夹',false,'',true]);
    } else {
      if (local) options.push(['newFolder','新建文件夹',false,'Ctrl ⇧ N'],['paste','粘贴项目',false,'Ctrl V',true],null,
        ['properties','显示简介（属性）',false,'Ctrl I'],['copyPath','复制当前路径',false,'Ctrl ⇧ C']);
      options.push(['selectAll','全选',false,'Ctrl A',!current.length],null,
        ['views','显示方式'],['sorts','排序方式'],['refresh','刷新',false,'F5']);
      if (info?.parent) options.push(['up','上一级文件夹',false,'Alt ↑']);
      options.push(['address','前往文件夹…',false,'Ctrl L']);
    }
    options.push(null,['explorer','在资源管理器中打开']);
    showMenu(menu,options,x,y);
    menu.focus({preventScroll:true});
    const paste = menu.querySelector('[data-fd="paste"],[data-fd="pasteInto"]');
    if (paste) rpc('finder.clipboard').then(state => {
      if (disposed || stamp !== menuVersion || !state?.hasFiles) return;
      paste.disabled = false;
      const target = paste.dataset.fd === 'pasteInto' ? '至此文件夹' : '';
      paste.querySelector('b').textContent = (state.cut?'移动':'粘贴') + ' ' + state.count + ' 项' + target;
    }).catch(() => { /* An occupied Windows clipboard may be retried with Ctrl+V. */ });
  }
  function command(cmd, value) {
    if (disposed) return;
    if (editing) {
      if (cmd === 'go') finishRename(false);
      else return;
    }
    if (Object.hasOwn(menuSections,cmd)) return openSection(menu.querySelector('[data-fd="' + cmd + '"]'),true);
    hideMenu(!menu.hidden);
    if (!sheet.hidden && cmd !== 'cancel') return;
    if (cmd === 'preview') return look.hidden ? preview() : closeLook();
    if (!look.hidden) closeLook();
    if ((cmd === 'newFolder' || cmd === 'search') && scroller.hasAttribute('aria-busy')) {
      // Keep an immediate menu action tied to the directory that opened it.
      const pending = root.ready;
      return pending.then(() => {
        if (root.ready === pending) return command(cmd, value);
      });
    }
    if (cmd.startsWith('sort.')) {
      const field = cmd.slice(5);
      if (field !== order) direction = field === 'modified' || field === 'size' ? -1 : 1;
      order = field;
      return draw();
    }
    switch (cmd) {
      case 'selectPath':
        return selectPath(value);
      case 'selectAll':
        return selectAll();
      case 'openWith':
      case 'copy':
      case 'cut':
      case 'paste':
      case 'pasteInto':
      case 'copyPath':
      case 'rename':
      case 'duplicate':
      case 'trash':
      case 'properties':
        return fileCommand(cmd);
      case 'go':
        return go(value);
      case 'open':
        return openSelected();
      case 'explorer': {
        const path = selected?.dir ? selected.path : info?.path;
        if (path === 'computer') return systemOpen('explorer');
        if (path) return open(path);
        return;
      }
      case 'back':
        if (cursor > 0) return go(timeline[cursor - 1], cursor - 1);
        return;
      case 'forward':
        if (cursor + 1 < timeline.length) return go(timeline[cursor + 1], cursor + 1);
        return;
      case 'up':
        return go(info?.parent);
      case 'refresh':
        return go(info?.path, cursor, [...picked].map(e => e.path));
      case 'newFolder':
        return newFolder();
      case 'cancel':
        sheet.hidden = true;
        return scroller.focus();
      case 'hidden':
        hidden = !hidden;
        return command('refresh');
      case 'search':
        return activateInput(search);
      case 'address':
        return activateInput(address);
      case 'grid':
      case 'list':
        mode = cmd;
        return draw();
      case 'sidebar':
        shell.classList.toggle('fd-compact');
        return;
      case 'more':
      case 'sort':
        return popup(cmd);
      case 'ascending':
      case 'descending':
        direction = cmd === 'ascending' ? 1 : -1;
        return draw();
    }
  }
  root.finderCommand = command;
  shell.addEventListener('click', (e) => {
    if (e.target.closest('.fd-rename')) return;
    const target = e.target.closest('button');
    if (target?.dataset.fd) return command(target.dataset.fd);
    if (target?.dataset.place) return go(target.dataset.place);
    if (target?.dataset.sort) {
      if (order === target.dataset.sort) direction *= -1;
      return command('sort.' + target.dataset.sort);
    }
    if (e.target.closest('.fd-title')) return command('address');
    if (e.target.closest('.fd-scroller')) {
      choose(Number(e.target.closest('.fd-item')?.dataset.index), false, e);
      scroller.focus({ preventScroll: true });
      if (prefs.singleClick && e.detail < 2 && !e.shiftKey && !e.ctrlKey) openSelected();
    }
  });
  items.addEventListener('dblclick', (e) => {
    if (e.target.closest('.fd-item')) {
      e.stopPropagation();
      if (!prefs.singleClick && !e.shiftKey && !e.ctrlKey && !editing) openSelected();
    }
  });
  shell.addEventListener('contextmenu', (e) => {
    if (e.target.closest('input')) return;
    e.preventDefault();
    e.stopPropagation();
    if (!sheet.hidden || !look.hidden || !info || !e.target.closest('.fd-main')) return;
    const index = Number(e.target.closest('.fd-item')?.dataset.index);
    if (!picked.has(current[index])) choose(index);
    else selected = current[index];
    popup('more', e);
  });
  const closeMenu = (e) => {
    if (!menu.hidden && !menu.contains(e.target) && !submenu.contains(e.target)) hideMenu();
  };
  // Fill the viewport after resizing, even when the first batch no longer scrolls.
  const fillViewport = () => {
    if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 240) appendRows();
  };
  const observer = new ResizeObserver(fillViewport);
  observer.observe(scroller);
  observer.observe(items);
  document.addEventListener('pointerdown', closeMenu, true);
  document.addEventListener('finder-files-changed', filesChanged);
  root.addEventListener(
    'dispose',
    () => {
      disposed = true;
      finishRename(false);
      unwatchVolumes();
      if (!look.hidden) closeLook();
      observer.disconnect();
      document.removeEventListener('pointerdown', closeMenu, true);
      document.removeEventListener('finder-files-changed', filesChanged);
    },
    { once: true },
  );
  search.addEventListener('input', draw);
  search.addEventListener('blur', () => {
    if (!search.value) hideSearch();
  });
  address.addEventListener('blur', hideAddress);
  $('.fd-footer input').addEventListener('input', (e) =>
    shell.style.setProperty('--fd-size', e.target.value + 'px'),
  );
  scroller.addEventListener('scroll', fillViewport);
  root.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (!look.hidden) {
      const key = {Escape:'close', ' ':'close', ArrowLeft:'prev', ArrowRight:'next', PageUp:'pagePrev', PageDown:'pageNext'}[e.key];
      if (key) {
        e.preventDefault();
        if (!e.repeat || key !== 'close') lookAction(key);
      }
      e.stopPropagation();
      return;
    }
    if (!sheet.hidden) {
      if (e.key === 'Escape') command('cancel');
      e.stopPropagation();
      return;
    }
    const key = e.key.toLowerCase();
    if (!menu.hidden) {
      const active = e.target.closest('.fd-menu') || menu;
      const buttons = [...active.querySelectorAll('button:not(:disabled)')];
      const index = buttons.indexOf(e.target);
      if (key === 'escape' || key === 'tab') hideMenu(true);
      else if (key === 'arrowup' || key === 'arrowdown') {
        const n = index < 0 ? (key === 'arrowup' ? buttons.length-1 : 0)
          : (index + (key === 'arrowup' ? -1 : 1) + buttons.length) % buttons.length;
        if (active === menu) submenu.hidden=true;
        buttons[n]?.focus();
      } else if (key === 'arrowright' && active === menu) openSection(buttons[index],true);
      else if (key === 'arrowleft' && active === submenu) {
        submenu.hidden = true;
        menu.querySelector('[data-fd="' + submenu.dataset.owner + '"]')?.focus();
      } else if ((key === 'enter' || key === ' ') && !e.repeat) buttons[index]?.click();
      e.preventDefault();e.stopPropagation();
      return;
    }
    const editable = e.target.closest('input,textarea,[contenteditable="true"]');
    if (editable && key !== 'escape' && key !== 'enter' && !(e.ctrlKey && ['l','f'].includes(key))) return;
    let action;
    if (e.ctrlKey && !e.altKey) {
      if (e.shiftKey) action = { n:'newFolder', c:'copyPath' }[key];
      else action = { f: 'search', l: 'address', 1: 'grid', 2: 'list', '.': 'hidden',
        a:'selectAll', c:'copy', x:'cut', v:'paste', i:'properties', d:'duplicate', o:'open' }[key];
    } else if (e.altKey) action = { arrowleft: 'back', arrowright: 'forward', arrowup: 'up', enter:'properties' }[key];
    else if (key === 'f5') action = 'refresh';
    else if (key === 'escape') {
      if (!address.hidden) {
        hideAddress();
        scroller.focus();
      } else if (!el('search').hidden) {
        hideSearch();
        draw();
        scroller.focus();
      } else if (selected) choose(-1);
      else return;
    } else if (e.target === address && key === 'enter') {
      const path = address.value.trim();
      if (path) go(path);
      scroller.focus();
    } else if (e.target === search && key === 'enter' && current.length) {
      scroller.focus();
      choose(0, true);
    } else if (e.target.closest('input, button')) return;
    else if (key === 'f2') action = 'rename';
    else if (key === 'delete' && !e.shiftKey) action = 'trash';
    else if (key === 'contextmenu' || e.shiftKey && key === 'f10') {
      const box = (items.children[current.indexOf(selected)] || scroller).getBoundingClientRect();
      popup('more',{clientX:box.left + 20, clientY:box.top + 18});
    }
    else if (key === ' ' && selected) { if (!e.repeat) action = 'preview'; }
    else if (key === 'enter') action = 'open';
    else if (key === 'backspace') action = 'back';
    else if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(key) && current.length) {
      const cols = mode === 'grid' ? getComputedStyle(items).gridTemplateColumns.split(' ').length : 1;
      const delta = { arrowleft: -1, arrowright: 1, arrowup: -cols, arrowdown: cols }[key];
      const index = selected ? current.indexOf(selected) + delta : 0;
      choose(Math.max(0, Math.min(current.length - 1, index)), true, e);
    } else return;
    if (action && !e.repeat) command(action);
    if (action || (!e.altKey && !e.ctrlKey)) {
      e.preventDefault();
      e.stopPropagation();
    }
  });
  tool('back').disabled = tool('forward').disabled = tool('preview').disabled = true;
  el('title').textContent = labels[initial] || '访达';
  el('empty').hidden = false;
  el('empty').textContent = '正在载入…';
  go(initial || 'home');
  rpc('account').then(account => {
    if (disposed || !Array.isArray(account?.clouds)) return;
    for (const cloud of account.clouds) {
      if (!cloud.path) continue;
      const row = document.createElement('button');
      row.dataset.place = cloud.path;
      row.innerHTML = glyph('cloud') + '<span>' + esc(cloud.name || 'OneDrive') + '</span>';
      row.title = cloud.path;
      row.setAttribute('aria-current', String(normalize(info?.path) === normalize(cloud.path)));
      el('clouds').append(row);
    }
  }).catch(() => { /* OneDrive is optional. */ });
  const unwatchVolumes = watchFinderVolumes(syncVolumes);
  if (initial !== 'computer') {
    rpc('finder.list', { path: 'computer' })
      .then((result) => {
        if (!disposed && place !== 'computer') showDrives(withLiveVolumes(result.entries));
      })
      .catch(() => {
        /* An unavailable volume should not block the rest of Finder. */
      });
  }
  scroller.focus({ preventScroll: true });
}
