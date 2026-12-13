export type TeamProfileSection="IDENTITY"|"IMAGES"|"DESCRIPTION"|"LOCATION"|"FOUNDED"|"COLORS"|"PRIVACY";
export const profileSections:readonly TeamProfileSection[]=["IDENTITY","IMAGES","DESCRIPTION","LOCATION","FOUNDED","COLORS","PRIVACY"];
export type TeamProfileIdentity={name:string;city:string;logoUrl:string;privacy:"PUBLIC"|"PRIVATE"};
export type TeamProfileValues={province:string|null;district:string|null;description:string|null;foundedOn:string|null;primaryColor:string|null;secondaryColor:string|null;coverImageUrl:string|null};
export const managedLogo=(value:string)=>/^\/api\/v1\/social\/post-images\/[0-9a-f-]{36}\/[A-Za-z0-9_-]{32,64}$/.test(value);
export function profileSavePlan(current:TeamProfileIdentity,saved:TeamProfileIdentity,profile:TeamProfileValues,savedProfile:TeamProfileValues){
 const logoChanged=current.logoUrl!==saved.logoUrl;
 const managed=logoChanged&&(!current.logoUrl||managedLogo(current.logoUrl));
 const identity=current.name!==saved.name||current.city!==saved.city||current.privacy!==saved.privacy||(logoChanged&&!managed);
 const fields=["province","district","description","foundedOn","primaryColor","secondaryColor","coverImageUrl"] as const;
 const profileChanged=fields.some(k=>profile[k]!==savedProfile[k]);
 return {identity,managedLogo:managed,profile:profileChanged,dirty:identity||managed||profileChanged};
}
export function validFounded(value:string|null,today:string){
 if(!value)return true;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
 const d=new Date(value+"T00:00:00Z");
 return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===value&&value<=today;
}
export function calendarDay(year:number,month:number,day:number,today:string){
 const max=new Date(Date.UTC(year,month,0)).getUTCDate();
 const date=String(year).padStart(4,"0")+"-"+String(month).padStart(2,"0")+"-"+String(Math.max(1,Math.min(day,max))).padStart(2,"0");
 return date>today?today:date;
}
export const profileColors=["#2563EB","#DC2626","#16803C","#111827","#EAB308","#9333EA","#EA580C","#FFFFFF","#9CA3AF"] as const;
// Canonical English storage; labels may be localized without altering existing stored values.
export const profileProvinces=[
 ["Badakhshan","بدخشان","بدخشان"],["Badghis","بادغیس","بادغیس"],["Baghlan","بغلان","بغلان"],["Balkh","بلخ","بلخ"],["Bamyan","بامیان","بامیان"],["Daykundi","دایکندی","دایکنډي"],["Farah","فراه","فراه"],["Faryab","فاریاب","فاریاب"],["Ghazni","غزنی","غزني"],["Ghor","غور","غور"],["Helmand","هلمند","هلمند"],["Herat","هرات","هرات"],["Jawzjan","جوزجان","جوزجان"],["Kabul","کابل","کابل"],["Kandahar","قندهار","کندهار"],["Kapisa","کاپیسا","کاپیسا"],["Khost","خوست","خوست"],["Kunar","کنر","کونړ"],["Kunduz","کندز","کندوز"],["Laghman","لغمان","لغمان"],["Logar","لوگر","لوګر"],["Nangarhar","ننگرهار","ننګرهار"],["Nimruz","نیمروز","نیمروز"],["Nuristan","نورستان","نورستان"],["Paktia","پکتیا","پکتیا"],["Paktika","پکتیکا","پکتیکا"],["Panjshir","پنجشیر","پنجشېر"],["Parwan","پروان","پروان"],["Samangan","سمنگان","سمنګان"],["Sar-e Pol","سرپل","سرپل"],["Takhar","تخار","تخار"],["Uruzgan","ارزگان","اروزګان"],["Wardak","میدان وردک","میدان وردګ"],["Zabul","زابل","زابل"]
] as const;
