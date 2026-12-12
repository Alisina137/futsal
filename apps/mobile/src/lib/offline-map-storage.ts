import * as FileSystem from "expo-file-system/legacy";
import {catalog,MAP_RELEASE,type MapRegion} from "./offline-map-model";
import {prepareFileArchive,createMapStartupGuard} from "./prepare-local-map";
import AsyncStorage from "@react-native-async-storage/async-storage";
const startupKey="leaguekick:offline-map-startup-v2";
export const nativeMapStartup=createMapStartupGuard({get:()=>AsyncStorage.getItem(startupKey),set:()=>AsyncStorage.setItem(startupKey,"pending"),clear:()=>AsyncStorage.removeItem(startupKey)});
let busy=false;
const root=()=>{if(!FileSystem.documentDirectory)throw Error("Local map storage unavailable");return FileSystem.documentDirectory+"offline-maps-v"+catalog.version+"/";};
const bundledSource="asset://kabul.pmtiles";
export const archiveUri=(r:MapRegion)=>root()+(r.id===catalog.bundled.id?"bundled-kabul-"+r.md5+".pmtiles":r.file);
const preparations=new Map<string,Promise<string>>();
export function prepareMapArchive(r:MapRegion):Promise<string>{
 const existing=preparations.get(r.id);if(existing)return existing;
 const pending=Promise.resolve().then(()=>prepareFileArchive({
  info:async uri=>FileSystem.getInfoAsync(uri,{md5:true}),
  copy:(from,to)=>FileSystem.copyAsync({from,to}),
  move:(from,to)=>FileSystem.moveAsync({from,to}),
  remove:uri=>FileSystem.deleteAsync(uri,{idempotent:true}),
  mkdir:()=>FileSystem.makeDirectoryAsync(root(),{intermediates:true}),
  free:()=>FileSystem.getFreeDiskStorageAsync(),
 },archiveUri(r),r,r.id===catalog.bundled.id?bundledSource:undefined)).finally(()=>preparations.delete(r.id));
 preparations.set(r.id,pending);return pending;
}
export async function installedMaps(){
 if(!FileSystem.documentDirectory)return [];
 const entries=await Promise.all(catalog.regions.map(async region=>{
  const info=await FileSystem.getInfoAsync(archiveUri(region)).catch(()=>null);
  return info?.exists&&!info.isDirectory&&info.size===region.bytes?region:null;
 }));
 return entries.filter((r):r is MapRegion=>r!==null);
}
export async function downloadMap(regionId:string,onProgress:(n:number)=>void){
 const r=catalog.regions.find(r=>r.id===regionId);
 if(!r||busy)throw Error("Invalid or concurrent map download");
 const target=archiveUri(r),temp=target+".partial";busy=true;
 try{
  await FileSystem.makeDirectoryAsync(root(),{intermediates:true});
  const old=await FileSystem.getInfoAsync(target,{md5:true});
  if(old.exists&&!old.isDirectory&&old.size===r.bytes&&old.md5===r.md5){onProgress(1);return;}
  const free=await FileSystem.getFreeDiskStorageAsync();if(free<r.bytes+20_000_000)throw Error("Insufficient storage");
  await FileSystem.deleteAsync(temp,{idempotent:true});
  const task=FileSystem.createDownloadResumable(MAP_RELEASE+encodeURIComponent(r.file),temp,{},progress=>onProgress(Math.min(.99,progress.totalBytesWritten/r.bytes)));
  const result=await task.downloadAsync();
  if(!result||result.status!==200)throw Error("Map download failed");
  const info=await FileSystem.getInfoAsync(temp,{md5:true});
  if(!info.exists||info.isDirectory||info.size!==r.bytes||info.md5!==r.md5)throw Error("Map integrity check failed");
  await FileSystem.deleteAsync(target,{idempotent:true});await FileSystem.moveAsync({from:temp,to:target});onProgress(1);
 }finally{await FileSystem.deleteAsync(temp,{idempotent:true}).catch(()=>{});busy=false;}
}
export async function removeMap(id:string){if(busy)throw Error("Download in progress");const r=catalog.regions.find(x=>x.id===id);if(r)await FileSystem.deleteAsync(archiveUri(r),{idempotent:true});}
