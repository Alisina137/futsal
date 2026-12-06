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
import {bookingApi,ownerApi,type BookingSeriesDetail} from "../../../src/lib/api";
import {recurringText} from "../../../src/lib/recurring-text";
import {formatBookingSlot} from "../../../src/lib/booking-confirm-display";
export default function SeriesScreen(){const {session}=useAuth();const p=useLocalSearchParams<{id:string;owner?:string}>();return <Content key={(session?.user.id??"anonymous")+":"+p.id+":"+p.owner}/>;}
function Content(){
 const p=useLocalSearchParams<{id:string;owner?:string;created?:string}>();
 const owner=p.owner==="1";const {session}=useAuth();const {language,t}=useLocale();const c=recurringText[language];
 const [data,setData]=useState<BookingSeriesDetail|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
 const generation=useRef(0);const lock=useRef(false);
 const token=session?.accessToken;
 const load=useCallback(async()=>{const serial=++generation.current;if(!token||!p.id)return;
  try{const result=await bookingApi.series(token,p.id,owner);if(serial===generation.current){setData(result);setError("");}}
  catch{if(serial===generation.current)setError(c.error);}
 },[token,p.id,owner,c.error]);
 useFocusEffect(useCallback(()=>{void load();return()=>{generation.current++;};},[load]));
 async function act(kind:"series"|"cancel"|"approve",id?:string){
  if(!token||lock.current)return;lock.current=true;setBusy(true);setError("");
  try{if(kind==="series")await bookingApi.cancelSeries(token,p.id,owner);
   else if(id&&kind==="approve"&&owner)await ownerApi.confirmBooking(token,id);
   else if(id&&kind==="cancel"){if(owner)await ownerApi.cancelBooking(token,id);else await bookingApi.cancel(token,id);}
   await load();
  }catch{setError(c.error);}finally{lock.current=false;setBusy(false);}
 }
 function confirm(kind:"series"|"cancel"|"approve",id?:string){
  const title=kind==="series"?c.cancelSeries:kind==="approve"?c.confirmOne:c.cancelOne;
  const body=kind==="series"?c.cancelBody:kind==="approve"?c.approveBody:c.cancelSingleBody;
  Alert.alert(title,body,[{text:t("common.cancel"),style:"cancel"},{text:title,style:kind==="approve"?"default":"destructive",onPress:()=>void act(kind,id)}]);
 }
 const future=data?.bookings.filter(b=>b.status!=="CANCELLED"&&Date.parse(b.startsAt)>Date.now())??[];
 return <Screen showHeader>
  <AppText variant="title" weight="bold">{p.created==="1"?c.success:c.title}</AppText>
  <Button variant="secondary" label={c.refresh} disabled={busy} onPress={()=>void load()}/>
  {!data&&!error?<DataLoadingState variant="list"/>:null}
  {data?<Card style={{gap:spacing.sm}}>
   <AppText weight="bold">{data.bookings[0]?.venueName}</AppText>
   <AppText>{data.series.frequency==="DAILY"?c.daily:c.weekly} · {c.count}: {data.bookings.length}</AppText>
   <AppText weight="bold">{c.total}: {data.bookings.filter(b=>b.status!=="CANCELLED").reduce((n,b)=>n+b.priceAfn,0)} AFN</AppText>
   <AppText variant="caption" muted forceLtr>{data.series.id}</AppText>
   {data.bookings.map(b=>{
     const canAct=b.status!=="CANCELLED"&&Date.parse(b.startsAt)>Date.now();
     return <View key={b.id} style={{gap:spacing.xs,borderTopWidth:1,borderColor:colors.border,paddingTop:spacing.sm}}>
       <AppText weight="semibold">{formatBookingSlot(b.startsAt,language,"Asia/Kabul")?.date} · {formatBookingSlot(b.startsAt,language,"Asia/Kabul")?.time} – {formatBookingSlot(b.endsAt,language,"Asia/Kabul")?.time}</AppText>
       <AppText>{b.priceAfn} AFN · {b.status==="CANCELLED"?c.cancelled:b.status==="PENDING"?c.pending:Date.parse(b.endsAt)<=Date.now()?c.completed:c.confirmed}</AppText>
       {owner&&canAct&&b.status==="PENDING"?<Button label={c.confirmOne} disabled={busy} onPress={()=>confirm("approve",b.id)}/>:null}
       {canAct?<Button variant="secondary" label={c.cancelOne} disabled={busy} onPress={()=>confirm("cancel",b.id)}/>:null}
     </View>;
   })}
   {future.length?<Button variant="danger" label={c.cancelSeries} disabled={busy} loading={busy} onPress={()=>confirm("series")}/>:<AppText muted>{c.noFuture}</AppText>}
  </Card>:null}
  {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}
  <Button variant="secondary" label={owner?c.back:t("booking.myBookings")} disabled={busy} onPress={()=>owner?router.back():router.replace("/bookings")}/>
 </Screen>;
}
