// All reads and actions stay inside the trusted local shell. A saved WLAN
// profile's name is just a reference; no password is requested or returned.
function mountNetwork(container) {
  const panel=document.createElement('div');
  panel.className='net-pane';
  container.replaceChildren(panel);
  const fields=['adapters','wifi','radios','bluetooth'];
  const state={}, errors={};
  let ticket=0, busy=false, confirm=null, commands=[], message='';
  const group=html=>`<div class="setGroup">${html}</div>`;
  const note=text=>`<div class="setRow net-note">${esc(text)}</div>`;
  const title=(kind,label)=>`<h3><i>${icon(kind,16)}</i>${label}</h3>`;
  const status=(up,yes,no)=>`<span class="setNetwork ${up?'online':''}">${up?yes:no}</span>`;
  const radioTitle=kind=>kind==='wifi'?'Wi-Fi':'蓝牙';
  const unavailable=k=>errors[k]?note(errors[k]):!state[k]?note('正在读取…'):'';
  const formatSpeed=bits=>bits>=1e9?Number((bits/1e9).toFixed(2))+' Gbps':Number((bits/1e6).toFixed(2))+' Mbps';
  function action(label,method,data,prompt,radio=null){
    const i=commands.push({method,data,prompt})-1;
    const attr=radio?`role="switch" aria-label="${esc(label)}" aria-checked="${radio.enabled}"`:'';
    return `<button type="button" class="${radio?'net-switch':'net-action'}" ${attr} data-net="${i}" ${busy||radio?.canChange===false?'disabled':''}>${radio?'':esc(label)}</button>`;
  }
  function radios(kind){
    if(!state.radios)return '';
    const label=radioTitle(kind);
    return state.radios.filter(r=>r.kind===kind).map(r=>{
      const change=r.enabled?'关闭':'开启';
      const detail=r.canChange?r.name:'当前设备或系统策略不允许切换';
      return `<div class="setRow"><span>${label}<small>${esc(detail)}</small></span>
        ${action(label,'setRadio',{kind,name:r.name,enabled:!r.enabled},
          change+' '+label+'？'+(r.enabled?' 当前使用此设备的连接将断开。':''),r)}</div>`;
    }).join('');
  }
  function wifiDetails(adapter){
    const {id,networks,profiles,connected}=adapter;
    const connectedItem=networks.find(n=>n.active);
    const activeName=connectedItem?.ssid||adapter.name;
    const choose=profile=>action('连接','connect',{id,profile},'使用 Windows 已保存的配置连接“'+profile+'”？'+(connected?' 现有的 Wi-Fi 连接可能会断开。':''));
    const networkRows=networks.filter(n=>!n.active).map(n=>{
      const known=profiles.includes(n.profile);
      return `<div class="setRow net-network"><span>${icon('wifi',16)}<bdi>${esc(n.ssid||'隐藏的网络')}</bdi></span>
        <span>${n.secure?icon('lock',13):''}${Number(n.signal)}%
        ${known&&n.available?choose(n.profile):`<small>${known?'不可用':'未保存'}</small>`}</span></div>`;
    }).join('');
    const saved=profiles.filter(name=>name!==connectedItem?.profile).map(name=>
      `<div class="setRow"><bdi>${esc(name)}</bdi>${choose(name)}</div>`).join('');
    return `<div class="setRow"><span><bdi>${esc(activeName)}</bdi>
      <small>${status(connected,'已连接','未连接')}${connectedItem?' · '+Number(connectedItem.signal)+'%':''}</small></span>
      ${connected?action('断开连接','disconnect',{id},'断开与“'+activeName+'”的 Wi-Fi 连接？'):''}</div>
      ${adapter.error?note(adapter.error):''}
      ${networkRows?`<details class="net-details" data-section="wifi-${id}" open><summary>附近的网络</summary>${networkRows}</details>`:''}
      ${saved?`<details class="net-details" data-section="saved-${id}"><summary>已保存的网络（${profiles.length-(profiles.includes(connectedItem?.profile)?1:0)}）</summary>${saved}</details>`:''}`;
  }
  function adapters(){
    if(!state.adapters)return unavailable('adapters');
    const up=state.adapters.find(a=>a.up);
    return state.adapters.map((a,i)=>{
      const pairs=[
        ['接口类型',a.kind],['硬件',a.description],
        ['IP 地址',a.addresses],['默认网关',a.gateways],['DNS 服务器',a.dns],
        ['链路接收速率',a.up&&a.speed?formatSpeed(a.speed):''],['MTU',a.mtu],
      ];
      return `<details class="net-details" data-section="nic-${i}" ${a===up?'open':''}>
        <summary><bdi>${esc(a.name||a.description)}</bdi>${status(a.up,'已连接','未连接')}</summary>
        <dl>${pairs.map(([label,raw])=>{
          const values=Array.isArray(raw)?raw:raw?[raw]:[];
          return `<dt>${label}</dt><dd>${values.map(esc).join('<br>')||'—'}</dd>`;
        }).join('')}</dl></details>`;
    }).join('')||note('没有可显示的网络接口');
  }
  function bluetooth(){
    if(!state.bluetooth)return unavailable('bluetooth');
    return state.bluetooth.map(item=>`<div class="setRow"><bdi>${esc(item.name||'蓝牙设备')}</bdi>
      <small>${item.connected===true?'已连接':item.connected===false?'已配对 · 未连接':'已配对'}</small></div>`).join('')||note('未找到已配对的设备');
  }
  function render(){
    const expanded=new Map($$('details',panel).map(el=>[el.dataset.section,el.open]));
    commands=[];
    const wifi=state.wifi?state.wifi.map(wifiDetails).join('')||note('未检测到 WLAN 适配器'):unavailable('wifi');
    const loading=fields.some(k=>!state[k]&&!errors[k]);
    panel.innerHTML=`<div class="net-top"><span role="status">${esc(message||(loading?'正在读取网络状态…':'本机网络状态'))}</span>
      <button type="button" data-refresh ${busy?'disabled':''}>${icon('refresh',14)} 刷新</button></div>
      ${title('wifi','Wi-Fi')}${group(radios('wifi')+wifi)}
      <p>可以直接切换 Windows 已保存的网络。新网络需先在 Windows 中完成连接。</p>
      ${title('bluetooth','蓝牙')}${group(radios('bluetooth')+bluetooth())}
      ${errors.radios?`<p>无线设备开关不可用。${esc(errors.radios)}</p>`:''}
      ${title('globe','网络接口')}${group(adapters())}
      <div class="net-confirm" hidden><div role="dialog" aria-modal="true"><strong></strong><footer>
        <button type="button" data-cancel>取消</button><button type="button" data-apply>确认</button>
      </footer></div></div>`;
    for(const el of $$('details',panel))if(expanded.has(el.dataset.section))el.open=expanded.get(el.dataset.section);
    const sheet=$('.net-confirm',panel);
    if(confirm){
      $('strong',sheet).textContent=confirm.prompt;
      sheet.hidden=false;$('[data-cancel]',sheet).focus({preventScroll:true});
    }
  }
  async function load(){
    const version=++ticket;
    await Promise.all(fields.map(async key=>{
      try{
        const items=await rpc('network.'+key);
        if(version!==ticket)return;
        state[key]=items;delete errors[key];
      }catch(error){
        if(version!==ticket)return;
        delete state[key];errors[key]=String(error.message||error);
      }
      if(panel.isConnected&&!confirm)render();
    }));
  }
  async function apply(cmd){
    if(busy||!cmd)return;
    ++ticket;busy=true;confirm=null;message='正在应用更改…';render();
    try{
      await rpc('network.'+cmd.method,cmd.data);
      const connecting=cmd.method==='connect';
      message=connecting?'正在等待 Wi-Fi 连接…':'正在更新状态…';render();
      let complete=false;
      for(const wait of connecting?[1200,2200,4000]:[850,1800]){
        await new Promise(resolve=>setTimeout(resolve,wait));
        if(!panel.isConnected)return;
        await load();
        const nic=state.wifi?.find(n=>n.id===cmd.data.id);
        complete=cmd.method==='setRadio'?
          state.radios?.some(r=>r.name===cmd.data.name&&r.kind===cmd.data.kind&&r.enabled===cmd.data.enabled):
          connecting?nic?.networks.some(n=>n.active&&n.profile===cmd.data.profile):nic&&!nic.connected;
        if(complete)break;
      }
      message=complete?'已更新':'请求已提交，尚未确认状态。请稍后刷新。';
    }catch(error){message=String(error.message||error);toast(error);}
    finally{busy=false;if(panel.isConnected)render();}
  }
  panel.addEventListener('click',e=>{
    const button=e.target.closest('button');
    if(!button||busy)return;
    const d=button.dataset;
    if(confirm){
      if('apply' in d)apply(confirm);
      else if('cancel' in d){confirm=null;render();}
      return;
    }
    if('refresh' in d){message='';load();return;}
    if('net' in d){confirm=commands[Number(d.net)];render();}
  });
  panel.addEventListener('keydown',e=>{
    if(confirm&&e.key==='Escape'){e.stopPropagation();confirm=null;render();}
  });
  render();load();
}
