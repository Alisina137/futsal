import AsyncStorage from "@react-native-async-storage/async-storage";
import type {NearbyVenueDto} from "@leaguekick/contracts";
import {distanceKm,validPoint,type Point} from "./offline-map-model";
const KEY="leaguekick:public-venue-map:v1";const MAX_AGE=7*86400000;
type Pin=Omit<NearbyVenueDto,"distanceKm">;
type Snapshot={at:number;pins:Pin[]};
let queue=Promise.resolve();
function clean(v:NearbyVenueDto):Pin{return {id:v.id,name:v.name,city:v.city,province:v.province,latitude:v.latitude,longitude:v.longitude,imageUrl:null,onlineBookingEnabled:false};}
async function read():Promise<Snapshot|null>{try{const raw=await AsyncStorage.getItem(KEY);if(!raw)return null;const x=JSON.parse(raw) as Snapshot;if(!Number.isFinite(x.at)||Date.now()-x.at>MAX_AGE||!Array.isArray(x.pins))return null;return {at:x.at,pins:x.pins.filter(v=>typeof v.id==="string"&&typeof v.name==="string"&&validPoint(v)).slice(0,250)};}catch{return null;}}
/** Only public identity and coordinates, no query, user location, credentials, prices or availability. */
export function rememberPublicVenuePins(venues:NearbyVenueDto[]){
 const pins=venues.filter(validPoint).map(clean).slice(0,250);
 queue=queue.catch(()=>{}).then(async()=>{await AsyncStorage.setItem(KEY,JSON.stringify({at:Date.now(),pins}));}).catch(()=>{});
 return queue;
}
export async function cachedVenuePins(point?:Point,province?:string){
 const x=await read();if(!x)return {at:0,venues:[] as NearbyVenueDto[]};
 const venues=x.pins.filter(v=>!province||v.province===province).map(v=>({...v,distanceKm:point?distanceKm(point,v):0}));
 if(point)venues.sort((a,b)=>a.distanceKm-b.distanceKm||a.id.localeCompare(b.id));
 return {at:x.at,venues:venues.slice(0,point?10:25)};
}
