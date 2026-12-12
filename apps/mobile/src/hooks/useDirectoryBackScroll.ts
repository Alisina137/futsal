import {useCallback,useEffect,useRef,type RefObject} from "react";
import {Platform,type FlatList,type NativeScrollEvent,type NativeSyntheticEvent} from "react-native";
import {useFocusEffect} from "expo-router";
import {useAuth} from "../providers/AuthProvider";
import {navigationViewKey,readNavigationView,writeNavigationView} from "../lib/navigation-view-state";
export function useDirectoryBackScroll<T>(route:string,list:RefObject<FlatList<T>|null>,revision:number,loading:RefObject<boolean>){
 const {session}=useAuth(),key=navigationViewKey((session?.user.id??"anonymous")+":"+(session?.user.roles??[]).slice().sort().join(","),route,"scroll");
 const enabled=Platform.OS==="android",focused=useRef(false),restoring=useRef(false),target=useRef(0),offset=useRef(0),height=useRef(0);
 useFocusEffect(useCallback(()=>{focused.current=true;target.current=enabled?readNavigationView(key,0):0;restoring.current=enabled&&target.current>0;return()=>{focused.current=false;};},[key,enabled]));
 const restore=useCallback(()=>{if(!enabled||!focused.current||loading.current||!restoring.current)return;
  if(height.current<target.current)return;
  const y=target.current;list.current?.scrollToOffset({offset:y,animated:false});offset.current=y;restoring.current=false;
 },[enabled,list,loading]);
 useEffect(()=>{const f=requestAnimationFrame(restore);return()=>cancelAnimationFrame(f);},[restore,revision]);
 return {onScroll:(e:NativeSyntheticEvent<NativeScrollEvent>)=>{if(!enabled||!focused.current||restoring.current||loading.current)return;offset.current=Math.max(0,e.nativeEvent.contentOffset.y);writeNavigationView(key,offset.current);},
 onContentSizeChange:(_w:number,h:number)=>{height.current=h;restore();},
 reset:()=>{target.current=0;offset.current=0;restoring.current=false;if(enabled)writeNavigationView(key,0);}};
}
