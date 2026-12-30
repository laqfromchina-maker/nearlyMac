'use strict';
// Each flight has one immutable path in screen coordinates. The mesh models
// the channel, NOT the sheet. We advect its texture coordinates through it.
// The short entry ramp joins the initially rectangular window to the walls.
// Once joined, every fragment at a given elevation keeps the very same x.
const WindowMotion = (() => {
  const count=224;
  const vertex=`#version 300 es
    precision highp float;
    uniform vec4 rect;
    uniform vec4 view;
    uniform vec4 path;   // tip x, tip y, throat width, start of the bend
    uniform float p;     // 0 = open, 1 = in the Dock
    out vec3 sampleAt;
    out float opacity;
    float ease(float t){return t*t*t*(t*(t*6.0-15.0)+10.0);}
    float travel(float q,float compression){
      return q+compression*smoothstep(path.w+.14,1.,q);
    }
    void main(){
      float i=float(gl_VertexID >> 1)/${count}.;
      float u=float(gl_VertexID & 1);
      float depth=path.y-rect.y;
      float lead=p*p*(2.0-p);
      float join=smoothstep(.0,.285,p);
      // The top wide section and the narrow tail are actually straight.
      // A C2-continuous sigmoid connects them with zero slope at both ends.
      float extra=max(rect.w-depth,0.)*(1.-join);
      float height=depth+extra;
      float s=i*height/depth;
      float z=clamp((s-path.w)/(.868-path.w),0.,1.);
      float bend=join*ease(z);
      float left=mix(rect.x,path.x-.5*path.z,bend);
      float width=mix(rect.z,path.z,bend);
      // Cover both sides of the outermost pixel for analytic antialiasing.
      float x=left+width*u+(u-.5)*4.;
      float y=rect.y+i*height;
      float compression=.09*smoothstep(.12,.45,p);
      float row=(travel(s,compression)-travel(lead,compression))*depth/rect.w;
      sampleAt=vec3(x-left,width,row);
      opacity=1.-smoothstep(.955,1.,p);
      gl_Position=vec4((vec2(x,y)-view.xy)/view.zw*vec2(2.,-2.)+vec2(-1.,1.),0.,1.);
    }`;
  const fragment=`#version 300 es
    precision highp float;
    uniform sampler2D pane;
    in vec3 sampleAt;
    in float opacity;
    out vec4 color;
    void main(){
      // Interpolate the edges, then divide here. Directly interpolating u
      // across the two triangles of a narrow band kinks vertical strokes.
      vec2 uv=vec2(sampleAt.x/sampleAt.y,sampleAt.z);
      vec2 inset=min(uv,vec2(1.)-uv);
      vec2 edge=clamp(inset/max(fwidth(uv),vec2(.00001))+.5,0.,1.);
      color=texture(pane,clamp(uv,0.,1.))*(opacity*edge.x*edge.y);
    }`;
  let canvas,gl,program,uniforms,limit,raf=0,off=false,cleanup=0;
  let bounds=null;
  const active=new Set();
  function compile(kind,source){
    const sh=gl.createShader(kind);
    gl.shaderSource(sh,source);gl.compileShader(sh);
    gl.attachShader(program,sh);gl.deleteShader(sh);
  }
  function init() {
    if(off)return false;
    if(gl)return !gl.isContextLost();
    try{
      const host=document.getElementById('windows');
      if(!host)return false;
      canvas=document.createElement('canvas');
      canvas.setAttribute('content','drawable');
      canvas.setAttribute('aria-hidden','true');
      canvas.className='motion-canvas';
      canvas.width=canvas.height=2;
      if(typeof canvas.requestPaint!=='function'||typeof canvas.getElementImageDefaultSize!=='function')
        throw Error('DOM texture source unavailable');
      const ctx=canvas.getContext('webgl2',{alpha:true,antialias:false,premultipliedAlpha:true,depth:false,stencil:false,desynchronized:false});
      if(!ctx?.texElementSubImage2D)throw Error('WebGL DOM textures unavailable');
      gl=ctx;
      program=gl.createProgram();
      compile(gl.VERTEX_SHADER,vertex);
      compile(gl.FRAGMENT_SHADER,fragment);
      gl.linkProgram(program);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
      gl.useProgram(program);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE,gl.ONE_MINUS_SRC_ALPHA);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
      limit=Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE),gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
      uniforms=Object.fromEntries(['rect','view','path','p'].map(k=>[k,gl.getUniformLocation(program,k)]));
      canvas.style.cssText='pointer-events:none;position:absolute;display:none;transform:none;z-index:2147483640;';
      canvas.addEventListener('webglcontextlost',event=>{
        event.preventDefault();
        for(const a of [...active])end(a,true);
      });
      canvas.addEventListener('webglcontextrestored',()=>{
        canvas.remove();gl=canvas=program=null;bounds=null;
      });
      host.append(canvas);
      return true;
    } catch (e) {
      off=true;
      canvas?.remove();
      gl=null;
      console.info('nearlyMac motion fallback',e.message);
      return false;
    }
  }

  // Never clone a credential surface or make the clone interactive. This is
  // a transient local texture, not a screenshot of other windows or the screen.
  function copy(root,width,height) {
    if(root.dataset.app==='passwords'||root.querySelector('input[type=password],[data-no-preview]'))return null;
    const clone=root.cloneNode(true);
    clone.inert=true;
    clone.hidden=false;
    clone.classList.remove('win-flight','win-depart','motion-hidden','is-dragging','is-sizing','stage-away');
    clone.classList.add('motion-copy','front');
    clone.setAttribute('drawable','');
    Object.assign(clone.style,{left:'0px',top:'0px',width:width+'px',height:height+'px',
      margin:'0',transform:'none',opacity:'1',visibility:'visible',display:'block',boxShadow:'none',animation:'none',transition:'none'});
    const scroll=[];
    const areas='textarea, [contenteditable], [class], [data-scroll]';
    const dest=clone.querySelectorAll(areas),src=root.querySelectorAll(areas);
    for(let i=0;i<Math.min(1800,src.length);i++){
      const n=src[i];
      if(n.scrollTop||n.scrollLeft)scroll.push([dest[i],n.scrollTop,n.scrollLeft]);
    }
    // A media node must not start a parallel stream or request a new device.
    for(const node of clone.querySelectorAll('script,iframe,object,embed,source,audio,video,.grip'))node.remove();
    for(const n of clone.querySelectorAll('[autofocus]'))n.removeAttribute('autofocus');
    for(const img of clone.querySelectorAll('img[src]')){
      if(!/^(?:blob:|data:|https?:\/\/(?:nearlymac|luma)(?:\.localhost)?\/|[^:/]+$)/i.test(img.getAttribute('src')))img.removeAttribute('src');
    }
    // Preserve local drawings, e.g. graph, clock and document previews.
    const drawings=root.querySelectorAll('canvas');
    clone.querySelectorAll('canvas').forEach((el,i)=>{
      try{if(el.width*el.height<=5000000)el.getContext('2d')?.drawImage(drawings[i],0,0);}catch{}
    });
    return {clone,restore:()=>{for(const [el,y,x] of scroll){el.scrollTop=y;el.scrollLeft=x;}}};
  }
  function route(r,anchor){
    const size=Math.max(22,Number(anchor?.size)||48);
    const x=Number.isFinite(anchor?.x)?anchor.x:r.left+r.width/2;
    const y=Math.max(r.top+28, Math.min(innerHeight-1,(anchor?.y??(innerHeight-10))+size*.13));
    return [x,y,Math.max(9,Math.min(27,size*.33)),Math.max(.22,Math.min(.485,r.height*.49/(y-r.top)))];
  }
  // Restrict the swapchain to the union of active windows and their targets.
  // Capping its pixel count keeps a 4K full-screen pane within a small budget.
  function measure(){
    let l=innerWidth,t=innerHeight,r=0,b=0;
    for(const a of active){
      const f=a.rect,p=a.path;
      l=Math.min(l,f.left,p[0]-p[2]);r=Math.max(r,f.left+f.width,p[0]+p[2]);
      t=Math.min(t,f.top);b=Math.max(b,f.top+f.height,p[1]);
    }
    l=Math.max(0,Math.floor(l-2));t=Math.max(0,Math.floor(t-2));
    const w=Math.min(innerWidth,Math.ceil(r+2))-l,h=Math.min(innerHeight,Math.ceil(b+2))-t;
    if(w<1||h<1)throw Error('Empty region');
    const scale=Math.min(devicePixelRatio||1,Math.sqrt(3300000/(w*h)),limit/w,limit/h);
    const width=Math.round(w*scale),height=Math.round(h*scale);
    if(canvas.width!==width)canvas.width=width;
    if(canvas.height!==height)canvas.height=height;
    Object.assign(canvas.style,{left:l+'px',top:t+'px',width:w+'px',height:h+'px',display:'block'});
    gl.viewport(0,0,width,height);
    bounds=[l,t,w,h];gl.uniform4fv(uniforms.view,bounds);
  }
  function release(a){
    clearTimeout(a.deadline);
    a.root.classList.remove('motion-hidden');
    a.clone?.remove();a.clone=null;
    if(a.capture)canvas?.removeEventListener('paint',a.capture);
    a.capture=null;
    if(a.texture&&gl&&!gl.isContextLost())gl.deleteTexture(a.texture);
    a.texture=null;
    if(!active.delete(a)||active.size)return;
    cancelAnimationFrame(raf);raf=0;
    if(canvas)canvas.style.display='none';
    bounds=null;
    clearTimeout(cleanup);
    cleanup=setTimeout(()=>{if(!active.size&&canvas)canvas.width=canvas.height=2;},2400);
  }
  function end(a,cancelled=false){
    if(a.ended)return;
    a.ended=true;
    if(a.effect){
      a.effect.onfinish=a.effect.oncancel=null;
      try{a.effect.cancel();}catch{}
    }
    release(a);
    const fn=cancelled?a.oncancel:a.onfinish;
    fn?.();
  }
  function fallback(a){
    if(a.ended||a.effect)return;
    release(a);
    const r=a.rect,x=a.path[0]-r.left-r.width/2,y=a.path[1]-r.top-r.height/2;
    const tf=(dx,dy,k)=>`translate3d(${dx+r.width*(1-k)/2}px,${dy+r.height*(1-k)/2}px,0) scale(${k})`;
    try{
      a.effect=a.root.animate([{transform:'none',opacity:1},
        {transform:tf(x*.22,y*.26,.78),offset:.36,opacity:1},
        {transform:tf(x,y,.035),opacity:0}],{duration:310,fill:'both',easing:'cubic-bezier(.44,.07,.45,.97)',direction:a.sign===1?'normal':'reverse'});
      a.effect.onfinish=()=>end(a);
      a.effect.oncancel=()=>end(a,true);
    } catch {queueMicrotask(()=>end(a,true));}
  }
  function upload(a){
    if(a.ended||!a.clone||a.effect)return;
    try{
      const {width,height}=canvas.getElementImageDefaultSize(a.clone);
      const w=Math.ceil(width),h=Math.ceil(height);
      if(!w||!h||Math.max(w,h)>limit||w*h>16500000)throw Error('Invalid texture');
      const mode=gl.TEXTURE_2D;
      a.texture=gl.createTexture();
      if(!a.texture||gl.isContextLost())throw Error('Texture unavailable');
      gl.bindTexture(mode,a.texture);
      gl.texParameteri(mode,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
      gl.texParameteri(mode,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.texParameteri(mode,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(mode,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texImage2D(mode,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
      gl.texElementSubImage2D(mode,0,0,0,a.clone);
      gl.generateMipmap(mode);
      if(gl.getError()!==gl.NO_ERROR)throw Error('Texture upload failed');
      a.clone.remove();a.clone=a.capture=null;
      clearTimeout(a.deadline);
      if(!raf)raf=requestAnimationFrame(draw);
    }catch{fallback(a);}
  }
  function draw(now){
    raf=0;
    try{
      if(!bounds||!gl||gl.isContextLost())throw Error('context lost');
      gl.clear(gl.COLOR_BUFFER_BIT);
      const complete=[];
      let again=false;
      for(const a of active){
        if(!a.texture)continue;
        const first=!a.started;
        if(first){a.started=true;a.last=now;}
        const dt=Math.max(0,now-a.last);
        a.last=now;
        a.p=Math.max(0,Math.min(1,a.p+a.sign*dt/(a.sign===1?492:439)));
        if(a.sign===1?a.p>=1:a.p<=0){complete.push(a);continue;}
        gl.uniform1f(uniforms.p,a.p);
        gl.uniform4fv(uniforms.rect,a.box);
        gl.uniform4fv(uniforms.path,a.path);
        gl.bindTexture(gl.TEXTURE_2D,a.texture);
        gl.drawArrays(gl.TRIANGLE_STRIP,0,2*(count+1));
        if(first){
          if(gl.getError()!==gl.NO_ERROR)throw Error('Motion frame failed');
          a.root.classList.add('motion-hidden');
        }
        again=true;
      }
      for(const a of complete)end(a);
      if(typeof WindowLayers!=='undefined')WindowLayers.sync();
      if(again&&active.size&&!raf)raf=requestAnimationFrame(draw);
    }catch{for(const a of [...active])end(a,true);}
  }
  function start(root,opening,anchor) {
    const rect=root.getBoundingClientRect();
    const a={root,rect,path:route(rect,anchor),box:[rect.left,rect.top,rect.width,rect.height],
      p:opening?1:0,sign:opening?-1:1,started:false,ended:false,
      reverse(){
        if(a.ended)return;
        a.sign=-a.sign;
        if(a.effect)a.effect.reverse();
        else if(!a.started)queueMicrotask(()=>{
          if(!a.started&&(a.sign===1&&a.p===1||a.sign===-1&&a.p===0))end(a);
        });
      },
      cancel(){end(a,true);}
    };
    if(!init()||active.size>=4){fallback(a);return a;}
    try{
      const source=copy(root,rect.width,rect.height);
      if(!source){fallback(a);return a;}
      clearTimeout(cleanup);
      a.clone=source.clone;
      active.add(a);measure();
      if(opening)root.classList.add('motion-hidden');
      a.capture=()=>upload(a);
      canvas.addEventListener('paint',a.capture,{once:true});
      canvas.append(a.clone);
      source.restore();
      canvas.requestPaint();
      a.deadline=setTimeout(()=>fallback(a),220);
    }catch{fallback(a);}
    return a;
  }
  // Trace only the visible texture rows of the shader above. A rectangular
  // clip around the whole canvas would cover unrelated Windows windows.
  function outline(root){
    for(const a of active){
      if(a.root!==root||!a.started)continue;
      const {p,rect:r,path:[tx,ty,throat,start]}=a;
      if(p>=.997)return [];
      const smooth=(low,high,t)=>{
        t=Math.max(0,Math.min(1,(t-low)/(high-low)));
        return t*t*(3-2*t);
      };
      const depth=ty-r.top, join=smooth(0,.285,p), lead=p*p*(2-p);
      const travel=t=>t+.09*smooth(.12,.45,p)*smooth(start+.14,1,t);
      const last=1+Math.max(0,r.height-depth)*(1-join)/depth;
      const endRow=travel(lead)+r.height/depth;
      let lo=lead,hi=last;
      if(travel(hi)>endRow){
        for(let i=0;i<14;i++){
          const mid=(lo+hi)/2;
          if(travel(mid)<endRow)lo=mid;else hi=mid;
        }
      }
      const left=[],right=[];
      const row=s=>{
        const z=Math.min(1,Math.max(0,(s-start)/(.868-start)));
        const bend=join*z*z*z*(z*(z*6-15)+10), y=r.top+s*depth;
        left.push([r.left*(1-bend)+(tx-throat/2)*bend,y]);
        right.push([(r.left+r.width)*(1-bend)+(tx+throat/2)*bend,y]);
      };
      row(lead);
      // Both ends are straight. Sample only the curved part of the path.
      // The native protocol accepts 96 points including both straight ends.
      for(let i=0;i<=45;i++){
        const s=start+(.868-start)*i/45;
        if(s>lead&&s<hi)row(s);
      }
      row(hi);
      return left.concat(right.reverse());
    }
    return null;
  }
  return {start,copy,init,outline};
})();
