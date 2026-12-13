/** Group A roster search, draft and authorization rules. Server remains authoritative. */
export type RosterIdentity={userId:string;publicDisplayName:string;shirtNumber:number|null;position:string};
export function rosterMatches(member:RosterIdentity,query:string,position:string="ALL"){
 const term=query.trim().toLocaleLowerCase().replace(/^#/,"");
 return (position==="ALL"||member.position===position)&&(!term||member.publicDisplayName.toLocaleLowerCase().includes(term)||member.shirtNumber!==null&&String(member.shirtNumber).includes(term));
}
export function rosterShirtNumber(raw:string):number|null|undefined{
 const text=raw.trim();if(!text)return null;
 if(!/^\d{1,2}$/.test(text))return undefined;
 const value=Number(text);return value>=1&&value<=99?value:undefined;
}
export function rosterTargetAllowed(managerId:string,targetId:string,members:readonly Pick<RosterIdentity,"userId">[],action:"SHIRT"|"CAPTAIN"|"TRANSFER"|"REMOVE"){
 return members.some(member=>member.userId===targetId)&&(action==="SHIRT"||managerId!==targetId);
}
export function rosterScopeAllowed(team:{id:string;managerUserId:string},teamId:string,actorId:string,roles:readonly string[]){
 return !!actorId&&roles.includes("TEAM_MANAGER")&&team.id===teamId&&team.managerUserId===actorId;
}
