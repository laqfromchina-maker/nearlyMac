'use strict';
// The event hook is only a wake-up hint. Compare validated window identities so
// a focus change, icon refresh or title update never restarts the animation.
const NativeMotion=(()=>{
  let initialized=false,previous=new Map(),initialDelay=0,followUp=0,restore=null,playing=null;
  const suppressed=new Map(),launches=new Map(),awaitingFocus=new Map();
  const enabled=()=>!!hostConfig.edges&&prefs.shellBars&&prefs.windowsMotion!==false
    &&!reducedMotion();
  const anchorFor=(win,anchor)=>anchor||dockAnchor(win.group)||dockAnchor('launchpad');
  function stop(){
    restore=null;
    playing?.(false);
    suppressed.clear();launches.clear();awaitingFocus.clear();
    if(hostConfig.edges)rpc('stopMotion').catch(()=>{});
  }
  function play(win,open,anchor=null,before=false){
    if(!enabled()||win.primary===false)return Promise.resolve(false);
    const target=anchorFor(win,anchor);
    if(!target)return Promise.resolve(false);
    // The real window must be usable even if DWM never answers. An older
    // timer or a late reply must not cancel the next window's animation.
    playing?.(false);
    return new Promise(resolve=>{
      const finish=shown=>{
        if(playing!==finish)return;
        clearTimeout(timer);
        playing=null;
        resolve(shown);
      };
      const timer=setTimeout(()=>{
        if(playing!==finish)return;
        rpc('stopMotion').catch(()=>{});
        finish(false);
      },600);
      playing=finish;
      rpc('windowMotion',{id:win.id,open,anchor:target,before}).then(finish,()=>finish(false));
    });
  }
  function interrupt(){
    if(restore||playing)stop();
  }
  function suppress(win,open){
    suppressed.set(win.id,{open,until:performance.now()+1500});
  }
  function launch(id,anchor){
    if(enabled())launches.set(id,{anchor,until:performance.now()+8500});
  }
  function observed(list){
    const was=previous,now=performance.now();
    previous=new Map(list.map(w=>[w.id,w.minimized]));
    for(const dict of [suppressed,launches,awaitingFocus]){
      for(const [id,item] of dict)if(item.until<now)dict.delete(id);
    }
    for(const id of awaitingFocus.keys())if(!previous.has(id))awaitingFocus.delete(id);
    if(!initialized){initialized=true;return;}
    if(!enabled())return;
    const changes=list.filter(w=>{
      const known=was.has(w.id);
      if(known&&was.get(w.id)===w.minimized){
        // A newly created window may be listed just before it gains focus.
        // Leave older app switches alone, including Alt+Tab.
        if(!awaitingFocus.has(w.id)||!w.focus||w.minimized)return false;
      }
      if(!known&&w.minimized)return false;
      if(!known&&!w.focus&&!launches.has(w.group)){
        if(w.primary!==false)awaitingFocus.set(w.id,{until:now+460});
        return false;
      }
      awaitingFocus.delete(w.id);
      const done=suppressed.get(w.id);
      suppressed.delete(w.id);
      return w.primary!==false && !(done&&done.open===!w.minimized);
    });
    // Avoid a storm of windows as a user switches Spaces or presses Win+D.
    const win=changes.find(w=>w.focus&&!w.minimized)||changes.find(w=>launches.has(w.group))||
      (changes.length===1?changes[0]:null);
    if(!win)return;
    if(restore){
      // Do not take focus back from an app selected during a slow restore.
      if(win.focus&&!win.minimized)stop();
      else return;
    }
    const recent=launches.get(win.group);
    launches.delete(win.group);
    play(win,!win.minimized,recent?.anchor);
  }
  async function toggle(win,anchor,foreground){
    const ticket={win};
    if(restore){
      const same=restore.win.id===win.id;
      stop();
      if(same)return;
    }
    if(enabled()&&win.primary!==false){
      if(foreground===win.id){
        suppress(win,false);
        play(win,false,anchor);
      }else if(win.minimized){
        restore=ticket;
        await play(win,true,anchor,true);
        if(restore!==ticket)return;
        restore=null;
        suppress(win,true);
        return rpc('focus',{id:win.id});
      }
    }
    return rpc('toggleWindow',{id:win.id});
  }
  function changed(){
    if(!desktopReady||currentDrag)return;
    // Coalesce the foreground, minimize-start and minimize-end events. The
    // second scan catches native windows which finish changing state later.
    if(!initialDelay)initialDelay=setTimeout(()=>{initialDelay=0;scanWindows();},20);
    clearTimeout(followUp);
    followUp=setTimeout(scanWindows,205);
  }
  return {toggle,observed,launch,stop,interrupt,changed};
})();
window.windowChanged=NativeMotion.changed;
