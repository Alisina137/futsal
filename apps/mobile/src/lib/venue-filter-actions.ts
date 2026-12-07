import type {VenueFilterDraft} from "../components/venues/VenueAdvancedFilters";
import type {VenueAmenity} from "@leaguekick/contracts";
export type VenueFilterKey="date"|"period"|"availableOnly"|"minPrice"|"maxPrice"|"sort"|`amenity:${VenueAmenity}`;
export function activeVenueFilterKeys(value:VenueFilterDraft,today:string):VenueFilterKey[]{
  const keys:VenueFilterKey[]=[];
  if(value.date!==today)keys.push("date");
  if(value.period!=="any")keys.push("period");
  if(value.availableOnly)keys.push("availableOnly");
  if(value.minPrice!=="")keys.push("minPrice");
  if(value.maxPrice!=="")keys.push("maxPrice");
  if(value.sort!=="recommended")keys.push("sort");
  for(const amenity of value.amenities??[])keys.push(`amenity:${amenity}`);
  return keys;
}
export function clearVenueFilter(value:VenueFilterDraft,key:VenueFilterKey,today:string):VenueFilterDraft{
  switch(key){
    case "date":return {...value,date:today};
    case "period":return {...value,period:"any",startTime:"06:00",endTime:"23:00"};
    case "availableOnly":return {...value,availableOnly:false};
    case "minPrice":return {...value,minPrice:""};
    case "maxPrice":return {...value,maxPrice:""};
    case "sort":return {...value,sort:"recommended"};
    default:return {...value,amenities:(value.amenities??[]).filter(amenity=>key!==`amenity:${amenity}`)};
  }
}
export function tonightVenueFilters(value:VenueFilterDraft,today:string):VenueFilterDraft{
  return {...value,date:today,period:"evening",availableOnly:true};
}
export function isTonightVenueFilter(value:VenueFilterDraft,today:string){
  return value.date===today&&value.period==="evening"&&value.availableOnly;
}
export function validVenueFilterRange(value:VenueFilterDraft){
  const price=(raw:string)=>raw===""||(/^\d{1,7}$/.test(raw)&&Number(raw)<=1_000_000);
  return price(value.minPrice)&&price(value.maxPrice)&&
    (value.minPrice===""||value.maxPrice===""||Number(value.minPrice)<=Number(value.maxPrice))&&
    (value.period!=="custom"||value.startTime<=value.endTime);
}

/** Accept Arabic-Indic and Persian digits used by Dari and Pashto keyboards. */
export function normalizeVenuePriceInput(raw:string){
  return raw.replace(/[\u0660-\u0669\u06f0-\u06f9]/g,c=>String(c.charCodeAt(0)-(c.charCodeAt(0)>=0x6f0?0x6f0:0x660))).replace(/[^0-9]/g,"").slice(0,7);
}
