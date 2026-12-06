import {ownerAttendanceSchema} from "@leaguekick/contracts";
import type {AttendanceAction,AttendanceState,AttendanceSummary,BookingDto,OwnerAttendance} from "@leaguekick/contracts";
import {colors,spacing} from "@leaguekick/design-tokens";
import {useEffect,useRef,useState} from "react";
import {View} from "react-native";
import {bookingApi,ownerApi} from "../../lib/api";
import {formatLocalDateTime} from "../../lib/date-time";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {useNetwork} from "../../providers/NetworkProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {TextField} from "../ui/TextField";

export function AttendancePanel({booking,owner=false}:{booking:BookingDto;owner?:boolean}){
 const {session}=useAuth(),{t,isRTL,language}=useLocale(),{isOnline,apiReachable}=useNetwork();
 const token=session?.accessToken,connected=isOnline&&apiReachable!==false;
 const [open,setOpen]=useState(false);
 const [loaded,setLoaded]=useState<{token:string;id:string;value:AttendanceSummary|OwnerAttendance}|null>(null);
 const [loading,setLoading]=useState(false),[error,setError]=useState(false);
 const [action,setAction]=useState<AttendanceAction|null>(null),[target,setTarget]=useState<AttendanceState|null>(null),[reason,setReason]=useState("");
 const [busy,setBusy]=useState(false);
 const sequence=useRef(0),lock=useRef(false);
 const active=useRef({token,id:booking.id,open});
 active.current={token,id:booking.id,open};
 const value=loaded?.token===token&&loaded?.id===booking.id?loaded.value:null;
 const parsed=owner&&value?ownerAttendanceSchema.safeParse(value):null;
 const detail=parsed?.success?parsed.data:null;
 const tx=(key:string)=>t(("attendance."+key) as never);
 const same=(actor:string,id:string)=>active.current.token===actor&&active.current.id===id&&active.current.open;
 async function load(){
   if(!token||!connected||lock.current)return;
   const request=++sequence.current,id=booking.id;
   setLoading(true);setError(false);setLoaded(null);setAction(null);
   try{
     const result=owner?await ownerApi.attendance(token,id):await bookingApi.attendance(token,id);
     if(sequence.current===request&&same(token,id)&&result.bookingId===id)setLoaded({token,id,value:result});
   }catch{if(sequence.current===request&&same(token,id))setError(true);}
   finally{if(sequence.current===request&&same(token,id))setLoading(false);}
 }
 useEffect(()=>{
   setLoaded(null);setAction(null);setTarget(null);setReason("");setError(false);setLoading(false);setBusy(false);
   if(open&&token&&connected)void load();
   return()=>{sequence.current++;};
 },[token,booking.id,open,connected,booking.status,owner]);
 async function submit(){
   if(!owner||!token||!connected||!detail||!action||lock.current||!detail.allowed.includes(action))return;
   if((action==="CORRECT"||action==="NO_SHOW")&&reason.trim().length<3)return;
   if(action==="CORRECT"&&(!target||!detail.correctionTargets.includes(target)))return;
   const actor=token,id=booking.id;
   lock.current=true;const request=++sequence.current;
   setBusy(true);setError(false);
   try{
     const result=await ownerApi.updateAttendance(actor,id,{action,expectedRevision:detail.revision,...(action==="CORRECT"&&target?{target}:{}),...(reason.trim()?{reason:reason.trim()}:{})});
     if(sequence.current===request&&same(actor,id)&&result.bookingId===id){setLoaded({token:actor,id,value:result});setAction(null);setTarget(null);setReason("");}
   }catch{
     if(sequence.current===request&&same(actor,id)){setLoaded(null);setAction(null);setError(true);}
   }finally{lock.current=false;if(same(actor,id)){setBusy(false);setLoading(false);}}
 }
 return <View style={{gap:spacing.xs}}>
   <Button variant="secondary" label={tx(open?"hide":"title")} disabled={busy} onPress={()=>setOpen(x=>!x)}/>
   {open?<Card testID="booking-attendance-panel" style={{gap:spacing.sm,padding:spacing.sm}}>
     {!connected?<AppText muted variant="caption">{tx("offline")}</AppText>:null}
     {loading?<AppText muted>{tx("loading")}</AppText>:null}
     {error?<AppText style={{color:colors.danger}}>{tx("failed")}</AppText>:null}
     {value?<>
       <AppText weight="bold">{tx("state."+value.state)}</AppText>
       <AppText variant="caption" muted>{value.recordedAt?formatLocalDateTime(value.recordedAt,language):tx("unknownNote")}</AppText>
       {detail?<>
         {detail.booking.cancelledAt?<AppText variant="caption" muted>{tx("cancelled")}: {formatLocalDateTime(detail.booking.cancelledAt,language)} {detail.booking.cancellationReason??""}</AppText>:null}
         {!action&&connected&&booking.status==="CONFIRMED"?<View style={{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",gap:spacing.xs}}>
           {detail.allowed.map(item=><Button key={item} variant="secondary" label={tx("action."+item)} onPress={()=>{setAction(item);setTarget(null);setReason("");}}/>)}
         </View>:null}
         {action?<View style={{gap:spacing.sm}}>
           <AppText weight="semibold">{tx("action."+action)}</AppText>
           {action==="CORRECT"?<View style={{flexDirection:isRTL?"row-reverse":"row",flexWrap:"wrap",gap:spacing.xs}}>
             {detail.correctionTargets.map(item=><Button key={item} label={tx("state."+item)} variant={target===item?"primary":"secondary"} disabled={busy} onPress={()=>setTarget(item)}/>)}
           </View>:null}
           <TextField label={tx("reason")} maxLength={240} value={reason} onChangeText={setReason} editable={!busy}/>
           <AppText variant="caption" muted>{tx("confirmNote")}</AppText>
           <Button label={tx("save")} loading={busy} disabled={!connected||(action==="CORRECT"&&!target)||((action==="CORRECT"||action==="NO_SHOW")&&reason.trim().length<3)} onPress={()=>void submit()}/>
           <Button label={t("common.cancel")} variant="ghost" disabled={busy} onPress={()=>setAction(null)}/>
         </View>:null}
         <AppText weight="semibold">{tx("history")}</AppText>
         {detail.history.length?detail.history.slice().reverse().map(event=><View key={event.revision} style={{gap:2,borderBottomWidth:1,borderColor:colors.border,paddingBottom:spacing.xs}}>
           <AppText variant="caption" weight="medium">{tx("state."+event.previous)} → {tx("state."+event.state)}</AppText>
           <AppText variant="caption" muted>{formatLocalDateTime(event.recordedAt,language)}</AppText>
           {event.reason?<AppText variant="caption">{event.reason}</AppText>:null}
         </View>):<AppText variant="caption" muted>{tx("unknownNote")}</AppText>}
       </>:null}
     </>:null}
     <Button variant="ghost" label={t("common.retry")} disabled={!connected||busy||loading} onPress={()=>void load()}/>
   </Card>:null}
 </View>;
}
