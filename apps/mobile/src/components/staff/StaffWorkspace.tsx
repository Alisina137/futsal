import {useNavigationViewState} from "../../hooks/useNavigationViewState";
import {useSmartBackGuard,useBackInterceptor} from "../../hooks/useSmartBackGuard";
import {useCallback,useRef,useState} from "react";
import {Alert,View} from "react-native";
import {dashboardLiveRead,dashboardSnapshotAfterAccess} from "../../lib/api-cache";
import {useFocusEffect} from "expo-router";
import {spacing} from "@leaguekick/design-tokens";
import {staffAccessSchema,staffWorkItemSchema,staffBlockSchema,staffAttendanceSchema,staffPaymentSummarySchema,staffAnalyticsSchema,promotionDtoSchema,venueAvailabilityResponseSchema,dateOnlySchema,manualBookingRequestSchema,promotionCreateRequestSchema,staffPaymentRequestSchema,venueBlockRequestSchema,attendanceUpdateSchema,type StaffAccess,type StaffWorkItem,type StaffBlock,type StaffAttendance,type StaffPaymentSummary,type StaffAnalytics,type AvailabilitySlotDto,type PromotionDto,type VenueStaffPermission,type AttendanceUpdate,type StaffPaymentRequest} from "@leaguekick/contracts";
import {staffApi,ApiRequestError} from "../../lib/api";
import {useAuth} from "../../providers/AuthProvider";
import {useLocale} from "../../providers/LocaleProvider";
import {useNetwork} from "../../providers/NetworkProvider";
import {AppText} from "../ui/AppText";
import {Button} from "../ui/Button";
import {Card} from "../ui/Card";
import {Screen} from "../ui/Screen";
import {TextField} from "../ui/TextField";
import {DataLoadingState} from "../ui/DataLoadingState";
import {todayKabul} from "../../lib/timetable-calendar";
import {formatCompetitionDateTime} from "../../lib/date-time";
import {normalizeLocalizedDigits} from "../../lib/timetable-editor";
type Tab="reservations"|"availability"|"blocks"|"promotions"|"analytics";
type PendingPayment={bookingId:string;input:StaffPaymentRequest};
export function StaffWorkspace(){
 const {session,signOut,accessState}=useAuth(),{t,language,isRTL}=useLocale(),{isOnline}=useNetwork();
 const token=session?.accessToken;const [access,setAccess]=useState<StaffAccess|null>(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const [tab,setTab]=useNavigationViewState<Tab>("staff-workspace","tab","reservations");
 const [items,setItems]=useState<StaffWorkItem[]>([]),[slots,setSlots]=useState<AvailabilitySlotDto[]>([]),[blocks,setBlocks]=useState<StaffBlock[]>([]),[promotions,setPromotions]=useState<PromotionDto[]>([]),[analytics,setAnalytics]=useState<StaffAnalytics|null>(null);
 const [date,setDate]=useNavigationViewState<string>("staff-workspace","date",todayKabul);
 const [slot,setSlot]=useState<AvailabilitySlotDto|null>(null),[selected,setSelected]=useState<StaffWorkItem|null>(null);
 const [name,setName]=useState(""),[reason,setReason]=useState(""),[price,setPrice]=useState(""),[title,setTitle]=useState("");
 const [attendance,setAttendance]=useState<StaffAttendance|null>(null),[payments,setPayments]=useState<StaffPaymentSummary|null>(null),[amount,setAmount]=useState(""),[method,setMethod]=useState<"CASH"|"TRANSFER">("CASH");
 const [pending,setPending]=useState<PendingPayment|null>(null);
 const lock=useRef(false),generation=useRef(0),actor=useRef(token);actor.current=token;
 const has=(p:VenueStaffPermission)=>access?.permissions.includes(p)??false;
 const choices=(a:StaffAccess):Tab[]=>{const p=a.permissions;const tabs:Tab[]=[];if(p.some(v=>["VIEW_RESERVATIONS","MANAGE_RESERVATIONS","CHECK_IN_CUSTOMERS","VIEW_PAYMENTS","RECORD_PAYMENTS"].includes(v)))tabs.push("reservations");if(p.some(v=>["CREATE_RESERVATIONS","MANAGE_SLOTS","MANAGE_PROMOTIONS"].includes(v)))tabs.push("availability");if(p.includes("MANAGE_SLOTS"))tabs.push("blocks");if(p.includes("MANAGE_PROMOTIONS"))tabs.push("promotions");if(p.includes("VIEW_ANALYTICS"))tabs.push("analytics");return tabs;};
 const clearDetail=()=>{setSelected(null);setAttendance(null);setPayments(null);setReason("");setAmount("");};
 const load=useCallback(async(requested:Tab,day:string)=>{
  const g=++generation.current;
  setLoading(true);setAccess(null);setItems([]);setSlots([]);setBlocks([]);setPromotions([]);setAnalytics(null);setSlot(null);clearDetail();setMessage("");
  if(!token||!isOnline||accessState!=="active"){setLoading(false);return;}
  try{const rawAccess=await dashboardLiveRead(token,"staff-access",()=>staffApi.access(token));const a=staffAccessSchema.parse(rawAccess);if(g!==generation.current)return;
   const available=choices(a),next=available.includes(requested)?requested:available[0]??"reservations";setTab(next);
   const scope=a.venueId+":"+[...a.permissions].sort().join(",");
   const prove=(raw:typeof rawAccess)=>{const v=staffAccessSchema.safeParse(raw);return v.success&&v.data.venueId===a.venueId&&[...v.data.permissions].sort().join(",")===[...a.permissions].sort().join(",");};
   if(next==="reservations"&&available.length){const cached=dashboardSnapshotAfterAccess<Awaited<ReturnType<typeof staffApi.workItems>>,typeof rawAccess>(token,"staff-work-items:"+scope,"staff-access",rawAccess,prove);if(cached){setItems(staffWorkItemSchema.array().parse(cached.items));setAccess(a);}}
   if(next==="blocks"){const cached=dashboardSnapshotAfterAccess<Awaited<ReturnType<typeof staffApi.blocks>>,typeof rawAccess>(token,"staff-blocks:"+scope,"staff-access",rawAccess,prove);if(cached){setBlocks(staffBlockSchema.array().parse(cached.blocks));setAccess(a);}}
   if(next==="promotions"){const cached=dashboardSnapshotAfterAccess<Awaited<ReturnType<typeof staffApi.promotions>>,typeof rawAccess>(token,"staff-promotions:"+scope,"staff-access",rawAccess,prove);if(cached){setPromotions(promotionDtoSchema.array().parse(cached.promotions));setAccess(a);}}
   if(next==="analytics"){const cached=dashboardSnapshotAfterAccess<Awaited<ReturnType<typeof staffApi.analytics>>,typeof rawAccess>(token,"staff-analytics:"+scope,"staff-access",rawAccess,prove);if(cached){setAnalytics(staffAnalyticsSchema.parse(cached));setAccess(a);}}
   if(next==="reservations"&&available.length){const r=await dashboardLiveRead(token,"staff-work-items:"+scope,()=>staffApi.workItems(token));if(g!==generation.current)return;setItems(staffWorkItemSchema.array().parse(r.items));}
   if(next==="availability"){if(!dateOnlySchema.safeParse(day).success)throw Error("DATE");const r=venueAvailabilityResponseSchema.parse(await dashboardLiveRead(token,"staff-availability:"+day,()=>staffApi.availability(token,day),false));if(g!==generation.current)return;if(r.venue.id!==a.venueId||r.date!==day)throw Error("SCOPE");setSlots(r.slots);}
   if(next==="blocks"){const r=await dashboardLiveRead(token,"staff-blocks:"+scope,()=>staffApi.blocks(token));if(g!==generation.current)return;setBlocks(staffBlockSchema.array().parse(r.blocks));}
   if(next==="promotions"){const r=await dashboardLiveRead(token,"staff-promotions:"+scope,()=>staffApi.promotions(token));if(g!==generation.current)return;setPromotions(promotionDtoSchema.array().parse(r.promotions));}
   if(next==="analytics"){const r=staffAnalyticsSchema.parse(await dashboardLiveRead(token,"staff-analytics:"+scope,()=>staffApi.analytics(token)));if(g!==generation.current)return;setAnalytics(r);}
   if(g===generation.current)setAccess(a);
  }catch{if(g===generation.current){setAccess(null);setItems([]);setSlots([]);setBlocks([]);setPromotions([]);setAnalytics(null);setMessage(t("phase87.loadError"));}}finally{if(g===generation.current)setLoading(false);}
 },[token,isOnline,accessState,t,setTab]);
 const lastView=useRef({tab,date});lastView.current={tab,date};
 useFocusEffect(useCallback(()=>{void load(lastView.current.tab,lastView.current.date);return()=>{generation.current++;setAccess(null);};},[load]));
 function refresh(){if(!lock.current)void load(tab,date);}
 async function run(fn:()=>Promise<unknown>){
  if(!token||!isOnline||!access||loading||lock.current)return;
  lock.current=true;setBusy(true);setMessage("");const g=generation.current;
  try{await fn();if(g===generation.current&&actor.current===token){await load(tab,date);setMessage(t("phase87.saved"));}}
  catch(e){if(g===generation.current){setMessage(e instanceof ApiRequestError&&e.code==="PAYMENT_RECONCILIATION_REQUIRED"?t("phase87.reconcile"):t("phase87.loadError"));}}
  finally{lock.current=false;setBusy(false);}
 }
 function confirm(fn:()=>Promise<unknown>){Alert.alert(t("phase87.confirm"),undefined,[{text:t("phase85.cancel"),style:"cancel"},{text:t("phase87.confirm"),onPress:()=>void run(fn)}]);}
 async function select(row:StaffWorkItem){if(!token||loading||lock.current||pending)return;const g=++generation.current;setSelected(row);setAttendance(null);setPayments(null);setAmount("");setReason("");setMessage("");
  try{if(has("CHECK_IN_CUSTOMERS")){const r=staffAttendanceSchema.parse(await staffApi.attendance(token,row.id));if(g===generation.current)setAttendance(r);}
   if(has("VIEW_PAYMENTS")){const r=staffPaymentSummarySchema.parse(await staffApi.payments(token,row.id));if(g===generation.current)setPayments(r);}
  }catch{if(g===generation.current)setMessage(t("phase87.loadError"));}
 }
 async function record(){
  if(!token||loading||(!selected&&!pending)||!has("RECORD_PAYMENTS")||lock.current||!isOnline)return;
  const n=Number(normalizeLocalizedDigits(amount));if(!pending&&(!Number.isInteger(n)||n<=0||n>1000000)){setMessage(t("phase87.loadError"));return;}
  const g=generation.current;lock.current=true;setBusy(true);setMessage("");
  try{let request=pending;if(!request){const key=await staffApi.paymentKey(token,selected!.id);if(g!==generation.current)return;request={bookingId:selected!.id,input:staffPaymentRequestSchema.parse({amountAfn:n,method,requestId:key.requestId})};setPending(request);}
   await staffApi.recordPayment(token,request.bookingId,request.input);
   if(g===generation.current){setPending(null);setAmount("");await load(tab,date);setMessage(t("phase87.saved"));}
  }catch{if(g===generation.current)setMessage(t("phase87.paymentFailed"));}
  finally{lock.current=false;setBusy(false);}
 }
 useBackInterceptor(90,()=>{if(!pending)return false;Alert.alert(t("phase87.paymentFailed"));return true;});
 useSmartBackGuard(!!(selected&&(reason.trim()||amount.trim())||slot&&(name.trim()||reason.trim()||price.trim()||title.trim())),busy);
 useBackInterceptor(40,()=>{if(selected){generation.current++;clearDetail();return true;}if(slot){setSlot(null);setName("");setReason("");setPrice("");setTitle("");return true;}if(tab!=="reservations"&&access&&choices(access).includes("reservations")){void load("reservations",date);return true;}return false;});
 const format=(x:string)=>formatCompetitionDateTime(x,language);
 const rowStyle={flexDirection:isRTL?"row-reverse" as const:"row" as const,flexWrap:"wrap" as const,gap:spacing.sm};
 const ready=!!access&&!loading&&!busy&&isOnline&&!pending;
 const changeTab=(v:Tab)=>{if(ready)void load(v,date);};
 const numeric=Number(normalizeLocalizedDigits(price));
 const actionLabel=(action:AttendanceUpdate["action"])=>t(action==="CHECK_IN"?"phase87.checkIn":action==="COMPLETE"?"phase87.complete":action==="NO_SHOW"?"phase87.noShow":"phase87.correct");
 return <Screen testID="phase87-staff-workspace">
  <Card><AppText variant="title" weight="bold">{t("phase87.workspace")}</AppText>{access?<AppText weight="semibold">{access.venueName}</AppText>:null}
   <Button label={t("phase87.refresh")} variant="secondary" disabled={busy||loading||!!pending} onPress={refresh}/>
   <Button label={t("common.signOut")} variant="ghost" disabled={busy} onPress={()=>void signOut()}/></Card>
  {loading&&!access?<DataLoadingState variant="list" minHeight={180}/>:null}
  {message?<Card><AppText accessibilityRole="alert">{message}</AppText></Card>:null}
  {!access&&!loading?<Card><AppText>{t("phase86.unavailable")}</AppText></Card>:null}
  {access?<>{pending&&!selected?<Card><AppText accessibilityRole="alert">{t("phase87.paymentFailed")}</AppText><Button label={t("phase87.retrySame")} loading={busy} disabled={!isOnline||busy||loading||!has("RECORD_PAYMENTS")} onPress={()=>void record()}/></Card>:null}<View style={rowStyle}>{choices(access).map(v=><Button key={v} label={t(("phase87."+v) as never)} variant="secondary" selected={tab===v} disabled={!ready} onPress={()=>changeTab(v)}/>)}</View>
   {!choices(access).length?<Card><AppText>{t("phase87.noAccess")}</AppText></Card>:null}
   {tab==="reservations"&&choices(access).includes("reservations")?<><Card><AppText weight="bold">{t("phase87.reservations")}</AppText>{!items.length?<AppText muted>{t("phase87.empty")}</AppText>:items.map(r=><Button key={r.id} label={r.areaName+" · "+format(r.startsAt)+" · "+r.status} selected={selected?.id===r.id} variant="secondary" disabled={!ready} onPress={()=>void select(r)}/>)}</Card>
    {selected?<Card><AppText weight="bold">{selected.areaName} · {format(selected.startsAt)}</AppText>
     {has("MANAGE_RESERVATIONS")&&selected.status!=="CANCELLED"&&Date.parse(selected.startsAt)>Date.now()?<>
      {selected.status==="PENDING"?<Button label={t("phase87.approve")} disabled={!ready} onPress={()=>confirm(()=>staffApi.reservationAction(token!,selected.id,{action:"APPROVE",expectedStatus:"PENDING"}))}/>:null}
      <TextField label={t("phase87.reason")} value={reason} onChangeText={setReason} maxLength={240} editable={ready}/>
      <Button label={t("phase87.cancelBooking")} variant="danger" disabled={!ready} onPress={()=>confirm(()=>staffApi.reservationAction(token!,selected.id,{action:"CANCEL",expectedStatus:selected.status as "PENDING"|"CONFIRMED",reason}))}/></>:null}
     {attendance&&has("CHECK_IN_CUSTOMERS")?<><AppText weight="bold">{t("phase87.attendance")}: {attendance.state}</AppText>
      {attendance.allowed.filter(a=>a!=="CORRECT").map(a=><Button key={a} label={actionLabel(a)} variant="secondary" disabled={!ready||(a==="NO_SHOW"&&reason.trim().length<3)} onPress={()=>{const input=attendanceUpdateSchema.parse({action:a,expectedRevision:attendance.revision,...(reason.trim()?{reason}:{} )});confirm(()=>staffApi.changeAttendance(token!,selected.id,input));}}/>)}
      {attendance.allowed.includes("CORRECT")?<><TextField label={t("phase87.reason")} value={reason} onChangeText={setReason} editable={ready} maxLength={240}/>{attendance.correctionTargets.map(target=><Button key={target} label={t("phase87.correct")+" · "+target} variant="secondary" disabled={!ready||reason.trim().length<3} onPress={()=>confirm(()=>staffApi.changeAttendance(token!,selected.id,{action:"CORRECT",expectedRevision:attendance.revision,target,reason}))}/>)}</>:null}</>:null}
     {payments&&has("VIEW_PAYMENTS")?<><AppText weight="bold">{t("phase87.payments")}</AppText><AppText>{t("phase87.quoted")}: {payments.priceAfn}</AppText><AppText>{t("phase87.received")}: {payments.receivedAfn}</AppText><AppText>{t("phase87.remaining")}: {Math.max(0,payments.priceAfn-payments.receivedAfn)}</AppText>{payments.receipts.map(r=><AppText muted key={r.id}>{r.amountAfn} AFN · {t(r.method==="CASH"?"phase87.cash":"phase87.transfer")} · {format(r.recordedAt)}</AppText>)}</>:null}
     {has("RECORD_PAYMENTS")&&selected.status==="CONFIRMED"?<><AppText muted>{t("phase87.paymentNotice")}</AppText><TextField label={t("phase87.amount")} value={amount} onChangeText={setAmount} keyboardType="numeric" editable={ready}/><View style={rowStyle}>{(["CASH","TRANSFER"] as const).map(m=><Button key={m} label={t(m==="CASH"?"phase87.cash":"phase87.transfer")} selected={method===m} variant="secondary" disabled={!ready} onPress={()=>setMethod(m)}/>)}</View><Button label={t(pending?"phase87.retrySame":"phase87.record")} loading={busy} disabled={!isOnline||busy||(!pending&&!amount.trim())} onPress={()=>{if(pending)void record();else Alert.alert(t("phase87.confirm"),t("phase87.paymentNotice"),[{text:t("phase85.cancel"),style:"cancel"},{text:t("phase87.confirm"),onPress:()=>void record()}]);}}/></>:null}
    </Card>:null}</>:null}
   {tab==="availability"?<Card><TextField label={t("phase87.date")} value={date} onChangeText={v=>{setDate(v);setSlots([]);setSlot(null);}} forceLtr editable={ready}/><Button label={t("phase87.refresh")} disabled={!ready||!dateOnlySchema.safeParse(date).success} onPress={refresh}/><AppText weight="bold">{t("phase87.chooseSlot")}</AppText>{slots.length===0?<AppText muted>{t("phase87.empty")}</AppText>:slots.map(s=><Button key={s.areaId+s.startsAt} label={s.areaName+" · "+format(s.startsAt)+" · "+s.priceAfn+" AFN"} variant="secondary" selected={slot?.startsAt===s.startsAt&&slot?.areaId===s.areaId} disabled={!ready} onPress={()=>setSlot(s)}/>)}
    {slot?<>{has("CREATE_RESERVATIONS")?<><TextField label={t("phase87.customer")} value={name} onChangeText={setName} maxLength={120} editable={ready}/><Button label={t("phase87.create")} disabled={!ready||name.trim().length<2} onPress={()=>{const input=manualBookingRequestSchema.parse({areaId:slot.areaId,startsAt:slot.startsAt,endsAt:slot.endsAt,customerName:name});confirm(()=>staffApi.createReservation(token!,input));}}/></>:null}
    {has("MANAGE_SLOTS")?<><TextField label={t("phase87.reason")} value={reason} onChangeText={setReason} maxLength={240} editable={ready}/><Button label={t("phase87.block")} variant="secondary" disabled={!ready} onPress={()=>confirm(()=>staffApi.block(token!,venueBlockRequestSchema.parse({areaId:slot.areaId,startsAt:slot.startsAt,endsAt:slot.endsAt,reason})))}/></>:null}
    {has("MANAGE_PROMOTIONS")&&!slot.promotionId?<><TextField label={t("phase87.title")} value={title} onChangeText={setTitle} maxLength={120} editable={ready}/><TextField label={t("phase87.discount")} value={price} onChangeText={setPrice} keyboardType="numeric" editable={ready}/><Button label={t("phase87.publish")} disabled={!ready||title.trim().length<2||!price.trim()||!Number.isInteger(numeric)||numeric<0||numeric>=slot.priceAfn} onPress={()=>confirm(()=>staffApi.createPromotion(token!,promotionCreateRequestSchema.parse({areaId:slot.areaId,startsAt:slot.startsAt,expectedEndsAt:slot.endsAt,expectedOriginalPriceAfn:slot.priceAfn,discountedPriceAfn:numeric,title,notifyFollowers:true})))}/></>:null}</>:null}</Card>:null}
   {tab==="blocks"?<Card>{blocks.length?blocks.map(b=><View key={b.id} style={{gap:spacing.xs}}><AppText>{b.areaName} · {format(b.startsAt)}</AppText><Button label={t("phase87.unblock")} variant="secondary" disabled={!ready} onPress={()=>confirm(()=>staffApi.unblock(token!,b.id))}/></View>):<AppText muted>{t("phase87.empty")}</AppText>}</Card>:null}
   {tab==="promotions"?<Card>{promotions.length?promotions.map(p=><View key={p.id} style={{gap:spacing.xs}}><AppText weight="bold">{p.title}</AppText><AppText>{format(p.startsAt)} · {p.discountedPriceAfn} AFN · {p.status}</AppText>{p.status==="ACTIVE"?<Button label={t("phase87.close")} variant="secondary" disabled={!ready} onPress={()=>confirm(()=>staffApi.closePromotion(token!,p.id))}/>:null}</View>):<AppText muted>{t("phase87.empty")}</AppText>}</Card>:null}
   {tab==="analytics"&&analytics?<Card>{analytics.counts.map(r=><AppText key={r.status}>{r.status}: {r.count}</AppText>)}{!analytics.counts.length?<AppText muted>{t("phase87.empty")}</AppText>:null}</Card>:null}</>:null}
 </Screen>;
}
