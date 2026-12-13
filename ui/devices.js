'use strict';

// Mount inside a settings pane. Reading, selecting an endpoint, and typing in
// the key-repeat test are all local. Only a user change sends a .set request.
function mountDevices(container, section) {
  if (!container || !['audio', 'input', 'power'].includes(section)) return;
  const pane = document.createElement('div');
  pane.className = 'devicesPane';
  container.replaceChildren(pane);
  const action = 'devices.' + section;
  const chosen = {};
  const pageScroll = 4294967295;
  let data, busy = false;
  const group = (...rows) => '<div class="setGroup">' + rows.join('') + '</div>';
  const option = (v, title, selected) =>
    `<option value="${esc(v)}" ${selected ? 'selected' : ''}>${esc(title)}</option>`;
  const select = (label, key, options) =>
    `<label class="setRow"><span>${label}</span><select data-setting="${key}">${options}</select></label>`;
  const unavailable = label =>
    `<div class="setRow"><span>${label}</span><small>不可用</small></div>`;
  const refresh = `<button type="button" class="deviceRefresh" data-reload title="重新读取系统设置">${icon('refresh', 14)}刷新</button>`;
  const intro = title =>
    `<div class="deviceHeading"><h3>${title}</h3>${refresh}</div>`;
  const display = (key, value) => {
    switch (key) {
      case 'level': return value + '%';
      case 'delay': return '约 ' + (value + 1) * 250 + ' 毫秒';
      case 'wheel': return value + ' 行';
      default: return value;
    }
  };
  function slider(label, key, v, min, max, from = '', to = '') {
    if (v == null) return unavailable(label);
    return `<label class="setRow">
      <span>${label}</span><span class="deviceScale">
        <span class="setSlider"><input type="range" min="${min}" max="${max}" value="${v}"
          data-setting="${key}" aria-label="${label}" aria-valuetext="${display(key, v)}">
          <output>${display(key, v)}</output></span>
        ${from ? `<span class="deviceLimits"><small>${from}</small><small>${to}</small></span>` : ''}
      </span></label>`;
  }

  function inputPage() {
    const { repeat, delay, pointer, wheel } = data;
    const mode = wheel === 0 || wheel === pageScroll ? wheel : Math.min(wheel, 100);
    const lines = mode === 0 || mode === pageScroll ? 3 : mode;
    return intro('键盘') + group(
      slider('按键重复速度', 'repeat', repeat, 0, 31, '慢', '快'),
      slider('重复前延迟', 'delay', delay, 0, 3, '短', '长'),
      '<div class="setRow"><input class="deviceTyping" type="text" maxlength="160" autocomplete="off" spellcheck="false" aria-label="按键重复测试" placeholder="在此按住一个键，试试重复速度"></div>'
    ) + '<h3>鼠标</h3>' + group(
      slider('指针移动速度', 'pointer', pointer, 1, 20, '慢', '快'),
      wheel == null ? unavailable('垂直滚轮') : select('垂直滚轮', 'wheelMode',
        option(lines, '按行滚动', mode === lines) + option(pageScroll, '一次滚动一屏', mode === pageScroll) +
        option(0, '关闭滚动', mode === 0)),
      wheel > 0 && wheel !== pageScroll
        ? (wheel <= 100 ? slider('每次滚动', 'wheel', wheel, 1, 100)
          : `<div class="setRow">每次滚动<small>当前为 ${wheel} 行</small></div>`)
        : ''
    ) + '<p>拖动滑块后松开即可应用到 Windows。按键重复的实际速度和延迟取决于键盘。</p>';
  }

  function audioPage() {
    if (!chosen.flow) chosen.flow = data.output?.length ? 'output' : 'input';
    const flow = chosen.flow, output = flow === 'output';
    const list = data[flow];
    const label = output ? '输出' : '输入';
    let body;
    if (list?.length) {
      const current = list.find(device => device.id === chosen[flow]) || list[0];
      chosen[flow] = current.id;
      const mic = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="8.5" y="2" width="7" height="12" rx="3.5"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5m-4 0h8"/></svg>';
      body = group(`<div class="deviceEndpoints" aria-label="${label}设备">
        ${list.map((device, i) => `<button type="button" data-endpoint="${i}" aria-pressed="${device === current}">
          ${output ? icon(device.mute ? 'muted' : 'sound') : mic}<span>${esc(device.name)}</span>
          ${device.default ? '<small>系统默认</small>' : ''}
          ${device === current ? icon('check', 15) : ''}
        </button>`).join('')}</div>`) +
        group(
          slider(label + '音量', 'level', current.level, 0, 100),
          current.mute == null ? unavailable('静音') :
            `<label class="setRow"><span>${output ? '静音' : '输入静音'}</span>
            <input data-setting="mute" role="switch" type="checkbox" ${current.mute ? 'checked' : ''}></label>`
        ) + '<p>点按设备名称可单独调节该设备。更改会影响使用它的应用，Windows 默认设备保持不变。</p>';
    } else {
      body = group(`<div class="setRow"><small>${list ? '未检测到可用的' : '无法读取'}${label}设备。连接设备后请点按刷新。</small></div>`);
    }
    return intro('声音设备') + `<div class="deviceSegments">
      <button data-flow="output" aria-pressed="${output}">输出</button>
      <button data-flow="input" aria-pressed="${!output}">输入</button>
      </div>` + body;
  }

  function duration(seconds) {
    if (seconds === 0) return '永不';
    if (seconds % 60) return seconds + ' 秒';
    if (seconds % 3600) return seconds / 60 + ' 分钟';
    return seconds / 3600 + ' 小时';
  }
  function timeSelect(label, key) {
    const value = data[key];
    if (value == null) return unavailable(label);
    const times = [1,2,3,4,5,10,15,20,25,30,45,60,90,120,180,240,300,360,720,1440,0].map(n => n * 60);
    const custom = times.includes(value) ? '' : `<option selected disabled>${duration(value)}（当前）</option>`;
    return select(label, key, custom + times.map(t => option(t, duration(t), t === value)).join(''));
  }
  function powerPage() {
    const b = data.battery;
    let summary;
    if (b?.present) {
      const remaining = Math.floor(b.remaining / 60);
      let estimate = '';
      if (b.remaining != null) {
        estimate = remaining ? ' · 预计可用 ' +
          (remaining >= 60 ? Math.floor(remaining / 60) + ' 小时 ' : '') +
          (remaining % 60 ? (remaining % 60) + ' 分钟' : '') : ' · 预计可用不到 1 分钟';
      }
      const state = b.charging ? '正在充电' : b.ac == null ? '供电状态未知' : b.ac ? '已接通电源' : '正在使用电池';
      const color = b.saver ? '#f5bc28' : b.percent != null && b.percent <= 15 && !b.charging ? '#ff504b' : '#32bf62';
      summary = `<div class="deviceSource"><div class="deviceCell" aria-hidden="true">
        <i style="width:${b.percent ?? 0}%;background:${color}"></i>${b.charging ? '<b>ϟ</b>' : ''}
        </div><span><strong>${b.percent == null ? '电量未知' : b.percent + '%'}</strong>
        <small>${state}${estimate}</small></span></div>`;
    } else {
      const title = b?.ac ? '已接通电源' : '电源状态未知';
      summary = `<div class="deviceSource">${icon('screen', 36)}
        <span><strong>${title}</strong><small>${b?.present === false ? '未检测到电池' : '无法读取电池状态'}</small></span>
        </div>`;
    }
    const timerRows = (name, prefix) => `<h3>${name}</h3>` + group(
      timeSelect('闲置时关闭显示器', prefix + 'Screen'),
      timeSelect('闲置时进入睡眠', prefix + 'Sleep')
    );
    return intro('供电状态') + group(
      `<div class="setRow">${summary}</div>`,
      b?.saver == null || b.present === false ? '' :
        `<div class="setRow">节电模式<small>${b.saver ? '已开启' : '已关闭'}</small></div>`
    ) + (data.active ?
      group(select('电源计划', 'plan', data.plans.map(p => option(p.id, p.name, p.id === data.active)).join(''))) +
      timerRows('接通电源时', 'ac') +
      (b?.present === false ? '' : timerRows('使用电池时', 'dc')) +
      '<p>所选计划和闲置时长会保存在 Windows 中。应用或设备策略可能会影响实际睡眠时间。</p>'
      : group(unavailable('电源计划')));
  }

  function draw(focus) {
    const trial = pane.querySelector('.deviceTyping')?.value;
    pane.innerHTML = ({ input: inputPage, audio: audioPage, power: powerPage })[section]();
    if (trial) pane.querySelector('.deviceTyping').value = trial;
    if (focus) pane.querySelector(focus)?.focus({ preventScroll: true });
  }
  async function load(change, focus) {
    if (busy) return;
    busy = true;
    pane.setAttribute('aria-busy', 'true');
    pane.inert = true;
    try {
      try {
        data = await (change ? rpc(action + '.set', change) : rpc(action));
      } catch (e) {
        if (!change) throw e;
        toast(e);
        data = await rpc(action);
      }
      if (section === 'audio') {
        const output = data.output?.find(device => device.default);
        if (output && output.level != null && output.mute != null && typeof statusBar === 'function') {
          volume = {level: output.level, mute: output.mute};
          statusBar();
        }
      }
      if (pane.parentNode === container) {
        pane.inert = false;
        draw(focus);
      }
    } catch (e) {
      pane.innerHTML = group(`<div class="setRow"><small>${esc(e.message || e)}</small>${refresh}</div>`);
    } finally {
      busy = false;
      pane.inert = false;
      pane.removeAttribute('aria-busy');
    }
  }
  pane.addEventListener('click', e => {
    const button = e.target.closest('button');
    if (!button || busy) return;
    const d = button.dataset;
    if ('reload' in d) load(null, '[data-reload]');
    if (d.flow) {
      chosen.flow = d.flow;
      draw(`[data-flow="${d.flow}"]`);
    }
    if ('endpoint' in d) {
      chosen[chosen.flow] = data[chosen.flow][+d.endpoint].id;
      draw(`[data-endpoint="${d.endpoint}"]`);
    }
  });
  pane.addEventListener('input', ({target}) => {
    if (target.type !== 'range') return;
    const text = display(target.dataset.setting, Number(target.value));
    target.nextElementSibling.textContent = text;
    target.setAttribute('aria-valuetext', text);
  });
  pane.addEventListener('change', e => {
    const target = e.target, key = target.dataset.setting;
    if (!e.isTrusted || busy || !key || pane.parentNode !== container) return;
    const value = key === 'mute' ? target.checked : key === 'plan' ? target.value : Number(target.value);
    const change = { key: key === 'wheelMode' ? 'wheel' : key, value };
    if (section === 'power') change.active = data.active;
    if (section === 'audio') {
      change.flow = chosen.flow;
      change.id = chosen[chosen.flow];
    }
    load(change, `[data-setting="${key}"]`);
  });
  pane.innerHTML = '<p>正在读取系统设置…</p>';
  return load();
}
