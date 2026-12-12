/** Never pass Android asset:// PMTiles to MapLibre Native (upstream #4360).
 * A verified regular file supports the byte-range reads that PMTiles requires.
 * Keep this helper dependency-free so failure and retry paths are testable.
 */
type Info={exists:boolean;isDirectory?:boolean;size?:number;md5?:string};
export type ArchiveIO={info:(uri:string)=>Promise<Info>;copy:(from:string,to:string)=>Promise<void>;move:(from:string,to:string)=>Promise<void>;remove:(uri:string)=>Promise<void>;mkdir:()=>Promise<void>;free:()=>Promise<number>};
export async function prepareFileArchive(io:ArchiveIO,target:string,expected:{bytes:number;md5:string},bundledSource?:string){
 if(!target.startsWith("file:///"))throw Error("PMTiles requires a local absolute file");
 const valid=(info:Info)=>info.exists&&!info.isDirectory&&info.size===expected.bytes&&info.md5===expected.md5;
 if(valid(await io.info(target)))return target;
 if(!bundledSource)throw Error("Downloaded map missing or corrupt");
 const partial=target+".copying";
 await io.mkdir();
 try{
  await io.remove(partial);
  if(await io.free()<expected.bytes+5_000_000)throw Error("Insufficient map storage");
  await io.copy(bundledSource,partial);
  if(!valid(await io.info(partial)))throw Error("Bundled map integrity check failed");
  await io.remove(target);
  await io.move(partial,target);
  if(!valid(await io.info(target)))throw Error("Local map integrity check failed");
  return target;
 }finally{await io.remove(partial).catch(()=>{});}
}
export function localPmtilesUrl(uri:string){
 if(!uri.startsWith("file:///")||!uri.endsWith(".pmtiles"))throw Error("Unsafe PMTiles source");
 return "pmtiles://"+uri;
}

/** A native fatal signal cannot be caught by React. Persist an in-flight startup
 * marker before mounting; an interrupted start will fall back next launch.
 * Only an explicit retry clears a marker left by a previous process.
 */
export function createMapStartupGuard(store:{get:()=>Promise<string|null>;set:()=>Promise<void>;clear:()=>Promise<void>}){
 let active:symbol|null=null;
 let queue:Promise<unknown>=Promise.resolve();
 function serial<T>(action:()=>Promise<T>):Promise<T>{
  const result=queue.then(action,action);queue=result.then(()=>undefined,()=>undefined);return result;
 }
 return {
  begin:()=>serial(async()=>{
   if(active||await store.get())return null;
   await store.set();active=Symbol("map startup");return active;
  }),
  finish:(token:symbol)=>serial(async()=>{
   if(active!==token)return;
   try{await store.clear();}finally{active=null;}
  }),
  retry:()=>serial(async()=>{
   if(active)return false;
   await store.clear();return true;
  }),
 };
}
