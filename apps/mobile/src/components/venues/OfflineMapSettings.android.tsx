import {useCallback,useState} from "react";
import {View,StyleSheet,Alert,TextInput} from "react-native";
import {useFocusEffect} from "expo-router";
import Ionicons from "@expo/vector-icons/Ionicons";
import {colors} from "@leaguekick/design-tokens";
import {catalog,regionName,type MapRegion} from "../../lib/offline-map-model";
import {downloadMap,installedMaps,removeMap} from "../../lib/offline-map-storage";
import {useLocale} from "../../providers/LocaleProvider";
import {Screen} from "../ui/Screen";import {AppText} from "../ui/AppText";import {Button} from "../ui/Button";import {Card} from "../ui/Card";
export function OfflineMapSettings(){
 const {t,language,isRTL}=useLocale();const [saved,setSaved]=useState<MapRegion[]>([]),[query,setQuery]=useState(""),[busy,setBusy]=useState<string|null>(null),[progress,setProgress]=useState(0),[error,setError]=useState(false);
 const refresh=useCallback(async()=>{setSaved(await installedMaps());},[]);
 useFocusEffect(useCallback(()=>{void refresh().catch(()=>setError(true));},[refresh]));
 async function get(id:string){if(busy)return;setBusy(id);setError(false);setProgress(0);try{await downloadMap(id,setProgress);await refresh();}catch{setError(true);}finally{setBusy(null);}}
 function remove(id:string){Alert.alert(t("offlineMaps.remove"),t("offlineMaps.removeConfirm"),[{text:t("common.cancel"),style:"cancel"},{text:t("offlineMaps.remove"),style:"destructive",onPress:()=>{void removeMap(id).then(refresh).catch(()=>setError(true));}}]);}
 const mb=(n:number)=>(n/1_000_000).toFixed(1)+" MB";
 const installed=new Set(saved.map(r=>r.id));
 const rows=catalog.regions.filter(r=>regionName(r,language).toLocaleLowerCase().includes(query.trim().toLocaleLowerCase())||r.name.toLowerCase().includes(query.trim().toLowerCase()));
 const row=(r:MapRegion,bundled=false)=><View key={r.id} style={[styles.row,{flexDirection:isRTL?"row-reverse":"row"}]}><Ionicons name="map-outline" size={24} color={colors.primary}/><View style={{flex:1,gap:3}}><AppText weight="semibold">{regionName(r,language)}</AppText><AppText variant="caption" muted>{mb(r.bytes)} · {bundled||installed.has(r.id)?t("offlineMaps.localReady"):t("offlineMaps.notDownloaded")}</AppText>{busy===r.id?<View style={styles.track}><View style={[styles.progress,{width:`${Math.round(progress*100)}%`}]}/></View>:null}</View>{bundled?<Ionicons name="checkmark-circle" color={colors.success} size={24}/>:installed.has(r.id)?<Button variant="secondary" label={t("offlineMaps.remove")} disabled={busy!==null} onPress={()=>remove(r.id)}/>:<Button variant="secondary" disabled={busy!==null} label={busy===r.id?Math.round(progress*100)+"%":t("offlineMaps.download")} onPress={()=>void get(r.id)}/>}</View>;
 return <Screen showHeader publicNav style={{paddingHorizontal:12,gap:12}}><AppText variant="title" weight="bold">{t("offlineMaps.title")}</AppText><AppText muted variant="caption">{t("offlineMaps.description")}</AppText><Card style={{gap:8,padding:12}}><AppText weight="bold">{t("offlineMaps.storage")} · {mb(catalog.bundled.bytes+saved.reduce((sum,r)=>sum+r.bytes,0))}</AppText>{row(catalog.bundled,true)}</Card>
 {error?<Card><AppText style={{color:colors.danger}}>{t("offlineMaps.error")}</AppText><Button variant="secondary" label={t("common.retry")} onPress={()=>void refresh().catch(()=>setError(true))}/></Card>:null}
 <TextInput style={[styles.search,{textAlign:isRTL?"right":"left"}]} value={query} onChangeText={setQuery} placeholder={t("offlineMaps.search")} placeholderTextColor={colors.textMuted} accessibilityLabel={t("offlineMaps.search")}/>
 <Card style={{gap:0,padding:8}}>{rows.map(r=>row(r))}</Card><AppText muted variant="caption">© OpenStreetMap contributors (ODbL) · BBBike · geoBoundaries (CC BY 4.0)</AppText><AppText muted variant="caption">{t("offlineMaps.onlineBooking")}</AppText></Screen>;
}
const styles=StyleSheet.create({row:{alignItems:"center",minHeight:70,gap:8,paddingVertical:8,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.border},search:{minHeight:44,paddingHorizontal:12,borderWidth:1,borderColor:colors.border,borderRadius:10,color:colors.text,backgroundColor:colors.surface},track:{height:6,backgroundColor:colors.surfaceMuted,borderRadius:5},progress:{height:6,borderRadius:5,backgroundColor:colors.primary}});
