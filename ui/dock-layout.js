'use strict';
// Leave room for the distance-weighted lens, two separators and margins.
// Fixed icons and arrows remain visible on every page, even on a narrow monitor.
function dockMetrics(width,count,preferred,growth){
  const minimum=32, gutter=79;
  const padding=2.3*growth;
  const all=Math.floor((width-gutter)/(count*1.118+padding));
  if(all>=minimum)return {size:Math.min(preferred,all),slots:count,scroll:false};
  const slots=Math.max(5,Math.floor(((width-gutter-60)/minimum-padding)/1.118));
  return {size:minimum,slots,scroll:true};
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
