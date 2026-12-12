import type {PaidRole} from "@leaguekick/contracts";
const roles=["VENUE_OWNER","TEAM_MANAGER","COMPETITION_ADMIN"] as const;
export function parseMonthlyPrice(value:string):number|null{
 // Accept the same decimal digits in all three supported languages.
 const normalized=value.trim().replace(/[۰-۹]/g,c=>String(c.charCodeAt(0)-0x06f0)).replace(/[٠-٩]/g,c=>String(c.charCodeAt(0)-0x0660));
 if(!/^\d{1,7}$/.test(normalized))return null;
 const n=Number(normalized);
 return Number.isSafeInteger(n)&&n>=1&&n<=1000000?n:null;
}
export function isPaidRolePriceCatalog(value:unknown):value is Record<PaidRole,number>{
 if(!value||typeof value!=="object")return false;
 const v=value as Record<string,unknown>;
 return roles.every(role=>typeof v[role]==="number"&&Number.isSafeInteger(v[role])&&Number(v[role])>=1&&Number(v[role])<=1000000);
}
