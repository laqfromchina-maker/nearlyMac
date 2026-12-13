'use strict';

// Local-only preferences and cached forecasts. Requests carry a city name submitted by
// the user, or the coordinates of a selected city, never browser geolocation.
function weatherIcon() {
  const id = 'wxIcon' + (weatherIcon.serial = (weatherIcon.serial || 0) + 1);
  return `<svg width="100%" height="100%" viewBox="0 0 100 100" aria-hidden="true">
    <defs>
      <linearGradient id="${id}a" x2="0" y2="1"><stop stop-color="#0868fa"/><stop offset="1" stop-color="#55d5ff"/></linearGradient>
      <linearGradient id="${id}b" x2=".28" y2="1"><stop stop-color="#ffe76c"/><stop offset=".95" stop-color="#ffac05"/></linearGradient>
      <linearGradient id="${id}c" x2="0" y2="1"><stop stop-color="white"/><stop offset="1" stop-color="#e7f6ff"/></linearGradient>
    </defs>
    <path d="M50 3H35C24 3 17 4 11 10S3 23 3 35V65C3 77 5 84 11 90S24 97 35 97H65C76 97 83 96 89 90S97 77 97 65V35C97 23 95 16 89 10S76 3 65 3Z" fill="url(#${id}a)" stroke="#fff4"/>
    <circle cx="64" cy="36" r="20" fill="#ffff995c"/><circle cx="64" cy="36" r="18" fill="url(#${id}b)"/>
    <path d="M29 76a13.6 13.6 0 0 1-1-27.2 20.7 20.7 0 0 1 40 .3A13.6 13.6 0 1 1 67 76Z" fill="#2467cf" opacity=".17" transform="translate(0 2)"/>
    <path d="M29 76a13.6 13.6 0 0 1-1-27.2 20.7 20.7 0 0 1 40 .3A13.6 13.6 0 1 1 67 76Z" fill="url(#${id}c)" stroke="#fff9" stroke-width=".7"/>
    <path d="M46 30a20.7 20.7 0 0 1 21.3 24A18 18 0 0 1 46 30Z" fill="#ffefb0" opacity=".52"/>
  </svg>`;
}

