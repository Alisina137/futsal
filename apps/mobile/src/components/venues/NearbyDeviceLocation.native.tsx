import {useEffect,useRef} from "react";
import * as Location from "expo-location";
type Point={latitude:number;longitude:number};
type Props={onLocation:(point:Point)=>void;onError:(reason?:"denied"|"timeout")=>void};
/** Dedicated foreground location module; no native Google Maps view. */
export function NearbyDeviceLocation({onLocation,onError}:Props){
 const callbacks=useRef({onLocation,onError});callbacks.current={onLocation,onError};
 useEffect(()=>{
  let active=true;
  void (async()=>{try{
    const permission=await Location.requestForegroundPermissionsAsync();
    if(!active)return;
    if(!permission.granted){callbacks.current.onError("denied");return;}
    const fix=await Location.getCurrentPositionAsync({accuracy:Location.Accuracy.Balanced});
    if(active)callbacks.current.onLocation({latitude:fix.coords.latitude,longitude:fix.coords.longitude});
  }catch{if(active)callbacks.current.onError("timeout");}})();
  return ()=>{active=false;};
 },[]);
 return null;
}
