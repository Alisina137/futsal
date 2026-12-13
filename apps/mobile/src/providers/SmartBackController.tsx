import {router,usePathname,useRootNavigationState,useGlobalSearchParams} from "expo-router";
import {useEffect,useLayoutEffect,useRef} from "react";
import {BackHandler,Keyboard,Platform} from "react-native";
import {useAuth} from "./AuthProvider";
import {backCompletion,installSmartBack,interceptBack} from "../lib/smart-back";
import {decideBack,focusedStackEntries,rememberVisit,normalizeBackPath,type BackVisit,type BackState} from "../lib/smart-back-policy";
import {setNavigationViewScope} from "../lib/navigation-view-state";
export function SmartBackController(){
 const state=useRootNavigationState(),pathname=usePathname(),params=useGlobalSearchParams<{venueId?:string;created?:string}>();
 const {session,status,accessState}=useAuth();
 const roles=session?.user.roles??[];
 const scope=(session?.user.id??"anonymous")+":"+[...roles].sort().join(",")+":"+accessState;
 const history=useRef(new Map<string,BackVisit>()),last=useRef<BackVisit|undefined>(undefined),lastScope=useRef("");
 const action=useRef<()=>boolean>(()=>true),lastAction=useRef(0),fallbackFrom=useRef<string|null>(null);
 const {current,previous}=focusedStackEntries(state as unknown as BackState|undefined);
 useLayoutEffect(()=>{
  if(lastScope.current!==scope){history.current.clear();last.current=undefined;lastScope.current=scope;lastAction.current=0;fallbackFrom.current=null;setNavigationViewScope(scope,(session?.user.id??"anonymous")+":"+[...roles].sort().join(","));}
  const path=normalizeBackPath(pathname);
  if(current&&path){
    const suppress=fallbackFrom.current!==null&&last.current?.key===fallbackFrom.current&&(current.key!==last.current.key||path!==last.current.path);
    if(suppress)fallbackFrom.current=null;
    last.current=rememberVisit(history.current,last.current,current.key,path,previous?.key,suppress);
  }
 },[scope,current?.key,previous?.key,pathname]);
 action.current=()=>{
  if(status==="hydrating"||accessState==="suspended"||!state?.key)return true;
  // Android normally consumes the keyboard Back natively; this also covers an internal Back button.
  if(Keyboard.isVisible()){Keyboard.dismiss();return true;}
  if(interceptBack())return true;
  if(Date.now()-lastAction.current<250)return true;
  const completed=backCompletion()??(pathname==="/booking/series"&&params.created==="1"?"/bookings":undefined);
  if(completed&&last.current){last.current.completed=true;}
  const prior=previous?history.current.get(previous.key):undefined;
  const visit=current?history.current.get(current.key):undefined;
  const result=decideBack({path:pathname,roles,authenticated:status==="authenticated",...(visit?{current:visit}:{}),...(prior?{previous:prior}:{}),...(typeof params.venueId==="string"?{venueId:params.venueId}:{}),...(completed?{completedTarget:completed}:{})});
  if(result.kind==="exit"){BackHandler.exitApp();return true;}
  lastAction.current=Date.now();
  if(result.kind==="pop"&&router.canGoBack()){router.back();return true;}
  if(result.kind==="pop"){const safe=decideBack({path:pathname,roles,authenticated:status==="authenticated",...(typeof params.venueId==="string"?{venueId:params.venueId}:{})});if(safe.kind==="route"){fallbackFrom.current=visit?.key??null;router.navigate(safe.path as never);}return true;}
  if(result.kind==="route"){if(result.path!==pathname){fallbackFrom.current=visit?.key??null;router.navigate(result.path as never);}return true;}
  return true;
 };
 // Register after the navigation container mounts; one listener for hardware and gesture.
 useEffect(()=>{
  if(Platform.OS!=="android"||!state?.key)return;
  const handle=()=>action.current();
  const remove=installSmartBack(handle);
  const subscription=BackHandler.addEventListener("hardwareBackPress",handle);
  return()=>{subscription.remove();remove();};
 },[state?.key]);
 return null;
}
