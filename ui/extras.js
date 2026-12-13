'use strict';
function mountNotes(root) {
  const local = (s) => $(s, root);
  const pin =
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M14 3l7 7-2 2-1-1-5 5v4l-9-9h4l5-5-1-1zM9 15l-6 6"/></svg>';
  const bin =
    '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 6h18M5 6l1 15h12l1-15M9 6V3h6v3m-5 4v7m4-7v7"/></svg>';
  root.innerHTML = `<section class="exapp ex-notes">
    <aside class="nt-side">
      <header data-drag>${traffic()}<button class="ex-tool nt-add" title="新建备忘录 (Ctrl + N)">${icon('edit', 19)}</button></header>
      <label class="nt-filter">${icon('search', 15)}<input type="search" aria-label="搜索备忘录" placeholder="搜索"></label>
      <div class="nt-list"></div>
      <button class="nt-bin">${bin}<span>最近删除</span><small></small></button>
    </aside>
    <div class="nt-main">
      <header data-drag>
        <button class="ex-tool nt-pin">${pin}</button>
        <button class="ex-tool nt-remove" title="移到最近删除">${bin}</button>
        <button class="ex-tool nt-restore">恢复</button>
        <span class="nt-status"></span>
      </header>
      <div class="nt-empty" hidden></div>
      <div class="nt-paper">
        <time></time>
        <input aria-label="标题" placeholder="标题" maxlength="160">
        <textarea aria-label="备忘录内容" placeholder="写点什么…" spellcheck="false"></textarea>
        <footer></footer>
      </div>
    </div>
  </section>`;
  const query = local('.nt-filter input'),
    list = local('.nt-list'),
    title = local('.nt-paper input'),
    body = local('.nt-paper textarea');
  const pinButton = local('.nt-pin'),
    remove = local('.nt-remove'),
    restore = local('.nt-restore'),
    binButton = local('.nt-bin');
  const notes = read('notes', []);
  let current = null,
    trash = false,
    unsaved = false,
    confirm = false;
  const fresh = () => ({ title: '', body: '', edited: Date.now(), pin: false, trash: false });
  const stamp = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'long', timeStyle: 'short', hour12: false });
  const short = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' });
  function matches() {
    const term = query.value.trim().toLowerCase();
    return notes
      .filter(
        (n) => !!n.trash === trash && (!term || (n.title + '\n' + n.body).toLowerCase().includes(term)),
      )
      .sort((a, b) => (trash ? 0 : Number(b.pin) - Number(a.pin)) || b.edited - a.edited);
  }
  function drawList() {
    const today = new Date().toDateString();
    let lastGroup = '';
    list.innerHTML =
      matches()
        .map((n) => {
          const d = new Date(n.edited);
          const group = trash
            ? '最近删除'
            : n.pin
              ? '已置顶'
              : d.toDateString() === today
                ? '今天'
                : '以前';
          const heading = lastGroup === group ? '' : `<div>${group}</div>`;
          lastGroup = group;
          const preview = n.body.trim().split('\n', 2);
          const snippet = (n.title.trim() ? preview[0] : preview[1]) || '无附加文本';
          const time =
            d.toDateString() === today ? pad(d.getHours()) + ':' + pad(d.getMinutes()) : short.format(d);
          return (
            heading +
            `<button data-note="${notes.indexOf(n)}" aria-pressed="${n === current}">
        <strong>${esc((n.title.trim() || preview[0] || '新建备忘录').slice(0, 160))}</strong>
        <span><time>${time}</time>${esc(snippet.slice(0, 100))}</span></button>`
          );
        })
        .join('') || '<p>没有备忘录</p>';
    const count = notes.filter((n) => !!n.trash !== trash).length;
    $('span', binButton).textContent = trash ? '返回备忘录' : '最近删除';
    $('small', binButton).textContent = count || '';
    pinButton.hidden = trash;
    restore.hidden = !trash;
    pinButton.title = current?.pin ? '取消置顶' : '置顶';
    pinButton.setAttribute('aria-pressed', String(!!current?.pin));
    pinButton.disabled = remove.disabled = restore.disabled = !current;
    remove.title = trash ? '永久删除' : '移到最近删除';
    remove.innerHTML = confirm ? '确认永久删除' : bin;
    remove.classList.toggle('nt-danger', confirm);
    local('.nt-status').textContent = unsaved ? '未保存' : current && !trash ? '已存储在本机' : '';
    if (current) {
      local('.nt-paper time').textContent = stamp.format(current.edited);
      local('.nt-paper footer').textContent =
        (current.title + current.body).replace(/\s/g, '').length + ' 个字符';
    }
  }
  function open(n) {
    current = n;
    confirm = false;
    local('.nt-empty').hidden = !!n;
    local('.nt-paper').hidden = !n;
    local('.nt-empty').textContent = query.value
      ? '没有匹配的备忘录'
      : trash
        ? '最近删除为空'
        : '点击新建按钮，开始记录';
    title.readOnly = body.readOnly = trash;
    title.value = n?.title || '';
    body.value = n?.body || '';
    body.scrollTop = 0;
    drawList();
  }
  function persist() {
    unsaved = !save('notes', notes);
  }
  function create() {
    trash = false;
    query.value = '';
    let blank = notes.find((n) => !n.title && !n.body && !n.trash);
    if (!blank) {
      blank = fresh();
      notes.unshift(blank);
      persist();
    }
    open(blank);
    list.scrollTop = 0;
    title.focus();
  }
  function update() {
    if (!current || trash) return;
    current.edited = Date.now();
    current.title = title.value;
    current.body = body.value;
    persist();
    drawList();
  }
  title.addEventListener('input', update);
  body.addEventListener('input', update);
  title.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      body.focus();
    }
  });
  query.addEventListener('input', () => open(matches()[0]));
  local('.nt-add').addEventListener('click', create);
  list.addEventListener('click', (e) => {
    const button = e.target.closest('[data-note]');
    if (button) open(notes[Number(button.dataset.note)]);
  });
  pinButton.addEventListener('click', () => {
    current.pin = !current.pin;
    persist();
    drawList();
    list.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
  });
  binButton.addEventListener('click', () => {
    trash = !trash;
    query.value = '';
    open(matches()[0]);
  });
  restore.addEventListener('click', () => {
    trash = current.trash = false;
    query.value = '';
    persist();
    open(current);
  });
  remove.addEventListener('click', () => {
    if (!current) return;
    if (trash && !confirm) {
      confirm = true;
      drawList();
      return;
    }
    if (trash) notes.splice(notes.indexOf(current), 1);
    else current.trash = true;
    persist();
    open(matches()[0]);
  });
  local('.ex-notes').addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.ctrlKey && e.key === 'n') {
      e.preventDefault();
      create();
    }
    if (e.ctrlKey && e.key === 'f') {
      e.preventDefault();
      query.focus();
      query.select();
    }
    if (e.key === 'Escape' && confirm) {
      e.stopPropagation();
      confirm = false;
      drawList();
    }
  });
  root.addEventListener(
    'dispose',
    () => {
      if (unsaved) persist();
    },
    { once: true },
  );
  if (!notes.length) create();
  else open(matches()[0]);
}

