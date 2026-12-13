'use strict';

// Activity Monitor. The table keeps a small pool of reusable rows. Process
// identity, detail requests and close requests never rely on a table index.
function mountActivity(root) {
  const ROW = 27, INTERVAL = 2000, SAMPLES = 48;
  const symbols = {
    quit:'M8 2.7h8L21.3 8v8L16 21.3H8L2.7 16V8ZM8.7 8.7l6.6 6.6m0-6.6-6.6 6.6',
    detail:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M11 11h1v5.5m-1.6 0h3.2M12 7.3v.4',
    pause:'M8 5v14m8-14v14', play:'M7 4.5 19 12 7 19.5Z',
    down:'m6 9 6 6 6-6', close:'M6 6l12 12M18 6 6 18',
    refresh:'M20 5v6h-6M4 19v-6h6M20 11a8 8 0 0 0-14-4M4 13a8 8 0 0 0 14 4',
    process:'M6 5h12q1 0 1 1v12q0 1-1 1H6q-1 0-1-1V6q0-1 1-1Zm3 4h6v6H9zM9 2v3m6-3v3M2 9h3m-3 6h3M19 9h3m-3 6h3M9 19v3m6-3v3',
  };
  const glyph = (key,n=17) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${key==='pause'?3:1.75}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${symbols[key]}"/></svg>`;
  const tool = (id,title,disabled=false) =>
    `<button data-am="${id}" title="${title}" aria-label="${title}" ${disabled?'disabled':''}>${glyph(id,19)}</button>`;
  const tabs = {
    cpu: {label:'CPU', chart:'CPU 负载', columns:['cpu','cpuTime','threads','memory']},
    memory: {label:'内存', chart:'内存使用率', columns:['memory','private','cpu','threads']},
    disk: {label:'磁盘', chart:'磁盘吞吐量', columns:['readRate','writeRate','readBytes','writeBytes']},
    network: {label:'网络', chart:'网络流量', columns:['readRate','writeRate','cpu','memory']},
  };
  const fields = {
    name:'进程名称', pid:'PID', cpu:'% CPU', cpuTime:'CPU 时间', threads:'线程',
    memory:'内存', private:'专用字节', readRate:'读取/秒', writeRate:'写入/秒',
    readBytes:'读取字节', writeBytes:'写入字节', parentPid:'父进程 PID', handles:'句柄', startedAt:'启动时间',
  };
  const descriptions = {
    cpu:'占全部逻辑处理器的百分比', cpuTime:'累计 CPU 时间',
    memory:'物理内存工作集', private:'为此进程提交的专用内存',
    readRate:'综合 I/O 读取速率', writeRate:'综合 I/O 写入速率',
    readBytes:'累计综合 I/O 读取量', writeBytes:'累计综合 I/O 写入量',
  };
  const span = (tag,count) => Array.from({length:count},()=>tag).join('');
  const metrics = span('<div><dt></dt><dd></dd></div>',3);
  root.innerHTML = `<section class="am-shell">
    <div class="am-content">
      <header class="am-toolbar" data-drag>
        <div class="am-left">${traffic()}
          <strong>活动监视器</strong>
          <div class="am-tools">${tool('quit','退出所选应用…',true)}${tool('detail','查看进程信息（Enter）',true)}</div>
        </div>
        <div class="am-tabs" role="group" aria-label="资源类别">${Object.entries(tabs).map(([id,t])=>
          `<button data-am-tab="${id}" aria-pressed="${id==='cpu'}">${t.label}</button>`).join('')}</div>
        <div class="am-right">
          <label class="am-search">${icon('search',15)}<input type="search" placeholder="搜索" spellcheck="false" aria-label="按名称或 PID 搜索（Ctrl + F）"></label>
        </div>
      </header>
      <div class="am-meta">
        <label><select aria-label="进程范围"><option value="all">所有进程</option><option value="app">窗口应用</option></select>${glyph('down',12)}</label>
        <span class="am-count"></span><span class="am-note"></span>
        <div class="am-status" role="status">正在读取…</div>
        ${tool('pause','暂停更新')}${tool('refresh','立即刷新（F5）')}
      </div>
      <div class="am-list">
        <div class="am-scroll" role="grid" tabindex="0" aria-label="进程列表">
          <div class="am-head" role="row"></div>
          <div class="am-body" role="rowgroup"></div>
        </div>
        <div class="am-empty">正在读取进程…</div>
      </div>
      <footer class="am-footer">
        <dl class="am-values">${metrics}</dl>
        <figure>
          <figcaption><strong></strong><span></span></figcaption>
          <div class="am-graph">
            <svg viewBox="0 0 300 60" preserveAspectRatio="none" aria-hidden="true">
              <path class="am-fill"/><path class="am-fill"/>
              <path class="am-trace"/><path class="am-trace"/>
            </svg>
            <small></small>
          </div>
        </figure>
        <dl class="am-summary">${metrics}</dl>
      </footer>
    </div>
    <div class="am-shade" hidden>
      <section class="am-card" role="dialog" aria-modal="true" aria-label="进程信息">
        <header><span class="am-badge"></span><div><strong></strong><small></small></div>
          ${tool('close','关闭（Esc）')}</header>
        <dl></dl><p role="status"></p>
        <footer><button data-am="cancel">完成</button><button data-am="request">退出…</button></footer>
      </section>
    </div>
  </section>`;
  const find = sel => root.querySelector(sel);
  const part = name => find('.am-' + name);
  const button = name => find('[data-am="' + name + '"]');
  const content = part('content'), head = part('head'), table = part('scroll'), body = part('body');
  const search = find('input'), scope = find('select'), shade = part('shade'), card = part('card');
  const chart = part('graph'), series = [...chart.querySelectorAll('path')];
  const setText = (node,value) => { if (node.textContent !== value) node.textContent = value; };
  const numeric = v => Number.isFinite(v) && v >= 0;
  const percent = n => numeric(n) ? n.toFixed(1)+'%' : '—';
  const number = n => numeric(n) ? n.toLocaleString('zh-CN') : '—';
  function bytes(n) {
    if (!numeric(n)) return '—';
    const unit = Math.min(5,Math.floor(Math.log(Math.max(1,n)) / Math.log(1024)));
    const value = n / (1024 ** unit);
    return value.toFixed(!unit || value >= 100 ? 0 : 1) + ' ' + ['B','KB','MB','GB','TB','PB'][unit];
  }
  const rate = n => numeric(n) ? bytes(n)+'/s' : '—';
  function duration(n) {
    if (!numeric(n)) return '—';
    const two = v => String(Math.floor(v)).padStart(2,'0');
    return [two(n/3600),two(n/60%60),two(n%60)].join(':');
  }
  function format(key,v) {
    if (!numeric(v)) return '—';
    switch (key) {
      case 'cpu': return v.toFixed(1);
      case 'memory': case 'private': case 'readBytes': case 'writeBytes': return bytes(v);
      case 'readRate': case 'writeRate': return rate(v);
      case 'startedAt': return new Date(v).toLocaleString('zh-CN',{hour12:false});
      case 'cpuTime': return duration(v);
      default: return String(v);
    }
  }
  const collator = new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
  const keyOf = p => p.id ? 'id:' + p.id : 'limited:' + p.pid + ':' + p.name;
  const canQuit = p => !!(p?.id && p.isApp && p.canQuit);
  const history = [], pool = [];
  let processes = new Map(), rows = [], system = null, selected = null, dialog = null;
  let tab = 'cpu', columns, sort = 'cpu', direction = -1;
  let disposed = false, paused = false, busy = false, timer = null, frame = 0, lastError = '';
  let holding = false, lastRead = 0;
  const cpuIcon = glyph('process',15);
  function badge(node,p) {
    const label = p.isApp ? (Array.from(p.name || '?')[0] || '?').toUpperCase() : '';
    if (node.dataset.badge === label) return;
    node.dataset.badge = label;
    if (label) {
      node.textContent = label;
      node.style.setProperty('--am-hue',(label.codePointAt(0)*43 % 360)+'deg');
    } else node.innerHTML = cpuIcon;
  }
  function addRow() {
    const node = document.createElement('div');
    node.className = 'am-row';
    node.setAttribute('role','row');
    node.innerHTML = '<div role="gridcell"><i class="am-badge"></i><bdi></bdi></div>' + span('<span role="gridcell"></span>',5);
    body.append(node);
    return {node, icon:node.querySelector('i'), label:node.querySelector('bdi'), values:[...node.querySelectorAll('span')]};
  }
  function paintRows() {
    const start = Math.max(0,Math.floor(table.scrollTop / ROW)-3);
    const visible = Math.max(0,Math.min(rows.length-start,Math.ceil(table.clientHeight/ROW)+6));
    while (pool.length < visible) pool.push(addRow());
    for (let i=0;i<pool.length;i++) {
      const {node,icon,label,values} = pool[i];
      if (i >= visible) { node.hidden = true; continue; }
      if (node.hidden) node.hidden = false;
      const index = start+i, p = rows[index], key = keyOf(p);
      if (node.dataset.index !== String(index)) {
        node.dataset.index = String(index);
        node.style.top = index*ROW+'px';
        node.setAttribute('aria-rowindex',String(index+2));
        node.classList.toggle('am-even',index%2===1);
      }
      if (node.dataset.key !== key || label.textContent !== p.name) {
        node.dataset.key = key;
        label.textContent = p.name;
        label.title = p.name + ' · PID ' + p.pid;
      }
      badge(icon,p);
      const on = selected === key;
      if (node.getAttribute('aria-selected') !== String(on)) node.setAttribute('aria-selected',String(on));
      for (let c=1;c<columns.length;c++) setText(values[c-1],format(columns[c],p[columns[c]]));
    }
    const current = processes.get(selected);
    button('detail').disabled = !current;
    button('quit').disabled = !canQuit(current) || !!lastError;
    button('quit').title = current && !canQuit(current) ? '仅支持正常关闭可访问的窗口应用' : '退出所选应用…';
  }
  function headers() {
    columns = ['name',...tabs[tab].columns,'pid'];
    content.dataset.tab = tab;
    head.innerHTML = columns.map(key => {
      const ordered = key === sort;
      return `<button role="columnheader" data-am-sort="${key}" title="${descriptions[key] || fields[key]}" aria-sort="${ordered ? direction > 0 ? 'ascending':'descending' : 'none'}">
        ${fields[key]}${ordered ? glyph('down',12) : ''}</button>`;
    }).join('');
    for (const b of root.querySelectorAll('[data-am-tab]')) b.setAttribute('aria-pressed',String(b.dataset.amTab===tab));
    part('note').textContent = ['network','disk'].includes(tab) ? '进程读写含文件、网络和设备 I/O' : '';
  }
  function orderRows(a,b) {
    const av = a[sort], bv = b[sort];
    if (sort === 'name') return direction*collator.compare(av,bv) || a.pid-b.pid;
    if (numeric(av) !== numeric(bv)) return numeric(av) ? -1 : 1;
    return (numeric(av) && (av-bv)*direction) || a.pid-b.pid;
  }
  function updateRows(reset=false) {
    const query = search.value.trim().toLowerCase();
    rows = Array.from(processes.values()).filter(p =>
      (scope.value !== 'app' || p.isApp) &&
      (!query || p.name.toLowerCase().includes(query) || String(p.pid).includes(query)));
    rows.sort(orderRows);
    if (!rows.includes(processes.get(selected))) selected = null;
    if (reset) table.scrollTop = 0;
    const height = rows.length*ROW+'px';
    if (body.style.height !== height) body.style.height = height;
    table.setAttribute('aria-rowcount',String(rows.length + 1));
    setText(part('count'), (rows.length === processes.size ? rows.length : rows.length+' / '+processes.size)+' 个进程');
    part('empty').hidden = !!rows.length;
    if (!rows.length) setText(part('empty'),lastError || (system?'未找到匹配的进程':'正在读取进程…'));
    paintRows();
  }
  function select(index,scroll=false) {
    if (rows[index]) {
      selected = keyOf(rows[index]);
      if (scroll) {
        const top = index*ROW, viewport = table.clientHeight - head.offsetHeight;
        if (top < table.scrollTop) table.scrollTop = top;
        else if (top+ROW > table.scrollTop+viewport) table.scrollTop = top+ROW-viewport;
      }
    } else selected = null;
    paintRows();
  }
  function lines(name,pairs) {
    const list = part(name);
    for (let i=0;i<3;i++) {
      const line = list.children[i], pair = pairs[i];
      setText(line.firstElementChild,pair[0]);
      setText(line.lastElementChild,pair[1]);
    }
  }
  const memoryUsage = s => numeric(s.memoryUsed) && s.memoryTotal > 0 ? 100*s.memoryUsed/s.memoryTotal : null;
  function graph() {
    const s = system || {};
    let values, summary, read;
    if (tab==='cpu') {
      values = [['用户',percent(s.user)],['系统',percent(s.kernel)],['闲置',percent(s.idle)]];
      summary = [['进程',number(s.processes)],['线程',number(s.threads)],['逻辑处理器',number(s.cores)]];
      read = p => [p.user,p.kernel];
    } else if (tab==='memory') {
      values = [['已用内存',bytes(s.memoryUsed)],['可用内存',bytes(s.memoryAvailable)],['物理内存',bytes(s.memoryTotal)]];
      summary = [['已提交',bytes(s.commit)],['提交上限',bytes(s.commitLimit)],['进程',number(s.processes)]];
      read = p => [memoryUsage(p)];
    } else {
      const net = tab==='network';
      values = net ? [['接收数据',rate(s.networkIn)],['发送数据',rate(s.networkOut)],['统计范围','活动网卡']]
        : [['读取数据',rate(s.diskRead)],['写入数据',rate(s.diskWrite)],['统计范围','物理磁盘']];
      summary = [['进程',number(s.processes)],['线程',number(s.threads)],['已运行',duration(s.uptime)]];
      read = net ? p => [p.networkIn,p.networkOut] : p => [p.diskRead,p.diskWrite];
    }
    lines('values',values);
    lines('summary',summary);
    const points = history.map(p => p ? read(p) : []);
    const samples = points.flat().filter(numeric);
    const relative = tab==='cpu' || tab==='memory';
    const max = relative ? 100 : Math.max(1,...samples);
    setText(find('.am-footer figcaption strong'),tabs[tab].chart);
    setText(find('.am-footer figcaption span'),tab==='cpu' ? percent(s.cpu) : tab==='memory' ?
      percent(memoryUsage(s)) : samples.length ? '峰值 '+rate(Math.max(...samples)) : '—');
    const missing = !read(s).some(numeric);
    const hint = chart.querySelector('small');
    hint.hidden = !missing;
    if (missing) setText(hint,history.length<2 ? '等待采样…' : '此项数据不可用');
    // Missing readings split the path. Do not invent a zero for the first
    // sample or interpolate over a suspended window or a permission error.
    for (let i=0;i<2;i++) {
      let trace = '', fill = '', first = '', last = '';
      const close = () => {
        if (first) fill += 'L'+last+' 60L'+first+' 60Z';
        first = '';
      };
      for (let j=0;j<points.length;j++) {
        const n = points[j][i];
        if (!numeric(n)) { close(); continue; }
        const x = ((j + SAMPLES - points.length) * 300 / (SAMPLES-1)).toFixed(1);
        const y = (59 - 58*Math.min(n/max,1)).toFixed(1);
        const step = (first?'L':'M') + x + ' ' + y;
        if (!first) first = x;
        last = x;
        trace += step + 'l0 0';
        fill += step;
      }
      close();
      series[i].setAttribute('d',fill);
      series[2+i].setAttribute('d',trace);
    }
  }

  function closeCard() {
    dialog = null;
    shade.hidden = true;
    content.inert = false;
    table.focus({preventScroll:true});
  }
  function renderCard() {
    if (!dialog) return;
    const live = processes.get(dialog.key);
    const p = live || dialog.record;
    const confirm = dialog.mode==='confirm';
    const status = card.querySelector('p');
    button('request').hidden = !canQuit(p);
    button('request').disabled = !!lastError || !live || dialog.waiting || dialog.failed;
    setText(button('cancel'),confirm?'取消':'完成');
    setText(button('request'),confirm?'请求退出':'退出…');
    card.dataset.mode = dialog.mode;
    card.setAttribute('role',confirm?'alertdialog':'dialog');
    card.setAttribute('aria-label',confirm?'确认退出应用':'进程信息');
    badge(card.querySelector('.am-badge'),p);
    setText(card.querySelector('strong'),p.name);
    setText(card.querySelector('small'),'PID '+p.pid+'　·　'+(p.isApp?'窗口应用':'进程'));
    const details = card.querySelector('dl');
    details.hidden = confirm;
    if (!confirm) {
      const data = {...p, ...dialog.extra};
      const pairs = ['cpu','cpuTime','memory','private','threads','handles','readRate','writeRate','parentPid','startedAt'];
      details.innerHTML = pairs.map(key =>
        `<div><dt>${fields[key]}</dt><dd>${esc(format(key,data[key]))}</dd></div>`).join('');
    }
    const note = !live ? '进程已结束或不再可见。' : lastError ? '状态暂时不可用，请稍后刷新。' :
      dialog.error || (confirm ? '向此应用的所有普通窗口发送退出请求？请先保存工作。应用可以提示保存或取消退出。' :
        dialog.waiting ? '正在读取进程信息…' : !p.id ? '访问受限，仅显示可读取的项目。' :
          '读写速率包含文件、网络和设备 I/O。' + (canQuit(p)?'':' 此进程不支持请求退出。'));
    setText(status,note);
  }
  async function showCard(mode) {
    const p = processes.get(selected);
    if (!p || (mode==='confirm' && (!canQuit(p) || lastError))) return;
    const state = {key:selected,record:p,mode,waiting:mode==='detail' && !!p.id};
    dialog = state;
    shade.hidden = false;
    content.inert = true;
    renderCard();
    button('cancel').focus({preventScroll:true});
    if (!state.waiting) return;
    try {
      const info = await rpc('activity.details',{id:p.id});
      if (info.id !== p.id) throw new Error('进程已变化，请重新选择。');
      state.extra = {parentPid:info.parentPid,handles:info.handles};
    } catch (e) {
      state.error = String(e.message || e);
      state.failed = true;
    }
    state.waiting = false;
    if (dialog === state && !disposed) renderCard();
  }
  async function requestQuit() {
    const state = dialog;
    if (!state || state.waiting || state.failed || lastError) return;
    if (state.mode !== 'confirm') return showCard('confirm');
    const p = processes.get(state.key);
    if (!canQuit(p) || p.id !== state.record.id) return;
    state.waiting = true;
    button('request').disabled = true;
    try {
      const result = await rpc('activity.quit',{id:p.id,confirmed:true});
      if (disposed) return;
      if (dialog===state) closeCard();
      toast(result?.requested ? '已向 '+result.requested+' 个窗口发送退出请求' : '没有可请求退出的窗口');
      schedule(600);
    } catch (error) {
      if (disposed || dialog !== state) return;
      state.error = String(error.message || error);
      state.waiting = false;
      state.failed = true;
      renderCard();
    }
  }
  function suspended() {
    return disposed || !root.isConnected || root.hidden || document.hidden || root.mounting ||
      root.matches('.win-flight,.is-dragging,.is-sizing,.stage-away,.immersive:not(.front)') ||
      (typeof currentDrag!=='undefined' && !!currentDrag) ||
      (typeof flights!=='undefined' && flights.size>0) ||
      (typeof overlay!=='undefined' && !overlay.hidden);
  }
  function schedule(delay=INTERVAL) {
    clearTimeout(timer);
    if (disposed || busy || paused || root.hidden || root.classList.contains('stage-away') || document.hidden) return;
    timer = setTimeout(()=>sample(false),delay);
  }
  function status() {
    const label = part('status');
    label.classList.toggle('am-error',!!lastError);
    label.title = lastError || '每 2 秒更新一次。— 表示暂无可读取的数据。';
    setText(label,lastError ? '未能刷新 · '+lastError : paused ? '已暂停' : system ? '每 2 秒' : '正在读取…');
    button('refresh').disabled = busy;
  }
  async function sample(manual) {
    if (disposed || busy || (!manual && paused)) return;
    if (holding || suspended()) return schedule(340);
    busy = true;
    status();
    try {
      const data = await rpc('activity.sample');
      if (holding || suspended() || (!manual && paused)) return;
      if (!data?.system || !Array.isArray(data.processes)) throw new Error('未返回有效的进程数据');
      lastError = '';
      system = data.system;
      processes = new Map(data.processes.map(p => [keyOf(p),p]));
      const now = Date.now();
      if (lastRead && now-lastRead > INTERVAL*2) history.push(null);
      lastRead = now;
      history.push(system);
      if (history.length > SAMPLES) history.splice(0,history.length-SAMPLES);
      updateRows();
      graph();
      renderCard();
    } catch (e) {
      if (suspended()) return;
      lastError = String(e.message || e);
      updateRows();
      renderCard();
    } finally {
      busy = false;
      if (!disposed) {
        if (!suspended()) status();
        schedule(suspended()?360:INTERVAL);
      }
    }
  }
  function chooseTab(next) {
    if (tab===next || !Object.hasOwn(tabs,next)) return;
    tab = next;
    sort = tabs[tab].columns[0];
    direction = -1;
    headers();
    updateRows(true);
    graph();
  }
  function changeSort(key) {
    if (!columns.includes(key)) return;
    direction = key===sort ? -direction : ['name','pid'].includes(key) ? 1 : -1;
    sort = key;
    headers();
    updateRows(true);
    table.focus({preventScroll:true});
  }
  function run(action) {
    switch (action) {
      case 'pause': {
        paused = !paused;
        const el = button('pause');
        el.innerHTML = glyph(paused?'play':'pause',19);
        el.title = paused?'继续更新':'暂停更新';
        el.setAttribute('aria-label',el.title);
        status();
        return schedule(0);
      }
      case 'refresh': return sample(true);
      case 'detail': return showCard('detail');
      case 'quit': return showCard('confirm');
      case 'close': case 'cancel': return closeCard();
      case 'request': return requestQuit();
    }
  }
  function release() { holding = false; }
  table.addEventListener('pointerdown',() => { holding=true; });
  window.addEventListener('pointerup',release,true);
  window.addEventListener('pointercancel',release,true);
  window.addEventListener('blur',release);
  root.addEventListener('click',e => {
    const b = e.target.closest('button');
    if (b) {
      if (b.disabled) return;
      if (b.dataset.amTab) return chooseTab(b.dataset.amTab);
      if (b.dataset.amSort) return changeSort(b.dataset.amSort);
      if (b.dataset.am) return run(b.dataset.am);
    }
    if (!shade.hidden) return;
    const row = e.target.closest('.am-row');
    if (row || e.target===body || e.target===table) {
      select(row ? Number(row.dataset.index) : -1);
      table.focus({preventScroll:true});
    }
  });
  table.addEventListener('dblclick',e => {
    if (e.target.closest('.am-row')) showCard('detail');
  });
  root.addEventListener('keydown',e => {
    if (e.isComposing) return;
    if (!shade.hidden) {
      if (e.key==='Escape') {
        e.preventDefault();
        closeCard();
      } else if (e.key==='Tab') {
        const options = [...card.querySelectorAll('button:not([hidden]):not(:disabled)')];
        const index = options.indexOf(document.activeElement);
        options[(index + (e.shiftKey?-1:1) + options.length) % options.length]?.focus();
        e.preventDefault();
      }
      e.stopPropagation();
      return;
    }
    if (e.ctrlKey && e.key.toLowerCase()==='f') { search.focus(); search.select(); }
    else if (e.key==='F5') { if (!e.repeat) sample(true); }
    else if (e.key==='Escape' && e.target===search) {
      search.value = ''; updateRows(true); table.focus();
    } else if (e.target===search && e.key==='Enter' && rows.length) {
      select(0,true); table.focus();
    } else if (e.target===table && rows.length) {
      const current = rows.indexOf(processes.get(selected));
      const page = Math.max(1,Math.floor((table.clientHeight-head.offsetHeight)/ROW));
      const delta = {ArrowUp:-1,ArrowDown:1,PageUp:-page,PageDown:page}[e.key];
      if (delta) select(Math.min(rows.length-1,Math.max(0,current < 0 ? 0 : current+delta)),true);
      else if (e.key==='Home' || e.key==='End') select(e.key==='Home'?0:rows.length-1,true);
      else if (e.key==='Enter' && selected) { if (!e.repeat) showCard('detail'); }
      else return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  search.addEventListener('input',()=>updateRows(true));
  scope.addEventListener('change',()=>updateRows(true));
  function resizeRows() {
    if (frame || disposed || root.hidden || document.hidden) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      if (!suspended()) paintRows();
    });
  }
  table.addEventListener('scroll',resizeRows,{passive:true});
  const sizeObserver = new ResizeObserver(resizeRows);
  sizeObserver.observe(table);
  function wake() {
    if (document.hidden || root.hidden || root.classList.contains('stage-away')) {
      release();
      clearTimeout(timer);
      return;
    }
    resizeRows();
    schedule(Math.max(0, INTERVAL-(Date.now()-lastRead)));
  }
  const visibility = new MutationObserver(wake);
  visibility.observe(root,{attributeFilter:['class','hidden']});
  document.addEventListener('visibilitychange',wake);
  root.addEventListener('dispose',() => {
    disposed = true;
    clearTimeout(timer);
    if (frame) cancelAnimationFrame(frame);
    sizeObserver.disconnect();
    visibility.disconnect();
    window.removeEventListener('pointerup',release,true);
    window.removeEventListener('pointercancel',release,true);
    window.removeEventListener('blur',release);
    document.removeEventListener('visibilitychange',wake);
  },{once:true});
  headers();
  graph();
  schedule(0);
}
