import type {NearbyVenueDto} from "@leaguekick/contracts";
import {Camera,Map as NativeMap,Marker,type CameraRef} from "@maplibre/maplibre-react-native";
import {useFocusEffect,router} from "expo-router";
import {useCallback,useMemo,useRef,useEffect,useState} from "react";
import {StyleSheet,View,Pressable} from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import {bestRegion,regionName,validPoint,type Point,type MapRegion} from "../../lib/offline-map-model";
import {prepareMapArchive,installedMaps,nativeMapStartup} from "../../lib/offline-map-storage";
import {localPmtilesUrl} from "../../lib/prepare-local-map";
import {NearbyVenuesMap as OnlineMap} from "./NearbyVenuesMap";
import {useLocale} from "../../providers/LocaleProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {useMapScrollIsolation} from "../ui/ScrollInteractionContext";
type Props={position:Point;venues:NearbyVenueDto[];onSelect:(id:string)=>void;onFailed:()=>void;onReady:()=>void;maxPins?:number;showOrigin?:boolean;};
function styleFor(uri:string){
 const fill=(id:string,layer:string,color:string,minzoom=0)=>({id,type:"fill",source:"local","source-layer":layer,minzoom,paint:{"fill-color":color}});
 const line=(id:string,layer:string,color:string,width:unknown,minzoom=0)=>({id,type:"line",source:"local","source-layer":layer,minzoom,layout:{"line-cap":"round","line-join":"round"},paint:{"line-color":color,"line-width":width}});
 return JSON.stringify({version:8,sources:{local:{type:"vector",url:localPmtilesUrl(uri),attribution:"© OpenStreetMap contributors · BBBike"}},layers:[
 {id:"background",type:"background",paint:{"background-color":"#f2efe7"}},
 fill("land","land","#e7ebdb"),fill("landuse","land_use","#e1eadb"),fill("sites","sites","#e5e8e0"),
 fill("water","water_polygons","#a8d6ed"),line("streams","water_lines","#8ac7e4",1.5),
 fill("buildings","buildings","#d8cfc3",13),
 line("roads-outline","streets","#c5bdb2",["interpolate",["linear"],["zoom"],8,.5,14,4,18,13]),
 line("roads","streets","#ffffff",["interpolate",["linear"],["zoom"],8,.2,14,2.5,18,10]),
 {...line("road-major","streets","#f8d49b",["interpolate",["linear"],["zoom"],6,.6,14,2.8,18,10]),filter:["in",["get","kind"],["literal",["motorway","trunk","primary","secondary"]]]},
 line("rail","railways","#9fa5a9",1,10),line("boundaries","boundaries","#aab0a4",.8)]});
}
export function NearbyVenuesMap(props:Props){
 const {position,venues,onSelect,onReady,maxPins=10,showOrigin=true}=props;
 const {t,language,isRTL}=useLocale();const [downloads,setDownloads]=useState<MapRegion[]>([]);
 const [checked,setChecked]=useState(false);const [focused,setFocused]=useState(false);const [selectedGroup,setSelectedGroup]=useState<NearbyVenueDto[]>([]);
 useFocusEffect(useCallback(()=>{let live=true;setFocused(true);setChecked(false);void installedMaps().then(rows=>{if(live){setDownloads(rows);setChecked(true);}}).catch(()=>{if(live)setChecked(true);});return()=>{live=false;setFocused(false);};},[]));
 const camera=useRef<CameraRef>(null);
 const gesture=useMapScrollIsolation();
 const region=checked&&focused?bestRegion(position,downloads):null;
 const [prepared,setPrepared]=useState<{id:string;uri:string}|null>(null);
 const [failedRegion,setFailedRegion]=useState<string|null>(null);
 const [loaded,setLoaded]=useState(false);
 const startupToken=useRef<symbol|null>(null);
 const fullyRendered=useRef(false);
 const finishStartup=useCallback(()=>{const token=startupToken.current;if(token){startupToken.current=null;void nativeMapStartup.finish(token).catch(()=>{});}},[]);
 const readyCallback=useRef(onReady);readyCallback.current=onReady;
 const onRendered=useCallback(()=>{if(fullyRendered.current)return;fullyRendered.current=true;setLoaded(true);finishStartup();readyCallback.current();},[finishStartup]);
 const failNative=useCallback(()=>{gesture.release();if(region)setFailedRegion(region.id);},[region?.id,gesture.release]);
 useEffect(()=>{
  let active=true;setPrepared(null);setLoaded(false);fullyRendered.current=false;setSelectedGroup([]);
  if(region&&focused&&checked&&failedRegion!==region.id){
   void prepareMapArchive(region).then(async uri=>{
    if(!active)return;
    const token=await nativeMapStartup.begin();
    if(!active){if(token)await nativeMapStartup.finish(token);return;}
    if(!token){setFailedRegion(region.id);return;}
    startupToken.current=token;setPrepared({id:region.id,uri});
   }).catch(()=>{if(active)setFailedRegion(region.id);});
  }
  return()=>{active=false;finishStartup();gesture.release();};
 },[region?.id,focused,checked,failedRegion,gesture.release,finishStartup]);
 const uri=prepared&&prepared.id===region?.id&&focused&&checked&&failedRegion!==region?.id?prepared.uri:null;
 const style=useMemo(()=>uri?styleFor(uri):null,[uri]);
 // Do not call the native camera before its style/viewport is ready.
 useEffect(()=>{if(uri&&loaded&&validPoint(position))camera.current?.jumpTo({center:[position.longitude,position.latitude],zoom:13});},[position.longitude,position.latitude,uri,loaded]);
 useEffect(()=>{if(!uri||loaded)return;const timeout=setTimeout(failNative,15000);return()=>clearTimeout(timeout);},[uri,loaded,failNative]);
 const groups=useMemo(()=>{const map=new globalThis.Map<string,NearbyVenueDto[]>();for(const v of venues.filter(validPoint).slice(0,Math.min(25,Math.max(1,maxPins)))){const key=v.latitude.toFixed(5)+":"+v.longitude.toFixed(5);const old=map.get(key)??[];old.push(v);map.set(key,old);}return [...map.values()];},[venues,maxPins]);
 if(!focused||!checked||(region&&!style&&failedRegion!==region.id))return <View style={{gap:8}}><AppText variant="caption" muted>{t("offlineMaps.checking")}</AppText></View>;
 if(!region||!style)return <View style={{gap:8}}>
   <Button variant="secondary" label={t("offlineMaps.title")} onPress={()=>router.push("/venues/offline-maps")}/>
   <AppText variant="caption" muted>{t(region&&failedRegion===region.id?"offlineMaps.localFallback":"offlineMaps.onlineFallback")}</AppText>
   {region&&failedRegion===region.id?<Button variant="secondary" label={t("offlineMaps.retryLocal")} onPress={()=>{void nativeMapStartup.retry().then(ok=>{if(ok)setFailedRegion(null);}).catch(()=>{});}}/>:null}
   <OnlineMap {...props}/>
 </View>;
 return <View testID="nearby-venues-map" style={{gap:6}}>
   <View style={[styles.header,{flexDirection:isRTL?"row-reverse":"row"}]}><Ionicons name="checkmark-circle" size={18} color={colors.success}/><AppText variant="caption" weight="semibold" style={{flex:1}}>{regionName(region,language)} · {t("offlineMaps.localReady")}</AppText><Pressable accessibilityRole="button" onPress={()=>router.push("/venues/offline-maps")} style={styles.action}><AppText variant="caption" weight="semibold" style={{color:colors.primary}}>{t("offlineMaps.title")}</AppText></Pressable></View>
   <View style={styles.frame} collapsable={false} {...gesture.touchHandlers}>
    <NativeMap key={region.id} style={{flex:1}} mapStyle={style}
      onRegionWillChange={event=>gesture.regionChanging(event.nativeEvent.userInteraction)}
      onRegionIsChanging={event=>gesture.regionChanging(event.nativeEvent.userInteraction)}
      onRegionDidChange={gesture.regionFinished}
      onDidFinishRenderingMapFully={onRendered} onDidFailLoadingMap={failNative}>
      <Camera ref={camera} initialViewState={{center:[position.longitude,position.latitude],zoom:13}}/>
      {showOrigin?<Marker id="origin" lngLat={[position.longitude,position.latitude]}><View style={styles.origin}/></Marker>:null}
      {groups.map(group=>{const v=group[0]!;return <Marker key={v.id} id={v.id} lngLat={[v.longitude,v.latitude]} anchor="bottom" onPress={()=>{if(group.length===1){setSelectedGroup([]);onSelect(v.id);}else setSelectedGroup(group);}}><View style={styles.pin}><Ionicons name="football-outline" color={colors.primary} size={17}/><AppText numberOfLines={2} variant="caption" weight="semibold" style={{maxWidth:100}}>{group.length>1?String(group.length):v.name}</AppText></View></Marker>;})}
    </NativeMap>
   </View>
   {selectedGroup.length>1?<View style={{gap:4}}>{selectedGroup.filter(v=>venues.some(row=>row.id===v.id)).map(v=><Pressable key={v.id} accessibilityRole="button" onPress={()=>{setSelectedGroup([]);onSelect(v.id);}} style={styles.action}><AppText>{v.name}</AppText></Pressable>)}</View>:null}
   <AppText variant="caption" muted>© OpenStreetMap contributors · BBBike · geoBoundaries</AppText>
 </View>;
}
const styles=StyleSheet.create({header:{alignItems:"center",gap:6},action:{minHeight:44,justifyContent:"center",paddingHorizontal:6},frame:{height:420,borderRadius:12,overflow:"hidden",backgroundColor:"#e7ebdb"},pin:{backgroundColor:"white",borderWidth:1.5,borderColor:colors.primary,borderRadius:8,padding:5,flexDirection:"row",alignItems:"center",gap:4,maxWidth:145},origin:{width:18,height:18,borderRadius:9,backgroundColor:colors.primary,borderColor:"white",borderWidth:3}});
