import {useEffect,useState} from "react";
import {Platform} from "react-native";
import {useAuth} from "../providers/AuthProvider";
import {navigationViewKey,readNavigationView,writeNavigationView} from "../lib/navigation-view-state";
/** Only non-secret view preferences; keep live query data in existing screen/API state. */
export function useNavigationViewState<T>(route:string,field:string,initial:T|(()=>T)){
 const {session}=useAuth();const actor=(session?.user.id??"anonymous")+":"+(session?.user.roles??[]).slice().sort().join(",");
 const key=navigationViewKey(actor,route,field);
 const [value,setValue]=useState<T>(()=>{const fallback=typeof initial==="function"?(initial as ()=>T)():initial;return Platform.OS==="android"?readNavigationView(key,fallback):fallback;});
 useEffect(()=>{if(Platform.OS==="android")writeNavigationView(key,value);},[key,value]);
 return [value,setValue] as const;
}