(() => {
  const FORECAST = 'https://api.open-meteo.com/v1/forecast';
  const SEARCH = 'https://geocoding-api.open-meteo.com/v1/search';
  const sources = {
    forecast: 'https://open-meteo.com/',
    places: 'https://www.geonames.org/',
    license: 'https://creativecommons.org/licenses/by/4.0/',
  };
  const names = {
    0:'晴', 1:'大部晴朗', 2:'局部多云', 3:'阴', 45:'雾', 48:'雾凇',
    51:'小毛毛雨', 53:'毛毛雨', 55:'浓毛毛雨', 56:'轻微冻毛毛雨', 57:'冻毛毛雨',
    61:'小雨', 63:'中雨', 65:'大雨', 66:'小冻雨', 67:'冻雨',
    71:'小雪', 73:'中雪', 75:'大雪', 77:'米雪', 80:'阵雨', 81:'中阵雨',
    82:'强阵雨', 85:'阵雪', 86:'强阵雪', 95:'雷雨', 96:'雷雨伴冰雹', 97:'强雷雨', 99:'雷雨伴强冰雹',
  };
  const finite = Number.isFinite;
  const validCity = c => c && Number.isInteger(c.id) && typeof c.name === 'string' &&
    c.name.length > 0 && finite(c.latitude) && Math.abs(c.latitude) <= 90 &&
    finite(c.longitude) && Math.abs(c.longitude) <= 180;
  const defaultCity = {id:1816670, name:'北京', country:'中国', latitude:39.9075, longitude:116.39723};
  const prefs = read('wx.preferences', {});
  let cities = Array.isArray(prefs?.cities) ? prefs.cities.filter(validCity) : [];
  if (!cities.length) cities.push(defaultCity);
  let current = cities.find(c => c.id === prefs?.id) || cities[0];
  let fahrenheit = prefs?.fahrenheit === true;
  const persist = () => save('wx.preferences', {id:current.id, cities, fahrenheit});
  const temp = n => finite(n) ? Math.round(fahrenheit ? 32 + n * 1.8 : n) + '°' : '—';
  const value = (n, unit) => finite(n) ? Math.round(n) + unit : '—';
  const desc = code => names[code] || '暂无描述';
  const precipitation = code => code >= 95 ? 'storm' :
    (code >= 71 && code <= 77) || code === 85 || code === 86 ? 'snow' :
    code >= 51 && code <= 82 ? 'rain' : '';
  const theme = current => !current ? 'day' : current.is_day === 0 ? 'night' :
    precipitation(current.weather_code) === 'storm' ? 'storm' :
    precipitation(current.weather_code) === 'rain' ? 'rain' :
    current.weather_code >= 3 ? 'clouds' : 'day';
  const clock = s => typeof s === 'string' ? esc(s.slice(11,16)) : '—';
  const stamp = data => esc(data.current.time.slice(5,16).replace('T',' '));
  const range = d => `最高 ${temp(d.temperature_2m_max[0])}　最低 ${temp(d.temperature_2m_min[0])}`;
  const source = (key, text) => `<a href="${sources[key]}" data-wx-source="${key}">${text}</a>`;
  const openSource = e => {
    const link = e.target.closest('a[data-wx-source]');
    if (!link) return false;
    e.preventDefault();
    openApp('safari', sources[link.dataset.wxSource]);
    return true;
  };
  function symbol(code, day = 1) {
    if (!names[code]) return '<span>—</span>';
    const sky = day === 0
      ? '<path fill="#fff5c3" d="M20 3A13.6 13.6 0 1 0 37 21 15 15 0 0 1 20 3"/><path fill="#fff" d="M32 2l1.2 4.7 4.8 1.4-4.8 1.1L32 14l-1.3-4.8L26 8l4.7-1.3Z"/>'
      : '<circle cx="22" cy="18" r="10.6" fill="#ffdc53"/><path stroke="#ffdc53" stroke-width="2.7" stroke-linecap="round" d="M22 1.5V4m0 28v2.5M5.5 18H8m28 0h2.5M10.3 6.3l2 2m19.4 19.4 2 2M10.3 29.7l2-2M31.7 8.3l2-2"/>';
    const cloud = '<path fill="white" d="M11 30a8.6 8.6 0 0 1-.7-17.2A12.6 12.6 0 0 1 34 15.3a7.4 7.4 0 1 1 0 14.7Z"/>';
    const kind = precipitation(code);
    let art;
    if (code === 0) art = sky;
    else if (code < 3) art = `<g transform="translate(13 -1) scale(.8)">${sky}</g><g transform="translate(-1 8) scale(.86)">${cloud}</g>`;
    else if (code === 3) art = cloud;
    else if (code === 45 || code === 48) art = '<path stroke="#fff" stroke-width="3.3" stroke-linecap="round" d="M5 9h28M11 16h28M3 23h30M12 30h25"/>';
    else {
      const drops = kind === 'storm' ? '<path fill="#ffdf61" d="M21 19h9l-7 8h5L16 38l4-9h-5Z"/>' :
        kind === 'snow' ? '<g fill="#e1faff"><circle cx="12" cy="30" r="2.3"/><circle cx="21" cy="34" r="2.3"/><circle cx="31" cy="30" r="2.3"/></g>' :
        '<path stroke="#80deff" stroke-width="3" stroke-linecap="round" d="M14 28l-3 6m12-6-3 6m12-6-3 6"/>';
      art = `<g transform="translate(1.7 -2) scale(.92)">${cloud}</g>${drops}`;
    }
    return `<svg class="wx-symbol" role="img" aria-label="${desc(code)}" viewBox="0 0 44 38">${art}</svg>`;
  }

  // ISO timestamps returned for the city's timezone are compared as local civil times.
  const iso = s => typeof s === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s);
  function validData(d) {
    const h = d?.hourly, days = d?.daily, now = d?.current;
    return iso(now?.time) && finite(now.temperature_2m) && finite(now.weather_code) &&
      Array.isArray(h?.time) && h.time.length > 0 && h.time.every(iso) &&
      ['temperature_2m','weather_code','precipitation_probability','is_day'].every(k => Array.isArray(h[k])) &&
      Array.isArray(days?.time) && days.time.length > 0 && days.time.length <= 10 &&
      days.time.every(t => /^\d{4}-\d\d-\d\d$/.test(t)) &&
      ['temperature_2m_max','temperature_2m_min','weather_code','precipitation_probability_max','sunrise','sunset','uv_index_max'].every(k => Array.isArray(days[k]));
  }
  async function get(url, controller = new AbortController()) {
    const timer = setTimeout(() => controller.abort(), 13000);
    try {
      const response = await fetch(url, {signal:controller.signal, credentials:'omit', referrerPolicy:'no-referrer', redirect:'error', cache:'no-store'});
      if (!response.ok) throw new Error('暂时无法访问天气服务');
      return await response.json();
    } finally { clearTimeout(timer); }
  }
  const forecasts = new Map(), pending = new Set(), failed = new Map();
  const cacheKey = city => 'wx.city.' + city.id;
  const lifetime = 20 * 60 * 1000;
  const stale = record => !record || Date.now() - record.at >= lifetime || record.at > Date.now();
  function cached(city) {
    if (!forecasts.has(city.id)) {
      const record = read(cacheKey(city), null);
      forecasts.set(city.id, finite(record?.at) && validData(record.data) ? record : null);
    }
    return forecasts.get(city.id);
  }
  let widget, panel, renderApp;
  function paint() {
    if (widget?.isConnected) drawWidget(widget);
    if (panel?.isConnected) renderApp();
  }
  async function refresh(force = false) {
    const city = current;
    if (pending.has(city.id) || !force && (!stale(cached(city)) || Date.now() - (failed.get(city.id) || 0) < 300000)) return;
    pending.add(city.id);
    failed.delete(city.id);
    paint();
    try {
      const url = FORECAST + '?latitude=' + city.latitude + '&longitude=' + city.longitude +
        '&current=temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure' +
        '&hourly=temperature_2m,weather_code,precipitation_probability,is_day' +
        '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,uv_index_max&timezone=auto&forecast_days=10';
      const data = await get(url);
      if (!validData(data)) throw new Error('预报数据不完整');
      if (cities.some(c => c.id === city.id)) {
        const record = {at:Date.now(), data};
        forecasts.set(city.id, record);
        save(cacheKey(city), record);
      }
    } catch {
      if (cities.some(c => c.id === city.id)) failed.set(city.id,Date.now());
    } finally {
      pending.delete(city.id);
      paint();
    }
  }
  function updateVisible() {
    if ([widget,panel].some(el => el?.isConnected && !el.closest('[hidden]'))) refresh();
  }
  setInterval(updateVisible, 60000);
  window.addEventListener('online', () => { failed.clear(); updateVisible(); });
  function drawWidget(root) {
    const record = cached(current), data = record?.data, now = data?.current;
    const outdated = stale(record) || failed.has(current.id);
    const message = failed.has(current.id) ? '暂时无法更新' : '获取天气中…';
    root.dataset.sky = theme(now);
    root.innerHTML = `<button type="button" class="wx-tile" title="${esc(current.name)} · ${now ? stamp(data) + ' 当地时间' : message}">
        <strong>${esc(current.name)}</strong>
        <span class="wx-temp">${temp(now?.temperature_2m)}</span>
        <div class="wx-tile-icon">${now ? symbol(now.weather_code,now.is_day) : icon('refresh',20)}</div>
        <b>${now ? desc(now.weather_code) : message}</b>
        <small>${!now ? '打开天气' : outdated ? '缓存 ' + stamp(data) : range(data.daily)}</small>
      </button>${source('forecast','Open-Meteo')}`;
  }
  let visibility;
  window.mountWeatherWidget = root => {
    widget = root;
    root.classList.add('widget','wx-widget');
    root.onclick = e => { if (!openSource(e)) openApp('weather'); };
    visibility?.disconnect();
    visibility = new MutationObserver(updateVisible);
    if (root.parentElement) visibility.observe(root.parentElement,{attributes:true,attributeFilter:['hidden']});
    drawWidget(root);
    updateVisible();
  };
  function hourly(data, outdated) {
    const h = data.hourly, now = data.current;
    const start = h.time.findIndex(t => t > now.time);
    const hours = [{label:outdated ? clock(now.time) : '现在', code:now.weather_code, day:now.is_day, temp:now.temperature_2m}];
    for (let i = start; i >= 0 && i < h.time.length && hours.length < 24; i++) {
      hours.push({label:h.time[i].slice(11,13) + '时', code:h.weather_code[i], day:h.is_day[i],
        temp:h.temperature_2m[i], rain:h.precipitation_probability[i]});
    }
    return hours.map(h => `<div class="wx-hour">
      <span>${h.label}</span>${symbol(h.code,h.day)}
      <small>${h.rain >= 20 ? value(h.rain,'%') : ''}</small>
      <strong>${temp(h.temp)}</strong>
    </div>`).join('');
  }
  function daily(d, now, outdated) {
    const lows = d.temperature_2m_min, highs = d.temperature_2m_max;
    const min = Math.min(...lows.filter(finite)), max = Math.max(...highs.filter(finite));
    const pct = n => Math.max(0, Math.min(100, 100 * (n - min) / (max - min || 1)));
    return d.time.map((date,i) => {
      const weekday = '周' + '日一二三四五六'[new Date(date + 'T12:00Z').getUTCDay()];
      const day = outdated ? date.slice(5).replace('-','/') : i === 0 ? '今天' : weekday;
      const rain = d.precipitation_probability_max[i];
      const low = lows[i], high = highs[i];
      const bar = finite(low) && finite(high) ? `<i style="left:${pct(low)}%;right:${100-pct(high)}%"></i>
        ${i === 0 ? `<em style="left:${pct(now.temperature_2m)}%"></em>` : ''}` : '';
      return `<div class="wx-day" title="${date} · ${desc(d.weather_code[i])}">
        <strong>${day}</strong>${symbol(d.weather_code[i])}<small>${rain >= 20 ? value(rain,'%') : ''}</small>
        <span>${temp(low)}</span><div>${bar}</div><b>${temp(high)}</b>
      </div>`;
    }).join('');
  }
  function details(data) {
    const n = data.current, d = data.daily;
    const wind = finite(n.wind_direction_10m) ? ['北','东北','东','东南','南','西南','西','西北'][Math.round(n.wind_direction_10m / 45) % 8] + '风' : '';
    const cells = [
      ['体感温度',temp(n.apparent_temperature)], ['湿度',value(n.relative_humidity_2m,'%')],
      [wind || '风速',value(n.wind_speed_10m,' km/h')], ['地面气压',value(n.surface_pressure,' hPa')],
      ['日出',clock(d.sunrise[0])], ['日落',clock(d.sunset[0])],
      ['最高紫外线指数',value(d.uv_index_max[0],'')], ['降水概率',value(d.precipitation_probability_max[0],'%')],
    ];
    return cells.map(([title,text]) => `<div class="wx-card wx-metric"><span>${title}</span><b>${text}</b></div>`).join('');
  }
  function landscape(now) {
    const wet = precipitation(now?.weather_code);
    const stars = now?.is_day === 0 && now.weather_code <= 2;
    const specks = Array.from({length:wet ? 120 : stars ? 80 : 0}, (_,i) => {
      const x = (19 * i * i + 137 * i + 31) % 823, y = (73 * i + 29 * i * i) % (wet ? 530 : 280);
      if (wet && wet !== 'snow') return `<path d="M${x} ${y}l-3 13" stroke="white" opacity=".21"/>`;
      return `<circle cx="${x}" cy="${y}" r="${.7 + i%3 * .5}" fill="white" opacity="${.2 + i%5 * .13}"/>`;
    }).join('');
    return `<svg class="wx-landscape" viewBox="0 0 800 520" preserveAspectRatio="none" aria-hidden="true">
      <path d="M0 316Q120 303 196 344L261 332 360 351 432 319 491 325 573 289 635 319 697 284 737 301 800 278V520H0Z" fill="#2f5275" opacity=".36"/>
      <path d="M0 366L111 321 232 382 291 373 370 401 516 343 573 368 700 343 800 368V520H0Z" fill="#153455" opacity=".34"/>
      <path d="M0 466Q98 428 196 438T394 451Q449 415 537 424L654 395 800 380V520H0Z" fill="#0c274d" opacity=".46"/>
      ${specks}</svg>`;
  }
  const credits = `<footer class="wx-credit">天气 ${source('forecast','Open-Meteo')} · 地名 ${source('places','GeoNames')} · ${source('license','CC BY 4.0')} · 数值已换算或取整</footer>`;
  window.mountWeather = (root, initial) => {
    panel = root;
    root.innerHTML = `<section class="wx-shell">
      <div class="wx-back"></div>
      <aside class="wx-side">
        <header data-drag>${traffic()}<button data-wx="fold" title="显示或隐藏边栏">${icon('window',19)}</button></header>
        <form class="wx-search"><input type="search" aria-label="城市名称" placeholder="搜索城市" maxlength="80" spellcheck="false" autocomplete="off"/><button title="搜索城市" aria-label="搜索城市">${icon('search',16)}</button></form>
        <div class="wx-results" hidden></div>
        <div class="wx-saved"></div>
        <div class="wx-side-note">选择城市，同步桌面小组件</div>
      </aside>
      <div class="wx-main">
        <header data-drag><div class="wx-unit"><button data-wx="C">°C</button><button data-wx="F">°F</button></div>
          <span class="wx-status" aria-live="polite"></span><button data-wx="refresh" title="刷新天气">${icon('refresh',17)}</button>
        </header>
        <div class="wx-scroll"></div>
      </div>
    </section>`;
    const node = name => root.querySelector('.wx-' + name);
    const shell = node('shell'), input = node('search').querySelector('input'), results = node('results');
    const scroll = node('scroll'), saved = node('saved');
    let controller, matches = [], lastId = current.id;
    function closeSearch() {
      controller?.abort();
      controller = null;
      input.value = '';
      results.hidden = true;
      saved.hidden = false;
      matches = [];
    }
    function select(city) {
      if (!city) return;
      closeSearch();
      if (!cities.some(c => c.id === city.id)) cities.push(city);
      current = city;
      persist();
      paint();
      refresh();
    }
    function remove(city) {
      if (!city || cities.length <= 1) return;
      cities = cities.filter(c => c.id !== city.id);
      forecasts.delete(city.id);
      failed.delete(city.id);
      try { localStorage.removeItem(cacheKey(city)); } catch {}
      select(current.id === city.id ? cities[0] : current);
    }
    function showResults(html) {
      results.hidden = false;
      saved.hidden = true;
      results.innerHTML = html + `<button class="wx-return" data-wx="return">返回城市列表</button>`;
    }
    async function search() {
      const term = input.value.trim();
      controller?.abort();
      if (!term) return closeSearch();
      if (term.length < 2) return showResults('<p>请输入至少两个字符</p>');
      const request = controller = new AbortController();
      showResults('<p>正在查找城市…</p>');
      try {
        const response = await get(SEARCH + '?name=' + encodeURIComponent(term) + '&count=10&language=zh&format=json',request);
        if (controller !== request) return;
        matches = (response.results || []).filter(validCity).map(c => ({
          id:c.id, name:c.name, country:c.country, region:c.admin1, latitude:c.latitude, longitude:c.longitude,
        }));
        const list = matches.map((c,i) => `<button class="wx-result" data-result="${i}"><strong>${esc(c.name)}</strong>${icon('plus',16)}
          <small>${esc([c.region,c.country].filter(Boolean).join(' · '))}</small></button>`).join('');
        showResults((list || '<p>没有匹配的城市，试试拼音或英文名称。</p>') + `<small>地点来源 ${source('places','GeoNames')}</small>`);
      } catch {
        if (controller === request) showResults('<p>未能连接城市搜索服务，请重试。</p>');
      }
    }
    renderApp = () => {
      const record = cached(current), data = record?.data, now = data?.current;
      const busy = pending.has(current.id), error = failed.has(current.id), outdated = stale(record) || error;
      const offset = current.id === lastId ? scroll.scrollTop : 0;
      const horizontal = current.id === lastId ? node('hours')?.scrollLeft || 0 : 0;
      lastId = current.id;
      shell.dataset.sky = theme(now);
      node('back').innerHTML = landscape(now);
      saved.innerHTML = cities.map((city,i) => {
        const record = cached(city), data = record?.data;
        const currentCity = city.id === current.id;
        const label = stale(record) ? (data ? '缓存 ' + stamp(data) : esc(city.country || '')) : desc(data.current.weather_code);
        return `<div class="wx-city" aria-current="${currentCity}">
          <button data-city="${i}" title="${esc(city.name)}">
            <strong>${esc(city.name)}</strong><span>${temp(data?.current.temperature_2m)}</span>
            <small>${label}</small>
          </button>
          ${cities.length > 1 ? `<button data-remove="${i}" title="移除此城市">${icon('x',13)}</button>` : ''}
        </div>`;
      }).join('');
      for (const unit of ['C','F']) root.querySelector('[data-wx="' + unit + '"]').setAttribute('aria-pressed',String((unit === 'F') === fahrenheit));
      root.querySelector('[data-wx=refresh]').disabled = busy;
      node('status').textContent = busy ? '正在刷新…' : error ? '更新失败' : now ? '当地时间 ' + clock(now.time) : '';
      if (!data) {
        scroll.innerHTML = `<div class="wx-empty">${weatherIcon()}<strong>${esc(current.name)}</strong>
          <p>${error ? '天气服务暂时不可用，请检查网络连接。' : '正在获取天气…'}</p>
          ${error ? '<button data-wx="refresh">重试</button>' : ''}</div>${credits}`;
        return;
      }
      scroll.innerHTML = `<article class="wx-report">
        <div class="wx-now"><strong>${esc(current.name)}</strong>
          <div class="wx-temp">${temp(now.temperature_2m)}</div>
          <div>${symbol(now.weather_code,now.is_day)}${desc(now.weather_code)}</div>
          <span>${range(data.daily)}</span>
          ${outdated ? `<button data-wx="refresh" class="wx-warning">缓存数据 · ${stamp(data)}　重试</button>` : ''}
        </div>
        <section class="wx-card wx-forecast">
          <div class="wx-label">${icon('time',14)}逐小时预报
            <button data-wx="previous" title="较早时段">${icon('left',15)}</button>
            <button data-wx="next" title="较晚时段">${icon('right',15)}</button>
          </div>
          <div class="wx-hours">${hourly(data,outdated)}</div>
        </section>
        <div class="wx-detail">
          <section class="wx-card wx-days"><div class="wx-label">${icon('layers',14)}${data.daily.time.length} 日天气预报</div>${daily(data.daily,now,outdated)}</section>
          <div class="wx-metrics">${details(data)}</div>
        </div>
        ${credits}
      </article>`;
      scroll.scrollTop = offset;
      node('hours').scrollLeft = horizontal;
    };
    node('search').onsubmit = e => { e.preventDefault(); search(); };
    input.oninput = () => {
      controller?.abort(); controller = null;
      results.hidden = true; saved.hidden = false;
    };
    root.addEventListener('keydown',e => {
      if (e.key === 'Escape' && (!results.hidden || input.value)) {
        e.stopPropagation();
        closeSearch();
      } else if (e.ctrlKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        e.stopPropagation();
        shell.classList.remove('wx-folded');
        input.focus();
        input.select();
      }
    });
    shell.addEventListener('click',e => {
      if (openSource(e)) return;
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.city !== undefined) return select(cities[b.dataset.city]);
      if (b.dataset.result !== undefined) return select(matches[b.dataset.result]);
      if (b.dataset.remove !== undefined) return remove(cities[b.dataset.remove]);
      switch (b.dataset.wx) {
        case 'C': case 'F': fahrenheit = b.dataset.wx === 'F'; persist(); paint(); break;
        case 'fold': shell.classList.toggle('wx-folded'); break;
        case 'refresh': refresh(true); break;
        case 'return': closeSearch(); break;
        case 'previous': case 'next':
          node('hours')?.scrollBy({left:(b.dataset.wx === 'next' ? 1 : -1) * node('hours').clientWidth * .8,behavior:'smooth'});
      }
    });
    root.goto = value => {
      const city = cities.find(c => c.id === value || c.name === value);
      if (city) select(city);
      else if (typeof value === 'string') {
        shell.classList.remove('wx-folded');
        input.value = value;
        input.focus();
      }
    };
    root.addEventListener('dispose',() => {
      controller?.abort();
      controller = null;
      if (panel === root) { panel = null; renderApp = null; }
    }, {once:true});
    renderApp();
    if (initial) root.goto(initial);
    refresh();
  };
})();
