import type {VenueSearchSuggestion} from "@leaguekick/contracts";
import {hasPremiumWriteAccess} from "../billing/entitlement.js";
import type {VenueDiscoveryRecord} from "./booking.types.js";

function normalize(value:string){return value.trim().toLocaleLowerCase("en-US");}

/** Only publicly active venues with a currently valid paid plan or trial are discoverable. */
export function buildVenueDiscovery(
  records:ReadonlyArray<VenueDiscoveryRecord>,
  now:Date,
  filters:{q?:string;province?:string}={},
):{provinces:string[];suggestions:VenueSearchSuggestion[]}{
  const eligible=records.filter(row=>row.status==="ACTIVE" && hasPremiumWriteAccess(row.subscription,now));
  const provinces=[...new Set(eligible.map(row=>row.province.trim()).filter(Boolean))]
    .sort((a,b)=>a.localeCompare(b,"en",{sensitivity:"base"}));
  const q=normalize(filters.q??"");
  if(!q)return {provinces,suggestions:[]};
  const scoped=eligible.filter(row=>!filters.province||row.province===filters.province);
  const score=(value:string)=>normalize(value)===q?0:normalize(value).startsWith(q)?1:normalize(value).includes(q)?2:3;
  const items:VenueSearchSuggestion[]=[];
  const unique=new Set<string>();
  const candidates:VenueSearchSuggestion[]=[];
  for(const row of scoped){
    if(score(row.name)<3)candidates.push({kind:"VENUE",label:row.name,detail:[...new Set([row.city,row.province])].join(", "),query:row.name});
    for(const value of [row.city,row.province,row.address]){
      if(score(value)<3)candidates.push({kind:"LOCATION",label:value,detail:row.province,query:value});
    }
  }
  // Exact matches first, then prefixes, then substrings. Venue wins a tie.
  candidates.sort((a,b)=>score(a.query)-score(b.query)||Number(a.kind!=="VENUE")-Number(b.kind!=="VENUE")||
    a.label.localeCompare(b.label,"en",{sensitivity:"base"})||a.detail.localeCompare(b.detail));
  for(const item of candidates){
    const key=item.kind+":"+normalize(item.query);
    if(!item.query.trim()||unique.has(key))continue;
    if(items.length>=8)break;
    unique.add(key);items.push(item);
  }
  return {provinces,suggestions:items};
}
