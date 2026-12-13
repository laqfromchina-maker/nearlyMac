'use strict';
(()=>{
  const clamp=(n,lo,hi)=>Math.max(lo,Math.min(hi,n));
  const wrap=(v,m=1)=>((v%m)+m)%m;
  const deg=Math.PI/180,limit=Math.atan(Math.sinh(Math.PI))/deg;
  const size=z=>256*2**z;
  const angle=value=>wrap(value+180,360)-180;
  const finite=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max;
  const valid=p=>p&&finite(p.lon,-180,180)&&finite(p.lat,-90,90);
  const title=name=>String(name||'').trim().slice(0,240);
  const clean=p=>valid(p)?{name:title(p.name)||'标记的位置',lat:p.lat,lon:p.lon}:null;
  const coordinate=p=>p.lat.toFixed(5)+', '+p.lon.toFixed(5);
  const keyOf=p=>coordinate(p);
  const home={lat:31.2304,lon:121.4737,z:11};
  const providers={
    credit:'https://www.openstreetmap.org/copyright',
    repair:'https://www.openstreetmap.org/fixthemap',
    service:'https://routing.openstreetmap.de/about.html',
  };
  function project(p){
    return {x:(p.lon+180)/360,y:clamp((1-Math.asinh(Math.tan(clamp(p.lat,-limit,limit)*deg))/Math.PI)/2,0,1)};
  }
  function unproject(x,y){
    return {lon:angle(x*360-180),lat:Math.atan(Math.sinh(Math.PI*(1-2*clamp(y,0,1))))/deg};
  }
  function screenPoint(view,w,h,p){
    const c=project(view),n=project(p),s=size(view.z);
    return {x:w/2+(n.x-c.x-Math.round(n.x-c.x))*s,y:h/2+(n.y-c.y)*s};
  }
  function pointAt(view,w,h,x,y){
    const c=project(view),s=size(view.z);
    return unproject(c.x+(x-w/2)/s,c.y+(y-h/2)/s);
  }
  // Keep the previously touched geographic point under the new cursor or
  // pinch centroid, including fractional zoom and antimeridian crossings.
  function transform(view,w,h,oldPoint,newPoint,zoom){
    const c=project(view),z=clamp(zoom,0,19);
    const x=c.x+(oldPoint.x-w/2)/size(view.z)-(newPoint.x-w/2)/size(z);
    const y=c.y+(oldPoint.y-h/2)/size(view.z)-(newPoint.y-h/2)/size(z);
    return {...unproject(x,y),z};
  }
  function fit(points,w,h){
    const first=project(points[0]);
    let minX=first.x,maxX=first.x,minY=first.y,maxY=first.y,previous=first.x;
    for(const p of points){
      let {x,y}=project(p);x+=Math.round(previous-x);previous=x;
      minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
    }
    const scale=Math.min(Math.max(32,w-110)/Math.max(maxX-minX,1e-8),Math.max(32,h-140)/Math.max(maxY-minY,1e-8));
    return {...unproject((maxX+minX)/2,(maxY+minY)/2),z:clamp(Math.log2(scale/256),0,17)};
  }
  function metres(a,b){
    const n=Math.sin((a.lat-b.lat)*deg/2)**2+Math.cos(a.lat*deg)*Math.cos(b.lat*deg)*Math.sin((a.lon-b.lon)*deg/2)**2;
    return 12742017.6*Math.asin(Math.sqrt(clamp(n,0,1)));
  }
  function distance(n){
    return n>=1000?Number((n/1000).toFixed(n>=100000?0:1))+' 公里':Math.round(n)+' 米';
  }
  function duration(n){
    const mins=Math.max(1,Math.round(n/60));
    return (mins>=60?Math.floor(mins/60)+' 小时 ':'')+(mins%60?mins%60+' 分钟':'');
  }
  function parseCoordinates(raw){
    const m=/^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*°?\s*(?:[,，;；]|\s)\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*°?\s*$/.exec(raw);
    if(!m)return null;
    const point={name:'经纬度标记',lat:Number(m[1]),lon:Number(m[2])};
    return clean(point);
  }
  function checkedRoute(result){
    if(!result||!finite(result.distance,0,1e9)||!finite(result.duration,0,1e9)||!Array.isArray(result.points)||
       result.points.length<2||result.points.length>120000)throw Error('路线数据不完整。');
    const points=result.points.map(pair=>{
      const point={lon:pair?.[0],lat:pair?.[1]};
      if(!valid(point))throw Error('路线包含无效坐标。');
      return point;
    });
    const steps=(Array.isArray(result.steps)?result.steps:[]).filter(s=>s&&s.text&&finite(s.distance,0,1e9)).slice(0,750)
      .map(s=>({text:title(s.text),distance:s.distance}));
    return {points,steps,distance:result.distance,duration:result.duration};
  }
  function visibleTiles(view,w,h){
    if(w<=0||h<=0)return [];
    const z=clamp(Math.round(view.z),0,19),count=2**z,c=project(view),span=size(view.z)/count;
    const left=c.x*count-w/(2*span),top=c.y*count-h/(2*span);
    const tiles=[];
    for(let j=Math.max(0,Math.floor(top));j<Math.min(count,Math.ceil(top+h/span));j++){
      for(let i=Math.floor(left);i<Math.ceil(left+w/span);i++){
        const x=wrap(i,count),dx=(i-left)*span,dy=(j-top)*span;
        tiles.push({z,x,y:j,key:z+'/'+x+'/'+j,slot:z+'/'+i+'/'+j,left:dx,top:dy,span,
          priority:(dx+span/2-w/2)**2+(dy+span/2-h/2)**2});
      }
    }
    return tiles.sort((a,b)=>a.priority-b.priority);
  }
  // Only the most recently settled viewport may dispatch tile work. The native
  // HTTP cache owns expiry. This small LRU just avoids decoding on every pan.
  function tileLoader(request,visible,notify){
    const running=new Set(),cache=new Map(),failed=new Set();
    let queue=[],dead=false;
    const get=key=>cache.get(key);
    function pump(){
      if(dead||!visible()){queue=[];return;}
      while(queue.length&&running.size<4){
        const {key,z,x,y}=queue.shift();
        if(cache.has(key)||running.has(key)||failed.has(key))continue;
        running.add(key);
        (async()=>{
          try{
            const data=await request({z,x,y});
            if(dead)return;
            if(typeof data!=='string'||!/^data:image\/png;base64,[a-z0-9+/]+=*$/i.test(data))throw Error('瓦片无法读取');
            cache.set(key,data);failed.delete(key);
            if(cache.size>240)cache.delete(cache.keys().next().value);
          }catch{if(!dead)failed.add(key);}
          finally{
            running.delete(key);
            if(!dead){notify();pump();}
          }
        })();
      }
    }
    return {
      get,failed:key=>failed.has(key),pause(){queue=[];},
      update(tiles){
        if(dead)return;
        const seen=new Set();queue=[];
        for(const tile of tiles){
          const key=tile.key;if(seen.has(key))continue;
          seen.add(key);
          if(cache.has(key)){const data=cache.get(key);cache.delete(key);cache.set(key,data);}
          else if(!running.has(key))queue.push(tile);
        }
        for(const key of failed)if(!seen.has(key))failed.delete(key);
        pump();
      },
      retry(){failed.clear();},
      close(){dead=true;queue=[];cache.clear();failed.clear();},
    };
  }
  // A small local gazetteer, not geolocation. Coordinates are city centres.
  const cities=('上海 Shanghai 31.2304 121.4737|北京 Beijing 39.9042 116.4074|广州 Guangzhou 23.1291 113.2644|深圳 Shenzhen 22.5431 114.0579|杭州 Hangzhou 30.2741 120.1551|南京 Nanjing 32.0603 118.7969|成都 Chengdu 30.5728 104.0668|武汉 Wuhan 30.5928 114.3055|重庆 Chongqing 29.563 106.5516|天津 Tianjin 39.0842 117.201|西安 Xian 34.3416 108.9398|苏州 Suzhou 31.2989 120.5853|青岛 Qingdao 36.0671 120.3826|长沙 Changsha 28.2282 112.9388|厦门 Xiamen 24.4798 118.0894|郑州 Zhengzhou 34.7466 113.6254|沈阳 Shenyang 41.8057 123.4315|济南 Jinan 36.6512 117.1201|大连 Dalian 38.914 121.6147|宁波 Ningbo 29.8683 121.544|合肥 Hefei 31.8206 117.2272|哈尔滨 Harbin 45.8038 126.535|长春 Changchun 43.8171 125.3235|福州 Fuzhou 26.0745 119.2965|南昌 Nanchang 28.682 115.8579|昆明 Kunming 25.0389 102.7183|贵阳 Guiyang 26.647 106.6302|南宁 Nanning 22.817 108.3669|海口 Haikou 20.044 110.1999|三亚 Sanya 18.2528 109.5119|石家庄 Shijiazhuang 38.0428 114.5149|太原 Taiyuan 37.8706 112.5489|兰州 Lanzhou 36.0611 103.8343|西宁 Xining 36.6171 101.7782|银川 Yinchuan 38.4872 106.2309|呼和浩特 Hohhot 40.8426 111.7492|拉萨 Lhasa 29.653 91.1172|乌鲁木齐 Urumqi 43.8256 87.6168|香港 HongKong 22.3193 114.1694|澳门 Macau 22.1987 113.5439|台北 Taipei 25.033 121.5654|东京 Tokyo 35.6762 139.6503|大阪 Osaka 34.6937 135.5023|首尔 Seoul 37.5665 126.978|曼谷 Bangkok 13.7563 100.5018|新加坡 Singapore 1.3521 103.8198|吉隆坡 KualaLumpur 3.139 101.6869|雅加达 Jakarta -6.2088 106.8456|新德里 NewDelhi 28.6139 77.209|迪拜 Dubai 25.2048 55.2708|悉尼 Sydney -33.8688 151.2093|奥克兰 Auckland -36.8485 174.7633|伦敦 London 51.5072 -0.1276|巴黎 Paris 48.8566 2.3522|柏林 Berlin 52.52 13.405|罗马 Rome 41.9028 12.4964|马德里 Madrid 40.4168 -3.7038|阿姆斯特丹 Amsterdam 52.3676 4.9041|莫斯科 Moscow 55.7558 37.6173|纽约 NewYork 40.7128 -74.006|洛杉矶 LosAngeles 34.0522 -118.2437|旧金山 SanFrancisco 37.7749 -122.4194|西雅图 Seattle 47.6062 -122.3321|华盛顿 Washington 38.9072 -77.0369|温哥华 Vancouver 49.2827 -123.1207|多伦多 Toronto 43.6532 -79.3832|墨西哥城 MexicoCity 19.4326 -99.1332|圣保罗 SaoPaulo -23.55 -46.633|开罗 Cairo 30.0444 31.2357|开普敦 CapeTown -33.9249 18.4241')
    .split('|').map(s=>{const [name,alias,lat,lon]=s.split(' ');return {name,alias,lat:+lat,lon:+lon};});
  const normalize=s=>String(s||'').trim().toLowerCase().replace(/[\s'’.-]/g,'').replace(/市$/,'');
  function localFind(raw,extra=[],exact=false){
    const location=parseCoordinates(raw);if(location)return [location];
    const query=normalize(raw);if(!query)return [];
    const names=new Set(),found=[];
    for(const p of [...extra,...cities]){
      if(!valid(p)||names.has(keyOf(p)))continue;
      if([p.name,p.alias].some(s=>s&&(exact?normalize(s)===query:normalize(s).includes(query)))){
        names.add(keyOf(p));found.push(clean(p));
      }
    }
    return found;
  }

  function glyph(id,n=18){
    const paths={
      sidebar:'M3 5h18v14H3ZM10 5v14M6 9h1M6 12h1',
      route:'M3 12 12 3l9 9-9 9Z M9 15v-4h6m-2-2 2 2-2 2',
      pin:'M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
      car:'M4 16v-6l2-5h12l2 5v6ZM4 10h16M7 13h1m8 0h1M6 16v3m12-3v3',
      bike:'M9 16a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0Zm13 0a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0ZM5.5 16 10 8l3 8H5.5ZM10 8h6l-3 8m5.5 0L15 5h-2M7 7h3',
      foot:'M15 4a1.6 1.6 0 1 1-3.2 0A1.6 1.6 0 1 1 15 4ZM6 13l1-4 5-2 3 4 4 1m-7-5-2 7 5 3 1 5m-6-8-2 5-3 2',
      swap:'M6 7h13l-4-4M18 17H5l4 4',
      minus:'M5 12h14',copy:'M9 8h11v13H9ZM5 15H3V3h11v2',
      target:'M5 12a7 7 0 1 1 14 0 7 7 0 1 1-14 0ZM12 2v5m0 10v5M2 12h5m10 0h5',
      online:'M3 12a9 9 0 1 1 18 0 9 9 0 1 1-18 0ZM3 12h18M12 3c-6 5-6 13 0 18 6-5 6-13 0-18Z',
    };
    return paths[id]?'<svg width="'+n+'" height="'+n+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[id]+'"/></svg>':icon(id,n);
  }
  const button=(key,label,attrs='')=>'<button type="button" data-map="'+key+'" '+attrs+'>'+label+'</button>';
  const tool=(key,symbol,label)=>button(key,glyph(symbol),'title="'+label+'" aria-label="'+label+'"');
  const modes={car:'驾车',bike:'骑行',foot:'步行'};
  function mapWindow(){
    const fields=['from','to'].map((key,i)=>'<div class="mp-field"><i>'+(i?'终':'起')+'</i>'+
      '<input data-endpoint="'+key+'" maxlength="200" placeholder="'+(i?'终点':'起点')+' · 城市或纬度, 经度" aria-label="'+(i?'终点':'起点')+'">'+
      tool('find-'+key,'search','搜索'+(i?'终点':'起点'))+tool('pick-'+key,'pin','在图上选择'+(i?'终点':'起点'))+'</div>').join('');
    return '<header data-drag>'+traffic()+tool('sidebar','sidebar','显示或隐藏边栏')+'<strong>地图</strong><nav>'+
      button('route',glyph('route')+'<span>路线</span>','title="路线规划"')+
      tool('center','target','标记地图中心')+tool('home','home','回到初始视野')+
      button('online',glyph('online')+'<span></span>','title="切换在线或离线模式"')+'</nav></header>'+
      '<main><aside><section class="mp-explore"><div class="mp-search">'+glyph('search',16)+
      '<input type="search" placeholder="搜索地点或纬度, 经度" aria-label="搜索地点" maxlength="160">'+button('search','搜索')+'</div>'+
      '<div class="mp-groups"></div></section>'+
      '<section class="mp-itinerary" hidden><div class="mp-heading"><h2>路线</h2>'+tool('swap','swap','交换起点和终点')+tool('back','close','退出路线')+'</div>'+
      '<div class="mp-modes">'+Object.entries(modes).map(([id,label])=>button(id,glyph(id,17)+label)).join('')+'</div>'+
      fields+'<div class="mp-suggestions"></div><div class="mp-between"></div>'+button('plan','获取路线','class="mp-plan"')+
      '<p class="mp-notice"></p><div class="mp-instructions"></div></section>'+
      '<p class="mp-feedback" role="status"></p></aside>'+
      '<section class="mp-content"><div class="mp-plane" tabindex="0" role="region" aria-label="地图。拖动平移，滚轮或双指缩放，右键选点。">'+
      '<div class="mp-tiles"></div><div class="mp-locals"></div>'+
      '<svg class="mp-lines" width="100%" height="100%"><path class="mp-outline"/><path class="mp-path"/></svg>'+
      '<div class="mp-pins"></div></div><div class="mp-scale"></div>'+
      '<div class="mp-actions"><div class="mp-north" title="正北向上"><small>北</small><i></i></div>'+
      '<div>'+tool('plus','plus','放大')+tool('minus','minus','缩小')+'</div></div>'+
      '<div class="mp-map-note" role="status"></div><div class="mp-card" hidden></div></section></main>'+
      '<footer><span class="mp-position"></span>'+button('credit','© OpenStreetMap contributors')+button('repair','修正地图')+
      button('service','OSRM / FOSSGIS','title="路线服务说明与隐私政策"')+'</footer>';
  }
  function mount(root,initial){
    const el=document.createElement('section');el.className='mp-app';el.innerHTML=mapWindow();root.replaceChildren(el);
    const q=s=>el.querySelector(s),b=key=>q('[data-map="'+key+'"]'),input=q('.mp-search input'),plane=q('.mp-plane'),card=q('.mp-card');
    const a=Object.create(null),pointers=new Map(),nodes=new Map(),tileLayer=q('.mp-tiles');
    const readList=(key,n)=>{
      const value=read('maps.'+key,[]);
      return Array.isArray(value)?value.slice(0,n).map(clean).filter(Boolean):[];
    };
    let favorites=readList('favorites',160),recent=readList('recent',24),online=read('maps.online',true)!==false;
    let view={...home},tiles=[],dirty=false,drawId=0,timer=0,dead=false,selected=null,results=[],places=[],routeChoices=[],showResults=false;
    let routing=false,mode='car',pick='',connection=0,runningSearch=false,runningPlan=false,route=null,searchTime=-Infinity,planTime=-Infinity;
    let routeRevision=0,clickTimer=0,origin=null,moved=false,submitted='',showCities=false;
    const ends={from:null,to:null},fields={from:q('[data-endpoint=from]'),to:q('[data-endpoint=to]')};
    const extras=()=>[...favorites,...recent,...results];
    const active=()=>!dead&&online&&!document.hidden&&root.isConnected&&!root.hidden&&
      (!root.classList.contains('win')||root.classList.contains('front'))&&plane.clientWidth>0&&plane.clientHeight>0;
    const tell=message=>{if(!dead)q('.mp-feedback').textContent=String(message?.message||message||'');};
    const selectedButton=(key,chosen)=>b(key).setAttribute('aria-pressed',String(chosen));
    const loader=tileLoader(v=>rpc('maps.tile',v),active,()=>{if(active()&&!dirty)paintTiles();});
    function renderLocal(){
      const w=plane.clientWidth,h=plane.clientHeight,used=[];
      q('.mp-locals').innerHTML=cities.map(p=>{
        const {x,y}=screenPoint(view,w,h,p);
        if(x<8||y<8||x>w-45||y>h-15||used.some(pt=>Math.abs(x-pt.x)<77&&Math.abs(y-pt.y)<24))return '';
        used.push({x,y});
        return '<span style="left:'+x+'px;top:'+y+'px">'+esc(p.name)+'</span>';
      }).join('');
    }
    function paintTiles(){
      let ready=0,missing=0;
      const seen=new Set();
      for(const tile of tiles){
        const {slot,key,span,left,top}=tile,url=loader.get(key);
        if(!url){if(loader.failed(key))missing++;continue;}
        ready++;seen.add(slot);
        let image=nodes.get(slot);
        if(!image){
          image=document.createElement('img');image.alt='';image.draggable=false;image.src=url;
          tileLayer.append(image);nodes.set(slot,image);
        }
        image.style.cssText='transform:translate('+left+'px,'+top+'px);width:'+(span+.42)+'px;height:'+(span+.42)+'px';
      }
      for(const [slot,node] of nodes)if(!seen.has(slot)){node.remove();nodes.delete(slot);}
      plane.classList.toggle('has-map',!!ready);
      q('.mp-locals').hidden=!!ready;
      if(!ready)renderLocal();
      const note=q('.mp-map-note');
      if(pick)note.innerHTML='点按地图设置'+(pick==='from'?'起点':'终点')+button('cancelPick','取消');
      else if(!online)note.textContent='离线 · 仅显示城市坐标';
      else if(missing)note.innerHTML=(ready?'部分地图未载入':'无法加载底图，显示本地城市')+button('retry','重试');
      else if(!ready&&!dirty)note.textContent='正在载入地图…';
      else note.textContent='';
      note.hidden=!note.textContent;
    }
    function overlay(w,h){
      const lat=Math.cos(view.lat*deg);
      const perPixel=40075016.686*lat/size(view.z);
      const unit=10**Math.floor(Math.log10(95*perPixel));
      const len=[5,2,1].find(n=>n*unit<=95*perPixel)*unit;
      q('.mp-scale').textContent=distance(len);q('.mp-scale').style.width=len/perPixel+'px';
      q('.mp-position').textContent=coordinate(view);
      const markers=[];
      function pin(p,color,label,kind){
        if(!p)return;
        const {x,y}=screenPoint(view,w,h,p);
        if(x<-25||y<-25||x>w+25||y>h+40)return;
        markers.push(button('marker','<b>'+label+'</b>','data-kind="'+kind+'" class="mp-marker" style="left:'+x+'px;top:'+y+'px;--pin:'+color+'" title="'+esc(p.name)+'"'));
      }
      if(routing){pin(ends.from,'#21a979','起','from');pin(ends.to,'#ee4859','终','to');}
      if(selected&&(!routing||![ends.from,ends.to].some(p=>p&&keyOf(p)===keyOf(selected))))pin(selected,'#f34c55','●','selected');
      q('.mp-pins').innerHTML=markers.join('');
      const line=routing?(route?.points||(ends.from&&ends.to?[ends.from,ends.to]:[])):[];
      let d='',prev=null;
      for(const p of line){
        let {x,y}=screenPoint(view,w,h,p);
        if(prev)x+=Math.round((prev.x-x)/size(view.z))*size(view.z);
        if(prev&&Math.abs(x-prev.x)<.45&&Math.abs(y-prev.y)<.45&&p!==line.at(-1))continue;
        d+=(prev?'L':'M')+x.toFixed(1)+' '+y.toFixed(1);prev={x,y};
      }
      q('.mp-lines').classList.toggle('straight',!route);
      q('.mp-outline').setAttribute('d',d);q('.mp-path').setAttribute('d',d);
      b('plus').disabled=view.z>=19;b('minus').disabled=view.z<=0;
    }
    function draw(){
      drawId=0;if(dead)return;
      const w=plane.clientWidth,h=plane.clientHeight;
      if(!w||!h)return;
      tiles=online?visibleTiles(view,w,h):[];
      paintTiles();overlay(w,h);
    }
    function change(next=view){
      view=next;
      clearTimeout(timer);loader.pause();dirty=true;
      if(!drawId)drawId=requestAnimationFrame(draw);
      if(!pointers.size&&active())timer=setTimeout(()=>{
        if(dead||!active()||pointers.size)return;
        dirty=false;
        if(drawId){cancelAnimationFrame(drawId);drawId=0;}
        draw();loader.update(tiles);
      },215);
    }
    function center(p,z=view.z){change({lat:clamp(p.lat,-limit,limit),lon:p.lon,z:clamp(z,0,19)});}
    function fitRoute(){
      if(!ends.from||!ends.to)return;
      const points=[ends.from,...(route?.points||[]),ends.to];
      change(fit(points,plane.clientWidth,plane.clientHeight));
    }
    function zoom(delta,point={x:plane.clientWidth/2,y:plane.clientHeight/2}){
      change(transform(view,plane.clientWidth,plane.clientHeight,point,point,view.z+delta));
    }
    function showSidebar(flag){el.classList.toggle('mp-narrow',!flag);selectedButton('sidebar',flag);}
    function group(name,list,kind,extras=''){
      const html=list.map(p=>{
        const i=places.push(p)-1;
        return button('place','<i class="mp-'+kind+'">'+glyph(kind,15)+'</i><span><bdi>'+esc(p.name)+'</bdi><small>'+coordinate(p)+'</small></span>',
          'data-i="'+i+'" title="'+esc(p.name)+'"');
      }).join('');
      return '<div class="mp-group"><div class="mp-heading"><strong>'+name+'</strong>'+extras+'</div>'+html+'</div>';
    }
    function groups(){
      places=[];
      let html='';
      if(showResults)html=group('搜索结果',results,'pin',button('clear','完成'))+
        (!results.length?'<p>没有匹配地点。</p>':'');
      if(favorites.length)html+=group('个人收藏',favorites,'star');
      if(recent.length)html+=group('最近查看',recent,'time',button('clearRecent','清除'));
      if(!showResults)html+=group('城市指南',cities.slice(0,showCities?cities.length:7),'online',button('more',showCities?'收起':'全部'));
      q('.mp-groups').innerHTML=html;
    }
    function remember(p){
      recent=[p,...recent.filter(r=>keyOf(r)!==keyOf(p))].slice(0,24);
      save('maps.recent',recent);groups();
    }
    function details(){
      card.hidden=!selected;
      if(!selected)return;
      const star=favorites.some(p=>keyOf(p)===keyOf(selected));
      card.innerHTML='<div class="mp-heading">'+button('recenter','<bdi>'+esc(selected.name)+'</bdi>','title="回到标记"')+
        tool('rename','edit','编辑地点名称')+tool('copy','copy','复制纬度和经度')+tool('dismiss','close','关闭地点')+'</div>'+
        '<div class="mp-coordinate">'+coordinate(selected)+'</div><nav>'+
        button('favorite',glyph('star',15)+(star?'已收藏':'收藏'),'aria-pressed="'+star+'"')+
        button('asFrom','设为起点')+button('asTo','到这里去','class="mp-primary"')+'</nav>';
    }
    function mark(p,move=false){
      const item=clean(p);if(!item)return;
      if(pick){setEndpoint(pick,item);return;}
      selected=item;remember(item);details();
      if(move)center(item,Math.max(12,view.z));else overlay(plane.clientWidth,plane.clientHeight);
    }

    function updateMode(){
      for(const key of Object.keys(modes))selectedButton(key,key===mode);
      selectedButton('online',online);b('online').querySelector('span').textContent=online?'在线':'离线';
      b('online').title=online?'切换到离线模式':'开启在线瓦片与手动查询';
      b('plan').textContent=runningPlan?'规划中…':online?'获取路线':'查看直线距离';
      b('plan').disabled=runningPlan;
      q('.mp-notice').textContent=online?'点按获取路线会将起终点发送给 OSRM / FOSSGIS，服务端会记录请求。':'离线模式仅计算直线距离，不提供道路导航。';
      q('.mp-between').textContent=ends.from&&ends.to?'直线距离　'+distance(metres(ends.from,ends.to)):'';
      q('.mp-instructions').innerHTML=route?
        '<strong>'+esc(modes[mode])+'　'+duration(route.duration)+'</strong><p>'+distance(route.distance)+'　'+button('fit','查看全程')+'</p>'+
        '<ol>'+route.steps.map(s=>'<li>'+esc(s.text)+'<small>'+distance(s.distance)+'</small></li>').join('')+'</ol>':'';
      selectedButton('route',routing);
      q('.mp-explore').hidden=routing;q('.mp-itinerary').hidden=!routing;
      for(const e of ['from','to'])selectedButton('pick-'+e,pick===e);
    }
    function routeChanged(){
      routeRevision++;route=null;pick='';updateMode();change();
    }
    function switchRoute(flag){
      connection++;routing=flag;pick='';selected=null;details();
      q('.mp-suggestions').innerHTML='';showSidebar(true);
      updateMode();change();tell(flag?'输入城市或坐标，或用图钉按钮在图上选点。':'');
    }
    function setEndpoint(key,p){
      const item=clean(p);if(!item)return;
      connection++;ends[key]=item;fields[key].value=item.name==='经纬度标记'?coordinate(item):item.name;
      selected=null;details();remember(item);q('.mp-suggestions').innerHTML='';
      routeChanged();
      if(ends.from&&ends.to)fitRoute();else center(item,Math.max(11,view.z));
      tell((key==='from'?'起点':'终点')+'已设置。');
    }
    function planFrom(key){
      const here=selected;if(!here)return;
      if(!routing)switchRoute(true);
      setEndpoint(key,here);
    }
    function resolve(text){
      return parseCoordinates(text)||localFind(text,extras(),true)[0]||null;
    }
    function routeResults(target,rows){
      routeChoices=rows;
      q('.mp-suggestions').innerHTML='<div class="mp-heading"><strong>选择'+(target==='from'?'起点':'终点')+'</strong>'+button('cancelSearch','取消')+'</div>'+
        (rows.map((p,i)=>button('setResult',esc(p.name),'data-target="'+target+'" data-i="'+i+'"')).join('')||'<p>没有匹配地点。</p>');
    }
    async function search(target=''){
      if(runningSearch){tell('请等待本次查询完成。');return;}
      const text=(target?fields[target]:input).value.trim();
      if(!text){tell('请输入地点名称或“纬度, 经度”。');return;}
      const version=++connection;
      let rows=localFind(text,[...favorites,...recent]).slice(0,40);
      const coord=parseCoordinates(text);
      if(!coord&&/^[\s\d+.,，;；°-]+$/.test(text)&&/[,，;；]/.test(text)){
        tell('坐标格式为纬度, 经度。纬度应在 ±90 度内，经度应在 ±180 度内。');return;
      }
      let message=coord?'已在本机解析经纬度。':'本机搜索';
      if(online&&!coord){
        if(performance.now()-searchTime<2000){tell('请间隔两秒再搜索。');return;}
        runningSearch=true;searchTime=performance.now();tell('正在搜索…');
        try{
          const reply=await rpc('maps.search',{q:text});
          if(dead||version!==connection)return;
          const additional=Array.isArray(reply)?reply.slice(0,30).map(clean).filter(Boolean):[];
          const seen=new Set(rows.map(keyOf));for(const p of additional)if(!seen.has(keyOf(p))){seen.add(keyOf(p));rows.push(p);}
          message='本机与在线搜索';
        }catch(e){
          if(dead||version!==connection)return;
          message='在线搜索未完成，仅显示本机结果。'+String(e?.message||'');
        }finally{runningSearch=false;}
      }
      if(target){
        if(coord)setEndpoint(target,coord);else routeResults(target,rows);
      }else{
        results=rows;submitted=text;showResults=true;groups();
        if(coord)mark(coord,true);
        else if(rows.length)center(rows[0],12);
      }
      tell(message+'　'+rows.length+' 个地点');
    }
    async function plan(){
      if(runningPlan)return;
      for(const key of ['from','to']){
        if(!ends[key])ends[key]=resolve(fields[key].value);
        if(!ends[key]){
          fields[key].focus();tell('请先搜索并选择'+(key==='from'?'起点':'终点')+'，或在地图上选点。');return;
        }
      }
      routeChanged();fitRoute();
      const straight=metres(ends.from,ends.to);
      if(straight<1){tell('起点和终点过于接近。');return;}
      if(!online){tell('虚线表示两地直线距离。');return;}
      if(performance.now()-planTime<1100){tell('请稍等一秒后再试。');return;}
      const version=routeRevision;
      const pair=p=>[p.lon,p.lat];
      runningPlan=true;planTime=performance.now();updateMode();tell('正在规划路线…');
      try{
        const reply=await rpc('maps.route',{mode,from:pair(ends.from),to:pair(ends.to)});
        if(dead||version!==routeRevision||!routing)return;
        route=checkedRoute(reply);fitRoute();tell('路线仅供参考，请遵守实际道路标志。');
      }catch(e){
        if(!dead&&routing&&version===routeRevision)tell('无法获取道路路线。虚线仅代表直线距离。'+String(e?.message||''));
      }finally{runningPlan=false;if(!dead)updateMode();}
    }
    a.sidebar=()=>showSidebar(el.classList.contains('mp-narrow'));
    a.search=()=>search();a.more=()=>{showCities=!showCities;groups();};
    a.clear=()=>{connection++;input.value='';showResults=false;results=[];groups();tell('');};
    a.clearRecent=()=>{recent=[];save('maps.recent',[]);groups();};
    a.place=el=>mark(places[+el.dataset.i],true);
    a.marker=el=>{const key=el.dataset.kind;selected=clean(key==='selected'?selected:ends[key]);details();};
    a.recenter=()=>{if(selected)center(selected);};
    a.dismiss=()=>{selected=null;details();overlay(plane.clientWidth,plane.clientHeight);};
    a.copy=async()=>{
      if(!selected)return;
      try{await navigator.clipboard.writeText(coordinate(selected));tell('已复制坐标。');}
      catch{tell('无法访问剪贴板，可直接选择卡片中的坐标。');}
    };
    a.favorite=()=>{
      if(!selected)return;
      const already=favorites.some(p=>keyOf(p)===keyOf(selected));
      if(!already&&favorites.length>=160){tell('最多可保存 160 个地点。');return;}
      favorites=already?favorites.filter(p=>keyOf(p)!==keyOf(selected)):[selected,...favorites];
      save('maps.favorites',favorites);details();groups();
    };
    a.asFrom=()=>planFrom('from');a.asTo=()=>planFrom('to');
    a.rename=()=>{
      if(!selected)return;
      card.innerHTML='<div class="mp-heading"><input aria-label="地点名称" maxlength="80">'+button('cancelName','取消')+button('saveName','完成')+'</div>';
      const edit=card.querySelector('input');edit.value=selected.name;edit.focus();edit.select();
      edit.onkeydown=e=>{
        if(e.isComposing)return;
        if(e.key==='Escape')details();
        if(e.key==='Enter')a.saveName();
      };
    };
    a.cancelName=details;
    a.saveName=()=>{
      const name=title(card.querySelector('input')?.value);
      if(!name||!selected)return;
      selected={...selected,name};
      favorites=favorites.map(p=>keyOf(p)===keyOf(selected)?selected:p);
      save('maps.favorites',favorites);remember(selected);details();
    };
    a.route=()=>selected&&!routing?planFrom('to'):switchRoute(!routing);
    a.back=()=>switchRoute(false);a.plan=plan;a.fit=fitRoute;
    a.swap=()=>{
      connection++;[ends.from,ends.to]=[ends.to,ends.from];
      [fields.from.value,fields.to.value]=[fields.to.value,fields.from.value];
      q('.mp-suggestions').innerHTML='';routeChanged();
    };
    a.cancelSearch=()=>{connection++;q('.mp-suggestions').innerHTML='';};
    a.setResult=el=>{const p=routeChoices[+el.dataset.i];if(p)setEndpoint(el.dataset.target,p);};
    a.cancelPick=()=>{pick='';updateMode();change();};
    for(const key of ['from','to']){
      a['pick-'+key]=()=>{
        pick=pick===key?'':key;selected=null;details();updateMode();change();
      };
      a['find-'+key]=()=>search(key);
      fields[key].oninput=()=>{
        connection++;q('.mp-suggestions').innerHTML='';ends[key]=null;routeChanged();
      };
      fields[key].onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();search(key);}};
    }
    for(const key of Object.keys(modes))a[key]=()=>{if(key!==mode){mode=key;routeChanged();tell('点按获取路线以使用'+modes[key]+'模式。');}};
    a.online=()=>{
      online=!online;save('maps.online',online);connection++;loader.retry();routeChanged();
      tell(online?'在线模式。提交搜索时将查询发送给 Photon，请避免输入私人信息。':'已停止新网络请求。可使用本机城市索引、坐标、收藏与直线距离。');
    };
    a.center=()=>mark(view);a.home=()=>{selected=null;details();change({...home});};
    a.retry=()=>{loader.retry();change();};
    a.plus=()=>zoom(1);a.minus=()=>zoom(-1);
    for(const [key,url] of Object.entries(providers))a[key]=()=>openApp('safari',url);
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();search();}};
    input.oninput=()=>{connection++;if(showResults&&input.value.trim()!==submitted){showResults=false;groups();}};
    el.addEventListener('click',async e=>{
      const btn=e.target.closest('button[data-map]');
      if(dead||!btn||btn.disabled)return;
      try{await a[btn.dataset.map]?.(btn);}catch(e){tell(e);}
    });

    function point(e){
      const rect=plane.getBoundingClientRect();
      return {x:(e.clientX-rect.left)*plane.clientWidth/(rect.width||1),y:(e.clientY-rect.top)*plane.clientHeight/(rect.height||1)};
    }
    function gesture(){
      const [a,b]=pointers.values();
      return b?{x:(a.x+b.x)/2,y:(a.y+b.y)/2,span:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))}:a;
    }
    function pinAt(pt){
      const location=pointAt(view,plane.clientWidth,plane.clientHeight,pt.x,pt.y);
      mark({...location,name:'标记的位置'});
    }
    plane.addEventListener('wheel',e=>{
      e.preventDefault();clearTimeout(clickTimer);
      const delta=e.deltaY*(e.deltaMode===1?18:e.deltaMode===2?plane.clientHeight:1);
      zoom(clamp(-delta*(e.ctrlKey ? .014 : .0042),-1.6,1.6),point(e));
    },{passive:false});
    plane.onpointerdown=e=>{
      if(e.button!==0||e.target.closest('button')||pointers.size>=2)return;
      clearTimeout(clickTimer);plane.focus({preventScroll:true});plane.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId,point(e));
      if(pointers.size===1){origin=point(e);moved=false;}else moved=true;
      plane.classList.add('holding');clearTimeout(timer);loader.pause();
    };
    plane.onpointermove=e=>{
      if(!pointers.has(e.pointerId))return;
      const before=gesture(),pt=point(e);
      if(!moved&&Math.hypot(pt.x-origin.x,pt.y-origin.y)<4)return;
      moved=true;pointers.set(e.pointerId,pt);const after=gesture();
      const zoom=before.span?view.z+Math.log2(after.span/before.span):view.z;
      change(transform(view,plane.clientWidth,plane.clientHeight,before,after,zoom));
    };
    function release(e){
      if(!pointers.delete(e.pointerId))return;
      if(pointers.size)return;
      plane.classList.remove('holding');
      if(!moved&&e.type==='pointerup'){
        const pt=point(e);if(pick)pinAt(pt);
        else clickTimer=setTimeout(()=>{if(!dead)pinAt(pt);},225);
      }
      change();
    }
    plane.onpointerup=plane.onpointercancel=plane.onlostpointercapture=release;
    plane.ondblclick=e=>{if(e.target.closest('button'))return;clearTimeout(clickTimer);zoom(1,point(e));};
    plane.oncontextmenu=e=>{
      e.preventDefault();e.stopPropagation();clearTimeout(clickTimer);moved=true;
      if(!e.target.closest('button'))pinAt(point(e));
    };
    plane.onkeydown=e=>{
      if(e.target!==plane)return;
      const steps={ArrowLeft:[85,0],ArrowRight:[-85,0],ArrowUp:[0,85],ArrowDown:[0,-85]};
      if(Object.hasOwn(steps,e.key)){
        const [x,y]=steps[e.key];
        change(transform(view,plane.clientWidth,plane.clientHeight,{x:0,y:0},{x,y},view.z));
      }else if(e.key==='+'||e.key==='=')zoom(1);
      else if(e.key==='-')zoom(-1);
      else if(e.key==='Enter')a.center();
      else if(e.key==='Escape'){a.cancelPick();a.dismiss();}
      else return;
      e.preventDefault();e.stopPropagation();
    };
    function visibility(){
      if(active())change();else{clearTimeout(timer);loader.pause();}
    }
    const resize=new ResizeObserver(()=>change());resize.observe(plane);
    const observer=new MutationObserver(visibility);observer.observe(root,{attributes:true,attributeFilter:['class','hidden']});
    document.addEventListener('visibilitychange',visibility);
    root.addEventListener('dispose',()=>{
      dead=true;connection++;routeRevision++;clearTimeout(timer);clearTimeout(clickTimer);
      cancelAnimationFrame(drawId);loader.close();resize.disconnect();observer.disconnect();
      document.removeEventListener('visibilitychange',visibility);
      pointers.clear();nodes.clear();
    },{once:true});
    root.goto=value=>{
      if(typeof value==='string'){input.value=value.slice(0,160);showSidebar(true);input.focus();return;}
      if(valid(value))mark(value,true);
    };
    showSidebar(true);groups();updateMode();change();
    tell(online?'右键可选点。提交搜索时将查询发送给 Photon，请避免输入私人信息。':'离线模式，可搜索本机城市或输入纬度, 经度。');
    if(initial)root.goto(initial);
  }
  window.mapApps={maps:{name:'地图',width:910,height:610,keywords:'Maps 地图 位置 城市 地址 导航 驾车 步行 骑行 路线 经纬度',
    icon:()=>appIcon('maps'),mount}};
  if(typeof module!=='undefined'&&module.exports){
    module.exports={cities,project,unproject,pointAt,screenPoint,transform,fit,metres,parseCoordinates,visibleTiles,tileLoader,
      localFind,checkedRoute,coordinate,distance,duration,mapWindow,providers};
  }
})();
