/** Blank jersey is allowed; malformed, fractional and out-of-range values are not. */
export function inviteShirtNumber(value:string):number|null|undefined{
  const s=value.trim();if(!s)return null;
  if(!/^\d{1,2}$/.test(s))return undefined;
  const n=Number(s);return n>=1&&n<=99?n:undefined;
}
const KABUL_OFFSET=270*60_000;
export function activityKabulDay(iso:string):string{
  const ms=Date.parse(iso);return Number.isFinite(ms)?new Date(ms+KABUL_OFFSET).toISOString().slice(0,10):"";
}
/** Move a timestamp onto the anchor's Kabul civil date while preserving its clock. */
export function activityOnDay(iso:string,anchor:string):string{
  const ms=Date.parse(iso),day=activityKabulDay(anchor);
  if(!Number.isFinite(ms)||!day)return "";
  const local=new Date(ms+KABUL_OFFSET);
  return new Date(Date.parse(day+"T00:00:00Z")+local.getUTCHours()*3600000+local.getUTCMinutes()*60000-KABUL_OFFSET).toISOString();
}
