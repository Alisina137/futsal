export const phase36Copy={
 en:{offline:"Connect to the internet to view current teams.",checking:"Checking connection…",railError:"Followed teams could not be loaded.",pageError:"The next page could not be loaded. Your current results are kept."},
 "fa-AF":{offline:"برای مشاهده تیم‌های فعلی به اینترنت وصل شوید.",checking:"در حال بررسی اتصال…",railError:"تیم‌های دنبال‌شده بارگیری نشدند.",pageError:"صفحه بعدی بارگیری نشد. نتایج فعلی حفظ شده‌اند."},
 "ps-AF":{offline:"د اوسنیو ټیمونو د لیدلو لپاره انټرنېټ سره وصل شئ.",checking:"اتصال کتل کېږي…",railError:"تعقیب شوي ټیمونه بار نه شول.",pageError:"راتلونکې پاڼه بار نه شوه. اوسني نتایج ساتل شوي."}
} as const;
export function mergeTeamPage<T extends {id:string}>(previous:T[],next:T[]):T[]{
 const merged=new Map(previous.map(item=>[item.id,item]));for(const item of next)merged.set(item.id,item);return [...merged.values()];
}
export function validTeamPage(value:unknown,page:number,limit:number):boolean{
 if(!value||typeof value!=="object")return false;
 const v=value as Record<string,unknown>;
 return v.page===page&&v.limit===limit&&typeof v.total==="number"&&Number.isInteger(v.total)&&v.total>=0&&typeof v.hasMore==="boolean"&&Array.isArray(v.teams)&&v.teams.length<=limit&&v.teams.every(x=>x&&typeof x.id==="string")&&new Set(v.teams.map(x=>x.id)).size===v.teams.length;
}
