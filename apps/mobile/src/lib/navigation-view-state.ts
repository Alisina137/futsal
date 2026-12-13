// Memory only: UI preferences, not credentials or private server records.
let scope="";
let actorScope:string|undefined;
const views=new Map<string,unknown>();
export const NAVIGATION_VIEW_LIMIT=160;
export function setNavigationViewScope(next:string,actor?:string){if(next!==scope||actor!==actorScope){scope=next;actorScope=actor;views.clear();}}
export function navigationViewKey(actor:string,path:string,field:string){return JSON.stringify([actor,path,field]);}
function allowed(key:string){
 if(actorScope===undefined)return true;
 try{return JSON.parse(key)[0]===actorScope;}catch{return false;}
}
export function readNavigationView<T>(key:string,fallback:T):T{
 if(!allowed(key)||!views.has(key))return fallback;
 const value=views.get(key) as T;views.delete(key);views.set(key,value);return value;
}
export function writeNavigationView<T>(key:string,value:T){
 if(!allowed(key))return;
 if(views.has(key)&&Object.is(views.get(key),value))return;
 views.delete(key);views.set(key,value);
 if(views.size>NAVIGATION_VIEW_LIMIT){const oldest=views.keys().next().value;if(oldest!==undefined)views.delete(oldest);}
}
export function validScrollOffset(value:number){return Number.isFinite(value)?Math.max(0,value):0;}
export function clampScrollOffset(value:number,contentHeight:number,viewportHeight:number){
 if(!Number.isFinite(contentHeight)||!Number.isFinite(viewportHeight)||contentHeight<=0||viewportHeight<=0)return null;
 return Math.min(validScrollOffset(value),Math.max(0,contentHeight-viewportHeight));
}
