/** Group A: mobile-first, with wrapping for large accessibility fonts.
 * All dimensions are logical dp. Do not disable font scaling to fit labels. */
export function teamManagerMobileLayout(width:number,fontScale:number){
  const contentWidth=Math.max(0,width-20);
  const compactNav=fontScale<=1.25&&contentWidth>=5*44;
  const inlineFilters=contentWidth>=320&&fontScale<=1.15;
  const metricColumns=contentWidth>=330&&fontScale<=1.15?4:2;
  return {contentWidth,compactNav,inlineFilters,metricColumns,mainTabWidth:contentWidth/5,subTabWidth:contentWidth/4,playerTabWidth:(contentWidth-12)/4};
}

/** Bounded chart pages keep all periods available without horizontal overflow. */
export function managerChartPage<T>(rows:readonly T[],requestedPage:number,width:number,fontScale:number){
  const size=fontScale>1.25?3:width<340?4:6;
  const pages=Math.max(1,Math.ceil(rows.length/size));
  const page=Math.min(pages-1,Math.max(0,Math.trunc(requestedPage)||0));
  // Most recent periods appear first by page, chronologically inside each page.
  const end=Math.max(0,rows.length-page*size);
  return {size,pages,page,rows:rows.slice(Math.max(0,end-size),end)};
}
/** 60 evenly spaced segments approximate distribution; adjacent numeric labels
 * remain the exact counts. Empty or invalid totals never imply a result. */
export function managerRingSegments(counts:readonly number[]){
  const valid=counts.map(n=>Number.isFinite(n)&&n>0?n:0);
  const total=valid.reduce((sum,n)=>sum+n,0);
  if(total<=0)return [];
  const bounds=valid.map((_,i)=>valid.slice(0,i+1).reduce((sum,n)=>sum+n,0)/total);
  return Array.from({length:60},(_,i)=>bounds.findIndex(bound=>(i+0.5)/60<bound));
}
