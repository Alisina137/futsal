import {smartBack} from "../../../src/lib/smart-back";
import {useDraftBackGuard,useCompletedBack} from "../../../src/hooks/useSmartBackGuard";
import {useRef,useState} from "react";
import {View} from "react-native";
import {router,useLocalSearchParams} from "expo-router";
import {colors,spacing} from "@leaguekick/design-tokens";
import type {RecurringBookingPreview,RecurringBookingPlan,RecurringBookingCreate} from "@leaguekick/contracts";
import {Screen} from "../../../src/components/ui/Screen";
import {Card} from "../../../src/components/ui/Card";
import {Button} from "../../../src/components/ui/Button";
import {AppText} from "../../../src/components/ui/AppText";
import {TextField} from "../../../src/components/ui/TextField";
import {OwnerBookingDatePicker} from "../../../src/components/owner/OwnerBookingDatePicker";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";
import {bookingApi,ApiRequestError} from "../../../src/lib/api";
import {recurringText} from "../../../src/lib/recurring-text";
import {formatBookingSlot} from "../../../src/lib/booking-confirm-display";
import {addDays} from "../../../src/lib/timetable-calendar";
export default function RecurringScreen(){
 const {session}=useAuth();
 return <Content key={session?.user.id??"anonymous"}/>;
}
function Content(){
 const p=useLocalSearchParams<{areaId:string;startsAt:string;timeZone:string;venueName:string}>();
 const {session}=useAuth();const {language,isRTL,t}=useLocale();const c=recurringText[language];
 const first=formatBookingSlot(p.startsAt,language,p.timeZone);
 const [frequency,setFrequency]=useState<"DAILY"|"WEEKLY">("WEEKLY");
 const [endDate,setEndDate]=useState(()=>first?addDays(first.dayKey,7):"");
 const [note,setNote]=useState("");const [preview,setPreview]=useState<RecurringBookingPreview|null>(null);
 const [busy,setBusy]=useState(false);const [error,setError]=useState("");const [uncertain,setUncertain]=useState(false);
 useDraftBackGuard([frequency,endDate,note],!uncertain,busy);useCompletedBack(uncertain?"/bookings":undefined);
 const lock=useRef(false);const pending=useRef<RecurringBookingCreate|null>(null);
 const actor=useRef(session?.user.id);actor.current=session?.user.id;
 const plan:RecurringBookingPlan={areaId:p.areaId,startsAt:p.startsAt,frequency,endDate};
 const valid=Boolean(first&&p.areaId&&endDate&&first.dayKey<endDate);
 function reset(){setPreview(null);setError("");pending.current=null;}
 async function check(){
  if(!session||!valid||lock.current||uncertain)return;lock.current=true;setBusy(true);setError("");setPreview(null);
  const id=session.user.id;
  try{const result=await bookingApi.previewSeries(session.accessToken,plan);if(actor.current===id)setPreview(result);}
  catch{if(actor.current===id)setError(c.error);}finally{lock.current=false;setBusy(false);}
 }
 async function submit(){
  if(!session||!preview?.canBook||lock.current)return;
  const id=session.user.id;
  if(!pending.current)pending.current={...plan,note,expectedBookingMode:preview.bookingMode,quotes:preview.occurrences.map(s=>({startsAt:s.startsAt,endsAt:s.endsAt!,priceAfn:s.priceAfn!})),idempotencyKey:"series-"+Date.now()+"-"+Math.random().toString(36).slice(2)};
  lock.current=true;setBusy(true);setError("");
  try{const result=await bookingApi.createSeries(session.accessToken,pending.current);if(actor.current===id)router.replace({pathname:"/booking/series",params:{id:result.series.id,created:"1"}});}
  catch(e){if(actor.current!==id)return;if(e instanceof ApiRequestError&&e.isTransient){setUncertain(true);setError(c.ambiguous);}else if(e instanceof ApiRequestError&&["BOOKING_QUOTE_CHANGED","SERIES_SLOT_UNAVAILABLE"].includes(e.code)){setUncertain(false);reset();setError(c.conflict);}else setError(c.error);}
  finally{lock.current=false;setBusy(false);}
 }
 return <Screen showHeader>
  <AppText variant="title" weight="bold">{c.title}</AppText>
  <Card style={{gap:spacing.sm}}>
   <AppText weight="bold">{p.venueName}</AppText><AppText>{c.start}: {first?.date} · {first?.time}</AppText>
   <View style={{flexDirection:isRTL?"row-reverse":"row",gap:spacing.sm}}>
    <Button style={{flex:1}} variant={frequency==="DAILY"?"primary":"secondary"} label={c.daily} disabled={busy||uncertain} onPress={()=>{setFrequency("DAILY");reset();}}/>
    <Button style={{flex:1}} variant={frequency==="WEEKLY"?"primary":"secondary"} label={c.weekly} disabled={busy||uncertain} onPress={()=>{setFrequency("WEEKLY");reset();}}/>
   </View>
   {busy||uncertain?<AppText>{c.end}: {endDate}</AppText>:<OwnerBookingDatePicker label={c.end} value={endDate} testID="recurring-end-date" onChange={value=>{setEndDate(value);reset();}}/>}
   <AppText muted variant="caption">{c.limit}</AppText>
   <TextField label={c.note} value={note} editable={!busy&&!uncertain} maxLength={500} onChangeText={value=>{setNote(value);pending.current=null;}}/>
   <Button label={c.preview} loading={busy&&!preview} disabled={!valid||busy||uncertain} onPress={()=>void check()}/>
  </Card>
  {preview?<Card style={{gap:spacing.sm}}>
    <AppText weight="bold">{c.count}: {preview.occurrences.length}</AppText>
    {preview.occurrences.map(s=><View key={s.startsAt} style={{gap:2,borderBottomWidth:1,borderColor:colors.border,paddingBottom:spacing.sm}}>
      <AppText weight="semibold">{formatBookingSlot(s.startsAt,language,preview.timeZone)?.date} · {formatBookingSlot(s.startsAt,language,preview.timeZone)?.time}{s.endsAt?" – "+formatBookingSlot(s.endsAt,language,preview.timeZone)?.time:""}</AppText>
      <AppText style={{color:s.available?colors.success:colors.danger}}>{s.available?c.available+" · "+s.priceAfn+" AFN":c.unavailable}</AppText>
    </View>)}
    <AppText weight="bold">{c.total}: {preview.totalAfn===null?"—":preview.totalAfn+" AFN"}</AppText>
    <AppText muted>{preview.bookingMode==="APPROVAL"?c.approval:c.instant}</AppText>
    <Button label={uncertain?c.retry:c.confirm} disabled={!preview.canBook||busy} loading={busy} onPress={()=>void submit()}/>
  </Card>:null}
  {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}
  {uncertain?<Button variant="secondary" label={t("booking.myBookings")} onPress={()=>router.replace("/bookings")}/>:null}
  <Button variant="secondary" label={c.back} disabled={busy} onPress={()=>smartBack()}/>
 </Screen>;
}
