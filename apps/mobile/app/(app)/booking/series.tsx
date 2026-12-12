import {smartBack} from "../../../src/lib/smart-back";
import {useCallback,useRef,useState} from "react";
import {AppState,Modal,View,ScrollView,StyleSheet} from "react-native";
import {router,useFocusEffect,useLocalSearchParams} from "expo-router";
import type {BookingDto,SeriesOccurrenceAction} from "@leaguekick/contracts";
import {colors,spacing,radius} from "@leaguekick/design-tokens";
import {Screen} from "../../../src/components/ui/Screen";
import {Card} from "../../../src/components/ui/Card";
import {Button} from "../../../src/components/ui/Button";
import {AppText} from "../../../src/components/ui/AppText";
import {TextField} from "../../../src/components/ui/TextField";
import {DataLoadingState} from "../../../src/components/ui/DataLoadingState";
import {useAuth} from "../../../src/providers/AuthProvider";
import {useLocale} from "../../../src/providers/LocaleProvider";
import {useNetwork} from "../../../src/providers/NetworkProvider";
import {ApiRequestError,bookingApi,type BookingSeriesDetail} from "../../../src/lib/api";
import {recurringText} from "../../../src/lib/recurring-text";
import {formatBookingSlot} from "../../../src/lib/booking-confirm-display";

