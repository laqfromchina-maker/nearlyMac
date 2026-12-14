'use strict';
// The pinned layout sets the Dock height and bottom gap. Running apps only
// shrink the icons, then add pages once they reach the minimum size.
function dockMetrics(width,count,preferred,growth,pinned=count){
  const minimum=32, gutter=79;
  const padding=2.3*growth;
  const fit=n=>Math.floor((width-gutter)/(n*1.118+padding));
  const base=Math.max(minimum,Math.min(preferred,fit(pinned)));
  const all=fit(count);
  if(all>=minimum)return {base,size:Math.min(base,all),slots:count,scroll:false};
  const slots=Math.max(5,Math.floor(((width-gutter-60)/minimum-padding)/1.118));
  return {base,size:minimum,slots,scroll:true};
}
// Using a fractional cursor pivot avoids a full-icon jump on crossing an icon centre.
function dockPositions(centers,x,size,growth,width){
  const gains=centers.map(c=>growth*Math.exp(-(((c-x)/(size*1.15))**2)));
  let pivot=0,total=0;
  for(let i=0;i<centers.length;i++){
    const delta=gains[i]*size;
    total+=delta;
    pivot+=delta*Math.min(1,Math.max(0,.5+(x-centers[i])/(size*1.118)));
  }
  const lo=centers.at(-1)+size*.5+total-width+20,hi=centers[0]-size*.5-20;
  pivot=Math.min(hi,Math.max(lo,pivot));
  let offset=-pivot;
  return gains.map(gain=>{
    const half=gain*size*.5,shift=offset+half;
    offset+=2*half;
    return {gain,shift};
  });
}
function dockExpansion(geometry,size){
  const first=geometry[0],last=geometry.at(-1);
  return {
    left:Math.max(0,first.gain*size*.5-first.shift),
    right:Math.max(0,last.gain*size*.5+last.shift),
    up:Math.max(...geometry.map(g=>g.gain))*size*.25
  };
}
