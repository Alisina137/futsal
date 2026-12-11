import {useEffect,useRef} from "react";
type Point={latitude:number;longitude:number};
type Props={onLocation:(point:Point)=>void;onError:(reason?:"denied"|"timeout")=>void};
/** The installed runtime has no dedicated GPS module. Do not mount native Maps
 * to acquire a location: a missing Google key can terminate Android. */
export function NearbyDeviceLocation({onError}:Props){
  const error=useRef(onError);error.current=onError;
  useEffect(()=>{error.current("timeout");},[]);
  return null;
}
