import type {BookingDto} from "@leaguekick/contracts";
export function nextWeeklyOccurrence(startsAt:string,now=Date.now()):string|null{
 const first=Date.parse(startsAt),week=7*86400000;
 if(!Number.isFinite(first)||!Number.isFinite(now))return null;
 // Afghan venues use the Kabul time zone (fixed UTC+04:30); no automatic reservation.
 const next=first>now?first:first+(Math.floor((now-first)/week)+1)*week;
 return Number.isFinite(next)?new Date(next).toISOString():null;
}
export function googleCalendarUrl(item:Pick<BookingDto,"venueName"|"startsAt"|"endsAt"|"status">){
 const start=Date.parse(item.startsAt),end=Date.parse(item.endsAt);
 if(item.status!=="CONFIRMED"||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)return null;
 const stamp=(time:number)=>new Date(time).toISOString().replace(/[-:]/g,"").replace(/\.\d{3}Z$/,"Z");
 return "https://calendar.google.com/calendar/render?"+new URLSearchParams({action:"TEMPLATE",text:item.venueName,dates:stamp(start)+"/"+stamp(end)}).toString();
}
