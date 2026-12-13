/** Pure routing/billing selection rules shared by the Overview destinations. */
type TeamIdentity={id:string;name:string;managerUserId?:string|null};
type TeamSlot={id:string;teamId:string|null;userId:string};
type Visit={key:string;path:string;origin?:string;completed?:boolean};
export function selectedTeamBillingScope<T extends TeamSlot>(actorId:string|undefined,teamId:string,teams:readonly TeamIdentity[],slots:readonly T[]):{name:string;slot:T|null}|null{
 if(!actorId||!teamId)return null;
 const team=teams.find(item=>item.id===teamId&&item.managerUserId===actorId);
 if(!team)return null;
 const assigned=slots.filter(slot=>slot.teamId===team.id);
 // An ambiguous or foreign assignment must not fall back to a base-plan payment.
 if(assigned.length>1||assigned.some(slot=>slot.userId!==actorId))return null;
 return {name:team.name,slot:assigned[0]??null};
}
export function managerOverviewInboxOrigin(path:string,roles:readonly string[],current?:Visit,previous?:Visit):boolean{
 return path==="/notifications"&&roles.includes("TEAM_MANAGER")&&previous?.path==="/dashboard"&&current?.path===path&&current.origin===previous.key&&!previous.completed;
}
export function overviewInboxInitialFilter(managerContext:boolean,unread:unknown):"UNREAD"|"ALL"{
 return managerContext&&unread==="1"?"UNREAD":"ALL";
}