function mountCalendar(root) {
  const local = (s) => $(s, root);
  const categories = ['个人', '工作', '家庭'];
  const dateKey = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const fromKey = (value) => new Date(value + 'T12:00:00');
  let selected = new Date(),
    annual = false,
    editing = null,
    events = read('calendar', []);
  root.innerHTML = `<section class="exapp ex-cal">
    <header data-drag>${traffic()}
      <button class="ex-tool cal-add" title="新建日程">${icon('plus', 20)}</button>
      <div class="cal-view"><button>月</button><button>年</button></div>
      <div class="cal-step"><button title="上一页">${icon('left', 14)}</button><button>今天</button><button title="下一页">${icon('right', 14)}</button></div>
    </header>
    <div class="cal-layout">
      <div class="cal-page"><div class="cal-label"></div><div class="cal-grid"></div></div>
      <aside class="cal-agenda"></aside>
    </div>
    <div class="cal-sheet" hidden>
      <form aria-label="日程详情">
        <input placeholder="新建日程" name="titleText" aria-label="日程标题" maxlength="160" required>
        <label>日期<input type="date" name="date" min="1000-01-01" max="9999-12-31" required></label>
        <label>全天<input type="checkbox" name="allDay"></label>
        <label>时间<input type="time" name="time" required></label>
        <label>日历<select name="category">${categories.map((x, i) => `<option value="${i}">${x}</option>`).join('')}</select></label>
        <textarea placeholder="添加备注" aria-label="备注" name="memo" rows="2"></textarea>
        <footer><button type="button" class="cal-delete">删除</button><button type="button" class="cal-cancel">取消</button><button type="submit">完成</button></footer>
      </form>
    </div>
  </section>`;
  const grid = local('.cal-grid'),
    agenda = local('.cal-agenda'),
    sheet = local('.cal-sheet');
  const form = $('form', sheet),
    f = form.elements,
    remove = local('.cal-delete');
  const byTime = (a, b) => a.time.localeCompare(b.time);
  function render(updateGrid = true) {
    const y = selected.getFullYear(),
      m = selected.getMonth(),
      key = dateKey(selected),
      today = dateKey(new Date());
    const monthEvents = new Map();
    for (const ev of events.slice().sort(byTime)) {
      if (!monthEvents.has(ev.date)) monthEvents.set(ev.date, []);
      monthEvents.get(ev.date).push(ev);
    }
    const daily = monthEvents.get(key) || [];
    $$('.cal-view button', root).forEach((b, i) => b.setAttribute('aria-pressed', String(!!i === annual)));
    local('.cal-label').innerHTML = `<strong>${y}年</strong>${annual ? '' : m + 1 + '月'}`;
    grid.classList.toggle('cal-year', annual);
    const weekday = Array.from(days, (d) => `<span>周${d}</span>`).join('');
    if (!updateGrid) {
      for (const button of $$('[data-day]', grid)) {
        button.setAttribute('aria-pressed', String(button.dataset.day === key));
      }
    } else if (annual) {
      grid.innerHTML = Array.from({ length: 12 }, (_, i) => {
        const offset = new Date(y, i, 1).getDay(),
          length = new Date(y, i + 1, 0).getDate();
        return `<button data-month="${i}"><strong>${i + 1}月</strong><div>${Array.from(
          { length: 42 },
          (_, j) => {
            const day = j - offset + 1,
              k = y + '-' + pad(i + 1) + '-' + pad(day);
            return `<span class="${k === today ? 'cal-now' : monthEvents.has(k) ? 'cal-has' : ''}">${day > 0 && day <= length ? day : ''}</span>`;
          },
        ).join('')}</div></button>`;
      }).join('');
    } else {
      const offset = new Date(y, m, 1).getDay();
      grid.innerHTML =
        weekday +
        Array.from({ length: 42 }, (_, i) => {
          const date = new Date(y, m, i - offset + 1),
            k = dateKey(date),
            items = monthEvents.get(k) || [];
          const weekday = date.getDay();
          const outOfRange = date.getFullYear() < 1000 || date.getFullYear() > 9999;
          return `<button data-day="${k}" ${outOfRange ? 'disabled' : ''} aria-label="${k}，${items.length} 项日程" aria-pressed="${k === key}"
          class="${date.getMonth() !== m ? 'cal-away' : ''} ${weekday === 0 || weekday === 6 ? 'cal-weekend' : ''}">
          <span class="${k === today ? 'cal-now' : ''}">${date.getDate()}</span>
          ${items.length ? `<small class="cal-tag cal-cat${items[0].category}">${esc(items[0].title)}</small>` : ''}
          ${items.length > 1 ? `<small class="cal-more">另有 ${items.length - 1} 项</small>` : ''}
        </button>`;
        }).join('');
    }
    agenda.innerHTML = `<header><strong>${selected.getMonth() + 1}月${selected.getDate()}日</strong>周${days[selected.getDay()]}</header>
      ${
        daily
          .map(
            (item) => `<button data-event="${events.indexOf(item)}" class="cal-cat${item.category}">
        <span>${item.time || '全天'} · ${categories[item.category]}</span>
        <strong>${esc(item.title)}</strong>${item.memo ? `<small>${esc(item.memo)}</small>` : ''}
      </button>`,
          )
          .join('') || '<p>没有日程</p>'
      }
      <button class="cal-create">${icon('plus', 15)}添加日程</button>`;
  }
  function move(month) {
    const y = selected.getFullYear(),
      last = new Date(y, month + 1, 0);
    if (last.getFullYear() < 1000 || last.getFullYear() > 9999) return;
    selected = new Date(y, month, Math.min(last.getDate(), selected.getDate()));
    render();
  }
  function setTime() {
    f.time.disabled = f.allDay.checked;
    f.time.parentElement.hidden = f.time.disabled;
  }
  function edit(item = null) {
    editing = item;
    f.titleText.value = item?.title || '';
    f.date.value = item?.date || dateKey(selected);
    f.time.value = item?.time || '09:00';
    f.allDay.checked = !item?.time;
    f.memo.value = item?.memo || '';
    f.category.value = item?.category || 0;
    remove.hidden = !item;
    remove.textContent = '删除';
    setTime();
    sheet.hidden = false;
    f.titleText.focus();
  }
  function close() {
    sheet.hidden = true;
    editing = null;
  }
  function commit(value) {
    const next = events.filter((ev) => ev !== editing);
    if (value) next.push(value);
    if (!save('calendar', next)) return;
    events = next;
    if (value) selected = fromKey(value.date);
    annual = false;
    close();
    render();
  }
  local('.cal-add').addEventListener('click', () => edit());
  $$('.cal-view button', root).forEach((b, i) =>
    b.addEventListener('click', () => {
      annual = !!i;
      render();
    }),
  );
  $$('.cal-step button', root).forEach((b, i) =>
    b.addEventListener('click', () => {
      if (i === 1) {
        selected = new Date();
        annual = false;
        render();
      } else move(selected.getMonth() + (i - 1) * (annual ? 12 : 1));
    }),
  );
  grid.addEventListener('click', (e) => {
    const day = e.target.closest('[data-day]'),
      month = e.target.closest('[data-month]');
    if (month) {
      annual = false;
      move(Number(month.dataset.month));
    }
    if (day) {
      const month = selected.getMonth();
      selected = fromKey(day.dataset.day);
      render(month !== selected.getMonth());
    }
  });
  grid.addEventListener('dblclick', (e) => {
    if (e.target.closest('[data-day]')) edit();
  });
  agenda.addEventListener('click', (e) => {
    const b = e.target.closest('[data-event]');
    if (b) edit(events[Number(b.dataset.event)]);
    else if (e.target.closest('.cal-create')) edit();
  });
  f.allDay.addEventListener('change', setTime);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = f.titleText.value.trim();
    if (!title) {
      f.titleText.focus();
      return;
    }
    commit({
      title,
      date: f.date.value,
      time: f.allDay.checked ? '' : f.time.value,
      category: Number(f.category.value),
      memo: f.memo.value.trim(),
    });
  });
  remove.addEventListener('click', () => {
    if (remove.textContent === '确认删除') commit(null);
    else remove.textContent = '确认删除';
  });
  local('.cal-cancel').addEventListener('click', close);
  local('.ex-cal').addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Escape' && !sheet.hidden) {
      e.stopPropagation();
      close();
    }
    if (e.ctrlKey && e.key === 'n' && sheet.hidden) {
      e.preventDefault();
      edit();
    }
  });
  render();
}

