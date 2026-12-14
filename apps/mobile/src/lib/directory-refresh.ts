/** Refresh a previously viewed window atomically. Keep every read live and
 * limit concurrency to three requests; never commit an incomplete or mixed query. */
export async function refreshDirectoryWindow<T extends {page:number;hasMore:boolean},R>(
 target:number,read:(page:number)=>Promise<T>,rows:(page:T)=>readonly R[],id:(row:R)=>string,valid:()=>boolean
):Promise<{pages:T[];items:R[]}|null>{
 const limit=Math.max(1,Math.min(8,Math.trunc(target)||1));
 const pages:T[]=[];
 for(let first=1;first<=limit;first+=3){
  if(!valid())return null;
  const batch=await Promise.all(Array.from({length:Math.min(3,limit-first+1)},(_,i)=>read(first+i)));
  if(!valid())return null;
  for(const result of batch){
   if(result.page!==pages.length+1)throw Error("DIRECTORY_PAGE_MISMATCH");
   pages.push(result);
   if(!result.hasMore)break;
  }
  if(!pages[pages.length-1]?.hasMore)break;
 }
 return {pages,items:[...new Map(pages.flatMap(p=>rows(p).map(row=>[id(row),row] as const))).values()]};
}
