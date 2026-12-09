import type {AdminAnalyticsResponse} from "@leaguekick/contracts";

export type AnalyticsMeasure=Exclude<keyof AdminAnalyticsResponse["daily"][number],"date">;
export type AnalyticsInterval="day"|"week"|"month";
export type AnalyticsBar={date:string;value:number};

export function groupAnalyticsDaily(
  days:readonly AdminAnalyticsResponse["daily"][number][],
  field:AnalyticsMeasure,interval:AnalyticsInterval,
):AnalyticsBar[]{
  const map=new Map<string,number>();
  for(const day of days){
    const at=new Date(day.date+"T00:00:00Z");
    if(!Number.isFinite(at.getTime()))continue;
    let label=day.date;
    if(interval==="week"){
      at.setUTCDate(at.getUTCDate()-(at.getUTCDay()+6)%7);
      label=at.toISOString().slice(0,10);
    }else if(interval==="month")label=day.date.slice(0,7)+"-01";
    map.set(label,(map.get(label)??0)+day[field]);
  }
  return [...map].sort(([a],[b])=>a.localeCompare(b))
    .map(([date,value])=>({date,value}));
}
export function safeRatio(part:number,total:number):number{
  return total>0?Math.round((part/total)*100):0;
}

export function businessChange(current:number,previous:number):number|null{
  if(previous===0)return current===0?0:null;
  return Math.round((current-previous)/previous*1000)/10;
}
export function groupBusinessDaily(days:NonNullable<AdminAnalyticsResponse["business"]>["daily"],field:"recordedRevenueAfn"|"newBookings"|"engagementActions",interval:AnalyticsInterval):AnalyticsBar[]{
  return groupAnalyticsDaily(days.map(d=>({date:d.date,newUsers:d[field],newVenues:0,newTeams:0,newCompetitions:0,confirmedBookings:0,bookingGmvAfn:0,recordedVenuePaymentsAfn:0})),"newUsers",interval);
}

/** Preserve the existing locale and rounding policy across analytics views. */
export function adminNumberFormatter(language: string, maximumFractionDigits?: number): Intl.NumberFormat {
  return new Intl.NumberFormat(language === "en" ? "en-US" : language, maximumFractionDigits === undefined ? undefined : {maximumFractionDigits});
}
