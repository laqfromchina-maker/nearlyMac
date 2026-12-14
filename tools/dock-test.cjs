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
let changes=0;
for(const dpi of [1,1.25,1.5,1.75,2,2.5,3]){
  const width=Math.round(1920/dpi);
  for(const pinned of [4,14,36]){
    for(const preferred of [36,58,86]){
      for(const growth of [0,.46,.85]){
        const idle=dockMetrics(width,pinned,preferred,growth,pinned);
        for(const extra of [1,3,12,80,2,0]){
          const total=pinned+extra;
          const {base,size,slots,scroll}=dockMetrics(width,total,preferred,growth,pinned);
          assert.equal(base,idle.size,'running apps changed the Dock height');
          assert(size>=32&&size<=base);
          if(scroll)assert.equal(size,32,'paging before icons reach the minimum');
          assert.equal(scroll,slots<total);
          assert(slots<=total&&slots>=Math.min(5,total));
          // Real row includes the download divider, optional running divider
          // and a pair of 21px arrows. Keep space for the magnification lens.
          const dividers=extra?2:1, arrows=scroll?2:0;
          const gaps=slots+dividers+arrows-1;
          const row=22+size*slots+7*dividers+21*arrows+gaps*size*.118;
          assert(row+size*growth*2.3<=width,'overflow after adding a running app');
          changes++;
        }
      }
    }
  }
}
console.log(checked+' Dock layouts and '+changes+' running app changes passed');
