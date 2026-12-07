import type {VenueAmenity} from "@leaguekick/contracts";
import type {VenueFilterDraft} from "../components/venues/VenueAdvancedFilters";
export const savedVenueFiltersKey=(id:string)=>"futsal.venue-filters.v1:"+id;
export const venueRecentSearchKey=(id:string|undefined)=>"futsal.venue-recent.v1:"+(id?"user:"+id:"guest");
export const recentSearchKey=(id:string)=>"futsal.recent-search.v1:"+id;
export function recentSearches(raw:string|null):string[]{
 try{const value:unknown=JSON.parse(raw??"[]");return Array.isArray(value)?value.filter((x):x is string=>typeof x==="string"&&x.trim().length>0&&x.length<=120).slice(0,8):[];}catch{return [];}
}
export function rememberSearch(previous:readonly string[],query:string){
 const next=query.trim().slice(0,120);return next?[next,...previous.filter(x=>x.toLocaleLowerCase()!==next.toLocaleLowerCase())].slice(0,8):[...previous];
}
export function removeRecentSearch(previous:readonly string[],query:string){
 return previous.filter(value=>value.trim().toLocaleLowerCase()!==query.trim().toLocaleLowerCase());
}
export function normalizeVenueAmenities(raw:unknown):VenueAmenity[]|null{
 const allowed=["LIGHTING","PARKING","CHANGING_ROOM","SHOWERS","TOILETS","SEATING","DRINKING_WATER","EQUIPMENT_RENTAL"];
 if(raw===undefined)return [];
 if(!Array.isArray(raw)||raw.length>8||raw.some(x=>typeof x!=="string"||!allowed.includes(x))||new Set(raw).size!==raw.length)return null;
 return raw as VenueAmenity[];
}
export function readSavedVenueFilters(raw:string|null,today:string):{province:string;filters:VenueFilterDraft}|null{
 try{
  const data=JSON.parse(raw??"null");const f=data?.filters;
  const time=(x:unknown)=>typeof x==="string"&&/^([01]\d|2[0-3]):[0-5]\d$/.test(x);
  const price=(x:unknown)=>typeof x==="string"&&(x===""||(/^\d{1,7}$/.test(x)&&Number(x)<=1000000));
  if(!f||typeof data.province!=="string"||data.province.length>80||!["any","morning","afternoon","evening","custom"].includes(f.period)||!["recommended","nearest","lowestPrice","mostFollowed","availableSoonest"].includes(f.sort)||!time(f.startTime)||!time(f.endTime)||typeof f.availableOnly!=="boolean"||!price(f.minPrice)||!price(f.maxPrice)|| (f.minPrice!==""&&f.maxPrice!==""&&Number(f.minPrice)>Number(f.maxPrice))||(f.period==="custom"&&f.startTime>f.endTime))return null;
  const amenities=normalizeVenueAmenities(f.amenities);
  if(amenities===null)return null;
  return {province:data.province,filters:{amenities,date:today,period:f.period,startTime:f.startTime,endTime:f.endTime,availableOnly:f.availableOnly,minPrice:f.minPrice,maxPrice:f.maxPrice,sort:f.sort}};
 }catch{return null;}
}
