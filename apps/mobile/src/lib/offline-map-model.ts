import catalogJson from "../../assets/maps/catalog.json";
export type Point={latitude:number;longitude:number};
export type MapRegion={id:string;name:string;bounds:[number,number,number,number];bytes:number;md5:string;file:string};
export const catalog=catalogJson as unknown as {version:number;source:string;bundled:MapRegion;regions:MapRegion[]};
export const KABUL_CENTER:Point={latitude:34.5553,longitude:69.2075};
export const MAP_RELEASE="https://github.com/Alisina137/futsal/releases/download/offline-maps-v1/";
export const validPoint=(p:Point)=>Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&Math.abs(p.latitude)<=90&&Math.abs(p.longitude)<=180;
export const contains=(r:MapRegion,p:Point)=>validPoint(p)&&p.longitude>=r.bounds[0]&&p.longitude<=r.bounds[2]&&p.latitude>=r.bounds[1]&&p.latitude<=r.bounds[3];
export function bestRegion(point:Point,downloaded:readonly MapRegion[]){
 return [catalog.bundled,...downloaded].filter(r=>contains(r,point)).sort((a,b)=>a.bytes-b.bytes)[0]??null;
}
export function distanceKm(a:Point,b:Point){const rad=Math.PI/180,dLat=(b.latitude-a.latitude)*rad,dLng=(b.longitude-a.longitude)*rad;
 const x=Math.sin(dLat/2)**2+Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin(dLng/2)**2;
 return 6371.0088*2*Math.asin(Math.sqrt(Math.min(1,Math.max(0,x))));}
export function regionName(region:MapRegion,language:string){
 const names:Record<string,[string,string]>={afghanistan:["تمام افغانستان","ټول افغانستان"],"kabul-city":["شهر کابل","کابل ښار"],kabul:["کابل","کابل"],badakhshan:["بدخشان","بدخشان"],badghis:["بادغیس","بادغیس"],baghlan:["بغلان","بغلان"],balkh:["بلخ","بلخ"],bamyan:["بامیان","بامیان"],daykundi:["دایکندی","دایکنډي"],farah:["فراه","فراه"],faryab:["فاریاب","فاریاب"],ghanzi:["غزنی","غزني"],ghor:["غور","غور"],helmand:["هلمند","هلمند"],herat:["هرات","هرات"],jowzjan:["جوزجان","جوزجان"],kandahar:["کندهار","کندهار"],kapisa:["کاپیسا","کاپیسا"],khost:["خوست","خوست"],kunar:["کنر","کونړ"],kunduz:["کندز","کندوز"],laghman:["لغمان","لغمان"],logar:["لوگر","لوګر"],nangarhar:["ننگرهار","ننګرهار"],nimruz:["نیمروز","نیمروز"],nuristan:["نورستان","نورستان"],paktia:["پکتیا","پکتیا"],paktika:["پکتیکا","پکتیکا"],panjshir:["پنجشیر","پنجشېر"],parwan:["پروان","پروان"],samangan:["سمنگان","سمنګان"],"sar-e-pol":["سرپل","سرپل"],takhar:["تخار","تخار"],uruzgan:["ارزگان","ارزګان"],wardak:["وردک","وردګ"],zabul:["زابل","زابل"]};
 return language==="fa-AF"?names[region.id]?.[0]??region.name:language==="ps-AF"?names[region.id]?.[1]??region.name:region.id==="ghanzi"?"Ghazni":region.name;
}
