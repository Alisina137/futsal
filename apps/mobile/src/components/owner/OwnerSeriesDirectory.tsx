import {useCallback,useEffect,useRef,useState} from "react";
import {Platform,View} from "react-native";
import {router,useFocusEffect} from "expo-router";
import type {OwnerSeriesDirectoryQuery,OwnerSeriesDirectoryResponse} from "@leaguekick/contracts";
import {colors,spacing} from "@leaguekick/design-tokens";
import {ownerApi} from "../../lib/api";
import {recurringText} from "../../lib/recurring-text";
import {formatBookingSlot} from "../../lib/booking-confirm-display";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {useNetwork} from "../../providers/NetworkProvider";
import {Screen} from "../ui/Screen";
import {Card} from "../ui/Card";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {TextField} from "../ui/TextField";
import {DataLoadingState} from "../ui/DataLoadingState";

const scopes=["UPCOMING","PENDING","HISTORY","ALL"] as const;
export function OwnerSeriesDirectory({onBack}:{onBack:()=>void}){
 const {session}=useAuth();const token=session?.accessToken;
 const {language,t,isRTL}=useLocale();const c=recurringText[language];
 const {isOnline,reconnectVersion,apiReconnectVersion}=useNetwork();
 const [scope,setScope]=useState<OwnerSeriesDirectoryQuery["scope"]>("UPCOMING");
 const [search,setSearch]=useState("");const [q,setQ]=useState("");const [page,setPage]=useState(1);
 const [data,setData]=useState<OwnerSeriesDirectoryResponse|null>(null);
 const [loadedKey,setLoadedKey]=useState("");const [loading,setLoading]=useState(true);
 const [error,setError]=useState(false);const generation=useRef(0);
 const key=JSON.stringify([token,scope,q,page]);const safe=loadedKey===key&&isOnline?data:null;
 useEffect(()=>{const timer=setTimeout(()=>{setPage(1);setQ(search.trim());},300);return()=>clearTimeout(timer);},[search]);
 const load=useCallback(async()=>{
  const serial=++generation.current;setError(false);setLoading(true);
  if(!token||!isOnline){setData(null);setLoadedKey("");setLoading(false);return;}
  try{const result=await ownerApi.seriesDirectory(token,{scope,q,page,pageSize:15});
   if(serial===generation.current){if(result.page!==page)throw Error("SERIES_PAGE_MISMATCH");setData(result);setLoadedKey(key);}
  }catch{if(serial===generation.current){setData(null);setLoadedKey("");setError(true);}}
  finally{if(serial===generation.current)setLoading(false);}
 },[token,isOnline,scope,q,page,key]);
 useFocusEffect(useCallback(()=>{void load();return()=>{generation.current++;};},[load,reconnectVersion,apiReconnectVersion]));
 const labels={UPCOMING:c.upcoming,PENDING:c.pendingSeries,HISTORY:c.history,ALL:c.all};
 const fmt=new Intl.NumberFormat(language);
 const date=(value:string)=>formatBookingSlot(value,language,"Asia/Kabul")?.date??"";
 return <Screen embedded refreshing={loading&&Boolean(safe)} onRefresh={()=>void load()}>
  <Button label={c.back} variant="secondary" onPress={onBack}/>
  <AppText variant="title" weight="bold">{c.directory}</AppText>
  <TextField label={c.searchCustomer} value={search} onChangeText={setSearch} maxLength={100}/>
  <View style={{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",gap:spacing.xs}}>
   {scopes.map(value=><Button key={value} label={labels[value]} variant={scope===value?"primary":"secondary"} onPress={()=>{setPage(1);setScope(value);}}/>)}
  </View>
  {!isOnline?<Card><AppText>{c.stale}</AppText></Card>:null}
  {error?<Card><AppText style={{color:colors.danger}}>{c.error}</AppText><Button label={t("common.retry")} variant="secondary" onPress={()=>void load()}/></Card>:null}
  {loading&&!safe?<DataLoadingState variant="list"/>:null}
  {safe?.series.length===0&&!loading?<Card><AppText muted>{c.noSeries}</AppText></Card>:null}
  {safe?.series.map(item=><Card key={item.id} testID={`phase29-series-${item.id}`}>
   <AppText weight="bold" variant="bodyLarge">{item.customerName}</AppText>
   <AppText muted>{item.frequency==="DAILY"?c.daily:c.weekly} · {date(item.firstStartsAt)} – {date(item.lastStartsAt)}</AppText>
   <AppText>{c.count}: {fmt.format(item.total)} · {c.futureCount}: {fmt.format(item.future)}</AppText>
   <AppText>{c.pending}: {fmt.format(item.pending)} · {c.confirmed}: {fmt.format(item.confirmed)} · {c.cancelled}: {fmt.format(item.cancelled)}</AppText>
   {item.nextStartsAt?<AppText>{c.upcoming}: {date(item.nextStartsAt)} · {formatBookingSlot(item.nextStartsAt,language,"Asia/Kabul")?.time}</AppText>:null}
   <AppText weight="semibold">{c.nonCancelledValue}: {fmt.format(item.nonCancelledValueAfn)} AFN</AppText>
   <Button label={c.view} onPress={()=>router.push({pathname:Platform.OS==="web"?"/owner/booking-series":"/booking/series",params:{id:item.id,owner:"1"}})}/>
  </Card>)}
  {safe?<View style={{flexDirection:isRTL?"row-reverse":"row",gap:spacing.sm}}>
   <Button label={t("owner.phase3.previous")} disabled={page<=1||loading} variant="secondary" onPress={()=>setPage(n=>Math.max(1,n-1))} style={{flex:1}}/>
   <AppText>{fmt.format(page)}</AppText>
   <Button label={t("owner.phase3.next")} disabled={!safe.hasMore||loading} variant="secondary" onPress={()=>setPage(n=>n+1)} style={{flex:1}}/>
  </View>:null}
 </Screen>;
}
