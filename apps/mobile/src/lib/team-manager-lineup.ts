export function replaceLineupStarter(starters:readonly string[],substitutes:readonly string[],captain:string|null,index:number,id:string|null,eligible:ReadonlySet<string>){
 if(!Number.isInteger(index)||index<0||index>4||index>starters.length||id&&(!eligible.has(id)||starters.some((s,i)=>s===id&&i!==index)))return null;
 const next=[...starters];
 if(id){if(index===next.length)next.push(id);else next[index]=id;}
 else if(index<next.length)next.splice(index,1);
 const bench=substitutes.filter(s=>!next.includes(s));
 return {starters:next,substitutes:bench,captain:captain&&[...next,...bench].includes(captain)?captain:null};
}
type Focus={actor:string;team:string;match:string;expires:number};
let focus:Focus|null=null;
export function stageManagerLineup(actor:string,team:string,match:string){focus={actor,team,match,expires:Date.now()+300000};}
export function takeManagerLineup(actor:string,team:string){
 if(!focus)return null;if(focus.actor!==actor||focus.expires<Date.now()){focus=null;return null;}if(focus.team!==team)return null;
 const value=focus.match;focus=null;return value;
}

export function pendingLineupTeam(actor:string){return focus&&focus.actor===actor&&focus.expires>Date.now()?focus.team:null;}
