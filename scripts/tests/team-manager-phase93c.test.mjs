import test from "node:test";
import assert from "node:assert/strict";
import {managerRingSegments,managerChartPage,teamManagerMobileLayout} from "../../apps/mobile/src/lib/team-manager-mobile-layout.ts";
test("Distribution is proportional and omits zero categories",()=>{
  const segments=managerRingSegments([16,4,4]);assert.equal(segments.length,60);
  assert.deepEqual([0,1,2].map(i=>segments.filter(s=>s===i).length),[40,10,10]);
  assert.deepEqual(managerRingSegments([0,0,0]),[]);
  assert.ok(managerRingSegments([0,5,0]).every(s=>s===1));
});
for(const width of [300,320,360,390,420]){
  for(const scale of [1,1.5]){
    test("Responsive chart pages: "+width+" / "+scale,()=>{
      const rows=Array.from({length:17},(_,i)=>i);
      const chart=managerChartPage(rows,0,width,scale);
      assert.ok(chart.rows.length<=6);
      assert.equal(chart.rows.at(-1),16);
      const all=Array.from({length:chart.pages},(_,i)=>managerChartPage(rows,i,width,scale).rows).flat();
      assert.deepEqual([...all].sort((a,b)=>a-b),rows);
      assert.equal(managerChartPage(rows,999,width,scale).page,chart.pages-1);
      assert.equal(managerChartPage([],99,width,scale).rows.length,0);
      const layout=teamManagerMobileLayout(width,scale);
      assert.ok(layout.contentWidth>0);
      if(scale===1.5){assert.equal(layout.compactNav,false);assert.equal(chart.size,3);}
    });
  }
}
