// Geometric regression tests. Widths are logical CSS pixels after DPI scaling.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const context={};
vm.runInNewContext(fs.readFileSync(require.resolve('../ui/dock-layout.js'),'utf8'),context);
const {dockMetrics,dockPositions,dockExpansion}=context;
let checked=0;
for(const width of [640,720,854,1024,1220,1366,1440,1536,1920,2560,3840,6016]){
  for(const count of [4,9,15,18,23,38,43,65,112,199]){
    for(const growth of [0,.15,.46,.85]){
      const {slots,scroll,size}=dockMetrics(width,count,86,growth);
      assert(size>=32&&size<=86);
      assert(slots>=4&&slots<=count);
      if(slots<count)assert(scroll);
      const pitch=size*1.118;
      const centers=Array.from({length:slots},(_,i)=>width/2+(i-(slots-1)/2)*pitch);
      for(const x of [0,centers[0],centers[1],width/2,centers.at(-2),centers.at(-1),width]){
        const geometry=dockPositions(centers,x,size,growth,width);
        const bounds=dockExpansion(geometry,size);
        const left=centers[0]-size/2-10-bounds.left,right=centers.at(-1)+size/2+10+bounds.right;
        assert(left>=0&&right<=width);
        let edge=0;
        for(const [i,{gain,shift}] of geometry.entries()){
          const centre=centers[i]+shift, radius=size*(1+gain)/2;
          assert(centre-radius>=edge-1e-6);
          assert(centre-radius>=left+9.99 && centre+radius<=right-9.99);
          edge=centre+radius;
          assert(edge<=width);
        }
        checked++;
      }
      // Moving across an icon centre must not cause an abrupt side-to-side jump.
      const before=dockPositions(centers,centers[1]-.01,size,growth,width);
      const after=dockPositions(centers,centers[1]+.01,size,growth,width);
      assert(Math.abs(before[1].shift-after[1].shift)<.1);
    }
  }
}
console.log(checked+' Dock layouts passed');
