import {useCallback,useRef,useState} from "react";
import {Alert,View} from "react-native";
import {router,useFocusEffect,useLocalSearchParams} from "expo-router";
import {colors,spacing} from "@leaguekick/design-tokens";
import {Screen} from "../../../src/components/ui/Screen";
import {Card} from "../../../src/components/ui/Card";
import {Button} from "../../../src/components/ui/Button";
import {AppText} from "../../../src/components/ui/AppText";
import {DataLoadingState} from "../../../src/components/ui/DataLoadingState";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";
import {useNetwork} from "../../../src/providers/NetworkProvider";
import {bookingApi,ownerApi,type BookingSeriesDetail} from "../../../src/lib/api";
import {recurringText} from "../../../src/lib/recurring-text";
import {formatBookingSlot} from "../../../src/lib/booking-confirm-display";
export default function SeriesScreen(){const {session}=useAuth();const p=useLocalSearchParams<{id:string;owner?:string}>();return <Content key={(session?.user.id??"anonymous")+":"+p.id+":"+p.owner}/>;}
function Content(){
 const p=useLocalSearchParams<{id:string;owner?:string;created?:string}>();
 const owner=p.owner==="1";const {session}=useAuth();const {language,t}=useLocale();const c=recurringText[language];
 const [data,setData]=useState<BookingSeriesDetail|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
 const generation=useRef(0);const lock=useRef(false);
 const {isOnline,reconnectVersion,apiReconnectVersion}=useNetwork();
 const [fresh,setFresh]=useState(false);const [loadedToken,setLoadedToken]=useState<string|null>(null);
 const token=session?.accessToken;
 const load=useCallback(async()=>{const serial=++generation.current;setFresh(false);if(!token||!p.id||!isOnline)return;
  try{const result=await bookingApi.series(token,p.id,owner);if(result.series.id!==p.id||result.bookings.some(b=>b.seriesId!==p.id||b.venueId!==result.series.venueId))throw Error("SERIES_SCOPE_MISMATCH");if(serial===generation.current){setData(result);setLoadedToken(token);setFresh(true);setError("");}}
  catch{if(serial===generation.current)setError(c.error);}
 },[token,p.id,owner,c.error,isOnline]);
 useFocusEffect(useCallback(()=>{void load();return()=>{generation.current++;setFresh(false);};},[load,reconnectVersion,apiReconnectVersion]));
 const safeData=loadedToken===token?data:null;
 const canWrite=fresh&&isOnline&&!busy&&Boolean(safeData);
 async function act(kind:"series"|"cancel"|"approve",id?:string){
  if(!token||lock.current||!canWrite)return;lock.current=true;setBusy(true);setFresh(false);setError("");
  try{if(kind==="series")await bookingApi.cancelSeries(token,p.id,owner);
   else if(id&&kind==="approve"&&owner)await ownerApi.confirmBooking(token,id);
   else if(id&&kind==="cancel"){if(owner)await ownerApi.cancelBooking(token,id);else await bookingApi.cancel(token,id);}
   await load();
  }catch{setFresh(false);setError(c.actionUncertain);}finally{lock.current=false;setBusy(false);}
 }
 function confirm(kind:"series"|"cancel"|"approve",id?:string){
  const title=kind==="series"?c.cancelSeries:kind==="approve"?c.confirmOne:c.cancelOne;
  const body=kind==="series"?c.cancelBody:kind==="approve"?c.approveBody:c.cancelSingleBody;
  Alert.alert(title,body,[{text:t("common.cancel"),style:"cancel"},{text:title,style:kind==="approve"?"default":"destructive",onPress:()=>void act(kind,id)}]);
 }
 const future=safeData?.bookings.filter(b=>b.status!=="CANCELLED"&&Date.parse(b.startsAt)>Date.now())??[];
 return <Screen showHeader>
  <AppText variant="title" weight="bold">{p.created==="1"?c.success:c.title}</AppText>
  <Button variant="secondary" label={c.refresh} disabled={busy} onPress={()=>void load()}/>
  {!isOnline||safeData&&!fresh?<AppText muted>{c.stale}</AppText>:null}
  {!safeData&&!error&&isOnline?<DataLoadingState variant="list"/>:null}
  {safeData?<Card style={{gap:spacing.sm}}>
   <AppText weight="bold">{safeData.bookings[0]?.venueName}</AppText>
   <AppText>{safeData.series.frequency==="DAILY"?c.daily:c.weekly} · {c.count}: {safeData.bookings.length}</AppText>
   <AppText weight="bold">{c.nonCancelledValue}: {safeData.bookings.filter(b=>b.status!=="CANCELLED").reduce((n,b)=>n+b.priceAfn,0)} AFN</AppText>
   <AppText variant="caption" muted forceLtr>{safeData.series.id}</AppText>
   {safeData.bookings.map(b=>{
     const canAct=b.status!=="CANCELLED"&&Date.parse(b.startsAt)>Date.now();
     return <View key={b.id} style={{gap:spacing.xs,borderTopWidth:1,borderColor:colors.border,paddingTop:spacing.sm}}>
       <AppText weight="semibold">{formatBookingSlot(b.startsAt,language,"Asia/Kabul")?.date} · {formatBookingSlot(b.startsAt,language,"Asia/Kabul")?.time} – {formatBookingSlot(b.endsAt,language,"Asia/Kabul")?.time}</AppText>
       <AppText>{b.priceAfn} AFN · {b.status==="CANCELLED"?c.cancelled:b.status==="PENDING"?c.pending:Date.parse(b.endsAt)<=Date.now()?`${c.confirmed} · ${c.ended}`:Date.parse(b.startsAt)<=Date.now()?`${c.confirmed} · ${c.active}`:c.confirmed}</AppText>
       {owner&&canAct&&b.status==="PENDING"?<Button label={c.confirmOne} disabled={!canWrite} onPress={()=>confirm("approve",b.id)}/>:null}
       {canAct?<Button variant="secondary" label={c.cancelOne} disabled={!canWrite} onPress={()=>confirm("cancel",b.id)}/>:null}
     </View>;
   })}
   {future.length?<Button variant="danger" label={c.cancelSeries} disabled={!canWrite} loading={busy} onPress={()=>confirm("series")}/>:<AppText muted>{c.noFuture}</AppText>}
  </Card>:null}
  {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}
  <Button variant="secondary" label={owner?c.back:t("booking.myBookings")} disabled={busy} onPress={()=>owner?router.back():router.replace("/bookings")}/>
 </Screen>;
}
