import {useCallback,useRef} from "react";
import {useFocusEffect} from "expo-router";
import {Alert,Platform} from "react-native";
import {registerBackInterceptor,setBackCompletion,smartBack} from "../lib/smart-back";
import {useLocale} from "../providers/LocaleProvider";
export function useBackInterceptor(priority:number,handler:()=>boolean){
 const latest=useRef(handler);latest.current=handler;
 useFocusEffect(useCallback(()=>{if(Platform.OS!=="android")return;return registerBackInterceptor(priority,()=>latest.current());},[priority]));
}
export function useBackOverlay(open:boolean,close:()=>void){useBackInterceptor(100,()=>{if(!open)return false;close();return true;});}
export function useSmartBackGuard(dirty:boolean,busy=false){
 const {t}=useLocale();const bypass=useRef(false),showing=useRef(false);
 useBackInterceptor(50,()=>{
  if(bypass.current){bypass.current=false;return false;}
  if(busy)return true;
  if(!dirty)return false;
  if(!showing.current){showing.current=true;
   Alert.alert(t("phase88.discardTitle"),t("phase88.discardBody"),[
    {text:t("phase88.keepEditing"),style:"cancel",onPress:()=>{showing.current=false;}},
    {text:t("phase88.discard"),style:"destructive",onPress:()=>{showing.current=false;bypass.current=true;smartBack();bypass.current=false;}}
   ],{cancelable:true,onDismiss:()=>{showing.current=false;}});
  }
  return true;
 });
}
export function useCompletedBack(target:string|undefined){
 useFocusEffect(useCallback(()=>{if(Platform.OS!=="android"||!target)return;return setBackCompletion(target);},[target]));
}

export function useDraftBackGuard(values:readonly unknown[],ready:boolean,busy=false,key:unknown="form"){
 const baseline=useRef<{key:unknown;value:string}|null>(null);
 const signature=JSON.stringify(values);
 if(!ready)baseline.current=null;
 else if(!baseline.current||baseline.current.key!==key)baseline.current={key,value:signature};
 useSmartBackGuard(ready&&baseline.current!==null&&baseline.current.value!==signature,busy);
}
