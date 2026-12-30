'use strict';
// The native host clips one shared WebView around the visible portions of
// individual windows. Keep all measurements in viewport CSS pixels.
const WindowLayers=(()=>{
  const enabled=()=>hostConfig.layers===true&&desktopReady;
  let queued=false,frame=0,previous='',raisePane=null,retiring='',showDesktop=false,resized=false;
  let search=null,sizes;

  function bounds(node){
    const style=getComputedStyle(node);
    if(style.display==='none'||style.visibility!=='visible')return null;
    const {x,y,width:w,height:h}=node.getBoundingClientRect();
    if(w<=0||h<=0||x>=innerWidth||y>=innerHeight||x+w<=0||y+h<=0)return null;
    const scale=Math.min(w/(node.offsetWidth||w),h/(node.offsetHeight||h));
    return {x,y,w,h,radius:(parseFloat(style.borderTopLeftRadius)||0)*scale};
  }

  function paneBounds(root){
    // A closing window has left panes, and a minimizing one already has
    // hidden=true. Either may still be visible on the shared motion canvas.
    if(flights.has(root)){
      const polygon=WindowMotion.outline?.(root);
      if(polygon){
        if(polygon.length<3)return null;
        let x=Infinity,y=Infinity,right=-Infinity,bottom=-Infinity;
        for(const [px,py] of polygon){
          x=Math.min(x,px);y=Math.min(y,py);
          right=Math.max(right,px);bottom=Math.max(bottom,py);
        }
        return {x,y,w:right-x,h:bottom-y,radius:0,polygon};
      }
    }else if(root.hidden)return null;
    // Pending WebGL uploads have no visible pixels yet. Using the final
    // layout rectangle here would uncover wallpaper around the moving image.
    if(root.classList.contains('motion-hidden'))return null;
    return bounds(root);
  }

  function sync(){
    if(!enabled()||queued)return;
    queued=true;
    // Flush after the current event or drag paint, including any synchronous
    // changes from Spaces, Stage Manager and positioning a popup.
    queueMicrotask(flush);
  }
  function flush(){
    queued=false;
    if(!enabled())return;
    const roots=new Set([...panes.values(),...flights.keys()]);
    const box=!overlay.hidden&&overlay.className==='search'?overlay.firstElementChild:null;
    if(box!==search){
      if(search)sizes.unobserve(search);
      search=box;
      if(search)sizes.observe(search);
    }
    const state={panes:[],alive:[...panes.keys()],overlays:[],cover:!overlay.hidden&&!search};
    let animating=flights.size>0;
    for(const root of [...roots].sort((a,b)=>a.style.zIndex-b.style.zIndex)){
      const rect=paneBounds(root);
      if(!rect)continue;
      state.panes.push({id:root.dataset.app,...rect});
      // Stage Manager also animates panes outside the normal flight list.
      animating ||= root.getAnimations().some(a=>a.playState==='running');
    }
    // Shell surfaces are direct children of body. Do not scan the contents
    // of every open application or accidentally include a thumbnail clone.
    for(const node of [...document.body.children,search]){
      if(!node||node.hidden)continue;
      if(node!==search&&!node.matches('dialog[open]')&&!node.matches('#popup,#toast,#nc-banner,#appSwitch,#dockZone,#dockTip,.nm-stage'))continue;
      const rect=bounds(node);
      if(!rect)continue;
      state.overlays.push(rect);
      animating ||= node.getAnimations().some(a=>a.playState==='running');
    }
    if(animating&&!frame)frame=requestAnimationFrame(()=>{frame=0;sync();});

    // A raise or a desktop peek is a one-shot action even if every rectangle
    // is unchanged. Geometry updates must never replay either one.
    const signature=JSON.stringify([0,'layers',state]);
    if(raisePane&&!raisePane.hidden&&panes.get(raisePane.dataset.app)===raisePane){
      state.raise=raisePane.dataset.app;
    }
    if(showDesktop)state.peek=true;
    if(retiring)state.retire=retiring;
    if(resized)state.resize=true;
    raisePane=null;showDesktop=false;retiring='';resized=false;
    const action=state.raise||state.peek||state.retire||state.resize;
    if(!action&&signature===previous)return;
    window.ipc.postMessage(action?JSON.stringify([0,'layers',state]):signature);
    previous=signature;
  }
  function settled(){
    // Force a clean final rectangle after an interrupted animation. Its
    // last polygon may be the only part of this window visible to Windows.
    previous='';
    sync();
  }
  function raise(root){
    if(!enabled())return;
    raisePane=root;showDesktop=false;
    sync();
  }
  function peek(){
    if(!enabled())return;
    raisePane=null;showDesktop=true;
    sync();
  }
  function retire(root){
    if(!enabled()||root.hidden||root!==topPane)return;
    retiring=root.dataset.app;
    sync();
  }
  // Clicks in a native browser child do not bubble through the shell DOM.
  function activateBrowser(){
    if(!enabled())return;
    const root=panes.get('safari');
    if(root&&!root.hidden&&root===(topPane||lastVisible())&&overlay.hidden&&popup.hidden&&
       !currentDrag&&!flights.size&&!$('dialog[open]')&&bounds(root))activate(root);
  }
  function start(){
    if(!enabled())return;
    // Observe only shell surfaces. Edits, clocks and page content inside
    // applications need no layout messages.
    let modal=!!$('dialog[open]');
    const changed=()=>{
      const next=!!$('dialog[open]');
      if(next!==modal){modal=next;syncWeb();}
      sync();
    };
    const monitor=new MutationObserver(changed);
    monitor.observe(document.body,{childList:true,attributes:true,attributeFilter:['class']});
    document.addEventListener('toggle',e=>{if(e.target.tagName==='DIALOG')changed();},true);
    window.addEventListener('resize',()=>{resized=true;sync();});
    sizes=new ResizeObserver(sync);
    for(const node of [popup,$('#toast'),$('#dockZone')]){
      sizes.observe(node);
      monitor.observe(node,{attributes:true,attributeFilter:['hidden','class','style']});
    }
    if(topPane)raise(topPane);
    else sync();
  }
  return {start,sync,settled,raise,peek,retire,activateBrowser};
})();
