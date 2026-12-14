import {useCallback,useLayoutEffect,useRef,useState,type SetStateAction} from "react";
import {Platform} from "react-native";
import {useAuth} from "../providers/AuthProvider";
import {navigationViewKey,readNavigationView,writeNavigationView} from "../lib/navigation-view-state";
/** Non-secret UI preferences only. Scope changes must never write an old
 * account/route's value into the new key. Preserve native/web defaults. */
export function useNavigationViewState<T>(route:string,field:string,initial:T|(()=>T)){
 const {session}=useAuth();const actor=(session?.user.id??"anonymous")+":"+(session?.user.roles??[]).slice().sort().join(",");
 const key=navigationViewKey(actor,route,field),enabled=Platform.OS==="android"||Platform.OS==="web";
 const initialRef=useRef(initial);initialRef.current=initial;
 const restore=()=>{const start=initialRef.current;const fallback=typeof start==="function"?(start as ()=>T)():start;return enabled?readNavigationView(key,fallback):fallback;};
 const [entry,setEntry]=useState(()=>({key,value:restore()}));
 const value=entry.key===key?entry.value:restore();
 const latest=useRef({key,value});latest.current={key,value};
 useLayoutEffect(()=>{if(entry.key!==key)setEntry({key,value});},[key,entry.key,value]);
 const setValue=useCallback((next:SetStateAction<T>)=>{
  if(latest.current.key!==key)return;
  const previous=latest.current.value;
  const value=typeof next==="function"?(next as (current:T)=>T)(previous):next;
  latest.current={key,value};if(enabled)writeNavigationView(key,value);
  setEntry({key,value});
 },[key,enabled]);
 return [value,setValue] as const;
}
