type Activity={id:string;startsAt:string;endsAt:string;availability:string|null};
export function futureActivities<T extends Activity>(activities:T[],now:number){return activities.filter(a=>Date.parse(a.startsAt)>now&&Date.parse(a.endsAt)>now).sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt)||a.id.localeCompare(b.id));}
export function unansweredActivities<T extends Activity>(activities:T[],now:number){return futureActivities(activities,now).filter(a=>!a.availability);}
type Appearance={teamId:string;homeTeamId:string|null;awayTeamId:string|null;homeScore:number|null;awayScore:number|null;appeared:boolean;matchStatus:string;goals:number;assists:number;best:boolean};
export function officialForm(m:Appearance){
 if(!m.appeared||!["COMPLETED","CORRECTED"].includes(m.matchStatus)||m.homeScore===null||m.awayScore===null||m.homeTeamId===m.awayTeamId||![m.homeTeamId,m.awayTeamId].includes(m.teamId))return null;
 const home=m.homeTeamId===m.teamId;const scored=home?m.homeScore:m.awayScore,conceded=home?m.awayScore:m.homeScore;
 return {scored,conceded,result:scored>conceded?"W" as const:scored<conceded?"L" as const:"D" as const};
}
export function officialAppearances<T extends Appearance>(matches:T[]){return matches.filter(m=>m.appeared&&["COMPLETED","CORRECTED"].includes(m.matchStatus)&&[m.homeTeamId,m.awayTeamId].includes(m.teamId)).slice(0,5);}
export function averagePerAppearance(total:number,appearances:number){return appearances>0?(total/appearances).toFixed(2):"—";}
