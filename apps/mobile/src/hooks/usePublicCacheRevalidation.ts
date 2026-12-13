import {useFocusEffect} from "expo-router";
import {useCallback,useRef} from "react";
import {AppState} from "react-native";
import {publicCachePathMatches,subscribePublicCacheInvalidation} from "../lib/api-cache";
import {useNetwork} from "../providers/NetworkProvider";

/** Focused-screen synchronization for public reads and explicitly live-only
 * scoped screens. This hook never stores content or grants access. The caller
 * owns account/request guards and must perform live checks for private data. */
export function usePublicCacheRevalidation(path:string|null,intervalMs:number,refresh:()=>Promise<void>){
 const {isOnline,apiReachable,reconnectVersion,apiReconnectVersion}=useNetwork();
 const online=isOnline&&apiReachable!==false;
 const latest=useRef({online,refresh});latest.current={online,refresh};
 const previousRecovery=useRef({reconnectVersion,apiReconnectVersion});
 const runningRef=useRef<Promise<void>|null>(null);
 useFocusEffect(useCallback(()=>{
  if(!path)return;
  let active=true,running=false,queued=false;
  const foreground=()=>AppState.currentState==="active"||AppState.currentState===null;
  const tick=async()=>{
   if(!active||!foreground()||!latest.current.online)return;
   if(running){queued=true;return;}
   running=true;
   const prior=runningRef.current;
   try{
    if(prior)await prior;
    if(!active||!foreground()||!latest.current.online)return;
    const next=Promise.resolve().then(()=>latest.current.refresh()).catch(()=>undefined);
    runningRef.current=next;
    try{await next;}finally{if(runningRef.current===next)runningRef.current=null;}
   }finally{running=false;if(active&&queued){queued=false;void tick();}}
  };
  const previous=previousRecovery.current;
  previousRecovery.current={reconnectVersion,apiReconnectVersion};
  if(previous.reconnectVersion!==reconnectVersion||previous.apiReconnectVersion!==apiReconnectVersion)void tick();
  const timer=setInterval(()=>{void tick();},Math.max(intervalMs,30_000));
  const app=AppState.addEventListener("change",state=>{if(state==="active")void tick();});
  const unsubscribe=subscribePublicCacheInvalidation(prefixes=>{if(publicCachePathMatches(path,prefixes))void tick();});
  return()=>{active=false;queued=false;clearInterval(timer);app.remove();unsubscribe();};
 },[path,intervalMs,reconnectVersion,apiReconnectVersion]));
}
