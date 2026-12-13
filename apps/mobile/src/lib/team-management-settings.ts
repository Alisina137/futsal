export type ManagementSection="MEMBERSHIP"|"CONTACT"|"VENUE"|"PERMISSIONS"|"SUBSCRIPTION";
export type ManagementFields={allowJoinRequests:boolean;contactPhone:string|null;whatsappGroupUrl:string|null;homeVenueId:string|null};
export function managementFields(p:ManagementFields):ManagementFields{return {allowJoinRequests:p.allowJoinRequests,contactPhone:p.contactPhone?.trim()||null,whatsappGroupUrl:p.whatsappGroupUrl?.trim()||null,homeVenueId:p.homeVenueId};}
export function managementDirty(p:ManagementFields,saved:ManagementFields){return JSON.stringify(managementFields(p))!==JSON.stringify(managementFields(saved));}
export function normalizeContactPhone(value:string){return value.trim().replace(/[\s().-]/g,"").replace(/^0093/,"+93");}
export function validContactPhone(value:string|null){if(!value?.trim())return true;const v=normalizeContactPhone(value);return /^\+?\d{7,15}$/.test(v)&&value.length<=24;}
export type License={id:string;teamId:string|null;status:string;monthlyPriceAfn:number;activeUntil:string|null};
type Capacity={baseActive:boolean;baseTeamId?:string|null;monthlyPriceAfn:number;ownedTeams:number;canCreate:boolean;slots:License[]};
type Offer={status:string;activeUntil:string|null;monthlyPriceAfn:number};
export function selectedTeamLicense(teamId:string,capacity:Capacity|null,offer:Offer|null,canWrite:boolean,now=Date.now()){
 const slot=capacity?.slots.find(s=>s.teamId===teamId);
 if(slot){const active=slot.status==="ACTIVE"&&!!slot.activeUntil&&Date.parse(slot.activeUntil)>now;return {kind:"EXTRA" as const,status:slot.status==="ACTIVE"&&!active?"EXPIRED":slot.status,price:slot.monthlyPriceAfn,expiry:slot.activeUntil,canWrite:canWrite&&active};}
 // The existing backend uses a base entitlement for the first unassigned team.
 // A positive server write gate establishes the base entitlement, not mere absence of a slot.
 if(capacity&&offer&&(capacity.baseTeamId===teamId||(capacity.baseTeamId===undefined&&canWrite&&capacity.baseActive)))return {kind:"BASE" as const,status:offer.status==="ACTIVE"&&(!offer.activeUntil||Date.parse(offer.activeUntil)<=now)?"EXPIRED":offer.status,price:offer.monthlyPriceAfn,expiry:offer.activeUntil,canWrite:canWrite&&capacity.baseActive};
 return {kind:"UNKNOWN" as const,status:canWrite?"ACTIVE":"UNKNOWN",price:null,expiry:null,canWrite};
}
export function requestAvailable(capacity:Capacity|null){return !!capacity?.baseActive&&!capacity.slots.some(s=>!s.teamId&&(s.status==="ACTIVE"||s.status==="PENDING"));}
export function uniqueVenueRows<T extends {id:string}>(rows:T[]){return [...new Map(rows.map(v=>[v.id,v])).values()];}
