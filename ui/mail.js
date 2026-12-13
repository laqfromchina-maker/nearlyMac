'use strict';
function mountMail(root, initial) {
  const local = (s) => $(s, root);
  const mark = (path, size = 17) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${path}"/></svg>`;
  const symbols = {
    inbox: mark('M3 14l3-9h12l3 9v5H3zM3 14h5l2 2h4l2-2h5'),
    starred: icon('star', 17),
    drafts: mark('M6 3h8l4 4v14H6zM14 3v5h4M9 12h6M9 16h4'),
    trash: mark('M3 6h18M5 6l1 15h12l1-15M9 6V3h6v3m-5 4v7m4-7v7'),
    reply: mark('M9 5l-7 6 7 6v-4c7 0 10 2 12 6-1-8-4-10-12-10z', 19),
    send: mark('M3 4l18 8-18 8 3-8zM6 12h15', 16),
    outlook: mark('M12 4H4v16h16v-8M12 12L21 3M14 3h7v7'),
    import: icon('download', 17),
    export: icon('share', 18),
    edit: icon('edit', 19),
  };
  const boxes = { inbox: '收件箱', starred: '已收藏', drafts: '草稿箱', trash: '最近删除' };
  const tool = (id, label) =>
    `<button class="ml-tool" data-mail="${id}" aria-label="${label}" title="${label}">${symbols[id]}</button>`;
  root.innerHTML = `<section class="ml" aria-label="本地邮件">
    <header class="ml-head" data-drag>
      ${traffic()}
      <strong class="ml-heading"></strong>
      ${tool('edit', '写邮件 (Ctrl + N)')}
      ${tool('import', '导入 EML 邮件')}
      <i></i>
      ${tool('reply', '回复')}
      ${tool('starred', '收藏')}
      ${tool('trash', '移到最近删除')}
      ${tool('export', '导出为纯文本 .eml，不含附件')}
      <label class="ml-query">${icon('search', 15)}<input type="search" aria-label="搜索当前邮箱" placeholder="搜索"></label>
    </header>
    <div class="ml-layout">
      <aside class="ml-side">
        <h4>在我的电脑上</h4>
        ${Object.entries(boxes)
          .map(
            ([id, name]) =>
              `<button data-box="${id}" title="${name}" aria-label="${name}">${symbols[id]}<span>${name}</span><small></small></button>`,
          )
          .join('')}
        <div class="ml-gap"></div>
        <button data-mail="outlook" title="在默认浏览器中打开 Outlook 邮箱">${symbols.outlook}<span>Outlook 网页</span></button>
        <button data-mail="import" title="导入 .eml 文件">${symbols.import}<span>导入邮件…</span></button>
        <div class="ml-note">本地模式 · 不同步</div>
      </aside>
      <section class="ml-column">
        <div class="ml-list" role="listbox" aria-label="邮件列表"></div>
        <footer class="ml-status" aria-live="polite"></footer>
      </section>
      <section class="ml-view"></section>
    </div>
    <input type="file" accept=".eml,message/rfc822" multiple hidden>
    <div class="ml-modal" hidden>
      <section role="dialog" aria-modal="true" aria-labelledby="mail-question">
        <strong id="mail-question"></strong><p></p>
        <div><button data-mail="cancel">取消</button><button class="ml-primary" data-mail="ok">继续</button></div>
      </section>
    </div>
  </section>`;
  const list = local('.ml-list'),
    view = local('.ml-view'),
    query = local('.ml-query input');
  const picker = local('input[type=file]'),
    modal = local('.ml-modal');
  const stamp = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeStyle: 'short', hour12: false });
  const short = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' });
  const key = 'luma.mail.local.v1';
  let box = 'inbox',
    current = null,
    pending = null,
    dirty = false,
    timer = 0,
    busy = false;
  let previous,
    entries = [];
  try {
    previous = localStorage.getItem(key);
    const saved = JSON.parse(previous ?? '[]');
    if (
      !Array.isArray(saved) ||
      !saved.every(
        (m) =>
          m &&
          ['from', 'to', 'subject', 'body'].every((k) => typeof m[k] === 'string') &&
          Number.isFinite(m.date) &&
          !Number.isNaN(new Date(m.date).getTime()),
      )
    )
      throw new Error();
    entries = saved;
  } catch {
    // Refuse to replace an unreadable mailbox with an empty list.
    previous = undefined;
    toast('本地邮件无法读取，原有数据将保留');
  }
  const time = (ms) => {
    const d = new Date(ms);
    return d.toDateString() === new Date().toDateString()
      ? pad(d.getHours()) + ':' + pad(d.getMinutes())
      : short.format(d);
  };
  const member = (m, folder) =>
    folder === 'trash'
      ? m.trash
      : !m.trash && (folder === 'starred' ? m.star : folder === 'drafts' ? m.draft : !m.draft);
  function visible() {
    const term = query.value.trim().toLowerCase();
    return entries
      .filter(
        (m) =>
          member(m, box) &&
          (!term || [m.subject, m.to, m.from, m.body].some((s) => s.toLowerCase().includes(term))),
      )
      .sort((a, b) => b.date - a.date);
  }
  function status() {
    local('.ml-status').textContent = busy
      ? '正在导入…'
      : dirty
        ? '更改尚未保存'
        : previous === undefined
          ? '只读模式'
          : visible().length + ' 封邮件 · 本机';
    const line = local('.ml-saved');
    if (line) line.textContent = dirty ? '草稿尚未保存' : '草稿已存到本机';
  }
  function saveNow() {
    clearTimeout(timer);
    if (!dirty) return true;
    try {
      if (previous === undefined || localStorage.getItem(key) !== previous)
        throw Error('邮箱数据已变更，请先导出重要草稿');
      const value = JSON.stringify(entries);
      localStorage.setItem(key, value);
      previous = value;
      dirty = false;
    } catch (e) {
      toast(e.name === 'QuotaExceededError' ? '本地存储空间不足，请先导出或清理邮件' : e);
    }
    status();
    return !dirty;
  }
  root.isDirty = () => dirty;
  root.beforeClose = saveNow;
  root.addEventListener(
    'dispose',
    () => {
      saveNow();
      clearTimeout(timer);
    },
    { once: true },
  );
  function changed() {
    dirty = true;
    saveNow();
  }
  function draw() {
    local('.ml-heading').textContent = boxes[box];
    for (const button of $$('[data-box]', root)) {
      const folder = button.dataset.box;
      button.setAttribute('aria-pressed', String(folder === box));
      $('small', button).textContent =
        entries.filter((m) => member(m, folder) && (folder !== 'inbox' || m.unread)).length || '';
    }
    const star = local('[data-mail="starred"]'),
      trash = local('[data-mail="trash"]');
    star.disabled = !current || current.trash;
    star.setAttribute('aria-pressed', String(!!current?.star));
    star.title = current?.star ? '取消收藏' : '收藏';
    star.setAttribute('aria-label', star.title);
    trash.disabled = !current;
    trash.title = current?.trash ? '永久删除' : '移到最近删除';
    trash.setAttribute('aria-label', trash.title);
    local('[data-mail="reply"]').disabled = !current || current.draft || current.trash;
    local('[data-mail="export"]').disabled = !current;
    const matches = visible();
    list.innerHTML =
      matches
        .map(
          (m) => `<button role="option" aria-selected="${current === m}" data-idx="${entries.indexOf(m)}">
      <span class="ml-row"><strong>${esc(m.draft ? m.to || '无收件人' : m.from || '未知发件人')}</strong><time>${time(m.date)}</time></span>
      <b>${esc(m.subject.trim() || '无主题')}</b>
      <span class="ml-blurb">${esc(m.body.trim().slice(0, 100) || '无正文')}</span>
      ${m.unread ? '<i></i>' : ''}${m.star ? '<em>★</em>' : ''}</button>`,
        )
        .join('') ||
      `<div class="ml-emptylist">${symbols[box]}<span>${query.value ? '没有匹配的邮件' : boxes[box] + '为空'}</span></div>`;
    status();
  }
  const newLabel = (m) => m.subject.trim() || '无主题';
  function select(m) {
    current = m ?? null;
    if (m?.unread && !m.trash) {
      m.unread = false;
      changed();
    }
    draw();
    view.scrollTop = 0;
    if (!m) {
      const empty = query.value ? '找不到邮件' : box === 'inbox' ? '本地收件箱' : boxes[box] + '为空';
      view.innerHTML = `<div class="ml-empty">
        <div>${appIcon('mail')}</div>
        <strong>${empty}</strong>
        <p>${query.value ? '试试其他关键词。' : '导入 .eml 文件，在本机阅读和收藏邮件。<br>邮件与草稿以纯文本保存在这台电脑上。'}</p>
        <div class="ml-buttons"><button data-mail="import" class="ml-primary">导入邮件…</button><button data-mail="edit">写邮件</button></div>
        <button data-mail="outlook" class="ml-link">打开 Outlook 网页邮箱 ${symbols.outlook}</button>
      </div>`;
    } else if (m.draft && !m.trash) {
      view.innerHTML = `<div class="ml-compose">
        <label><span>收件人</span><input name="to" maxlength="760" autocomplete="off" spellcheck="false" placeholder="邮箱地址，用逗号分隔"></label>
        <label><span>主　题</span><input name="subject" maxlength="350" autocomplete="off" placeholder="邮件主题"></label>
        <textarea name="body" aria-label="邮件正文" placeholder="写一封邮件…" maxlength="150000"></textarea>
        <footer><span class="ml-saved"></span>
          <div class="ml-buttons">
            <button data-mail="webcompose">Outlook 网页</button>
            <button data-mail="compose" class="ml-primary">${symbols.send} 默认邮件</button>
          </div>
        </footer>
      </div>`;
      for (const field of $$('[name]', view)) field.value = m[field.name];
      status();
    } else {
      const author = m.draft ? '本地草稿' : m.from || '未知发件人';
      const letter = Array.from(author.replace(/^[\s"'<>]+/g, ''))[0] || '邮';
      view.innerHTML = `<article class="ml-letter">
        <header><span>${esc(letter.toUpperCase())}</span><div>
          <strong>${esc(author)}</strong><time>${stamp.format(m.date)}</time>
          <small>收件人　${esc(m.to || '未注明')}</small>
        </div></header>
        <h2>${esc(newLabel(m))}</h2>
        ${m.trash ? '<button class="ml-restore" data-mail="restore">恢复到' + (m.draft ? '草稿箱' : '收件箱') + '</button>' : ''}
        ${m.attachments || m.converted ? `<small>${m.converted ? 'HTML 已转为纯文本。' : ''}${m.attachments ? '已跳过 ' + Number(m.attachments) + ' 个附件。' : ''}</small>` : ''}
        <div class="ml-body"></div>
      </article>`;
      local('.ml-body').textContent = m.body || '未找到可显示的正文';
    }
  }
  function folder(id, preferred = null) {
    box = id;
    query.value = '';
    select(preferred || visible()[0]);
    list.scrollTop = 0;
  }
  function create(reply = false) {
    const src = reply ? current : null;
    let m = !src && entries.find((m) => m.draft && !m.trash && !m.to && !m.subject && !m.body && !m.star);
    if (!m) {
      m = {
        from: '',
        to: src?.sender || '',
        subject: src ? 'Re: ' + newLabel(src).slice(0, 330) : '',
        body: '',
        draft: true,
        date: Date.now(),
      };
      entries.unshift(m);
      changed();
    }
    folder('drafts', m);
    local(m.to ? 'textarea' : '[name=to]').focus();
  }
  function confirmAction(title, message, ok, action) {
    pending = action;
    $('strong', modal).textContent = title;
    $('p', modal).textContent = message;
    $('[data-mail=ok]', modal).textContent = ok;
    modal.hidden = false;
    $('[data-mail=cancel]', modal).focus();
  }
  function dismiss() {
    pending = null;
    modal.hidden = true;
  }
  root.addEventListener('click', async (e) => {
    const button = e.target.closest('button');
    if (!button || button.disabled) return;
    if (button.dataset.box) return folder(button.dataset.box);
    if (button.hasAttribute('data-idx')) return select(entries[Number(button.dataset.idx)]);
    const m = current;
    switch (button.dataset.mail) {
      case 'import':
        if (!busy) picker.click();
        break;
      case 'edit':
        create();
        break;
      case 'reply':
        if (m && !m.draft) create(true);
        break;
      case 'starred':
        if (!m) return;
        m.star = !m.star;
        changed();
        if (box === 'starred' && !m.star) select(visible()[0]);
        else draw();
        break;
      case 'trash':
        if (!m) return;
        if (!m.trash) {
          m.trash = true;
          changed();
          select(visible()[0]);
        } else
          confirmAction('永久删除这封邮件？', '仅删除本地邮箱中的副本，无法撤销。', '永久删除', () => {
            entries = entries.filter((entry) => entry !== m);
            changed();
            select(visible()[0]);
          });
        break;
      case 'restore':
        m.trash = false;
        changed();
        folder(m.draft ? 'drafts' : 'inbox', m);
        break;
      case 'export':
        if (
          m &&
          (await rpc('mail.export', { ...m, date: new Date(m.date).toUTCString().replace('GMT', '+0000') }))
        )
          toast('已导出纯文本 EML 文件，不含附件');
        break;
      case 'outlook':
        await rpc('mail.outlook');
        break;
      case 'compose':
      case 'webcompose': {
        if (!m?.draft) return;
        if (!m.to.trim()) {
          toast('请先填写收件人');
          local('[name=to]').focus();
          return;
        }
        const web = button.dataset.mail === 'webcompose';
        confirmAction(
          web ? '在 Outlook 网页中继续？' : '交给默认邮件应用？',
          web
            ? '收件人、主题和正文会通过链接传给 Outlook，并可能保存在浏览历史中。请在 Outlook 中检查并确认发送。'
            : '将通过邮件链接打开 Windows 默认邮件应用。请在邮件应用中检查收件人和正文，确认后再发送。',
          '继续',
          async () => {
            saveNow();
            await rpc('mail.compose', {
              client: web ? 'outlook' : 'default',
              to: m.to,
              subject: m.subject,
              body: m.body,
            });
            toast('已交给外部应用，请在那里确认发送');
          },
        );
        break;
      }
      case 'cancel':
        dismiss();
        break;
      case 'ok': {
        const action = pending;
        dismiss();
        await action?.();
        break;
      }
    }
  });
  query.addEventListener('input', () => select(visible()[0]));
  view.addEventListener('input', (e) => {
    if (!current?.draft || !['body', 'to', 'subject'].includes(e.target.name)) return;
    current[e.target.name] = e.target.value;
    current.date = Date.now();
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(saveNow, 300);
    draw();
  });
  picker.addEventListener('change', async () => {
    const files = Array.from(picker.files);
    picker.value = '';
    if (!files.length || busy) return;
    busy = true;
    status();
    let first = null,
      count = 0,
      reason = '';
    for (const file of files) {
      try {
        if (!/\.eml$/i.test(file.name) || file.size > 8 * 1024 * 1024)
          throw Error('请选择不超过 8 MB 的 .eml 文件');
        const base64 = await new Promise((ok, fail) => {
          const reader = new FileReader();
          reader.onerror = () => fail(Error('无法读取文件'));
          reader.onload = () => ok(reader.result.split(',')[1] || '');
          reader.readAsDataURL(file);
        });
        const m = await rpc('mail.import', { base64 });
        if (!root.isConnected) return;
        m.date ??= file.lastModified || Date.now();
        m.unread = true;
        if (
          entries.some(
            (e) =>
              !e.draft &&
              e.from === m.from &&
              e.to === m.to &&
              e.subject === m.subject &&
              e.body === m.body &&
              e.date === m.date,
          )
        ) {
          reason = '本地已有相同邮件';
          continue;
        }
        entries.unshift(m);
        dirty = true;
        if (!saveNow()) {
          entries.shift();
          dirty = true;
          saveNow();
          reason = '存储空间不足';
          break;
        }
        first ??= m;
        count++;
      } catch (err) {
        reason = err.message || '读取失败';
      }
    }
    busy = false;
    if (first) folder('inbox', first);
    else status();
    toast('已导入 ' + count + ' 封邮件' + (reason ? '，' + reason : ''));
  });
  root.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (!modal.hidden) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        dismiss();
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        $(
          document.activeElement?.dataset.mail === 'ok' ? '[data-mail=cancel]' : '[data-mail=ok]',
          modal,
        ).focus();
      }
      return;
    }
    if (!e.ctrlKey) return;
    if (e.key === 'n') {
      e.preventDefault();
      create();
    }
    if (e.key === 'f') {
      e.preventDefault();
      query.focus();
      query.select();
    }
    if (e.key === 's') {
      e.preventDefault();
      if (saveNow()) toast('本地邮件已保存');
    }
  });
  folder('inbox');
  if (initial === 'compose') create();
}
