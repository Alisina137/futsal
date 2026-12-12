// Memory only: no credentials, private server records or persistent disk storage.
let scope="";
const views=new Map<string,unknown>();
export function setNavigationViewScope(next:string){if(next!==scope){scope=next;views.clear();}}
export function navigationViewKey(actor:string,path:string,field:string){return actor+":"+path+":"+field;}
export function readNavigationView<T>(key:string,fallback:T):T{return views.has(key)?views.get(key) as T:fallback;}
export function writeNavigationView<T>(key:string,value:T){views.delete(key);views.set(key,value);if(views.size>160){const oldest=views.keys().next().value;if(oldest!==undefined)views.delete(oldest);}}
