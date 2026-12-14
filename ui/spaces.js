// nearlyMac workspaces are presentation state only. Persist their names, never HWNDs.
// Only a window explicitly assigned by its user may be minimized by this module.
(() => {
  'use strict';
  const stored=read('luma-workspaces',{});
  const desktops=(Array.isArray(stored.names)?stored.names:[]).filter(n=>typeof n==='string'&&n.trim())
    .map(name=>({name:name.slice(0,32)}));
  if(!desktops.length)desktops.push({name:'桌面 1'});
  let current=desktops[stored.selected]||desktops[0];
  const local=new Map(),placed=new Map(),held=new Set();
  let actions=Promise.resolve(),exiting=false,nextIcon=0;
  const keyOf=item=>'task:'+item.id;
  const externalKey=id=>id.slice(5);
  const externalApp=id=>id.startsWith('task:');
  const owner=id=>externalApp(id)?placed.get(id):local.get(id)?.desktop;
  function persist(){
    save('luma-workspaces',{names:desktops.map(d=>d.name),selected:desktops.indexOf(current)});
  }
  function spacesIcon(){
    const id='spaceicon'+(++nextIcon);
    return `<svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true">
      <defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="#385580"/><stop offset="1" stop-color="#111d38"/></linearGradient></defs>
      <rect x="3" y="3" width="94" height="94" rx="23" fill="url(#${id})"/>
      <g stroke="white" stroke-width="1.7">
      <rect x="15" y="24" width="34" height="25" rx="3" fill="#fd7297"/>
      <rect x="53" y="22" width="31" height="31" rx="3" fill="#ed9849"/>
      <rect x="19" y="53" width="26" height="23" rx="3" fill="#43cd96"/>
      <rect x="49" y="57" width="36" height="21" rx="3" fill="#49aafe"/></g></svg>`;
  }
  function assignSpace(root){
    const id=root.dataset.app;
    if(local.get(id)?.root!==root)local.set(id,{root,desktop:current,minimized:root.hidden});
  }
  function unassignSpace(root){
    const id=root.dataset.app;
    if(local.get(id)?.root===root)local.delete(id);
  }

  // Serialise transitions and recheck ownership against the newest workspace.
  // This also catches an in-flight minimize during a quick switch followed by exit.
  function syncExternal(){
    if(!placed.size&&!held.size)return actions;
    actions=actions.then(async()=>{
      if(exiting)return;
      await scanWindows();
      const alive=new Map(running.map(win=>[keyOf(win),win]));
      const errors=[];
      for(const id of new Set([...placed.keys(),...held])){
        if(exiting)return;
        const win=alive.get(id);
        if(!win){placed.delete(id);held.delete(id);continue;}
        const hide=placed.has(id)&&placed.get(id)!==current;
        try{
          if(hide&&win.minimized===false&&!held.has(id)){
            const changed=await rpc('minimizeWindow',{id:externalKey(id)});
            if(changed!==false)held.add(id);
          }else if(!hide&&held.has(id)){
            await rpc('restoreWindow',{id:externalKey(id)});
            held.delete(id);
          }
        }catch(err){errors.push(err);}
      }
      if(errors.length)toast(errors[0]);
    }).catch(toast);
    return actions;
  }
  async function restoreSpaces(){
    exiting=true;
    try{
      await actions;
      await Promise.all([...held].map(async id=>{
        try{
          await rpc('restoreWindow',{id:externalKey(id)});
          held.delete(id);
        }catch(err){toast(err);}
      }));
    }finally{exiting=false;}
  }
  function showDesktop(target){
    if(!target||target===current)return;
    for(const entry of local.values()){
      if(entry.desktop===current){
        entry.minimized=entry.root.hidden;
        entry.root.hidden=true;
      }
      if(entry.desktop===target)entry.root.hidden=entry.minimized;
    }
    current=target;
    activate(lastVisible(),null,{raise:false});renderDock();fit();
    persist();syncExternal();
  }
  function revealSpace(id){
    const target=owner(id);
    if(target&&target!==current)showDesktop(target);
  }
  function createDesktop(){
    let i=desktops.length+1;
    while(desktops.some(d=>d.name==='桌面 '+i))i++;
    const d={name:'桌面 '+i};
    desktops.push(d);persist();return d;
  }
  function removeDesktop(source){
    if(desktops.length<=1)return;
    const i=desktops.indexOf(source);
    if(i<0)return;
    const target=desktops[i-1]||desktops[i+1];
    if(current===source)showDesktop(target);
    for(const entry of local.values()){
      if(entry.desktop!==source)continue;
      entry.desktop=target;
      if(current===target)entry.root.hidden=entry.minimized;
    }
    for(const [id,d] of placed)if(d===source)placed.set(id,target);
    desktops.splice(i,1);
    persist();activate(lastVisible(),null,{raise:false});renderDock();fit();syncExternal();
  }
  function relocate(id,target){
    if(owner(id)===target)return;
    if(externalApp(id)){
      if(target)placed.set(id,target);else placed.delete(id);
      syncExternal();
    }else{
      const entry=local.get(id);
      if(!entry||!target)return;
      if(entry.desktop===current)entry.minimized=entry.root.hidden;
      entry.desktop=target;
      entry.root.hidden=target!==current||entry.minimized;
      if(topPane===entry.root&&entry.root.hidden)activate(lastVisible(),null,{raise:false});
      renderDock();fit();
    }
  }

  // Use inert copies of local UI only. Never duplicate a media player, a remote
  // document or an executable node. The WebView2 child stays out of the preview.
  function preview(root,frame){
    if(!root || root.dataset.app==='passwords'||root.querySelector('[data-no-preview],audio,video,iframe,canvas,embed,object,script,input[type=password]'))return;
    if(root.getElementsByTagName('*').length>1800)return;
    const w=parseFloat(root.style.width),h=parseFloat(root.style.height);
    if(!w||!h||!frame.clientWidth||!frame.clientHeight)return;
    const clone=root.cloneNode(true);
    clone.inert=true;clone.hidden=false;clone.className='sp-copy';
    clone.removeAttribute('id');clone.removeAttribute('tabindex');
    clone.removeAttribute('data-app');
    clone.style.cssText='width:'+w+'px;height:'+h+'px;transform:translate(-50%,-50%) scale('+
      Math.min(frame.clientWidth/w,frame.clientHeight/h)+')';
    for(const node of clone.querySelectorAll('[id]'))node.removeAttribute('id');
    for(const node of clone.querySelectorAll('[autofocus]'))node.removeAttribute('autofocus');
    for(const node of clone.querySelectorAll('.grip, input[type=file]'))node.remove();
    frame.replaceChildren(clone);
    frame.classList.add('sp-real');
  }
  async function showSpaces(){
    for(const root of panes.values())assignSpace(root);
    newOverlay('spaces',`<section class="sp-panel" tabindex="-1" aria-label="调度中心">
      <header><b>${icon('layers',20)}调度中心</b><button data-done>完成</button></header>
      <div class="sp-strip"></div>
      <div class="sp-heading"><b></b><small>将窗口拖至上方桌面，或点按窗口打开</small></div>
      <div class="sp-gallery"></div>
      <footer>只有分配到指定桌面的 Windows 窗口会随桌面切换。拖到“所有桌面”可解除分配。</footer>
    </section>`);
    const panel=$('.sp-panel',overlay),strip=$('.sp-strip',panel),gallery=$('.sp-gallery',panel);
    let list=[],drag=null,editing=null;
    const mini=(desktop)=>{
      const ids=[...local].filter(([,v])=>v.desktop===desktop).map(([id])=>id)
        .concat(running.map(keyOf).filter(id=>placed.get(id)===desktop));
      return `<span class="sp-mini">${ids.slice(0,6).map((id,i)=>{
        const root=local.get(id)?.root;
        const left=root?Math.max(1,Math.min(70,parseFloat(root.style.left)/innerWidth*100)):10+i*7;
        const top=root?Math.max(4,Math.min(60,parseFloat(root.style.top)/innerHeight*100)):12+i*7;
        const width=root?Math.max(24,Math.min(97-left,parseFloat(root.style.width)/innerWidth*100)):43;
        return `<i style="left:${left}%;top:${top}%;width:${width}%">${art(id)}</i>`;
      }).join('')}</span>`;
    };
    function render(scrollTo=current){
      if(!panel.isConnected||drag||editing)return;
      const offset=strip.scrollLeft;
      const wall=getComputedStyle($('#wall')).backgroundImage;
      strip.style.setProperty('--sp-wall',wall==='none'?'var(--coast)':wall);
      strip.innerHTML=desktops.map((d,i)=>`<div class="sp-desk" data-space="${i}">
        <button data-switch="${i}" aria-pressed="${d===current}" title="切换到${esc(d.name)}">${mini(d)}</button>
        <button data-name="${i}" title="重命名桌面">${esc(d.name)} ${icon('edit',12)}</button>
        ${desktops.length>1?`<button data-remove="${i}" title="合并到${esc(desktops[i-1]?.name||desktops[i+1].name)}">${icon('x',15)}</button>`:''}
        </div>`).join('')+`<button data-add data-space="add">${icon('plus',29)}新建桌面</button>
        <div class="sp-global" data-space="all">${icon('layers',22)}所有桌面</div>`;
      strip.scrollLeft=offset;
      if(scrollTo)strip.querySelector('[data-switch="'+desktops.indexOf(scrollTo)+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'});
      $('.sp-heading b',panel).textContent=current.name;
      list=[...local].filter(([,v])=>v.desktop===current)
        .map(([id,v])=>({id,title:names[id]||id,root:v.root,small:v.root.hidden}))
        .concat(running.filter(win=>!placed.has(keyOf(win))||placed.get(keyOf(win))===current)
          .map(win=>({id:keyOf(win),title:win.name||win.appName,small:win.minimized&&!held.has(keyOf(win))})));
      gallery.innerHTML=list.map((entry,i)=>{
        const {id,title,small}=entry;
        return `<div class="sp-card" data-card="${i}">
          <div class="sp-preview" tabindex="0" role="button" aria-label="${esc(title)}">
            <div class="sp-window"><i></i><div>${art(id)}</div></div>
          </div>
          <div class="sp-title"><i>${art(id)}</i><b title="${esc(title)}">${esc(title)}</b></div>
          <label>${small?'已最小化 · ':''}${externalApp(id)?'Windows':'nearlyMac'}
            <select title="移至桌面" aria-label="移到其他桌面">
            ${externalApp(id)?'<option value="all">所有桌面</option>':''}
            ${desktops.map((d,j)=>`<option value="${j}" ${d===owner(id)?'selected':''}>${esc(d.name)}</option>`).join('')}
            <option value="add">新建桌面…</option></select>
          </label>
        </div>`;
      }).join('')||`<div class="sp-empty">${icon('window',48)}这个桌面没有打开的窗口</div>`;
      $$('.sp-preview',gallery).forEach((frame,i)=>preview(list[i].root,frame));
    }
    function rename(index,button){
      const desktop=desktops[index];
      const input=document.createElement('input');
      input.value=desktop.name;input.maxLength=32;input.setAttribute('aria-label','桌面名称');
      editing=input;
      button.replaceWith(input);input.focus();input.select();
      input.addEventListener('keydown',e=>{
        if(e.isComposing)return;
        if(e.key==='Escape'){e.stopPropagation();input.value=desktop.name;input.blur();}
        else if(e.key==='Enter')input.blur();
      });
      input.addEventListener('blur',()=>{
        if(input.value.trim())desktop.name=input.value.trim();
        persist();editing=null;button.textContent=desktop.name;input.replaceWith(button);
        // Keep the pointer target alive until the click following blur has fired.
        setTimeout(()=>render(null),140);
      },{once:true});
    }
    function move(id,to){
      if(!to||(!externalApp(id)&&to==='all'))return;
      const desktop=to==='all'?undefined:to==='add'?createDesktop():desktops[Number(to)];
      if(!desktop&&to!=='all')return;
      relocate(id,desktop);render(desktop||current);
    }
    panel.addEventListener('click',e=>{
      const b=e.target.closest('button');
      if(!b||b.closest('.sp-copy'))return;
      const d=b.dataset;
      if('done' in d)closeOverlay();
      if('add' in d){const desktop=createDesktop();showDesktop(desktop);render(desktop);}
      if('remove' in d){removeDesktop(desktops[Number(d.remove)]);render();}
      if('name' in d)rename(Number(d.name),b);
      if('switch' in d){showDesktop(desktops[Number(d.switch)]);closeOverlay();}
    });
    const getId=node=>list[Number(node.closest('[data-card]')?.dataset.card)]?.id;
    gallery.addEventListener('change',e=>{
      if(e.target.matches('select'))move(getId(e.target),e.target.value);
    });
    panel.addEventListener('keydown',e=>{
      if(e.isComposing||e.target.matches('input,select'))return;
      if((e.key==='Enter'||e.key===' ')&&e.target.matches('.sp-preview')){e.preventDefault();openApp(getId(e.target));}
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
        e.preventDefault();
        const index=desktops.indexOf(current)+(e.key==='ArrowLeft'?-1:1);
        if(desktops[index]){showDesktop(desktops[index]);render();}
      }
    });
    gallery.addEventListener('pointerdown',e=>{
      if(e.button!==0||drag||!e.isPrimary||e.target.closest('label,select'))return;
      const id=getId(e.target);if(!id)return;
      drag={id,pointerId:e.pointerId,x:e.clientX,y:e.clientY};
      gallery.setPointerCapture(e.pointerId);
      e.preventDefault();
    });
    gallery.addEventListener('pointermove',e=>{
      if(e.pointerId!==drag?.pointerId)return;
      if(!drag.ghost){
        if(Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<6)return;
        const ghost=document.createElement('div');ghost.className='sp-ghost';
        ghost.innerHTML=art(drag.id);panel.append(ghost);drag.ghost=ghost;
      }
      drag.ghost.style.transform='translate('+(e.clientX-29)+'px,'+(e.clientY-29)+'px)';
      const box=strip.getBoundingClientRect();
      if(e.clientY<box.bottom){
        if(e.clientX<box.left+45)strip.scrollLeft-=25;
        if(e.clientX>box.right-45)strip.scrollLeft+=25;
      }
      const hit=document.elementFromPoint(e.clientX,e.clientY)?.closest('[data-space]');
      drag.target?.classList.remove('sp-target');
      drag.target=hit?.dataset.space==='all'&&!externalApp(drag.id)?null:hit;
      drag.target?.classList.add('sp-target');
    });
    function finish(e){
      if(e.pointerId!==drag?.pointerId)return;
      const {id,ghost,target}=drag;drag=null;
      ghost?.remove();target?.classList.remove('sp-target');
      if(gallery.hasPointerCapture(e.pointerId))gallery.releasePointerCapture(e.pointerId);
      if(e.type!=='pointerup')return;
      if(ghost)move(id,target?.dataset.space);
      else openApp(id);
    }
    for(const event of ['pointerup','pointercancel','lostpointercapture'])gallery.addEventListener(event,finish);
    render();panel.focus();
    try{await scanWindows();render(null);}catch(err){toast(err);}
  }
  const onCurrentSpace=id=>!owner(id)||owner(id)===current;
  Object.assign(globalThis,{showSpaces,revealSpace,assignSpace,unassignSpace,restoreSpaces,spacesIcon,onCurrentSpace});
})();
