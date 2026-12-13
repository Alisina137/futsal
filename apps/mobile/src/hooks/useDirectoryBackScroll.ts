import {useCallback,useEffect,useRef,type RefObject} from "react";
import {Platform,type FlatList,type LayoutChangeEvent,type NativeScrollEvent,type NativeSyntheticEvent} from "react-native";
import {useFocusEffect} from "expo-router";
import {useAuth} from "../providers/AuthProvider";
import {navigationViewKey,readNavigationView,writeNavigationView,clampScrollOffset,validScrollOffset} from "../lib/navigation-view-state";
export function useDirectoryBackScroll<T>(route:string,list:RefObject<FlatList<T>|null>,revision:number,loading:RefObject<boolean>){
 const {session}=useAuth(),key=navigationViewKey((session?.user.id??"anonymous")+":"+(session?.user.roles??[]).slice().sort().join(","),route,"scroll");
 const enabled=Platform.OS==="android",focused=useRef(false),restoring=useRef(false),target=useRef(0),offset=useRef(0),height=useRef(0),viewport=useRef(0);
 const save=useCallback(()=>{if(enabled&&focused.current&&!restoring.current&&!loading.current)writeNavigationView(key,offset.current);},[enabled,key,loading]);
 useFocusEffect(useCallback(()=>{
  focused.current=true;target.current=enabled?validScrollOffset(readNavigationView(key,0)):0;
  offset.current=target.current;restoring.current=enabled&&target.current>0;
  return()=>{save();focused.current=false;restoring.current=false;};
 },[key,enabled,save]));
 const restore=useCallback(()=>{if(!enabled||!focused.current||loading.current||!restoring.current||!list.current)return;
  const y=clampScrollOffset(target.current,height.current,viewport.current);if(y===null)return;
  list.current.scrollToOffset({offset:y,animated:false});offset.current=y;restoring.current=false;
 },[enabled,list,loading]);
 useEffect(()=>{const f=requestAnimationFrame(restore);return()=>cancelAnimationFrame(f);},[restore,revision]);
 return {
  onScroll:(e:NativeSyntheticEvent<NativeScrollEvent>)=>{if(!enabled||!focused.current||restoring.current||loading.current)return;offset.current=validScrollOffset(e.nativeEvent.contentOffset.y);},
  onLayout:(event:LayoutChangeEvent)=>{viewport.current=event.nativeEvent.layout.height;restore();},
  onContentSizeChange:(_w:number,h:number)=>{height.current=h;restore();},
  onScrollBeginDrag:()=>{if(focused.current)restoring.current=false;},
  onScrollEndDrag:save,onMomentumScrollEnd:save,
  reset:()=>{target.current=0;offset.current=0;restoring.current=false;if(enabled)writeNavigationView(key,0);}
 };
}
