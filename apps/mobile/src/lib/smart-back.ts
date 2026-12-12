import {router} from "expo-router";
import {Platform} from "react-native";
type Handler=()=>boolean;
let active:Handler|null=null;
export function installSmartBack(handler:Handler){active=handler;return()=>{if(active===handler)active=null;};}
/** Internal back buttons use the same native policy as Android Back. Web history is untouched. */
export function smartBack(){if(Platform.OS!=="android"){if(router.canGoBack())router.back();return;}active?.();}
type Interceptor={priority:number;run:Handler};
const interceptors=new Map<symbol,Interceptor>();
export function registerBackInterceptor(priority:number,run:Handler){const key=Symbol();interceptors.set(key,{priority,run});return()=>{interceptors.delete(key);};}
export function interceptBack(){return [...interceptors.values()].reverse().sort((a,b)=>b.priority-a.priority).some(x=>x.run());}
let completedTarget:string|undefined;
export function setBackCompletion(target:string|undefined){completedTarget=target;return()=>{if(completedTarget===target)completedTarget=undefined;};}
export function backCompletion(){return completedTarget;}
export function clearBackInterceptors(){interceptors.clear();completedTarget=undefined;}