function mountCalculator(root) {
  const keys = [
    'AC',
    '±',
    '%',
    '÷',
    '7',
    '8',
    '9',
    '×',
    '4',
    '5',
    '6',
    '−',
    '1',
    '2',
    '3',
    '+',
    '0',
    '.',
    '=',
  ];
  const labels = {
    AC: '全部清除',
    '±': '切换正负',
    '%': '百分比',
    '÷': '除',
    '×': '乘',
    '−': '减',
    '+': '加',
    '.': '小数点',
    '=': '等于',
  };
  root.innerHTML = `<section class="lc-app">
    <header data-drag>${traffic()}<span></span></header>
    <output data-drag aria-live="polite"></output>
    <div class="lc-keys">${keys.map((k) => `<button data-lc="${k}" aria-label="${labels[k] || k}">${k}</button>`).join('')}</div>
  </section>`;
  const panel = $('.lc-keys', root),
    display = $('output', root),
    hint = $('.lc-app header span', root);
  const buttons = new Map($$('[data-lc]', root).map((b) => [b.dataset.lc, b]));
  const ops = { '+': (a, b) => a + b, '−': (a, b) => a - b, '×': (a, b) => a * b, '÷': (a, b) => a / b };
  const number = (n) => (Number.isFinite(n) ? String(Number(n.toPrecision(12))) : '错误');
  let entry = '0',
    left = 0,
    op = '',
    waiting = false,
    result = false,
    again = null;
  function reset() {
    entry = '0';
    left = 0;
    op = '';
    waiting = false;
    result = false;
    again = null;
  }
  function show() {
    const text = entry.replace('-', '−');
    display.textContent = text;
    display.style.fontSize = `min(14cqh,${Math.min(21, 147 / text.length)}cqw)`;
    hint.textContent = op ? number(left) + ' ' + op : '';
    const clear = buttons.get('AC');
    clear.textContent = !waiting && !result && entry !== '0' && entry !== '错误' ? 'C' : 'AC';
    clear.setAttribute('aria-label', clear.textContent === 'C' ? '清除输入' : '全部清除');
    for (const [key, button] of buttons) button.classList.toggle('lc-pending', key === op && waiting);
  }
  function press(key) {
    if (entry === '错误') reset();
    if (key === 'AC' || key === 'Escape') {
      if (key === 'AC' && buttons.get('AC').textContent === 'C') entry = '0';
      else reset();
    } else if (/^[0-9.]$/.test(key)) {
      if (result) reset();
      if (waiting || entry.includes('e')) entry = '0';
      waiting = false;
      if (key === '.') {
        if (!entry.includes('.')) entry += '.';
      } else if (entry.replace(/[-.]/g, '').length < 12) {
        entry = entry.replace(/^(-?)0$/, '$1') + key;
      }
    } else if (key === 'Backspace') {
      if (!waiting && !result) {
        entry = entry.includes('e') ? '0' : entry.slice(0, -1);
        if (!entry || entry === '-') entry = '0';
      }
    } else if (key === '±' || key === '%') {
      if (waiting) entry = '0';
      waiting = result = false;
      again = null;
      if (key === '±') entry = entry.startsWith('-') ? entry.slice(1) : '-' + entry;
      else entry = number((Number(entry) / 100) * (op === '+' || op === '−' ? left : 1));
    } else if (Object.hasOwn(ops, key)) {
      if (op && !waiting) entry = number(ops[op](left, Number(entry)));
      left = Number(entry);
      op = key;
      waiting = true;
      result = false;
      again = null;
    } else if (key === '=') {
      if (op) again = { op, right: Number(entry) };
      else left = Number(entry);
      if (again) entry = number(ops[again.op](left, again.right));
      op = '';
      waiting = false;
      result = true;
    }
    if (entry === '错误') {
      reset();
      entry = '错误';
    }
    show();
  }
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lc]');
    if (b) press(b.dataset.lc);
  });
  root.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.altKey || e.metaKey || e.isComposing) return;
    if (e.key === 'Enter' && e.target.closest('[data-win]')) return;
    const aliases = { '/': '÷', '*': '×', '-': '−', Enter: '=', ',': '.', Delete: 'AC', F9: '±' };
    const key = aliases[e.key] || e.key;
    if (!buttons.has(key) && key !== 'Backspace' && key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    press(key);
    if (!prefs.reduce) buttons.get(key)?.animate([{ filter: 'brightness(1.38)' }, { filter: 'none' }], 130);
  });
  show();
}
