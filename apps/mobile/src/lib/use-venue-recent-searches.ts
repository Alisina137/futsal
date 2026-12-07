import AsyncStorage from "@react-native-async-storage/async-storage";
import {useCallback,useEffect,useRef,useState} from "react";
import {recentSearches,rememberSearch,removeRecentSearch,venueRecentSearchKey} from "./discovery-preferences";

/** The directory is keyed by account. Queue hydration and all mutations to avoid
 * overwriting saved searches during mount or out-of-order writes on rapid taps. */
export function useVenueRecentSearches(userId:string|undefined){
  const key=venueRecentSearchKey(userId);
  const [items,setItems]=useState<string[]>([]);
  const [failed,setFailed]=useState(false);
  const current=useRef<string[]>([]);
  const mounted=useRef(false);
  const queue=useRef<Promise<void>>(Promise.resolve());
  useEffect(()=>{
    let active=true;mounted.current=true;
    queue.current=queue.current.catch(()=>{}).then(async()=>{
      try{
        const raw=await AsyncStorage.getItem(key);
        if(active){current.current=recentSearches(raw);setItems(current.current);setFailed(false);}
      }catch{if(active)setFailed(true);}
    });
    return()=>{active=false;mounted.current=false;};
  },[key]);
  const mutate=useCallback((change:(previous:string[])=>string[])=>{
    queue.current=queue.current.catch(()=>{}).then(async()=>{
      const next=change(current.current);
      try{
        await AsyncStorage.setItem(key,JSON.stringify(next));
        current.current=next;
        if(mounted.current){setItems(next);setFailed(false);}
      }catch{if(mounted.current)setFailed(true);}
    });
  },[key]);
  return {items,failed,remember:(query:string)=>{if(query.trim())mutate(previous=>rememberSearch(previous,query));},
    remove:(query:string)=>mutate(previous=>removeRecentSearch(previous,query)),clear:()=>mutate(()=>[])};
}
