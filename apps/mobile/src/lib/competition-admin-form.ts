/** Afghanistan uses a fixed UTC+04:30 offset. Reject normalized invalid dates. */
export function kabulScheduleIso(raw:string):string|null{
 const text=raw.trim();const match=/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(text);
 if(!match)return null;
 const local=match[1]+"-"+match[2]+"-"+match[3]+"T"+match[4]+":"+match[5]+":00.000Z";
 const value=Date.parse(local);
 if(!Number.isFinite(value)||new Date(value).toISOString()!==local)return null;
 return new Date(value-270*60_000).toISOString();
}
