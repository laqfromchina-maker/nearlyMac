'use strict';

// Windows can report Internet access over Ethernet when the Wi-Fi radio is off.
// Keep just the last sampled glyph for the companion bar, never SSIDs or keys.
let wifiSample = null;
function wifiSignal(raw, size = 19) {
  if (raw == null || !Number.isFinite(raw)) return icon('wifi', size);
  const level = raw <= 0 ? 0 : raw < 35 ? 1 : raw < 67 ? 2 : 3;
  const paths = [
    'M8.25 16.3a5.8 5.8 0 0 1 7.5 0L12 20.7Z',
    'M4.6 12a11.5 11.5 0 0 1 14.8 0l-2.5 2.95a7.65 7.65 0 0 0-9.8 0Z',
    'M.8 7.55a17.4 17.4 0 0 1 22.4 0l-2.55 3a13.45 13.45 0 0 0-17.3 0Z',
  ];
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">${paths.map((d,i)=>
    `<path opacity="${level > i ? 1 : .26}" d="${d}"/>`).join('')}</svg>`;
}
function wifiBarIcon() {
  return wifiSample && Date.now() - wifiSample.at < 45000 ? wifiSample.glyph : icon('wifi',19);
}
function wifiSummary(adapters) {
  const activeAdapter = adapters.find(a=>a.connected);
  const current = activeAdapter?.networks.find(n=>n.active);
  const label = activeAdapter ? current?.ssid || '已连接' : !adapters.length ? '无适配器' : '未连接';
  const glyph = activeAdapter ? wifiSignal(current?.signal) : icon('off',19);
  const changed = wifiBarIcon() !== glyph;
  wifiSample = {glyph, at:Date.now()};
  const button = $('#bar [data-s="network"]');
  if (button && changed) {
    button.innerHTML = glyph;
    window.sendBars?.(true);
  }
  return {label,glyph,connected:!!activeAdapter};
}
async function mountWifiTile(tile) {
  tile.setAttribute('aria-haspopup','dialog');
  tile.insertAdjacentHTML('beforeend',icon('right',13));
  try {
    const adapters = await rpc('network.wifi');
    if (!tile.isConnected) return;
    const {label,glyph,connected} = wifiSummary(adapters);
    const badge = $('i',tile);
    badge.classList.toggle('enabled',connected);
    badge.innerHTML = glyph;
    $('small',tile).textContent = label;
    tile.title = label;
  } catch {
    if (tile.isConnected) $('small',tile).textContent = '查看详情';
  }
}

function showWifi(owner, fromCenter = false) {
  const x = fromCenter ? innerWidth : owner.getBoundingClientRect().x - 146;
  pop('<div class="wf-panel" role="dialog" aria-label="Wi-Fi"></div>',x,34,'wifi-quick',owner);
  const panel = $('.wf-panel', popup);
  let adapters = [], radios = [], wlanError = '', radioError = '';
  let loading = true, busy = false, actions = [], pending = null, message = '', failed = false;
  const note = (text,bad=false) => `<div class="wf-note${bad?' problem':''}">${esc(text)}</div>`;
  const errorText = error => String(error?.message || error);
  const later = delay => new Promise(resolve=>setTimeout(resolve,delay));
  function command(action, data, heading, detail, label, destructive=false) {
    const index = actions.push({action,data,heading,detail,label,destructive})-1;
    return `data-command="${index}" ${busy||loading?'disabled':''}`;
  }
  function radioSwitch(radio) {
    const {name,enabled,canChange} = radio;
    const label = enabled ? '关闭' : '开启';
    const attrs = canChange ? command('setRadio',{kind:'wifi',name,enabled:!enabled},
      label+' Wi-Fi？',enabled?'使用此无线网卡的连接将断开。':name,label,enabled) : 'disabled';
    return `<button class="wf-switch" ${attrs} role="switch" aria-checked="${!!enabled}"
      aria-label="Wi-Fi ${esc(name)}" title="${esc(canChange?label+' Wi-Fi':'设备或系统策略不允许切换')}"></button>`;
  }
  function row(adapter, network, active=false) {
    const {ssid,profile,secure,available,signal} = network;
    const known = saved(adapter,network);
    const label = ssid || (active ? '当前 Wi-Fi' : '隐藏的网络');
    const quality = Number.isFinite(signal) ? Math.min(100,Math.max(0,Math.round(signal))) : null;
    const security = secure === true ? '加密网络，需密码或凭据' : secure === false ? '开放网络' : '';
    const status = active ? '已连接' : !available ? '不可用' : known ? '已保存' : secure ? '加密网络' : '开放网络';
    const detail = [status,quality == null ? '' : quality+'%',secure === false && status!=='开放网络'?'开放网络':''].filter(Boolean).join(' · ');
    const title = [label,security,quality == null?'':'信号 '+quality+'%'].filter(Boolean).join(' · ');
    const attrs = active ? command('disconnect',{id:adapter.id},'断开与“'+label+'”的连接？',
      '已保存的网络配置会保留。','断开',true)
      : known && available ? command('connect',{id:adapter.id,profile},'连接“'+label+'”？',
        adapter.connected?'将切换当前的 Wi-Fi 连接。':'使用 Windows 已保存的网络配置。','连接') : '';
    const tag = attrs ? 'button' : 'div';
    return `<${tag} class="wf-row ${active?'current':''}" ${attrs} title="${esc(title)}">
      <i>${wifiSignal(quality,18)}</i>
      <span class="wf-identity"><bdi>${esc(label)}</bdi><small>${esc(detail)}</small></span>
      ${secure?'<span class="wf-lock" aria-label="受保护的网络">'+icon('lock',15)+'</span>':''}
      ${attrs?'<span class="wf-choice">'+(active?'断开':'连接')+'</span>':''}
    </${tag}>`;
  }
  function saved(adapter,network) {
    return !!network.profile && (network.saved === true || adapter.profiles.includes(network.profile));
  }
  function adapterList(adapter) {
    const group = (name,items) => items.length
      ? `<h4>${name}</h4>${items.map(n=>row(adapter,n)).join('')}` : '';
    const found = adapter.networks.find(n=>n.active);
    const known = [], other = [];
    for (const n of adapter.networks) {
      if (n.active) continue;
      (saved(adapter,n) ? known : other).push(n);
    }
    const bySignal = (a,b) => b.signal-a.signal;
    let html = adapters.length > 1 ? `<div class="wf-adapter">${esc(adapter.name)}</div>` : '';
    if (adapter.connected) html += row(adapter,found || {},true);
    if (adapter.error) html += note(adapter.error,true);
    html += group('已知网络',known.sort(bySignal)) + group('其他网络',other.sort(bySignal));
    if (other.length) html += note('首次连接新网络，请先在 Windows 中完成验证。');
    if (!adapter.connected && !adapter.error && !known.length && !other.length) {
      html += note('未发现附近的 Wi-Fi 网络。请稍后刷新。');
    }
    return html;
  }
  function list() {
    if (loading && !adapters.length) return note('正在读取无线网络…');
    const off = radios.length > 0 && radios.every(r=>!r.enabled);
    let html = radios.length > 1 ? radios.map(r=>
      `<div class="wf-radio"><bdi>${esc(r.name)}</bdi>${radioSwitch(r)}</div>`).join('') : '';
    if (wlanError) html += note(wlanError,true);
    else if (off) html += note(radios.some(r=>r.canChange)
      ? 'Wi-Fi 已关闭。开启后即可查看附近的网络。' : 'Wi-Fi 已关闭，请检查硬件开关或系统策略。');
    else if (!adapters.length) html += note('未检测到无线网卡。请检查设备是否已启用并安装驱动程序。');
    else html += adapters.map(adapterList).join('');
    if (radioError && !wlanError && adapters.length) html += note('Wi-Fi 开关不可用。'+radioError);
    return html;
  }
  function render() {
    if (!panel.isConnected) return;
    const top = $('.wf-list',panel)?.scrollTop || 0;
    actions = [];
    panel.innerHTML = `
      <div class="wf-head">
        ${fromCenter?`<button data-back title="返回控制中心" aria-label="返回控制中心">${icon('left',17)}</button>`:''}
        <strong>Wi-Fi</strong>
        <button data-refresh title="刷新网络" aria-label="刷新网络" ${loading||busy?'disabled':''}>${icon('refresh',17)}</button>
        ${radios.length===1 ? radioSwitch(radios[0]) : ''}
      </div>
      <div class="wf-list" aria-busy="${loading||busy}">${list()}</div>
      <div role="status" class="wf-message ${failed?'problem':''}" ${message?'':'hidden'}>${esc(message)}</div>
      <button class="wf-settings" data-settings>Wi-Fi 设置…</button>
      ${pending?`<div class="wf-cover"><div class="wf-confirm" role="alertdialog" aria-modal="true" aria-labelledby="wf-question">
        <strong id="wf-question">${esc(pending.heading)}</strong>
        <span>${esc(pending.detail)}</span>
        <div><button data-cancel>取消</button><button data-apply class="${pending.destructive?'warn':''}">${pending.label}</button></div>
      </div></div>`:''}`;
    $('.wf-list',panel).scrollTop = top;
    if (pending) {
      for (const el of panel.children) if (!el.classList.contains('wf-cover')) el.inert = true;
      $('[data-cancel]',panel).focus({preventScroll:true});
    }
  }
  async function load() {
    // A missing radio API or denied location permission must not suppress the
    // other result. Discard replies if this popup has already been replaced.
    const [wl,rs] = await Promise.allSettled([rpc('network.wifi'), rpc('network.radios')]);
    if (!panel.isConnected) return;
    adapters = wl.status === 'fulfilled' ? wl.value : [];
    radios = rs.status === 'fulfilled' ? rs.value.filter(r=>r.kind==='wifi') : [];
    wlanError = wl.status === 'rejected' ? errorText(wl.reason) : '';
    radioError = rs.status === 'rejected' ? errorText(rs.reason) : '';
    if (!wlanError) wifiSummary(adapters);
  }
  async function refreshList() {
    loading=true; message=''; failed=false; render();
    await load();
    loading=false; render();
  }
  function confirmed({action,data}) {
    if (action === 'setRadio') return radios.some(r=>r.name===data.name && r.enabled===data.enabled);
    const adapter = adapters.find(a=>a.id===data.id);
    if (!adapter) return false;
    return action === 'disconnect' ? !adapter.connected :
      adapter.connected && adapter.networks.some(n=>n.active && n.profile===data.profile);
  }
  async function apply(item) {
    pending=null; busy=true; failed=false;
    message = item.action==='connect' ? '正在连接网络…' : '正在更新 Wi-Fi…'; render();
    try {
      await rpc('network.'+item.action,item.data);
      let done=false;
      for (const delay of [850,1600,3000,3500]) {
        await later(delay);
        if (!panel.isConnected) return;
        await load();
        if (!panel.isConnected) return;
        if (confirmed(item)) { done=true; break; }
        render();
      }
      message=done ? '' : '请求已提交，尚未确认结果。请稍后刷新。';
    } catch (error) {
      message=errorText(error); failed=true;
    } finally {
      busy=false; render();
    }
  }
  function cancel() {
    pending=null; render(); $('[data-refresh]',panel)?.focus({preventScroll:true});
  }
  panel.addEventListener('keydown',e=>{
    if (e.key==='Escape' && pending) { e.preventDefault(); e.stopPropagation(); cancel(); }
  });
  panel.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if (!button || button.disabled) return;
    const d=button.dataset;
    if (pending) {
      if ('apply' in d) apply(pending);
      if ('cancel' in d) cancel();
    } else if ('back' in d) controls(owner);
    else if ('settings' in d) { dismiss(); openApp('settings','network'); }
    else if (!loading && !busy) {
      if ('refresh' in d) refreshList();
      else if ('command' in d) { pending=actions[Number(d.command)]; render(); }
    }
  });
  refreshList();
}
