import AsyncStorage from "@react-native-async-storage/async-storage";
import type {NearbyVenueDto} from "@leaguekick/contracts";
import {distanceKm,validPoint,type Point} from "./offline-map-model";
const KEY="leaguekick:public-venue-map:v2";const MAX_AGE=7*86400000;
type Pin=Omit<NearbyVenueDto,"distanceKm">&{seenAt:number};
let queue=Promise.resolve();
function clean(v:NearbyVenueDto):Pin{return {id:v.id,name:v.name,city:v.city,province:v.province,latitude:v.latitude,longitude:v.longitude,imageUrl:null,onlineBookingEnabled:false,seenAt:Date.now()};}
async function read():Promise<Pin[]>{try{const raw=await AsyncStorage.getItem(KEY);if(!raw)return [];const x:unknown=JSON.parse(raw);if(!Array.isArray(x))return [];return x.filter(v=>v&&typeof v.id==="string"&&typeof v.name==="string"&&Number.isFinite(v.seenAt)&&v.seenAt<=Date.now()&&Date.now()-v.seenAt<=MAX_AGE&&validPoint(v)).slice(0,250);}catch{return [];}}
/** Only public identity and coordinates, no query, user location, credentials, prices or availability. */
export function rememberPublicVenuePins(venues:NearbyVenueDto[]){
 const pins=venues.filter(validPoint).map(clean).slice(0,250);
 queue=queue.catch(()=>{}).then(async()=>{const seen=new Set(pins.map(p=>p.id));const old=await read();await AsyncStorage.setItem(KEY,JSON.stringify([...pins,...old.filter(p=>!seen.has(p.id))].slice(0,250)));}).catch(()=>{});
 return queue;
}
export async function cachedVenuePins(point?:Point,province?:string){
 const pins=await read();
 const venues=pins.filter(v=>!province||v.province===province).map(({seenAt,...v})=>({...v,distanceKm:point?distanceKm(point,v):0}));
 if(point)venues.sort((a,b)=>a.distanceKm-b.distanceKm||a.id.localeCompare(b.id));
 return {at:pins.length?Math.max(...pins.map(v=>v.seenAt)):0,venues:venues.slice(0,point?10:25)};
}
