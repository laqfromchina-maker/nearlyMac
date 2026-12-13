'use strict';
let macAppsArtId = 0;
// Last trial lives for the current desktop session only. Never persist program output.
const macTrialReports = new Map();
function macAppsIcon() {
  const name = 'macvault' + ++macAppsArtId;
  return `<svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true">
    <defs>
      <linearGradient id="${name}bg" x2=".28" y2="1">
        <stop stop-color="#75ceff"/><stop offset=".52" stop-color="#2788ff"/><stop offset="1" stop-color="#2839d4"/>
      </linearGradient>
      <linearGradient id="${name}tile" x2="0" y2="1">
        <stop stop-color="white"/><stop offset="1" stop-color="#b9ddff"/>
      </linearGradient>
    </defs>
    <rect x="4" y="4" width="92" height="92" rx="22" fill="url(#${name}bg)" stroke="#fff5"/>
    <path d="M22 31 50 14l28 17-28 17Z" fill="#ffffff"/>
    <path d="M20 36l27 16v34L20 69Z" fill="url(#${name}tile)"/>
    <path d="M80 36 53 52v34l27-17Z" fill="#89c3ff"/>
    <path d="M32 25 61 43l6-4-29-18Z" fill="#76bafd"/>
    <path d="m60 48 7-4v12l-7 4Z" fill="#3c74e6"/>
    <path d="m27 61 12 7m-12-2 7 4" stroke="#5981e0" stroke-width="2.4" stroke-linecap="round"/>
  </svg>`;
}

