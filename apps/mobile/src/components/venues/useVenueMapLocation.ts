import {useCallback,useEffect,useRef,useState} from "react";
import {Platform} from "react-native";

export type VenueMapPoint={latitude:number;longitude:number};
type State="idle"|"asking"|"locating"|"ready"|"denied"|"timeout";
const valid=(point:VenueMapPoint)=>Number.isFinite(point.latitude)&&
  Number.isFinite(point.longitude)&&Math.abs(point.latitude)<=90&&
  Math.abs(point.longitude)<=180;

/** Foreground-only, opt-in GPS. Deadline includes Android permission wait.
 * A default profile position is reported as fallback, never as device GPS. */
export function useVenueMapLocation(defaultPoint:VenueMapPoint|null){
  const [state,setState]=useState<State>("idle");
  const [point,setPoint]=useState<VenueMapPoint|null>(null);
  const [source,setSource]=useState<"device"|"default"|null>(null);
  const [attempt,setAttempt]=useState(0);
  const [failure,setFailure]=useState<"denied"|"timeout"|null>(null);
  const generation=useRef(0);
  const settled=useRef(true);
  const deadline=useRef<ReturnType<typeof setTimeout>|null>(null);
  const cancelDeadline=useCallback(()=>{
    if(deadline.current!==null){clearTimeout(deadline.current);deadline.current=null;}
  },[]);
  useEffect(()=>()=>{++generation.current;settled.current=true;cancelDeadline();},[cancelDeadline]);
  const fallback=useCallback((reason:"denied"|"timeout",revision:number)=>{
    if(settled.current||revision!==generation.current)return;
    setFailure(reason);
    settled.current=true;cancelDeadline();
    if(defaultPoint&&valid(defaultPoint)){
      setPoint(defaultPoint);setSource("default");setState("ready");
    }else{
      setPoint(null);setSource(null);setState(reason);
    }
  },[cancelDeadline,defaultPoint]);
  const locate=useCallback(()=>{
    if(!settled.current)return;
    cancelDeadline();settled.current=false;
    const revision=++generation.current;
    const current=()=>!settled.current&&revision===generation.current;
    setState("asking");setSource(null);setPoint(null);setFailure(null);
    setAttempt(revision);
    if(Platform.OS!=="web"){fallback("timeout",revision);return;}
    deadline.current=setTimeout(()=>fallback("timeout",revision),10_000);
    void (async()=>{
      try{
        if(current())setState("locating");
      }catch{fallback("denied",revision);}
    })();
  },[cancelDeadline,fallback]);
  const onLocation=useCallback((next:VenueMapPoint)=>{
    if(settled.current||attempt!==generation.current||!valid(next))return;
    settled.current=true;cancelDeadline();setPoint(next);setSource("device");setState("ready");
  },[cancelDeadline,attempt]);
  const onError=useCallback((reason:"denied"|"timeout"="timeout")=>fallback(reason,attempt),[fallback,attempt]);
  return {state,point,source,attempt,failure,locate,onLocation,onError};
}