type Reviewed={token:string;generation:number;action:SeriesOccurrenceAction["action"];occurrences:SeriesOccurrenceAction["occurrences"];allFuture:boolean};
function eligible(b:BookingDto,now=Date.now()):b is BookingDto&{status:"PENDING"|"CONFIRMED"}{
 return (b.status==="PENDING"||b.status==="CONFIRMED")&&Date.parse(b.startsAt)>now;
}
export default function SeriesScreen(){return <SeriesContent/>;}
export function OwnerSeriesScreen(){return <SeriesContent embedded/>;}
function SeriesContent({embedded=false}:{embedded?:boolean}){const {session}=useAuth();const p=useLocalSearchParams<{id:string;owner?:string}>();return <Content embedded={embedded} key={(session?.user.id??"anonymous")+":"+p.id+":"+p.owner}/>;}
function Content({embedded}:{embedded:boolean}){
 const p=useLocalSearchParams<{id:string;owner?:string;created?:string}>();
 const owner=embedded||p.owner==="1";const {session}=useAuth();const {language,t,isRTL}=useLocale();const c=recurringText[language];
 const [data,setData]=useState<BookingSeriesDetail|null>(null);const [busy,setBusy]=useState(false);const [error,setError]=useState("");
 const [selected,setSelected]=useState<string[]>([]);const [decision,setDecision]=useState<Reviewed|null>(null);const [reason,setReason]=useState("");
 const generation=useRef(0);const lock=useRef(false);const focus=useRef(false);const dialog=useRef(false);
 const {isOnline,reconnectVersion,apiReconnectVersion}=useNetwork();
 const [fresh,setFresh]=useState(false);const [loadedToken,setLoadedToken]=useState<string|null>(null);
 const token=session?.accessToken;const actor=useRef(token);actor.current=token;
 const online=useRef(isOnline);online.current=isOnline;
 const load=useCallback(async(afterWrite=false)=>{if(lock.current&&!afterWrite)return;
  const serial=++generation.current;setFresh(false);setSelected([]);setDecision(null);dialog.current=false;setReason("");
  if(!token||!p.id||!isOnline||!focus.current)return;
  try{const result=await bookingApi.series(token,p.id,owner);
   if(result.series.id!==p.id||result.bookings.some(b=>b.seriesId!==p.id||b.venueId!==result.series.venueId))throw Error("SERIES_SCOPE_MISMATCH");
   if(serial===generation.current&&actor.current===token&&focus.current){setData(result);setLoadedToken(token);setFresh(true);setError("");}
  }catch{if(serial===generation.current&&actor.current===token)setError(c.error);}
 },[token,p.id,owner,c.error,isOnline]);
 useFocusEffect(useCallback(()=>{
  focus.current=true;void load();
  const sub=AppState.addEventListener("change",state=>{
   if(state!=="active"){generation.current++;setFresh(false);setDecision(null);setSelected([]);dialog.current=false;}
   else if(!lock.current)void load();
  });
  return()=>{focus.current=false;generation.current++;setFresh(false);setDecision(null);setSelected([]);dialog.current=false;sub.remove();};
 },[load,reconnectVersion,apiReconnectVersion]));
 const safeData=loadedToken===token?data:null;
 const canWrite=fresh&&isOnline&&!busy&&Boolean(safeData);
 const future=safeData?.bookings.filter(b=>eligible(b))??[];
 const selection=future.filter(b=>selected.includes(b.id));
 const selectedValue=selection.reduce((n,b)=>n+b.priceAfn,0);
 const fmt=new Intl.NumberFormat(language);
 const date=(b:BookingDto)=>formatBookingSlot(b.startsAt,language,"Asia/Kabul")?.date;
 const time=(value:string)=>formatBookingSlot(value,language,"Asia/Kabul")?.time;
 function review(action:Reviewed["action"],ids:string[],allFuture=false){
  if(!token||!canWrite||lock.current||dialog.current||!ids.length)return;
  const rows=future.filter(b=>ids.includes(b.id));
  if(rows.length!==ids.length||(action==="APPROVE"&&(!owner||rows.some(b=>b.status!=="PENDING")))){setError(c.reviewSelection);return;}
  dialog.current=true;setReason("");setError("");
  setDecision({token,generation:generation.current,action,allFuture,occurrences:rows.map(b=>({id:b.id,expectedStatus:b.status}))});
 }
 function closeDecision(){if(lock.current)return;dialog.current=false;setDecision(null);setReason("");}
 async function act(){
  if(!decision||!token||lock.current||!canWrite||actor.current!==decision.token||!online.current||!focus.current||decision.generation!==generation.current)return;
  if(decision.occurrences.some(row=>!future.some(b=>b.id===row.id&&b.status===row.expectedStatus&&eligible(b)))){closeDecision();setFresh(false);setError(c.reviewSelection);return;}
  const request:SeriesOccurrenceAction={action:decision.action,occurrences:decision.occurrences,...(decision.action==="CANCEL"&&reason.trim()?{reason:reason.trim()}:{})};
  lock.current=true;setBusy(true);setFresh(false);setError("");
  try{
   await bookingApi.actOnSeriesOccurrences(token,p.id,owner,request);
   if(actor.current===token&&focus.current){setDecision(null);dialog.current=false;await load(true);}
  }catch(cause){
   if(actor.current===token&&focus.current){setDecision(null);setSelected([]);dialog.current=false;setFresh(false);setError(cause instanceof ApiRequestError&&cause.code==="SERIES_SELECTION_CHANGED"?c.reviewSelection:c.actionUncertain);}
  }finally{lock.current=false;setBusy(false);}
 }
 const reviewed=decision?safeData?.bookings.filter(b=>decision.occurrences.some(row=>row.id===b.id))??[]:[];
 const reviewVisible=Boolean(decision&&decision.token===token&&decision.generation===generation.current&&isOnline&&safeData);
 const policies=Array.from(new Set(reviewed.map(b=>b.cancellationPolicySnapshot.trim()).filter(Boolean)));
 return <Screen showHeader={!embedded} embedded={embedded}>
  <AppText variant="title" weight="bold">{p.created==="1"?c.success:c.title}</AppText>
  <Button variant="secondary" label={c.refresh} disabled={busy} onPress={()=>void load()}/>
  {!isOnline||safeData&&!fresh?<AppText muted>{c.stale}</AppText>:null}
  {!safeData&&!error&&isOnline?<DataLoadingState variant="list"/>:null}
  {safeData?<Card style={{gap:spacing.sm}}>
   <AppText weight="bold">{safeData.bookings[0]?.venueName}</AppText>
   <AppText>{safeData.series.frequency==="DAILY"?c.daily:c.weekly} · {c.count}: {fmt.format(safeData.bookings.length)}</AppText>
   <AppText weight="bold">{c.nonCancelledValue}: {fmt.format(safeData.bookings.filter(b=>b.status!=="CANCELLED").reduce((n,b)=>n+b.priceAfn,0))} AFN</AppText>
   {future.length?<View style={{gap:spacing.xs}}>
    <AppText weight="semibold">{c.selected}: {fmt.format(selection.length)} · {c.selectedValue}: {fmt.format(selectedValue)} AFN</AppText>
    <Button label={c.selectFuture} disabled={!canWrite} variant="secondary" onPress={()=>setSelected(future.map(b=>b.id))}/>
    <Button label={c.clearSelection} disabled={!selection.length||busy} variant="ghost" onPress={()=>setSelected([])}/>
    {owner?<Button label={c.approveSelected} disabled={!canWrite||!selection.length||selection.some(b=>b.status!=="PENDING")} onPress={()=>review("APPROVE",selection.map(b=>b.id))}/>:null}
    <Button label={c.cancelSelected} disabled={!canWrite||!selection.length} variant="secondary" onPress={()=>review("CANCEL",selection.map(b=>b.id))}/>
   </View>:null}
   {safeData.bookings.map(b=>{
     const canAct=eligible(b);const checked=selected.includes(b.id)&&canAct;
     return <View key={b.id} style={{gap:spacing.xs,borderTopWidth:1,borderColor:colors.border,paddingTop:spacing.sm}}>
       <AppText weight="semibold">{date(b)} · {time(b.startsAt)} – {time(b.endsAt)}</AppText>
       <AppText>{fmt.format(b.priceAfn)} AFN · {b.status==="CANCELLED"?c.cancelled:b.status==="PENDING"?c.pending:Date.parse(b.endsAt)<=Date.now()?`${c.confirmed} · ${c.ended}`:Date.parse(b.startsAt)<=Date.now()?`${c.confirmed} · ${c.active}`:c.confirmed}</AppText>
       {b.status==="CANCELLED"&&b.cancellationReason?<AppText muted>{c.reasonRecorded}: {b.cancellationReason}</AppText>:null}
       {canAct?<Button testID={`phase29-select-${b.id}`} label={checked?c.selected:c.select} variant={checked?"primary":"secondary"} disabled={!canWrite} onPress={()=>setSelected(current=>current.includes(b.id)?current.filter(id=>id!==b.id):[...current,b.id])}/>:null}
       {owner&&canAct&&b.status==="PENDING"?<Button label={c.confirmOne} disabled={!canWrite} onPress={()=>review("APPROVE",[b.id])}/>:null}
       {canAct?<Button variant="secondary" label={c.cancelOne} disabled={!canWrite} onPress={()=>review("CANCEL",[b.id])}/>:null}
     </View>;
   })}
   {future.length?<Button variant="danger" label={c.cancelSeries} disabled={!canWrite} onPress={()=>review("CANCEL",future.map(b=>b.id),true)}/>:<AppText muted>{c.noFuture}</AppText>}
  </Card>:null}
  {error?<AppText accessibilityRole="alert" style={{color:colors.danger}}>{error}</AppText>:null}
  <Button variant="secondary" label={owner?c.back:t("booking.myBookings")} disabled={busy} onPress={()=>embedded?router.replace("/owner/bookings"):owner?smartBack():router.replace("/bookings")}/>
  <Modal transparent visible={reviewVisible} onRequestClose={closeDecision} animationType="fade">
   <View style={styles.overlay}><Card style={styles.dialog}>
    <AppText variant="bodyLarge" weight="bold">{decision?.action==="APPROVE"?c.approveSelected:decision?.allFuture?c.cancelSeries:c.cancelSelected}</AppText>
    <AppText>{decision?.action==="APPROVE"?c.approveSelectedBody:decision?.allFuture?c.cancelBody:c.cancelSelectedBody}</AppText>
    {decision?.allFuture?<AppText muted>{c.allFutureReview}</AppText>:null}
    <AppText weight="semibold">{c.selected}: {fmt.format(reviewed.length)}</AppText>
    <ScrollView style={{maxHeight:220}}>
     {reviewed.map(b=><AppText key={b.id} style={{paddingVertical:spacing.xs}}>{date(b)} · {time(b.startsAt)} · {fmt.format(b.priceAfn)} AFN</AppText>)}
     {decision?.action==="CANCEL"?<View style={{gap:spacing.xs,paddingVertical:spacing.sm}}><AppText weight="semibold">{c.savedPolicy}</AppText><AppText muted>{c.policyExplanation}</AppText>{policies.length?policies.map(policy=><AppText key={policy}>{policy}</AppText>):<AppText muted>{c.noPolicy}</AppText>}</View>:null}
    </ScrollView>
    {decision?.action==="CANCEL"?<TextField label={c.reason} value={reason} onChangeText={setReason} maxLength={240} multiline editable={!busy}/>:null}
    <View style={{flexDirection:isRTL?"row-reverse":"row",gap:spacing.sm}}>
     <Button label={t("common.cancel")} variant="secondary" disabled={busy} onPress={closeDecision} style={{flex:1}}/>
     <Button label={c.confirmAction} variant={decision?.action==="CANCEL"?"danger":"primary"} loading={busy} disabled={!canWrite} onPress={()=>void act()} style={{flex:1}}/>
    </View>
   </Card></View>
  </Modal>
 </Screen>;
}
const styles=StyleSheet.create({overlay:{flex:1,justifyContent:"center",padding:spacing.md,backgroundColor:"rgba(0,0,0,0.5)"},dialog:{width:"100%",maxWidth:480,alignSelf:"center",gap:spacing.sm,borderRadius:radius.lg}});
