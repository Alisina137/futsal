// Shared, dependency-free primitives. Only cache explicitly classified reads.
export type ReadCacheEntry<T>={value:T;cachedAt:number;bytes?:number};
export const CACHE_LIMITS={memoryEntries:100,memoryBytes:8*1024*1024,entryBytes:512*1024,persistentEntries:50,maxStaleMs:15*60_000} as const;
/** Canonicalize order of distinct query parameters only; repeated or malformed keys retain original order. */
export function canonicalReadPath(path:string):string{
 const i=path.indexOf("?");if(i<0)return path;
 const parts=path.slice(i+1).split("&"),keys=new Set<string>();
 try{for(const part of parts){if(!part||!part.includes("="))return path;const key=decodeURIComponent(part.slice(0,part.indexOf("=")).replace(/\+/g," "));if(keys.has(key))return path;keys.add(key);}}catch{return path;}
 return path.slice(0,i+1)+parts.sort().join("&");
}
export function cacheAge(entry:{cachedAt:number},now:number){return Number.isFinite(entry.cachedAt)&&entry.cachedAt<=now?now-entry.cachedAt:Infinity;}
export function estimateCacheBytes(value:unknown):number{try{const raw=JSON.stringify(value);return raw===undefined?Infinity:raw.length*2+64;}catch{return Infinity;}}
/** One LRU budget across public and authenticated entries. Oversized reads remain usable but are not retained. */
export function rememberBounded<T extends {value:unknown;cachedAt:number;bytes?:number}>(map:Map<string,T>,key:string,entry:T,limits:{memoryEntries:number;memoryBytes:number;entryBytes:number}=CACHE_LIMITS):boolean{
 const bytes=estimateCacheBytes(entry.value);
 map.delete(key);if(bytes>limits.entryBytes||bytes>limits.memoryBytes)return false;
 map.set(key,{...entry,bytes});
 let total=0;for(const v of map.values())total+=v.bytes??estimateCacheBytes(v.value);
 while(map.size>limits.memoryEntries||total>limits.memoryBytes){const oldest=map.keys().next().value;if(oldest===undefined)break;const old=map.get(oldest);if(old)total-=old.bytes??estimateCacheBytes(old.value);map.delete(oldest);}
 return map.has(key);
}
export function touchCacheEntry<T>(map:Map<string,T>,key:string):T|undefined{const entry=map.get(key);if(entry!==undefined){map.delete(key);map.set(key,entry);}return entry;}
