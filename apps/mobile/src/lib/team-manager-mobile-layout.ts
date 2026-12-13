/** Group A: mobile-first, with wrapping for large accessibility fonts.
 * All dimensions are logical dp. Do not disable font scaling to fit labels. */
export function teamManagerMobileLayout(width:number,fontScale:number){
  const contentWidth=Math.max(0,width-20);
  const compactNav=fontScale<=1.25&&contentWidth>=5*44;
  const inlineFilters=contentWidth>=320&&fontScale<=1.15;
  const metricColumns=contentWidth>=330&&fontScale<=1.15?4:2;
  return {contentWidth,compactNav,inlineFilters,metricColumns,mainTabWidth:contentWidth/5,subTabWidth:contentWidth/4,playerTabWidth:(contentWidth-12)/4};
}
