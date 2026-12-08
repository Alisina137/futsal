/** Transport policy shared by API endpoints. No I/O, tokens, or React Native dependency. */
export function isSafeRead(init: Pick<RequestInit,"method">) {
 const method=(init.method??"GET").toUpperCase();
 return method==="GET"||method==="HEAD";
}
export function bypassApiCache(path:string,init:Pick<RequestInit,"signal"|"cache">){
 return Boolean(init.signal||init.cache==="no-store"||path.startsWith("/api/v1/owner/")||path.startsWith("/api/v1/admin/")||path.startsWith("/api/v1/venues/search?")||path.startsWith("/api/v1/competitions/discover")||path.endsWith("/participation"));
}
export const RETRYABLE_HTTP_STATUSES:ReadonlySet<number>=new Set([502,503,504]);
export function queryParams(values:object){
 const params=new URLSearchParams();
 for(const [key,value] of Object.entries(values))if(value!==undefined)params.set(key,String(value));
 return params;
}
export function pageAfterEmpty(page:number,total:number,pageSize:number){
 return page>1?Math.max(1,Math.ceil(total/pageSize)):1;
}