function mountMacApps(root, initial) {
  const local = (s) => $(s, root);
  const bytes = (size) =>
    size >= 1073741824 ? (size / 1073741824).toFixed(2) + ' GB' : (size / 1048576).toFixed(1) + ' MB';
  const picture = (pkg) =>
    /^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(pkg?.icon || '')
      ? `<img alt="" src="${pkg.icon}">`
      : macAppsIcon();
  const field = (label, text) => `<dt>${label}</dt><dd>${esc(text || '未注明')}</dd>`;
  root.innerHTML = `<section class="mv" aria-label="Mac 应用资料库">
    <header data-drag>
      ${traffic()}<strong>Mac 应用资料库</strong>
      <button data-mv="refresh" title="刷新资料库和桌面文件">${icon('refresh', 17)}</button>
      <button data-mv="import" class="mv-add">${icon('plus', 15)}导入镜像…</button>
    </header>
    <div class="mv-layout">
      <aside>
        <h4>兼容层</h4>
        <button data-mv="diagnose" aria-pressed="false">${icon('screen',17)}<span>兼容性自检</span></button>
        <h4>资料库</h4>
        <div class="mv-list"></div>
        <h4>桌面与下载中的镜像</h4>
        <div class="mv-desktop"></div>
        <footer></footer>
      </aside>
      <section class="mv-page"></section>
    </div>
    <div class="mv-confirm" hidden>
      <section role="dialog" aria-modal="true" aria-label="确认移除">
        <strong>从资料库移除副本？</strong>
        <p></p><div>
          <button data-mv="cancel">取消</button>
          <button data-mv="remove">移除副本</button>
        </div>
      </section>
    </div>
  </section>`;
  const page = local('.mv-page'),
    modal = local('.mv-confirm');
  let apps = [],
    desktop = [],
    selected = typeof initial === 'string' ? initial : initial?.id,
    locked = false,
    generation = 0, runtime = {}, disposed = false, trial = '', timer = 0;
  root.addEventListener('dispose',()=>{
    disposed=true;generation++;clearInterval(timer);
    if(trial)rpc('mac.stop',{id:trial}).catch(()=>{});
  },{once:true});

  function pick(id) {
    selected = id;
    local('[data-mv=diagnose]').setAttribute('aria-pressed',String(id==='panel'));
    for (const button of $$('[data-package]', root)) {
      button.setAttribute('aria-pressed', String(button.dataset.package === selected));
    }
    page.scrollTop = 0;
    modal.hidden = true;
  }
  function diagnose(){
    pick('panel');
    const report=macTrialReports.get('panel');
    const keys=['加载 Intel 64 位 Mach-O 二进制文件','识别 Objective-C 类','创建 AppKit 窗口并读回标题','挂载文本框并检查内容'];
    const done=report?.completed||0;
    const status=!runtime.available?'运行时未就绪':!report?'尚未运行检查':report.verified?'四项检查通过':report.result==='stopped'?'检查已停止':'自检未完成';
    page.innerHTML=`<div class="mv-detail mv-selftest">
      <div class="mv-hero"><div class="mv-image">${macAppsIcon()}</div>
      <div><h2>兼容性自检</h2><span>Scion ${esc(runtime.version||'0.2.0')} · Windows x64</span><small>本机离线测试</small></div></div>
      <p>仅运行 nearlyMac 自带的 Rust 示例，在临时 Windows AppContainer 中创建一个隐藏的 macOS 窗口。无需连接网络，也不会执行导入的应用。</p>
      <div class="mv-test"><div class="mv-tools"><div><strong aria-live="polite">${status}</strong>
      <small>${report?.isolated?'已验证容器'+(Number.isFinite(report.ms)?' · 运行 '+report.ms+' 毫秒':'')+(report.exitCode?' · '+esc(report.exitCode):''):'单次程序检查最长 12 秒'}</small></div>
      ${runtime.available?`<button data-mv="selfcheck" class="mv-primary">${report?'再次运行示例':'运行内置示例'}</button>`:'<button data-mv="refresh">重新检测</button>'}</div>
      <ol>${keys.map((label,i)=>`<li class="${i<done?'passed':''}"><span>${i+1}</span>${label}<b>${i<done?'已通过':i===done&&report&&!report.verified&&report.result!=='stopped'?'未通过':'待检查'}</b></li>`).join('')}</ol>
      ${!runtime.available?'<p>请重新运行 nearlyMac 安装包修复组件。便携版需要安装 7-Zip，并将官方 scion-0.2.0-windows-x64.zip 原样放在 nearlyMac.exe 同一目录。</p>':''}
      ${report?.diagnostic&&!report.verified?`<details><summary>查看自检信息</summary><div class="mv-binary"><code>${esc(report.diagnostic)}</code></div></details>`:''}
      </div>
      <div class="mv-alert">${icon('info',18)}<div><strong>如何理解结果</strong>
      <p>自检只验证加载器和基础窗口接口。具体应用仍可能依赖缺失的系统服务、框架或联网权限。</p></div></div>
    </div>`;
  }
  async function checkPanel(){
    if(!runtime.available||locked||selected!=='panel'||disposed)return;
    locked=true;trial='panel';
    const run=local('[data-mv=selfcheck]');
    run.dataset.mv='stop';run.textContent='停止';
    local('.mv-selftest .mv-tools strong').textContent='正在校验并运行示例…';
    local('.mv-selftest .mv-tools small').textContent='仅使用内置文件';
    local('.mv-selftest ol').innerHTML='<progress></progress>';
    try {macTrialReports.set('panel',await rpc('mac.selfcheck',{confirm:true}));}
    catch(e){macTrialReports.set('panel',{result:'error',diagnostic:e.message||String(e)});}
    finally {locked=false;trial='';if(!disposed)diagnose();}
  }
  function library() {
    local('.mv-list').innerHTML =
      apps
        .map(
          (pkg) => `<button data-package="${esc(pkg.id)}" title="${esc(pkg.name)}">
      <span class="mv-small">${picture(pkg)}</span><span>${esc(pkg.name)}<small>${esc(pkg.version || 'Mac 应用')}</small></span></button>`,
        )
        .join('') || '<small>尚未导入应用</small>';
    local('.mv-desktop').innerHTML =
      desktop
        .map(
          (pkg, index) => `<button data-source="${index}" title="${esc(pkg.path)}">
      ${icon('download', 16)}<span>${esc(pkg.file)}</span></button>`,
        )
        .join('') || '<small>未找到 .dmg 文件</small>';
    local('.mv-layout footer').textContent =
      apps.length + ' 份镜像 · ' + bytes(apps.reduce((sum, p) => sum + Number(p.size), 0));
  }
  function details(pkg) {
    pick(pkg.id);
    const modes=pkg.architectures.filter(n=>['x86_64','arm64'].includes(n));
    const canTry=runtime?.available&&modes.length;
    const frameworks = pkg.dependencies
      .filter((s) => typeof s === 'string' && s.includes('.framework/'))
      .map((s) => s.split('/').pop())
      .slice(0, 3);
    const reason = frameworks.length
      ? '它依赖 ' + frameworks.join('、') + ' 等 macOS 框架。'
      : '它需要兼容的 macOS 动态加载器和系统框架。';
    page.innerHTML = `<div class="mv-detail">
      <div class="mv-hero">
        <div class="mv-image">${picture(pkg)}</div>
        <div><h2>${esc(pkg.name)}</h2>
        <span>${esc(pkg.version || '未知版本')}${pkg.build ? ' (' + esc(pkg.build) + ')' : ''} · ${bytes(pkg.size)}</span>
        <small>${esc(pkg.bundleId)}</small></div>
      </div>
      <div class="mv-alert">${icon('info', 18)}<div>
        <strong>已导入 · macOS 应用</strong>
        <p>${esc(reason)}兼容性取决于 Scion 对所需框架和系统接口的支持。</p>
      </div></div>
      <div class="mv-test">
        <div class="mv-tools"><div><strong>Scion · 离线试运行</strong><small>实验性功能 · 无需虚拟机</small></div>
        ${canTry?`<label class="mv-mode"><select aria-label="试运行架构">${modes.map(n=>`<option value="${n}">${n==='arm64'?'Apple Silicon':'Intel 64 位'}</option>`).join('')}</select></label><button data-mv="try" class="mv-primary">试运行…</button>`:''}</div>
        <p>${canTry?'仅试运行受信任的应用。临时环境不联网，退出后不保留数据。':!modes.length?'仅支持 Intel 64 位和 Apple Silicon 程序。':'请运行 nearlyMac 安装包修复 7-Zip 和 Scion，或按便携版说明配置。'}</p>
        <section class="mv-report" aria-live="polite"></section>
      </div>
      ${String(pkg.bundleId).toLowerCase()==='com.tencent.qq'?`<div class="mv-test">
        <div class="mv-tools"><div><strong>QQ · Windows 应用</strong><small>WinGet · Tencent.QQ.NT</small></div>
        <button data-mv="qq-store">在商店查看</button></div>
        <p>这是独立的 Windows 版本。查看详情不会安装软件，通过商店确认安装会更改 Windows。此 Mac 镜像保持原样。</p></div>`:''}
      <h3>应用信息</h3>
      <dl>
        ${field('最低系统', pkg.minOS ? 'macOS ' + pkg.minOS : '')}
        ${field('处理器架构', pkg.architectures.join('、'))}
        ${field('安装包', pkg.file)}
      </dl>
      <details>
        <summary>Mach-O 详情与依赖项（${pkg.dependencies.length}）</summary>
        <div class="mv-binary">
          ${pkg.targets.map((t) => `<span>${esc(t.arch)}　最低版本 ${esc(t.minOS || '未注明')}　SDK ${esc(t.sdk || '未注明')}</span>`).join('')}
          <code>${esc(pkg.dependencies.join('\n') || '未读取到动态依赖项')}</code>
        </div>
      </details>
      <details><summary>副本位置与 SHA-256</summary>
        <div class="mv-binary"><code>${esc(pkg.path)}</code><code>${esc(pkg.id)}</code></div>
      </details>
      <div class="mv-bottom"><small>此副本未注册为 Windows 应用</small><button data-mv="ask">移除副本…</button></div>
    </div>`;
    showReport(pkg.id);
  }
  function showReport(id){
    const report=macTrialReports.get(id), box=local('.mv-report');
    if(!box||!report||selected!==id||disposed)return;
    const result={failed:'应用异常退出',stopped:'已停止',timeout:'试运行时限已到',exited:'进程正常退出',error:'未能试运行'}[report.result]||'试运行已结束';
    box.innerHTML=`<strong>${result}</strong><small>${esc(report.arch)}${report.exitCode?' · 退出码 '+esc(report.exitCode):''}${Number.isFinite(report.ms)?' · '+report.ms+' 毫秒':''}</small>
      ${report.result==='failed'?'<p>应用未能正常运行。资料库副本仍可保留，等待兼容层更新。</p>':''}
      ${report.diagnostic?`<details><summary>查看诊断信息</summary><div class="mv-binary"><code>${esc(report.diagnostic)}</code></div></details>`:''}`;
  }
  async function tryApplication(pkg){
    const id=pkg.id,arch=local('.mv-mode select')?.value;
    if(disposed||locked||!arch||!runtime.available)return;
    locked=true; trial=id;
    const box=local('.mv-report'),run=local('[data-mv=try]');
    local('.mv-mode select').disabled=true;
    run.dataset.mv='stop';run.textContent='停止';
    const status=local('.mv-layout footer');
    box.innerHTML='<progress></progress><small>正在准备临时环境…</small>';
    let checking=false;
    timer=setInterval(async()=>{
      if(checking||disposed||trial!==id)return;
      checking=true;
      try{
        const active=(await rpc('mac.runtime')).active;
        if(!disposed&&trial===id&&active?.id===id&&$('.mv-report small',root)){
          $('.mv-report small',root).textContent=active.phase;
          status.textContent='正在试运行 '+pkg.name;
        }
      }catch{}finally{checking=false;}
    },600);
    try{
      const report=await rpc('mac.trial',{id,arch,confirm:true});
      macTrialReports.set(id,{...report,arch});
    }catch(error){macTrialReports.set(id,{arch,result:'error',diagnostic:error.message||String(error)});}
    finally{
      clearInterval(timer);trial='';locked=false;
      if(!disposed){library();details(pkg);}
    }
  }
  function importer(candidate = null) {
    pick(null);
    page.innerHTML = `<div class="mv-form">
      <div class="mv-image">${macAppsIcon()}</div>
      <h2>导入 Mac 磁盘镜像</h2>
      <p>将 .dmg 复制到 nearlyMac 的本地资料库，检查应用版本、架构和依赖项。原文件保持不变。</p>
      <label>镜像路径</label>
      <div class="mv-choose"><input aria-label="镜像路径" placeholder="选择文件或粘贴完整路径" spellcheck="false"><button data-mv="choose">浏览…</button></div>
      <small class="mv-size"></small>
      <button data-mv="submit" class="mv-primary">导入并检查</button>
      <small>安装版已附带 7-Zip。仅支持根目录包含单个 .app 的镜像，不会安装或启动包内程序。</small>
    </div>`;
    const input = $('input', page);
    if (candidate) {
      input.value = candidate.path;
      $('.mv-size', page).textContent = '副本将占用 ' + bytes(candidate.size);
    }
    input.oninput = () => ($('.mv-size', page).textContent = '');
    input.onkeydown = (e) => {
      if (!e.isComposing && e.key === 'Enter') $('[data-mv=submit]', page).click();
    };
  }
  async function load(id = selected) {
    const current = ++generation;
    const [listed, found, engine] = await Promise.all([rpc('mac.list'), rpc('mac.discover').catch(() => []), rpc('mac.runtime').catch(()=>({}))]);
    if (current !== generation || !root.isConnected) return;
    runtime = engine||{};
    apps = listed;
    desktop = found;
    library();
    if(id==='panel'){diagnose();return;}
    const pkg = apps.find((p) => p.id === id) || apps[0];
    if (pkg) details(pkg);
    else importer();
  }
  async function change(action, data) {
    if (locked) return;
    locked = true;
    const button = $('[data-mv=submit]', page);
    if (button) button.textContent = '正在读取并校验镜像…';
    root.setAttribute('aria-busy', 'true');
    local('.mv-layout footer').textContent = button ? '正在导入…' : '正在校验并移除…';
    try {
      const result = await rpc(action, data);
      document.dispatchEvent(new CustomEvent('mac-changed'));
      if (root.isConnected) await load(result?.id);
      toast(result ? '镜像副本已保存到资料库' : '资料库副本已移除，原件保留');
    } catch (error) {
      if (button) button.textContent = '导入并检查';
      library();
      pick(selected);
      toast(error);
    } finally {
      locked = false;
      root.removeAttribute('aria-busy');
    }
  }
  root.showPackage = (id) => {
    if (!locked) load(id).catch(toast);
  };
  root.addEventListener('click', async (e) => {
    const button = e.target.closest('button');
    if(button?.dataset.mv==='stop'&&trial){
      button.disabled=true;button.textContent='正在停止…';
      rpc('mac.stop',{id:trial}).catch(toast);return;
    }
    if (!button || locked || disposed) return;
    const d = button.dataset;
    if(!modal.hidden&&!modal.contains(button))return;
    if (d.package) {
      const pkg = apps.find((p) => p.id === d.package);
      if (pkg) details(pkg);
      return;
    }
    if (d.source !== undefined) return importer(desktop[Number(d.source)]);
    const pkg = apps.find((p) => p.id === selected);
    switch (d.mv) {
      case 'diagnose':diagnose();break;
      case 'selfcheck':await checkPanel();break;
      case 'qq-store':
        if(String(pkg?.bundleId).toLowerCase()==='com.tencent.qq')openApp('store',{package:'Tencent.QQ.NT'});
        break;
      case 'refresh':
        await load();
        break;
      case 'import':
        importer();
        break;
      case 'choose': {
        const path = await rpc('mac.choose');
        if (path && $('input', page)) {
          $('input', page).value = path;
          $('.mv-size', page).textContent = '';
        }
        break;
      }
      case 'submit': {
        const path = $('input', page)
          .value.trim()
          .replace(/^"(.*)"$/, '$1');
        if (!path) return toast('请先选择 .dmg 文件');
        await change('mac.import', { path });
        break;
      }
      case 'try':
        if (!pkg||!runtime.available) return;
        modal.dataset.kind='trial';
        modal.querySelector('[role=dialog]').setAttribute('aria-label','确认试运行');
        $('strong',modal).textContent='试运行“'+pkg.name+'”？';
        $('p',modal).textContent='Scion 将执行此 Mac 程序，应用签名未验证。仅继续打开你信任的文件。使用无网络权限的 Windows AppContainer，禁用剪贴板，限时 3 分钟。关闭资料库或停止试运行后临时数据会清除。';
        $('[data-mv=remove]',modal).textContent='隔离试运行';
        modal.hidden=false;
        $('[data-mv=cancel]',modal).focus();
        break;
      case 'ask':
        if (!pkg) return;
        modal.dataset.kind='remove';
        modal.querySelector('[role=dialog]').setAttribute('aria-label','确认移除');
        $('strong',modal).textContent='从资料库移除副本？';
        $('[data-mv=remove]',modal).textContent='移除副本';
        $('p', modal).textContent =
          '移除“' +
          pkg.name +
          '”的镜像副本及检查记录，将释放 ' +
          bytes(pkg.size) +
          '。原始 .dmg 文件会保留。';
        modal.hidden = false;
        $('[data-mv=cancel]', modal).focus();
        break;
      case 'cancel':
        modal.hidden = true;
        break;
      case 'remove':
        if (!pkg || modal.hidden) return;
        modal.hidden = true;
        if(modal.dataset.kind==='trial'){await tryApplication(pkg);break;}
        if(modal.dataset.kind==='remove'){
          await change('mac.remove', { id: pkg.id, confirm: true });
          macTrialReports.delete(pkg.id);
        }
        break;
    }
  });
  root.addEventListener('keydown', (e) => {
    if (modal.hidden) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      modal.hidden = true;
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      $(
        document.activeElement?.dataset.mv === 'cancel' ? '[data-mv=remove]' : '[data-mv=cancel]',
        modal,
      ).focus();
    }
  });
  page.textContent = '正在读取资料库…';
  load().catch((e) => {
    page.textContent = e.message;
    toast(e);
  });
}
