import {createContext,useCallback,useContext,useEffect,useRef} from "react";
import {AppState,type GestureResponderEvent} from "react-native";
import {useFocusEffect} from "expo-router";
type ScrollLock=(owner:symbol,locked:boolean)=>void;
export const ScrollInteractionContext=createContext<ScrollLock|null>(null);
/** Observe touches without becoming the responder: the map still receives pan, pinch and marker taps. */
export function useMapScrollIsolation(){
 const lock=useContext(ScrollInteractionContext);
 const owner=useRef(Symbol("map gesture")).current;
 const touches=useRef(0);
 const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
 const cancelTimer=useCallback(()=>{if(timer.current!==null){clearTimeout(timer.current);timer.current=null;}},[]);
 const release=useCallback(()=>{cancelTimer();touches.current=0;lock?.(owner,false);},[cancelTimer,lock,owner]);
 const start=useCallback((event:GestureResponderEvent)=>{cancelTimer();touches.current=Math.max(1,event.nativeEvent.touches.length);lock?.(owner,true);},[cancelTimer,lock,owner]);
 const end=useCallback((event:GestureResponderEvent)=>{touches.current=event.nativeEvent.touches.length;if(touches.current===0)release();},[release]);
 // Native viewport events cover SDK gestures which don't bubble a React Native touch.
 // A short idle fallback prevents an interrupted native gesture from leaving the screen locked.
 const regionChanging=useCallback((userInteraction:boolean)=>{
  if(!userInteraction)return;
  lock?.(owner,true);cancelTimer();
  if(touches.current===0)timer.current=setTimeout(release,1600);
 },[cancelTimer,lock,owner,release]);
 const regionFinished=useCallback(()=>{if(touches.current===0)release();},[release]);
 useFocusEffect(useCallback(()=>release,[release]));
 useEffect(()=>{const subscription=AppState.addEventListener("change",state=>{if(state!=="active")release();});return()=>{subscription.remove();release();};},[release]);
 return {touchHandlers:{onTouchStart:start,onTouchEnd:end,onTouchCancel:release},regionChanging,regionFinished,release};
}
